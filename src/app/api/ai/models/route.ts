import { modelListUrl } from "@/lib/ai-json";
import { ModelProviderId, modelProviders } from "@/lib/ai-session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { apiKey?: string; baseUrl?: string; provider?: ModelProviderId } | null;
    const apiKey = body?.apiKey?.trim();
    const baseUrl = body?.baseUrl?.trim();
    if (!apiKey || !baseUrl) return Response.json({ error: "请先填写 Base URL 和 API Key。" }, { status: 400 });
    const provider = modelProviders.find((item) => item.id === body?.provider);
    if (!provider) return Response.json({ error: "模型服务商无效。" }, { status: 400 });
    if (!provider.supportsModelDiscovery) return Response.json({ error: `${provider.label} 暂不提供统一的模型列表接口，请从预设中选择或手动填写模型名。`, notSupported: true }, { status: 422 });
    const upstream = await fetch(modelListUrl(baseUrl, provider.id), { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(20_000) });
    const payload = await upstream.json().catch(() => null) as { data?: Array<{ id?: unknown }> } | null;
    if (!upstream.ok) return Response.json({ error: "无法获取模型列表，请检查 Base URL、API Key、权限或网络。" }, { status: 422 });
    const models = Array.from(new Set((payload?.data ?? []).flatMap((item) => typeof item.id === "string" && item.id.trim() ? [item.id.trim()] : []))).sort((left, right) => left.localeCompare(right));
    if (!models.length) return Response.json({ error: "服务未返回可用模型，请手动填写模型名。" }, { status: 422 });
    return Response.json({ models });
  } catch (error) {
    const message = error instanceof Error && ["invalid_base_url", "model_endpoint_not_allowed"].includes(error.message) ? "Base URL 不符合当前服务商的安全限制。自定义模型端点仅支持显式开启的本机开发服务。" : "获取模型列表失败，请检查网络或服务地址。";
    return Response.json({ error: message }, { status: 422 });
  }
}
