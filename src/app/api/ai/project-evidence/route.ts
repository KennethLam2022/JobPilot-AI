import { NextRequest } from "next/server";
import { requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";
import { normalizeProjectEvidenceDraft, ProjectEvidenceDraft } from "@/lib/project-evidence";

function text(value: unknown) { return typeof value === "string" ? value.trim() : ""; }

function validate(value: unknown): ProjectEvidenceDraft[] {
  if (!value || typeof value !== "object" || !Array.isArray((value as { projects?: unknown }).projects)) throw new Error("invalid projects");
  return ((value as { projects: unknown[] }).projects).map((item) => {
    if (!item || typeof item !== "object") throw new Error("invalid project");
    const draft = item as Record<string, unknown>;
    return normalizeProjectEvidenceDraft({
      title: text(draft.title), context: text(draft.context), role: text(draft.role), actions: text(draft.actions), results: text(draft.results), metrics: text(draft.metrics),
      projectType: text(draft.projectType) as ProjectEvidenceDraft["projectType"], ownership: text(draft.ownership) as ProjectEvidenceDraft["ownership"], validation: text(draft.validation), evidenceLevel: "needs_confirmation",
    });
  }).filter((item) => item.title && item.actions).slice(0, 20);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; text?: string };
    const apiKey = body.apiKey?.trim();
    const baseUrl = body.baseUrl?.trim();
    const model = body.model?.trim();
    const sourceText = body.text?.trim();
    if (!apiKey || !baseUrl || !model || !sourceText) return Response.json({ error: "缺少模型配置或项目经历文本" }, { status: 400 });
    if (sourceText.length > 24000) return Response.json({ error: "项目经历过长，请分批粘贴" }, { status: 400 });
    const prompt = `You are the project evidence extraction layer for JobPilot AI. Split the source into independent projects and return JSON only. Use only explicit source facts. Never invent project names, clients, responsibilities, metrics, dates, technologies, or outcomes. Separate the candidate's personal responsibility from team outcomes. If ownership, result, metric, or validation is missing, return an empty string and mark the item as needs_confirmation. Classify each item as work, personal, learning, competition, or unknown. Every project must include context, role, actions, results, metrics, ownership, projectType, and validation.

JSON shape:
{"projects":[{"title":"","context":"","role":"","actions":"","results":"","metrics":"","projectType":"work|personal|learning|competition|unknown","ownership":"owned|contributed|supported|unknown","validation":"","evidenceLevel":"needs_confirmation"}]}

Source text:
${sourceText}`;
    const result = await requestJsonWithOneRepair({ apiKey, baseUrl, model, provider: body.provider, prompt, schema: '{"projects":[{"title":"string","context":"string","role":"string","actions":"string","results":"string","metrics":"string","projectType":"string","ownership":"string","validation":"string","evidenceLevel":"string"}]}', validate });
    return Response.json({ projects: result.value, repaired: result.repaired });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("upstream_") ? "模型请求失败，请检查 Key、模型名称和网络" : "模型返回无法解析，请先使用本地规则结果并人工补充";
    return Response.json({ error: message }, { status: 422 });
  }
}
