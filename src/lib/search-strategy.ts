import { CandidateProfile } from "./domain";

export type SearchPlan = {
  keyword: string;
  city: string;
  salary: string;
  workMode: string;
  notes: string[];
};

const cityAliases: Record<string, string> = {
  "广州": "广州", "广州市": "广州", "深圳": "深圳", "深圳市": "深圳", "北京": "北京", "北京市": "北京", "上海": "上海", "上海市": "上海", "杭州": "杭州", "杭州市": "杭州", "成都": "成都", "成都市": "成都",
};

export function createSearchPlan(profile: CandidateProfile): SearchPlan {
  const keyword = profile.searchConfig.roleKeywords[0] || profile.targetRoles.split(/[、,，/\n]/).map((item) => item.trim()).find(Boolean) || "";
  const cityRaw = profile.searchConfig.idealLocations[0] || profile.city || "";
  const city = cityAliases[cityRaw] || cityRaw;
  const salary = profile.preferences.salaryRange || profile.salary;
  const workMode = profile.preferences.workMode;
  const notes = [
    salary && "薪资已作为人工复核条件；不同门户未必支持此筛选。",
    profile.preferences.dealBreakers.length && `红线将在候选库初筛中核对：${profile.preferences.dealBreakers.join("、")}`,
    profile.searchConfig.targetCompanies.length && `公司偏好将在候选库排序中解释：${profile.searchConfig.targetCompanies.join("、")}`,
  ].filter((item): item is string => Boolean(item));
  return { keyword, city, salary, workMode, notes };
}

const portalCities = {
    liepin: { 广州: "050020", 深圳: "050090", 北京: "010", 上海: "020", 杭州: "050010", 成都: "050030" },
    boss: { 广州: "101280100", 深圳: "101280600", 北京: "101010100", 上海: "101020100", 杭州: "101210100", 成都: "101270100" },
    "51job": { 广州: "030200", 深圳: "040000", 北京: "010000", 上海: "020000", 杭州: "080200", 成都: "090200" },
    zhilian: { 广州: "763", 深圳: "765", 北京: "530", 上海: "538", 杭州: "653", 成都: "801" },
} as const;

export type CityPortal = keyof typeof portalCities;

export function portalCityCode(portal: CityPortal, city: string) {
  return portalCities[portal][city as keyof typeof portalCities[typeof portal]] ?? "";
}

export function portalCityNames(portal: CityPortal) {
  return Object.keys(portalCities[portal]);
}

export function portalCityNameFromCode(portal: CityPortal, cityCode: string, fallback = "广州") {
  return Object.entries(portalCities[portal]).find(([, code]) => code === cityCode)?.[0] ?? fallback;
}

export function liepinSalaryCode(salary: string) {
  const numeric = Number((salary.match(/\d+/)?.[0] ?? "0"));
  if (!numeric) return "";
  if (numeric < 10) return "1";
  if (numeric < 16) return "2";
  if (numeric < 21) return "3";
  if (numeric < 31) return "4";
  if (numeric < 51) return "5";
  if (numeric < 101) return "6";
  return "7";
}
