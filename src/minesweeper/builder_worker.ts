import {
  AutoPlayConfig,
  CellProbabilityInfo,
  HintStatus,
  PlayerHintInfo,
  Position,
} from './game_engine.js';
import {KnownBoardState, KnownCell, ViewCell} from './minesweeper_storage.js';
import {error} from '../util/logging.js';

export type BuilderProbEntry =
  {probability: number; isEstimated: boolean} | undefined;

export interface AnalyzeBoardRequest {
  type: 'ANALYZE_BOARD';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  cellData: KnownCell[];
  startPos?: Position;
  computeProbs: boolean;
}

export interface AnalyzeViewRequest {
  type: 'ANALYZE_VIEW';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  viewCells: ViewCell[];
  mineCount: number;
  computeProbs: boolean;
}

export interface PlayHintStatusRequest {
  type: 'PLAY_HINT_STATUS';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  mineCount: number;
  cells: ViewCell[];
}

export interface PlayPlayerHintRequest {
  type: 'PLAY_PLAYER_HINT';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  mineCount: number;
  cells: ViewCell[];
  autoPlayConfig?: AutoPlayConfig;
  allowPhase2?: boolean;
}

export interface PlayProbabilitiesRequest {
  type: 'PLAY_PROBABILITIES';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  mineCount: number;
  cells: ViewCell[];
}

export interface PlayRemainingDifficultyRequest {
  type: 'PLAY_REMAINING_DIFFICULTY';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  cells: KnownCell[];
}

export interface SampleViewBoardRequest {
  type: 'SAMPLE_VIEW_BOARD';
  jobId: number;
  phase: 1 | 2;
  width: number;
  height: number;
  mineCount: number;
  viewCells: ViewCell[];
  noGuess: boolean;
  candidateState?: KnownBoardState;
  candidateRejectedAsGuess?: boolean;
}

export type BuilderWorkerRequest =
  | AnalyzeBoardRequest
  | AnalyzeViewRequest
  | SampleViewBoardRequest
  | PlayHintStatusRequest
  | PlayPlayerHintRequest
  | PlayProbabilitiesRequest
  | PlayRemainingDifficultyRequest;

export interface AnalyzeBoardResponse {
  type: 'ANALYZE_BOARD';
  jobId: number;
  phase: 1 | 2;
  ok: boolean;
  bbbv?: number;
  hasStart?: boolean;
  startValid?: boolean;
  score?: number;
  peak?: number;
  guesses?: number;
  probs?: BuilderProbEntry[];
  needsPhase2: boolean;
}

export interface ViewConflictInfo {
  cells: number[];
  witnesses: number[];
  suspectMines: number[];
  isMinimal: boolean;
  hasAdditionalConflicts: boolean;
}

export type ViewDiagnosisStatus =
  'valid' | 'contradiction' | 'global_mine_count' | 'budget_exhausted';

export type ViewBudgetPhase =
  'none' | 'component_check' | 'mus_shrinking' | 'global_mine_count';

export interface AnalyzeViewResponse {
  type: 'ANALYZE_VIEW';
  jobId: number;
  phase: 1 | 2;
  ok: boolean;
  minFound: number;
  maxFound: number;
  hardMin?: number;
  hardMax?: number;
  boundsExact: boolean;
  invalidIndices: number[];
  diagnosisStatus?: ViewDiagnosisStatus;
  budgetPhase?: ViewBudgetPhase;
  conflicts?: ViewConflictInfo[];
  clampedMineCount: number;
  status: 'valid' | 'invalid' | 'unknown';
  safeCount: number;
  mineCount: number;
  probs?: BuilderProbEntry[];
  needsPhase2: boolean;
}

export interface PlayHintStatusResponse {
  type: 'PLAY_HINT_STATUS';
  jobId: number;
  phase: 1 | 2;
  status?: HintStatus;
  needsPhase2: boolean;
}

export interface PlayPlayerHintResponse {
  type: 'PLAY_PLAYER_HINT';
  jobId: number;
  phase: 1 | 2;
  hint?: PlayerHintInfo;
  needsPhase2: boolean;
}

export interface PlayProbabilitiesResponse {
  type: 'PLAY_PROBABILITIES';
  jobId: number;
  phase: 1 | 2;
  probs: (CellProbabilityInfo | undefined)[];
  needsPhase2: boolean;
}

export interface PlayRemainingDifficultyResponse {
  type: 'PLAY_REMAINING_DIFFICULTY';
  jobId: number;
  phase: 1 | 2;
  remainingDifficulty?: number;
  needsPhase2: boolean;
}

export type PlayWorkerRequest =
  | PlayHintStatusRequest
  | PlayPlayerHintRequest
  | PlayProbabilitiesRequest
  | PlayRemainingDifficultyRequest;

export type PlayWorkerResponse =
  | PlayHintStatusResponse
  | PlayPlayerHintResponse
  | PlayProbabilitiesResponse
  | PlayRemainingDifficultyResponse;

export type SampleViewFailureReason =
  'infeasible' | 'no_guess_impossible' | 'timeout';

export interface SampleViewBoardResponse {
  type: 'SAMPLE_VIEW_BOARD';
  jobId: number;
  phase: 1 | 2;
  ok: boolean;
  state?: KnownBoardState;
  reused?: boolean;
  reusedFallbackFromGuess?: boolean;
  reason?: SampleViewFailureReason;
  needsPhase2: boolean;
}

export type BuilderWorkerResponse =
  | AnalyzeBoardResponse
  | AnalyzeViewResponse
  | SampleViewBoardResponse
  | PlayWorkerResponse;

const CANCEL_RESTART_THRESHOLD_MS = 200;

/**
 * Lazy-spawned single Web Worker manager for Board Builder and Play-mode solver
 * tasks.
 *
 * - Builder requests share a single `latestBuilderJobId` and drop stale
 *   responses.
 * - Play requests track `latestPlayJobIdByType` so distinct request types
 *   (`PLAY_HINT_STATUS`, `PLAY_PLAYER_HINT`, `PLAY_PROBABILITIES`) for the same
 *   board version can finish without clobbering each other, while
 *   `cancelPlay()` invalidates all in-flight Play jobs on board changes.
 * - If a superseding or prioritized job arrives while the head-of-queue job has
 *   been running for `>= 200ms`, terminates and restarts the worker immediately
 *   so long background Phase 2 solves never stall newer work.
 */
export class BuilderWorker {
  private worker?: Worker;
  private latestJobId = 0;
  private latestBuilderJobId = 0;
  private latestSampleJobId = 0;
  private minPlayJobId = 0;
  private latestPlayJobIdByType: Partial<
    Record<PlayWorkerRequest['type'], number>
  > = {};
  private inFlightQueue: Array<{
    jobId: number;
    type: BuilderWorkerRequest['type'];
    startedAt: number;
  }> = [];
  private onMessage?: (msg: AnalyzeBoardResponse | AnalyzeViewResponse) => void;
  private onSampleMessage?: (msg: SampleViewBoardResponse) => void;
  private onPlayMessage?: (msg: PlayWorkerResponse) => void;

  setListener(
    cb: (msg: AnalyzeBoardResponse | AnalyzeViewResponse) => void,
  ): void {
    this.onMessage = cb;
  }

  setSampleListener(cb: (msg: SampleViewBoardResponse) => void): void {
    this.onSampleMessage = cb;
  }

  setPlayListener(cb: (msg: PlayWorkerResponse) => void): void {
    this.onPlayMessage = cb;
  }

  nextJobId(): number {
    return ++this.latestJobId;
  }

  private isPlayType(
    type: BuilderWorkerRequest['type'],
  ): type is PlayWorkerRequest['type'] {
    return (
      type === 'PLAY_HINT_STATUS' ||
      type === 'PLAY_PLAYER_HINT' ||
      type === 'PLAY_PROBABILITIES' ||
      type === 'PLAY_REMAINING_DIFFICULTY'
    );
  }

  private restartWorker(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = undefined;
    }
    this.inFlightQueue = [];
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker('../lib/ui/builder_worker_entry.js', {
      type: 'module',
      name: 'BuilderWorker',
    });
    worker.onmessage = (e: MessageEvent<BuilderWorkerResponse>) => {
      const msg = e.data;
      const idx = this.inFlightQueue.findIndex(j => j.jobId === msg.jobId);
      if (idx !== -1) {
        this.inFlightQueue.splice(idx, 1);
      }
      if (
        msg.type === 'PLAY_HINT_STATUS' ||
        msg.type === 'PLAY_PLAYER_HINT' ||
        msg.type === 'PLAY_PROBABILITIES' ||
        msg.type === 'PLAY_REMAINING_DIFFICULTY'
      ) {
        if (
          msg.jobId < this.minPlayJobId ||
          msg.jobId !== this.latestPlayJobIdByType[msg.type]
        ) {
          return;
        }
        this.onPlayMessage?.(msg);
      } else if (msg.type === 'SAMPLE_VIEW_BOARD') {
        if (msg.jobId !== this.latestSampleJobId) {
          return;
        }
        this.onSampleMessage?.(msg);
      } else {
        if (msg.jobId !== this.latestBuilderJobId) {
          return;
        }
        this.onMessage?.(msg);
      }
    };
    worker.onerror = (e: ErrorEvent) => {
      error('[BuilderWorker.onerror] %o', e);
      this.inFlightQueue = [];
    };
    this.worker = worker;
    return worker;
  }

  submit(req: BuilderWorkerRequest): void {
    const now = Date.now();
    const head = this.inFlightQueue[0];
    if (
      this.worker &&
      head &&
      head.jobId !== req.jobId &&
      now - head.startedAt >= CANCEL_RESTART_THRESHOLD_MS
    ) {
      this.restartWorker();
    }
    this.latestJobId = Math.max(this.latestJobId, req.jobId);
    if (this.isPlayType(req.type)) {
      this.latestPlayJobIdByType[req.type] = req.jobId;
    } else if (req.type === 'SAMPLE_VIEW_BOARD') {
      this.latestSampleJobId = Math.max(this.latestSampleJobId, req.jobId);
    } else {
      this.latestBuilderJobId = Math.max(this.latestBuilderJobId, req.jobId);
    }
    const worker = this.ensureWorker();
    this.inFlightQueue.push({jobId: req.jobId, type: req.type, startedAt: now});
    worker.postMessage(req);
  }

  submitSample(req: SampleViewBoardRequest): void {
    const now = Date.now();
    const head = this.inFlightQueue[0];
    if (
      this.worker &&
      head &&
      head.jobId !== req.jobId &&
      now - head.startedAt >= CANCEL_RESTART_THRESHOLD_MS
    ) {
      this.restartWorker();
    }
    this.latestJobId = Math.max(this.latestJobId, req.jobId);
    this.latestSampleJobId = Math.max(this.latestSampleJobId, req.jobId);
    const worker = this.ensureWorker();
    this.inFlightQueue.push({jobId: req.jobId, type: req.type, startedAt: now});
    worker.postMessage(req);
  }

  cancelSample(): void {
    this.latestSampleJobId = ++this.latestJobId;
    const head = this.inFlightQueue[0];
    if (
      this.worker &&
      head &&
      head.type === 'SAMPLE_VIEW_BOARD' &&
      Date.now() - head.startedAt >= CANCEL_RESTART_THRESHOLD_MS
    ) {
      this.restartWorker();
    }
  }

  submitPlay(req: PlayWorkerRequest, opts?: {prioritize?: boolean}): void {
    const now = Date.now();
    const head = this.inFlightQueue[0];
    if (
      this.worker &&
      head &&
      head.jobId !== req.jobId &&
      now - head.startedAt >= CANCEL_RESTART_THRESHOLD_MS &&
      (head.type === req.type ||
        (opts?.prioritize &&
          (head.type === 'PLAY_HINT_STATUS' ||
            head.type === 'PLAY_REMAINING_DIFFICULTY')))
    ) {
      this.restartWorker();
    }
    this.latestJobId = Math.max(this.latestJobId, req.jobId);
    this.latestPlayJobIdByType[req.type] = req.jobId;
    const worker = this.ensureWorker();
    this.inFlightQueue.push({jobId: req.jobId, type: req.type, startedAt: now});
    worker.postMessage(req);
  }

  cancelPlay(): void {
    this.minPlayJobId = this.latestJobId + 1;
    this.latestPlayJobIdByType = {};
    const head = this.inFlightQueue[0];
    if (
      this.worker &&
      head &&
      this.isPlayType(head.type) &&
      Date.now() - head.startedAt >= CANCEL_RESTART_THRESHOLD_MS
    ) {
      this.restartWorker();
    }
  }

  terminate(): void {
    this.latestJobId++;
    this.latestBuilderJobId = this.latestJobId;
    this.latestSampleJobId = this.latestJobId;
    this.minPlayJobId = this.latestJobId + 1;
    this.latestPlayJobIdByType = {};
    this.restartWorker();
  }
}
