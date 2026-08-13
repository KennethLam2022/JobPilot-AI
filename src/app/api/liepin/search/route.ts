import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { closePortalBrowser, ensurePortalBrowser } from "@/lib/portal-browser";
import { portalRecovery } from "@/lib/portal-recovery";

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
  const body = await request.json().catch(() => null) as { query?: string; cityCode?: string; salaryCode?: string; limit?: number } | null;
  const query = body?.query?.trim().slice(0, 80);
  const cityCode = String(body?.cityCode || "050020").replace(/\D/g, "") || "050020";
  const salaryCode = String(body?.salaryCode || "").replace(/\D/g, "");
  const limit = Math.min(Math.max(Number(body?.limit) || 10, 1), 20);
  if (!query) return Response.json({ error: "请输入职位关键词。", code: "INVALID_QUERY" }, { status: 400 });
  try {
    const browser = await ensurePortalBrowser("liepin");
    if (!browser.ready) { const code = ("code" in browser && browser.code) || "BROWSER_START_FAILED"; return Response.json({ error: portalRecovery("liepin", code).message, code, availabilityConclusion: "unknown" }, { status: 502 }); }
    const args = [adapterPath, "search", "-q", query, "--city-code", cityCode, "--limit", String(limit)];
    if (salaryCode) args.push("--salary-code", salaryCode);
    const { stdout } = await execFileAsync(process.execPath, args, { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { results?: unknown[]; code?: string; recovery_action?: string };
    if (result.code) return Response.json({ error: result.recovery_action || portalRecovery("liepin", result.code).message, code: result.code, availabilityConclusion: "unknown" }, { status: 422 });
    await closePortalBrowser();
    return Response.json(result);
  } catch (error) {
    return adapterFailure(error);
  }
}
