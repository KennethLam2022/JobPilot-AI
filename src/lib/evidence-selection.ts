import { CandidateEvidence, CandidateProfile, JobWorkspace } from "./domain";

function normalize(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, " ").trim();
}

function evidenceTokens(value: string) {
  const tokens = new Set<string>();
  for (const part of normalize(value).match(/[a-z0-9+#.]+|[\u4e00-\u9fff]{2,}/g) ?? []) {
    if (/^[\u4e00-\u9fff]+$/.test(part)) {
      for (let size = 2; size <= Math.min(4, part.length); size += 1) {
        for (let index = 0; index <= part.length - size; index += 1) tokens.add(part.slice(index, index + size));
      }
    } else if (part.length >= 2) tokens.add(part);
  }
  return tokens;
}

function relevance(evidence: CandidateEvidence, jobContext: string) {
  const evidenceText = [evidence.title, evidence.context, evidence.role, evidence.actions, evidence.results, evidence.metrics].join(" ");
  const context = normalize(jobContext);
  const title = normalize(evidence.title);
  let score = title && context.includes(title) ? 8 : 0;
  for (const token of evidenceTokens(evidenceText)) {
    if (context.includes(token)) score += token.length >= 3 ? 2 : 1;
  }
  return score;
}

/** Selects only user-confirmed evidence and keeps the decision deterministic. */
export function selectEvidenceForJob(profile: CandidateProfile, job: JobWorkspace, limit = 3) {
  const jobContext = [job.title, job.description, job.tags.join(" ")].join(" ");
  return profile.evidenceLibrary
    .filter((item) => item.status === "confirmed")
    .map((item) => ({ item, score: relevance(item, jobContext) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || Date.parse(right.item.updatedAt) - Date.parse(left.item.updatedAt) || left.item.title.localeCompare(right.item.title, "zh-CN"))
    .slice(0, Math.max(0, limit))
    .map(({ item }) => item);
}
