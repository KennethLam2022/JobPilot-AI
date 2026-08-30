import type { PortalAuthState } from "./portal-session";

type Status = { canSearch?: boolean; configured?: boolean; authState?: PortalAuthState; diagnosticCode?: string | null };

function sameLocalDay(value: string, now: Date) {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

export function retainVerifiedPortalAccess(verifiedAt: string | undefined, status: Status, now = new Date()) {
  if (status.canSearch ?? status.configured) return true;
  if (!verifiedAt || !sameLocalDay(verifiedAt, now)) return false;
  if (["LOGIN_REQUIRED", "CAPTCHA_REQUIRED", "CDP_PORT_UNREACHABLE", "CHROME_NOT_FOUND", "CDP_START_TIMEOUT"].includes(status.diagnosticCode ?? "")) return false;
  return !["browser_unavailable", "login_required", "risk_control"].includes(status.authState ?? "auth_unknown");
}
