"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icons } from "@/components/icons";
import BotGame from "@/components/BotGame";
import OnlineGame from "@/components/OnlineGame";

function Play() {
  const params = useSearchParams();
  const router = useRouter();
  const invite = params.get("join");
  const tab = invite || params.get("tab") === "online" ? "online" : "bots";
  const setTab = (id: string) => router.replace(id === "online" ? "/play?tab=online" : "/play");
  const tabs = (
    <div className={`relative flex items-center justify-center gap-2 h-12 bg-black/20 ${tab === "online" ? "rounded-lg shrink-0" : ""}`}>
      {tab === "bots" ? Icons.bots(24) : Icons.friends(24)}
      <h1 className="font-extrabold text-[17px]">{tab === "bots" ? "Play Bots" : "Play Online"}</h1>
      <button type="button" aria-label={tab === "bots" ? "Switch to online play" : "Switch to bot play"} onClick={() => setTab(tab === "bots" ? "online" : "bots")} className="absolute right-3 min-h-10 inline-flex items-center rounded-lg px-2 text-xs font-bold text-muted hover:text-ink">{tab === "bots" ? "Online →" : "Bots →"}</button>
    </div>
  );
  return tab === "bots" ? <BotGame tabs={tabs} /> : <OnlineGame tabs={tabs} invite={invite} />;
}

export default function PlayPage() {
  return (
    <Suspense fallback={<div className="panel p-4" role="status">Loading play…</div>}>
      <Play />
    </Suspense>
  );
}
