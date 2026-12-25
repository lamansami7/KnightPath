"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getJson } from "@/lib/api-client";
import type { Log } from "@/lib/training/plan";

export interface ProgressData {
  progress: { kind: string; itemId: string; completed: boolean | null; score: number | null; updatedAt: string }[];
  attempts: { puzzleId: string; theme: string | null; rating: number | null; solved: boolean; createdAt: string }[];
  logs: Log[];
}

const EMPTY: ProgressData = { progress: [], attempts: [], logs: [] };

export function useProgress() {
  const [data, setData] = useState<ProgressData>(EMPTY);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  // Sequence guard: rapid reloads (e.g. two puzzle saves in a row) must not
  // let an older, slower response overwrite the newest one.
  const seqRef = useRef(0);
  useEffect(() => {
    const seq = ++seqRef.current;
    let live = true;
    getJson<ProgressData>("/api/progress")
      .then((r) => live && seqRef.current === seq && (setData(r), setError("")))
      .catch((e) => live && seqRef.current === seq && setError(e.message))
      .finally(() => live && seqRef.current === seq && setLoaded(true));
    return () => {
      live = false;
    };
  }, [tick]);
  return { ...data, error, loaded, reload: useCallback(() => setTick((t) => t + 1), []) };
}
