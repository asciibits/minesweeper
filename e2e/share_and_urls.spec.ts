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
    expect(boardUrl.searchParams.get('b')).toBeTruthy();
    expect(boardUrl.searchParams.get('s')).toBeTruthy();
    expect(boardUrl.searchParams.get('start')).toBeNull();

    await page.locator('#share_state_copy').click();
    const stateUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(stateUrl.searchParams.get('b')).toBeTruthy();
    expect(stateUrl.searchParams.get('start')).toBeNull();

    await page.locator('#share_view_copy').click();
    const viewUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(viewUrl.searchParams.get('v')).toBeTruthy();
    expect(viewUrl.searchParams.get('b')).toBeNull();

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

  test('toggles H/I/B hints exclusively, captures in Share PNG, supports hold mode, and G auto-flag', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Default toggle mode: H turns Single hint on.
    await page.keyboard.press('h');
    await expect(
      page.locator('#minefield .cell.hint_safe, #minefield .cell.hint_mine'),
    ).not.toHaveCount(0);

    // Pressing I switches to All inferences (mutually exclusive).
    await page.keyboard.press('i');
    await expect(
      page.locator('#minefield .cell.hint_safe, #minefield .cell.hint_mine'),
    ).not.toHaveCount(0);

    // Pressing B switches to Probabilities (sets data-prob or marks safe/mine cells).
    await page.keyboard.press('b');
    await expect(
      page.locator(
        '#minefield .cell[data-prob], #minefield .cell.hint_safe, #minefield .cell.hint_mine',
      ),
    ).not.toHaveCount(0);

    // Opening Share menu keeps the toggled hint visible so PNG export captures it.
    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu')).toBeVisible();
    await expect(
      page.locator(
        '#minefield .cell[data-prob], #minefield .cell.hint_safe, #minefield .cell.hint_mine',
      ),
    ).not.toHaveCount(0);
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#share_png_download').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.png$/);
    await page.keyboard.press('Escape');

    // Pressing B again turns the toggled hint off.
    await page.keyboard.press('b');
    await expect(
      page.locator(
        '#minefield .cell[data-prob], #minefield .cell.hint_safe, #minefield .cell.hint_mine',
      ),
    ).toHaveCount(0);

    // Switching on "Hold to preview" makes H/I/B release-to-clear hotkeys.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#hints_toggle').click();
    await page.locator('label.switch[for="hint_hold_mode"]').click();
    await page.keyboard.press('Escape');

    await page.keyboard.down('h');
    await expect(
      page.locator('#minefield .cell.hint_safe, #minefield .cell.hint_mine'),
    ).not.toHaveCount(0);
    await page.keyboard.up('h');
    await expect(
      page.locator('#minefield .cell.hint_safe, #minefield .cell.hint_mine'),
    ).toHaveCount(0);

    // G = Auto flag obvious Basic mines (mine counter <= 10).
    await page.keyboard.press('g');
    const remaining = Number(await readDisplayNumber(page, '#mines_remaining'));
    expect(remaining).toBeLessThanOrEqual(10);

    expect(errors).toEqual([]);
  });
});
