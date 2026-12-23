import {expect, test} from '@playwright/test';
import {
  cellAt,
  gotoGame,
  selectBeginnerPreset,
  startGameAt,
  trackPageErrors,
} from './helpers';

test.describe('Advanced flows & regressions', () => {
  test('switching Expert -> Beginner/Intermediate with WR min resets minBbbv cleanly', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await page.locator('#board_menu_pulldown').click();
    await page.locator('#advanced_criteria_toggle').click();
    await expect(page.locator('#wr_bbbv')).toBeChecked();
    expect(
      await page
        .locator('#bbbv_min')
        .evaluate(el => (el as HTMLInputElement).valueAsNumber),
    ).toBe(100);

    // Expert -> Intermediate resets minBbbv to 30 (not clamped to Expert's 100).
    await page.locator('#intermediate_preset').click();
    expect(
      await page
        .locator('#bbbv_min')
        .evaluate(el => (el as HTMLInputElement).valueAsNumber),
    ).toBe(30);

    // Intermediate -> Beginner resets minBbbv to 2 and starts a game promptly.
    await page.locator('#beginner_preset').click();
    expect(
      await page
        .locator('#bbbv_min')
        .evaluate(el => (el as HTMLInputElement).valueAsNumber),
    ).toBe(2);
    await page.keyboard.press('Escape');

    await startGameAt(page, 4, 4);
    await expect(page.locator('#minefield .cell.open').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('animated Auto Play speed controls slow down stickily and reset from fast-forward', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#auto_play_toggle').click();
    await page.locator('label[for="enable_auto_play"].switch').click();
    // Use a slow base delay so Play Until stays running long enough to inspect controls.
    await page.locator('#auto_play_delay_ms').fill('800');
    await page.locator('#auto_play_delay_ms').dispatchEvent('change');
    await page.keyboard.press('Escape');

    // Use a larger 16x16 Intermediate board so Play Until has plenty of steps.
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#intermediate_preset').click();
    await page.keyboard.press('Escape');
    await startGameAt(page, 8, 8);

    await page.locator('#auto_play_level').selectOption('8');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed')).toBeVisible();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('1x');

    // Slow down to 0.5x, stop, restart -> slow speed stays sticky.
    await page.locator('#auto_play_slower').click();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('0.5x');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed')).toBeHidden();

    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed')).toBeVisible();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('0.5x');

    // Speed up past 1x -> stop resets fast-forward speed back to 1x.
    await page.locator('#auto_play_faster').click();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('1x');
    await page.locator('#auto_play_faster').click();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('2x');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed')).toBeHidden();

    // Restarting after a fast-forward stops at 1x, not 2x.
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('1x');
    await page.locator('#auto_play_until').click();

    expect(errors).toEqual([]);
  });

  test('completes a board via Auto Play, exposes timing in Share link, and handles Hell loss', async ({
    page,
    browserName,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    // Enable Auto Play at 0ms and finish a Beginner board cleanly.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#auto_play_toggle').click();
    await page.locator('label[for="enable_auto_play"].switch').click();
    await page.locator('#auto_play_delay_ms').fill('0');
    await page.locator('#auto_play_delay_ms').dispatchEvent('change');
    await page.keyboard.press('Escape');

    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);
    await page.locator('#auto_play_level').selectOption('8');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('body')).toHaveClass(/\bcomplete\b/);

    // Share -> Current state preserves timing once completed (Chromium clipboard grant).
    if (browserName === 'chromium') {
      await page.locator('#share_button').click();
      await page.locator('#share_state_copy').click();
      const stateUrl = new URL(
        await page.evaluate(() => navigator.clipboard.readText()),
      );
      expect(stateUrl.searchParams.get('timing')).toBeTruthy();
      await page.keyboard.press('Escape');
    }

    // Switch to Hell fate and disable No Guess so guessing explodes immediately.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('label[for="hell_fate"]').click();
    await page.keyboard.press('Escape');
    await page.locator('#board_menu_pulldown').click();
    await page.locator('label[for="no_guess"].switch').click();
    await page.locator('label[for="mine_possible"]').click();
    await page.keyboard.press('Escape');

    // Reset to a fresh 5x5 / 25-mine board (all mines) -> clicking any cell explodes deterministically.
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#width').fill('5');
    await page.locator('#height').fill('5');
    await page.locator('#mines').fill('25');
    await page.locator('#mines').dispatchEvent('change');
    await page.keyboard.press('Escape');
    await page.locator('#reset').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(25);
    await expect(page.locator('body')).not.toHaveClass(/\bhunting\b/);
    await cellAt(page, 0, 0).click();
    await expect(page.locator('body')).toHaveClass(/\bexplode\b/);

    expect(errors).toEqual([]);
  });

  test('exits Practice Mode via #practice_exit and #board_practice_exit buttons', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    // Exit via Practice badge dropdown (#practice_exit).
    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await page.locator('#practice_mode_badge').click();
    await expect(page.locator('#practice_menu_close')).toBeVisible();
    await page.locator('#practice_menu_close').click();
    await expect(page.locator('#practice_menu')).not.toHaveClass(/\bactive\b/);
    await page.locator('#practice_mode_badge').click();
    await page.locator('#practice_exit').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpractice-mode\b/);

    // Exit via Board menu notice (#board_practice_exit).
    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#board_practice_exit').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpractice-mode\b/);

    expect(errors).toEqual([]);
  });

  test('supports desktop Space-drag panning on an oversized board', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 700, height: 500});
    await gotoGame(page);

    // Ensure Expert (30x16) overflows the compact viewport.
    const scroller = page.locator('.minefield_scroll');
    const before = await scroller.evaluate(el => ({
      scrollLeft: el.scrollLeft,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(before.scrollWidth).toBeGreaterThan(before.clientWidth);

    const box = await scroller.boundingBox();
    expect(box).not.toBeNull();
    const startX = box!.x + box!.width * 0.7;
    const startY = box!.y + box!.height * 0.5;

    await page.keyboard.down('Space');
    await expect(page.locator('body')).toHaveClass(/\bspace_pan\b/);
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 150, startY, {steps: 5});
    await page.mouse.up();
    await page.keyboard.up('Space');

    const afterLeft = await scroller.evaluate(el => el.scrollLeft);
    expect(afterLeft).toBeGreaterThan(before.scrollLeft);
    expect(errors).toEqual([]);
  });

  test('board_builder.html renders Board Mode, edits mines/walls/openings, syncs URL & undo/redo', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const response = await page.goto('/board_builder.html');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Board Builder');
    await expect(page.locator('#builder_panel')).toBeVisible();
    await expect(page.locator('#builder_grid .cell')).toHaveCount(81);

    // Place a mine at (0,0) with default left brush.
    const c00 = page.locator('#builder_grid .cell[data-index="0"]');
    await c00.click();
    await expect(c00).toHaveClass(/\bmine\b/);
    await expect(page).toHaveURL(/board_id=/);
    await expect(page.locator('#mines_remaining')).toHaveText(/0\s*0\s*1/);

    // Place a wall at (1,0) via palette selection.
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click();
    const c10 = page.locator('#builder_grid .cell[data-index="1"]');
    await c10.click();
    await expect(c10).toHaveClass(/\bwall\b/);

    // Set start cell at (5,5) and verify live evaluation runs.
    await page
      .locator('#builder_palette .builder_brush[data-brush="START"]')
      .click();
    const c55 = page.locator('#builder_grid .cell[data-index="50"]');
    await c55.click();
    await expect(c55).toHaveClass(/\bstart_hint\b/);
    await expect(page).toHaveURL(/start=5%2C5|start=5,5/);
    await expect(page.locator('#board_stats')).toContainText(/No-Guess/i);
    await expect(page.locator('#board_stats')).toContainText(/Peak:/i);

    // Switch to Openings sub-mode: walls bleed through, translucent counts appear.
    await page.locator('label[for="builder_submode_openings"]').click();
    await expect(c10).toHaveClass(/\bwall\b/);
    const c01 = page.locator('#builder_grid .cell[data-index="9"]');
    await expect(c01).toHaveClass(/\btranslucent_count\b/);

    // Verify shared Settings menu opens and switches theme.
    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);
    await page.locator('label[for="dark_color"]').click();
    await expect(page.locator('body')).toHaveClass(/\bdark\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings_menu')).not.toHaveClass(/\bactive\b/);

    // Undo removes start cell via browser history.
    await page.keyboard.press('Control+z');
    await expect(c55).not.toHaveClass(/\bstart_hint\b/);
    // Redo restores it.
    await page.keyboard.press('Control+Shift+z');
    await expect(c55).toHaveClass(/\bstart_hint\b/);

    expect(errors).toEqual([]);
  });
});
