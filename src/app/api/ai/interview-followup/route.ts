import { NextRequest } from "next/server";
import { requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";
type FollowUp = { question: string; reason: string; shouldFollowUp: boolean };
function text(value: unknown) { return typeof value === "string" ? value.trim() : ""; }
function validate(value: unknown): FollowUp {
  if (!value || typeof value !== "object") throw new Error("invalid followup");
  const item = value as Record<string, unknown>;
  return { question: text(item.question), reason: text(item.reason), shouldFollowUp: item.shouldFollowUp !== false && Boolean(text(item.question)) };
}
export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; question?: string; answer?: string; category?: string; jobTitle?: string };
    if (!body.apiKey?.trim() || !body.baseUrl?.trim() || !body.model?.trim() || !body.question?.trim() || !body.answer?.trim()) return Response.json({ error: "缺少模型配置或回答内容。" }, { status: 400 });
    const prompt = `你是岗位面试模拟中的追问助手。根据岗位“${text(body.jobTitle)}”、${text(body.category)}问题和用户真实回答，判断是否需要一个聚焦追问。只追问事实、个人职责、判断依据或结果数字，不要诱导用户编造，不要连续追问多个主题。若回答已经完整，shouldFollowUp=false。只返回 JSON：{"question":"追问，完整时留空","reason":"追问原因","shouldFollowUp":true|false}\n\n原问题：${text(body.question)}\n用户回答：${text(body.answer)}`;
    const result = await requestJsonWithOneRepair({ apiKey: body.apiKey.trim(), baseUrl: body.baseUrl.trim(), model: body.model.trim(), provider: body.provider, prompt, schema: '{"question":"string","reason":"string","shouldFollowUp":true}', validate });
    return Response.json(result.value);
  } catch {
    return Response.json({ error: "追问模型暂时不可用。" }, { status: 422 });
  }
}
