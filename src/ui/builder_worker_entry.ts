import initWasm, {
  Board,
  BudgetPhase,
  Cell,
  ChordStrategy,
  DiagnoseOptions,
  DiagnosisStatus,
  Dimensions,
  Game as WasmGame,
  Hint,
  HintOptions,
  InvalidDiagnosis,
  LevelGranularity,
  MineField,
  Point,
  SolveOptions,
} from 'minesweeper_solver_wasm';
import {
  KnownBoardState,
  KnownCell,
  OpenState,
  ViewCell,
} from '../minesweeper/minesweeper_storage.js';
import {
  AnalyzeBoardRequest,
  AnalyzeBoardResponse,
  AnalyzeViewRequest,
  AnalyzeViewResponse,
  BuilderProbEntry,
  BuilderWorkerRequest,
  PlayHintStatusRequest,
  PlayHintStatusResponse,
  PlayPlayerHintRequest,
  PlayPlayerHintResponse,
  PlayProbabilitiesRequest,
  PlayProbabilitiesResponse,
  PlayRemainingDifficultyRequest,
  PlayRemainingDifficultyResponse,
  SampleViewBoardRequest,
  SampleViewBoardResponse,
  ViewBudgetPhase,
  ViewConflictInfo,
  ViewDiagnosisStatus,
} from '../minesweeper/builder_worker.js';
import {AutoPlayConfig} from '../minesweeper/game_engine.js';
import {fillRandomBytes} from '../util/random.js';

let wasmReady: Promise<unknown> | undefined;

const PHASE_BUDGETS = {
  1: {
    analysisTimeoutMs: 250,
    boundsSearchBudgetMs: 80,
    boundsProbeTimeoutMs: 25,
    sampleTimeoutMs: 150,
    probTimeoutMs: 150,
  },
  2: {
    analysisTimeoutMs: 5000,
    boundsSearchBudgetMs: 2000,
    boundsProbeTimeoutMs: 400,
    sampleTimeoutMs: 5000,
    probTimeoutMs: 5000,
  },
} as const;

function readFieldProbabilities(
  field: MineField,
  width: number,
  height: number,
): {probs: BuilderProbEntry[]; hasEstimated: boolean} {
  const size = width * height;
  const probs = new Array<BuilderProbEntry>(size).fill(undefined);
  let hasEstimated = false;
  for (let y = 0, idx = 0; y < height; y++) {
    for (let x = 0; x < width; x++, idx++) {
      const p = new Point(x, y);
      const prob = field.cell_probability(p);
      try {
        const value = prob.value();
        if (value !== undefined) {
          const isEstimated = !prob.is_exact();
          if (isEstimated) hasEstimated = true;
          probs[idx] = {probability: value, isEstimated};
        }
      } finally {
        prob.free();
        p.free();
      }
    }
  }
  return {probs, hasEstimated};
}

function countAdjacentMines(
  req: AnalyzeBoardRequest,
  x: number,
  y: number,
): number {
  let count = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= req.height) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= req.width) continue;
      const n = req.cellData[ny * req.width + nx];
      if (!n.isWall && n.isMine) count++;
    }
  }
  return count;
}

function handleAnalyzeBoard(req: AnalyzeBoardRequest): AnalyzeBoardResponse {
  const budget = PHASE_BUDGETS[req.phase];
  const mines: Point[] = [];
  const walls: Point[] = [];
  for (let y = 0; y < req.height; y++) {
    for (let x = 0; x < req.width; x++) {
      const c = req.cellData[y * req.width + x];
      if (c.isWall) walls.push(new Point(x, y));
      else if (c.isMine) mines.push(new Point(x, y));
    }
  }

  let probs: BuilderProbEntry[] | undefined;
  let needsPhase2 = false;
  if (req.computeProbs) {
    const cells: Cell[] = [];
    for (let y = 0, idx = 0; y < req.height; y++) {
      for (let x = 0; x < req.width; x++, idx++) {
        const c = req.cellData[idx];
        if (c.isWall) {
          cells.push(Cell.wall(new Point(x, y)));
        } else if (!c.isMine && c.openState === OpenState.OPENED) {
          // NOTE: Flags are strictly player marks and are NOT passed as mines.
          cells.push(
            Cell.opened(new Point(x, y), countAdjacentMines(req, x, y)),
          );
        }
      }
    }
    let field: MineField | undefined;
    try {
      field = MineField.from_cells(
        new Dimensions(req.width, req.height),
        mines.length,
        cells,
      );
      field.calculate_probabilities_with_timeout(budget.probTimeoutMs);
      const read = readFieldProbabilities(field, req.width, req.height);
      probs = read.probs;
      if (req.phase === 1 && read.hasEstimated) {
        needsPhase2 = true;
      }
    } catch {
      // Leave probs undefined on invalid/empty field.
    } finally {
      field?.free();
    }
  }

  let board: Board | undefined;
  try {
    const dims = new Dimensions(req.width, req.height);
    board = Board.from_points_with_walls(dims, mines, walls);
    const bbbv = board.bbbv();

    if (!req.startPos) {
      return {
        type: 'ANALYZE_BOARD',
        jobId: req.jobId,
        phase: req.phase,
        ok: true,
        bbbv,
        hasStart: false,
        probs,
        needsPhase2,
      };
    }

    const startPoint = new Point(req.startPos.x, req.startPos.y);
    let diff;
    try {
      diff = board.evaluate_difficulty_with_timeout(
        startPoint,
        budget.analysisTimeoutMs,
      );
      if (!diff) {
        return {
          type: 'ANALYZE_BOARD',
          jobId: req.jobId,
          phase: req.phase,
          ok: true,
          bbbv,
          hasStart: true,
          startValid: false,
          probs,
          needsPhase2,
        };
      }
      const peak = diff.peak_level();
      return {
        type: 'ANALYZE_BOARD',
        jobId: req.jobId,
        phase: req.phase,
        ok: true,
        bbbv,
        hasStart: true,
        startValid: true,
        score: diff.difficulty_score(),
        peak: peak !== undefined ? Number(peak) : undefined,
        guesses: diff.guesses(),
        probs,
        needsPhase2,
      };
    } finally {
      diff?.free();
      startPoint.free();
    }
  } catch {
    return {
      type: 'ANALYZE_BOARD',
      jobId: req.jobId,
      phase: req.phase,
      ok: false,
      probs,
      needsPhase2: false,
    };
  } finally {
    board?.free();
  }
}

function collectViewSolverCells(
  viewCells: ViewCell[],
  width: number,
  height: number,
  invalidIndices: Set<number>,
  excludeInvalid: boolean,
): {
  cells: Cell[];
  exposedMines: number;
  wallCount: number;
  openedCount: number;
} {
  const cells: Cell[] = [];
  let exposedMines = 0;
  let wallCount = 0;
  let openedCount = 0;
  for (let y = 0, idx = 0; y < height; y++) {
    for (let x = 0; x < width; x++, idx++) {
      const c = viewCells[idx];
      if (c.kind === 'wall') {
        wallCount++;
        cells.push(Cell.wall(new Point(x, y)));
      } else if (c.kind === 'mine') {
        exposedMines++;
        cells.push(Cell.mine(new Point(x, y)));
      } else if (c.kind === 'opened') {
        if (excludeInvalid && invalidIndices.has(idx)) {
          continue;
        }
        openedCount++;
        cells.push(Cell.opened(new Point(x, y), c.adjacentMines));
      }
      // NOTE: Flags are strictly player marks and are NOT passed as mines.
    }
  }
  return {cells, exposedMines, wallCount, openedCount};
}

function pointsToIndices(points: Point[], width: number): number[] {
  const indices: number[] = [];
  for (const p of points) {
    indices.push(p.y * width + p.x);
    p.free();
  }
  return indices;
}

function mapBudgetPhase(phase: BudgetPhase): ViewBudgetPhase {
  switch (phase) {
    case BudgetPhase.ComponentCheck:
      return 'component_check';
    case BudgetPhase.MusShrinking:
      return 'mus_shrinking';
    case BudgetPhase.GlobalMineCount:
      return 'global_mine_count';
    case BudgetPhase.None:
    default:
      return 'none';
  }
}

function handleAnalyzeView(req: AnalyzeViewRequest): AnalyzeViewResponse {
  const budget = PHASE_BUDGETS[req.phase];
  const {width, height, viewCells} = req;
  const size = width * height;
  const initial = collectViewSolverCells(
    viewCells,
    width,
    height,
    new Set(),
    false,
  );
  const hardMin = initial.exposedMines;
  const hardMax = Math.max(
    hardMin,
    size - initial.wallCount - initial.openedCount,
  );
  // Only clamp the editable mine count to [hardMin, hardMax] so users are
  // never locked out of changing an invalid mine count.
  const clampedMineCount = Math.min(Math.max(req.mineCount, hardMin), hardMax);

  let field: MineField | undefined;
  let diagOpts: DiagnoseOptions | undefined;
  let diag: InvalidDiagnosis | undefined;
  let evalField: MineField | undefined;
  try {
    field = MineField.from_cells(
      new Dimensions(width, height),
      clampedMineCount,
      initial.cells,
    );
    diagOpts = new DiagnoseOptions();
    diagOpts.with_include_mines_as_suspect(true);
    diagOpts.with_max_duration_ms(budget.boundsSearchBudgetMs);
    diag = field.diagnose_invalid_with_options(diagOpts);

    const rawStatus = diag.status();
    const budgetPhase = mapBudgetPhase(diag.budget_phase());
    const timedOut = diag.timed_out();

    const invalidIndices = new Set<number>();
    const conflicts: ViewConflictInfo[] = [];
    for (const conflict of diag.conflicts()) {
      try {
        const cells = pointsToIndices(conflict.clues(), width);
        const witnesses = pointsToIndices(conflict.witness_cells(), width);
        const suspectMines = pointsToIndices(conflict.suspect_mines(), width);
        for (const idx of cells) invalidIndices.add(idx);
        for (const idx of witnesses) invalidIndices.add(idx);
        for (const idx of suspectMines) invalidIndices.add(idx);
        conflicts.push({
          cells,
          witnesses,
          suspectMines,
          isMinimal: conflict.is_minimal(),
          hasAdditionalConflicts: conflict.has_additional_conflicts(),
        });
      } finally {
        conflict.free();
      }
    }

    let diagnosisStatus: ViewDiagnosisStatus;
    let status: 'valid' | 'invalid' | 'unknown';
    switch (rawStatus) {
      case DiagnosisStatus.Valid:
        diagnosisStatus = 'valid';
        status = 'valid';
        break;
      case DiagnosisStatus.Contradiction:
        diagnosisStatus = 'contradiction';
        status = 'invalid';
        break;
      case DiagnosisStatus.GlobalMineCount:
        diagnosisStatus = 'global_mine_count';
        status = 'invalid';
        break;
      case DiagnosisStatus.BudgetExhausted:
      default:
        diagnosisStatus = 'budget_exhausted';
        status = 'unknown';
        break;
    }

    const diagMin = diag.min_possible_mines();
    const diagMax = diag.max_possible_mines();
    const boundsExact =
      diagMin !== undefined &&
      diagMax !== undefined &&
      budgetPhase !== 'global_mine_count';
    const minFound = diagMin ?? hardMin;
    const maxFound = diagMax ?? hardMax;

    let probs: BuilderProbEntry[] | undefined;
    let hasEstimated = false;
    let displaySafeCount = 0;
    let displayMineCount = 0;
    if (req.computeProbs && status === 'valid') {
      evalField = MineField.from_cells(
        new Dimensions(width, height),
        clampedMineCount,
        collectViewSolverCells(viewCells, width, height, new Set(), false)
          .cells,
      );
      evalField.calculate_probabilities_with_timeout(budget.probTimeoutMs);
      const read = readFieldProbabilities(evalField, width, height);
      probs = read.probs;
      hasEstimated = read.hasEstimated;
      for (const entry of probs) {
        if (entry?.probability === 0) displaySafeCount++;
        else if (entry?.probability === 1) displayMineCount++;
      }
    }

    const hasNonMinimal = conflicts.some(c => !c.isMinimal);
    const needsPhase2 =
      req.phase === 1 &&
      (timedOut ||
        status === 'unknown' ||
        hasNonMinimal ||
        hasEstimated ||
        (status === 'valid' && !boundsExact));

    return {
      type: 'ANALYZE_VIEW',
      jobId: req.jobId,
      phase: req.phase,
      ok: true,
      minFound,
      maxFound,
      hardMin,
      hardMax,
      boundsExact,
      invalidIndices: Array.from(invalidIndices),
      diagnosisStatus,
      budgetPhase,
      conflicts,
      clampedMineCount,
      status,
      safeCount: displaySafeCount,
      mineCount: displayMineCount,
      probs,
      needsPhase2,
    };
  } catch {
    return {
      type: 'ANALYZE_VIEW',
      jobId: req.jobId,
      phase: req.phase,
      ok: false,
      minFound: hardMin,
      maxFound: hardMax,
      hardMin,
      hardMax,
      boundsExact: false,
      invalidIndices: [],
      diagnosisStatus: 'budget_exhausted',
      budgetPhase: 'none',
      conflicts: [],
      clampedMineCount,
      status: 'unknown',
      safeCount: 0,
      mineCount: 0,
      needsPhase2: false,
    };
  } finally {
    evalField?.free();
    diag?.free();
    diagOpts?.free();
    field?.free();
  }
}

function buildPlayField(
  width: number,
  height: number,
  mineCount: number,
  viewCells: ViewCell[],
): MineField {
  const cells: Cell[] = [];
  for (let y = 0, idx = 0; y < height; y++) {
    for (let x = 0; x < width; x++, idx++) {
      const c = viewCells[idx];
      if (c.kind === 'wall') {
        cells.push(Cell.wall(new Point(x, y)));
      } else if (c.kind === 'opened') {
        cells.push(Cell.opened(new Point(x, y), c.adjacentMines));
      }
      // NOTE: Flags are strictly player marks and are NOT passed as mines.
    }
  }
  return MineField.from_cells(new Dimensions(width, height), mineCount, cells);
}

function buildWorkerHintOptions(
  timeoutMs: number,
  config?: AutoPlayConfig,
): HintOptions {
  if (!config) {
    const opt = HintOptions.easiest();
    const solveOptions = new SolveOptions();
    solveOptions.with_max_duration_ms(timeoutMs);
    solveOptions.with_level_granularity(LevelGranularity.Detailed);
    opt.with_solve_options(solveOptions);
    solveOptions.free();
    return opt;
  }
  const options = new HintOptions();
  const cs =
    config.chordStrategy === 'LOCAL'
      ? ChordStrategy.Local
      : config.chordStrategy === 'SKILLED'
        ? ChordStrategy.Skilled
        : config.chordStrategy === 'AGGRESSIVE'
          ? ChordStrategy.Aggressive
          : ChordStrategy.None;
  options.with_chord_strategy(cs);
  const includeMines =
    config.flagLevel === 'NO_FLAGS'
      ? false
      : (config.includeRelatedMines ?? false);
  options.with_mines(includeMines);
  const solveOptions = new SolveOptions();
  solveOptions.with_max_duration_ms(timeoutMs);
  solveOptions.with_level_granularity(LevelGranularity.Detailed);
  options.with_solve_options(solveOptions);
  solveOptions.free();
  return options;
}

function handlePlayHintStatus(
  req: PlayHintStatusRequest,
): PlayHintStatusResponse {
  const budget = PHASE_BUDGETS[req.phase];
  let field: MineField | undefined;
  let opt: HintOptions | undefined;
  let hint: Hint | undefined;
  try {
    field = buildPlayField(req.width, req.height, req.mineCount, req.cells);
    opt = buildWorkerHintOptions(budget.probTimeoutMs);
    hint = field.hint_with_options(opt);
    if (!hint) {
      return {
        type: 'PLAY_HINT_STATUS',
        jobId: req.jobId,
        phase: req.phase,
        needsPhase2: false,
      };
    }
    const isLogical = hint.is_logical();
    let isEstimated: boolean | undefined;
    if (!isLogical) {
      const pt = hint.point();
      try {
        const prob = field.cell_probability(pt);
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
      type: 'PLAY_HINT_STATUS',
      jobId: req.jobId,
      phase: req.phase,
      status: {
        isLogical,
        level: hint.level(),
        probability: hint.probability(),
        isEstimated,
      },
      needsPhase2: req.phase === 1 && !isLogical && !!isEstimated,
    };
  } catch {
    return {
      type: 'PLAY_HINT_STATUS',
      jobId: req.jobId,
      phase: req.phase,
      needsPhase2: false,
    };
  } finally {
    hint?.free();
    opt?.free();
    field?.free();
  }
}

function handlePlayPlayerHint(
  req: PlayPlayerHintRequest,
): PlayPlayerHintResponse {
  const budget = PHASE_BUDGETS[req.phase];
  let field: MineField | undefined;
  let opt: HintOptions | undefined;
  let hint: Hint | undefined;
  try {
    field = buildPlayField(req.width, req.height, req.mineCount, req.cells);
    opt = buildWorkerHintOptions(budget.probTimeoutMs, req.autoPlayConfig);
    hint = field.hint_with_options(opt);
    if (!hint) {
      return {
        type: 'PLAY_PLAYER_HINT',
        jobId: req.jobId,
        phase: req.phase,
        needsPhase2: false,
      };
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
      const isLogical = hint.is_logical();
      let isEstimated = false;
      if (!isLogical && req.phase === 1 && req.allowPhase2 !== false) {
        const prob = field.cell_probability(pt);
        try {
          isEstimated = !prob.is_exact();
        } finally {
          prob.free();
        }
      }
      return {
        type: 'PLAY_PLAYER_HINT',
        jobId: req.jobId,
        phase: req.phase,
        hint: {
          position: {x: pt.x, y: pt.y},
          isChord: hint.is_chord(),
          isLogical,
          level: hint.level(),
          probability: hint.probability(),
          mines,
        },
        needsPhase2:
          req.phase === 1 &&
          req.allowPhase2 !== false &&
          !isLogical &&
          isEstimated,
      };
    } finally {
      pt.free();
    }
  } catch {
    return {
      type: 'PLAY_PLAYER_HINT',
      jobId: req.jobId,
      phase: req.phase,
      needsPhase2: false,
    };
  } finally {
    hint?.free();
    opt?.free();
    field?.free();
  }
}

function handlePlayProbabilities(
  req: PlayProbabilitiesRequest,
): PlayProbabilitiesResponse {
  const budget = PHASE_BUDGETS[req.phase];
  const size = req.width * req.height;
  let field: MineField | undefined;
  try {
    field = buildPlayField(req.width, req.height, req.mineCount, req.cells);
    field.calculate_probabilities_with_timeout(budget.probTimeoutMs);
    const read = readFieldProbabilities(field, req.width, req.height);
    const probs = read.probs.map((entry, idx) => {
      const c = req.cells[idx];
      if (c.kind === 'opened' || c.kind === 'wall') return undefined;
      return entry;
    });
    return {
      type: 'PLAY_PROBABILITIES',
      jobId: req.jobId,
      phase: req.phase,
      probs,
      needsPhase2: req.phase === 1 && read.hasEstimated,
    };
  } catch {
    return {
      type: 'PLAY_PROBABILITIES',
      jobId: req.jobId,
      phase: req.phase,
      probs: new Array(size).fill(undefined),
      needsPhase2: false,
    };
  } finally {
    field?.free();
  }
}

function handlePlayRemainingDifficulty(
  req: PlayRemainingDifficultyRequest,
): PlayRemainingDifficultyResponse {
  const budget = PHASE_BUDGETS[req.phase];
  const minePoints: Point[] = [];
  const wallPoints: Point[] = [];
  const openedPoints: Point[] = [];
  let game: WasmGame | undefined;
  let dims: Dimensions | undefined;
  try {
    for (let y = 0, idx = 0; y < req.height; y++) {
      for (let x = 0; x < req.width; x++, idx++) {
        const cell = req.cells[idx];
        if (!cell) continue;
        if (cell.isWall) {
          wallPoints.push(new Point(x, y));
        } else {
          if (cell.isMine) {
            minePoints.push(new Point(x, y));
          }
          if (cell.openState === OpenState.OPENED) {
            openedPoints.push(new Point(x, y));
          }
        }
      }
    }
    dims = new Dimensions(req.width, req.height);
    game = WasmGame.from_points_with_walls(dims, minePoints, wallPoints);
    if (openedPoints.length > 0) {
      game.expose_points(openedPoints);
    }
    const diff = game.evaluate_remaining_difficulty_with_timeout(
      budget.probTimeoutMs,
    );
    if (!diff) {
      return {
        type: 'PLAY_REMAINING_DIFFICULTY',
        jobId: req.jobId,
        phase: req.phase,
        needsPhase2: req.phase === 1,
      };
    }
    try {
      return {
        type: 'PLAY_REMAINING_DIFFICULTY',
        jobId: req.jobId,
        phase: req.phase,
        remainingDifficulty: diff.difficulty_score(),
        needsPhase2: false,
      };
    } finally {
      diff.free();
    }
  } catch {
    return {
      type: 'PLAY_REMAINING_DIFFICULTY',
      jobId: req.jobId,
      phase: req.phase,
      needsPhase2: false,
    };
  } finally {
    game?.free();
    // from_points_with_walls / expose_points take ownership of Points in wasm-bindgen
    // only on consumed arrays; freeing is handled inside the bindings.
  }
}

function checkCandidateNoGuess(
  candidate: KnownBoardState,
  viewCells: ViewCell[],
  timeoutMs: number,
): 'ok' | 'needs_guess' | 'timeout' {
  const minePoints: Point[] = [];
  const wallPoints: Point[] = [];
  const openedPoints: Point[] = [];
  let game: WasmGame | undefined;
  try {
    for (let y = 0, idx = 0; y < candidate.height; y++) {
      for (let x = 0; x < candidate.width; x++, idx++) {
        const c = candidate.cellData[idx];
        const v = viewCells[idx];
        if (c?.isWall || v?.kind === 'wall') {
          wallPoints.push(new Point(x, y));
        } else {
          if (c?.isMine) {
            minePoints.push(new Point(x, y));
          }
          if (v?.kind === 'opened' || v?.kind === 'mine') {
            openedPoints.push(new Point(x, y));
          }
        }
      }
    }
    const dims = new Dimensions(candidate.width, candidate.height);
    game = WasmGame.from_points_with_walls(dims, minePoints, wallPoints);
    if (openedPoints.length > 0) {
      game.expose_points(openedPoints);
    }
    const diff = game.evaluate_remaining_difficulty_with_timeout(timeoutMs);
    if (!diff) {
      return 'timeout';
    }
    try {
      return diff.guesses() === 0 ? 'ok' : 'needs_guess';
    } finally {
      diff.free();
    }
  } catch {
    return 'needs_guess';
  } finally {
    game?.free();
  }
}

function handleSampleViewBoard(
  req: SampleViewBoardRequest,
): SampleViewBoardResponse {
  const budget = PHASE_BUDGETS[req.phase];
  let reusedFallbackFromGuess = Boolean(req.candidateRejectedAsGuess);

  if (req.candidateState && !req.candidateRejectedAsGuess) {
    if (!req.noGuess) {
      return {
        type: 'SAMPLE_VIEW_BOARD',
        jobId: req.jobId,
        phase: req.phase,
        ok: true,
        state: req.candidateState,
        reused: true,
        needsPhase2: false,
      };
    }
    const check = checkCandidateNoGuess(
      req.candidateState,
      req.viewCells,
      budget.probTimeoutMs,
    );
    if (check === 'ok') {
      return {
        type: 'SAMPLE_VIEW_BOARD',
        jobId: req.jobId,
        phase: req.phase,
        ok: true,
        state: req.candidateState,
        reused: true,
        needsPhase2: false,
      };
    }
    if (check === 'timeout' && req.phase === 1) {
      return {
        type: 'SAMPLE_VIEW_BOARD',
        jobId: req.jobId,
        phase: req.phase,
        ok: false,
        reason: 'timeout',
        needsPhase2: true,
      };
    }
    if (check === 'needs_guess') {
      reusedFallbackFromGuess = true;
    }
  }

  const size = req.width * req.height;
  const cellData: KnownCell[] = req.viewCells.map(c => {
    switch (c.kind) {
      case 'wall':
        return {isMine: false, isWall: true, openState: OpenState.CLOSED};
      case 'mine':
        return {isMine: true, openState: OpenState.OPENED};
      case 'opened':
        return {isMine: false, openState: OpenState.OPENED};
      case 'flag':
        return {isMine: false, openState: OpenState.FLAGGED};
      case 'unknown':
        return {isMine: false, openState: OpenState.CLOSED};
    }
  });
  const {cells} = collectViewSolverCells(
    req.viewCells,
    req.width,
    req.height,
    new Set(),
    false,
  );
  let field: MineField | undefined;
  let board: Board | undefined;
  try {
    field = MineField.from_cells(
      new Dimensions(req.width, req.height),
      req.mineCount,
      cells,
    );
    board = req.noGuess
      ? field.sample_no_guess_board_with_timeout(
          budget.sampleTimeoutMs,
          fillRandomBytes,
        )
      : field.sample_board_with_timeout(
          budget.sampleTimeoutMs,
          fillRandomBytes,
        );
    const minePoints = board.mines();
    for (const p of minePoints) {
      const idx = p.y * req.width + p.x;
      p.free();
      if (idx >= 0 && idx < size && !cellData[idx].isWall) {
        cellData[idx].isMine = true;
        if (
          cellData[idx].openState === OpenState.OPENED &&
          req.viewCells[idx].kind !== 'mine'
        ) {
          cellData[idx].openState = OpenState.CLOSED;
        }
      }
    }
    return {
      type: 'SAMPLE_VIEW_BOARD',
      jobId: req.jobId,
      phase: req.phase,
      ok: true,
      state: {width: req.width, height: req.height, cellData},
      reused: false,
      reusedFallbackFromGuess,
      needsPhase2: false,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const infeasible = msg.includes('No valid board');
    if (infeasible) {
      return {
        type: 'SAMPLE_VIEW_BOARD',
        jobId: req.jobId,
        phase: req.phase,
        ok: false,
        reusedFallbackFromGuess,
        reason: req.noGuess ? 'no_guess_impossible' : 'infeasible',
        needsPhase2: false,
      };
    }
    return {
      type: 'SAMPLE_VIEW_BOARD',
      jobId: req.jobId,
      phase: req.phase,
      ok: false,
      reusedFallbackFromGuess,
      reason: 'timeout',
      needsPhase2: req.phase === 1,
    };
  } finally {
    board?.free();
    field?.free();
  }
}

if (typeof window === 'undefined' && typeof onmessage !== 'undefined') {
  onmessage = async (e: MessageEvent<BuilderWorkerRequest>) => {
    const req = e.data;
    if (!wasmReady) {
      wasmReady = initWasm();
    }
    await wasmReady;
    let response;
    switch (req.type) {
      case 'ANALYZE_BOARD':
        response = handleAnalyzeBoard(req);
        break;
      case 'ANALYZE_VIEW':
        response = handleAnalyzeView(req);
        break;
      case 'SAMPLE_VIEW_BOARD':
        response = handleSampleViewBoard(req);
        break;
      case 'PLAY_HINT_STATUS':
        response = handlePlayHintStatus(req);
        break;
      case 'PLAY_PLAYER_HINT':
        response = handlePlayPlayerHint(req);
        break;
      case 'PLAY_PROBABILITIES':
        response = handlePlayProbabilities(req);
        break;
      case 'PLAY_REMAINING_DIFFICULTY':
        response = handlePlayRemainingDifficulty(req);
        break;
    }
    postMessage(response);
  };
}
