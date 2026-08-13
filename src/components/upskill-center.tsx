"use client";

import { useState } from "react";
import { CandidateProfile, JobWorkspace, UpskillItem } from "@/lib/domain";
import { buildUpskillPlan } from "@/lib/upskill";

type Props = { profile: CandidateProfile; jobs: JobWorkspace[]; selected: JobWorkspace | null; onSelect: (id: string) => void; onUpdate: (change: Partial<JobWorkspace>) => void };

const statusLabels = { not_started: "未开始", in_progress: "进行中", completed: "已完成", deferred: "暂不处理" };

export function UpskillCenter({ profile, jobs, selected, onSelect, onUpdate }: Props) {
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<UpskillItem[]>(selected?.upskillPlan ?? []);
  const job = selected;
  function selectJob(id: string) { onSelect(id); setDraft(jobs.find((item) => item.id === id)?.upskillPlan ?? []); setMessage(""); }
  function generate() { if (!job) return; const next = buildUpskillPlan(job, profile); setDraft(next); onUpdate({ upskillPlan: next }); setMessage("已根据当前职位缺口生成行动计划；完成后请补充真实产出并确认状态。"); }
  function updateItem(id: string, change: Partial<UpskillItem>) { const next = draft.map((item) => item.id === id ? { ...item, ...change, updatedAt: new Date().toISOString() } : item); setDraft(next); onUpdate({ upskillPlan: next }); }
  return <><header className="topbar"><div><div className="eyebrow">技能提升</div><h1>把职位缺口，变成下一步行动。</h1><p>计划只帮助你补齐能力证据，不会把学习经历包装成正式工作经历。</p></div><span className="status"><span className="dot" />本地跟踪</span></header><section className="card form-card"><div className="card-head"><h2>选择职位</h2><span>{jobs.length} 个候选职位</span></div><div className="filter-row">{jobs.map((item) => <button type="button" key={item.id} className={`filter ${job?.id === item.id ? "active" : ""}`} onClick={() => selectJob(item.id)}>{item.title} · {item.company || "未填写公司"}</button>)}</div>{!jobs.length && <div className="empty">先在职位发现中导入职位，才能生成岗位级提升计划。</div>}</section>{job && <section className="card form-card"><div className="card-head"><div><h2>{job.title} 的提升计划</h2><span>{job.score === undefined ? "尚未评分" : `当前匹配 ${job.score} 分 · ${job.gaps.length} 项资料/能力缺口`}</span></div><button type="button" className="primary" onClick={generate}>重新生成计划</button></div>{message && <div className="callout">{message}</div>}{draft.length ? <div className="fact-list">{draft.map((item) => <article className="fact-row" key={item.id}><div className="card-head"><h3>{item.title}</h3><select value={item.status} onChange={(event) => updateItem(item.id, { status: event.target.value as UpskillItem["status"] })}>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div><p><strong>缺口：</strong>{item.gap}</p><p><strong>行动：</strong>{item.action}</p><p className="settings-help"><strong>完成凭证：</strong>{item.evidenceOfCompletion}</p><textarea value={item.note} onChange={(event) => updateItem(item.id, { note: event.target.value })} placeholder="记录你的真实练习、链接、产出或下一次复盘要点" /></article>)}</div> : <div className="empty">点击“重新生成计划”，从当前职位的缺口开始。</div>}</section>}</>;
}
