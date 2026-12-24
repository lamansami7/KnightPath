"use client";

import { useEffect, useState } from "react";

export interface Prefs {
  theme: "navy" | "charcoal" | "light";
  threads: "auto" | "1" | "2" | "3" | "4";
  sidebar: "open" | "mini";
  board: "green" | "brown" | "blue" | "purple" | "slate";
  pieces: "neo" | "tatiana" | "cburnett";
  sound: boolean;
  speak: boolean;
  coords: boolean;
  dots: boolean;
  anim: "off" | "fast" | "slow";
}

const DEFAULTS: Prefs = { theme: "navy", threads: "auto", sidebar: "open", board: "green", pieces: "neo", sound: true, speak: false, coords: true, dots: true, anim: "fast" };
const KEY = "kp-prefs-v3";

export function readPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export function applyPrefs(p: Prefs) {
  document.documentElement.classList.toggle("light", p.theme === "light");
  document.documentElement.classList.toggle("charcoal", p.theme === "charcoal");
  document.documentElement.dataset.board = p.board;
  document.documentElement.dataset.anim = p.anim;
}

export function savePrefs(patch: Partial<Prefs>) {
  const next = { ...readPrefs(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  applyPrefs(next);
  window.dispatchEvent(new Event("kp-prefs"));
}

export function usePrefs(): Prefs {
  const [prefs, setPrefs] = useState(DEFAULTS);
  useEffect(() => {
    const update = () => setPrefs(readPrefs());
    update();
    window.addEventListener("kp-prefs", update);
    return () => window.removeEventListener("kp-prefs", update);
  }, []);
  return prefs;
}
