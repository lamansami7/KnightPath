"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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

function AppLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { user, syncing, logout } = useAccount();
  const prefs = usePrefs();
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const [wasAt, setWasAt] = useState(path);
  const [brokenAvatar, setBrokenAvatar] = useState(false);
  const mini = prefs.sidebar === "mini";

  // Close the drawer whenever the route changes.
  if (wasAt !== path) {
    setWasAt(path);
    setDrawer(false);
  }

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
      <Link href="/profile" className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-bold text-[#d5dae6] hover:bg-white/5 transition-colors ${collapsed ? "justify-center" : ""}`} title={collapsed ? (user?.username ?? user?.name ?? "Account") : undefined}>
        {user?.avatar && !brokenAvatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="" className="w-7 h-7 rounded shrink-0 object-cover" onError={() => setBrokenAvatar(true)} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <span className="w-7 h-7 rounded bg-panel3 flex items-center justify-center shrink-0 p-0.5"><img src="/pieces/neo/bP.svg" alt="" /></span>
        )}
        {!collapsed && <span className="truncate">{user?.username ?? user?.name ?? "Account"}</span>}
        {syncing && !collapsed && <span className="ml-auto w-3 h-3 rounded-full border-2 border-[#d9b45a] border-t-transparent animate-spin" aria-label="Syncing" />}
      </Link>
      <button
        className={`w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-bold text-[#8b94a9] hover:bg-white/5 hover:text-white transition-colors ${collapsed ? "justify-center" : ""}`}
        title="Log out"
        aria-label="Log out"
        onClick={async () => { await logout(); router.push("/"); }}
      >
        {Icons.logout(18)}
        {!collapsed && <span>Log out</span>}
      </button>
      <div className={`flex gap-1 pt-1 ${collapsed ? "flex-col items-center" : "justify-between"}`}>
        <button className="p-2 rounded-lg hover:text-white hover:bg-white/5 transition-colors" onClick={() => setSearch(true)} aria-label="Search" title="Search (Ctrl+K)">{Icons.search(18)}</button>
        <Link href="/connect" className="p-2 rounded-lg hover:text-white hover:bg-white/5 transition-colors" aria-label="Connect Chess.com" title="Connect Chess.com">{Icons.link(18)}</Link>
        <button className="p-2 rounded-lg hover:text-white hover:bg-white/5 transition-colors" aria-label="Toggle sound" title={prefs.sound ? "Mute sound" : "Enable sound"} onClick={() => savePrefs({ sound: !prefs.sound })}>{prefs.sound ? Icons.sound(18) : Icons.mute(18)}</button>
        <button className="p-2 rounded-lg hover:text-white hover:bg-white/5 transition-colors" aria-label="Toggle light or dark" title="Toggle theme" onClick={() => savePrefs({ theme: prefs.theme === "light" ? "navy" : "light" })}>{Icons.moon(18)}</button>
        <button className="hidden lg:block p-2 rounded-lg hover:text-white hover:bg-white/5 transition-colors" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => savePrefs({ sidebar: collapsed ? "open" : "mini" })}>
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
      <aside className={`hidden lg:flex sticky top-0 h-screen shrink-0 flex-col bg-sidebar border-r border-line transition-[width] duration-200 ${mini ? "w-[68px]" : "w-56"}`}>
        <div className={`py-3.5 ${mini ? "flex justify-center" : "px-4"}`}><Logo mini={mini} /></div>
        {nav(mini)}
        {footer(mini)}
      </aside>
      <main className="flex-1 min-w-0 px-2.5 py-2.5 pb-20 sm:px-5 lg:py-4 lg:pb-4">
        <div className="mx-auto max-w-[1500px]">{children}</div>
      </main>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 bg-sidebar/95 backdrop-blur border-t border-white/10" aria-label="Quick navigation">
        {MOBILE.map(([label, href, icon]) => (
          <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-bold transition-colors ${active(href) ? "text-[#ecd08a]" : "text-[#8b94a9]"}`}>{Icons[icon](20)}{label}</Link>
        ))}
        <button onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-bold text-[#8b94a9]" aria-label="Open full navigation">{Icons.menu(20)}More</button>
      </nav>
      {search && <Search onClose={() => setSearch(false)} />}
    </div>
  );
}

const PUBLIC_LINKS: [string, string][] = [
  ["How it works", "/#how"],
  ["Features", "/#features"],
  ["Tactics", "/tactics"],
  ["Lessons", "/lessons"],
  ["Play", "/play"],
  ["Analysis", "/analysis"],
];

/** Visitor chrome: top navigation, no sidebar, nothing personal is shown. */
function PublicLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => href !== "/" && (path === href || path.startsWith(`${href}/`));
  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-sidebar/95 backdrop-blur">
        <div className="mx-auto max-w-[1500px] px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          <Logo />
          <nav className="hidden md:flex items-center gap-1 text-sm font-bold" aria-label="Public navigation">
            {PUBLIC_LINKS.map(([label, href]) => (
              <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={`rounded-lg px-3 py-2 ${active(href) ? "text-gold" : "text-[#aab3c7] hover:text-white"}`}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/auth/login" className="btn btn-gray !py-2 hidden sm:inline-flex">Log in</Link>
            <Link href="/auth/signup" className="btn btn-gold !py-2">Sign up free</Link>
            <button className="md:hidden p-2 text-white" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open}>
              {Icons.menu(22)}
            </button>
          </div>
        </div>
        {open && (
          <nav className="md:hidden border-t border-white/10 px-3 py-2 space-y-1 page-enter" aria-label="Public navigation">
            {PUBLIC_LINKS.map(([label, href]) => (
              <Link key={href} href={href} onClick={() => setOpen(false)} className={`block rounded-lg px-3 py-2.5 text-sm font-bold ${active(href) ? "text-gold" : "text-[#aab3c7]"}`}>
                {label}
              </Link>
            ))}
            <div className="flex gap-2 pt-2 pb-1">
              <Link href="/auth/login" onClick={() => setOpen(false)} className="btn btn-gray flex-1">Log in</Link>
              <Link href="/auth/signup" onClick={() => setOpen(false)} className="btn btn-gold flex-1">Sign up free</Link>
            </div>
          </nav>
        )}
      </header>
      <main className="flex-1 w-full mx-auto max-w-[1500px] px-2 py-3 sm:px-4 lg:py-5 min-w-0">{children}</main>
      <footer className="border-t border-line bg-sidebar text-sm">
        <div className="mx-auto max-w-[1500px] px-4 py-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Logo />
            <p className="text-[#8b94a9] mt-3 leading-relaxed">Your personal chess coach. Your path to mastery.</p>
            <p className="text-[#8b94a9] mt-2 text-xs leading-relaxed">
              KnightPath is a free, independent training platform and is not affiliated with Chess.com. Analysis by Stockfish
              (GPLv3); puzzles from the Lichess database (CC0).
            </p>
          </div>
          {(
            [
              ["Train", [["Tactics", "/tactics"], ["Puzzle Rush", "/rush"], ["Openings", "/openings"], ["Endgames", "/endgames"], ["Lessons", "/lessons"]]],
              ["Analyze", [["Analysis board", "/analysis"], ["Connect Chess.com", "/connect"], ["Game Review", "/review"], ["Statistics", "/stats"]]],
              ["Account", [["Create account", "/auth/signup"], ["Log in", "/auth/login"], ["Play a bot", "/play"], ["Online game", "/play?tab=online"]]],
            ] as [string, [string, string][]][]
          ).map(([title, links]) => (
            <nav key={title} aria-label={title}>
              <p className="font-black text-white mb-2">{title}</p>
              <ul className="space-y-1.5">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="text-[#8b94a9] hover:text-gold">{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <p className="border-t border-white/10 py-3 text-center text-xs text-[#6b7590]">© KnightPath — understand your chess, improve every game.</p>
      </footer>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { user, ready } = useAccount();
  useEffect(() => applyPrefs(readPrefs()), []);
  if (!ready) {
    return (
      <div className="min-h-screen" aria-busy="true" aria-label="Loading KnightPath">
        <div className="h-14 bg-sidebar flex items-center px-4"><Logo /></div>
        <div className="max-w-3xl mx-auto p-6 space-y-3">
          <div className="h-40 rounded-xl bg-panel2 animate-pulse" />
          <div className="h-6 rounded bg-panel2 animate-pulse w-2/3" />
          <div className="h-6 rounded bg-panel2 animate-pulse w-1/2" />
        </div>
      </div>
    );
  }
  // Signed-in members get the workspace; everyone else sees the public site.
  if (user && !user.isAnonymous) return <AppLayout>{children}</AppLayout>;
  return <PublicLayout>{children}</PublicLayout>;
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
