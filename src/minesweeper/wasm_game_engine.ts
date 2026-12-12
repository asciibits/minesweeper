import {
  BoardConfig,
  CellKind,
  Dimensions,
  Point,
  Game as WasmGame,
} from 'minesweeper_solver_wasm';
import {
  BoardEvent,
  BoardEventType,
  CellEventType,
  GameBoardListener,
  GameCellEvent,
  GameCellListener,
  GameCellState,
  GameConfig,
  GameEngine,
  OpeningRestrictions,
  Position,
} from './game_engine.js';
import {CellVisibleState} from './minesweeper.js';
import {KnownBoardState, OpenState} from './minesweeper_storage.js';

const CLOCK_INTERVAL_MS = 200;

function fillRandomBytes(byteCount: number): Uint8Array {
  const buf = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

/**
 * GameEngine backed by the `minesweeper_solver_wasm` WebAssembly crate.
 *
 * UI-only cell state (flags, pressed state, wrong-cell markers) is managed in
 * TypeScript so the WASM solver/game stays focused on source-of-truth mines and
 * revealed cells.
 */
export class WasmGameEngine implements GameEngine {
  private wasmGame?: WasmGame;
  private width = 1;
  private height = 1;
  private mineCount = 0;
  private initialClick = OpeningRestrictions.ZERO;

  private opened: boolean[] = [false];
  private flagged: boolean[] = [false];
  private wrong: boolean[] = [false];
  private pressed: boolean[] = [false];
  private values: CellVisibleState[] = [CellVisibleState.UNKNOWN];

  private flagCount = 0;
  private started = false;
  private exploded = false;
  private complete = false;

  private accumulatedElapsedMs = 0;
  private clockStartedAt?: number;
  private timerId?: ReturnType<typeof setInterval>;

  private readonly boardListeners: GameBoardListener[] = [];
  private readonly cellListeners: GameCellListener[] = [];

  getWidth(): number {
    return this.width;
  }

  getHeight(): number {
    return this.height;
  }

  getMineCount(): number {
    return this.mineCount;
  }

  getMinesRemaining(): number {
    return this.mineCount - this.flagCount;
  }

  getTimeElapsed(): number {
    if (this.clockStartedAt !== undefined) {
      return this.accumulatedElapsedMs + (Date.now() - this.clockStartedAt);
    }
    return this.accumulatedElapsedMs;
  }

  isStarted(): boolean {
    return this.started;
  }

  isComplete(): boolean {
    return this.complete;
  }

  isExploded(): boolean {
    return this.exploded;
  }

  getCellState(pos: Position): GameCellState {
    return this.cellStateAt(this.indexOf(pos), pos);
  }

  openCell(pos: Position): void {
    const idx = this.indexOf(pos);
    if (this.opened[idx] || this.flagged[idx]) {
      return;
    }
    if (!this.wasmGame) {
      this.materializeGame(pos);
    }
    this.openPoints([pos]);
  }

  chordCell(pos: Position): void {
    const idx = this.indexOf(pos);
    if (!this.opened[idx] || this.values[idx] < 0) {
      return;
    }
    let flaggedNeighbors = 0;
    const toOpen: Position[] = [];
    this.forEachNeighbor(pos, (np, ni) => {
      if (this.flagged[ni]) {
        flaggedNeighbors++;
      } else if (!this.opened[ni]) {
        toOpen.push(np);
      }
    });
    if (flaggedNeighbors === this.values[idx] && toOpen.length > 0) {
      this.openPoints(toOpen);
    }
  }

  setCellFlagged(
    pos: Position,
    flagged: boolean,
    attributes?: Record<string, unknown>,
  ): void {
    const idx = this.indexOf(pos);
    if (this.opened[idx] || this.flagged[idx] === flagged) {
      return;
    }
    this.flagged[idx] = flagged;
    this.flagCount += flagged ? 1 : -1;
    this.values[idx] = flagged
      ? CellVisibleState.FLAG
      : CellVisibleState.UNKNOWN;
    this.emitCellEvent(idx, pos, CellEventType.FLAG, attributes);
    this.emitBoardEvent(BoardEventType.MINE_COUNT_CHANGED, attributes);
  }

  pressCellOrChord(
    pos: Position,
    pressed = true,
    chordAllowed = true,
    openAllowed = true,
  ): void {
    const idx = this.indexOf(pos);
    if (!this.opened[idx]) {
      if (openAllowed) {
        this.setPressed(pos, idx, pressed);
      }
    } else if (chordAllowed) {
      this.forEachNeighbor(pos, (np, ni) => {
        this.setPressed(np, ni, pressed);
      });
    }
  }

  clearCellStates(): void {
    this.stopClock();
    this.accumulatedElapsedMs = 0;
    const toHide: Point[] = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const pos = {x, y};
        const idx = y * this.width + x;
        if (this.opened[idx]) {
          toHide.push(new Point(x, y));
          this.emitCellEvent(idx, pos, CellEventType.CLOSE);
          this.opened[idx] = false;
          this.values[idx] = CellVisibleState.UNKNOWN;
        }
        if (this.flagged[idx]) {
          this.setCellFlagged(pos, false);
        }
        if (this.wrong[idx]) {
          this.wrong[idx] = false;
          this.emitCellEvent(idx, pos, CellEventType.WRONG);
        }
      }
    }
    if (this.wasmGame && toHide.length > 0) {
      this.wasmGame.hide_points(toHide);
    }
    const wasExploded = this.exploded;
    const wasComplete = this.complete;
    this.started = false;
    this.exploded = false;
    this.complete = false;
    if (wasExploded) {
      this.emitBoardEvent(BoardEventType.UNEXPLODE);
    }
    if (wasComplete) {
      this.emitBoardEvent(BoardEventType.UNCOMPLETE);
    }
  }

  clearWrongStates(): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const idx = y * this.width + x;
        if (this.wrong[idx]) {
          this.wrong[idx] = false;
          this.emitCellEvent(idx, {x, y}, CellEventType.WRONG);
        }
      }
    }
  }

  exposeCompletedBoard(): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const idx = y * this.width + x;
        if (!this.opened[idx] && !this.flagged[idx]) {
          this.setCellFlagged({x, y}, true, {EXPOSING: true});
        }
      }
    }
  }

  exposeExplodedBoard(): void {
    if (!this.wasmGame) {
      return;
    }
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const pos = {x, y};
        const idx = y * this.width + x;
        const isMine = this.wasmGame.is_mine(new Point(x, y));
        if (isMine && !this.flagged[idx]) {
          if (this.opened[idx]) {
            this.wrong[idx] = true;
            this.emitCellEvent(idx, pos, CellEventType.WRONG, {EXPOSING: true});
          } else {
            this.opened[idx] = true;
            this.values[idx] = CellVisibleState.MINE;
            this.emitCellEvent(idx, pos, CellEventType.OPEN, {EXPOSING: true});
          }
        } else if (this.flagged[idx] && !isMine) {
          this.wrong[idx] = true;
          this.emitCellEvent(idx, pos, CellEventType.WRONG, {EXPOSING: true});
        }
      }
    }
  }

  reset(config: GameConfig): void {
    this.freeWasmGame();
    this.initEmptyState(
      config.width,
      config.height,
      config.mines,
      config.initialClick ?? OpeningRestrictions.ZERO,
    );
    this.emitBoardEvent(BoardEventType.RESET);
  }

  getBoardState(): KnownBoardState {
    const cellData = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const idx = y * this.width + x;
        const isMine = this.wasmGame
          ? this.wasmGame.is_mine(new Point(x, y))
          : false;
        const openState = this.opened[idx]
          ? OpenState.OPENED
          : this.flagged[idx]
            ? OpenState.FLAGGED
            : OpenState.CLOSED;
        cellData.push({isMine, openState});
      }
    }
    return {
      width: this.width,
      height: this.height,
      elapsedTime: this.getTimeElapsed(),
      cellData,
    };
  }

  applyBoardState(
    state: KnownBoardState,
    attributes?: Record<string, unknown>,
  ): void {
    const needsReset = !this.matchesExistingMines(state);
    if (needsReset) {
      this.freeWasmGame();
      const minePoints: Point[] = [];
      let mineCount = 0;
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          if (state.cellData[y * state.width + x].isMine) {
            mineCount++;
            minePoints.push(new Point(x, y));
          }
        }
      }
      this.wasmGame = WasmGame.from_points(
        new Dimensions(state.width, state.height),
        minePoints,
      );
      this.initEmptyState(
        state.width,
        state.height,
        mineCount,
        this.initialClick,
      );
      this.emitBoardEvent(BoardEventType.RESET, attributes);
    } else {
      this.clearWrongStates();
    }

    const toHide: Point[] = [];
    const toExpose: Point[] = [];
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const idx = y * state.width + x;
        const target = state.cellData[idx].openState;
        if (target === OpenState.OPENED) {
          if (this.flagged[idx]) {
            this.setCellFlagged({x, y}, false, attributes);
          }
          if (!this.opened[idx]) {
            toExpose.push(new Point(x, y));
          }
        } else {
          if (this.opened[idx]) {
            toHide.push(new Point(x, y));
            this.emitCellEvent(idx, {x, y}, CellEventType.CLOSE, attributes);
            this.opened[idx] = false;
            this.values[idx] = CellVisibleState.UNKNOWN;
          }
          this.setCellFlagged({x, y}, target === OpenState.FLAGGED, attributes);
        }
      }
    }

    if (this.wasmGame) {
      if (toHide.length > 0) {
        this.wasmGame.hide_points(toHide);
      }
      if (toExpose.length > 0) {
        this.wasmGame.expose_points(toExpose);
      }
    }

    this.syncFromWasm(attributes);
    if (needsReset && state.elapsedTime) {
      this.accumulatedElapsedMs = state.elapsedTime;
    }
    if (this.complete || this.exploded) {
      this.stopClock();
      this.emitBoardEvent(BoardEventType.TIME_ELAPSED, attributes);
    }
  }

  addBoardListener(listener: GameBoardListener): void {
    this.boardListeners.push(listener);
  }

  addCellListener(listener: GameCellListener): void {
    this.cellListeners.push(listener);
  }

  private freeWasmGame(): void {
    this.stopClock();
    this.wasmGame?.free();
    this.wasmGame = undefined;
  }

  private initEmptyState(
    width: number,
    height: number,
    mineCount: number,
    initialClick: OpeningRestrictions,
  ): void {
    this.width = width;
    this.height = height;
    this.mineCount = mineCount;
    this.initialClick = initialClick;

    const size = width * height;
    this.opened = new Array<boolean>(size).fill(false);
    this.flagged = new Array<boolean>(size).fill(false);
    this.wrong = new Array<boolean>(size).fill(false);
    this.pressed = new Array<boolean>(size).fill(false);
    this.values = new Array<CellVisibleState>(size).fill(
      CellVisibleState.UNKNOWN,
    );

    this.flagCount = 0;
    this.started = false;
    this.exploded = false;
    this.complete = false;
    this.accumulatedElapsedMs = 0;
    this.clockStartedAt = undefined;
  }

  private materializeGame(firstClick: Position): void {
    const config = BoardConfig.from_dimensions(
      new Dimensions(this.width, this.height),
      this.mineCount,
    );
    switch (this.initialClick) {
      case OpeningRestrictions.ZERO:
        this.wasmGame = WasmGame.random_zero_region(
          config,
          new Point(firstClick.x, firstClick.y),
          fillRandomBytes,
        );
        break;
      case OpeningRestrictions.NO_MINE:
        this.wasmGame = WasmGame.random_safe_cell(
          config,
          new Point(firstClick.x, firstClick.y),
          fillRandomBytes,
        );
        break;
      case OpeningRestrictions.ANY:
        this.wasmGame = WasmGame.random_unconstrained(config, fillRandomBytes);
        break;
    }
  }

  private openPoints(points: Position[]): void {
    if (!this.wasmGame || points.length === 0) {
      return;
    }
    this.wasmGame.expand_points(points.map(p => new Point(p.x, p.y)));
    this.syncFromWasm();
  }

  private syncFromWasm(attributes?: Record<string, unknown>): void {
    if (!this.wasmGame) {
      return;
    }

    let anyOpened = false;
    let openedSafe = false;
    let openedMine = false;
    let anyMineOpenNow = false;

    const wasmCells = this.wasmGame.cells();
    for (const boardCell of wasmCells) {
      const pt = boardCell.point();
      const val = boardCell.value();
      try {
        const idx = pt.y * this.width + pt.x;
        const kind = val.kind();
        if (kind === CellKind.Mine) {
          anyMineOpenNow = true;
        }
        if (!this.opened[idx] && kind !== CellKind.Unknown) {
          if (this.flagged[idx]) {
            this.setCellFlagged({x: pt.x, y: pt.y}, false, attributes);
          }
          this.opened[idx] = true;
          this.pressed[idx] = false;
          if (kind === CellKind.Mine) {
            this.values[idx] = CellVisibleState.MINE;
            openedMine = true;
          } else {
            this.values[idx] = (val.opened_count() ?? 0) as CellVisibleState;
            openedSafe = true;
          }
          anyOpened = true;
          this.emitCellEvent(
            idx,
            {x: pt.x, y: pt.y},
            CellEventType.OPEN,
            attributes,
          );
        }
      } finally {
        val.free();
        pt.free();
        boardCell.free();
      }
    }

    if (openedSafe && !this.started) {
      this.started = true;
      this.startClock();
      this.emitBoardEvent(BoardEventType.FIRST_MOVE, attributes);
    }
    if (anyOpened) {
      this.emitBoardEvent(BoardEventType.CELLS_OPENED, attributes);
    }

    const wasExploded = this.exploded;
    const wasComplete = this.complete;
    if (openedMine && !wasExploded) {
      this.exploded = true;
      this.stopClock();
      this.emitBoardEvent(BoardEventType.EXPLODE, attributes);
    } else if (!anyMineOpenNow && wasExploded) {
      this.exploded = false;
      this.startClock();
      this.emitBoardEvent(BoardEventType.UNEXPLODE, attributes);
    }

    const isWon = this.wasmGame.is_won();
    if (isWon && !wasComplete) {
      this.complete = true;
      this.stopClock();
      this.emitBoardEvent(BoardEventType.COMPLETE, attributes);
    } else if (!isWon && wasComplete) {
      this.complete = false;
      this.startClock();
      this.emitBoardEvent(BoardEventType.UNCOMPLETE, attributes);
    }
  }

  private matchesExistingMines(state: KnownBoardState): boolean {
    if (
      !this.wasmGame ||
      state.width !== this.width ||
      state.height !== this.height
    ) {
      return false;
    }
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const expected = state.cellData[y * state.width + x].isMine;
        if (this.wasmGame.is_mine(new Point(x, y)) !== expected) {
          return false;
        }
      }
    }
    return true;
  }

  private setPressed(pos: Position, idx: number, pressed: boolean): void {
    const nextPressed = pressed && !this.opened[idx] && !this.flagged[idx];
    if (this.pressed[idx] !== nextPressed) {
      this.pressed[idx] = nextPressed;
      this.emitCellEvent(idx, pos, CellEventType.PRESS);
    }
  }

  private forEachNeighbor(
    pos: Position,
    fn: (neighborPos: Position, neighborIndex: number) => void,
  ): void {
    const minX = Math.max(pos.x - 1, 0);
    const maxX = Math.min(pos.x + 1, this.width - 1);
    const minY = Math.max(pos.y - 1, 0);
    const maxY = Math.min(pos.y + 1, this.height - 1);
    for (let ny = minY; ny <= maxY; ny++) {
      for (let nx = minX; nx <= maxX; nx++) {
        if (nx !== pos.x || ny !== pos.y) {
          fn({x: nx, y: ny}, ny * this.width + nx);
        }
      }
    }
  }

  private indexOf(pos: Position): number {
    return pos.y * this.width + pos.x;
  }

  private cellStateAt(idx: number, pos: Position): GameCellState {
    return {
      position: pos,
      isOpened: this.opened[idx],
      isFlagged: this.flagged[idx],
      isWrong: this.wrong[idx],
      isPressed: this.pressed[idx],
      value: this.values[idx],
    };
  }

  private emitCellEvent(
    idx: number,
    pos: Position,
    type: CellEventType,
    attributes?: Record<string, unknown>,
  ): void {
    const event: GameCellEvent = {
      cell: this.cellStateAt(idx, pos),
      type,
      attributes,
    };
    for (const listener of this.cellListeners) {
      listener(event);
    }
  }

  private emitBoardEvent(
    type: BoardEventType,
    attributes?: Record<string, unknown>,
  ): void {
    const event: BoardEvent = {type, attributes};
    for (const listener of this.boardListeners) {
      listener(event);
    }
  }

  private startClock(): void {
    if (this.clockStartedAt !== undefined) {
      return;
    }
    this.clockStartedAt = Date.now();
    this.timerId = setInterval(() => {
      this.emitBoardEvent(BoardEventType.TIME_ELAPSED);
    }, CLOCK_INTERVAL_MS);
  }

  private stopClock(): void {
    if (this.clockStartedAt !== undefined) {
      this.accumulatedElapsedMs += Date.now() - this.clockStartedAt;
      this.clockStartedAt = undefined;
    }
    if (this.timerId !== undefined) {
      clearInterval(this.timerId);
      this.timerId = undefined;
    }
  }
}
