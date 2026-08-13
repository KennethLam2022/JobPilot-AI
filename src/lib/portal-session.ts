export type PortalAuthState =
  | "browser_unavailable"
  | "page_missing"
  | "login_required"
  | "authenticated"
  | "auth_unknown"
  | "risk_control"
  | "network_error"
  | "public_ready";

export type PortalSessionStatus = {
  portal: string;
  browserReady: boolean;
  pageReady: boolean;
  authState: PortalAuthState;
  canSearch: boolean;
  diagnosticCode: string | null;
  recoveryAction: string | null;
};

export function portalSessionResponse(
  portal: string,
  input: Partial<PortalSessionStatus> & { configured?: boolean; code?: string | null; recovery_action?: string | null },
): PortalSessionStatus & { configured: boolean; adapter: string; cookiesRead: false } {
  const authState = input.authState ?? (input.configured ? "authenticated" : "browser_unavailable");
  const canSearch = input.canSearch ?? (authState === "authenticated" || authState === "auth_unknown" || authState === "public_ready");
  const browserReady = input.browserReady ?? authState !== "browser_unavailable";
  const pageReady = input.pageReady ?? !["browser_unavailable", "page_missing"].includes(authState);
  const diagnosticCode = input.diagnosticCode ?? input.code ?? null;
  return {
    portal,
    browserReady,
    pageReady,
    authState,
    canSearch,
    diagnosticCode,
    recoveryAction: input.recoveryAction ?? input.recovery_action ?? null,
    configured: canSearch,
    adapter: "dedicated-chrome-cdp",
    cookiesRead: false,
  };
}
