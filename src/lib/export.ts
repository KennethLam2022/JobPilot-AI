import { JobWorkspace, MaterialPackage, availabilityLabel, formatDate, lifecycleLabel } from "./domain";
import { isSafeMaterialForExport } from "./materials";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";

export function downloadJobMarkdown(job: JobWorkspace) {
  const content = [
    `# ${job.title}`,
    "",
    `- 公司：${job.company || "未填写"}`,
    `- 来源：${job.source}`,
    `- 链接：${job.sourceUrl || "未填写"}`,
    `- 地点：${job.location || "未填写"}`,
    `- 薪资：${job.salary || "未填写"}`,
    `- 收录时间：${formatDate(job.capturedAt)}`,
    `- 在线状态：${availabilityLabel(job.availability)}`,
    `- 处理状态：${lifecycleLabel(job.lifecycle)}`,
    `- 匹配分：${job.score ?? "待分析"}`,
    "",
    "## 原始 JD",
    "",
    job.description,
    "",
    "## 主要缺口",
    "",
    ...(job.gaps.length ? job.gaps.map((item) => `- ${item}`) : ["- 暂无"]),
    "",
    "## 红线提示",
    "",
    ...(job.redFlags.length ? job.redFlags.map((item) => `- ${item}`) : ["- 暂无"]),
    "",
    "## 个人备注",
    "",
    job.notes || "暂无",
    "",
    "## 操作记录",
    "",
    ...job.activityLog.map((activity) => `- ${formatDate(activity.createdAt)}：${activity.summary}`),
    "",
  ].join("\n");
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${job.title.replace(/[\\/:*?"<>|]/g, "_")}-职位记录.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadCandidatePoolMarkdown(jobs: JobWorkspace[]) {
  const content = [
    "# JobPilot AI 候选库索引",
    "",
    `导出时间：${formatDate(new Date().toISOString())}`,
    "",
    "> 此文件不包含简历原件、平台凭据或模型密钥。可由用户自行保存至 Obsidian 等本地知识库。",
    "",
    "| 职位 | 公司 | 来源 | 地点 | 薪资 | 匹配 | 验证状态 | 处理状态 | 最近查看 | 最近验证 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...jobs.map((job) => `| ${job.title} | ${job.company || "未填写"} | ${job.source} | ${job.location || "待确认"} | ${job.salary || "待确认"} | ${job.score ?? "待分析"} | ${availabilityLabel(job.availability)} | ${lifecycleLabel(job.lifecycle)} | ${formatDate(job.lastViewedAt)} | ${formatDate(job.lastVerifiedAt)} |`),
    "",
    "## 下一步建议",
    "",
    ...jobs.map((job) => `- **${job.title}**：${job.availability === "offline" ? "职位已下线，仅保留历史资料。" : job.score === undefined ? "先执行初筛分析。" : job.availability !== "online" ? "先重新验证职位状态。" : job.applicationStatus === "not_applied" ? "可结合匹配结论决定是否人工投递。" : "继续跟踪投递或面试进展。"}`),
    "",
  ].join("\n");
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "JobPilotAI-候选库索引.md";
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadMaterialMarkdown(material: MaterialPackage) {
  if (!isSafeMaterialForExport(material)) throw new Error("该历史材料缺少已确认事实校验标记，请先基于当前已确认资料重新生成后再导出。");
  const content = [
    `# ${material.title}`,
    "",
    `- 生成时间：${formatDate(material.createdAt)}`,
    `- 材料类型：${material.type === "communication_draft" ? "沟通草稿" : "定向 CV 证据提纲"}`,
    "",
    ...material.sections.flatMap((section) => [`## ${section.heading}`, "", ...section.points.map((point) => `- ${point}`), ""]),
    ...(material.optimizationNotes?.length ? ["## Before / After 优化说明", "", ...material.optimizationNotes.flatMap((item) => [`- Before：${item.before}`, `- After：${item.after}`, `- 原因：${item.reason}`, `- 证据：${item.evidence}`, ""])] : []),
    "## 使用提醒",
    "",
    ...material.warnings.map((warning) => `- ${warning}`),
    "",
  ].join("\n");
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${material.title.replace(/[\\/:*?"<>|]/g, "_")}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadApplicationPackageMarkdown(job: JobWorkspace, materials: MaterialPackage[]) {
  const unsafe = latestMaterialsForJob(job.id, materials).filter((material) => !isSafeMaterialForExport(material));
  if (unsafe.length) throw new Error("最终申请包包含未通过事实校验的历史材料，请重新生成定向 CV 后再导出。");
  const lines = [`# ${job.title}｜最终申请包`, "", `公司：${job.company || "未填写"}`, `来源：${job.source}`, `生成时间：${formatDate(new Date().toISOString())}`, "", "> 申请包仅供用户审核、修改和自行投递。系统不会自动提交。", ""];
  for (const material of latestMaterialsForJob(job.id, materials)) {
    lines.push(`## ${material.title} · V${material.version}`, "");
    for (const section of material.sections) lines.push(`### ${section.heading}`, "", ...section.points.map((point) => `- ${point}`), "");
    if (material.optimizationNotes?.length) {
      lines.push("### Before / After 优化说明", "");
      for (const item of material.optimizationNotes) lines.push(`- Before：${item.before}`, `- After：${item.after}`, `- 原因：${item.reason}`, `- 证据：${item.evidence}`, "");
    }
    lines.push("## 使用提醒", "", ...material.warnings.map((warning) => `- ${warning}`), "");
  }
  const content = lines.join("\n");
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${job.title.replace(/[\\/:*?"<>|]/g, "_")}-最终申请包.md`; anchor.click(); URL.revokeObjectURL(url);
}

export function latestMaterialsForJob(jobId: string, materials: MaterialPackage[]) {
  const latest = new Map<MaterialPackage["type"], MaterialPackage>();
  for (const material of materials.filter((item) => item.jobId === jobId)) {
    const current = latest.get(material.type);
    if (!current || material.version > current.version || (material.version === current.version && material.createdAt > current.createdAt)) latest.set(material.type, material);
  }
  return [...latest.values()].sort((left, right) => left.type.localeCompare(right.type));
}

export async function downloadApplicationPackageWord(job: JobWorkspace, materials: MaterialPackage[]) {
  const selectedMaterials = latestMaterialsForJob(job.id, materials);
  if (selectedMaterials.some((material) => !isSafeMaterialForExport(material))) throw new Error("最终申请包包含未通过事实校验的历史材料，请重新生成定向 CV 后再导出。");
  const children = [
    new Paragraph({ text: `${job.title} · 最终申请包`, heading: HeadingLevel.TITLE }),
    new Paragraph(`公司：${job.company || "未填写"}`),
    new Paragraph(`来源：${job.source}`),
    new Paragraph(`生成时间：${formatDate(new Date().toISOString())}`),
    new Paragraph("申请包仅供用户审阅、编辑和自行投递；系统不会自动提交外部平台。"),
    ...selectedMaterials.flatMap((material) => [
      new Paragraph({ text: `${material.title} · V${material.version}`, heading: HeadingLevel.HEADING_1 }),
      new Paragraph(`版本来源：${material.basis === "initial" ? "首次准备" : material.basis === "jd_updated" ? "JD 更新" : material.basis === "feedback" ? "面试反馈后准备" : "用户编辑"}`),
      ...material.sections.flatMap((section) => [
        new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_2 }),
        ...section.points.map((point) => new Paragraph({ text: point, bullet: { level: 0 } })),
      ]),
      ...(material.optimizationNotes?.length ? [
        new Paragraph({ text: "Before / After 优化说明", heading: HeadingLevel.HEADING_2 }),
        ...material.optimizationNotes.flatMap((item) => [
          new Paragraph(`Before：${item.before}`),
          new Paragraph(`After：${item.after}`),
          new Paragraph(`原因：${item.reason}`),
          new Paragraph(`证据：${item.evidence}`),
        ]),
      ] : []),
      new Paragraph({ text: "使用提醒", heading: HeadingLevel.HEADING_2 }),
      ...material.warnings.map((warning) => new Paragraph({ text: warning, bullet: { level: 0 } })),
    ]),
  ];
  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${job.title.replace(/[\\/:*?"<>|]/g, "_")}-最终申请包.docx`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadMaterialWord(material: MaterialPackage) {
  if (!isSafeMaterialForExport(material)) throw new Error("该历史材料缺少已确认事实校验标记，请先基于当前已确认资料重新生成后再导出。");
  const children = [
    new Paragraph({ text: material.title, heading: HeadingLevel.TITLE }),
    new Paragraph(`生成时间：${formatDate(material.createdAt)}`),
    new Paragraph(`材料类型：${material.type === "communication_draft" ? "沟通草稿" : "定向 CV 证据提纲"}`),
    ...material.sections.flatMap((section) => [
      new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1 }),
      ...section.points.map((point) => new Paragraph({ text: point, bullet: { level: 0 } })),
    ]),
    ...(material.optimizationNotes?.length ? [new Paragraph({ text: "Before / After 优化说明", heading: HeadingLevel.HEADING_1 }), ...material.optimizationNotes.flatMap((item) => [new Paragraph(`Before：${item.before}`), new Paragraph(`After：${item.after}`), new Paragraph(`原因：${item.reason}`), new Paragraph(`证据：${item.evidence}`)])] : []),
    new Paragraph({ text: "使用提醒", heading: HeadingLevel.HEADING_1 }),
    ...material.warnings.map((warning) => new Paragraph({ text: warning, bullet: { level: 0 } })),
  ];
  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${material.title.replace(/[\\/:*?"<>|]/g, "_")}.docx`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadJobWord(job: JobWorkspace) {
  const metadata = [
    `公司：${job.company || "未填写"}`,
    `来源：${job.source}`,
    `地点：${job.location || "未填写"}`,
    `薪资：${job.salary || "未填写"}`,
    `收录时间：${formatDate(job.capturedAt)}`,
    `验证状态：${availabilityLabel(job.availability)}`,
    `处理状态：${lifecycleLabel(job.lifecycle)}`,
    `匹配分：${job.score ?? "待分析"}`,
  ];
  const children = [
    new Paragraph({ text: `${job.title}｜职位工作区`, heading: HeadingLevel.TITLE }),
    ...metadata.map((item) => new Paragraph(item)),
    new Paragraph({ text: "原始 JD", heading: HeadingLevel.HEADING_1 }),
    new Paragraph(job.description),
    new Paragraph({ text: "主要缺口", heading: HeadingLevel.HEADING_1 }),
    ...(job.gaps.length ? job.gaps.map((item) => new Paragraph({ text: item, bullet: { level: 0 } })) : [new Paragraph("暂无")]),
    new Paragraph({ text: "红线提示", heading: HeadingLevel.HEADING_1 }),
    ...(job.redFlags.length ? job.redFlags.map((item) => new Paragraph({ text: item, bullet: { level: 0 } })) : [new Paragraph("暂无")]),
    new Paragraph({ text: "个人备注", heading: HeadingLevel.HEADING_1 }),
    new Paragraph(job.notes || "暂无"),
    new Paragraph({ text: "验证记录", heading: HeadingLevel.HEADING_1 }),
    ...(job.verificationHistory.length ? job.verificationHistory.map((item) => new Paragraph(`${formatDate(item.verifiedAt)}：${availabilityLabel(item.status)}${item.reason ? `；${item.reason}` : ""}`)) : [new Paragraph("暂无")]),
    new Paragraph({ text: "操作记录", heading: HeadingLevel.HEADING_1 }),
    ...job.activityLog.map((item) => new Paragraph({ children: [new TextRun(`${formatDate(item.createdAt)}：${item.summary}`)] })),
  ];
  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${job.title.replace(/[\\/:*?"<>|]/g, "_")}-职位工作区.docx`;
  anchor.click();
  URL.revokeObjectURL(url);
}
