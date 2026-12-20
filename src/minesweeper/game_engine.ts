import {KnownBoardState, ViewBoardState} from './minesweeper_storage.js';

/** The value displayed in a cell. */
export enum CellVisibleState {
  ZERO = 0,
  ONE = 1,
  TWO = 2,
  THREE = 3,
  FOUR = 4,
  FIVE = 5,
  SIX = 6,
  SEVEN = 7,
  EIGHT = 8,
  UNKNOWN = -1,
  MINE = -2,
  FLAG = -3,
}

/** The position of a cell in a mine field. */
export interface Position {
  x: number;
  y: number;
}

/** Restrictions for the initial click on a generated board. */
export enum OpeningRestrictions {
  ANY,
  NO_MINE,
  ZERO,
}

/** Events emitted at the board level. */
export enum BoardEventType {
  FIRST_MOVE,
  CELLS_OPENED,
  EXPLODE,
  UNEXPLODE,
  COMPLETE,
  UNCOMPLETE,
  MINE_COUNT_CHANGED,
  RESET,
  TIME_ELAPSED,
  FATE_FAILED,
}

export type FateMode = 'HEAVEN' | 'NORMAL' | 'HELL';

export interface BoardEvent {
  type: BoardEventType;
  attributes?: Record<string, unknown>;
}

/** Events emitted at the cell level. */
export enum CellEventType {
  OPEN,
  CLOSE,
  FLAG,
  WRONG,
  PRESS,
  RESET,
}

export type DifficultyLevelRule = 'ALLOWED' | 'PROHIBITED' | 'REQUIRED';

/** Maximum selectable difficulty score in UI and hunt criteria filters. */
export const MAX_DIFFICULTY_SCORE = 25;

/** Board-hunting criteria for filtering generated boards. */
export interface BoardCriteriaConfig {
  noGuess: boolean;
  wrMinBbbv?: boolean;
  minDifficulty: number;
  maxDifficulty: number;
  minBbbv?: number;
  maxBbbv?: number;
  levelRules: Record<number, DifficultyLevelRule>;
}

/** Summary statistics for an active/materialized board. */
export interface BoardStats {
  bbbv: number;
  difficultyScore?: number;
  huntStats?: {
    attempts: number;
    durationMs: number;
  };
}

/** Classification of the easiest available hint for UI feedback. */
export interface HintStatus {
  isLogical: boolean;
  level?: number;
  probability?: number;
  isEstimated?: boolean;
}

export type AutoPlayChordStrategy = 'NONE' | 'LOCAL' | 'SKILLED' | 'AGGRESSIVE';
export type AutoPlayFlagLevel = 'FULL_FLAGS' | 'PARTIAL_FLAGS' | 'NO_FLAGS';

export interface AutoPlayConfig {
  chordStrategy: AutoPlayChordStrategy;
  includeRelatedMines: boolean;
  flagLevel: AutoPlayFlagLevel;
}

/**
 * Recommended move hint: either a single cell to open (`isChord: false`) or an
 * opened cell to chord (`isChord: true`) after flagging `mines`.
 */
export interface PlayerHintInfo extends HintStatus {
  position: Position;
  isChord: boolean;
  mines: Position[];
}

/** Probability and exactness for an unopened cell. */
export interface CellProbabilityInfo {
  probability: number;
  isEstimated: boolean;
}

/** Inferred safe and mine positions from the solver. */
export interface SolverInferences {
  safe: Position[];
  mines: Position[];
}

/** Configuration required to start a new game. */
export interface GameConfig {
  width: number;
  height: number;
  mines: number;
  initialClick?: OpeningRestrictions;
  boardCriteria?: BoardCriteriaConfig;
}

/** Coordinate-addressed cell state exposed to the UI. */
export interface GameCellState {
  position: Position;
  isOpened: boolean;
  isFlagged: boolean;
  isWrong: boolean;
  isPressed: boolean;
  /** Visible cell value (0-8 or MINE) when opened or exposed. */
  value: CellVisibleState;
}

/** Cell-level update event emitted by a GameEngine. */
export interface GameCellEvent {
  cell: GameCellState;
  type: CellEventType;
  attributes?: Record<string, unknown>;
}

export type GameBoardListener = (event: BoardEvent) => void;
export type GameCellListener = (event: GameCellEvent) => void;

/**
 * Coordinate-based game engine interface decoupling the UI from the underlying
 * Minesweeper board/solver implementation.
 */
export interface AdvanceToLevelResult {
  reachedTarget: boolean;
  nextHintLevel?: number;
}

export interface GameEngine {
  getWidth(): number;
  getHeight(): number;
  getMineCount(): number;
  getMinesRemaining(): number;
  getTimeElapsed(): number;
  getStartTime(): number | undefined;
  getAccumulatedElapsedTime(): number;
  setTiming(accumulatedElapsedMs: number, startTimeMs?: number): void;
  pause(): void;
  resume(): void;
  setFateMode(fate: FateMode): void;
  getBoardStats(): BoardStats | undefined;
  getFirstClick(): Position | undefined;
  getHintStatus(): HintStatus | undefined;
  getPlayerHint(autoPlayConfig?: AutoPlayConfig): PlayerHintInfo | undefined;
  getDirectBasicMines(): Position[];
  getInferences(): SolverInferences;
  getProbabilities(): (CellProbabilityInfo | undefined)[];
  isStarted(): boolean;
  isComplete(): boolean;
  isExploded(): boolean;

  getCellState(pos: Position): GameCellState;
  openCell(
    pos: Position,
    attributes?: Record<string, unknown>,
  ): void | Promise<void>;
  openAutoPlayCell(pos: Position, attributes?: Record<string, unknown>): void;
  chordAutoPlayCell(pos: Position, attributes?: Record<string, unknown>): void;
  autoPlayUntil(
    targetLevel: number,
    autoPlayConfig?: AutoPlayConfig,
    attributes?: Record<string, unknown>,
  ): number;
  advanceToLevelWithBasicFlags(targetLevel: number): AdvanceToLevelResult;
  verifyPracticeLevel(targetLevel: number): boolean;
  chordCell(pos: Position, attributes?: Record<string, unknown>): void;
  setCellFlagged(
    pos: Position,
    flagged: boolean,
    attributes?: Record<string, unknown>,
  ): void;
  pressCellOrChord(
    pos: Position,
    pressed?: boolean,
    chordAllowed?: boolean,
    openAllowed?: boolean,
  ): void;

  clearCellStates(): void;
  clearWrongStates(): void;
  exposeCompletedBoard(): void;
  exposeExplodedBoard(): void;

  reset(config: GameConfig): void;
  getBoardState(): KnownBoardState;
  applyBoardState(
    state: KnownBoardState,
    attributes?: Record<string, unknown>,
  ): void;
  applyViewBoardState(
    viewState: ViewBoardState,
    attributes?: Record<string, unknown>,
  ): void;

  addBoardListener(listener: GameBoardListener): void;
  addCellListener(listener: GameCellListener): void;
}
