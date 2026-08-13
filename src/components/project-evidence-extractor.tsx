"use client";

import { useEffect, useState } from "react";
import { emptySessionModelConfig, isSessionModelConfigured, SessionModelConfig } from "@/lib/ai-session";
import { CandidateEvidence } from "@/lib/domain";
import { extractProjectEvidenceLocally, normalizeProjectEvidenceDraft, ProjectEvidenceDraft } from "@/lib/project-evidence";
import { loadPersistedModelConfig } from "@/lib/storage";

type Props = { onSave: (item: CandidateEvidence) => void };

function toEvidence(draft: ProjectEvidenceDraft): CandidateEvidence {
  const now = new Date().toISOString();
  return {
    ...normalizeProjectEvidenceDraft(draft),
    id: `evidence_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    source: "user",
    status: "needs_confirmation",
    createdAt: now,
    updatedAt: now,
  };
}

export function ProjectEvidenceExtractor({ onSave }: Props) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<CandidateEvidence[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [modelConfig, setModelConfig] = useState<SessionModelConfig>(emptySessionModelConfig);
  const modelReady = isSessionModelConfigured(modelConfig);

  useEffect(() => {
    void loadPersistedModelConfig().then((config) => {
      if (config) setModelConfig(config);
    });
  }, []);

  async function extract() {
    if (!text.trim() || loading) return;
    setLoading(true);
    setMessage("");
    let drafts = extractProjectEvidenceLocally(text);
    let usedModel = false;

    if (modelReady) {
      try {
        const response = await fetch("/api/ai/project-evidence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider, text }),
        });
        const result = await response.json() as { projects?: ProjectEvidenceDraft[] };
        if (response.ok && Array.isArray(result.projects) && result.projects.length) {
          drafts = result.projects;
          usedModel = true;
        }
      } catch {}
    }

    const next = drafts.map(toEvidence);
    setItems(next);
    setMessage(next.length
      ? `已${usedModel ? "通过 AI" : "按本地规则"}整理 ${next.length} 条待确认项目证据。请检查后写入证据库。`
      : "未识别出可安全整理的项目，请补充项目名称、本人职责或关键行动。");
    setLoading(false);
  }

  function add(item: CandidateEvidence) {
    onSave(item);
    setItems((current) => current.filter((candidate) => candidate.id !== item.id));
  }

  function addAll() {
    items.forEach(onSave);
    setItems([]);
  }

  return <section className="card form-card project-extractor">
    <div className="card-head"><div><h2>粘贴项目经历，整理为项目证据</h2><span>可粘贴简历中的项目段落、工作成果或你自行补充的经历。</span></div><span>{modelReady ? "AI 结构化" : "本地规则版"}</span></div>
    <div className="field"><label htmlFor="project-evidence-input">项目经历原文</label><textarea id="project-evidence-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="例如：项目名称、背景、我负责什么、关键行动、结果和数据。可一次粘贴多个项目。" /></div>
    <div className="form-actions"><button className="primary" type="button" disabled={!text.trim() || loading} onClick={() => void extract()}>{loading ? "正在整理…" : "提取项目证据"}</button>{!modelReady && <span className="settings-help">未配置模型时使用本地规则；配置 AI 后可获得更完整的结构化整理。</span>}</div>
    {message && <div className="callout">{message}</div>}
    {items.length > 0 && <div className="project-extraction-results"><div className="card-head"><h3>待确认结果</h3><button className="secondary" type="button" onClick={addAll}>全部加入证据库</button></div>{items.map((item) => <article className="fact-row" key={item.id}><div><span className="fact-status extracted">待确认</span><strong>{item.title}</strong><p><b>本人职责：</b>{item.role}</p><p><b>关键行动：</b>{item.actions}</p>{(item.results || item.metrics) && <p><b>结果：</b>{[item.results, item.metrics].filter(Boolean).join("；")}</p>}</div><div className="fact-actions"><button className="secondary" type="button" onClick={() => add(item)}>加入</button></div></article>)}</div>}
  </section>;
}
