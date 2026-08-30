import { CandidateProfile, JobWorkspace, MaterialPackage, matchScoreThresholds } from "./domain";
import { selectEvidenceForJob } from "./evidence-selection";
import { confirmedProfileContext, confirmedProfileText } from "./profile-context";

export type MaterialContent = Pick<MaterialPackage, "sections" | "warnings" | "optimizationNotes">;
export const verifiedMaterialWarning = "可导出正文仅使用已确认的结构化经历、证书和项目证据；模型生成内容不会直接写入正文。";

export function isSafeMaterialForExport(material: MaterialPackage) {
  return material.type !== "cv_outline" || material.warnings.includes(verifiedMaterialWarning);
}

function signature(value: string) {
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function materialBasis(job: JobWorkspace, profile: CandidateProfile, version: number): Pick<MaterialPackage, "basis" | "jdSignature" | "profileSignature"> {
  const previousJd = job.sourceVersions[1]?.description;
  return {
    basis: version === 1 ? "initial" : previousJd && previousJd !== job.description ? "jd_updated" : "feedback",
    jdSignature: signature([job.title, job.company, job.description].join("\n")),
    profileSignature: signature(confirmedProfileText(profile)),
  };
}

function splitEvidence(value: string) {
  return value.split(/[\n；;。]/).map((item) => item.trim()).filter(Boolean).slice(0, 4);
}

function confirmedEvidence(profile: CandidateProfile, job: JobWorkspace) {
  return selectEvidenceForJob(profile, job)
    .map((item) => {
      const result = [item.results, item.metrics].filter(Boolean).join("；");
      return [item.title, item.role, item.actions, result].filter(Boolean).join("：");
    });
}

export function generateCvOutline(job: JobWorkspace, profile: CandidateProfile, version: number, optimized?: MaterialContent): MaterialPackage {
  const confirmed = confirmedProfileContext(profile);
  const reusableEvidence = confirmedEvidence(profile, job);
  const scoreSummary = job.score === undefined
    ? "请先完成初筛分析"
    : `${job.score} 分，${job.score >= matchScoreThresholds.high ? "优先突出匹配优势" : "如实说明相邻经验与转型准备"}`;
  const fallbackSections = [
    { heading: "个人信息与目标", points: [profile.name || "请补充姓名", profile.contact.email || profile.contact.phone || "请补充联系方式", "目标职位：" + job.title, "匹配结论：" + scoreSummary] },
    { heading: "职业摘要", points: splitEvidence([confirmed.basic.targetRoles, confirmed.narrative.strengths, confirmed.narrative.transitionMotivation].filter(Boolean).join("\n")) },
    { heading: "工作经历", points: profile.workHistory.filter((item) => item.status === "confirmed").map((item) => `${item.company} · ${item.title} · ${item.startDate}${item.endDate ? `-${item.endDate}` : "至今"}`).slice(0, 6) },
    { heading: "优先保留的经历证据", points: reusableEvidence.length ? reusableEvidence : ["暂无与当前岗位直接相关的已确认项目证据；请先补充并确认。"] },
    { heading: "可强化的能力证据", points: splitEvidence(confirmed.narrative.strengths || confirmed.skills.map((item) => item.name).join("、")) },
    { heading: "教育、证书与作品", points: [...splitEvidence(confirmed.narrative.education), ...confirmed.educations.map((item) => `${item.institution} · ${item.degree} · ${item.major}`), ...confirmed.certifications.map((item) => item.name), ...profile.portfolios.filter((item) => item.status === "confirmed").map((item) => `${item.name} ${item.url}`)].slice(0, 8) },
    { heading: "针对 JD 的补充说明", points: job.gaps.length ? job.gaps.map((gap) => "需在面试或沟通中如实说明：" + gap) : ["当前未识别出明显资料缺口，仍需核对每项硬性要求。"] },
  ].filter((section) => section.points.length > 0);
  const sections = optimized?.sections?.length ? optimized.sections : fallbackSections;
  const warnings = [
    "这是定向证据提纲，不会修改或覆盖原简历。",
    "请删除无法证明的表述，并补充可核验的项目结果。",
    "最终投递版本必须由用户本人确认。",
    verifiedMaterialWarning,
    ...(optimized?.sections?.length ? ["模型已结合当前 JD 生成定向版本；导出前仍需逐条核对事实、日期、职责和成果。"] : []),
    ...(optimized?.warnings ?? []),
  ].filter((item, index, values) => item.trim() && values.indexOf(item) === index).slice(0, 6);
  const optimizationNotes = optimized?.optimizationNotes?.length
    ? optimized.optimizationNotes
    : sections.slice(0, 4).map((section) => ({ before: "原简历对应内容需人工核对", after: section.points[0] ?? "", reason: `围绕岗位“${job.title}”突出该部分信息`, evidence: reusableEvidence[0] ?? "待补充已确认证据" })).filter((item) => item.after);

  return {
    id: `material_${Date.now()}`,
    jobId: job.id,
    version,
    createdAt: new Date().toISOString(),
    type: "cv_outline",
    title: job.title + " 岗位级 CV 草稿",
    sections,
    warnings,
    optimizationNotes,
    ...materialBasis(job, profile, version),
  };
}

export function generateCommunicationDraft(job: JobWorkspace, profile: CandidateProfile, version: number): MaterialPackage {
  const confirmed = confirmedProfileContext(profile);
  const experience = splitEvidence(confirmed.narrative.experience)[0];
  const strength = splitEvidence(confirmed.narrative.strengths)[0];
  const opening = [
    `您好，我关注到贵司的「${job.title}」岗位。`,
    experience ? `我目前的相关经历是：${experience}。` : "我正在整理与该岗位相关的真实经历，方便的话希望先了解岗位的核心优先级。",
    strength ? `我的可用能力证据包括：${strength}。` : "我愿意结合岗位要求补充可核验的相关案例。",
    "想先确认岗位当前最优先解决的问题，以及后续沟通或面试的安排。谢谢。",
  ];
  const questions = [
    job.workMode ? `工作方式目前标注为“${job.workMode}”，是否还有出差、驻场或弹性安排需要提前确认？` : "该岗位的工作方式、出差和驻场要求分别是什么？",
    job.salary ? `薪资区间目前为“${job.salary}”，薪酬结构和试用期口径是否可以进一步确认？` : "该岗位的薪资范围、薪酬结构和试用期口径分别是什么？",
    job.redFlags[0] ? `岗位分析提示需要确认“${job.redFlags[0]}”，方便说明实际情况吗？` : "该岗位当前最核心的业务目标、团队协作方式和考核重点是什么？",
    job.gaps[0] ? `我希望如实确认“${job.gaps[0]}”这一项的必要程度，避免双方预期不一致。` : "后续面试预计有哪些轮次、分别关注哪些能力？",
  ];

  return {
    id: `communication_${Date.now()}`,
    jobId: job.id,
    version,
    createdAt: new Date().toISOString(),
    type: "communication_draft",
    title: `${job.title} HR 沟通草稿`,
    sections: [
      { heading: "可选开场", points: opening },
      { heading: "建议确认的问题", points: questions },
      { heading: "发送前核对", points: ["删除任何无法证明的经历、数字或技能表述。", "根据实际联系人、沟通阶段和岗位信息调整语气。", "只在用户确认后自行发送；系统不会代发。"] },
    ],
    warnings: ["这是沟通参考草稿，不是自动发送内容。", "职位要求不等同于你的个人经历，请勿直接复制为个人事实。", "如果职位已下线或状态不明，先重新验证再沟通。"],
    ...materialBasis(job, profile, version),
  };
}

export function generateCoverLetter(job: JobWorkspace, profile: CandidateProfile, version: number, optimized?: MaterialContent): MaterialPackage {
  const confirmed = confirmedProfileContext(profile);
  const evidence = confirmedEvidence(profile, job).slice(0, 3);
  const fallbackSections = [
    { heading: "求职信", points: [
      `您好，我关注到贵公司的${job.title}岗位，希望基于真实经历参与后续沟通。`,
      confirmed.basic.targetRoles ? `我的求职方向为：${confirmed.basic.targetRoles}。` : "我正在聚焦与该岗位相邻的真实经验和能力。",
      ...(evidence.length ? evidence : ["请补充一段已确认的相关经历或项目成果。"]),
      `我理解该岗位当前需要关注：${job.gaps[0] ? `并如实说明“${job.gaps[0]}”` : "岗位关键职责、团队协作方式和后续流程"}。`,
      "感谢阅读。如有机会，我愿意结合可核验的项目证据进一步说明。",
    ] },
    { heading: "发送前核对", points: ["删除无法证实的表述。", "根据实际公司、联系人和岗位职责调整语气。", "由用户本人复制、修改并发送；系统不会代发。"] },
  ];
  const sections = optimized?.sections?.length ? optimized.sections : fallbackSections;
  return {
    id: `cover_${Date.now()}`,
    jobId: job.id,
    version,
    createdAt: new Date().toISOString(),
    type: "cover_letter",
    title: `${job.title} 求职信草稿`,
    sections,
    warnings: [
      "本草稿只引用已确认事实或明确标注的缺口。",
      "不要把 JD 要求写成已有经验。",
      ...(optimized?.sections?.length ? ["模型已结合当前 JD 生成定向版本；发送前仍需逐句核对事实和语气。"] : []),
      ...(optimized?.warnings ?? []),
    ],
    optimizationNotes: optimized?.optimizationNotes ?? [],
    ...materialBasis(job, profile, version),
  };
}

export function generateApplicationFields(job: JobWorkspace, profile: CandidateProfile, version: number): MaterialPackage {
  const confirmed = confirmedProfileContext(profile);
  const evidence = confirmedEvidence(profile, job).slice(0, 2);
  return { id: `application_${Date.now()}`, jobId: job.id, version, createdAt: new Date().toISOString(), type: "application_fields", title: `${job.title} 网申字段包`, sections: [
    { heading: "自我介绍（可复制后修改）", points: [`我希望应聘${job.title}。${confirmed.basic.targetRoles ? `当前求职方向为${confirmed.basic.targetRoles}。` : ""}`, ...(evidence.length ? evidence : ["请补充已确认的相关经历。"])] },
    { heading: "项目条目", points: evidence.length ? evidence : ["暂无已确认项目证据，请先回到项目证据库补充。"] },
    { heading: "日期与条件速查", points: [confirmed.preferences.availability ? `到岗时间：${confirmed.preferences.availability}` : "到岗时间：待确认", confirmed.basic.salary || confirmed.preferences.salaryRange ? `薪资期望：${confirmed.basic.salary || confirmed.preferences.salaryRange}` : "薪资期望：待确认", profile.contact.email ? `邮箱：${profile.contact.email}` : "邮箱：待确认"] },
    { heading: "填写提醒", points: ["请按平台字符限制删减后再粘贴。", "不自动填写或提交任何网申页面。", "所有内容应以本人确认事实为准。"] },
  ], warnings: ["字段包用于人工复制，不会访问或提交外部表单。"], ...materialBasis(job, profile, version) };
}
