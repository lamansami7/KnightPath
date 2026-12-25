import { readPrefs } from "../prefs";
import type { EngineLine, Eval } from "@/lib/types";
import { isPromotionMove, parseUciMove, validateLegalFen } from "./rules";

export type { EngineLine, Eval };

export interface Line {
  cp: number | null; // side-to-move perspective
  mate: number | null;
  pv: string[]; // UCI
  depth: number;
}

export interface SearchResult {
  lines: Line[];
  bestMove: string | null;
  cancelled?: boolean;
}

export interface SearchOptions {
  depth?: number;
  movetime?: number;
  multipv?: number;
  skill?: number; // 0..20
  elo?: number; // 1320..3190
  signal?: AbortSignal;
  /** Legacy skip predicate checked before starting a queued search. Prefer `signal`. */
  skip?: () => boolean;
  /** Which worker to use; defaults to the interactive analysis engine. */
  engine?: string;
  /** Send `ucinewgame` before searching to clear transposition tables for a new game. */
  newGame?: boolean;
}

export interface Analysis {
  eval: Eval;
  bestMove: string | null;
  lines: EngineLine[];
  depth: number;
  cancelled?: boolean;
}

export type EngineWorker = {
  postMessage: (message: string) => void;
  terminate: () => void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
};

export type WorkerFactory = () => EngineWorker;

const STOCKFISH_HASH = process.env.STOCKFISH_HASH ?? "";
const MIN_MOVETIME_MS = 20;
const MAX_MOVETIME_MS = 15000;
const MAX_DEPTH = 30;
const BOOT_TIMEOUT_MS = 20000;
const READY_TIMEOUT_MS = 10000;
const ABORT_DRAIN_TIMEOUT_MS = 2000;

export function defaultHashMb(): number {
  if (typeof navigator !== "undefined") {
    const mem = (navigator as { deviceMemory?: number }).deviceMemory;
    if (typeof mem === "number" && mem <= 2) return 8;
  }
  return 16;
}

export function createStockfishEngine(
  workerFactory: WorkerFactory = createBrowserWorker,
  hashMb: number = defaultHashMb()
): Engine {
  return new Engine(workerFactory, hashMb);
}

export function createBrowserWorker(): EngineWorker {
  if (typeof Worker === "undefined" || typeof location === "undefined") {
    throw new Error("Stockfish could not start. Check your connection and that your browser supports WebAssembly.");
  }
  const workerUrl = `${location.origin}/engine/stockfish-19-lite-single.js${STOCKFISH_HASH ? `?v=${STOCKFISH_HASH.slice(0, 10)}` : ""}`;
  const worker = new Worker(workerUrl);
  return {
    postMessage: (msg: string) => worker.postMessage(msg),
    terminate: () => worker.terminate(),
    set onmessage(fn: ((event: { data: unknown }) => void) | null) {
      worker.onmessage = fn ? (e: MessageEvent) => fn({ data: e.data }) : null;
    },
    get onmessage() {
      return null;
    },
    set onerror(fn: ((event: { message?: string }) => void) | null) {
      worker.onerror = fn ? (e: ErrorEvent) => fn({ message: e.message }) : null;
    },
    get onerror() {
      return null;
    },
  };
}

export function toEval(raw: { cp: number | null; mate: number | null }, whiteToMove: boolean): Eval {
  const sign = whiteToMove ? 1 : -1;
  if (raw.mate != null) {
    if (raw.mate === 0) return { cp: whiteToMove ? -10000 : 10000, mate: 0 };
    return { cp: sign * Math.sign(raw.mate) * 10000, mate: sign * raw.mate };
  }
  return { cp: sign * (raw.cp ?? 0), mate: null };
}

export function winChance(ev: Eval): number {
  if (!ev || !Number.isFinite(ev.cp)) return 50;
  if (ev.mate != null) return ev.mate > 0 || (ev.mate === 0 && ev.cp > 0) ? 100 : 0;
  return 100 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, ev.cp))));
}

export function formatEval(ev: Eval): string {
  if (!ev) return "+0.00";
  if (ev.mate === 0) return ev.cp > 0 ? "1-0" : "0-1";
  if (ev.mate != null) return `${ev.mate > 0 ? "" : "-"}M${Math.abs(ev.mate)}`;
  const cp = Number.isFinite(ev.cp) ? ev.cp : 0;
  return `${cp > 0 ? "+" : ""}${(cp / 100).toFixed(2)}`;
}

export function parseInfoLine(line: string): (Line & { multipv: number }) | null {
  if (!line.startsWith("info") || !line.includes(" pv ") || /(lower|upper)bound/.test(line)) return null;
  const score = line.match(/score (cp|mate) (-?\d+)/);
  if (!score) return null;
  const pv = line.split(" pv ")[1]?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (pv.length === 0) return null;
  const index = Number(line.match(/multipv (\d+)/)?.[1] ?? 1);
  const depth = Number(line.match(/depth (\d+)/)?.[1] ?? 0);
  return {
    multipv: index,
    cp: score[1] === "cp" ? Number(score[2]) : null,
    mate: score[1] === "mate" ? Number(score[2]) : null,
    depth: Number.isFinite(depth) ? depth : 0,
    pv,
  };
}

export function finishedPositionAnalysis(fen: string): Analysis | null {
  const check = validateLegalFen(fen);
  if (!check.ok) return null;
  const chess = check.chess;
  if (chess.isCheckmate()) {
    const white = chess.turn() === "w";
    return {
      eval: { cp: white ? -10000 : 10000, mate: 0 },
      bestMove: null,
      lines: [],
      depth: 0,
    };
  }
  if (chess.isDraw()) {
    return {
      eval: { cp: 0, mate: null },
      bestMove: null,
      lines: [],
      depth: 0,
    };
  }
  return null;
}

type ActiveJob = {
  whiteToMove: boolean;
  multipv: number;
  lines: (Line | undefined)[];
  aborted: boolean;
  done: boolean;
  abortedListener?: () => void;
  signal?: AbortSignal;
  resolve: (res: SearchResult) => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};

export class Engine {
  private worker: EngineWorker | null = null;
  private booting: Promise<void> | null = null;
  private bootCancel: ((err?: Error) => void) | null = null;
  private readyWaiters: { resolve: () => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }[] = [];
  private current: ActiveJob | null = null;
  private abortedSearchPending = false;
  private abortedDrainWaiter: { resolve: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private wantNewGame = false;
  private disposed = false;

  constructor(
    private readonly workerFactory: WorkerFactory = createBrowserWorker,
    private readonly hashMb: number = defaultHashMb()
  ) {}

  notifyNewGame() {
    this.wantNewGame = true;
  }

  stop() {
    if (this.current && !this.current.done) {
      this.current.aborted = true;
      try {
        this.worker?.postMessage("stop");
      } catch {
        // ignore
      }
    }
  }

  private finishJobAbortListener(job: ActiveJob) {
    if (job.signal && job.abortedListener) {
      job.signal.removeEventListener("abort", job.abortedListener);
      job.abortedListener = undefined;
    }
  }

  private destroyWorker(err?: Error) {
    if (this.bootCancel) {
      const cancel = this.bootCancel;
      this.bootCancel = null;
      cancel(err);
    }
    if (this.abortedDrainWaiter) {
      clearTimeout(this.abortedDrainWaiter.timer);
      const waiter = this.abortedDrainWaiter;
      this.abortedDrainWaiter = null;
      waiter.resolve();
    }
    if (this.readyWaiters.length > 0) {
      const waiters = this.readyWaiters.splice(0, this.readyWaiters.length);
      const rejectErr = err ?? new Error("Stockfish worker stopped.");
      for (const w of waiters) {
        clearTimeout(w.timer);
        w.reject(rejectErr);
      }
    }
    if (this.current) {
      const job = this.current;
      this.current = null;
      this.finishJobAbortListener(job);
      if (job.timer) clearTimeout(job.timer);
      if (!job.done) {
        job.done = true;
        if (err && !job.aborted) job.reject(err);
        else job.resolve({ lines: [], bestMove: null, cancelled: true });
      }
    }
    const w = this.worker;
    this.worker = null;
    this.booting = null;
    this.abortedSearchPending = false;
    if (w) {
      w.onmessage = null;
      w.onerror = null;
      try {
        w.terminate();
      } catch {
        // ignore
      }
    }
  }

  private handleLine(rawLine: string) {
    const line = rawLine.trim();
    if (!line) return;

    if (line === "readyok") {
      if (this.readyWaiters.length > 0) {
        const waiter = this.readyWaiters.shift()!;
        clearTimeout(waiter.timer);
        waiter.resolve();
      }
      return;
    }

    const job = this.current;
    if (job) {
      if (line.startsWith("info")) {
        const parsed = parseInfoLine(line);
        if (parsed && parsed.multipv >= 1 && parsed.multipv <= job.multipv && !job.aborted && !job.done) {
          job.lines[parsed.multipv - 1] = {
            cp: parsed.cp,
            mate: parsed.mate,
            depth: parsed.depth,
            pv: parsed.pv,
          };
        }
        return;
      }
      if (line.startsWith("bestmove")) {
        const best = line.split(/\s+/)[1] ?? null;
        this.current = null;
        this.finishJobAbortListener(job);
        if (job.timer) clearTimeout(job.timer);
        if (!job.done) {
          job.done = true;
          if (job.aborted) {
            job.resolve({ lines: [], bestMove: null, cancelled: true });
          } else {
            job.resolve({
              lines: job.lines.filter((l): l is Line => Boolean(l)),
              bestMove: best && best !== "(none)" ? best : null,
              cancelled: false,
            });
          }
        }
        return;
      }
      return;
    }

    // Drain aborted search's trailing lines until bestmove arrives so UCI never desyncs.
    if (line.startsWith("bestmove") && this.abortedSearchPending) {
      this.abortedSearchPending = false;
      if (this.abortedDrainWaiter) {
        clearTimeout(this.abortedDrainWaiter.timer);
        const waiter = this.abortedDrainWaiter;
        this.abortedDrainWaiter = null;
        waiter.resolve();
      }
    }
  }

  private waitReady(timeoutMs = READY_TIMEOUT_MS): Promise<void> {
    const w = this.worker;
    if (!w) return Promise.reject(new Error("Stockfish worker is not running."));
    return new Promise<void>((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const idx = this.readyWaiters.indexOf(waiter);
          if (idx !== -1) {
            this.readyWaiters.splice(idx, 1);
            const err = new Error("Stockfish did not become ready in time.");
            this.destroyWorker(err);
            reject(err);
          }
        }, timeoutMs),
      };
      this.readyWaiters.push(waiter);
      try {
        w.postMessage("isready");
      } catch (err) {
        clearTimeout(waiter.timer);
        const idx = this.readyWaiters.indexOf(waiter);
        if (idx !== -1) this.readyWaiters.splice(idx, 1);
        const e = err instanceof Error ? err : new Error("Failed to send command to Stockfish.");
        this.destroyWorker(e);
        reject(e);
      }
    });
  }

  boot(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error("Engine has been disposed."));
    if (this.worker && this.booting) return this.booting;

    this.booting = new Promise<void>((resolve, reject) => {
      let worker: EngineWorker;
      try {
        worker = this.workerFactory();
      } catch {
        this.booting = null;
        reject(new Error("Stockfish could not start. Check your connection and that your browser supports WebAssembly."));
        return;
      }
      this.worker = worker;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.bootCancel = null;
          const err = new Error("Stockfish could not start. Check your connection and that your browser supports WebAssembly.");
          this.destroyWorker(err);
          reject(err);
        }
      }, BOOT_TIMEOUT_MS);

      this.bootCancel = (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err ?? new Error("Engine disposed."));
        }
      };

      worker.onmessage = (event) => {
        const text = typeof event.data === "string" ? event.data : "";
        for (const raw of text.split("\n")) {
          const line = raw.trim();
          if (!line) continue;
          if (!settled && line === "uciok") {
            settled = true;
            this.bootCancel = null;
            clearTimeout(timer);
            try {
              worker.postMessage(`setoption name Hash value ${Math.max(1, Math.round(this.hashMb))}`);
              worker.postMessage("setoption name Threads value 1");
              resolve();
            } catch {
              const e = new Error("Failed to configure Stockfish.");
              this.destroyWorker(e);
              reject(e);
            }
            continue;
          }
          this.handleLine(line);
        }
      };

      worker.onerror = () => {
        const err = new Error("Stockfish engine crashed.");
        if (!settled) {
          settled = true;
          this.bootCancel = null;
          clearTimeout(timer);
          this.destroyWorker(err);
          reject(err);
        } else {
          this.destroyWorker(err);
        }
      };

      try {
        worker.postMessage("uci");
      } catch {
        if (!settled) {
          settled = true;
          this.bootCancel = null;
          clearTimeout(timer);
          const e = new Error("Stockfish could not start.");
          this.destroyWorker(e);
          reject(e);
        }
      }
    })
      .then(() => this.waitReady(BOOT_TIMEOUT_MS))
      .catch((err) => {
        this.destroyWorker();
        throw err;
      });

    return this.booting;
  }

  private async drainAbortedSearch() {
    if (!this.abortedSearchPending) return;
    if (!this.worker) {
      this.abortedSearchPending = false;
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (this.abortedDrainWaiter?.timer === timer) {
          this.abortedDrainWaiter = null;
          this.abortedSearchPending = false;
          this.destroyWorker();
          resolve();
        }
      }, ABORT_DRAIN_TIMEOUT_MS);
      this.abortedDrainWaiter = { resolve, timer };
    });
  }

  private async executeSearch(fen: string, opts: SearchOptions, gen: number): Promise<SearchResult> {
    if (this.disposed || gen !== this.generation) return { lines: [], bestMove: null, cancelled: true };
    if (opts.signal?.aborted || opts.skip?.()) return { lines: [], bestMove: null, cancelled: true };

    const check = validateLegalFen(fen);
    if (!check.ok) {
      throw new Error(`Illegal position: ${check.error}`);
    }
    if (check.chess.isGameOver()) {
      return { lines: [], bestMove: null, cancelled: false };
    }

    if (!this.worker || !this.booting) {
      const bootPromise = this.boot();
      bootPromise.catch(() => {});
      try {
        const booted = await this.raceAbort(bootPromise, opts.signal);
        if (booted === null) return { lines: [], bestMove: null, cancelled: true };
      } catch (err) {
        if (opts.signal?.aborted || this.disposed || gen !== this.generation) {
          return { lines: [], bestMove: null, cancelled: true };
        }
        throw err;
      }
    } else {
      try {
        const booted = await this.raceAbort(this.booting, opts.signal);
        if (booted === null) return { lines: [], bestMove: null, cancelled: true };
      } catch (err) {
        if (opts.signal?.aborted || this.disposed || gen !== this.generation) {
          return { lines: [], bestMove: null, cancelled: true };
        }
        throw err;
      }
    }

    if (this.disposed || gen !== this.generation || opts.signal?.aborted || opts.skip?.()) {
      return { lines: [], bestMove: null, cancelled: true };
    }

    await this.drainAbortedSearch();
    if (this.disposed || gen !== this.generation || opts.signal?.aborted || opts.skip?.()) {
      return { lines: [], bestMove: null, cancelled: true };
    }

    const w = this.worker;
    if (!w) throw new Error("Stockfish worker is not available.");

    const multipv = Math.max(1, Math.min(5, Math.round(opts.multipv ?? 1)));
    const whiteToMove = check.chess.turn() === "w";
    const shouldNewGame = Boolean(opts.newGame || this.wantNewGame);
    if (shouldNewGame) this.wantNewGame = false;

    try {
      w.postMessage(`setoption name MultiPV value ${multipv}`);
      if (opts.elo !== undefined && Number.isFinite(opts.elo)) {
        const clampedElo = Math.max(1320, Math.min(3190, Math.round(opts.elo)));
        w.postMessage(`setoption name UCI_Elo value ${clampedElo}`);
        w.postMessage("setoption name UCI_LimitStrength value true");
      } else {
        w.postMessage("setoption name UCI_LimitStrength value false");
        if (opts.skill !== undefined && Number.isFinite(opts.skill)) {
          const clampedSkill = Math.max(0, Math.min(20, Math.round(opts.skill)));
          w.postMessage(`setoption name Skill Level value ${clampedSkill}`);
        }
      }
      if (shouldNewGame) {
        w.postMessage("ucinewgame");
      }
      const ready = await this.raceAbort(this.waitReady(READY_TIMEOUT_MS), opts.signal);
      if (ready === null) {
        try {
          w.postMessage("stop");
        } catch {
          // ignore
        }
        return { lines: [], bestMove: null, cancelled: true };
      }
    } catch (err) {
      this.destroyWorker();
      throw err;
    }

    if (this.disposed || gen !== this.generation || opts.signal?.aborted || opts.skip?.()) {
      return { lines: [], bestMove: null, cancelled: true };
    }

    const goParts: string[] = [];
    if (typeof opts.depth === "number" && Number.isFinite(opts.depth)) {
      goParts.push(`depth ${Math.max(1, Math.min(MAX_DEPTH, Math.round(opts.depth)))}`);
    }
    if (typeof opts.movetime === "number" && Number.isFinite(opts.movetime)) {
      const mt = Math.max(MIN_MOVETIME_MS, Math.min(MAX_MOVETIME_MS, Math.round(opts.movetime)));
      goParts.push(`movetime ${mt}`);
    } else if (goParts.length === 0) {
      goParts.push("movetime 800");
    }

    const expectedDuration = typeof opts.movetime === "number" ? Math.min(MAX_MOVETIME_MS, Math.max(MIN_MOVETIME_MS, opts.movetime)) : 2000;
    const watchdogMs = expectedDuration + 15000;

    return new Promise<SearchResult>((resolve, reject) => {
      const job: ActiveJob = {
        whiteToMove,
        multipv,
        lines: [],
        aborted: false,
        done: false,
        signal: opts.signal,
        resolve,
        reject,
      };

      const triggerAbort = () => {
        if (job.done) return;
        job.aborted = true;
        this.current = null;
        this.finishJobAbortListener(job);
        if (job.timer) clearTimeout(job.timer);
        this.abortedSearchPending = true;
        try {
          this.worker?.postMessage("stop");
        } catch {
          // ignore
        }
        job.done = true;
        job.resolve({ lines: [], bestMove: null, cancelled: true });
      };

      if (opts.signal) {
        if (opts.signal.aborted) {
          job.done = true;
          resolve({ lines: [], bestMove: null, cancelled: true });
          return;
        }
        job.abortedListener = triggerAbort;
        opts.signal.addEventListener("abort", triggerAbort, { once: true });
      }

      job.timer = setTimeout(() => {
        if (job.done) return;
        const err = new Error("The engine stopped responding. Please try again.");
        this.destroyWorker(err);
      }, watchdogMs);

      this.current = job;
      try {
        w.postMessage(`position fen ${fen}`);
        w.postMessage(`go ${goParts.join(" ")}`);
      } catch {
        this.current = null;
        this.finishJobAbortListener(job);
        if (job.timer) clearTimeout(job.timer);
        job.done = true;
        const e = new Error("Failed to communicate with Stockfish.");
        this.destroyWorker(e);
        reject(e);
      }
    });
  }

  private raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | null> {
    if (!signal) return promise;
    if (signal.aborted) {
      promise.catch(() => {});
      return Promise.resolve(null);
    }
    return new Promise<T | null>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        settled = true;
        resolve(null);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      promise.then(
        (val) => {
          signal.removeEventListener("abort", onAbort);
          if (!settled) {
            settled = true;
            resolve(val);
          }
        },
        (err) => {
          signal.removeEventListener("abort", onAbort);
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      );
    });
  }

  search(fen: string, opts: SearchOptions = {}): Promise<SearchResult> {
    const gen = this.generation;
    const cancelled = () => this.disposed || gen !== this.generation || !!opts.skip?.() || !!opts.signal?.aborted;
    const task = this.queue.then(() =>
      cancelled() ? { lines: [], bestMove: null, cancelled: true } : this.executeSearch(fen, opts, gen)
    );
    this.queue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  /** Free the worker's memory. Anything still waiting resolves as cancelled. */
  dispose() {
    this.generation++;
    this.disposed = true;
    this.destroyWorker();
  }
}

const engines: Record<string, Engine> = {};

/** Separate workers so a bot thinking never blocks analysis or hints. */
export function getEngine(name = "analysis", workerFactory?: WorkerFactory): Engine {
  if (!engines[name]) {
    engines[name] = new Engine(workerFactory ?? createBrowserWorker);
  }
  return engines[name];
}

/** Decide how many engines a review may run, from the hardware and the user's choice. */
export function chooseWorkers(cores: number, memoryGb: number | undefined, choice: string): number {
  const safeCores = Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : 2;
  const fromCores = Math.max(1, Math.min(4, safeCores - 1));
  if (choice !== "auto") {
    const n = Number(choice);
    if (!Number.isFinite(n)) return 1;
    return Math.max(1, Math.min(Math.round(n), safeCores, 4));
  }
  // Each engine needs its own memory; keep low-end Chromebooks and phones light.
  if (memoryGb !== undefined && memoryGb <= 2) return 1;
  if (memoryGb !== undefined && memoryGb <= 4) return Math.min(2, fromCores);
  return fromCores;
}

export function reviewWorkers(): number {
  if (typeof navigator === "undefined") return 1;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return chooseWorkers(nav.hardwareConcurrency || 2, nav.deviceMemory, readPrefs().threads);
}

export function disposeEngine(name: string) {
  const engine = engines[name];
  if (engine) {
    engine.dispose();
    delete engines[name];
  }
}

export function disposeAllEngines() {
  for (const name of Object.keys(engines)) {
    disposeEngine(name);
  }
}

/** Evaluate a position, handling finished games without asking the engine. */
export async function analyzePosition(fen: string, opts: SearchOptions = {}): Promise<Analysis> {
  if (opts.signal?.aborted || opts.skip?.()) {
    return { eval: { cp: 0, mate: null }, bestMove: null, lines: [], depth: 0, cancelled: true };
  }

  const check = validateLegalFen(fen);
  if (!check.ok) {
    throw new Error(`Illegal position: ${check.error}`);
  }

  const finished = finishedPositionAnalysis(fen);
  if (finished) return finished;

  const res = await getEngine(opts.engine).search(fen, { depth: 14, movetime: 800, ...opts });
  if (res.cancelled || opts.signal?.aborted || opts.skip?.()) {
    return { eval: { cp: 0, mate: null }, bestMove: null, lines: [], depth: 0, cancelled: true };
  }

  const white = check.chess.turn() === "w";
  const lines: EngineLine[] = res.lines.map((l) => ({ eval: toEval(l, white), pv: l.pv }));

  // Strictly validate engine's bestMove against current position
  let legalBest: string | null = null;
  if (res.bestMove) {
    const parsed = parseUciMove(res.bestMove);
    if (parsed) {
      const needsPromo = isPromotionMove(check.chess, parsed.from, parsed.to);
      if ((!needsPromo && !parsed.promotion) || (needsPromo && parsed.promotion)) {
        try {
          const clone = validateLegalFen(fen);
          if (clone.ok) {
            clone.chess.move({
              from: parsed.from,
              to: parsed.to,
              ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
            });
            legalBest = `${parsed.from}${parsed.to}${parsed.promotion ?? ""}`;
          }
        } catch {
          legalBest = null;
        }
      }
    }
  }

  return {
    eval: lines[0]?.eval ?? { cp: 0, mate: null },
    bestMove: legalBest,
    lines,
    depth: res.lines[0]?.depth ?? 0,
    cancelled: false,
  };
}
