"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAccount } from "@/components/account";
import ChessComImport from "@/components/connect/ChessComImport";
import OtherImports from "@/components/connect/OtherImports";
import { PageTitle } from "@/components/ui";
import { timeAgo } from "@/lib/format";

function ConnectInner() {
  const { user, syncing, syncError, sync, disconnect } = useAccount();
  const param = useSearchParams().get("username");
  const [typed, setTyped] = useState<string | null>(null);
  const signedIn = !!user && !user.isAnonymous;
  const username = typed ?? param ?? user?.chesscomUsername ?? "";

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <PageTitle title="Connect Chess.com" sub="Only your public games are read, through the official Chess.com API. No password is ever needed — and a Chess.com username is not a KnightPath account." />

      <section className="panel p-5 flex flex-wrap items-center gap-4">
        <span className={`w-3 h-3 rounded-full ${signedIn && user?.chesscomUsername ? "bg-green" : "bg-muted"}`} />
        <div className="flex-1 min-w-48">
          {signedIn ? (
            <>
              <p className="font-extrabold">{user?.chesscomUsername ? `Connected as ${user.chesscomUsername}` : "Not connected yet"}</p>
              <p className="text-sm text-muted">{syncing ? "Synchronizing…" : user?.lastSyncAt ? `Last synchronized ${timeAgo(user.lastSyncAt)}` : "Not synchronized yet"}</p>
              {syncError && <p className="text-sm text-danger">{syncError}</p>}
            </>
          ) : (
            <>
              <p className="font-extrabold">You&apos;re browsing as a visitor</p>
              <p className="text-sm text-muted">Look up any public Chess.com profile and preview its games below. Create a free account to import games and save analysis under your name.</p>
            </>
          )}
        </div>
        {signedIn && user?.chesscomUsername ? (
          <>
            <button className="btn btn-gold" disabled={syncing} onClick={() => sync(user.chesscomUsername!, 2)}>{syncError ? "Retry sync" : "Sync now"}</button>
            <button className="btn btn-gray" onClick={disconnect}>Disconnect</button>
          </>
        ) : signedIn ? null : (
          <Link className="btn btn-gold" href={username ? `/auth/signup?next=${encodeURIComponent(`/connect?username=${username}`)}` : "/auth/signup"}>
            Create free account
          </Link>
        )}
      </section>

      <ChessComImport username={username} onUsername={setTyped} />
      {signedIn && <p className="text-center text-sm"><Link href="/games" className="text-gold font-bold">Open the game library →</Link></p>}
      <OtherImports />
    </div>
  );
}

export default function ConnectPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading…</p>}>
      <ConnectInner />
    </Suspense>
  );
}
