import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, join, resolve} from 'node:path';
import {expect, Page, test} from '@playwright/test';
import {gotoGame, startGameAt, trackPageErrors} from './helpers';

async function gotoBuilder(page: Page, path = '/board_builder.html') {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('Board Builder');
  await expect(page.locator('#builder_grid .cell').first()).toBeVisible();
}

function mineCountLocator(page: Page) {
  return page.locator('#mines_remaining');
}

async function expectMineCount(page: Page, count: number) {
  const expected = String(count).padStart(3, '0');
  await expect(mineCountLocator(page)).toHaveText(
    new RegExp(expected.split('').join('\\s*')),
  );
}

function builderCell(page: Page, index: number) {
  return page.locator(`#builder_grid .cell[data-index="${index}"]`);
}

function boxesOverlap(
  a: {x: number; y: number; width: number; height: number},
  b: {x: number; y: number; width: number; height: number},
): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

test.describe('Board Builder UI', () => {
  test('desktop layout, panel collapse/expand, and Settings menu theme persistence', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // No horizontal overflow and Settings gear does not overlap side panel.
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);

    const panelBox = (await page.locator('#builder_panel').boundingBox())!;
    const gearBox = (await page
      .locator('#settings_menu_pulldown')
      .boundingBox())!;
    expect(boxesOverlap(panelBox, gearBox)).toBe(false);

    // Collapse & expand side panel.
    await page.locator('#builder_panel_collapse_btn').click();
    await expect(page.locator('body')).toHaveClass(/\bpanel_collapsed\b/);
    await expect(page.locator('#builder_panel_expand_btn')).toBeVisible();
    await page.locator('#builder_panel_expand_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpanel_collapsed\b/);

    // Settings menu: open, switch theme, close via Escape, X, and outside click.
    const pulldown = page.locator('#settings_menu_pulldown');
    await pulldown.click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);
    await page.locator('label[for="dark_color"]').click();
    await expect(page.locator('body')).toHaveClass(/\bdark\b/);

    await page.locator('#settings_menu_close').click();
    await expect(page.locator('#settings_menu')).not.toHaveClass(/\bactive\b/);
    await expect(pulldown).toBeFocused();

    // Theme persists across reload.
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/\bdark\b/);

    // Switch to Light and dismiss with Escape.
    await pulldown.click();
    await page.locator('label[for="light_color"]').click();
    await expect(page.locator('body')).toHaveClass(/\blight\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings_menu')).not.toHaveClass(/\bactive\b/);
    await expect(pulldown).toBeFocused();

    // Verify header matches playable board: timer shows "---", mine counter shows 000,
    // and toggling Animate loads hammer_and_wrench Lottie canvas on #reset.
    const timerText = await page.locator('#timer > div').allTextContents();
    expect(timerText.join('')).toBe('---');
    const initMines = await page
      .locator('#mines_remaining > div')
      .allTextContents();
    expect(initMines.join('')).toBe('000');

    await pulldown.click();
    await page.locator('label[for="enable_emoji_animations"].switch').click();
    await expect(page.locator('#reset')).toHaveClass(/\blottie-active\b/);
    await expect(page.locator('#reset .lottie-emoji canvas')).toBeVisible();
    await page.locator('label[for="enable_emoji_animations"].switch').click();
    await expect(page.locator('#reset')).not.toHaveClass(/\blottie-active\b/);
    await page.keyboard.press('Escape');

    // Outside click closes Settings menu.
    await pulldown.click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);
    await builderCell(page, 40).click({position: {x: 5, y: 5}});
    await expect(page.locator('#settings_menu')).not.toHaveClass(/\bactive\b/);

    // Help & Play Board links at bottom of Settings menu match index.html layout.
    await builderCell(page, 0).click();
    await pulldown.click();
    const helpLink = page.locator('#builder_help_link');
    const gameLink = page.locator('#builder_game_link');
    await expect(helpLink).toBeVisible();
    await expect(helpLink).toHaveText('Help');
    await expect(helpLink).toHaveAttribute('href', './help.html');
    await expect(gameLink).toBeVisible();
    await expect(gameLink).toHaveText('Play Board');
    const helpBox = (await helpLink.boundingBox())!;
    const gameBox = (await gameLink.boundingBox())!;
    expect(gameBox.x).toBeGreaterThan(helpBox.x + helpBox.width);
    const gameHref = await gameLink.getAttribute('href');
    expect(gameHref).toContain('index.html');
    expect(gameHref).toContain('board_id=');
    await gameLink.click();
    await expect(page).toHaveURL(/index\.html\?.*board_id=/);

    expect(errors).toEqual([]);
  });

  test('presets, custom resizing, grow/shrink preservation, and undo', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    await expect(page.locator('#builder_grid .cell')).toHaveCount(81);

    // Place a mine at (0,0) and (8,8) before resizing.
    await builderCell(page, 0).click();
    await builderCell(page, 80).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 80)).toHaveClass(/\bmine\b/);

    // Expert preset -> 30x16 = 480 cells, top-left preserved.
    await page.locator('#builder_preset_expert').click();
    await expect(page.locator('#builder_grid .cell')).toHaveCount(480);
    await expect(page.locator('#builder_width')).toHaveValue('30');
    await expect(page.locator('#builder_height')).toHaveValue('16');
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);

    // Intermediate preset -> 16x16 = 256 cells.
    await page.locator('#builder_preset_intermediate').click();
    await expect(page.locator('#builder_grid .cell')).toHaveCount(256);

    // Shrink custom size to 5x5 -> trims (8,8), keeps (0,0).
    await page.locator('#builder_width').fill('5');
    await page.locator('#builder_width').dispatchEvent('change');
    await page.locator('#builder_height').fill('5');
    await page.locator('#builder_height').dispatchEvent('change');
    await expect(page.locator('#builder_grid .cell')).toHaveCount(25);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expectMineCount(page, 1);

    // Undo restores height=16, then width=30.
    await page.keyboard.press('Control+z');
    await expect(page.locator('#builder_height')).toHaveValue('16');
    await page.keyboard.press('Control+z');
    await expect(page.locator('#builder_width')).toHaveValue('16');

    // Beginner preset -> 9x9 = 81 cells.
    await page.locator('#builder_preset_beginner').click();
    await expect(page.locator('#builder_grid .cell')).toHaveCount(81);

    expect(errors).toEqual([]);
  });

  test('brush bindings (L/R/M), palette wheel cycle, drag-paint undo, and start clearing', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Assign WALL to right button and START to middle button.
    const wallSwatch = page.locator(
      '#builder_palette .builder_brush[data-brush="WALL"]',
    );
    const startSwatch = page.locator(
      '#builder_palette .builder_brush[data-brush="START"]',
    );
    await wallSwatch.click({button: 'right'});
    await expect(wallSwatch.locator('.builder_badge.right')).toHaveText('R');
    await startSwatch.click({button: 'middle'});
    await expect(startSwatch.locator('.builder_badge.middle')).toHaveText('M');

    // Wheel over palette cycles left brush from MINE -> EMPTY.
    const palette = page.locator('#builder_palette');
    const paletteBox = (await palette.boundingBox())!;
    await page.mouse.move(
      paletteBox.x + paletteBox.width / 2,
      paletteBox.y + paletteBox.height / 2,
    );
    await page.mouse.wheel(0, 100);
    await expect(
      page.locator(
        '#builder_palette .builder_brush[data-brush="EMPTY"] .builder_badge.left',
      ),
    ).toHaveText('L');
    // Cycle back to MINE.
    await page.mouse.wheel(0, -100);
    await expect(
      page.locator(
        '#builder_palette .builder_brush[data-brush="MINE"] .builder_badge.left',
      ),
    ).toHaveText('L');

    // Drag-paint 3 mines across row 0 -> single undo removes all 3.
    const b0 = (await builderCell(page, 0).boundingBox())!;
    const b2 = (await builderCell(page, 2).boundingBox())!;
    await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
    await page.mouse.down();
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, {
      steps: 6,
    });
    await page.mouse.up();
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 1)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 2)).toHaveClass(/\bmine\b/);
    await expectMineCount(page, 3);

    await page.keyboard.press('Control+z');
    await expectMineCount(page, 0);
    await page.keyboard.press('Control+y');
    await expectMineCount(page, 3);

    // Single-click on existing mine toggles it off.
    await builderCell(page, 1).click();
    await expect(builderCell(page, 1)).not.toHaveClass(/\bmine\b/);

    // Right-click places a wall, middle-click places start.
    await builderCell(page, 10).click({button: 'right'});
    await expect(builderCell(page, 10)).toHaveClass(/\bwall\b/);
    await builderCell(page, 40).click({button: 'middle'});
    await expect(builderCell(page, 40)).toHaveClass(/\bstart_hint\b/);
    await expect(page).toHaveURL(/start=4%2C4|start=4,4/);

    // Placing a mine on the start cell clears startPos.
    await builderCell(page, 40).click();
    await expect(builderCell(page, 40)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 40)).not.toHaveClass(/\bstart_hint\b/);
    await expect(page).not.toHaveURL(/start=/);

    // Peek counts in Openings mode (Mines mode always shows open counts on safe cells).
    await page.locator('label[for="builder_submode_openings"]').click();
    await expect(builderCell(page, 9)).toHaveClass(/\btranslucent_count\b/);
    await page.locator('label[for="builder_submode_mines"]').click();
    await expect(builderCell(page, 9)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 9)).toHaveText('1');

    // Keyboard navigation + Space paints a mine.
    await builderCell(page, 8).focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Space');
    await expect(builderCell(page, 7)).toHaveClass(/\bmine\b/);

    expect(errors).toEqual([]);
  });

  test('Openings sub-mode auto-flood, flags are NOT mines, Share & Play round-trip', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Place a mine at (0,0) and a wall at (1,0), start at (8,8).
    await builderCell(page, 0).click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click();
    await builderCell(page, 1).click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="START"]')
      .click();
    await builderCell(page, 80).click();
    await expectMineCount(page, 1);
    const stats = page.locator('#board_stats');
    await expect(stats).toContainText(/Difficulty:\s*0\.00/);
    await expect(stats).toContainText(/3BV:\s*1/);
    await expect(stats).toContainText(/Peak:\s*Trivial/);
    await expect(stats).toContainText(/No-Guess/i);
    await expect(stats).not.toContainText(/Mines/i);
    await expect(stats).not.toContainText(/Walls/i);

    // Switch to Openings sub-mode.
    await page.locator('label[for="builder_submode_openings"]').click();
    await expect(builderCell(page, 1)).toHaveClass(/\bwall\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bclosed\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 9)).toHaveClass(/\btranslucent_count\b/);
    const mineBgImage = await builderCell(page, 0).evaluate(
      el => getComputedStyle(el).backgroundImage,
    );
    expect(mineBgImage).toBe('none');
    const mineStyles = await builderCell(page, 0).evaluate(el => {
      const style = getComputedStyle(el, '::before');
      return {opacity: style.opacity, filter: style.filter};
    });
    const countOpacity = await builderCell(page, 9).evaluate(
      el => getComputedStyle(el, '::before').opacity,
    );
    expect(mineStyles.opacity).toBe(countOpacity);
    expect(mineStyles.filter).toContain('grayscale(1)');

    // Place a flag on a SAFE cell (8,0 -> index 8): mines count MUST stay 1.
    await page
      .locator('#builder_palette .builder_brush[data-brush="FLAG"]')
      .click();
    await builderCell(page, 8).click();
    await expect(builderCell(page, 8)).toHaveClass(/\bflagged\b/);
    await expectMineCount(page, 1);

    // Disable auto-flood zeros: opening (8,8) opens only that cell.
    await page.locator('label[for="builder_auto_flood"].switch').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN"]')
      .click();
    await builderCell(page, 80).click();
    await expect(builderCell(page, 80)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 79)).not.toHaveClass(/\bopen\b/);

    // Un-open and re-enable auto-flood zeros: opening (8,8) floods most of the board.
    await builderCell(page, 80).click();
    await expect(builderCell(page, 80)).not.toHaveClass(/\bopen\b/);
    await page.locator('label[for="builder_auto_flood"].switch').click();
    await builderCell(page, 80).click();
    await expect(builderCell(page, 80)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 79)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 9)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 9)).toHaveText('1');

    // Share menu in top right copies a valid playable URL pointing to index.html.
    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu')).toHaveClass(/\bactive\b/);
    await page.locator('#builder_share_btn').click();
    await expect(page.locator('#builder_toast')).toBeVisible();
    const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(sharedUrl).toContain('index.html');
    expect(sharedUrl).toContain('board_id=');
    expect(sharedUrl).toContain('view_state=');
    expect(sharedUrl).toContain('start=');
    await page.keyboard.press('Escape');
    await expect(page.locator('#share_menu')).not.toHaveClass(/\bactive\b/);

    // Reset (hammer & wrench) clears counts & start cell.
    await page.locator('#reset').click();
    await expectMineCount(page, 0);
    await expect(page.locator('#board_stats')).toContainText(
      /Set a start cell/i,
    );

    // Rebuild a tiny board and click Play Board -> navigates cleanly to index.html.
    await page.locator('label[for="builder_submode_mines"]').click();
    await builderCell(page, 0).click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="START"]')
      .click();
    await builderCell(page, 40).click();
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#builder_game_link').click();
    await expect(page).toHaveURL(/index\.html\?.*board_id=/);
    await expect(page.locator('#minefield .cell')).toHaveCount(81);

    expect(errors).toEqual([]);
  });

  test('Open in Board Builder link from Playable game Share menu loads active board', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#beginner_preset').click();
    await page.keyboard.press('Escape');
    await startGameAt(page, 4, 4);

    // Settings menu also exposes Open in Board Builder with the active board params.
    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);
    const settingsBuilderLink = page.locator('#settings_open_in_builder_link');
    await expect(settingsBuilderLink).toBeVisible();
    await expect(settingsBuilderLink).toHaveText('Open in Board Builder');
    const settingsHref = await settingsBuilderLink.getAttribute('href');
    expect(settingsHref).toContain('board_builder.html');
    expect(settingsHref).toContain('board_id=');
    await page.keyboard.press('Escape');

    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu')).toBeVisible();
    const href = await page
      .locator('#open_in_builder_link')
      .getAttribute('href');
    expect(href).toContain('board_builder.html');
    expect(href).toContain('board_id=');

    await page.locator('#open_in_builder_link').click();
    await expect(page).toHaveTitle('Board Builder');
    await expect(page.locator('#builder_grid .cell')).toHaveCount(81);
    await expectMineCount(page, 10);

    expect(errors).toEqual([]);
  });

  test('mobile drawer, non-overlapping topbar controls, and Paint/Pan toggle', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: {width: 390, height: 844},
      hasTouch: true,
      isMobile: true,
      baseURL,
    });
    const page = await context.newPage();
    const errors = trackPageErrors(page);
    await gotoBuilder(page);

    // Drawer starts collapsed on mobile; topbar is visible with no overflow.
    await expect(page.locator('body')).toHaveClass(/\bpanel_collapsed\b/);
    await expect(page.locator('.builder_topbar')).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);

    // Settings gear must not overlap the mobile Play button.
    const playBox = (await page
      .locator('#builder_mobile_play_btn')
      .boundingBox())!;
    const gearBox = (await page
      .locator('#settings_menu_pulldown')
      .boundingBox())!;
    expect(boxesOverlap(playBox, gearBox)).toBe(false);

    // Open drawer, switch Touch: Pan / Paint, then dismiss via backdrop.
    await page.locator('#builder_mobile_panel_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpanel_collapsed\b/);
    await expect(page.locator('#builder_scroller')).toHaveClass(
      /\bpaint_touch\b/,
    );
    await page.locator('label[for="builder_touch_pan"]').click();
    await expect(page.locator('#builder_scroller')).not.toHaveClass(
      /\bpaint_touch\b/,
    );
    await page.locator('label[for="builder_touch_paint"]').click();
    await expect(page.locator('#builder_scroller')).toHaveClass(
      /\bpaint_touch\b/,
    );

    await page.locator('#builder_backdrop').click({position: {x: 350, y: 400}});
    await expect(page.locator('body')).toHaveClass(/\bpanel_collapsed\b/);

    expect(errors).toEqual([]);
    await context.close();
  });

  test('unbundled dev mode (ui/) loads index.html and board_builder.html with zero errors', async ({
    page,
  }) => {
    const rootDir = resolve('.');
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.wasm': 'application/wasm',
    };
    const server = createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
      const filePath = resolve(join(rootDir, urlPath));
      if (
        !filePath.startsWith(rootDir) ||
        !existsSync(filePath) ||
        statSync(filePath).isDirectory()
      ) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type':
          mimeTypes[extname(filePath)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      createReadStream(filePath).pipe(res);
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const errors = trackPageErrors(page);
      await page.goto(`http://127.0.0.1:${port}/ui/board_builder.html`);
      await expect(page.locator('#builder_grid .cell')).toHaveCount(81);
      await page.locator('#builder_panel_collapse_btn').click();
      await expect(page.locator('body')).toHaveClass(/\bpanel_collapsed\b/);
      await page.locator('#settings_menu_pulldown').click();
      await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);

      await page.goto(`http://127.0.0.1:${port}/ui/index.html`);
      await expect(page.locator('#minefield .cell').first()).toBeVisible();

      expect(errors).toEqual([]);
    } finally {
      server.close();
    }
  });

  test('starts all closed, uses hammer_and_wrench only, aligns presets side-by-side, and supports bulk selection', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // New board starts all closed in Openings mode (Mines mode shows open safe cells with counts).
    await expect(page.locator('#builder_grid .cell.open')).toHaveCount(81);
    await page.locator('label[for="builder_submode_openings"]').click();
    await expect(page.locator('#builder_grid .cell.closed')).toHaveCount(81);
    await expect(page.locator('#builder_grid .cell.open')).toHaveCount(0);
    await page.locator('label[for="builder_submode_mines"]').click();

    // #reset uses hammer_and_wrench.svg directly (never smile.svg).
    const resetBg = await page
      .locator('#reset')
      .evaluate(el => getComputedStyle(el).backgroundImage);
    expect(resetBg).toContain('hammer_and_wrench.svg');
    expect(resetBg).not.toContain('smile.svg');

    // Expert / Intermediate / Beginner sit side-by-side on the same row.
    const expBox = (await page
      .locator('#builder_preset_expert')
      .boundingBox())!;
    const intBox = (await page
      .locator('#builder_preset_intermediate')
      .boundingBox())!;
    const begBox = (await page
      .locator('#builder_preset_beginner')
      .boundingBox())!;
    expect(Math.abs(expBox.y - intBox.y)).toBeLessThan(2);
    expect(Math.abs(intBox.y - begBox.y)).toBeLessThan(2);
    expect(expBox.x).toBeLessThan(intBox.x);
    expect(intBox.x).toBeLessThan(begBox.x);

    // Ctrl+A selects all cells.
    await page.keyboard.press('Control+a');
    await expect(page.locator('#builder_selection_bar')).toBeVisible();
    await expect(page.locator('#builder_selection_label')).toHaveText(
      '9\u00d79 (81)',
    );
    await expect(page.locator('#builder_grid .cell.selected')).toHaveCount(81);
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_selection_bar')).toBeHidden();

    // Shift+Drag selects a 2x2 region (0,0)-(1,1) -> indices 0,1,9,10.
    const c0 = (await builderCell(page, 0).boundingBox())!;
    const c10 = (await builderCell(page, 10).boundingBox())!;
    await page.keyboard.down('Shift');
    await page.mouse.move(c0.x + c0.width / 2, c0.y + c0.height / 2);
    await page.mouse.down();
    await page.mouse.move(c10.x + c10.width / 2, c10.y + c10.height / 2, {
      steps: 4,
    });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(page.locator('#builder_selection_label')).toHaveText(
      '2\u00d72 (4)',
    );
    await expect(page.locator('#builder_grid .cell.selected')).toHaveCount(4);

    // Fill with primary brush (MINE) -> 4 mines, rendered on open cells (not raised).
    await page.locator('#builder_sel_fill').click();
    await expectMineCount(page, 4);
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bclosed\b/);

    // Invert Mines -> 0 mines.
    await page.locator('#builder_sel_invert').click();
    await expectMineCount(page, 0);

    // Fill again, then Clear -> 0 mines.
    await page.locator('#builder_sel_fill').click();
    await expectMineCount(page, 4);
    await page.locator('#builder_sel_clear').click();
    await expectMineCount(page, 0);

    // Crop to 2x2 -> 4 cells total, and Undo restores 9x9.
    await page.locator('#builder_sel_crop').click();
    await expect(page.locator('#builder_grid .cell')).toHaveCount(4);
    await page.keyboard.press('Control+z');
    await expect(page.locator('#builder_grid .cell')).toHaveCount(81);

    // Clicking the hammer_and_wrench #reset button clears the board, and Back restores it.
    await builderCell(page, 0).click();
    await expectMineCount(page, 1);
    await page.locator('#reset').click();
    await expectMineCount(page, 0);
    await page.goBack();
    await expectMineCount(page, 1);

    expect(errors).toEqual([]);
  });

  test('matches index.html computed styles for board shell, status line, and links in light & dark themes', async ({
    page,
  }) => {
    const captureStyles = async (theme: 'light_color' | 'dark_color') => {
      await page.locator('#settings_menu_pulldown').click();
      await page.locator(`label[for="${theme}"]`).click();
      await page.keyboard.press('Escape');
      return page.evaluate(() => {
        const effectiveBg = (el: Element | null): string => {
          let cur: Element | null = el;
          while (cur) {
            const bg = getComputedStyle(cur).backgroundColor;
            if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
              return bg;
            }
            cur = cur.parentElement;
          }
          return 'transparent';
        };
        const board = document.querySelector('#minefield_board');
        const headerRow = document.querySelector('.header_row');
        const header = document.querySelector('#header');
        const frame = document.querySelector('.minefield_frame');
        const grid = document.querySelector('.minefield');
        const footer = document.querySelector('.board_footer');
        const stats = document.querySelector('#board_stats');
        const link = document.querySelector('.menu_links_row .menu_help_link');

        const boardStyle = getComputedStyle(board!);
        const headerRowStyle = getComputedStyle(headerRow!);
        const headerStyle = getComputedStyle(header!);
        const frameStyle = getComputedStyle(frame!);
        const gridStyle = getComputedStyle(grid!);
        const footerStyle = getComputedStyle(footer!);
        const statsStyle = getComputedStyle(stats!);
        const linkStyle = getComputedStyle(link!);

        return {
          boardBg: boardStyle.backgroundColor,
          boardBorderTopWidth: boardStyle.borderTopWidth,
          headerRowBg: headerRowStyle.backgroundColor,
          headerRowPaddingTop: headerRowStyle.paddingTop,
          headerRowBorderTopWidth: headerRowStyle.borderTopWidth,
          headerBg: headerStyle.backgroundColor,
          headerBorderTopWidth: headerStyle.borderTopWidth,
          frameBg: frameStyle.backgroundColor,
          framePaddingTop: frameStyle.paddingTop,
          frameBorderTopWidth: frameStyle.borderTopWidth,
          frameMarginTop: frameStyle.marginTop,
          gridBorderTopWidth: gridStyle.borderTopWidth,
          gridBorderTopColor: gridStyle.borderTopColor,
          footerBg: effectiveBg(footer),
          footerPaddingLeft: footerStyle.paddingLeft,
          statsBg: effectiveBg(stats),
          statsColor: statsStyle.color,
          statsFontSize: statsStyle.fontSize,
          statsFontFamily: statsStyle.fontFamily,
          linkColor: linkStyle.color,
          linkFontSize: linkStyle.fontSize,
          linkTextDecoration: linkStyle.textDecorationLine,
        };
      });
    };

    await page.setViewportSize({width: 1280, height: 800});

    await gotoGame(page);
    await startGameAt(page, 4, 4);
    const gameLight = await captureStyles('light_color');
    const gameDark = await captureStyles('dark_color');

    await gotoBuilder(page);
    const builderLight = await captureStyles('light_color');
    const builderDark = await captureStyles('dark_color');

    expect(builderLight).toEqual(gameLight);
    expect(builderDark).toEqual(gameDark);
  });

  test('walls from Board Builder render and behave properly in playable index.html', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Put a wall at (0,0) and (1,0), mine at (2,0), start at (8,8).
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click();
    await builderCell(page, 0).click();
    await builderCell(page, 1).click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="MINE"]')
      .click();
    await builderCell(page, 2).click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="START"]')
      .click();
    await builderCell(page, 80).click();

    await expect(page.locator('#board_stats')).toContainText(/No-Guess/i);
    const builderWallBg = await builderCell(page, 0).evaluate(
      el => getComputedStyle(el).backgroundColor,
    );

    // Open in playable index.html via Settings -> Play Board.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#builder_game_link').click();
    await expect(page).toHaveURL(/index\.html\?.*board_id=/);

    const w00 = page.locator('#minefield .cell[x="0"][y="0"]');
    const w10 = page.locator('#minefield .cell[x="1"][y="0"]');
    const c20 = page.locator('#minefield .cell[x="2"][y="0"]');
    const c88 = page.locator('#minefield .cell[x="8"][y="8"]');

    await expect(w00).toHaveClass(/\bwall\b/);
    await expect(w10).toHaveClass(/\bwall\b/);
    expect(await w00.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(
      builderWallBg,
    );

    // Initial roving tabIndex skips wall cells at (0,0) and (1,0).
    await expect(w00).toHaveAttribute('tabindex', '-1');
    await expect(w10).toHaveAttribute('tabindex', '-1');
    await expect(c20).toHaveAttribute('tabindex', '0');

    // ArrowLeft from (2,0) wraps past walls (1,0) and (0,0) to (8,0).
    await c20.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#minefield .cell[x="8"][y="0"]')).toBeFocused();

    // Clicking or right-clicking a wall does nothing.
    await w00.click({force: true});
    await expect(w00).not.toHaveClass(/\bopen\b/);
    await w00.click({button: 'right', force: true});
    await expect(w00).not.toHaveClass(/\bflagged\b/);

    // Clicking start cell completes cleanly without modifying walls.
    await c88.click();
    await expect(page.locator('body')).toHaveClass(/\bcomplete\b/);
    await expect(w00).toHaveClass(/\bwall\b/);
    await expect(w00).not.toHaveClass(/\bflagged\b/);
    await expect(c20).toHaveClass(/\bflagged\b/);
    await expect(page.locator('#board_stats')).toContainText(/3BV:\s*1/);
    await expect(page.locator('#board_stats')).toContainText(
      /Difficulty:\s*0\.00/,
    );

    // Round-trip back to Board Builder preserves walls.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#settings_open_in_builder_link').click();
    await expect(page).toHaveTitle('Board Builder');
    await expect(builderCell(page, 0)).toHaveClass(/\bwall\b/);
    await expect(builderCell(page, 1)).toHaveClass(/\bwall\b/);

    expect(errors).toEqual([]);
  });
});
