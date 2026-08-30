"use client";

import { FormEvent } from "react";
import { CandidateFact, CandidateFactStatus, CandidateProfile, ProfileRevision } from "@/lib/domain";
import { EvidenceLibrary } from "@/components/evidence-library";
import { ProjectEvidenceExtractor } from "@/components/project-evidence-extractor";
import { StructuredProfileEditor } from "@/components/structured-profile-editor";
import { StarLibrary } from "@/components/star-library";
import { workHistoryQualityIssues } from "@/lib/resume-structure";

type ProfileTextField = "name" | "city" | "targetRoles" | "salary" | "education" | "experience" | "strengths" | "constraints";

type Props = {
  profile: CandidateProfile;
  onFactStatus: (id: string, status: CandidateFactStatus) => void;
  onApplyFact: (fact: CandidateFact) => void;
  onRestoreRevision: (revision: ProfileRevision) => void;
  onSaveEvidence: (item: CandidateProfile["evidenceLibrary"][number]) => void;
  onDeleteEvidence: (id: string) => void;
  onChange: (field: ProfileTextField, value: string) => void;
  onStructuredChange: (profile: CandidateProfile) => void;
  onQuickSave: (profile: CandidateProfile) => void;
  onClearProfile: () => void;
  onBack: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
};

const fields: { key: ProfileTextField; label: string; placeholder: string; multiline?: boolean; full?: boolean; help?: string }[] = [
  { key: "name", label: "称呼", placeholder: "例如：林先生" },
  { key: "city", label: "目标城市", placeholder: "例如：广州" },
  { key: "targetRoles", label: "目标岗位", placeholder: "例如：AI 产品经理、AI 项目经理", full: true },
  { key: "salary", label: "薪资下限", placeholder: "例如：20K" },
  { key: "strengths", label: "相邻能力与转型准备", placeholder: "例如：AI 视频生产、需求访谈、方案汇报、跨部门协调、培训经历", multiline: true, full: true },
  { key: "constraints", label: "工作条件与红线", placeholder: "例如：广州、双休、日常上下班、不长期驻场、可接受的出差范围", multiline: true, full: true, help: "这些条件会影响后续职位匹配和红线提示。" },
];

const statusLabel: Record<CandidateFactStatus, string> = {
  confirmed: "已确认",
  extracted: "待确认",
  inferred: "待核实",
  rejected: "已驳回",
  missing: "待补充",
};

const revisionLabels = { manual_save: "手动保存", assistant_confirmed: "小助理确认写入", restore: "从历史版本恢复" };

export function ProfileForm({ profile, onFactStatus, onApplyFact, onRestoreRevision, onSaveEvidence, onDeleteEvidence, onChange, onStructuredChange, onQuickSave, onClearProfile, onBack, onSave }: Props) {
  const pendingStructuredCount = [profile.educations, profile.workHistory, profile.skills, profile.certifications, profile.awards, profile.languages, profile.evidenceLibrary, profile.starLibrary].flat().filter((item) => item.status === "needs_confirmation").length + profile.facts.filter((item) => item.status === "extracted" || item.status === "inferred").length;
  const workQualityIssues = workHistoryQualityIssues(profile.workHistory);
  function confirmAllReviewedItems() {
    if (workQualityIssues.length) { window.alert(`当前工作经历存在 ${workQualityIssues.length} 项重复或字段串位风险。请先逐条删除或修正异常记录，不能批量确认。`); return; }
    if (!window.confirm("将所有当前待确认资料标记为已确认，并允许后续评分、材料和面试引用。请确保已逐条核对，是否继续？")) return;
    const next = {
      ...profile,
      facts: profile.facts.map((item) => item.status === "extracted" || item.status === "inferred" ? { ...item, status: "confirmed" as const } : item),
      educations: profile.educations.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      workHistory: profile.workHistory.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      skills: profile.skills.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      certifications: profile.certifications.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      awards: profile.awards.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      languages: profile.languages.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      evidenceLibrary: profile.evidenceLibrary.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
      starLibrary: profile.starLibrary.map((item) => item.status === "needs_confirmation" ? { ...item, status: "confirmed" as const } : item),
    };
    onStructuredChange(next);
    onQuickSave(next);
  }
  function renderFieldContent(field: typeof fields[number]) {
    return <>
      <label htmlFor={field.key}>{field.label}</label>
      {field.multiline
        ? <textarea id={field.key} value={profile[field.key]} onChange={(event) => onChange(field.key, event.target.value)} placeholder={field.placeholder} />
        : <input id={field.key} value={profile[field.key]} onChange={(event) => onChange(field.key, event.target.value)} placeholder={field.placeholder} />}
      {profile.facts.filter((fact) => fact.field === field.key && (fact.status === "extracted" || fact.status === "inferred")).slice(0, 1).map((fact) => <div className="field-review" key={fact.id}><span>简历识别，待确认</span><p>{fact.value}</p><div className="fact-actions"><button type="button" className="secondary" onClick={() => onApplyFact(fact)}>采用识别结果</button><button type="button" className="text-button" onClick={() => onFactStatus(fact.id, "rejected")}>识别有误</button></div></div>)}
      {field.help && <small>{field.help}</small>}
    </>;
  }
  return <>
    <header className="topbar">
      <div>
        <div className="eyebrow">填写你的个人信息</div>
        <h1>先让我们了解你。</h1>
        <p>上传简历或填写资料。我们会整理你的学历、工作经历、技能和证书；每一条都由你确认后，才会用于职位匹配和面试准备。</p>
      </div>
      <div className="workspace-actions"><button className="danger" type="button" onClick={onClearProfile}>清理个人信息</button><button className="secondary" onClick={onBack}>返回工作台</button></div>
    </header>
    <form className="card form-card" onSubmit={onSave}>
      <div className="card-head"><h2>你的个人资料</h2><span>下面的信息来自简历或你填写的内容，请逐条确认。</span></div>
      {profile.sourceDocuments.length > 0 && <div className="settings-help">已导入 {profile.sourceDocuments.length} 份资料。需要补充或重新上传时，请返回工作台操作。</div>}
      {(pendingStructuredCount > 0 || profile.contactCandidates.length > 0) && <div className="form-actions"><span className="settings-help">已识别 {pendingStructuredCount} 条信息。请检查学历、工作经历、技能和证书，确认无误后再使用。{profile.contactCandidates.length ? ` 另有 ${profile.contactCandidates.length} 条联系方式需要确认。` : ""}</span>{workQualityIssues.length > 0 && <div className="callout">检测到 {workQualityIssues.length} 项工作经历异常：{workQualityIssues[0]}。请先逐条修正，批量确认已锁定。</div>}{pendingStructuredCount > 0 && <button className="secondary" type="button" disabled={workQualityIssues.length > 0} onClick={confirmAllReviewedItems}>确认并使用这些信息</button>}</div>}
      <div className="form-grid">
        {fields.filter((field) => field.key === "name" || field.key === "city").map((field) => <div className="field" key={field.key}>{renderFieldContent(field)}</div>)}
        <div className="profile-target-group full"><div className="field">{renderFieldContent(fields.find((field) => field.key === "targetRoles")!)}</div><div className="field">{renderFieldContent(fields.find((field) => field.key === "salary")!)}</div></div>
        {fields.filter((field) => field.key !== "name" && field.key !== "city" && field.key !== "targetRoles" && field.key !== "salary").map((field) => <div className={`field ${field.full ? "full" : ""}`} key={field.key}>{renderFieldContent(field)}</div>)}
      </div>
      <div className="form-actions"><button type="button" className="secondary" onClick={onBack}>暂不保存</button><button type="submit" className="primary">保存画像</button></div>
    </form>
    <StructuredProfileEditor profile={profile} onChange={onStructuredChange} />
    <ProjectEvidenceExtractor onSave={onSaveEvidence} />
    <EvidenceLibrary items={profile.evidenceLibrary} onSave={onSaveEvidence} onDelete={onDeleteEvidence} />
    <StarLibrary profile={profile} onChange={onStructuredChange} />
    <section className="card form-card"><div className="card-head"><h2>画像版本</h2><span>保留最近 {profile.revisions.length} 个版本</span></div><p className="settings-help">恢复会新建一个版本，不会删除原有记录。基础资料、事实、项目证据和结构化画像会一并恢复。</p>{profile.revisions.length ? <ul className="activity-list">{profile.revisions.slice(0, 8).map((revision) => <li key={revision.id}><span>{new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(revision.createdAt))}</span><div><strong>{revisionLabels[revision.reason]}</strong> · {revision.snapshot.targetRoles || "未填写目标岗位"}<br /><button type="button" className="text-button" onClick={() => onRestoreRevision(revision)}>恢复此版本</button></div></li>)}</ul> : <div className="empty">首次保存画像后，会在这里保留可恢复版本。</div>}</section>
  </>;
}
