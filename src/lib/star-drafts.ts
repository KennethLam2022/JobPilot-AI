import { CandidateEvidence, StarCase } from "./domain";

function createId() {
  return `star_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function required(value: string, prompt: string) {
  return value.trim() || `待确认：${prompt}`;
}

export function buildStarDraftsFromEvidence(evidence: CandidateEvidence[], existing: StarCase[]): StarCase[] {
  const linkedEvidenceIds = new Set(existing.flatMap((item) => item.linkedEvidenceIds));
  const existingTitles = new Set(existing.map((item) => item.title.trim().toLocaleLowerCase()).filter(Boolean));
  const now = new Date().toISOString();
  return evidence
    .filter((item) => !linkedEvidenceIds.has(item.id) && !existingTitles.has(item.title.trim().toLocaleLowerCase()))
    .filter((item) => item.title.trim() && (item.role.trim() || item.actions.trim() || item.results.trim() || item.metrics.trim()))
    .map((item) => ({
      id: createId(),
      title: item.title.trim(),
      situation: required(item.context, "补充项目背景、目标或挑战"),
      task: required(item.role, "补充你在项目中的具体任务和职责边界"),
      action: required(item.actions, "补充你亲自采取的关键行动"),
      result: [item.results, item.metrics].filter((value) => value.trim()).join("；") || "待确认：补充真实结果或可核验指标",
      linkedEvidenceIds: [item.id],
      status: "needs_confirmation" as const,
      createdAt: now,
      updatedAt: now,
    }));
}
