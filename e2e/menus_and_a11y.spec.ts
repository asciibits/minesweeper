import {expect, test} from '@playwright/test';
import {
  gotoGame,
  selectBeginnerPreset,
  startGameAt,
  tabCollectIds,
  trackPageErrors,
} from './helpers';

test.describe('Menus, tab order, overlays & help docs', () => {
  test('Board menu Tab and Shift+Tab skip hidden Practice exit button in normal mode', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    // Open Board menu via mouse click.
    await page.locator('#board_menu_pulldown').click();
    await expect(page.locator('#board_menu')).toHaveClass(/\bactive\b/);
    await page.locator('#board_menu_pulldown').focus();

    const forward = await tabCollectIds(page, 12);
    expect(forward).toEqual([
      'board_menu_close',
      'expert_preset',
      'intermediate_preset',
      'beginner_preset',
      'width',
      'height',
      'mines',
      'open_area',
      'no_guess',
      'difficulty_min',
      'difficulty_max',
      'advanced_criteria_toggle',
    ]);
    expect(forward).not.toContain('board_practice_exit');

    const backward = await tabCollectIds(page, 12, true);
    expect(backward).toEqual([
      'difficulty_max',
      'difficulty_min',
      'no_guess',
      'open_area',
      'mines',
      'height',
      'width',
      'beginner_preset',
      'intermediate_preset',
      'expert_preset',
      'board_menu_close',
      'board_menu_pulldown',
    ]);
    expect(backward).not.toContain('board_practice_exit');

    // Tabbing past the last control closes the menu.
    await page.locator('#reset_criteria').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#board_menu')).not.toHaveClass(/\bactive\b/);

    expect(errors).toEqual([]);
  });

  test('Board menu Advanced section toggles controls in and out of tab order', async ({
    page,
  }) => {
    await gotoGame(page);
    await page.locator('#board_menu_pulldown').click();
    await expect(page.locator('#board_menu')).toHaveClass(/\bactive\b/);

    await page.locator('#advanced_criteria_toggle').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      'reset_criteria',
    );

    await page.locator('#advanced_criteria_toggle').click();
    await expect(page.locator('#advanced_criteria_section')).toHaveClass(
      /\bexpanded\b/,
    );
    await page.locator('#advanced_criteria_toggle').focus();
    const expandedTabs = await tabCollectIds(page, 5);
    expect(expandedTabs).toEqual([
      'multi_worker_hunt',
      'wr_bbbv',
      'bbbv_min',
      'bbbv_max',
      'difficulty_level_pair',
    ]);
  });

  test('Settings menu fold sections update tab order and persist preferences', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);

    await page.locator('label[for="light_color"]').click();
    await expect(page.locator('body')).toHaveClass(/\blight\b/);

    // Expand Hints and verify controls become tabbable.
    await page.locator('#hints_toggle').click();
    await expect(page.locator('#hints_section')).toHaveClass(/\bexpanded\b/);
    await page.locator('#hints_toggle').focus();
    const hintTabs = await tabCollectIds(page, 4);
    expect(hintTabs).toEqual([
      'enable_single_hint',
      'enable_inferences',
      'enable_probabilities',
      'enable_auto_flag',
    ]);

    // Theme persists across reload.
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/\blight\b/);
    expect(errors).toEqual([]);
  });

  test('overlays auto-pause active games, close each other, and obey Escape', async ({
    page,
  }) => {
    await gotoGame(page);
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Opening Help modal pauses the game; Escape closes and resumes.
    await page.keyboard.press('?');
    await expect(page.locator('#help_dialog')).toHaveAttribute('open', '');
    await expect(page.locator('body')).toHaveClass(/\bpaused\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#help_dialog')).not.toHaveAttribute('open', '');
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);

    // Opening Board menu pauses; opening Settings closes Board and keeps paused.
    await page.locator('#board_menu_pulldown').click();
    await expect(page.locator('#board_menu')).toHaveClass(/\bactive\b/);
    await expect(page.locator('body')).toHaveClass(/\bpaused\b/);
    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#settings_menu')).toHaveClass(/\bactive\b/);
    await expect(page.locator('#board_menu')).not.toHaveClass(/\bactive\b/);
    await expect(page.locator('body')).toHaveClass(/\bpaused\b/);

    // Pressing Escape closes Settings menu, restores focus, and resumes game.
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings_menu')).not.toHaveClass(/\bactive\b/);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      'settings_menu_pulldown',
    );
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);

    // Explicit header close buttons dismiss Board, Settings, and Share menus.
    await page.locator('#board_menu_pulldown').click();
    await expect(page.locator('#board_menu_close')).toBeVisible();
    await page.locator('#board_menu_close').click();
    await expect(page.locator('#board_menu')).not.toHaveClass(/\bactive\b/);

    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#settings_menu_close')).toBeVisible();
    await page.locator('#settings_menu_close').click();
    await expect(page.locator('#settings_menu')).not.toHaveClass(/\bactive\b/);

    await page.locator('#share_button').click();
    await expect(page.locator('#share_menu_close')).toBeVisible();
    await page.locator('#share_menu_close').click();
    await expect(page.locator('#share_menu')).not.toHaveClass(/\bactive\b/);
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);
  });

  test('Help popup and full help.html page render updated docs without errors', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await page.keyboard.press('F1');
    await expect(page.locator('#help_dialog')).toHaveAttribute('open', '');
    await expect(page.locator('#help_dialog')).toContainText('Quick Start');
    await expect(page.locator('#help_dialog')).toContainText('Shortcuts');
    await page.locator('#help_dialog a[href="./help.html"]').first().click();

    await expect(page).toHaveURL(/help\.html/);
    await expect(page.locator('body')).toContainText('Quick Glossary');
    await expect(page.locator('body')).toContainText('Chord Strategy');
    await expect(page.locator('body')).toContainText('Include related Mines');
    await expect(page.locator('body')).toContainText('Flag Level');
    await expect(
      page.locator('a.practice_link[href="./?practice=basic"]'),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
});
