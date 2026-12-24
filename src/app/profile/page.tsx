"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAccount, useGames } from "@/components/account";
import { AuthPrompt, PageTitle } from "@/components/ui";
import { patchJson } from "@/lib/api-client";
import { useProgress } from "@/components/useProgress";
import { streak } from "@/lib/training/plan";

export default function ProfilePage() {
  const { user, refresh, logout } = useAccount();
  const router = useRouter();
  const { games } = useGames();
  const { progress, attempts, logs } = useProgress();
  const [name, setName] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [brokenAvatar, setBrokenAvatar] = useState(false);
  const [msg, setMsg] = useState("");

  if (!user) return <AuthPrompt>Your profile, imported games and saved progress live under your own KnightPath account.</AuthPrompt>;
  if (user.isAnonymous) {
    return (
      <AuthPrompt title="Create your account to keep this data">
        This browser was used before KnightPath accounts were required. Create a free account or log in — anything saved
        under the old guest session moves into your account automatically.
      </AuthPrompt>
    );
  }

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMsg("");
    const nextName = name ?? user.name;
    const nextUsername = username ?? user.username ?? "";
    const nextEmail = email ?? user.email ?? "";
    if (!/^[A-Za-z0-9_]{3,20}$/.test(nextUsername.trim())) return setMsg("Usernames are 3–20 letters, numbers or underscores — no spaces.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail.trim())) return setMsg("Enter a valid email address.");
    try {
      await patchJson("/api/auth/profile", { name: nextName, username: nextUsername.trim(), email: nextEmail.trim(), avatar: avatar ?? user.avatar ?? "" });
      await refresh();
      setMsg("Saved.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not save.");
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <PageTitle title="Profile" sub={`Signed in as ${user.username ?? user.name} (${user.email ?? "no email"})`} />
      <form className="panel p-5 space-y-3" onSubmit={save}>
        {user.avatar && !brokenAvatar && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="" className="w-20 h-20 rounded-lg object-cover" onError={() => setBrokenAvatar(true)} />
        )}
        <label className="block text-sm font-bold">Display name<input className="input mt-1" value={name ?? user.name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <label className="block text-sm font-bold">KnightPath username<input className="input mt-1" value={username ?? user.username ?? ""} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="3–20 letters, numbers, _" /></label>
        <label className="block text-sm font-bold">Email address<input className="input mt-1" type="email" value={email ?? user.email ?? ""} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <div>
          <label className="block text-sm font-bold" htmlFor="pf-avatar">Profile picture URL</label>
          <input id="pf-avatar" className="input mt-1" value={avatar ?? user.avatar ?? ""} onChange={(e) => setAvatar(e.target.value)} placeholder="https://…" />
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn btn-gold">Save profile</button>
          <span className="text-sm text-muted" role="status">{msg}</span>
        </div>
      </form>
      <div className="panel p-5 text-sm space-y-2">
        <p className="flex justify-between">Chess.com<b>{user.chesscomUsername ?? "Not connected"}</b></p>
        <p className="flex justify-between">Lichess<b>{user.lichessUsername ?? "Not connected"}</b></p>
        <p className="flex justify-between">Saved games<b>{games.length}</b></p>
        <p className="flex justify-between">Reviewed games<b>{games.filter((g) => g.analyzed).length}</b></p>
        <Link href="/connect" className="btn btn-gray w-full">Manage connections</Link>
        <Link href="/settings" className="btn btn-gray w-full">Account settings &amp; password</Link>
        <button
          className="btn btn-gray w-full"
          onClick={async () => { await logout(); router.push("/"); }}
        >
          Log out
        </button>
      </div>
      <Achievements games={games.length} reviewed={games.filter((g) => g.analyzed).length} progress={progress} attempts={attempts} logs={logs} connected={!!user.chesscomUsername} />
    </div>
  );
}

/** Badges derived from the account's real records — nothing is awarded for show. */
function Achievements({ games, reviewed, progress, attempts, logs, connected }: {
  games: number; reviewed: number;
  progress: { kind: string; completed: boolean | null }[];
  attempts: { solved: boolean }[];
  logs: { activity: string; createdAt: string }[];
  connected: boolean;
}) {
  const puzzlesSolved = attempts.filter((a) => a.solved).length;
  const lessonsDone = progress.filter((p) => p.kind === "lesson" && p.completed).length;
  const badges: [string, string, boolean][] = [
    ["First import", "Save your first game", games >= 1],
    ["Chess.com connected", "Link your public profile", connected],
    ["First review", "Analyse a full game with Stockfish", reviewed >= 1],
    ["Getting serious", "Review 10 games", reviewed >= 10],
    ["Game library", "Save 50 games", games >= 50],
    ["Puzzle solver", "Solve 25 puzzles", puzzlesSolved >= 25],
    ["Bookworm", "Finish 3 lessons", lessonsDone >= 3],
    ["On a streak", "Train 3 days in a row", streak(logs) >= 3],
  ];
  return (
    <section className="panel p-5" aria-label="Achievements">
      <h2 className="font-extrabold">Achievements</h2>
      <p className="text-xs text-muted mt-0.5">Earned from your actual KnightPath records.</p>
      <div className="grid grid-cols-2 gap-2 mt-3">
        {badges.map(([title, desc, earned]) => (
          <div key={title} className={`rounded-lg p-3 ${earned ? "bg-gold/15 border border-gold/40" : "bg-panel2 opacity-60"}`}>
            <p className="text-sm font-bold">{earned ? "🏆" : "🔒"} {title}</p>
            <p className="text-xs text-muted mt-0.5">{desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
