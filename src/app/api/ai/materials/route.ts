import { NextRequest } from "next/server";
import { requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";
import type { MaterialContent } from "@/lib/materials";

function validateMaterial(value: unknown): MaterialContent {
  if (!value || typeof value !== "object") throw new Error("invalid material");
  const result = value as { sections?: unknown; warnings?: unknown; optimizationNotes?: unknown };
  if (!Array.isArray(result.sections) || !Array.isArray(result.warnings)) throw new Error("invalid material");
  const sections = result.sections.map((value) => {
    const item = value as { heading?: unknown; points?: unknown };
    if (!item || typeof item.heading !== "string" || !Array.isArray(item.points) || !item.points.every((point) => typeof point === "string")) throw new Error("invalid section");
    return { heading: item.heading.trim().slice(0, 60), points: item.points.map((point) => point.trim().slice(0, 400)).filter(Boolean).slice(0, 5) };
  }).filter((section) => section.heading && section.points.length).slice(0, 6);
  const warnings = result.warnings.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 240)).filter(Boolean).slice(0, 3);
  const optimizationNotes = Array.isArray(result.optimizationNotes) ? result.optimizationNotes.map((item) => {
    const note = item as Record<string, unknown>;
    return { before: typeof note.before === "string" ? note.before.trim().slice(0, 300) : "", after: typeof note.after === "string" ? note.after.trim().slice(0, 400) : "", reason: typeof note.reason === "string" ? note.reason.trim().slice(0, 300) : "", evidence: typeof note.evidence === "string" ? note.evidence.trim().slice(0, 300) : "" };
  }).filter((item) => item.after).slice(0, 8) : [];
  if (sections.length < 2) throw new Error("insufficient material");
  return { sections, warnings, optimizationNotes };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; job?: Record<string, unknown>; profile?: Record<string, unknown> };
    const apiKey = body.apiKey?.trim();
    const baseUrl = body.baseUrl?.trim();
    const model = body.model?.trim();
    if (!apiKey || !baseUrl || !model || !body.job || !body.profile) return Response.json({ error: "缺少 Base URL、会话模型配置或职位上下文。" }, { status: 400 });
    const context = JSON.stringify({ job: body.job, profile: body.profile }).slice(0, 24000);
    const prompt = `你是受限求职材料助手。只根据下方候选人资料和职位 JD 组织“岗位级 CV 草稿”。不能虚构公司、项目、职责、年份、金额、百分比、证书或技能；缺失的事实只能写为“待补充”或风险提醒。不要把 JD 要求误写为候选人已有经历。请同时输出 before/after 优化说明：before 只能描述需要人工核对的原有表达，after 只能使用已确认事实，reason 说明与 JD 的关系，evidence 标明使用的候选人证据。\n\n上下文：${context}\n\n只返回 JSON：{"sections":[{"heading":"不超过20字","points":["每项不超过180字，最多5项"]}],"optimizationNotes":[{"before":"原有表达或待核对项","after":"岗位化表达","reason":"优化原因","evidence":"对应已确认事实"}],"warnings":["最多3项需人工核对的风险提醒"]}`;
    const result = await requestJsonWithOneRepair({ apiKey, baseUrl, model, provider: body.provider, prompt, schema: '{"sections":[{"heading":"string","points":["string"]}],"optimizationNotes":[{"before":"string","after":"string","reason":"string","evidence":"string"}],"warnings":["string"]}', validate: validateMaterial });
    return Response.json({ ...result.value, repaired: result.repaired });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("upstream_") ? "模型请求失败，请检查会话密钥、模型名称、网络与账户权限。" : "模型返回无法解析，应用会使用本地证据提纲。";
    return Response.json({ error: message }, { status: 422 });
  }
}
