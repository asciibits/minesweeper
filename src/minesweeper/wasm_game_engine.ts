import {
  AdvanceStop,
  Board,
  BoardConfig,
  BoardHunter,
  Cell,
  ChordStrategy,
  DifficultyLevel,
  Dimensions,
  Hint,
  HintOptions,
  HuntCriteria,
  LevelGranularity,
  MineField,
  Point,
  SolveDepth,
  SolveOptions,
  Game as WasmGame,
} from 'minesweeper_solver_wasm';
import {
  AdvanceToLevelResult,
  AutoPlayChordStrategy,
  AutoPlayConfig,
  BoardCriteriaConfig,
  BoardEvent,
  BoardEventType,
  BoardStats,
  CellEventType,
  CellVisibleState,
  CellProbabilityInfo,
  FateMode,
  GameBoardListener,
  GameCellEvent,
  GameCellListener,
  GameCellState,
  GameConfig,
  GameEngine,
  HintStatus,
  MAX_DIFFICULTY_SCORE,
  OpeningRestrictions,
  PlayerHintInfo,
  Position,
  SolverInferences,
} from './game_engine.js';
import {HuntRequest, HuntResult} from './hunt_worker.js';
import {
  KnownBoardState,
  OpenState,
  ViewBoardState,
} from './minesweeper_storage.js';
import {fillRandomBytes} from '../util/random.js';

const CLOCK_INTERVAL_MS = 200;

export function maxBbbvForCells(cellCount: number): number {
  return Math.floor(cellCount * 0.75);
}

export function toWasmChordStrategy(
  strategy: AutoPlayChordStrategy,
): ChordStrategy {
  switch (strategy) {
    case 'LOCAL':
      return ChordStrategy.Local;
    case 'SKILLED':
      return ChordStrategy.Skilled;
    case 'AGGRESSIVE':
      return ChordStrategy.Aggressive;
    case 'NONE':
    default:
      return ChordStrategy.None;
  }
}

export function buildHintOptions(
  config?: Partial<AutoPlayConfig>,
): HintOptions {
  const options = new HintOptions();
  const chordStrategy = toWasmChordStrategy(config?.chordStrategy ?? 'NONE');
  options.with_chord_strategy(chordStrategy);
  const includeMines =
    config?.flagLevel === 'NO_FLAGS'
      ? false
      : (config?.includeRelatedMines ?? false);
  options.with_mines(includeMines);
  const solveOptions = new SolveOptions();
  solveOptions.with_max_duration_ms(150);
  solveOptions.with_level_granularity(LevelGranularity.Detailed);
  options.with_solve_options(solveOptions);
  solveOptions.free();
  return options;
}

export function buildHuntCriteria(
  boardCriteria?: BoardCriteriaConfig,
  cellCount?: number,
): HuntCriteria {
  const criteria = boardCriteria?.noGuess
    ? HuntCriteria.no_guess()
    : new HuntCriteria();
  const minScore =
    boardCriteria && boardCriteria.minDifficulty > 0
      ? boardCriteria.minDifficulty
      : undefined;
  const maxScore =
    boardCriteria && boardCriteria.maxDifficulty < MAX_DIFFICULTY_SCORE
      ? boardCriteria.maxDifficulty
      : undefined;
  if (minScore !== undefined || maxScore !== undefined) {
    criteria.with_difficulty_score(minScore, maxScore);
  }
  const bbbvLimit =
    cellCount !== undefined ? maxBbbvForCells(cellCount) : undefined;
  const minBbbv =
    boardCriteria?.minBbbv !== undefined && boardCriteria.minBbbv > 0
      ? boardCriteria.minBbbv
      : undefined;
  const maxBbbv =
    boardCriteria?.maxBbbv !== undefined &&
    (bbbvLimit === undefined || boardCriteria.maxBbbv < bbbvLimit)
      ? boardCriteria.maxBbbv
      : undefined;
  if (minBbbv !== undefined || maxBbbv !== undefined) {
    criteria.with_bbbv(minBbbv, maxBbbv);
  }
  for (const [levelStr, rule] of Object.entries(
    boardCriteria?.levelRules ?? {},
  )) {
    const level = Number(levelStr) as DifficultyLevel;
    if (rule === 'PROHIBITED') {
      criteria.with_waves(level, undefined, 0);
    } else if (rule === 'REQUIRED') {
      criteria.with_waves(level, 1, undefined);
    }
  }
  return criteria;
}

function hasActiveBoardCriteria(
  boardCriteria?: BoardCriteriaConfig,
  cellCount?: number,
): boolean {
  if (!boardCriteria) return false;
  const bbbvLimit =
    cellCount !== undefined ? maxBbbvForCells(cellCount) : undefined;
  if (
    boardCriteria.noGuess ||
    boardCriteria.minDifficulty > 0 ||
    boardCriteria.maxDifficulty < MAX_DIFFICULTY_SCORE ||
    (boardCriteria.minBbbv !== undefined && boardCriteria.minBbbv > 0) ||
    (boardCriteria.maxBbbv !== undefined &&
      (bbbvLimit === undefined || boardCriteria.maxBbbv < bbbvLimit))
  ) {
    return true;
  }
  return Object.values(boardCriteria.levelRules).some(
    rule => rule !== 'ALLOWED',
  );
}

/**
 * Runs a warmed-up median calibration benchmark and returns microseconds per
 * cell.
 */
export function calibrateHuntSpeed(): number {
  const hunter = new BoardHunter(BoardConfig.expert(), new HuntCriteria());
  try {
    // Discard one cold run so WASM/JIT warmup doesn't skew the estimate.
    hunter.calibrate();
    const samples: number[] = [];
    for (let i = 0; i < 5; i++) {
      samples.push(hunter.calibrate());
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)];
  } finally {
    hunter.free();
  }
}

/** Estimates hunt duration in ms, or undefined if criteria are unsatisfiable. */
export function estimateHuntDurationMs(
  config: GameConfig,
  usPerCell: number,
): number | undefined {
  const cellCount = config.width * config.height;
  if (!hasActiveBoardCriteria(config.boardCriteria, cellCount)) {
    return 0;
  }
  const boardConfig = BoardConfig.from_dimensions(
    new Dimensions(config.width, config.height),
    config.mines,
  );
  const criteria = buildHuntCriteria(config.boardCriteria, cellCount);
  const estimate = criteria.estimate_for_with_us_per_cell(
    boardConfig,
    usPerCell,
  );
  try {
    return estimate.expected_duration_ms();
  } finally {
    estimate.free();
  }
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
  private boardCriteria?: BoardCriteriaConfig;
  private firstClick?: Position;
  private huntedDifficultyScore?: number;
  private difficultyEvaluated = false;
  private huntStats?: {attempts: number; durationMs: number};

  private opened: boolean[] = [false];
  private flagged: boolean[] = [false];
  private walled: boolean[] = [false];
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
  private fateMode: FateMode = 'NORMAL';

  private readonly boardListeners: GameBoardListener[] = [];
  private readonly cellListeners: GameCellListener[] = [];

  constructor(
    private readonly huntBoard?: (req: HuntRequest) => Promise<HuntResult>,
  ) {}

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

  getStartTime(): number | undefined {
    return this.clockStartedAt;
  }

  getAccumulatedElapsedTime(): number {
    return this.accumulatedElapsedMs;
  }

  setTiming(accumulatedElapsedMs: number, startTimeMs?: number): void {
    this.accumulatedElapsedMs = Math.max(0, Math.trunc(accumulatedElapsedMs));
    if (startTimeMs !== undefined && !this.complete && !this.exploded) {
      this.startClock();
      this.clockStartedAt = Math.min(startTimeMs, Date.now());
    } else {
      this.clockStartedAt = undefined;
    }
    this.emitBoardEvent(BoardEventType.TIME_ELAPSED);
  }

  pause(): void {
    this.stopClock();
  }

  resume(): void {
    if (this.isStarted() && !this.isComplete() && !this.isExploded()) {
      this.startClock();
    }
  }

  setFateMode(fate: FateMode): void {
    this.fateMode = fate;
  }

  getBoardStats(): BoardStats | undefined {
    if (!this.wasmGame || !this.started) {
      return undefined;
    }
    if (
      this.huntedDifficultyScore === undefined &&
      !this.difficultyEvaluated &&
      this.firstClick
    ) {
      this.difficultyEvaluated = true;
      this.huntedDifficultyScore = this.evaluateDifficultyScore(
        this.firstClick,
      );
    }
    const bbbv = this.wasmGame.bbbv();
    return {
      bbbv,
      difficultyScore: this.huntedDifficultyScore,
      huntStats: this.huntStats,
    };
  }

  private evaluateDifficultyScore(start: Position): number | undefined {
    if (!this.wasmGame) {
      return undefined;
    }
    const dims = this.wasmGame.dimensions();
    const mines = this.wasmGame.mines();
    const walls = this.wasmGame.walls();
    const board = Board.from_points_with_walls(dims, mines, walls);
    const pt = new Point(start.x, start.y);
    try {
      const result = board.evaluate_difficulty_with_timeout(pt, 150);
      if (!result) {
        return undefined;
      }
      try {
        return result.difficulty_score();
      } finally {
        result.free();
      }
    } finally {
      pt.free();
      board.free();
    }
  }

  getFirstClick(): Position | undefined {
    return this.firstClick;
  }

  getHintStatus(): HintStatus | undefined {
    if (!this.wasmGame || this.exploded || this.complete) {
      return undefined;
    }
    const opt = HintOptions.easiest();
    const solveOptions = new SolveOptions();
    solveOptions.with_max_duration_ms(150);
    solveOptions.with_level_granularity(LevelGranularity.Detailed);
    opt.with_solve_options(solveOptions);
    solveOptions.free();
    let hint: Hint | undefined;
    try {
      hint = this.wasmGame.hint_with_options(opt);
    } finally {
      opt.free();
    }
    if (!hint) {
      return undefined;
    }
    try {
      const isLogical = hint.is_logical();
      let isEstimated: boolean | undefined = undefined;
      if (!isLogical) {
        const pt = hint.point();
        try {
          const prob = this.wasmGame.cell_probability(pt);
          try {
            isEstimated = !prob.is_exact();
          } finally {
            prob.free();
          }
        } finally {
          pt.free();
        }
      }
      return {
        isLogical,
        level: hint.level(),
        probability: hint.probability(),
        isEstimated,
      };
    } finally {
      hint.free();
    }
  }

  getPlayerHint(autoPlayConfig?: AutoPlayConfig): PlayerHintInfo | undefined {
    if (!this.wasmGame || this.exploded || this.complete) {
      return undefined;
    }
    const opt = autoPlayConfig
      ? buildHintOptions(autoPlayConfig)
      : HintOptions.easiest();
    if (!autoPlayConfig) {
      const solveOptions = new SolveOptions();
      solveOptions.with_max_duration_ms(150);
      solveOptions.with_level_granularity(LevelGranularity.Detailed);
      opt.with_solve_options(solveOptions);
      solveOptions.free();
    }
    let hint: Hint | undefined;
    try {
      hint = this.wasmGame.hint_with_options(opt);
    } finally {
      opt.free();
    }
    if (!hint) {
      return undefined;
    }
    const pt = hint.point();
    const minePts = hint.mines();
    try {
      const mines = minePts.map(mp => {
        try {
          return {x: mp.x, y: mp.y};
        } finally {
          mp.free();
        }
      });
      return {
        position: {x: pt.x, y: pt.y},
        isChord: hint.is_chord(),
        isLogical: hint.is_logical(),
        level: hint.level(),
        probability: hint.probability(),
        mines,
      };
    } finally {
      pt.free();
      hint.free();
    }
  }

  getDirectBasicMines(): Position[] {
    if (!this.wasmGame || this.exploded || this.complete) {
      return [];
    }
    const pts = this.wasmGame.direct_basic_mines();
    return pts
      .map(pt => {
        try {
          return {x: pt.x, y: pt.y};
        } finally {
          pt.free();
        }
      })
      .filter(pos => {
        const idx = this.indexOf(pos);
        return !this.opened[idx] && !this.flagged[idx];
      });
  }

  getInferences(): SolverInferences {
    if (!this.wasmGame || this.exploded || this.complete) {
      return {safe: [], mines: []};
    }
    this.wasmGame.solve_with_timeout(150);
    const safePts = this.wasmGame.inferred_safe_cells();
    const minePts = this.wasmGame.inferred_mine_cells();
    const safe = safePts.map(pt => {
      try {
        return {x: pt.x, y: pt.y};
      } finally {
        pt.free();
      }
    });
    const mines = minePts.map(pt => {
      try {
        return {x: pt.x, y: pt.y};
      } finally {
        pt.free();
      }
    });
    return {safe, mines};
  }

  getProbabilities(): (CellProbabilityInfo | undefined)[] {
    const size = this.width * this.height;
    const probs = new Array<CellProbabilityInfo | undefined>(size).fill(
      undefined,
    );
    if (!this.wasmGame || this.exploded || this.complete) {
      return probs;
    }
    this.wasmGame.calculate_probabilities_with_timeout(150);
    for (let y = 0, idx = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, idx++) {
        if (this.opened[idx] || this.walled[idx]) {
          continue;
        }
        const prob = this.wasmGame.cell_probability(new Point(x, y));
        try {
          const value = prob.value();
          if (value !== undefined) {
            probs[idx] = {
              probability: value,
              isEstimated: !prob.is_exact(),
            };
          }
        } finally {
          prob.free();
        }
      }
    }
    return probs;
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

  openCell(
    pos: Position,
    attributes?: Record<string, unknown>,
  ): void | Promise<void> {
    const idx = this.indexOf(pos);
    if (this.opened[idx] || this.flagged[idx] || this.walled[idx]) {
      return;
    }
    if (!this.wasmGame) {
      this.firstClick = {x: pos.x, y: pos.y};
      if (
        this.huntBoard &&
        hasActiveBoardCriteria(this.boardCriteria, this.width * this.height) &&
        this.boardCriteria
      ) {
        return this.huntAndOpen(pos, this.boardCriteria);
      }
      this.materializeGame(pos);
    } else if (!this.started && !this.firstClick) {
      this.firstClick = {x: pos.x, y: pos.y};
    }
    this.openPoints([pos], attributes);
  }

  openAutoPlayCell(pos: Position, attributes?: Record<string, unknown>): void {
    const idx = this.indexOf(pos);
    if (
      !this.wasmGame ||
      this.exploded ||
      this.complete ||
      this.opened[idx] ||
      this.walled[idx]
    ) {
      return;
    }
    if (this.flagged[idx]) {
      this.setCellFlagged(pos, false, attributes);
    }
    this.openPoints([pos], attributes);
  }

  chordAutoPlayCell(pos: Position, attributes?: Record<string, unknown>): void {
    const idx = this.indexOf(pos);
    if (
      !this.wasmGame ||
      this.exploded ||
      this.complete ||
      !this.opened[idx] ||
      this.walled[idx] ||
      this.values[idx] < 0
    ) {
      return;
    }
    this.forEachNeighbor(pos, (np, ni) => {
      if (
        !this.opened[ni] &&
        !this.walled[ni] &&
        this.flagged[ni] &&
        !this.wasmGame!.is_mine_at(np.x, np.y)
      ) {
        this.setCellFlagged(np, false, attributes);
      }
    });
    this.chordCell(pos, attributes);
  }

  autoPlayUntil(
    targetLevel: number,
    autoPlayConfig?: AutoPlayConfig,
    attributes?: Record<string, unknown>,
  ): number {
    if (!this.wasmGame || !this.started || this.exploded || this.complete) {
      return 0;
    }
    const config: AutoPlayConfig = autoPlayConfig ?? {
      chordStrategy: 'NONE',
      includeRelatedMines: false,
      flagLevel: 'FULL_FLAGS',
    };
    let moves = 0;
    const newlyFlagged: Position[] = [];
    const maxMoves = this.width * this.height;
    while (moves < maxMoves && !this.wasmGame.is_won()) {
      const hint = this.getPlayerHint(config);
      if (!hint) {
        break;
      }
      const isLogical = hint.isLogical;
      const level = hint.level;
      if (!isLogical || level === undefined || level >= targetLevel) {
        break;
      }
      const isChord = hint.isChord;
      const x = hint.position.x;
      const y = hint.position.y;
      if (isChord) {
        const mineKeys = new Set<number>();
        for (const mPos of hint.mines) {
          const mIdx = this.indexOf(mPos);
          mineKeys.add(mIdx);
          if (config.flagLevel !== 'NO_FLAGS') {
            if (!this.opened[mIdx] && !this.flagged[mIdx]) {
              this.flagged[mIdx] = true;
              this.flagCount++;
              this.values[mIdx] = CellVisibleState.FLAG;
              newlyFlagged.push(mPos);
            }
          }
        }
        const toOpen: Point[] = [];
        this.forEachNeighbor({x, y}, (np, ni) => {
          if (
            !mineKeys.has(ni) &&
            !this.walled[ni] &&
            !this.wasmGame!.is_mine_at(np.x, np.y) &&
            !this.opened[ni]
          ) {
            toOpen.push(new Point(np.x, np.y));
          }
        });
        if (toOpen.length === 0) {
          break;
        }
        this.wasmGame.expand_points(toOpen);
        moves++;
      } else {
        if (config.flagLevel !== 'NO_FLAGS') {
          for (const mPos of hint.mines) {
            const mIdx = this.indexOf(mPos);
            if (!this.opened[mIdx] && !this.flagged[mIdx]) {
              this.flagged[mIdx] = true;
              this.flagCount++;
              this.values[mIdx] = CellVisibleState.FLAG;
              newlyFlagged.push(mPos);
            }
          }
        }
        this.wasmGame.expand_point(x, y);
        moves++;
      }

      if (config.flagLevel === 'FULL_FLAGS') {
        const basicMines = this.getDirectBasicMines();
        for (const mPos of basicMines) {
          const mIdx = this.indexOf(mPos);
          if (!this.opened[mIdx] && !this.flagged[mIdx]) {
            this.flagged[mIdx] = true;
            this.flagCount++;
            this.values[mIdx] = CellVisibleState.FLAG;
            newlyFlagged.push(mPos);
          }
        }
      }
    }
    if (newlyFlagged.length > 0) {
      for (const mPos of newlyFlagged) {
        const mIdx = this.indexOf(mPos);
        if (this.flagged[mIdx]) {
          this.emitCellEvent(mIdx, mPos, CellEventType.FLAG, attributes);
        }
      }
      this.emitBoardEvent(BoardEventType.MINE_COUNT_CHANGED, attributes);
    }
    if (moves > 0) {
      this.syncFromWasm(attributes);
    }
    return moves;
  }

  verifyPracticeLevel(targetLevel: number): boolean {
    if (!this.wasmGame || !this.started || this.exploded || this.complete) {
      return false;
    }
    return this.wasmGame.verify_practice_level_with_timeout(
      targetLevel as DifficultyLevel,
      5000,
    );
  }

  advanceToLevelWithBasicFlags(targetLevel: number): AdvanceToLevelResult {
    if (!this.wasmGame || !this.started || this.exploded || this.complete) {
      return {reachedTarget: false};
    }
    const result = this.wasmGame.advance_to_level_with_timeout(
      targetLevel as DifficultyLevel,
      5000,
    );
    const stop = result.stop();
    const nextHintLevel = result.next_hint_level();
    result.free();

    const basicOpts = new SolveOptions();
    basicOpts.with_solve_depth(SolveDepth.Basic);
    try {
      this.wasmGame.solve_with_options(basicOpts);
    } finally {
      basicOpts.free();
    }

    const minePts = this.wasmGame.inferred_mine_cells();
    let flaggedAny = false;
    for (const mp of minePts) {
      try {
        const mPos = {x: mp.x, y: mp.y};
        const mIdx = this.indexOf(mPos);
        if (!this.opened[mIdx] && !this.flagged[mIdx]) {
          this.flagged[mIdx] = true;
          this.flagCount++;
          this.values[mIdx] = CellVisibleState.FLAG;
          this.emitCellEvent(mIdx, mPos, CellEventType.FLAG);
          flaggedAny = true;
        }
      } finally {
        mp.free();
      }
    }
    if (flaggedAny) {
      this.emitBoardEvent(BoardEventType.MINE_COUNT_CHANGED);
    }

    this.syncFromWasm();
    this.accumulatedElapsedMs = 0;
    if (this.started && !this.complete && !this.exploded) {
      this.clockStartedAt = Date.now();
    }
    this.emitBoardEvent(BoardEventType.TIME_ELAPSED);
    return {
      reachedTarget: stop === AdvanceStop.ReachedTarget,
      nextHintLevel,
    };
  }

  private async huntAndOpen(
    pos: Position,
    boardCriteria: BoardCriteriaConfig,
  ): Promise<void> {
    const startedAt = Date.now();
    const result = await this.huntBoard!({
      width: this.width,
      height: this.height,
      mines: this.mineCount,
      firstClick: pos,
      initialClick: this.initialClick,
      boardCriteria,
    });
    const durationMs = Date.now() - startedAt;
    this.huntStats =
      result.attempts !== undefined
        ? {attempts: result.attempts, durationMs}
        : undefined;
    const minePoints: Point[] = [];
    for (let y = 0, i = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        if (result.mineMap[i] === 1) {
          minePoints.push(new Point(x, y));
        }
      }
    }
    this.huntedDifficultyScore = result.difficultyScore;
    this.wasmGame = WasmGame.from_points(
      new Dimensions(this.width, this.height),
      minePoints,
    );
    this.openPoints([pos]);
  }

  chordCell(pos: Position, attributes?: Record<string, unknown>): void {
    const idx = this.indexOf(pos);
    if (!this.opened[idx] || this.walled[idx] || this.values[idx] < 0) {
      return;
    }
    let flaggedNeighbors = 0;
    const toOpen: Position[] = [];
    this.forEachNeighbor(pos, (np, ni) => {
      if (this.flagged[ni]) {
        flaggedNeighbors++;
      } else if (!this.opened[ni] && !this.walled[ni]) {
        toOpen.push(np);
      }
    });
    if (flaggedNeighbors === this.values[idx] && toOpen.length > 0) {
      this.openPoints(toOpen, attributes);
    }
  }

  setCellFlagged(
    pos: Position,
    flagged: boolean,
    attributes?: Record<string, unknown>,
  ): void {
    const idx = this.indexOf(pos);
    if (this.opened[idx] || this.walled[idx] || this.flagged[idx] === flagged) {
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
    if (this.walled[idx]) {
      return;
    }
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
        if (!this.opened[idx] && !this.flagged[idx] && !this.walled[idx]) {
          this.setCellFlagged({x, y}, true, {EXPOSING: true});
        }
      }
    }
  }

  exposeExplodedBoard(): void {
    if (!this.wasmGame) {
      return;
    }
    const mines = this.wasmGame.mine_map();
    for (let y = 0, idx = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, idx++) {
        const pos = {x, y};
        if (this.walled[idx]) {
          continue;
        }
        const isMine = mines[idx] === 1;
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
      config.boardCriteria,
    );
    this.emitBoardEvent(BoardEventType.RESET);
  }

  getBoardState(): KnownBoardState {
    const mines = this.wasmGame?.mine_map();
    const cellData = [];
    for (let idx = 0; idx < this.width * this.height; idx++) {
      const isWall = this.walled[idx];
      const isMine = !isWall && mines ? mines[idx] === 1 : false;
      const openState = isWall
        ? OpenState.CLOSED
        : this.opened[idx]
          ? OpenState.OPENED
          : this.flagged[idx]
            ? OpenState.FLAGGED
            : OpenState.CLOSED;
      cellData.push(
        isWall ? {isMine: false, isWall: true, openState} : {isMine, openState},
      );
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
      const wallPoints: Point[] = [];
      const walls = new Array<boolean>(state.width * state.height).fill(false);
      let mineCount = 0;
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          const idx = y * state.width + x;
          const cell = state.cellData[idx];
          if (cell.isWall) {
            walls[idx] = true;
            wallPoints.push(new Point(x, y));
          } else if (cell.isMine) {
            mineCount++;
            minePoints.push(new Point(x, y));
          }
        }
      }
      this.wasmGame = WasmGame.from_points_with_walls(
        new Dimensions(state.width, state.height),
        minePoints,
        wallPoints,
      );
      this.initEmptyState(
        state.width,
        state.height,
        mineCount,
        this.initialClick,
        undefined,
        walls,
      );
      this.emitBoardEvent(BoardEventType.RESET, attributes);
    } else {
      this.clearWrongStates();
    }

    const toHide: Point[] = [];
    const toExpose: Point[] = [];
    let hasOpenedSafe = false;
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const idx = y * state.width + x;
        const cell = state.cellData[idx];
        if (cell.isWall) {
          continue;
        }
        const target = cell.openState;
        if (target === OpenState.OPENED) {
          if (!cell.isMine) {
            hasOpenedSafe = true;
          }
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
    if (!hasOpenedSafe) {
      this.started = false;
      this.firstClick = undefined;
      this.stopClock();
      this.accumulatedElapsedMs = 0;
      this.emitBoardEvent(BoardEventType.TIME_ELAPSED, attributes);
    } else {
      if (state.startPos) {
        if (
          !this.firstClick ||
          this.firstClick.x !== state.startPos.x ||
          this.firstClick.y !== state.startPos.y
        ) {
          this.firstClick = {x: state.startPos.x, y: state.startPos.y};
          this.huntedDifficultyScore = undefined;
          this.difficultyEvaluated = false;
        }
      }
      if (needsReset && state.elapsedTime) {
        this.accumulatedElapsedMs = state.elapsedTime;
      }
    }
    if (this.complete || this.exploded) {
      this.stopClock();
      this.emitBoardEvent(BoardEventType.TIME_ELAPSED, attributes);
    }
  }

  applyViewBoardState(
    viewState: ViewBoardState,
    attributes?: Record<string, unknown>,
    options?: {noGuess?: boolean},
  ): void {
    const field = new MineField(
      new Dimensions(viewState.width, viewState.height),
      viewState.mineCount,
    );
    const cells: Cell[] = [];
    const exposed: Point[] = [];
    for (let y = 0; y < viewState.height; y++) {
      for (let x = 0; x < viewState.width; x++) {
        const cell = viewState.cells[y * viewState.width + x];
        if (cell?.kind === 'opened') {
          cells.push(Cell.opened(new Point(x, y), cell.adjacentMines));
          exposed.push(new Point(x, y));
        } else if (cell?.kind === 'wall') {
          cells.push(Cell.wall(new Point(x, y)));
        } else if (cell?.kind === 'mine') {
          cells.push(Cell.mine(new Point(x, y)));
          exposed.push(new Point(x, y));
        }
      }
    }
    let nextWasmGame: WasmGame;
    try {
      if (cells.length > 0) {
        field.set_cells(cells);
      }
      if (options?.noGuess) {
        const board = field.sample_no_guess_board_with_timeout(
          5000,
          fillRandomBytes,
        );
        try {
          nextWasmGame = WasmGame.from_board_with_exposed(board, exposed);
        } finally {
          // from_board_with_exposed consumes board via wasm-bindgen
        }
      } else {
        nextWasmGame = WasmGame.from_mine_field_with_timeout(
          field,
          3000,
          fillRandomBytes,
        );
      }
    } finally {
      field.free();
    }
    this.freeWasmGame();
    this.wasmGame = nextWasmGame;

    const walls = new Array<boolean>(viewState.width * viewState.height).fill(
      false,
    );
    const visible = this.wasmGame.visible_cells();
    for (let i = 0; i < walls.length; i++) {
      if (visible[i] === -3) {
        walls[i] = true;
      }
    }

    this.initEmptyState(
      viewState.width,
      viewState.height,
      viewState.mineCount,
      this.initialClick,
      undefined,
      walls,
    );
    this.emitBoardEvent(BoardEventType.RESET, attributes);

    for (let y = 0; y < viewState.height; y++) {
      for (let x = 0; x < viewState.width; x++) {
        const idx = y * viewState.width + x;
        const cell = viewState.cells[idx];
        if (cell?.kind === 'flag') {
          this.setCellFlagged({x, y}, true, attributes);
        }
      }
    }

    this.syncFromWasm(attributes);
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
    boardCriteria?: BoardCriteriaConfig,
    walls?: boolean[],
  ): void {
    this.width = width;
    this.height = height;
    this.mineCount = mineCount;
    this.initialClick = initialClick;
    this.boardCriteria = boardCriteria;

    const size = width * height;
    this.opened = new Array<boolean>(size).fill(false);
    this.flagged = new Array<boolean>(size).fill(false);
    this.walled =
      walls && walls.length === size
        ? walls.slice()
        : new Array<boolean>(size).fill(false);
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
    this.firstClick = undefined;
    this.huntedDifficultyScore = undefined;
    this.difficultyEvaluated = false;
    this.huntStats = undefined;
  }

  private materializeGame(firstClick: Position): void {
    const config = BoardConfig.from_dimensions(
      new Dimensions(this.width, this.height),
      this.mineCount,
    );
    if (hasActiveBoardCriteria(this.boardCriteria, this.width * this.height)) {
      const criteria = buildHuntCriteria(
        this.boardCriteria,
        this.width * this.height,
      );
      if (this.initialClick === OpeningRestrictions.ZERO) {
        criteria.with_fixed_zero_region(new Point(firstClick.x, firstClick.y));
      } else if (this.initialClick === OpeningRestrictions.NO_MINE) {
        criteria.with_fixed_safe_cell(new Point(firstClick.x, firstClick.y));
      }
      const hunter = new BoardHunter(config, criteria);
      try {
        const hunted = hunter.hunt(fillRandomBytes);
        this.huntedDifficultyScore = hunted.difficulty_score();
        this.wasmGame = hunted.into_game();
      } finally {
        hunter.free();
      }
      return;
    }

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

  private openPoints(
    points: Position[],
    attributes?: Record<string, unknown>,
  ): void {
    if (!this.wasmGame || points.length === 0) {
      return;
    }
    this.applyFate(points);
    this.wasmGame.expand_points(points.map(p => new Point(p.x, p.y)));
    this.syncFromWasm(attributes);
  }

  private applyFate(points: Position[]): void {
    if (
      this.fateMode === 'NORMAL' ||
      !this.wasmGame ||
      (!this.started && this.initialClick !== OpeningRestrictions.ANY)
    ) {
      return;
    }
    this.wasmGame.solve_with_timeout(150);
    for (const pos of points) {
      const idx = this.indexOf(pos);
      if (this.opened[idx] || this.flagged[idx]) {
        continue;
      }
      const pt = new Point(pos.x, pos.y);
      try {
        let isUninferred = false;
        const boardCell = this.wasmGame.cell(pt);
        try {
          const inferred = boardCell.inferred();
          try {
            isUninferred = inferred.is_none();
          } finally {
            inferred.free();
          }
        } finally {
          boardCell.free();
        }
        if (!isUninferred) {
          continue;
        }
        try {
          if (this.fateMode === 'HEAVEN') {
            this.wasmGame.ensure_safe_with_timeout(pt, 150, fillRandomBytes);
          } else {
            this.wasmGame.ensure_mine_with_timeout(pt, 150, fillRandomBytes);
          }
        } catch {
          this.emitBoardEvent(BoardEventType.FATE_FAILED);
        }
      } finally {
        pt.free();
      }
    }
  }

  private syncFromWasm(attributes?: Record<string, unknown>): void {
    if (!this.wasmGame) {
      return;
    }

    let anyOpened = false;
    let openedSafe = false;
    let openedMine = false;
    let anyMineOpenNow = false;

    const visible = this.wasmGame.visible_cells();
    for (let y = 0, idx = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, idx++) {
        const v = visible[idx];
        if (v === -2) {
          anyMineOpenNow = true;
        }
        // -1 = Unknown, -2 = Mine, -3 = Wall, 0..=8 = Opened(n)
        if (!this.opened[idx] && !this.walled[idx] && v !== -1 && v !== -3) {
          if (this.flagged[idx]) {
            this.setCellFlagged({x, y}, false, attributes);
          }
          this.opened[idx] = true;
          this.pressed[idx] = false;
          if (v === -2) {
            this.values[idx] = CellVisibleState.MINE;
            openedMine = true;
          } else {
            this.values[idx] = v as CellVisibleState;
            openedSafe = true;
          }
          anyOpened = true;
          this.emitCellEvent(idx, {x, y}, CellEventType.OPEN, attributes);
        }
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
    const mines = this.wasmGame.mine_map();
    for (let i = 0; i < state.cellData.length; i++) {
      if (this.walled[i] !== !!state.cellData[i].isWall) {
        return false;
      }
      if (!this.walled[i] && (mines[i] === 1) !== state.cellData[i].isMine) {
        return false;
      }
    }
    return true;
  }

  private setPressed(pos: Position, idx: number, pressed: boolean): void {
    const nextPressed =
      pressed && !this.opened[idx] && !this.flagged[idx] && !this.walled[idx];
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
      isWall: this.walled[idx],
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
