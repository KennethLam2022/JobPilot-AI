"use client";

import { FormEvent, useEffect, useState } from "react";
import type { CandidateProfile } from "@/lib/domain";
import { createSearchPlan } from "@/lib/search-strategy";
import { loadPortalSearchSession, savePortalSearchSession } from "@/lib/storage";
import { SearchPagination } from "@/components/search-pagination";
import { hasRepeatedSearchResults } from "@/lib/search-pagination";

type LinkedinJob = { id: string; title: string; company?: string; location?: string; date?: string; url: string };
type ImportedJob = { title: string; company: string; location: string; salary: string; sourceUrl: string; description?: string };
type Props = { profile: CandidateProfile; onImport: (job: ImportedJob) => void };

export function LinkedinSearch({ profile, onImport }: Props) {
  const [environmentProxy, setEnvironmentProxy] = useState<boolean | null>(null);
  const [proxy, setProxy] = useState("");
  const [pacUrl, setPacUrl] = useState("");
  const [detectingProxy, setDetectingProxy] = useState(false);
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("Guangzhou, Guangdong, China");
  const [jobage, setJobage] = useState("30");
  const [remote, setRemote] = useState("");
  const [results, setResults] = useState<LinkedinJob[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null);
  const plan = createSearchPlan(profile);

  useEffect(() => {
    if (!query && plan.keyword) setQuery(plan.keyword);
    if (plan.city && location === "Guangzhou, Guangdong, China") setLocation(`${plan.city}, China`);
    if (plan.workMode && !remote) setRemote(plan.workMode.includes("远程") ? "remote" : plan.workMode.includes("混合") ? "hybrid" : plan.workMode.includes("现场") ? "onsite" : "");
  }, [location, plan.city, plan.keyword, plan.workMode, query, remote]);

  useEffect(() => {
    fetch("/api/linkedin/status")
      .then((response) => response.json())
      .then((data: { configured?: boolean }) => setEnvironmentProxy(Boolean(data.configured)))
      .catch(() => setEnvironmentProxy(false));
  }, []);

  useEffect(() => {
    let active = true;
    void loadPortalSearchSession("linkedin").then((session) => {
      if (!active || !session) return;
      setQuery(session.query);
      setLocation(session.filters.location || "Guangzhou, Guangdong, China");
      setJobage(session.filters.jobage || "30");
      setRemote(session.filters.remote || "");
      setResults(session.results as LinkedinJob[]);
      setMessage(session.message || `已恢复 ${session.results.length} 个最近搜索结果。`);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function discoverProxy() {
    setDetectingProxy(true);
    setMessage("正在检测本机 PAC，并验证 LinkedIn 连通性…");
    try {
      const response = await fetch("/api/linkedin/proxy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pacUrl.trim() ? { pacUrl } : { auto: true }) });
      const data = await response.json() as { proxy?: string; error?: string; linkedinReachable?: boolean };
      if (!response.ok || !data.proxy) { setMessage(data.error || "没有发现可用代理。"); return; }
      setProxy(data.proxy);
      setEnvironmentProxy(true);
      setMessage(data.linkedinReachable === false ? "代理已发现，境外网络可用；LinkedIn 当前未在超时内响应，仍可尝试搜索或改用专用 Chrome 手动打开职位页。" : "代理已发现并验证。本次会话会使用它访问 LinkedIn，不会保存代理地址。");
    } catch { setMessage("代理检测失败，请确认 PAC 地址可在本机访问。"); }
    finally { setDetectingProxy(false); }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await searchPage(1);
  }

  async function searchPage(pageNumber: number) {
    setLoading(true);
    setMessage("正在通过当前会话代理读取 LinkedIn 公开职位…");
    try {
      const response = await fetch("/api/linkedin/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, location, jobage: Number(jobage) || undefined, remote: remote || undefined, page: pageNumber, limit: 10, proxy: proxy || undefined }) });
      const data = await response.json() as { results?: LinkedinJob[]; error?: string; meta?: { page?: number; hasNext?: boolean } };
      if (!response.ok) { setMessage(`${data.error || "LinkedIn 搜索暂不可用。"}${results.length ? " 已保留上一轮搜索结果。" : ""}`); return; }
      const next = data.results ?? [];
      if (pageNumber > 1 && hasRepeatedSearchResults(results, next)) {
        setHasNext(false);
        setMessage("LinkedIn 未返回不同的下一页职位，已停止继续翻页。请检查代理后重试。");
        return;
      }
      setResults(next);
      setPage(data.meta?.page ?? pageNumber);
      setHasNext(Boolean(data.meta?.hasNext));
      const completedMessage = `第 ${data.meta?.page ?? pageNumber} 页找到 ${next.length} 个公开职位。读取详情后可带入 JD 工作区。`;
      setMessage(completedMessage);
      void savePortalSearchSession({ portal: "linkedin", query, filters: { location, jobage, remote }, results: next, message: completedMessage, completedAt: new Date().toISOString() }).catch(() => undefined);
    } catch { setMessage(`LinkedIn 搜索暂不可用，请检查代理连通性或稍后低频重试。${results.length ? " 已保留上一轮搜索结果。" : ""}`); }
    finally { setLoading(false); }
  }

  function changePage(nextPage: number) {
    if (nextPage < 1 || loading) return;
    void searchPage(nextPage);
  }

  async function importDetail(job: LinkedinJob) {
    setLoadingDetail(job.id);
    setMessage("正在读取该职位公开详情…");
    try {
      const response = await fetch("/api/linkedin/detail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: job.id || job.url, proxy: proxy || undefined }) });
      const data = await response.json() as { title?: string; company?: string; location?: string; description?: string; sourceUrl?: string; error?: string };
      if (!response.ok || !data.description) { setMessage(data.error || "无法读取详情，请打开官方页面后手工导入 JD。"); return; }
      onImport({ title: data.title || job.title, company: data.company || job.company || "", location: data.location || job.location || "", salary: "", sourceUrl: data.sourceUrl || job.url, description: data.description });
    } catch { setMessage("无法读取详情，请打开官方页面后手工导入 JD。"); }
    finally { setLoadingDetail(null); }
  }

  return <>
    <header className="topbar"><div><div className="eyebrow">LinkedIn 公开职位只读搜索</div><h1>使用当前会话代理，<br />不需要 LinkedIn 凭据。</h1><p>只读取公开职位页。代理仅用于本次请求，不保存到浏览器本地数据、备份或日志；请保持低频使用。</p></div><div className="status"><span className="dot" />{environmentProxy === null ? "检查代理中" : environmentProxy ? "代理已验证" : "等待本次会话代理"}</div></header>
    <section className="card form-card"><div className="card-head"><h2>代理与搜索条件</h2><span>公开职位 · 低频使用</span></div><p className="settings-help">已从可信画像预填关键词、地点和可识别的办公方式。薪资与排除词不一定能被 LinkedIn 公开搜索可靠支持，仍会在候选库复核。</p>
      <div className="field full"><label htmlFor="linkedin-pac">本机 PAC 地址（可选）</label><div className="form-actions"><input id="linkedin-pac" value={pacUrl} onChange={(event) => setPacUrl(event.target.value)} placeholder="留空则自动探测 7897、7890、1080、10809" /><button className="secondary" type="button" disabled={detectingProxy} onClick={() => void discoverProxy()}>{detectingProxy ? "检测中…" : "我已打开代理，自动检测"}</button></div><small>只读取本机 PAC；留空时只探测本机常见代理端口，不读取账号、Cookie 或密码。</small></div>
      <form onSubmit={search}><div className="form-grid"><div className="field full"><label htmlFor="linkedin-proxy">本次会话代理地址（可选）</label><input id="linkedin-proxy" type="password" autoComplete="off" value={proxy} onChange={(event) => setProxy(event.target.value)} placeholder="自动检测后填入；也可手动填写 http://127.0.0.1:7897" /><small>仅保存在当前页面内存，刷新后清除。</small></div><div className="field"><label htmlFor="linkedin-query">关键词</label><input id="linkedin-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="例如：AI Product Manager" /></div><div className="field"><label htmlFor="linkedin-location">地点</label><input id="linkedin-location" value={location} onChange={(event) => setLocation(event.target.value)} required /></div><div className="field"><label htmlFor="linkedin-age">发布时间</label><select id="linkedin-age" value={jobage} onChange={(event) => setJobage(event.target.value)}><option value="">不限</option><option value="1">1 天内</option><option value="7">7 天内</option><option value="14">14 天内</option><option value="30">30 天内</option></select></div><div className="field"><label htmlFor="linkedin-remote">办公方式</label><select id="linkedin-remote" value={remote} onChange={(event) => setRemote(event.target.value)}><option value="">不限</option><option value="remote">远程</option><option value="hybrid">混合</option><option value="onsite">现场</option></select></div></div><div className="form-actions"><button className="primary" disabled={loading}>{loading ? "搜索中…" : "搜索 LinkedIn 公开职位"}</button></div></form>
    </section>
    {message && <div className="callout">{message}</div>}
    {results.length > 0 && <SearchPagination page={page} hasNext={hasNext} loading={loading} onPageChange={changePage} />}
    <section className="grid">{results.map((job) => <article className="card" key={job.id || job.url}><div className="card-head"><h2>{job.title}</h2><span>{job.date || "发布时间待确认"}</span></div><p>{job.company || "公司待确认"} · {job.location || "地点待确认"}</p><div className="form-actions"><a className="secondary link-button" href={job.url} target="_blank" rel="noreferrer">打开 LinkedIn 职位页</a><button className="primary" disabled={loadingDetail === job.id} onClick={() => void importDetail(job)}>{loadingDetail === job.id ? "读取详情中…" : "读取详情并带入 JD"}</button></div></article>)}</section>
    {results.length > 0 && <SearchPagination page={page} hasNext={hasNext} loading={loading} onPageChange={changePage} />}
  </>;
}
