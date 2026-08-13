import { CandidateFact, CandidateFactField } from "./domain";

const fieldLabels: Record<CandidateFactField, string> = {
  education: "教育经历",
  experience: "工作与项目经历",
  strengths: "能力与项目关键词",
  constraints: "求职条件",
  salary: "薪资信息",
  targetRoles: "目标岗位",
};

const sectionPatterns: Array<[CandidateFactField, RegExp]> = [
  ["education", /^(教育背景|教育经历|学历背景|学历信息|教育)$/i],
  ["experience", /^(工作经历|工作经验|职业经历|任职经历|项目经历|项目经验|实践经历)$/i],
  ["strengths", /^(专业技能|核心技能|技能清单|个人技能|能力优势|核心能力|技能与能力)$/i],
  ["constraints", /^(求职条件|求职偏好|工作条件|期望地点|期望城市|工作地点|工作方式)$/i],
  ["salary", /^(薪资期望|期望薪资|期望月薪|薪酬期望|薪资信息)$/i],
  ["targetRoles", /^(求职意向|目标岗位|期望岗位|意向岗位|求职目标)$/i],
];

function cleanLine(value: string) {
  return value.replace(/[\u2022·●▪■]/g, " ").replace(/^[\d一二三四五六七八九十]+[、.．)）\-\s]*/, "").replace(/\s+/g, " ").trim();
}

function normalize(values: string[]) {
  return [...new Set(values.map(cleanLine).filter((value) => value.length >= 4))].slice(0, 2);
}

function createFact(field: CandidateFactField, value: string, index: number): CandidateFact {
  return { id: `resume_${field}_${Date.now()}_${index}`, field, label: fieldLabels[field], value, source: "resume", status: "extracted" };
}

function headingField(line: string) {
  const compact = cleanLine(line).replace(/[：:]/g, "");
  return sectionPatterns.find(([, pattern]) => pattern.test(compact))?.[0] ?? null;
}

function collectSections(lines: string[]) {
  const sections = new Map<CandidateFactField, string[]>();
  let current: CandidateFactField | null = null;
  for (const line of lines) {
    const field = headingField(line);
    if (field) {
      current = field;
      if (!sections.has(field)) sections.set(field, []);
      continue;
    }
    if (current) sections.get(current)?.push(line);
  }
  return sections;
}

function valueFromSection(lines: string[]) {
  const values = normalize(lines);
  return values.length ? values.join("\n") : "";
}

function containsExperienceSignal(line: string) {
  return /(20\d{2}[./年-].{0,18}(至今|现在|20\d{2})|有限公司|公司|集团|任职|就职|负责.{0,24}(项目|交付|需求|客户|团队)|项目经理|产品经理|部门经理|工程师)/i.test(line);
}

function containsExplicitIntent(line: string) {
  return /(求职|期望|意向|目标|希望|寻找).{0,24}(岗位|职位|工作|城市|地点|薪资|月薪|双休|驻场|远程|广州|深圳|北京|上海)/i.test(line);
}

function fallbackCandidates(lines: string[], field: CandidateFactField) {
  const remaining = lines.filter((line) => !headingField(line));
  if (field === "education") return remaining.filter((line) => /(大学|学院|本科|大专|硕士|博士|MBA|EMBA|学历|教育)/i.test(line));
  if (field === "experience") return remaining.filter(containsExperienceSignal);
  if (field === "strengths") return remaining.filter((line) => !containsExperienceSignal(line) && /(技能|能力|熟悉|擅长|精通|RAG|大模型|人工智能|AI|需求分析|跨部门协调|交付|数据分析|运营)/i.test(line));
  if (field === "constraints") return remaining.filter((line) => !containsExperienceSignal(line) && containsExplicitIntent(line) && /(双休|驻场|出差|远程|办公|城市|地点|广州|深圳|北京|上海)/i.test(line));
  if (field === "salary") return remaining.filter((line) => !containsExperienceSignal(line) && /(薪资|薪酬|月薪|待遇|期望).{0,24}(\d{1,2}\s*[kK]|\d{4,6}\s*元|面议)/i.test(line));
  return remaining.filter((line) => !containsExperienceSignal(line) && containsExplicitIntent(line) && /(产品经理|项目经理|运营|工程师|分析师|顾问|设计师|经理)/i.test(line));
}

export function extractCandidateFacts(text: string): CandidateFact[] {
  const lines = text.split(/\r?\n/).map(cleanLine).filter(Boolean);
  const sections = collectSections(lines);
  const fields: CandidateFactField[] = ["education", "experience", "strengths", "constraints", "salary", "targetRoles"];

  return fields.flatMap((field) => {
    const sectionValue = valueFromSection(sections.get(field) ?? []);
    const values = sectionValue ? [sectionValue] : normalize(fallbackCandidates(lines, field));
    return values.map((value, index) => createFact(field, value, index));
  });
}

export function mergeCandidateFacts(existing: CandidateFact[], incoming: CandidateFact[]) {
  const known = new Set(existing.map((fact) => `${fact.field}|${fact.value.replace(/\s+/g, "").toLowerCase()}`));
  const additions = incoming.filter((fact) => {
    const key = `${fact.field}|${fact.value.replace(/\s+/g, "").toLowerCase()}`;
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
  return [...existing, ...additions];
}
