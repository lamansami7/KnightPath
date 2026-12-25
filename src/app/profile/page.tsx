"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useAccount, useGames } from "@/components/account";
import { ErrorState, PageTitle, Skeleton } from "@/components/ui";
import { patchJson, postJson } from "@/lib/api-client";

export default function ProfilePage() {
  const { user, ready, refresh } = useAccount();
  const { games, loading, error, reload } = useGames();
  const [name, setName] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!user) {
    if (!ready) return <div className="max-w-xl mx-auto panel p-4" aria-busy="true"><Skeleton rows={3} /></div>;
    return (
      <div className="max-w-xl mx-auto space-y-4">
        <PageTitle title="Profile" />
        <ErrorState message="Could not load your account. Check your connection and try again." onRetry={() => void refresh().catch(() => {})} />
      </div>
    );
  }

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setSaveError("");
    try {
      await patchJson("/api/auth/profile", { name: name ?? user.name, avatar: avatar ?? user.avatar ?? "" });
      await refresh();
      setMsg("Profile saved.");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <PageTitle title="Profile" sub={user.isAnonymous ? "Guest mode: your data is tied to this browser." : `Signed in as ${user.email}`} />
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {user.isAnonymous && (
        <div className="panel p-4 flex flex-wrap gap-2 items-center">
          <p className="text-sm flex-1 min-w-48">Create a free account to use your games and progress on other devices. Nothing you have now is lost.</p>
          <Link href="/auth/signup" className="btn btn-gold">Sign up</Link>
          <Link href="/auth/login" className="btn btn-gray">Log in</Link>
        </div>
      )}
      <form className="panel p-5 space-y-3" onSubmit={(e) => void save(e)}>
        {user.avatar && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="Current profile" className="w-20 h-20 rounded-lg object-cover" />
        )}
        <label className="block text-sm font-bold">Display name<input className="input mt-1" value={name ?? user.name} onChange={(e) => setName(e.target.value)} required /></label>
        <label className="block text-sm font-bold">Profile picture URL<input className="input mt-1" type="url" value={avatar ?? user.avatar ?? ""} onChange={(e) => setAvatar(e.target.value)} placeholder="https://…" /></label>
        <div className="flex flex-wrap items-center gap-3"><button type="submit" className="btn btn-gold" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>{msg && <span className="text-sm text-success" role="status">{msg}</span>}{saveError && <span className="text-sm text-danger" role="alert">{saveError}</span>}</div>
      </form>
      <div className="panel p-5 text-sm space-y-2">
        <h2 className="font-extrabold text-lg">Account information</h2>
        <p className="flex justify-between gap-3">Chess.com<b className="text-right">{user.chesscomUsername ?? "Not connected"}</b></p>
        <p className="flex justify-between gap-3">Lichess<b className="text-right">{user.lichessUsername ?? "Not connected"}</b></p>
        <p className="flex justify-between gap-3">Saved games<b>{loading ? "…" : games.length}</b></p>
        <p className="flex justify-between gap-3">Reviewed games<b>{games.filter((g) => g.analyzed).length}</b></p>
        <Link href="/connect" className="btn btn-gray w-full">Manage connections</Link>
        {!user.isAnonymous && <button type="button" className="btn btn-gray w-full" onClick={() => postJson("/api/auth/logout").then(() => location.replace("/")).catch((e) => setSaveError(e.message))}>Log out</button>}
      </div>
    </div>
  );
}
