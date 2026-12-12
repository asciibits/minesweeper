/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const __wbg_board_free: (a: number, b: number) => void;
export const __wbg_boardcell_free: (a: number, b: number) => void;
export const __wbg_boardconfig_free: (a: number, b: number) => void;
export const __wbg_boardhunter_free: (a: number, b: number) => void;
export const __wbg_cell_free: (a: number, b: number) => void;
export const __wbg_cellprobability_free: (a: number, b: number) => void;
export const __wbg_cellvalue_free: (a: number, b: number) => void;
export const __wbg_dimensions_free: (a: number, b: number) => void;
export const __wbg_frontiercell_free: (a: number, b: number) => void;
export const __wbg_game_free: (a: number, b: number) => void;
export const __wbg_get_dimensions_height: (a: number) => number;
export const __wbg_get_dimensions_width: (a: number) => number;
export const __wbg_get_huntprogress_attempts: (a: number) => number;
export const __wbg_get_huntprogress_best_score: (a: number) => [number, number];
export const __wbg_get_huntprogress_work_used: (a: number) => number;
export const __wbg_get_point_x: (a: number) => number;
export const __wbg_get_point_y: (a: number) => number;
export const __wbg_huntcriteria_free: (a: number, b: number) => void;
export const __wbg_huntedboard_free: (a: number, b: number) => void;
export const __wbg_huntestimate_free: (a: number, b: number) => void;
export const __wbg_huntoutcome_free: (a: number, b: number) => void;
export const __wbg_huntprogress_free: (a: number, b: number) => void;
export const __wbg_inferencestats_free: (a: number, b: number) => void;
export const __wbg_inferredvalue_free: (a: number, b: number) => void;
export const __wbg_minefield_free: (a: number, b: number) => void;
export const __wbg_point_free: (a: number, b: number) => void;
export const __wbg_set_dimensions_height: (a: number, b: number) => void;
export const __wbg_set_dimensions_width: (a: number, b: number) => void;
export const __wbg_set_huntprogress_attempts: (a: number, b: number) => void;
export const __wbg_set_huntprogress_best_score: (
  a: number,
  b: number,
  c: number,
) => void;
export const __wbg_set_huntprogress_work_used: (a: number, b: number) => void;
export const __wbg_set_point_x: (a: number, b: number) => void;
export const __wbg_set_point_y: (a: number, b: number) => void;
export const __wbg_solvelimits_free: (a: number, b: number) => void;
export const __wbg_solveoptions_free: (a: number, b: number) => void;
export const __wbg_solveoutcome_free: (a: number, b: number) => void;
export const board_bbbv: (a: number) => number;
export const board_board_cell: (
  a: number,
  b: number,
) => [number, number, number];
export const board_dimensions: (a: number) => number;
export const board_empty: (a: number) => [number, number, number];
export const board_from_points: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const board_from_points_with_walls: (
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
) => [number, number, number];
export const board_height: (a: number) => number;
export const board_into_game: (a: number) => number;
export const board_is_mine: (a: number, b: number) => [number, number, number];
export const board_is_wall: (a: number, b: number) => [number, number, number];
export const board_mine_count: (a: number) => number;
export const board_mines: (a: number) => [number, number];
export const board_random_safe_cell: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const board_random_unconstrained: (
  a: number,
  b: any,
) => [number, number, number];
export const board_random_zero_region: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const board_random_zero_region_seeded: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const board_to_game: (a: number) => number;
export const board_to_spec: (a: number) => [number, number];
export const board_wall_count: (a: number) => number;
export const board_walls: (a: number) => [number, number];
export const board_width: (a: number) => number;
export const boardcell_inferred: (a: number) => number;
export const boardcell_point: (a: number) => number;
export const boardcell_to_cell: (a: number) => number;
export const boardcell_value: (a: number) => number;
export const boardconfig_area: (a: number) => number;
export const boardconfig_beginner: () => number;
export const boardconfig_dimensions: (a: number) => number;
export const boardconfig_expert: () => number;
export const boardconfig_from_dimensions: (a: number, b: number) => number;
export const boardconfig_height: (a: number) => number;
export const boardconfig_intermediate: () => number;
export const boardconfig_large: () => number;
export const boardconfig_mine_count: (a: number) => number;
export const boardconfig_new: (a: number, b: number, c: number) => number;
export const boardconfig_to_string: (a: number) => [number, number];
export const boardconfig_width: (a: number) => number;
export const boardhunter_board_config: (a: number) => number;
export const boardhunter_calibrate: (a: number) => number;
export const boardhunter_criteria: (a: number) => number;
export const boardhunter_dimensions: (a: number) => number;
export const boardhunter_estimate: (a: number) => number;
export const boardhunter_estimate_with_us_per_cell: (
  a: number,
  b: number,
) => number;
export const boardhunter_height: (a: number) => number;
export const boardhunter_hunt: (a: number, b: any) => [number, number, number];
export const boardhunter_hunt_hardest: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const boardhunter_hunt_hardest_seeded: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const boardhunter_hunt_hardest_with_limits: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const boardhunter_hunt_hardest_with_limits_seeded: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const boardhunter_hunt_hardest_with_progress: (
  a: number,
  b: number,
  c: any,
  d: any,
) => [number, number, number];
export const boardhunter_hunt_hardest_with_progress_seeded: (
  a: number,
  b: number,
  c: number,
  d: any,
) => [number, number, number];
export const boardhunter_hunt_seeded: (
  a: number,
  b: number,
) => [number, number, number];
export const boardhunter_hunt_with_limits: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const boardhunter_hunt_with_limits_seeded: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const boardhunter_hunt_with_progress: (
  a: number,
  b: number,
  c: any,
  d: any,
) => [number, number, number];
export const boardhunter_hunt_with_progress_seeded: (
  a: number,
  b: number,
  c: number,
  d: any,
) => [number, number, number];
export const boardhunter_mine_count: (a: number) => number;
export const boardhunter_new: (
  a: number,
  b: number,
) => [number, number, number];
export const boardhunter_no_guess: (a: number) => [number, number, number];
export const boardhunter_set_criteria: (a: number, b: number) => void;
export const boardhunter_set_mine_count: (
  a: number,
  b: number,
) => [number, number];
export const boardhunter_width: (a: number) => number;
export const cell_mine: (a: number) => number;
export const cell_new: (a: number, b: number) => number;
export const cell_opened: (a: number, b: number) => [number, number, number];
export const cell_point: (a: number) => number;
export const cell_to_string: (a: number) => [number, number];
export const cell_unknown: (a: number) => number;
export const cell_value: (a: number) => number;
export const cell_wall: (a: number) => number;
export const cellprobability_is_calculated: (a: number) => number;
export const cellprobability_is_exact: (a: number) => number;
export const cellprobability_value: (a: number) => [number, number];
export const cellvalue_is_mine: (a: number) => number;
export const cellvalue_is_opened: (a: number) => number;
export const cellvalue_is_unknown: (a: number) => number;
export const cellvalue_is_wall: (a: number) => number;
export const cellvalue_kind: (a: number) => number;
export const cellvalue_mine: () => number;
export const cellvalue_opened: (a: number) => [number, number, number];
export const cellvalue_opened_count: (a: number) => number;
export const cellvalue_to_string: (a: number) => [number, number];
export const cellvalue_unknown: () => number;
export const cellvalue_wall: () => number;
export const dimensions_area: (a: number) => number;
export const dimensions_beginner: () => number;
export const dimensions_contains: (a: number, b: number) => number;
export const dimensions_expert: () => number;
export const dimensions_intermediate: () => number;
export const dimensions_large: () => number;
export const dimensions_new: (a: number, b: number) => number;
export const dimensions_perimeter: (a: number) => number;
export const dimensions_points: (a: number) => [number, number];
export const dimensions_to_string: (a: number) => [number, number];
export const frontiercell_point: (a: number) => number;
export const frontiercell_probability: (a: number) => number;
export const game_bbbv: (a: number) => number;
export const game_best_guess: (a: number) => number;
export const game_best_guess_fast: (a: number) => number;
export const game_board_cell: (
  a: number,
  b: number,
) => [number, number, number];
export const game_board_to_spec: (a: number) => [number, number];
export const game_calculate_probabilities: (a: number) => number;
export const game_calculate_probabilities_with_options: (
  a: number,
  b: number,
) => number;
export const game_calculate_probabilities_with_timeout: (
  a: number,
  b: number,
) => [number, number, number];
export const game_cell: (a: number, b: number) => [number, number, number];
export const game_cell_probability: (
  a: number,
  b: number,
) => [number, number, number];
export const game_cells: (a: number) => [number, number];
export const game_dimensions: (a: number) => number;
export const game_expand_inferred_safe: (a: number) => number;
export const game_expand_points: (
  a: number,
  b: number,
  c: number,
) => [number, number];
export const game_expose_points: (
  a: number,
  b: number,
  c: number,
) => [number, number];
export const game_exterior_cells: (a: number) => [number, number];
export const game_exterior_probability: (a: number) => number;
export const game_from_board: (a: number) => number;
export const game_from_board_with_exposed: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const game_from_points: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const game_from_points_with_walls: (
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
) => [number, number, number];
export const game_frontier_cells: (a: number) => [number, number];
export const game_has_inferred_cells: (a: number) => number;
export const game_has_inferred_mine_cells: (a: number) => number;
export const game_has_inferred_safe_cells: (a: number) => number;
export const game_height: (a: number) => number;
export const game_hide_points: (
  a: number,
  b: number,
  c: number,
) => [number, number];
export const game_hint: (a: number) => number;
export const game_inference_stats: (a: number) => number;
export const game_inferred_mine_cells: (a: number) => [number, number];
export const game_inferred_safe_cells: (a: number) => [number, number];
export const game_into_board: (a: number) => number;
export const game_into_mine_field: (a: number) => number;
export const game_invalid_cells: (a: number) => [number, number];
export const game_is_mine: (a: number, b: number) => [number, number, number];
export const game_is_wall: (a: number, b: number) => [number, number, number];
export const game_is_won: (a: number) => number;
export const game_mine_count: (a: number) => number;
export const game_mines: (a: number) => [number, number];
export const game_new: (a: number) => [number, number, number];
export const game_opened_count: (a: number) => number;
export const game_random_safe_cell: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const game_random_unconstrained: (
  a: number,
  b: any,
) => [number, number, number];
export const game_random_zero_region: (
  a: number,
  b: number,
  c: any,
) => [number, number, number];
export const game_random_zero_region_seeded: (
  a: number,
  b: number,
  c: number,
) => [number, number, number];
export const game_set_cell: (a: number, b: number) => [number, number];
export const game_set_cells: (
  a: number,
  b: number,
  c: number,
) => [number, number];
export const game_solve: (a: number) => number;
export const game_solve_until_safe: (a: number) => number;
export const game_solve_until_safe_with_timeout: (
  a: number,
  b: number,
) => [number, number, number];
export const game_solve_with_options: (a: number, b: number) => number;
export const game_solve_with_timeout: (
  a: number,
  b: number,
) => [number, number, number];
export const game_to_spec: (a: number) => [number, number];
export const game_unknown_count: (a: number) => number;
export const game_wall_count: (a: number) => number;
export const game_walls: (a: number) => [number, number];
export const game_width: (a: number) => number;
export const huntcriteria_easy: () => number;
export const huntcriteria_estimate_for: (a: number, b: number) => number;
export const huntcriteria_estimate_for_with_us_per_cell: (
  a: number,
  b: number,
  c: number,
) => number;
export const huntcriteria_fixed_start_point: (a: number) => number;
export const huntcriteria_max_difficulty_score: (a: number) => [number, number];
export const huntcriteria_max_guesses: (a: number) => number;
export const huntcriteria_max_inferences: (a: number, b: number) => number;
export const huntcriteria_max_waves: (a: number, b: number) => number;
export const huntcriteria_min_difficulty_score: (a: number) => [number, number];
export const huntcriteria_min_guesses: (a: number) => number;
export const huntcriteria_min_inferences: (a: number, b: number) => number;
export const huntcriteria_min_waves: (a: number, b: number) => number;
export const huntcriteria_new: () => number;
export const huntcriteria_no_guess: () => number;
export const huntcriteria_strategy: (a: number) => number;
export const huntcriteria_trivial: () => number;
export const huntcriteria_with_difficulty_score: (
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
) => void;
export const huntcriteria_with_fixed_safe_cell: (a: number, b: number) => void;
export const huntcriteria_with_fixed_zero_region: (
  a: number,
  b: number,
) => void;
export const huntcriteria_with_guesses: (
  a: number,
  b: number,
  c: number,
) => void;
export const huntcriteria_with_inferences: (
  a: number,
  b: number,
  c: number,
  d: number,
) => void;
export const huntcriteria_with_random_safe_cell: (a: number) => void;
export const huntcriteria_with_random_zero_region: (a: number) => void;
export const huntcriteria_with_strategy: (a: number, b: number) => void;
export const huntcriteria_with_unconstrained_start: (a: number) => void;
export const huntcriteria_with_waves: (
  a: number,
  b: number,
  c: number,
  d: number,
) => void;
export const huntedboard_attempts: (a: number) => number;
export const huntedboard_bbbv: (a: number) => number;
export const huntedboard_board: (a: number) => number;
export const huntedboard_board_cell: (
  a: number,
  b: number,
) => [number, number, number];
export const huntedboard_difficulty_score: (a: number) => number;
export const huntedboard_dimensions: (a: number) => number;
export const huntedboard_guesses: (a: number) => number;
export const huntedboard_height: (a: number) => number;
export const huntedboard_inference_stats: (a: number) => number;
export const huntedboard_into_board: (a: number) => number;
export const huntedboard_into_game: (a: number) => number;
export const huntedboard_is_mine: (
  a: number,
  b: number,
) => [number, number, number];
export const huntedboard_is_wall: (
  a: number,
  b: number,
) => [number, number, number];
export const huntedboard_mine_count: (a: number) => number;
export const huntedboard_mines: (a: number) => [number, number];
export const huntedboard_start: (a: number) => number;
export const huntedboard_to_game: (a: number) => number;
export const huntedboard_to_spec: (a: number) => [number, number];
export const huntedboard_walls: (a: number) => [number, number];
export const huntedboard_width: (a: number) => number;
export const huntestimate_expected_attempts: (a: number) => number;
export const huntestimate_expected_duration_ms: (a: number) => [number, number];
export const huntestimate_pass_probability: (a: number) => number;
export const huntestimate_to_string: (a: number) => [number, number];
export const huntoutcome_attempts: (a: number) => number;
export const huntoutcome_board: (a: number) => number;
export const huntoutcome_into_board: (a: number) => number;
export const huntoutcome_remaining_duration_ms: (a: number) => [number, number];
export const huntoutcome_remaining_limits: (a: number) => number;
export const huntoutcome_remaining_work: (a: number) => [number, number];
export const huntoutcome_was_interrupted: (a: number) => number;
export const inferencestats_count: (a: number, b: number) => number;
export const inferencestats_difficulty_score: (a: number, b: number) => number;
export const inferencestats_mine_count: (a: number, b: number) => number;
export const inferencestats_peak_level: (a: number) => number;
export const inferencestats_safe_count: (a: number, b: number) => number;
export const inferencestats_total: (a: number) => number;
export const inferencestats_total_mines: (a: number) => number;
export const inferencestats_total_safe: (a: number) => number;
export const inferencestats_total_waves: (a: number) => number;
export const inferencestats_wave_count: (a: number, b: number) => number;
export const inferredvalue_is_mine: (a: number) => number;
export const inferredvalue_is_none: (a: number) => number;
export const inferredvalue_is_safe: (a: number) => number;
export const inferredvalue_kind: (a: number) => number;
export const inferredvalue_level: (a: number) => number;
export const minefield_best_guess: (a: number) => number;
export const minefield_best_guess_fast: (a: number) => number;
export const minefield_calculate_probabilities: (a: number) => number;
export const minefield_calculate_probabilities_with_options: (
  a: number,
  b: number,
) => number;
export const minefield_calculate_probabilities_with_timeout: (
  a: number,
  b: number,
) => [number, number, number];
export const minefield_cell: (a: number, b: number) => [number, number, number];
export const minefield_cell_probability: (
  a: number,
  b: number,
) => [number, number, number];
export const minefield_cells: (a: number) => [number, number];
export const minefield_dimensions: (a: number) => number;
export const minefield_exterior_cells: (a: number) => [number, number];
export const minefield_exterior_probability: (a: number) => number;
export const minefield_from_cells: (
  a: number,
  b: number,
  c: number,
  d: number,
) => [number, number, number];
export const minefield_frontier_cells: (a: number) => [number, number];
export const minefield_has_inferred_cells: (a: number) => number;
export const minefield_has_inferred_mine_cells: (a: number) => number;
export const minefield_has_inferred_safe_cells: (a: number) => number;
export const minefield_inference_stats: (a: number) => number;
export const minefield_inferred_mine_cells: (a: number) => [number, number];
export const minefield_inferred_safe_cells: (a: number) => [number, number];
export const minefield_invalid_cells: (a: number) => [number, number];
export const minefield_is_won: (a: number) => number;
export const minefield_mine_count: (a: number) => number;
export const minefield_new: (a: number, b: number) => [number, number, number];
export const minefield_opened_count: (a: number) => number;
export const minefield_reset: (a: number, b: number) => [number, number];
export const minefield_set_cell: (a: number, b: number) => [number, number];
export const minefield_set_cells: (
  a: number,
  b: number,
  c: number,
) => [number, number];
export const minefield_solve: (a: number) => number;
export const minefield_solve_until_safe: (a: number) => number;
export const minefield_solve_until_safe_with_timeout: (
  a: number,
  b: number,
) => [number, number, number];
export const minefield_solve_with_options: (a: number, b: number) => number;
export const minefield_solve_with_timeout: (
  a: number,
  b: number,
) => [number, number, number];
export const minefield_to_spec: (a: number) => [number, number];
export const minefield_unknown_count: (a: number) => number;
export const minefield_wall_count: (a: number) => number;
export const point_new: (a: number, b: number) => number;
export const point_to_string: (a: number) => [number, number];
export const solvelimits_max_duration_ms: (a: number) => [number, number];
export const solvelimits_max_work: (a: number) => [number, number];
export const solvelimits_new: () => number;
export const solvelimits_with_max_duration_ms: (
  a: number,
  b: number,
) => [number, number];
export const solvelimits_with_max_work: (
  a: number,
  b: number,
) => [number, number];
export const solveoptions_fallback_density: (a: number) => number;
export const solveoptions_level_granularity: (a: number) => number;
export const solveoptions_limits: (a: number) => number;
export const solveoptions_max_duration_ms: (a: number) => [number, number];
export const solveoptions_max_work: (a: number) => [number, number];
export const solveoptions_new: () => number;
export const solveoptions_return_early: (a: number) => number;
export const solveoptions_solve_depth: (a: number) => number;
export const solveoptions_with_fallback_density: (a: number, b: number) => void;
export const solveoptions_with_level_granularity: (
  a: number,
  b: number,
) => void;
export const solveoptions_with_max_duration_ms: (
  a: number,
  b: number,
) => [number, number];
export const solveoptions_with_max_work: (
  a: number,
  b: number,
) => [number, number];
export const solveoptions_with_return_early: (a: number, b: number) => void;
export const solveoptions_with_solve_depth: (a: number, b: number) => void;
export const solveoutcome_has_safe_cell: (a: number) => number;
export const solveoutcome_has_skipped_too_large: (a: number) => number;
export const solveoutcome_is_complete: (a: number) => number;
export const solveoutcome_remaining_duration_ms: (
  a: number,
) => [number, number];
export const solveoutcome_remaining_options: (a: number) => number;
export const solveoutcome_remaining_work: (a: number) => [number, number];
export const solveoutcome_was_interrupted: (a: number) => number;
export const __wbindgen_exn_store: (a: number) => void;
export const __externref_table_alloc: () => number;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __externref_drop_slice: (a: number, b: number) => void;
export const __wbindgen_start: () => void;
