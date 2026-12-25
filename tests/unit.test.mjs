// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/unit.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Chess, validateFen } from "chess.js";

const { rateLimit, clientKey, rateLimitSize, MAX_RATE_LIMIT_KEYS } = await import("@/lib/server/rate-limit");
const { sameOrigin, isUuid, isUsername, isHttpsUrl } = await import("@/lib/server/validate");
const { replayPgn, splitPgnGames, classifyTimeControl, openingFromUrl } = await import("@/lib/chess/pgn");
const { dailyPlan, streak } = await import("@/lib/training/plan");
const { buildQueue, statusOf } = await import("@/lib/training/queue");
const { exchangeGain, forkTargets } = await import("@/lib/chess/tactics");
const { pawnWeaknesses, strategicFlags, detectWeaknesses } = await import("@/lib/chess/weaknesses");
const { chooseWorkers, winChance, formatEval } = await import("@/lib/chess/engine");
const { annotatedPgn } = await import("@/lib/chess/export");
const { explainSolution } = await import("@/lib/chess/explain");
const { PUZZLES } = await import("@/lib/chess/puzzles");
const { LESSONS, LESSON_TASKS, LESSON_DEMOS, COURSES } = await import("@/lib/chess/lessons");
const { OPENINGS } = await import("@/lib/chess/openings");
const { ENDGAMES } = await import("@/lib/chess/endgames");
const { userResult, opponentRating, userRating } = await import("@/lib/types");

test("result/rating helpers treat an unknown user colour as unknown, not Black", () => {
  const base = {
    id: "g1", pgn: "", date: null, white: "Alice", black: "Bob",
    whiteRating: 1500, blackRating: 1700, result: "1-0", timeControl: "600+0",
    timeClass: "rapid", eco: null, opening: null, source: "local", userColor: null,
    opponent: "Bob", externalId: null, analyzed: false, accuracyWhite: null,
    accuracyBlack: null, analysis: null, createdAt: new Date(0),
  };
  // A drawn imported game whose colour we could not attribute must not be
  // silently scored as a win/loss for the signed-in player.
  assert.equal(userResult({ ...base, result: "1/2-1/2" }), null);
  assert.equal(userResult({ ...base, result: "1-0" }), null);
  assert.equal(userResult({ ...base, userColor: "w" }), "win");
  assert.equal(userResult({ ...base, userColor: "b" }), "loss");
  assert.equal(userResult({ ...base, userColor: "b", result: "0-1" }), "win");
  assert.equal(opponentRating({ ...base, userColor: "w" }), 1700);
  assert.equal(opponentRating({ ...base, userColor: "b" }), 1500);
  assert.equal(opponentRating(base), null);
  assert.equal(userRating({ ...base, userColor: "w" }), 1500);
  assert.equal(userRating(base), null);
});

test("rate limiter blocks after the limit and resets", () => {
  assert.equal(rateLimit("k", 2, 1000, 0).ok, true);
  assert.equal(rateLimit("k", 2, 1000, 1).ok, true);
  assert.equal(rateLimit("k", 2, 1000, 2).ok, false);
  assert.equal(rateLimit("k", 2, 1000, 1001).ok, true);
});

test("rate limiter store is hard-bounded against distinct-key floods", () => {
  // Attackers can mint arbitrary keys (e.g. forged forwarded-for values);
  // the map must never grow past the cap.
  for (let i = 0; i < MAX_RATE_LIMIT_KEYS + 500; i++) {
    rateLimit(`flood:${i}`, 5, 60_000, 10_000);
  }
  assert.ok(rateLimitSize() <= MAX_RATE_LIMIT_KEYS, `size ${rateLimitSize()} exceeds cap`);
});

test("clientKey trusts the rightmost forwarded-for entry", () => {
  // Earlier entries are client-supplied and forgeable; proxies append.
  const req = new Request("https://app.test/api/auth/login", {
    headers: { "x-forwarded-for": "spoofed, 203.0.113.9, 198.51.100.7" },
  });
  assert.equal(clientKey(req), "198.51.100.7");
  const single = new Request("https://app.test/", { headers: { "x-forwarded-for": "203.0.113.9" } });
  assert.equal(clientKey(single), "203.0.113.9");
  const none = new Request("https://app.test/");
  assert.equal(clientKey(none), "local");
});

test("request validation", () => {
  assert.equal(sameOrigin("https://app.test", ["app.test"]), true);
  assert.equal(sameOrigin("https://evil.test", ["app.test"]), false);
  assert.equal(sameOrigin(null, ["app.test"]), false);
  assert.equal(sameOrigin("", ["app.test"]), false);
  assert.equal(sameOrigin("null", ["app.test"]), false);
  assert.equal(isUuid("23ece952-62f3-4bb3-9ab1-8fb424d7da11"), true);
  assert.equal(isUuid("1 or 1=1"), false);
  assert.equal(isUsername("losewin771"), true);
  assert.equal(isUsername("../etc"), false);
  assert.equal(isHttpsUrl("javascript:alert(1)"), false);
});

test("PGN parsing handles several games, clocks and time controls", () => {
  const two = '[Event "A"]\n\n1. e4 {[%clk 0:10:00]} e5 *\n\n[Event "B"]\n\n1. d4 d5 *';
  assert.equal(splitPgnGames(two).length, 2);
  assert.deepEqual(replayPgn(splitPgnGames(two)[0]).moves.map((m) => m.san), ["e4", "e5"]);
  assert.equal(replayPgn("nonsense"), null);
  assert.equal(classifyTimeControl("600"), "rapid");
  assert.equal(classifyTimeControl("180+2"), "blitz");
  assert.equal(classifyTimeControl("60"), "bullet");
  assert.equal(classifyTimeControl("1/86400"), "daily");
  assert.equal(openingFromUrl("https://www.chess.com/openings/Sicilian-Defense-2.Nf3"), "Sicilian Defense");
});

test("daily plan follows the weakness and counts today's work", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  const logs = [{ activity: "tactics", createdAt: now.toISOString() }];
  const plan = dailyPlan(logs, 40, { category: "Endgame", themes: ["endgame"] }, now);
  assert.equal(plan[0].done, 1);
  assert.equal(plan[0].target, 10);
  assert.equal(plan[0].href, "/tactics?theme=foryou");
  assert.equal(plan[2].activity, "endgame");
});

test("streak survives a day not yet trained and breaks on a gap", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  const on = (d) => ({ activity: "tactics", createdAt: `2026-03-${d}T12:00:00Z` });
  assert.equal(streak([on("09"), on("08")], now), 2);
  assert.equal(streak([on("07")], now), 0);
});

test("spaced repetition: failed first, solved ones wait", () => {
  const now = Date.parse("2026-03-10T00:00:00Z");
  const items = [{ key: "a" }, { key: "b" }, { key: "c" }];
  const records = [
    { itemId: "b", completed: true, score: 1, updatedAt: "2026-03-09T12:00:00Z" },
    { itemId: "c", completed: false, score: 0, updatedAt: "2026-03-09T12:00:00Z" },
  ];
  const { queue, scheduled } = buildQueue(items, records, now);
  assert.deepEqual(queue.map((i) => i.key), ["c", "a"]);
  assert.equal(scheduled, 1);
  assert.equal(statusOf(records[0], now + 86400000), "due");
});

test("exchange and fork detection", () => {
  assert.equal(exchangeGain(new Chess("4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1"), "d5"), 9);
  assert.equal(exchangeGain(new Chess("4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1"), "e5"), 0);
  const fork = new Chess("2q1k3/8/3N4/8/8/8/8/4K3 b - - 0 1");
  assert.deepEqual(forkTargets(fork, "d6", "w").sort(), ["k", "q"]);
});

test("strategic patterns", () => {
  assert.equal(pawnWeaknesses("4k3/8/8/8/8/2P5/2P5/4K3 w - - 0 1", "w"), 3);
  const flags = (fen, from, to, cls) => {
    const c = new Chess(fen);
    const m = c.move({ from, to });
    return strategicFlags(fen, c.fen(), { san: m.san, uci: from + to, cls, color: m.color });
  };
  assert.ok(flags("4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1", "f3", "e5", "blunder").includes("badExchange"));
  assert.ok(flags("7k/5K2/8/8/8/8/8/6Q1 w - - 0 1", "g1", "g6", "blunder").includes("stalemate"));
  assert.ok(flags("4k3/8/8/8/8/8/5PPP/6K1 w - - 0 1", "g2", "g4", "mistake").includes("kingSafety"));
});

test("a weakness needs evidence from at least two games", () => {
  const move = { ply: 1, san: "Qh5", uci: "d1h5", color: "w", cls: "blunder", tags: ["hanging"], text: "", bestSan: "e4" };
  const game = (id) => ({ id, userColor: "w", date: id, pgn: "1. e4 *", analysis: { version: 2, moves: [move] } });
  assert.equal(detectWeaknesses([game("1")]).length, 0);
  const found = detectWeaknesses([game("1"), game("2")]);
  assert.equal(found.find((w) => w.id === "hanging").games, 2);
  assert.deepEqual(found.find((w) => w.id === "hanging").history, [1, 1]);
});

test("engine helpers respect low-powered devices", () => {
  assert.equal(chooseWorkers(8, 8, "auto"), 4);
  assert.equal(chooseWorkers(4, 4, "auto"), 2);
  assert.equal(chooseWorkers(4, 2, "auto"), 1);
  assert.equal(chooseWorkers(2, undefined, "4"), 2);
  assert.equal(winChance({ cp: 0, mate: null }), 50);
  assert.equal(formatEval({ cp: -10000, mate: -3 }), "-M3");
});

test("annotated PGN keeps the moves and adds grades", () => {
  const review = { version: 2, moves: [{ cls: "blunder", san: "f3", bestSan: "e4", after: { cp: -90, mate: null } }] };
  const out = annotatedPgn("1. f3 e5 *", review);
  assert.match(out, /Blunder\. Best was e4\./);
  assert.equal(replayPgn(out).moves.length, 2);
});

test("every puzzle is legal and has an explanation", () => {
  assert.ok(PUZZLES.length > 1000);
  for (const p of PUZZLES) {
    const lines = explainSolution(p.fen, p.moves); // throws on an illegal move
    assert.equal(lines.length, Math.floor(p.moves.length / 2), p.id);
  }
});

test("lessons, demonstrations and courses are consistent", () => {
  for (const l of LESSONS) assert.equal(validateFen(l.exampleFen).ok, true, l.id);
  for (const [id, t] of Object.entries(LESSON_TASKS)) {
    const legal = new Chess(t.fen).moves();
    for (const answer of t.answers) assert.ok(legal.includes(answer), `${id}: ${answer}`);
  }
  for (const d of Object.values(LESSON_DEMOS)) {
    const c = new Chess(d.fen);
    d.moves.forEach((m) => c.move(m));
  }
  assert.deepEqual(COURSES.flatMap((c) => c.lessons).sort(), LESSONS.map((l) => l.id).sort());
});

test("opening lines and endgame positions are legal", () => {
  for (const o of OPENINGS) for (const line of o.lines) {
    const c = new Chess();
    line.moves.forEach((m) => c.move(m));
  }
  for (const e of ENDGAMES) assert.equal(new Chess(e.fen).isGameOver(), false, e.id);
  assert.equal(new Set(ENDGAMES.map((e) => e.id)).size, ENDGAMES.length);
});
