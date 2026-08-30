"use client";

import { useEffect, useRef, useState } from "react";
import { CandidateProfile, createTaskRun, OnboardingProfilePatch, ProfileSourceDocument, transitionTaskRun } from "@/lib/domain";
import { ProfileGapId, profileCompletionGapItems, resolveOnboardingTarget } from "@/lib/profile-context";
import { isSessionModelConfigured, SessionModelConfig } from "@/lib/ai-session";
import { loadPersistedModelConfig, loadTaskRuns, saveTaskRuns } from "@/lib/storage";
import { confirmedProfileContext } from "@/lib/profile-context";
import { applyOnboardingPatch, hasOnboardingPatch, onboardingPatchEntries } from "@/lib/onboarding-patch";

type Props = {
  profile: CandidateProfile;
  onChange: (profile: CandidateProfile) => void;
  onSave: (profile: CandidateProfile) => void;
  onImportFiles?: (files: File[], kind: ProfileSourceDocument["kind"]) => void | Promise<void>;
  onPasteProfile?: (text: string) => void;
  onReviewProfile: () => void;
  onOpenModelSettings: () => void;
  importResultMessage?: string;
};

function fallbackQuestion(gap: ProfileGapId) {
  const questions: Record<ProfileGapId, string> = {
    identity: "我们先从基础信息开始：你希望我如何称呼你？如果你已填写称呼，请补充目标城市。",
    review_import: "我已生成待确认的资料草稿。请先逐条核对，确认后我再继续补齐求职信息。",
    target_roles: "你希望优先搜索哪些岗位？可以给我 3–8 个具体岗位名称或关键词。",
    education: "请补充你希望用于求职的最高或最相关学历：学校、学历、专业和毕业时间（如方便）。",
    experience: "请补充一段最能代表你能力的工作或项目经历：背景、你的职责、关键行动和结果。",
    skills: "请概括你最希望在求职中重点展示的 3–5 项核心能力，并尽量附上对应的实践场景。",
    transition_motivation: "你为什么选择当前求职方向或转型方向？",
    departure_reason: "如何真实、简洁地说明你目前求职或离开上一份工作的原因？",
    salary: "你的薪资期望或可接受区间是什么？",
    availability: "你最快何时可以到岗？是否存在必须协调的时间安排？",
    constraints: "你希望的城市、工作制度、出差频率和明确不接受的红线分别是什么？",
    references: "如方便，请补充一位可联系的推荐人；若暂时不提供，也可以跳过。",
  };
  return questions[gap];
}

export function ColdStartGuide({ profile, onChange, onSave, onImportFiles, onPasteProfile, onReviewProfile, onOpenModelSettings, importResultMessage }: Props) {
  const gapItems = profileCompletionGapItems(profile);
  const allIncompleteGapItems = profileCompletionGapItems(profile, { includeSkipped: true });
  const deferredGapItems = allIncompleteGapItems.filter((item) => profile.onboarding.skippedTargets.includes(item.id));
  const gaps = allIncompleteGapItems.map((item) => item.label);
  const [selectedId, setSelectedId] = useState<ProfileGapId | "">(resolveOnboardingTarget(profile, profile.onboarding.currentTarget) ?? "");
  const [showDeferred, setShowDeferred] = useState(false);
  const [value, setValue] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [entryMode, setEntryMode] = useState<"" | "resume" | "manual">(profile.resumeImportedAt ? "resume" : "");
  const [importMessage, setImportMessage] = useState("");
  const [modelConfig, setModelConfig] = useState<SessionModelConfig | null>(null);
  const [question, setQuestion] = useState(profile.onboarding.lastQuestion ?? "");
  const [rationale, setRationale] = useState(profile.onboarding.lastRationale ?? "");
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importStartedAt, setImportStartedAt] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const currentGapId = resolveOnboardingTarget(profile, selectedId || profile.onboarding.currentTarget, { includeSkipped: showDeferred });
  const selectedGap = currentGapId ? allIncompleteGapItems.find((item) => item.id === currentGapId) : undefined;
  const deferredOnly = !currentGapId && deferredGapItems.length > 0;
  const onboardingComplete = !currentGapId && !deferredGapItems.length;
  const modelReady = Boolean(modelConfig && isSessionModelConfigured(modelConfig));
  const reviewImport = currentGapId === "review_import";
  const pendingPatch = profile.onboarding.pendingPatch;

  useEffect(() => {
    void loadPersistedModelConfig().then(setModelConfig).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!importResultMessage) return;
    setImportMessage(importResultMessage);
    if (/未能|失败|无法|请检查/.test(importResultMessage)) setImporting(false);
  }, [importResultMessage]);

  useEffect(() => {
    if (showDeferred && gapItems.length) setShowDeferred(false);
    const target = resolveOnboardingTarget(profile, selectedId || profile.onboarding.currentTarget, { includeSkipped: showDeferred });
    if (!target) {
      if (selectedId) setSelectedId("");
      if (question || rationale) {
        setQuestion("");
        setRationale("");
      }
      if (!deferredGapItems.length && (!profile.onboarding.completedAt || profile.onboarding.currentTarget || profile.onboarding.lastQuestion || profile.onboarding.lastRationale)) {
        onSave({ ...profile, onboarding: { ...profile.onboarding, currentTarget: undefined, lastQuestion: "", lastRationale: "", completedAt: profile.onboarding.completedAt ?? new Date().toISOString() } });
      }
      return;
    }
    if (target !== selectedId) {
      setSelectedId(target);
      setQuestion("");
      setRationale("");
    }
  }, [profile, gapItems.length, selectedId, question, rationale, showDeferred, deferredGapItems.length, onSave]);

  useEffect(() => {
    if (profile.resumeImportedAt) setEntryMode("resume");
  }, [profile.resumeImportedAt]);

  useEffect(() => {
    if (!importing || !importStartedAt) return;
    const parsedAt = Date.parse(profile.resumeImportedAt ?? "");
    const hasDraft = profile.educations.length + profile.workHistory.length + profile.skills.length + profile.certifications.length + profile.languages.length + profile.evidenceLibrary.length + profile.facts.length + profile.contactCandidates.length > 0;
    if (hasDraft && Number.isFinite(parsedAt) && parsedAt >= importStartedAt) {
      setImporting(false);
      setImportMessage("简历解析完成。请进入资料页逐条检查并确认识别结果。");
    }
  }, [importing, importStartedAt, profile]);

  async function askNext(targetId = currentGapId, profileSnapshot = profile) {
    if (!targetId || !profileCompletionGapItems(profileSnapshot, { includeSkipped: showDeferred }).some((item) => item.id === targetId)) return;
    if (targetId === "review_import") {
      setQuestion(fallbackQuestion(targetId));
      setRationale("解析结果仍是草稿；只有在资料页确认后，才会成为可信画像。");
      return;
    }
    if (!modelReady || !modelConfig || !gaps.length || loading) {
      setQuestion(fallbackQuestion(targetId));
      setRationale(modelReady ? "" : "配置 LLM 后，引导员会根据你的回答继续追问并调整下一步。");
      return;
    }
    setLoading(true);
    const task = createTaskRun("onboarding", `建档引导：${gapItems.find((item) => item.id === targetId)?.label || "资料缺口"}`);
    const previous = await loadTaskRuns().catch(() => []);
    await saveTaskRuns([transitionTaskRun(task, "running"), ...previous]).catch(() => undefined);
    try {
      const response = await fetch("/api/ai/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...modelConfig,
          operation: "ask",
          mode: entryMode || "manual",
          currentTarget: targetId,
          profile: confirmedProfileContext(profileSnapshot),
          gaps,
        }),
      });
      const result = await response.json() as { question?: string; rationale?: string; complete?: boolean; error?: string; code?: string };
      if (response.ok && result.question) {
        setQuestion(result.question);
        setRationale(result.rationale ?? "");
        onSave({ ...profileSnapshot, onboarding: { ...profileSnapshot.onboarding, pendingPatch: undefined, currentTarget: targetId, lastQuestion: result.question, lastRationale: result.rationale ?? "", completedAt: result.complete ? new Date().toISOString() : profileSnapshot.onboarding.completedAt } });
      } else {
        setQuestion(fallbackQuestion(targetId));
        setRationale(result.code === "upstream_rate_limited"
          ? "模型服务当前请求过于频繁，已切换到本地引导问题。请稍等片刻后再试；你已填写的资料不会丢失。"
          : "引导模型暂时不可用，已切换到本地引导问题。你已填写的资料不会丢失，可稍后重试。"
        );
      }
      await saveTaskRuns([transitionTaskRun(task, response.ok ? "succeeded" : "failed", response.ok ? undefined : `HTTP ${response.status}`), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
    } catch (error) {
      await saveTaskRuns([transitionTaskRun(task, "failed", error instanceof Error ? error.message : "引导请求失败"), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
      setQuestion(fallbackQuestion(targetId));
      setRationale("引导服务暂时不可用，可以先确认页面上的资料，稍后继续。");
    } finally {
      setLoading(false);
    }
  }

  function selectGap(id: ProfileGapId) {
    setShowDeferred(profile.onboarding.skippedTargets.includes(id));
    setSelectedId(id);
    setValue("");
    setQuestion("");
    setRationale("");
    onSave({ ...profile, onboarding: { ...profile.onboarding, currentTarget: id, lastQuestion: "", lastRationale: "" } });
    setQuestion(fallbackQuestion(id));
  }

  function startManual() {
    setEntryMode("manual");
    setImportMessage("");
    const target = resolveOnboardingTarget(profile, profile.onboarding.currentTarget);
    if (target) {
      selectGap(target);
      return;
    }
    const deferredTarget = resolveOnboardingTarget(profile, profile.onboarding.currentTarget, { includeSkipped: true });
    if (deferredTarget) {
      setShowDeferred(true);
      setSelectedId(deferredTarget);
      setQuestion(fallbackQuestion(deferredTarget));
    }
  }

  function importFiles(files: FileList | null) {
    const selectedFiles = [...(files ?? [])];
    if (!selectedFiles.length) return;
    setEntryMode("resume");
    setImporting(true);
    setImportStartedAt(Date.now());
    setImportMessage(`已提交 ${selectedFiles.map((file) => file.name).join("、")}，正在提取全文并生成待确认草稿。`);
    void onImportFiles?.(selectedFiles, "resume");
  }

  function importPastedProfile() {
    if (!pastedText.trim()) return;
    setEntryMode("resume");
    setImportMessage("已提交粘贴资料，正在生成待确认草稿。");
    onPasteProfile?.(pastedText.trim());
    setPastedText("");
  }

  async function analyzeAnswer() {
    if (!value.trim() || reviewImport || loading) return;
    if (!modelReady || !modelConfig) {
      setRationale("请先配置 LLM。建档引导员会先分析你的回答并展示字段预览，不会再把整段文字直接写入画像。");
      return;
    }
    setLoading(true);
    const task = createTaskRun("onboarding", `解析建档回答：${selectedGap?.label || "资料缺口"}`);
    const previous = await loadTaskRuns().catch(() => []);
    await saveTaskRuns([transitionTaskRun(task, "running"), ...previous]).catch(() => undefined);
    try {
      const response = await fetch("/api/ai/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...modelConfig, operation: "extract", mode: entryMode || "manual", currentTarget: currentGapId, answer: value.trim() }),
      });
      const result = await response.json() as { patch?: OnboardingProfilePatch; rationale?: string; error?: string; code?: string };
      const patch = result.patch ?? {};
      if (!response.ok || !hasOnboardingPatch(patch)) {
        setRationale(result.code === "upstream_rate_limited"
          ? "模型服务当前请求过于频繁，暂未分析这段回答。你的内容仍保留在输入框中，请稍等片刻后重试。"
          : !response.ok
            ? "引导员暂时无法分析这段回答；不会写入任何画像字段。请检查模型配置或稍后重试。"
            : "引导员没有从这段回答中识别到可确认的资料。请补充更具体的事实，例如岗位、城市、职责或时间。"
        );
        await saveTaskRuns([transitionTaskRun(task, "failed", response.ok ? "empty_patch" : `HTTP ${response.status}`), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
        return;
      }
      const next = { ...profile, onboarding: { ...profile.onboarding, currentTarget: currentGapId, pendingPatch: patch, lastRationale: result.rationale ?? "我已将回答拆分为以下字段，请确认后写入。" } };
      onChange(next);
      onSave(next);
      setRationale(next.onboarding.lastRationale ?? "");
      await saveTaskRuns([transitionTaskRun(task, "succeeded"), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
    } catch (error) {
      setRationale("引导员暂时无法分析这段回答；不会写入任何画像字段。请检查模型配置后重试。");
      await saveTaskRuns([transitionTaskRun(task, "failed", error instanceof Error ? error.message : "onboarding_extract_failed"), ...previous.filter((item) => item.id !== task.id)]).catch(() => undefined);
    } finally {
      setLoading(false);
    }
  }

  function confirmPatch() {
    if (!pendingPatch) return;
    const next = applyOnboardingPatch(profile, pendingPatch);
    const nextGap = resolveOnboardingTarget(next, currentGapId);
    next.onboarding = { ...next.onboarding, currentTarget: nextGap, pendingPatch: undefined, lastQuestion: "", lastRationale: "", completedAt: nextGap ? next.onboarding.completedAt : new Date().toISOString() };
    onChange(next);
    onSave(next);
    setValue("");
    setSelectedId(nextGap ?? "");
    setShowDeferred(false);
    setQuestion("");
    setRationale("");
    if (nextGap) setQuestion(fallbackQuestion(nextGap));
  }

  function revisePatch() {
    const next = { ...profile, onboarding: { ...profile.onboarding, pendingPatch: undefined } };
    onChange(next);
    onSave(next);
    setRationale("请修改或补充你的回答后，再交给引导员分析。 ");
  }

  function skipCurrentGap() {
    if (!currentGapId) return;
    const next: CandidateProfile = { ...profile, onboarding: { ...profile.onboarding, currentTarget: currentGapId, lastQuestion: "", lastRationale: "", skippedTargets: [...new Set([...profile.onboarding.skippedTargets, currentGapId])] } };
    const nextGap = resolveOnboardingTarget(next, currentGapId);
    next.onboarding = { ...next.onboarding, currentTarget: nextGap, completedAt: nextGap ? next.onboarding.completedAt : new Date().toISOString() };
    onChange(next);
    onSave(next);
    setQuestion("");
    setRationale("");
    setValue("");
    setShowDeferred(false);
    setSelectedId(nextGap ?? "");
  }

  const visibleQuestion = onboardingComplete
    ? "建档已完成。你的已确认资料已可用于职位搜索、匹配分析和面试准备。"
    : currentGapId ? question || fallbackQuestion(currentGapId) : "";

  return <section className="card onboarding-guide">
    <div className="card-head onboarding-guide-head">
      <div><h2>工作台建档引导员</h2><span>先建立可信画像，再进入职位搜索。未确认资料不会用于评分、材料或面试回答。</span></div>
      <span>{gapItems.length ? `还需完成 ${gapItems.length} 项` : deferredGapItems.length ? `暂缓 ${deferredGapItems.length} 项` : "建档已完成"}</span>
    </div>

    {!entryMode && !onboardingComplete && <>
      <div className="callout"><strong>{modelReady ? "LLM 已配置，可以开始整理简历" : "第一步：先配置 LLM（推荐）"}</strong><p>{modelReady ? "上传简历后，我们会使用 LLM 帮你整理学历、工作经历、语言、技能和项目成果；你确认后才会使用这些信息。" : "配置 LLM 后，上传简历时可以更准确地识别学历、工作经历、语言、技能和项目成果。"}</p><div className="form-actions"><button type="button" className="secondary" onClick={onOpenModelSettings}>{modelReady ? "检查或修改 LLM 配置" : "配置 LLM"}</button></div></div>
      <div className="onboarding-entry">
      <div><strong>{modelReady ? "现在上传简历，或从零填写资料。" : "配置完成后，上传简历或从零填写资料。"}</strong><p>上传后先生成草稿；没有简历时，引导员会逐问逐答完成建档。</p></div>
      <div className="onboarding-entry-actions">
        <label className="primary file-button">上传简历<input ref={fileRef} type="file" accept=".txt,.md,.markdown,.pdf,.docx,image/*" disabled={importing} onChange={(event) => { void importFiles(event.target.files); event.currentTarget.value = ""; }} /></label>
        <button type="button" className="secondary" onClick={startManual}>没有简历，开始建档</button>
      </div>
      </div>
    </>}

    {deferredOnly ? <div className="onboarding-review-action onboarding-deferred">
      <p>已完成当前可提供的资料；仍有 {deferredGapItems.length} 项暂缓信息，会影响画像完整度。你可以继续由引导员逐项补充，或先到个人画像中手动填写。</p>
      <div className="form-actions"><button type="button" className="primary" onClick={() => { const target = resolveOnboardingTarget(profile, profile.onboarding.currentTarget, { includeSkipped: true }); if (target) { setShowDeferred(true); setSelectedId(target); setQuestion(""); setRationale(""); } }}>继续补充暂缓资料</button><button type="button" className="secondary" onClick={onReviewProfile}>查看或完善个人画像</button></div>
    </div> : onboardingComplete ? <div className="onboarding-review-action onboarding-complete">
      <p>当前没有待补充项。你可以随时在个人画像中修改资料；修改后，引导员会只提示新的缺口，不会重新开始建档。</p>
      <div className="form-actions"><button type="button" className="primary" onClick={onReviewProfile}>查看或完善个人画像</button></div>
    </div> : entryMode && <>
      <div className="onboarding-toolbar">
        <div><span className="onboarding-step">当前步骤</span><strong>{gapItems.findIndex((item) => item.id === currentGapId) + 1} / {gapItems.length}</strong></div>
        <div className="onboarding-toolbar-actions">
          <label className="secondary file-button">重新上传简历<input ref={fileRef} type="file" accept=".txt,.md,.markdown,.pdf,.docx,image/*" disabled={importing} onChange={(event) => { void importFiles(event.target.files); event.currentTarget.value = ""; }} /></label>
        </div>
      </div>
      {importMessage && <div className="callout"><strong>{importMessage}</strong><p>解析完成后，请先在资料页逐条确认草稿。</p></div>}
      <div className="guide-chat">
        <article className="guide-bubble assistant">
          <span>建档引导员</span>
          <strong>{loading ? "正在识别并整理你刚提交的信息…" : visibleQuestion}</strong>
          {rationale && <p>{rationale}</p>}
        </article>
      </div>
      {reviewImport ? <div className="onboarding-review-action"><p>{importing ? "正在解析简历，完成后才能进入资料确认。" : "请检查每条教育、工作、技能、证书和项目证据；可以修改、确认或删除。完成确认后，引导员会继续追问真正缺失的信息。"}</p><button type="button" className="primary" disabled={importing} onClick={onReviewProfile}>{importing ? "正在解析简历…" : "查看并确认资料草稿"}</button></div> : pendingPatch ? <div className="onboarding-review-action"><p>引导员已按字段理解你的回答。请核对后再写入；不正确可返回修改，任何字段都不会在此步骤前写入画像。</p><ul className="plain-list">{onboardingPatchEntries(pendingPatch).map(([label, content]) => <li key={label}><strong>{label}</strong>：{content}</li>)}</ul><div className="form-actions"><button type="button" className="primary" onClick={confirmPatch}>确认写入并继续</button><button type="button" className="secondary" onClick={revisePatch}>返回修改回答</button></div></div> : <>
        <div className="field onboarding-answer"><label htmlFor="cold-start-answer">你的回答</label><textarea id="cold-start-answer" value={value} onChange={(event) => setValue(event.target.value)} placeholder="只填写你确认无误的真实事实；不确定的信息可以留待后续确认。" /></div>
        <div className="form-actions"><button type="button" className="primary" disabled={!value.trim() || loading} onClick={analyzeAnswer}>{loading ? "引导员正在分析…" : "交给引导员分析"}</button><button type="button" className="secondary" disabled={loading} onClick={skipCurrentGap}>暂不提供</button></div>
      </>}
      <details className="onboarding-paste"><summary>粘贴个人资料、项目经历或 LinkedIn 文本</summary><div className="field"><textarea value={pastedText} onChange={(event) => setPastedText(event.target.value)} placeholder="可粘贴多段工作经历、项目说明或其他个人资料；将与上传简历使用同一条解析链路。" /></div><div className="form-actions"><button type="button" className="secondary" disabled={!pastedText.trim()} onClick={importPastedProfile}>解析粘贴资料</button></div></details>
      {gaps.length > 1 && <div className="onboarding-progress" aria-label="建档步骤"><span>可先处理：</span>{gapItems.slice(0, 6).map((gap) => <button type="button" key={gap.id} className={gap.id === currentGapId ? "filter active" : "filter"} onClick={() => selectGap(gap.id)}>{gap.label}</button>)}</div>}
    </>}
  </section>;
}
