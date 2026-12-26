import {ViewBoardState, ViewCell} from '../minesweeper/minesweeper_storage.js';

export type MineScribeCellChar =
  '.' | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | 'f' | '*' | '?';

export interface MineScribeCandidate {
  cell: MineScribeCellChar;
  p: number;
}

export interface MineScribeCellEntry {
  cell: MineScribeCellChar;
  candidates: MineScribeCandidate[];
  other: number;
}

export interface MineScribeBoard {
  width: number;
  height: number;
  style?: string;
  mine_count?: number | null;
  cells: MineScribeCellEntry[];
}

export interface ConvertedMineScribeBoard {
  viewState: ViewBoardState;
  confidence: MineScribeCellEntry[];
  autoPickMineCount: boolean;
}

export const MAX_MINESCRIBE_DIM = 200;
export const LOW_CONFIDENCE_THRESHOLD = 0.7;
const VALID_CELL_CHAR = /^[.0-8f*?]$/;

function formatCellLabel(ch: MineScribeCellChar): string {
  switch (ch) {
    case '.':
      return 'unopened';
    case 'f':
      return 'flag';
    case '*':
      return 'mine';
    case '?':
      return 'unknown';
    default:
      return ch;
  }
}

export function validateMineScribeBoard(
  board: unknown,
  maxDim = MAX_MINESCRIBE_DIM,
): string | undefined {
  if (!board || typeof board !== 'object') return 'Malformed board payload.';
  const b = board as Record<string, unknown>;
  const width = b['width'];
  const height = b['height'];
  const mineCount = b['mine_count'];
  const cells = b['cells'];

  if (typeof width !== 'number' || !Number.isInteger(width) || width <= 0) {
    return 'Invalid board width.';
  }
  if (typeof height !== 'number' || !Number.isInteger(height) || height <= 0) {
    return 'Invalid board height.';
  }
  if (width > maxDim || height > maxDim) {
    return `Board size ${width}×${height} exceeds maximum of ${maxDim}×${maxDim}.`;
  }
  if (
    mineCount !== null &&
    mineCount !== undefined &&
    (typeof mineCount !== 'number' || !Number.isInteger(mineCount))
  ) {
    return 'Malformed board payload.';
  }
  if (!Array.isArray(cells) || cells.length !== width * height) {
    return 'Malformed board payload.';
  }
  const allValid = cells.every(entry => {
    if (!entry || typeof entry !== 'object') return false;
    const e = entry as Record<string, unknown>;
    if (typeof e['cell'] !== 'string' || !VALID_CELL_CHAR.test(e['cell'])) {
      return false;
    }
    const candidates = e['candidates'];
    if (!Array.isArray(candidates) || candidates.length === 0) return false;
    const validCandidates = candidates.every(c => {
      if (!c || typeof c !== 'object') return false;
      const cand = c as Record<string, unknown>;
      return (
        typeof cand['cell'] === 'string' &&
        VALID_CELL_CHAR.test(cand['cell']) &&
        typeof cand['p'] === 'number' &&
        Number.isFinite(cand['p']) &&
        cand['p'] >= 0 &&
        cand['p'] <= 1
      );
    });
    if (!validCandidates) return false;
    const other = e['other'];
    return (
      typeof other === 'number' &&
      Number.isFinite(other) &&
      other >= 0 &&
      other <= 1
    );
  });
  return allValid ? undefined : 'Malformed board payload.';
}

export function isValidMineScribeBoard(
  board: unknown,
  maxDim = MAX_MINESCRIBE_DIM,
): board is MineScribeBoard {
  return validateMineScribeBoard(board, maxDim) === undefined;
}

export function isLowConfidenceEntry(
  entry: MineScribeCellEntry | undefined,
): boolean {
  if (!entry) return false;
  if (entry.cell === '?') return true;
  return (entry.candidates[0]?.p ?? 1) < LOW_CONFIDENCE_THRESHOLD;
}

export function formatConfidenceTooltip(entry: MineScribeCellEntry): string {
  const primary = entry.candidates[0];
  const primaryPct = primary ? `${Math.round(primary.p * 100)}%` : '?';
  const parts = [`OCR: ${formatCellLabel(entry.cell)} (${primaryPct})`];
  const alts = entry.candidates.slice(1).map(c => {
    return `${formatCellLabel(c.cell)} (${Math.round(c.p * 100)}%)`;
  });
  if (alts.length > 0) {
    parts.push(`Alternatives: ${alts.join(', ')}`);
  }
  if (entry.other >= 0.005) {
    parts.push(`Other: ${Math.round(entry.other * 100)}%`);
  }
  return parts.join(' · ');
}

/**
 * Converts a validated MineScribe payload into a Visible State board.
 *
 * NOTE: `board.mine_count` is the **remaining mines display** shown in a game
 * header (after subtracting flags), so total mines = `mine_count + flagCount`.
 */
export function convertMineScribeBoard(
  board: MineScribeBoard,
): ConvertedMineScribeBoard {
  const cells: ViewCell[] = [];
  let flagCount = 0;
  for (const entry of board.cells) {
    switch (entry.cell) {
      case '.':
      case '?':
        cells.push({kind: 'unknown'});
        break;
      case 'f':
        flagCount++;
        cells.push({kind: 'flag'});
        break;
      case '*':
        cells.push({kind: 'mine'});
        break;
      default:
        cells.push({kind: 'opened', adjacentMines: Number(entry.cell)});
        break;
    }
  }
  const hasMineCount =
    board.mine_count !== null && board.mine_count !== undefined;
  const totalMines = hasMineCount ? board.mine_count! + flagCount : 0;
  const autoPickMineCount = !hasMineCount || totalMines < 0;
  return {
    viewState: {
      width: board.width,
      height: board.height,
      mineCount: autoPickMineCount ? 0 : totalMines,
      cells,
    },
    confidence: board.cells.map(entry => ({
      cell: entry.cell,
      candidates: entry.candidates.map(c => ({...c})),
      other: entry.other,
    })),
    autoPickMineCount,
  };
}

export interface MineScribeMessageTarget {
  location: {origin: string};
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<unknown>) => void,
  ) => void;
  removeEventListener: (
    type: 'message',
    listener: (event: MessageEvent<unknown>) => void,
  ) => void;
  postMessage: (message: unknown, targetOrigin: string) => void;
}

/**
 * Registers the `minescribe:import` listener, then posts `minescribe:ready`.
 * Accepts at most one valid import per page load.
 */
export function initMineScribeImport(
  win: MineScribeMessageTarget,
  onImport: (board: MineScribeBoard) => void,
  onInvalid?: (reason: string) => void,
): () => void {
  let handled = false;
  const onMessage = (event: MessageEvent<unknown>) => {
    if (handled) return;
    if (
      event.source !== (win as unknown) ||
      event.origin !== win.location.origin
    ) {
      return;
    }
    const msg = event.data as Record<string, unknown> | null | undefined;
    if (
      !msg ||
      msg['type'] !== 'minescribe:import' ||
      msg['version'] !== 1 ||
      msg['source'] !== 'minescribe'
    ) {
      return;
    }
    const error = validateMineScribeBoard(msg['board']);
    if (error !== undefined) {
      onInvalid?.(error);
      return;
    }
    handled = true;
    onImport(msg['board'] as MineScribeBoard);
  };

  win.addEventListener('message', onMessage);
  win.postMessage({type: 'minescribe:ready', version: 1}, win.location.origin);
  return () => win.removeEventListener('message', onMessage);
}
