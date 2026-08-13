"use client";

import { CandidateProfile, StarCase } from "@/lib/domain";

type Props = { profile: CandidateProfile; onChange: (profile: CandidateProfile) => void };

function id() { return `star_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`; }

export function StarLibrary({ profile, onChange }: Props) {
  function update(caseId: string, field: keyof StarCase, value: string) {
    onChange({ ...profile, starLibrary: profile.starLibrary.map((item) => item.id === caseId ? { ...item, [field]: value, updatedAt: new Date().toISOString() } : item) });
  }
  function add() {
    const now = new Date().toISOString();
    onChange({ ...profile, starLibrary: [...profile.starLibrary, { id: id(), title: "", situation: "", task: "", action: "", result: "", linkedEvidenceIds: [], status: "needs_confirmation", createdAt: now, updatedAt: now }] });
  }
  return <section className="card form-card">
    <div className="card-head"><div><h2>STAR 面试案例库</h2><span>只引用真实经历；未确认案例不会进入面试范式。</span></div><span>{profile.starLibrary.filter((item) => item.status === "confirmed").length} 条已确认</span></div>
    {profile.starLibrary.map((item) => <article className="fact-row" key={item.id}><div className="form-grid compact-form"><div className="field full"><label>案例名称</label><input value={item.title} onChange={(event) => update(item.id, "title", event.target.value)} placeholder="例如：跨部门推动 AI 项目交付" /></div><div className="field"><label>Situation 情境</label><textarea value={item.situation} onChange={(event) => update(item.id, "situation", event.target.value)} /></div><div className="field"><label>Task 任务</label><textarea value={item.task} onChange={(event) => update(item.id, "task", event.target.value)} /></div><div className="field"><label>Action 行动</label><textarea value={item.action} onChange={(event) => update(item.id, "action", event.target.value)} /></div><div className="field"><label>Result 结果</label><textarea value={item.result} onChange={(event) => update(item.id, "result", event.target.value)} /></div></div><div className="fact-actions"><span className={`fact-status ${item.status === "confirmed" ? "confirmed" : "extracted"}`}>{item.status === "confirmed" ? "已确认" : "待确认"}</span><button type="button" className="secondary" onClick={() => onChange({ ...profile, starLibrary: profile.starLibrary.map((candidate) => candidate.id === item.id ? { ...candidate, status: "confirmed" } : candidate) })} disabled={!item.title || !item.situation || !item.task || !item.action || !item.result}>确认案例</button><button type="button" className="text-button" onClick={() => onChange({ ...profile, starLibrary: profile.starLibrary.filter((candidate) => candidate.id !== item.id) })}>删除</button></div></article>)}
    <div className="form-actions"><button type="button" className="secondary" onClick={add}>新增 STAR 案例</button></div>
  </section>;
}
