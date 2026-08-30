import { AnalysisRevisionReason, CandidateProfile, CompanyIntegrityReport, effectiveAvailability, JobAnalysisSnapshot, JobScoreDimensions, JobStructuredAnalysis, JobWorkspace, matchScoreMax } from "./domain";
import { confirmedAvailability, confirmedProfileText } from "./profile-context";

export type JobAnalysis = {
  score: number;
  evidence: string[];
  gaps: string[];
  redFlags: string[];
  jdAnalysis: JobStructuredAnalysis;
  dimensions: JobScoreDimensions;
  companyIntegrity?: CompanyIntegrityReport;
};

function uniqueParts(value: string, limit = 6) {
  return [...new Set(value.split(/[\n。；;●•]/).map((item) => item.replace(/^\s*[-\d.、)]+\s*/, "").trim()).filter((item) => item.length >= 2))].slice(0, limit);
}

function buildStructuredJobAnalysis(job: JobWorkspace, profile: CandidateProfile): JobStructuredAnalysis {
  const lines = uniqueParts(job.description, 12);
  const hardKeywords = /(本科|硕士|学历|经验|年以上|英语|证书|必须|熟悉|掌握)/;
  const implicitKeywords = /(沟通|协调|推动|抗压|责任|结果|学习|主动|团队|汇报)/;
  const responsibilities = lines.filter((line) => /(负责|推动|组织|协调|管理|设计|分析|交付|跟进|制定)/.test(line)).slice(0, 6);
  const hardRequirements = lines.filter((line) => hardKeywords.test(line)).slice(0, 6);
  const implicitRequirements = lines.filter((line) => implicitKeywords.test(line)).slice(0, 6);
  const keywords = [...new Set((`${job.title} ${job.description}`.match(/[A-Za-z][A-Za-z0-9+#.-]{1,}|[\u4e00-\u9fa5]{2,6}/g) ?? []).filter((item) => item.length > 1))].slice(0, 12);
  const profileText = confirmedProfileText(profile);
  const idealCandidate = [job.title, ...hardRequirements.slice(0, 2), ...implicitRequirements.slice(0, 2)].filter(Boolean).slice(0, 5);
  const coreCapabilities = [...new Set([...responsibilities.slice(0, 3), ...profile.skills.filter((item) => item.status === "confirmed").map((item) => item.name).filter(Boolean)])].slice(0, 6);
  const confidence = job.description.length > 500 && profileText.length > 80 ? "high" : job.description.length > 160 || profileText.length > 20 ? "medium" : "low";
  return { responsibilities, hardRequirements, implicitRequirements, keywords, idealCandidate, coreCapabilities, confidence, evidence: [{ field: "responsibilities", source: "jd", detail: responsibilities[0] ?? "JD 未提供足够职责信息" }, { field: "candidate", source: "profile", detail: profileText ? "已使用已确认画像" : "画像证据不足" }] };
}

function signature(value: string) {
  let result = 5381;
  for (const character of value) result = ((result << 5) + result) ^ character.charCodeAt(0);
  return (result >>> 0).toString(36);
}

export function getJobAnalysisSignatures(job: JobWorkspace, profile: CandidateProfile) {
  return {
    jdSignature: signature([job.title, job.company, job.location, job.salary, job.workMode, job.description].join("\n").trim()),
    profileSignature: signature([profile.city, profile.targetRoles, profile.salary, confirmedProfileText(profile)].join("\n").trim()),
  };
}

export function determineAnalysisReason(job: JobWorkspace, profile: CandidateProfile, requested?: AnalysisRevisionReason): AnalysisRevisionReason {
  if (requested === "user_correction" || requested === "interview_feedback") return requested;
  const latest = job.analysisHistory[0];
  if (!latest) return "initial";
  const current = getJobAnalysisSignatures(job, profile);
  if (latest.jdSignature !== current.jdSignature) return "job_updated";
  if (latest.profileSignature !== current.profileSignature) return "profile_updated";
  return "manual_review";
}

export function jobsNeedingReanalysis(jobs: JobWorkspace[], profile: CandidateProfile): JobWorkspace[] {
  return jobs.filter((job) => {
    const latest = job.analysisHistory[0];
    if (!latest) return false;
    const current = getJobAnalysisSignatures(job, profile);
    return latest.profileSignature !== current.profileSignature || latest.jdSignature !== current.jdSignature;
  });
}

export type AnalysisExecution = Pick<JobAnalysisSnapshot, "executionPath" | "fallbackReason" | "modelName" | "schemaRepaired">;

function isAiProductJob(job: Pick<JobWorkspace, "title" | "description">) {
  const source = `${job.title} ${job.description}`.toLowerCase();
  return /(?:\bai\b|人工智能|大模型|rag|agent)/i.test(source) && /(?:产品|product)/i.test(source);
}

function missingAiProductEvidence(profile: CandidateProfile) {
  const confirmedWork = profile.workHistory.filter((item) => item.status === "confirmed");
  const confirmedEvidence = profile.evidenceLibrary.filter((item) => item.status === "confirmed");
  const hasFormalProductWork = confirmedWork.some((item) => /产品(?:经理|负责人|总监|owner)|product\s*(?:manager|owner)/i.test(`${item.title} ${item.responsibilities}`));
  const hasProductionAiEvidence = confirmedEvidence.some((item) => item.projectType === "work" && /ai|人工智能|大模型|rag|agent/i.test(`${item.title} ${item.context} ${item.actions} ${item.validation}`) && /上线|生产|客户|验收|发布/i.test(`${item.results} ${item.metrics} ${item.validation}`));
  return { hasFormalProductWork, hasProductionAiEvidence };
}

export function applyModelFallbackSafetyCap(job: JobWorkspace, profile: CandidateProfile, analysis: JobAnalysis): JobAnalysis {
  if (!isAiProductJob(job)) return analysis;
  const { hasFormalProductWork, hasProductionAiEvidence } = missingAiProductEvidence(profile);
  if (hasFormalProductWork && hasProductionAiEvidence) return analysis;
  const gaps = [...analysis.gaps];
  if (!hasFormalProductWork) gaps.push("缺少正式产品岗位经历、PRD/用户研究或持续迭代的已确认工作证据");
  if (!hasProductionAiEvidence) gaps.push("缺少可核验的生产级 AI 项目、评估闭环或上线结果证据");
  return {
    ...analysis,
    score: Math.min(45, analysis.score),
    gaps: [...new Set(gaps)],
  };
}

export function createAnalysisSnapshot(job: JobWorkspace, profile: CandidateProfile, requested?: AnalysisRevisionReason, result?: JobAnalysis, execution?: AnalysisExecution): JobAnalysisSnapshot {
  const baseAnalysis = result ?? analyzeJob(job, profile);
  const analysis = execution?.executionPath === "model_fallback" ? applyModelFallbackSafetyCap(job, profile, baseAnalysis) : baseAnalysis;
  const signatures = getJobAnalysisSignatures(job, profile);
  return {
    id: `analysis_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    reason: determineAnalysisReason(job, profile, requested),
    ...analysis,
    ...signatures,
    ...execution,
  };
}

export function analysisExecutionLabel(snapshot?: Pick<JobAnalysisSnapshot, "executionPath" | "fallbackReason" | "modelName" | "schemaRepaired">) {
  if (!snapshot || snapshot.executionPath === "local") return "仅本地规则";
  if (snapshot.executionPath === "model_fallback") return "模型失败后本地规则";
  return snapshot.schemaRepaired ? "会话模型（已修复返回格式）" : "会话模型";
}

export function analysisReasonLabel(reason: AnalysisRevisionReason) {
  return { initial: "首次分析", manual_review: "人工复核", profile_updated: "候选人资料更新", job_updated: "JD 更新", user_correction: "用户纠正后重评", interview_feedback: "面试反馈后二次准备" }[reason];
}

export function analyzeJob(job: JobWorkspace, profile: CandidateProfile): JobAnalysis {
  const source = `${job.title} ${job.description}`.toLowerCase();
  const profileText = confirmedProfileText(profile).toLowerCase();
  const confirmedWork = profile.workHistory.filter((item) => item.status === "confirmed");
  const confirmedEvidence = profile.evidenceLibrary.filter((item) => item.status === "confirmed");
  const confirmedEducation = profile.educations.filter((item) => item.status === "confirmed");
  const confirmedCredentials = [...profile.certifications, ...profile.awards].filter((item) => item.status === "confirmed");
  const isAiProductRole = /(?:(?:ai|人工智能|大模型|rag|agent).{0,12}(?:产品|product)|(?:产品|product).{0,12}(?:ai|人工智能|大模型|rag|agent))/i.test(source);
  const hasFormalProductWork = confirmedWork.some((item) => /产品(?:经理|负责人|总监|owner)|product\s*(?:manager|owner)/i.test(`${item.title} ${item.responsibilities}`));
  const hasProductionAiEvidence = confirmedEvidence.some((item) => item.projectType === "work" && /ai|人工智能|大模型|rag|agent/i.test(`${item.title} ${item.context} ${item.actions} ${item.validation}`) && /上线|生产|客户|验收|发布/i.test(`${item.results} ${item.metrics} ${item.validation}`));
  const hasConfirmedExperience = Boolean(confirmedWork.length || confirmedEvidence.length || profile.starLibrary.some((item) => item.status === "confirmed") || confirmedProfileText(profile).trim());
  let score = 45;
  const evidence: string[] = [];
  const gaps: string[] = [];
  const redFlags: string[] = [];
  const jdAnalysis = buildStructuredJobAnalysis(job, profile);

  if (!isAiProductRole && profile.targetRoles && source.includes("产品")) {
    score += 4;
    evidence.push("目标岗位方向与职位名称存在相邻性；不作为正式能力证据");
  }
  if (source.includes("项目") && /(项目|协调|交付|需求)/.test(profileText)) {
    score += 12;
    evidence.push("已有项目推进、需求或跨部门协作的相邻证据");
  }
  if (confirmedWork.length || confirmedEvidence.length) {
    score += 8;
    evidence.push(`已确认 ${confirmedWork.length} 条工作经历、${confirmedEvidence.length} 条项目证据`);
  }
  if (confirmedEducation.length && /(本科|硕士|博士|学历|学位)/.test(source)) {
    score += 5;
    evidence.push("已确认教育经历可用于学历要求对照");
  }
  if (confirmedCredentials.length && /(证书|认证|cisp|cissp|pmp|itil|iso|等保|安全)/i.test(source)) {
    score += 6;
    evidence.push(`已确认 ${confirmedCredentials.length} 条证书或认证`);
  }
  if (source.includes("ai") || source.includes("人工智能") || source.includes("大模型")) {
    if (hasProductionAiEvidence) {
      score += 10;
      evidence.push("存在已确认的生产级 AI 项目证据");
    } else if (/(ai|人工智能|视频|rag|模型)/.test(profileText)) {
      score += isAiProductRole ? 3 : 8;
      evidence.push(isAiProductRole ? "存在 AI 学习或相邻证据；不能替代生产级项目经历" : "画像中存在 AI 应用或相邻经验");
      if (isAiProductRole) gaps.push("缺少可核验的生产级 AI 项目、评估闭环或上线结果证据");
    } else {
      gaps.push("需要补充 AI 应用、项目或学习准备证据");
    }
  }
  if (isAiProductRole && !hasFormalProductWork) gaps.push("缺少正式产品岗位经历、PRD/用户研究或持续迭代的已确认工作证据");
  if (profile.city && job.location && job.location.includes(profile.city)) {
    score += 8;
    evidence.push("工作地点符合目标城市");
  }
  if (/(驻场|出差)/.test(source) && /(不驻场|驻场|出差)/.test(profile.constraints)) {
    redFlags.push("JD 原文提及驻场或出差；依据：职位 JD 与用户工作条件，需要人工确认是否冲突");
    score -= 15;
  }
  if (/(单休|大小周)/.test(source)) {
    redFlags.push("JD 原文提及单休或大小周；依据：职位 JD，建议投递前确认工作制");
    score -= 12;
  }
  const hardDealBreaker = profile.preferences.dealBreakers.find((item) => item.trim() && source.includes(item.trim().toLowerCase()));
  if (hardDealBreaker) {
    redFlags.push(`命中用户硬性排除条件：${hardDealBreaker}（依据：用户画像 → 硬性排除词；JD 摘录：${hardDealBreaker}）`);
    score = 0;
  }
  const mustHave = profile.preferences.mustHaves.find((item) => item.trim() && !source.includes(item.trim().toLowerCase()));
  if (mustHave) gaps.push(`未在 JD 中确认用户必备条件：${mustHave}（依据：用户画像 → 必须满足的条件）`);
  const preferredCompany = profile.searchConfig.targetCompanies.find((item) => item.trim() && job.company.toLowerCase().includes(item.trim().toLowerCase()));
  if (preferredCompany) { score += 5; evidence.push(`命中目标公司偏好：${preferredCompany}（依据：用户画像 → 目标公司）`); }
  const preferredIndustry = profile.preferences.targetIndustries.find((item) => item.trim() && source.includes(item.trim().toLowerCase()));
  if (preferredIndustry) { score += 4; evidence.push(`命中目标行业偏好：${preferredIndustry}（依据：用户画像 → 目标行业）`); }
  if (!hasConfirmedExperience) gaps.push("缺少可用于匹配的已确认工作或项目经历");
  if (!confirmedProfileText(profile).trim()) gaps.push("缺少相邻能力与转型准备说明");
  if (!job.description.trim()) gaps.push("JD 信息不足，评分置信度较低");

  const dimensions: JobScoreDimensions = {
    skills: isAiProductRole ? hasProductionAiEvidence ? 78 : /(ai|人工智能|大模型|视频|rag|模型)/.test(profileText) ? 52 : 35 : /(ai|人工智能|大模型|视频|rag|模型)/.test(profileText) ? 78 : profile.skills.length ? 65 : 42,
    experience: isAiProductRole ? hasFormalProductWork ? 76 : 35 : hasConfirmedExperience ? 76 : 38,
    behavior: profile.behavioralProfile.status === "confirmed" && (profile.behavioralProfile.transitionMotivation || profile.behavioralProfile.communicationStyle) ? 72 : 48,
    preferences: profile.city && job.location && job.location.includes(profile.city) ? 82 : profile.preferences.targetIndustries.length || profile.constraints ? 62 : 45,
    redLines: redFlags.length ? Math.max(20, 85 - redFlags.length * 28) : 90,
  };

  return {
    score: hardDealBreaker ? 0 : Math.max(0, Math.min(isAiProductRole && (!hasFormalProductWork || !hasProductionAiEvidence) ? 45 : matchScoreMax, score)),
    evidence: evidence.length ? evidence : ["当前画像信息有限，建议补充后重新评分"],
    gaps: [...new Set(gaps)],
    redFlags: [...new Set(redFlags)],
    jdAnalysis,
    dimensions,
  };
}

export type PreflightItem = { label: string; state: "pass" | "attention" | "blocked"; detail: string };

export function getInterviewPreflight(job: JobWorkspace, profile: CandidateProfile): PreflightItem[] {
  const availability = effectiveAvailability(job);
  return [
    { label: "职位状态", state: availability === "offline" ? "blocked" : availability === "online" ? "pass" : "attention", detail: availability === "offline" ? "职位已下线，仅可复习历史资料" : availability === "online" ? "最近一次已确认可访问" : availability === "stale" ? "超过 3 天未复核，请先重新验证职位状态" : "尚未确认职位是否仍在线" },
    { label: "JD 完整度", state: job.description.trim().length > 120 ? "pass" : "attention", detail: job.description.trim().length > 120 ? "已有足够的职责与要求信息" : "JD 内容较少，面试题覆盖可能不足" },
    { label: "候选人经历", state: confirmedProfileText(profile) ? "pass" : "attention", detail: confirmedProfileText(profile) ? "已有已确认经历材料，可用于组织回答" : "建议补充并确认工作或项目经历" },
    { label: "项目结果数字", state: /(\d+[%个天月万]|提升|缩短|降低|增长)/.test(confirmedProfileText(profile)) ? "pass" : "attention", detail: /(\d+[%个天月万]|提升|缩短|降低|增长)/.test(confirmedProfileText(profile)) ? "已发现可量化结果" : "建议补充可量化成果，避免回答空泛" },
    { label: "薪资与工作条件", state: Boolean(profile.salary || profile.preferences.salaryRange) && Boolean(profile.constraints || profile.preferences.dealBreakers.length) ? "pass" : "attention", detail: Boolean(profile.salary || profile.preferences.salaryRange) && Boolean(profile.constraints || profile.preferences.dealBreakers.length) ? "薪资与工作条件已记录" : "建议补充薪资或工作制条件" },
    { label: "离职/求职原因", state: profile.behavioralProfile.departureReason ? "pass" : "attention", detail: profile.behavioralProfile.departureReason ? "已记录可用于面试的真实说明" : "建议准备真实、简洁的离职或求职原因" },
    { label: "到岗时间", state: confirmedAvailability(profile) ? "pass" : "attention", detail: confirmedAvailability(profile) ? `已记录：${confirmedAvailability(profile)}` : "建议补充可到岗时间" },
    { label: "语言能力", state: profile.languages.length ? "pass" : "attention", detail: profile.languages.length ? "已记录语言能力" : "如 JD 有语言要求，请填写语言水平" },
  ];
}
