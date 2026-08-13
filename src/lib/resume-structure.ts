import { CandidateContact, CandidateContactDraft, CandidateCredential, CandidateEducation, CandidateLanguage, CandidateSkill, CandidateWorkExperience } from "./domain";

export type ParsedResumeStructure = {
  educations: CandidateEducation[];
  workHistory: CandidateWorkExperience[];
  skills: CandidateSkill[];
  certifications: CandidateCredential[];
  languages: CandidateLanguage[];
  contact: CandidateContact;
};

type SectionName = "education" | "work" | "skills" | "credentials" | "languages" | "projects";

const dateRangePattern = /((?:19|20)\d{2}(?:[./-年]\d{1,2})?)\s*(?:[-~–—至到])\s*((?:19|20)\d{2}(?:[./-年]\d{1,2})?|至今|现在|当前)/i;
const readableDegreePattern = /博士|硕士|MBA\/?EMBA|EMBA|MBA|本科|学士|大专|专科|高中|master(?:\s+of)?|bachelor|diploma|associate/i;
const readableCompanyPattern = /[\u4e00-\u9fa5A-Za-z0-9()&.\-]{2,80}(?:有限公司|有限责任公司|科技公司|股份有限公司|集团|事务所|自由职业|自由人|个体)/i;
const readableInstitutionPattern = /[\u4e00-\u9fa5A-Za-z0-9()&.\-\s]{2,80}(?:大学|学院|学校|University|College|Institute)/i;
const sectionPatterns: Record<SectionName, RegExp> = {
  education: /^(?:教育背景|教育经历|学历背景|学历信息|教育)$/i,
  work: /^(?:工作经历|工作经验|职业经历|任职经历|职业履历)$/i,
  skills: /^(?:核心技能|专业技能|技能|能力|专业能力|技术能力)$/i,
  credentials: /^(?:资格证书|证书|专业认证|资质认证|认证)$/i,
  languages: /^(?:语言能力|外语能力|语言技能|语言)$/i,
  projects: /^(?:项目经历|项目经验|项目案例|代表项目|主要项目|作品集|作品)$/i,
};

const skillCatalog: Array<{ name: string; category: CandidateSkill["category"]; aliases: RegExp[] }> = [
  { name: "网络安全管理", category: "domain", aliases: [/网络安全管理/i, /network security/i] },
  { name: "数据安全", category: "domain", aliases: [/数据安全/i, /data security/i] },
  { name: "数据隐私保护", category: "domain", aliases: [/数据隐私|个人隐私保护|privacy/i] },
  { name: "安全风险评估", category: "technical", aliases: [/风险评估|安全评估|risk assessment/i] },
  { name: "安全审计", category: "technical", aliases: [/安全审计|security audit/i] },
  { name: "漏洞管理", category: "technical", aliases: [/漏洞管理|漏洞扫描|漏洞修复|vulnerability/i] },
  { name: "应急响应", category: "technical", aliases: [/应急响应|安全事件|incident response/i] },
  { name: "安全加固", category: "technical", aliases: [/安全加固|主机加固/i] },
  { name: "数据分类分级", category: "domain", aliases: [/数据分类分级/i] },
  { name: "DLP", category: "technical", aliases: [/\bDLP\b/i] },
  { name: "IDS/IPS", category: "technical", aliases: [/IDS\s*\/\s*IPS/i] },
  { name: "WAF", category: "technical", aliases: [/\bWAF\b/i] },
  { name: "防火墙", category: "technical", aliases: [/防火墙|firewall/i] },
  { name: "合规评估", category: "domain", aliases: [/合规评估|合规性评估/i] },
  { name: "等保", category: "domain", aliases: [/等保/i] },
  { name: "ISO 27001", category: "domain", aliases: [/ISO\s*27001/i] },
  { name: "GDPR", category: "domain", aliases: [/\bGDPR\b/i] },
  { name: "项目管理", category: "management", aliases: [/项目管理|project management/i] },
  { name: "团队管理", category: "management", aliases: [/团队管理|团队建设/i] },
  { name: "SOP 流程优化", category: "management", aliases: [/SOP|流程优化/i] },
  { name: "Windows Server", category: "technical", aliases: [/Windows\s+Server/i] },
  { name: "AD 域", category: "technical", aliases: [/\bAD\b|域管理/i] },
  { name: "CCNA 网络基础", category: "technical", aliases: [/\bCCNA\b/i] },
  { name: "用友 U8", category: "tool", aliases: [/用友\s*U8/i] },
];

const credentialRules: Array<{ name: string; aliases: RegExp[] }> = [
  { name: "CISP", aliases: [/\bCISP\b/i] },
  { name: "CIPT", aliases: [/\bCIPT\b/i] },
  { name: "CDPSE", aliases: [/\bCDPSE\b/i] },
  { name: "CISAW", aliases: [/\bCISAW\b/i] },
  { name: "PRINCE2 Practitioner", aliases: [/PRINCE2\s*(?:项目管理从业级|Practitioner)/i, /\bPRINCE2\b/i] },
  { name: "ITIL V4 MP", aliases: [/ITIL[^\n]{0,20}(?:中级|MP)/i, /ITIL\s*V4\s*MP/i] },
  { name: "ITIL Expert", aliases: [/ITIL[^\n]{0,20}(?:专家|Expert)/i, /ITIL\s*Expert/i] },
  { name: "CCNA", aliases: [/\bCCNA\b/i] },
  { name: "MCSE", aliases: [/\bMCSE\b/i] },
  { name: "PMP", aliases: [/\bPMP\b/i] },
];

const credentialExclusionPattern = /(?:团队|成员|同事|客户|招聘|岗位|要求|优先|熟悉|掌握|了解|ISO\s*27001|GDPR)/i;
const personalCredentialContextPattern = /(?:资格证书|专业认证|资质认证|本人持有|持有|获得|取得|通过|认证)/i;

function cleanLine(value: string) {
  return String(value || "")
    .replace(/^#+\s*/, "")
    .replace(/[\u2022\u25aa\u25cf]/g, "")
    .replace(/^(?:[-–—]\s*|\d+[.、:]\s+)/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function createId(prefix: string, value: string, index: number) {
  let hash = 0;
  for (const character of value) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  return `${prefix}_${Math.abs(hash)}_${index}`;
}

export function normalizeResumeDate(value: string) {
  const normalized = value.replace(/[年月./]/g, "-").replace(/-+/g, "-").replace(/^(\d{4})-(\d)(?!\d)/, "$1-0$2");
  return /^(?:19|20)\d{2}(?:-\d{2})?$/.test(normalized) ? normalized : "";
}

function dateMatch(value: string) {
  return value.match(dateRangePattern);
}

function sectionFor(line: string): SectionName | null {
  const value = cleanLine(line).replace(/[：:]/g, "").trim();
  if (/^教育/.test(value)) return "education";
  if (/^(?:工作|职业|任职)/.test(value)) return "work";
  if (/^(?:核心技能|专业技能|技能|能力|专业能力|技术能力)/.test(value)) return "skills";
  if (/^(?:资格证书|证书|专业认证|资质认证|认证)/.test(value)) return "credentials";
  if (/^(?:语言|外语)/.test(value)) return "languages";
  if (/^(?:项目经历|项目经验|项目案例|代表项目|主要项目|作品集|作品)/.test(value)) return "projects";
  return (Object.entries(sectionPatterns) as Array<[SectionName, RegExp]>).find(([, pattern]) => pattern.test(value))?.[0] ?? null;
}

function collectSections(lines: string[]) {
  const sections = new Map<SectionName, string[]>();
  let current: SectionName | null = null;
  for (const line of lines) {
    const next = sectionFor(line);
    if (next) {
      current = next;
      if (!sections.has(next)) sections.set(next, []);
      continue;
    }
    if (current) sections.get(current)?.push(line);
  }
  return sections;
}

function uniqueBy<T>(items: T[], key: (item: T) => string) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item).replace(/[\s|,，。；;、]/g, "").toLowerCase();
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function canonicalDegree(value: string) {
  const normalized = value.toLowerCase().replace(/\s+/g, "");
  if (/mba|工商管理硕士|masterofbusinessadministration/.test(normalized)) return "mba";
  if (/本科|学士|bachelor/.test(normalized)) return "bachelor";
  if (/大专|专科|diploma|associate/.test(normalized)) return "associate";
  if (/硕士|master/.test(normalized)) return "master";
  if (/博士|phd|doctor/.test(normalized)) return "doctor";
  return normalized;
}

function mergeBilingualEducations(items: CandidateEducation[]) {
  const merged: CandidateEducation[] = [];
  for (const item of items) {
    const previous = merged[merged.length - 1];
    const sameDegree = previous && canonicalDegree(previous.degree) === canonicalDegree(item.degree);
    const oneMissingDates = previous && ((!previous.startDate && !previous.endDate) || (!item.startDate && !item.endDate));
    if (sameDegree && oneMissingDates) {
      const preferred = item.startDate || item.endDate ? item : previous;
      merged[merged.length - 1] = {
        ...preferred,
        institution: preferred.institution.length >= previous.institution.length ? preferred.institution : previous.institution,
        major: preferred.major || previous.major,
        details: [previous.details, item.details].filter(Boolean).join("；"),
      };
    } else {
      merged.push(item);
    }
  }
  return merged;
}

function parseEducation(value: string, index: number): CandidateEducation | null {
  const line = cleanLine(value);
  const degree = line.match(readableDegreePattern)?.[0] ?? "";
  if (!degree) return null;
  const dates = dateMatch(line);
  const withoutDate = dates ? line.replace(dates[0], "").trim() : line;
  const institution = withoutDate.match(readableInstitutionPattern)?.[0]?.trim() || withoutDate.slice(0, withoutDate.search(readableDegreePattern)).trim();
  if (!institution || institution.length < 2) return null;
  const major = withoutDate.replace(institution, "").replace(degree, "").replace(/[：:,，。；;]/g, " ").trim();
  return {
    id: createId("education_resume", line, index),
    institution,
    degree,
    major,
    startDate: dates ? normalizeResumeDate(dates[1]) : "",
    endDate: dates && !/至今|现在|当前/i.test(dates[2]) ? normalizeResumeDate(dates[2]) : "",
    details: "",
    source: "resume",
    status: "needs_confirmation",
  };
}

function splitBlocks(lines: string[]) {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (dateMatch(line) && current.length) {
      blocks.push(current);
      current = [];
    }
    if (line.trim()) current.push(line);
  }
  if (current.length) blocks.push(current);
  return blocks;
}

function isLikelyWorkHeader(line: string) {
  const dates = dateMatch(line);
  if (!dates) return false;
  const prefix = cleanLine(line.replace(dates[0], ""));
  if (prefix.length < 2) return false;
  if (/(?:项目|案例|课题|作品|教育|大学|学院|学校)$/i.test(prefix)) return false;
  return readableCompanyPattern.test(prefix) || /(?:公司|集团|事务所|自由人|个体)$/.test(prefix);
}

function splitWorkExperienceBlocks(lines: string[]) {
  const headers = lines.map((line, index) => isLikelyWorkHeader(line) ? index : -1).filter((index) => index >= 0);
  if (!headers.length) return splitBlocks(lines);
  return headers.map((start, index) => {
    const block = lines.slice(start, headers[index + 1] ?? lines.length);
    const nextTopLevelSection = block.findIndex((line, lineIndex) => lineIndex > 0 && ["projects", "education"].includes(sectionFor(line) ?? ""));
    return nextTopLevelSection > 0 ? block.slice(0, nextTopLevelSection) : block;
  });
}

const workPreferencePattern = /(?:20\s*[kK＋+]|\d+\s*[kK]\s*(?:以上|\+)|双休|单休|大小周|马上(?:到岗)?|随时到岗|短期.{0,8}出差|长期(?:驻场|出差)|不接受.{0,12}(?:驻场|出差)|广州市内|偏好(?:清晰目标|稳定节奏)|工作制|到岗时间)/i;

function cleanWorkResponsibilities(value: string) {
  return value.split(/[\n；;]/).map(cleanLine).filter((item) => item && !workPreferencePattern.test(item)).join("；").slice(0, 1800);
}

function workIdentityKey(item: Pick<CandidateWorkExperience, "company" | "title" | "startDate" | "endDate">) {
  return `${item.company}|${item.title}|${normalizeResumeDate(item.startDate)}|${normalizeResumeDate(item.endDate)}`.replace(/[\s|,，。；;]/g, "").toLowerCase();
}

export function workHistoryQualityIssues(items: CandidateWorkExperience[]) {
  const issues: string[] = [];
  const identities = new Set<string>();
  for (const item of items) {
    const identity = workIdentityKey(item);
    if (identity && identities.has(identity)) issues.push(`存在重复工作经历：${item.company} · ${item.title} · ${item.startDate}-${item.endDate || "至今"}`);
    identities.add(identity);
    if (workPreferencePattern.test(item.responsibilities)) issues.push(`工作职责混入求职偏好：${item.company} · ${item.title}`);
  }
  return [...new Set(issues)];
}

function normalizeWorkRecord(item: CandidateWorkExperience): CandidateWorkExperience {
  return { ...item, startDate: normalizeResumeDate(item.startDate), endDate: normalizeResumeDate(item.endDate), responsibilities: cleanWorkResponsibilities(item.responsibilities) };
}

function parseWork(block: string[], index: number): CandidateWorkExperience | null {
  const content = block.map(cleanLine).filter(Boolean);
  const headerIndex = content.findIndex((line) => Boolean(dateMatch(line)));
  if (headerIndex < 0) return null;
  const dates = dateMatch(content[headerIndex]);
  if (!dates) return null;
  const header = content[headerIndex];
  const headerWithoutDate = header.replace(dates[0], "").trim();
  const company = headerWithoutDate.match(readableCompanyPattern)?.[0]?.trim() || headerWithoutDate.split(/[|｜]/)[0]?.trim() || "";
  if (!company || company.length < 2) return null;
  const titleFromHeader = headerWithoutDate.replace(company, "").replace(/[|｜]/g, " ").trim();
  const title = titleFromHeader || content[headerIndex + 1] || "待确认";
  const bodyStart = titleFromHeader ? headerIndex + 1 : headerIndex + 2;
  const responsibilities = cleanWorkResponsibilities(content.slice(bodyStart).join("；"));
  return normalizeWorkRecord({
    id: createId("work_resume", `${company}|${title}|${dates[0]}`, index),
    company,
    title,
    startDate: normalizeResumeDate(dates[1]),
    endDate: /至今|现在|当前/i.test(dates[2]) ? "" : normalizeResumeDate(dates[2]),
    location: "",
    responsibilities,
    achievements: "",
    tools: "",
    source: "resume",
    status: "needs_confirmation",
  });
}

function parseWorkExperienceBlock(block: string[], index: number): CandidateWorkExperience | null {
  const content = block.map(cleanLine).filter(Boolean);
  const header = content[0] ?? "";
  const dates = dateMatch(header);
  if (!dates) return null;
  const company = cleanLine(header.replace(dates[0], ""));
  if (!isLikelyWorkHeader(header) || company.length < 2) return null;
  const title = content.slice(1).find((line) =>
    line.length <= 80
    && !dateMatch(line)
    && !/^(?:背景与职责|核心职责|主要工作内容|主要业绩|专业技能|持续学习|项目描述|具体成就|职责|工作内容)[：:]/.test(line),
  ) || "待确认";
  const titleIndex = content.indexOf(title);
  const responsibilities = cleanWorkResponsibilities(content.slice(Math.max(titleIndex + 1, 1)).join("；"));
  return normalizeWorkRecord({
    id: createId("work_resume", `${company}|${title}|${dates[0]}`, index),
    company,
    title,
    startDate: normalizeResumeDate(dates[1]),
    endDate: /至今|现在|当前/i.test(dates[2]) ? "" : normalizeResumeDate(dates[2]),
    location: "",
    responsibilities,
    achievements: "",
    tools: "",
    source: "resume",
    status: "needs_confirmation",
  });
}

function splitCredentials(lines: string[], isCredentialSection = false) {
  const result: CandidateCredential[] = [];
  for (const raw of lines) {
    const line = cleanLine(raw);
    if (!line || credentialExclusionPattern.test(line)) continue;
    const found = credentialRules.filter((rule) => rule.aliases.some((alias) => alias.test(line)));
    const listOnly = /^[A-Za-z0-9+/()\s、，,;；.-]+$/.test(line);
    const names = (isCredentialSection || personalCredentialContextPattern.test(line) || listOnly)
      ? found.map((rule) => rule.name)
      : [];
    for (const name of names) result.push({ id: createId("credential_resume", name, result.length), name, issuer: "", date: "", note: "简历识别，待本人确认持有", status: "needs_confirmation" });
  }
  return uniqueBy(result, (item) => item.name);
}

function parseSkills(lines: string[], fullText = "") {
  const result: CandidateSkill[] = [];
  for (const raw of lines) {
    const line = cleanLine(raw);
    for (const item of skillCatalog.filter((skill) => skill.aliases.some((alias) => alias.test(line)))) {
      result.push({ id: createId("skill_resume", item.name, result.length), name: item.name, category: item.category, level: "", evidence: line, status: "needs_confirmation" });
    }
  }
  // PDF paragraph extraction can split Chinese terms with layout spaces (for
  // example "隐私安 全"). Only use the compact full-text fallback when normal
  // line parsing found no known skill at all; otherwise it would duplicate or
  // over-broaden a clean skills section.
  if (!result.length && fullText) {
    const compactText = fullText.replace(/\s+/g, "");
    for (const item of skillCatalog.filter((skill) => skill.aliases.some((alias) => alias.test(compactText)))) {
      result.push({ id: createId("skill_resume", item.name, result.length), name: item.name, category: item.category, level: "", evidence: "简历全文匹配，待本人确认", status: "needs_confirmation" });
    }
  }
  return uniqueBy(result, (item) => item.name).slice(0, 80);
}

function parseLanguages(lines: string[]) {
  const names = ["普通话", "粤语", "英语", "日语", "韩语", "法语", "德语", "西班牙语"];
  const result: CandidateLanguage[] = [];
  for (const raw of lines) {
    const line = cleanLine(raw);
    const matched = names.filter((name) => line.includes(name));
    if (!matched.length) continue;
    const residual = cleanLine(line.replace(new RegExp(names.join("|"), "g"), "").replace(/[、，,;；|/]/g, " "));
    const level = matched.length === 1 && residual.length >= 2 ? residual : "";
    for (const name of matched) result.push({ id: createId("language_resume", `${name}${line}`, result.length), name, level, note: "简历识别，待本人确认", status: "needs_confirmation" });
  }
  return uniqueBy(result, (item) => item.name).slice(0, 20);
}

export function normalizeResumeLanguages(items: CandidateLanguage[]) {
  const names = ["普通话", "粤语", "英语", "日语", "韩语", "法语", "德语", "西班牙语"];
  const normalized: CandidateLanguage[] = [];
  for (const item of items) {
    const matched = names.filter((name) => `${item.name} ${item.level}`.includes(name));
    if (!matched.length) {
      normalized.push(item);
      continue;
    }
    const hasSingleCleanName = matched.length === 1 && item.name.trim() === matched[0];
    const level = hasSingleCleanName
      ? cleanLine(item.level.replace(new RegExp(names.join("|"), "g"), "").replace(/[、，,;；|/]/g, " "))
      : "";
    for (const name of matched) normalized.push({ ...item, id: createId("language_normalized", `${name}|${item.id}`, normalized.length), name, level });
  }
  return uniqueBy(normalized, (item) => item.name).slice(0, 20);
}

function looksLikeEducationRecord(line: string) {
  return Boolean(dateMatch(line) && readableDegreePattern.test(line) && readableInstitutionPattern.test(line));
}

function parseContact(text: string): CandidateContact {
  return {
    phone: text.match(/(?<!\d)1\d{10}(?!\d)/)?.[0] ?? "",
    email: text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? "",
    linkedin: text.match(/https?:\/\/(?:www\.)?linkedin\.com\/[\S)）]+/i)?.[0] ?? "",
    github: text.match(/https?:\/\/(?:www\.)?github\.com\/[\S)）]+/i)?.[0] ?? "",
  };
}

export function normalizeResumeStructure(value: ParsedResumeStructure): ParsedResumeStructure {
  const educations = mergeBilingualEducations(uniqueBy(value.educations, (item) => `${item.institution}|${item.degree}|${item.major}|${item.startDate}|${item.endDate}`));
  const workMap = new Map<string, CandidateWorkExperience>();
  for (const rawItem of value.workHistory) {
    const item = normalizeWorkRecord(rawItem);
    const key = workIdentityKey(item);
    const existing = workMap.get(key);
    workMap.set(key, existing ? { ...existing, responsibilities: [existing.responsibilities, item.responsibilities].filter(Boolean).join("；").slice(0, 1800) } : item);
  }
  return { ...value, educations, workHistory: [...workMap.values()], skills: uniqueBy(value.skills, (item) => item.name), certifications: splitCredentials(value.certifications.map((item) => item.name), true), languages: normalizeResumeLanguages(value.languages) };
}

export function resumeStructureQualityWarnings(structure: ParsedResumeStructure, sourceText = "") {
  const warnings: string[] = [];
  const text = sourceText.replace(/\s+/g, " ");
  if (!structure.educations.length && /(大学|学院|本科|硕士|MBA|EMBA|大专)/i.test(text)) warnings.push("教育经历可能未完整识别，请逐条补充或重新解析。");
  if (!structure.workHistory.length && /(?:19|20)\d{2}[./-]/.test(text)) warnings.push("工作经历可能未完整识别，请逐条补充或重新解析。");
  if (workHistoryQualityIssues(structure.workHistory).length) warnings.push("工作经历存在重复或字段串位风险，已阻止批量确认，请逐条修正后再使用。");
  if (structure.certifications.length > 20) warnings.push("证书候选数量异常，已保留待人工复核，不能批量确认为个人持证。");
  if (structure.certifications.some((item) => item.name.length > 60 || /\n/.test(item.name))) warnings.push("发现异常证书文本，不能作为个人持证使用。");
  return warnings;
}

function preferModelRecords<T>(local: T[], model: T[]) {
  // LLM 调用已成功且返回了该类别结果时，优先采用 LLM 结果，而不是按数量择优。
  // 仅当 LLM 该类别为空（未能识别）时才用本地规则补齐，避免本地碎片覆盖 LLM 的干净结果。
  if (!model.length) return local;
  return model;
}

export function selectPreferredResumeStructure(local: ParsedResumeStructure, model: ParsedResumeStructure): ParsedResumeStructure {
  const selected = {
    educations: preferModelRecords(local.educations, model.educations),
    workHistory: preferModelRecords(local.workHistory, model.workHistory),
    skills: preferModelRecords(local.skills, model.skills),
    certifications: preferModelRecords(local.certifications, model.certifications),
    languages: preferModelRecords(local.languages, model.languages),
    contact: {
      phone: model.contact.phone || local.contact.phone,
      email: model.contact.email || local.contact.email,
      linkedin: model.contact.linkedin || local.contact.linkedin,
      github: model.contact.github || local.contact.github,
    },
  };
  return normalizeResumeStructure(selected);
}

export function extractResumeStructure(text: string): ParsedResumeStructure {
  const lines = text.split(/\r?\n/).map(cleanLine).filter(Boolean);
  const sections = collectSections(lines);
  const educationLines = sections.get("education")?.length ? sections.get("education")! : lines.filter((line) => readableDegreePattern.test(line) && readableInstitutionPattern.test(line));
  const workLines = sections.get("work")?.length ? sections.get("work")! : lines.filter((line) => !looksLikeEducationRecord(line) && (dateMatch(line) || readableCompanyPattern.test(line)));
  const skillLines = sections.get("skills")?.length ? sections.get("skills")! : lines;
  const credentialSectionLines = sections.get("credentials") ?? [];
  const credentialLines = credentialSectionLines.length
    ? credentialSectionLines
    : lines.filter((line) => personalCredentialContextPattern.test(line) && credentialRules.some((rule) => rule.aliases.some((alias) => alias.test(line))));
  const languageLines = [...(sections.get("languages") ?? []), ...lines.filter((line) => /普通话|粤语|英语|日语|韩语|法语|德语|西班牙语/.test(line))];
  return normalizeResumeStructure({
    educations: educationLines.map(parseEducation).filter((item): item is CandidateEducation => Boolean(item)),
    workHistory: [
      // PDF layout extraction commonly places the company and dates on one line,
      // while headings inside a role can look like top-level resume sections.
      // Scan the full text for this unambiguous record shape instead of relying on
      // the surrounding section label.
      ...splitWorkExperienceBlocks(lines)
        .map(parseWorkExperienceBlock)
        .filter((item): item is CandidateWorkExperience => Boolean(item)),
      ...splitBlocks(workLines)
        .map(parseWork)
        .filter((item): item is CandidateWorkExperience => Boolean(item)),
    ],
    skills: parseSkills(skillLines, text),
    certifications: splitCredentials(credentialLines, Boolean(credentialSectionLines.length)),
    languages: parseLanguages(languageLines),
    contact: parseContact(text),
  });
}

export function mergeResumeStructure(profile: { educations: CandidateEducation[]; workHistory: CandidateWorkExperience[]; skills: CandidateSkill[]; certifications: CandidateCredential[]; languages: CandidateLanguage[]; contact: CandidateContact; contactCandidates: CandidateContactDraft[] }, incoming: ParsedResumeStructure) {
  const normalized = normalizeResumeStructure(incoming);
  const key = (value: string) => value.replace(/[\s|,，。；;]/g, "").toLowerCase();
  const append = <T>(current: T[], next: T[], itemKey: (item: T) => string) => {
    const seen = new Set(current.map((item) => key(itemKey(item))));
    return [...current, ...next.filter((item) => { const itemValue = key(itemKey(item)); if (!itemValue || seen.has(itemValue)) return false; seen.add(itemValue); return true; })];
  };
  const contactKey = [normalized.contact.phone, normalized.contact.email, normalized.contact.linkedin, normalized.contact.github].join("|").toLowerCase();
  const knownContacts = new Set(profile.contactCandidates.map((item) => [item.phone, item.email, item.linkedin, item.github].join("|").toLowerCase()));
  const contactCandidates = contactKey && !knownContacts.has(contactKey) ? [{ id: createId("contact_resume", contactKey, profile.contactCandidates.length), ...normalized.contact, source: "resume" as const, status: "needs_confirmation" as const }, ...profile.contactCandidates] : profile.contactCandidates;
  return {
    educations: append(profile.educations, normalized.educations, (item) => `${item.institution}|${item.degree}|${item.major}|${item.startDate}|${item.endDate}`),
    workHistory: append(profile.workHistory, normalized.workHistory, (item) => workIdentityKey(item)),
    skills: append(profile.skills, normalized.skills, (item) => item.name),
    certifications: append(profile.certifications, normalized.certifications, (item) => item.name),
    languages: append(profile.languages, normalized.languages, (item) => item.name),
    contact: profile.contact,
    contactCandidates,
  };
}
