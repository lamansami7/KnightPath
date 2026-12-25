"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountProvider, useAccount } from "./account";
import { Icons, type IconName } from "./icons";
import Search from "./Search";
import { ToastProvider } from "./Toast";
import { useDialogFocus } from "./useDialogFocus";
import { applyPrefs, readPrefs, savePrefs, usePrefs } from "@/lib/prefs";

const GROUPS: { title: string; links: [string, string, IconName][] }[] = [
  { title: "Main", links: [["Dashboard", "/", "home"], ["Play Chess", "/play", "play"], ["My Games", "/games", "games"]] },
  { title: "Analysis", links: [["Game Review", "/review", "review"], ["Position Analysis", "/analysis", "position"], ["Performance", "/stats", "stats"]] },
  { title: "Training", links: [["Personalized Training", "/training", "target"], ["Tactics", "/tactics", "puzzle"], ["Puzzle Rush", "/rush", "puzzle"], ["Openings", "/openings", "openings"], ["Endgames", "/endgames", "endgames"], ["Lessons", "/lessons", "learn"]] },
  { title: "Account", links: [["Profile", "/profile", "profile"], ["Settings", "/settings", "gear"]] },
];

const MOBILE: [string, string, IconName][] = [["Home", "/", "home"], ["Play", "/play", "play"], ["Review", "/review", "review"], ["Train", "/training", "target"]];

function Logo({ mini }: { mini?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-1.5 rounded-lg" aria-label="KnightPath home">
      {/* suppressHydrationWarning: image-handling browser extensions (e.g. Retrivr)
          inject attributes such as `rtrvr-ls` into <img> elements before hydration,
          which React reports as a mismatch. Verified not an app defect — see
          docs/hydration-investigation.md. Scoped to this element only. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/pieces/neo/wN.svg" alt="" className="w-9 h-9 shrink-0" suppressHydrationWarning />
      {!mini && <span className="text-[21px] font-black tracking-tight text-sidebar-ink">Knight<span className="text-sidebar-active">Path</span></span>}
    </Link>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { user, syncing } = useAccount();
  const prefs = usePrefs();
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const mini = prefs.sidebar === "mini";
  const drawerRef = useDialogFocus<HTMLElement>(drawer, () => setDrawer(false));

  useEffect(() => setDrawer(false), [path]);
  useEffect(() => applyPrefs(readPrefs()), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((s) => !s);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const active = (href: string) => href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  const nav = (collapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2 pb-2" aria-label="Main navigation">
      {GROUPS.map((group) => (
        <div key={group.title} className="mt-3 first:mt-0">
          {collapsed ? <hr className="border-sidebar-line mx-2 mb-2" /> : <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-sidebar-faint">{group.title}</p>}
          {group.links.map(([label, href, icon]) => (
            <Link key={href} href={href} title={collapsed ? label : undefined} aria-label={label} aria-current={active(href) ? "page" : undefined} onClick={() => setDrawer(false)} className={`relative flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-bold transition-colors ${collapsed ? "justify-center" : ""} ${active(href) ? "bg-sidebar-active/15 text-sidebar-active" : "text-sidebar-muted hover:bg-white/5 hover:text-sidebar-ink"}`}>
              {active(href) && <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-sidebar-active" />}
              {Icons[icon](20)}
              {!collapsed && <span className="min-w-0 leading-snug">{label}</span>}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );

  const footer = (collapsed: boolean) => (
    <div className="border-t border-sidebar-line p-2 text-sidebar-faint">
      <Link href="/profile" className="flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-bold text-sidebar-ink hover:bg-white/5" aria-current={path === "/profile" ? "page" : undefined}>
        {user?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="" className="w-7 h-7 rounded shrink-0" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <span className="w-7 h-7 rounded bg-white/90 p-0.5 shrink-0"><img src="/pieces/neo/bP.svg" alt="" /></span>
        )}
        {!collapsed && <span className="truncate">{user?.chesscomUsername ?? user?.name ?? "Guest"}</span>}
        {syncing && !collapsed && <span className="ml-auto w-3 h-3 rounded-full border-2 border-sidebar-active border-t-transparent animate-spin" role="status" aria-label="Syncing" />}
      </Link>
      <div className={`flex gap-1 pt-1 ${collapsed ? "flex-col items-center" : "justify-between"}`}>
        <button type="button" className="min-w-10 min-h-10 p-2 rounded-lg hover:text-sidebar-ink hover:bg-white/5" onClick={() => setSearch(true)} aria-label="Search" title="Search (Ctrl+K)">{Icons.search(18)}</button>
        <Link href="/connect" className="min-w-10 min-h-10 inline-flex items-center justify-center p-2 rounded-lg hover:text-sidebar-ink hover:bg-white/5" aria-label="Connect Chess.com" title="Connect Chess.com">{Icons.link(18)}</Link>
        <button type="button" className="min-w-10 min-h-10 p-2 rounded-lg hover:text-sidebar-ink hover:bg-white/5" aria-label={prefs.sound ? "Mute sounds" : "Enable sounds"} aria-pressed={prefs.sound} onClick={() => savePrefs({ sound: !prefs.sound })}>{prefs.sound ? Icons.sound(18) : Icons.mute(18)}</button>
        <button type="button" className="min-w-10 min-h-10 p-2 rounded-lg hover:text-sidebar-ink hover:bg-white/5" aria-label={prefs.theme === "light" ? "Use dark theme" : "Use light theme"} aria-pressed={prefs.theme === "light"} onClick={() => savePrefs({ theme: prefs.theme === "light" ? "navy" : "light" })}>{prefs.theme === "light" ? Icons.sun(18) : Icons.moon(18)}</button>
        <button type="button" className="hidden lg:block min-w-10 min-h-10 p-2 rounded-lg hover:text-sidebar-ink hover:bg-white/5" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={() => savePrefs({ sidebar: collapsed ? "open" : "mini" })}>
          <span className={`block transition-transform ${collapsed ? "rotate-180" : ""}`}>{Icons.collapse(18)}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <header className="lg:hidden sticky top-0 z-40 flex items-center justify-between bg-sidebar px-3 py-2 text-sidebar-ink">
        <Logo />
        <div className="flex text-sidebar-ink">
          <button type="button" className="min-w-11 min-h-11 p-2 rounded-lg" onClick={() => setSearch(true)} aria-label="Search">{Icons.search(22)}</button>
          <button type="button" className="min-w-11 min-h-11 p-2 rounded-lg" onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer} aria-controls="mobile-navigation">{Icons.menu(22)}</button>
        </div>
      </header>
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50" role="presentation">
          <div className="absolute inset-0 bg-black/60 fade-in" onClick={() => setDrawer(false)} aria-hidden="true" />
          <aside ref={drawerRef} id="mobile-navigation" role="dialog" aria-modal="true" aria-label="Navigation menu" tabIndex={-1} className="absolute right-0 top-0 bottom-0 flex w-72 max-w-[85vw] flex-col bg-sidebar page-enter text-sidebar-ink">
            <div className="flex justify-between items-center gap-2 p-3"><Logo /><button type="button" data-autofocus className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg text-sidebar-ink hover:bg-white/5" onClick={() => setDrawer(false)} aria-label="Close menu">✕</button></div>
            {nav(false)}
            {footer(false)}
          </aside>
        </div>
      )}
      <aside className={`hidden lg:flex sticky top-0 h-screen shrink-0 flex-col bg-sidebar transition-[width] duration-200 ${mini ? "w-[68px]" : "w-56"}`}>
        <div className={`py-3 ${mini ? "flex justify-center" : "px-4"}`}><Logo mini={mini} /></div>
        {nav(mini)}
        {footer(mini)}
      </aside>
      <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 px-2 py-2 pb-20 sm:px-4 lg:py-3 lg:pb-3">
        <div className="mx-auto max-w-[1500px]">{children}</div>
      </main>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 bg-sidebar border-t border-sidebar-line" aria-label="Quick navigation">
        {MOBILE.map(([label, href, icon]) => (
          <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold ${active(href) ? "text-sidebar-active" : "text-sidebar-faint"}`}>{Icons[icon](21)}{label}</Link>
        ))}
        <button type="button" onClick={() => setDrawer(true)} aria-label="More navigation" aria-expanded={drawer} aria-controls="mobile-navigation" className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold text-sidebar-faint">{Icons.menu(21)}More</button>
      </nav>
      {search && <Search onClose={() => setSearch(false)} />}
    </div>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <AccountProvider>
      <ToastProvider>
        <Shell>{children}</Shell>
      </ToastProvider>
    </AccountProvider>
  );
}
