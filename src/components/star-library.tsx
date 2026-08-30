"use client";

import { useState } from "react";
import { CandidateProfile, StarCase } from "@/lib/domain";
import { buildStarDraftsFromEvidence } from "@/lib/star-drafts";

type Props = { profile: CandidateProfile; onChange: (profile: CandidateProfile) => void };

function id() { return `star_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`; }

export function StarLibrary({ profile, onChange }: Props) {
  const [message, setMessage] = useState("");
  function update(caseId: string, field: keyof StarCase, value: string) {
    onChange({ ...profile, starLibrary: profile.starLibrary.map((item) => item.id === caseId ? { ...item, [field]: value, updatedAt: new Date().toISOString() } : item) });
  }
  function add() {
    const now = new Date().toISOString();
    onChange({ ...profile, starLibrary: [...profile.starLibrary, { id: id(), title: "", situation: "", task: "", action: "", result: "", linkedEvidenceIds: [], status: "needs_confirmation", createdAt: now, updatedAt: now }] });
  }
  function generateFromEvidence() {
    const usableEvidence = profile.evidenceLibrary.filter((item) => item.title.trim() && (item.context.trim() || item.role.trim() || item.actions.trim() || item.results.trim() || item.metrics.trim()));
    const drafts = buildStarDraftsFromEvidence(profile.evidenceLibrary, profile.starLibrary);
    if (!drafts.length) {
      setMessage(!usableEvidence.length
        ? "尚未找到可生成 STAR 的项目证据。请先在项目证据库保存至少一条项目名称，并补充背景、职责、行动或结果。"
        : "已录入的项目均已有对应 STAR 案例，无需重复生成。你可以直接编辑现有案例，或新增其他项目证据。"
      );
      return;
    }
    onChange({ ...profile, starLibrary: [...profile.starLibrary, ...drafts] });
    setMessage(`已从 ${drafts.length} 条项目证据生成 STAR 草稿。请逐条核对后再确认；未确认项目和草稿均不会进入面试范式。`);
  }
  return <section className="card form-card">
    <div className="card-head"><div><h2>STAR 面试案例库</h2><span>项目证据写入后会自动生成待确认 STAR 草稿；未确认案例不会进入面试范式。</span></div><span>{profile.starLibrary.filter((item) => item.status === "confirmed").length} 条已确认</span></div>
    <div className="form-actions"><button type="button" className="primary" onClick={generateFromEvidence}>为已有项目补生成 STAR 草稿</button><button type="button" className="secondary" onClick={add}>手动新增 STAR 案例</button></div>
    {message && <div className="callout" role="status">{message}</div>}
    {profile.starLibrary.map((item) => <article className="fact-row" key={item.id}><div className="form-grid compact-form"><div className="field full"><label>案例名称</label><input value={item.title} onChange={(event) => update(item.id, "title", event.target.value)} placeholder="例如：跨部门推动 AI 项目交付" /></div><div className="field"><label>Situation 情境</label><textarea value={item.situation} onChange={(event) => update(item.id, "situation", event.target.value)} /></div><div className="field"><label>Task 任务</label><textarea value={item.task} onChange={(event) => update(item.id, "task", event.target.value)} /></div><div className="field"><label>Action 行动</label><textarea value={item.action} onChange={(event) => update(item.id, "action", event.target.value)} /></div><div className="field"><label>Result 结果</label><textarea value={item.result} onChange={(event) => update(item.id, "result", event.target.value)} /></div></div><div className="fact-actions"><span className={`fact-status ${item.status === "confirmed" ? "confirmed" : "extracted"}`}>{item.status === "confirmed" ? "已确认" : "待确认"}</span><button type="button" className="secondary" onClick={() => onChange({ ...profile, starLibrary: profile.starLibrary.map((candidate) => candidate.id === item.id ? { ...candidate, status: "confirmed" } : candidate) })} disabled={!item.title || !item.situation || !item.task || !item.action || !item.result}>确认案例</button><button type="button" className="text-button" onClick={() => onChange({ ...profile, starLibrary: profile.starLibrary.filter((candidate) => candidate.id !== item.id) })}>删除</button></div></article>)}
  </section>;
}
