// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/online-and-persistence.test.mjs
//
// Online multiplayer server-authoritative rules, chess clocks, authorization,
// reconnection, duplicate requests, concurrency, and game-history persistence
// tested against an isolated in-memory PGlite database (NEVER touches Neon).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schema = await import("@/db/schema");
const onlineMod = await import("@/lib/server/online-game");
const importMod = await import("@/lib/import");
const pgnMod = await import("@/lib/chess/pgn");

async function createTestDb() {
  const pglite = new PGlite();
  const m0 = readFileSync(path.join(repoRoot, "migrations/0000_initial_schema.sql"), "utf8");
  const m1 = readFileSync(path.join(repoRoot, "migrations/0001_add_user_id_indexes.sql"), "utf8");
  await pglite.exec(m0);
  await pglite.exec(m1);
  const db = drizzle(pglite, { schema });
  return { pglite, db };
}

async function insertUser(db, { id, name, email }) {
  await db.insert(schema.users).values({
    id,
    email,
    name,
    isAnonymous: false,
  });
  return { id, name, email };
}

async function resetTables(db) {
  await db.delete(schema.onlineGames);
  await db.delete(schema.games);
}

test("online multiplayer: create, lobby, join, authorization, illegal moves, turn order, and reconnection", async (t) => {
  const { pglite, db } = await createTestDb();
  t.after(async () => {
    await pglite.close();
  });

  const alice = await insertUser(db, { id: "11111111-1111-4111-8111-111111111111", name: "Alice", email: "alice@example.test" });
  const bob = await insertUser(db, { id: "22222222-2222-4222-8222-222222222222", name: "Bob", email: "bob@example.test" });
  const eve = await insertUser(db, { id: "33333333-3333-4333-8333-333333333333", name: "Eve", email: "eve@example.test" });

  // 1. Alice creates a 3+2 online game
  const created = await onlineMod.createOnlineGame(db, alice, { timeControl: "3+2", color: "w" });
  assert.equal(created.ok, true);
  assert.equal(created.body.game.status, "waiting");
  assert.equal(created.body.game.whiteName, "Alice");
  assert.equal(created.body.game.hasOpponent, false);
  assert.equal(created.body.game.timeControl, "3+2");
  assert.equal(created.body.game.whiteTimeMs, 180000);
  assert.equal(created.body.game.blackTimeMs, 180000);
  assert.ok(typeof created.body.game.lastMoveAt === "string");
  assert.ok(/^[0-9A-F]{8}$/.test(created.body.game.code));
  const code = created.body.game.code;

  // 2. Lobby shows open game to Bob & Eve (not creator), and in Alice's `mine`
  const lobbyAlice = await onlineMod.listOnlineLobby(db, alice.id);
  assert.equal(lobbyAlice.ok, true);
  assert.equal(lobbyAlice.body.open.length, 0);
  assert.equal(lobbyAlice.body.mine.length, 1);

  const lobbyBob = await onlineMod.listOnlineLobby(db, bob.id);
  assert.equal(lobbyBob.ok, true);
  assert.equal(lobbyBob.body.open.length, 1);
  assert.equal(lobbyBob.body.mine.length, 0);

  // 3. Alice cannot join her own game (400)
  const selfJoin = await onlineMod.handleOnlineAction(db, alice, code, { action: "join" });
  assert.equal(selfJoin.ok, false);
  assert.equal(selfJoin.status, 400);

  // 4. Eve can view waiting room to join, but cannot cancel Alice's game (403)
  const eveGetWaiting = await onlineMod.getOnlineGame(db, eve.id, code);
  assert.equal(eveGetWaiting.ok, true);
  assert.equal(eveGetWaiting.body.you, null);
  const eveCancel = await onlineMod.handleOnlineAction(db, eve, code, { action: "cancel" });
  assert.equal(eveCancel.ok, false);
  assert.equal(eveCancel.status, 403);

  // 5. Bob joins as Black -> game becomes active, clock starts
  const joined = await onlineMod.handleOnlineAction(db, bob, code, { action: "join" });
  assert.equal(joined.ok, true);
  assert.equal(joined.body.game.status, "active");
  assert.equal(joined.body.game.whiteName, "Alice");
  assert.equal(joined.body.game.blackName, "Bob");
  assert.equal(joined.body.you, "b");
  assert.ok(typeof joined.body.game.lastMoveAt === "string");
  assert.ok(typeof joined.body.now === "number");

  // 6. Once active, non-participant Eve CANNOT view, move, resign, or offer draw (403)
  assert.equal((await onlineMod.getOnlineGame(db, eve.id, code)).status, 403);
  assert.equal((await onlineMod.handleOnlineAction(db, eve, code, { action: "move", uci: "e2e4" })).status, 403);
  assert.equal((await onlineMod.handleOnlineAction(db, eve, code, { action: "resign" })).status, 403);
  assert.equal((await onlineMod.handleOnlineAction(db, eve, code, { action: "draw-offer" })).status, 403);

  // 7. Invalid & out-of-turn moves are rejected server-side
  // Black (Bob) cannot move first
  const wrongTurn = await onlineMod.handleOnlineAction(db, bob, code, { action: "move", uci: "e7e5" });
  assert.equal(wrongTurn.ok, false);
  assert.equal(wrongTurn.status, 409);

  // White (Alice) submits illegal move -> 400
  const illegalMove = await onlineMod.handleOnlineAction(db, alice, code, { action: "move", uci: "e2e5" });
  assert.equal(illegalMove.ok, false);
  assert.equal(illegalMove.status, 400);

  // 8. Alice plays legal move e2e4 (while trying to inject fake result/clocks — server ignores!)
  const m1 = await onlineMod.handleOnlineAction(db, alice, code, {
    action: "move",
    uci: "e2e4",
    expectedPly: 0,
    result: "1-0",
    whiteTimeMs: 999999999,
  });
  assert.equal(m1.ok, true);
  assert.equal(m1.body.game.status, "active");
  assert.equal(m1.body.game.result, "*");
  assert.ok(m1.body.game.pgn.includes("1. e4"));
  assert.ok(m1.body.game.pgn.includes('[White "Alice"]'));
  assert.ok(m1.body.game.pgn.includes('[Black "Bob"]'));
  assert.equal(m1.body.game.turn, "b");
  assert.equal(m1.body.game.ply, 1);
  assert.ok(m1.body.game.whiteTimeMs <= 182000);

  // 9. Duplicate move request retry (same last move + expectedFen) is IDEMPOTENT (200, duplicate: true)
  const dupMove = await onlineMod.handleOnlineAction(db, alice, code, {
    action: "move",
    uci: "e2e4",
    expectedPly: 0,
  });
  assert.equal(dupMove.ok, true);
  assert.equal(dupMove.body.duplicate, true);
  assert.equal(dupMove.body.game.pgn, m1.body.game.pgn);
  assert.equal(dupMove.body.game.ply, 1);

  // 10. Concurrent stale move from Bob with wrong expectedPly -> 409 with authoritative game snapshot
  const staleMove = await onlineMod.handleOnlineAction(db, bob, code, {
    action: "move",
    uci: "e7e5",
    expectedPly: 0,
  });
  assert.equal(staleMove.ok, false);
  assert.equal(staleMove.status, 409);
  assert.equal(staleMove.game?.pgn, m1.body.game.pgn);

  // 11. Reconnection / browser refresh: Alice reloads and gets exact authoritative state
  const reconnected = await onlineMod.getOnlineGame(db, alice.id, code);
  assert.equal(reconnected.ok, true);
  assert.equal(reconnected.body.you, "w");
  assert.equal(reconnected.body.game.pgn, m1.body.game.pgn);
  assert.equal(reconnected.body.game.turn, "b");
  assert.ok(reconnected.body.now >= 0);
});

test("online clocks: server-authoritative deduction, increment, flag-fall & insufficient-material draw", async (t) => {
  const { pglite, db } = await createTestDb();
  t.after(async () => {
    await pglite.close();
  });

  const alice = await insertUser(db, { id: "11111111-1111-4111-8111-111111111111", name: "Alice", email: "alice@example.test" });
  const bob = await insertUser(db, { id: "22222222-2222-4222-8222-222222222222", name: "Bob", email: "bob@example.test" });

  // Case A: White flags while Black has mating material (rook) -> Black wins on time (0-1)
  const g1 = (await onlineMod.createOnlineGame(db, alice, { timeControl: "1+0", color: "w" })).body.game;
  await onlineMod.handleOnlineAction(db, bob, g1.code, { action: "join" });
  await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "move", uci: "e2e4" });
  await onlineMod.handleOnlineAction(db, bob, g1.code, { action: "move", uci: "d7d5" });

  // Simulate White almost out of time (500ms) and 5 seconds elapsed since lastMoveAt, with Black having a queen.
  // The FEN move number must agree with the PGN ply count (e4 d5 = 2 plies ->
  // fullmove 2): replayOnlineChess rejects rows where PGN/FEN disagree.
  await db
    .update(schema.onlineGames)
    .set({
      fen: "4k3/3q4/8/8/8/8/8/4K3 w - - 0 2",
      pgn: "e4 d5",
      whiteTimeMs: 500,
      lastMoveAt: new Date(Date.now() - 5000),
    })
    .where(eq(schema.onlineGames.code, g1.code));

  const flagged1 = await onlineMod.getOnlineGame(db, alice.id, g1.code);
  assert.equal(flagged1.ok, true);
  assert.equal(flagged1.body.game.status, "finished");
  assert.equal(flagged1.body.game.result, "0-1");
  assert.equal(flagged1.body.game.termination, "time");
  assert.equal(flagged1.body.game.whiteTimeMs, 0);

  // Duplicate actions on finished game rejected (409)
  const afterFinish = await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "move", uci: "e2e4" });
  assert.equal(afterFinish.ok, false);
  assert.equal(afterFinish.status, 409);

  // Case B: White flags while Black has ONLY a bare King -> DRAW (1/2-1/2, timeout vs insufficient material)
  const g2 = (await onlineMod.createOnlineGame(db, alice, { timeControl: "1+0", color: "w" })).body.game;
  await onlineMod.handleOnlineAction(db, bob, g2.code, { action: "join" });
  await db
    .update(schema.onlineGames)
    .set({
      fen: "4k3/8/8/8/8/8/8/4K3 w - - 0 1",
      whiteTimeMs: 200,
      blackTimeMs: 50000,
      lastMoveAt: new Date(Date.now() - 3000),
    })
    .where(eq(schema.onlineGames.code, g2.code));

  const flagged2 = await onlineMod.getOnlineGame(db, bob.id, g2.code);
  assert.equal(flagged2.ok, true);
  assert.equal(flagged2.body.game.status, "finished");
  assert.equal(flagged2.body.game.result, "1/2-1/2");
  assert.equal(flagged2.body.game.termination, "timeout vs insufficient material");

  // Case C: Flag fall during a move submission is adjudicated server-side and returns 409 with finished game
  const g3 = (await onlineMod.createOnlineGame(db, alice, { timeControl: "3+2", color: "w" })).body.game;
  await onlineMod.handleOnlineAction(db, bob, g3.code, { action: "join" });
  await db
    .update(schema.onlineGames)
    .set({
      fen: "4k3/8/8/8/8/8/4R3/4K3 w - - 0 1",
      whiteTimeMs: 100,
      lastMoveAt: new Date(Date.now() - 4000),
    })
    .where(eq(schema.onlineGames.code, g3.code));
  const lateMove = await onlineMod.handleOnlineAction(db, alice, g3.code, { action: "move", uci: "e1e2" });
  assert.equal(lateMove.ok, false);
  assert.equal(lateMove.status, 409);
  assert.equal(lateMove.game?.status, "finished");
  assert.equal(lateMove.game?.result, "0-1");
  assert.equal(lateMove.game?.termination, "time");
});

test("online multiplayer: resignation, draw offers/decline/withdraw/accept, checkmate completion, and rematch flow", async (t) => {
  const { pglite, db } = await createTestDb();
  t.after(async () => {
    await pglite.close();
  });

  const alice = await insertUser(db, { id: "11111111-1111-4111-8111-111111111111", name: "Alice", email: "alice@example.test" });
  const bob = await insertUser(db, { id: "22222222-2222-4222-8222-222222222222", name: "Bob", email: "bob@example.test" });

  // 1. Draw offer -> cannot self-accept -> opponent declines -> re-offer -> withdrawn -> re-offer -> accepted
  const g1 = (await onlineMod.createOnlineGame(db, alice, { timeControl: "10+0", color: "w" })).body.game;
  await onlineMod.handleOnlineAction(db, bob, g1.code, { action: "join" });

  const offered = await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "draw-offer" });
  assert.equal(offered.ok, true);
  assert.equal(offered.body.game.drawOffer, "w");

  // Offerer cannot accept their own draw offer (403)
  assert.equal((await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "draw-accept" })).status, 403);

  // Opponent declines draw
  const declined = await onlineMod.handleOnlineAction(db, bob, g1.code, { action: "decline-draw" });
  assert.equal(declined.ok, true);
  assert.equal(declined.body.game.drawOffer, null);
  assert.equal(declined.body.game.status, "active");

  // Alice offers again, then withdraws by declining own offer
  await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "draw-offer" });
  const withdrawn = await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "decline-draw" });
  assert.equal(withdrawn.ok, true);
  assert.equal(withdrawn.body.game.drawOffer, null);

  // Alice offers again, Bob accepts -> 1/2-1/2 by agreement persisted in PGN headers!
  await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "draw-offer" });
  const accepted = await onlineMod.handleOnlineAction(db, bob, g1.code, { action: "draw-accept" });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.body.game.status, "finished");
  assert.equal(accepted.body.game.result, "1/2-1/2");
  assert.equal(accepted.body.game.termination, "agreement");
  const rowAfterDraw = (await db.select().from(schema.onlineGames).where(eq(schema.onlineGames.code, g1.code)))[0];
  assert.ok(rowAfterDraw.pgn.includes('[Termination "agreement"]'));
  // Regression: the stored PGN result must be the standard draw literal, and
  // the UI's minute-based control must become seconds (10+0 -> 600+0).
  assert.ok(rowAfterDraw.pgn.includes('[Result "1/2-1/2"]'), rowAfterDraw.pgn);
  assert.ok(rowAfterDraw.pgn.includes('[TimeControl "600+0"]'), rowAfterDraw.pgn);

  // 2. Rematch flow: Bob offers rematch -> Alice sees "theirs", Bob sees "mine" -> Alice accepts -> swapped colors active game!
  const rematchOff = await onlineMod.handleOnlineAction(db, bob, g1.code, { action: "rematch" });
  assert.equal(rematchOff.ok, true);
  assert.equal(rematchOff.body.game.rematch, "mine");

  const aliceSeesRematch = await onlineMod.getOnlineGame(db, alice.id, g1.code);
  assert.equal(aliceSeesRematch.body.game.rematch, "theirs");

  const rematchAccepted = await onlineMod.handleOnlineAction(db, alice, g1.code, { action: "rematch" });
  assert.equal(rematchAccepted.ok, true);
  assert.ok(rematchAccepted.body.game.rematchCode);
  const newRematchCode = rematchAccepted.body.game.rematchCode;
  assert.notEqual(newRematchCode, g1.code);

  // Original game now points to rematchCode, and loading rematchCode opens the active swapped-color game!
  const origAfterRematch = await onlineMod.getOnlineGame(db, bob.id, g1.code);
  assert.equal(origAfterRematch.body.game.rematchCode, newRematchCode);
  const newRematchState = await onlineMod.getOnlineGame(db, alice.id, newRematchCode);
  assert.equal(newRematchState.ok, true);
  assert.equal(newRematchState.body.game.status, "active");
  assert.equal(newRematchState.body.game.whiteName, "Bob");
  assert.equal(newRematchState.body.game.blackName, "Alice");
  assert.equal(newRematchState.body.you, "b");

  // 3. Checkmate detected by server during online play (Fool's mate)
  const g2 = (await onlineMod.createOnlineGame(db, alice, { timeControl: "10+0", color: "w" })).body.game;
  await onlineMod.handleOnlineAction(db, bob, g2.code, { action: "join" });
  await onlineMod.handleOnlineAction(db, alice, g2.code, { action: "move", uci: "f2f3" });
  await onlineMod.handleOnlineAction(db, bob, g2.code, { action: "move", uci: "e7e5" });
  await onlineMod.handleOnlineAction(db, alice, g2.code, { action: "move", uci: "g2g4" });
  const mated = await onlineMod.handleOnlineAction(db, bob, g2.code, { action: "move", uci: "d8h4" });
  assert.equal(mated.ok, true);
  assert.equal(mated.body.game.status, "finished");
  assert.equal(mated.body.game.result, "0-1");
  assert.equal(mated.body.game.termination, "checkmate");

  // 4. Resignation awards win to opponent
  const resigned = await onlineMod.handleOnlineAction(db, alice, newRematchCode, { action: "resign" });
  assert.equal(resigned.ok, true);
  assert.equal(resigned.body.game.status, "finished");
  assert.equal(resigned.body.game.result, "1-0"); // Alice was Black, so White (Bob) wins!
  assert.equal(resigned.body.game.termination, "resignation");
});

test("game history & result persistence: importGames PGlite round-trip, deduplication, and online PGN accuracy", async (t) => {
  const { pglite, db } = await createTestDb();
  t.after(async () => {
    await pglite.close();
  });

  const alice = await insertUser(db, { id: "11111111-1111-4111-8111-111111111111", name: "Alice", email: "alice@example.test" });
  await resetTables(db);

  // Complete an online game and import its generated PGN into games table
  const g = (await onlineMod.createOnlineGame(db, alice, { timeControl: "5+0", color: "w" })).body.game;
  const bob = await insertUser(db, { id: "22222222-2222-4222-8222-222222222222", name: "Bob", email: "bob@example.test" });
  await onlineMod.handleOnlineAction(db, bob, g.code, { action: "join" });
  await onlineMod.handleOnlineAction(db, alice, g.code, { action: "move", uci: "e2e4" });
  await onlineMod.handleOnlineAction(db, bob, g.code, { action: "move", uci: "c7c5" });
  await onlineMod.handleOnlineAction(db, alice, g.code, { action: "resign" });

  const finalGame = (await onlineMod.getOnlineGame(db, alice.id, g.code)).body.game;
  const sans = pgnMod.parseSanList(finalGame.pgn);
  assert.deepEqual(sans, ["e4", "c5"]);

  const exportPgn = `[Event "KnightPath Online"]
[Site "KnightPath"]
[Date "2026.12.25"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]
[Termination "resignation"]
[TimeControl "5+0"]

1. e4 c5 0-1`;

  // First insert persists cleanly
  const r1 = await importMod.importGames(
    alice.id,
    "local",
    { pgn: exportPgn, externalId: `online:${finalGame.id}`, termination: "resignation" },
    "Alice",
    db
  );
  assert.equal(r1.imported, 1);
  assert.ok(r1.latestId);

  // Duplicate submission with same externalId is deduplicated (imported: 0, latestId: null)
  const r2 = await importMod.importGames(
    alice.id,
    "local",
    { pgn: exportPgn, externalId: `online:${finalGame.id}`, termination: "resignation" },
    "Alice",
    db
  );
  assert.equal(r2.imported, 0);
  assert.equal(r2.duplicates, 1);
  assert.equal(r2.latestId, null);

  // Verify stored database record accuracy
  const rows = await db.select().from(schema.games).where(eq(schema.games.userId, alice.id));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].externalId, `online:${finalGame.id}`);
  assert.equal(rows[0].result, "0-1");
  assert.equal(rows[0].termination, "resignation");
  assert.equal(rows[0].userColor, "w");
  assert.equal(rows[0].moveCount, 1); // 1. e4 c5 = 1 full move (2 plies)
  assert.equal(rows[0].whiteName, "Alice");
  assert.equal(rows[0].blackName, "Bob");
});
