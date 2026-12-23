import {Board, Dimensions, Point} from 'minesweeper_solver_wasm';
import {
  KnownBoardState,
  KnownCell,
  OpenState,
  decodeBoardState,
  encodeBoardState,
} from '../minesweeper/minesweeper_storage.js';
import {
  PRACTICE_LEVEL_LABELS,
  parseStartParam,
} from './url_share_controller.js';
import {Menu} from './menu.js';
import {EmojiController} from './emoji_controller.js';

type BoardSubMode = 'MINES' | 'OPENINGS';
type BoardBrush =
  'MINE' | 'EMPTY' | 'WALL' | 'OPEN' | 'CLOSED' | 'FLAG' | 'START';
type MouseSlot = 'left' | 'right' | 'middle';
type ThemeMode = 'SYSTEM' | 'LIGHT' | 'DARK';

interface BrushSpec {
  id: BoardBrush;
  label: string;
  swatchClass: string;
  icon?: string;
  text?: string;
}

const MINES_BRUSHES: BrushSpec[] = [
  {id: 'MINE', label: 'Mine', swatchClass: 'mine', icon: './images/mine.svg'},
  {id: 'EMPTY', label: 'Empty', swatchClass: 'empty'},
  {id: 'WALL', label: 'Wall', swatchClass: 'wall'},
  {id: 'START', label: 'Start', swatchClass: 'start', text: 'S'},
];

const OPENINGS_BRUSHES: BrushSpec[] = [
  {id: 'OPEN', label: 'Open', swatchClass: 'open'},
  {id: 'CLOSED', label: 'Closed', swatchClass: 'empty'},
  {id: 'FLAG', label: 'Flag', swatchClass: 'flag', icon: './images/flag.svg'},
  {id: 'WALL', label: 'Wall', swatchClass: 'wall'},
  {id: 'START', label: 'Start', swatchClass: 'start', text: 'S'},
];

const MAX_DIM = 100;
const ANALYSIS_DEBOUNCE_MS = 120;
const ANALYSIS_TIMEOUT_MS = 250;
const THEME_STORAGE_KEY = 'board_builder_theme';
const ANIMATE_EMOJIS_STORAGE_KEY = 'board_builder_animate_emojis';

function makeEmptyCell(): KnownCell {
  return {isMine: false, openState: OpenState.CLOSED};
}

function clampDim(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), 1), MAX_DIM);
}

function computeCellSizePx(width: number, height: number): number {
  if (width * height > 900) return 24;
  if (width > 24 || height > 20) return 28;
  return 32;
}

export class BoardBuilderController {
  private width = 9;
  private height = 9;
  private cellData: KnownCell[] = [];
  private startPos?: {x: number; y: number};

  private boardSubMode: BoardSubMode = 'MINES';
  private autoFloodZeros = true;
  private touchPaint = true;

  private readonly bindings: Record<
    BoardSubMode,
    Record<MouseSlot, BoardBrush>
  > = {
    MINES: {left: 'MINE', right: 'EMPTY', middle: 'WALL'},
    OPENINGS: {left: 'OPEN', right: 'CLOSED', middle: 'FLAG'},
  };

  private cellElements: HTMLButtonElement[] = [];
  private focusedIndex = 0;

  private selection?: {x0: number; y0: number; x1: number; y1: number};
  private selectionDrag?: {anchorX: number; anchorY: number};
  private selectionAnchor?: {x: number; y: number};

  private dragState?: {
    slot: MouseSlot;
    brush: BoardBrush;
    erase: boolean;
    changed: boolean;
    lastIndex: number;
  };

  private analysisTimer?: ReturnType<typeof setTimeout>;
  private toastTimer?: ReturnType<typeof setTimeout>;

  private readonly body: HTMLBodyElement;
  private readonly gridEl: HTMLElement;
  private readonly scrollerEl: HTMLElement;
  private readonly paletteEl: HTMLElement;
  private readonly widthInput: HTMLInputElement;
  private readonly heightInput: HTMLInputElement;
  private readonly autoFloodInput: HTMLInputElement;
  private readonly subModeMinesInput: HTMLInputElement;
  private readonly subModeOpeningsInput: HTMLInputElement;
  private readonly touchPaintInput: HTMLInputElement;
  private readonly touchPanInput: HTMLInputElement;
  private readonly systemColorInput: HTMLInputElement;
  private readonly lightColorInput: HTMLInputElement;
  private readonly darkColorInput: HTMLInputElement;
  private readonly animateEmojisInput: HTMLInputElement;
  private readonly gameLink: HTMLAnchorElement;
  private readonly settingsMenu: Menu;
  private readonly shareMenu: HTMLElement;
  private readonly shareButton: HTMLButtonElement;
  private readonly sharePlayBtn: HTMLButtonElement;
  private readonly shareBuilderBtn: HTMLButtonElement;
  private readonly emojiController: EmojiController;
  private readonly mineDigits: [HTMLElement, HTMLElement, HTMLElement];
  private readonly boardStatsEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly mobilePanelBtn: HTMLButtonElement;
  private readonly selectionBar: HTMLElement;
  private readonly selectionLabel: HTMLElement;

  constructor(private readonly win: Window) {
    const doc = win.document;
    this.body = doc.body as HTMLBodyElement;
    this.gridEl = doc.getElementById('builder_grid') as HTMLElement;
    this.scrollerEl = doc.getElementById('builder_scroller') as HTMLElement;
    this.paletteEl = doc.getElementById('builder_palette') as HTMLElement;
    this.widthInput = doc.getElementById('builder_width') as HTMLInputElement;
    this.heightInput = doc.getElementById('builder_height') as HTMLInputElement;
    this.autoFloodInput = doc.getElementById(
      'builder_auto_flood',
    ) as HTMLInputElement;
    this.subModeMinesInput = doc.getElementById(
      'builder_submode_mines',
    ) as HTMLInputElement;
    this.subModeOpeningsInput = doc.getElementById(
      'builder_submode_openings',
    ) as HTMLInputElement;
    this.touchPaintInput = doc.getElementById(
      'builder_touch_paint',
    ) as HTMLInputElement;
    this.touchPanInput = doc.getElementById(
      'builder_touch_pan',
    ) as HTMLInputElement;
    this.systemColorInput = doc.getElementById(
      'system_color',
    ) as HTMLInputElement;
    this.lightColorInput = doc.getElementById(
      'light_color',
    ) as HTMLInputElement;
    this.darkColorInput = doc.getElementById('dark_color') as HTMLInputElement;
    this.animateEmojisInput = doc.getElementById(
      'enable_emoji_animations',
    ) as HTMLInputElement;
    const helpLink = doc.getElementById(
      'builder_help_link',
    ) as HTMLAnchorElement;
    this.gameLink = doc.getElementById(
      'builder_game_link',
    ) as HTMLAnchorElement;
    const resetButton = doc.getElementById('reset') as HTMLButtonElement;
    this.mineDigits = [
      doc.getElementById('mines_remaining_1') as HTMLElement,
      doc.getElementById('mines_remaining_2') as HTMLElement,
      doc.getElementById('mines_remaining_3') as HTMLElement,
    ];

    const settingsMenuEl = doc.getElementById('settings_menu') as HTMLElement;
    const settingsPulldownEl = doc.getElementById(
      'settings_menu_pulldown',
    ) as HTMLButtonElement;
    const settingsCloseEl = doc.getElementById(
      'settings_menu_close',
    ) as HTMLButtonElement;
    this.settingsMenu = new Menu(settingsMenuEl, settingsPulldownEl, [
      [settingsCloseEl],
      [this.systemColorInput, this.lightColorInput, this.darkColorInput],
      [this.animateEmojisInput],
      [helpLink, this.gameLink],
    ]);
    this.emojiController = new EmojiController(
      win,
      resetButton,
      () => ({
        animationsEnabled: this.animateEmojisInput.checked,
        overrideEmoji: 'hammer_and_wrench',
        isHuntingUi: false,
        isPaused: false,
        isExploded: false,
        isComplete: false,
        isStarted: false,
        fateFailed: false,
        isAutoPlaying: false,
        isPracticeMode: false,
        fateMode: 'NORMAL',
        hintClass: undefined,
      }),
      () => this.animateEmojisInput.checked,
    );
    settingsCloseEl.addEventListener('click', () => {
      this.settingsMenu.close();
      settingsPulldownEl.focus();
    });
    settingsCloseEl.addEventListener('keydown', e => {
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        this.settingsMenu.close();
        settingsPulldownEl.focus();
      }
    });
    doc.addEventListener('click', e => {
      if (
        this.settingsMenu.isOpen() &&
        !settingsMenuEl.contains(e.target as Node)
      ) {
        this.settingsMenu.close();
      }
    });
    doc.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.settingsMenu.isOpen()) {
        this.settingsMenu.close();
        settingsPulldownEl.focus();
      } else if (e.key === 'Escape' && this.isShareMenuOpen()) {
        this.hideShareMenu();
        this.shareButton.focus();
      }
    });

    this.shareMenu = doc.getElementById('share_menu') as HTMLElement;
    this.shareButton = doc.getElementById('share_button') as HTMLButtonElement;
    this.sharePlayBtn = doc.getElementById(
      'builder_share_btn',
    ) as HTMLButtonElement;
    this.shareBuilderBtn = doc.getElementById(
      'builder_share_builder_btn',
    ) as HTMLButtonElement;
    const shareCloseEl = doc.getElementById(
      'share_menu_close',
    ) as HTMLButtonElement;
    this.shareButton.addEventListener('click', () => {
      if (this.isShareMenuOpen()) {
        this.hideShareMenu();
      } else {
        this.settingsMenu.close();
        this.showShareMenu();
      }
    });
    shareCloseEl.addEventListener('click', () => {
      this.hideShareMenu();
      this.shareButton.focus();
    });
    shareCloseEl.addEventListener('keydown', e => {
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        this.hideShareMenu();
        this.shareButton.focus();
      }
    });
    doc.addEventListener('click', e => {
      const target = e.target as Node;
      if (
        this.isShareMenuOpen() &&
        !this.shareMenu.contains(target) &&
        !this.shareButton.contains(target)
      ) {
        this.hideShareMenu();
      }
    });
    settingsPulldownEl.addEventListener('click', () => {
      this.hideShareMenu();
      this.updateGameLink();
    });

    this.boardStatsEl = doc.getElementById('board_stats') as HTMLElement;
    this.toastEl = doc.getElementById('builder_toast') as HTMLElement;
    this.mobilePanelBtn = doc.getElementById(
      'builder_mobile_panel_btn',
    ) as HTMLButtonElement;
    this.selectionBar = doc.getElementById(
      'builder_selection_bar',
    ) as HTMLElement;
    this.selectionLabel = doc.getElementById(
      'builder_selection_label',
    ) as HTMLElement;

    this.initTheme();
    this.initEmojiAnimations();
    this.initResponsivePanel();
    this.loadFromUrl(win.location.href);
    this.updateGameLink();
    this.bindEvents();
    this.renderPalette();
    this.rebuildGrid();
    this.scheduleAnalysis();
  }

  private initTheme(): void {
    const saved = (this.win.localStorage?.getItem(THEME_STORAGE_KEY) ??
      'SYSTEM') as ThemeMode;
    this.applyTheme(
      saved === 'LIGHT' || saved === 'DARK' ? saved : 'SYSTEM',
      false,
    );
  }

  private applyTheme(mode: ThemeMode, persist = true): void {
    this.body.classList.toggle('light', mode === 'LIGHT');
    this.body.classList.toggle('dark', mode === 'DARK');
    this.systemColorInput.checked = mode === 'SYSTEM';
    this.lightColorInput.checked = mode === 'LIGHT';
    this.darkColorInput.checked = mode === 'DARK';
    if (persist) {
      try {
        this.win.localStorage?.setItem(THEME_STORAGE_KEY, mode);
      } catch {
        // Ignore storage errors in restricted browsing modes.
      }
    }
  }

  private initEmojiAnimations(): void {
    const saved = this.win.localStorage?.getItem(ANIMATE_EMOJIS_STORAGE_KEY);
    this.animateEmojisInput.checked = saved === 'true';
    this.emojiController.syncResetEmojiAnimation();
  }

  private setEmojiAnimations(enabled: boolean): void {
    this.animateEmojisInput.checked = enabled;
    try {
      this.win.localStorage?.setItem(
        ANIMATE_EMOJIS_STORAGE_KEY,
        String(enabled),
      );
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
    this.emojiController.syncResetEmojiAnimation();
  }

  private updateMineDisplay(mineCount: number): void {
    const clamped = Math.min(Math.max(Math.trunc(mineCount), 0), 999);
    const str = String(clamped).padStart(3, '0');
    this.mineDigits[0].textContent = str[0];
    this.mineDigits[1].textContent = str[1];
    this.mineDigits[2].textContent = str[2];
  }

  private initResponsivePanel(): void {
    if (this.win.innerWidth <= 820) {
      this.setPanelCollapsed(true);
    }
  }

  private setPanelCollapsed(collapsed: boolean): void {
    this.body.classList.toggle('panel_collapsed', collapsed);
    this.mobilePanelBtn.setAttribute('aria-expanded', String(!collapsed));
  }

  private bindEvents(): void {
    const doc = this.win.document;

    doc
      .getElementById('builder_panel_collapse_btn')
      ?.addEventListener('click', () => this.setPanelCollapsed(true));
    doc
      .getElementById('builder_panel_expand_btn')
      ?.addEventListener('click', () => this.setPanelCollapsed(false));
    this.mobilePanelBtn.addEventListener('click', () => {
      const collapsed = this.body.classList.contains('panel_collapsed');
      this.setPanelCollapsed(!collapsed);
    });
    doc
      .getElementById('builder_backdrop')
      ?.addEventListener('click', () => this.setPanelCollapsed(true));

    doc
      .getElementById('builder_preset_beginner')
      ?.addEventListener('click', () => this.resizeBoard(9, 9, true));
    doc
      .getElementById('builder_preset_intermediate')
      ?.addEventListener('click', () => this.resizeBoard(16, 16, true));
    doc
      .getElementById('builder_preset_expert')
      ?.addEventListener('click', () => this.resizeBoard(30, 16, true));

    const handleDimChange = () => {
      const w = clampDim(this.widthInput.valueAsNumber, this.width);
      const h = clampDim(this.heightInput.valueAsNumber, this.height);
      if (w !== this.width || h !== this.height) {
        this.resizeBoard(w, h, true);
      } else {
        this.widthInput.value = String(this.width);
        this.heightInput.value = String(this.height);
      }
    };
    this.widthInput.addEventListener('change', handleDimChange);
    this.heightInput.addEventListener('change', handleDimChange);

    this.subModeMinesInput.addEventListener('change', () => {
      if (this.subModeMinesInput.checked) this.setSubMode('MINES');
    });
    this.subModeOpeningsInput.addEventListener('change', () => {
      if (this.subModeOpeningsInput.checked) this.setSubMode('OPENINGS');
    });

    this.paletteEl.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        const brushes = this.getActiveBrushes();
        const current = this.bindings[this.boardSubMode].left;
        const idx = brushes.findIndex(b => b.id === current);
        const dir = e.deltaY > 0 ? 1 : -1;
        const next = brushes[(idx + dir + brushes.length) % brushes.length];
        this.bindings[this.boardSubMode].left = next.id;
        this.renderPalette();
      },
      {passive: false},
    );

    this.autoFloodInput.addEventListener('change', () => {
      this.autoFloodZeros = this.autoFloodInput.checked;
    });

    this.touchPaintInput.addEventListener('change', () => {
      if (this.touchPaintInput.checked) this.setTouchTool(true);
    });
    this.touchPanInput.addEventListener('change', () => {
      if (this.touchPanInput.checked) this.setTouchTool(false);
    });

    doc
      .getElementById('builder_mobile_play_btn')
      ?.addEventListener('click', () => this.playBoard());
    this.sharePlayBtn.addEventListener('click', () => void this.shareBoard());
    this.shareBuilderBtn.addEventListener(
      'click',
      () => void this.shareBuilderLink(),
    );
    doc
      .getElementById('reset')
      ?.addEventListener('click', () => this.clearBoard());

    doc
      .getElementById('builder_sel_fill')
      ?.addEventListener('click', () => this.fillSelection());
    doc
      .getElementById('builder_sel_clear')
      ?.addEventListener('click', () => this.clearSelectionCells());
    doc
      .getElementById('builder_sel_invert')
      ?.addEventListener('click', () => this.invertSelectionMines());
    doc
      .getElementById('builder_sel_crop')
      ?.addEventListener('click', () => this.cropToSelection());
    doc
      .getElementById('builder_sel_deselect')
      ?.addEventListener('click', () => this.setSelection(undefined));

    this.systemColorInput.addEventListener('change', () => {
      if (this.systemColorInput.checked) this.applyTheme('SYSTEM');
    });
    this.lightColorInput.addEventListener('change', () => {
      if (this.lightColorInput.checked) this.applyTheme('LIGHT');
    });
    this.darkColorInput.addEventListener('change', () => {
      if (this.darkColorInput.checked) this.applyTheme('DARK');
    });
    this.animateEmojisInput.addEventListener('change', () => {
      this.setEmojiAnimations(this.animateEmojisInput.checked);
    });
    doc.addEventListener('visibilitychange', () => {
      this.emojiController.handleVisibilityChange();
    });

    // Grid pointer interactions (paint + drag lock).
    this.gridEl.addEventListener('pointerdown', e =>
      this.handleGridPointerDown(e),
    );
    this.gridEl.addEventListener('pointermove', e =>
      this.handleGridPointerMove(e),
    );
    this.win.addEventListener('pointerup', () => this.finishDrag());
    this.win.addEventListener('pointercancel', () => this.finishDrag());
    this.gridEl.addEventListener('auxclick', e => {
      if (e.button === 1) e.preventDefault();
    });

    this.gridEl.addEventListener('keydown', e => this.handleGridKeyDown(e));

    this.win.addEventListener('keydown', e => this.handleGlobalKeyDown(e));
    this.win.addEventListener('blur', () => {
      this.finishDrag();
    });

    this.win.addEventListener('popstate', () => {
      const prevW = this.width;
      const prevH = this.height;
      this.loadFromUrl(this.win.location.href);
      this.updateGameLink();
      if (this.width !== prevW || this.height !== prevH) {
        this.rebuildGrid();
      } else {
        this.updateAllCells();
      }
      this.scheduleAnalysis();
    });
  }

  private setTouchTool(paint: boolean): void {
    this.touchPaint = paint;
    this.touchPaintInput.checked = paint;
    this.touchPanInput.checked = !paint;
    this.scrollerEl.classList.toggle('paint_touch', paint);
  }

  private setSubMode(mode: BoardSubMode): void {
    if (this.boardSubMode === mode) return;
    this.boardSubMode = mode;
    const isMines = mode === 'MINES';
    this.subModeMinesInput.checked = isMines;
    this.subModeOpeningsInput.checked = !isMines;
    this.renderPalette();
    this.updateAllCells();
  }

  private getActiveBrushes(): BrushSpec[] {
    return this.boardSubMode === 'MINES' ? MINES_BRUSHES : OPENINGS_BRUSHES;
  }

  private renderPalette(): void {
    const brushes = this.getActiveBrushes();
    const active = this.bindings[this.boardSubMode];
    const doc = this.win.document;
    this.paletteEl.replaceChildren();

    for (const brush of brushes) {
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
        this.bindings[this.boardSubMode].left = brush.id;
        this.renderPalette();
      });
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        this.bindings[this.boardSubMode].right = brush.id;
        this.renderPalette();
      });
      btn.addEventListener('auxclick', e => {
        if (e.button === 1) {
          e.preventDefault();
          this.bindings[this.boardSubMode].middle = brush.id;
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
    const brush = this.bindings[this.boardSubMode][slot];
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
      case 'EMPTY':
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
          }
        } else {
          if (cell.isWall) {
            cell.isWall = false;
            changed = true;
          }
          if (!cell.isMine) {
            cell.isMine = true;
            // A mine cannot remain opened as a safe number cell.
            if (cell.openState === OpenState.OPENED) {
              cell.openState = OpenState.CLOSED;
            }
            clearStartIfHere();
            changed = true;
          }
        }
        break;
      case 'EMPTY':
        if (cell.isWall || cell.isMine || cell.openState !== OpenState.CLOSED) {
          cell.isWall = false;
          cell.isMine = false;
          cell.openState = OpenState.CLOSED;
          changed = true;
        }
        break;
      case 'WALL':
        if (erase) {
          if (cell.isWall) {
            cell.isWall = false;
            changed = true;
          }
        } else if (!cell.isWall) {
          cell.isWall = true;
          cell.isMine = false;
          cell.openState = OpenState.CLOSED;
          clearStartIfHere();
          changed = true;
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
        // Flags can be freely placed on either safe cells or mines.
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
        const brush = this.bindings[this.boardSubMode].left;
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
    if (e.key === 'Escape' && this.selection && !this.settingsMenu.isOpen()) {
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
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.win.history.back();
        return;
      }
      if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        this.win.history.forward();
        return;
      }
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
      this.selectionAnchor = undefined;
      this.selectionBar.hidden = true;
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
    const brush = this.bindings[this.boardSubMode].left;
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
    this.widthInput.value = String(this.width);
    this.heightInput.value = String(this.height);
    this.focusedIndex = 0;
    this.selection = undefined;
    this.selectionAnchor = undefined;
    this.selectionBar.hidden = true;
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

  private resizeBoard(
    newWidth: number,
    newHeight: number,
    pushUrl: boolean,
  ): void {
    const nextCells: KnownCell[] = new Array<KnownCell>(newWidth * newHeight);
    for (let y = 0; y < newHeight; y++) {
      for (let x = 0; x < newWidth; x++) {
        if (y < this.height && x < this.width) {
          nextCells[y * newWidth + x] = {...this.cellData[y * this.width + x]};
        } else {
          nextCells[y * newWidth + x] = makeEmptyCell();
        }
      }
    }
    this.width = newWidth;
    this.height = newHeight;
    this.cellData = nextCells;
    if (
      this.startPos &&
      (this.startPos.x >= newWidth || this.startPos.y >= newHeight)
    ) {
      this.startPos = undefined;
    }
    this.widthInput.value = String(this.width);
    this.heightInput.value = String(this.height);
    this.focusedIndex = 0;
    this.rebuildGrid();
    if (pushUrl) {
      this.pushUrlState();
    }
    this.scheduleAnalysis();
  }

  private clearBoard(): void {
    this.cellData = Array.from(
      {length: this.width * this.height},
      makeEmptyCell,
    );
    this.startPos = undefined;
    this.updateAllCells();
    this.pushUrlState();
    this.scheduleAnalysis();
  }

  private rebuildGrid(): void {
    const doc = this.win.document;
    this.gridEl.style.setProperty('--cols', String(this.width));
    this.gridEl.style.setProperty('--rows', String(this.height));
    this.gridEl.style.setProperty(
      '--cell-size',
      `${computeCellSizePx(this.width, this.height)}px`,
    );
    this.gridEl.replaceChildren();
    this.cellElements = new Array<HTMLButtonElement>(this.width * this.height);

    const frag = doc.createDocumentFragment();
    for (let i = 0; i < this.width * this.height; i++) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'cell';
      btn.dataset['index'] = String(i);
      btn.tabIndex = i === this.focusedIndex ? 0 : -1;
      btn.setAttribute(
        'aria-label',
        `Cell ${i % this.width}, ${Math.floor(i / this.width)}`,
      );
      this.cellElements[i] = btn;
      frag.appendChild(btn);
    }
    this.gridEl.appendChild(frag);
    this.updateAllCells();
  }

  private updateAllCells(): void {
    const showTranslucent = this.boardSubMode === 'OPENINGS';
    for (let i = 0; i < this.cellElements.length; i++) {
      const el = this.cellElements[i];
      const cell = this.cellData[i];
      const x = i % this.width;
      const y = Math.floor(i / this.width);
      const isStart =
        this.startPos !== undefined &&
        this.startPos.x === x &&
        this.startPos.y === y;

      el.className = 'cell';
      el.textContent = '';
      delete el.dataset['count'];

      if (cell.isWall) {
        el.classList.add('wall');
      } else {
        if (isStart) {
          el.classList.add('start_hint');
        }

        const adj = cell.isMine ? 0 : this.countAdjacentMines(x, y);
        if (this.boardSubMode === 'MINES') {
          el.classList.add('open');
          if (cell.isMine) {
            el.classList.add('mine');
          } else if (adj > 0) {
            el.classList.add(`n${adj}`);
            el.textContent = String(adj);
          }
        } else if (cell.openState === OpenState.OPENED && !cell.isMine) {
          el.classList.add('open');
          if (adj > 0) {
            el.classList.add(`n${adj}`);
            el.textContent = String(adj);
          }
        } else {
          el.classList.add('closed');
          if (cell.openState === OpenState.FLAGGED) {
            el.classList.add('flagged');
          }
          if (cell.isMine) {
            // Keep mines visible in Openings mode so editors don't accidentally lose them.
            el.classList.add('mine');
          } else if (showTranslucent && adj > 0) {
            el.classList.add('translucent_count');
            el.dataset['count'] = String(adj);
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
    let mineCount = 0;
    for (const c of this.cellData) {
      if (!c.isWall && c.isMine) mineCount++;
    }
    this.updateMineDisplay(mineCount);
  }

  private getKnownBoardState(): KnownBoardState {
    return {
      width: this.width,
      height: this.height,
      cellData: this.cellData.map(c =>
        c.isWall
          ? {isMine: false, isWall: true, openState: OpenState.CLOSED}
          : {
              isMine: c.isMine,
              openState: c.openState ?? OpenState.CLOSED,
            },
      ),
    };
  }

  private loadFromUrl(href: string): void {
    const url = new URL(href);
    const boardId = url.searchParams.get('board_id');
    const viewState = url.searchParams.get('view_state') ?? undefined;
    const start = parseStartParam(url.searchParams.get('start'));

    if (boardId) {
      try {
        const decoded = decodeBoardState({boardId, viewState});
        this.width = clampDim(decoded.width, 9);
        this.height = clampDim(decoded.height, 9);
        this.cellData = decoded.cellData.map(c =>
          c.isWall
            ? {isMine: false, isWall: true, openState: OpenState.CLOSED}
            : {isMine: c.isMine, openState: c.openState ?? OpenState.CLOSED},
        );
        this.startPos =
          start &&
          start.x >= 0 &&
          start.x < this.width &&
          start.y >= 0 &&
          start.y < this.height &&
          !this.cellData[start.y * this.width + start.x].isWall &&
          !this.cellData[start.y * this.width + start.x].isMine
            ? start
            : undefined;
        this.widthInput.value = String(this.width);
        this.heightInput.value = String(this.height);
        return;
      } catch {
        // Fall through to default blank board on invalid URL params.
      }
    }

    this.width = 9;
    this.height = 9;
    this.cellData = Array.from({length: 81}, makeEmptyCell);
    this.startPos = undefined;
    this.widthInput.value = '9';
    this.heightInput.value = '9';
  }

  private buildStateUrl(basePath: string): URL {
    const url = new URL(basePath, this.win.location.href);
    const encoded = encodeBoardState(this.getKnownBoardState());
    url.searchParams.set('board_id', encoded.boardId);
    if (encoded.viewState) {
      url.searchParams.set('view_state', encoded.viewState);
    } else {
      url.searchParams.delete('view_state');
    }
    if (this.startPos) {
      url.searchParams.set('start', `${this.startPos.x},${this.startPos.y}`);
    } else {
      url.searchParams.delete('start');
    }
    return url;
  }

  private updateGameLink(): void {
    this.gameLink.href = this.buildStateUrl('./index.html').toString();
  }

  private pushUrlState(): void {
    const url = this.buildStateUrl(this.win.location.pathname);
    if (url.search !== this.win.location.search) {
      this.win.history.pushState(null, '', url.toString());
    }
    this.updateGameLink();
  }

  private playBoard(): void {
    const url = this.buildStateUrl('./index.html');
    this.win.location.href = url.toString();
  }

  private isShareMenuOpen(): boolean {
    return this.shareMenu.classList.contains('active');
  }

  private showShareMenu(): void {
    this.shareMenu.classList.add('active');
    const closeBtn = this.win.document.getElementById(
      'share_menu_close',
    ) as HTMLButtonElement | null;
    if (closeBtn) closeBtn.tabIndex = 0;
    this.sharePlayBtn.tabIndex = 0;
    this.shareBuilderBtn.tabIndex = 0;
    this.sharePlayBtn.focus();
  }

  private hideShareMenu(): void {
    this.shareMenu.classList.remove('active');
    const closeBtn = this.win.document.getElementById(
      'share_menu_close',
    ) as HTMLButtonElement | null;
    if (closeBtn) closeBtn.tabIndex = -1;
    this.sharePlayBtn.tabIndex = -1;
    this.shareBuilderBtn.tabIndex = -1;
  }

  private async shareBoard(): Promise<void> {
    const url = this.buildStateUrl('./index.html').toString();
    try {
      await this.win.navigator.clipboard.writeText(url);
      this.showToast('Playable link copied!');
    } catch {
      this.showToast('Copy failed — use address bar');
    }
  }

  private async shareBuilderLink(): Promise<void> {
    const url = this.buildStateUrl(this.win.location.pathname).toString();
    try {
      await this.win.navigator.clipboard.writeText(url);
      this.showToast('Builder link copied!');
    } catch {
      this.showToast('Copy failed — use address bar');
    }
  }

  private showToast(message: string): void {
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
