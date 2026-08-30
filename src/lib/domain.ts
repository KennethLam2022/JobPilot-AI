export type JobAvailability = "online" | "offline" | "unknown" | "stale";
export type JobLifecycle = "unprocessed" | "analyzed" | "verified" | "applied" | "interviewing" | "not_interested";
export const matchScoreMax = 100;
export const legacyMatchScoreMax = 95;
export const matchScoreThresholds = { high: 74, medium: 58 } as const;

export function convertLegacyMatchScore(score: number) {
  return Math.round(Math.max(0, Math.min(legacyMatchScoreMax, score)) / legacyMatchScoreMax * matchScoreMax);
}

export type ApplicationStatus = "not_applied" | "applied" | "contacting" | "interview_scheduled" | "interviewing" | "offer" | "offer_declined" | "rejected" | "no_response" | "withdrawn";
export type JobArchiveKind = "candidate" | "process_completed";
export type ApplicationStatusGroup = "not_applied" | "applied" | "contacting" | "no_response" | "interview_scheduled" | "interviewing" | "completed";

export function applicationStatusLabel(value: ApplicationStatus) {
  return {
    not_applied: "尚未投递",
    applied: "已投递",
    contacting: "HR 反馈 / 沟通中",
    no_response: "未反馈",
    interview_scheduled: "已约面",
    interviewing: "面试中",
    offer: "获得 Offer",
    offer_declined: "已拒绝 Offer",
    rejected: "已拒绝",
    withdrawn: "已撤回",
  }[value];
}

export function applicationStatusGroup(value: ApplicationStatus): ApplicationStatusGroup {
  switch (value) {
    case "offer":
    case "offer_declined":
    case "rejected":
    case "withdrawn":
      return "completed";
    default:
      return value;
  }
}

export type JobActivity = {
  id: string;
  createdAt: string;
  type: "created" | "analysis" | "availability" | "lifecycle" | "priority" | "application" | "note" | "feedback";
  summary: string;
};

export type TaskRun = {
  id: string;
  type: "portal_search" | "ai_analysis" | "materials" | "interview" | "onboarding" | "interview_followup";
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled" | "timed_out";
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  inputSummary: string;
  phase?: "queued" | "running" | "finalizing" | "succeeded" | "failed" | "cancelled" | "timed_out";
  errorSummary?: string;
  retryOf?: string;
  input?: { keyword?: string; portals?: string[]; jobId?: string };
};

export function recoverStaleTaskRuns(tasks: TaskRun[], now = Date.now(), timeoutMs = 15 * 60 * 1000) {
  return tasks.map((task) => {
    if (!(task.status === "running" || task.status === "queued")) return task;
    const reference = Date.parse(task.startedAt ?? task.createdAt);
    if (Number.isNaN(reference) || now - reference < timeoutMs) return task;
    return transitionTaskRun(task, "timed_out", "任务超过 15 分钟未完成，可能因页面关闭、服务重启或网络中断而停止。");
  });
}

export function createTaskRun(type: TaskRun["type"], inputSummary: string, retryOf?: string, input?: TaskRun["input"]): TaskRun {
  return { id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, type, status: "queued", phase: "queued", createdAt: new Date().toISOString(), inputSummary: inputSummary.replace(/(?:sk-|bearer\s+)[\w.-]+/gi, "[redacted]").slice(0, 400), retryOf, input };
}

export function transitionTaskRun(task: TaskRun, status: TaskRun["status"], errorSummary?: string): TaskRun {
  const now = new Date().toISOString();
  const terminal = ["succeeded", "failed", "cancelled", "timed_out"].includes(status);
  return { ...task, status, phase: status, startedAt: status === "running" ? task.startedAt ?? now : task.startedAt, finishedAt: terminal ? now : undefined, errorSummary: errorSummary ? errorSummary.replace(/(?:sk-|bearer\s+)[\w.-]+/gi, "[redacted]").slice(0, 400) : undefined };
}

export type AnalysisRevisionReason = "initial" | "manual_review" | "profile_updated" | "job_updated" | "user_correction" | "interview_feedback";

export type JobAnalysisSnapshot = {
  id: string;
  createdAt: string;
  reason: AnalysisRevisionReason;
  score: number;
  evidence: string[];
  gaps: string[];
  redFlags: string[];
  jdSignature: string;
  profileSignature: string;
  jdAnalysis?: JobStructuredAnalysis;
  dimensions?: JobScoreDimensions;
  executionPath?: "model" | "model_fallback" | "local";
  fallbackReason?: string;
  modelName?: string;
  schemaRepaired?: boolean;
  companyIntegrity?: CompanyIntegrityReport;
};

export type CompanyIntegrityReport = {
  status: "available" | "not_configured" | "unavailable" | "not_found" | "ambiguous";
  company: string;
  summary: string;
  riskLevel: "low" | "medium" | "high" | "unknown";
  signals: string[];
  checkedAt: string;
  source: "tianyancha-mcp";
  tool?: string;
};

export type JobStructuredAnalysis = {
  responsibilities: string[];
  hardRequirements: string[];
  implicitRequirements: string[];
  keywords: string[];
  idealCandidate: string[];
  coreCapabilities: string[];
  confidence: "high" | "medium" | "low";
  evidence: { field: string; source: "jd" | "profile" | "user"; detail: string }[];
};

export type JobScoreDimensions = {
  skills: number;
  experience: number;
  behavior: number;
  preferences: number;
  redLines: number;
};

export type MatchCorrection = {
  id: string;
  createdAt: string;
  note: string;
};

export type InterviewFeedback = {
  id: string;
  createdAt: string;
  round: "HR" | "business" | "professional" | "final" | "other";
  outcome: "pending" | "positive" | "negative" | "unknown";
  note: string;
  nextAction?: string;
};

export type ApplicationEvent = {
  id: string;
  createdAt: string;
  round?: "HR" | "business" | "professional" | "final" | "other";
  outcome: "submitted" | "contacted" | "written_test" | "interview" | "offer" | "rejected" | "no_response" | "withdrawn" | "other";
  note: string;
  rejectionReason?: string;
  offerSalary?: string;
  offerDetails?: string;
  offerDecision?: "pending" | "accepted" | "declined";
  nextAction?: string;
  isSimulation?: boolean;
};

export type HRMessageRecord = {
  id: string;
  createdAt: string;
  message: string;
  category: "interview_invite" | "salary" | "information_request" | "follow_up" | "general";
  missingDetails: string[];
  drafts: string[];
};

export type JobVerification = {
  id: string;
  verifiedAt: string;
  method: "manual" | "portal" | "api";
  status: JobAvailability;
  reason?: string;
};

export type JobSourceVersion = {
  id: string;
  capturedAt: string;
  title: string;
  company: string;
  location?: string;
  salary?: string;
  workMode?: string;
  description: string;
  sourceUrl: string;
  fieldEvidence: JobFieldEvidence[];
};

export type JobFieldEvidence = {
  field: "title" | "company" | "location" | "salary" | "workMode" | "description";
  value: string;
  source: "user" | "parsed" | "portal";
  confidence: "high" | "medium" | "low";
  excerpt: string;
};

export type CandidateProfile = {
  name: string;
  city: string;
  targetRoles: string;
  salary: string;
  education: string;
  experience: string;
  strengths: string;
  constraints: string;
  facts: CandidateFact[];
  evidenceLibrary: CandidateEvidence[];
  contact: CandidateContact;
  contactCandidates: CandidateContactDraft[];
  employmentStatus: "employed" | "seeking" | "freelance" | "between_roles" | "other" | "";
  languages: CandidateLanguage[];
  educations: CandidateEducation[];
  workHistory: CandidateWorkExperience[];
  skills: CandidateSkill[];
  certifications: CandidateCredential[];
  awards: CandidateCredential[];
  portfolios: CandidatePortfolio[];
  references: CandidateReference[];
  behavioralProfile: BehavioralProfile;
  preferences: CareerPreferences;
  searchConfig: SearchConfiguration;
  onboarding: OnboardingState;
  starLibrary: StarCase[];
  sourceDocuments: ProfileSourceDocument[];
  importConflicts: ProfileConflict[];
  resumeImportedAt?: string;
  revisions: ProfileRevision[];
};

export type CandidateContact = { phone: string; email: string; linkedin: string; github: string };
export type CandidateContactDraft = CandidateContact & { id: string; source: "resume" | "document"; status: "needs_confirmation" };
export type ExtractedSourceMeta = { sourceDocumentId?: string; excerpt?: string; confidence?: "high" | "medium" | "low"; extractionMethod?: string };
export type CandidateLanguage = { id: string; name: string; level: string; note: string; status: "confirmed" | "needs_confirmation" } & ExtractedSourceMeta;
export type CandidateEducation = { id: string; degree: string; institution: string; major: string; startDate: string; endDate: string; details: string; source: "user" | "resume" | "document"; status: "confirmed" | "needs_confirmation" } & ExtractedSourceMeta;
export type CandidateWorkExperience = { id: string; company: string; title: string; startDate: string; endDate: string; location: string; responsibilities: string; achievements: string; tools: string; source: "user" | "resume" | "document"; status: "confirmed" | "needs_confirmation" } & ExtractedSourceMeta;
export type CandidateSkill = { id: string; name: string; category: "technical" | "domain" | "product" | "management" | "tool" | "other"; level: string; evidence: string; status: "confirmed" | "needs_confirmation" } & ExtractedSourceMeta;
export type CandidateCredential = { id: string; name: string; issuer: string; date: string; note: string; status: "confirmed" | "needs_confirmation" } & ExtractedSourceMeta;
export type CandidatePortfolio = { id: string; name: string; url: string; description: string; status: "confirmed" | "needs_confirmation" };
export type CandidateReference = { id: string; name: string; title: string; organization: string; relationship: string; contact: string; note: string; status: "confirmed" | "needs_confirmation" };
export type BehavioralProfile = { strengths: string; workStyle: string; communicationStyle: string; decisionStyle: string; idealEnvironment: string; avoidEnvironment: string; transitionMotivation: string; departureReason: string; source: "user" | "inferred" | "document"; status: "confirmed" | "needs_confirmation" };
export type CareerPreferences = { targetIndustries: string[]; mustHaves: string[]; dealBreakers: string[]; availability: string; commute: string; workMode: string; salaryRange: string; cvLanguage: string };
export type SearchConfiguration = { roleKeywords: string[]; skillKeywords: string[]; targetCompanies: string[]; idealLocations: string[]; acceptableLocations: string[]; platformIds: string[] };
export type OnboardingProfilePatch = {
  name?: string;
  city?: string;
  targetRoles?: string;
  education?: string;
  experience?: string;
  strengths?: string;
  skills?: string[];
  salary?: string;
  availability?: string;
  constraints?: string;
  dealBreakers?: string[];
  transitionMotivation?: string;
  departureReason?: string;
  reference?: { name: string; title?: string; organization?: string; relationship?: string; contact?: string; note?: string };
};

export type OnboardingState = {
  skippedTargets: string[];
  completedAt?: string;
  currentTarget?: string;
  lastQuestion?: string;
  lastRationale?: string;
  pendingPatch?: OnboardingProfilePatch;
};
export type StarCase = { id: string; title: string; situation: string; task: string; action: string; result: string; linkedEvidenceIds: string[]; status: "confirmed" | "needs_confirmation"; createdAt: string; updatedAt: string };
export type ProfileSourceDocument = { id: string; name: string; kind: "resume" | "linkedin" | "diploma" | "reference" | "application" | "other"; importedAt: string; method: string; warnings: string[]; fingerprint: string; structuringMethod?: "llm" | "local" | "llm_with_local_merge"; structuringWarning?: string; structuredCounts?: { education: number; work: number; skills: number; certifications: number; languages: number; projects: number } };
export type ProfileConflict = { id: string; field: string; currentValue: string; incomingValue: string; sourceDocumentId: string; status: "open" | "keep_current" | "accept_incoming" | "dismissed"; createdAt: string };

export type CandidateProfileSnapshot = Omit<CandidateProfile, "revisions">;

export type ProfileRevision = {
  id: string;
  createdAt: string;
  reason: "manual_save" | "assistant_confirmed" | "restore";
  snapshot: CandidateProfileSnapshot;
};

export type CandidateFactStatus = "confirmed" | "extracted" | "inferred" | "rejected" | "missing";

export type CandidateFactField = "education" | "experience" | "strengths" | "constraints" | "salary" | "targetRoles";

export type CandidateFact = {
  id: string;
  field: CandidateFactField;
  label: string;
  value: string;
  source: "resume" | "user" | "system";
  status: CandidateFactStatus;
};

export type CandidateEvidence = ExtractedSourceMeta & {
  id: string;
  title: string;
  context: string;
  role: string;
  actions: string;
  results: string;
  metrics: string;
  projectType?: "work" | "personal" | "learning" | "competition" | "unknown";
  ownership?: "owned" | "contributed" | "supported" | "unknown";
  validation?: string;
  evidenceLevel?: "source_explicit" | "user_confirmed" | "needs_confirmation";
  source: "user" | "resume" | "interview_feedback";
  status: "confirmed" | "needs_confirmation";
  createdAt: string;
  updatedAt: string;
};

export type JobWorkspace = {
  id: string;
  title: string;
  company: string;
  source: string;
  sourceUrl: string;
  location: string;
  salary: string;
  workMode: string;
  capturedAt: string;
  updatedAt: string;
  description: string;
  sourceVersions: JobSourceVersion[];
  availability: JobAvailability;
  lifecycle: JobLifecycle;
  priority: "high" | "normal" | "deferred";
  tags: string[];
  capturedReason: string;
  applicationStatus: ApplicationStatus;
  archivedAt?: string;
  archiveKind?: JobArchiveKind;
  archiveReason?: string;
  appliedAt?: string;
  followUpAt?: string;
  score?: number;
  structuredAnalysis?: JobStructuredAnalysis;
  gaps: string[];
  redFlags: string[];
  analysisHistory: JobAnalysisSnapshot[];
  matchCorrections: MatchCorrection[];
  interviewFeedback: InterviewFeedback[];
  applicationEvents: ApplicationEvent[];
  hrMessages: HRMessageRecord[];
  notes: string;
  activityLog: JobActivity[];
  verificationHistory: JobVerification[];
  lastViewedAt?: string;
  lastVerifiedAt?: string;
  upskillPlan?: UpskillItem[];
};

export type UpskillItem = {
  id: string;
  title: string;
  gap: string;
  action: string;
  evidenceOfCompletion: string;
  status: "not_started" | "in_progress" | "completed" | "deferred";
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type InterviewQuestion = {
  id: string;
  category: "HR" | "业务" | "专业" | "终面";
  question: string;
  framework: string;
  evidenceHint: string;
  riskHint: string;
  /** Practice wording generated by the configured LLM from confirmed facts. */
  suggestedAnswer?: string;
  suggestedAnswerSource?: "model";
  kind?: "high_frequency" | "surprise";
};

export type InterviewPackage = {
  id: string;
  jobId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  basis: "initial" | "refresh" | "feedback";
  questions: InterviewQuestion[];
  gaps: string[];
};

export type MockInterviewAnswer = {
  questionId: string;
  answer: string;
  feedback: string[];
  question?: string;
  category?: InterviewQuestion["category"];
  source?: "prepared" | "followup";
  followUpOf?: string;
};

export type MockInterviewSession = {
  id: string;
  jobId: string;
  packageVersion: number;
  startedAt: string;
  updatedAt: string;
  scenario: "HR" | "business" | "professional" | "final" | "mixed";
  practiceGoal: "high_frequency" | "on_the_spot" | "feedback_reinforcement" | "full_round";
  answers: MockInterviewAnswer[];
};

export type MaterialPackage = {
  id: string;
  jobId: string;
  version: number;
  createdAt: string;
  type: "cv_outline" | "cover_letter" | "application_fields" | "communication_draft";
  title: string;
  sections: { heading: string; points: string[] }[];
  warnings: string[];
  optimizationNotes?: { before: string; after: string; reason: string; evidence: string }[];
  basis?: "initial" | "jd_updated" | "user_edited" | "feedback";
  jdSignature?: string;
  profileSignature?: string;
  editedAt?: string;
};

export const emptyProfile: CandidateProfile = {
  name: "",
  city: "",
  targetRoles: "",
  salary: "",
  education: "",
  experience: "",
  strengths: "",
  constraints: "",
  facts: [],
  evidenceLibrary: [],
  contact: { phone: "", email: "", linkedin: "", github: "" },
  contactCandidates: [],
  employmentStatus: "",
  languages: [],
  educations: [],
  workHistory: [],
  skills: [],
  certifications: [],
  awards: [],
  portfolios: [],
  references: [],
  behavioralProfile: { strengths: "", workStyle: "", communicationStyle: "", decisionStyle: "", idealEnvironment: "", avoidEnvironment: "", transitionMotivation: "", departureReason: "", source: "user", status: "needs_confirmation" },
  preferences: { targetIndustries: [], mustHaves: [], dealBreakers: [], availability: "", commute: "", workMode: "", salaryRange: "", cvLanguage: "中文" },
  searchConfig: { roleKeywords: [], skillKeywords: [], targetCompanies: [], idealLocations: [], acceptableLocations: [], platformIds: [] },
  onboarding: { skippedTargets: [] },
  starLibrary: [],
  sourceDocuments: [],
  importConflicts: [],
  revisions: [],
};

export function createProfileRevision(profile: CandidateProfile, reason: ProfileRevision["reason"]): ProfileRevision {
  const { revisions: _revisions, ...snapshot } = profile;
  return { id: `profile_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, createdAt: new Date().toISOString(), reason, snapshot: structuredClone(snapshot) };
}

type JobCreationInput = Pick<JobWorkspace, "title" | "company" | "source" | "sourceUrl" | "location" | "salary" | "workMode" | "description"> & { fieldEvidence?: JobFieldEvidence[] };

export function createJob(input: JobCreationInput): JobWorkspace {
  const now = new Date().toISOString();
  return {
    ...input,
    id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    capturedAt: now,
    updatedAt: now,
    availability: "unknown",
    lifecycle: "unprocessed",
    priority: "normal",
    tags: [],
    capturedReason: `${input.source || "手工 JD"} 导入`,
    applicationStatus: "not_applied",
    sourceVersions: [{ id: `source_${Date.now()}`, capturedAt: now, title: input.title, company: input.company, location: input.location, salary: input.salary, workMode: input.workMode, description: input.description, sourceUrl: input.sourceUrl, fieldEvidence: input.fieldEvidence ?? createUserFieldEvidence(input) }],
    gaps: [],
    redFlags: [],
    analysisHistory: [],
    matchCorrections: [],
    interviewFeedback: [],
    applicationEvents: [],
    hrMessages: [],
    notes: "",
    activityLog: [{ id: `activity_${Date.now()}`, createdAt: now, type: "created", summary: "创建职位工作区" }],
    verificationHistory: [],
    upskillPlan: [],
  };
}

export function createUserFieldEvidence(input: Pick<JobWorkspace, "title" | "company" | "location" | "salary" | "workMode" | "description">): JobFieldEvidence[] {
  const fields: Array<[JobFieldEvidence["field"], string]> = [["title", input.title], ["company", input.company], ["location", input.location], ["salary", input.salary], ["workMode", input.workMode], ["description", input.description]];
  return fields.filter(([, value]) => value.trim()).map(([field, value]) => ({ field, value, source: "user", confidence: "high", excerpt: value.slice(0, 280) }));
}

export function formatDate(value?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

export function availabilityLabel(value: JobAvailability) {
  return { online: "仍可访问", offline: "已下线", unknown: "待确认", stale: "需要复核" }[value];
}

const verificationStaleAfterMs = 3 * 24 * 60 * 60 * 1000;

export function effectiveAvailability(job: Pick<JobWorkspace, "availability" | "capturedAt" | "lastVerifiedAt">, now = Date.now()): JobAvailability {
  if (job.availability === "offline") return "offline";
  const referenceTime = Date.parse(job.lastVerifiedAt ?? job.capturedAt);
  if (Number.isNaN(referenceTime)) return "unknown";
  if (now - referenceTime > verificationStaleAfterMs) return "stale";
  return job.availability;
}

export function isFollowUpDue(job: Pick<JobWorkspace, "applicationStatus" | "followUpAt">, now = Date.now()) {
  if (!job.followUpAt || ["not_applied", "offer", "offer_declined", "rejected", "no_response", "withdrawn"].includes(job.applicationStatus)) return false;
  const followUpTime = Date.parse(job.followUpAt);
  return !Number.isNaN(followUpTime) && followUpTime <= now;
}

export function getFollowUpRecommendation(job: Pick<JobWorkspace, "applicationStatus" | "followUpAt" | "appliedAt" | "applicationEvents">, now = Date.now()): { dueAt: string; reason: string; followUpCount: number } | null {
  if (["not_applied", "offer", "offer_declined", "rejected", "no_response", "withdrawn"].includes(job.applicationStatus)) return null;
  if (job.followUpAt) return { dueAt: job.followUpAt, reason: "用户已设置跟进时间", followUpCount: job.applicationEvents.filter((item) => item.outcome === "contacted").length };
  const followUps = job.applicationEvents.filter((item) => item.outcome === "contacted");
  const reference = followUps[0]?.createdAt ?? job.appliedAt;
  if (!reference || Number.isNaN(Date.parse(reference))) return null;
  const waitingDays = followUps.length ? 2 : 3;
  const dueAt = new Date(Date.parse(reference) + waitingDays * 24 * 60 * 60 * 1000).toISOString();
  return { dueAt, reason: followUps.length ? "上次已跟进后 2 天无新结果，建议复核" : "投递后 3 天无回应，建议准备一次人工跟进", followUpCount: followUps.length };
}

export function withJobViewedAt<T extends JobWorkspace>(job: T, viewedAt = new Date().toISOString()): T {
  return { ...job, lastViewedAt: viewedAt, updatedAt: viewedAt };
}

export function lifecycleLabel(value: JobLifecycle) {
  return { unprocessed: "未处理", analyzed: "已分析", verified: "已验证", applied: "已投递", interviewing: "面试中", not_interested: "不感兴趣" }[value];
}
