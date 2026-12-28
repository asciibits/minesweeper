import {
  EncodedBoardState,
  ViewCell,
  encodeTiming,
  encodeView,
} from '../minesweeper/minesweeper_storage.js';

export const PRACTICE_PARAM_LEVELS: Record<string, number> = {
  basic: 1,
  pair: 2,
  simple_mine_count: 3,
  triple_linear: 4,
  triple_coupled: 5,
  coupled_mine_count: 6,
  contradiction: 7,
  complex: 8,
};

const PRACTICE_LEVEL_SLUGS: Record<number, string> = Object.fromEntries(
  Object.entries(PRACTICE_PARAM_LEVELS).map(([slug, level]) => [level, slug]),
);

export const PRACTICE_LEVEL_LABELS: Record<number, string> = {
  1: 'Basic',
  2: 'Pair',
  3: 'Simple Mine Count',
  4: 'Triple Linear',
  5: 'Triple Coupled',
  6: 'Coupled Mine Count',
  7: 'Contradiction',
  8: 'Complex',
};

export function formatPracticeParam(level: number): string {
  return PRACTICE_LEVEL_SLUGS[level] ?? String(level);
}

export function parsePracticeParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase().replace(/-/g, '_');
  if (normalized in PRACTICE_PARAM_LEVELS) {
    return PRACTICE_PARAM_LEVELS[normalized];
  }
  const num = Number(normalized);
  if (Number.isInteger(num) && num >= 1 && num <= 8) {
    return num;
  }
  return undefined;
}

export function parseBuilderParam(raw: string | null): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

export interface ParsedCriteriaParam {
  noGuess: boolean;
}

/**
 * Parses the provisional `c=` criteria query parameter. Currently supports
 * `c=ng` (case-insensitive) for no-guess view sampling; unknown values are
 * ignored cleanly. Intended to evolve into a compact `HuntCriteria` encoding.
 */
export function parseCriteriaParam(raw: string | null): ParsedCriteriaParam {
  return {noGuess: raw?.trim().toLowerCase() === 'ng'};
}

/** Sets or clears the provisional `c=` criteria query parameter on `url`. */
export function syncCriteriaUrlParam(
  url: URL,
  criteria: {noGuess?: boolean} | undefined,
): void {
  if (criteria?.noGuess) {
    url.searchParams.set('c', 'ng');
  } else {
    url.searchParams.delete('c');
  }
}

export interface ParsedModeParam {
  builderMode: boolean;
  tournamentMode: boolean;
  practiceLevel?: number;
  /**
   * True when the deprecated `practice=` param was parsed and should be
   * rewritten to `m=p<N>`.
   */
  legacyPracticeUsed: boolean;
}

/**
 * Parses the unified `m=` mode query parameter:
 *
 * - `m=b` -> Board Builder
 * - `m=t` -> Tournament mode
 * - `m=p1`..`m=p8` -> Practice mode level 1..8
 *
 * Continues to accept legacy `practice=<slug|1..8>` when `m=` is absent so
 * shared links keep working; callers should rewrite them to `m=p<N>`.
 */
export function parseModeParam(url: URL): ParsedModeParam {
  const rawMode = url.searchParams.get('m')?.trim().toLowerCase();
  if (rawMode === 'b') {
    return {
      builderMode: true,
      tournamentMode: false,
      legacyPracticeUsed: false,
    };
  }
  if (rawMode === 't') {
    return {
      builderMode: false,
      tournamentMode: true,
      legacyPracticeUsed: false,
    };
  }
  if (rawMode && rawMode.startsWith('p')) {
    const level = Number(rawMode.slice(1));
    if (Number.isInteger(level) && level >= 1 && level <= 8) {
      return {
        builderMode: false,
        tournamentMode: false,
        practiceLevel: level,
        legacyPracticeUsed: false,
      };
    }
  }
  const legacyPractice = parsePracticeParam(url.searchParams.get('practice'));
  if (legacyPractice !== undefined) {
    return {
      builderMode: false,
      tournamentMode: false,
      practiceLevel: legacyPractice,
      legacyPracticeUsed: true,
    };
  }
  return {
    builderMode: false,
    tournamentMode: false,
    legacyPracticeUsed: false,
  };
}

/**
 * Writes the mutually exclusive `m=` mode parameter (`b`, `t`, or `p1..p8`) and
 * removes legacy `builder=` / `practice=` parameters.
 */
export function syncModeUrlParam(
  url: URL,
  mode: {
    builderMode?: boolean;
    tournamentMode?: boolean;
    practiceLevel?: number;
  },
): void {
  url.searchParams.delete('builder');
  url.searchParams.delete('practice');
  if (mode.builderMode) {
    url.searchParams.set('m', 'b');
  } else if (mode.tournamentMode) {
    url.searchParams.set('m', 't');
  } else if (mode.practiceLevel !== undefined) {
    url.searchParams.set('m', `p${mode.practiceLevel}`);
  } else {
    url.searchParams.delete('m');
  }
}

export function syncBuilderUrlParam(url: URL, builderMode: boolean): void {
  syncModeUrlParam(url, {builderMode});
}

/**
 * Shared helper ensuring the `m=p<N>` query parameter matches current Practice
 * Mode state (also strips legacy `practice=`).
 */
export function syncPracticeUrlParam(
  url: URL,
  activePracticeLevel: number | undefined,
): void {
  url.searchParams.delete('practice');
  if (activePracticeLevel !== undefined) {
    url.searchParams.set('m', `p${activePracticeLevel}`);
  } else if (url.searchParams.get('m')?.startsWith('p')) {
    url.searchParams.delete('m');
  }
}

export type ShareMode = 'board' | 'state' | 'view';

export interface BoardUrlUpdateOptions {
  href: string;
  state?: EncodedBoardState;
  accumulatedElapsedTime: number;
  startTime?: number;
  activePracticeLevel?: number;
  builderMode?: boolean;
  tournamentMode?: boolean;
  /** When true (active Tournament play), omit `s=` and `t=` from the URL. */
  omitStateForTournament?: boolean;
}

/** Builds the updated game URL for `history.pushState` / `history.replaceState`. */
export function buildBoardUrl(options: BoardUrlUpdateOptions): {
  url: URL;
  changed: boolean;
  initialSearch: string;
} {
  const url = new URL(options.href);
  const initialSearch = url.search;
  if (options.state?.boardId) {
    url.searchParams.set('b', options.state.boardId);
    url.searchParams.delete('v');
    url.searchParams.delete('c');
    if (options.omitStateForTournament) {
      url.searchParams.delete('s');
      url.searchParams.delete('t');
    } else {
      if (options.state.viewState) {
        url.searchParams.set('s', options.state.viewState);
      } else {
        url.searchParams.delete('s');
      }
      const timing = options.builderMode
        ? undefined
        : encodeTiming({
            accumulatedElapsedTime: options.accumulatedElapsedTime,
            startTime: options.startTime,
          });
      if (timing) {
        url.searchParams.set('t', timing);
      } else {
        url.searchParams.delete('t');
      }
    }
  } else {
    url.searchParams.delete('b');
    url.searchParams.delete('s');
    url.searchParams.delete('t');
    url.searchParams.delete('c');
  }
  syncModeUrlParam(url, {
    builderMode: !!options.builderMode,
    tournamentMode: !!options.tournamentMode,
    practiceLevel: options.activePracticeLevel,
  });
  url.searchParams.delete('elapsed_time');
  url.searchParams.delete('start_time');
  url.searchParams.delete('start');
  return {url, changed: initialSearch !== url.search, initialSearch};
}

export interface ShareUrlOptions {
  href: string;
  mode: ShareMode;
  startViewState?: string;
  includeTiming: boolean;
  activePracticeLevel?: number;
  tournamentMode?: boolean;
  /** Replaces `b=` (used to place a masked Tournament token in the share URL). */
  boardIdOverride?: string;
  /** Drops `s=` from the share URL (used when state is packed inside `b=`). */
  omitStateParam?: boolean;
  buildVisibleView?: () => {
    width: number;
    height: number;
    mineCount: number;
    cells: ViewCell[];
  };
}

/**
 * Builds a shareable link for `board` (from start, with optional start
 * coordinate encoded in `s=`), `state` (current), or `view` (visible cells
 * only).
 */
export function buildShareUrl(options: ShareUrlOptions): string {
  const url = new URL(options.href);
  url.searchParams.delete('start');
  if (options.mode === 'board') {
    url.searchParams.delete('t');
    url.searchParams.delete('v');
    url.searchParams.delete('c');
    if (options.boardIdOverride) {
      url.searchParams.set('b', options.boardIdOverride);
    }
    if (options.omitStateParam) {
      url.searchParams.delete('s');
    } else if (options.startViewState) {
      url.searchParams.set('s', options.startViewState);
    } else {
      url.searchParams.delete('s');
    }
    syncModeUrlParam(url, {
      tournamentMode: !!options.tournamentMode,
      practiceLevel: options.tournamentMode
        ? undefined
        : options.activePracticeLevel,
    });
  } else if (options.mode === 'state') {
    url.searchParams.delete('v');
    url.searchParams.delete('c');
    if (options.boardIdOverride) {
      url.searchParams.set('b', options.boardIdOverride);
    }
    if (options.omitStateParam) {
      url.searchParams.delete('s');
    }
    if (!options.includeTiming) {
      url.searchParams.delete('t');
    }
    syncModeUrlParam(url, {
      tournamentMode: !!options.tournamentMode,
      practiceLevel: options.tournamentMode
        ? undefined
        : options.activePracticeLevel,
    });
  } else {
    url.searchParams.delete('b');
    url.searchParams.delete('s');
    url.searchParams.delete('t');
    syncModeUrlParam(url, {
      practiceLevel: options.activePracticeLevel,
    });
    if (options.buildVisibleView) {
      url.searchParams.set('v', encodeView(options.buildVisibleView()));
    }
  }
  return url.href;
}
