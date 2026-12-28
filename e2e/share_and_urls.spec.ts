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

  test('Tournament mode (?m=t) locks assist controls, omits mid-game s=/t=, counts attempts, and restores on reset', async ({
    page,
    browserName,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Capture raw boardId before enabling Tournament mode so we can verify Builder lock too.
    const rawBoardId = new URL(page.url()).searchParams.get('b') ?? '';
    expect(rawBoardId).toBeTruthy();

    // Build a Tournament start link AND current-state link via the Share menu toggle.
    await page.locator('#share_button').click();
    await page.locator('label.switch[for="share_tournament_mode"]').click();
    await page.locator('#share_board_copy').click();
    if (browserName !== 'chromium') {
      expect(errors).toEqual([]);
      return;
    }
    const tourneyUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    const startToken = tourneyUrl.searchParams.get('b') ?? '';
    expect(startToken.startsWith('t1.')).toBe(true);
    expect(tourneyUrl.searchParams.get('m')).toBe('t');
    expect(tourneyUrl.searchParams.get('s')).toBeNull();
    expect(tourneyUrl.searchParams.get('t')).toBeNull();

    // Current state copy must also respect Tournament mode and mask b=/s=.
    await page.locator('#share_state_copy').click();
    await expect(page.locator('#share_state_copy')).toHaveText('Copied!');
    const tourneyStateUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    const stateToken = tourneyStateUrl.searchParams.get('b') ?? '';
    expect(stateToken.startsWith('t1.')).toBe(true);
    expect(tourneyStateUrl.searchParams.get('m')).toBe('t');
    expect(tourneyStateUrl.searchParams.get('s')).toBeNull();
    expect(tourneyStateUrl.searchParams.get('t')).toBeNull();

    // Changing &m=t -> &m=b must NOT open Board Builder or reveal the board.
    const builderAttemptUrl = new URL(tourneyUrl.href);
    builderAttemptUrl.searchParams.set('m', 'b');
    await gotoGame(
      page,
      `${builderAttemptUrl.pathname}${builderAttemptUrl.search}`,
    );
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('#builder_toast')).toContainText(
      /locked for Tournament mode/i,
    );

    // Tampering with the token checksum must be rejected.
    const tamperedToken =
      startToken.slice(0, -1) + (startToken.endsWith('A') ? 'B' : 'A');
    const tamperedUrl = new URL(tourneyUrl.href);
    tamperedUrl.searchParams.set('b', tamperedToken);
    await gotoGame(page, `${tamperedUrl.pathname}${tamperedUrl.search}`);
    await expect(page.locator('body')).not.toHaveClass(/\btournament-mode\b/);
    await expect(page.locator('#builder_toast')).toContainText(
      /Invalid or tampered Tournament link/i,
    );

    // Load the Tournament start link: badge visible, controls locked with tooltips.
    await gotoGame(page, `${tourneyUrl.pathname}${tourneyUrl.search}`);
    await expect(page.locator('body')).toHaveClass(/\btournament-mode\b/);
    await expect(page.locator('#tournament_badge')).toBeVisible();
    await expect(page.locator('#tournament_badge_text')).toHaveText(
      'Tournament',
    );
    await expect(page.locator('#pause_button')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(page.locator('#pause_button')).toHaveAttribute(
      'data-tooltip',
      /Tournament mode/i,
    );

    // Settings controls are disabled and unchecked in memory, with row tooltips.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#hints_toggle').click();
    await expect(page.locator('#enable_single_hint')).toBeDisabled();
    await expect(
      page.locator('.hint_row:has(#enable_single_hint)'),
    ).toHaveAttribute('data-tooltip', /Tournament mode/i);
    await expect(page.locator('#enable_inferences')).toBeDisabled();
    await expect(page.locator('#enable_probabilities')).toBeDisabled();
    await expect(page.locator('#enable_auto_flag')).toBeDisabled();
    await expect(page.locator('#heaven_fate')).toBeDisabled();
    await expect(page.locator('label[for="heaven_fate"]')).toHaveAttribute(
      'data-tooltip',
      /Tournament mode/i,
    );
    await page.locator('#play_style_toggle').click();
    await expect(page.locator('#allow_undo')).toBeDisabled();
    await expect(
      page.locator('.no_guess_row:has(#allow_undo)'),
    ).toHaveAttribute('data-tooltip', /Tournament mode/i);
    await page.locator('#emoji_toggle').click();
    await expect(page.locator('#enable_hint_face')).toBeDisabled();
    await page.keyboard.press('Escape');

    // First move increments attempt counter to #1 and keeps b= masked with no s=/t=.
    await startGameAt(page, 4, 4);
    await expect(page.locator('#tournament_badge_text')).toHaveText(
      'Tournament #1',
    );
    // Tournament mode hides remaining difficulty (no `rem / start` in status line).
    await expect(page.locator('#board_stats')).not.toContainText(' / ');
    await expect
      .poll(() => new URL(page.url()).searchParams.get('s'))
      .toBeNull();
    expect(new URL(page.url()).searchParams.get('t')).toBeNull();
    expect(new URL(page.url()).searchParams.get('m')).toBe('t');
    expect(new URL(page.url()).searchParams.get('b')).toBe(startToken);

    // Opening menus does NOT pause during Tournament mode, P is ignored, and
    // Open in Board Builder href does not leak the raw boardId.
    await page.keyboard.press('p');
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);
    await page.locator('#share_button').click();
    await expect(page.locator('body')).not.toHaveClass(/\bpaused\b/);
    await expect(page.locator('#share_state_copy')).toBeDisabled();
    await expect(page.locator('#share_view_copy')).toBeDisabled();
    await expect(page.locator('#share_tournament_mode')).toBeChecked();
    await expect(page.locator('#share_tournament_mode')).toBeDisabled();
    await expect(page.locator('#open_in_builder_link')).toHaveAttribute(
      'href',
      '#',
    );
    await page.keyboard.press('Escape');

    // Trying to open the raw boardId in Builder while attempt is unfinished is blocked.
    await gotoGame(page, `/?b=${encodeURIComponent(rawBoardId)}&m=b`);
    await expect(page.locator('body')).not.toHaveClass(/\bbuilder-mode\b/);
    await expect(page.locator('#builder_toast')).toContainText(
      /Finish this Tournament board before opening it in Board Builder/i,
    );

    // Reloading the Tournament URL and clicking again increments attempt to #2.
    await gotoGame(page, `${tourneyUrl.pathname}${tourneyUrl.search}`);
    await expect(page.locator('#tournament_badge_text')).toHaveText(
      'Tournament #1',
    );
    await startGameAt(page, 4, 4);
    await expect(page.locator('#tournament_badge_text')).toHaveText(
      'Tournament #2',
    );

    // Reset exits Tournament mode and restores user's saved preferences.
    await page.locator('#reset').click();
    await expect(page.locator('body')).not.toHaveClass(/\btournament-mode\b/);
    await expect(page.locator('#tournament_badge')).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]m=t/);
    await page.locator('#settings_menu_pulldown').click();
    await expect(page.locator('#enable_single_hint')).toBeEnabled();
    await expect(page.locator('#enable_single_hint')).toBeChecked();
    await expect(page.locator('#allow_undo')).toBeEnabled();
    await expect(page.locator('#allow_undo')).toBeChecked();
    await expect(page.locator('#enable_hint_face')).toBeEnabled();

    // Opening the Tournament Current state link resumes mid-game locked in Tournament mode.
    await gotoGame(
      page,
      `${tourneyStateUrl.pathname}${tourneyStateUrl.search}`,
    );
    await expect(page.locator('body')).toHaveClass(/\btournament-mode\b/);
    await expect(page.locator('body')).toHaveClass(/\bin_progress\b/);
    expect(new URL(page.url()).searchParams.get('b')).toBe(stateToken);
    expect(new URL(page.url()).searchParams.get('s')).toBeNull();
    expect(new URL(page.url()).searchParams.get('t')).toBeNull();
    expect(new URL(page.url()).searchParams.get('m')).toBe('t');

    expect(errors).toEqual([]);
  });

  test('Replay mode (?r=) records actions, plays read-only with Next/Back/Play/speed, and exits on Reset', async ({
    page,
    browserName,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);
    await startGameAt(page, 4, 4);

    // Exercise G auto-flag (must record FLAG so subsequent unflag/chord doesn't crash encodeReplay).
    await page.keyboard.press('g');
    const autoFlagged = page.locator('#minefield .cell.flagged');
    const autoFlagCount = await autoFlagged.count();
    if (autoFlagCount > 0) {
      await autoFlagged.first().click({button: 'right'});
      await expect(autoFlagged).toHaveCount(autoFlagCount - 1);
    }

    // Find a closed unflagged cell to flag and unflag so multiple action types are recorded.
    const closedCandidate = page
      .locator('#minefield .cell:not(.open):not(.flagged)')
      .first();
    const closedX = Number(await closedCandidate.getAttribute('x'));
    const closedY = Number(await closedCandidate.getAttribute('y'));
    const closedCell = cellAt(page, closedX, closedY);
    await closedCell.click({button: 'right'});
    await expect(closedCell).toHaveClass(/\bflagged\b/);
    await page.waitForTimeout(120);
    await closedCell.click({button: 'right'});
    await expect(closedCell).not.toHaveClass(/\bflagged\b/);

    const expectedTotal = 3 + autoFlagCount + (autoFlagCount > 0 ? 1 : 0);

    // Copy Replay link from Share menu.
    await page.locator('#share_button').click();
    await expect(page.locator('#share_replay_copy')).toBeEnabled();
    await page.locator('#share_replay_copy').click();
    await expect(page.locator('#share_replay_copy')).toHaveText('Copied!');
    if (browserName !== 'chromium') {
      expect(errors).toEqual([]);
      return;
    }

    const replayUrl = new URL(
      await page.evaluate(() => navigator.clipboard.readText()),
    );
    expect(replayUrl.searchParams.get('b')).toBeTruthy();
    expect(replayUrl.searchParams.get('r')).toBeTruthy();
    expect(replayUrl.searchParams.get('s')).toBeNull();

    // Open Replay URL: board starts at step 0, read-only with Replay tooltip.
    await gotoGame(page, `${replayUrl.pathname}${replayUrl.search}`);
    await expect(page.locator('body')).toHaveClass(/\breplay-mode\b/);
    await expect(page.locator('#auto_play_bar')).toBeVisible();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay 0/${expectedTotal}`,
    );
    await expect(page.locator('#auto_play_prev')).toBeDisabled();
    await expect(page.locator('#auto_play_next')).toHaveText('Next');
    await expect(cellAt(page, 4, 4)).toHaveAttribute(
      'data-tooltip',
      /Replay mode.*Reset/i,
    );

    // Direct cell click must not mutate the board in Replay mode.
    await cellAt(page, 4, 4).click();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay 0/${expectedTotal}`,
    );
    await expect(cellAt(page, 4, 4)).not.toHaveClass(/\bopen\b/);

    // Step forward (0 -> 1 -> 2) and backward (2 -> 1 -> 0).
    await page.locator('#auto_play_next').click();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay 1/${expectedTotal}`,
    );
    await expect(cellAt(page, 4, 4)).toHaveClass(/\bopen\b/);
    await page.locator('#auto_play_next').click();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay 2/${expectedTotal}`,
    );
    await page.locator('#auto_play_prev').click();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay 1/${expectedTotal}`,
    );
    await page.locator('#auto_play_prev').click();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay 0/${expectedTotal}`,
    );

    // Play at faster speed to completion.
    await page.locator('#auto_play_faster').click();
    await expect(page.locator('#auto_play_speed_reset')).toHaveText('2x');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#replay_progress')).toContainText(
      `Replay ${expectedTotal}/${expectedTotal}`,
    );

    // Reset exits Replay mode and strips r= from URL.
    await page.locator('#reset').click();
    await expect(page.locator('body')).not.toHaveClass(/\breplay-mode\b/);
    await expect(page).not.toHaveURL(/[?&]r=/);
    await expect(cellAt(page, 4, 4)).not.toHaveAttribute('data-tooltip');

    expect(errors).toEqual([]);
  });

  test('recovers cleanly from corrupt localStorage settings, rejected clipboard, and corrupt t= on popstate', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    await page.addInitScript(() => {
      try {
        localStorage.setItem('settings', '{bad-json');
      } catch {
        // Ignore if unavailable.
      }
    });
    await gotoGame(page);
    await startGameAt(page, 4, 4);

    // Reject clipboard.writeText and verify the Share button reports Error instead of Copied!.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error('permission denied')),
        },
      });
    });
    await page.locator('#share_button').click();
    await page.locator('#share_board_copy').click();
    await expect(page.locator('#share_board_copy')).toHaveText('Error');
    await page.keyboard.press('Escape');

    // Push a second entry with corrupt t=, then go back so popstate decodes it safely.
    await expect(page).toHaveURL(/[?&]b=/);
    const validUrl = page.url();
    await page.evaluate(href => {
      const corrupt = new URL(href);
      corrupt.searchParams.set('t', '!!!invalid!!!');
      history.replaceState(history.state, '', corrupt.toString());
      history.pushState({}, '', href);
    }, validUrl);
    await page.goBack();
    await expect(page.locator('#minefield .cell.open').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
    const unexpected = consoleErrors.filter(
      msg =>
        !msg.includes('Failed to read saved settings') &&
        !msg.includes('Failed to copy share link') &&
        !msg.includes('Failed to decode timing from URL'),
    );
    expect(unexpected).toEqual([]);
  });

  test('Undo after starting a second same-size game preserves the second game boardId', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    await selectBeginnerPreset(page);

    // Game 1: start and play one flag so CachedDecoder caches game 1.
    await startGameAt(page, 4, 4);
    await expect(page).toHaveURL(/[?&]b=/);
    const b1 = new URL(page.url()).searchParams.get('b');
    expect(b1).toBeTruthy();

    // Game 2: reset (same 9x9 dimensions), start, flag a closed cell, then Undo.
    await page.locator('#reset').click();
    await startGameAt(page, 4, 4);
    await expect(page).toHaveURL(/[?&]b=/);
    const b2 = new URL(page.url()).searchParams.get('b');
    expect(b2).toBeTruthy();
    expect(b2).not.toBe(b1);

    const closed = page.locator('#minefield .cell:not(.open)').first();
    await closed.click({button: 'right'});
    await expect(closed).toHaveClass(/\bflagged\b/);
    await page.waitForTimeout(150);

    await page.goBack();
    await expect(page).toHaveURL(/[?&]b=/);
    expect(new URL(page.url()).searchParams.get('b')).toBe(b2);
    expect(errors).toEqual([]);
  });
});
