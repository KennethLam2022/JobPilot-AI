"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AppShell } from "@/components/app-shell";
import { analysisExecutionLabel, analysisReasonLabel, createAnalysisSnapshot, jobsNeedingReanalysis } from "@/lib/analysis";
import type { JobAnalysis } from "@/lib/analysis";
import { emptySessionModelConfig, isSessionModelConfigured, SessionModelConfig } from "@/lib/ai-session";
import { extractCandidateFacts, mergeCandidateFacts } from "@/lib/candidate-facts";
import { extractProjectEvidenceLocally, normalizeProjectEvidenceDraft, ProjectEvidenceDraft } from "@/lib/project-evidence";
import { extractResumeStructure, mergeResumeStructure, resumeStructureQualityWarnings, selectPreferredResumeStructure } from "@/lib/resume-structure";
import { confirmedProfileContext, profileCompletionGaps } from "@/lib/profile-context";
import { buildStarDraftsFromEvidence } from "@/lib/star-drafts";
import { CandidateEvidence, CandidateFact, CandidateFactField, CandidateFactStatus, CandidateProfile, createProfileRevision, createTaskRun, createUserFieldEvidence, effectiveAvailability, InterviewFeedback, isFollowUpDue, JobFieldEvidence, JobWorkspace, createJob, emptyProfile, ProfileRevision, ProfileSourceDocument, transitionTaskRun, withJobViewedAt } from "@/lib/domain";
import { generateInterviewPackage } from "@/lib/interview";
import { generateApplicationFields, generateCommunicationDraft, generateCoverLetter, generateCvOutline } from "@/lib/materials";
import { reviewAnswer } from "@/lib/mock-interview";
import { AppView } from "@/lib/navigation";
import { clearPersistedModelConfig, clearWorkspaceScope, createBackup, loadPersistedModelConfig, loadTaskRuns, loadUpgradeRecoveryPoint, loadWorkspaceData, parseBackup, restoreBackup, restoreUpgradeRecoveryPoint, saveInterviewPackages, saveJobs, saveMaterialPackages, saveMockInterviewSessions, savePersistedModelConfig, saveProfile, saveTaskRuns } from "@/lib/storage";
import type { ClearScope } from "@/lib/storage";

const AssistantCenter = dynamic(() => import("@/components/assistant-center").then((module) => module.AssistantCenter));
const ArchiveCenter = dynamic(() => import("@/components/archive-center").then((module) => module.ArchiveCenter));
const BossSearch = dynamic(() => import("@/components/boss-search").then((module) => module.BossSearch));
const CandidatePool = dynamic(() => import("@/components/candidate-pool").then((module) => module.CandidatePool));
const Dashboard = dynamic(() => import("@/components/dashboard").then((module) => module.Dashboard));
const InterviewCenter = dynamic(() => import("@/components/interview-center").then((module) => module.InterviewCenter));
const Job51Search = dynamic(() => import("@/components/job51-search").then((module) => module.Job51Search));
const JobImportForm = dynamic(() => import("@/components/job-import-form").then((module) => module.JobImportForm));
const LiepinSearch = dynamic(() => import("@/components/liepin-search").then((module) => module.LiepinSearch));
const LinkedinSearch = dynamic(() => import("@/components/linkedin-search").then((module) => module.LinkedinSearch));
const PlatformCenter = dynamic(() => import("@/components/platform-center").then((module) => module.PlatformCenter));
const ProfileForm = dynamic(() => import("@/components/profile-form").then((module) => module.ProfileForm));
const SettingsPanel = dynamic(() => import("@/components/settings-panel").then((module) => module.SettingsPanel));
const StatisticsCenter = dynamic(() => import("@/components/statistics-center").then((module) => module.StatisticsCenter));
const UpskillCenter = dynamic(() => import("@/components/upskill-center").then((module) => module.UpskillCenter));
const ZhilianSearch = dynamic(() => import("@/components/zhilian-search").then((module) => module.ZhilianSearch));

type ProfileTextField = "name" | "city" | "targetRoles" | "salary" | "education" | "experience" | "strengths" | "constraints";
type DiscoverMode = "platforms" | "liepin" | "boss" | "51job" | "zhilian" | "linkedin" | "import";
type ImportedPortalJob = { title: string; company: string; location: string; salary: string; sourceUrl: string; description?: string };

const emptyJobForm = { title: "", company: "", source: "手工 JD", sourceUrl: "", location: "", salary: "", workMode: "", description: "" };

export default function Home() {
  const [view, setView] = useState<AppView>("home");
  const [discoverMode, setDiscoverMode] = useState<DiscoverMode>("platforms");
  const [profile, setProfile] = useState<CandidateProfile>(emptyProfile);
  const [jobs, setJobs] = useState<JobWorkspace[]>([]);
  const [interviews, setInterviews] = useState<import("@/lib/domain").InterviewPackage[]>([]);
  const [mockSessions, setMockSessions] = useState<import("@/lib/domain").MockInterviewSession[]>([]);
  const [materials, setMaterials] = useState<import("@/lib/domain").MaterialPackage[]>([]);
  const [modelConfig, setModelConfig] = useState<SessionModelConfig>(emptySessionModelConfig);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [jobForm, setJobForm] = useState(emptyJobForm);
  const [notice, setNotice] = useState("");
  const [fileMessage, setFileMessage] = useState("");
  const [jobParseInfo, setJobParseInfo] = useState<{ method: string; confidence: "high" | "medium" | "low"; warnings: string[] } | null>(null);
  const [resumeMessage, setResumeMessage] = useState("");
  const workspaceMutationVersion = useRef(0);

  useEffect(() => {
    const initialMutationVersion = workspaceMutationVersion.current;
    void loadWorkspaceData().then((data) => {
      if (workspaceMutationVersion.current !== initialMutationVersion) return;
      setProfile(data.profile); setJobs(data.jobs); setInterviews(data.interviews); setMockSessions(data.mockSessions); setMaterials(data.materials); if (data.jobs[0]) setSelectedId(data.jobs[0].id);
    }).catch(() => setNotice("本地数据无法读取，请检查浏览器存储权限后重试。"));
    void loadPersistedModelConfig().then((config) => { if (config) setModelConfig(config); }).catch(() => setNotice("模型配置无法读取，请在 AI 与数据页重新保存。"));
  }, []);

  useEffect(() => {
    const handleImportedJob = (event: Event) => {
      const job = (event as CustomEvent<JobWorkspace>).detail;
      if (!job?.id) return;
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
      setSelectedId(job.id);
    };
    window.addEventListener("jobpilot:job-imported", handleImportedJob);
    return () => window.removeEventListener("jobpilot:job-imported", handleImportedJob);
  }, []);

  const selectedJob = jobs.find((job) => job.id === selectedId) ?? null;
  useEffect(() => {
    const handleProfileUpdated = (event: Event) => {
      const profile = (event as CustomEvent<CandidateProfile>).detail;
      if (profile) setProfile(profile);
    };
    const handleOpenSettings = () => setView("settings");
    window.addEventListener("jobpilot:profile-updated", handleProfileUpdated);
    window.addEventListener("jobpilot:open-settings", handleOpenSettings);
    return () => {
      window.removeEventListener("jobpilot:profile-updated", handleProfileUpdated);
      window.removeEventListener("jobpilot:open-settings", handleOpenSettings);
    };
  }, []);
  const profileFields: ProfileTextField[] = ["name", "city", "targetRoles", "salary", "education", "experience", "strengths", "constraints"];
  const completed = profileFields.filter((field) => profile[field].trim()).length;
  const archivedJobs = jobs.filter((job) => Boolean(job.archivedAt));
  const trackedJobs = jobs.filter((job) => !job.archivedAt);
  const candidatePoolJobs = trackedJobs.filter((job) => job.applicationStatus === "not_applied");
  const interviewJobs = trackedJobs.filter((job) => job.applicationStatus !== "not_applied");
  const candidateSelectedJob = candidatePoolJobs.find((job) => job.id === selectedId) ?? candidatePoolJobs[0] ?? null;
  const interviewSelectedJob = interviewJobs.find((job) => job.id === selectedId) ?? interviewJobs[0] ?? null;
  const archiveSelectedJob = archivedJobs.find((job) => job.id === selectedId) ?? archivedJobs[0] ?? null;
  const staleJobs = trackedJobs.filter((job) => effectiveAvailability(job) === "stale");
  const completion = Math.round((completed / profileFields.length) * 100);
  const profileGaps = profileCompletionGaps(profile);
  const affectedJobs = jobsNeedingReanalysis(trackedJobs, profile);

  function navigate(next: AppView, preserveNotice = false) { if (!preserveNotice) setNotice(""); setView(next); }
  function updateModelConfig(config: SessionModelConfig) {
    setModelConfig(config);
    const action = config.apiKey.trim() ? savePersistedModelConfig(config) : clearPersistedModelConfig();
    void action.catch(() => setNotice("模型配置未能保存到本机加密仓库，请检查浏览器存储权限。"));
  }
  function persistJobs(next: JobWorkspace[]) { setJobs(next); void saveJobs(next).catch(() => setNotice("职位数据保存失败，请检查浏览器存储权限。")); }
  async function beginTask(type: import("@/lib/domain").TaskRun["type"], summary: string, input?: import("@/lib/domain").TaskRun["input"], retryOf?: string) {
    const task = createTaskRun(type, summary, retryOf, input);
    const previous = await loadTaskRuns();
    await saveTaskRuns([transitionTaskRun(task, "running"), ...previous]);
    return { task, previous };
  }
  async function finishTask(task: import("@/lib/domain").TaskRun, previous: import("@/lib/domain").TaskRun[], status: import("@/lib/domain").TaskRun["status"], error?: string) {
    await saveTaskRuns([transitionTaskRun(task, status, error), ...previous.filter((item) => item.id !== task.id)]);
  }
  function updateProfile(field: ProfileTextField, value: string) { setProfile((current) => ({ ...current, [field]: value })); }
  function updateStructuredProfile(next: CandidateProfile) {
    setProfile(next);
    void saveProfile(next).catch(() => setNotice("结构化资料未能保存，请检查浏览器存储权限后重试。"));
  }
  function saveColdStartProfile(next: CandidateProfile) {
    void saveProfile(next)
      .then(() => setNotice("这一项已保存到本机数据仓库。"))
      .catch(() => setNotice("这一项未能保存，请检查浏览器存储权限后重试。"));
  }
  function resolveProfileConflict(id: string, action: "keep_current" | "accept_incoming" | "dismissed") { setProfile((current) => { const conflict = current.importConflicts.find((item) => item.id === id); let next = { ...current, importConflicts: current.importConflicts.map((item) => item.id === id ? { ...item, status: action } : item) }; if (conflict && action === "accept_incoming" && ["教育经历", "工作与项目经历", "能力与项目关键词", "求职条件", "薪资信息", "目标岗位"].includes(conflict.field)) { const field = ({ "教育经历": "education", "工作与项目经历": "experience", "能力与项目关键词": "strengths", "求职条件": "constraints", "薪资信息": "salary", "目标岗位": "targetRoles" } as const)[conflict.field as "教育经历"]; next = { ...next, [field]: conflict.incomingValue }; } void saveProfile(next); return next; }); }
  function applyAssistantProfileUpdate(field: CandidateFactField, value: string) { setProfile((current) => { const changed = { ...current, [field]: current[field] ? `${current[field]}\n${value}` : value }; const next = { ...changed, revisions: [createProfileRevision(changed, "assistant_confirmed"), ...changed.revisions].slice(0, 12) }; void saveProfile(next).catch(() => setNotice("资料保存失败，请检查浏览器存储权限。")); return next; }); setNotice(`已将确认内容写入${field}，建议回到候选库重新分析相关职位。`); }
  function updateFactStatus(id: string, status: CandidateFactStatus) { setProfile((current) => { const next = { ...current, facts: current.facts.map((fact) => fact.id === id ? { ...fact, status } : fact) }; void saveProfile(next); return next; }); }
  function saveEvidence(evidence: CandidateEvidence) { setProfile((current) => { const evidenceLibrary = [evidence, ...current.evidenceLibrary.filter((item) => item.id !== evidence.id)]; const generatedStars = buildStarDraftsFromEvidence(evidenceLibrary, current.starLibrary); const next = { ...current, evidenceLibrary, starLibrary: [...current.starLibrary, ...generatedStars] }; void saveProfile(next).catch(() => setNotice("项目证据保存失败，请检查浏览器存储权限。")); if (generatedStars.length) setNotice(`项目证据已保存，并自动生成 ${generatedStars.length} 条待确认 STAR 草稿。`); return next; }); if (!evidence.title.trim()) setNotice("项目证据已保存；仅已确认条目会用于后续定向 CV 和面试准备。"); }
  function deleteEvidence(id: string) { setProfile((current) => { const next = { ...current, evidenceLibrary: current.evidenceLibrary.filter((item) => item.id !== id) }; void saveProfile(next).catch(() => setNotice("项目证据删除失败，请检查浏览器存储权限。")); return next; }); }
  function evidenceFromDraft(draft: ProjectEvidenceDraft, source: CandidateEvidence["source"], sourceDocumentId?: string): CandidateEvidence { const now = new Date().toISOString(); return { ...normalizeProjectEvidenceDraft(draft), id: `evidence_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, source, sourceDocumentId, status: "needs_confirmation", createdAt: now, updatedAt: now }; }
  function mergePendingEvidence(current: CandidateProfile, additions: CandidateEvidence[]) { const known = new Set(current.evidenceLibrary.map((item) => `${item.title.toLowerCase()}|${item.actions.toLowerCase()}`)); const fresh = additions.filter((item) => { const key = `${item.title.toLowerCase()}|${item.actions.toLowerCase()}`; if (known.has(key)) return false; known.add(key); return true; }); return [...fresh, ...current.evidenceLibrary]; }
  async function extractProjectEvidence(text: string, source: CandidateEvidence["source"]): Promise<CandidateEvidence[]> { let drafts = extractProjectEvidenceLocally(text); if (isSessionModelConfigured(modelConfig)) { try { const response = await fetch("/api/ai/project-evidence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider, text }) }); const result = await response.json() as { projects?: ProjectEvidenceDraft[]; error?: string }; if (response.ok && Array.isArray(result.projects) && result.projects.length) drafts = result.projects; } catch {} } return drafts.map((draft) => evidenceFromDraft(draft, source)); }
  function applyFact(fact: CandidateFact) {
    if (fact.status === "rejected") return;
    setProfile((current) => {
      const next: CandidateProfile = {
        ...current,
        [fact.field]: fact.value,
        facts: current.facts.map((item) => item.id === fact.id
          ? { ...item, status: "confirmed" as CandidateFactStatus }
          : item.field === fact.field && item.status !== "rejected"
            ? { ...item, status: "rejected" as CandidateFactStatus }
            : item),
      };
      void saveProfile(next);
      return next;
    });
    setNotice(`已采用简历识别的${fact.label}，其他同字段候选内容已停止使用。`);
  }

  async function parseFile(file: File, target: "resume" | "job", sourceKind: ProfileSourceDocument["kind"] = "resume") {
    const form = new FormData(); form.append("file", file);
    const setMessage = target === "resume" ? setResumeMessage : setFileMessage;
    setMessage(`正在解析 ${file.name}…`);
    try {
      const response = await fetch("/api/parse", { method: "POST", body: form });
      const result = await response.json() as { text?: string; error?: string; method?: string; warnings?: string[] };
      if (!response.ok || !result.text?.trim()) { setMessage(result.error || "未能提取有效文本，请改为手动填写。"); return; }
      if (target === "resume") {
        workspaceMutationVersion.current += 1;
        const facts = extractCandidateFacts(result.text);
        let evidenceDrafts = extractProjectEvidenceLocally(result.text);
        const localStructured = extractResumeStructure(result.text);
        let structured = localStructured;
        let structureNotice = "";
        let structuringMethod: "llm" | "local" | "llm_with_local_merge" = "local";
        if (isSessionModelConfigured(modelConfig)) {
          try {
            const structureResponse = await fetch("/api/ai/resume-structure", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider, text: result.text }) });
            const structureResult = await structureResponse.json() as { structure?: typeof structured & { projects?: ProjectEvidenceDraft[] }; error?: string; detail?: string };
            if (structureResponse.ok && structureResult.structure) {
              structured = selectPreferredResumeStructure(localStructured, structureResult.structure);
              structuringMethod = "llm_with_local_merge";
              const modelProjects = structureResult.structure.projects ?? [];
              // LLM 已按项目拆分时优先采用；仅当 LLM 未返回任何项目时才保留本地规则结果。
              if (modelProjects.length) evidenceDrafts = modelProjects;
              structureNotice = "已使用 LLM 完成全文结构化整理，缺失类别保留本地解析结果";
            } else {
              // LLM 已配置但本次调用失败（超时/不可用/无法解析）：明确告知原因后使用本地规则兜底，绝不静默。
              const reason = structureResult.detail || structureResult.error || `模型服务返回 ${structureResponse.status}`;
              structureNotice = `LLM 结构化本次不可用（${reason}），已临时使用本地规则兜底；本地规则对工作经历识别质量较低，建议稍后重新上传让 LLM 完整分析`;
              structuringMethod = "local";
            }
          } catch (error) {
            const reason = error instanceof Error ? error.message : "请求中断";
            structureNotice = `LLM 结构化本次不可用（${reason}），已临时使用本地规则兜底；若因等待时间过长刷新页面，请重新上传让 LLM 完整分析`;
            structuringMethod = "local";
          }
        } else structureNotice = "未配置 LLM，当前使用本地规则提取";
        const qualityWarnings = resumeStructureQualityWarnings(structured, result.text);
        if (qualityWarnings.length) structureNotice = [structureNotice, ...qualityWarnings].filter(Boolean).join(" ");
        setProfile((current) => {
          const fingerprint = `${file.name}|${file.size}|${file.lastModified}`;
          const existingSource = current.sourceDocuments.find((item) => item.fingerprint === fingerprint);
          const sourceDocumentId = existingSource?.id ?? `source_${Date.now()}`;
          const importDiagnostic = { structuringMethod, structuringWarning: structuringMethod === "local" ? structureNotice : undefined, structuredCounts: { education: structured.educations.length, work: structured.workHistory.length, skills: structured.skills.length, certifications: structured.certifications.length, languages: structured.languages.length, projects: evidenceDrafts.length } };
          const sourceDocuments = existingSource ? current.sourceDocuments.map((item) => item.id === sourceDocumentId ? { ...item, ...importDiagnostic } : item) : [{ id: sourceDocumentId, name: file.name, kind: sourceKind, importedAt: new Date().toISOString(), method: result.method ?? "text", warnings: result.warnings ?? [], fingerprint, ...importDiagnostic }, ...current.sourceDocuments];
          // 同一来源文件重新导入时，先清除该来源的待确认草稿，避免重复；已确认记录保留。
          const dropPendingFromSource = <T extends { sourceDocumentId?: string; status: string }>(items: T[]) => items.filter((item) => !(item.sourceDocumentId === sourceDocumentId && item.status === "needs_confirmation"));
          const cleanProfile = {
            ...current,
            educations: dropPendingFromSource(current.educations),
            workHistory: dropPendingFromSource(current.workHistory),
            skills: dropPendingFromSource(current.skills),
            certifications: dropPendingFromSource(current.certifications),
            languages: dropPendingFromSource(current.languages),
            evidenceLibrary: dropPendingFromSource(current.evidenceLibrary),
          };
          const conflicts = facts.flatMap((fact) => current.facts.filter((known) => known.field === fact.field && known.status === "confirmed" && known.value !== fact.value).slice(0, 1).map((known) => ({ id: `conflict_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, field: fact.label, currentValue: known.value, incomingValue: fact.value, sourceDocumentId, status: "open" as const, createdAt: new Date().toISOString() }))).filter((conflict) => !current.importConflicts.some((known) => known.field === conflict.field && known.incomingValue === conflict.incomingValue && known.status === "open"));
          const structuredProfile = mergeResumeStructure(cleanProfile, structured);
          const extractionMethod = `${result.method ?? "text"} + ${structuringMethod === "llm_with_local_merge" ? "LLM结构化/本地补齐" : "本地结构化"}`;
          const confidence = extractionMethod === "ocr" || Boolean(result.warnings?.length) ? "low" as const : "medium" as const;
          const withSource = {
            ...structuredProfile,
            educations: structuredProfile.educations.map((item) => ({ ...item, sourceDocumentId, extractionMethod, confidence, excerpt: `${item.institution} ${item.degree} ${item.major}`.trim() })),
            workHistory: structuredProfile.workHistory.map((item) => ({ ...item, sourceDocumentId, extractionMethod, confidence, excerpt: `${item.company} ${item.title} ${item.startDate}-${item.endDate}`.trim() })),
            skills: structuredProfile.skills.map((item) => ({ ...item, sourceDocumentId, extractionMethod, confidence, excerpt: `${item.name} ${item.evidence}`.trim() })),
            certifications: structuredProfile.certifications.map((item) => ({ ...item, sourceDocumentId, extractionMethod, confidence, excerpt: `${item.name} ${item.issuer}`.trim() })),
            languages: structuredProfile.languages.map((item) => ({ ...item, sourceDocumentId, extractionMethod, confidence, excerpt: `${item.name} ${item.level}`.trim() })),
          };
          const scopedEvidence = evidenceDrafts.map((draft) => evidenceFromDraft(draft, "resume", sourceDocumentId));
          const next = { ...cleanProfile, ...withSource, evidenceLibrary: mergePendingEvidence(cleanProfile, scopedEvidence), facts: mergeCandidateFacts(current.facts, facts), sourceDocuments, importConflicts: [...conflicts, ...current.importConflicts], resumeImportedAt: new Date().toISOString() };
          void saveProfile(next).catch(() => setResumeMessage("资料已解析，但项目证据未能保存到本机。"));
          return next;
        });
        setMessage(`文本提取：${result.method ?? "text"}。结构化：${structuringMethod === "llm_with_local_merge" ? "LLM 完成后由本地规则补齐" : "本地规则"}。${structureNotice ? `${structureNotice}。` : ""}已识别 ${structured.educations.length} 条学历、${structured.workHistory.length} 条工作经历、${structured.skills.length} 项技能、${structured.certifications.length} 条证书、${structured.languages.length} 项语言和 ${evidenceDrafts.length} 条项目证据。请逐条检查，确认无误后再使用。`);
      } else {
        setJobForm((current) => ({ ...current, description: result.text ?? "", title: current.title || file.name.replace(/\.[^.]+$/, "") }));
        const method = result.method ?? "text";
        setJobParseInfo({ method, confidence: method === "ocr" || Boolean(result.warnings?.length) ? "low" : result.text.length > 600 ? "high" : "medium", warnings: result.warnings ?? [] });
        setMessage(`已通过 ${result.method?.toUpperCase()} 提取内容，请核对原始 JD。${result.warnings?.[0] ? ` ${result.warnings[0]}` : ""}`);
      }
    } catch { setMessage("解析服务暂时不可用，请检查本地服务后重试。"); }
  }
  function importPastedProfile(text: string) {
    const file = new File([text], `粘贴资料-${new Date().toISOString().slice(0, 10)}.txt`, { type: "text/plain" });
    void parseFile(file, "resume", "other");
  }

  function beginImportedJob(job: ImportedPortalJob, source: string) {
    setJobForm({ ...emptyJobForm, ...job, source, description: job.description ?? "" });
    setFileMessage("");
    setJobParseInfo(null);
    setDiscoverMode("import");
  }

  function discardJobDraft() {
    const hasDraft = Boolean(jobForm.title.trim() || jobForm.company.trim() || jobForm.sourceUrl.trim() || jobForm.location.trim() || jobForm.salary.trim() || jobForm.workMode.trim() || jobForm.description.trim());
    if (hasDraft && !window.confirm("放弃当前未创建的职位 JD 吗？已填写内容不会保存到候选库。")) return;
    setJobForm(emptyJobForm);
    setFileMessage("");
    setJobParseInfo(null);
    setNotice("已放弃当前 JD 草稿，可以继续选择新的职位。");
    setDiscoverMode("platforms");
  }

  function saveCurrentProfile(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const next = { ...profile, revisions: [createProfileRevision(profile, "manual_save"), ...profile.revisions].slice(0, 12) }; setProfile(next); void saveProfile(next).then(() => { setNotice("画像已保存到本机数据仓库。"); navigate("home", true); }).catch(() => setNotice("画像保存失败，请检查浏览器存储权限。")); }
  function restoreProfileRevision(revision: ProfileRevision) { if (!window.confirm("恢复会替换当前基础资料，并新建一条恢复版本。是否继续？")) return; const restored = { ...profile, ...revision.snapshot }; const next = { ...restored, revisions: [createProfileRevision(restored, "restore"), ...restored.revisions].slice(0, 12) }; setProfile(next); void saveProfile(next).then(() => setNotice("已恢复画像版本，建议重新分析相关职位。")); }
  function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!jobForm.title.trim() || !jobForm.description.trim()) { setNotice("请填写职位名称和 JD 正文后再创建工作区。"); return; }
    const normalizedInput = { ...jobForm, sourceUrl: jobForm.sourceUrl.trim() };
    const fieldEvidence: JobFieldEvidence[] = createUserFieldEvidence(normalizedInput).map((item) => ({ ...item, source: jobParseInfo ? "parsed" : item.source, confidence: jobParseInfo?.confidence ?? item.confidence, excerpt: item.field === "description" && jobParseInfo ? `${jobParseInfo.method}: ${item.excerpt}` : item.excerpt }));
    const duplicate = jobs.find((job) => job.sourceUrl && job.sourceUrl === normalizedInput.sourceUrl);
    if (duplicate) {
      const changed = duplicate.title !== normalizedInput.title || duplicate.company !== normalizedInput.company || duplicate.description !== normalizedInput.description;
      if (changed && window.confirm("检测到同一来源链接的职位内容已变化。是否保留旧版 JD 并更新当前职位？")) {
        const now = new Date().toISOString();
      const sourceVersion = { id: `source_${Date.now()}`, capturedAt: now, title: normalizedInput.title, company: normalizedInput.company, location: normalizedInput.location, salary: normalizedInput.salary, workMode: normalizedInput.workMode, description: normalizedInput.description, sourceUrl: normalizedInput.sourceUrl, fieldEvidence };
        persistJobs(jobs.map((job) => job.id === duplicate.id ? { ...job, ...normalizedInput, sourceVersions: [sourceVersion, ...job.sourceVersions], updatedAt: now, activityLog: [{ id: `activity_${Date.now()}`, createdAt: now, type: "note" as const, summary: "已保留 JD 新版本，建议重新分析匹配结论" }, ...job.activityLog] } : job));
        setNotice("已更新职位并保留旧版 JD。请重新分析，系统会记录为 JD 更新后的版本。");
      } else if (changed) setNotice("已保留原职位内容，未写入新的 JD 版本。");
      else setNotice("该来源链接已在候选库中，已打开现有职位。");
      setSelectedId(duplicate.id);
      setJobForm(emptyJobForm);
      navigate("workspace");
      return;
    }
    const job = createJob({ ...normalizedInput, fieldEvidence });
    persistJobs([job, ...jobs]);
    setSelectedId(job.id);
    setJobForm(emptyJobForm);
    setJobParseInfo(null);
    navigate("workspace");
  }
  function updateJob(change: Partial<JobWorkspace>, activity?: JobWorkspace["activityLog"][number]) { if (!selectedJob) return; persistJobs(jobs.map((job) => job.id === selectedJob.id ? { ...job, ...change, updatedAt: new Date().toISOString(), activityLog: activity ? [activity, ...job.activityLog] : job.activityLog } : job)); }
  function updateJobById(jobId: string, change: Partial<JobWorkspace>, activity?: JobWorkspace["activityLog"][number]) { persistJobs(jobs.map((job) => job.id === jobId ? { ...job, ...change, updatedAt: new Date().toISOString(), activityLog: activity ? [activity, ...job.activityLog] : job.activityLog } : job)); }
  function archiveJob(job: JobWorkspace) {
    const archivedAt = new Date().toISOString();
    const archiveKind = job.applicationStatus === "not_applied" ? "candidate" : "process_completed";
    updateJobById(job.id, { archivedAt, archiveKind, archiveReason: archiveKind === "candidate" ? "不再考虑" : "投递流程完成或不再跟进" }, { id: `activity_${Date.now()}`, createdAt: archivedAt, type: "lifecycle", summary: `${archiveKind === "candidate" ? "候选归档" : "流程归档"}；所有历史资料已保留` });
    setSelectedId(job.id);
    setNotice(`已归档“${job.title}”。职位、JD、分析、材料和面试记录均已保留。`);
    navigate("archive", true);
  }

  function restoreArchivedJob(job: JobWorkspace) {
    updateJobById(job.id, { archivedAt: undefined, archiveKind: undefined, archiveReason: undefined, lifecycle: job.applicationStatus === "not_applied" ? "analyzed" : "applied" }, { id: `activity_${Date.now()}`, createdAt: new Date().toISOString(), type: "lifecycle", summary: "从职位归档恢复到日常流程" });
    setSelectedId(job.id);
    const target = job.applicationStatus === "not_applied" ? "workspace" : "interview";
    setNotice(`已恢复“${job.title}”到${target === "workspace" ? "候选库" : "面试中心"}。`);
    navigate(target, true);
  }
  function markJobViewed(id: string) { const now = new Date().toISOString(); persistJobs(jobs.map((job) => job.id === id ? withJobViewedAt(job, now) : job)); }
  async function runAnalysis(requestedReason?: "user_correction" | "interview_feedback", correction?: string, jobOverride?: JobWorkspace, retryOf?: string) {
    const targetJob = jobOverride ?? selectedJob;
    if (!targetJob) return;
    const taskRun = await beginTask("ai_analysis", `职位分析：${targetJob.title}`, { jobId: targetJob.id }, retryOf);
    let modelResult: JobAnalysis | undefined;
    let usedModel = false;
    let fallbackReason = "";
    let schemaRepaired = false;
    let companyIntegrity: import("@/lib/domain").CompanyIntegrityReport | undefined;
    try {
      const integrityResponse = await fetch("/api/company-integrity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company: targetJob.company }) });
      if (integrityResponse.ok) companyIntegrity = await integrityResponse.json() as import("@/lib/domain").CompanyIntegrityReport;
    } catch { /* 企业信息增强失败不阻断职位分析 */ }
    if (isSessionModelConfigured(modelConfig)) {
      try {
        const response = await fetch("/api/ai/job-analysis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider, job: { title: targetJob.title, company: targetJob.company, location: targetJob.location, salary: targetJob.salary, workMode: targetJob.workMode, description: targetJob.description }, profile: confirmedProfileContext(profile) }) });
        const result = await response.json() as JobAnalysis & { error?: string; repaired?: boolean };
        if (response.ok && !result.error) { modelResult = result; usedModel = true; schemaRepaired = Boolean(result.repaired); }
        else fallbackReason = result.error || `模型服务返回 ${response.status}`;
      } catch { fallbackReason = "模型服务连接失败"; }
    }
    const snapshot = createAnalysisSnapshot(targetJob, profile, requestedReason, modelResult ? { ...modelResult, companyIntegrity } : undefined, { executionPath: usedModel ? "model" : isSessionModelConfigured(modelConfig) ? "model_fallback" : "local", fallbackReason: fallbackReason || undefined, modelName: usedModel ? modelConfig.model : undefined, schemaRepaired });
    if (!modelResult && companyIntegrity) snapshot.companyIntegrity = companyIntegrity;
    const correctionRecord = correction?.trim() ? { id: `correction_${Date.now()}`, createdAt: new Date().toISOString(), note: correction.trim() } : undefined;
    persistJobs(jobs.map((job) => job.id === targetJob.id ? { ...job, score: snapshot.score, structuredAnalysis: snapshot.jdAnalysis, gaps: snapshot.gaps, redFlags: snapshot.redFlags, analysisHistory: [snapshot, ...job.analysisHistory], matchCorrections: correctionRecord ? [correctionRecord, ...job.matchCorrections] : job.matchCorrections, lifecycle: "analyzed", updatedAt: new Date().toISOString(), activityLog: [{ id: `activity_${Date.now()}`, createdAt: new Date().toISOString(), type: "analysis", summary: `完成职位分析：${analysisReasonLabel(snapshot.reason)}（${analysisExecutionLabel(snapshot)}）` }, ...job.activityLog] } : job));
    await finishTask(taskRun.task, taskRun.previous, "succeeded");
    setNotice(`分析已完成：${analysisReasonLabel(snapshot.reason)}（${analysisExecutionLabel(snapshot)}）${snapshot.fallbackReason ? `；原因：${snapshot.fallbackReason}` : ""}。请人工核对结论。`);
  }
  function reanalyzeAffectedJobs() {
    if (!affectedJobs.length) return;
    const now = new Date().toISOString();
    const affected = new Set(affectedJobs.map((job) => job.id));
    persistJobs(jobs.map((job) => {
      if (!affected.has(job.id)) return job;
      const snapshot = createAnalysisSnapshot(job, profile, "manual_review");
      return { ...job, score: snapshot.score, gaps: snapshot.gaps, redFlags: snapshot.redFlags, analysisHistory: [snapshot, ...job.analysisHistory].slice(0, 12), updatedAt: now, lifecycle: "analyzed", activityLog: [{ id: `activity_${Date.now()}_${job.id}`, createdAt: now, type: "analysis", summary: "画像或 JD 变化后已按本地规则重新评分" }, ...job.activityLog] };
    }));
    setNotice(`已按本地规则重评 ${affectedJobs.length} 个职位；如需模型深度分析，请逐个打开职位执行。`);
  }
  async function generateInterview(job: JobWorkspace, retryOf?: string) {
    const taskRun = await beginTask("interview", `面试准备：${job.title}`, { jobId: job.id }, retryOf);
    const existing = interviews.filter((item) => item.jobId === job.id);
    let modelQuestions: import("@/lib/domain").InterviewPackage["questions"] | undefined;
    let usedModel = false;
    if (isSessionModelConfigured(modelConfig)) {
      try {
        const response = await fetch("/api/ai/interview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider, job: { title: job.title, company: job.company, location: job.location, salary: job.salary, workMode: job.workMode, description: job.description }, profile: confirmedProfileContext(profile), feedback: job.interviewFeedback.map((item) => ({ round: item.round, outcome: item.outcome, note: item.note, nextAction: item.nextAction })) }) });
        const result = await response.json() as { questions?: import("@/lib/domain").InterviewPackage["questions"]; error?: string };
        if (response.ok && !result.error && result.questions?.length) { modelQuestions = result.questions; usedModel = true; }
      } catch { /* 使用本地题库兜底 */ }
    }
    const next = generateInterviewPackage(job, profile, Math.max(0, ...existing.map((item) => item.version)) + 1, modelQuestions);
    const nextPackages = [next, ...interviews];
    setInterviews(nextPackages);
    void saveInterviewPackages(nextPackages).catch(() => setNotice("面试准备保存失败，请检查浏览器存储权限。"));
    setSelectedId(job.id);
    setNotice(`已生成面试准备 V${next.version}${usedModel ? "（会话模型）" : "（本地题库）"}。`);
    await finishTask(taskRun.task, taskRun.previous, "succeeded");
    navigate("interview", true);
  }
  function saveInterviewFeedback(jobId: string, feedback: Omit<InterviewFeedback, "id" | "createdAt">) { const now = new Date().toISOString(); const record = { id: `feedback_${Date.now()}`, createdAt: now, ...feedback }; const nextJobs = jobs.map((job) => job.id === jobId ? { ...job, interviewFeedback: [record, ...job.interviewFeedback], updatedAt: now, activityLog: [{ id: `activity_${Date.now()}`, createdAt: now, type: "feedback" as const, summary: `记录面试反馈：${feedback.outcome}` }, ...job.activityLog] } : job); persistJobs(nextJobs); setNotice("面试反馈已记录，可生成该职位的新版本准备包。"); }
  async function requestModelMaterial(job: JobWorkspace, materialType: "cv" | "cover_letter") {
    if (!isSessionModelConfigured(modelConfig)) return undefined;
    const response = await fetch("/api/ai/materials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider, materialType, job: { title: job.title, company: job.company, location: job.location, salary: job.salary, workMode: job.workMode, description: job.description, score: job.score, gaps: job.gaps, redFlags: job.redFlags, jdAnalysis: job.analysisHistory[0]?.jdAnalysis ?? null }, profile: confirmedProfileContext(profile) }) });
    const result = await response.json() as import("@/lib/materials").MaterialContent & { error?: string; repaired?: boolean };
    if (!response.ok || result.error || !result.sections?.length) throw new Error(result.error || `模型服务返回 ${response.status}`);
    return { content: { sections: result.sections, warnings: result.warnings ?? [], optimizationNotes: result.optimizationNotes ?? [] }, repaired: Boolean(result.repaired) };
  }

  async function generateMaterial(job: JobWorkspace, retryOf?: string) {
    const taskRun = await beginTask("materials", `定向材料：${job.title}`, { jobId: job.id }, retryOf);
    const existing = materials.filter((item) => item.jobId === job.id);
    let optimized: import("@/lib/materials").MaterialContent | undefined;
    let repaired = false;
    let fallbackReason = "";
    if (isSessionModelConfigured(modelConfig)) {
      setNotice("正在使用会话模型整理定向材料…");
      try {
        const result = await requestModelMaterial(job, "cv");
        if (result) { optimized = result.content; repaired = result.repaired; }
      } catch { fallbackReason = "模型服务连接失败"; }
    }
    const next = generateCvOutline(job, profile, existing.length + 1, optimized);
    const nextMaterials = [next, ...materials];
    setMaterials(nextMaterials);
    void saveMaterialPackages(nextMaterials).catch(() => setNotice("材料保存失败，请检查浏览器存储权限。"));
    setNotice(`已生成定向 CV 证据提纲${optimized ? repaired ? "（会话模型已修复格式）" : "（会话模型）" : fallbackReason ? `（模型增强不可用：${fallbackReason}；已改用本地规则）` : "（本地规则）"}，不会覆盖原简历。`);
    await finishTask(taskRun.task, taskRun.previous, "succeeded");
  }
  function generateCommunication(job: JobWorkspace) {
    const existing = materials.filter((item) => item.jobId === job.id && item.type === "communication_draft");
    const next = generateCommunicationDraft(job, profile, existing.length + 1);
    const nextMaterials = [next, ...materials];
    setMaterials(nextMaterials);
    void saveMaterialPackages(nextMaterials).catch(() => setNotice("沟通草稿保存失败，请检查浏览器存储权限。"));
    setNotice("已生成沟通草稿，请根据真实经历和实际联系人自行修改后发送。");
  }
  async function generateCoverLetterMaterial(job: JobWorkspace) {
    const existing = materials.filter((item) => item.jobId === job.id && item.type === "cover_letter");
    let optimized: import("@/lib/materials").MaterialContent | undefined;
    let modelUsed = false;
    try {
      if (isSessionModelConfigured(modelConfig)) {
        setNotice("正在使用会话模型结合职位要求生成求职信…");
        const result = await requestModelMaterial(job, "cover_letter");
        if (result) { optimized = result.content; modelUsed = true; }
      }
    } catch { /* 使用本地求职信模板兜底 */ }
    const next = generateCoverLetter(job, profile, existing.length + 1, optimized);
    const nextMaterials = [next, ...materials];
    setMaterials(nextMaterials);
    void saveMaterialPackages(nextMaterials).catch(() => setNotice("求职信保存失败，请检查浏览器存储权限。"));
    setNotice(`已生成岗位级求职信${modelUsed ? "（已结合 JD 与确认画像）" : "（本地规则）"}，请人工核对后自行发送。`);
  }
  function generateApplicationFieldMaterial(job: JobWorkspace) { const existing = materials.filter((item) => item.jobId === job.id && item.type === "application_fields"); const next = generateApplicationFields(job, profile, existing.length + 1); const nextMaterials = [next, ...materials]; setMaterials(nextMaterials); void saveMaterialPackages(nextMaterials).catch(() => setNotice("网申字段包保存失败，请检查浏览器存储权限。")); setNotice("已生成网申字段包，仅供人工复制，不会填写或提交外部表单。"); }
  function saveEditedMaterial(base: import("@/lib/domain").MaterialPackage, sections: import("@/lib/domain").MaterialPackage["sections"]) {
    const version = Math.max(0, ...materials.filter((item) => item.jobId === base.jobId && item.type === base.type).map((item) => item.version)) + 1;
    const now = new Date().toISOString();
    const next = { ...base, id: `${base.type}_${Date.now()}`, version, createdAt: now, editedAt: now, basis: "user_edited" as const, sections: sections.map((section) => ({ ...section, points: section.points.map((point) => point.trim()).filter(Boolean) })) };
    const nextMaterials = [next, ...materials];
    setMaterials(nextMaterials);
    void saveMaterialPackages(nextMaterials).catch(() => setNotice("材料版本保存失败，请检查浏览器存储权限。"));
    setNotice(`已保存 ${base.title} V${version}，原版本仍可随时查看或恢复。`);
  }
  function deleteMaterial(material: import("@/lib/domain").MaterialPackage) {
    if (!window.confirm(`确定删除“${material.title} V${material.version}”吗？删除后不可恢复。`)) return;
    const nextMaterials = materials.filter((item) => item.id !== material.id);
    setMaterials(nextMaterials);
    void saveMaterialPackages(nextMaterials).catch(() => setNotice("材料删除失败，请检查浏览器存储权限。"));
    setNotice(`已删除 ${material.title} V${material.version}；如有历史版本，页面会显示上一版本。`);
  }
  function saveMockAnswer(jobId: string, version: number, prompt: { id: string; category: "HR" | "业务" | "专业" | "终面"; question: string; source: "prepared" | "followup"; followUpOf?: string }, answer: string) { const now = new Date().toISOString(); const existing = mockSessions.find((item) => item.jobId === jobId && item.packageVersion === version); const entry = { questionId: prompt.id, question: prompt.question, category: prompt.category, source: prompt.source, followUpOf: prompt.followUpOf, answer, feedback: reviewAnswer(answer) }; const nextSession = existing ? { ...existing, updatedAt: now, answers: [entry, ...existing.answers.filter((item) => item.questionId !== prompt.id)] } : { id: `mock_${Date.now()}`, jobId, packageVersion: version, startedAt: now, updatedAt: now, scenario: "mixed" as const, practiceGoal: "full_round" as const, answers: [entry] }; const next = existing ? [nextSession, ...mockSessions.filter((item) => item.id !== existing.id)] : [nextSession, ...mockSessions]; setMockSessions(next); void saveMockInterviewSessions(next).catch(() => setNotice("模拟回答保存失败，请检查浏览器存储权限。")); }
  function exportLocalData() { const blob = new Blob([JSON.stringify(createBackup({ profile, jobs, interviews, mockSessions, materials }), null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "JobPilotAI-本地数据备份.json"; anchor.click(); URL.revokeObjectURL(url); }
  async function importLocalData(file: File) { try { const backup = parseBackup(JSON.parse(await file.text())); if (!backup) { setNotice("备份格式不正确或版本不受支持，未写入任何数据。"); return; } if (!window.confirm("导入会替换当前本机画像、职位、材料与面试记录，是否继续？")) return; const data = await restoreBackup(backup); setProfile(data.profile); setJobs(data.jobs); setInterviews(data.interviews); setMockSessions(data.mockSessions); setMaterials(data.materials); setSelectedId(data.jobs[0]?.id ?? null); setNotice("备份已恢复到本机数据仓库。"); navigate("home", true); } catch { setNotice("无法读取备份文件，请确认它是由 JobPilot AI 导出的 JSON。"); } }
  function clearLocalData(scope: ClearScope) { const labels = { profile: "画像与导入来源", jobs: "职位候选库", interviews: "面试记录与定向材料", all: "全部本地业务数据" }; if (!window.confirm(`确定清理${labels[scope]}吗？请先导出备份。`)) return; void clearWorkspaceScope(scope).then(() => { if (scope === "profile" || scope === "all") setProfile(emptyProfile); if (scope === "jobs" || scope === "all") { setJobs([]); setSelectedId(null); } if (scope === "interviews" || scope === "all") { setInterviews([]); setMockSessions([]); setMaterials([]); } setNotice(`${labels[scope]}已清理。`); navigate("home", true); }).catch(() => setNotice("清理失败，请检查浏览器存储权限。")); }
  async function retryRecordedTask(task: import("@/lib/domain").TaskRun) {
    const job = task.input?.jobId ? jobs.find((item) => item.id === task.input?.jobId) : undefined;
    if (!job) return false;
    setSelectedId(job.id);
    if (task.type === "ai_analysis") await runAnalysis(undefined, undefined, job, task.id);
    if (task.type === "materials") await generateMaterial(job, task.id);
    if (task.type === "interview") await generateInterview(job, task.id);
    return ["ai_analysis", "materials", "interview"].includes(task.type);
  }
  function clearCandidateProfile() {
    if (!window.confirm("确定清理全部个人信息吗？这会删除简历导入结果、待确认事实、基础资料、工作和教育经历、项目证据、STAR 案例及画像版本。职位候选库、面试记录和模型设置会保留。")) return;
    void clearWorkspaceScope("profile").then(() => {
      setProfile(emptyProfile);
      setResumeMessage("");
      setNotice("个人信息已清理，请重新录入或导入简历。");
      navigate("profile", true);
    }).catch(() => setNotice("清理失败，请检查浏览器存储权限。"));
  }

  const body = view === "home" ? <Dashboard completion={completion} completed={completed} candidateJobs={candidatePoolJobs.length} verifiedJobs={candidatePoolJobs.filter((job) => effectiveAvailability(job) === "online").length} staleJobs={staleJobs.length} dueFollowUps={interviewJobs.filter((job) => isFollowUpDue(job)).length} appliedJobs={interviewJobs.length} affectedJobs={affectedJobs.length} gaps={profileGaps} profile={profile} onProfileChange={setProfile} onProfileSave={saveColdStartProfile} onProfile={() => navigate("profile")} onJobs={() => { setDiscoverMode("import"); navigate("discover"); }} onPlatforms={() => { setDiscoverMode("platforms"); navigate("discover"); }} onOpenModelSettings={() => navigate("settings")} onReanalyze={reanalyzeAffectedJobs} onImportFiles={(files, kind) => files.forEach((file) => void parseFile(file, "resume", kind))} onPasteProfile={importPastedProfile} resumeMessage={resumeMessage} /> : view === "profile" ? <ProfileForm profile={profile} onFactStatus={updateFactStatus} onApplyFact={applyFact} onRestoreRevision={restoreProfileRevision} onSaveEvidence={saveEvidence} onDeleteEvidence={deleteEvidence} onChange={updateProfile} onStructuredChange={updateStructuredProfile} onQuickSave={saveColdStartProfile} onClearProfile={clearCandidateProfile} onBack={() => navigate("home")} onSave={saveCurrentProfile} /> : view === "discover" ? <><div className="tab-row"><button className={discoverMode === "platforms" ? "filter active" : "filter"} onClick={() => setDiscoverMode("platforms")}>招聘平台</button><button className={discoverMode === "liepin" ? "filter active" : "filter"} onClick={() => setDiscoverMode("liepin")}>猎聘搜索</button><button className={discoverMode === "boss" ? "filter active" : "filter"} onClick={() => setDiscoverMode("boss")}>BOSS 搜索</button><button className={discoverMode === "51job" ? "filter active" : "filter"} onClick={() => setDiscoverMode("51job")}>51job 搜索</button><button className={discoverMode === "zhilian" ? "filter active" : "filter"} onClick={() => setDiscoverMode("zhilian")}>智联搜索</button><button className={discoverMode === "linkedin" ? "filter active" : "filter"} onClick={() => setDiscoverMode("linkedin")}>LinkedIn 搜索</button><button className={discoverMode === "import" ? "filter active" : "filter"} onClick={() => setDiscoverMode("import")}>导入 JD</button></div>{discoverMode === "platforms" ? <PlatformCenter profile={profile} onUseSource={(source) => { setJobForm((current) => ({ ...current, source })); setDiscoverMode(source === "猎聘" ? "liepin" : source === "BOSS 直聘" ? "boss" : source === "51job" ? "51job" : source === "智联招聘" ? "zhilian" : source === "LinkedIn" ? "linkedin" : "import"); }} onBack={() => navigate("home")} /> : discoverMode === "liepin" ? <LiepinSearch profile={profile} onImport={(job) => { if (!job.description?.trim()) { setNotice("猎聘详情未返回 JD 正文，请重试或手工粘贴 JD。"); return; } beginImportedJob(job, "猎聘"); }} /> : discoverMode === "boss" ? <BossSearch profile={profile} onImport={(job) => beginImportedJob(job, "BOSS 直聘")} /> : discoverMode === "51job" ? <Job51Search profile={profile} onImport={(job) => beginImportedJob(job, "51job")} /> : discoverMode === "zhilian" ? <ZhilianSearch profile={profile} onImport={(job) => beginImportedJob(job, "智联招聘")} /> : discoverMode === "linkedin" ? <LinkedinSearch profile={profile} onImport={(job) => beginImportedJob(job, "LinkedIn")} /> : <JobImportForm form={jobForm} fileMessage={fileMessage} parseInfo={jobParseInfo} onFile={(file) => parseFile(file, "job")} onChange={(key, value) => setJobForm((current) => ({ ...current, [key]: value }))} onSubmit={createWorkspace} onDiscard={discardJobDraft} />}</> : view === "workspace" ? <CandidatePool profile={profile} jobs={candidatePoolJobs} selected={candidateSelectedJob} materials={materials} onSelect={setSelectedId} onArchive={archiveJob} onView={markJobViewed} onUpdate={(jobId, change, activity) => { updateJobById(jobId, change, activity); if (change.applicationStatus && change.applicationStatus !== "not_applied") { setSelectedId(jobId); setNotice("职位已从候选库转入面试中心，可继续记录 HR 反馈与面试进展。"); navigate("interview", true); } }} onAnalyze={runAnalysis} onInterview={generateInterview} onGenerateMaterial={generateMaterial} onGenerateCommunicationDraft={generateCommunication} onGenerateCoverLetter={generateCoverLetterMaterial} onGenerateApplicationFields={generateApplicationFieldMaterial} onSaveEditedMaterial={saveEditedMaterial} onDeleteMaterial={deleteMaterial} /> : view === "interview" ? <InterviewCenter jobs={interviewJobs} selected={interviewSelectedJob} packages={interviews} sessions={mockSessions} onSelect={setSelectedId} onArchive={archiveJob} onUpdate={(jobId, change, activity) => { updateJobById(jobId, change, activity); if (change.applicationStatus === "not_applied") { setSelectedId(jobId); setNotice("职位已移回候选库，可重新评估后再决定是否投递。"); navigate("workspace", true); } }} onGenerate={generateInterview} onSaveMock={saveMockAnswer} onSaveFeedback={saveInterviewFeedback} /> : view === "archive" ? <ArchiveCenter jobs={archivedJobs} selected={archiveSelectedJob} materials={materials} packages={interviews} sessions={mockSessions} onSelect={setSelectedId} onRestore={restoreArchivedJob} /> : view === "upskill" ? <UpskillCenter profile={profile} jobs={trackedJobs} selected={selectedJob && !selectedJob.archivedAt ? selectedJob : null} onSelect={setSelectedId} onUpdate={updateJob} /> : view === "assistant" ? <AssistantCenter profile={profile} jobs={trackedJobs} selected={selectedJob && !selectedJob.archivedAt ? selectedJob : null} onSelectJob={setSelectedId} onApplyProfileUpdate={applyAssistantProfileUpdate} modelConfig={modelConfig} onOpenModelSettings={() => navigate("settings")} /> : view === "statistics" ? <StatisticsCenter jobs={trackedJobs} /> : <SettingsPanel jobCount={jobs.length} interviewCount={interviews.length} modelConfig={modelConfig} onModelConfig={updateModelConfig} onExport={exportLocalData} onImport={importLocalData} onClear={clearLocalData} onRetryTask={retryRecordedTask} />;

  return <AppShell view={view} notice={notice} onNavigate={navigate}>{body}</AppShell>;
}
