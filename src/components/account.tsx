"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getJson, patchJson, postJson } from "@/lib/api-client";
import type { SafeUser } from "@/lib/auth";
import type { GameRow } from "@/lib/types";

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
  /** True once the initial “who am I?” request has settled. */
  ready: boolean;
  ratings: Ratings | null;
  setRatings: (r: Ratings | null) => void;
  syncing: boolean;
  syncNote: string;
  syncError: string;
  version: number;
  refresh: () => Promise<SafeUser | null>;
  bump: () => void;
  sync: (username: string, months: number) => Promise<SyncResult | null>;
  disconnect: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<Account | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [ready, setReady] = useState(false);
  const [ratings, setRatings] = useState<Ratings | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [syncError, setSyncError] = useState("");
  const [version, setVersion] = useState(0);
  const started = useRef(false);

  const refresh = useCallback(async () => {
    const r = await getJson<{ user: SafeUser | null }>("/api/auth/me");
    setUser(r.user);
    setReady(true);
    return r.user;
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
    try {
      await patchJson("/api/auth/profile", { chesscomUsername: "" });
      setRatings(null);
      setSyncNote("");
      setSyncError("");
      await refresh();
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : "Could not disconnect Chess.com.");
    }
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await postJson("/api/auth/logout");
    } catch {
      // The cookie is cleared server-side even if the response is lost.
    }
    setUser(null);
    setRatings(null);
    setSyncNote("");
    setSyncError("");
    bump();
  }, [bump]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // No account is created for visitors, and nothing syncs automatically:
    // a Chess.com name only ever comes from the signed-in user's own profile.
    getJson<{ user: SafeUser | null }>("/api/auth/me")
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  return (
    <Ctx.Provider value={{ user, ready, ratings, setRatings, syncing, syncNote, syncError, version, refresh, bump, sync, disconnect, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAccount(): Account {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("AccountProvider missing");
  return ctx;
}

export function useGames(withAnalysis = false) {
  const { user, ready, version } = useAccount();
  const signedIn = !!user && !user.isAnonymous;
  const [games, setGames] = useState<GameRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!ready) return;
    if (!signedIn) {
      setGames([]);
      setError("");
      setLoading(false);
      return;
    }
    try {
      const r = await getJson<{ games: GameRow[] }>(`/api/games${withAnalysis ? "?analysis=1" : ""}`);
      setGames(r.games);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load games.");
    } finally {
      setLoading(false);
    }
  }, [withAnalysis, ready, signedIn]);
  useEffect(() => {
    const t = setTimeout(reload, 0);
    return () => clearTimeout(t);
  }, [reload, version]);
  return { games, loading, error, reload };
}
