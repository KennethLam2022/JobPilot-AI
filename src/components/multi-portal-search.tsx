"use client";

import { FormEvent, useEffect, useState } from "react";
import { createJob, createTaskRun, transitionTaskRun } from "@/lib/domain";
import { createAnalysisSnapshot } from "@/lib/analysis";
import { loadTaskRuns, loadWorkspaceData, saveJobs, saveTaskRuns } from "@/lib/storage";
import { PortalId, runSequentialPortalSearch } from "@/lib/portal-orchestrator";
import { CandidateProfile } from "@/lib/domain";
import { createSearchPlan, portalCityCode } from "@/lib/search-strategy";

type Listing = { title?: string; company?: string; location?: string; salary?: string; url?: string; sourceUrl?: string; description?: string };
const endpoints: Record<PortalId, { url: string; cityCode: string; source: string }> = { liepin: { url: "/api/liepin/search", cityCode: "050020", source: "猎聘" }, boss: { url: "/api/boss/search", cityCode: "101280100", source: "BOSS 直聘" }, "51job": { url: "/api/51job/search", cityCode: "030200", source: "51job" }, zhilian: { url: "/api/zhilian/search", cityCode: "763", source: "智联招聘" }, linkedin: { url: "/api/linkedin/search", cityCode: "广州", source: "LinkedIn" } };

type Props = { profile: CandidateProfile; onImported?: (job: ReturnType<typeof createJob>) => void };

export function MultiPortalSearch({ profile, onImported }: Props) {
  const [keyword, setKeyword] = useState("");
  const [selected, setSelected] = useState<PortalId[]>(["liepin", "boss", "51job", "zhilian", "linkedin"]);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Array<{ portal: PortalId; listings: Listing[]; error?: string }>>([]);
  const [message, setMessage] = useState("");
  const [controller, setController] = useState<AbortController | null>(null);
  const [restoredRetry, setRestoredRetry] = useState(false);
  const plan = createSearchPlan(profile);

  useEffect(() => { if (!keyword && plan.keyword) setKeyword(plan.keyword); }, [keyword, plan.keyword]);

  useEffect(() => { void loadTaskRuns().then((tasks) => { const retry = tasks.find((task) => task.type === "portal_search" && task.status === "queued" && task.input?.keyword); if (retry) { setKeyword(retry.input!.keyword!); setSelected((retry.input!.portals ?? []).filter((portal): portal is PortalId => portal in endpoints)); setMessage("已恢复一条待重试搜索任务，请确认条件后开始执行。"); } }).catch(() => undefined); }, []);

  useEffect(() => {
    void loadTaskRuns().then((tasks) => {
      if (tasks.some((task) => task.type === "portal_search" && task.status === "queued" && task.input?.keyword)) setRestoredRetry(true);
    }).catch(() => undefined);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault(); if (!keyword.trim()) return;
    setRunning(true); setResults([]); setMessage(restoredRetry ? "已确认重试，正在按用户确认的条件执行。" : ""); setRestoredRetry(false); const aborter = new AbortController(); setController(aborter);
    const task = createTaskRun("portal_search", `门户：${selected.join(",")}；关键词：${keyword}`, undefined, { keyword: keyword.trim(), portals: selected }); const previous = await loadTaskRuns(); await saveTaskRuns([transitionTaskRun(task, "running"), ...previous]);
    const output = await runSequentialPortalSearch(selected, { keyword }, async (portal) => {
      const cityCode = portal === "linkedin" ? (plan.city || endpoints[portal].cityCode) : (portalCityCode(portal, plan.city) || endpoints[portal].cityCode);
      const response = await fetch(endpoints[portal].url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: keyword.trim(), cityCode, location: plan.city || undefined, limit: 10 }) });
      const data = await response.json() as { results?: Listing[]; error?: string };
      if (!response.ok) throw new Error(data.error || "平台搜索失败");
      return data.results ?? [];
    }, aborter.signal);
    await saveTaskRuns([transitionTaskRun(task, aborter.signal.aborted ? "cancelled" : "succeeded"), ...previous]);
    setResults(output.map((item) => ({ portal: item.portal, listings: item.results, error: item.error })));
    setRunning(false); setController(null);
  }

  async function importListing(portal: PortalId, listing: Listing) {
    const title = listing.title?.trim() || keyword.trim();
    const sourceUrl = listing.sourceUrl || listing.url || "";
    const workspace = await loadWorkspaceData();
    if (sourceUrl && workspace.jobs.some((job) => job.sourceUrl === sourceUrl)) { setMessage("该职位已在候选库中。" ); return; }
    const job = createJob({ title, company: listing.company?.trim() || "", source: endpoints[portal].source, sourceUrl, location: listing.location?.trim() || "", salary: listing.salary?.trim() || "", workMode: "", description: listing.description?.trim() || "" });
    const snapshot = createAnalysisSnapshot(job, workspace.profile);
    const screened = { ...job, score: snapshot.score, gaps: snapshot.gaps, redFlags: snapshot.redFlags, analysisHistory: [snapshot], lifecycle: "analyzed" as const };
    await saveJobs([screened, ...workspace.jobs]);
    onImported?.(screened);
    window.dispatchEvent(new CustomEvent("jobpilot:job-imported", { detail: screened }));
    setMessage("职位已加入候选库，并完成本地初筛。请打开职位详情补充 JD 后，再由用户确认是否进行深度分析。");
  }

  return <section className="card form-card"><div className="card-head"><h2>跨平台批量只读搜索</h2><span>顺序执行，单站失败不阻断</span></div><p className="settings-help">画像策略：{plan.city || "城市待补充"} · {plan.salary || "薪资待补充"}。实际仅将关键词与门户支持的城市条件发送到各平台；其他条件用于候选库人工复核。</p><form onSubmit={submit}><div className="field"><label>职位关键词</label><input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="例如：AI 产品经理" /></div><div className="filter-row">{(Object.keys(endpoints) as PortalId[]).map((portal) => <label key={portal} className="filter"><input type="checkbox" checked={selected.includes(portal)} onChange={() => setSelected((current) => current.includes(portal) ? current.filter((item) => item !== portal) : [...current, portal])} /> {portal}</label>)}</div><div className="form-actions"><button className="primary" disabled={running || !selected.length}>{running ? "正在顺序搜索…" : "开始批量搜索"}</button>{running && <button className="secondary" type="button" onClick={() => controller?.abort()}>取消</button>}</div></form>{plan.notes.map((note) => <p className="settings-help" key={note}>{note}</p>)}{message && <p className="connection-result success">{message}</p>}{results.map((group) => <section key={group.portal} className="feedback"><h3>{group.portal}</h3>{group.error ? <p>{group.error}</p> : group.listings.length ? <ul className="plain-list">{group.listings.map((item, index) => <li key={`${group.portal}-${index}`}><strong>{item.title || "职位名称待确认"}</strong> · {item.company || "公司待确认"} · {item.salary || "薪资待确认"}<button className="text-button" type="button" onClick={() => void importListing(group.portal, item)}>加入候选库</button></li>)}</ul> : <p>未返回职位结果。</p>}</section>)}<p className="settings-help">加入候选库后仍需查看详情、补全 JD 并由用户确认后评分；不会自动投递或读取平台凭据。</p></section>;
}
