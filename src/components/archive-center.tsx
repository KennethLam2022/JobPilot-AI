"use client";

import { ReactNode, useState } from "react";
import { ApplicationEvent, applicationStatusLabel, formatDate, InterviewPackage, JobArchiveKind, JobWorkspace, MaterialPackage, MockInterviewSession } from "@/lib/domain";

type Props = {
    jobs: JobWorkspace[];
    selected: JobWorkspace | null;
    materials: MaterialPackage[];
    packages: InterviewPackage[];
    sessions: MockInterviewSession[];
    onSelect: (id: string) => void;
    onRestore: (job: JobWorkspace) => void;
};

const outcomeLabels: Record<ApplicationEvent["outcome"], string> = {
    submitted: "已投递",
    contacted: "已联系",
    written_test: "笔试",
    interview: "进入面试",
    offer: "Offer",
    rejected: "拒绝",
    no_response: "无回应",
    withdrawn: "撤回",
    other: "其他",
};

const archiveKindLabels: Record<JobArchiveKind, string> = {
    candidate: "候选归档",
    process_completed: "流程归档",
};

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

export function ArchiveCenter({ jobs, selected, materials, packages, sessions, onSelect, onRestore }: Props) {
    const [filter, setFilter] = useState<"all" | JobArchiveKind>("all");

    if (!jobs.length) {
        return <><header className="topbar"><div><div className="eyebrow">职位归档</div><h1>还没有归档职位。</h1><p>不合适的机会或已完成流程的职位，可从候选库或面试中心归档；所有历史资料都会保留。</p></div></header><div className="card empty">归档后可以在这里查阅完整职位记录，并随时恢复到候选库或面试中心。</div></>;
    }

    const filteredJobs = jobs.filter((item) => filter === "all" || item.archiveKind === filter);
    const job = filteredJobs.find((item) => item.id === selected?.id) ?? filteredJobs[0] ?? null;

    if (!job) {
        return <><header className="topbar"><div><div className="eyebrow">只读历史工作区</div><h1>当前分类没有归档职位。</h1><p>切换到其他归档分类即可查看已保存的职位资料。</p></div><div className="status"><span className="dot" />{jobs.length} 份归档</div></header><div className="filter-row archive-filter-row"><button className={filter === "all" ? "filter active" : "filter"} type="button" onClick={() => setFilter("all")}>全部</button><button className={filter === "candidate" ? "filter active" : "filter"} type="button" onClick={() => setFilter("candidate")}>候选归档</button><button className={filter === "process_completed" ? "filter active" : "filter"} type="button" onClick={() => setFilter("process_completed")}>流程归档</button></div><div className="card empty">当前分类没有记录。</div></>;
    }
    const latestAnalysis = job.analysisHistory[0];
    const jobMaterials = materials.filter((item) => item.jobId === job.id).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const jobPackages = packages.filter((item) => item.jobId === job.id).sort((left, right) => right.version - left.version);
    const jobSessions = sessions.filter((item) => item.jobId === job.id).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const sourceUrl = externalJobUrl(job.sourceUrl);

    return <>
        <header className="topbar"><div><div className="eyebrow">只读历史工作区</div><h1>归档不等于删除。</h1><p>候选归档用于未投递但不再考虑的机会；流程归档用于已进入投递流程、现已完成或不再跟进的机会。</p></div><div className="status"><span className="dot" />{jobs.length} 份归档</div></header>
        <section className="workspace-layout">
            <aside className="job-list card"><div className="card-head"><h2>归档职位</h2><span>{filteredJobs.length} / {jobs.length} 项</span></div><div className="filter-row archive-filter-row"><button className={filter === "all" ? "filter active" : "filter"} type="button" onClick={() => setFilter("all")}>全部</button><button className={filter === "candidate" ? "filter active" : "filter"} type="button" onClick={() => setFilter("candidate")}>候选归档</button><button className={filter === "process_completed" ? "filter active" : "filter"} type="button" onClick={() => setFilter("process_completed")}>流程归档</button></div>{filteredJobs.map((item) => <button key={item.id} className={`job-row ${item.id === job.id ? "selected" : ""}`} onClick={() => onSelect(item.id)}><strong>{item.title}</strong><span>{item.company || "未填写公司"}</span><div className="job-stage-row"><span className="job-stage">{archiveKindLabels[item.archiveKind ?? (item.applicationStatus === "not_applied" ? "candidate" : "process_completed")]}</span><small>归档于 {formatDate(item.archivedAt)}</small></div></button>)}</aside>
            <section className="grid workspace-content">
                <div className="card job-overview-header"><div className="card-head"><div><h2>{job.title}</h2><span>{job.company || "未填写公司"} · 归档于 {formatDate(job.archivedAt)}</span></div><button className="secondary" type="button" onClick={() => onRestore(job)}>恢复到{job.applicationStatus === "not_applied" ? "候选库" : "面试中心"}</button></div><div className="detail-grid"><Detail label="归档类别" value={archiveKindLabels[job.archiveKind ?? (job.applicationStatus === "not_applied" ? "candidate" : "process_completed")]} /><Detail label="归档原因" value={job.archiveReason || "用户手动归档"} /><Detail label="求职阶段" value={applicationStatusLabel(job.applicationStatus)} /><Detail label="匹配分数" value={job.score === undefined ? "待分析" : `${job.score} / 100`} /></div></div>
                <ArchiveSection title="职位详情与原始 JD" count="完整保留" open><div className="detail-grid"><Detail label="来源" value={job.source || "手工导入"} /><Detail label="地点" value={job.location || "待确认"} /><Detail label="薪资" value={job.salary || "待确认"} /><Detail label="工作方式" value={job.workMode || "待确认"} /></div>{sourceUrl && <p><a className="source-link" href={sourceUrl} target="_blank" rel="noreferrer">打开原始职位链接</a></p>}<pre className="raw-jd">{job.description || "未保存 JD 正文。"}</pre></ArchiveSection>
                <ArchiveSection title="职位分析与证据" count={`${job.analysisHistory.length} 个版本`}><div className="detail-grid"><Detail label="分析路径" value={latestAnalysis?.executionPath === "model" ? "模型分析" : latestAnalysis ? "本地规则" : "未分析"} /><Detail label="资料缺口" value={`${job.gaps.length} 项`} /><Detail label="红线提示" value={`${job.redFlags.length} 项`} /><Detail label="最近分析" value={formatDate(latestAnalysis?.createdAt)} /></div>{latestAnalysis?.jdAnalysis ? <div className="grid two-columns">{(Object.keys(analysisFieldLabels) as Array<keyof typeof analysisFieldLabels>).map((field) => <section key={field}><h3>{analysisFieldLabels[field]}</h3><ul className="plain-list">{latestAnalysis.jdAnalysis![field].length ? latestAnalysis.jdAnalysis![field].map((item) => <li key={item}>{item}</li>) : <li>暂无明确内容。</li>}</ul></section>)}</div> : <div className="empty">未保存结构化职位分析。</div>}{latestAnalysis?.evidence.length ? <section className="archive-subsection"><h3>匹配证据</h3><ul className="plain-list">{latestAnalysis.evidence.map((item) => <li key={item}>{item}</li>)}</ul></section> : null}</ArchiveSection>
                <ArchiveSection title="投递、HR 与面试反馈" count={`${job.applicationEvents.length + job.hrMessages.length + job.interviewFeedback.length} 条`}><RecordList title="投递结果" empty="未记录投递结果。">{job.applicationEvents.map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{item.isSimulation ? "模拟 · " : ""}{item.round ?? "其他"} · {outcomeLabels[item.outcome]}</strong>{item.offerSalary ? ` · ${item.offerSalary}` : ""}<br />{item.note || item.rejectionReason || item.nextAction || "已记录"}</div></li>)}</RecordList><RecordList title="HR 消息" empty="未保存 HR 消息。">{job.hrMessages.map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{item.category}</strong><br />{item.message}</div></li>)}</RecordList><RecordList title="面试反馈" empty="未保存面试反馈。">{job.interviewFeedback.map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div><strong>{item.round} · {item.outcome}</strong><br />{item.note}{item.nextAction ? `；下一步：${item.nextAction}` : ""}</div></li>)}</RecordList></ArchiveSection>
                <ArchiveSection title="定向材料" count={`${jobMaterials.length} 份`}>{jobMaterials.length ? <div className="grid two-columns">{jobMaterials.map((material) => <article className="archive-material" key={material.id}><h3>{material.title} · V{material.version}</h3><small>{formatDate(material.createdAt)} · {material.basis === "user_edited" ? "用户编辑" : "系统生成"}</small>{material.sections.map((section) => <div key={section.heading}><strong>{section.heading}</strong><ul className="plain-list">{section.points.map((point) => <li key={point}>{point}</li>)}</ul></div>)}</article>)}</div> : <div className="empty">未生成定向材料。</div>}</ArchiveSection>
                <ArchiveSection title="面试准备与模拟记录" count={`${jobPackages.length} 份准备包 / ${jobSessions.length} 次练习`}>{jobPackages.length ? jobPackages.map((item) => <details className="archive-item" key={item.id}><summary>V{item.version} · {formatDate(item.updatedAt)} · {item.questions.length} 题</summary><div className="question-list">{item.questions.map((question) => <article className="question" key={question.id}><h3>{question.question}</h3><p><strong>回答框架：</strong>{question.framework}</p><p><strong>可用证据：</strong>{question.evidenceHint}</p>{question.suggestedAnswer && <p><strong>建议回答：</strong>{question.suggestedAnswer}</p>}</article>)}</div></details>) : <div className="empty">未生成面试准备包。</div>}{jobSessions.length ? <RecordList title="模拟回答" empty="">{jobSessions.flatMap((session) => session.answers.map((answer) => <li key={`${session.id}-${answer.questionId}`}><span>{formatDate(session.updatedAt)}</span><div><strong>{answer.question}</strong><br />{answer.answer || "未填写回答"}</div></li>))}</RecordList> : null}</ArchiveSection>
                <ArchiveSection title="操作记录" count={`${job.activityLog.length} 条`}>{job.activityLog.length ? <ul className="activity-list">{job.activityLog.map((item) => <li key={item.id}><span>{formatDate(item.createdAt)}</span><div>{item.summary}</div></li>)}</ul> : <div className="empty">未保存操作记录。</div>}</ArchiveSection>
            </section>
        </section>
    </>;
}

function Detail({ label, value }: { label: string; value: string }) {
    return <div><span>{label}</span><strong>{value}</strong></div>;
}

function ArchiveSection({ title, count, open = false, children }: { title: string; count: string; open?: boolean; children: ReactNode }) {
    return <details className="card archive-section" open={open}><summary><span>{title}</span><small>{count}</small></summary><div className="archive-section-body">{children}</div></details>;
}

function RecordList({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
    return <section className="archive-subsection"><h3>{title}</h3>{children.length ? <ul className="activity-list">{children}</ul> : empty ? <p className="settings-help">{empty}</p> : null}</section>;
}
