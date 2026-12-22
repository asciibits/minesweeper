import {GameConfig, MAX_DIFFICULTY_SCORE} from '../minesweeper/game_engine.js';
import {
  estimateHuntDurationMs,
  maxBbbvForCells,
} from '../minesweeper/wasm_game_engine.js';

/** Formats a duration in ms into a coarse, human-friendly bucket. */
export function formatRoundedDuration(ms: number): string {
  if (ms < 1000) return '< 1 s';
  const sec = ms / 1000;
  if (sec < 10) return `~${Math.round(sec)} s`;
  if (sec < 60) return `~${Math.round(sec / 5) * 5} s`;
  const min = sec / 60;
  if (min < 10) return `~${Math.round(min)} min`;
  return `~${Math.round(min / 5) * 5} min`;
}

/**
 * Formats the hunt duration readout and tooltip (including exponential tail
 * bounds and Web Worker speedup) for display in Board Criteria.
 */
export function formatHuntEstimate(
  durationMs: number | undefined,
  isTrivialOnly: boolean,
  workerCount: number,
): {text: string; tooltip: string; slow: boolean} {
  if (durationMs === undefined) {
    if (isTrivialOnly) {
      return {
        text: 'Est. search: < 1 s',
        tooltip: 'Trivial-only search finishes almost immediately.',
        slow: false,
      };
    }
    return {
      text: 'Est. search: unsatisfiable',
      tooltip: 'No board can satisfy these criteria together.',
      slow: true,
    };
  }
  if (durationMs === 0) {
    return {
      text: 'Est. search: instant',
      tooltip: 'No search criteria active.',
      slow: false,
    };
  }
  const workers = Math.max(1, Math.round(workerCount));
  const avg = formatRoundedDuration(durationMs);
  const p95Ms = durationMs * -Math.log(0.05);
  const p95 = formatRoundedDuration(p95Ms);
  const boostNote =
    workers > 1 ? ` (~${workers}× speedup with ${workers} workers)` : '';
  return {
    text: p95Ms < 1000 ? 'Est. search: < 1 s' : `Est. search: up to ${p95}`,
    tooltip: `95% of searches finish within ${p95}${boostNote}. Average ${avg}.`,
    slow: durationMs >= 5000,
  };
}

/**
 * World-record minimum 3BV for standard presets (Expert, Intermediate,
 * Beginner).
 */
export function getStandardWrMinBbbv(
  width: number,
  height: number,
  mines: number,
): number | undefined {
  if (width === 30 && height === 16 && mines === 99) return 100;
  if (width === 16 && height === 16 && mines === 40) return 30;
  if (width === 9 && height === 9 && mines === 10) return 2;
  return undefined;
}

export interface BoardCriteriaElements {
  widthElement: HTMLInputElement;
  heightElement: HTMLInputElement;
  mineCountElement: HTMLInputElement;
  noMineElement: HTMLInputElement;
  openAreaElement: HTMLInputElement;
  minePossibleElement: HTMLInputElement;
  noGuessElement: HTMLInputElement;
  difficultyMinElement: HTMLInputElement;
  difficultyMaxElement: HTMLInputElement;
  difficultyScoreRange: HTMLElement;
  difficultyScoreValue: HTMLElement;
  bbbvMinElement: HTMLInputElement;
  bbbvMaxElement: HTMLInputElement;
  bbbvRange: HTMLElement;
  bbbvValue: HTMLElement;
  wrBbbvElement: HTMLInputElement;
  wrBbbvLabel: HTMLElement;
  difficultyLevelsSummary: HTMLElement;
  difficultyLevelElements: HTMLSelectElement[];
  huntEstimateElement: HTMLElement;
}

export interface BoardCriteriaCallbacks {
  getBoardConfig: () => GameConfig;
  getWorkerCount: () => number;
  getUsPerCell: () => number;
  isGameStarted: () => boolean;
  onSaveState: () => void;
  onRebuildMineField: () => void;
}

/**
 * Manages Board Criteria controls: No Guess constraints, Opening Style lock,
 * Difficulty Score & 3BV dual-range sliders, WR min bounds, Difficulty Levels
 * summary text, and hunt-time estimation display.
 */
export class BoardCriteriaController {
  constructor(
    private readonly elements: BoardCriteriaElements,
    private readonly callbacks: BoardCriteriaCallbacks,
  ) {}

  bindDualRange(
    minEl: HTMLInputElement,
    maxEl: HTMLInputElement,
    rangeEl: HTMLElement,
    getMaxLimit: () => number,
    step: number,
    update: (changed?: 'MIN' | 'MAX') => void,
  ): void {
    minEl.addEventListener('input', () => {
      update('MIN');
      this.syncNoGuessForDifficultyCriteria();
      this.updateHuntEstimate();
    });
    maxEl.addEventListener('input', () => {
      update('MAX');
      this.syncNoGuessForDifficultyCriteria();
      this.updateHuntEstimate();
    });
    const onChange = () => {
      this.callbacks.onSaveState();
      if (!this.callbacks.isGameStarted()) {
        this.callbacks.onRebuildMineField();
      }
    };
    minEl.addEventListener('change', onChange);
    maxEl.addEventListener('change', onChange);
    rangeEl.addEventListener('pointerdown', e => {
      if (e.target === minEl || e.target === maxEl) {
        return;
      }
      const rect = rangeEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const maxLimit = getMaxLimit();
      if (maxLimit <= 0) return;
      const ratio = Math.min(
        Math.max((e.clientX - rect.left) / rect.width, 0),
        1,
      );
      const clicked = Math.round((ratio * maxLimit) / step) * step;
      const minVal = minEl.valueAsNumber;
      const maxVal = maxEl.valueAsNumber;
      const moveMin =
        clicked < minVal ||
        (clicked <= maxVal &&
          Math.abs(clicked - minVal) <= Math.abs(clicked - maxVal));
      if (moveMin) {
        minEl.value = String(clicked);
        update('MIN');
      } else {
        maxEl.value = String(clicked);
        update('MAX');
      }
      this.syncNoGuessForDifficultyCriteria();
      this.updateHuntEstimate();
      onChange();
    });
  }

  updateDifficultyLevelsSummary(): void {
    let required = 0;
    let prohibited = 0;
    for (const el of this.elements.difficultyLevelElements) {
      if (el.value === 'REQUIRED') required++;
      else if (el.value === 'PROHIBITED') prohibited++;
    }
    const parts: string[] = [];
    if (required > 0) parts.push(`${required} req`);
    if (prohibited > 0) parts.push(`${prohibited} excl`);
    if (parts.length === 0) {
      this.elements.difficultyLevelsSummary.textContent = '';
      this.elements.difficultyLevelsSummary.hidden = true;
    } else {
      this.elements.difficultyLevelsSummary.textContent = `(${parts.join(', ')})`;
      this.elements.difficultyLevelsSummary.hidden = false;
    }
  }

  syncNoGuessForDifficultyCriteria(): void {
    const hasDifficultyCriteria =
      this.elements.difficultyMinElement.valueAsNumber > 0 ||
      this.elements.difficultyMaxElement.valueAsNumber < MAX_DIFFICULTY_SCORE ||
      this.elements.difficultyLevelElements.some(el => el.value !== 'ALLOWED');
    if (hasDifficultyCriteria) {
      this.elements.noGuessElement.checked = true;
    }
    this.elements.noGuessElement.disabled = hasDifficultyCriteria;
    const noGuessRow = this.elements.noGuessElement.closest(
      '.no_guess_row',
    ) as HTMLElement | null;
    if (noGuessRow) {
      this.setDisabledTooltipReason(
        noGuessRow,
        hasDifficultyCriteria,
        'Disabled: required by difficulty criteria',
      );
    }
    this.syncOpeningStyleForNoGuess();
  }

  syncOpeningStyleForNoGuess(): boolean {
    const noGuess = this.elements.noGuessElement.checked;
    this.elements.noMineElement.disabled = noGuess;
    this.elements.minePossibleElement.disabled = noGuess;
    for (const input of [
      this.elements.noMineElement,
      this.elements.minePossibleElement,
    ]) {
      const label = input.nextElementSibling as HTMLElement | null;
      if (label) {
        this.setDisabledTooltipReason(
          label,
          noGuess,
          'Disabled: No Guess requires Open Area',
        );
      }
    }
    if (noGuess && !this.elements.openAreaElement.checked) {
      this.elements.openAreaElement.checked = true;
      return true;
    }
    return false;
  }

  updateHuntEstimate(): void {
    const workerCount = this.callbacks.getWorkerCount();
    const rawDurationMs = estimateHuntDurationMs(
      this.callbacks.getBoardConfig(),
      this.callbacks.getUsPerCell(),
    );
    const durationMs =
      rawDurationMs !== undefined && rawDurationMs > 0
        ? rawDurationMs / workerCount
        : rawDurationMs;
    const isTrivialOnly =
      this.elements.difficultyMinElement.valueAsNumber === 0 &&
      this.elements.difficultyMaxElement.valueAsNumber === 0 &&
      !this.elements.difficultyLevelElements.some(d => d.value === 'REQUIRED');
    const formatted = formatHuntEstimate(
      durationMs,
      isTrivialOnly,
      workerCount,
    );
    const el = this.elements.huntEstimateElement;
    el.textContent = formatted.text;
    el.title = formatted.tooltip;
    el.classList.toggle('slow', formatted.slow);
  }

  getBbbvMinLimit(): number {
    const wrMin = getStandardWrMinBbbv(
      this.elements.widthElement.valueAsNumber,
      this.elements.heightElement.valueAsNumber,
      this.elements.mineCountElement.valueAsNumber,
    );
    return wrMin !== undefined && this.elements.wrBbbvElement.checked
      ? wrMin
      : 0;
  }

  getBbbvLimit(): number {
    const w = Math.max(1, this.elements.widthElement.valueAsNumber || 1);
    const h = Math.max(1, this.elements.heightElement.valueAsNumber || 1);
    return maxBbbvForCells(w * h);
  }

  syncBbbvBounds(): void {
    const wrMin = getStandardWrMinBbbv(
      this.elements.widthElement.valueAsNumber,
      this.elements.heightElement.valueAsNumber,
      this.elements.mineCountElement.valueAsNumber,
    );
    this.elements.wrBbbvLabel.hidden = wrMin === undefined;
    // Read current values before updating .max so browser clamping doesn't trap
    // minBbbv at the new board's max when switching from a larger board.
    const prevMinVal = this.elements.bbbvMinElement.valueAsNumber;
    const prevMaxVal = this.elements.bbbvMaxElement.valueAsNumber;
    const prevEffectiveMin =
      Number(this.elements.bbbvMinElement.dataset['effectiveMin']) || 0;
    const prevMax = Number(this.elements.bbbvMaxElement.max) || 0;
    const wasAtMin = prevMinVal <= prevEffectiveMin;
    const wasAtMax = prevMaxVal >= prevMax;
    const newMin = this.getBbbvMinLimit();
    const newMax = this.getBbbvLimit();
    this.elements.bbbvMinElement.min = '0';
    this.elements.bbbvMaxElement.min = '0';
    this.elements.bbbvMinElement.max = String(newMax);
    this.elements.bbbvMaxElement.max = String(newMax);
    if (wasAtMin || prevMinVal < newMin || prevMinVal > newMax) {
      this.elements.bbbvMinElement.value = String(newMin);
    }
    if (wasAtMax || prevMaxVal > newMax) {
      this.elements.bbbvMaxElement.value = String(newMax);
    }
    this.elements.bbbvMinElement.dataset['effectiveMin'] = String(newMin);
    this.updateBbbvRange();
  }

  updateDifficultyRange(changed?: 'MIN' | 'MAX'): void {
    const isZeroZero =
      this.elements.difficultyMinElement.valueAsNumber === 0 &&
      this.elements.difficultyMaxElement.valueAsNumber === 0;
    this.updateDualRange(
      this.elements.difficultyMinElement,
      this.elements.difficultyMaxElement,
      this.elements.difficultyScoreRange,
      this.elements.difficultyScoreValue,
      MAX_DIFFICULTY_SCORE,
      isZeroZero ? 0 : 0.5,
      1,
      changed,
    );
    const narrow =
      this.elements.difficultyMaxElement.valueAsNumber -
        this.elements.difficultyMinElement.valueAsNumber <
      2.0;
    this.elements.difficultyScoreValue.classList.toggle('narrow', narrow);
  }

  updateBbbvRange(changed?: 'MIN' | 'MAX'): void {
    const minLimit = this.getBbbvMinLimit();
    if (this.elements.bbbvMinElement.valueAsNumber < minLimit) {
      this.elements.bbbvMinElement.value = String(minLimit);
    }
    if (this.elements.bbbvMaxElement.valueAsNumber < minLimit) {
      this.elements.bbbvMaxElement.value = String(minLimit);
    }
    this.updateDualRange(
      this.elements.bbbvMinElement,
      this.elements.bbbvMaxElement,
      this.elements.bbbvRange,
      this.elements.bbbvValue,
      this.getBbbvLimit(),
      5,
      0,
      changed,
    );
  }

  private setDisabledTooltipReason(
    el: HTMLElement,
    disabled: boolean,
    reason: string,
  ): void {
    if (el.dataset['baseTooltip'] === undefined) {
      el.dataset['baseTooltip'] =
        el.dataset['tooltip'] ?? el.getAttribute('title') ?? '';
      el.removeAttribute('title');
    }
    const base = el.dataset['baseTooltip'];
    el.dataset['tooltip'] = disabled ? `${base} (${reason})` : base;
  }

  private updateDualRange(
    minEl: HTMLInputElement,
    maxEl: HTMLInputElement,
    rangeEl: HTMLElement,
    valueEl: HTMLElement,
    maxLimit: number,
    minGap: number,
    decimals: number,
    changed?: 'MIN' | 'MAX',
  ): void {
    const minLimit = Number(minEl.min) || 0;
    let minVal = minEl.valueAsNumber;
    let maxVal = maxEl.valueAsNumber;
    if (isNaN(minVal)) minVal = minLimit;
    if (isNaN(maxVal)) maxVal = maxLimit;
    const gap = Math.min(minGap, Math.max(0, maxLimit - minLimit));

    if (changed === 'MIN' && minVal > maxVal - gap) {
      minVal = Math.max(minLimit, maxVal - gap);
      minEl.value = String(minVal);
    } else if (changed === 'MAX' && maxVal < minVal + gap) {
      maxVal = Math.min(maxLimit, minVal + gap);
      maxEl.value = String(maxVal);
    } else if (maxVal - minVal < gap) {
      maxVal = Math.min(maxLimit, minVal + gap);
      maxEl.value = String(maxVal);
    }

    const span = maxLimit - minLimit || 1;
    rangeEl.style.setProperty(
      '--min-pct',
      `${((minVal - minLimit) / span) * 100}%`,
    );
    rangeEl.style.setProperty(
      '--max-pct',
      `${((maxVal - minLimit) / span) * 100}%`,
    );
    valueEl.textContent = `${minVal.toFixed(decimals)} – ${maxVal.toFixed(decimals)}`;
  }
}
