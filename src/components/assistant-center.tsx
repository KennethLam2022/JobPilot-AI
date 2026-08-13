"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { answerAssistant, AssistantReply } from "@/lib/assistant";
import { isSessionModelConfigured, SessionModelConfig } from "@/lib/ai-session";
import { CandidateFactField, CandidateProfile, JobWorkspace } from "@/lib/domain";
import { AssistantConversationMessage, clearAssistantConversation, loadAssistantConversation, saveAssistantConversation } from "@/lib/storage";
import { confirmedProfileText } from "@/lib/profile-context";

type Props = {
  profile: CandidateProfile;
  jobs: JobWorkspace[];
  selected: JobWorkspace | null;
  onSelectJob: (id: string) => void;
  onApplyProfileUpdate: (field: CandidateFactField, value: string) => void;
  modelConfig: SessionModelConfig;
  onOpenModelSettings: () => void;
};

const prompts = ["如何导入 JD？", "这个职位下一步该做什么？", "如何准备业务面？"];

function ThinkingIndicator({ selected }: { selected: JobWorkspace | null }) {
  return <div className="assistant-thinking" aria-label="小助理正在思考">
    <div><span className="thinking-label">小助理正在思考</span><span className="thinking-dots" aria-hidden="true"><i /><i /><i /></span></div>
    <small>{selected ? "正在结合当前职位与已确认资料整理建议" : "正在整理你的问题与已确认资料"}</small>
  </div>;
}

export function AssistantCenter({ profile, jobs, selected, onSelectJob, onApplyProfileUpdate, modelConfig, onOpenModelSettings }: Props) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<AssistantConversationMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const modelReady = isSessionModelConfigured(modelConfig);

  useEffect(() => {
    void loadAssistantConversation().then((saved) => {
      setMessages(saved);
      setLoaded(true);
    });
    return () => {
      if (typingTimerRef.current !== null) window.clearInterval(typingTimerRef.current);
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  function persist(next: AssistantConversationMessage[]) {
    void saveAssistantConversation(next).catch(() => undefined);
  }

  function appendMessage(message: AssistantConversationMessage) {
    setMessages((current) => {
      const next = [...current, message].slice(-100);
      persist(next);
      return next;
    });
  }

  function typeAssistantReply(message: AssistantConversationMessage) {
    const fullContent = message.content;
    const pending = { ...message, content: "" };
    setMessages((current) => [...current, pending].slice(-100));
    let cursor = 0;
    typingTimerRef.current = window.setInterval(() => {
      cursor += 1;
      const content = fullContent.slice(0, cursor);
      const complete = cursor >= fullContent.length;
      setMessages((current) => {
        const next = current.map((item) => item.id === message.id ? { ...item, content } : item);
        if (complete) persist(next);
        return next;
      });
      if (complete) {
        if (typingTimerRef.current !== null) window.clearInterval(typingTimerRef.current);
        typingTimerRef.current = null;
        setLoading(false);
      }
    }, 14);
  }

  async function ask(nextQuestion = question) {
    const content = nextQuestion.trim();
    if (!content || loading) return;

    setQuestion("");
    const userMessage: AssistantConversationMessage = {
      id: `user_${Date.now()}`,
      role: "user",
      content,
      createdAt: new Date().toISOString(),
    };
    const history = [...messages, userMessage].slice(-8).map(({ role, content: message }) => ({ role, content: message }));
    appendMessage(userMessage);
    setLoading(true);

    const localReply = answerAssistant(content, profile, selected);
    let nextReply: AssistantReply = localReply;
    if (modelReady) {
      try {
        const response = await fetch("/api/ai/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            apiKey: modelConfig.apiKey,
            baseUrl: modelConfig.baseUrl,
            model: modelConfig.model,
            provider: modelConfig.provider,
            question: content,
            history,
            profile: {
              city: profile.city,
              targetRoles: profile.targetRoles,
              salary: profile.salary,
              education: profile.education,
              experience: profile.experience,
              strengths: profile.strengths,
              constraints: profile.constraints,
              confirmedContext: confirmedProfileText(profile).slice(0, 12000),
            },
            job: selected ? {
              title: selected.title,
              company: selected.company,
              location: selected.location,
              salary: selected.salary,
              description: selected.description,
              score: selected.score,
              gaps: selected.gaps,
              redFlags: selected.redFlags,
            } : null,
          }),
        });
        const result = await response.json() as AssistantReply & { error?: string };
        if (!response.ok || result.error) throw new Error(result.error);
        nextReply = { ...result, profileUpdate: localReply.profileUpdate };
      } catch {
        nextReply = { ...localReply, title: "模型暂时不可用，已切换至本地规则版" };
      }
    }

    typeAssistantReply({
      id: `assistant_${Date.now()}`,
      role: "assistant",
      content: nextReply.answer,
      createdAt: new Date().toISOString(),
      title: nextReply.title,
      suggestions: nextReply.suggestions,
      profileUpdate: nextReply.profileUpdate,
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    void ask();
  }

  function clearConversation() {
    if (loading || !window.confirm("清除当前小助理的全部对话记录吗？此操作无法恢复。")) return;
    setMessages([]);
    void clearAssistantConversation().catch(() => undefined);
  }

  const hasPendingAssistant = messages.some((message) => message.role === "assistant" && !message.content);

  return <>
    <header className="topbar">
      <div>
        <div className="eyebrow">受限范围的小助理</div>
        <h1>帮你推进流程，<br />不替你做决定。</h1>
        <p>围绕产品使用、当前职位准备和已确认资料补充提供建议；对话仅保存在当前浏览器。</p>
      </div>
      <div className="status"><span className="dot" />{modelReady ? "会话模型已启用" : "本地规则版"}</div>
    </header>

    <section className="assistant-chat card">
      <div className="assistant-chat-head">
        <div><h2>向小助理提问</h2><span>选择职位后，对话会结合其 JD 与已确认资料。</span></div>
        <button className="text-button" type="button" onClick={clearConversation} disabled={!messages.length || loading}>清除对话</button>
      </div>
      <div className="assistant-context">
        <label htmlFor="assistant-job">当前职位</label>
        <select id="assistant-job" value={selected?.id ?? ""} onChange={(event) => onSelectJob(event.target.value)}>
          <option value="">不绑定职位</option>
          {jobs.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.company || "未填写公司"}</option>)}
        </select>
        <span>最近四轮会话会作为上下文；资料写入仍需你确认。</span>
      </div>
      <div className="assistant-messages" ref={scrollRef} aria-live="polite">
        {loaded && !messages.length && <div className="assistant-empty"><strong>从一个具体问题开始。</strong><span>例如：这个职位下一步该做什么？或补充一段已确认的真实经历。</span></div>}
        {messages.map((message) => <article className={`chat-bubble ${message.role}`} key={message.id}>
          {message.role === "assistant" && message.title && <strong>{message.title}</strong>}
          {message.content ? <p>{message.content}</p> : message.role === "assistant" && loading ? <ThinkingIndicator selected={selected} /> : null}
          {message.role === "assistant" && message.suggestions && message.content && <ul>{message.suggestions.map((item) => <li key={item}>{item}</li>)}</ul>}
          {message.role === "assistant" && message.profileUpdate && message.content && <div className="chat-profile-update">
            <span>待确认资料：{message.profileUpdate.value}</span>
            <button className="secondary" type="button" onClick={() => onApplyProfileUpdate(message.profileUpdate!.field, message.profileUpdate!.value)}>确认写入“{message.profileUpdate.label}”</button>
          </div>}
        </article>)}
        {loading && !hasPendingAssistant && <article className="chat-bubble assistant thinking"><ThinkingIndicator selected={selected} /></article>}
      </div>
      <div className="assistant-quick-prompts">{prompts.map((prompt) => <button key={prompt} className="filter" type="button" disabled={loading} onClick={() => void ask(prompt)}>{prompt}</button>)}</div>
      <div className="assistant-composer">
        <textarea id="assistant-question" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={handleKeyDown} placeholder="输入问题或已确认的资料补充…" aria-label="向小助理发送消息" />
        <div><span>Enter 发送 · Ctrl + Enter 换行</span><button className="primary" type="button" disabled={loading || !question.trim()} onClick={() => void ask()}>{loading ? "回复中…" : "发送"}</button></div>
      </div>
      {!modelReady && <div className="assistant-model-inline"><span>当前使用本地规则版；配置模型后可获得更贴合当前职位的建议。</span><button className="text-button" type="button" onClick={onOpenModelSettings}>前往配置</button></div>}
    </section>

    <details className="assistant-boundary">
      <summary>查看小助理的工作边界</summary>
      <ul className="plain-list"><li>不会读取或要求提供平台密码、Cookie、验证码或平台 Token。</li><li>不会代替用户投递、发送消息或执行外部平台操作。</li><li>资料写入前始终保留人工确认；只应写入真实、可核对的个人事实。</li></ul>
    </details>
  </>;
}
