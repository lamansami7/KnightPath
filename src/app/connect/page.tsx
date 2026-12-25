"use client";

import { useState } from "react";
import Link from "next/link";
import { DEFAULT_CHESSCOM_USERNAME, useAccount } from "@/components/account";
import ChessComImport from "@/components/connect/ChessComImport";
import OtherImports from "@/components/connect/OtherImports";
import { PageTitle } from "@/components/ui";
import { timeAgo } from "@/lib/format";

export default function ConnectPage() {
  const { user, syncing, syncError, sync, disconnect } = useAccount();
  const [typed, setTyped] = useState<string | null>(null);
  const username = typed ?? user?.chesscomUsername ?? DEFAULT_CHESSCOM_USERNAME;

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <PageTitle title="Connect Chess.com" sub="Only your public games are read, through the official Chess.com API. No password is ever needed." />

      <section className="panel p-5 flex flex-wrap items-center gap-4">
        <span aria-hidden="true" className={`w-3 h-3 rounded-full ${user?.chesscomUsername ? "bg-success" : "bg-muted"}`} />
        <div className="flex-1 min-w-48">
          <p className="font-extrabold">{user?.chesscomUsername ? `Connected as ${user.chesscomUsername}` : "Not connected"}</p>
          <p className="text-sm text-muted">{syncing ? "Synchronizing…" : user?.lastSyncAt ? `Last synchronized ${timeAgo(user.lastSyncAt)}` : "Not synchronized yet"}</p>
          {syncError && <p className="text-sm text-danger" role="alert">{syncError}</p>}
        </div>
        {user?.chesscomUsername && (
          <>
            <button className="btn btn-gold" disabled={syncing} onClick={() => sync(user.chesscomUsername!, 2)}>{syncError ? "Retry sync" : "Sync now"}</button>
            <button className="btn btn-gray" onClick={disconnect}>Disconnect</button>
          </>
        )}
      </section>

      <ChessComImport username={username} onUsername={setTyped} />
      <p className="text-center text-sm"><Link href="/games" className="text-gold font-bold">Open the game library →</Link></p>
      <OtherImports />
    </div>
  );
}
