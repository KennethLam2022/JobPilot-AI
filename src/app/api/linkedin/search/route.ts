import { searchLinkedIn } from "@/lib/linkedin-readonly";
import { validateProxy } from "@/lib/linkedin-proxy";
import { portalRecovery } from "@/lib/portal-recovery";

export const runtime = "nodejs";

function proxyValue(value?: string) {
  const candidate = value?.trim() || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy;
  if (!candidate) return null;
  try { return validateProxy(candidate); } catch { return null; }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { query?: string; location?: string; jobage?: number; remote?: string; page?: number; limit?: number; proxy?: string } | null;
  const location = body?.location?.trim().slice(0, 100);
  const proxy = proxyValue(body?.proxy);
  if (!location) return Response.json({ error: "请输入 LinkedIn 搜索地点。", code: "INVALID_LOCATION" }, { status: 400 });
  if (!proxy) return Response.json({ error: portalRecovery("linkedin", "PROXY_REQUIRED").message, code: "PROXY_REQUIRED", availabilityConclusion: "unknown" }, { status: 428 });
  try {
    const result = await searchLinkedIn({ query: body?.query?.trim().slice(0, 80), location, jobage: body?.jobage, remote: body?.remote, page: Math.max(Number(body?.page) || 1, 1), limit: Math.min(Math.max(Number(body?.limit) || 10, 1), 20), proxy });
    return Response.json({ ...result, proxyUsed: true, credentialsStored: false });
  } catch {
    return Response.json({ error: portalRecovery("linkedin", "LINKEDIN_SEARCH_FAILED").message, code: "LINKEDIN_SEARCH_FAILED", proxyUsed: true, credentialsStored: false, availabilityConclusion: "unknown" }, { status: 502 });
  }
}
