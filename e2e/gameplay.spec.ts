import {expect, test} from '@playwright/test';
import {
  cellAt,
  gotoGame,
  readDisplayNumber,
  selectBeginnerPreset,
  startGameAt,
  trackPageErrors,
} from './helpers';

test.describe('Core gameplay & keyboard navigation', () => {
  test('loads Expert default board cleanly with no console errors', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await expect(page.locator('#minefield .cell')).toHaveCount(30 * 16);
    expect(await readDisplayNumber(page, '#mines_remaining')).toBe('099');
    expect(await readDisplayNumber(page, '#timer')).toBe('000');
    await expect(page.locator('body')).not.toHaveClass(/\bin_progress\b/);
    expect(errors).toEqual([]);
  });

  test('switches presets and custom dimensions', async ({page}) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await page.locator('#board_menu_pulldown').click();
    await page.locator('#beginner_preset').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(81);
    expect(await readDisplayNumber(page, '#mines_remaining')).toBe('010');

    await page.locator('#intermediate_preset').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(16 * 16);
    expect(await readDisplayNumber(page, '#mines_remaining')).toBe('040');

    await page.locator('#width').fill('8');
    await page.locator('#height').fill('7');
    await page.locator('#mines').fill('6');
    await page.locator('#mines').dispatchEvent('change');
    await expect(page.locator('#minefield .cell')).toHaveCount(56);
    expect(await readDisplayNumber(page, '#mines_remaining')).toBe('006');

    expect(errors).toEqual([]);
  });

  test('starts a game, shows stats, flags cells, pauses, and resets', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);

    await startGameAt(page, 4, 4);
    await expect(page.locator('#minefield .cell.open').first()).toBeVisible();
    await expect(page.locator('#board_stats')).toContainText(/3BV/i);
    const url = new URL(page.url());
    expect(url.searchParams.get('board_id')).toBeTruthy();

    // Flag and unflag a closed cell.
    const closed = page.locator('#minefield .cell.closed').first();
    await closed.click({button: 'right'});
    await expect(closed).toHaveClass(/\bflagged\b/);
    expect(await readDisplayNumber(page, '#mines_remaining')).toBe('009');
    await closed.click({button: 'right'});
    await expect(closed).not.toHaveClass(/\bflagged\b/);
    expect(await readDisplayNumber(page, '#mines_remaining')).toBe('010');

    // Pause with P, resume with Escape.
    await page.keyboard.press('p');
    await expect(page.locator('body')).toHaveClass(/\bpaused\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);

    // Reset returns to fresh unstarted board.
    await page.locator('#reset').click();
    await expect(page.locator('body')).not.toHaveClass(/\bin_progress\b/);
    await expect(page.locator('#minefield .cell.open')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('board_id')).toBeNull();

    expect(errors).toEqual([]);
  });

  test('supports roving tabindex keyboard play on the minefield', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);

    await page.locator('#reset').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      'builder_toggle_btn',
    );
    await page.keyboard.press('Tab');
    // Focus should land directly on a cell button, never #minefield itself.
    const focused1 = await page.evaluate(() => ({
      id: document.activeElement?.id,
      x: document.activeElement?.getAttribute('x'),
      y: document.activeElement?.getAttribute('y'),
      isCell: document.activeElement?.classList.contains('cell') ?? false,
    }));
    expect(focused1.isCell).toBe(true);
    expect(focused1.id).not.toBe('minefield');
    expect(focused1.x).toBe('0');
    expect(focused1.y).toBe('0');

    // Shift+Tab returns to #builder_toggle_btn, then #reset.
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      'builder_toggle_btn',
    );
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('reset');

    // Arrow navigation moves active cell, Enter opens it.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    const focused2 = await page.evaluate(() => ({
      x: document.activeElement?.getAttribute('x'),
      y: document.activeElement?.getAttribute('y'),
    }));
    expect(focused2).toEqual({x: '1', y: '1'});
    await page.keyboard.press('Enter');
    await expect(page.locator('body')).toHaveClass(/\bin_progress\b/);
    await expect(cellAt(page, 1, 1)).toHaveClass(/\bopen\b/);

    expect(errors).toEqual([]);
  });

  test('restores URL state on browser Back/Forward undo', async ({page}) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);

    await startGameAt(page, 4, 4);
    const activeUrl = page.url();
    expect(new URL(activeUrl).searchParams.get('board_id')).toBeTruthy();

    await page.goBack();
    await expect(page.locator('body')).not.toHaveClass(/\bin_progress\b/);
    expect(new URL(page.url()).searchParams.get('board_id')).toBeNull();

    // Playing again after backing out to empty URL starts a fresh board cleanly.
    await startGameAt(page, 2, 2);
    await expect(page.locator('body')).toHaveClass(/\bin_progress\b/);
    expect(new URL(page.url()).searchParams.get('board_id')).toBeTruthy();

    expect(errors).toEqual([]);
  });
});
