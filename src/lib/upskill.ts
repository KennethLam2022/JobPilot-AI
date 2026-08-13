import { CandidateProfile, JobWorkspace, UpskillItem } from "./domain";

function planForGap(gap: string, job: JobWorkspace, relatedSkills: string) {
  const source = `${gap} ${job.title}`.toLowerCase();
  if (/正式.*经验|工作经历|任职|生产.*经验|b.?端产品/.test(source)) return { action: "这类缺口不能用练习替代正式经历。请准备真实转型叙事：说明相邻经验、当前边界、可承担的岗位层级，并优先选择要求匹配的职位。", evidence: "一份真实转型说明、可接受岗位层级清单，以及后续正式项目或任职机会的记录。" };
  if (/(rag|大模型|ai|agent|幻觉|检索)/i.test(source)) return { action: "完成一个可复核的 AI/RAG 小型验证：定义业务问题，准备测试集，记录检索命中、回答质量、幻觉案例和复盘；明确是否为个人学习项目。", evidence: "问题定义、测试集、评估记录、失败案例和复盘；不得包装为生产上线经验，不能替代正式工作经历。" };
  if (/(调研|prd|需求|产品|mvp|用户)/.test(source)) return { action: "围绕一个真实或模拟业务场景完成用户访谈提纲、PRD、低保真原型、MVP 范围与验收标准，并写明自己的职责边界。", evidence: "访谈提纲、PRD、原型链接或截图、MVP 取舍和验收清单。" };
  if (/(证书|认证)/.test(source)) return { action: "先核对该认证是否为岗位硬要求；如需获取，制定报名、学习和考试计划。未获得前不得写入个人持证或成果。", evidence: "岗位要求摘录、报名或学习计划，或已获得证书的可核验信息。" };
  return { action: relatedSkills ? `围绕“${gap}”完成一次有明确范围的练习，并结合已有能力（${relatedSkills}）留下产出和复盘。` : `围绕“${gap}”完成一次有明确范围的练习，留下可展示产出和复盘。`, evidence: "可提交文档、演示、项目记录或面试口述稿；不能替代正式工作经历。" };
}

export function buildUpskillPlan(job: JobWorkspace, profile: CandidateProfile): UpskillItem[] {
  const gaps = [...new Set([...(job.gaps ?? []), ...(job.redFlags ?? []).filter((item) => !item.includes("排除"))])];
  const fallback = gaps.length ? gaps : ["需要补充与目标岗位直接相关的可核验证据"];
  const relatedSkills = profile.skills.filter((item) => item.status === "confirmed").slice(0, 3).map((item) => item.name).join("、");
  return fallback.slice(0, 8).map((gap, index) => {
    const plan = planForGap(gap, job, relatedSkills);
    return { id: `upskill_${job.id}_${index}_${Date.now()}`, title: gap.replace(/[：:].*?[（(]/g, "").slice(0, 42), gap, action: plan.action, evidenceOfCompletion: plan.evidence, status: "not_started", note: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  });
}
