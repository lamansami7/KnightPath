// Run against a started server: BASE_URL=http://localhost:3000 node --test tests/integration.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

/** A browser-like client with its own cookie jar and client address. */
function client(ip) {
  let cookie = "";
  return async (path, { method = "GET", body, headers = {} } = {}) => {
    const res = await fetch(BASE + path, {
      method,
      // Browsers always send Origin on writes; the API requires it (CSRF).
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip, cookie, origin: BASE, ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("kp_session="));
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data };
  };
}

const run = Date.now();
const ip = (n) => `10.${run % 250}.${n}.1`;
const alice = client(ip(1));
const bob = client(ip(2));
const PGN = `[Event "Test ${run}"]\n[White "Alice"]\n[Black "Bob"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`;
let gameId;

test("guest sessions are separate", async () => {
  const a = await alice("/api/auth/guest");
  const b = await bob("/api/auth/guest");
  assert.notEqual(a.data.user.id, b.data.user.id);
  assert.equal((await client(ip(3))("/api/games")).status, 401);
});

test("cross-site writes are blocked", async () => {
  const r = await alice("/api/games", { method: "POST", body: { pgn: PGN }, headers: { origin: "https://evil.example" } });
  assert.equal(r.status, 403);
});

test("writes without an Origin header are blocked", async () => {
  // Node's fetch sends no Origin by default — exactly the traffic the proxy
  // now rejects rather than trusts. The proxy runs before auth, so no
  // cookie is needed to observe the 403.
  const r = await fetch(BASE + "/api/games", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pgn: PGN }),
  });
  assert.equal(r.status, 403);
});

test("signup rotates the guest session token (fixation protection)", async () => {
  const call = async (path, { method = "GET", body, cookie = "" } = {}) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { "Content-Type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("kp_session="));
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, cookie: set ? set.split(";")[0] : "" };
  };
  const guest = await call("/api/auth/guest");
  assert.ok(guest.cookie, "guest session cookie issued");
  const email = `rot${run}@example.com`;
  const signed = await call("/api/auth/signup", {
    method: "POST",
    body: { email, password: "password123" },
    cookie: guest.cookie,
  });
  assert.equal(signed.status, 200);
  assert.ok(signed.cookie && signed.cookie !== guest.cookie, "session token rotated on signup");
  // The pre-signup (guest) token must no longer authenticate anyone.
  const stale = await call("/api/auth/me", { cookie: guest.cookie });
  assert.equal(stale.data.user, null);
  const fresh = await call("/api/auth/me", { cookie: signed.cookie });
  assert.equal(fresh.data.user.email, email);
});

test("PGN import, duplicate detection and export", async () => {
  const first = await alice("/api/games", { method: "POST", body: { pgn: PGN, playerName: "Alice" } });
  assert.equal(first.data.imported, 1);
  gameId = first.data.latestId;
  assert.equal((await alice("/api/games", { method: "POST", body: { pgn: PGN } })).data.duplicates, 1);
  assert.equal((await alice("/api/games", { method: "POST", body: { pgn: "not a game" } })).status, 400);
  assert.match((await alice(`/api/games/export?ids=${gameId}`)).data, /Qh4#/);
});

test("users cannot reach each other's games", async () => {
  assert.equal((await bob(`/api/games/${gameId}`)).status, 404);
  assert.equal((await bob(`/api/games/${gameId}`, { method: "PATCH", body: {} })).status, 404);
  await bob(`/api/games/${gameId}`, { method: "DELETE" });
  assert.equal((await alice(`/api/games/${gameId}`)).status, 200);
  assert.equal((await bob(`/api/games/export?ids=${gameId}`)).data, "");
});

test("bad input is rejected, not crashed on", async () => {
  assert.equal((await alice("/api/games/not-a-uuid")).status, 404);
  assert.equal((await alice(`/api/games/${gameId}`, { method: "PATCH", body: { analysis: { junk: true } } })).status, 400);
  assert.equal((await alice("/api/positions", { method: "POST", body: { fen: "junk" } })).status, 400);
  assert.equal((await alice("/api/progress", { method: "POST", body: { kind: "admin", itemId: "x" } })).status, 400);
  assert.equal((await alice("/api/auth/profile", { method: "PATCH", body: { avatar: "javascript:alert(1)" } })).status, 400);
});

test("progress is saved per user", async () => {
  await alice("/api/progress", { method: "POST", body: { kind: "review", itemId: `${gameId}:3`, completed: true, score: 1, logTraining: true } });
  assert.equal((await alice("/api/progress")).data.progress[0].score, 1);
  assert.equal((await bob("/api/progress")).data.progress.length, 0);
});

test("sign up keeps guest games; login, logout and rate limit work", async () => {
  const email = `it${run}@example.com`;
  assert.equal((await alice("/api/auth/signup", { method: "POST", body: { email, password: "password123" } })).status, 200);
  assert.equal((await alice("/api/games")).data.games.length, 1);
  await alice("/api/auth/logout", { method: "POST" });
  assert.equal((await alice("/api/games")).status, 401);
  assert.equal((await alice("/api/auth/login", { method: "POST", body: { email, password: "wrong-password" } })).status, 401);
  assert.equal((await alice("/api/auth/login", { method: "POST", body: { email, password: "password123" } })).status, 200);
  let last;
  for (let i = 0; i < 12; i++) last = await client(ip(9))("/api/auth/login", { method: "POST", body: { email, password: "nope" } });
  assert.equal(last.status, 429);
});

test("online moves are validated by the server and ids stay private", async () => {
  const { data } = await alice("/api/online", { method: "POST", body: { timeControl: "5+0" } });
  const url = `/api/online/${data.game.code}`;
  const joined = await bob(url, { method: "POST", body: { action: "join" } });
  assert.equal(joined.data.you, "b");
  assert.equal(JSON.stringify(joined.data).includes("UserId"), false);
  assert.equal((await client(ip(4))(url)).status, 401);
  assert.equal((await bob(url, { method: "POST", body: { uci: "e7e5" } })).status, 409);
  assert.equal((await alice(url, { method: "POST", body: { uci: "e2e5" } })).status, 400);
  assert.equal((await alice(url, { method: "POST", body: { uci: "e2e4" } })).status, 200);
  assert.equal((await alice(url, { method: "POST", body: { action: "draw-accept" } })).status, 409);
  assert.equal((await bob(url, { method: "POST", body: { action: "resign" } })).data.game.result, "1-0");
});

test("Chess.com lookup, month preview and selective import", { skip: process.env.OFFLINE === "1" }, async () => {
  const carol = client(ip(5));
  await carol("/api/auth/guest");
  assert.equal((await carol("/api/chesscom/player?username=../x")).status, 400);
  assert.equal((await carol(`/api/chesscom/player?username=nouser${run}`)).status, 404);
  const player = await carol("/api/chesscom/player?username=losewin771");
  assert.equal(player.status, 200);
  const month = player.data.months[0];
  const preview = await carol(`/api/chesscom/month?username=losewin771&month=${month}`);
  const ids = preview.data.games.slice(0, 2).map((g) => g.id);
  const imported = await carol("/api/chesscom/import", { method: "POST", body: { username: "losewin771", month, ids } });
  assert.equal(imported.data.imported, ids.length);
  assert.equal((await carol("/api/chesscom/import", { method: "POST", body: { username: "losewin771", month, ids } })).data.duplicates, ids.length);
  assert.ok((await carol("/api/auth/me")).data.user.lastSyncAt);
});

test("Lichess import", { skip: process.env.OFFLINE === "1" }, async () => {
  const dave = client(ip(6));
  await dave("/api/auth/guest");
  const r = await dave("/api/lichess/sync", { method: "POST", body: { username: "thibault", max: 10 } });
  assert.equal(r.status, 200);
  assert.ok(r.data.imported > 0);
});
