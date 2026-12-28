/* @ts-self-types="./minesweeper_solver_wasm.d.ts" */

/**
 * Result of advancing a `Game` by opening the simplest logical move at each step (no chording)
 * toward a target `DifficultyLevel`.
 */
export class AdvanceResult {
    static __wrap(ptr) {
        const obj = Object.create(AdvanceResult.prototype);
        obj.__wbg_ptr = ptr;
        AdvanceResultFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AdvanceResultFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_advanceresult_free(ptr, 0);
    }
    /**
     * `DifficultyLevel` of the next logical hint when available, or `undefined`.
     * @returns {DifficultyLevel | undefined}
     */
    next_hint_level() {
        const ret = wasm.advanceresult_next_hint_level(this.__wbg_ptr);
        return ret === 0 ? undefined : ret;
    }
    /**
     * Coordinate of the next hint when `reached_target()` is `true` or `stop() == NeedsGuess`
     * (when a fallback hint is available), or `undefined`.
     * @returns {Point | undefined}
     */
    next_hint_point() {
        const ret = wasm.advanceresult_next_hint_point(this.__wbg_ptr);
        return ret === 0 ? undefined : Point.__wrap(ret);
    }
    /**
     * Returns `true` if advancement stopped at a logical move with `level >= target_level`.
     * @returns {boolean}
     */
    reached_target() {
        const ret = wasm.advanceresult_reached_target(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Number of single-cell moves expanded before stopping.
     * @returns {number}
     */
    steps() {
        const ret = wasm.advanceresult_steps(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Why advancement stopped.
     * @returns {AdvanceStop}
     */
    stop() {
        const ret = wasm.advanceresult_stop(this.__wbg_ptr);
        return ret;
    }
}
if (Symbol.dispose) AdvanceResult.prototype[Symbol.dispose] = AdvanceResult.prototype.free;

/**
 * Reason `Game.advance_to_level()` stopped advancing.
 * @enum {0 | 1 | 2 | 3}
 */
export const AdvanceStop = Object.freeze({
    /**
     * Stopped right before a logical move with `level >= target_level`.
     */
    ReachedTarget: 0, "0": "ReachedTarget",
    /**
     * Board was completely solved before reaching `target_level`.
     */
    Won: 1, "1": "Won",
    /**
     * Logical solving stalled and a guess is required before reaching `target_level`.
     */
    NeedsGuess: 2, "2": "NeedsGuess",
    /**
     * Search timed out or exhausted its work budget before reaching a stopping condition.
     */
    Interrupted: 3, "3": "Interrupted",
});

/**
 * Complete ground-truth mine placements, interior walls, and adjacent mine counts.
 */
export class Board {
    static __wrap(ptr) {
        const obj = Object.create(Board.prototype);
        obj.__wbg_ptr = ptr;
        BoardFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BoardFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_board_free(ptr, 0);
    }
    /**
     * Computes the standard 3BV (Bechtel's Board Benchmark Value) for the underlying
     * board.
     * @returns {number}
     */
    bbbv() {
        const ret = wasm.board_bbbv(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns the ground-truth [`CellValue`](crate::CellValue) (`Mine`, `Wall`, or
     * `Opened(0..=8)`) at `point` on the underlying [`Board`].
     *
     * Unlike `MineField.cell(point)` / `Game.cell(point)` which return the
     * player-visible and solver-inferred `BoardCell`, `board_cell(point)` always reads
     * the hidden ground-truth layout.
     * @param {Point} point
     * @returns {CellValue}
     */
    board_cell(point) {
        _assertClass(point, Point);
        const ret = wasm.board_board_cell(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return CellValue.__wrap(ret[0]);
    }
    /**
     * Grid dimensions.
     * @returns {Dimensions}
     */
    dimensions() {
        const ret = wasm.board_dimensions(this.__wbg_ptr);
        return Dimensions.__wrap(ret);
    }
    /**
     * Creates an empty [`Board`] of `dimensions` with zero mines and zero walls.
     * @param {Dimensions} dimensions
     * @returns {Board}
     */
    static empty(dimensions) {
        _assertClass(dimensions, Dimensions);
        const ret = wasm.board_empty(dimensions.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Evaluates the difficulty of this `Board` from `start` by opening the simplest logical move
     * at each step (matching `HuntedBoard.difficulty_score()`).
     *
     * Returns `undefined` if `start` is a mine or interior wall. When logical deductions stall,
     * continues using the safest non-mine guess and reports the count in `guesses()`.
     * @param {Point} start
     * @returns {BoardDifficulty | undefined}
     */
    evaluate_difficulty(start) {
        _assertClass(start, Point);
        const ret = wasm.board_evaluate_difficulty(this.__wbg_ptr, start.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0 ? undefined : BoardDifficulty.__wrap(ret[0]);
    }
    /**
     * Like `evaluate_difficulty`, governed by `options`.
     * @param {Point} start
     * @param {SolveOptions} options
     * @returns {BoardDifficulty | undefined}
     */
    evaluate_difficulty_with_options(start, options) {
        _assertClass(start, Point);
        _assertClass(options, SolveOptions);
        const ret = wasm.board_evaluate_difficulty_with_options(this.__wbg_ptr, start.__wbg_ptr, options.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0 ? undefined : BoardDifficulty.__wrap(ret[0]);
    }
    /**
     * Like `evaluate_difficulty`, bounding solving to `timeout_ms` milliseconds.
     * @param {Point} start
     * @param {number} timeout_ms
     * @returns {BoardDifficulty | undefined}
     */
    evaluate_difficulty_with_timeout(start, timeout_ms) {
        _assertClass(start, Point);
        const ret = wasm.board_evaluate_difficulty_with_timeout(this.__wbg_ptr, start.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0 ? undefined : BoardDifficulty.__wrap(ret[0]);
    }
    /**
     * Creates a [`Board`] of `dimensions` with mines placed at `mines`.
     * @param {Dimensions} dimensions
     * @param {Point[]} mines
     * @returns {Board}
     */
    static from_points(dimensions, mines) {
        _assertClass(dimensions, Dimensions);
        const ptr0 = passArrayJsValueToWasm0(mines, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.board_from_points(dimensions.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Creates a [`Board`] of `dimensions` with mines at `mines` and interior walls at `walls`.
     * @param {Dimensions} dimensions
     * @param {Point[]} mines
     * @param {Point[]} walls
     * @returns {Board}
     */
    static from_points_with_walls(dimensions, mines, walls) {
        _assertClass(dimensions, Dimensions);
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayJsValueToWasm0(mines, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayJsValueToWasm0(walls, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__externref_drop_slice(ptr1, len1); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { wasm.__externref_drop_slice(ptr0, len0); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        const ret = wasm.board_from_points_with_walls(dimensions.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Creates a [`Board`] from an ASCII spec string.
     *
     * Accepts `*` (mine), `#` (wall), and `.` (safe) characters; rows may be separated by
     * newlines.
     * @param {string} spec
     * @returns {Board}
     */
    static from_spec(spec) {
        const ptr0 = passStringToWasm0(spec, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.board_from_spec(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Height of the board in cells.
     * @returns {number}
     */
    height() {
        const ret = wasm.board_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Consumes this [`Board`] into a playable [`Game`] without cloning.
     * @returns {Game}
     */
    into_game() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.board_into_game(ptr);
        return Game.__wrap(ret);
    }
    /**
     * Returns `true` if `point` contains a mine on the underlying [`Board`].
     * @param {Point} point
     * @returns {boolean}
     */
    is_mine(point) {
        _assertClass(point, Point);
        const ret = wasm.board_is_mine(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` if `(x, y)` contains a mine on the underlying [`Board`].
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    is_mine_at(x, y) {
        const ret = wasm.board_is_mine_at(this.__wbg_ptr, x, y);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` if `point` is an interior wall on the underlying [`Board`].
     * @param {Point} point
     * @returns {boolean}
     */
    is_wall(point) {
        _assertClass(point, Point);
        const ret = wasm.board_is_wall(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Total number of mines on the board.
     * @returns {number}
     */
    mine_count() {
        const ret = wasm.board_mine_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns a flat row-major `Uint8Array` (`1` = mine, `0` = not mine).
     * @returns {Uint8Array}
     */
    mine_map() {
        const ret = wasm.board_mine_map(this.__wbg_ptr);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Returns all mine [`Point`] coordinates in row-major order.
     * @returns {Point[]}
     */
    mines() {
        const ret = wasm.board_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Generates a random [`Board`] guaranteeing `start` is mine-free.
     * @param {BoardConfig} config
     * @param {Point} start
     * @param {Function} fill_random
     * @returns {Board}
     */
    static random_safe_cell(config, start, fill_random) {
        _assertClass(config, BoardConfig);
        _assertClass(start, Point);
        const ret = wasm.board_random_safe_cell(config.__wbg_ptr, start.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Generates a random [`Board`] with unconstrained mine placement.
     * @param {BoardConfig} config
     * @param {Function} fill_random
     * @returns {Board}
     */
    static random_unconstrained(config, fill_random) {
        _assertClass(config, BoardConfig);
        const ret = wasm.board_random_unconstrained(config.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Generates a random [`Board`] with a mine-free 3×3 neighborhood around `start`.
     * @param {BoardConfig} config
     * @param {Point} start
     * @param {Function} fill_random
     * @returns {Board}
     */
    static random_zero_region(config, start, fill_random) {
        _assertClass(config, BoardConfig);
        _assertClass(start, Point);
        const ret = wasm.board_random_zero_region(config.__wbg_ptr, start.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Generates a random [`Board`] deterministically from `seed` with a mine-free 3×3 region.
     * @param {BoardConfig} config
     * @param {Point} start
     * @param {number} seed
     * @returns {Board}
     */
    static random_zero_region_seeded(config, start, seed) {
        _assertClass(config, BoardConfig);
        _assertClass(start, Point);
        const ret = wasm.board_random_zero_region_seeded(config.__wbg_ptr, start.__wbg_ptr, seed);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Creates a playable [`Game`] from a clone of this board.
     * @returns {Game}
     */
    to_game() {
        const ret = wasm.board_to_game(this.__wbg_ptr);
        return Game.__wrap(ret);
    }
    /**
     * Formats the ground-truth board as an ASCII spec string.
     * @returns {string}
     */
    to_spec() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.board_to_spec(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Total number of interior wall cells on the board.
     * @returns {number}
     */
    wall_count() {
        const ret = wasm.board_wall_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns all interior wall [`Point`] coordinates in row-major order.
     * @returns {Point[]}
     */
    walls() {
        const ret = wasm.board_walls(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Width of the board in cells.
     * @returns {number}
     */
    width() {
        const ret = wasm.board_width(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) Board.prototype[Symbol.dispose] = Board.prototype.free;

/**
 * A cell on a [`MineField`](crate::MineField) paired with its visible [`CellValue`] and solver
 * [`InferredValue`].
 */
export class BoardCell {
    static __wrap(ptr) {
        const obj = Object.create(BoardCell.prototype);
        obj.__wbg_ptr = ptr;
        BoardCellFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BoardCellFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_boardcell_free(ptr, 0);
    }
    /**
     * Solver deduction for this cell.
     * @returns {InferredValue}
     */
    inferred() {
        const ret = wasm.boardcell_inferred(this.__wbg_ptr);
        return InferredValue.__wrap(ret);
    }
    /**
     * Grid coordinates of the cell.
     * @returns {Point}
     */
    point() {
        const ret = wasm.boardcell_point(this.__wbg_ptr);
        return Point.__wrap(ret);
    }
    /**
     * Converts this [`BoardCell`] into a [`Cell`].
     * @returns {Cell}
     */
    to_cell() {
        const ret = wasm.boardcell_to_cell(this.__wbg_ptr);
        return Cell.__wrap(ret);
    }
    /**
     * Visible state supplied by the user or revealed from the board.
     * @returns {CellValue}
     */
    value() {
        const ret = wasm.boardcell_value(this.__wbg_ptr);
        return CellValue.__wrap(ret);
    }
}
if (Symbol.dispose) BoardCell.prototype[Symbol.dispose] = BoardCell.prototype.free;

/**
 * Grid dimensions and total mine count for a Minesweeper board.
 */
export class BoardConfig {
    static __wrap(ptr) {
        const obj = Object.create(BoardConfig.prototype);
        obj.__wbg_ptr = ptr;
        BoardConfigFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BoardConfigFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_boardconfig_free(ptr, 0);
    }
    /**
     * Returns the grid area.
     * @returns {number}
     */
    area() {
        const ret = wasm.boardconfig_area(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Standard Beginner board (`9×9`, `10` mines).
     * @returns {BoardConfig}
     */
    static beginner() {
        const ret = wasm.boardconfig_beginner();
        return BoardConfig.__wrap(ret);
    }
    /**
     * Returns the grid dimensions.
     * @returns {Dimensions}
     */
    dimensions() {
        const ret = wasm.boardconfig_dimensions(this.__wbg_ptr);
        return Dimensions.__wrap(ret);
    }
    /**
     * Standard Expert board (`30×16`, `99` mines).
     * @returns {BoardConfig}
     */
    static expert() {
        const ret = wasm.boardconfig_expert();
        return BoardConfig.__wrap(ret);
    }
    /**
     * Creates a new [`BoardConfig`] from [`Dimensions`] and `mine_count`.
     * @param {Dimensions} dimensions
     * @param {number} mine_count
     * @returns {BoardConfig}
     */
    static from_dimensions(dimensions, mine_count) {
        _assertClass(dimensions, Dimensions);
        const ret = wasm.boardconfig_from_dimensions(dimensions.__wbg_ptr, mine_count);
        return BoardConfig.__wrap(ret);
    }
    /**
     * Returns the grid height in cells.
     * @returns {number}
     */
    height() {
        const ret = wasm.boardconfig_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Standard Intermediate board (`16×16`, `40` mines).
     * @returns {BoardConfig}
     */
    static intermediate() {
        const ret = wasm.boardconfig_intermediate();
        return BoardConfig.__wrap(ret);
    }
    /**
     * Generic Large board (`100×100`, `1700` mines).
     * @returns {BoardConfig}
     */
    static large() {
        const ret = wasm.boardconfig_large();
        return BoardConfig.__wrap(ret);
    }
    /**
     * Returns the total number of mines.
     * @returns {number}
     */
    mine_count() {
        const ret = wasm.boardconfig_mine_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Creates a new [`BoardConfig`] from `width`, `height`, and `mine_count`.
     * @param {number} width
     * @param {number} height
     * @param {number} mine_count
     */
    constructor(width, height, mine_count) {
        const ret = wasm.boardconfig_new(width, height, mine_count);
        this.__wbg_ptr = ret;
        BoardConfigFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Formats the config as `<width> x <height>/<mines>`.
     * @returns {string}
     */
    to_string() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.boardconfig_to_string(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Returns the grid width in cells.
     * @returns {number}
     */
    width() {
        const ret = wasm.boardconfig_width(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) BoardConfig.prototype[Symbol.dispose] = BoardConfig.prototype.free;

/**
 * Result of scoring a `Board` from a starting position by opening the simplest logical move at
 * each step (matching `HuntedBoard.difficulty_score()`).
 */
export class BoardDifficulty {
    static __wrap(ptr) {
        const obj = Object.create(BoardDifficulty.prototype);
        obj.__wbg_ptr = ptr;
        BoardDifficultyFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BoardDifficultyFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_boarddifficulty_free(ptr, 0);
    }
    /**
     * Difficulty score matching `HuntedBoard.difficulty_score()`.
     * @returns {number}
     */
    difficulty_score() {
        const ret = wasm.boarddifficulty_difficulty_score(this.__wbg_ptr);
        return ret;
    }
    /**
     * Number of guesses required when logical deductions stalled.
     * @returns {number}
     */
    guesses() {
        const ret = wasm.boarddifficulty_guesses(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Per-level inference statistics recorded during the playthrough.
     * @returns {InferenceStats}
     */
    inference_stats() {
        const ret = wasm.boarddifficulty_inference_stats(this.__wbg_ptr);
        return InferenceStats.__wrap(ret);
    }
    /**
     * Highest `DifficultyLevel` reached during the playthrough, or `undefined`.
     * @returns {DifficultyLevel | undefined}
     */
    peak_level() {
        const ret = wasm.boarddifficulty_peak_level(this.__wbg_ptr);
        return ret === 0 ? undefined : ret;
    }
}
if (Symbol.dispose) BoardDifficulty.prototype[Symbol.dispose] = BoardDifficulty.prototype.free;

/**
 * Reusable board hunter that searches random boards matching `HuntCriteria`.
 */
export class BoardHunter {
    static __wrap(ptr) {
        const obj = Object.create(BoardHunter.prototype);
        obj.__wbg_ptr = ptr;
        BoardHunterFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BoardHunterFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_boardhunter_free(ptr, 0);
    }
    /**
     * Board configuration for candidate boards.
     * @returns {BoardConfig}
     */
    board_config() {
        const ret = wasm.boardhunter_board_config(this.__wbg_ptr);
        return BoardConfig.__wrap(ret);
    }
    /**
     * Runs a brief (~15 ms) benchmark on `board_config()` to measure `us_per_cell` speed for
     * `estimate_with_us_per_cell()`.
     * @returns {number}
     */
    calibrate() {
        const ret = wasm.boardhunter_calibrate(this.__wbg_ptr);
        return ret;
    }
    /**
     * Qualification criteria checked for each candidate board.
     * @returns {HuntCriteria}
     */
    criteria() {
        const ret = wasm.boardhunter_criteria(this.__wbg_ptr);
        return HuntCriteria.__wrap(ret);
    }
    /**
     * Dimensions of candidate boards.
     * @returns {Dimensions}
     */
    dimensions() {
        const ret = wasm.boardhunter_dimensions(this.__wbg_ptr);
        return Dimensions.__wrap(ret);
    }
    /**
     * Returns a heuristic estimate of attempts and duration for this hunter's config & criteria.
     *
     * Note: for hunters created via `BoardHunter.from_mine_field()`, this estimate assumes fresh
     * random boards and does **not** condition on already-revealed clues.
     * @returns {HuntEstimate}
     */
    estimate() {
        const ret = wasm.boardhunter_estimate(this.__wbg_ptr);
        return HuntEstimate.__wrap(ret);
    }
    /**
     * Like `estimate()`, using a caller-supplied `us_per_cell` speed calibration (e.g. from
     * `calibrate()`).
     * @param {number} us_per_cell
     * @returns {HuntEstimate}
     */
    estimate_with_us_per_cell(us_per_cell) {
        const ret = wasm.boardhunter_estimate_with_us_per_cell(this.__wbg_ptr, us_per_cell);
        return HuntEstimate.__wrap(ret);
    }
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
     * @param {MineField} field
     * @param {HuntCriteria} criteria
     * @returns {BoardHunter}
     */
    static from_mine_field(field, criteria) {
        _assertClass(field, MineField);
        _assertClass(criteria, HuntCriteria);
        const ret = wasm.boardhunter_from_mine_field(field.__wbg_ptr, criteria.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return BoardHunter.__wrap(ret[0]);
    }
    /**
     * Height of candidate boards in cells.
     * @returns {number}
     */
    height() {
        const ret = wasm.boardhunter_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Searches random boards using `fill_random: (byteCount: number) => Uint8Array` until one
     * qualifies.
     * @param {Function} fill_random
     * @returns {HuntedBoard}
     */
    hunt(fill_random) {
        const ret = wasm.boardhunter_hunt(this.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntedBoard.__wrap(ret[0]);
    }
    /**
     * Searches using `fill_random` for up to `max_duration_ms` milliseconds and returns the
     * highest-scoring qualifying board found.
     * @param {number} max_duration_ms
     * @param {Function} fill_random
     * @returns {HuntOutcome}
     */
    hunt_hardest(max_duration_ms, fill_random) {
        const ret = wasm.boardhunter_hunt_hardest(this.__wbg_ptr, max_duration_ms, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Searches deterministically from `seed` for up to `max_duration_ms` milliseconds and returns
     * the highest-scoring qualifying board found.
     * @param {number} max_duration_ms
     * @param {number} seed
     * @returns {HuntOutcome}
     */
    hunt_hardest_seeded(max_duration_ms, seed) {
        const ret = wasm.boardhunter_hunt_hardest_seeded(this.__wbg_ptr, max_duration_ms, seed);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Searches using `fill_random` until `limits` expire, returning the highest-scoring
     * qualifying board found.
     * @param {SolveLimits} limits
     * @param {Function} fill_random
     * @returns {HuntOutcome}
     */
    hunt_hardest_with_limits(limits, fill_random) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_hardest_with_limits(this.__wbg_ptr, limits.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Searches deterministically from `seed` until `limits` expire, returning the highest-scoring
     * qualifying board found.
     * @param {SolveLimits} limits
     * @param {number} seed
     * @returns {HuntOutcome}
     */
    hunt_hardest_with_limits_seeded(limits, seed) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_hardest_with_limits_seeded(this.__wbg_ptr, limits.__wbg_ptr, seed);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Searches using `fill_random` until `limits` expire or `on_progress(progress)` returns
     * `false`, returning the highest-scoring qualifying board found.
     * @param {SolveLimits} limits
     * @param {Function} fill_random
     * @param {Function} on_progress
     * @returns {HuntOutcome}
     */
    hunt_hardest_with_progress(limits, fill_random, on_progress) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_hardest_with_progress(this.__wbg_ptr, limits.__wbg_ptr, fill_random, on_progress);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Searches deterministically from `seed` until `limits` expire or `on_progress(progress)`
     * returns `false`, returning the highest-scoring qualifying board found.
     * @param {SolveLimits} limits
     * @param {number} seed
     * @param {Function} on_progress
     * @returns {HuntOutcome}
     */
    hunt_hardest_with_progress_seeded(limits, seed, on_progress) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_hardest_with_progress_seeded(this.__wbg_ptr, limits.__wbg_ptr, seed, on_progress);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Hunts deterministically from a `u32` `seed`.
     * @param {number} seed
     * @returns {HuntedBoard}
     */
    hunt_seeded(seed) {
        const ret = wasm.boardhunter_hunt_seeded(this.__wbg_ptr, seed);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntedBoard.__wrap(ret[0]);
    }
    /**
     * Hunts using `fill_random` until a board qualifies or `limits` expire.
     * @param {SolveLimits} limits
     * @param {Function} fill_random
     * @returns {HuntOutcome}
     */
    hunt_with_limits(limits, fill_random) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_with_limits(this.__wbg_ptr, limits.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Hunts deterministically from `seed` until a board qualifies or `limits` expire.
     * @param {SolveLimits} limits
     * @param {number} seed
     * @returns {HuntOutcome}
     */
    hunt_with_limits_seeded(limits, seed) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_with_limits_seeded(this.__wbg_ptr, limits.__wbg_ptr, seed);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Hunts using `fill_random` until a board qualifies, `limits` expire, or
     * `on_progress(progress)` returns `false`.
     * @param {SolveLimits} limits
     * @param {Function} fill_random
     * @param {Function} on_progress
     * @returns {HuntOutcome}
     */
    hunt_with_progress(limits, fill_random, on_progress) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_with_progress(this.__wbg_ptr, limits.__wbg_ptr, fill_random, on_progress);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Hunts deterministically from `seed` until a board qualifies, `limits` expire, or
     * `on_progress(progress)` returns `false`.
     * @param {SolveLimits} limits
     * @param {number} seed
     * @param {Function} on_progress
     * @returns {HuntOutcome}
     */
    hunt_with_progress_seeded(limits, seed, on_progress) {
        _assertClass(limits, SolveLimits);
        const ret = wasm.boardhunter_hunt_with_progress_seeded(this.__wbg_ptr, limits.__wbg_ptr, seed, on_progress);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HuntOutcome.__wrap(ret[0]);
    }
    /**
     * Target mine count for candidate boards.
     * @returns {number}
     */
    mine_count() {
        const ret = wasm.boardhunter_mine_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Creates a new [`BoardHunter`] for `config` matching `criteria`.
     * @param {BoardConfig} config
     * @param {HuntCriteria} criteria
     */
    constructor(config, criteria) {
        _assertClass(config, BoardConfig);
        _assertClass(criteria, HuntCriteria);
        const ret = wasm.boardhunter_new(config.__wbg_ptr, criteria.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        BoardHunterFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Creates a new [`BoardHunter`] targeting [`HuntCriteria::no_guess`] boards for `config`.
     * @param {BoardConfig} config
     * @returns {BoardHunter}
     */
    static no_guess(config) {
        _assertClass(config, BoardConfig);
        const ret = wasm.boardhunter_no_guess(config.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return BoardHunter.__wrap(ret[0]);
    }
    /**
     * Updates the qualification criteria checked for future hunts.
     * @param {HuntCriteria} criteria
     */
    set_criteria(criteria) {
        _assertClass(criteria, HuntCriteria);
        wasm.boardhunter_set_criteria(this.__wbg_ptr, criteria.__wbg_ptr);
    }
    /**
     * Updates `mine_count` for future hunts while preserving internal allocations.
     * @param {number} mine_count
     */
    set_mine_count(mine_count) {
        const ret = wasm.boardhunter_set_mine_count(this.__wbg_ptr, mine_count);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Width of candidate boards in cells.
     * @returns {number}
     */
    width() {
        const ret = wasm.boardhunter_width(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) BoardHunter.prototype[Symbol.dispose] = BoardHunter.prototype.free;

/**
 * Pipeline stage where diagnostic limits were exhausted, if any.
 * @enum {0 | 1 | 2 | 3}
 */
export const BudgetPhase = Object.freeze({
    /**
     * All stages completed within the configured limits.
     */
    None: 0, "0": "None",
    /**
     * Limits expired while checking whether a connected component is satisfiable.
     */
    ComponentCheck: 1, "1": "ComponentCheck",
    /**
     * A contradiction was proven, and limits expired while shrinking its conflict set with
     * QuickXplain (`status()` remains `Contradiction` and the conflict has `is_minimal() ==
     * false`).
     */
    MusShrinking: 2, "2": "MusShrinking",
    /**
     * All components were individually satisfiable, and limits expired while computing global
     * mine-count bounds or verifying reachability.
     */
    GlobalMineCount: 3, "3": "GlobalMineCount",
});

/**
 * A cell input pairing its [`Point`] coordinate with its [`CellValue`].
 */
export class Cell {
    static __wrap(ptr) {
        const obj = Object.create(Cell.prototype);
        obj.__wbg_ptr = ptr;
        CellFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    static __unwrap(jsValue) {
        if (!(jsValue instanceof Cell)) {
            return 0;
        }
        return jsValue.__destroy_into_raw();
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CellFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cell_free(ptr, 0);
    }
    /**
     * Creates a `Mine` cell at `point`.
     * @param {Point} point
     * @returns {Cell}
     */
    static mine(point) {
        _assertClass(point, Point);
        const ret = wasm.cell_mine(point.__wbg_ptr);
        return Cell.__wrap(ret);
    }
    /**
     * Creates a new [`Cell`] at `point` with `value`.
     * @param {Point} point
     * @param {CellValue} value
     */
    constructor(point, value) {
        _assertClass(point, Point);
        _assertClass(value, CellValue);
        const ret = wasm.cell_new(point.__wbg_ptr, value.__wbg_ptr);
        this.__wbg_ptr = ret;
        CellFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Creates an `Opened(count)` cell at `point`.
     * @param {Point} point
     * @param {number} count
     * @returns {Cell}
     */
    static opened(point, count) {
        _assertClass(point, Point);
        const ret = wasm.cell_opened(point.__wbg_ptr, count);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Cell.__wrap(ret[0]);
    }
    /**
     * Grid coordinates of the cell.
     * @returns {Point}
     */
    point() {
        const ret = wasm.cell_point(this.__wbg_ptr);
        return Point.__wrap(ret);
    }
    /**
     * Formats the cell as `<point>: <value>`.
     * @returns {string}
     */
    to_string() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.cell_to_string(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Creates an `Unknown` cell at `point`.
     * @param {Point} point
     * @returns {Cell}
     */
    static unknown(point) {
        _assertClass(point, Point);
        const ret = wasm.cell_unknown(point.__wbg_ptr);
        return Cell.__wrap(ret);
    }
    /**
     * State/value of the cell.
     * @returns {CellValue}
     */
    value() {
        const ret = wasm.cell_value(this.__wbg_ptr);
        return CellValue.__wrap(ret);
    }
    /**
     * Creates a `Wall` cell at `point`.
     * @param {Point} point
     * @returns {Cell}
     */
    static wall(point) {
        _assertClass(point, Point);
        const ret = wasm.cell_wall(point.__wbg_ptr);
        return Cell.__wrap(ret);
    }
}
if (Symbol.dispose) Cell.prototype[Symbol.dispose] = Cell.prototype.free;

/**
 * Discriminant for [`CellValue`].
 * @enum {0 | 1 | 2 | 3}
 */
export const CellKind = Object.freeze({
    /**
     * Unrevealed / unflagged cell.
     */
    Unknown: 0, "0": "Unknown",
    /**
     * Interior wall cell.
     */
    Wall: 1, "1": "Wall",
    /**
     * Mine cell.
     */
    Mine: 2, "2": "Mine",
    /**
     * Revealed safe cell with adjacent mine count (`0..=8`).
     */
    Opened: 3, "3": "Opened",
});

/**
 * Calculated mine probability state for a cell on a [`MineField`](crate::MineField).
 */
export class CellProbability {
    static __wrap(ptr) {
        const obj = Object.create(CellProbability.prototype);
        obj.__wbg_ptr = ptr;
        CellProbabilityFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CellProbabilityFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cellprobability_free(ptr, 0);
    }
    /**
     * Returns `true` when a numeric probability is available.
     * @returns {boolean}
     */
    is_calculated() {
        const ret = wasm.cellprobability_is_calculated(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` when the probability is exact (not density-estimated or interrupted).
     * @returns {boolean}
     */
    is_exact() {
        const ret = wasm.cellprobability_is_exact(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns the numeric probability in `0.0..=1.0`, or `undefined` if not calculated.
     * @returns {number | undefined}
     */
    value() {
        const ret = wasm.cellprobability_value(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
}
if (Symbol.dispose) CellProbability.prototype[Symbol.dispose] = CellProbability.prototype.free;

/**
 * State/value of a single cell on a [`Board`](crate::Board) or [`MineField`](crate::MineField).
 */
export class CellValue {
    static __wrap(ptr) {
        const obj = Object.create(CellValue.prototype);
        obj.__wbg_ptr = ptr;
        CellValueFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CellValueFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_cellvalue_free(ptr, 0);
    }
    /**
     * Returns `true` if the cell is [`CellKind::Mine`].
     * @returns {boolean}
     */
    is_mine() {
        const ret = wasm.cellvalue_is_mine(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if the cell is [`CellKind::Opened`].
     * @returns {boolean}
     */
    is_opened() {
        const ret = wasm.cellvalue_is_opened(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if the cell is [`CellKind::Unknown`].
     * @returns {boolean}
     */
    is_unknown() {
        const ret = wasm.cellvalue_is_unknown(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if the cell is [`CellKind::Wall`].
     * @returns {boolean}
     */
    is_wall() {
        const ret = wasm.cellvalue_is_wall(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns the discriminant [`CellKind`].
     * @returns {CellKind}
     */
    kind() {
        const ret = wasm.cellvalue_kind(this.__wbg_ptr);
        return ret;
    }
    /**
     * Creates `CellValue::Mine`.
     * @returns {CellValue}
     */
    static mine() {
        const ret = wasm.cellvalue_mine();
        return CellValue.__wrap(ret);
    }
    /**
     * Creates `CellValue::Opened(count)` (`0..=8`).
     * @param {number} count
     * @returns {CellValue}
     */
    static opened(count) {
        const ret = wasm.cellvalue_opened(count);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return CellValue.__wrap(ret[0]);
    }
    /**
     * Returns the adjacent mine count (`0..=8`) if [`CellKind::Opened`], otherwise `undefined`.
     * @returns {number | undefined}
     */
    opened_count() {
        const ret = wasm.cellvalue_opened_count(this.__wbg_ptr);
        return ret === 0xFFFFFF ? undefined : ret;
    }
    /**
     * Formats the cell value as a human-readable string.
     * @returns {string}
     */
    to_string() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.cellvalue_to_string(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Creates `CellValue::Unknown`.
     * @returns {CellValue}
     */
    static unknown() {
        const ret = wasm.cellvalue_unknown();
        return CellValue.__wrap(ret);
    }
    /**
     * Creates `CellValue::Wall`.
     * @returns {CellValue}
     */
    static wall() {
        const ret = wasm.cellvalue_wall();
        return CellValue.__wrap(ret);
    }
}
if (Symbol.dispose) CellValue.prototype[Symbol.dispose] = CellValue.prototype.free;

/**
 * Controls how `hint_with_options` uses chord recommendations.
 * @enum {0 | 1 | 2 | 3}
 */
export const ChordStrategy = Object.freeze({
    /**
     * Never recommend chords; always return a single unknown cell to open.
     */
    None: 0, "0": "None",
    /**
     * Strictly within the current easiest deduction tier, recommend a chord when
     * `clicks <= cells_opened` and `cells_opened > 1`.
     */
    Local: 1, "1": "Local",
    /**
     * Skilled-player ordering: ready chords -> Direct Basic flag+chord -> Direct Pair flag+chord
     * -> Direct Basic open -> Direct Pair open -> deeper tiers -> probabilistic fallback.
     */
    Skilled: 2, "2": "Skilled",
    /**
     * Search for qualifying chords across all logical tiers before falling back to single-cell
     * opens.
     */
    Aggressive: 3, "3": "Aggressive",
});

/**
 * Configuration for `MineField.diagnose_invalid_with_options()`.
 *
 * By default (`include_mines_as_suspect = false`), explicit `Mine` cells are treated as fixed
 * ground truth matching `MineField`'s contract. Set `with_include_mines_as_suspect(true)` in
 * editor/debugging tools where user-entered mines may themselves be incorrect.
 */
export class DiagnoseOptions {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        DiagnoseOptionsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_diagnoseoptions_free(ptr, 0);
    }
    /**
     * Returns whether explicit `Mine` cells are treated as suspect constraints.
     * @returns {boolean}
     */
    include_mines_as_suspect() {
        const ret = wasm.diagnoseoptions_include_mines_as_suspect(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Creates default diagnostic options (`include_mines_as_suspect = false`, unlimited budget).
     */
    constructor() {
        const ret = wasm.diagnoseoptions_new();
        this.__wbg_ptr = ret;
        DiagnoseOptionsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Controls whether explicit `Mine` cells may be removed as suspect constraints during MUS
     * extraction.
     * @param {boolean} include
     */
    with_include_mines_as_suspect(include) {
        wasm.diagnoseoptions_with_include_mines_as_suspect(this.__wbg_ptr, include);
    }
    /**
     * Applies work and duration limits bounding diagnostic search.
     * @param {SolveLimits} limits
     */
    with_limits(limits) {
        _assertClass(limits, SolveLimits);
        wasm.diagnoseoptions_with_limits(this.__wbg_ptr, limits.__wbg_ptr);
    }
    /**
     * Bounds diagnostic search duration in milliseconds.
     * @param {number} max_duration_ms
     */
    with_max_duration_ms(max_duration_ms) {
        const ret = wasm.diagnoseoptions_with_max_duration_ms(this.__wbg_ptr, max_duration_ms);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
}
if (Symbol.dispose) DiagnoseOptions.prototype[Symbol.dispose] = DiagnoseOptions.prototype.free;

/**
 * High-level classification returned by `InvalidDiagnosis.status()`.
 * @enum {0 | 1 | 2 | 3}
 */
export const DiagnosisStatus = Object.freeze({
    /**
     * No local, partition-level, or global mine-count contradiction exists.
     */
    Valid: 0, "0": "Valid",
    /**
     * One or more connected frontier components are unsatisfiable; inspect `conflicts()`.
     *
     * If limits expired during QuickXplain shrinking, `status()` remains `Contradiction`,
     * `budget_phase()` reports `BudgetPhase.MusShrinking`, and the affected conflict has
     * `is_minimal() == false`.
     */
    Contradiction: 1, "1": "Contradiction",
    /**
     * Every connected component is individually satisfiable, but no combination of valid
     * partition mine counts plus exterior unknowns can match `required_mines()`.
     */
    GlobalMineCount: 2, "2": "GlobalMineCount",
    /**
     * Work or duration limits expired before any contradiction was proven.
     */
    BudgetExhausted: 3, "3": "BudgetExhausted",
});

/**
 * Human-oriented difficulty tier for a Minesweeper deduction.
 * @enum {1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}
 */
export const DifficultyLevel = Object.freeze({
    /**
     * Single-clue deductions where all remaining unknown neighbors are forced mines or safe.
     */
    Basic: 1, "1": "Basic",
    /**
     * Pairwise deductions across two overlapping opened clues.
     */
    Pair: 2, "2": "Pair",
    /**
     * Trivial endgame `mine_count` deductions.
     */
    EndgameMineCount: 3, "3": "EndgameMineCount",
    /**
     * Three-clue additive subset deductions.
     */
    TripleLinear: 4, "4": "TripleLinear",
    /**
     * Three-clue coupled deductions (3-cycles, parity).
     */
    TripleCoupled: 5, "5": "TripleCoupled",
    /**
     * Partition-coupled global `mine_count` deductions.
     */
    MineCount: 6, "6": "MineCount",
    /**
     * Deductions proved by 1-step contradiction.
     */
    Contradiction: 7, "7": "Contradiction",
    /**
     * Deep multi-clue (4+ clues) deductions, or unsplit complex deductions under `Fast`.
     */
    Complex: 8, "8": "Complex",
});

/**
 * Width and height of a Minesweeper grid.
 */
export class Dimensions {
    static __wrap(ptr) {
        const obj = Object.create(Dimensions.prototype);
        obj.__wbg_ptr = ptr;
        DimensionsFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        DimensionsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_dimensions_free(ptr, 0);
    }
    /**
     * Returns the total number of cells (`width * height`).
     * @returns {number}
     */
    area() {
        const ret = wasm.dimensions_area(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Standard Beginner grid dimensions (`9×9`).
     * @returns {Dimensions}
     */
    static beginner() {
        const ret = wasm.dimensions_beginner();
        return Dimensions.__wrap(ret);
    }
    /**
     * Returns `true` if `point` lies within `0..width` and `0..height`.
     * @param {Point} point
     * @returns {boolean}
     */
    contains(point) {
        _assertClass(point, Point);
        const ret = wasm.dimensions_contains(this.__wbg_ptr, point.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Standard Expert grid dimensions (`30×16`).
     * @returns {Dimensions}
     */
    static expert() {
        const ret = wasm.dimensions_expert();
        return Dimensions.__wrap(ret);
    }
    /**
     * Standard Intermediate grid dimensions (`16×16`).
     * @returns {Dimensions}
     */
    static intermediate() {
        const ret = wasm.dimensions_intermediate();
        return Dimensions.__wrap(ret);
    }
    /**
     * Generic Large grid dimensions (`100×100`).
     * @returns {Dimensions}
     */
    static large() {
        const ret = wasm.dimensions_large();
        return Dimensions.__wrap(ret);
    }
    /**
     * Creates a new [`Dimensions`] with the given `width` and `height`.
     * @param {number} width
     * @param {number} height
     */
    constructor(width, height) {
        const ret = wasm.dimensions_new(width, height);
        this.__wbg_ptr = ret;
        DimensionsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Returns the grid perimeter (`(width + height) * 2`).
     * @returns {number}
     */
    perimeter() {
        const ret = wasm.dimensions_perimeter(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns all coordinates in row-major order.
     * @returns {Point[]}
     */
    points() {
        const ret = wasm.dimensions_points(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Formats the dimensions as `<width> x <height>`.
     * @returns {string}
     */
    to_string() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.dimensions_to_string(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Grid height in cells.
     * @returns {number}
     */
    get height() {
        const ret = wasm.__wbg_get_dimensions_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Grid width in cells.
     * @returns {number}
     */
    get width() {
        const ret = wasm.__wbg_get_dimensions_width(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Grid height in cells.
     * @param {number} arg0
     */
    set height(arg0) {
        wasm.__wbg_set_dimensions_height(this.__wbg_ptr, arg0);
    }
    /**
     * Grid width in cells.
     * @param {number} arg0
     */
    set width(arg0) {
        wasm.__wbg_set_dimensions_width(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) Dimensions.prototype[Symbol.dispose] = Dimensions.prototype.free;

/**
 * An un-inferred unknown cell on the active frontier paired with its [`CellProbability`].
 */
export class FrontierCell {
    static __wrap(ptr) {
        const obj = Object.create(FrontierCell.prototype);
        obj.__wbg_ptr = ptr;
        FrontierCellFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        FrontierCellFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_frontiercell_free(ptr, 0);
    }
    /**
     * Board coordinates of the frontier cell.
     * @returns {Point}
     */
    point() {
        const ret = wasm.frontiercell_point(this.__wbg_ptr);
        return Point.__wrap(ret);
    }
    /**
     * Calculated mine probability for this cell.
     * @returns {CellProbability}
     */
    probability() {
        const ret = wasm.frontiercell_probability(this.__wbg_ptr);
        return CellProbability.__wrap(ret);
    }
}
if (Symbol.dispose) FrontierCell.prototype[Symbol.dispose] = FrontierCell.prototype.free;

/**
 * Interactive Minesweeper game pairing a ground-truth [`Board`] with a live [`MineField`].
 */
export class Game {
    static __wrap(ptr) {
        const obj = Object.create(Game.prototype);
        obj.__wbg_ptr = ptr;
        GameFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        GameFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_game_free(ptr, 0);
    }
    /**
     * Advances this `Game` by opening the simplest logical move at each step (no chording) until
     * the next logical move has `level >= target_level`, the board is won, or a guess is required.
     * @param {DifficultyLevel} target_level
     * @returns {AdvanceResult}
     */
    advance_to_level(target_level) {
        const ret = wasm.game_advance_to_level(this.__wbg_ptr, target_level);
        return AdvanceResult.__wrap(ret);
    }
    /**
     * Like `advance_to_level`, governed by `options`.
     * @param {DifficultyLevel} target_level
     * @param {SolveOptions} options
     * @returns {AdvanceResult}
     */
    advance_to_level_with_options(target_level, options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.game_advance_to_level_with_options(this.__wbg_ptr, target_level, options.__wbg_ptr);
        return AdvanceResult.__wrap(ret);
    }
    /**
     * Like `advance_to_level`, bounding total search to `timeout_ms` milliseconds.
     * @param {DifficultyLevel} target_level
     * @param {number} timeout_ms
     * @returns {AdvanceResult}
     */
    advance_to_level_with_timeout(target_level, timeout_ms) {
        const ret = wasm.game_advance_to_level_with_timeout(this.__wbg_ptr, target_level, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return AdvanceResult.__wrap(ret[0]);
    }
    /**
     * Computes the standard 3BV (Bechtel's Board Benchmark Value) for the underlying
     * board.
     * @returns {number}
     */
    bbbv() {
        const ret = wasm.game_bbbv(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns the ground-truth [`CellValue`](crate::CellValue) (`Mine`, `Wall`, or
     * `Opened(0..=8)`) at `point` on the underlying [`Board`].
     *
     * Unlike `MineField.cell(point)` / `Game.cell(point)` which return the
     * player-visible and solver-inferred `BoardCell`, `board_cell(point)` always reads
     * the hidden ground-truth layout.
     * @param {Point} point
     * @returns {CellValue}
     */
    board_cell(point) {
        _assertClass(point, Point);
        const ret = wasm.game_board_cell(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return CellValue.__wrap(ret[0]);
    }
    /**
     * Formats the underlying ground-truth [`Board`] as an ASCII spec string.
     * @returns {string}
     */
    board_to_spec() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.game_board_to_spec(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Computes marginal mine probabilities across all unresolved frontier and exterior
     * cells.
     * @returns {boolean}
     */
    calculate_probabilities() {
        const ret = wasm.game_calculate_probabilities(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Like `calculate_probabilities()`, governed by `options` and returning
     * [`SolveOutcome`].
     * @param {SolveOptions} options
     * @returns {SolveOutcome}
     */
    calculate_probabilities_with_options(options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.game_calculate_probabilities_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return SolveOutcome.__wrap(ret);
    }
    /**
     * Like `calculate_probabilities()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    calculate_probabilities_with_timeout(timeout_ms) {
        const ret = wasm.game_calculate_probabilities_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns the visible + solver-inferred [`BoardCell`] at `point` on the [`MineField`].
     * @param {Point} point
     * @returns {BoardCell}
     */
    cell(point) {
        _assertClass(point, Point);
        const ret = wasm.game_cell(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return BoardCell.__wrap(ret[0]);
    }
    /**
     * Returns the calculated or trivial [`CellProbability`] for `point`.
     * @param {Point} point
     * @returns {CellProbability}
     */
    cell_probability(point) {
        _assertClass(point, Point);
        const ret = wasm.game_cell_probability(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return CellProbability.__wrap(ret[0]);
    }
    /**
     * Returns every [`BoardCell`] in row-major order.
     * @returns {BoardCell[]}
     */
    cells() {
        const ret = wasm.game_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Runs an on-demand diagnostic to isolate minimal unsatisfiable clue sets (MUS) or
     * global mine-count contradictions.
     *
     * Unlike the fast `invalid_cells()`, this uses partition isolation, a layered solver
     * oracle (unit propagation -> `Pair` -> exact partition backtracking), and QuickXplain
     * shrinking. See `DiagnoseOptions`, `DiagnosisStatus`, and `InvalidConflict` for mine
     * semantics, non-uniqueness, and multiple-conflict caveats.
     * @returns {InvalidDiagnosis}
     */
    diagnose_invalid() {
        const ret = wasm.game_diagnose_invalid(this.__wbg_ptr);
        return InvalidDiagnosis.__wrap(ret);
    }
    /**
     * Like `diagnose_invalid()`, configured by `options`.
     * @param {DiagnoseOptions} options
     * @returns {InvalidDiagnosis}
     */
    diagnose_invalid_with_options(options) {
        _assertClass(options, DiagnoseOptions);
        const ret = wasm.game_diagnose_invalid_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return InvalidDiagnosis.__wrap(ret);
    }
    /**
     * Like `diagnose_invalid()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {InvalidDiagnosis}
     */
    diagnose_invalid_with_timeout(timeout_ms) {
        const ret = wasm.game_diagnose_invalid_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return InvalidDiagnosis.__wrap(ret[0]);
    }
    /**
     * Returns the grid dimensions.
     * @returns {Dimensions}
     */
    dimensions() {
        const ret = wasm.game_dimensions(this.__wbg_ptr);
        return Dimensions.__wrap(ret);
    }
    /**
     * Returns all currently unflagged mines directly forced by `Basic` logic on visible
     * clues.
     * @returns {Point[]}
     */
    direct_basic_mines() {
        const ret = wasm.game_direct_basic_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Ensures `point` contains a mine on the backing `Board`, resampling a consistent replacement
     * `Board` if `point` is currently safe.
     * @param {Point} point
     * @param {Function} fill_random
     */
    ensure_mine(point, fill_random) {
        _assertClass(point, Point);
        const ret = wasm.game_ensure_mine(this.__wbg_ptr, point.__wbg_ptr, fill_random);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Like `ensure_mine`, governed by `options`.
     * @param {Point} point
     * @param {SolveOptions} options
     * @param {Function} fill_random
     */
    ensure_mine_with_options(point, options, fill_random) {
        _assertClass(point, Point);
        _assertClass(options, SolveOptions);
        const ret = wasm.game_ensure_mine_with_options(this.__wbg_ptr, point.__wbg_ptr, options.__wbg_ptr, fill_random);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Like `ensure_mine`, bounding resampling to `timeout_ms` milliseconds.
     * @param {Point} point
     * @param {number} timeout_ms
     * @param {Function} fill_random
     */
    ensure_mine_with_timeout(point, timeout_ms, fill_random) {
        _assertClass(point, Point);
        const ret = wasm.game_ensure_mine_with_timeout(this.__wbg_ptr, point.__wbg_ptr, timeout_ms, fill_random);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Ensures `point` is safe on the backing `Board`, resampling a consistent replacement `Board`
     * if `point` currently contains a mine.
     * @param {Point} point
     * @param {Function} fill_random
     */
    ensure_safe(point, fill_random) {
        _assertClass(point, Point);
        const ret = wasm.game_ensure_safe(this.__wbg_ptr, point.__wbg_ptr, fill_random);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Like `ensure_safe`, governed by `options`.
     * @param {Point} point
     * @param {SolveOptions} options
     * @param {Function} fill_random
     */
    ensure_safe_with_options(point, options, fill_random) {
        _assertClass(point, Point);
        _assertClass(options, SolveOptions);
        const ret = wasm.game_ensure_safe_with_options(this.__wbg_ptr, point.__wbg_ptr, options.__wbg_ptr, fill_random);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Like `ensure_safe`, bounding resampling to `timeout_ms` milliseconds.
     * @param {Point} point
     * @param {number} timeout_ms
     * @param {Function} fill_random
     */
    ensure_safe_with_timeout(point, timeout_ms, fill_random) {
        _assertClass(point, Point);
        const ret = wasm.game_ensure_safe_with_timeout(this.__wbg_ptr, point.__wbg_ptr, timeout_ms, fill_random);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Evaluates the remaining difficulty of this `Game` from its currently visible state by
     * opening the simplest logical move at each step (matching `Board.evaluate_difficulty()` and
     * `HuntedBoard.difficulty_score()`).
     *
     * Ignores prior solver-derived `CLEARED`/`INF_MINE` inferences and stale `Basic` stats, and
     * normalizes by total board area (`width * height`) so an empty board + `start` matches the
     * same board with `start` expanded. For an unopened game, defers to the first safe non-wall
     * cell in row-major order starting from `(0, 0)`.
     * @returns {BoardDifficulty | undefined}
     */
    evaluate_remaining_difficulty() {
        const ret = wasm.game_evaluate_remaining_difficulty(this.__wbg_ptr);
        return ret === 0 ? undefined : BoardDifficulty.__wrap(ret);
    }
    /**
     * Like `evaluate_remaining_difficulty()`, governed by `options`.
     * @param {SolveOptions} options
     * @returns {BoardDifficulty | undefined}
     */
    evaluate_remaining_difficulty_with_options(options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.game_evaluate_remaining_difficulty_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return ret === 0 ? undefined : BoardDifficulty.__wrap(ret);
    }
    /**
     * Like `evaluate_remaining_difficulty()`, bounding solving to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {BoardDifficulty | undefined}
     */
    evaluate_remaining_difficulty_with_timeout(timeout_ms) {
        const ret = wasm.game_evaluate_remaining_difficulty_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0 ? undefined : BoardDifficulty.__wrap(ret[0]);
    }
    /**
     * Expands all currently inferred safe cells (flood-filling zeros) and returns `true` if any
     * were opened.
     * @returns {boolean}
     */
    expand_inferred_safe() {
        const ret = wasm.game_expand_inferred_safe(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Reveals `(x, y)` and recursively flood-fills any revealed `0`-count region.
     * @param {number} x
     * @param {number} y
     */
    expand_point(x, y) {
        const ret = wasm.game_expand_point(this.__wbg_ptr, x, y);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Reveals `points` and recursively flood-fills any revealed `0`-count regions.
     * @param {Point[]} points
     */
    expand_points(points) {
        const ptr0 = passArrayJsValueToWasm0(points, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.game_expand_points(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Reveals the ground-truth values at `points` on the [`MineField`] without flood-filling.
     * @param {Point[]} points
     */
    expose_points(points) {
        const ptr0 = passArrayJsValueToWasm0(points, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.game_expose_points(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Returns all currently `Unknown` exterior cell coordinates.
     * @returns {Point[]}
     */
    exterior_cells() {
        const ret = wasm.game_exterior_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns the common [`CellProbability`] for un-inferred `Unknown` exterior cells.
     * @returns {CellProbability}
     */
    exterior_probability() {
        const ret = wasm.game_exterior_probability(this.__wbg_ptr);
        return CellProbability.__wrap(ret);
    }
    /**
     * Creates a [`Game`] wrapping an existing [`Board`].
     * @param {Board} board
     * @returns {Game}
     */
    static from_board(board) {
        _assertClass(board, Board);
        var ptr0 = board.__destroy_into_raw();
        const ret = wasm.game_from_board(ptr0);
        return Game.__wrap(ret);
    }
    /**
     * Creates a [`Game`] from an existing [`Board`] and immediately exposes `exposed` coordinates
     * on its [`MineField`].
     * @param {Board} board
     * @param {Point[]} exposed
     * @returns {Game}
     */
    static from_board_with_exposed(board, exposed) {
        let ptr0, ptr1, len1;
        try {
            _assertClass(board, Board);
            ptr0 = board.__destroy_into_raw();
            ptr1 = passArrayJsValueToWasm0(exposed, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__externref_drop_slice(ptr1, len1); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) wasm.__wbg_board_free(ptr0, 1);
            throw e;
        }
        const ret = wasm.game_from_board_with_exposed(ptr0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Creates a [`Game`] from an existing [`MineField`] by sampling a consistent backing [`Board`]
     * and preserving all currently opened/known cells.
     * @param {MineField} field
     * @param {Function} fill_random
     * @returns {Game}
     */
    static from_mine_field(field, fill_random) {
        _assertClass(field, MineField);
        const ret = wasm.game_from_mine_field(field.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Like `from_mine_field`, governed by `options`.
     * @param {MineField} field
     * @param {SolveOptions} options
     * @param {Function} fill_random
     * @returns {Game}
     */
    static from_mine_field_with_options(field, options, fill_random) {
        _assertClass(field, MineField);
        _assertClass(options, SolveOptions);
        const ret = wasm.game_from_mine_field_with_options(field.__wbg_ptr, options.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Like `from_mine_field`, bounding board sampling to `timeout_ms` milliseconds.
     * @param {MineField} field
     * @param {number} timeout_ms
     * @param {Function} fill_random
     * @returns {Game}
     */
    static from_mine_field_with_timeout(field, timeout_ms, fill_random) {
        _assertClass(field, MineField);
        const ret = wasm.game_from_mine_field_with_timeout(field.__wbg_ptr, timeout_ms, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Creates a [`Game`] of `dimensions` with mines placed at `mines`.
     * @param {Dimensions} dimensions
     * @param {Point[]} mines
     * @returns {Game}
     */
    static from_points(dimensions, mines) {
        _assertClass(dimensions, Dimensions);
        const ptr0 = passArrayJsValueToWasm0(mines, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.game_from_points(dimensions.__wbg_ptr, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Creates a [`Game`] of `dimensions` with mines at `mines` and interior walls at `walls`.
     * @param {Dimensions} dimensions
     * @param {Point[]} mines
     * @param {Point[]} walls
     * @returns {Game}
     */
    static from_points_with_walls(dimensions, mines, walls) {
        _assertClass(dimensions, Dimensions);
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayJsValueToWasm0(mines, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayJsValueToWasm0(walls, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__externref_drop_slice(ptr1, len1); wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { wasm.__externref_drop_slice(ptr0, len0); wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        const ret = wasm.game_from_points_with_walls(dimensions.__wbg_ptr, ptr0, len0, ptr1, len1);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Creates a [`Game`] from a single-part or two-part (`===`) ASCII spec string.
     * @param {string} spec
     * @returns {Game}
     */
    static from_spec(spec) {
        const ptr0 = passStringToWasm0(spec, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.game_from_spec(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Returns all currently `Unknown` frontier cells paired with their
     * [`CellProbability`] (sorted safest-first when probabilities have been calculated).
     * @returns {FrontierCell[]}
     */
    frontier_cells() {
        const ret = wasm.game_frontier_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns `true` if any unknown cell is deduced as either safe or a mine.
     * @returns {boolean}
     */
    has_inferred_cells() {
        const ret = wasm.game_has_inferred_cells(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if any unknown cell is currently deduced as a mine.
     * @returns {boolean}
     */
    has_inferred_mine_cells() {
        const ret = wasm.game_has_inferred_mine_cells(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if any unknown cell is currently deduced as safe.
     * @returns {boolean}
     */
    has_inferred_safe_cells() {
        const ret = wasm.game_has_inferred_safe_cells(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Height of the board in cells.
     * @returns {number}
     */
    height() {
        const ret = wasm.game_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Reverts `points` on the [`MineField`] back to `Unknown`.
     * @param {Point[]} points
     */
    hide_points(points) {
        const ptr0 = passArrayJsValueToWasm0(points, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.game_hide_points(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Returns the next recommended `Hint` (defaults to including deduced mines, no
     * chording, and probabilistic fallback when no logical deduction exists).
     * @returns {Hint | undefined}
     */
    hint() {
        const ret = wasm.game_hint(this.__wbg_ptr);
        return ret === 0 ? undefined : Hint.__wrap(ret);
    }
    /**
     * Like `hint`, governed by `options`.
     * @param {HintOptions} options
     * @returns {Hint | undefined}
     */
    hint_with_options(options) {
        _assertClass(options, HintOptions);
        const ret = wasm.game_hint_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return ret === 0 ? undefined : Hint.__wrap(ret);
    }
    /**
     * Like `hint`, bounding search and probabilistic fallback to `timeout_ms`
     * milliseconds.
     * @param {number} timeout_ms
     * @returns {Hint | undefined}
     */
    hint_with_timeout(timeout_ms) {
        const ret = wasm.game_hint_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0 ? undefined : Hint.__wrap(ret[0]);
    }
    /**
     * Returns cumulative per-[`DifficultyLevel`](crate::DifficultyLevel) inference
     * accounting for the [`MineField`].
     * @returns {InferenceStats}
     */
    inference_stats() {
        const ret = wasm.game_inference_stats(this.__wbg_ptr);
        return InferenceStats.__wrap(ret);
    }
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as mines.
     * @returns {Point[]}
     */
    inferred_mine_cells() {
        const ret = wasm.game_inferred_mine_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as safe.
     * @returns {Point[]}
     */
    inferred_safe_cells() {
        const ret = wasm.game_inferred_safe_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Consumes this [`Game`] and returns the ground-truth [`Board`] without cloning.
     * @returns {Board}
     */
    into_board() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.game_into_board(ptr);
        return Board.__wrap(ret);
    }
    /**
     * Consumes this [`Game`] and returns the [`MineField`] without cloning.
     * @returns {MineField}
     */
    into_mine_field() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.game_into_mine_field(ptr);
        return MineField.__wrap(ret);
    }
    /**
     * Returns deduplicated contradictory opened cell [`Point`] coordinates, including
     * multi-cell contradictions reachable via basic unit propagation.
     * @returns {Point[]}
     */
    invalid_cells() {
        const ret = wasm.game_invalid_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns `true` if `point` contains a mine on the underlying [`Board`].
     * @param {Point} point
     * @returns {boolean}
     */
    is_mine(point) {
        _assertClass(point, Point);
        const ret = wasm.game_is_mine(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` if `(x, y)` contains a mine on the underlying [`Board`].
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    is_mine_at(x, y) {
        const ret = wasm.game_is_mine_at(this.__wbg_ptr, x, y);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` if `point` is an interior wall on the underlying [`Board`].
     * @param {Point} point
     * @returns {boolean}
     */
    is_wall(point) {
        _assertClass(point, Point);
        const ret = wasm.game_is_wall(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` when all non-mine cells have been revealed without contradictions.
     * @returns {boolean}
     */
    is_won() {
        const ret = wasm.game_is_won(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Total number of mines on the underlying board.
     * @returns {number}
     */
    mine_count() {
        const ret = wasm.game_mine_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns a flat row-major `Uint8Array` (`1` = mine, `0` = not mine).
     * @returns {Uint8Array}
     */
    mine_map() {
        const ret = wasm.game_mine_map(this.__wbg_ptr);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Returns all mine [`Point`] coordinates in row-major order.
     * @returns {Point[]}
     */
    mines() {
        const ret = wasm.game_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Creates an empty [`Game`] of `dimensions` with zero mines.
     * @param {Dimensions} dimensions
     */
    constructor(dimensions) {
        _assertClass(dimensions, Dimensions);
        const ret = wasm.game_new(dimensions.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        GameFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Returns the number of currently opened cells.
     * @returns {number}
     */
    opened_count() {
        const ret = wasm.game_opened_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Generates a random [`Game`] guaranteeing `start` is mine-free.
     * @param {BoardConfig} config
     * @param {Point} start
     * @param {Function} fill_random
     * @returns {Game}
     */
    static random_safe_cell(config, start, fill_random) {
        _assertClass(config, BoardConfig);
        _assertClass(start, Point);
        const ret = wasm.game_random_safe_cell(config.__wbg_ptr, start.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Generates a random [`Game`] with unconstrained mine placement.
     * @param {BoardConfig} config
     * @param {Function} fill_random
     * @returns {Game}
     */
    static random_unconstrained(config, fill_random) {
        _assertClass(config, BoardConfig);
        const ret = wasm.game_random_unconstrained(config.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Generates a random [`Game`] with a mine-free 3×3 neighborhood around `start`.
     * @param {BoardConfig} config
     * @param {Point} start
     * @param {Function} fill_random
     * @returns {Game}
     */
    static random_zero_region(config, start, fill_random) {
        _assertClass(config, BoardConfig);
        _assertClass(start, Point);
        const ret = wasm.game_random_zero_region(config.__wbg_ptr, start.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Generates a random [`Game`] deterministically from `seed` with a mine-free 3×3 region.
     * @param {BoardConfig} config
     * @param {Point} start
     * @param {number} seed
     * @returns {Game}
     */
    static random_zero_region_seeded(config, start, seed) {
        _assertClass(config, BoardConfig);
        _assertClass(start, Point);
        const ret = wasm.game_random_zero_region_seeded(config.__wbg_ptr, start.__wbg_ptr, seed);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Game.__wrap(ret[0]);
    }
    /**
     * Applies a single [`Cell`] update without running solver deductions.
     * @param {Cell} cell
     */
    set_cell(cell) {
        _assertClass(cell, Cell);
        const ret = wasm.game_set_cell(this.__wbg_ptr, cell.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Applies a batch of [`Cell`] updates without running solver deductions.
     * @param {Cell[]} cells
     */
    set_cells(cells) {
        const ptr0 = passArrayJsValueToWasm0(cells, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.game_set_cells(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Runs exhaustive logical solver deductions without calculating marginal
     * probabilities.
     * @returns {boolean}
     */
    solve() {
        const ret = wasm.game_solve(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Progressively runs solver deductions until at least one safe cell is deduced.
     * @returns {boolean}
     */
    solve_until_safe() {
        const ret = wasm.game_solve_until_safe(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Like `solve_until_safe()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    solve_until_safe_with_timeout(timeout_ms) {
        const ret = wasm.game_solve_until_safe_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Runs logical deductions governed by `options`, returning a [`SolveOutcome`].
     * @param {SolveOptions} options
     * @returns {SolveOutcome}
     */
    solve_with_options(options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.game_solve_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return SolveOutcome.__wrap(ret);
    }
    /**
     * Like `solve()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    solve_with_timeout(timeout_ms) {
        const ret = wasm.game_solve_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Formats the combined board + visible field state as a two-part (`===`) ASCII spec string.
     * @returns {string}
     */
    to_spec() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.game_to_spec(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Returns the number of remaining unresolved `Unknown` cells (excluding inferred
     * cells).
     * @returns {number}
     */
    unknown_count() {
        const ret = wasm.game_unknown_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Verifies that advancing this `Game` to `target_level` stops at a clean handover state
     * where the next move requires exactly `target_level`, and that solving forward stays within
     * `{Basic, Pair, target_level}`. Does not mutate `self`.
     * @param {DifficultyLevel} target_level
     * @returns {boolean}
     */
    verify_practice_level(target_level) {
        const ret = wasm.game_verify_practice_level(this.__wbg_ptr, target_level);
        return ret !== 0;
    }
    /**
     * Like `verify_practice_level`, governed by `options`.
     * @param {DifficultyLevel} target_level
     * @param {SolveOptions} options
     * @returns {boolean}
     */
    verify_practice_level_with_options(target_level, options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.game_verify_practice_level_with_options(this.__wbg_ptr, target_level, options.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Like `verify_practice_level`, bounding search to `timeout_ms` milliseconds.
     * @param {DifficultyLevel} target_level
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    verify_practice_level_with_timeout(target_level, timeout_ms) {
        const ret = wasm.game_verify_practice_level_with_timeout(this.__wbg_ptr, target_level, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns a flat row-major `Int8Array` of visible cell states:
     * `-1 = Unknown`, `-2 = Mine`, `-3 = Wall`, `0..=8 = Opened(n)`.
     * @returns {Int8Array}
     */
    visible_cells() {
        const ret = wasm.game_visible_cells(this.__wbg_ptr);
        var v1 = getArrayI8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Returns the number of interior wall cells (`@`).
     * @returns {number}
     */
    wall_count() {
        const ret = wasm.game_wall_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns all interior wall [`Point`] coordinates in row-major order.
     * @returns {Point[]}
     */
    walls() {
        const ret = wasm.game_walls(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Width of the board in cells.
     * @returns {number}
     */
    width() {
        const ret = wasm.game_width(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) Game.prototype[Symbol.dispose] = Game.prototype.free;

/**
 * Recommended move returned by `MineField.hint()` and `Game.hint()`.
 */
export class Hint {
    static __wrap(ptr) {
        const obj = Object.create(Hint.prototype);
        obj.__wbg_ptr = ptr;
        HintFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HintFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_hint_free(ptr, 0);
    }
    /**
     * Returns `true` if this hint recommends flagging `mines()` (if any) and chording `point()`,
     * or `false` if it recommends flagging `mines()` (if any) and opening `point()`.
     * @returns {boolean}
     */
    is_chord() {
        const ret = wasm.hint_is_chord(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if this move is backed by a logical deduction, or `false` if it is a
     * probabilistic fallback guess.
     * @returns {boolean}
     */
    is_logical() {
        const ret = wasm.hint_is_logical(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Lowest `DifficultyLevel` required for this move, or `undefined` for probabilistic guesses.
     * @returns {DifficultyLevel | undefined}
     */
    level() {
        const ret = wasm.hint_level(this.__wbg_ptr);
        return ret === 0 ? undefined : ret;
    }
    /**
     * Mines to mark before executing the action (`Open` or `Chord`).
     * @returns {Point[]}
     */
    mines() {
        const ret = wasm.hint_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Coordinate of the unknown cell to open (`!is_chord()`), or the already-opened cell to
     * chord (`is_chord()`).
     * @returns {Point}
     */
    point() {
        const ret = wasm.hint_point(this.__wbg_ptr);
        return Point.__wrap(ret);
    }
    /**
     * Mine probability of `point()` for probabilistic guesses, or `undefined` for logical moves.
     * @returns {number | undefined}
     */
    probability() {
        const ret = wasm.hint_probability(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
}
if (Symbol.dispose) Hint.prototype[Symbol.dispose] = Hint.prototype.free;

/**
 * Configuration for `MineField.hint_with_options()` and `Game.hint_with_options()`.
 */
export class HintOptions {
    static __wrap(ptr) {
        const obj = Object.create(HintOptions.prototype);
        obj.__wbg_ptr = ptr;
        HintOptionsFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HintOptionsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_hintoptions_free(ptr, 0);
    }
    /**
     * Aggressive cross-level chord optimization (`include_mines = true`,
     * `ChordStrategy.Aggressive`).
     * @returns {HintOptions}
     */
    static aggressive() {
        const ret = wasm.hintoptions_aggressive();
        return HintOptions.__wrap(ret);
    }
    /**
     * Returns the configured `ChordStrategy`.
     * @returns {ChordStrategy}
     */
    get chord_strategy() {
        const ret = wasm.hintoptions_chord_strategy(this.__wbg_ptr);
        return ret;
    }
    /**
     * Easiest single-cell opening without mines or chords.
     * @returns {HintOptions}
     */
    static easiest() {
        const ret = wasm.hintoptions_easiest();
        return HintOptions.__wrap(ret);
    }
    /**
     * Fully flagged easiest opening (`include_mines = true`, `ChordStrategy.None`).
     * @returns {HintOptions}
     */
    static fully_flagged() {
        const ret = wasm.hintoptions_fully_flagged();
        return HintOptions.__wrap(ret);
    }
    /**
     * Returns whether deduced mines participating in `Open` deductions are included.
     * @returns {boolean}
     */
    get include_mines() {
        const ret = wasm.hintoptions_include_mines(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Level-strict chord mode (`include_mines = true`, `ChordStrategy.Local`).
     * @returns {HintOptions}
     */
    static local_chords() {
        const ret = wasm.hintoptions_local_chords();
        return HintOptions.__wrap(ret);
    }
    /**
     * Creates default hint options (`include_mines = true`, `ChordStrategy.None`).
     */
    constructor() {
        const ret = wasm.hintoptions_new();
        this.__wbg_ptr = ret;
        HintOptionsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Skilled-player click-saving mode (`include_mines = true`, `ChordStrategy.Skilled`).
     * @returns {HintOptions}
     */
    static skilled() {
        const ret = wasm.hintoptions_skilled();
        return HintOptions.__wrap(ret);
    }
    /**
     * Returns the underlying `SolveOptions`.
     * @returns {SolveOptions}
     */
    get solve_options() {
        const ret = wasm.hintoptions_solve_options(this.__wbg_ptr);
        return SolveOptions.__wrap(ret);
    }
    /**
     * Sets the `ChordStrategy` used by `hint_with_options`.
     * @param {ChordStrategy} chord_strategy
     */
    with_chord_strategy(chord_strategy) {
        wasm.hintoptions_with_chord_strategy(this.__wbg_ptr, chord_strategy);
    }
    /**
     * Controls whether deduced mines participating in an `Open` deduction are included.
     * @param {boolean} include_mines
     */
    with_mines(include_mines) {
        wasm.hintoptions_with_mines(this.__wbg_ptr, include_mines);
    }
    /**
     * Sets underlying `SolveOptions` (work budget, timeout, and fallback mine density).
     * @param {SolveOptions} solve_options
     */
    with_solve_options(solve_options) {
        _assertClass(solve_options, SolveOptions);
        wasm.hintoptions_with_solve_options(this.__wbg_ptr, solve_options.__wbg_ptr);
    }
}
if (Symbol.dispose) HintOptions.prototype[Symbol.dispose] = HintOptions.prototype.free;

/**
 * Criteria controlling which boards [`BoardHunter`] accepts.
 */
export class HuntCriteria {
    static __wrap(ptr) {
        const obj = Object.create(HuntCriteria.prototype);
        obj.__wbg_ptr = ptr;
        HuntCriteriaFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HuntCriteriaFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_huntcriteria_free(ptr, 0);
    }
    /**
     * A `no_guess` config rejecting any deductions beyond [`DifficultyLevel::Pair`].
     * @returns {HuntCriteria}
     */
    static easy() {
        const ret = wasm.huntcriteria_easy();
        return HuntCriteria.__wrap(ret);
    }
    /**
     * Returns a heuristic estimate of attempts and time required to satisfy these criteria.
     * @param {BoardConfig} config
     * @returns {HuntEstimate}
     */
    estimate_for(config) {
        _assertClass(config, BoardConfig);
        const ret = wasm.huntcriteria_estimate_for(this.__wbg_ptr, config.__wbg_ptr);
        return HuntEstimate.__wrap(ret);
    }
    /**
     * Like `estimate_for()`, using a caller-supplied `us_per_cell` speed calibration (e.g. from
     * `BoardHunter.calibrate()`).
     * @param {BoardConfig} config
     * @param {number} us_per_cell
     * @returns {HuntEstimate}
     */
    estimate_for_with_us_per_cell(config, us_per_cell) {
        _assertClass(config, BoardConfig);
        const ret = wasm.huntcriteria_estimate_for_with_us_per_cell(this.__wbg_ptr, config.__wbg_ptr, us_per_cell);
        return HuntEstimate.__wrap(ret);
    }
    /**
     * Returns the fixed starting coordinate if a fixed `ZeroRegion` or `SafeCell` start is set.
     * @returns {Point | undefined}
     */
    fixed_start_point() {
        const ret = wasm.huntcriteria_fixed_start_point(this.__wbg_ptr);
        return ret === 0 ? undefined : Point.__wrap(ret);
    }
    /**
     * Returns the configured maximum 3BV bound (`u32::MAX` when unbounded).
     * @returns {number}
     */
    max_bbbv() {
        const ret = wasm.huntcriteria_max_bbbv(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns the configured maximum difficulty score, if any.
     * @returns {number | undefined}
     */
    max_difficulty_score() {
        const ret = wasm.huntcriteria_max_difficulty_score(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns the configured maximum guess count (`u32::MAX` when unbounded).
     * @returns {number}
     */
    max_guesses() {
        const ret = wasm.huntcriteria_max_guesses(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns the configured maximum inference count at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    max_inferences(level) {
        const ret = wasm.huntcriteria_max_inferences(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Returns the configured maximum wave count at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    max_waves(level) {
        const ret = wasm.huntcriteria_max_waves(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Returns the configured minimum 3BV bound.
     * @returns {number}
     */
    min_bbbv() {
        const ret = wasm.huntcriteria_min_bbbv(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns the configured minimum difficulty score, if any.
     * @returns {number | undefined}
     */
    min_difficulty_score() {
        const ret = wasm.huntcriteria_min_difficulty_score(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns the configured minimum guess count.
     * @returns {number}
     */
    min_guesses() {
        const ret = wasm.huntcriteria_min_guesses(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns the configured minimum inference count at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    min_inferences(level) {
        const ret = wasm.huntcriteria_min_inferences(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Returns the configured minimum wave count at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    min_waves(level) {
        const ret = wasm.huntcriteria_min_waves(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Creates unbounded criteria allowing any number of guesses (`0..=u32::MAX`).
     */
    constructor() {
        const ret = wasm.huntcriteria_new();
        this.__wbg_ptr = ret;
        HuntCriteriaFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Requires boards completely solvable without guessing (`max_guesses == 0`).
     * @returns {HuntCriteria}
     */
    static no_guess() {
        const ret = wasm.huntcriteria_no_guess();
        return HuntCriteria.__wrap(ret);
    }
    /**
     * A `no_guess` config rejecting any deductions beyond [`DifficultyLevel::Basic`].
     * @returns {HuntCriteria}
     */
    static trivial() {
        const ret = wasm.huntcriteria_trivial();
        return HuntCriteria.__wrap(ret);
    }
    /**
     * Sets inclusive `[min, max]` 3BV bounds (`undefined` = unbounded).
     * @param {number | null} [min]
     * @param {number | null} [max]
     */
    with_bbbv(min, max) {
        wasm.huntcriteria_with_bbbv(this.__wbg_ptr, isLikeNone(min) ? Number.MAX_SAFE_INTEGER : (min) >>> 0, isLikeNone(max) ? Number.MAX_SAFE_INTEGER : (max) >>> 0);
    }
    /**
     * Sets inclusive `[min, max]` difficulty score bounds (`undefined` = unbounded).
     *
     * Typical Expert (`30x16/99`) no-guess scores: median `3.28`, p90 `5.67`, p99 `8.48`.
     * Rule-of-thumb bands: Easy `0–2`, Medium `2–6`, Hard `6–10`, Very Hard `10–16`, Insane `16+`.
     * @param {number | null} [min]
     * @param {number | null} [max]
     */
    with_difficulty_score(min, max) {
        wasm.huntcriteria_with_difficulty_score(this.__wbg_ptr, !isLikeNone(min), isLikeNone(min) ? 0 : min, !isLikeNone(max), isLikeNone(max) ? 0 : max);
    }
    /**
     * Uses a fixed starting `point` guaranteed to be mine-free.
     * @param {Point} point
     */
    with_fixed_safe_cell(point) {
        _assertClass(point, Point);
        wasm.huntcriteria_with_fixed_safe_cell(this.__wbg_ptr, point.__wbg_ptr);
    }
    /**
     * Uses a fixed starting `point` with a mine-free 3×3 neighborhood.
     * @param {Point} point
     */
    with_fixed_zero_region(point) {
        _assertClass(point, Point);
        wasm.huntcriteria_with_fixed_zero_region(this.__wbg_ptr, point.__wbg_ptr);
    }
    /**
     * Sets inclusive `[min, max]` guess-count bounds (`undefined` = unbounded).
     * @param {number | null} [min]
     * @param {number | null} [max]
     */
    with_guesses(min, max) {
        wasm.huntcriteria_with_guesses(this.__wbg_ptr, isLikeNone(min) ? Number.MAX_SAFE_INTEGER : (min) >>> 0, isLikeNone(max) ? Number.MAX_SAFE_INTEGER : (max) >>> 0);
    }
    /**
     * Sets inclusive `[min, max]` cell inference count bounds at `level` (`undefined` =
     * unbounded).
     * @param {DifficultyLevel} level
     * @param {number | null} [min]
     * @param {number | null} [max]
     */
    with_inferences(level, min, max) {
        wasm.huntcriteria_with_inferences(this.__wbg_ptr, level, isLikeNone(min) ? Number.MAX_SAFE_INTEGER : (min) >>> 0, isLikeNone(max) ? Number.MAX_SAFE_INTEGER : (max) >>> 0);
    }
    /**
     * Picks a random starting cell per candidate guaranteed to be mine-free.
     */
    with_random_safe_cell() {
        wasm.huntcriteria_with_random_safe_cell(this.__wbg_ptr);
    }
    /**
     * Picks a random starting cell per candidate with a mine-free 3×3 region (default).
     */
    with_random_zero_region() {
        wasm.huntcriteria_with_random_zero_region(this.__wbg_ptr);
    }
    /**
     * Leaves starting mine placement unconstrained (`start()` on [`HuntedBoard`] will be
     * `undefined`).
     */
    with_unconstrained_start() {
        wasm.huntcriteria_with_unconstrained_start(this.__wbg_ptr);
    }
    /**
     * Sets inclusive `[min, max]` escalation wave count bounds at `level` (`undefined` =
     * unbounded).
     * @param {DifficultyLevel} level
     * @param {number | null} [min]
     * @param {number | null} [max]
     */
    with_waves(level, min, max) {
        wasm.huntcriteria_with_waves(this.__wbg_ptr, level, isLikeNone(min) ? Number.MAX_SAFE_INTEGER : (min) >>> 0, isLikeNone(max) ? Number.MAX_SAFE_INTEGER : (max) >>> 0);
    }
}
if (Symbol.dispose) HuntCriteria.prototype[Symbol.dispose] = HuntCriteria.prototype.free;

/**
 * Rough heuristic estimate of candidate attempts and duration for a hunt.
 */
export class HuntEstimate {
    static __wrap(ptr) {
        const obj = Object.create(HuntEstimate.prototype);
        obj.__wbg_ptr = ptr;
        HuntEstimateFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HuntEstimateFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_huntestimate_free(ptr, 0);
    }
    /**
     * Estimated mean number of candidate boards required.
     * @returns {number}
     */
    expected_attempts() {
        const ret = wasm.huntestimate_expected_attempts(this.__wbg_ptr);
        return ret;
    }
    /**
     * Rough wall-clock duration estimate in milliseconds, or `undefined` if unsatisfiable.
     * @returns {number | undefined}
     */
    expected_duration_ms() {
        const ret = wasm.huntestimate_expected_duration_ms(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Estimated probability in `[0.0, 1.0]` that a random board satisfies the criteria.
     * @returns {number}
     */
    pass_probability() {
        const ret = wasm.huntestimate_pass_probability(this.__wbg_ptr);
        return ret;
    }
    /**
     * Formats the estimate as a human-readable summary.
     * @returns {string}
     */
    to_string() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.huntestimate_to_string(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
}
if (Symbol.dispose) HuntEstimate.prototype[Symbol.dispose] = HuntEstimate.prototype.free;

/**
 * Result of a bounded or progress-monitored [`BoardHunter`] search.
 */
export class HuntOutcome {
    static __wrap(ptr) {
        const obj = Object.create(HuntOutcome.prototype);
        obj.__wbg_ptr = ptr;
        HuntOutcomeFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HuntOutcomeFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_huntoutcome_free(ptr, 0);
    }
    /**
     * Total candidate boards evaluated during this hunt call.
     * @returns {number}
     */
    attempts() {
        const ret = wasm.huntoutcome_attempts(this.__wbg_ptr);
        return ret;
    }
    /**
     * Returns a clone of the best [`HuntedBoard`] found so far: the qualifying [`Self::board`] if
     * found, or the closest guess-compliant candidate seen before early termination.
     * @returns {HuntedBoard | undefined}
     */
    best_so_far() {
        const ret = wasm.huntoutcome_best_so_far(this.__wbg_ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Returns a clone of the qualifying [`HuntedBoard`], if one was found.
     * @returns {HuntedBoard | undefined}
     */
    board() {
        const ret = wasm.huntoutcome_board(this.__wbg_ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Monotonic [`HuntedBoard::criteria_distance`] of [`Self::best_so_far`], or `undefined`.
     * @returns {number | undefined}
     */
    criteria_distance() {
        const ret = wasm.huntoutcome_criteria_distance(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns `true` if either [`Self::board`] or a near-miss [`Self::best_so_far`] is present.
     * @returns {boolean}
     */
    has_best_so_far() {
        const ret = wasm.huntoutcome_has_best_so_far(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if a qualifying [`HuntedBoard`] was found.
     * @returns {boolean}
     */
    has_board() {
        const ret = wasm.huntoutcome_has_board(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Consumes this [`HuntOutcome`] and returns [`Self::best_so_far`] without cloning.
     *
     * **JS warning:** `into_*` consumes `self` unconditionally even when returning `undefined`.
     * Prefer [`Self::take_best_so_far`] if you still need to inspect or `free()` this outcome.
     * @returns {HuntedBoard | undefined}
     */
    into_best_so_far() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.huntoutcome_into_best_so_far(ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Consumes this [`HuntOutcome`] and returns the qualifying [`HuntedBoard`] without cloning.
     *
     * **JS warning:** `into_*` consumes `self` unconditionally even when returning `undefined`,
     * freeing the wrapper pointer. Prefer [`Self::take_board`] unless `self` will not be used
     * afterwards.
     * @returns {HuntedBoard | undefined}
     */
    into_board() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.huntoutcome_into_board(ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Returns remaining wall-clock duration in milliseconds if `max_duration_ms` was configured.
     * @returns {number | undefined}
     */
    remaining_duration_ms() {
        const ret = wasm.huntoutcome_remaining_duration_ms(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns [`SolveLimits`] carrying the remaining work and duration budgets.
     * @returns {SolveLimits}
     */
    remaining_limits() {
        const ret = wasm.huntoutcome_remaining_limits(this.__wbg_ptr);
        return SolveLimits.__wrap(ret);
    }
    /**
     * Returns remaining work units if `max_work` was configured, or `undefined`.
     * @returns {number | undefined}
     */
    remaining_work() {
        const ret = wasm.huntoutcome_remaining_work(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Moves [`Self::best_so_far`] out of this [`HuntOutcome`] without invalidating remaining
     * metadata fields (`attempts()`, `was_interrupted()`, `remaining_limits()`, `free()`).
     * @returns {HuntedBoard | undefined}
     */
    take_best_so_far() {
        const ret = wasm.huntoutcome_take_best_so_far(this.__wbg_ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Moves the qualifying [`HuntedBoard`] out of this [`HuntOutcome`] without invalidating `self`
     * (safe to call before [`Self::take_best_so_far`], [`Self::attempts`], or `free()`).
     * @returns {HuntedBoard | undefined}
     */
    take_board() {
        const ret = wasm.huntoutcome_take_board(this.__wbg_ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Returns `true` if the hunt stopped due to `max_work`, `max_duration_ms`, or cancellation.
     * @returns {boolean}
     */
    was_interrupted() {
        const ret = wasm.huntoutcome_was_interrupted(this.__wbg_ptr);
        return ret !== 0;
    }
}
if (Symbol.dispose) HuntOutcome.prototype[Symbol.dispose] = HuntOutcome.prototype.free;

/**
 * Progress snapshot passed to `on_progress` callbacks during a hunt.
 */
export class HuntProgress {
    static __wrap(ptr) {
        const obj = Object.create(HuntProgress.prototype);
        obj.__wbg_ptr = ptr;
        HuntProgressFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HuntProgressFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_huntprogress_free(ptr, 0);
    }
    /**
     * Candidate boards evaluated so far.
     * @returns {number}
     */
    get attempts() {
        const ret = wasm.__wbg_get_huntprogress_attempts(this.__wbg_ptr);
        return ret;
    }
    /**
     * Best difficulty score among qualifying boards found so far (`hunt_hardest*`), or
     * `undefined`.
     * @returns {number | undefined}
     */
    get best_score() {
        const ret = wasm.__wbg_get_huntprogress_best_score(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Difficulty score of the best candidate seen so far (either qualifying or closest
     * guess-compliant near-miss), or `undefined`.
     * @returns {number | undefined}
     */
    get best_so_far_score() {
        const ret = wasm.__wbg_get_huntprogress_best_so_far_score(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Monotonic criteria closeness of [`Self::best_so_far`] (`0.0` when qualifying, smaller
     * `> 0.0` values are closer near-misses), or `undefined`.
     * @returns {number | undefined}
     */
    get criteria_distance() {
        const ret = wasm.__wbg_get_huntprogress_criteria_distance(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns `true` when [`Self::best_so_far`] improved since the previous `on_progress` call.
     * @returns {boolean}
     */
    get has_new_best() {
        const ret = wasm.__wbg_get_huntprogress_has_new_best(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Deterministic solver work units consumed so far.
     * @returns {number}
     */
    get work_used() {
        const ret = wasm.__wbg_get_huntprogress_work_used(this.__wbg_ptr);
        return ret;
    }
    /**
     * Returns a clone of the best [`HuntedBoard`] seen so far, or `undefined`.
     * @returns {HuntedBoard | undefined}
     */
    best_so_far() {
        const ret = wasm.huntprogress_best_so_far(this.__wbg_ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
    /**
     * Returns `true` if a qualifying or near-miss `best_so_far` board has been recorded so far.
     * @returns {boolean}
     */
    has_best_so_far() {
        const ret = wasm.huntprogress_has_best_so_far(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Moves the best [`HuntedBoard`] seen so far out of this progress snapshot without cloning,
     * leaving `undefined` on subsequent calls.
     * @returns {HuntedBoard | undefined}
     */
    take_best_so_far() {
        const ret = wasm.huntprogress_take_best_so_far(this.__wbg_ptr);
        return ret === 0 ? undefined : HuntedBoard.__wrap(ret);
    }
}
if (Symbol.dispose) HuntProgress.prototype[Symbol.dispose] = HuntProgress.prototype.free;

/**
 * Qualifying board returned by [`BoardHunter`].
 */
export class HuntedBoard {
    static __wrap(ptr) {
        const obj = Object.create(HuntedBoard.prototype);
        obj.__wbg_ptr = ptr;
        HuntedBoardFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HuntedBoardFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_huntedboard_free(ptr, 0);
    }
    /**
     * Number of candidate boards evaluated to find this board.
     * @returns {number}
     */
    attempts() {
        const ret = wasm.huntedboard_attempts(this.__wbg_ptr);
        return ret;
    }
    /**
     * Computes the standard 3BV (Bechtel's Board Benchmark Value) for the underlying
     * board.
     * @returns {number}
     */
    bbbv() {
        const ret = wasm.huntedboard_bbbv(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns a clone of the underlying ground-truth [`Board`].
     * @returns {Board}
     */
    board() {
        const ret = wasm.huntedboard_board(this.__wbg_ptr);
        return Board.__wrap(ret);
    }
    /**
     * Returns the ground-truth [`CellValue`](crate::CellValue) (`Mine`, `Wall`, or
     * `Opened(0..=8)`) at `point` on the underlying [`Board`].
     *
     * Unlike `MineField.cell(point)` / `Game.cell(point)` which return the
     * player-visible and solver-inferred `BoardCell`, `board_cell(point)` always reads
     * the hidden ground-truth layout.
     * @param {Point} point
     * @returns {CellValue}
     */
    board_cell(point) {
        _assertClass(point, Point);
        const ret = wasm.huntedboard_board_cell(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return CellValue.__wrap(ret[0]);
    }
    /**
     * Monotonic distance from satisfying all configured [`HuntCriteria`] bounds (`0.0` when
     * qualifying, `> 0.0` for near-misses where smaller values are closer).
     * @returns {number}
     */
    criteria_distance() {
        const ret = wasm.huntedboard_criteria_distance(this.__wbg_ptr);
        return ret;
    }
    /**
     * Composite difficulty score of the board.
     * @returns {number}
     */
    difficulty_score() {
        const ret = wasm.huntedboard_difficulty_score(this.__wbg_ptr);
        return ret;
    }
    /**
     * Dimensions of the generated board.
     * @returns {Dimensions}
     */
    dimensions() {
        const ret = wasm.huntedboard_dimensions(this.__wbg_ptr);
        return Dimensions.__wrap(ret);
    }
    /**
     * Number of guesses required when solving from `start()`.
     * @returns {number}
     */
    guesses() {
        const ret = wasm.huntedboard_guesses(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Height of the board in cells.
     * @returns {number}
     */
    height() {
        const ret = wasm.huntedboard_height(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Per-[`DifficultyLevel`] inference statistics recorded while solving from `start()`.
     * @returns {InferenceStats}
     */
    inference_stats() {
        const ret = wasm.huntedboard_inference_stats(this.__wbg_ptr);
        return InferenceStats.__wrap(ret);
    }
    /**
     * Consumes `self` and returns the underlying ground-truth [`Board`] without cloning.
     * @returns {Board}
     */
    into_board() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.huntedboard_into_board(ptr);
        return Board.__wrap(ret);
    }
    /**
     * Consumes this [`HuntedBoard`] into a playable [`Game`] without cloning.
     * @returns {Game}
     */
    into_game() {
        const ptr = this.__destroy_into_raw();
        const ret = wasm.huntedboard_into_game(ptr);
        return Game.__wrap(ret);
    }
    /**
     * Returns `true` if `point` contains a mine on the underlying [`Board`].
     * @param {Point} point
     * @returns {boolean}
     */
    is_mine(point) {
        _assertClass(point, Point);
        const ret = wasm.huntedboard_is_mine(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` if `(x, y)` contains a mine on the underlying [`Board`].
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    is_mine_at(x, y) {
        const ret = wasm.huntedboard_is_mine_at(this.__wbg_ptr, x, y);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns `true` if `point` is an interior wall on the underlying [`Board`].
     * @param {Point} point
     * @returns {boolean}
     */
    is_wall(point) {
        _assertClass(point, Point);
        const ret = wasm.huntedboard_is_wall(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Number of mines placed on the generated board.
     * @returns {number}
     */
    mine_count() {
        const ret = wasm.huntedboard_mine_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns a flat row-major `Uint8Array` (`1` = mine, `0` = not mine).
     * @returns {Uint8Array}
     */
    mine_map() {
        const ret = wasm.huntedboard_mine_map(this.__wbg_ptr);
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Returns all mine [`Point`] coordinates in row-major order.
     * @returns {Point[]}
     */
    mines() {
        const ret = wasm.huntedboard_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Starting cell coordinate to open first, or `undefined` if unconstrained.
     * @returns {Point | undefined}
     */
    start() {
        const ret = wasm.huntedboard_start(this.__wbg_ptr);
        return ret === 0 ? undefined : Point.__wrap(ret);
    }
    /**
     * Creates a playable [`Game`] from a clone of this board.
     * @returns {Game}
     */
    to_game() {
        const ret = wasm.huntedboard_to_game(this.__wbg_ptr);
        return Game.__wrap(ret);
    }
    /**
     * Formats the underlying ground-truth board as an ASCII spec string.
     * @returns {string}
     */
    to_spec() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.huntedboard_to_spec(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Returns all interior wall [`Point`] coordinates in row-major order.
     * @returns {Point[]}
     */
    walls() {
        const ret = wasm.huntedboard_walls(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Width of the board in cells.
     * @returns {number}
     */
    width() {
        const ret = wasm.huntedboard_width(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) HuntedBoard.prototype[Symbol.dispose] = HuntedBoard.prototype.free;

/**
 * Per-[`DifficultyLevel`] accounting of deductions made over a [`MineField`](crate::MineField)'s
 * lifetime.
 */
export class InferenceStats {
    static __wrap(ptr) {
        const obj = Object.create(InferenceStats.prototype);
        obj.__wbg_ptr = ptr;
        InferenceStatsFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InferenceStatsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_inferencestats_free(ptr, 0);
    }
    /**
     * Total inferences (safe + mine) made at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    count(level) {
        const ret = wasm.inferencestats_count(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Composite human-effort difficulty score normalized by `20 * sqrt(playable_cells)`.
     *
     * Rule-of-thumb bands under `LevelGranularity.Detailed`: Easy `0–2`, Medium `2–6`,
     * Hard `6–10`, Very Hard `10–16`, Insane `16+` (typical Expert median is `3.28`, p90 `5.67`).
     * @param {number} playable_cells
     * @returns {number}
     */
    difficulty_score(playable_cells) {
        const ret = wasm.inferencestats_difficulty_score(this.__wbg_ptr, playable_cells);
        return ret;
    }
    /**
     * Number of mine inferences made at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    mine_count(level) {
        const ret = wasm.inferencestats_mine_count(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Highest [`DifficultyLevel`] that produced at least one inference, or `undefined`.
     * @returns {DifficultyLevel | undefined}
     */
    peak_level() {
        const ret = wasm.inferencestats_peak_level(this.__wbg_ptr);
        return ret === 0 ? undefined : ret;
    }
    /**
     * Number of safe cell inferences made at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    safe_count(level) {
        const ret = wasm.inferencestats_safe_count(this.__wbg_ptr, level);
        return ret >>> 0;
    }
    /**
     * Total inferences across all difficulty levels.
     * @returns {number}
     */
    total() {
        const ret = wasm.inferencestats_total(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Total mine inferences across all difficulty levels.
     * @returns {number}
     */
    total_mines() {
        const ret = wasm.inferencestats_total_mines(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Total safe cell inferences across all difficulty levels.
     * @returns {number}
     */
    total_safe() {
        const ret = wasm.inferencestats_total_safe(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Total solver escalation waves across all difficulty levels.
     * @returns {number}
     */
    total_waves() {
        const ret = wasm.inferencestats_total_waves(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Number of solver escalation waves that produced at least one deduction at `level`.
     * @param {DifficultyLevel} level
     * @returns {number}
     */
    wave_count(level) {
        const ret = wasm.inferencestats_wave_count(this.__wbg_ptr, level);
        return ret >>> 0;
    }
}
if (Symbol.dispose) InferenceStats.prototype[Symbol.dispose] = InferenceStats.prototype.free;

/**
 * Discriminant for [`InferredValue`].
 * @enum {0 | 1 | 2}
 */
export const InferredKind = Object.freeze({
    /**
     * Nothing has been deduced.
     */
    None: 0, "0": "None",
    /**
     * The cell is certainly not a mine.
     */
    Safe: 1, "1": "Safe",
    /**
     * The cell is certainly a mine.
     */
    Mine: 2, "2": "Mine",
});

/**
 * What the solver has deduced about an `Unknown` cell, paired with its [`DifficultyLevel`].
 */
export class InferredValue {
    static __wrap(ptr) {
        const obj = Object.create(InferredValue.prototype);
        obj.__wbg_ptr = ptr;
        InferredValueFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InferredValueFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_inferredvalue_free(ptr, 0);
    }
    /**
     * Returns `true` if the cell is deduced to be a mine at any [`DifficultyLevel`].
     * @returns {boolean}
     */
    is_mine() {
        const ret = wasm.inferredvalue_is_mine(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if nothing has been deduced.
     * @returns {boolean}
     */
    is_none() {
        const ret = wasm.inferredvalue_is_none(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if the cell is deduced safe at any [`DifficultyLevel`].
     * @returns {boolean}
     */
    is_safe() {
        const ret = wasm.inferredvalue_is_safe(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns the deduction kind (`None`, `Safe`, or `Mine`).
     * @returns {InferredKind}
     */
    kind() {
        const ret = wasm.inferredvalue_kind(this.__wbg_ptr);
        return ret;
    }
    /**
     * Returns the [`DifficultyLevel`] that produced this inference, or `undefined` if `None`.
     * @returns {DifficultyLevel | undefined}
     */
    level() {
        const ret = wasm.inferredvalue_level(this.__wbg_ptr);
        return ret === 0 ? undefined : ret;
    }
}
if (Symbol.dispose) InferredValue.prototype[Symbol.dispose] = InferredValue.prototype.free;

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
    static __wrap(ptr) {
        const obj = Object.create(InvalidConflict.prototype);
        obj.__wbg_ptr = ptr;
        InvalidConflictFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InvalidConflictFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_invalidconflict_free(ptr, 0);
    }
    /**
     * Conflicting clue coordinates (plus suspect `Mine` cells when
     * `include_mines_as_suspect` is `true`). When `is_minimal()` is `true`, modifying or clearing
     * any single cell in `clues()` resolves this contradiction.
     * @returns {Point[]}
     */
    clues() {
        const ret = wasm.invalidconflict_clues(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns `true` if clearing all cells in `clues()` still leaves a *disjoint* conflict in
     * the same connected component.
     * @returns {boolean}
     */
    has_additional_conflicts() {
        const ret = wasm.invalidconflict_has_additional_conflicts(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` when `clues()` was proven strictly minimal within budget.
     * @returns {boolean}
     */
    is_minimal() {
        const ret = wasm.invalidconflict_is_minimal(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Subset of `clues()` that are explicit `Mine` cells (non-empty only when
     * `include_mines_as_suspect` is `true`).
     * @returns {Point[]}
     */
    suspect_mines() {
        const ret = wasm.invalidconflict_suspect_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Cell coordinates where basic unit propagation directly collided, when available.
     * @returns {Point[]}
     */
    witness_cells() {
        const ret = wasm.invalidconflict_witness_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
}
if (Symbol.dispose) InvalidConflict.prototype[Symbol.dispose] = InvalidConflict.prototype.free;

/**
 * Diagnostic report returned by `MineField.diagnose_invalid*()`.
 */
export class InvalidDiagnosis {
    static __wrap(ptr) {
        const obj = Object.create(InvalidDiagnosis.prototype);
        obj.__wbg_ptr = ptr;
        InvalidDiagnosisFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InvalidDiagnosisFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_invaliddiagnosis_free(ptr, 0);
    }
    /**
     * Pipeline stage where work or duration limits expired, or `BudgetPhase.None`.
     * @returns {BudgetPhase}
     */
    budget_phase() {
        const ret = wasm.invaliddiagnosis_budget_phase(this.__wbg_ptr);
        return ret;
    }
    /**
     * Isolated conflicts (one per unsatisfiable connected component).
     * @returns {InvalidConflict[]}
     */
    conflicts() {
        const ret = wasm.invaliddiagnosis_conflicts(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns `true` when no contradiction was found.
     * @returns {boolean}
     */
    is_valid() {
        const ret = wasm.invaliddiagnosis_is_valid(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Maximum achievable total mines when available (populated for both
     * `DiagnosisStatus.Valid` and `DiagnosisStatus.GlobalMineCount`).
     * @returns {number | undefined}
     */
    max_possible_mines() {
        const ret = wasm.invaliddiagnosis_max_possible_mines(this.__wbg_ptr);
        return ret === Number.MAX_SAFE_INTEGER ? undefined : ret;
    }
    /**
     * Minimum achievable total mines when available (populated for both
     * `DiagnosisStatus.Valid` and `DiagnosisStatus.GlobalMineCount`).
     * @returns {number | undefined}
     */
    min_possible_mines() {
        const ret = wasm.invaliddiagnosis_min_possible_mines(this.__wbg_ptr);
        return ret === Number.MAX_SAFE_INTEGER ? undefined : ret;
    }
    /**
     * Configured total mine count when `status() == DiagnosisStatus.GlobalMineCount`.
     * @returns {number | undefined}
     */
    required_mines() {
        const ret = wasm.invaliddiagnosis_required_mines(this.__wbg_ptr);
        return ret === Number.MAX_SAFE_INTEGER ? undefined : ret;
    }
    /**
     * Overall diagnostic status.
     * @returns {DiagnosisStatus}
     */
    status() {
        const ret = wasm.invaliddiagnosis_status(this.__wbg_ptr);
        return ret;
    }
    /**
     * Returns `true` if any stage hit its configured work or duration limit.
     * @returns {boolean}
     */
    timed_out() {
        const ret = wasm.invaliddiagnosis_timed_out(this.__wbg_ptr);
        return ret !== 0;
    }
}
if (Symbol.dispose) InvalidDiagnosis.prototype[Symbol.dispose] = InvalidDiagnosis.prototype.free;

/**
 * Controls how finely complex deductions are attributed into [`DifficultyLevel`] tiers.
 * @enum {0 | 1}
 */
export const LevelGranularity = Object.freeze({
    /**
     * Zero-cost difficulty attribution grouping higher deductions under `Complex`.
     */
    Fast: 0, "0": "Fast",
    /**
     * Post-hoc classifies `TripleLinear`, `TripleCoupled`, and `Contradiction` out of `Complex`.
     */
    Detailed: 1, "1": "Detailed",
});

/**
 * Standalone Minesweeper probability and logic solver for a visible board state.
 */
export class MineField {
    static __wrap(ptr) {
        const obj = Object.create(MineField.prototype);
        obj.__wbg_ptr = ptr;
        MineFieldFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MineFieldFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_minefield_free(ptr, 0);
    }
    /**
     * Computes marginal mine probabilities across all unresolved frontier and exterior
     * cells.
     * @returns {boolean}
     */
    calculate_probabilities() {
        const ret = wasm.minefield_calculate_probabilities(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Like `calculate_probabilities()`, governed by `options` and returning
     * [`SolveOutcome`].
     * @param {SolveOptions} options
     * @returns {SolveOutcome}
     */
    calculate_probabilities_with_options(options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.minefield_calculate_probabilities_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return SolveOutcome.__wrap(ret);
    }
    /**
     * Like `calculate_probabilities()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    calculate_probabilities_with_timeout(timeout_ms) {
        const ret = wasm.minefield_calculate_probabilities_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Returns the visible + solver-inferred [`BoardCell`] at `point` on the [`MineField`].
     * @param {Point} point
     * @returns {BoardCell}
     */
    cell(point) {
        _assertClass(point, Point);
        const ret = wasm.minefield_cell(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return BoardCell.__wrap(ret[0]);
    }
    /**
     * Returns the calculated or trivial [`CellProbability`] for `point`.
     * @param {Point} point
     * @returns {CellProbability}
     */
    cell_probability(point) {
        _assertClass(point, Point);
        const ret = wasm.minefield_cell_probability(this.__wbg_ptr, point.__wbg_ptr);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return CellProbability.__wrap(ret[0]);
    }
    /**
     * Returns every [`BoardCell`] in row-major order.
     * @returns {BoardCell[]}
     */
    cells() {
        const ret = wasm.minefield_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Runs an on-demand diagnostic to isolate minimal unsatisfiable clue sets (MUS) or
     * global mine-count contradictions.
     *
     * Unlike the fast `invalid_cells()`, this uses partition isolation, a layered solver
     * oracle (unit propagation -> `Pair` -> exact partition backtracking), and QuickXplain
     * shrinking. See `DiagnoseOptions`, `DiagnosisStatus`, and `InvalidConflict` for mine
     * semantics, non-uniqueness, and multiple-conflict caveats.
     * @returns {InvalidDiagnosis}
     */
    diagnose_invalid() {
        const ret = wasm.minefield_diagnose_invalid(this.__wbg_ptr);
        return InvalidDiagnosis.__wrap(ret);
    }
    /**
     * Like `diagnose_invalid()`, configured by `options`.
     * @param {DiagnoseOptions} options
     * @returns {InvalidDiagnosis}
     */
    diagnose_invalid_with_options(options) {
        _assertClass(options, DiagnoseOptions);
        const ret = wasm.minefield_diagnose_invalid_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return InvalidDiagnosis.__wrap(ret);
    }
    /**
     * Like `diagnose_invalid()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {InvalidDiagnosis}
     */
    diagnose_invalid_with_timeout(timeout_ms) {
        const ret = wasm.minefield_diagnose_invalid_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return InvalidDiagnosis.__wrap(ret[0]);
    }
    /**
     * Returns the grid dimensions.
     * @returns {Dimensions}
     */
    dimensions() {
        const ret = wasm.minefield_dimensions(this.__wbg_ptr);
        return Dimensions.__wrap(ret);
    }
    /**
     * Returns all currently unflagged mines directly forced by `Basic` logic on visible
     * clues.
     * @returns {Point[]}
     */
    direct_basic_mines() {
        const ret = wasm.minefield_direct_basic_mines(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns all currently `Unknown` exterior cell coordinates.
     * @returns {Point[]}
     */
    exterior_cells() {
        const ret = wasm.minefield_exterior_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns the common [`CellProbability`] for un-inferred `Unknown` exterior cells.
     * @returns {CellProbability}
     */
    exterior_probability() {
        const ret = wasm.minefield_exterior_probability(this.__wbg_ptr);
        return CellProbability.__wrap(ret);
    }
    /**
     * Creates a [`MineField`] of `dimensions` with optional `mine_count` and initial `cells`
     * mapping coordinates to [`CellValue`](crate::CellValue)s.
     * @param {Dimensions} dimensions
     * @param {number | null | undefined} mine_count
     * @param {Cell[]} cells
     * @returns {MineField}
     */
    static from_cells(dimensions, mine_count, cells) {
        _assertClass(dimensions, Dimensions);
        const val2 = +(isLikeNone(mine_count) ? Number.MAX_SAFE_INTEGER : (mine_count) >>> 0);
        const ptr0 = passArrayJsValueToWasm0(cells, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.minefield_from_cells(dimensions.__wbg_ptr, val2, ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return MineField.__wrap(ret[0]);
    }
    /**
     * Creates a [`MineField`] from an ASCII spec string.
     *
     * Accepts optional `mines: N` header, digits `0..=8`, `.`/`+`/`?` (unknown),
     * `*`/`!` (mine), and `#` (wall).
     * @param {string} spec
     * @returns {MineField}
     */
    static from_spec(spec) {
        const ptr0 = passStringToWasm0(spec, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.minefield_from_spec(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return MineField.__wrap(ret[0]);
    }
    /**
     * Returns all currently `Unknown` frontier cells paired with their
     * [`CellProbability`] (sorted safest-first when probabilities have been calculated).
     * @returns {FrontierCell[]}
     */
    frontier_cells() {
        const ret = wasm.minefield_frontier_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns `true` if any unknown cell is deduced as either safe or a mine.
     * @returns {boolean}
     */
    has_inferred_cells() {
        const ret = wasm.minefield_has_inferred_cells(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if any unknown cell is currently deduced as a mine.
     * @returns {boolean}
     */
    has_inferred_mine_cells() {
        const ret = wasm.minefield_has_inferred_mine_cells(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if any unknown cell is currently deduced as safe.
     * @returns {boolean}
     */
    has_inferred_safe_cells() {
        const ret = wasm.minefield_has_inferred_safe_cells(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns the next recommended `Hint` (defaults to including deduced mines, no
     * chording, and probabilistic fallback when no logical deduction exists).
     * @returns {Hint | undefined}
     */
    hint() {
        const ret = wasm.minefield_hint(this.__wbg_ptr);
        return ret === 0 ? undefined : Hint.__wrap(ret);
    }
    /**
     * Like `hint`, governed by `options`.
     * @param {HintOptions} options
     * @returns {Hint | undefined}
     */
    hint_with_options(options) {
        _assertClass(options, HintOptions);
        const ret = wasm.minefield_hint_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return ret === 0 ? undefined : Hint.__wrap(ret);
    }
    /**
     * Like `hint`, bounding search and probabilistic fallback to `timeout_ms`
     * milliseconds.
     * @param {number} timeout_ms
     * @returns {Hint | undefined}
     */
    hint_with_timeout(timeout_ms) {
        const ret = wasm.minefield_hint_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0 ? undefined : Hint.__wrap(ret[0]);
    }
    /**
     * Returns cumulative per-[`DifficultyLevel`](crate::DifficultyLevel) inference
     * accounting for the [`MineField`].
     * @returns {InferenceStats}
     */
    inference_stats() {
        const ret = wasm.minefield_inference_stats(this.__wbg_ptr);
        return InferenceStats.__wrap(ret);
    }
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as mines.
     * @returns {Point[]}
     */
    inferred_mine_cells() {
        const ret = wasm.minefield_inferred_mine_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns all unknown [`Point`] coordinates currently deduced as safe.
     * @returns {Point[]}
     */
    inferred_safe_cells() {
        const ret = wasm.minefield_inferred_safe_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns deduplicated contradictory opened cell [`Point`] coordinates, including
     * multi-cell contradictions reachable via basic unit propagation.
     * @returns {Point[]}
     */
    invalid_cells() {
        const ret = wasm.minefield_invalid_cells(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns `true` when all non-mine cells have been revealed without contradictions.
     * @returns {boolean}
     */
    is_won() {
        const ret = wasm.minefield_is_won(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns the total mine count, if configured.
     * @returns {number | undefined}
     */
    mine_count() {
        const ret = wasm.minefield_mine_count(this.__wbg_ptr);
        return ret === Number.MAX_SAFE_INTEGER ? undefined : ret;
    }
    /**
     * Creates an empty [`MineField`] of `dimensions` with optional `mine_count`.
     * @param {Dimensions} dimensions
     * @param {number | null} [mine_count]
     */
    constructor(dimensions, mine_count) {
        _assertClass(dimensions, Dimensions);
        const ret = wasm.minefield_new(dimensions.__wbg_ptr, isLikeNone(mine_count) ? Number.MAX_SAFE_INTEGER : (mine_count) >>> 0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        MineFieldFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Returns the number of currently opened cells.
     * @returns {number}
     */
    opened_count() {
        const ret = wasm.minefield_opened_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Resets the field to all `Unknown` cells, optionally updating `mine_count`.
     * @param {number | null} [mine_count]
     */
    reset(mine_count) {
        const ret = wasm.minefield_reset(this.__wbg_ptr, isLikeNone(mine_count) ? Number.MAX_SAFE_INTEGER : (mine_count) >>> 0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Samples a random valid [`Board`] consistent with this [`MineField`]'s visible clues, walls,
     * and optional `mine_count`, using `fill_random: (byteCount: number) => Uint8Array`.
     * @param {Function} fill_random
     * @returns {Board}
     */
    sample_board(fill_random) {
        const ret = wasm.minefield_sample_board(this.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Like `sample_board`, governed by `options`.
     * @param {SolveOptions} options
     * @param {Function} fill_random
     * @returns {Board}
     */
    sample_board_with_options(options, fill_random) {
        _assertClass(options, SolveOptions);
        const ret = wasm.minefield_sample_board_with_options(this.__wbg_ptr, options.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Like `sample_board`, bounding solving and sampling to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @param {Function} fill_random
     * @returns {Board}
     */
    sample_board_with_timeout(timeout_ms, fill_random) {
        const ret = wasm.minefield_sample_board_with_timeout(this.__wbg_ptr, timeout_ms, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Samples a random valid `Board` consistent with this `MineField` that is completely
     * solvable without guessing from the committed visible state, using
     * `fill_random: (byteCount: number) => Uint8Array`.
     *
     * Lightweight one-shot wrapper around `BoardHunter.from_mine_field()` with
     * `HuntCriteria.no_guess()`. Returns an error immediately if the current visible state is
     * contradictory or already stalled on a guess.
     * @param {Function} fill_random
     * @returns {Board}
     */
    sample_no_guess_board(fill_random) {
        const ret = wasm.minefield_sample_no_guess_board(this.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Like `sample_no_guess_board`, governed by `options`.
     * @param {SolveOptions} options
     * @param {Function} fill_random
     * @returns {Board}
     */
    sample_no_guess_board_with_options(options, fill_random) {
        _assertClass(options, SolveOptions);
        const ret = wasm.minefield_sample_no_guess_board_with_options(this.__wbg_ptr, options.__wbg_ptr, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Like `sample_no_guess_board`, bounding solving and sampling to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @param {Function} fill_random
     * @returns {Board}
     */
    sample_no_guess_board_with_timeout(timeout_ms, fill_random) {
        const ret = wasm.minefield_sample_no_guess_board_with_timeout(this.__wbg_ptr, timeout_ms, fill_random);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return Board.__wrap(ret[0]);
    }
    /**
     * Applies a single [`Cell`] update without running solver deductions.
     * @param {Cell} cell
     */
    set_cell(cell) {
        _assertClass(cell, Cell);
        const ret = wasm.minefield_set_cell(this.__wbg_ptr, cell.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Applies a batch of [`Cell`] updates without running solver deductions.
     * @param {Cell[]} cells
     */
    set_cells(cells) {
        const ptr0 = passArrayJsValueToWasm0(cells, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.minefield_set_cells(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Runs exhaustive logical solver deductions without calculating marginal
     * probabilities.
     * @returns {boolean}
     */
    solve() {
        const ret = wasm.minefield_solve(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Progressively runs solver deductions until at least one safe cell is deduced.
     * @returns {boolean}
     */
    solve_until_safe() {
        const ret = wasm.minefield_solve_until_safe(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Like `solve_until_safe()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    solve_until_safe_with_timeout(timeout_ms) {
        const ret = wasm.minefield_solve_until_safe_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Runs logical deductions governed by `options`, returning a [`SolveOutcome`].
     * @param {SolveOptions} options
     * @returns {SolveOutcome}
     */
    solve_with_options(options) {
        _assertClass(options, SolveOptions);
        const ret = wasm.minefield_solve_with_options(this.__wbg_ptr, options.__wbg_ptr);
        return SolveOutcome.__wrap(ret);
    }
    /**
     * Like `solve()`, bounded to `timeout_ms` milliseconds.
     * @param {number} timeout_ms
     * @returns {boolean}
     */
    solve_with_timeout(timeout_ms) {
        const ret = wasm.minefield_solve_with_timeout(this.__wbg_ptr, timeout_ms);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] !== 0;
    }
    /**
     * Formats the field state as an ASCII spec string.
     * @returns {string}
     */
    to_spec() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.minefield_to_spec(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Returns the number of remaining unresolved `Unknown` cells (excluding inferred
     * cells).
     * @returns {number}
     */
    unknown_count() {
        const ret = wasm.minefield_unknown_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns a flat row-major `Int8Array` of visible cell states:
     * `-1 = Unknown`, `-2 = Mine`, `-3 = Wall`, `0..=8 = Opened(n)`.
     * @returns {Int8Array}
     */
    visible_cells() {
        const ret = wasm.minefield_visible_cells(this.__wbg_ptr);
        var v1 = getArrayI8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Returns the number of interior wall cells (`@`).
     * @returns {number}
     */
    wall_count() {
        const ret = wasm.minefield_wall_count(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) MineField.prototype[Symbol.dispose] = MineField.prototype.free;

/**
 * 2D integer grid coordinate `(x, y)` with `(0, 0)` at the top-left corner.
 */
export class Point {
    static __wrap(ptr) {
        const obj = Object.create(Point.prototype);
        obj.__wbg_ptr = ptr;
        PointFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    static __unwrap(jsValue) {
        if (!(jsValue instanceof Point)) {
            return 0;
        }
        return jsValue.__destroy_into_raw();
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PointFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_point_free(ptr, 0);
    }
    /**
     * Zero-based column index from the left edge.
     * @returns {number}
     */
    get x() {
        const ret = wasm.__wbg_get_point_x(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Zero-based row index from the top edge.
     * @returns {number}
     */
    get y() {
        const ret = wasm.__wbg_get_point_y(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Creates a new [`Point`] at `(x, y)`.
     * @param {number} x
     * @param {number} y
     */
    constructor(x, y) {
        const ret = wasm.point_new(x, y);
        this.__wbg_ptr = ret;
        PointFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Formats the point as `(x, y)`.
     * @returns {string}
     */
    to_string() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.point_to_string(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Zero-based column index from the left edge.
     * @param {number} arg0
     */
    set x(arg0) {
        wasm.__wbg_set_point_x(this.__wbg_ptr, arg0);
    }
    /**
     * Zero-based row index from the top edge.
     * @param {number} arg0
     */
    set y(arg0) {
        wasm.__wbg_set_point_y(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) Point.prototype[Symbol.dispose] = Point.prototype.free;

/**
 * Maximum algorithmic pass depth for [`MineField::solve_with_options`](crate::MineField::solve_with_options).
 * @enum {1 | 2 | 3}
 */
export const SolveDepth = Object.freeze({
    /**
     * Single-clue neighbor reductions (`Basic`) only.
     */
    Basic: 1, "1": "Basic",
    /**
     * Single-clue (`Basic`) and overlapping two-clue (`Pair`) reductions.
     */
    Pair: 2, "2": "Pair",
    /**
     * Exhaustive frontier partition solving and global `mine_count` deductions (default).
     */
    Complete: 3, "3": "Complete",
});

/**
 * Deterministic work and wall-clock duration limits for bounded
 * [`BoardHunter`](crate::BoardHunter) or [`MineField`](crate::MineField) operations.
 */
export class SolveLimits {
    static __wrap(ptr) {
        const obj = Object.create(SolveLimits.prototype);
        obj.__wbg_ptr = ptr;
        SolveLimitsFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SolveLimitsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_solvelimits_free(ptr, 0);
    }
    /**
     * Returns the configured wall-clock duration cap in milliseconds, if any.
     * @returns {number | undefined}
     */
    max_duration_ms() {
        const ret = wasm.solvelimits_max_duration_ms(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns the configured work-unit cap, if any.
     * @returns {number | undefined}
     */
    max_work() {
        const ret = wasm.solvelimits_max_work(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Creates an unbounded [`SolveLimits`] with no work or duration limit.
     */
    constructor() {
        const ret = wasm.solvelimits_new();
        this.__wbg_ptr = ret;
        SolveLimitsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Caps wall-clock duration in milliseconds for the operation.
     * @param {number} max_duration_ms
     */
    with_max_duration_ms(max_duration_ms) {
        const ret = wasm.solvelimits_with_max_duration_ms(this.__wbg_ptr, max_duration_ms);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Caps deterministic work units consumed by the operation.
     * @param {number} max_work
     */
    with_max_work(max_work) {
        const ret = wasm.solvelimits_with_max_work(this.__wbg_ptr, max_work);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
}
if (Symbol.dispose) SolveLimits.prototype[Symbol.dispose] = SolveLimits.prototype.free;

/**
 * Execution options governing solver depth, early exit, difficulty attribution, and budgets.
 */
export class SolveOptions {
    static __wrap(ptr) {
        const obj = Object.create(SolveOptions.prototype);
        obj.__wbg_ptr = ptr;
        SolveOptionsFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SolveOptionsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_solveoptions_free(ptr, 0);
    }
    /**
     * Returns the fallback mine density prior.
     * @returns {number}
     */
    fallback_density() {
        const ret = wasm.solveoptions_fallback_density(this.__wbg_ptr);
        return ret;
    }
    /**
     * Returns the configured difficulty-attribution granularity.
     * @returns {LevelGranularity}
     */
    level_granularity() {
        const ret = wasm.solveoptions_level_granularity(this.__wbg_ptr);
        return ret;
    }
    /**
     * Extracts the work and duration limits into a [`SolveLimits`].
     * @returns {SolveLimits}
     */
    limits() {
        const ret = wasm.solveoptions_limits(this.__wbg_ptr);
        return SolveLimits.__wrap(ret);
    }
    /**
     * Returns the configured wall-clock duration cap in milliseconds, if any.
     * @returns {number | undefined}
     */
    max_duration_ms() {
        const ret = wasm.solveoptions_max_duration_ms(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns the configured work-unit cap, if any.
     * @returns {number | undefined}
     */
    max_work() {
        const ret = wasm.solveoptions_max_work(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Creates default options (`Complete`, no budget limits, `return_early = false`, `Fast`).
     */
    constructor() {
        const ret = wasm.solveoptions_new();
        this.__wbg_ptr = ret;
        SolveOptionsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Returns whether early exit on the first safe cell is enabled.
     * @returns {boolean}
     */
    return_early() {
        const ret = wasm.solveoptions_return_early(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns the configured maximum [`SolveDepth`].
     * @returns {SolveDepth}
     */
    solve_depth() {
        const ret = wasm.solveoptions_solve_depth(this.__wbg_ptr);
        return ret;
    }
    /**
     * Sets the prior mine density (clamped to `0.0..=1.0`, default `0.20`).
     * @param {number} density
     */
    with_fallback_density(density) {
        wasm.solveoptions_with_fallback_density(this.__wbg_ptr, density);
    }
    /**
     * Sets the [`DifficultyLevel`](crate::DifficultyLevel) attribution granularity.
     * @param {LevelGranularity} granularity
     */
    with_level_granularity(granularity) {
        wasm.solveoptions_with_level_granularity(this.__wbg_ptr, granularity);
    }
    /**
     * Limits solver execution to approximately `duration_ms` milliseconds of wall-clock time.
     * @param {number} duration_ms
     */
    with_max_duration_ms(duration_ms) {
        const ret = wasm.solveoptions_with_max_duration_ms(this.__wbg_ptr, duration_ms);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Limits solver execution to at most `work` deterministic work units.
     * @param {number} work
     */
    with_max_work(work) {
        const ret = wasm.solveoptions_with_max_work(this.__wbg_ptr, work);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * When `true`, skips higher passes once a safe cell is available after `Basic`.
     * @param {boolean} return_early
     */
    with_return_early(return_early) {
        wasm.solveoptions_with_return_early(this.__wbg_ptr, return_early);
    }
    /**
     * Limits [`MineField::solve_with_options`](crate::MineField::solve_with_options) to at most
     * `depth`.
     * @param {SolveDepth} depth
     */
    with_solve_depth(depth) {
        wasm.solveoptions_with_solve_depth(this.__wbg_ptr, depth);
    }
}
if (Symbol.dispose) SolveOptions.prototype[Symbol.dispose] = SolveOptions.prototype.free;

/**
 * Completion summary and remaining budget returned by
 * [`MineField::solve_with_options`](crate::MineField::solve_with_options) and
 * [`MineField::calculate_probabilities_with_options`](crate::MineField::calculate_probabilities_with_options).
 */
export class SolveOutcome {
    static __wrap(ptr) {
        const obj = Object.create(SolveOutcome.prototype);
        obj.__wbg_ptr = ptr;
        SolveOutcomeFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SolveOutcomeFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_solveoutcome_free(ptr, 0);
    }
    /**
     * Returns `true` if at least one safe cell is currently known.
     * @returns {boolean}
     */
    has_safe_cell() {
        const ret = wasm.solveoutcome_has_safe_cell(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if at least one active frontier region exceeded size limits and was skipped.
     * @returns {boolean}
     */
    has_skipped_too_large() {
        const ret = wasm.solveoutcome_has_skipped_too_large(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns `true` if all requested work completed without interruption or oversized skips.
     * @returns {boolean}
     */
    is_complete() {
        const ret = wasm.solveoutcome_is_complete(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns remaining wall-clock duration in milliseconds if `max_duration_ms` was set.
     * @returns {number | undefined}
     */
    remaining_duration_ms() {
        const ret = wasm.solveoutcome_remaining_duration_ms(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns [`SolveOptions`] carrying the remaining budgets for reuse on a subsequent call.
     * @returns {SolveOptions}
     */
    remaining_options() {
        const ret = wasm.solveoutcome_remaining_options(this.__wbg_ptr);
        return SolveOptions.__wrap(ret);
    }
    /**
     * Returns remaining work units if `max_work` was set, or `undefined`.
     * @returns {number | undefined}
     */
    remaining_work() {
        const ret = wasm.solveoutcome_remaining_work(this.__wbg_ptr);
        return ret[0] === 0 ? undefined : ret[1];
    }
    /**
     * Returns `true` if solving stopped early because `max_work` or `max_duration_ms` expired.
     * @returns {boolean}
     */
    was_interrupted() {
        const ret = wasm.solveoutcome_was_interrupted(this.__wbg_ptr);
        return ret !== 0;
    }
}
if (Symbol.dispose) SolveOutcome.prototype[Symbol.dispose] = SolveOutcome.prototype.free;
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_208446807d0d1e30: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg___wbindgen_boolean_get_4f1baf9a00be3c74: function(arg0) {
            const v = arg0;
            const ret = typeof(v) === 'boolean' ? v : undefined;
            return isLikeNone(ret) ? 0xFFFFFF : ret ? 1 : 0;
        },
        __wbg___wbindgen_is_undefined_be5b34249ff1fc15: function(arg0) {
            const ret = arg0 === undefined;
            return ret;
        },
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_boardcell_new: function(arg0) {
            const ret = BoardCell.__wrap(arg0);
            return ret;
        },
        __wbg_call_a410eb4b59ed5965: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.call(arg1, arg2);
            return ret;
        }, arguments); },
        __wbg_cell_unwrap: function(arg0) {
            const ret = Cell.__unwrap(arg0);
            return ret;
        },
        __wbg_frontiercell_new: function(arg0) {
            const ret = FrontierCell.__wrap(arg0);
            return ret;
        },
        __wbg_huntprogress_new: function(arg0) {
            const ret = HuntProgress.__wrap(arg0);
            return ret;
        },
        __wbg_instanceof_Uint8Array_d7aeb0dcb3108fea: function(arg0) {
            let result;
            try {
                result = arg0 instanceof Uint8Array;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_invalidconflict_new: function(arg0) {
            const ret = InvalidConflict.__wrap(arg0);
            return ret;
        },
        __wbg_length_186163212ffe79c3: function(arg0) {
            const ret = arg0.length;
            return ret;
        },
        __wbg_now_e7c6795a7f81e10f: function(arg0) {
            const ret = arg0.now();
            return ret;
        },
        __wbg_performance_7e4e4494fdc9d07a: function(arg0) {
            const ret = arg0.performance;
            return ret;
        },
        __wbg_point_new: function(arg0) {
            const ret = Point.__wrap(arg0);
            return ret;
        },
        __wbg_point_unwrap: function(arg0) {
            const ret = Point.__unwrap(arg0);
            return ret;
        },
        __wbg_prototypesetcall_13162965d1fe7aa3: function(arg0, arg1, arg2) {
            Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), arg2);
        },
        __wbg_slice_755033ec72548d4a: function(arg0, arg1, arg2) {
            const ret = arg0.slice(arg1 >>> 0, arg2 >>> 0);
            return ret;
        },
        __wbg_static_accessor_GLOBAL_THIS_003ee833af9699fc: function() {
            const ret = typeof globalThis === 'undefined' ? undefined : globalThis;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_GLOBAL_e4293fb22cbe77da: function() {
            const ret = typeof global === 'undefined' ? undefined : global;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_SELF_53bb20457401453d: function() {
            const ret = typeof self === 'undefined' ? undefined : self;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_WINDOW_b5e0810bfecb7feb: function() {
            const ret = typeof window === 'undefined' ? undefined : window;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbindgen_generic_0000000000000001: function(arg0) {
            // Cast intrinsic for `F64 -> Externref`.
            const ret = arg0;
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./minesweeper_solver_wasm_bg.js": import0,
    };
}

const AdvanceResultFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_advanceresult_free(ptr, 1));
const BoardFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_board_free(ptr, 1));
const BoardCellFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_boardcell_free(ptr, 1));
const BoardConfigFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_boardconfig_free(ptr, 1));
const BoardDifficultyFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_boarddifficulty_free(ptr, 1));
const BoardHunterFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_boardhunter_free(ptr, 1));
const CellFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cell_free(ptr, 1));
const CellProbabilityFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cellprobability_free(ptr, 1));
const CellValueFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_cellvalue_free(ptr, 1));
const DiagnoseOptionsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_diagnoseoptions_free(ptr, 1));
const DimensionsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_dimensions_free(ptr, 1));
const FrontierCellFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_frontiercell_free(ptr, 1));
const GameFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_game_free(ptr, 1));
const HintFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_hint_free(ptr, 1));
const HintOptionsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_hintoptions_free(ptr, 1));
const HuntCriteriaFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_huntcriteria_free(ptr, 1));
const HuntEstimateFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_huntestimate_free(ptr, 1));
const HuntOutcomeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_huntoutcome_free(ptr, 1));
const HuntProgressFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_huntprogress_free(ptr, 1));
const HuntedBoardFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_huntedboard_free(ptr, 1));
const InferenceStatsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_inferencestats_free(ptr, 1));
const InferredValueFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_inferredvalue_free(ptr, 1));
const InvalidConflictFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_invalidconflict_free(ptr, 1));
const InvalidDiagnosisFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_invaliddiagnosis_free(ptr, 1));
const MineFieldFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_minefield_free(ptr, 1));
const PointFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_point_free(ptr, 1));
const SolveLimitsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_solvelimits_free(ptr, 1));
const SolveOptionsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_solveoptions_free(ptr, 1));
const SolveOutcomeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_solveoutcome_free(ptr, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function _assertClass(instance, klass) {
    if (!(instance instanceof klass)) {
        throw new Error(`expected instance of ${klass.name}`);
    }
}

function getArrayI8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getInt8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(wasm.__wbindgen_externrefs.get(mem.getUint32(i, true)));
    }
    wasm.__externref_drop_slice(ptr, len);
    return result;
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedInt8ArrayMemory0 = null;
function getInt8ArrayMemory0() {
    if (cachedInt8ArrayMemory0 === null || cachedInt8ArrayMemory0.byteLength === 0) {
        cachedInt8ArrayMemory0 = new Int8Array(wasm.memory.buffer);
    }
    return cachedInt8ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        const idx = addToExternrefTable0(e);
        wasm.__wbindgen_exn_store(idx);
    }
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    for (let i = 0; i < array.length; i++) {
        const add = addToExternrefTable0(array[i]);
        getDataViewMemory0().setUint32(ptr + 4 * i, add, true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedInt8ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('minesweeper_solver_wasm_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
