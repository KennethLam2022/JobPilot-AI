import { NextRequest } from "next/server";
import { requestJsonWithOneRepair } from "@/lib/ai-json";
import { ModelProviderId } from "@/lib/ai-session";
import { CandidateCredential, CandidateEducation, CandidateLanguage, CandidateSkill, CandidateWorkExperience } from "@/lib/domain";
import { normalizeProjectEvidenceDraft, ProjectEvidenceDraft } from "@/lib/project-evidence";
import { normalizeResumeDate, normalizeResumeStructure, ParsedResumeStructure } from "@/lib/resume-structure";

type ResumeStructureDraft = ParsedResumeStructure & { projects: ProjectEvidenceDraft[] };

function text(value: unknown) { return typeof value === "string" ? value.trim() : ""; }
function createId(prefix: string, value: string, index: number) {
  let hash = 0;
  for (const character of value) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  return `${prefix}_${Math.abs(hash)}_${index}`;
}

function validate(value: unknown): ResumeStructureDraft {
  if (!value || typeof value !== "object") throw new Error("invalid resume structure");
  const source = value as Record<string, unknown>;
  const contactSource = source.contact && typeof source.contact === "object" ? source.contact as Record<string, unknown> : {};
  const contact = { phone: text(contactSource.phone), email: text(contactSource.email), linkedin: text(contactSource.linkedin), github: text(contactSource.github) };
  const educations = Array.isArray(source.educations) ? source.educations.map((item, index) => {
    const value = item as Record<string, unknown>;
    return { id: createId("education_llm", `${text(value.institution)}|${text(value.degree)}|${index}`, index), institution: text(value.institution), degree: text(value.degree), major: text(value.major), startDate: text(value.startDate), endDate: text(value.endDate), details: text(value.details), source: "resume" as const, status: "needs_confirmation" as const };
  }).filter((item) => item.institution || item.degree).slice(0, 20) : [];
  const workHistory = Array.isArray(source.workHistory) ? source.workHistory.map((item, index) => {
    const value = item as Record<string, unknown>;
    return { id: createId("work_llm", `${text(value.company)}|${text(value.title)}|${text(value.startDate)}|${index}`, index), company: text(value.company), title: text(value.title), startDate: normalizeResumeDate(text(value.startDate)), endDate: normalizeResumeDate(text(value.endDate)), location: text(value.location), responsibilities: text(value.responsibilities), achievements: text(value.achievements), tools: text(value.tools), source: "resume" as const, status: "needs_confirmation" as const };
  }).filter((item) => item.company || item.title || item.startDate).slice(0, 30) : [];
  const skills = Array.isArray(source.skills) ? source.skills.map((item, index) => {
    const value = item as Record<string, unknown>;
    const categoryValue = text(value.category);
    const category = ["technical", "domain", "product", "management", "tool", "other"].includes(categoryValue) ? categoryValue as CandidateSkill["category"] : "other";
    return { id: createId("skill_llm", text(value.name), index), name: text(value.name), category, level: text(value.level), evidence: text(value.evidence), source: "resume" as const, status: "needs_confirmation" as const };
  }).filter((item) => item.name).slice(0, 80) : [];
  const certifications = Array.isArray(source.certifications) ? source.certifications.map((item, index) => {
    const value = item as Record<string, unknown>;
    return { id: createId("credential_llm", text(value.name), index), name: text(value.name), issuer: text(value.issuer), date: text(value.date), note: text(value.note), source: "resume" as const, status: "needs_confirmation" as const };
  }).filter((item) => item.name).slice(0, 40) : [];
  const languages = Array.isArray(source.languages) ? source.languages.map((item, index) => {
    const value = item as Record<string, unknown>;
    return { id: createId("language_llm", text(value.name), index), name: text(value.name), level: text(value.level), note: text(value.note), source: "resume" as const, status: "needs_confirmation" as const };
  }).filter((item) => item.name).slice(0, 20) : [];
  const projects = Array.isArray(source.projects) ? source.projects.map((item) => {
    const value = item as Record<string, unknown>;
    return normalizeProjectEvidenceDraft({ title: text(value.title), context: text(value.context), role: text(value.role), actions: text(value.actions), results: text(value.results), metrics: text(value.metrics), projectType: text(value.projectType) as ProjectEvidenceDraft["projectType"], ownership: text(value.ownership) as ProjectEvidenceDraft["ownership"], validation: text(value.validation), evidenceLevel: "needs_confirmation" });
  }).filter((item) => item.title || item.actions).slice(0, 20) : [];
  return { ...normalizeResumeStructure({ contact, educations, workHistory, skills, certifications, languages }), projects };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { apiKey?: string; baseUrl?: string; model?: string; provider?: ModelProviderId; text?: string };
    const apiKey = body.apiKey?.trim();
    const baseUrl = body.baseUrl?.trim();
    const model = body.model?.trim();
    const resumeText = body.text?.trim();
    if (!apiKey || !baseUrl || !model || !resumeText) return Response.json({ error: "缺少模型配置或简历文本" }, { status: 400 });
    if (resumeText.length > 60000) return Response.json({ error: "简历文本过长，请分段导入" }, { status: 400 });
    const prompt = `You are the structured resume extraction layer for JobPilot AI. Read the entire source text and return JSON only. Never infer, merge, or rewrite facts. Create one record for every education period, work period, and project. Keep team-member certifications separate from the candidate's own certifications and explain uncertainty in note. A work record must contain company, title, dates, responsibilities, achievements, and tools only when explicit. A project must separate context, the candidate's own role, actions, results, metrics, ownership, projectType, and validation. Missing values must be empty strings. Use evidenceLevel=needs_confirmation for every extracted item. The user will confirm every record before it becomes trusted.

Skill extraction rules:
- Extract at most 20 skills, each one a distinct capability the candidate holds (for example 网络安全管理, 渗透测试, 项目管理). Do NOT turn every responsibility phrase into a separate skill and do NOT list tools like "PPT" or "邮件服务器" as skills.
- Deduplicate skills that describe the same capability.
- Only skills explicitly stated or clearly demonstrated in the resume may be extracted; do not infer hidden skills.

Certification rules:
- Only include certifications the candidate themselves holds. Team members' certifications (for example "团队成员获得 CISSP、PMP") must be excluded from certifications and mentioned only in a work record's note/responsibilities if needed.
- Exclude generic credentials that are not certifications of the candidate (for example 驾驶执照 或者 助理电子商务师 需要人工确认, keep them only when clearly the candidate's own).

JSON shape:
{"contact":{"phone":"","email":"","linkedin":"","github":""},"educations":[{"institution":"","degree":"","major":"","startDate":"","endDate":"","details":""}],"workHistory":[{"company":"","title":"","startDate":"","endDate":"","location":"","responsibilities":"","achievements":"","tools":""}],"skills":[{"name":"","category":"technical|domain|product|management|tool|other","level":"","evidence":""}],"certifications":[{"name":"","issuer":"","date":"","note":""}],"languages":[{"name":"","level":"","note":""}],"projects":[{"title":"","context":"","role":"","actions":"","results":"","metrics":"","projectType":"work|personal|learning|competition|unknown","ownership":"owned|contributed|supported|unknown","validation":"","evidenceLevel":"needs_confirmation"}]}

Source text:
${resumeText}`;
    const result = await requestJsonWithOneRepair({ apiKey, baseUrl, model, provider: body.provider, prompt, schema: '{"contact":{},"educations":[],"workHistory":[],"skills":[],"certifications":[],"languages":[],"projects":[]}', validate });
    return Response.json({ structure: result.value, repaired: result.repaired });
  } catch (error) {
    const isUpstream = error instanceof Error && (error.message.startsWith("upstream_") || /timeout|aborted/i.test(error.message));
    const message = isUpstream ? "模型请求失败或响应超时，请检查 Key、模型名称和网络后重试" : "模型返回无法解析，未写入任何画像内容，请重试";
    return Response.json({ error: message, detail: error instanceof Error ? error.message : String(error) }, { status: 422 });
  }
}
