// Stockfish regression tests.
//
// KnightPath once shipped public/engine/stockfish-19-lite-single.js WITHOUT
// its .wasm companion: the worker fetched a 404, never answered `uci`, and
// every engine feature (game review, endgame training, bots, analysis) hung
// forever. These tests pin the pair down and boot the real files end to end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";
import { Chess } from "chess.js";
import { checkEngine, FILES } from "../scripts/fetch-stockfish.mjs";

const ENGINE_JS = "stockfish-19-lite-single.js";
const ENGINE_WASM = "stockfish-19-lite-single.wasm";
const KQ_VS_K = "4k3/8/8/8/8/8/8/3QK3 w - - 0 1";

test("engine pair is present, intact and correctly named", () => {
  assert.deepEqual(checkEngine(), []);
  const js = readFileSync(new URL(`../public/engine/${ENGINE_JS}`, import.meta.url), "utf8");
  const wasmPath = new URL(`../public/engine/${ENGINE_WASM}`, import.meta.url);
  assert.ok(existsSync(wasmPath), `${ENGINE_WASM} must ship next to ${ENGINE_JS}`);
  const wasm = readFileSync(wasmPath);
  assert.equal(wasm.subarray(0, 4).toString("hex"), "0061736d", "wasm magic \\0asm");
  assert.ok(wasm.length > 1_000_000, "lite-single wasm is ~1.8 MB");
  // The JS derives the wasm URL from its own by replacing .js with .wasm, and
  // hardcodes the expected wasm byte length for its download-progress
  // callback. Both must line up with the file actually shipped.
  assert.match(js, /replace\(\/\\\.js\$\/i,"\.wasm"\)/);
  const hardcoded = js.match(/var n=(\d+),o=0,a=e\.body\.getReader/);
  assert.ok(hardcoded, "expected the streaming loader with its hardcoded total");
  assert.equal(Number(hardcoded[1]), wasm.length, "JS hardcoded wasm size must equal the shipped wasm");
  assert.deepEqual(Object.keys(FILES).sort(), [ENGINE_JS, ENGINE_WASM].sort());
});

/** Serve public/ like Next.js does (wasm as application/wasm). */
async function servePublic() {
  const root = new URL("../public/", import.meta.url).pathname;
  const server = createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let path;
    try {
      path = root + url.replace(/^\/+/, "");
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (!existsSync(path) || path.includes("..")) {
      res.writeHead(404).end("not found");
      return;
    }
    const type = path.endsWith(".wasm") ? "application/wasm" : path.endsWith(".js") ? "text/javascript" : "application/octet-stream";
    res.writeHead(200, { "content-type": type });
    res.end(readFileSync(path));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

/**
 * Boot the shipped engine JS in a vm context that mimics a browser Worker
 * global scope (self/location/onmessage=null/postMessage), with a real HTTP
 * server supplying the wasm. This exercises the exact browser code path —
 * fetch the .wasm, instantiateStreaming, UCI — that was broken by the
 * missing file, without needing a real browser.
 */
async function bootInSimulatedWorker(origin) {
  const code = readFileSync(new URL(`../public/engine/${ENGINE_JS}`, import.meta.url), "utf8");
  const messages = [];
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch,
    WebAssembly,
    Headers,
    Response,
    Request,
    ReadableStream,
    TextEncoder,
    TextDecoder,
    URL,
    performance,
    crypto,
    queueMicrotask,
    XMLHttpRequest: class {
      open() {}
      send() {
        this.onerror?.(new Error("XMLHttpRequest unavailable in test worker"));
      }
    },
    postMessage: (m) => messages.push(String(m)),
  };
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.WorkerGlobalScope = function WorkerGlobalScope() {};
  sandbox.window = undefined;
  sandbox.onmessage = null; // a real WorkerGlobalScope starts with onmessage=null
  sandbox.location = {
    href: `${origin}/engine/${ENGINE_JS}`,
    pathname: `/engine/${ENGINE_JS}`,
    origin,
    hash: "",
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: ENGINE_JS });
  assert.equal(typeof sandbox.onmessage, "function", "engine worker must install onmessage");

  const waitFor = async (pred, label, ms = 30000) => {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = messages.find(pred);
      if (hit) return hit;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}; engine said: ${messages.slice(-8).join(" | ") || "(nothing)"}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  const send = (line) => sandbox.onmessage({ data: line });
  return { messages, waitFor, send };
}

const legalBestMove = (fen, uci) => new Chess(fen).moves({ verbose: true }).some((m) => m.from + m.to + (m.promotion ?? "") === uci);

test("browser worker path: uci/isready/position/go/stop all answer", { timeout: 120000 }, async () => {
  const { server, origin } = await servePublic();
  try {
    // The asset check KnightPath now does before booting must pass here too.
    const head = await fetch(`${origin}/engine/${ENGINE_WASM}`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.match(head.headers.get("content-type") ?? "", /application\/wasm/);

    const { waitFor, send } = await bootInSimulatedWorker(origin);
    send("uci");
    assert.equal(await waitFor((m) => m === "uciok", "uciok"), "uciok");
    send("isready");
    assert.equal(await waitFor((m) => m === "readyok", "readyok"), "readyok");

    send(`position fen ${KQ_VS_K}`);
    send("go depth 10");
    const bm = await waitFor((m) => m.startsWith("bestmove"), "bestmove");
    const uci = bm.split(" ")[1];
    assert.ok(legalBestMove(KQ_VS_K, uci), `bestmove ${uci} must be legal in KQ vs K`);
    assert.ok((await waitFor((m) => m.includes("score cp") || m.includes("score mate"), "info score")).length > 0);

    // stop must end a deep search promptly instead of hanging.
    send("position fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    send("go depth 30");
    await waitFor((m) => m.startsWith("info depth 5"), "depth 5 info");
    const t0 = Date.now();
    send("stop");
    const stopped = await waitFor((m, _i, arr) => m.startsWith("bestmove") && arr.filter((x) => x.startsWith("bestmove")).length >= 2, "bestmove after stop", 10000);
    assert.ok(stopped.startsWith("bestmove"));
    assert.ok(Date.now() - t0 < 10000, "stop should produce bestmove quickly");
    send("quit");
  } finally {
    server.close();
  }
});

test("node path: engine answers UCI over stdio and returns a legal move", { timeout: 60000 }, async () => {
  const child = spawn(process.execPath, [new URL(`../public/engine/${ENGINE_JS}`, import.meta.url).pathname], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = [];
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => {
    buffer += d;
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      lines.push(buffer.slice(0, i).trim());
      buffer = buffer.slice(i + 1);
    }
  });
  const waitFor = async (pred, label, ms = 30000) => {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = lines.find(pred);
      if (hit) return hit;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}; got: ${lines.slice(-8).join(" | ") || "(nothing)"}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  try {
    child.stdin.write("uci\n");
    assert.equal(await waitFor((m) => m === "uciok", "uciok"), "uciok");
    child.stdin.write("isready\n");
    assert.equal(await waitFor((m) => m === "readyok", "readyok"), "readyok");
    child.stdin.write(`position fen ${KQ_VS_K}\ngo depth 8\n`);
    const bm = await waitFor((m) => m.startsWith("bestmove"), "bestmove");
    assert.ok(legalBestMove(KQ_VS_K, bm.split(" ")[1]));
    child.stdin.write("quit\n");
  } finally {
    child.kill();
  }
});

// ---------------------------------------------------------------------------
// Deterministic concurrency & cancellation tests for Engine lifecycle
// ---------------------------------------------------------------------------
const { Engine, EngineError } = await import("@/lib/chess/engine");

function makeFakeWorkerFactory(onPost) {
  const workers = [];
  const createWorker = () => {
    const w = {
      posted: [],
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        this.posted.push(String(msg));
        onPost?.(this, String(msg), workers.indexOf(this));
      },
      terminate() {
        this.terminated = true;
      },
      emit(line) {
        this.onmessage?.({ data: line });
      },
      fail(message = "boom") {
        this.onerror?.({ message });
      },
    };
    workers.push(w);
    return w;
  };
  return { workers, createWorker };
}

test("engine concurrency: cancelling one caller during shared boot does not kill startup for another", async () => {
  const { workers, createWorker } = makeFakeWorkerFactory((w, msg) => {
    if (msg.startsWith("go ")) {
      queueMicrotask(() => {
        w.emit("info depth 10 score cp 42 pv e2e4 e7e5");
        w.emit("bestmove e2e4");
      });
    }
  });
  const engine = new Engine({ createWorker, checkAssets: async () => {}, bootTimeoutMs: 5000 });
  const a = new AbortController();
  const b = new AbortController();

  const pA = engine.search("startpos", { signal: a.signal });
  const pB = engine.search("startpos", { signal: b.signal });

  // Wait until the single worker is created and awaiting uciok.
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(workers.length, 1);
  assert.equal(workers[0].terminated, false);

  // Abort caller A while boot is still pending.
  a.abort();
  const resA = await pA;
  assert.deepEqual(resA, { lines: [], bestMove: null });
  // Shared worker MUST remain alive for caller B!
  assert.equal(workers[0].terminated, false);

  // Complete UCI boot handshake now; caller B should finish on the same worker.
  workers[0].emit("uciok");
  workers[0].emit("readyok");
  const resB = await pB;
  assert.equal(workers.length, 1);
  assert.equal(resB.bestMove, "e2e4");
  assert.equal(resB.lines[0].cp, 42);
  engine.dispose();
});

test("engine lifecycle: dispose terminates pending worker, cancels waiters, and does not retry", async () => {
  const { workers, createWorker } = makeFakeWorkerFactory();
  const engine = new Engine({ createWorker, checkAssets: async () => {}, bootTimeoutMs: 5000 });
  const p1 = engine.search("fen1");
  const p2 = engine.search("fen2");
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(workers.length, 1);

  engine.dispose();
  assert.equal(workers[0].terminated, true);
  assert.deepEqual(await p1, { lines: [], bestMove: null });
  assert.deepEqual(await p2, { lines: [], bestMove: null });
  // Must NOT spawn a replacement worker after dispose.
  assert.equal(workers.length, 1);
});

test("engine recovery: mid-search worker.onerror fails immediately and recovers on a fresh worker", async () => {
  const { workers, createWorker } = makeFakeWorkerFactory((w, msg, idx) => {
    if (msg === "uci") queueMicrotask(() => w.emit("uciok"));
    else if (msg === "isready") queueMicrotask(() => w.emit("readyok"));
    else if (msg.startsWith("go ")) {
      queueMicrotask(() => {
        if (idx === 0) {
          w.fail("wasm trapped");
        } else {
          w.emit("info depth 8 score cp 15 pv d2d4");
          w.emit("bestmove d2d4");
        }
      });
    }
  });
  const engine = new Engine({ createWorker, checkAssets: async () => {}, bootTimeoutMs: 5000 });
  const res = await engine.search("fen");
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminated, true);
  assert.equal(res.bestMove, "d2d4");
  // Late error from stale worker 0 must NOT kill active worker 1.
  workers[0].fail("late stale error");
  assert.equal(workers[1].terminated, false);
  engine.dispose();
});

test("engine cancellation: abort fallback kills only a stuck worker and leaves engine recoverable", async () => {
  const { workers, createWorker } = makeFakeWorkerFactory((w, msg, idx) => {
    if (msg === "uci") queueMicrotask(() => w.emit("uciok"));
    else if (msg === "isready") queueMicrotask(() => w.emit("readyok"));
    else if (msg.startsWith("go ") && idx === 1) {
      queueMicrotask(() => {
        w.emit("info depth 9 score cp 30 pv c2c4");
        w.emit("bestmove c2c4");
      });
    }
    // Worker 0 intentionally ignores `stop` to exercise the abort fallback.
  });
  const engine = new Engine({ createWorker, checkAssets: async () => {}, bootTimeoutMs: 5000, abortFallbackMs: 60 });
  const ac = new AbortController();
  const stuck = engine.search("fen1", { signal: ac.signal });
  await new Promise((r) => setTimeout(r, 15));
  // stop() while active sends "stop"
  engine.stop();
  assert.ok(workers[0].posted.includes("stop"));

  ac.abort();
  const res1 = await stuck;
  assert.deepEqual(res1, { lines: [], bestMove: null });
  assert.equal(workers[0].terminated, true);

  // Subsequent search recovers cleanly on worker 1.
  const res2 = await engine.search("fen2");
  assert.equal(workers.length, 2);
  assert.equal(res2.bestMove, "c2c4");
  engine.dispose();

  // stop() when idle must not post stray commands.
  const before = workers[1].posted.length;
  engine.stop();
  assert.equal(workers[1].posted.length, before);
});

test("engine errors: non-retryable asset errors fail fast without creating a worker", async () => {
  let checks = 0;
  const { workers, createWorker } = makeFakeWorkerFactory();
  const engine = new Engine({
    createWorker,
    checkAssets: async () => {
      checks++;
      throw new EngineError("asset", "missing wasm");
    },
  });
  await assert.rejects(() => engine.search("fen"), (e) => e instanceof EngineError && e.code === "asset");
  assert.equal(checks, 1);
  assert.equal(workers.length, 0);
});

test("engine parsing: bestmove (none) normalizes to null and queued searches stay serialized", async () => {
  const { workers, createWorker } = makeFakeWorkerFactory((w, msg) => {
    if (msg === "uci") queueMicrotask(() => w.emit("uciok"));
    else if (msg === "isready") queueMicrotask(() => w.emit("readyok"));
    else if (msg.startsWith("go ")) {
      queueMicrotask(() => {
        w.emit("info depth 1 score cp 0 pv ");
        w.emit("bestmove (none)");
      });
    }
  });
  const engine = new Engine({ createWorker, checkAssets: async () => {}, bootTimeoutMs: 5000 });
  const [r1, r2] = await Promise.all([engine.search("fen1"), engine.search("fen2")]);
  assert.equal(workers.length, 1);
  assert.equal(r1.bestMove, null);
  assert.equal(r1.lines.length, 0);
  assert.equal(r2.bestMove, null);
  engine.dispose();
});
