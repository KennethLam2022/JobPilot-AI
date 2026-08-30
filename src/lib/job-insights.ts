import { effectiveAvailability, JobWorkspace, matchScoreMax, matchScoreThresholds } from "./domain";

const trackedKeywords = ["AI", "人工智能", "大模型", "RAG", "产品", "项目", "安全", "数据", "算法", "Python", "Golang", "Java", "运营", "新媒体", "增长", "需求", "交付", "跨部门", "机器学习", "NLP", "模型"];

function normalize(value: string) {
  return value.toLowerCase().replace(/[（(].*?[)）]/g, "").replace(/有限公司|有限责任公司|股份有限公司|科技|信息|集团|招聘|岗位|高级|资深|主任|专员|经理|负责人/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
}

function overlap(left: string, right: string) {
  if (!left || !right) return 0;
  if (left.includes(right) || right.includes(left)) return 1;
  const leftTokens = new Set(left.match(/[a-z0-9]+|[\u4e00-\u9fff]{2,}/g) ?? []);
  const rightTokens = new Set(right.match(/[a-z0-9]+|[\u4e00-\u9fff]{2,}/g) ?? []);
  const shared = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return shared / Math.max(leftTokens.size, rightTokens.size, 1);
}

export type SimilarJob = { job: JobWorkspace; reason: string };

export function findSimilarJobs(selected: JobWorkspace, jobs: JobWorkspace[]): SimilarJob[] {
  const title = normalize(selected.title);
  const company = normalize(selected.company);
  return jobs.filter((job) => job.id !== selected.id).map((job) => {
    const sameCompany = Boolean(company && company === normalize(job.company));
    const titleSimilarity = overlap(title, normalize(job.title));
    const sameLocation = Boolean(selected.location && job.location && selected.location === job.location);
    if (sameCompany && titleSimilarity >= 0.5) return { job, reason: "同一公司且职位标题高度相近" };
    if (titleSimilarity === 1 && sameLocation) return { job, reason: "职位标题和工作地点相同" };
    return null;
  }).filter((item): item is SimilarJob => item !== null);
}

export type KeywordInsight = { keyword: string; opportunities: number; applied: number; interviews: number };

export type CalibrationSuggestion = { keyword: string; direction: "review_more" | "review_less" | "insufficient_data"; detail: string };

export type ConversionInsight = { dimension: "platform" | "role" | "match"; label: string; opportunities: number; applied: number; interviews: number; offers: number; recommendation: string };

function conversionRecommendation(applied: number, interviews: number, offers: number) {
  if (applied < 3) return "样本不足 3 次，仅作观察，不调整评分规则。";
  const interviewRate = interviews / applied;
  if (interviewRate >= 0.35) return `面试转化 ${(interviewRate * 100).toFixed(0)}%，建议在人工复核时优先查看相近机会。`;
  if (offers > 0) return "已出现 Offer，建议保留该条件作为人工排序参考。";
  return `面试转化 ${(interviewRate * 100).toFixed(0)}%，建议复核 JD、证据和投递策略；不会自动修改分数。`;
}

export function buildConversionInsights(jobs: JobWorkspace[]): ConversionInsight[] {
  const groups: Array<[ConversionInsight["dimension"], (job: JobWorkspace) => string]> = [["platform", (job) => job.source || "未标注来源"], ["role", (job) => job.title || "未标注职位"], ["match", (job) => (job.score ?? 0) >= matchScoreThresholds.high ? `高匹配（${matchScoreThresholds.high}+）` : (job.score ?? 0) >= matchScoreThresholds.medium ? `中匹配（${matchScoreThresholds.medium}-${matchScoreThresholds.high - 1}）` : `低匹配（<${matchScoreThresholds.medium}）`]];
  return groups.flatMap(([dimension, resolve]) => Object.entries(jobs.reduce<Record<string, JobWorkspace[]>>((result, job) => { const label = resolve(job); (result[label] ??= []).push(job); return result; }, {})).map(([label, items]) => {
    const applied = items.filter((item) => item.applicationStatus !== "not_applied").length;
    const interviews = items.filter((item) => item.applicationStatus === "interviewing" || item.applicationStatus === "interview_scheduled" || item.applicationEvents.some((event) => !event.isSimulation && event.outcome === "interview")).length;
    const offers = items.filter((item) => item.applicationStatus === "offer" || item.applicationEvents.some((event) => !event.isSimulation && event.outcome === "offer")).length;
    return { dimension, label, opportunities: items.length, applied, interviews, offers, recommendation: conversionRecommendation(applied, interviews, offers) };
  })).sort((left, right) => right.interviews - left.interviews || right.offers - left.offers || right.applied - left.applied || left.label.localeCompare(right.label, "zh-CN"));
}

export function buildKeywordInsights(jobs: JobWorkspace[]): KeywordInsight[] {
  return trackedKeywords.map((keyword) => {
    const matched = jobs.filter((job) => `${job.title} ${job.description}`.toLowerCase().includes(keyword.toLowerCase()));
    const applied = matched.filter((job) => job.applicationStatus !== "not_applied").length;
    const interviews = matched.filter((job) => job.applicationStatus === "interviewing" || job.applicationStatus === "offer" || job.applicationEvents.some((event) => !event.isSimulation && event.outcome === "interview")).length;
    return { keyword, opportunities: matched.length, applied, interviews };
  }).filter((item) => item.opportunities > 0).sort((left, right) => right.interviews - left.interviews || right.applied - left.applied || right.opportunities - left.opportunities || left.keyword.localeCompare(right.keyword, "zh-CN"));
}

export function buildCalibrationSuggestions(jobs: JobWorkspace[]): CalibrationSuggestion[] {
  return buildKeywordInsights(jobs).slice(0, 8).map((item) => {
    if (item.applied < 3) return { keyword: item.keyword, direction: "insufficient_data", detail: "样本不足 3 次投递，仅保留为观察线索。" };
    const rate = item.interviews / item.applied;
    if (rate >= 0.35) return { keyword: item.keyword, direction: "review_more", detail: `已投 ${item.applied} 个，进入面试/Offer ${item.interviews} 个；可在人工复核时优先查看相近机会。` };
    if (rate <= 0.1) return { keyword: item.keyword, direction: "review_less", detail: `已投 ${item.applied} 个但仅 ${item.interviews} 个进入面试/Offer；建议复核 JD、简历证据与投递策略。` };
    return { keyword: item.keyword, direction: "insufficient_data", detail: `已投 ${item.applied} 个、进入面试/Offer ${item.interviews} 个；暂不建议调整判断规则。` };
  });
}

export function rankJobsForReview(jobs: JobWorkspace[], now = Date.now()): JobWorkspace[] {
  const priorityWeight = { high: 30, normal: 15, deferred: 0 } as const;
  const availabilityWeight = { online: 30, unknown: 18, stale: 8, offline: 0 } as const;
  const score = (job: JobWorkspace) => {
    const freshness = Math.max(0, 10 - Math.floor((now - Date.parse(job.updatedAt || job.capturedAt)) / (24 * 60 * 60 * 1000)));
    return priorityWeight[job.priority] + availabilityWeight[effectiveAvailability(job, now)] + Math.min(job.score ?? 0, matchScoreMax) / 5 + freshness;
  };
  return [...jobs].sort((left, right) => score(right) - score(left) || Date.parse(right.capturedAt) - Date.parse(left.capturedAt));
}

export type JobComparison = {
  job: JobWorkspace;
  availability: ReturnType<typeof effectiveAvailability>;
  conclusion: string;
};

export function buildJobComparison(jobs: JobWorkspace[], now = Date.now()): JobComparison[] {
  return jobs.map((job) => {
    const availability = effectiveAvailability(job, now);
    const conclusion = availability === "offline" ? "已下线，保留历史但不建议继续投入"
      : availability === "stale" ? "需要先复核职位状态"
      : job.redFlags.length ? `需先确认：${job.redFlags[0]}`
      : (job.score ?? 0) >= matchScoreThresholds.high ? "可优先推进"
      : (job.score ?? 0) >= matchScoreThresholds.medium ? "可作为备选，先补齐或确认要求"
      : "存在明显缺口，建议谨慎投入";
    return { job, availability, conclusion };
  }).sort((left, right) => (right.job.score ?? -1) - (left.job.score ?? -1) || left.job.title.localeCompare(right.job.title, "zh-CN"));
}
