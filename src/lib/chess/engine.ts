import { Chess } from "chess.js";
import { readPrefs } from "../prefs";

export interface Line {
  cp: number | null; // side-to-move perspective
  mate: number | null;
  pv: string[]; // UCI
  depth: number;
}

export interface SearchResult {
  lines: Line[];
  bestMove: string | null;
}

export interface SearchOptions {
  depth?: number;
  movetime?: number;
  multipv?: number;
  skill?: number; // 0..20
  elo?: number; // 1320..3190
  signal?: AbortSignal;
  /** Checked when the search reaches the front of the queue. */
  skip?: () => boolean;
  /** Which worker to use; defaults to the interactive analysis engine. */
  engine?: string;
}

/** Evaluation from White's point of view. mate === 0 means the game has ended in checkmate. */
export interface Eval {
  cp: number;
  mate: number | null;
}

export interface Analysis {
  eval: Eval;
  bestMove: string | null;
  lines: { eval: Eval; pv: string[] }[];
  depth: number;
}

/**
 * Stockfish 19.0.2 "lite-single" (nmrugg/stockfish.js, GPLv3): a single-threaded
 * ~1.8 MB WASM build — the lightest real Stockfish that still plays at full
 * strength, which matters on a Chromebook. The JS derives the WASM URL from its
 * own URL by replacing `.js` with `.wasm`, so the pair MUST ship together:
 *
 *   public/engine/stockfish-19-lite-single.js    (sha256 2ecba877…)
 *   public/engine/stockfish-19-lite-single.wasm  (sha256 ee4f115b…)
 *
 * The WASM file was missing from this repo until 2026-12-24, which is why every
 * engine feature hung forever: the worker fetched a 404 and never answered
 * `uci`. `npm run engine:check` (scripts/fetch-stockfish.mjs) verifies the
 * pair; tests/engine.test.mjs boots the real files end to end.
 */
const ENGINE_URL = "/engine/stockfish-19-lite-single.js";
const ENGINE_WASM_URL = "/engine/stockfish-19-lite-single.wasm";
const BOOT_TIMEOUT_MS = 20000;

export class EngineError extends Error {
  readonly code: "unsupported" | "asset" | "boot-timeout" | "search-timeout" | "worker-error";
  constructor(code: EngineError["code"], message: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

/** Is the companion WASM actually served? Checked once per boot so a missing
 *  asset fails in milliseconds with a precise message instead of a 20 s hang. */
let wasmChecked: Promise<void> | null = null;
function checkEngineAssets(): Promise<void> {
  wasmChecked ??= (async () => {
    let res: Response;
    try {
      res = await fetch(ENGINE_WASM_URL, { method: "HEAD", cache: "no-cache" });
      if (res.status === 405 || res.status === 501) {
        // A host that refuses HEAD: probe with a one-byte range request instead.
        res = await fetch(ENGINE_WASM_URL, { headers: { Range: "bytes=0-0" }, cache: "no-cache" });
      }
    } catch {
      throw new EngineError("asset", "Stockfish could not be loaded: the engine files did not arrive. Check your connection and reload the page.");
    }
    if (!res.ok) {
      throw new EngineError(
        "asset",
        `Stockfish could not be loaded: the engine file ${ENGINE_WASM_URL} returned HTTP ${res.status}. This is a deployment problem (a missing engine file), not your browser — please report it.`,
      );
    }
    const type = res.headers.get("content-type") ?? "";
    if (type && !type.includes("application/wasm") && !type.includes("octet-stream")) {
      // instantiateStreaming refuses non-WASM MIME; the worker would fail opaquely.
      throw new EngineError("asset", `Stockfish could not be loaded: the engine file was served as “${type}” instead of application/wasm. This is a server configuration problem — please report it.`);
    }
  })().catch((e) => {
    wasmChecked = null; // a later boot may retry after a transient failure
    throw e;
  });
  return wasmChecked;
}

class Engine {
  private worker: Worker | null = null;
  private booting: Promise<Worker> | null = null;
  private bootReject: ((e: Error) => void) | null = null;
  private bootTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private onLine: ((line: string) => void) | null = null;
  private abandon: (() => void) | null = null;
  private generation = 0;

  private killWorker() {
    if (this.bootTimer) clearTimeout(this.bootTimer);
    this.bootTimer = null;
    this.worker?.terminate();
    this.worker = null;
    this.booting = null;
    this.bootReject = null;
    this.onLine = null;
  }

  private boot(): Promise<Worker> {
    if (this.booting) return this.booting;
    if (typeof Worker === "undefined") {
      return Promise.reject(new EngineError("unsupported", "This browser does not support Web Workers, which Stockfish needs. Try a current version of Chrome, Edge, Firefox or Safari."));
    }
    if (typeof WebAssembly === "undefined") {
      return Promise.reject(new EngineError("unsupported", "This browser does not support WebAssembly, which Stockfish needs. Try enabling it or use a current browser."));
    }
    this.booting = (async () => {
      await checkEngineAssets(); // fast, specific failure if the .wasm is missing
      return await new Promise<Worker>((resolve, reject) => {
        let worker: Worker;
        try {
          worker = new Worker(ENGINE_URL);
        } catch (e) {
          reject(new EngineError("worker-error", `Stockfish could not start: this browser refused to create the engine worker (${e instanceof Error ? e.message : "unknown error"}).`));
          return;
        }
        this.pendingWorker = worker;
        const fail = (err: EngineError) => {
          if (this.bootTimer) clearTimeout(this.bootTimer);
          this.bootTimer = null;
          if (this.pendingWorker === worker) this.pendingWorker = null;
          worker.terminate();
          if (this.booting) this.booting = null;
          this.bootReject = null;
          reject(err);
        };
        this.bootReject = reject;
        this.bootTimer = setTimeout(
          () => fail(new EngineError("boot-timeout", "Stockfish took too long to start (20 s). Your connection or device may be very slow — try again, or reload the page.")),
          BOOT_TIMEOUT_MS,
        );
        worker.onerror = (e) => {
          const detail = (e as ErrorEvent).message ? `: ${(e as ErrorEvent).message}` : "";
          fail(new EngineError("worker-error", `Stockfish failed to start${detail}. The engine files may be corrupt or blocked — reload the page, and check any content blocker. `));
        };
        worker.onmessage = (e: MessageEvent) => {
          const line = String(e.data);
          if (line === "uciok") worker.postMessage("isready");
          else if (line === "readyok") {
            if (this.bootTimer) clearTimeout(this.bootTimer);
            this.bootTimer = null;
            this.bootReject = null;
            if (this.pendingWorker === worker) this.pendingWorker = null;
            this.worker = worker;
            // From now on a worker error kills this engine; the next search boots a fresh one.
            worker.onerror = () => {
              this.killWorker();
            };
            worker.onmessage = (ev: MessageEvent) => this.onLine?.(String(ev.data));
            resolve(worker);
          }
        };
        worker.postMessage("uci");
      });
    })();
    // A failed boot must not poison later calls: clear the cached promise.
    this.booting.catch(() => {
      this.booting = null;
    });
    return this.booting;
  }

  search(fen: string, opts: SearchOptions = {}): Promise<SearchResult> {
    const generation = this.generation;
    const cancelled = () => generation !== this.generation || !!opts.skip?.() || !!opts.signal?.aborted;
    const task = this.queue.then(async () => {
      if (cancelled()) return { lines: [], bestMove: null };
      try {
        return await this.run(fen, opts);
      } catch (e) {
        // One automatic recovery with a fresh worker, unless the caller
        // cancelled (then the empty result is the caller's signal to stop).
        if (cancelled() || this.generation !== generation) throw e;
        this.killWorker();
        if (opts.signal?.aborted || opts.skip?.()) return { lines: [], bestMove: null };
        return await this.run(fen, opts);
      }
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  stop() {
    this.worker?.postMessage("stop");
  }

  /** Free the worker's memory and reject anything still booting. Waiting
   *  searches resolve as cancelled; the engine object itself is discarded
   *  by disposeEngine(), so the next getEngine() builds a fresh one. */
  dispose() {
    this.generation++;
    if (this.bootTimer) clearTimeout(this.bootTimer);
    this.bootTimer = null;
    const reject = this.bootReject;
    this.bootReject = null;
    this.abandon?.();
    this.abandon = null;
    const worker = this.worker;
    this.worker = null;
    this.booting = null;
    worker?.terminate();
    // Boot waiters (including a run() still awaiting boot) must not hang.
    // The in-flight boot promise's own worker is unreachable here, so also
    // reject via the stored handler; the underlying worker reference is
    // held by the boot closure and will time out harmlessly on its own —
    // instead, terminate it through a dedicated field:
    this.pendingWorker?.terminate();
    this.pendingWorker = null;
    reject?.(new EngineError("worker-error", "The engine was shut down before it finished starting."));
    this.onLine = null;
  }

  private pendingWorker: Worker | null = null;

  private async run(fen: string, o: SearchOptions): Promise<SearchResult> {
    const worker = await this.boot();
    return new Promise((resolve, reject) => {
      const lines: Line[] = [];
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.onLine = null;
        this.abandon = null;
        o.signal?.removeEventListener("abort", cancel);
        fn();
      };
      const timeout = setTimeout(
        () =>
          finish(() => {
            // A hung engine is terminated so the next search boots a fresh one.
            this.killWorker();
            reject(new EngineError("search-timeout", "The engine stopped responding during analysis. It has been restarted — please try again."));
          }),
        (o.movetime ?? 10000) + 20000,
      );
      const cancel = () => worker.postMessage("stop");
      o.signal?.addEventListener("abort", cancel, { once: true });
      this.abandon = () => finish(() => resolve({ lines: [], bestMove: null }));
      this.onLine = (line) => {
        if (line.startsWith("info") && line.includes(" pv ") && !/(lower|upper)bound/.test(line)) {
          const score = line.match(/score (cp|mate) (-?\d+)/);
          if (!score) return;
          const index = Number(line.match(/multipv (\d+)/)?.[1] ?? 1) - 1;
          lines[index] = {
            cp: score[1] === "cp" ? Number(score[2]) : null,
            mate: score[1] === "mate" ? Number(score[2]) : null,
            depth: Number(line.match(/depth (\d+)/)?.[1] ?? 0),
            pv: line.split(" pv ")[1].trim().split(" "),
          };
        } else if (line.startsWith("bestmove")) {
          const best = line.split(" ")[1];
          finish(() => resolve({ lines: lines.filter(Boolean), bestMove: best && best !== "(none)" ? best : null }));
        }
      };
      worker.postMessage(`setoption name MultiPV value ${o.multipv ?? 1}`);
      worker.postMessage(`setoption name UCI_LimitStrength value ${o.elo ? "true" : "false"}`);
      if (o.elo) worker.postMessage(`setoption name UCI_Elo value ${Math.round(Math.min(3190, Math.max(1320, o.elo)))}`);
      worker.postMessage(`setoption name Skill Level value ${o.skill ?? 20}`);
      worker.postMessage(`position fen ${fen}`);
      worker.postMessage(`go depth ${o.depth ?? 16}${o.movetime ? ` movetime ${o.movetime}` : ""}`);
    });
  }
}

const engines: Record<string, Engine> = {};
/** Separate workers so a bot thinking never blocks analysis or hints. */
export function getEngine(name = "analysis"): Engine {
  return (engines[name] ??= new Engine());
}

/**
 * Decide how many engines a review may run, from the hardware and the user's choice.
 * Automatic is deliberately conservative (at most 2) because KnightPath targets
 * Chromebooks: deviceMemory is unavailable in some browsers, and four WASM
 * engines on a weak device exhaust memory long before they help. Users who
 * want more can pick 3 or 4 explicitly in Settings.
 */
export function chooseWorkers(cores: number, memoryGb: number | undefined, choice: string): number {
  const fromCores = Math.max(1, Math.min(4, cores - 1));
  if (choice === "3" || choice === "4") return Math.min(Number(choice), Math.max(1, cores), 4);
  if (choice !== "auto") return Math.max(1, Math.min(Number(choice) || 1, cores, 4));
  if (memoryGb !== undefined && memoryGb <= 2) return 1;
  // Unknown memory (Firefox/Safari) or modest hardware: stay light.
  return Math.min(2, fromCores);
}

export function reviewWorkers(): number {
  if (typeof navigator === "undefined") return 1;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return chooseWorkers(nav.hardwareConcurrency || 2, nav.deviceMemory, readPrefs().threads);
}

export function disposeEngine(name: string) {
  engines[name]?.dispose();
  delete engines[name];
}

/** Evaluate a position, handling finished games without asking the engine. */
export async function analyzePosition(fen: string, opts: SearchOptions = {}): Promise<Analysis> {
  const chess = new Chess(fen);
  const white = chess.turn() === "w";
  if (chess.isGameOver()) {
    const ev: Eval = chess.isCheckmate() ? { cp: white ? -10000 : 10000, mate: 0 } : { cp: 0, mate: null };
    return { eval: ev, bestMove: null, lines: [], depth: 0 };
  }
  const res = await getEngine(opts.engine).search(fen, { depth: 14, movetime: 800, ...opts });
  const toEval = (l: Line): Eval => {
    const sign = white ? 1 : -1;
    if (l.mate != null) return { cp: sign * Math.sign(l.mate) * 10000, mate: sign * l.mate };
    return { cp: sign * (l.cp ?? 0), mate: null };
  };
  const lines = res.lines.map((l) => ({ eval: toEval(l), pv: l.pv }));
  return { eval: lines[0]?.eval ?? { cp: 0, mate: null }, bestMove: res.bestMove, lines, depth: res.lines[0]?.depth ?? 0 };
}

/** White's winning chances, 0..100. */
export function winChance(ev: Eval): number {
  if (ev.mate != null) return ev.mate > 0 || (ev.mate === 0 && ev.cp > 0) ? 100 : 0;
  return 100 / (1 + Math.exp(-0.00368208 * ev.cp));
}

export function formatEval(ev: Eval): string {
  if (ev.mate === 0) return ev.cp > 0 ? "1-0" : "0-1";
  if (ev.mate != null) return `${ev.mate > 0 ? "" : "-"}M${Math.abs(ev.mate)}`;
  return `${ev.cp > 0 ? "+" : ""}${(ev.cp / 100).toFixed(2)}`;
}
