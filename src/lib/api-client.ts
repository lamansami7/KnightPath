/**
 * Every data request requires a real KnightPath session (from signup/login).
 * Visitors without an account get a clear 401 instead of a silently created
 * guest account.
 */
export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const serverError = (data as { error?: string }).error;
    const message =
      res.status === 401 && (!serverError || serverError === "Unauthorized")
        ? "Please log in to continue — create a free account if you don't have one yet."
        : serverError ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

let progressWarned = false;

/**
 * Save training progress. Visitors can practise freely; only the saving needs
 * an account, so a 401 raises one friendly toast (via ToastProvider) instead
 * of failing silently on every puzzle.
 */
export function saveProgress(body: unknown): Promise<boolean> {
  return postJson("/api/progress", body)
    .then(() => true)
    .catch((e: unknown) => {
      if (!progressWarned && e instanceof Error && /log in/i.test(e.message)) {
        progressWarned = true;
        window.dispatchEvent(new CustomEvent("kp-auth-required"));
      }
      return false;
    });
}

export const getJson = <T = unknown>(path: string) => api<T>(path);
export const postJson = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
export const patchJson = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) });
export const deleteJson = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });
