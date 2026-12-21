import {
  buildBoardUrl,
  buildShareUrl,
  formatPracticeParam,
  parsePracticeParam,
  parseStartParam,
  syncPracticeUrlParam,
} from './url_share_controller.js';

describe('url_share_controller', () => {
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

  it('parses valid start coordinates and rejects malformed inputs', () => {
    expect(parseStartParam('4,7')).toEqual({x: 4, y: 7});
    expect(parseStartParam(' 0,12 ')).toEqual({x: 0, y: 12});
    expect(parseStartParam('-1,2')).toBeUndefined();
    expect(parseStartParam('4')).toBeUndefined();
    expect(parseStartParam('a,b')).toBeUndefined();
    expect(parseStartParam(null)).toBeUndefined();
  });

  it('syncs practice param cleanly', () => {
    const url = new URL('https://example.com/?board_id=abc');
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
    expect(res.url.searchParams.get('board_id')).toBe('BID');
    expect(res.url.searchParams.get('view_state')).toBe('VS');
    expect(res.url.searchParams.get('timing')).toBeTruthy();
    expect(res.url.searchParams.get('practice')).toBe('triple_linear');
    expect(res.url.searchParams.get('start')).toBeNull();
    expect(res.url.searchParams.get('elapsed_time')).toBeNull();
    expect(res.url.searchParams.get('start_time')).toBeNull();

    const cleared = buildBoardUrl({
      href: res.url.href,
      accumulatedElapsedTime: 0,
    });
    expect(cleared.changed).toBe(true);
    expect(cleared.url.searchParams.get('board_id')).toBeNull();
    expect(cleared.url.searchParams.get('view_state')).toBeNull();
    expect(cleared.url.searchParams.get('timing')).toBeNull();
    expect(cleared.url.searchParams.get('practice')).toBeNull();
  });

  it('builds share URLs for board, state, and view modes', () => {
    const boardHref = buildShareUrl({
      href: 'https://example.com/?board_id=B1&view_state=V1&timing=T1',
      mode: 'board',
      startPos: {x: 3, y: 5},
      includeTiming: false,
      activePracticeLevel: 2,
    });
    const boardUrl = new URL(boardHref);
    expect(boardUrl.searchParams.get('board_id')).toBe('B1');
    expect(boardUrl.searchParams.get('view_state')).toBeNull();
    expect(boardUrl.searchParams.get('timing')).toBeNull();
    expect(boardUrl.searchParams.get('start')).toBe('3,5');
    expect(boardUrl.searchParams.get('practice')).toBe('pair');

    const activeStateUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?board_id=B1&view_state=V1&timing=T1&start=3,5',
        mode: 'state',
        includeTiming: false,
      }),
    );
    expect(activeStateUrl.searchParams.get('timing')).toBeNull();
    expect(activeStateUrl.searchParams.get('start')).toBeNull();

    const finishedStateUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?board_id=B1&view_state=V1&timing=T1&start=3,5',
        mode: 'state',
        includeTiming: true,
      }),
    );
    expect(finishedStateUrl.searchParams.get('timing')).toBe('T1');
    expect(finishedStateUrl.searchParams.get('start')).toBeNull();

    const viewUrl = new URL(
      buildShareUrl({
        href: 'https://example.com/?board_id=B1&view_state=V1&timing=T1&start=3,5',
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
    expect(viewUrl.searchParams.get('view')).toBeTruthy();
    expect(viewUrl.searchParams.get('board_id')).toBeNull();
    expect(viewUrl.searchParams.get('view_state')).toBeNull();
    expect(viewUrl.searchParams.get('timing')).toBeNull();
    expect(viewUrl.searchParams.get('start')).toBeNull();
  });
});
