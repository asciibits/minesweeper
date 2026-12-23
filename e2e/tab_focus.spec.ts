import {expect, Page, test} from '@playwright/test';
import {
  gotoGame,
  selectBeginnerPreset,
  startGameAt,
  trackPageErrors,
} from './helpers';

/**
 * Returns whether the currently focused element (or its parent wrapper ::after)
 * renders a visible outline.
 */
async function hasVisibleFocusIndicator(page: Page): Promise<{
  id: string;
  hasIndicator: boolean;
  detail: string;
}> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) {
      return {id: '', hasIndicator: false, detail: 'no activeElement'};
    }
    const cs = getComputedStyle(el);
    const elOutline =
      cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
    const elShadow = cs.boxShadow !== 'none' && cs.boxShadow !== '';

    const parent = el.parentElement;
    let wrapperOutline = false;
    let wrapperAfter = false;
    if (parent) {
      const pcs = getComputedStyle(parent);
      wrapperOutline =
        pcs.outlineStyle !== 'none' && parseFloat(pcs.outlineWidth) > 0;
      const pacs = getComputedStyle(parent, '::after');
      wrapperAfter =
        pacs.content !== 'none' &&
        pacs.content !== '' &&
        ((pacs.borderTopStyle !== 'none' &&
          parseFloat(pacs.borderTopWidth) > 0) ||
          (pacs.outlineStyle !== 'none' && parseFloat(pacs.outlineWidth) > 0));
    }
    const hasIndicator =
      elOutline || elShadow || wrapperOutline || wrapperAfter;
    return {
      id: el.id || el.className,
      hasIndicator,
      detail: `el.outline="${cs.outline}" el.shadow="${cs.boxShadow}" parentOutline=${wrapperOutline} parentAfter=${wrapperAfter}`,
    };
  });
}

test.describe('Keyboard Tab & menu close focus indicators', () => {
  test('tabs through top-level buttons and active cell with visible focus indicators', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Enter keyboard navigation on #board_menu_pulldown via Tab from the end
    // (using focus() then pressing Tab triggers :focus-visible on every button).
    await page.locator('#board_menu_pulldown').focus();
    const expectedIds = [
      'board_menu_pulldown',
      'practice_toggle_button',
      'pause_button',
      'share_button',
      'help_button',
      'settings_menu_pulldown',
      'reset',
      'builder_toggle_btn',
    ];

    for (let i = 1; i < expectedIds.length; i++) {
      await page.keyboard.press('Tab');
      const info = await hasVisibleFocusIndicator(page);
      expect(info.id).toBe(expectedIds[i]);
      expect(info.hasIndicator, `${expectedIds[i]}: ${info.detail}`).toBe(true);
    }

    // One more Tab moves into the currently active cell in #minefield.
    await page.keyboard.press('Tab');
    const cellInfo = await hasVisibleFocusIndicator(page);
    const isCell = await page.evaluate(
      () => document.activeElement?.classList.contains('cell') ?? false,
    );
    expect(isCell).toBe(true);
    expect(cellInfo.hasIndicator, `active cell: ${cellInfo.detail}`).toBe(true);

    // Shift+Tab back to #board_menu_pulldown to verify its :focus-visible ring too.
    for (let i = 0; i < expectedIds.length; i++) {
      await page.keyboard.press('Shift+Tab');
    }
    const boardInfo = await hasVisibleFocusIndicator(page);
    expect(boardInfo.id).toBe('board_menu_pulldown');
    expect(
      boardInfo.hasIndicator,
      `board_menu_pulldown: ${boardInfo.detail}`,
    ).toBe(true);

    expect(errors).toEqual([]);
  });

  for (const menu of [
    {
      name: 'Board',
      trigger: 'board_menu_pulldown',
      container: 'board_menu',
      close: 'board_menu_close',
      firstItem: 'expert_preset',
    },
    {
      name: 'Settings',
      trigger: 'settings_menu_pulldown',
      container: 'settings_menu',
      close: 'settings_menu_close',
      firstItem: 'system_color',
    },
  ]) {
    test(`${menu.name} menu: Space/Enter focuses X with indicator, Tab hits first item, Escape & X restore trigger focus`, async ({
      page,
    }) => {
      const errors = trackPageErrors(page);
      await gotoGame(page);

      // Activate with Space -> X gets focus with visible indicator.
      await page.locator(`#${menu.trigger}`).focus();
      await page.keyboard.press('Space');
      await expect(page.locator(`#${menu.container}`)).toHaveClass(
        /\bactive\b/,
      );
      let info = await hasVisibleFocusIndicator(page);
      expect(info.id).toBe(menu.close);
      expect(info.hasIndicator, `${menu.close}: ${info.detail}`).toBe(true);

      // Tab from X focuses the top item inside the menu.
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        menu.firstItem,
      );

      // Escape dismisses and returns focus to the activation button.
      await page.keyboard.press('Escape');
      await expect(page.locator(`#${menu.container}`)).not.toHaveClass(
        /\bactive\b/,
      );
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        menu.trigger,
      );

      // Activate again with Enter -> X gets focus with visible indicator.
      await page.keyboard.press('Enter');
      await expect(page.locator(`#${menu.container}`)).toHaveClass(
        /\bactive\b/,
      );
      info = await hasVisibleFocusIndicator(page);
      expect(info.id).toBe(menu.close);
      expect(info.hasIndicator, `${menu.close}: ${info.detail}`).toBe(true);

      // Activating X dismisses and returns focus to the activation button.
      await page.keyboard.press('Enter');
      await expect(page.locator(`#${menu.container}`)).not.toHaveClass(
        /\bactive\b/,
      );
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        menu.trigger,
      );

      // Re-open with Enter, then Shift+Tab from X -> closes menu and moves focus
      // to the element before the menu activation button (never the board).
      await page.keyboard.press('Enter');
      await expect(page.locator(`#${menu.container}`)).toHaveClass(
        /\bactive\b/,
      );
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator(`#${menu.container}`)).not.toHaveClass(
        /\bactive\b/,
      );
      const prevId = await page.evaluate(
        () => document.activeElement?.id ?? '',
      );
      const inMinefield = await page.evaluate(
        () => document.activeElement?.classList.contains('cell') ?? false,
      );
      if (menu.container === 'settings_menu') {
        expect(prevId).toBe('help_button');
      } else {
        expect(inMinefield).toBe(false);
      }

      expect(errors).toEqual([]);
    });
  }

  test('hides #practice_toggle_button in Practice Mode and keeps Tab order consistent', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);

    await expect(page.locator('#practice_toggle_button')).toBeVisible();
    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_toggle_button')).toBeHidden();
    await expect(page.locator('#practice_mode_badge')).toBeVisible();

    // Tab from Board Menu skips hidden #practice_toggle_button and lands on #practice_mode_badge.
    await page.locator('#board_menu_pulldown').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      'practice_mode_badge',
    );

    // Exiting Practice Mode restores #practice_toggle_button in the Tab order.
    await page.locator('#practice_mode_badge').click();
    await page.locator('#practice_exit').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_toggle_button')).toBeVisible();

    await page.locator('#board_menu_pulldown').focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(
      'practice_toggle_button',
    );

    expect(errors).toEqual([]);
  });
});
