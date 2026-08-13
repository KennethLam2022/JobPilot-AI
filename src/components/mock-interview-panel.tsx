"use client";

import { useEffect, useState } from "react";
import { createTaskRun, InterviewPackage, InterviewQuestion, JobWorkspace, MockInterviewSession, transitionTaskRun } from "@/lib/domain";
import { downloadInterviewWord } from "@/lib/interview-word";
import { evaluateMockAnswer } from "@/lib/mock-interview";
import { loadTaskRuns, saveTaskRuns, setPendingMockInterviewConfig } from "@/lib/storage";
import { isSessionModelConfigured, SessionModelConfig } from "@/lib/ai-session";
import { loadPersistedModelConfig } from "@/lib/storage";

type MockPrompt = { id: string; category: InterviewQuestion["category"]; question: string; source: "prepared" | "followup"; kind?: InterviewQuestion["kind"]; followUpOf?: string };
type Props = {
  job: JobWorkspace;
  packageItem: InterviewPackage;
  session?: MockInterviewSession;
  onSave: (jobId: string, packageVersion: number, prompt: MockPrompt, answer: string) => void;
};

function firstPreparedPrompt(packageItem: InterviewPackage, session?: MockInterviewSession, additionalAnsweredId?: string): MockPrompt | null {
  const answered = new Set(session?.answers.filter((item) => item.source !== "followup").map((item) => item.questionId) ?? []);
  if (additionalAnsweredId) answered.add(additionalAnsweredId);
  const questions = session?.practiceGoal === "on_the_spot" ? [...packageItem.questions].sort((left, right) => Number(right.kind === "surprise") - Number(left.kind === "surprise")) : session?.practiceGoal === "high_frequency" ? [...packageItem.questions].sort((left, right) => Number(right.kind === "high_frequency") - Number(left.kind === "high_frequency")) : packageItem.questions;
  const question = questions.find((item) => !answered.has(item.id));
  return question ? { id: question.id, category: question.category, question: question.question, source: "prepared", kind: question.kind } : null;
}

export function MockInterviewPanel({ job, packageItem, session, onSave }: Props) {
  const [prompt, setPrompt] = useState<MockPrompt | null>(() => firstPreparedPrompt(packageItem, session));
  const [answer, setAnswer] = useState("");
  const [lastFeedback, setLastFeedback] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [scenario, setScenario] = useState<MockInterviewSession["scenario"]>(session?.scenario ?? "mixed");
  const [practiceGoal, setPracticeGoal] = useState<MockInterviewSession["practiceGoal"]>(session?.practiceGoal ?? "full_round");
  const [modelConfig, setModelConfig] = useState<SessionModelConfig | null>(null);
  const answeredCount = session?.answers.length ?? 0;
  useEffect(() => { void loadPersistedModelConfig().then(setModelConfig).catch(() => undefined); }, []);

  async function exportWord() {
    setExporting(true);
    try {
      await downloadInterviewWord(job, packageItem, session);
    } finally {
      setExporting(false);
    }
  }

  async function saveAnswer() {
    if (!prompt || !answer.trim()) return;
    const evaluation = evaluateMockAnswer(answer);
    setPendingMockInterviewConfig(job.id, packageItem.version, { scenario, practiceGoal });
    onSave(job.id, packageItem.version, prompt, answer.trim());
    setLastFeedback(evaluation.feedback);
    setAnswer("");
    if (prompt.source === "prepared" && modelConfig && isSessionModelConfigured(modelConfig)) {
      const task = createTaskRun("interview_followup", `面试追问：${job.title}`);
      const previous = await loadTaskRuns().catch(() => []);
      await saveTaskRuns([transitionTaskRun(task, "running"), ...previous]).catch(() => undefined);
      try {
        const response = await fetch("/api/ai/interview-followup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...modelConfig, question: prompt.question, answer: answer.trim(), category: prompt.category, jobTitle: job.title }) });
        const result = await response.json() as { question?: string; shouldFollowUp?: boolean };
        await saveTaskRuns([transitionTaskRun(task, response.ok ? "succeeded" : "failed", response.ok ? undefined : `HTTP ${response.status}`), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
        if (response.ok && result.shouldFollowUp && result.question) { setPrompt({ id: `followup_${prompt.id}_${Date.now()}`, category: prompt.category, question: result.question, source: "followup", followUpOf: prompt.id }); return; }
      } catch (error) {
        await saveTaskRuns([transitionTaskRun(task, "failed", error instanceof Error ? error.message : "追问请求失败"), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
      }
    }
    if (prompt.source === "prepared" && evaluation.followUp) { setPrompt({ id: `followup_${prompt.id}_${Date.now()}`, category: prompt.category, question: evaluation.followUp, source: "followup", followUpOf: prompt.id }); return; }
    setPrompt(firstPreparedPrompt(packageItem, session, prompt.source === "prepared" ? prompt.id : undefined));
  }

  return <div className="card mock-panel">
    <div className="card-head"><div><h2>模拟面试 · 动态追问</h2><span>不预展示回答范式；系统根据你的回答决定追问或进入下一题。</span></div><span>{answeredCount} 题已保存</span></div>
    <div className="form-grid compact-form"><div className="field"><label>面试场景</label><select value={scenario} onChange={(event) => setScenario(event.target.value as MockInterviewSession["scenario"])}><option value="mixed">综合轮次</option><option value="HR">HR</option><option value="business">业务</option><option value="professional">专业</option><option value="final">终面</option></select></div><div className="field"><label>练习目标</label><select value={practiceGoal} onChange={(event) => setPracticeGoal(event.target.value as MockInterviewSession["practiceGoal"])}><option value="full_round">完整演练</option><option value="high_frequency">高频准备</option><option value="on_the_spot">临场反应</option><option value="feedback_reinforcement">反馈强化</option></select></div></div>
    {prompt ? <>
      <div className="status"><span className="dot" />{prompt.source === "followup" ? "追问环节" : `${prompt.category} · ${prompt.kind === "surprise" ? "突发题" : "高频题"}`}</div>
      <div className="mock-question"><strong>{prompt.question}</strong><span>请按真实经历作答。建议完整表达，但系统不会把缺少的信息自动补成事实。</span></div>
      <div className="field"><label htmlFor="mock-answer">你的回答</label><textarea id="mock-answer" value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="输入真实回答。提交后再查看反馈与下一题。" /></div>
      <div className="form-actions"><button className="primary" type="button" disabled={!answer.trim()} onClick={saveAnswer}>{prompt.source === "followup" ? "保存追问回答" : "提交回答"}</button><button className="secondary" type="button" onClick={() => { setAnswer(""); setPrompt(firstPreparedPrompt(packageItem, session)); }}>跳过追问，进入下一题</button><button className="secondary" type="button" disabled={exporting} onClick={exportWord}>{exporting ? "正在生成 Word…" : "导出当前复盘 Word"}</button></div>
    </> : <div className="empty">本版本准备题已完成模拟。可导出复盘，或生成新的准备版本后继续练习。<div className="form-actions"><button className="secondary" type="button" disabled={exporting} onClick={exportWord}>{exporting ? "正在生成 Word…" : "导出当前复盘 Word"}</button></div></div>}
    {lastFeedback.length > 0 && <div className="feedback"><h3>本题反馈</h3><ul className="plain-list">{lastFeedback.map((item) => <li key={item}>{item}</li>)}</ul></div>}
  </div>;
}
