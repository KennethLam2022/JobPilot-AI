import { NextRequest } from "next/server";
import { requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";
import { matchScoreMax, type JobStructuredAnalysis } from "@/lib/domain";

export function validateJobAnalysisResult(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("invalid result");
  const parsed = value as { score?: unknown; evidence?: unknown; gaps?: unknown; redFlags?: unknown; jdAnalysis?: Partial<JobStructuredAnalysis> };
  if (!Number.isInteger(parsed.score) || typeof parsed.score !== "number" || parsed.score < 0 || parsed.score > matchScoreMax || !Array.isArray(parsed.evidence) || !Array.isArray(parsed.gaps) || !Array.isArray(parsed.redFlags) || ![...parsed.evidence, ...parsed.gaps, ...parsed.redFlags].every((item) => typeof item === "string")) throw new Error("invalid result");
  const structured = parsed.jdAnalysis ?? {};
  const list = (input: unknown) => Array.isArray(input) && input.every((item) => typeof item === "string") ? input.map((item) => item.trim()).filter(Boolean).slice(0, 8) : [];
  const evidence = Array.isArray(structured.evidence) ? structured.evidence.map((item) => {
    const value = item as { field?: unknown; source?: unknown; detail?: unknown };
    if (typeof value.field !== "string" || !["jd", "profile", "user"].includes(String(value.source)) || typeof value.detail !== "string") return null;
    return { field: value.field.trim().slice(0, 60), source: value.source as "jd" | "profile" | "user", detail: value.detail.trim().slice(0, 400) };
  }).filter((item): item is JobStructuredAnalysis["evidence"][number] => Boolean(item?.field && item.detail)).slice(0, 12) : [];
  const jdAnalysis: JobStructuredAnalysis = { responsibilities: list(structured.responsibilities), hardRequirements: list(structured.hardRequirements), implicitRequirements: list(structured.implicitRequirements), keywords: list(structured.keywords), idealCandidate: list(structured.idealCandidate), coreCapabilities: list(structured.coreCapabilities), confidence: structured.confidence === "high" || structured.confidence === "medium" || structured.confidence === "low" ? structured.confidence : "low", evidence };
  return { score: parsed.score, evidence: parsed.evidence.map((item) => item.trim()).filter(Boolean).slice(0, 5), gaps: parsed.gaps.map((item) => item.trim()).filter(Boolean).slice(0, 5), redFlags: parsed.redFlags.map((item) => item.trim()).filter(Boolean).slice(0, 4), jdAnalysis };
}

export function neutralizeEmploymentStatusInference(
  result: ReturnType<typeof validateJobAnalysisResult>,
  jobDescription: string,
  profile: Record<string, unknown>,
) {
  const profileText = JSON.stringify(profile);
  const hasFreelanceContext = /自由职业|自由人|freelance|self-employed/i.test(profileText);
  const continuityIsHardRequirement = /(?:连续\s*全职|全职\s*(?:经历|经验).{0,12}(?:必须|要求)|在职(?:状态)?.{0,12}(?:必须|要求)|必须.{0,12}(?:连续\s*全职|在职))/i.test(jobDescription);
  if (!hasFreelanceContext) return result;

  const employmentStatusFlag = /自由职业|自由人|freelance|稳定团队|长期(?:产品)?迭代|全职回归|在职状态/i;
  const retainedRedFlags = result.redFlags.filter((item) => continuityIsHardRequirement || !employmentStatusFlag.test(item));
  const removedStatusFlag = result.redFlags.length !== retainedRedFlags.length;
  const neutralPrompt = "请确认全职回归意愿、可到岗时间和最近协作方式；自由职业状态本身不构成职位红线。";
  return {
    ...result,
    redFlags: retainedRedFlags,
    gaps: removedStatusFlag && !result.gaps.includes(neutralPrompt) ? [...result.gaps, neutralPrompt].slice(0, 5) : result.gaps,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; job?: Record<string, unknown>; profile?: Record<string, unknown> };
    if (!body.apiKey?.trim() || !body.baseUrl?.trim() || !body.model?.trim() || !body.job || !body.profile) return Response.json({ error: "缺少 Base URL、会话模型配置或职位上下文。" }, { status: 400 });
    const context = JSON.stringify({ job: body.job, profile: body.profile }).slice(0, 24000);
    const prompt = `你是受限求职分析助手。仅根据下方上下文输出职位匹配分析，不要编造候选人经历、公司事实或职位要求。评分采用 0 到 100 的整数制，仅用于排序，不代表录用概率。候选人资料中只有已确认字段可作为匹配证据；未确认或缺失信息必须写入缺口。自由职业、待业或非传统雇佣状态本身不是红线；仅当 JD 明示连续全职经历或在职状态为硬性条件，且上下文已确认存在冲突时，才可标记为红线，否则只能提出中性待确认问题。不要处理密码、Cookie、验证码、平台 Token，也不要建议自动投递。\n\n上下文：${context}\n\n只返回 JSON：{"score":0到100的整数,"evidence":["最多5条真实匹配证据"],"gaps":["最多5条缺口"],"redFlags":["最多4条需确认风险"],"jdAnalysis":{"responsibilities":["最多8条"],"hardRequirements":["最多8条"],"implicitRequirements":["最多8条"],"keywords":["最多8条"],"idealCandidate":["最多8条"],"coreCapabilities":["最多8条"],"confidence":"high|medium|low","evidence":[{"field":"对应字段名","source":"jd|profile|user","detail":"原文摘录或可核验依据"}]}}`;
    const result = await requestJsonWithOneRepair({ apiKey: body.apiKey.trim(), baseUrl: body.baseUrl.trim(), model: body.model.trim(), provider: body.provider, prompt, schema: '{"score":0,"evidence":["string"],"gaps":["string"],"redFlags":["string"],"jdAnalysis":{"responsibilities":["string"],"hardRequirements":["string"],"implicitRequirements":["string"],"keywords":["string"],"idealCandidate":["string"],"coreCapabilities":["string"],"confidence":"high|medium|low","evidence":[{"field":"string","source":"jd|profile|user","detail":"string"}]}}', validate: validateJobAnalysisResult });
    const analysis = neutralizeEmploymentStatusInference(result.value, String(body.job.description ?? ""), body.profile);
    return Response.json({ ...analysis, repaired: result.repaired });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("upstream_") ? "模型请求失败，请检查会话密钥、模型名称、网络与账户权限。" : "模型返回无法解析，应用会使用本地规则分析。";
    return Response.json({ error: message }, { status: 422 });
  }
}
