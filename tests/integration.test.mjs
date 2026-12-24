// Run against a started server: BASE_URL=http://localhost:3000 node --test tests/integration.test.mjs
// Requires a reachable DATABASE_URL (the server creates throw-away accounts).
// CHESSCOM_TEST_USER picks the public Chess.com profile used by the network tests.
import test from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const CHESSCOM_USER = process.env.CHESSCOM_TEST_USER ?? "erik";

/** A browser-like client with its own cookie jar and client address. */
function client(ip) {
  let cookie = "";
  return async (path, { method = "GET", body, headers = {} } = {}) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip, cookie, ...headers },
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
const short = String(run % 100000);
const ip = (n) => `10.${run % 250}.${n}.1`;
const alice = client(ip(1));
const bob = client(ip(2));
const PGN = `[Event "Test ${run}"]\n[White "Alice"]\n[Black "Bob"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`;
let gameId;

async function signup(c, who, password = "password123") {
  const r = await c("/api/auth/signup", {
    method: "POST",
    body: { username: who, email: `${who}${run}@example.com`, password, confirmPassword: password },
  });
  assert.equal(r.status, 200, `signup for ${who}: ${JSON.stringify(r.data)}`);
  return r.data.user;
}

test("visitors have no session and no silent guest account is created", async () => {
  const anon = client(ip(3));
  assert.equal((await anon("/api/auth/me")).data.user, null);
  assert.equal((await anon("/api/games")).status, 401);
  assert.equal((await anon("/api/auth/guest")).status, 404);
  assert.equal((await anon("/api/progress")).status, 401);
  assert.equal((await anon("/api/positions")).status, 401);
});

test("sign up, duplicate rejection and login by username or email", async () => {
  const user = await signup(alice, `alice${short}`);
  assert.equal(user.username, `alice${short}`);
  assert.equal(user.isAnonymous, false);
  // Duplicate username (case-insensitive) and duplicate email are rejected.
  const dupName = await client(ip(7))("/api/auth/signup", {
    method: "POST",
    body: { username: `ALICE${short}`, email: `other${run}@example.com`, password: "password123", confirmPassword: "password123" },
  });
  assert.equal(dupName.status, 409);
  const dupEmail = await client(ip(8))("/api/auth/signup", {
    method: "POST",
    body: { username: `someone${short}`, email: `alice${short}${run}@example.com`, password: "password123", confirmPassword: "password123" },
  });
  assert.equal(dupEmail.status, 409);
  // Weak passwords and mismatched confirmation are rejected.
  const fresh = client(ip(9));
  assert.equal((await fresh("/api/auth/signup", { method: "POST", body: { username: `weak${short}`, email: `weak${run}@example.com`, password: "abc", confirmPassword: "abc" } })).status, 400);
  assert.equal((await fresh("/api/auth/signup", { method: "POST", body: { username: `weak${short}`, email: `weak${run}@example.com`, password: "password123", confirmPassword: "password124" } })).status, 400);
  // Wrong password fails; username and email logins both work.
  assert.equal((await alice("/api/auth/login", { method: "POST", body: { identifier: `alice${short}`, password: "wrong-password" } })).status, 401);
  await alice("/api/auth/logout", { method: "POST" });
  assert.equal((await alice("/api/games")).status, 401);
  assert.equal((await alice("/api/auth/login", { method: "POST", body: { identifier: `alice${short}`, password: "password123" } })).status, 200);
  await alice("/api/auth/logout", { method: "POST" });
  assert.equal((await alice("/api/auth/login", { method: "POST", body: { email: `alice${short}${run}@example.com`, password: "password123" } })).status, 200);
  // Bob gets his own account for the isolation tests below.
  await signup(bob, `bob${short}`);
});

test("cross-site writes are blocked", async () => {
  const r = await alice("/api/games", { method: "POST", body: { pgn: PGN }, headers: { origin: "https://evil.example" } });
  assert.equal(r.status, 403);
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
  assert.equal((await alice("/api/auth/profile", { method: "PATCH", body: { username: "no good" } })).status, 400);
});

test("progress is saved per user", async () => {
  await alice("/api/progress", { method: "POST", body: { kind: "review", itemId: `${gameId}:3`, completed: true, score: 1, logTraining: true } });
  assert.equal((await alice("/api/progress")).data.progress[0].score, 1);
  assert.equal((await bob("/api/progress")).data.progress.length, 0);
});

test("login rate limit works", async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await client(ip(9))("/api/auth/login", { method: "POST", body: { identifier: "nobody", password: "nope" } });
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

test("Chess.com lookup is public; importing needs an account and skips duplicates", { skip: process.env.OFFLINE === "1" }, async () => {
  const anon = client(ip(10));
  assert.equal((await anon(`/api/chesscom/player?username=../x`)).status, 400);
  assert.equal((await anon(`/api/chesscom/player?username=nouser${run}`)).status, 404);
  const player = await anon(`/api/chesscom/player?username=${CHESSCOM_USER}`);
  assert.equal(player.status, 200);
  assert.ok(player.data.months.length > 0);
  const month = player.data.months[0];
  const preview = await anon(`/api/chesscom/month?username=${CHESSCOM_USER}&month=${month}`);
  assert.equal(preview.status, 200);
  const ids = preview.data.games.slice(0, 2).map((g) => g.id);
  // Visitors cannot import…
  assert.equal((await anon("/api/chesscom/import", { method: "POST", body: { username: CHESSCOM_USER, month, ids } })).status, 401);
  // …but a signed-in account can, once.
  const carol = client(ip(5));
  await signup(carol, `carol${short}`);
  const imported = await carol("/api/chesscom/import", { method: "POST", body: { username: CHESSCOM_USER, month, ids } });
  assert.equal(imported.data.imported, ids.length);
  assert.equal((await carol("/api/chesscom/import", { method: "POST", body: { username: CHESSCOM_USER, month, ids } })).data.duplicates, ids.length);
  assert.ok((await carol("/api/auth/me")).data.user.lastSyncAt);
});

test("Lichess import", { skip: process.env.OFFLINE === "1" }, async () => {
  const dave = client(ip(6));
  await signup(dave, `dave${short}`);
  const r = await dave("/api/lichess/sync", { method: "POST", body: { username: "thibault", max: 10 } });
  assert.equal(r.status, 200);
  assert.ok(r.data.imported > 0);
});
