"use client";

import { FormEvent, useEffect, useState } from "react";
import type { CandidateProfile } from "@/lib/domain";
import { recommendJobSummary } from "@/lib/job-shortlist";
import { createSearchPlan, portalCityCode, portalCityNameFromCode, portalCityNames } from "@/lib/search-strategy";
import { loadPortalSearchSession, savePortalSearchSession } from "@/lib/storage";
import { retainVerifiedPortalAccess } from "@/lib/portal-session-retention";
import type { PortalAuthState } from "@/lib/portal-session";
import { SearchPagination } from "@/components/search-pagination";
import { hasRepeatedSearchResults } from "@/lib/search-pagination";

type BossJob = { id: string; title: string; company: string; location: string; salary: string; url: string; exp?: string; edu?: string; welfare?: string[] };
type ImportedJob = { title: string; company: string; location: string; salary: string; sourceUrl: string; description?: string };
type Props = { profile: CandidateProfile; onImport: (job: ImportedJob) => void };

export function BossSearch({ profile, onImport }: Props) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [recoveryAction, setRecoveryAction] = useState("");
  const [diagnosticCode, setDiagnosticCode] = useState("");
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("广州");
  const [results, setResults] = useState<BossJob[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null);
  const [verifiedAt, setVerifiedAt] = useState("");
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const plan = createSearchPlan(profile);

  useEffect(() => { if (!query && plan.keyword) setQuery(plan.keyword); if (portalCityCode("boss", plan.city)) setCity(plan.city); }, [plan.city, plan.keyword, query]);

  function refreshStatus(lastVerifiedAt = verifiedAt) {
    void fetch("/api/boss/status")
      .then((response) => response.json())
      .then((data: { configured?: boolean; canSearch?: boolean; recoveryAction?: string; diagnosticCode?: string | null; authState?: PortalAuthState }) => {
        const ready = Boolean(data.canSearch ?? data.configured);
        const keepVerifiedSession = retainVerifiedPortalAccess(lastVerifiedAt || undefined, data);
        setConfigured(ready || keepVerifiedSession);
        if (ready) {
          const now = new Date().toISOString();
          setVerifiedAt(now);
          void savePortalSearchSession({ portal: "boss", query, filters: { city }, results, message, completedAt: now, verifiedAt: now }).catch(() => undefined);
        }
        setRecoveryAction(data.recoveryAction ?? "");
        setDiagnosticCode(data.diagnosticCode ?? "");
      })
      .catch(() => {
        setConfigured(false);
        setRecoveryAction("请点击“打开专用 Chrome”，并在 BOSS 直聘完成登录后重试。");
        setDiagnosticCode("STATUS_CHECK_FAILED");
      });
  }

  useEffect(() => {
    let active = true;
    void loadPortalSearchSession("boss").then((session) => {
      if (!active) return;
      if (session) {
        setQuery(session.query);
        setCity(session.filters.city || portalCityNameFromCode("boss", session.filters.cityCode || "", "广州"));
        setResults(session.results as BossJob[]);
        setMessage(session.message || `已恢复 ${session.results.length} 个最近搜索结果。`);
        setVerifiedAt(session.verifiedAt || "");
      }
      refreshStatus(session?.verifiedAt || "");
    }).catch(() => { if (active) refreshStatus(); }).finally(() => { if (active) setSessionLoaded(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!sessionLoaded) return;
    void savePortalSearchSession({
      portal: "boss",
      query,
      filters: { city },
      results,
      message,
      completedAt: new Date().toISOString(),
      verifiedAt: verifiedAt || undefined,
    }).catch(() => undefined);
  }, [city, message, query, results, sessionLoaded, verifiedAt]);

  async function launchBrowser() {
    setLaunching(true);
    setMessage("正在打开专用 Chrome…");
    try {
      const response = await fetch("/api/boss/browser", { method: "POST" });
      const data = await response.json() as { message?: string; error?: string };
      setMessage(data.message || data.error || "无法打开专用 Chrome，请改为手工导入 JD。");
      setConfigured(false);
      setRecoveryAction("专用 Chrome 已最小化启动。请手动恢复窗口完成 BOSS 登录，然后点击“刷新登录状态”。");
    } catch {
      setMessage("无法打开专用 Chrome，请检查本机 Chrome 安装后重试。");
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
    setMessage("搜索期间 JobPilot AI 将操作专用 Chrome。请勿点击、关闭或切换该 Chrome 标签，完成后会提示你继续操作。");
    try {
      const response = await fetch("/api/boss/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, city, page: pageNumber, limit: 10 }) });
      const data = await response.json() as { results?: BossJob[]; error?: string; meta?: { page?: number; hasNext?: boolean } };
      if (!response.ok) {
        setMessage(`${data.error || "BOSS 只读搜索暂不可用。"}${results.length ? " 已保留上一轮搜索结果。" : ""}`);
        refreshStatus();
        return;
      }
      const next = data.results ?? [];
      if (pageNumber > 1 && hasRepeatedSearchResults(results, next)) {
        setHasNext(false);
        setMessage("平台未返回不同的下一页职位，已停止继续翻页。请稍后重试或在专用 Chrome 中手动查看结果。");
        return;
      }
      setResults(next);
      setPage(data.meta?.page ?? pageNumber);
      setHasNext(Boolean(data.meta?.hasNext));
      setConfigured(true);
      setRecoveryAction("本次搜索已完成。请选择职位，JobPilot AI 会读取完整 JD 并进入正式评分。" );
      const completedMessage = `第 ${data.meta?.page ?? pageNumber} 页找到 ${next.length} 个职位，已按你的画像完成初筛提示。请选择值得继续的职位，再读取完整 JD 进入正式评分。`;
      setMessage(completedMessage);
      const now = new Date().toISOString();
      setVerifiedAt(now);
      void savePortalSearchSession({ portal: "boss", query, filters: { city }, results: next, message: completedMessage, completedAt: now, verifiedAt: now }).catch(() => undefined);
    } catch {
      setMessage(`专用 Chrome 或网络暂不可用，请稍后重试或手工导入 JD。${results.length ? " 已保留上一轮搜索结果。" : ""}`);
    } finally {
      setLoading(false);
    }
  }

  async function importDetail(job: BossJob) {
    setLoadingDetail(job.url);
    setMessage("正在读取该职位公开可见的 JD 文本。请勿操作专用 Chrome，读取完成后会返回 JD 工作区。");
    try {
      const response = await fetch("/api/boss/detail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: job.url }) });
      const data = await response.json() as { title?: string; description?: string; url?: string; sourceUrl?: string; error?: string };
      if (!response.ok || !data.description) {
        setMessage(data.error || "无法读取详情，请在官方页面复制或上传 JD。");
        return;
      }
      onImport({ title: data.title || job.title, company: job.company, location: job.location, salary: job.salary, sourceUrl: data.sourceUrl || data.url || job.url, description: data.description });
    } catch {
      setMessage("无法读取详情，请在官方页面复制或上传 JD。");
    } finally {
      setLoadingDetail(null);
    }
  }

  function changePage(nextPage: number) {
    if (nextPage < 1 || loading) return;
    void searchPage(nextPage);
  }

  async function openOfficial(job: BossJob) {
    setMessage("正在专用 Chrome 中打开职位页面…");
    try {
      const response = await fetch("/api/boss/browser", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: job.url }) });
      const data = await response.json() as { message?: string; error?: string };
      setMessage(data.message || data.error || "已在专用 Chrome 打开职位页面。");
    } catch { setMessage("无法在专用 Chrome 打开职位页面，请稍后重试。"); }
  }

  return <>
    <header className="topbar"><div><div className="eyebrow">BOSS 直聘专用 Chrome 只读搜索</div><h1>使用 JobPilot AI 打开的专用 Chrome，<br />只读获取职位信息。</h1><p>登录仅在独立 Chrome 用户目录内完成；应用不读取 Cookie、不自动沟通、不自动投递，也不绕过安全验证。</p></div><div className="status"><span className="dot" />{configured === null ? "正在检查专用 Chrome" : configured ? "专用 Chrome 会话已就绪" : "需要在专用 Chrome 登录"}</div></header>
    {configured === false && <div className="warning">{recoveryAction || "请打开专用 Chrome，在 BOSS 直聘完成登录后刷新本页。"}{diagnosticCode && <small>诊断码：{diagnosticCode}</small>}</div>}
    <section className="card"><div className="card-head"><h2>浏览器操作说明</h2><span>请先阅读</span></div><ul className="plain-list"><li>点击“打开专用 Chrome”后，浏览器会最小化启动。请手动恢复该窗口，自行登录、扫码或完成安全验证；JobPilot AI 不会读取或保存账号、Cookie、密码和验证码。</li><li>登录状态由专用 Chrome 的独立本地用户目录保存，后续职位搜索与在线复核可复用该会话；JobPilot AI 不会读取、导出或备份其中的登录信息。</li><li>登录成功并点击“刷新登录状态”后，搜索和读取职位详情期间将由 JobPilot AI 自动操作该专用 Chrome。</li><li>自动操作期间请勿点击、输入、切换或关闭专用 Chrome 的 BOSS 标签；操作完成后页面会提示你继续处理职位。</li><li>如遇平台安全验证，JobPilot AI 会立即停止自动操作，改由你在 Chrome 中人工完成验证后再重试。</li></ul></section>
    <form className="card form-card" onSubmit={search}><p className="settings-help">已从可信画像预填：{plan.city || "城市待补充"}；薪资、工作制、驻场与排除词由候选库复核，BOSS 搜索接口不会把它们伪装成已筛选。</p><div className="form-grid"><div className="field"><label htmlFor="boss-query">关键词</label><input id="boss-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例如：AI 产品经理" required /></div><div className="field"><label htmlFor="boss-city">城市</label><input id="boss-city" list="boss-city-options" value={city} onChange={(event) => setCity(event.target.value)} placeholder="输入或选择城市，例如：佛山" required /><datalist id="boss-city-options">{portalCityNames("boss").map((name) => <option key={name} value={name} />)}</datalist></div></div><p className="settings-help form-grid-note">可直接输入任意城市；系统会在后台解析对应门户参数。若暂未识别该城市，会明确提示，不会误用其他城市搜索。</p><div className="form-actions"><button className="primary" disabled={!configured || loading}>{loading ? "搜索中…" : "搜索 BOSS 职位"}</button><button className="secondary" type="button" disabled={launching} onClick={() => void launchBrowser()}>{launching ? "正在打开 Chrome…" : "打开专用 Chrome"}</button><button className="secondary" type="button" onClick={() => refreshStatus()}>刷新登录状态</button></div></form>
    {message && <div className="callout">{message}</div>}
    {results.length > 0 && <SearchPagination page={page} hasNext={hasNext} loading={loading} onPageChange={changePage} />}
    <section className="grid">{results.map((job) => { const recommendation = recommendJobSummary(job, profile); return <article className="card" key={job.id || job.url}><div className="card-head"><h2>{job.title}</h2><span>{job.salary || "薪资待确认"}</span></div><p>{job.company || "公司待确认"} · {job.location || "地点待确认"}</p>{(job.exp || job.edu) && <p className="settings-help">{[job.exp, job.edu].filter(Boolean).join(" · ")}</p>}<p className="settings-help"><strong>{recommendation.level}</strong>：{recommendation.reasons.join("；")}</p><div className="form-actions"><button className="secondary" type="button" onClick={() => void openOfficial(job)}>在专用 Chrome 打开职位页</button><button className="primary" disabled={loadingDetail === job.url} onClick={() => void importDetail(job)}>{loadingDetail === job.url ? "读取完整 JD 中…" : "选择并进入正式评分"}</button></div></article>; })}</section>
    {results.length > 0 && <SearchPagination page={page} hasNext={hasNext} loading={loading} onPageChange={changePage} />}
  </>;
}
