/**
 * # URL / Storage Encodings (V0 — FROZEN)
 *
 * Every versioned encoder wraps its payload in `VersionedCoder` (a 3-bit
 * `BitExtendedCoder(2)` header). V0 is locked in — DO NOT change any bit
 * layout, probability table, prior, or coder parameter in a V0 class, because
 * even a 1e-6 probability shift silently corrupts existing URLs. To evolve a
 * format, add a new coder class and append it to the `VersionedCoder` array.
 *
 * Wire formats (all wrapped in Base64URL after arithmetic coding):
 *
 * - `b=` (`MINE_BOARD_CODER`, V0):
 *
 *   1. `DimensionCoder` (2-bit preset code; custom adds delta-coded `height`,
 *        `width`).
 *   2. `wallCount + 1` via `BitExtendedCoder(0)`.
 *   3. `MineCountCoder` (1-bit standard shortcut or delta from `20%`).
 *   4. Row-major `{safe, mine, wall}` via `boardCellModel` with exact remaining
 *        counts.
 * - `s=` (`ViewStateCoder`, V0):
 *
 *   1. `OptionalCoder` (`pPresent = 0.05`) for optional start header: `hasState` (1
 *        bit at `0.5`) + `NumberCoder(width * height)` (`y * width + x`). When
 *        absent, `hasState` is implicitly `true` (so `s=` is omitted if both
 *        absent).
 *   2. When `hasState`: `OpenStateCoder`:
 *
 *        - `MineTallyCoder`: `opened`, `openMines+1`, `flags`, `wrongFlags+1`,
 *                 `closedInOpenGroup+1`.
 *        - When `closedInOpenGroup === 0`, 8-connected zero-mine components force
 *                 all-open or all-unopened propagation.
 *        - Row-major `{CLOSED, OPENED, FLAGGED}` conditioned on `isMine`, causal
 *                 4-neighbor `exploredMask` (`W, N, NW, NE`), and 3-tier
 *                 `flagRatio` logit tables (`SAFE_LOGIT_*`, `MINE_LOGIT_*`).
 * - `v=` (`VIEW_CODER`, V0):
 *
 *   1. `DimensionCoder`, `walls+1`, `exposedMines+1` (`BitExtendedCoder(0)`),
 *        `MineCountCoder`.
 *   2. Shared Pass 1 (`encodePass1` / `decodePass1`): `opened`, `flags`, then
 *        row-major `{wall, exposedMine, closed, opened, flag}` using `P1_EXP_*`
 *        (smoothly dampened by `1 - mineFrac²`) and `P1_FLG_*`.
 *   3. 1-bit mode flag (`0.5`):
 *
 *        - `1` (valid board ignoring flags, 2p+FM): `mF` + `closedFrontier` mine subset,
 *                 plus `wrongFlags+1` + `flagged` wrong-flag subset when `flags
 *                 > 0`.
 *        - `0` (invalid fallback): `inconsistentCount+1` + row-major revealed numbers
 *                 `0..8` conditioned on all 8 neighbors via
 *                 `CausalConstraintTracker`.
 * - `h=` (`HighlightCoder`, V0 — no dimensions; supplied by `b=`/`v=`):
 *
 *   1. `primaryTotal - 1` via `BitExtendedCoder(3)`.
 *   2. `secondaryTotal` via `OptionalCoder(NumberCoder(primaryTotal), 0.2)`.
 *   3. Descending `(color, count)` tables (colors without replacement; counts
 *        bounded by `min(remaining, prevCount)`).
 *   4. Factorized cell stream: `isShaded` -> `primary` -> `hasSecondary` ->
 *        `secondary` (excluding `primary` via `setWeight(..., 0)`).
 * - `t=` (`TIMING_CODER`, unversioned): `hasElapsed` (`p=0.25`) +
 *   `BitExtendedCoder(20)`, then `isRunning` (`p=0.75`)
 *
 *   - Zigzag delta from `START_TIME_EPOCH_MS` via `BitExtendedCoder(36)`.
 */

import {BitSetWriter} from '../util/io.js';
import {Cell, Dimensions, MineField, Point} from 'minesweeper_solver_wasm';
import {DeltaCoder} from '../util/storage.js';
import {assert} from '../util/assert.js';
import {
  ArithmeticDecoder,
  ArithmeticEncoder,
  ArithmeticModel,
  ArithmeticSymbol,
  ArithmeticValueCoder,
  BitExtendedCoder,
  NumberCoder,
  OptionalCoder,
  decodeValue,
  encodeValueToBitSet,
} from '../util/compression/arithmetic.js';
import {trace} from '../util/logging.js';
import {decodeBase64, encodeBase64} from '../util/base64.js';

/**
 * The state of a "known" board (i.e. a board where all the mine locations are
 * known in addition to what is exposed to the player). This provides enough
 * information to continue playing a game from a saved point.
 */
export interface KnownBoardState {
  width: number;
  height: number;

  /** The cell data. The length of this will always be width * height */
  cellData: KnownCell[];

  /** The elapsed time, if known. */
  elapsedTime?: number;

  /** Optional highlighted opening cell (encoded inside `s=`). */
  startPos?: {x: number; y: number};
}

/** The contents of a cell in a "known" game. */
export interface KnownCell {
  isMine: boolean;
  /** Interior wall cell (non-playable on both mine and view layers). */
  isWall?: boolean;
  openState?: OpenState;
}

/** The "oppen" state of a cell in a "known" game. */
export enum OpenState {
  CLOSED = 0,
  OPENED = 1,
  FLAGGED = 2,
}

/**
 * The compressed/encoded state of a "known" board. The information here should
 * be 1-to-1 translatable to the information in KnownBoardInfo
 */
export interface EncodedBoardState {
  /**
   * An identifier that encodes the following:
   *
   * - Width/height
   * - Mine count
   * - Mine placement
   */
  boardId: string;

  /**
   * An identifier that encodes the following:
   *
   * - Open cells
   * - Flagged cells
   * - Closed cells
   * - Optional opening start coordinate
   */
  viewState?: string;

  /** An encoded version of the elapsed time. */
  elapsedTime?: string;
}

export function encodeBoardId(boardInfo: KnownBoardState): string {
  return encodeBase64(
    encodeValueToBitSet(boardInfo, MINE_BOARD_CODER).toReader(),
  );
}

interface ViewStatePayload {
  openState?: OpenState[];
  startPos?: {x: number; y: number};
}

class ViewStateCoder implements ArithmeticValueCoder<ViewStatePayload> {
  private readonly openStateCoder: OpenStateCoder;
  private readonly startHeaderCoder: OptionalCoder<{
    hasState: boolean;
    startPos: {x: number; y: number};
  }>;

  constructor(
    width: number,
    height: number,
    mines: boolean[],
    walls: boolean[] = [],
  ) {
    this.openStateCoder = new OpenStateCoder(width, height, mines, walls);
    const totalCells = width * height;
    // Low prior (5%) keeps state-only URLs essentially free (+0.074 bits).
    this.startHeaderCoder = new OptionalCoder(
      {
        encodeValue: (hdr, encoder) => {
          encoder.encodeBit(0.5, hdr.hasState ? 1 : 0);
          new NumberCoder(totalCells).encodeValue(
            hdr.startPos.y * width + hdr.startPos.x,
            encoder,
          );
        },
        decodeValue: decoder => {
          const hasState = decoder.decodeBit(0.5) === 1;
          const startIndex = new NumberCoder(totalCells).decodeValue(decoder);
          return {
            hasState,
            startPos: {
              x: startIndex % width,
              y: Math.floor(startIndex / width),
            },
          };
        },
      },
      0.05,
    );
  }

  encodeValue(value: ViewStatePayload, encoder: ArithmeticEncoder): void {
    const hasState = value.openState !== undefined;
    this.startHeaderCoder.encodeValue(
      value.startPos ? {hasState, startPos: value.startPos} : undefined,
      encoder,
    );
    if (hasState) {
      this.openStateCoder.encodeValue(value.openState!, encoder);
    }
  }

  decodeValue(decoder: ArithmeticDecoder): ViewStatePayload {
    const hdr = this.startHeaderCoder.decodeValue(decoder);
    const hasState = hdr ? hdr.hasState : true;
    const openState = hasState
      ? this.openStateCoder.decodeValue(decoder)
      : undefined;
    return {openState, startPos: hdr?.startPos};
  }
}

export function encodeViewState(
  boardInfo: KnownBoardState,
): string | undefined {
  let hasState = false;
  const openState: OpenState[] = [];
  for (const cell of boardInfo.cellData) {
    const state = cell.isWall
      ? OpenState.CLOSED
      : (cell.openState ?? OpenState.CLOSED);
    hasState ||= state !== OpenState.CLOSED;
    openState.push(state);
  }
  const sp = boardInfo.startPos;
  const startPos =
    sp &&
    sp.x >= 0 &&
    sp.x < boardInfo.width &&
    sp.y >= 0 &&
    sp.y < boardInfo.height
      ? {x: sp.x, y: sp.y}
      : undefined;
  if (!hasState && !startPos) {
    return undefined;
  }
  const mines = hasState
    ? boardInfo.cellData.map(c => c.isMine && !c.isWall)
    : [];
  const walls = hasState ? boardInfo.cellData.map(c => !!c.isWall) : [];
  const coder = new VersionedCoder([
    new ViewStateCoder(boardInfo.width, boardInfo.height, mines, walls),
  ]);
  const payload: ViewStatePayload = {
    openState: hasState ? openState : undefined,
    startPos,
  };
  return encodeBase64(encodeValueToBitSet(payload, coder).toReader());
}

/** Encodes only a start coordinate into the `s=` format (no cell open states). */
export function encodeStartState(
  width: number,
  height: number,
  startPos: {x: number; y: number},
): string | undefined {
  if (
    startPos.x < 0 ||
    startPos.x >= width ||
    startPos.y < 0 ||
    startPos.y >= height
  ) {
    return undefined;
  }
  const coder = new VersionedCoder([new ViewStateCoder(width, height, [], [])]);
  return encodeBase64(encodeValueToBitSet({startPos}, coder).toReader());
}

/**
 * Visible state of a single cell in a view-only board.
 *
 * NOTE: A `'flag'` is a player's mark (which may be placed on a safe cell), NOT
 * a mine. `'mine'` represents an explicitly exposed ground-truth mine.
 */
export type ViewCell =
  | {kind: 'unknown'}
  | {kind: 'flag'}
  | {kind: 'wall'}
  | {kind: 'mine'}
  | {kind: 'opened'; adjacentMines: number};

export interface ViewBoardState {
  width: number;
  height: number;
  mineCount: number;
  cells: ViewCell[];
}

export function encodeView(viewState: ViewBoardState): string {
  return encodeBase64(encodeValueToBitSet(viewState, VIEW_CODER).toReader());
}

export function decodeView(view: string): ViewBoardState {
  return decodeValue(decodeBase64(view).bitset.toReader(), VIEW_CODER);
}

export interface TimingInfo {
  accumulatedElapsedTime: number;
  startTime?: number;
}

const START_TIME_EPOCH_MS = Date.UTC(2030, 0, 1);
const START_TIME_CODER = new BitExtendedCoder(36).asBigintCoder();
const ELAPSED_TIME_CODER = new BitExtendedCoder(20);

/**
 * Encodes game timing (`accumulatedElapsedTime` and optional running
 * `startTime` relative to `START_TIME_EPOCH_MS` via zigzag encoding).
 * Unversioned — treat as V0-frozen.
 */
class TimingCoder implements ArithmeticValueCoder<TimingInfo> {
  encodeValue(value: TimingInfo, encoder: ArithmeticEncoder): void {
    const elapsed = Math.max(0, Math.trunc(value.accumulatedElapsedTime));
    if (elapsed === 0) {
      encoder.encodeBit(0.75, 0);
    } else {
      encoder.encodeBit(0.75, 1);
      ELAPSED_TIME_CODER.encodeValue(elapsed, encoder);
    }

    if (value.startTime === undefined) {
      encoder.encodeBit(0.25, 0);
    } else {
      encoder.encodeBit(0.25, 1);
      const delta = BigInt(Math.trunc(value.startTime - START_TIME_EPOCH_MS));
      const zigzag = delta >= 0n ? delta * 2n : -delta * 2n - 1n;
      START_TIME_CODER.encodeValue(zigzag, encoder);
    }
  }

  decodeValue(decoder: ArithmeticDecoder): TimingInfo {
    const hasElapsed = decoder.decodeBit(0.75);
    const accumulatedElapsedTime = hasElapsed
      ? ELAPSED_TIME_CODER.decodeValue(decoder)
      : 0;

    const isRunning = decoder.decodeBit(0.25);
    let startTime: number | undefined;
    if (isRunning) {
      const zigzag = START_TIME_CODER.decodeValue(decoder);
      const delta = zigzag % 2n === 0n ? zigzag / 2n : -(zigzag + 1n) / 2n;
      startTime = START_TIME_EPOCH_MS + Number(delta);
    }
    return startTime !== undefined
      ? {accumulatedElapsedTime, startTime}
      : {accumulatedElapsedTime};
  }
}

const TIMING_CODER = new TimingCoder();

export function encodeTiming(timing?: TimingInfo): string | undefined {
  if (
    !timing ||
    (timing.accumulatedElapsedTime <= 0 && timing.startTime === undefined)
  ) {
    return undefined;
  }
  return encodeBase64(encodeValueToBitSet(timing, TIMING_CODER).toReader());
}

export function decodeTiming(timing?: string): TimingInfo | undefined {
  if (!timing) return undefined;
  return decodeValue(decodeBase64(timing).bitset.toReader(), TIMING_CODER);
}

export function encodeElapsedTime(elapsedTime?: number): string | undefined {
  if (!elapsedTime) return undefined;
  return encodeBase64(
    encodeValueToBitSet(Math.trunc(elapsedTime), ELAPSED_TIME_CODER).toReader(),
  );
}

export function encodeBoardState(
  boardState: KnownBoardState,
): EncodedBoardState {
  const boardId = encodeBoardId(boardState);
  const viewState = encodeViewState(boardState);
  const elapsedTime = encodeElapsedTime(boardState.elapsedTime);
  return elapsedTime ? {boardId, viewState, elapsedTime} : {boardId, viewState};
}

/**
 * This will return a new KnownBoardInfo. All cellData[x].openState will be
 * unset.
 */
export function decodeBoardId(boardId: string): KnownBoardState {
  return decodeValue(decodeBase64(boardId).bitset.toReader(), MINE_BOARD_CODER);
}

/**
 * Decode the view state. This updates the boardInfo.cellData[x].openState
 * values. The view state must have been generated from a similar boardInfo that
 * had the same width,height, and mine placement. If this was not the case then
 * the results are undefined. (Current implementation will end up filling the
 * state with garbage)
 */
export function decodeViewState(
  boardInfo: KnownBoardState,
  viewState?: string,
) {
  if (!viewState) {
    return;
  }
  const mines = boardInfo.cellData.map(c => c.isMine && !c.isWall);
  const walls = boardInfo.cellData.map(c => !!c.isWall);
  const coder = new VersionedCoder([
    new ViewStateCoder(boardInfo.width, boardInfo.height, mines, walls),
  ]);
  const payload = decodeValue(decodeBase64(viewState).bitset.toReader(), coder);
  if (payload.openState) {
    for (let i = 0; i < payload.openState.length; i++) {
      boardInfo.cellData[i].openState = boardInfo.cellData[i].isWall
        ? OpenState.CLOSED
        : payload.openState[i];
    }
  }
  if (payload.startPos) {
    boardInfo.startPos = payload.startPos;
  }
}

export function decodeElapsedTime(elapsedTime?: string): number | undefined {
  if (!elapsedTime) return undefined;
  return decodeValue(
    decodeBase64(elapsedTime).bitset.toReader(),
    ELAPSED_TIME_CODER,
  );
}

export function decodeBoardState(
  boardState: EncodedBoardState,
): KnownBoardState {
  const boardInfo = decodeBoardId(boardState.boardId);
  decodeViewState(boardInfo, boardState.viewState);
  const elapsedTime = decodeElapsedTime(boardState.elapsedTime);
  if (elapsedTime) {
    boardInfo.elapsedTime = elapsedTime;
  }
  return boardInfo;
}

export function assertBoardState(
  boardState?: unknown,
): asserts boardState is KnownBoardState {
  const state = boardState as Partial<KnownBoardState>;
  assert(
    typeof boardState === 'object' &&
      !!boardState &&
      typeof state.height === 'number' &&
      typeof state.width === 'number' &&
      Array.isArray(state.cellData) &&
      state.cellData.length === state.height * state.width &&
      (state.startPos === undefined ||
        (typeof state.startPos === 'object' &&
          !!state.startPos &&
          typeof state.startPos.x === 'number' &&
          typeof state.startPos.y === 'number')),
    'Invalid Board State: ' + JSON.stringify(boardState),
  );
}

export function assertEncodedBoardState(
  encodedBoardState?: unknown,
): asserts encodedBoardState is EncodedBoardState {
  const state = encodedBoardState as Partial<EncodedBoardState>;
  assert(
    typeof state === 'object' &&
      !!state &&
      typeof state.boardId === 'string' &&
      (!state.viewState || typeof state.viewState === 'string') &&
      (!state.elapsedTime || typeof state.elapsedTime === 'string'),
    'Invalid Encoded Board State: ' + JSON.stringify(encodedBoardState),
  );
}

/**
 * Encodes board dimensions with 2-bit codes for Expert (`30×16`), Intermediate
 * (`16×16`), and Beginner (`9×9`), or `00` followed by `height - 1` and
 * delta-coded `width` relative to `height`. V0-frozen.
 */
class DimensionCoder implements ArithmeticValueCoder<Dimension> {
  private static readonly valueCoder = new BitExtendedCoder(4);

  encodeValue(value: Dimension, encoder: ArithmeticEncoder): void {
    const {height, width} = value;
    if (height === 16 && width === 30) {
      // 0b11 -> Expert
      encoder.encodeBit(0.5, 1);
      encoder.encodeBit(0.5, 1);
    } else if (height === 16 && width === 16) {
      // 0b01 -> Intermediate
      encoder.encodeBit(0.5, 1);
      encoder.encodeBit(0.5, 0);
    } else if (height === 9 && width === 9) {
      // 0b10 -> Beginner
      encoder.encodeBit(0.5, 0);
      encoder.encodeBit(0.5, 1);
    } else {
      // 0b00 -> Custom
      encoder.encodeBit(0.5, 0);
      encoder.encodeBit(0.5, 0);

      // write out height using 4-bit, bit-extended format
      DimensionCoder.valueCoder.encodeValue(height - 1, encoder);

      // write out width using 4-bit, bit-extended format, with delta encoding
      // from the height
      DimensionCoder.valueCoder.encodeValue(
        DeltaCoder.encode(width, height, 1),
        encoder,
      );
    }
  }
  decodeValue(decoder: ArithmeticDecoder): Dimension {
    const b1 = decoder.decodeBit(0.5);
    const b2 = decoder.decodeBit(0.5);

    let height: number;
    let width: number;
    if (b1 === 1 && b2 === 1) {
      // 0b11 -> Expert
      height = 16;
      width = 30;
    } else if (b1 == 1 && b2 === 0) {
      // 0b01 -> Intermediate
      height = 16;
      width = 16;
    } else if (b1 === 0 && b2 === 1) {
      // 0b10 -> Beginner
      height = 9;
      width = 9;
    } else {
      // 0b00 -> Custom
      height = DimensionCoder.valueCoder.decodeValue(decoder) + 1;
      width = DeltaCoder.decode(
        DimensionCoder.valueCoder.decodeValue(decoder),
        height,
        1,
      );
    }

    return {width, height};
  }
}

/**
 * Encodes mine count: for standard presets, a 1-bit flag selects the default
 * count (`99`/`40`/`10`); otherwise delta-encodes relative to
 * `expectedMineCount` (`20%` of cells for custom boards). V0-frozen.
 */
class MineCountCoder implements ArithmeticValueCoder<number> {
  private readonly standardBoardSize: boolean;
  private readonly expectedMineCount: number;
  private readonly customCoder: BitExtendedCoder;

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {
    if (this.width === 30 && this.height === 16) {
      this.standardBoardSize = true;
      this.expectedMineCount = 99;
    } else if (this.width === 16 && this.height === 16) {
      this.standardBoardSize = true;
      this.expectedMineCount = 40;
    } else if (this.width === 9 && this.height === 9) {
      this.standardBoardSize = true;
      this.expectedMineCount = 10;
    } else {
      this.standardBoardSize = false;
      // make the expected mine count 20% of cell count - pretty standard for
      // most custom games
      this.expectedMineCount = Math.round((this.width * this.height) / 5);
    }
    // custom board - use enough info-bits to encode within 5% of the 20%
    // mine count
    const baseBits = Math.max(
      32 - Math.clz32((this.width * this.height) / 20),
      1,
    );
    this.customCoder = new BitExtendedCoder(baseBits);
  }

  encodeValue(mineCount: number, encoder: ArithmeticEncoder): void {
    if (this.standardBoardSize) {
      if (this.expectedMineCount === mineCount) {
        // one of the standard boards - output a ONE bit
        encoder.encodeBit(0.5, 1);
        return;
      } else {
        // output a zero bit to indicate "standard board size with custom mine
        // count"
        encoder.encodeBit(0.5, 0);
      }
    }

    this.customCoder.encodeValue(
      DeltaCoder.encode(mineCount, this.expectedMineCount),
      encoder,
    );
  }
  decodeValue(decoder: ArithmeticDecoder): number {
    if (this.standardBoardSize) {
      if (decoder.decodeBit(0.5)) {
        return this.expectedMineCount;
      }
    }
    return DeltaCoder.decode(
      this.customCoder.decodeValue(decoder),
      this.expectedMineCount,
    );
  }
}

const BOARD_CELL_SAFE = new BitSetWriter().write(0).bitset;
const BOARD_CELL_MINE = new BitSetWriter().write(1).write(0).bitset;
const BOARD_CELL_WALL = new BitSetWriter().write(1).write(1).bitset;

function boardCellModel(
  safe: number,
  mines: number,
  walls: number,
): ArithmeticModel {
  return new ArithmeticModel([
    {value: BOARD_CELL_SAFE, weight: safe},
    {value: BOARD_CELL_MINE, weight: mines},
    {value: BOARD_CELL_WALL, weight: walls},
  ]);
}

/**
 * Shared flag-count coder used by both `MineTallyCoder` (`s=`) and `ViewCoder`
 * (`v=`). Sized from the bit length of `mineCount` so small boards stay tight
 * while still allowing over-flagging via `BitExtendedCoder`.
 */
function makeFlagCountCoder(mineCount: number): BitExtendedCoder {
  return new BitExtendedCoder(
    Math.max(32 - Math.clz32(Math.max(mineCount, 1)) - 1, 1),
  );
}

/**
 * Encodes the up-front aggregate counts for `OpenStateCoder`. Small
 * rare-nonzero counters (`openMines`, `wrongFlags`, `closedInOpenGroup`) use
 * `BitExtendedCoder(0)` offset by `+1` so `0` costs 1 bit and tiny positive
 * values stay compact. V0-frozen.
 */
class MineTallyCoder implements ArithmeticValueCoder<MineTally> {
  private readonly cellCount: number;

  private readonly openCountCoder: NumberCoder;
  private readonly openMineCountCoder: BitExtendedCoder;
  private readonly flagCountCoder: BitExtendedCoder;
  private readonly wrongFlagCountCoder: BitExtendedCoder;
  private readonly closedInOpenGroupCoder: BitExtendedCoder;

  constructor(
    playableCellCount: number,
    private readonly mineCount: number,
  ) {
    this.cellCount = playableCellCount;

    // Use a fixed-size number coder for the open count
    this.openCountCoder = new NumberCoder(this.cellCount + 1);
    this.flagCountCoder = makeFlagCountCoder(this.mineCount);
    this.openMineCountCoder =
      this.wrongFlagCountCoder =
      this.closedInOpenGroupCoder =
        new BitExtendedCoder(0);
  }

  encodeValue(tally: MineTally, encoder: ArithmeticEncoder): void {
    this.openCountCoder.encodeValue(tally.opened, encoder);
    // Offset by +1 so openMines = 0 encodes as a valid positive symbol.
    this.openMineCountCoder.encodeValue(tally.openMines + 1, encoder);
    this.flagCountCoder.encodeValue(tally.flags, encoder);
    this.wrongFlagCountCoder.encodeValue(tally.wrongFlags + 1, encoder);
    this.closedInOpenGroupCoder.encodeValue(
      tally.closedInOpenGroup + 1,
      encoder,
    );
  }

  decodeValue(decoder: ArithmeticDecoder): MineTally {
    const opened = this.openCountCoder.decodeValue(decoder);
    const openMines = this.openMineCountCoder.decodeValue(decoder) - 1;
    const flags = this.flagCountCoder.decodeValue(decoder);
    const wrongFlags = this.wrongFlagCountCoder.decodeValue(decoder) - 1;
    const closedInOpenGroup =
      this.closedInOpenGroupCoder.decodeValue(decoder) - 1;

    return {
      cells: this.cellCount,
      mines: this.mineCount,
      opened,
      openMines,
      flags,
      wrongFlags,
      closedInOpenGroup,
    };
  }
}

/**
 * Encodes per-cell `{CLOSED, OPENED, FLAGGED}` states given a known minefield
 * and wall mask (used inside `s=`). Decrements exact remaining `MineTally`
 * counts as it scans row-major, applies causal 4-neighbor logit shifts (`W, N,
 * NW, NE`), and propagates 8-connected zero-mine components when
 * `closedInOpenGroup === 0`. V0-frozen.
 */
class OpenStateCoder implements ArithmeticValueCoder<OpenState[]> {
  private readonly tallyCoder: MineTallyCoder;
  private readonly isZeroMine: boolean[];
  private readonly zeroCompId: Int32Array;
  private readonly zeroCompCount: number;

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly mines: boolean[],
    private readonly walls: boolean[] = [],
  ) {
    let mineCount = 0;
    let playableCellCount = 0;
    for (let i = 0; i < width * height; i++) {
      if (walls[i]) continue;
      playableCellCount++;
      if (mines[i]) mineCount++;
    }
    this.tallyCoder = new MineTallyCoder(playableCellCount, mineCount);
    this.isZeroMine = new Array<boolean>(width * height).fill(false);
    let idx = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, idx++) {
        if (!walls[idx] && !mines[idx] && this.computeIsZeroMine(x, y)) {
          this.isZeroMine[idx] = true;
        }
      }
    }
    const {compId, compCount} = computeZeroComponents(
      width,
      height,
      this.isZeroMine,
    );
    this.zeroCompId = compId;
    this.zeroCompCount = compCount;
  }

  encodeValue(cells: OpenState[], encoder: ArithmeticEncoder) {
    trace('[OpenStateCoder.encodeValue] encoding: %o', cells);
    const tally = this.generateOpenTally(cells);
    this.tallyCoder.encodeValue(tally, encoder);

    // When no closed/flagged cell touches any opened zero (all 8 directions),
    // every 8-connected zero-mine component is all-opened or all-unopened.
    const useZeroComponents = tally.closedInOpenGroup === 0;
    const compState = useZeroComponents
      ? new Int8Array(this.zeroCompCount)
      : undefined;

    // flagRatio indicates the flagging style of game-play... a value near or
    // greater than 1 indicates 'full-flag', a value near zero indicates
    // 'no-flag', while a value in the middle indicates 'efficiency'.
    const flagRatio = computeFlagRatio(
      tally.cells,
      tally.mines,
      tally.opened,
      tally.flags,
    );

    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (this.walls[i]) continue;
        const isMine = this.mines[i];
        const isInOpenGroup = this.hasPrevOpenedZero(cells, x, y);
        const exploredMask = computeExploredMask(
          this.width,
          this.height,
          x,
          y,
          ni => !this.walls[ni] && cells[ni] !== OpenState.CLOSED,
        );
        const {forceOpen, forceClosed} = compState
          ? this.zeroComponentHint(compState, i, x, y)
          : {forceOpen: false, forceClosed: false};

        const {pOpen, pFlag} = pOpenState(
          exploredMask,
          isMine,
          isInOpenGroup || forceOpen,
          tally,
          flagRatio,
          forceClosed,
        );
        const cellState = cells[i] ?? OpenState.CLOSED;

        trace('[OpenStateCoder.encodeValue] encoding cell: %o', () => ({
          cellState,
          exploredMask,
          x,
          y,
          isMine,
          isInOpenGroup,
          forceOpen,
          forceClosed,
          flagRatio,
          pOpen,
          pFlag,
        }));
        encodeOpenState(cellState, pOpen, pFlag, encoder);

        if (compState) {
          this.updateZeroComponentState(compState, i, x, y, cellState);
        }
        updateTally(tally, isMine, cellState, isInOpenGroup, -1);
      }
    }
  }

  decodeValue(decoder: ArithmeticDecoder): OpenState[] {
    const cells: OpenState[] = [];

    const tally = this.tallyCoder.decodeValue(decoder);
    const useZeroComponents = tally.closedInOpenGroup === 0;
    const compState = useZeroComponents
      ? new Int8Array(this.zeroCompCount)
      : undefined;
    const flagRatio = computeFlagRatio(
      tally.cells,
      tally.mines,
      tally.opened,
      tally.flags,
    );

    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (this.walls[i]) {
          cells.push(OpenState.CLOSED);
          continue;
        }
        const isMine = this.mines[i];
        const isInOpenGroup = this.hasPrevOpenedZero(cells, x, y);
        const exploredMask = computeExploredMask(
          this.width,
          this.height,
          x,
          y,
          ni => !this.walls[ni] && cells[ni] !== OpenState.CLOSED,
        );
        const {forceOpen, forceClosed} = compState
          ? this.zeroComponentHint(compState, i, x, y)
          : {forceOpen: false, forceClosed: false};

        const {pOpen, pFlag} = pOpenState(
          exploredMask,
          isMine,
          isInOpenGroup || forceOpen,
          tally,
          flagRatio,
          forceClosed,
        );
        const cellState = decodeOpenState(pOpen, pFlag, decoder);
        cells.push(cellState);

        if (compState) {
          this.updateZeroComponentState(compState, i, x, y, cellState);
        }
        updateTally(tally, isMine, cellState, isInOpenGroup, -1);
      }
    }
    return cells;
  }

  private generateOpenTally(cells: OpenState[]): MineTally {
    const tally: MineTally = {
      flags: 0,
      opened: 0,
      wrongFlags: 0,
      openMines: 0,
      mines: 0,
      cells: 0,
      closedInOpenGroup: 0,
    };
    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (this.walls[i]) continue;
        // Count across all 8 directions so closedInOpenGroup === 0 guarantees
        // every 8-connected zero-mine component is wholly opened or unopened.
        const isInOpenGroup = this.hasOpenedZero(cells, x, y, ALL_OFFSETS);
        updateTally(tally, this.mines[i], cells[i], isInOpenGroup, 1);
      }
    }
    return tally;
  }

  private computeIsZeroMine(x: number, y: number): boolean {
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= this.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= this.width) continue;
        const ni = ny * this.width + nx;
        if (!this.walls[ni] && this.mines[ni]) {
          return false;
        }
      }
    }
    return true;
  }

  private hasOpenedZero(
    cells: OpenState[],
    x: number,
    y: number,
    offsets: ReadonlyArray<readonly [number, number]>,
  ): boolean {
    return hasMatchingNeighbor(
      this.width,
      this.height,
      x,
      y,
      ni =>
        !this.walls[ni] &&
        cells[ni] === OpenState.OPENED &&
        this.isZeroMine[ni],
      offsets,
    );
  }

  private hasPrevOpenedZero(cells: OpenState[], x: number, y: number): boolean {
    return this.hasOpenedZero(cells, x, y, CAUSAL_OFFSETS);
  }

  private zeroComponentHint(
    compState: Int8Array,
    index: number,
    x: number,
    y: number,
  ): {forceOpen: boolean; forceClosed: boolean} {
    const cid = this.zeroCompId[index];
    if (cid !== -1) {
      if (compState[cid] === -1) {
        return {forceOpen: false, forceClosed: true};
      }
      if (compState[cid] === 1) {
        return {forceOpen: true, forceClosed: false};
      }
    }
    const touchesOpenedZeroComp = hasMatchingNeighbor(
      this.width,
      this.height,
      x,
      y,
      ni => {
        const ncid = this.zeroCompId[ni];
        return ncid !== -1 && compState[ncid] === 1;
      },
      ALL_OFFSETS,
    );
    return {forceOpen: touchesOpenedZeroComp, forceClosed: false};
  }

  private updateZeroComponentState(
    compState: Int8Array,
    index: number,
    x: number,
    y: number,
    cellState: OpenState,
  ): void {
    if (cellState !== OpenState.OPENED) {
      for (const [dx, dy] of ALL_OFFSETS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) {
          continue;
        }
        const ncid = this.zeroCompId[ny * this.width + nx];
        if (ncid !== -1) {
          compState[ncid] = -1;
        }
      }
      const cid = this.zeroCompId[index];
      if (cid !== -1) {
        compState[cid] = -1;
      }
    } else {
      const cid = this.zeroCompId[index];
      if (cid !== -1) {
        compState[cid] = 1;
      }
    }
  }
}

/**
 * Encodes a complete known board (`b=`): dimensions, wall count, mine count,
 * and row-major `{safe, mine, wall}` symbols weighted by exact remaining counts
 * (stopping once only one symbol type remains). V0-frozen.
 */
class MineBoardCoder implements ArithmeticValueCoder<KnownBoardState> {
  private static readonly dimensionCoder = new DimensionCoder();
  private static readonly wallCountCoder = new BitExtendedCoder(0);

  encodeValue(board: KnownBoardState, encoder: ArithmeticEncoder): void {
    const {width, height} = board;
    const cellCount = width * height;
    let walls = 0;
    let mines = 0;
    for (let i = 0; i < cellCount; i++) {
      const c = board.cellData[i];
      if (c.isWall) walls++;
      else if (c.isMine) mines++;
    }
    let safe = cellCount - mines - walls;

    MineBoardCoder.dimensionCoder.encodeValue(board, encoder);
    // Offset by +1 because BitExtendedCoder(0) encodes positive integers (>= 1).
    MineBoardCoder.wallCountCoder.encodeValue(walls + 1, encoder);
    new MineCountCoder(width, height).encodeValue(mines, encoder);

    // Encode each cell with exact remaining probabilities using a single model:
    //   `0`  -> safe
    //   `10` -> mine
    //   `11` -> wall
    const model = boardCellModel(safe, mines, walls);
    for (let i = 0; i < cellCount; i++) {
      const nonZero =
        (safe > 0 ? 1 : 0) + (mines > 0 ? 1 : 0) + (walls > 0 ? 1 : 0);
      if (nonZero <= 1) break;
      const cell = board.cellData[i];
      if (cell.isWall) {
        model.encodeValue(BOARD_CELL_WALL, encoder);
        model.updateWeight(BOARD_CELL_WALL, -1);
        walls--;
      } else if (cell.isMine) {
        model.encodeValue(BOARD_CELL_MINE, encoder);
        model.updateWeight(BOARD_CELL_MINE, -1);
        mines--;
      } else {
        model.encodeValue(BOARD_CELL_SAFE, encoder);
        model.updateWeight(BOARD_CELL_SAFE, -1);
        safe--;
      }
    }
  }

  decodeValue(decoder: ArithmeticDecoder): KnownBoardState {
    const {width, height} = MineBoardCoder.dimensionCoder.decodeValue(decoder);
    const cellCount = width * height;
    let walls = MineBoardCoder.wallCountCoder.decodeValue(decoder) - 1;
    let mines = new MineCountCoder(width, height).decodeValue(decoder);
    let safe = cellCount - mines - walls;

    const cellData: KnownCell[] = new Array<KnownCell>(cellCount);
    const model = boardCellModel(safe, mines, walls);
    for (let i = 0; i < cellCount; i++) {
      const nonZero =
        (safe > 0 ? 1 : 0) + (mines > 0 ? 1 : 0) + (walls > 0 ? 1 : 0);
      if (nonZero <= 1) {
        const fill: KnownCell =
          walls > 0 ? {isMine: false, isWall: true} : {isMine: mines > 0};
        for (let j = i; j < cellCount; j++) {
          cellData[j] = {...fill};
        }
        break;
      }
      const symbol = model.decodeValue(decoder);
      if (symbol.getBit(0) === 0) {
        cellData[i] = {isMine: false};
        model.updateWeight(BOARD_CELL_SAFE, -1);
        safe--;
      } else if (symbol.getBit(1) === 0) {
        cellData[i] = {isMine: true};
        model.updateWeight(BOARD_CELL_MINE, -1);
        mines--;
      } else {
        cellData[i] = {isMine: false, isWall: true};
        model.updateWeight(BOARD_CELL_WALL, -1);
        walls--;
      }
    }
    return {width, height, cellData};
  }
}

/**
 * Prefixes a payload with a version index encoded via `BitExtendedCoder(2)` (3
 * bits total for versions `0..3`). To change a frozen wire format, append a new
 * coder to the array rather than mutating an existing version.
 */
export class VersionedCoder<T> implements ArithmeticValueCoder<T> {
  private static readonly versionCoder = new BitExtendedCoder(2);

  constructor(private readonly versions: ArithmeticValueCoder<T>[]) {
    assert(versions.length > 0, 'VersionedCoder requires at least one version');
  }

  encodeValue(value: T, encoder: ArithmeticEncoder): void {
    const version = this.versions.length - 1;
    VersionedCoder.versionCoder.encodeValue(version, encoder);
    this.versions[version].encodeValue(value, encoder);
  }

  decodeValue(decoder: ArithmeticDecoder): T {
    const version = VersionedCoder.versionCoder.decodeValue(decoder);
    assert(
      version >= 0 && version < this.versions.length,
      `Unsupported encoding version: ${version}`,
    );
    return this.versions[version].decodeValue(decoder);
  }
}

const MINE_BOARD_CODER = new VersionedCoder([new MineBoardCoder()]);

/**
 * Deterministic single + pair causal constraint tracker for invalid-board Pass
 * 2 number coding.
 */
interface CausalConstraint {
  cells: number[]; // sorted cell indices
  mines: number;
}

const MAX_PAIR_CONSTRAINTS = 64;
const MAX_PROP_ITERS = 10;

/**
 * Tracks deduced safe/mine states for the invalid-board Pass 2 fallback in
 * `ViewCoder`, running bounded Single + Pair propagation. Contradictions
 * increment `inconsistencies` instead of corrupting known state.
 */
class CausalConstraintTracker {
  readonly known: Int8Array; // -1 unknown, 0 safe/wall, 1 mine/flag
  private readonly constraints: CausalConstraint[] = [];
  inconsistencies = 0;

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {
    this.known = new Int8Array(width * height).fill(-1);
  }

  /**
   * Initializes `known` from a completed Pass 1 layout (walls/opened -> 0,
   * exposed mines/flags -> 1, unknowns -> -1).
   */
  preloadViewStates(cells: ViewCell[]): void {
    for (let i = 0; i < cells.length; i++) {
      const k = cells[i]?.kind;
      if (k === 'wall' || k === 'opened') this.known[i] = 0;
      else if (k === 'mine' || k === 'flag') this.known[i] = 1;
      else this.known[i] = -1;
    }
  }

  /**
   * Records an `opened` cell's revealed number when its safe state is already
   * loaded via `preloadViewStates()`, propagating Single + Pair rules.
   */
  revealOpenedNumber(x: number, y: number, adjacentMines: number): void {
    let rem = adjacentMines;
    const unk: number[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= this.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= this.width) continue;
        const ni = ny * this.width + nx;
        if (this.known[ni] === 1) rem--;
        else if (this.known[ni] === -1) unk.push(ni);
      }
    }
    if (rem < 0 || rem > unk.length) {
      this.inconsistencies++;
    } else if (unk.length > 0) {
      this.constraints.push({cells: unk, mines: rem});
    }
    this.propagate();
  }

  private setKnown(idx: number, val: 0 | 1): boolean {
    if (this.known[idx] === val) return false;
    if (this.known[idx] !== -1) {
      this.inconsistencies++;
      return false;
    }
    this.known[idx] = val;
    return true;
  }

  private propagate(): void {
    let changed = true;
    let iters = 0;
    while (changed && iters < MAX_PROP_ITERS) {
      changed = false;
      iters++;

      // 1. Simplify every active constraint and apply single-cell rules.
      for (let c = this.constraints.length - 1; c >= 0; c--) {
        const con = this.constraints[c];
        let write = 0;
        for (let r = 0; r < con.cells.length; r++) {
          const ci = con.cells[r];
          if (this.known[ci] === 1) {
            con.mines--;
          } else if (this.known[ci] === -1) {
            con.cells[write++] = ci;
          }
        }
        con.cells.length = write;
        if (write === 0) {
          if (con.mines !== 0) this.inconsistencies++;
          this.constraints.splice(c, 1);
        } else if (con.mines < 0 || con.mines > write) {
          this.inconsistencies++;
          this.constraints.splice(c, 1);
        } else if (con.mines === 0) {
          for (let k = 0; k < write; k++) {
            if (this.setKnown(con.cells[k], 0)) changed = true;
          }
          this.constraints.splice(c, 1);
        } else if (con.mines === write) {
          for (let k = 0; k < write; k++) {
            if (this.setKnown(con.cells[k], 1)) changed = true;
          }
          this.constraints.splice(c, 1);
        }
      }

      // 2. Pairwise overlapping-constraint deductions (bounded for speed).
      const len = this.constraints.length;
      if (len < 2 || len > MAX_PAIR_CONSTRAINTS) continue;
      for (let a = 0; a < len; a++) {
        const A = this.constraints[a];
        const aLast = A.cells[A.cells.length - 1];
        for (let b = a + 1; b < len; b++) {
          const B = this.constraints[b];
          if (aLast < B.cells[0] || B.cells[B.cells.length - 1] < A.cells[0]) {
            continue;
          }
          let ia = 0;
          let ib = 0;
          let shared = 0;
          const onlyA: number[] = [];
          const onlyB: number[] = [];
          while (ia < A.cells.length && ib < B.cells.length) {
            const ca = A.cells[ia];
            const cb = B.cells[ib];
            if (ca === cb) {
              shared++;
              ia++;
              ib++;
            } else if (ca < cb) {
              onlyA.push(ca);
              ia++;
            } else {
              onlyB.push(cb);
              ib++;
            }
          }
          if (shared === 0) continue;
          while (ia < A.cells.length) onlyA.push(A.cells[ia++]);
          while (ib < B.cells.length) onlyB.push(B.cells[ib++]);

          const diffAB = A.mines - B.mines;
          if (onlyA.length === 0 && onlyB.length === 0) {
            if (diffAB !== 0) this.inconsistencies++;
          } else if (diffAB > onlyA.length || -diffAB > onlyB.length) {
            this.inconsistencies++;
          } else if (diffAB === onlyA.length) {
            for (const ci of onlyA) {
              if (this.setKnown(ci, 1)) changed = true;
            }
            for (const ci of onlyB) {
              if (this.setKnown(ci, 0)) changed = true;
            }
          } else if (-diffAB === onlyB.length) {
            for (const ci of onlyB) {
              if (this.setKnown(ci, 1)) changed = true;
            }
            for (const ci of onlyA) {
              if (this.setKnown(ci, 0)) changed = true;
            }
          }
        }
      }
    }
  }

  /**
   * Returns the estimated mine probability for `idx`. Returns exact `0`/`1`
   * when deduced by propagation (callers soften when `inconsistentCount > 0`).
   */
  estimateMineProb(idx: number, basePMine: number): number {
    const k = this.known[idx];
    if (k !== -1) return k;
    let sum = 0;
    let count = 0;
    for (let c = 0; c < this.constraints.length; c++) {
      const con = this.constraints[c];
      // Sorted scan with early exit
      const len = con.cells.length;
      if (len === 0 || idx < con.cells[0] || idx > con.cells[len - 1]) continue;
      for (let j = 0; j < len; j++) {
        if (con.cells[j] === idx) {
          sum += con.mines / len;
          count++;
          break;
        }
        if (con.cells[j] > idx) break;
      }
    }
    if (count === 0) return basePMine;
    return Math.min(Math.max(sum / count, 0.005), 0.995);
  }
}

function isFixedViewCell(cell?: ViewCell): boolean {
  return cell?.kind === 'wall' || cell?.kind === 'mine';
}

function estimateMineProbWithMix(
  tracker: CausalConstraintTracker,
  idx: number,
  basePMine: number,
  inconsistentRate: number,
): number {
  const p = tracker.estimateMineProb(idx, basePMine);
  if (inconsistentRate <= 0) return p;
  const mixed = (1 - inconsistentRate) * p + inconsistentRate * basePMine;
  return Math.min(Math.max(mixed, 1e-3), 1 - 1e-3);
}

function computePass2ClueWeights(
  cells: ViewCell[],
  width: number,
  height: number,
  tracker: CausalConstraintTracker,
  x: number,
  y: number,
  basePMine: number,
  inconsistentRate: number,
): number[] {
  const dist = [1, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      const nIdx = ny * width + nx;
      if (cells[nIdx]?.kind === 'wall') continue;
      const pm = estimateMineProbWithMix(
        tracker,
        nIdx,
        basePMine,
        inconsistentRate,
      );
      for (let k = 8; k >= 0; k--) {
        dist[k] = dist[k] * (1 - pm) + (k > 0 ? dist[k - 1] * pm : 0);
      }
    }
  }
  if (inconsistentRate > 0) {
    const uniform = 1 / 9;
    for (let k = 0; k <= 8; k++) {
      dist[k] = Math.max(
        (1 - inconsistentRate) * dist[k] + inconsistentRate * uniform,
        1e-5,
      );
    }
  }
  return dist;
}

function encodeClue(
  clue: number,
  weights: number[],
  lo: number,
  hi: number,
  encoder: ArithmeticEncoder,
): void {
  if (lo >= hi) return;
  const mid = (lo + hi) >> 1;
  let leftSum = 0;
  for (let k = lo; k <= mid; k++) leftSum += weights[k];
  let rightSum = 0;
  for (let k = mid + 1; k <= hi; k++) rightSum += weights[k];
  const total = leftSum + rightSum;
  const pLeft = total === 0 ? 0.5 : leftSum / total;
  if (clue <= mid) {
    encoder.encodeBit(pLeft, 0);
    encodeClue(clue, weights, lo, mid, encoder);
  } else {
    encoder.encodeBit(pLeft, 1);
    encodeClue(clue, weights, mid + 1, hi, encoder);
  }
}

function decodeClue(
  weights: number[],
  lo: number,
  hi: number,
  decoder: ArithmeticDecoder,
): number {
  if (lo >= hi) return lo;
  const mid = (lo + hi) >> 1;
  let leftSum = 0;
  for (let k = lo; k <= mid; k++) leftSum += weights[k];
  let rightSum = 0;
  for (let k = mid + 1; k <= hi; k++) rightSum += weights[k];
  const total = leftSum + rightSum;
  const pLeft = total === 0 ? 0.5 : leftSum / total;
  if (!decoder.decodeBit(pLeft)) {
    return decodeClue(weights, lo, mid, decoder);
  }
  return decodeClue(weights, mid + 1, hi, decoder);
}

// Per-pattern logit shifts for `2p+FM` Pass 1 (`CLOSED` vs `EXPLORED`, then
// `OPENED` vs `FLAGGED` given `EXPLORED`), keyed by the 4-bit causal mask
// (W, N, NW, NE) and stratified by `flagRatio` (< 0.15, 0.15–0.75, >= 0.75).
// Fitted on Expert no-guess boards with smoothed priors for rare buckets.
const P1_EXP_NO_FLAG: readonly number[] = [
  -3.1, 1.0, 0.4, 1.5, -0.4, 0.1, 0.6, 2.1, -1.0, 1.4, 1.5, 1.8, 1.0, 1.7, 1.5,
  2.3,
];
const P1_EXP_PARTIAL_FLAG: readonly number[] = [
  -3.8, 1.4, 0.0, 2.5, -3.1, -0.5, -2.8, 3.1, -2.1, 1.6, 1.7, 3.7, -1.3, 0.7,
  0.5, 4.2,
];
const P1_EXP_FULL_FLAG: readonly number[] = [
  -4.3, 1.2, -1.0, 2.5, -4.1, -1.3, -3.3, 2.7, -2.9, 1.3, 1.3, 3.5, -2.4, 0.0,
  -0.3, 4.4,
];
const P1_FLG_PARTIAL_FLAG: readonly number[] = [
  -0.2, 0.0, 0.0, 0.0, 0.1, 0.9, 0.1, 0.4, 0.6, 0.7, 0.2, 0.8, 0.0, 0.7, 0.7,
  -0.1,
];
const P1_FLG_FULL_FLAG: readonly number[] = [
  0.8, 0.2, 0.0, 0.0, 0.0, 1.1, 0.5, 0.6, 1.4, 0.9, 0.3, 1.3, 0.5, 1.2, 1.1,
  -0.2,
];

function computeFlagRatio(
  playable: number,
  remMines: number,
  opened: number,
  flags: number,
): number {
  if (remMines === 0) return 1.0;
  if (playable === remMines || opened === 0) return 0.0;
  return flags / remMines / (opened / (playable - remMines));
}

/**
 * Smoothly dampens Pass 1's spatial-clustering shift as unflagged mines make up
 * a larger fraction of the remaining closed cells. Empirically, `1 - mineFrac²`
 * tracks the optimal per-bin scale within ~0.0–0.6 bits across `u ∈ [0.4, 1.0]`
 * (and prevents won no-flag boards from paying a ~135-bit clustering penalty).
 */
function computePass1ExpScale(
  playable: number,
  remMines: number,
  opened: number,
  flags: number,
): number {
  const closedCount = playable - opened - flags;
  if (closedCount <= 0) return 1.0;
  const unflaggedMines = Math.max(remMines - flags, 0);
  const mineFrac = Math.min(unflaggedMines / closedCount, 1.0);
  return 1.0 - mineFrac * mineFrac;
}

function selectPass1Tables(flagRatio: number): {
  dExp: readonly number[];
  dFlg: readonly number[];
} {
  return {
    dExp:
      flagRatio < 0.15
        ? P1_EXP_NO_FLAG
        : flagRatio >= 0.75
          ? P1_EXP_FULL_FLAG
          : P1_EXP_PARTIAL_FLAG,
    dFlg: flagRatio >= 0.75 ? P1_FLG_FULL_FLAG : P1_FLG_PARTIAL_FLAG,
  };
}

function computePass2Priors(
  playable: number,
  remMines: number,
  opened: number,
  flags: number,
  inconsistentCount: number,
): {baseClose: number; inconsistentRate: number} {
  const closedCount = Math.max(playable - opened - flags, 0);
  const baseClose =
    closedCount === 0
      ? 0.5
      : Math.min(
          Math.max(Math.max(remMines - flags, 0) / closedCount, 0.01),
          0.99,
        );
  const inconsistentRate =
    inconsistentCount === 0
      ? 0
      : Math.min(inconsistentCount / Math.max(opened, 1), 1);
  return {baseClose, inconsistentRate};
}

function encodeSubsetBits(
  items: number[],
  isSelected: (idx: number) => boolean,
  totalSelected: number,
  encoder: ArithmeticEncoder,
): void {
  let onesLeft = totalSelected;
  let rem = items.length;
  for (let k = 0; k < items.length; k++) {
    if (onesLeft <= 0 || onesLeft >= rem) break;
    const hit = isSelected(items[k]);
    encoder.encodeBit(1 - onesLeft / rem, hit ? 1 : 0);
    if (hit) onesLeft--;
    rem--;
  }
}

function decodeSubsetBits(
  items: number[],
  totalSelected: number,
  decoder: ArithmeticDecoder,
): Uint8Array {
  const out = new Uint8Array(items.length);
  let onesLeft = totalSelected;
  let rem = items.length;
  for (let k = 0; k < items.length; k++) {
    if (onesLeft <= 0) break;
    if (onesLeft >= rem) {
      for (let j = k; j < items.length; j++) out[j] = 1;
      break;
    }
    const hit = decoder.decodeBit(1 - onesLeft / rem);
    if (hit) {
      out[k] = 1;
      onesLeft--;
    }
    rem--;
  }
  return out;
}

const SAMPLE_BOARD_TIMEOUT_MS = 150;

/**
 * Attempts to sample a valid frontier-only minefield for `view`, ignoring all
 * flags. Returns a `0/1` array (`1` = sample mine on a frontier `unknown` or
 * `flag` cell; `0` = safe or interior), or `undefined` if revealed numbers are
 * invalid, exceed `remMines`, or sampling times out.
 */
function sampleFrontierMines(
  view: ViewBoardState,
  remMines: number,
): Uint8Array | undefined {
  const {width, height} = view;
  const cellCount = width * height;
  if (remMines < 0) return undefined;

  let hasOpened = false;
  let hasClosedOrFlag = false;
  for (let i = 0; i < cellCount; i++) {
    const c = view.cells[i];
    if (c?.kind === 'opened') {
      if (c.adjacentMines < 0 || c.adjacentMines > 8) return undefined;
      hasOpened = true;
    } else if (!isFixedViewCell(c)) {
      hasClosedOrFlag = true;
    }
  }

  const verifyMatches = (fm: Uint8Array): boolean => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = view.cells[y * width + x];
        if (c?.kind !== 'opened') continue;
        let adj = 0;
        for (const [dx, dy] of ALL_OFFSETS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const ni = ny * width + nx;
          if (view.cells[ni]?.kind === 'mine' || fm[ni] === 1) adj++;
        }
        if (adj !== c.adjacentMines) return false;
      }
    }
    return true;
  };

  if (!hasOpened || !hasClosedOrFlag) {
    const empty = new Uint8Array(cellCount);
    return verifyMatches(empty) ? empty : undefined;
  }

  const trySample = (mineCount?: number): Uint8Array | undefined => {
    const wasmCells: Cell[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = view.cells[y * width + x] ?? {kind: 'unknown'};
        const pt = new Point(x, y);
        if (c.kind === 'wall') wasmCells.push(Cell.wall(pt));
        else if (c.kind === 'mine') wasmCells.push(Cell.mine(pt));
        else if (c.kind === 'opened') {
          wasmCells.push(Cell.opened(pt, c.adjacentMines));
        } else {
          wasmCells.push(Cell.unknown(pt));
        }
      }
    }
    let field: MineField | undefined;
    let board: ReturnType<MineField['sample_board_with_timeout']> | undefined;
    try {
      field = MineField.from_cells(
        new Dimensions(width, height),
        mineCount,
        wasmCells,
      );
      let seed = 0x5f3759df;
      board = field.sample_board_with_timeout(
        SAMPLE_BOARD_TIMEOUT_MS,
        (byteCount: number) => {
          const buf = new Uint8Array(byteCount);
          for (let i = 0; i < buf.length; i++) {
            seed ^= seed << 13;
            seed ^= seed >>> 17;
            seed ^= seed << 5;
            buf[i] = seed & 0xff;
          }
          return buf;
        },
      );
      const mineMap = board.mine_map();
      const fm = new Uint8Array(cellCount);
      let closedFrontierMines = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          if (mineMap[i] === 0) continue;
          const kind = view.cells[i]?.kind;
          if (kind === 'wall' || kind === 'mine' || kind === 'opened') continue;
          const onFrontier = hasMatchingNeighbor(
            width,
            height,
            x,
            y,
            ni => view.cells[ni]?.kind === 'opened',
            ALL_OFFSETS,
          );
          if (onFrontier) {
            fm[i] = 1;
            if (kind !== 'flag') closedFrontierMines++;
          }
        }
      }
      if (closedFrontierMines > remMines) return undefined;
      return verifyMatches(fm) ? fm : undefined;
    } catch {
      return undefined;
    } finally {
      board?.free();
      field?.free();
    }
  };

  return trySample(undefined) ?? trySample(remMines);
}

/**
 * Encodes a visible-only board snapshot (`v=`) using a unified Pass 1 followed
 * by either:
 *
 * - **Mode `1` (2p+FM, valid ignoring flags):** a sampled frontier-only mine
 *   assignment plus smooth `wrongFlags` coding (so mis-clicked flags never leak
 *   their location via a huge URL jump).
 * - **Mode `0` (invalid fallback):** `inconsistentCount` + row-major revealed
 *   numbers conditioned on all 8 neighbors via `CausalConstraintTracker`.
 *
 * V0-frozen: changing Pass 1 tables, `computePass1ExpScale`, or Pass 2 priors
 * breaks existing `v=` URLs.
 */
class ViewCoder implements ArithmeticValueCoder<ViewBoardState> {
  private readonly dimensionCoder = new DimensionCoder();
  private static readonly countCoder = new BitExtendedCoder(0);

  encodeValue(value: ViewBoardState, encoder: ArithmeticEncoder): void {
    const {width, height} = value;
    const cellCount = width * height;
    let walls = 0;
    let exposedMines = 0;
    for (let i = 0; i < cellCount; i++) {
      const kind = value.cells[i]?.kind;
      if (kind === 'wall') walls++;
      else if (kind === 'mine') exposedMines++;
    }
    const playable = cellCount - walls - exposedMines;
    const remMines = Math.max(value.mineCount - exposedMines, 0);

    // 1. Encode counts up front; walls and exposed mines are folded into Pass 1.
    this.dimensionCoder.encodeValue({width, height}, encoder);
    ViewCoder.countCoder.encodeValue(walls + 1, encoder);
    ViewCoder.countCoder.encodeValue(exposedMines + 1, encoder);
    new MineCountCoder(width, height).encodeValue(value.mineCount, encoder);

    // 2. Shared Pass 1: encode {wall, exposed mine, closed, opened, flagged}.
    const {opened, flags} = this.encodePass1(
      value.cells,
      width,
      height,
      playable,
      walls,
      exposedMines,
      remMines,
      encoder,
    );

    // 3. Pass 2 mode bit: 2p+FM for valid boards (ignoring flags), otherwise
    //    encode revealed numbers knowing all 8 neighbors' states.
    const frontierMines = sampleFrontierMines(value, remMines);
    const useFrontierMines = frontierMines !== undefined;
    encoder.encodeBit(0.5, useFrontierMines ? 1 : 0);

    if (useFrontierMines) {
      this.encodeFrontierPass2(
        value.cells,
        width,
        height,
        remMines,
        flags,
        frontierMines,
        encoder,
      );
    } else {
      this.encodeNumbersPass2(
        value.cells,
        width,
        height,
        playable,
        remMines,
        opened,
        flags,
        encoder,
      );
    }
  }

  decodeValue(decoder: ArithmeticDecoder): ViewBoardState {
    const {width, height} = this.dimensionCoder.decodeValue(decoder);
    const cellCount = width * height;

    const walls = ViewCoder.countCoder.decodeValue(decoder) - 1;
    const exposedMines = ViewCoder.countCoder.decodeValue(decoder) - 1;
    const mineCount = new MineCountCoder(width, height).decodeValue(decoder);
    const playable = cellCount - walls - exposedMines;
    const remMines = Math.max(mineCount - exposedMines, 0);

    const {cells, opened, flags} = this.decodePass1(
      width,
      height,
      playable,
      walls,
      exposedMines,
      remMines,
      decoder,
    );

    const useFrontierMines = decoder.decodeBit(0.5) === 1;
    if (useFrontierMines) {
      this.decodeFrontierPass2(cells, width, height, remMines, flags, decoder);
    } else {
      this.decodeNumbersPass2(
        cells,
        width,
        height,
        playable,
        remMines,
        opened,
        flags,
        decoder,
      );
    }
    return {width, height, mineCount, cells};
  }

  private encodePass1(
    cells: ViewCell[],
    width: number,
    height: number,
    playable: number,
    walls: number,
    exposedMines: number,
    remMines: number,
    encoder: ArithmeticEncoder,
  ): {opened: number; flags: number} {
    let remOpened = 0;
    let remFlags = 0;
    for (let i = 0; i < width * height; i++) {
      const k = cells[i]?.kind;
      if (k === 'opened') remOpened++;
      else if (k === 'flag') remFlags++;
    }
    const opened = remOpened;
    const flags = remFlags;
    const initFlagRatio = computeFlagRatio(
      playable,
      remMines,
      remOpened,
      remFlags,
    );
    const expScale = computePass1ExpScale(playable, remMines, opened, flags);
    const {dExp, dFlg} = selectPass1Tables(initFlagRatio);

    new NumberCoder(playable + 1).encodeValue(remOpened, encoder);
    makeFlagCountCoder(remMines).encodeValue(remFlags, encoder);

    let remPlayable = playable;
    let remExposedMines = exposedMines;
    let remWalls = walls;
    const kindModel = boardCellModel(remPlayable, remExposedMines, remWalls);
    let idx = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, idx++) {
        const cell = cells[idx] ?? {kind: 'unknown'};
        const nonZero =
          (remPlayable > 0 ? 1 : 0) +
          (remExposedMines > 0 ? 1 : 0) +
          (remWalls > 0 ? 1 : 0);
        if (nonZero > 1) {
          if (cell.kind === 'wall') {
            kindModel.encodeValue(BOARD_CELL_WALL, encoder);
            kindModel.updateWeight(BOARD_CELL_WALL, -1);
            remWalls--;
            continue;
          } else if (cell.kind === 'mine') {
            kindModel.encodeValue(BOARD_CELL_MINE, encoder);
            kindModel.updateWeight(BOARD_CELL_MINE, -1);
            remExposedMines--;
            continue;
          } else {
            kindModel.encodeValue(BOARD_CELL_SAFE, encoder);
            kindModel.updateWeight(BOARD_CELL_SAFE, -1);
            remPlayable--;
          }
        } else if (remWalls > 0) {
          remWalls--;
          continue;
        } else if (remExposedMines > 0) {
          remExposedMines--;
          continue;
        } else {
          remPlayable--;
        }

        const remCells = remPlayable + 1;
        const remExp = remOpened + remFlags;
        const isClosed = cell.kind !== 'opened' && cell.kind !== 'flag';
        if (remExp > 0 && remExp < remCells) {
          const em = computeExploredMask(width, height, x, y, ni => {
            const k = cells[ni]?.kind;
            return k === 'opened' || k === 'flag' || k === 'mine';
          });
          const pExp = shiftLogit(remExp / remCells, expScale * dExp[em]);
          encoder.encodeBit(1 - pExp, isClosed ? 0 : 1);
        }
        if (!isClosed) {
          const isFlag = cell.kind === 'flag';
          if (remOpened > 0 && remFlags > 0) {
            const em = computeExploredMask(width, height, x, y, ni => {
              const k = cells[ni]?.kind;
              return k === 'opened' || k === 'flag' || k === 'mine';
            });
            const pFlag = shiftLogit(remFlags / remExp, dFlg[em]);
            encoder.encodeBit(1 - pFlag, isFlag ? 1 : 0);
          }
          if (isFlag) remFlags--;
          else remOpened--;
        }
      }
    }
    return {opened, flags};
  }

  private decodePass1(
    width: number,
    height: number,
    playable: number,
    walls: number,
    exposedMines: number,
    remMines: number,
    decoder: ArithmeticDecoder,
  ): {cells: ViewCell[]; opened: number; flags: number} {
    let remOpened = new NumberCoder(playable + 1).decodeValue(decoder);
    let remFlags = makeFlagCountCoder(remMines).decodeValue(decoder);
    const opened = remOpened;
    const flags = remFlags;
    const initFlagRatio = computeFlagRatio(
      playable,
      remMines,
      remOpened,
      remFlags,
    );
    const expScale = computePass1ExpScale(playable, remMines, opened, flags);
    const {dExp, dFlg} = selectPass1Tables(initFlagRatio);

    const cells: ViewCell[] = new Array<ViewCell>(width * height);
    let remPlayable = playable;
    let remExposedMines = exposedMines;
    let remWalls = walls;
    const kindModel = boardCellModel(remPlayable, remExposedMines, remWalls);
    let idx = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, idx++) {
        const nonZero =
          (remPlayable > 0 ? 1 : 0) +
          (remExposedMines > 0 ? 1 : 0) +
          (remWalls > 0 ? 1 : 0);
        if (nonZero > 1) {
          const sym = kindModel.decodeValue(decoder);
          if (sym.getBit(0) === 0) {
            kindModel.updateWeight(BOARD_CELL_SAFE, -1);
            remPlayable--;
          } else if (sym.getBit(1) === 0) {
            kindModel.updateWeight(BOARD_CELL_MINE, -1);
            remExposedMines--;
            cells[idx] = {kind: 'mine'};
            continue;
          } else {
            kindModel.updateWeight(BOARD_CELL_WALL, -1);
            remWalls--;
            cells[idx] = {kind: 'wall'};
            continue;
          }
        } else if (remWalls > 0) {
          remWalls--;
          cells[idx] = {kind: 'wall'};
          continue;
        } else if (remExposedMines > 0) {
          remExposedMines--;
          cells[idx] = {kind: 'mine'};
          continue;
        } else {
          remPlayable--;
        }

        const remCells = remPlayable + 1;
        const remExp = remOpened + remFlags;
        let isClosed: boolean;
        if (remExp === 0) {
          isClosed = true;
        } else if (remExp === remCells) {
          isClosed = false;
        } else {
          const em = computeExploredMask(width, height, x, y, ni => {
            const k = cells[ni]?.kind;
            return k === 'opened' || k === 'flag' || k === 'mine';
          });
          const pExp = shiftLogit(remExp / remCells, expScale * dExp[em]);
          isClosed = !decoder.decodeBit(1 - pExp);
        }

        if (isClosed) {
          cells[idx] = {kind: 'unknown'};
        } else {
          let isFlag: boolean;
          if (remOpened === 0) {
            isFlag = true;
          } else if (remFlags === 0) {
            isFlag = false;
          } else {
            const em = computeExploredMask(width, height, x, y, ni => {
              const k = cells[ni]?.kind;
              return k === 'opened' || k === 'flag' || k === 'mine';
            });
            const pFlag = shiftLogit(remFlags / remExp, dFlg[em]);
            isFlag = decoder.decodeBit(1 - pFlag) === 1;
          }
          if (isFlag) {
            cells[idx] = {kind: 'flag'};
            remFlags--;
          } else {
            cells[idx] = {kind: 'opened', adjacentMines: 0};
            remOpened--;
          }
        }
      }
    }
    return {cells, opened, flags};
  }

  private encodeFrontierPass2(
    cells: ViewCell[],
    width: number,
    height: number,
    remMines: number,
    flags: number,
    sampleMines: Uint8Array,
    encoder: ArithmeticEncoder,
  ): void {
    const closedFrontier: number[] = [];
    const flagged: number[] = [];
    let mF = 0;
    let wrongFlags = 0;
    let i = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const k = cells[i]?.kind;
        if (k === 'flag') {
          flagged.push(i);
          if (sampleMines[i] === 0) wrongFlags++;
        } else if (k !== 'wall' && k !== 'mine' && k !== 'opened') {
          const onFrontier = hasMatchingNeighbor(
            width,
            height,
            x,
            y,
            ni => cells[ni]?.kind === 'opened',
            ALL_OFFSETS,
          );
          if (onFrontier) {
            closedFrontier.push(i);
            if (sampleMines[i] === 1) mF++;
          }
        }
      }
    }

    new NumberCoder(Math.min(closedFrontier.length, remMines) + 1).encodeValue(
      mF,
      encoder,
    );
    encodeSubsetBits(closedFrontier, ci => sampleMines[ci] === 1, mF, encoder);

    if (flags > 0) {
      ViewCoder.countCoder.encodeValue(wrongFlags + 1, encoder);
      encodeSubsetBits(
        flagged,
        fi => sampleMines[fi] === 0,
        wrongFlags,
        encoder,
      );
    }
  }

  private decodeFrontierPass2(
    cells: ViewCell[],
    width: number,
    height: number,
    remMines: number,
    flags: number,
    decoder: ArithmeticDecoder,
  ): void {
    const closedFrontier: number[] = [];
    const flagged: number[] = [];
    let i = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const k = cells[i].kind;
        if (k === 'flag') {
          flagged.push(i);
        } else if (k === 'unknown') {
          const onFrontier = hasMatchingNeighbor(
            width,
            height,
            x,
            y,
            ni => cells[ni].kind === 'opened',
            ALL_OFFSETS,
          );
          if (onFrontier) closedFrontier.push(i);
        }
      }
    }

    const mF = new NumberCoder(
      Math.min(closedFrontier.length, remMines) + 1,
    ).decodeValue(decoder);
    const frontierBits = decodeSubsetBits(closedFrontier, mF, decoder);
    const sampleMines = new Uint8Array(width * height);
    for (let k = 0; k < closedFrontier.length; k++) {
      if (frontierBits[k] === 1) sampleMines[closedFrontier[k]] = 1;
    }

    if (flags > 0) {
      const wrongFlags = ViewCoder.countCoder.decodeValue(decoder) - 1;
      const wrongBits = decodeSubsetBits(flagged, wrongFlags, decoder);
      for (let k = 0; k < flagged.length; k++) {
        if (wrongBits[k] === 0) sampleMines[flagged[k]] = 1;
      }
    }

    i = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        if (cells[i].kind !== 'opened') continue;
        let adj = 0;
        for (const [dx, dy] of ALL_OFFSETS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const ni = ny * width + nx;
          if (cells[ni].kind === 'mine' || sampleMines[ni] === 1) adj++;
        }
        cells[i] = {kind: 'opened', adjacentMines: adj};
      }
    }
  }

  private encodeNumbersPass2(
    cells: ViewCell[],
    width: number,
    height: number,
    playable: number,
    remMines: number,
    opened: number,
    flags: number,
    encoder: ArithmeticEncoder,
  ): void {
    const check = new CausalConstraintTracker(width, height);
    check.preloadViewStates(cells);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = cells[y * width + x];
        if (c?.kind === 'opened') {
          check.revealOpenedNumber(x, y, c.adjacentMines);
        }
      }
    }
    const inconsistentCount = check.inconsistencies;
    ViewCoder.countCoder.encodeValue(inconsistentCount + 1, encoder);

    const {baseClose, inconsistentRate} = computePass2Priors(
      playable,
      remMines,
      opened,
      flags,
      inconsistentCount,
    );

    const tracker = new CausalConstraintTracker(width, height);
    tracker.preloadViewStates(cells);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = cells[y * width + x];
        if (c?.kind !== 'opened') continue;
        const weights = computePass2ClueWeights(
          cells,
          width,
          height,
          tracker,
          x,
          y,
          baseClose,
          inconsistentRate,
        );
        encodeClue(c.adjacentMines, weights, 0, 8, encoder);
        tracker.revealOpenedNumber(x, y, c.adjacentMines);
      }
    }
  }

  private decodeNumbersPass2(
    cells: ViewCell[],
    width: number,
    height: number,
    playable: number,
    remMines: number,
    opened: number,
    flags: number,
    decoder: ArithmeticDecoder,
  ): void {
    const inconsistentCount = ViewCoder.countCoder.decodeValue(decoder) - 1;
    const {baseClose, inconsistentRate} = computePass2Priors(
      playable,
      remMines,
      opened,
      flags,
      inconsistentCount,
    );

    const tracker = new CausalConstraintTracker(width, height);
    tracker.preloadViewStates(cells);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (cells[idx].kind !== 'opened') continue;
        const weights = computePass2ClueWeights(
          cells,
          width,
          height,
          tracker,
          x,
          y,
          baseClose,
          inconsistentRate,
        );
        const adjacentMines = decodeClue(weights, 0, 8, decoder);
        cells[idx] = {kind: 'opened', adjacentMines};
        tracker.revealOpenedNumber(x, y, adjacentMines);
      }
    }
  }
}

const VIEW_CODER = new VersionedCoder([new ViewCoder()]);

interface Dimension {
  width: number;
  height: number;
}

function encodeOpenState(
  state: OpenState,
  pOpen: number,
  pFlag: number,
  encoder: ArithmeticEncoder,
) {
  const isClosed = state === OpenState.CLOSED;
  // closed:   0b0
  // open:    0b01
  // flagged: 0b11
  encoder.encodeBit(Math.max(1.0 - pOpen - pFlag, 0.0), isClosed ? 0 : 1);
  if (!isClosed) {
    encoder.encodeBit(
      pOpen / (pOpen + pFlag),
      state === OpenState.FLAGGED ? 1 : 0,
    );
  }
}
function decodeOpenState(
  pOpen: number,
  pFlag: number,
  decoder: ArithmeticDecoder,
): OpenState {
  const isClosed = !decoder.decodeBit(Math.max(1.0 - pOpen - pFlag, 0.0));
  if (isClosed) {
    return OpenState.CLOSED;
  }
  return decoder.decodeBit(pOpen / (pOpen + pFlag))
    ? OpenState.FLAGGED
    : OpenState.OPENED;
}

interface MineTally {
  /** The number of flagged cells remaining */
  flags: number;

  /** The number of open cells remaining */
  opened: number;

  /**
   * The number of 'wrong flag' (i.e. a non-mine with a flag) remaining. This is
   * typically zero, or very small, except for crazy cases where someone just
   * spammed flags in a game.
   */
  wrongFlags: number;

  /**
   * The number of open mines remaining. This is zero for an in-progress game,
   * but could be one for a finished failed game. For display purposes, someone
   * might create a board with more, but it wouldn't be playable by standard
   * rules. (Maybe we invent a game that allows a certain number of wrong
   * guesses? 🤔)
   */
  openMines: number;

  /** The number or mines remaining */
  mines: number;

  /** The number of cells remaining */
  cells: number;

  /**
   * The number of cells that are closed or flagged, but part of a zero-group.
   * This would never happen in a real game, but could be set up for a
   * non-playable custom display. Or for a game that doesn't automatically open
   * up zero-groups.
   */
  closedInOpenGroup: number;
}

function updateTally(
  tally: MineTally,
  isMine: boolean,
  openState: OpenState,
  isOpenGroup: boolean,
  count: number,
) {
  const isFlag = openState === OpenState.FLAGGED;
  const isOpen = openState === OpenState.OPENED;

  tally.cells += count;
  if (isFlag) {
    tally.flags += count;
    if (isOpenGroup) tally.closedInOpenGroup += count;
  } else if (isOpen) {
    tally.opened += count;
  } else if (isOpenGroup) {
    tally.closedInOpenGroup += count;
  }
  if (isMine) {
    tally.mines += count;
    if (isOpen) tally.openMines += count;
  } else {
    if (isFlag) tally.wrongFlags += count;
  }
}

/** Causal neighbor offsets matching the 4-bit `exploredMask` (W, N, NW, NE). */
const CAUSAL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0], // bit 0: W
  [0, -1], // bit 1: N
  [-1, -1], // bit 2: NW
  [1, -1], // bit 3: NE
];

/** All 8 surrounding neighbor offsets (causal 4 plus E, SW, S, SE). */
const ALL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  ...CAUSAL_OFFSETS,
  [1, 0], // E
  [-1, 1], // SW
  [0, 1], // S
  [1, 1], // SE
];

/**
 * Returns true if any in-bounds neighbor in `offsets` satisfies `predicate`.
 * Defaults to `CAUSAL_OFFSETS` (W, N, NW, NE) so row-major decoders only
 * inspect already-decoded cells; callers with full minefield knowledge may pass
 * `ALL_OFFSETS`.
 */
function hasMatchingNeighbor(
  width: number,
  height: number,
  x: number,
  y: number,
  predicate: (index: number) => boolean,
  offsets: ReadonlyArray<readonly [number, number]> = CAUSAL_OFFSETS,
): boolean {
  for (const [dx, dy] of offsets) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
    if (predicate(ny * width + nx)) return true;
  }
  return false;
}

/**
 * Returns a 4-bit mask of previously decoded neighbors satisfying `isExplored`.
 * Out-of-bounds cells remain `0`. Bit layout: bit 0 = W, bit 1 = N, bit 2 = NW,
 * bit 3 = NE.
 */
function computeExploredMask(
  width: number,
  height: number,
  x: number,
  y: number,
  isExplored: (index: number) => boolean,
): number {
  let mask = 0;
  for (let b = 0; b < 4; b++) {
    const [dx, dy] = CAUSAL_OFFSETS[b];
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
    if (isExplored(ny * width + nx)) mask |= 1 << b;
  }
  return mask;
}

/** Labels 8-connected zero-mine components; `-1` marks non-zero cells. */
function computeZeroComponents(
  width: number,
  height: number,
  isZeroMine: boolean[],
): {compId: Int32Array; compCount: number} {
  const compId = new Int32Array(width * height).fill(-1);
  let compCount = 0;
  const stack: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x;
      if (!isZeroMine[start] || compId[start] !== -1) continue;
      const id = compCount++;
      compId[start] = id;
      stack.push(start);
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const cx = cur % width;
        const cy = (cur - cx) / width;
        for (const [dx, dy] of ALL_OFFSETS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const ni = ny * width + nx;
          if (isZeroMine[ni] && compId[ni] === -1) {
            compId[ni] = id;
            stack.push(ni);
          }
        }
      }
    }
  }
  return {compId, compCount};
}

// Per-pattern logit shifts keyed by the 4-bit explored mask (W, N, NW, NE),
// stratified by initial `flagRatio` (< 0.15, 0.15–0.75, >= 0.75). Fitted on
// Expert no-guess boards across no-flag, partial-flag, and full-flag play,
// with smoothed priors for rare flagged patterns (masks 2, 3, and 12).
const SAFE_LOGIT_NO_FLAG: readonly number[] = [
  -3.5, 1.4, 0.5, 3.1, -0.2, 0.7, 1.4, 5.4, -0.7, 3.4, 2.1, 4.3, 2.4, 4.5, 2.4,
  5.5,
];
const SAFE_LOGIT_PARTIAL_FLAG: readonly number[] = [
  -3.9, 1.5, 0.5, 3.0, -3.1, -0.3, -2.9, 3.4, -1.6, 3.3, 1.6, 4.3, -0.6, 1.3,
  0.5, 4.7,
];
const SAFE_LOGIT_FULL_FLAG: readonly number[] = [
  -4.6, 1.0, -0.5, 3.0, -5.4, -1.4, -3.6, 2.2, -2.8, 2.0, 1.0, 4.1, -1.5, -0.4,
  -0.6, 3.9,
];
const MINE_LOGIT_PARTIAL_FLAG: readonly number[] = [
  -3.6, 0.6, 0.0, 2.0, -2.7, -0.5, -3.2, 2.1, -1.5, 1.4, 1.1, 3.0, -1.0, 0.4,
  0.3, 2.8,
];
const MINE_LOGIT_FULL_FLAG: readonly number[] = [
  -3.7, 1.1, 0.0, 2.5, -2.6, -1.1, -3.5, 3.0, -2.0, 2.3, 1.2, 4.6, -0.7, -0.4,
  -0.1, 4.0,
];

const SHIFT_PROB_MIN = 1e-6;
const SHIFT_PROB_MAX = 1 - SHIFT_PROB_MIN;

/**
 * Applies a logit-space shift `delta` to `p`. Strictly preserves `0` and `1`
 * and keeps all other probabilities strictly in `(0, 1)` with headroom for the
 * arithmetic coder's integer range splitting.
 */
function shiftLogit(p: number, delta: number): number {
  if (p <= 0 || p >= 1) return p;
  const z = Math.log(p / (1 - p)) + delta;
  let shifted: number;
  if (z >= 0) {
    const e = Math.exp(-z);
    shifted = 1 / (1 + e);
  } else {
    const e = Math.exp(z);
    shifted = e / (1 + e);
  }
  return Math.min(SHIFT_PROB_MAX, Math.max(SHIFT_PROB_MIN, shifted));
}

function pOpenState(
  exploredMask: number,
  isMine: boolean,
  isInOpenGroup: boolean,
  tally: MineTally,
  flagRatio: number,
  forceClosed = false,
): {pOpen: number; pFlag: number} {
  trace('[pOpenState] %o', {
    exploredMask,
    isMine,
    isInOpenGroup,
    tally,
    flagRatio,
    forceClosed,
  });
  const openCellsRemaining = tally.opened - tally.openMines;
  const nonMineCellsRemaining = tally.cells - tally.mines;

  // The raw probabilities that the current cell is open or flagged. This
  // does not yet consider the neighbor's status, or the board state
  let pOpen = isMine
    ? tally.openMines / tally.mines
    : openCellsRemaining / nonMineCellsRemaining;
  let pFlag = isMine
    ? (tally.flags - tally.wrongFlags) / tally.mines
    : tally.wrongFlags / nonMineCellsRemaining;

  if (pOpen === 1 || pFlag === 1 || (pOpen === 0 && pFlag === 0)) {
    // got a guaranteed cell
    return {pOpen, pFlag};
  } else if (forceClosed) {
    // Zero-mine cell belonging to a component with a closed/flagged neighbor
    // while closedInOpenGroup === 0: cannot be OPENED (may still be a wrong flag).
    return {pOpen: 0, pFlag};
  } else if (isInOpenGroup) {
    if (tally.closedInOpenGroup === 0) {
      return {pOpen: 1, pFlag: 0};
    }
    // Part of an "open group" on a non-standard board with unexpanded zeros.
    // Clamp in case closedInOpenGroup initially counted an E/SW/S/SE cell.
    const estClosed = Math.min(
      tally.closedInOpenGroup,
      Math.max(nonMineCellsRemaining - 1, 0),
    );
    let pOpenOG =
      openCellsRemaining === 0
        ? 0
        : (nonMineCellsRemaining - estClosed) / nonMineCellsRemaining;
    let pFlagOG =
      tally.wrongFlags === 0
        ? 0
        : Math.min(tally.wrongFlags, Math.max(estClosed, 1) / 2) /
          nonMineCellsRemaining;
    if (tally.wrongFlags > 0 && pOpenOG + pFlagOG >= 1) {
      const closedRem =
        nonMineCellsRemaining - openCellsRemaining - tally.wrongFlags;
      if (closedRem > 0) {
        const scale =
          (openCellsRemaining + tally.wrongFlags) /
          nonMineCellsRemaining /
          (pOpenOG + pFlagOG);
        pOpenOG *= scale;
        pFlagOG *= scale;
      } else {
        pFlagOG = 1 - pOpenOG;
      }
    }
    return {pOpen: pOpenOG, pFlag: pFlagOG};
  } else {
    const delta = isMine
      ? (flagRatio >= 0.75 ? MINE_LOGIT_FULL_FLAG : MINE_LOGIT_PARTIAL_FLAG)[
          exploredMask
        ]
      : (flagRatio < 0.15
          ? SAFE_LOGIT_NO_FLAG
          : flagRatio >= 0.75
            ? SAFE_LOGIT_FULL_FLAG
            : SAFE_LOGIT_PARTIAL_FLAG)[exploredMask];

    trace('[pOpenState] weighting neighbor %o', {
      exploredMask,
      delta,
      pFlag,
      pOpen,
    });

    if (isMine) {
      pFlag = shiftLogit(pFlag, delta);
      // make sure there's enough space to encode a possible open mine
      pOpen = Math.min(pOpen, (1 - pFlag) / 2);
    } else {
      pOpen = shiftLogit(pOpen, delta);
      // make sure there's enough space to encode a possible wrong flag
      pFlag = Math.min(pFlag, (1 - pOpen) / 2);
    }
    return {pOpen, pFlag};
  }
}

/**
 * An implementation of a bezier curve. This has two fixed control points at
 * [0,0] and [1,1], and a variable control point at [cx,1-cx]. The bezier curve
 * is evaluated at the provided x coordinate.
 *
 * For cx-values above 0.5, this has a tendency to suppress x; it keeps its
 * values at 0 and 1, but for values between it lowers them. For cx-values below
 * 0.5, it boosts values between 0 and 1.
 */
export function bezier(cx: number, x: number) {
  if (cx === 0.5 || x === 0 || x === 1) return x;

  const s = 2 * cx - 1;
  const n = cx - Math.sqrt(cx * cx - x * s);
  return (1 / s - 1) * n + (n * n) / s;
}

/** Index into the 8-color highlight palette (`0..7`). */
export type HighlightColorIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Highlight annotation for a single cell (single color or dual diagonal split). */
export type HighlightCell =
  | {kind: 'none'}
  | {kind: 'single'; color: HighlightColorIndex}
  | {
      kind: 'dual';
      primary: HighlightColorIndex;
      secondary: HighlightColorIndex;
    };

/** Highlight overlay state for a board of dimensions `width × height`. */
export interface HighlightBoardState {
  width: number;
  height: number;
  cells: HighlightCell[];
}

const HIGHLIGHT_COLOR_COUNT = 8;
const HIGHLIGHT_COLOR_CODES = Array.from(
  {length: HIGHLIGHT_COLOR_COUNT},
  (_, i) => new BitSetWriter().writeBatch(i, 3).bitset,
);

function buildHighlightColorModel(counts: number[]): ArithmeticModel {
  const symbols: ArithmeticSymbol[] = counts.map((weight, color) => ({
    value: HIGHLIGHT_COLOR_CODES[color],
    weight,
  }));
  return new ArithmeticModel(symbols);
}

/**
 * Encodes non-zero color counts in descending order: colors are chosen without
 * replacement and each count is bounded by `min(remaining, prevCount)`.
 */
function encodeColorCounts(
  counts: number[],
  total: number,
  encoder: ArithmeticEncoder,
): void {
  const entries: Array<{color: number; count: number}> = [];
  for (let c = 0; c < HIGHLIGHT_COLOR_COUNT; c++) {
    if (counts[c] > 0) entries.push({color: c, count: counts[c]});
  }
  entries.sort((a, b) => b.count - a.count || a.color - b.color);

  const unused = Array.from({length: HIGHLIGHT_COLOR_COUNT}, (_, i) => i);
  let remaining = total;
  let prevCount = total;
  for (const entry of entries) {
    const pos = unused.indexOf(entry.color);
    new NumberCoder(unused.length).encodeValue(pos, encoder);
    unused.splice(pos, 1);
    const bound = Math.min(remaining, prevCount);
    new NumberCoder(bound).encodeValue(entry.count - 1, encoder);
    remaining -= entry.count;
    prevCount = entry.count;
  }
}

function decodeColorCounts(
  total: number,
  decoder: ArithmeticDecoder,
): number[] {
  const counts = new Array<number>(HIGHLIGHT_COLOR_COUNT).fill(0);
  const unused = Array.from({length: HIGHLIGHT_COLOR_COUNT}, (_, i) => i);
  let remaining = total;
  let prevCount = total;
  while (remaining > 0) {
    const pos = new NumberCoder(unused.length).decodeValue(decoder);
    const color = unused[pos];
    unused.splice(pos, 1);
    const bound = Math.min(remaining, prevCount);
    const count = new NumberCoder(bound).decodeValue(decoder) + 1;
    counts[color] = count;
    remaining -= count;
    prevCount = count;
  }
  return counts;
}

/**
 * Encodes a highlight overlay layer for a board of known `width × height`
 * (dimensions come from `b=` / `v=` so `h=` omits them):
 *
 * 1. `primaryCount - 1` via `BitExtendedCoder(3)`.
 * 2. `secondaryCount` via `OptionalCoder(NumberCoder(primaryCount), 0.2)`
 *    (encoding `secondaryCount - 1` when present, `undefined` when zero).
 * 3. Descending `(color, count)` tables for primary and secondary colors (colors
 *    without replacement; counts bounded by `min(remaining, prevCount)`).
 * 4. Factorized cell stream: `isShaded` → `primary` color → `hasSecondary` →
 *    `secondary` color (excluding `primary` via `setWeight(..., 0)` because
 *    dual cells never share primary and secondary colors).
 */
class HighlightCoder implements ArithmeticValueCoder<HighlightBoardState> {
  private static readonly primaryCountCoder = new BitExtendedCoder(3);

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  encodeValue(value: HighlightBoardState, encoder: ArithmeticEncoder): void {
    const totalCells = this.width * this.height;
    assert(
      value.cells.length === totalCells,
      `Highlight cell count (${value.cells.length}) does not match ${this.width}x${this.height}`,
    );

    const primaryCounts = new Array<number>(HIGHLIGHT_COLOR_COUNT).fill(0);
    const secondaryCounts = new Array<number>(HIGHLIGHT_COLOR_COUNT).fill(0);
    let primaryTotal = 0;
    let secondaryTotal = 0;

    for (let i = 0; i < totalCells; i++) {
      const cell = value.cells[i] ?? {kind: 'none'};
      if (cell.kind === 'single') {
        primaryCounts[cell.color]++;
        primaryTotal++;
      } else if (cell.kind === 'dual') {
        assert(
          cell.primary !== cell.secondary,
          'Dual highlight cell must have distinct primary and secondary colors',
        );
        primaryCounts[cell.primary]++;
        secondaryCounts[cell.secondary]++;
        primaryTotal++;
        secondaryTotal++;
      }
    }
    assert(primaryTotal > 0, 'Cannot encode empty highlight overlay');

    HighlightCoder.primaryCountCoder.encodeValue(primaryTotal - 1, encoder);
    const secondaryCountCoder = new OptionalCoder(
      new NumberCoder(primaryTotal),
      0.2,
    );
    secondaryCountCoder.encodeValue(
      secondaryTotal > 0 ? secondaryTotal - 1 : undefined,
      encoder,
    );

    encodeColorCounts(primaryCounts, primaryTotal, encoder);
    if (secondaryTotal > 0) {
      encodeColorCounts(secondaryCounts, secondaryTotal, encoder);
    }

    const primaryModel = buildHighlightColorModel(primaryCounts);
    const secondaryModel =
      secondaryTotal > 0
        ? buildHighlightColorModel(secondaryCounts)
        : undefined;
    const remPrimaryCounts = primaryCounts.slice();
    const remSecondaryCounts = secondaryCounts.slice();
    let remCells = totalCells;
    let remPrimary = primaryTotal;
    let remSecondary = secondaryTotal;

    for (let i = 0; i < totalCells && remPrimary > 0; i++) {
      const cell = value.cells[i] ?? {kind: 'none'};
      const isShaded = cell.kind !== 'none';
      if (remPrimary < remCells) {
        encoder.encodeBit(1 - remPrimary / remCells, isShaded ? 1 : 0);
      }
      if (isShaded) {
        const primary = cell.kind === 'single' ? cell.color : cell.primary;
        primaryModel.encodeValue(HIGHLIGHT_COLOR_CODES[primary], encoder);
        remPrimaryCounts[primary]--;
        primaryModel.updateWeight(HIGHLIGHT_COLOR_CODES[primary], -1);

        if (remSecondary > 0) {
          const isDual = cell.kind === 'dual';
          const eligibleSecondary = remSecondary - remSecondaryCounts[primary];
          if (eligibleSecondary > 0 && remSecondary < remPrimary) {
            encoder.encodeBit(1 - remSecondary / remPrimary, isDual ? 1 : 0);
          }
          if (isDual) {
            const saved = remSecondaryCounts[primary];
            if (saved > 0) {
              secondaryModel!.setWeight(HIGHLIGHT_COLOR_CODES[primary], 0);
            }
            secondaryModel!.encodeValue(
              HIGHLIGHT_COLOR_CODES[cell.secondary],
              encoder,
            );
            if (saved > 0) {
              secondaryModel!.setWeight(HIGHLIGHT_COLOR_CODES[primary], saved);
            }
            remSecondaryCounts[cell.secondary]--;
            secondaryModel!.updateWeight(
              HIGHLIGHT_COLOR_CODES[cell.secondary],
              -1,
            );
            remSecondary--;
          }
        }
        remPrimary--;
      }
      remCells--;
    }
  }

  decodeValue(decoder: ArithmeticDecoder): HighlightBoardState {
    const totalCells = this.width * this.height;
    const primaryTotal =
      HighlightCoder.primaryCountCoder.decodeValue(decoder) + 1;
    assert(
      primaryTotal <= totalCells,
      `Highlight count (${primaryTotal}) exceeds cell count (${totalCells})`,
    );
    const secondaryCountCoder = new OptionalCoder(
      new NumberCoder(primaryTotal),
      0.2,
    );
    const secRaw = secondaryCountCoder.decodeValue(decoder);
    const secondaryTotal = secRaw === undefined ? 0 : secRaw + 1;

    const remPrimaryCounts = decodeColorCounts(primaryTotal, decoder);
    const remSecondaryCounts =
      secondaryTotal > 0
        ? decodeColorCounts(secondaryTotal, decoder)
        : new Array<number>(HIGHLIGHT_COLOR_COUNT).fill(0);

    const primaryModel = buildHighlightColorModel(remPrimaryCounts);
    const secondaryModel =
      secondaryTotal > 0
        ? buildHighlightColorModel(remSecondaryCounts)
        : undefined;

    const cells: HighlightCell[] = new Array<HighlightCell>(totalCells).fill({
      kind: 'none',
    });
    let remCells = totalCells;
    let remPrimary = primaryTotal;
    let remSecondary = secondaryTotal;

    for (let i = 0; i < totalCells && remPrimary > 0; i++) {
      const isShaded =
        remPrimary === remCells
          ? true
          : decoder.decodeBit(1 - remPrimary / remCells) === 1;
      if (isShaded) {
        const primary = primaryModel
          .decodeValue(decoder)
          .getBits(0, 3) as HighlightColorIndex;
        remPrimaryCounts[primary]--;
        primaryModel.updateWeight(HIGHLIGHT_COLOR_CODES[primary], -1);

        let isDual = false;
        if (remSecondary > 0) {
          const eligibleSecondary = remSecondary - remSecondaryCounts[primary];
          if (eligibleSecondary === 0) {
            isDual = false;
          } else if (remSecondary === remPrimary) {
            isDual = true;
          } else {
            isDual = decoder.decodeBit(1 - remSecondary / remPrimary) === 1;
          }
        }

        if (isDual) {
          const saved = remSecondaryCounts[primary];
          if (saved > 0) {
            secondaryModel!.setWeight(HIGHLIGHT_COLOR_CODES[primary], 0);
          }
          const secondary = secondaryModel!
            .decodeValue(decoder)
            .getBits(0, 3) as HighlightColorIndex;
          if (saved > 0) {
            secondaryModel!.setWeight(HIGHLIGHT_COLOR_CODES[primary], saved);
          }
          remSecondaryCounts[secondary]--;
          secondaryModel!.updateWeight(HIGHLIGHT_COLOR_CODES[secondary], -1);
          remSecondary--;
          cells[i] = {kind: 'dual', primary, secondary};
        } else {
          cells[i] = {kind: 'single', color: primary};
        }
        remPrimary--;
      }
      remCells--;
    }

    return {width: this.width, height: this.height, cells};
  }
}

/** Encodes a highlight overlay into a URL-safe string, or `undefined` if empty. */
export function encodeHighlights(
  state: HighlightBoardState,
): string | undefined {
  if (!state.cells.some(c => c.kind !== 'none')) {
    return undefined;
  }
  const coder = new VersionedCoder([
    new HighlightCoder(state.width, state.height),
  ]);
  return encodeBase64(encodeValueToBitSet(state, coder).toReader());
}

/**
 * Decodes a highlight overlay produced by `encodeHighlights` for a board of
 * `width × height`.
 */
export function decodeHighlights(
  encoded: string,
  width: number,
  height: number,
): HighlightBoardState {
  const coder = new VersionedCoder([new HighlightCoder(width, height)]);
  return decodeValue(decodeBase64(encoded).bitset.toReader(), coder);
}
