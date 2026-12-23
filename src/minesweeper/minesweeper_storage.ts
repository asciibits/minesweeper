import {Bit, BitSetWriter} from '../util/io.js';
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

export function encodeViewState(
  boardInfo: KnownBoardState,
): string | undefined {
  let hasData = false;
  const openState: OpenState[] = [];
  for (const cell of boardInfo.cellData) {
    const state = cell.isWall
      ? OpenState.CLOSED
      : (cell.openState ?? OpenState.CLOSED);
    hasData ||= state !== OpenState.CLOSED;
    openState.push(state);
  }
  if (!hasData) {
    return undefined;
  }
  const mines = boardInfo.cellData.map(c => c.isMine && !c.isWall);
  const walls = boardInfo.cellData.map(c => !!c.isWall);
  const coder = new VersionedCoder([
    new OpenStateCoder(boardInfo.width, boardInfo.height, mines, walls),
  ]);
  return encodeBase64(encodeValueToBitSet(openState, coder).toReader());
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
    new OpenStateCoder(boardInfo.width, boardInfo.height, mines, walls),
  ]);
  const openState: OpenState[] = decodeValue(
    decodeBase64(viewState).bitset.toReader(),
    coder,
  );
  for (let i = 0; i < openState.length; i++) {
    boardInfo.cellData[i].openState = boardInfo.cellData[i].isWall
      ? OpenState.CLOSED
      : openState[i];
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
      state.cellData.length === state.height * state.width,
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
    this.flagCountCoder = new BitExtendedCoder(
      Math.max(32 - Math.clz32(Math.max(this.mineCount, 1)) - 1, 1),
    );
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

class OpenStateCoder implements ArithmeticValueCoder<OpenState[]> {
  private readonly tallyCoder: MineTallyCoder;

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
  }

  encodeValue(cells: OpenState[], encoder: ArithmeticEncoder) {
    trace('[OpenStateCoder.encodeValue] encoding: %o', cells);
    const tally = generateTally(this.mines, cells, this.walls);
    this.tallyCoder.encodeValue(tally, encoder);

    // flagRatio indicates the flagging style of game-play... a value near or
    // greater than 1 indicates 'full-flag', a value near zero indicates
    // 'no-flag', while a value in the middle indicates 'efficiency'.
    const flagRatio =
      tally.mines === 0
        ? 1.0
        : tally.cells === tally.mines
          ? 0.0
          : tally.opened === 0
            ? 0.0
            : tally.flags /
              tally.mines /
              (tally.opened / (tally.cells - tally.mines));

    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (this.walls[i]) continue;
        const left = this.left(cells, this.mines, x, y);
        const up = this.up(cells, this.mines, x, y);
        const isMine = this.mines[i];
        const isInOpenGroup = false;

        const {pOpen, pFlag} = pOpenState(
          [left, up].filter((n): n is KnownCell => !!n),
          isMine,
          isInOpenGroup,
          tally,
          flagRatio,
        );
        const cellState = cells[i] ?? OpenState.CLOSED;

        trace('[OpenStateCoder.encodeValue] encoding cell: %o', () => ({
          cellState,
          left,
          up,
          x,
          y,
          isMine,
          isInOpenGroup,
          flagRatio,
          pOpen,
          pFlag,
        }));
        encodeOpenState(cellState, pOpen, pFlag, encoder);

        updateTally(tally, isMine, cells[i], isInOpenGroup, -1);
      }
    }
  }

  decodeValue(decoder: ArithmeticDecoder): OpenState[] {
    const cells: OpenState[] = [];

    const tally = this.tallyCoder.decodeValue(decoder);
    const flagRatio =
      tally.mines === 0
        ? 1.0
        : tally.cells === tally.mines
          ? 0.0
          : tally.opened === 0
            ? 0.0
            : tally.flags /
              tally.mines /
              (tally.opened / (tally.cells - tally.mines));

    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (this.walls[i]) {
          cells.push(OpenState.CLOSED);
          continue;
        }
        const left = this.left(cells, this.mines, x, y);
        const up = this.up(cells, this.mines, x, y);

        const isMine = this.mines[i];
        const isInOpenGroup = false;

        const {pOpen, pFlag} = pOpenState(
          [left, up].filter((n): n is KnownCell => !!n),
          isMine,
          isInOpenGroup,
          tally,
          flagRatio,
        );
        const cellState = decodeOpenState(pOpen, pFlag, decoder);
        cells.push(cellState);

        updateTally(tally, isMine, cellState, isInOpenGroup, -1);
      }
    }
    return cells;
  }

  private neighbor(
    cells: OpenState[],
    mines: boolean[],
    x: number,
    y: number,
    dx: number,
    dy: number,
  ): KnownCell | undefined {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) {
      return undefined;
    }
    const ni = ny * this.width + nx;
    if (this.walls[ni]) {
      return undefined;
    }
    return {
      isMine: mines[ni],
      openState: cells[ni],
    };
  }
  private left(cells: OpenState[], mines: boolean[], x: number, y: number) {
    return this.neighbor(cells, mines, x, y, -1, 0);
  }
  private up(cells: OpenState[], mines: boolean[], x: number, y: number) {
    return this.neighbor(cells, mines, x, y, 0, -1);
  }
}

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

interface ViewTally {
  cells: number;
  mines: number;
  opened: number;
  flags: number;
  closedInZeroGroup: number;
  impossibleClues: number;
}

function isBeforeCell(ax: number, ay: number, bx: number, by: number): boolean {
  return ay < by || (ay === by && ax < bx);
}

function hasPrevOpenedZero(
  cells: ViewCell[],
  width: number,
  height: number,
  x: number,
  y: number,
): boolean {
  outer: for (let dy = -1; dy <= 0; dy++) {
    const ny = y + dy;
    if (ny < 0) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) break outer;
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      const neighbor = cells[ny * width + nx];
      if (neighbor?.kind === 'opened' && neighbor.adjacentMines === 0) {
        return true;
      }
    }
  }
  return false;
}

function isFixedViewCell(cell?: ViewCell): boolean {
  return cell?.kind === 'wall' || cell?.kind === 'mine';
}

function countPrevNeighborInfo(
  cells: ViewCell[],
  width: number,
  height: number,
  x: number,
  y: number,
  fixedKinds: Array<'wall' | 'mine' | undefined> = [],
): {totalNeighbors: number; prevOpened: number; prevTotal: number} {
  let totalNeighbors = 0;
  let prevOpened = 0;
  let prevTotal = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      const nIdx = ny * width + nx;
      if (fixedKinds[nIdx] === 'wall') continue;
      const neighbor = cells[nIdx];
      totalNeighbors++;
      if (isBeforeCell(nx, ny, x, y)) {
        prevTotal++;
        if (neighbor?.kind === 'opened') {
          prevOpened++;
        }
      }
    }
  }
  return {totalNeighbors, prevOpened, prevTotal};
}

function generateViewTally(
  width: number,
  height: number,
  mineCount: number,
  cells: ViewCell[],
  fixedKinds: Array<'wall' | 'mine' | undefined> = [],
): ViewTally {
  let visibleMines = 0;
  let playableCells = 0;
  for (let i = 0; i < width * height; i++) {
    const kind = cells[i]?.kind;
    if (kind === 'wall') continue;
    if (kind === 'mine') {
      visibleMines++;
      continue;
    }
    playableCells++;
  }
  const tally: ViewTally = {
    cells: playableCells,
    mines: Math.max(mineCount - visibleMines, 0),
    opened: 0,
    flags: 0,
    closedInZeroGroup: 0,
    impossibleClues: 0,
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = cells[y * width + x] ?? {kind: 'unknown'};
      if (isFixedViewCell(cell)) continue;
      if (cell.kind === 'opened') {
        tally.opened++;
        const {totalNeighbors, prevOpened} = countPrevNeighborInfo(
          cells,
          width,
          height,
          x,
          y,
          fixedKinds,
        );
        if (cell.adjacentMines > totalNeighbors - prevOpened) {
          tally.impossibleClues++;
        }
      } else {
        if (cell.kind === 'flag') {
          tally.flags++;
        }
        if (hasPrevOpenedZero(cells, width, height, x, y)) {
          tally.closedInZeroGroup++;
        }
      }
    }
  }
  return tally;
}

class ViewTallyCoder implements ArithmeticValueCoder<ViewTally> {
  private readonly cellCount: number;
  private readonly openCountCoder: NumberCoder;
  private readonly flagCountCoder: BitExtendedCoder;
  private readonly closedInZeroGroupCoder: BitExtendedCoder;
  private readonly impossibleCluesCoder: BitExtendedCoder;

  constructor(
    playableCellCount: number,
    private readonly mineCount: number,
  ) {
    this.cellCount = playableCellCount;
    this.openCountCoder = new NumberCoder(this.cellCount + 1);
    this.flagCountCoder = new BitExtendedCoder(
      Math.max(32 - Math.clz32(Math.max(this.mineCount, 1)) - 1, 1),
    );
    this.closedInZeroGroupCoder = new BitExtendedCoder(0);
    this.impossibleCluesCoder = new BitExtendedCoder(0);
  }

  encodeValue(tally: ViewTally, encoder: ArithmeticEncoder): void {
    this.openCountCoder.encodeValue(tally.opened, encoder);
    this.flagCountCoder.encodeValue(tally.flags, encoder);
    this.closedInZeroGroupCoder.encodeValue(
      tally.closedInZeroGroup + 1,
      encoder,
    );
    this.impossibleCluesCoder.encodeValue(tally.impossibleClues + 1, encoder);
  }

  decodeValue(decoder: ArithmeticDecoder): ViewTally {
    const opened = this.openCountCoder.decodeValue(decoder);
    const flags = this.flagCountCoder.decodeValue(decoder);
    const closedInZeroGroup =
      this.closedInZeroGroupCoder.decodeValue(decoder) - 1;
    const impossibleClues = this.impossibleCluesCoder.decodeValue(decoder) - 1;
    return {
      cells: this.cellCount,
      mines: this.mineCount,
      opened,
      flags,
      closedInZeroGroup,
      impossibleClues,
    };
  }
}

class VisibleCellsCoder implements ArithmeticValueCoder<ViewCell[]> {
  private readonly tallyCoder: ViewTallyCoder;

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly mineCount: number,
    private readonly fixedKinds: Array<'wall' | 'mine' | undefined> = [],
  ) {
    let playableCellCount = 0;
    let visibleMines = 0;
    for (let i = 0; i < width * height; i++) {
      const fixed = fixedKinds[i];
      if (fixed === 'wall') continue;
      if (fixed === 'mine') {
        visibleMines++;
        continue;
      }
      playableCellCount++;
    }
    this.tallyCoder = new ViewTallyCoder(
      playableCellCount,
      Math.max(mineCount - visibleMines, 0),
    );
  }

  /**
   * Estimates the probability that cell (tx, ty) is a mine using only cells
   * decoded prior to (curX, curY) and baseline mine density `basePMine`.
   */
  private estimateCellMineProb(
    cells: ViewCell[],
    tx: number,
    ty: number,
    curX: number,
    curY: number,
    basePMine: number,
  ): number {
    const targetKind = this.fixedKinds[ty * this.width + tx];
    if (targetKind === 'wall') return 0;
    if (targetKind === 'mine') return 1;
    if (isBeforeCell(tx, ty, curX, curY)) {
      const cell = cells[ty * this.width + tx];
      if (cell?.kind === 'opened') return 0;
      if (cell?.kind === 'flag') return 0.96;
    }

    const estimates: number[] = [];
    let hasZero = false;
    let hasForcedMine = false;
    let hasForcedSafe = false;

    for (let dy = -1; dy <= 1; dy++) {
      const ny = ty + dy;
      if (ny < 0 || ny >= this.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx;
        if (nx < 0 || nx >= this.width) continue;
        if (!isBeforeCell(nx, ny, curX, curY)) continue;
        const neighbor = cells[ny * this.width + nx];
        if (neighbor?.kind !== 'opened') continue;

        if (neighbor.adjacentMines === 0) {
          hasZero = true;
          continue;
        }

        // Inspect all neighbors of `neighbor` that are known before (curX, curY).
        let knownMinesOrFlags = 0;
        let unresolved = 0;
        for (let ndy = -1; ndy <= 1; ndy++) {
          const nny = ny + ndy;
          if (nny < 0 || nny >= this.height) continue;
          for (let ndx = -1; ndx <= 1; ndx++) {
            if (ndx === 0 && ndy === 0) continue;
            const nnx = nx + ndx;
            if (nnx < 0 || nnx >= this.width) continue;
            const nIdx = nny * this.width + nnx;
            if (this.fixedKinds[nIdx] === 'wall') continue;
            if (this.fixedKinds[nIdx] === 'mine') {
              knownMinesOrFlags++;
              continue;
            }
            if (!isBeforeCell(nnx, nny, curX, curY)) {
              unresolved++;
              continue;
            }
            const nnCell = cells[nIdx];
            if (nnCell?.kind === 'flag') {
              knownMinesOrFlags++;
            } else if (nnCell?.kind !== 'opened') {
              unresolved++;
            }
          }
        }

        if (unresolved > 0) {
          const remMines = neighbor.adjacentMines - knownMinesOrFlags;
          if (remMines <= 0) {
            hasForcedSafe = true;
            estimates.push(0.01);
          } else if (remMines >= unresolved) {
            hasForcedMine = true;
            estimates.push(0.99);
          } else {
            estimates.push(remMines / unresolved);
          }
        }
      }
    }

    if (hasZero) return 0.002;
    if (hasForcedSafe && !hasForcedMine) return 0.01;
    if (hasForcedMine && !hasForcedSafe) return 0.99;
    if (estimates.length === 0) return basePMine;

    const avg = estimates.reduce((a, b) => a + b, 0) / estimates.length;
    return Math.min(Math.max(avg, 0.005), 0.995);
  }

  private computeOpenAndFlagProbs(
    cells: ViewCell[],
    x: number,
    y: number,
    tally: ViewTally,
    flagMineRate: number,
    remUnflaggedMines: number,
  ): {pOpen: number; pFlag: number; basePMine: number; forcedOpen: boolean} {
    const remUnknown = Math.max(tally.cells - tally.opened - tally.flags, 0);
    const basePMine = remUnknown === 0 ? 0.5 : remUnflaggedMines / remUnknown;

    if (tally.opened === 0 && tally.flags === 0) {
      return {pOpen: 0, pFlag: 0, basePMine, forcedOpen: false};
    }
    if (tally.opened + tally.flags === tally.cells) {
      if (tally.flags === 0) {
        return {pOpen: 1, pFlag: 0, basePMine, forcedOpen: true};
      }
      if (tally.opened === 0) {
        return {pOpen: 0, pFlag: 1, basePMine, forcedOpen: false};
      }
    }

    const inZeroGroup = hasPrevOpenedZero(cells, this.width, this.height, x, y);
    if (inZeroGroup && tally.closedInZeroGroup === 0) {
      return {pOpen: 1, pFlag: 0, basePMine, forcedOpen: true};
    }

    if (inZeroGroup) {
      const pNotOpen = tally.closedInZeroGroup / tally.cells;
      const pOpen = tally.opened > 0 ? 1 - pNotOpen : 0;
      const flagShare =
        tally.flags === 0 ? 0 : tally.flags / (tally.flags + remUnknown);
      const pFlag = (1 - pOpen) * flagShare;
      return {pOpen, pFlag, basePMine, forcedOpen: false};
    }

    const {prevOpened, prevTotal} = countPrevNeighborInfo(
      cells,
      this.width,
      this.height,
      x,
      y,
      this.fixedKinds,
    );
    const neighborOpenWeight = prevTotal === 0 ? 0.5 : prevOpened / prevTotal;

    const pMine =
      tally.mines === 0
        ? 0
        : this.estimateCellMineProb(cells, x, y, x, y, basePMine);

    const estMinesRem = Math.max(
      remUnflaggedMines + tally.flags * flagMineRate,
      tally.flags,
    );
    const estSafeRem = Math.max(tally.cells - estMinesRem, tally.opened, 1);

    let pOpenGivenSafe = Math.min(tally.opened / estSafeRem, 1);
    pOpenGivenSafe = bezier(1 - neighborOpenWeight, pOpenGivenSafe);

    let pFlagGivenMine =
      estMinesRem === 0 ? 0 : Math.min(tally.flags / estMinesRem, 1);
    pFlagGivenMine = bezier(1 - neighborOpenWeight, pFlagGivenMine);

    let pOpen = (1 - pMine) * pOpenGivenSafe;
    let pFlag = pMine * pFlagGivenMine;

    // Enforce strict feasibility invariants for ArithmeticEncoder:
    if (tally.opened === 0) {
      pOpen = 0;
    } else {
      pOpen = Math.max(pOpen, 1e-4);
    }

    if (tally.flags === 0) {
      pFlag = 0;
    } else {
      pFlag = Math.max(pFlag, 1e-4);
    }

    if (remUnknown === 0) {
      const sum = pOpen + pFlag;
      pOpen = sum === 0 ? 0.5 : pOpen / sum;
      pFlag = 1 - pOpen;
    } else if (pOpen + pFlag >= 1) {
      const scale =
        (tally.opened + tally.flags) / tally.cells / (pOpen + pFlag);
      pOpen *= scale;
      pFlag *= scale;
    }

    return {pOpen, pFlag, basePMine, forcedOpen: false};
  }

  private computeClueWeights(
    cells: ViewCell[],
    x: number,
    y: number,
    basePMine: number,
    allowImpossible: boolean,
  ): number[] {
    const dist = [1, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= this.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= this.width) continue;

        let pm: number;
        const nIdx = ny * this.width + nx;
        const fixedKind = this.fixedKinds[nIdx];
        if (fixedKind === 'wall') continue;
        if (fixedKind === 'mine') {
          pm = 1;
        } else if (isBeforeCell(nx, ny, x, y)) {
          const neighbor = cells[nIdx];
          if (neighbor?.kind === 'opened') {
            pm = 0;
          } else if (neighbor?.kind === 'flag') {
            pm = 0.96;
          } else {
            pm = this.estimateCellMineProb(cells, nx, ny, x, y, basePMine);
          }
        } else {
          pm = this.estimateCellMineProb(cells, nx, ny, x, y, basePMine);
        }

        for (let k = 8; k >= 0; k--) {
          dist[k] = dist[k] * (1 - pm) + (k > 0 ? dist[k - 1] * pm : 0);
        }
      }
    }

    const {totalNeighbors, prevOpened} = countPrevNeighborInfo(
      cells,
      this.width,
      this.height,
      x,
      y,
      this.fixedKinds,
    );
    const maxPossible = allowImpossible ? 8 : totalNeighbors - prevOpened;
    for (let k = 0; k <= 8; k++) {
      if (k <= maxPossible) {
        dist[k] = Math.max(dist[k], 1e-5);
      } else {
        dist[k] = 0;
      }
    }
    return dist;
  }

  private encodeClue(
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
      this.encodeClue(clue, weights, lo, mid, encoder);
    } else {
      encoder.encodeBit(pLeft, 1);
      this.encodeClue(clue, weights, mid + 1, hi, encoder);
    }
  }

  private decodeClue(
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
      return this.decodeClue(weights, lo, mid, decoder);
    }
    return this.decodeClue(weights, mid + 1, hi, decoder);
  }

  private initMineEstimate(tally: ViewTally): {
    flagMineRate: number;
    remUnflaggedMines: number;
  } {
    const flagMineRate =
      tally.flags === 0 ? 1 : Math.min(tally.mines / tally.flags, 1);
    const remUnflaggedMines = Math.max(
      tally.mines - tally.flags * flagMineRate,
      0,
    );
    return {flagMineRate, remUnflaggedMines};
  }

  private advanceTally(
    cells: ViewCell[],
    x: number,
    y: number,
    cell: ViewCell,
    tally: ViewTally,
    basePMine: number,
    remUnflaggedMines: number,
  ): number {
    if (cell.kind === 'opened') {
      tally.opened--;
      const {totalNeighbors, prevOpened} = countPrevNeighborInfo(
        cells,
        this.width,
        this.height,
        x,
        y,
        this.fixedKinds,
      );
      if (cell.adjacentMines > totalNeighbors - prevOpened) {
        tally.impossibleClues--;
      }
    } else {
      if (cell.kind === 'flag') {
        tally.flags--;
      } else {
        remUnflaggedMines = Math.max(remUnflaggedMines - basePMine, 0);
      }
      if (hasPrevOpenedZero(cells, this.width, this.height, x, y)) {
        tally.closedInZeroGroup--;
      }
    }
    tally.cells--;
    return remUnflaggedMines;
  }

  encodeValue(cells: ViewCell[], encoder: ArithmeticEncoder): void {
    const tally = generateViewTally(
      this.width,
      this.height,
      this.mineCount,
      cells,
      this.fixedKinds,
    );
    this.tallyCoder.encodeValue(tally, encoder);
    const mineEstimate = this.initMineEstimate(tally);
    const flagMineRate = mineEstimate.flagMineRate;
    let remUnflaggedMines = mineEstimate.remUnflaggedMines;

    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (this.fixedKinds[i]) continue;
        const cell = cells[i] ?? {kind: 'unknown'};
        const {pOpen, pFlag, basePMine, forcedOpen} =
          this.computeOpenAndFlagProbs(
            cells,
            x,
            y,
            tally,
            flagMineRate,
            remUnflaggedMines,
          );

        if (!forcedOpen) {
          const openState =
            cell.kind === 'opened'
              ? OpenState.OPENED
              : cell.kind === 'flag'
                ? OpenState.FLAGGED
                : OpenState.CLOSED;
          encodeOpenState(openState, pOpen, pFlag, encoder);
        }

        if (cell.kind === 'opened') {
          const weights = this.computeClueWeights(
            cells,
            x,
            y,
            basePMine,
            tally.impossibleClues > 0,
          );
          this.encodeClue(cell.adjacentMines, weights, 0, 8, encoder);
        }
        remUnflaggedMines = this.advanceTally(
          cells,
          x,
          y,
          cell,
          tally,
          basePMine,
          remUnflaggedMines,
        );
      }
    }
  }

  decodeValue(decoder: ArithmeticDecoder): ViewCell[] {
    const tally = this.tallyCoder.decodeValue(decoder);
    let {flagMineRate, remUnflaggedMines} = this.initMineEstimate(tally);

    const cells: ViewCell[] = [];
    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        const fixedKind = this.fixedKinds[i];
        if (fixedKind) {
          cells.push({kind: fixedKind});
          continue;
        }
        const {pOpen, pFlag, basePMine, forcedOpen} =
          this.computeOpenAndFlagProbs(
            cells,
            x,
            y,
            tally,
            flagMineRate,
            remUnflaggedMines,
          );

        const openState = forcedOpen
          ? OpenState.OPENED
          : decodeOpenState(pOpen, pFlag, decoder);

        let cell: ViewCell;
        if (openState === OpenState.OPENED) {
          const weights = this.computeClueWeights(
            cells,
            x,
            y,
            basePMine,
            tally.impossibleClues > 0,
          );
          const adjacentMines = this.decodeClue(weights, 0, 8, decoder);
          cell = {kind: 'opened', adjacentMines};
        } else if (openState === OpenState.FLAGGED) {
          cell = {kind: 'flag'};
        } else {
          cell = {kind: 'unknown'};
        }
        cells.push(cell);
        remUnflaggedMines = this.advanceTally(
          cells,
          x,
          y,
          cell,
          tally,
          basePMine,
          remUnflaggedMines,
        );
      }
    }
    return cells;
  }
}

class ViewCoder implements ArithmeticValueCoder<ViewBoardState> {
  private readonly dimensionCoder = new DimensionCoder();
  private static readonly countCoder = new BitExtendedCoder(0);

  encodeValue(value: ViewBoardState, encoder: ArithmeticEncoder): void {
    const {width, height} = value;
    const cellCount = width * height;
    let walls = 0;
    let visibleMines = 0;
    const fixedKinds: Array<'wall' | 'mine' | undefined> = new Array(cellCount);
    for (let i = 0; i < cellCount; i++) {
      const kind = value.cells[i]?.kind;
      if (kind === 'wall') {
        walls++;
        fixedKinds[i] = 'wall';
      } else if (kind === 'mine') {
        visibleMines++;
        fixedKinds[i] = 'mine';
      }
    }
    const playable = cellCount - walls - visibleMines;

    // 1. Encode counts up front using BitExtendedCoder / MineCountCoder.
    this.dimensionCoder.encodeValue({width, height}, encoder);
    ViewCoder.countCoder.encodeValue(walls + 1, encoder);
    ViewCoder.countCoder.encodeValue(visibleMines + 1, encoder);
    new MineCountCoder(width, height).encodeValue(value.mineCount, encoder);

    // 2. Encode each cell's fixed-layer kind with exact remaining probabilities
    //    using a single model:
    //    `0`  -> playable (unknown / flag / opened)
    //    `10` -> exposed mine
    //    `11` -> wall
    let remPlayable = playable;
    let remMines = visibleMines;
    let remWalls = walls;
    const model = boardCellModel(remPlayable, remMines, remWalls);
    for (let i = 0; i < cellCount; i++) {
      const nonZero =
        (remPlayable > 0 ? 1 : 0) +
        (remMines > 0 ? 1 : 0) +
        (remWalls > 0 ? 1 : 0);
      if (nonZero <= 1) break;
      const kind = fixedKinds[i];
      if (kind === 'wall') {
        model.encodeValue(BOARD_CELL_WALL, encoder);
        model.updateWeight(BOARD_CELL_WALL, -1);
        remWalls--;
      } else if (kind === 'mine') {
        model.encodeValue(BOARD_CELL_MINE, encoder);
        model.updateWeight(BOARD_CELL_MINE, -1);
        remMines--;
      } else {
        model.encodeValue(BOARD_CELL_SAFE, encoder);
        model.updateWeight(BOARD_CELL_SAFE, -1);
        remPlayable--;
      }
    }

    const cellsCoder = new VisibleCellsCoder(
      width,
      height,
      value.mineCount,
      fixedKinds,
    );
    cellsCoder.encodeValue(value.cells, encoder);
  }

  decodeValue(decoder: ArithmeticDecoder): ViewBoardState {
    const {width, height} = this.dimensionCoder.decodeValue(decoder);
    const cellCount = width * height;

    let remWalls = ViewCoder.countCoder.decodeValue(decoder) - 1;
    let remMines = ViewCoder.countCoder.decodeValue(decoder) - 1;
    const mineCount = new MineCountCoder(width, height).decodeValue(decoder);
    let remPlayable = cellCount - remWalls - remMines;

    const fixedKinds: Array<'wall' | 'mine' | undefined> = new Array(cellCount);
    const model = boardCellModel(remPlayable, remMines, remWalls);
    for (let i = 0; i < cellCount; i++) {
      const nonZero =
        (remPlayable > 0 ? 1 : 0) +
        (remMines > 0 ? 1 : 0) +
        (remWalls > 0 ? 1 : 0);
      if (nonZero <= 1) {
        const fill: 'wall' | 'mine' | undefined =
          remWalls > 0 ? 'wall' : remMines > 0 ? 'mine' : undefined;
        for (let j = i; j < cellCount; j++) {
          fixedKinds[j] = fill;
        }
        break;
      }
      const symbol = model.decodeValue(decoder);
      if (symbol.getBit(0) === 0) {
        fixedKinds[i] = undefined;
        model.updateWeight(BOARD_CELL_SAFE, -1);
        remPlayable--;
      } else if (symbol.getBit(1) === 0) {
        fixedKinds[i] = 'mine';
        model.updateWeight(BOARD_CELL_MINE, -1);
        remMines--;
      } else {
        fixedKinds[i] = 'wall';
        model.updateWeight(BOARD_CELL_WALL, -1);
        remWalls--;
      }
    }

    const cellsCoder = new VisibleCellsCoder(
      width,
      height,
      mineCount,
      fixedKinds,
    );
    const cells = cellsCoder.decodeValue(decoder);
    return {width, height, mineCount, cells};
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

/** Go through the board and generate a tally of the various values */
function generateTally(
  mines: boolean[],
  openState: OpenState[],
  walls: boolean[] = [],
): MineTally {
  const tally: MineTally = {
    flags: 0,
    opened: 0,
    wrongFlags: 0,
    openMines: 0,
    mines: 0,
    cells: 0,
    closedInOpenGroup: 0,
  };

  for (let i = 0; i < mines.length; i++) {
    if (walls[i]) continue;
    updateTally(tally, mines[i], openState[i], false, 1);
  }

  return tally;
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

function pOpenState(
  neighbors: KnownCell[],
  isMine: boolean,
  isInOpenGroup: boolean,
  tally: MineTally,
  flagRatio: number,
): {pOpen: number; pFlag: number} {
  trace('[pOpenState] %o', {
    neighbors,
    isMine,
    isInOpenGroup,
    tally,
    flagRatio,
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
  } else if (isInOpenGroup) {
    // part of an "open group", so probably open.
    return {
      pOpen:
        (nonMineCellsRemaining - tally.closedInOpenGroup) /
        nonMineCellsRemaining,
      pFlag:
        // closedInOpenGroup count both flags and closed - so divide by two
        // for an approximate probability
        Math.min(tally.wrongFlags, tally.closedInOpenGroup / 2) /
        nonMineCellsRemaining,
    };
  } else {
    let neighborCount = neighbors.length;
    let neighborsOpen = 0;
    let closedMineNeighborCount = 0;

    for (const n of neighbors) {
      if (n?.openState) neighborsOpen++;
      if (n.isMine && !n?.openState) closedMineNeighborCount++;
    }

    // update neighborCount using flagRatio - if it is a no-flag game,
    // treat a neighboring un-flagged mine as no neighbor at all
    neighborCount -= closedMineNeighborCount * Math.max(1 - flagRatio, 0);

    // This number ranges from 0 to 1, and indicates the status of the
    // neighbors' open state. A 0.5 indicates no information (no
    // neighbors, or ex. two neighbors that don't agree). A 1 indicates all
    // neighbors are open. A 0 indicates all neighbors are closed.
    const neighborOpenWeight =
      neighborCount === 0 ? 0.5 : neighborsOpen / neighborCount;

    // we use bezier to "lift" or "suppress" a probability. For example,
    // if there are multiple neighbors, all of which are open, the current
    // cell is much more likely to be open.
    trace('[pOpenState] weighting neighbor %o', {
      neighborOpenWeight,
      pFlag,
      pOpen,
    });

    if (isMine) {
      pFlag = bezier(1 - neighborOpenWeight, pFlag);
      // make sure there's enough space to encode a possible open mine
      pOpen = Math.min(pOpen, (1 - pFlag) / 2);
    } else {
      pOpen = bezier(1 - neighborOpenWeight, pOpen);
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
 * values at 0 and 1, but for values between it lowers them. The higher cx, the
 * stronger the effect. For cx values below 0.5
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

function highlightCellKey(cell: HighlightCell): string {
  if (cell.kind === 'none') return 'n';
  if (cell.kind === 'single') return `s${cell.color}`;
  return `d${cell.primary},${cell.secondary}`;
}

function writeColorIndex(
  color: HighlightColorIndex,
  encoder: ArithmeticEncoder,
): void {
  encoder.encodeBit(0.5, (color & 1) as Bit);
  encoder.encodeBit(0.5, ((color >> 1) & 1) as Bit);
  encoder.encodeBit(0.5, ((color >> 2) & 1) as Bit);
}

function readColorIndex(decoder: ArithmeticDecoder): HighlightColorIndex {
  const b0 = decoder.decodeBit(0.5);
  const b1 = decoder.decodeBit(0.5);
  const b2 = decoder.decodeBit(0.5);
  return (b0 | (b1 << 1) | (b2 << 2)) as HighlightColorIndex;
}

function buildHighlightModel(counts: number[]): {
  model: ArithmeticModel;
  codes: ReturnType<BitSetWriter['bitset']['clone']>[];
  bitWidth: number;
} {
  const bitWidth = Math.max(1, 32 - Math.clz32(counts.length - 1));
  const codes = counts.map(
    (_, s) => new BitSetWriter().writeBatch(s, bitWidth).bitset,
  );
  const symbols: ArithmeticSymbol[] = counts.map((weight, s) => ({
    value: codes[s],
    weight,
  }));
  return {model: new ArithmeticModel(symbols), codes, bitWidth};
}

/**
 * Encodes a highlight overlay layer:
 *
 * 1. Dimensions via `DimensionCoder`.
 * 2. Palette entries with exact counts:
 *
 *    - Prefix `0` + 3-bit color + `BitExtendedCoder(4)` (`count - 1`) for single
 *    - Prefix `10` + two 3-bit colors + `BitExtendedCoder(4)` (`count - 1`) for dual
 *    - Prefix `11` ends the palette header and begins cell encoding.
 * 3. Each cell is encoded via an `ArithmeticModel` weighted by remaining counts
 *    across active states (including `none`), stopping early once only one
 *    state remains.
 */
class HighlightCoder implements ArithmeticValueCoder<HighlightBoardState> {
  private static readonly dimensionCoder = new DimensionCoder();
  private static readonly countCoder = new BitExtendedCoder(4);

  encodeValue(value: HighlightBoardState, encoder: ArithmeticEncoder): void {
    const {width, height, cells} = value;
    const totalCells = width * height;
    assert(
      cells.length === totalCells,
      `Highlight cell count (${cells.length}) does not match ${width}x${height}`,
    );
    HighlightCoder.dimensionCoder.encodeValue({width, height}, encoder);

    // Collect distinct non-'none' highlight states and their counts.
    const palette: HighlightCell[] = [{kind: 'none'}];
    const counts: number[] = [0];
    const keyToIndex = new Map<string, number>([['n', 0]]);
    const cellIndices = new Array<number>(totalCells);

    for (let i = 0; i < totalCells; i++) {
      const cell = cells[i] ?? {kind: 'none'};
      const key = highlightCellKey(cell);
      let idx = keyToIndex.get(key);
      if (idx === undefined) {
        idx = palette.length;
        palette.push(cell);
        counts.push(0);
        keyToIndex.set(key, idx);
      }
      counts[idx]++;
      cellIndices[i] = idx;
    }

    // Write palette header entries.
    for (let s = 1; s < palette.length; s++) {
      const state = palette[s];
      if (state.kind === 'single') {
        encoder.encodeBit(0.5, 0);
        writeColorIndex(state.color, encoder);
        HighlightCoder.countCoder.encodeValue(counts[s] - 1, encoder);
      } else if (state.kind === 'dual') {
        encoder.encodeBit(0.5, 1);
        encoder.encodeBit(0.5, 0);
        writeColorIndex(state.primary, encoder);
        writeColorIndex(state.secondary, encoder);
        HighlightCoder.countCoder.encodeValue(counts[s] - 1, encoder);
      }
    }
    // End of palette header: prefix `11`.
    encoder.encodeBit(0.5, 1);
    encoder.encodeBit(0.5, 1);

    // Encode cells using a single ArithmeticModel, decrementing weights in place.
    const remaining = counts.slice();
    let nonZero = remaining.reduce((n, c) => n + (c > 0 ? 1 : 0), 0);
    if (nonZero <= 1) return;
    const {model, codes} = buildHighlightModel(remaining);
    for (let i = 0; i < totalCells && nonZero > 1; i++) {
      const symIdx = cellIndices[i];
      model.encodeValue(codes[symIdx], encoder);
      remaining[symIdx]--;
      model.updateWeight(codes[symIdx], -1);
      if (remaining[symIdx] === 0) nonZero--;
    }
  }

  decodeValue(decoder: ArithmeticDecoder): HighlightBoardState {
    const {width, height} = HighlightCoder.dimensionCoder.decodeValue(decoder);
    const totalCells = width * height;

    const palette: HighlightCell[] = [{kind: 'none'}];
    const remaining: number[] = [0];
    let nonNoneTotal = 0;

    for (;;) {
      const b0 = decoder.decodeBit(0.5);
      if (b0 === 0) {
        const color = readColorIndex(decoder);
        const count = HighlightCoder.countCoder.decodeValue(decoder) + 1;
        palette.push({kind: 'single', color});
        remaining.push(count);
        nonNoneTotal += count;
      } else {
        const b1 = decoder.decodeBit(0.5);
        if (b1 === 0) {
          const primary = readColorIndex(decoder);
          const secondary = readColorIndex(decoder);
          const count = HighlightCoder.countCoder.decodeValue(decoder) + 1;
          palette.push({kind: 'dual', primary, secondary});
          remaining.push(count);
          nonNoneTotal += count;
        } else {
          break;
        }
      }
    }

    assert(
      nonNoneTotal <= totalCells,
      `Highlight counts (${nonNoneTotal}) exceed cell count (${totalCells})`,
    );
    remaining[0] = totalCells - nonNoneTotal;

    const cells: HighlightCell[] = new Array<HighlightCell>(totalCells);
    let nonZero = remaining.reduce((n, c) => n + (c > 0 ? 1 : 0), 0);
    const {model, codes, bitWidth} =
      nonZero > 1
        ? buildHighlightModel(remaining)
        : {model: undefined, codes: [], bitWidth: 0};
    for (let i = 0; i < totalCells; i++) {
      if (nonZero <= 1) {
        const onlyIdx = remaining.findIndex(c => c > 0);
        const only = palette[onlyIdx];
        for (let j = i; j < totalCells; j++) {
          cells[j] = only;
        }
        break;
      }
      const symIdx = model!.decodeValue(decoder).getBits(0, bitWidth);
      cells[i] = palette[symIdx];
      remaining[symIdx]--;
      model!.updateWeight(codes[symIdx], -1);
      if (remaining[symIdx] === 0) nonZero--;
    }

    return {width, height, cells};
  }
}

const HIGHLIGHT_CODER = new VersionedCoder([new HighlightCoder()]);

/** Encodes a highlight overlay into a URL-safe string, or `undefined` if empty. */
export function encodeHighlights(
  state: HighlightBoardState,
): string | undefined {
  if (!state.cells.some(c => c.kind !== 'none')) {
    return undefined;
  }
  return encodeBase64(encodeValueToBitSet(state, HIGHLIGHT_CODER).toReader());
}

/** Decodes a highlight overlay produced by `encodeHighlights`. */
export function decodeHighlights(encoded: string): HighlightBoardState {
  return decodeValue(decodeBase64(encoded).bitset.toReader(), HIGHLIGHT_CODER);
}
