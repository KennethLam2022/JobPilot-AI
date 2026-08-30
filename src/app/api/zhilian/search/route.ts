import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { portalRecovery } from "@/lib/portal-recovery";
import { portalCityCode } from "@/lib/search-strategy";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const adapterPath = path.resolve(process.cwd(), "src/lib/zhilian-readonly.cjs");

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { query?: string; city?: string; cityCode?: string; page?: number; limit?: number } | null;
  const query = body?.query?.trim().slice(0, 80);
  const city = body?.city?.trim().replace(/市$/, "").slice(0, 40);
  const cityCode = city ? portalCityCode("zhilian", city) : body?.cityCode?.trim().replace(/\D/g, "").slice(0, 8);
  const limit = Math.min(Math.max(Number(body?.limit) || 10, 1), 20);
  const page = Math.max(Number(body?.page) || 1, 1);
  if (!query) return Response.json({ error: "请输入职位关键词。", code: "INVALID_QUERY" }, { status: 400 });
  if (!cityCode) return Response.json({ error: `暂未识别“${city || "该"}城市”对应的智联搜索参数。请检查城市名称，或在专用 Chrome 手动切换城市后重试。`, code: "CITY_NOT_FOUND" }, { status: 400 });
  try {
    const { stdout } = await execFileAsync(process.execPath, [adapterPath, "search", "-q", query, "--city-code", cityCode, "--page", String(page), "--limit", String(limit)], { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { results?: unknown[]; meta?: unknown; code?: string; recovery_action?: string };
    if (result.code) return Response.json({ error: result.recovery_action || portalRecovery("zhilian", result.code).message, code: result.code, availabilityConclusion: "unknown" }, { status: 422 });
    return Response.json({ results: result.results ?? [], meta: result.meta ?? {}, cookiesRead: false, browserClosed: false });
  } catch {
    return Response.json({ error: portalRecovery("zhilian", "USER_BROWSER_CDP_UNAVAILABLE").message, code: "USER_BROWSER_CDP_UNAVAILABLE", availabilityConclusion: "unknown" }, { status: 502 });
  }
}
