import lottie, {AnimationItem, LottiePlayer} from 'lottie-web';
import {FateMode} from '../minesweeper/game_engine.js';

/**
 * Canonical list of emoji asset basenames shared across SVG and Lottie
 * preloading.
 */
export const EMOJI_NAMES = [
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
  'trophy',
  'x_eyes',
] as const;

type EmojiName = (typeof EMOJI_NAMES)[number] | 'hammer_and_wrench';

/**
 * Menu icons that animate when emoji animations are enabled and their container
 * is open.
 */
const STATIC_EMOJI_MAP: ReadonlyArray<readonly [selector: string, EmojiName]> =
  [
    ['.heaven_icon', 'halo'],
    ['.normal_icon', 'slightly_happy'],
    ['.hell_icon', 'imp_smile'],
  ];

function emojiLottiePath(name: EmojiName): string {
  return `./images/${name}.json`;
}

function getLottiePlayer(): LottiePlayer {
  return (
    (lottie as unknown as {default?: LottiePlayer}).default ??
    (lottie as unknown as LottiePlayer)
  );
}

/** Game/UI state inputs used to select the active reset-button Lottie animation. */
export interface ResetEmojiState {
  animationsEnabled: boolean;
  /**
   * Optional explicit emoji override (e.g., Board Builder's
   * `hammer_and_wrench`).
   */
  overrideEmoji?: EmojiName;
  isHuntingUi: boolean;
  isPaused: boolean;
  isExploded: boolean;
  isComplete: boolean;
  isStarted: boolean;
  fateFailed: boolean;
  isAutoPlaying: boolean;
  isPracticeMode: boolean;
  isTournamentMode?: boolean;
  fateMode: FateMode;
  hintClass:
    | 'guess-estimated'
    | 'guess-unlikely'
    | 'guess-likely'
    | 'hard'
    | 'easy'
    | undefined;
}

/** Pure mapping from game/UI state to the reset button's emoji basename. */
function resolveResetEmojiName(state: ResetEmojiState): EmojiName {
  if (state.overrideEmoji) return state.overrideEmoji;
  if (state.isHuntingUi) return 'nerd_face';
  if (state.isPaused) return 'sleep';
  if (state.isExploded) return 'x_eyes';
  if (state.isComplete) return 'sunglasses_face';
  if (!state.isStarted) return 'smile';
  if (state.fateFailed) return 'dizzy_face';
  if (state.isAutoPlaying) return 'cowboy';
  if (state.isPracticeMode) return 'monocle';
  if (state.isTournamentMode) return 'trophy';
  if (state.fateMode === 'HELL') return 'imp_smile';
  if (state.fateMode === 'HEAVEN') return 'halo';
  if (state.hintClass === 'guess-estimated') return 'dizzy_face';
  if (state.hintClass === 'guess-unlikely') return 'rage';
  if (state.hintClass === 'guess-likely') return 'raised_eyebrow';
  if (state.hintClass === 'hard') return 'thinking_face';
  return 'slightly_happy';
}

/**
 * Pure mapping from game/UI state to the reset button's static SVG path
 * (ignores animation settings).
 */
export function resolveResetStaticSvgPath(state: ResetEmojiState): string {
  return `./images/${resolveResetEmojiName(state)}.svg`;
}

/**
 * Pure mapping from game/UI state to the reset button's Lottie JSON path (if
 * enabled).
 */
export function resolveResetLottiePath(
  state: ResetEmojiState,
): string | undefined {
  if (!state.animationsEnabled) return undefined;
  return emojiLottiePath(resolveResetEmojiName(state));
}

/**
 * Manages font/SVG/Lottie resource preloading, Lottie JSON caching, the
 * animated reset button emoji, and animated Fate-menu emoji icons.
 */
export class EmojiController {
  private resetLottie?: AnimationItem;
  private resetLottiePath?: string;
  private readonly lottieDataCache = new Map<string, unknown>();
  private readonly lottieDataPending = new Map<string, Promise<unknown>>();
  private staticLottieEnabled?: boolean;
  private staticLottieAnimations: Array<{
    anim: AnimationItem;
    el: Element;
  }> = [];

  constructor(
    private readonly win: Window,
    private readonly resetButton: HTMLElement,
    private readonly getState: () => ResetEmojiState,
    private readonly isAnimationsEnabled: () => boolean,
    private readonly lottiePlayer: LottiePlayer = getLottiePlayer(),
  ) {}

  /**
   * Preloads custom fonts, SVG assets, and Lottie JSON payloads (with a 2 s
   * cap).
   */
  preloadResources(): Promise<void> {
    const svgPaths = [
      './images/mine.svg',
      './images/flag.svg',
      ...EMOJI_NAMES.map(name => `./images/${name}.svg`),
    ];
    const lottiePaths = EMOJI_NAMES.map(emojiLottiePath);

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

  /**
   * Pauses or resumes reset and menu Lottie animations on page visibility
   * changes.
   */
  handleVisibilityChange(): void {
    if (this.resetLottie) {
      if (this.win.document.hidden) {
        this.resetLottie.pause();
      } else {
        const canvas = this.resetButton.querySelector('canvas');
        if (canvas && (canvas.width === 0 || canvas.height === 0)) {
          // Lottie caches internal canvas dimensions at load time; recreate
          // animations initialized while hidden or zero-sized on resume.
          this.resetLottiePath = undefined;
          this.syncResetEmojiAnimation();
        } else {
          this.resetLottie.play();
        }
      }
    }
    this.syncStaticEmojiVisibility();
  }

  /**
   * Updates the reset button's Lottie animation to match the current game/UI
   * state.
   */
  syncResetEmojiAnimation(): void {
    const path = resolveResetLottiePath(this.getState());
    if (!path) {
      this.clearResetLottie();
      return;
    }
    if (path === this.resetLottiePath) {
      if (this.resetLottie && !this.win.document.hidden) {
        const canvas = this.resetButton.querySelector('canvas');
        if (canvas && (canvas.width === 0 || canvas.height === 0)) {
          this.resetLottiePath = undefined;
        } else {
          return;
        }
      } else {
        return;
      }
    }
    this.resetLottiePath = path;
    const cached = this.lottieDataCache.get(path);
    if (cached !== undefined) {
      this.applyResetLottieData(cached);
      return;
    }
    void this.loadLottieData(path).then(
      data => {
        if (this.resetLottiePath === path) {
          this.applyResetLottieData(data);
        }
      },
      err => {
        console.error(`Failed to load reset emoji animation (${path}):`, err);
        if (this.resetLottiePath === path) {
          this.clearResetLottie();
        }
      },
    );
  }

  /**
   * Plays static/menu Lottie icons only while their containing overlay is open
   * and tab is visible.
   */
  syncStaticEmojiVisibility(): void {
    for (const {anim, el} of this.staticLottieAnimations) {
      const inSettings = el.closest('#settings_menu.active') !== null;
      const inHelp = el.closest('dialog[open]') !== null;
      const isVisible =
        !this.win.document.hidden &&
        (inSettings || inHelp) &&
        el.getClientRects().length > 0;
      if (isVisible) {
        const canvas = el.querySelector('canvas');
        if (canvas && (canvas.width === 0 || canvas.height === 0)) {
          // Lottie caches internal OffscreenCanvas dimensions at load time;
          // recreate hidden-initialized animations once visible.
          this.staticLottieEnabled = undefined;
          this.syncStaticEmojiAnimations();
          return;
        }
        anim.play();
      } else {
        anim.pause();
      }
    }
  }

  /**
   * Creates or destroys animated Fate-menu emoji icons when the Animate toggle
   * changes.
   */
  syncStaticEmojiAnimations(): void {
    const enabled = this.isAnimationsEnabled();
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
    for (const [selector, name] of STATIC_EMOJI_MAP) {
      const path = emojiLottiePath(name);
      void this.loadLottieData(path).then(
        animationData => {
          if (this.staticLottieEnabled !== true) {
            return;
          }
          for (const el of this.win.document.querySelectorAll(selector)) {
            const container = this.win.document.createElement('span');
            container.className = 'lottie-emoji';
            container.style.display = 'block';
            el.replaceChildren(container);
            el.classList.add('lottie-active');
            try {
              const anim = this.lottiePlayer.loadAnimation({
                container,
                renderer: 'canvas',
                loop: true,
                autoplay: false,
                animationData,
              });
              anim.setSubframe(false);
              this.staticLottieAnimations.push({anim, el});
            } catch (err) {
              console.error(`Failed to render menu emoji (${path}):`, err);
              el.classList.remove('lottie-active');
              el.replaceChildren();
            }
          }
          this.syncStaticEmojiVisibility();
        },
        err => {
          console.error(`Failed to load menu emoji animation (${path}):`, err);
        },
      );
    }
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

  private clearResetLottie(): void {
    if (this.resetLottie) {
      this.resetLottie.destroy();
      this.resetLottie = undefined;
    }
    this.resetLottiePath = undefined;
    this.resetButton.classList.remove('lottie-active');
    this.resetButton.replaceChildren();
  }

  private applyResetLottieData(animationData: unknown): void {
    if (this.resetLottie) {
      this.resetLottie.destroy();
      this.resetLottie = undefined;
    }
    const container = this.win.document.createElement('div');
    container.className = 'lottie-emoji';
    this.resetButton.replaceChildren(container);
    this.resetButton.classList.add('lottie-active');
    try {
      this.resetLottie = this.lottiePlayer.loadAnimation({
        container,
        renderer: 'canvas',
        loop: true,
        autoplay: !this.win.document.hidden,
        animationData,
      });
      this.resetLottie.setSubframe(false);
    } catch (err) {
      console.error('Failed to render reset emoji animation:', err);
      this.clearResetLottie();
    }
  }
}
