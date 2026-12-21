import initWasm from 'minesweeper_solver_wasm';
import {
  AutoPlayChordStrategy,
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
  ViewCell,
} from '../minesweeper/minesweeper_storage.js';
import {EmojiController, ResetEmojiState} from './emoji_controller.js';
import {
  AutoPlayController,
  DEFAULT_AUTO_PLAY_DELAY_MS,
} from './auto_play_controller.js';
import {InputPanController} from './input_pan_controller.js';
import {
  PRACTICE_LEVEL_LABELS,
  buildBoardUrl,
  buildShareUrl,
  parsePracticeParam,
  parseStartParam,
} from './url_share_controller.js';
import {Menu, hide, isVisible, show} from './menu.js';

const PRACTICE_WIDTH = 12;
const PRACTICE_HEIGHT = 12;
const PRACTICE_MINES = 30;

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
  private readonly menuBackdrop: HTMLElement;
  private readonly boardMenu: HTMLElement;
  private readonly practiceMenu: HTMLElement;
  private readonly settingsMenuElement: HTMLElement;
  private readonly shareMenu: HTMLElement;
  private readonly shareBoardCopy: HTMLButtonElement;
  private readonly shareStateCopy: HTMLButtonElement;
  private readonly shareViewCopy: HTMLButtonElement;
  private readonly emojiController: EmojiController;
  private readonly autoPlay: AutoPlayController;
  private readonly inputPan: InputPanController;

  // handler state
  private cellMouseDownButtons = 0;
  private cellMouseReleasedButtons = 0;
  private suppressNextCellMouseUp = false;
  private mobileFlagMode = false;
  private mobileHintsActive = false;
  private boardZoom = 1;
  private activePracticeLevel?: number;
  private lastPracticeLevel = 2;
  private startHintPos?: Position;
  private previousActiveCell?: HTMLButtonElement;
  private pausedByOverlay = false;
  private fateMode: FateMode = 'NORMAL';
  private fateFailedTimer?: ReturnType<typeof setTimeout>;
  private readonly resourcesReady: Promise<void>;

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
    this.menuBackdrop = elements.menuBackdrop;
    this.boardMenu = elements.boardMenu;
    this.practiceMenu = elements.practiceMenu;
    this.settingsMenuElement = elements.settingsMenuElement;
    this.shareMenu = elements.shareMenu;
    this.shareBoardCopy = elements.shareBoardCopy;
    this.shareStateCopy = elements.shareStateCopy;
    this.shareViewCopy = elements.shareViewCopy;
    this.helpDialog = elements.helpDialog;
    this.practiceLevelButtons = elements.practiceLevelButtons;
    this.practiceToggleButton = elements.practiceToggleButton;
    this.practiceExitButton = elements.practiceExitButton;
    this.boardPracticeExitButton = elements.boardPracticeExitButton;
    this.practiceBadgeLevel = elements.practiceBadgeLevel;
    for (const btn of this.practiceLevelButtons) {
      btn.addEventListener('click', () => {
        const targetLevel = Number(btn.dataset['practiceLevel']) || 2;
        this.closeDropdownOverlays();
        this.syncOverlayPause();
        this.startPracticeGame(targetLevel);
      });
    }
    const handleExitPractice = () => {
      this.closeDropdownOverlays();
      this.syncOverlayPause();
      this.rebuildMineField();
    };
    this.practiceToggleButton.addEventListener('click', () => {
      if (this.activePracticeLevel !== undefined) {
        handleExitPractice();
      } else {
        this.closeDropdownOverlays();
        this.syncOverlayPause();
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

    this.emojiController = new EmojiController(
      win,
      this.resetButton,
      () => this.getResetEmojiState(),
      () => this.enableEmojiAnimationsElement.checked,
    );
    this.autoPlay = new AutoPlayController(
      win,
      this.game,
      {
        bodyElement: this.bodyElement,
        minefieldScrollElement: this.minefieldScrollElement,
        enableAutoPlayElement: this.enableAutoPlayElement,
        autoPlayDelayMsElement: this.autoPlayDelayMsElement,
        autoPlayChordStrategySelect: this.autoPlayChordStrategySelect,
        autoPlayIncludeMinesElement: this.autoPlayIncludeMinesElement,
        autoPlayFlagLevelSelect: this.autoPlayFlagLevelSelect,
        autoPlayNextButton: this.autoPlayNextButton,
        autoPlaySpeedGroup: this.autoPlaySpeedGroup,
        autoPlaySlowerButton: this.autoPlaySlowerButton,
        autoPlaySpeedResetButton: this.autoPlaySpeedResetButton,
        autoPlayFasterButton: this.autoPlayFasterButton,
        autoPlayUntilButton: this.autoPlayUntilButton,
        autoPlayLevelSelect: this.autoPlayLevelSelect,
      },
      {
        getCellElement: pos => this.getCellElement(pos),
        isPaused: () => this.isPaused(),
        onSyncResetEmoji: () => this.syncResetEmojiAnimation(),
        onUpdateResetFace: () => this.updateResetFace(),
        onRequestBoardEncode: () => this.requestBoardEncode(),
        onEnsureSettingsMenuState: () => this.settingsMenu?.ensureState(),
        onSyncOverScroll: () => this.syncOverScroll(),
      },
    );
    this.inputPan = new InputPanController(
      win,
      this.bodyElement,
      this.minefieldScrollElement,
      this.mineFieldBoard,
      this.game,
      {
        getCellForUiEvent: e => this.getCellForUiEvent(e),
        isOpenOnPress: () => this.openOnPressElement.checked,
        isMobileControlsEnabled: () => this.mobileControlsElement.checked,
        getBoardZoom: () => this.boardZoom,
        setBoardZoom: zoom => this.setBoardZoom(zoom),
        processClick: (pos, allowChord, allowOpen) =>
          this.processClick(pos, allowChord, allowOpen),
        onCancelCellMouseButtons: () => {
          this.cellMouseDownButtons = 0;
          this.cellMouseReleasedButtons = 0;
        },
        onSuppressNextCellMouseUp: () => {
          this.suppressNextCellMouseUp = true;
        },
        onSaveState: () => this.saveState(),
      },
    );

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
    this.inputPan.initBoardPinchZoom();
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
        this.emojiController.syncStaticEmojiAnimations();
        this.syncMobileHintOverlays();
        this.saveState();
      });
    }
    this.enableAutoPlayElement.addEventListener('change', () => {
      this.autoPlay.setEnabled(this.enableAutoPlayElement.checked);
      this.saveState();
    });
    this.autoPlayDelayMsElement.addEventListener('change', () => {
      this.autoPlay.setDelayMs(this.autoPlayDelayMsElement.valueAsNumber);
      this.saveState();
    });
    this.autoPlayChordStrategySelect.addEventListener('change', () => {
      this.autoPlay.syncSettingsUI();
      this.saveState();
    });
    this.autoPlayIncludeMinesElement.addEventListener('change', () => {
      this.saveState();
    });
    this.autoPlayFlagLevelSelect.addEventListener('change', () => {
      this.autoPlay.syncSettingsUI();
      this.saveState();
    });
    this.autoPlayNextButton.addEventListener('click', () =>
      this.autoPlay.playNextStep(),
    );
    this.autoPlaySlowerButton.addEventListener('click', () =>
      this.autoPlay.setSpeedIndex(this.autoPlay.getSpeedIndex() - 1),
    );
    this.autoPlaySpeedResetButton.addEventListener('click', () =>
      this.autoPlay.resetSpeedToNormal(),
    );
    this.autoPlayFasterButton.addEventListener('click', () =>
      this.autoPlay.setSpeedIndex(this.autoPlay.getSpeedIndex() + 1),
    );
    this.autoPlayUntilButton.addEventListener('click', () =>
      this.autoPlay.toggleUntil(),
    );
    this.autoPlayLevelSelect.addEventListener('change', () => {
      this.autoPlay.setLevelOverridden(
        Number(this.autoPlayLevelSelect.value) !==
          this.autoPlay.getActiveGameDefaultLevel(),
      );
    });

    this.win.addEventListener('keydown', e => this.handleHintKeyEvent(e, true));
    this.win.addEventListener('keyup', e => this.handleHintKeyEvent(e, false));
    this.win.addEventListener('mouseup', () => {
      this.cellMouseDownButtons = 0;
    });
    this.win.document.addEventListener('visibilitychange', () => {
      this.emojiController.handleVisibilityChange();
    });
    this.win.addEventListener('blur', () => {
      this.cellMouseDownButtons = 0;
      this.clearHintOverlays();
      this.inputPan.resetTouchTracking();
    });

    const toggleMenu = (menu: Menu, menuEl: HTMLElement, keyboard: boolean) => {
      if (menu.isOpen()) {
        menu.close(false);
      } else {
        this.clearHintOverlays();
        this.closeDropdownOverlays(menuEl);
        if (this.helpDialog.open) {
          this.helpDialog.close();
        }
        menu.open(keyboard);
      }
      this.syncOverlayPause();
    };
    const onOverlayClose = () => this.syncOverlayPause();
    elements.boardConfigMenu.setOnToggle(keyboard =>
      toggleMenu(elements.boardConfigMenu, elements.boardMenu, keyboard),
    );
    elements.boardConfigMenu.setOnClose(onOverlayClose);
    elements.practiceConfigMenu.setOnToggle(keyboard =>
      toggleMenu(elements.practiceConfigMenu, elements.practiceMenu, keyboard),
    );
    elements.practiceConfigMenu.setOnClose(onOverlayClose);
    elements.settingsMenu.setOnToggle(keyboard =>
      toggleMenu(elements.settingsMenu, elements.settingsMenuElement, keyboard),
    );
    elements.settingsMenu.setOnClose(onOverlayClose);
    const openHelp = () => {
      this.clearHintOverlays();
      this.closeDropdownOverlays();
      if (!this.helpDialog.open) {
        this.helpDialog.showModal();
      }
      this.syncOverlayPause();
    };
    elements.shareMenu.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        this.hideShareMenu();
        elements.shareButton.focus();
        this.syncOverlayPause();
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Tab') {
        if (e.shiftKey && e.target === elements.shareBoardCopy) {
          this.hideShareMenu();
          elements.shareButton.focus();
          this.syncOverlayPause();
          e.preventDefault();
        } else if (!e.shiftKey && e.target === elements.shareViewCopy) {
          this.hideShareMenu();
          this.syncOverlayPause();
        }
      }
    });
    const toggleShare = () => {
      if (isVisible(elements.shareMenu)) {
        this.hideShareMenu();
      } else {
        this.clearHintOverlays();
        this.closeDropdownOverlays(elements.shareMenu);
        if (this.helpDialog.open) {
          this.helpDialog.close();
        }
        this.showShareMenu();
      }
      this.syncOverlayPause();
    };
    elements.shareButton.addEventListener('click', toggleShare);
    const wireCopyButton = (
      button: HTMLButtonElement,
      mode: 'board' | 'state' | 'view',
    ) => {
      const defaultLabel = button.textContent ?? '';
      let resetTimer: ReturnType<typeof setTimeout> | undefined;
      button.addEventListener('click', () => {
        const href = buildShareUrl({
          href: this.win.location.href,
          mode,
          startPos: this.game.getFirstClick() ?? this.startHintPos,
          includeTiming: this.game.isComplete() || this.game.isExploded(),
          activePracticeLevel: this.activePracticeLevel,
          buildVisibleView:
            mode === 'view' ? () => this.buildCurrentVisibleView() : undefined,
        });
        void this.win.navigator.clipboard?.writeText(href);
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
      this.closeDropdownOverlays();
      this.syncOverlayPause();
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
      if (!this.isPaused() || this.hasOpenOverlay()) {
        pausedPointerOrigin = undefined;
        return;
      }
      pausedPointerOrigin = {x: e.screenX, y: e.screenY};
    });
    this.win.document.addEventListener('click', e => {
      if (!this.isPaused() || this.hasOpenOverlay()) return;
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
    this.helpDialog.addEventListener('close', () => this.syncOverlayPause());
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
        if (this.hasOpenOverlay()) {
          e.preventDefault();
          this.closeAllOverlays();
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
        !this.hasOpenOverlay()
      ) {
        e.preventDefault();
        this.togglePause();
        return;
      }
      if (
        (e.key === 'g' || e.key === 'G') &&
        !inTextInput &&
        !this.hasOpenOverlay()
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
        !this.hasOpenOverlay() &&
        this.inputPan.hasMinefieldOverflow()
      ) {
        this.inputPan.spacePanKeyHeld = true;
        this.bodyElement.classList.add('space_pan');
        e.preventDefault();
        return;
      }
      if (
        !this.hasOpenOverlay() &&
        this.win.document.activeElement === this.win.document.body &&
        this.previousActiveCell
      ) {
        this.handleCellKeyEvent(e, this.previousActiveCell);
      }
    });
    this.win.addEventListener('keyup', e => {
      if (e.code === 'Space') {
        this.inputPan.spacePanKeyHeld = false;
        this.bodyElement.classList.remove('space_pan');
      }
    });
    this.win.addEventListener('blur', () => {
      this.inputPan.spacePanKeyHeld = false;
      this.bodyElement.classList.remove('space_pan');
      this.inputPan.clearMousePan();
    });
    this.inputPan.setupDesktopPan();
    this.inputPan.setupTouchPan();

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
    this.resourcesReady = this.emojiController.preloadResources();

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
            this.autoPlay.getConfig().flagLevel === 'FULL_FLAGS'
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
        if (!this.autoPlay.isRunningUntil()) {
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

  private hasOpenDropdown(): boolean {
    return (
      isVisible(this.shareMenu) ||
      this.boardConfigMenu.isOpen() ||
      this.practiceConfigMenu.isOpen() ||
      this.settingsMenu.isOpen()
    );
  }

  private hasOpenOverlay(): boolean {
    return this.helpDialog.open || this.hasOpenDropdown();
  }

  private syncOverlayPause(): void {
    this.menuBackdrop.hidden = !this.hasOpenDropdown();
    this.emojiController.syncStaticEmojiVisibility();
    if (this.hasOpenOverlay()) {
      if (!this.isPaused()) {
        this.pauseGame();
        if (this.isPaused()) {
          this.pausedByOverlay = true;
        }
      }
    } else if (this.pausedByOverlay) {
      this.resumeGame();
    }
  }

  private closeDropdownOverlays(except?: HTMLElement): void {
    if (except !== this.boardMenu) {
      this.boardConfigMenu.close(false);
    }
    if (except !== this.practiceMenu) {
      this.practiceConfigMenu.close(false);
    }
    if (except !== this.settingsMenuElement) {
      this.settingsMenu.close(false);
    }
    if (except !== this.shareMenu && isVisible(this.shareMenu)) {
      this.hideShareMenu();
    }
  }

  private closeAllOverlays(): void {
    this.closeDropdownOverlays();
    if (this.helpDialog.open) {
      this.helpDialog.close();
    }
    this.syncOverlayPause();
  }

  private showShareMenu(): void {
    show(this.shareMenu);
    this.shareBoardCopy.tabIndex = 0;
    this.shareStateCopy.tabIndex = 0;
    this.shareViewCopy.tabIndex = 0;
    this.shareBoardCopy.focus();
  }

  private hideShareMenu(): void {
    hide(this.shareMenu);
    this.shareBoardCopy.tabIndex = -1;
    this.shareStateCopy.tabIndex = -1;
    this.shareViewCopy.tabIndex = -1;
  }

  private buildCurrentVisibleView(): {
    width: number;
    height: number;
    mineCount: number;
    cells: ViewCell[];
  } {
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
    return {
      width: boardState.width,
      height: boardState.height,
      mineCount,
      cells,
    };
  }

  /**
   * Synchronizes board status body classes and refreshes stats/timer/hints
   * after URL decoding.
   */
  private syncBoardStateUi(isPausedState = false): void {
    this.bodyElement.classList.toggle('in_progress', this.game.isStarted());
    this.bodyElement.classList.toggle('complete', this.game.isComplete());
    this.bodyElement.classList.toggle('explode', this.game.isExploded());
    this.bodyElement.classList.toggle('paused', isPausedState);
    this.bodyElement.classList.remove('fate-failed');
    this.updateMinesRemaining();
    this.updateTimer();
    this.updateBoardStats();
    this.syncOverScroll();
    this.updateResetFace();
    this.syncMobileHintOverlays();
  }

  private handleCellMouseEvent(event: MouseEvent) {
    const pos = this.getCellForUiEvent(event);
    if (!pos) {
      return;
    }
    switch (event.type) {
      case 'mousedown':
        if (
          this.inputPan.hasMinefieldOverflow() &&
          (event.button === 1 ||
            (event.button === 0 && this.inputPan.spacePanKeyHeld))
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
        if (this.suppressNextCellMouseUp || this.inputPan.mousePan?.active) {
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
        if (this.inputPan.mousePan?.active) return;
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

  private handleCellTouchEvent(event: TouchEvent) {
    const pos = this.getCellForUiEvent(event);
    if (!pos) {
      this.inputPan.clearLongPressTimer();
      return;
    }
    const touches = event.touches.length ? event.touches : event.changedTouches;
    if (touches.length !== 1) {
      // only handle single press
      this.inputPan.startTouchPan();
      return;
    }
    const touch = touches[0];
    if (
      this.inputPan.cellTouchStart &&
      touch.identifier !== this.inputPan.cellTouchStart.identifier
    ) {
      // different touch action - clear the start state
      this.inputPan.startTouchPan();
    }

    switch (event.type) {
      case 'touchstart': {
        this.inputPan.addTouchIdentifier(touch.identifier);
        this.inputPan.clearLongPressTimer();
        this.inputPan.longPressTriggered = false;

        if (this.inputPan.touchPanning || this.inputPan.isScrolling) {
          this.inputPan.startTouchPan();
          return;
        }

        const {identifier, screenX, screenY, clientX, clientY} = touch;
        this.inputPan.cellTouchStart = {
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
          this.inputPan.setLongPressTimer(() => {
            if (
              !this.inputPan.cellTouchStart ||
              this.inputPan.touchPanning ||
              this.inputPan.isScrolling ||
              this.bodyElement.classList.contains('paused')
            ) {
              return;
            }
            this.inputPan.longPressTriggered = true;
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
        if (!this.inputPan.cellTouchStart) return;
        const dx = touch.clientX - this.inputPan.cellTouchStart.clientX;
        const dy = touch.clientY - this.inputPan.cellTouchStart.clientY;
        const sDx = touch.screenX - this.inputPan.cellTouchStart.screenX;
        const sDy = touch.screenY - this.inputPan.cellTouchStart.screenY;
        const dist = Math.max(Math.hypot(dx, dy), Math.hypot(sDx, sDy));
        if (dist >= 6) {
          this.inputPan.startTouchPan();
        }
        return;
      }
      case 'touchcancel': {
        this.inputPan.deleteTouchIdentifier(touch.identifier);
        this.inputPan.clearLongPressTimer();
        this.inputPan.cellTouchStart = undefined;
        this.inputPan.longPressTriggered = false;
        this.suppressNextCellMouseUp = true;
        if (event.touches.length === 0 && !this.inputPan.isScrolling) {
          this.inputPan.touchPanning = false;
        }
        return;
      }
      case 'touchend': {
        this.inputPan.deleteTouchIdentifier(touch.identifier);
        this.inputPan.clearLongPressTimer();
        if (this.inputPan.longPressTriggered) {
          this.inputPan.longPressTriggered = false;
          this.inputPan.cellTouchStart = undefined;
          if (event.cancelable) {
            event.preventDefault();
          }
          return;
        }
        if (this.inputPan.touchPanning) {
          this.inputPan.cellTouchStart = undefined;
          if (event.touches.length === 0 && !this.inputPan.isScrolling) {
            this.inputPan.touchPanning = false;
          }
          this.suppressNextCellMouseUp = true;
          if (event.cancelable) {
            event.preventDefault();
          }
          return;
        }
        if (!this.inputPan.cellTouchStart) {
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
        const dx = Math.abs(
          touch.clientX - this.inputPan.cellTouchStart.clientX,
        );
        const dy = Math.abs(
          touch.clientY - this.inputPan.cellTouchStart.clientY,
        );
        this.inputPan.cellTouchStart = undefined;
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
    const {url, changed, initialSearch} = buildBoardUrl({
      href: location.href,
      state,
      accumulatedElapsedTime: this.game.getAccumulatedElapsedTime(),
      startTime: this.game.getStartTime(),
      activePracticeLevel: this.activePracticeLevel,
    });
    if (!changed) {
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
    this.emojiController.syncStaticEmojiAnimations();
    this.autoPlay.setEnabled(configState?.autoPlayEnabled ?? false);
    this.autoPlay.setDelayMs(
      configState?.autoPlayDelayMs ?? DEFAULT_AUTO_PLAY_DELAY_MS,
    );
    this.autoPlayChordStrategySelect.value =
      configState?.autoPlayChordStrategy ?? 'NONE';
    this.autoPlayIncludeMinesElement.checked =
      configState?.autoPlayIncludeMines ?? false;
    this.autoPlayFlagLevelSelect.value =
      configState?.autoPlayFlagLevel ?? 'FULL_FLAGS';
    this.autoPlay.syncSettingsUI();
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
    // Read current values before updating .max so browser clamping doesn't trap
    // minBbbv at the new board's max when switching from a larger board.
    const prevMinVal = this.bbbvMinElement.valueAsNumber;
    const prevMaxVal = this.bbbvMaxElement.valueAsNumber;
    const prevEffectiveMin =
      Number(this.bbbvMinElement.dataset['effectiveMin']) || 0;
    const prevMax = Number(this.bbbvMaxElement.max) || 0;
    const wasAtMin = prevMinVal <= prevEffectiveMin;
    const wasAtMax = prevMaxVal >= prevMax;
    const newMin = this.getBbbvMinLimit();
    const newMax = this.getBbbvLimit();
    this.bbbvMinElement.min = '0';
    this.bbbvMaxElement.min = '0';
    this.bbbvMinElement.max = String(newMax);
    this.bbbvMaxElement.max = String(newMax);
    if (wasAtMin || prevMinVal < newMin || prevMinVal > newMax) {
      this.bbbvMinElement.value = String(newMin);
    }
    if (wasAtMax || prevMaxVal > newMax) {
      this.bbbvMaxElement.value = String(newMax);
    }
    this.bbbvMinElement.dataset['effectiveMin'] = String(newMin);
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

  private getResetEmojiState(): ResetEmojiState {
    const clz = this.bodyElement.classList;
    let hintClass: ResetEmojiState['hintClass'];
    if (clz.contains('guess-estimated')) {
      hintClass = 'guess-estimated';
    } else if (clz.contains('guess-unlikely')) {
      hintClass = 'guess-unlikely';
    } else if (clz.contains('guess-likely')) {
      hintClass = 'guess-likely';
    } else if (clz.contains('hard')) {
      hintClass = 'hard';
    } else if (clz.contains('easy')) {
      hintClass = 'easy';
    }
    return {
      animationsEnabled: this.enableEmojiAnimationsElement.checked,
      isHuntingUi: clz.contains('hunting-ui'),
      isPaused: this.isPaused(),
      isExploded: this.game.isExploded(),
      isComplete: this.game.isComplete(),
      isStarted: this.game.isStarted(),
      fateFailed: clz.contains('fate-failed'),
      isAutoPlaying: clz.contains('auto-playing'),
      isPracticeMode: clz.contains('practice-mode'),
      fateMode: this.fateMode,
      hintClass,
    };
  }

  private syncResetEmojiAnimation(): void {
    this.emojiController.syncResetEmojiAnimation();
  }

  private stopAutoPlay(skipEncode = false): void {
    this.autoPlay.stop(skipEncode);
  }

  private syncAutoPlayDefaultForNewGame(
    levelRules?: Record<number, DifficultyLevelRule>,
  ): void {
    this.autoPlay.syncDefaultForNewGame(levelRules);
  }

  private getAutoPlayDelayMs(): number {
    return this.autoPlay.getDelayMs();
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
          this.syncBoardStateUi(false);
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
        const isPausedState =
          decodedTiming !== undefined &&
          decodedTiming.startTime === undefined &&
          this.game.isStarted() &&
          !this.game.isComplete() &&
          !this.game.isExploded();
        if (!this.game.isStarted()) {
          this.applyStartHint();
        } else {
          this.clearStartHint();
        }
        this.syncBoardStateUi(isPausedState);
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
