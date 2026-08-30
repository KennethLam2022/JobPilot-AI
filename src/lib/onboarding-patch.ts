import { CandidateProfile, OnboardingProfilePatch } from "./domain";

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function unique(values: string[]) {
  return [...new Set(values.map(text).filter(Boolean))];
}

export function normalizeOnboardingPatch(value: unknown): OnboardingProfilePatch {
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const referenceSource = source.reference && typeof source.reference === "object" ? source.reference as Record<string, unknown> : null;
  const skills = Array.isArray(source.skills) ? unique(source.skills.filter((item): item is string => typeof item === "string")) : [];
  const dealBreakers = Array.isArray(source.dealBreakers) ? unique(source.dealBreakers.filter((item): item is string => typeof item === "string")) : [];
  const reference = referenceSource && text(referenceSource.name)
    ? { name: text(referenceSource.name), title: text(referenceSource.title), organization: text(referenceSource.organization), relationship: text(referenceSource.relationship), contact: text(referenceSource.contact), note: text(referenceSource.note) }
    : undefined;
  return {
    name: text(source.name), city: text(source.city), targetRoles: text(source.targetRoles), education: text(source.education), experience: text(source.experience), strengths: text(source.strengths), skills,
    salary: text(source.salary), availability: text(source.availability), constraints: text(source.constraints), dealBreakers,
    transitionMotivation: text(source.transitionMotivation), departureReason: text(source.departureReason), reference,
  };
}

export function hasOnboardingPatch(value: OnboardingProfilePatch) {
  return Boolean(value.name || value.city || value.targetRoles || value.education || value.experience || value.strengths || value.skills?.length || value.salary || value.availability || value.constraints || value.dealBreakers?.length || value.transitionMotivation || value.departureReason || value.reference?.name);
}

export function onboardingPatchEntries(value: OnboardingProfilePatch) {
  return [
    ["称呼", value.name], ["目标城市", value.city], ["目标岗位", value.targetRoles], ["学历概述", value.education], ["工作/项目经历", value.experience], ["核心能力", value.strengths],
    ["技能", value.skills?.join("、")], ["薪资期望", value.salary], ["到岗时间", value.availability], ["工作条件", value.constraints],
    ["硬性排除", value.dealBreakers?.join("、")], ["转型/求职动机", value.transitionMotivation], ["离职/求职原因", value.departureReason],
    ["推荐人", value.reference?.name ? [value.reference.name, value.reference.title, value.reference.organization].filter(Boolean).join(" · ") : ""],
  ].filter((item): item is [string, string] => typeof item[1] === "string" && Boolean(item[1].trim()));
}

export function applyOnboardingPatch(profile: CandidateProfile, patch: OnboardingProfilePatch): CandidateProfile {
  const normalized = normalizeOnboardingPatch(patch);
  const newSkills = unique(normalized.skills ?? []).filter((name) => !profile.skills.some((item) => item.name === name)).map((name, index) => ({
    id: `skill_onboarding_${Date.now()}_${index}`, name, category: "other" as const, level: "", evidence: "经用户确认后由建档引导员写入", status: "confirmed" as const,
  }));
  const reference = normalized.reference?.name ? {
    id: `reference_onboarding_${Date.now()}`, name: normalized.reference.name, title: normalized.reference.title ?? "", organization: normalized.reference.organization ?? "", relationship: normalized.reference.relationship ?? "", contact: normalized.reference.contact ?? "", note: normalized.reference.note ?? "经用户确认后由建档引导员写入", status: "confirmed" as const,
  } : null;
  return {
    ...profile,
    name: normalized.name || profile.name,
    city: normalized.city || profile.city,
    targetRoles: normalized.targetRoles || profile.targetRoles,
    education: normalized.education || profile.education,
    experience: normalized.experience || profile.experience,
    strengths: normalized.strengths || profile.strengths,
    salary: normalized.salary || profile.salary,
    constraints: normalized.constraints || profile.constraints,
    skills: [...profile.skills, ...newSkills],
    references: reference ? [...profile.references, reference] : profile.references,
    behavioralProfile: {
      ...profile.behavioralProfile,
      transitionMotivation: normalized.transitionMotivation || profile.behavioralProfile.transitionMotivation,
      departureReason: normalized.departureReason || profile.behavioralProfile.departureReason,
      source: normalized.transitionMotivation || normalized.departureReason ? "user" : profile.behavioralProfile.source,
      status: normalized.transitionMotivation || normalized.departureReason ? "confirmed" : profile.behavioralProfile.status,
    },
    preferences: {
      ...profile.preferences,
      salaryRange: normalized.salary || profile.preferences.salaryRange,
      availability: normalized.availability || profile.preferences.availability,
      dealBreakers: unique([...profile.preferences.dealBreakers, ...(normalized.dealBreakers ?? [])]),
    },
    searchConfig: {
      ...profile.searchConfig,
      roleKeywords: unique([...profile.searchConfig.roleKeywords, ...(normalized.targetRoles ? normalized.targetRoles.split(/[、,，\n]/) : [])]),
      idealLocations: unique([...profile.searchConfig.idealLocations, ...(normalized.city ? normalized.city.split(/[、,，\n]/) : [])]),
    },
    onboarding: { ...profile.onboarding, pendingPatch: undefined },
  };
}
