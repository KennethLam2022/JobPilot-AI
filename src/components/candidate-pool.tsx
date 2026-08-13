"use client";

import { useEffect, useState } from "react";
import { analysisExecutionLabel, analysisReasonLabel, analyzeJob, getInterviewPreflight } from "@/lib/analysis";
import { downloadApplicationPackageMarkdown, downloadApplicationPackageWord, downloadCandidatePoolMarkdown, downloadJobMarkdown, downloadJobWord, downloadMaterialMarkdown, downloadMaterialWord } from "@/lib/export";
import { ApplicationEvent, availabilityLabel, CandidateProfile, effectiveAvailability, formatDate, getFollowUpRecommendation, isFollowUpDue, JobAvailability, JobWorkspace, lifecycleLabel, MaterialPackage } from "@/lib/domain";
import { buildJobComparison, findSimilarJobs, rankJobsForReview } from "@/lib/job-insights";
import { diffJobSourceVersions, summarizeJobVersionDiff } from "@/lib/job-version-diff";
import { classifyHRMessage } from "@/lib/hr-message";
import { isSafeMaterialForExport } from "@/lib/materials";

type Activity = JobWorkspace["activityLog"][number];

type Props = {
  profile: CandidateProfile;
  jobs: JobWorkspace[];
  selected: JobWorkspace | null;
  materials: MaterialPackage[];
  onSelect: (id: string) => void;
  onView: (id: string) => void;
  onUpdate: (jobId: string, change: Partial<JobWorkspace>, activity?: Activity) => void;
  onAnalyze: (reason?: "user_correction", correction?: string) => void;
  onInterview: (job: JobWorkspace) => void;
  onGenerateMaterial: (job: JobWorkspace) => void;
  onGenerateCommunicationDraft: (job: JobWorkspace) => void;
  onGenerateCoverLetter: (job: JobWorkspace) => void;
  onGenerateApplicationFields: (job: JobWorkspace) => void;
  onSaveEditedMaterial: (material: MaterialPackage, sections: MaterialPackage["sections"]) => void;
};

const verificationMethodLabels = { manual: "用户人工确认", portal: "平台详情页", api: "官方接口" };

function summaryForScore(score?: number) {
  if (score === undefined) return "待分析";
  if (score >= 70) return "值得优先了解";
  if (score >= 55) return "建议确认技术要求";
  return "存在明显缺口";
}

export function CandidatePool({ profile, jobs, selected, materials, onSelect, onView, onUpdate, onAnalyze, onInterview, onGenerateMaterial, onGenerateCommunicationDraft, onGenerateCoverLetter, onGenerateApplicationFields, onSaveEditedMaterial }: Props) {
  const [filter, setFilter] = useState<"all" | "high" | "active">("all");
  const [verificationStatus, setVerificationStatus] = useState<JobAvailability>(selected ? effectiveAvailability(selected) : "unknown");
  const [verificationMethod, setVerificationMethod] = useState<"manual" | "portal" | "api">("manual");
  const [verificationReason, setVerificationReason] = useState("");
  const [correction, setCorrection] = useState("");
  const [followUpAt, setFollowUpAt] = useState("");
  const [tagInput, setTagInput] = useState(selected?.tags.join("、") ?? "");
  const [capturedReason, setCapturedReason] = useState(selected?.capturedReason ?? "");
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [eventRound, setEventRound] = useState<ApplicationEvent["round"]>("HR");
  const [eventOutcome, setEventOutcome] = useState<ApplicationEvent["outcome"]>("contacted");
  const [eventNote, setEventNote] = useState("");
  const [eventNextAction, setEventNextAction] = useState("");
  const [eventRejectionReason, setEventRejectionReason] = useState("");
  const [eventOfferSalary, setEventOfferSalary] = useState("");
  const [eventOfferDecision, setEventOfferDecision] = useState<ApplicationEvent["offerDecision"]>("pending");
  const [eventOfferDetails, setEventOfferDetails] = useState("");
  const [eventIsSimulation, setEventIsSimulation] = useState(false);
  const [hrMessage, setHrMessage] = useState("");

  useEffect(() => { setFollowUpAt(selected?.followUpAt ? selected.followUpAt.slice(0, 16) : ""); setTagInput(selected?.tags.join("、") ?? ""); setCapturedReason(selected?.capturedReason ?? ""); }, [selected?.id, selected?.followUpAt, selected?.capturedReason, selected?.tags]);

  if (!selected) return <><header className="topbar"><div><div className="eyebrow">候选库</div><h1>还没有职位工作区。</h1><p>先导入一份 JD，才能开始匹配、验证和准备。</p></div></header><div className="card empty">暂时没有职位。请从“职位导入”创建第一份工作区。</div></>;
  const currentSelected = selected;

  const filteredJobs = rankJobsForReview(jobs.filter((job) => filter === "all" || (filter === "high" ? job.priority === "high" : job.lifecycle !== "not_interested")));
  const heuristic = analyzeJob(selected, profile);
  const latestAnalysis = selected.analysisHistory[0];
  const preflight = getInterviewPreflight(selected, profile);
  const selectedAvailability = effectiveAvailability(selected);
  const isOffline = selectedAvailability === "offline";
  const isStale = selectedAvailability === "stale";
  const latestMaterial = materials.find((item) => item.jobId === selected.id && item.type === "cv_outline");
  const latestCommunication = materials.find((item) => item.jobId === selected.id && item.type === "communication_draft");
  const latestCoverLetter = materials.find((item) => item.jobId === selected.id && item.type === "cover_letter");
  const latestApplicationFields = materials.find((item) => item.jobId === selected.id && item.type === "application_fields");
  const followUpRecommendation = getFollowUpRecommendation(selected);
  const similarJobs = findSimilarJobs(selected, jobs);
  const comparisons = buildJobComparison(jobs.filter((job) => comparisonIds.includes(job.id)));
  const latestSourceVersion = selected.sourceVersions[0];
  const previousSourceVersion = selected.sourceVersions[1];
  const jdDiffs = latestSourceVersion ? diffJobSourceVersions(latestSourceVersion, previousSourceVersion) : [];

  function updateWithLog(change: Partial<JobWorkspace>, type: Activity["type"], summary: string) {
    onUpdate(currentSelected.id, change, { id: `activity_${Date.now()}`, createdAt: new Date().toISOString(), type, summary });
  }

  function recordVerification() {
    if (!selected) return;
    const now = new Date().toISOString();
    const reason = verificationReason.trim();
    const record = { id: `verification_${Date.now()}`, verifiedAt: now, method: verificationMethod, status: verificationStatus, reason };
    updateWithLog({ availability: verificationStatus, lastVerifiedAt: now, verificationHistory: [record, ...selected.verificationHistory], lifecycle: verificationStatus === "online" ? "verified" : selected.lifecycle }, "availability", `重新验证：${availabilityLabel(verificationStatus)}（${verificationMethodLabels[verificationMethod]}）${reason ? `；${reason}` : ""}`);
    setVerificationReason("");
  }

  function saveCorrectionAndReanalyze() {
    if (!correction.trim()) return;
    onAnalyze("user_correction", correction);
    setCorrection("");
  }

  function saveFollowUp() {
    const value = followUpAt ? new Date(followUpAt).toISOString() : undefined;
    updateWithLog({ followUpAt: value }, "note", value ? `设置下次跟进：${formatDate(value)}` : "清除下次跟进");
  }

  function saveCollectionContext() {
    const tags = [...new Set(tagInput.split(/[、,，\n]/).map((item) => item.trim()).filter(Boolean))].slice(0, 8);
    const reason = capturedReason.trim().slice(0, 240) || `${currentSelected.source || "手工 JD"} 导入`;
    updateWithLog({ tags, capturedReason: reason }, "note", `更新收录信息：${tags.length ? `标签 ${tags.join("、")}` : "未设置标签"}`);
  }

  function saveApplicationEvent() {
    if (!eventNote.trim() && !eventRejectionReason.trim() && !eventOfferSalary.trim()) return;
    const event: ApplicationEvent = { id: `application_${Date.now()}`, createdAt: new Date().toISOString(), round: eventRound, outcome: eventOutcome, note: eventNote.trim(), nextAction: eventNextAction.trim() || undefined, rejectionReason: eventRejectionReason.trim() || undefined, offerSalary: eventOfferSalary.trim() || undefined, offerDecision: eventOutcome === "offer" ? eventOfferDecision : undefined, offerDetails: eventOutcome === "offer" ? eventOfferDetails.trim() || undefined : undefined, isSimulation: eventIsSimulation };
    updateWithLog({ applicationEvents: [event, ...currentSelected.applicationEvents] }, "application", `${eventIsSimulation ? "记录模拟结果" : "记录投递结果"}：${eventOutcome}`);
    setEventNote(""); setEventNextAction(""); setEventRejectionReason(""); setEventOfferSalary(""); setEventOfferDecision("pending"); setEventOfferDetails(""); setEventIsSimulation(false);
  }

  function saveHRMessage() {
    if (!hrMessage.trim()) return;
    const result = classifyHRMessage(hrMessage);
    const record = { id: `hr_${Date.now()}`, createdAt: new Date().toISOString(), message: hrMessage.trim(), ...result };
    updateWithLog({ hrMessages: [record, ...currentSelected.hrMessages] }, "note", `分类 HR 消息：${result.category}`);
    setHrMessage("");
  }

  function toggleComparison() {
    if (!selected) return;
    const selectedId = selected.id;
    setComparisonIds((current) => current.includes(selectedId) ? current.filter((id) => id !== selectedId) : current.length >= 3 ? current : [...current, selectedId]);
  }

  return <><JobFieldEvidenceCard version={latestSourceVersion} /><ApplicationOutcomeDetails outcome={eventOutcome} decision={eventOfferDecision} details={eventOfferDetails} onDecisionChange={setEventOfferDecision} onDetailsChange={setEventOfferDetails} />
    <header className="topbar"><div><div className="eyebrow">候选库与职位工作区</div><h1>把机会放在同一份上下文里。</h1><p>原始 JD、分析、验证、面试准备和投递记录围绕同一职位保存。</p></div><div className="workspace-actions"><div className="status"><span className="dot" />本地候选库 {jobs.length} 项</div><button className="secondary" onClick={() => downloadCandidatePoolMarkdown(jobs)}>导出候选库 Markdown</button></div></header>
    <section className="workspace-layout">
      <aside className="job-list card">
        <div className="card-head"><h2>候选职位</h2><span>按优先级与状态排序</span></div>
        <div className="filter-row"><button className={filter === "all" ? "filter active" : "filter"} onClick={() => setFilter("all")}>全部</button><button className={filter === "high" ? "filter active" : "filter"} onClick={() => setFilter("high")}>高优先级</button><button className={filter === "active" ? "filter active" : "filter"} onClick={() => setFilter("active")}>进行中</button></div>
        {filteredJobs.map((job) => <button key={job.id} className={`job-row ${job.id === selected.id ? "selected" : ""}`} onClick={() => { onView(job.id); onSelect(job.id); setVerificationStatus(effectiveAvailability(job)); setVerificationReason(""); setFollowUpAt(job.followUpAt ? job.followUpAt.slice(0, 16) : ""); }}><strong>{job.title}</strong><span>{job.company || "未填写公司"} · {job.source}</span><small>{job.salary || "薪资待确认"} · {summaryForScore(job.score)} · {isFollowUpDue(job) ? "待跟进" : availabilityLabel(effectiveAvailability(job))}</small>{job.tags.length > 0 && <span className="job-tags">{job.tags.map((tag) => <i key={tag}>{tag}</i>)}</span>}</button>)}
        {!filteredJobs.length && <div className="empty">当前筛选条件下没有职位。</div>}
      </aside>
      <section className="grid workspace-content">
        <div className="card">
          <div className="card-head"><div><h2>{selected.title}</h2><span>{selected.company || "未填写公司"} · 收录于 {formatDate(selected.capturedAt)} · 最近查看 {formatDate(selected.lastViewedAt)}</span></div><span className={`availability ${selectedAvailability}`}>{availabilityLabel(selectedAvailability)}</span></div>
          <div className="detail-grid"><Detail label="地点" value={selected.location || "未填写"} /><Detail label="薪资" value={selected.salary || "未填写"} /><Detail label="工作方式" value={selected.workMode || "待确认"} /><Detail label="处理状态" value={lifecycleLabel(selected.lifecycle)} /></div>
          <div className="workspace-actions"><button className="primary" onClick={() => onAnalyze()}>执行初筛分析</button><button className="secondary" onClick={() => downloadJobMarkdown(selected)}>导出 Markdown</button><button className="secondary" onClick={() => void downloadJobWord(selected)}>导出 Word</button><button className="secondary" onClick={() => downloadApplicationPackageMarkdown(selected, materials.filter((item) => item.jobId === selected.id))}>导出最终申请包</button><button className="secondary" onClick={() => onGenerateMaterial(selected)}>生成岗位级 CV 草稿</button><button className="secondary" disabled={isOffline || isStale} onClick={() => onGenerateCoverLetter(selected)}>生成求职信</button><button className="secondary" disabled={isOffline || isStale} onClick={() => onGenerateApplicationFields(selected)}>生成网申字段包</button><button className="secondary" disabled={isOffline || isStale} onClick={() => onGenerateCommunicationDraft(selected)}>生成沟通草稿</button><button className="secondary" disabled={isOffline || isStale} onClick={() => onInterview(selected)}>生成面试准备</button><button className={comparisonIds.includes(selected.id) ? "primary" : "secondary"} onClick={toggleComparison}>{comparisonIds.includes(selected.id) ? "移出职位比较" : comparisonIds.length >= 3 ? "最多比较 3 个职位" : "加入职位比较"}</button><label className="select-label">优先级<select value={selected.priority} onChange={(event) => updateWithLog({ priority: event.target.value as JobWorkspace["priority"] }, "priority", `更新优先级：${event.target.value}`)}><option value="high">高</option><option value="normal">正常</option><option value="deferred">暂缓</option></select></label></div>
          {isOffline && <div className="warning">职位已明确下线。历史分析和面试资料会保留，但不能新增投递记录。</div>}
          {isStale && <div className="warning">职位超过 3 天未复核。请先在下方重新验证，再进入新的面试准备或投递流程。</div>}
        </div>
        <div className="card"><div className="card-head"><h2>收录信息</h2><span>帮助你回看决策依据</span></div><div className="form-grid compact-form"><div className="field"><label htmlFor="job-tags">标签</label><input id="job-tags" value={tagInput} onChange={(event) => setTagInput(event.target.value)} placeholder="例如：高优先级、AI 转型、需确认薪资（用顿号或逗号分隔）" /><small>最多 8 个标签，仅用于当前本地候选库。</small></div><div className="field"><label htmlFor="captured-reason">为什么收录</label><input id="captured-reason" value={capturedReason} onChange={(event) => setCapturedReason(event.target.value)} placeholder="例如：匹配较高，想先确认岗位实际技术深度" /></div></div><div className="form-actions"><button className="secondary" type="button" onClick={saveCollectionContext}>保存收录信息</button></div></div>
        {followUpRecommendation && <div className="callout"><strong>{isFollowUpDue(selected) ? "建议现在跟进" : "跟进建议"}</strong><p>{followUpRecommendation.reason}；建议时间：{formatDate(followUpRecommendation.dueAt)}；已记录跟进 {followUpRecommendation.followUpCount} 次。</p><small>仅生成本地提醒，不会自动联系 HR 或发送消息。</small></div>}
        {similarJobs.length > 0 && <div className="card"><div className="card-head"><h2>疑似重复机会</h2><span>{similarJobs.length} 项</span></div><div className="callout">这些职位可能是同一机会的重复发布或相近岗位。建议先比较 JD、更新时间和投递状态，避免重复投入或重复投递。</div><ul className="plain-list">{similarJobs.slice(0, 3).map(({ job, reason }) => <li key={job.id}><strong>{job.title}</strong> · {job.company || "公司待确认"}：{reason}</li>)}</ul></div>}
        {comparisons.length > 1 && <div className="card"><div className="card-head"><h2>职位比较</h2><span>{comparisons.length} / 3</span></div><p className="settings-help">比较复用候选库的既有分数、验证、红线和资料缺口；不会产生第二套评分。</p><div className="comparison-grid">{comparisons.map(({ job, availability, conclusion }) => <article key={job.id}><h3>{job.title}</h3><p>{job.company || "公司待确认"}</p><dl><div><dt>匹配</dt><dd>{job.score === undefined ? "待分析" : `${job.score} / 95`}</dd></div><div><dt>状态</dt><dd>{availabilityLabel(availability)}</dd></div><div><dt>薪资</dt><dd>{job.salary || "待确认"}</dd></div><div><dt>地点</dt><dd>{job.location || "待确认"}</dd></div><div><dt>主要缺口</dt><dd>{job.gaps[0] || "暂无明显资料缺口"}</dd></div><div><dt>建议</dt><dd>{conclusion}</dd></div></dl></article>)}</div></div>}
        <div className="card">
          <div className="card-head"><h2>重新验证职位</h2><span>{selected.lastVerifiedAt ? `最近验证：${formatDate(selected.lastVerifiedAt)}` : "尚未验证"}</span></div>
          <p className="settings-help">请根据你看到的官方职位页、平台详情页或官方接口填写结果。网络失败应标为“无法确认”，不能直接视为下线。</p>
          <div className="form-grid compact-form">
            <div className="field"><label htmlFor="verify-status">验证结果</label><select id="verify-status" value={verificationStatus} onChange={(event) => setVerificationStatus(event.target.value as JobAvailability)}><option value="online">仍可访问</option><option value="offline">明确已下线</option><option value="unknown">无法确认</option><option value="stale">需要复核</option></select></div>
            <div className="field"><label htmlFor="verify-method">验证方式</label><select id="verify-method" value={verificationMethod} onChange={(event) => setVerificationMethod(event.target.value as typeof verificationMethod)}><option value="manual">用户人工确认</option><option value="portal">平台详情页</option><option value="api">官方接口</option></select></div>
            <div className="field full"><label htmlFor="verify-reason">说明或失败原因</label><input id="verify-reason" value={verificationReason} onChange={(event) => setVerificationReason(event.target.value)} placeholder="例如：页面提示职位已结束；需重新登录，暂无法确认" /></div>
          </div>
          <div className="form-actions"><button type="button" className="primary" onClick={recordVerification}>保存验证结果</button></div>
          {selected.verificationHistory.length > 0 && <ul className="activity-list verification-list">{selected.verificationHistory.slice(0, 5).map((record) => <li key={record.id}><span>{formatDate(record.verifiedAt)}</span><div><strong>{availabilityLabel(record.status)}</strong> · {verificationMethodLabels[record.method]}{record.reason ? `：${record.reason}` : ""}</div></li>)}</ul>}
        </div>
        <MaterialCard title="岗位级 CV 草稿" material={latestMaterial} history={materials.filter((item) => item.jobId === selected.id && item.type === "cv_outline")} onSaveEdited={onSaveEditedMaterial} />
        <MaterialCard title="联系 HR 前的沟通草稿" material={latestCommunication} history={materials.filter((item) => item.jobId === selected.id && item.type === "communication_draft")} onSaveEdited={onSaveEditedMaterial} />
        <div className="card"><div className="card-head"><h2>最终申请包</h2><span>汇总当前岗位材料</span></div><p className="settings-help">包含岗位级 CV、求职信、网申字段和沟通草稿；仅供你审阅、编辑并自行投递。</p>{materials.filter((item) => item.jobId === selected.id).some((item) => !isSafeMaterialForExport(item)) && <div className="callout">存在未通过事实校验的历史 CV 版本。请重新生成岗位级 CV；修复前不会导出最终申请包。</div>}<div className="form-actions"><button className="secondary" type="button" disabled={materials.filter((item) => item.jobId === selected.id).some((item) => !isSafeMaterialForExport(item))} onClick={() => downloadApplicationPackageMarkdown(selected, materials.filter((item) => item.jobId === selected.id))}>导出申请包 Markdown</button><button className="secondary" type="button" disabled={materials.filter((item) => item.jobId === selected.id).some((item) => !isSafeMaterialForExport(item))} onClick={() => void downloadApplicationPackageWord(selected, materials.filter((item) => item.jobId === selected.id))}>导出申请包 Word</button></div></div>
        <MaterialCard title="求职信草稿" material={latestCoverLetter} history={materials.filter((item) => item.jobId === selected.id && item.type === "cover_letter")} onSaveEdited={onSaveEditedMaterial} />
        <MaterialCard title="网申字段包" material={latestApplicationFields} history={materials.filter((item) => item.jobId === selected.id && item.type === "application_fields")} onSaveEdited={onSaveEditedMaterial} />
        {latestAnalysis && <div className="card"><div className="card-head"><h2>单职位深度分析摘要</h2><span>同一职位、同一分析版本</span></div><div className="detail-grid"><Detail label="匹配结论" value={`${selected.score ?? "待分析"} · ${summaryForScore(selected.score)}`} /><Detail label="JD 置信度" value={latestAnalysis.jdAnalysis?.confidence === "high" ? "高" : latestAnalysis.jdAnalysis?.confidence === "medium" ? "中" : "低"} /><Detail label="资料缺口" value={`${selected.gaps.length} 项`} /><Detail label="红线提示" value={`${selected.redFlags.length} 项`} /></div><p className="settings-help">下面的结构化 JD、匹配证据、定向材料和面试准备均基于当前职位与当前画像版本；画像或 JD 更新后会提示重新分析。</p><div className="form-actions"><button className="secondary" type="button" onClick={() => onAnalyze()}>刷新深度分析</button><button className="secondary" type="button" onClick={() => onGenerateMaterial(selected)}>生成岗位级材料</button><button className="secondary" type="button" onClick={() => onInterview(selected)}>进入面试准备</button></div></div>}
        <div className="card"><div className="card-head"><h2>原始 JD</h2><span>不会被 AI 覆盖</span></div><pre className="raw-jd">{selected.description}</pre></div>
        {latestAnalysis?.jdAnalysis && <div className="card"><div className="card-head"><h2>结构化 JD 分析</h2><span>置信度：{latestAnalysis.jdAnalysis.confidence === "high" ? "高" : latestAnalysis.jdAnalysis.confidence === "medium" ? "中" : "低"}</span></div><div className="grid two-columns"><AnalysisList title="核心职责" items={latestAnalysis.jdAnalysis.responsibilities} /><AnalysisList title="硬性要求" items={latestAnalysis.jdAnalysis.hardRequirements} /><AnalysisList title="隐性要求" items={latestAnalysis.jdAnalysis.implicitRequirements} /><AnalysisList title="关键词" items={latestAnalysis.jdAnalysis.keywords} /><AnalysisList title="理想候选人" items={latestAnalysis.jdAnalysis.idealCandidate} /><AnalysisList title="核心能力" items={latestAnalysis.jdAnalysis.coreCapabilities} /></div><p className="settings-help">字段来自当前 JD 与已确认画像；资料不足时会降低置信度，不会把推测当成事实。</p>{latestAnalysis.jdAnalysis.evidence.length > 0 && <div className="feedback"><h3>字段依据</h3><ul className="plain-list">{latestAnalysis.jdAnalysis.evidence.map((item, index) => <li key={`${item.field}-${index}`}><strong>{item.field}</strong> · {{ jd: "JD 原文", profile: "已确认画像", user: "用户补充" }[item.source]}：{item.detail}</li>)}</ul></div>}</div>}
        <div className="card"><div className="card-head"><h2>JD 版本记录</h2><span>{selected.sourceVersions.length} 个版本</span></div><p className="settings-help">同一来源链接再次导入且内容变化时，会先由用户确认，再保留新旧版本。当前页面显示最新 JD；重新分析会识别 JD 更新。</p>{selected.sourceVersions.length > 1 && <div className="version-diff"><strong>{summarizeJobVersionDiff(jdDiffs)}</strong>{jdDiffs.length > 0 && <div className="diff-list">{jdDiffs.map((diff) => <details key={diff.field} open={diff.field !== "description"}><summary>{diff.label}</summary><div className="diff-values"><div><span>上一版本</span><p>{diff.before || "未记录"}</p></div><div><span>当前版本</span><p>{diff.after || "未记录"}</p></div></div></details>)}</div>}</div>}<ul className="activity-list">{selected.sourceVersions.slice(0, 5).map((item, index) => <li key={item.id}><span>{formatDate(item.capturedAt)}</span><div><strong>{index === 0 ? "当前版本" : `历史版本 V${selected.sourceVersions.length - index}`}</strong> · {item.title}{item.company ? ` · ${item.company}` : ""}</div></li>)}</ul></div>
        <div className="grid two-columns">
          <div className="card"><div className="card-head"><h2>匹配结论</h2><span>{selected.score === undefined ? "尚未分析" : `${selected.score} / 95`}</span></div>{selected.score === undefined ? <div className="empty">执行初筛后，会显示可解释的优势、缺口和红线。</div> : <><div className="score"><strong>{selected.score}</strong><span>{summaryForScore(selected.score)}</span></div>{latestAnalysis && <p className="settings-help">最近一次：{analysisReasonLabel(latestAnalysis.reason)} · {analysisExecutionLabel(latestAnalysis)} · {formatDate(latestAnalysis.createdAt)} · 已保留 {selected.analysisHistory.length} 个分析版本{latestAnalysis.fallbackReason ? ` · 回退原因：${latestAnalysis.fallbackReason}` : ""}</p>}{latestAnalysis?.dimensions && <div className="metric-list">{Object.entries(latestAnalysis.dimensions).map(([key, value]) => <div key={key}><span>{{ skills: "技能", experience: "经历", behavior: "行为", preferences: "偏好", redLines: "红线" }[key]}</span><strong>{value}</strong><i style={{ width: `${value}%` }} /></div>)}</div>}<h3>匹配证据</h3><ul className="plain-list">{(latestAnalysis?.evidence ?? heuristic.evidence).map((item) => <li key={item}>{item}</li>)}</ul><h3>主要缺口</h3><ul className="plain-list">{selected.gaps.length ? selected.gaps.map((item) => <li key={item}>{item}</li>) : <li>当前没有明显资料缺口</li>}</ul><h3>红线提示</h3><ul className="plain-list">{selected.redFlags.length ? selected.redFlags.map((item) => <li key={item}>{item}</li>) : <li>暂未发现明确红线，仍建议确认工作制和驻场安排</li>}</ul><div className="feedback"><h3>纠正匹配结论</h3><p>例如补充已有经验、澄清工作方式，或说明评分不准确。保存后会记录说明并生成新的分析版本。</p><textarea value={correction} onChange={(event) => setCorrection(event.target.value)} placeholder="仅填写你确认无误的事实或纠正说明" /><div className="form-actions"><button type="button" className="secondary" disabled={!correction.trim()} onClick={saveCorrectionAndReanalyze}>保存纠正并重新评分</button></div>{selected.matchCorrections.length > 0 && <ul className="activity-list">{selected.matchCorrections.slice(0, 3).map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span>{item.note}</li>)}</ul>}</div></>}</div>
          <div className="card"><div className="card-head"><h2>面试前检查</h2><span>当前职位专属</span></div><ul className="preflight-list">{preflight.map((item) => <li key={item.label}><span className={`check ${item.state}`}>{item.state === "pass" ? "✓" : item.state === "blocked" ? "!" : "?"}</span><div><strong>{item.label}</strong><p>{item.detail}</p></div></li>)}</ul></div>
          <div className="card"><div className="card-head"><h2>投递与备注</h2><span>只记录用户确认事实</span></div><div className="field"><label htmlFor="application">投递状态</label><select id="application" disabled={isOffline} value={selected.applicationStatus} onChange={(event) => { const value = event.target.value as JobWorkspace["applicationStatus"]; const applied = value !== "not_applied"; updateWithLog({ applicationStatus: value, appliedAt: applied ? selected.appliedAt ?? new Date().toISOString() : undefined, lifecycle: value === "interviewing" || value === "interview_scheduled" ? "interviewing" : applied ? "applied" : selected.lifecycle }, "application", `用户更新投递状态：${value}`); }}><option value="not_applied">尚未投递</option><option value="applied">已投递（用户确认）</option><option value="contacting">沟通中</option><option value="interview_scheduled">已约面</option><option value="interviewing">面试中</option><option value="offer">获得 Offer</option><option value="offer_declined">已拒绝 Offer</option><option value="rejected">已拒绝</option><option value="no_response">长期无回应</option><option value="withdrawn">已撤回</option></select></div><div className="field"><label htmlFor="follow-up">下次跟进</label><input id="follow-up" type="datetime-local" value={followUpAt} onChange={(event) => setFollowUpAt(event.target.value)} disabled={selected.applicationStatus === "not_applied" || isOffline} /><small>仅生成本地待办，不会自动联系 HR 或发送通知。</small></div><div className="form-actions"><button type="button" className="secondary" onClick={saveFollowUp}>保存跟进时间</button></div><div className="field"><label htmlFor="lifecycle">处理状态</label><select id="lifecycle" value={selected.lifecycle} onChange={(event) => updateWithLog({ lifecycle: event.target.value as JobWorkspace["lifecycle"] }, "lifecycle", `更新处理状态：${lifecycleLabel(event.target.value as JobWorkspace["lifecycle"])}`)}><option value="unprocessed">未处理</option><option value="analyzed">已分析</option><option value="verified">已验证</option><option value="applied">已投递</option><option value="interviewing">面试中</option><option value="not_interested">不感兴趣</option></select></div><div className="field"><label htmlFor="notes">个人备注</label><textarea id="notes" value={selected.notes} onChange={(event) => onUpdate(selected.id, { notes: event.target.value })} placeholder="记录要确认的问题、与 HR 的沟通要点或决定原因" /></div><div className="card-head activity-head"><h3>最近操作</h3><span>{selected.activityLog.length} 条</span></div><ul className="activity-list">{selected.activityLog.slice(0, 5).map((activity) => <li key={activity.id}><span>{formatDate(activity.createdAt)}</span>{activity.summary}</li>)}</ul></div>
          <div className="card"><div className="card-head"><h2>投递结果记录</h2><span>{selected.applicationEvents.length} 条</span></div><p className="settings-help">把 HR 回复、面试轮次和结果记在当前职位下，便于后续生成跟进草稿与统计。</p><div className="form-grid compact-form"><div className="field"><label>轮次</label><select value={eventRound} onChange={(event) => setEventRound(event.target.value as ApplicationEvent["round"])}><option value="HR">HR</option><option value="business">业务</option><option value="professional">专业</option><option value="final">终面</option><option value="other">其他</option></select></div><div className="field"><label>结果</label><select value={eventOutcome} onChange={(event) => setEventOutcome(event.target.value as ApplicationEvent["outcome"])}><option value="contacted">已联系</option><option value="interview">进入面试</option><option value="offer">Offer</option><option value="rejected">拒绝</option><option value="no_response">无回应</option><option value="withdrawn">撤回</option><option value="other">其他</option></select></div><div className="field"><label>拒绝原因</label><input value={eventRejectionReason} onChange={(event) => setEventRejectionReason(event.target.value)} /></div><div className="field"><label>Offer 薪资</label><input value={eventOfferSalary} onChange={(event) => setEventOfferSalary(event.target.value)} /></div><div className="field full"><label>事实记录</label><textarea value={eventNote} onChange={(event) => setEventNote(event.target.value)} placeholder="只记录对方明确说过的内容" /></div><div className="field full"><label>下一步</label><input value={eventNextAction} onChange={(event) => setEventNextAction(event.target.value)} placeholder="例如：周五前补充作品集" /></div><div className="field full"><label><input type="checkbox" checked={eventIsSimulation} onChange={(event) => setEventIsSimulation(event.target.checked)} /> 这是模拟/测试记录</label><small>模拟记录不会改变真实投递状态，也不会进入投递、面试或 Offer 转化统计。</small></div></div><div className="form-actions"><button type="button" className="secondary" onClick={saveApplicationEvent}>保存结果记录</button></div>{selected.applicationEvents.length > 0 && <ul className="activity-list">{selected.applicationEvents.slice(0, 6).map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{item.isSimulation ? "模拟 · " : ""}{item.round ?? "其他"} · {item.outcome}</strong>{item.offerSalary ? ` · ${item.offerSalary}` : ""}<br />{item.note || item.rejectionReason || item.nextAction || "已记录"}</div></li>)}</ul>}</div>
          <div className="card"><div className="card-head"><h2>HR 消息分析</h2><span>{selected.hrMessages.length} 条</span></div><p className="settings-help">把收到的 HR 原话粘贴进来，系统只做分类、缺口提示和可编辑草稿，不会自动发送。</p><div className="field"><label htmlFor="hr-message">HR 原消息</label><textarea id="hr-message" value={hrMessage} onChange={(event) => setHrMessage(event.target.value)} placeholder="粘贴 HR 的完整消息，便于保留上下文" /></div><div className="form-actions"><button type="button" className="secondary" disabled={!hrMessage.trim()} onClick={saveHRMessage}>分析并保存</button></div>{selected.hrMessages.slice(0, 3).map((item) => <article className="callout" key={item.id}><strong>{item.category}</strong><p>{item.message}</p>{item.missingDetails.length > 0 && <p>待确认：{item.missingDetails.join("、")}</p>}<ol>{item.drafts.map((draft) => <li key={draft}>{draft}</li>)}</ol></article>)}</div>
        </div>
      </section>
    </section>
  </>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function AnalysisList({ title, items }: { title: string; items: string[] }) {
  return <section><h3>{title}</h3>{items.length ? <ul className="plain-list">{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="settings-help">暂未提取到明确内容</p>}</section>;
}

function MaterialCard({ title, material, history, onSaveEdited }: { title: string; material?: MaterialPackage; history: MaterialPackage[]; onSaveEdited: (material: MaterialPackage, sections: MaterialPackage["sections"]) => void }) {
  const ordered = [...history].sort((left, right) => right.version - left.version || right.createdAt.localeCompare(left.createdAt));
  const [selectedId, setSelectedId] = useState(material?.id ?? "");
  const active = ordered.find((item) => item.id === selectedId) ?? material;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<MaterialPackage["sections"]>(active?.sections ?? []);

  useEffect(() => { if (material && !ordered.some((item) => item.id === selectedId)) setSelectedId(material.id); }, [material, ordered, selectedId]);
  useEffect(() => { if (!editing) setDraft(active?.sections ?? []); }, [active, editing]);
  function choose(id: string) { setSelectedId(id); setEditing(false); }
  function editPoint(sectionIndex: number, value: string) {
    setDraft((current) => current.map((section, index) => index === sectionIndex ? { ...section, points: value.split("\n").map((point) => point.trim()).filter(Boolean) } : section));
  }

  return <div className="card"><div className="card-head"><h2>{title}</h2><span>{active ? `V${active.version} · ${formatDate(active.createdAt)}` : "尚未生成"}</span></div>{active ? <><div className="callout">内容仅供人工复制、修改和确认；保存修改会创建当前职位下的新版本，不覆盖原简历或历史版本。</div>{!isSafeMaterialForExport(active) && <div className="callout">此历史 CV 缺少已确认事实校验标记，只可查看和编辑；请基于当前已确认资料重新生成后再导出。</div>}{ordered.length > 1 && <div className="field"><label>查看历史版本</label><select value={active.id} onChange={(event) => choose(event.target.value)}>{ordered.map((item) => <option key={item.id} value={item.id}>V{item.version} · {formatDate(item.createdAt)}{item.basis === "user_edited" ? " · 用户编辑" : ""}</option>)}</select></div>}{editing ? draft.map((section, index) => <div className="field" key={section.heading}><label>{section.heading}</label><textarea value={section.points.join("\n")} onChange={(event) => editPoint(index, event.target.value)} /><small>一行一条内容；仅保留你确认无误的事实。</small></div>) : active.sections.map((section) => <div key={section.heading}><h3>{section.heading}</h3><ul className="plain-list">{section.points.map((point) => <li key={point}>{point}</li>)}</ul></div>)}{active.optimizationNotes?.length ? <div><h3>Before / After 优化说明</h3><ul className="plain-list">{active.optimizationNotes.map((item, index) => <li key={`${item.after}-${index}`}><strong>Before：</strong>{item.before}<br /><strong>After：</strong>{item.after}<br /><small>{item.reason}；证据：{item.evidence}</small></li>)}</ul></div> : null}<div className="form-actions">{editing ? <><button className="primary" type="button" onClick={() => { onSaveEdited(active, draft); setEditing(false); }}>保存为新版本</button><button className="secondary" type="button" onClick={() => setEditing(false)}>取消</button></> : <button className="secondary" type="button" onClick={() => setEditing(true)}>{active.id === material?.id ? "编辑当前版本" : "基于此历史版本恢复并编辑"}</button>}<button className="secondary" type="button" disabled={!isSafeMaterialForExport(active)} onClick={() => downloadMaterialMarkdown(active)}>导出 Markdown</button><button className="secondary" type="button" disabled={!isSafeMaterialForExport(active)} onClick={() => void downloadMaterialWord(active)}>导出 Word</button></div><ul className="plain-list">{active.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></> : <div className="empty">在确认需要后手动生成。</div>}</div>;
}

function JobFieldEvidenceCard({ version }: { version?: JobWorkspace["sourceVersions"][number] }) {
  if (!version?.fieldEvidence?.length) return null;
  return <div className="card"><div className="card-head"><h2>JD 字段依据</h2><span>{version.fieldEvidence.length} 项</span></div><p className="settings-help">每个字段保留来源、置信度和原文摘录，便于确认导入是否准确。</p><div className="evidence-grid">{version.fieldEvidence.map((item) => <article className="callout" key={item.field}><strong>{item.field}</strong><p>来源：{item.source === "user" ? "用户填写" : item.source === "parsed" ? "文件解析" : "门户详情"} · 置信度：{item.confidence}</p><p>{item.value || "未提取"}</p><small>{item.excerpt || "未保留原文摘录"}</small></article>)}</div></div>;
}

function ApplicationOutcomeDetails({ outcome, decision, details, onDecisionChange, onDetailsChange }: { outcome: ApplicationEvent["outcome"]; decision: ApplicationEvent["offerDecision"]; details: string; onDecisionChange: (value: ApplicationEvent["offerDecision"]) => void; onDetailsChange: (value: string) => void }) {
  if (outcome !== "offer") return null;
  return <div className="card"><div className="card-head"><h2>Offer 决策详情</h2><span>保存前由用户确认</span></div><div className="form-grid compact-form"><div className="field"><label htmlFor="offer-decision">决策</label><select id="offer-decision" value={decision} onChange={(event) => onDecisionChange(event.target.value as ApplicationEvent["offerDecision"])}><option value="pending">待决定</option><option value="accepted">接受</option><option value="declined">拒绝</option></select></div><div className="field full"><label htmlFor="offer-details">Offer 详情</label><textarea id="offer-details" value={details} onChange={(event) => onDetailsChange(event.target.value)} placeholder="记录工作地点、汇报对象、试用期、福利或需要进一步确认的条件" /></div></div><p className="settings-help">该信息只写入当前职位的投递结果，不会自动接受、拒绝或联系招聘方。</p></div>;
}
