import { launchPortalBrowser, openPortalUrl, portalBrowserInfo, portalBrowserRunning } from "@/lib/portal-browser";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ browserRunning: await portalBrowserRunning(), ...portalBrowserInfo() });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { url?: string } | null;
  if (body?.url) {
    const result = await openPortalUrl("zhilian", body.url);
    return Response.json(result, { status: result.opened ? 200 : 502 });
  }
  const result = await launchPortalBrowser("zhilian");
  if ("error" in result) return Response.json(result, { status: result.code === "CHROME_NOT_FOUND" ? 422 : 500 });
  return Response.json(result);
}
