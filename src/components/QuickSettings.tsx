"use client";

import { useState } from "react";
import { Icons } from "./icons";
import { Piece } from "./Board";
import { Chips } from "./ui";
import Modal from "./Modal";
import { savePrefs, usePrefs, type Prefs } from "@/lib/prefs";
import { play } from "@/lib/sound";

export const BOARDS: Record<Prefs["board"], [string, string]> = {
  green: ["#ebecd0", "#739552"],
  brown: ["#f0d9b5", "#b58863"],
  blue: ["#eae9d2", "#4b7399"],
  purple: ["#efeff1", "#8476ba"],
  slate: ["#dee3e6", "#788a94"],
};

export function AppearanceOptions() {
  const prefs = usePrefs();
  return (
    <div className="space-y-4">
      <div>
        <p className="font-bold text-sm mb-2">Board</p>
        <div className="flex gap-2">
          {(Object.keys(BOARDS) as Prefs["board"][]).map((b) => (
            <button key={b} aria-label={`${b} board`} onClick={() => savePrefs({ board: b })} className={`grid grid-cols-2 w-11 h-11 rounded-md overflow-hidden ring-2 ${prefs.board === b ? "ring-gold" : "ring-transparent"}`}>
              {[0, 1, 1, 0].map((c, i) => <span key={i} style={{ background: BOARDS[b][c] }} />)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="font-bold text-sm mb-2">Pieces</p>
        <div className="flex gap-2">
          {(["neo", "tatiana", "cburnett"] as const).map((set) => (
            <button key={set} aria-label={`${set} pieces`} onClick={() => savePrefs({ pieces: set })} className={`flex rounded-md p-1 bg-[#739552] ring-2 ${prefs.pieces === set ? "ring-white" : "ring-transparent"}`}>
              {["wN", "bQ"].map((c) => <Piece key={c} code={c} set={set} className="w-9 h-9" />)}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="font-bold text-sm mb-2">Piece animation</p>
        <Chips value={prefs.anim} onChange={(anim) => savePrefs({ anim })} options={[["off", "Off"], ["fast", "Fast"], ["slow", "Slow"]]} />
      </div>
      {([["coords", "Board coordinates"], ["dots", "Show legal moves"], ["sound", "Move sounds"], ["speak", "Coach reads reviews aloud"]] as const).map(([k, label]) => (
        <label key={k} className="flex items-center justify-between text-sm font-bold">
          {label}
          <input type="checkbox" className="w-5 h-5 accent-gold" checked={prefs[k]} onChange={(e) => { savePrefs({ [k]: e.target.checked }); if (k === "sound") play("move"); }} />
        </label>
      ))}
    </div>
  );
}

export default function GearButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="text-muted hover:text-ink transition-transform hover:rotate-45 p-1" onClick={() => setOpen(true)} aria-label="Board settings">{Icons.gear(22)}</button>
      {open && (
        <Modal title="Board settings" onClose={() => setOpen(false)}>
          <AppearanceOptions />
        </Modal>
      )}
    </>
  );
}
