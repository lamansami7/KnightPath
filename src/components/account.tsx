"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getJson, postJson } from "@/lib/api-client";
import type { SafeUser } from "@/lib/auth";
import type { GameRow } from "@/lib/types";

export const DEFAULT_CHESSCOM_USERNAME = "losewin771";

export type Ratings = Record<"rapid" | "blitz" | "bullet" | "daily", number | null>;

export interface SyncResult {
  username: string;
  imported: number;
  found: number;
  warning?: string;
  ratings: Ratings;
}

interface Account {
  user: SafeUser | null;
  ratings: Ratings | null;
  syncing: boolean;
  syncNote: string;
  syncError: string;
  version: number;
  refresh: () => Promise<void>;
  bump: () => void;
  sync: (username: string, months: number) => Promise<SyncResult | null>;
  disconnect: () => Promise<void>;
}

const Ctx = createContext<Account | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [ratings, setRatings] = useState<Ratings | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [syncError, setSyncError] = useState("");
  const [version, setVersion] = useState(0);
  const started = useRef(false);

  const refresh = useCallback(async () => {
    const r = await getJson<{ user: SafeUser | null }>("/api/auth/me");
    setUser(r.user);
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const sync = useCallback(
    async (username: string, months: number) => {
      setSyncing(true);
      setSyncError("");
      setSyncNote(`Syncing ${username} from Chess.com…`);
      try {
        const r = await postJson<SyncResult>("/api/chesscom/sync", { username, months });
        setRatings(r.ratings);
        localStorage.setItem("kp-ratings", JSON.stringify(r.ratings));
        localStorage.removeItem("kp-disconnected");
        setSyncNote(r.warning ?? (r.imported ? `${r.imported} new game${r.imported === 1 ? "" : "s"} imported` : "Games are up to date"));
        await refresh();
        bump();
        return r;
      } catch (e) {
        setSyncNote("");
        setSyncError(e instanceof Error ? e.message : "Sync failed.");
        return null;
      } finally {
        setSyncing(false);
      }
    },
    [bump, refresh],
  );

  const disconnect = useCallback(async () => {
    await fetch("/api/auth/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chesscomUsername: "" }) });
    localStorage.setItem("kp-disconnected", "1");
    localStorage.removeItem("kp-ratings");
    setRatings(null);
    setSyncNote("");
    await refresh();
  }, [refresh]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    queueMicrotask(() => {
      try {
        const saved = localStorage.getItem("kp-ratings");
        if (saved) setRatings((current) => current ?? JSON.parse(saved));
      } catch {
        localStorage.removeItem("kp-ratings");
      }
    });
    getJson<{ user: SafeUser | null }>("/api/auth/me")
      .then((r) => {
        setUser(r.user);
        const name = r.user?.chesscomUsername ?? (localStorage.getItem("kp-disconnected") ? null : DEFAULT_CHESSCOM_USERNAME);
        // Respect Chess.com's limits: only refresh automatically when the data is stale.
        const fresh = r.user?.lastSyncAt && Date.now() - new Date(r.user.lastSyncAt).getTime() < 15 * 60_000 && localStorage.getItem("kp-ratings");
        if (name && !fresh) void sync(name, r.user?.chesscomUsername ? 2 : 0);
      })
      .catch((e) => setSyncError(e.message));
  }, [sync]);

  return <Ctx.Provider value={{ user, ratings, syncing, syncNote, syncError, version, refresh, bump, sync, disconnect }}>{children}</Ctx.Provider>;
}

export function useAccount(): Account {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("AccountProvider missing");
  return ctx;
}

export function useGames(withAnalysis = false) {
  const { version } = useAccount();
  const [games, setGames] = useState<GameRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      const r = await getJson<{ games: GameRow[] }>(`/api/games${withAnalysis ? "?analysis=1" : ""}`);
      setGames(r.games);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load games.");
    } finally {
      setLoading(false);
    }
  }, [withAnalysis]);
  useEffect(() => {
    const t = setTimeout(reload, 0);
    return () => clearTimeout(t);
  }, [reload, version]);
  return { games, loading, error, reload };
}
