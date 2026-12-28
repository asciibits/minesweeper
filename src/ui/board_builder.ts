import {
  Board,
  Cell,
  Dimensions,
  Game,
  MineField,
  Point,
} from 'minesweeper_solver_wasm';
import {Position} from '../minesweeper/game_engine.js';
import {
  HighlightBoardState,
  HighlightCell,
  HighlightColorIndex,
  KnownBoardState,
  KnownCell,
  OpenState,
  ViewBoardState,
  ViewCell,
  encodeBoardState,
  encodeHighlights,
  encodeStartState,
  encodeView,
} from '../minesweeper/minesweeper_storage.js';
import {
  PRACTICE_LEVEL_LABELS,
  buildBoardUrl,
  syncCriteriaUrlParam,
  syncPracticeUrlParam,
} from './url_share_controller.js';
import {formatProbabilityLabel} from './hint_controller.js';
import {
  computeBoardNavTarget,
  computeVisiblePageRows,
  isBoardNavKey,
} from './board_keyboard_nav.js';
import {
  AnalyzeBoardResponse,
  AnalyzeViewResponse,
  BuilderWorker,
  SampleViewBoardResponse,
} from '../minesweeper/builder_worker.js';
import {
  MineScribeCellEntry,
  formatConfidenceTooltip,
  isLowConfidenceEntry,
} from './minescribe_import.js';

export type BuilderMode = 'BOARD' | 'VIEW';
export type ViewValidity = 'valid' | 'invalid' | 'unknown';
type BoardBrush = 'MINE' | 'WALL' | 'OPEN' | 'CLOSED' | 'FLAG' | 'START';
type ViewBrush =
  | 'OPEN_0'
  | 'OPEN_1'
  | 'OPEN_2'
  | 'OPEN_3'
  | 'OPEN_4'
  | 'OPEN_5'
  | 'OPEN_6'
  | 'OPEN_7'
  | 'OPEN_8'
  | 'UNKNOWN'
  | 'FLAG'
  | 'WALL'
  | 'MINE';
type AnyBrush = BoardBrush | ViewBrush;
type MouseSlot = 'left' | 'right' | 'middle';

interface BrushSpec<T extends AnyBrush = AnyBrush> {
  id: T;
  label: string;
  swatchClass: string;
  group: 'structural' | 'play' | 'count' | 'other';
  icon?: string;
  text?: string;
  tooltip?: string;
}

const BOARD_MODE_TOOLTIP =
  'Place mines and walls, open any starting area, then optionally set a start cell. Scroll over a cell to cycle elements (Shift+scroll when scrollbars appear). Ctrl+Z / Ctrl+Shift+Z to undo/redo.';
const VIEW_MODE_TOOLTIP =
  'Set opened mine counts (0–8), unopened cells, flags, walls, or exposed mines. Flags are player marks, not mines. Use the mines input to set total mines. Scroll over a cell to cycle (Shift+scroll when scrollbars appear).';
const BOARD_MODE_NORMAL_LABEL_TOOLTIP =
  'Start from mine placement and build out: mines, walls, openings, and an optional start cell';
const BOARD_MODE_INVALID_TOOLTIP =
  "Mine Layout mode doesn't work with an inconsistent board.";
const BOARD_MODE_UNKNOWN_TOOLTIP =
  'Mine Layout mode is unavailable because the solver timed out generating a matching board.';
const NO_GUESS_IMPOSSIBLE_MESSAGE =
  'No no-guess board matches this visible state (it may already require a guess).';
const NO_GUESS_TIMEOUT_MESSAGE =
  'Timed out finding a no-guess board. Try relaxing Require no-guess or adjusting the board.';
const MINES_BOARD_MODE_TOOLTIP =
  'Computed automatically from placed mines in Mine Layout mode.';
const MINES_VIEW_MODE_TOOLTIP =
  'Total mines for this visible state (valid range is shown below the board).';
const INVALID_WITNESS_TOOLTIP =
  'Conflict point: neighboring constraints collide here. Verify this cell first.';
const INVALID_CELL_TOOLTIP =
  'Part of this conflict. Check after the bold cell — changing or clearing at least one highlighted cell resolves it.';
const INVALID_MINE_TOOLTIP =
  'Suspect mine: conflicts with surrounding mine counts. Verify or remove it.';

function setTooltip(el: HTMLElement | null, text: string | undefined): void {
  if (!el) return;
  el.removeAttribute('title');
  if (text) {
    el.dataset['tooltip'] = text;
  } else {
    delete el.dataset['tooltip'];
  }
}

const BOARD_BRUSHES: BrushSpec<BoardBrush>[] = [
  {
    id: 'MINE',
    label: 'Mine',
    swatchClass: 'mine',
    group: 'structural',
    icon: './images/mine.svg',
    tooltip: 'Place or remove a mine',
  },
  {
    id: 'WALL',
    label: 'Wall',
    swatchClass: 'wall',
    group: 'structural',
    tooltip: 'Place or remove a solid wall cell',
  },
  {
    id: 'OPEN',
    label: 'Open',
    swatchClass: 'open',
    group: 'play',
    tooltip: 'Open a safe cell (on a mine, cycles Closed → Flagged → Exposed)',
  },
  {
    id: 'CLOSED',
    label: 'Closed',
    swatchClass: 'empty',
    group: 'play',
    tooltip: 'Close an opened cell or clear a flag',
  },
  {
    id: 'FLAG',
    label: 'Flag',
    swatchClass: 'flag',
    group: 'play',
    icon: './images/flag.svg',
    tooltip: 'Player flag mark (not a mine)',
  },
  {
    id: 'START',
    label: 'Start',
    swatchClass: 'start',
    group: 'play',
    text: 'S',
    tooltip: 'Set the starting cell for live difficulty analysis and sharing',
  },
];

const VIEW_BRUSHES: BrushSpec<ViewBrush>[] = [
  ...(Array.from({length: 9}, (_, n) => ({
    id: `OPEN_${n}` as ViewBrush,
    label: n === 0 ? '0' : String(n),
    swatchClass: n === 0 ? 'count open' : `count n${n}`,
    group: 'count' as const,
    text: n === 0 ? '0' : String(n),
    tooltip: `Opened cell with ${n} adjacent mine${n === 1 ? '' : 's'}`,
  })) as BrushSpec<ViewBrush>[]),
  {
    id: 'UNKNOWN',
    label: 'Unopened',
    swatchClass: 'empty',
    group: 'other',
    tooltip: 'Reset a cell to unopened / unknown',
  },
  {
    id: 'FLAG',
    label: 'Flag',
    swatchClass: 'flag',
    group: 'other',
    icon: './images/flag.svg',
    tooltip: 'Player flag mark (not a mine)',
  },
  {
    id: 'WALL',
    label: 'Wall',
    swatchClass: 'wall',
    group: 'other',
    tooltip: 'Place or remove a solid wall cell',
  },
  {
    id: 'MINE',
    label: 'Mine',
    swatchClass: 'mine',
    group: 'other',
    icon: './images/mine.svg',
    tooltip: 'Exposed ground-truth mine',
  },
];

export const HIGHLIGHT_COLORS: ReadonlyArray<{
  index: HighlightColorIndex;
  name: string;
}> = [
  {index: 0, name: 'Red'},
  {index: 1, name: 'Orange'},
  {index: 2, name: 'Yellow'},
  {index: 3, name: 'Green'},
  {index: 4, name: 'Teal'},
  {index: 5, name: 'Blue'},
  {index: 6, name: 'Purple'},
  {index: 7, name: 'Pink'},
];

interface EditorHighlightCell {
  primary?: HighlightColorIndex;
  secondary?: HighlightColorIndex;
}

function normalizeHighlightCell(
  cell: EditorHighlightCell | undefined,
): HighlightCell {
  if (!cell) return {kind: 'none'};
  const {primary, secondary} = cell;
  if (primary === undefined && secondary === undefined) {
    return {kind: 'none'};
  }
  if (primary !== undefined && secondary === undefined) {
    return {kind: 'single', color: primary};
  }
  if (primary === undefined && secondary !== undefined) {
    return {kind: 'single', color: secondary};
  }
  if (primary === secondary) {
    return {kind: 'single', color: primary!};
  }
  return {kind: 'dual', primary: primary!, secondary: secondary!};
}

function editorCellFromHighlight(cell: HighlightCell): EditorHighlightCell {
  if (cell.kind === 'none') return {};
  if (cell.kind === 'single') return {primary: cell.color};
  return {primary: cell.primary, secondary: cell.secondary};
}

function highlightCellsEqual(a: HighlightCell, b: HighlightCell): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'none') return true;
  if (a.kind === 'single' && b.kind === 'single') return a.color === b.color;
  return (
    a.kind === 'dual' &&
    b.kind === 'dual' &&
    a.primary === b.primary &&
    a.secondary === b.secondary
  );
}

/** Applies or clears highlight overlay styling on a cell element. */
export function applyHighlightCellStyle(
  el: HTMLElement,
  cell: HighlightCell | undefined,
): void {
  if (!cell || cell.kind === 'none') {
    delete el.dataset['hl'];
    el.style.removeProperty('--hl-p');
    el.style.removeProperty('--hl-s');
    return;
  }
  if (cell.kind === 'single') {
    el.dataset['hl'] = 'single';
    el.style.setProperty('--hl-p', `var(--hl-${cell.color})`);
    el.style.removeProperty('--hl-s');
    return;
  }
  el.dataset['hl'] = 'dual';
  el.style.setProperty('--hl-p', `var(--hl-${cell.primary})`);
  el.style.setProperty('--hl-s', `var(--hl-${cell.secondary})`);
}

const HIGHLIGHT_MODE_TOOLTIP =
  'Annotate cells with 8 highlight colors or None to clear a slot. Left/Middle toggle Primary, Right toggles Secondary. Scroll over a cell to rotate Primary (Shift+scroll when scrollbars appear). Use Clear all highlights below to remove all highlights.';
const MAX_DIM = 200;
const ANALYSIS_DEBOUNCE_MS = 120;

type ProbEntry = {probability: number; isEstimated: boolean} | undefined;

function makeEmptyCell(): KnownCell {
  return {isMine: false, openState: OpenState.CLOSED};
}

function makeUnknownViewCell(): ViewCell {
  return {kind: 'unknown'};
}

function cloneViewCell(cell: ViewCell): ViewCell {
  return cell.kind === 'opened'
    ? {kind: 'opened', adjacentMines: cell.adjacentMines}
    : {kind: cell.kind};
}

function viewBrushToCell(brush: ViewBrush): ViewCell {
  if (brush.startsWith('OPEN_')) {
    return {kind: 'opened', adjacentMines: Number(brush.slice(5))};
  }
  switch (brush) {
    case 'FLAG':
      return {kind: 'flag'};
    case 'WALL':
      return {kind: 'wall'};
    case 'MINE':
      return {kind: 'mine'};
    case 'UNKNOWN':
    default:
      return {kind: 'unknown'};
  }
}

function viewCellsEqual(a: ViewCell, b: ViewCell): boolean {
  if (a.kind !== b.kind) return false;
  return (
    a.kind !== 'opened' ||
    (b.kind === 'opened' && a.adjacentMines === b.adjacentMines)
  );
}

/**
 * Checks whether a stashed `Mine Layout` snapshot still satisfies every hard
 * constraint in the current `Visible State` view (dimensions, mine count,
 * walls, exposed mines, and revealed counts). Flags are ignored because they
 * are player marks and never constrain mine placement.
 */
function isSnapshotConsistentWithView(
  snap: KnownBoardState,
  viewCells: readonly ViewCell[],
  viewMineCount: number,
  width: number,
  height: number,
): boolean {
  if (snap.width !== width || snap.height !== height) return false;
  let mines = 0;
  for (let y = 0, idx = 0; y < height; y++) {
    for (let x = 0; x < width; x++, idx++) {
      const s = snap.cellData[idx];
      const v = viewCells[idx];
      if (v.kind === 'wall') {
        if (!s?.isWall) return false;
        continue;
      }
      if (s?.isWall) return false;
      if (s?.isMine) mines++;
      if (v.kind === 'mine') {
        if (!s?.isMine) return false;
      } else if (v.kind === 'opened') {
        if (s?.isMine) return false;
        let adj = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const n = snap.cellData[ny * width + nx];
            if (n && !n.isWall && n.isMine) adj++;
          }
        }
        if (adj !== v.adjacentMines) return false;
      }
    }
  }
  return mines === viewMineCount;
}

/**
 * Copies the current `Visible State` open/flag/exposed-mine presentation onto a
 * consistent `KnownBoardState` while preserving every underlying mine and
 * wall.
 */
function overlayViewOpenStates(
  snap: KnownBoardState,
  viewCells: readonly ViewCell[],
): KnownBoardState {
  const cellData: KnownCell[] = snap.cellData.map((c, idx) => {
    const v = viewCells[idx];
    if (v?.kind === 'wall' || c.isWall) {
      return {isMine: false, isWall: true, openState: OpenState.CLOSED};
    }
    if (v?.kind === 'mine') {
      return {isMine: true, openState: OpenState.OPENED};
    }
    if (v?.kind === 'opened') {
      return {isMine: false, openState: OpenState.OPENED};
    }
    if (v?.kind === 'flag') {
      return {isMine: c.isMine, openState: OpenState.FLAGGED};
    }
    return {isMine: c.isMine, openState: OpenState.CLOSED};
  });
  return {width: snap.width, height: snap.height, cellData};
}

function clampDim(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), MAX_DIM);
}

interface SelectionRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface BoardBuilderCallbacks {
  onMineCountChanged: (mineCount: number) => void;
  onDimensionsChanged: (width: number, height: number) => void;
  onStructuralEdit: () => void;
  onValidityChanged?: (status: ViewValidity) => void;
  onHistoryStateChanged?: () => void;
  getLongPressMs?: () => number;
  hasOpenOverlay: () => boolean;
  getActivePracticeLevel: () => number | undefined;
}

export type BoardBuilderResult =
  | {
      mode: 'BOARD';
      state: KnownBoardState;
      startPos?: Position;
      highlights?: HighlightBoardState;
      dirty: boolean;
    }
  | {
      mode: 'VIEW';
      viewState: ViewBoardState;
      highlights?: HighlightBoardState;
      valid: boolean;
      dirty: boolean;
    };

/**
 * Integrated Board Builder controller that mounts directly onto `index.html`'s
 * shared `#minefield`, `#board_menu`, `#mines_remaining`, and `#board_stats`
 * elements when `body.builder-mode` (`?builder=1`) is active.
 */
export class BoardBuilderController {
  private active = false;
  private mode: BuilderMode = 'BOARD';
  private highlightModeActive = false;
  private dirty = false;
  private width = 9;
  private height = 9;
  private cellData: KnownCell[] = [];
  private viewCells: ViewCell[] = [];
  private highlightCells: EditorHighlightCell[] = [];
  private viewMineCount = 0;
  private viewMinMines = 0;
  private viewMaxMines = 81;
  private viewValid: ViewValidity = 'valid';
  private stashedBoardSnapshot?: {
    state: KnownBoardState;
    startPos?: Position;
  };
  private invalidCellIndices = new Set<number>();
  private invalidWitnessIndices = new Set<number>();
  private invalidMineIndices = new Set<number>();
  private cellConfidence: (MineScribeCellEntry | undefined)[] = [];
  private autoPickImportedMineCount = false;
  private startPos?: Position;

  private autoFloodZeros = true;
  private showProbabilities = false;
  private touchTool: 'pan' | 'edit' | 'select' = 'pan';
  private mobilePickerOpen = false;
  private mobilePickerCellIndex?: number;
  private altProbabilitiesActive = false;

  private readonly boardBindings: Record<MouseSlot, BoardBrush> = {
    left: 'MINE',
    right: 'OPEN',
    middle: 'WALL',
  };
  private readonly viewBindings: Record<MouseSlot, ViewBrush> = {
    left: 'OPEN_1',
    right: 'UNKNOWN',
    middle: 'FLAG',
  };
  private readonly hlBindings: Record<
    MouseSlot,
    HighlightColorIndex | undefined
  > = {
    left: 0, // Red (Primary)
    right: 3, // Green (Secondary)
    middle: 5, // Blue (Alternate Primary)
  };
  private touchHlStamp: EditorHighlightCell = {primary: 0};

  private cellElements: HTMLButtonElement[] = [];
  private focusedIndex = 0;

  private selection?: {x0: number; y0: number; x1: number; y1: number};
  private selectionDrag?: {anchorX: number; anchorY: number};
  private selectionMoveDrag?: {
    startX: number;
    startY: number;
    origSel: {x0: number; y0: number; x1: number; y1: number};
    curDx: number;
    curDy: number;
    moved: boolean;
  };
  private selectionAnchor?: Position;
  private selectionAutoScrollRaf?: number;
  private selectionDragPointer?: {clientX: number; clientY: number};
  private clipboard?: {
    width: number;
    height: number;
    mode: BuilderMode;
    highlightOnly: boolean;
    boardCells?: KnownCell[];
    viewCells?: ViewCell[];
    highlights: EditorHighlightCell[];
    confidence?: (MineScribeCellEntry | undefined)[];
    invalidFlags?: Array<'cell' | 'witness' | 'mine' | undefined>;
    startOffset?: Position;
  };

  private dragState?: {
    slot: MouseSlot;
    brush: AnyBrush;
    erase: boolean;
    hlColor?: HighlightColorIndex;
    hlClear?: boolean;
    hlRole?: 'primary' | 'secondary';
    hlRemove?: boolean;
    changed: boolean;
    lastIndex: number;
  };
  private touchPressState?: {
    idx: number;
    startX: number;
    startY: number;
    timer: ReturnType<typeof setTimeout>;
    longPressFired: boolean;
    isSelectionMenu?: boolean;
  };
  private selectionMenuOpen = false;
  private desktopTool: 'edit' | 'select' = 'edit';
  private hoveredCellIndex?: number;
  private pastePreviewActive = false;
  private pasteGhostEl?: HTMLElement;
  private historySessionId = 0;
  private historyStep = 0;
  private historyMaxStep = 0;

  private analysisTimer?: ReturnType<typeof setTimeout>;
  private analyzingTimer?: ReturnType<typeof setTimeout>;
  private builderWorker?: BuilderWorker;
  private cachedProbs?: ProbEntry[];
  private activeJobId = 0;
  private lastDifficultyScore?: number;
  private requireNoGuess = false;
  private samplingView = false;
  private pendingSampleJobId?: number;
  private pendingSampleCandidate?: {
    state: KnownBoardState;
    startPos?: Position;
  };
  private pendingSampleResolve?: (res: SampleViewBoardResponse) => void;
  private wheelCommitTimer?: ReturnType<typeof setTimeout>;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private abortController?: AbortController;

  private readonly body: HTMLBodyElement;
  private readonly gridEl: HTMLElement;
  private readonly boardStatsEl: HTMLElement;
  private readonly sectionLegendEl: HTMLElement;
  private readonly paletteEl: HTMLElement;
  private readonly modeBoardInput: HTMLInputElement;
  private readonly modeBoardLabelEl: HTMLElement | null;
  private readonly modeViewInput: HTMLInputElement;
  private readonly modeViewLabelEl: HTMLElement | null;
  private readonly modeHighlightBtn: HTMLButtonElement;
  private readonly toolSelectBtn: HTMLButtonElement | null;
  private readonly panelPasteBtn: HTMLButtonElement | null;
  private readonly clearHighlightsBtn: HTMLButtonElement | null;
  private readonly clearConfidenceBtn: HTMLButtonElement | null;
  private readonly minesInput: HTMLInputElement;
  private readonly minesFieldsetEl: HTMLElement | null;
  private readonly autoFloodInput: HTMLInputElement;
  private readonly showProbsInput: HTMLInputElement;
  private readonly requireNoGuessInput: HTMLInputElement | null;
  private readonly mobileToolBtn: HTMLButtonElement;
  private readonly mobilePrimaryBtn: HTMLButtonElement;
  private readonly mobilePickerEl: HTMLElement;
  private readonly selectionBar: HTMLElement;
  private readonly selectionLabel: HTMLElement;
  private readonly selectionFillBtn: HTMLButtonElement | null;
  private readonly selectionFillSecondaryBtn: HTMLButtonElement | null;
  private readonly selectionClearBtn: HTMLButtonElement | null;
  private readonly selectionPasteBtn: HTMLButtonElement | null;
  private readonly selectionMenuEl: HTMLElement | null;
  private readonly selectionMenuHeaderEl: HTMLElement | null;
  private readonly selectionMenuFillBtn: HTMLButtonElement | null;
  private readonly selectionMenuFillSecondaryBtn: HTMLButtonElement | null;
  private readonly selectionMenuClearBtn: HTMLButtonElement | null;
  private readonly selectionMenuPasteBtn: HTMLButtonElement | null;
  private readonly toastEl: HTMLElement;

  constructor(
    private readonly win: Window,
    private readonly callbacks: BoardBuilderCallbacks,
  ) {
    const doc = win.document;
    this.body = doc.body as HTMLBodyElement;
    this.gridEl = doc.getElementById('minefield') as HTMLElement;
    this.boardStatsEl = doc.getElementById('board_stats') as HTMLElement;
    this.sectionLegendEl = doc.querySelector(
      '#builder_mode_section > legend',
    ) as HTMLElement;
    this.paletteEl = doc.getElementById('builder_palette') as HTMLElement;
    this.modeBoardInput = doc.getElementById(
      'builder_mode_board',
    ) as HTMLInputElement;
    this.modeBoardLabelEl = doc.querySelector(
      'label[for="builder_mode_board"]',
    );
    this.modeViewInput = doc.getElementById(
      'builder_mode_view',
    ) as HTMLInputElement;
    this.modeViewLabelEl = doc.querySelector('label[for="builder_mode_view"]');
    this.modeHighlightBtn = doc.getElementById(
      'builder_mode_highlight',
    ) as HTMLButtonElement;
    this.toolSelectBtn = doc.getElementById(
      'builder_tool_select',
    ) as HTMLButtonElement | null;
    this.panelPasteBtn = doc.getElementById(
      'builder_panel_paste',
    ) as HTMLButtonElement | null;
    this.clearHighlightsBtn = doc.getElementById(
      'builder_clear_highlights',
    ) as HTMLButtonElement | null;
    this.clearConfidenceBtn = doc.getElementById(
      'builder_clear_confidence',
    ) as HTMLButtonElement | null;
    this.minesInput = doc.getElementById('mines') as HTMLInputElement;
    this.minesFieldsetEl = this.minesInput.closest('fieldset');
    this.autoFloodInput = doc.getElementById(
      'builder_auto_flood',
    ) as HTMLInputElement;
    this.showProbsInput = doc.getElementById(
      'builder_show_probs',
    ) as HTMLInputElement;
    this.requireNoGuessInput = doc.getElementById(
      'builder_require_no_guess',
    ) as HTMLInputElement | null;
    this.mobileToolBtn = doc.getElementById(
      'mobile_builder_tool',
    ) as HTMLButtonElement;
    this.mobilePrimaryBtn = doc.getElementById(
      'mobile_builder_primary',
    ) as HTMLButtonElement;
    this.mobilePickerEl = doc.getElementById(
      'mobile_builder_picker',
    ) as HTMLElement;
    this.selectionBar = doc.getElementById(
      'builder_selection_bar',
    ) as HTMLElement;
    this.selectionLabel = doc.getElementById(
      'builder_selection_label',
    ) as HTMLElement;
    this.selectionFillBtn = doc.getElementById(
      'builder_sel_fill',
    ) as HTMLButtonElement | null;
    this.selectionFillSecondaryBtn = doc.getElementById(
      'builder_sel_fill_secondary',
    ) as HTMLButtonElement | null;
    this.selectionClearBtn = doc.getElementById(
      'builder_sel_clear',
    ) as HTMLButtonElement | null;
    this.selectionPasteBtn = doc.getElementById(
      'builder_sel_paste',
    ) as HTMLButtonElement | null;
    this.selectionMenuEl = doc.getElementById('builder_selection_menu');
    this.selectionMenuHeaderEl = doc.getElementById('builder_sel_menu_header');
    this.selectionMenuFillBtn = doc.getElementById(
      'builder_sel_menu_fill',
    ) as HTMLButtonElement | null;
    this.selectionMenuFillSecondaryBtn = doc.getElementById(
      'builder_sel_menu_fill_secondary',
    ) as HTMLButtonElement | null;
    this.selectionMenuClearBtn = doc.getElementById(
      'builder_sel_menu_clear',
    ) as HTMLButtonElement | null;
    this.selectionMenuPasteBtn = doc.getElementById(
      'builder_sel_menu_paste',
    ) as HTMLButtonElement | null;
    if (this.selectionMenuEl) {
      const isMac = /mac|iphone|ipad|ipod/i.test(
        win.navigator?.platform || win.navigator?.userAgent || '',
      );
      const prefix = isMac ? '\u2318' : 'Ctrl+';
      for (const el of this.selectionMenuEl.querySelectorAll<HTMLElement>(
        '[data-shortcut]',
      )) {
        const key = el.dataset['shortcut'];
        if (key) el.textContent = `${prefix}${key}`;
      }
    }
    this.toastEl = doc.getElementById('builder_toast') as HTMLElement;
  }

  private getCurrentHistoryState(): Record<string, unknown> {
    const s = this.win.history.state;
    return s && typeof s === 'object'
      ? {...(s as Record<string, unknown>)}
      : {};
  }

  private clampSelection(raw: unknown): SelectionRect | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const r = raw as Partial<SelectionRect>;
    if (
      typeof r.x0 !== 'number' ||
      typeof r.y0 !== 'number' ||
      typeof r.x1 !== 'number' ||
      typeof r.y1 !== 'number' ||
      !Number.isFinite(r.x0) ||
      !Number.isFinite(r.y0) ||
      !Number.isFinite(r.x1) ||
      !Number.isFinite(r.y1)
    ) {
      return undefined;
    }
    const maxX = Math.max(0, this.width - 1);
    const maxY = Math.max(0, this.height - 1);
    const x0 = Math.min(Math.max(Math.trunc(r.x0), 0), maxX);
    const y0 = Math.min(Math.max(Math.trunc(r.y0), 0), maxY);
    const x1 = Math.min(Math.max(Math.trunc(r.x1), x0), maxX);
    const y1 = Math.min(Math.max(Math.trunc(r.y1), y0), maxY);
    return {x0, y0, x1, y1};
  }

  initHistorySession(): void {
    this.historySessionId += 1;
    this.historyStep = 0;
    this.historyMaxStep = 0;
    const state = this.getCurrentHistoryState();
    delete state['builderSelection'];
    state['builderSession'] = this.historySessionId;
    state['builderStep'] = 0;
    this.win.history.replaceState(state, '', this.win.location.href);
    this.callbacks.onHistoryStateChanged?.();
  }

  canUndo(): boolean {
    return this.historyStep > 0;
  }

  undo(): boolean {
    if (this.historyStep <= 0) return false;
    this.win.history.back();
    return true;
  }

  redo(): boolean {
    if (this.historyStep >= this.historyMaxStep) return false;
    this.win.history.forward();
    return true;
  }

  syncHistoryFromPopstate(rawState: unknown): void {
    const state =
      rawState && typeof rawState === 'object'
        ? (rawState as Record<string, unknown>)
        : undefined;
    if (
      state &&
      state['builderSession'] === this.historySessionId &&
      typeof state['builderStep'] === 'number' &&
      Number.isInteger(state['builderStep'])
    ) {
      this.historyStep = Math.max(0, state['builderStep']);
      if (this.historyStep > this.historyMaxStep) {
        this.historyMaxStep = this.historyStep;
      }
    }
    const sel = this.clampSelection(state?.['builderSelection']);
    if (sel) {
      this.setSelection(sel);
    }
    this.callbacks.onHistoryStateChanged?.();
  }

  private stampHistorySelection(sel?: SelectionRect): void {
    const state = this.getCurrentHistoryState();
    if (sel) {
      state['builderSelection'] = {...sel};
    } else {
      delete state['builderSelection'];
    }
    this.win.history.replaceState(state, '', this.win.location.href);
  }

  isActive(): boolean {
    return this.active;
  }

  getMode(): BuilderMode {
    return this.mode;
  }

  isViewValid(): boolean {
    if (this.mode !== 'VIEW') return true;
    this.flushPendingAnalysis();
    return this.viewValid === 'valid';
  }

  getViewValidity(): ViewValidity {
    if (this.mode !== 'VIEW') return 'valid';
    this.flushPendingAnalysis();
    return this.viewValid;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  getStartPos(): Position | undefined {
    return this.startPos ? {...this.startPos} : undefined;
  }

  getDimensions(): {width: number; height: number} {
    return {width: this.width, height: this.height};
  }

  /**
   * Formats the current board as a canonical WASM ASCII spec string. Flags, `S`
   * start cells, and highlights are omitted (not part of the WASM spec
   * format).
   */
  exportAsciiSpec(): string {
    if (this.mode === 'VIEW') {
      const {cells} = this.collectViewSolverCells(false);
      const field = MineField.from_cells(
        new Dimensions(this.width, this.height),
        this.viewMineCount,
        cells,
      );
      try {
        return field.to_spec();
      } finally {
        field.free();
      }
    }
    const rows: string[] = [];
    for (let y = 0; y < this.height; y++) {
      let row = '';
      for (let x = 0; x < this.width; x++) {
        const c = this.cellData[y * this.width + x];
        row += c.isWall ? '#' : c.isMine ? '*' : '.';
      }
      rows.push(row);
    }
    const board = Board.from_spec(rows.join('\n'));
    try {
      return board.to_spec();
    } finally {
      board.free();
    }
  }

  /**
   * Parses a WASM ASCII spec (`Game` with `===`, `MineField`, or `Board`) and
   * loads it into Board Builder without dropping Undo history.
   *
   * Preprocessing exceptions (applied before passing to WASM):
   *
   * - `/` is treated as a newline (`\n`).
   * - Lowercase `f` is replaced with `.` (unopened) and restored as a flag.
   * - `?` is replaced with `.` (unopened) and highlighted Yellow (index 2).
   */
  importAsciiSpec(
    raw: string,
    opts?: {replaceUrl?: boolean},
  ): {ok: true} | {ok: false; error: string} {
    const normalized = raw.replace(/\//g, '\n').trim();
    if (!normalized) {
      return {ok: false, error: 'Paste an ASCII board spec first.'};
    }
    const isMineCountLine = (l: string) =>
      /^\d+\s+mines?$/i.test(l) || /^mines?\s*:\s*\d+$/i.test(l);
    const extractMarkers = (section: string) => {
      const flagCoords: Array<{x: number; y: number}> = [];
      const unknownCoords: Array<{x: number; y: number}> = [];
      let rowIdx = 0;
      const cleaned = section
        .split('\n')
        .map(line => {
          const t = line.trim();
          if (!t || isMineCountLine(t)) return line;
          let out = '';
          for (let x = 0; x < t.length; x++) {
            const ch = t[x];
            if (ch === 'f') {
              flagCoords.push({x, y: rowIdx});
              out += '.';
            } else if (ch === '?') {
              unknownCoords.push({x, y: rowIdx});
              out += '.';
            } else {
              out += ch;
            }
          }
          rowIdx++;
          return out;
        })
        .join('\n');
      return {cleaned, flagCoords, unknownCoords};
    };
    const applyUnknownHighlights = (
      w: number,
      unknownCoords: Array<{x: number; y: number}>,
    ) => {
      if (unknownCoords.length === 0) return;
      for (const {x, y} of unknownCoords) {
        this.highlightCells[y * w + x] = {primary: 2};
      }
      this.updateAllCells();
    };
    const syncUrl = () => {
      if (opts?.replaceUrl) {
        this.win.history.replaceState({}, '', this.buildBuilderUrl());
      } else {
        this.pushUrlState();
      }
    };

    if (normalized.includes('===')) {
      const parts = normalized.split(/\n\s*===+\s*\n/);
      const fieldExtracted =
        parts.length > 1
          ? extractMarkers(parts[1])
          : {cleaned: '', flagCoords: [], unknownCoords: []};
      const cleanedGameSpec =
        parts.length > 1
          ? `${parts[0]}\n===\n${fieldExtracted.cleaned}`
          : normalized;
      let game: Game | undefined;
      try {
        game = Game.from_spec(cleanedGameSpec);
        const dims = game.dimensions();
        const w = dims.width;
        const h = dims.height;
        dims.free();
        const specParts = game.to_spec().split(/\n\s*===+\s*\n/);
        const fieldLines =
          specParts.length > 1
            ? specParts[1]
                .split('\n')
                .map(l => l.trim())
                .filter(l => l.length > 0 && !isMineCountLine(l))
            : [];
        const flagSet = new Set(
          fieldExtracted.flagCoords.map(c => c.y * w + c.x),
        );
        const cellData: KnownCell[] = [];
        for (let y = 0; y < h; y++) {
          const fl = fieldLines[y] ?? '';
          for (let x = 0; x < w; x++) {
            const p = new Point(x, y);
            const isWall = game.is_wall(p);
            const isMine = !isWall && game.is_mine_at(x, y);
            p.free();
            const ch = fl[x] ?? '';
            const isOpened = !isWall && !isMine && /^[0-8]$/.test(ch);
            const isFlag = !isWall && !isOpened && flagSet.has(y * w + x);
            cellData.push({
              isMine,
              isWall: isWall || undefined,
              openState: isOpened
                ? OpenState.OPENED
                : isFlag
                  ? OpenState.FLAGGED
                  : OpenState.CLOSED,
            });
          }
        }
        this.markStructuralEdit();
        this.loadFromState({width: w, height: h, cellData});
        applyUnknownHighlights(w, fieldExtracted.unknownCoords);
        syncUrl();
        return {ok: true};
      } catch (e) {
        return {
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        };
      } finally {
        game?.free();
      }
    }

    const {cleaned, flagCoords, unknownCoords} = extractMarkers(normalized);
    const hasFieldMarkers =
      this.mode === 'VIEW' ||
      /[0-8]/.test(cleaned) ||
      /mines?/i.test(cleaned) ||
      flagCoords.length > 0 ||
      unknownCoords.length > 0;
    if (hasFieldMarkers) {
      let field: MineField | undefined;
      try {
        field = MineField.from_spec(cleaned);
        const dims = field.dimensions();
        const w = dims.width;
        const h = dims.height;
        dims.free();
        const parsedMineCount = field.mine_count();
        const mineCount = parsedMineCount ?? 0;
        this.autoPickImportedMineCount = parsedMineCount === undefined;
        const gridLines = field
          .to_spec()
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.length > 0 && !isMineCountLine(l));
        const flagSet = new Set(flagCoords.map(c => c.y * w + c.x));
        const cells: ViewCell[] = [];
        for (let y = 0; y < h; y++) {
          const line = gridLines[y] ?? '';
          for (let x = 0; x < w; x++) {
            const ch = line[x] ?? '.';
            if (ch === '#') {
              cells.push({kind: 'wall'});
            } else if (ch === '*' || ch === '!') {
              cells.push({kind: 'mine'});
            } else if (ch >= '0' && ch <= '8') {
              cells.push({kind: 'opened', adjacentMines: Number(ch)});
            } else if (flagSet.has(y * w + x)) {
              cells.push({kind: 'flag'});
            } else {
              cells.push({kind: 'unknown'});
            }
          }
        }
        this.markStructuralEdit();
        this.loadFromViewState({width: w, height: h, mineCount, cells});
        applyUnknownHighlights(w, unknownCoords);
        syncUrl();
        return {ok: true};
      } catch (e) {
        return {
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        };
      } finally {
        field?.free();
      }
    }

    let board: Board | undefined;
    try {
      board = Board.from_spec(cleaned);
      const dims = board.dimensions();
      const w = dims.width;
      const h = dims.height;
      dims.free();
      const cellData: KnownCell[] = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = new Point(x, y);
          const isWall = board.is_wall(p);
          const isMine = !isWall && board.is_mine_at(x, y);
          p.free();
          cellData.push({
            isMine,
            isWall: isWall || undefined,
            openState: OpenState.CLOSED,
          });
        }
      }
      this.markStructuralEdit();
      this.loadFromState({width: w, height: h, cellData});
      syncUrl();
      return {ok: true};
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      };
    } finally {
      board?.free();
    }
  }

  getKnownBoardState(): KnownBoardState {
    return {
      width: this.width,
      height: this.height,
      cellData: this.cellData.map(c =>
        c.isWall
          ? {isMine: false, isWall: true, openState: OpenState.CLOSED}
          : {isMine: c.isMine, openState: c.openState ?? OpenState.CLOSED},
      ),
    };
  }

  getViewBoardState(): ViewBoardState {
    return {
      width: this.width,
      height: this.height,
      mineCount: this.viewMineCount,
      cells: this.viewCells.map(cloneViewCell),
    };
  }

  getHighlightBoardState(): HighlightBoardState | undefined {
    const cells = this.highlightCells.map(normalizeHighlightCell);
    if (!cells.some(c => c.kind !== 'none')) {
      return undefined;
    }
    return {width: this.width, height: this.height, cells};
  }

  private hasAnyHighlight(): boolean {
    return this.highlightCells.some(
      c => c.primary !== undefined || c.secondary !== undefined,
    );
  }

  private loadHighlights(highlights?: HighlightBoardState): void {
    const size = this.width * this.height;
    if (
      highlights &&
      highlights.width === this.width &&
      highlights.height === this.height &&
      highlights.cells.length === size
    ) {
      this.highlightCells = highlights.cells.map(editorCellFromHighlight);
    } else {
      this.highlightCells = Array.from({length: size}, () => ({}));
    }
  }

  private resizeHighlightCells(
    oldW: number,
    oldH: number,
    newW: number,
    newH: number,
    offsetX = 0,
    offsetY = 0,
  ): void {
    const next: EditorHighlightCell[] = Array.from(
      {length: newW * newH},
      () => ({}),
    );
    const nextConf: (MineScribeCellEntry | undefined)[] = new Array(
      newW * newH,
    ).fill(undefined);
    const nextInvalid = new Set<number>();
    const nextWitness = new Set<number>();
    const nextMine = new Set<number>();
    const startX = Math.max(0, offsetX);
    const startY = Math.max(0, offsetY);
    const copyW = Math.min(oldW - startX, newW);
    const copyH = Math.min(oldH - startY, newH);
    for (let y = 0; y < copyH; y++) {
      for (let x = 0; x < copyW; x++) {
        const srcIdx = (y + startY) * oldW + (x + startX);
        const dstIdx = y * newW + x;
        const src = this.highlightCells[srcIdx];
        if (src) {
          next[dstIdx] = {...src};
        }
        const conf = this.cellConfidence[srcIdx];
        if (conf) {
          nextConf[dstIdx] = conf;
        }
        if (this.invalidCellIndices.has(srcIdx)) nextInvalid.add(dstIdx);
        if (this.invalidWitnessIndices.has(srcIdx)) nextWitness.add(dstIdx);
        if (this.invalidMineIndices.has(srcIdx)) nextMine.add(dstIdx);
      }
    }
    this.highlightCells = next;
    this.cellConfidence = nextConf;
    this.invalidCellIndices = nextInvalid;
    this.invalidWitnessIndices = nextWitness;
    this.invalidMineIndices = nextMine;
    this.syncConfidenceUi();
  }

  clearAllHighlights(): void {
    if (!this.hasAnyHighlight()) return;
    this.highlightCells = Array.from(
      {length: this.width * this.height},
      () => ({}),
    );
    this.updateAllCells();
    this.pushUrlState();
  }

  activate(
    state: KnownBoardState,
    startPos?: Position,
    highlights?: HighlightBoardState,
  ): void {
    this.active = true;
    this.mode = 'BOARD';
    this.highlightModeActive = false;
    this.dirty = false;
    this.stashedBoardSnapshot = undefined;
    this.viewValid = 'valid';
    this.invalidCellIndices.clear();
    this.invalidWitnessIndices.clear();
    this.invalidMineIndices.clear();
    this.altProbabilitiesActive = false;
    this.autoFloodZeros = this.autoFloodInput.checked;
    this.showProbabilities = this.showProbsInput.checked;
    this.body.classList.add('builder-mode');
    this.gridEl.classList.toggle('paint_touch', this.touchTool !== 'pan');

    this.loadState(state, startPos);
    this.loadHighlights(highlights);
    this.syncModeUi();
    this.bindEvents();
    this.renderPalette();
    this.syncMobileToolbar();
    this.rebuildGrid();
    this.scheduleAnalysis();
  }

  activateView(
    viewState: ViewBoardState,
    highlights?: HighlightBoardState,
    options?: {requireNoGuess?: boolean},
  ): void {
    this.active = true;
    this.mode = 'VIEW';
    this.highlightModeActive = false;
    this.dirty = false;
    this.stashedBoardSnapshot = undefined;
    this.requireNoGuess = Boolean(options?.requireNoGuess);
    if (this.requireNoGuessInput) {
      this.requireNoGuessInput.checked = this.requireNoGuess;
    }
    this.altProbabilitiesActive = false;
    this.autoFloodZeros = this.autoFloodInput.checked;
    this.showProbabilities = this.showProbsInput.checked;
    this.body.classList.add('builder-mode');
    this.gridEl.classList.toggle('paint_touch', this.touchTool !== 'pan');
    this.cellConfidence = [];
    this.syncConfidenceUi();

    this.loadViewState(viewState);
    this.loadHighlights(highlights);
    this.syncModeUi();
    this.bindEvents();
    this.renderPalette();
    this.syncMobileToolbar();
    this.rebuildGrid();
    this.runViewAnalysis();
  }

  deactivate(): BoardBuilderResult {
    const result: BoardBuilderResult =
      this.mode === 'VIEW'
        ? {
            mode: 'VIEW',
            viewState: this.getViewBoardState(),
            highlights: this.getHighlightBoardState(),
            valid: this.viewValid === 'valid',
            dirty: this.dirty,
          }
        : {
            mode: 'BOARD',
            state: this.getKnownBoardState(),
            startPos: this.getStartPos(),
            highlights: this.getHighlightBoardState(),
            dirty: this.dirty,
          };
    this.active = false;
    this.abortController?.abort();
    this.abortController = undefined;
    if (this.analysisTimer !== undefined) {
      clearTimeout(this.analysisTimer);
      this.analysisTimer = undefined;
    }
    if (this.analyzingTimer !== undefined) {
      clearTimeout(this.analyzingTimer);
      this.analyzingTimer = undefined;
    }
    this.builderWorker?.terminate();
    this.builderWorker = undefined;
    this.pendingSampleJobId = undefined;
    this.pendingSampleCandidate = undefined;
    if (this.pendingSampleResolve) {
      const resolve = this.pendingSampleResolve;
      this.pendingSampleResolve = undefined;
      resolve({
        type: 'SAMPLE_VIEW_BOARD',
        jobId: -1,
        phase: 1,
        ok: false,
        reason: 'timeout',
        needsPhase2: false,
      });
    }
    this.samplingView = false;
    this.cachedProbs = undefined;
    this.cellConfidence = [];
    this.syncConfidenceUi();
    if (this.wheelCommitTimer !== undefined) {
      clearTimeout(this.wheelCommitTimer);
      this.wheelCommitTimer = undefined;
    }
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    this.clearTouchPressState();
    this.stopSelectionAutoScroll();
    this.closeMobilePicker();
    this.selection = undefined;
    this.selectionDrag = undefined;
    this.selectionMoveDrag = undefined;
    this.body.classList.remove('builder-selection-dragging');
    this.selectionAnchor = undefined;
    this.dragState = undefined;
    this.altProbabilitiesActive = false;
    this.invalidCellIndices.clear();
    this.invalidWitnessIndices.clear();
    this.invalidMineIndices.clear();
    this.selectionBar.hidden = true;
    this.closeSelectionMenu();
    this.cancelPasteMode();
    this.desktopTool = 'edit';
    this.hoveredCellIndex = undefined;
    this.toolSelectBtn?.setAttribute('aria-pressed', 'false');
    this.toastEl.hidden = true;
    this.gridEl.classList.remove('paint_touch');
    this.body.classList.remove(
      'builder-mode',
      'builder-view-mode',
      'builder-highlight-mode',
      'builder-alt-probs',
      'builder-probs-over-highlights',
      'builder-select-tool',
      'builder-shift-held',
      'builder-selecting',
      'builder-selection-dragging',
      'builder-paste-mode',
      'has-builder-clipboard',
    );
    this.highlightModeActive = false;
    this.stashedBoardSnapshot = undefined;
    this.minesInput.disabled = false;
    this.minesInput.min = '1';
    this.minesInput.max = '999999';
    setTooltip(this.minesFieldsetEl, undefined);
    this.modeBoardInput.disabled = false;
    setTooltip(this.modeBoardLabelEl, BOARD_MODE_NORMAL_LABEL_TOOLTIP);
    this.callbacks.onValidityChanged?.('valid');
    return result;
  }

  loadFromState(
    state: KnownBoardState,
    startPos?: Position,
    highlights?: HighlightBoardState,
  ): void {
    const prevW = this.width;
    const prevH = this.height;
    const prevMode = this.mode;
    this.mode = 'BOARD';
    this.stashedBoardSnapshot = undefined;
    this.invalidCellIndices.clear();
    this.invalidWitnessIndices.clear();
    this.invalidMineIndices.clear();
    this.viewValid = 'valid';
    this.loadState(state, startPos);
    this.loadHighlights(highlights);
    this.syncModeUi();
    if (prevMode !== 'BOARD' && !this.highlightModeActive) {
      this.renderPalette();
    }
    if (this.width !== prevW || this.height !== prevH) {
      this.rebuildGrid();
    } else {
      this.updateAllCells();
    }
    this.scheduleAnalysis();
  }

  loadFromViewState(
    viewState: ViewBoardState,
    highlights?: HighlightBoardState,
    options?: {requireNoGuess?: boolean},
  ): void {
    const prevW = this.width;
    const prevH = this.height;
    const prevMode = this.mode;
    this.mode = 'VIEW';
    this.stashedBoardSnapshot = undefined;
    if (options?.requireNoGuess !== undefined) {
      this.requireNoGuess = options.requireNoGuess;
      if (this.requireNoGuessInput) {
        this.requireNoGuessInput.checked = this.requireNoGuess;
      }
    }
    this.loadViewState(viewState);
    this.loadHighlights(highlights);
    this.syncModeUi();
    if (prevMode !== 'VIEW' && !this.highlightModeActive) {
      this.renderPalette();
    }
    if (this.width !== prevW || this.height !== prevH) {
      this.rebuildGrid();
    } else {
      this.updateAllCells();
    }
    this.runViewAnalysis();
  }

  setHighlightModeActive(active: boolean): void {
    if (this.highlightModeActive === active) return;
    this.highlightModeActive = active;
    this.cancelPasteMode();
    this.clearSelectionState();
    this.syncModeUi();
    this.renderPalette();
    this.updateAllCells();
  }

  setMode(nextMode: BuilderMode): void {
    this.cancelPasteMode();
    if (this.highlightModeActive) {
      this.highlightModeActive = false;
      if (this.mode === nextMode) {
        this.clearSelectionState();
        this.syncModeUi();
        this.renderPalette();
        this.updateAllCells();
        return;
      }
    }
    if (this.mode === nextMode) return;
    if (nextMode === 'VIEW') {
      this.stashedBoardSnapshot = {
        state: {
          width: this.width,
          height: this.height,
          cellData: this.cellData.map(c => ({...c})),
        },
        startPos: this.startPos ? {...this.startPos} : undefined,
      };
      const viewState = this.boardToViewState();
      this.mode = 'VIEW';
      this.loadViewState(viewState);
      this.clearSelectionState();
      this.syncModeUi();
      this.renderPalette();
      this.updateAllCells();
      this.runViewAnalysis();
    } else {
      const snap = this.getStashedBoardSnapshot();
      if (!this.requireNoGuess && snap) {
        this.stashedBoardSnapshot = undefined;
        this.mode = 'BOARD';
        this.invalidCellIndices.clear();
        this.invalidWitnessIndices.clear();
        this.invalidMineIndices.clear();
        this.viewValid = 'valid';
        this.loadState(snap.state, snap.startPos);
        this.clearSelectionState();
        this.syncModeUi();
        this.renderPalette();
        this.updateAllCells();
        this.scheduleAnalysis();
        this.pushUrlState();
        return;
      }
      this.flushPendingAnalysis();
      if (!snap && this.viewValid !== 'valid') {
        this.modeViewInput.checked = true;
        this.modeBoardInput.checked = false;
        this.showToast(
          this.viewValid === 'unknown'
            ? BOARD_MODE_UNKNOWN_TOOLTIP
            : BOARD_MODE_INVALID_TOOLTIP,
        );
        return;
      }
      this.modeViewInput.checked = true;
      this.modeBoardInput.checked = false;
      void this.transitionViewToBoard();
      return;
    }
    this.pushUrlState();
  }

  getRequireNoGuess(): boolean {
    return this.requireNoGuess;
  }

  getStashedBoardSnapshot():
    {state: KnownBoardState; startPos?: Position} | undefined {
    const snap = this.stashedBoardSnapshot;
    if (
      snap &&
      isSnapshotConsistentWithView(
        snap.state,
        this.viewCells,
        this.viewMineCount,
        this.width,
        this.height,
      )
    ) {
      const state = overlayViewOpenStates(snap.state, this.viewCells);
      const startIdx = snap.startPos
        ? snap.startPos.y * this.width + snap.startPos.x
        : -1;
      const startKind =
        startIdx >= 0 ? this.viewCells[startIdx]?.kind : undefined;
      const startPos =
        snap.startPos && startKind !== 'wall' && startKind !== 'mine'
          ? {...snap.startPos}
          : undefined;
      return {state, startPos};
    }
    return undefined;
  }

  formatSampleFailureToast(
    reason: SampleViewBoardResponse['reason'],
    noGuess: boolean,
  ): string {
    if (reason === 'no_guess_impossible') {
      return NO_GUESS_IMPOSSIBLE_MESSAGE;
    }
    if (reason === 'infeasible') {
      return 'No valid board matches this view (inconsistent constraints).';
    }
    return noGuess ? NO_GUESS_TIMEOUT_MESSAGE : BOARD_MODE_UNKNOWN_TOOLTIP;
  }

  sampleCurrentViewBoard(): Promise<SampleViewBoardResponse> {
    if (this.pendingSampleResolve) {
      this.pendingSampleResolve({
        type: 'SAMPLE_VIEW_BOARD',
        jobId: -1,
        phase: 1,
        ok: false,
        reason: 'timeout',
        needsPhase2: false,
      });
      this.pendingSampleResolve = undefined;
    }
    const snap = this.getStashedBoardSnapshot();
    const noGuess = this.requireNoGuess;
    this.samplingView = true;
    this.pendingSampleCandidate = snap;
    return new Promise<SampleViewBoardResponse>(resolve => {
      this.pendingSampleResolve = resolve;
      this.submitSampleViewBoard(1, noGuess, snap?.state, false);
    });
  }

  private submitSampleViewBoard(
    phase: 1 | 2,
    noGuess: boolean,
    candidateState: KnownBoardState | undefined,
    candidateRejectedAsGuess: boolean,
  ): void {
    const worker = this.ensureBuilderWorker();
    const jobId = worker.nextJobId();
    this.pendingSampleJobId = jobId;
    if (phase === 2) {
      this.showToast(
        noGuess
          ? 'Searching for a no-guess board…'
          : 'Searching for a matching board…',
        6000,
      );
    }
    worker.submitSample({
      type: 'SAMPLE_VIEW_BOARD',
      jobId,
      phase,
      width: this.width,
      height: this.height,
      mineCount: this.viewMineCount,
      viewCells: this.viewCells.map(cloneViewCell),
      noGuess,
      candidateState,
      candidateRejectedAsGuess,
    });
  }

  private handleSampleWorkerResponse(msg: SampleViewBoardResponse): void {
    if (!this.active || msg.jobId !== this.pendingSampleJobId) {
      return;
    }
    if (!msg.ok && msg.needsPhase2 && msg.phase === 1) {
      this.submitSampleViewBoard(
        2,
        this.requireNoGuess,
        msg.reusedFallbackFromGuess
          ? undefined
          : this.pendingSampleCandidate?.state,
        Boolean(msg.reusedFallbackFromGuess),
      );
      return;
    }
    this.pendingSampleJobId = undefined;
    this.samplingView = false;
    const resolve = this.pendingSampleResolve;
    this.pendingSampleResolve = undefined;
    resolve?.(msg);
  }

  private async transitionViewToBoard(): Promise<void> {
    if (this.samplingView) return;
    const snap = this.getStashedBoardSnapshot();
    const noGuess = this.requireNoGuess;
    const res = await this.sampleCurrentViewBoard();
    if (!this.active || this.mode !== 'VIEW') return;
    if (!res.ok || !res.state) {
      this.modeViewInput.checked = true;
      this.modeBoardInput.checked = false;
      if (res.reason === 'infeasible' || res.reason === 'no_guess_impossible') {
        if (res.reason === 'infeasible') {
          this.setViewValidity('invalid');
        }
        this.showToast(this.formatSampleFailureToast(res.reason, noGuess));
      } else {
        if (!noGuess) {
          this.setViewValidity('unknown');
          if (!this.boardStatsEl.textContent?.includes('timed out')) {
            this.boardStatsEl.textContent = `${this.boardStatsEl.textContent ?? ''} · Solver timed out`;
          }
        }
        this.showToast(this.formatSampleFailureToast(res.reason, noGuess));
      }
      return;
    }
    this.stashedBoardSnapshot = undefined;
    this.mode = 'BOARD';
    this.invalidCellIndices.clear();
    this.invalidWitnessIndices.clear();
    this.invalidMineIndices.clear();
    this.viewValid = 'valid';
    this.loadState(
      res.state,
      res.reused && snap ? snap.startPos : this.startPos,
    );
    this.clearSelectionState();
    this.syncModeUi();
    this.renderPalette();
    this.updateAllCells();
    this.scheduleAnalysis();
    if (res.reused) {
      this.showToast('Restored original mine layout.');
    } else if (res.reusedFallbackFromGuess) {
      this.showToast(
        'Original mines required a guess; generated a no-guess layout (Ctrl+Z to revert).',
      );
    } else if (noGuess) {
      this.showToast(
        'Generated a matching no-guess mine layout (Ctrl+Z to revert).',
      );
    } else {
      this.showToast('Generated a matching mine layout (Ctrl+Z to revert).');
    }
    this.pushUrlState();
  }

  handleMineCountInput(rawValue: number): void {
    if (this.mode !== 'VIEW') return;
    const fallback = this.viewMineCount;
    const parsed = Number.isFinite(rawValue) ? Math.trunc(rawValue) : fallback;
    const clamped = Math.min(
      Math.max(parsed, this.viewMinMines),
      this.viewMaxMines,
    );
    this.viewMineCount = clamped;
    this.minesInput.value = String(clamped);
    this.markStructuralEdit();
    this.updateAllCells();
    this.pushUrlState();
    this.runViewAnalysis();
  }

  handleReset(): void {
    this.showProbabilities = false;
    this.showProbsInput.checked = false;
    this.cellConfidence = [];
    this.syncConfidenceUi();
    this.highlightCells = Array.from(
      {length: this.width * this.height},
      () => ({}),
    );
    if (this.mode === 'VIEW') {
      this.viewCells = Array.from(
        {length: this.width * this.height},
        makeUnknownViewCell,
      );
      this.viewMineCount = 0;
      this.invalidCellIndices.clear();
      this.invalidWitnessIndices.clear();
      this.invalidMineIndices.clear();
      this.markStructuralEdit();
      this.setSelection(undefined);
      this.runViewAnalysis();
      this.pushUrlState();
      return;
    }
    this.cellData = Array.from(
      {length: this.width * this.height},
      makeEmptyCell,
    );
    this.startPos = undefined;
    this.markStructuralEdit();
    this.setSelection(undefined);
    this.updateAllCells();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  insertEdge(edge: 'top' | 'bottom' | 'left' | 'right'): void {
    const addRow = edge === 'top' || edge === 'bottom';
    const newW = addRow ? this.width : this.width + 1;
    const newH = addRow ? this.height + 1 : this.height;
    if (newW > MAX_DIM || newH > MAX_DIM) {
      this.showToast(`Maximum board size is ${MAX_DIM}×${MAX_DIM}.`);
      return;
    }
    const dx = edge === 'left' ? 1 : 0;
    const dy = edge === 'top' ? 1 : 0;

    // Shift highlights by (dx, dy).
    const nextHl: EditorHighlightCell[] = Array.from(
      {length: newW * newH},
      () => ({}),
    );
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const src = this.highlightCells[y * this.width + x];
        if (src) {
          nextHl[(y + dy) * newW + (x + dx)] = {...src};
        }
      }
    }
    this.highlightCells = nextHl;

    if (this.mode === 'VIEW') {
      const nextView = Array.from({length: newW * newH}, makeUnknownViewCell);
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          nextView[(y + dy) * newW + (x + dx)] = cloneViewCell(
            this.viewCells[y * this.width + x],
          );
        }
      }
      this.width = newW;
      this.height = newH;
      this.viewCells = nextView;
      this.focusedIndex = 0;
      this.clearSelectionState();
      this.callbacks.onDimensionsChanged(this.width, this.height);
      this.markStructuralEdit();
      this.rebuildGrid();
      this.runViewAnalysis();
      this.pushUrlState();
      return;
    }

    const nextCells = Array.from({length: newW * newH}, makeEmptyCell);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        nextCells[(y + dy) * newW + (x + dx)] =
          this.cellData[y * this.width + x];
      }
    }
    this.width = newW;
    this.height = newH;
    this.cellData = nextCells;
    if (this.startPos) {
      this.startPos = {x: this.startPos.x + dx, y: this.startPos.y + dy};
    }
    this.focusedIndex = 0;
    this.clearSelectionState();
    this.callbacks.onDimensionsChanged(this.width, this.height);
    this.markStructuralEdit();
    this.rebuildGrid();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  handleResize(newWidth: number, newHeight: number): void {
    const clampedW = clampDim(newWidth, this.width);
    const clampedH = clampDim(newHeight, this.height);
    if (clampedW === this.width && clampedH === this.height) {
      return;
    }
    const copyW = Math.min(this.width, clampedW);
    const copyH = Math.min(this.height, clampedH);
    this.resizeHighlightCells(this.width, this.height, clampedW, clampedH);
    if (this.mode === 'VIEW') {
      const nextView = Array.from(
        {length: clampedW * clampedH},
        makeUnknownViewCell,
      );
      for (let y = 0; y < copyH; y++) {
        for (let x = 0; x < copyW; x++) {
          nextView[y * clampedW + x] = cloneViewCell(
            this.viewCells[y * this.width + x],
          );
        }
      }
      this.width = clampedW;
      this.height = clampedH;
      this.viewCells = nextView;
      this.focusedIndex = 0;
      this.clearSelectionState();
      this.callbacks.onDimensionsChanged(this.width, this.height);
      this.markStructuralEdit();
      this.rebuildGrid();
      this.runViewAnalysis();
      this.pushUrlState();
      return;
    }
    const nextCells = Array.from({length: clampedW * clampedH}, makeEmptyCell);
    for (let y = 0; y < copyH; y++) {
      for (let x = 0; x < copyW; x++) {
        nextCells[y * clampedW + x] = this.cellData[y * this.width + x];
      }
    }
    this.width = clampedW;
    this.height = clampedH;
    this.cellData = nextCells;
    if (
      this.startPos &&
      (this.startPos.x >= clampedW || this.startPos.y >= clampedH)
    ) {
      this.startPos = undefined;
    }
    this.focusedIndex = 0;
    this.clearSelectionState();
    this.callbacks.onDimensionsChanged(this.width, this.height);
    this.markStructuralEdit();
    this.rebuildGrid();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  buildPlayableUrl(includeViewState: boolean): string {
    if (this.mode === 'VIEW') {
      return this.buildViewPlayableUrl();
    }
    const encoded = encodeBoardState(this.getKnownBoardState());
    const startViewState =
      !includeViewState && this.startPos
        ? encodeStartState(this.width, this.height, this.startPos)
        : undefined;
    const {url} = buildBoardUrl({
      href: this.win.location.href,
      state: includeViewState
        ? encoded
        : {boardId: encoded.boardId, viewState: startViewState},
      accumulatedElapsedTime: 0,
      builderMode: false,
    });
    url.searchParams.delete('v');
    this.applyHighlightParam(url);
    return url.toString();
  }

  buildViewPlayableUrl(): string {
    const url = new URL(this.win.location.href);
    url.searchParams.delete('b');
    url.searchParams.delete('s');
    url.searchParams.delete('t');
    url.searchParams.delete('start');
    url.searchParams.delete('builder');
    url.searchParams.delete('m');
    url.searchParams.set('v', encodeView(this.getViewBoardState()));
    syncCriteriaUrlParam(url, {noGuess: this.requireNoGuess});
    this.applyHighlightParam(url);
    syncPracticeUrlParam(url, this.callbacks.getActivePracticeLevel());
    return url.toString();
  }

  buildBuilderUrl(): string {
    if (this.mode === 'VIEW') {
      const url = new URL(this.buildViewPlayableUrl());
      url.searchParams.delete('practice');
      url.searchParams.delete('builder');
      url.searchParams.set('m', 'b');
      return url.toString();
    }
    const boardState = this.getKnownBoardState();
    if (this.startPos) {
      boardState.startPos = this.startPos;
    }
    const encoded = encodeBoardState(boardState);
    const {url} = buildBoardUrl({
      href: this.win.location.href,
      state: encoded,
      accumulatedElapsedTime: 0,
      activePracticeLevel: this.callbacks.getActivePracticeLevel(),
      builderMode: true,
    });
    url.searchParams.delete('v');
    this.applyHighlightParam(url);
    return url.toString();
  }

  private applyHighlightParam(url: URL): void {
    const hlState = this.getHighlightBoardState();
    const encodedHl = hlState ? encodeHighlights(hlState) : undefined;
    if (encodedHl) {
      url.searchParams.set('h', encodedHl);
    } else {
      url.searchParams.delete('h');
    }
  }

  showToast(message: string, durationMs = 2000): void {
    this.toastEl.classList.remove('builder_toast_error');
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
      this.toastTimer = undefined;
    }, durationMs);
  }

  showPersistentError(message: string): void {
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    this.toastEl.innerHTML = '';
    const text = this.win.document.createElement('span');
    text.textContent = message;
    const closeBtn = this.win.document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'builder_toast_close';
    closeBtn.setAttribute('aria-label', 'Dismiss error');
    closeBtn.addEventListener('click', () => {
      this.toastEl.hidden = true;
      this.toastEl.classList.remove('builder_toast_error');
    });
    this.toastEl.append(text, closeBtn);
    this.toastEl.classList.add('builder_toast_error');
    this.toastEl.hidden = false;
  }

  private markStructuralEdit(): void {
    if (
      this.mode === 'VIEW' &&
      this.stashedBoardSnapshot &&
      !isSnapshotConsistentWithView(
        this.stashedBoardSnapshot.state,
        this.viewCells,
        this.viewMineCount,
        this.width,
        this.height,
      )
    ) {
      this.stashedBoardSnapshot = undefined;
    }
    if (this.mode === 'VIEW') {
      this.updateModeTooltips();
    }
    if (!this.dirty) {
      this.dirty = true;
      this.callbacks.onStructuralEdit();
    }
  }

  private updateModeTooltips(): void {
    const isView = this.mode === 'VIEW';
    const hasConsistentSnap = isView && Boolean(this.getStashedBoardSnapshot());
    const disabledBoard =
      isView && !hasConsistentSnap && this.viewValid !== 'valid';
    this.modeBoardInput.disabled = disabledBoard;
    setTooltip(
      this.modeBoardLabelEl,
      disabledBoard
        ? this.viewValid === 'unknown'
          ? BOARD_MODE_UNKNOWN_TOOLTIP
          : BOARD_MODE_INVALID_TOOLTIP
        : isView
          ? this.requireNoGuess
            ? hasConsistentSnap
              ? 'Switch to Mine Layout (reuses original mines if no-guess, otherwise generates a no-guess layout)'
              : 'Generate a no-guess mine layout matching this visible state'
            : hasConsistentSnap
              ? 'Return to Mine Layout (restores your original mines)'
              : 'Generate a random mine layout matching this visible state'
          : BOARD_MODE_NORMAL_LABEL_TOOLTIP,
    );
    setTooltip(
      this.modeViewLabelEl,
      isView
        ? 'Recreate a mid-game position where mine locations are not yet known'
        : 'Switch to visible numbers only (original mines are preserved until you edit)',
    );
  }

  private loadState(state: KnownBoardState, startPos?: Position): void {
    this.width = clampDim(state.width, 9);
    this.height = clampDim(state.height, 9);
    this.cellConfidence = [];
    this.syncConfidenceUi();
    this.cellData = state.cellData.map(c =>
      c.isWall
        ? {isMine: false, isWall: true, openState: OpenState.CLOSED}
        : {isMine: c.isMine, openState: c.openState ?? OpenState.CLOSED},
    );
    this.startPos =
      startPos &&
      startPos.x >= 0 &&
      startPos.x < this.width &&
      startPos.y >= 0 &&
      startPos.y < this.height
        ? {x: startPos.x, y: startPos.y}
        : undefined;
    this.focusedIndex = 0;
    this.callbacks.onDimensionsChanged(this.width, this.height);
  }

  private syncModeUi(): void {
    const isView = this.mode === 'VIEW';
    const isHl = this.highlightModeActive;
    this.body.classList.toggle('builder-view-mode', isView);
    this.body.classList.toggle('builder-highlight-mode', isHl);
    this.modeBoardInput.checked = !isView;
    this.modeViewInput.checked = isView;
    this.modeHighlightBtn.setAttribute('aria-pressed', String(isHl));
    this.updateModeTooltips();
    this.paletteEl.classList.toggle('view_mode', !isHl && isView);
    this.paletteEl.classList.toggle('highlight_mode', isHl);
    this.minesInput.disabled = isHl || !isView;
    setTooltip(
      this.minesFieldsetEl,
      isHl
        ? 'Switch back to Visible State to adjust mine count.'
        : isView
          ? MINES_VIEW_MODE_TOOLTIP
          : MINES_BOARD_MODE_TOOLTIP,
    );
    if (!isView) {
      this.minesInput.min = '1';
      this.minesInput.max = '999999';
      this.callbacks.onValidityChanged?.('valid');
    }
    const tip = isHl
      ? HIGHLIGHT_MODE_TOOLTIP
      : isView
        ? VIEW_MODE_TOOLTIP
        : BOARD_MODE_TOOLTIP;
    setTooltip(this.sectionLegendEl, tip);
    setTooltip(this.paletteEl, tip);
  }

  private flushPendingAnalysis(): void {
    if (this.analysisTimer !== undefined) {
      clearTimeout(this.analysisTimer);
      this.analysisTimer = undefined;
      if (this.mode === 'VIEW') {
        this.runViewAnalysis();
      } else {
        this.runAnalysis();
      }
    }
  }

  private setViewValidity(status: ViewValidity): void {
    this.viewValid = status;
    this.updateModeTooltips();
    this.callbacks.onValidityChanged?.(this.mode === 'VIEW' ? status : 'valid');
  }

  private loadViewState(viewState: ViewBoardState): void {
    this.width = clampDim(viewState.width, 9);
    this.height = clampDim(viewState.height, 9);
    this.cellConfidence = [];
    this.syncConfidenceUi();
    const size = this.width * this.height;
    this.viewCells = Array.from({length: size}, (_, i) =>
      viewState.cells[i]
        ? cloneViewCell(viewState.cells[i])
        : {kind: 'unknown'},
    );
    this.viewMineCount = Math.max(0, Math.trunc(viewState.mineCount || 0));
    this.viewMinMines = 0;
    this.viewMaxMines = size;
    this.invalidCellIndices.clear();
    this.invalidWitnessIndices.clear();
    this.invalidMineIndices.clear();
    this.focusedIndex = 0;
    this.callbacks.onDimensionsChanged(this.width, this.height);
  }

  private boardToViewState(): ViewBoardState {
    let mineCount = 0;
    const cells: ViewCell[] = [];
    for (let y = 0, idx = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, idx++) {
        const c = this.cellData[idx];
        if (c.isWall) {
          cells.push({kind: 'wall'});
        } else {
          if (c.isMine) mineCount++;
          if (c.openState === OpenState.OPENED) {
            if (c.isMine) {
              cells.push({kind: 'mine'});
            } else {
              cells.push({
                kind: 'opened',
                adjacentMines: this.countAdjacentMines(x, y),
              });
            }
          } else if (c.openState === OpenState.FLAGGED) {
            cells.push({kind: 'flag'});
          } else {
            cells.push({kind: 'unknown'});
          }
        }
      }
    }
    return {width: this.width, height: this.height, mineCount, cells};
  }

  private bindEvents(): void {
    this.abortController?.abort();
    const ac = new AbortController();
    this.abortController = ac;
    const opts = {signal: ac.signal};
    const doc = this.win.document;

    this.modeBoardInput.addEventListener(
      'change',
      () => {
        if (this.modeBoardInput.checked) this.setMode('BOARD');
      },
      opts,
    );
    this.modeViewInput.addEventListener(
      'change',
      () => {
        if (this.modeViewInput.checked) this.setMode('VIEW');
      },
      opts,
    );
    this.modeHighlightBtn.addEventListener(
      'click',
      () => {
        this.setHighlightModeActive(!this.highlightModeActive);
      },
      opts,
    );
    this.toolSelectBtn?.addEventListener(
      'click',
      () => {
        this.setDesktopTool(this.desktopTool === 'select' ? 'edit' : 'select');
      },
      opts,
    );
    this.paletteEl.addEventListener(
      'pointerdown',
      e => {
        if (
          this.desktopTool === 'select' &&
          e.target instanceof HTMLElement &&
          e.target.closest('.builder_brush')
        ) {
          this.setDesktopTool('edit');
        }
      },
      opts,
    );
    this.panelPasteBtn?.addEventListener(
      'click',
      () => {
        if (!this.clipboard) return;
        if (this.selection) {
          this.pasteClipboard();
        } else if (this.pastePreviewActive) {
          this.cancelPasteMode();
        } else {
          this.enterPasteMode();
        }
      },
      opts,
    );
    this.clearHighlightsBtn?.addEventListener(
      'click',
      () => this.clearAllHighlights(),
      opts,
    );
    this.clearConfidenceBtn?.addEventListener(
      'click',
      () => this.clearConfidenceData(),
      opts,
    );
    this.autoFloodInput.addEventListener(
      'change',
      () => {
        this.autoFloodZeros = this.autoFloodInput.checked;
      },
      opts,
    );
    this.showProbsInput.addEventListener(
      'change',
      () => {
        this.showProbabilities = this.showProbsInput.checked;
        this.updateAllCells();
        if (this.showProbabilities) {
          if (this.mode === 'VIEW') {
            this.runViewAnalysis();
          } else {
            this.runAnalysis();
          }
        }
      },
      opts,
    );
    this.requireNoGuessInput?.addEventListener(
      'change',
      () => {
        this.requireNoGuess = this.requireNoGuessInput!.checked;
        this.updateModeTooltips();
        this.pushUrlState();
      },
      opts,
    );
    this.mobileToolBtn.addEventListener(
      'click',
      () => {
        const next =
          this.touchTool === 'pan'
            ? 'edit'
            : this.touchTool === 'edit'
              ? 'select'
              : 'pan';
        this.setTouchTool(next);
      },
      opts,
    );
    this.mobilePrimaryBtn.addEventListener(
      'click',
      e => {
        e.stopPropagation();
        this.toggleMobilePicker();
      },
      opts,
    );
    doc.addEventListener(
      'pointerdown',
      e => {
        if (!this.mobilePickerOpen) return;
        const target = e.target as Node | null;
        if (
          target &&
          (this.mobilePickerEl.contains(target) ||
            this.mobilePrimaryBtn.contains(target))
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        this.closeMobilePicker();
      },
      {capture: true, signal: ac.signal},
    );

    this.gridEl.addEventListener('wheel', e => this.handleGridWheel(e), {
      passive: false,
      signal: ac.signal,
    });
    this.paletteEl.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        const dir = e.deltaY >= 0 ? 1 : -1;
        if (this.highlightModeActive) {
          const curPos =
            this.hlBindings.left === undefined ? 0 : this.hlBindings.left + 1;
          const nextPos = (curPos + dir + 9) % 9;
          this.hlBindings.left =
            nextPos === 0 ? undefined : ((nextPos - 1) as HighlightColorIndex);
        } else if (this.mode === 'VIEW') {
          const cur = VIEW_BRUSHES.findIndex(
            b => b.id === this.viewBindings.left,
          );
          const next = (cur + dir + VIEW_BRUSHES.length) % VIEW_BRUSHES.length;
          this.viewBindings.left = VIEW_BRUSHES[next].id;
        } else {
          const cur = BOARD_BRUSHES.findIndex(
            b => b.id === this.boardBindings.left,
          );
          const next =
            (cur + dir + BOARD_BRUSHES.length) % BOARD_BRUSHES.length;
          this.boardBindings.left = BOARD_BRUSHES[next].id;
        }
        this.renderPalette();
      },
      {passive: false, signal: ac.signal},
    );

    doc
      .getElementById('builder_sel_fill')
      ?.addEventListener('click', () => this.fillSelection('primary'), opts);
    doc
      .getElementById('builder_sel_fill_secondary')
      ?.addEventListener('click', () => this.fillSelection('secondary'), opts);
    doc
      .getElementById('builder_sel_cut')
      ?.addEventListener('click', () => this.cutSelection(), opts);
    doc
      .getElementById('builder_sel_copy')
      ?.addEventListener('click', () => this.copySelection(), opts);
    doc
      .getElementById('builder_sel_paste')
      ?.addEventListener('click', () => this.pasteClipboard(), opts);
    doc
      .getElementById('builder_sel_clear')
      ?.addEventListener('click', () => this.clearSelectionCells(), opts);
    doc
      .getElementById('builder_sel_crop')
      ?.addEventListener('click', () => this.cropToSelection(), opts);
    doc
      .getElementById('builder_sel_deselect')
      ?.addEventListener('click', () => this.setSelection(undefined), opts);

    const bindMenuAction = (id: string, action: () => void) => {
      doc.getElementById(id)?.addEventListener(
        'click',
        () => {
          this.closeSelectionMenu();
          action();
        },
        opts,
      );
    };
    bindMenuAction('builder_sel_menu_fill', () =>
      this.fillSelection('primary'),
    );
    bindMenuAction('builder_sel_menu_fill_secondary', () =>
      this.fillSelection('secondary'),
    );
    bindMenuAction('builder_sel_menu_clear', () => this.clearSelectionCells());
    bindMenuAction('builder_sel_menu_cut', () => this.cutSelection());
    bindMenuAction('builder_sel_menu_copy', () => this.copySelection());
    bindMenuAction('builder_sel_menu_paste', () => this.pasteClipboard());
    bindMenuAction('builder_sel_menu_crop', () => this.cropToSelection());
    bindMenuAction('builder_sel_menu_deselect', () =>
      this.setSelection(undefined),
    );
    doc.addEventListener(
      'pointerdown',
      e => {
        if (!this.selectionMenuOpen) return;
        const target = e.target as Node | null;
        if (target && this.selectionMenuEl?.contains(target)) return;
        e.preventDefault();
        e.stopPropagation();
        this.closeSelectionMenu();
      },
      {capture: true, signal: ac.signal},
    );
    this.win.addEventListener('resize', () => this.closeSelectionMenu(), opts);
    this.win.addEventListener('scroll', () => this.closeSelectionMenu(), {
      capture: true,
      signal: ac.signal,
    });

    this.gridEl.addEventListener(
      'pointerdown',
      e => this.handleGridPointerDown(e),
      opts,
    );
    this.gridEl.addEventListener(
      'pointerleave',
      () => {
        this.hoveredCellIndex = undefined;
        if (this.pasteGhostEl) {
          this.pasteGhostEl.hidden = true;
        }
      },
      opts,
    );
    this.win.addEventListener(
      'pointermove',
      e => this.handleGridPointerMove(e),
      opts,
    );
    this.win.addEventListener('pointerup', () => this.finishDrag(), opts);
    this.win.addEventListener('pointercancel', () => this.finishDrag(), opts);
    this.gridEl.addEventListener(
      'auxclick',
      e => {
        if (e.button === 1) e.preventDefault();
      },
      opts,
    );
    this.gridEl.addEventListener(
      'contextmenu',
      e => {
        if (this.touchPressState || this.isTouchControlsActive()) {
          e.preventDefault();
        }
        if (this.pastePreviewActive) {
          e.preventDefault();
          this.cancelPasteMode();
          return;
        }
        const idx = this.getCellIndexFromTarget(e.target);
        if (idx >= 0 && this.isIndexInsideSelection(idx)) {
          e.preventDefault();
          this.openSelectionMenuAt(e.clientX, e.clientY);
        }
      },
      opts,
    );
    this.gridEl.addEventListener(
      'keydown',
      e => this.handleGridKeyDown(e),
      opts,
    );
    this.win.addEventListener(
      'keydown',
      e => {
        if (e.key === 'Shift') {
          this.body.classList.add('builder-shift-held');
        }
        this.handleGlobalKeyDown(e);
      },
      opts,
    );
    this.win.addEventListener(
      'keyup',
      e => {
        if (e.key === 'Shift') {
          this.body.classList.remove('builder-shift-held');
        }
        if (e.key === 'Alt' && this.altProbabilitiesActive) {
          this.setAltProbabilitiesActive(false);
        }
      },
      opts,
    );
    this.win.addEventListener(
      'blur',
      () => {
        this.finishDrag();
        this.closeSelectionMenu();
        this.cancelPasteMode();
        this.body.classList.remove('builder-shift-held');
        if (this.altProbabilitiesActive) {
          this.setAltProbabilitiesActive(false);
        }
      },
      opts,
    );
  }

  private setDesktopTool(tool: 'edit' | 'select'): void {
    this.desktopTool = tool;
    this.cancelPasteMode();
    const isSelect = tool === 'select';
    this.toolSelectBtn?.setAttribute('aria-pressed', String(isSelect));
    this.body.classList.toggle('builder-select-tool', isSelect);
    if (isSelect && this.touchTool !== 'select') {
      this.touchTool = 'select';
      this.gridEl.classList.add('paint_touch');
      this.syncMobileToolbar();
    } else if (!isSelect && this.touchTool === 'select') {
      this.touchTool = 'pan';
      this.gridEl.classList.remove('paint_touch');
      this.syncMobileToolbar();
    }
  }

  private syncClipboardUi(): void {
    const hasClip = !!this.clipboard;
    this.body.classList.toggle('has-builder-clipboard', hasClip);
    if (this.selectionPasteBtn) {
      this.selectionPasteBtn.disabled = !hasClip;
    }
    if (this.selectionMenuPasteBtn) {
      this.selectionMenuPasteBtn.disabled = !hasClip;
    }
    if (this.panelPasteBtn && this.clipboard) {
      const {width, height} = this.clipboard;
      setTooltip(
        this.panelPasteBtn,
        `Click to place ${width}\u00d7${height} copied cells on the board (or press Ctrl/Cmd+V)`,
      );
    }
  }

  private enterPasteMode(): void {
    if (!this.clipboard) return;
    this.closeSelectionMenu();
    this.closeMobilePicker();
    this.pastePreviewActive = true;
    this.body.classList.add('builder-paste-mode');
    this.buildPasteGhost();
    if (this.hoveredCellIndex !== undefined) {
      this.updatePasteGhostPosition(this.hoveredCellIndex);
    }
  }

  private cancelPasteMode(): void {
    this.pastePreviewActive = false;
    this.body.classList.remove('builder-paste-mode');
    if (this.pasteGhostEl) {
      this.pasteGhostEl.remove();
      this.pasteGhostEl = undefined;
    }
  }

  private buildPasteGhost(): void {
    const clip = this.clipboard;
    if (!clip) return;
    this.pasteGhostEl?.remove();
    const doc = this.win.document;
    const ghost = doc.createElement('div');
    ghost.className = 'builder_paste_ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.setProperty('--ghost-cols', String(clip.width));
    ghost.hidden = true;

    for (let dy = 0; dy < clip.height; dy++) {
      for (let dx = 0; dx < clip.width; dx++) {
        const i = dy * clip.width + dx;
        const cellEl = doc.createElement('div');
        cellEl.className = 'cell';
        const hl = clip.highlights[i];
        if (hl?.primary !== undefined || hl?.secondary !== undefined) {
          this.applyHighlightStyles(cellEl, hl);
        }
        if (!clip.highlightOnly) {
          if (this.mode === 'VIEW' && clip.viewCells) {
            const vc = clip.viewCells[i];
            if (vc.kind === 'wall') {
              cellEl.classList.add('wall');
            } else if (vc.kind === 'mine') {
              cellEl.classList.add('closed', 'mine');
            } else if (vc.kind === 'flag') {
              cellEl.classList.add('closed', 'flag');
            } else if (vc.kind === 'opened') {
              cellEl.classList.add('open', `n${vc.adjacentMines}`);
              if (vc.adjacentMines > 0) {
                cellEl.textContent = String(vc.adjacentMines);
              }
            } else {
              cellEl.classList.add('closed');
            }
          } else if (this.mode === 'BOARD' && clip.boardCells) {
            const bc = clip.boardCells[i];
            if (bc.isWall) {
              cellEl.classList.add('wall');
            } else {
              if (bc.isMine) cellEl.classList.add('mine');
              if (bc.openState === OpenState.FLAGGED) {
                cellEl.classList.add('closed', 'flag');
              } else if (bc.openState === OpenState.OPENED) {
                cellEl.classList.add('open');
              } else {
                cellEl.classList.add('closed');
              }
              if (
                clip.startOffset &&
                clip.startOffset.x === dx &&
                clip.startOffset.y === dy
              ) {
                cellEl.classList.add('start_hint');
              }
            }
          }
        } else {
          cellEl.classList.add('closed');
        }
        ghost.appendChild(cellEl);
      }
    }
    this.body.appendChild(ghost);
    this.pasteGhostEl = ghost;
  }

  private updatePasteGhostPosition(idx: number): void {
    const clip = this.clipboard;
    const ghost = this.pasteGhostEl;
    if (!this.pastePreviewActive || !clip || !ghost) return;
    const cellEl = this.cellElements[idx];
    if (!cellEl) {
      ghost.hidden = true;
      return;
    }
    const ax = idx % this.width;
    const ay = Math.floor(idx / this.width);
    const rect = cellEl.getBoundingClientRect();
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.setProperty('--ghost-cell', `${rect.width}px`);
    ghost.classList.toggle(
      'expands_board',
      ax + clip.width > this.width || ay + clip.height > this.height,
    );
    ghost.hidden = false;
  }

  private applyHighlightStyles(el: HTMLElement, hl: EditorHighlightCell): void {
    const norm = normalizeHighlightCell(hl);
    if (norm.kind === 'single') {
      el.dataset['hl'] = String(norm.color);
      el.style.setProperty('--hl-p', `var(--hl-${norm.color})`);
      el.style.setProperty('--hl-bg', `var(--hl-${norm.color})`);
    } else if (norm.kind === 'dual') {
      el.dataset['hl'] = `${norm.primary},${norm.secondary}`;
      el.style.setProperty('--hl-p', `var(--hl-${norm.primary})`);
      el.style.setProperty('--hl-s', `var(--hl-${norm.secondary})`);
      el.style.setProperty(
        '--hl-bg',
        `linear-gradient(135deg, var(--hl-${norm.primary}) 50%, var(--hl-${norm.secondary}) 50%)`,
      );
    }
  }

  private setTouchTool(tool: 'pan' | 'edit' | 'select'): void {
    this.touchTool = tool;
    const isSelect = tool === 'select';
    if (isSelect) {
      this.cancelPasteMode();
    }
    this.desktopTool = isSelect ? 'select' : 'edit';
    this.toolSelectBtn?.setAttribute('aria-pressed', String(isSelect));
    this.body.classList.toggle('builder-select-tool', isSelect);
    this.gridEl.classList.toggle('paint_touch', tool !== 'pan');
    this.syncMobileToolbar();
  }

  private isTouchControlsActive(): boolean {
    return this.body.classList.contains('mobile_controls');
  }

  private clearTouchPressState(): void {
    if (this.touchPressState) {
      clearTimeout(this.touchPressState.timer);
      this.touchPressState = undefined;
    }
  }

  private closeMobilePicker(): void {
    const prevIdx = this.mobilePickerCellIndex;
    this.mobilePickerOpen = false;
    this.mobilePickerCellIndex = undefined;
    if (prevIdx !== undefined) {
      this.cellElements[prevIdx]?.classList.remove('picker_target');
    }
    this.mobilePickerEl.hidden = true;
    this.mobilePrimaryBtn.setAttribute('aria-expanded', 'false');
  }

  private openMobilePickerForCell(idx: number): void {
    const prevIdx = this.mobilePickerCellIndex;
    if (prevIdx !== undefined && prevIdx !== idx) {
      this.cellElements[prevIdx]?.classList.remove('picker_target');
    }
    this.mobilePickerOpen = true;
    this.mobilePickerCellIndex = idx;
    this.mobilePrimaryBtn.setAttribute('aria-expanded', 'false');
    this.cellElements[idx]?.classList.add('picker_target');
    this.renderMobilePicker();
    this.mobilePickerEl.hidden = false;
  }

  private toggleMobilePicker(): void {
    if (this.mobilePickerOpen && this.mobilePickerCellIndex === undefined) {
      this.closeMobilePicker();
      return;
    }
    const prevIdx = this.mobilePickerCellIndex;
    if (prevIdx !== undefined) {
      this.cellElements[prevIdx]?.classList.remove('picker_target');
    }
    this.mobilePickerOpen = true;
    this.mobilePickerCellIndex = undefined;
    this.mobilePrimaryBtn.setAttribute('aria-expanded', 'true');
    this.renderMobilePicker();
    this.mobilePickerEl.hidden = false;
  }

  private getBrushSpec(id: AnyBrush): BrushSpec {
    const list: BrushSpec[] =
      this.mode === 'VIEW' ? VIEW_BRUSHES : BOARD_BRUSHES;
    return list.find(b => b.id === id) ?? list[0];
  }

  private buildSwatchElement(brush: BrushSpec): HTMLElement {
    const doc = this.win.document;
    const swatch = doc.createElement('span');
    swatch.className = `builder_brush_swatch ${brush.swatchClass}`;
    if (brush.icon) {
      const img = doc.createElement('img');
      img.src = brush.icon;
      img.alt = '';
      swatch.appendChild(img);
    } else if (brush.text) {
      swatch.textContent = brush.text;
    }
    return swatch;
  }

  private buildHighlightSwatchElement(cell: HighlightCell): HTMLElement {
    const swatch = this.win.document.createElement('span');
    swatch.className = 'builder_brush_swatch hl_swatch';
    if (cell.kind === 'none') {
      swatch.classList.add('hl_none');
    } else if (cell.kind === 'single') {
      swatch.classList.add('hl_single');
      swatch.style.setProperty('--hl-p', `var(--hl-${cell.color})`);
    } else {
      swatch.classList.add('hl_dual');
      swatch.style.setProperty('--hl-p', `var(--hl-${cell.primary})`);
      swatch.style.setProperty('--hl-s', `var(--hl-${cell.secondary})`);
    }
    return swatch;
  }

  private formatHighlightLabel(cell: HighlightCell): string {
    if (cell.kind === 'none') return 'None';
    if (cell.kind === 'single') return HIGHLIGHT_COLORS[cell.color].name;
    return `${HIGHLIGHT_COLORS[cell.primary].name} / ${HIGHLIGHT_COLORS[cell.secondary].name}`;
  }

  private syncMobileToolbar(): void {
    this.mobileToolBtn.textContent =
      this.touchTool === 'edit'
        ? 'Edit'
        : this.touchTool === 'select'
          ? 'Select'
          : 'Pan';

    if (this.highlightModeActive) {
      const normalized = normalizeHighlightCell(this.touchHlStamp);
      this.mobilePrimaryBtn.replaceChildren(
        this.buildHighlightSwatchElement(normalized),
        this.win.document.createTextNode('Tap'),
      );
      this.mobilePrimaryBtn.setAttribute(
        'aria-label',
        `Tap highlight: ${this.formatHighlightLabel(normalized)}`,
      );
    } else {
      const leftId: AnyBrush =
        this.mode === 'VIEW' ? this.viewBindings.left : this.boardBindings.left;
      const leftSpec = this.getBrushSpec(leftId);

      this.mobilePrimaryBtn.replaceChildren(
        this.buildSwatchElement(leftSpec),
        this.win.document.createTextNode('Tap'),
      );
      this.mobilePrimaryBtn.setAttribute(
        'aria-label',
        `Tap element: ${leftSpec.label}`,
      );
    }

    if (this.mobilePickerOpen) {
      this.renderMobilePicker();
    }
    this.syncSelectionBar();
  }

  private syncSelectionBar(): void {
    const doc = this.win.document;
    const makeFillLabel = (text = 'Fill') => {
      const span = doc.createElement('span');
      span.className = 'builder_sel_label';
      span.textContent = text;
      return span;
    };
    const makeMenuText = (text: string) => {
      const span = doc.createElement('span');
      span.className = 'builder_sel_menu_text';
      span.textContent = text;
      return span;
    };

    if (this.highlightModeActive) {
      const primaryColor = this.isTouchControlsActive()
        ? this.touchHlStamp.primary
        : this.hlBindings.left;
      const secondaryColor = this.hlBindings.right;
      const primaryCell: HighlightCell =
        primaryColor !== undefined
          ? {kind: 'single', color: primaryColor}
          : {kind: 'none'};
      const secondaryCell: HighlightCell =
        secondaryColor !== undefined
          ? {kind: 'single', color: secondaryColor}
          : {kind: 'none'};
      const primaryNorm = this.isTouchControlsActive()
        ? normalizeHighlightCell(this.touchHlStamp)
        : primaryCell;
      const primaryMenuText = this.isTouchControlsActive()
        ? `Fill (${this.formatHighlightLabel(primaryNorm)})`
        : primaryColor !== undefined
          ? `Fill with ${HIGHLIGHT_COLORS[primaryColor].name}`
          : 'Clear primary highlight';
      if (this.selectionFillBtn) {
        const label = this.isTouchControlsActive()
          ? `Fill selection with highlight: ${this.formatHighlightLabel(primaryNorm)}`
          : primaryColor !== undefined
            ? `Fill selection with primary highlight: ${HIGHLIGHT_COLORS[primaryColor].name}`
            : 'Clear primary highlight in selection';
        this.selectionFillBtn.replaceChildren(
          this.buildHighlightSwatchElement(primaryNorm),
          makeFillLabel(),
        );
        setTooltip(this.selectionFillBtn, label);
        this.selectionFillBtn.setAttribute('aria-label', label);
      }
      if (this.selectionMenuFillBtn) {
        this.selectionMenuFillBtn.replaceChildren(
          this.buildHighlightSwatchElement(primaryNorm),
          makeMenuText(primaryMenuText),
        );
      }
      const secondaryMenuText =
        secondaryColor !== undefined
          ? `Fill with ${HIGHLIGHT_COLORS[secondaryColor].name}`
          : 'Clear secondary highlight';
      if (this.selectionFillSecondaryBtn) {
        const label =
          secondaryColor !== undefined
            ? `Fill selection with secondary highlight: ${HIGHLIGHT_COLORS[secondaryColor].name}`
            : 'Clear secondary highlight in selection';
        this.selectionFillSecondaryBtn.replaceChildren(
          this.buildHighlightSwatchElement(secondaryCell),
          makeFillLabel(),
        );
        setTooltip(this.selectionFillSecondaryBtn, label);
        this.selectionFillSecondaryBtn.setAttribute('aria-label', label);
      }
      if (this.selectionMenuFillSecondaryBtn) {
        this.selectionMenuFillSecondaryBtn.replaceChildren(
          this.buildHighlightSwatchElement(secondaryCell),
          makeMenuText(secondaryMenuText),
        );
      }
    } else {
      const bindings =
        this.mode === 'VIEW' ? this.viewBindings : this.boardBindings;
      const leftSpec = this.getBrushSpec(bindings.left);
      const rightSpec = this.getBrushSpec(bindings.right);
      if (this.selectionFillBtn) {
        const leftLabel = this.isTouchControlsActive()
          ? `Fill selection with tap element: ${leftSpec.label}`
          : `Fill selection with left element: ${leftSpec.label}`;
        this.selectionFillBtn.replaceChildren(
          this.buildSwatchElement(leftSpec),
          makeFillLabel(),
        );
        setTooltip(this.selectionFillBtn, leftLabel);
        this.selectionFillBtn.setAttribute('aria-label', leftLabel);
      }
      if (this.selectionMenuFillBtn) {
        this.selectionMenuFillBtn.replaceChildren(
          this.buildSwatchElement(leftSpec),
          makeMenuText(`Fill with ${leftSpec.label}`),
        );
      }
      if (this.selectionFillSecondaryBtn) {
        const rightLabel = `Fill selection with right element: ${rightSpec.label}`;
        this.selectionFillSecondaryBtn.replaceChildren(
          this.buildSwatchElement(rightSpec),
          makeFillLabel(),
        );
        setTooltip(this.selectionFillSecondaryBtn, rightLabel);
        this.selectionFillSecondaryBtn.setAttribute('aria-label', rightLabel);
      }
      if (this.selectionMenuFillSecondaryBtn) {
        this.selectionMenuFillSecondaryBtn.replaceChildren(
          this.buildSwatchElement(rightSpec),
          makeMenuText(`Fill with ${rightSpec.label}`),
        );
      }
    }

    const clearTip = this.highlightModeActive
      ? 'Clear highlights from selected cells'
      : this.mode === 'VIEW'
        ? 'Reset selected cells to unopened'
        : 'Reset selected cells to blank (removes mines, walls, flags, start, and opened numbers)';
    if (this.selectionClearBtn) {
      setTooltip(this.selectionClearBtn, clearTip);
    }
    if (this.selectionMenuClearBtn) {
      setTooltip(this.selectionMenuClearBtn, clearTip);
    }
    if (this.selectionMenuPasteBtn) {
      this.selectionMenuPasteBtn.disabled = !this.clipboard;
    }
  }

  private renderHighlightMobilePicker(): void {
    const doc = this.win.document;
    const targetIdx = this.mobilePickerCellIndex;
    const current: EditorHighlightCell =
      targetIdx !== undefined
        ? (this.highlightCells[targetIdx] ?? {})
        : this.touchHlStamp;

    const container = doc.createElement('div');
    container.className = 'mobile_hl_picker';

    const makeRow = (role: 'primary' | 'secondary', heading: string) => {
      const row = doc.createElement('div');
      row.className = 'mobile_hl_row';
      const label = doc.createElement('div');
      label.className = 'mobile_hl_row_label';
      label.textContent = heading;
      row.appendChild(label);

      const swatches = doc.createElement('div');
      swatches.className = 'mobile_hl_swatches';

      const selectedVal =
        role === 'primary' ? current.primary : current.secondary;

      const options: Array<HighlightColorIndex | undefined> = [
        undefined,
        ...HIGHLIGHT_COLORS.map(c => c.index),
      ];
      for (const opt of options) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'mobile_hl_swatch_btn';
        const colorLabel =
          opt === undefined ? 'None' : HIGHLIGHT_COLORS[opt].name;
        btn.setAttribute('aria-label', `${heading}: ${colorLabel}`);
        btn.setAttribute('aria-pressed', String(selectedVal === opt));
        btn.title = colorLabel;
        btn.appendChild(
          this.buildHighlightSwatchElement(
            opt === undefined ? {kind: 'none'} : {kind: 'single', color: opt},
          ),
        );
        btn.addEventListener('click', () => {
          const nextStamp: EditorHighlightCell = {...current, [role]: opt};
          this.touchHlStamp = nextStamp;
          if (role === 'primary') {
            this.hlBindings.left = opt;
          } else {
            this.hlBindings.right = opt;
          }
          if (targetIdx !== undefined) {
            this.highlightCells[targetIdx] = {...nextStamp};
            this.updateAllCells();
            this.pushUrlState();
          }
          this.renderPalette();
          this.renderHighlightMobilePicker();
        });
        swatches.appendChild(btn);
      }
      row.appendChild(swatches);
      return row;
    };

    container.appendChild(makeRow('primary', 'Primary'));
    container.appendChild(makeRow('secondary', 'Secondary'));

    const footer = doc.createElement('div');
    footer.className = 'mobile_hl_footer';
    const doneBtn = doc.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'persistent_button builder_compact_btn';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', () => this.closeMobilePicker());
    footer.appendChild(doneBtn);
    container.appendChild(footer);

    this.mobilePickerEl.replaceChildren(container);
  }

  private renderMobilePicker(): void {
    if (!this.mobilePickerOpen) return;
    if (this.highlightModeActive) {
      this.renderHighlightMobilePicker();
      return;
    }
    const isView = this.mode === 'VIEW';
    const brushes: BrushSpec[] = isView ? VIEW_BRUSHES : BOARD_BRUSHES;
    const targetIdx = this.mobilePickerCellIndex;
    const activeLeftId: AnyBrush = isView
      ? this.viewBindings.left
      : this.boardBindings.left;
    const doc = this.win.document;
    const grid = doc.createElement('div');
    grid.className = isView ? 'builder_palette view_mode' : 'builder_palette';

    let prevGroup: BrushSpec['group'] | undefined;
    for (const brush of brushes) {
      if (prevGroup !== undefined && prevGroup !== brush.group) {
        const divider = doc.createElement('div');
        divider.className = 'builder_palette_divider';
        divider.setAttribute('role', 'separator');
        divider.setAttribute('aria-orientation', 'horizontal');
        grid.appendChild(divider);
      }
      prevGroup = brush.group;

      const isActive =
        targetIdx !== undefined
          ? brush.id === 'START'
            ? this.isBrushActiveOnCell('START', targetIdx)
            : brush.id === this.getBrushForCell(targetIdx)
          : brush.id === activeLeftId;

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        brush.group === 'count'
          ? 'builder_brush builder_brush_count'
          : 'builder_brush';
      btn.setAttribute('aria-pressed', String(isActive));
      btn.appendChild(this.buildSwatchElement(brush));
      if (brush.group !== 'count') {
        const label = doc.createElement('span');
        label.textContent = brush.label;
        btn.appendChild(label);
      }
      btn.addEventListener('click', () => {
        if (targetIdx !== undefined) {
          if (brush.id !== 'START') {
            if (this.mode === 'VIEW') {
              this.viewBindings.left = brush.id as ViewBrush;
            } else {
              this.boardBindings.left = brush.id as BoardBrush;
            }
          }
          const alreadyActive =
            brush.id === 'START'
              ? this.isBrushActiveOnCell('START', targetIdx)
              : brush.id === this.getBrushForCell(targetIdx);
          if (!alreadyActive) {
            this.applyBrushToCell(targetIdx, brush.id, false);
            this.pushUrlState();
            if (this.mode === 'VIEW') {
              this.runViewAnalysis();
            } else {
              this.scheduleAnalysis();
            }
          }
        } else {
          if (this.mode === 'VIEW') {
            this.viewBindings.left = brush.id as ViewBrush;
          } else {
            this.boardBindings.left = brush.id as BoardBrush;
          }
        }
        this.closeMobilePicker();
        this.renderPalette();
      });
      grid.appendChild(btn);
    }
    this.mobilePickerEl.replaceChildren(grid);
  }

  private renderHighlightPalette(): void {
    const doc = this.win.document;
    this.paletteEl.replaceChildren();
    const entries: Array<{
      value: HighlightColorIndex | undefined;
      name: string;
      tooltip: string;
    }> = [
      ...HIGHLIGHT_COLORS.map(color => ({
        value: color.index as HighlightColorIndex | undefined,
        name: color.name,
        tooltip: `${color.name} — click: L (Primary), right-click: R (Secondary), middle-click: M (Alt Primary)`,
      })),
      {
        value: undefined,
        name: 'None',
        tooltip:
          'None — clear highlight slot (click: L Primary, right-click: R Secondary, middle-click: M Alt Primary)',
      },
    ];
    for (const entry of entries) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'builder_brush';
      btn.dataset['hlColor'] =
        entry.value === undefined ? 'none' : String(entry.value);
      btn.setAttribute('aria-label', entry.name);
      btn.title = entry.tooltip;
      btn.appendChild(
        this.buildHighlightSwatchElement(
          entry.value === undefined
            ? {kind: 'none'}
            : {kind: 'single', color: entry.value},
        ),
      );
      const label = doc.createElement('span');
      label.textContent = entry.name;
      btn.appendChild(label);

      const badges = doc.createElement('span');
      badges.className = 'builder_brush_badges';
      for (const slot of ['left', 'right', 'middle'] as MouseSlot[]) {
        if (this.hlBindings[slot] === entry.value) {
          const badge = doc.createElement('span');
          badge.className = `builder_badge ${slot}`;
          badge.textContent =
            slot === 'left' ? 'L' : slot === 'right' ? 'R' : 'M';
          badges.appendChild(badge);
        }
      }
      btn.appendChild(badges);

      btn.addEventListener('click', () => {
        this.hlBindings.left = entry.value;
        this.touchHlStamp = {...this.touchHlStamp, primary: entry.value};
        this.renderPalette();
      });
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        this.hlBindings.right = entry.value;
        this.touchHlStamp = {...this.touchHlStamp, secondary: entry.value};
        this.renderPalette();
      });
      btn.addEventListener('auxclick', e => {
        if (e.button === 1) {
          e.preventDefault();
          this.hlBindings.middle = entry.value;
          this.renderPalette();
        }
      });

      this.paletteEl.appendChild(btn);
    }
    this.syncMobileToolbar();
  }

  private renderPalette(): void {
    if (this.highlightModeActive) {
      this.renderHighlightPalette();
      return;
    }
    const isView = this.mode === 'VIEW';
    const brushes: BrushSpec[] = isView ? VIEW_BRUSHES : BOARD_BRUSHES;
    const active: Record<MouseSlot, AnyBrush> = isView
      ? this.viewBindings
      : this.boardBindings;
    const doc = this.win.document;
    this.paletteEl.replaceChildren();

    let prevGroup: BrushSpec['group'] | undefined;
    for (const brush of brushes) {
      if (prevGroup !== undefined && prevGroup !== brush.group) {
        const divider = doc.createElement('div');
        divider.className = 'builder_palette_divider';
        divider.setAttribute('role', 'separator');
        divider.setAttribute('aria-orientation', 'horizontal');
        this.paletteEl.appendChild(divider);
      }
      prevGroup = brush.group;

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        brush.group === 'count'
          ? 'builder_brush builder_brush_count'
          : 'builder_brush';
      btn.dataset['brush'] = brush.id;
      btn.setAttribute('aria-label', brush.label);
      if (brush.tooltip) {
        btn.title = brush.tooltip;
      }

      const swatch = doc.createElement('span');
      swatch.className = `builder_brush_swatch ${brush.swatchClass}`;
      if (brush.icon) {
        const img = doc.createElement('img');
        img.src = brush.icon;
        img.alt = '';
        swatch.appendChild(img);
      } else if (brush.text) {
        swatch.textContent = brush.text;
      }
      btn.appendChild(swatch);

      if (brush.group !== 'count') {
        const label = doc.createElement('span');
        label.textContent = brush.label;
        btn.appendChild(label);
      }

      const badges = doc.createElement('span');
      badges.className = 'builder_brush_badges';
      for (const slot of ['left', 'right', 'middle'] as MouseSlot[]) {
        if (active[slot] === brush.id) {
          const badge = doc.createElement('span');
          badge.className = `builder_badge ${slot}`;
          badge.textContent = slot[0].toUpperCase();
          badges.appendChild(badge);
        }
      }
      btn.appendChild(badges);

      btn.addEventListener('click', () => {
        if (this.mode === 'VIEW') {
          this.viewBindings.left = brush.id as ViewBrush;
        } else {
          this.boardBindings.left = brush.id as BoardBrush;
        }
        this.renderPalette();
      });
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (this.mode === 'VIEW') {
          this.viewBindings.right = brush.id as ViewBrush;
        } else {
          this.boardBindings.right = brush.id as BoardBrush;
        }
        this.renderPalette();
      });
      btn.addEventListener('auxclick', e => {
        if (e.button === 1) {
          e.preventDefault();
          if (this.mode === 'VIEW') {
            this.viewBindings.middle = brush.id as ViewBrush;
          } else {
            this.boardBindings.middle = brush.id as BoardBrush;
          }
          this.renderPalette();
        }
      });

      this.paletteEl.appendChild(btn);
    }
    this.syncMobileToolbar();
  }

  private getBrushForCell(idx: number): AnyBrush | undefined {
    if (this.mode === 'VIEW') {
      const c = this.viewCells[idx];
      if (!c) return undefined;
      switch (c.kind) {
        case 'opened':
          return `OPEN_${c.adjacentMines}` as ViewBrush;
        case 'unknown':
          return 'UNKNOWN';
        case 'flag':
          return 'FLAG';
        case 'wall':
          return 'WALL';
        case 'mine':
          return 'MINE';
      }
    }
    const c = this.cellData[idx];
    if (!c) return undefined;
    if (c.isWall) return 'WALL';
    if (c.isMine) return 'MINE';
    if (c.openState === OpenState.OPENED) return 'OPEN';
    if (c.openState === OpenState.FLAGGED) return 'FLAG';
    return 'CLOSED';
  }

  private hasBoardScrollbars(): boolean {
    const scrollEl = this.gridEl.closest(
      '.minefield_scroll',
    ) as HTMLElement | null;
    if (!scrollEl) return false;
    return (
      scrollEl.scrollWidth > scrollEl.clientWidth + 1 ||
      scrollEl.scrollHeight > scrollEl.clientHeight + 1
    );
  }

  private handleGridWheel(e: WheelEvent): void {
    if (!e.shiftKey && this.hasBoardScrollbars()) return;
    const idx = this.getCellIndexFromTarget(e.target);
    if (idx < 0) return;
    e.preventDefault();

    const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
    const dir = delta >= 0 ? -1 : 1;
    if (this.highlightModeActive) {
      const cell = this.highlightCells[idx] ?? {};
      // Cycle primary: None (-1) -> 0 -> 1 -> ... -> 7 -> None (-1).
      const curPos = cell.primary === undefined ? 0 : cell.primary + 1;
      const nextPos = (curPos + dir + 9) % 9;
      const nextPrimary =
        nextPos === 0 ? undefined : ((nextPos - 1) as HighlightColorIndex);
      this.highlightCells[idx] = {
        ...cell,
        primary: nextPrimary,
      };
      if (nextPrimary !== undefined) {
        this.hlBindings.left = nextPrimary;
        this.touchHlStamp = {...this.touchHlStamp, primary: nextPrimary};
      }
      this.renderPalette();
      this.updateAllCells();
      if (this.wheelCommitTimer !== undefined) {
        clearTimeout(this.wheelCommitTimer);
      }
      this.wheelCommitTimer = setTimeout(() => {
        this.wheelCommitTimer = undefined;
        this.pushUrlState();
      }, 250);
      return;
    }
    const current = this.getBrushForCell(idx);
    let nextBrush: AnyBrush;
    if (this.mode === 'VIEW') {
      const curIdx = VIEW_BRUSHES.findIndex(
        b => b.id === (current ?? this.viewBindings.left),
      );
      const nextIdx =
        (curIdx + dir + VIEW_BRUSHES.length) % VIEW_BRUSHES.length;
      nextBrush = VIEW_BRUSHES[nextIdx].id;
      this.viewBindings.left = nextBrush as ViewBrush;
      this.renderPalette();
      const prevFlood = this.autoFloodZeros;
      this.autoFloodZeros = false;
      try {
        this.applyBrushToCell(idx, nextBrush, false);
      } finally {
        this.autoFloodZeros = prevFlood;
      }
    } else {
      // Exclude 'START' from per-cell wheel cycling since it's a unique
      // board-level marker (and a no-op on mine/wall cells). Replace the
      // cell state directly so lingering `isMine` / `openState` flags never
      // trap the wheel between MINE <-> FLAG.
      const cycle = BOARD_BRUSHES.filter(b => b.id !== 'START');
      const curIdx = Math.max(
        0,
        cycle.findIndex(b => b.id === (current ?? this.boardBindings.left)),
      );
      const nextIdx = (curIdx + dir + cycle.length) % cycle.length;
      nextBrush = cycle[nextIdx].id;
      this.boardBindings.left = nextBrush as BoardBrush;
      const x = idx % this.width;
      const y = Math.floor(idx / this.width);
      if (
        (nextBrush === 'MINE' || nextBrush === 'WALL') &&
        this.startPos &&
        this.startPos.x === x &&
        this.startPos.y === y
      ) {
        this.startPos = undefined;
      }
      this.cellData[idx] = {
        isMine: nextBrush === 'MINE',
        isWall: nextBrush === 'WALL' || undefined,
        openState:
          nextBrush === 'OPEN'
            ? OpenState.OPENED
            : nextBrush === 'FLAG'
              ? OpenState.FLAGGED
              : OpenState.CLOSED,
      };
      this.markStructuralEdit();
      this.renderPalette();
      this.updateAllCells();
    }

    if (this.wheelCommitTimer !== undefined) {
      clearTimeout(this.wheelCommitTimer);
    }
    this.wheelCommitTimer = setTimeout(() => {
      this.wheelCommitTimer = undefined;
      this.pushUrlState();
      if (this.mode === 'VIEW') {
        this.runViewAnalysis();
      } else {
        this.scheduleAnalysis();
      }
    }, 250);
  }

  private getCellIndexFromTarget(target: EventTarget | null): number {
    if (!(target instanceof HTMLElement)) return -1;
    const cellEl = target.closest<HTMLElement>('.cell');
    if (!cellEl || !this.gridEl.contains(cellEl)) return -1;
    const idx = Number(cellEl.dataset['index']);
    const len =
      this.mode === 'VIEW' ? this.viewCells.length : this.cellData.length;
    return Number.isInteger(idx) && idx >= 0 && idx < len ? idx : -1;
  }

  private applyHighlightToCell(
    idx: number,
    role: 'primary' | 'secondary',
    color: HighlightColorIndex,
    remove: boolean,
  ): boolean {
    const cell = this.highlightCells[idx] ?? {};
    const prevNorm = normalizeHighlightCell(cell);
    if (remove) {
      if (role === 'primary') {
        if (cell.primary === color) {
          this.highlightCells[idx] = {secondary: cell.secondary};
        } else {
          return false;
        }
      } else {
        if (cell.secondary === color) {
          this.highlightCells[idx] = {primary: cell.primary};
        } else {
          return false;
        }
      }
    } else {
      if (role === 'primary') {
        if (cell.primary === color) return false;
        this.highlightCells[idx] = {primary: color, secondary: cell.secondary};
      } else {
        // Visually single color C and right-clicking C: no-op (avoid silent invisible state).
        if (cell.primary === color && cell.secondary === undefined) {
          return false;
        }
        if (cell.secondary === color) return false;
        this.highlightCells[idx] = {primary: cell.primary, secondary: color};
      }
    }
    const nextNorm = normalizeHighlightCell(this.highlightCells[idx]);
    return (
      !highlightCellsEqual(prevNorm, nextNorm) ||
      this.highlightCells[idx].primary !== cell.primary ||
      this.highlightCells[idx].secondary !== cell.secondary
    );
  }

  private applyTouchHighlightStamp(idx: number): boolean {
    const cell = this.highlightCells[idx] ?? {};
    const prevNorm = normalizeHighlightCell(cell);
    const stampNorm = normalizeHighlightCell(this.touchHlStamp);
    const next: EditorHighlightCell = highlightCellsEqual(prevNorm, stampNorm)
      ? {}
      : {...this.touchHlStamp};
    const changed =
      cell.primary !== next.primary || cell.secondary !== next.secondary;
    this.highlightCells[idx] = next;
    return changed;
  }

  private isIndexInsideSelection(idx: number): boolean {
    if (!this.selection) return false;
    const x = idx % this.width;
    const y = Math.floor(idx / this.width);
    return (
      x >= this.selection.x0 &&
      x <= this.selection.x1 &&
      y >= this.selection.y0 &&
      y <= this.selection.y1
    );
  }

  private openSelectionMenuAt(clientX: number, clientY: number): void {
    if (!this.selection || !this.selectionMenuEl) return;
    this.closeMobilePicker();
    this.syncSelectionBar();
    const w = this.selection.x1 - this.selection.x0 + 1;
    const h = this.selection.y1 - this.selection.y0 + 1;
    const count = w * h;
    if (this.selectionMenuHeaderEl) {
      this.selectionMenuHeaderEl.textContent = `${w}\u00d7${h} \u00b7 ${count} cell${count === 1 ? '' : 's'}`;
    }
    this.selectionMenuOpen = true;
    this.selectionMenuEl.hidden = false;
    const rect = this.selectionMenuEl.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(
      Math.max(clientX, margin),
      Math.max(margin, this.win.innerWidth - rect.width - margin),
    );
    const top = Math.min(
      Math.max(clientY, margin),
      Math.max(margin, this.win.innerHeight - rect.height - margin),
    );
    this.selectionMenuEl.style.left = `${left}px`;
    this.selectionMenuEl.style.top = `${top}px`;
  }

  private closeSelectionMenu(): void {
    this.selectionMenuOpen = false;
    if (this.selectionMenuEl) {
      this.selectionMenuEl.hidden = true;
    }
  }

  private handleGridPointerDown(e: PointerEvent): void {
    const touchMode = e.pointerType === 'touch' || this.isTouchControlsActive();
    const idx = this.getCellIndexFromTarget(e.target);
    if (idx < 0) return;

    let slot: MouseSlot;
    if (e.button === 2) slot = 'right';
    else if (e.button === 1) slot = 'middle';
    else if (e.button === 0) slot = 'left';
    else return;

    if (!(touchMode && this.touchTool === 'pan')) {
      e.preventDefault();
    }
    if (this.pastePreviewActive) {
      e.preventDefault();
      if (e.button === 0 && this.clipboard) {
        const ax = idx % this.width;
        const ay = Math.floor(idx / this.width);
        const clipW = this.clipboard.width;
        const clipH = this.clipboard.height;
        this.cancelPasteMode();
        this.pasteClipboardAt(ax, ay);
        this.setSelection({
          x0: ax,
          y0: ay,
          x1: Math.min(ax + clipW - 1, this.width - 1),
          y1: Math.min(ay + clipH - 1, this.height - 1),
        });
      } else {
        this.cancelPasteMode();
      }
      return;
    }

    const isShiftSelect = e.shiftKey && e.button === 0;
    const isTouchSelect =
      touchMode && e.button === 0 && this.touchTool === 'select';
    const isDesktopSelectTool =
      !touchMode && e.button === 0 && this.desktopTool === 'select';
    const insideExistingSelection = this.isIndexInsideSelection(idx);
    if (
      isShiftSelect ||
      (isTouchSelect && !insideExistingSelection) ||
      (isDesktopSelectTool && !insideExistingSelection)
    ) {
      const x = idx % this.width;
      const y = Math.floor(idx / this.width);
      const isSameSingleCell =
        this.selection !== undefined &&
        this.selection.x0 === x &&
        this.selection.x1 === x &&
        this.selection.y0 === y &&
        this.selection.y1 === y;
      if (isSameSingleCell) {
        this.setSelection(undefined);
        this.setFocusedIndex(idx);
        return;
      }
      this.selectionDrag = {anchorX: x, anchorY: y};
      this.selectionAnchor = {x, y};
      this.body.classList.add('builder-selecting');
      this.setSelection({x0: x, y0: y, x1: x, y1: y});
      this.setFocusedIndex(idx);
      return;
    }
    if (this.selection) {
      const x = idx % this.width;
      const y = Math.floor(idx / this.width);
      const insideSelection =
        x >= this.selection.x0 &&
        x <= this.selection.x1 &&
        y >= this.selection.y0 &&
        y <= this.selection.y1;
      if (
        insideSelection &&
        (e.button === 2 || (e.button === 0 && e.ctrlKey))
      ) {
        // Defer to contextmenu event so right-click / Ctrl+click opens the selection menu.
        return;
      }
      const allowMove =
        e.button === 0 &&
        !e.shiftKey &&
        insideSelection &&
        (!touchMode || this.touchTool === 'select');
      if (allowMove) {
        if (touchMode) {
          // On touch in Select tool: hold opens the selection menu; moving > 8px moves the selection.
          this.clearTouchPressState();
          const delay = this.callbacks.getLongPressMs?.() ?? 300;
          const timer = setTimeout(() => {
            if (!this.touchPressState) return;
            this.touchPressState.longPressFired = true;
            this.win.navigator?.vibrate?.(10);
            this.openSelectionMenuAt(e.clientX, e.clientY);
          }, delay);
          this.touchPressState = {
            idx,
            startX: e.clientX,
            startY: e.clientY,
            timer,
            longPressFired: false,
            isSelectionMenu: true,
          };
          this.setFocusedIndex(idx);
          return;
        }
        this.selectionMoveDrag = {
          startX: x,
          startY: y,
          origSel: {...this.selection},
          curDx: 0,
          curDy: 0,
          moved: false,
        };
        this.setFocusedIndex(idx);
        return;
      }
      this.setSelection(undefined);
    }
    if (touchMode && e.button === 0) {
      this.clearTouchPressState();
      const delay = this.callbacks.getLongPressMs?.() ?? 300;
      const timer = setTimeout(() => {
        if (!this.touchPressState) return;
        this.touchPressState.longPressFired = true;
        this.win.navigator?.vibrate?.(10);
        this.openMobilePickerForCell(idx);
      }, delay);
      this.touchPressState = {
        idx,
        startX: e.clientX,
        startY: e.clientY,
        timer,
        longPressFired: false,
      };
      this.setFocusedIndex(idx);
      return;
    }
    if (this.highlightModeActive) {
      const role: 'primary' | 'secondary' =
        slot === 'right' ? 'secondary' : 'primary';
      const color = this.hlBindings[slot];
      if (color === undefined) {
        const cell = this.highlightCells[idx] ?? {};
        const hadSlot =
          role === 'primary'
            ? cell.primary !== undefined
            : cell.secondary !== undefined;
        this.dragState = {
          slot,
          brush: 'OPEN',
          erase: false,
          hlClear: true,
          hlRole: role,
          hlRemove: true,
          changed: hadSlot,
          lastIndex: idx,
        };
        if (hadSlot) {
          this.highlightCells[idx] =
            role === 'primary'
              ? {secondary: cell.secondary}
              : {primary: cell.primary};
          this.updateAllCells();
        }
        this.setFocusedIndex(idx);
        return;
      }
      const cell = this.highlightCells[idx] ?? {};
      const hlRemove =
        role === 'primary' ? cell.primary === color : cell.secondary === color;
      this.dragState = {
        slot,
        brush: 'OPEN',
        erase: false,
        hlColor: color,
        hlRole: role,
        hlRemove,
        changed: false,
        lastIndex: idx,
      };
      if (this.applyHighlightToCell(idx, role, color, hlRemove)) {
        this.dragState.changed = true;
        this.updateAllCells();
      }
      this.setFocusedIndex(idx);
      return;
    }
    const brush: AnyBrush =
      this.mode === 'VIEW' ? this.viewBindings[slot] : this.boardBindings[slot];
    const erase = this.isBrushActiveOnCell(brush, idx);
    this.dragState = {slot, brush, erase, changed: false, lastIndex: -1};
    this.applyBrushToCell(idx, brush, erase, false, true);
    this.dragState.lastIndex = idx;
    this.setFocusedIndex(idx);
  }

  private handleGridPointerMove(e: PointerEvent): void {
    const hoverEl = this.win.document.elementFromPoint(e.clientX, e.clientY);
    const hoverIdx = this.getCellIndexFromTarget(hoverEl);
    this.hoveredCellIndex = hoverIdx >= 0 ? hoverIdx : undefined;
    if (this.pastePreviewActive) {
      if (hoverIdx >= 0) {
        this.updatePasteGhostPosition(hoverIdx);
      } else if (this.pasteGhostEl) {
        this.pasteGhostEl.hidden = true;
      }
      return;
    }
    if (this.selectionMoveDrag) {
      this.selectionDragPointer = {clientX: e.clientX, clientY: e.clientY};
      this.updateSelectionFromPointer(e.clientX, e.clientY);
      this.scheduleSelectionAutoScroll();
      return;
    }
    if (this.selectionDrag) {
      this.selectionDragPointer = {clientX: e.clientX, clientY: e.clientY};
      this.updateSelectionFromPointer(e.clientX, e.clientY);
      this.scheduleSelectionAutoScroll();
      return;
    }
    if (this.touchPressState && !this.dragState) {
      if (this.touchPressState.longPressFired) return;
      const dx = e.clientX - this.touchPressState.startX;
      const dy = e.clientY - this.touchPressState.startY;
      if (Math.hypot(dx, dy) > 8) {
        const startIdx = this.touchPressState.idx;
        const wasSelectionMenu = !!this.touchPressState.isSelectionMenu;
        this.clearTouchPressState();
        if (wasSelectionMenu && this.selection) {
          const sx = startIdx % this.width;
          const sy = Math.floor(startIdx / this.width);
          this.selectionMoveDrag = {
            startX: sx,
            startY: sy,
            origSel: {...this.selection},
            curDx: 0,
            curDy: 0,
            moved: false,
          };
          return;
        }
        if (this.touchTool !== 'edit') {
          // Pan mode: dragging scrolls/pans instead of editing.
          return;
        }
        if (this.highlightModeActive) {
          this.dragState = {
            slot: 'left',
            brush: 'OPEN',
            erase: false,
            hlColor: this.hlBindings.left,
            hlRole: 'primary',
            hlRemove: false,
            changed: false,
            lastIndex: startIdx,
          };
          if (this.applyTouchHighlightStamp(startIdx)) {
            this.dragState.changed = true;
            this.updateAllCells();
          }
          return;
        }
        const brush: AnyBrush =
          this.mode === 'VIEW'
            ? this.viewBindings.left
            : this.boardBindings.left;
        const erase = this.isBrushActiveOnCell(brush, startIdx);
        this.dragState = {
          slot: 'left',
          brush,
          erase,
          changed: false,
          lastIndex: -1,
        };
        this.applyBrushToCell(startIdx, brush, erase);
        this.dragState.lastIndex = startIdx;
      } else {
        return;
      }
    }
    if (!this.dragState) return;
    if (
      (e.pointerType === 'touch' || this.isTouchControlsActive()) &&
      this.touchTool !== 'edit'
    ) {
      return;
    }
    const el = this.win.document.elementFromPoint(e.clientX, e.clientY);
    const idx = this.getCellIndexFromTarget(el);
    if (idx < 0 || idx === this.dragState.lastIndex) return;
    if (this.highlightModeActive) {
      let changed = false;
      if (this.dragState.hlClear && this.dragState.hlRole !== undefined) {
        const cell = this.highlightCells[idx] ?? {};
        if (this.dragState.hlRole === 'primary' && cell.primary !== undefined) {
          this.highlightCells[idx] = {secondary: cell.secondary};
          changed = true;
        } else if (
          this.dragState.hlRole === 'secondary' &&
          cell.secondary !== undefined
        ) {
          this.highlightCells[idx] = {primary: cell.primary};
          changed = true;
        }
      } else if (
        this.dragState.hlRole !== undefined &&
        this.dragState.hlColor !== undefined
      ) {
        changed = this.applyHighlightToCell(
          idx,
          this.dragState.hlRole,
          this.dragState.hlColor,
          !!this.dragState.hlRemove,
        );
      } else {
        changed = this.applyTouchHighlightStamp(idx);
      }
      if (changed) {
        this.dragState.changed = true;
        this.updateAllCells();
      }
      this.dragState.lastIndex = idx;
      return;
    }
    this.applyBrushToCell(idx, this.dragState.brush, this.dragState.erase);
    this.dragState.lastIndex = idx;
  }

  private getCellCoordsFromPoint(
    clientX: number,
    clientY: number,
  ): Position | undefined {
    const el = this.win.document.elementFromPoint(clientX, clientY);
    const idx = this.getCellIndexFromTarget(el);
    if (idx >= 0) {
      return {x: idx % this.width, y: Math.floor(idx / this.width)};
    }
    if (this.width <= 0 || this.height <= 0) {
      return undefined;
    }
    const rect = this.gridEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return undefined;
    }
    const cellW = rect.width / this.width;
    const cellH = rect.height / this.height;
    const x = Math.max(
      0,
      Math.min(this.width - 1, Math.floor((clientX - rect.left) / cellW)),
    );
    const y = Math.max(
      0,
      Math.min(this.height - 1, Math.floor((clientY - rect.top) / cellH)),
    );
    return {x, y};
  }

  private updateSelectionFromPointer(clientX: number, clientY: number): void {
    const coords = this.getCellCoordsFromPoint(clientX, clientY);
    if (!coords) return;
    const {x, y} = coords;
    if (this.selectionMoveDrag) {
      const md = this.selectionMoveDrag;
      const dx = Math.max(-md.origSel.x0, x - md.startX);
      const dy = Math.max(-md.origSel.y0, y - md.startY);
      if (dx === md.curDx && dy === md.curDy) return;
      md.curDx = dx;
      md.curDy = dy;
      if (!md.moved) {
        md.moved = true;
        this.body.classList.add('builder-selection-dragging');
      }
      this.setSelection({
        x0: md.origSel.x0 + dx,
        y0: md.origSel.y0 + dy,
        x1: md.origSel.x1 + dx,
        y1: md.origSel.y1 + dy,
      });
      return;
    }
    if (this.selectionDrag) {
      this.setSelection({
        x0: Math.min(this.selectionDrag.anchorX, x),
        y0: Math.min(this.selectionDrag.anchorY, y),
        x1: Math.max(this.selectionDrag.anchorX, x),
        y1: Math.max(this.selectionDrag.anchorY, y),
      });
    }
  }

  private computeAutoScrollDelta(
    pointerPos: number,
    minEdge: number,
    maxEdge: number,
  ): number {
    const margin = 36;
    const minSpeed = 4;
    const maxSpeed = 24;
    if (pointerPos < minEdge + margin) {
      const ratio = Math.min(
        1,
        Math.max(0, (minEdge + margin - pointerPos) / margin),
      );
      return -Math.round(minSpeed + ratio * (maxSpeed - minSpeed));
    }
    if (pointerPos > maxEdge - margin) {
      const ratio = Math.min(
        1,
        Math.max(0, (pointerPos - (maxEdge - margin)) / margin),
      );
      return Math.round(minSpeed + ratio * (maxSpeed - minSpeed));
    }
    return 0;
  }

  private scheduleSelectionAutoScroll(): void {
    if (this.selectionAutoScrollRaf !== undefined) return;
    const step = () => {
      this.selectionAutoScrollRaf = undefined;
      if (
        (!this.selectionDrag && !this.selectionMoveDrag) ||
        !this.selectionDragPointer
      ) {
        return;
      }
      const {clientX, clientY} = this.selectionDragPointer;
      const scrollEl = this.gridEl.closest(
        '.minefield_scroll',
      ) as HTMLElement | null;
      const rect = scrollEl?.getBoundingClientRect();
      const leftBound = Math.max(0, rect?.left ?? 0);
      const rightBound = Math.min(
        this.win.innerWidth,
        rect?.right ?? this.win.innerWidth,
      );
      const topBound = Math.max(0, rect?.top ?? 0);
      const bottomBound = Math.min(
        this.win.innerHeight,
        rect?.bottom ?? this.win.innerHeight,
      );

      const dx = this.computeAutoScrollDelta(clientX, leftBound, rightBound);
      const dy = this.computeAutoScrollDelta(clientY, topBound, bottomBound);
      if (dx === 0 && dy === 0) {
        return;
      }
      let scrolled = false;
      if (scrollEl) {
        const prevLeft = scrollEl.scrollLeft;
        const prevTop = scrollEl.scrollTop;
        scrollEl.scrollLeft += dx;
        scrollEl.scrollTop += dy;
        scrolled =
          scrollEl.scrollLeft !== prevLeft || scrollEl.scrollTop !== prevTop;
      }
      if (!scrolled) {
        const prevX = this.win.scrollX;
        const prevY = this.win.scrollY;
        this.win.scrollBy(dx, dy);
        scrolled = this.win.scrollX !== prevX || this.win.scrollY !== prevY;
      }
      if (scrolled) {
        this.updateSelectionFromPointer(clientX, clientY);
        this.selectionAutoScrollRaf = this.win.requestAnimationFrame(step);
      }
    };
    this.selectionAutoScrollRaf = this.win.requestAnimationFrame(step);
  }

  private stopSelectionAutoScroll(): void {
    if (this.selectionAutoScrollRaf !== undefined) {
      this.win.cancelAnimationFrame(this.selectionAutoScrollRaf);
      this.selectionAutoScrollRaf = undefined;
    }
    this.selectionDragPointer = undefined;
  }

  private finishDrag(): void {
    this.stopSelectionAutoScroll();
    this.selectionDrag = undefined;
    this.body.classList.remove('builder-selecting');
    if (this.selectionMoveDrag) {
      const md = this.selectionMoveDrag;
      this.selectionMoveDrag = undefined;
      this.body.classList.remove('builder-selection-dragging');
      if (!md.moved || (md.curDx === 0 && md.curDy === 0)) {
        if (!md.moved) {
          this.setSelection(undefined);
        }
        return;
      }
      const prevClip = this.clipboard;
      const prevSel = this.selection;
      this.selection = md.origSel;
      this.copySelection();
      const movedClip = this.clipboard;
      this.clipboard = prevClip;
      if (this.highlightModeActive) {
        this.forEachSelectedIndex(i => {
          this.highlightCells[i] = {};
        });
      } else {
        this.forEachSelectedIndex(i => {
          this.highlightCells[i] = {};
          this.cellConfidence[i] = undefined;
          this.invalidCellIndices.delete(i);
          this.invalidWitnessIndices.delete(i);
          this.invalidMineIndices.delete(i);
          if (this.mode === 'VIEW') {
            this.viewCells[i] = {kind: 'unknown'};
          } else {
            this.cellData[i] = makeEmptyCell();
          }
        });
        if (this.mode === 'BOARD' && this.startPos) {
          if (
            this.startPos.x >= md.origSel.x0 &&
            this.startPos.x <= md.origSel.x1 &&
            this.startPos.y >= md.origSel.y0 &&
            this.startPos.y <= md.origSel.y1
          ) {
            this.startPos = undefined;
          }
        }
      }
      const destX0 = md.origSel.x0 + md.curDx;
      const destY0 = md.origSel.y0 + md.curDy;
      this.selection = {
        x0: destX0,
        y0: destY0,
        x1: Math.min(md.origSel.x1 + md.curDx, MAX_DIM - 1),
        y1: Math.min(md.origSel.y1 + md.curDy, MAX_DIM - 1),
      };
      const prevHistoryStep = this.historyStep;
      const prevHistorySel = this.clampSelection(
        this.getCurrentHistoryState()['builderSelection'],
      );
      this.stampHistorySelection(md.origSel);
      this.clipboard = movedClip;
      this.pasteClipboard();
      this.clipboard = prevClip;
      if (prevSel && this.selectionPasteBtn) {
        this.selectionPasteBtn.disabled = !prevClip;
      }
      if (prevSel && this.selectionMenuPasteBtn) {
        this.selectionMenuPasteBtn.disabled = !prevClip;
      }
      const destSel: SelectionRect = {
        x0: destX0,
        y0: destY0,
        x1: Math.min(md.origSel.x1 + md.curDx, this.width - 1),
        y1: Math.min(md.origSel.y1 + md.curDy, this.height - 1),
      };
      if (this.historyStep > prevHistoryStep) {
        this.stampHistorySelection(destSel);
      } else {
        this.stampHistorySelection(prevHistorySel);
      }
      this.setSelection(destSel);
      return;
    }
    if (this.touchPressState) {
      const {idx, longPressFired, isSelectionMenu} = this.touchPressState;
      this.clearTouchPressState();
      if (isSelectionMenu) {
        if (!longPressFired && !this.selectionMenuOpen) {
          this.setSelection(undefined);
        }
        return;
      }
      if (!longPressFired && !this.dragState) {
        if (this.highlightModeActive) {
          if (this.applyTouchHighlightStamp(idx)) {
            this.updateAllCells();
            this.pushUrlState();
          }
        } else {
          const brush: AnyBrush =
            this.mode === 'VIEW'
              ? this.viewBindings.left
              : this.boardBindings.left;
          const erase = this.isBrushActiveOnCell(brush, idx);
          this.applyBrushToCell(idx, brush, erase, false, true);
          this.pushUrlState();
          if (this.mode === 'VIEW') {
            this.runViewAnalysis();
          } else {
            this.scheduleAnalysis();
          }
        }
      }
    }
    if (!this.dragState) return;
    const {changed} = this.dragState;
    this.dragState = undefined;
    if (changed) {
      this.pushUrlState();
      if (!this.highlightModeActive) {
        if (this.mode === 'VIEW') {
          this.runViewAnalysis();
        } else {
          this.scheduleAnalysis();
        }
      }
    }
  }

  private isBrushActiveOnCell(brush: AnyBrush, idx: number): boolean {
    if (this.mode === 'VIEW') {
      const vb = brush as ViewBrush;
      if (vb === 'UNKNOWN') return false;
      return viewCellsEqual(this.viewCells[idx], viewBrushToCell(vb));
    }
    const cell = this.cellData[idx];
    const x = idx % this.width;
    const y = Math.floor(idx / this.width);
    switch (brush as BoardBrush) {
      case 'MINE':
        return !cell.isWall && cell.isMine;
      case 'WALL':
        return !!cell.isWall;
      case 'OPEN':
        return !cell.isWall && cell.openState === OpenState.OPENED;
      case 'FLAG':
        return !cell.isWall && cell.openState === OpenState.FLAGGED;
      case 'START':
        return (
          this.startPos !== undefined &&
          this.startPos.x === x &&
          this.startPos.y === y
        );
      case 'CLOSED':
        return false;
    }
  }

  private applyBrushToCell(
    idx: number,
    brush: AnyBrush,
    erase: boolean,
    deferRender = false,
    allowExposeMine = false,
  ): void {
    if (this.mode === 'VIEW') {
      const next: ViewCell = erase
        ? {kind: 'unknown'}
        : viewBrushToCell(brush as ViewBrush);
      if (!viewCellsEqual(this.viewCells[idx], next)) {
        this.viewCells[idx] = next;
        if (this.cellConfidence[idx]) {
          this.cellConfidence[idx] = undefined;
          this.syncConfidenceUi();
        }
        if (next.kind !== 'flag') {
          this.markStructuralEdit();
        } else {
          this.updateModeTooltips();
        }
        if (this.dragState) {
          this.dragState.changed = true;
        }
        if (!deferRender) {
          this.updateAllCells();
        }
      }
      return;
    }
    const cell = this.cellData[idx];
    const x = idx % this.width;
    const y = Math.floor(idx / this.width);
    let changed = false;
    let structural = false;

    const clearStartIfHere = () => {
      if (this.startPos && this.startPos.x === x && this.startPos.y === y) {
        this.startPos = undefined;
        changed = true;
      }
    };

    switch (brush as BoardBrush) {
      case 'MINE':
        if (erase) {
          if (cell.isMine) {
            cell.isMine = false;
            changed = true;
            structural = true;
          }
        } else {
          if (cell.isWall) {
            cell.isWall = false;
            changed = true;
            structural = true;
          }
          if (!cell.isMine) {
            cell.isMine = true;
            if (cell.openState === OpenState.OPENED) {
              cell.openState = OpenState.CLOSED;
            }
            changed = true;
            structural = true;
          }
        }
        break;
      case 'WALL':
        if (erase) {
          if (cell.isWall) {
            cell.isWall = false;
            changed = true;
            structural = true;
          }
        } else if (!cell.isWall) {
          cell.isWall = true;
          cell.isMine = false;
          cell.openState = OpenState.CLOSED;
          changed = true;
          structural = true;
        }
        break;
      case 'OPEN':
        if (erase) {
          if (cell.openState === OpenState.OPENED) {
            cell.openState = OpenState.CLOSED;
            changed = true;
          } else if (cell.isMine && cell.openState === OpenState.FLAGGED) {
            cell.openState = OpenState.CLOSED;
            changed = true;
          }
        } else if (!cell.isWall) {
          if (cell.isMine) {
            if (cell.openState === OpenState.CLOSED) {
              cell.openState = OpenState.FLAGGED;
              changed = true;
            } else if (
              cell.openState === OpenState.FLAGGED &&
              allowExposeMine
            ) {
              cell.openState = OpenState.OPENED;
              changed = true;
            }
          } else {
            if (cell.openState !== OpenState.OPENED) {
              cell.openState = OpenState.OPENED;
              changed = true;
            }
            if (this.autoFloodZeros && this.countAdjacentMines(x, y) === 0) {
              if (this.floodOpenZeros(x, y)) changed = true;
            }
          }
        }
        break;
      case 'CLOSED':
        if (!cell.isWall && cell.openState !== OpenState.CLOSED) {
          cell.openState = OpenState.CLOSED;
          changed = true;
        }
        break;
      case 'FLAG':
        // NOTE: A flag is strictly a player mark in `openState`, NOT a mine.
        if (erase) {
          if (cell.openState === OpenState.FLAGGED) {
            cell.openState = OpenState.CLOSED;
            changed = true;
          }
        } else if (!cell.isWall && cell.openState !== OpenState.FLAGGED) {
          cell.openState = OpenState.FLAGGED;
          changed = true;
        }
        break;
      case 'START':
        if (erase) {
          clearStartIfHere();
        } else if (!cell.isWall && !cell.isMine) {
          if (
            !this.startPos ||
            this.startPos.x !== x ||
            this.startPos.y !== y
          ) {
            this.startPos = {x, y};
            changed = true;
          }
        }
        break;
    }

    if (structural) {
      this.markStructuralEdit();
    }
    if (changed) {
      if (this.dragState) {
        this.dragState.changed = true;
      }
      if (!deferRender) {
        this.updateAllCells();
      }
    }
  }

  private countAdjacentMines(x: number, y: number): number {
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= this.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= this.width) continue;
        const neighbor = this.cellData[ny * this.width + nx];
        if (!neighbor.isWall && neighbor.isMine) count++;
      }
    }
    return count;
  }

  private floodOpenZeros(startX: number, startY: number): boolean {
    let openedAny = false;
    const queue: Array<[number, number]> = [[startX, startY]];
    const visited = new Set<number>([startY * this.width + startX]);
    while (queue.length > 0) {
      const [x, y] = queue.shift()!;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= this.height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= this.width) continue;
          const ni = ny * this.width + nx;
          if (visited.has(ni)) continue;
          visited.add(ni);
          const n = this.cellData[ni];
          if (n.isWall || n.isMine) continue;
          if (n.openState === OpenState.CLOSED) {
            n.openState = OpenState.OPENED;
            openedAny = true;
          }
          if (this.countAdjacentMines(nx, ny) === 0) {
            queue.push([nx, ny]);
          }
        }
      }
    }
    return openedAny;
  }

  private handleGridKeyDown(e: KeyboardEvent): void {
    const idx = this.getCellIndexFromTarget(e.target);
    if (idx < 0) return;
    if (isBoardNavKey(e.key) && !e.altKey && !e.metaKey) {
      this.handleBoardNavKey(e, idx);
      return;
    }
    switch (e.key) {
      case ' ':
      case 'Enter': {
        e.preventDefault();
        if (this.highlightModeActive) {
          const color = this.hlBindings.left;
          if (color === undefined) {
            if (this.highlightCells[idx]?.primary !== undefined) {
              this.highlightCells[idx] = {
                secondary: this.highlightCells[idx].secondary,
              };
              this.updateAllCells();
              this.pushUrlState();
            }
            return;
          }
          const remove = this.highlightCells[idx]?.primary === color;
          if (this.applyHighlightToCell(idx, 'primary', color, remove)) {
            this.updateAllCells();
            this.pushUrlState();
          }
          return;
        }
        const brush: AnyBrush =
          this.mode === 'VIEW'
            ? this.viewBindings.left
            : this.boardBindings.left;
        const erase = this.isBrushActiveOnCell(brush, idx);
        this.applyBrushToCell(idx, brush, erase, false, true);
        this.pushUrlState();
        this.scheduleAnalysis();
        return;
      }
      default: {
        if (this.mode === 'VIEW') {
          let vb: ViewBrush | undefined;
          if (/^[0-8]$/.test(e.key)) {
            vb = `OPEN_${e.key}` as ViewBrush;
          } else {
            const lower = e.key.toLowerCase();
            if (lower === 'f') vb = 'FLAG';
            else if (lower === 'w') vb = 'WALL';
            else if (lower === 'm') vb = 'MINE';
            else if (
              lower === 'u' ||
              e.key === 'Backspace' ||
              e.key === 'Delete'
            ) {
              vb = 'UNKNOWN';
            }
          }
          if (vb) {
            e.preventDefault();
            this.applyBrushToCell(idx, vb, false);
            this.pushUrlState();
            this.scheduleAnalysis();
            return;
          }
        }
        return;
      }
    }
  }

  private getBuilderNavToken(x: number, y: number): string {
    const i = y * this.width + x;
    if (this.highlightModeActive) {
      const hl = this.highlightCells[i];
      return `${hl?.primary ?? ''}:${hl?.secondary ?? ''}`;
    }
    if (this.mode === 'VIEW') {
      const cell = this.viewCells[i];
      return cell.kind === 'opened'
        ? `opened:${cell.adjacentMines}`
        : cell.kind;
    }
    const cell = this.cellData[i];
    if (cell.isWall) return 'wall';
    if (cell.isMine) return 'mine';
    if (cell.openState === OpenState.FLAGGED) return 'flag';
    if (cell.openState === OpenState.OPENED) {
      return `open:${this.countAdjacentMines(x, y)}`;
    }
    return 'closed';
  }

  private handleBoardNavKey(e: KeyboardEvent, idx: number): void {
    e.preventDefault();
    const curX = idx % this.width;
    const curY = Math.floor(idx / this.width);
    const {x, y} = computeBoardNavTarget({
      width: this.width,
      height: this.height,
      x: curX,
      y: curY,
      key: e.key as Parameters<typeof computeBoardNavTarget>[0]['key'],
      ctrlKey: e.ctrlKey || e.metaKey,
      shiftKey: e.shiftKey,
      pageRows: computeVisiblePageRows(
        this.gridEl.closest('.minefield_scroll'),
        this.cellElements[idx],
        this.win,
      ),
      getToken: (cx, cy) => this.getBuilderNavToken(cx, cy),
    });
    const nextIdx = y * this.width + x;
    if (e.shiftKey) {
      const anchor = this.selectionAnchor ?? {x: curX, y: curY};
      this.selectionAnchor = anchor;
      this.setSelection({
        x0: Math.min(anchor.x, x),
        y0: Math.min(anchor.y, y),
        x1: Math.max(anchor.x, x),
        y1: Math.max(anchor.y, y),
      });
    } else if (this.selection) {
      this.selectionAnchor = undefined;
      this.setSelection(undefined);
    }
    this.setFocusedIndex(nextIdx);
    const nextEl = this.cellElements[nextIdx];
    nextEl?.focus();
    nextEl?.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }

  private handleGlobalKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Alt') {
      if (!this.callbacks.hasOpenOverlay()) {
        e.preventDefault();
        if (!e.repeat && !this.altProbabilitiesActive) {
          this.setAltProbabilitiesActive(true);
        }
      }
      return;
    }
    const target = e.target;
    const isTextInput =
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLInputElement &&
        target.type !== 'checkbox' &&
        target.type !== 'radio');
    if (isTextInput) {
      return;
    }
    if (
      e.key === 'Escape' &&
      this.pastePreviewActive &&
      !this.callbacks.hasOpenOverlay()
    ) {
      e.preventDefault();
      this.cancelPasteMode();
      return;
    }
    if (
      e.key === 'Escape' &&
      this.selectionMenuOpen &&
      !this.callbacks.hasOpenOverlay()
    ) {
      e.preventDefault();
      this.closeSelectionMenu();
      return;
    }
    if (
      e.key === 'Escape' &&
      this.mobilePickerOpen &&
      !this.callbacks.hasOpenOverlay()
    ) {
      e.preventDefault();
      this.closeMobilePicker();
      return;
    }
    if (
      e.key === 'Escape' &&
      this.selection &&
      !this.callbacks.hasOpenOverlay()
    ) {
      e.preventDefault();
      this.setSelection(undefined);
      return;
    }
    if (
      (target === this.body || target === this.win.document.documentElement) &&
      !this.callbacks.hasOpenOverlay() &&
      !e.altKey &&
      !e.metaKey &&
      isBoardNavKey(e.key)
    ) {
      this.handleBoardNavKey(e, this.focusedIndex);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'a' && !e.shiftKey) {
        e.preventDefault();
        this.selectionAnchor = {x: 0, y: 0};
        this.setSelection({
          x0: 0,
          y0: 0,
          x1: this.width - 1,
          y1: this.height - 1,
        });
        return;
      }
      if (key === 'c' && !e.shiftKey && this.selection) {
        e.preventDefault();
        this.copySelection();
        return;
      }
      if (key === 'x' && !e.shiftKey && this.selection) {
        e.preventDefault();
        this.cutSelection();
        return;
      }
      if (key === 'v' && !e.shiftKey && this.clipboard) {
        e.preventDefault();
        this.cancelPasteMode();
        if (!this.selection && this.hoveredCellIndex !== undefined) {
          const ax = this.hoveredCellIndex % this.width;
          const ay = Math.floor(this.hoveredCellIndex / this.width);
          const clipW = this.clipboard.width;
          const clipH = this.clipboard.height;
          this.pasteClipboardAt(ax, ay);
          this.setSelection({
            x0: ax,
            y0: ay,
            x1: Math.min(ax + clipW - 1, this.width - 1),
            y1: Math.min(ay + clipH - 1, this.height - 1),
          });
        } else {
          this.pasteClipboard();
        }
        return;
      }
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.undo();
        return;
      }
      if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        e.preventDefault();
        this.redo();
        return;
      }
    }
  }

  private clearSelectionState(): void {
    this.clearTouchPressState();
    this.stopSelectionAutoScroll();
    this.closeMobilePicker();
    this.closeSelectionMenu();
    this.selection = undefined;
    this.selectionAnchor = undefined;
    this.selectionBar.hidden = true;
    if (this.desktopTool === 'select') {
      this.setDesktopTool('edit');
    }
    if (this.isTouchControlsActive() && this.touchTool === 'select') {
      this.setTouchTool('pan');
    }
  }

  private setSelection(sel?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }): void {
    this.selection = sel;
    if (!sel) {
      this.clearSelectionState();
    } else {
      const w = sel.x1 - sel.x0 + 1;
      const h = sel.y1 - sel.y0 + 1;
      const count = w * h;
      this.selectionLabel.textContent = `${w}\u00d7${h}`;
      setTooltip(
        this.selectionLabel,
        `${count} cell${count === 1 ? '' : 's'} selected`,
      );
      this.syncSelectionBar();
      this.selectionBar.hidden = false;
    }
    this.updateAllCells();
  }

  private forEachSelectedIndex(fn: (idx: number) => void): void {
    if (!this.selection) return;
    const {x0, y0, x1, y1} = this.selection;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        fn(y * this.width + x);
      }
    }
  }

  private copySelection(): void {
    if (!this.selection) return;
    const {x0, y0, x1, y1} = this.selection;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const highlights: EditorHighlightCell[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const hl = this.highlightCells[y * this.width + x];
        highlights.push(hl ? {...hl} : {});
      }
    }
    if (this.highlightModeActive) {
      this.clipboard = {
        width: w,
        height: h,
        mode: this.mode,
        highlightOnly: true,
        highlights,
      };
    } else if (this.mode === 'VIEW') {
      const viewCells: ViewCell[] = [];
      const confidence: (MineScribeCellEntry | undefined)[] = [];
      const invalidFlags: Array<'cell' | 'witness' | 'mine' | undefined> = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = y * this.width + x;
          viewCells.push(cloneViewCell(this.viewCells[idx]));
          const conf = this.cellConfidence[idx];
          confidence.push(
            conf
              ? {
                  cell: conf.cell,
                  candidates: conf.candidates.map(c => ({...c})),
                  other: conf.other,
                }
              : undefined,
          );
          if (this.invalidWitnessIndices.has(idx)) {
            invalidFlags.push('witness');
          } else if (this.invalidMineIndices.has(idx)) {
            invalidFlags.push('mine');
          } else if (this.invalidCellIndices.has(idx)) {
            invalidFlags.push('cell');
          } else {
            invalidFlags.push(undefined);
          }
        }
      }
      this.clipboard = {
        width: w,
        height: h,
        mode: 'VIEW',
        highlightOnly: false,
        viewCells,
        highlights,
        confidence,
        invalidFlags,
      };
    } else {
      const boardCells: KnownCell[] = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          boardCells.push({...this.cellData[y * this.width + x]});
        }
      }
      const startOffset =
        this.startPos &&
        this.startPos.x >= x0 &&
        this.startPos.x <= x1 &&
        this.startPos.y >= y0 &&
        this.startPos.y <= y1
          ? {x: this.startPos.x - x0, y: this.startPos.y - y0}
          : undefined;
      this.clipboard = {
        width: w,
        height: h,
        mode: 'BOARD',
        highlightOnly: false,
        boardCells,
        highlights,
        startOffset,
      };
    }
    this.syncClipboardUi();
  }

  private cutSelection(): void {
    if (!this.selection) return;
    this.copySelection();
    if (this.highlightModeActive) {
      this.clearSelectionCells();
      return;
    }
    this.forEachSelectedIndex(idx => {
      this.highlightCells[idx] = {};
      this.cellConfidence[idx] = undefined;
      this.invalidCellIndices.delete(idx);
      this.invalidWitnessIndices.delete(idx);
      this.invalidMineIndices.delete(idx);
    });
    if (this.mode === 'BOARD' && this.startPos && this.selection) {
      const {x0, y0, x1, y1} = this.selection;
      if (
        this.startPos.x >= x0 &&
        this.startPos.x <= x1 &&
        this.startPos.y >= y0 &&
        this.startPos.y <= y1
      ) {
        this.startPos = undefined;
      }
    }
    this.clearSelectionCells();
  }

  private pasteClipboard(): void {
    const clip = this.clipboard;
    if (!clip) return;
    const anchorX = this.selection
      ? this.selection.x0
      : this.focusedIndex % this.width;
    const anchorY = this.selection
      ? this.selection.y0
      : Math.floor(this.focusedIndex / this.width);
    this.pasteClipboardAt(anchorX, anchorY);
  }

  private pasteClipboardAt(anchorX: number, anchorY: number): void {
    const clip = this.clipboard;
    if (!clip) return;

    const neededW = Math.min(
      Math.max(this.width, anchorX + clip.width),
      MAX_DIM,
    );
    const neededH = Math.min(
      Math.max(this.height, anchorY + clip.height),
      MAX_DIM,
    );
    const expanded = neededW > this.width || neededH > this.height;
    if (expanded) {
      const oldW = this.width;
      const oldH = this.height;
      this.resizeHighlightCells(oldW, oldH, neededW, neededH);
      if (this.mode === 'VIEW') {
        const nextView = Array.from(
          {length: neededW * neededH},
          makeUnknownViewCell,
        );
        for (let y = 0; y < oldH; y++) {
          for (let x = 0; x < oldW; x++) {
            nextView[y * neededW + x] = cloneViewCell(
              this.viewCells[y * oldW + x],
            );
          }
        }
        this.viewCells = nextView;
      } else {
        const nextCells = Array.from(
          {length: neededW * neededH},
          makeEmptyCell,
        );
        for (let y = 0; y < oldH; y++) {
          for (let x = 0; x < oldW; x++) {
            nextCells[y * neededW + x] = this.cellData[y * oldW + x];
          }
        }
        this.cellData = nextCells;
      }
      this.width = neededW;
      this.height = neededH;
      this.callbacks.onDimensionsChanged(this.width, this.height);
    }

    for (let dy = 0; dy < clip.height; dy++) {
      const ty = anchorY + dy;
      if (ty < 0 || ty >= this.height) continue;
      for (let dx = 0; dx < clip.width; dx++) {
        const tx = anchorX + dx;
        if (tx < 0 || tx >= this.width) continue;
        const srcIdx = dy * clip.width + dx;
        const dstIdx = ty * this.width + tx;
        this.highlightCells[dstIdx] = {...clip.highlights[srcIdx]};
        if (!clip.highlightOnly) {
          if (this.mode === 'VIEW' && clip.viewCells) {
            this.viewCells[dstIdx] = cloneViewCell(clip.viewCells[srcIdx]);
            if (clip.confidence) {
              const conf = clip.confidence[srcIdx];
              this.cellConfidence[dstIdx] = conf
                ? {
                    cell: conf.cell,
                    candidates: conf.candidates.map(c => ({...c})),
                    other: conf.other,
                  }
                : undefined;
            }
            if (clip.invalidFlags) {
              this.invalidCellIndices.delete(dstIdx);
              this.invalidWitnessIndices.delete(dstIdx);
              this.invalidMineIndices.delete(dstIdx);
              const inv = clip.invalidFlags[srcIdx];
              if (inv === 'witness') {
                this.invalidCellIndices.add(dstIdx);
                this.invalidWitnessIndices.add(dstIdx);
              } else if (inv === 'mine') {
                this.invalidCellIndices.add(dstIdx);
                this.invalidMineIndices.add(dstIdx);
              } else if (inv === 'cell') {
                this.invalidCellIndices.add(dstIdx);
              }
            }
          } else if (this.mode === 'BOARD' && clip.boardCells) {
            this.cellData[dstIdx] = {...clip.boardCells[srcIdx]};
          }
        }
      }
    }
    this.syncConfidenceUi();
    if (!clip.highlightOnly && this.mode === 'BOARD' && clip.startOffset) {
      const sx = anchorX + clip.startOffset.x;
      const sy = anchorY + clip.startOffset.y;
      if (sx >= 0 && sx < this.width && sy >= 0 && sy < this.height) {
        this.startPos = {x: sx, y: sy};
      }
    }
    if (!clip.highlightOnly || expanded) {
      this.markStructuralEdit();
    }
    if (expanded) {
      this.rebuildGrid();
    } else {
      this.updateAllCells();
    }
    this.pushUrlState();
    if (!clip.highlightOnly || expanded) {
      if (this.mode === 'VIEW') {
        this.runViewAnalysis();
      } else {
        this.scheduleAnalysis();
      }
    }
  }

  private fillSelection(slot: 'primary' | 'secondary' = 'primary'): void {
    if (!this.selection) return;
    if (this.highlightModeActive) {
      const useTouchStamp = this.isTouchControlsActive();
      this.forEachSelectedIndex(idx => {
        if (useTouchStamp) {
          this.highlightCells[idx] = {...this.touchHlStamp};
        } else if (slot === 'secondary') {
          this.highlightCells[idx] = {
            ...this.highlightCells[idx],
            secondary: this.hlBindings.right,
          };
        } else {
          this.highlightCells[idx] = {
            ...this.highlightCells[idx],
            primary: this.hlBindings.left,
          };
        }
      });
      this.updateAllCells();
      this.pushUrlState();
      return;
    }
    const bindings =
      this.mode === 'VIEW' ? this.viewBindings : this.boardBindings;
    const brush: AnyBrush =
      slot === 'secondary' ? bindings.right : bindings.left;
    const prevFlood = this.autoFloodZeros;
    this.autoFloodZeros = false;
    try {
      this.forEachSelectedIndex(idx => {
        this.applyBrushToCell(idx, brush, false, true);
      });
    } finally {
      this.autoFloodZeros = prevFlood;
    }
    this.updateAllCells();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  private clearSelectionCells(): void {
    if (!this.selection) return;
    if (this.highlightModeActive) {
      this.forEachSelectedIndex(idx => {
        this.highlightCells[idx] = {};
      });
      this.updateAllCells();
      this.pushUrlState();
      return;
    }
    if (this.mode === 'VIEW') {
      this.forEachSelectedIndex(idx => {
        if (this.viewCells[idx].kind !== 'unknown') {
          this.markStructuralEdit();
        }
        this.viewCells[idx] = {kind: 'unknown'};
        this.cellConfidence[idx] = undefined;
        this.invalidCellIndices.delete(idx);
        this.invalidWitnessIndices.delete(idx);
        this.invalidMineIndices.delete(idx);
      });
      this.syncConfidenceUi();
      this.updateAllCells();
      this.pushUrlState();
      this.scheduleAnalysis();
      return;
    }
    const {x0, y0, x1, y1} = this.selection;
    if (
      this.startPos &&
      this.startPos.x >= x0 &&
      this.startPos.x <= x1 &&
      this.startPos.y >= y0 &&
      this.startPos.y <= y1
    ) {
      this.startPos = undefined;
      this.markStructuralEdit();
    }
    this.forEachSelectedIndex(idx => {
      const cell = this.cellData[idx];
      if (cell.isMine || cell.isWall) this.markStructuralEdit();
      cell.isMine = false;
      cell.isWall = false;
      cell.openState = OpenState.CLOSED;
    });
    this.updateAllCells();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  private cropToSelection(): void {
    if (!this.selection) return;
    const {x0, y0, x1, y1} = this.selection;
    const newW = x1 - x0 + 1;
    const newH = y1 - y0 + 1;
    this.resizeHighlightCells(this.width, this.height, newW, newH, x0, y0);
    if (this.mode === 'VIEW') {
      const nextView: ViewCell[] = new Array<ViewCell>(newW * newH);
      for (let y = 0; y < newH; y++) {
        for (let x = 0; x < newW; x++) {
          nextView[y * newW + x] = cloneViewCell(
            this.viewCells[(y + y0) * this.width + (x + x0)],
          );
        }
      }
      this.width = newW;
      this.height = newH;
      this.viewCells = nextView;
      this.focusedIndex = 0;
      this.clearSelectionState();
      this.callbacks.onDimensionsChanged(this.width, this.height);
      this.markStructuralEdit();
      this.rebuildGrid();
      this.runViewAnalysis();
      this.pushUrlState();
      return;
    }
    const nextCells: KnownCell[] = new Array<KnownCell>(newW * newH);
    for (let y = 0; y < newH; y++) {
      for (let x = 0; x < newW; x++) {
        nextCells[y * newW + x] = {
          ...this.cellData[(y + y0) * this.width + (x + x0)],
        };
      }
    }
    this.width = newW;
    this.height = newH;
    this.cellData = nextCells;
    if (this.startPos) {
      const sx = this.startPos.x - x0;
      const sy = this.startPos.y - y0;
      this.startPos =
        sx >= 0 && sx < newW && sy >= 0 && sy < newH
          ? {x: sx, y: sy}
          : undefined;
    }
    this.focusedIndex = 0;
    this.clearSelectionState();
    this.callbacks.onDimensionsChanged(this.width, this.height);
    this.markStructuralEdit();
    this.rebuildGrid();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  private setFocusedIndex(idx: number): void {
    if (this.cellElements[this.focusedIndex]) {
      this.cellElements[this.focusedIndex].tabIndex = -1;
    }
    this.focusedIndex = Math.min(
      Math.max(idx, 0),
      this.cellElements.length - 1,
    );
    if (this.cellElements[this.focusedIndex]) {
      this.cellElements[this.focusedIndex].tabIndex = 0;
    }
  }

  private rebuildGrid(): void {
    const doc = this.win.document;
    this.gridEl.style.setProperty('--board-width', String(this.width));
    this.gridEl.replaceChildren();
    this.cellElements = new Array<HTMLButtonElement>(this.width * this.height);

    const frag = doc.createDocumentFragment();
    for (let i = 0; i < this.width * this.height; i++) {
      const x = i % this.width;
      const y = Math.floor(i / this.width);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'cell';
      btn.dataset['index'] = String(i);
      btn.setAttribute('x', String(x));
      btn.setAttribute('y', String(y));
      btn.tabIndex = i === this.focusedIndex ? 0 : -1;
      btn.setAttribute('aria-label', `Cell ${x}, ${y}`);
      this.cellElements[i] = btn;
      frag.appendChild(btn);
    }
    this.gridEl.appendChild(frag);
    this.updateAllCells();
  }

  private setAltProbabilitiesActive(active: boolean): void {
    this.altProbabilitiesActive = active;
    this.body.classList.toggle('builder-alt-probs', active);
    this.updateAllCells();
    if (active) {
      if (this.mode === 'VIEW') {
        this.runViewAnalysis();
      } else {
        this.runAnalysis();
      }
    }
  }

  private collectViewSolverCells(excludeInvalid: boolean): {
    cells: Cell[];
    exposedMines: number;
    wallCount: number;
    openedCount: number;
  } {
    const cells: Cell[] = [];
    let exposedMines = 0;
    let wallCount = 0;
    let openedCount = 0;
    for (let y = 0, idx = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, idx++) {
        const c = this.viewCells[idx];
        if (c.kind === 'wall') {
          wallCount++;
          cells.push(Cell.wall(new Point(x, y)));
        } else if (c.kind === 'mine') {
          exposedMines++;
          cells.push(Cell.mine(new Point(x, y)));
        } else if (c.kind === 'opened') {
          if (excludeInvalid && this.invalidCellIndices.has(idx)) {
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

  private shouldShowProbabilities(): boolean {
    return this.showProbabilities || this.altProbabilitiesActive;
  }

  private updateAllCells(precomputedProbs?: ProbEntry[]): void {
    const showProbs = this.shouldShowProbabilities();
    const hasHighlights = this.hasAnyHighlight();
    const probsOverHighlights =
      showProbs && !this.altProbabilitiesActive && hasHighlights;
    this.body.classList.toggle(
      'builder-probs-over-highlights',
      probsOverHighlights,
    );
    if (this.mode === 'VIEW') {
      const probs = showProbs
        ? (precomputedProbs ?? this.cachedProbs)
        : undefined;
      let flagCount = 0;
      for (let i = 0; i < this.cellElements.length; i++) {
        const el = this.cellElements[i];
        const cell = this.viewCells[i];
        const x = i % this.width;
        const y = Math.floor(i / this.width);

        el.className = 'cell';
        if (this.mobilePickerCellIndex === i) {
          el.classList.add('picker_target');
        }
        el.textContent = '';
        delete el.dataset['count'];
        delete el.dataset['tooltip'];
        el.removeAttribute('data-prob');
        applyHighlightCellStyle(
          el,
          normalizeHighlightCell(this.highlightCells[i]),
        );

        let baseTooltip: string | undefined;
        switch (cell.kind) {
          case 'wall':
            el.classList.add('wall');
            break;
          case 'mine':
            el.classList.add('open', 'mine');
            if (this.invalidWitnessIndices.has(i)) {
              el.classList.add('invalid_witness');
              baseTooltip = INVALID_WITNESS_TOOLTIP;
            } else if (this.invalidMineIndices.has(i)) {
              el.classList.add('invalid_mine');
              baseTooltip = INVALID_MINE_TOOLTIP;
            } else if (this.invalidCellIndices.has(i)) {
              el.classList.add('invalid_cell');
              baseTooltip = INVALID_CELL_TOOLTIP;
            }
            break;
          case 'opened':
            el.classList.add('open');
            if (cell.adjacentMines > 0) {
              el.classList.add(`n${cell.adjacentMines}`);
              el.textContent = String(cell.adjacentMines);
            }
            if (this.invalidWitnessIndices.has(i)) {
              el.classList.add('invalid_witness');
              baseTooltip = INVALID_WITNESS_TOOLTIP;
            } else if (this.invalidCellIndices.has(i)) {
              el.classList.add('invalid_cell');
              baseTooltip = INVALID_CELL_TOOLTIP;
            }
            break;
          case 'flag':
          case 'unknown': {
            el.classList.add('closed');
            const isFlagged = cell.kind === 'flag';
            if (isFlagged) {
              flagCount++;
              el.classList.add('flagged');
            }
            if (showProbs) {
              const probInfo = probs?.[i];
              if (probInfo !== undefined) {
                const p = probInfo.probability;
                if (p === 0) {
                  el.classList.add(isFlagged ? 'hint_wrong' : 'hint_safe');
                  if (probsOverHighlights && !isFlagged) {
                    el.setAttribute('data-prob', '0');
                  }
                } else if (p === 1) {
                  if (!isFlagged) {
                    el.classList.add('hint_mine');
                    if (probsOverHighlights) {
                      el.setAttribute('data-prob', '100');
                    }
                  }
                } else {
                  el.setAttribute(
                    'data-prob',
                    formatProbabilityLabel(p, probInfo.isEstimated),
                  );
                }
              }
            }
            break;
          }
        }
        const conf = this.cellConfidence[i];
        if (conf) {
          if (isLowConfidenceEntry(conf)) {
            el.classList.add('ocr_uncertain');
          }
          const confTooltip =
            isLowConfidenceEntry(conf) || conf.candidates.length > 1
              ? formatConfidenceTooltip(conf)
              : undefined;
          if (baseTooltip && confTooltip) {
            setTooltip(el, `${baseTooltip}\n${confTooltip}`);
          } else {
            setTooltip(el, baseTooltip ?? confTooltip);
          }
        } else if (baseTooltip) {
          setTooltip(el, baseTooltip);
        }
        if (
          this.selection &&
          x >= this.selection.x0 &&
          x <= this.selection.x1 &&
          y >= this.selection.y0 &&
          y <= this.selection.y1
        ) {
          el.classList.add('selected');
        }
      }
      this.minesInput.value = String(this.viewMineCount);
      this.callbacks.onMineCountChanged(this.viewMineCount - flagCount);
      return;
    }

    const probs = showProbs
      ? (precomputedProbs ?? this.cachedProbs)
      : undefined;
    let mineCount = 0;
    for (let i = 0; i < this.cellElements.length; i++) {
      const el = this.cellElements[i];
      const cell = this.cellData[i];
      const x = i % this.width;
      const y = Math.floor(i / this.width);
      const isStart =
        this.startPos !== undefined &&
        this.startPos.x === x &&
        this.startPos.y === y;

      if (!cell.isWall && cell.isMine) mineCount++;

      el.className = 'cell';
      if (this.mobilePickerCellIndex === i) {
        el.classList.add('picker_target');
      }
      el.textContent = '';
      delete el.dataset['count'];
      el.removeAttribute('data-prob');
      applyHighlightCellStyle(
        el,
        normalizeHighlightCell(this.highlightCells[i]),
      );

      if (cell.isWall) {
        el.classList.add('wall');
      } else {
        if (isStart) {
          el.classList.add('start_hint');
        }
        const adj = cell.isMine ? 0 : this.countAdjacentMines(x, y);
        if (cell.openState === OpenState.OPENED) {
          el.classList.add('open');
          if (cell.isMine) {
            el.classList.add('mine');
          } else if (adj > 0) {
            el.classList.add(`n${adj}`);
            el.textContent = String(adj);
          }
        } else {
          el.classList.add('closed');
          const isFlagged = cell.openState === OpenState.FLAGGED;
          if (isFlagged) {
            el.classList.add('flagged');
          }
          if (showProbs) {
            const probInfo = probs?.[i];
            if (probInfo !== undefined) {
              const p = probInfo.probability;
              if (p === 0) {
                el.classList.add(isFlagged ? 'hint_wrong' : 'hint_safe');
                if (probsOverHighlights && !isFlagged) {
                  el.setAttribute('data-prob', '0');
                }
              } else if (p === 1) {
                if (!isFlagged) {
                  el.classList.add('hint_mine');
                  if (probsOverHighlights) {
                    el.setAttribute('data-prob', '100');
                  }
                }
              } else {
                el.setAttribute(
                  'data-prob',
                  formatProbabilityLabel(p, probInfo.isEstimated),
                );
              }
            }
          } else {
            if (isFlagged) {
              if (!cell.isMine) {
                el.classList.add('wrong');
                if (adj > 0) {
                  el.classList.add('translucent_count');
                  el.dataset['count'] = String(adj);
                }
              }
            } else if (cell.isMine) {
              el.classList.add('mine');
            } else if (adj > 0) {
              el.classList.add('translucent_count');
              el.dataset['count'] = String(adj);
            }
          }
        }
      }
      if (
        this.selection &&
        x >= this.selection.x0 &&
        x <= this.selection.x1 &&
        y >= this.selection.y0 &&
        y <= this.selection.y1
      ) {
        el.classList.add('selected');
      }
    }
    this.minesInput.value = String(mineCount);
    this.callbacks.onMineCountChanged(mineCount);
  }

  private replaceUrlState(): void {
    const nextUrl = this.buildBuilderUrl();
    if (new URL(nextUrl).search !== this.win.location.search) {
      this.win.history.replaceState(this.getCurrentHistoryState(), '', nextUrl);
    }
  }

  private pushUrlState(): void {
    const nextUrl = this.buildBuilderUrl();
    if (new URL(nextUrl).search !== this.win.location.search) {
      this.historyStep += 1;
      this.historyMaxStep = this.historyStep;
      const state = this.getCurrentHistoryState();
      delete state['builderSelection'];
      state['builderSession'] = this.historySessionId;
      state['builderStep'] = this.historyStep;
      this.win.history.pushState(state, '', nextUrl);
      this.callbacks.onHistoryStateChanged?.();
    }
  }

  private ensureBuilderWorker(): BuilderWorker {
    if (!this.builderWorker) {
      this.builderWorker = new BuilderWorker();
      this.builderWorker.setListener(msg => this.handleWorkerResponse(msg));
      this.builderWorker.setSampleListener(msg =>
        this.handleSampleWorkerResponse(msg),
      );
    }
    return this.builderWorker;
  }

  private clearAnalyzingTimer(): void {
    if (this.analyzingTimer !== undefined) {
      clearTimeout(this.analyzingTimer);
      this.analyzingTimer = undefined;
    }
  }

  private scheduleAnalyzingLabel(): void {
    this.clearAnalyzingTimer();
    this.analyzingTimer = setTimeout(() => {
      this.analyzingTimer = undefined;
      this.boardStatsEl.textContent = 'Analyzing…';
    }, 150);
  }

  private handleWorkerResponse(
    msg: AnalyzeBoardResponse | AnalyzeViewResponse,
  ): void {
    if (!this.active || msg.jobId !== this.activeJobId) {
      return;
    }
    this.clearAnalyzingTimer();
    if (msg.type === 'ANALYZE_BOARD') {
      this.applyBoardWorkerResponse(msg);
    } else {
      this.applyViewWorkerResponse(msg);
    }
  }

  /**
   * Returns the latest analyzed starting difficulty score in Mine Layout mode,
   * or `undefined` when unavailable or stale.
   */
  getDifficultyScore(): number | undefined {
    return this.mode === 'BOARD' ? this.lastDifficultyScore : undefined;
  }

  private applyBoardWorkerResponse(msg: AnalyzeBoardResponse): void {
    if (msg.probs !== undefined) {
      this.cachedProbs = msg.probs;
    }
    if (this.shouldShowProbabilities()) {
      this.updateAllCells(this.cachedProbs);
    }
    if (!msg.ok || msg.bbbv === undefined) {
      this.lastDifficultyScore = undefined;
      this.boardStatsEl.textContent = 'Analysis unavailable';
      return;
    }
    const suffix = msg.needsPhase2 ? ' · Analyzing…' : '';
    if (!msg.hasStart) {
      this.lastDifficultyScore = undefined;
      this.boardStatsEl.textContent = `3BV: ${msg.bbbv} · Set a start cell for difficulty & peak level${suffix}`;
    } else if (!msg.startValid) {
      this.lastDifficultyScore = undefined;
      this.boardStatsEl.textContent = `3BV: ${msg.bbbv} · Invalid start cell`;
    } else {
      this.lastDifficultyScore = msg.score ?? 0;
      const peakLabel =
        msg.peak !== undefined
          ? (PRACTICE_LEVEL_LABELS[msg.peak] ?? String(msg.peak))
          : 'Trivial';
      const guesses = msg.guesses ?? 0;
      const guessLabel =
        guesses === 0
          ? 'No-Guess'
          : guesses === 1
            ? '1 guess required'
            : `${guesses} guesses required`;
      this.boardStatsEl.textContent =
        [
          `Difficulty: ${(msg.score ?? 0).toFixed(2)}`,
          `3BV: ${msg.bbbv}`,
          `Peak: ${peakLabel}`,
          guessLabel,
        ].join(' · ') + suffix;
    }
    if (msg.needsPhase2) {
      this.ensureBuilderWorker().submit({
        type: 'ANALYZE_BOARD',
        jobId: msg.jobId,
        phase: 2,
        width: this.width,
        height: this.height,
        cellData: this.cellData.map(c => ({...c})),
        startPos: this.startPos ? {...this.startPos} : undefined,
        computeProbs: this.shouldShowProbabilities(),
      });
    }
  }

  private applyViewWorkerResponse(msg: AnalyzeViewResponse): void {
    const conflicts = msg.conflicts ?? [];
    const invalidSet = new Set<number>();
    const witnessSet = new Set<number>();
    const mineSet = new Set<number>();
    let suppressedUnshrunk = false;
    if (conflicts.length > 0) {
      for (const conflict of conflicts) {
        for (const idx of conflict.witnesses) {
          witnessSet.add(idx);
          invalidSet.add(idx);
        }
        for (const idx of conflict.suspectMines) {
          mineSet.add(idx);
          invalidSet.add(idx);
        }
        if (!conflict.isMinimal && conflict.witnesses.length > 0) {
          // Don't flood the board with an unshrunk component when QuickXplain
          // timed out and we already have exact propagation witness cell(s).
          suppressedUnshrunk = true;
        } else {
          for (const idx of conflict.cells) {
            invalidSet.add(idx);
          }
        }
      }
    } else {
      for (const idx of msg.invalidIndices) invalidSet.add(idx);
    }
    this.invalidCellIndices = invalidSet;
    this.invalidWitnessIndices = witnessSet;
    this.invalidMineIndices = mineSet;

    const editableMin = msg.hardMin ?? msg.minFound;
    const editableMax = msg.hardMax ?? msg.maxFound;
    this.viewMinMines = editableMin;
    this.viewMaxMines = editableMax;
    this.minesInput.min = String(editableMin);
    this.minesInput.max = String(editableMax);

    const prevMines = this.viewMineCount;
    this.viewMineCount = msg.clampedMineCount;
    let clampedChanged = this.viewMineCount !== prevMines;

    if (
      this.autoPickImportedMineCount &&
      msg.boundsExact &&
      msg.minFound <= msg.maxFound
    ) {
      this.autoPickImportedMineCount = false;
      const midpoint = Math.round((msg.minFound + msg.maxFound) / 2);
      if (midpoint !== this.viewMineCount) {
        this.viewMineCount = midpoint;
        this.minesInput.value = String(midpoint);
        clampedChanged = true;
        this.replaceUrlState();
        this.runViewAnalysis();
        return;
      }
    }

    if (msg.probs !== undefined) {
      this.cachedProbs = msg.probs;
    } else if (msg.status !== 'valid') {
      this.cachedProbs = undefined;
    }
    this.setViewValidity(msg.status);
    this.updateAllCells(
      this.shouldShowProbabilities() ? this.cachedProbs : undefined,
    );

    const rangeLabel = msg.boundsExact
      ? `${msg.minFound}–${msg.maxFound}`
      : `${msg.minFound}–${msg.maxFound} (approx)`;
    const suffix = msg.needsPhase2 ? ' · Analyzing…' : '';
    const diagStatus = msg.diagnosisStatus;

    if (diagStatus === 'contradiction' && conflicts.length > 0) {
      const totalCells = this.invalidCellIndices.size;
      const witnessCount = this.invalidWitnessIndices.size;
      const mineCount = this.invalidMineIndices.size;
      const dashedCount = Math.max(0, totalCells - witnessCount - mineCount);
      const hasWitness = witnessCount > 0;
      const hasMore = conflicts.some(c => c.hasAdditionalConflicts);
      const anyNonMinimal = conflicts.some(c => !c.isMinimal);
      const moreNote = hasMore ? ' · more conflicts remain' : '';
      const otherParts: string[] = [];
      if (mineCount > 0) {
        otherParts.push(
          `the ${mineCount} suspect mine${mineCount === 1 ? '' : 's'}`,
        );
      }
      if (dashedCount > 0) {
        otherParts.push(
          mineCount > 0
            ? `${dashedCount} dashed cell${dashedCount === 1 ? '' : 's'}`
            : 'the dashed cells',
        );
      }
      const otherSummary = otherParts.join(' and ');
      if (anyNonMinimal) {
        if (suppressedUnshrunk) {
          const minNote = msg.needsPhase2
            ? ' (minimizing…)'
            : ' (minimization timed out)';
          this.boardStatsEl.textContent =
            `Invalid · Conflict at ${witnessCount} bold cell${witnessCount === 1 ? '' : 's'} — verify ${witnessCount === 1 ? 'it' : 'them'} first${minNote}${moreNote}` +
            suffix;
        } else {
          const minNote = msg.needsPhase2 ? ' (minimizing…)' : ' (partial)';
          this.boardStatsEl.textContent =
            `Invalid · Conflict subset of ${totalCells} cell${totalCells === 1 ? '' : 's'}${minNote}${moreNote}` +
            suffix;
        }
      } else if (conflicts.length === 1) {
        this.boardStatsEl.textContent = hasWitness
          ? `Invalid · Conflict culminates at bold cell (${totalCells} cell${totalCells === 1 ? '' : 's'} total)${otherSummary ? ` — check it first, then ${otherSummary}` : ''}${moreNote}` +
            suffix
          : `Invalid · These ${totalCells} cell${totalCells === 1 ? '' : 's'} conflict${mineCount > 0 ? ` (including ${mineCount} suspect mine${mineCount === 1 ? '' : 's'})` : ''} — change or clear at least one${moreNote}` +
            suffix;
      } else {
        this.boardStatsEl.textContent =
          `Invalid · ${conflicts.length} separate conflicts (${totalCells} cells${mineCount > 0 ? `, ${mineCount} suspect mine${mineCount === 1 ? '' : 's'}` : ''})${hasWitness ? ' — start with the bold cell(s)' : ''}${moreNote}` +
          suffix;
      }
    } else if (diagStatus === 'global_mine_count') {
      this.boardStatsEl.textContent =
        `Invalid · ${this.viewMineCount} mines requested · Valid range: ${rangeLabel}` +
        suffix;
    } else if (msg.invalidIndices.length > 0) {
      const n = msg.invalidIndices.length;
      this.boardStatsEl.textContent =
        `Invalid board · ${n} contradictory cell${n === 1 ? '' : 's'} · Mines: ${rangeLabel}` +
        suffix;
    } else if (msg.status === 'invalid') {
      const rangePrefix = msg.boundsExact ? 'Valid range' : 'Range';
      this.boardStatsEl.textContent =
        `Invalid · ${this.viewMineCount} mines requested · ${rangePrefix}: ${rangeLabel}` +
        suffix;
    } else if (msg.status === 'unknown') {
      this.boardStatsEl.textContent =
        `Unverified (timed out) · Mines: ${this.viewMineCount} (range ${rangeLabel})` +
        suffix;
    } else {
      const parts = [
        `Valid · Mines: ${this.viewMineCount} (range ${rangeLabel})`,
      ];
      if (msg.safeCount > 0 || msg.mineCount > 0) {
        parts.push(`${msg.safeCount} safe, ${msg.mineCount} mines`);
      }
      this.boardStatsEl.textContent = parts.join(' · ') + suffix;
    }
    if (clampedChanged) {
      this.replaceUrlState();
    }
    if (msg.needsPhase2) {
      this.ensureBuilderWorker().submit({
        type: 'ANALYZE_VIEW',
        jobId: msg.jobId,
        phase: 2,
        width: this.width,
        height: this.height,
        viewCells: this.viewCells.map(cloneViewCell),
        mineCount: this.viewMineCount,
        computeProbs: this.shouldShowProbabilities(),
      });
    }
  }

  setConfidenceData(
    confidence: (MineScribeCellEntry | undefined)[],
    autoPickMineCount = false,
  ): void {
    this.cellConfidence = confidence.slice(0, this.width * this.height);
    if (autoPickMineCount) {
      this.autoPickImportedMineCount = true;
    }
    this.syncConfidenceUi();
    this.updateAllCells();
  }

  clearConfidenceData(): void {
    this.cellConfidence = [];
    this.syncConfidenceUi();
    this.updateAllCells();
  }

  private syncConfidenceUi(): void {
    const hasAny = this.cellConfidence.some(c => isLowConfidenceEntry(c));
    this.body.classList.toggle('has-ocr-confidence', hasAny);
  }

  private scheduleAnalysis(): void {
    if (this.analysisTimer !== undefined) {
      clearTimeout(this.analysisTimer);
    }
    this.analysisTimer = setTimeout(() => {
      this.analysisTimer = undefined;
      if (this.mode === 'VIEW') {
        this.runViewAnalysis();
      } else {
        this.runAnalysis();
      }
    }, ANALYSIS_DEBOUNCE_MS);
  }

  private runViewAnalysis(): void {
    this.lastDifficultyScore = undefined;
    const jobId = this.ensureBuilderWorker().nextJobId();
    this.activeJobId = jobId;
    this.scheduleAnalyzingLabel();
    this.ensureBuilderWorker().submit({
      type: 'ANALYZE_VIEW',
      jobId,
      phase: 1,
      width: this.width,
      height: this.height,
      viewCells: this.viewCells.map(cloneViewCell),
      mineCount: this.viewMineCount,
      computeProbs: this.shouldShowProbabilities(),
    });
  }

  private runAnalysis(): void {
    this.lastDifficultyScore = undefined;
    const jobId = this.ensureBuilderWorker().nextJobId();
    this.activeJobId = jobId;
    this.scheduleAnalyzingLabel();
    this.ensureBuilderWorker().submit({
      type: 'ANALYZE_BOARD',
      jobId,
      phase: 1,
      width: this.width,
      height: this.height,
      cellData: this.cellData.map(c => ({...c})),
      startPos: this.startPos ? {...this.startPos} : undefined,
      computeProbs: this.shouldShowProbabilities(),
    });
  }
}
