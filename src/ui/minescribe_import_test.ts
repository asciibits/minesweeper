import {
  MineScribeBoard,
  MineScribeMessageTarget,
  convertMineScribeBoard,
  formatConfidenceTooltip,
  initMineScribeImport,
  isLowConfidenceEntry,
  isValidMineScribeBoard,
} from './minescribe_import.js';

function makeMockWindow(origin = 'https://example.com') {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  const posted: Array<{message: unknown; targetOrigin: string}> = [];
  const win: MineScribeMessageTarget = {
    location: {origin},
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    postMessage: (message, targetOrigin) =>
      posted.push({message, targetOrigin}),
  };
  const dispatch = (
    data: unknown,
    opts?: {origin?: string; source?: unknown},
  ) => {
    const event = {
      data,
      origin: opts?.origin ?? origin,
      source: opts && 'source' in opts ? opts.source : win,
    } as MessageEvent<unknown>;
    for (const listener of Array.from(listeners)) {
      listener(event);
    }
  };
  return {win, listeners, posted, dispatch};
}

function sampleBoard(overrides?: Partial<MineScribeBoard>): MineScribeBoard {
  return {
    width: 2,
    height: 2,
    style: 'classic-light',
    mine_count: 1,
    cells: [
      {cell: '0', candidates: [{cell: '0', p: 0.99}], other: 0.01},
      {
        cell: '3',
        candidates: [
          {cell: '3', p: 0.805},
          {cell: '2', p: 0.057},
          {cell: '7', p: 0.051},
        ],
        other: 0.087,
      },
      {cell: 'f', candidates: [{cell: 'f', p: 0.96}], other: 0.04},
      {cell: '.', candidates: [{cell: '.', p: 0.95}], other: 0.05},
    ],
    ...overrides,
  };
}

describe('MineScribe import', () => {
  it('accepts valid import, attaches listener before ready, and cleans up', () => {
    const {win, listeners, posted, dispatch} = makeMockWindow();
    const received: MineScribeBoard[] = [];
    let listenerCountAtPost = 0;
    win.postMessage = (message, targetOrigin) => {
      listenerCountAtPost = listeners.size;
      posted.push({message, targetOrigin});
    };

    const cleanup = initMineScribeImport(win, board => received.push(board));
    expect(listenerCountAtPost).toBe(1);
    expect(posted).toEqual([
      {
        message: {type: 'minescribe:ready', version: 1},
        targetOrigin: 'https://example.com',
      },
    ]);

    const board = sampleBoard();
    dispatch({
      type: 'minescribe:import',
      version: 1,
      source: 'minescribe',
      board,
    });
    expect(received.length).toBe(1);
    expect(received[0]).toEqual(board);

    // Duplicate imports are ignored.
    dispatch({
      type: 'minescribe:import',
      version: 1,
      source: 'minescribe',
      board,
    });
    expect(received.length).toBe(1);

    cleanup();
    expect(listeners.size).toBe(0);
  });

  it('converts remaining mine_count by adding flagCount', () => {
    const converted = convertMineScribeBoard(sampleBoard({mine_count: 1}));
    // Sample board has 1 flag -> 1 remaining + 1 flag = 2 total mines.
    expect(converted.viewState.mineCount).toBe(2);
    expect(converted.autoPickMineCount).toBeFalse();
    expect(converted.viewState.cells[2]).toEqual({kind: 'flag'});
  });

  it('accepts null and negative mine_count values', () => {
    const nullBoard = sampleBoard({mine_count: null});
    expect(isValidMineScribeBoard(nullBoard)).toBeTrue();
    const convNull = convertMineScribeBoard(nullBoard);
    expect(convNull.autoPickMineCount).toBeTrue();

    const negBoard = sampleBoard({mine_count: -2});
    expect(isValidMineScribeBoard(negBoard)).toBeTrue();
    const convNeg = convertMineScribeBoard(negBoard);
    // -2 remaining + 1 flag = -1 total -> fall back to solver midpoint auto-pick.
    expect(convNeg.autoPickMineCount).toBeTrue();
  });

  it('rejects wrong origin, source, type, version, or source field', () => {
    const {win, dispatch} = makeMockWindow();
    const received: MineScribeBoard[] = [];
    const invalid: string[] = [];
    initMineScribeImport(
      win,
      b => received.push(b),
      r => invalid.push(r),
    );
    const payload = {
      type: 'minescribe:import',
      version: 1,
      source: 'minescribe',
      board: sampleBoard(),
    };

    dispatch(payload, {origin: 'https://evil.example'});
    dispatch(payload, {source: {}});
    dispatch({...payload, type: 'other:import'});
    dispatch({...payload, version: 2});
    dispatch({...payload, source: 'other'});

    expect(received.length).toBe(0);
    expect(invalid.length).toBe(0);
  });

  it('rejects malformed board payloads without throwing', () => {
    const {win, dispatch} = makeMockWindow();
    const received: MineScribeBoard[] = [];
    const invalid: string[] = [];
    initMineScribeImport(
      win,
      b => received.push(b),
      r => invalid.push(r),
    );

    const badBoards: unknown[] = [
      null,
      sampleBoard({width: 0}),
      sampleBoard({width: 201}),
      sampleBoard({height: 1.5}),
      sampleBoard({cells: []}),
      sampleBoard({
        cells: [
          {cell: 'X' as never, candidates: [{cell: '0', p: 1}], other: 0},
          ...sampleBoard().cells.slice(1),
        ],
      }),
      sampleBoard({
        cells: [
          {cell: '0', candidates: [{cell: '0', p: Number.NaN}], other: 0},
          ...sampleBoard().cells.slice(1),
        ],
      }),
      sampleBoard({
        cells: [
          {cell: '0', candidates: [], other: 0},
          ...sampleBoard().cells.slice(1),
        ],
      }),
    ];

    for (const board of badBoards) {
      dispatch({
        type: 'minescribe:import',
        version: 1,
        source: 'minescribe',
        board,
      });
    }

    expect(received.length).toBe(0);
    expect(invalid.length).toBe(badBoards.length);
    expect(invalid[2]).toBe('Board size 201×2 exceeds maximum of 200×200.');
  });

  it('accepts boards up to 200x200 including 102x100', () => {
    const cell = {
      cell: '.' as const,
      candidates: [{cell: '.' as const, p: 1}],
      other: 0,
    };
    const bigBoard: MineScribeBoard = {
      width: 102,
      height: 100,
      style: 'classic-light',
      mine_count: null,
      cells: Array.from({length: 10200}, () => cell),
    };
    expect(isValidMineScribeBoard(bigBoard)).toBeTrue();
  });

  it('flags low confidence entries and formats tooltips', () => {
    const board = sampleBoard();
    expect(isLowConfidenceEntry(board.cells[0])).toBeFalse();
    expect(isLowConfidenceEntry(board.cells[1])).toBeFalse();
    expect(
      isLowConfidenceEntry({
        cell: '3',
        candidates: [{cell: '3', p: 0.69}],
        other: 0.31,
      }),
    ).toBeTrue();
    expect(
      isLowConfidenceEntry({
        cell: '?',
        candidates: [{cell: '?', p: 0.99}],
        other: 0.01,
      }),
    ).toBeTrue();
    expect(formatConfidenceTooltip(board.cells[1])).toBe(
      'OCR: 3 (81%) · Alternatives: 2 (6%), 7 (5%) · Other: 9%',
    );
  });
});
