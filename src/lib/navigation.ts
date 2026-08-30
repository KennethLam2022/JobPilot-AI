export type AppView = "home" | "profile" | "discover" | "workspace" | "interview" | "archive" | "upskill" | "assistant" | "statistics" | "settings";

export const navigationItems: { id: AppView; label: string; icon: string; group: "核心流程" | "辅助工具" | "系统" }[] = [
  { id: "home", label: "工作台", icon: "⌂", group: "核心流程" },
  { id: "profile", label: "我的画像", icon: "◎", group: "核心流程" },
  { id: "discover", label: "职位发现", icon: "⌕", group: "核心流程" },
  { id: "workspace", label: "候选库", icon: "▤", group: "核心流程" },
  { id: "interview", label: "面试中心", icon: "◌", group: "核心流程" },
  { id: "archive", label: "职位归档", icon: "▧", group: "核心流程" },
  { id: "upskill", label: "技能提升", icon: "↗", group: "核心流程" },
  { id: "assistant", label: "小助理", icon: "✦", group: "辅助工具" },
  { id: "statistics", label: "统计中心", icon: "▥", group: "辅助工具" },
  { id: "settings", label: "AI 与数据", icon: "⚙", group: "系统" },
];
