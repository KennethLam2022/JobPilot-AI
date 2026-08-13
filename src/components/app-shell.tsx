"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { AppView, navigationItems } from "@/lib/navigation";

type Props = { view: AppView; notice: string; onNavigate: (view: AppView) => void; children: ReactNode };

export function AppShell({ view, notice, onNavigate, children }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const groups = ["核心流程", "辅助工具", "系统"] as const;
  const selectView = (next: AppView) => { onNavigate(next); setMenuOpen(false); };

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menuOpen) return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  return <div className="shell">
    <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark" aria-hidden="true">J</div><div><div className="brand-title"><strong>JobPilot AI</strong><span className="version-badge">v1.0</span></div><span>为求职者打造的 AI 工作台</span></div></div>
      <nav id="primary-navigation" className="nav" aria-label="主导航">{groups.map((group) => {
        const items = navigationItems.filter((item) => item.group === group);
        return <div className="nav-group" key={group}><span className="nav-group-label">{group}</span>{items.map((item) => <button key={item.id} className={view === item.id ? "active" : ""} aria-current={view === item.id ? "page" : undefined} onClick={() => selectView(item.id)}><span className="nav-icon" aria-hidden="true">{item.icon}</span>{item.label}</button>)}</div>;
      })}</nav>
      <div className="sidebar-note"><span className="note-dot" />本地优先，关键操作由你确认<br />不会自动投递或保存平台凭据。</div>
    </aside>
    <div className="mobile-bar"><div className="mobile-brand"><span className="brand-mark" aria-hidden="true">J</span><strong>JobPilot AI</strong><span className="version-badge">v1.0</span></div><button ref={menuButtonRef} className="menu-button" type="button" aria-expanded={menuOpen} aria-controls="primary-navigation" onClick={() => setMenuOpen((current) => !current)}>{menuOpen ? "关闭菜单" : "导航"}</button></div>
    <main className="main">{notice && <div className="notice" role="status">{notice}</div>}{children}</main>
  </div>;
}
