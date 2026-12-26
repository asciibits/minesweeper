import * as fs from 'node:fs';
import * as path from 'node:path';
import {initSync} from 'minesweeper_solver_wasm';
import {
  buildBoardUrl,
  buildShareUrl,
  formatPracticeParam,
  parsePracticeParam,
  syncPracticeUrlParam,
} from './url_share_controller.js';

describe('url_share_controller', () => {
  beforeAll(() => {
    const wasmPath = path.resolve(
      'node_modules/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm',
    );
    initSync({module: fs.readFileSync(wasmPath)});
  });

  it('parses and formats practice URL params across slugs, hyphens, and numbers', () => {
    expect(parsePracticeParam('basic')).toBe(1);
    expect(parsePracticeParam('Simple-Mine-Count')).toBe(3);
    expect(parsePracticeParam('8')).toBe(8);
    expect(parsePracticeParam('0')).toBeUndefined();
    expect(parsePracticeParam('9')).toBeUndefined();
    expect(parsePracticeParam('unknown')).toBeUndefined();
    expect(parsePracticeParam(null)).toBeUndefined();

    expect(formatPracticeParam(1)).toBe('basic');
    expect(formatPracticeParam(2)).toBe('pair');
    expect(formatPracticeParam(7)).toBe('contradiction');
    expect(formatPracticeParam(8)).toBe('complex');
  });

  it('syncs practice param cleanly', () => {
    const url = new URL('https://example.com/?b=abc');
    syncPracticeUrlParam(url, 2);
    expect(url.searchParams.get('practice')).toBe('pair');
    syncPracticeUrlParam(url, undefined);
    expect(url.searchParams.get('practice')).toBeNull();
  });

  it('builds board URLs, clearing legacy/start params and keeping practice', () => {
    const res = buildBoardUrl({
      href: 'https://example.com/?start=4,4&elapsed_time=5&start_time=9',
      state: {boardId: 'BID', viewState: 'VS'},
      accumulatedElapsedTime: 1234,
      activePracticeLevel: 4,
    });
    expect(res.changed).toBe(true);
    expect(res.url.searchParams.get('b')).toBe('BID');
    expect(res.url.searchParams.get('s')).toBe('VS');
    expect(res.url.searchParams.get('t')).toBeTruthy();
    expect(res.url.searchParams.get('practice')).toBe('triple_linear');
    expect(res.url.searchParams.get('start')).toBeNull();
    expect(res.url.searchParams.get('elapsed_time')).toBeNull();
    expect(res.url.searchParams.get('start_time')).toBeNull();

    const cleared = buildBoardUrl({
      href: res.url.href,
      accumulatedElapsedTime: 0,
    });
    expect(cleared.changed).toBe(true);
    expect(cleared.url.searchParams.get('b')).toBeNull();
    expect(cleared.url.searchParams.get('s')).toBeNull();
    expect(cleared.url.searchParams.get('t')).toBeNull();
    expect(cleared.url.searchParams.get('practice')).toBeNull();
  });

  it('builds share URLs for board, state, and view modes', () => {
    const boardHref = buildShareUrl({
      href: 'https://example.com/?b=B1&s=V1&t=T1',
      mode: 'board',
      startViewState: 'START_S',
      includeTiming: false,
      activePracticeLevel: 2,
    });
    const boardUrl = new URL(boardHref);
    expect(boardUrl.searchParams.get('b')).toBe('B1');
    expect(boardUrl.searchParams.get('s')).toBe('START_S');
    expect(boardUrl.searchParams.get('t')).toBeNull();
    expect(boardUrl.searchParams.get('start')).toBeNull();
    expect(boardUrl.searchParams.get('practice')).toBe('pair');

    const boardNoStartUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=B1&s=V1&t=T1',
        mode: 'board',
        includeTiming: false,
      }),
    );
    expect(boardNoStartUrl.searchParams.get('s')).toBeNull();
    expect(boardNoStartUrl.searchParams.get('start')).toBeNull();

    const activeStateUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=B1&s=V1&t=T1&start=3,5',
        mode: 'state',
        includeTiming: false,
      }),
    );
    expect(activeStateUrl.searchParams.get('t')).toBeNull();
    expect(activeStateUrl.searchParams.get('start')).toBeNull();

    const finishedStateUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=B1&s=V1&t=T1&start=3,5',
        mode: 'state',
        includeTiming: true,
      }),
    );
    expect(finishedStateUrl.searchParams.get('t')).toBe('T1');
    expect(finishedStateUrl.searchParams.get('start')).toBeNull();

    const viewUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=B1&s=V1&t=T1&start=3,5',
        mode: 'view',
        includeTiming: false,
        buildVisibleView: () => ({
          width: 2,
          height: 1,
          mineCount: 1,
          cells: [{kind: 'opened', adjacentMines: 1}, {kind: 'unknown'}],
        }),
      }),
    );
    expect(viewUrl.searchParams.get('v')).toBeTruthy();
    expect(viewUrl.searchParams.get('b')).toBeNull();
    expect(viewUrl.searchParams.get('s')).toBeNull();
    expect(viewUrl.searchParams.get('t')).toBeNull();
    expect(viewUrl.searchParams.get('start')).toBeNull();
  });
});
