let session: Promise<void> | null = null;

/** Create the guest session exactly once before any data request. */
export function ensureSession(): Promise<void> {
  session ??= fetch("/api/auth/guest", { credentials: "include" }).then((r) => {
    if (!r.ok) {
      session = null;
      throw new Error("Could not start a session. Please reload.");
    }
  });
  return session;
}

export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  if (!/\/api\/auth\/(login|logout|signup)/.test(path)) await ensureSession();
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const getJson = <T = unknown>(path: string) => api<T>(path);
export const postJson = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
export const patchJson = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) });
export const deleteJson = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });
