/** Shared keyboard navigation helpers for Play mode and Board Builder. */

export type BoardNavKey =
  | 'ArrowUp'
  | 'ArrowDown'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown';

export interface BoardNavOptions {
  width: number;
  height: number;
  x: number;
  y: number;
  key: BoardNavKey;
  ctrlKey: boolean;
  shiftKey: boolean;
  pageRows: number;
  /**
   * Exact visual token for `Ctrl+Arrow` run-skipping (e.g. `open:1`, `closed`,
   * `flag`).
   */
  getToken: (x: number, y: number) => string;
  /** Optional predicate for non-focusable cells (e.g. walls in Play mode). */
  isSkippable?: (x: number, y: number) => boolean;
}

export interface BoardNavResult {
  x: number;
  y: number;
}

export function isBoardNavKey(key: string): key is BoardNavKey {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'Home' ||
    key === 'End' ||
    key === 'PageUp' ||
    key === 'PageDown'
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function findNearestFocusable(
  x: number,
  y: number,
  dx: number,
  dy: number,
  width: number,
  height: number,
  isSkippable?: (x: number, y: number) => boolean,
): BoardNavResult | undefined {
  if (!isSkippable) {
    return {x, y};
  }
  let cx = x;
  let cy = y;
  while (cx >= 0 && cx < width && cy >= 0 && cy < height) {
    if (!isSkippable(cx, cy)) {
      return {x: cx, y: cy};
    }
    cx += dx;
    cy += dy;
  }
  return undefined;
}

/**
 * Computes the next focused cell for keyboard navigation:
 *
 * - Unadorned `Arrow` keys wrap around board edges (skipping `isSkippable`).
 * - `Shift+Arrow` clamps at edges.
 * - `Ctrl+Arrow` (and `Ctrl+Shift+Arrow`) clamps at edges and skips contiguous
 *   runs of identical cell tokens, stopping at the first cell of the next run.
 * - `Home` / `End` jump to the first / last column of the current row.
 * - `Ctrl+Home` / `Ctrl+End` jump to `(0, 0)` / `(width - 1, height - 1)`.
 * - `PageUp` / `PageDown` jump vertically by `pageRows` (uncapped), clamping.
 */
export function computeBoardNavTarget(opts: BoardNavOptions): BoardNavResult {
  const {width, height, x, y, key, ctrlKey, shiftKey, getToken, isSkippable} =
    opts;
  if (width <= 0 || height <= 0) {
    return {x, y};
  }
  const pageRows = Math.max(1, Math.trunc(opts.pageRows) || 1);

  if (key === 'Home') {
    if (ctrlKey) {
      return (
        findNearestFocusable(0, 0, 1, 0, width, height, isSkippable) ?? {x, y}
      );
    }
    return (
      findNearestFocusable(0, y, 1, 0, width, height, isSkippable) ?? {x, y}
    );
  }
  if (key === 'End') {
    if (ctrlKey) {
      return (
        findNearestFocusable(
          width - 1,
          height - 1,
          -1,
          0,
          width,
          height,
          isSkippable,
        ) ?? {x, y}
      );
    }
    return (
      findNearestFocusable(width - 1, y, -1, 0, width, height, isSkippable) ?? {
        x,
        y,
      }
    );
  }
  if (key === 'PageUp' || key === 'PageDown') {
    const dir = key === 'PageUp' ? -1 : 1;
    const rawY = clamp(y + dir * pageRows, 0, height - 1);
    if (!isSkippable || !isSkippable(x, rawY)) {
      return {x, y: rawY};
    }
    // Search further in the jump direction first, then back toward origin.
    return (
      findNearestFocusable(x, rawY, 0, dir, width, height, isSkippable) ??
      findNearestFocusable(x, rawY, 0, -dir, width, height, isSkippable) ?? {
        x,
        y,
      }
    );
  }

  let dx = 0;
  let dy = 0;
  if (key === 'ArrowLeft') dx = -1;
  else if (key === 'ArrowRight') dx = 1;
  else if (key === 'ArrowUp') dy = -1;
  else dy = 1;

  // Unadorned arrows wrap around board edges.
  if (!ctrlKey && !shiftKey) {
    let nx = (x + dx + width) % width;
    let ny = (y + dy + height) % height;
    if (isSkippable) {
      const maxSteps = Math.max(width, height);
      for (let step = 0; step < maxSteps; step++) {
        if (!isSkippable(nx, ny) || (nx === x && ny === y)) {
          break;
        }
        nx = (nx + dx + width) % width;
        ny = (ny + dy + height) % height;
      }
      if (isSkippable(nx, ny)) {
        return {x, y};
      }
    }
    return {x: nx, y: ny};
  }

  // Shift+Arrow clamps by a single step.
  if (!ctrlKey) {
    const nx = clamp(x + dx, 0, width - 1);
    const ny = clamp(y + dy, 0, height - 1);
    if (isSkippable && isSkippable(nx, ny)) {
      return (
        findNearestFocusable(nx, ny, dx, dy, width, height, isSkippable) ?? {
          x,
          y,
        }
      );
    }
    return {x: nx, y: ny};
  }

  // Ctrl+Arrow (with or without Shift): clamp and skip repeated values.
  const startToken = getToken(x, y);
  let cx = x + dx;
  let cy = y + dy;
  let lastValid: BoardNavResult = {x, y};
  while (cx >= 0 && cx < width && cy >= 0 && cy < height) {
    if (isSkippable && isSkippable(cx, cy)) {
      cx += dx;
      cy += dy;
      continue;
    }
    lastValid = {x: cx, y: cy};
    if (getToken(cx, cy) !== startToken) {
      return lastValid;
    }
    cx += dx;
    cy += dy;
  }
  return lastValid;
}

/**
 * Computes how many full rows fit in the visible viewport for
 * `PageUp`/`PageDown`. Intentionally uncapped so large boards page by a full
 * screen height.
 */
export function computeVisiblePageRows(
  scrollEl: HTMLElement | null | undefined,
  cellEl: HTMLElement | null | undefined,
  win?: Window,
): number {
  const cellHeight = cellEl?.getBoundingClientRect().height ?? 0;
  if (cellHeight <= 0) {
    return 10;
  }
  let visibleHeight = 0;
  if (scrollEl && scrollEl.clientHeight > 0) {
    visibleHeight = scrollEl.clientHeight;
  }
  if (win && win.innerHeight > 0) {
    visibleHeight =
      visibleHeight > 0
        ? Math.min(visibleHeight, win.innerHeight)
        : win.innerHeight;
  }
  if (visibleHeight <= 0) {
    return 10;
  }
  return Math.max(1, Math.floor(visibleHeight / cellHeight));
}
