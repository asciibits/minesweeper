import {assert} from '../util/assert.js';
import {decodeBase64, encodeBase64} from '../util/base64.js';
import {
  ArithmeticDecoder,
  ArithmeticEncoder,
  ArithmeticValueCoder,
  BitExtendedCoder,
  NumberCoder,
  OptionalCoder,
  decodeValue,
  encodeValueToBitSet,
} from '../util/compression/arithmetic.js';
import {
  KnownBoardState,
  OpenState,
  VersionedCoder,
} from './minesweeper_storage.js';

export type ReplayActionType = 'OPEN' | 'FLAG' | 'UNFLAG' | 'CHORD';

export interface ReplayAction {
  x: number;
  y: number;
  type: ReplayActionType;
  elapsedMs: number;
}

export interface ReplayData {
  isLoss: boolean;
  actions: ReplayAction[];
}

/**
 * Continuous logarithmic timing quantization (`logInt(20%)`):
 *
 * - `q = 0` maps to `0 ms`.
 * - Each subsequent step advances by `max(20ms, min(2000ms, round(cur * 0.2)))`.
 * - No lookup table and no overflow ceiling; worst-case error is strictly bounded
 *   by `<= 10 ms` below `100 ms`, `<= 9.12%` up to `10 s`, and `<= 1000 ms`
 *   above `10 s`.
 * - Uses two exponential moving averages (`decay = 0.92`), winsorized upward at
 *   `+4` steps so isolated long pauses do not drag the baseline up:
 *
 *   - `fastTimeEma` (init `9`, ~`208 ms`) when the prior move was a `FLAG` that
 *       created a newly chordable cell (`FLAG → CHORD` rhythm).
 *   - `timeEma` (init `14`, ~`518 ms`) for all other moves.
 * - Encoded as a bounded zigzag delta relative to `round(ema)` (eliminating dead
 *   slots for impossible `q < 0`) via `BitExtendedCoder(2, 0.4)`.
 *
 * Frozen as part of V0.
 */
const LOG_TIME_MIN_STEP_MS = 20;
const LOG_TIME_MAX_STEP_MS = 2000;
const LOG_TIME_RATIO = 0.2;
const LOG_TIME_INITIAL_EMA = 14;
const LOG_TIME_INITIAL_FAST_EMA = 9;
const LOG_TIME_EMA_DECAY = 0.92;
const LOG_TIME_WINSORIZE_UP = 4;
const TIME_DELTA_CODER = new BitExtendedCoder(2, 0.4);

/**
 * Bijects non-negative `q` around `center >= 0`: standard zigzag while `|q -
 * center| <= center`, then contiguous positive offsets for `q > 2 * center` so
 * no code slots are wasted on impossible `q < 0`.
 */
export function encodeBoundedZigzag(q: number, center: number): number {
  const d = q - center;
  if (d >= 0) return d <= center ? d * 2 : center + d;
  return -d * 2 - 1;
}

/** Inverse of `encodeBoundedZigzag`. */
export function decodeBoundedZigzag(code: number, center: number): number {
  if (code <= center * 2) {
    const d = code % 2 === 0 ? code / 2 : -(code + 1) / 2;
    return center + d;
  }
  return code;
}

function logTimeStepMs(curMs: number): number {
  return Math.max(
    LOG_TIME_MIN_STEP_MS,
    Math.min(LOG_TIME_MAX_STEP_MS, Math.round(curMs * LOG_TIME_RATIO)),
  );
}

/**
 * Quantizes a non-negative delay `targetMs` to its nearest `logInt(20%)` step
 * `(q, ms)`.
 */
export function encodeLogTimeMs(
  targetMs: number,
  remMs?: number,
): {q: number; ms: number; maxQ: number} {
  const limit = remMs ?? Number.MAX_SAFE_INTEGER;
  let q = 0;
  let cur = 0;
  let bestQ = 0;
  let bestMs = 0;
  let bestErr = Math.abs(targetMs);
  for (;;) {
    const next = cur + logTimeStepMs(cur);
    if (next > limit) {
      break;
    }
    cur = next;
    q++;
    const err = Math.abs(cur - targetMs);
    if (err < bestErr) {
      bestErr = err;
      bestQ = q;
      bestMs = cur;
    } else if (cur > targetMs) {
      break;
    }
  }
  return {q: bestQ, ms: bestMs, maxQ: q};
}

/** Decodes a quantized step index `q` back to milliseconds. */
export function decodeLogTimeMs(q: number): number {
  let cur = 0;
  for (let i = 0; i < q; i++) {
    cur += logTimeStepMs(cur);
  }
  return cur;
}

/**
 * Reconciles independently quantized deltas so their sum equals `totalMs`
 * without pushing rounding error from a large pause onto adjacent fast clicks.
 *
 * Distributes `totalMs - sum(rawDts)` proportionally to each move's
 * quantization variance (`halfStep^2`, the least-squares allocation for
 * independent rounding errors), clamped to each move's own quantization cell
 * `[lo_i, hi_i]`. Falls back to proportional scaling over positive deltas only
 * if `totalMs` lies outside the combined cell bounds.
 */
export function reconcileReplayDeltas(
  rawDts: readonly number[],
  rawQs: readonly number[],
  totalMs: number,
): number[] {
  const n = rawDts.length;
  if (n === 0) return [];
  const target = Math.max(0, Math.round(totalMs));
  const out = rawDts.slice();
  if (target === 0) {
    return out.map(() => 0);
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += out[i];
  let diff = target - sum;
  if (diff === 0) return out;

  const lo = new Float64Array(n);
  const hi = new Float64Array(n);
  const weight = new Float64Array(n);
  const locked = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const q = rawQs[i];
    if (q === 0) {
      lo[i] = 0;
      hi[i] = 0;
      weight[i] = 0;
      locked[i] = 1;
      continue;
    }
    const prevMs = decodeLogTimeMs(q - 1);
    const curMs = rawDts[i];
    const nextMs = decodeLogTimeMs(q + 1);
    lo[i] = (prevMs + curMs) / 2;
    hi[i] = (curMs + nextMs) / 2;
    const halfStep = (hi[i] - lo[i]) / 2;
    weight[i] = halfStep * halfStep;
  }

  for (let iter = 0; iter < n; iter++) {
    let activeWeight = 0;
    for (let i = 0; i < n; i++) {
      if (!locked[i] && weight[i] > 0) activeWeight += weight[i];
    }
    if (activeWeight <= 0 || Math.abs(diff) < 1e-6) break;
    let clampedAny = false;
    let nextDiff = diff;
    for (let i = 0; i < n; i++) {
      if (locked[i] || weight[i] <= 0) continue;
      const share = (diff * weight[i]) / activeWeight;
      const candidate = out[i] + share;
      if (candidate < lo[i]) {
        nextDiff -= lo[i] - out[i];
        out[i] = lo[i];
        locked[i] = 1;
        clampedAny = true;
      } else if (candidate > hi[i]) {
        nextDiff -= hi[i] - out[i];
        out[i] = hi[i];
        locked[i] = 1;
        clampedAny = true;
      }
    }
    if (!clampedAny) {
      for (let i = 0; i < n; i++) {
        if (!locked[i] && weight[i] > 0) {
          out[i] += (diff * weight[i]) / activeWeight;
        }
      }
      diff = 0;
      break;
    }
    diff = nextDiff;
  }

  if (Math.abs(diff) >= 0.5) {
    let posSum = 0;
    for (let i = 0; i < n; i++) {
      if (out[i] > 0) posSum += out[i];
    }
    if (posSum > 0) {
      const scale = Math.max(0, target / posSum);
      for (let i = 0; i < n; i++) {
        if (out[i] > 0) out[i] *= scale;
      }
    } else {
      const even = target / n;
      for (let i = 0; i < n; i++) out[i] = even;
    }
  }

  const rounded = out.map(v => Math.max(0, Math.round(v)));
  let roundedSum = 0;
  for (let i = 0; i < n; i++) roundedSum += rounded[i];
  const remainder = target - roundedSum;
  if (remainder !== 0) {
    let bestIdx = n - 1;
    let bestW = -1;
    for (let i = 0; i < n; i++) {
      if (weight[i] > bestW && rounded[i] + remainder >= 0) {
        bestW = weight[i];
        bestIdx = i;
      }
    }
    rounded[bestIdx] = Math.max(0, rounded[bestIdx] + remainder);
  }
  return rounded;
}

const ACTION_TYPES: readonly ReplayActionType[] = [
  'OPEN',
  'FLAG',
  'CHORD',
  'UNFLAG',
];

const RING_BUCKETS = [
  {min: 0, max: 0},
  {min: 1, max: 1},
  {min: 2, max: 2},
  {min: 3, max: 4},
  {min: 5, max: 8},
  {min: 9, max: 16},
  {min: 17, max: Number.MAX_SAFE_INTEGER},
] as const;
const RING_PRIORS = [3, 28, 16, 10, 6, 4, 2] as const;

// Note: BitExtendedCoder(0) is 1-based in arithmetic.ts, so zero-able rare
// counters wrap it in OptionalCoder (encoding 0 as absent, >=1 as present).
const HEADER_OPEN_CODER = new BitExtendedCoder(5);
const HEADER_FLAG_CODER = new OptionalCoder(new BitExtendedCoder(4), 0.7);
const HEADER_CHORD_CODER = new OptionalCoder(new BitExtendedCoder(4), 0.85);
const HEADER_UNFLAG_CODER = new OptionalCoder(new BitExtendedCoder(0), 0.2);
const HEADER_WRONG_FLAG_CODER = new OptionalCoder(new BitExtendedCoder(0), 0.2);
const HEADER_NON_FRONTIER_FLAG_CODER = new OptionalCoder(
  new BitExtendedCoder(0),
  0.25,
);

/** Formats an elapsed duration in milliseconds for completed game displays. */
export function formatElapsedDuration(ms: number): string {
  const clamped = Math.max(0, ms);
  return `${(clamped / 1000).toFixed(2)}s`;
}

/** Exact millisecond formatting used for completed status lines / tooltips. */
export function formatExactDuration(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  return `${(clamped / 1000).toFixed(3)}s`;
}

function chebDist(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function forEachNeighbor(
  x: number,
  y: number,
  w: number,
  h: number,
  walls: Uint8Array,
  fn: (ni: number, nx: number, ny: number) => void,
): void {
  const x0 = Math.max(0, x - 1);
  const x1 = Math.min(w - 1, x + 1);
  const y0 = Math.max(0, y - 1);
  const y1 = Math.min(h - 1, y + 1);
  for (let ny = y0; ny <= y1; ny++) {
    const row = ny * w;
    for (let nx = x0; nx <= x1; nx++) {
      if (nx === x && ny === y) continue;
      const ni = row + nx;
      if (walls[ni]) continue;
      fn(ni, nx, ny);
    }
  }
}

/**
 * Lightweight pure-TS board simulator used by both `ReplayCoder` and Replay
 * mode stepping (handles walls, flood-open, flags, unflags, and chords).
 */
export class SimBoard {
  readonly width: number;
  readonly height: number;
  readonly mines: Uint8Array;
  readonly walls: Uint8Array;
  readonly adjMines: Uint8Array;
  readonly opened: Uint8Array;
  readonly flagged: Uint8Array;
  readonly adjFlags: Uint8Array;
  readonly adjUnopenedUnflagged: Uint8Array;
  readonly adjOpened: Uint8Array;
  readonly playableIndices: number[];
  explodedIndex = -1;

  constructor(board: KnownBoardState) {
    this.width = board.width;
    this.height = board.height;
    const n = this.width * this.height;
    this.mines = new Uint8Array(n);
    this.walls = new Uint8Array(n);
    this.adjMines = new Uint8Array(n);
    this.opened = new Uint8Array(n);
    this.flagged = new Uint8Array(n);
    this.adjFlags = new Uint8Array(n);
    this.adjUnopenedUnflagged = new Uint8Array(n);
    this.adjOpened = new Uint8Array(n);
    this.playableIndices = [];

    for (let i = 0; i < n; i++) {
      const c = board.cellData[i];
      if (c.isWall) {
        this.walls[i] = 1;
      } else {
        this.playableIndices.push(i);
        if (c.isMine) this.mines[i] = 1;
      }
    }
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = y * this.width + x;
        if (this.walls[i]) continue;
        let mineCount = 0;
        let openableCount = 0;
        forEachNeighbor(x, y, this.width, this.height, this.walls, ni => {
          openableCount++;
          if (this.mines[ni]) mineCount++;
        });
        this.adjMines[i] = mineCount;
        this.adjUnopenedUnflagged[i] = openableCount;
      }
    }
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  isFrontier(index: number): boolean {
    return this.adjOpened[index] > 0;
  }

  isChordable(index: number): boolean {
    return (
      !this.walls[index] &&
      this.opened[index] === 1 &&
      !this.mines[index] &&
      this.adjMines[index] > 0 &&
      this.adjFlags[index] === this.adjMines[index] &&
      this.adjUnopenedUnflagged[index] > 0
    );
  }

  /** Applies an action and returns any neighbor indices that became chordable. */
  apply(action: Pick<ReplayAction, 'x' | 'y' | 'type'>): number[] {
    const startIdx = this.idx(action.x, action.y);
    assert(
      startIdx >= 0 &&
        startIdx < this.width * this.height &&
        !this.walls[startIdx],
      `Replay action out of bounds or on wall at ${action.x},${action.y}`,
    );
    const newlyChordable: number[] = [];
    if (action.type === 'FLAG') {
      assert(
        !this.opened[startIdx] && !this.flagged[startIdx],
        `Invalid replay FLAG at ${action.x},${action.y}`,
      );
      this.flagged[startIdx] = 1;
      forEachNeighbor(
        action.x,
        action.y,
        this.width,
        this.height,
        this.walls,
        ni => {
          this.adjFlags[ni]++;
          this.adjUnopenedUnflagged[ni]--;
          if (this.isChordable(ni)) newlyChordable.push(ni);
        },
      );
    } else if (action.type === 'UNFLAG') {
      assert(
        this.flagged[startIdx] === 1,
        `Invalid replay UNFLAG at ${action.x},${action.y}`,
      );
      this.flagged[startIdx] = 0;
      forEachNeighbor(
        action.x,
        action.y,
        this.width,
        this.height,
        this.walls,
        ni => {
          this.adjFlags[ni]--;
          this.adjUnopenedUnflagged[ni]++;
        },
      );
    } else if (action.type === 'OPEN') {
      assert(
        !this.opened[startIdx] && !this.flagged[startIdx],
        `Invalid replay OPEN at ${action.x},${action.y}`,
      );
      this.floodOpen(action.x, action.y);
    } else {
      assert(
        this.isChordable(startIdx),
        `Invalid replay CHORD at ${action.x},${action.y}`,
      );
      forEachNeighbor(
        action.x,
        action.y,
        this.width,
        this.height,
        this.walls,
        (ni, nx, ny) => {
          if (!this.opened[ni] && !this.flagged[ni]) {
            this.floodOpen(nx, ny);
          }
        },
      );
    }
    return newlyChordable;
  }

  private floodOpen(sx: number, sy: number): void {
    const stack: number[] = [this.idx(sx, sy)];
    while (stack.length > 0) {
      const i = stack.pop()!;
      if (this.opened[i] || this.flagged[i] || this.walls[i]) continue;
      this.opened[i] = 1;
      if (this.mines[i]) {
        if (this.explodedIndex < 0) this.explodedIndex = i;
        continue;
      }
      const x = i % this.width;
      const y = (i - x) / this.width;
      forEachNeighbor(x, y, this.width, this.height, this.walls, ni => {
        this.adjUnopenedUnflagged[ni]--;
        this.adjOpened[ni]++;
        if (this.adjMines[i] === 0 && !this.opened[ni] && !this.flagged[ni]) {
          stack.push(ni);
        }
      });
    }
  }

  /** Converts current simulation state back into a `KnownBoardState`. */
  toBoardState(startPos?: {x: number; y: number}): KnownBoardState {
    const n = this.width * this.height;
    const isWon = this.isWon();
    const isLost = this.explodedIndex >= 0;
    const cellData = new Array(n);
    for (let i = 0; i < n; i++) {
      const isMine = this.mines[i] === 1;
      const isWall = this.walls[i] === 1;
      let openState: OpenState;
      if (isWall) {
        openState = OpenState.CLOSED;
      } else if (this.opened[i]) {
        openState = OpenState.OPENED;
      } else if (this.flagged[i]) {
        openState = OpenState.FLAGGED;
      } else if (isLost && isMine) {
        openState = OpenState.OPENED;
      } else if (isWon && isMine) {
        openState = OpenState.FLAGGED;
      } else {
        openState = OpenState.CLOSED;
      }
      cellData[i] = isWall
        ? {isMine: false, isWall: true, openState}
        : {isMine, openState};
    }
    return startPos
      ? {width: this.width, height: this.height, cellData, startPos}
      : {width: this.width, height: this.height, cellData};
  }

  isWon(): boolean {
    if (this.explodedIndex >= 0) return false;
    for (const i of this.playableIndices) {
      if (!this.mines[i] && !this.opened[i]) return false;
    }
    return true;
  }
}

/**
 * Reconstructs the `KnownBoardState` after applying the first `stepCount`
 * actions of a replay against `board`.
 */
export function buildReplayStepState(
  board: KnownBoardState,
  actions: readonly ReplayAction[],
  stepCount: number,
): KnownBoardState {
  const sim = new SimBoard(board);
  const clamped = Math.max(0, Math.min(stepCount, actions.length));
  for (let i = 0; i < clamped; i++) {
    sim.apply(actions[i]);
  }
  const startPos = clamped > 0 ? {x: actions[0].x, y: actions[0].y} : undefined;
  return sim.toBoardState(startPos);
}

// Categorical arithmetic coding helper (binary split using P(bit === 0)).
function splitCat(
  weights: readonly number[],
  lo: number,
  hi: number,
): {mid: number; pLeft: number} | null {
  let total = 0;
  let active = 0;
  let lastActive = lo;
  for (let i = lo; i <= hi; i++) {
    if (weights[i] > 0) {
      total += weights[i];
      active++;
      lastActive = i;
    }
  }
  if (active <= 1) return null;
  let left = 0;
  let mid = lo;
  for (let i = lo; i < lastActive; i++) {
    left += weights[i];
    mid = i;
    if (left > 0 && left * 2 >= total) break;
  }
  if (left === 0) {
    for (let i = lo; i < lastActive; i++) {
      if (weights[i] > 0) {
        left = weights[i];
        mid = i;
        break;
      }
    }
  }
  return {mid, pLeft: left / total};
}

function encodeCat(
  encoder: ArithmeticEncoder,
  weights: readonly number[],
  symbol: number,
): void {
  let lo = 0;
  let hi = weights.length - 1;
  while (lo < hi) {
    const split = splitCat(weights, lo, hi);
    if (!split) break;
    if (symbol <= split.mid) {
      encoder.encodeBit(split.pLeft, 0);
      hi = split.mid;
    } else {
      encoder.encodeBit(split.pLeft, 1);
      lo = split.mid + 1;
    }
  }
}

function decodeCat(
  decoder: ArithmeticDecoder,
  weights: readonly number[],
): number {
  let lo = 0;
  let hi = weights.length - 1;
  while (lo < hi) {
    const split = splitCat(weights, lo, hi);
    if (!split) {
      for (let i = lo; i <= hi; i++) {
        if (weights[i] > 0) return i;
      }
      return lo;
    }
    if (decoder.decodeBit(split.pLeft) === 0) {
      hi = split.mid;
    } else {
      lo = split.mid + 1;
    }
  }
  return lo;
}

function encodeCellInRing(
  encoder: ArithmeticEncoder,
  candidates: number[],
  width: number,
  prevX: number,
  prevY: number,
  ringWeights: number[],
  targetIdx: number,
): void {
  if (candidates.length === 1) {
    return;
  }
  const bucketCounts = new Int32Array(RING_BUCKETS.length);
  let targetBucket = -1;
  let targetPos = -1;
  for (const ci of candidates) {
    const cx = ci % width;
    const cy = (ci - cx) / width;
    const r = chebDist(cx, cy, prevX, prevY);
    let b = RING_BUCKETS.length - 1;
    for (let bi = 0; bi < RING_BUCKETS.length; bi++) {
      if (r >= RING_BUCKETS[bi].min && r <= RING_BUCKETS[bi].max) {
        b = bi;
        break;
      }
    }
    if (ci === targetIdx) {
      targetBucket = b;
      targetPos = bucketCounts[b];
    }
    bucketCounts[b]++;
  }
  assert(targetBucket >= 0, 'Target cell missing from replay candidate set');
  const masked = RING_BUCKETS.map((_, bi) =>
    bucketCounts[bi] > 0 ? ringWeights[bi] : 0,
  );
  encodeCat(encoder, masked, targetBucket);
  if (bucketCounts[targetBucket] > 1) {
    new NumberCoder(bucketCounts[targetBucket]).encodeValue(targetPos, encoder);
  }
  ringWeights[targetBucket] += 2;
}

function decodeCellInRing(
  decoder: ArithmeticDecoder,
  candidates: number[],
  width: number,
  prevX: number,
  prevY: number,
  ringWeights: number[],
): number {
  assert(candidates.length > 0, 'Empty replay candidate set during decode');
  if (candidates.length === 1) {
    return candidates[0];
  }
  const bucketLists: number[][] = RING_BUCKETS.map(() => []);
  for (const ci of candidates) {
    const cx = ci % width;
    const cy = (ci - cx) / width;
    const r = chebDist(cx, cy, prevX, prevY);
    let b = RING_BUCKETS.length - 1;
    for (let bi = 0; bi < RING_BUCKETS.length; bi++) {
      if (r >= RING_BUCKETS[bi].min && r <= RING_BUCKETS[bi].max) {
        b = bi;
        break;
      }
    }
    bucketLists[b].push(ci);
  }
  const masked = RING_BUCKETS.map((_, bi) =>
    bucketLists[bi].length > 0 ? ringWeights[bi] : 0,
  );
  const chosenBucket = decodeCat(decoder, masked);
  const list = bucketLists[chosenBucket];
  const pos =
    list.length > 1 ? new NumberCoder(list.length).decodeValue(decoder) : 0;
  ringWeights[chosenBucket] += 2;
  return list[pos];
}

interface CandidateSets {
  frontierSafe: number[];
  interiorSafe: number[];
  frontierMines: number[];
  interiorMines: number[];
  chordables: number[];
  chordablesWithMine: number[];
  flaggedCells: number[];
}

function gatherCandidates(
  sim: SimBoard,
  needChordMines: boolean,
): CandidateSets {
  const frontierSafe: number[] = [];
  const interiorSafe: number[] = [];
  const frontierMines: number[] = [];
  const interiorMines: number[] = [];
  const chordables: number[] = [];
  const chordablesWithMine: number[] = [];
  const flaggedCells: number[] = [];

  for (const ci of sim.playableIndices) {
    if (sim.flagged[ci]) {
      flaggedCells.push(ci);
    } else if (sim.opened[ci]) {
      if (sim.isChordable(ci)) {
        chordables.push(ci);
        if (needChordMines) {
          const cx = ci % sim.width;
          const cy = (ci - cx) / sim.width;
          let hitsMine = false;
          forEachNeighbor(cx, cy, sim.width, sim.height, sim.walls, ni => {
            if (!sim.opened[ni] && !sim.flagged[ni] && sim.mines[ni]) {
              hitsMine = true;
            }
          });
          if (hitsMine) chordablesWithMine.push(ci);
        }
      }
    } else if (sim.mines[ci]) {
      if (sim.isFrontier(ci)) frontierMines.push(ci);
      else interiorMines.push(ci);
    } else {
      if (sim.isFrontier(ci)) frontierSafe.push(ci);
      else interiorSafe.push(ci);
    }
  }
  return {
    frontierSafe,
    interiorSafe,
    frontierMines,
    interiorMines,
    chordables,
    chordablesWithMine,
    flaggedCells,
  };
}

function buildActionWeights(
  sets: CandidateSets,
  isLast: boolean,
  isLoss: boolean,
  remOpens: number,
  remFlags: number,
  remChords: number,
  remUnflags: number,
  remWrongFlags: number,
  remNonFrontierFlags: number,
  newlyChordableCount: number,
): number[] {
  const weights = [
    remOpens > 0 &&
    (isLast && isLoss
      ? sets.frontierMines.length + sets.interiorMines.length > 0
      : sets.frontierSafe.length + sets.interiorSafe.length > 0)
      ? remOpens
      : 0,
    remFlags > 0 &&
    sets.frontierMines.length +
      (remNonFrontierFlags === 0 ? 0 : sets.interiorMines.length) +
      (remWrongFlags > 0
        ? sets.frontierSafe.length + sets.interiorSafe.length
        : 0) >
      0
      ? remFlags
      : 0,
    remChords > 0 &&
    (isLast && isLoss
      ? sets.chordablesWithMine.length > 0
      : sets.chordables.length > 0)
      ? remChords
      : 0,
    remUnflags > 0 && sets.flaggedCells.length > 0 ? remUnflags : 0,
  ];
  if (newlyChordableCount > 0 && weights[2] > 0) {
    weights[2] = Math.max(
      weights[2] * 4,
      Math.round((weights[0] + weights[1]) * 3),
    );
  }
  return weights;
}

/**
 * V0 Replay wire format (frozen once golden tests lock):
 *
 * - Header: `isLoss` (1b), `openCount` (`BitExtendedCoder(5)`), `flagCount`
 *   (`OptionalCoder(BitExtendedCoder(4), 0.7)`). Only when `flagCount > 0`:
 *   `chordCount`, `unflagCount`, `wrongFlagCount`, `nonFrontierFlagCount`.
 * - First move: index over non-wall cells via `NumberCoder(playableCount)` (at
 *   `elapsedMs = 0`).
 * - Moves `1..N-1`:
 *
 *   1. Independent timing delta (omitted only when `totalMs === 0`): continuous
 *        `logInt(20%)` step index `q` (error `<= min(1s, 9.1%)` above `100
 *        ms`), encoded as a bounded zigzag delta relative to `round(ema)` via
 *        `BitExtendedCoder(2, 0.4)` using dual winsorized EMAs (`fastTimeEma`
 *        for `FLAG → CHORD` transitions, `timeEma` otherwise; `decay = 0.92`,
 *        upper clamp `+4`). On decode, all deltas are reconciled against exact
 *        `totalMs` (`t=`) weighted by each move's quantization variance so a
 *        rounding miss on a long pause never rushes subsequent fast moves.
 *   2. Action type conditioned on remaining counts, legal sets, and `justFlagged`
 *        newly-chordable boost.
 *   3. Cell within that action type's exact candidate set using adaptive Chebyshev
 *        distance rings + `NumberCoder(candidatesInRing)`.
 */
class ReplayV0Coder implements ArithmeticValueCoder<ReplayData> {
  constructor(
    private readonly board: KnownBoardState,
    private readonly totalMs: number,
  ) {}

  encodeValue(data: ReplayData, encoder: ArithmeticEncoder): void {
    const {actions, isLoss} = data;
    assert(actions.length > 0, 'Replay requires at least one action');
    const clampedTotalMs = Math.max(0, Math.round(this.totalMs));

    // Pre-pass counts against a clean board simulator.
    let openCount = 0;
    let flagCount = 0;
    let chordCount = 0;
    let unflagCount = 0;
    let wrongFlagCount = 0;
    let nonFrontierFlagCount = 0;
    const countSim = new SimBoard(this.board);
    for (const a of actions) {
      const ci = countSim.idx(a.x, a.y);
      if (a.type === 'OPEN') openCount++;
      else if (a.type === 'CHORD') chordCount++;
      else if (a.type === 'UNFLAG') unflagCount++;
      else {
        flagCount++;
        if (!countSim.mines[ci]) wrongFlagCount++;
        if (!countSim.isFrontier(ci)) nonFrontierFlagCount++;
      }
      countSim.apply(a);
    }

    // Header
    encoder.encodeBit(0.5, isLoss ? 1 : 0);
    HEADER_OPEN_CODER.encodeValue(openCount, encoder);
    HEADER_FLAG_CODER.encodeValue(
      flagCount > 0 ? flagCount : undefined,
      encoder,
    );
    if (flagCount > 0) {
      HEADER_CHORD_CODER.encodeValue(
        chordCount > 0 ? chordCount : undefined,
        encoder,
      );
      HEADER_UNFLAG_CODER.encodeValue(
        unflagCount > 0 ? unflagCount : undefined,
        encoder,
      );
      HEADER_WRONG_FLAG_CODER.encodeValue(
        wrongFlagCount > 0 ? wrongFlagCount : undefined,
        encoder,
      );
      HEADER_NON_FRONTIER_FLAG_CODER.encodeValue(
        nonFrontierFlagCount > 0 ? nonFrontierFlagCount : undefined,
        encoder,
      );
    }

    const sim = new SimBoard(this.board);
    const w = sim.width;
    const ringWeights = {
      OPEN: [...RING_PRIORS],
      FLAG: [...RING_PRIORS],
      CHORD: [...RING_PRIORS],
      UNFLAG: [...RING_PRIORS],
    };
    let timeEma = LOG_TIME_INITIAL_EMA;
    let fastTimeEma = LOG_TIME_INITIAL_FAST_EMA;

    let remOpens = openCount;
    let remFlags = flagCount;
    let remChords = chordCount;
    let remUnflags = unflagCount;
    let remWrongFlags = wrongFlagCount;
    let remNonFrontierFlags = nonFrontierFlagCount;

    // First action (start cell, always at t = 0).
    const first = actions[0];
    assert(first.type === 'OPEN', 'Replay first action must be OPEN');
    const firstCellIdx = sim.idx(first.x, first.y);
    const firstPlayablePos = sim.playableIndices.indexOf(firstCellIdx);
    assert(firstPlayablePos >= 0, 'Replay start cell is not playable');
    if (sim.playableIndices.length > 1) {
      new NumberCoder(sim.playableIndices.length).encodeValue(
        firstPlayablePos,
        encoder,
      );
    }
    sim.apply(first);
    remOpens--;
    let prevX = first.x;
    let prevY = first.y;
    let prevElapsedMs = 0;
    let newlyChordable: number[] = [];

    for (let i = 1; i < actions.length; i++) {
      const a = actions[i];
      const isLast = i === actions.length - 1;

      // 1. Independent timing delta (skipped only when totalMs === 0).
      if (clampedTotalMs > 0) {
        const dtTarget = Math.max(0, Math.round(a.elapsedMs) - prevElapsedMs);
        const {q} = encodeLogTimeMs(dtTarget);
        const useFast = newlyChordable.length > 0;
        const curEma = useFast ? fastTimeEma : timeEma;
        const center = Math.round(curEma);
        TIME_DELTA_CODER.encodeValue(encodeBoundedZigzag(q, center), encoder);
        const clampedQ = Math.min(q, curEma + LOG_TIME_WINSORIZE_UP);
        const nextEma =
          curEma * LOG_TIME_EMA_DECAY + clampedQ * (1 - LOG_TIME_EMA_DECAY);
        if (useFast) fastTimeEma = nextEma;
        else timeEma = nextEma;
        prevElapsedMs = Math.max(prevElapsedMs, Math.round(a.elapsedMs));
      }

      // 2. Action type
      const sets = gatherCandidates(sim, isLast && isLoss);
      const atWeights = buildActionWeights(
        sets,
        isLast,
        isLoss,
        remOpens,
        remFlags,
        remChords,
        remUnflags,
        remWrongFlags,
        remNonFrontierFlags,
        newlyChordable.length,
      );
      encodeCat(encoder, atWeights, ACTION_TYPES.indexOf(a.type));

      // 3. Cell
      const targetIdx = sim.idx(a.x, a.y);
      if (a.type === 'OPEN') {
        if (isLast && isLoss) {
          const isFront = sim.isFrontier(targetIdx);
          if (sets.frontierMines.length > 0 && sets.interiorMines.length > 0) {
            encoder.encodeBit(0.9, isFront ? 0 : 1);
          }
          encodeCellInRing(
            encoder,
            isFront ? sets.frontierMines : sets.interiorMines,
            w,
            prevX,
            prevY,
            ringWeights.OPEN,
            targetIdx,
          );
        } else {
          const isFront = sim.isFrontier(targetIdx);
          if (sets.frontierSafe.length > 0 && sets.interiorSafe.length > 0) {
            encoder.encodeBit(0.96, isFront ? 0 : 1);
          }
          encodeCellInRing(
            encoder,
            isFront ? sets.frontierSafe : sets.interiorSafe,
            w,
            prevX,
            prevY,
            ringWeights.OPEN,
            targetIdx,
          );
        }
        remOpens--;
      } else if (a.type === 'FLAG') {
        const isWrong = !sim.mines[targetIdx];
        if (
          remWrongFlags > 0 &&
          sets.frontierMines.length + sets.interiorMines.length > 0
        ) {
          encoder.encodeBit(1 - remWrongFlags / remFlags, isWrong ? 1 : 0);
        }
        const isFront = sim.isFrontier(targetIdx);
        if (isWrong) {
          if (sets.frontierSafe.length > 0 && sets.interiorSafe.length > 0) {
            encoder.encodeBit(0.95, isFront ? 0 : 1);
          }
          encodeCellInRing(
            encoder,
            isFront ? sets.frontierSafe : sets.interiorSafe,
            w,
            prevX,
            prevY,
            ringWeights.FLAG,
            targetIdx,
          );
          remWrongFlags--;
        } else {
          if (remNonFrontierFlags > 0 && sets.frontierMines.length > 0) {
            encoder.encodeBit(
              1 - remNonFrontierFlags / remFlags,
              isFront ? 0 : 1,
            );
          }
          encodeCellInRing(
            encoder,
            isFront ? sets.frontierMines : sets.interiorMines,
            w,
            prevX,
            prevY,
            ringWeights.FLAG,
            targetIdx,
          );
        }
        if (!isFront) remNonFrontierFlags--;
        remFlags--;
      } else if (a.type === 'CHORD') {
        const pool =
          isLast && isLoss ? sets.chordablesWithMine : sets.chordables;
        const validNew = newlyChordable.filter(ci => pool.includes(ci));
        if (validNew.length > 0 && validNew.length < pool.length) {
          const inNew = validNew.includes(targetIdx);
          encoder.encodeBit(0.85, inNew ? 0 : 1);
          encodeCellInRing(
            encoder,
            inNew ? validNew : pool.filter(ci => !validNew.includes(ci)),
            w,
            prevX,
            prevY,
            ringWeights.CHORD,
            targetIdx,
          );
        } else {
          encodeCellInRing(
            encoder,
            pool,
            w,
            prevX,
            prevY,
            ringWeights.CHORD,
            targetIdx,
          );
        }
        remChords--;
      } else {
        encodeCellInRing(
          encoder,
          sets.flaggedCells,
          w,
          prevX,
          prevY,
          ringWeights.UNFLAG,
          targetIdx,
        );
        remUnflags--;
      }

      newlyChordable = sim.apply(a);
      prevX = a.x;
      prevY = a.y;
    }
  }

  decodeValue(decoder: ArithmeticDecoder): ReplayData {
    const clampedTotalMs = Math.max(0, Math.round(this.totalMs));
    const isLoss = decoder.decodeBit(0.5) === 1;
    const openCount = HEADER_OPEN_CODER.decodeValue(decoder);
    const flagCount = HEADER_FLAG_CODER.decodeValue(decoder) ?? 0;
    let chordCount = 0;
    let unflagCount = 0;
    let wrongFlagCount = 0;
    let nonFrontierFlagCount = 0;
    if (flagCount > 0) {
      chordCount = HEADER_CHORD_CODER.decodeValue(decoder) ?? 0;
      unflagCount = HEADER_UNFLAG_CODER.decodeValue(decoder) ?? 0;
      wrongFlagCount = HEADER_WRONG_FLAG_CODER.decodeValue(decoder) ?? 0;
      nonFrontierFlagCount =
        HEADER_NON_FRONTIER_FLAG_CODER.decodeValue(decoder) ?? 0;
    }

    const totalActions = openCount + flagCount + chordCount + unflagCount;
    assert(totalActions > 0 && openCount > 0, 'Invalid replay header counts');

    const sim = new SimBoard(this.board);
    const w = sim.width;
    const ringWeights = {
      OPEN: [...RING_PRIORS],
      FLAG: [...RING_PRIORS],
      CHORD: [...RING_PRIORS],
      UNFLAG: [...RING_PRIORS],
    };
    let timeEma = LOG_TIME_INITIAL_EMA;
    let fastTimeEma = LOG_TIME_INITIAL_FAST_EMA;

    let remOpens = openCount;
    let remFlags = flagCount;
    let remChords = chordCount;
    let remUnflags = unflagCount;
    let remWrongFlags = wrongFlagCount;
    let remNonFrontierFlags = nonFrontierFlagCount;

    const firstPlayablePos =
      sim.playableIndices.length > 1
        ? new NumberCoder(sim.playableIndices.length).decodeValue(decoder)
        : 0;
    const firstCellIdx = sim.playableIndices[firstPlayablePos];
    let prevX = firstCellIdx % w;
    let prevY = (firstCellIdx - prevX) / w;
    const actions: ReplayAction[] = [
      {
        x: prevX,
        y: prevY,
        type: 'OPEN',
        elapsedMs: totalActions === 1 ? clampedTotalMs : 0,
      },
    ];
    sim.apply(actions[0]);
    remOpens--;

    const rawDts: number[] = [];
    const rawQs: number[] = [];
    let newlyChordable: number[] = [];

    for (let i = 1; i < totalActions; i++) {
      const isLast = i === totalActions - 1;

      if (clampedTotalMs === 0) {
        rawQs.push(0);
        rawDts.push(0);
      } else {
        const useFast = newlyChordable.length > 0;
        const curEma = useFast ? fastTimeEma : timeEma;
        const center = Math.round(curEma);
        const code = TIME_DELTA_CODER.decodeValue(decoder);
        const q = Math.max(0, decodeBoundedZigzag(code, center));
        rawQs.push(q);
        rawDts.push(decodeLogTimeMs(q));
        const clampedQ = Math.min(q, curEma + LOG_TIME_WINSORIZE_UP);
        const nextEma =
          curEma * LOG_TIME_EMA_DECAY + clampedQ * (1 - LOG_TIME_EMA_DECAY);
        if (useFast) fastTimeEma = nextEma;
        else timeEma = nextEma;
      }

      const sets = gatherCandidates(sim, isLast && isLoss);
      const atWeights = buildActionWeights(
        sets,
        isLast,
        isLoss,
        remOpens,
        remFlags,
        remChords,
        remUnflags,
        remWrongFlags,
        remNonFrontierFlags,
        newlyChordable.length,
      );
      const type = ACTION_TYPES[decodeCat(decoder, atWeights)];
      let targetIdx = 0;

      if (type === 'OPEN') {
        if (isLast && isLoss) {
          const isFront =
            sets.frontierMines.length > 0 && sets.interiorMines.length > 0
              ? decoder.decodeBit(0.9) === 0
              : sets.frontierMines.length > 0;
          targetIdx = decodeCellInRing(
            decoder,
            isFront ? sets.frontierMines : sets.interiorMines,
            w,
            prevX,
            prevY,
            ringWeights.OPEN,
          );
        } else {
          const isFront =
            sets.frontierSafe.length > 0 && sets.interiorSafe.length > 0
              ? decoder.decodeBit(0.96) === 0
              : sets.frontierSafe.length > 0;
          targetIdx = decodeCellInRing(
            decoder,
            isFront ? sets.frontierSafe : sets.interiorSafe,
            w,
            prevX,
            prevY,
            ringWeights.OPEN,
          );
        }
        remOpens--;
      } else if (type === 'FLAG') {
        const isWrong =
          remWrongFlags > 0 &&
          sets.frontierMines.length + sets.interiorMines.length > 0
            ? decoder.decodeBit(1 - remWrongFlags / remFlags) === 1
            : remWrongFlags > 0;
        let isFront: boolean;
        if (isWrong) {
          isFront =
            sets.frontierSafe.length > 0 && sets.interiorSafe.length > 0
              ? decoder.decodeBit(0.95) === 0
              : sets.frontierSafe.length > 0;
          targetIdx = decodeCellInRing(
            decoder,
            isFront ? sets.frontierSafe : sets.interiorSafe,
            w,
            prevX,
            prevY,
            ringWeights.FLAG,
          );
          remWrongFlags--;
        } else {
          isFront =
            remNonFrontierFlags > 0 && sets.frontierMines.length > 0
              ? decoder.decodeBit(1 - remNonFrontierFlags / remFlags) === 0
              : sets.frontierMines.length > 0;
          targetIdx = decodeCellInRing(
            decoder,
            isFront ? sets.frontierMines : sets.interiorMines,
            w,
            prevX,
            prevY,
            ringWeights.FLAG,
          );
        }
        if (!isFront) remNonFrontierFlags--;
        remFlags--;
      } else if (type === 'CHORD') {
        const pool =
          isLast && isLoss ? sets.chordablesWithMine : sets.chordables;
        const validNew = newlyChordable.filter(ci => pool.includes(ci));
        if (validNew.length > 0 && validNew.length < pool.length) {
          const inNew = decoder.decodeBit(0.85) === 0;
          targetIdx = decodeCellInRing(
            decoder,
            inNew ? validNew : pool.filter(ci => !validNew.includes(ci)),
            w,
            prevX,
            prevY,
            ringWeights.CHORD,
          );
        } else {
          targetIdx = decodeCellInRing(
            decoder,
            pool,
            w,
            prevX,
            prevY,
            ringWeights.CHORD,
          );
        }
        remChords--;
      } else {
        targetIdx = decodeCellInRing(
          decoder,
          sets.flaggedCells,
          w,
          prevX,
          prevY,
          ringWeights.UNFLAG,
        );
        remUnflags--;
      }

      const x = targetIdx % w;
      const y = (targetIdx - x) / w;
      const action: ReplayAction = {x, y, type, elapsedMs: 0};
      actions.push(action);
      newlyChordable = sim.apply(action);
      prevX = x;
      prevY = y;
    }

    const adjustedDts = reconcileReplayDeltas(rawDts, rawQs, clampedTotalMs);
    let elapsedMs = 0;
    for (let i = 1; i < actions.length; i++) {
      elapsedMs += adjustedDts[i - 1];
      actions[i].elapsedMs = elapsedMs;
    }
    if (actions.length > 1) {
      actions[actions.length - 1].elapsedMs = clampedTotalMs;
    }

    return {isLoss, actions};
  }
}

function makeReplayCoder(
  board: KnownBoardState,
  totalMs: number,
): VersionedCoder<ReplayData> {
  return new VersionedCoder([new ReplayV0Coder(board, totalMs)]);
}

/** Encodes a recorded game replay to URL-safe base64 under `VersionedCoder` V0. */
export function encodeReplay(
  data: ReplayData,
  board: KnownBoardState,
  totalMs: number,
): string | undefined {
  if (data.actions.length === 0) return undefined;
  return encodeBase64(
    encodeValueToBitSet(data, makeReplayCoder(board, totalMs)).toReader(),
  );
}

/**
 * Decodes a V0 replay token (`r=`) against `board` and exact duration
 * `totalMs`.
 */
export function decodeReplay(
  encoded: string,
  board: KnownBoardState,
  totalMs: number,
): ReplayData {
  return decodeValue(
    decodeBase64(encoded).bitset.toReader(),
    makeReplayCoder(board, totalMs),
  );
}
