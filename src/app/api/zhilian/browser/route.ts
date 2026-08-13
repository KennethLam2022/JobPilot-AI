import { launchPortalBrowser, portalBrowserInfo, portalBrowserRunning } from "@/lib/portal-browser";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ browserRunning: await portalBrowserRunning(), ...portalBrowserInfo() });
}

export async function POST() {
  const result = await launchPortalBrowser("zhilian");
  if ("error" in result) return Response.json(result, { status: result.code === "CHROME_NOT_FOUND" ? 422 : 500 });
  return Response.json(result);
}
