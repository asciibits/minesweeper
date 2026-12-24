import initWasm, {
  Board,
  Cell,
  ChordStrategy,
  Dimensions,
  Hint,
  HintOptions,
  LevelGranularity,
  MineField,
  Point,
  SolveOptions,
} from 'minesweeper_solver_wasm';
import {OpenState, ViewCell} from '../minesweeper/minesweeper_storage.js';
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
} from '../minesweeper/builder_worker.js';
import {AutoPlayConfig} from '../minesweeper/game_engine.js';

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

function checkMineCountFeasible(
  width: number,
  height: number,
  cells: Cell[],
  mineCount: number,
  timeoutMs: number,
): 'feasible' | 'infeasible' | 'unknown' {
  let field: MineField | undefined;
  let board: Board | undefined;
  try {
    field = MineField.from_cells(
      new Dimensions(width, height),
      mineCount,
      cells,
    );
    board = field.sample_board_with_timeout(
      timeoutMs,
      (buf: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(buf),
    );
    return 'feasible';
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return msg.includes('No valid board') ? 'infeasible' : 'unknown';
  } finally {
    board?.free();
    field?.free();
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

  let field: MineField | undefined;
  let validField: MineField | undefined;
  let evalField: MineField | undefined;
  try {
    field = MineField.from_cells(
      new Dimensions(width, height),
      undefined,
      initial.cells,
    );
    const invalidPoints = field.invalid_cells();
    const invalidIndices = new Set<number>();
    for (const p of invalidPoints) {
      invalidIndices.add(p.y * width + p.x);
      p.free();
    }

    const validInfo =
      invalidIndices.size > 0
        ? collectViewSolverCells(viewCells, width, height, invalidIndices, true)
        : initial;
    if (invalidIndices.size > 0) {
      validField = MineField.from_cells(
        new Dimensions(width, height),
        undefined,
        validInfo.cells,
      );
    } else {
      validField = field;
    }

    const hardMin = validInfo.exposedMines;
    const hardMax = Math.max(
      hardMin,
      size - validInfo.wallCount - validInfo.openedCount,
    );

    // Solve without a mine-count constraint first so inferred mines/safe
    // cells immediately tighten [lower, upper] before probing.
    validField.solve_with_timeout(budget.boundsSearchBudgetMs);

    const inferredMines = validField.inferred_mine_cells();
    const inferredMineCount = inferredMines.length;
    for (const p of inferredMines) p.free();

    const inferredSafe = validField.inferred_safe_cells();
    const inferredSafeCount = inferredSafe.length;
    for (const p of inferredSafe) p.free();

    let lower = Math.min(hardMax, hardMin + inferredMineCount);
    let upper = Math.max(lower, hardMax - inferredSafeCount);

    for (let y = 0, idx = 0; y < height; y++) {
      for (let x = 0; x < width; x++, idx++) {
        const c = viewCells[idx];
        if (c.kind !== 'opened' || invalidIndices.has(idx)) continue;
        let unknownNeighbors = 0;
        let mineNeighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const n = viewCells[ny * width + nx];
            if (n.kind === 'mine') mineNeighbors++;
            else if (n.kind === 'unknown' || n.kind === 'flag') {
              unknownNeighbors++;
            }
          }
        }
        const remaining = c.adjacentMines - mineNeighbors;
        if (remaining > 0) lower = Math.max(lower, hardMin + remaining);
        if (unknownNeighbors - remaining > 0) {
          upper = Math.min(upper, hardMax - (unknownNeighbors - remaining));
        }
      }
    }
    lower = Math.min(Math.max(lower, hardMin), hardMax);
    upper = Math.max(Math.min(upper, hardMax), lower);

    const deadline = Date.now() + budget.boundsSearchBudgetMs;
    const cloneValid = () =>
      collectViewSolverCells(viewCells, width, height, invalidIndices, true)
        .cells;
    let minFound = lower;
    let maxFound = upper;
    let boundsExact = true;

    if (lower < upper && Date.now() < deadline) {
      // Find a feasible seed inside [lower, upper] before binary-searching
      // bounds, because feasibility is a convex interval rather than monotone
      // from either endpoint.
      let seed: number | undefined;
      const candidates: number[] = [];
      if (req.mineCount >= lower && req.mineCount <= upper) {
        candidates.push(req.mineCount);
      }
      if (!candidates.includes(lower)) candidates.push(lower);
      if (!candidates.includes(upper)) candidates.push(upper);
      const midCandidate = (lower + upper) >> 1;
      if (!candidates.includes(midCandidate)) candidates.push(midCandidate);

      for (const c of candidates) {
        if (Date.now() >= deadline) break;
        const st = checkMineCountFeasible(
          width,
          height,
          cloneValid(),
          c,
          budget.boundsProbeTimeoutMs,
        );
        if (st === 'feasible') {
          seed = c;
          break;
        }
      }

      if (seed === undefined) {
        boundsExact = false;
      } else {
        // Binary search lower bound in [lower, seed] (known feasible at seed).
        let lo = lower;
        let hi = seed;
        while (lo < hi && Date.now() < deadline) {
          const mid = (lo + hi) >> 1;
          const st = checkMineCountFeasible(
            width,
            height,
            cloneValid(),
            mid,
            budget.boundsProbeTimeoutMs,
          );
          if (st === 'feasible') hi = mid;
          else if (st === 'infeasible') lo = mid + 1;
          else {
            boundsExact = false;
            break;
          }
        }
        minFound = lo;
        if (lo < hi) boundsExact = false;

        // Binary search upper bound in [seed, upper] (known feasible at seed).
        lo = seed;
        hi = upper;
        while (lo < hi && Date.now() < deadline) {
          const mid = (lo + hi + 1) >> 1;
          const st = checkMineCountFeasible(
            width,
            height,
            cloneValid(),
            mid,
            budget.boundsProbeTimeoutMs,
          );
          if (st === 'feasible') lo = mid;
          else if (st === 'infeasible') hi = mid - 1;
          else {
            boundsExact = false;
            break;
          }
        }
        maxFound = hi;
        if (lo < hi) boundsExact = false;
      }
    }

    if (minFound > maxFound) {
      minFound = hardMin;
      maxFound = hardMax;
    }

    // Only clamp the editable mine count to [hardMin, hardMax] so users are
    // never locked out of changing an invalid mine count.
    const clampedMineCount = Math.min(
      Math.max(req.mineCount, hardMin),
      hardMax,
    );

    let status: 'valid' | 'invalid' | 'unknown' =
      invalidIndices.size > 0 || clampedMineCount < validInfo.exposedMines
        ? 'invalid'
        : 'valid';
    if (status === 'valid') {
      const sampleStatus = checkMineCountFeasible(
        width,
        height,
        cloneValid(),
        clampedMineCount,
        budget.sampleTimeoutMs,
      );
      if (sampleStatus === 'infeasible') status = 'invalid';
      else if (sampleStatus === 'unknown') status = 'unknown';
    }

    let probs: BuilderProbEntry[] | undefined;
    let hasEstimated = false;
    let displaySafeCount = inferredSafeCount;
    let displayMineCount = inferredMineCount;
    if (req.computeProbs) {
      evalField = MineField.from_cells(
        new Dimensions(width, height),
        clampedMineCount,
        collectViewSolverCells(viewCells, width, height, invalidIndices, false)
          .cells,
      );
      evalField.calculate_probabilities_with_timeout(budget.probTimeoutMs);
      const read = readFieldProbabilities(evalField, width, height);
      probs = read.probs;
      hasEstimated = read.hasEstimated;
      if (status === 'valid') {
        let safeFromProbs = 0;
        let mineFromProbs = 0;
        for (const entry of probs) {
          if (entry?.probability === 0) safeFromProbs++;
          else if (entry?.probability === 1) mineFromProbs++;
        }
        displaySafeCount = safeFromProbs;
        displayMineCount = mineFromProbs;
      }
    }

    const needsPhase2 =
      req.phase === 1 && (!boundsExact || status === 'unknown' || hasEstimated);

    return {
      type: 'ANALYZE_VIEW',
      jobId: req.jobId,
      phase: req.phase,
      ok: true,
      minFound,
      maxFound,
      boundsExact,
      invalidIndices: Array.from(invalidIndices),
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
      minFound: 0,
      maxFound: size,
      boundsExact: false,
      invalidIndices: [],
      clampedMineCount: req.mineCount,
      status: 'unknown',
      safeCount: 0,
      mineCount: 0,
      needsPhase2: false,
    };
  } finally {
    evalField?.free();
    if (validField && validField !== field) {
      validField.free();
    }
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
      case 'PLAY_HINT_STATUS':
        response = handlePlayHintStatus(req);
        break;
      case 'PLAY_PLAYER_HINT':
        response = handlePlayPlayerHint(req);
        break;
      case 'PLAY_PROBABILITIES':
        response = handlePlayProbabilities(req);
        break;
    }
    postMessage(response);
  };
}
