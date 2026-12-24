"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import Board from "./Board";
import { Icons, type IconName } from "./icons";
import { getJson } from "@/lib/api-client";

interface PlayerPreview {
  username: string;
  avatar: string | null;
  name: string | null;
  joined: number | null;
  ratings: Record<"rapid" | "blitz" | "bullet" | "daily", number | null> | null;
  months: string[];
}

const SAMPLE_FEN = "r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 4 4";
const SAMPLE_MOVES: [string, string, string][] = [
  ["1. e4", "Best", "#81b64c"],
  ["1… e5", "Best", "#81b64c"],
  ["2. Nf3", "Excellent", "#81b64c"],
  ["2… Nc6", "Good", "#95b776"],
  ["3. Bb5", "Best", "#81b64c"],
  ["3… a6?", "Mistake", "#ffa459"],
];

const FEATURES: [string, string, IconName, string][] = [
  ["Real Stockfish analysis", "Every move is graded by the Stockfish engine running in your browser (Best → Excellent → Good → Inaccuracy → Mistake → Blunder), with the engine's best line shown side by side.", "review", "/analysis"],
  ["Weakness detection", "When a pattern repeats across at least two of your reviewed games — hanging pieces, missed threats, weak king safety — KnightPath names it, shows examples, and tracks whether it's improving.", "target", "/training"],
  ["Training from your mistakes", "Your own blunders become board drills with spaced repetition, plus tactics, openings, endgames and lessons matched to what your games actually show.", "puzzle", "/tactics"],
  ["Progress you can see", "Accuracy by game phase, results by time control, puzzle themes and training streaks — all calculated from your imported games, never made up.", "stats", "/stats"],
  ["Play and practise", "Face Stockfish-powered bots at any level, solve our puzzle database, or challenge a friend with a private online game link.", "play", "/play"],
  ["Your data stays yours", "Games, analyses and training are stored under your own KnightPath account in the database. One account can never see another's games.", "profile", "/auth/signup"],
];

const STEPS: [string, string][] = [
  ["1 · Connect Chess.com", "Enter your public Chess.com username. KnightPath reads your public profile and game archives through the official Chess.com API — no Chess.com password is ever asked for."],
  ["2 · Import & analyse", "Pick the months or individual games you want, then review them move by move with Stockfish: evaluations, best continuations and plain-English explanations."],
  ["3 · Train your weaknesses", "Repeated mistakes become personal drills and a daily plan. Solve them, and KnightPath checks whether the pattern is actually improving."],
];

export default function Landing() {
  const [username, setUsername] = useState("");
  const [player, setPlayer] = useState<PlayerPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [brokenAvatar, setBrokenAvatar] = useState(false);

  const lookup = async (e: FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    setError("");
    setPlayer(null);
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(name)) {
      setError("Enter a Chess.com username — letters, numbers, - or _ (2–30 characters). This is just the public name, not a KnightPath login.");
      return;
    }
    setBusy(true);
    try {
      const p = await getJson<PlayerPreview>(`/api/chesscom/player?username=${encodeURIComponent(name)}`);
      setBrokenAvatar(false);
      setPlayer(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't look that profile up. Check the spelling and try again.");
    } finally {
      setBusy(false);
    }
  };

  const connectHref = player ? `/connect?username=${encodeURIComponent(player.username)}` : "/connect";
  const signupHref = player
    ? `/auth/signup?next=${encodeURIComponent(connectHref)}`
    : "/auth/signup";

  return (
    <div className="space-y-14 pb-4">
      {/* Hero + Chess.com connection */}
      <section className="relative overflow-hidden rounded-2xl border border-line bg-panel px-5 py-10 sm:px-10 sm:py-14 text-center rise">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]" aria-hidden="true">
          <div className="grid h-full w-full grid-cols-8 grid-rows-2">
            {Array.from({ length: 16 }, (_, i) => (
              <div key={i} className={(Math.floor(i / 8) + i) % 2 ? "bg-gold" : "bg-transparent"} />
            ))}
          </div>
        </div>
        <div className="relative">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-gold">KnightPath · chess training &amp; analysis</p>
          <h1 className="mt-3 text-4xl sm:text-5xl font-black tracking-tight leading-tight">Understand your chess.<br />Improve every game.</h1>
          <p className="mt-4 text-muted text-base sm:text-lg max-w-2xl mx-auto">
            Connect your Chess.com account and discover exactly where you can improve — real Stockfish analysis of your own
            games, honest weakness detection, and training built from your actual mistakes.
          </p>

          <form onSubmit={lookup} className="mt-8 flex flex-col sm:flex-row gap-2 max-w-xl mx-auto">
            <label className="sr-only" htmlFor="landing-chesscom">Chess.com username</label>
            <input
              id="landing-chesscom"
              className="input flex-1 !text-lg !py-3.5 text-center sm:text-left"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your Chess.com username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <button type="submit" disabled={busy} className="btn btn-gold btn-lg !text-lg whitespace-nowrap">
              {busy ? "Looking up…" : "Analyze My Games"}
            </button>
          </form>
          <p className="mt-3 text-xs text-muted">
            Your public Chess.com username only — KnightPath never asks for your Chess.com password, and nothing is imported
            until you create a free account and choose the games.
          </p>

          {error && (
            <p className="mt-4 max-w-xl mx-auto rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
              {error}
            </p>
          )}

          {player && (
            <div className="mt-6 max-w-xl mx-auto rounded-xl border border-line bg-panel2 p-4 text-left page-enter" role="status">
              <div className="flex items-center gap-3">
                {player.avatar && !brokenAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={player.avatar} alt="" className="w-14 h-14 rounded-lg object-cover" onError={() => setBrokenAvatar(true)} />
                ) : (
                  <span className="w-14 h-14 rounded-lg bg-panel3 flex items-center justify-center text-xl font-black">{player.username.slice(0, 1).toUpperCase()}</span>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-extrabold text-lg truncate">{player.username}</p>
                  <p className="text-sm text-muted truncate">
                    {player.name ? `${player.name} · ` : ""}
                    {player.months.length ? `${player.months.length} month${player.months.length === 1 ? "" : "s"} of public games` : "No public games found yet"}
                    {player.joined ? ` · on Chess.com since ${new Date(player.joined * 1000).getFullYear()}` : ""}
                  </p>
                </div>
              </div>
              {player.ratings && (
                <div className="grid grid-cols-4 gap-2 mt-3 text-center">
                  {(["rapid", "blitz", "bullet", "daily"] as const).map((k) => (
                    <div key={k} className="rounded-lg bg-panel3/60 py-2">
                      <p className="font-black">{player.ratings?.[k] ?? "—"}</p>
                      <p className="text-[11px] text-muted capitalize">{k}</p>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2 mt-4">
                <Link href={signupHref} className="btn btn-gold flex-1">Create free account to import games</Link>
                <Link href={connectHref} className="btn btn-gray flex-1">Browse {player.username}&apos;s games first</Link>
              </div>
              <p className="text-xs text-muted mt-2">This preview is public Chess.com data. Games are saved only under your own KnightPath account, after you choose them.</p>
            </div>
          )}

          <div className="mt-8 flex flex-wrap justify-center gap-2 text-sm">
            <Link href="/auth/login" className="btn btn-gray">Log in</Link>
            <Link href="/tactics" className="btn btn-gray">Try tactics — no account needed</Link>
            <Link href="/play" className="btn btn-gray">Play a bot</Link>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-24">
        <h2 className="text-2xl sm:text-3xl font-black text-center">How KnightPath works</h2>
        <div className="grid gap-4 md:grid-cols-3 mt-6">
          {STEPS.map(([title, body]) => (
            <article key={title} className="panel p-5">
              <h3 className="font-extrabold text-gold">{title}</h3>
              <p className="text-sm text-muted mt-2 leading-relaxed">{body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Labeled sample preview */}
      <section className="panel p-5 sm:p-8" aria-label="Sample analysis preview">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-2xl font-black">See what a review looks like</h2>
          <span className="text-xs font-black uppercase tracking-widest rounded bg-gold text-black px-2.5 py-1">Sample preview</span>
        </div>
        <p className="text-sm text-muted mt-1 max-w-2xl">
          This is an illustrative example with made-up moves — <b className="text-ink">not a real player and not real analysis</b>.
          Your own reviews show your games, your moves and the engine&apos;s actual evaluations.
        </p>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr] items-start mt-5">
          <div className="pointer-events-none">
            <Board silent fen={SAMPLE_FEN} />
          </div>
          <div>
            <div className="flex h-4 rounded-full overflow-hidden border border-line" role="img" aria-label="Sample evaluation bar, roughly equal">
              <div className="bg-[#81b64c]" style={{ width: "54%" }} />
              <div className="bg-panel3 flex-1" />
            </div>
            <p className="text-xs text-muted mt-1">Sample evaluation: +0.30 — White is slightly better (illustrative).</p>
            <ul className="mt-4 space-y-1.5">
              {SAMPLE_MOVES.map(([san, label, color]) => (
                <li key={san} className="flex items-center gap-3 rounded-lg bg-panel2 px-3 py-2 text-sm">
                  <span className="font-bold w-24">{san}</span>
                  <span className="text-xs font-black rounded px-2 py-0.5 text-white" style={{ background: color }}>{label}</span>
                  <span className="text-muted text-xs">{label === "Mistake" ? "Sample: allows a tactic — the engine would show the best reply here." : "Sample annotation."}</span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted mt-4 leading-relaxed">
              In your real review you also get the engine&apos;s best continuation for every position, arrows on the board, an
              accuracy score per side, and one-click drills made from the exact positions where you went wrong.
            </p>
            <Link href="/analysis" className="btn btn-gray mt-4">Open the free analysis board</Link>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-24">
        <h2 className="text-2xl sm:text-3xl font-black text-center">Everything in one place</h2>
        <p className="text-muted text-center mt-2 max-w-2xl mx-auto text-sm sm:text-base">
          Free forever, in your browser. Stockfish runs locally so analysis stays fast — even on a Chromebook.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-6">
          {FEATURES.map(([title, body, icon, href]) => (
            <Link key={title} href={href} className="card p-5 block">
              <span className="text-gold">{Icons[icon](26)}</span>
              <h3 className="font-extrabold mt-2">{title}</h3>
              <p className="text-sm text-muted mt-1.5 leading-relaxed">{body}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Training explanation */}
      <section className="panel p-5 sm:p-8 grid gap-4 md:grid-cols-2 items-center">
        <div>
          <h2 className="text-2xl font-black">Training that adapts to <span className="text-gold">your</span> mistakes</h2>
          <p className="text-muted text-sm sm:text-base mt-2 leading-relaxed">
            Generic puzzle sets guess what you need. KnightPath looks at your analysed games first: if you keep hanging
            pieces, you&apos;ll drill hanging-piece positions from your own games; if endgames are the problem, the daily plan
            leans into endgames. Nothing is marked complete for you — progress is only recorded when you actually solve it.
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            <Link href="/training" className="btn btn-gold">How personalized training works</Link>
            <Link href="/lessons" className="btn btn-gray">Browse free lessons</Link>
          </div>
        </div>
        <ul className="space-y-2 text-sm">
          {[
            ["Daily plan", "A short, realistic plan shaped by your biggest weakness and the minutes you choose."],
            ["Spaced repetition", "Missed positions return immediately; solved ones come back after 1, 3, 7 and 21 days."],
            ["Honest evidence", "A weakness is only reported after it repeats across two or more reviewed games."],
          ].map(([t, b]) => (
            <li key={t} className="rounded-lg bg-panel2 p-3">
              <p className="font-bold">{t}</p>
              <p className="text-muted mt-0.5">{b}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Account CTA */}
      <section className="rounded-2xl border border-gold/40 bg-panel px-5 py-10 text-center">
        <h2 className="text-2xl sm:text-3xl font-black">Your games have something to teach you.</h2>
        <p className="text-muted mt-2 max-w-xl mx-auto text-sm sm:text-base">
          Create a free KnightPath account to import your Chess.com games, save analysis and training across devices.
        </p>
        <div className="flex flex-wrap justify-center gap-2 mt-5">
          <Link href={signupHref} className="btn btn-gold btn-lg !text-lg">Create my free account</Link>
          <Link href="/auth/login" className="btn btn-gray btn-lg !text-lg">Log in</Link>
        </div>
      </section>
    </div>
  );
}
