import {ResetEmojiState, resolveResetLottiePath} from './emoji_controller.js';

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
