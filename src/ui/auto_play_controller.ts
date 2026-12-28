import {
  AutoPlayChordStrategy,
  AutoPlayConfig,
  AutoPlayFlagLevel,
  DifficultyLevelRule,
  GameEngine,
  PlayerHintInfo,
  Position,
} from '../minesweeper/game_engine.js';
import {KnownBoardState} from '../minesweeper/minesweeper_storage.js';
import {ReplayActionType} from '../minesweeper/replay_coder.js';

/** Default delay between automated moves (ms). */
export const DEFAULT_AUTO_PLAY_DELAY_MS = 200;
export const MAX_AUTO_PLAY_DELAY_MS = 5000;
/** Default Solve Level for Play Until when no Difficulty Level is REQUIRED. */
export const DEFAULT_AUTO_PLAY_LEVEL = 4;
const AUTO_PLAY_SPEEDS = [0.25, 0.5, 1, 2, 4, 8, Infinity] as const;
const AUTO_PLAY_SPEED_LABELS = [
  '0.25x',
  '0.5x',
  '1x',
  '2x',
  '4x',
  '8x',
  '∞',
] as const;
const NORMAL_AUTO_PLAY_SPEED_INDEX = 2;

export function getDefaultAutoPlayLevel(
  levelRules?: Record<number, DifficultyLevelRule>,
): number {
  for (let level = 2; level <= 8; level++) {
    if (levelRules?.[level] === 'REQUIRED') {
      return level;
    }
  }
  return DEFAULT_AUTO_PLAY_LEVEL;
}

export function setResponsiveButtonLabel(
  button: HTMLButtonElement,
  prefix: string,
  label: string,
): void {
  const prefixEl = button.querySelector('.auto_play_prefix');
  const labelEl = button.querySelector('.auto_play_label');
  if (prefixEl && labelEl) {
    prefixEl.textContent = prefix;
    labelEl.textContent = label;
  } else {
    button.textContent = `${prefix}${label}`;
  }
}

export interface AutoPlayElements {
  bodyElement: HTMLBodyElement;
  minefieldScrollElement: HTMLElement;
  autoPlayBar?: HTMLElement;
  enableAutoPlayElement: HTMLInputElement;
  autoPlayDelayMsElement: HTMLInputElement;
  autoPlayChordStrategySelect: HTMLSelectElement;
  autoPlayIncludeMinesElement: HTMLInputElement;
  autoPlayFlagLevelSelect: HTMLSelectElement;
  autoPlayPrevButton?: HTMLButtonElement;
  autoPlayNextButton: HTMLButtonElement;
  autoPlaySpeedGroup: HTMLElement;
  autoPlaySlowerButton: HTMLButtonElement;
  autoPlaySpeedResetButton: HTMLButtonElement;
  autoPlayFasterButton: HTMLButtonElement;
  autoPlayUntilButton: HTMLButtonElement;
  autoPlayLevelSelect: HTMLSelectElement;
}

export interface AutoPlayCallbacks {
  getCellElement: (pos: Position) => HTMLButtonElement | undefined;
  isPaused: () => boolean;
  onSyncResetEmoji: () => void;
  onUpdateResetFace: () => void;
  onRequestBoardEncode: () => void;
  onEnsureSettingsMenuState: () => void;
  onSyncOverScroll: () => void;
  onReplayAction?: (pos: Position, type: ReplayActionType) => void;
  onReplayIncomplete?: () => void;
  requestPlayerHint?: (
    config: AutoPlayConfig,
  ) => Promise<PlayerHintInfo | undefined>;
}

interface PendingAutoPlayStep {
  pos: Position;
  mines: Position[];
  basicMines?: Position[];
  isChord: boolean;
  phase: 'MINES' | 'ACTION' | 'BASIC_MINES';
  targetLevel: number;
  startedAt: number;
}

/**
 * Manages Auto Play configuration, UI controls, Play Next / Play Until
 * execution, speed scaling, cell highlights, and gentle auto-scrolling.
 */
export class AutoPlayController {
  private mode?: 'UNTIL';
  private moves = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pendingStep?: PendingAutoPlayStep;
  private highlightElems: HTMLElement[] = [];
  private speedIndex = NORMAL_AUTO_PLAY_SPEED_INDEX;
  private scrollRaf?: number;
  private levelOverridden = false;
  private activeGameDefaultLevel = DEFAULT_AUTO_PLAY_LEVEL;
  private pendingHintRequestId = 0;
  private playNextInFlight = false;
  private readonly backStack: KnownBoardState[] = [];
  private static readonly MAX_BACK_STACK = 100;

  constructor(
    private readonly win: Window,
    private readonly game: GameEngine,
    private readonly elements: AutoPlayElements,
    private readonly callbacks: AutoPlayCallbacks,
  ) {}

  /** Whether Play Until is currently stepping through moves. */
  isRunningUntil(): boolean {
    return this.mode === 'UNTIL';
  }

  /** Whether the user manually picked a Play Until level for the current game. */
  isLevelOverridden(): boolean {
    return this.levelOverridden;
  }

  setLevelOverridden(overridden: boolean): void {
    this.levelOverridden = overridden;
  }

  getActiveGameDefaultLevel(): number {
    return this.activeGameDefaultLevel;
  }

  getSpeedIndex(): number {
    return this.speedIndex;
  }

  setEnabled(enabled: boolean): void {
    this.elements.enableAutoPlayElement.checked = enabled;
    this.elements.bodyElement.classList.toggle('auto_play_enabled', enabled);
    if (!enabled) {
      this.stop();
    }
    this.syncSettingsUI();
    this.callbacks.onSyncOverScroll();
  }

  getConfig(): AutoPlayConfig {
    const chordStrategy =
      (this.elements.autoPlayChordStrategySelect
        ?.value as AutoPlayChordStrategy) ?? 'NONE';
    let flagLevel =
      (this.elements.autoPlayFlagLevelSelect?.value as AutoPlayFlagLevel) ??
      'FULL_FLAGS';
    if (chordStrategy !== 'NONE' && flagLevel === 'NO_FLAGS') {
      flagLevel = 'PARTIAL_FLAGS';
    }
    const includeRelatedMines =
      flagLevel === 'NO_FLAGS'
        ? false
        : (this.elements.autoPlayIncludeMinesElement?.checked ?? false);
    return {
      chordStrategy,
      includeRelatedMines,
      flagLevel,
    };
  }

  syncSettingsUI(): void {
    const autoPlayEnabled = this.elements.enableAutoPlayElement.checked;
    this.elements.autoPlayDelayMsElement.disabled = !autoPlayEnabled;
    this.elements.autoPlayChordStrategySelect.disabled = !autoPlayEnabled;
    this.elements.autoPlayFlagLevelSelect.disabled = !autoPlayEnabled;

    const chordStrategy = this.elements.autoPlayChordStrategySelect
      .value as AutoPlayChordStrategy;
    const noFlagsOption = this.elements.autoPlayFlagLevelSelect.querySelector(
      'option[value="NO_FLAGS"]',
    ) as HTMLOptionElement | null;
    if (chordStrategy !== 'NONE') {
      if (noFlagsOption) {
        noFlagsOption.disabled = true;
      }
      if (this.elements.autoPlayFlagLevelSelect.value === 'NO_FLAGS') {
        this.elements.autoPlayFlagLevelSelect.value = 'PARTIAL_FLAGS';
      }
    } else if (noFlagsOption) {
      noFlagsOption.disabled = false;
    }

    const isNoFlags =
      this.elements.autoPlayFlagLevelSelect.value === 'NO_FLAGS';
    this.elements.autoPlayIncludeMinesElement.disabled =
      !autoPlayEnabled || isNoFlags;
    this.callbacks.onEnsureSettingsMenuState();
  }

  getDelayMs(): number {
    const raw = this.elements.autoPlayDelayMsElement.valueAsNumber;
    if (isNaN(raw)) return DEFAULT_AUTO_PLAY_DELAY_MS;
    return Math.min(Math.max(Math.round(raw), 0), MAX_AUTO_PLAY_DELAY_MS);
  }

  setDelayMs(ms: number): void {
    const clamped = isNaN(ms)
      ? DEFAULT_AUTO_PLAY_DELAY_MS
      : Math.min(Math.max(Math.round(ms), 0), MAX_AUTO_PLAY_DELAY_MS);
    this.elements.autoPlayDelayMsElement.value = String(clamped);
  }

  syncDefaultForNewGame(
    levelRules?: Record<number, DifficultyLevelRule>,
  ): void {
    const nextDefault = getDefaultAutoPlayLevel(levelRules);
    if (!this.levelOverridden || nextDefault !== this.activeGameDefaultLevel) {
      this.elements.autoPlayLevelSelect.value = String(nextDefault);
      this.levelOverridden = false;
    }
    this.activeGameDefaultLevel = nextDefault;
  }

  setSpeedIndex(nextIndex: number): void {
    this.speedIndex = Math.min(
      Math.max(nextIndex, 0),
      AUTO_PLAY_SPEEDS.length - 1,
    );
    this.syncControls();
    if (this.mode !== 'UNTIL' || !this.pendingStep) {
      return;
    }
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const newDelay = this.getEffectiveUntilDelayMs();
    if (newDelay === 0) {
      this.flushUntilInMemory();
      return;
    }
    const elapsed = performance.now() - this.pendingStep.startedAt;
    const remaining = Math.max(0, Math.round(newDelay - elapsed));
    this.timer = setTimeout(() => this.executePendingUntilStep(), remaining);
  }

  resetSpeedToNormal(): void {
    this.setSpeedIndex(NORMAL_AUTO_PLAY_SPEED_INDEX);
  }

  clearBackStack(): void {
    this.backStack.length = 0;
    this.syncControls();
  }

  private pushBackSnapshot(): void {
    this.backStack.push(this.game.getBoardState());
    while (this.backStack.length > AutoPlayController.MAX_BACK_STACK) {
      this.backStack.shift();
    }
  }

  stepBack(): boolean {
    if (this.mode !== undefined || this.backStack.length === 0) {
      return false;
    }
    const prev = this.backStack.pop()!;
    this.callbacks.onReplayIncomplete?.();
    this.game.applyBoardState(prev, {AUTO_PLAYING: true});
    this.callbacks.onUpdateResetFace();
    this.callbacks.onRequestBoardEncode();
    this.syncControls();
    return true;
  }

  syncControls(): void {
    const runningUntil = this.mode === 'UNTIL';
    const busy = this.mode !== undefined;
    if (this.elements.autoPlayPrevButton) {
      this.elements.autoPlayPrevButton.disabled =
        busy || this.backStack.length === 0;
    }
    this.elements.autoPlayNextButton.disabled = busy;
    this.elements.autoPlayNextButton.hidden = runningUntil;
    this.elements.autoPlaySpeedGroup.hidden = !runningUntil;
    this.elements.autoPlaySlowerButton.disabled = this.speedIndex <= 0;
    this.elements.autoPlayFasterButton.disabled =
      this.speedIndex >= AUTO_PLAY_SPEEDS.length - 1;
    const prevLabel =
      this.speedIndex > 0
        ? AUTO_PLAY_SPEED_LABELS[this.speedIndex - 1]
        : undefined;
    const nextLabel =
      this.speedIndex < AUTO_PLAY_SPEEDS.length - 1
        ? AUTO_PLAY_SPEED_LABELS[this.speedIndex + 1]
        : undefined;
    this.elements.autoPlaySlowerButton.dataset['tooltip'] = prevLabel
      ? `Slow down auto play to ${prevLabel}`
      : 'Slow down auto play';
    this.elements.autoPlayFasterButton.dataset['tooltip'] =
      nextLabel === '∞'
        ? 'Fast-forward to instant solve (∞)'
        : nextLabel
          ? `Speed up auto play to ${nextLabel}`
          : 'Speed up auto play';
    this.elements.autoPlayFasterButton.textContent =
      nextLabel === '∞' ? '∞' : '»';
    this.elements.autoPlayFasterButton.classList.toggle(
      'auto_play_instant_next',
      nextLabel === '∞',
    );
    this.elements.autoPlaySpeedResetButton.textContent =
      AUTO_PLAY_SPEED_LABELS[this.speedIndex];
    this.elements.autoPlaySpeedResetButton.setAttribute(
      'aria-pressed',
      String(this.speedIndex !== NORMAL_AUTO_PLAY_SPEED_INDEX),
    );
    this.elements.autoPlayLevelSelect.disabled = runningUntil;
    setResponsiveButtonLabel(
      this.elements.autoPlayUntilButton,
      runningUntil ? '' : 'Play ',
      runningUntil ? 'Stop' : 'Until',
    );
    this.elements.autoPlayUntilButton.setAttribute(
      'aria-pressed',
      String(runningUntil),
    );
  }

  private applySingleHintStep(
    hint: PlayerHintInfo | undefined,
    config: AutoPlayConfig,
  ): void {
    if (!hint) {
      return;
    }
    this.pushBackSnapshot();
    if (config.flagLevel !== 'NO_FLAGS') {
      for (const m of hint.mines) {
        if (!this.game.getCellState(m).isFlagged) {
          this.callbacks.onReplayAction?.(m, 'FLAG');
          this.game.setCellFlagged(m, true, {AUTO_PLAYING: true});
        }
      }
    }
    if (hint.isChord) {
      this.recordAutoUnflagsForChord(hint.position);
      this.callbacks.onReplayAction?.(hint.position, 'CHORD');
      this.game.chordAutoPlayCell(hint.position);
    } else {
      if (this.game.getCellState(hint.position).isFlagged) {
        this.callbacks.onReplayAction?.(hint.position, 'UNFLAG');
      }
      this.callbacks.onReplayAction?.(hint.position, 'OPEN');
      this.game.openAutoPlayCell(hint.position);
    }
    if (config.flagLevel === 'FULL_FLAGS') {
      for (const m of this.game.getDirectBasicMines()) {
        if (!this.game.getCellState(m).isFlagged) {
          this.callbacks.onReplayAction?.(m, 'FLAG');
          this.game.setCellFlagged(m, true, {AUTO_PLAYING: true});
        }
      }
    }
    const elem = this.callbacks.getCellElement(hint.position);
    if (elem) {
      this.scrollCellIntoViewIfNeeded(elem, DEFAULT_AUTO_PLAY_DELAY_MS);
    }
  }

  playNextStep(): void {
    if (
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      this.callbacks.isPaused() ||
      this.mode !== undefined ||
      this.playNextInFlight
    ) {
      return;
    }
    const config = this.getConfig();
    if (this.callbacks.requestPlayerHint) {
      const reqId = ++this.pendingHintRequestId;
      this.playNextInFlight = true;
      void this.callbacks
        .requestPlayerHint(config)
        .then(hint => {
          if (
            reqId !== this.pendingHintRequestId ||
            this.mode !== undefined ||
            !this.game.isStarted() ||
            this.game.isComplete() ||
            this.game.isExploded() ||
            this.callbacks.isPaused()
          ) {
            return;
          }
          this.applySingleHintStep(hint, config);
        })
        .finally(() => {
          if (reqId === this.pendingHintRequestId) {
            this.playNextInFlight = false;
          }
        });
      return;
    }
    this.applySingleHintStep(this.game.getPlayerHint(config), config);
  }

  private beginUntilWithHint(
    firstHint: PlayerHintInfo | undefined,
    config: AutoPlayConfig,
    targetLevel: number,
  ): void {
    if (
      !firstHint ||
      !firstHint.isLogical ||
      firstHint.level === undefined ||
      firstHint.level >= targetLevel
    ) {
      return;
    }
    this.mode = 'UNTIL';
    this.moves = 0;
    this.elements.bodyElement.classList.add('auto-playing');
    this.callbacks.onSyncResetEmoji();
    this.syncControls();
    const firstMines =
      config.flagLevel !== 'NO_FLAGS'
        ? firstHint.mines.filter(m => !this.game.getCellState(m).isFlagged)
        : [];
    this.scheduleUntilStep(
      firstHint.position,
      firstMines,
      firstHint.isChord,
      targetLevel,
    );
  }

  toggleUntil(): void {
    if (this.mode === 'UNTIL') {
      this.stop();
      return;
    }
    if (
      this.mode !== undefined ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      this.callbacks.isPaused()
    ) {
      return;
    }
    const targetLevel =
      Number(this.elements.autoPlayLevelSelect.value) ||
      DEFAULT_AUTO_PLAY_LEVEL;
    const config = this.getConfig();
    const delay = this.getEffectiveUntilDelayMs();
    if (delay === 0) {
      this.pushBackSnapshot();
      this.callbacks.onReplayIncomplete?.();
      this.game.autoPlayUntil(targetLevel, config);
      if (this.speedIndex > NORMAL_AUTO_PLAY_SPEED_INDEX) {
        this.speedIndex = NORMAL_AUTO_PLAY_SPEED_INDEX;
      }
      this.syncControls();
      return;
    }
    if (this.callbacks.requestPlayerHint) {
      const reqId = ++this.pendingHintRequestId;
      void this.callbacks.requestPlayerHint(config).then(firstHint => {
        if (
          reqId !== this.pendingHintRequestId ||
          this.mode !== undefined ||
          !this.game.isStarted() ||
          this.game.isComplete() ||
          this.game.isExploded() ||
          this.callbacks.isPaused()
        ) {
          return;
        }
        this.beginUntilWithHint(firstHint, config, targetLevel);
      });
      return;
    }
    this.beginUntilWithHint(
      this.game.getPlayerHint(config),
      config,
      targetLevel,
    );
  }

  stop(skipEncode = false): void {
    this.pendingHintRequestId++;
    this.playNextInFlight = false;
    const hadMode = this.mode !== undefined;
    const wasUntil = this.mode === 'UNTIL';
    const moves = this.moves;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.pendingStep = undefined;
    this.cancelScroll();
    this.setHighlights(undefined);
    this.mode = undefined;
    this.moves = 0;
    // Reset fast-forward speeds back to 1x to prevent accidental runaways; keep slow speeds sticky.
    if (wasUntil && this.speedIndex > NORMAL_AUTO_PLAY_SPEED_INDEX) {
      this.speedIndex = NORMAL_AUTO_PLAY_SPEED_INDEX;
    }
    this.elements.bodyElement.classList.remove('auto-playing');
    if (hadMode) {
      this.syncControls();
      this.callbacks.onUpdateResetFace();
      if (!skipEncode && moves > 0 && this.game.isStarted()) {
        this.callbacks.onRequestBoardEncode();
      }
    }
  }

  private getEffectiveUntilDelayMs(): number {
    const speed = AUTO_PLAY_SPEEDS[this.speedIndex];
    if (!Number.isFinite(speed)) {
      return 0;
    }
    return Math.round(this.getDelayMs() / speed);
  }

  private setHighlights(safePos?: Position, minePositions?: Position[]): void {
    for (const elem of this.highlightElems) {
      elem.classList.remove('auto_play_target', 'auto_play_mine');
    }
    this.highlightElems = [];
    if (safePos) {
      const elem = this.callbacks.getCellElement(safePos);
      if (elem) {
        elem.classList.add('auto_play_target');
        this.highlightElems.push(elem);
      }
    }
    if (minePositions) {
      for (const mPos of minePositions) {
        const elem = this.callbacks.getCellElement(mPos);
        if (elem) {
          elem.classList.add('auto_play_mine');
          this.highlightElems.push(elem);
        }
      }
    }
  }

  cancelScroll(): void {
    if (this.scrollRaf !== undefined) {
      this.win.cancelAnimationFrame(this.scrollRaf);
      this.scrollRaf = undefined;
    }
  }

  scrollCellIntoViewIfNeeded(
    elem: HTMLButtonElement,
    delayMs: number,
    instant = false,
  ): void {
    this.cancelScroll();
    const container = this.elements.minefieldScrollElement;
    const containerRect = container.getBoundingClientRect();
    const cellRect = elem.getBoundingClientRect();
    const visLeft = containerRect.left;
    const visTop = containerRect.top;
    const visRight = visLeft + container.clientWidth;
    let visBottom = visTop + container.clientHeight;
    const bar = this.elements.autoPlayBar;
    if (bar) {
      const barRect = bar.getBoundingClientRect();
      if (barRect.height > 0 && barRect.top > visTop) {
        visBottom = Math.min(visBottom, barRect.top);
      }
    }
    if (
      cellRect.left >= visLeft &&
      cellRect.right <= visRight &&
      cellRect.top >= visTop &&
      cellRect.bottom <= visBottom
    ) {
      return;
    }

    const deltaX =
      cellRect.left +
      cellRect.width / 2 -
      (visLeft + container.clientWidth / 2);
    const deltaY =
      cellRect.top + cellRect.height / 2 - (visTop + (visBottom - visTop) / 2);
    const maxLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const startLeft = container.scrollLeft;
    const startTop = container.scrollTop;
    const targetLeft = Math.min(Math.max(0, startLeft + deltaX), maxLeft);
    const targetTop = Math.min(Math.max(0, startTop + deltaY), maxTop);
    if (
      Math.abs(targetLeft - startLeft) < 1 &&
      Math.abs(targetTop - startTop) < 1
    ) {
      return;
    }

    if (instant) {
      container.scrollLeft = targetLeft;
      container.scrollTop = targetTop;
      return;
    }

    const durationMs = Math.min(120, Math.max(40, Math.floor(delayMs * 0.55)));
    const startTime = performance.now();
    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / durationMs, 1);
      const eased = 1 - (1 - t) ** 3;
      container.scrollLeft = startLeft + (targetLeft - startLeft) * eased;
      container.scrollTop = startTop + (targetTop - startTop) * eased;
      if (t < 1) {
        this.scrollRaf = this.win.requestAnimationFrame(step);
      } else {
        this.scrollRaf = undefined;
      }
    };
    this.scrollRaf = this.win.requestAnimationFrame(step);
  }

  private scheduleUntilStep(
    pos: Position,
    mines: Position[],
    isChord: boolean,
    targetLevel: number,
    phase: 'MINES' | 'ACTION' | 'BASIC_MINES' = mines.length > 0
      ? 'MINES'
      : 'ACTION',
    basicMines?: Position[],
  ): void {
    const delayMs = this.getEffectiveUntilDelayMs();
    this.pendingStep = {
      pos,
      mines,
      basicMines,
      isChord,
      phase,
      targetLevel,
      startedAt: performance.now(),
    };
    if (delayMs === 0) {
      this.flushUntilInMemory();
      return;
    }
    if (phase === 'MINES') {
      const nextMine = mines[0];
      this.setHighlights(undefined, [nextMine]);
      const mineElem = this.callbacks.getCellElement(nextMine);
      if (mineElem) {
        this.scrollCellIntoViewIfNeeded(mineElem, delayMs);
      }
    } else if (phase === 'ACTION') {
      this.setHighlights(pos);
      const elem = this.callbacks.getCellElement(pos);
      if (elem) {
        this.scrollCellIntoViewIfNeeded(elem, delayMs);
      }
    } else if (phase === 'BASIC_MINES' && basicMines && basicMines.length > 0) {
      const nextMine = basicMines[0];
      this.setHighlights(undefined, [nextMine]);
      const mineElem = this.callbacks.getCellElement(nextMine);
      if (mineElem) {
        this.scrollCellIntoViewIfNeeded(mineElem, delayMs);
      }
    }
    this.timer = setTimeout(() => this.executePendingUntilStep(), delayMs);
  }

  private executePendingUntilStep(): void {
    this.timer = undefined;
    const pending = this.pendingStep;
    this.pendingStep = undefined;
    if (this.mode !== 'UNTIL' || !pending) {
      return;
    }
    this.cancelScroll();
    this.setHighlights(undefined);
    if (pending.phase === 'MINES') {
      this.pushBackSnapshot();
      this.callbacks.onReplayAction?.(pending.mines[0], 'FLAG');
      this.game.setCellFlagged(pending.mines[0], true, {AUTO_PLAYING: true});
      const remaining = pending.mines.slice(1);
      this.scheduleUntilStep(
        pending.pos,
        remaining,
        pending.isChord,
        pending.targetLevel,
        remaining.length > 0 ? 'MINES' : 'ACTION',
      );
      return;
    }
    if (pending.phase === 'ACTION') {
      this.pushBackSnapshot();
      this.moves++;
      if (pending.isChord) {
        this.recordAutoUnflagsForChord(pending.pos);
        this.callbacks.onReplayAction?.(pending.pos, 'CHORD');
        this.game.chordAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
      } else {
        if (this.game.getCellState(pending.pos).isFlagged) {
          this.callbacks.onReplayAction?.(pending.pos, 'UNFLAG');
        }
        this.callbacks.onReplayAction?.(pending.pos, 'OPEN');
        this.game.openAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
      }
      if (
        this.mode !== 'UNTIL' ||
        !this.game.isStarted() ||
        this.game.isComplete() ||
        this.game.isExploded()
      ) {
        this.stop(true);
        return;
      }
      if (this.getConfig().flagLevel === 'FULL_FLAGS') {
        const basicMines = this.game.getDirectBasicMines();
        if (basicMines.length > 0) {
          this.scheduleUntilStep(
            pending.pos,
            [],
            pending.isChord,
            pending.targetLevel,
            'BASIC_MINES',
            basicMines,
          );
          return;
        }
      }
      this.advanceToNextStep(pending.targetLevel);
      return;
    }
    if (pending.phase === 'BASIC_MINES') {
      const basicMines = pending.basicMines ?? [];
      if (basicMines.length > 0) {
        this.pushBackSnapshot();
        this.callbacks.onReplayAction?.(basicMines[0], 'FLAG');
        this.game.setCellFlagged(basicMines[0], true, {AUTO_PLAYING: true});
        const remaining = basicMines.slice(1);
        if (remaining.length > 0) {
          this.scheduleUntilStep(
            pending.pos,
            [],
            pending.isChord,
            pending.targetLevel,
            'BASIC_MINES',
            remaining,
          );
          return;
        }
      }
      if (
        this.mode !== 'UNTIL' ||
        !this.game.isStarted() ||
        this.game.isComplete() ||
        this.game.isExploded()
      ) {
        this.stop(true);
        return;
      }
      this.advanceToNextStep(pending.targetLevel);
    }
  }

  private scheduleNextFromHint(
    nextHint: PlayerHintInfo | undefined,
    config: AutoPlayConfig,
    targetLevel: number,
  ): void {
    if (
      !nextHint ||
      !nextHint.isLogical ||
      nextHint.level === undefined ||
      nextHint.level >= targetLevel
    ) {
      this.stop();
      return;
    }
    const nextMines =
      config.flagLevel !== 'NO_FLAGS'
        ? nextHint.mines.filter(m => !this.game.getCellState(m).isFlagged)
        : [];
    this.scheduleUntilStep(
      nextHint.position,
      nextMines,
      nextHint.isChord,
      targetLevel,
    );
  }

  private advanceToNextStep(targetLevel: number): void {
    const config = this.getConfig();
    if (this.callbacks.requestPlayerHint) {
      const reqId = ++this.pendingHintRequestId;
      void this.callbacks.requestPlayerHint(config).then(nextHint => {
        if (
          reqId !== this.pendingHintRequestId ||
          this.mode !== 'UNTIL' ||
          !this.game.isStarted() ||
          this.game.isComplete() ||
          this.game.isExploded() ||
          this.callbacks.isPaused()
        ) {
          return;
        }
        this.scheduleNextFromHint(nextHint, config, targetLevel);
      });
      return;
    }
    this.scheduleNextFromHint(
      this.game.getPlayerHint(config),
      config,
      targetLevel,
    );
  }

  private flushUntilInMemory(): void {
    const pending = this.pendingStep;
    this.pendingStep = undefined;
    this.cancelScroll();
    this.setHighlights(undefined);
    const config = this.getConfig();
    if (pending) {
      this.pushBackSnapshot();
      if (pending.phase === 'MINES' || pending.phase === 'ACTION') {
        if (pending.phase === 'MINES' && config.flagLevel !== 'NO_FLAGS') {
          for (const m of pending.mines) {
            this.callbacks.onReplayAction?.(m, 'FLAG');
            this.game.setCellFlagged(m, true, {AUTO_PLAYING: true});
          }
        }
        this.moves++;
        if (pending.isChord) {
          this.recordAutoUnflagsForChord(pending.pos);
          this.callbacks.onReplayAction?.(pending.pos, 'CHORD');
          this.game.chordAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
        } else {
          if (this.game.getCellState(pending.pos).isFlagged) {
            this.callbacks.onReplayAction?.(pending.pos, 'UNFLAG');
          }
          this.callbacks.onReplayAction?.(pending.pos, 'OPEN');
          this.game.openAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
        }
        if (config.flagLevel === 'FULL_FLAGS') {
          for (const bm of this.game.getDirectBasicMines()) {
            if (!this.game.getCellState(bm).isFlagged) {
              this.callbacks.onReplayAction?.(bm, 'FLAG');
              this.game.setCellFlagged(bm, true, {AUTO_PLAYING: true});
            }
          }
        }
      } else if (pending.phase === 'BASIC_MINES' && pending.basicMines) {
        for (const bm of pending.basicMines) {
          if (!this.game.getCellState(bm).isFlagged) {
            this.callbacks.onReplayAction?.(bm, 'FLAG');
            this.game.setCellFlagged(bm, true, {AUTO_PLAYING: true});
          }
        }
      }
      if (
        this.mode === 'UNTIL' &&
        this.game.isStarted() &&
        !this.game.isComplete() &&
        !this.game.isExploded()
      ) {
        this.callbacks.onReplayIncomplete?.();
        this.moves += this.game.autoPlayUntil(pending.targetLevel, config, {
          AUTO_PLAYING: true,
        });
      }
    }
    if (this.mode === 'UNTIL') {
      this.stop();
    }
  }

  private recordAutoUnflagsForChord(pos: Position): void {
    if (!this.callbacks.onReplayAction) return;
    const state = this.game.getBoardState();
    const w = state.width;
    const h = state.height;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = pos.x + dx;
        const ny = pos.y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const np = {x: nx, y: ny};
        const cell = this.game.getCellState(np);
        const known = state.cellData[ny * w + nx];
        if (
          !cell.isOpened &&
          !cell.isWall &&
          cell.isFlagged &&
          !known?.isMine
        ) {
          this.callbacks.onReplayAction(np, 'UNFLAG');
        }
      }
    }
  }
}
