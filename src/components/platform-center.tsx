"use client";

import { useEffect, useState } from "react";
import { getPortalStatus, portals } from "@/lib/platforms";
import { MultiPortalSearch } from "@/components/multi-portal-search";
import { CandidateProfile } from "@/lib/domain";

type Props = { profile: CandidateProfile; onUseSource: (source: string) => void; onBack: () => void; onImported?: (job: import("@/lib/domain").JobWorkspace) => void };
type PortalState = { boss: boolean; job51: boolean; zhilian: boolean; linkedin: boolean };

export function PlatformCenter({ profile, onUseSource, onBack, onImported }: Props) {
  const [state, setState] = useState<PortalState>({ boss: false, job51: false, zhilian: false, linkedin: false });

  useEffect(() => {
    const checks: Array<[keyof PortalState, string]> = [["boss", "/api/boss/status"], ["job51", "/api/51job/status"], ["zhilian", "/api/zhilian/status"], ["linkedin", "/api/linkedin/status"]];
    checks.forEach(([key, url]) => { void fetch(url).then((response) => response.json()).then((data: { configured?: boolean }) => setState((current) => ({ ...current, [key]: Boolean(data.configured) }))).catch(() => undefined); });
  }, []);

  return <>
    <header className="topbar"><div><div className="eyebrow">招聘平台与职位来源</div><h1>选择一个来源，<br />再开始只读搜索。</h1><p>平台登录、扫码、验证码由你在专用 Chrome 中完成；应用只读取搜索和职位详情，不自动投递或沟通。</p></div><button className="secondary" onClick={onBack}>返回工作台</button></header>
    <MultiPortalSearch profile={profile} onImported={onImported} />
    <section className="grid platform-grid">{portals.map((portal) => {
      const status = getPortalStatus(portal, true, [], state.zhilian, state.linkedin, state.boss, state.job51);
      const isManual = portal.id === "manual";
      const action = isManual ? "导入 JD" : portal.id === "liepin" ? "使用公开搜索" : portal.id === "linkedin" ? "前往 LinkedIn 搜索" : "打开只读搜索";
      return <article className="card portal-card" key={portal.id}><div className="card-head"><h2>{portal.name}</h2></div><p className="portal-mode">{portal.mode}</p><p className={`portal-health ${status.health === "ready" || status.health === "always_available" || status.health === "user_confirmed" ? "ready" : "manual"}`}>{status.label}</p><p>{portal.capabilities}</p><p className="settings-help">{portal.note}</p><div className="form-actions"><button className="primary" onClick={() => onUseSource(portal.name)}>{action}</button>{portal.url && <a className="secondary link-button" href={portal.url} target="_blank" rel="noreferrer">官方页面</a>}</div></article>;
    })}</section>
    <details className="portal-safety"><summary>登录与授权说明</summary><ul className="plain-list"><li>不会要求、展示或导出 Cookie、密码、验证码和完整 Token。</li><li>猎聘使用公开职位页面；BOSS、51job、智联的登录、扫码和验证码由用户在专用 Chrome 中完成。</li><li>网络、登录或风控失败时，只提示人工恢复或改用导入 JD，不把失败误判为职位下线。</li></ul></details>
  </>;
}
