import {expect, Locator, Page} from '@playwright/test';

/** Tracks uncaught console errors and page errors for a test page. */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

/**
 * Loads the app and waits until WASM/resources finish preloading and the board
 * is visible.
 */
export async function gotoGame(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.locator('#minefield_board')).not.toHaveClass(/\bblank\b/);
  await expect(page.locator('#minefield .cell').first()).toBeVisible();
}

/** Returns the cell button locator at `(x, y)`. */
export function cellAt(page: Page, x: number, y: number): Locator {
  return page.locator(`#minefield .cell[x="${x}"][y="${y}"]`);
}

/** Switches to the Beginner (9x9, 10 mines) preset via the Board menu. */
export async function selectBeginnerPreset(page: Page): Promise<void> {
  await page.locator('#board_menu_pulldown').click();
  await expect(page.locator('#board_menu')).toHaveClass(/\bactive\b/);
  await page.locator('#beginner_preset').click();
  // Close the menu so clicks/keys interact directly with the board.
  await page.keyboard.press('Escape');
  await expect(page.locator('#board_menu')).not.toHaveClass(/\bactive\b/);
  await expect(page.locator('#minefield .cell')).toHaveCount(81);
}

/**
 * Opens the center cell of a Beginner board (or given coords) and waits for
 * `in_progress`.
 */
export async function startGameAt(page: Page, x = 4, y = 4): Promise<void> {
  await cellAt(page, x, y).click();
  await expect(page.locator('body')).toHaveClass(/\bin_progress\b/);
  await expect(page.locator('body')).not.toHaveClass(/\bhunting\b/);
}

/** Reads the 3-digit counter value displayed by a digital display container. */
export async function readDisplayNumber(
  page: Page,
  selector: string,
): Promise<string> {
  const digits = await page.locator(`${selector} > div`).allTextContents();
  return digits.join('').trim();
}

/** Presses Tab repeatedly from the current focus, returning visited element IDs. */
export async function tabCollectIds(
  page: Page,
  count: number,
  shift = false,
): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
    const id = await page.evaluate(() => document.activeElement?.id ?? '');
    ids.push(id);
  }
  return ids;
}
