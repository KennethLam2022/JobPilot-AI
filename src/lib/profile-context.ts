import { CandidateFactField, CandidateProfile } from "./domain";

export type ConfirmedProfileContext = {
  basic: { city: string; targetRoles: string; salary: string; constraints: string; employmentStatus: string };
  narrative: { education: string; experience: string; strengths: string; transitionMotivation: string; departureReason: string };
  preferences: CandidateProfile["preferences"];
  educations: Array<Pick<CandidateProfile["educations"][number], "institution" | "degree" | "major" | "startDate" | "endDate" | "details">>;
  workHistory: Array<Pick<CandidateProfile["workHistory"][number], "company" | "title" | "startDate" | "endDate" | "location" | "responsibilities" | "achievements" | "tools">>;
  skills: Array<Pick<CandidateProfile["skills"][number], "name" | "category" | "level" | "evidence">>;
  certifications: Array<Pick<CandidateProfile["certifications"][number], "name" | "issuer" | "date" | "note">>;
  languages: Array<Pick<CandidateProfile["languages"][number], "name" | "level" | "note">>;
  projectEvidence: Array<Pick<CandidateProfile["evidenceLibrary"][number], "title" | "context" | "role" | "actions" | "results" | "metrics">>;
  starCases: Array<Pick<CandidateProfile["starLibrary"][number], "title" | "situation" | "task" | "action" | "result">>;
};

export function confirmedAvailability(profile: CandidateProfile) {
  const direct = profile.preferences.availability.trim();
  if (direct) return direct;
  const confirmedConstraints = profile.facts
    .filter((fact) => fact.field === "constraints" && fact.status === "confirmed")
    .map((fact) => fact.value)
    .join("；");
  const trustedConstraints = confirmedConstraints || (profile.facts.some((fact) => fact.field === "constraints") ? "" : profile.constraints);
  return trustedConstraints.match(/(?:到岗(?:时间)?[：:\s]*|可)?(马上到岗|马上|随时到岗|一周内到岗|\d+\s*(?:天|周|月)内到岗)/)?.[1] ?? "";
}

function confirmedScalar(profile: CandidateProfile, field: CandidateFactField, value: string) {
  if (!value.trim()) return "";
  const candidates = profile.facts.filter((fact) => fact.field === field && fact.status !== "rejected");
  if (!candidates.length) return value;
  return candidates.some((fact) => fact.status === "confirmed" && fact.value.trim() === value.trim()) ? value : "";
}

export function confirmedProfileContext(profile: CandidateProfile): ConfirmedProfileContext {
  return {
    basic: { city: profile.city, targetRoles: confirmedScalar(profile, "targetRoles", profile.targetRoles), salary: confirmedScalar(profile, "salary", profile.salary), constraints: confirmedScalar(profile, "constraints", profile.constraints), employmentStatus: profile.employmentStatus },
    narrative: {
      education: confirmedScalar(profile, "education", profile.education),
      experience: confirmedScalar(profile, "experience", profile.experience),
      strengths: confirmedScalar(profile, "strengths", profile.strengths),
      transitionMotivation: profile.behavioralProfile.status === "confirmed" ? profile.behavioralProfile.transitionMotivation : "",
      departureReason: profile.behavioralProfile.status === "confirmed" ? profile.behavioralProfile.departureReason : "",
    },
    preferences: { ...profile.preferences, availability: confirmedAvailability(profile) },
    educations: profile.educations.filter((item) => item.status === "confirmed").map(({ institution, degree, major, startDate, endDate, details }) => ({ institution, degree, major, startDate, endDate, details })),
    workHistory: profile.workHistory.filter((item) => item.status === "confirmed").map(({ company, title, startDate, endDate, location, responsibilities, achievements, tools }) => ({ company, title, startDate, endDate, location, responsibilities, achievements, tools })),
    skills: profile.skills.filter((item) => item.status === "confirmed").map(({ name, category, level, evidence }) => ({ name, category, level, evidence })),
    certifications: profile.certifications.filter((item) => item.status === "confirmed").map(({ name, issuer, date, note }) => ({ name, issuer, date, note })),
    languages: profile.languages.filter((item) => item.status === "confirmed").map(({ name, level, note }) => ({ name, level, note })),
    projectEvidence: profile.evidenceLibrary.filter((item) => item.status === "confirmed").map(({ title, context, role, actions, results, metrics }) => ({ title, context, role, actions, results, metrics })),
    starCases: profile.starLibrary.filter((item) => item.status === "confirmed").map(({ title, situation, task, action, result }) => ({ title, situation, task, action, result })),
  };
}

export function confirmedProfileText(profile: CandidateProfile) {
  const work = profile.workHistory.filter((item) => item.status === "confirmed").map((item) => `${item.company} ${item.title} ${item.responsibilities} ${item.achievements} ${item.tools}`);
  const skills = profile.skills.filter((item) => item.status === "confirmed").map((item) => `${item.name} ${item.category} ${item.level} ${item.evidence}`);
  const evidence = profile.evidenceLibrary.filter((item) => item.status === "confirmed").map((item) => `${item.title} ${item.context} ${item.role} ${item.actions} ${item.results} ${item.metrics}`);
  const education = profile.educations.filter((item) => item.status === "confirmed").map((item) => `${item.degree} ${item.institution} ${item.major} ${item.details}`);
  const certifications = profile.certifications.filter((item) => item.status === "confirmed").map((item) => `${item.name} ${item.issuer} ${item.date} ${item.note}`);
  const languages = profile.languages.filter((item) => item.status === "confirmed").map((item) => `${item.name} ${item.level} ${item.note}`);
  const motivation = profile.behavioralProfile.status === "confirmed" ? `${profile.behavioralProfile.transitionMotivation} ${profile.behavioralProfile.idealEnvironment}` : "";
  return [confirmedScalar(profile, "targetRoles", profile.targetRoles), confirmedScalar(profile, "experience", profile.experience), confirmedScalar(profile, "strengths", profile.strengths), confirmedScalar(profile, "education", profile.education), confirmedScalar(profile, "constraints", profile.constraints), motivation, profile.preferences.targetIndustries.join(" "), profile.preferences.mustHaves.join(" "), profile.preferences.dealBreakers.join(" "), work.join("\n"), skills.join("\n"), evidence.join("\n"), education.join("\n"), certifications.join("\n"), languages.join("\n")].filter(Boolean).join("\n");
}

export type ProfileGapId = "identity" | "review_import" | "target_roles" | "education" | "experience" | "skills" | "transition_motivation" | "departure_reason" | "salary" | "availability" | "constraints" | "references";

export type ProfileCompletionGap = {
  id: ProfileGapId;
  label: string;
};

export function profileCompletionGapItems(profile: CandidateProfile, options: { includeSkipped?: boolean } = {}): ProfileCompletionGap[] {
  const gaps: ProfileCompletionGap[] = [];
  const skipped = options.includeSkipped ? new Set<string>() : new Set(profile.onboarding?.skippedTargets ?? []);
  const add = (id: ProfileGapId, label: string, complete: boolean) => { if (!complete && !skipped.has(id)) gaps.push({ id, label }); };
  const hasPendingImport = profile.contactCandidates.some((item) => item.status === "needs_confirmation")
    || profile.facts.some((item) => item.status === "extracted" || item.status === "inferred")
    || [profile.educations, profile.workHistory, profile.skills, profile.certifications, profile.languages, profile.evidenceLibrary].flat().some((item) => item.status === "needs_confirmation");
  add("review_import", "确认简历与资料草稿", !hasPendingImport);
  add("identity", "身份与目标城市", Boolean(profile.name && profile.city));
  add("target_roles", "目标岗位或搜索关键词", Boolean(profile.targetRoles));
  add("education", "学历概述", Boolean(profile.education));
  add("experience", "工作或项目经历", Boolean(profile.experience));
  add("skills", "核心能力概述", Boolean(profile.strengths));
  add("transition_motivation", "求职或转型动机", Boolean(profile.behavioralProfile.transitionMotivation));
  add("departure_reason", "离职或求职原因", Boolean(profile.behavioralProfile.departureReason));
  add("salary", "薪资期望", Boolean(profile.salary));
  add("availability", "到岗时间", Boolean(confirmedAvailability(profile)));
  add("constraints", "工作条件与红线", Boolean(profile.constraints));
  add("references", "推荐人信息", Boolean(profile.references.length));
  return gaps;
}

export function resolveOnboardingTarget(profile: CandidateProfile, currentTarget?: string, options: { includeSkipped?: boolean } = {}): ProfileGapId | undefined {
  const gaps = profileCompletionGapItems(profile, options);
  const importReview = gaps.find((item) => item.id === "review_import");
  if (importReview) return importReview.id;
  return gaps.find((item) => item.id === currentTarget)?.id ?? gaps[0]?.id;
}

export function profileCompletionGaps(profile: CandidateProfile) {
  return profileCompletionGapItems(profile).map((item) => item.label);
}
