import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import { closePortalBrowser, ensurePortalBrowser } from "@/lib/portal-browser";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const adapterPath = path.resolve(process.cwd(), "src/lib/boss-readonly.cjs");

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { url?: string } | null;
  const url = body?.url?.trim();
  if (!url || !/^https?:\/\/(?:[^/]+\.)?zhipin\.com\/job_detail\//i.test(url)) return Response.json({ error: "请输入有效的 BOSS 职位链接。", code: "INVALID_URL" }, { status: 400 });
  try {
    const browser = await ensurePortalBrowser("boss");
    if (!browser.ready) return Response.json({ error: "无法启动专用 Chrome，请稍后重试或改为手工导入 JD。", code: ("code" in browser && browser.code) || "BROWSER_START_FAILED" }, { status: 502 });
    const { stdout } = await execFileAsync(process.execPath, [adapterPath, "detail", url], { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { title?: string; description?: string; url?: string; code?: string; recovery_action?: string };
    if (result.code || !result.description) return Response.json({ error: result.recovery_action || "无法读取职位详情，请改为复制或上传 JD。", code: result.code || "DETAIL_EMPTY" }, { status: 422 });
    await closePortalBrowser();
    return Response.json({ title: result.title ?? "", description: result.description, url: result.url ?? url, cookiesRead: false });
  } catch {
    return Response.json({ error: "无法读取职位详情。请在官方页面人工确认后复制或上传 JD。", code: "DETAIL_FAILED" }, { status: 502 });
  }
}
