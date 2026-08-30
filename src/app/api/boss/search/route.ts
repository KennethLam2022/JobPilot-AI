import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import { portalRecovery } from "@/lib/portal-recovery";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const adapterPath = path.resolve(process.cwd(), "src/lib/boss-readonly.cjs");

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { query?: string; city?: string; cityCode?: string; page?: number; limit?: number } | null;
  const query = body?.query?.trim().slice(0, 80);
  const city = body?.city?.trim().slice(0, 40);
  const cityCode = body?.cityCode?.trim().replace(/\D/g, "").slice(0, 12);
  const limit = Math.min(Math.max(Number(body?.limit) || 10, 1), 20);
  const page = Math.max(Number(body?.page) || 1, 1);
  if (!query) return Response.json({ error: "请输入职位关键词。", code: "INVALID_QUERY" }, { status: 400 });
  try {
    const args = [adapterPath, "search", "-q", query, "--page", String(page), "--limit", String(limit)];
    if (city) args.push("--city-name", city);
    else if (cityCode) args.push("--city", cityCode);
    const { stdout } = await execFileAsync(process.execPath, args, { timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
    const result = JSON.parse(stdout) as { results?: unknown[]; meta?: unknown; code?: string; recovery_action?: string };
    if (result.code) return Response.json({ error: result.recovery_action || portalRecovery("boss", result.code).message, code: result.code, availabilityConclusion: "unknown" }, { status: 422 });
    return Response.json({ results: result.results ?? [], meta: result.meta ?? {}, cookiesRead: false, browserClosed: false });
  } catch (error) {
    const failure = error as { stdout?: string; message?: string };
    let result: { code?: string; recovery_action?: string; error?: string } = {};
    try { result = JSON.parse(failure.stdout || "{}"); } catch { /* Adapter did not return JSON. */ }
    const code = result.code || "USER_BROWSER_CDP_UNAVAILABLE";
    return Response.json({ error: result.recovery_action || portalRecovery("boss", code).message, code, availabilityConclusion: "unknown" }, { status: code === "CITY_NOT_FOUND" ? 400 : 502 });
  }
}
