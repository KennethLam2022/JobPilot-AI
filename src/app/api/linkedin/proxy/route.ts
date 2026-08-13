import { discoverLocalProxy, discoverProxyFromPac, testLinkedInProxy } from "@/lib/linkedin-proxy";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { pacUrl?: string; proxy?: string; auto?: boolean } | null;
  try {
    if (body?.auto) {
      const discovered = await discoverLocalProxy();
      let linkedinReachable = false;
      try { linkedinReachable = (await testLinkedInProxy(discovered.proxy)).reachable; } catch {}
      return Response.json({ configured: true, proxy: discovered.proxy, source: discovered.source, linkedinReachable, credentialsStored: false });
    }
    if (body?.pacUrl?.trim()) {
      const discovered = await discoverProxyFromPac(body.pacUrl);
      for (const candidate of discovered.candidates) {
        try {
          const tested = await testLinkedInProxy(candidate);
          if (tested.reachable) return Response.json({ configured: true, proxy: candidate, source: "local-pac", pacUrl: discovered.pacUrl, credentialsStored: false });
        } catch {}
      }
      return Response.json({ configured: false, source: "local-pac", pacUrl: discovered.pacUrl, error: "PAC 中发现了代理端点，但当前无法通过它访问 LinkedIn。", code: "PROXY_UNREACHABLE", credentialsStored: false }, { status: 502 });
    }
    if (body?.proxy?.trim()) {
      const tested = await testLinkedInProxy(body.proxy);
      return Response.json({ configured: tested.reachable, proxy: tested.proxy, source: "user-provided", status: tested.status, credentialsStored: false }, { status: tested.reachable ? 200 : 502 });
    }
    return Response.json({ configured: false, error: "请填写本机 PAC 地址或代理地址。", code: "PROXY_INPUT_REQUIRED", credentialsStored: false }, { status: 400 });
  } catch (error) {
    return Response.json({ configured: false, error: error instanceof Error ? error.message : "代理检测失败。", code: "PROXY_DISCOVERY_FAILED", credentialsStored: false }, { status: 400 });
  }
}
