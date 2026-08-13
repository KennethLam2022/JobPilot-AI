"use client";

import { FormEvent, useEffect, useState } from "react";
import type { CandidateProfile } from "@/lib/domain";
import { createSearchPlan, liepinSalaryCode, portalCityCode } from "@/lib/search-strategy";

type LiepinJob = { id?: string; title: string; company: string; location: string; salary: string; url: string };
type ImportedJob = { title: string; company: string; location: string; salary: string; sourceUrl: string; description?: string };
type Props = { profile: CandidateProfile; onImport: (job: ImportedJob) => void };

const cities = [
  { code: "050020", label: "广州" },
  { code: "050090", label: "深圳" },
  { code: "010", label: "北京" },
  { code: "020", label: "上海" },
  { code: "050010", label: "杭州" },
  { code: "050030", label: "成都" },
];

const salaryRanges = [
  { code: "", label: "不限" },
  { code: "1", label: "10 万以下" },
  { code: "2", label: "10–15 万" },
  { code: "3", label: "16–20 万" },
  { code: "4", label: "21–30 万" },
  { code: "5", label: "31–50 万" },
  { code: "6", label: "51–100 万" },
  { code: "7", label: "100 万以上" },
];

export function LiepinSearch({ profile, onImport }: Props) {
  const [browserReady, setBrowserReady] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [cityCode, setCityCode] = useState("050020");
  const [salaryCode, setSalaryCode] = useState("");
  const [results, setResults] = useState<LiepinJob[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null);
  const plan = createSearchPlan(profile);

  useEffect(() => { if (!query && plan.keyword) setQuery(plan.keyword); const code = portalCityCode("liepin", plan.city); if (code) setCityCode(code); if (!salaryCode && plan.salary) setSalaryCode(liepinSalaryCode(plan.salary)); }, [plan.city, plan.keyword, plan.salary, query, salaryCode]);

  function refreshStatus() {
    void fetch("/api/liepin/status")
      .then((response) => response.json())
      .then((data: { configured?: boolean }) => setBrowserReady(Boolean(data.configured)))
      .catch(() => setBrowserReady(false));
  }

  useEffect(refreshStatus, []);

  async function launchBrowser() {
    setLaunching(true);
    try {
      const response = await fetch("/api/liepin/browser", { method: "POST" });
      const data = await response.json() as { message?: string; error?: string };
      setMessage(data.message || data.error || "专用 Chrome 已打开猎聘公开职位页，无需登录。");
      refreshStatus();
    } catch {
      setMessage("无法启动专用 Chrome，请检查本机是否已安装 Google Chrome。");
    } finally {
      setLaunching(false);
    }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMessage("正在读取猎聘公开职位列表…");
    try {
      const response = await fetch("/api/liepin/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, cityCode, salaryCode, limit: 10 }),
      });
      const data = await response.json() as { results?: LiepinJob[]; error?: string };
      if (!response.ok) {
        setResults([]);
        setMessage(data.error || "猎聘公开搜索暂时不可用，可稍后重试或手工导入 JD。");
        return;
      }
      const next = data.results ?? [];
      setResults(next);
      setMessage(`找到 ${next.length} 个公开职位。选择职位后可只读导入完整 JD 并进入评分。`);
    } catch {
      setResults([]);
      setMessage("猎聘公开搜索暂时不可用，可稍后重试或手工导入 JD。");
    } finally {
      setLoading(false);
      setBrowserReady(false);
    }
  }

  async function importDetail(job: LiepinJob) {
    setLoadingDetail(job.url);
    setMessage("正在从猎聘公开职位页读取完整 JD…");
    try {
      const response = await fetch("/api/liepin/detail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: job.url }),
      });
      const data = await response.json() as { title?: string; description?: string; sourceUrl?: string; error?: string };
      if (!response.ok || !data.description) {
        setMessage(data.error || "未能读取 JD。可在猎聘公开页面人工完成安全验证后重试，或手工导入。");
        return;
      }
      onImport({
        title: data.title || job.title,
        company: job.company || "",
        location: job.location || "",
        salary: job.salary || "",
        sourceUrl: data.sourceUrl || job.url,
        description: data.description,
      });
    } catch {
      setMessage("未能读取 JD。可在猎聘公开页面人工完成安全验证后重试，或手工导入。");
    } finally {
      setLoadingDetail(null);
      setBrowserReady(false);
    }
  }

  return <>
    <header className="topbar">
      <div>
        <div className="eyebrow">猎聘公开职位 · 专用 Chrome 只读导入</div>
        <h1>无需登录，搜索并阅读<br />公开职位详情。</h1>
        <p>按关键词、城市和年薪范围检索猎聘公开职位；应用只读取页面可见信息，不读取 Cookie、密码、验证码或 Token，也不会自动投递。</p>
      </div>
      <div className="status"><span className="dot" />{browserReady === null ? "检查专用 Chrome" : browserReady ? "专用 Chrome 已就绪" : "可直接开始搜索"}</div>
    </header>

    <section className="card form-card">
      <div className="card-head"><h2>搜索条件</h2><span>公开页面 · 只读</span></div>
      <p className="settings-help">已从可信画像预填关键词、城市和年薪近似范围。工作制、驻场、排除词等不属于猎聘公开搜索的可靠筛选条件，将在候选库中复核。</p>
      <form onSubmit={search}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="liepin-query">关键词</label>
            <input id="liepin-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例如：AI 产品经理" required />
          </div>
          <div className="field">
            <label htmlFor="liepin-city">城市</label>
            <select id="liepin-city" value={cityCode} onChange={(event) => setCityCode(event.target.value)}>{cities.map((city) => <option key={city.code} value={city.code}>{city.label}</option>)}</select>
          </div>
          <div className="field">
            <label htmlFor="liepin-salary">年薪范围</label>
            <select id="liepin-salary" value={salaryCode} onChange={(event) => setSalaryCode(event.target.value)}>{salaryRanges.map((range) => <option key={range.code} value={range.code}>{range.label}</option>)}</select>
          </div>
        </div>
        <div className="form-actions">
          <button className="primary" disabled={loading}>{loading ? "搜索中…" : "搜索猎聘职位"}</button>
          <button className="secondary" type="button" disabled={launching} onClick={() => void launchBrowser()}>{launching ? "正在打开 Chrome…" : "打开专用 Chrome"}</button>
        </div>
      </form>
    </section>

    {message && <div className="callout">{message}</div>}
    <section className="grid">{results.map((job, index) => <article className="card" key={job.id || `${job.url}-${index}`}>
      <div className="card-head"><h2>{job.title}</h2><span>{job.salary || "薪资待确认"}</span></div>
      <p>{job.company || "公司待确认"} · {job.location || "地点待确认"}</p>
      <div className="form-actions">
        <a className="secondary link-button" href={job.url} target="_blank" rel="noreferrer">打开公开职位页</a>
        <button className="primary" disabled={loadingDetail === job.url} onClick={() => void importDetail(job)}>{loadingDetail === job.url ? "读取完整 JD 中…" : "读取完整 JD 并进入评分"}</button>
      </div>
    </article>)}</section>
  </>;
}
