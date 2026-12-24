"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount } from "./account";
import { getJson } from "@/lib/api-client";
import type { Log } from "@/lib/training/plan";

export interface ProgressData {
  progress: { kind: string; itemId: string; completed: boolean | null; score: number | null; updatedAt: string }[];
  attempts: { puzzleId: string; theme: string | null; rating: number | null; solved: boolean; createdAt: string }[];
  logs: Log[];
}

const EMPTY: ProgressData = { progress: [], attempts: [], logs: [] };

export function useProgress() {
  const { user, ready } = useAccount();
  const signedIn = !!user && !user.isAnonymous;
  const [data, setData] = useState<ProgressData>(EMPTY);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!ready) return;
    if (!signedIn) {
      queueMicrotask(() => {
        setData(EMPTY);
        setError("");
        setLoaded(true);
      });
      return;
    }
    let live = true;
    getJson<ProgressData>("/api/progress")
      .then((r) => live && (setData(r), setError("")))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [tick, ready, signedIn]);
  return { ...data, error, loaded, reload: useCallback(() => setTick((t) => t + 1), []) };
}
