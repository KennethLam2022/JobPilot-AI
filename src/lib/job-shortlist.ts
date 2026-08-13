import type { CandidateProfile } from "@/lib/domain";

export type JobSummary = { title: string; location?: string; salary?: string; description?: string };
export type ShortlistRecommendation = { level: "优先查看" | "建议确认" | "低优先级"; reasons: string[] };

function normalized(value: string | undefined) {
  return (value || "").toLowerCase().replace(/\s+/g, "");
}

function roleKeywords(value: string) {
  return value.split(/[、，,；;\/\n]/).map((item) => item.trim()).filter((item) => item.length >= 2).slice(0, 8);
}

export function recommendJobSummary(job: JobSummary, profile: CandidateProfile): ShortlistRecommendation {
  const title = normalized(job.title);
  const summary = normalized(`${job.title} ${job.description || ""}`);
  const constraints = normalized(profile.constraints);
  const reasons: string[] = [];
  let positives = 0;

  const matchedRole = roleKeywords(profile.targetRoles).find((keyword) => summary.includes(normalized(keyword)) || title.includes(normalized(keyword)));
  if (matchedRole) { positives += 1; reasons.push(`岗位方向与目标“${matchedRole}”接近`); }
  if (profile.city.trim() && normalized(job.location).includes(normalized(profile.city))) { positives += 1; reasons.push(`工作地点符合“${profile.city}”偏好`); }
  if (/双休|周末双休/.test(summary)) { positives += 1; reasons.push("摘要显示双休或周末双休"); }
  if (/驻场|长期出差/.test(summary) && /不驻场|不接受驻场|不出差/.test(constraints)) return { level: "低优先级", reasons: ["与已填写的驻场/出差红线冲突"] };
  if (/英文|英语/.test(summary) && /英语|英文/.test(constraints)) reasons.push("建议确认英语要求是否与个人情况匹配");
  if (!profile.targetRoles.trim() || !profile.city.trim()) reasons.push("画像信息不完整，建议补充目标岗位或城市后再筛选");

  if (positives >= 2) return { level: "优先查看", reasons: reasons.slice(0, 3) };
  if (positives === 1) return { level: "建议确认", reasons: reasons.slice(0, 3) };
  return { level: "低优先级", reasons: reasons.length ? reasons.slice(0, 3) : ["仅有职位摘要，建议查看完整 JD 后再判断"] };
}
