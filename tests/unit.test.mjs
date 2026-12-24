// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/unit.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Chess, validateFen } from "chess.js";

const { rateLimit } = await import("@/lib/server/rate-limit");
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

test("rate limiter blocks after the limit and resets", () => {
  assert.equal(rateLimit("k", 2, 1000, 0).ok, true);
  assert.equal(rateLimit("k", 2, 1000, 1).ok, true);
  assert.equal(rateLimit("k", 2, 1000, 2).ok, false);
  assert.equal(rateLimit("k", 2, 1000, 1001).ok, true);
});

test("request validation", () => {
  assert.equal(sameOrigin("https://app.test", ["app.test"]), true);
  assert.equal(sameOrigin("https://evil.test", ["app.test"]), false);
  assert.equal(sameOrigin(null, ["app.test"]), true);
  assert.equal(sameOrigin("null", ["app.test"]), false);
  assert.equal(isUuid("23ece952-62f3-4bb3-9ab1-8fb424d7da11"), true);
  assert.equal(isUuid("1 or 1=1"), false);
  assert.equal(isUsername("MagnusFan99"), true);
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
  // Automatic is capped at 2 (Chromebook-first); explicit choices may go to 4.
  assert.equal(chooseWorkers(8, 8, "auto"), 2);
  assert.equal(chooseWorkers(8, 8, "4"), 4);
  assert.equal(chooseWorkers(4, 4, "auto"), 2);
  assert.equal(chooseWorkers(8, undefined, "auto"), 2);
  assert.equal(chooseWorkers(4, 2, "auto"), 1);
  assert.equal(chooseWorkers(2, undefined, "4"), 2);
  assert.equal(chooseWorkers(2, undefined, "1"), 1);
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

const { isAccountUsername, passwordProblem, passwordStrength } = await import("@/lib/server/validate");
const { safeNext } = await import("@/lib/redirect");
const { monthOf, playerUrl } = await import("@/lib/server/chesscom");

test("account usernames and password policy", () => {
  assert.equal(isAccountUsername("Magnus_99"), true);
  assert.equal(isAccountUsername("ab"), false);
  assert.equal(isAccountUsername("has space"), false);
  assert.equal(isAccountUsername("bad-name"), false);
  assert.equal(isAccountUsername("x".repeat(21)), false);
  assert.match(passwordProblem("short1"), /8 characters/);
  assert.match(passwordProblem("onlyletters"), /number/);
  assert.match(passwordProblem("12345678"), /letter/);
  assert.equal(passwordProblem("correct horse 9"), null);
  assert.equal(passwordStrength(""), 0);
  assert.ok(passwordStrength("abc12345") >= 1);
  assert.ok(passwordStrength("abc12345-longer!") >= 2);
});

test("post-login redirects only allow same-site paths", () => {
  assert.equal(safeNext("/connect?username=x"), "/connect?username=x");
  assert.equal(safeNext("//evil.example/phish"), "/");
  assert.equal(safeNext("https://evil.example"), "/");
  assert.equal(safeNext(null), "/");
});

test("Chess.com URL helpers", () => {
  assert.equal(playerUrl("SomeUser"), "https://api.chess.com/pub/player/someuser");
  assert.equal(monthOf("https://api.chess.com/pub/player/x/games/2026/03"), "2026/03");
});

test("no one's Chess.com username is baked into the app", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const root = new URL("../src", import.meta.url).pathname;
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
    }
  };
  await walk(root);
  assert.ok(files.length > 40);
  for (const f of files) {
    const text = await readFile(f, "utf8");
    assert.doesNotMatch(text, /losewin771/i, `hardcoded Chess.com user in ${f}`);
    assert.doesNotMatch(text, /DEFAULT_CHESSCOM_USERNAME/, `default Chess.com user in ${f}`);
  }
});

test("Chess.com player route: validation, 404 message and public shape (mocked API)", async () => {
  const realFetch = globalThis.fetch;
  const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/pub/player/ghost")) return jsonRes({}, 404);
    if (u.endsWith("/pub/player/erik/games/archives")) return jsonRes({ archives: ["https://api.chess.com/pub/player/erik/games/2024/01", "https://api.chess.com/pub/player/erik/games/2024/02"] });
    if (u.endsWith("/pub/player/erik/stats")) return jsonRes({ chess_rapid: { last: { rating: 1500 } }, chess_blitz: { last: { rating: 1400 } } });
    if (u.endsWith("/pub/player/erik")) return jsonRes({ url: "https://www.chess.com/member/erik", avatar: "https://images.chesscomfiles.com/erik.png", name: "Erik A", joined: 1100000000 });
    return jsonRes({}, 404);
  };
  try {
    const { GET } = await import("@/app/api/chesscom/player/route");
    const bad = await GET(new Request("http://x/api/chesscom/player?username=../etc"));
    assert.equal(bad.status, 400);
    const missing = await GET(new Request("http://x/api/chesscom/player?username=ghost"));
    assert.equal(missing.status, 404);
    assert.match((await missing.json()).error, /No public Chess\.com profile found for .ghost./);
    const ok = await GET(new Request("http://x/api/chesscom/player?username=erik"));
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.username, "erik");
    assert.deepEqual(body.months, ["2024/02", "2024/01"]);
    assert.equal(body.ratings.rapid, 1500);
    assert.equal(body.ratings.blitz, 1400);
    assert.equal(body.ratings.bullet, null);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("Chess.com month preview maps colors and results (mocked API, works signed-out)", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/games/2024/02")) {
      return new Response(JSON.stringify({
        games: [{
          url: "https://www.chess.com/game/live/1", pgn: "1. e4 e5 1-0", time_class: "rapid", rules: "chess", end_time: 1700000000,
          white: { username: "erik", rating: 1501, result: "win" }, black: { username: "opp", rating: 1400, result: "resigned" },
        }, {
          url: "https://www.chess.com/game/live/2", pgn: "1. d4 d5 0-1", time_class: "blitz", rules: "chess", end_time: 1700000100,
          white: { username: "opp", rating: 1401, result: "win" }, black: { username: "Erik", rating: 1499, result: "resigned" },
        }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  };
  try {
    // The route imports the DB module (no query runs signed-out); give it a
    // syntactically valid URL so this test needs no real database.
    process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/app_db";
    const { GET } = await import("@/app/api/chesscom/month/route");
    const res = await GET(new Request("http://x/api/chesscom/month?username=erik&month=2024/02"));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.games.length, 2);
    // Newest first.
    assert.equal(body.games[0].color, "b");
    assert.equal(body.games[0].result, "loss");
    assert.equal(body.games[0].opponent, "opp");
    assert.equal(body.games[1].color, "w");
    assert.equal(body.games[1].result, "win");
    assert.equal(body.games[1].imported, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

const { reviewGame } = await import("@/lib/chess/review");

test("game review rejects an unreadable PGN before touching the engine", async () => {
  await assert.rejects(() => reviewGame("this is not a chess game at all", { depth: 4, movetime: 100 }), /no readable moves/i);
  await assert.rejects(() => reviewGame("", { depth: 4, movetime: 100 }), /no readable moves/i);
});

test("training completion conditions: checkmate and stalemate are detected", () => {
  // Back-rank mate in one (the shape of the "Back-rank mating pattern" drill).
  const mate = new Chess("6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1");
  mate.move({ from: "e1", to: "e8" });
  assert.equal(mate.isCheckmate(), true);
  // Classic KQ stalemate trap: queen covers every flight without giving check.
  const stale = new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(stale.isStalemate(), true);
  assert.equal(stale.isCheck(), false);
  // Illegal moves are rejected by the rules engine the board relies on.
  const start = new Chess();
  assert.throws(() => start.move({ from: "e2", to: "e5" }));
  assert.equal(start.move({ from: "e2", to: "e4" }).san, "e4");
});

test("hydration guards: extension-looking attributes are not in our code, suppression stays scoped to <html>", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const root = new URL("../src", import.meta.url).pathname;
  const files = [];
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.tsx$/.test(e.name)) files.push(p);
    }
  };
  await walk(root);
  let suppressions = 0;
  for (const f of files) {
    const text = await readFile(f, "utf8");
    // `rtrvr-ls` (seen in a Next.js hydration diff on the dashboard <section>)
    // is injected by a browser extension, not by KnightPath: it must never
    // appear in our source. See docs/AUDIT.md.
    const codeOnly = text.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    assert.doesNotMatch(codeOnly, /rtrvr/i, `extension attribute leaked into ${f}`);
    suppressions += (text.match(/suppressHydrationWarning>/g) ?? []).length;
  }
  // Exactly one narrowly-scoped use: <html> in the root layout (theme prefs).
  assert.equal(suppressions, 1);
  // AuthPrompt must not call setState during render using typeof window.
  const uiText = await readFile(join(root, "components/ui.tsx"), "utf8");
  assert.doesNotMatch(uiText, /if \(suffix === "" && typeof window !== "undefined"\)/);
});

const { isReview } = await import("@/lib/chess/review");
const { analyzePosition, EngineError } = await import("@/lib/chess/engine");

test("isReview rejects empty, corrupt, or length-mismatched reviews", () => {
  assert.equal(isReview(null), false);
  assert.equal(isReview({ version: 2, moves: [], accuracyWhite: 100, accuracyBlack: 100 }), false);
  assert.equal(isReview({ version: 2, moves: [{}], accuracyWhite: NaN, accuracyBlack: 80 }), false);
  assert.equal(isReview({ version: 2, moves: [{}], accuracyWhite: 90, accuracyBlack: 85 }, 2), false);
  assert.equal(isReview({ version: 2, moves: [{}], accuracyWhite: 90, accuracyBlack: 85 }, 1), true);
});

test("reviewGame completes cleanly from resumed analyses and honours AbortSignal", async () => {
  const sample = [
    { eval: { cp: 20, mate: null }, bestMove: "e2e4", lines: [{ eval: { cp: 20, mate: null }, pv: ["e2e4", "e7e5"] }], depth: 12 },
    { eval: { cp: 25, mate: null }, bestMove: "e7e5", lines: [{ eval: { cp: 25, mate: null }, pv: ["e7e5", "g1f3"] }], depth: 12 },
    { eval: { cp: 30, mate: null }, bestMove: "g1f3", lines: [{ eval: { cp: 30, mate: null }, pv: ["g1f3", "b8c6"] }], depth: 12 },
  ];
  const progress = [];
  const review = await reviewGame("1. e4 e5 *", {
    depth: 12,
    movetime: 200,
    resume: sample,
    onProgress: (done, total) => progress.push([done, total]),
  });
  assert.equal(review.version, 2);
  assert.equal(review.moves.length, 2);
  assert.deepEqual(progress, [[3, 3]]);
  assert.ok(Number.isFinite(review.accuracyWhite));
  assert.ok(Number.isFinite(review.accuracyBlack));

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(() => reviewGame("1. e4 e5 *", { depth: 12, movetime: 200, signal: controller.signal }), /cancelled/i);
});

test("analyzePosition rejects cancelled searches instead of fabricating 0.00", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => analyzePosition("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", { signal: controller.signal }),
    (err) => err instanceof EngineError && err.code === "cancelled",
  );
  // Terminal checkmate is resolved locally without touching the engine.
  const mate = await analyzePosition("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
  assert.equal(mate.eval.mate, 0);
  assert.equal(mate.eval.cp, -10000);
});
