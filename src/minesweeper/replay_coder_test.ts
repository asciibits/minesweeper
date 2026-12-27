import {KnownBoardState, OpenState} from './minesweeper_storage.js';
import {
  ReplayAction,
  ReplayData,
  SimBoard,
  buildReplayStepState,
  decodeBoundedZigzag,
  decodeLogTimeMs,
  decodeReplay,
  encodeBoundedZigzag,
  encodeLogTimeMs,
  encodeReplay,
  formatElapsedDuration,
  formatExactDuration,
  reconcileReplayDeltas,
} from './replay_coder.js';

function makeBoard(
  width: number,
  height: number,
  mineCoords: Array<[number, number]>,
  wallCoords: Array<[number, number]> = [],
): KnownBoardState {
  const mineSet = new Set(mineCoords.map(([x, y]) => y * width + x));
  const wallSet = new Set(wallCoords.map(([x, y]) => y * width + x));
  return {
    width,
    height,
    cellData: Array.from({length: width * height}, (_, i) =>
      wallSet.has(i)
        ? {isMine: false, isWall: true, openState: OpenState.CLOSED}
        : {isMine: mineSet.has(i), openState: OpenState.CLOSED},
    ),
  };
}

function assertReplayMatchesActions(
  expected: ReplayData,
  actual: ReplayData,
  totalMs: number,
): void {
  expect(actual.isLoss).toBe(expected.isLoss);
  expect(actual.actions.length).toBe(expected.actions.length);
  for (let i = 0; i < expected.actions.length; i++) {
    expect(actual.actions[i].x).toBe(expected.actions[i].x);
    expect(actual.actions[i].y).toBe(expected.actions[i].y);
    expect(actual.actions[i].type).toBe(expected.actions[i].type);
    if (i === 0 && expected.actions.length > 1) {
      expect(actual.actions[i].elapsedMs).toBe(0);
    } else if (i === expected.actions.length - 1) {
      expect(actual.actions[i].elapsedMs).toBe(totalMs);
    }
  }
}

describe('replay_coder', () => {
  it('round-trips a full win with flags, chords, unflags, wrong flag, and interior mine flag', () => {
    // 5x5 board: mines at (1,0), (1,2), (3,1), (4,4) so (0,4) doesn't flood past y=3.
    const board = makeBoard(5, 5, [
      [1, 0],
      [1, 2],
      [3, 1],
      [4, 4],
    ]);
    const sim = new SimBoard(board);
    const actions: ReplayAction[] = [];
    const push = (
      x: number,
      y: number,
      type: ReplayAction['type'],
      elapsedMs: number,
    ) => {
      actions.push({x, y, type, elapsedMs});
      sim.apply({x, y, type});
    };
    push(0, 4, 'OPEN', 0);
    push(0, 2, 'FLAG', 250); // wrong flag on safe cell
    push(0, 2, 'UNFLAG', 500);
    push(1, 2, 'FLAG', 800);
    push(4, 4, 'FLAG', 1200); // non-frontier mine flag
    push(1, 0, 'FLAG', 1450);
    push(0, 1, 'OPEN', 1650); // adjacent to (1,0) and (1,2) -> value 2, now chordable!
    push(0, 1, 'CHORD', 1950);
    let t = 1950;
    for (let i = 0; i < 25; i++) {
      if (!sim.mines[i] && !sim.opened[i] && !sim.flagged[i]) {
        t += 180;
        push(i % 5, Math.floor(i / 5), 'OPEN', t);
      }
    }
    const data: ReplayData = {isLoss: false, actions};
    const encoded = encodeReplay(data, board, t);
    expect(encoded).toBeTruthy();
    const decoded = decodeReplay(encoded!, board, t);
    assertReplayMatchesActions(data, decoded, t);
  });

  it('round-trips a no-flag game and a custom board with walls', () => {
    const board = makeBoard(
      4,
      3,
      [[3, 0]],
      [
        [1, 1],
        [2, 1],
      ],
    );
    const sim = new SimBoard(board);
    const actions: ReplayAction[] = [];
    const times = [0, 210, 420, 650, 850, 1050, 1234];
    let ti = 0;
    for (const [x, y] of [
      [0, 2],
      [2, 0],
      [3, 1],
      [3, 2],
      [1, 0],
      [0, 0],
      [0, 1],
    ]) {
      if (!sim.opened[sim.idx(x, y)]) {
        const a: ReplayAction = {x, y, type: 'OPEN', elapsedMs: times[ti++]};
        actions.push(a);
        sim.apply(a);
      }
    }
    const totalMs = actions[actions.length - 1].elapsedMs;
    const data: ReplayData = {isLoss: false, actions};
    const encoded = encodeReplay(data, board, totalMs);
    const decoded = decodeReplay(encoded!, board, totalMs);
    assertReplayMatchesActions(data, decoded, totalMs);
  });

  it('round-trips single-click loss, direct loss, chord loss, and >20s pause overflow', () => {
    const board = makeBoard(4, 4, [
      [0, 0],
      [2, 0],
      [3, 3],
    ]);

    // Single-click loss
    const singleLoss: ReplayData = {
      isLoss: true,
      actions: [{x: 0, y: 0, type: 'OPEN', elapsedMs: 0}],
    };
    const singleEnc = encodeReplay(singleLoss, board, 0)!;
    assertReplayMatchesActions(
      singleLoss,
      decodeReplay(singleEnc, board, 0),
      0,
    );

    // Direct loss with >20s thinking pause overflow (start on numbered cell (1,0))
    const directLoss: ReplayData = {
      isLoss: true,
      actions: [
        {x: 1, y: 0, type: 'OPEN', elapsedMs: 0},
        {x: 3, y: 0, type: 'OPEN', elapsedMs: 27400},
        {x: 0, y: 0, type: 'OPEN', elapsedMs: 27912},
      ],
    };
    const directEnc = encodeReplay(directLoss, board, 27912)!;
    const directDec = decodeReplay(directEnc, board, 27912);
    assertReplayMatchesActions(directLoss, directDec, 27912);
    expect(
      Math.abs(directDec.actions[1].elapsedMs - 27400),
    ).toBeLessThanOrEqual(1000);

    // Chord loss: 3x4 board with mines at (0,0) and (2,0) so (2,3) opens y=1..3.
    const chordBoard = makeBoard(3, 4, [
      [0, 0],
      [2, 0],
      [0, 3],
    ]);
    const chordLoss: ReplayData = {
      isLoss: true,
      actions: [
        {x: 2, y: 3, type: 'OPEN', elapsedMs: 0},
        {x: 0, y: 1, type: 'OPEN', elapsedMs: 250}, // value 1, adjacent to (0,0)
        {x: 1, y: 0, type: 'FLAG', elapsedMs: 450}, // wrong flag next to (0,1)
        {x: 0, y: 1, type: 'CHORD', elapsedMs: 650}, // hits mine at (0,0)
      ],
    };
    const chordEnc = encodeReplay(chordLoss, chordBoard, 650)!;
    const chordDec = decodeReplay(chordEnc, chordBoard, 650);
    assertReplayMatchesActions(chordLoss, chordDec, 650);
  });

  it('keeps quantized timestamps drift-free across repeated moves', () => {
    const board = makeBoard(6, 1, [[5, 0]]);
    // Use numbered cells on a 2-row board so clicking step-by-step doesn't flood.
    const stepBoard = makeBoard(6, 2, [
      [1, 1],
      [3, 1],
      [5, 1],
    ]);
    const actions: ReplayAction[] = [
      {x: 0, y: 0, type: 'OPEN', elapsedMs: 0},
      {x: 1, y: 0, type: 'OPEN', elapsedMs: 120},
      {x: 2, y: 0, type: 'OPEN', elapsedMs: 240},
      {x: 3, y: 0, type: 'OPEN', elapsedMs: 360},
      {x: 4, y: 0, type: 'OPEN', elapsedMs: 480},
    ];
    void board;
    const data: ReplayData = {isLoss: false, actions};
    const enc = encodeReplay(data, stepBoard, 480)!;
    const dec = decodeReplay(enc, stepBoard, 480);
    for (let i = 0; i < actions.length; i++) {
      expect(
        Math.abs(dec.actions[i].elapsedMs - actions[i].elapsedMs),
      ).toBeLessThanOrEqual(25);
    }
  });

  it('reconstructs intermediate board states for forward and backward stepping', () => {
    const board = makeBoard(3, 3, [
      [0, 0],
      [2, 0],
    ]);
    const actions: ReplayAction[] = [
      {x: 2, y: 2, type: 'OPEN', elapsedMs: 0},
      {x: 0, y: 0, type: 'FLAG', elapsedMs: 200},
    ];
    const s0 = buildReplayStepState(board, actions, 0);
    expect(s0.cellData.every(c => c.openState === OpenState.CLOSED)).toBeTrue();

    const s1 = buildReplayStepState(board, actions, 1);
    expect(s1.cellData[8].openState).toBe(OpenState.OPENED);
    expect(s1.cellData[0].openState).toBe(OpenState.CLOSED);

    const s2 = buildReplayStepState(board, actions, 2);
    expect(s2.cellData[0].openState).toBe(OpenState.FLAGGED);
  });

  it('formats elapsed durations cleanly', () => {
    expect(formatElapsedDuration(12340)).toBe('12.34s');
    expect(formatElapsedDuration(0)).toBe('0.00s');
    expect(formatExactDuration(12345)).toBe('12.345s');
  });

  it('bounds logInt timing error to <= min(1s, 10%) across 100ms..60s', () => {
    for (let ms = 100; ms <= 60000; ms += 37) {
      const {q, ms: encodedMs} = encodeLogTimeMs(ms, 120000);
      expect(decodeLogTimeMs(q)).toBe(encodedMs);
      const err = Math.abs(encodedMs - ms);
      expect(err).toBeLessThanOrEqual(Math.min(1000, ms * 0.1) + 0.001);
    }
    expect(encodeLogTimeMs(1300, 120000).ms).toBeGreaterThanOrEqual(1170);
    expect(encodeLogTimeMs(1300, 120000).ms).toBeLessThanOrEqual(1430);
  });

  it('reconciles a large pause rounding miss without rushing subsequent fast clicks', () => {
    const board = makeBoard(6, 2, [
      [1, 1],
      [3, 1],
      [5, 1],
    ]);
    // 5500ms pause followed by three crisp 200ms clicks.
    const actions: ReplayAction[] = [
      {x: 0, y: 0, type: 'OPEN', elapsedMs: 0},
      {x: 1, y: 0, type: 'OPEN', elapsedMs: 5500},
      {x: 2, y: 0, type: 'OPEN', elapsedMs: 5700},
      {x: 3, y: 0, type: 'OPEN', elapsedMs: 5900},
      {x: 4, y: 0, type: 'OPEN', elapsedMs: 6100},
    ];
    const data: ReplayData = {isLoss: false, actions};
    const enc = encodeReplay(data, board, 6100)!;
    const dec = decodeReplay(enc, board, 6100);
    expect(dec.actions[4].elapsedMs).toBe(6100);
    // Subsequent 200ms clicks must stay near 200ms (never collapse to 0ms bursts).
    for (let i = 2; i < dec.actions.length; i++) {
      const dt = dec.actions[i].elapsedMs - dec.actions[i - 1].elapsedMs;
      expect(dt).toBeGreaterThanOrEqual(170);
      expect(dt).toBeLessThanOrEqual(230);
    }

    // Verify reconcileReplayDeltas directly keeps intentional 0ms bursts intact.
    const q0 = encodeLogTimeMs(5500);
    const q1 = encodeLogTimeMs(200);
    const adj = reconcileReplayDeltas(
      [q0.ms, 0, q1.ms, q1.ms],
      [q0.q, 0, q1.q, q1.q],
      5900,
    );
    expect(adj[1]).toBe(0);
    expect(adj[0] + adj[1] + adj[2] + adj[3]).toBe(5900);
    expect(Math.abs(adj[2] - 200)).toBeLessThanOrEqual(15);
  });

  it('maps bounded zigzag as a gap-free bijection over non-negative q', () => {
    for (const center of [0, 1, 2, 9, 14]) {
      const seenCodes = new Set<number>();
      for (let q = 0; q <= 100; q++) {
        const code = encodeBoundedZigzag(q, center);
        expect(code).toBeGreaterThanOrEqual(0);
        expect(seenCodes.has(code)).toBe(false);
        seenCodes.add(code);
        expect(decodeBoundedZigzag(code, center)).toBe(q);
      }
      // Every slot 0..100 must be occupied with zero dead slots.
      for (let code = 0; code <= 100; code++) {
        expect(seenCodes.has(code)).toBe(true);
      }
    }
  });

  // FROZEN V0 CANONICAL GOLDEN TEST — DO NOT UPDATE when changing encodings.
  // Append a new coder version to `VersionedCoder` in `replay_coder.ts` instead.
  it('decodes the frozen V0 canonical replay vector losslessly', () => {
    const board = makeBoard(4, 3, [
      [1, 0],
      [3, 0],
    ]);
    const actions: ReplayAction[] = [
      {x: 0, y: 2, type: 'OPEN', elapsedMs: 0},
      {x: 1, y: 0, type: 'FLAG', elapsedMs: 250},
      {x: 1, y: 1, type: 'CHORD', elapsedMs: 500},
    ];
    const data: ReplayData = {isLoss: false, actions};
    const encoded = encodeReplay(data, board, 500)!;
    expect(encoded).toBe('QQl1IM');
    const decoded = decodeReplay('QQl1IM', board, 500);
    expect(decoded.isLoss).toBe(false);
    expect(decoded.actions.length).toBe(3);
    expect(decoded.actions.map(a => [a.x, a.y, a.type])).toEqual([
      [0, 2, 'OPEN'],
      [1, 0, 'FLAG'],
      [1, 1, 'CHORD'],
    ]);
    expect(Math.abs(decoded.actions[1].elapsedMs - 250)).toBeLessThanOrEqual(
      25,
    );
    expect(decoded.actions[2].elapsedMs).toBe(500);
  });
});
