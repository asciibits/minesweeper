import * as fs from 'node:fs';
import * as path from 'node:path';
import {initSync} from 'minesweeper_solver_wasm';
import {testRandom} from '../util/random.js';
import {
  HighlightBoardState,
  HighlightCell,
  HighlightColorIndex,
  KnownBoardState,
  KnownCell,
  ViewBoardState,
  VersionedCoder,
  encodeBoardState,
  encodeHighlights,
  encodeTiming,
  encodeView,
  decodeBoardState,
  decodeHighlights,
  decodeTiming,
  decodeView,
  OpenState,
  EncodedBoardState,
} from './minesweeper_storage.js';
import {
  BitExtendedCoder,
  decodeValue,
  encodeValueToBitSet,
} from '../util/compression/arithmetic.js';
import {OpeningRestrictions} from './game_engine.js';
import {WasmGameEngine} from './wasm_game_engine.js';

function createRandomMines(
  cellCount: number,
  mineCount: number,
  reserved = new Set<number>(),
): boolean[] {
  const mines = new Array<boolean>(cellCount).fill(false);
  const available: number[] = [];
  for (let i = 0; i < cellCount; i++) {
    if (!reserved.has(i)) {
      available.push(i);
    }
  }
  for (let i = 0; i < mineCount; i++) {
    const pick = testRandom.getRandomInteger(available.length, i);
    const idx = available[pick];
    available[pick] = available[i];
    mines[idx] = true;
  }
  return mines;
}

describe('Minesweeper Storage', () => {
  beforeAll(() => {
    const wasmPath = path.resolve(
      'node_modules/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm',
    );
    initSync({module: fs.readFileSync(wasmPath)});
  });

  describe('encode/decode Board State', () => {
    it('round trip encode/decode for random board', () => {
      const samples = 25;
      for (let i = 0; i < samples; i++) {
        const width = testRandom.getRandomInteger(150, 1);
        const height = testRandom.getRandomInteger(150, 1);
        const cellCount = width * height;
        const mineCount = testRandom.getRandomInteger(cellCount + 1);
        const mines = createRandomMines(cellCount, mineCount);

        const cellData: KnownCell[] = [];
        for (let i = 0; i < cellCount; i++) {
          const openState = testRandom.getRandomInteger(3) as OpenState;
          cellData[i] = {
            isMine: mines[i],
            openState,
          };
        }
        const boardInfo: KnownBoardState = {
          height,
          width,
          cellData,
        };
        let encoded: EncodedBoardState;
        let restoredBoardInfo: KnownBoardState | undefined = undefined;
        try {
          encoded = encodeBoardState(boardInfo);
          restoredBoardInfo = decodeBoardState(encoded);
          throwUnless(restoredBoardInfo).toEqual(boardInfo);
        } catch (e) {
          console.log('Error in round trip. Debug info: %o', {
            width,
            height,
            mineCount,
            cellData: boardInfo.cellData,
            restoredBoardInfo,
            i,
          });

          throw e;
        }
      }
    });
    it('round trip encode/decode for more standard board', () => {
      const samples = 25;
      for (let i = 0; i < samples; i++) {
        const width = testRandom.getRandomInteger(150, 1);
        const height = testRandom.getRandomInteger(150, 1);
        const cellCount = width * height;
        const numberOfOpenings = testRandom.getRandomInteger(6, 1);
        const openings = Array.from({length: numberOfOpenings}).map(() => ({
          x: testRandom.getRandomInteger(width),
          y: testRandom.getRandomInteger(height),
        }));
        const reserved = new Set<number>();
        for (const {x, y} of openings) {
          for (let dx = Math.max(x - 1, 0); dx < Math.min(x + 2, width); dx++) {
            for (
              let dy = Math.max(y - 1, 0);
              dy < Math.min(y + 2, height);
              dy++
            ) {
              reserved.add(dy * height + dx);
            }
          }
        }
        const mineCount = testRandom.getRandomInteger(
          cellCount + 1 - reserved.size,
        );

        const mines = createRandomMines(cellCount, mineCount, reserved);
        const engine = new WasmGameEngine();
        engine.applyBoardState({
          width,
          height,
          cellData: mines.map(isMine => ({
            isMine,
            openState: OpenState.CLOSED,
          })),
        });
        for (const {x, y} of openings) {
          engine.openCell({x, y});
        }

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (engine.getCellState({x, y}).isOpened) {
              continue;
            }
            let hasOpenNeighbor = false;
            for (
              let nx = Math.max(0, x - 1);
              nx <= Math.min(width - 1, x + 1);
              nx++
            ) {
              for (
                let ny = Math.max(0, y - 1);
                ny <= Math.min(height - 1, y + 1);
                ny++
              ) {
                if (engine.getCellState({x: nx, y: ny}).isOpened) {
                  hasOpenNeighbor = true;
                }
              }
            }
            if (hasOpenNeighbor) {
              if (mines[idx]) {
                engine.setCellFlagged({x, y}, true);
              } else {
                engine.openCell({x, y});
              }
            }
          }
        }

        const {cellData} = engine.getBoardState();
        const boardInfo: KnownBoardState = {
          height,
          width,
          cellData,
        };
        let encoded: EncodedBoardState;
        let restoredBoardInfo: KnownBoardState | undefined = undefined;
        try {
          encoded = encodeBoardState(boardInfo);
          restoredBoardInfo = decodeBoardState(encoded);
          throwUnless(restoredBoardInfo).toEqual(boardInfo);
        } catch (e) {
          console.log('Error in round trip. Debug info: %o', {
            width,
            height,
            mineCount,
            cellData: boardInfo.cellData,
            restoredBoardInfo,
            i,
          });

          throw e;
        }
      }
    });
    // fit('test single round trip', () => {
    //   // setLoggingLevel(LoggingLevel.TRACE);
    //   const width = 2;
    //   const height = 2;

    //   const cellData: KnownCell[] = [
    //     {isMine: true, openState: OpenState.FLAGGED},
    //     {isMine: false, openState: OpenState.CLOSED},
    //     {isMine: false, openState: OpenState.CLOSED},
    //     {isMine: false, openState: OpenState.OPENED},
    //   ];
    //   const boardState: KnownBoardState = {
    //     height,
    //     width,
    //     cellData,
    //   };
    //   let encoded: EncodedBoardState | undefined = undefined;
    //   let restoredBoardState: KnownBoardState | undefined = undefined;
    //   try {
    //     encoded = encodeBoardState(boardState);
    //     // console.log('ratio" %d', boardId.length / cellCount);
    //     restoredBoardState = decodeBoardState(encoded);
    //     throwUnless(restoredBoardState).toEqual(boardState);
    //   } catch (e) {
    //     console.log('Error in round trip. Debug state: %o', {
    //       boardState,
    //       restoredBoardState,
    //     });

    //     throw e;
    //   }
    // });
  });

  it('round-trips ViewBoardState via encodeView and decodeView', () => {
    const viewState: ViewBoardState = {
      width: 9,
      height: 9,
      mineCount: 10,
      cells: Array.from({length: 81}, (_, i) => {
        if (i === 0) return {kind: 'opened', adjacentMines: 1};
        if (i === 1) return {kind: 'flag'};
        if (i === 10) return {kind: 'opened', adjacentMines: 2};
        return {kind: 'unknown'};
      }),
    };
    const encoded = encodeView(viewState);
    expect(decodeView(encoded)).toEqual(viewState);

    const customView: ViewBoardState = {
      width: 5,
      height: 4,
      mineCount: 4,
      cells: Array.from({length: 20}, (_, i) =>
        i % 3 === 0 ? {kind: 'opened', adjacentMines: 2} : {kind: 'unknown'},
      ),
    };
    expect(decodeView(encodeView(customView))).toEqual(customView);

    // Real Expert board (30x16, 99 mines) after initial click + flag
    const engine = new WasmGameEngine();
    engine.reset({
      width: 30,
      height: 16,
      mines: 99,
      initialClick: OpeningRestrictions.ZERO,
    });
    engine.openCell({x: 15, y: 8});
    const known = engine.getBoardState();
    const realView: ViewBoardState = {
      width: 30,
      height: 16,
      mineCount: known.cellData.filter(c => c.isMine).length,
      cells: known.cellData.map((_, idx) => {
        const x = idx % 30;
        const y = Math.floor(idx / 30);
        const state = engine.getCellState({x, y});
        if (state.isOpened) {
          return {kind: 'opened', adjacentMines: state.value};
        }
        if (state.isFlagged) {
          return {kind: 'flag'};
        }
        return {kind: 'unknown'};
      }),
    };
    // Add a couple of flags (including a potentially wrong flag)
    const firstClosedIdx = realView.cells.findIndex(c => c.kind === 'unknown');
    if (firstClosedIdx >= 0) {
      realView.cells[firstClosedIdx] = {kind: 'flag'};
    }
    const encodedReal = encodeView(realView);
    expect(decodeView(encodedReal)).toEqual(realView);
    // Compactness check: should be well under 100 chars for an initial Expert opening
    expect(encodedReal.length).toBeLessThan(120);

    // Edge cases: closed cell in zero group + impossible clue + all flags
    const weirdView: ViewBoardState = {
      width: 3,
      height: 2,
      mineCount: 2,
      cells: [
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'}, // closedInZeroGroup
        {kind: 'flag'}, // closedInZeroGroup + flag
        {kind: 'opened', adjacentMines: 7}, // impossible clue
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(weirdView))).toEqual(weirdView);
  });

  it('decodes earlier versions when VersionedCoder upgrades to a new version', () => {
    const v0Coder = new VersionedCoder([new BitExtendedCoder(2)]);
    const v0Bits = encodeValueToBitSet(5, v0Coder);

    const v1Coder = new VersionedCoder([
      new BitExtendedCoder(2),
      new BitExtendedCoder(4),
    ]);
    expect(decodeValue(v0Bits.toReader(), v1Coder)).toBe(5);

    const v1Bits = encodeValueToBitSet(12, v1Coder);
    expect(decodeValue(v1Bits.toReader(), v1Coder)).toBe(12);
  });

  it('round-trips TimingInfo via encodeTiming and decodeTiming', () => {
    expect(encodeTiming({accumulatedElapsedTime: 0})).toBeUndefined();
    expect(decodeTiming(undefined)).toBeUndefined();

    const runningZero = {
      accumulatedElapsedTime: 0,
      startTime: Date.UTC(2026, 11, 13, 12, 0, 0),
    };
    expect(decodeTiming(encodeTiming(runningZero))).toEqual(runningZero);

    const paused = {
      accumulatedElapsedTime: 42123,
    };
    expect(decodeTiming(encodeTiming(paused))).toEqual(paused);

    const resumedFuture = {
      accumulatedElapsedTime: 123456,
      startTime: Date.UTC(2035, 5, 1, 8, 30, 0),
    };
    expect(decodeTiming(encodeTiming(resumedFuture))).toEqual(resumedFuture);
  });

  it('round-trips KnownBoardState with walls through BoardId and ViewState', () => {
    const board: KnownBoardState = {
      width: 4,
      height: 3,
      cellData: [
        {isMine: false, isWall: true, openState: OpenState.CLOSED},
        {isMine: true, openState: OpenState.FLAGGED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, isWall: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.FLAGGED}, // misplaced flag on safe cell
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, isWall: true, openState: OpenState.CLOSED},
        {isMine: true, openState: OpenState.CLOSED},
      ],
    };
    const encoded = encodeBoardState(board);
    expect(encoded.viewState).toBeDefined();
    expect(decodeBoardState(encoded)).toEqual(board);

    // All-wall board edge case
    const allWalls: KnownBoardState = {
      width: 2,
      height: 2,
      cellData: Array.from({length: 4}, () => ({
        isMine: false,
        isWall: true,
        openState: OpenState.CLOSED,
      })),
    };
    const encodedWalls = encodeBoardState(allWalls);
    expect(encodedWalls.viewState).toBeUndefined();
    const decodedWalls = decodeBoardState(encodedWalls);
    expect(decodedWalls.cellData.every(c => c.isWall && !c.isMine)).toBeTrue();
  });

  it('round-trips ViewBoardState with walls, exposed mines, and misplaced flags', () => {
    const view: ViewBoardState = {
      width: 4,
      height: 3,
      mineCount: 4,
      cells: [
        {kind: 'wall'},
        {kind: 'mine'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'flag'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
        {kind: 'wall'},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'mine'},
        {kind: 'flag'},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(view))).toEqual(view);

    // All-wall view edge case
    const allWallsView: ViewBoardState = {
      width: 2,
      height: 2,
      mineCount: 0,
      cells: Array.from({length: 4}, () => ({kind: 'wall'})),
    };
    expect(decodeView(encodeView(allWallsView))).toEqual(allWallsView);
  });

  it('round-trips HighlightBoardState via encodeHighlights and decodeHighlights', () => {
    // Empty highlight layer returns undefined so `hl=` is omitted from URLs.
    const empty: HighlightBoardState = {
      width: 4,
      height: 4,
      cells: Array.from({length: 16}, () => ({kind: 'none'})),
    };
    expect(encodeHighlights(empty)).toBeUndefined();

    // Mixed single and dual highlights (including counts > 16 to exercise BitExtendedCoder(4)).
    const cells: HighlightCell[] = Array.from({length: 40}, (_, i) => {
      if (i < 20) return {kind: 'single', color: 3};
      if (i < 25) return {kind: 'dual', primary: 1, secondary: 6};
      if (i === 30) return {kind: 'single', color: 7};
      return {kind: 'none'};
    });
    const mixed: HighlightBoardState = {width: 8, height: 5, cells};
    const encoded = encodeHighlights(mixed);
    expect(encoded).toBeDefined();
    expect(decodeHighlights(encoded!)).toEqual(mixed);

    // All cells highlighted (zero 'none' cells).
    const allHighlighted: HighlightBoardState = {
      width: 3,
      height: 2,
      cells: [
        {kind: 'single', color: 0},
        {kind: 'single', color: 0},
        {kind: 'dual', primary: 2, secondary: 5},
        {kind: 'dual', primary: 2, secondary: 5},
        {kind: 'single', color: 4},
        {kind: 'single', color: 4},
      ],
    };
    expect(decodeHighlights(encodeHighlights(allHighlighted)!)).toEqual(
      allHighlighted,
    );

    // Random highlight boards round-trip cleanly.
    for (let s = 0; s < 15; s++) {
      const width = testRandom.getRandomInteger(30, 1);
      const height = testRandom.getRandomInteger(20, 1);
      const total = width * height;
      const randCells: HighlightCell[] = Array.from({length: total}, () => {
        const roll = testRandom.getRandomInteger(10);
        if (roll < 7) return {kind: 'none'};
        if (roll < 9) {
          return {
            kind: 'single',
            color: testRandom.getRandomInteger(8) as HighlightColorIndex,
          };
        }
        return {
          kind: 'dual',
          primary: testRandom.getRandomInteger(8) as HighlightColorIndex,
          secondary: testRandom.getRandomInteger(8) as HighlightColorIndex,
        };
      });
      const state: HighlightBoardState = {width, height, cells: randCells};
      const enc = encodeHighlights(state);
      if (enc === undefined) {
        expect(randCells.every(c => c.kind === 'none')).toBeTrue();
      } else {
        expect(decodeHighlights(enc)).toEqual(state);
      }
    }
  });
});
