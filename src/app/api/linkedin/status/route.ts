export const runtime = "nodejs";

export async function GET() {
  const envConfigured = Boolean(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy);
  return Response.json({
    portal: "linkedin",
    browserReady: true,
    pageReady: true,
    authState: envConfigured ? "public_ready" : "network_error",
    canSearch: envConfigured,
    configured: envConfigured,
    diagnosticCode: envConfigured ? null : "PROXY_REQUIRED",
    recoveryAction: envConfigured ? "当前会话代理已检测，可进行公开只读搜索。" : "请先打开代理服务器，再点击“我已打开代理”进行检测。",
    adapter: "user-session-proxy",
    credentialsStored: false,
  });
}
