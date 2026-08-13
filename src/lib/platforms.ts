export type PortalId = "liepin" | "boss" | "51job" | "zhilian" | "linkedin" | "manual";
export type PortalHealth = "ready" | "needs_authorization" | "user_confirmation" | "user_confirmed" | "always_available";

export type PortalDefinition = {
  id: PortalId;
  name: string;
  mode: string;
  capabilities: string;
  note: string;
  url: string;
};

export type PortalStatus = {
  health: PortalHealth;
  label: string;
  nextAction: string;
  canSearchInApp: boolean;
};

export type PortalAccessConfirmation = { id: PortalId; confirmedAt: string };

export const portals: PortalDefinition[] = [
  { id: "liepin", name: "猎聘", mode: "专用 Chrome 公开页面", capabilities: "无需登录即可只读搜索、查看公开职位详情与重新验证", note: "应用仅读取页面可见信息；不读取 Cookie、Token、密码或验证码。", url: "https://www.liepin.com/" },
  { id: "boss", name: "BOSS 直聘", mode: "专用 Chrome 受控会话", capabilities: "应用打开专用 Chrome；用户手动登录后可只读搜索与导入 JD", note: "独立 Chrome 用户目录；不读取 Cookie，不绕过验证码或风控。", url: "https://www.zhipin.com/" },
  { id: "51job", name: "51job", mode: "专用 Chrome 受控会话", capabilities: "应用打开专用 Chrome；用户手动登录后可只读搜索与导入 JD", note: "独立 Chrome 用户目录；不读取 Cookie，不绕过验证码或风控。", url: "https://www.51job.com/" },
  { id: "zhilian", name: "智联招聘", mode: "专用 Chrome 受控会话", capabilities: "应用打开专用 Chrome；用户手动登录后可只读搜索与导入 JD", note: "独立 Chrome 用户目录；不读取 Cookie，不绕过验证码或风控。", url: "https://www.zhaopin.com/" },
  { id: "linkedin", name: "LinkedIn", mode: "用户浏览器与人工操作", capabilities: "查看职位、导入 JD、记录人工投递", note: "如所在网络无法访问，请由用户自行配置代理后再打开。", url: "https://www.linkedin.com/jobs/" },
  { id: "manual", name: "手工 JD", mode: "直接导入", capabilities: "粘贴、Word、PDF、图片 OCR", note: "适用于任何未接入或受限的平台。", url: "" },
];

export function getPortalStatus(portal: PortalDefinition, liepinConfigured: boolean, confirmations: PortalAccessConfirmation[] = [], zhilianConfigured = false, linkedinProxyConfigured = false, bossConfigured = false, job51Configured = false): PortalStatus {
  if (portal.id === "liepin") return {
    health: "always_available",
    label: liepinConfigured ? "专用 Chrome 已就绪" : "公开搜索无需登录",
    nextAction: "使用公开搜索",
    canSearchInApp: true,
  };
  if (portal.id === "zhilian") return zhilianConfigured
    ? { health: "ready", label: "受控只读会话已就绪", nextAction: "使用只读搜索", canSearchInApp: true }
    : { health: "user_confirmation", label: "需打开受控浏览器并登录", nextAction: "打开只读搜索", canSearchInApp: false };
  if (portal.id === "51job") return job51Configured
    ? { health: "ready", label: "受控只读会话已就绪", nextAction: "使用只读搜索", canSearchInApp: true }
    : { health: "user_confirmation", label: "需打开受控浏览器并登录", nextAction: "打开只读搜索", canSearchInApp: false };
  if (portal.id === "boss" && confirmations.some((item) => item.id === portal.id)) return { health: "user_confirmed", label: "已由用户确认可访问", nextAction: "导入 JD", canSearchInApp: false };
  if (portal.id === "boss") return bossConfigured
    ? { health: "ready", label: "受控只读会话已就绪", nextAction: "使用只读搜索", canSearchInApp: true }
    : { health: "user_confirmation", label: "需打开受控浏览器并登录", nextAction: "打开只读搜索", canSearchInApp: false };
  if (portal.id === "linkedin") return linkedinProxyConfigured
    ? { health: "ready", label: "当前会话代理已检测", nextAction: "使用只读搜索", canSearchInApp: true }
    : { health: "user_confirmation", label: "需要当前会话代理", nextAction: "配置代理后搜索", canSearchInApp: false };
  if (portal.id === "manual") return { health: "always_available", label: "始终可用", nextAction: "导入 JD", canSearchInApp: false };
  if (confirmations.some((item) => item.id === portal.id)) return { health: "user_confirmed", label: "已由用户确认可访问", nextAction: "导入 JD", canSearchInApp: false };
  return { health: "user_confirmation", label: "需由用户在官方页面确认", nextAction: "导入 JD", canSearchInApp: false };
}
