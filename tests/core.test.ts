import assert from "node:assert/strict";
import test from "node:test";
import { analyzeJob, applyModelFallbackSafetyCap, createAnalysisSnapshot, determineAnalysisReason, getInterviewPreflight, jobsNeedingReanalysis } from "../src/lib/analysis";
import { extractCandidateFacts, mergeCandidateFacts } from "../src/lib/candidate-facts";
import { applicationStatusGroup, applicationStatusLabel, convertLegacyMatchScore, createJob, createProfileRevision, createTaskRun, effectiveAvailability, emptyProfile, getFollowUpRecommendation, isFollowUpDue, JobWorkspace, matchScoreMax, matchScoreThresholds, recoverStaleTaskRuns, transitionTaskRun, withJobViewedAt } from "../src/lib/domain";
import { generateInterviewPackage } from "../src/lib/interview";
import { generateCommunicationDraft, generateCoverLetter, generateCvOutline, isSafeMaterialForExport } from "../src/lib/materials";
import { evaluateMockAnswer, reviewAnswer } from "../src/lib/mock-interview";
import { createBackup, parseBackup } from "../src/lib/storage";
import { buildCalibrationSuggestions, buildConversionInsights, buildJobComparison, buildKeywordInsights, findSimilarJobs, rankJobsForReview } from "../src/lib/job-insights";
import { hasUsableDocumentText, normalizeDocumentText } from "../src/lib/document-text";
import { answerAssistant } from "../src/lib/assistant";
import { parseAssistantReply } from "../src/app/api/ai/assistant/route";
import { extractResponseText, modelListUrl, modelRequestError, parseJsonText } from "../src/lib/ai-json";
import { isAllowedModelBaseUrl, isLoopbackModelUrl, isSessionModelConfigured, isValidModelBaseUrl, modelProviders } from "../src/lib/ai-session";
import { isLocalApiRequest, isLoopbackHost } from "../src/lib/local-request";
import { validateProxy } from "../src/lib/linkedin-proxy";
import { diffJobSourceVersions, summarizeJobVersionDiff } from "../src/lib/job-version-diff";
import { getPortalStatus, portals } from "../src/lib/platforms";
import { selectEvidenceForJob } from "../src/lib/evidence-selection";
import { extractProjectEvidenceLocally } from "../src/lib/project-evidence";
import { classifyHRMessage } from "../src/lib/hr-message";
import { portalRecovery } from "../src/lib/portal-recovery";
import { normalizePortalDiagnosticCode } from "../src/lib/portal-diagnostics";
import { portalSessionResponse } from "../src/lib/portal-session";
import { confirmedAvailability, confirmedProfileContext, profileCompletionGapItems, resolveOnboardingTarget } from "../src/lib/profile-context";
import { extractResumeStructure, normalizeResumeStructure, resumeStructureQualityWarnings, selectPreferredResumeStructure, workHistoryQualityIssues } from "../src/lib/resume-structure";
import { runSequentialPortalSearch } from "../src/lib/portal-orchestrator";
import { createSearchPlan, liepinSalaryCode, portalCityCode } from "../src/lib/search-strategy";
import { buildUpskillPlan } from "../src/lib/upskill";
import { applyOnboardingPatch, onboardingPatchEntries } from "../src/lib/onboarding-patch";
import { buildStarDraftsFromEvidence } from "../src/lib/star-drafts";
import { neutralizeEmploymentStatusInference, validateJobAnalysisResult } from "../src/app/api/ai/job-analysis/route";
import { retainVerifiedPortalAccess } from "../src/lib/portal-session-retention";
import { queryCompanyIntegrity } from "../src/lib/tianyancha-mcp";

const profile = { ...emptyProfile, name: "测试用户", city: "广州", targetRoles: "AI 产品经理", salary: "20K", education: "普通本科，计算机科学与技术", experience: "2023-01 至今负责内容产品项目交付，协调研发和运营。", strengths: "AI 视频生产、需求访谈、跨部门协调、方案汇报", constraints: "广州、双休、不长期驻场" };
const job = createJob({ title: "AI 产品经理", company: "测试公司", source: "手工 JD", sourceUrl: "", location: "广州", salary: "20-30K", workMode: "双休", description: "负责 AI 产品需求调研、跨部门协同和项目交付。要求熟悉大模型、产品规划和数据分析，广州办公。" });

test("extractCandidateFacts returns reviewable resume facts", () => {
  const facts = extractCandidateFacts("广东工业大学 本科 计算机科学与技术\n2023-01 至今负责 AI 项目交付\n期望 AI 产品经理，广州，20K，双休");
  assert.ok(facts.length > 0);
  assert.ok(facts.every((fact) => fact.status === "extracted"));
});

test("assistant model replies require a safe status and cap suggestions", () => {
  const reply = parseAssistantReply({
    status: "blocked",
    title: "无法协助此请求",
    answer: "这个请求超出小助理可协助的范围。",
    suggestions: ["一", "二", "三", "四"],
  });
  assert.equal(reply.status, "blocked");
  assert.equal(reply.suggestions.length, 3);
  assert.throws(() => parseAssistantReply({ title: "缺少状态", answer: "x", suggestions: [] }));
  assert.throws(() => parseAssistantReply({ status: "unsafe", title: "非法状态", answer: "x", suggestions: [] }));
});

test("LLM onboarding patch separates identity, cities, roles and preferences before profile confirmation", () => {
  const next = applyOnboardingPatch(emptyProfile, {
    name: "林先生",
    city: "广州、佛山",
    targetRoles: "网络安全经理、网络安全项目经理、AI 产品经理、AI 项目经理",
    education: "广东工业大学本科，计算机科学与技术",
    salary: "26-40K",
    skills: ["网络安全管理", "项目管理"],
    dealBreakers: ["长期驻场", "单休"],
  });
  assert.equal(next.name, "林先生");
  assert.equal(next.city, "广州、佛山");
  assert.equal(next.targetRoles, "网络安全经理、网络安全项目经理、AI 产品经理、AI 项目经理");
  assert.equal(next.education, "广东工业大学本科，计算机科学与技术");
  assert.equal(next.salary, "26-40K");
  assert.deepEqual(next.searchConfig.idealLocations, ["广州", "佛山"]);
  assert.deepEqual(next.searchConfig.roleKeywords, ["网络安全经理", "网络安全项目经理", "AI 产品经理", "AI 项目经理"]);
  assert.deepEqual(next.skills.map((item) => item.name), ["网络安全管理", "项目管理"]);
  assert.ok(next.skills.every((item) => item.status === "confirmed"));
  assert.deepEqual(next.preferences.dealBreakers, ["长期驻场", "单休"]);
  assert.deepEqual(onboardingPatchEntries({ name: next.name, city: next.city, targetRoles: next.targetRoles, education: next.education }).map(([label]) => label), ["称呼", "目标城市", "目标岗位", "学历概述"]);
});

test("HR message classification returns missing details and editable drafts", () => {
  const result = classifyHRMessage("您好，想邀请您来公司面试，请问方便吗？");
  assert.equal(result.category, "interview_invite");
  assert.ok(result.missingDetails.includes("面试时间"));
  assert.equal(result.drafts.length, 3);
});

test("HR message classification recognizes conversational invitations and requests", () => {
  assert.equal(classifyHRMessage("你好，看过你的简历，方便约个时间电话聊聊吗？").category, "interview_invite");
  assert.equal(classifyHRMessage("方便发一下作品集和相关案例吗？").category, "information_request");
  assert.equal(classifyHRMessage("这个岗位薪资预算是多少，你的期望多少？").category, "salary");
  assert.equal(classifyHRMessage("你好，之前的岗位你还在考虑吗？").category, "follow_up");
});

test("portal failures never imply an offline job", () => {
  for (const code of ["LOGIN_EXPIRED", "CAPTCHA_REQUIRED", "NETWORK_TIMEOUT", "USER_BROWSER_CDP_UNAVAILABLE", "DETAIL_UNAVAILABLE"]) {
    assert.equal(portalRecovery("boss", code).allowsOfflineConclusion, false);
  }
});

test("extractCandidateFacts keeps dated company experience out of salary and constraints", () => {
  const facts = extractCandidateFacts(`工作经历
北京神州绿盟科技有限公司 2019/10-2022/11 高级项目经理 广州-荔湾区
负责项目整体规划、需求访谈、跨部门协调与交付推进。
求职意向
AI 项目经理、AI 产品经理
期望薪资 20K 以上，广州，双休，不长期驻场
教育经历
普通本科，计算机科学与技术`);
  const experience = facts.find((fact) => fact.field === "experience");
  const salary = facts.find((fact) => fact.field === "salary");
  const constraints = facts.find((fact) => fact.field === "constraints");
  const targetRoles = facts.find((fact) => fact.field === "targetRoles");
  assert.match(experience?.value ?? "", /北京神州绿盟/);
  assert.match(salary?.value ?? "", /20K/);
  assert.match(constraints?.value ?? "", /双休/);
  assert.match(targetRoles?.value ?? "", /AI 项目经理/);
  assert.doesNotMatch(salary?.value ?? "", /神州绿盟/);
  assert.doesNotMatch(constraints?.value ?? "", /神州绿盟/);
});

test("resume re-import merges facts instead of replacing existing confirmations", () => {
  const existing = extractCandidateFacts("教育经历\n广东工业大学 本科 计算机科学与技术").map((fact) => ({ ...fact, status: "confirmed" as const }));
  const incoming = extractCandidateFacts("教育经历\n广东工业大学 本科 计算机科学与技术\n工作经历\n2022-01 至今负责 AI 项目交付与跨部门协调");
  const merged = mergeCandidateFacts(existing, incoming);
  assert.equal(merged.filter((fact) => fact.field === "education").length, 1);
  assert.ok(merged.some((fact) => fact.field === "experience"));
  assert.equal(merged.find((fact) => fact.field === "education")?.status, "confirmed");
});

test("resume structure supports date-leading multi-record education and work blocks", () => {
  const parsed = extractResumeStructure(`教育经历
2009.09 - 2011.07 广东外语外贸大学 工商管理 MBA
2004.03 - 2006.07 广东工业大学 计算机科学与技术 本科
2000.09 - 2003.07 广东科学技术职业学院 电子商务 大专
工作经历
2019.10 - 2022.11 北京示例科技有限公司
高级项目经理
负责安全项目交付、团队管理和客户沟通
2016.04 - 2019.09 精诚示例计算机系统有限公司
部门经理
负责服务流程优化
专业能力
网络安全管理、风险评估、项目管理
资格证书
CISP、PRINCE2 Practitioner
语言能力
普通话、粤语、英语 CET-4
13800138000 test@example.com`);
  assert.equal(parsed.educations.length, 3);
  assert.equal(parsed.workHistory.length, 2);
  assert.equal(parsed.skills.length, 3);
  assert.equal(parsed.certifications.length, 2);
  assert.ok(parsed.languages.some((item) => item.name === "英语"));
  assert.equal(parsed.contact.phone, "13800138000");
  assert.equal(parsed.contact.email, "test@example.com");
  assert.ok(parsed.educations.every((item) => item.status === "needs_confirmation"));
});

test("incomplete LLM resume output cannot erase local structured records", () => {
  const local = extractResumeStructure(`教育经历
广东工业大学 本科 计算机科学与技术 2004-2006
工作经历
2019.01 - 2022.01 示例科技有限公司
项目经理
负责项目交付
专业能力
网络安全管理、项目管理
资格证书
CISP`);
  const model = { ...local, educations: [], workHistory: [], skills: [], certifications: [], languages: [] };
  const selected = selectPreferredResumeStructure(local, model);
  assert.equal(selected.educations.length, 1);
  assert.equal(selected.workHistory.length, 1);
  assert.equal(selected.skills.length, 2);
  assert.equal(selected.certifications.length, 1);
});

test("resume credential extraction keeps only known personal certifications", () => {
  const parsed = extractResumeStructure(`工作经历
2020.01 - 至今 示例安全有限公司
项目经理
负责 ISO 27001 与 GDPR 合规项目，团队成员具备 PMP。
资格证书
CISP、CIPT、PRINCE2 Practitioner、ITIL Expert、CCNA、MCSE
专业能力
熟悉 ISO 27001、GDPR`);
  assert.deepEqual(parsed.certifications.map((item) => item.name), ["CISP", "CIPT", "PRINCE2 Practitioner", "ITIL Expert", "CCNA", "MCSE"]);
  assert.ok(!parsed.certifications.some((item) => /ISO 27001|GDPR|PMP/.test(item.name)));
});

test("ITIL Foundation is not promoted as a personal certification candidate", () => {
  const parsed = extractResumeStructure("资格证书\nITIL Foundation、ITIL Expert、ITIL V4 MP");
  assert.deepEqual([...parsed.certifications.map((item) => item.name)].sort(), ["ITIL Expert", "ITIL V4 MP"].sort());
});

test("resume structure reports suspiciously missing structured sections", () => {
  const warnings = resumeStructureQualityWarnings({
    educations: [], workHistory: [], skills: [], certifications: [], languages: [],
    contact: { phone: "", email: "", linkedin: "", github: "" },
  }, "2019.01 - 2024.01 示例有限公司\n广东工业大学 本科");
  assert.equal(warnings.length, 2);
});

test("successful LLM work history is preferred even when local extraction found more records", () => {
  const local = extractResumeStructure(`工作经历
2022.01 - 至今 公司甲
项目经理
2020.01 - 2021.12 公司乙
项目经理
2018.01 - 2019.12 公司丙
项目经理
2016.01 - 2017.12 公司丁
项目经理`);
  const model = { ...local, workHistory: local.workHistory.slice(0, 2) };
  const selected = selectPreferredResumeStructure(local, model);
  // LLM 已成功返回工作经历时必须优先采用 LLM 结果，不允许本地碎片覆盖。
  assert.equal(selected.workHistory.length, 2);
});

test("resume extraction keeps every company-first PDF work block and excludes later project blocks", () => {
  const parsed = extractResumeStructure(`工作经历
自由人 2023/11-至今
自由职业网络安全顾问
负责网络安全咨询与合规评估
北京示例科技有限公司 2019/10-2022/11
高级项目经理
负责安全项目交付
广州示例系统有限公司 2016/04-2019/09
部门经理
负责团队管理
广州示例信息科技有限公司 2014/11-2016/03
服务中心副总监
负责安全服务
蓝盾示例技术有限公司 2011/09-2014/11
高级项目经理
负责项目实施
广州示例电子科技有限公司 2006/06-2008/12
IT 经理
负责 IT 运维
广州示例顾问有限公司 2004/09-2006/05
顾问专员
负责客户咨询
项目经历
网络安全运营项目 2019/10-2022/11
项目描述：不应被识别为工作经历`);
  assert.equal(parsed.workHistory.length, 7);
  assert.deepEqual(parsed.workHistory.map((item) => item.company), [
    "自由人", "北京示例科技有限公司", "广州示例系统有限公司", "广州示例信息科技有限公司", "蓝盾示例技术有限公司", "广州示例电子科技有限公司", "广州示例顾问有限公司",
  ]);
  assert.ok(parsed.workHistory.every((item) => item.title !== "待确认"));
});

test("work extraction survives internal skill headings in company-first PDF work history", () => {
  const parsed = extractResumeStructure(`工作经历
自由人 2023/11-至今
自由职业网络安全顾问
专业技能与证书更新：
持续学习数据隐私合规
北京神州绿盟科技有限公司 2019/10-2022/11
高级项目经理
负责安全项目交付
精诚瑞宝计算机系统有限公司 2016/04-2019/09
部门经理
负责团队管理
广州越维信息科技有限公司 2014/11-2016/03
服务中心副总监
负责安全服务
蓝盾信息安全技术有限公司 2011/09-2014/11
高级项目经理
负责项目实施
广州东亚电子科技有限公司 2006/06-2008/12
IT 经理
负责 IT 运维
广州嘉能房地产顾问有限公司 2004/09-2006/05
顾问专员
负责客户咨询
项目经历
网络安全运营项目 2019/10-2022/11
项目描述：不应进入工作经历`);
  assert.equal(parsed.workHistory.length, 7);
  assert.equal(parsed.workHistory.at(-1)?.company, "广州嘉能房地产顾问有限公司");
});

test("work history normalizes date variants, removes preference leakage and deduplicates before confirmation", () => {
  const structure = normalizeResumeStructure({
    contact: { phone: "", email: "", linkedin: "", github: "" }, educations: [], skills: [], certifications: [], languages: [],
    workHistory: [
      { id: "work_dash", company: "示例安全有限公司", title: "高级项目经理", startDate: "2023-11", endDate: "", location: "", responsibilities: "负责客户项目交付；广州、双休、20K以上；马上到岗；短期一周内出差可接受", achievements: "", tools: "", source: "resume", status: "needs_confirmation" },
      { id: "work_slash", company: "示例安全有限公司", title: "高级项目经理", startDate: "2023/11", endDate: "至今", location: "", responsibilities: "负责项目计划与跨部门协调", achievements: "", tools: "", source: "resume", status: "needs_confirmation" },
    ],
  });
  assert.equal(structure.workHistory.length, 1);
  assert.equal(structure.workHistory[0].startDate, "2023-11");
  assert.equal(structure.workHistory[0].endDate, "");
  assert.match(structure.workHistory[0].responsibilities, /负责客户项目交付/);
  assert.match(structure.workHistory[0].responsibilities, /跨部门协调/);
  assert.doesNotMatch(structure.workHistory[0].responsibilities, /20K|双休|到岗|出差/);
  assert.deepEqual(workHistoryQualityIssues(structure.workHistory), []);
});

test("work history quality guard detects legacy duplicate and preference-contaminated records", () => {
  const issues = workHistoryQualityIssues([
    { id: "work_1", company: "示例安全有限公司", title: "高级项目经理", startDate: "2023-11", endDate: "", location: "", responsibilities: "负责项目交付", achievements: "", tools: "", source: "resume", status: "needs_confirmation" },
    { id: "work_2", company: "示例安全有限公司", title: "高级项目经理", startDate: "2023/11", endDate: "至今", location: "", responsibilities: "广州、双休、20K以上、马上到岗", achievements: "", tools: "", source: "resume", status: "needs_confirmation" },
  ]);
  assert.equal(issues.length, 2);
});

test("language lists create one clean record per language", () => {
  const parsed = extractResumeStructure(`语言能力
普通话、粤语、英语`);
  assert.deepEqual(parsed.languages.map((item) => ({ name: item.name, level: item.level })), [
    { name: "普通话", level: "" },
    { name: "粤语", level: "" },
    { name: "英语", level: "" },
  ]);
});

test("LLM language fields cannot mix other languages into a proficiency value", () => {
  const normalized = normalizeResumeStructure({
    contact: { phone: "", email: "", linkedin: "", github: "" },
    educations: [], workHistory: [], skills: [], certifications: [],
    languages: [
      { id: "language_1", name: "粤语", level: "英语；普通话；", note: "", status: "needs_confirmation" },
      { id: "language_2", name: "英语", level: "；普通话；粤语", note: "", status: "needs_confirmation" },
    ],
  });
  assert.deepEqual(normalized.languages.map((item) => ({ name: item.name, level: item.level })), [
    { name: "普通话", level: "" },
    { name: "粤语", level: "" },
    { name: "英语", level: "" },
  ]);
});

test("pending imported resume records take priority in the onboarding flow", () => {
  const parsed = extractResumeStructure(`教育经历
广东工业大学 本科 计算机科学与技术 2004-2006
工作经历
2019.01 - 2022.01 示例科技有限公司
项目经理
负责项目交付`);
  const gaps = profileCompletionGapItems({ ...emptyProfile, ...parsed });
  assert.equal(gaps[0]?.id, "review_import");
});

test("application statuses expose clear labels and stable filter groups", () => {
  assert.equal(applicationStatusLabel("contacting"), "HR 反馈 / 沟通中");
  assert.equal(applicationStatusLabel("no_response"), "未反馈");
  assert.equal(applicationStatusGroup("interview_scheduled"), "interview_scheduled");
  assert.equal(applicationStatusGroup("offer"), "completed");
  assert.equal(applicationStatusGroup("withdrawn"), "completed");
});

test("legacy 95-point scores convert to the 100-point scale", () => {
  assert.equal(convertLegacyMatchScore(95), 100);
  assert.equal(convertLegacyMatchScore(76), 80);
  assert.equal(convertLegacyMatchScore(0), 0);
});

test("100-point score bands preserve the former 95-point proportions", () => {
  assert.deepEqual(matchScoreThresholds, { high: 74, medium: 58 });
  assert.equal(convertLegacyMatchScore(70), matchScoreThresholds.high);
  assert.equal(convertLegacyMatchScore(55), matchScoreThresholds.medium);
});

test("onboarding never returns to identity when a stale target has already been completed", () => {
  const next = { ...emptyProfile, name: "测试用户", city: "广州", targetRoles: "产品经理", onboarding: { ...emptyProfile.onboarding, currentTarget: "identity" } };
  assert.equal(resolveOnboardingTarget(next, next.onboarding.currentTarget), "education");
});

test("onboarding enters a completed state instead of falling back to identity", () => {
  const completeBySkipping = {
    ...emptyProfile,
    onboarding: {
      ...emptyProfile.onboarding,
      currentTarget: "identity",
      skippedTargets: ["identity", "review_import", "target_roles", "education", "experience", "skills", "transition_motivation", "departure_reason", "salary", "availability", "constraints", "references"],
    },
  };
  assert.equal(resolveOnboardingTarget(completeBySkipping, completeBySkipping.onboarding.currentTarget), undefined);
});

test("onboarding keeps education and core ability summaries aligned with dashboard completion", () => {
  const partial = { ...emptyProfile, name: "测试用户", city: "广州", targetRoles: "产品经理", salary: "20K", experience: "负责项目交付", constraints: "双休", onboarding: { ...emptyProfile.onboarding, skippedTargets: ["transition_motivation", "departure_reason", "availability", "references"] }, educations: [{ id: "education_1", institution: "示例大学", degree: "本科", major: "计算机", startDate: "", endDate: "", details: "", source: "user" as const, status: "confirmed" as const }], skills: [{ id: "skill_1", name: "需求分析", category: "product" as const, level: "熟练", evidence: "项目实践", status: "confirmed" as const }] };
  assert.deepEqual(profileCompletionGapItems(partial).map((item) => item.id), ["education", "skills"]);
});

test("STAR drafts reuse saved project evidence without inventing missing facts", () => {
  const evidence = [{ id: "evidence_1", title: "安全建设项目", context: "客户需要完成安全建设", role: "负责项目交付", actions: "制定计划并协调交付", results: "", metrics: "周期缩短 20%", source: "user" as const, status: "needs_confirmation" as const, createdAt: "2026-01-01", updatedAt: "2026-01-01" }];
  const drafts = buildStarDraftsFromEvidence(evidence, []);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].situation, "客户需要完成安全建设");
  assert.equal(drafts[0].result, "周期缩短 20%");
  assert.equal(drafts[0].status, "needs_confirmation");
  assert.deepEqual(drafts[0].linkedEvidenceIds, ["evidence_1"]);
  assert.equal(buildStarDraftsFromEvidence(evidence, drafts).length, 0);
  assert.equal(buildStarDraftsFromEvidence(evidence, [{ ...drafts[0], id: "manual_same_title", linkedEvidenceIds: [] }]).length, 0);
});

test("deferred onboarding gaps remain recoverable instead of being marked complete", () => {
  const deferred = {
    ...emptyProfile,
    onboarding: { ...emptyProfile.onboarding, skippedTargets: ["identity"] },
  };
  assert.equal(profileCompletionGapItems(deferred).some((item) => item.id === "identity"), false);
  assert.equal(profileCompletionGapItems(deferred, { includeSkipped: true }).some((item) => item.id === "identity"), true);
  assert.equal(resolveOnboardingTarget(deferred), "target_roles");
  assert.equal(resolveOnboardingTarget(deferred, undefined, { includeSkipped: true }), "identity");
});

test("confirmed profile context includes confirmed structured records only", () => {
  const context = confirmedProfileContext({
    ...profile,
    certifications: [
      { id: "cert_confirmed", name: "CISP", issuer: "机构", date: "", note: "", status: "confirmed" },
      { id: "cert_pending", name: "团队成员证书", issuer: "", date: "", note: "", status: "needs_confirmation" },
    ],
    languages: [{ id: "language_1", name: "英语", level: "CET-4", note: "", status: "confirmed" }],
    workHistory: [{ id: "work_confirmed", company: "示例公司", title: "项目经理", startDate: "2020-01", endDate: "", location: "广州", responsibilities: "推进交付", achievements: "", tools: "", source: "user", status: "confirmed" }],
  });
  assert.equal(context.certifications.length, 1);
  assert.equal(context.certifications[0].name, "CISP");
  assert.equal(context.languages[0].name, "英语");
  assert.equal(context.workHistory[0].company, "示例公司");
});

test("unconfirmed extracted scalar facts do not enter the confirmed profile context", () => {
  const context = confirmedProfileContext({
    ...profile,
    experience: "简历识别的未确认经历",
    strengths: "简历识别的未确认技能",
    facts: [
      { id: "fact_experience", field: "experience", label: "工作与项目经历", value: "简历识别的未确认经历", source: "resume", status: "extracted" },
      { id: "fact_strengths", field: "strengths", label: "能力与项目关键词", value: "简历识别的未确认技能", source: "resume", status: "extracted" },
    ],
  });
  assert.equal(context.narrative.experience, "");
  assert.equal(context.narrative.strengths, "");
});

test("portal diagnostics preserve actionable browser failure categories", () => {
  assert.equal(normalizePortalDiagnosticCode("CDP_UNAVAILABLE", "connect ECONNREFUSED"), "CDP_PORT_UNREACHABLE");
  assert.equal(normalizePortalDiagnosticCode("AUTH_REQUIRED"), "LOGIN_REQUIRED");
  assert.equal(normalizePortalDiagnosticCode("RISK_CONTROL"), "CAPTCHA_REQUIRED");
  assert.equal(normalizePortalDiagnosticCode("USER_BROWSER_CONTEXT_MISSING"), "DOMAIN_TAB_MISSING");
});

test("profile revisions snapshot all candidate data except revision history", () => {
  const revision = createProfileRevision(profile, "manual_save");
  assert.equal(revision.snapshot.targetRoles, profile.targetRoles);
  assert.equal("facts" in revision.snapshot, true);
  assert.equal("evidenceLibrary" in revision.snapshot, true);
  assert.equal("revisions" in revision.snapshot, false);
});

test("analysis and preflight preserve explainable workflow", () => {
  const result = analyzeJob(job, profile);
  assert.ok(result.score >= 0 && result.score <= matchScoreMax);
  assert.ok(result.evidence.length > 0);
  assert.ok(getInterviewPreflight(job, profile).length > 0);
});

test("local fallback remains conservative for AI product roles without formal product and production AI evidence", () => {
  const fallbackProfile = {
    ...emptyProfile,
    city: "广州",
    targetRoles: "AI 产品经理",
    workHistory: [{ id: "security_work", company: "安全公司", title: "高级项目经理", startDate: "2020-01", endDate: "", location: "广州", responsibilities: "网络安全项目交付与团队协调", achievements: "", tools: "", source: "user" as const, status: "confirmed" as const }],
    evidenceLibrary: [{ id: "rag_learning", title: "RAG 智能问答学习项目", context: "个人学习", role: "独立学习", actions: "完成知识库与原型验证", results: "", metrics: "", projectType: "learning" as const, ownership: "owned" as const, validation: "非生产环境", source: "user" as const, status: "confirmed" as const, createdAt: "2026-08-12", updatedAt: "2026-08-12" }],
  };
  const result = analyzeJob(job, fallbackProfile);
  assert.ok(result.score <= 45);
  assert.ok(result.gaps.some((item) => item.includes("正式产品岗位经历")));
  assert.ok(result.gaps.some((item) => item.includes("生产级 AI 项目")));
});

test("model failure fallback cannot over-score an AI product job without confirmed product and production AI evidence", () => {
  const confirmedProfile = {
    ...emptyProfile,
    targetRoles: "AI 产品经理",
    workHistory: [{ id: "security_work", company: "安全公司", title: "高级项目经理", startDate: "2020-01", endDate: "", location: "广州", responsibilities: "网络安全项目交付与团队协调", achievements: "", tools: "", source: "user" as const, status: "confirmed" as const }],
  };
  const optimistic = { ...analyzeJob(job, confirmedProfile), score: 100, gaps: [] };
  const guarded = applyModelFallbackSafetyCap(job, confirmedProfile, optimistic);
  const snapshot = createAnalysisSnapshot(job, confirmedProfile, undefined, optimistic, { executionPath: "model_fallback", fallbackReason: "模型服务超时" });
  assert.equal(guarded.score, 45);
  assert.equal(snapshot.score, 45);
  assert.ok(snapshot.gaps.some((item) => item.includes("正式产品岗位经历")));
  assert.ok(snapshot.gaps.some((item) => item.includes("生产级 AI 项目")));
});

test("confirmed availability is available to interview preflight even when stored in legacy constraints", () => {
  const availabilityProfile = { ...emptyProfile, constraints: "广州、双休、马上到岗", preferences: { ...emptyProfile.preferences, availability: "" } };
  assert.equal(confirmedAvailability(availabilityProfile), "马上到岗");
  assert.equal(getInterviewPreflight(job, availabilityProfile).find((item) => item.label === "到岗时间")?.state, "pass");
});

test("confirmed availability is shared by profile gaps and interview preflight", () => {
  const savedInConfirmedFact = {
    ...emptyProfile,
    facts: [{ id: "constraint_1", field: "constraints" as const, label: "求职条件", value: "广州、双休、马上到岗", source: "user" as const, status: "confirmed" as const }],
  };
  assert.equal(confirmedAvailability(savedInConfirmedFact), "马上到岗");
  assert.equal(profileCompletionGapItems(savedInConfirmedFact).some((item) => item.id === "availability"), false);
  assert.equal(getInterviewPreflight(job, savedInConfirmedFact).find((item) => item.label === "到岗时间")?.detail, "已记录：马上到岗");
});

test("local scoring uses confirmed structured history, education and credentials", () => {
  const structuredProfile = {
    ...emptyProfile,
    city: "广州",
    workHistory: [{ id: "work_1", company: "安全公司", title: "项目经理", startDate: "2019-01", endDate: "2023-01", location: "广州", responsibilities: "项目交付与客户协调", achievements: "", tools: "", source: "user" as const, status: "confirmed" as const }],
    educations: [{ id: "edu_1", degree: "本科", institution: "大学", major: "计算机", startDate: "", endDate: "", details: "", source: "user" as const, status: "confirmed" as const }],
    certifications: [{ id: "cert_1", name: "CISP", issuer: "", date: "", note: "", status: "confirmed" as const }],
  };
  const result = analyzeJob(createJob({ title: "网络安全项目经理", company: "测试", source: "手工 JD", sourceUrl: "", location: "广州", salary: "", workMode: "", description: "要求本科及以上学历、CISP 证书，负责网络安全项目交付。" }), structuredProfile);
  assert.ok(result.evidence.some((item) => item.includes("工作经历")));
  assert.ok(result.evidence.some((item) => item.includes("教育经历")));
  assert.ok(result.evidence.some((item) => item.includes("证书")));
  assert.ok(!result.gaps.some((item) => item.includes("工作或项目经历")));
});

test("job source versions retain field-level import provenance", () => {
  const imported = createJob({ title: "AI 产品经理", company: "示例公司", source: "手工 JD", sourceUrl: "", location: "广州", salary: "20K", workMode: "双休", description: "负责 AI 产品规划", fieldEvidence: [{ field: "title", value: "AI 产品经理", source: "parsed", confidence: "medium", excerpt: "职位：AI 产品经理" }] });
  assert.equal(imported.sourceVersions[0].fieldEvidence[0].source, "parsed");
  assert.equal(imported.sourceVersions[0].fieldEvidence[0].excerpt, "职位：AI 产品经理");
});

test("Tianyancha MCP is optional and never blocks company analysis", async () => {
  const originalUrl = process.env.TYC_MCP_URL;
  const originalKey = process.env.TYC_MCP_API_KEY;
  delete process.env.TYC_MCP_URL;
  delete process.env.TYC_MCP_API_KEY;
  try {
    const report = await queryCompanyIntegrity("示例科技有限公司");
    assert.equal(report.status, "not_configured");
    assert.equal(report.riskLevel, "unknown");
    assert.match(report.summary, /不受影响/);
  } finally {
    if (originalUrl === undefined) delete process.env.TYC_MCP_URL; else process.env.TYC_MCP_URL = originalUrl;
    if (originalKey === undefined) delete process.env.TYC_MCP_API_KEY; else process.env.TYC_MCP_API_KEY = originalKey;
  }
});

test("AI and local analysis paths share the six structured JD fields and evidence contract", () => {
  const local = analyzeJob(job, profile).jdAnalysis;
  const fields = ["responsibilities", "hardRequirements", "implicitRequirements", "keywords", "idealCandidate", "coreCapabilities"] as const;
  for (const field of fields) assert.ok(Array.isArray(local[field]));
  assert.ok(Array.isArray(local.evidence));
  const validated = validateJobAnalysisResult({ score: 72, evidence: ["match"], gaps: [], redFlags: [], jdAnalysis: { responsibilities: ["r"], hardRequirements: ["h"], implicitRequirements: ["i"], keywords: ["AI"], idealCandidate: ["p"], coreCapabilities: ["c"], confidence: "high", evidence: [{ field: "responsibilities", source: "jd", detail: "JD 原文片段" }] } });
  assert.deepEqual(validated.jdAnalysis.responsibilities, ["r"]);
  assert.equal(validated.jdAnalysis.evidence[0].source, "jd");
});

test("freelance status is neutralized unless the JD explicitly makes continuity a hard requirement", () => {
  const modelResult = validateJobAnalysisResult({ score: 50, evidence: [], gaps: [], redFlags: ["当前自由职业，可能缺乏稳定团队协作和长期产品迭代环境"], jdAnalysis: {} });
  const profileWithFreelance = { narrative: { experience: "自由职业网络安全顾问" } };
  const neutralized = neutralizeEmploymentStatusInference(modelResult, "负责 AI 产品规划与跨部门协作", profileWithFreelance);
  assert.equal(neutralized.redFlags.length, 0);
  assert.ok(neutralized.gaps.some((item) => item.includes("全职回归意愿")));
  const retained = neutralizeEmploymentStatusInference(modelResult, "要求连续全职经历，必须在职", profileWithFreelance);
  assert.equal(retained.redFlags.length, 1);
});

test("analysis snapshots retain a reason and detect changed profile evidence", () => {
  const initial = createAnalysisSnapshot(job, profile, undefined, undefined, { executionPath: "model_fallback", fallbackReason: "model unavailable" });
  assert.equal(initial.reason, "initial");
  assert.equal(initial.executionPath, "model_fallback");
  assert.equal(initial.fallbackReason, "model unavailable");
  const analyzed = { ...job, analysisHistory: [initial] };
  assert.equal(determineAnalysisReason(analyzed, { ...profile, strengths: `${profile.strengths}、需求拆解` }), "profile_updated");
});

test("profile changes identify only affected analyzed jobs for local reanalysis", () => {
  const initial = createAnalysisSnapshot(job, profile);
  const unchanged = { ...job, id: "unchanged", analysisHistory: [initial] };
  const changed = { ...job, id: "changed", analysisHistory: [initial] };
  assert.equal(jobsNeedingReanalysis([unchanged], profile).length, 0);
  assert.equal(jobsNeedingReanalysis([changed], { ...profile, strengths: `${profile.strengths}；新增已确认成果` }).map((item) => item.id)[0], "changed");
});

test("configured red lines veto a job and preferences stay explainable", () => {
  const configured = { ...profile, preferences: { ...profile.preferences, dealBreakers: ["单休"], mustHaves: ["双休"], targetIndustries: ["AI"] }, searchConfig: { ...profile.searchConfig, targetCompanies: ["测试公司"] } };
  const result = analyzeJob({ ...job, description: `${job.description} 单休` }, configured);
  assert.equal(result.score, 0);
  assert.ok(result.redFlags.some((item) => item.includes("用户硬性排除")));
  assert.ok(result.evidence.some((item) => item.includes("目标公司")));
});

test("new jobs retain their first JD source version", () => {
  assert.equal(job.sourceVersions.length, 1);
  assert.equal(job.sourceVersions[0].description, job.description);
  assert.deepEqual(job.tags, []);
  assert.match(job.capturedReason, /手工 JD/);
});

test("assistant keeps requests within product and profile-confirmation boundaries", () => {
  const platformReply = answerAssistant("怎样获取 Cookie 自动投递？", profile, job);
  assert.match(platformReply.answer, /Cookie/);
  assert.match(platformReply.answer, /不会/);
  const updateReply = answerAssistant("补充经历：我负责跨部门协调并将交付周期缩短 20%。", profile, job);
  assert.equal(updateReply.profileUpdate?.field, "experience");
  assert.match(updateReply.answer, /确认/);
});

test("materials and interview packages stay job-scoped", () => {
  const material = generateCvOutline(job, profile, 1);
  const interview = generateInterviewPackage(job, profile, 1);
  assert.equal(material.jobId, job.id);
  assert.equal(material.version, 1);
  assert.equal(interview.jobId, job.id);
  assert.equal(interview.basis, "initial");
  assert.ok(interview.questions.some((question) => question.category === "HR"));
});

test("security and AI jobs receive role-specialized local interview questions", () => {
  const securityJob = { ...job, title: "网络安全项目经理", description: "负责网络安全建设、等保合规、风险评估和项目交付。" };
  const aiJob = { ...job, title: "AI 产品经理", description: "负责大模型、RAG 智能问答产品规划和上线评估。" };
  const securityQuestions = generateInterviewPackage(securityJob, profile, 1).questions.map((item) => item.id);
  const aiQuestions = generateInterviewPackage(aiJob, profile, 1).questions.map((item) => item.id);
  assert.ok(securityQuestions.includes("specialty-security-risk"));
  assert.ok(aiQuestions.includes("specialty-ai-value"));
});

test("confirmed project evidence is reusable without promoting unconfirmed facts", () => {
  const evidenceProfile = {
    ...profile,
    evidenceLibrary: [
      { id: "evidence_confirmed", title: "智能问答项目", context: "客服效率提升", role: "负责需求协同", actions: "访谈业务并协调研发上线", results: "覆盖三个业务团队", metrics: "交付周期缩短 20%", source: "user" as const, status: "confirmed" as const, createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z" },
      { id: "evidence_pending", title: "未确认案例", context: "", role: "待确认", actions: "待确认", results: "不应引用", metrics: "", source: "resume" as const, status: "needs_confirmation" as const, createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z" },
    ],
  };
  const material = generateCvOutline(job, evidenceProfile, 1);
  const interview = generateInterviewPackage(job, evidenceProfile, 1);
  assert.match(material.sections.flatMap((section) => section.points).join("\n"), /智能问答项目/);
  assert.doesNotMatch(material.sections.flatMap((section) => section.points).join("\n"), /未确认案例/);
  assert.match(interview.questions.find((question) => question.id === "business-project")!.evidenceHint, /智能问答项目/);
  assert.equal(interview.questions.find((question) => question.id === "business-project")!.suggestedAnswer, undefined);
});

test("model interview suggested answers are retained as model output", () => {
  const interview = generateInterviewPackage(job, profile, 1, [{
    id: "model_1",
    category: "业务",
    kind: "high_frequency",
    question: "请介绍一次跨团队协作。",
    framework: "用 STAR 结构回答。",
    evidenceHint: "已确认的项目交付经历",
    riskHint: "不要编造。",
    suggestedAnswer: "我会结合已确认的项目交付经历，先说明个人职责，再说明具体协作动作和可核验的结果；没有记录的数字会在面试前补充确认。",
  }]);
  const answer = interview.questions[0].suggestedAnswer ?? "";
  assert.match(answer, /已确认的项目交付经历/);
  assert.equal(interview.questions[0].suggestedAnswerSource, "model");
});

test("job-scoped evidence selection favors confirmed evidence relevant to the JD", () => {
  const evidenceProfile = {
    ...profile,
    evidenceLibrary: [
      { id: "evidence_media", title: "新媒体增长活动", context: "内容增长", role: "负责运营", actions: "设计活动", results: "提升互动", metrics: "", source: "user" as const, status: "confirmed" as const, createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-04T00:00:00.000Z" },
      { id: "evidence_rag", title: "RAG 智能问答项目", context: "客服问答效率", role: "需求协同", actions: "访谈业务并推进研发上线", results: "缩短交付周期", metrics: "20%", source: "user" as const, status: "confirmed" as const, createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-02T00:00:00.000Z" },
    ],
  };
  const aiJob = { ...job, description: "负责 RAG 大模型智能问答产品的需求调研、跨部门协同和上线交付。" };
  assert.equal(selectEvidenceForJob(evidenceProfile, aiJob, 1)[0].id, "evidence_rag");
  assert.match(generateInterviewPackage(aiJob, evidenceProfile, 1).questions.find((question) => question.id === "business-project")!.evidenceHint, /RAG/);
});

test("material optimization remains job-scoped and keeps review warnings", () => {
  const material = generateCvOutline(job, profile, 2, { sections: [{ heading: "针对职位的证据", points: ["已确认的跨部门协调与项目交付经历"] }], warnings: ["请补充可核验的项目结果数字"] });
  assert.equal(material.jobId, job.id);
  assert.equal(material.sections[0].heading, "针对职位的证据");
  assert.ok(material.warnings.some((warning) => warning.includes("模型已结合当前 JD 生成定向版本")));
  assert.ok(material.warnings.some((warning) => warning.includes("项目结果")));
  assert.equal(isSafeMaterialForExport(material), true);
});

test("model material output is retained as a job-targeted CV instead of being overwritten by fallback sections", () => {
  const material = generateCvOutline(job, profile, 2, {
    sections: [
      { heading: "岗位匹配摘要", points: ["围绕该岗位的项目交付与跨部门协作经验"] },
      { heading: "需要核对", points: ["确认具体项目结果后再补充数字"] },
    ],
    warnings: [],
    optimizationNotes: [{ before: "原简历按时间罗列经历", after: "优先突出与 JD 交付职责直接相关的经历", reason: "对应岗位核心职责", evidence: "已确认项目交付经历" }],
  });
  assert.equal(material.sections[0].heading, "岗位匹配摘要");
  assert.equal(material.optimizationNotes?.[0].after, "优先突出与 JD 交付职责直接相关的经历");
  assert.match(material.title, /岗位级 CV/);
});

test("optimized cover letter keeps the model's job-specific content", () => {
  const material = generateCoverLetter(job, profile, 1, {
    sections: [{ heading: "求职信", points: ["针对该岗位的核心职责，说明已确认的项目交付经验。"] }, { heading: "发送前核对", points: ["确认联系人和岗位名称"] }],
    warnings: [],
    optimizationNotes: [],
  });
  assert.equal(material.type, "cover_letter");
  assert.equal(material.sections[0].points[0], "针对该岗位的核心职责，说明已确认的项目交付经验。");
});

test("legacy CV material without evidence safety marker cannot be exported", () => {
  const legacy = { ...generateCvOutline(job, profile, 1), warnings: ["旧版本"] };
  assert.equal(isSafeMaterialForExport(legacy), false);
});

test("communication draft stays job-scoped and never becomes an auto-send action", () => {
  const draft = generateCommunicationDraft(job, profile, 1);
  assert.equal(draft.jobId, job.id);
  assert.equal(draft.type, "communication_draft");
  assert.ok(draft.warnings.some((warning) => warning.includes("自动发送")));
  assert.ok(draft.sections.some((section) => section.heading === "建议确认的问题"));
});

test("JSON parser accepts fenced output but does not repair content", () => {
  assert.deepEqual(parseJsonText('```json\n{"ok":true}\n```'), { ok: true });
  assert.throws(() => parseJsonText("不是 JSON"));
});

test("session model requires a valid endpoint, model and key", () => {
  assert.equal(isValidModelBaseUrl("https://api.example.com/v1"), true);
  assert.equal(isValidModelBaseUrl("not-a-url"), false);
  assert.equal(isAllowedModelBaseUrl("deepseek", "https://api.deepseek.com"), true);
  assert.equal(isAllowedModelBaseUrl("deepseek", "https://internal.example/v1"), false);
  assert.equal(isAllowedModelBaseUrl("custom", "https://api.example.com/v1"), true);
  assert.equal(isAllowedModelBaseUrl("custom", "http://127.0.0.1:11434/v1"), false);
  assert.equal(isAllowedModelBaseUrl("custom", "https://192.168.1.1/v1"), false);
  assert.equal(isAllowedModelBaseUrl("local", "http://127.0.0.1:11434/v1"), true);
  assert.equal(isAllowedModelBaseUrl("local", "https://api.example.com/v1"), false);
  assert.equal(isLoopbackModelUrl("http://localhost:1234/v1"), true);
  assert.equal(isSessionModelConfigured({ enabled: true, provider: "deepseek", baseUrl: "https://api.deepseek.com", model: "deepseek-v4-flash", apiKey: "key" }), true);
  assert.equal(isSessionModelConfigured({ enabled: true, provider: "custom", baseUrl: "https://api.example.com/v1", model: "example-chat", apiKey: "key" }), true);
  assert.equal(isSessionModelConfigured({ enabled: true, provider: "custom", baseUrl: "", model: "example-chat", apiKey: "key" }), false);
});

test("local API guard and LinkedIn proxy validation stay loopback-only by default", () => {
  assert.equal(isLoopbackHost("localhost:3000"), true);
  assert.equal(isLoopbackHost("127.0.0.1:3000"), true);
  assert.equal(isLoopbackHost("app.example.com"), false);
  assert.equal(isLocalApiRequest(new Headers({ host: "localhost:3000", origin: "http://localhost:3000" })), true);
  assert.equal(isLocalApiRequest(new Headers({ host: "app.example.com", origin: "https://app.example.com" })), false);
  assert.equal(validateProxy("http://127.0.0.1:7897"), "http://127.0.0.1:7897/");
  assert.throws(() => validateProxy("https://proxy.example.com:7897"));
});

test("model settings expose official providers plus compatible remote and local endpoints", () => {
  assert.equal(modelProviders.length, 11);
  assert.ok(modelProviders.some((provider) => provider.id === "anthropic" && provider.protocol === "anthropic"));
  assert.ok(modelProviders.some((provider) => provider.id === "qwen"));
  assert.ok(modelProviders.some((provider) => provider.id === "custom"));
  assert.ok(modelProviders.some((provider) => provider.id === "openrouter"));
  assert.ok(modelProviders.some((provider) => provider.id === "local"));
});

test("model response reader supports OpenAI-compatible chat completions", () => {
  assert.equal(extractResponseText({ choices: [{ message: { content: "OK" } }] }), "OK");
  assert.equal(extractResponseText({ choices: [{ message: { content: [{ text: "A" }, { text: "B" }] } }] }), "A\nB");
});

test("model errors translate rate limits and non-JSON responses into safe user messages", () => {
  const limited = modelRequestError(new Error("upstream_rate_limited"));
  assert.equal(limited.code, "upstream_rate_limited");
  assert.match(limited.message, /请求过于频繁/);
  const invalid = modelRequestError(new Error("upstream_non_json_response"));
  assert.equal(invalid.code, "upstream_non_json_response");
  assert.ok(!invalid.message.includes("Unexpected token"));
});

test("model discovery uses the provider models endpoint", () => {
  assert.equal(modelListUrl("https://api.deepseek.com", "deepseek"), "https://api.deepseek.com/models");
  assert.throws(() => modelListUrl("https://example.com/v1/chat/completions", "deepseek"));
});

test("JD version diff identifies changed decision fields", () => {
  const previous = job.sourceVersions[0];
  const current = { ...previous, id: "source_new", salary: "25-35K", workMode: "双休，办公室办公", description: `${previous.description}\n新增：需要英文沟通。` };
  const diffs = diffJobSourceVersions(current, previous);
  assert.deepEqual(diffs.map((item) => item.field), ["salary", "workMode", "description"]);
  assert.match(summarizeJobVersionDiff(diffs), /薪资/);
});

test("portal statuses distinguish public search from user confirmation", () => {
  const liepin = portals.find((portal) => portal.id === "liepin")!;
  const boss = portals.find((portal) => portal.id === "boss")!;
  const linkedin = portals.find((portal) => portal.id === "linkedin")!;
  assert.equal(getPortalStatus(liepin, false).health, "always_available");
  assert.equal(getPortalStatus(liepin, true).health, "always_available");
  assert.equal(getPortalStatus(boss, false).health, "user_confirmation");
  assert.equal(getPortalStatus(boss, false, [{ id: "boss", confirmedAt: "2026-08-04T00:00:00.000Z" }]).health, "user_confirmed");
  assert.equal(getPortalStatus(linkedin, false).health, "user_confirmation");
  assert.equal(getPortalStatus(linkedin, false, [], false, true).health, "ready");
});

test("portal session status does not block an existing but uncertain login session", () => {
  const status = portalSessionResponse("boss", {
    browserReady: true,
    pageReady: true,
    authState: "auth_unknown",
    canSearch: true,
    diagnosticCode: "UNKNOWN",
    recoveryAction: "可刷新或直接尝试搜索",
  });
  assert.equal(status.canSearch, true);
  assert.equal(status.configured, true);
  assert.equal(status.authState, "auth_unknown");
});

test("portal session status keeps missing pages blocked without calling them logged out", () => {
  const status = portalSessionResponse("zhilian", {
    browserReady: true,
    pageReady: false,
    authState: "page_missing",
    canSearch: false,
    diagnosticCode: "DOMAIN_TAB_MISSING",
  });
  assert.equal(status.canSearch, false);
  assert.equal(status.configured, false);
  assert.equal(status.authState, "page_missing");
});

test("verified portal access survives same-day inconclusive status checks but not explicit logout signals", () => {
  const verifiedAt = "2026-08-25T02:00:00.000Z";
  const now = new Date("2026-08-25T10:00:00.000Z");
  assert.equal(retainVerifiedPortalAccess(verifiedAt, { authState: "auth_unknown", diagnosticCode: "SESSION_NOT_VERIFIABLE", canSearch: false }, now), true);
  assert.equal(retainVerifiedPortalAccess(verifiedAt, { authState: "login_required", diagnosticCode: "LOGIN_REQUIRED", canSearch: false }, now), false);
});

test("mock feedback does not fabricate candidate facts", () => {
  const feedback = reviewAnswer("我协调研发和运营完成了项目，并将交付周期缩短 20%。");
  assert.ok(feedback.length > 0);
  assert.ok(feedback.every((item) => typeof item === "string"));
});

test("short mock answers trigger a focused follow-up", () => {
  const result = evaluateMockAnswer("我负责过这个项目。");
  assert.ok(result.followUp);
  assert.ok(result.feedback.length > 0);
});

test("complete mock answers can move on without follow-up", () => {
  const result = evaluateMockAnswer("我负责协调研发、运营和客户团队推进智能问答项目。项目初期的挑战是需求不断变化，我把关键流程拆成每周确认的里程碑，并组织复盘处理卡点。最终上线后将交付周期缩短 20%，覆盖三个业务团队，也沉淀了可复用的需求确认模板。");
  assert.equal(result.followUp, null);
  assert.deepEqual(reviewAnswer("我负责协调研发、运营和客户团队推进智能问答项目。项目初期的挑战是需求不断变化，我把关键流程拆成每周确认的里程碑，并组织复盘处理卡点。最终上线后将交付周期缩短 20%，覆盖三个业务团队，也沉淀了可复用的需求确认模板。"), result.feedback);
});

test("backup format excludes unknown top-level data and validates its schema", () => {
  const profileWithEvidence = { ...profile, evidenceLibrary: [{ id: "evidence_backup", title: "可恢复项目", context: "测试", role: "负责协调", actions: "完成交付", results: "已上线", metrics: "", source: "user" as const, status: "confirmed" as const, createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z" }] };
  const backup = createBackup({ profile: profileWithEvidence, jobs: [job], interviews: [], mockSessions: [], materials: [] });
  assert.equal(backup.schemaVersion, 1);
  assert.equal(parseBackup(backup)?.jobs[0].id, job.id);
  assert.equal(parseBackup(backup)?.profile.evidenceLibrary[0].title, "可恢复项目");
  assert.equal(parseBackup({ ...backup, schemaVersion: 2 }), null);
});

test("online jobs become stale after three days without a recheck", () => {
  const oldJob = { ...job, availability: "online" as const, lastVerifiedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString() };
  assert.equal(effectiveAvailability(oldJob), "stale");
  assert.equal(effectiveAvailability({ ...oldJob, lastVerifiedAt: new Date().toISOString() }), "online");
});

test("follow-up reminders only include active application states", () => {
  const due = { ...job, applicationStatus: "applied" as const, followUpAt: new Date(Date.now() - 60_000).toISOString() };
  assert.equal(isFollowUpDue(due), true);
  assert.equal(isFollowUpDue({ ...due, applicationStatus: "offer" }), false);
  assert.equal(isFollowUpDue({ ...due, applicationStatus: "offer_declined" }), false);
  assert.equal(isFollowUpDue({ ...due, applicationStatus: "no_response" }), false);
  assert.equal(isFollowUpDue({ ...due, applicationStatus: "interview_scheduled" }), true);
});

test("silent follow-up recommendations stay local and use application history", () => {
  const appliedAt = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
  const recommendation = getFollowUpRecommendation({ ...job, applicationStatus: "applied", appliedAt, followUpAt: undefined, applicationEvents: [] });
  assert.ok(recommendation);
  assert.match(recommendation!.reason, /投递后/);
  assert.equal(getFollowUpRecommendation({ ...job, applicationStatus: "offer", appliedAt, followUpAt: undefined, applicationEvents: [] }), null);
});

test("application results retain written tests and explicit offer decisions", () => {
  const event: import("../src/lib/domain").ApplicationEvent = { id: "event_1", createdAt: "2026-08-08T00:00:00.000Z", outcome: "written_test", note: "完成笔试" };
  const offer: import("../src/lib/domain").ApplicationEvent = { id: "event_2", createdAt: "2026-08-08T00:00:00.000Z", outcome: "offer", note: "收到 Offer", offerDecision: "pending", offerDetails: "待比较" };
  assert.equal(event.outcome, "written_test");
  assert.equal(offer.offerDecision, "pending");
  const simulation: import("../src/lib/domain").ApplicationEvent = { id: "event_3", createdAt: "2026-08-08T00:00:00.000Z", outcome: "interview", note: "模拟", isSimulation: true };
  assert.equal(simulation.isSimulation, true);
});

test("mock interview sessions persist scenario and practice goal", () => {
  const session: import("../src/lib/domain").MockInterviewSession = { id: "mock_1", jobId: job.id, packageVersion: 1, startedAt: "2026-08-08T00:00:00.000Z", updatedAt: "2026-08-08T00:00:00.000Z", scenario: "professional", practiceGoal: "on_the_spot", answers: [] };
  assert.equal(session.scenario, "professional");
  assert.equal(session.practiceGoal, "on_the_spot");
});

test("task runs retain only redacted execution summaries", () => {
  const task = createTaskRun("ai_analysis", "model request key sk-secret-value");
  assert.equal(task.status, "queued");
  assert.equal(task.phase, "queued");
  assert.ok(!task.inputSummary.includes("secret-value"));
});

test("task runs support recoverable local lifecycle transitions", () => {
  const running = transitionTaskRun(createTaskRun("portal_search", "BOSS AI 产品经理"), "running");
  const failed = transitionTaskRun(running, "failed", "bearer secret-token timeout");
  assert.ok(running.startedAt);
  assert.equal(running.phase, "running");
  assert.ok(failed.finishedAt);
  assert.equal(failed.phase, "failed");
  assert.equal(failed.status, "failed");
  assert.ok(!failed.errorSummary!.includes("secret-token"));
});

test("stale task runs are marked timed out instead of remaining active forever", () => {
  const task = transitionTaskRun(createTaskRun("ai_analysis", "旧任务"), "running");
  const recovered = recoverStaleTaskRuns([task], Date.parse(task.startedAt!) + 16 * 60 * 1000);
  assert.equal(recovered[0].status, "timed_out");
  assert.match(recovered[0].errorSummary ?? "", /15 分钟/);
});

test("cross-platform orchestration is sequential and isolates a failed portal", async () => {
  const calls: string[] = [];
  const results = await runSequentialPortalSearch(["liepin", "boss", "51job"], { keyword: "AI 产品经理" }, async (portal) => { calls.push(portal); if (portal === "boss") throw new Error("LOGIN_REQUIRED"); return [{ portal }]; });
  assert.deepEqual(calls, ["liepin", "boss", "51job"]);
  assert.equal(results[1].status, "failed");
  assert.equal(results[2].status, "succeeded");
});

test("opening a candidate job records the last viewed time without changing its identity", () => {
  const viewed = withJobViewedAt(job, "2026-08-05T01:02:03.000Z");
  assert.equal(viewed.id, job.id);
  assert.equal(viewed.lastViewedAt, "2026-08-05T01:02:03.000Z");
  assert.equal(viewed.updatedAt, "2026-08-05T01:02:03.000Z");
});

test("similar jobs identify likely duplicate opportunities", () => {
  const duplicate = { ...job, id: "job_duplicate", company: "测试公司有限公司", title: "高级 AI 产品经理", location: "广州" };
  assert.equal(findSimilarJobs(job, [job, duplicate]).length, 1);
});

test("keyword insights use only recorded application outcomes", () => {
  const interviewing = { ...job, id: "job_interview", applicationStatus: "interviewing" as const };
  const insights = buildKeywordInsights([job, interviewing]);
  const ai = insights.find((item) => item.keyword === "AI");
  assert.deepEqual(ai, { keyword: "AI", opportunities: 2, applied: 1, interviews: 1 });
});

test("calibration suggestions remain explainable and never mutate jobs", () => {
  const samples: JobWorkspace[] = Array.from({ length: 3 }, (_, index) => ({ ...job, id: `calibration_${index}`, applicationStatus: "applied", description: "AI 产品经理" }));
  samples[0] = { ...samples[0], applicationStatus: "interviewing" };
  const suggestions = buildCalibrationSuggestions(samples);
  assert.ok(suggestions.some((item) => item.keyword === "AI"));
  assert.equal(samples[0].applicationStatus, "interviewing");
});

test("conversion insights segment real outcomes by platform, role and match band", () => {
  const insights = buildConversionInsights([{ ...job, source: "BOSS", score: 75, applicationStatus: "interviewing" }, { ...job, id: "job_2", source: "BOSS", score: 75, applicationStatus: "applied" }]);
  assert.ok(insights.some((item) => item.dimension === "platform" && item.label === "BOSS"));
  assert.ok(insights.some((item) => item.dimension === "match" && item.label.includes(String(matchScoreThresholds.high))));
});

test("candidate ranking favors high-priority online jobs", () => {
  const onlineHigh = { ...job, id: "job_online_high", priority: "high" as const, availability: "online" as const, lastVerifiedAt: new Date().toISOString(), score: 70 };
  const deferred = { ...job, id: "job_deferred", priority: "deferred" as const, availability: "unknown" as const, score: 90 };
  assert.equal(rankJobsForReview([deferred, onlineHigh])[0].id, "job_online_high");
});

test("job comparison reuses existing availability and score conclusions", () => {
  const online = { ...job, id: "job_compare_online", score: 72, availability: "online" as const, lastVerifiedAt: new Date().toISOString() };
  const offline = { ...job, id: "job_compare_offline", score: 90, availability: "offline" as const };
  const comparison = buildJobComparison([offline, online]);
  assert.equal(comparison[0].job.id, offline.id);
  assert.match(comparison.find((item) => item.job.id === offline.id)!.conclusion, /下线/);
});

test("document text cleanup drops markdown image references and rejects empty PDF output", () => {
  const text = normalizeDocumentText("![avatar](photo.png)\n\nCandidate led product requirement analysis, cross-team delivery coordination, and reusable operating-process improvements across several projects.\n");
  assert.ok(hasUsableDocumentText(text));
  assert.equal(hasUsableDocumentText("![image](blank.png)"), false);
});

test("project evidence extraction separates multiple projects without inventing missing outcomes", () => {
  const projects = extractProjectEvidenceLocally(`项目经历
RAG 智能问答系统
面向客服知识查询场景，负责需求访谈、知识库梳理和交付协调。
上线后交付周期缩短 20%。

视频内容生产流程优化项目
本人牵头梳理制作流程，协调运营与研发搭建自动化模板。
`);
  assert.equal(projects.length, 2);
  assert.equal(projects[0].title, "RAG 智能问答系统");
  assert.match(projects[0].actions, /需求访谈/);
  assert.match(projects[0].metrics, /20%/);
  assert.equal(projects[1].title, "视频内容生产流程优化项目");
  assert.equal(projects[1].results, "");
  assert.equal(projects[1].metrics, "");
});

test("project evidence extraction keeps AI works independent and reviewable", () => {
  const projects = extractProjectEvidenceLocally(`项目经历
AI 简历助手
背景：帮助求职者整理多份简历资料。
本人职责：负责需求梳理、流程设计和页面验证。
关键行动：搭建结构化解析流程并测试字段确认。
结果：完成首版可用流程，指标：识别 3 个资料模块。
AI 面试教练
背景：为不同岗位生成面试准备内容。
本人职责：负责问题框架和追问逻辑。
关键行动：设计 HR、业务和专业场景。
结果：形成 4 类面试场景。
AI 职位分析平台
背景：帮助用户理解职位要求与个人匹配度。
本人职责：负责 JD 字段拆解和匹配说明。
关键行动：建立职责、硬性要求和证据对照。
结果：支持职位级分析。`);
  assert.equal(projects.length, 3);
  assert.deepEqual(projects.map((item) => item.title), ["AI 简历助手", "AI 面试教练", "AI 职位分析平台"]);
  assert.ok(projects.every((item) => item.role && item.actions));
  assert.match(projects[0].results, /完成首版可用流程/);
  assert.match(projects[0].metrics, /3/);
  assert.match(projects[1].results, /形成 4 类面试场景/);
  assert.equal(projects[2].metrics, "");
  assert.ok(projects.every((item) => item.evidenceLevel === "needs_confirmation"));
});

test("project evidence extraction keeps Markdown project blocks intact across blank lines", () => {
  const projects = extractProjectEvidenceLocally(`### 项目经历

###### 网络安全运营项目 项目经理 2019.10-2022.11

- 1. 网络安全合规运营

● 负责制定信息系统安全等级和渗透策略。

重大活动安全保障运营项目 项目经理 2019.10-2022.11

- 1. 网站安全事件监控与处置

● 在 5-10 分钟内完成告警通告。

### 教育经历

示例大学 本科 计算机科学与技术 2010-2014`);
  assert.equal(projects.length, 2);
  assert.equal(projects[0].title, "网络安全运营项目 项目经理 2019.10-2022.11");
  assert.match(projects[0].actions, /制定信息系统安全等级/);
  assert.equal(projects[1].title, "重大活动安全保障运营项目 项目经理 2019.10-2022.11");
  assert.match(projects[1].metrics, /5-10/);
});

test("project evidence extraction does not promote numbered project subtasks into projects", () => {
  const projects = extractProjectEvidenceLocally(`项目经历
数据安全运营项目 项目经理 2019.10-2022.11
- 1. 数据安全平台和技术手段建设
● 负责调研平台能力并提出优化建议。
- 2. 系统安全架构设计
● 输出安全架构设计方案。
南网数据研究院安全建设规划项目 项目经理 2019.12-2020.06
本人带领团队完成需求调研和安全建设规划。`);
  assert.equal(projects.length, 2);
  assert.equal(projects[0].title, "数据安全运营项目 项目经理 2019.10-2022.11");
  assert.match(projects[0].actions, /调研平台能力/);
  assert.equal(projects[1].title, "南网数据研究院安全建设规划项目 项目经理 2019.12-2020.06");
});

test("search strategy maps confirmed preferences without pretending unsupported filters", () => {
  const plan = createSearchPlan({ ...emptyProfile, city: "广州", targetRoles: "AI 产品经理、AI 项目经理", salary: "20K 以上", preferences: { ...emptyProfile.preferences, salaryRange: "20K 以上", workMode: "双休", dealBreakers: ["长期驻场"] } });
  assert.equal(plan.keyword, "AI 产品经理");
  assert.equal(plan.city, "广州");
  assert.equal(portalCityCode("boss", "广州"), "101280100");
  assert.equal(liepinSalaryCode("20K 以上"), "3");
  assert.match(plan.notes.join(" "), /人工复核/);
});

test("upskill plans are job-scoped and never invent work history", () => {
  const plan = buildUpskillPlan({ ...job, gaps: ["需要补充 AI 项目证据"] }, profile);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].status, "not_started");
  assert.match(plan[0].evidenceOfCompletion, /不能替代正式工作经历/);
});
