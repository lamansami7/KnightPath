"use client";

import Link from "next/link";
import { useState } from "react";
import { useAccount, useGames } from "@/components/account";
import { PageTitle } from "@/components/ui";
import { patchJson, postJson } from "@/lib/api-client";

export default function ProfilePage() {
  const { user, refresh } = useAccount();
  const { games } = useGames();
  const [name, setName] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  if (!user) return <p className="text-muted">Loading…</p>;

  const save = async () => {
    try {
      await patchJson("/api/auth/profile", { name: name ?? user.name, avatar: avatar ?? user.avatar ?? "" });
      await refresh();
      setMsg("Saved.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not save.");
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <PageTitle title="Profile" sub={user.isAnonymous ? "Guest mode: your data is tied to this browser." : `Signed in as ${user.email}`} />
      {user.isAnonymous && (
        <div className="panel p-4 flex flex-wrap gap-2 items-center">
          <p className="text-sm flex-1 min-w-48">Create a free account to use your games and progress on other devices. Nothing you have now is lost.</p>
          <Link href="/auth/signup" className="btn btn-gold">Sign up</Link>
          <Link href="/auth/login" className="btn btn-gray">Log in</Link>
        </div>
      )}
      <div className="panel p-5 space-y-3">
        {user.avatar && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="" className="w-20 h-20 rounded-lg object-cover" />
        )}
        <label className="block text-sm font-bold">Display name<input className="input mt-1" value={name ?? user.name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block text-sm font-bold">Profile picture URL<input className="input mt-1" value={avatar ?? user.avatar ?? ""} onChange={(e) => setAvatar(e.target.value)} placeholder="https://…" /></label>
        <div className="flex items-center gap-3"><button className="btn btn-gold" onClick={save}>Save</button><span className="text-sm text-muted">{msg}</span></div>
      </div>
      <div className="panel p-5 text-sm space-y-2">
        <p className="flex justify-between">Chess.com<b>{user.chesscomUsername ?? "Not connected"}</b></p>
        <p className="flex justify-between">Lichess<b>{user.lichessUsername ?? "Not connected"}</b></p>
        <p className="flex justify-between">Saved games<b>{games.length}</b></p>
        <p className="flex justify-between">Reviewed games<b>{games.filter((g) => g.analyzed).length}</b></p>
        <Link href="/connect" className="btn btn-gray w-full">Manage connections</Link>
        {!user.isAnonymous && <button className="btn btn-gray w-full" onClick={() => postJson("/api/auth/logout").then(() => location.replace("/")).catch((e) => setMsg(e.message))}>Log out</button>}
      </div>
    </div>
  );
}
