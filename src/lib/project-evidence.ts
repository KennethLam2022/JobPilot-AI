import { CandidateEvidence } from "./domain";

export type ProjectEvidenceDraft = Pick<CandidateEvidence, "title" | "context" | "role" | "actions" | "results" | "metrics"> & {
  projectType?: CandidateEvidence["projectType"];
  ownership?: CandidateEvidence["ownership"];
  validation?: string;
  evidenceLevel?: CandidateEvidence["evidenceLevel"];
};

const projectSectionPattern = /^(?:\u9879\u76ee(?:\u7ecf\u5386|\u7ecf\u9a8c|\u6848\u4f8b)|\u4ee3\u8868\u9879\u76ee|\u4e3b\u8981\u9879\u76ee|\u4f5c\u54c1\u96c6|\u4f5c\u54c1)$/i;
const otherSectionPattern = /^(?:\u5de5\u4f5c(?:\u7ecf\u5386|\u7ecf\u9a8c)|\u6559\u80b2(?:\u7ecf\u5386|\u80cc\u666f)?|\u5b66\u5386(?:\u80cc\u666f|\u4fe1\u606f)?|\u8d44\u683c\u8bc1\u4e66|\u8bc1\u4e66|\u8bed\u8a00(?:\u80fd\u529b)?|\u6838\u5fc3\u6280\u80fd|\u4e13\u4e1a\u80fd\u529b)$/i;
const projectTitlePattern = /(?:\u9879\u76ee|\u7cfb\u7edf|\u5e73\u53f0|\u5efa\u8bbe|\u65b9\u6848|\u667a\u80fd|\u52a9\u624b|\u5e94\u7528|\u4f5c\u54c1|AI|LLM|GPT|Agent|RAG)/i;
const rolePattern = /\u672c\u4eba|\u804c\u8d23|\u8d1f\u8d23|\u4e3b\u5bfc|\u7275\u5934|\u62c5\u4efb|\u53c2\u4e0e|\u534f\u52a9|\u914d\u5408/i;
const actionPattern = /\u8d1f\u8d23|\u4e3b\u5bfc|\u7275\u5934|\u534f\u8c03|\u8bbe\u8ba1|\u63a8\u52a8|\u5236\u5b9a|\u8bbf\u8c08|\u68b3\u7406|\u4ea4\u4ed8|\u642d\u5efa|\u4e0a\u7ebf|\u5f00\u53d1|\u90e8\u7f72|\u5b9e\u73b0|\u6d4b\u8bd5/i;
const resultPattern = /\u7ed3\u679c|\u6210\u679c|\u6210\u7ee9|\u4e0a\u7ebf|\u63d0\u5347|\u7f29\u77ed|\u964d\u4f4e|\u5b8c\u6210|\u8986\u76d6|\u6ee1\u610f\u5ea6|\u4ea4\u4ed8|\u6307\u6807|\u4ea7\u51fa/i;
const contextPattern = /\u80cc\u666f|\u76ee\u6807|\u573a\u666f|\u5ba2\u6237|\u75db\u70b9|\u95ee\u9898|\u9700\u6c42|\u89e3\u51b3/i;
const validationPattern = /\u9a8c\u8bc1|\u6d4b\u8bd5|\u4e0a\u7ebf|\u7528\u6237\u53cd\u9988|\u8bc4\u5ba1|\u53d1\u5e03/i;

function clean(value: string) {
  return String(value || "")
    .replace(/^#+\s*/, "")
    .replace(/[\u2022\u25aa\u25cf]/g, "")
    .replace(/^(?:[-\u2014\u2013]\s*|\d+[.\u3001:]\s*)/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function unique(values: string[]) {
  return [...new Set(values.map(clean).filter(Boolean))];
}

function isSectionHeading(line: string) {
  return projectSectionPattern.test(clean(line));
}

function isProjectTitle(line: string) {
  const value = clean(line);
  if (!value || value.length > 100 || isSectionHeading(value)) return false;
  if (/^(?:\u9879\u76ee\u540d\u79f0|\u4f5c\u54c1\u540d\u79f0)\s*[:：]/i.test(value)) return true;
  if (/[。；，,;]/.test(value)) return false;
  return value.length <= 60 && projectTitlePattern.test(value);
}

function projectBlocks(text: string) {
  const lines = text.split(/\r?\n/).map((raw) => ({
    value: clean(raw),
    // A numbered/bulleted item can describe a project subtask, but it must not
    // become a separate project merely because it contains a word like “建设”.
    isListItem: /^\s*(?:[-\u2014\u2013]|[\u2022\u25aa\u25cf]|\d+[.\u3001:])\s*/.test(raw),
  }));
  const start = lines.findIndex((line) => isSectionHeading(line.value));
  const source = start >= 0 ? lines.slice(start + 1) : lines;
  const blocks: string[][] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) blocks.push(current);
    current = [];
  };
  for (const line of source) {
    // Open Data Loader's Markdown keeps the heading, title, and body on separate
    // paragraphs. Blank lines are formatting only and must not split one project.
    if (!line.value) continue;
    if (otherSectionPattern.test(line.value)) {
      flush();
      break;
    }
    if (!line.isListItem && isProjectTitle(line.value) && current.length) flush();
    current.push(line.value);
  }
  flush();
  return blocks.filter((block) => block.length > 1 && block.some(isProjectTitle)).slice(0, 20);
}

function evidenceFromBlock(block: string[], index: number): ProjectEvidenceDraft | null {
  const content = unique(block);
  if (!content.length) return null;
  const titleLine = content.find(isProjectTitle) ?? content[0];
  const title = clean(titleLine.replace(/^(?:\u9879\u76ee\u540d\u79f0|\u4f5c\u54c1\u540d\u79f0)\s*[:：]/i, "")) || `Project ${index + 1}`;
  const body = content.filter((line) => line !== titleLine);
  const context = body.filter((line) => contextPattern.test(line)).join("; ");
  const role = body.filter((line) => rolePattern.test(line)).slice(0, 4).join("; ");
  const actions = body.filter((line) => actionPattern.test(line)).join("; ");
  const results = body.filter((line) => resultPattern.test(line)).join("; ");
  const metrics = unique(body.flatMap((line) => line.match(/\d+(?:\.\d+)?\s*(?:[-~]\s*\d+(?:\.\d+)?\s*)?(?:%|\u4eba|\u4e2a|\u4e07|\u4e07\u5143|\u5c0f\u65f6|\u5206\u949f|\u5929|[kK])/g) ?? [])).join("; ");
  const joined = body.join(" ");
  const ownership = /\u672c\u4eba|\u8d1f\u8d23|\u4e3b\u5bfc|\u7275\u5934|\u72ec\u7acb\u5b8c\u6210/.test(joined) ? "owned" : /\u53c2\u4e0e|\u534f\u52a9|\u914d\u5408/.test(joined) ? "contributed" : "unknown";
  const projectType = /\u8bfe\u7a0b|\u57f9\u8bad|\u5b66\u4e60|\u7ec3\u4e60/.test(joined) ? "learning" : /\u7ade\u8d5b|\u6bd4\u8d5b/.test(joined) ? "competition" : /\u4e2a\u4eba\u9879\u76ee|\u4e2a\u4eba\u4f5c\u54c1/.test(joined) ? "personal" : "unknown";
  const validation = body.filter((line) => validationPattern.test(line)).join("; ");
  return {
    title,
    context,
    role: role || "待确认：补充个人职责边界",
    actions: actions || "待确认：补充个人关键行动",
    results,
    metrics,
    projectType,
    ownership,
    validation,
    evidenceLevel: "needs_confirmation",
  };
}

export function extractProjectEvidenceLocally(text: string): ProjectEvidenceDraft[] {
  return projectBlocks(text).map(evidenceFromBlock).filter((item): item is ProjectEvidenceDraft => Boolean(item));
}

export function normalizeProjectEvidenceDraft(value: ProjectEvidenceDraft): ProjectEvidenceDraft {
  return {
    title: clean(value.title).slice(0, 100),
    context: clean(value.context).slice(0, 700),
    role: clean(value.role).slice(0, 500),
    actions: clean(value.actions).slice(0, 1000),
    results: clean(value.results).slice(0, 700),
    metrics: clean(value.metrics).slice(0, 300),
    projectType: value.projectType ?? "unknown",
    ownership: value.ownership ?? "unknown",
    validation: clean(value.validation ?? "").slice(0, 500),
    evidenceLevel: value.evidenceLevel ?? "needs_confirmation",
  };
}
