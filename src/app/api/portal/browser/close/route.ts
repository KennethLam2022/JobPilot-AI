import { closePortalBrowser } from "@/lib/portal-browser";

export const runtime = "nodejs";

export async function POST() {
  const result = await closePortalBrowser();
  return Response.json(result, { status: result.closed ? 200 : 409 });
}
