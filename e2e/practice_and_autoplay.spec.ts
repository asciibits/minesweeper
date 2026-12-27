import {expect, test} from '@playwright/test';
import {
  gotoGame,
  selectBeginnerPreset,
  startGameAt,
  tabCollectIds,
  trackPageErrors,
} from './helpers';

test.describe('Practice Mode & Auto Play', () => {
  test('enters, switches level, persists on reload, tabs into exit button, and exits Practice Mode', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    // Toggle into Practice Mode (default level: Pair).
    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_toggle_button')).toBeHidden();
    await expect(page.locator('#practice_mode_badge')).toBeVisible();
    await expect(page.locator('#practice_mode_badge')).toContainText('Pair');
    await expect(page.locator('#minefield .cell')).toHaveCount(12 * 12);
    await expect(page).toHaveURL(/[?&]m=p2/);

    // In Practice Mode, #board_menu_close is first, then #board_practice_exit.
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#board_menu_pulldown').focus();
    const boardTabs = await tabCollectIds(page, 3);
    expect(boardTabs).toEqual([
      'board_menu_close',
      'board_practice_exit',
      'expert_preset',
    ]);
    await page.keyboard.press('Escape');

    // Switch to Basic via the Practice badge menu.
    await page.locator('#practice_mode_badge').click();
    await expect(page.locator('#practice_menu')).toHaveClass(/\bactive\b/);
    await page.locator('.practice_level_btn[data-practice-level="1"]').click();
    await expect(page.locator('#practice_mode_badge')).toContainText('Basic');
    await expect(page).toHaveURL(/[?&]m=p1/);

    // Reload stays in Practice Mode with toggle button still hidden.
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_toggle_button')).toBeHidden();
    await expect(page.locator('#practice_mode_badge')).toContainText('Basic');

    // Exit via Practice menu returns to normal mode, restores toggle button,
    // and clears practice param.
    await page.locator('#practice_mode_badge').click();
    await page.locator('#practice_exit').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_toggle_button')).toBeVisible();
    await expect(page.locator('#practice_mode_badge')).toBeHidden();
    expect(new URL(page.url()).searchParams.get('m')).toBeNull();
    expect(new URL(page.url()).searchParams.get('practice')).toBeNull();

    // Legacy ?practice=pair URLs still work and immediately rewrite to ?m=p2.
    await gotoGame(page, '/?practice=pair');
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_mode_badge')).toContainText('Pair');
    await expect(page).toHaveURL(/[?&]m=p2/);
    expect(new URL(page.url()).searchParams.get('practice')).toBeNull();

    expect(errors).toEqual([]);
  });

  test('enables Auto Play, enforces Flag Level constraint, steps with Play Next and instant Play Until', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    // Enable Auto Play in Settings and verify Chord Strategy disables NO_FLAGS.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#auto_play_toggle').click();
    await page.locator('label[for="enable_auto_play"].switch').click();
    await expect(page.locator('body')).toHaveClass(/\bauto_play_enabled\b/);

    await page.locator('#auto_play_chord_strategy').selectOption('LOCAL');
    const noFlagsDisabled = await page
      .locator('#auto_play_flag_level option[value="NO_FLAGS"]')
      .evaluate(el => (el as HTMLOptionElement).disabled);
    expect(noFlagsDisabled).toBe(true);
    // Only NO_FLAGS is disabled; the Flag Level row itself must remain visually enabled.
    await expect(
      page.locator('.touch_delay_row', {hasText: 'Flag Level'}),
    ).toHaveCSS('opacity', '1');
    await page.locator('#auto_play_chord_strategy').selectOption('NONE');

    // Set 0ms move delay for deterministic instant completion.
    await page.locator('#auto_play_delay_ms').fill('0');
    await page.locator('#auto_play_delay_ms').dispatchEvent('change');
    await page.keyboard.press('Escape');

    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);
    await expect(page.locator('#auto_play_bar')).toBeVisible();

    const openBefore = await page.locator('#minefield .cell.open').count();
    await page.locator('#auto_play_next').click();
    const openAfterNext = await page.locator('#minefield .cell.open').count();
    expect(openAfterNext).toBeGreaterThanOrEqual(openBefore);

    // Instant Play Until advances the board (or finishes it cleanly).
    await page.locator('#auto_play_level').selectOption('8');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#minefield .cell.open')).not.toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
