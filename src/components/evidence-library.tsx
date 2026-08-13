"use client";

import { FormEvent, useRef, useState } from "react";
import { CandidateEvidence } from "@/lib/domain";

type Draft = Omit<CandidateEvidence, "id" | "createdAt" | "updatedAt">;
const emptyDraft: Draft = { title: "", context: "", role: "", actions: "", results: "", metrics: "", source: "user", status: "confirmed" };

type Props = {
  items: CandidateEvidence[];
  onSave: (item: CandidateEvidence) => void;
  onDelete: (id: string) => void;
};

export function EvidenceLibrary({ items, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editorRef = useRef<HTMLFormElement>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.role.trim() || !draft.actions.trim()) return;
    const now = new Date().toISOString();
    const existing = items.find((item) => item.id === editingId);
    onSave({ ...draft, title: draft.title.trim(), context: draft.context.trim(), role: draft.role.trim(), actions: draft.actions.trim(), results: draft.results.trim(), metrics: draft.metrics.trim(), id: existing?.id ?? `evidence_${Date.now()}`, createdAt: existing?.createdAt ?? now, updatedAt: now });
    setDraft(emptyDraft);
    setEditingId(null);
  }

  function edit(item: CandidateEvidence) {
    setDraft({ title: item.title, context: item.context, role: item.role, actions: item.actions, results: item.results, metrics: item.metrics, source: item.source, status: item.status });
    setEditingId(item.id);
    requestAnimationFrame(() => {
      editorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      editorRef.current?.querySelector<HTMLInputElement>("#evidence-title")?.focus();
    });
  }

  function setConfirmation(item: CandidateEvidence, status: CandidateEvidence["status"]) {
    onSave({ ...item, status, updatedAt: new Date().toISOString() });
  }

  return <section className="card form-card">
    <div className="card-head"><div><h2>项目证据库</h2><span>可跨职位复用，但只使用已确认的真实事实</span></div><span>{items.length} 条</span></div>
    <p className="settings-help">记录项目背景、本人职责、关键行动和结果。定向 CV 与面试准备会引用已确认条目，不会将培训、推测或团队成果自动写成个人经历。</p>
    {items.length > 0 && <div className="fact-list">{items.map((item) => <article className="fact-row" key={item.id}>
      <div><span className={`fact-status ${item.status === "confirmed" ? "confirmed" : "extracted"}`}>{item.status === "confirmed" ? "已确认" : "待确认"}</span><strong>{item.title}</strong><p><b>背景：</b>{item.context || "未填写"}</p><p><b>本人职责：</b>{item.role}</p><p><b>关键行动：</b>{item.actions}</p>{(item.results || item.metrics) && <p><b>结果：</b>{[item.results, item.metrics].filter(Boolean).join("；")}</p>}</div>
      <div className="fact-actions">
        {item.status === "needs_confirmation"
          ? <button type="button" className="primary" onClick={() => setConfirmation(item, "confirmed")}>确认事实，可用于分析</button>
          : <button type="button" className="secondary" onClick={() => setConfirmation(item, "needs_confirmation")}>退回待确认</button>}
        <button type="button" className="secondary" onClick={() => edit(item)}>编辑</button>
        <button type="button" className="text-button" onClick={() => onDelete(item.id)}>删除</button>
      </div>
    </article>)}</div>}
    <form className="form-grid compact-form evidence-form" ref={editorRef} onSubmit={submit}>
      {editingId && <div className="callout full" aria-live="polite"><strong>正在编辑项目证据</strong><p>修改后点击“保存修改”才会覆盖当前条目；取消不会更改原内容。</p></div>}
      <div className="field full"><label htmlFor="evidence-title">项目或案例名称</label><input id="evidence-title" value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} placeholder="例如：智能问答项目交付协同" /></div>
      <div className="field full"><label htmlFor="evidence-context">背景与目标</label><textarea id="evidence-context" value={draft.context} onChange={(event) => setDraft((current) => ({ ...current, context: event.target.value }))} placeholder="为什么做、面向谁、要解决什么问题" /></div>
      <div className="field"><label htmlFor="evidence-role">本人职责</label><input id="evidence-role" value={draft.role} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value }))} placeholder="明确本人边界" /></div>
      <div className="field"><label htmlFor="evidence-metrics">可核验指标</label><input id="evidence-metrics" value={draft.metrics} onChange={(event) => setDraft((current) => ({ ...current, metrics: event.target.value }))} placeholder="例如：交付周期缩短 20%" /></div>
      <div className="field full"><label htmlFor="evidence-actions">关键行动</label><textarea id="evidence-actions" value={draft.actions} onChange={(event) => setDraft((current) => ({ ...current, actions: event.target.value }))} placeholder="写清你做了哪些关键动作、如何协同或决策" /></div>
      <div className="field full"><label htmlFor="evidence-results">结果与复盘</label><textarea id="evidence-results" value={draft.results} onChange={(event) => setDraft((current) => ({ ...current, results: event.target.value }))} placeholder="填写真实结果、影响范围或复盘；不确定可先留空" /></div>
      <div className="field"><label htmlFor="evidence-source">信息来源</label><select id="evidence-source" value={draft.source} onChange={(event) => setDraft((current) => ({ ...current, source: event.target.value as Draft["source"] }))}><option value="user">用户本人确认</option><option value="resume">简历材料</option><option value="interview_feedback">面试反馈补充</option></select></div>
      <div className="field"><label htmlFor="evidence-status">事实状态</label><select id="evidence-status" value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as Draft["status"] }))}><option value="confirmed">已确认，可引用</option><option value="needs_confirmation">待确认，不引用</option></select></div>
      <div className="form-actions"><button type="button" className="secondary" onClick={() => { setDraft(emptyDraft); setEditingId(null); }}>取消</button><button className="primary" type="submit" disabled={!draft.title.trim() || !draft.role.trim() || !draft.actions.trim()}>{editingId ? "保存修改" : "加入证据库"}</button></div>
    </form>
  </section>;
}
