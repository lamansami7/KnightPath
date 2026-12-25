export class ApiError extends Error {
  status: number;
  data: Record<string, unknown> | null;

  constructor(message: string, status: number, data: Record<string, unknown> | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

let session: Promise<void> | null = null;

export function resetSessionCache() {
  session = null;
}

/** Create the guest session exactly once before any data request. */
export function ensureSession(): Promise<void> {
  if (!session) {
    session = fetch("/api/auth/guest", { credentials: "include" })
      .then((r) => {
        if (!r.ok) {
          session = null;
          throw new ApiError("Could not start a session. Please try again.", r.status);
        }
      })
      .catch((err) => {
        session = null;
        if (err instanceof ApiError) throw err;
        throw new ApiError("Network error while starting session. Check your connection and retry.", 0);
      });
  }
  return session;
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  if (!/\/api\/auth\/(login|logout|signup)/.test(path)) await ensureSession();

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
  } catch {
    throw new ApiError("Network error. Check your connection and try again.", 0);
  }

  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    if (res.status === 401) {
      resetSessionCache();
    }
    const serverMsg = typeof data?.error === "string" && data.error.trim() ? data.error.trim() : null;
    const fallback =
      res.status === 401
        ? "Your session expired. Please try again or refresh the page."
        : res.status === 403
          ? "You do not have permission to perform this action."
          : res.status === 404
            ? "The requested item was not found."
            : `Request failed (${res.status})`;
    throw new ApiError(serverMsg ?? fallback, res.status, data);
  }
  return (data ?? {}) as T;
}

export const getJson = <T = unknown>(path: string) => api<T>(path);
export const postJson = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
export const patchJson = <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) });
export const deleteJson = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });
