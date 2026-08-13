import { detailLinkedIn } from "@/lib/linkedin-readonly";
import { validateProxy } from "@/lib/linkedin-proxy";

export const runtime = "nodejs";

function proxyValue(value?: string) {
  const candidate = value?.trim() || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy;
  if (!candidate) return null;
  try { return validateProxy(candidate); } catch { return null; }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { id?: string; proxy?: string } | null;
  const id = body?.id?.trim() || "";
  const proxy = proxyValue(body?.proxy);
  if (!id) return Response.json({ error: "请输入 LinkedIn 职位 ID 或链接。", code: "INVALID_JOB_ID" }, { status: 400 });
  if (!proxy) return Response.json({ error: "请填写可用 HTTP、HTTPS 或 SOCKS5 代理地址；PAC 地址不能直接使用。", code: "PROXY_REQUIRED" }, { status: 428 });
  try {
    return Response.json({ ...(await detailLinkedIn({ id, proxy })), proxyUsed: true, credentialsStored: false });
  } catch (error) {
    const code = (error as { code?: string }).code ?? "LINKEDIN_DETAIL_FAILED";
    return Response.json({ error: "LinkedIn 职位详情读取失败，请检查代理或改为手动导入 JD。", code, proxyUsed: true, credentialsStored: false }, { status: code === "INVALID_JOB_ID" ? 400 : 502 });
  }
}
