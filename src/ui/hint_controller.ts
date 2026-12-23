import {GameEngine, Position} from '../minesweeper/game_engine.js';

export type HintModifierKey = 'Shift' | 'Control' | 'Alt' | 'Meta';

/** Formats a mine probability in `[0, 1]` for `[data-prob]` badges. */
export function formatProbabilityLabel(
  p: number,
  isEstimated: boolean,
): string {
  const baseLabel =
    p < 0.01 ? '<1' : p > 0.99 ? '>99' : String(Math.round(p * 100));
  return isEstimated ? `${baseLabel}?` : baseLabel;
}

export interface HintElements {
  bodyElement: HTMLBodyElement;
  enableSingleHintElement: HTMLInputElement;
  enableInferencesElement: HTMLInputElement;
  enableProbabilitiesElement: HTMLInputElement;
  mobileControlsElement: HTMLInputElement;
  mobileHintToggleButton: HTMLButtonElement;
}

export interface HintCallbacks {
  getCellElement: (pos: Position) => HTMLButtonElement | undefined;
  getCellElements: () => HTMLButtonElement[];
  hasOpenOverlay: () => boolean;
  isPaused: () => boolean;
  onStopAutoPlay: () => void;
}

/**
 * Manages visual solver hint overlays (Single hint, All inferences,
 * Probabilities), the mobile Hints toggle, Auto flag (`G`), and the shared
 * `start=` green opening-cell highlight.
 */
export class HintController {
  mobileHintsActive = false;
  startHintPos?: Position;

  constructor(
    private readonly game: GameEngine,
    private readonly elements: HintElements,
    private readonly callbacks: HintCallbacks,
  ) {}

  isActiveHintModifier(key: HintModifierKey): boolean {
    return (
      (this.elements.enableSingleHintElement.checked && key === 'Shift') ||
      (this.elements.enableInferencesElement.checked && key === 'Control') ||
      (this.elements.enableProbabilitiesElement.checked && key === 'Alt')
    );
  }

  handleKeyEvent(event: KeyboardEvent, isDown: boolean): void {
    if (
      this.callbacks.hasOpenOverlay() ||
      this.elements.bodyElement.classList.contains('paused')
    ) {
      return;
    }
    if (
      event.key !== 'Shift' &&
      event.key !== 'Control' &&
      event.key !== 'Alt' &&
      event.key !== 'Meta'
    ) {
      return;
    }
    const key = event.key as HintModifierKey;
    if (!this.isActiveHintModifier(key)) {
      return;
    }
    event.preventDefault();
    if (!isDown) {
      this.clearOverlays();
      return;
    }
    if (event.repeat || !this.game.isStarted()) {
      return;
    }

    if (this.elements.enableSingleHintElement.checked && key === 'Shift') {
      this.applySingleHintOverlay();
    }
    if (this.elements.enableInferencesElement.checked && key === 'Control') {
      this.applyInferencesOverlay();
    }
    if (this.elements.enableProbabilitiesElement.checked && key === 'Alt') {
      this.applyProbabilitiesOverlay();
    }
  }

  autoFlagDirectBasicMines(): void {
    if (
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      this.callbacks.isPaused()
    ) {
      return;
    }
    this.callbacks.onStopAutoPlay();
    const basicMines = this.game.getDirectBasicMines();
    if (basicMines.length === 0) {
      return;
    }
    for (const m of basicMines) {
      this.game.setCellFlagged(m, true);
    }
  }

  hasEnabledHintTypes(): boolean {
    return (
      this.elements.enableSingleHintElement.checked ||
      this.elements.enableInferencesElement.checked ||
      this.elements.enableProbabilitiesElement.checked
    );
  }

  syncMobileOverlays(): void {
    const hasHints = this.hasEnabledHintTypes();
    if (!hasHints) {
      this.mobileHintsActive = false;
    }
    this.elements.mobileHintToggleButton.hidden = !hasHints;
    this.elements.mobileHintToggleButton.disabled = !hasHints;
    this.elements.mobileHintToggleButton.setAttribute(
      'aria-pressed',
      String(this.mobileHintsActive),
    );
    this.clearOverlays();
    if (
      !this.elements.mobileControlsElement.checked ||
      !this.mobileHintsActive ||
      this.callbacks.hasOpenOverlay() ||
      this.elements.bodyElement.classList.contains('paused') ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded()
    ) {
      return;
    }
    if (this.elements.enableSingleHintElement.checked) {
      this.applySingleHintOverlay();
    }
    if (this.elements.enableInferencesElement.checked) {
      this.applyInferencesOverlay();
    }
    if (this.elements.enableProbabilitiesElement.checked) {
      this.applyProbabilitiesOverlay();
    }
  }

  applyStartHint(): void {
    if (!this.startHintPos || this.game.isStarted()) {
      return;
    }
    const {x, y} = this.startHintPos;
    if (
      x < 0 ||
      y < 0 ||
      x >= this.game.getWidth() ||
      y >= this.game.getHeight()
    ) {
      return;
    }
    if (this.game.getCellState(this.startHintPos).isWall) {
      return;
    }
    this.callbacks
      .getCellElement(this.startHintPos)
      ?.classList.add('start_hint');
  }

  clearStartHint(): void {
    this.startHintPos = undefined;
    for (const elem of this.callbacks.getCellElements()) {
      elem.classList.remove('start_hint');
    }
  }

  clearOverlays(): void {
    for (const elem of this.callbacks.getCellElements()) {
      elem.classList.remove('hint_safe', 'hint_mine', 'hint_wrong');
      elem.removeAttribute('data-prob');
    }
  }

  private applySingleHintOverlay(): void {
    const hint = this.game.getPlayerHint();
    if (!hint) {
      return;
    }
    if (hint.isChord) {
      for (const pos of hint.mines) {
        if (!this.game.getCellState(pos).isFlagged) {
          this.callbacks.getCellElement(pos)?.classList.add('hint_mine');
        }
      }
      this.callbacks.getCellElement(hint.position)?.classList.add('hint_safe');
    } else {
      const elem = this.callbacks.getCellElement(hint.position);
      if (!elem) return;
      if (this.game.getCellState(hint.position).isFlagged) {
        elem.classList.add('hint_wrong');
      } else {
        elem.classList.add('hint_safe');
      }
    }
  }

  private applyInferencesOverlay(): void {
    const {safe, mines} = this.game.getInferences();
    for (const pos of safe) {
      const elem = this.callbacks.getCellElement(pos);
      if (!elem) continue;
      if (this.game.getCellState(pos).isFlagged) {
        elem.classList.add('hint_wrong');
      } else {
        elem.classList.add('hint_safe');
      }
    }
    for (const pos of mines) {
      if (!this.game.getCellState(pos).isFlagged) {
        this.callbacks.getCellElement(pos)?.classList.add('hint_mine');
      }
    }
  }

  private applyProbabilitiesOverlay(): void {
    const probs = this.game.getProbabilities();
    const width = this.game.getWidth();
    const cellElements = this.callbacks.getCellElements();
    for (let i = 0; i < probs.length; i++) {
      const probInfo = probs[i];
      if (probInfo === undefined) continue;
      const p = probInfo.probability;
      const pos = {x: i % width, y: Math.floor(i / width)};
      const isFlagged = this.game.getCellState(pos).isFlagged;
      const elem = cellElements[i];
      if (!elem) continue;
      if (p === 0) {
        elem.classList.add(isFlagged ? 'hint_wrong' : 'hint_safe');
        continue;
      }
      if (p === 1) {
        if (!isFlagged) {
          elem.classList.add('hint_mine');
        }
        continue;
      }
      elem.setAttribute(
        'data-prob',
        formatProbabilityLabel(p, probInfo.isEstimated),
      );
    }
  }
}
