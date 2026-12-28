import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, join, resolve} from 'node:path';
import {expect, Page, test} from '@playwright/test';
import {
  gotoGame,
  selectBeginnerPreset,
  startGameAt,
  trackPageErrors,
} from './helpers';

async function gotoBuilder(page: Page, path = '/?m=b') {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
  await expect(page.locator('#minefield_board')).not.toHaveClass(/\bblank\b/);
  await expect(page.locator('#minefield .cell').first()).toBeVisible();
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
  return page.locator(`#minefield .cell[data-index="${index}"]`);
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

test.describe('Integrated Board Builder (?builder=1)', () => {
  test('desktop pinned #board_menu, header Play/Build toggle, badge, and Settings filtering', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // No horizontal overflow and board menu is auto-pinned on desktop.
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    await expect(page.locator('body')).toHaveClass(/\bbuilder-panel-pinned\b/);
    await expect(page.locator('#board_menu_pin')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#mines')).toBeDisabled();

    // Opening Style & Board Criteria are hidden; Practice & Pause are hidden.
    await expect(page.locator('#board_menu .opening_style')).toBeHidden();
    await expect(page.locator('#board_menu .board_criteria')).toBeHidden();
    await expect(page.locator('#practice_menu')).toBeHidden();
    await expect(page.locator('#pause_button')).toBeHidden();

    // Header toggle sits cleanly between #reset and #timer (no overlap).
    const resetBox = (await page.locator('#reset').boundingBox())!;
    const timerBox = (await page.locator('#timer').boundingBox())!;
    const toggleBox = (await page
      .locator('#builder_toggle_btn')
      .boundingBox())!;
    expect(toggleBox.x).toBeGreaterThanOrEqual(resetBox.x + resetBox.width);
    expect(boxesOverlap(resetBox, toggleBox)).toBe(false);
    expect(boxesOverlap(toggleBox, timerBox)).toBe(false);

    // Timer shows "---" and mine counter shows "000".
    const timerText = await page.locator('#timer > div').allTextContents();
    expect(timerText.join('')).toBe('---');
    await expectMineCount(page, 0);

    // Pinned panel does not overlap the board frame or the top-center Builder badge.
    const panelBox = (await page.locator('#board_menu').boundingBox())!;
    const frameBox = (await page.locator('.minefield_frame').boundingBox())!;
    const badgeBox = (await page.locator('#builder_mode_badge').boundingBox())!;
    expect(boxesOverlap(panelBox, frameBox)).toBe(false);
    expect(boxesOverlap(panelBox, badgeBox)).toBe(false);

    // Unpin and re-pin panel via #board_menu_pin.
    await page.locator('#board_menu_pin').click();
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-panel-pinned\b/,
    );
    await expect(page.locator('#board_menu')).toHaveClass(/\bactive\b/);
    await page.locator('#board_menu_pin').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-panel-pinned\b/);

    // Settings menu hides gameplay-only sections and has only Help in footer (no Play Board/Builder link).
    const pulldown = page.locator('#settings_menu_pulldown');
    await pulldown.click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);
    await expect(page.locator('#settings_menu .fate_mode')).toBeHidden();
    await expect(page.locator('#play_style_section')).toBeHidden();
    await expect(page.locator('#hints_section')).toBeHidden();
    await expect(page.locator('#auto_play_section')).toBeHidden();
    await expect(
      page.locator('#settings_menu .menu_links_row > *'),
    ).toHaveCount(1);
    await expect(page.locator('#menu_help_button')).toBeVisible();

    // #enable_emoji_animations defaults to checked -> hammer_and_wrench Lottie canvas active on #reset.
    await expect(page.locator('#reset')).toHaveClass(/\blottie-active\b/);
    await expect(page.locator('#reset .lottie-emoji canvas')).toBeVisible();
    await page.locator('#emoji_toggle').click();
    await page.locator('label[for="enable_emoji_animations"].switch').click();
    await expect(page.locator('#reset')).not.toHaveClass(/\blottie-active\b/);
    await page.locator('label[for="enable_emoji_animations"].switch').click();
    await expect(page.locator('#reset')).toHaveClass(/\blottie-active\b/);
    await page.keyboard.press('Escape');

    // Builder badge menu offers Exit Builder back to Play mode.
    await page.locator('#builder_mode_badge').click();
    await expect(page.locator('#builder_menu')).toHaveClass(/\bactive\b/);
    await page.locator('#builder_exit_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-panel-pinned\b/,
    );
    await expect(page).not.toHaveURL(/[?&]m=b/);

    expect(errors).toEqual([]);
  });

  test('presets, custom resizing, and URL Back/Forward undo', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    await expect(page.locator('#minefield .cell')).toHaveCount(81);
    await builderCell(page, 0).click();
    await builderCell(page, 80).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 80)).toHaveClass(/\bmine\b/);

    // Expert preset -> 30x16 = 480 cells, top-left preserved.
    await page.locator('#expert_preset').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(480);
    await expect(page.locator('#width')).toHaveValue('30');
    await expect(page.locator('#height')).toHaveValue('16');
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);

    // Intermediate preset -> 16x16 = 256 cells.
    await page.locator('#intermediate_preset').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(256);
    await expect(page.locator('#width')).toHaveValue('16');
    await expect(page.locator('#height')).toHaveValue('16');

    // Custom resize to 5x5 trims (15,15) while keeping (0,0).
    await page.locator('#width').fill('5');
    await page.locator('#width').dispatchEvent('change');
    await page.locator('#height').fill('5');
    await page.locator('#height').dispatchEvent('change');
    await expect(page.locator('#minefield .cell')).toHaveCount(25);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expectMineCount(page, 1);

    // Undo restores height=16, then width=16 via browser history.
    await page.goBack();
    await expect(page.locator('#height')).toHaveValue('16');
    await page.goBack();
    await expect(page.locator('#width')).toHaveValue('16');

    // Beginner preset -> 9x9 = 81 cells.
    await page.locator('#beginner_preset').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(81);

    expect(errors).toEqual([]);
  });

  test('brush bindings (L/R/M), palette wheel cycle, drag-paint, and bulk selection', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Structural brushes (Mine, Wall) are separated from play brushes, and palette shows workflow tooltip.
    await expect(
      page.locator('#builder_palette .builder_palette_divider'),
    ).toHaveCount(1);
    const paletteLayout = await page.evaluate(() => {
      const rect = (sel: string) =>
        document.querySelector(sel)!.getBoundingClientRect();
      const mine = rect('#builder_palette .builder_brush[data-brush="MINE"]');
      const open = rect('#builder_palette .builder_brush[data-brush="OPEN"]');
      const flag = rect('#builder_palette .builder_brush[data-brush="FLAG"]');
      return {
        structuralGap: open.top - mine.bottom,
        playRowGap: flag.top - open.bottom,
      };
    });
    expect(paletteLayout.structuralGap).toBeGreaterThan(
      paletteLayout.playRowGap,
    );

    const expectedTooltip =
      'Place mines and walls, open any starting area, then optionally set a start cell. Scroll over a cell to cycle elements (Shift+scroll when scrollbars appear). Ctrl+Z / Ctrl+Shift+Z to undo/redo.';
    await page.locator('#builder_mode_section > legend').hover();
    await expect(page.locator('.tooltip')).toBeVisible();
    await expect(page.locator('.tooltip')).toHaveText(expectedTooltip);
    await page.locator('#builder_palette').hover();
    await expect(page.locator('.tooltip')).toBeVisible();
    await expect(page.locator('.tooltip')).toHaveText(expectedTooltip);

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

    // Wheel over palette cycles left brush from MINE -> WALL -> MINE.
    const palette = page.locator('#builder_palette');
    const paletteBox = (await palette.boundingBox())!;
    await page.mouse.move(
      paletteBox.x + paletteBox.width / 2,
      paletteBox.y + paletteBox.height / 2,
    );
    await page.mouse.wheel(0, 100);
    await expect(
      page.locator(
        '#builder_palette .builder_brush[data-brush="WALL"] .builder_badge.left',
      ),
    ).toHaveText('L');
    await page.mouse.wheel(0, -100);
    await expect(
      page.locator(
        '#builder_palette .builder_brush[data-brush="MINE"] .builder_badge.left',
      ),
    ).toHaveText('L');

    // Drag-paint 3 mines across row 0 -> single Back removes all 3.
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

    await page.goBack();
    await expectMineCount(page, 0);
    await page.goForward();
    await expectMineCount(page, 3);

    // Standard keyboard undo/redo bindings mirror Back/Forward history.
    await builderCell(page, 0).focus();
    await page.keyboard.press('Control+z');
    await expectMineCount(page, 0);
    await page.keyboard.press('Control+Shift+z');
    await expectMineCount(page, 3);
    await page.keyboard.press('Control+z');
    await expectMineCount(page, 0);
    await page.keyboard.press('Control+y');
    await expectMineCount(page, 3);

    // Clear with #reset, then test Ctrl+A / Shift+Drag / Fill (L & R) / Clear / Crop.
    await page.locator('#reset').click();
    await expectMineCount(page, 0);

    await builderCell(page, 0).focus();
    await page.keyboard.press('Control+a');
    await expect(page.locator('#builder_selection_label')).toHaveText(
      '9\u00d79',
    );
    await expect(page.locator('#builder_selection_label')).toHaveAttribute(
      'data-tooltip',
      '81 cells selected',
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_selection_bar')).toBeHidden();

    const c0 = (await builderCell(page, 0).boundingBox())!;
    const c10 = (await builderCell(page, 10).boundingBox())!;
    await page.keyboard.down('Shift');
    await expect(page.locator('body')).toHaveClass(/\bbuilder-shift-held\b/);
    await expect(builderCell(page, 0)).toHaveCSS('cursor', 'cell');
    await page.mouse.move(c0.x + c0.width / 2, c0.y + c0.height / 2);
    await page.mouse.down();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-selecting\b/);
    await expect(builderCell(page, 0)).toHaveCSS('cursor', 'cell');
    await page.mouse.move(c10.x + c10.width / 2, c10.y + c10.height / 2, {
      steps: 4,
    });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-selecting\b/);
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-shift-held\b/,
    );
    await expect(builderCell(page, 0)).toHaveCSS('cursor', 'grab');
    await expect(page.locator('#builder_selection_label')).toHaveText(
      '2\u00d72',
    );

    // Right-click inside selection opens quick menu without dismissing or painting.
    await builderCell(page, 0).click({button: 'right'});
    await expect(page.locator('#builder_selection_menu')).toBeVisible();
    await expect(page.locator('#builder_selection_bar')).toBeVisible();
    await expect(builderCell(page, 0)).not.toHaveClass(/\bwall\b/);
    // Two-step Escape: first closes menu, keeps selection.
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_selection_menu')).toBeHidden();
    await expect(page.locator('#builder_selection_bar')).toBeVisible();
    // Re-open menu and trigger Fill (R = Wall) from the menu.
    await builderCell(page, 0).click({button: 'right'});
    await expect(page.locator('#builder_selection_menu')).toBeVisible();
    await expect(
      page.locator('#builder_sel_menu_fill_secondary'),
    ).toContainText('Fill with Wall');
    await page.locator('#builder_sel_menu_fill_secondary').click();
    await expect(page.locator('#builder_selection_menu')).toBeHidden();
    await expect(builderCell(page, 0)).toHaveClass(/\bwall\b/);
    await page.locator('#builder_sel_clear').click();
    await expect(builderCell(page, 0)).not.toHaveClass(/\bwall\b/);
    // Clearing a selection that contains Start removes the Start cell marker.
    await page.keyboard.press('Escape');
    await page
      .locator('#builder_palette .builder_brush[data-brush="START"]')
      .click();
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bstart_hint\b/);
    await builderCell(page, 0).click({modifiers: ['Shift']});
    await page.locator('#builder_sel_clear').click();
    await expect(builderCell(page, 0)).not.toHaveClass(/\bstart_hint\b/);
    await page.keyboard.press('Escape');
    await page
      .locator('#builder_palette .builder_brush[data-brush="MINE"]')
      .click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click({button: 'right'});
    await page.keyboard.down('Shift');
    await page.mouse.move(c0.x + c0.width / 2, c0.y + c0.height / 2);
    await page.mouse.down();
    await page.mouse.move(c10.x + c10.width / 2, c10.y + c10.height / 2, {
      steps: 4,
    });
    await page.mouse.up();
    await page.keyboard.up('Shift');

    // Primary Fill (L = Mine) places 4 closed mines; Secondary Fill (R = Wall) replaces them with walls.
    await page.locator('#builder_sel_fill').click();
    await expectMineCount(page, 4);
    await expect(builderCell(page, 0)).toHaveClass(/\bclosed\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await page.locator('#builder_sel_fill_secondary').click();
    await expectMineCount(page, 0);
    await expect(builderCell(page, 0)).toHaveClass(/\bwall\b/);
    await page.locator('#builder_sel_clear').click();
    await expectMineCount(page, 0);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bwall\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bmine\b/);

    await page.locator('#builder_sel_crop').click();
    await expect(page.locator('#minefield .cell')).toHaveCount(4);
    await page.goBack();
    await expect(page.locator('#minefield .cell')).toHaveCount(81);

    expect(errors).toEqual([]);
  });

  test('grab/move undo restores selection position and Ctrl+Z never exits Builder', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#show_builder_mode_row .switch').click();
    await page.keyboard.press('Escape');
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Open in Board Builder from Play mode via Share menu (pushes a Builder history entry).
    await page.locator('#share_button').click();
    await page.locator('#open_in_builder_link').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);

    // Ctrl+Z with no Builder edits must NOT exit back to Play mode.
    await builderCell(page, 0).focus();
    await page.keyboard.press('Control+z');
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);

    // Explicit Back button DOES exit back to Play mode; Forward re-enters Builder.
    await page.goBack();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await page.goForward();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);

    // Reset to a clean board, place a mine at (0,0), select it, drag to (2,1), then undo/redo.
    await page.locator('#reset').click();
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);

    await builderCell(page, 0).click({modifiers: ['Shift']});
    await expect(builderCell(page, 0)).toHaveClass(/\bselected\b/);
    const srcBox = (await builderCell(page, 0).boundingBox())!;
    const dstCell = builderCell(page, 1 * 9 + 2);
    const dstBox = (await dstCell.boundingBox())!;
    await page.mouse.move(
      srcBox.x + srcBox.width / 2,
      srcBox.y + srcBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      dstBox.x + dstBox.width / 2,
      dstBox.y + dstBox.height / 2,
      {steps: 5},
    );
    await page.mouse.up();

    await expect(dstCell).toHaveClass(/\bmine\b/);
    await expect(dstCell).toHaveClass(/\bselected\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bselected\b/);

    // Undo restores both the mine AND the selection box back to (0,0).
    await page.keyboard.press('Control+z');
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bselected\b/);
    await expect(dstCell).not.toHaveClass(/\bmine\b/);
    await expect(dstCell).not.toHaveClass(/\bselected\b/);

    // Redo moves both the mine AND the selection box back to (2,1).
    await page.keyboard.press('Control+Shift+z');
    await expect(dstCell).toHaveClass(/\bmine\b/);
    await expect(dstCell).toHaveClass(/\bselected\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bselected\b/);

    // Multiple extra Ctrl+Z presses stop at Builder entry and stay in Builder mode.
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Control+z');
    }
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);

    expect(errors).toEqual([]);
  });

  test('desktop Edit/Select toggle, panel Paste ghost preview, and Ctrl+V at hovered cell', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Select toggle explains Shift alternative via tooltip and hides Paste until copied.
    const selectBtn = page.locator('#builder_tool_select');
    await expect(selectBtn).toBeVisible();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(selectBtn).toHaveAttribute('title', /Shift/i);
    await expect(page.locator('#builder_panel_paste')).toBeHidden();

    // Place a mine at (0,0), toggle Select on, drag a 2x1 selection with NO Shift key.
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);

    await selectBtn.click();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('body')).toHaveClass(/\bbuilder-select-tool\b/);
    await expect(builderCell(page, 4 * 9 + 4)).toHaveCSS('cursor', 'cell');

    const c0 = (await builderCell(page, 0).boundingBox())!;
    const c1 = (await builderCell(page, 1).boundingBox())!;
    await page.mouse.move(c0.x + c0.width / 2, c0.y + c0.height / 2);
    await page.mouse.down();
    await page.mouse.move(c1.x + c1.width / 2, c1.y + c1.height / 2, {
      steps: 3,
    });
    await page.mouse.up();
    await expect(page.locator('#builder_selection_label')).toHaveText(
      '2\u00d71',
    );

    // Copy reveals the panel Paste button; Escape clears selection and auto-exits Select mode.
    await page.locator('#builder_sel_copy').click();
    await expect(page.locator('#builder_panel_paste')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_selection_bar')).toBeHidden();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-select-tool\b/,
    );

    // Re-entering Select and toggling Highlight clears selection and auto-exits Select mode.
    await selectBtn.click();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#builder_mode_highlight').click();
    await expect(page.locator('#builder_mode_highlight')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Underlying Mine Layout radio remains checked while Highlight layer is active.
    await expect(page.locator('#builder_mode_board')).toBeChecked();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-select-tool\b/,
    );
    await expect(page.locator('#builder_selection_bar')).toBeHidden();
    await page.locator('#builder_mode_highlight').click();
    await expect(page.locator('#builder_mode_highlight')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.locator('#builder_mode_board')).toBeChecked();

    // Re-entering Select and clicking a palette swatch also auto-exits Select mode.
    await selectBtn.click();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'true');
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click();
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-select-tool\b/,
    );

    // Clicking panel Paste with no selection enters ghost preview Paste mode.
    await page.locator('#builder_panel_paste').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-paste-mode\b/);
    const targetCell = builderCell(page, 2 * 9 + 3);
    const tBox = (await targetCell.boundingBox())!;
    await page.mouse.move(tBox.x + tBox.width / 2, tBox.y + tBox.height / 2);
    await expect(page.locator('.builder_paste_ghost')).toBeVisible();

    // Escape cancels Paste mode without changing the target cell.
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-paste-mode\b/,
    );
    await expect(page.locator('.builder_paste_ghost')).toHaveCount(0);
    await expect(targetCell).not.toHaveClass(/\bmine\b/);

    // Re-enter Paste mode and left-click to place & auto-select the pasted region.
    await page.locator('#builder_panel_paste').click();
    await page.mouse.move(tBox.x + tBox.width / 2, tBox.y + tBox.height / 2);
    await page.mouse.click(tBox.x + tBox.width / 2, tBox.y + tBox.height / 2);
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-paste-mode\b/,
    );
    await expect(targetCell).toHaveClass(/\bmine\b/);
    await expect(targetCell).toHaveClass(/\bselected\b/);
    await expect(page.locator('#builder_selection_label')).toHaveText(
      '2\u00d71',
    );

    // Clear selection first, then verify right-click cancels Paste mode without modifying
    // an empty cell or opening the context menu.
    await page.keyboard.press('Escape');
    const cancelCell = builderCell(page, 2 * 9 + 5);
    const cBox = (await cancelCell.boundingBox())!;
    await page.locator('#builder_panel_paste').click();
    await page.mouse.move(cBox.x + cBox.width / 2, cBox.y + cBox.height / 2);
    await expect(page.locator('.builder_paste_ghost')).toBeVisible();
    await page.mouse.click(cBox.x + cBox.width / 2, cBox.y + cBox.height / 2, {
      button: 'right',
    });
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-paste-mode\b/,
    );
    await expect(page.locator('#builder_selection_menu')).toBeHidden();
    await expect(cancelCell).not.toHaveClass(/\bmine\b/);

    // Hovering right edge shows expands_board indicator and expands board when pasted.
    await page.locator('#builder_panel_paste').click();
    const edgeCell = builderCell(page, 8);
    const eBox = (await edgeCell.boundingBox())!;
    await page.mouse.move(eBox.x + eBox.width / 2, eBox.y + eBox.height / 2);
    await expect(page.locator('.builder_paste_ghost')).toHaveClass(
      /\bexpands_board\b/,
    );
    await page.mouse.click(eBox.x + eBox.width / 2, eBox.y + eBox.height / 2);
    await expect(page.locator('#minefield .cell')).toHaveCount(10 * 9);
    await page.keyboard.press('Control+z');
    await expect(page.locator('#minefield .cell')).toHaveCount(81);

    // Clear selection, hover (4,1), press Ctrl+V to paste directly under cursor.
    await page.keyboard.press('Escape');
    const hoverTarget = builderCell(page, 4 * 9 + 1);
    const hBox = (await hoverTarget.boundingBox())!;
    await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
    await page.keyboard.press('Control+v');
    await expect(hoverTarget).toHaveClass(/\bmine\b/);
    await expect(hoverTarget).toHaveClass(/\bselected\b/);

    expect(errors).toEqual([]);
  });

  test('unedited Mine Layout -> Visible State -> Mine Layout restores exact mines; editing samples', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Place a single mine at (8,8) (far from (0,0) so many layouts would match).
    await builderCell(page, 80).click();
    await expect(builderCell(page, 80)).toHaveClass(/\bmine\b/);

    // Switch to Visible State and verify Highlight keeps Visible State checked underneath.
    await page.locator('label[for="builder_mode_view"]').click();
    await expect(page.locator('#builder_mode_view')).toBeChecked();
    await page.locator('#builder_mode_highlight').click();
    await expect(page.locator('#builder_mode_highlight')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#builder_mode_view')).toBeChecked();
    await page.locator('#builder_mode_highlight').click();
    await expect(page.locator('#builder_mode_view')).toBeChecked();

    // Return without editing: exact mine at (8,8) is restored with no sampling toast.
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(builderCell(page, 80)).toHaveClass(/\bmine\b/);
    await expect(page.locator('#builder_toast')).toBeHidden();

    // Switch to Visible State, make a consistent edit (mark (0,0) as 0):
    // original mine at (8,8) is preserved without resampling, with (0,0) kept open.
    await page.locator('label[for="builder_mode_view"]').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN_0"]')
      .click();
    await builderCell(page, 0).click();
    await expect(
      page.locator('label[for="builder_mode_board"]'),
    ).toHaveAttribute('data-tooltip', /restores your original mines/i);
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(page.locator('#builder_mode_board')).toBeChecked();
    await expect(builderCell(page, 80)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);

    // Flagging a cell in Visible State also keeps the consistent snapshot and preserves the flag.
    await page.locator('label[for="builder_mode_view"]').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="FLAG"]')
      .click();
    await builderCell(page, 10).click();
    await expect(
      page.locator('label[for="builder_mode_board"]'),
    ).toHaveAttribute('data-tooltip', /restores your original mines/i);
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(builderCell(page, 80)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 10)).toHaveClass(/\bflagged\b/);

    // Making an inconsistent edit (marking (0,0) as 1 when no mine is adjacent) clears the stash and samples.
    await page.locator('label[for="builder_mode_view"]').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN_1"]')
      .click();
    await builderCell(page, 0).click();
    await expect(
      page.locator('label[for="builder_mode_board"]'),
    ).toHaveAttribute('data-tooltip', /random/i);
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(page.locator('#builder_mode_board')).toBeChecked();
    await expect(page.locator('#builder_toast')).toContainText(/Generated/i);

    expect(errors).toEqual([]);
  });

  test('Openings sub-mode faded mines, flags are NOT mines, Share menu, and instant Play round-trip', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Place a wall at (0,0), wall at (1,0), mine at (2,0), start at (8,8).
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
    await expectMineCount(page, 1);

    const stats = page.locator('#board_stats');
    await expect(stats).toContainText(/Difficulty:\s*0\.00/);
    await expect(stats).toContainText(/3BV:\s*1/);
    await expect(stats).toContainText(/Peak:\s*Trivial/);
    await expect(stats).toContainText(/No-Guess/i);
    await expect(stats).not.toContainText(/Mines/i);
    await expect(stats).not.toContainText(/Walls/i);

    // Unified Board Mode: closed mines fade & desaturate; unopened safe cells show translucent counts.
    await expect(builderCell(page, 0)).toHaveClass(/\bwall\b/);
    await expect(builderCell(page, 2)).toHaveClass(/\bclosed\b/);
    await expect(builderCell(page, 2)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 11)).toHaveClass(/\btranslucent_count\b/);
    const mineBgImage = await builderCell(page, 2).evaluate(
      el => getComputedStyle(el).backgroundImage,
    );
    expect(mineBgImage).toBe('none');
    const mineStyles = await builderCell(page, 2).evaluate(el => {
      const style = getComputedStyle(el, '::before');
      return {opacity: style.opacity, filter: style.filter};
    });
    const countOpacity = await builderCell(page, 11).evaluate(
      el => getComputedStyle(el, '::before').opacity,
    );
    expect(mineStyles.opacity).toBe(countOpacity);
    expect(mineStyles.filter).toContain('grayscale(1)');

    // Place a flag on a SAFE cell (8,0 -> index 8): mine count MUST stay 1.
    await page
      .locator('#builder_palette .builder_brush[data-brush="FLAG"]')
      .click();
    await builderCell(page, 8).click();
    await expect(builderCell(page, 8)).toHaveClass(/\bflagged\b/);
    await expectMineCount(page, 1);

    // Share menu in Builder mode shows From start, Current state, Builder link (hides Visible state & Open).
    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu')).toHaveClass(/\bactive\b/);
    await expect(page.locator('#share_board_copy')).toBeVisible();
    await expect(page.locator('#share_state_copy')).toBeVisible();
    await expect(page.locator('#share_builder_copy')).toBeVisible();
    await expect(page.locator('#share_view_copy')).toBeHidden();
    await expect(page.locator('#open_in_builder_link')).toBeHidden();
    await page.locator('#share_builder_copy').click();
    const builderUrl = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(builderUrl).toContain('m=b');
    expect(builderUrl).toContain('b=');
    await page.keyboard.press('Escape');

    // Toggle straight to Play mode via header button: walls stay, focus skips walls, start cell completes board.
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page).not.toHaveURL(/[?&]m=b/);

    const w00 = page.locator('#minefield .cell[x="0"][y="0"]');
    const w10 = page.locator('#minefield .cell[x="1"][y="0"]');
    const c20 = page.locator('#minefield .cell[x="2"][y="0"]');
    const c88 = page.locator('#minefield .cell[x="8"][y="8"]');
    await expect(w00).toHaveClass(/\bwall\b/);
    await expect(w10).toHaveClass(/\bwall\b/);
    await expect(c20).toHaveClass(/\bclosed\b/);
    await expect(c20).not.toHaveClass(/\bmine\b/);
    await expect(page.locator('#minefield .cell.mine')).toHaveCount(0);
    await expect(w00).toHaveAttribute('tabindex', '-1');
    await expect(c20).toHaveAttribute('tabindex', '0');

    // ArrowLeft wraps past walls (1,0) and (0,0) to (8,0).
    await c20.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#minefield .cell[x="8"][y="0"]')).toBeFocused();

    // Clicking or right-clicking a wall does nothing.
    await w00.click({force: true});
    await expect(w00).not.toHaveClass(/\bopen\b/);
    await w00.click({button: 'right', force: true});
    await expect(w00).not.toHaveClass(/\bflagged\b/);

    // Complete board cleanly; walls stay untouched.
    await c88.click();
    await expect(page.locator('body')).toHaveClass(/\bcomplete\b/);
    await expect(w00).toHaveClass(/\bwall\b/);
    await expect(w00).not.toHaveClass(/\bflagged\b/);
    await expect(c20).toHaveClass(/\bflagged\b/);
    await expect(page.locator('#board_stats')).toContainText(/3BV:\s*1/);

    // Enable Board Builder entry point in Settings so we can toggle back from Play.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#show_builder_mode_row .switch').click();
    await page.keyboard.press('Escape');

    // Toggle back to Builder preserves walls and start cell.
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bwall\b/);
    await expect(builderCell(page, 1)).toHaveClass(/\bwall\b/);
    await expect(builderCell(page, 80)).toHaveClass(/\bstart_hint\b/);

    // Turning the start cell into a mine or wall still preserves startPos inside s= across transitions.
    await page
      .locator('#builder_palette .builder_brush[data-brush="MINE"]')
      .click();
    await builderCell(page, 80).click();
    await expect(page).toHaveURL(/[?&]s=/);
    await expect(page).not.toHaveURL(/[?&]start=/);
    await expect(page.locator('#board_stats')).toContainText(
      /Invalid start cell/i,
    );
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click();
    await builderCell(page, 80).click();
    await expect(page).toHaveURL(/[?&]s=/);
    await expect(page).not.toHaveURL(/[?&]start=/);
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
    await expect(page).toHaveURL(/[?&]s=/);
    await expect(page).not.toHaveURL(/[?&]start=/);
    await expect(page.locator('#board_stats')).toContainText(
      /Invalid start cell/i,
    );

    expect(errors).toEqual([]);
  });

  test('Practice board: inspecting in Builder preserves Practice, editing drops it', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#show_builder_mode_row .switch').click();
    await page.keyboard.press('Escape');

    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_mode_badge')).toBeVisible();

    // Enter Builder (Mines mode shows all mines & counts) and return without editing ->
    // Practice stays active, every unopened cell is covered cleanly, and the timer resumes counting.
    await page.waitForFunction(() => {
      const digits = Array.from(document.querySelectorAll('#timer > div'))
        .map(el => el.textContent ?? '')
        .join('');
      return Number(digits) >= 1;
    });
    const timerBefore = Number(
      (await page.locator('#timer > div').allTextContents()).join(''),
    );
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('#practice_menu')).toBeHidden();
    await expect(page.locator('#minefield .cell.mine').first()).toBeVisible();
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_mode_badge')).toBeVisible();
    await expect(page.locator('#minefield .cell.mine')).toHaveCount(0);
    await expect(
      page.locator('#minefield .cell.translucent_count'),
    ).toHaveCount(0);
    await expect(page.locator('#minefield .cell.closed').first()).toBeVisible();
    await page.waitForFunction(prev => {
      const digits = Array.from(document.querySelectorAll('#timer > div'))
        .map(el => el.textContent ?? '')
        .join('');
      return Number(digits) > prev;
    }, timerBefore);

    // Enter Builder, place a wall (structural edit), and return -> Practice is dropped
    // and the timer resets cleanly.
    await page.locator('#builder_toggle_btn').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="WALL"]')
      .click();
    await builderCell(page, 0).click();
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('body')).not.toHaveClass(/\bpractice-mode\b/);
    await expect(page).not.toHaveURL(/[?&]m=p/);
    expect(
      Number((await page.locator('#timer > div').allTextContents()).join('')),
    ).toBeLessThanOrEqual(1);

    expect(errors).toEqual([]);
  });

  test('Share menu Open in Board Builder enters Builder mode without reload', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);
    // Builder entry points are hidden by default until enabled in Settings.
    await expect(page.locator('#builder_toggle_btn')).toBeHidden();
    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#show_builder_mode')).not.toBeChecked();
    await page.locator('#show_builder_mode_row .switch').click();
    await expect(page.locator('#show_builder_mode')).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_toggle_btn')).toBeVisible();
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#beginner_preset').click();
    await page.keyboard.press('Escape');
    await startGameAt(page, 4, 4);

    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu')).toBeVisible();
    const href = await page
      .locator('#open_in_builder_link')
      .getAttribute('href');
    expect(href).toContain('m=b');
    expect(href).toContain('b=');

    await page.locator('#open_in_builder_link').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('#minefield .cell')).toHaveCount(81);
    await expectMineCount(page, 10);

    expect(errors).toEqual([]);
  });

  test('mobile viewport unpins #board_menu and supports Paint/Pan toggle', async ({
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

    // Narrow viewport must NOT auto-pin the left panel.
    await expect(page.locator('body')).not.toHaveClass(
      /\bbuilder-panel-pinned\b/,
    );
    // Settings shows the Mobile / Touch Controls section in Builder mode.
    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#touch_controls_section')).toBeVisible();
    await page.keyboard.press('Escape');

    // Side-menu Select toggle stays visible on mobile and stays in sync with the touch toolbar.
    await page.locator('#board_menu_pulldown').click();
    await expect(page.locator('#builder_tool_select')).toBeVisible();
    await expect(page.locator('#builder_tool_select')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await page.locator('#builder_tool_select').click();
    await expect(page.locator('#builder_tool_select')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Select');
    await page.locator('#builder_tool_select').click();
    await expect(page.locator('#builder_tool_select')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Pan');
    await page.keyboard.press('Escape');

    // Touch toolbar defaults to Pan mode, keeps constant button width, shows Tap picker, omits Hold.
    await expect(page.locator('#mobile_controls_bar')).toBeVisible();
    await expect(page.locator('#mobile_builder_secondary')).toHaveCount(0);
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Pan');
    const panWidth = (await page.locator('#mobile_builder_tool').boundingBox())!
      .width;
    await expect(page.locator('#minefield')).not.toHaveClass(/\bpaint_touch\b/);
    await page.locator('#mobile_builder_tool').click();
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Edit');
    const editWidth = (await page
      .locator('#mobile_builder_tool')
      .boundingBox())!.width;
    await expect(page.locator('#minefield')).toHaveClass(/\bpaint_touch\b/);
    await page.locator('#mobile_builder_tool').click();
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Select');
    const selectWidth = (await page
      .locator('#mobile_builder_tool')
      .boundingBox())!.width;
    expect(editWidth).toBe(panWidth);
    expect(selectWidth).toBe(panWidth);
    await expect(page.locator('#minefield')).toHaveClass(/\bpaint_touch\b/);
    await page.locator('#mobile_builder_tool').click();
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Pan');
    await expect(page.locator('#minefield')).not.toHaveClass(/\bpaint_touch\b/);

    // Picker popover updates the Tap element.
    await page.locator('#mobile_builder_primary').click();
    await expect(page.locator('#mobile_builder_picker')).toBeVisible();
    await page
      .locator('#mobile_builder_picker .builder_brush', {hasText: 'Wall'})
      .click();
    await expect(page.locator('#mobile_builder_picker')).toBeHidden();
    await expect(page.locator('#mobile_builder_primary')).toHaveAttribute(
      'aria-label',
      'Tap element: Wall',
    );

    // Long-press on a cell opens the bottom-sheet picker and highlights the cell.
    // Selecting Mine updates the cell AND updates Tap.
    const cell0 = builderCell(page, 0);
    await cell0.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    await expect(page.locator('#mobile_builder_picker')).toBeVisible();
    await expect(cell0).toHaveClass(/\bpicker_target\b/);
    await cell0.dispatchEvent('pointerup', {pointerType: 'touch', button: 0});
    // Picker remains open after lifting finger.
    await expect(page.locator('#mobile_builder_picker')).toBeVisible();
    await page
      .locator('#mobile_builder_picker .builder_brush', {hasText: 'Mine'})
      .click();
    await expect(page.locator('#mobile_builder_picker')).toBeHidden();
    await expect(cell0).not.toHaveClass(/\bpicker_target\b/);
    await expect(cell0).toHaveClass(/\bmine\b/);
    await expect(page.locator('#mobile_builder_primary')).toHaveAttribute(
      'aria-label',
      'Tap element: Mine',
    );

    // Long-press on another cell and pick Start: updates the cell, keeps Tap as Mine.
    const cell1 = builderCell(page, 1);
    await cell1.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      button: 0,
      clientX: 40,
      clientY: 10,
    });
    await expect(page.locator('#mobile_builder_picker')).toBeVisible();
    await expect(cell1).toHaveClass(/\bpicker_target\b/);
    await cell1.dispatchEvent('pointerup', {pointerType: 'touch', button: 0});
    await page
      .locator('#mobile_builder_picker .builder_brush', {hasText: 'Start'})
      .click();
    await expect(page.locator('#mobile_builder_picker')).toBeHidden();
    await expect(cell1).toHaveClass(/\bstart_hint\b/);
    await expect(page.locator('#mobile_builder_primary')).toHaveAttribute(
      'aria-label',
      'Tap element: Mine',
    );

    // Long-press a cell and dismiss with Escape: leaves cell unchanged.
    const cell2 = builderCell(page, 2);
    await cell2.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      button: 0,
      clientX: 70,
      clientY: 10,
    });
    await expect(page.locator('#mobile_builder_picker')).toBeVisible();
    await cell2.dispatchEvent('pointerup', {pointerType: 'touch', button: 0});
    await page.keyboard.press('Escape');
    await expect(page.locator('#mobile_builder_picker')).toBeHidden();
    await expect(cell2).not.toHaveClass(/\bpicker_target\b/);
    await expect(cell2).not.toHaveClass(/\bmine\b/);

    // Long-press cell0 (already Mine) and dismiss by tapping cell2: no change to cell0 or cell2.
    await cell0.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    await expect(page.locator('#mobile_builder_picker')).toBeVisible();
    await cell0.dispatchEvent('pointerup', {pointerType: 'touch', button: 0});
    await expect(
      page.locator('#mobile_builder_picker .builder_brush', {hasText: 'Mine'}),
    ).toHaveAttribute('aria-pressed', 'true');
    await cell2.tap();
    await expect(page.locator('#mobile_builder_picker')).toBeHidden();
    await expect(cell2).not.toHaveClass(/\bmine\b/);

    // Long-press inside a live selection while in Select tool opens the quick menu
    // and hides secondary Fill on mobile touch viewports.
    await page.locator('#mobile_builder_tool').click(); // Pan -> Edit
    await page.locator('#mobile_builder_tool').click(); // Edit -> Select
    await expect(page.locator('#mobile_builder_tool')).toHaveText('Select');
    await cell0.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    await cell0.dispatchEvent('pointerup', {pointerType: 'touch', button: 0});
    await expect(page.locator('#builder_selection_bar')).toBeVisible();
    await expect(page.locator('#builder_sel_fill_secondary')).toBeHidden();
    await cell0.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    await expect(page.locator('#builder_selection_menu')).toBeVisible();
    await expect(page.locator('#builder_sel_menu_fill_secondary')).toBeHidden();
    await cell0.dispatchEvent('pointerup', {pointerType: 'touch', button: 0});
    // Two-step Escape closes menu first, then clears selection.
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_selection_menu')).toBeHidden();
    await expect(page.locator('#builder_selection_bar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#builder_selection_bar')).toBeHidden();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('Alt hotkey displays inferred mines, safe cells, and probabilities instead of faded ground truth', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Resize to 5x1: mines at (0,0) and (4,0), open (1,0) -> (0,0)/(2,0)/(3,0)/(4,0) are 50%.
    await page.locator('#width').fill('5');
    await page.locator('#width').dispatchEvent('change');
    await page.locator('#height').fill('1');
    await page.locator('#height').dispatchEvent('change');
    await expect(page.locator('#minefield .cell')).toHaveCount(5);

    await builderCell(page, 0).click();
    await builderCell(page, 4).click();
    // Turn off auto-flood so opening (1,0) opens only that cell.
    await page.locator('label[for="builder_auto_flood"].switch').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN"]')
      .click();
    await builderCell(page, 1).click();

    // Without Alt: faded ground-truth mines & counts are visible, no probability overlays.
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 3)).toHaveClass(/\btranslucent_count\b/);
    await expect(builderCell(page, 0)).not.toHaveAttribute('data-prob');

    // Hold Alt: faded mine/count hidden, probability badges shown.
    await page.keyboard.down('Alt');
    await expect(builderCell(page, 0)).not.toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 3)).not.toHaveClass(/\btranslucent_count\b/);
    await expect(builderCell(page, 0)).toHaveAttribute('data-prob', '50');
    await expect(builderCell(page, 2)).toHaveAttribute('data-prob', '50');
    await expect(builderCell(page, 3)).toHaveAttribute('data-prob', '50');
    await expect(builderCell(page, 4)).toHaveAttribute('data-prob', '50');

    // Release Alt: faded ground truth returns and probability badges clear.
    await page.keyboard.up('Alt');
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 3)).toHaveClass(/\btranslucent_count\b/);
    await expect(builderCell(page, 0)).not.toHaveAttribute('data-prob');

    // Open (2,0) (adjacent count 0): (0,0) and (4,0) become forced mines and safe (3,0) is hint_safe;
    // flagging (3,0) marks it hint_wrong (flag is NOT a mine).
    await builderCell(page, 2).click();
    await page.keyboard.down('Alt');
    await expect(builderCell(page, 0)).toHaveClass(/\bhint_mine\b/);
    await expect(builderCell(page, 4)).toHaveClass(/\bhint_mine\b/);
    await expect(builderCell(page, 3)).toHaveClass(/\bhint_safe\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bmine\b/);
    await page.keyboard.up('Alt');

    await page
      .locator('#builder_palette .builder_brush[data-brush="FLAG"]')
      .click();
    await builderCell(page, 3).click();
    await page.keyboard.down('Alt');
    await expect(builderCell(page, 3)).toHaveClass(/\bhint_wrong\b/);
    await page.keyboard.up('Alt');

    expect(errors).toEqual([]);
  });

  test('View Mode: palette, invalid highlight, mine-count clamping, probabilities, and Play round-trip', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Switch to View Mode.
    await page.locator('label[for="builder_mode_view"]').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);
    await expect(page.locator('#mines')).toBeEnabled();
    await expect(page.locator('#builder_auto_flood_row')).toBeHidden();
    await expect(
      page.locator('#builder_palette .builder_palette_divider'),
    ).toHaveCount(1);
    await expect(page.locator('#builder_palette .builder_brush')).toHaveCount(
      13,
    );

    // Share menu shows Visible state and Builder link, hides From start / Current state.
    await page.locator('#share_button').click();
    await expect(page.locator('#share_view_copy')).toBeVisible();
    await expect(page.locator('#share_builder_copy')).toBeVisible();
    await expect(page.locator('#share_board_copy')).toBeHidden();
    await expect(page.locator('#share_state_copy')).toBeHidden();
    await page.locator('#share_menu_close').click();

    // Resize to 4x4 so feasible mine bounds are fast and exact.
    await page.locator('#width').fill('4');
    await page.locator('#width').dispatchEvent('change');
    await page.locator('#height').fill('4');
    await page.locator('#height').dispatchEvent('change');
    await expect(page.locator('#minefield .cell')).toHaveCount(16);

    // Paint (1,1) = 1 (default left brush is OPEN_1).
    await builderCell(page, 5).click();
    await expect(builderCell(page, 5)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 5)).toHaveText('1');
    // On 4x4 with (1,1)=1, physical range is 0..15 and valid mine range is 1..8.
    await expect(page.locator('#mines')).toHaveAttribute('min', '0');
    await expect(page.locator('#mines')).toHaveAttribute('max', '15');
    await expect(page.locator('#mines')).toHaveValue('0');
    await expect(page.locator('#builder_toggle_btn')).toBeDisabled();
    await expect(page.locator('#board_stats')).toContainText(
      'Invalid · 0 mines requested · Valid range: 1–8',
    );
    expect(new URL(page.url()).searchParams.get('v')).toBeTruthy();

    // Entering out-of-range mine count stays editable and reports GlobalMineCount.
    await page.locator('#mines').fill('15');
    await page.locator('#mines').dispatchEvent('change');
    await expect(page.locator('#mines')).toHaveValue('15');
    await expect(page.locator('#board_stats')).toContainText(
      'Invalid · 15 mines requested · Valid range: 1–8',
    );
    // Set mines = 1 so the board becomes valid and exterior corner (3,3) is inferred safe.
    await page.locator('#mines').fill('1');
    await page.locator('#mines').dispatchEvent('change');
    await expect(page.locator('#mines')).toHaveValue('1');
    await expect(page.locator('#board_stats')).toContainText(
      'Valid · Mines: 1 (range 1–8)',
    );
    await expect(page.locator('#builder_toggle_btn')).toBeEnabled();

    // Place a player flag on (3,3) (inferred safe; flags are NOT mines).
    await page
      .locator('#builder_palette .builder_brush[data-brush="FLAG"]')
      .click();
    await builderCell(page, 15).click();
    await expect(builderCell(page, 15)).toHaveClass(/\bflagged\b/);

    // Turn on persistent "Show probabilities" switch (without holding Alt).
    await page.locator('#builder_show_probs_row .switch').click();
    await expect(builderCell(page, 15)).toHaveClass(/\bhint_wrong\b/);
    await expect(builderCell(page, 0)).toHaveAttribute('data-prob', '13');
    await expect(builderCell(page, 14)).toHaveClass(/\bhint_safe\b/);

    // Introduce a contradiction: (0,0) = 2 adjacent to (1,0) = 0 and (0,1) = 0.
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN_2"]')
      .click();
    await builderCell(page, 0).click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN_0"]')
      .click();
    await builderCell(page, 1).click();
    await builderCell(page, 4).click();

    await expect(builderCell(page, 0)).toHaveClass(
      /\b(invalid_witness|invalid_cell)\b/,
    );
    await expect(page.locator('#board_stats')).toContainText(
      /Invalid · Conflict/,
    );
    await expect(page.locator('#builder_mode_board')).toBeDisabled();
    await expect(
      page.locator('label[for="builder_mode_board"]'),
    ).toHaveAttribute('data-tooltip', /inconsistent board/i);
    await expect(page.locator('#builder_toggle_btn')).toBeDisabled();
    await expect(page.locator('#builder_toggle_btn')).toHaveAttribute(
      'data-tooltip',
      /inconsistent board/i,
    );
    await expect(page.locator('#builder_exit_btn')).toBeDisabled();
    await expect(page.locator('#builder_exit_btn')).toHaveAttribute(
      'data-tooltip',
      /inconsistent board/i,
    );
    await page.locator('label[for="builder_mode_board"]').hover();
    await expect(page.locator('.tooltip')).toBeVisible();
    await expect(page.locator('.tooltip')).toContainText(/inconsistent board/i);
    await page.locator('#share_button').click();
    await expect(page.locator('#share_view_copy')).toBeDisabled();
    await expect(page.locator('#share_view_copy')).toHaveAttribute(
      'data-tooltip',
      /inconsistent board/i,
    );
    await expect(page.locator('#share_builder_copy')).toBeEnabled();
    await page.locator('#share_menu_close').click();

    // Reloading an invalid ?v=...&builder=1 URL preserves View Mode and invalid highlights.
    const invalidUrl = page.url();
    await page.goto(invalidUrl);
    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);
    await expect(builderCell(page, 0)).toHaveClass(
      /\b(invalid_witness|invalid_cell)\b/,
    );
    await expect(page.locator('#builder_mode_board')).toBeDisabled();
    await expect(page.locator('#builder_toggle_btn')).toBeDisabled();
    await expect(page.locator('#builder_exit_btn')).toBeDisabled();

    // Clear the contradictory cells -> board becomes valid and playable again.
    await builderCell(page, 0).focus();
    await page.keyboard.press('u');
    await builderCell(page, 1).focus();
    await page.keyboard.press('u');
    await builderCell(page, 4).focus();
    await page.keyboard.press('u');
    await expect(page.locator('#board_stats')).toContainText('Valid');
    await expect(page.locator('#builder_mode_board')).toBeEnabled();
    await expect(page.locator('#builder_toggle_btn')).toBeEnabled();
    await expect(page.locator('#builder_exit_btn')).toBeEnabled();
    await page.locator('#share_button').click();
    await expect(page.locator('#share_view_copy')).toBeEnabled();
    await page.locator('#share_menu_close').click();

    // Transition to Play mode via header toggle -> loads ?v=... without builder=1.
    await page.evaluate(() => {
      localStorage.setItem('settings', JSON.stringify({showBuilderMode: true}));
    });
    await page.goto(page.url());
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    const playUrl = new URL(page.url());
    expect(playUrl.searchParams.get('m')).toBeNull();
    expect(playUrl.searchParams.get('v')).toBeTruthy();
    await expect(page.locator('#minefield .cell[x="1"][y="1"]')).toHaveClass(
      /\bopen\b/,
    );
    await expect(page.locator('#minefield .cell[x="3"][y="3"]')).toHaveClass(
      /\bflagged\b/,
    );

    // Clicking header toggle on a ?v=... play link returns directly to View Mode.
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);
    await expect(builderCell(page, 5)).toHaveText('1');
    await expect(builderCell(page, 15)).toHaveClass(/\bflagged\b/);

    expect(errors).toEqual([]);
  });

  test('Highlight mode: 8-color L/R/M bindings, dual cells, URL persistence, Clear all highlights, Play toggle, and probabilities', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Resize to 3x1, place a mine at (0,0), turn off auto-flood, and open (2,0)
    // so (2,0) shows 0 -> (1,0) is inferred safe (0) and (0,0) is inferred mine (100).
    await page.locator('#width').fill('3');
    await page.locator('#width').dispatchEvent('change');
    await page.locator('#height').fill('1');
    await page.locator('#height').dispatchEvent('change');
    await expect(page.locator('#minefield .cell')).toHaveCount(3);
    await builderCell(page, 0).click();
    await page.locator('label[for="builder_auto_flood"].switch').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN"]')
      .click();
    await builderCell(page, 2).click();
    await page.locator('#builder_mode_highlight').click();
    await expect(page.locator('body')).toHaveClass(
      /\bbuilder-highlight-mode\b/,
    );
    await expect(page.locator('#builder_palette .builder_brush')).toHaveCount(
      9,
    );

    // Underlying board stays intact when switching to Highlight mode.
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 2)).toHaveClass(/\bopen\b/);

    // Left click adds Red (0); right click adds Green (3) -> dual cell.
    await builderCell(page, 1).click();
    await expect(builderCell(page, 1)).toHaveAttribute('data-hl', 'single');
    await builderCell(page, 1).click({button: 'right'});
    await expect(builderCell(page, 1)).toHaveAttribute('data-hl', 'dual');

    // URL includes `h=` parameter.
    await expect
      .poll(() => new URL(page.url()).searchParams.has('h'))
      .toBe(true);

    // Right click again removes Secondary -> back to single.
    await builderCell(page, 1).click({button: 'right'});
    await expect(builderCell(page, 1)).toHaveAttribute('data-hl', 'single');

    // Left click again removes Primary -> unhighlighted.
    await builderCell(page, 1).click();
    await expect(builderCell(page, 1)).not.toHaveAttribute('data-hl');

    // Re-add dual highlight on cell 1, plus middle-click Blue (5) on cell 0.
    await builderCell(page, 1).click();
    await builderCell(page, 1).click({button: 'right'});
    await builderCell(page, 0).click({button: 'middle'});
    await expect(builderCell(page, 1)).toHaveAttribute('data-hl', 'dual');
    await expect(builderCell(page, 0)).toHaveAttribute('data-hl', 'single');

    // Show probabilities ON with highlights present uses 0/100 badges + inner border.
    await page.locator('#builder_show_probs_row .switch').click();
    await expect(page.locator('body')).toHaveClass(
      /\bbuilder-probs-over-highlights\b/,
    );
    await expect(builderCell(page, 0)).toHaveAttribute('data-prob', '100');
    await expect(builderCell(page, 1)).toHaveAttribute('data-prob', '0');

    // Holding Alt temporarily hides highlights and shows the classic overlay.
    await page.keyboard.down('Alt');
    await expect(page.locator('body')).toHaveClass(/\bbuilder-alt-probs\b/);
    await page.keyboard.up('Alt');
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-alt-probs\b/);
    await page.locator('#builder_show_probs_row .switch').click();

    // Switching to Play mode preserves highlights and exposes Show highlights in Settings.
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('body')).toHaveClass(/\bhas-highlights\b/);
    const playCell1 = page.locator('#minefield .cell[x="1"][y="0"]');
    await expect(playCell1).toHaveAttribute('data-hl', 'dual');

    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#show_highlights_row')).toBeVisible();
    await page.locator('label[for="show_highlights"].switch').click();
    await expect(page.locator('body')).toHaveClass(/\bhide-highlights\b/);
    await page.locator('label[for="show_highlights"].switch').click();
    await expect(page.locator('body')).not.toHaveClass(/\bhide-highlights\b/);
    await page.locator('label[for="show_builder_mode"].switch').click();
    await page.keyboard.press('Escape');

    // Back to Builder -> Highlight -> Clear all highlights removes only highlights (not mines!).
    await page.locator('#builder_toggle_btn').click();
    await page.locator('#builder_mode_highlight').click();
    await page.locator('#builder_clear_highlights').click();
    await expect(builderCell(page, 0)).not.toHaveAttribute('data-hl');
    await expect(builderCell(page, 1)).not.toHaveAttribute('data-hl');
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect
      .poll(() => new URL(page.url()).searchParams.has('h'))
      .toBe(false);

    expect(errors).toEqual([]);
  });

  test('overscroll mode keeps header width matched to board frame width', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Enable touch controls + overscroll.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    await page.locator('label[for="mobile_controls"].switch').click();
    await page.locator('label[for="over_scroll"].switch').click();
    await page.keyboard.press('Escape');

    // On 9x9, header matches board frame width and does NOT stretch to viewport.
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const h = document
            .querySelector('.header_row')!
            .getBoundingClientRect().width;
          const f = document
            .querySelector('.minefield_frame')!
            .getBoundingClientRect().width;
          return Math.abs(h - f);
        }),
      )
      .toBeLessThanOrEqual(1);
    const w9 = await page.evaluate(() => ({
      h: document.querySelector('.header_row')!.getBoundingClientRect().width,
      f: document.querySelector('.minefield_frame')!.getBoundingClientRect()
        .width,
      vw: window.innerWidth,
    }));
    expect(w9.h).toBeLessThan(w9.vw - 100);

    // Resize to 16x9: header must grow to match the wider board frame.
    await page.locator('#width').fill('16');
    await page.locator('#width').dispatchEvent('change');
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const h = document
            .querySelector('.header_row')!
            .getBoundingClientRect().width;
          const f = document
            .querySelector('.minefield_frame')!
            .getBoundingClientRect().width;
          return Math.abs(h - f);
        }),
      )
      .toBeLessThanOrEqual(1);
    const w16 = await page.evaluate(() => ({
      h: document.querySelector('.header_row')!.getBoundingClientRect().width,
      f: document.querySelector('.minefield_frame')!.getBoundingClientRect()
        .width,
      vw: window.innerWidth,
    }));
    expect(w16.h).toBeGreaterThan(w9.h + 100);
    expect(w16.h).toBeLessThan(w16.vw - 100);

    expect(errors).toEqual([]);
  });

  test('Share menu exports desktop-framed PNG in Builder and mobile overscroll modes', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Put a mine and highlight so the exported board has real content.
    await builderCell(page, 0).click();
    await page.locator('#builder_mode_highlight').click();
    await builderCell(page, 1).click();

    await page.locator('#share_button').click();
    await expect(page.locator('#share_png_download')).toBeVisible();
    await expect(page.locator('#share_png_copy')).toBeVisible();

    const [desktopDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#share_png_download').click(),
    ]);
    expect(desktopDownload.suggestedFilename()).toBe('minesweeper-9x9.png');
    const desktopPath = await desktopDownload.path();
    expect(desktopPath).toBeTruthy();
    const {readFileSync} = await import('node:fs');
    const desktopBuf = readFileSync(desktopPath!);
    // Valid PNG signature + non-trivial image bytes.
    expect(desktopBuf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(desktopBuf.length).toBeGreaterThan(2000);
    // Read PNG IHDR width/height (big-endian uint32 at offsets 16 and 20).
    const desktopW = desktopBuf.readUInt32BE(16);
    const desktopH = desktopBuf.readUInt32BE(20);
    await page.keyboard.press('Escape');

    // Switch to mobile viewport with touch controls + overscroll enabled;
    // exported PNG must keep the exact same desktop dimensions!
    await page.setViewportSize({width: 390, height: 844});
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    await page.locator('label[for="mobile_controls"].switch').click();
    await page.locator('label[for="over_scroll"].switch').click();
    await page.keyboard.press('Escape');

    await page.locator('#share_button').click();
    const [mobileDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#share_png_download').click(),
    ]);
    const mobilePath = await mobileDownload.path();
    const mobileBuf = readFileSync(mobilePath!);
    expect(mobileBuf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(mobileBuf.readUInt32BE(16)).toBe(desktopW);
    expect(mobileBuf.readUInt32BE(20)).toBe(desktopH);

    expect(errors).toEqual([]);
  });

  test('Help overlay swaps Play vs Builder content and links to help.html#board-builder', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);

    await page.locator('#help_button').click();
    await expect(page.locator('#help_dialog')).toBeVisible();
    await expect(page.locator('.help_play_only').first()).toBeVisible();
    await expect(page.locator('.help_builder_only').first()).toBeHidden();
    await expect(page.locator('#help_dialog a.help_full_link')).toHaveAttribute(
      'href',
      './help.html',
    );
    await page.locator('#help_close_button').click();

    await gotoBuilder(page);
    await expect(page.locator('label[for="builder_mode_board"]')).toHaveText(
      'Mine Layout',
    );
    await expect(page.locator('label[for="builder_mode_view"]')).toHaveText(
      'Visible State',
    );

    await page.locator('#help_button').click();
    await expect(page.locator('#help_dialog')).toBeVisible();
    await expect(page.locator('.help_builder_only').first()).toBeVisible();
    await expect(page.locator('.help_play_only').first()).toBeHidden();
    await expect(page.locator('#help_dialog a.help_full_link')).toHaveAttribute(
      'href',
      './help.html#board-builder',
    );

    await page.goto('/help.html#board-builder');
    await expect(page.locator('#board-builder h2')).toHaveText('Board Builder');
    await expect(page.locator('.help_page_nav')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('unbundled dev mode (ui/) loads index.html?builder=1 with zero errors', async ({
    page,
  }) => {
    const repoRoot = resolve('.');
    const mime: Record<string, string> = {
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
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const filePath = resolve(
        join(repoRoot, decodeURIComponent(reqUrl.pathname)),
      );
      if (
        !filePath.startsWith(repoRoot) ||
        !existsSync(filePath) ||
        statSync(filePath).isDirectory()
      ) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': mime[extname(filePath)] ?? 'application/octet-stream',
      });
      createReadStream(filePath).pipe(res);
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as {port: number}).port;

    try {
      const errors = trackPageErrors(page);
      await page.goto(`http://127.0.0.1:${port}/ui/index.html?m=b`);
      await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
      await expect(page.locator('#minefield .cell')).toHaveCount(81);
      await builderCell(page, 0).click();
      await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
      expect(errors).toEqual([]);
    } finally {
      server.close();
    }
  });

  test('Mine Layout wheel cycling visits every element type and loops in both directions', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    const cell = builderCell(page, 0);
    await cell.hover();

    const readCellKind = async () => {
      const cls = (await cell.getAttribute('class')) ?? '';
      if (/\bwall\b/.test(cls)) return 'WALL';
      if (/\bmine\b/.test(cls)) return 'MINE';
      if (/\bflagged\b/.test(cls)) return 'FLAG';
      if (/\bopen\b/.test(cls)) return 'OPEN';
      return 'CLOSED';
    };

    // Start at CLOSED (empty board).
    expect(await readCellKind()).toBe('CLOSED');

    // Scroll UP (deltaY < 0, dir = +1): CLOSED -> FLAG -> MINE -> WALL -> OPEN -> CLOSED.
    const upStates: string[] = [];
    for (let i = 0; i < 5; i++) {
      await page.mouse.wheel(0, -100);
      upStates.push(await readCellKind());
    }
    expect(upStates).toEqual(['FLAG', 'MINE', 'WALL', 'OPEN', 'CLOSED']);

    // Scroll DOWN (deltaY > 0, dir = -1): CLOSED -> OPEN -> WALL -> MINE -> FLAG -> CLOSED.
    const downStates: string[] = [];
    for (let i = 0; i < 5; i++) {
      await page.mouse.wheel(0, 100);
      downStates.push(await readCellKind());
    }
    expect(downStates).toEqual(['OPEN', 'WALL', 'MINE', 'FLAG', 'CLOSED']);

    // Palette wheel visits all 6 palette items including START and loops back.
    await page.locator('#builder_palette').hover();
    const readActiveBrush = async () =>
      await page
        .locator('#builder_palette .builder_brush:has(.builder_badge.left)')
        .getAttribute('data-brush');
    const first = await readActiveBrush();
    const paletteSeen: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 100);
      paletteSeen.push(await readActiveBrush());
    }
    expect(new Set(paletteSeen)).toEqual(
      new Set(['MINE', 'WALL', 'OPEN', 'CLOSED', 'FLAG', 'START']),
    );
    expect(paletteSeen[5]).toBe(first);

    expect(errors).toEqual([]);
  });

  test('ASCII dialog imports /, f, ? and clears blur with no toast; auto-picks midpoint mine count', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    await page.locator('#share_button').click();
    await page.locator('#share_ascii_import').click();
    await expect(page.locator('#ascii_dialog')).toHaveAttribute('open', '');
    // 3x3 Visible State with '/' row separators, 'f' flag at (2,0), '?' at (2,2), no mines header.
    await page.locator('#ascii_input').fill('01f/01./00?');
    await page.locator('#ascii_load_button').click();

    await expect(page.locator('#ascii_dialog')).not.toHaveAttribute('open', '');
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);
    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);
    await expect(page.locator('#minefield .cell')).toHaveCount(9);
    // Flag restored at (2,0), '?' highlighted yellow (hl-2) at (2,2).
    await expect(builderCell(page, 2)).toHaveClass(/\bflagged\b/);
    await expect(builderCell(page, 8)).toHaveAttribute('data-hl', 'single');
    await expect(builderCell(page, 8)).toHaveAttribute(
      'style',
      /--hl-p:\s*var\(--hl-2\)/,
    );
    // No success toast shown after import.
    await expect(page.locator('.builder_toast')).toBeHidden();
    // Auto-picked valid mine count between min and max (1..2 -> 1 or 2).
    await expect(page.locator('#board_stats')).toContainText('Valid');
    expect(errors).toEqual([]);
  });

  test('MineScribe import sets remaining+flag mine count, OCR borders/tooltips, moves on paste, and clears hints', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);

    await page.evaluate(() => {
      const board = {
        width: 3,
        height: 2,
        style: 'classic-light',
        mine_count: 0, // 0 remaining + 1 flag = 1 total mine
        cells: [
          {
            cell: '1',
            candidates: [
              {cell: '1', p: 0.6},
              {cell: '2', p: 0.3},
            ],
            other: 0.1,
          },
          {cell: 'f', candidates: [{cell: 'f', p: 0.96}], other: 0.04},
          {cell: '?', candidates: [{cell: '?', p: 0.9}], other: 0.1},
          {cell: '0', candidates: [{cell: '0', p: 0.99}], other: 0.01},
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
        ],
      };
      window.postMessage(
        {
          type: 'minescribe:import',
          version: 1,
          source: 'minescribe',
          board,
        },
        location.origin,
      );
    });

    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);
    await expect(page.locator('body')).toHaveClass(/\bhas-ocr-confidence\b/);
    await expect(page.locator('#mines')).toHaveValue('1');
    await expect(builderCell(page, 0)).toHaveClass(/\bocr_uncertain\b/);
    await expect(builderCell(page, 0)).toHaveCSS(
      'box-shadow',
      /rgb\(245,\s*158,\s*11\)/,
    );
    await expect(builderCell(page, 0)).toHaveAttribute(
      'data-tooltip',
      /OCR: 1 \(60%\)/,
    );
    await expect(builderCell(page, 2)).toHaveClass(/\bocr_uncertain\b/);
    await expect(builderCell(page, 2)).toHaveCSS(
      'box-shadow',
      /rgb\(245,\s*158,\s*11\)/,
    );

    // Copy (0,0) and paste at (2,1) — verify OCR confidence travels with paste.
    await builderCell(page, 0).click({modifiers: ['Shift']});
    await page.locator('#builder_sel_copy').click();
    await builderCell(page, 5).click({modifiers: ['Shift']});
    await page.locator('#builder_sel_paste').click();
    await expect(builderCell(page, 5)).toHaveClass(/\bocr_uncertain\b/);
    await expect(builderCell(page, 5)).toHaveCSS(
      'box-shadow',
      /rgb\(245,\s*158,\s*11\)/,
    );
    await expect(builderCell(page, 5)).toHaveAttribute(
      'data-tooltip',
      /OCR: 1 \(60%\)/,
    );

    // Clear OCR warnings removes amber borders and hides button.
    await page.locator('#builder_clear_confidence').click();
    await expect(page.locator('body')).not.toHaveClass(
      /\bhas-ocr-confidence\b/,
    );
    await expect(page.locator('#minefield .cell.ocr_uncertain')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('OCR amber ring stays visible on invalid cells and probs-over-highlights, and crop syncs button', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);

    // 1. Invalid board: low-confidence witness, mine, and conflict cells keep amber ring.
    await page.evaluate(() => {
      const board = {
        width: 4,
        height: 2,
        style: 'classic-light',
        mine_count: 1,
        cells: [
          {
            cell: '1',
            candidates: [
              {cell: '1', p: 0.6},
              {cell: '2', p: 0.3},
            ],
            other: 0.1,
          },
          {cell: '?', candidates: [{cell: '?', p: 0.9}], other: 0.1},
          {
            cell: '0',
            candidates: [
              {cell: '0', p: 0.55},
              {cell: '1', p: 0.45},
            ],
            other: 0,
          },
          {
            cell: '*',
            candidates: [
              {cell: '*', p: 0.6},
              {cell: 'f', p: 0.4},
            ],
            other: 0,
          },
          {
            cell: '.',
            candidates: [
              {cell: '.', p: 0.5},
              {cell: '1', p: 0.4},
            ],
            other: 0.1,
          },
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
          {
            cell: '3',
            candidates: [
              {cell: '3', p: 0.55},
              {cell: '2', p: 0.4},
            ],
            other: 0.05,
          },
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
        ],
      };
      window.postMessage(
        {
          type: 'minescribe:import',
          version: 1,
          source: 'minescribe',
          board,
        },
        location.origin,
      );
    });

    await expect(builderCell(page, 2)).toHaveClass(/\binvalid_witness\b/);
    await expect(builderCell(page, 2)).toHaveClass(/\bocr_uncertain\b/);
    await expect(builderCell(page, 2)).toHaveCSS(
      'box-shadow',
      /rgb\(245,\s*158,\s*11\)/,
    );
    await expect(builderCell(page, 3)).toHaveClass(/\binvalid_mine\b/);
    await expect(builderCell(page, 3)).toHaveClass(/\bocr_uncertain\b/);
    await expect(builderCell(page, 3)).toHaveCSS(
      'box-shadow',
      /rgb\(245,\s*158,\s*11\)/,
    );
    await expect(page.locator('#board_stats')).toContainText(/suspect mine/);

    // 2. Also verify probs-over-highlights preserves amber ring on hint_safe and hint_mine.
    await gotoGame(page);
    await page.evaluate(() => {
      const board = {
        width: 4,
        height: 2,
        style: 'classic-light',
        mine_count: 1,
        cells: [
          {
            cell: '1',
            candidates: [
              {cell: '1', p: 0.6},
              {cell: '2', p: 0.3},
            ],
            other: 0.1,
          },
          {cell: '?', candidates: [{cell: '?', p: 0.9}], other: 0.1},
          {cell: '0', candidates: [{cell: '0', p: 0.99}], other: 0.01},
          {cell: '0', candidates: [{cell: '0', p: 0.99}], other: 0.01},
          {
            cell: '.',
            candidates: [
              {cell: '.', p: 0.5},
              {cell: '1', p: 0.4},
            ],
            other: 0.1,
          },
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
          {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
        ],
      };
      window.postMessage(
        {
          type: 'minescribe:import',
          version: 1,
          source: 'minescribe',
          board,
        },
        location.origin,
      );
    });

    await expect(page.locator('body')).toHaveClass(/\bhas-ocr-confidence\b/);
    await page.locator('#builder_mode_highlight').click();
    await page.locator('#builder_palette .builder_brush').first().click();
    await builderCell(page, 1).click();
    await builderCell(page, 4).click();
    await page.locator('#builder_mode_highlight').click();
    await page.locator('#builder_show_probs_row > .switch').click();

    await expect(page.locator('body')).toHaveClass(
      /\bbuilder-probs-over-highlights\b/,
    );
    await expect(builderCell(page, 1)).toHaveClass(/\bhint_safe\b/);
    await expect(builderCell(page, 1)).toHaveCSS(
      'box-shadow',
      /rgb\(46,\s*160,\s*67\).*rgb\(245,\s*158,\s*11\)/,
    );
    await expect(builderCell(page, 4)).toHaveClass(/\bhint_mine\b/);
    await expect(builderCell(page, 4)).toHaveCSS(
      'box-shadow',
      /rgb\(248,\s*81,\s*73\).*rgb\(245,\s*158,\s*11\)/,
    );

    // 3. Cropping away all amber OCR cells hides the clear button.
    await builderCell(page, 2).click({modifiers: ['Shift']});
    await page.locator('#builder_sel_crop').click();
    await expect(page.locator('body')).not.toHaveClass(
      /\bhas-ocr-confidence\b/,
    );
    await expect(page.locator('#builder_clear_confidence_row')).toBeHidden();

    // 4. Multi-candidate cells >= 70% keep passive hover tooltips without showing the clear button.
    await gotoGame(page);
    await page.evaluate(() => {
      window.postMessage(
        {
          type: 'minescribe:import',
          version: 1,
          source: 'minescribe',
          board: {
            width: 2,
            height: 1,
            style: 'classic-light',
            mine_count: 1,
            cells: [
              {
                cell: '1',
                candidates: [
                  {cell: '1', p: 0.8},
                  {cell: '2', p: 0.2},
                ],
                other: 0,
              },
              {cell: '.', candidates: [{cell: '.', p: 0.99}], other: 0.01},
            ],
          },
        },
        location.origin,
      );
    });
    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bocr_uncertain\b/);
    await expect(builderCell(page, 0)).toHaveAttribute(
      'data-tooltip',
      /OCR: 1 \(80%\)/,
    );
    await expect(page.locator('body')).not.toHaveClass(
      /\bhas-ocr-confidence\b/,
    );
    await expect(page.locator('#builder_clear_confidence_row')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Visible State invalid attribution distinguishes witness and supporting cells and wraps status line', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    await page.locator('#share_button').click();
    await page.locator('#share_ascii_import').click();
    await page.locator('#ascii_input').fill('mines: 1/01./02./000');
    await page.locator('#ascii_load_button').click();

    // (1,0)=1 vs (1,1)=2 sharing only (2,0) and (2,1) or local witness on (1,0)/(1,1).
    await expect(page.locator('#board_stats')).toContainText('Invalid');
    await expect(
      page.locator('#minefield .cell.invalid_witness'),
    ).not.toHaveCount(0);
    const witnessTooltip = await page
      .locator('#minefield .cell.invalid_witness')
      .first()
      .getAttribute('data-tooltip');
    expect(witnessTooltip).toContain('Conflict point');

    // Status line should not widen the board frame beyond its natural width.
    const sizes = await page.evaluate(() => {
      const frame = document
        .querySelector('.minefield_frame')
        ?.getBoundingClientRect();
      const stats = document
        .querySelector('#board_stats')
        ?.getBoundingClientRect();
      return {
        frameW: frame?.width ?? 0,
        statsW: stats?.width ?? 0,
      };
    });
    expect(sizes.statsW).toBeLessThanOrEqual(sizes.frameW + 1);
    expect(errors).toEqual([]);
  });

  test('lost game round-trip through Board Builder preserves opened numbers', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    // Place a single mine at (0,0), switch to Play, open (1,0) -> "1", then hit (0,0) -> explode.
    await builderCell(page, 0).click();
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);

    await page.locator('#minefield .cell[x="1"][y="0"]').click();
    await expect(page.locator('#minefield .cell[x="1"][y="0"]')).toHaveText(
      '1',
    );
    await page.locator('#minefield .cell[x="0"][y="0"]').click();
    await expect(page.locator('body')).toHaveClass(/\bexplode\b/);
    await expect(page.locator('#minefield .cell[x="0"][y="0"]')).toHaveClass(
      /\bmine\b/,
    );

    // Enable Builder entry point, inspect lost game in Builder.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#show_builder_mode_row .switch').click();
    await page.keyboard.press('Escape');
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
    // Exposed mine must render as .open.mine in Builder (not closed/greyed out).
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bclosed\b/);

    // Return to Play: lost game preserves exploded state and opened numbers.
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('body')).toHaveClass(/\bexplode\b/);
    await expect(page.locator('#minefield .cell[x="0"][y="0"]')).toHaveClass(
      /\bmine\b/,
    );
    await expect(page.locator('#minefield .cell[x="1"][y="0"]')).toHaveText(
      '1',
    );
    await expect(page.locator('#minefield .cell[x="1"][y="0"]')).toHaveClass(
      /\bn1\b/,
    );

    // Back in Builder, clicking Open on a mine cycles Exposed -> Closed -> Flagged -> Exposed.
    await page.locator('#builder_toggle_btn').click();
    await page
      .locator('#builder_palette .builder_brush[data-brush="OPEN"]')
      .click();
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bclosed\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bflagged\b/);
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bclosed\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bflagged\b/);
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    expect(errors).toEqual([]);
  });

  test('keyboard navigation wraps unadorned arrows, clamps Shift/Ctrl/Home/End/PageUp/PageDown, and skips runs', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoBuilder(page);

    const focusedIdx = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el?.classList.contains('cell')
          ? Number(el.dataset['index'])
          : -1;
      });

    // Initial ArrowLeft from body jumps onto the board and wraps from (0,0) to (8,0).
    await page.keyboard.press('ArrowLeft');
    expect(await focusedIdx()).toBe(8);

    // Place mines at (3,0) and (4,0), then Ctrl+ArrowRight from (0,0) stops at (3,0).
    await builderCell(page, 3).click();
    await builderCell(page, 4).click();
    await builderCell(page, 0).focus();
    await page.keyboard.press('Control+ArrowRight');
    expect(await focusedIdx()).toBe(3);

    // Ctrl+ArrowRight again skips the mine run (3,0..4,0) and lands at (5,0).
    await page.keyboard.press('Control+ArrowRight');
    expect(await focusedIdx()).toBe(5);

    // Ctrl+ArrowRight from (5,0) clamps at right edge (8,0) without wrapping.
    await page.keyboard.press('Control+ArrowRight');
    expect(await focusedIdx()).toBe(8);

    // Shift+ArrowRight at right edge clamps instead of wrapping.
    await page.keyboard.press('Shift+ArrowRight');
    expect(await focusedIdx()).toBe(8);

    // Ctrl+Shift+ArrowLeft extends selection across the run.
    await page.keyboard.press('Control+Shift+ArrowLeft');
    expect(await focusedIdx()).toBe(4);
    await expect(page.locator('#builder_selection_bar')).toBeVisible();

    // Home / End / Ctrl+Home / Ctrl+End / PageDown / PageUp.
    await page.keyboard.press('Home');
    expect(await focusedIdx()).toBe(0);
    await page.keyboard.press('Control+End');
    expect(await focusedIdx()).toBe(80);
    await page.keyboard.press('PageUp');
    expect(await focusedIdx()).toBe(8);
    await page.keyboard.press('PageDown');
    expect(await focusedIdx()).toBe(80);
    expect(errors).toEqual([]);
  });

  test('mouse drag selection auto-scrolls past the visible viewport edge', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1000, height: 600});
    await gotoBuilder(page);

    // Resize to an oversized 60x30 board so horizontal/vertical scrollbars appear.
    await page.locator('#width').fill('60');
    await page.locator('#height').fill('30');
    await page.locator('#height').press('Enter');
    await expect(page.locator('#minefield .cell')).toHaveCount(1800);

    const scrollMetrics = () =>
      page.evaluate(() => {
        const s = document.querySelector('.minefield_scroll') as HTMLElement;
        return {
          left: s.scrollLeft,
          top: s.scrollTop,
          clientW: s.clientWidth,
          scrollW: s.scrollWidth,
          rect: s.getBoundingClientRect().toJSON(),
        };
      });
    const before = await scrollMetrics();
    expect(before.scrollW).toBeGreaterThan(before.clientW);

    const startCell = builderCell(page, 2);
    const startBox = (await startCell.boundingBox())!;
    await page.mouse.move(
      startBox.x + startBox.width / 2,
      startBox.y + startBox.height / 2,
    );
    await page.keyboard.down('Shift');
    await page.mouse.down();
    // Drag past the right and bottom edges of the scroll container to trigger auto-scroll.
    await page.mouse.move(before.rect.right - 2, before.rect.bottom - 2, {
      steps: 6,
    });
    await expect
      .poll(async () => (await scrollMetrics()).left)
      .toBeGreaterThan(before.left + 20);
    await page.mouse.up();
    await page.keyboard.up('Shift');

    // Selection width should extend well beyond the initial visible column count.
    const label = await page.locator('#builder_selection_label').textContent();
    const match = /^(\d+)×(\d+)$/.exec(label?.trim() ?? '');
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(15);
    expect(errors).toEqual([]);
  });

  test('Visible State Require no-guess (c=ng) enforces no-guess and reuses snapshot without resampling', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#show_builder_mode_row .switch').click();
    await page.keyboard.press('Escape');
    await gotoBuilder(page);

    // Require no-guess row is hidden in Mine Layout mode.
    await expect(page.locator('#builder_require_no_guess_row')).toBeHidden();

    // Build a 3x1 board with 1 mine at (0,0) and (1,0) opened -> forced 50/50 guess.
    await page.locator('#width').fill('3');
    await page.locator('#height').fill('1');
    await page.locator('#height').press('Enter');
    await expect(page.locator('#minefield .cell')).toHaveCount(3);
    await builderCell(page, 0).click(); // mine at (0,0)
    await page.locator('.builder_brush[data-brush="OPEN"]').click();
    await builderCell(page, 1).click(); // open (1,0) = 1
    await expect
      .poll(() => new URL(page.url()).searchParams.get('b'))
      .toBeTruthy();
    const originalBoardId = new URL(page.url()).searchParams.get('b');

    // Switch Mine Layout -> Visible State -> Play this Board (no-guess OFF):
    // must reuse stored mines (preserving exact b= instead of resampling to ?v=).
    await page.locator('label[for="builder_mode_view"]').click();
    await expect(page.locator('#builder_require_no_guess_row')).toBeVisible();
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    expect(new URL(page.url()).searchParams.get('b')).toBe(originalBoardId);
    expect(new URL(page.url()).searchParams.get('v')).toBeNull();

    // Go back to Builder -> Visible State and enable Require no-guess (sets c=ng).
    await page.locator('#share_button').click();
    await page.locator('#open_in_builder_link').click();
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);
    await page.locator('label[for="builder_mode_view"]').click();
    await page.locator('label[for="builder_require_no_guess"].switch').click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get('c'))
      .toBe('ng');

    // Stalled 50/50 position cannot satisfy no-guess: stays in Visible State with toast.
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(page.locator('#builder_toast')).toContainText(
      /No no-guess board matches/i,
    );
    await expect(page.locator('body')).toHaveClass(/\bbuilder-view-mode\b/);

    // Play this board also refuses the stalled 50/50 when Require no-guess is ON.
    await page.locator('#builder_toggle_btn').click();
    await expect(page.locator('#builder_toast')).toContainText(
      /No no-guess board matches/i,
    );
    await expect(page.locator('body')).toHaveClass(/\bbuilder-mode\b/);

    // Resize to a valid forced no-guess view (2x1, 1 mine, right cell already opened = 1).
    await page.locator('#width').fill('2');
    await page.locator('#width').press('Enter');
    await expect(page.locator('#minefield .cell')).toHaveCount(2);
    await expect(page.locator('#board_stats')).toContainText('Valid');

    // Switching to Mine Layout succeeds and strips c=ng.
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-view-mode\b/);
    expect(new URL(page.url()).searchParams.get('c')).toBeNull();
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);

    // Exposed mine placed in Visible State stays uncovered (.open.mine) in Mine Layout
    // and remains uncovered when switching Mine Layout -> Visible State -> Mine Layout.
    await page.locator('label[for="builder_mode_view"]').click();
    await page.locator('.builder_brush[data-brush="MINE"]').click();
    await builderCell(page, 0).click();
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-view-mode\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bclosed\b/);
    await page.locator('label[for="builder_mode_view"]').click();
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bclosed\b/);
    await page.locator('label[for="builder_mode_board"]').click();
    await expect(builderCell(page, 0)).toHaveClass(/\bopen\b/);
    await expect(builderCell(page, 0)).toHaveClass(/\bmine\b/);
    await expect(builderCell(page, 0)).not.toHaveClass(/\bclosed\b/);
    expect(errors).toEqual([]);
  });
});
