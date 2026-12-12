import {
  BoardEvent,
  BoardEventType,
  Cell,
  CellEvent,
  CellEventType,
  CellVisibleState,
  DelayedMineField,
  MineBoard,
  MineField,
  OpeningRestrictions,
  Position,
  applyBoardState,
  getBoardState,
} from './minesweeper.js';
import {KnownBoardState} from './minesweeper_storage.js';

export {BoardEventType, CellEventType, OpeningRestrictions};
export type {BoardEvent, Position};

/** Configuration required to start a new game. */
export interface GameConfig {
  width: number;
  height: number;
  mines: number;
  initialClick?: OpeningRestrictions;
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
export interface GameEngine {
  getWidth(): number;
  getHeight(): number;
  getMineCount(): number;
  getMinesRemaining(): number;
  getTimeElapsed(): number;
  isStarted(): boolean;
  isComplete(): boolean;
  isExploded(): boolean;

  getCellState(pos: Position): GameCellState;
  openCell(pos: Position): void;
  chordCell(pos: Position): void;
  setCellFlagged(pos: Position, flagged: boolean): void;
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

  addBoardListener(listener: GameBoardListener): void;
  addCellListener(listener: GameCellListener): void;
}

/** GameEngine backed by the local TypeScript MineBoard implementation. */
export class MineBoardGameEngine implements GameEngine {
  private readonly board: MineBoard;
  private readonly boardListeners: GameBoardListener[] = [];
  private readonly cellListeners: GameCellListener[] = [];

  constructor() {
    this.board = new MineBoard(new MineField(1, 1, []));
    this.board.setClockEventInterval(200);
    this.board.addListener((_, e) => this.handleBoardEvent(e));
    this.attachCellListeners();
  }

  getWidth(): number {
    return this.board.getView().width;
  }

  getHeight(): number {
    return this.board.getView().height;
  }

  getMineCount(): number {
    return this.board.getView().mineCount;
  }

  getMinesRemaining(): number {
    return this.board.getMinesRemaining();
  }

  getTimeElapsed(): number {
    return this.board.getTimeElapsed();
  }

  isStarted(): boolean {
    return this.board.isStarted();
  }

  isComplete(): boolean {
    return this.board.isComplete();
  }

  isExploded(): boolean {
    return this.board.isExploded();
  }

  getCellState(pos: Position): GameCellState {
    return toGameCellState(this.board.getCell(pos.x, pos.y));
  }

  openCell(pos: Position): void {
    this.board.getCell(pos.x, pos.y).open();
  }

  chordCell(pos: Position): void {
    this.board.getCell(pos.x, pos.y).chord();
  }

  setCellFlagged(pos: Position, flagged: boolean): void {
    this.board.getCell(pos.x, pos.y).flag(flagged);
  }

  pressCellOrChord(
    pos: Position,
    pressed = true,
    chordAllowed = true,
    openAllowed = true,
  ): void {
    this.board
      .getCell(pos.x, pos.y)
      .pressCellOrChord(pressed, chordAllowed, openAllowed);
  }

  clearCellStates(): void {
    this.board.getAllCells().forEach(c => {
      c.close();
      c.flag(false);
    });
  }

  clearWrongStates(): void {
    this.board.getAllCells().forEach(c => c.setWrong(false));
  }

  exposeCompletedBoard(): void {
    for (const cell of this.board.getAllCells()) {
      if (!cell.isOpened()) {
        cell.flag(true, {EXPOSING: true});
      }
    }
  }

  exposeExplodedBoard(): void {
    const unflaggedMines = new Set<Cell>();
    for (const cell of this.board.getAllCells()) {
      const isMine = cell.peek() === CellVisibleState.MINE;
      if (isMine && !cell.isFlagged()) {
        if (cell.isOpened()) {
          // this is the source bomb - mark it wrong
          cell.setWrong(true, {EXPOSING: true});
        } else {
          unflaggedMines.add(cell);
        }
      } else if (cell.isFlagged() && !isMine) {
        cell.setWrong(true, {EXPOSING: true});
      }
    }
    // set to "exposing" mode to suppress board-id generation while exposing mines
    this.board.openGroup(unflaggedMines, {EXPOSING: true});
  }

  reset(config: GameConfig): void {
    this.board.reset(
      new DelayedMineField(
        config.width,
        config.height,
        config.mines,
        config.initialClick,
      ),
    );
  }

  getBoardState(): KnownBoardState {
    return getBoardState(this.board);
  }

  applyBoardState(
    state: KnownBoardState,
    attributes?: Record<string, unknown>,
  ): void {
    applyBoardState(this.board, state, attributes);
  }

  addBoardListener(listener: GameBoardListener): void {
    this.boardListeners.push(listener);
  }

  addCellListener(listener: GameCellListener): void {
    this.cellListeners.push(listener);
  }

  private handleBoardEvent(event: BoardEvent): void {
    if (event.type === BoardEventType.RESET) {
      this.attachCellListeners();
    }
    for (const listener of this.boardListeners) {
      listener(event);
    }
  }

  private attachCellListeners(): void {
    const forward = (cell: Cell, event: CellEvent) => {
      const gameEvent: GameCellEvent = {
        cell: toGameCellState(cell),
        type: event.type,
        attributes: event.attributes,
      };
      for (const listener of this.cellListeners) {
        listener(gameEvent);
      }
    };
    for (const cell of this.board.getAllCells()) {
      cell.addListener(forward);
    }
  }
}

function toGameCellState(cell: Cell): GameCellState {
  return {
    position: cell.position,
    isOpened: cell.isOpened(),
    isFlagged: cell.isFlagged(),
    isWrong: cell.isWrong(),
    isPressed: cell.isPressed(),
    value: cell.getVisibleState(),
  };
}
