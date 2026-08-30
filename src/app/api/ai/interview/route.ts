import { NextRequest } from "next/server";
import { requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";

const categories = ["HR", "业务", "专业", "终面"] as const;

function validateQuestions(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("invalid questions");
  const parsed = value as { questions?: unknown };
  if (!Array.isArray(parsed.questions) || parsed.questions.length < 4 || parsed.questions.length > 12) throw new Error("invalid questions");
  const questions = parsed.questions.map((value, index) => {
    const item = value as Record<string, unknown>;
    if (!categories.includes(item.category as typeof categories[number]) || !["question", "framework", "evidenceHint", "riskHint", "suggestedAnswer"].every((key) => typeof item[key] === "string") || !String(item.suggestedAnswer).trim()) throw new Error("invalid question");
    const kind = item.kind === "surprise" ? "surprise" : "high_frequency";
    return { id: `model_${index + 1}`, category: item.category as typeof categories[number], question: String(item.question).slice(0, 300), framework: String(item.framework).slice(0, 800), evidenceHint: String(item.evidenceHint).slice(0, 500), riskHint: String(item.riskHint).slice(0, 500), suggestedAnswer: String(item.suggestedAnswer).slice(0, 900), kind };
  });
  return { questions };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; job?: Record<string, unknown>; profile?: Record<string, unknown>; feedback?: unknown[] };
    if (!body.apiKey?.trim() || !body.baseUrl?.trim() || !body.model?.trim() || !body.job || !body.profile) return Response.json({ error: "缺少 Base URL、会话模型配置或职位上下文。" }, { status: 400 });
    const context = JSON.stringify({ job: body.job, profile: body.profile, feedback: body.feedback ?? [] }).slice(0, 24000);
    const prompt = `你是受限求职面试准备助手。仅基于给定职位、候选人已确认资料和已确认反馈生成问题与建议回答。不要编造候选人的经历、数字、证书或面试结果；证据不足时要明确提示补充。题目必须覆盖 HR、业务、专业、终面，并同时生成 high_frequency 高频题和 surprise 突发题。高频题用于提前准备，突发题用于考察临场思路，不应与高频题完全重复。每题附 120 到 260 字的 suggestedAnswer，采用第一人称、可练习的表达，只引用上下文中的已确认事实；缺事实时明确“待补充”，不能猜测。不要处理密码、Cookie、验证码、平台 Token，也不要建议自动投递。\n\n上下文：${context}\n\n返回 8 到 12 道题。只返回 JSON：{"questions":[{"category":"HR|业务|专业|终面","kind":"high_frequency|surprise","question":"问题","framework":"回答框架","evidenceHint":"只引用上下文中已确认的证据，否则写待补充","riskHint":"风险提醒","suggestedAnswer":"仅用已确认事实的第一人称建议回答"}]}`;
    const result = await requestJsonWithOneRepair({ apiKey: body.apiKey.trim(), baseUrl: body.baseUrl.trim(), model: body.model.trim(), provider: body.provider, prompt, schema: '{"questions":[{"category":"HR|业务|专业|终面","kind":"high_frequency|surprise","question":"string","framework":"string","evidenceHint":"string","riskHint":"string","suggestedAnswer":"string"}]}', validate: validateQuestions });
    return Response.json({ ...result.value, repaired: result.repaired });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("upstream_") ? "模型请求失败，请检查会话密钥、模型名称、网络与账户权限。" : "模型返回无法解析，应用会使用本地题库。";
    return Response.json({ error: message }, { status: 422 });
  }
}
