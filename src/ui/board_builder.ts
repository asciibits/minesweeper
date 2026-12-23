import {
  Board,
  Cell,
  Dimensions,
  MineField,
  Point,
} from 'minesweeper_solver_wasm';
import {Position} from '../minesweeper/game_engine.js';
import {
  KnownBoardState,
  KnownCell,
  OpenState,
  encodeBoardState,
} from '../minesweeper/minesweeper_storage.js';
import {PRACTICE_LEVEL_LABELS, buildBoardUrl} from './url_share_controller.js';
import {formatProbabilityLabel} from './hint_controller.js';

type BoardBrush = 'MINE' | 'WALL' | 'OPEN' | 'CLOSED' | 'FLAG' | 'START';
type MouseSlot = 'left' | 'right' | 'middle';

interface BrushSpec {
  id: BoardBrush;
  label: string;
  swatchClass: string;
  icon?: string;
  text?: string;
}

const BOARD_BRUSHES: BrushSpec[] = [
  {id: 'MINE', label: 'Mine', swatchClass: 'mine', icon: './images/mine.svg'},
  {id: 'WALL', label: 'Wall', swatchClass: 'wall'},
  {id: 'OPEN', label: 'Open', swatchClass: 'open'},
  {id: 'CLOSED', label: 'Closed', swatchClass: 'empty'},
  {id: 'FLAG', label: 'Flag', swatchClass: 'flag', icon: './images/flag.svg'},
  {id: 'START', label: 'Start', swatchClass: 'start', text: 'S'},
];

const MAX_DIM = 100;
const ANALYSIS_DEBOUNCE_MS = 120;
const ANALYSIS_TIMEOUT_MS = 250;

function makeEmptyCell(): KnownCell {
  return {isMine: false, openState: OpenState.CLOSED};
}

function clampDim(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), MAX_DIM);
}

export interface BoardBuilderCallbacks {
  onMineCountChanged: (mineCount: number) => void;
  onDimensionsChanged: (width: number, height: number) => void;
  onStructuralEdit: () => void;
  hasOpenOverlay: () => boolean;
  getActivePracticeLevel: () => number | undefined;
}

export interface BoardBuilderResult {
  state: KnownBoardState;
  startPos?: Position;
  dirty: boolean;
}

/**
 * Integrated Board Builder controller that mounts directly onto `index.html`'s
 * shared `#minefield`, `#board_menu`, `#mines_remaining`, and `#board_stats`
 * elements when `body.builder-mode` (`?builder=1`) is active.
 */
export class BoardBuilderController {
  private active = false;
  private dirty = false;
  private width = 9;
  private height = 9;
  private cellData: KnownCell[] = [];
  private startPos?: Position;

  private autoFloodZeros = true;
  private touchPaint = true;
  private altProbabilitiesActive = false;

  private readonly bindings: Record<MouseSlot, BoardBrush> = {
    left: 'MINE',
    right: 'OPEN',
    middle: 'WALL',
  };

  private cellElements: HTMLButtonElement[] = [];
  private focusedIndex = 0;

  private selection?: {x0: number; y0: number; x1: number; y1: number};
  private selectionDrag?: {anchorX: number; anchorY: number};
  private selectionAnchor?: Position;

  private dragState?: {
    slot: MouseSlot;
    brush: BoardBrush;
    erase: boolean;
    changed: boolean;
    lastIndex: number;
  };

  private analysisTimer?: ReturnType<typeof setTimeout>;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private abortController?: AbortController;

  private readonly body: HTMLBodyElement;
  private readonly gridEl: HTMLElement;
  private readonly boardStatsEl: HTMLElement;
  private readonly paletteEl: HTMLElement;
  private readonly minesInput: HTMLInputElement;
  private readonly autoFloodInput: HTMLInputElement;
  private readonly touchPaintInput: HTMLInputElement;
  private readonly touchPanInput: HTMLInputElement;
  private readonly selectionBar: HTMLElement;
  private readonly selectionLabel: HTMLElement;
  private readonly toastEl: HTMLElement;

  constructor(
    private readonly win: Window,
    private readonly callbacks: BoardBuilderCallbacks,
  ) {
    const doc = win.document;
    this.body = doc.body as HTMLBodyElement;
    this.gridEl = doc.getElementById('minefield') as HTMLElement;
    this.boardStatsEl = doc.getElementById('board_stats') as HTMLElement;
    this.paletteEl = doc.getElementById('builder_palette') as HTMLElement;
    this.minesInput = doc.getElementById('mines') as HTMLInputElement;
    this.autoFloodInput = doc.getElementById(
      'builder_auto_flood',
    ) as HTMLInputElement;
    this.touchPaintInput = doc.getElementById(
      'builder_touch_paint',
    ) as HTMLInputElement;
    this.touchPanInput = doc.getElementById(
      'builder_touch_pan',
    ) as HTMLInputElement;
    this.selectionBar = doc.getElementById(
      'builder_selection_bar',
    ) as HTMLElement;
    this.selectionLabel = doc.getElementById(
      'builder_selection_label',
    ) as HTMLElement;
    this.toastEl = doc.getElementById('builder_toast') as HTMLElement;
  }

  isActive(): boolean {
    return this.active;
  }

  isDirty(): boolean {
    return this.dirty;
  }

  getStartPos(): Position | undefined {
    return this.startPos ? {...this.startPos} : undefined;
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

  activate(state: KnownBoardState, startPos?: Position): void {
    this.active = true;
    this.dirty = false;
    this.altProbabilitiesActive = false;
    this.autoFloodZeros = this.autoFloodInput.checked;
    this.touchPaint = this.touchPaintInput.checked;
    this.body.classList.add('builder-mode');
    this.minesInput.disabled = true;
    this.gridEl.classList.toggle('paint_touch', this.touchPaint);

    this.loadState(state, startPos);
    this.bindEvents();
    this.renderPalette();
    this.rebuildGrid();
    this.scheduleAnalysis();
  }

  deactivate(): BoardBuilderResult {
    const result: BoardBuilderResult = {
      state: this.getKnownBoardState(),
      startPos: this.getStartPos(),
      dirty: this.dirty,
    };
    this.active = false;
    this.abortController?.abort();
    this.abortController = undefined;
    if (this.analysisTimer !== undefined) {
      clearTimeout(this.analysisTimer);
      this.analysisTimer = undefined;
    }
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
      this.toastTimer = undefined;
    }
    this.selection = undefined;
    this.selectionDrag = undefined;
    this.selectionAnchor = undefined;
    this.dragState = undefined;
    this.altProbabilitiesActive = false;
    this.selectionBar.hidden = true;
    this.toastEl.hidden = true;
    this.gridEl.classList.remove('paint_touch');
    this.body.classList.remove('builder-mode');
    this.minesInput.disabled = false;
    return result;
  }

  loadFromState(state: KnownBoardState, startPos?: Position): void {
    const prevW = this.width;
    const prevH = this.height;
    this.loadState(state, startPos);
    if (this.width !== prevW || this.height !== prevH) {
      this.rebuildGrid();
    } else {
      this.updateAllCells();
    }
    this.scheduleAnalysis();
  }

  handleReset(): void {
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

  handleResize(newWidth: number, newHeight: number): void {
    const clampedW = clampDim(newWidth, this.width);
    const clampedH = clampDim(newHeight, this.height);
    if (clampedW === this.width && clampedH === this.height) {
      return;
    }
    const nextCells = Array.from({length: clampedW * clampedH}, makeEmptyCell);
    const copyW = Math.min(this.width, clampedW);
    const copyH = Math.min(this.height, clampedH);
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
    const encoded = encodeBoardState(this.getKnownBoardState());
    const {url} = buildBoardUrl({
      href: this.win.location.href,
      state: includeViewState ? encoded : {boardId: encoded.boardId},
      accumulatedElapsedTime: 0,
      builderMode: false,
    });
    if (!includeViewState && this.startPos) {
      url.searchParams.set('start', `${this.startPos.x},${this.startPos.y}`);
    }
    return url.toString();
  }

  buildBuilderUrl(): string {
    const encoded = encodeBoardState(this.getKnownBoardState());
    const {url} = buildBoardUrl({
      href: this.win.location.href,
      state: encoded,
      accumulatedElapsedTime: 0,
      activePracticeLevel: this.callbacks.getActivePracticeLevel(),
      builderMode: true,
      startPos: this.startPos,
    });
    return url.toString();
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.hidden = false;
    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
      this.toastTimer = undefined;
    }, 2000);
  }

  private markStructuralEdit(): void {
    if (!this.dirty) {
      this.dirty = true;
      this.callbacks.onStructuralEdit();
    }
  }

  private loadState(state: KnownBoardState, startPos?: Position): void {
    this.width = clampDim(state.width, 9);
    this.height = clampDim(state.height, 9);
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
      startPos.y < this.height &&
      !this.cellData[startPos.y * this.width + startPos.x].isWall &&
      !this.cellData[startPos.y * this.width + startPos.x].isMine
        ? {x: startPos.x, y: startPos.y}
        : undefined;
    this.focusedIndex = 0;
    this.callbacks.onDimensionsChanged(this.width, this.height);
  }

  private bindEvents(): void {
    this.abortController?.abort();
    const ac = new AbortController();
    this.abortController = ac;
    const opts = {signal: ac.signal};
    const doc = this.win.document;

    this.autoFloodInput.addEventListener(
      'change',
      () => {
        this.autoFloodZeros = this.autoFloodInput.checked;
      },
      opts,
    );
    this.touchPaintInput.addEventListener(
      'change',
      () => {
        if (this.touchPaintInput.checked) this.setTouchTool(true);
      },
      opts,
    );
    this.touchPanInput.addEventListener(
      'change',
      () => {
        if (this.touchPanInput.checked) this.setTouchTool(false);
      },
      opts,
    );

    this.paletteEl.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        const cur = BOARD_BRUSHES.findIndex(b => b.id === this.bindings.left);
        const dir = e.deltaY >= 0 ? 1 : -1;
        const next = (cur + dir + BOARD_BRUSHES.length) % BOARD_BRUSHES.length;
        this.bindings.left = BOARD_BRUSHES[next].id;
        this.renderPalette();
      },
      {passive: false, signal: ac.signal},
    );

    doc
      .getElementById('builder_sel_fill')
      ?.addEventListener('click', () => this.fillSelection(), opts);
    doc
      .getElementById('builder_sel_clear')
      ?.addEventListener('click', () => this.clearSelectionCells(), opts);
    doc
      .getElementById('builder_sel_invert')
      ?.addEventListener('click', () => this.invertSelectionMines(), opts);
    doc
      .getElementById('builder_sel_crop')
      ?.addEventListener('click', () => this.cropToSelection(), opts);
    doc
      .getElementById('builder_sel_deselect')
      ?.addEventListener('click', () => this.setSelection(undefined), opts);

    this.gridEl.addEventListener(
      'pointerdown',
      e => this.handleGridPointerDown(e),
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
      'keydown',
      e => this.handleGridKeyDown(e),
      opts,
    );
    this.win.addEventListener(
      'keydown',
      e => this.handleGlobalKeyDown(e),
      opts,
    );
    this.win.addEventListener(
      'keyup',
      e => {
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
        if (this.altProbabilitiesActive) {
          this.setAltProbabilitiesActive(false);
        }
      },
      opts,
    );
  }

  private setTouchTool(paint: boolean): void {
    this.touchPaint = paint;
    this.touchPaintInput.checked = paint;
    this.touchPanInput.checked = !paint;
    this.gridEl.classList.toggle('paint_touch', paint);
  }

  private renderPalette(): void {
    const active = this.bindings;
    const doc = this.win.document;
    this.paletteEl.replaceChildren();

    for (const brush of BOARD_BRUSHES) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'builder_brush';
      btn.dataset['brush'] = brush.id;
      btn.setAttribute('aria-label', brush.label);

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

      const label = doc.createElement('span');
      label.textContent = brush.label;
      btn.appendChild(label);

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
        this.bindings.left = brush.id;
        this.renderPalette();
      });
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        this.bindings.right = brush.id;
        this.renderPalette();
      });
      btn.addEventListener('auxclick', e => {
        if (e.button === 1) {
          e.preventDefault();
          this.bindings.middle = brush.id;
          this.renderPalette();
        }
      });

      this.paletteEl.appendChild(btn);
    }
  }

  private getCellIndexFromTarget(target: EventTarget | null): number {
    if (!(target instanceof HTMLElement)) return -1;
    const cellEl = target.closest<HTMLElement>('.cell');
    if (!cellEl || !this.gridEl.contains(cellEl)) return -1;
    const idx = Number(cellEl.dataset['index']);
    return Number.isInteger(idx) && idx >= 0 && idx < this.cellData.length
      ? idx
      : -1;
  }

  private handleGridPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'touch' && !this.touchPaint) {
      return;
    }
    const idx = this.getCellIndexFromTarget(e.target);
    if (idx < 0) return;

    let slot: MouseSlot;
    if (e.button === 2) slot = 'right';
    else if (e.button === 1) slot = 'middle';
    else if (e.button === 0) slot = 'left';
    else return;

    e.preventDefault();
    if (e.shiftKey && e.button === 0) {
      const x = idx % this.width;
      const y = Math.floor(idx / this.width);
      this.selectionDrag = {anchorX: x, anchorY: y};
      this.selectionAnchor = {x, y};
      this.setSelection({x0: x, y0: y, x1: x, y1: y});
      this.setFocusedIndex(idx);
      return;
    }
    if (this.selection) {
      this.setSelection(undefined);
    }
    const brush = this.bindings[slot];
    const erase = this.isBrushActiveOnCell(brush, idx);
    this.dragState = {slot, brush, erase, changed: false, lastIndex: -1};
    this.applyBrushToCell(idx, brush, erase);
    this.dragState.lastIndex = idx;
    this.setFocusedIndex(idx);
  }

  private handleGridPointerMove(e: PointerEvent): void {
    if (this.selectionDrag) {
      const el = this.win.document.elementFromPoint(e.clientX, e.clientY);
      const idx = this.getCellIndexFromTarget(el);
      if (idx < 0) return;
      const x = idx % this.width;
      const y = Math.floor(idx / this.width);
      this.setSelection({
        x0: Math.min(this.selectionDrag.anchorX, x),
        y0: Math.min(this.selectionDrag.anchorY, y),
        x1: Math.max(this.selectionDrag.anchorX, x),
        y1: Math.max(this.selectionDrag.anchorY, y),
      });
      return;
    }
    if (!this.dragState) return;
    if (e.pointerType === 'touch' && !this.touchPaint) return;
    const el = this.win.document.elementFromPoint(e.clientX, e.clientY);
    const idx = this.getCellIndexFromTarget(el);
    if (idx < 0 || idx === this.dragState.lastIndex) return;
    this.applyBrushToCell(idx, this.dragState.brush, this.dragState.erase);
    this.dragState.lastIndex = idx;
  }

  private finishDrag(): void {
    this.selectionDrag = undefined;
    if (!this.dragState) return;
    const {changed} = this.dragState;
    this.dragState = undefined;
    if (changed) {
      this.pushUrlState();
      this.scheduleAnalysis();
    }
  }

  private isBrushActiveOnCell(brush: BoardBrush, idx: number): boolean {
    const cell = this.cellData[idx];
    const x = idx % this.width;
    const y = Math.floor(idx / this.width);
    switch (brush) {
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
    brush: BoardBrush,
    erase: boolean,
  ): void {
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

    switch (brush) {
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
            clearStartIfHere();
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
          clearStartIfHere();
          changed = true;
          structural = true;
        }
        break;
      case 'OPEN':
        if (erase) {
          if (cell.openState === OpenState.OPENED) {
            cell.openState = OpenState.CLOSED;
            changed = true;
          }
        } else if (!cell.isWall && !cell.isMine) {
          if (cell.openState !== OpenState.OPENED) {
            cell.openState = OpenState.OPENED;
            changed = true;
          }
          if (this.autoFloodZeros && this.countAdjacentMines(x, y) === 0) {
            if (this.floodOpenZeros(x, y)) changed = true;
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
      this.updateAllCells();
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
    let x = idx % this.width;
    let y = Math.floor(idx / this.width);
    switch (e.key) {
      case 'ArrowUp':
        y = Math.max(0, y - 1);
        break;
      case 'ArrowDown':
        y = Math.min(this.height - 1, y + 1);
        break;
      case 'ArrowLeft':
        x = Math.max(0, x - 1);
        break;
      case 'ArrowRight':
        x = Math.min(this.width - 1, x + 1);
        break;
      case ' ':
      case 'Enter': {
        e.preventDefault();
        const brush = this.bindings.left;
        const erase = this.isBrushActiveOnCell(brush, idx);
        this.applyBrushToCell(idx, brush, erase);
        this.pushUrlState();
        this.scheduleAnalysis();
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    const nextIdx = y * this.width + x;
    if (e.shiftKey) {
      const anchor = this.selectionAnchor ?? {
        x: idx % this.width,
        y: Math.floor(idx / this.width),
      };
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
    this.cellElements[nextIdx]?.focus();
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
      this.selection &&
      !this.callbacks.hasOpenOverlay()
    ) {
      e.preventDefault();
      this.setSelection(undefined);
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
    }
  }

  private clearSelectionState(): void {
    this.selection = undefined;
    this.selectionAnchor = undefined;
    this.selectionBar.hidden = true;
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
      this.selectionLabel.textContent = `${w}\u00d7${h} (${w * h})`;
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

  private fillSelection(): void {
    if (!this.selection) return;
    const brush = this.bindings.left;
    const prevFlood = this.autoFloodZeros;
    this.autoFloodZeros = false;
    try {
      this.forEachSelectedIndex(idx => {
        this.applyBrushToCell(idx, brush, false);
      });
    } finally {
      this.autoFloodZeros = prevFlood;
    }
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  private clearSelectionCells(): void {
    if (!this.selection) return;
    this.forEachSelectedIndex(idx => {
      const cell = this.cellData[idx];
      if (cell.isMine || cell.isWall) this.markStructuralEdit();
      cell.isMine = false;
      cell.isWall = false;
      cell.openState = OpenState.CLOSED;
      const x = idx % this.width;
      const y = Math.floor(idx / this.width);
      if (this.startPos && this.startPos.x === x && this.startPos.y === y) {
        this.startPos = undefined;
      }
    });
    this.updateAllCells();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  private invertSelectionMines(): void {
    if (!this.selection) return;
    this.forEachSelectedIndex(idx => {
      const cell = this.cellData[idx];
      if (cell.isWall) return;
      cell.isMine = !cell.isMine;
      this.markStructuralEdit();
      if (cell.isMine) {
        if (cell.openState === OpenState.OPENED) {
          cell.openState = OpenState.CLOSED;
        }
        const x = idx % this.width;
        const y = Math.floor(idx / this.width);
        if (this.startPos && this.startPos.x === x && this.startPos.y === y) {
          this.startPos = undefined;
        }
      }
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
    this.updateAllCells();
  }

  private computeProbabilities():
    Array<{probability: number; isEstimated: boolean} | undefined> | undefined {
    const size = this.width * this.height;
    const probs = new Array<
      {probability: number; isEstimated: boolean} | undefined
    >(size).fill(undefined);
    let mineCount = 0;
    const cells: Cell[] = [];
    for (let y = 0, idx = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, idx++) {
        const c = this.cellData[idx];
        if (c.isWall) {
          cells.push(Cell.wall(new Point(x, y)));
        } else if (c.isMine) {
          mineCount++;
        } else if (c.openState === OpenState.OPENED) {
          // NOTE: Flags are strictly player marks and are NOT passed as mines.
          cells.push(
            Cell.opened(new Point(x, y), this.countAdjacentMines(x, y)),
          );
        }
      }
    }
    let field: MineField | undefined;
    try {
      field = MineField.from_cells(
        new Dimensions(this.width, this.height),
        mineCount,
        cells,
      );
      field.calculate_probabilities_with_timeout(150);
      for (let y = 0, idx = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++, idx++) {
          const c = this.cellData[idx];
          if (c.isWall || (c.openState === OpenState.OPENED && !c.isMine)) {
            continue;
          }
          const prob = field.cell_probability(new Point(x, y));
          try {
            const value = prob.value();
            if (value !== undefined) {
              probs[idx] = {probability: value, isEstimated: !prob.is_exact()};
            }
          } finally {
            prob.free();
          }
        }
      }
      return probs;
    } catch {
      return undefined;
    } finally {
      field?.free();
    }
  }

  private updateAllCells(): void {
    const showProbs = this.altProbabilitiesActive;
    const probs = showProbs ? this.computeProbabilities() : undefined;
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
      el.textContent = '';
      delete el.dataset['count'];
      el.removeAttribute('data-prob');

      if (cell.isWall) {
        el.classList.add('wall');
      } else {
        if (isStart) {
          el.classList.add('start_hint');
        }
        const adj = cell.isMine ? 0 : this.countAdjacentMines(x, y);
        if (cell.openState === OpenState.OPENED && !cell.isMine) {
          el.classList.add('open');
          if (adj > 0) {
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
              } else if (p === 1) {
                if (!isFlagged) {
                  el.classList.add('hint_mine');
                }
              } else {
                el.setAttribute(
                  'data-prob',
                  formatProbabilityLabel(p, probInfo.isEstimated),
                );
              }
            }
          } else {
            if (cell.isMine) {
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

  private pushUrlState(): void {
    const nextUrl = this.buildBuilderUrl();
    if (new URL(nextUrl).search !== this.win.location.search) {
      this.win.history.pushState(null, '', nextUrl);
    }
  }

  private scheduleAnalysis(): void {
    if (this.analysisTimer !== undefined) {
      clearTimeout(this.analysisTimer);
    }
    this.analysisTimer = setTimeout(() => {
      this.analysisTimer = undefined;
      this.runAnalysis();
    }, ANALYSIS_DEBOUNCE_MS);
  }

  private runAnalysis(): void {
    const mines: Point[] = [];
    const walls: Point[] = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const c = this.cellData[y * this.width + x];
        if (c.isWall) walls.push(new Point(x, y));
        else if (c.isMine) mines.push(new Point(x, y));
      }
    }

    let board: Board | undefined;
    try {
      // `Board.from_points_with_walls` takes ownership of `Dimensions` and the
      // `Point` arrays in wasm-bindgen, so only `board`, `startPoint`, and
      // `diff` should be freed explicitly.
      const dims = new Dimensions(this.width, this.height);
      board = Board.from_points_with_walls(dims, mines, walls);
      const bbbv = board.bbbv();

      if (!this.startPos) {
        this.boardStatsEl.textContent = `3BV: ${bbbv} · Set a start cell for difficulty & peak level`;
        return;
      }

      const startPoint = new Point(this.startPos.x, this.startPos.y);
      let diff;
      try {
        diff = board.evaluate_difficulty_with_timeout(
          startPoint,
          ANALYSIS_TIMEOUT_MS,
        );
        if (!diff) {
          this.boardStatsEl.textContent = `3BV: ${bbbv} · Invalid start cell`;
          return;
        }
        const guesses = diff.guesses();
        const score = diff.difficulty_score();
        const peak = diff.peak_level();
        const peakLabel =
          peak !== undefined
            ? (PRACTICE_LEVEL_LABELS[Number(peak)] ?? String(peak))
            : 'Trivial';
        const guessLabel =
          guesses === 0
            ? 'No-Guess'
            : guesses === 1
              ? '1 guess required'
              : `${guesses} guesses required`;
        this.boardStatsEl.textContent = [
          `Difficulty: ${score.toFixed(2)}`,
          `3BV: ${bbbv}`,
          `Peak: ${peakLabel}`,
          guessLabel,
        ].join(' · ');
      } finally {
        diff?.free();
        startPoint.free();
      }
    } catch {
      this.boardStatsEl.textContent = 'Analysis unavailable';
    } finally {
      board?.free();
    }
  }
}
