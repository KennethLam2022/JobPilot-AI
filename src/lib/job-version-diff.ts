import { JobSourceVersion } from "./domain";

export type JobVersionDiff = { field: "title" | "company" | "location" | "salary" | "workMode" | "description" | "sourceUrl"; label: string; before: string; after: string };

const fields: { field: JobVersionDiff["field"]; label: string }[] = [
  { field: "title", label: "职位名称" },
  { field: "company", label: "公司名称" },
  { field: "location", label: "工作地点" },
  { field: "salary", label: "薪资" },
  { field: "workMode", label: "工作方式" },
  { field: "description", label: "JD 正文" },
  { field: "sourceUrl", label: "来源链接" },
];

function normalized(value: string | undefined) {
  return (value ?? "").replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
}

export function diffJobSourceVersions(current: JobSourceVersion, previous?: JobSourceVersion): JobVersionDiff[] {
  if (!previous) return [];
  return fields.map(({ field, label }) => ({ field, label, before: previous[field] ?? "", after: current[field] ?? "" })).filter((item) => normalized(item.before) !== normalized(item.after));
}

export function summarizeJobVersionDiff(diffs: JobVersionDiff[]) {
  if (!diffs.length) return "与上一版本相比没有检测到字段变化";
  const labels = diffs.map((item) => item.label);
  return `检测到 ${diffs.length} 项变化：${labels.join("、")}`;
}
