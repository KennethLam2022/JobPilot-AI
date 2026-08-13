import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import { diagnosticHint, normalizePortalDiagnosticCode } from "@/lib/portal-diagnostics";
import { portalSessionResponse } from "@/lib/portal-session";
import type { PortalAuthState } from "@/lib/portal-session";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const adapterPath = path.resolve(process.cwd(), "src/lib/zhilian-readonly.cjs");

function resultFromFailure(error: unknown) {
  const failure = error as { stdout?: string; message?: string };
  let detail: { code?: string; recovery_action?: string; error?: string } = {};
  try { detail = JSON.parse(failure.stdout || "{}"); } catch { /* Adapter did not return JSON. */ }
  const diagnosticCode = normalizePortalDiagnosticCode(detail.code, detail.error || failure.message);
  return Response.json(portalSessionResponse("zhilian", { authState: "browser_unavailable", browserReady: false, pageReady: false, canSearch: false, diagnosticCode, recoveryAction: detail.recovery_action || diagnosticHint(diagnosticCode) }));
}

export async function GET() {
  try {
    const { stdout } = await execFileAsync(process.execPath, [adapterPath, "status"], { timeout: 20_000, maxBuffer: 128 * 1024 });
    const result = JSON.parse(stdout) as { status?: string; auth_state?: string; browser_ready?: boolean; page_ready?: boolean; can_search?: boolean; recovery_action?: string; code?: string };
    const diagnosticCode = result.code ? normalizePortalDiagnosticCode(result.code) : null;
    return Response.json(portalSessionResponse("zhilian", { authState: result.auth_state as PortalAuthState | undefined, browserReady: result.browser_ready, pageReady: result.page_ready, canSearch: result.can_search, diagnosticCode, recoveryAction: result.recovery_action ?? (diagnosticCode ? diagnosticHint(diagnosticCode) : null) }));
  } catch (error) {
    return resultFromFailure(error);
  }
}
