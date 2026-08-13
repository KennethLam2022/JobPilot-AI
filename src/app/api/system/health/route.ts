import { portalBrowserHealth } from "@/lib/portal-browser";

export const runtime = "nodejs";

export async function GET() {
  const browser = await portalBrowserHealth();
  return Response.json({
    localOnlyMode: process.env.JOBPILOT_ALLOW_REMOTE !== "true",
    remoteAccessEnabled: process.env.JOBPILOT_ALLOW_REMOTE === "true",
    nodeVersion: process.version,
    browser,
  }, { headers: { "Cache-Control": "no-store" } });
}
