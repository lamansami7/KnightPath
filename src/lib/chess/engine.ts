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
  readonly code: "unsupported" | "asset" | "boot-timeout" | "search-timeout" | "worker-error" | "no-result" | "cancelled";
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

/** Race a shared startup promise against one caller's AbortSignal without
 *  cancelling the shared startup itself. Always removes the abort listener. */
function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new EngineError("cancelled", "Analysis was cancelled."));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new EngineError("cancelled", "Analysis was cancelled."));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

export interface EngineDeps {
  createWorker?: () => Worker;
  checkAssets?: () => Promise<void>;
  bootTimeoutMs?: number;
  abortFallbackMs?: number;
}

const NON_RETRYABLE_CODES = new Set<EngineError["code"]>(["cancelled", "unsupported", "asset"]);

export class Engine {
  private worker: Worker | null = null;
  private pendingWorker: Worker | null = null;
  private booting: Promise<Worker> | null = null;
  private bootReject: ((e: Error) => void) | null = null;
  private bootTimer: ReturnType<typeof setTimeout> | null = null;
  private bootEpoch = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private onLine: ((line: string) => void) | null = null;
  private abandon: ((err?: EngineError) => void) | null = null;
  private searching = false;
  private generation = 0;
  private readonly createWorker: () => Worker;
  private readonly checkAssets: () => Promise<void>;
  private readonly bootTimeoutMs: number;
  private readonly abortFallbackMs: number;
  private readonly customWorker: boolean;

  constructor(deps: EngineDeps = {}) {
    this.customWorker = !!deps.createWorker;
    this.createWorker = deps.createWorker ?? (() => new Worker(ENGINE_URL));
    this.checkAssets = deps.checkAssets ?? checkEngineAssets;
    this.bootTimeoutMs = deps.bootTimeoutMs ?? BOOT_TIMEOUT_MS;
    this.abortFallbackMs = deps.abortFallbackMs ?? 4000;
  }

  private killWorker() {
    this.bootEpoch++;
    if (this.bootTimer) clearTimeout(this.bootTimer);
    this.bootTimer = null;
    const worker = this.worker;
    const pending = this.pendingWorker;
    this.worker = null;
    this.pendingWorker = null;
    this.booting = null;
    this.bootReject = null;
    this.onLine = null;
    this.searching = false;
    worker?.terminate();
    pending?.terminate();
  }

  /** Shared worker startup — deliberately independent of any individual
   *  caller's AbortSignal so one cancellation never kills startup needed by
   *  another queued search. Guarded by bootEpoch so stale workers can never
   *  overwrite a newer worker's state. */
  private boot(): Promise<Worker> {
    if (this.worker) return Promise.resolve(this.worker);
    if (this.booting) return this.booting;
    if (!this.customWorker && typeof Worker === "undefined") {
      return Promise.reject(new EngineError("unsupported", "This browser does not support Web Workers, which Stockfish needs. Try a current version of Chrome, Edge, Firefox or Safari."));
    }
    if (!this.customWorker && typeof WebAssembly === "undefined") {
      return Promise.reject(new EngineError("unsupported", "This browser does not support WebAssembly, which Stockfish needs. Try enabling it or use a current browser."));
    }
    const epoch = ++this.bootEpoch;
    const promise = (async () => {
      await this.checkAssets(); // fast, specific failure if the .wasm is missing
      if (epoch !== this.bootEpoch) {
        throw new EngineError("cancelled", "The engine was shut down before it finished starting.");
      }
      return await new Promise<Worker>((resolve, reject) => {
        let worker: Worker;
        try {
          worker = this.createWorker();
        } catch (e) {
          reject(new EngineError("worker-error", `Stockfish could not start: this browser refused to create the engine worker (${e instanceof Error ? e.message : "unknown error"}).`));
          return;
        }
        if (epoch !== this.bootEpoch) {
          worker.terminate();
          reject(new EngineError("cancelled", "The engine was shut down before it finished starting."));
          return;
        }
        this.pendingWorker = worker;
        let settled = false;
        const fail = (err: EngineError) => {
          if (settled) return;
          settled = true;
          if (epoch === this.bootEpoch) {
            if (this.bootTimer) clearTimeout(this.bootTimer);
            this.bootTimer = null;
            if (this.pendingWorker === worker) this.pendingWorker = null;
            this.booting = null;
            this.bootReject = null;
          }
          worker.terminate();
          reject(err);
        };
        this.bootReject = (err) => fail(err instanceof EngineError ? err : new EngineError("worker-error", err.message));
        this.bootTimer = setTimeout(
          () => fail(new EngineError("boot-timeout", "Stockfish took too long to start (20 s). Your connection or device may be very slow — try again, or reload the page.")),
          this.bootTimeoutMs,
        );
        worker.onerror = (e) => {
          if (epoch !== this.bootEpoch) return;
          const detail = (e as ErrorEvent)?.message ? `: ${(e as ErrorEvent).message}` : "";
          fail(new EngineError("worker-error", `Stockfish failed to start${detail}. The engine files may be corrupt or blocked — reload the page, and check any content blocker.`));
        };
        worker.onmessage = (e: MessageEvent) => {
          if (epoch !== this.bootEpoch || settled) return;
          const line = String(e.data);
          if (line === "uciok") worker.postMessage("isready");
          else if (line === "readyok") {
            settled = true;
            if (this.bootTimer) clearTimeout(this.bootTimer);
            this.bootTimer = null;
            this.bootReject = null;
            if (this.pendingWorker === worker) this.pendingWorker = null;
            this.worker = worker;
            // From now on a worker error immediately fails the active search
            // (instead of hanging until search timeout) and resets the worker.
            worker.onerror = (ev) => {
              if (this.worker !== worker) return;
              const detail = (ev as ErrorEvent)?.message ? `: ${(ev as ErrorEvent).message}` : "";
              const activeAbandon = this.abandon;
              this.abandon = null;
              this.killWorker();
              activeAbandon?.(new EngineError("worker-error", `Stockfish stopped unexpectedly${detail}.`));
            };
            worker.onmessage = (ev: MessageEvent) => {
              if (this.worker !== worker) return;
              this.onLine?.(String(ev.data));
            };
            resolve(worker);
          }
        };
        worker.postMessage("uci");
      });
    })();
    this.booting = promise;
    // Clear the cached promise on failure only if it is still the active boot.
    promise.catch(() => {
      if (this.booting === promise) this.booting = null;
    });
    return promise;
  }

  search(fen: string, opts: SearchOptions = {}): Promise<SearchResult> {
    const generation = this.generation;
    const cancelled = () => generation !== this.generation || !!opts.skip?.() || !!opts.signal?.aborted;
    const task = this.queue.then(async () => {
      if (cancelled()) return { lines: [], bestMove: null };
      try {
        return await this.run(fen, opts, generation);
      } catch (e) {
        if (cancelled()) return { lines: [], bestMove: null };
        if (e instanceof EngineError && NON_RETRYABLE_CODES.has(e.code)) throw e;
        // One automatic recovery with a fresh worker for transient failures.
        this.killWorker();
        if (cancelled()) return { lines: [], bestMove: null };
        return await this.run(fen, opts, generation);
      }
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  stop() {
    if (this.searching && this.worker) {
      this.worker.postMessage("stop");
    }
  }

  /** Free the worker's memory and cancel anything booting or searching. Waiting
   *  searches resolve as cancelled; disposeEngine() removes the instance so
   *  the next getEngine() creates a fresh one. */
  dispose() {
    this.generation++;
    const abandon = this.abandon;
    this.abandon = null;
    const rejectBoot = this.bootReject;
    this.bootReject = null;
    this.killWorker();
    abandon?.();
    rejectBoot?.(new EngineError("cancelled", "The engine was shut down before it finished starting."));
  }

  private async run(fen: string, o: SearchOptions, generation: number): Promise<SearchResult> {
    const isCancelled = () => generation !== this.generation || !!o.signal?.aborted || !!o.skip?.();
    if (isCancelled()) return { lines: [], bestMove: null };
    // Race only this caller against abort; the shared boot() keeps running.
    const worker = await raceWithAbort(this.boot(), o.signal);
    if (isCancelled()) return { lines: [], bestMove: null };
    if (worker !== this.worker) {
      throw new EngineError("worker-error", "Stockfish restarted before this search began.");
    }
    return new Promise((resolve, reject) => {
      const lines: Line[] = [];
      let settled = false;
      let abortTimer: ReturnType<typeof setTimeout> | null = null;
      this.searching = true;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (abortTimer) clearTimeout(abortTimer);
        if (this.worker === worker) {
          this.onLine = null;
          this.abandon = null;
          this.searching = false;
        }
        o.signal?.removeEventListener("abort", cancel);
        fn();
      };
      const timeout = setTimeout(
        () =>
          finish(() => {
            // Only kill this exact worker — never a newer replacement.
            if (this.worker === worker) this.killWorker();
            else worker.terminate();
            reject(new EngineError("search-timeout", "The engine stopped responding during analysis. It has been restarted — please try again."));
          }),
        (o.movetime ?? 10000) + 20000,
      );
      const cancel = () => {
        if (this.worker === worker) worker.postMessage("stop");
        // If a busy/stuck worker ignores `stop` on a slow device, resolve as
        // cancelled promptly without affecting any replacement worker.
        abortTimer ??= setTimeout(() => {
          finish(() => {
            if (this.worker === worker) this.killWorker();
            else worker.terminate();
            resolve({ lines: [], bestMove: null });
          });
        }, this.abortFallbackMs);
      };
      o.signal?.addEventListener("abort", cancel, { once: true });
      this.abandon = (err) => finish(() => (err ? reject(err) : resolve({ lines: [], bestMove: null })));
      this.onLine = (line) => {
        if (line.startsWith("info") && line.includes(" pv ") && !/(lower|upper)bound/.test(line)) {
          const score = line.match(/score (cp|mate) (-?\d+)/);
          if (!score) return;
          const index = Number(line.match(/multipv (\d+)/)?.[1] ?? 1) - 1;
          const pv = line.split(" pv ")[1]?.trim().split(/\s+/).filter(Boolean) ?? [];
          if (!pv.length) return;
          lines[index] = {
            cp: score[1] === "cp" ? Number(score[2]) : null,
            mate: score[1] === "mate" ? Number(score[2]) : null,
            depth: Number(line.match(/depth (\d+)/)?.[1] ?? 0),
            pv,
          };
        } else if (line.startsWith("bestmove")) {
          const best = line.split(/\s+/)[1];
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

/** Evaluate a position, handling finished games without asking the engine.
 *  Never fabricates a 0.00 score if a non-terminal search produced no lines. */
export async function analyzePosition(fen: string, opts: SearchOptions = {}): Promise<Analysis> {
  const chess = new Chess(fen);
  const white = chess.turn() === "w";
  if (chess.isGameOver()) {
    const ev: Eval = chess.isCheckmate() ? { cp: white ? -10000 : 10000, mate: 0 } : { cp: 0, mate: null };
    return { eval: ev, bestMove: null, lines: [], depth: 0 };
  }
  if (opts.signal?.aborted) {
    throw new EngineError("cancelled", "Analysis was cancelled.");
  }
  const res = await getEngine(opts.engine).search(fen, { depth: 14, movetime: 800, ...opts });
  if (opts.signal?.aborted) {
    throw new EngineError("cancelled", "Analysis was cancelled.");
  }
  const toEval = (l: Line): Eval => {
    const sign = white ? 1 : -1;
    if (l.mate != null) return { cp: sign * Math.sign(l.mate) * 10000, mate: sign * l.mate };
    return { cp: sign * (l.cp ?? 0), mate: null };
  };
  const lines = res.lines.map((l) => ({ eval: toEval(l), pv: l.pv }));
  if (!lines.length) {
    throw new EngineError("no-result", "Stockfish did not return an evaluation for this position. Try retrying.");
  }
  return { eval: lines[0].eval, bestMove: res.bestMove, lines, depth: res.lines[0]?.depth ?? 0 };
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
