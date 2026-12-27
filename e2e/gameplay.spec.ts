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
    // Return focus to body to match initial page load state.
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );

    await startGameAt(page, 4, 4);
    await expect(page.locator('#minefield .cell.open').first()).toBeVisible();
    await expect(page.locator('#board_stats')).toContainText(/3BV/i);
    // Worker updates status line with `Difficulty: remaining / starting` (or starting only on instant win).
    await expect(page.locator('#board_stats')).toContainText(
      /Difficulty:\s*\d+\.\d{2}(?:\s*\/\s*\d+\.\d{2})?/,
    );
    const url = new URL(page.url());
    expect(url.searchParams.get('b')).toBeTruthy();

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
    expect(new URL(page.url()).searchParams.get('b')).toBeNull();

    expect(errors).toEqual([]);
  });

  test('supports roving tabindex keyboard play on the minefield', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    // Return focus to body to match initial page load state.
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );

    await page.locator('#reset').focus();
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

    // Shift+Tab returns to #reset (Builder toggle is hidden by default).
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('reset');

    // Arrow navigation moves active cell, Enter opens it.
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
    // Return focus to body to match initial page load state.
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );

    await startGameAt(page, 4, 4);
    const activeUrl = page.url();
    expect(new URL(activeUrl).searchParams.get('b')).toBeTruthy();

    await page.goBack();
    await expect(page.locator('body')).not.toHaveClass(/\bin_progress\b/);
    expect(new URL(page.url()).searchParams.get('b')).toBeNull();

    // Playing again after backing out to empty URL starts a fresh board cleanly.
    await startGameAt(page, 2, 2);
    await expect(page.locator('body')).toHaveClass(/\bin_progress\b/);
    expect(new URL(page.url()).searchParams.get('b')).toBeTruthy();

    expect(errors).toEqual([]);
  });

  test('supports initial arrow focus, wrap, Ctrl+Arrow run-skip, Home/End, and PageUp/PageDown', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    // Return focus to body to match initial page load state.
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );

    // Pressing ArrowRight from initial body focus jumps straight onto the board.
    const focused = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el?.classList.contains('cell')
          ? {x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y'))}
          : null;
      });
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toEqual({x: 1, y: 0});

    // Unadorned ArrowLeft wraps from (0,0) to (8,0).
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await focused()).toEqual({x: 8, y: 0});

    // Ctrl+ArrowLeft on an all-unopened row clamps at x=0 (does not wrap).
    await page.keyboard.press('Control+ArrowLeft');
    expect(await focused()).toEqual({x: 0, y: 0});

    // End / Ctrl+End / Home / Ctrl+Home.
    await page.keyboard.press('End');
    expect(await focused()).toEqual({x: 8, y: 0});
    await page.keyboard.press('Control+End');
    expect(await focused()).toEqual({x: 8, y: 8});
    await page.keyboard.press('Home');
    expect(await focused()).toEqual({x: 0, y: 8});
    await page.keyboard.press('Control+Home');
    expect(await focused()).toEqual({x: 0, y: 0});

    // PageDown / PageUp jump vertically and clamp at board edges.
    await page.keyboard.press('PageDown');
    expect(await focused()).toEqual({x: 0, y: 8});
    await page.keyboard.press('PageUp');
    expect(await focused()).toEqual({x: 0, y: 0});

    // Start game at center so Ctrl+Arrow skips a run of opened/unopened cells.
    await startGameAt(page, 4, 4);
    await cellAt(page, 0, 0).focus();
    await page.keyboard.press('Control+ArrowRight');
    const afterSkip = await focused();
    expect(afterSkip?.y).toBe(0);
    expect(afterSkip?.x ?? 0).toBeGreaterThan(0);

    expect(errors).toEqual([]);
  });
});
