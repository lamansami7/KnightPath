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
  const [saved, setSaved] = useState("");
  const updateDailyMinutes = async (dailyMinutes: number) => {
    setError("");
    setSaved("");
    try {
      await patchJson("/api/auth/profile", { dailyMinutes });
      await refresh();
      setSaved("Daily training time updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings.");
    }
  };
  return (
    <div className="max-w-xl mx-auto space-y-4">
      <PageTitle title="Settings" sub="Make KnightPath comfortable for your device and learning routine." />
      <div className="panel p-5 space-y-5">
        <section aria-labelledby="appearance-heading">
          <h2 id="appearance-heading" className="font-extrabold text-lg mb-2">Appearance</h2>
          <Chips label="Color theme" value={prefs.theme} onChange={(theme) => savePrefs({ theme })} options={[["navy", "Navy & gold"], ["charcoal", "Charcoal"], ["light", "Light"]]} />
        </section>
        <AppearanceOptions />
        <section aria-labelledby="engine-heading">
          <h2 id="engine-heading" className="font-extrabold text-lg mb-1">Analysis engines</h2>
          <p className="text-xs text-muted mb-2">How many Stockfish copies review a game at once. Choose 1 on a slow Chromebook.</p>
          <Chips label="Engine threads" value={prefs.threads} onChange={(threads) => savePrefs({ threads })} options={[["auto", "Automatic"], ["1", "1"], ["2", "2"], ["4", "4"]]} />
        </section>
        <section aria-labelledby="training-heading">
          <h2 id="training-heading" className="font-extrabold text-lg mb-2">Daily training time</h2>
          <Chips label="Daily training minutes" value={user?.dailyMinutes ?? 30} onChange={(dailyMinutes) => void updateDailyMinutes(dailyMinutes)} options={[[10, "10 min"], [20, "20 min"], [30, "30 min"], [45, "45 min"], [60, "60 min"]]} />
          {error && <p className="text-sm text-danger mt-2" role="alert">{error}</p>}
          {saved && <p className="text-sm text-success mt-2" role="status">{saved}</p>}
        </section>
      </div>
      <p className="text-xs text-muted">Piece art: “Neo” is original KnightPath artwork; “Tatiana” by sadsnake1 (CC BY-NC-SA 4.0) and “Cburnett” by Colin M.L. Burnett (GPLv2+), via Lichess. Engine: Stockfish (GPLv3). Puzzles: Lichess database (CC0). KnightPath is not affiliated with Chess.com.</p>
    </div>
  );
}
