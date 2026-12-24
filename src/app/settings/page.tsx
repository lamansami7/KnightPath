"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAccount } from "@/components/account";
import { AppearanceOptions } from "@/components/QuickSettings";
import { Chips, PageTitle } from "@/components/ui";
import { patchJson, postJson } from "@/lib/api-client";
import { savePrefs, usePrefs } from "@/lib/prefs";

export default function SettingsPage() {
  const { user, refresh, logout } = useAccount();
  const router = useRouter();
  const prefs = usePrefs();
  const [error, setError] = useState("");
  const [current, setCurrent] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const signedIn = !!user && !user.isAnonymous;

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg("");
    if (nextPw.length < 8) return setPwMsg("Use at least 8 characters, with a letter and a number.");
    if (!/[A-Za-z]/.test(nextPw) || !/\d/.test(nextPw)) return setPwMsg("Add at least one letter and one number.");
    if (confirmPw !== nextPw) return setPwMsg("The two new passwords do not match.");
    setPwBusy(true);
    try {
      await postJson("/api/auth/change-password", { currentPassword: current, newPassword: nextPw, confirmPassword: confirmPw });
      setCurrent(""); setNextPw(""); setConfirmPw("");
      setPwMsg("Password changed. Other devices have been signed out.");
    } catch (err) {
      setPwMsg(err instanceof Error ? err.message : "Could not change your password.");
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <PageTitle title="Settings" sub={signedIn ? `Account: ${user.username ?? user.name}` : "Appearance works without an account; account settings need sign-in."} />
      <div className="panel p-5 space-y-5">
        <div><p className="font-bold mb-2">Theme</p><Chips value={prefs.theme} onChange={(theme) => savePrefs({ theme })} options={[["navy", "Navy & gold"], ["charcoal", "Charcoal"], ["light", "Light"]]} /></div>
        <AppearanceOptions />
        <div>
          <p className="font-bold mb-1">Analysis engines</p>
          <p className="text-xs text-muted mb-2">How many Stockfish copies review a game at once. Automatic stays light (at most 2) for Chromebooks — choose 1 if yours struggles, or more on a powerful machine.</p>
          <Chips value={prefs.threads} onChange={(threads) => savePrefs({ threads })} options={[["auto", "Automatic"], ["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"]]} />
        </div>
        {signedIn ? (
          <div>
            <p className="font-bold mb-2">Daily training time</p>
            <Chips value={user.dailyMinutes ?? 30} onChange={(dailyMinutes) => patchJson("/api/auth/profile", { dailyMinutes }).then(refresh).catch((e) => setError(e.message))} options={[[10, "10 min"], [20, "20 min"], [30, "30 min"], [45, "45 min"], [60, "60 min"]]} />
            {error && <p className="text-sm text-danger mt-1">{error}</p>}
          </div>
        ) : (
          <p className="text-sm text-muted">Daily training target is part of your account. <Link href="/auth/signup?next=%2Fsettings" className="text-gold font-bold">Create a free account</Link> or <Link href="/auth/login?next=%2Fsettings" className="text-gold font-bold">log in</Link> to set it.</p>
        )}
      </div>

      {signedIn && (
        <form className="panel p-5 space-y-3" onSubmit={changePassword}>
          <h2 className="font-extrabold">Change password</h2>
          <div>
            <label className="text-sm font-bold" htmlFor="pw-current">Current password</label>
            <input id="pw-current" type="password" className="input mt-1" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </div>
          <div>
            <label className="text-sm font-bold" htmlFor="pw-new">New password</label>
            <input id="pw-new" type="password" className="input mt-1" value={nextPw} onChange={(e) => setNextPw(e.target.value)} autoComplete="new-password" placeholder="8+ characters, a letter and a number" />
          </div>
          <div>
            <label className="text-sm font-bold" htmlFor="pw-confirm">Confirm new password</label>
            <input id="pw-confirm" type="password" className="input mt-1" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
          </div>
          {pwMsg && <p className={`text-sm ${pwMsg.startsWith("Password changed") ? "text-green" : "text-danger"}`} role="status">{pwMsg}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-gold" disabled={pwBusy || !current}>{pwBusy ? "Changing…" : "Change password"}</button>
            <button type="button" className="btn btn-gray" onClick={async () => { await logout(); router.push("/"); }}>Log out</button>
          </div>
        </form>
      )}
      <p className="text-xs text-muted">Piece art: “Neo” is original KnightPath artwork; “Tatiana” by sadsnake1 (CC BY-NC-SA 4.0) and “Cburnett” by Colin M.L. Burnett (GPLv2+), via Lichess. Engine: Stockfish (GPLv3). Puzzles: Lichess database (CC0). KnightPath is not affiliated with Chess.com.</p>
    </div>
  );
}
