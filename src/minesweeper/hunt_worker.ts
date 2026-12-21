import {
  BoardCriteriaConfig,
  OpeningRestrictions,
  Position,
} from './game_engine.js';
import {error, info, trace} from '../util/logging.js';

/** Parameters sent to start a parallel board-hunting search. */
export interface HuntRequest {
  width: number;
  height: number;
  mines: number;
  firstClick: Position;
  initialClick: OpeningRestrictions;
  boardCriteria: BoardCriteriaConfig;
}

/** Throttled progress snapshot emitted across all active hunt workers. */
export interface HuntProgressInfo {
  attempts: number;
  bestScore?: number;
  criteriaDistance?: number;
  hasBestBoard?: boolean;
}

/** Winning (or best-so-far) board returned from a hunt. */
export interface HuntResult {
  mineMap: Uint8Array;
  difficultyScore: number;
  attempts?: number;
}

/** Worker message payload tagging a `HuntRequest` with its correlation id. */
export interface HuntWorkerRequest extends HuntRequest {
  requestId: number;
}

/** Message sent from an individual hunt worker back to `HuntWorker`. */
export interface HuntWorkerResponse {
  type: 'PROGRESS' | 'RESULT';
  requestId: number;
  attempts?: number;
  bestScore?: number;
  criteriaDistance?: number;
  mineMap?: Uint8Array;
  difficultyScore?: number;
  error?: string;
}

function defaultWorkerCount(): number {
  const cores = globalThis.navigator?.hardwareConcurrency ?? 2;
  return Math.max(1, cores - 1);
}

/** Manages a pool of persistent Web Workers for parallel BoardHunter searches. */
export class HuntWorker {
  workerCount: number;
  private workers: Worker[];
  private nextRequestId = 1;
  private pending?: {
    requestId: number;
    resolve: (result: HuntResult) => void;
    reject: (err: unknown) => void;
    onProgress?: (progress: HuntProgressInfo) => void;
    attemptsByWorker: number[];
    bestBoard?: HuntResult;
    bestBoardCriteriaDistance?: number;
    lastProgressEmitAt: number;
    errors: number;
  };

  constructor(workerCount = defaultWorkerCount()) {
    this.workerCount = Math.max(1, workerCount);
    info('[HuntWorker] Starting %d Hunt worker(s)', this.workerCount);
    this.workers = Array.from({length: this.workerCount}, (_, i) =>
      this.createWorker(i),
    );
  }

  private createWorker(index: number): Worker {
    const worker = new Worker('../lib/ui/hunt_worker_entry.js', {
      type: 'module',
      name: `HuntWorker-${index}`,
    });
    worker.onerror = (e: ErrorEvent) => {
      error('[HuntWorker-%d.worker.onerror] %o', index, e);
      if (!this.pending) return;
      this.pending.errors++;
      if (this.pending.errors >= this.workerCount) {
        const {reject} = this.pending;
        this.pending = undefined;
        reject(new Error(e.message || 'HuntWorker error'));
      }
    };
    worker.onmessage = (e: MessageEvent<HuntWorkerResponse>) => {
      const msg = e.data;
      trace('[HuntWorker-%d.worker.onmessage] %o', index, msg);
      if (!this.pending || msg.requestId !== this.pending.requestId) {
        return;
      }
      if (msg.type === 'PROGRESS') {
        this.pending.attemptsByWorker[index] = msg.attempts ?? 0;
        const totalAttempts = this.pending.attemptsByWorker.reduce(
          (sum, n) => sum + n,
          0,
        );
        const hadBestBoard = this.pending.bestBoard !== undefined;
        if (msg.mineMap && msg.bestScore !== undefined) {
          const incomingDist = msg.criteriaDistance ?? Infinity;
          const currentDist =
            this.pending.bestBoardCriteriaDistance ?? Infinity;
          const isBetter =
            this.pending.bestBoard === undefined ||
            incomingDist < currentDist ||
            (incomingDist === currentDist &&
              msg.bestScore > this.pending.bestBoard.difficultyScore);
          if (isBetter) {
            this.pending.bestBoard = {
              mineMap: msg.mineMap,
              difficultyScore: msg.bestScore,
            };
            this.pending.bestBoardCriteriaDistance = incomingDist;
          }
        }
        const hasBestBoard = this.pending.bestBoard !== undefined;
        const now = performance.now();
        if (
          (!hadBestBoard && hasBestBoard) ||
          now - this.pending.lastProgressEmitAt >= 100
        ) {
          this.pending.lastProgressEmitAt = now;
          this.pending.onProgress?.({
            attempts: totalAttempts,
            bestScore: this.pending.bestBoard?.difficultyScore ?? msg.bestScore,
            criteriaDistance:
              this.pending.bestBoardCriteriaDistance ?? msg.criteriaDistance,
            hasBestBoard,
          });
        }
        return;
      }

      if (msg.error) {
        this.pending.errors++;
        if (this.pending.errors >= this.workerCount) {
          const {reject} = this.pending;
          this.pending = undefined;
          reject(new Error(msg.error));
        }
        return;
      }

      if (msg.mineMap && msg.difficultyScore !== undefined) {
        if (msg.attempts !== undefined) {
          this.pending.attemptsByWorker[index] = msg.attempts;
        }
        const totalAttempts = this.pending.attemptsByWorker.reduce(
          (sum, n) => sum + n,
          0,
        );
        const {resolve} = this.pending;
        this.pending = undefined;
        this.resetOtherWorkers(index);
        resolve({
          mineMap: msg.mineMap,
          difficultyScore: msg.difficultyScore,
          attempts: totalAttempts,
        });
      }
    };
    return worker;
  }

  private resetOtherWorkers(winnerIndex?: number): void {
    for (let i = 0; i < this.workers.length; i++) {
      if (i !== winnerIndex) {
        this.workers[i].terminate();
        this.workers[i] = this.createWorker(i);
      }
    }
  }

  /**
   * Starts a parallel hunt across all workers, cancelling any in-flight search.
   * Rejects with `Error('Hunt cancelled')` if superseded or cancelled.
   */
  hunt(
    request: HuntRequest,
    onProgress?: (progress: HuntProgressInfo) => void,
  ): Promise<HuntResult> {
    this.cancelPending();
    const requestId = this.nextRequestId++;
    return new Promise<HuntResult>((resolve, reject) => {
      this.pending = {
        requestId,
        resolve,
        reject,
        onProgress,
        attemptsByWorker: new Array<number>(this.workerCount).fill(0),
        lastProgressEmitAt: 0,
        errors: 0,
      };
      const payload: HuntWorkerRequest = {...request, requestId};
      for (const worker of this.workers) {
        worker.postMessage(payload);
      }
    });
  }

  /**
   * Resolves the active hunt immediately with the best candidate seen so far,
   * if any.
   */
  useBestSoFar(): boolean {
    if (!this.pending?.bestBoard) {
      return false;
    }
    const {resolve, bestBoard, attemptsByWorker} = this.pending;
    const totalAttempts = attemptsByWorker.reduce((sum, n) => sum + n, 0);
    this.pending = undefined;
    this.resetOtherWorkers();
    resolve({...bestBoard, attempts: totalAttempts});
    return true;
  }

  /**
   * Cancels any active hunt by rejecting its promise and recycling all worker
   * threads.
   */
  cancelPending(): void {
    if (this.pending) {
      const {reject} = this.pending;
      this.pending = undefined;
      this.resetOtherWorkers();
      reject(new Error('Hunt cancelled'));
    }
  }

  setWorkerCount(workerCount?: number): void {
    const nextCount = Math.max(1, workerCount ?? defaultWorkerCount());
    if (nextCount === this.workerCount) {
      return;
    }
    this.cancelPending();
    for (const worker of this.workers) {
      worker.terminate();
    }
    this.workerCount = nextCount;
    info('[HuntWorker] Resizing pool to %d Hunt worker(s)', this.workerCount);
    this.workers = Array.from({length: this.workerCount}, (_, i) =>
      this.createWorker(i),
    );
  }

  terminate(): void {
    this.pending = undefined;
    for (const worker of this.workers) {
      worker.terminate();
    }
  }
}
