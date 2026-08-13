"use client";

import { useState } from "react";
import { effectiveAvailability, formatDate, InterviewPackage, InterviewFeedback, JobWorkspace, MockInterviewSession } from "@/lib/domain";
import { MockInterviewPanel } from "@/components/mock-interview-panel";

type Props = {
  jobs: JobWorkspace[];
  selected: JobWorkspace | null;
  packages: InterviewPackage[];
  sessions: MockInterviewSession[];
  onSelect: (id: string) => void;
  onGenerate: (job: JobWorkspace) => void;
  onSaveMock: (jobId: string, version: number, prompt: { id: string; category: "HR" | "业务" | "专业" | "终面"; question: string; source: "prepared" | "followup"; followUpOf?: string }, answer: string) => void;
  onSaveFeedback: (jobId: string, feedback: Omit<InterviewFeedback, "id" | "createdAt">) => void;
};

const basisLabels = { initial: "首次准备", refresh: "资料复核后更新", feedback: "面试反馈后二次准备" };
const roundLabels = { HR: "HR", business: "业务面", professional: "专业面", final: "终面", other: "其他" };
const outcomeLabels = { pending: "待确认", positive: "正向", negative: "未通过", unknown: "未知" };

export function InterviewCenter({ jobs, selected, packages, sessions, onSelect, onGenerate, onSaveMock, onSaveFeedback }: Props) {
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [feedbackRound, setFeedbackRound] = useState<InterviewFeedback["round"]>("other");
  const [feedbackOutcome, setFeedbackOutcome] = useState<InterviewFeedback["outcome"]>("unknown");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [nextAction, setNextAction] = useState("");
  const jobPackages = selected ? packages.filter((item) => item.jobId === selected.id).sort((left, right) => right.version - left.version) : [];
  const current = jobPackages.find((item) => item.id === selectedPackageId) ?? jobPackages[0];
  const availability = selected ? effectiveAvailability(selected) : "unknown";

  function selectJob(jobId: string) {
    setSelectedPackageId(null);
    onSelect(jobId);
  }

  function recordFeedback() {
    if (!selected || !feedbackNote.trim()) return;
    onSaveFeedback(selected.id, {
      round: feedbackRound,
      outcome: feedbackOutcome,
      note: feedbackNote.trim(),
      nextAction: nextAction.trim() || undefined,
    });
    setFeedbackNote("");
    setNextAction("");
  }

  if (!jobs.length) {
    return <><header className="topbar"><div><div className="eyebrow">面试中心</div><h1>先建立一个职位工作区。</h1><p>面试准备始终绑定具体职位，避免不同公司的题目与答案混在一起。</p></div></header><div className="card empty">导入职位并完成基础分析后，即可生成第一份面试准备包。</div></>;
  }

  return <>
    <header className="topbar"><div><div className="eyebrow">职位隔离的面试准备</div><h1>准备框架，再练临场表达。</h1><p>高频问题用于组织回答；模拟面试复用准备包并单独记录用户回答与反馈。</p></div><div className="status"><span className="dot" />{packages.length} 份准备包</div></header>
    <section className="workspace-layout">
      <aside className="job-list card"><div className="card-head"><h2>选择职位</h2><span>{jobs.length} 项</span></div>{jobs.map((job) => <button key={job.id} className={`job-row ${job.id === selected?.id ? "selected" : ""}`} onClick={() => selectJob(job.id)}><strong>{job.title}</strong><span>{job.company || "未填写公司"}</span><small>{packages.some((item) => item.jobId === job.id) ? "已有准备包" : "尚未准备"}</small></button>)}</aside>
      <section className="grid workspace-content">
        {selected && <div className="card"><div className="card-head"><div><h2>{selected.title}</h2><span>{selected.company || "未填写公司"}</span></div>{current && <span>V{current.version} · {formatDate(current.updatedAt)}</span>}</div>{availability === "offline" ? <div className="warning">职位已下线，可复习历史资料，但不生成新的投递准备包。</div> : availability === "stale" ? <div className="warning">职位超过 3 天未复核。可查看已有准备资料，请先回到候选库重新验证后再生成新版本。</div> : <button className="primary" onClick={() => { setSelectedPackageId(null); onGenerate(selected); }}>{current ? "根据当前资料生成新版本" : "生成面试准备包"}</button>}</div>}
        {current ? <>
          <div className="card"><div className="card-head"><h2>准备版本</h2><span>{jobPackages.length} 版</span></div><div className="filter-row">{jobPackages.map((item) => <button key={item.id} className={item.id === current.id ? "filter active" : "filter"} onClick={() => setSelectedPackageId(item.id)}>V{item.version} · {basisLabels[item.basis]}</button>)}</div><p className="settings-help">每个版本只对应当前职位；旧版本和模拟回答会保留，不会被新版本覆盖。</p></div>
          <div className="card"><div className="card-head"><h2>准备资料缺口</h2><span>{current.gaps.length} 项</span></div><ul className="plain-list">{current.gaps.length ? current.gaps.map((gap) => <li key={gap}>{gap}</li>) : <li>基础资料已满足当前准备条件。</li>}</ul></div>
          <div className="interview-grid">{(["HR", "业务", "专业", "终面"] as const).map((category) => { const questions = current.questions.filter((item) => item.category === category); const frequent = questions.filter((item) => item.kind !== "surprise"); const surprise = questions.filter((item) => item.kind === "surprise"); return <div className="card" key={category}><div className="card-head"><h2>{category} 面试问题</h2><span>{questions.length} 题</span></div>{frequent.length > 0 && <><h3>高频题 · 组织回答</h3>{frequent.map((question) => <QuestionCard question={question} key={question.id} />)}</>}{surprise.length > 0 && <><h3>突发题 · 临场反应</h3>{surprise.map((question) => <QuestionCard question={question} key={question.id} />)}</>}</div>; })}</div>
          <MockInterviewPanel key={current.id} job={selected!} packageItem={current} session={sessions.find((item) => item.jobId === selected!.id && item.packageVersion === current.version)} onSave={onSaveMock} />
        </> : <div className="card empty">选择职位后生成准备包。每次生成都会保存为该职位独立版本。</div>}
        {selected && <div className="card"><div className="card-head"><h2>面试反馈与下一版准备</h2><span>{selected.interviewFeedback.length} 条反馈</span></div><p className="settings-help">仅记录用户确认的面试事实。保存后可生成新版本准备包，系统会追加基于反馈的追问。</p><div className="form-grid compact-form"><div className="field"><label>面试轮次</label><select value={feedbackRound} onChange={(event) => setFeedbackRound(event.target.value as InterviewFeedback["round"])}>{Object.entries(roundLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div><div className="field"><label>结果</label><select value={feedbackOutcome} onChange={(event) => setFeedbackOutcome(event.target.value as InterviewFeedback["outcome"])}>{Object.entries(outcomeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div><div className="field full"><label>确认的反馈</label><textarea value={feedbackNote} onChange={(event) => setFeedbackNote(event.target.value)} placeholder="例如：业务方希望进一步说明协同中的个人职责；不要填写未经确认的推测。" /></div><div className="field full"><label>下一步</label><input value={nextAction} onChange={(event) => setNextAction(event.target.value)} placeholder="例如：补充项目指标，准备下一轮业务面" /></div></div><div className="form-actions"><button type="button" className="secondary" disabled={!feedbackNote.trim()} onClick={recordFeedback}>保存反馈</button></div>{selected.interviewFeedback.length > 0 && <ul className="activity-list">{selected.interviewFeedback.slice(0, 5).map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{roundLabels[item.round]} · {outcomeLabels[item.outcome]}</strong><br />{item.note}{item.nextAction ? `；下一步：${item.nextAction}` : ""}</div></li>)}</ul>}</div>}
      </section>
    </section>
  </>;
}

function QuestionCard({ question }: { question: InterviewPackage["questions"][number] }) {
  return <article className="question"><h3>{question.question}</h3><p><strong>回答框架：</strong>{question.framework}</p><p><strong>可用证据：</strong>{question.evidenceHint}</p><p><strong>提醒：</strong>{question.riskHint}</p></article>;
}
