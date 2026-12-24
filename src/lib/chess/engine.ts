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

const ENGINE_URL = "/engine/stockfish-19-lite-single.js";

class Engine {
  private worker: Worker | null = null;
  private booting: Promise<Worker> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private onLine: ((line: string) => void) | null = null;
  private abandon: (() => void) | null = null;
  private generation = 0;

  private boot(): Promise<Worker> {
    if (this.booting) return this.booting;
    this.booting = new Promise<Worker>((resolve, reject) => {
      const worker = new Worker(ENGINE_URL);
      const fail = () => {
        clearTimeout(timer);
        worker.terminate();
        this.booting = null;
        this.worker = null;
        reject(new Error("Stockfish could not start. Check your connection and that your browser supports WebAssembly."));
      };
      const timer = setTimeout(fail, 30000);
      worker.onerror = fail;
      worker.onmessage = (e: MessageEvent) => {
        const line = String(e.data);
        if (line === "uciok") worker.postMessage("isready");
        else if (line === "readyok" && !this.worker) {
          clearTimeout(timer);
          this.worker = worker;
          resolve(worker);
        } else this.onLine?.(line);
      };
      worker.postMessage("uci");
    });
    return this.booting;
  }

  search(fen: string, opts: SearchOptions = {}): Promise<SearchResult> {
    const generation = this.generation;
    const cancelled = () => generation !== this.generation || !!opts.skip?.() || !!opts.signal?.aborted;
    const task = this.queue.then(() => (cancelled() ? { lines: [], bestMove: null } : this.run(fen, opts)));
    this.queue = task.catch(() => undefined);
    return task;
  }

  stop() {
    this.worker?.postMessage("stop");
  }

  /** Free the worker's memory. Anything still waiting resolves as cancelled. */
  dispose() {
    this.generation++;
    this.abandon?.();
    this.worker?.terminate();
    this.worker = null;
    this.booting = null;
    this.onLine = null;
  }

  private async run(fen: string, o: SearchOptions): Promise<SearchResult> {
    const worker = await this.boot();
    return new Promise((resolve, reject) => {
      const lines: Line[] = [];
      const timeout = setTimeout(
        () => {
          this.onLine = null;
          worker.terminate();
          this.worker = null;
          this.booting = null;
          reject(new Error("The engine stopped responding. Please try again."));
        },
        (o.movetime ?? 10000) + 20000,
      );
      const cancel = () => worker.postMessage("stop");
      o.signal?.addEventListener("abort", cancel, { once: true });
      this.abandon = () => {
        clearTimeout(timeout);
        resolve({ lines: [], bestMove: null });
      };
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
          clearTimeout(timeout);
          this.onLine = null;
          this.abandon = null;
          o.signal?.removeEventListener("abort", cancel);
          const best = line.split(" ")[1];
          resolve({ lines: lines.filter(Boolean), bestMove: best && best !== "(none)" ? best : null });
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

/** Decide how many engines a review may run, from the hardware and the user's choice. */
export function chooseWorkers(cores: number, memoryGb: number | undefined, choice: string): number {
  const fromCores = Math.max(1, Math.min(4, cores - 1));
  if (choice !== "auto") return Math.max(1, Math.min(Number(choice) || 1, cores, 4));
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
  engines[name]?.dispose();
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
