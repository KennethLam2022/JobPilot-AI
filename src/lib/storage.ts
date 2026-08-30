import { CandidateFactField, CandidateProfile, convertLegacyMatchScore, createUserFieldEvidence, InterviewPackage, JobWorkspace, MaterialPackage, MockInterviewSession, recoverStaleTaskRuns, TaskRun, emptyProfile } from "./domain";
import { isLoopbackModelUrl, modelProviders, SessionModelConfig } from "./ai-session";
import { normalizeResumeLanguages } from "./resume-structure";

const databaseName = "zhihang-ai";
const storeName = "workspace";
const migrationKey = "migration.local-storage.v1";
const profileKey = "profile";
const jobsKey = "jobs";
const interviewsKey = "interviews";
const mockInterviewsKey = "mockInterviews";
const materialsKey = "materials";
const assistantConversationKey = "assistant-conversation.v1";
const modelConfigKey = "model-config.v1";
const modelCryptoKey = "model-config.crypto-key.v1";
const upgradeRecoveryKey = "workspace-upgrade-recovery.v1";
const upgradeLogKey = "workspace-upgrade-log.v1";
const taskRunsKey = "task-runs.v1";
const portalSearchStateKey = "portal-search-states.v1";
const workspaceSchemaKey = "workspace-schema.version";
const currentWorkspaceSchema = 4;
const pendingMockConfig = new Map<string, Pick<MockInterviewSession, "scenario" | "practiceGoal">>();

const legacyKeys = {
  [profileKey]: "zhihang.profile",
  [jobsKey]: "zhihang.jobs",
  [interviewsKey]: "zhihang.interviews",
  [mockInterviewsKey]: "zhihang.mockInterviews",
  [materialsKey]: "zhihang.materials",
} as const;

export type LocalWorkspaceData = {
  profile: CandidateProfile;
  jobs: JobWorkspace[];
  interviews: InterviewPackage[];
  mockSessions: MockInterviewSession[];
  materials: MaterialPackage[];
};

export type LocalBackup = LocalWorkspaceData & {
  schemaVersion: number;
  exportedAt: string;
  workspaceSchema?: number;
};

export type WorkspaceUpgradeLog = {
  id: string;
  fromSchema: number;
  toSchema: number;
  startedAt: string;
  finishedAt?: string;
  status: "started" | "succeeded" | "rolled_back";
  error?: string;
};

export type AssistantConversationMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  title?: string;
  suggestions?: string[];
  profileUpdate?: { field: CandidateFactField; value: string; label: string };
};

export type PortalSearchSession = {
  portal: "liepin" | "boss" | "51job" | "zhilian" | "linkedin";
  query: string;
  filters: Record<string, string>;
  results: unknown[];
  message: string;
  completedAt: string;
  verifiedAt?: string;
};

type EncryptedModelConfig = {
  version: 1;
  enabled: boolean;
  provider: string;
  baseUrl: string;
  model: string;
  apiKeyCiphertext: string;
  iv: string;
  savedAt: string;
};

const emptyData = (): LocalWorkspaceData => ({ profile: { ...emptyProfile, facts: [] }, jobs: [], interviews: [], mockSessions: [], materials: [] });

function isBrowser() {
  return typeof window !== "undefined";
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("本地数据操作失败"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("本地数据写入失败"));
    transaction.onerror = () => reject(transaction.error ?? new Error("本地数据写入失败"));
  });
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isBrowser() || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("无法打开本地数据仓库"));
  });
}

async function readValue<T>(key: string, fallback: T): Promise<T> {
  const database = await openDatabase();
  if (!database) return fallback;
  try {
    const transaction = database.transaction(storeName, "readonly");
    const value = await requestResult(transaction.objectStore(storeName).get(key));
    return value === undefined ? fallback : value as T;
  } finally {
    database.close();
  }
}

async function writeValues(values: Record<string, unknown>): Promise<void> {
  const database = await openDatabase();
  if (!database) throw new Error("当前浏览器不支持 IndexedDB，无法保存本地业务数据。");
  try {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    Object.entries(values).forEach(([key, value]) => store.put(value, key));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

async function deleteValue(key: string): Promise<void> {
  const database = await openDatabase();
  if (!database) throw new Error("当前浏览器不支持 IndexedDB，无法清理本地配置。");
  try {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(key);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((value) => { binary += String.fromCharCode(value); });
  return window.btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = window.atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function getOrCreateModelCryptoKey(): Promise<CryptoKey> {
  if (!isBrowser() || !window.crypto?.subtle) throw new Error("当前浏览器不支持本地加密存储。");
  const existing = await readValue<unknown>(modelCryptoKey, null);
  if (typeof CryptoKey !== "undefined" && existing instanceof CryptoKey) return existing;
  const key = await window.crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await writeValues({ [modelCryptoKey]: key });
  return key;
}

export async function savePersistedModelConfig(config: SessionModelConfig): Promise<void> {
  if (!config.apiKey.trim()) {
    await deleteValue(modelConfigKey);
    return;
  }
  if (!isBrowser() || !window.crypto?.subtle) throw new Error("当前浏览器不支持本地加密存储。");
  const key = await getOrCreateModelCryptoKey();
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(config.apiKey.trim()));
  const encrypted: EncryptedModelConfig = { version: 1, enabled: config.enabled, provider: config.provider, baseUrl: config.baseUrl.trim(), model: config.model.trim(), apiKeyCiphertext: bytesToBase64(new Uint8Array(ciphertext)), iv: bytesToBase64(iv), savedAt: new Date().toISOString() };
  await writeValues({ [modelConfigKey]: encrypted });
}

export async function loadPersistedModelConfig(): Promise<SessionModelConfig | null> {
  const encrypted = await readValue<EncryptedModelConfig | null>(modelConfigKey, null);
  if (!encrypted || encrypted.version !== 1 || !encrypted.apiKeyCiphertext || !encrypted.iv || !isBrowser() || !window.crypto?.subtle) return null;
  if (!modelProviders.some((provider) => provider.id === encrypted.provider) || !encrypted.baseUrl || !encrypted.model) return null;
  try {
    const key = await getOrCreateModelCryptoKey();
    const plaintext = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(encrypted.iv) }, key, base64ToBytes(encrypted.apiKeyCiphertext));
    const apiKey = new TextDecoder().decode(plaintext).trim();
    if (!apiKey) return null;
    const provider = encrypted.provider === "custom" && isLoopbackModelUrl(encrypted.baseUrl)
      ? "local"
      : encrypted.provider as SessionModelConfig["provider"];
    return { enabled: encrypted.enabled, provider, baseUrl: encrypted.baseUrl, model: encrypted.model, apiKey };
  } catch {
    return null;
  }
}

export async function clearPersistedModelConfig(): Promise<void> {
  const database = await openDatabase();
  if (!database) throw new Error("当前浏览器不支持 IndexedDB，无法清理本地配置。");
  try {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    store.delete(modelConfigKey);
    store.delete(modelCryptoKey);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

function readLegacyValue(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

async function migrateLegacyData(): Promise<void> {
  if (!isBrowser()) return;
  const migrated = await readValue<boolean>(migrationKey, false);
  if (migrated) return;
  const values: Record<string, unknown> = { [migrationKey]: true };
  Object.entries(legacyKeys).forEach(([nextKey, legacyKey]) => {
    const value = readLegacyValue(legacyKey);
    if (value !== undefined) values[nextKey] = value;
  });
  await writeValues(values);
  Object.values(legacyKeys).forEach((key) => window.localStorage.removeItem(key));
}

function normalizeProfile(value: unknown): CandidateProfile {
  if (!value || typeof value !== "object") return { ...emptyProfile, facts: [] };
  const profile = value as Partial<CandidateProfile>;
  const objectOr = <T extends object>(candidate: unknown, fallback: T): T => candidate && typeof candidate === "object" && !Array.isArray(candidate) ? { ...fallback, ...candidate } : fallback;
  const arrayOr = <T>(candidate: unknown) => Array.isArray(candidate) ? candidate as T[] : [];
  return {
    name: typeof profile.name === "string" ? profile.name : "",
    city: typeof profile.city === "string" ? profile.city : "",
    targetRoles: typeof profile.targetRoles === "string" ? profile.targetRoles : "",
    salary: typeof profile.salary === "string" ? profile.salary : "",
    education: typeof profile.education === "string" ? profile.education : "",
    experience: typeof profile.experience === "string" ? profile.experience : "",
    strengths: typeof profile.strengths === "string" ? profile.strengths : "",
    constraints: typeof profile.constraints === "string" ? profile.constraints : "",
    facts: arrayOr(profile.facts),
    evidenceLibrary: arrayOr(profile.evidenceLibrary),
    contact: objectOr(profile.contact, { ...emptyProfile.contact }),
    contactCandidates: arrayOr<CandidateProfile["contactCandidates"][number]>(profile.contactCandidates).filter((item) => item && typeof item === "object"),
    employmentStatus: ["employed", "seeking", "freelance", "between_roles", "other", ""].includes(profile.employmentStatus ?? "") ? profile.employmentStatus ?? "" : "",
    languages: normalizeResumeLanguages(arrayOr<CandidateProfile["languages"][number]>(profile.languages)).map((item) => ({ ...item, status: item.status === "needs_confirmation" ? "needs_confirmation" : "confirmed" })),
    educations: arrayOr(profile.educations),
    workHistory: arrayOr(profile.workHistory),
    skills: arrayOr(profile.skills),
    certifications: arrayOr(profile.certifications),
    awards: arrayOr(profile.awards),
    portfolios: arrayOr(profile.portfolios),
    references: arrayOr(profile.references),
    behavioralProfile: objectOr(profile.behavioralProfile, { ...emptyProfile.behavioralProfile }),
    preferences: objectOr(profile.preferences, { ...emptyProfile.preferences }),
    searchConfig: objectOr(profile.searchConfig, { ...emptyProfile.searchConfig }),
    onboarding: { ...emptyProfile.onboarding, ...objectOr(profile.onboarding, { ...emptyProfile.onboarding }), skippedTargets: arrayOr<string>(profile.onboarding?.skippedTargets).filter((item): item is string => typeof item === "string") },
    starLibrary: arrayOr(profile.starLibrary),
    sourceDocuments: arrayOr(profile.sourceDocuments),
    importConflicts: arrayOr(profile.importConflicts),
    resumeImportedAt: typeof profile.resumeImportedAt === "string" ? profile.resumeImportedAt : undefined,
    revisions: Array.isArray(profile.revisions) ? profile.revisions : [],
  };
}

function normalizeJobs(value: unknown, options: { convertLegacyScores?: boolean } = {}): JobWorkspace[] {
  if (!Array.isArray(value)) return [];
  return value.filter((job): job is JobWorkspace => Boolean(job && typeof job === "object" && typeof (job as JobWorkspace).id === "string" && typeof (job as JobWorkspace).title === "string")).map((job) => {
    const currentScore = typeof job.score === "number" ? job.score : undefined;
    const analysisHistory = Array.isArray(job.analysisHistory) ? job.analysisHistory.map((item) => options.convertLegacyScores && typeof item?.score === "number" ? { ...item, score: convertLegacyMatchScore(item.score) } : item) : [];
    const archivedAt = typeof job.archivedAt === "string" ? job.archivedAt : job.lifecycle === "not_interested" ? job.updatedAt ?? job.capturedAt : undefined;
    const archiveReason = typeof job.archiveReason === "string" ? job.archiveReason : job.lifecycle === "not_interested" ? "不再考虑" : undefined;
    const archiveKind = job.archiveKind === "candidate" || job.archiveKind === "process_completed" ? job.archiveKind : archivedAt ? (job.applicationStatus ?? "not_applied") === "not_applied" ? "candidate" : "process_completed" : undefined;
    return { ...job, score: options.convertLegacyScores && currentScore !== undefined ? convertLegacyMatchScore(currentScore) : currentScore, archivedAt, archiveKind, archiveReason, upskillPlan: Array.isArray(job.upskillPlan) ? job.upskillPlan : [], activityLog: Array.isArray(job.activityLog) ? job.activityLog : [], verificationHistory: Array.isArray(job.verificationHistory) ? job.verificationHistory : [], sourceVersions: (Array.isArray(job.sourceVersions) && job.sourceVersions.length ? job.sourceVersions : [{ id: `source_legacy_${job.id}`, capturedAt: job.capturedAt, title: job.title, company: job.company, location: job.location, salary: job.salary, workMode: job.workMode, description: job.description, sourceUrl: job.sourceUrl, fieldEvidence: [] }]).map((version) => { const normalized = { ...version, location: version.location ?? job.location, salary: version.salary ?? job.salary, workMode: version.workMode ?? job.workMode }; return { ...normalized, fieldEvidence: Array.isArray(version.fieldEvidence) ? version.fieldEvidence : createUserFieldEvidence(normalized) }; }), analysisHistory, matchCorrections: Array.isArray(job.matchCorrections) ? job.matchCorrections : [], interviewFeedback: Array.isArray(job.interviewFeedback) ? job.interviewFeedback : [], applicationEvents: Array.isArray(job.applicationEvents) ? job.applicationEvents : [], hrMessages: Array.isArray(job.hrMessages) ? job.hrMessages : [], tags: Array.isArray(job.tags) ? job.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim()).filter(Boolean).slice(0, 8) : [], capturedReason: typeof job.capturedReason === "string" && job.capturedReason.trim() ? job.capturedReason.trim().slice(0, 240) : `${job.source || "手工 JD"} 导入`, applicationStatus: job.applicationStatus ?? "not_applied" };
  });
}

function normalizeArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function normalizeInterviews(value: unknown): InterviewPackage[] {
  return normalizeArray<InterviewPackage>(value).map((item) => ({ ...item, basis: item.basis ?? (item.version > 1 ? "refresh" : "initial") }));
}

export async function loadWorkspaceData(): Promise<LocalWorkspaceData> {
  await migrateLegacyData();
  const storedSchema = await readValue<number>(workspaceSchemaKey, 0);
  const [profile, jobs, interviews, mockSessions, materials] = await Promise.all([
    readValue(profileKey, emptyData().profile),
    readValue(jobsKey, []),
    readValue(interviewsKey, []),
    readValue(mockInterviewsKey, []),
    readValue(materialsKey, []),
  ]);
  const data = { profile: normalizeProfile(profile), jobs: normalizeJobs(jobs, { convertLegacyScores: storedSchema < 4 }), interviews: normalizeInterviews(interviews), mockSessions: normalizeArray<MockInterviewSession>(mockSessions), materials: normalizeArray<MaterialPackage>(materials) };
  if (storedSchema < currentWorkspaceSchema) {
    const recovery = createBackup(data);
    const startedAt = new Date().toISOString();
    const log: WorkspaceUpgradeLog = { id: `upgrade_${Date.now()}`, fromSchema: storedSchema, toSchema: currentWorkspaceSchema, startedAt, status: "started" };
    try {
      await writeValues({ [upgradeRecoveryKey]: recovery, [upgradeLogKey]: log });
      await writeValues({ [profileKey]: data.profile, [jobsKey]: data.jobs, [interviewsKey]: data.interviews, [mockInterviewsKey]: data.mockSessions, [materialsKey]: data.materials, [workspaceSchemaKey]: currentWorkspaceSchema });
      const migrated = { ...log, finishedAt: new Date().toISOString(), status: "succeeded" as const };
      await writeValues({ [upgradeLogKey]: migrated });
    } catch (error) {
      try {
        await restoreBackup(recovery);
        await writeValues({ [upgradeLogKey]: { ...log, finishedAt: new Date().toISOString(), status: "rolled_back" as const, error: error instanceof Error ? error.message.slice(0, 240) : "迁移失败" } satisfies WorkspaceUpgradeLog });
      } catch {
      }
      throw error;
    }
  }
  return data;
}

export async function saveProfile(profile: CandidateProfile) { await writeValues({ [profileKey]: normalizeProfile(profile) }); }
export async function saveJobs(jobs: JobWorkspace[]) { await writeValues({ [jobsKey]: normalizeJobs(jobs) }); }
export async function saveInterviewPackages(packages: InterviewPackage[]) { await writeValues({ [interviewsKey]: normalizeInterviews(packages) }); }
export function setPendingMockInterviewConfig(jobId: string, packageVersion: number, config: Pick<MockInterviewSession, "scenario" | "practiceGoal">) { pendingMockConfig.set(`${jobId}:${packageVersion}`, config); }
export async function saveMockInterviewSessions(sessions: MockInterviewSession[]) { await writeValues({ [mockInterviewsKey]: sessions.map((session) => ({ ...session, ...(pendingMockConfig.get(`${session.jobId}:${session.packageVersion}`) ?? {}) })) }); }
export async function saveMaterialPackages(packages: MaterialPackage[]) { await writeValues({ [materialsKey]: normalizeArray<MaterialPackage>(packages) }); }
export async function loadTaskRuns(): Promise<TaskRun[]> {
  const tasks = normalizeArray<TaskRun>(await readValue<unknown>(taskRunsKey, [])).filter((task) => task && typeof task.id === "string").map((task) => ({ ...task, phase: task.phase ?? task.status })).slice(0, 100);
  const recovered = recoverStaleTaskRuns(tasks);
  if (JSON.stringify(recovered) !== JSON.stringify(tasks)) await saveTaskRuns(recovered);
  return recovered;
}
export async function saveTaskRuns(tasks: TaskRun[]) { await writeValues({ [taskRunsKey]: tasks.slice(0, 100) }); }
export async function loadPortalSearchSession(portal: PortalSearchSession["portal"]): Promise<PortalSearchSession | null> {
  const states = await readValue<unknown>(portalSearchStateKey, {});
  if (!states || typeof states !== "object" || Array.isArray(states)) return null;
  const value = (states as Record<string, unknown>)[portal];
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const session = value as Partial<PortalSearchSession>;
  if (session.portal !== portal || typeof session.query !== "string" || !Array.isArray(session.results) || typeof session.message !== "string" || typeof session.completedAt !== "string") return null;
  const filters = session.filters && typeof session.filters === "object" && !Array.isArray(session.filters)
    ? Object.fromEntries(Object.entries(session.filters).filter(([, item]) => typeof item === "string").map(([key, item]) => [key, item as string]))
    : {};
  return { portal, query: session.query.slice(0, 160), filters, results: session.results.slice(0, 20), message: session.message.slice(0, 600), completedAt: session.completedAt, verifiedAt: typeof session.verifiedAt === "string" ? session.verifiedAt : undefined };
}
export async function savePortalSearchSession(session: PortalSearchSession): Promise<void> {
  const states = await readValue<unknown>(portalSearchStateKey, {});
  const current = states && typeof states === "object" && !Array.isArray(states) ? states as Record<string, unknown> : {};
  await writeValues({ [portalSearchStateKey]: { ...current, [session.portal]: { ...session, query: session.query.trim().slice(0, 160), filters: Object.fromEntries(Object.entries(session.filters).filter(([, value]) => typeof value === "string").map(([key, value]) => [key, value.slice(0, 160)])), results: session.results.slice(0, 20), message: session.message.slice(0, 600) } } });
}
export async function loadAssistantConversation(): Promise<AssistantConversationMessage[]> {
  const value = await readValue<unknown>(assistantConversationKey, []);
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is AssistantConversationMessage => Boolean(item && typeof item === "object" && typeof (item as AssistantConversationMessage).id === "string" && ((item as AssistantConversationMessage).role === "user" || (item as AssistantConversationMessage).role === "assistant") && typeof (item as AssistantConversationMessage).content === "string" && typeof (item as AssistantConversationMessage).createdAt === "string")).slice(-100);
}
export async function saveAssistantConversation(messages: AssistantConversationMessage[]) { await writeValues({ [assistantConversationKey]: messages.slice(-100) }); }
export async function clearAssistantConversation() { await deleteValue(assistantConversationKey); }

export function createBackup(data: LocalWorkspaceData): LocalBackup {
  return { schemaVersion: 1, workspaceSchema: currentWorkspaceSchema, exportedAt: new Date().toISOString(), profile: normalizeProfile(data.profile), jobs: normalizeJobs(data.jobs), interviews: normalizeInterviews(data.interviews), mockSessions: normalizeArray<MockInterviewSession>(data.mockSessions), materials: normalizeArray<MaterialPackage>(data.materials) };
}

export function parseBackup(value: unknown): LocalBackup | null {
  if (!value || typeof value !== "object") return null;
  const backup = value as Partial<LocalBackup>;
  if (backup.schemaVersion !== 1 || !backup.profile || !Array.isArray(backup.jobs) || !Array.isArray(backup.interviews) || !Array.isArray(backup.mockSessions) || !Array.isArray(backup.materials)) return null;
  return { schemaVersion: backup.schemaVersion ?? 1, workspaceSchema: typeof backup.workspaceSchema === "number" ? backup.workspaceSchema : 1, exportedAt: typeof backup.exportedAt === "string" ? backup.exportedAt : new Date().toISOString(), profile: normalizeProfile(backup.profile), jobs: normalizeJobs(backup.jobs), interviews: normalizeInterviews(backup.interviews), mockSessions: normalizeArray<MockInterviewSession>(backup.mockSessions), materials: normalizeArray<MaterialPackage>(backup.materials) };
}

export async function restoreBackup(backup: LocalBackup): Promise<LocalWorkspaceData> {
  const data = { profile: normalizeProfile(backup.profile), jobs: normalizeJobs(backup.jobs, { convertLegacyScores: (backup.workspaceSchema ?? 1) < 4 }), interviews: normalizeInterviews(backup.interviews), mockSessions: normalizeArray<MockInterviewSession>(backup.mockSessions), materials: normalizeArray<MaterialPackage>(backup.materials) };
  await writeValues({ [profileKey]: data.profile, [jobsKey]: data.jobs, [interviewsKey]: data.interviews, [mockInterviewsKey]: data.mockSessions, [materialsKey]: data.materials, [migrationKey]: true, [workspaceSchemaKey]: currentWorkspaceSchema });
  return data;
}

export async function saveUpgradeRecoveryPoint(data: LocalWorkspaceData): Promise<void> {
  await writeValues({ [upgradeRecoveryKey]: createBackup(data) });
}

export async function loadUpgradeRecoveryPoint(): Promise<LocalBackup | null> {
  return parseBackup(await readValue<unknown>(upgradeRecoveryKey, null));
}

export async function restoreUpgradeRecoveryPoint(): Promise<LocalWorkspaceData | null> {
  const backup = await loadUpgradeRecoveryPoint();
  return backup ? restoreBackup(backup) : null;
}

export async function loadWorkspaceUpgradeLog(): Promise<WorkspaceUpgradeLog | null> {
  const value = await readValue<unknown>(upgradeLogKey, null);
  return value && typeof value === "object" && typeof (value as WorkspaceUpgradeLog).status === "string" ? value as WorkspaceUpgradeLog : null;
}

export async function clearWorkspaceData(): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  try {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    [profileKey, jobsKey, interviewsKey, mockInterviewsKey, materialsKey, assistantConversationKey, portalSearchStateKey, upgradeRecoveryKey, upgradeLogKey].forEach((key) => store.delete(key));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export type ClearScope = "profile" | "jobs" | "interviews" | "all";

export async function clearWorkspaceScope(scope: ClearScope): Promise<void> {
  const keys = scope === "profile" ? [profileKey] : scope === "jobs" ? [jobsKey] : scope === "interviews" ? [interviewsKey, mockInterviewsKey, materialsKey] : [profileKey, jobsKey, interviewsKey, mockInterviewsKey, materialsKey, assistantConversationKey, portalSearchStateKey];
  const database = await openDatabase();
  if (!database) throw new Error("当前浏览器不支持 IndexedDB，无法清理本地数据。");
  try {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    keys.forEach((key) => store.delete(key));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}
