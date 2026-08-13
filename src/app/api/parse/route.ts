import { execFile } from "node:child_process";
import { readFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { createWorker } from "tesseract.js";
import { hasUsableDocumentText, normalizeDocumentText } from "@/lib/document-text";

export const runtime = "nodejs";

const maxBytes = 15 * 1024 * 1024;
const maxOcrPages = 8;
const runFile = promisify(execFile);

type ParsedDocument = { text: string; method: string; warnings?: string[] };

async function extractWithOpenDataLoader(data: Buffer): Promise<string> {
  const workspace = await mkdtemp(join(tmpdir(), "jobpilot-odl-"));
  const inputPath = join(workspace, "source.pdf");
  const outputPath = join(workspace, "output");
  const python = process.env.OPEN_DATA_LOADER_PYTHON || process.env.PYTHON || "python";
  try {
    await writeFile(inputPath, data);
    await runFile(python, ["-m", "opendataloader_pdf", inputPath, "--output-dir", outputPath, "--format", "markdown", "--image-output", "off", "--quiet"], { timeout: 45_000, maxBuffer: 1024 * 1024, windowsHide: true });
    const markdown = (await readdir(outputPath)).find((name) => name.toLowerCase().endsWith(".md"));
    return markdown ? normalizeDocumentText(await readFile(join(outputPath, markdown), "utf8")) : "";
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

async function extractWithPdfParse(data: Buffer): Promise<string> {
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    return normalizeDocumentText(result.text);
  } finally {
    await parser.destroy();
  }
}

async function extractPdfWithOcr(data: Buffer): Promise<{ text: string; truncated: boolean }> {
  const parser = new PDFParse({ data });
  try {
    const images = await parser.getScreenshot({ first: 1, last: maxOcrPages, desiredWidth: 1800, imageBuffer: true, imageDataUrl: false });
    const worker = await createWorker(["chi_sim", "eng"]);
    try {
      const pages: string[] = [];
      for (const page of images.pages) {
        const result = await worker.recognize(Buffer.from(page.data));
        const text = normalizeDocumentText(result.data.text);
        if (text) pages.push(text);
      }
      return { text: pages.join("\n\n"), truncated: images.total > maxOcrPages };
    } finally {
      await worker.terminate();
    }
  } finally {
    await parser.destroy();
  }
}

async function parsePdf(data: Buffer): Promise<ParsedDocument> {
  try {
    const text = await extractWithOpenDataLoader(data);
    if (hasUsableDocumentText(text)) return { text, method: "opendataloader-pdf", warnings: ["已通过 Open Data Loader 进行结构化 PDF 提取，请核对原文中的表格、图片和特殊排版。"] };
  } catch {
    // Continue with the embedded PDF parser. The optional local tool must never block uploads.
  }

  try {
    const text = await extractWithPdfParse(data);
    if (hasUsableDocumentText(text)) return { text, method: "pdf-parse", warnings: ["Open Data Loader 未返回有效文本，已使用第二 PDF 文本引擎提取。"] };
  } catch {
    // A scanned or protected PDF can still be rendered for final OCR fallback.
  }

  try {
    const result = await extractPdfWithOcr(data);
    if (hasUsableDocumentText(result.text)) {
      const limit = result.truncated ? `为控制耗时，本次仅识别前 ${maxOcrPages} 页。` : "";
      return { text: result.text, method: "pdf-ocr", warnings: [`前两级 PDF 文本解析未获得有效内容，已自动改用 OCR。${limit}识别结果必须人工核对。`] };
    }
  } catch {
    // Return one concise, actionable error after every supported parser has been attempted.
  }

  throw new Error("pdf_extraction_failed");
}

async function recognizeImage(data: Buffer): Promise<string> {
  const worker = await createWorker(["chi_sim", "eng"]);
  try {
    const result = await worker.recognize(data);
    return normalizeDocumentText(result.data.text);
  } finally {
    await worker.terminate();
  }
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) return Response.json({ error: "请选择需要解析的文件。" }, { status: 400 });
  if (file.size > maxBytes) return Response.json({ error: "文件超过 15MB，请压缩或粘贴文本后重试。" }, { status: 413 });

  const extension = file.name.split(".").pop()?.toLowerCase();
  try {
    if (["txt", "md", "markdown"].includes(extension ?? "")) return Response.json({ text: await file.text(), method: "text" });
    if (extension === "docx") {
      const result = await mammoth.extractRawText({ buffer: Buffer.from(await file.arrayBuffer()) });
      return Response.json({ text: result.value, method: "docx", warnings: result.messages.map((message) => message.message) });
    }
    if (extension === "pdf") return Response.json(await parsePdf(Buffer.from(await file.arrayBuffer())));
    if (file.type.startsWith("image/")) {
      const text = await recognizeImage(Buffer.from(await file.arrayBuffer()));
      if (!hasUsableDocumentText(text)) return Response.json({ error: "未能从图片中识别出有效文本。请上传更清晰的图片，或改为手动粘贴。" }, { status: 422 });
      return Response.json({ text, method: "ocr", warnings: ["OCR 结果可能存在错字，请在写入画像或创建职位前人工核对。"] });
    }
    return Response.json({ error: "暂不支持该文件格式。支持 TXT、Markdown、DOCX、PDF 和图片。" }, { status: 415 });
  } catch (error) {
    const message = error instanceof Error && error.message === "pdf_extraction_failed" ? "无法从 PDF 提取有效文本。已依次尝试 Open Data Loader、第二 PDF 文本引擎和 OCR；文件可能受密码保护、已损坏或扫描质量过低。" : "文件无法解析，请检查文件是否损坏后重试。";
    return Response.json({ error: message }, { status: 422 });
  }
}
