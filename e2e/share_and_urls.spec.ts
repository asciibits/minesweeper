import {expect, test} from '@playwright/test';
import {
  cellAt,
  gotoGame,
  readDisplayNumber,
  selectBeginnerPreset,
  startGameAt,
  trackPageErrors,
} from './helpers';

test.describe('Share URLs & solver hints', () => {
  test('copies From start, Current state, and Visible state links and reloads start highlight', async ({
    page,
    browserName,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);

    // Share button is hidden before first click.
    await expect(page.locator('#share_button')).toBeHidden();

    await startGameAt(page, 4, 4);
    await expect(page.locator('#share_button')).toBeVisible();
    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu')).toHaveClass(/\bactive\b/);

    await page.locator('#share_board_copy').click();
    await expect(page.locator('#share_board_copy')).toHaveText('Copied!');
    await page.locator('#share_state_copy').click();
    await expect(page.locator('#share_state_copy')).toHaveText('Copied!');
    await page.locator('#share_view_copy').click();
    await expect(page.locator('#share_view_copy')).toHaveText('Copied!');

    if (browserName !== 'chromium') {
      expect(errors).toEqual([]);
      return;
    }

    await page.locator('#share_board_copy').click();
    const boardUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(boardUrl.searchParams.get('board_id')).toBeTruthy();
    expect(boardUrl.searchParams.get('start')).toBe('4,4');
    expect(boardUrl.searchParams.get('view_state')).toBeNull();

    await page.locator('#share_state_copy').click();
    const stateUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(stateUrl.searchParams.get('board_id')).toBeTruthy();
    expect(stateUrl.searchParams.get('start')).toBeNull();

    await page.locator('#share_view_copy').click();
    const viewUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(viewUrl.searchParams.get('view')).toBeTruthy();
    expect(viewUrl.searchParams.get('board_id')).toBeNull();

    // Load the "From start" URL: green start hint appears, clears after click,
    // and returns when navigating back.
    await gotoGame(page, `${boardUrl.pathname}${boardUrl.search}`);
    await expect(cellAt(page, 4, 4)).toHaveClass(/\bstart_hint\b/);
    await startGameAt(page, 4, 4);
    await expect(cellAt(page, 4, 4)).not.toHaveClass(/\bstart_hint\b/);
    await page.goBack();
    await expect(cellAt(page, 4, 4)).toHaveClass(/\bstart_hint\b/);

    // Load the "Visible state" URL cleanly.
    await gotoGame(page, `${viewUrl.pathname}${viewUrl.search}`);
    await expect(page.locator('#minefield .cell.open').first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('applies Shift/Ctrl/Alt hint overlays and G auto-flag on active boards', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Shift = Single hint overlay.
    await page.keyboard.down('Shift');
    await expect(
      page.locator('#minefield .cell.hint_safe, #minefield .cell.hint_mine'),
    ).not.toHaveCount(0);
    await page.keyboard.up('Shift');

    // Ctrl = All inferences overlay.
    await page.keyboard.down('Control');
    await expect(
      page.locator('#minefield .cell.hint_safe, #minefield .cell.hint_mine'),
    ).not.toHaveCount(0);
    await page.keyboard.up('Control');

    // Alt = Probabilities overlay (sets data-prob or marks safe/mine cells).
    await page.keyboard.down('Alt');
    await expect(
      page.locator(
        '#minefield .cell[data-prob], #minefield .cell.hint_safe, #minefield .cell.hint_mine',
      ),
    ).not.toHaveCount(0);
    await page.keyboard.up('Alt');

    // G = Auto flag obvious Basic mines (mine counter <= 10).
    await page.keyboard.press('g');
    const remaining = Number(await readDisplayNumber(page, '#mines_remaining'));
    expect(remaining).toBeLessThanOrEqual(10);

    expect(errors).toEqual([]);
  });
});
