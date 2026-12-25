// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/chess-rules.test.mjs
//
// Exhaustive automated tests for chess rules, special moves, checkmate/stalemate,
// draws, FEN/PGN, clocks/time controls, game-state transitions, and bot moves.
import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";

const rules = await import("@/lib/chess/rules");
const clock = await import("@/lib/chess/clock");
const gameState = await import("@/lib/chess/game-state");
const pgnMod = await import("@/lib/chess/pgn");
const exportMod = await import("@/lib/chess/export");
const reviewMod = await import("@/lib/chess/review");
const botsMod = await import("@/lib/chess/bots");
const importMod = await import("@/lib/import");

test("standard moves: legal, illegal, out-of-turn, promotion required, duplicate rejection", () => {
  const c = new Chess();

  // Legal moves accepted
  const m1 = rules.applyLegalMove(c, "e2e4");
  assert.ok(m1);
  assert.equal(m1.san, "e4");
  assert.equal(m1.color, "w");

  // Out-of-turn White move rejected on Black's turn
  assert.equal(rules.applyLegalMove(c, "d2d4"), null);

  // Illegal move (bishop blocked) rejected
  assert.equal(rules.applyLegalMove(c, "c8h3"), null);

  // Garbage / malformed / oversized UCI rejected without throwing
  assert.equal(rules.applyLegalMove(c, ""), null);
  assert.equal(rules.applyLegalMove(c, "e7e5e5e5"), null);
  assert.equal(rules.applyLegalMove(c, "z9z0"), null);

  // Legal Black reply
  const m2 = rules.applyLegalMove(c, "e7e5");
  assert.ok(m2);
  assert.equal(m2.san, "e5");

  // Promotion required when pawn reaches 8th rank; missing or invalid promotion rejected
  const promoChess = new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
  assert.equal(rules.applyLegalMove(promoChess, "a7a8"), null, "missing promotion must be rejected");
  assert.equal(rules.applyLegalMove(promoChess, "a7a8k"), null, "king promotion must be rejected");
  assert.equal(rules.applyLegalMove(promoChess, "a7a8p"), null, "pawn promotion must be rejected");
  const promoQ = rules.applyLegalMove(promoChess, "a7a8q");
  assert.ok(promoQ);
  assert.equal(promoQ.promotion, "q");
});

test("special moves: castling, en passant, and pawn promotions for all pieces", () => {
  // Kingside & queenside castling
  const castle = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  const ks = rules.applyLegalMove(castle, "e1g1");
  assert.ok(ks);
  assert.ok(ks.flags.includes("k"));
  const qs = rules.applyLegalMove(castle, "e8c8");
  assert.ok(qs);
  assert.ok(qs.flags.includes("q"));

  // Castling through check rejected
  const throughCheck = new Chess("4k3/8/8/8/8/5r2/8/4K2R w K - 0 1");
  assert.equal(rules.applyLegalMove(throughCheck, "e1g1"), null);

  // Castling while in check rejected
  const inCheck = new Chess("4k3/8/8/8/8/4r3/8/4K2R w K - 0 1");
  assert.equal(rules.applyLegalMove(inCheck, "e1g1"), null);

  // En passant valid capture
  const ep = new Chess();
  ep.move("e4");
  ep.move("a6");
  ep.move("e5");
  ep.move("d5");
  const epMove = rules.applyLegalMove(ep, "e5d6");
  assert.ok(epMove);
  assert.ok(epMove.flags.includes("e"));
  assert.equal(ep.get("d5"), undefined, "captured en passant pawn removed from d5");

  // En passant exposing own king to horizontal rook check is ILLEGAL
  const epPin = new Chess("8/8/8/K2pP2r/8/8/8/7k w - d6 0 1");
  assert.equal(rules.applyLegalMove(epPin, "e5d6"), null, "en passant exposing king to rook must be rejected");

  // All four promotion pieces
  for (const p of ["q", "r", "b", "n"]) {
    const pc = new Chess("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    const mv = rules.applyLegalMove(pc, `a7a8${p}`);
    assert.ok(mv, `promotion to ${p} should be legal`);
    assert.equal(pc.get("a8")?.type, p);
  }
});

test("check, checkmate, stalemate, and all draw rules", () => {
  // Checkmate: Fool's mate
  const fools = new Chess();
  fools.move("f3");
  fools.move("e5");
  fools.move("g4");
  fools.move("Qh4#");
  const foolsOutcome = rules.gameOutcome(fools);
  assert.equal(foolsOutcome.over, true);
  assert.equal(foolsOutcome.result, "0-1");
  assert.equal(foolsOutcome.termination, "checkmate");
  assert.equal(foolsOutcome.inCheck, true);

  // Stalemate
  const stale = new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(rules.isStalematePosition(stale), true);
  const staleOutcome = rules.gameOutcome(stale);
  assert.equal(staleOutcome.over, true);
  assert.equal(staleOutcome.result, "1/2-1/2");
  assert.equal(staleOutcome.termination, "stalemate");
  assert.equal(staleOutcome.inCheck, false);

  // In check is NOT stalemate
  const checkOnly = new Chess("4k3/8/8/8/8/8/4R3/4K3 b - - 0 1");
  assert.equal(checkOnly.isCheck(), true);
  assert.equal(rules.isStalematePosition(checkOnly), false);

  // Threefold repetition
  const rep = new Chess();
  for (let i = 0; i < 2; i++) {
    rep.move("Nf3");
    rep.move("Nf6");
    rep.move("Ng1");
    rep.move("Ng8");
  }
  assert.equal(rules.isThreefoldRepetition(rep), true);
  assert.equal(rules.gameOutcome(rep).termination, "threefold repetition");
  assert.equal(rules.gameOutcome(rep).result, "1/2-1/2");

  // Fifty-move rule (100 halfmoves) vs 99 halfmoves
  const fifty = new Chess("4k3/8/8/8/8/8/4R3/4K3 w - - 100 51");
  assert.equal(rules.isFiftyMoveRule(fifty), true);
  assert.equal(rules.gameOutcome(fifty).termination, "fifty-move rule");
  const almostFifty = new Chess("4k3/8/8/8/8/8/4R3/4K3 w - - 99 51");
  assert.equal(rules.isFiftyMoveRule(almostFifty), false);

  // Insufficient material: K vs K, K+N vs K, K+B vs K, same-colored bishops K+B vs K+B (c8 light, f1 light)
  assert.equal(rules.isInsufficientMaterial(new Chess("4k3/8/8/8/8/8/8/4K3 w - - 0 1")), true);
  assert.equal(rules.isInsufficientMaterial(new Chess("4k3/8/8/8/8/8/8/4KN2 w - - 0 1")), true);
  assert.equal(rules.isInsufficientMaterial(new Chess("4k3/8/8/8/8/8/8/4KB2 w - - 0 1")), true);
  assert.equal(rules.isInsufficientMaterial(new Chess("2b1k3/8/8/8/8/8/8/4KB2 w - - 0 1")), true);

  // Non-insufficient material: K+N+N vs K, opposite-colored bishops (f8 dark vs f1 light), K+R vs K
  assert.equal(rules.isInsufficientMaterial(new Chess("4k3/8/8/8/8/8/8/1N2K1N1 w - - 0 1")), false);
  assert.equal(rules.isInsufficientMaterial(new Chess("4kb2/8/8/8/8/8/8/4KB2 w - - 0 1")), false);
  assert.equal(rules.isInsufficientMaterial(new Chess("4k3/8/8/8/8/8/8/4KR2 w - - 0 1")), false);
});

test("flag fall FIDE adjudication (timeout vs insufficient material)", () => {
  // Black flags, White only has bare King -> DRAW
  const bareKing = new Chess("4k3/8/8/8/8/8/8/4K3 b - - 0 1");
  const adjBare = rules.adjudicateFlagFall(bareKing, "b");
  assert.equal(adjBare.result, "1/2-1/2");
  assert.equal(adjBare.termination, "timeout vs insufficient material");

  // Black flags, White has lone Knight vs lone King -> DRAW under FIDE rules (mate impossible)
  const knightVsKing = new Chess("4k3/8/8/8/8/8/8/4KN2 b - - 0 1");
  const adjNvsK = rules.adjudicateFlagFall(knightVsKing, "b");
  assert.equal(adjNvsK.result, "1/2-1/2");
  assert.equal(adjNvsK.termination, "timeout vs insufficient material");

  // Black flags, White has Knight and Black has a pawn -> WIN for White (self-block mate possible)
  const knightVsPawn = new Chess("4k3/4p3/8/8/8/8/8/4KN2 b - - 0 1");
  const adjNvsP = rules.adjudicateFlagFall(knightVsPawn, "b");
  assert.equal(adjNvsP.result, "1-0");
  assert.equal(adjNvsP.termination, "time");

  // Black flags, White has Rook -> WIN for White
  const withRook = new Chess("4k3/8/8/8/8/8/8/4KR2 b - - 0 1");
  const adjR = rules.adjudicateFlagFall(withRook, "b");
  assert.equal(adjR.result, "1-0");
  assert.equal(adjR.termination, "time");

  // White flags, Black has Rook -> WIN for Black
  const withRookBlack = new Chess("4k3/8/8/8/8/8/4r3/4K3 w - - 0 1");
  const adjRB = rules.adjudicateFlagFall(withRookBlack, "w");
  assert.equal(adjRB.result, "0-1");
  assert.equal(adjRB.termination, "time");

  // White flags, Black has opposite-color bishop vs White bishop (f8 dark vs f1 light) -> WIN for Black
  const oppBishops = new Chess("4kb2/8/8/8/8/8/8/4KB2 w - - 0 1");
  const adjOppB = rules.adjudicateFlagFall(oppBishops, "w");
  assert.equal(adjOppB.result, "0-1");
  assert.equal(adjOppB.termination, "time");

  // White flags, Black has same-color bishop vs White bishop (c8 light vs f1 light) -> DRAW
  const sameBishops = new Chess("2b1k3/8/8/8/8/8/8/4KB2 w - - 0 1");
  const adjSameB = rules.adjudicateFlagFall(sameBishops, "w");
  assert.equal(adjSameB.result, "1/2-1/2");
  assert.equal(adjSameB.termination, "timeout vs insufficient material");
});

test("FEN validation rejects illegal positions cleanly", () => {
  assert.equal(rules.validateLegalFen(rules.START_FEN).ok, true);
  assert.equal(rules.validateLegalFen("not a fen").ok, false);
  assert.equal(rules.validateLegalFen("8/8/8/8/8/8/8/8 w - - 0 1").ok, false, "missing kings");
  assert.equal(rules.validateLegalFen("4k3/4R3/8/8/8/8/8/4K3 w - - 0 1").ok, false, "side not to move in check");
  assert.equal(rules.validateLegalFen("k7/8/8/8/8/8/4R3/4K3 w - - 0 1").ok, true);
});

test("PGN parsing, malformed PGN handling, export, and annotated PGN", () => {
  const validPgn = `[Event "KnightPath Bot Game"]
[Site "KnightPath"]
[Date "2026.12.25"]
[White "Alice"]
[Black "Bot"]
[Result "1-0"]
[Termination "resignation"]
[TimeControl "600+0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

  const replay = pgnMod.replayPgn(validPgn);
  assert.ok(replay);
  assert.equal(replay.moves.length, 7);
  assert.equal(replay.result, "1-0");
  assert.equal(replay.headers.Termination, "resignation");
  assert.equal(replay.fens.length, 8);
  assert.equal(replay.fens[0], pgnMod.START_FEN);

  // Malformed PGNs return null safely without throwing
  assert.equal(pgnMod.replayPgn(""), null);
  assert.equal(pgnMod.replayPgn(null), null);
  assert.equal(pgnMod.replayPgn("1. e4 e5 2. Ke9 Qh99 *"), null);
  assert.equal(pgnMod.replayPgn("1. e4 Qxe4 *"), null);

  // buildGamePgn produces valid replayable PGN with accurate headers & result
  const built = gameState.buildGamePgn({
    sans: ["f3", "e5", "g4", "Qh4#"],
    white: "WhitePlayer",
    black: "BlackPlayer",
    result: "0-1",
    termination: "checkmate",
    timeControl: "300+2",
    date: new Date("2026-12-25T14:30:00Z"),
  });
  const parsedBuilt = pgnMod.replayPgn(built);
  assert.ok(parsedBuilt);
  assert.equal(parsedBuilt.moves.length, 4);
  assert.equal(parsedBuilt.result, "0-1");
  assert.equal(parsedBuilt.headers.Termination, "checkmate");
  assert.equal(parsedBuilt.headers.TimeControl, "300+2");

  // annotatedPgn annotates moves cleanly and throws clearly on invalid PGN
  const annotated = exportMod.annotatedPgn(validPgn, {
    version: 2,
    depth: 12,
    accuracyWhite: 99,
    accuracyBlack: 80,
    moves: [
      { ply: 1, san: "e4", uci: "e2e4", color: "w", cls: "best", before: { cp: 20, mate: null }, after: { cp: 30, mate: null }, loss: 0, bestSan: "e4", bestUci: "e2e4", bestLine: ["e4"], replyLine: [], replyUci: null, text: "Great", tip: "", tags: [] },
    ],
  });
  assert.ok(annotated.includes("1. e4 {[%eval 0.30] Best.}"));
  assert.throws(
    () => exportMod.annotatedPgn("1. e4 Ke9 *", { version: 2, depth: 12, accuracyWhite: 100, accuracyBlack: 100, moves: [] }),
    /Invalid PGN/
  );

  // parseSanList handles legacy space-separated SAN and full PGN
  assert.deepEqual(pgnMod.parseSanList("e4 e5 Nf3"), ["e4", "e5", "Nf3"]);
  assert.deepEqual(pgnMod.parseSanList("1. e4 e5 2. Nf3 *"), ["e4", "e5", "Nf3"]);
  assert.deepEqual(pgnMod.parseSanList("e4 e5 INVALID"), ["e4", "e5"]);

  // parsePgnGames skips malformed games while retaining valid ones
  const multi = `${validPgn}\n\n[Event "Bad"]\n[Result "*"]\n\n1. e4 Ke9 *\n\n[Event "Game 2"]\n[Result "1/2-1/2"]\n\n1. d4 d5 1/2-1/2`;
  const parsedMulti = pgnMod.parsePgnGames(multi);
  assert.equal(parsedMulti.length, 2);
  assert.equal(parsedMulti[0].result, "1-0");
  assert.equal(parsedMulti[1].result, "1/2-1/2");

  // importGames pure PGN conversion handles computer source & termination
  const pure = importMod.buildGameRows("u1", "computer", { pgn: validPgn, termination: "resignation" }, "Alice");
  assert.equal(pure.invalid, 0);
  assert.equal(pure.rows.length, 1);
  assert.equal(pure.rows[0].source, "computer");
  assert.equal(pure.rows[0].userColor, "w");
  assert.equal(pure.rows[0].result, "1-0");
  assert.equal(pure.rows[0].moveCount, 4);
  assert.equal(pure.rows[0].termination, "resignation");
});

test("chess clocks and time controls: seconds (PGN) and minutes+increment (UI/bot/online), formatting, settlement", () => {
  // PGN seconds-based time controls
  assert.equal(clock.parseTimeControl("600+0").valid, true);
  assert.equal(clock.parseTimeControl("600+0").initialMs, 600000);
  assert.equal(clock.parseTimeControl("180+2").incMs, 2000);
  assert.equal(clock.parseTimeControl("0").valid, false);
  assert.equal(clock.parseTimeControl("-").valid, false);
  assert.equal(clock.parseTimeControl("9999+0").valid, false);

  // UI / bot / online minute+increment time controls
  assert.deepEqual(clock.parseMinuteTimeControl("1+0"), { valid: true, baseSec: 60, incSec: 0, initialMs: 60000, incMs: 0, label: "1 min" });
  assert.deepEqual(clock.parseMinuteTimeControl("3+2"), { valid: true, baseSec: 180, incSec: 2, initialMs: 180000, incMs: 2000, label: "3 | 2" });
  assert.deepEqual(clock.parseMinuteTimeControl("15+10"), { valid: true, baseSec: 900, incSec: 10, initialMs: 900000, incMs: 10000, label: "15 | 10" });
  assert.equal(clock.parseMinuteTimeControl("0").valid, false);
  assert.equal(clock.parseMinuteTimeControl("99+0").valid, false);

  // formatClock clamps negatives and handles tenths under 20s
  assert.equal(clock.formatClock(-5000), "0:00");
  assert.equal(clock.formatClock(0), "0:00");
  assert.equal(clock.formatClock(5000), "0:05.0");
  assert.equal(clock.formatClock(65000), "1:05");

  // settleMoveClock deducts elapsed & adds increment only when not flagged
  const s1 = clock.settleMoveClock({ w: 60000, b: 60000 }, "w", 5000, 2000);
  assert.equal(s1.flagged, false);
  assert.deepEqual(s1.next, { w: 57000, b: 60000 });

  // Flag fall: clamps to 0, does NOT add increment
  const s2 = clock.settleMoveClock({ w: 3000, b: 60000 }, "w", 5000, 2000);
  assert.equal(s2.flagged, true);
  assert.deepEqual(s2.next, { w: 0, b: 60000 });

  // Negative elapsed guarded (no free time injection!)
  const s3 = clock.settleMoveClock({ w: 10000, b: 10000 }, "w", -5000, 1000);
  assert.equal(s3.flagged, false);
  assert.deepEqual(s3.next, { w: 11000, b: 10000 });

  // Server time offset estimation accounts for elapsed time since server response & clock skew
  const est = clock.estimateServerNow(100_000, 99_600, 100_000);
  assert.equal(est, 100_400);
});

test("game-state transitions, undo for White & Black, restoration, and review validation", () => {
  // Undo math works for BOTH White and Black
  assert.equal(gameState.canUndoBotTurn(2, "w", "w"), true);
  assert.equal(gameState.undoTargetLength(2, "w", "w"), 0);
  assert.equal(gameState.canUndoBotTurn(1, "b", "w"), true);
  assert.equal(gameState.undoTargetLength(1, "b", "w"), 0);
  assert.equal(gameState.canUndoBotTurn(2, "w", "b"), true);
  assert.equal(gameState.undoTargetLength(2, "w", "b"), 1);
  assert.equal(gameState.canUndoBotTurn(1, "b", "b"), false);

  // Bot save/restore validates SAN legality, deducts away time, rejects corrupt saves
  const validSave = gameState.serializeBotSave({
    version: 1,
    name: "Rosa",
    elo: 1000,
    me: "w",
    time: "5+0",
    sans: ["e4", "e5"],
    clocks: { w: 250000, b: 280000 },
    takebacks: true,
    hints: true,
    savedAt: Date.now() - 5000,
  });
  const restored = gameState.parseBotSave(validSave, Date.now());
  assert.ok(restored);
  assert.deepEqual(restored.sans, ["e4", "e5"]);
  assert.ok(restored.clocks.w <= 246000 && restored.clocks.w >= 244000);
  assert.equal(restored.clocks.b, 280000);

  // Corrupt localStorage payloads rejected cleanly without throwing
  assert.equal(gameState.parseBotSave("{bad json"), null);
  assert.equal(gameState.parseBotSave(JSON.stringify({ sans: ["e4", "Ke9"], me: "w", name: "Rosa", elo: 1000, time: "5+0", clocks: { w: 1000, b: 1000 } })), null);
  assert.equal(gameState.parseBotSave(JSON.stringify({ sans: ["e4"], me: "x", name: "Rosa", elo: 1000, time: "5+0", clocks: { w: 1000, b: 1000 } })), null);

  // Strict server review payload validation vs shape validation
  const goodReview = {
    version: 2,
    depth: 14,
    accuracyWhite: 92,
    accuracyBlack: 81,
    moves: [
      { ply: 1, san: "e4", uci: "e2e4", color: "w", cls: "best", before: { cp: 20, mate: null }, after: { cp: 30, mate: null }, loss: 0, bestSan: "e4", bestUci: "e2e4", bestLine: ["e4"], replyLine: [], replyUci: null, text: "Best", tip: "", tags: [] },
    ],
  };
  assert.equal(gameState.validateReviewPayload(goodReview, 1), true);
  assert.equal(gameState.validateReviewPayload(goodReview, 2), false);
  assert.equal(gameState.validateReviewPayload({ ...goodReview, accuracyWhite: 150 }), false);
  assert.equal(gameState.isValidReviewShape({ version: 2, moves: [goodReview.moves[0]] }), true);
  assert.equal(reviewMod.isReview({ version: 2, moves: [goodReview.moves[0]] }), true);
  assert.equal(reviewMod.isReview({ version: 1, moves: [] }), false);
});

test("computer opponent (bots): legality across levels, failure fallback, abort, draw policy", async () => {
  const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
  for (const elo of [400, 1000, 1800, 2400]) {
    const uci = await botsMod.botMove(fen, elo);
    assert.ok(uci, `bot at elo ${elo} should return a legal move`);
    const c = new Chess(fen);
    assert.ok(rules.applyLegalMove(c, uci), `bot move ${uci} must be legal`);
  }

  // Illegal FEN returns null safely (never throws)
  assert.equal(await botsMod.botMove("not a fen", 1200), null);

  // Checkmated position returns null (never plays after game over!)
  const matedFen = new Chess();
  matedFen.move("f3"); matedFen.move("e5"); matedFen.move("g4"); matedFen.move("Qh4#");
  assert.equal(await botsMod.botMove(matedFen.fen(), 1200), null);

  // Engine returning an illegal move falls back cleanly to a legal move rather than throwing
  const fallbackUci = await botsMod.botMove(rules.START_FEN, 1800, undefined, {
    engineMove: async () => "e2e5", // illegal engine output
  });
  assert.ok(fallbackUci);
  assert.ok(rules.applyLegalMove(new Chess(), fallbackUci));

  // Engine throwing falls back cleanly to a legal move
  const errFallback = await botsMod.botMove(rules.START_FEN, 1800, undefined, {
    engineMove: async () => { throw new Error("WASM crashed"); },
  });
  assert.ok(errFallback);
  assert.ok(rules.applyLegalMove(new Chess(), errFallback));

  // AbortSignal cancels cleanly
  const ac = new AbortController();
  ac.abort();
  const aborted = await botsMod.botMove(rules.START_FEN, 1200, undefined, { signal: ac.signal });
  assert.equal(aborted, null);

  // Draw acceptance policy
  assert.equal(botsMod.shouldBotAcceptDraw("4k3/8/8/8/8/8/8/4K3 w - - 0 1", 2000), true);
  assert.equal(botsMod.shouldBotAcceptDraw("4k3/8/8/8/8/8/8/4KR2 w - - 0 1", 2000, 600), false);
});
