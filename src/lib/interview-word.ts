import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { InterviewPackage, JobWorkspace, MockInterviewSession } from "./domain";

function safeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, "-").slice(0, 60) || "面试准备";
}

function labelForCategory(category: string) {
  return `${category} 高频问题`;
}

export async function downloadInterviewWord(job: JobWorkspace, packageItem: InterviewPackage, session?: MockInterviewSession) {
  const answers = new Map(session?.answers.map((answer) => [answer.questionId, answer]));
  const children = [
    new Paragraph({ text: `${job.title}｜面试准备`, heading: HeadingLevel.TITLE }),
    new Paragraph({ children: [new TextRun({ text: `公司：${job.company || "未填写"}    来源：${job.source}    准备版本：V${packageItem.version}` })] }),
    new Paragraph({ children: [new TextRun({ text: "说明：以下为准备范式与证据提醒，应以真实经历为基础进行调整，不应虚构。", italics: true })] }),
    new Paragraph({ text: "准备资料缺口", heading: HeadingLevel.HEADING_1 }),
    ...(packageItem.gaps.length ? packageItem.gaps.map((gap) => new Paragraph({ text: gap, bullet: { level: 0 } })) : [new Paragraph("当前没有明显资料缺口。")]),
  ];

  for (const category of ["HR", "业务", "专业", "终面"] as const) {
    const questions = packageItem.questions.filter((question) => question.category === category);
    if (!questions.length) continue;
    children.push(new Paragraph({ text: labelForCategory(category), heading: HeadingLevel.HEADING_1 }));
    for (const [index, question] of questions.entries()) {
      const answer = answers.get(question.id);
      children.push(
        new Paragraph({ text: `${index + 1}. ${question.question}`, heading: HeadingLevel.HEADING_2 }),
        new Paragraph({ children: [new TextRun({ text: "回答框架：", bold: true }), new TextRun(question.framework) ] }),
        new Paragraph({ children: [new TextRun({ text: "可用证据：", bold: true }), new TextRun(question.evidenceHint) ] }),
        new Paragraph({ children: [new TextRun({ text: "风险提醒：", bold: true }), new TextRun(question.riskHint) ] }),
      );
      if (answer) {
        children.push(
          new Paragraph({ children: [new TextRun({ text: "我的回答：", bold: true }), new TextRun(answer.answer) ] }),
          new Paragraph({ text: "规则反馈：", heading: HeadingLevel.HEADING_3 }),
          ...answer.feedback.map((item) => new Paragraph({ text: item, bullet: { level: 0 } })),
        );
      }
    }
  }

  const followUps = session?.answers.filter((answer) => answer.source === "followup") ?? [];
  if (followUps.length) {
    children.push(new Paragraph({ text: "动态追问与复盘", heading: HeadingLevel.HEADING_1 }));
    for (const [index, answer] of followUps.entries()) {
      children.push(
        new Paragraph({ text: `${index + 1}. ${answer.question || "追问"}`, heading: HeadingLevel.HEADING_2 }),
        new Paragraph({ children: [new TextRun({ text: "我的回答：", bold: true }), new TextRun(answer.answer) ] }),
        new Paragraph({ text: "规则反馈：", heading: HeadingLevel.HEADING_3 }),
        ...answer.feedback.map((item) => new Paragraph({ text: item, bullet: { level: 0 } })),
      );
    }
  }

  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeFileName(job.company)}-${safeFileName(job.title)}-面试准备-V${packageItem.version}.docx`;
  anchor.click();
  URL.revokeObjectURL(url);
}
