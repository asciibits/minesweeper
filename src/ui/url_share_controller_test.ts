import * as fs from 'node:fs';
import * as path from 'node:path';
import {initSync} from 'minesweeper_solver_wasm';
import {
  buildBoardUrl,
  buildShareUrl,
  formatPracticeParam,
  parseCriteriaParam,
  parseModeParam,
  parsePracticeParam,
  syncCriteriaUrlParam,
  syncModeUrlParam,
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

  it('parses unified m= mode params and legacy practice= fallback', () => {
    expect(parseModeParam(new URL('https://example.com/?m=b'))).toEqual({
      builderMode: true,
      tournamentMode: false,
      legacyPracticeUsed: false,
    });
    expect(parseModeParam(new URL('https://example.com/?m=t'))).toEqual({
      builderMode: false,
      tournamentMode: true,
      legacyPracticeUsed: false,
    });
    expect(parseModeParam(new URL('https://example.com/?m=p4'))).toEqual({
      builderMode: false,
      tournamentMode: false,
      practiceLevel: 4,
      legacyPracticeUsed: false,
    });
    expect(
      parseModeParam(new URL('https://example.com/?practice=pair')),
    ).toEqual({
      builderMode: false,
      tournamentMode: false,
      practiceLevel: 2,
      legacyPracticeUsed: true,
    });
    expect(parseModeParam(new URL('https://example.com/?m=p9'))).toEqual({
      builderMode: false,
      tournamentMode: false,
      legacyPracticeUsed: false,
    });
  });

  it('syncs unified m= mode param cleanly and strips legacy params', () => {
    const url = new URL('https://example.com/?b=abc&practice=pair&builder=1');
    syncPracticeUrlParam(url, 2);
    expect(url.searchParams.get('m')).toBe('p2');
    expect(url.searchParams.get('practice')).toBeNull();
    syncPracticeUrlParam(url, undefined);
    expect(url.searchParams.get('m')).toBeNull();

    syncModeUrlParam(url, {tournamentMode: true});
    expect(url.searchParams.get('m')).toBe('t');
    expect(url.searchParams.get('builder')).toBeNull();
    syncModeUrlParam(url, {builderMode: true});
    expect(url.searchParams.get('m')).toBe('b');
    syncModeUrlParam(url, {});
    expect(url.searchParams.get('m')).toBeNull();
  });

  it('builds board URLs, clearing legacy/start params and keeping mode', () => {
    const res = buildBoardUrl({
      href: 'https://example.com/?start=4,4&elapsed_time=5&start_time=9&practice=pair',
      state: {boardId: 'BID', viewState: 'VS'},
      accumulatedElapsedTime: 1234,
      activePracticeLevel: 4,
    });
    expect(res.changed).toBe(true);
    expect(res.url.searchParams.get('b')).toBe('BID');
    expect(res.url.searchParams.get('s')).toBe('VS');
    expect(res.url.searchParams.get('t')).toBeTruthy();
    expect(res.url.searchParams.get('m')).toBe('p4');
    expect(res.url.searchParams.get('practice')).toBeNull();
    expect(res.url.searchParams.get('start')).toBeNull();
    expect(res.url.searchParams.get('elapsed_time')).toBeNull();
    expect(res.url.searchParams.get('start_time')).toBeNull();

    const tourneyRes = buildBoardUrl({
      href: 'https://example.com/?b=BID&s=VS&t=T1&m=t',
      state: {boardId: 'BID', viewState: 'VS'},
      accumulatedElapsedTime: 500,
      tournamentMode: true,
      omitStateForTournament: true,
    });
    expect(tourneyRes.url.searchParams.get('b')).toBe('BID');
    expect(tourneyRes.url.searchParams.get('s')).toBeNull();
    expect(tourneyRes.url.searchParams.get('t')).toBeNull();
    expect(tourneyRes.url.searchParams.get('m')).toBe('t');

    const cleared = buildBoardUrl({
      href: res.url.href,
      accumulatedElapsedTime: 0,
    });
    expect(cleared.changed).toBe(true);
    expect(cleared.url.searchParams.get('b')).toBeNull();
    expect(cleared.url.searchParams.get('s')).toBeNull();
    expect(cleared.url.searchParams.get('t')).toBeNull();
    expect(cleared.url.searchParams.get('m')).toBeNull();
  });

  it('builds share URLs for board, state, view, and tournament modes', () => {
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
    expect(boardUrl.searchParams.get('m')).toBe('p2');
    expect(boardUrl.searchParams.get('practice')).toBeNull();

    const tourneyBoardUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=B1&s=V1&t=T1',
        mode: 'board',
        startViewState: 'START_S',
        includeTiming: false,
        tournamentMode: true,
      }),
    );
    expect(tourneyBoardUrl.searchParams.get('m')).toBe('t');
    expect(tourneyBoardUrl.searchParams.get('s')).toBe('START_S');
    expect(tourneyBoardUrl.searchParams.get('t')).toBeNull();

    const tourneyMaskedBoardUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=RAW&s=V1&t=T1',
        mode: 'board',
        includeTiming: false,
        tournamentMode: true,
        boardIdOverride: 't1.MASKED',
        omitStateParam: true,
      }),
    );
    expect(tourneyMaskedBoardUrl.searchParams.get('m')).toBe('t');
    expect(tourneyMaskedBoardUrl.searchParams.get('b')).toBe('t1.MASKED');
    expect(tourneyMaskedBoardUrl.searchParams.get('s')).toBeNull();
    expect(tourneyMaskedBoardUrl.searchParams.get('t')).toBeNull();

    const tourneyMaskedStateUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?b=RAW&s=V1&t=T1',
        mode: 'state',
        includeTiming: false,
        tournamentMode: true,
        boardIdOverride: 't1.MASKED_STATE',
        omitStateParam: true,
      }),
    );
    expect(tourneyMaskedStateUrl.searchParams.get('m')).toBe('t');
    expect(tourneyMaskedStateUrl.searchParams.get('b')).toBe('t1.MASKED_STATE');
    expect(tourneyMaskedStateUrl.searchParams.get('s')).toBeNull();
    expect(tourneyMaskedStateUrl.searchParams.get('t')).toBeNull();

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

  it('parses, syncs, and clears the provisional c=ng criteria param', () => {
    expect(parseCriteriaParam('ng')).toEqual({noGuess: true});
    expect(parseCriteriaParam(' NG ')).toEqual({noGuess: true});
    expect(parseCriteriaParam('unknown')).toEqual({noGuess: false});
    expect(parseCriteriaParam(null)).toEqual({noGuess: false});

    const url = new URL('https://example.com/?v=V1&m=b');
    syncCriteriaUrlParam(url, {noGuess: true});
    expect(url.searchParams.get('c')).toBe('ng');
    syncCriteriaUrlParam(url, {noGuess: false});
    expect(url.searchParams.get('c')).toBeNull();

    // Board URLs strip c= and v=.
    const {url: boardUrl} = buildBoardUrl({
      href: 'https://example.com/?v=V1&c=ng&m=b',
      state: {boardId: 'B1', viewState: 'S1'},
      accumulatedElapsedTime: 0,
    });
    expect(boardUrl.searchParams.get('c')).toBeNull();
    expect(boardUrl.searchParams.get('v')).toBeNull();

    const shareBoard = new URL(
      buildShareUrl({
        href: 'https://example.com/?v=V1&c=ng',
        mode: 'board',
        includeTiming: false,
      }),
    );
    expect(shareBoard.searchParams.get('c')).toBeNull();
    expect(shareBoard.searchParams.get('v')).toBeNull();
  });
});
