"use client";

import { ChangeEvent, FormEvent, useState } from "react";

type JobForm = {
  title: string;
  company: string;
  source: string;
  sourceUrl: string;
  location: string;
  salary: string;
  workMode: string;
  description: string;
};

type Props = {
  form: JobForm;
  fileMessage: string;
  parseInfo?: { method: string; confidence: "high" | "medium" | "low"; warnings: string[] } | null;
  onFile: (file: File) => void;
  onChange: (key: keyof JobForm, value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDiscard: () => void;
};

export function JobImportForm({ form, fileMessage, parseInfo, onFile, onChange, onSubmit, onDiscard }: Props) {
  const [copyMessage, setCopyMessage] = useState("");
  const [discoverMessage, setDiscoverMessage] = useState("");
  const [discovering, setDiscovering] = useState(false);

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onFile(file);
    event.currentTarget.value = "";
  }

  async function copySourceUrl() {
    const sourceUrl = form.sourceUrl.trim();
    if (!sourceUrl) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sourceUrl);
      } else {
        const temporaryInput = document.createElement("textarea");
        temporaryInput.value = sourceUrl;
        temporaryInput.setAttribute("readonly", "");
        temporaryInput.style.position = "fixed";
        temporaryInput.style.opacity = "0";
        document.body.appendChild(temporaryInput);
        temporaryInput.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(temporaryInput);
        if (!copied) throw new Error("COPY_FAILED");
      }
      setCopyMessage("链接已复制。");
    } catch {
      setCopyMessage("浏览器未允许自动复制，请手动选中链接复制。");
    }
  }

  async function discoverJob() {
    const sourceUrl = form.sourceUrl.trim();
    if (!sourceUrl) {
      setDiscoverMessage("请先粘贴职位来源 URL。");
      return;
    }

    setDiscovering(true);
    setDiscoverMessage("正在读取职位页面，请勿操作专用 Chrome…");
    try {
      const response = await fetch("/api/job/discover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: sourceUrl }) });
      const data = await response.json() as Partial<JobForm> & { error?: string };
      if (!response.ok || !data.description) {
        setDiscoverMessage(data.error || "无法自动读取该职位，请手工粘贴 JD 正文。");
        return;
      }
      (Object.keys({ title: true, company: true, source: true, sourceUrl: true, location: true, salary: true, description: true }) as Array<keyof JobForm>).forEach((key) => {
        if (typeof data[key] === "string" && data[key]?.trim()) onChange(key, data[key]);
      });
      setDiscoverMessage("已读取职位信息并填入表单。请核对后再创建职位工作区。");
    } catch {
      setDiscoverMessage("无法自动读取该职位，请手工粘贴 JD 正文。");
    } finally {
      setDiscovering(false);
    }
  }

  return <>
    <header className="topbar">
      <div>
        <div className="eyebrow">职位输入</div>
        <h1>先把 JD 放进工作区。</h1>
        <p>支持粘贴 JD、TXT、Markdown、DOCX、PDF 和图片；PDF 会按 Open Data Loader、第二文本引擎、OCR 的顺序自动解析，结果需要人工核对。</p>
      </div>
      <div className="status"><span className="dot" />本地解析已启用</div>
    </header>
    <form className="card form-card" onSubmit={onSubmit}>
      <div className="card-head"><h2>新建职位工作区</h2><span>原始 JD 与后续分析分层保存</span></div>
      <div className="upload-box">
        <strong>从文件导入 JD</strong>
        <span>支持 TXT / Markdown / DOCX / PDF / 图片。PDF 解析会自动回退到 OCR；上传内容仅用于当前解析，不保存原始文件。</span>
        <input type="file" accept=".txt,.md,.markdown,.pdf,.docx,image/*" onChange={handleFile} />
      </div>
      {fileMessage && <div className="callout">{fileMessage}</div>}
      {parseInfo && <section className="callout"><strong>解析预览：{parseInfo.confidence === "high" ? "高置信" : parseInfo.confidence === "medium" ? "中置信" : "低置信"}</strong><p>文本来源：{parseInfo.method}。请确认职位名称、公司、地点、薪资与 JD 原文，再创建工作区。</p>{parseInfo.warnings.length > 0 && <ul className="plain-list">{parseInfo.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}</section>}
      {parseInfo && <p className="settings-help">创建后会保存各字段的解析来源、{parseInfo.confidence === "high" ? "高" : parseInfo.confidence === "medium" ? "中" : "低"}置信度及可追溯原文片段；请先逐项核对下面的字段。</p>}
      <div className="form-grid">
        <div className="field"><label htmlFor="job-title">职位名称 *</label><input id="job-title" value={form.title} onChange={(event) => onChange("title", event.target.value)} placeholder="例如：AI 产品经理" /></div>
        <div className="field"><label htmlFor="job-company">公司名称</label><input id="job-company" value={form.company} onChange={(event) => onChange("company", event.target.value)} placeholder="例如：某科技公司" /></div>
        <fieldset className="field full job-source-discovery"><legend>职位来源与链接</legend><div className="job-source-row"><select id="job-source" aria-label="信息来源" value={form.source} onChange={(event) => onChange("source", event.target.value)}><option>手工 JD</option><option>猎聘</option><option>BOSS 直聘</option><option>51job</option><option>智联招聘</option><option>LinkedIn</option><option>其他</option></select><input id="job-url" aria-label="职位来源 URL" value={form.sourceUrl} onChange={(event) => { setCopyMessage(""); setDiscoverMessage(""); onChange("sourceUrl", event.target.value); }} placeholder="粘贴 BOSS、51job、智联、猎聘或 LinkedIn 职位链接" /><button className="secondary" type="button" disabled={!form.sourceUrl.trim() || discovering} onClick={() => void discoverJob()}>{discovering ? "发现中…" : "发现职位"}</button><button className="secondary" type="button" disabled={!form.sourceUrl.trim()} onClick={() => void copySourceUrl()}>复制链接</button></div><small>{discoverMessage || copyMessage || "发现职位会尝试读取支持平台的 JD；失败时不会覆盖你已填写的信息。"}</small></fieldset>
        <div className="field"><label htmlFor="job-location">地点</label><input id="job-location" value={form.location} onChange={(event) => onChange("location", event.target.value)} placeholder="例如：广州·天河区" /></div>
        <div className="field"><label htmlFor="job-salary">薪资</label><input id="job-salary" value={form.salary} onChange={(event) => onChange("salary", event.target.value)} placeholder="例如：20-30K·13薪" /></div>
        <div className="field full"><label htmlFor="job-mode">工作方式/备注</label><input id="job-mode" value={form.workMode} onChange={(event) => onChange("workMode", event.target.value)} placeholder="例如：双休、办公室办公、是否出差或驻场" /></div>
        <div className="field full"><label htmlFor="job-description">JD 正文 *</label><textarea id="job-description" className="jd-editor" value={form.description} onChange={(event) => onChange("description", event.target.value)} placeholder="粘贴职位职责、任职要求、工作地点、薪资、工作制等原始内容。系统不会用 AI 总结覆盖这段原文。" /></div>
      </div>
      <div className="form-actions"><button type="submit" className="primary">创建职位工作区</button><button type="button" className="secondary" onClick={onDiscard}>放弃当前 JD</button></div>
    </form>
  </>;
}
