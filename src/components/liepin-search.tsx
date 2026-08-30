"use client";

import { FormEvent, useEffect, useState } from "react";
import type { CandidateProfile } from "@/lib/domain";
import { createSearchPlan, liepinSalaryCode, portalCityCode, portalCityNameFromCode, portalCityNames } from "@/lib/search-strategy";
import { loadPortalSearchSession, savePortalSearchSession } from "@/lib/storage";
import { SearchPagination } from "@/components/search-pagination";
import { hasRepeatedSearchResults } from "@/lib/search-pagination";

type LiepinJob = { id?: string; title: string; company: string; location: string; salary: string; url: string };
type ImportedJob = { title: string; company: string; location: string; salary: string; sourceUrl: string; description?: string };
type Props = { profile: CandidateProfile; onImport: (job: ImportedJob) => void };

function resolveLiepinSourceUrl(...candidates: Array<string | undefined>) {
  return candidates.find((value) => /^https?:\/\/(?:[^/]+\.)?liepin\.com\/(?:job|a)\//i.test(value || "")) || "";
}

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
  const [city, setCity] = useState("广州");
  const [salaryCode, setSalaryCode] = useState("");
  const [results, setResults] = useState<LiepinJob[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null);
  const plan = createSearchPlan(profile);

  useEffect(() => { if (!query && plan.keyword) setQuery(plan.keyword); if (portalCityCode("liepin", plan.city)) setCity(plan.city); if (!salaryCode && plan.salary) setSalaryCode(liepinSalaryCode(plan.salary)); }, [plan.city, plan.keyword, plan.salary, query, salaryCode]);

  function refreshStatus() {
    void fetch("/api/liepin/status")
      .then((response) => response.json())
      .then((data: { configured?: boolean }) => setBrowserReady(Boolean(data.configured)))
      .catch(() => setBrowserReady(false));
  }

  useEffect(() => {
    let active = true;
    void loadPortalSearchSession("liepin").then((session) => {
      if (!active || !session) return;
      setQuery(session.query);
      setCity(session.filters.city || portalCityNameFromCode("liepin", session.filters.cityCode || "", "广州"));
      setSalaryCode(session.filters.salaryCode || "");
      setResults(session.results as LiepinJob[]);
      setMessage(session.message || `已恢复 ${session.results.length} 个最近搜索结果。`);
    }).catch(() => undefined);
    refreshStatus();
    return () => { active = false; };
  }, []);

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
    await searchPage(1);
  }

  async function searchPage(pageNumber: number) {
    setLoading(true);
    setMessage("正在读取猎聘公开职位列表…");
    try {
      const response = await fetch("/api/liepin/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, city, salaryCode, page: pageNumber, limit: 10 }),
      });
      const data = await response.json() as { results?: LiepinJob[]; error?: string; meta?: { page?: number; hasNext?: boolean } };
      if (!response.ok) {
        setMessage(`${data.error || "猎聘公开搜索暂时不可用，可稍后重试或手工导入 JD。"}${results.length ? " 已保留上一轮搜索结果。" : ""}`);
        return;
      }
      const next = data.results ?? [];
      if (pageNumber > 1 && hasRepeatedSearchResults(results, next)) {
        setHasNext(false);
        setMessage("猎聘未返回不同的下一页职位，已停止继续翻页。请稍后重试或在专用 Chrome 中手动查看结果。");
        return;
      }
      setResults(next);
      setPage(data.meta?.page ?? pageNumber);
      setHasNext(Boolean(data.meta?.hasNext));
      const completedMessage = `第 ${data.meta?.page ?? pageNumber} 页找到 ${next.length} 个公开职位。选择职位后可只读导入完整 JD 并进入评分。`;
      setMessage(completedMessage);
      void savePortalSearchSession({ portal: "liepin", query, filters: { city, salaryCode }, results: next, message: completedMessage, completedAt: new Date().toISOString() }).catch(() => undefined);
    } catch {
      setMessage(`猎聘公开搜索暂时不可用，可稍后重试或手工导入 JD。${results.length ? " 已保留上一轮搜索结果。" : ""}`);
    } finally {
      setLoading(false);
      setBrowserReady(false);
    }
  }

  function changePage(nextPage: number) {
    if (nextPage < 1 || loading) return;
    void searchPage(nextPage);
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
      const data = await response.json() as { title?: string; description?: string; sourceUrl?: string; url?: string; error?: string };
      if (!response.ok || !data.description) {
        setMessage(data.error || "未能读取 JD。可在猎聘公开页面人工完成安全验证后重试，或手工导入。");
        return;
      }
      onImport({
        title: data.title || job.title,
        company: job.company || "",
        location: job.location || "",
        salary: job.salary || "",
        sourceUrl: resolveLiepinSourceUrl(data.sourceUrl, data.url, job.url),
        description: data.description,
      });
    } catch {
      setMessage("未能读取 JD。可在猎聘公开页面人工完成安全验证后重试，或手工导入。");
    } finally {
      setLoadingDetail(null);
      setBrowserReady(false);
    }
  }

  async function openOfficial(job: LiepinJob) {
    setMessage("正在专用 Chrome 中打开职位页面…");
    try {
      const response = await fetch("/api/liepin/browser", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: job.url }) });
      const data = await response.json() as { message?: string; error?: string };
      setMessage(data.message || data.error || "已在专用 Chrome 打开职位页面。");
    } catch { setMessage("无法在专用 Chrome 打开职位页面，请稍后重试。"); }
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
            <input id="liepin-city" list="liepin-city-options" value={city} onChange={(event) => setCity(event.target.value)} placeholder="输入或选择城市，例如：佛山" required />
            <datalist id="liepin-city-options">{portalCityNames("liepin").map((name) => <option key={name} value={name} />)}</datalist>
          </div>
          <div className="field">
            <label htmlFor="liepin-salary">年薪范围</label>
            <select id="liepin-salary" value={salaryCode} onChange={(event) => setSalaryCode(event.target.value)}>{salaryRanges.map((range) => <option key={range.code} value={range.code}>{range.label}</option>)}</select>
          </div>
        </div>
        <p className="settings-help form-grid-note">可直接输入城市名称；系统会在后台解析门户参数，无法识别时会明确提示。</p>
        <div className="form-actions">
          <button className="primary" disabled={loading}>{loading ? "搜索中…" : "搜索猎聘职位"}</button>
          <button className="secondary" type="button" disabled={launching} onClick={() => void launchBrowser()}>{launching ? "正在打开 Chrome…" : "打开专用 Chrome"}</button>
        </div>
      </form>
    </section>

    {message && <div className="callout">{message}</div>}
    {results.length > 0 && <SearchPagination page={page} hasNext={hasNext} loading={loading} onPageChange={changePage} />}
    <section className="grid">{results.map((job, index) => <article className="card" key={job.id || `${job.url}-${index}`}>
      <div className="card-head"><h2>{job.title}</h2><span>{job.salary || "薪资待确认"}</span></div>
      <p>{job.company || "公司待确认"} · {job.location || "地点待确认"}</p>
      <div className="form-actions">
        <button className="secondary" type="button" onClick={() => void openOfficial(job)}>在专用 Chrome 打开职位页</button>
        <button className="primary" disabled={loadingDetail === job.url} onClick={() => void importDetail(job)}>{loadingDetail === job.url ? "读取完整 JD 中…" : "读取完整 JD 并进入评分"}</button>
      </div>
    </article>)}</section>
    {results.length > 0 && <SearchPagination page={page} hasNext={hasNext} loading={loading} onPageChange={changePage} />}
  </>;
}
