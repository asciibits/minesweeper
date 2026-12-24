import {Position} from '../minesweeper/game_engine.js';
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

export function parseStartParam(raw: string | null): Position | undefined {
  if (!raw) return undefined;
  const match = /^(\d+),(\d+)$/.exec(raw.trim());
  if (!match) return undefined;
  return {x: Number(match[1]), y: Number(match[2])};
}

export function parseBuilderParam(raw: string | null): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

export function syncBuilderUrlParam(url: URL, builderMode: boolean): void {
  if (builderMode) {
    url.searchParams.set('builder', '1');
  } else {
    url.searchParams.delete('builder');
  }
}

/**
 * Shared helper ensuring the `practice=` query parameter matches current
 * Practice Mode state.
 */
export function syncPracticeUrlParam(
  url: URL,
  activePracticeLevel: number | undefined,
): void {
  if (activePracticeLevel !== undefined) {
    url.searchParams.set('practice', formatPracticeParam(activePracticeLevel));
  } else {
    url.searchParams.delete('practice');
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
  startPos?: Position;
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
    url.searchParams.set('board_id', options.state.boardId);
    url.searchParams.delete('view');
    if (options.state.viewState) {
      url.searchParams.set('view_state', options.state.viewState);
    } else {
      url.searchParams.delete('view_state');
    }
    const timing = options.builderMode
      ? undefined
      : encodeTiming({
          accumulatedElapsedTime: options.accumulatedElapsedTime,
          startTime: options.startTime,
        });
    if (timing) {
      url.searchParams.set('timing', timing);
    } else {
      url.searchParams.delete('timing');
    }
  } else {
    url.searchParams.delete('board_id');
    url.searchParams.delete('view_state');
    url.searchParams.delete('timing');
  }
  syncPracticeUrlParam(url, options.activePracticeLevel);
  syncBuilderUrlParam(url, !!options.builderMode);
  url.searchParams.delete('elapsed_time');
  url.searchParams.delete('start_time');
  if (options.builderMode && options.startPos) {
    url.searchParams.set(
      'start',
      `${options.startPos.x},${options.startPos.y}`,
    );
  } else {
    url.searchParams.delete('start');
  }
  return {url, changed: initialSearch !== url.search, initialSearch};
}

export interface ShareUrlOptions {
  href: string;
  mode: ShareMode;
  startPos?: Position;
  includeTiming: boolean;
  activePracticeLevel?: number;
  buildVisibleView?: () => {
    width: number;
    height: number;
    mineCount: number;
    cells: ViewCell[];
  };
}

/**
 * Builds a shareable link for `board` (from start), `state` (current), or
 * `view` (visible cells only).
 */
export function buildShareUrl(options: ShareUrlOptions): string {
  const url = new URL(options.href);
  if (options.mode === 'board') {
    url.searchParams.delete('view_state');
    url.searchParams.delete('timing');
    if (options.startPos) {
      url.searchParams.set(
        'start',
        `${options.startPos.x},${options.startPos.y}`,
      );
    } else {
      url.searchParams.delete('start');
    }
  } else if (options.mode === 'state') {
    url.searchParams.delete('start');
    if (!options.includeTiming) {
      url.searchParams.delete('timing');
    }
  } else {
    url.searchParams.delete('board_id');
    url.searchParams.delete('view_state');
    url.searchParams.delete('timing');
    url.searchParams.delete('start');
    if (options.buildVisibleView) {
      url.searchParams.set('view', encodeView(options.buildVisibleView()));
    }
  }
  syncPracticeUrlParam(url, options.activePracticeLevel);
  return url.href;
}
