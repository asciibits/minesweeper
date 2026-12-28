import {AnimationItem, LottiePlayer} from 'lottie-web';
import {
  EmojiController,
  ResetEmojiState,
  resolveResetLottiePath,
} from './emoji_controller.js';

function baseState(overrides: Partial<ResetEmojiState> = {}): ResetEmojiState {
  return {
    animationsEnabled: true,
    isHuntingUi: false,
    isPaused: false,
    isExploded: false,
    isComplete: false,
    isStarted: true,
    fateFailed: false,
    isAutoPlaying: false,
    isPracticeMode: false,
    fateMode: 'NORMAL',
    hintClass: undefined,
    ...overrides,
  };
}

function makeFakeElement(
  initialCanvas?: {width: number; height: number},
  queryAll: Record<string, unknown[]> = {},
) {
  const classes = new Set<string>();
  let canvas = initialCanvas;
  const children: unknown[] = [];
  return {
    className: '',
    style: {display: ''},
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    replaceChildren: (...nodes: unknown[]) => {
      children.length = 0;
      children.push(...nodes);
    },
    querySelector: (sel: string) => (sel === 'canvas' ? canvas : null),
    querySelectorAll: (sel: string) => queryAll[sel] ?? [],
    setCanvas: (next: {width: number; height: number} | undefined) => {
      canvas = next;
    },
    children,
  };
}

function makeFakeWindow(docHidden = false) {
  const doc = {
    hidden: docHidden,
    createElement: () => makeFakeElement(),
    querySelectorAll: () => [],
  };
  return {document: doc} as unknown as Window;
}

function makeFakeAnim() {
  return {
    play: jasmine.createSpy('play'),
    pause: jasmine.createSpy('pause'),
    destroy: jasmine.createSpy('destroy'),
    setSubframe: jasmine.createSpy('setSubframe'),
  } as unknown as AnimationItem & {
    play: jasmine.Spy;
    pause: jasmine.Spy;
    destroy: jasmine.Spy;
    setSubframe: jasmine.Spy;
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

describe('resolveResetLottiePath', () => {
  it('returns undefined when animations are disabled', () => {
    expect(resolveResetLottiePath(baseState({animationsEnabled: false}))).toBe(
      undefined,
    );
  });

  it('respects top-level UI priority order', () => {
    expect(
      resolveResetLottiePath(baseState({isHuntingUi: true, isPaused: true})),
    ).toBe('./images/nerd_face.json');
    expect(
      resolveResetLottiePath(baseState({isPaused: true, isExploded: true})),
    ).toBe('./images/sleep.json');
    expect(
      resolveResetLottiePath(baseState({isExploded: true, isComplete: true})),
    ).toBe('./images/x_eyes.json');
    expect(resolveResetLottiePath(baseState({isComplete: true}))).toBe(
      './images/sunglasses_face.json',
    );
    expect(resolveResetLottiePath(baseState({isStarted: false}))).toBe(
      './images/smile.json',
    );
  });

  it('maps in-game overlays, practice mode, fate modes, and hint classes', () => {
    expect(resolveResetLottiePath(baseState({fateFailed: true}))).toBe(
      './images/dizzy_face.json',
    );
    expect(resolveResetLottiePath(baseState({isAutoPlaying: true}))).toBe(
      './images/cowboy.json',
    );
    expect(
      resolveResetLottiePath(
        baseState({isPracticeMode: true, fateMode: 'HELL'}),
      ),
    ).toBe('./images/monocle.json');
    expect(resolveResetLottiePath(baseState({fateMode: 'HELL'}))).toBe(
      './images/imp_smile.json',
    );
    expect(resolveResetLottiePath(baseState({fateMode: 'HEAVEN'}))).toBe(
      './images/halo.json',
    );
    expect(
      resolveResetLottiePath(baseState({hintClass: 'guess-estimated'})),
    ).toBe('./images/dizzy_face.json');
    expect(
      resolveResetLottiePath(baseState({hintClass: 'guess-unlikely'})),
    ).toBe('./images/rage.json');
    expect(resolveResetLottiePath(baseState({hintClass: 'guess-likely'}))).toBe(
      './images/raised_eyebrow.json',
    );
    expect(resolveResetLottiePath(baseState({hintClass: 'hard'}))).toBe(
      './images/thinking_face.json',
    );
    expect(resolveResetLottiePath(baseState({hintClass: 'easy'}))).toBe(
      './images/slightly_happy.json',
    );
  });
});

describe('EmojiController recovery', () => {
  it('clears .lottie-active on fetch failure and retries on the next sync', async () => {
    const win = makeFakeWindow(false);
    const resetBtn = makeFakeElement();
    const anim = makeFakeAnim();
    const lottiePlayer = {
      loadAnimation: jasmine.createSpy('loadAnimation').and.returnValue(anim),
    } as unknown as LottiePlayer;

    let attempts = 0;
    const origFetch = globalThis.fetch;
    spyOn(console, 'error');
    globalThis.fetch = (async () => {
      attempts++;
      if (attempts === 1) {
        throw new Error('network down');
      }
      return {json: async () => ({v: '5.0'})} as Response;
    }) as typeof fetch;

    try {
      const controller = new EmojiController(
        win,
        resetBtn as unknown as HTMLElement,
        () => baseState({fateMode: 'HELL'}),
        () => true,
        lottiePlayer,
      );

      controller.syncResetEmojiAnimation();
      await flushMicrotasks();
      expect(resetBtn.classList.contains('lottie-active')).toBe(false);
      expect(console.error).toHaveBeenCalled();

      controller.syncResetEmojiAnimation();
      await flushMicrotasks();
      expect(attempts).toBe(2);
      expect(resetBtn.classList.contains('lottie-active')).toBe(true);
      expect(lottiePlayer.loadAnimation).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('clears .lottie-active when loadAnimation throws', async () => {
    const win = makeFakeWindow(false);
    const resetBtn = makeFakeElement();
    const lottiePlayer = {
      loadAnimation: jasmine
        .createSpy('loadAnimation')
        .and.throwError('canvas boom'),
    } as unknown as LottiePlayer;

    const origFetch = globalThis.fetch;
    spyOn(console, 'error');
    globalThis.fetch = (async () =>
      ({
        json: async () => ({v: '5.0'}),
      }) as Response) as typeof fetch;

    try {
      const controller = new EmojiController(
        win,
        resetBtn as unknown as HTMLElement,
        () => baseState({fateMode: 'HEAVEN'}),
        () => true,
        lottiePlayer,
      );

      controller.syncResetEmojiAnimation();
      await flushMicrotasks();
      expect(resetBtn.classList.contains('lottie-active')).toBe(false);
      expect(console.error).toHaveBeenCalled();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('recreates a 0x0 reset canvas on visibilitychange resume', async () => {
    const win = makeFakeWindow(false);
    const resetBtn = makeFakeElement({width: 0, height: 0});
    const anim1 = makeFakeAnim();
    const anim2 = makeFakeAnim();
    let calls = 0;
    const lottiePlayer = {
      loadAnimation: jasmine
        .createSpy('loadAnimation')
        .and.callFake(() => (++calls === 1 ? anim1 : anim2)),
    } as unknown as LottiePlayer;

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      ({
        json: async () => ({v: '5.0'}),
      }) as Response) as typeof fetch;

    try {
      const controller = new EmojiController(
        win,
        resetBtn as unknown as HTMLElement,
        () => baseState({fateMode: 'HELL'}),
        () => true,
        lottiePlayer,
      );

      controller.syncResetEmojiAnimation();
      await flushMicrotasks();
      expect(lottiePlayer.loadAnimation).toHaveBeenCalledTimes(1);

      controller.handleVisibilityChange();
      await flushMicrotasks();
      expect(anim1.destroy).toHaveBeenCalledTimes(1);
      expect(lottiePlayer.loadAnimation).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('still calls syncStaticEmojiVisibility when resetLottie is unset', () => {
    const win = makeFakeWindow(false);
    const resetBtn = makeFakeElement();
    const controller = new EmojiController(
      win,
      resetBtn as unknown as HTMLElement,
      () => baseState(),
      () => false,
    );
    const spy = spyOn(controller, 'syncStaticEmojiVisibility');

    controller.handleVisibilityChange();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
