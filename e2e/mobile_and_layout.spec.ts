import {expect, test} from '@playwright/test';
import {
  cellAt,
  gotoGame,
  selectBeginnerPreset,
  startGameAt,
  trackPageErrors,
} from './helpers';

test.describe('Mobile touch bar, over-scroll & layout', () => {
  test('auto-enables mobile bar on touch viewport, toggles flag mode and zooms', async ({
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
    await gotoGame(page);

    await expect(page.locator('body')).toHaveClass(/\bmobile_controls\b/);
    await expect(page.locator('#mobile_controls_bar')).toBeVisible();

    // Zoom and Over-scroll live under Settings -> Mobile / Touch Controls.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();

    const zoomBefore = await page
      .locator('#minefield')
      .evaluate(el =>
        Number(getComputedStyle(el).getPropertyValue('--board-zoom') || '1'),
      );
    await page.locator('#mobile_zoom_in').click();
    const zoomAfter = await page
      .locator('#minefield')
      .evaluate(el =>
        Number(getComputedStyle(el).getPropertyValue('--board-zoom') || '1'),
      );
    expect(zoomAfter).toBeGreaterThan(zoomBefore);

    // Enable over-scroll and verify even a Beginner board allows scrolling.
    await page.locator('label[for="over_scroll"].switch').click();
    await page.keyboard.press('Escape');
    await selectBeginnerPreset(page);

    const scrollMetrics = await page
      .locator('.minefield_scroll')
      .evaluate(el => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
    expect(scrollMetrics.scrollWidth).toBeGreaterThan(
      scrollMetrics.clientWidth,
    );
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(
      scrollMetrics.clientHeight,
    );

    // Also verify over-scroll stays active in Practice Mode on mobile.
    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_mode_badge')).toBeVisible();
    const practiceScroll = await page
      .locator('.minefield_scroll')
      .evaluate(el => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
    expect(practiceScroll.scrollHeight).toBeGreaterThan(
      practiceScroll.clientHeight,
    );

    expect(errors).toEqual([]);
    await context.close();
  });

  test('has no horizontal overflow and a single centered Practice badge on desktop', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    await expect(page.locator('#practice_mode_badge')).toBeHidden();

    await page.locator('#practice_toggle_button').click();
    await expect(page.locator('body')).toHaveClass(/\bpractice-mode\b/);
    await expect(page.locator('#practice_mode_badge')).toHaveCount(1);
    await expect(page.locator('#practice_mode_badge')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('shows mobile Undo button only when Touch + Back-button undo are enabled and keeps Flag at the edge', async ({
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
    await gotoGame(page);
    await selectBeginnerPreset(page);

    // Visible with default Back-button undo enabled, disabled before first move.
    await expect(page.locator('#mobile_undo')).toBeVisible();
    await expect(page.locator('#mobile_undo')).toBeDisabled();

    // Flag button stays closest to the outer edge on Right (default) and Left.
    const flagRightBox = await page.locator('#mobile_flag_mode').boundingBox();
    const undoRightBox = await page.locator('#mobile_undo').boundingBox();
    expect(flagRightBox!.x).toBeGreaterThan(undoRightBox!.x);

    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    await page.locator('label[for="mobile_side_left"]').click();
    await page.keyboard.press('Escape');
    const flagLeftBox = await page.locator('#mobile_flag_mode').boundingBox();
    const undoLeftBox = await page.locator('#mobile_undo').boundingBox();
    expect(flagLeftBox!.x).toBeLessThan(undoLeftBox!.x);

    // Starting a game enables Undo; clicking it undoes back to unstarted board.
    await startGameAt(page, 4, 4);
    await expect(page.locator('#mobile_undo')).toBeEnabled();
    await page.locator('#mobile_undo').click();
    await expect(page.locator('body')).not.toHaveClass(/\bin_progress\b/);
    await expect(page.locator('#mobile_undo')).toBeDisabled();

    // Disabling Back-button undo hides the Undo button.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#play_style_toggle').click();
    await page.locator('label[for="allow_undo"].switch').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#mobile_undo')).toBeHidden();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('desktop Touch Controls disables Open on press and makes mouse clicks match touch', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 1280, height: 800});
    await gotoGame(page);
    await selectBeginnerPreset(page);

    // Enable Touch Controls in Settings and verify Open on press is disabled
    // while keeping its checked state intact.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#play_style_toggle').click();
    await expect(page.locator('#open_on_press')).toBeEnabled();
    await expect(page.locator('#open_on_press')).toBeChecked();

    await page.locator('#touch_controls_toggle').click();
    await page.locator('label[for="mobile_controls"].switch').click();
    await expect(page.locator('body')).toHaveClass(/\bmobile_controls\b/);
    await expect(page.locator('#open_on_press')).toBeDisabled();
    await expect(page.locator('#open_on_press')).toBeChecked();
    await page.keyboard.press('Escape');

    // Start game with a normal short click (even with Flag mode off).
    await startGameAt(page, 4, 4);

    // Pick two unopened cells by coordinates so class changes don't shift nth().
    const unopenedCoords = await page
      .locator('#minefield .cell:not(.open)')
      .evaluateAll(els =>
        els.slice(0, 2).map(el => ({
          x: Number(el.getAttribute('x')),
          y: Number(el.getAttribute('y')),
        })),
      );
    const first = cellAt(page, unopenedCoords[0].x, unopenedCoords[0].y);
    const second = cellAt(page, unopenedCoords[1].x, unopenedCoords[1].y);
    const firstBox = (await first.boundingBox())!;
    const secondBox = (await second.boundingBox())!;

    // Long-press (>300ms default) in Normal mode flags without unflagging on release.
    await page.mouse.move(
      firstBox.x + firstBox.width / 2,
      firstBox.y + firstBox.height / 2,
    );
    await page.mouse.down();
    await page.waitForTimeout(400);
    await expect(first).toHaveClass(/\bflagged\b/);
    await page.mouse.up();
    await expect(first).toHaveClass(/\bflagged\b/);

    // Moving off the cell before the long-press delay cancels the timer.
    await page.mouse.move(
      secondBox.x + secondBox.width / 2,
      secondBox.y + secondBox.height / 2,
    );
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.move(10, 10);
    await page.waitForTimeout(350);
    await page.mouse.up();
    await expect(second).not.toHaveClass(/\bflagged\b/);

    // Flag mode: short click toggles flag on unopened cell.
    await page.locator('#mobile_flag_mode').click();
    await expect(page.locator('#mobile_flag_mode')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await second.click();
    await expect(second).toHaveClass(/\bflagged\b/);
    await second.click();
    await expect(second).not.toHaveClass(/\bflagged\b/);

    // Disabling Touch Controls re-enables Open on press and keeps it checked.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('label[for="mobile_controls"].switch').click();
    await expect(page.locator('body')).not.toHaveClass(/\bmobile_controls\b/);
    await expect(page.locator('#open_on_press')).toBeEnabled();
    await expect(page.locator('#open_on_press')).toBeChecked();
    expect(errors).toEqual([]);
  });

  test('overscroll preserves horizontal scroll on zoom and undo', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 390, height: 844});
    await gotoGame(page);

    // Enable mobile controls and overscroll via Settings.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    const mobileToggle = page.locator('#mobile_controls');
    if (!(await mobileToggle.isChecked())) {
      await page.locator('label[for="mobile_controls"].switch').click();
    }
    const overScrollToggle = page.locator('#over_scroll');
    if (!(await overScrollToggle.isChecked())) {
      await page.locator('label[for="over_scroll"].switch').click();
    }
    await page.keyboard.press('Escape');

    // Start an Expert game and pan right into the board.
    await startGameAt(page, 2, 2);
    const beforeZoom = await page.evaluate(() => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      const board = document.getElementById('minefield') as HTMLElement;
      sc.scrollLeft += 120;
      const scRect = sc.getBoundingClientRect();
      const boardRect = board.getBoundingClientRect();
      const centerX = scRect.left + sc.clientWidth / 2;
      const centerY = scRect.top + sc.clientHeight / 2;
      return {
        scrollLeft: sc.scrollLeft,
        centerX,
        centerY,
        fracX: (centerX - boardRect.left) / boardRect.width,
        fracY: (centerY - boardRect.top) / boardRect.height,
      };
    });
    expect(beforeZoom.scrollLeft).toBeGreaterThan(100);

    // Changing zoom keeps the viewport center anchored on the same board point
    // and must not jump scrollLeft by ~availW/2 (the old oldPadLeft=0 bug).
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#mobile_zoom_in').click();
    const afterZoom = await page.evaluate(({fracX, fracY}) => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      const board = document.getElementById('minefield') as HTMLElement;
      const scRect = sc.getBoundingClientRect();
      const boardRect = board.getBoundingClientRect();
      const centerX = scRect.left + sc.clientWidth / 2;
      const centerY = scRect.top + sc.clientHeight / 2;
      return {
        scrollLeft: sc.scrollLeft,
        driftX: boardRect.left + fracX * boardRect.width - centerX,
        driftY: boardRect.top + fracY * boardRect.height - centerY,
      };
    }, beforeZoom);
    expect(Math.abs(afterZoom.driftX)).toBeLessThan(2);
    expect(Math.abs(afterZoom.driftY)).toBeLessThan(2);
    expect(Math.abs(afterZoom.scrollLeft - beforeZoom.scrollLeft)).toBeLessThan(
      60,
    );
    await page.keyboard.press('Escape');

    // Clicking Undo must preserve scrollLeft instead of resetting to the left edge.
    await page.locator('#mobile_undo').click();
    await page.waitForTimeout(200);
    const afterUndo = await page.evaluate(
      () =>
        (document.querySelector('.minefield_scroll') as HTMLElement).scrollLeft,
    );
    expect(Math.abs(afterUndo - afterZoom.scrollLeft)).toBeLessThan(15);

    expect(errors).toEqual([]);
  });

  test('pinch zoom keeps the board point under the midpoint fixed', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 390, height: 844});
    await gotoGame(page);

    // Enable mobile controls and overscroll so midpoint stays unclamped in all directions.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    const mobileToggle = page.locator('#mobile_controls');
    if (!(await mobileToggle.isChecked())) {
      await page.locator('label[for="mobile_controls"].switch').click();
    }
    const overScrollToggle = page.locator('#over_scroll');
    if (!(await overScrollToggle.isChecked())) {
      await page.locator('label[for="over_scroll"].switch').click();
    }
    await page.keyboard.press('Escape');

    await startGameAt(page, 2, 2);

    const result = await page.evaluate(() => {
      const board = document.getElementById('minefield') as HTMLElement;
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      sc.scrollLeft += 140;
      sc.scrollTop += 60;

      const makeTouch = (id: number, x: number, y: number) =>
        new Touch({
          identifier: id,
          target: board,
          clientX: x,
          clientY: y,
          screenX: x,
          screenY: y,
          pageX: x,
          pageY: y,
        });

      const dispatchPinch = (
        type: 'touchstart' | 'touchmove' | 'touchend',
        t1: Touch | null,
        t2: Touch | null,
      ) => {
        const touches = [t1, t2].filter((t): t is Touch => t !== null);
        board.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches,
            targetTouches: touches,
            changedTouches: touches,
          }),
        );
      };

      // Off-center start midpoint (260, 260), initial finger separation 80px.
      const startMidX = 260;
      const startMidY = 260;
      const startRect = board.getBoundingClientRect();
      const fracX = (startMidX - startRect.left) / startRect.width;
      const fracY = (startMidY - startRect.top) / startRect.height;

      dispatchPinch(
        'touchstart',
        makeTouch(1, startMidX - 40, startMidY),
        makeTouch(2, startMidX + 40, startMidY),
      );

      // Pinch outward (1.5x zoom) while shifting midpoint by (-20, +15).
      const midInX = startMidX - 20;
      const midInY = startMidY + 15;
      dispatchPinch(
        'touchmove',
        makeTouch(1, midInX - 60, midInY),
        makeTouch(2, midInX + 60, midInY),
      );
      const rectIn = board.getBoundingClientRect();
      const zoomIn = Number(
        getComputedStyle(board).getPropertyValue('--board-zoom') || '1',
      );
      const driftInX = rectIn.left + fracX * rectIn.width - midInX;
      const driftInY = rectIn.top + fracY * rectIn.height - midInY;

      // Pinch inward (0.8x zoom) while shifting midpoint back toward (250, 250).
      const midOutX = 250;
      const midOutY = 250;
      dispatchPinch(
        'touchmove',
        makeTouch(1, midOutX - 32, midOutY),
        makeTouch(2, midOutX + 32, midOutY),
      );
      const rectOut = board.getBoundingClientRect();
      const zoomOut = Number(
        getComputedStyle(board).getPropertyValue('--board-zoom') || '1',
      );
      const driftOutX = rectOut.left + fracX * rectOut.width - midOutX;
      const driftOutY = rectOut.top + fracY * rectOut.height - midOutY;

      dispatchPinch('touchend', null, null);
      return {zoomIn, driftInX, driftInY, zoomOut, driftOutX, driftOutY};
    });

    expect(result.zoomIn).toBeCloseTo(1.5, 2);
    expect(Math.abs(result.driftInX)).toBeLessThan(2);
    expect(Math.abs(result.driftInY)).toBeLessThan(2);
    expect(result.zoomOut).toBeCloseTo(0.8, 2);
    expect(Math.abs(result.driftOutX)).toBeLessThan(2);
    expect(Math.abs(result.driftOutY)).toBeLessThan(2);
    expect(errors).toEqual([]);
  });

  test('mobile Replay hides touch toolbar, stays single-line, and recenters off-screen cells', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 390, height: 844});
    await gotoGame(page);

    // Start an Expert game at (2, 2) and flag a far-right cell so Replay spans the board.
    await startGameAt(page, 2, 2);
    await page.evaluate(() => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      sc.scrollLeft = sc.scrollWidth;
    });
    const farCell = cellAt(page, 28, 12);
    await farCell.click({button: 'right'});
    await expect(farCell).toHaveClass(/\bflagged\b/);

    // Copy Replay link from Share menu.
    await page.locator('#share_button').click();
    await expect(page.locator('#share_replay_copy')).toBeEnabled();
    await page.locator('#share_replay_copy').click();
    await expect(page.locator('#share_replay_copy')).toHaveText('Copied!');
    const replayHref = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    const replayUrl = new URL(replayHref);

    // Open Replay on mobile with Touch Controls enabled.
    await gotoGame(page, `${replayUrl.pathname}${replayUrl.search}`);
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    const mobileToggle = page.locator('#mobile_controls');
    if (!(await mobileToggle.isChecked())) {
      await page.locator('label[for="mobile_controls"].switch').click();
    }
    await page.keyboard.press('Escape');

    await expect(page.locator('body')).toHaveClass(/\breplay-mode\b/);
    await expect(page.locator('#mobile_controls_bar')).toBeHidden();
    await expect(page.locator('#auto_play_bar')).toBeVisible();

    const replayLayout = await page.evaluate(() => {
      const bar = document.getElementById('auto_play_bar') as HTMLElement;
      const barRect = bar.getBoundingClientRect();
      const children = Array.from(bar.children) as HTMLElement[];
      const centers = children
        .filter(el => el.getBoundingClientRect().height > 0)
        .map(el => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        });
      const controls = Array.from(
        bar.querySelectorAll('button, select'),
      ).filter(el => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.width > 0;
      }) as HTMLElement[];
      const controlHeights = controls.map(
        el => el.getBoundingClientRect().height,
      );
      const controlCenters = controls.map(el => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      });
      const prefixStyle = getComputedStyle(
        document.querySelector('.replay_progress_prefix') as HTMLElement,
      );
      const timeStyle = getComputedStyle(
        document.querySelector('.replay_progress_time') as HTMLElement,
      );
      return {
        barHeight: barRect.height,
        barBottomOffset: window.innerHeight - barRect.bottom,
        barRight: barRect.right,
        viewportWidth: window.innerWidth,
        maxCenterSpread: Math.max(...centers) - Math.min(...centers),
        controlHeightSpread:
          Math.max(...controlHeights) - Math.min(...controlHeights),
        controlCenterSpread:
          Math.max(...controlCenters) - Math.min(...controlCenters),
        prefixDisplay: prefixStyle.display,
        timeDisplay: timeStyle.display,
      };
    });
    expect(replayLayout.maxCenterSpread).toBeLessThan(1.5);
    expect(replayLayout.controlHeightSpread).toBeLessThan(0.5);
    expect(replayLayout.controlCenterSpread).toBeLessThan(1);
    expect(Math.abs(replayLayout.barHeight - 39.2)).toBeLessThan(1);
    expect(Math.abs(replayLayout.barBottomOffset - 10.4)).toBeLessThan(1);
    expect(replayLayout.barRight).toBeLessThanOrEqual(
      replayLayout.viewportWidth,
    );
    expect(replayLayout.prefixDisplay).toBe('none');
    expect(replayLayout.timeDisplay).toBe('none');

    // Pan far away so (2, 2) is off-screen, then step Next and verify recentering above toolbar.
    await page.evaluate(() => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      sc.scrollLeft = sc.scrollWidth;
      sc.scrollTop = sc.scrollHeight;
    });
    await page.locator('#auto_play_next').click();
    await page.waitForTimeout(250);
    const startCellVis = await page.evaluate(() => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      const bar = document.getElementById('auto_play_bar') as HTMLElement;
      const cell = document.querySelector(
        '#minefield .cell[x="2"][y="2"]',
      ) as HTMLElement;
      const scRect = sc.getBoundingClientRect();
      const barRect = bar.getBoundingClientRect();
      const cellRect = cell.getBoundingClientRect();
      return {
        leftOk: cellRect.left >= scRect.left - 1,
        rightOk: cellRect.right <= scRect.left + sc.clientWidth + 1,
        topOk: cellRect.top >= scRect.top - 1,
        bottomOk: cellRect.bottom <= barRect.top + 1,
      };
    });
    expect(startCellVis).toEqual({
      leftOk: true,
      rightOk: true,
      topOk: true,
      bottomOk: true,
    });

    // Next step jumps to the far-right flagged cell (28, 12) and recenters it too.
    await page.locator('#auto_play_next').click();
    await page.waitForTimeout(250);
    const farCellVis = await page.evaluate(() => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      const bar = document.getElementById('auto_play_bar') as HTMLElement;
      const cell = document.querySelector(
        '#minefield .cell[x="28"][y="12"]',
      ) as HTMLElement;
      const scRect = sc.getBoundingClientRect();
      const barRect = bar.getBoundingClientRect();
      const cellRect = cell.getBoundingClientRect();
      return {
        leftOk: cellRect.left >= scRect.left - 1,
        rightOk: cellRect.right <= scRect.left + sc.clientWidth + 1,
        topOk: cellRect.top >= scRect.top - 1,
        bottomOk: cellRect.bottom <= barRect.top + 1,
      };
    });
    expect(farCellVis).toEqual({
      leftOk: true,
      rightOk: true,
      topOk: true,
      bottomOk: true,
    });

    expect(errors).toEqual([]);
  });

  test('mobile Auto Play toolbar stays single-line while stopped and running', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 390, height: 844});
    await gotoGame(page);

    // Enable mobile controls and Auto Play with a slow delay so running state stays visible.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    const mobileToggle = page.locator('#mobile_controls');
    if (!(await mobileToggle.isChecked())) {
      await page.locator('label[for="mobile_controls"].switch').click();
    }
    await page.locator('#auto_play_toggle').click();
    await page.locator('label[for="enable_auto_play"].switch').click();
    await page.locator('#auto_play_delay_ms').fill('1500');
    await page.keyboard.press('Escape');

    // Select Intermediate so Auto Play has multiple moves.
    await page.locator('#board_menu_pulldown').click();
    await page.locator('#intermediate_preset').click();
    await page.keyboard.press('Escape');
    await startGameAt(page, 8, 8);

    const measureBar = () =>
      page.evaluate(() => {
        const bar = document.getElementById('auto_play_bar') as HTMLElement;
        const touch = document.getElementById(
          'mobile_controls_bar',
        ) as HTMLElement;
        const barRect = bar.getBoundingClientRect();
        const touchRect = touch.getBoundingClientRect();
        const children = Array.from(bar.children) as HTMLElement[];
        const centers = children
          .filter(el => el.getBoundingClientRect().height > 0)
          .map(el => {
            const r = el.getBoundingClientRect();
            return r.top + r.height / 2;
          });
        const controls = Array.from(
          bar.querySelectorAll('button, select'),
        ).filter(el => {
          const r = el.getBoundingClientRect();
          return r.height > 0 && r.width > 0;
        }) as HTMLElement[];
        const controlHeights = controls.map(
          el => el.getBoundingClientRect().height,
        );
        const touchControls = Array.from(
          touch.querySelectorAll('button'),
        ).filter(el => {
          const r = el.getBoundingClientRect();
          return r.height > 0 && r.width > 0;
        }) as HTMLElement[];
        const touchControlHeights = touchControls.map(
          el => el.getBoundingClientRect().height,
        );
        return {
          barHeight: barRect.height,
          barWidth: barRect.width,
          touchHeight: touchRect.height,
          touchBottomOffset: window.innerHeight - touchRect.bottom,
          stackGap: touchRect.top - barRect.bottom,
          maxCenterSpread: Math.max(...centers) - Math.min(...centers),
          controlHeightSpread:
            Math.max(...controlHeights) - Math.min(...controlHeights),
          touchControlHeightSpread:
            Math.max(...touchControlHeights) - Math.min(...touchControlHeights),
        };
      });

    await expect(page.locator('#auto_play_bar')).toBeVisible();
    const stoppedLayout = await measureBar();
    expect(stoppedLayout.maxCenterSpread).toBeLessThan(1.5);
    expect(stoppedLayout.controlHeightSpread).toBeLessThan(0.5);
    expect(stoppedLayout.touchControlHeightSpread).toBeLessThan(0.5);
    expect(
      Math.abs(stoppedLayout.barHeight - stoppedLayout.touchHeight),
    ).toBeLessThan(0.5);
    expect(Math.abs(stoppedLayout.barHeight - 39.2)).toBeLessThan(1);
    expect(Math.abs(stoppedLayout.touchBottomOffset - 10.4)).toBeLessThan(1);
    expect(Math.abs(stoppedLayout.stackGap - 8)).toBeLessThan(1);

    await page.locator('#auto_play_level').selectOption('8');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed')).toBeVisible();
    const runningLayout = await measureBar();
    expect(runningLayout.maxCenterSpread).toBeLessThan(1.5);
    expect(runningLayout.controlHeightSpread).toBeLessThan(0.5);
    expect(
      Math.abs(runningLayout.barHeight - runningLayout.touchHeight),
    ).toBeLessThan(0.5);
    expect(Math.abs(runningLayout.stackGap - 8)).toBeLessThan(1);

    // Stop cleanly before ending test.
    await page.locator('#auto_play_until').click();
    expect(errors).toEqual([]);
  });

  test('static Fate SVG fallback wins over hint classes when animations are off', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await gotoGame(page);
    const result = await page.evaluate(() => {
      const reset = document.getElementById('reset') as HTMLElement;
      reset.classList.remove('lottie-active');
      document.body.classList.add('in_progress', 'hell-mode', 'hard');
      const hellBg = getComputedStyle(reset).backgroundImage;
      document.body.classList.remove('hell-mode', 'hard');
      document.body.classList.add('heaven-mode', 'guess-unlikely');
      const heavenBg = getComputedStyle(reset).backgroundImage;
      document.body.classList.remove(
        'in_progress',
        'heaven-mode',
        'guess-unlikely',
      );
      return {hellBg, heavenBg};
    });
    expect(result.hellBg).toContain('imp_smile.svg');
    expect(result.heavenBg).toContain('halo.svg');
    expect(errors).toEqual([]);
  });

  test('narrow 360px phone keeps running Auto Play single-line and bottom row clears touch bar', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 360, height: 800});
    await gotoGame(page);

    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    const mobileToggle = page.locator('#mobile_controls');
    if (!(await mobileToggle.isChecked())) {
      await page.locator('label[for="mobile_controls"].switch').click();
    }
    await page.locator('#auto_play_toggle').click();
    await page.locator('label[for="enable_auto_play"].switch').click();
    await page.locator('#auto_play_delay_ms').fill('1500');
    await page.keyboard.press('Escape');

    await page.locator('#board_menu_pulldown').click();
    await page.locator('#intermediate_preset').click();
    await page.keyboard.press('Escape');
    await startGameAt(page, 8, 8);

    await page.locator('#auto_play_level').selectOption('8');
    await page.locator('#auto_play_until').click();
    await expect(page.locator('#auto_play_speed')).toBeVisible();

    const layout = await page.evaluate(() => {
      const bar = document.getElementById('auto_play_bar') as HTMLElement;
      const barRect = bar.getBoundingClientRect();
      const children = Array.from(bar.children) as HTMLElement[];
      const centers = children
        .filter(el => el.getBoundingClientRect().height > 0)
        .map(el => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        });
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      sc.scrollTop = sc.scrollHeight;
      const lastCell = document.querySelector(
        '#minefield .cell[x="0"][y="15"]',
      ) as HTMLElement;
      return {
        barWidth: barRect.width,
        barRight: barRect.right,
        viewportWidth: window.innerWidth,
        maxCenterSpread: Math.max(...centers) - Math.min(...centers),
        barTop: barRect.top,
        lastCellBottom: lastCell.getBoundingClientRect().bottom,
      };
    });
    expect(layout.maxCenterSpread).toBeLessThan(1.5);
    expect(layout.barRight).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.lastCellBottom).toBeLessThanOrEqual(layout.barTop + 1);

    await page.locator('#auto_play_until').click();
    expect(errors).toEqual([]);
  });

  test('exiting Replay restores labels and preserves progress spans for re-entry', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 390, height: 844});
    await gotoGame(page);
    await startGameAt(page, 2, 2);

    await page.locator('#share_button').click();
    await page.locator('#share_replay_copy').click();
    await expect(page.locator('#share_replay_copy')).toHaveText('Copied!');
    const replayHref = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    const replayUrl = new URL(replayHref);

    await gotoGame(page, `${replayUrl.pathname}${replayUrl.search}`);
    await expect(page.locator('body')).toHaveClass(/\breplay-mode\b/);
    await page.locator('#reset').click();
    await expect(page.locator('body')).not.toHaveClass(/\breplay-mode\b/);

    const restored = await page.evaluate(() => ({
      nextText: document.getElementById('auto_play_next')?.textContent?.trim(),
      untilText: document
        .getElementById('auto_play_until')
        ?.textContent?.trim(),
      hasPrefix: !!document.querySelector(
        '#replay_progress .replay_progress_prefix',
      ),
      hasCount: !!document.querySelector(
        '#replay_progress .replay_progress_count',
      ),
      hasTime: !!document.querySelector(
        '#replay_progress .replay_progress_time',
      ),
    }));
    expect(restored.nextText).toBe('Play Next');
    expect(restored.untilText).toBe('Play Until');
    expect(restored.hasPrefix).toBe(true);
    expect(restored.hasCount).toBe(true);
    expect(restored.hasTime).toBe(true);
    expect(errors).toEqual([]);
  });

  test('zoom out stays viewport-centered and pinch pan tracks at max zoom clamp', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.setViewportSize({width: 390, height: 844});
    await gotoGame(page);

    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#touch_controls_toggle').click();
    const mobileToggle = page.locator('#mobile_controls');
    if (!(await mobileToggle.isChecked())) {
      await page.locator('label[for="mobile_controls"].switch').click();
    }
    const overScrollToggle = page.locator('#over_scroll');
    if (!(await overScrollToggle.isChecked())) {
      await page.locator('label[for="over_scroll"].switch').click();
    }
    await page.keyboard.press('Escape');

    await startGameAt(page, 2, 2);

    // Zoom in once, pan slightly, then zoom out and verify viewport center stays pinned.
    await page.locator('#settings_menu_pulldown').click();
    await page.locator('#mobile_zoom_in').click();
    const beforeOut = await page.evaluate(() => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      const board = document.getElementById('minefield') as HTMLElement;
      sc.scrollLeft += 80;
      const scRect = sc.getBoundingClientRect();
      const boardRect = board.getBoundingClientRect();
      const cx = scRect.left + sc.clientWidth / 2;
      const cy = scRect.top + sc.clientHeight / 2;
      return {
        fracX: (cx - boardRect.left) / boardRect.width,
        fracY: (cy - boardRect.top) / boardRect.height,
      };
    });
    await page.locator('#mobile_zoom_out').click();
    const outDrift = await page.evaluate(({fracX, fracY}) => {
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      const board = document.getElementById('minefield') as HTMLElement;
      const scRect = sc.getBoundingClientRect();
      const boardRect = board.getBoundingClientRect();
      return {
        dx:
          boardRect.left +
          fracX * boardRect.width -
          (scRect.left + sc.clientWidth / 2),
        dy:
          boardRect.top +
          fracY * boardRect.height -
          (scRect.top + sc.clientHeight / 2),
      };
    }, beforeOut);
    expect(Math.abs(outDrift.dx)).toBeLessThan(2);
    expect(Math.abs(outDrift.dy)).toBeLessThan(2);
    await page.keyboard.press('Escape');

    // Pinch far past max zoom (2.5x) while shifting midpoint, ensuring clamping still tracks fingers.
    const clampResult = await page.evaluate(() => {
      const board = document.getElementById('minefield') as HTMLElement;
      const sc = document.querySelector('.minefield_scroll') as HTMLElement;
      sc.scrollLeft += 100;
      sc.scrollTop += 60;
      const makeTouch = (id: number, x: number, y: number) =>
        new Touch({
          identifier: id,
          target: board,
          clientX: x,
          clientY: y,
          screenX: x,
          screenY: y,
          pageX: x,
          pageY: y,
        });
      const dispatch = (
        type: 'touchstart' | 'touchmove' | 'touchend',
        t1: Touch | null,
        t2: Touch | null,
      ) => {
        const touches = [t1, t2].filter((t): t is Touch => t !== null);
        board.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches,
            targetTouches: touches,
            changedTouches: touches,
          }),
        );
      };
      const startX = 220;
      const startY = 260;
      const startRect = board.getBoundingClientRect();
      const fracX = (startX - startRect.left) / startRect.width;
      const fracY = (startY - startRect.top) / startRect.height;
      dispatch(
        'touchstart',
        makeTouch(1, startX - 20, startY),
        makeTouch(2, startX + 20, startY),
      );
      const midX = 180;
      const midY = 300;
      dispatch(
        'touchmove',
        makeTouch(1, midX - 150, midY),
        makeTouch(2, midX + 150, midY),
      );
      const endRect = board.getBoundingClientRect();
      const zoom = Number(
        getComputedStyle(board).getPropertyValue('--board-zoom') || '1',
      );
      dispatch('touchend', null, null);
      return {
        zoom,
        dx: endRect.left + fracX * endRect.width - midX,
        dy: endRect.top + fracY * endRect.height - midY,
      };
    });
    expect(clampResult.zoom).toBeCloseTo(2.5, 2);
    expect(Math.abs(clampResult.dx)).toBeLessThan(2);
    expect(Math.abs(clampResult.dy)).toBeLessThan(2);
    expect(errors).toEqual([]);
  });
});
