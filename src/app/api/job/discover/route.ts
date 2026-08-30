import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { ensurePortalBrowser } from "@/lib/portal-browser";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);

type Portal = "boss" | "51job" | "zhilian" | "liepin";

const portalDetails: Record<Portal, { source: string; adapter: string }> = {
  boss: { source: "BOSS 直聘", adapter: "boss-readonly.cjs" },
  "51job": { source: "51job", adapter: "51job-readonly.cjs" },
  zhilian: { source: "智联招聘", adapter: "zhilian-readonly.cjs" },
  liepin: { source: "猎聘", adapter: "liepin-readonly.cjs" },
};

function portalForUrl(url: URL): Portal | null {
  const host = url.hostname.toLowerCase();
  if (host === "zhipin.com" || host.endsWith(".zhipin.com")) return "boss";
  if (host === "51job.com" || host.endsWith(".51job.com")) return "51job";
  if (host === "zhaopin.com" || host.endsWith(".zhaopin.com")) return "zhilian";
  if (host === "liepin.com" || host.endsWith(".liepin.com")) return "liepin";
  return null;
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { url?: string } | null;
  const rawUrl = body?.url?.trim() || "";
  let url: URL;

  try {
    url = new URL(rawUrl);
  } catch {
    return Response.json({ error: "请输入完整的职位来源 URL。", code: "INVALID_URL" }, { status: 400 });
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return Response.json({ error: "仅支持 http:// 或 https:// 职位链接。", code: "INVALID_URL" }, { status: 400 });
  }

  if (url.hostname === "linkedin.com" || url.hostname.endsWith(".linkedin.com")) {
    return Response.json({ error: "LinkedIn 详情需要本次会话代理，请通过 LinkedIn 搜索页读取，或手工粘贴 JD。", code: "PROXY_REQUIRED" }, { status: 422 });
  }

  const portal = portalForUrl(url);
  if (!portal) {
    return Response.json({ error: "当前仅支持 BOSS 直聘、51job、智联招聘、猎聘和 LinkedIn 职位链接自动发现。请手工粘贴其他网站的 JD 正文。", code: "UNSUPPORTED_PORTAL" }, { status: 422 });
  }

  const detail = portalDetails[portal];
  try {
    const browser = await ensurePortalBrowser(portal);
    if (!browser.ready) {
      return Response.json({ error: "无法启动专用 Chrome，请稍后重试或手工粘贴 JD。", code: ("code" in browser && browser.code) || "BROWSER_START_FAILED" }, { status: 502 });
    }

    const adapterPath = path.resolve(process.cwd(), "src/lib", detail.adapter);
    const { stdout } = await execFileAsync(process.execPath, [adapterPath, "detail", url.toString()], { timeout: 50_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { title?: string; company?: string; location?: string; salary?: string; description?: string; url?: string; code?: string; recovery_action?: string };
    if (result.code || !result.description?.trim()) {
      return Response.json({ error: result.recovery_action || "未能读取职位正文，请手工复制 JD 后继续。", code: result.code || "DETAIL_EMPTY" }, { status: 422 });
    }

    return Response.json({ title: result.title || "", company: result.company || "", location: result.location || "", salary: result.salary || "", description: result.description, source: detail.source, sourceUrl: result.url || url.toString() });
  } catch {
    return Response.json({ error: "无法自动读取该职位详情。请在官方页面完成必要验证后重试，或手工粘贴 JD 正文。", code: "DISCOVER_FAILED" }, { status: 502 });
  }
}
