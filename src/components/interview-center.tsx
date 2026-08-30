"use client";

import { useEffect, useState } from "react";
import { ApplicationEvent, applicationStatusGroup, applicationStatusLabel, ApplicationStatusGroup, effectiveAvailability, formatDate, InterviewPackage, InterviewFeedback, JobWorkspace, matchScoreMax, matchScoreThresholds, MockInterviewSession } from "@/lib/domain";
import { MockInterviewPanel } from "@/components/mock-interview-panel";

type Props = {
  jobs: JobWorkspace[];
  selected: JobWorkspace | null;
  packages: InterviewPackage[];
  sessions: MockInterviewSession[];
  onSelect: (id: string) => void;
  onUpdate: (jobId: string, change: Partial<JobWorkspace>, activity?: JobWorkspace["activityLog"][number]) => void;
  onArchive: (job: JobWorkspace) => void;
  onGenerate: (job: JobWorkspace) => void;
  onSaveMock: (jobId: string, version: number, prompt: { id: string; category: "HR" | "业务" | "专业" | "终面"; question: string; source: "prepared" | "followup"; followUpOf?: string }, answer: string) => void;
  onSaveFeedback: (jobId: string, feedback: Omit<InterviewFeedback, "id" | "createdAt">) => void;
};

const basisLabels = { initial: "首次准备", refresh: "资料复核后更新", feedback: "面试反馈后二次准备" };
const roundLabels = { HR: "HR", business: "业务面", professional: "专业面", final: "终面", other: "其他" };
const outcomeLabels = { pending: "待确认", positive: "正向", negative: "未通过", unknown: "未知" };
const applicationOutcomeLabels = { submitted: "已投递", contacted: "已联系", written_test: "笔试", interview: "进入面试", offer: "Offer", rejected: "拒绝", no_response: "无回应", withdrawn: "撤回", other: "其他" };
const stageFilters: Array<{ value: "all" | ApplicationStatusGroup; label: string }> = [
  { value: "all", label: "全部" },
  { value: "not_applied", label: "尚未投递" },
  { value: "applied", label: "已投递" },
  { value: "contacting", label: "沟通中" },
  { value: "no_response", label: "未反馈" },
  { value: "interview_scheduled", label: "已约面" },
  { value: "interviewing", label: "面试中" },
  { value: "completed", label: "已结束" },
];
type JobInfoPanel = "score" | "analysis" | "detail";
const analysisFieldLabels = {
  responsibilities: "核心职责",
  hardRequirements: "硬性要求",
  implicitRequirements: "隐性要求",
  keywords: "关键词",
  idealCandidate: "理想候选人",
  coreCapabilities: "核心能力",
} as const;

function externalJobUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function InterviewCenter({ jobs, selected, packages, sessions, onSelect, onUpdate, onArchive, onGenerate, onSaveMock, onSaveFeedback }: Props) {
  const [stageFilter, setStageFilter] = useState<"all" | ApplicationStatusGroup>("all");
  const [jobInfoPanel, setJobInfoPanel] = useState<JobInfoPanel | null>(null);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [feedbackRound, setFeedbackRound] = useState<InterviewFeedback["round"]>("other");
  const [feedbackOutcome, setFeedbackOutcome] = useState<InterviewFeedback["outcome"]>("unknown");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [eventRound, setEventRound] = useState<ApplicationEvent["round"]>("HR");
  const [eventOutcome, setEventOutcome] = useState<ApplicationEvent["outcome"]>("contacted");
  const [eventNote, setEventNote] = useState("");
  const [eventNextAction, setEventNextAction] = useState("");
  const [eventRejectionReason, setEventRejectionReason] = useState("");
  const [eventOfferSalary, setEventOfferSalary] = useState("");
  const [eventOfferDecision, setEventOfferDecision] = useState<ApplicationEvent["offerDecision"]>("pending");
  const [eventOfferDetails, setEventOfferDetails] = useState("");
  const [eventIsSimulation, setEventIsSimulation] = useState(false);
  const jobPackages = selected ? packages.filter((item) => item.jobId === selected.id).sort((left, right) => right.version - left.version) : [];
  const current = jobPackages.find((item) => item.id === selectedPackageId) ?? jobPackages[0];
  const latestAnalysis = selected?.analysisHistory[0];
  const availability = selected ? effectiveAvailability(selected) : "unknown";
  const applicationUrl = selected ? externalJobUrl(selected.sourceUrl) : null;
  const filteredJobs = jobs.filter((job) => stageFilter === "all" || applicationStatusGroup(job.applicationStatus) === stageFilter);

  useEffect(() => { setJobInfoPanel(null); }, [selected?.id]);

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

  function updateApplicationStatus(value: JobWorkspace["applicationStatus"]) {
    if (!selected) return;
    const applied = value !== "not_applied";
    onUpdate(selected.id, {
      applicationStatus: value,
      appliedAt: applied ? selected.appliedAt ?? new Date().toISOString() : undefined,
      lifecycle: value === "interviewing" || value === "interview_scheduled" ? "interviewing" : applied ? "applied" : "analyzed",
    }, { id: `activity_${Date.now()}`, createdAt: new Date().toISOString(), type: "application", summary: `用户更新投递状态：${applicationStatusLabel(value)}` });
  }

  function archiveSelectedJob() {
    if (!selected || !window.confirm(`确定归档“${selected.title}”吗？投递结果、面试准备、模拟记录和历史材料都会完整保留，可随时在“职位归档”查阅或恢复。`)) return;
    onArchive(selected);
  }

  function saveApplicationEvent() {
    if (!selected || (!eventNote.trim() && !eventRejectionReason.trim() && !eventOfferSalary.trim())) return;
    const event: ApplicationEvent = { id: `application_${Date.now()}`, createdAt: new Date().toISOString(), round: eventRound, outcome: eventOutcome, note: eventNote.trim(), nextAction: eventNextAction.trim() || undefined, rejectionReason: eventRejectionReason.trim() || undefined, offerSalary: eventOfferSalary.trim() || undefined, offerDecision: eventOutcome === "offer" ? eventOfferDecision : undefined, offerDetails: eventOutcome === "offer" ? eventOfferDetails.trim() || undefined : undefined, isSimulation: eventIsSimulation };
    onUpdate(selected.id, { applicationEvents: [event, ...selected.applicationEvents] }, { id: `activity_${Date.now()}`, createdAt: new Date().toISOString(), type: "application", summary: `${eventIsSimulation ? "记录模拟结果" : "记录投递结果"}：${applicationOutcomeLabels[eventOutcome]}` });
    setEventNote(""); setEventNextAction(""); setEventRejectionReason(""); setEventOfferSalary(""); setEventOfferDecision("pending"); setEventOfferDetails(""); setEventIsSimulation(false);
  }

  if (!jobs.length) {
    return <><header className="topbar"><div><div className="eyebrow">面试中心</div><h1>先建立一个职位工作区。</h1><p>面试准备始终绑定具体职位，避免不同公司的题目与答案混在一起。</p></div></header><div className="card empty">导入职位并完成基础分析后，即可生成第一份面试准备包。</div></>;
  }

  return <>
    <header className="topbar"><div><div className="eyebrow">职位隔离的面试准备</div><h1>准备框架，再练临场表达。</h1><p>高频问题用于组织回答；模拟面试复用准备包并单独记录用户回答与反馈。</p></div><div className="status"><span className="dot" />{packages.length} 份准备包</div></header>
    <section className="workspace-layout">
      <aside className="job-list card"><div className="card-head"><h2>选择职位</h2><span>{filteredJobs.length} / {jobs.length} 项</span></div><div className="filter-row">{stageFilters.map((item) => <button key={item.value} className={stageFilter === item.value ? "filter active" : "filter"} onClick={() => setStageFilter(item.value)}>{item.label}</button>)}</div>{filteredJobs.map((job) => <button key={job.id} className={`job-row ${job.id === selected?.id ? "selected" : ""}`} onClick={() => selectJob(job.id)}><strong>{job.title}</strong><span>{job.company || "未填写公司"}</span><div className="job-stage-row"><span className="job-stage">{applicationStatusLabel(job.applicationStatus)}</span><small>{packages.some((item) => item.jobId === job.id) ? "已有准备包" : "尚未准备"}</small></div></button>)}{!filteredJobs.length && <div className="empty">当前阶段没有职位。</div>}</aside>
      <section className="grid workspace-content">
        {selected && <div className="card"><div className="card-head"><div><h2>{selected.title}</h2><span>{selected.company || "未填写公司"}</span></div>{current && <span>V{current.version} · {formatDate(current.updatedAt)}</span>}</div><div className="job-info-actions">{applicationUrl ? <a className="secondary link-button" href={applicationUrl} target="_blank" rel="noreferrer">前往职位页面并投递</a> : <span className="settings-help">未保存职位来源 URL，无法跳转到招聘网站。</span>}<button className="secondary" type="button" onClick={() => setJobInfoPanel("score")}>职位分数{selected.score === undefined ? " · 待分析" : ` · ${selected.score} / ${matchScoreMax}`}</button><button className="secondary" type="button" onClick={() => setJobInfoPanel("analysis")}>完整职位分析</button><button className="secondary" type="button" onClick={() => setJobInfoPanel("detail")}>职位详情</button><button className="danger-text" type="button" onClick={archiveSelectedJob}>归档职位</button></div><div className="field"><label htmlFor="interview-application-status">求职阶段</label><select id="interview-application-status" value={selected.applicationStatus} onChange={(event) => updateApplicationStatus(event.target.value as JobWorkspace["applicationStatus"])}><option value="applied">已投递</option><option value="contacting">HR 反馈 / 沟通中</option><option value="no_response">未反馈</option><option value="interview_scheduled">已约面</option><option value="interviewing">面试中</option><option value="offer">获得 Offer</option><option value="offer_declined">已拒绝 Offer</option><option value="rejected">已拒绝</option><option value="withdrawn">已撤回</option><option value="not_applied">移回候选库</option></select><small>更新为“移回候选库”后，该职位会离开面试中心，回到候选库继续评估。</small></div>{availability === "offline" ? <div className="warning">职位已下线，可复习历史资料，但不生成新的投递准备包。</div> : availability === "stale" ? <div className="warning">职位超过 3 天未复核。可查看已有准备资料，请先回到候选库重新验证后再生成新版本。</div> : <button className="primary" onClick={() => { setSelectedPackageId(null); onGenerate(selected); }}>{current ? "根据当前资料生成新版本" : "生成面试准备包"}</button>}</div>}
        {selected && <div className="card application-results-card"><div className="card-head"><h2>投递结果</h2><span>{selected.applicationEvents.length} 条</span></div><p className="settings-help">记录 HR 回复、笔试、面试和 Offer 的已知事实；它们会与当前职位的后续准备和统计保持一致。</p><div className="form-grid compact-form"><div className="field"><label>轮次</label><select value={eventRound} onChange={(event) => setEventRound(event.target.value as ApplicationEvent["round"])}><option value="HR">HR</option><option value="business">业务</option><option value="professional">专业</option><option value="final">终面</option><option value="other">其他</option></select></div><div className="field"><label>结果</label><select value={eventOutcome} onChange={(event) => setEventOutcome(event.target.value as ApplicationEvent["outcome"])}>{Object.entries(applicationOutcomeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>{eventOutcome === "rejected" && <div className="field full"><label>拒绝原因</label><input value={eventRejectionReason} onChange={(event) => setEventRejectionReason(event.target.value)} placeholder="只填写对方明确说明的原因" /></div>}{eventOutcome === "offer" && <><div className="field"><label>Offer 薪资</label><input value={eventOfferSalary} onChange={(event) => setEventOfferSalary(event.target.value)} placeholder="例如：25K · 14 薪" /></div><div className="field"><label>Offer 决策</label><select value={eventOfferDecision} onChange={(event) => setEventOfferDecision(event.target.value as ApplicationEvent["offerDecision"])}><option value="pending">待决定</option><option value="accepted">接受</option><option value="declined">拒绝</option></select></div><div className="field full"><label>Offer 详情</label><textarea value={eventOfferDetails} onChange={(event) => setEventOfferDetails(event.target.value)} placeholder="记录工作地点、汇报对象、试用期、福利或需要进一步确认的条件" /></div></>}<div className="field full"><label>事实记录</label><textarea value={eventNote} onChange={(event) => setEventNote(event.target.value)} placeholder="只记录对方明确说过的内容" /></div><div className="field full"><label>下一步</label><input value={eventNextAction} onChange={(event) => setEventNextAction(event.target.value)} placeholder="例如：周五前补充作品集" /></div><div className="field full"><label><input type="checkbox" checked={eventIsSimulation} onChange={(event) => setEventIsSimulation(event.target.checked)} /> 这是模拟 / 测试记录</label><small>模拟记录不会改变真实投递状态，也不会进入投递、面试或 Offer 转化统计。</small></div></div><div className="form-actions"><button type="button" className="secondary" onClick={saveApplicationEvent}>保存结果记录</button></div>{selected.applicationEvents.length > 0 && <ul className="activity-list">{selected.applicationEvents.slice(0, 6).map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{item.isSimulation ? "模拟 · " : ""}{item.round ?? "其他"} · {applicationOutcomeLabels[item.outcome]}</strong>{item.offerSalary ? ` · ${item.offerSalary}` : ""}<br />{item.note || item.rejectionReason || item.nextAction || "已记录"}</div></li>)}</ul>}</div>}
        {current ? <>
          <div className="card"><div className="card-head"><h2>准备版本</h2><span>{jobPackages.length} 版</span></div><div className="filter-row">{jobPackages.map((item) => <button key={item.id} className={item.id === current.id ? "filter active" : "filter"} onClick={() => setSelectedPackageId(item.id)}>V{item.version} · {basisLabels[item.basis]}</button>)}</div><p className="settings-help">每个版本只对应当前职位；旧版本和模拟回答会保留，不会被新版本覆盖。</p></div>
          <div className="card"><div className="card-head"><h2>准备资料缺口</h2><span>{current.gaps.length} 项</span></div><ul className="plain-list">{current.gaps.length ? current.gaps.map((gap) => <li key={gap}>{gap}</li>) : <li>基础资料已满足当前准备条件。</li>}</ul></div>
          <div className="interview-grid">{(["HR", "业务", "专业", "终面"] as const).map((category) => { const questions = current.questions.filter((item) => item.category === category); const frequent = questions.filter((item) => item.kind !== "surprise"); const surprise = questions.filter((item) => item.kind === "surprise"); return <div className="card" key={category}><div className="card-head"><h2>{category} 面试问题</h2><span>{questions.length} 题</span></div>{frequent.length > 0 && <><h3>高频题 · 组织回答</h3>{frequent.map((question) => <QuestionCard question={question} key={question.id} />)}</>}{surprise.length > 0 && <><h3>突发题 · 临场反应</h3>{surprise.map((question) => <QuestionCard question={question} key={question.id} />)}</>}</div>; })}</div>
          <MockInterviewPanel key={current.id} job={selected!} packageItem={current} session={sessions.find((item) => item.jobId === selected!.id && item.packageVersion === current.version)} onSave={onSaveMock} />
        </> : <div className="card empty">选择职位后生成准备包。每次生成都会保存为该职位独立版本。</div>}
        {selected && <div className="card"><div className="card-head"><h2>面试反馈与下一版准备</h2><span>{selected.interviewFeedback.length} 条反馈</span></div><p className="settings-help">仅记录用户确认的面试事实。保存后可生成新版本准备包，系统会追加基于反馈的追问。</p><div className="form-grid compact-form"><div className="field"><label>面试轮次</label><select value={feedbackRound} onChange={(event) => setFeedbackRound(event.target.value as InterviewFeedback["round"])}>{Object.entries(roundLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div><div className="field"><label>结果</label><select value={feedbackOutcome} onChange={(event) => setFeedbackOutcome(event.target.value as InterviewFeedback["outcome"])}>{Object.entries(outcomeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div><div className="field full"><label>确认的反馈</label><textarea value={feedbackNote} onChange={(event) => setFeedbackNote(event.target.value)} placeholder="例如：业务方希望进一步说明协同中的个人职责；不要填写未经确认的推测。" /></div><div className="field full"><label>下一步</label><input value={nextAction} onChange={(event) => setNextAction(event.target.value)} placeholder="例如：补充项目指标，准备下一轮业务面" /></div></div><div className="form-actions"><button type="button" className="secondary" disabled={!feedbackNote.trim()} onClick={recordFeedback}>保存反馈</button></div>{selected.interviewFeedback.length > 0 && <ul className="activity-list">{selected.interviewFeedback.slice(0, 5).map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{roundLabels[item.round]} · {outcomeLabels[item.outcome]}</strong><br />{item.note}{item.nextAction ? `；下一步：${item.nextAction}` : ""}</div></li>)}</ul>}</div>}
      </section>
    </section>
    {selected && jobInfoPanel && <JobInfoDialog job={selected} panel={jobInfoPanel} latestAnalysis={latestAnalysis} onClose={() => setJobInfoPanel(null)} />}
  </>;
}

function JobInfoDialog({ job, panel, latestAnalysis, onClose }: { job: JobWorkspace; panel: JobInfoPanel; latestAnalysis: JobWorkspace["analysisHistory"][number] | undefined; onClose: () => void }) {
  const titles = { score: "职位分数", analysis: "完整职位分析", detail: "职位详情" };
  return <div className="job-info-dialog-backdrop" role="presentation" onMouseDown={onClose}><section className="job-info-dialog" role="dialog" aria-modal="true" aria-labelledby="job-info-dialog-title" onMouseDown={(event) => event.stopPropagation()}><div className="card-head"><div><div className="eyebrow">{job.title}</div><h2 id="job-info-dialog-title">{titles[panel]}</h2></div><button type="button" className="secondary" onClick={onClose}>关闭</button></div>{panel === "score" && <ScorePanel job={job} latestAnalysis={latestAnalysis} />}{panel === "analysis" && <AnalysisPanel job={job} latestAnalysis={latestAnalysis} />}{panel === "detail" && <JobDetailPanel job={job} />}</section></div>;
}

function ScorePanel({ job, latestAnalysis }: { job: JobWorkspace; latestAnalysis: JobWorkspace["analysisHistory"][number] | undefined }) {
  if (job.score === undefined) return <div className="empty">该职位尚未完成评分。请回到候选库执行职位分析后再查看匹配结论。</div>;
  return <><div className="score"><strong>{job.score}</strong><span>/ {matchScoreMax} · {job.score >= matchScoreThresholds.high ? "值得优先了解" : job.score >= matchScoreThresholds.medium ? "建议确认技术要求" : "存在明显缺口"}</span></div>{latestAnalysis?.dimensions && <div className="detail-grid score-dimensions">{Object.entries(latestAnalysis.dimensions).map(([key, value]) => <div key={key}><span>{{ skills: "技能", experience: "经历", behavior: "行为", preferences: "偏好", redLines: "红线" }[key]}</span><strong>{value}</strong></div>)}</div>}<section className="dialog-section"><h3>评分依据</h3><ul className="plain-list">{(latestAnalysis?.evidence ?? []).length ? (latestAnalysis?.evidence ?? []).map((item) => <li key={item}>{item}</li>) : <li>当前版本未保留可展示的评分依据。</li>}</ul></section><section className="dialog-section"><h3>主要缺口</h3><ul className="plain-list">{job.gaps.length ? job.gaps.map((item) => <li key={item}>{item}</li>) : <li>暂无明显资料缺口。</li>}</ul></section><section className="dialog-section"><h3>红线提示</h3><ul className="plain-list">{job.redFlags.length ? job.redFlags.map((item) => <li key={item}>{item}</li>) : <li>暂未发现明确红线。</li>}</ul></section></>;
}

function AnalysisPanel({ job, latestAnalysis }: { job: JobWorkspace; latestAnalysis: JobWorkspace["analysisHistory"][number] | undefined }) {
  const analysis = latestAnalysis?.jdAnalysis ?? job.structuredAnalysis;
  if (!analysis) return <div className="empty">该职位尚未形成结构化分析。请回到候选库执行职位分析后再查看六项 JD 解析。</div>;
  return <><div className="detail-grid"><div><span>JD 置信度</span><strong>{analysis.confidence === "high" ? "高" : analysis.confidence === "medium" ? "中" : "低"}</strong></div><div><span>分析路径</span><strong>{latestAnalysis?.executionPath === "model" ? "模型分析" : latestAnalysis ? "本地规则" : "已保存分析"}</strong></div><div><span>资料缺口</span><strong>{job.gaps.length} 项</strong></div><div><span>红线提示</span><strong>{job.redFlags.length} 项</strong></div></div><div className="grid two-columns">{(Object.keys(analysisFieldLabels) as Array<keyof typeof analysisFieldLabels>).map((field) => <section className="dialog-section" key={field}><h3>{analysisFieldLabels[field]}</h3><ul className="plain-list">{analysis[field].length ? analysis[field].map((item) => <li key={item}>{item}</li>) : <li>暂无明确内容。</li>}</ul></section>)}</div>{analysis.evidence.length > 0 && <section className="dialog-section"><h3>证据对照</h3><ul className="plain-list">{analysis.evidence.map((item, index) => <li key={`${item.field}-${index}`}><strong>{item.field}</strong> · {{ jd: "JD 原文", profile: "已确认画像", user: "用户补充" }[item.source]}：{item.detail}</li>)}</ul></section>}</>;
}

function JobDetailPanel({ job }: { job: JobWorkspace }) {
  const sourceUrl = externalJobUrl(job.sourceUrl);
  return <><div className="detail-grid"><div><span>公司</span><strong>{job.company || "未填写"}</strong></div><div><span>地点</span><strong>{job.location || "待确认"}</strong></div><div><span>薪资</span><strong>{job.salary || "待确认"}</strong></div><div><span>来源</span><strong>{job.source || "手工导入"}</strong></div></div>{sourceUrl && <section className="dialog-section"><h3>职位来源</h3><a className="source-link" href={sourceUrl} target="_blank" rel="noreferrer">打开原始职位链接并手动投递</a></section>}<section className="dialog-section"><h3>职位描述</h3><pre className="raw-jd">{job.description || "未保存 JD 正文。"}</pre></section></>;
}

function QuestionCard({ question }: { question: InterviewPackage["questions"][number] }) {
  return <article className="question"><h3>{question.question}</h3><p><strong>回答框架：</strong>{question.framework}</p><p><strong>可用证据：</strong>{question.evidenceHint}</p>{question.suggestedAnswerSource === "model" && question.suggestedAnswer ? <section className="suggested-answer" aria-label="建议回答"><strong>建议回答 · 由会话模型生成</strong><p>{question.suggestedAnswer}</p><small>模型只接收已确认资料；请按真实经历调整，不要照搬未核对的表述。</small></section> : <p className="settings-help">配置会话模型后重新生成准备包，即可获得基于已确认资料的建议回答。</p>}<p><strong>提醒：</strong>{question.riskHint}</p></article>;
}
