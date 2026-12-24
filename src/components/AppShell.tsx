"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountProvider, useAccount } from "./account";
import { Icons, type IconName } from "./icons";
import Search from "./Search";
import { ToastProvider } from "./Toast";
import { applyPrefs, readPrefs, savePrefs, usePrefs } from "@/lib/prefs";

const GROUPS: { title: string; links: [string, string, IconName][] }[] = [
  { title: "Main", links: [["Dashboard", "/", "home"], ["Play Chess", "/play", "play"], ["My Games", "/games", "games"]] },
  { title: "Analysis", links: [["Game Review", "/review", "review"], ["Position Analysis", "/analysis", "position"], ["Performance", "/stats", "stats"]] },
  { title: "Training", links: [["Personalized Training", "/training", "target"], ["Tactics", "/tactics", "puzzle"], ["Openings", "/openings", "openings"], ["Endgames", "/endgames", "endgames"], ["Lessons", "/lessons", "learn"]] },
  { title: "Account", links: [["Profile", "/profile", "profile"], ["Settings", "/settings", "gear"]] },
];

const MOBILE: [string, string, IconName][] = [["Home", "/", "home"], ["Play", "/play", "play"], ["Review", "/review", "review"], ["Train", "/training", "target"]];

function Logo({ mini }: { mini?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-1.5" aria-label="KnightPath home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/pieces/neo/wN.svg" alt="" className="w-9 h-9 shrink-0" />
      {!mini && <span className="text-[21px] font-black tracking-tight text-white">Knight<span className="text-[#d9b45a]">Path</span></span>}
    </Link>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { user, syncing } = useAccount();
  const prefs = usePrefs();
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const [wasAt, setWasAt] = useState(path);
  const mini = prefs.sidebar === "mini";

  // Close the drawer whenever the route changes.
  if (wasAt !== path) {
    setWasAt(path);
    setDrawer(false);
  }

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

  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`) || (href === "/tactics" && path === "/rush"));
  const nav = (collapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2 pb-2" aria-label="Main navigation">
      {GROUPS.map((group) => (
        <div key={group.title} className="mt-3 first:mt-0">
          {collapsed ? <hr className="border-white/10 mx-2 mb-2" /> : <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-[#6b7590]">{group.title}</p>}
          {group.links.map(([label, href, icon]) => (
            <Link key={href} href={href} title={collapsed ? label : undefined} aria-label={label} aria-current={active(href) ? "page" : undefined} onClick={() => setDrawer(false)} className={`relative flex items-center gap-3 rounded-lg px-3 py-[7px] text-sm font-bold transition-colors ${collapsed ? "justify-center" : ""} ${active(href) ? "bg-[#d9b45a]/15 text-[#ecd08a]" : "text-[#aab3c7] hover:bg-white/5 hover:text-white"}`}>
              {active(href) && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-[#d9b45a]" />}
              {Icons[icon](20)}
              {!collapsed && <span className="truncate">{label}</span>}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );

  const footer = (collapsed: boolean) => (
    <div className="border-t border-white/10 p-2 text-[#8b94a9]">
      <Link href="/profile" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-bold text-[#d5dae6] hover:bg-white/5">
        {user?.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="" className="w-7 h-7 rounded shrink-0" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <span className="w-7 h-7 rounded bg-white/90 p-0.5 shrink-0"><img src="/pieces/neo/bP.svg" alt="" /></span>
        )}
        {!collapsed && <span className="truncate">{user?.chesscomUsername ?? user?.name ?? "Guest"}</span>}
        {syncing && !collapsed && <span className="ml-auto w-3 h-3 rounded-full border-2 border-[#d9b45a] border-t-transparent animate-spin" aria-label="Syncing" />}
      </Link>
      <div className={`flex gap-1 pt-1 ${collapsed ? "flex-col items-center" : "justify-between"}`}>
        <button className="p-2 rounded hover:text-white hover:bg-white/5" onClick={() => setSearch(true)} aria-label="Search" title="Search (Ctrl+K)">{Icons.search(18)}</button>
        <Link href="/connect" className="p-2 rounded hover:text-white hover:bg-white/5" aria-label="Connect Chess.com" title="Connect Chess.com">{Icons.link(18)}</Link>
        <button className="p-2 rounded hover:text-white hover:bg-white/5" aria-label="Toggle sound" onClick={() => savePrefs({ sound: !prefs.sound })}>{prefs.sound ? Icons.sound(18) : Icons.mute(18)}</button>
        <button className="p-2 rounded hover:text-white hover:bg-white/5" aria-label="Toggle light or dark" onClick={() => savePrefs({ theme: prefs.theme === "light" ? "navy" : "light" })}>{Icons.moon(18)}</button>
        <button className="hidden lg:block p-2 rounded hover:text-white hover:bg-white/5" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => savePrefs({ sidebar: collapsed ? "open" : "mini" })}>
          <span className={`block transition-transform ${collapsed ? "rotate-180" : ""}`}>{Icons.collapse(18)}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <header className="lg:hidden sticky top-0 z-40 flex items-center justify-between bg-sidebar px-3 py-2">
        <Logo />
        <div className="flex text-white">
          <button className="p-2" onClick={() => setSearch(true)} aria-label="Search">{Icons.search(22)}</button>
          <button className="p-2" onClick={() => setDrawer(true)} aria-label="Open menu">{Icons.menu(22)}</button>
        </div>
      </header>
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/60 fade-in" onClick={() => setDrawer(false)} />
          <aside className="absolute right-0 top-0 bottom-0 flex w-64 flex-col bg-sidebar page-enter">
            <div className="flex justify-between items-center p-3"><Logo /><button className="text-white p-2" onClick={() => setDrawer(false)} aria-label="Close menu">✕</button></div>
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
      <main className="flex-1 min-w-0 px-2 py-2 pb-20 sm:px-4 lg:py-3 lg:pb-3">
        <div className="mx-auto max-w-[1500px]">{children}</div>
      </main>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 bg-sidebar border-t border-white/10" aria-label="Quick navigation">
        {MOBILE.map(([label, href, icon]) => (
          <Link key={href} href={href} className={`flex flex-col items-center gap-0.5 py-1.5 text-[11px] font-bold ${active(href) ? "text-[#ecd08a]" : "text-[#8b94a9]"}`}>{Icons[icon](21)}{label}</Link>
        ))}
        <button onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-1.5 text-[11px] font-bold text-[#8b94a9]">{Icons.menu(21)}More</button>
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
