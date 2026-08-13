import { clearPortalBrowserProfile } from "@/lib/portal-browser";

export const runtime = "nodejs";

export async function DELETE() {
  const result = await clearPortalBrowserProfile();
  return Response.json(result, { status: result.cleared ? 200 : 409 });
}
