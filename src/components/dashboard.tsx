import { useEffect, useState } from "react";
import { CandidateProfile, emptyProfile, ProfileSourceDocument } from "@/lib/domain";
import { loadWorkspaceData, saveProfile } from "@/lib/storage";
import { ColdStartGuide } from "@/components/cold-start-guide";

type Props = {
  completion: number;
  completed: number;
  candidateJobs: number;
  verifiedJobs: number;
  staleJobs: number;
  appliedJobs: number;
  dueFollowUps: number;
  affectedJobs?: number;
  affectedJobSummaries?: { id: string; title: string; company: string; reason: string }[];
  gaps?: string[];
  onProfile: () => void;
  onJobs: () => void;
  onPlatforms: () => void;
  onReanalyze?: () => void;
  profile?: CandidateProfile;
  onProfileChange?: (profile: CandidateProfile) => void;
  onProfileSave?: (profile: CandidateProfile) => void;
  onImportFiles?: (files: File[], kind: ProfileSourceDocument["kind"]) => void | Promise<void>;
  onPasteProfile?: (text: string) => void;
  onOpenModelSettings?: () => void;
  resumeMessage?: string;
};

function Stat({ label, value, help }: { label: string; value: string; help: string }) {
  return <div className="card"><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-help">{help}</div></div>;
}

export function Dashboard({ completion, completed, candidateJobs, verifiedJobs, staleJobs, appliedJobs, dueFollowUps, affectedJobs = 0, affectedJobSummaries = [], gaps = [], onProfile, onJobs, onPlatforms, onReanalyze, profile, onProfileChange, onProfileSave, onImportFiles, onPasteProfile, onOpenModelSettings = () => window.dispatchEvent(new CustomEvent("jobpilot:open-settings")), resumeMessage }: Props) {
  const [guideProfile, setGuideProfile] = useState<CandidateProfile>(profile ?? emptyProfile);

  useEffect(() => {
    if (profile) {
      setGuideProfile(profile);
      return;
    }
    void loadWorkspaceData().then((data) => setGuideProfile(data.profile)).catch(() => undefined);
  }, [profile]);

  function updateGuideProfile(next: CandidateProfile) {
    setGuideProfile(next);
    if (onProfileChange) onProfileChange(next);
    else {
      void saveProfile(next);
      window.dispatchEvent(new CustomEvent("jobpilot:profile-updated", { detail: next }));
    }
  }

  function saveGuideProfile(next: CandidateProfile) {
    if (onProfileSave) onProfileSave(next);
    else void saveProfile(next);
  }
  const steps = [
    { title: "建立求职画像", detail: completion >= 50 ? "基础资料已保存，可继续完善确认项。" : "先填写最小资料集，无需一次填完。", action: "完善资料", done: completion >= 50, onClick: onProfile },
    { title: "选择职位来源", detail: "选择招聘平台或手工导入 JD；登录、验证由用户完成。", action: "选择平台", done: false, onClick: onPlatforms },
    { title: "导入或粘贴 JD", detail: "支持文本、Word、PDF 与图片 OCR，原文会独立保存。", action: "导入 JD", done: candidateJobs > 0, onClick: onJobs },
    { title: "分析、准备与跟进", detail: "查看匹配、在线状态、材料和面试准备。", action: "进入候选库", done: false, onClick: onJobs },
  ];

  return <>
    <header className="topbar"><div><div className="eyebrow">填写你的个人信息</div><h1>先上传简历，<br />或从这里开始填写。</h1><p>我们会根据你的信息，帮你分析职位、准备材料和面试。</p></div><div className="status"><span className="dot" />本地数据已启用</div></header>
    <ColdStartGuide profile={guideProfile} onChange={updateGuideProfile} onSave={saveGuideProfile} onImportFiles={onImportFiles} onPasteProfile={onPasteProfile} onReviewProfile={onProfile} onOpenModelSettings={onOpenModelSettings} importResultMessage={resumeMessage} />
    {affectedJobs > 0 && <section className="callout"><strong>{affectedJobs} 个已分析职位需要重评</strong><p>已确认的画像或 JD 已变化。批量重评只运行本地规则，不会批量调用模型。</p><ul className="plain-list">{affectedJobSummaries.slice(0, 5).map((item) => <li key={item.id}><strong>{item.title}</strong>{item.company ? ` · ${item.company}` : ""} · {item.reason}</li>)}</ul>{affectedJobs > 5 && <small>还有 {affectedJobs - 5} 个职位待处理。</small>}{onReanalyze && <div className="form-actions"><button className="secondary" type="button" onClick={onReanalyze}>批量重新评分</button></div>}</section>}
    <section className="grid stats">
      <Stat label="画像完整度" value={`${completion}%`} help={`已填写 ${completed} / 8 项`} />
      <Stat label="候选职位" value={String(candidateJobs)} help="已导入的职位工作区" />
      <Stat label="已验证职位" value={String(verifiedJobs)} help="当前确认仍可访问" />
      <Stat label="待复核职位" value={String(staleJobs)} help="超过 3 天未验证" />
      <Stat label="待跟进" value={String(dueFollowUps)} help="用户设定且已到期的本地待办" />
      <Stat label="已确认投递" value={String(appliedJobs)} help="仅记录用户自行完成的投递" />
    </section>
    <section className="grid content-grid">
      <div className="card workflow-card"><div className="card-head"><h2>求职流程</h2><span>P0 基础闭环</span></div><div className="steps">{steps.map((step, index) => <div className={`step ${step.done ? "done" : ""}`} key={step.title}><div className="step-number">{step.done ? "✓" : index + 1}</div><div><div className="step-title">{step.title}</div><p>{step.detail}</p></div><button className="step-action" onClick={step.onClick}>{step.action}</button></div>)}</div></div>
      <aside className="grid dashboard-side"><div className="card"><div className="card-head"><h2>资料缺口</h2><span>{gaps.length ? "优先补齐" : "已满足基础要求"}</span></div>{gaps.length ? <ul className="gap-list">{gaps.slice(0, 6).map((gap, index) => <li key={gap}><span>{gap}</span><span className="tag">{index < 2 ? "高优先级" : "待补充"}</span></li>)}</ul> : <div className="empty">基础画像已具备，可继续导入职位并准备面试。</div>}<div className="form-actions"><button className="secondary" onClick={onProfile}>补齐资料</button></div></div><details className="boundary-note"><summary>产品边界</summary><p>JobPilot AI 协助理解职位、整理证据和准备面试。最终投递、扫码、验证码和外部平台操作始终由用户确认完成。</p></details></aside>
    </section>
  </>;
}
