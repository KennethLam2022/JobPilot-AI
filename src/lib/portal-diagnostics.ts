export type PortalDiagnosticCode = "CHROME_NOT_FOUND" | "CDP_PORT_UNREACHABLE" | "CDP_START_TIMEOUT" | "LOGIN_REQUIRED" | "CAPTCHA_REQUIRED" | "DOMAIN_TAB_MISSING" | "SESSION_NOT_VERIFIABLE" | "NETWORK_ERROR" | "UNKNOWN";

export function normalizePortalDiagnosticCode(code?: string, detail?: string): PortalDiagnosticCode {
  const value = `${code ?? ""} ${detail ?? ""}`.toUpperCase();
  if (value.includes("CHROME_NOT_FOUND")) return "CHROME_NOT_FOUND";
  if (value.includes("BROWSER_START_TIMEOUT")) return "CDP_START_TIMEOUT";
  if (/RISK_CONTROL|CAPTCHA|VERIFY|VERIFICATION/.test(value)) return "CAPTCHA_REQUIRED";
  if (/SESSION_NOT_VERIFIABLE|EMPTY_PAGE|PAGE_LOADING/.test(value)) return "SESSION_NOT_VERIFIABLE";
  if (/NETWORK|NAVIGATION/.test(value)) return "NETWORK_ERROR";
  if (/AUTH_REQUIRED|LOGIN/.test(value)) return "LOGIN_REQUIRED";
  if (/CONTEXT_MISSING|DOMAIN_TAB_MISSING|NO USER BROWSER CONTEXT/.test(value)) return "DOMAIN_TAB_MISSING";
  if (/CDP|ECONNREFUSED|CONNECTOVERCDP|EADDRNOTAVAIL/.test(value)) return "CDP_PORT_UNREACHABLE";
  return "UNKNOWN";
}

export function diagnosticHint(code: PortalDiagnosticCode) {
  return {
    CHROME_NOT_FOUND: "未检测到 Google Chrome。请安装 Chrome，或改为手动导入 JD。",
    CDP_PORT_UNREACHABLE: "专用 Chrome 的受控连接不可达。请重新打开专用 Chrome 后重试。",
    CDP_START_TIMEOUT: "专用 Chrome 未在预期时间内就绪。请关闭遗留窗口后重新打开。",
    LOGIN_REQUIRED: "专用 Chrome 已连接，但当前门户要求登录。请手动登录后刷新状态。",
    CAPTCHA_REQUIRED: "门户要求人工安全验证。请在专用 Chrome 完成验证后低频重试。",
    DOMAIN_TAB_MISSING: "专用 Chrome 已连接，但未找到对应门户页面。请打开该门户后刷新。",
    SESSION_NOT_VERIFIABLE: "已找到对应门户页面，但内容仍在加载或暂时不可读取。请等待后刷新，不要直接判断为未登录。",
    NETWORK_ERROR: "门户页面暂时无法访问。请检查网络后重试；这不代表登录失效或职位已下线。",
    UNKNOWN: "暂时无法确认专用 Chrome 或门户状态。请重试，或改为手动导入 JD。",
  }[code];
}
