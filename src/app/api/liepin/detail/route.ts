import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { closePortalBrowser, ensurePortalBrowser } from "@/lib/portal-browser";
import { portalRecovery } from "@/lib/portal-recovery";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const adapterPath = path.resolve(process.cwd(), "src/lib/liepin-readonly.cjs");

function isLiepinJobUrl(value: string | undefined) {
  return Boolean(value && /^https?:\/\/(?:[^/]+\.)?liepin\.com\/(?:job|a)\//i.test(value));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { url?: string } | null;
  const url = body?.url?.trim();
  if (!url || !/^https?:\/\/(?:[^/]+\.)?liepin\.com\/(?:job|a)\//i.test(url)) return Response.json({ error: "请输入有效的猎聘职位链接。", code: "INVALID_URL" }, { status: 400 });
  try {
    const browser = await ensurePortalBrowser("liepin");
    if (!browser.ready) return Response.json({ error: "无法启动专用 Chrome，请稍后重试或改为手工导入 JD。", code: ("code" in browser && browser.code) || "BROWSER_START_FAILED" }, { status: 502 });
    const { stdout } = await execFileAsync(process.execPath, [adapterPath, "detail", url], { timeout: 35_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { title?: string; description?: string; url?: string; code?: string; recovery_action?: string };
    if (result.code || !result.description) return Response.json({ error: result.recovery_action || "无法读取职位详情，请复制或上传 JD。", code: result.code || "DETAIL_EMPTY" }, { status: 422 });
    await closePortalBrowser();
    return Response.json({
      title: result.title ?? "",
      description: result.description,
      sourceUrl: isLiepinJobUrl(result.url) ? result.url : url,
      cookiesRead: false,
    });
  } catch (error) {
    const failure = error as { stdout?: string; message?: string; killed?: boolean };
    let result: { code?: string; recovery_action?: string } = {};
    try { result = JSON.parse(failure.stdout || "{}"); } catch { /* No adapter JSON was produced. */ }
    const timedOut = failure.killed || /timed out|ETIMEDOUT/i.test(failure.message || "");
    const code = result.code || (timedOut ? "DETAIL_TIMEOUT" : "DETAIL_FAILED");
    return Response.json({ error: result.recovery_action || portalRecovery("liepin", code).message, code, stage: timedOut ? "detail" : "browser", availabilityConclusion: "unknown" }, { status: timedOut ? 504 : 502 });
  }
}
