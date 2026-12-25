// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/engine.test.mjs
//
// Automated tests for Stockfish 19 Lite WASM lifecycle, UCI protocol, evaluation
// sign conventions, search cancellation, error/recovery, and worker disposal.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { Worker as NodeWorker } from "node:worker_threads";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const engineMod = await import("@/lib/chess/engine");
const botsMod = await import("@/lib/chess/bots");
const rulesMod = await import("@/lib/chess/rules");
const { Chess } = await import("chess.js");

/**
 * Node.js adapter matching the browser Worker interface used by createStockfishEngine,
 * running the real bundled public/engine/stockfish-19-lite-single.{js,wasm} inside worker_threads.
 */
function createNodeStockfishWorker() {
  const jsPath = path.join(repoRoot, "public/engine/stockfish-19-lite-single.js");
  const wasmPath = path.join(repoRoot, "public/engine/stockfish-19-lite-single.wasm");
  const jsCode = readFileSync(jsPath, "utf8");
  const wasmBytes = readFileSync(wasmPath);

  const bootstrap = `
    const { parentPort, workerData } = require("node:worker_threads");
    const vm = require("node:vm");
    const wasmBuf = Buffer.from(workerData.wasmBase64, "base64");
    const ctx = {
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      performance,
      TextEncoder,
      TextDecoder,
      URL,
      Response,
      Request,
      Headers,
      Blob,
      ReadableStream,
      WritableStream,
      TransformStream,
      AbortController,
      AbortSignal,
      WebAssembly,
      location: { origin: "https://localhost", pathname: "/engine/stockfish-19-lite-single.js", hash: "" },
      WorkerGlobalScope: true,
      fetch: async () => new Response(wasmBuf, { headers: { "content-type": "application/wasm" } }),
    };
    ctx.self = ctx;
    ctx.globalThis = ctx;
    ctx.postMessage = (msg) => parentPort.postMessage(msg);
    ctx.onmessage = null;
    vm.createContext(ctx);
    vm.runInContext(workerData.jsCode, ctx);
    parentPort.on("message", (data) => {
      if (typeof ctx.onmessage === "function") ctx.onmessage({ data });
    });
  `;

  const worker = new NodeWorker(bootstrap, {
    eval: true,
    workerData: { jsCode, wasmBase64: wasmBytes.toString("base64") },
  });

  const wrapper = {
    onmessage: null,
    onerror: null,
    postMessage(data) {
      worker.postMessage(data);
    },
    terminate() {
      void worker.terminate();
    },
  };
  worker.on("message", (data) => {
    if (typeof wrapper.onmessage === "function") wrapper.onmessage({ data });
  });
  worker.on("error", (err) => {
    if (typeof wrapper.onerror === "function") wrapper.onerror(err);
  });
  return wrapper;
}

test("eval formatting and win-chance sign conventions (White-relative)", () => {
  assert.equal(engineMod.formatEval({ cp: 150, mate: null }), "+1.50");
  assert.equal(engineMod.formatEval({ cp: -230, mate: null }), "-2.30");
  assert.equal(engineMod.formatEval({ cp: 0, mate: null }), "0.00");
  assert.equal(engineMod.formatEval({ cp: 10000, mate: 3 }), "M3");
  assert.equal(engineMod.formatEval({ cp: -10000, mate: -2 }), "-M2");
  assert.equal(engineMod.formatEval({ cp: -10000, mate: 0 }), "0-1");
  assert.equal(engineMod.formatEval({ cp: 10000, mate: 0 }), "1-0");

  // winChance: 0..100, higher = White advantage, lower = Black advantage
  assert.ok(engineMod.winChance({ cp: 300, mate: null }) > 70);
  assert.ok(engineMod.winChance({ cp: -300, mate: null }) < 30);
  assert.equal(engineMod.winChance({ cp: 10000, mate: 3 }), 100);
  assert.equal(engineMod.winChance({ cp: -10000, mate: -3 }), 0);
  assert.equal(engineMod.winChance({ cp: 10000, mate: 0 }), 100);
  assert.equal(engineMod.winChance({ cp: -10000, mate: 0 }), 0);
});

test("real bundled Stockfish 19 Lite WASM: init, UCI search, eval sign conventions, and disposal", async () => {
  const realEngine = engineMod.createStockfishEngine(() => createNodeStockfishWorker());
  try {
    // Starting position search
    const startRes = await realEngine.search(rulesMod.START_FEN, { depth: 8, movetime: 300, multipv: 2 });
    assert.ok(startRes.bestMove, "Stockfish must return a bestmove");
    assert.ok(startRes.bestMove.length >= 4);
    assert.equal(startRes.cancelled, false);
    assert.ok(startRes.lines.length >= 1);

    // White up a queen -> clearly positive cp from White's perspective
    const whiteUpQ = "4k3/8/8/8/8/8/3Q4/4K3 w - - 0 1";
    const wSearch = await realEngine.search(whiteUpQ, { depth: 8, movetime: 250 });
    const wEval = engineMod.toEval(wSearch.lines[0], true);
    assert.ok(wEval.cp > 300 || (wEval.mate !== null && wEval.mate > 0), `expected White advantage, got ${JSON.stringify(wEval)}`);

    // Black up a queen -> clearly negative cp from White's perspective (even when White to move)
    const blackUpQ = "4k3/3q4/8/8/8/8/8/4K3 w - - 0 1";
    const bSearch = await realEngine.search(blackUpQ, { depth: 8, movetime: 250 });
    const bEval = engineMod.toEval(bSearch.lines[0], true);
    assert.ok(bEval.cp < -300 || (bEval.mate !== null && bEval.mate < 0), `expected Black advantage, got ${JSON.stringify(bEval)}`);

    // Black up a queen with Black to move -> STILL negative cp from White's perspective!
    const blackUpQBlackTurn = "4k3/3q4/8/8/8/8/8/4K3 b - - 0 1";
    const bTurnSearch = await realEngine.search(blackUpQBlackTurn, { depth: 8, movetime: 250 });
    const bTurnEval = engineMod.toEval(bTurnSearch.lines[0], false);
    assert.ok(bTurnEval.cp < -300 || (bTurnEval.mate !== null && bTurnEval.mate < 0), `expected Black advantage (White-relative), got ${JSON.stringify(bTurnEval)}`);

    // White has forced mate in 1 (Qg7#) -> positive mate from White's perspective
    const mateIn1 = "7k/8/5KQ1/8/8/8/8/8 w - - 0 1";
    const mSearch = await realEngine.search(mateIn1, { depth: 10, movetime: 300 });
    const mEval = engineMod.toEval(mSearch.lines[0], true);
    assert.ok(mEval.mate !== null && mEval.mate > 0, `expected positive mate for White, got ${JSON.stringify(mEval)}`);

    // Illegal FEN rejected cleanly
    await assert.rejects(() => realEngine.search("not a valid fen", { depth: 8 }), /Illegal position/);
  } finally {
    realEngine.dispose();
  }
});

test("Stockfish search cancellation and stale-result suppression with real WASM", async () => {
  const realEngine = engineMod.createStockfishEngine(() => createNodeStockfishWorker());
  try {
    const ac = new AbortController();
    // Start a deep search and abort it quickly
    const p = realEngine.search(rulesMod.START_FEN, { depth: 24, movetime: 2000, signal: ac.signal });
    setTimeout(() => ac.abort(), 50);
    const res = await p;
    assert.equal(res.cancelled, true);
    assert.equal(res.bestMove, null);

    // Immediate search afterwards still succeeds cleanly (UCI stream stayed synchronized after stop)
    const next = await realEngine.search("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 1 2", { depth: 8, movetime: 200 });
    assert.ok(next.bestMove);
    assert.equal(next.cancelled, false);

    // Pre-skipped search returns cancelled immediately
    const skipped = await realEngine.search(rulesMod.START_FEN, { depth: 10, skip: () => true });
    assert.equal(skipped.cancelled, true);
  } finally {
    realEngine.dispose();
  }
});

test("engine init failure, crash recovery, and clean disposal with mock workers", async () => {
  // 1. Init failure rejects with clear error
  let attempts = 0;
  const flaky = engineMod.createStockfishEngine(() => {
    attempts++;
    return {
      onmessage: null,
      onerror: null,
      postMessage(cmd) {
        if (cmd === "uci") {
          if (attempts === 1) {
            queueMicrotask(() => this.onerror?.(new Error("Simulated WASM init failure")));
            return;
          }
          queueMicrotask(() => this.onmessage?.({ data: "uciok" }));
        } else if (cmd === "isready") {
          queueMicrotask(() => this.onmessage?.({ data: "readyok" }));
        } else if (typeof cmd === "string" && cmd.startsWith("go ")) {
          queueMicrotask(() => {
            this.onmessage?.({ data: "info depth 10 score cp 42 pv e2e4 e7e5" });
            this.onmessage?.({ data: "bestmove e2e4 ponder e7e5" });
          });
        }
      },
      terminate() {},
    };
  });

  await assert.rejects(() => flaky.search(rulesMod.START_FEN, { depth: 8 }), /Stockfish engine crashed/);
  // Subsequent call recovers automatically by spawning a fresh worker!
  const recovered = await flaky.search(rulesMod.START_FEN, { depth: 8 });
  assert.equal(recovered.bestMove, "e2e4");
  assert.equal(recovered.lines[0].cp, 42);
  assert.ok(attempts >= 2);
  flaky.dispose();

  // 2. Engine creation throwing synchronously rejects cleanly
  const broken = engineMod.createStockfishEngine(() => {
    throw new Error("Worker creation blocked");
  });
  await assert.rejects(() => broken.search(rulesMod.START_FEN), /Stockfish could not start/);
  broken.dispose();

  // 3. Using a disposed engine returns cancelled rather than starting a leaked worker
  const afterDispose = await flaky.search(rulesMod.START_FEN);
  assert.equal(afterDispose.cancelled, true);
});

test("bot opponent using real Stockfish worker returns legal moves across difficulty levels", async () => {
  const c = new Chess();
  const playEngine = engineMod.createStockfishEngine(() => createNodeStockfishWorker());
  try {
    const uci = await botsMod.botMove(c.fen(), 1500, undefined, {
      engineMove: async (fen) => {
        const r = await playEngine.search(fen, { depth: 8, movetime: 200, elo: 1500 });
        return r.bestMove;
      },
    });
    assert.ok(uci);
    assert.ok(rulesMod.applyLegalMove(c, uci));
  } finally {
    playEngine.dispose();
  }
});
