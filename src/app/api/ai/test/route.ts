import { requestModelText } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null) as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId } | null;
    const apiKey = body?.apiKey?.trim();
    const baseUrl = body?.baseUrl?.trim();
    const model = body?.model?.trim();
    if (!apiKey || !baseUrl || !model) return Response.json({ error: "请填写 Base URL、API Key 和模型名。" }, { status: 400 });
    await requestModelText(apiKey, baseUrl, model, "Reply with exactly: OK", body?.provider);
    return Response.json({ ok: true, message: "连接成功，当前模型可用。" });
  } catch (error) {
    const code = error instanceof Error ? error.message : "unknown";
    const message = ["invalid_base_url", "model_endpoint_not_allowed"].includes(code)
      ? "Base URL 不符合当前服务商的安全限制。自定义模型端点仅支持显式开启的本机开发服务。"
      : code.startsWith("upstream_")
        ? "模型服务拒绝了连接，请检查 Base URL、API Key、模型名与账号权限。"
        : "无法连接模型服务，请检查网络和服务地址。";
    return Response.json({ error: message }, { status: 422 });
  }
}
