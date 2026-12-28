import initWasm from 'minesweeper_solver_wasm';
import {
  AutoPlayChordStrategy,
  AutoPlayConfig,
  AutoPlayFlagLevel,
  BoardCriteriaConfig,
  BoardEvent,
  BoardEventType,
  CellEventType,
  CellProbabilityInfo,
  CellVisibleState,
  DifficultyLevelRule,
  FateMode,
  GameCellEvent,
  GameEngine,
  HintStatus,
  MAX_DIFFICULTY_SCORE,
  OpeningRestrictions,
  PlayerHintInfo,
  Position,
} from '../minesweeper/game_engine.js';
import {
  WasmGameEngine,
  calibrateHuntSpeed,
} from '../minesweeper/wasm_game_engine.js';
import {
  BoardIdWorker,
  EncodeBoardIdListener,
} from '../minesweeper/board_id_worker.js';
import {
  BuilderWorker,
  PlayWorkerResponse,
} from '../minesweeper/builder_worker.js';
import {HuntWorker} from '../minesweeper/hunt_worker.js';
import {
  EncodedBoardState,
  HighlightBoardState,
  KnownBoardState,
  decodeBoardState,
  decodeHighlights,
  encodeBoardState,
  encodeHighlights,
  encodeStartState,
  encodeTiming,
  decodeTiming,
  decodeView,
  ViewCell,
} from '../minesweeper/minesweeper_storage.js';
import {
  ReplayAction,
  ReplayActionType,
  buildReplayStepState,
  decodeReplay,
  encodeReplay,
  formatElapsedDuration,
  formatExactDuration,
} from '../minesweeper/replay_coder.js';
import {
  EmojiController,
  ResetEmojiState,
  resolveResetStaticSvgPath,
} from './emoji_controller.js';
import {
  copyPngBlobToClipboard,
  downloadPngBlob,
  exportBoardToPngBlob,
} from './board_png_export.js';
import {
  AutoPlayController,
  DEFAULT_AUTO_PLAY_DELAY_MS,
  setResponsiveButtonLabel,
} from './auto_play_controller.js';
import {InputPanController} from './input_pan_controller.js';
import {
  PRACTICE_LEVEL_LABELS,
  buildBoardUrl,
  buildShareUrl,
  parseCriteriaParam,
  parseModeParam,
  syncModeUrlParam,
} from './url_share_controller.js';
import {
  LocalTournamentStore,
  TournamentStore,
  isTournamentToken,
} from './tournament_store.js';
import {
  BoardBuilderController,
  ViewValidity,
  applyHighlightCellStyle,
} from './board_builder.js';
import {Menu, hide, isVisible, show} from './menu.js';
import {HintController} from './hint_controller.js';
import {
  computeBoardNavTarget,
  computeVisiblePageRows,
  isBoardNavKey,
} from './board_keyboard_nav.js';
import {BoardCriteriaController} from './board_criteria_controller.js';
import {
  MineScribeBoard,
  convertMineScribeBoard,
  initMineScribeImport,
} from './minescribe_import.js';

const PRACTICE_WIDTH = 12;
const PRACTICE_HEIGHT = 12;
const PRACTICE_MINES = 30;

/** Initialize the UI */
export async function initUi(win: Window) {
  await initWasm();
  let ui: MinesweeperUi;

  const tournamentStore = new LocalTournamentStore(win.localStorage);
  const url = new URL(win.location.href);
  const boardId = url.searchParams.get('b');
  const view = url.searchParams.get('v');
  const timing = url.searchParams.get('t') ?? undefined;
  const replayParam = url.searchParams.get('r') ?? undefined;
  const parsedMode = parseModeParam(url);
  if (parsedMode.legacyPracticeUsed) {
    syncModeUrlParam(url, {practiceLevel: parsedMode.practiceLevel});
    win.history.replaceState({}, '', url);
  }
  const {practiceLevel, builderMode, tournamentMode} = parsedMode;
  if (boardId) {
    const rawViewState = url.searchParams.get('s') ?? undefined;
    if (isTournamentToken(boardId)) {
      if (!tournamentMode) {
        url.searchParams.delete('b');
        url.searchParams.delete('s');
        url.searchParams.delete('t');
        url.searchParams.delete('r');
        syncModeUrlParam(url, {});
        win.history.replaceState({}, '', url);
        ui = new MinesweeperUi(
          win,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          false,
          false,
          tournamentStore,
          undefined,
          'This board is locked for Tournament mode.',
        );
      } else {
        const resolved = await tournamentStore.resolve(boardId);
        if (!resolved) {
          url.searchParams.delete('b');
          url.searchParams.delete('s');
          url.searchParams.delete('t');
          syncModeUrlParam(url, {});
          win.history.replaceState({}, '', url);
          ui = new MinesweeperUi(
            win,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            false,
            false,
            tournamentStore,
            undefined,
            'Invalid or tampered Tournament link.',
          );
        } else {
          ui = new MinesweeperUi(
            win,
            resolved.boardId,
            resolved.viewState ?? rawViewState,
            undefined,
            timing,
            practiceLevel,
            false,
            true,
            tournamentStore,
            boardId,
          );
        }
      }
    } else if (
      builderMode &&
      tournamentStore.isBoardLockedForBuilder(boardId)
    ) {
      url.searchParams.delete('b');
      url.searchParams.delete('s');
      url.searchParams.delete('t');
      syncModeUrlParam(url, {});
      win.history.replaceState({}, '', url);
      ui = new MinesweeperUi(
        win,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        false,
        false,
        tournamentStore,
        undefined,
        'Finish this Tournament board before opening it in Board Builder.',
      );
    } else {
      ui = new MinesweeperUi(
        win,
        boardId,
        rawViewState,
        undefined,
        timing,
        practiceLevel,
        builderMode,
        tournamentMode,
        tournamentStore,
        undefined,
        undefined,
        replayParam,
      );
    }
  } else if (view) {
    ui = new MinesweeperUi(
      win,
      undefined,
      undefined,
      view,
      timing,
      practiceLevel,
      builderMode,
      false,
      tournamentStore,
    );
  } else {
    ui = new MinesweeperUi(
      win,
      undefined,
      undefined,
      undefined,
      undefined,
      practiceLevel,
      builderMode,
      false,
      tournamentStore,
    );
  }

  // Register MineScribe postMessage handshake only after WASM and UI init.
  initMineScribeImport(
    win,
    board => ui.handleMineScribeImport(board),
    reason => ui.handleMineScribeInvalid(reason),
  );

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
  private playSolverWorker?: BuilderWorker;
  private playBoardVersion = 0;
  private cachedPlayHintStatus?: {
    version: number;
    status: HintStatus | undefined;
    complete: boolean;
  };
  private cachedPlayPlayerHint?: {
    version: number;
    hint: PlayerHintInfo | undefined;
    complete: boolean;
  };
  private cachedPlayProbs?: {
    version: number;
    probs: (CellProbabilityInfo | undefined)[];
    complete: boolean;
  };
  private cachedPlayRemainingDifficulty?: {
    version: number;
    score: number | undefined;
    complete: boolean;
  };
  private inFlightPlayHintStatusVersion?: number;
  private inFlightPlayPlayerHintVersion?: number;
  private inFlightPlayProbsVersion?: number;
  private inFlightPlayRemainingDifficultyVersion?: number;
  private lastDisplayedRemainingDifficulty?: number;
  private remainingDifficultyScheduled = false;
  private playJobCallbacks = new Map<
    number,
    (msg: PlayWorkerResponse) => void
  >();
  private playPendingCancels = new Set<() => void>();
  private playHintStatusCb?: (status: HintStatus | undefined) => void;
  private playPlayerHintCb?: (hint: PlayerHintInfo | undefined) => void;
  private playProbsCb?: (probs: (CellProbabilityInfo | undefined)[]) => void;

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
  private readonly builderConfigMenu: Menu;
  private readonly boardMenuPin: HTMLButtonElement;
  private readonly builderMenu: HTMLElement;
  private readonly builderToggleBtn: HTMLButtonElement;
  private readonly builderExitBtn: HTMLButtonElement;
  private readonly builder: BoardBuilderController;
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
  private usPerCell: number;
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
  private readonly mobileUndoButton: HTMLButtonElement;
  private readonly mobileHintToggleButton: HTMLButtonElement;
  private readonly mobileZoomOutButton: HTMLButtonElement;
  private readonly mobileZoomInButton: HTMLButtonElement;
  private readonly enableSingleHintElement: HTMLInputElement;
  private readonly enableInferencesElement: HTMLInputElement;
  private readonly enableProbabilitiesElement: HTMLInputElement;
  private readonly enableAutoFlagElement: HTMLInputElement;
  private readonly hintHoldModeElement: HTMLInputElement;
  private readonly enableHintFaceElement: HTMLInputElement;
  private readonly enableEmojiAnimationsElement: HTMLInputElement;
  private readonly showBuilderModeElement: HTMLInputElement;
  private readonly showHighlightsElement: HTMLInputElement;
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
  private readonly autoPlayPrevButton: HTMLButtonElement;
  private readonly autoPlayNextButton: HTMLButtonElement;
  private readonly replayProgressElement: HTMLElement;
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
  private readonly shareReplayCopy: HTMLButtonElement;
  private readonly shareTournamentMode: HTMLInputElement;
  private readonly openInBuilderLink: HTMLAnchorElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly tournamentBadgeText: HTMLElement;
  private readonly shareBuilderCopy: HTMLButtonElement;
  private readonly sharePngCopy: HTMLButtonElement;
  private readonly sharePngDownload: HTMLButtonElement;
  private readonly shareAsciiCopy: HTMLButtonElement;
  private readonly shareAsciiImport: HTMLButtonElement;
  private readonly emojiController: EmojiController;
  private readonly autoPlay: AutoPlayController;
  private readonly inputPan: InputPanController;
  private readonly hintController: HintController;
  private readonly boardCriteria: BoardCriteriaController;

  // handler state
  private cellMouseDownButtons = 0;
  private cellMouseReleasedButtons = 0;
  private suppressNextCellMouseUp = false;
  private mobileFlagMode = false;
  private undoDepth = 0;
  private boardZoom = 1;
  private overScrollPadX = 0;
  private overScrollPadY = 0;
  private activePracticeLevel?: number;
  private lastPracticeLevel = 2;
  private previousActiveCell?: HTMLButtonElement;
  private pausedByOverlay = false;
  private builderPanelPinned = false;
  private preservedStartPos?: Position;
  private activeHighlights?: HighlightBoardState;
  private pendingHighlightsRaw?: string;
  private fateMode: FateMode = 'NORMAL';
  private fateFailedTimer?: ReturnType<typeof setTimeout>;
  private readonly resourcesReady: Promise<void>;
  private tournamentMode = false;
  private tournamentFinished = false;
  private tournamentBoardId?: string;
  private tournamentToken?: string;
  private tournamentBoardKey?: string;
  private tournamentAttemptCount = 0;
  private tournamentSavedSnapshot?: ConfigState;
  private readonly savedTournamentTooltips = new Map<
    HTMLElement,
    string | null
  >();
  private static readonly TOURNAMENT_DISABLED_TOOLTIP =
    'Disabled during Tournament mode';
  private static readonly REPLAY_CELL_TOOLTIP =
    'Replay mode — click Reset to start a new game';
  private static readonly REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4, 8, Infinity];
  private static readonly REPLAY_SPEED_LABELS = [
    '0.25x',
    '0.5x',
    '1x',
    '2x',
    '4x',
    '8x',
    '∞',
  ];
  private replayActions: ReplayAction[] = [];
  private replayIncomplete = false;
  private readonly replayHistoryMap = new Map<
    number,
    {actions: ReplayAction[]; incomplete: boolean}
  >();
  private replayHistorySeq = 0;
  private replayActive = false;
  private replayApplyingStep = false;
  private replayBoard?: KnownBoardState;
  private replayDataActions: ReplayAction[] = [];
  private replayIsLoss = false;
  private replayTotalMs = 0;
  private replayStep = 0;
  private replayPlaying = false;
  private replayTimer?: ReturnType<typeof setTimeout>;
  private replaySpeedIndex = 2;

  constructor(
    private readonly win: Window,
    boardId?: string,
    viewState?: string,
    view?: string,
    timing?: string,
    initialPracticeLevel?: number,
    initialBuilderMode = false,
    initialTournamentMode = false,
    private readonly tournamentStore: TournamentStore = new LocalTournamentStore(
      win.localStorage,
    ),
    initialTournamentToken?: string,
    initialBlockedNotice?: string,
    initialReplayParam?: string,
  ) {
    // Initialize the game engine
    this.huntWorker = new HuntWorker();
    this.game = new WasmGameEngine(req => {
      const huntStart = Date.now();
      return this.huntWorker
        .hunt(req, progress => {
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
        })
        .then(result => {
          const durationMs = Date.now() - huntStart;
          const attempts = result.attempts ?? 0;
          const cellCount = req.width * req.height;
          if (durationMs >= 150 && attempts > 0 && cellCount > 0) {
            const measuredUsPerCell =
              ((durationMs * 1000) / (attempts * cellCount)) *
              this.huntWorker.workerCount;
            if (Number.isFinite(measuredUsPerCell) && measuredUsPerCell > 0) {
              this.usPerCell = this.usPerCell * 0.6 + measuredUsPerCell * 0.4;
              this.updateHuntEstimate();
            }
          }
          return result;
        });
    });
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
    this.builderConfigMenu = elements.builderConfigMenu;
    this.boardMenuPin = elements.boardMenuPin;
    this.builderMenu = elements.builderMenu;
    this.builderToggleBtn = elements.builderToggleBtn;
    this.builderExitBtn = elements.builderExitBtn;
    this.menuBackdrop = elements.menuBackdrop;
    this.boardMenu = elements.boardMenu;
    this.practiceMenu = elements.practiceMenu;
    this.settingsMenuElement = elements.settingsMenuElement;
    this.shareMenu = elements.shareMenu;
    this.shareBoardCopy = elements.shareBoardCopy;
    this.shareStateCopy = elements.shareStateCopy;
    this.shareViewCopy = elements.shareViewCopy;
    this.shareReplayCopy = elements.shareReplayCopy;
    this.shareTournamentMode = elements.shareTournamentMode;
    this.openInBuilderLink = elements.openInBuilderLink;
    this.pauseButton = elements.pauseButton;
    this.tournamentBadgeText = elements.tournamentBadgeText;
    this.shareBuilderCopy = elements.shareBuilderCopy;
    this.sharePngCopy = elements.sharePngCopy;
    this.sharePngDownload = elements.sharePngDownload;
    this.shareAsciiCopy = elements.shareAsciiCopy;
    this.shareAsciiImport = elements.shareAsciiImport;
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
      if (this.tournamentMode) return;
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
    this.hintHoldModeElement = elements.hintHoldModeElement;
    this.enableHintFaceElement = elements.enableHintFaceElement;
    this.enableEmojiAnimationsElement = elements.enableEmojiAnimationsElement;
    this.showBuilderModeElement = elements.showBuilderModeElement;
    this.showBuilderModeElement.addEventListener('change', () => {
      this.syncShowBuilderMode();
      this.saveState();
    });
    this.showHighlightsElement = elements.showHighlightsElement;
    this.showHighlightsElement.addEventListener('change', () => {
      this.syncShowHighlights();
    });
    this.pendingHighlightsRaw =
      new URL(win.location.href).searchParams.get('h') ?? undefined;
    this.enableAutoPlayElement = elements.enableAutoPlayElement;
    this.autoPlayDelayMsElement = elements.autoPlayDelayMsElement;
    this.autoPlayChordStrategySelect = elements.autoPlayChordStrategySelect;
    this.autoPlayIncludeMinesElement = elements.autoPlayIncludeMinesElement;
    this.autoPlayFlagLevelSelect = elements.autoPlayFlagLevelSelect;
    this.autoPlayPrevButton = elements.autoPlayPrevButton;
    this.autoPlayNextButton = elements.autoPlayNextButton;
    this.replayProgressElement = elements.replayProgressElement;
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
    this.mobileUndoButton = elements.mobileUndoButton;
    this.mobileHintToggleButton = elements.mobileHintToggleButton;
    this.mobileZoomOutButton = elements.mobileZoomOutButton;
    this.mobileZoomInButton = elements.mobileZoomInButton;
    this.mineFieldBoard = elements.mineFieldBoard;
    this.minefieldScrollElement = elements.minefieldScrollElement;
    this.minefieldBoardWrapper = elements.minefieldBoardWrapper;
    const frameEl = this.minefieldScrollElement.querySelector(
      '.minefield_frame',
    ) as HTMLElement | null;
    if (frameEl && typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(entries => {
        const w = Math.ceil(
          entries[0]?.borderBoxSize?.[0]?.inlineSize ??
            frameEl.getBoundingClientRect().width,
        );
        if (w > 0) {
          this.minefieldBoardWrapper.style.setProperty(
            '--board-frame-w',
            `${w}px`,
          );
        }
      });
      ro.observe(frameEl);
    }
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
    this.builder = new BoardBuilderController(win, {
      onMineCountChanged: count => {
        this.minesRemainingDisplay.setValue(count);
        this.highlightActivePreset();
      },
      onDimensionsChanged: (w, h) => {
        this.widthElement.value = String(w);
        this.heightElement.value = String(h);
        this.highlightActivePreset();
      },
      onStructuralEdit: () => {
        if (this.activePracticeLevel !== undefined) {
          this.setPracticeMode(undefined);
        }
      },
      onValidityChanged: valid => this.syncBuilderValidity(valid),
      onHistoryStateChanged: () => this.syncMobileUndoButton(),
      getLongPressMs: () => this.getLongPressDelayMs(),
      hasOpenOverlay: () => this.hasOpenOverlay(),
      getActivePracticeLevel: () => this.activePracticeLevel,
    });
    this.autoPlay = new AutoPlayController(
      win,
      this.game,
      {
        bodyElement: this.bodyElement,
        minefieldScrollElement: this.minefieldScrollElement,
        autoPlayBar: elements.autoPlayBar,
        enableAutoPlayElement: this.enableAutoPlayElement,
        autoPlayDelayMsElement: this.autoPlayDelayMsElement,
        autoPlayChordStrategySelect: this.autoPlayChordStrategySelect,
        autoPlayIncludeMinesElement: this.autoPlayIncludeMinesElement,
        autoPlayFlagLevelSelect: this.autoPlayFlagLevelSelect,
        autoPlayPrevButton: this.autoPlayPrevButton,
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
        onUpdateResetFace: () => {
          this.updateResetFace();
          if (!this.autoPlay.isRunningUntil()) {
            this.schedulePlayRemainingDifficulty();
          }
        },
        onRequestBoardEncode: () => this.requestBoardEncode(),
        onEnsureSettingsMenuState: () => this.settingsMenu?.ensureState(),
        onSyncOverScroll: () => this.syncOverScroll(),
        onReplayAction: (pos, type) => this.recordReplayAction(pos, type),
        onReplayIncomplete: () => {
          this.replayIncomplete = true;
        },
        requestPlayerHint: config => this.requestPlayAutoPlayHint(config),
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
        isOpenOnPress: () => this.isOpenOnPressActive(),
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
    this.hintController = new HintController(
      this.game,
      {
        bodyElement: this.bodyElement,
        enableSingleHintElement: this.enableSingleHintElement,
        enableInferencesElement: this.enableInferencesElement,
        enableProbabilitiesElement: this.enableProbabilitiesElement,
        hintHoldModeElement: this.hintHoldModeElement,
        mobileControlsElement: this.mobileControlsElement,
        mobileHintToggleButton: this.mobileHintToggleButton,
      },
      {
        getCellElement: pos => this.getCellElement(pos),
        getCellElements: () => this.cellElements,
        hasOpenOverlay: () => this.hasOpenOverlay(),
        isPaused: () => this.isPaused(),
        onStopAutoPlay: () => this.stopAutoPlay(),
        onReplayAction: (pos, type) => this.recordReplayAction(pos, type),
        requestSingleHint: onResult => this.requestPlaySingleHint(onResult),
        requestProbabilities: onResult =>
          this.requestPlayProbabilities(onResult),
      },
    );
    this.hintController.startHintPos = undefined;
    this.boardCriteria = new BoardCriteriaController(
      {
        widthElement: this.widthElement,
        heightElement: this.heightElement,
        mineCountElement: this.mineCountElement,
        noMineElement: this.noMineElement,
        openAreaElement: this.openAreaElement,
        minePossibleElement: this.minePossibleElement,
        noGuessElement: this.noGuessElement,
        difficultyMinElement: this.difficultyMinElement,
        difficultyMaxElement: this.difficultyMaxElement,
        difficultyScoreRange: this.difficultyScoreRange,
        difficultyScoreValue: this.difficultyScoreValue,
        bbbvMinElement: this.bbbvMinElement,
        bbbvMaxElement: this.bbbvMaxElement,
        bbbvRange: this.bbbvRange,
        bbbvValue: this.bbbvValue,
        wrBbbvElement: this.wrBbbvElement,
        wrBbbvLabel: this.wrBbbvLabel,
        difficultyLevelsSummary: this.difficultyLevelsSummary,
        difficultyLevelElements: this.difficultyLevelElements,
        huntEstimateElement: this.huntEstimateElement,
      },
      {
        getBoardConfig: () => this.getBoardConfig(),
        getWorkerCount: () => this.huntWorker.workerCount,
        getUsPerCell: () => this.usPerCell,
        isGameStarted: () => this.game.isStarted(),
        onSaveState: () => this.saveState(),
        onRebuildMineField: () => this.rebuildMineField(),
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
    this.boardCriteria.bindDualRange(
      this.difficultyMinElement,
      this.difficultyMaxElement,
      this.difficultyScoreRange,
      () => MAX_DIFFICULTY_SCORE,
      0.5,
      changed => this.updateDifficultyRange(changed),
    );
    this.boardCriteria.bindDualRange(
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
    this.mobileUndoButton.addEventListener('click', () => {
      if (this.builder.isActive()) {
        if (this.allowUndoElement.checked) {
          this.builder.undo();
        }
        return;
      }
      if (this.undoDepth > 0 && this.allowUndoElement.checked) {
        this.stopAutoPlay();
        this.win.history.back();
      }
    });
    this.mobileHintToggleButton.addEventListener('click', () => {
      if (this.tournamentMode) return;
      if (!this.hintController.hasEnabledHintTypes()) {
        this.hintController.mobileHintsActive = false;
        this.syncMobileHintOverlays();
        return;
      }
      this.hintController.mobileHintsActive =
        !this.hintController.mobileHintsActive;
      this.syncMobileHintOverlays();
    });
    this.mobileZoomOutButton.addEventListener('click', () => {
      this.inputPan.zoomAroundViewportCenter(this.boardZoom - 0.2);
      this.saveState();
    });
    this.mobileZoomInButton.addEventListener('click', () => {
      this.inputPan.zoomAroundViewportCenter(this.boardZoom + 0.2);
      this.saveState();
    });
    this.inputPan.initBoardPinchZoom();
    for (const el of [
      this.enableSingleHintElement,
      this.enableInferencesElement,
      this.enableProbabilitiesElement,
      this.enableAutoFlagElement,
      this.hintHoldModeElement,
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
    this.autoPlayPrevButton.addEventListener('click', () => {
      if (this.replayActive) {
        this.stopReplayTimer();
        this.applyReplayStep(this.replayStep - 1);
      } else {
        this.autoPlay.stepBack();
      }
    });
    this.autoPlayNextButton.addEventListener('click', () => {
      if (this.replayActive) {
        this.stopReplayTimer();
        this.applyReplayStep(this.replayStep + 1);
      } else {
        this.autoPlay.playNextStep();
      }
    });
    this.autoPlaySlowerButton.addEventListener('click', () => {
      if (this.replayActive) {
        this.setReplaySpeedIndex(this.replaySpeedIndex - 1);
      } else {
        this.autoPlay.setSpeedIndex(this.autoPlay.getSpeedIndex() - 1);
      }
    });
    this.autoPlaySpeedResetButton.addEventListener('click', () => {
      if (this.replayActive) {
        this.setReplaySpeedIndex(2);
      } else {
        this.autoPlay.resetSpeedToNormal();
      }
    });
    this.autoPlayFasterButton.addEventListener('click', () => {
      if (this.replayActive) {
        this.setReplaySpeedIndex(this.replaySpeedIndex + 1);
      } else {
        this.autoPlay.setSpeedIndex(this.autoPlay.getSpeedIndex() + 1);
      }
    });
    this.autoPlayUntilButton.addEventListener('click', () => {
      if (this.replayActive) {
        this.toggleReplayPlay();
      } else {
        this.autoPlay.toggleUntil();
      }
    });
    this.autoPlayLevelSelect.addEventListener('change', () => {
      this.autoPlay.setLevelOverridden(
        Number(this.autoPlayLevelSelect.value) !==
          this.autoPlay.getActiveGameDefaultLevel(),
      );
    });

    this.win.addEventListener('keydown', e => {
      if (!this.builder.isActive()) {
        this.hintController.handleKeyEvent(e, true);
      }
    });
    this.win.addEventListener('keyup', e => {
      if (!this.builder.isActive()) {
        this.hintController.handleKeyEvent(e, false);
      }
    });
    this.win.addEventListener('mouseup', () => {
      this.cellMouseDownButtons = 0;
    });
    this.win.document.addEventListener('visibilitychange', () => {
      this.emojiController.handleVisibilityChange();
    });
    this.win.addEventListener('blur', () => {
      this.cellMouseDownButtons = 0;
      this.hintController.clearTransientOverlays();
      this.inputPan.resetTouchTracking();
    });

    const toggleMenu = (menu: Menu, menuEl: HTMLElement, keyboard: boolean) => {
      if (menu.isOpen()) {
        menu.close(false);
      } else {
        this.hintController.clearTransientOverlays();
        this.closeDropdownOverlays(menuEl);
        if (this.helpDialog.open) {
          this.helpDialog.close();
        }
        menu.open(keyboard);
      }
      this.syncOverlayPause();
    };
    const onOverlayClose = () => this.syncOverlayPause();
    elements.boardConfigMenu.setOnToggle(keyboard => {
      if (this.builder.isActive() && this.builderPanelPinned) {
        this.setBuilderPanelPinned(false);
        elements.boardConfigMenu.close(false);
        this.syncOverlayPause();
        return;
      }
      toggleMenu(elements.boardConfigMenu, elements.boardMenu, keyboard);
    });
    elements.boardConfigMenu.setOnClose(onOverlayClose);
    elements.boardConfigMenu.setIsPinned(
      () => this.builder.isActive() && this.builderPanelPinned,
    );
    const wheelChangeTimers = new Map<
      HTMLInputElement,
      ReturnType<typeof setTimeout>
    >();
    for (const input of [
      this.widthElement,
      this.heightElement,
      this.mineCountElement,
    ]) {
      input.addEventListener(
        'wheel',
        e => {
          if (
            !this.builder.isActive() ||
            !this.builderPanelPinned ||
            input.disabled
          ) {
            return;
          }
          e.preventDefault();
          const step = e.deltaY >= 0 ? -1 : 1;
          const min = input.min !== '' ? Number(input.min) : -Infinity;
          const max = input.max !== '' ? Number(input.max) : Infinity;
          const current = Number.isFinite(input.valueAsNumber)
            ? Math.trunc(input.valueAsNumber)
            : 0;
          const next = Math.min(Math.max(current + step, min), max);
          if (next === current) {
            return;
          }
          input.value = String(next);
          const prev = wheelChangeTimers.get(input);
          if (prev !== undefined) {
            clearTimeout(prev);
          }
          wheelChangeTimers.set(
            input,
            setTimeout(() => {
              wheelChangeTimers.delete(input);
              input.dispatchEvent(new Event('change', {bubbles: true}));
            }, 200),
          );
        },
        {passive: false},
      );
    }
    elements.practiceConfigMenu.setOnToggle(keyboard =>
      toggleMenu(elements.practiceConfigMenu, elements.practiceMenu, keyboard),
    );
    elements.practiceConfigMenu.setOnClose(onOverlayClose);
    elements.builderConfigMenu.setOnToggle(keyboard =>
      toggleMenu(elements.builderConfigMenu, elements.builderMenu, keyboard),
    );
    elements.builderConfigMenu.setOnClose(onOverlayClose);
    elements.settingsMenu.setOnToggle(keyboard =>
      toggleMenu(elements.settingsMenu, elements.settingsMenuElement, keyboard),
    );
    elements.settingsMenu.setOnClose(onOverlayClose);
    this.boardMenuPin.addEventListener('click', e => {
      e.stopPropagation();
      if (!this.builder.isActive()) return;
      const next = !this.builderPanelPinned;
      this.setBuilderPanelPinned(next);
      if (next) {
        elements.boardConfigMenu.close(false);
        this.boardMenuPin.focus();
      } else {
        elements.boardConfigMenu.open(false);
      }
      this.syncOverlayPause();
    });
    this.builderToggleBtn.addEventListener('click', () => {
      if (this.tournamentMode) return;
      if (this.builder.isActive()) {
        this.exitBuilderMode(true);
      } else {
        this.enterBuilderMode(true);
      }
    });
    elements.builderExitBtn.addEventListener('click', () => {
      this.exitBuilderMode(true);
    });
    const wireMenuClose = (id: string, close: () => void) => {
      win.document.getElementById(id)?.addEventListener('click', e => {
        e.stopPropagation();
        close();
      });
    };
    wireMenuClose('board_menu_close', () => {
      if (this.builder.isActive() && this.builderPanelPinned) {
        this.setBuilderPanelPinned(false);
      }
      elements.boardConfigMenu.close();
      elements.boardMenuPulldown.focus();
    });
    wireMenuClose('practice_menu_close', () => {
      elements.practiceConfigMenu.close();
      elements.practiceModeBadge.focus();
    });
    wireMenuClose('builder_menu_close', () => {
      elements.builderConfigMenu.close();
      elements.builderModeBadge.focus();
    });
    wireMenuClose('settings_menu_close', () => {
      elements.settingsMenu.close();
      elements.settingsMenuPulldown.focus();
    });
    wireMenuClose('share_menu_close', () => {
      this.hideShareMenu();
      elements.shareButton.focus();
      this.syncOverlayPause();
    });
    const openHelp = () => {
      this.hintController.clearTransientOverlays();
      this.closeDropdownOverlays();
      const targetHref = this.builder.isActive()
        ? './help.html#board-builder'
        : './help.html';
      for (const link of this.helpDialog.querySelectorAll<HTMLAnchorElement>(
        'a.help_full_link, a.help_full_inline_link',
      )) {
        link.href = targetHref;
      }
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
        const isBuilder = this.builder.isActive();
        const isBuilderView = isBuilder && this.builder.getMode() === 'VIEW';
        const firstItem = isBuilderView
          ? elements.shareViewCopy
          : elements.shareBoardCopy;
        if (e.shiftKey && e.target === firstItem) {
          this.hideShareMenu();
          elements.shareButton.focus();
          this.syncOverlayPause();
          e.preventDefault();
        } else if (
          !e.shiftKey &&
          ((isBuilder && e.target === elements.shareBuilderCopy) ||
            (!isBuilder && e.target === elements.shareViewCopy))
        ) {
          this.hideShareMenu();
          this.syncOverlayPause();
        }
      }
    });
    const toggleShare = () => {
      if (isVisible(elements.shareMenu)) {
        this.hideShareMenu();
      } else {
        this.hintController.clearTransientOverlays();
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
        if (
          this.builder.isActive() &&
          this.builder.getMode() === 'VIEW' &&
          mode === 'view' &&
          !this.builder.isViewValid()
        ) {
          this.builder.showToast(
            "Playable links don't work with an inconsistent board.",
          );
          return;
        }
        const startPos =
          this.game.getFirstClick() ??
          this.hintController.startHintPos ??
          this.preservedStartPos;
        const keepTournament =
          this.tournamentMode ||
          this.tournamentFinished ||
          ((mode === 'board' || mode === 'state') &&
            this.shareTournamentMode.checked);
        const setTempButtonLabel = (
          target: HTMLButtonElement,
          label: string,
        ) => {
          target.textContent = label;
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            target.textContent = defaultLabel;
          }, 1500);
        };
        const copyText = (href: string) => {
          const write = this.win.navigator.clipboard?.writeText(href);
          if (!write) {
            this.builder.showToast('Clipboard unavailable.');
            setTempButtonLabel(button, 'Error');
            return;
          }
          setTempButtonLabel(button, 'Copied!');
          if (this.builder.isActive()) {
            this.builder.showToast('Playable link copied!');
          }
          write.catch(err => {
            console.error('Failed to copy share link:', err);
            this.builder.showToast('Failed to copy link to clipboard.');
            setTempButtonLabel(button, 'Error');
          });
        };
        try {
          if (this.builder.isActive()) {
            copyText(
              mode === 'view'
                ? this.builder.buildViewPlayableUrl()
                : this.builder.buildPlayableUrl(mode === 'state'),
            );
            return;
          }
          if (
            (mode === 'board' || mode === 'state') &&
            keepTournament &&
            !this.tournamentFinished
          ) {
            const currentUrl = new URL(this.win.location.href);
            const rawBoardIdFromUrl = currentUrl.searchParams.get('b');
            const rawBoardId =
              this.tournamentBoardId ??
              (rawBoardIdFromUrl && !isTournamentToken(rawBoardIdFromUrl)
                ? rawBoardIdFromUrl
                : encodeBoardState(this.game.getBoardState()).boardId);
            const rawViewState =
              mode === 'board'
                ? startPos
                  ? encodeStartState(
                      this.game.getWidth(),
                      this.game.getHeight(),
                      startPos,
                    )
                  : undefined
                : (currentUrl.searchParams.get('s') ??
                  (this.game.isStarted()
                    ? encodeBoardState(this.game.getBoardState()).viewState
                    : undefined));
            const tokenPromise =
              mode === 'board' &&
              this.tournamentMode &&
              this.tournamentToken &&
              isTournamentToken(this.tournamentToken)
                ? Promise.resolve(this.tournamentToken)
                : this.tournamentStore.create({
                    boardId: rawBoardId,
                    viewState: rawViewState,
                  });
            void tokenPromise
              .then(token => {
                const href = buildShareUrl({
                  href: this.win.location.href,
                  mode,
                  includeTiming: false,
                  activePracticeLevel: undefined,
                  tournamentMode: true,
                  boardIdOverride: token,
                  omitStateParam: true,
                });
                copyText(href);
              })
              .catch(err => {
                console.error('Failed to build tournament share link:', err);
                this.builder.showToast('Failed to create share link.');
                setTempButtonLabel(button, 'Error');
              });
            return;
          }
          const href = buildShareUrl({
            href: this.win.location.href,
            mode,
            startViewState:
              mode === 'board' && startPos
                ? encodeStartState(
                    this.game.getWidth(),
                    this.game.getHeight(),
                    startPos,
                  )
                : undefined,
            includeTiming: this.game.isComplete() || this.game.isExploded(),
            activePracticeLevel: keepTournament
              ? undefined
              : this.activePracticeLevel,
            tournamentMode:
              mode === 'board' || mode === 'state'
                ? keepTournament
                : this.tournamentFinished,
            buildVisibleView:
              mode === 'view'
                ? () => this.buildCurrentVisibleView()
                : undefined,
          });
          copyText(href);
        } catch (err) {
          console.error('Failed to build share link:', err);
          this.builder.showToast('Failed to create share link.');
          setTempButtonLabel(button, 'Error');
        }
      });
    };
    wireCopyButton(elements.shareBoardCopy, 'board');
    wireCopyButton(elements.shareStateCopy, 'state');
    wireCopyButton(elements.shareViewCopy, 'view');
    {
      const defaultLabel = elements.shareReplayCopy.textContent ?? '';
      let resetTimer: ReturnType<typeof setTimeout> | undefined;
      const setTempLabel = (label: string) => {
        elements.shareReplayCopy.textContent = label;
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          elements.shareReplayCopy.textContent = defaultLabel;
        }, 1500);
      };
      elements.shareReplayCopy.addEventListener('click', () => {
        let href: string | undefined;
        try {
          href = this.buildReplayShareUrl();
        } catch (err) {
          console.error('Failed to encode replay link:', err);
          this.builder.showToast('Failed to create replay link.');
          setTempLabel('Error');
          return;
        }
        if (!href) {
          this.builder.showToast(
            'Replay unavailable for this game (missing full action history).',
          );
          return;
        }
        const write = this.win.navigator.clipboard?.writeText(href);
        if (!write) {
          this.builder.showToast('Clipboard unavailable.');
          setTempLabel('Error');
          return;
        }
        setTempLabel('Copied!');
        write.catch(err => {
          console.error('Failed to copy replay link:', err);
          this.builder.showToast('Failed to copy replay link to clipboard.');
          setTempLabel('Error');
        });
      });
    }
    {
      const defaultLabel = elements.shareBuilderCopy.textContent ?? '';
      let resetTimer: ReturnType<typeof setTimeout> | undefined;
      const setTempLabel = (label: string) => {
        elements.shareBuilderCopy.textContent = label;
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          elements.shareBuilderCopy.textContent = defaultLabel;
        }, 1500);
      };
      elements.shareBuilderCopy.addEventListener('click', () => {
        let href: string;
        try {
          href = this.builder.buildBuilderUrl();
        } catch (err) {
          console.error('Failed to build Builder link:', err);
          this.builder.showToast('Failed to create Builder link.');
          setTempLabel('Error');
          return;
        }
        const write = this.win.navigator.clipboard?.writeText(href);
        if (!write) {
          this.builder.showToast('Clipboard unavailable.');
          setTempLabel('Error');
          return;
        }
        this.builder.showToast('Builder link copied!');
        setTempLabel('Copied!');
        write.catch(err => {
          console.error('Failed to copy Builder link:', err);
          this.builder.showToast('Failed to copy Builder link to clipboard.');
          setTempLabel('Error');
        });
      });
    }
    {
      const copyDefault = elements.sharePngCopy.textContent ?? '';
      let copyTimer: ReturnType<typeof setTimeout> | undefined;
      elements.sharePngCopy.addEventListener('click', () => {
        void (async () => {
          try {
            const {blob, filename} = await this.exportCurrentBoardPng();
            const copied = await copyPngBlobToClipboard(this.win, blob);
            if (copied) {
              if (this.builder.isActive()) {
                this.builder.showToast('PNG copied to clipboard!');
              }
              elements.sharePngCopy.textContent = 'Copied!';
            } else {
              downloadPngBlob(this.win.document, blob, filename);
              if (this.builder.isActive()) {
                this.builder.showToast('Clipboard blocked — PNG downloaded.');
              }
              elements.sharePngCopy.textContent = 'Saved!';
            }
          } catch (e) {
            console.error('Failed to export PNG:', e);
            if (this.builder.isActive()) {
              this.builder.showToast('Failed to export PNG.');
            }
            elements.sharePngCopy.textContent = 'Error';
          }
          clearTimeout(copyTimer);
          copyTimer = setTimeout(() => {
            elements.sharePngCopy.textContent = copyDefault;
          }, 1500);
        })();
      });

      const saveDefault = elements.sharePngDownload.textContent ?? '';
      let saveTimer: ReturnType<typeof setTimeout> | undefined;
      elements.sharePngDownload.addEventListener('click', () => {
        void (async () => {
          try {
            const {blob, filename} = await this.exportCurrentBoardPng();
            downloadPngBlob(this.win.document, blob, filename);
            if (this.builder.isActive()) {
              this.builder.showToast('PNG downloaded!');
            }
            elements.sharePngDownload.textContent = 'Saved!';
          } catch (e) {
            console.error('Failed to export PNG:', e);
            if (this.builder.isActive()) {
              this.builder.showToast('Failed to export PNG.');
            }
            elements.sharePngDownload.textContent = 'Error';
          }
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            elements.sharePngDownload.textContent = saveDefault;
          }, 1500);
        })();
      });
    }
    {
      const asciiDefault = elements.shareAsciiCopy.textContent ?? '';
      let asciiTimer: ReturnType<typeof setTimeout> | undefined;
      elements.shareAsciiCopy.addEventListener('click', () => {
        try {
          const spec = this.builder.exportAsciiSpec();
          const write = this.win.navigator.clipboard?.writeText(spec);
          if (!write) {
            this.builder.showToast('Clipboard unavailable.');
            elements.shareAsciiCopy.textContent = 'Error';
          } else {
            this.builder.showToast('ASCII spec copied!');
            elements.shareAsciiCopy.textContent = 'Copied!';
            write.catch(err => {
              console.error('Failed to copy ASCII spec:', err);
              this.builder.showToast('Failed to copy ASCII spec.');
              elements.shareAsciiCopy.textContent = 'Error';
            });
          }
        } catch (e) {
          console.error('Failed to export ASCII spec:', e);
          this.builder.showToast('Failed to export ASCII spec.');
          elements.shareAsciiCopy.textContent = 'Error';
        }
        clearTimeout(asciiTimer);
        asciiTimer = setTimeout(() => {
          elements.shareAsciiCopy.textContent = asciiDefault;
        }, 1500);
      });

      const asciiDialog = win.document.getElementById(
        'ascii_dialog',
      ) as HTMLDialogElement | null;
      const asciiInput = win.document.getElementById(
        'ascii_input',
      ) as HTMLTextAreaElement | null;
      const asciiError = win.document.getElementById('ascii_error');
      const closeAsciiDialog = () => {
        if (asciiDialog?.open) asciiDialog.close();
        this.syncOverlayPause();
      };
      asciiDialog?.addEventListener('close', () => {
        this.syncOverlayPause();
      });
      elements.shareAsciiImport.addEventListener('click', () => {
        this.hideShareMenu();
        if (asciiError) {
          asciiError.textContent = '';
          asciiError.hidden = true;
        }
        if (asciiInput) asciiInput.value = '';
        asciiDialog?.showModal();
        asciiInput?.focus();
      });
      win.document
        .getElementById('ascii_close_button')
        ?.addEventListener('click', closeAsciiDialog);
      win.document
        .getElementById('ascii_cancel_button')
        ?.addEventListener('click', closeAsciiDialog);
      win.document
        .getElementById('ascii_load_button')
        ?.addEventListener('click', () => {
          const result = this.builder.importAsciiSpec(asciiInput?.value ?? '');
          if (result.ok) {
            closeAsciiDialog();
          } else if (asciiError) {
            asciiError.textContent = result.error;
            asciiError.hidden = false;
          }
        });
    }
    elements.openInBuilderLink.addEventListener('click', e => {
      if (this.tournamentMode) {
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      this.closeDropdownOverlays();
      this.syncOverlayPause();
      this.enterBuilderMode(true);
    });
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
      if (e.defaultPrevented || e.altKey || e.metaKey) return;
      if (
        !this.hasOpenOverlay() &&
        !this.builder.isActive() &&
        this.win.document.activeElement === this.win.document.body &&
        this.previousActiveCell &&
        isBoardNavKey(e.key)
      ) {
        this.handleCellKeyEvent(e, this.previousActiveCell);
        return;
      }
      if (e.ctrlKey) return;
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
        !this.hasOpenOverlay() &&
        !this.builder.isActive()
      ) {
        e.preventDefault();
        this.togglePause();
        return;
      }
      if (
        (e.key === 'g' || e.key === 'G') &&
        !inTextInput &&
        !this.hasOpenOverlay() &&
        !this.builder.isActive()
      ) {
        if (this.enableAutoFlagElement.checked) {
          e.preventDefault();
          this.hintController.autoFlagDirectBasicMines();
          return;
        }
      }
      if (
        e.code === 'Space' &&
        !inTextInput &&
        !this.hasOpenOverlay() &&
        !this.builder.isActive() &&
        this.inputPan.hasMinefieldOverflow()
      ) {
        this.inputPan.spacePanKeyHeld = true;
        this.bodyElement.classList.add('space_pan');
        e.preventDefault();
        return;
      }
      if (
        !this.hasOpenOverlay() &&
        !this.builder.isActive() &&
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
      if (this.builder.isActive()) {
        this.builder.handleReset();
      } else if (this.activePracticeLevel !== undefined) {
        this.startPracticeGame(this.activePracticeLevel);
      } else {
        this.rebuildMineField();
      }
    });

    // read in the current settings, if available
    let settings: ConfigState | null = null;
    try {
      settings = JSON.parse(
        win.localStorage?.getItem('settings') ?? 'null',
      ) as ConfigState | null;
    } catch (err) {
      console.error('Failed to read saved settings:', err);
    }
    this.setSettings(settings);

    // initialize the tabIndex for the menus
    elements.boardConfigMenu.ensureState();
    elements.practiceConfigMenu.ensureState();
    elements.settingsMenu.ensureState();

    // preload fonts, SVGs, and emoji animations before revealing the board
    this.resourcesReady = this.emojiController.preloadResources();

    // perform the initial game build
    const initialCriteria = parseCriteriaParam(
      new URL(win.location.href).searchParams.get('c'),
    );
    if (initialBuilderMode) {
      this.setPracticeMode(initialPracticeLevel);
      if (view && !boardId) {
        try {
          const initialView = decodeView(view);
          this.activeHighlights = this.parseHighlightsParam(
            this.pendingHighlightsRaw,
            initialView.width,
            initialView.height,
          );
          this.pendingHighlightsRaw = undefined;
          this.enterBuilderViewMode(false, initialView, this.activeHighlights, {
            requireNoGuess: initialCriteria.noGuess,
          });
          void this.resourcesReady.then(() => {
            this.minefieldBoardWrapper.classList.remove('blank');
          });
        } catch (e) {
          console.error('Failed to decode view for Builder:', e);
          this.pendingHighlightsRaw = undefined;
          this.enterBuilderMode(
            false,
            {
              width: 9,
              height: 9,
              cellData: Array.from({length: 81}, () => ({
                isMine: false,
                openState: 0,
              })),
            },
            undefined,
            undefined,
          );
          void this.resourcesReady.then(() => {
            this.minefieldBoardWrapper.classList.remove('blank');
          });
        }
      } else {
        let initialState: KnownBoardState | undefined;
        if (boardId) {
          try {
            initialState = decodeBoardState({boardId, viewState});
          } catch (e) {
            console.error('Failed to decode board for Builder:', e);
          }
        }
        const fallbackState: KnownBoardState = initialState ?? {
          width: 9,
          height: 9,
          cellData: Array.from({length: 81}, () => ({
            isMine: false,
            openState: 0,
          })),
        };
        this.activeHighlights = this.parseHighlightsParam(
          this.pendingHighlightsRaw,
          fallbackState.width,
          fallbackState.height,
        );
        this.pendingHighlightsRaw = undefined;
        this.enterBuilderMode(
          false,
          fallbackState,
          initialState?.startPos,
          this.activeHighlights,
        );
        void this.resourcesReady.then(() => {
          this.minefieldBoardWrapper.classList.remove('blank');
        });
      }
    } else if (boardId && initialReplayParam && !initialBuilderMode) {
      this.setPracticeMode(
        initialTournamentMode ? undefined : initialPracticeLevel,
      );
      try {
        const rawBoard = decodeBoardState({boardId});
        const decodedTiming = timing ? decodeTiming(timing) : undefined;
        const totalMs = Math.max(
          0,
          Math.round(decodedTiming?.accumulatedElapsedTime ?? 0),
        );
        const replayData = decodeReplay(initialReplayParam, rawBoard, totalMs);
        this.rebuildMineField(
          boardId,
          undefined,
          undefined,
          initialTournamentMode ? undefined : initialPracticeLevel,
        );
        if (initialTournamentMode) {
          this.tournamentFinished = true;
          this.syncTournamentBadge(replayData.isLoss ? 'LOST' : 'WON');
        }
        this.enterReplayMode(
          rawBoard,
          replayData.actions,
          replayData.isLoss,
          totalMs,
        );
      } catch (e) {
        console.error('Failed to load replay from URL:', e);
        this.builder.showToast('Invalid or incompatible Replay link.');
        this.rebuildMineField(boardId, viewState);
      }
    } else if (boardId) {
      this.replayIncomplete = Boolean(viewState);
      this.setPracticeMode(
        initialTournamentMode ? undefined : initialPracticeLevel,
      );
      this.rebuildMineField(
        boardId,
        viewState,
        undefined,
        initialTournamentMode ? undefined : initialPracticeLevel,
      );
      if (initialTournamentMode) {
        this.activateTournamentFromLoadedBoard(
          boardId,
          viewState,
          initialTournamentToken,
        );
      }
    } else if (view) {
      this.setPracticeMode(initialPracticeLevel);
      try {
        const initialView = decodeView(view);
        this.activeHighlights = this.parseHighlightsParam(
          this.pendingHighlightsRaw,
          initialView.width,
          initialView.height,
        );
        this.pendingHighlightsRaw = undefined;
        this.game.applyViewBoardState(initialView, undefined, {
          noGuess: initialCriteria.noGuess,
        });
        this.requestBoardEncode();
      } catch (e) {
        console.error('Failed to load view from URL:', e);
        this.pendingHighlightsRaw = undefined;
        this.rebuildMineField();
        if (initialCriteria.noGuess) {
          this.builder.showToast(
            'No no-guess board matches this link (it may already require a guess).',
            4000,
          );
        }
      }
    } else if (initialPracticeLevel !== undefined) {
      this.pendingHighlightsRaw = undefined;
      this.startPracticeGame(initialPracticeLevel);
    } else {
      this.pendingHighlightsRaw = undefined;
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
    if (initialBlockedNotice) {
      this.builder.showToast(initialBlockedNotice);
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
        if (this.replayApplyingStep || this.replayActive) return;
        this.invalidatePlaySolverCache();
        this.lastDisplayedRemainingDifficulty = undefined;
        this.stopAutoPlay();
        this.clearHintOverlays();
        if (this.tournamentMode) {
          this.finishTournamentGame('WON');
        }
        this.updateResetFace();
        this.updateBoardStats();
        // use settimeout to allow the event queu to flush before rendering
        // the "complete" state. This allows the board_id to be properly set
        // *without* all the exposed flags.
        setTimeout(() => {
          if (this.replayActive) return;
          this.game.exposeCompletedBoard();
          this.bodyElement.classList.add('complete');
          this.updateBoardStats();
        }, 0);
        break;
      case BoardEventType.UNCOMPLETE:
        this.invalidatePlaySolverCache();
        this.bodyElement.classList.remove('complete');
        this.schedulePlayRemainingDifficulty();
        break;
      case BoardEventType.EXPLODE:
        if (this.replayApplyingStep || this.replayActive) return;
        this.invalidatePlaySolverCache();
        this.lastDisplayedRemainingDifficulty = undefined;
        this.stopAutoPlay();
        this.clearHintOverlays();
        if (this.tournamentMode) {
          this.finishTournamentGame('LOST');
        }
        this.updateResetFace();
        this.updateBoardStats();
        // use settimeout to allow the event queu to flush before rendering
        // the "explode" state. This allows the board_id to be properly set
        // *without* all the exposed mines.
        setTimeout(() => {
          if (this.replayActive) return;
          this.game.exposeExplodedBoard();
          this.bodyElement.classList.add('explode');
          this.updateBoardStats();
        }, 0);
        break;
      case BoardEventType.UNEXPLODE:
        this.invalidatePlaySolverCache();
        this.bodyElement.classList.remove('explode');
        this.game.clearWrongStates();
        this.syncMobileHintOverlays();
        this.schedulePlayRemainingDifficulty();
        break;
      case BoardEventType.TIME_ELAPSED:
        this.updateTimer();
        break;
      case BoardEventType.RESET: {
        const sameDims =
          this.boardWidth === this.game.getWidth() &&
          this.cellElements.length ===
            this.game.getWidth() * this.game.getHeight();
        const isDecoding = Boolean(e.attributes?.['DECODING']);
        const prevScrollLeft = this.minefieldScrollElement.scrollLeft;
        const prevScrollTop = this.minefieldScrollElement.scrollTop;
        this.invalidatePlaySolverCache();
        this.lastDisplayedRemainingDifficulty = undefined;
        this.updateMinesRemaining();
        this.updateTimer();
        this.updateBoardStats();
        this.updateResetFace();
        this.resetBoard();
        this.clearHintOverlays();
        this.syncMobileHintOverlays();
        if (isDecoding && sameDims) {
          this.syncOverScroll(false);
          this.minefieldScrollElement.scrollLeft = prevScrollLeft;
          this.minefieldScrollElement.scrollTop = prevScrollTop;
        } else {
          this.syncOverScroll(true);
        }
        if (this.activePracticeLevel === undefined) {
          this.widthElement.value = String(this.game.getWidth());
          this.heightElement.value = String(this.game.getHeight());
          this.mineCountElement.value = String(this.game.getMineCount());
        }
        if (!e.attributes?.['DECODING']) {
          if (this.replayActive) {
            this.exitReplayMode();
          }
          this.replayActions = [];
          this.replayIncomplete = false;
          this.autoPlay.clearBackStack();
          if (this.tournamentMode || this.tournamentFinished) {
            this.exitTournamentMode();
          }
          this.bodyElement.classList.remove('in_progress');
          this.bodyElement.classList.remove('explode');
          this.bodyElement.classList.remove('complete');
          this.bodyElement.classList.remove('fate-failed');
          clearTimeout(this.fateFailedTimer);
          this.hintController.startHintPos = undefined;
          this.preservedStartPos = undefined;
          this.updateBoardId();
        } else {
          this.applyStartHint();
        }
        this.updateMobileFlagModeButton();
        void this.resourcesReady.then(() => {
          this.minefieldBoardWrapper.classList.remove('blank');
        });
        break;
      }
      case BoardEventType.FIRST_MOVE:
        this.clearStartHint();
        this.bodyElement.classList.add('in_progress');
        if (this.tournamentMode) {
          this.incrementTournamentAttempt();
        }
        this.updateBoardStats();
        this.syncOverScroll();
        this.updateMobileFlagModeButton();
        break;
      case BoardEventType.CELLS_OPENED:
        this.invalidatePlaySolverCache();
        this.requestBoardEncode(e.attributes);
        if (!this.autoPlay.isRunningUntil()) {
          this.updateResetFace();
          this.updateBoardStats();
          this.schedulePlayRemainingDifficulty();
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
          elem.textContent = cell.value.toString();
          elem.classList.add('n' + cell.value);
        }
        break;
      case CellEventType.CLOSE:
        this.invalidatePlaySolverCache();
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
        }
        elem.classList.add(cell.isWall ? 'wall' : 'closed');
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
      this.builderConfigMenu.isOpen() ||
      this.settingsMenu.isOpen()
    );
  }

  private hasOpenOverlay(): boolean {
    return this.helpDialog.open || this.hasOpenDropdown();
  }

  private syncOverlayPause(): void {
    this.menuBackdrop.hidden = !this.hasOpenDropdown();
    this.emojiController.syncStaticEmojiVisibility();
    if (this.builder.isActive() || this.tournamentMode) {
      return;
    }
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
    if (except !== this.builderMenu) {
      this.builderConfigMenu.close(false);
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

  private setBuilderPanelPinned(pinned: boolean): void {
    this.builderPanelPinned = pinned;
    this.bodyElement.classList.toggle('builder-panel-pinned', pinned);
    this.boardMenuPin.setAttribute('aria-pressed', String(pinned));
    this.boardConfigMenu.ensureState();
  }

  private setElementTooltip(el: HTMLElement, text: string | undefined): void {
    el.removeAttribute('title');
    if (text) {
      el.dataset['tooltip'] = text;
    } else {
      delete el.dataset['tooltip'];
    }
  }

  private parseHighlightsParam(
    raw: string | null | undefined,
    width: number,
    height: number,
  ): HighlightBoardState | undefined {
    if (!raw) return undefined;
    try {
      return decodeHighlights(raw, width, height);
    } catch (e) {
      console.error('Failed to decode highlights from URL:', e);
      return undefined;
    }
  }

  private applyHighlightUrlParam(url: URL): void {
    const encoded = this.activeHighlights
      ? encodeHighlights(this.activeHighlights)
      : undefined;
    if (encoded) {
      url.searchParams.set('h', encoded);
    } else {
      url.searchParams.delete('h');
    }
  }

  private syncShowHighlights(): void {
    this.bodyElement.classList.toggle(
      'hide-highlights',
      !this.showHighlightsElement.checked,
    );
  }

  private applyPlayHighlights(): void {
    const hl = this.activeHighlights;
    const w = this.game.getWidth();
    const h = this.game.getHeight();
    const matches =
      hl !== undefined &&
      hl.width === w &&
      hl.height === h &&
      hl.cells.length === this.cellElements.length &&
      hl.cells.some(c => c.kind !== 'none');
    this.bodyElement.classList.toggle('has-highlights', matches);
    for (let i = 0; i < this.cellElements.length; i++) {
      applyHighlightCellStyle(
        this.cellElements[i],
        matches ? hl!.cells[i] : undefined,
      );
    }
    if (!matches) {
      this.bodyElement.classList.remove('hide-highlights');
    } else {
      this.syncShowHighlights();
    }
  }

  private syncShowBuilderMode(): void {
    this.bodyElement.classList.toggle(
      'hide-builder-entry',
      !this.showBuilderModeElement.checked,
    );
  }

  private syncBuilderValidity(status: ViewValidity): void {
    const valid = status === 'valid';
    const isViewBuilder =
      this.builder.isActive() && this.builder.getMode() === 'VIEW';
    const playTip =
      status === 'unknown'
        ? 'Play is unavailable because the solver timed out generating a matching board.'
        : "Play doesn't work with an inconsistent board.";
    const shareTip =
      status === 'unknown'
        ? 'Playable links are unavailable because the solver timed out generating a matching board.'
        : "Playable links don't work with an inconsistent board.";
    this.builderToggleBtn.disabled = !valid;
    this.builderExitBtn.disabled = !valid;
    this.shareViewCopy.disabled = isViewBuilder && !valid;
    if (this.builder.isActive()) {
      const tip = valid ? 'Play this board' : playTip;
      this.setElementTooltip(this.builderToggleBtn, tip);
      this.builderToggleBtn.setAttribute('aria-label', tip);
      this.setElementTooltip(this.builderExitBtn, valid ? undefined : playTip);
      this.setElementTooltip(
        this.shareViewCopy,
        isViewBuilder && !valid ? shareTip : undefined,
      );
    } else {
      this.setElementTooltip(
        this.builderToggleBtn,
        'Edit this board in Board Builder',
      );
      this.builderToggleBtn.setAttribute(
        'aria-label',
        'Edit this board in Board Builder',
      );
      this.setElementTooltip(this.builderExitBtn, undefined);
      this.setElementTooltip(this.shareViewCopy, undefined);
    }
  }

  handleMineScribeImport(board: MineScribeBoard): void {
    const converted = convertMineScribeBoard(board);
    this.enterBuilderViewMode(false, converted.viewState);
    this.builder.setConfidenceData(
      converted.confidence,
      converted.autoPickMineCount,
    );
    this.win.history.replaceState({}, '', this.builder.buildBuilderUrl());
    void this.resourcesReady.then(() => {
      this.minefieldBoardWrapper.classList.remove('blank');
    });
  }

  handleMineScribeInvalid(reason: string): void {
    if (!this.builder.isActive()) {
      this.enterBuilderMode(false, {
        width: 9,
        height: 9,
        cellData: Array.from({length: 81}, () => ({
          isMine: false,
          openState: 0,
        })),
      });
      void this.resourcesReady.then(() => {
        this.minefieldBoardWrapper.classList.remove('blank');
      });
    }
    this.builder.showPersistentError(`Invalid MineScribe import: ${reason}`);
  }

  private enterBuilderViewMode(
    pushHistory: boolean,
    viewState: {
      width: number;
      height: number;
      mineCount: number;
      cells: ViewCell[];
    },
    highlightsOverride?: HighlightBoardState,
    options?: {requireNoGuess?: boolean},
  ): void {
    if (this.tournamentMode || this.tournamentFinished) {
      this.exitTournamentMode();
    }
    this.stopAutoPlay(true);
    this.terminatePlaySolverWorker();
    this.clearHintOverlays();
    this.pausedByOverlay = false;
    this.closeDropdownOverlays();
    if (this.helpDialog.open) {
      this.helpDialog.close();
    }
    this.bodyElement.classList.remove('paused');
    this.game.pause();

    this.builder.activateView(
      viewState,
      highlightsOverride ?? this.activeHighlights,
      options,
    );
    this.builderToggleBtn.setAttribute('aria-pressed', 'true');
    this.syncBuilderValidity(this.builder.getViewValidity());
    this.timerDisplay.setValue('---');
    this.setBuilderPanelPinned(this.win.innerWidth > 820);
    this.boardConfigMenu.ensureState();
    this.builderConfigMenu.ensureState();
    this.syncResetEmojiAnimation();
    this.syncMobileUndoButton();
    this.syncOverlayPause();

    if (pushHistory) {
      this.win.history.pushState({}, '', this.builder.buildBuilderUrl());
    }
    this.builder.initHistorySession();
  }

  private enterBuilderMode(
    pushHistory: boolean,
    stateOverride?: KnownBoardState,
    startPosOverride?: Position,
    highlightsOverride?: HighlightBoardState,
  ): void {
    if (!stateOverride && !startPosOverride) {
      const currentParams = new URL(this.win.location.href).searchParams;
      if (currentParams.has('v') && !currentParams.has('b')) {
        this.enterBuilderViewMode(
          pushHistory,
          this.buildCurrentVisibleView(),
          highlightsOverride ?? this.activeHighlights,
        );
        return;
      }
    }
    if (this.tournamentMode || this.tournamentFinished) {
      this.exitTournamentMode();
    }
    this.stopAutoPlay(true);
    this.terminatePlaySolverWorker();
    this.clearHintOverlays();
    this.pausedByOverlay = false;
    this.closeDropdownOverlays();
    if (this.helpDialog.open) {
      this.helpDialog.close();
    }
    this.bodyElement.classList.remove('paused');
    this.game.pause();

    const state = stateOverride ?? this.game.getBoardState();
    const startPos =
      startPosOverride ??
      this.game.getFirstClick() ??
      this.hintController.startHintPos ??
      this.preservedStartPos;
    this.preservedStartPos = startPos ? {...startPos} : undefined;

    this.builder.activate(
      state,
      startPos,
      highlightsOverride ?? this.activeHighlights,
    );
    this.builderToggleBtn.setAttribute('aria-pressed', 'true');
    this.syncBuilderValidity('valid');
    this.timerDisplay.setValue('---');
    this.setBuilderPanelPinned(this.win.innerWidth > 820);
    this.boardConfigMenu.ensureState();
    this.builderConfigMenu.ensureState();
    this.syncResetEmojiAnimation();
    this.syncMobileUndoButton();
    this.syncOverlayPause();

    if (pushHistory) {
      this.win.history.pushState({}, '', this.builder.buildBuilderUrl());
    }
    this.builder.initHistorySession();
  }

  private exitBuilderMode(pushHistory: boolean): void {
    if (!this.builder.isActive()) {
      return;
    }
    if (!this.builder.isViewValid()) {
      this.builder.showToast("Play doesn't work with an inconsistent board.");
      return;
    }
    const isViewMode = this.builder.getMode() === 'VIEW';
    if (isViewMode) {
      const noGuess = this.builder.getRequireNoGuess();
      const snap = this.builder.getStashedBoardSnapshot();
      if (!noGuess && snap) {
        this.finishExitBuilderToBoard(
          pushHistory,
          snap.state,
          snap.startPos,
          false,
        );
        return;
      }
      void this.exitBuilderFromViewAsync(pushHistory);
      return;
    }
    this.finishExitBuilderToBoard(pushHistory);
  }

  private async exitBuilderFromViewAsync(pushHistory: boolean): Promise<void> {
    const noGuess = this.builder.getRequireNoGuess();
    const snap = this.builder.getStashedBoardSnapshot();
    const res = await this.builder.sampleCurrentViewBoard();
    if (!this.builder.isActive() || this.builder.getMode() !== 'VIEW') {
      return;
    }
    if (!res.ok || !res.state) {
      this.builder.showToast(
        this.builder.formatSampleFailureToast(res.reason, noGuess),
      );
      return;
    }
    if (res.reused && snap) {
      this.finishExitBuilderToBoard(
        pushHistory,
        snap.state,
        snap.startPos,
        false,
      );
      return;
    }
    const nextViewUrl = this.builder.buildViewPlayableUrl();
    const result = this.builder.deactivate();
    this.activeHighlights = result.highlights;
    if (result.highlights) {
      this.showHighlightsElement.checked = true;
    }
    this.setBuilderPanelPinned(false);
    this.builderConfigMenu.close(false);
    this.closeDropdownOverlays();
    if (result.dirty && this.activePracticeLevel !== undefined) {
      this.setPracticeMode(undefined);
    }
    this.resetBuilderExitUi();
    this.preservedStartPos = undefined;
    this.hintController.startHintPos = undefined;
    this.game.applyBoardState(res.state, {DECODING: true});
    this.resetBoard();
    this.syncDomCellsFromGame();
    this.syncBoardStateUi(false);
    this.boardConfigMenu.ensureState();
    this.syncResetEmojiAnimation();
    this.syncOverlayPause();
    if (pushHistory && nextViewUrl) {
      this.win.history.pushState({}, '', nextViewUrl);
    }
  }

  private resetBuilderExitUi(): void {
    this.builderToggleBtn.disabled = false;
    this.builderExitBtn.disabled = false;
    this.shareViewCopy.disabled = false;
    this.builderToggleBtn.setAttribute('aria-pressed', 'false');
    this.setElementTooltip(
      this.builderToggleBtn,
      'Edit this board in Board Builder',
    );
    this.builderToggleBtn.setAttribute(
      'aria-label',
      'Edit this board in Board Builder',
    );
    this.setElementTooltip(this.builderExitBtn, undefined);
    this.setElementTooltip(this.shareViewCopy, undefined);
  }

  private finishExitBuilderToBoard(
    pushHistory: boolean,
    stateOverride?: KnownBoardState,
    startPosOverride?: Position,
    resetTimingIfDirty = false,
  ): void {
    const result = this.builder.deactivate();
    this.activeHighlights = result.highlights;
    if (result.highlights) {
      this.showHighlightsElement.checked = true;
    }
    this.setBuilderPanelPinned(false);
    this.builderConfigMenu.close(false);
    this.closeDropdownOverlays();

    if (result.dirty && this.activePracticeLevel !== undefined) {
      this.setPracticeMode(undefined);
    }

    this.resetBuilderExitUi();

    const state =
      stateOverride ?? (result.mode === 'BOARD' ? result.state : undefined);
    if (!state) {
      return;
    }
    const startPos =
      startPosOverride ??
      (result.mode === 'BOARD' ? result.startPos : undefined);
    const dirty = result.dirty || resetTimingIfDirty;

    this.preservedStartPos = startPos ? {...startPos} : undefined;
    this.hintController.startHintPos = startPos;
    this.game.applyBoardState(state, {DECODING: true});
    // Reset timing after structural edits; otherwise seamlessly resume the
    // paused clock from where Play left off.
    if (dirty) {
      this.game.setTiming(
        0,
        this.game.isStarted() &&
          !this.game.isComplete() &&
          !this.game.isExploded()
          ? Date.now()
          : undefined,
      );
    } else {
      this.game.resume();
    }
    // Always rebuild the DOM from the engine state so Builder-only classes
    // (.open/.mine in Mines mode, .translucent_count, data-count, .selected)
    // are wiped even when `applyBoardState` reuses the existing WASM board.
    this.resetBoard();
    this.syncDomCellsFromGame();
    this.syncBoardStateUi(false);
    if (!this.game.isStarted()) {
      this.applyStartHint();
    }
    this.boardConfigMenu.ensureState();
    this.syncResetEmojiAnimation();
    this.syncOverlayPause();

    if (pushHistory) {
      const encoded = encodeBoardState(this.game.getBoardState());
      const {url} = buildBoardUrl({
        href: this.win.location.href,
        state: encoded,
        accumulatedElapsedTime: this.game.getAccumulatedElapsedTime(),
        startTime: this.game.getStartTime(),
        activePracticeLevel: this.activePracticeLevel,
        builderMode: false,
      });
      this.applyHighlightUrlParam(url);
      this.win.history.pushState({}, '', url);
    }
  }

  private updateBuilderLink(id: string): HTMLAnchorElement | null {
    const builderLink = this.win.document.getElementById(
      id,
    ) as HTMLAnchorElement | null;
    if (builderLink) {
      if (this.tournamentMode) {
        builderLink.setAttribute('href', '#');
        return builderLink;
      }
      const target = new URL(this.win.location.href);
      target.searchParams.delete('builder');
      target.searchParams.delete('t');
      target.searchParams.set('m', 'b');
      const startPos =
        this.game.getFirstClick() ??
        this.hintController.startHintPos ??
        this.preservedStartPos;
      target.searchParams.delete('start');
      if (this.game.isStarted()) {
        const boardState = this.game.getBoardState();
        if (startPos) {
          boardState.startPos = startPos;
        }
        const encoded = encodeBoardState(boardState);
        target.searchParams.set('b', encoded.boardId);
        if (encoded.viewState) {
          target.searchParams.set('s', encoded.viewState);
        } else {
          target.searchParams.delete('s');
        }
      } else if (startPos) {
        const startViewState = encodeStartState(
          this.game.getWidth(),
          this.game.getHeight(),
          startPos,
        );
        if (startViewState) {
          target.searchParams.set('s', startViewState);
        }
      }
      this.applyHighlightUrlParam(target);
      builderLink.href = target.toString();
    }
    return builderLink;
  }

  private showShareMenu(): void {
    const isBuilder = this.builder.isActive();
    const isViewBuilder = isBuilder && this.builder.getMode() === 'VIEW';
    const isViewValid = !isViewBuilder || this.builder.isViewValid();
    this.shareStateCopy.disabled = this.tournamentMode || this.replayActive;
    this.shareViewCopy.disabled =
      this.tournamentMode || (isViewBuilder && !isViewValid);
    const canCopyReplay =
      !isBuilder &&
      !this.tournamentMode &&
      (this.replayActive ||
        (!this.replayIncomplete && this.replayActions.length > 0));
    this.shareReplayCopy.disabled = !canCopyReplay;
    this.shareTournamentMode.checked =
      this.tournamentMode || this.tournamentFinished;
    this.shareTournamentMode.disabled =
      this.tournamentMode || this.tournamentFinished || this.replayActive;
    const builderLink = this.updateBuilderLink('open_in_builder_link');
    if (builderLink) {
      builderLink.tabIndex =
        isBuilder || this.tournamentMode || !this.showBuilderModeElement.checked
          ? -1
          : 0;
    }
    show(this.shareMenu);
    this.shareBoardCopy.tabIndex = isViewBuilder ? -1 : 0;
    this.shareStateCopy.tabIndex =
      isViewBuilder || this.tournamentMode || this.replayActive ? -1 : 0;
    this.shareViewCopy.tabIndex =
      !this.tournamentMode && (!isBuilder || isViewBuilder) && isViewValid
        ? 0
        : -1;
    this.shareReplayCopy.tabIndex = canCopyReplay ? 0 : -1;
    this.shareTournamentMode.tabIndex =
      isViewBuilder ||
      this.tournamentMode ||
      this.tournamentFinished ||
      this.replayActive
        ? -1
        : 0;
    this.shareBuilderCopy.tabIndex = isBuilder ? 0 : -1;
    this.sharePngCopy.tabIndex = 0;
    this.sharePngDownload.tabIndex = 0;
    this.shareAsciiCopy.tabIndex = isBuilder ? 0 : -1;
    this.shareAsciiImport.tabIndex = isBuilder ? 0 : -1;
    if (isViewBuilder) {
      (isViewValid ? this.shareViewCopy : this.shareBuilderCopy).focus();
    } else {
      this.shareBoardCopy.focus();
    }
  }

  private hideShareMenu(): void {
    const builderLink = this.win.document.getElementById(
      'open_in_builder_link',
    ) as HTMLAnchorElement | null;
    if (builderLink) {
      builderLink.tabIndex = -1;
    }
    hide(this.shareMenu);
    this.shareBoardCopy.tabIndex = -1;
    this.shareStateCopy.tabIndex = -1;
    this.shareViewCopy.tabIndex = -1;
    this.shareReplayCopy.tabIndex = -1;
    this.shareTournamentMode.tabIndex = -1;
    this.shareBuilderCopy.tabIndex = -1;
    this.sharePngCopy.tabIndex = -1;
    this.sharePngDownload.tabIndex = -1;
    this.shareAsciiCopy.tabIndex = -1;
    this.shareAsciiImport.tabIndex = -1;
  }

  private async exportCurrentBoardPng(): Promise<{
    blob: Blob;
    filename: string;
  }> {
    const isBuilder = this.builder.isActive();
    const dims = isBuilder
      ? this.builder.getDimensions()
      : {width: this.game.getWidth(), height: this.game.getHeight()};
    const doc = this.win.document;
    const minesText = [1, 2, 3]
      .map(i => doc.getElementById(`mines_remaining_${i}`)?.textContent ?? '')
      .join('');
    const timerText = [1, 2, 3]
      .map(i => doc.getElementById(`timer_${i}`)?.textContent ?? '')
      .join('');
    const emojiSrc = resolveResetStaticSvgPath({
      ...this.getResetEmojiState(),
      isPaused: this.isPaused() && !this.pausedByOverlay,
    });
    const isFinishedGame =
      !isBuilder &&
      (this.game.isComplete() ||
        this.game.isExploded() ||
        (this.replayActive &&
          this.replayStep === this.replayDataActions.length));
    const finishedMs = this.replayActive
      ? this.replayTotalMs
      : this.game.getTimeElapsed();
    const startDiff = isBuilder
      ? this.builder.getDifficultyScore()
      : this.game.getBoardStats()?.difficultyScore;
    const stampParts: string[] = [];
    if (this.tournamentMode || this.tournamentFinished) {
      stampParts.push(
        isFinishedGame
          ? `${this.formatTournamentStamp()} · ${formatExactDuration(finishedMs)}`
          : this.formatTournamentStamp(),
      );
    } else if (isFinishedGame) {
      stampParts.push(`Time: ${formatExactDuration(finishedMs)}`);
    }
    if (startDiff !== undefined) {
      stampParts.push(`Difficulty: ${startDiff.toFixed(2)}`);
    }
    const footerStamp =
      stampParts.length > 0 ? stampParts.join(' · ') : undefined;
    const blob = await exportBoardToPngBlob({
      win: this.win,
      gridEl: this.mineFieldBoard,
      width: dims.width,
      height: dims.height,
      minesText,
      timerText,
      emojiSrc,
      isBuilder,
      hideHighlights: this.bodyElement.classList.contains('hide-highlights'),
      altProbsActive: this.bodyElement.classList.contains('builder-alt-probs'),
      probsOverHighlights: this.bodyElement.classList.contains(
        'builder-probs-over-highlights',
      ),
      footerStamp,
    });
    return {
      blob,
      filename: `minesweeper-${dims.width}x${dims.height}.png`,
    };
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
        if (cell.isWall) {
          cells.push({kind: 'wall'});
        } else if (cell.isOpened) {
          if (cell.value === CellVisibleState.MINE) {
            cells.push({kind: 'mine'});
          } else if (cell.value >= 0) {
            cells.push({kind: 'opened', adjacentMines: cell.value});
          } else {
            cells.push({kind: 'unknown'});
          }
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
    if (!pos || this.game.getCellState(pos).isWall) {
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
        this.inputPan.clearLongPressTimer();
        this.inputPan.longPressTriggered = false;
        this.cellMouseDownButtons |= event.buttons;
        this.cellMouseReleasedButtons = 0;
        if (event.buttons & 1 || event.buttons & 4) {
          if (this.isOpenOnPressActive()) {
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
            if (
              this.mobileControlsElement.checked &&
              event.button === 0 &&
              event.buttons & 1 &&
              !(event.buttons & 6) &&
              !this.bodyElement.classList.contains('paused')
            ) {
              this.inputPan.setLongPressTimer(() => {
                if (
                  this.inputPan.mousePan?.active ||
                  this.bodyElement.classList.contains('paused') ||
                  !(this.cellMouseDownButtons & 1)
                ) {
                  return;
                }
                this.inputPan.longPressTriggered = true;
                this.performLongPressAction(pos);
              }, this.getLongPressDelayMs());
            }
          }
        } else if (event.buttons & 2) {
          // right-click - Either flag if unopened, or chord
          this.processFlag(pos);
        }
        // don't prevent default on mouse-down. This allows the 'click' event
        // to fire, which handles focus properly
        return;
      case 'mouseup':
        this.inputPan.clearLongPressTimer();
        if (this.inputPan.longPressTriggered) {
          this.inputPan.longPressTriggered = false;
          this.cellMouseDownButtons = 0;
          this.cellMouseReleasedButtons = 0;
          this.game.pressCellOrChord(pos, false);
          this.getCellElement(pos)?.blur();
          return;
        }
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
        if (!this.isOpenOnPressActive()) {
          if (this.cellMouseReleasedButtons & 1) {
            if (this.mobileControlsElement.checked) {
              this.performPrimaryTouchAction(pos);
            } else {
              this.processClick(
                pos,
                this.singleClickChordElement.checked ||
                  !!(this.cellMouseReleasedButtons & 6),
              );
            }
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
        this.inputPan.clearLongPressTimer();
        this.cellMouseReleasedButtons = 0;
        this.game.pressCellOrChord(pos, false);
        break;
    }
    event.preventDefault();
  }

  private handleCellTouchEvent(event: TouchEvent) {
    const pos = this.getCellForUiEvent(event);
    if (!pos || this.game.getCellState(pos).isWall) {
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
            this.performLongPressAction(pos);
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
          this.performPrimaryTouchAction(pos);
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
    if (
      isBoardNavKey(event.key) &&
      !event.altKey &&
      !event.metaKey &&
      !event.defaultPrevented &&
      !this.bodyElement.classList.contains('hunting')
    ) {
      const pos = getPosition(fallbackTargetOrEventTarget(event, fallbackCell));
      if (!pos) return;
      const width = this.game.getWidth();
      const height = this.game.getHeight();
      const next = computeBoardNavTarget({
        width,
        height,
        x: pos.x,
        y: pos.y,
        key: event.key,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        pageRows: computeVisiblePageRows(
          this.minefieldScrollElement,
          this.getCellElement(pos),
          this.win,
        ),
        getToken: (cx, cy) => {
          const c = this.game.getCellState({x: cx, y: cy});
          if (c.isWall) return 'wall';
          if (c.isFlagged) return 'flagged';
          if (c.isOpened) return `open:${c.value}`;
          return 'closed';
        },
        isSkippable: (cx, cy) => this.game.getCellState({x: cx, y: cy}).isWall,
      });
      event.preventDefault();
      if (!this.game.getCellState(next).isWall) {
        const cellElement = this.getCellElement(next);
        this.setActiveCell(cellElement);
        cellElement.focus();
        cellElement.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
      return;
    }

    const pos = this.getCellForUiEvent(event, fallbackCell);
    if (!pos) {
      return;
    }

    switch (event.key) {
      case 'Tab':
        if (event.shiftKey) {
          if (this.showBuilderModeElement.checked) {
            this.builderToggleBtn.focus();
          } else {
            this.resetButton.focus();
          }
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
  }

  private handleConfigChangeEvent(e: Event) {
    if (e.defaultPrevented) return;

    if (this.builder.isActive()) {
      if (e.target === this.widthElement || e.target === this.heightElement) {
        this.builder.handleResize(
          this.widthElement.valueAsNumber,
          this.heightElement.valueAsNumber,
        );
      } else if (e.target === this.mineCountElement) {
        this.builder.handleMineCountInput(this.mineCountElement.valueAsNumber);
      }
      e.preventDefault();
      return;
    }

    this.highlightActivePreset();
    this.syncBbbvBounds();
    this.updateHuntEstimate();
    this.saveState();

    if (this.game.isStarted()) {
      // don't rebuild an in-progress game; changes apply on the next reset
      return;
    }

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
    const effective: FateMode = this.tournamentMode
      ? 'NORMAL'
      : this.activePracticeLevel !== undefined
        ? 'HELL'
        : this.fateMode;
    this.game.setFateMode(effective);
  }

  private handlePlayStyleChange(e: Event) {
    if (e.defaultPrevented) return;
    this.syncMobileUndoButton();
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

  private syncDomCellsFromGame(): void {
    const w = this.game.getWidth();
    const h = this.game.getHeight();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const cell = this.game.getCellState({x, y});
        const elem = this.getCellElement({x, y});
        if (!elem || cell.isWall) {
          continue;
        }
        if (cell.isOpened) {
          elem.classList.remove('closed');
          elem.classList.add('open');
          if (cell.value < 0) {
            elem.classList.add('mine');
          } else {
            elem.textContent = cell.value.toString();
            elem.classList.add('n' + cell.value);
          }
        } else if (cell.isFlagged) {
          elem.classList.add('flagged');
        }
        if (cell.isWrong) {
          elem.classList.add('wrong');
        }
      }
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
        const isWall = this.game.getCellState({x, y}).isWall;
        elem.tabIndex = -1;
        elem.classList.add('cell');
        elem.classList.add(isWall ? 'wall' : 'closed');
        elem.setAttribute('x', String(x));
        elem.setAttribute('y', String(y));
        if (isWall) {
          elem.setAttribute('aria-disabled', 'true');
          elem.setAttribute('aria-label', 'Wall');
        }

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
        elem.addEventListener('focus', () => {
          if (!this.game.getCellState({x, y}).isWall) {
            this.setActiveCell(elem);
          }
        });
        this.mineFieldBoard.appendChild(elem);
      }
    }
    this.previousActiveCell = undefined;
    this.setActiveCell(
      this.cellElements.find(el => !el.classList.contains('wall')),
    );
    this.applyPlayHighlights();
    this.syncOverScroll();
  }

  /** Update the URL parameters for a new board id */
  private updateBoardId(state?: EncodedBoardState) {
    if (this.builder.isActive() || this.replayActive) {
      return;
    }
    if (
      this.tournamentMode &&
      state?.boardId &&
      !isTournamentToken(state.boardId)
    ) {
      this.tournamentBoardId = state.boardId;
    }
    const urlState =
      this.tournamentMode && this.tournamentToken
        ? {boardId: this.tournamentToken}
        : state;
    const {url, changed, initialSearch} = buildBoardUrl({
      href: location.href,
      state: urlState,
      accumulatedElapsedTime: this.game.getAccumulatedElapsedTime(),
      startTime: this.game.getStartTime(),
      activePracticeLevel: this.activePracticeLevel,
      tournamentMode: this.tournamentMode || this.tournamentFinished,
      omitStateForTournament: this.tournamentMode,
    });
    url.searchParams.delete('r');
    this.applyHighlightUrlParam(url);
    const hlChanged = url.search !== initialSearch;
    if (!changed && !hlChanged) {
      return;
    }
    const seq = ++this.replayHistorySeq;
    this.replayHistoryMap.set(seq, {
      actions: this.replayActions.slice(),
      incomplete: this.replayIncomplete,
    });
    while (this.replayHistoryMap.size > 200) {
      const oldest = this.replayHistoryMap.keys().next().value;
      if (oldest !== undefined) this.replayHistoryMap.delete(oldest);
    }
    const histState = {historySeq: seq};
    if (
      !this.tournamentMode &&
      (this.allowUndoElement.checked || (initialSearch?.length ?? 0) <= 1)
    ) {
      this.win.history.pushState(histState, '', url);
      this.undoDepth++;
    } else {
      this.win.history.replaceState(histState, '', url);
    }
    this.syncMobileUndoButton();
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
        this.hintController.startHintPos = state.startPos;
        if (this.pendingHighlightsRaw !== undefined) {
          this.activeHighlights = this.parseHighlightsParam(
            this.pendingHighlightsRaw,
            state.width,
            state.height,
          );
          this.pendingHighlightsRaw = undefined;
        }
      } else {
        state = boardIdOrState;
      }
      this.game.applyBoardState(state, {DECODING: true});
    } else {
      this.huntWorker.cancelPending();
      this.clearHuntState();
      this.activeHighlights = undefined;
      this.bodyElement.classList.remove('has-highlights', 'hide-highlights');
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
        holdMode: this.hintHoldModeElement.checked,
        hintFaceEnabled: this.enableHintFaceElement.checked,
      },
      emojiAnimations: this.enableEmojiAnimationsElement.checked,
      showBuilderMode: this.showBuilderModeElement.checked,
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
    this.hintHoldModeElement.checked = configState?.hints?.holdMode ?? false;
    this.enableHintFaceElement.checked =
      configState?.hints?.hintFaceEnabled ?? true;
    this.enableEmojiAnimationsElement.checked =
      configState?.emojiAnimations ?? true;
    this.showBuilderModeElement.checked = configState?.showBuilderMode ?? false;
    this.syncShowBuilderMode();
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
    this.boardCriteria.updateDifficultyLevelsSummary();
  }

  private syncNoGuessForDifficultyCriteria() {
    this.boardCriteria.syncNoGuessForDifficultyCriteria();
  }

  private updateHuntEstimate() {
    this.boardCriteria.updateHuntEstimate();
  }

  private syncOpeningStyleForNoGuess(): boolean {
    return this.boardCriteria.syncOpeningStyleForNoGuess();
  }

  private getBbbvLimit(): number {
    return this.boardCriteria.getBbbvLimit();
  }

  private syncBbbvBounds() {
    this.boardCriteria.syncBbbvBounds();
  }

  private updateDifficultyRange(changed?: 'MIN' | 'MAX') {
    this.boardCriteria.updateDifficultyRange(changed);
  }

  private updateBbbvRange(changed?: 'MIN' | 'MAX') {
    this.boardCriteria.updateBbbvRange(changed);
  }

  private saveState() {
    if (this.tournamentMode) {
      // Never persist forced Tournament-mode overrides to localStorage.
      return;
    }
    const settings = JSON.stringify(this.getSettings());
    try {
      if (this.win.localStorage) {
        this.win.localStorage.setItem('settings', settings);
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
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
    if (event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) {
      // don't handle modified keys for direct cell actions
      return undefined;
    }

    return getPosition(fallbackTarget ?? event.target) ?? {x: 0, y: 0};
  }

  private ensurePlaySolverWorker(): BuilderWorker {
    if (!this.playSolverWorker) {
      this.playSolverWorker = new BuilderWorker();
      this.playSolverWorker.setPlayListener(msg => {
        const cb = this.playJobCallbacks.get(msg.jobId);
        this.playJobCallbacks.delete(msg.jobId);
        cb?.(msg);
      });
    }
    return this.playSolverWorker;
  }

  private invalidatePlaySolverCache(): void {
    this.playBoardVersion++;
    this.cachedPlayHintStatus = undefined;
    this.cachedPlayPlayerHint = undefined;
    this.cachedPlayProbs = undefined;
    this.cachedPlayRemainingDifficulty = undefined;
    this.inFlightPlayHintStatusVersion = undefined;
    this.inFlightPlayPlayerHintVersion = undefined;
    this.inFlightPlayProbsVersion = undefined;
    this.inFlightPlayRemainingDifficultyVersion = undefined;
    this.playHintStatusCb = undefined;
    this.playPlayerHintCb = undefined;
    this.playProbsCb = undefined;
    this.playJobCallbacks.clear();
    const cancels = Array.from(this.playPendingCancels);
    this.playPendingCancels.clear();
    for (const cancel of cancels) {
      cancel();
    }
    this.playSolverWorker?.cancelPlay();
  }

  private terminatePlaySolverWorker(): void {
    this.invalidatePlaySolverCache();
    this.playSolverWorker?.terminate();
    this.playSolverWorker = undefined;
  }

  private buildPlayViewSnapshot(): {
    width: number;
    height: number;
    mineCount: number;
    cells: ViewCell[];
  } {
    const width = this.game.getWidth();
    const height = this.game.getHeight();
    const mineCount = this.game.getMineCount();
    const cells: ViewCell[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const cell = this.game.getCellState({x, y});
        if (cell.isWall) {
          cells.push({kind: 'wall'});
        } else if (cell.isOpened && cell.value >= 0) {
          cells.push({kind: 'opened', adjacentMines: cell.value});
        } else {
          // NOTE: Flags are strictly player marks and are NOT passed to the
          // solver; hidden mines are never leaked.
          cells.push({kind: 'unknown'});
        }
      }
    }
    return {width, height, mineCount, cells};
  }

  private dispatchPlayHintStatus(phase: 1 | 2, version: number): void {
    if (this.builder?.isActive()) return;
    const worker = this.ensurePlaySolverWorker();
    const snapshot = this.buildPlayViewSnapshot();
    const jobId = worker.nextJobId();
    this.inFlightPlayHintStatusVersion = version;
    this.playJobCallbacks.set(jobId, msg => {
      if (
        msg.type !== 'PLAY_HINT_STATUS' ||
        version !== this.playBoardVersion
      ) {
        return;
      }
      const complete = phase === 2 || !msg.needsPhase2;
      if (complete) {
        this.inFlightPlayHintStatusVersion = undefined;
      }
      this.cachedPlayHintStatus = {version, status: msg.status, complete};
      this.playHintStatusCb?.(msg.status);
      if (phase === 1 && msg.needsPhase2) {
        this.dispatchPlayHintStatus(2, version);
      }
    });
    worker.submitPlay({
      type: 'PLAY_HINT_STATUS',
      jobId,
      phase,
      width: snapshot.width,
      height: snapshot.height,
      mineCount: snapshot.mineCount,
      cells: snapshot.cells,
    });
  }

  private dispatchPlaySingleHint(phase: 1 | 2, version: number): void {
    if (this.builder?.isActive()) return;
    const worker = this.ensurePlaySolverWorker();
    const snapshot = this.buildPlayViewSnapshot();
    const jobId = worker.nextJobId();
    this.inFlightPlayPlayerHintVersion = version;
    this.playJobCallbacks.set(jobId, msg => {
      if (
        msg.type !== 'PLAY_PLAYER_HINT' ||
        version !== this.playBoardVersion
      ) {
        return;
      }
      const complete = phase === 2 || !msg.needsPhase2;
      if (complete) {
        this.inFlightPlayPlayerHintVersion = undefined;
      }
      this.cachedPlayPlayerHint = {version, hint: msg.hint, complete};
      this.playPlayerHintCb?.(msg.hint);
      if (phase === 1 && msg.needsPhase2) {
        this.dispatchPlaySingleHint(2, version);
      }
    });
    worker.submitPlay(
      {
        type: 'PLAY_PLAYER_HINT',
        jobId,
        phase,
        width: snapshot.width,
        height: snapshot.height,
        mineCount: snapshot.mineCount,
        cells: snapshot.cells,
      },
      {prioritize: true},
    );
  }

  private schedulePlayRemainingDifficulty(): void {
    if (this.remainingDifficultyScheduled) return;
    this.remainingDifficultyScheduled = true;
    queueMicrotask(() => {
      this.remainingDifficultyScheduled = false;
      this.dispatchPlayRemainingDifficulty(1, this.playBoardVersion);
    });
  }

  private dispatchPlayRemainingDifficulty(phase: 1 | 2, version: number): void {
    if (
      this.builder?.isActive() ||
      this.tournamentMode ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded() ||
      (this.replayActive &&
        (this.replayStep === 0 ||
          this.replayStep === this.replayDataActions.length))
    ) {
      return;
    }
    if (
      phase === 1 &&
      ((this.cachedPlayRemainingDifficulty?.version === version &&
        this.cachedPlayRemainingDifficulty.complete) ||
        this.inFlightPlayRemainingDifficultyVersion === version)
    ) {
      return;
    }
    const boardState = this.game.getBoardState();
    const worker = this.ensurePlaySolverWorker();
    const jobId = worker.nextJobId();
    this.inFlightPlayRemainingDifficultyVersion = version;
    this.playJobCallbacks.set(jobId, msg => {
      if (
        msg.type !== 'PLAY_REMAINING_DIFFICULTY' ||
        version !== this.playBoardVersion
      ) {
        return;
      }
      const complete = phase === 2 || !msg.needsPhase2;
      if (complete) {
        this.inFlightPlayRemainingDifficultyVersion = undefined;
      }
      this.cachedPlayRemainingDifficulty = {
        version,
        score: msg.remainingDifficulty,
        complete,
      };
      if (msg.remainingDifficulty !== undefined) {
        this.lastDisplayedRemainingDifficulty = msg.remainingDifficulty;
      }
      this.updateBoardStats();
      if (phase === 1 && msg.needsPhase2) {
        this.dispatchPlayRemainingDifficulty(2, version);
      }
    });
    worker.submitPlay({
      type: 'PLAY_REMAINING_DIFFICULTY',
      jobId,
      phase,
      width: boardState.width,
      height: boardState.height,
      cells: boardState.cellData,
    });
  }

  private dispatchPlayProbabilities(phase: 1 | 2, version: number): void {
    if (this.builder?.isActive()) return;
    const worker = this.ensurePlaySolverWorker();
    const snapshot = this.buildPlayViewSnapshot();
    const jobId = worker.nextJobId();
    this.inFlightPlayProbsVersion = version;
    this.playJobCallbacks.set(jobId, msg => {
      if (
        msg.type !== 'PLAY_PROBABILITIES' ||
        version !== this.playBoardVersion
      ) {
        return;
      }
      const complete = phase === 2 || !msg.needsPhase2;
      if (complete) {
        this.inFlightPlayProbsVersion = undefined;
      }
      this.cachedPlayProbs = {version, probs: msg.probs, complete};
      this.playProbsCb?.(msg.probs);
      if (phase === 1 && msg.needsPhase2) {
        this.dispatchPlayProbabilities(2, version);
      }
    });
    worker.submitPlay(
      {
        type: 'PLAY_PROBABILITIES',
        jobId,
        phase,
        width: snapshot.width,
        height: snapshot.height,
        mineCount: snapshot.mineCount,
        cells: snapshot.cells,
      },
      {prioritize: true},
    );
  }

  private requestPlaySingleHint(
    onResult: (hint: PlayerHintInfo | undefined) => void,
  ): void {
    if (this.builder?.isActive()) return;
    const version = this.playBoardVersion;
    if (this.cachedPlayPlayerHint?.version === version) {
      onResult(this.cachedPlayPlayerHint.hint);
      if (this.cachedPlayPlayerHint.complete) {
        return;
      }
      this.playPlayerHintCb = onResult;
      if (this.inFlightPlayPlayerHintVersion !== version) {
        this.dispatchPlaySingleHint(2, version);
      }
      return;
    }
    this.playPlayerHintCb = onResult;
    if (this.inFlightPlayPlayerHintVersion !== version) {
      this.dispatchPlaySingleHint(1, version);
    }
  }

  private requestPlayProbabilities(
    onResult: (probs: (CellProbabilityInfo | undefined)[]) => void,
  ): void {
    if (this.builder?.isActive()) return;
    const version = this.playBoardVersion;
    if (this.cachedPlayProbs?.version === version) {
      onResult(this.cachedPlayProbs.probs);
      if (this.cachedPlayProbs.complete) {
        return;
      }
      this.playProbsCb = onResult;
      if (this.inFlightPlayProbsVersion !== version) {
        this.dispatchPlayProbabilities(2, version);
      }
      return;
    }
    this.playProbsCb = onResult;
    if (this.inFlightPlayProbsVersion !== version) {
      this.dispatchPlayProbabilities(1, version);
    }
  }

  private requestPlayAutoPlayHint(
    config: AutoPlayConfig,
  ): Promise<PlayerHintInfo | undefined> {
    if (this.builder?.isActive()) {
      return Promise.resolve(undefined);
    }
    const version = this.playBoardVersion;
    const worker = this.ensurePlaySolverWorker();
    const snapshot = this.buildPlayViewSnapshot();
    const jobId = worker.nextJobId();
    // Auto-play shares PLAY_PLAYER_HINT on the worker and supersedes any
    // in-flight single-hint overlay job for this board version.
    this.inFlightPlayPlayerHintVersion = undefined;
    // Auto-play uses Phase 1 (150ms) only for snappy stepping.
    return new Promise<PlayerHintInfo | undefined>(resolve => {
      let settled = false;
      const finish = (hint: PlayerHintInfo | undefined) => {
        if (settled) return;
        settled = true;
        this.playPendingCancels.delete(cancel);
        this.playJobCallbacks.delete(jobId);
        resolve(hint);
      };
      const cancel = () => finish(undefined);
      this.playPendingCancels.add(cancel);
      this.playJobCallbacks.set(jobId, msg => {
        if (
          msg.type !== 'PLAY_PLAYER_HINT' ||
          version !== this.playBoardVersion
        ) {
          finish(undefined);
          return;
        }
        finish(msg.hint);
      });
      worker.submitPlay(
        {
          type: 'PLAY_PLAYER_HINT',
          jobId,
          phase: 1,
          width: snapshot.width,
          height: snapshot.height,
          mineCount: snapshot.mineCount,
          cells: snapshot.cells,
          autoPlayConfig: config,
          allowPhase2: false,
        },
        {prioritize: true},
      );
    });
  }

  private applyHintStatusToResetFace(status: HintStatus | undefined): void {
    this.bodyElement.classList.remove(
      'easy',
      'hard',
      'guess-likely',
      'guess-unlikely',
      'guess-estimated',
    );
    if (
      !status ||
      this.fateMode !== 'NORMAL' ||
      !this.enableHintFaceElement.checked ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded()
    ) {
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

  private updateResetFace() {
    if (
      this.fateMode !== 'NORMAL' ||
      !this.enableHintFaceElement.checked ||
      !this.game.isStarted() ||
      this.game.isComplete() ||
      this.game.isExploded()
    ) {
      this.applyHintStatusToResetFace(undefined);
      return;
    }
    const version = this.playBoardVersion;
    const apply = (status: HintStatus | undefined) => {
      if (version !== this.playBoardVersion) return;
      this.applyHintStatusToResetFace(status);
    };
    if (this.cachedPlayHintStatus?.version === version) {
      apply(this.cachedPlayHintStatus.status);
      if (this.cachedPlayHintStatus.complete) {
        return;
      }
      this.playHintStatusCb = apply;
      if (this.inFlightPlayHintStatusVersion !== version) {
        this.dispatchPlayHintStatus(2, version);
      }
      return;
    }
    // Keep the previous expressive emoji while solving (zero flicker; never
    // flash thinking_face as a loading indicator).
    this.playHintStatusCb = apply;
    if (this.inFlightPlayHintStatusVersion !== version) {
      this.dispatchPlayHintStatus(1, version);
    }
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
      overrideEmoji: this.builder?.isActive() ? 'hammer_and_wrench' : undefined,
      isHuntingUi: clz.contains('hunting-ui'),
      isPaused: this.isPaused(),
      isExploded: this.game.isExploded(),
      isComplete: this.game.isComplete(),
      isStarted: this.game.isStarted(),
      fateFailed: clz.contains('fate-failed'),
      isAutoPlaying: clz.contains('auto-playing'),
      isPracticeMode: clz.contains('practice-mode'),
      isTournamentMode: this.tournamentMode,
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

  private syncMobileHintOverlays() {
    if (this.builder.isActive()) {
      return;
    }
    this.hintController.syncMobileOverlays();
  }

  private isMobileDevice(): boolean {
    return (
      this.win.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches ??
      false
    );
  }

  private setMobileControls(enabled: boolean) {
    this.mobileControlsElement.checked = enabled;
    this.openOnPressElement.disabled = enabled;
    const openOnPressRow =
      this.openOnPressElement.closest<HTMLElement>('.no_guess_row');
    if (openOnPressRow) {
      openOnPressRow.title = enabled
        ? 'Disabled while Touch Controls are active so long-press can work'
        : 'Open cells immediately on mouse press rather than waiting for release';
    }
    this.overScrollElement.disabled = !enabled;
    this.mobileSideLeft.disabled = !enabled;
    this.mobileSideRight.disabled = !enabled;
    this.mobileLongPressMsElement.disabled = !enabled;
    this.bodyElement.classList.toggle('mobile_controls', enabled);
    if (!enabled) {
      this.setMobileFlagMode(false);
      this.hintController.mobileHintsActive = false;
    }
    this.syncMobileHintOverlays();
    this.syncOverScroll();
    this.updateMobileFlagModeButton();
    this.syncMobileUndoButton();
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

  private syncMobileUndoButton() {
    const visible =
      this.mobileControlsElement.checked && this.allowUndoElement.checked;
    this.mobileUndoButton.hidden = !visible;
    this.mobileUndoButton.disabled = this.builder.isActive()
      ? !visible || !this.builder.canUndo()
      : !visible || this.undoDepth <= 0 || !this.game.isStarted();
  }

  private updateMobileFlagModeButton() {
    const isTempDisabled = this.mobileFlagMode && !this.game.isStarted();
    this.mobileFlagModeButton.setAttribute(
      'aria-pressed',
      String(this.mobileFlagMode),
    );
    this.mobileFlagModeButton.classList.toggle('flag_disabled', isTempDisabled);
    const makeEmoji = (name: string) => {
      const img = this.win.document.createElement('img');
      img.className = 'btn_emoji';
      img.src = `./images/${name}.svg`;
      img.alt = '';
      return img;
    };
    if (!this.mobileFlagMode) {
      this.mobileFlagModeButton.replaceChildren(makeEmoji('pick'), ' Normal');
      this.mobileFlagModeButton.title =
        'Normal mode: tap to open, hold to flag';
    } else if (isTempDisabled) {
      this.mobileFlagModeButton.replaceChildren(
        makeEmoji('flag'),
        ' Flag (1st: ',
        makeEmoji('pick'),
        ')',
      );
      this.mobileFlagModeButton.title =
        'Flag mode is active, but first click on a new board will open a cell';
    } else {
      this.mobileFlagModeButton.replaceChildren(makeEmoji('flag'), ' Flag');
      this.mobileFlagModeButton.title = 'Flag mode: tap to flag, hold to open';
    }
  }

  private setMobileFlagMode(flagMode: boolean) {
    this.mobileFlagMode = flagMode;
    this.updateMobileFlagModeButton();
  }

  private isOpenOnPressActive(): boolean {
    return (
      !this.mobileControlsElement.checked && this.openOnPressElement.checked
    );
  }

  private performPrimaryTouchAction(pos: Position): void {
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

  private performLongPressAction(pos: Position): void {
    const cell = this.game.getCellState(pos);
    if (cell.isOpened) {
      this.processClick(pos, true, false);
    } else if (this.mobileFlagMode || !this.game.isStarted()) {
      this.processClick(pos, false, true);
    } else {
      this.processFlag(pos);
    }
    this.win.navigator.vibrate?.(15);
  }

  private setOverScroll(enabled: boolean) {
    this.overScrollElement.checked = enabled;
    this.syncOverScroll();
  }

  private syncOverScroll(resetScroll = false) {
    const el = this.minefieldScrollElement;
    const wasX = el.classList.contains('over_scroll_x');
    const wasY = el.classList.contains('over_scroll_y');
    const oldPadLeft = wasX ? this.overScrollPadX : 0;
    const oldPadTop = wasY ? this.overScrollPadY : 0;
    if (
      !this.mobileControlsElement.checked ||
      !this.overScrollElement.checked
    ) {
      if (wasX || wasY) {
        el.classList.remove('over_scroll_x', 'over_scroll_y');
        this.overScrollPadX = 0;
        this.overScrollPadY = 0;
        if (wasX) el.scrollLeft = Math.max(0, el.scrollLeft - oldPadLeft);
        if (wasY) el.scrollTop = Math.max(0, el.scrollTop - oldPadTop);
      }
      return;
    }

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

    this.overScrollPadX = newPadX;
    this.overScrollPadY = newPadY;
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
    this.hintController.applyStartHint();
  }

  private clearStartHint() {
    this.hintController.clearStartHint();
  }

  private clearHintOverlays() {
    this.hintController.clearOverlays();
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
    const parts: string[] = [];
    const isFinishedReplay =
      this.replayActive && this.replayStep === this.replayDataActions.length;
    const isFinished =
      isFinishedReplay || this.game.isComplete() || this.game.isExploded();
    if (isFinishedReplay) {
      parts.push(`Time: ${formatExactDuration(this.replayTotalMs)}`);
    } else if (
      !this.replayActive &&
      (this.game.isComplete() || this.game.isExploded())
    ) {
      parts.push(`Time: ${formatExactDuration(this.game.getTimeElapsed())}`);
    }
    if (stats) {
      const startDiff = stats.difficultyScore;
      const showRemaining =
        !this.tournamentMode && !isFinished && this.game.isStarted();
      const remDiff = showRemaining
        ? this.cachedPlayRemainingDifficulty?.version === this.playBoardVersion
          ? this.cachedPlayRemainingDifficulty.score
          : this.lastDisplayedRemainingDifficulty
        : undefined;
      if (remDiff !== undefined && startDiff !== undefined) {
        parts.push(
          `Difficulty: ${remDiff.toFixed(2)} / ${startDiff.toFixed(2)}`,
        );
      } else if (remDiff !== undefined) {
        parts.push(`Difficulty: ${remDiff.toFixed(2)}`);
      } else if (startDiff !== undefined) {
        parts.push(`Difficulty: ${startDiff.toFixed(2)}`);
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
    }
    this.boardStatsElement.textContent = parts.join(' · ');
  }
  private isPaused() {
    return this.bodyElement.classList.contains('paused');
  }

  private togglePause() {
    if (this.tournamentMode || this.replayActive) {
      return;
    }
    if (this.isPaused()) {
      this.resumeGame();
    } else {
      this.pauseGame();
    }
  }

  private pauseGame() {
    if (this.tournamentMode) {
      return;
    }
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
      this.hintController.clearTransientOverlays();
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
    if (this.replayActive) {
      return;
    }
    this.stopAutoPlay();
    this.setActiveCell(this.getCellElement(pos));
    const cell = this.game.getCellState(pos);
    if (cell.isOpened && allowChord) {
      if (this.isEffectiveChord(pos)) {
        this.recordReplayAction(pos, 'CHORD');
      }
      this.game.chordCell(pos);
    } else if (!cell.isFlagged && allowOpen) {
      const recordedAction = !cell.isOpened
        ? this.recordReplayAction(pos, 'OPEN')
        : undefined;
      const rollbackRecordedOpen = () => {
        if (!recordedAction) return;
        const idx = this.replayActions.lastIndexOf(recordedAction);
        if (idx !== -1) {
          this.replayActions.splice(idx, 1);
        }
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
      let openResult: void | Promise<void>;
      try {
        openResult = this.game.openCell(pos);
      } catch (err) {
        rollbackRecordedOpen();
        this.clearHuntState();
        this.syncResetEmojiAnimation();
        this.updateBoardStats();
        if (!(err instanceof Error && err.message === 'Hunt cancelled')) {
          this.logError(err);
        }
        return;
      }
      void Promise.resolve(openResult)
        .catch(err => {
          rollbackRecordedOpen();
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

  private getTournamentTooltipTarget(el: HTMLElement): HTMLElement {
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.id) {
      const label = this.win.document.querySelector(
        `label[for="${el.id}"]`,
      ) as HTMLElement | null;
      if (label) return label;
    }
    const row = el.closest(
      '.hint_row, .no_guess_row, .share_row',
    ) as HTMLElement | null;
    if (row) return row;
    return el;
  }

  private setTournamentLock(el: HTMLElement, locked: boolean): void {
    const tipTarget = this.getTournamentTooltipTarget(el);
    if (locked) {
      if (!this.savedTournamentTooltips.has(tipTarget)) {
        this.savedTournamentTooltips.set(
          tipTarget,
          tipTarget.dataset['tooltip'] ??
            tipTarget.getAttribute('title') ??
            null,
        );
      }
      this.setElementTooltip(
        tipTarget,
        MinesweeperUi.TOURNAMENT_DISABLED_TOOLTIP,
      );
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLButtonElement ||
        el instanceof HTMLSelectElement
      ) {
        if (
          el.id !== 'pause_button' &&
          el.id !== 'builder_toggle_btn' &&
          el.id !== 'practice_toggle_button'
        ) {
          el.disabled = true;
        }
      }
      el.setAttribute('aria-disabled', 'true');
    } else {
      if (this.savedTournamentTooltips.has(tipTarget)) {
        const orig = this.savedTournamentTooltips.get(tipTarget);
        this.setElementTooltip(tipTarget, orig ?? undefined);
        this.savedTournamentTooltips.delete(tipTarget);
      }
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLButtonElement ||
        el instanceof HTMLSelectElement
      ) {
        el.disabled = false;
      }
      el.removeAttribute('aria-disabled');
    }
  }

  private incrementTournamentAttempt(): void {
    if (!this.tournamentBoardKey || !this.tournamentBoardId) return;
    void this.tournamentStore
      .recordAttempt(this.tournamentBoardKey, this.tournamentBoardId)
      .then(next => {
        if (!this.tournamentBoardKey) return;
        this.tournamentAttemptCount = next;
        this.syncTournamentBadge();
      });
  }

  private formatTournamentStamp(): string {
    const attemptPart =
      this.tournamentAttemptCount > 0
        ? ` · Attempt #${this.tournamentAttemptCount}`
        : '';
    return `TOURNAMENT${attemptPart}`;
  }

  private syncTournamentBadge(outcome?: 'WON' | 'LOST'): void {
    this.bodyElement.classList.toggle('tournament-mode', this.tournamentMode);
    this.bodyElement.classList.toggle(
      'tournament-finished',
      this.tournamentFinished,
    );
    const attempt =
      this.tournamentAttemptCount > 0 ? ` #${this.tournamentAttemptCount}` : '';
    const suffix = outcome ? ` · ${outcome === 'WON' ? 'Won' : 'Lost'}` : '';
    this.tournamentBadgeText.textContent = `Tournament${attempt}${suffix}`;
  }

  private applyTournamentUiLocks(locked: boolean): void {
    const controls: HTMLElement[] = [
      this.enableSingleHintElement,
      this.enableInferencesElement,
      this.enableProbabilitiesElement,
      this.enableAutoFlagElement,
      this.hintHoldModeElement,
      this.enableHintFaceElement,
      this.allowUndoElement,
      this.enableAutoPlayElement,
      this.heavenFate,
      this.normalFate,
      this.hellFate,
      this.showBuilderModeElement,
      this.builderToggleBtn,
      this.openInBuilderLink,
      this.practiceToggleButton,
      this.pauseButton,
      this.mobileHintToggleButton,
      this.shareStateCopy,
      this.shareViewCopy,
    ];
    for (const el of controls) {
      this.setTournamentLock(el, locked);
    }
  }

  private activateTournamentFromLoadedBoard(
    boardId: string,
    viewState?: string,
    token?: string,
  ): void {
    const startPos = this.hintController.startHintPos;
    this.tournamentBoardId = boardId;
    this.tournamentToken = token;
    this.tournamentBoardKey = startPos
      ? `${boardId}|${startPos.x},${startPos.y}`
      : boardId;
    const activeKey = this.tournamentBoardKey;

    if (this.game.isComplete() || this.game.isExploded()) {
      this.tournamentMode = false;
      this.tournamentFinished = true;
      void this.tournamentStore.finish(
        token,
        {boardId},
        {
          outcome: this.game.isComplete() ? 'WON' : 'LOST',
          viewState: viewState ?? '',
        },
      );
      void this.tournamentStore.getAttemptCount(activeKey).then(count => {
        if (this.tournamentBoardKey !== activeKey) return;
        this.tournamentAttemptCount = count;
        this.syncTournamentBadge(this.game.isComplete() ? 'WON' : 'LOST');
      });
      this.syncTournamentBadge(this.game.isComplete() ? 'WON' : 'LOST');
      return;
    }

    // Snapshot user settings before applying non-persisted Tournament overrides.
    if (!this.tournamentSavedSnapshot) {
      this.tournamentSavedSnapshot = this.getSettings();
    }
    this.tournamentMode = true;
    this.tournamentFinished = false;
    this.stopAutoPlay(true);
    this.clearHintOverlays();
    this.hintController.mobileHintsActive = false;

    this.enableSingleHintElement.checked = false;
    this.enableInferencesElement.checked = false;
    this.enableProbabilitiesElement.checked = false;
    this.enableAutoFlagElement.checked = false;
    this.hintHoldModeElement.checked = false;
    this.enableHintFaceElement.checked = false;
    this.allowUndoElement.checked = false;
    this.enableAutoPlayElement.checked = false;
    this.normalFate.checked = true;
    this.showBuilderModeElement.checked = false;
    this.syncShowBuilderMode();
    this.syncMobileUndoButton();
    this.syncEffectiveFateMode();
    this.applyTournamentUiLocks(true);
    this.syncTournamentBadge();
    this.syncResetEmojiAnimation();
    if (this.game.isStarted()) {
      this.incrementTournamentAttempt();
      this.updateBoardId({boardId, viewState});
    } else {
      void this.tournamentStore.getAttemptCount(activeKey).then(count => {
        if (this.tournamentBoardKey !== activeKey) return;
        this.tournamentAttemptCount = count;
        this.syncTournamentBadge();
      });
      if (token) {
        this.updateBoardId({boardId, viewState});
      }
    }
  }

  private finishTournamentGame(outcome: 'WON' | 'LOST'): void {
    if (!this.tournamentMode) return;
    const token = this.tournamentToken;
    const boardId = this.tournamentBoardId;
    this.tournamentMode = false;
    this.tournamentFinished = true;
    this.tournamentToken = undefined;
    if (boardId) {
      void this.tournamentStore.finish(
        token,
        {boardId},
        {outcome, viewState: ''},
      );
    }
    this.applyTournamentUiLocks(false);
    if (this.tournamentSavedSnapshot) {
      this.setSettings(this.tournamentSavedSnapshot);
      this.tournamentSavedSnapshot = undefined;
    }
    this.syncTournamentBadge(outcome);
    this.syncResetEmojiAnimation();
    this.requestBoardEncode();
  }

  private exitTournamentMode(): void {
    this.tournamentMode = false;
    this.tournamentFinished = false;
    this.tournamentBoardId = undefined;
    this.tournamentToken = undefined;
    this.tournamentBoardKey = undefined;
    this.tournamentAttemptCount = 0;
    this.applyTournamentUiLocks(false);
    if (this.tournamentSavedSnapshot) {
      this.setSettings(this.tournamentSavedSnapshot);
      this.tournamentSavedSnapshot = undefined;
    }
    this.syncTournamentBadge();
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
    if (this.builder.isActive()) {
      this.exitBuilderMode(false);
    }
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
            // Intermediate moves inside advanceToLevelWithBasicFlags aren't recorded.
            this.replayIncomplete = true;
          } else {
            this.recordReplayAction(startPos, 'OPEN');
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
    if (this.replayActive) {
      return;
    }
    this.stopAutoPlay();
    this.setActiveCell(this.getCellElement(pos));
    const cell = this.game.getCellState(pos);
    if (cell.isOpened && this.allowFlagChordElement.checked) {
      if (this.isEffectiveChord(pos)) {
        this.recordReplayAction(pos, 'CHORD');
      }
      this.game.chordCell(pos);
    } else if (!cell.isOpened) {
      this.recordReplayAction(pos, cell.isFlagged ? 'UNFLAG' : 'FLAG');
      this.game.setCellFlagged(pos, !cell.isFlagged);
    }
  }

  private isEffectiveChord(pos: Position): boolean {
    const cell = this.game.getCellState(pos);
    if (!cell.isOpened || cell.value <= 0) return false;
    const w = this.game.getWidth();
    const h = this.game.getHeight();
    let flags = 0;
    let unopenedUnflagged = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = pos.x + dx;
        const ny = pos.y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nb = this.game.getCellState({x: nx, y: ny});
        if (nb.isWall) continue;
        if (nb.isFlagged) flags++;
        else if (!nb.isOpened) unopenedUnflagged++;
      }
    }
    return flags === cell.value && unopenedUnflagged > 0;
  }

  private recordReplayAction(
    pos: Position,
    type: ReplayActionType,
  ): ReplayAction | undefined {
    if (this.replayActive || this.builder.isActive()) return undefined;
    if (this.replayActions.length === 0 && type !== 'OPEN') {
      this.replayIncomplete = true;
      return undefined;
    }
    if (
      this.replayActions.length > 0 &&
      (this.game.isComplete() || this.game.isExploded())
    ) {
      return undefined;
    }
    const elapsedMs =
      this.replayActions.length === 0
        ? 0
        : Math.max(0, Math.round(this.game.getTimeElapsed()));
    const action: ReplayAction = {x: pos.x, y: pos.y, type, elapsedMs};
    this.replayActions.push(action);
    return action;
  }

  private buildReplayShareUrl(): string | undefined {
    const url = new URL(this.win.location.href);
    if (this.replayActive && this.replayBoard) {
      const encoded = encodeReplay(
        {isLoss: this.replayIsLoss, actions: this.replayDataActions},
        this.replayBoard,
        this.replayTotalMs,
      );
      if (!encoded) return undefined;
      url.searchParams.set('r', encoded);
      url.searchParams.delete('s');
      const timing = encodeTiming({
        accumulatedElapsedTime: this.replayTotalMs,
      });
      if (timing) url.searchParams.set('t', timing);
      return url.href;
    }
    if (this.replayIncomplete || this.replayActions.length === 0) {
      return undefined;
    }
    const boardState = this.game.getBoardState();
    const totalMs = Math.max(0, Math.round(this.game.getTimeElapsed()));
    const encodedBoard = encodeBoardState(boardState);
    const encodedReplay = encodeReplay(
      {isLoss: this.game.isExploded(), actions: this.replayActions},
      boardState,
      totalMs,
    );
    if (!encodedReplay) return undefined;
    url.searchParams.set('b', encodedBoard.boardId);
    url.searchParams.delete('s');
    url.searchParams.delete('v');
    url.searchParams.set('r', encodedReplay);
    const timing = encodeTiming({accumulatedElapsedTime: totalMs});
    if (timing) {
      url.searchParams.set('t', timing);
    } else {
      url.searchParams.delete('t');
    }
    syncModeUrlParam(url, {
      tournamentMode: this.tournamentFinished,
      practiceLevel: this.tournamentFinished
        ? undefined
        : this.activePracticeLevel,
    });
    return url.href;
  }

  private enterReplayMode(
    board: KnownBoardState,
    actions: ReplayAction[],
    isLoss: boolean,
    totalMs: number,
  ): void {
    this.stopAutoPlay(true);
    this.stopReplayTimer();
    this.replayActive = true;
    this.replayBoard = board;
    this.replayDataActions = actions;
    this.replayIsLoss = isLoss;
    this.replayTotalMs = totalMs;
    this.replayStep = 0;
    this.replaySpeedIndex = 2;
    this.bodyElement.classList.add('replay-mode');
    this.replayProgressElement.hidden = false;
    this.autoPlaySpeedGroup.hidden = false;
    this.applyReplayCellTooltips(true);
    this.applyReplayStep(0);
  }

  private exitReplayMode(): void {
    this.stopReplayTimer();
    this.autoPlay.cancelScroll();
    if (!this.replayActive) return;
    this.replayActive = false;
    this.replayBoard = undefined;
    this.replayDataActions = [];
    this.replayIsLoss = false;
    this.replayTotalMs = 0;
    this.replayStep = 0;
    this.bodyElement.classList.remove('replay-mode');
    this.replayProgressElement.hidden = true;
    const countEl = this.replayProgressElement.querySelector(
      '.replay_progress_count',
    );
    const timeEl = this.replayProgressElement.querySelector(
      '.replay_progress_time',
    );
    if (countEl && timeEl) {
      countEl.textContent = '';
      timeEl.textContent = '';
    } else {
      this.replayProgressElement.textContent = '';
    }
    setResponsiveButtonLabel(this.autoPlayNextButton, 'Play ', 'Next');
    this.autoPlayNextButton.hidden = false;
    setResponsiveButtonLabel(this.autoPlayUntilButton, 'Play ', 'Until');
    this.autoPlayUntilButton.setAttribute('aria-pressed', 'false');
    this.applyReplayCellTooltips(false);
    this.clearReplayHighlight();
    this.autoPlay.syncControls();
  }

  private applyReplayCellTooltips(enabled: boolean): void {
    this.setElementTooltip(
      this.mineFieldBoard,
      enabled ? MinesweeperUi.REPLAY_CELL_TOOLTIP : undefined,
    );
    for (const el of this.cellElements) {
      if (enabled && !el.classList.contains('wall')) {
        this.setElementTooltip(el, MinesweeperUi.REPLAY_CELL_TOOLTIP);
      } else if (!enabled) {
        this.setElementTooltip(el, undefined);
      }
    }
  }

  private clearReplayHighlight(): void {
    for (const el of this.cellElements) {
      el.classList.remove('auto_play_target');
    }
  }

  private applyReplayStep(step: number): void {
    if (!this.replayActive || !this.replayBoard) return;
    const total = this.replayDataActions.length;
    this.replayStep = Math.max(0, Math.min(step, total));
    const stepState = buildReplayStepState(
      this.replayBoard,
      this.replayDataActions,
      this.replayStep,
    );
    this.replayApplyingStep = true;
    try {
      this.game.applyBoardState(stepState, {DECODING: true, REPLAYING: true});
    } finally {
      this.replayApplyingStep = false;
    }
    const isEnd = this.replayStep === total;
    this.bodyElement.classList.toggle('in_progress', this.replayStep > 0);
    this.bodyElement.classList.toggle('complete', isEnd && !this.replayIsLoss);
    this.bodyElement.classList.toggle('explode', isEnd && this.replayIsLoss);
    this.applyReplayCellTooltips(true);
    this.clearReplayHighlight();
    if (this.replayStep > 0) {
      const last = this.replayDataActions[this.replayStep - 1];
      const cellEl = this.getCellElement({x: last.x, y: last.y});
      cellEl?.classList.add('auto_play_target');
      if (cellEl) {
        const speed = MinesweeperUi.REPLAY_SPEEDS[this.replaySpeedIndex];
        const prevMs =
          this.replayStep > 1
            ? this.replayDataActions[this.replayStep - 2].elapsedMs
            : 0;
        const stepDelay = this.replayPlaying
          ? speed === Infinity
            ? 0
            : Math.max(0, Math.round((last.elapsedMs - prevMs) / speed))
          : DEFAULT_AUTO_PLAY_DELAY_MS;
        this.autoPlay.scrollCellIntoViewIfNeeded(
          cellEl,
          stepDelay,
          this.replayPlaying && speed === Infinity,
        );
      }
    } else {
      this.autoPlay.cancelScroll();
    }
    const curMs =
      this.replayStep === 0
        ? 0
        : this.replayDataActions[this.replayStep - 1].elapsedMs;
    this.timerDisplay.setValue(curMs / 1000);
    const prefixEl = this.replayProgressElement.querySelector(
      '.replay_progress_prefix',
    );
    const countEl = this.replayProgressElement.querySelector(
      '.replay_progress_count',
    );
    const timeEl = this.replayProgressElement.querySelector(
      '.replay_progress_time',
    );
    if (prefixEl && countEl && timeEl) {
      prefixEl.textContent = 'Replay ';
      countEl.textContent = `${this.replayStep}/${total}`;
      timeEl.textContent = ` · ${formatElapsedDuration(curMs)} / ${formatElapsedDuration(this.replayTotalMs)}`;
    } else {
      this.replayProgressElement.textContent = `Replay ${this.replayStep}/${total} · ${formatElapsedDuration(curMs)} / ${formatElapsedDuration(this.replayTotalMs)}`;
    }
    this.syncReplayControls();
    this.updateResetFace();
    if (this.replayStep === 0 || this.replayStep === total) {
      this.lastDisplayedRemainingDifficulty = undefined;
    } else {
      this.schedulePlayRemainingDifficulty();
    }
    this.updateBoardStats();
  }

  private syncReplayControls(): void {
    if (!this.replayActive) return;
    const total = this.replayDataActions.length;
    this.autoPlayPrevButton.disabled = this.replayStep <= 0;
    this.autoPlayNextButton.disabled = this.replayStep >= total;
    this.autoPlayNextButton.hidden = false;
    setResponsiveButtonLabel(this.autoPlayNextButton, '', 'Next');
    this.autoPlaySpeedGroup.hidden = false;
    this.autoPlaySlowerButton.disabled = this.replaySpeedIndex <= 0;
    this.autoPlayFasterButton.disabled =
      this.replaySpeedIndex >= MinesweeperUi.REPLAY_SPEEDS.length - 1;
    this.autoPlaySpeedResetButton.textContent =
      MinesweeperUi.REPLAY_SPEED_LABELS[this.replaySpeedIndex];
    this.autoPlaySpeedResetButton.setAttribute(
      'aria-pressed',
      String(this.replaySpeedIndex !== 2),
    );
    setResponsiveButtonLabel(
      this.autoPlayUntilButton,
      '',
      this.replayPlaying ? 'Pause' : 'Play',
    );
    this.autoPlayUntilButton.setAttribute(
      'aria-pressed',
      String(this.replayPlaying),
    );
  }

  private setReplaySpeedIndex(idx: number): void {
    this.replaySpeedIndex = Math.max(
      0,
      Math.min(idx, MinesweeperUi.REPLAY_SPEEDS.length - 1),
    );
    this.syncReplayControls();
    if (this.replayPlaying) {
      clearTimeout(this.replayTimer);
      this.scheduleNextReplayStep();
    }
  }

  private toggleReplayPlay(): void {
    if (!this.replayActive) return;
    if (this.replayPlaying) {
      this.stopReplayTimer();
      return;
    }
    if (this.replayStep >= this.replayDataActions.length) {
      this.applyReplayStep(0);
    }
    this.replayPlaying = true;
    this.syncReplayControls();
    this.scheduleNextReplayStep();
  }

  private stopReplayTimer(): void {
    clearTimeout(this.replayTimer);
    this.replayTimer = undefined;
    this.autoPlay.cancelScroll();
    if (this.replayPlaying) {
      this.replayPlaying = false;
      this.syncReplayControls();
    }
  }

  private scheduleNextReplayStep(): void {
    if (!this.replayActive || !this.replayPlaying) return;
    if (this.replayStep >= this.replayDataActions.length) {
      this.stopReplayTimer();
      return;
    }
    const prevMs =
      this.replayStep === 0
        ? 0
        : this.replayDataActions[this.replayStep - 1].elapsedMs;
    const nextMs = this.replayDataActions[this.replayStep].elapsedMs;
    const speed = MinesweeperUi.REPLAY_SPEEDS[this.replaySpeedIndex];
    const delay =
      speed === Infinity
        ? 16
        : Math.max(10, Math.round(Math.max(0, nextMs - prevMs) / speed));
    this.replayTimer = setTimeout(() => {
      this.replayTimer = undefined;
      if (!this.replayActive || !this.replayPlaying) return;
      this.applyReplayStep(this.replayStep + 1);
      if (this.replayStep < this.replayDataActions.length) {
        this.scheduleNextReplayStep();
      } else {
        this.stopReplayTimer();
      }
    }, delay);
  }

  private initBoardIdWorker() {
    const boardIdWorker = new BoardIdWorker();

    this.win.addEventListener('popstate', e => {
      this.undoDepth = Math.max(0, this.undoDepth - 1);
      this.syncMobileUndoButton();
      this.stopAutoPlay(true);
      const url = new URL(location.href);
      const boardId = url.searchParams.get('b');
      const viewState = url.searchParams.get('s') ?? undefined;
      const view = url.searchParams.get('v') ?? undefined;
      const replayParam = url.searchParams.get('r') ?? undefined;
      const seq = (e.state as {historySeq?: number} | null)?.historySeq;
      const savedHistory =
        seq !== undefined ? this.replayHistoryMap.get(seq) : undefined;
      if (savedHistory) {
        this.replayActions = savedHistory.actions.slice();
        this.replayIncomplete = savedHistory.incomplete;
      } else {
        this.replayActions = [];
        this.replayIncomplete = Boolean(viewState);
      }
      if (this.replayActive && !replayParam) {
        this.exitReplayMode();
      }
      const parsedMode = parseModeParam(url);
      if (parsedMode.legacyPracticeUsed) {
        syncModeUrlParam(url, {practiceLevel: parsedMode.practiceLevel});
        this.win.history.replaceState({}, '', url);
      }
      const {builderMode, tournamentMode, practiceLevel} = parsedMode;
      const hlRaw = url.searchParams.get('h') ?? undefined;
      this.pendingHighlightsRaw = hlRaw;
      this.activeHighlights = undefined;
      this.hintController.startHintPos = undefined;
      if (this.tournamentMode && !tournamentMode) {
        this.exitTournamentMode();
      }
      if (isTournamentToken(boardId)) {
        if (!tournamentMode) {
          this.exitTournamentMode();
          this.builder.showToast('This board is locked for Tournament mode.');
          const clean = new URL(location.href);
          clean.searchParams.delete('b');
          clean.searchParams.delete('s');
          clean.searchParams.delete('t');
          syncModeUrlParam(clean, {});
          this.win.history.replaceState({}, '', clean);
          return;
        }
        void this.tournamentStore.resolve(boardId).then(resolved => {
          if (!resolved) {
            this.exitTournamentMode();
            this.builder.showToast('Invalid or tampered Tournament link.');
            return;
          }
          this.setPracticeMode(undefined);
          this.tournamentToken = boardId;
          this.tournamentBoardId = resolved.boardId;
          boardIdWorker.requestDecode({
            boardId: resolved.boardId,
            viewState: resolved.viewState ?? viewState,
          });
        });
        return;
      }
      if (builderMode) {
        if (boardId && this.tournamentStore.isBoardLockedForBuilder(boardId)) {
          this.builder.showToast(
            'Finish this Tournament board before opening it in Board Builder.',
          );
          const clean = new URL(location.href);
          clean.searchParams.delete('b');
          clean.searchParams.delete('s');
          clean.searchParams.delete('t');
          syncModeUrlParam(clean, {});
          this.win.history.replaceState({}, '', clean);
          return;
        }
        const popCriteria = parseCriteriaParam(url.searchParams.get('c'));
        this.setPracticeMode(practiceLevel);
        if (view && !boardId) {
          try {
            const nextView = decodeView(view);
            this.activeHighlights = this.parseHighlightsParam(
              hlRaw,
              nextView.width,
              nextView.height,
            );
            this.pendingHighlightsRaw = undefined;
            if (this.builder.isActive()) {
              this.builder.loadFromViewState(nextView, this.activeHighlights, {
                requireNoGuess: popCriteria.noGuess,
              });
              this.builder.syncHistoryFromPopstate(e.state);
            } else {
              this.enterBuilderViewMode(
                false,
                nextView,
                this.activeHighlights,
                {requireNoGuess: popCriteria.noGuess},
              );
            }
          } catch (err) {
            console.error('Failed to decode view for Builder:', err);
            this.pendingHighlightsRaw = undefined;
          }
          return;
        }
        let decodedState: KnownBoardState | undefined;
        if (boardId) {
          try {
            decodedState = decodeBoardState({boardId, viewState});
          } catch (err) {
            console.error('Failed to decode board for Builder:', err);
          }
        }
        const nextState: KnownBoardState = decodedState ?? {
          width: 9,
          height: 9,
          cellData: Array.from({length: 81}, () => ({
            isMine: false,
            openState: 0,
          })),
        };
        this.activeHighlights = this.parseHighlightsParam(
          hlRaw,
          nextState.width,
          nextState.height,
        );
        this.pendingHighlightsRaw = undefined;
        if (this.builder.isActive()) {
          this.builder.loadFromState(
            nextState,
            decodedState?.startPos,
            this.activeHighlights,
          );
          this.builder.syncHistoryFromPopstate(e.state);
        } else {
          this.enterBuilderMode(
            false,
            nextState,
            decodedState?.startPos,
            this.activeHighlights,
          );
        }
        return;
      }
      if (this.builder.isActive()) {
        this.builder.deactivate();
        this.setBuilderPanelPinned(false);
        this.builderConfigMenu.close(false);
        this.builderToggleBtn.setAttribute('aria-pressed', 'false');
        this.builderToggleBtn.title = 'Edit this board in Board Builder';
        this.builderToggleBtn.setAttribute(
          'aria-label',
          'Edit this board in Board Builder',
        );
        this.resetBoard();
        this.syncDomCellsFromGame();
      }
      if (boardId) {
        this.setPracticeMode(tournamentMode ? undefined : practiceLevel);
        boardIdWorker.requestDecode({boardId, viewState});
        if (
          !tournamentMode &&
          (this.tournamentMode || this.tournamentFinished)
        ) {
          this.exitTournamentMode();
        }
      } else if (view) {
        const popCriteria = parseCriteriaParam(url.searchParams.get('c'));
        this.setPracticeMode(practiceLevel);
        try {
          const nextView = decodeView(view);
          this.activeHighlights = this.parseHighlightsParam(
            hlRaw,
            nextView.width,
            nextView.height,
          );
          this.pendingHighlightsRaw = undefined;
          this.game.applyViewBoardState(
            nextView,
            {DECODING: true},
            {noGuess: popCriteria.noGuess},
          );
          this.syncBoardStateUi(false);
          this.applyPlayHighlights();
        } catch (e) {
          console.error('Failed to load view from URL:', e);
          this.pendingHighlightsRaw = undefined;
          this.rebuildMineField();
        }
      } else if (practiceLevel !== undefined) {
        this.pendingHighlightsRaw = undefined;
        this.startPracticeGame(practiceLevel);
      } else {
        this.pendingHighlightsRaw = undefined;
        this.rebuildMineField();
      }
    });

    boardIdWorker.addDecodeListener({
      handleDecodeResponse: state => {
        this.hintController.startHintPos = state.startPos;
        if (this.pendingHighlightsRaw !== undefined) {
          this.activeHighlights = this.parseHighlightsParam(
            this.pendingHighlightsRaw,
            state.width,
            state.height,
          );
          this.pendingHighlightsRaw = undefined;
        }
        this.game.applyBoardState(state, {DECODING: true});
        const timingParam = new URL(location.href).searchParams.get('t');
        let decodedTiming;
        try {
          decodedTiming = decodeTiming(timingParam ?? undefined);
        } catch (err) {
          console.error('Failed to decode timing from URL:', err);
        }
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
        const popMode = parseModeParam(new URL(location.href));
        if (popMode.tournamentMode) {
          const bId = new URL(location.href).searchParams.get('b');
          const vSt = new URL(location.href).searchParams.get('s') ?? undefined;
          if (bId) {
            if (isTournamentToken(bId)) {
              void this.tournamentStore.resolve(bId).then(resolved => {
                if (!resolved) return;
                this.activateTournamentFromLoadedBoard(
                  resolved.boardId,
                  resolved.viewState ?? vSt,
                  bId,
                );
              });
            } else {
              this.activateTournamentFromLoadedBoard(bId, vSt);
            }
          }
        }
      },
    });
    boardIdWorker.addEncodeListener(this);
    return boardIdWorker;
  }

  private logError(e: unknown) {
    console.error(e);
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

function fallbackTargetOrEventTarget(
  event: Event,
  fallbackTarget?: EventTarget,
): EventTarget | null {
  return fallbackTarget ?? event.target;
}

interface HintsConfig {
  singleHintEnabled: boolean;
  inferencesEnabled: boolean;
  probabilitiesEnabled: boolean;
  autoFlagEnabled?: boolean;
  holdMode?: boolean;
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
  showBuilderMode?: boolean;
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
  const mobileUndoButton = window.document.getElementById(
    'mobile_undo',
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
  const hintHoldModeElement = window.document.getElementById(
    'hint_hold_mode',
  ) as HTMLInputElement;
  const enableHintFaceElement = window.document.getElementById(
    'enable_hint_face',
  ) as HTMLInputElement;
  const enableEmojiAnimationsElement = window.document.getElementById(
    'enable_emoji_animations',
  ) as HTMLInputElement;
  const showBuilderModeElement = window.document.getElementById(
    'show_builder_mode',
  ) as HTMLInputElement;
  const showHighlightsElement = window.document.getElementById(
    'show_highlights',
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
  const autoPlayPrevButton = window.document.getElementById(
    'auto_play_prev',
  ) as HTMLButtonElement;
  const autoPlayNextButton = window.document.getElementById(
    'auto_play_next',
  ) as HTMLButtonElement;
  const replayProgressElement = window.document.getElementById(
    'replay_progress',
  ) as HTMLElement;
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
  const openInBuilderLink = window.document.getElementById(
    'open_in_builder_link',
  ) as HTMLAnchorElement;
  const shareBuilderCopy = window.document.getElementById(
    'share_builder_copy',
  ) as HTMLButtonElement;
  const sharePngCopy = window.document.getElementById(
    'share_png_copy',
  ) as HTMLButtonElement;
  const sharePngDownload = window.document.getElementById(
    'share_png_download',
  ) as HTMLButtonElement;
  const shareAsciiCopy = window.document.getElementById(
    'share_ascii_copy',
  ) as HTMLButtonElement;
  const shareAsciiImport = window.document.getElementById(
    'share_ascii_import',
  ) as HTMLButtonElement;
  const builderToggleBtn = window.document.getElementById(
    'builder_toggle_btn',
  ) as HTMLButtonElement;
  const builderMenu = window.document.getElementById(
    'builder_menu',
  ) as HTMLElement;
  const builderModeBadge = window.document.getElementById(
    'builder_mode_badge',
  ) as HTMLButtonElement;
  const builderMenuClose = window.document.getElementById(
    'builder_menu_close',
  ) as HTMLButtonElement;
  const builderExitBtn = window.document.getElementById(
    'builder_exit_btn',
  ) as HTMLButtonElement;
  const boardMenuPin = window.document.getElementById(
    'board_menu_pin',
  ) as HTMLButtonElement;
  const builderModeBoard = window.document.getElementById(
    'builder_mode_board',
  ) as HTMLInputElement;
  const builderModeView = window.document.getElementById(
    'builder_mode_view',
  ) as HTMLInputElement;
  const builderModeHighlight = window.document.getElementById(
    'builder_mode_highlight',
  ) as HTMLButtonElement;
  const builderToolSelect = window.document.getElementById(
    'builder_tool_select',
  ) as HTMLButtonElement;
  const builderPanelPaste = window.document.getElementById(
    'builder_panel_paste',
  ) as HTMLButtonElement;
  const builderClearHighlights = window.document.getElementById(
    'builder_clear_highlights',
  ) as HTMLButtonElement;
  const builderClearConfidence = window.document.getElementById(
    'builder_clear_confidence',
  ) as HTMLButtonElement;
  const builderAutoFlood = window.document.getElementById(
    'builder_auto_flood',
  ) as HTMLInputElement;
  const builderShowProbs = window.document.getElementById(
    'builder_show_probs',
  ) as HTMLInputElement;
  const builderRequireNoGuess = window.document.getElementById(
    'builder_require_no_guess',
  ) as HTMLInputElement;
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
  const shareReplayCopy = window.document.getElementById(
    'share_replay_copy',
  ) as HTMLButtonElement;
  const shareTournamentMode = window.document.getElementById(
    'share_tournament_mode',
  ) as HTMLInputElement;
  const tournamentBadgeText = window.document.getElementById(
    'tournament_badge_text',
  ) as HTMLElement;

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

  const boardMenuClose = win.document.getElementById(
    'board_menu_close',
  ) as HTMLButtonElement;
  const practiceMenuClose = win.document.getElementById(
    'practice_menu_close',
  ) as HTMLButtonElement;
  const settingsMenuClose = win.document.getElementById(
    'settings_menu_close',
  ) as HTMLButtonElement;

  const boardConfigMenu = new Menu(boardMenu, boardMenuPulldown, [
    [boardMenuClose, boardMenuPin],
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
    [builderModeBoard, builderModeView, builderModeHighlight],
    [builderToolSelect, builderPanelPaste],
    [builderAutoFlood],
    [builderShowProbs],
    [builderRequireNoGuess],
    [builderClearHighlights],
    [builderClearConfidence],
  ]);

  const practiceConfigMenu = new Menu(practiceMenu, practiceModeBadge, [
    [practiceMenuClose],
    practiceLevelButtons,
    [practiceExitButton],
  ]);

  const builderConfigMenu = new Menu(builderMenu, builderModeBadge, [
    [builderMenuClose],
    [builderExitBtn],
  ]);

  const settingsMenu = new Menu(settingsMenuElement, settingsMenuPulldown, [
    [settingsMenuClose],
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
    [mobileZoomOutButton, mobileZoomInButton],
    [hintsToggle],
    [enableSingleHintElement],
    [enableInferencesElement],
    [enableProbabilitiesElement],
    [enableAutoFlagElement],
    [hintHoldModeElement],
    [autoPlayToggle],
    [enableAutoPlayElement],
    [autoPlayDelayMsElement],
    [autoPlayChordStrategySelect],
    [autoPlayIncludeMinesElement],
    [autoPlayFlagLevelSelect],
    [emojiToggle],
    [enableHintFaceElement],
    [enableEmojiAnimationsElement],
    [showHighlightsElement],
    [showBuilderModeElement],
    [menuHelpButton],
  ]);

  return {
    bodyElement,
    menuBackdrop,
    boardMenu,
    boardMenuPulldown,
    boardMenuPin,
    builderMenu,
    builderModeBadge,
    builderConfigMenu,
    builderExitBtn,
    builderToggleBtn,
    openInBuilderLink,
    shareBuilderCopy,
    sharePngCopy,
    sharePngDownload,
    shareAsciiCopy,
    shareAsciiImport,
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
    mobileUndoButton,
    mobileHintToggleButton,
    mobileZoomOutButton,
    mobileZoomInButton,
    enableSingleHintElement,
    enableInferencesElement,
    enableProbabilitiesElement,
    enableAutoFlagElement,
    hintHoldModeElement,
    enableHintFaceElement,
    enableEmojiAnimationsElement,
    showBuilderModeElement,
    showHighlightsElement,
    enableAutoPlayElement,
    autoPlayDelayMsElement,
    autoPlayChordStrategySelect,
    autoPlayIncludeMinesElement,
    autoPlayFlagLevelSelect,
    autoPlayBar,
    autoPlayPrevButton,
    autoPlayNextButton,
    replayProgressElement,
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
    shareReplayCopy,
    shareTournamentMode,
    tournamentBadgeText,
    mineFieldBoard,
    minefieldScrollElement,
    minefieldBoardWrapper,
    resetButton,
    minesRemainingElements,
    timerElements,
    debugElement,
  };
}
