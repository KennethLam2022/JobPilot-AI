import { NextRequest } from "next/server";
import { modelRequestError, requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";
import { OnboardingProfilePatch } from "@/lib/domain";
import { normalizeOnboardingPatch } from "@/lib/onboarding-patch";

type OnboardingResult = { question: string; target: string; rationale: string; complete: boolean; patch: OnboardingProfilePatch };

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function validate(value: unknown): OnboardingResult {
  if (!value || typeof value !== "object") throw new Error("invalid onboarding response");
  const source = value as Record<string, unknown>;
  return { question: text(source.question), target: text(source.target), rationale: text(source.rationale), complete: source.complete === true, patch: normalizeOnboardingPatch(source.patch) };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; profile?: Record<string, unknown>; gaps?: string[]; answer?: string; mode?: "resume" | "manual"; currentTarget?: string; operation?: "ask" | "extract" };
    const apiKey = body.apiKey?.trim();
    const baseUrl = body.baseUrl?.trim();
    const model = body.model?.trim();
    if (!apiKey || !baseUrl || !model) return Response.json({ error: "missing_model_configuration" }, { status: 400 });

    const operation = body.operation === "extract" ? "extract" : "ask";
    const context = operation === "ask"
      ? `Remaining gaps: ${JSON.stringify(body.gaps ?? [])}\nConfirmed profile snapshot: ${JSON.stringify(body.profile ?? {})}`
      : `Extract only explicit facts from the latest user answer for the current onboarding target. Do not rely on or restate a full profile snapshot.`;
    const prompt = `You are the JobPilot AI onboarding guide. Your only job is to build a trustworthy candidate profile through one question at a time. You do not analyze jobs, write CVs, or make career decisions.

The user entered through: ${body.mode === "resume" ? "resume import" : "manual onboarding"}.
Current onboarding target: ${text(body.currentTarget)}.

Rules:
- Use only facts the user explicitly provided or that are already confirmed in the profile.
- Imported resume records are drafts until the user confirms them. Never treat an imported record as confirmed evidence.
- Never copy a whole user message into one profile field when it contains several facts. Split only explicit facts into their matching fields.
- The allowed patch keys are name, city, targetRoles, education, experience, strengths, skills, salary, availability, constraints, dealBreakers, transitionMotivation, departureReason, reference. Use empty strings or empty arrays when no explicit fact belongs to a field.
- A city must never contain a job title. A targetRoles value must never contain a city label. Do not use inference to fill a field.
- ${operation === "ask" ? "If the current target is imported-draft review, tell the user to review the structured records in the page rather than asking for a new fact. Ask exactly one concise question that advances the current target or the most important remaining gap. Return an empty patch." : "Extract every explicit profile fact from the user's latest answer into patch. Do not ask a new question. The UI will show the extracted fields to the user for confirmation before writing anything."}
- For work and project evidence, ask for personal responsibility, action, and measurable result separately when missing.
- Ask salary, city, work arrangement, availability, departure reason, transition motivation, and deal-breakers when they are still absent.
- Do not invent facts, metrics, certificates, language ability, or work history.
- Return complete=true only when no important gaps remain. For extract, always return complete=false.

Return JSON only:
{"question":"","target":"","rationale":"","complete":false,"patch":{"name":"","city":"","targetRoles":"","education":"","experience":"","strengths":"","skills":[],"salary":"","availability":"","constraints":"","dealBreakers":[],"transitionMotivation":"","departureReason":"","reference":{"name":"","title":"","organization":"","relationship":"","contact":"","note":""}}}

${context}
Latest user answer: ${text(body.answer) || "none"}`;
    const result = await requestJsonWithOneRepair({ apiKey, baseUrl, model, provider: body.provider, prompt, schema: '{"question":"string","target":"string","rationale":"string","complete":true,"patch":{"name":"string","city":"string","targetRoles":"string","education":"string","experience":"string","strengths":"string","skills":["string"],"salary":"string","availability":"string","constraints":"string","dealBreakers":["string"],"transitionMotivation":"string","departureReason":"string","reference":{"name":"string","title":"string","organization":"string","relationship":"string","contact":"string","note":"string"}}}', validate, maxTokens: 900 });
    return Response.json(result.value);
  } catch (error) {
    const failure = modelRequestError(error);
    return Response.json({ error: failure.message, code: failure.code }, { status: 422 });
  }
}
