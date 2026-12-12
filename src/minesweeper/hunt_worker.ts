import {
  BoardCriteriaConfig,
  OpeningRestrictions,
  Position,
} from './game_engine.js';
import {error, info, trace} from '../util/logging.js';

export interface HuntRequest {
  width: number;
  height: number;
  mines: number;
  firstClick: Position;
  initialClick: OpeningRestrictions;
  boardCriteria: BoardCriteriaConfig;
}

export interface HuntProgressInfo {
  attempts: number;
  bestScore?: number;
  hasBestBoard?: boolean;
}

export interface HuntResult {
  mineMap: Uint8Array;
  difficultyScore: number;
}

export interface HuntWorkerRequest extends HuntRequest {
  requestId: number;
}

export interface HuntWorkerResponse {
  type: 'PROGRESS' | 'RESULT';
  requestId: number;
  attempts?: number;
  bestScore?: number;
  mineMap?: Uint8Array;
  difficultyScore?: number;
  error?: string;
}

/** Manages a persistent Web Worker for off-thread BoardHunter searches. */
export class HuntWorker {
  private worker: Worker;
  private nextRequestId = 1;
  private pending?: {
    requestId: number;
    resolve: (result: HuntResult) => void;
    reject: (err: unknown) => void;
    onProgress?: (progress: HuntProgressInfo) => void;
    bestBoard?: HuntResult;
  };

  constructor() {
    this.worker = this.createWorker();
  }

  private createWorker(): Worker {
    info('[HuntWorker] Starting Hunt worker');
    const worker = new Worker('../lib/ui/hunt_worker_entry.js', {
      type: 'module',
      name: 'HuntWorker',
    });
    worker.onerror = (e: ErrorEvent) => {
      error('[HuntWorker.worker.onerror] %o', e);
      if (this.pending) {
        const {reject} = this.pending;
        this.pending = undefined;
        reject(new Error(e.message || 'HuntWorker error'));
      }
    };
    worker.onmessage = (e: MessageEvent<HuntWorkerResponse>) => {
      const msg = e.data;
      trace('[HuntWorker.worker.onmessage] %o', msg);
      if (!this.pending || msg.requestId !== this.pending.requestId) {
        return;
      }
      if (msg.type === 'PROGRESS') {
        if (msg.mineMap && msg.bestScore !== undefined) {
          this.pending.bestBoard = {
            mineMap: msg.mineMap,
            difficultyScore: msg.bestScore,
          };
        }
        this.pending.onProgress?.({
          attempts: msg.attempts ?? 0,
          bestScore: msg.bestScore,
          hasBestBoard: this.pending.bestBoard !== undefined,
        });
        return;
      }
      const {resolve, reject} = this.pending;
      this.pending = undefined;
      if (msg.error) {
        reject(new Error(msg.error));
      } else if (msg.mineMap && msg.difficultyScore !== undefined) {
        resolve({
          mineMap: msg.mineMap,
          difficultyScore: msg.difficultyScore,
        });
      } else {
        reject(new Error('Invalid HuntWorker response'));
      }
    };
    return worker;
  }

  hunt(
    request: HuntRequest,
    onProgress?: (progress: HuntProgressInfo) => void,
  ): Promise<HuntResult> {
    this.cancelPending();
    const requestId = this.nextRequestId++;
    return new Promise<HuntResult>((resolve, reject) => {
      this.pending = {requestId, resolve, reject, onProgress};
      const payload: HuntWorkerRequest = {...request, requestId};
      this.worker.postMessage(payload);
    });
  }

  useBestSoFar(): boolean {
    if (!this.pending?.bestBoard) {
      return false;
    }
    const {resolve, bestBoard} = this.pending;
    this.pending = undefined;
    this.worker.terminate();
    this.worker = this.createWorker();
    resolve(bestBoard);
    return true;
  }

  cancelPending(): void {
    if (this.pending) {
      const {reject} = this.pending;
      this.pending = undefined;
      this.worker.terminate();
      this.worker = this.createWorker();
      reject(new Error('Hunt cancelled'));
    }
  }

  terminate(): void {
    this.pending = undefined;
    this.worker.terminate();
  }
}
