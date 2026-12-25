/** Client for the official Chess.com Published-Data API (public data only). */

const HEADERS = { "User-Agent": "KnightPath/3.0 (free chess training app)", Accept: "application/json" };

export class ChessComError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface ChessComGame {
  url: string;
  pgn?: string;
  time_class: string;
  rules: string;
  end_time: number;
  rated?: boolean;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Requests are made one at a time, and a 429 is retried with a short back-off. */
export async function chessCom<T>(url: string, cacheSeconds = 0): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000), ...(cacheSeconds ? { next: { revalidate: cacheSeconds } } : { cache: "no-store" as const }) });
    } catch {
      throw new ChessComError("Could not reach Chess.com. Try again, or import PGN files manually.", 502);
    }
    if (res.status === 429 && attempt < 2) {
      await wait(1500 * (attempt + 1));
      continue;
    }
    if (res.status === 404) throw new ChessComError("That Chess.com username was not found. Check the spelling.", 404);
    if (res.status === 429) throw new ChessComError("Chess.com is rate-limiting requests. Wait a minute and try again.", 429);
    if (!res.ok) throw new ChessComError(`Chess.com returned an error (${res.status}). Try again shortly.`, 502);
    return res.json() as Promise<T>;
  }
}

export const playerUrl = (username: string) => `https://api.chess.com/pub/player/${username.toLowerCase()}`;

export async function fetchArchives(username: string): Promise<string[]> {
  const data = await chessCom<{ archives?: string[] }>(`${playerUrl(username)}/games/archives`);
  return Array.isArray(data?.archives) ? data.archives.filter((a) => typeof a === "string") : [];
}

/** "2026/12" for an archive URL. */
export const monthOf = (archiveUrl: string) => archiveUrl.split("/").slice(-2).join("/");

export async function fetchMonth(username: string, month: string): Promise<ChessComGame[]> {
  // Finished months never change, so they can be cached for a day.
  const now = new Date();
  const current = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const data = await chessCom<{ games?: ChessComGame[] }>(`${playerUrl(username)}/games/${month}`, month < current ? 86400 : 0);
  if (!Array.isArray(data?.games)) return [];
  return data.games.filter((g) => g && g.rules === "chess" && typeof g.pgn === "string" && g.pgn.trim().length > 0);
}

export function errorResponse(e: unknown) {
  if (e instanceof ChessComError) return Response.json({ error: e.message }, { status: e.status });
  console.error("chess.com request failed", e);
  return Response.json({ error: "The import failed unexpectedly. Please try again." }, { status: 500 });
}
