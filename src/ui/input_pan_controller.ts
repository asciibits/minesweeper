import {GameEngine, Position} from '../minesweeper/game_engine.js';

export interface InputPanCallbacks {
  getCellForUiEvent: (event: MouseEvent | TouchEvent) => Position | undefined;
  isOpenOnPress: () => boolean;
  isMobileControlsEnabled: () => boolean;
  getBoardZoom: () => number;
  setBoardZoom: (zoom: number) => void;
  processClick: (
    pos: Position,
    allowChord?: boolean,
    allowOpen?: boolean,
  ) => void;
  onCancelCellMouseButtons: () => void;
  onSuppressNextCellMouseUp: () => void;
  onSaveState: () => void;
}

export interface CellTouchStartInfo {
  identifier: number;
  screenX: number;
  screenY: number;
  clientX: number;
  clientY: number;
}

/**
 * Manages desktop click-drag panning, touch panning, scroll-end debouncing,
 * two-finger pinch zoom, and long-press timer lifecycle for the minefield.
 */
export class InputPanController {
  mousePan?: {
    button: number;
    pos?: Position;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    active: boolean;
  };
  spacePanKeyHeld = false;
  touchPanning = false;
  isScrolling = false;
  cellTouchStart?: CellTouchStartInfo;
  longPressTriggered = false;
  private readonly activeTouchIdentifiers = new Set<number>();
  private scrollEndTimer?: ReturnType<typeof setTimeout>;
  private longPressTimer?: ReturnType<typeof setTimeout>;
  private pinchStartDist?: number;
  private pinchStartZoom = 1;

  constructor(
    private readonly win: Window,
    private readonly bodyElement: HTMLBodyElement,
    private readonly minefieldScrollElement: HTMLElement,
    private readonly mineFieldBoard: HTMLElement,
    private readonly game: GameEngine,
    private readonly callbacks: InputPanCallbacks,
  ) {}

  hasMinefieldOverflow(): boolean {
    const el = this.minefieldScrollElement;
    return (
      el.scrollWidth > el.clientWidth + 1 ||
      el.scrollHeight > el.clientHeight + 1
    );
  }

  clearMousePan(): void {
    this.mousePan = undefined;
    this.bodyElement.classList.remove('panning');
  }

  clearLongPressTimer(): void {
    if (this.longPressTimer !== undefined) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = undefined;
    }
  }

  setLongPressTimer(callback: () => void, delayMs: number): void {
    this.clearLongPressTimer();
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = undefined;
      callback();
    }, delayMs);
  }

  resetTouchTracking(): void {
    this.clearLongPressTimer();
    this.touchPanning = false;
    this.isScrolling = false;
    this.cellTouchStart = undefined;
    this.activeTouchIdentifiers.clear();
  }

  addTouchIdentifier(id: number): void {
    this.activeTouchIdentifiers.add(id);
  }

  deleteTouchIdentifier(id: number): void {
    this.activeTouchIdentifiers.delete(id);
  }

  getActiveTouchCount(): number {
    return this.activeTouchIdentifiers.size;
  }

  startTouchPan(): void {
    this.touchPanning = true;
    this.clearLongPressTimer();
    this.cellTouchStart = undefined;
    this.longPressTriggered = false;
  }

  setupDesktopPan(): void {
    this.minefieldScrollElement.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        if (!this.hasMinefieldOverflow()) return;
        const canPan =
          e.button === 1 ||
          (e.button === 0 &&
            (this.spacePanKeyHeld || !this.callbacks.isOpenOnPress()));
        if (!canPan) return;
        if (e.button === 1 || this.spacePanKeyHeld) {
          e.preventDefault();
        }
        const pos = this.callbacks.getCellForUiEvent(e);
        this.mousePan = {
          button: e.button,
          pos,
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: this.minefieldScrollElement.scrollLeft,
          scrollTop: this.minefieldScrollElement.scrollTop,
          active: false,
        };
      },
    );

    this.win.addEventListener('mousemove', (e: MouseEvent) => {
      const pan = this.mousePan;
      if (!pan) return;
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      if (!pan.active) {
        if (Math.hypot(dx, dy) < 5) return;
        pan.active = true;
        this.bodyElement.classList.add('panning');
        this.clearLongPressTimer();
        this.callbacks.onCancelCellMouseButtons();
        if (pan.pos) {
          this.game.pressCellOrChord(pan.pos, false);
        }
      }
      this.minefieldScrollElement.scrollLeft = pan.scrollLeft - dx;
      this.minefieldScrollElement.scrollTop = pan.scrollTop - dy;
    });

    this.win.addEventListener('mouseup', (e: MouseEvent) => {
      const pan = this.mousePan;
      if (!pan || e.button !== pan.button) return;
      if (pan.active) {
        this.callbacks.onSuppressNextCellMouseUp();
        this.callbacks.onCancelCellMouseButtons();
      } else if (
        pan.button === 1 &&
        pan.pos &&
        this.callbacks.isOpenOnPress()
      ) {
        this.callbacks.processClick(pan.pos, true, false);
      }
      this.clearMousePan();
    });
  }

  setupTouchPan(): void {
    this.minefieldScrollElement.addEventListener(
      'scroll',
      () => this.handleMinefieldScroll(),
      {passive: true},
    );
    this.minefieldScrollElement.addEventListener(
      'scrollend',
      () => this.handleMinefieldScrollEnd(),
      {passive: true},
    );
    this.minefieldScrollElement.addEventListener(
      'touchstart',
      e => {
        for (let i = 0; i < e.changedTouches.length; i++) {
          this.activeTouchIdentifiers.add(e.changedTouches[i].identifier);
        }
      },
      {passive: true},
    );
    const onTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        this.activeTouchIdentifiers.delete(e.changedTouches[i].identifier);
      }
      if (e.touches.length === 0) {
        this.activeTouchIdentifiers.clear();
        if (!this.isScrolling) {
          this.touchPanning = false;
        }
      }
    };
    this.win.addEventListener('touchend', onTouchEnd, {passive: true});
    this.win.addEventListener('touchcancel', onTouchEnd, {passive: true});
  }

  initBoardPinchZoom(): void {
    const getDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.screenX - t1.screenX, t2.screenY - t1.screenY);

    this.mineFieldBoard.addEventListener(
      'touchstart',
      e => {
        if (
          this.callbacks.isMobileControlsEnabled() &&
          e.touches.length === 2
        ) {
          this.startTouchPan();
          this.pinchStartDist = getDist(e.touches[0], e.touches[1]);
          this.pinchStartZoom = this.callbacks.getBoardZoom();
        }
      },
      {passive: true},
    );
    this.mineFieldBoard.addEventListener(
      'touchmove',
      e => {
        if (
          this.callbacks.isMobileControlsEnabled() &&
          e.touches.length === 2 &&
          this.pinchStartDist &&
          this.pinchStartDist > 0
        ) {
          if (e.cancelable) {
            e.preventDefault();
          }
          const dist = getDist(e.touches[0], e.touches[1]);
          this.callbacks.setBoardZoom(
            this.pinchStartZoom * (dist / this.pinchStartDist),
          );
        }
      },
      {passive: false},
    );
    const endPinch = (e: TouchEvent) => {
      if (this.pinchStartDist !== undefined && e.touches.length < 2) {
        this.pinchStartDist = undefined;
        this.callbacks.onSaveState();
        if (e.touches.length === 0 && !this.isScrolling) {
          this.touchPanning = false;
        }
      }
    };
    this.mineFieldBoard.addEventListener('touchend', endPinch);
    this.mineFieldBoard.addEventListener('touchcancel', endPinch);
  }

  private handleMinefieldScroll(): void {
    this.isScrolling = true;
    if (this.cellTouchStart || this.activeTouchIdentifiers.size > 0) {
      this.startTouchPan();
    }
    clearTimeout(this.scrollEndTimer);
    this.scrollEndTimer = setTimeout(() => {
      this.handleMinefieldScrollEnd();
    }, 120);
  }

  private handleMinefieldScrollEnd(): void {
    clearTimeout(this.scrollEndTimer);
    this.isScrolling = false;
    if (this.activeTouchIdentifiers.size === 0) {
      this.touchPanning = false;
    }
  }
}
