"use client";

import { useState } from "react";
import { useAccount } from "../account";
import { useToast } from "../Toast";
import { postJson } from "@/lib/api-client";

export default function OtherImports() {
  const { bump, user } = useAccount();
  const toast = useToast();
  const [lichess, setLichess] = useState("");
  const [max, setMax] = useState(100);
  const [pgn, setPgn] = useState("");
  const [me, setMe] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ where: string; text: string } | null>(null);

  const run = async (where: string, task: () => Promise<string>) => {
    setBusy(where);
    setError(null);
    try {
      toast(await task());
      bump();
    } catch (e) {
      setError({ where, text: e instanceof Error ? e.message : "Import failed." });
    } finally {
      setBusy("");
    }
  };
  const importPgn = (text: string, source: "manual" | "file") =>
    run("pgn", async () => {
      const r = await postJson<{ imported: number; duplicates: number; invalid: number }>("/api/games", { source, pgn: text, playerName: me.trim() || undefined });
      setPgn("");
      return `Imported ${r.imported} game(s). ${r.duplicates} already saved, ${r.invalid} unreadable.`;
    });

  const signedIn = !!user && !user.isAnonymous;
  return (
    <>
      {!signedIn && (
        <p className="panel p-4 text-sm text-muted" role="status">
          Saving imported games needs your own account. <a className="text-gold font-bold" href="/auth/signup?next=%2Fconnect">Create a free account</a> or <a className="text-gold font-bold" href="/auth/login?next=%2Fconnect">log in</a> — then imported games are stored under your name only.
        </p>
      )}
      <section className="panel p-5 space-y-3">
        <h2 className="font-extrabold">Import from Lichess</h2>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run("lichess", async () => {
              const r = await postJson<{ imported: number; found: number }>("/api/lichess/sync", { username: lichess.trim(), max });
              return `Found ${r.found} games on Lichess, imported ${r.imported} new.`;
            });
          }}
        >
          <input className="input flex-1 !w-auto min-w-40" placeholder={user?.lichessUsername ?? "Lichess username"} value={lichess} onChange={(e) => setLichess(e.target.value)} aria-label="Lichess username" />
          <select className="input !w-auto" value={max} onChange={(e) => setMax(Number(e.target.value))} aria-label="How many games">
            {[25, 50, 100, 200].map((n) => <option key={n} value={n}>Last {n}</option>)}
          </select>
          <button className="btn btn-gray" disabled={!lichess.trim() || !!busy}>{busy === "lichess" ? "Importing…" : "Import"}</button>
        </form>
        {error?.where === "lichess" && <p className="text-sm text-danger" role="alert">{error.text}</p>}
      </section>

      <section className="panel p-5 space-y-3">
        <h2 className="font-extrabold">Paste or upload PGN</h2>
        <input className="input" placeholder="Your name as written in the PGN (optional)" value={me} onChange={(e) => setMe(e.target.value)} />
        <textarea className="input font-mono" rows={5} placeholder="1. e4 e5 2. Nf3 Nc6 …" value={pgn} onChange={(e) => setPgn(e.target.value)} aria-label="PGN text" />
        <div className="flex gap-2 flex-wrap">
          <button className="btn btn-gray" disabled={!pgn.trim() || !!busy} onClick={() => importPgn(pgn, "manual")}>Import PGN</button>
          <label className="btn btn-gray">
            Upload .pgn file
            <input type="file" accept=".pgn,text/plain" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importPgn(await f.text(), "file"); }} />
          </label>
        </div>
        {error?.where === "pgn" && <p className="text-sm text-danger" role="alert">{error.text}</p>}
      </section>
    </>
  );
}
