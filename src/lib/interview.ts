import { CandidateProfile, InterviewPackage, JobWorkspace } from "./domain";
import { getInterviewPreflight } from "./analysis";
import { selectEvidenceForJob } from "./evidence-selection";
import { confirmedProfileText } from "./profile-context";

function specializedQuestions(job: JobWorkspace, projectEvidence: string): InterviewPackage["questions"] {
  const source = `${job.title} ${job.description}`.toLowerCase();
  const questions: InterviewPackage["questions"] = [];
  if (/(网络安全|信息安全|等保|gdpr|iso\s*27001|数据隐私|漏洞|应急响应)/i.test(source)) {
    questions.push({ id: "specialty-security-risk", category: "专业", question: "请说明你如何把安全风险、合规要求和业务交付目标转化为可执行的项目计划？", framework: "先界定资产与合规边界，再说明风险分级、责任人、里程碑、例外处理和向管理层升级的机制。", evidenceHint: projectEvidence || "待补充：一项安全建设、合规测评、漏洞治理或应急保障的真实案例。", riskHint: "不要把客户环境、漏洞细节或团队成员的证书归为个人事实；无法公开的信息只说明处理方法。" });
    questions.push({ id: "specialty-security-incident", category: "业务", question: "当关键系统出现高危风险而业务方担心影响上线时，你如何推动处置？", framework: "说明影响评估、临时控制、修复优先级、业务沟通、验证标准和复盘沉淀。", evidenceHint: projectEvidence || "待补充：一次风险处置中的个人职责边界与结果。", riskHint: "不要承诺绝对零风险；应清楚区分建议、决策人和实际结果。" });
  }
  if (/(ai|人工智能|大模型|rag|agent|智能问答|算法|模型)/i.test(source)) {
    questions.push({ id: "specialty-ai-value", category: "专业", question: "如果业务方希望尽快上线 AI 功能，你会如何判断它是否值得做、能否上线？", framework: "从业务问题、用户流程、数据条件、模型能力边界、评估指标、小范围验证和上线监控逐层回答。", evidenceHint: projectEvidence || "待补充：一项 AI、自动化、内容生产或数字化项目的验证过程。", riskHint: "不能把课程练习或试用工具表述为正式生产经验；需说明数据、幻觉、成本和合规边界。" });
  }
  if (/(项目经理|项目管理|交付|实施|上线|pm)/i.test(source)) {
    questions.push({ id: "specialty-delivery-control", category: "业务", question: "当范围持续变化、资源不足且交付日期固定时，你如何重新制定可执行方案？", framework: "明确范围基线、优先级标准、资源与依赖、变更机制、风险台账和管理层决策点。", evidenceHint: projectEvidence || "待补充：一项跨团队交付中范围、排期或资源冲突的真实案例。", riskHint: "不要只说协调；必须说明个人判断、实际动作和可核验结果。" });
  }
  return questions;
}

export function generateInterviewPackage(job: JobWorkspace, profile: CandidateProfile, version: number, modelQuestions?: InterviewPackage["questions"]): InterviewPackage {
  const title = job.title || "目标岗位";
  const profileEvidence = confirmedProfileText(profile) || "请补充一段与岗位最相关的真实经历";
  const confirmedEvidence = selectEvidenceForJob(profile, job, 2);
  const projectEvidence = confirmedEvidence.length
    ? confirmedEvidence.slice(0, 2).map((item) => [item.title, item.role, item.results || item.metrics].filter(Boolean).join("；")).join("；")
    : profileEvidence;
  const starEvidence = profile.starLibrary.filter((item) => item.status === "confirmed").slice(0, 3).map((item) => `${item.title}；${item.action}；${item.result}`).join("\n");
  const safeModelQuestions = modelQuestions?.map((item, index) => ({
    ...item,
    id: `model_safe_${index + 1}`,
    evidenceHint: projectEvidence || "待补充：请提供一项已确认、可核验的真实经历或项目证据；不要补写数字、客户、证书或结果。",
    riskHint: "仅使用已确认的个人事实。未确认的数字、项目成果、团队规模、客户、证书和生产经历必须标为待补充。",
    suggestedAnswer: item.suggestedAnswer?.trim() || undefined,
    suggestedAnswerSource: item.suggestedAnswer?.trim() ? "model" as const : undefined,
  }));
  const questions: InterviewPackage["questions"] = safeModelQuestions?.length ? safeModelQuestions : [
    { id: "hr-transition", category: "HR", question: `为什么想转向 ${title}？`, framework: "先讲转型动机，再讲已有相邻经验，最后说明你希望在该岗位解决的业务问题。", evidenceHint: profileEvidence || "待补充：转型动机、相邻经验或个人学习项目边界。", riskHint: "不要把学习经历表述成尚未发生的正式工作经验。" },
    { id: "hr-condition", category: "HR", question: "你对薪资、到岗时间和工作方式有什么预期？", framework: "说明可接受区间、到岗安排和工作条件，并保留沟通空间。", evidenceHint: profile.preferences.availability || profile.salary || "待补充：目标薪资与到岗时间。", riskHint: "避免承诺无法接受的驻场、出差或工作制。" },
    { id: "business-project", category: "业务", question: "请讲一个你推动跨部门协作并解决卡点的案例。", framework: "用 STAR：背景与目标、你的职责、具体行动、量化结果和复盘。", evidenceHint: starEvidence || projectEvidence, riskHint: "明确你个人做了什么，避免把团队成果全部归为个人。" },
    { id: "business-priority", category: "业务", question: `如果 ${title} 的需求、资源和上线时间发生冲突，你会如何取舍？`, framework: "先定义业务目标和影响范围，再列优先级标准，最后给出沟通与风险预案。", evidenceHint: "准备一个需求拆解、排期或方案汇报的真实片段。", riskHint: "不要只说“协调”，需要说明判断标准和落地动作。" },
    { id: "professional-method", category: "专业", question: `你如何理解这个岗位的核心职责，并在入职前三个月建立成果？`, framework: "从 JD 中挑选 2-3 项核心职责，拆成了解业务、完成关键交付、建立协作机制三个阶段。", evidenceHint: job.description.slice(0, 100) || "补充完整 JD", riskHint: "岗位信息不足时先提出待确认问题，不要假设公司内部情况。" },
    { id: "professional-ai", category: "专业", question: "你如何判断 AI 应用项目是否真正产生业务价值？", framework: "说明业务问题、可衡量指标、数据与流程条件、小范围验证和上线后的持续复盘。", evidenceHint: projectEvidence || "待补充：AI 应用或数字化项目的已确认边界与证据。", riskHint: "不要只讲模型能力，必须回到业务指标和交付约束。" },
    { id: "leadership-risk", category: "终面", question: "当项目结果不及预期时，你如何向管理层汇报并推动调整？", framework: "讲清事实、影响、已尝试方案、备选路径和需要的决策支持。", evidenceHint: "准备一次复盘、风险上报或方案调整经历。", riskHint: "避免掩盖问题或把责任完全归因于他人。" },
    { id: "leadership-value", category: "终面", question: `为什么你是 ${title} 的合适人选？`, framework: "用“岗位需要什么—我有哪些证据—仍需补齐什么—我会如何快速补上”形成闭环。", evidenceHint: projectEvidence, riskHint: "诚实说明缺口，重点展示学习速度和相邻能力。" },
  ];
  if (!modelQuestions?.length) questions.push(...specializedQuestions(job, projectEvidence));
  const latestFeedback = job.interviewFeedback[0];
  if (latestFeedback) {
    questions.push({
      id: `feedback-${latestFeedback.id}`,
      category: latestFeedback.round === "HR" ? "HR" : latestFeedback.round === "final" ? "终面" : latestFeedback.round === "professional" ? "专业" : "业务",
      question: "基于上一轮面试的反馈，你会如何补充证据、调整表达并回应追问？",
      framework: "先复述已确认的反馈，再补充真实证据；说明下一次会如何用更清晰的结构回答，避免把猜测当作事实。",
      evidenceHint: latestFeedback.note,
      riskHint: "不要把面试官反馈过度解读为录用承诺；不确定的信息应明确标注为待确认。",
    });
  }
  const normalizedQuestions = questions.map((item) => ({
    ...item,
    kind: item.kind ?? (item.id.startsWith("specialty") ? "surprise" as const : "high_frequency" as const),
  }));
  const gaps = getInterviewPreflight(job, profile).filter((item) => item.state !== "pass").map((item) => `${item.label}：${item.detail}`);
  const now = new Date().toISOString();
  return { id: `interview_${Date.now()}`, jobId: job.id, version, createdAt: now, updatedAt: now, basis: latestFeedback ? "feedback" : version > 1 ? "refresh" : "initial", questions: normalizedQuestions, gaps };
}
