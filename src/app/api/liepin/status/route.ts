import { portalBrowserRunning } from "@/lib/portal-browser";
import { portalSessionResponse } from "@/lib/portal-session";

export const runtime = "nodejs";

export async function GET() {
  const browserReady = await portalBrowserRunning();
  return Response.json(portalSessionResponse("liepin", {
    authState: "public_ready",
    browserReady,
    pageReady: browserReady,
    canSearch: true,
    recoveryAction: "猎聘公开职位无需登录；需要搜索时会由专用 Chrome 打开页面。",
  }));
}
