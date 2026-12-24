"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "../account";
import { Chips, Progress } from "../ui";
import { useToast } from "../Toast";
import { getJson, postJson } from "@/lib/api-client";
import { monthLabel } from "@/lib/format";

interface Player { username: string; avatar: string | null; name: string | null; months: string[] }
interface Preview { id: string; color: "w" | "b"; opponent: string; opponentRating: number; rating: number; result: "win" | "loss" | "draw"; timeClass: string; date: string; imported: boolean }
interface Result { found: number; imported: number; duplicates: number }

const CLASSES = ["rapid", "blitz", "bullet", "daily"] as const;

export default function ChessComImport({ username, onUsername }: { username: string; onUsername: (v: string) => void }) {
  const { bump, refresh, sync, syncError, user } = useAccount();
  const router = useRouter();
  const toast = useToast();
  const signedIn = !!user && !user.isAnonymous;

  /** Importing saves games, so it needs an account; previewing never does. */
  const requireAccount = () => {
    const who = player?.username ?? username.trim();
    const next = who ? `/connect?username=${who}` : "/connect";
    toast("Create a free account to save these games under your name.");
    router.push(`/auth/signup?next=${encodeURIComponent(next)}`);
    return false;
  };
  const [player, setPlayer] = useState<Player | null>(null);
  const [months, setMonths] = useState<Set<string>>(new Set());
  const [classes, setClasses] = useState<Set<string>>(new Set(CLASSES));
  const [preview, setPreview] = useState<{ month: string; games: Preview[] } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number; imported: number } | null>(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [brokenAvatar, setBrokenAvatar] = useState(false);

  const toggle = (set: Set<string>, value: string) => {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
  };

  const lookUp = async () => {
    setError("");
    setPlayer(null);
    setPreview(null);
    setProgress(null);
    setFailed([]);
    setBusy("lookup");
    try {
      const p = await getJson<Player>(`/api/chesscom/player?username=${encodeURIComponent(username.trim())}`);
      setBrokenAvatar(false);
      setPlayer(p);
      setMonths(new Set(p.months.slice(0, 1)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      setBusy("");
    }
  };

  const openMonth = async (month: string) => {
    if (preview?.month === month) return setPreview(null);
    setError("");
    setBusy(month);
    try {
      const r = await getJson<{ games: Preview[] }>(`/api/chesscom/month?username=${player!.username}&month=${month}`);
      setPreview({ month, games: r.games });
      setPicked(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load that month.");
    } finally {
      setBusy("");
    }
  };

  const importMonths = async (list: string[], ids?: string[]) => {
    if (!signedIn) return requireAccount();
    setError("");
    setBusy("import");
    let imported = 0;
    const errors: string[] = [];
    const broken: string[] = [];
    for (let i = 0; i < list.length; i++) {
      setProgress({ done: i, total: list.length, imported });
      try {
        const r = await postJson<Result>("/api/chesscom/import", { username: player!.username, month: list[i], ids, timeClasses: ids ? undefined : [...classes] });
        imported += r.imported;
      } catch (e) {
        broken.push(list[i]);
        errors.push(e instanceof Error ? e.message : "Import failed.");
      }
    }
    setProgress({ done: list.length, total: list.length, imported });
    setFailed(broken);
    if (errors.length) setError(`${broken.length} month(s) failed: ${errors[0]}`);
    else toast(`Imported ${imported} new game${imported === 1 ? "" : "s"}. Duplicates were skipped.`);
    await refresh();
    bump();
    if (ids && !errors.length) setPreview((p) => p && { ...p, games: p.games.map((g) => (ids.includes(g.id) ? { ...g, imported: true } : g)) });
    setPicked(new Set());
    setBusy("");
  };

  const shown = preview?.games.filter((g) => classes.has(g.timeClass)) ?? [];
  const selectable = shown.filter((g) => !g.imported);

  return (
    <section className="panel p-5 space-y-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void lookUp(); }}>
        <label className="sr-only" htmlFor="cc-user">Chess.com username</label>
        <input id="cc-user" className="input !text-lg" value={username} onChange={(e) => onUsername(e.target.value)} placeholder="Chess.com username" autoComplete="off" />
        <button className="btn btn-gold whitespace-nowrap" disabled={!username.trim() || !!busy}>{busy === "lookup" ? "Checking…" : "Find player"}</button>
      </form>
      {!signedIn && (
        <p className="text-xs text-muted" role="status">
          Previewing is free and needs no account. To <b className="text-ink">save</b> imported games (and analyse them later), you&apos;ll create a free KnightPath account when you import — your Chess.com username above is just the public profile to read.
        </p>
      )}
      {(error || syncError) && (
        <p className="text-sm text-danger" role="alert">
          {error || syncError}
          {failed.length > 0 && <button className="ml-2 underline font-bold" onClick={() => importMonths(failed)}>Retry</button>}
        </p>
      )}

      {player && (
        <div className="space-y-4 page-enter">
          <div className="flex items-center gap-3">
            {player.avatar && !brokenAvatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={player.avatar} alt="" className="w-14 h-14 rounded-lg object-cover" onError={() => setBrokenAvatar(true)} />
            ) : (
              <span className="w-14 h-14 rounded-lg bg-panel3 flex items-center justify-center text-xl font-black">{player.username.slice(0, 1).toUpperCase()}</span>
            )}
            <div className="flex-1 min-w-0">
              <p className="font-extrabold text-lg truncate">{player.username}</p>
              <p className="text-sm text-muted truncate">{player.name ? `${player.name} · ` : ""}{player.months.length} month{player.months.length === 1 ? "" : "s"} of games</p>
            </div>
            <button
              className="btn btn-gray whitespace-nowrap"
              disabled={!!busy}
              onClick={async () => {
                if (!signedIn) return requireAccount();
                setBusy("sync-all");
                setError("");
                try {
                  const res = await sync(player.username, 0);
                  if (res) toast(res.imported ? `Imported ${res.imported} new game${res.imported === 1 ? "" : "s"}.` : "Games are up to date.");
                  else setError(syncError || "Import failed. Check your connection and try again.");
                } finally {
                  setBusy("");
                }
              }}
            >
              {busy === "sync-all" ? "Importing…" : signedIn ? "Import everything" : "Import everything — free account needed"}
            </button>
          </div>

          <div>
            <p className="text-sm font-bold mb-1.5">Time controls</p>
            <div className="flex flex-wrap gap-1.5">
              {CLASSES.map((c) => <button key={c} aria-pressed={classes.has(c)} className={`chip capitalize ${classes.has(c) ? "chip-on" : ""}`} onClick={() => setClasses(toggle(classes, c))}>{c}</button>)}
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1.5">
              <p className="text-sm font-bold">Months</p>
              <Chips value="" onChange={(v) => setMonths(new Set(v === "all" ? player.months : v === "3" ? player.months.slice(0, 3) : []))} options={[["3", "Last 3"], ["all", "All"], ["none", "None"]]} />
            </div>
            {!player.months.length && <p className="text-sm text-muted">This account has no public games yet.</p>}
            <div className="max-h-[28rem] overflow-y-auto space-y-1.5">
              {player.months.map((month) => (
                <div key={month} className="rounded-lg bg-panel2">
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <input type="checkbox" className="w-4 h-4 accent-gold" checked={months.has(month)} onChange={() => setMonths(toggle(months, month))} aria-label={`Select ${monthLabel(month)}`} />
                    <span className="flex-1 font-bold text-sm">{monthLabel(month)}</span>
                    <button className="text-sm font-bold text-gold" disabled={!!busy} onClick={() => openMonth(month)}>{busy === month ? "Loading…" : preview?.month === month ? "Close" : "Pick games"}</button>
                  </div>
                  {preview?.month === month && (
                    <div className="border-t border-line p-2">
                      <label className="flex items-center gap-2 px-2 py-1 text-xs font-bold text-muted">
                        <input type="checkbox" className="accent-gold" checked={selectable.length > 0 && selectable.every((g) => picked.has(g.id))} onChange={(e) => setPicked(new Set(e.target.checked ? selectable.map((g) => g.id) : []))} />
                        Select all new ({selectable.length})
                      </label>
                      {shown.map((g) => (
                        <label key={g.id} className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm ${g.imported ? "opacity-50" : "hover:bg-panel3 cursor-pointer"}`}>
                          <input type="checkbox" className="accent-gold" disabled={g.imported} checked={g.imported || picked.has(g.id)} onChange={() => setPicked(toggle(picked, g.id))} />
                          <span className={`w-2 h-2 rounded-full ${g.result === "win" ? "bg-green" : g.result === "loss" ? "bg-danger" : "bg-muted"}`} title={g.result} />
                          <span className="flex-1 truncate font-bold">{g.color === "w" ? "♔" : "♚"} vs {g.opponent} <span className="text-muted font-normal">({g.opponentRating})</span></span>
                          <span className="text-muted text-xs capitalize hidden sm:block">{g.timeClass}</span>
                          <span className="text-muted text-xs">{g.imported ? "Imported" : new Date(g.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                        </label>
                      ))}
                      {!shown.length && <p className="text-sm text-muted px-2">No games match these time controls.</p>}
                      <button className="btn btn-gold w-full mt-2" disabled={!picked.size || !!busy} onClick={() => importMonths([month], [...picked])}>Import {picked.size} selected game{picked.size === 1 ? "" : "s"}</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {progress && (
            <div role="status">
              <Progress value={progress.done} max={progress.total} />
              <p className="text-sm text-muted mt-1">{progress.done < progress.total ? `Importing month ${progress.done + 1} of ${progress.total}…` : "Finished."} {progress.imported} new game{progress.imported === 1 ? "" : "s"}.</p>
            </div>
          )}
          <button className="btn btn-gold btn-lg w-full" disabled={!months.size || !classes.size || !!busy} onClick={() => importMonths(player.months.filter((m) => months.has(m)))}>
            {busy === "import" ? "Importing…" : `Import ${months.size} month${months.size === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
    </section>
  );
}
