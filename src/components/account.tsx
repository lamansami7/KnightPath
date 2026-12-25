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
  ratings: Ratings | null;
  syncing: boolean;
  syncNote: string;
  syncError: string;
  version: number;
  /** True once the initial session lookup has finished (successfully or not). */
  ready: boolean;
  refresh: () => Promise<SafeUser | null>;
  bump: () => void;
  sync: (username: string, months: number) => Promise<SyncResult | null>;
  disconnect: () => Promise<void>;
}

const Ctx = createContext<Account | null>(null);

const RATING_CACHE_PREFIX = "kp-ratings:";
const LEGACY_RATING_KEY = "kp-ratings";
const LEGACY_DISCONNECT_KEY = "kp-disconnected";

function ratingsCacheKey(userId: string): string {
  return `${RATING_CACHE_PREFIX}${userId}`;
}

function normalizeRatings(value: unknown): Ratings | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const pick = (key: keyof Ratings): number | null => {
    const v = raw[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  return { rapid: pick("rapid"), blitz: pick("blitz"), bullet: pick("bullet"), daily: pick("daily") };
}

function readRatingsCache(userId: string): Ratings | null {
  try {
    const raw = localStorage.getItem(ratingsCacheKey(userId));
    return raw ? normalizeRatings(JSON.parse(raw)) : null;
  } catch {
    try {
      localStorage.removeItem(ratingsCacheKey(userId));
    } catch {
      // Ignore storage errors; ratings are only a cache.
    }
    return null;
  }
}

function writeRatingsCache(userId: string, ratings: Ratings): void {
  try {
    localStorage.setItem(ratingsCacheKey(userId), JSON.stringify(ratings));
  } catch {
    // Ignore quota/private-mode errors; the in-memory ratings still render.
  }
}

function clearRatingsCaches(userId?: string | null): void {
  try {
    if (userId) localStorage.removeItem(ratingsCacheKey(userId));
    // Older builds stored one browser-global ratings payload. Remove it so a
    // different account on the same browser can never inherit those ratings.
    localStorage.removeItem(LEGACY_RATING_KEY);
    localStorage.removeItem(LEGACY_DISCONNECT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [ratings, setRatings] = useState<Ratings | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState("");
  const [syncError, setSyncError] = useState("");
  const [version, setVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const userRef = useRef<SafeUser | null>(null);
  const syncingRef = useRef(false);

  const refresh = useCallback(async () => {
    const r = await getJson<{ user: SafeUser | null }>("/api/auth/me");
    userRef.current = r.user;
    setUser(r.user);
    return r.user;
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const sync = useCallback(
    async (username: string, months: number) => {
      const name = username.trim();
      if (!name) {
        setSyncError("Enter your Chess.com username first.");
        return null;
      }
      if (syncingRef.current) return null;
      syncingRef.current = true;
      setSyncing(true);
      setSyncError("");
      setSyncNote(`Syncing ${name} from Chess.com…`);
      try {
        const r = await postJson<SyncResult>("/api/chesscom/sync", { username: name, months });
        const normalized = normalizeRatings(r.ratings) ?? r.ratings;
        setRatings(normalized);
        const current = await refresh().catch(() => userRef.current);
        const userId = current?.id ?? userRef.current?.id;
        if (userId) writeRatingsCache(userId, normalized);
        // Remove only pre-scoping legacy keys; the scoped cache above stays.
        clearRatingsCaches(null);
        setSyncNote(r.warning ?? (r.imported ? `${r.imported} new game${r.imported === 1 ? "" : "s"} imported` : "Games are up to date"));
        bump();
        return r;
      } catch (e) {
        setSyncNote("");
        setSyncError(e instanceof Error ? e.message : "Sync failed.");
        return null;
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [bump, refresh],
  );

  const disconnect = useCallback(async () => {
    try {
      // Use the shared API client so a failed PATCH is surfaced instead of
      // optimistically pretending the server-side connection was removed.
      await patchJson("/api/auth/profile", { chesscomUsername: "" });
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : "Could not disconnect Chess.com.");
      return;
    }
    const current = await refresh().catch(() => userRef.current);
    clearRatingsCaches(current?.id ?? userRef.current?.id);
    setRatings(null);
    setSyncError("");
    setSyncNote("");
  }, [refresh]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    getJson<{ user: SafeUser | null }>("/api/auth/me")
      .then((r) => {
        userRef.current = r.user;
        setUser(r.user);
        clearRatingsCaches(null);
        const cached = r.user ? readRatingsCache(r.user.id) : null;
        if (cached) setRatings(cached);
        // Never invent a Chess.com identity for a signed-in account. Only a
        // username already saved on that user's server profile may auto-sync.
        const name = r.user?.chesscomUsername ?? null;
        // Respect Chess.com's limits: only refresh automatically when the data is stale.
        const fresh = !!r.user?.lastSyncAt && Date.now() - new Date(r.user.lastSyncAt).getTime() < 15 * 60_000 && !!cached;
        if (name && !fresh) void sync(name, 2);
      })
      .catch((e) => setSyncError(e.message))
      .finally(() => setReady(true));
  }, [sync]);

  return <Ctx.Provider value={{ user, ratings, syncing, syncNote, syncError, version, ready, refresh, bump, sync, disconnect }}>{children}</Ctx.Provider>;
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
  const requestSeq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++requestSeq.current;
    try {
      const query = withAnalysis ? "?analysis=1&pgn=1" : "";
      const r = await getJson<{ games: GameRow[] }>(`/api/games${query}`);
      if (requestSeq.current !== mine) return;
      setGames(r.games);
      setError("");
    } catch (e) {
      if (requestSeq.current !== mine) return;
      setError(e instanceof Error ? e.message : "Could not load games.");
    } finally {
      if (requestSeq.current === mine) setLoading(false);
    }
  }, [withAnalysis]);
  useEffect(() => {
    const t = setTimeout(reload, 0);
    return () => clearTimeout(t);
  }, [reload, version]);
  return { games, loading, error, reload };
}
