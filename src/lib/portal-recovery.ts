import { PortalId } from "./platforms";

export type PortalRecovery = { status: "needs_login" | "captcha_required" | "network_error" | "detail_unavailable" | "browser_unavailable" | "unknown"; message: string; allowsOfflineConclusion: false };

export function portalRecovery(portal: Exclude<PortalId, "manual">, code?: string): PortalRecovery {
  const normalized = (code ?? "").toUpperCase();
  if (/CAPTCHA|VERIFY|VERIFICATION/.test(normalized)) return { status: "captcha_required", message: "检测到验证码或风控验证。请在专用浏览器手动完成验证后再重试；系统不会绕过验证。", allowsOfflineConclusion: false };
  if (/LOGIN|AUTH|SESSION/.test(normalized)) return { status: "needs_login", message: "登录状态可能已失效。请在专用浏览器手动登录后重试；不会读取或导出登录凭据。", allowsOfflineConclusion: false };
  if (/NETWORK|TIMEOUT|PROXY|LINKEDIN_SEARCH_FAILED/.test(normalized)) return { status: "network_error", message: portal === "linkedin" ? "网络或代理暂不可用。请确认代理连通后低频重试，或手动导入 JD。" : "网络或页面访问暂不可用。请稍后重试，或手动导入 JD。", allowsOfflineConclusion: false };
  if (/DETAIL/.test(normalized)) return { status: "detail_unavailable", message: "职位详情暂时无法读取。可以保留摘要，并粘贴或上传 JD 补全；这不代表职位已下线。", allowsOfflineConclusion: false };
  if (/BROWSER|CDP/.test(normalized)) return { status: "browser_unavailable", message: "专用浏览器不可用或未准备好。请重新打开专用 Chrome、完成手动登录后再试。", allowsOfflineConclusion: false };
  return { status: "unknown", message: "暂时无法确认职位或门户状态。请重试或手动导入 JD；不能据此判定职位下线。", allowsOfflineConclusion: false };
}
