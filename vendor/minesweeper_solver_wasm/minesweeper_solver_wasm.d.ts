/* tslint:disable */
/* eslint-disable */

/**
 * Result of advancing a `Game` by opening the simplest logical move at each step (no chording)
 * toward a target `DifficultyLevel`.
 */
export class AdvanceResult {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * `DifficultyLevel` of the next logical hint when available, or `undefined`.
     */
    next_hint_level(): DifficultyLevel | undefined;
    /**
     * Coordinate of the next hint when `reached_target()` is `true` or `stop() == NeedsGuess`
     * (when a fallback hint is available), or `undefined`.
     */
    next_hint_point(): Point | undefined;
    /**
     * Returns `true` if advancement stopped at a logical move with `level >= target_level`.
     */
    reached_target(): boolean;
    /**
     * Number of single-cell moves expanded before stopping.
     */
    steps(): number;
    /**
     * Why advancement stopped.
     */
    stop(): AdvanceStop;
}

/**
 * Reason `Game.advance_to_level()` stopped advancing.
 */
export enum AdvanceStop {
    /**
     * Stopped right before a logical move with `level >= target_level`.
     */
    ReachedTarget = 0,
    /**
     * Board was completely solved before reaching `target_level`.
     */
    Won = 1,
    /**
     * Logical solving stalled and a guess is required before reaching `target_level`.
     */
    NeedsGuess = 2,
    /**
     * Search timed out or exhausted its work budget before reaching a stopping condition.
     */
    Interrupted = 3,
}

/**
 * Complete ground-truth mine placements, interior walls, and adjacent mine counts.
 */
export class Board {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Computes the standard 3BV (Bechtel's Board Benchmark Value) for the underlying
     * board.
     */
    bbbv(): number;
    /**
     * Returns the ground-truth [`CellValue`](crate::CellValue) (`Mine`, `Wall`, or
     * `Opened(0..=8)`) at `point` on the underlying [`Board`].
     *
     * Unlike `MineField.cell(point)` / `Game.cell(point)` which return the
     * player-visible and solver-inferred `BoardCell`, `board_cell(point)` always reads
     * the hidden ground-truth layout.
     */
    board_cell(point: Point): CellValue;
    /**
     * Grid dimensions.
     */
    dimensions(): Dimensions;
    /**
     * Creates an empty [`Board`] of `dimensions` with zero mines and zero walls.
     */
    static empty(dimensions: Dimensions): Board;
    /**
     * Evaluates the difficulty of this `Board` from `start` by opening the simplest logical move
     * at each step (matching `HuntedBoard.difficulty_score()`).
     *
     * Returns `undefined` if `start` is a mine or interior wall. When logical deductions stall,
     * continues using the safest non-mine guess and reports the count in `guesses()`.
     */
    evaluate_difficulty(start: Point): BoardDifficulty | undefined;
    /**
     * Like `evaluate_difficulty`, governed by `options`.
     */
    evaluate_difficulty_with_options(start: Point, options: SolveOptions): BoardDifficulty | undefined;
    /**
     * Like `evaluate_difficulty`, bounding solving to `timeout_ms` milliseconds.
     */
    evaluate_difficulty_with_timeout(start: Point, timeout_ms: number): BoardDifficulty | undefined;
    /**
     * Creates a [`Board`] of `dimensions` with mines placed at `mines`.
     */
    static from_points(dimensions: Dimensions, mines: Point[]): Board;
    /**
     * Creates a [`Board`] of `dimensions` with mines at `mines` and interior walls at `walls`.
     */
    static from_points_with_walls(dimensions: Dimensions, mines: Point[], walls: Point[]): Board;
    /**
     * Creates a [`Board`] from an ASCII spec string.
     *
     * Accepts `*` (mine), `#` (wall), and `.` (safe) characters; rows may be separated by
     * newlines.
     */
    static from_spec(spec: string): Board;
    /**
     * Height of the board in cells.
     */
    height(): number;
    /**
     * Consumes this [`Board`] into a playable [`Game`] without cloning.
     */
    into_game(): Game;
    /**
     * Returns `true` if `point` contains a mine on the underlying [`Board`].
     */
    is_mine(point: Point): boolean;
    /**
     * Returns `true` if `(x, y)` contains a mine on the underlying [`Board`].
     */
    is_mine_at(x: number, y: number): boolean;
    /**
     * Returns `true` if `point` is an interior wall on the underlying [`Board`].
     */
    is_wall(point: Point): boolean;
    /**
     * Total number of mines on the board.
     */
    mine_count(): number;
    /**
     * Returns a flat row-major `Uint8Array` (`1` = mine, `0` = not mine).
     */
    mine_map(): Uint8Array;
    /**
     * Returns all mine [`Point`] coordinates in row-major order.
     */
    mines(): Point[];
    /**
     * Generates a random [`Board`] guaranteeing `start` is mine-free.
     */
    static random_safe_cell(config: BoardConfig, start: Point, fill_random: Function): Board;
    /**
     * Generates a random [`Board`] with unconstrained mine placement.
     */
    static random_unconstrained(config: BoardConfig, fill_random: Function): Board;
    /**
     * Generates a random [`Board`] with a mine-free 3×3 neighborhood around `start`.
     */
    static random_zero_region(config: BoardConfig, start: Point, fill_random: Function): Board;
    /**
     * Generates a random [`Board`] deterministically from `seed` with a mine-free 3×3 region.
     */
    static random_zero_region_seeded(config: BoardConfig, start: Point, seed: number): Board;
    /**
     * Creates a playable [`Game`] from a clone of this board.
     */
    to_game(): Game;
    /**
     * Formats the ground-truth board as an ASCII spec string.
     */
    to_spec(): string;
    /**
     * Total number of interior wall cells on the board.
     */
    wall_count(): number;
    /**
     * Returns all interior wall [`Point`] coordinates in row-major order.
     */
    walls(): Point[];
    /**
     * Width of the board in cells.
     */
    width(): number;
}

/**
 * A cell on a [`MineField`](crate::MineField) paired with its visible [`CellValue`] and solver
 * [`InferredValue`].
 */
export class BoardCell {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Solver deduction for this cell.
     */
    inferred(): InferredValue;
    /**
     * Grid coordinates of the cell.
     */
    point(): Point;
    /**
     * Converts this [`BoardCell`] into a [`Cell`].
     */
    to_cell(): Cell;
    /**
     * Visible state supplied by the user or revealed from the board.
     */
    value(): CellValue;
}

/**
 * Grid dimensions and total mine count for a Minesweeper board.
 */
export class BoardConfig {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns the grid area.
     */
    area(): number;
    /**
     * Standard Beginner board (`9×9`, `10` mines).
     */
    static beginner(): BoardConfig;
    /**
     * Returns the grid dimensions.
     */
    dimensions(): Dimensions;
    /**
     * Standard Expert board (`30×16`, `99` mines).
     */
    static expert(): BoardConfig;
    /**
     * Creates a new [`BoardConfig`] from [`Dimensions`] and `mine_count`.
     */
    static from_dimensions(dimensions: Dimensions, mine_count: number): BoardConfig;
    /**
     * Returns the grid height in cells.
     */
    height(): number;
    /**
     * Standard Intermediate board (`16×16`, `40` mines).
     */
    static intermediate(): BoardConfig;
    /**
     * Generic Large board (`100×100`, `1700` mines).
     */
    static large(): BoardConfig;
    /**
     * Returns the total number of mines.
     */
    mine_count(): number;
    /**
     * Creates a new [`BoardConfig`] from `width`, `height`, and `mine_count`.
     */
    constructor(width: number, height: number, mine_count: number);
    /**
     * Formats the config as `<width> x <height>/<mines>`.
     */
    to_string(): string;
    /**
     * Returns the grid width in cells.
     */
    width(): number;
}

/**
 * Result of scoring a `Board` from a starting position by opening the simplest logical move at
 * each step (matching `HuntedBoard.difficulty_score()`).
 */
export class BoardDifficulty {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Difficulty score matching `HuntedBoard.difficulty_score()`.
     */
    difficulty_score(): number;
    /**
     * Number of guesses required when logical deductions stalled.
     */
    guesses(): number;
    /**
     * Per-level inference statistics recorded during the playthrough.
     */
    inference_stats(): InferenceStats;
    /**
     * Highest `DifficultyLevel` reached during the playthrough, or `undefined`.
     */
    peak_level(): DifficultyLevel | undefined;
}

/**
 * Reusable board hunter that searches random boards matching `HuntCriteria`.
 */
export class BoardHunter {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Board configuration for candidate boards.
     */
    board_config(): BoardConfig;
    /**
     * Runs a brief (~15 ms) benchmark on `board_config()` to measure `us_per_cell` speed for
     * `estimate_with_us_per_cell()`.
     */
    calibrate(): number;
    /**
     * Qualification criteria checked for each candidate board.
     */
    criteria(): HuntCriteria;
    /**
     * Dimensions of candidate boards.
     */
    dimensions(): Dimensions;
    /**
     * Returns a heuristic estimate of attempts and duration for this hunter's config & criteria.
     *
     * Note: for hunters created via `BoardHunter.from_mine_field()`, this estimate assumes fresh
     * random boards and does **not** condition on already-revealed clues.
     */
    estimate(): HuntEstimate;
    /**
     * Like `estimate()`, using a caller-supplied `us_per_cell` speed calibration (e.g. from
     * `calibrate()`).
     */
    estimate_with_us_per_cell(us_per_cell: number): HuntEstimate;
    /**
     * Creates a [`BoardHunter`] that searches over valid `Board` completions of `field`
     * matching `criteria` (evaluated from `field`'s committed visible state).
     *
     * - Prior solver-derived `CLEARED`/`INF_MINE` inferences and stale `Basic` stats are ignored.
     * - `criteria.start()` is ignored when any cell is already `Opened`; for an unopened field,
     *   candidates defer to the first safe non-wall cell in row-major order from `(0, 0)`.
     * - `estimate()` and `estimate_with_us_per_cell()` assume fresh random boards and are **not**
     *   conditioned on revealed clues.
     * - When `criteria.max_guesses() == 0` and an already-opened field has no logical safe move,
     *   hunting immediately returns an unsatisfiable error instead of timing out.
     */
    static from_mine_field(field: MineField, criteria: HuntCriteria): BoardHunter;
    /**
     * Height of candidate boards in cells.
     */
    height(): number;
    /**
     * Searches random boards using `fill_random: (byteCount: number) => Uint8Array` until one
     * qualifies.
     */
    hunt(fill_random: Function): HuntedBoard;
    /**
     * Searches using `fill_random` for up to `max_duration_ms` milliseconds and returns the
     * highest-scoring qualifying board found.
     */
    hunt_hardest(max_duration_ms: number, fill_random: Function): HuntOutcome;
    /**
     * Searches deterministically from `seed` for up to `max_duration_ms` milliseconds and returns
     * the highest-scoring qualifying board found.
     */
    hunt_hardest_seeded(max_duration_ms: number, seed: number): HuntOutcome;
    /**
     * Searches using `fill_random` until `limits` expire, returning the highest-scoring
     * qualifying board found.
     */
    hunt_hardest_with_limits(limits: SolveLimits, fill_random: Function): HuntOutcome;
    /**
     * Searches deterministically from `seed` until `limits` expire, returning the highest-scoring
     * qualifying board found.
     */
    hunt_hardest_with_limits_seeded(limits: SolveLimits, seed: number): HuntOutcome;
    /**
     * Searches using `fill_random` until `limits` expire or `on_progress(progress)` returns
     * `false`, returning the highest-scoring qualifying board found.
     */
    hunt_hardest_with_progress(limits: SolveLimits, fill_random: Function, on_progress: Function): HuntOutcome;
    /**
     * Searches deterministically from `seed` until `limits` expire or `on_progress(progress)`
     * returns `false`, returning the highest-scoring qualifying board found.
     */
    hunt_hardest_with_progress_seeded(limits: SolveLimits, seed: number, on_progress: Function): HuntOutcome;
    /**
     * Hunts deterministically from a `u32` `seed`.
     */
    hunt_seeded(seed: number): HuntedBoard;
    /**
     * Hunts using `fill_random` until a board qualifies or `limits` expire.
     */
    hunt_with_limits(limits: SolveLimits, fill_random: Function): HuntOutcome;
    /**
     * Hunts deterministically from `seed` until a board qualifies or `limits` expire.
     */
    hunt_with_limits_seeded(limits: SolveLimits, seed: number): HuntOutcome;
    /**
     * Hunts using `fill_random` until a board qualifies, `limits` expire, or
     * `on_progress(progress)` returns `false`.
     */
    hunt_with_progress(limits: SolveLimits, fill_random: Function, on_progress: Function): HuntOutcome;
    /**
     * Hunts deterministically from `seed` until a board qualifies, `limits` expire, or
     * `on_progress(progress)` returns `false`.
     */
    hunt_with_progress_seeded(limits: SolveLimits, seed: number, on_progress: Function): HuntOutcome;
    /**
     * Target mine count for candidate boards.
     */
    mine_count(): number;
    /**
     * Creates a new [`BoardHunter`] for `config` matching `criteria`.
     */
    constructor(config: BoardConfig, criteria: HuntCriteria);
    /**
     * Creates a new [`BoardHunter`] targeting [`HuntCriteria::no_guess`] boards for `config`.
     */
    static no_guess(config: BoardConfig): BoardHunter;
    /**
     * Updates the qualification criteria checked for future hunts.
     */
    set_criteria(criteria: HuntCriteria): void;
    /**
     * Updates `mine_count` for future hunts while preserving internal allocations.
     */
    set_mine_count(mine_count: number): void;
    /**
     * Width of candidate boards in cells.
     */
    width(): number;
}

/**
 * Pipeline stage where diagnostic limits were exhausted, if any.
 */
export enum BudgetPhase {
    /**
     * All stages completed within the configured limits.
     */
    None = 0,
    /**
     * Limits expired while checking whether a connected component is satisfiable.
     */
    ComponentCheck = 1,
    /**
     * A contradiction was proven, and limits expired while shrinking its conflict set with
     * QuickXplain (`status()` remains `Contradiction` and the conflict has `is_minimal() ==
     * false`).
     */
    MusShrinking = 2,
    /**
     * All components were individually satisfiable, and limits expired while computing global
     * mine-count bounds or verifying reachability.
     */
    GlobalMineCount = 3,
}

/**
 * A cell input pairing its [`Point`] coordinate with its [`CellValue`].
 */
export class Cell {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Creates a `Mine` cell at `point`.
     */
    static mine(point: Point): Cell;
    /**
     * Creates a new [`Cell`] at `point` with `value`.
     */
    constructor(point: Point, value: CellValue);
    /**
     * Creates an `Opened(count)` cell at `point`.
     */
    static opened(point: Point, count: number): Cell;
    /**
     * Grid coordinates of the cell.
     */
    point(): Point;
    /**
     * Formats the cell as `<point>: <value>`.
     */
    to_string(): string;
    /**
     * Creates an `Unknown` cell at `point`.
     */
    static unknown(point: Point): Cell;
    /**
     * State/value of the cell.
     */
    value(): CellValue;
    /**
     * Creates a `Wall` cell at `point`.
     */
    static wall(point: Point): Cell;
}

/**
 * Discriminant for [`CellValue`].
 */
export enum CellKind {
    /**
     * Unrevealed / unflagged cell.
     */
    Unknown = 0,
    /**
     * Interior wall cell.
     */
    Wall = 1,
    /**
     * Mine cell.
     */
    Mine = 2,
    /**
     * Revealed safe cell with adjacent mine count (`0..=8`).
     */
    Opened = 3,
}

/**
 * Calculated mine probability state for a cell on a [`MineField`](crate::MineField).
 */
export class CellProbability {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns `true` when a numeric probability is available.
     */
    is_calculated(): boolean;
    /**
     * Returns `true` when the probability is exact (not density-estimated or interrupted).
     */
    is_exact(): boolean;
    /**
     * Returns the numeric probability in `0.0..=1.0`, or `undefined` if not calculated.
     */
    value(): number | undefined;
}

/**
 * State/value of a single cell on a [`Board`](crate::Board) or [`MineField`](crate::MineField).
 */
export class CellValue {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns `true` if the cell is [`CellKind::Mine`].
     */
    is_mine(): boolean;
    /**
     * Returns `true` if the cell is [`CellKind::Opened`].
     */
    is_opened(): boolean;
    /**
     * Returns `true` if the cell is [`CellKind::Unknown`].
     */
    is_unknown(): boolean;
    /**
     * Returns `true` if the cell is [`CellKind::Wall`].
     */
    is_wall(): boolean;
    /**
     * Returns the discriminant [`CellKind`].
     */
    kind(): CellKind;
    /**
     * Creates `CellValue::Mine`.
     */
    static mine(): CellValue;
    /**
     * Creates `CellValue::Opened(count)` (`0..=8`).
     */
    static opened(count: number): CellValue;
    /**
     * Returns the adjacent mine count (`0..=8`) if [`CellKind::Opened`], otherwise `undefined`.
     */
    opened_count(): number | undefined;
    /**
     * Formats the cell value as a human-readable string.
     */
    to_string(): string;
    /**
     * Creates `CellValue::Unknown`.
     */
    static unknown(): CellValue;
    /**
     * Creates `CellValue::Wall`.
     */
    static wall(): CellValue;
}

/**
 * Controls how `hint_with_options` uses chord recommendations.
 */
export enum ChordStrategy {
    /**
     * Never recommend chords; always return a single unknown cell to open.
     */
    None = 0,
    /**
     * Strictly within the current easiest deduction tier, recommend a chord when
     * `clicks <= cells_opened` and `cells_opened > 1`.
     */
    Local = 1,
    /**
     * Skilled-player ordering: ready chords -> Direct Basic flag+chord -> Direct Pair flag+chord
     * -> Direct Basic open -> Direct Pair open -> deeper tiers -> probabilistic fallback.
     */
    Skilled = 2,
    /**
     * Search for qualifying chords across all logical tiers before falling back to single-cell
     * opens.
     */
    Aggressive = 3,
}

/**
 * Configuration for `MineField.diagnose_invalid_with_options()`.
 *
 * By default (`include_mines_as_suspect = false`), explicit `Mine` cells are treated as fixed
 * ground truth matching `MineField`'s contract. Set `with_include_mines_as_suspect(true)` in
 * editor/debugging tools where user-entered mines may themselves be incorrect.
 */
export class DiagnoseOptions {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns whether explicit `Mine` cells are treated as suspect constraints.
     */
    include_mines_as_suspect(): boolean;
    /**
     * Creates default diagnostic options (`include_mines_as_suspect = false`, unlimited budget).
     */
    constructor();
    /**
     * Controls whether explicit `Mine` cells may be removed as suspect constraints during MUS
     * extraction.
     */
    with_include_mines_as_suspect(include: boolean): void;
    /**
     * Applies work and duration limits bounding diagnostic search.
     */
    with_limits(limits: SolveLimits): void;
    /**
     * Bounds diagnostic search duration in milliseconds.
     */
    with_max_duration_ms(max_duration_ms: number): void;
}

/**
 * High-level classification returned by `InvalidDiagnosis.status()`.
 */
export enum DiagnosisStatus {
    /**
     * No local, partition-level, or global mine-count contradiction exists.
     */
    Valid = 0,
    /**
     * One or more connected frontier components are unsatisfiable; inspect `conflicts()`.
     *
     * If limits expired during QuickXplain shrinking, `status()` remains `Contradiction`,
     * `budget_phase()` reports `BudgetPhase.MusShrinking`, and the affected conflict has
     * `is_minimal() == false`.
     */
    Contradiction = 1,
    /**
     * Every connected component is individually satisfiable, but no combination of valid
     * partition mine counts plus exterior unknowns can match `required_mines()`.
     */
    GlobalMineCount = 2,
    /**
     * Work or duration limits expired before any contradiction was proven.
     */
    BudgetExhausted = 3,
}

/**
 * Human-oriented difficulty tier for a Minesweeper deduction.
 */
export enum DifficultyLevel {
    /**
     * Single-clue deductions where all remaining unknown neighbors are forced mines or safe.
     */
    Basic = 1,
    /**
     * Pairwise deductions across two overlapping opened clues.
     */
    Pair = 2,
    /**
     * Trivial endgame `mine_count` deductions.
     */
    EndgameMineCount = 3,
    /**
     * Three-clue additive subset deductions.
     */
    TripleLinear = 4,
    /**
     * Three-clue coupled deductions (3-cycles, parity).
     */
    TripleCoupled = 5,
    /**
     * Partition-coupled global `mine_count` deductions.
     */
    MineCount = 6,
    /**
     * Deductions proved by 1-step contradiction.
     */
    Contradiction = 7,
    /**
     * Deep multi-clue (4+ clues) deductions, or unsplit complex deductions under `Fast`.
     */
    Complex = 8,
}

/**
 * Width and height of a Minesweeper grid.
 */
export class Dimensions {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns the total number of cells (`width * height`).
     */
    area(): number;
    /**
     * Standard Beginner grid dimensions (`9×9`).
     */
    static beginner(): Dimensions;
    /**
     * Returns `true` if `point` lies within `0..width` and `0..height`.
     */
    contains(point: Point): boolean;
    /**
     * Standard Expert grid dimensions (`30×16`).
     */
    static expert(): Dimensions;
    /**
     * Standard Intermediate grid dimensions (`16×16`).
     */
    static intermediate(): Dimensions;
    /**
     * Generic Large grid dimensions (`100×100`).
     */
    static large(): Dimensions;
    /**
     * Creates a new [`Dimensions`] with the given `width` and `height`.
     */
    constructor(width: number, height: number);
    /**
     * Returns the grid perimeter (`(width + height) * 2`).
     */
    perimeter(): number;
    /**
     * Returns all coordinates in row-major order.
     */
    points(): Point[];
    /**
     * Formats the dimensions as `<width> x <height>`.
     */
    to_string(): string;
    /**
     * Grid height in cells.
     */
    height: number;
    /**
     * Grid width in cells.
     */
    width: number;
}

/**
 * An un-inferred unknown cell on the active frontier paired with its [`CellProbability`].
 */
export class FrontierCell {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Board coordinates of the frontier cell.
     */
    point(): Point;
    /**
     * Calculated mine probability for this cell.
     */
    probability(): CellProbability;
}

/**
 * Interactive Minesweeper game pairing a ground-truth [`Board`] with a live [`MineField`].
 */
export class Game {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Advances this `Game` by opening the simplest logical move at each step (no chording) until
     * the next logical move has `level >= target_level`, the board is won, or a guess is required.
     */
    advance_to_level(target_level: DifficultyLevel): AdvanceResult;
    /**
     * Like `advance_to_level`, governed by `options`.
     */
    advance_to_level_with_options(target_level: DifficultyLevel, options: SolveOptions): AdvanceResult;
    /**
     * Like `advance_to_level`, bounding total search to `timeout_ms` milliseconds.
     */
    advance_to_level_with_timeout(target_level: DifficultyLevel, timeout_ms: number): AdvanceResult;
    /**
     * Computes the standard 3BV (Bechtel's Board Benchmark Value) for the underlying
     * board.
     */
    bbbv(): number;
    /**
     * Returns the ground-truth [`CellValue`](crate::CellValue) (`Mine`, `Wall`, or
     * `Opened(0..=8)`) at `point` on the underlying [`Board`].
     *
     * Unlike `MineField.cell(point)` / `Game.cell(point)` which return the
     * player-visible and solver-inferred `BoardCell`, `board_cell(point)` always reads
     * the hidden ground-truth layout.
     */
    board_cell(point: Point): CellValue;
    /**
     * Formats the underlying ground-truth [`Board`] as an ASCII spec string.
     */
    board_to_spec(): string;
    /**
     * Computes marginal mine probabilities across all unresolved frontier and exterior
     * cells.
     */
    calculate_probabilities(): boolean;
    /**
     * Like `calculate_probabilities()`, governed by `options` and returning
     * [`SolveOutcome`].
     */
    calculate_probabilities_with_options(options: SolveOptions): SolveOutcome;
    /**
     * Like `calculate_probabilities()`, bounded to `timeout_ms` milliseconds.
     */
    calculate_probabilities_with_timeout(timeout_ms: number): boolean;
    /**
     * Returns the visible + solver-inferred [`BoardCell`] at `point` on the [`MineField`].
     */
    cell(point: Point): BoardCell;
    /**
     * Returns the calculated or trivial [`CellProbability`] for `point`.
     */
    cell_probability(point: Point): CellProbability;
    /**
     * Returns every [`BoardCell`] in row-major order.
     */
    cells(): BoardCell[];
    /**
     * Runs an on-demand diagnostic to isolate minimal unsatisfiable clue sets (MUS) or
     * global mine-count contradictions.
     *
     * Unlike the fast `invalid_cells()`, this uses partition isolation, a layered solver
     * oracle (unit propagation -> `Pair` -> exact partition backtracking), and QuickXplain
     * shrinking. See `DiagnoseOptions`, `DiagnosisStatus`, and `InvalidConflict` for mine
     * semantics, non-uniqueness, and multiple-conflict caveats.
     */
    diagnose_invalid(): InvalidDiagnosis;
    /**
     * Like `diagnose_invalid()`, configured by `options`.
     */
    diagnose_invalid_with_options(options: DiagnoseOptions): InvalidDiagnosis;
    /**
     * Like `diagnose_invalid()`, bounded to `timeout_ms` milliseconds.
     */
    diagnose_invalid_with_timeout(timeout_ms: number): InvalidDiagnosis;
    /**
     * Returns the grid dimensions.
     */
    dimensions(): Dimensions;
    /**
     * Returns all currently unflagged mines directly forced by `Basic` logic on visible
     * clues.
     */
    direct_basic_mines(): Point[];
    /**
     * Ensures `point` contains a mine on the backing `Board`, resampling a consistent replacement
     * `Board` if `point` is currently safe.
     */
    ensure_mine(point: Point, fill_random: Function): void;
    /**
     * Like `ensure_mine`, governed by `options`.
     */
    ensure_mine_with_options(point: Point, options: SolveOptions, fill_random: Function): void;
    /**
     * Like `ensure_mine`, bounding resampling to `timeout_ms` milliseconds.
     */
    ensure_mine_with_timeout(point: Point, timeout_ms: number, fill_random: Function): void;
    /**
     * Ensures `point` is safe on the backing `Board`, resampling a consistent replacement `Board`
     * if `point` currently contains a mine.
     */
    ensure_safe(point: Point, fill_random: Function): void;
    /**
     * Like `ensure_safe`, governed by `options`.
     */
    ensure_safe_with_options(point: Point, options: SolveOptions, fill_random: Function): void;
    /**
     * Like `ensure_safe`, bounding resampling to `timeout_ms` milliseconds.
     */
    ensure_safe_with_timeout(point: Point, timeout_ms: number, fill_random: Function): void;
    /**
     * Evaluates the remaining difficulty of this `Game` from its currently visible state by
     * opening the simplest logical move at each step (matching `Board.evaluate_difficulty()` and
     * `HuntedBoard.difficulty_score()`).
     *
     * Ignores prior solver-derived `CLEARED`/`INF_MINE` inferences and stale `Basic` stats, and
     * normalizes by total board area (`width * height`) so an empty board + `start` matches the
     * same board with `start` expanded. For an unopened game, defers to the first safe non-wall
     * cell in row-major order starting from `(0, 0)`.
     */
    evaluate_remaining_difficulty(): BoardDifficulty | undefined;
    /**
     * Like `evaluate_remaining_difficulty()`, governed by `options`.
     */
    evaluate_remaining_difficulty_with_options(options: SolveOptions): BoardDifficulty | undefined;
    /**
     * Like `evaluate_remaining_difficulty()`, bounding solving to `timeout_ms` milliseconds.
     */
    evaluate_remaining_difficulty_with_timeout(timeout_ms: number): BoardDifficulty | undefined;
    /**
     * Expands all currently inferred safe cells (flood-filling zeros) and returns `true` if any
     * were opened.
     */
    expand_inferred_safe(): boolean;
    /**
     * Reveals `(x, y)` and recursively flood-fills any revealed `0`-count region.
     */
    expand_point(x: number, y: number): void;
    /**
     * Reveals `points` and recursively flood-fills any revealed `0`-count regions.
     */
    expand_points(points: Point[]): void;
    /**
     * Reveals the ground-truth values at `points` on the [`MineField`] without flood-filling.
     */
    expose_points(points: Point[]): void;
    /**
     * Returns all currently `Unknown` exterior cell coordinates.
     */
    exterior_cells(): Point[];
    /**
     * Returns the common [`CellProbability`] for un-inferred `Unknown` exterior cells.
     */
    exterior_probability(): CellProbability;
    /**
     * Creates a [`Game`] wrapping an existing [`Board`].
     */
    static from_board(board: Board): Game;
    /**
     * Creates a [`Game`] from an existing [`Board`] and immediately exposes `exposed` coordinates
     * on its [`MineField`].
     */
    static from_board_with_exposed(board: Board, exposed: Point[]): Game;
    /**
     * Creates a [`Game`] from an existing [`MineField`] by sampling a consistent backing [`Board`]
     * and preserving all currently opened/known cells.
     */
    static from_mine_field(field: MineField, fill_random: Function): Game;
    /**
     * Like `from_mine_field`, governed by `options`.
     */
    static from_mine_field_with_options(field: MineField, options: SolveOptions, fill_random: Function): Game;
    /**
     * Like `from_mine_field`, bounding board sampling to `timeout_ms` milliseconds.
     */
    static from_mine_field_with_timeout(field: MineField, timeout_ms: number, fill_random: Function): Game;
    /**
     * Creates a [`Game`] of `dimensions` with mines placed at `mines`.
     */
    static from_points(dimensions: Dimensions, mines: Point[]): Game;
    /**
     * Creates a [`Game`] of `dimensions` with mines at `mines` and interior walls at `walls`.
     */
    static from_points_with_walls(dimensions: Dimensions, mines: Point[], walls: Point[]): Game;
    /**
     * Creates a [`Game`] from a single-part or two-part (`===`) ASCII spec string.
     */
    static from_spec(spec: string): Game;
    /**
     * Returns all currently `Unknown` frontier cells paired with their
     * [`CellProbability`] (sorted safest-first when probabilities have been calculated).
     */
    frontier_cells(): FrontierCell[];
    /**
     * Returns `true` if any unknown cell is deduced as either safe or a mine.
     */
    has_inferred_cells(): boolean;
    /**
     * Returns `true` if any unknown cell is currently deduced as a mine.
     */
    has_inferred_mine_cells(): boolean;
    /**
     * Returns `true` if any unknown cell is currently deduced as safe.
     */
    has_inferred_safe_cells(): boolean;
    /**
     * Height of the board in cells.
     */
    height(): number;
    /**
     * Reverts `points` on the [`MineField`] back to `Unknown`.
     */
    hide_points(points: Point[]): void;
    /**
     * Returns the next recommended `Hint` (defaults to including deduced mines, no
     * chording, and probabilistic fallback when no logical deduction exists).
     */
    hint(): Hint | undefined;
    /**
     * Like `hint`, governed by `options`.
     */
    hint_with_options(options: HintOptions): Hint | undefined;
    /**
     * Like `hint`, bounding search and probabilistic fallback to `timeout_ms`
     * milliseconds.
     */
    hint_with_timeout(timeout_ms: number): Hint | undefined;
    /**
     * Returns cumulative per-[`DifficultyLevel`](crate::DifficultyLevel) inference
     * accounting for the [`MineField`].
     */
    inference_stats(): InferenceStats;
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as mines.
     */
    inferred_mine_cells(): Point[];
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as safe.
     */
    inferred_safe_cells(): Point[];
    /**
     * Consumes this [`Game`] and returns the ground-truth [`Board`] without cloning.
     */
    into_board(): Board;
    /**
     * Consumes this [`Game`] and returns the [`MineField`] without cloning.
     */
    into_mine_field(): MineField;
    /**
     * Returns deduplicated contradictory opened cell [`Point`] coordinates, including
     * multi-cell contradictions reachable via basic unit propagation.
     */
    invalid_cells(): Point[];
    /**
     * Returns `true` if `point` contains a mine on the underlying [`Board`].
     */
    is_mine(point: Point): boolean;
    /**
     * Returns `true` if `(x, y)` contains a mine on the underlying [`Board`].
     */
    is_mine_at(x: number, y: number): boolean;
    /**
     * Returns `true` if `point` is an interior wall on the underlying [`Board`].
     */
    is_wall(point: Point): boolean;
    /**
     * Returns `true` when all non-mine cells have been revealed without contradictions.
     */
    is_won(): boolean;
    /**
     * Total number of mines on the underlying board.
     */
    mine_count(): number;
    /**
     * Returns a flat row-major `Uint8Array` (`1` = mine, `0` = not mine).
     */
    mine_map(): Uint8Array;
    /**
     * Returns all mine [`Point`] coordinates in row-major order.
     */
    mines(): Point[];
    /**
     * Creates an empty [`Game`] of `dimensions` with zero mines.
     */
    constructor(dimensions: Dimensions);
    /**
     * Returns the number of currently opened cells.
     */
    opened_count(): number;
    /**
     * Generates a random [`Game`] guaranteeing `start` is mine-free.
     */
    static random_safe_cell(config: BoardConfig, start: Point, fill_random: Function): Game;
    /**
     * Generates a random [`Game`] with unconstrained mine placement.
     */
    static random_unconstrained(config: BoardConfig, fill_random: Function): Game;
    /**
     * Generates a random [`Game`] with a mine-free 3×3 neighborhood around `start`.
     */
    static random_zero_region(config: BoardConfig, start: Point, fill_random: Function): Game;
    /**
     * Generates a random [`Game`] deterministically from `seed` with a mine-free 3×3 region.
     */
    static random_zero_region_seeded(config: BoardConfig, start: Point, seed: number): Game;
    /**
     * Applies a single [`Cell`] update without running solver deductions.
     */
    set_cell(cell: Cell): void;
    /**
     * Applies a batch of [`Cell`] updates without running solver deductions.
     */
    set_cells(cells: Cell[]): void;
    /**
     * Runs exhaustive logical solver deductions without calculating marginal
     * probabilities.
     */
    solve(): boolean;
    /**
     * Progressively runs solver deductions until at least one safe cell is deduced.
     */
    solve_until_safe(): boolean;
    /**
     * Like `solve_until_safe()`, bounded to `timeout_ms` milliseconds.
     */
    solve_until_safe_with_timeout(timeout_ms: number): boolean;
    /**
     * Runs logical deductions governed by `options`, returning a [`SolveOutcome`].
     */
    solve_with_options(options: SolveOptions): SolveOutcome;
    /**
     * Like `solve()`, bounded to `timeout_ms` milliseconds.
     */
    solve_with_timeout(timeout_ms: number): boolean;
    /**
     * Formats the combined board + visible field state as a two-part (`===`) ASCII spec string.
     */
    to_spec(): string;
    /**
     * Returns the number of remaining unresolved `Unknown` cells (excluding inferred
     * cells).
     */
    unknown_count(): number;
    /**
     * Verifies that advancing this `Game` to `target_level` stops at a clean handover state
     * where the next move requires exactly `target_level`, and that solving forward stays within
     * `{Basic, Pair, target_level}`. Does not mutate `self`.
     */
    verify_practice_level(target_level: DifficultyLevel): boolean;
    /**
     * Like `verify_practice_level`, governed by `options`.
     */
    verify_practice_level_with_options(target_level: DifficultyLevel, options: SolveOptions): boolean;
    /**
     * Like `verify_practice_level`, bounding search to `timeout_ms` milliseconds.
     */
    verify_practice_level_with_timeout(target_level: DifficultyLevel, timeout_ms: number): boolean;
    /**
     * Returns a flat row-major `Int8Array` of visible cell states:
     * `-1 = Unknown`, `-2 = Mine`, `-3 = Wall`, `0..=8 = Opened(n)`.
     */
    visible_cells(): Int8Array;
    /**
     * Returns the number of interior wall cells (`@`).
     */
    wall_count(): number;
    /**
     * Returns all interior wall [`Point`] coordinates in row-major order.
     */
    walls(): Point[];
    /**
     * Width of the board in cells.
     */
    width(): number;
}

/**
 * Recommended move returned by `MineField.hint()` and `Game.hint()`.
 */
export class Hint {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns `true` if this hint recommends flagging `mines()` (if any) and chording `point()`,
     * or `false` if it recommends flagging `mines()` (if any) and opening `point()`.
     */
    is_chord(): boolean;
    /**
     * Returns `true` if this move is backed by a logical deduction, or `false` if it is a
     * probabilistic fallback guess.
     */
    is_logical(): boolean;
    /**
     * Lowest `DifficultyLevel` required for this move, or `undefined` for probabilistic guesses.
     */
    level(): DifficultyLevel | undefined;
    /**
     * Mines to mark before executing the action (`Open` or `Chord`).
     */
    mines(): Point[];
    /**
     * Coordinate of the unknown cell to open (`!is_chord()`), or the already-opened cell to
     * chord (`is_chord()`).
     */
    point(): Point;
    /**
     * Mine probability of `point()` for probabilistic guesses, or `undefined` for logical moves.
     */
    probability(): number | undefined;
}

/**
 * Configuration for `MineField.hint_with_options()` and `Game.hint_with_options()`.
 */
export class HintOptions {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Aggressive cross-level chord optimization (`include_mines = true`,
     * `ChordStrategy.Aggressive`).
     */
    static aggressive(): HintOptions;
    /**
     * Easiest single-cell opening without mines or chords.
     */
    static easiest(): HintOptions;
    /**
     * Fully flagged easiest opening (`include_mines = true`, `ChordStrategy.None`).
     */
    static fully_flagged(): HintOptions;
    /**
     * Level-strict chord mode (`include_mines = true`, `ChordStrategy.Local`).
     */
    static local_chords(): HintOptions;
    /**
     * Creates default hint options (`include_mines = true`, `ChordStrategy.None`).
     */
    constructor();
    /**
     * Skilled-player click-saving mode (`include_mines = true`, `ChordStrategy.Skilled`).
     */
    static skilled(): HintOptions;
    /**
     * Sets the `ChordStrategy` used by `hint_with_options`.
     */
    with_chord_strategy(chord_strategy: ChordStrategy): void;
    /**
     * Controls whether deduced mines participating in an `Open` deduction are included.
     */
    with_mines(include_mines: boolean): void;
    /**
     * Sets underlying `SolveOptions` (work budget, timeout, and fallback mine density).
     */
    with_solve_options(solve_options: SolveOptions): void;
    /**
     * Returns the configured `ChordStrategy`.
     */
    readonly chord_strategy: ChordStrategy;
    /**
     * Returns whether deduced mines participating in `Open` deductions are included.
     */
    readonly include_mines: boolean;
    /**
     * Returns the underlying `SolveOptions`.
     */
    readonly solve_options: SolveOptions;
}

/**
 * Criteria controlling which boards [`BoardHunter`] accepts.
 */
export class HuntCriteria {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * A `no_guess` config rejecting any deductions beyond [`DifficultyLevel::Pair`].
     */
    static easy(): HuntCriteria;
    /**
     * Returns a heuristic estimate of attempts and time required to satisfy these criteria.
     */
    estimate_for(config: BoardConfig): HuntEstimate;
    /**
     * Like `estimate_for()`, using a caller-supplied `us_per_cell` speed calibration (e.g. from
     * `BoardHunter.calibrate()`).
     */
    estimate_for_with_us_per_cell(config: BoardConfig, us_per_cell: number): HuntEstimate;
    /**
     * Returns the fixed starting coordinate if a fixed `ZeroRegion` or `SafeCell` start is set.
     */
    fixed_start_point(): Point | undefined;
    /**
     * Returns the configured maximum 3BV bound (`u32::MAX` when unbounded).
     */
    max_bbbv(): number;
    /**
     * Returns the configured maximum difficulty score, if any.
     */
    max_difficulty_score(): number | undefined;
    /**
     * Returns the configured maximum guess count (`u32::MAX` when unbounded).
     */
    max_guesses(): number;
    /**
     * Returns the configured maximum inference count at `level`.
     */
    max_inferences(level: DifficultyLevel): number;
    /**
     * Returns the configured maximum wave count at `level`.
     */
    max_waves(level: DifficultyLevel): number;
    /**
     * Returns the configured minimum 3BV bound.
     */
    min_bbbv(): number;
    /**
     * Returns the configured minimum difficulty score, if any.
     */
    min_difficulty_score(): number | undefined;
    /**
     * Returns the configured minimum guess count.
     */
    min_guesses(): number;
    /**
     * Returns the configured minimum inference count at `level`.
     */
    min_inferences(level: DifficultyLevel): number;
    /**
     * Returns the configured minimum wave count at `level`.
     */
    min_waves(level: DifficultyLevel): number;
    /**
     * Creates unbounded criteria allowing any number of guesses (`0..=u32::MAX`).
     */
    constructor();
    /**
     * Requires boards completely solvable without guessing (`max_guesses == 0`).
     */
    static no_guess(): HuntCriteria;
    /**
     * A `no_guess` config rejecting any deductions beyond [`DifficultyLevel::Basic`].
     */
    static trivial(): HuntCriteria;
    /**
     * Sets inclusive `[min, max]` 3BV bounds (`undefined` = unbounded).
     */
    with_bbbv(min?: number | null, max?: number | null): void;
    /**
     * Sets inclusive `[min, max]` difficulty score bounds (`undefined` = unbounded).
     *
     * Typical Expert (`30x16/99`) no-guess scores: median `3.28`, p90 `5.67`, p99 `8.48`.
     * Rule-of-thumb bands: Easy `0–2`, Medium `2–6`, Hard `6–10`, Very Hard `10–16`, Insane `16+`.
     */
    with_difficulty_score(min?: number | null, max?: number | null): void;
    /**
     * Uses a fixed starting `point` guaranteed to be mine-free.
     */
    with_fixed_safe_cell(point: Point): void;
    /**
     * Uses a fixed starting `point` with a mine-free 3×3 neighborhood.
     */
    with_fixed_zero_region(point: Point): void;
    /**
     * Sets inclusive `[min, max]` guess-count bounds (`undefined` = unbounded).
     */
    with_guesses(min?: number | null, max?: number | null): void;
    /**
     * Sets inclusive `[min, max]` cell inference count bounds at `level` (`undefined` =
     * unbounded).
     */
    with_inferences(level: DifficultyLevel, min?: number | null, max?: number | null): void;
    /**
     * Picks a random starting cell per candidate guaranteed to be mine-free.
     */
    with_random_safe_cell(): void;
    /**
     * Picks a random starting cell per candidate with a mine-free 3×3 region (default).
     */
    with_random_zero_region(): void;
    /**
     * Leaves starting mine placement unconstrained (`start()` on [`HuntedBoard`] will be
     * `undefined`).
     */
    with_unconstrained_start(): void;
    /**
     * Sets inclusive `[min, max]` escalation wave count bounds at `level` (`undefined` =
     * unbounded).
     */
    with_waves(level: DifficultyLevel, min?: number | null, max?: number | null): void;
}

/**
 * Rough heuristic estimate of candidate attempts and duration for a hunt.
 */
export class HuntEstimate {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Estimated mean number of candidate boards required.
     */
    expected_attempts(): number;
    /**
     * Rough wall-clock duration estimate in milliseconds, or `undefined` if unsatisfiable.
     */
    expected_duration_ms(): number | undefined;
    /**
     * Estimated probability in `[0.0, 1.0]` that a random board satisfies the criteria.
     */
    pass_probability(): number;
    /**
     * Formats the estimate as a human-readable summary.
     */
    to_string(): string;
}

/**
 * Result of a bounded or progress-monitored [`BoardHunter`] search.
 */
export class HuntOutcome {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Total candidate boards evaluated during this hunt call.
     */
    attempts(): number;
    /**
     * Returns a clone of the best [`HuntedBoard`] found so far: the qualifying [`Self::board`] if
     * found, or the closest guess-compliant candidate seen before early termination.
     */
    best_so_far(): HuntedBoard | undefined;
    /**
     * Returns a clone of the qualifying [`HuntedBoard`], if one was found.
     */
    board(): HuntedBoard | undefined;
    /**
     * Monotonic [`HuntedBoard::criteria_distance`] of [`Self::best_so_far`], or `undefined`.
     */
    criteria_distance(): number | undefined;
    /**
     * Returns `true` if either [`Self::board`] or a near-miss [`Self::best_so_far`] is present.
     */
    has_best_so_far(): boolean;
    /**
     * Returns `true` if a qualifying [`HuntedBoard`] was found.
     */
    has_board(): boolean;
    /**
     * Consumes this [`HuntOutcome`] and returns [`Self::best_so_far`] without cloning.
     *
     * **JS warning:** `into_*` consumes `self` unconditionally even when returning `undefined`.
     * Prefer [`Self::take_best_so_far`] if you still need to inspect or `free()` this outcome.
     */
    into_best_so_far(): HuntedBoard | undefined;
    /**
     * Consumes this [`HuntOutcome`] and returns the qualifying [`HuntedBoard`] without cloning.
     *
     * **JS warning:** `into_*` consumes `self` unconditionally even when returning `undefined`,
     * freeing the wrapper pointer. Prefer [`Self::take_board`] unless `self` will not be used
     * afterwards.
     */
    into_board(): HuntedBoard | undefined;
    /**
     * Returns remaining wall-clock duration in milliseconds if `max_duration_ms` was configured.
     */
    remaining_duration_ms(): number | undefined;
    /**
     * Returns [`SolveLimits`] carrying the remaining work and duration budgets.
     */
    remaining_limits(): SolveLimits;
    /**
     * Returns remaining work units if `max_work` was configured, or `undefined`.
     */
    remaining_work(): number | undefined;
    /**
     * Moves [`Self::best_so_far`] out of this [`HuntOutcome`] without invalidating remaining
     * metadata fields (`attempts()`, `was_interrupted()`, `remaining_limits()`, `free()`).
     */
    take_best_so_far(): HuntedBoard | undefined;
    /**
     * Moves the qualifying [`HuntedBoard`] out of this [`HuntOutcome`] without invalidating `self`
     * (safe to call before [`Self::take_best_so_far`], [`Self::attempts`], or `free()`).
     */
    take_board(): HuntedBoard | undefined;
    /**
     * Returns `true` if the hunt stopped due to `max_work`, `max_duration_ms`, or cancellation.
     */
    was_interrupted(): boolean;
}

/**
 * Progress snapshot passed to `on_progress` callbacks during a hunt.
 */
export class HuntProgress {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns a clone of the best [`HuntedBoard`] seen so far, or `undefined`.
     */
    best_so_far(): HuntedBoard | undefined;
    /**
     * Returns `true` if a qualifying or near-miss `best_so_far` board has been recorded so far.
     */
    has_best_so_far(): boolean;
    /**
     * Moves the best [`HuntedBoard`] seen so far out of this progress snapshot without cloning,
     * leaving `undefined` on subsequent calls.
     */
    take_best_so_far(): HuntedBoard | undefined;
    /**
     * Candidate boards evaluated so far.
     */
    readonly attempts: number;
    /**
     * Best difficulty score among qualifying boards found so far (`hunt_hardest*`), or
     * `undefined`.
     */
    readonly best_score: number | undefined;
    /**
     * Difficulty score of the best candidate seen so far (either qualifying or closest
     * guess-compliant near-miss), or `undefined`.
     */
    readonly best_so_far_score: number | undefined;
    /**
     * Monotonic criteria closeness of [`Self::best_so_far`] (`0.0` when qualifying, smaller
     * `> 0.0` values are closer near-misses), or `undefined`.
     */
    readonly criteria_distance: number | undefined;
    /**
     * Returns `true` when [`Self::best_so_far`] improved since the previous `on_progress` call.
     */
    readonly has_new_best: boolean;
    /**
     * Deterministic solver work units consumed so far.
     */
    readonly work_used: number;
}

/**
 * Qualifying board returned by [`BoardHunter`].
 */
export class HuntedBoard {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Number of candidate boards evaluated to find this board.
     */
    attempts(): number;
    /**
     * Computes the standard 3BV (Bechtel's Board Benchmark Value) for the underlying
     * board.
     */
    bbbv(): number;
    /**
     * Returns a clone of the underlying ground-truth [`Board`].
     */
    board(): Board;
    /**
     * Returns the ground-truth [`CellValue`](crate::CellValue) (`Mine`, `Wall`, or
     * `Opened(0..=8)`) at `point` on the underlying [`Board`].
     *
     * Unlike `MineField.cell(point)` / `Game.cell(point)` which return the
     * player-visible and solver-inferred `BoardCell`, `board_cell(point)` always reads
     * the hidden ground-truth layout.
     */
    board_cell(point: Point): CellValue;
    /**
     * Monotonic distance from satisfying all configured [`HuntCriteria`] bounds (`0.0` when
     * qualifying, `> 0.0` for near-misses where smaller values are closer).
     */
    criteria_distance(): number;
    /**
     * Composite difficulty score of the board.
     */
    difficulty_score(): number;
    /**
     * Dimensions of the generated board.
     */
    dimensions(): Dimensions;
    /**
     * Number of guesses required when solving from `start()`.
     */
    guesses(): number;
    /**
     * Height of the board in cells.
     */
    height(): number;
    /**
     * Per-[`DifficultyLevel`] inference statistics recorded while solving from `start()`.
     */
    inference_stats(): InferenceStats;
    /**
     * Consumes `self` and returns the underlying ground-truth [`Board`] without cloning.
     */
    into_board(): Board;
    /**
     * Consumes this [`HuntedBoard`] into a playable [`Game`] without cloning.
     */
    into_game(): Game;
    /**
     * Returns `true` if `point` contains a mine on the underlying [`Board`].
     */
    is_mine(point: Point): boolean;
    /**
     * Returns `true` if `(x, y)` contains a mine on the underlying [`Board`].
     */
    is_mine_at(x: number, y: number): boolean;
    /**
     * Returns `true` if `point` is an interior wall on the underlying [`Board`].
     */
    is_wall(point: Point): boolean;
    /**
     * Number of mines placed on the generated board.
     */
    mine_count(): number;
    /**
     * Returns a flat row-major `Uint8Array` (`1` = mine, `0` = not mine).
     */
    mine_map(): Uint8Array;
    /**
     * Returns all mine [`Point`] coordinates in row-major order.
     */
    mines(): Point[];
    /**
     * Starting cell coordinate to open first, or `undefined` if unconstrained.
     */
    start(): Point | undefined;
    /**
     * Creates a playable [`Game`] from a clone of this board.
     */
    to_game(): Game;
    /**
     * Formats the underlying ground-truth board as an ASCII spec string.
     */
    to_spec(): string;
    /**
     * Returns all interior wall [`Point`] coordinates in row-major order.
     */
    walls(): Point[];
    /**
     * Width of the board in cells.
     */
    width(): number;
}

/**
 * Per-[`DifficultyLevel`] accounting of deductions made over a [`MineField`](crate::MineField)'s
 * lifetime.
 */
export class InferenceStats {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Total inferences (safe + mine) made at `level`.
     */
    count(level: DifficultyLevel): number;
    /**
     * Composite human-effort difficulty score normalized by `20 * sqrt(playable_cells)`.
     *
     * Rule-of-thumb bands under `LevelGranularity.Detailed`: Easy `0–2`, Medium `2–6`,
     * Hard `6–10`, Very Hard `10–16`, Insane `16+` (typical Expert median is `3.28`, p90 `5.67`).
     */
    difficulty_score(playable_cells: number): number;
    /**
     * Number of mine inferences made at `level`.
     */
    mine_count(level: DifficultyLevel): number;
    /**
     * Highest [`DifficultyLevel`] that produced at least one inference, or `undefined`.
     */
    peak_level(): DifficultyLevel | undefined;
    /**
     * Number of safe cell inferences made at `level`.
     */
    safe_count(level: DifficultyLevel): number;
    /**
     * Total inferences across all difficulty levels.
     */
    total(): number;
    /**
     * Total mine inferences across all difficulty levels.
     */
    total_mines(): number;
    /**
     * Total safe cell inferences across all difficulty levels.
     */
    total_safe(): number;
    /**
     * Total solver escalation waves across all difficulty levels.
     */
    total_waves(): number;
    /**
     * Number of solver escalation waves that produced at least one deduction at `level`.
     */
    wave_count(level: DifficultyLevel): number;
}

/**
 * Discriminant for [`InferredValue`].
 */
export enum InferredKind {
    /**
     * Nothing has been deduced.
     */
    None = 0,
    /**
     * The cell is certainly not a mine.
     */
    Safe = 1,
    /**
     * The cell is certainly a mine.
     */
    Mine = 2,
}

/**
 * What the solver has deduced about an `Unknown` cell, paired with its [`DifficultyLevel`].
 */
export class InferredValue {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns `true` if the cell is deduced to be a mine at any [`DifficultyLevel`].
     */
    is_mine(): boolean;
    /**
     * Returns `true` if nothing has been deduced.
     */
    is_none(): boolean;
    /**
     * Returns `true` if the cell is deduced safe at any [`DifficultyLevel`].
     */
    is_safe(): boolean;
    /**
     * Returns the deduction kind (`None`, `Safe`, or `Mine`).
     */
    kind(): InferredKind;
    /**
     * Returns the [`DifficultyLevel`] that produced this inference, or `undefined` if `None`.
     */
    level(): DifficultyLevel | undefined;
}

/**
 * A single isolated contradiction inside one connected frontier component.
 *
 * # Subtle Cases
 * - **Non-uniqueness:** A component can admit multiple valid MUS sets; QuickXplain returns one.
 * - **Multiple conflicts in one component:** At most one MUS is returned per unsatisfiable
 *   component. Re-run diagnosis after fixing/clearing a cell in `clues()` to uncover any remaining
 *   overlapping conflicts.
 * - **Partial results on budget exhaustion:** If `is_minimal()` is `false`, `clues()` is still
 *   unsatisfiable, but may contain extra cells because shrinking stopped early.
 */
export class InvalidConflict {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Conflicting clue coordinates (plus suspect `Mine` cells when
     * `include_mines_as_suspect` is `true`). When `is_minimal()` is `true`, modifying or clearing
     * any single cell in `clues()` resolves this contradiction.
     */
    clues(): Point[];
    /**
     * Returns `true` if clearing all cells in `clues()` still leaves a *disjoint* conflict in
     * the same connected component.
     */
    has_additional_conflicts(): boolean;
    /**
     * Returns `true` when `clues()` was proven strictly minimal within budget.
     */
    is_minimal(): boolean;
    /**
     * Subset of `clues()` that are explicit `Mine` cells (non-empty only when
     * `include_mines_as_suspect` is `true`).
     */
    suspect_mines(): Point[];
    /**
     * Cell coordinates where basic unit propagation directly collided, when available.
     */
    witness_cells(): Point[];
}

/**
 * Diagnostic report returned by `MineField.diagnose_invalid*()`.
 */
export class InvalidDiagnosis {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Pipeline stage where work or duration limits expired, or `BudgetPhase.None`.
     */
    budget_phase(): BudgetPhase;
    /**
     * Isolated conflicts (one per unsatisfiable connected component).
     */
    conflicts(): InvalidConflict[];
    /**
     * Returns `true` when no contradiction was found.
     */
    is_valid(): boolean;
    /**
     * Maximum achievable total mines when available (populated for both
     * `DiagnosisStatus.Valid` and `DiagnosisStatus.GlobalMineCount`).
     */
    max_possible_mines(): number | undefined;
    /**
     * Minimum achievable total mines when available (populated for both
     * `DiagnosisStatus.Valid` and `DiagnosisStatus.GlobalMineCount`).
     */
    min_possible_mines(): number | undefined;
    /**
     * Configured total mine count when `status() == DiagnosisStatus.GlobalMineCount`.
     */
    required_mines(): number | undefined;
    /**
     * Overall diagnostic status.
     */
    status(): DiagnosisStatus;
    /**
     * Returns `true` if any stage hit its configured work or duration limit.
     */
    timed_out(): boolean;
}

/**
 * Controls how finely complex deductions are attributed into [`DifficultyLevel`] tiers.
 */
export enum LevelGranularity {
    /**
     * Zero-cost difficulty attribution grouping higher deductions under `Complex`.
     */
    Fast = 0,
    /**
     * Post-hoc classifies `TripleLinear`, `TripleCoupled`, and `Contradiction` out of `Complex`.
     */
    Detailed = 1,
}

/**
 * Standalone Minesweeper probability and logic solver for a visible board state.
 */
export class MineField {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Computes marginal mine probabilities across all unresolved frontier and exterior
     * cells.
     */
    calculate_probabilities(): boolean;
    /**
     * Like `calculate_probabilities()`, governed by `options` and returning
     * [`SolveOutcome`].
     */
    calculate_probabilities_with_options(options: SolveOptions): SolveOutcome;
    /**
     * Like `calculate_probabilities()`, bounded to `timeout_ms` milliseconds.
     */
    calculate_probabilities_with_timeout(timeout_ms: number): boolean;
    /**
     * Returns the visible + solver-inferred [`BoardCell`] at `point` on the [`MineField`].
     */
    cell(point: Point): BoardCell;
    /**
     * Returns the calculated or trivial [`CellProbability`] for `point`.
     */
    cell_probability(point: Point): CellProbability;
    /**
     * Returns every [`BoardCell`] in row-major order.
     */
    cells(): BoardCell[];
    /**
     * Runs an on-demand diagnostic to isolate minimal unsatisfiable clue sets (MUS) or
     * global mine-count contradictions.
     *
     * Unlike the fast `invalid_cells()`, this uses partition isolation, a layered solver
     * oracle (unit propagation -> `Pair` -> exact partition backtracking), and QuickXplain
     * shrinking. See `DiagnoseOptions`, `DiagnosisStatus`, and `InvalidConflict` for mine
     * semantics, non-uniqueness, and multiple-conflict caveats.
     */
    diagnose_invalid(): InvalidDiagnosis;
    /**
     * Like `diagnose_invalid()`, configured by `options`.
     */
    diagnose_invalid_with_options(options: DiagnoseOptions): InvalidDiagnosis;
    /**
     * Like `diagnose_invalid()`, bounded to `timeout_ms` milliseconds.
     */
    diagnose_invalid_with_timeout(timeout_ms: number): InvalidDiagnosis;
    /**
     * Returns the grid dimensions.
     */
    dimensions(): Dimensions;
    /**
     * Returns all currently unflagged mines directly forced by `Basic` logic on visible
     * clues.
     */
    direct_basic_mines(): Point[];
    /**
     * Returns all currently `Unknown` exterior cell coordinates.
     */
    exterior_cells(): Point[];
    /**
     * Returns the common [`CellProbability`] for un-inferred `Unknown` exterior cells.
     */
    exterior_probability(): CellProbability;
    /**
     * Creates a [`MineField`] of `dimensions` with optional `mine_count` and initial `cells`
     * mapping coordinates to [`CellValue`](crate::CellValue)s.
     */
    static from_cells(dimensions: Dimensions, mine_count: number | null | undefined, cells: Cell[]): MineField;
    /**
     * Creates a [`MineField`] from an ASCII spec string.
     *
     * Accepts optional `mines: N` header, digits `0..=8`, `.`/`+`/`?` (unknown),
     * `*`/`!` (mine), and `#` (wall).
     */
    static from_spec(spec: string): MineField;
    /**
     * Returns all currently `Unknown` frontier cells paired with their
     * [`CellProbability`] (sorted safest-first when probabilities have been calculated).
     */
    frontier_cells(): FrontierCell[];
    /**
     * Returns `true` if any unknown cell is deduced as either safe or a mine.
     */
    has_inferred_cells(): boolean;
    /**
     * Returns `true` if any unknown cell is currently deduced as a mine.
     */
    has_inferred_mine_cells(): boolean;
    /**
     * Returns `true` if any unknown cell is currently deduced as safe.
     */
    has_inferred_safe_cells(): boolean;
    /**
     * Returns the next recommended `Hint` (defaults to including deduced mines, no
     * chording, and probabilistic fallback when no logical deduction exists).
     */
    hint(): Hint | undefined;
    /**
     * Like `hint`, governed by `options`.
     */
    hint_with_options(options: HintOptions): Hint | undefined;
    /**
     * Like `hint`, bounding search and probabilistic fallback to `timeout_ms`
     * milliseconds.
     */
    hint_with_timeout(timeout_ms: number): Hint | undefined;
    /**
     * Returns cumulative per-[`DifficultyLevel`](crate::DifficultyLevel) inference
     * accounting for the [`MineField`].
     */
    inference_stats(): InferenceStats;
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as mines.
     */
    inferred_mine_cells(): Point[];
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as safe.
     */
    inferred_safe_cells(): Point[];
    /**
     * Returns deduplicated contradictory opened cell [`Point`] coordinates, including
     * multi-cell contradictions reachable via basic unit propagation.
     */
    invalid_cells(): Point[];
    /**
     * Returns `true` when all non-mine cells have been revealed without contradictions.
     */
    is_won(): boolean;
    /**
     * Returns the total mine count, if configured.
     */
    mine_count(): number | undefined;
    /**
     * Creates an empty [`MineField`] of `dimensions` with optional `mine_count`.
     */
    constructor(dimensions: Dimensions, mine_count?: number | null);
    /**
     * Returns the number of currently opened cells.
     */
    opened_count(): number;
    /**
     * Resets the field to all `Unknown` cells, optionally updating `mine_count`.
     */
    reset(mine_count?: number | null): void;
    /**
     * Samples a random valid [`Board`] consistent with this [`MineField`]'s visible clues, walls,
     * and optional `mine_count`, using `fill_random: (byteCount: number) => Uint8Array`.
     */
    sample_board(fill_random: Function): Board;
    /**
     * Like `sample_board`, governed by `options`.
     */
    sample_board_with_options(options: SolveOptions, fill_random: Function): Board;
    /**
     * Like `sample_board`, bounding solving and sampling to `timeout_ms` milliseconds.
     */
    sample_board_with_timeout(timeout_ms: number, fill_random: Function): Board;
    /**
     * Samples a random valid `Board` consistent with this `MineField` that is completely
     * solvable without guessing from the committed visible state, using
     * `fill_random: (byteCount: number) => Uint8Array`.
     *
     * Lightweight one-shot wrapper around `BoardHunter.from_mine_field()` with
     * `HuntCriteria.no_guess()`. Returns an error immediately if the current visible state is
     * contradictory or already stalled on a guess.
     */
    sample_no_guess_board(fill_random: Function): Board;
    /**
     * Like `sample_no_guess_board`, governed by `options`.
     */
    sample_no_guess_board_with_options(options: SolveOptions, fill_random: Function): Board;
    /**
     * Like `sample_no_guess_board`, bounding solving and sampling to `timeout_ms` milliseconds.
     */
    sample_no_guess_board_with_timeout(timeout_ms: number, fill_random: Function): Board;
    /**
     * Applies a single [`Cell`] update without running solver deductions.
     */
    set_cell(cell: Cell): void;
    /**
     * Applies a batch of [`Cell`] updates without running solver deductions.
     */
    set_cells(cells: Cell[]): void;
    /**
     * Runs exhaustive logical solver deductions without calculating marginal
     * probabilities.
     */
    solve(): boolean;
    /**
     * Progressively runs solver deductions until at least one safe cell is deduced.
     */
    solve_until_safe(): boolean;
    /**
     * Like `solve_until_safe()`, bounded to `timeout_ms` milliseconds.
     */
    solve_until_safe_with_timeout(timeout_ms: number): boolean;
    /**
     * Runs logical deductions governed by `options`, returning a [`SolveOutcome`].
     */
    solve_with_options(options: SolveOptions): SolveOutcome;
    /**
     * Like `solve()`, bounded to `timeout_ms` milliseconds.
     */
    solve_with_timeout(timeout_ms: number): boolean;
    /**
     * Formats the field state as an ASCII spec string.
     */
    to_spec(): string;
    /**
     * Returns the number of remaining unresolved `Unknown` cells (excluding inferred
     * cells).
     */
    unknown_count(): number;
    /**
     * Returns a flat row-major `Int8Array` of visible cell states:
     * `-1 = Unknown`, `-2 = Mine`, `-3 = Wall`, `0..=8 = Opened(n)`.
     */
    visible_cells(): Int8Array;
    /**
     * Returns the number of interior wall cells (`@`).
     */
    wall_count(): number;
}

/**
 * 2D integer grid coordinate `(x, y)` with `(0, 0)` at the top-left corner.
 */
export class Point {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Creates a new [`Point`] at `(x, y)`.
     */
    constructor(x: number, y: number);
    /**
     * Formats the point as `(x, y)`.
     */
    to_string(): string;
    /**
     * Zero-based column index from the left edge.
     */
    x: number;
    /**
     * Zero-based row index from the top edge.
     */
    y: number;
}

/**
 * Maximum algorithmic pass depth for [`MineField::solve_with_options`](crate::MineField::solve_with_options).
 */
export enum SolveDepth {
    /**
     * Single-clue neighbor reductions (`Basic`) only.
     */
    Basic = 1,
    /**
     * Single-clue (`Basic`) and overlapping two-clue (`Pair`) reductions.
     */
    Pair = 2,
    /**
     * Exhaustive frontier partition solving and global `mine_count` deductions (default).
     */
    Complete = 3,
}

/**
 * Deterministic work and wall-clock duration limits for bounded
 * [`BoardHunter`](crate::BoardHunter) or [`MineField`](crate::MineField) operations.
 */
export class SolveLimits {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns the configured wall-clock duration cap in milliseconds, if any.
     */
    max_duration_ms(): number | undefined;
    /**
     * Returns the configured work-unit cap, if any.
     */
    max_work(): number | undefined;
    /**
     * Creates an unbounded [`SolveLimits`] with no work or duration limit.
     */
    constructor();
    /**
     * Caps wall-clock duration in milliseconds for the operation.
     */
    with_max_duration_ms(max_duration_ms: number): void;
    /**
     * Caps deterministic work units consumed by the operation.
     */
    with_max_work(max_work: number): void;
}

/**
 * Execution options governing solver depth, early exit, difficulty attribution, and budgets.
 */
export class SolveOptions {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns the fallback mine density prior.
     */
    fallback_density(): number;
    /**
     * Returns the configured difficulty-attribution granularity.
     */
    level_granularity(): LevelGranularity;
    /**
     * Extracts the work and duration limits into a [`SolveLimits`].
     */
    limits(): SolveLimits;
    /**
     * Returns the configured wall-clock duration cap in milliseconds, if any.
     */
    max_duration_ms(): number | undefined;
    /**
     * Returns the configured work-unit cap, if any.
     */
    max_work(): number | undefined;
    /**
     * Creates default options (`Complete`, no budget limits, `return_early = false`, `Fast`).
     */
    constructor();
    /**
     * Returns whether early exit on the first safe cell is enabled.
     */
    return_early(): boolean;
    /**
     * Returns the configured maximum [`SolveDepth`].
     */
    solve_depth(): SolveDepth;
    /**
     * Sets the prior mine density (clamped to `0.0..=1.0`, default `0.20`).
     */
    with_fallback_density(density: number): void;
    /**
     * Sets the [`DifficultyLevel`](crate::DifficultyLevel) attribution granularity.
     */
    with_level_granularity(granularity: LevelGranularity): void;
    /**
     * Limits solver execution to approximately `duration_ms` milliseconds of wall-clock time.
     */
    with_max_duration_ms(duration_ms: number): void;
    /**
     * Limits solver execution to at most `work` deterministic work units.
     */
    with_max_work(work: number): void;
    /**
     * When `true`, skips higher passes once a safe cell is available after `Basic`.
     */
    with_return_early(return_early: boolean): void;
    /**
     * Limits [`MineField::solve_with_options`](crate::MineField::solve_with_options) to at most
     * `depth`.
     */
    with_solve_depth(depth: SolveDepth): void;
}

/**
 * Completion summary and remaining budget returned by
 * [`MineField::solve_with_options`](crate::MineField::solve_with_options) and
 * [`MineField::calculate_probabilities_with_options`](crate::MineField::calculate_probabilities_with_options).
 */
export class SolveOutcome {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Returns `true` if at least one safe cell is currently known.
     */
    has_safe_cell(): boolean;
    /**
     * Returns `true` if at least one active frontier region exceeded size limits and was skipped.
     */
    has_skipped_too_large(): boolean;
    /**
     * Returns `true` if all requested work completed without interruption or oversized skips.
     */
    is_complete(): boolean;
    /**
     * Returns remaining wall-clock duration in milliseconds if `max_duration_ms` was set.
     */
    remaining_duration_ms(): number | undefined;
    /**
     * Returns [`SolveOptions`] carrying the remaining budgets for reuse on a subsequent call.
     */
    remaining_options(): SolveOptions;
    /**
     * Returns remaining work units if `max_work` was set, or `undefined`.
     */
    remaining_work(): number | undefined;
    /**
     * Returns `true` if solving stopped early because `max_work` or `max_duration_ms` expired.
     */
    was_interrupted(): boolean;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_advanceresult_free: (a: number, b: number) => void;
    readonly __wbg_board_free: (a: number, b: number) => void;
    readonly __wbg_boardcell_free: (a: number, b: number) => void;
    readonly __wbg_boardconfig_free: (a: number, b: number) => void;
    readonly __wbg_boarddifficulty_free: (a: number, b: number) => void;
    readonly __wbg_boardhunter_free: (a: number, b: number) => void;
    readonly __wbg_cell_free: (a: number, b: number) => void;
    readonly __wbg_cellprobability_free: (a: number, b: number) => void;
    readonly __wbg_cellvalue_free: (a: number, b: number) => void;
    readonly __wbg_diagnoseoptions_free: (a: number, b: number) => void;
    readonly __wbg_dimensions_free: (a: number, b: number) => void;
    readonly __wbg_frontiercell_free: (a: number, b: number) => void;
    readonly __wbg_game_free: (a: number, b: number) => void;
    readonly __wbg_get_dimensions_height: (a: number) => number;
    readonly __wbg_get_dimensions_width: (a: number) => number;
    readonly __wbg_get_huntprogress_attempts: (a: number) => number;
    readonly __wbg_get_huntprogress_best_score: (a: number) => [number, number];
    readonly __wbg_get_huntprogress_best_so_far_score: (a: number) => [number, number];
    readonly __wbg_get_huntprogress_criteria_distance: (a: number) => [number, number];
    readonly __wbg_get_huntprogress_has_new_best: (a: number) => number;
    readonly __wbg_get_huntprogress_work_used: (a: number) => number;
    readonly __wbg_get_point_x: (a: number) => number;
    readonly __wbg_get_point_y: (a: number) => number;
    readonly __wbg_hint_free: (a: number, b: number) => void;
    readonly __wbg_hintoptions_free: (a: number, b: number) => void;
    readonly __wbg_huntcriteria_free: (a: number, b: number) => void;
    readonly __wbg_huntedboard_free: (a: number, b: number) => void;
    readonly __wbg_huntestimate_free: (a: number, b: number) => void;
    readonly __wbg_huntoutcome_free: (a: number, b: number) => void;
    readonly __wbg_huntprogress_free: (a: number, b: number) => void;
    readonly __wbg_inferencestats_free: (a: number, b: number) => void;
    readonly __wbg_inferredvalue_free: (a: number, b: number) => void;
    readonly __wbg_invalidconflict_free: (a: number, b: number) => void;
    readonly __wbg_invaliddiagnosis_free: (a: number, b: number) => void;
    readonly __wbg_minefield_free: (a: number, b: number) => void;
    readonly __wbg_point_free: (a: number, b: number) => void;
    readonly __wbg_set_dimensions_height: (a: number, b: number) => void;
    readonly __wbg_set_dimensions_width: (a: number, b: number) => void;
    readonly __wbg_set_point_x: (a: number, b: number) => void;
    readonly __wbg_set_point_y: (a: number, b: number) => void;
    readonly __wbg_solvelimits_free: (a: number, b: number) => void;
    readonly __wbg_solveoptions_free: (a: number, b: number) => void;
    readonly __wbg_solveoutcome_free: (a: number, b: number) => void;
    readonly advanceresult_next_hint_level: (a: number) => number;
    readonly advanceresult_next_hint_point: (a: number) => number;
    readonly advanceresult_reached_target: (a: number) => number;
    readonly advanceresult_steps: (a: number) => number;
    readonly advanceresult_stop: (a: number) => number;
    readonly board_bbbv: (a: number) => number;
    readonly board_board_cell: (a: number, b: number) => [number, number, number];
    readonly board_dimensions: (a: number) => number;
    readonly board_empty: (a: number) => [number, number, number];
    readonly board_evaluate_difficulty: (a: number, b: number) => [number, number, number];
    readonly board_evaluate_difficulty_with_options: (a: number, b: number, c: number) => [number, number, number];
    readonly board_evaluate_difficulty_with_timeout: (a: number, b: number, c: number) => [number, number, number];
    readonly board_from_points: (a: number, b: number, c: number) => [number, number, number];
    readonly board_from_points_with_walls: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly board_from_spec: (a: number, b: number) => [number, number, number];
    readonly board_height: (a: number) => number;
    readonly board_into_game: (a: number) => number;
    readonly board_is_mine: (a: number, b: number) => [number, number, number];
    readonly board_is_mine_at: (a: number, b: number, c: number) => [number, number, number];
    readonly board_is_wall: (a: number, b: number) => [number, number, number];
    readonly board_mine_count: (a: number) => number;
    readonly board_mine_map: (a: number) => [number, number];
    readonly board_mines: (a: number) => [number, number];
    readonly board_random_safe_cell: (a: number, b: number, c: any) => [number, number, number];
    readonly board_random_unconstrained: (a: number, b: any) => [number, number, number];
    readonly board_random_zero_region: (a: number, b: number, c: any) => [number, number, number];
    readonly board_random_zero_region_seeded: (a: number, b: number, c: number) => [number, number, number];
    readonly board_to_game: (a: number) => number;
    readonly board_to_spec: (a: number) => [number, number];
    readonly board_wall_count: (a: number) => number;
    readonly board_walls: (a: number) => [number, number];
    readonly board_width: (a: number) => number;
    readonly boardcell_inferred: (a: number) => number;
    readonly boardcell_point: (a: number) => number;
    readonly boardcell_to_cell: (a: number) => number;
    readonly boardcell_value: (a: number) => number;
    readonly boardconfig_area: (a: number) => number;
    readonly boardconfig_beginner: () => number;
    readonly boardconfig_dimensions: (a: number) => number;
    readonly boardconfig_expert: () => number;
    readonly boardconfig_from_dimensions: (a: number, b: number) => number;
    readonly boardconfig_height: (a: number) => number;
    readonly boardconfig_intermediate: () => number;
    readonly boardconfig_large: () => number;
    readonly boardconfig_mine_count: (a: number) => number;
    readonly boardconfig_new: (a: number, b: number, c: number) => number;
    readonly boardconfig_to_string: (a: number) => [number, number];
    readonly boardconfig_width: (a: number) => number;
    readonly boarddifficulty_difficulty_score: (a: number) => number;
    readonly boarddifficulty_guesses: (a: number) => number;
    readonly boarddifficulty_inference_stats: (a: number) => number;
    readonly boarddifficulty_peak_level: (a: number) => number;
    readonly boardhunter_board_config: (a: number) => number;
    readonly boardhunter_calibrate: (a: number) => number;
    readonly boardhunter_criteria: (a: number) => number;
    readonly boardhunter_dimensions: (a: number) => number;
    readonly boardhunter_estimate: (a: number) => number;
    readonly boardhunter_estimate_with_us_per_cell: (a: number, b: number) => number;
    readonly boardhunter_from_mine_field: (a: number, b: number) => [number, number, number];
    readonly boardhunter_height: (a: number) => number;
    readonly boardhunter_hunt: (a: number, b: any) => [number, number, number];
    readonly boardhunter_hunt_hardest: (a: number, b: number, c: any) => [number, number, number];
    readonly boardhunter_hunt_hardest_seeded: (a: number, b: number, c: number) => [number, number, number];
    readonly boardhunter_hunt_hardest_with_limits: (a: number, b: number, c: any) => [number, number, number];
    readonly boardhunter_hunt_hardest_with_limits_seeded: (a: number, b: number, c: number) => [number, number, number];
    readonly boardhunter_hunt_hardest_with_progress: (a: number, b: number, c: any, d: any) => [number, number, number];
    readonly boardhunter_hunt_hardest_with_progress_seeded: (a: number, b: number, c: number, d: any) => [number, number, number];
    readonly boardhunter_hunt_seeded: (a: number, b: number) => [number, number, number];
    readonly boardhunter_hunt_with_limits: (a: number, b: number, c: any) => [number, number, number];
    readonly boardhunter_hunt_with_limits_seeded: (a: number, b: number, c: number) => [number, number, number];
    readonly boardhunter_hunt_with_progress: (a: number, b: number, c: any, d: any) => [number, number, number];
    readonly boardhunter_hunt_with_progress_seeded: (a: number, b: number, c: number, d: any) => [number, number, number];
    readonly boardhunter_mine_count: (a: number) => number;
    readonly boardhunter_new: (a: number, b: number) => [number, number, number];
    readonly boardhunter_no_guess: (a: number) => [number, number, number];
    readonly boardhunter_set_criteria: (a: number, b: number) => void;
    readonly boardhunter_set_mine_count: (a: number, b: number) => [number, number];
    readonly boardhunter_width: (a: number) => number;
    readonly cell_mine: (a: number) => number;
    readonly cell_new: (a: number, b: number) => number;
    readonly cell_opened: (a: number, b: number) => [number, number, number];
    readonly cell_point: (a: number) => number;
    readonly cell_to_string: (a: number) => [number, number];
    readonly cell_unknown: (a: number) => number;
    readonly cell_value: (a: number) => number;
    readonly cell_wall: (a: number) => number;
    readonly cellprobability_is_calculated: (a: number) => number;
    readonly cellprobability_is_exact: (a: number) => number;
    readonly cellprobability_value: (a: number) => [number, number];
    readonly cellvalue_is_mine: (a: number) => number;
    readonly cellvalue_is_opened: (a: number) => number;
    readonly cellvalue_is_unknown: (a: number) => number;
    readonly cellvalue_is_wall: (a: number) => number;
    readonly cellvalue_kind: (a: number) => number;
    readonly cellvalue_mine: () => number;
    readonly cellvalue_opened: (a: number) => [number, number, number];
    readonly cellvalue_opened_count: (a: number) => number;
    readonly cellvalue_to_string: (a: number) => [number, number];
    readonly cellvalue_unknown: () => number;
    readonly cellvalue_wall: () => number;
    readonly diagnoseoptions_include_mines_as_suspect: (a: number) => number;
    readonly diagnoseoptions_new: () => number;
    readonly diagnoseoptions_with_include_mines_as_suspect: (a: number, b: number) => void;
    readonly diagnoseoptions_with_limits: (a: number, b: number) => void;
    readonly diagnoseoptions_with_max_duration_ms: (a: number, b: number) => [number, number];
    readonly dimensions_area: (a: number) => number;
    readonly dimensions_beginner: () => number;
    readonly dimensions_contains: (a: number, b: number) => number;
    readonly dimensions_expert: () => number;
    readonly dimensions_intermediate: () => number;
    readonly dimensions_large: () => number;
    readonly dimensions_new: (a: number, b: number) => number;
    readonly dimensions_perimeter: (a: number) => number;
    readonly dimensions_points: (a: number) => [number, number];
    readonly dimensions_to_string: (a: number) => [number, number];
    readonly frontiercell_point: (a: number) => number;
    readonly frontiercell_probability: (a: number) => number;
    readonly game_advance_to_level: (a: number, b: number) => number;
    readonly game_advance_to_level_with_options: (a: number, b: number, c: number) => number;
    readonly game_advance_to_level_with_timeout: (a: number, b: number, c: number) => [number, number, number];
    readonly game_bbbv: (a: number) => number;
    readonly game_board_cell: (a: number, b: number) => [number, number, number];
    readonly game_board_to_spec: (a: number) => [number, number];
    readonly game_calculate_probabilities: (a: number) => number;
    readonly game_calculate_probabilities_with_options: (a: number, b: number) => number;
    readonly game_calculate_probabilities_with_timeout: (a: number, b: number) => [number, number, number];
    readonly game_cell: (a: number, b: number) => [number, number, number];
    readonly game_cell_probability: (a: number, b: number) => [number, number, number];
    readonly game_cells: (a: number) => [number, number];
    readonly game_diagnose_invalid: (a: number) => number;
    readonly game_diagnose_invalid_with_options: (a: number, b: number) => number;
    readonly game_diagnose_invalid_with_timeout: (a: number, b: number) => [number, number, number];
    readonly game_dimensions: (a: number) => number;
    readonly game_direct_basic_mines: (a: number) => [number, number];
    readonly game_ensure_mine: (a: number, b: number, c: any) => [number, number];
    readonly game_ensure_mine_with_options: (a: number, b: number, c: number, d: any) => [number, number];
    readonly game_ensure_mine_with_timeout: (a: number, b: number, c: number, d: any) => [number, number];
    readonly game_ensure_safe: (a: number, b: number, c: any) => [number, number];
    readonly game_ensure_safe_with_options: (a: number, b: number, c: number, d: any) => [number, number];
    readonly game_ensure_safe_with_timeout: (a: number, b: number, c: number, d: any) => [number, number];
    readonly game_evaluate_remaining_difficulty: (a: number) => number;
    readonly game_evaluate_remaining_difficulty_with_options: (a: number, b: number) => number;
    readonly game_evaluate_remaining_difficulty_with_timeout: (a: number, b: number) => [number, number, number];
    readonly game_expand_inferred_safe: (a: number) => number;
    readonly game_expand_point: (a: number, b: number, c: number) => [number, number];
    readonly game_expand_points: (a: number, b: number, c: number) => [number, number];
    readonly game_expose_points: (a: number, b: number, c: number) => [number, number];
    readonly game_exterior_cells: (a: number) => [number, number];
    readonly game_exterior_probability: (a: number) => number;
    readonly game_from_board: (a: number) => number;
    readonly game_from_board_with_exposed: (a: number, b: number, c: number) => [number, number, number];
    readonly game_from_mine_field: (a: number, b: any) => [number, number, number];
    readonly game_from_mine_field_with_options: (a: number, b: number, c: any) => [number, number, number];
    readonly game_from_mine_field_with_timeout: (a: number, b: number, c: any) => [number, number, number];
    readonly game_from_points: (a: number, b: number, c: number) => [number, number, number];
    readonly game_from_points_with_walls: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly game_from_spec: (a: number, b: number) => [number, number, number];
    readonly game_frontier_cells: (a: number) => [number, number];
    readonly game_has_inferred_cells: (a: number) => number;
    readonly game_has_inferred_mine_cells: (a: number) => number;
    readonly game_has_inferred_safe_cells: (a: number) => number;
    readonly game_height: (a: number) => number;
    readonly game_hide_points: (a: number, b: number, c: number) => [number, number];
    readonly game_hint: (a: number) => number;
    readonly game_hint_with_options: (a: number, b: number) => number;
    readonly game_hint_with_timeout: (a: number, b: number) => [number, number, number];
    readonly game_inference_stats: (a: number) => number;
    readonly game_inferred_mine_cells: (a: number) => [number, number];
    readonly game_inferred_safe_cells: (a: number) => [number, number];
    readonly game_into_board: (a: number) => number;
    readonly game_into_mine_field: (a: number) => number;
    readonly game_invalid_cells: (a: number) => [number, number];
    readonly game_is_mine: (a: number, b: number) => [number, number, number];
    readonly game_is_mine_at: (a: number, b: number, c: number) => [number, number, number];
    readonly game_is_wall: (a: number, b: number) => [number, number, number];
    readonly game_is_won: (a: number) => number;
    readonly game_mine_count: (a: number) => number;
    readonly game_mine_map: (a: number) => [number, number];
    readonly game_mines: (a: number) => [number, number];
    readonly game_new: (a: number) => [number, number, number];
    readonly game_opened_count: (a: number) => number;
    readonly game_random_safe_cell: (a: number, b: number, c: any) => [number, number, number];
    readonly game_random_unconstrained: (a: number, b: any) => [number, number, number];
    readonly game_random_zero_region: (a: number, b: number, c: any) => [number, number, number];
    readonly game_random_zero_region_seeded: (a: number, b: number, c: number) => [number, number, number];
    readonly game_set_cell: (a: number, b: number) => [number, number];
    readonly game_set_cells: (a: number, b: number, c: number) => [number, number];
    readonly game_solve: (a: number) => number;
    readonly game_solve_until_safe: (a: number) => number;
    readonly game_solve_until_safe_with_timeout: (a: number, b: number) => [number, number, number];
    readonly game_solve_with_options: (a: number, b: number) => number;
    readonly game_solve_with_timeout: (a: number, b: number) => [number, number, number];
    readonly game_to_spec: (a: number) => [number, number];
    readonly game_unknown_count: (a: number) => number;
    readonly game_verify_practice_level: (a: number, b: number) => number;
    readonly game_verify_practice_level_with_options: (a: number, b: number, c: number) => number;
    readonly game_verify_practice_level_with_timeout: (a: number, b: number, c: number) => [number, number, number];
    readonly game_visible_cells: (a: number) => [number, number];
    readonly game_wall_count: (a: number) => number;
    readonly game_walls: (a: number) => [number, number];
    readonly game_width: (a: number) => number;
    readonly hint_is_chord: (a: number) => number;
    readonly hint_is_logical: (a: number) => number;
    readonly hint_level: (a: number) => number;
    readonly hint_mines: (a: number) => [number, number];
    readonly hint_point: (a: number) => number;
    readonly hint_probability: (a: number) => [number, number];
    readonly hintoptions_aggressive: () => number;
    readonly hintoptions_chord_strategy: (a: number) => number;
    readonly hintoptions_easiest: () => number;
    readonly hintoptions_fully_flagged: () => number;
    readonly hintoptions_include_mines: (a: number) => number;
    readonly hintoptions_local_chords: () => number;
    readonly hintoptions_new: () => number;
    readonly hintoptions_skilled: () => number;
    readonly hintoptions_solve_options: (a: number) => number;
    readonly hintoptions_with_chord_strategy: (a: number, b: number) => void;
    readonly hintoptions_with_mines: (a: number, b: number) => void;
    readonly hintoptions_with_solve_options: (a: number, b: number) => void;
    readonly huntcriteria_easy: () => number;
    readonly huntcriteria_estimate_for: (a: number, b: number) => number;
    readonly huntcriteria_estimate_for_with_us_per_cell: (a: number, b: number, c: number) => number;
    readonly huntcriteria_fixed_start_point: (a: number) => number;
    readonly huntcriteria_max_bbbv: (a: number) => number;
    readonly huntcriteria_max_difficulty_score: (a: number) => [number, number];
    readonly huntcriteria_max_guesses: (a: number) => number;
    readonly huntcriteria_max_inferences: (a: number, b: number) => number;
    readonly huntcriteria_max_waves: (a: number, b: number) => number;
    readonly huntcriteria_min_bbbv: (a: number) => number;
    readonly huntcriteria_min_difficulty_score: (a: number) => [number, number];
    readonly huntcriteria_min_guesses: (a: number) => number;
    readonly huntcriteria_min_inferences: (a: number, b: number) => number;
    readonly huntcriteria_min_waves: (a: number, b: number) => number;
    readonly huntcriteria_new: () => number;
    readonly huntcriteria_no_guess: () => number;
    readonly huntcriteria_trivial: () => number;
    readonly huntcriteria_with_bbbv: (a: number, b: number, c: number) => void;
    readonly huntcriteria_with_difficulty_score: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly huntcriteria_with_fixed_safe_cell: (a: number, b: number) => void;
    readonly huntcriteria_with_fixed_zero_region: (a: number, b: number) => void;
    readonly huntcriteria_with_guesses: (a: number, b: number, c: number) => void;
    readonly huntcriteria_with_inferences: (a: number, b: number, c: number, d: number) => void;
    readonly huntcriteria_with_random_safe_cell: (a: number) => void;
    readonly huntcriteria_with_random_zero_region: (a: number) => void;
    readonly huntcriteria_with_unconstrained_start: (a: number) => void;
    readonly huntcriteria_with_waves: (a: number, b: number, c: number, d: number) => void;
    readonly huntedboard_attempts: (a: number) => number;
    readonly huntedboard_bbbv: (a: number) => number;
    readonly huntedboard_board: (a: number) => number;
    readonly huntedboard_board_cell: (a: number, b: number) => [number, number, number];
    readonly huntedboard_criteria_distance: (a: number) => number;
    readonly huntedboard_difficulty_score: (a: number) => number;
    readonly huntedboard_dimensions: (a: number) => number;
    readonly huntedboard_guesses: (a: number) => number;
    readonly huntedboard_height: (a: number) => number;
    readonly huntedboard_inference_stats: (a: number) => number;
    readonly huntedboard_into_board: (a: number) => number;
    readonly huntedboard_into_game: (a: number) => number;
    readonly huntedboard_is_mine: (a: number, b: number) => [number, number, number];
    readonly huntedboard_is_mine_at: (a: number, b: number, c: number) => [number, number, number];
    readonly huntedboard_is_wall: (a: number, b: number) => [number, number, number];
    readonly huntedboard_mine_count: (a: number) => number;
    readonly huntedboard_mine_map: (a: number) => [number, number];
    readonly huntedboard_mines: (a: number) => [number, number];
    readonly huntedboard_start: (a: number) => number;
    readonly huntedboard_to_game: (a: number) => number;
    readonly huntedboard_to_spec: (a: number) => [number, number];
    readonly huntedboard_walls: (a: number) => [number, number];
    readonly huntedboard_width: (a: number) => number;
    readonly huntestimate_expected_attempts: (a: number) => number;
    readonly huntestimate_expected_duration_ms: (a: number) => [number, number];
    readonly huntestimate_pass_probability: (a: number) => number;
    readonly huntestimate_to_string: (a: number) => [number, number];
    readonly huntoutcome_attempts: (a: number) => number;
    readonly huntoutcome_best_so_far: (a: number) => number;
    readonly huntoutcome_board: (a: number) => number;
    readonly huntoutcome_criteria_distance: (a: number) => [number, number];
    readonly huntoutcome_has_best_so_far: (a: number) => number;
    readonly huntoutcome_has_board: (a: number) => number;
    readonly huntoutcome_into_best_so_far: (a: number) => number;
    readonly huntoutcome_into_board: (a: number) => number;
    readonly huntoutcome_remaining_duration_ms: (a: number) => [number, number];
    readonly huntoutcome_remaining_limits: (a: number) => number;
    readonly huntoutcome_remaining_work: (a: number) => [number, number];
    readonly huntoutcome_take_best_so_far: (a: number) => number;
    readonly huntoutcome_take_board: (a: number) => number;
    readonly huntoutcome_was_interrupted: (a: number) => number;
    readonly huntprogress_best_so_far: (a: number) => number;
    readonly huntprogress_has_best_so_far: (a: number) => number;
    readonly huntprogress_take_best_so_far: (a: number) => number;
    readonly inferencestats_count: (a: number, b: number) => number;
    readonly inferencestats_difficulty_score: (a: number, b: number) => number;
    readonly inferencestats_mine_count: (a: number, b: number) => number;
    readonly inferencestats_peak_level: (a: number) => number;
    readonly inferencestats_safe_count: (a: number, b: number) => number;
    readonly inferencestats_total: (a: number) => number;
    readonly inferencestats_total_mines: (a: number) => number;
    readonly inferencestats_total_safe: (a: number) => number;
    readonly inferencestats_total_waves: (a: number) => number;
    readonly inferencestats_wave_count: (a: number, b: number) => number;
    readonly inferredvalue_is_mine: (a: number) => number;
    readonly inferredvalue_is_none: (a: number) => number;
    readonly inferredvalue_is_safe: (a: number) => number;
    readonly inferredvalue_kind: (a: number) => number;
    readonly inferredvalue_level: (a: number) => number;
    readonly invalidconflict_clues: (a: number) => [number, number];
    readonly invalidconflict_has_additional_conflicts: (a: number) => number;
    readonly invalidconflict_is_minimal: (a: number) => number;
    readonly invalidconflict_suspect_mines: (a: number) => [number, number];
    readonly invalidconflict_witness_cells: (a: number) => [number, number];
    readonly invaliddiagnosis_budget_phase: (a: number) => number;
    readonly invaliddiagnosis_conflicts: (a: number) => [number, number];
    readonly invaliddiagnosis_is_valid: (a: number) => number;
    readonly invaliddiagnosis_max_possible_mines: (a: number) => number;
    readonly invaliddiagnosis_min_possible_mines: (a: number) => number;
    readonly invaliddiagnosis_required_mines: (a: number) => number;
    readonly invaliddiagnosis_status: (a: number) => number;
    readonly invaliddiagnosis_timed_out: (a: number) => number;
    readonly minefield_calculate_probabilities: (a: number) => number;
    readonly minefield_calculate_probabilities_with_options: (a: number, b: number) => number;
    readonly minefield_calculate_probabilities_with_timeout: (a: number, b: number) => [number, number, number];
    readonly minefield_cell: (a: number, b: number) => [number, number, number];
    readonly minefield_cell_probability: (a: number, b: number) => [number, number, number];
    readonly minefield_cells: (a: number) => [number, number];
    readonly minefield_diagnose_invalid: (a: number) => number;
    readonly minefield_diagnose_invalid_with_options: (a: number, b: number) => number;
    readonly minefield_diagnose_invalid_with_timeout: (a: number, b: number) => [number, number, number];
    readonly minefield_dimensions: (a: number) => number;
    readonly minefield_direct_basic_mines: (a: number) => [number, number];
    readonly minefield_exterior_cells: (a: number) => [number, number];
    readonly minefield_exterior_probability: (a: number) => number;
    readonly minefield_from_cells: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly minefield_from_spec: (a: number, b: number) => [number, number, number];
    readonly minefield_frontier_cells: (a: number) => [number, number];
    readonly minefield_has_inferred_cells: (a: number) => number;
    readonly minefield_has_inferred_mine_cells: (a: number) => number;
    readonly minefield_has_inferred_safe_cells: (a: number) => number;
    readonly minefield_hint: (a: number) => number;
    readonly minefield_hint_with_options: (a: number, b: number) => number;
    readonly minefield_hint_with_timeout: (a: number, b: number) => [number, number, number];
    readonly minefield_inference_stats: (a: number) => number;
    readonly minefield_inferred_mine_cells: (a: number) => [number, number];
    readonly minefield_inferred_safe_cells: (a: number) => [number, number];
    readonly minefield_invalid_cells: (a: number) => [number, number];
    readonly minefield_is_won: (a: number) => number;
    readonly minefield_mine_count: (a: number) => number;
    readonly minefield_new: (a: number, b: number) => [number, number, number];
    readonly minefield_opened_count: (a: number) => number;
    readonly minefield_reset: (a: number, b: number) => [number, number];
    readonly minefield_sample_board: (a: number, b: any) => [number, number, number];
    readonly minefield_sample_board_with_options: (a: number, b: number, c: any) => [number, number, number];
    readonly minefield_sample_board_with_timeout: (a: number, b: number, c: any) => [number, number, number];
    readonly minefield_sample_no_guess_board: (a: number, b: any) => [number, number, number];
    readonly minefield_sample_no_guess_board_with_options: (a: number, b: number, c: any) => [number, number, number];
    readonly minefield_sample_no_guess_board_with_timeout: (a: number, b: number, c: any) => [number, number, number];
    readonly minefield_set_cell: (a: number, b: number) => [number, number];
    readonly minefield_set_cells: (a: number, b: number, c: number) => [number, number];
    readonly minefield_solve: (a: number) => number;
    readonly minefield_solve_until_safe: (a: number) => number;
    readonly minefield_solve_until_safe_with_timeout: (a: number, b: number) => [number, number, number];
    readonly minefield_solve_with_options: (a: number, b: number) => number;
    readonly minefield_solve_with_timeout: (a: number, b: number) => [number, number, number];
    readonly minefield_to_spec: (a: number) => [number, number];
    readonly minefield_unknown_count: (a: number) => number;
    readonly minefield_visible_cells: (a: number) => [number, number];
    readonly minefield_wall_count: (a: number) => number;
    readonly point_new: (a: number, b: number) => number;
    readonly point_to_string: (a: number) => [number, number];
    readonly solvelimits_max_duration_ms: (a: number) => [number, number];
    readonly solvelimits_max_work: (a: number) => [number, number];
    readonly solvelimits_new: () => number;
    readonly solvelimits_with_max_duration_ms: (a: number, b: number) => [number, number];
    readonly solvelimits_with_max_work: (a: number, b: number) => [number, number];
    readonly solveoptions_fallback_density: (a: number) => number;
    readonly solveoptions_level_granularity: (a: number) => number;
    readonly solveoptions_limits: (a: number) => number;
    readonly solveoptions_max_duration_ms: (a: number) => [number, number];
    readonly solveoptions_max_work: (a: number) => [number, number];
    readonly solveoptions_new: () => number;
    readonly solveoptions_return_early: (a: number) => number;
    readonly solveoptions_solve_depth: (a: number) => number;
    readonly solveoptions_with_fallback_density: (a: number, b: number) => void;
    readonly solveoptions_with_level_granularity: (a: number, b: number) => void;
    readonly solveoptions_with_max_duration_ms: (a: number, b: number) => [number, number];
    readonly solveoptions_with_max_work: (a: number, b: number) => [number, number];
    readonly solveoptions_with_return_early: (a: number, b: number) => void;
    readonly solveoptions_with_solve_depth: (a: number, b: number) => void;
    readonly solveoutcome_has_safe_cell: (a: number) => number;
    readonly solveoutcome_has_skipped_too_large: (a: number) => number;
    readonly solveoutcome_is_complete: (a: number) => number;
    readonly solveoutcome_remaining_duration_ms: (a: number) => [number, number];
    readonly solveoutcome_remaining_options: (a: number) => number;
    readonly solveoutcome_remaining_work: (a: number) => [number, number];
    readonly solveoutcome_was_interrupted: (a: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
