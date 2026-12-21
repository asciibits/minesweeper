import initWasm from 'minesweeper_solver_wasm';
import lottie, {AnimationItem, LottiePlayer} from 'lottie-web';
import {
  AutoPlayChordStrategy,
  AutoPlayConfig,
  AutoPlayFlagLevel,
  BoardCriteriaConfig,
  BoardEvent,
  BoardEventType,
  CellEventType,
  DifficultyLevelRule,
  FateMode,
  GameCellEvent,
  GameEngine,
  MAX_DIFFICULTY_SCORE,
  OpeningRestrictions,
  Position,
} from '../minesweeper/game_engine.js';
import {
  WasmGameEngine,
  calibrateHuntSpeed,
  estimateHuntDurationMs,
  maxBbbvForCells,
} from '../minesweeper/wasm_game_engine.js';
import {
  BoardIdWorker,
  EncodeBoardIdListener,
} from '../minesweeper/board_id_worker.js';
import {HuntWorker} from '../minesweeper/hunt_worker.js';
import {
  EncodedBoardState,
  KnownBoardState,
  decodeBoardState,
  decodeTiming,
  decodeView,
  encodeTiming,
  encodeView,
  ViewCell,
} from '../minesweeper/minesweeper_storage.js';

/** Default delay between automated moves (ms). */
const DEFAULT_AUTO_PLAY_DELAY_MS = 200;
const MAX_AUTO_PLAY_DELAY_MS = 5000;
/** Default Solve Level for Play Until when no Difficulty Level is REQUIRED. */
const DEFAULT_AUTO_PLAY_LEVEL = 4;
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
const PRACTICE_WIDTH = 12;
const PRACTICE_HEIGHT = 12;
const PRACTICE_MINES = 30;
const PRACTICE_PARAM_LEVELS: Record<string, number> = {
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

const PRACTICE_LEVEL_LABELS: Record<number, string> = {
  1: 'Basic',
  2: 'Pair',
  3: 'Simple Mine Count',
  4: 'Triple Linear',
  5: 'Triple Coupled',
  6: 'Coupled Mine Count',
  7: 'Contradiction',
  8: 'Complex',
};

function formatPracticeParam(level: number): string {
  return PRACTICE_LEVEL_SLUGS[level] ?? String(level);
}

function parsePracticeParam(raw: string | null): number | undefined {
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

function getDefaultAutoPlayLevel(
  levelRules?: Record<number, DifficultyLevelRule>,
): number {
  for (let level = 2; level <= 8; level++) {
    if (levelRules?.[level] === 'REQUIRED') {
      return level;
    }
  }
  return DEFAULT_AUTO_PLAY_LEVEL;
}

function parseStartParam(raw: string | null): Position | undefined {
  if (!raw) return undefined;
  const match = /^(\d+),(\d+)$/.exec(raw.trim());
  if (!match) return undefined;
  return {x: Number(match[1]), y: Number(match[2])};
}

/** Initialize the UI */
export async function initUi(win: Window) {
  await initWasm();
  let ui: MinesweeperUi;

  const url = new URL(win.location.href);
  const boardId = url.searchParams.get('board_id');
  const view = url.searchParams.get('view');
  const timing = url.searchParams.get('timing') ?? undefined;
  const startPos = parseStartParam(url.searchParams.get('start'));
  const practiceLevel = parsePracticeParam(url.searchParams.get('practice'));
  if (boardId) {
    const viewState = url.searchParams.get('view_state') ?? undefined;
    ui = new MinesweeperUi(
      win,
      boardId,
      viewState,
      undefined,
      timing,
      startPos,
      practiceLevel,
    );
  } else if (view) {
    ui = new MinesweeperUi(
      win,
      undefined,
      undefined,
      view,
      timing,
      startPos,
      practiceLevel,
    );
  } else {
    ui = new MinesweeperUi(
      win,
      undefined,
      undefined,
      undefined,
      undefined,
      startPos,
      practiceLevel,
    );
  }

  // for debugging in the UI, make the board available to the console
  (win as unknown as Record<string, unknown>)['minesweeper'] = ui;
}

/** A Class to manage all the UI elements of the game */
class MinesweeperUi implements EncodeBoardIdListener {
  // the Game engine
  private readonly game: GameEngine;
  private getCellElement(pos: Position): HTMLButtonElement {
    return this.cellElements[pos.y * this.boardWidth + pos.x];
  }

  private boardWidth = 0;
  private cellElements: HTMLButtonElement[] = [];
  private readonly boardIdWorker: BoardIdWorker;
  private readonly huntWorker: HuntWorker;

  // the UI elements
  private readonly bodyElement: HTMLBodyElement;
  private readonly widthElement: HTMLInputElement;
  private readonly heightElement: HTMLInputElement;
  private readonly mineCountElement: HTMLInputElement;
  private readonly noGuessElement: HTMLInputElement;
  private readonly multiWorkerHuntElement: HTMLInputElement;
  private readonly difficultyMinElement: HTMLInputElement;
  private readonly difficultyMaxElement: HTMLInputElement;
  private readonly difficultyScoreRange: HTMLElement;
  private readonly difficultyScoreValue: HTMLElement;
  private readonly bbbvMinElement: HTMLInputElement;
  private readonly bbbvMaxElement: HTMLInputElement;
  private readonly bbbvRange: HTMLElement;
  private readonly bbbvValue: HTMLElement;
  private readonly wrBbbvElement: HTMLInputElement;
  private readonly wrBbbvLabel: HTMLElement;
  private readonly advancedCriteriaSection: HTMLElement;
  private readonly advancedCriteriaToggle: HTMLButtonElement;
  private readonly difficultyLevelsSummary: HTMLElement;
  private readonly difficultyLevelElements: HTMLSelectElement[];
  private readonly huntEstimateElement: HTMLElement;
  private readonly resetCriteriaElement: HTMLButtonElement;
  private readonly boardConfigMenu: Menu;
  private readonly practiceConfigMenu: Menu;
  private readonly practiceLevelButtons: HTMLButtonElement[];
  private readonly practiceToggleButton: HTMLButtonElement;
  private readonly practiceExitButton: HTMLButtonElement;
  private readonly boardPracticeExitButton: HTMLButtonElement;
  private readonly practiceBadgeLevel: HTMLElement;
  private readonly boardStatsElement: HTMLElement;
  private readonly huntThoughtBubbleElement: HTMLElement;
  private readonly huntBubbleMainElement: HTMLElement;
  private readonly huntBubbleBestElement: HTMLElement;
  private readonly stopHuntElement: HTMLButtonElement;
  private readonly tooltipElement: HTMLElement;
  private tooltipTimer?: ReturnType<typeof setTimeout>;
  private huntStartedAt = 0;
  private huntUiTimer?: ReturnType<typeof setTimeout>;
  private readonly usPerCell: number;
  private readonly expertPreset: HTMLButtonElement;
  private readonly intermediatePreset: HTMLButtonElement;
  private readonly beginnerPreset: HTMLButtonElement;
  private readonly systemColor: HTMLInputElement;
  private readonly lightColor: HTMLInputElement;
  private readonly darkColor: HTMLInputElement;
  private readonly heavenFate: HTMLInputElement;
  private readonly normalFate: HTMLInputElement;
  private readonly hellFate: HTMLInputElement;
  private readonly noMineElement: HTMLInputElement;
  private readonly openAreaElement: HTMLInputElement;
  private readonly minePossibleElement: HTMLInputElement;
  private readonly allowUndoElement: HTMLInputElement;
  private readonly singleClickChordElement: HTMLInputElement;
  private readonly allowFlagChordElement: HTMLInputElement;
  private readonly openOnPressElement: HTMLInputElement;
  private readonly overScrollElement: HTMLInputElement;
  private readonly mobileControlsElement: HTMLInputElement;
  private readonly mobileSideLeft: HTMLInputElement;
  private readonly mobileSideRight: HTMLInputElement;
  private readonly mobileLongPressMsElement: HTMLInputElement;
  private readonly mobileControlsBar: HTMLElement;
  private readonly mobileFlagModeButton: HTMLButtonElement;
  private readonly mobileHintToggleButton: HTMLButtonElement;
  private readonly mobileZoomOutButton: HTMLButtonElement;
  private readonly mobileZoomInButton: HTMLButtonElement;
  private readonly enableSingleHintElement: HTMLInputElement;
  private readonly enableInferencesElement: HTMLInputElement;
  private readonly enableProbabilitiesElement: HTMLInputElement;
  private readonly enableAutoFlagElement: HTMLInputElement;
  private readonly enableHintFaceElement: HTMLInputElement;
  private readonly enableEmojiAnimationsElement: HTMLInputElement;
  private readonly playStyleSection: HTMLElement;
  private readonly playStyleToggle: HTMLButtonElement;
  private readonly touchControlsSection: HTMLElement;
  private readonly touchControlsToggle: HTMLButtonElement;
  private readonly hintsSection: HTMLElement;
  private readonly hintsToggle: HTMLButtonElement;
  private readonly autoPlaySection: HTMLElement;
  private readonly autoPlayToggle: HTMLButtonElement;
  private readonly emojiSection: HTMLElement;
  private readonly emojiToggle: HTMLButtonElement;
  private readonly settingsMenu: Menu;
  private readonly enableAutoPlayElement: HTMLInputElement;
  private readonly autoPlayDelayMsElement: HTMLInputElement;
  private readonly autoPlayChordStrategySelect: HTMLSelectElement;
  private readonly autoPlayIncludeMinesElement: HTMLInputElement;
  private readonly autoPlayFlagLevelSelect: HTMLSelectElement;
  private readonly autoPlayNextButton: HTMLButtonElement;
  private readonly autoPlaySpeedGroup: HTMLElement;
  private readonly autoPlaySlowerButton: HTMLButtonElement;
  private readonly autoPlaySpeedResetButton: HTMLButtonElement;
  private readonly autoPlayFasterButton: HTMLButtonElement;
  private readonly autoPlayUntilButton: HTMLButtonElement;
  private readonly autoPlayLevelSelect: HTMLSelectElement;
  private readonly mineFieldBoard: HTMLElement;
  private readonly minefieldScrollElement: HTMLElement;
  private readonly minefieldBoardWrapper: HTMLElement;
  private readonly resetButton: HTMLElement;
  private readonly minesRemainingDisplay: DigitalDisplay;
  private readonly timerDisplay: DigitalDisplay;
  private readonly debugElement: HTMLElement;
  private readonly helpDialog: HTMLDialogElement;

  // handler state
  private cellMouseDownButtons = 0;
  private cellMouseReleasedButtons = 0;
  private cellTouchStart?: {
    identifier: number;
    screenX: number;
    screenY: number;
    clientX: number;
    clientY: number;
  };
  private longPressTimer?: ReturnType<typeof setTimeout>;
  private longPressTriggered = false;
  private touchPanning = false;
  private isScrolling = false;
  private scrollEndTimer?: ReturnType<typeof setTimeout>;
  private activeTouchIdentifiers = new Set<number>();
  private pinchStartDist?: number;
  private pinchStartZoom = 1;
  private spacePanKeyHeld = false;
  private suppressNextCellMouseUp = false;
  private mousePan?: {
    button: number;
    pos?: Position;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    active: boolean;
  };
  private mobileFlagMode = false;
  private mobileHintsActive = false;
  private boardZoom = 1;
  private autoPlayMode?: 'NEXT' | 'UNTIL';
  private autoPlayTimer?: ReturnType<typeof setTimeout>;
  private autoPlayScrollRaf?: number;
  private autoPlayHighlightElems: HTMLButtonElement[] = [];
  private autoPlayMoves = 0;
  private autoPlaySpeedIndex = NORMAL_AUTO_PLAY_SPEED_INDEX;
  private autoPlayPendingStep?: {
    pos: Position;
    mines: Position[];
    basicMines?: Position[];
    isChord: boolean;
    phase: 'MINES' | 'ACTION' | 'BASIC_MINES';
    targetLevel: number;
    startedAt: number;
  };
  private activeGameDefaultAutoPlayLevel = DEFAULT_AUTO_PLAY_LEVEL;
  private autoPlayLevelOverridden = false;
  private activePracticeLevel?: number;
  private lastPracticeLevel = 2;
  private startHintPos?: Position;
  private previousActiveCell?: HTMLButtonElement;
  private pausedByOverlay = false;
  private hasOpenOverlay: () => boolean;
  private fateMode: FateMode = 'NORMAL';
  private fateFailedTimer?: ReturnType<typeof setTimeout>;
  private resetLottie?: AnimationItem;
  private resetLottiePath?: string;
  private readonly lottieDataCache = new Map<string, unknown>();
  private readonly lottieDataPending = new Map<string, Promise<unknown>>();
  private readonly resourcesReady: Promise<void>;
  private staticLottieEnabled?: boolean;
  private staticLottieAnimations: Array<{
    anim: AnimationItem;
    el: Element;
  }> = [];

  constructor(
    private readonly win: Window,
    boardId?: string,
    viewState?: string,
    view?: string,
    timing?: string,
    startPos?: Position,
    initialPracticeLevel?: number,
  ) {
    this.startHintPos = startPos;
    // Initialize the game engine
    this.huntWorker = new HuntWorker();
    this.game = new WasmGameEngine(req =>
      this.huntWorker.hunt(req, progress => {
        const elapsedSec = Math.max(
          (Date.now() - this.huntStartedAt) / 1000,
          0.001,
        );
        const rate = Math.round(progress.attempts / elapsedSec);
        this.huntBubbleMainElement.textContent = `${progress.attempts} boards · ${elapsedSec.toFixed(1)}s (${rate}/s)`;
        if (progress.bestScore !== undefined) {
          this.huntBubbleBestElement.textContent = `Max difficulty: ${progress.bestScore.toFixed(2)}`;
          this.huntBubbleBestElement.hidden = false;
        } else {
          this.huntBubbleBestElement.hidden = true;
        }
        this.stopHuntElement.textContent = progress.hasBestBoard
          ? 'Stop & Play Best'
          : 'Cancel';
        if (this.bodyElement.classList.contains('hunting-ui')) {
          this.huntThoughtBubbleElement.hidden = false;
          this.stopHuntElement.hidden = false;
        }
      }),
    );
    this.usPerCell = calibrateHuntSpeed();
    this.game.addBoardListener(e => this.handleBoardEvent(e));
    this.game.addCellListener(e => this.handleCellEvent(e));

    // Initialize the boardIdWorker
    this.boardIdWorker = this.initBoardIdWorker();

    // initialize the UI elements
    const elements = getDocumentElements(win);
    this.bodyElement = elements.bodyElement;
    this.widthElement = elements.widthElement;
    this.heightElement = elements.heightElement;
    this.mineCountElement = elements.mineCountElement;
    this.noGuessElement = elements.noGuessElement;
    this.multiWorkerHuntElement = elements.multiWorkerHuntElement;
    this.difficultyMinElement = elements.difficultyMinElement;
    this.difficultyMaxElement = elements.difficultyMaxElement;
    this.difficultyScoreRange = elements.difficultyScoreRange;
    this.difficultyScoreValue = elements.difficultyScoreValue;
    this.bbbvMinElement = elements.bbbvMinElement;
    this.bbbvMaxElement = elements.bbbvMaxElement;
    this.bbbvRange = elements.bbbvRange;
    this.bbbvValue = elements.bbbvValue;
    this.wrBbbvElement = elements.wrBbbvElement;
    this.wrBbbvLabel = elements.wrBbbvLabel;
    this.advancedCriteriaSection = elements.advancedCriteriaSection;
    this.advancedCriteriaToggle = elements.advancedCriteriaToggle;
    this.playStyleSection = elements.playStyleSection;
    this.playStyleToggle = elements.playStyleToggle;
    this.touchControlsSection = elements.touchControlsSection;
    this.touchControlsToggle = elements.touchControlsToggle;
    this.hintsSection = elements.hintsSection;
    this.hintsToggle = elements.hintsToggle;
    this.autoPlaySection = elements.autoPlaySection;
    this.autoPlayToggle = elements.autoPlayToggle;
    this.emojiSection = elements.emojiSection;
    this.emojiToggle = elements.emojiToggle;
    this.settingsMenu = elements.settingsMenu;

    const bindFoldToggle = (
      toggle: HTMLButtonElement,
      section: HTMLElement,
    ) => {
      toggle.addEventListener('click', () => {
        const expanded = section.classList.toggle('expanded');
        toggle.setAttribute('aria-expanded', String(expanded));
        elements.boardConfigMenu.ensureState();
        elements.settingsMenu.ensureState();
      });
    };
    bindFoldToggle(this.advancedCriteriaToggle, this.advancedCriteriaSection);
    bindFoldToggle(this.playStyleToggle, this.playStyleSection);
    bindFoldToggle(this.touchControlsToggle, this.touchControlsSection);
    bindFoldToggle(this.hintsToggle, this.hintsSection);
    bindFoldToggle(this.autoPlayToggle, this.autoPlaySection);
    bindFoldToggle(this.emojiToggle, this.emojiSection);

    this.difficultyLevelsSummary = elements.difficultyLevelsSummary;
    this.difficultyLevelElements = elements.difficultyLevelElements;
    this.huntEstimateElement = elements.huntEstimateElement;
    this.resetCriteriaElement = elements.resetCriteriaElement;
    this.boardConfigMenu = elements.boardConfigMenu;
    this.practiceConfigMenu = elements.practiceConfigMenu;
    this.practiceLevelButtons = elements.practiceLevelButtons;
    this.practiceToggleButton = elements.practiceToggleButton;
    this.practiceExitButton = elements.practiceExitButton;
    this.boardPracticeExitButton = elements.boardPracticeExitButton;
    this.practiceBadgeLevel = elements.practiceBadgeLevel;
    for (const btn of this.practiceLevelButtons) {
      btn.addEventListener('click', () => {
        const targetLevel = Number(btn.dataset['practiceLevel']) || 2;
        this.practiceConfigMenu.close(false);
        elements.menuBackdrop.hidden = true;
        this.startPracticeGame(targetLevel);
      });
    }
    const handleExitPractice = () => {
      this.practiceConfigMenu.close(false);
      elements.boardConfigMenu.close(false);
      elements.menuBackdrop.hidden = true;
      this.rebuildMineField();
    };
    this.practiceToggleButton.addEventListener('click', () => {
      if (this.activePracticeLevel !== undefined) {
        handleExitPractice();
      } else {
        this.practiceConfigMenu.close(false);
        elements.boardConfigMenu.close(false);
        elements.settingsMenu.close(false);
        elements.menuBackdrop.hidden = true;
        this.startPracticeGame(this.lastPracticeLevel);
      }
    });
    this.practiceExitButton.addEventListener('click', handleExitPractice);
    this.boardPracticeExitButton.addEventListener('click', handleExitPractice);
    this.wrBbbvElement.addEventListener('change', () => {
      this.syncBbbvBounds();
      this.updateHuntEstimate();
      this.saveState();
      if (!this.game.isStarted()) {
        this.rebuildMineField();
      }
    });
    this.resetCriteriaElement.addEventListener('click', () => {
      this.noGuessElement.checked = true;
      this.wrBbbvElement.checked = true;
      this.difficultyMinElement.value = '0';
      this.difficultyMaxElement.value = String(MAX_DIFFICULTY_SCORE);
      this.updateDifficultyRange();
      const bbbvLimit = this.getBbbvLimit();
      this.bbbvMinElement.value = '0';
      this.bbbvMaxElement.value = String(bbbvLimit);
      this.syncBbbvBounds();
      for (const el of this.difficultyLevelElements) {
        el.value = 'ALLOWED';
      }
      this.updateDifficultyLevelsSummary();
      this.syncNoGuessForDifficultyCriteria();
      this.updateHuntEstimate();
      this.saveState();
      if (!this.game.isStarted()) {
        this.rebuildMineField();
      }
    });
    this.boardStatsElement = elements.boardStatsElement;
    this.huntThoughtBubbleElement = elements.huntThoughtBubbleElement;
    this.huntBubbleMainElement = elements.huntBubbleMainElement;
    this.huntBubbleBestElement = elements.huntBubbleBestElement;
    this.stopHuntElement = elements.stopHuntElement;
    this.stopHuntElement.addEventListener('click', () => {
      if (this.huntWorker.useBestSoFar()) {
        return;
      }
      this.huntWorker.cancelPending();
      this.clearHuntState();
      this.syncResetEmojiAnimation();
      this.updateBoardStats();
    });
    this.expertPreset = elements.expertPreset;
    this.intermediatePreset = elements.intermediatePreset;
    this.beginnerPreset = elements.beginnerPreset;
    this.systemColor = elements.systemColor;
    this.lightColor = elements.lightColor;
    this.darkColor = elements.darkColor;
    this.heavenFate = elements.heavenFate;
    this.normalFate = elements.normalFate;
    this.hellFate = elements.hellFate;
    this.noMineElement = elements.noMineElement;
    this.openAreaElement = elements.openAreaElement;
    this.minePossibleElement = elements.minePossibleElement;
    this.allowUndoElement = elements.allowUndoElement;
    this.singleClickChordElement = elements.singleClickChordElement;
    this.allowFlagChordElement = elements.allowFlagChordElement;
    this.openOnPressElement = elements.openOnPressElement;
    this.overScrollElement = elements.overScrollElement;
    this.enableSingleHintElement = elements.enableSingleHintElement;
    this.enableInferencesElement = elements.enableInferencesElement;
    this.enableProbabilitiesElement = elements.enableProbabilitiesElement;
    this.enableAutoFlagElement = elements.enableAutoFlagElement;
    this.enableHintFaceElement = elements.enableHintFaceElement;
    this.enableEmojiAnimationsElement = elements.enableEmojiAnimationsElement;
    this.enableAutoPlayElement = elements.enableAutoPlayElement;
    this.autoPlayDelayMsElement = elements.autoPlayDelayMsElement;
    this.autoPlayChordStrategySelect = elements.autoPlayChordStrategySelect;
    this.autoPlayIncludeMinesElement = elements.autoPlayIncludeMinesElement;
    this.autoPlayFlagLevelSelect = elements.autoPlayFlagLevelSelect;
    this.autoPlayNextButton = elements.autoPlayNextButton;
    this.autoPlaySpeedGroup = elements.autoPlaySpeedGroup;
    this.autoPlaySlowerButton = elements.autoPlaySlowerButton;
    this.autoPlaySpeedResetButton = elements.autoPlaySpeedResetButton;
    this.autoPlayFasterButton = elements.autoPlayFasterButton;
    this.autoPlayUntilButton = elements.autoPlayUntilButton;
    this.autoPlayLevelSelect = elements.autoPlayLevelSelect;
    this.mobileControlsElement = elements.mobileControlsElement;
    this.mobileSideLeft = elements.mobileSideLeft;
    this.mobileSideRight = elements.mobileSideRight;
    this.mobileLongPressMsElement = elements.mobileLongPressMsElement;
    this.mobileControlsBar = elements.mobileControlsBar;
    this.mobileFlagModeButton = elements.mobileFlagModeButton;
    this.mobileHintToggleButton = elements.mobileHintToggleButton;
    this.mobileZoomOutButton = elements.mobileZoomOutButton;
    this.mobileZoomInButton = elements.mobileZoomInButton;
    this.mineFieldBoard = elements.mineFieldBoard;
    this.minefieldScrollElement = elements.minefieldScrollElement;
    this.minefieldBoardWrapper = elements.minefieldBoardWrapper;
    this.resetButton = elements.resetButton;
    this.minesRemainingDisplay = new DigitalDisplay(
      elements.minesRemainingElements,
    );
    this.timerDisplay = new DigitalDisplay(elements.timerElements);
    this.debugElement = elements.debugElement;

    // set up the UI listeners

    // Menu related listeners
    const configChangeHandler = (e: Event) => this.handleConfigChangeEvent(e);
    for (const el of [
      this.widthElement,
      this.heightElement,
      this.mineCountElement,
      this.noMineElement,
      this.openAreaElement,
      this.minePossibleElement,
    ]) {
      el.addEventListener('change', configChangeHandler);
    }
    this.noGuessElement.addEventListener('change', () => {
      this.syncOpeningStyleForNoGuess();
      this.updateHuntEstimate();
      this.saveState();
      if (!this.game.isStarted()) {
        this.rebuildMineField();
      }
    });
    this.multiWorkerHuntElement.addEventListener('change', () => {
      this.huntWorker.setWorkerCount(
        this.multiWorkerHuntElement.checked ? undefined : 1,
      );
      this.updateHuntEstimate();
      this.saveState();
    });
    this.bindDualRange(
      this.difficultyMinElement,
      this.difficultyMaxElement,
      this.difficultyScoreRange,
      () => MAX_DIFFICULTY_SCORE,
      0.5,
      changed => this.updateDifficultyRange(changed),
    );
    this.bindDualRange(
      this.bbbvMinElement,
      this.bbbvMaxElement,
      this.bbbvRange,
      () => this.getBbbvLimit(),
      1,
      changed => this.updateBbbvRange(changed),
    );
    for (const el of this.difficultyLevelElements) {
      el.addEventListener('change', () => {
        this.updateDifficultyLevelsSummary();
        this.syncNoGuessForDifficultyCriteria();
        this.updateHuntEstimate();
        this.saveState();
        if (!this.game.isStarted()) {
          this.rebuildMineField();
        }
      });
    }
    const presetClickHandler = (e: Event) => this.handlePresetClickEvent(e);
    this.expertPreset.addEventListener('click', presetClickHandler);
    this.intermediatePreset.addEventListener('click', presetClickHandler);
    this.beginnerPreset.addEventListener('click', presetClickHandler);
    const colorPaletteChangeHandler = (e: Event) =>
      this.handleColorPaletteEvent(e);
    this.systemColor.addEventListener('change', colorPaletteChangeHandler);
    this.lightColor.addEventListener('change', colorPaletteChangeHandler);
    this.darkColor.addEventListener('change', colorPaletteChangeHandler);
    const fateChangeHandler = (e: Event) => this.handleFateEvent(e);
    this.heavenFate.addEventListener('change', fateChangeHandler);
    this.normalFate.addEventListener('change', fateChangeHandler);
    this.hellFate.addEventListener('change', fateChangeHandler);
    const playStyleChangeHandler = (e: Event) => this.handlePlayStyleChange(e);
    this.allowUndoElement.addEventListener('change', playStyleChangeHandler);
    this.singleClickChordElement.addEventListener(
      'change',
      playStyleChangeHandler,
    );
    this.allowFlagChordElement.addEventListener(
      'change',
      playStyleChangeHandler,
    );
    this.openOnPressElement.addEventListener('change', playStyleChangeHandler);
    this.overScrollElement.addEventListener('change', () => {
      this.setOverScroll(this.overScrollElement.checked);
      this.saveState();
    });
    this.win.addEventListener('resize', () => this.syncOverScroll());
    this.mobileControlsElement.addEventListener('change', () => {
      this.setMobileControls(this.mobileControlsElement.checked);
      this.saveState();
    });
    const mobileSideHandler = () => {
      this.setMobileSide(this.mobileSideLeft.checked ? 'LEFT' : 'RIGHT');
      this.saveState();
    };
    this.mobileSideLeft.addEventListener('change', mobileSideHandler);
    this.mobileSideRight.addEventListener('change', mobileSideHandler);
    this.mobileLongPressMsElement.addEventListener('change', () => {
      this.setLongPressDelayMs(this.mobileLongPressMsElement.valueAsNumber);
      this.saveState();
    });
    this.mobileFlagModeButton.addEventListener('click', () => {
      this.setMobileFlagMode(!this.mobileFlagMode);
    });
    this.mobileHintToggleButton.addEventListener('click', () => {
      if (!this.hasEnabledHintTypes()) {
        this.mobileHintsActive = false;
        this.syncMobileHintOverlays();
        return;
      }
      this.mobileHintsActive = !this.mobileHintsActive;
      this.syncMobileHintOverlays();
    });
    this.mobileZoomOutButton.addEventListener('click', () => {
      this.setBoardZoom(this.boardZoom - 0.2);
      this.saveState();
    });
    this.mobileZoomInButton.addEventListener('click', () => {
      this.setBoardZoom(this.boardZoom + 0.2);
      this.saveState();
    });
    this.initBoardPinchZoom();
    for (const el of [
      this.enableSingleHintElement,
      this.enableInferencesElement,
      this.enableProbabilitiesElement,
      this.enableAutoFlagElement,
      this.enableHintFaceElement,
      this.enableEmojiAnimationsElement,
    ]) {
      el.addEventListener('change', () => {
        this.updateResetFace();
        this.syncStaticEmojiAnimations();
        this.syncMobileHintOverlays();
        this.saveState();
      });
    }
    this.enableAutoPlayElement.addEventListener('change', () => {
      this.setAutoPlayEnabled(this.enableAutoPlayElement.checked);
      this.saveState();
    });
    this.autoPlayDelayMsElement.addEventListener('change', () => {
      this.setAutoPlayDelayMs(this.autoPlayDelayMsElement.valueAsNumber);
      this.saveState();
    });
    this.autoPlayChordStrategySelect.addEventListener('change', () => {
      this.syncAutoPlaySettingsUI();
      this.saveState();
    });
    this.autoPlayIncludeMinesElement.addEventListener('change', () => {
      this.saveState();
    });
    this.autoPlayFlagLevelSelect.addEventListener('change', () => {
      this.syncAutoPlaySettingsUI();
      this.saveState();
    });
    this.autoPlayNextButton.addEventListener('click', () =>
      this.playNextAutoStep(),
    );
    this.autoPlaySlowerButton.addEventListener('click', () =>
      this.setAutoPlaySpeedIndex(this.autoPlaySpeedIndex - 1),
    );
    this.autoPlaySpeedResetButton.addEventListener('click', () =>
      this.setAutoPlaySpeedIndex(NORMAL_AUTO_PLAY_SPEED_INDEX),
    );
    this.autoPlayFasterButton.addEventListener('click', () =>
      this.setAutoPlaySpeedIndex(this.autoPlaySpeedIndex + 1),
    );
    this.autoPlayUntilButton.addEventListener('click', () =>
      this.toggleAutoPlayUntil(),
    );
    this.autoPlayLevelSelect.addEventListener('change', () => {
      this.autoPlayLevelOverridden =
        Number(this.autoPlayLevelSelect.value) !==
        this.activeGameDefaultAutoPlayLevel;
    });

    this.win.addEventListener('keydown', e => this.handleHintKeyEvent(e, true));
    this.win.addEventListener('keyup', e => this.handleHintKeyEvent(e, false));
    this.win.addEventListener('mouseup', () => {
      this.cellMouseDownButtons = 0;
    });
    this.win.document.addEventListener('visibilitychange', () => {
      if (!this.resetLottie) return;
      if (this.win.document.hidden) {
        this.resetLottie.pause();
      } else {
        this.resetLottie.play();
      }
      this.syncStaticEmojiVisibility();
    });
    this.win.addEventListener('blur', () => {
      this.cellMouseDownButtons = 0;
      this.clearLongPressTimer();
      this.clearHintOverlays();
      this.touchPanning = false;
      this.isScrolling = false;
      this.cellTouchStart = undefined;
      this.activeTouchIdentifiers.clear();
    });

    this.helpDialog = elements.helpDialog;
    const hasOpenDropdown = () =>
      isVisible(elements.shareMenu) ||
      elements.boardConfigMenu.isOpen() ||
      elements.practiceConfigMenu.isOpen() ||
      elements.settingsMenu.isOpen();
    const hasOpenOverlay = () => this.helpDialog.open || hasOpenDropdown();
    this.hasOpenOverlay = hasOpenOverlay;
    const syncOverlayPause = () => {
      elements.menuBackdrop.hidden = !hasOpenDropdown();
      this.syncStaticEmojiVisibility();
      if (hasOpenOverlay()) {
        if (!this.isPaused()) {
          this.pauseGame();
          if (this.isPaused()) {
            this.pausedByOverlay = true;
          }
        }
      } else if (this.pausedByOverlay) {
        this.resumeGame();
      }
    };
    const closeDropdownOverlays = (except?: HTMLElement) => {
      if (except !== elements.boardMenu) {
        elements.boardConfigMenu.close(false);
      }
      if (except !== elements.practiceMenu) {
        elements.practiceConfigMenu.close(false);
      }
      if (except !== elements.settingsMenuElement) {
        elements.settingsMenu.close(false);
      }
      if (except !== elements.shareMenu && isVisible(elements.shareMenu)) {
        hideShareMenu();
      }
    };
    const closeAllOverlays = () => {
      closeDropdownOverlays();
      if (this.helpDialog.open) {
        this.helpDialog.close();
      }
      syncOverlayPause();
    };
    const toggleMenu = (menu: Menu, menuEl: HTMLElement, keyboard: boolean) => {
      if (menu.isOpen()) {
        menu.close(false);
      } else {
        this.clearHintOverlays();
        closeDropdownOverlays(menuEl);
        if (this.helpDialog.open) {
          this.helpDialog.close();
        }
        menu.open(keyboard);
      }
      syncOverlayPause();
    };
    elements.boardConfigMenu.setOnToggle(keyboard =>
      toggleMenu(elements.boardConfigMenu, elements.boardMenu, keyboard),
    );
    elements.boardConfigMenu.setOnClose(syncOverlayPause);
    elements.practiceConfigMenu.setOnToggle(keyboard =>
      toggleMenu(elements.practiceConfigMenu, elements.practiceMenu, keyboard),
    );
    elements.practiceConfigMenu.setOnClose(syncOverlayPause);
    elements.settingsMenu.setOnToggle(keyboard =>
      toggleMenu(elements.settingsMenu, elements.settingsMenuElement, keyboard),
    );
    elements.settingsMenu.setOnClose(syncOverlayPause);
    const openHelp = () => {
      this.clearHintOverlays();
      closeDropdownOverlays();
      if (!this.helpDialog.open) {
        this.helpDialog.showModal();
      }
      syncOverlayPause();
    };
    const showShareMenu = () => {
      show(elements.shareMenu);
      elements.shareBoardCopy.tabIndex = 0;
      elements.shareStateCopy.tabIndex = 0;
      elements.shareViewCopy.tabIndex = 0;
      elements.shareBoardCopy.focus();
    };
    const hideShareMenu = () => {
      hide(elements.shareMenu);
      elements.shareBoardCopy.tabIndex = -1;
      elements.shareStateCopy.tabIndex = -1;
      elements.shareViewCopy.tabIndex = -1;
    };
    elements.shareMenu.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        hideShareMenu();
        elements.shareButton.focus();
        syncOverlayPause();
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Tab') {
        if (e.shiftKey && e.target === elements.shareBoardCopy) {
          hideShareMenu();
          elements.shareButton.focus();
          syncOverlayPause();
          e.preventDefault();
        } else if (!e.shiftKey && e.target === elements.shareViewCopy) {
          hideShareMenu();
          syncOverlayPause();
        }
      }
    });
    const toggleShare = () => {
      if (isVisible(elements.shareMenu)) {
        hideShareMenu();
      } else {
        this.clearHintOverlays();
        closeDropdownOverlays(elements.shareMenu);
        if (this.helpDialog.open) {
          this.helpDialog.close();
        }
        showShareMenu();
      }
      syncOverlayPause();
    };
    elements.shareButton.addEventListener('click', toggleShare);
    const wireCopyButton = (
      button: HTMLButtonElement,
      mode: 'board' | 'state' | 'view',
    ) => {
      const defaultLabel = button.textContent ?? '';
      let resetTimer: ReturnType<typeof setTimeout> | undefined;
      button.addEventListener('click', () => {
        const url = new URL(this.win.location.href);
        if (mode === 'board') {
          url.searchParams.delete('view_state');
          url.searchParams.delete('timing');
          const startPos = this.game.getFirstClick() ?? this.startHintPos;
          if (startPos) {
            url.searchParams.set('start', `${startPos.x},${startPos.y}`);
          } else {
            url.searchParams.delete('start');
          }
        } else if (mode === 'state') {
          url.searchParams.delete('start');
          if (!this.game.isComplete() && !this.game.isExploded()) {
            url.searchParams.delete('timing');
          }
        } else {
          url.searchParams.delete('board_id');
          url.searchParams.delete('view_state');
          url.searchParams.delete('timing');
          url.searchParams.delete('start');
          const boardState = this.game.getBoardState();
          const mineCount = boardState.cellData.filter(c => c.isMine).length;
          const cells: ViewCell[] = [];
          for (let y = 0; y < boardState.height; y++) {
            for (let x = 0; x < boardState.width; x++) {
              const cell = this.game.getCellState({x, y});
              if (cell.isOpened && cell.value >= 0) {
                cells.push({kind: 'opened', adjacentMines: cell.value});
              } else if (cell.isFlagged) {
                cells.push({kind: 'flag'});
              } else {
                cells.push({kind: 'unknown'});
              }
            }
          }
          url.searchParams.set(
            'view',
            encodeView({
              width: boardState.width,
              height: boardState.height,
              mineCount,
              cells,
            }),
          );
        }
        if (this.activePracticeLevel !== undefined) {
          url.searchParams.set(
            'practice',
            formatPracticeParam(this.activePracticeLevel),
          );
        } else {
          url.searchParams.delete('practice');
        }
        void this.win.navigator.clipboard?.writeText(url.href);
        button.textContent = 'Copied!';
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          button.textContent = defaultLabel;
        }, 1500);
      });
    };
    wireCopyButton(elements.shareBoardCopy, 'board');
    wireCopyButton(elements.shareStateCopy, 'state');
    wireCopyButton(elements.shareViewCopy, 'view');
    elements.pauseButton.addEventListener('click', () => this.togglePause());
    elements.menuBackdrop.addEventListener('click', e => {
      e.stopPropagation();
      closeDropdownOverlays();
      syncOverlayPause();
      if (this.win.document.activeElement !== this.bodyElement) {
        (this.win.document.activeElement as HTMLElement | null)?.blur?.();
      }
    });
    let pausedPointerOrigin: {x: number; y: number} | undefined;
    this.minefieldBoardWrapper.parentElement?.addEventListener(
      'scroll',
      () => {
        pausedPointerOrigin = undefined;
      },
      {passive: true},
    );
    this.win.document.addEventListener('pointerdown', e => {
      if (!this.isPaused() || hasOpenOverlay()) {
        pausedPointerOrigin = undefined;
        return;
      }
      pausedPointerOrigin = {x: e.screenX, y: e.screenY};
    });
    this.win.document.addEventListener('click', e => {
      if (!this.isPaused() || hasOpenOverlay()) return;
      const origin = pausedPointerOrigin;
      pausedPointerOrigin = undefined;
      const target = e.target as Node | null;
      if (!target) return;
      if (
        elements.boardMenu.contains(target) ||
        elements.settingsMenuElement.contains(target) ||
        elements.shareMenu.contains(target) ||
        this.helpDialog.contains(target) ||
        elements.helpButton.contains(target) ||
        elements.shareButton.contains(target) ||
        elements.pauseButton.contains(target) ||
        elements.mobileControlsBar.contains(target) ||
        elements.autoPlayBar.contains(target)
      ) {
        return;
      }
      if (
        origin &&
        (Math.abs(e.screenX - origin.x) > 10 ||
          Math.abs(e.screenY - origin.y) > 10)
      ) {
        return;
      }
      this.resumeGame();
    });
    this.helpDialog.addEventListener('close', syncOverlayPause);
    const toggleHelp = () => {
      if (this.helpDialog.open) {
        this.helpDialog.close();
      } else {
        openHelp();
      }
    };
    elements.helpButton.addEventListener('click', toggleHelp);
    elements.menuHelpButton.addEventListener('click', openHelp);
    elements.helpCloseButton.addEventListener('click', () =>
      this.helpDialog.close(),
    );
    this.helpDialog.addEventListener('click', e => {
      if (e.target === this.helpDialog) {
        this.helpDialog.close();
      }
    });
    this.win.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      const inTextInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement;
      if (e.key === 'F1' || (e.key === '?' && !inTextInput)) {
        e.preventDefault();
        toggleHelp();
        return;
      }
      if (e.key === 'Escape') {
        if (hasOpenOverlay()) {
          e.preventDefault();
          closeAllOverlays();
          return;
        }
        if (this.isPaused()) {
          e.preventDefault();
          this.resumeGame();
          return;
        }
      }
      if (
        (e.key === 'p' || e.key === 'P') &&
        !inTextInput &&
        !hasOpenOverlay()
      ) {
        e.preventDefault();
        this.togglePause();
        return;
      }
      if (
        (e.key === 'g' || e.key === 'G') &&
        !inTextInput &&
        !hasOpenOverlay()
      ) {
        if (this.enableAutoFlagElement.checked) {
          e.preventDefault();
          this.autoFlagDirectBasicMines();
          return;
        }
      }
      if (
        e.code === 'Space' &&
        !inTextInput &&
        !hasOpenOverlay() &&
        this.hasMinefieldOverflow()
      ) {
        this.spacePanKeyHeld = true;
        this.bodyElement.classList.add('space_pan');
        e.preventDefault();
        return;
      }
      if (
        !hasOpenOverlay() &&
        this.win.document.activeElement === this.win.document.body &&
        this.previousActiveCell
      ) {
        this.handleCellKeyEvent(e, this.previousActiveCell);
      }
    });
    this.win.addEventListener('keyup', e => {
      if (e.code === 'Space') {
        this.spacePanKeyHeld = false;
        this.bodyElement.classList.remove('space_pan');
      }
    });
    this.win.addEventListener('blur', () => {
      this.spacePanKeyHeld = false;
      this.bodyElement.classList.remove('space_pan');
      this.clearMousePan();
    });
    this.setupDesktopPan();
    this.setupTouchPan();

    this.tooltipElement = win.document.createElement('div');
    this.tooltipElement.className = 'tooltip';
    this.tooltipElement.hidden = true;
    this.bodyElement.appendChild(this.tooltipElement);
    this.initTooltips();

    // reset related listeners
    this.resetButton.addEventListener('click', () => {
      if (this.activePracticeLevel !== undefined) {
        this.startPracticeGame(this.activePracticeLevel);
      } else {
        this.rebuildMineField();
      }
    });

    // read in the current settings, if available
    const settings = JSON.parse(
      win.localStorage?.getItem('settings') ?? 'null',
    ) as ConfigState | null;
    this.setSettings(settings);

    // initialize the tabIndex for the menus
    elements.boardConfigMenu.ensureState();
    elements.practiceConfigMenu.ensureState();
    elements.settingsMenu.ensureState();

    // preload fonts, SVGs, and emoji animations before revealing the board
    this.resourcesReady = this.preloadResources();

    // perform the initial game build
    if (boardId) {
      this.setPracticeMode(initialPracticeLevel);
      this.rebuildMineField(
        boardId,
        viewState,
        undefined,
        initialPracticeLevel,
      );
    } else if (view) {
      this.setPracticeMode(initialPracticeLevel);
      try {
        this.game.applyViewBoardState(decodeView(view));
        this.requestBoardEncode();
      } catch (e) {
        console.error('Failed to load view from URL:', e);
        this.rebuildMineField();
      }
    } else if (initialPracticeLevel !== undefined) {
      this.startPracticeGame(initialPracticeLevel);
    } else {
      this.rebuildMineField();
    }
    if (timing) {
      try {
        const decodedTiming = decodeTiming(timing);
        if (decodedTiming) {
          this.game.setTiming(
            decodedTiming.accumulatedElapsedTime,
            decodedTiming.startTime,
          );
          if (
            decodedTiming.startTime === undefined &&
            this.game.isStarted() &&
            !this.game.isComplete() &&
            !this.game.isExploded()
          ) {
            this.bodyElement.classList.add('paused');
          }
        }
      } catch (e) {
        console.error('Failed to load timing from URL:', e);
      }
    }
  }

  private handleBoardEvent(e: BoardEvent) {
    switch (e.type) {
      case BoardEventType.MINE_COUNT_CHANGED:
        this.updateMinesRemaining();
        this.syncMobileHintOverlays();
        this.requestBoardEncode(e.attributes);
        break;
      case BoardEventType.COMPLETE:
        this.stopAutoPlay();
        this.updateResetFace();
        // use settimeout to allow the event queu to flush before rendering
        // the "complete" state. This allows the board_id to be properly set
        // *without* all the exposed flags.
        setTimeout(() => {
          if (
            !this.enableAutoPlayElement.checked ||
            this.getAutoPlayConfig().flagLevel === 'FULL_FLAGS'
          ) {
            this.game.exposeCompletedBoard();
          }
          this.bodyElement.classList.add('complete');
        }, 0);
        break;
      case BoardEventType.UNCOMPLETE:
        this.bodyElement.classList.remove('complete');
        break;
      case BoardEventType.EXPLODE:
        this.stopAutoPlay();
        this.updateResetFace();
        // use settimeout to allow the event queu to flush before rendering
        // the "explode" state. This allows the board_id to be properly set
        // *without* all the exposed mines.
        setTimeout(() => {
          this.game.exposeExplodedBoard();
          this.bodyElement.classList.add('explode');
        }, 0);
        break;
      case BoardEventType.UNEXPLODE:
        this.bodyElement.classList.remove('explode');
        this.game.clearWrongStates();
        this.syncMobileHintOverlays();
        break;
      case BoardEventType.TIME_ELAPSED:
        this.updateTimer();
        break;
      case BoardEventType.RESET:
        this.updateMinesRemaining();
        this.updateTimer();
        this.updateBoardStats();
        this.updateResetFace();
        this.resetBoard();
        this.syncMobileHintOverlays();
        this.syncOverScroll(true);
        if (this.activePracticeLevel === undefined) {
          this.widthElement.value = String(this.game.getWidth());
          this.heightElement.value = String(this.game.getHeight());
          this.mineCountElement.value = String(this.game.getMineCount());
        }
        if (!e.attributes?.['DECODING']) {
          this.bodyElement.classList.remove('in_progress');
          this.bodyElement.classList.remove('explode');
          this.bodyElement.classList.remove('complete');
          this.bodyElement.classList.remove('fate-failed');
          clearTimeout(this.fateFailedTimer);
          this.startHintPos = undefined;
          this.updateBoardId();
        } else {
          this.applyStartHint();
        }
        this.updateMobileFlagModeButton();
        void this.resourcesReady.then(() => {
          this.minefieldBoardWrapper.classList.remove('blank');
        });
        break;
      case BoardEventType.FIRST_MOVE:
        this.clearStartHint();
        this.bodyElement.classList.add('in_progress');
        this.updateBoardStats();
        this.syncOverScroll();
        this.updateMobileFlagModeButton();
        break;
      case BoardEventType.CELLS_OPENED:
        this.requestBoardEncode(e.attributes);
        if (this.autoPlayMode !== 'UNTIL') {
          this.updateResetFace();
        }
        this.syncMobileHintOverlays();
        break;
      case BoardEventType.FATE_FAILED:
        clearTimeout(this.fateFailedTimer);
        this.bodyElement.classList.add('fate-failed');
        this.syncResetEmojiAnimation();
        this.fateFailedTimer = setTimeout(() => {
          this.bodyElement.classList.remove('fate-failed');
          this.syncResetEmojiAnimation();
        }, 1000);
        break;
    }
  }

  private handleCellEvent(event: GameCellEvent) {
    const {cell} = event;
    const elem = this.getCellElement(cell.position);
    if (!elem) {
      return;
    }
    switch (event.type) {
      case CellEventType.OPEN:
        elem.classList.remove('closed');
        elem.classList.add('open');
        elem.classList.remove('pressed');
        if (cell.value < 0) {
          elem.classList.add('mine');
        } else {
          if (!this.game.isExploded()) {
            elem.textContent = cell.value.toString();
            elem.classList.add('n' + cell.value);
          }
        }
        break;
      case CellEventType.CLOSE:
        elem.classList.remove('open');
        elem.classList.add('closed');
        elem.classList.remove('pressed');
        elem.classList.remove('mine');
        elem.classList.remove('wrong');
        elem.classList.remove('n1');
        elem.classList.remove('n2');
        elem.classList.remove('n3');
        elem.classList.remove('n4');
        elem.classList.remove('n5');
        elem.classList.remove('n6');
        elem.classList.remove('n7');
        elem.classList.remove('n8');
        elem.textContent = '';
        break;
      case CellEventType.RESET:
        for (const clz of Array.from(elem.classList)) {
          if (clz !== 'cell') {
            elem.classList.remove(clz);
          }
          elem.classList.add('closed');
        }
        break;
      case CellEventType.FLAG:
        if (cell.isFlagged) {
          elem.classList.add('flagged');
        } else {
          elem.classList.remove('flagged');
        }
        break;
      case CellEventType.WRONG:
        if (cell.isWrong) {
          elem.classList.add('wrong');
        } else {
          elem.classList.remove('wrong');
        }
        break;
      case CellEventType.PRESS:
        if (cell.isPressed) {
          elem.classList.add('pressed');
        } else {
          // remove the "pressed" class from this and adjacent cells
          elem.classList.remove('pressed');
        }
    }
  }

  private hasMinefieldOverflow(): boolean {
    const el = this.minefieldScrollElement;
    return (
      el.scrollWidth > el.clientWidth + 1 ||
      el.scrollHeight > el.clientHeight + 1
    );
  }

  private clearMousePan() {
    this.mousePan = undefined;
    this.bodyElement.classList.remove('panning');
  }

  private setupDesktopPan() {
    this.minefieldScrollElement.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        if (!this.hasMinefieldOverflow()) return;
        const canPan =
          e.button === 1 ||
          (e.button === 0 &&
            (this.spacePanKeyHeld || !this.openOnPressElement.checked));
        if (!canPan) return;
        if (e.button === 1 || this.spacePanKeyHeld) {
          e.preventDefault();
        }
        const pos = this.getCellForUiEvent(e);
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
        this.cellMouseDownButtons = 0;
        this.cellMouseReleasedButtons = 0;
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
        this.suppressNextCellMouseUp = true;
        this.cellMouseDownButtons = 0;
        this.cellMouseReleasedButtons = 0;
      } else if (
        pan.button === 1 &&
        pan.pos &&
        this.openOnPressElement.checked
      ) {
        this.processClick(pan.pos, true, false);
      }
      this.clearMousePan();
    });
  }

  private handleCellMouseEvent(event: MouseEvent) {
    const pos = this.getCellForUiEvent(event);
    if (!pos) {
      return;
    }
    switch (event.type) {
      case 'mousedown':
        if (
          this.hasMinefieldOverflow() &&
          (event.button === 1 || (event.button === 0 && this.spacePanKeyHeld))
        ) {
          event.preventDefault();
          return;
        }
        this.suppressNextCellMouseUp = false;
        this.cellMouseDownButtons |= event.buttons;
        this.cellMouseReleasedButtons = 0;
        if (event.buttons & 1 || event.buttons & 4) {
          if (this.openOnPressElement.checked) {
            if (event.buttons & 1) {
              this.processClick(
                pos,
                this.singleClickChordElement.checked || !!(event.buttons & 6),
              );
            } else {
              this.processClick(pos, true, false);
            }
          } else {
            // left/middle-click - show cells as 'pressed'
            this.game.pressCellOrChord(
              pos,
              true,
              this.singleClickChordElement.checked || !!(event.buttons & 6),
              !!(event.buttons & 1),
            );
          }
        } else if (event.buttons & 2) {
          // right-click - Either flag if unopened, or chord
          this.processFlag(pos);
        }
        // don't prevent default on mouse-down. This allows the 'click' event
        // to fire, which handles focus properly
        return;
      case 'mouseup':
        if (this.suppressNextCellMouseUp || this.mousePan?.active) {
          this.suppressNextCellMouseUp = false;
          this.cellMouseDownButtons = 0;
          this.cellMouseReleasedButtons = 0;
          this.game.pressCellOrChord(pos, false);
          this.getCellElement(pos)?.blur();
          return;
        }
        const releasedButtons = this.cellMouseDownButtons & ~event.buttons;
        this.cellMouseDownButtons &= event.buttons;
        this.cellMouseReleasedButtons |= releasedButtons;
        this.game.pressCellOrChord(pos, false);
        if (!this.openOnPressElement.checked) {
          if (this.cellMouseReleasedButtons & 1) {
            this.processClick(
              pos,
              this.singleClickChordElement.checked ||
                !!(this.cellMouseReleasedButtons & 6),
            );
          } else if (this.cellMouseReleasedButtons & 4) {
            // middle click. Chord-only
            this.processClick(pos, true, false);
          }
        }
        this.getCellElement(pos)?.blur();
        break;
      case 'mouseenter':
        if (this.mousePan?.active) return;
        this.cellMouseDownButtons &= event.buttons;
        this.cellMouseReleasedButtons = 0;
        // use `buttons` (plural) which has info for enter events
        if (this.cellMouseDownButtons & 1) {
          // If the user clicks the left button and drags it around the board,
          // this keeps the cells under the cursor visually 'pressed'
          this.game.pressCellOrChord(pos);
        }
        break;
      case 'mouseleave':
        this.cellMouseReleasedButtons = 0;
        this.game.pressCellOrChord(pos, false);
        break;
    }
    event.preventDefault();
  }

  private startTouchPan() {
    this.touchPanning = true;
    this.clearLongPressTimer();
    this.cellTouchStart = undefined;
    this.longPressTriggered = false;
  }

  private handleMinefieldScroll() {
    this.isScrolling = true;
    if (this.cellTouchStart || this.activeTouchIdentifiers.size > 0) {
      this.startTouchPan();
    }
    clearTimeout(this.scrollEndTimer);
    this.scrollEndTimer = setTimeout(() => {
      this.handleMinefieldScrollEnd();
    }, 120);
  }

  private handleMinefieldScrollEnd() {
    clearTimeout(this.scrollEndTimer);
    this.isScrolling = false;
    if (this.activeTouchIdentifiers.size === 0) {
      this.touchPanning = false;
    }
  }

  private setupTouchPan() {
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

  private clearLongPressTimer() {
    if (this.longPressTimer !== undefined) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = undefined;
    }
  }

  private handleCellTouchEvent(event: TouchEvent) {
    const pos = this.getCellForUiEvent(event);
    if (!pos) {
      this.clearLongPressTimer();
      return;
    }
    const touches = event.touches.length ? event.touches : event.changedTouches;
    if (touches.length !== 1) {
      // only handle single press
      this.startTouchPan();
      return;
    }
    const touch = touches[0];
    if (
      this.cellTouchStart &&
      touch.identifier !== this.cellTouchStart.identifier
    ) {
      // different touch action - clear the start state
      this.startTouchPan();
    }

    switch (event.type) {
      case 'touchstart': {
        this.activeTouchIdentifiers.add(touch.identifier);
        this.clearLongPressTimer();
        this.longPressTriggered = false;

        if (this.touchPanning || this.isScrolling) {
          this.startTouchPan();
          return;
        }

        const {identifier, screenX, screenY, clientX, clientY} = touch;
        this.cellTouchStart = {
          identifier,
          screenX,
          screenY,
          clientX,
          clientY,
        };
        if (
          this.mobileControlsElement.checked &&
          !this.bodyElement.classList.contains('paused')
        ) {
          this.longPressTimer = setTimeout(() => {
            this.longPressTimer = undefined;
            if (
              !this.cellTouchStart ||
              this.touchPanning ||
              this.isScrolling ||
              this.bodyElement.classList.contains('paused')
            ) {
              return;
            }
            this.longPressTriggered = true;
            const cell = this.game.getCellState(pos);
            if (cell.isOpened) {
              this.processClick(pos, true, false);
            } else if (this.mobileFlagMode) {
              this.processClick(pos, false, true);
            } else if (!this.game.isStarted()) {
              this.processClick(pos, false, true);
            } else {
              this.processFlag(pos);
            }
            this.win.navigator.vibrate?.(15);
          }, this.getLongPressDelayMs());
        }
        return;
      }
      case 'touchmove': {
        if (!this.cellTouchStart) return;
        const dx = touch.clientX - this.cellTouchStart.clientX;
        const dy = touch.clientY - this.cellTouchStart.clientY;
        const sDx = touch.screenX - this.cellTouchStart.screenX;
        const sDy = touch.screenY - this.cellTouchStart.screenY;
        const dist = Math.max(Math.hypot(dx, dy), Math.hypot(sDx, sDy));
        if (dist >= 6) {
          this.startTouchPan();
        }
        return;
      }
      case 'touchcancel': {
        this.activeTouchIdentifiers.delete(touch.identifier);
        this.clearLongPressTimer();
        this.cellTouchStart = undefined;
        this.longPressTriggered = false;
        this.suppressNextCellMouseUp = true;
        if (event.touches.length === 0 && !this.isScrolling) {
          this.touchPanning = false;
        }
        return;
      }
      case 'touchend': {
        this.activeTouchIdentifiers.delete(touch.identifier);
        this.clearLongPressTimer();
        if (this.longPressTriggered) {
          this.longPressTriggered = false;
          this.cellTouchStart = undefined;
          if (event.cancelable) {
            event.preventDefault();
          }
          return;
        }
        if (this.touchPanning) {
          this.cellTouchStart = undefined;
          if (event.touches.length === 0 && !this.isScrolling) {
            this.touchPanning = false;
          }
          this.suppressNextCellMouseUp = true;
          if (event.cancelable) {
            event.preventDefault();
          }
          return;
        }
        if (!this.cellTouchStart) {
          // no matching start for this end - nothing to do
          return undefined;
        }
        // get the width of one square
        const cellElement = this.getCellElement(pos);
        const {width, height} = cellElement?.getBoundingClientRect?.() ?? {
          width: 0,
          height: 0,
        };
        const scale = this.win.visualViewport?.scale ?? 1;
        const dx = Math.abs(touch.clientX - this.cellTouchStart.clientX);
        const dy = Math.abs(touch.clientY - this.cellTouchStart.clientY);
        this.cellTouchStart = undefined;
        if (dx <= width * scale && dy <= height * scale) {
          // we have a legit touch!
          if (event.cancelable) {
            event.preventDefault();
          }
          const cell = this.game.getCellState(pos);
          if (cell.isOpened) {
            this.processClick(pos, true, false);
          } else if (
            this.mobileControlsElement.checked &&
            this.mobileFlagMode &&
            this.game.isStarted()
          ) {
            this.processFlag(pos);
          } else {
            this.processClick(pos, false, true);
          }
        }
        break;
      }
      default:
        return;
    }
  }

  private handleCellKeyEvent(
    event: KeyboardEvent,
    fallbackCell?: HTMLButtonElement,
  ) {
    const pos = this.getCellForUiEvent(event, fallbackCell);
    if (!pos) {
      return;
    }
    let {x, y} = pos;
    const width = this.game.getWidth();
    const height = this.game.getHeight();
    let refocus = false;

    switch (event.key) {
      case 'ArrowUp':
        y--;
        refocus = true;
        break;
      case 'ArrowDown':
        y++;
        refocus = true;
        break;
      case 'ArrowLeft':
        x--;
        refocus = true;
        break;
      case 'ArrowRight':
        x++;
        refocus = true;
        break;
      case 'Tab':
        if (event.shiftKey) {
          this.resetButton.focus();
          event.preventDefault();
        }
        return;
      case 'Enter':
      case ' ':
        if (this.bodyElement.classList.contains('paused')) {
          this.resumeGame();
          break;
        }
        // capture space so we handle the click on 'keydown' rather than
        // 'keypressed' - it seems more agile in a game environment
        this.processClick(pos, this.singleClickChordElement.checked);
        fallbackCell?.focus();
        break;
      case 'f':
        if (this.bodyElement.classList.contains('paused')) {
          this.resumeGame();
          break;
        }
        this.processFlag(pos);
        fallbackCell?.focus();
        break;
      case 'Escape':
        this.resetButton.focus();
        event.preventDefault();
        return;
      default:
        // allow other keystrokes to bubble
        return;
    }
    event.preventDefault();
    if (refocus) {
      const cellElement = this.getCellElement({
        x: (x + width) % width,
        y: (y + height) % height,
      });
      this.setActiveCell(cellElement);
      cellElement.focus();
    }
  }

  private handleConfigChangeEvent(e: Event) {
    if (e.defaultPrevented) return;
    if (this.game.isStarted()) {
      // don't make changes to an in-progress game
      return;
    }

    this.highlightActivePreset();
    this.syncBbbvBounds();
    this.updateHuntEstimate();
    this.saveState();

    switch (e.target) {
      case this.widthElement:
      case this.heightElement:
      case this.mineCountElement:
      case this.noMineElement:
      case this.openAreaElement:
      case this.minePossibleElement:
        // rebuild when the layout of the game has changed
        this.rebuildMineField();
        break;
    }
    e.preventDefault();
  }

  private handlePresetClickEvent(e: Event) {
    if (e.defaultPrevented) return;
    switch (e.target) {
      case this.expertPreset:
        if (this.updateMenuDimensions(30, 16, 99)) {
          this.widthElement.dispatchEvent(new Event('change'));
        }
        break;
      case this.intermediatePreset:
        if (this.updateMenuDimensions(16, 16, 40)) {
          this.widthElement.dispatchEvent(new Event('change'));
        }
        break;
      case this.beginnerPreset:
        if (this.updateMenuDimensions(9, 9, 10)) {
          this.widthElement.dispatchEvent(new Event('change'));
        }
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  private handleColorPaletteEvent(e: Event) {
    if (e.defaultPrevented) return;
    this.setColorPalette((e.target as HTMLInputElement).value);
    this.saveState();
    e.preventDefault();
  }

  private setColorPalette(palette: string) {
    const lightThemeMeta = this.win.document.querySelector(
      'meta[name="theme-color"][content="#f7f7f7"]',
    );
    const darkThemeMeta = this.win.document.querySelector(
      'meta[name="theme-color"][content="#111111"]',
    );
    switch (palette) {
      case 'SYSTEM':
        this.bodyElement.classList.remove('light');
        this.bodyElement.classList.remove('dark');
        this.systemColor.checked = true;
        lightThemeMeta?.setAttribute('media', '(prefers-color-scheme: light)');
        darkThemeMeta?.setAttribute('media', '(prefers-color-scheme: dark)');
        break;
      case 'LIGHT':
        this.bodyElement.classList.add('light');
        this.bodyElement.classList.remove('dark');
        this.lightColor.checked = true;
        lightThemeMeta?.setAttribute('media', 'all');
        darkThemeMeta?.setAttribute('media', 'not all');
        break;
      case 'DARK':
        this.bodyElement.classList.remove('light');
        this.bodyElement.classList.add('dark');
        this.darkColor.checked = true;
        lightThemeMeta?.setAttribute('media', 'not all');
        darkThemeMeta?.setAttribute('media', 'all');
        break;
      default:
        return;
    }
  }

  private handleFateEvent(e: Event) {
    if (e.defaultPrevented) return;
    this.setFateMode((e.target as HTMLInputElement).value as FateMode);
    this.saveState();
    e.preventDefault();
  }

  private setFateMode(fate: FateMode) {
    switch (fate) {
      case 'HEAVEN':
        this.bodyElement.classList.add('heaven-mode');
        this.bodyElement.classList.remove('hell-mode');
        this.heavenFate.checked = true;
        break;
      case 'NORMAL':
        this.bodyElement.classList.remove('heaven-mode');
        this.bodyElement.classList.remove('hell-mode');
        this.normalFate.checked = true;
        break;
      case 'HELL':
        this.bodyElement.classList.remove('heaven-mode');
        this.bodyElement.classList.add('hell-mode');
        this.hellFate.checked = true;
        break;
      default:
        return;
    }
    this.fateMode = fate;
    this.syncEffectiveFateMode();
    this.updateResetFace();
  }

  /**
   * Practice Mode enforces Hell fate rules on the engine without mutating the
   * user's saved `this.fateMode` preference (or `localStorage`).
   */
  private syncEffectiveFateMode() {
    const effective: FateMode =
      this.activePracticeLevel !== undefined ? 'HELL' : this.fateMode;
    this.game.setFateMode(effective);
  }

  private handlePlayStyleChange(e: Event) {
    if (e.defaultPrevented) return;
    this.saveState();
    e.preventDefault();
  }

  /**
   * Maintains the roving `tabindex` invariant: `#minefield` itself is not
   * focusable, and exactly one cell button has `tabIndex = 0` at a time.
   */
  private setActiveCell(cell: HTMLButtonElement | undefined) {
    if (this.previousActiveCell && this.previousActiveCell !== cell) {
      this.previousActiveCell.tabIndex = -1;
    }
    this.previousActiveCell = cell;
    if (cell) {
      cell.tabIndex = 0;
    }
  }

  /** Update the Game field for a new board */
  private resetBoard() {
    // reset container
    this.mineFieldBoard.innerHTML = '';
    const w = this.game.getWidth();
    const h = this.game.getHeight();

    const mouseListener = (e: MouseEvent) => this.handleCellMouseEvent(e);
    const touchListener = (e: TouchEvent) => this.handleCellTouchEvent(e);
    const keyListener = (e: KeyboardEvent) => this.handleCellKeyEvent(e);

    this.boardWidth = w;
    this.cellElements = [];
    this.mineFieldBoard.style.setProperty('--board-width', String(w));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const elem = document.createElement('button');
        elem.tabIndex = -1;
        elem.classList.add('cell');
        elem.classList.add('closed');
        elem.setAttribute('x', String(x));
        elem.setAttribute('y', String(y));

        this.cellElements.push(elem);

        elem.addEventListener('mousedown', mouseListener);
        elem.addEventListener('mouseup', mouseListener);
        elem.addEventListener('mouseenter', mouseListener);
        elem.addEventListener('mouseleave', mouseListener);
        elem.addEventListener('touchstart', touchListener);
        elem.addEventListener('touchmove', touchListener);
        elem.addEventListener('touchend', touchListener);
        elem.addEventListener('touchcancel', touchListener);
        elem.addEventListener('keydown', keyListener);
        elem.addEventListener('focus', () => this.setActiveCell(elem));
        this.mineFieldBoard.appendChild(elem);
      }
    }
    this.previousActiveCell = undefined;
    this.setActiveCell(
      (this.mineFieldBoard.firstElementChild as HTMLButtonElement | null) ??
        undefined,
    );
    this.syncOverScroll();
  }

  /** Update the URL parameters for a new board id */
  private updateBoardId(state?: EncodedBoardState) {
    const url = new URL(location.href);
    const initialSearch = url.search;
    if (state?.boardId) {
      url.searchParams.set('board_id', state?.boardId);
      if (state?.viewState) {
        url.searchParams.set('view_state', state?.viewState);
      } else {
        url.searchParams.delete('view_state');
      }
      const timing = encodeTiming({
        accumulatedElapsedTime: this.game.getAccumulatedElapsedTime(),
        startTime: this.game.getStartTime(),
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
    if (this.activePracticeLevel !== undefined) {
      url.searchParams.set(
        'practice',
        formatPracticeParam(this.activePracticeLevel),
      );
    } else {
      url.searchParams.delete('practice');
    }
    url.searchParams.delete('elapsed_time');
    url.searchParams.delete('start_time');
    url.searchParams.delete('start');
    if (initialSearch === url.search) {
      // nothing to do
      return;
    }
    if (this.allowUndoElement.checked || (initialSearch?.length ?? 0) <= 1) {
      this.win.history.pushState({}, '', url);
    } else {
      this.win.history.replaceState({}, '', url);
    }
  }

  /** Rebuild the Mine Field */
  private rebuildMineField(): void;
  private rebuildMineField(
    boardId?: string,
    viewState?: string,
    elapsedTime?: string,
    practiceLevel?: number,
  ): void;
  private rebuildMineField(boardState: KnownBoardState): void;
  private rebuildMineField(
    boardIdOrState?: KnownBoardState | string,
    viewState?: string,
    elapsedTime?: string,
    practiceLevel?: number,
  ): void {
    this.stopAutoPlay(true);
    this.setPracticeMode(practiceLevel);
    this.pausedByOverlay = false;
    this.bodyElement.classList.remove('paused');
    if (boardIdOrState) {
      this.syncAutoPlayDefaultForNewGame(
        practiceLevel !== undefined ? {[practiceLevel]: 'REQUIRED'} : undefined,
      );
      let state: KnownBoardState;
      if (typeof boardIdOrState === 'string') {
        state = decodeBoardState({
          boardId: boardIdOrState,
          viewState,
          elapsedTime,
        });
      } else {
        state = boardIdOrState;
      }
      this.game.applyBoardState(state, {DECODING: true});
    } else {
      this.huntWorker.cancelPending();
      this.clearHuntState();
      const {width, height, mines, initialClick, boardCriteria} =
        this.getBoardConfig();
      this.syncAutoPlayDefaultForNewGame(boardCriteria?.levelRules);
      this.game.reset({width, height, mines, initialClick, boardCriteria});
    }
  }

  private getBoardConfig() {
    let {width, height, mineCount, initialClick, boardCriteria} =
      this.getSettings();

    if (!width || isNaN(width) || width < 1) {
      width = 1;
    }
    if (!height || isNaN(height) || height < 1) {
      height = 1;
    }
    const cellCount = width * height;
    if (!mineCount || isNaN(mineCount) || mineCount < 1) {
      mineCount = 0;
    } else if (mineCount > cellCount) {
      mineCount = cellCount;
    }
    if (mineCount === cellCount) {
      // No room for a non-mine opening
      initialClick = OpeningRestrictions.ANY;
    } else if (mineCount > cellCount - 9) {
      if (initialClick === OpeningRestrictions.ZERO) {
        // no room for a zero opening
        initialClick = OpeningRestrictions.ANY;
      }
    }
    return {width, height, mines: mineCount, initialClick, boardCriteria};
  }

  private updateMenuDimensions(
    width: number,
    height: number,
    mineCount: number,
  ): boolean {
    let changed = false;
    if (this.widthElement.valueAsNumber !== width) {
      changed = true;
      this.widthElement.valueAsNumber = width;
    }
    if (this.heightElement.valueAsNumber !== height) {
      changed = true;
      this.heightElement.valueAsNumber = height;
    }
    if (this.mineCountElement.valueAsNumber !== mineCount) {
      changed = true;
      this.mineCountElement.valueAsNumber = mineCount;
    }
    this.highlightActivePreset();
    return changed;
  }

  private highlightActivePreset() {
    const {width, height, mines} = this.getBoardConfig();
    let activeButton: HTMLElement | undefined = undefined;
    if (height === 16 && width === 30 && mines === 99) {
      activeButton = this.expertPreset;
    } else if (height === 16 && width === 16 && mines === 40) {
      activeButton = this.intermediatePreset;
    } else if (height === 9 && width === 9 && mines === 10) {
      activeButton = this.beginnerPreset;
    }
    [this.expertPreset, this.intermediatePreset, this.beginnerPreset].forEach(
      e => {
        e.classList.toggle('active', activeButton === e);
      },
    );
  }

  /** Get the current state of the menu options */
  private getSettings(): ConfigState {
    const colorPalette = this.darkColor.checked
      ? 'DARK'
      : this.lightColor.checked
        ? 'LIGHT'
        : 'SYSTEM';
    const width = this.widthElement.valueAsNumber;
    const height = this.heightElement.valueAsNumber;
    const mineCount = this.mineCountElement.valueAsNumber;
    const initialClick = this.openAreaElement.checked
      ? OpeningRestrictions.ZERO
      : this.minePossibleElement.checked
        ? OpeningRestrictions.ANY
        : OpeningRestrictions.NO_MINE;
    const allowUndo = this.allowUndoElement.checked;
    const singleClickChord = this.singleClickChordElement.checked;
    const allowFlagChord = this.allowFlagChordElement.checked;
    const openOnPress = this.openOnPressElement.checked;
    const overScroll = this.overScrollElement.checked;
    const mobileControls = this.mobileControlsElement.checked;
    const mobileSide = this.mobileSideLeft.checked ? 'LEFT' : 'RIGHT';
    const mobileLongPressMs = this.getLongPressDelayMs();
    const levelRules: Record<number, DifficultyLevelRule> = {};
    for (const el of this.difficultyLevelElements) {
      const level = Number(el.dataset['level']);
      if (!isNaN(level)) {
        levelRules[level] = el.value as DifficultyLevelRule;
      }
    }
    return {
      colorPalette,
      fateMode: this.fateMode,
      width,
      height,
      mineCount,
      initialClick,
      allowUndo,
      singleClickChord,
      allowFlagChord,
      openOnPress,
      overScroll,
      mobileControls,
      mobileSide,
      mobileLongPressMs,
      boardZoom: this.boardZoom,
      lastPracticeLevel: this.lastPracticeLevel,
      multiWorkerHunt: this.multiWorkerHuntElement.checked,
      hints: {
        singleHintEnabled: this.enableSingleHintElement.checked,
        inferencesEnabled: this.enableInferencesElement.checked,
        probabilitiesEnabled: this.enableProbabilitiesElement.checked,
        autoFlagEnabled: this.enableAutoFlagElement.checked,
        hintFaceEnabled: this.enableHintFaceElement.checked,
      },
      emojiAnimations: this.enableEmojiAnimationsElement.checked,
      autoPlayEnabled: this.enableAutoPlayElement.checked,
      autoPlayDelayMs: this.getAutoPlayDelayMs(),
      autoPlayChordStrategy: this.autoPlayChordStrategySelect
        .value as AutoPlayChordStrategy,
      autoPlayIncludeMines: this.autoPlayIncludeMinesElement.checked,
      autoPlayFlagLevel: this.autoPlayFlagLevelSelect
        .value as AutoPlayFlagLevel,
      boardCriteria: {
        noGuess: this.noGuessElement.checked,
        wrMinBbbv: this.wrBbbvElement.checked,
        minDifficulty: this.difficultyMinElement.valueAsNumber,
        maxDifficulty: this.difficultyMaxElement.valueAsNumber,
        minBbbv: this.bbbvMinElement.valueAsNumber,
        maxBbbv: this.bbbvMaxElement.valueAsNumber,
        levelRules,
      },
    };
  }

  private setSettings(configState?: ConfigState | null) {
    this.setColorPalette(configState?.colorPalette ?? 'SYSTEM');
    this.setFateMode(configState?.fateMode ?? 'NORMAL');
    switch (configState?.initialClick) {
      case OpeningRestrictions.NO_MINE:
        this.noMineElement.checked = true;
        break;
      case OpeningRestrictions.ANY:
        this.minePossibleElement.checked = true;
        break;
      default: // 'ZERO'
        this.openAreaElement.checked = true;
        break;
    }
    this.updateMenuDimensions(
      configState?.width ?? 30,
      configState?.height ?? 16,
      configState?.mineCount ?? 99,
    );
    this.allowUndoElement.checked = configState?.allowUndo ?? true;
    this.singleClickChordElement.checked =
      configState?.singleClickChord ?? true;
    this.allowFlagChordElement.checked = configState?.allowFlagChord ?? true;
    this.openOnPressElement.checked = configState?.openOnPress ?? true;
    this.setOverScroll(configState?.overScroll ?? false);
    this.setMobileControls(
      configState?.mobileControls ?? this.isMobileDevice(),
    );
    this.setMobileSide(configState?.mobileSide ?? 'RIGHT');
    this.setLongPressDelayMs(configState?.mobileLongPressMs ?? 300);
    this.setBoardZoom(configState?.boardZoom ?? 1);
    const savedPracticeLevel = configState?.lastPracticeLevel;
    this.lastPracticeLevel =
      savedPracticeLevel !== undefined &&
      Number.isInteger(savedPracticeLevel) &&
      savedPracticeLevel >= 1 &&
      savedPracticeLevel <= 8
        ? savedPracticeLevel
        : 2;
    this.enableSingleHintElement.checked =
      configState?.hints?.singleHintEnabled ?? true;
    this.enableInferencesElement.checked =
      configState?.hints?.inferencesEnabled ?? true;
    this.enableProbabilitiesElement.checked =
      configState?.hints?.probabilitiesEnabled ?? true;
    this.enableAutoFlagElement.checked =
      configState?.hints?.autoFlagEnabled ?? true;
    this.enableHintFaceElement.checked =
      configState?.hints?.hintFaceEnabled ?? true;
    this.enableEmojiAnimationsElement.checked =
      configState?.emojiAnimations ?? true;
    this.syncStaticEmojiAnimations();
    this.setAutoPlayEnabled(configState?.autoPlayEnabled ?? false);
    this.setAutoPlayDelayMs(
      configState?.autoPlayDelayMs ?? DEFAULT_AUTO_PLAY_DELAY_MS,
    );
    this.autoPlayChordStrategySelect.value =
      configState?.autoPlayChordStrategy ?? 'NONE';
    this.autoPlayIncludeMinesElement.checked =
      configState?.autoPlayIncludeMines ?? false;
    this.autoPlayFlagLevelSelect.value =
      configState?.autoPlayFlagLevel ?? 'FULL_FLAGS';
    this.syncAutoPlaySettingsUI();
    this.multiWorkerHuntElement.checked = configState?.multiWorkerHunt ?? true;
    this.huntWorker.setWorkerCount(
      this.multiWorkerHuntElement.checked ? undefined : 1,
    );
    this.noGuessElement.checked = configState?.boardCriteria?.noGuess ?? true;
    this.syncOpeningStyleForNoGuess();
    this.difficultyMinElement.value = String(
      configState?.boardCriteria?.minDifficulty ?? 0,
    );
    const savedMaxDiff = configState?.boardCriteria?.maxDifficulty;
    this.difficultyMaxElement.value = String(
      savedMaxDiff === undefined ||
        ((savedMaxDiff === 15 || savedMaxDiff === 20) &&
          !configState?.boardCriteria?.noGuess)
        ? MAX_DIFFICULTY_SCORE
        : savedMaxDiff,
    );
    this.updateDifficultyRange();
    this.wrBbbvElement.checked = configState?.boardCriteria?.wrMinBbbv ?? true;
    const bbbvLimit = this.getBbbvLimit();
    this.bbbvMinElement.max = String(bbbvLimit);
    this.bbbvMaxElement.max = String(bbbvLimit);
    this.bbbvMinElement.value = String(
      configState?.boardCriteria?.minBbbv ?? 0,
    );
    this.bbbvMaxElement.value = String(
      configState?.boardCriteria?.maxBbbv ?? bbbvLimit,
    );
    this.syncBbbvBounds();
    for (const el of this.difficultyLevelElements) {
      const level = Number(el.dataset['level']);
      el.value = configState?.boardCriteria?.levelRules?.[level] ?? 'ALLOWED';
    }
    this.updateDifficultyLevelsSummary();
    this.syncNoGuessForDifficultyCriteria();
    this.updateHuntEstimate();
  }

  private updateDifficultyLevelsSummary() {
    let required = 0;
    let prohibited = 0;
    for (const el of this.difficultyLevelElements) {
      if (el.value === 'REQUIRED') required++;
      else if (el.value === 'PROHIBITED') prohibited++;
    }
    const parts: string[] = [];
    if (required > 0) parts.push(`${required} req`);
    if (prohibited > 0) parts.push(`${prohibited} excl`);
    if (parts.length === 0) {
      this.difficultyLevelsSummary.textContent = '';
      this.difficultyLevelsSummary.hidden = true;
    } else {
      this.difficultyLevelsSummary.textContent = `(${parts.join(', ')})`;
      this.difficultyLevelsSummary.hidden = false;
    }
  }

  private syncNoGuessForDifficultyCriteria() {
    const hasDifficultyCriteria =
      this.difficultyMinElement.valueAsNumber > 0 ||
      this.difficultyMaxElement.valueAsNumber < MAX_DIFFICULTY_SCORE ||
      this.difficultyLevelElements.some(el => el.value !== 'ALLOWED');
    if (hasDifficultyCriteria) {
      this.noGuessElement.checked = true;
    }
    this.noGuessElement.disabled = hasDifficultyCriteria;
    const noGuessRow = this.noGuessElement.closest(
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

  private setDisabledTooltipReason(
    el: HTMLElement,
    disabled: boolean,
    reason: string,
  ) {
    if (el.dataset['baseTooltip'] === undefined) {
      el.dataset['baseTooltip'] =
        el.dataset['tooltip'] ?? el.getAttribute('title') ?? '';
      el.removeAttribute('title');
    }
    const base = el.dataset['baseTooltip'];
    el.dataset['tooltip'] = disabled ? `${base} (${reason})` : base;
  }

  private updateHuntEstimate() {
    const rawDurationMs = estimateHuntDurationMs(
      this.getBoardConfig(),
      this.usPerCell,
    );
    const durationMs =
      rawDurationMs !== undefined && rawDurationMs > 0
        ? rawDurationMs / this.huntWorker.workerCount
        : rawDurationMs;
    this.huntEstimateElement.classList.remove('slow');
    if (durationMs === undefined) {
      const isTrivialOnly =
        this.difficultyMinElement.valueAsNumber === 0 &&
        this.difficultyMaxElement.valueAsNumber === 0 &&
        !this.difficultyLevelElements.some(el => el.value === 'REQUIRED');
      if (isTrivialOnly) {
        this.huntEstimateElement.textContent = 'Est. search: ~1 ms';
      } else {
        this.huntEstimateElement.textContent = 'Est. search: unsatisfiable';
        this.huntEstimateElement.classList.add('slow');
      }
    } else if (durationMs === 0) {
      this.huntEstimateElement.textContent = 'Est. search: instant';
    } else if (durationMs < 1000) {
      this.huntEstimateElement.textContent = `Est. search: ~${Math.round(durationMs)} ms`;
    } else if (durationMs < 60_000) {
      const sec = durationMs / 1000;
      this.huntEstimateElement.textContent = `Est. search: ~${sec.toFixed(1)} s`;
      if (durationMs >= 5000) {
        this.huntEstimateElement.classList.add('slow');
      }
    } else {
      const min = durationMs / 60_000;
      this.huntEstimateElement.textContent = `Est. search: ~${min.toFixed(1)} min`;
      this.huntEstimateElement.classList.add('slow');
    }
  }

  private syncOpeningStyleForNoGuess(): boolean {
    const noGuess = this.noGuessElement.checked;
    this.noMineElement.disabled = noGuess;
    this.minePossibleElement.disabled = noGuess;
    for (const input of [this.noMineElement, this.minePossibleElement]) {
      const label = input.nextElementSibling as HTMLElement | null;
      if (label) {
        this.setDisabledTooltipReason(
          label,
          noGuess,
          'Disabled: No Guess requires Open Area',
        );
      }
    }
    if (noGuess && !this.openAreaElement.checked) {
      this.openAreaElement.checked = true;
      return true;
    }
    return false;
  }

  private getStandardWrMinBbbv(): number | undefined {
    const w = this.widthElement.valueAsNumber;
    const h = this.heightElement.valueAsNumber;
    const m = this.mineCountElement.valueAsNumber;
    if (w === 30 && h === 16 && m === 99) return 100;
    if (w === 16 && h === 16 && m === 40) return 30;
    if (w === 9 && h === 9 && m === 10) return 2;
    return undefined;
  }

  private getBbbvMinLimit(): number {
    const wrMin = this.getStandardWrMinBbbv();
    return wrMin !== undefined && this.wrBbbvElement.checked ? wrMin : 0;
  }

  private getBbbvLimit(): number {
    const w = Math.max(1, this.widthElement.valueAsNumber || 1);
    const h = Math.max(1, this.heightElement.valueAsNumber || 1);
    return maxBbbvForCells(w * h);
  }

  private syncBbbvBounds() {
    const wrMin = this.getStandardWrMinBbbv();
    this.wrBbbvLabel.hidden = wrMin === undefined;
    const prevMax = Number(this.bbbvMaxElement.max) || 0;
    const wasAtMax = this.bbbvMaxElement.valueAsNumber >= prevMax;
    const newMin = this.getBbbvMinLimit();
    const newMax = this.getBbbvLimit();
    this.bbbvMinElement.min = '0';
    this.bbbvMaxElement.min = '0';
    this.bbbvMinElement.max = String(newMax);
    this.bbbvMaxElement.max = String(newMax);
    if (wasAtMax || this.bbbvMaxElement.valueAsNumber > newMax) {
      this.bbbvMaxElement.value = String(newMax);
    }
    if (this.bbbvMinElement.valueAsNumber < newMin) {
      this.bbbvMinElement.value = String(newMin);
    }
    if (this.bbbvMinElement.valueAsNumber > newMax) {
      this.bbbvMinElement.value = String(newMax);
    }
    this.updateBbbvRange();
  }

  private bindDualRange(
    minEl: HTMLInputElement,
    maxEl: HTMLInputElement,
    rangeEl: HTMLElement,
    getMaxLimit: () => number,
    step: number,
    update: (changed?: 'MIN' | 'MAX') => void,
  ) {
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
      this.saveState();
      if (!this.game.isStarted()) {
        this.rebuildMineField();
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

  private updateDualRange(
    minEl: HTMLInputElement,
    maxEl: HTMLInputElement,
    rangeEl: HTMLElement,
    valueEl: HTMLElement,
    maxLimit: number,
    minGap: number,
    decimals: number,
    changed?: 'MIN' | 'MAX',
  ) {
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

  private updateDifficultyRange(changed?: 'MIN' | 'MAX') {
    const isZeroZero =
      this.difficultyMinElement.valueAsNumber === 0 &&
      this.difficultyMaxElement.valueAsNumber === 0;
    this.updateDualRange(
      this.difficultyMinElement,
      this.difficultyMaxElement,
      this.difficultyScoreRange,
      this.difficultyScoreValue,
      MAX_DIFFICULTY_SCORE,
      isZeroZero ? 0 : 0.5,
      1,
      changed,
    );
    const narrow =
      this.difficultyMaxElement.valueAsNumber -
        this.difficultyMinElement.valueAsNumber <
      2.0;
    this.difficultyScoreValue.classList.toggle('narrow', narrow);
  }

  private updateBbbvRange(changed?: 'MIN' | 'MAX') {
    const minLimit = this.getBbbvMinLimit();
    if (this.bbbvMinElement.valueAsNumber < minLimit) {
      this.bbbvMinElement.value = String(minLimit);
    }
    if (this.bbbvMaxElement.valueAsNumber < minLimit) {
      this.bbbvMaxElement.value = String(minLimit);
    }
    this.updateDualRange(
      this.bbbvMinElement,
      this.bbbvMaxElement,
      this.bbbvRange,
      this.bbbvValue,
      this.getBbbvLimit(),
      5,
      0,
      changed,
    );
  }

  private saveState() {
    const settings = JSON.stringify(this.getSettings());
    if (this.win.localStorage) {
      this.win.localStorage.setItem('settings', settings);
    }
  }

  private getCellForUiEvent(
    event: MouseEvent | KeyboardEvent | TouchEvent,
    fallbackTarget?: EventTarget,
  ): Position | undefined {
    if (event.defaultPrevented) return undefined;

    if (
      this.game.isExploded() ||
      this.game.isComplete() ||
      this.bodyElement.classList.contains('hunting')
    ) {
      // no more action until game is reset or hunt finishes
      return undefined;
    }
    if (
      (event.altKey && !this.isActiveHintModifier('Alt')) ||
      (event.shiftKey && !this.isActiveHintModifier('Shift')) ||
      (event.ctrlKey && !this.isActiveHintModifier('Control')) ||
      (event.metaKey && !this.isActiveHintModifier('Meta'))
    ) {
      // don't handle any of the modified keys unless used for hints
      return undefined;
    }

    return getPosition(fallbackTarget ?? event.target) ?? {x: 0, y: 0};
  }

  private updateResetFace() {
    this.bodyElement.classList.remove(
      'easy',
      'hard',
      'guess-likely',
      'guess-unlikely',
      'guess-estimated',
    );
    if (
      this.fateMode !== 'NORMAL' ||
      !this.enableHintFaceElement.checked ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded()
    ) {
      this.syncResetEmojiAnimation();
      return;
    }
    const status = this.game.getHintStatus();
    if (!status) {
      this.syncResetEmojiAnimation();
      return;
    }
    if (status.isLogical) {
      if (status.level !== undefined && status.level <= 2) {
        this.bodyElement.classList.add('easy');
      } else {
        this.bodyElement.classList.add('hard');
      }
    } else if (status.isEstimated) {
      this.bodyElement.classList.add('guess-estimated');
    } else if (status.probability !== undefined && status.probability <= 0.3) {
      this.bodyElement.classList.add('guess-likely');
    } else {
      this.bodyElement.classList.add('guess-unlikely');
    }
    this.syncResetEmojiAnimation();
  }

  private getResetLottiePath(): string | undefined {
    if (!this.enableEmojiAnimationsElement.checked) {
      return undefined;
    }
    if (this.bodyElement.classList.contains('hunting-ui')) {
      return './images/nerd_face.json';
    }
    if (this.isPaused()) {
      return './images/sleep.json';
    }
    if (this.game.isExploded()) {
      return './images/x_eyes.json';
    }
    if (this.game.isComplete()) {
      return './images/sunglasses_face.json';
    }
    if (!this.game.isStarted()) {
      return './images/smile.json';
    }
    if (this.bodyElement.classList.contains('fate-failed')) {
      return './images/dizzy_face.json';
    }
    if (this.bodyElement.classList.contains('auto-playing')) {
      return './images/cowboy.json';
    }
    if (this.bodyElement.classList.contains('practice-mode')) {
      return './images/monocle.json';
    }
    if (this.fateMode === 'HELL') {
      return './images/imp_smile.json';
    }
    if (this.fateMode === 'HEAVEN') {
      return './images/halo.json';
    }
    if (this.bodyElement.classList.contains('guess-estimated')) {
      return './images/dizzy_face.json';
    }
    if (this.bodyElement.classList.contains('guess-unlikely')) {
      return './images/rage.json';
    }
    if (this.bodyElement.classList.contains('guess-likely')) {
      return './images/raised_eyebrow.json';
    }
    if (this.bodyElement.classList.contains('hard')) {
      return './images/thinking_face.json';
    }
    return './images/slightly_happy.json';
  }

  private preloadResources(): Promise<void> {
    const emojiNames = [
      'cowboy',
      'dizzy_face',
      'halo',
      'imp_smile',
      'monocle',
      'nerd_face',
      'rage',
      'raised_eyebrow',
      'sleep',
      'slightly_happy',
      'smile',
      'sunglasses_face',
      'thinking_face',
      'x_eyes',
    ];
    const svgPaths = [
      './images/mine.svg',
      './images/flag.svg',
      ...emojiNames.map(name => `./images/${name}.svg`),
    ];
    const lottiePaths = emojiNames.map(name => `./images/${name}.json`);

    const fontPromises: Promise<unknown>[] = [];
    const fonts = this.win.document.fonts;
    if (fonts) {
      fontPromises.push(
        fonts.load('800 1em "Big Shoulders Stencil Display"'),
        fonts.load('400 1em "Minesweeper"'),
        fonts.ready,
      );
    }

    const svgPromises = svgPaths.map(
      path =>
        new Promise<void>(resolve => {
          const img = this.win.document.createElement('img');
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = path;
          if (typeof img.decode === 'function') {
            void img.decode().then(resolve, resolve);
          }
        }),
    );

    const lottiePromises = lottiePaths.map(path => this.loadLottieData(path));

    const all = Promise.allSettled([
      ...fontPromises,
      ...svgPromises,
      ...lottiePromises,
    ]).then(() => undefined);
    const timeout = new Promise<void>(resolve => {
      setTimeout(resolve, 2000);
    });
    return Promise.race([all, timeout]);
  }

  private loadLottieData(path: string): Promise<unknown> {
    if (this.lottieDataCache.has(path)) {
      return Promise.resolve(this.lottieDataCache.get(path));
    }
    let pending = this.lottieDataPending.get(path);
    if (!pending) {
      pending = fetch(path)
        .then(res => res.json())
        .then(data => {
          this.lottieDataCache.set(path, data);
          this.lottieDataPending.delete(path);
          return data;
        })
        .catch(err => {
          this.lottieDataPending.delete(path);
          throw err;
        });
      this.lottieDataPending.set(path, pending);
    }
    return pending;
  }

  private applyResetLottieData(animationData: unknown) {
    if (this.resetLottie) {
      this.resetLottie.destroy();
      this.resetLottie = undefined;
    }
    const container = this.win.document.createElement('div');
    container.className = 'lottie-emoji';
    this.resetButton.replaceChildren(container);
    this.resetButton.classList.add('lottie-active');
    const lottiePlayer =
      (lottie as unknown as {default?: LottiePlayer}).default ??
      (lottie as unknown as LottiePlayer);
    this.resetLottie = lottiePlayer.loadAnimation({
      container,
      renderer: 'canvas',
      loop: true,
      autoplay: !this.win.document.hidden,
      animationData,
    });
    this.resetLottie.setSubframe(false);
  }

  private syncResetEmojiAnimation() {
    const path = this.getResetLottiePath();
    if (!path) {
      if (this.resetLottie) {
        this.resetLottie.destroy();
        this.resetLottie = undefined;
      }
      this.resetLottiePath = undefined;
      this.resetButton.classList.remove('lottie-active');
      this.resetButton.replaceChildren();
      return;
    }
    if (path === this.resetLottiePath) {
      return;
    }
    this.resetLottiePath = path;
    const cached = this.lottieDataCache.get(path);
    if (cached !== undefined) {
      this.applyResetLottieData(cached);
      return;
    }
    void this.loadLottieData(path).then(data => {
      if (this.resetLottiePath === path) {
        this.applyResetLottieData(data);
      }
    });
  }

  private syncStaticEmojiVisibility() {
    for (const {anim, el} of this.staticLottieAnimations) {
      const inSettings = el.closest('#settings_menu.active') !== null;
      const inHelp = el.closest('dialog[open]') !== null;
      if (!this.win.document.hidden && (inSettings || inHelp)) {
        anim.play();
      } else {
        anim.pause();
      }
    }
  }

  private syncStaticEmojiAnimations() {
    const enabled = this.enableEmojiAnimationsElement.checked;
    if (enabled === this.staticLottieEnabled) {
      return;
    }
    this.staticLottieEnabled = enabled;
    for (const {anim} of this.staticLottieAnimations) {
      anim.destroy();
    }
    this.staticLottieAnimations = [];
    for (const el of this.win.document.querySelectorAll('.lottie-active')) {
      if (el !== this.resetButton) {
        el.classList.remove('lottie-active');
        el.replaceChildren();
      }
    }
    if (!enabled) {
      return;
    }
    const emojiMap: Array<[string, string]> = [
      ['.heaven_icon', './images/halo.json'],
      ['.normal_icon', './images/slightly_happy.json'],
      ['.hell_icon', './images/imp_smile.json'],
    ];
    if (emojiMap.length === 0) {
      return;
    }
    const lottiePlayer =
      (lottie as unknown as {default?: LottiePlayer}).default ??
      (lottie as unknown as LottiePlayer);
    for (const [selector, path] of emojiMap) {
      void this.loadLottieData(path).then(animationData => {
        if (this.staticLottieEnabled !== true) {
          return;
        }
        for (const el of this.win.document.querySelectorAll(selector)) {
          const container = this.win.document.createElement('span');
          container.className = 'lottie-emoji';
          container.style.display = 'block';
          el.replaceChildren(container);
          el.classList.add('lottie-active');
          const anim = lottiePlayer.loadAnimation({
            container,
            renderer: 'canvas',
            loop: true,
            autoplay: false,
            animationData,
          });
          anim.setSubframe(false);
          this.staticLottieAnimations.push({anim, el});
        }
        this.syncStaticEmojiVisibility();
      });
    }
  }

  private isActiveHintModifier(key: HintModifierKey): boolean {
    return (
      (this.enableSingleHintElement.checked && key === 'Shift') ||
      (this.enableInferencesElement.checked && key === 'Control') ||
      (this.enableProbabilitiesElement.checked && key === 'Alt')
    );
  }

  private handleHintKeyEvent(event: KeyboardEvent, isDown: boolean) {
    if (
      this.hasOpenOverlay() ||
      this.bodyElement.classList.contains('paused')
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
      this.clearHintOverlays();
      return;
    }
    if (event.repeat || !this.game.isStarted()) {
      return;
    }

    if (this.enableSingleHintElement.checked && key === 'Shift') {
      this.applySingleHintOverlay();
    }
    if (this.enableInferencesElement.checked && key === 'Control') {
      this.applyInferencesOverlay();
    }
    if (this.enableProbabilitiesElement.checked && key === 'Alt') {
      this.applyProbabilitiesOverlay();
    }
  }

  private applySingleHintOverlay() {
    const hint = this.game.getPlayerHint();
    if (!hint) {
      return;
    }
    if (hint.isChord) {
      for (const pos of hint.mines) {
        if (!this.game.getCellState(pos).isFlagged) {
          this.getCellElement(pos)?.classList.add('hint_mine');
        }
      }
      this.getCellElement(hint.position)?.classList.add('hint_safe');
    } else {
      const elem = this.getCellElement(hint.position);
      if (!elem) return;
      if (this.game.getCellState(hint.position).isFlagged) {
        elem.classList.add('hint_wrong');
      } else {
        elem.classList.add('hint_safe');
      }
    }
  }

  private applyInferencesOverlay() {
    const {safe, mines} = this.game.getInferences();
    for (const pos of safe) {
      const elem = this.getCellElement(pos);
      if (!elem) continue;
      if (this.game.getCellState(pos).isFlagged) {
        elem.classList.add('hint_wrong');
      } else {
        elem.classList.add('hint_safe');
      }
    }
    for (const pos of mines) {
      if (!this.game.getCellState(pos).isFlagged) {
        this.getCellElement(pos)?.classList.add('hint_mine');
      }
    }
  }

  private applyProbabilitiesOverlay() {
    const probs = this.game.getProbabilities();
    const width = this.game.getWidth();
    for (let i = 0; i < probs.length; i++) {
      const probInfo = probs[i];
      if (probInfo === undefined) continue;
      const p = probInfo.probability;
      const pos = {x: i % width, y: Math.floor(i / width)};
      const isFlagged = this.game.getCellState(pos).isFlagged;
      const elem = this.cellElements[i];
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
      const baseLabel =
        p < 0.01 ? '<1' : p > 0.99 ? '>99' : String(Math.round(p * 100));
      elem.setAttribute(
        'data-prob',
        probInfo.isEstimated ? `${baseLabel}?` : baseLabel,
      );
    }
  }

  private autoFlagDirectBasicMines() {
    if (
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      this.isPaused()
    ) {
      return;
    }
    this.stopAutoPlay();
    const basicMines = this.game.getDirectBasicMines();
    if (basicMines.length === 0) {
      return;
    }
    for (const m of basicMines) {
      this.game.setCellFlagged(m, true);
    }
  }

  private hasEnabledHintTypes(): boolean {
    return (
      this.enableSingleHintElement.checked ||
      this.enableInferencesElement.checked ||
      this.enableProbabilitiesElement.checked
    );
  }

  private syncMobileHintOverlays() {
    const hasHints = this.hasEnabledHintTypes();
    if (!hasHints) {
      this.mobileHintsActive = false;
    }
    this.mobileHintToggleButton.hidden = !hasHints;
    this.mobileHintToggleButton.disabled = !hasHints;
    this.mobileHintToggleButton.setAttribute(
      'aria-pressed',
      String(this.mobileHintsActive),
    );
    this.clearHintOverlays();
    if (
      !this.mobileControlsElement.checked ||
      !this.mobileHintsActive ||
      this.hasOpenOverlay() ||
      this.bodyElement.classList.contains('paused') ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded()
    ) {
      return;
    }
    if (this.enableSingleHintElement.checked) {
      this.applySingleHintOverlay();
    }
    if (this.enableInferencesElement.checked) {
      this.applyInferencesOverlay();
    }
    if (this.enableProbabilitiesElement.checked) {
      this.applyProbabilitiesOverlay();
    }
  }

  private isMobileDevice(): boolean {
    return (
      this.win.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches ??
      false
    );
  }

  private setMobileControls(enabled: boolean) {
    this.mobileControlsElement.checked = enabled;
    this.overScrollElement.disabled = !enabled;
    this.mobileSideLeft.disabled = !enabled;
    this.mobileSideRight.disabled = !enabled;
    this.mobileLongPressMsElement.disabled = !enabled;
    this.bodyElement.classList.toggle('mobile_controls', enabled);
    if (!enabled) {
      this.setMobileFlagMode(false);
      this.mobileHintsActive = false;
    }
    this.syncMobileHintOverlays();
    this.syncOverScroll();
    this.updateMobileFlagModeButton();
    this.settingsMenu?.ensureState();
  }

  private setMobileSide(side: 'LEFT' | 'RIGHT') {
    const isLeft = side === 'LEFT';
    this.mobileSideLeft.checked = isLeft;
    this.mobileSideRight.checked = !isLeft;
    this.bodyElement.classList.toggle('touch_left', isLeft);
  }

  private getLongPressDelayMs(): number {
    const raw = this.mobileLongPressMsElement.valueAsNumber;
    if (isNaN(raw)) return 300;
    return Math.min(Math.max(Math.round(raw), 150), 1500);
  }

  private setLongPressDelayMs(ms: number) {
    const clamped = isNaN(ms)
      ? 300
      : Math.min(Math.max(Math.round(ms), 150), 1500);
    this.mobileLongPressMsElement.value = String(clamped);
  }

  private setAutoPlayEnabled(enabled: boolean) {
    this.enableAutoPlayElement.checked = enabled;
    this.bodyElement.classList.toggle('auto_play_enabled', enabled);
    if (!enabled) {
      this.stopAutoPlay();
    }
    this.syncAutoPlaySettingsUI();
    this.syncOverScroll();
  }

  private getAutoPlayConfig(): AutoPlayConfig {
    const chordStrategy =
      (this.autoPlayChordStrategySelect?.value as AutoPlayChordStrategy) ??
      'NONE';
    let flagLevel =
      (this.autoPlayFlagLevelSelect?.value as AutoPlayFlagLevel) ??
      'FULL_FLAGS';
    if (chordStrategy !== 'NONE' && flagLevel === 'NO_FLAGS') {
      flagLevel = 'PARTIAL_FLAGS';
    }
    const includeRelatedMines =
      flagLevel === 'NO_FLAGS'
        ? false
        : (this.autoPlayIncludeMinesElement?.checked ?? false);
    return {
      chordStrategy,
      includeRelatedMines,
      flagLevel,
    };
  }

  private syncAutoPlaySettingsUI() {
    const autoPlayEnabled = this.enableAutoPlayElement.checked;
    this.autoPlayDelayMsElement.disabled = !autoPlayEnabled;
    this.autoPlayChordStrategySelect.disabled = !autoPlayEnabled;
    this.autoPlayFlagLevelSelect.disabled = !autoPlayEnabled;

    const chordStrategy = this.autoPlayChordStrategySelect
      .value as AutoPlayChordStrategy;
    const noFlagsOption = this.autoPlayFlagLevelSelect.querySelector(
      'option[value="NO_FLAGS"]',
    ) as HTMLOptionElement | null;
    if (chordStrategy !== 'NONE') {
      if (noFlagsOption) {
        noFlagsOption.disabled = true;
      }
      if (this.autoPlayFlagLevelSelect.value === 'NO_FLAGS') {
        this.autoPlayFlagLevelSelect.value = 'PARTIAL_FLAGS';
      }
    } else if (noFlagsOption) {
      noFlagsOption.disabled = false;
    }

    const isNoFlags = this.autoPlayFlagLevelSelect.value === 'NO_FLAGS';
    this.autoPlayIncludeMinesElement.disabled = !autoPlayEnabled || isNoFlags;
    this.autoPlayIncludeMinesElement
      .closest('.no_guess_row')
      ?.classList.toggle('disabled', isNoFlags);
    this.settingsMenu?.ensureState();
  }

  private getAutoPlayDelayMs(): number {
    const raw = this.autoPlayDelayMsElement.valueAsNumber;
    if (isNaN(raw)) return DEFAULT_AUTO_PLAY_DELAY_MS;
    return Math.min(Math.max(Math.round(raw), 0), MAX_AUTO_PLAY_DELAY_MS);
  }

  private setAutoPlayDelayMs(ms: number) {
    const clamped = isNaN(ms)
      ? DEFAULT_AUTO_PLAY_DELAY_MS
      : Math.min(Math.max(Math.round(ms), 0), MAX_AUTO_PLAY_DELAY_MS);
    this.autoPlayDelayMsElement.value = String(clamped);
  }

  private syncAutoPlayDefaultForNewGame(
    levelRules?: Record<number, DifficultyLevelRule>,
  ) {
    const nextDefault = getDefaultAutoPlayLevel(levelRules);
    if (
      !this.autoPlayLevelOverridden ||
      nextDefault !== this.activeGameDefaultAutoPlayLevel
    ) {
      this.autoPlayLevelSelect.value = String(nextDefault);
      this.autoPlayLevelOverridden = false;
    }
    this.activeGameDefaultAutoPlayLevel = nextDefault;
  }

  private getEffectiveAutoPlayUntilDelayMs(): number {
    const speed = AUTO_PLAY_SPEEDS[this.autoPlaySpeedIndex];
    if (!Number.isFinite(speed)) {
      return 0;
    }
    return Math.round(this.getAutoPlayDelayMs() / speed);
  }

  private setAutoPlaySpeedIndex(nextIndex: number) {
    this.autoPlaySpeedIndex = Math.min(
      Math.max(nextIndex, 0),
      AUTO_PLAY_SPEEDS.length - 1,
    );
    this.syncAutoPlayControls();
    if (this.autoPlayMode !== 'UNTIL' || !this.autoPlayPendingStep) {
      return;
    }
    if (this.autoPlayTimer !== undefined) {
      clearTimeout(this.autoPlayTimer);
      this.autoPlayTimer = undefined;
    }
    const newDelay = this.getEffectiveAutoPlayUntilDelayMs();
    if (newDelay === 0) {
      this.flushAutoPlayUntilInMemory();
      return;
    }
    const elapsed = performance.now() - this.autoPlayPendingStep.startedAt;
    const remaining = Math.max(0, Math.round(newDelay - elapsed));
    this.autoPlayTimer = setTimeout(
      () => this.executePendingAutoPlayUntilStep(),
      remaining,
    );
  }

  private syncAutoPlayControls() {
    const runningUntil = this.autoPlayMode === 'UNTIL';
    const busy = this.autoPlayMode !== undefined;
    this.autoPlayNextButton.disabled = busy;
    this.autoPlayNextButton.hidden = runningUntil;
    this.autoPlaySpeedGroup.hidden = !runningUntil;
    this.autoPlaySlowerButton.disabled = this.autoPlaySpeedIndex <= 0;
    this.autoPlayFasterButton.disabled =
      this.autoPlaySpeedIndex >= AUTO_PLAY_SPEEDS.length - 1;
    const prevLabel =
      this.autoPlaySpeedIndex > 0
        ? AUTO_PLAY_SPEED_LABELS[this.autoPlaySpeedIndex - 1]
        : undefined;
    const nextLabel =
      this.autoPlaySpeedIndex < AUTO_PLAY_SPEEDS.length - 1
        ? AUTO_PLAY_SPEED_LABELS[this.autoPlaySpeedIndex + 1]
        : undefined;
    const slowerTip = prevLabel
      ? `Slow down auto play to ${prevLabel}`
      : 'Slow down auto play';
    const fasterTip =
      nextLabel === '∞'
        ? 'Fast-forward to instant solve (∞)'
        : nextLabel
          ? `Speed up auto play to ${nextLabel}`
          : 'Speed up auto play';
    this.autoPlaySlowerButton.dataset['tooltip'] = slowerTip;
    this.autoPlayFasterButton.dataset['tooltip'] = fasterTip;
    this.autoPlayFasterButton.textContent = nextLabel === '∞' ? '∞' : '»';
    this.autoPlayFasterButton.classList.toggle(
      'auto_play_instant_next',
      nextLabel === '∞',
    );
    this.autoPlaySpeedResetButton.textContent =
      AUTO_PLAY_SPEED_LABELS[this.autoPlaySpeedIndex];
    this.autoPlaySpeedResetButton.setAttribute(
      'aria-pressed',
      String(this.autoPlaySpeedIndex !== NORMAL_AUTO_PLAY_SPEED_INDEX),
    );
    this.autoPlayLevelSelect.disabled = runningUntil;
    this.autoPlayUntilButton.textContent = runningUntil ? 'Stop' : 'Play Until';
    this.autoPlayUntilButton.setAttribute('aria-pressed', String(runningUntil));
  }

  private setAutoPlayHighlights(
    safePos?: Position,
    minePositions?: Position[],
  ) {
    for (const elem of this.autoPlayHighlightElems) {
      elem.classList.remove('auto_play_target', 'auto_play_mine');
    }
    this.autoPlayHighlightElems = [];
    if (safePos) {
      const elem = this.getCellElement(safePos);
      if (elem) {
        elem.classList.add('auto_play_target');
        this.autoPlayHighlightElems.push(elem);
      }
    }
    if (minePositions) {
      for (const mPos of minePositions) {
        const elem = this.getCellElement(mPos);
        if (elem) {
          elem.classList.add('auto_play_mine');
          this.autoPlayHighlightElems.push(elem);
        }
      }
    }
  }

  private cancelAutoPlayScroll() {
    if (this.autoPlayScrollRaf !== undefined) {
      this.win.cancelAnimationFrame(this.autoPlayScrollRaf);
      this.autoPlayScrollRaf = undefined;
    }
  }

  private scrollCellIntoViewIfNeeded(elem: HTMLButtonElement, delayMs: number) {
    this.cancelAutoPlayScroll();
    const container = this.minefieldScrollElement;
    const containerRect = container.getBoundingClientRect();
    const cellRect = elem.getBoundingClientRect();
    const visLeft = containerRect.left;
    const visTop = containerRect.top;
    const visRight = visLeft + container.clientWidth;
    const visBottom = visTop + container.clientHeight;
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
      cellRect.top +
      cellRect.height / 2 -
      (visTop + container.clientHeight / 2);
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

    const durationMs = Math.min(120, Math.max(40, Math.floor(delayMs * 0.55)));
    const startTime = performance.now();
    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / durationMs, 1);
      const eased = 1 - (1 - t) ** 3;
      container.scrollLeft = startLeft + (targetLeft - startLeft) * eased;
      container.scrollTop = startTop + (targetTop - startTop) * eased;
      if (t < 1) {
        this.autoPlayScrollRaf = this.win.requestAnimationFrame(step);
      } else {
        this.autoPlayScrollRaf = undefined;
      }
    };
    this.autoPlayScrollRaf = this.win.requestAnimationFrame(step);
  }

  private playNextAutoStep() {
    if (
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      this.isPaused() ||
      this.autoPlayMode !== undefined
    ) {
      return;
    }
    const config = this.getAutoPlayConfig();
    const hint = this.game.getPlayerHint(config);
    if (!hint) {
      return;
    }
    if (config.flagLevel !== 'NO_FLAGS') {
      const unflaggedMines = hint.mines.filter(
        m => !this.game.getCellState(m).isFlagged,
      );
      for (const m of unflaggedMines) {
        this.game.setCellFlagged(m, true, {AUTO_PLAYING: true});
      }
    }
    if (hint.isChord) {
      this.game.chordAutoPlayCell(hint.position);
    } else {
      this.game.openAutoPlayCell(hint.position);
    }
    if (config.flagLevel === 'FULL_FLAGS') {
      const basicMines = this.game.getDirectBasicMines();
      for (const m of basicMines) {
        this.game.setCellFlagged(m, true, {AUTO_PLAYING: true});
      }
    }
    const elem = this.getCellElement(hint.position);
    if (elem) {
      this.scrollCellIntoViewIfNeeded(elem, DEFAULT_AUTO_PLAY_DELAY_MS);
    }
  }

  private toggleAutoPlayUntil() {
    if (this.autoPlayMode === 'UNTIL') {
      this.stopAutoPlay();
      return;
    }
    if (
      this.autoPlayMode !== undefined ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      this.isPaused()
    ) {
      return;
    }
    const targetLevel =
      Number(this.autoPlayLevelSelect.value) || DEFAULT_AUTO_PLAY_LEVEL;
    const config = this.getAutoPlayConfig();
    const delay = this.getEffectiveAutoPlayUntilDelayMs();
    if (delay === 0) {
      this.game.autoPlayUntil(targetLevel, config);
      if (this.autoPlaySpeedIndex > NORMAL_AUTO_PLAY_SPEED_INDEX) {
        this.autoPlaySpeedIndex = NORMAL_AUTO_PLAY_SPEED_INDEX;
      }
      return;
    }
    const firstHint = this.game.getPlayerHint(config);
    if (
      !firstHint ||
      !firstHint.isLogical ||
      firstHint.level === undefined ||
      firstHint.level >= targetLevel
    ) {
      return;
    }
    this.autoPlayMode = 'UNTIL';
    this.autoPlayMoves = 0;
    this.bodyElement.classList.add('auto-playing');
    this.syncResetEmojiAnimation();
    this.syncAutoPlayControls();
    const firstMines =
      config.flagLevel !== 'NO_FLAGS'
        ? firstHint.mines.filter(m => !this.game.getCellState(m).isFlagged)
        : [];
    this.scheduleAutoPlayUntilStep(
      firstHint.position,
      firstMines,
      firstHint.isChord,
      targetLevel,
    );
  }

  private scheduleAutoPlayUntilStep(
    pos: Position,
    mines: Position[],
    isChord: boolean,
    targetLevel: number,
    phase: 'MINES' | 'ACTION' | 'BASIC_MINES' = mines.length > 0
      ? 'MINES'
      : 'ACTION',
    basicMines?: Position[],
  ) {
    const delayMs = this.getEffectiveAutoPlayUntilDelayMs();
    this.autoPlayPendingStep = {
      pos,
      mines,
      basicMines,
      isChord,
      phase,
      targetLevel,
      startedAt: performance.now(),
    };
    if (delayMs === 0) {
      this.flushAutoPlayUntilInMemory();
      return;
    }
    if (phase === 'MINES') {
      const nextMine = mines[0];
      this.setAutoPlayHighlights(undefined, [nextMine]);
      const mineElem = this.getCellElement(nextMine);
      if (mineElem) {
        this.scrollCellIntoViewIfNeeded(mineElem, delayMs);
      }
    } else if (phase === 'ACTION') {
      this.setAutoPlayHighlights(pos);
      const elem = this.getCellElement(pos);
      if (elem) {
        this.scrollCellIntoViewIfNeeded(elem, delayMs);
      }
    } else if (phase === 'BASIC_MINES' && basicMines && basicMines.length > 0) {
      const nextMine = basicMines[0];
      this.setAutoPlayHighlights(undefined, [nextMine]);
      const mineElem = this.getCellElement(nextMine);
      if (mineElem) {
        this.scrollCellIntoViewIfNeeded(mineElem, delayMs);
      }
    }
    this.autoPlayTimer = setTimeout(
      () => this.executePendingAutoPlayUntilStep(),
      delayMs,
    );
  }

  private executePendingAutoPlayUntilStep() {
    this.autoPlayTimer = undefined;
    const pending = this.autoPlayPendingStep;
    this.autoPlayPendingStep = undefined;
    if (this.autoPlayMode !== 'UNTIL' || !pending) {
      return;
    }
    this.cancelAutoPlayScroll();
    this.setAutoPlayHighlights(undefined);
    if (pending.phase === 'MINES') {
      this.game.setCellFlagged(pending.mines[0], true, {AUTO_PLAYING: true});
      const remaining = pending.mines.slice(1);
      if (remaining.length > 0) {
        this.scheduleAutoPlayUntilStep(
          pending.pos,
          remaining,
          pending.isChord,
          pending.targetLevel,
          'MINES',
        );
      } else {
        this.scheduleAutoPlayUntilStep(
          pending.pos,
          [],
          pending.isChord,
          pending.targetLevel,
          'ACTION',
        );
      }
      return;
    }
    if (pending.phase === 'ACTION') {
      this.autoPlayMoves++;
      if (pending.isChord) {
        this.game.chordAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
      } else {
        this.game.openAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
      }
      if (
        this.autoPlayMode !== 'UNTIL' ||
        !this.game.isStarted() ||
        this.game.isComplete() ||
        this.game.isExploded()
      ) {
        this.stopAutoPlay(true);
        return;
      }
      const config = this.getAutoPlayConfig();
      if (config.flagLevel === 'FULL_FLAGS') {
        const basicMines = this.game.getDirectBasicMines();
        if (basicMines.length > 0) {
          this.scheduleAutoPlayUntilStep(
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
      this.advanceToNextAutoPlayStep(pending.targetLevel);
      return;
    }
    if (pending.phase === 'BASIC_MINES') {
      const basicMines = pending.basicMines ?? [];
      if (basicMines.length > 0) {
        this.game.setCellFlagged(basicMines[0], true, {AUTO_PLAYING: true});
        const remaining = basicMines.slice(1);
        if (remaining.length > 0) {
          this.scheduleAutoPlayUntilStep(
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
        this.autoPlayMode !== 'UNTIL' ||
        !this.game.isStarted() ||
        this.game.isComplete() ||
        this.game.isExploded()
      ) {
        this.stopAutoPlay(true);
        return;
      }
      this.advanceToNextAutoPlayStep(pending.targetLevel);
      return;
    }
  }

  private advanceToNextAutoPlayStep(targetLevel: number) {
    const config = this.getAutoPlayConfig();
    const nextHint = this.game.getPlayerHint(config);
    if (
      !nextHint ||
      !nextHint.isLogical ||
      nextHint.level === undefined ||
      nextHint.level >= targetLevel
    ) {
      this.stopAutoPlay();
      return;
    }
    const nextMines =
      config.flagLevel !== 'NO_FLAGS'
        ? nextHint.mines.filter(m => !this.game.getCellState(m).isFlagged)
        : [];
    this.scheduleAutoPlayUntilStep(
      nextHint.position,
      nextMines,
      nextHint.isChord,
      targetLevel,
    );
  }

  private flushAutoPlayUntilInMemory() {
    const pending = this.autoPlayPendingStep;
    this.autoPlayPendingStep = undefined;
    this.cancelAutoPlayScroll();
    this.setAutoPlayHighlights(undefined);
    const config = this.getAutoPlayConfig();
    if (pending) {
      if (pending.phase === 'MINES') {
        if (config.flagLevel !== 'NO_FLAGS') {
          for (const m of pending.mines) {
            this.game.setCellFlagged(m, true, {AUTO_PLAYING: true});
          }
        }
        this.autoPlayMoves++;
        if (pending.isChord) {
          this.game.chordAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
        } else {
          this.game.openAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
        }
        if (config.flagLevel === 'FULL_FLAGS') {
          for (const bm of this.game.getDirectBasicMines()) {
            this.game.setCellFlagged(bm, true, {AUTO_PLAYING: true});
          }
        }
      } else if (pending.phase === 'ACTION') {
        this.autoPlayMoves++;
        if (pending.isChord) {
          this.game.chordAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
        } else {
          this.game.openAutoPlayCell(pending.pos, {AUTO_PLAYING: true});
        }
        if (config.flagLevel === 'FULL_FLAGS') {
          for (const bm of this.game.getDirectBasicMines()) {
            this.game.setCellFlagged(bm, true, {AUTO_PLAYING: true});
          }
        }
      } else if (pending.phase === 'BASIC_MINES') {
        if (pending.basicMines) {
          for (const bm of pending.basicMines) {
            this.game.setCellFlagged(bm, true, {AUTO_PLAYING: true});
          }
        }
      }
      if (
        this.autoPlayMode === 'UNTIL' &&
        this.game.isStarted() &&
        !this.game.isComplete() &&
        !this.game.isExploded()
      ) {
        this.autoPlayMoves += this.game.autoPlayUntil(
          pending.targetLevel,
          config,
          {AUTO_PLAYING: true},
        );
      }
    }
    if (this.autoPlayMode === 'UNTIL') {
      this.stopAutoPlay();
    }
  }

  private stopAutoPlay(skipEncode = false) {
    const hadMode = this.autoPlayMode !== undefined;
    const wasUntil = this.autoPlayMode === 'UNTIL';
    const moves = this.autoPlayMoves;
    if (this.autoPlayTimer !== undefined) {
      clearTimeout(this.autoPlayTimer);
      this.autoPlayTimer = undefined;
    }
    this.autoPlayPendingStep = undefined;
    this.cancelAutoPlayScroll();
    this.setAutoPlayHighlights(undefined);
    this.autoPlayMode = undefined;
    this.autoPlayMoves = 0;
    if (wasUntil && this.autoPlaySpeedIndex > NORMAL_AUTO_PLAY_SPEED_INDEX) {
      this.autoPlaySpeedIndex = NORMAL_AUTO_PLAY_SPEED_INDEX;
    }
    this.bodyElement.classList.remove('auto-playing');
    if (hadMode) {
      this.syncAutoPlayControls();
      this.updateResetFace();
      if (!skipEncode && moves > 0 && this.game.isStarted()) {
        this.requestBoardEncode();
      }
    }
  }

  private updateMobileFlagModeButton() {
    const isTempDisabled = this.mobileFlagMode && !this.game.isStarted();
    this.mobileFlagModeButton.setAttribute(
      'aria-pressed',
      String(this.mobileFlagMode),
    );
    this.mobileFlagModeButton.classList.toggle('flag_disabled', isTempDisabled);
    if (!this.mobileFlagMode) {
      this.mobileFlagModeButton.textContent = '⛏️ Normal';
      this.mobileFlagModeButton.title =
        'Normal mode: tap to open, hold to flag';
    } else if (isTempDisabled) {
      this.mobileFlagModeButton.textContent = '🚩 Flag (1st: ⛏️)';
      this.mobileFlagModeButton.title =
        'Flag mode is active, but first click on a new board will open a cell';
    } else {
      this.mobileFlagModeButton.textContent = '🚩 Flag';
      this.mobileFlagModeButton.title = 'Flag mode: tap to flag, hold to open';
    }
  }

  private setMobileFlagMode(flagMode: boolean) {
    this.mobileFlagMode = flagMode;
    this.updateMobileFlagModeButton();
  }

  private setOverScroll(enabled: boolean) {
    this.overScrollElement.checked = enabled;
    this.syncOverScroll();
  }

  private syncOverScroll(resetScroll = false) {
    const el = this.minefieldScrollElement;
    const wasX = el.classList.contains('over_scroll_x');
    const wasY = el.classList.contains('over_scroll_y');
    if (
      !this.mobileControlsElement.checked ||
      !this.overScrollElement.checked
    ) {
      if (wasX || wasY) {
        const style = this.win.getComputedStyle(el);
        const padLeft = wasX ? parseFloat(style.paddingLeft) || 0 : 0;
        const padTop = wasY ? parseFloat(style.paddingTop) || 0 : 0;
        el.classList.remove('over_scroll_x', 'over_scroll_y');
        if (wasX) el.scrollLeft = Math.max(0, el.scrollLeft - padLeft);
        if (wasY) el.scrollTop = Math.max(0, el.scrollTop - padTop);
      }
      return;
    }

    const style = this.win.getComputedStyle(el);
    const oldPadLeft = wasX ? parseFloat(style.paddingLeft) || 0 : 0;
    const oldPadTop = wasY ? parseFloat(style.paddingTop) || 0 : 0;

    // Measure from .board_container (minus .header_row) rather than
    // .minefield_scroll so adding overscroll padding doesn't feed back into
    // the viewport measurement on smaller boards.
    const container = this.minefieldBoardWrapper.parentElement;
    const headerRow = this.minefieldBoardWrapper.querySelector(
      '.header_row',
    ) as HTMLElement | null;
    const availW = container ? container.clientWidth : this.win.innerWidth;
    const availH = Math.max(
      0,
      (container ? container.clientHeight : this.win.innerHeight) -
        (headerRow?.offsetHeight ?? 0),
    );
    const newPadX = Math.max(0, Math.round(availW / 2));
    const newPadY = Math.max(0, Math.round(availH / 2));

    el.style.setProperty('--overscroll-x', `${newPadX}px`);
    el.style.setProperty('--overscroll-y', `${newPadY}px`);
    el.classList.add('over_scroll_x', 'over_scroll_y');

    if (resetScroll || !wasX) {
      const contentWidth = el.scrollWidth - newPadX * 2;
      if (contentWidth > availW) {
        el.scrollLeft = resetScroll ? newPadX : el.scrollLeft + newPadX;
      } else {
        el.scrollLeft = Math.max(0, Math.round((el.scrollWidth - availW) / 2));
      }
    } else if (newPadX !== oldPadLeft) {
      el.scrollLeft += newPadX - oldPadLeft;
    }

    if (resetScroll || !wasY) {
      el.scrollTop = resetScroll ? newPadY : el.scrollTop + newPadY;
    } else if (newPadY !== oldPadTop) {
      el.scrollTop += newPadY - oldPadTop;
    }
  }

  private setBoardZoom(zoom: number) {
    const clamped = Math.round(Math.min(Math.max(zoom, 0.6), 2.5) * 100) / 100;
    this.boardZoom = clamped;
    this.mineFieldBoard.style.setProperty('--board-zoom', String(clamped));
    this.syncOverScroll();
  }

  private initBoardPinchZoom() {
    const getDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.screenX - t1.screenX, t2.screenY - t1.screenY);

    this.mineFieldBoard.addEventListener(
      'touchstart',
      e => {
        if (this.mobileControlsElement.checked && e.touches.length === 2) {
          this.startTouchPan();
          this.pinchStartDist = getDist(e.touches[0], e.touches[1]);
          this.pinchStartZoom = this.boardZoom;
        }
      },
      {passive: true},
    );
    this.mineFieldBoard.addEventListener(
      'touchmove',
      e => {
        if (
          this.mobileControlsElement.checked &&
          e.touches.length === 2 &&
          this.pinchStartDist &&
          this.pinchStartDist > 0
        ) {
          if (e.cancelable) {
            e.preventDefault();
          }
          const dist = getDist(e.touches[0], e.touches[1]);
          this.setBoardZoom(this.pinchStartZoom * (dist / this.pinchStartDist));
        }
      },
      {passive: false},
    );
    const endPinch = (e: TouchEvent) => {
      if (this.pinchStartDist !== undefined && e.touches.length < 2) {
        this.pinchStartDist = undefined;
        this.saveState();
        if (e.touches.length === 0 && !this.isScrolling) {
          this.touchPanning = false;
        }
      }
    };
    this.mineFieldBoard.addEventListener('touchend', endPinch);
    this.mineFieldBoard.addEventListener('touchcancel', endPinch);
  }

  private applyStartHint() {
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
    this.getCellElement(this.startHintPos)?.classList.add('start_hint');
  }

  private clearStartHint() {
    this.startHintPos = undefined;
    for (const elem of this.cellElements) {
      elem.classList.remove('start_hint');
    }
  }

  private clearHintOverlays() {
    for (const elem of this.cellElements) {
      elem.classList.remove('hint_safe', 'hint_mine', 'hint_wrong');
      elem.removeAttribute('data-prob');
    }
  }

  private initTooltips() {
    let activeTarget: HTMLElement | null = null;

    const hide = () => {
      clearTimeout(this.tooltipTimer);
      this.tooltipElement.hidden = true;
      activeTarget = null;
    };

    const show = (target: HTMLElement, clientX: number, clientY: number) => {
      if (this.mobileControlsBar.contains(target)) {
        hide();
        return;
      }
      const text = target.dataset['tooltip'];
      if (!text) {
        hide();
        return;
      }
      if (activeTarget !== target) {
        hide();
        activeTarget = target;
      } else {
        clearTimeout(this.tooltipTimer);
      }
      this.tooltipTimer = setTimeout(() => {
        this.tooltipElement.textContent = text;
        this.tooltipElement.hidden = false;
        const tipRect = this.tooltipElement.getBoundingClientRect();
        const left = Math.min(
          Math.max(8, clientX),
          this.win.innerWidth - tipRect.width - 8,
        );
        const top =
          clientY + 14 + tipRect.height <= this.win.innerHeight - 8
            ? clientY + 14
            : Math.max(8, clientY - tipRect.height - 10);
        this.tooltipElement.style.left = `${left}px`;
        this.tooltipElement.style.top = `${top}px`;
      }, 350);
    };

    this.win.document.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      const target = (e.target as HTMLElement | null)?.closest?.(
        '[title], [data-tooltip]',
      ) as HTMLElement | null;
      if (!target) {
        hide();
        return;
      }
      if (target.hasAttribute('title')) {
        target.dataset['tooltip'] = target.getAttribute('title') ?? '';
        target.removeAttribute('title');
      }
      show(target, e.clientX, e.clientY);
    });
    this.win.document.addEventListener('pointerout', e => {
      const related = (e.relatedTarget as HTMLElement | null)?.closest?.(
        '[title], [data-tooltip]',
      );
      if (!related) {
        hide();
      }
    });
    this.win.document.addEventListener('pointerdown', hide);
    this.win.document.addEventListener('keydown', hide);
    this.win.document.addEventListener('scroll', hide, true);
    this.win.addEventListener('blur', hide);
  }

  /** Handle an asyncronous 'encode board id' response */
  handleEncodeResponse(encodedBoardState: EncodedBoardState) {
    this.updateBoardId(encodedBoardState);
  }

  private requestBoardEncode(attributes?: Record<string, unknown>) {
    if (attributes?.['DECODING'] || attributes?.['EXPOSING']) {
      return;
    }
    if (attributes?.['AUTO_PLAYING']) {
      return;
    }
    this.boardIdWorker.requestEncode(this.game.getBoardState());
  }

  private updateMinesRemaining() {
    this.minesRemainingDisplay.setValue(this.game.getMinesRemaining());
  }
  private updateBoardStats() {
    const stats = this.game.getBoardStats();
    if (!stats) {
      this.boardStatsElement.textContent = '';
      return;
    }
    const parts: string[] = [];
    if (stats.difficultyScore !== undefined) {
      parts.push(`Difficulty: ${stats.difficultyScore.toFixed(2)}`);
    }
    parts.push(`3BV: ${stats.bbbv}`);
    if (stats.huntStats) {
      const {attempts, durationMs} = stats.huntStats;
      const elapsedSec = Math.max(durationMs / 1000, 0.001);
      const rate = Math.round(attempts / elapsedSec);
      parts.push(
        `Scanned ${attempts} boards in ${elapsedSec.toFixed(1)}s (${rate}/s)`,
      );
    }
    this.boardStatsElement.textContent = parts.join(' · ');
  }
  private isPaused() {
    return this.bodyElement.classList.contains('paused');
  }

  private togglePause() {
    if (this.isPaused()) {
      this.resumeGame();
    } else {
      this.pauseGame();
    }
  }

  private pauseGame() {
    this.stopAutoPlay();
    if (
      this.game.isStarted() &&
      !this.game.isComplete() &&
      !this.game.isExploded()
    ) {
      this.pausedByOverlay = false;
      this.bodyElement.classList.add('paused');
      this.syncResetEmojiAnimation();
      this.game.pause();
      this.clearHintOverlays();
      this.requestBoardEncode();
    }
  }

  private resumeGame() {
    this.pausedByOverlay = false;
    if (this.bodyElement.classList.contains('paused')) {
      this.pausedByOverlay = false;
      this.bodyElement.classList.remove('paused');
      this.syncResetEmojiAnimation();
      this.game.resume();
      this.syncMobileHintOverlays();
      this.requestBoardEncode();
    }
  }

  private updateTimer() {
    this.timerDisplay.setValue(this.game.getTimeElapsed() / 1000);
  }

  private clearHuntState() {
    clearTimeout(this.huntUiTimer);
    this.huntUiTimer = undefined;
    this.bodyElement.classList.remove('hunting', 'hunting-ui');
    this.huntThoughtBubbleElement.hidden = true;
    this.huntBubbleMainElement.textContent = '';
    this.huntBubbleBestElement.hidden = true;
    this.stopHuntElement.hidden = true;
  }

  private processClick(pos: Position, allowChord = false, allowOpen = true) {
    this.stopAutoPlay();
    this.setActiveCell(this.getCellElement(pos));
    const cell = this.game.getCellState(pos);
    if (cell.isOpened && allowChord) {
      this.game.chordCell(pos);
    } else if (!cell.isFlagged && allowOpen) {
      this.huntStartedAt = Date.now();
      this.huntBubbleMainElement.textContent = '';
      this.huntBubbleBestElement.hidden = true;
      this.bodyElement.classList.add('hunting');
      clearTimeout(this.huntUiTimer);
      this.huntUiTimer = setTimeout(() => {
        this.huntUiTimer = undefined;
        if (!this.bodyElement.classList.contains('hunting')) return;
        this.bodyElement.classList.add('hunting-ui');
        this.syncResetEmojiAnimation();
        if (!this.huntBubbleMainElement.textContent) {
          this.huntBubbleMainElement.textContent = 'Searching...';
        }
        this.huntThoughtBubbleElement.hidden = false;
        this.stopHuntElement.hidden = false;
      }, 100);
      void Promise.resolve(this.game.openCell(pos))
        .catch(err => {
          if (!(err instanceof Error && err.message === 'Hunt cancelled')) {
            this.logError(err);
          }
        })
        .finally(() => {
          this.clearHuntState();
          this.syncResetEmojiAnimation();
          this.updateBoardStats();
        });
    }
  }

  private setPracticeMode(level: number | undefined) {
    this.activePracticeLevel = level;
    if (level !== undefined && this.lastPracticeLevel !== level) {
      this.lastPracticeLevel = level;
      this.saveState();
    }
    this.bodyElement.classList.toggle('practice-mode', level !== undefined);
    const levelLabel =
      level !== undefined ? PRACTICE_LEVEL_LABELS[level] : undefined;
    this.practiceBadgeLevel.textContent = levelLabel ? `: ${levelLabel}` : '';
    const inPractice = level !== undefined;
    this.practiceToggleButton.setAttribute('aria-pressed', String(inPractice));
    const toggleTitle = inPractice
      ? 'Exit Practice Mode'
      : `Enter Practice Mode (${PRACTICE_LEVEL_LABELS[this.lastPracticeLevel] ?? 'Pair'})`;
    this.practiceToggleButton.title = toggleTitle;
    this.practiceToggleButton.setAttribute('aria-label', toggleTitle);
    if (!inPractice) {
      this.practiceConfigMenu.close(false);
    }
    for (const btn of this.practiceLevelButtons) {
      const btnLevel = Number(btn.dataset['practiceLevel']);
      const isActive = level !== undefined && btnLevel === level;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
    this.practiceConfigMenu.ensureState();
    this.boardConfigMenu.ensureState();
    this.syncEffectiveFateMode();
    this.syncResetEmojiAnimation();
  }

  private startPracticeGame(targetLevel: number, retriesLeft = 5) {
    const width = PRACTICE_WIDTH;
    const height = PRACTICE_HEIGHT;
    const mines = PRACTICE_MINES;
    const levelRules: Record<number, DifficultyLevelRule> = {};
    if (targetLevel === 1) {
      // Basic-only: prohibit Pair and all higher levels.
      for (let lvl = 2; lvl <= 8; lvl++) {
        levelRules[lvl] = 'PROHIBITED';
      }
    } else {
      levelRules[targetLevel] = 'REQUIRED';
      // Prohibit all other advanced levels (3..8) so play stays strictly within
      // Basic, Pair, and targetLevel.
      for (let lvl = 3; lvl <= 8; lvl++) {
        if (lvl === targetLevel) continue;
        levelRules[lvl] = 'PROHIBITED';
      }
    }
    const boardCriteria: BoardCriteriaConfig = {
      noGuess: true,
      minDifficulty: 0,
      maxDifficulty: MAX_DIFFICULTY_SCORE,
      levelRules,
    };
    this.stopAutoPlay(true);
    this.setPracticeMode(targetLevel);
    this.pausedByOverlay = false;
    this.bodyElement.classList.remove('paused');
    this.huntWorker.cancelPending();
    this.clearHuntState();
    this.syncAutoPlayDefaultForNewGame(boardCriteria.levelRules);
    this.game.reset({
      width,
      height,
      mines,
      initialClick: OpeningRestrictions.ZERO,
      boardCriteria,
    });

    const startPos: Position = {
      x: Math.floor(width / 2),
      y: Math.floor(height / 2),
    };
    this.huntStartedAt = Date.now();
    this.huntBubbleMainElement.textContent = '';
    this.huntBubbleBestElement.hidden = true;
    this.bodyElement.classList.add('hunting');
    clearTimeout(this.huntUiTimer);
    this.huntUiTimer = setTimeout(() => {
      this.huntUiTimer = undefined;
      if (!this.bodyElement.classList.contains('hunting')) return;
      this.bodyElement.classList.add('hunting-ui');
      this.syncResetEmojiAnimation();
      if (!this.huntBubbleMainElement.textContent) {
        this.huntBubbleMainElement.textContent = 'Searching...';
      }
      this.huntThoughtBubbleElement.hidden = false;
      this.stopHuntElement.hidden = false;
    }, 100);
    // Keep hunting UI active across retry recursion so finally() doesn't tear it down early.
    let retrying = false;
    void Promise.resolve(this.game.openCell(startPos))
      .then(() => {
        if (
          this.game.isStarted() &&
          !this.game.isComplete() &&
          !this.game.isExploded()
        ) {
          if (targetLevel > 1) {
            if (
              !this.game.verifyPracticeLevel(targetLevel) &&
              retriesLeft > 0
            ) {
              retrying = true;
              this.startPracticeGame(targetLevel, retriesLeft - 1);
              return;
            }
            const adv = this.game.advanceToLevelWithBasicFlags(targetLevel);
            if (
              (!adv.reachedTarget || adv.nextHintLevel !== targetLevel) &&
              retriesLeft > 0
            ) {
              retrying = true;
              this.startPracticeGame(targetLevel, retriesLeft - 1);
              return;
            }
          }
          this.requestBoardEncode();
          this.updateResetFace();
        }
      })
      .catch(err => {
        if (!(err instanceof Error && err.message === 'Hunt cancelled')) {
          this.logError(err);
        }
      })
      .finally(() => {
        if (retrying) return;
        this.clearHuntState();
        this.syncResetEmojiAnimation();
        this.updateBoardStats();
        this.syncOverScroll();
      });
  }

  private processFlag(pos: Position) {
    this.stopAutoPlay();
    this.setActiveCell(this.getCellElement(pos));
    const cell = this.game.getCellState(pos);
    if (cell.isOpened && this.allowFlagChordElement.checked) {
      this.game.chordCell(pos);
    } else {
      this.game.setCellFlagged(pos, !cell.isFlagged);
    }
  }

  private initBoardIdWorker() {
    const boardIdWorker = new BoardIdWorker();

    this.win.addEventListener('popstate', () => {
      this.stopAutoPlay(true);
      const url = new URL(location.href);
      const boardId = url.searchParams.get('board_id');
      const viewState = url.searchParams.get('view_state') ?? undefined;
      const view = url.searchParams.get('view') ?? undefined;
      this.startHintPos = parseStartParam(url.searchParams.get('start'));
      const practiceLevel = parsePracticeParam(
        url.searchParams.get('practice'),
      );
      if (boardId) {
        this.setPracticeMode(practiceLevel);
        boardIdWorker.requestDecode({boardId, viewState});
      } else if (view) {
        this.setPracticeMode(practiceLevel);
        try {
          this.game.applyViewBoardState(decodeView(view), {DECODING: true});
          this.bodyElement.classList.toggle(
            'in_progress',
            this.game.isStarted(),
          );
          this.bodyElement.classList.toggle('complete', this.game.isComplete());
          this.bodyElement.classList.toggle('explode', this.game.isExploded());
          this.bodyElement.classList.remove('fate-failed', 'paused');
          this.updateMinesRemaining();
          this.updateTimer();
          this.updateBoardStats();
          this.syncOverScroll();
          this.updateResetFace();
          this.syncMobileHintOverlays();
        } catch (e) {
          console.error('Failed to load view from URL:', e);
          this.rebuildMineField();
        }
      } else if (practiceLevel !== undefined) {
        this.startPracticeGame(practiceLevel);
      } else {
        this.rebuildMineField();
      }
    });

    boardIdWorker.addDecodeListener({
      handleDecodeResponse: state => {
        this.game.applyBoardState(state, {DECODING: true});
        const timingParam = new URL(location.href).searchParams.get('timing');
        const decodedTiming = decodeTiming(timingParam ?? undefined);
        if (decodedTiming) {
          this.game.setTiming(
            decodedTiming.accumulatedElapsedTime,
            decodedTiming.startTime,
          );
        }
        this.bodyElement.classList.toggle('in_progress', this.game.isStarted());
        this.bodyElement.classList.toggle('complete', this.game.isComplete());
        this.bodyElement.classList.toggle('explode', this.game.isExploded());
        const isPausedState =
          decodedTiming !== undefined &&
          decodedTiming.startTime === undefined &&
          this.game.isStarted() &&
          !this.game.isComplete() &&
          !this.game.isExploded();
        this.bodyElement.classList.toggle('paused', isPausedState);
        this.bodyElement.classList.remove('fate-failed');
        this.updateMinesRemaining();
        this.updateTimer();
        this.updateBoardStats();
        this.syncOverScroll();
        if (!this.game.isStarted()) {
          this.applyStartHint();
        } else {
          this.clearStartHint();
        }
        this.updateResetFace();
        this.syncMobileHintOverlays();
      },
    });
    boardIdWorker.addEncodeListener(this);
    return boardIdWorker;
  }

  private logError(e: unknown) {
    console.log(e);
    const message = e instanceof Error ? e.message : JSON.stringify(e);
    this.debugElement.textContent += message + '\n';
  }
}

function hide(menu: HTMLElement) {
  menu.classList.remove('active');
  if (menu.contains(document.activeElement)) {
    (document.activeElement as HTMLElement).blur();
  }
}

function show(menu: HTMLElement) {
  menu.classList.add('active');
}

function isVisible(element: HTMLElement) {
  return element.classList.contains('active');
}

function getPosition(cell: unknown): Position | null {
  if (cell instanceof HTMLElement) {
    const xVal = cell.getAttribute('x');
    const yVal = cell.getAttribute('y');
    if (xVal && yVal && /^[0-9]+$/.test(xVal) && /^[0-9]+$/.test(yVal)) {
      return {x: parseInt(xVal), y: parseInt(yVal)};
    } else {
      // try parent
      return getPosition(cell.parentElement);
    }
  }
  return null;
}

type HintModifierKey = 'Shift' | 'Control' | 'Alt' | 'Meta';

interface HintsConfig {
  singleHintEnabled: boolean;
  inferencesEnabled: boolean;
  probabilitiesEnabled: boolean;
  autoFlagEnabled?: boolean;
  hintFaceEnabled?: boolean;
}

interface ConfigState {
  colorPalette?: 'SYSTEM' | 'LIGHT' | 'DARK';
  fateMode?: FateMode;
  width?: number;
  height?: number;
  mineCount?: number;
  initialClick?: OpeningRestrictions;
  allowUndo?: boolean;
  singleClickChord?: boolean;
  allowFlagChord?: boolean;
  openOnPress?: boolean;
  overScroll?: boolean;
  mobileControls?: boolean;
  mobileSide?: 'LEFT' | 'RIGHT';
  mobileLongPressMs?: number;
  boardZoom?: number;
  lastPracticeLevel?: number;
  multiWorkerHunt?: boolean;
  emojiAnimations?: boolean;
  autoPlayEnabled?: boolean;
  autoPlayDelayMs?: number;
  autoPlayChordStrategy?: AutoPlayChordStrategy;
  autoPlayIncludeMines?: boolean;
  autoPlayFlagLevel?: AutoPlayFlagLevel;
  hints?: HintsConfig;
  boardCriteria?: BoardCriteriaConfig;
}

class DigitalDisplay {
  constructor(private readonly cells: HTMLElement[]) {}

  setValue(val: number | string): boolean {
    function leftPad(v: string, len: number, c: string): string {
      return (
        new Array<string>(Math.max(len - v.length, 0)).fill(c).join('') + v
      );
    }
    if (typeof val === 'number') {
      // truncate and left pad with zeros
      val = Math.trunc(val);
      let neg = '';
      if (val < 0) {
        neg = '-';
        val = -val;
      }
      if (val >= 10 ** (this.cells.length - neg.length)) {
        val = neg + leftPad('', this.cells.length - neg.length, '9');
      } else {
        val = leftPad(neg + val.toString(), this.cells.length, '0');
      }
    } else {
      // string
      if (val.length < this.cells.length) {
        val = leftPad(val, this.cells.length, ' ');
      } else {
        val = val.substring(0, this.cells.length);
      }
    }
    let changed = false;
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i].innerText !== val[i]) {
        changed = true;
        this.cells[i].innerText = val[i];
      }
    }
    return changed;
  }
}

function isMenuItemVisible(el: HTMLElement | null | undefined): boolean {
  if (!el) {
    return false;
  }
  if ((el as HTMLInputElement).disabled) {
    return false;
  }
  if (el.hidden || el.closest?.('[hidden]')) {
    return false;
  }
  const foldBody = el.closest?.('.settings_fold_body, .advanced_criteria_body');
  if (foldBody) {
    const foldSection = foldBody.closest(
      '.settings_fold_section, .advanced_criteria_section',
    );
    if (foldSection && !foldSection.classList.contains('expanded')) {
      return false;
    }
  }
  return true;
}

class Menu {
  private onToggle?: (keyboard: boolean) => void;
  private onClose?: () => void;

  constructor(
    private readonly menu: HTMLElement,
    private readonly menuButton: HTMLButtonElement,
    private readonly menuGroups: HTMLElement[][],
  ) {
    this.menu.addEventListener('keydown', e => this.handleKeyEvent(e));
    this.menuButton.addEventListener('keydown', e => {
      if (this.isOpen() && e.key === 'Escape') {
        this.close();
        this.menuButton.focus();
        e.preventDefault();
        e.stopPropagation();
      }
    });
    this.menu.addEventListener('change', () => {
      if (this.isOpen()) {
        this.ensureState();
      }
    });
    this.menuButton.addEventListener('click', e => {
      if (e.defaultPrevented) return;
      if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
      if (this.onToggle) {
        this.onToggle(false);
      } else if (this.isOpen()) {
        this.close();
      } else {
        this.open(false);
      }
    });
  }

  setOnToggle(callback: (keyboard: boolean) => void) {
    this.onToggle = callback;
  }

  setOnClose(callback: () => void) {
    this.onClose = callback;
  }

  isOpen(): boolean {
    return isVisible(this.menu);
  }

  open(focusFirst = false) {
    if (this.isOpen()) return;
    show(this.menu);
    this.ensureState();
    if (focusFirst) {
      const first = this.menu.querySelector(
        '.menu_content [tabindex="0"]',
      ) as HTMLElement | null;
      first?.focus();
    }
  }

  close(notify = true) {
    if (!this.isOpen()) return;
    hide(this.menu);
    this.ensureState();
    if (notify) {
      this.onClose?.();
    }
  }

  private getTabbableElements(): HTMLElement[] {
    const list: HTMLElement[] = [this.menuButton];
    for (const group of this.menuGroups) {
      for (const item of group) {
        if (isMenuItemVisible(item)) {
          list.push(item);
        }
      }
    }
    return list;
  }

  private handleKeyEvent(e: KeyboardEvent) {
    if (!this.isOpen() || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      this.close();
      this.menuButton.focus();
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (e.key === 'Tab') {
      const tabbable = this.getTabbableElements();
      const current = (this.menu.ownerDocument.activeElement ??
        e.target) as HTMLElement;
      let currentIndex = tabbable.indexOf(current);
      if (currentIndex === -1) {
        currentIndex = tabbable.findIndex(el => el.contains(current));
      }

      if (currentIndex !== -1) {
        if (e.shiftKey) {
          if (currentIndex > 0) {
            tabbable[currentIndex - 1].focus();
            e.preventDefault();
          } else {
            this.close();
          }
        } else {
          if (currentIndex < tabbable.length - 1) {
            tabbable[currentIndex + 1].focus();
            e.preventDefault();
          } else {
            this.close();
          }
        }
      }
    }
  }

  ensureState() {
    this.menuButton.tabIndex = 0;
    const allItems = this.menuGroups.flatMap(g => g);
    if (!this.isOpen()) {
      allItems.forEach(e => {
        if (e) e.tabIndex = -1;
      });
      return;
    }

    for (const group of this.menuGroups) {
      for (const item of group) {
        if (item) {
          item.tabIndex = isMenuItemVisible(item) ? 0 : -1;
        }
      }
    }
  }
}

function getDocumentElements(win: Window) {
  const bodyElement = win.document.getElementsByTagName(
    'body',
  )[0] as HTMLBodyElement;
  const menuBackdrop = win.document.getElementById(
    'menu_backdrop',
  ) as HTMLElement;
  const boardMenu = win.document.getElementById('board_menu') as HTMLElement;
  const boardMenuPulldown = win.document.getElementById(
    'board_menu_pulldown',
  ) as HTMLButtonElement;
  const settingsMenuElement = win.document.getElementById(
    'settings_menu',
  ) as HTMLElement;
  const settingsMenuPulldown = win.document.getElementById(
    'settings_menu_pulldown',
  ) as HTMLButtonElement;

  const widthElement = win.document.getElementById('width') as HTMLInputElement;
  const heightElement = win.document.getElementById(
    'height',
  ) as HTMLInputElement;
  const mineCountElement = win.document.getElementById(
    'mines',
  ) as HTMLInputElement;
  const expertPreset = window.document.getElementById(
    'expert_preset',
  ) as HTMLButtonElement;
  const intermediatePreset = window.document.getElementById(
    'intermediate_preset',
  ) as HTMLButtonElement;
  const beginnerPreset = window.document.getElementById(
    'beginner_preset',
  ) as HTMLButtonElement;
  const systemColor = window.document.getElementById(
    'system_color',
  ) as HTMLInputElement;
  const lightColor = window.document.getElementById(
    'light_color',
  ) as HTMLInputElement;
  const darkColor = window.document.getElementById(
    'dark_color',
  ) as HTMLInputElement;
  const heavenFate = window.document.getElementById(
    'heaven_fate',
  ) as HTMLInputElement;
  const normalFate = window.document.getElementById(
    'normal_fate',
  ) as HTMLInputElement;
  const hellFate = window.document.getElementById(
    'hell_fate',
  ) as HTMLInputElement;
  const noMineElement = window.document.getElementById(
    'no_mine',
  ) as HTMLInputElement;
  const openAreaElement = window.document.getElementById(
    'open_area',
  ) as HTMLInputElement;
  const minePossibleElement = window.document.getElementById(
    'mine_possible',
  ) as HTMLInputElement;
  const allowUndoElement = window.document.getElementById(
    'allow_undo',
  ) as HTMLInputElement;
  const singleClickChordElement = window.document.getElementById(
    'single_click_chord',
  ) as HTMLInputElement;
  const allowFlagChordElement = window.document.getElementById(
    'allow_flag_chord',
  ) as HTMLInputElement;
  const openOnPressElement = window.document.getElementById(
    'open_on_press',
  ) as HTMLInputElement;
  const overScrollElement = window.document.getElementById(
    'over_scroll',
  ) as HTMLInputElement;
  const mobileControlsElement = window.document.getElementById(
    'mobile_controls',
  ) as HTMLInputElement;
  const mobileSideLeft = window.document.getElementById(
    'mobile_side_left',
  ) as HTMLInputElement;
  const mobileSideRight = window.document.getElementById(
    'mobile_side_right',
  ) as HTMLInputElement;
  const mobileLongPressMsElement = window.document.getElementById(
    'mobile_long_press_ms',
  ) as HTMLInputElement;
  const mobileControlsBar = window.document.getElementById(
    'mobile_controls_bar',
  ) as HTMLElement;
  const mobileFlagModeButton = window.document.getElementById(
    'mobile_flag_mode',
  ) as HTMLButtonElement;
  const mobileHintToggleButton = window.document.getElementById(
    'mobile_hint_toggle',
  ) as HTMLButtonElement;
  const mobileZoomOutButton = window.document.getElementById(
    'mobile_zoom_out',
  ) as HTMLButtonElement;
  const mobileZoomInButton = window.document.getElementById(
    'mobile_zoom_in',
  ) as HTMLButtonElement;
  const enableSingleHintElement = window.document.getElementById(
    'enable_single_hint',
  ) as HTMLInputElement;
  const enableInferencesElement = window.document.getElementById(
    'enable_inferences',
  ) as HTMLInputElement;
  const enableProbabilitiesElement = window.document.getElementById(
    'enable_probabilities',
  ) as HTMLInputElement;
  const enableAutoFlagElement = window.document.getElementById(
    'enable_auto_flag',
  ) as HTMLInputElement;
  const enableHintFaceElement = window.document.getElementById(
    'enable_hint_face',
  ) as HTMLInputElement;
  const enableEmojiAnimationsElement = window.document.getElementById(
    'enable_emoji_animations',
  ) as HTMLInputElement;
  const enableAutoPlayElement = window.document.getElementById(
    'enable_auto_play',
  ) as HTMLInputElement;
  const autoPlayDelayMsElement = window.document.getElementById(
    'auto_play_delay_ms',
  ) as HTMLInputElement;
  const autoPlayChordStrategySelect = window.document.getElementById(
    'auto_play_chord_strategy',
  ) as HTMLSelectElement;
  const autoPlayIncludeMinesElement = window.document.getElementById(
    'auto_play_include_mines',
  ) as HTMLInputElement;
  const autoPlayFlagLevelSelect = window.document.getElementById(
    'auto_play_flag_level',
  ) as HTMLSelectElement;
  const autoPlayBar = window.document.getElementById(
    'auto_play_bar',
  ) as HTMLElement;
  const autoPlayNextButton = window.document.getElementById(
    'auto_play_next',
  ) as HTMLButtonElement;
  const autoPlaySpeedGroup = window.document.getElementById(
    'auto_play_speed',
  ) as HTMLElement;
  const autoPlaySlowerButton = window.document.getElementById(
    'auto_play_slower',
  ) as HTMLButtonElement;
  const autoPlaySpeedResetButton = window.document.getElementById(
    'auto_play_speed_reset',
  ) as HTMLButtonElement;
  const autoPlayFasterButton = window.document.getElementById(
    'auto_play_faster',
  ) as HTMLButtonElement;
  const autoPlayUntilButton = window.document.getElementById(
    'auto_play_until',
  ) as HTMLButtonElement;
  const autoPlayLevelSelect = window.document.getElementById(
    'auto_play_level',
  ) as HTMLSelectElement;
  const menuHelpButton = window.document.getElementById(
    'menu_help_button',
  ) as HTMLButtonElement;
  const pauseButton = window.document.getElementById(
    'pause_button',
  ) as HTMLButtonElement;
  const helpButton = window.document.getElementById(
    'help_button',
  ) as HTMLButtonElement;
  const helpDialog = window.document.getElementById(
    'help_dialog',
  ) as HTMLDialogElement;
  const helpCloseButton = window.document.getElementById(
    'help_close_button',
  ) as HTMLButtonElement;
  const shareButton = window.document.getElementById(
    'share_button',
  ) as HTMLButtonElement;
  const shareMenu = window.document.getElementById('share_menu') as HTMLElement;
  const shareBoardCopy = window.document.getElementById(
    'share_board_copy',
  ) as HTMLButtonElement;
  const shareStateCopy = window.document.getElementById(
    'share_state_copy',
  ) as HTMLButtonElement;
  const shareViewCopy = window.document.getElementById(
    'share_view_copy',
  ) as HTMLButtonElement;

  const mineFieldBoard = win.document.getElementById(
    'minefield',
  ) as HTMLElement;
  const minefieldScrollElement =
    (mineFieldBoard.closest('.minefield_scroll') as HTMLElement | null) ??
    (mineFieldBoard.parentElement as HTMLElement);
  const minefieldBoardWrapper = win.document.getElementById(
    'minefield_board',
  ) as HTMLElement;

  const resetButton = win.document.getElementById('reset') as HTMLElement;
  const minesRemainingElements = [1, 2, 3].map(i =>
    win.document.getElementById('mines_remaining_' + i),
  ) as HTMLElement[];

  const timerElements = [1, 2, 3].map(i =>
    win.document.getElementById('timer_' + i),
  ) as HTMLElement[];
  const debugElement = win.document.getElementById(
    'debug_element',
  ) as HTMLElement;
  const noGuessElement = win.document.getElementById(
    'no_guess',
  ) as HTMLInputElement;
  const multiWorkerHuntElement = win.document.getElementById(
    'multi_worker_hunt',
  ) as HTMLInputElement;
  const difficultyMinElement = win.document.getElementById(
    'difficulty_min',
  ) as HTMLInputElement;
  const difficultyMaxElement = win.document.getElementById(
    'difficulty_max',
  ) as HTMLInputElement;
  const difficultyScoreRange = win.document.getElementById(
    'difficulty_score_range',
  ) as HTMLElement;
  const difficultyScoreValue = win.document.getElementById(
    'difficulty_score_value',
  ) as HTMLElement;
  const bbbvMinElement = win.document.getElementById(
    'bbbv_min',
  ) as HTMLInputElement;
  const bbbvMaxElement = win.document.getElementById(
    'bbbv_max',
  ) as HTMLInputElement;
  const bbbvRange = win.document.getElementById('bbbv_range') as HTMLElement;
  const bbbvValue = win.document.getElementById('bbbv_value') as HTMLElement;
  const wrBbbvElement = win.document.getElementById(
    'wr_bbbv',
  ) as HTMLInputElement;
  const wrBbbvLabel = win.document.getElementById(
    'wr_bbbv_label',
  ) as HTMLElement;
  const advancedCriteriaSection = win.document.getElementById(
    'advanced_criteria_section',
  ) as HTMLElement;
  const advancedCriteriaToggle = win.document.getElementById(
    'advanced_criteria_toggle',
  ) as HTMLButtonElement;
  const difficultyLevelsSummary = win.document.getElementById(
    'difficulty_levels_summary',
  ) as HTMLElement;
  const difficultyLevelElements = Array.from(
    win.document.querySelectorAll<HTMLSelectElement>(
      '.difficulty_level_row select',
    ),
  );
  const huntEstimateElement = win.document.getElementById(
    'hunt_estimate',
  ) as HTMLElement;
  const resetCriteriaElement = win.document.getElementById(
    'reset_criteria',
  ) as HTMLButtonElement;
  const practiceToggleButton = win.document.getElementById(
    'practice_toggle_button',
  ) as HTMLButtonElement;
  const practiceMenu = win.document.getElementById(
    'practice_menu',
  ) as HTMLElement;
  const practiceLevelButtons = Array.from(
    practiceMenu.querySelectorAll<HTMLButtonElement>('.practice_level_btn'),
  );
  const practiceExitButton = win.document.getElementById(
    'practice_exit',
  ) as HTMLButtonElement;
  const boardPracticeExitButton = win.document.getElementById(
    'board_practice_exit',
  ) as HTMLButtonElement;
  const practiceModeBadge = win.document.getElementById(
    'practice_mode_badge',
  ) as HTMLButtonElement;
  const practiceBadgeLevel = win.document.getElementById(
    'practice_badge_level',
  ) as HTMLElement;
  const boardStatsElement = win.document.getElementById(
    'board_stats',
  ) as HTMLElement;
  const huntThoughtBubbleElement = win.document.getElementById(
    'hunt_thought_bubble',
  ) as HTMLElement;
  const huntBubbleMainElement = win.document.getElementById(
    'hunt_bubble_main',
  ) as HTMLElement;
  const huntBubbleBestElement = win.document.getElementById(
    'hunt_bubble_best',
  ) as HTMLElement;
  const stopHuntElement = win.document.getElementById(
    'stop_hunt',
  ) as HTMLButtonElement;

  const playStyleSection = win.document.getElementById(
    'play_style_section',
  ) as HTMLElement;
  const playStyleToggle = win.document.getElementById(
    'play_style_toggle',
  ) as HTMLButtonElement;
  const touchControlsSection = win.document.getElementById(
    'touch_controls_section',
  ) as HTMLElement;
  const touchControlsToggle = win.document.getElementById(
    'touch_controls_toggle',
  ) as HTMLButtonElement;
  const hintsSection = win.document.getElementById(
    'hints_section',
  ) as HTMLElement;
  const hintsToggle = win.document.getElementById(
    'hints_toggle',
  ) as HTMLButtonElement;
  const autoPlaySection = win.document.getElementById(
    'auto_play_section',
  ) as HTMLElement;
  const autoPlayToggle = win.document.getElementById(
    'auto_play_toggle',
  ) as HTMLButtonElement;
  const emojiSection = win.document.getElementById(
    'emoji_section',
  ) as HTMLElement;
  const emojiToggle = win.document.getElementById(
    'emoji_toggle',
  ) as HTMLButtonElement;

  const boardConfigMenu = new Menu(boardMenu, boardMenuPulldown, [
    [boardPracticeExitButton],
    [expertPreset, intermediatePreset, beginnerPreset],
    [widthElement, heightElement, mineCountElement],
    [noMineElement, openAreaElement, minePossibleElement],
    [noGuessElement],
    [difficultyMinElement, difficultyMaxElement],
    [advancedCriteriaToggle],
    [multiWorkerHuntElement],
    [wrBbbvElement],
    [bbbvMinElement, bbbvMaxElement],
    ...difficultyLevelElements.map(el => [el]),
    [resetCriteriaElement],
  ]);

  const practiceConfigMenu = new Menu(practiceMenu, practiceModeBadge, [
    practiceLevelButtons,
    [practiceExitButton],
  ]);

  const settingsMenu = new Menu(settingsMenuElement, settingsMenuPulldown, [
    [systemColor, lightColor, darkColor],
    [heavenFate, normalFate, hellFate],
    [playStyleToggle],
    [allowUndoElement],
    [singleClickChordElement],
    [allowFlagChordElement],
    [openOnPressElement],
    [touchControlsToggle],
    [mobileControlsElement],
    [mobileSideLeft, mobileSideRight],
    [mobileLongPressMsElement],
    [overScrollElement],
    [hintsToggle],
    [enableSingleHintElement],
    [enableInferencesElement],
    [enableProbabilitiesElement],
    [enableAutoFlagElement],
    [autoPlayToggle],
    [enableAutoPlayElement],
    [autoPlayDelayMsElement],
    [autoPlayChordStrategySelect],
    [autoPlayIncludeMinesElement],
    [autoPlayFlagLevelSelect],
    [emojiToggle],
    [enableHintFaceElement],
    [enableEmojiAnimationsElement],
    [menuHelpButton],
  ]);

  return {
    bodyElement,
    menuBackdrop,
    boardMenu,
    boardMenuPulldown,
    settingsMenuElement,
    settingsMenuPulldown,
    boardConfigMenu,
    settingsMenu,
    widthElement,
    heightElement,
    mineCountElement,
    noGuessElement,
    multiWorkerHuntElement,
    difficultyMinElement,
    difficultyMaxElement,
    difficultyScoreRange,
    difficultyScoreValue,
    bbbvMinElement,
    bbbvMaxElement,
    bbbvRange,
    bbbvValue,
    wrBbbvElement,
    wrBbbvLabel,
    advancedCriteriaSection,
    advancedCriteriaToggle,
    difficultyLevelsSummary,
    difficultyLevelElements,
    huntEstimateElement,
    resetCriteriaElement,
    practiceToggleButton,
    practiceMenu,
    practiceConfigMenu,
    practiceLevelButtons,
    practiceExitButton,
    boardPracticeExitButton,
    practiceModeBadge,
    practiceBadgeLevel,
    boardStatsElement,
    huntThoughtBubbleElement,
    huntBubbleMainElement,
    huntBubbleBestElement,
    stopHuntElement,
    playStyleSection,
    playStyleToggle,
    touchControlsSection,
    touchControlsToggle,
    hintsSection,
    hintsToggle,
    autoPlaySection,
    autoPlayToggle,
    emojiSection,
    emojiToggle,
    expertPreset,
    intermediatePreset,
    beginnerPreset,
    systemColor,
    lightColor,
    darkColor,
    heavenFate,
    normalFate,
    hellFate,
    noMineElement,
    openAreaElement,
    minePossibleElement,
    allowUndoElement,
    singleClickChordElement,
    allowFlagChordElement,
    openOnPressElement,
    overScrollElement,
    mobileControlsElement,
    mobileSideLeft,
    mobileSideRight,
    mobileLongPressMsElement,
    mobileControlsBar,
    mobileFlagModeButton,
    mobileHintToggleButton,
    mobileZoomOutButton,
    mobileZoomInButton,
    enableSingleHintElement,
    enableInferencesElement,
    enableProbabilitiesElement,
    enableAutoFlagElement,
    enableHintFaceElement,
    enableEmojiAnimationsElement,
    enableAutoPlayElement,
    autoPlayDelayMsElement,
    autoPlayChordStrategySelect,
    autoPlayIncludeMinesElement,
    autoPlayFlagLevelSelect,
    autoPlayBar,
    autoPlayNextButton,
    autoPlaySpeedGroup,
    autoPlaySlowerButton,
    autoPlaySpeedResetButton,
    autoPlayFasterButton,
    autoPlayUntilButton,
    autoPlayLevelSelect,
    menuHelpButton,
    pauseButton,
    helpButton,
    helpDialog,
    helpCloseButton,
    shareButton,
    shareMenu,
    shareBoardCopy,
    shareStateCopy,
    shareViewCopy,
    mineFieldBoard,
    minefieldScrollElement,
    minefieldBoardWrapper,
    resetButton,
    minesRemainingElements,
    timerElements,
    debugElement,
  };
}
