"use client";

import { useState } from "react";
import { useAccount } from "@/components/account";
import { AppearanceOptions } from "@/components/QuickSettings";
import { Chips, PageTitle } from "@/components/ui";
import { patchJson } from "@/lib/api-client";
import { savePrefs, usePrefs } from "@/lib/prefs";

export default function SettingsPage() {
  const { user, refresh } = useAccount();
  const prefs = usePrefs();
  const [error, setError] = useState("");
  return (
    <div className="max-w-xl mx-auto space-y-4">
      <PageTitle title="Settings" />
      <div className="panel p-5 space-y-5">
        <div><p className="font-bold mb-2">Appearance</p><Chips value={prefs.theme} onChange={(theme) => savePrefs({ theme })} options={[["navy", "Navy & gold"], ["charcoal", "Charcoal"], ["light", "Light"]]} /></div>
        <AppearanceOptions />
        <div>
          <p className="font-bold mb-1">Analysis engines</p>
          <p className="text-xs text-muted mb-2">How many Stockfish copies review a game at once. Choose 1 on a slow Chromebook.</p>
          <Chips value={prefs.threads} onChange={(threads) => savePrefs({ threads })} options={[["auto", "Automatic"], ["1", "1"], ["2", "2"], ["4", "4"]]} />
        </div>
        <div>
          <p className="font-bold mb-2">Daily training time</p>
          <Chips value={user?.dailyMinutes ?? 30} onChange={(dailyMinutes) => patchJson("/api/auth/profile", { dailyMinutes }).then(refresh).catch((e) => setError(e.message))} options={[[10, "10 min"], [20, "20 min"], [30, "30 min"], [45, "45 min"], [60, "60 min"]]} />
          {error && <p className="text-sm text-danger mt-1">{error}</p>}
        </div>
      </div>
      <p className="text-xs text-muted">Piece art: “Neo” is original KnightPath artwork; “Tatiana” by sadsnake1 (CC BY-NC-SA 4.0) and “Cburnett” by Colin M.L. Burnett (GPLv2+), via Lichess. Engine: Stockfish (GPLv3). Puzzles: Lichess database (CC0). KnightPath is not affiliated with Chess.com.</p>
    </div>
  );
}
