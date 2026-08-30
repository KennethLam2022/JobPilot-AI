import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { ensurePortalBrowser } from "@/lib/portal-browser";
import { portalRecovery } from "@/lib/portal-recovery";
import { portalCityCode } from "@/lib/search-strategy";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const adapterPath = path.resolve(process.cwd(), "src/lib/liepin-readonly.cjs");

function adapterFailure(error: unknown) {
  const failure = error as { stdout?: string; message?: string; killed?: boolean };
  let result: { code?: string; recovery_action?: string; error?: string } = {};
  try { result = JSON.parse(failure.stdout || "{}"); } catch { /* No adapter JSON was produced. */ }
  const timedOut = failure.killed || /timed out|ETIMEDOUT/i.test(failure.message || "");
  const code = result.code || (timedOut ? "SEARCH_TIMEOUT" : "USER_BROWSER_CDP_UNAVAILABLE");
  return Response.json({ error: result.recovery_action || portalRecovery("liepin", code).message, code, stage: timedOut ? "search" : "browser", availabilityConclusion: "unknown" }, { status: timedOut ? 504 : 502 });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { query?: string; city?: string; cityCode?: string; salaryCode?: string; page?: number; limit?: number } | null;
  const query = body?.query?.trim().slice(0, 80);
  const city = body?.city?.trim().replace(/市$/, "").slice(0, 40);
  const cityCode = city ? portalCityCode("liepin", city) : String(body?.cityCode || "").replace(/\D/g, "");
  const salaryCode = String(body?.salaryCode || "").replace(/\D/g, "");
  const limit = Math.min(Math.max(Number(body?.limit) || 10, 1), 20);
  const page = Math.max(Number(body?.page) || 1, 1);
  if (!query) return Response.json({ error: "请输入职位关键词。", code: "INVALID_QUERY" }, { status: 400 });
  if (!cityCode) return Response.json({ error: `暂未识别“${city || "该"}城市”对应的猎聘搜索参数。请检查城市名称，或在专用 Chrome 手动切换城市后重试。`, code: "CITY_NOT_FOUND" }, { status: 400 });
  try {
    const browser = await ensurePortalBrowser("liepin");
    if (!browser.ready) { const code = ("code" in browser && browser.code) || "BROWSER_START_FAILED"; return Response.json({ error: portalRecovery("liepin", code).message, code, availabilityConclusion: "unknown" }, { status: 502 }); }
    const args = [adapterPath, "search", "-q", query, "--city-code", cityCode, "--page", String(page), "--limit", String(limit)];
    if (salaryCode) args.push("--salary-code", salaryCode);
    const { stdout } = await execFileAsync(process.execPath, args, { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { results?: unknown[]; code?: string; recovery_action?: string };
    if (result.code) return Response.json({ error: result.recovery_action || portalRecovery("liepin", result.code).message, code: result.code, availabilityConclusion: "unknown" }, { status: 422 });
    return Response.json(result);
  } catch (error) {
    return adapterFailure(error);
  }
}
