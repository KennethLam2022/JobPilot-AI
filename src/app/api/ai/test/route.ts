import { modelRequestError, requestModelText } from "@/lib/ai-json";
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
    const failure = modelRequestError(error);
    return Response.json({ error: failure.message, code: failure.code }, { status: 422 });
  }
}
