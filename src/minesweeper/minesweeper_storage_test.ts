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
  ViewCell,
  VersionedCoder,
  encodeBoardId,
  encodeBoardState,
  encodeElapsedTime,
  encodeHighlights,
  encodeStartState,
  encodeTiming,
  encodeView,
  encodeViewState,
  decodeBoardId,
  decodeBoardState,
  decodeElapsedTime,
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

  it('round-trips ViewState with closed and flagged cells adjacent to opened zeros', () => {
    // 5x3 board with single mine at (4,2), so (0,0), (1,0), (0,1), (1,1) are zero-mine cells.
    const board: KnownBoardState = {
      width: 5,
      height: 3,
      cellData: Array.from({length: 15}, (_, i) => ({
        isMine: i === 14,
        openState: OpenState.OPENED,
      })),
    };
    // Mark a closed cell and a flagged (wrong) cell next to opened zero (1,0).
    board.cellData[2].openState = OpenState.CLOSED;
    board.cellData[6].openState = OpenState.FLAGGED;
    board.cellData[14].openState = OpenState.CLOSED;

    const encoded = encodeBoardState(board);
    expect(encoded.viewState).toBeDefined();
    expect(decodeBoardState(encoded)).toEqual(board);
  });

  it('round-trips ViewState across no-flag, partial-flag, full-flag, and open-mine states', () => {
    const makeBoard = (
      width: number,
      height: number,
      mines: Set<number>,
      open: Set<number>,
      flags: Set<number>,
    ): KnownBoardState => ({
      width,
      height,
      cellData: Array.from({length: width * height}, (_, i) => ({
        isMine: mines.has(i),
        openState: flags.has(i)
          ? OpenState.FLAGGED
          : open.has(i)
            ? OpenState.OPENED
            : OpenState.CLOSED,
      })),
    });

    const mines = new Set([1, 5, 6, 11, 16, 20, 23, 28, 30, 35]);
    const opened = new Set([
      0, 2, 3, 4, 7, 8, 9, 10, 12, 13, 14, 15, 17, 18, 21, 22,
    ]);

    // No-flag (flagRatio === 0)
    const noFlag = makeBoard(6, 6, mines, opened, new Set());
    expect(decodeBoardState(encodeBoardState(noFlag))).toEqual(noFlag);

    // No-flag with an exposed (opened) mine
    const noFlagExploded = makeBoard(
      6,
      6,
      mines,
      new Set([...opened, 1]),
      new Set(),
    );
    expect(decodeBoardState(encodeBoardState(noFlagExploded))).toEqual(
      noFlagExploded,
    );

    // Partial-flag (0.15 <= flagRatio < 0.75) with rare patterns + wrong flag
    const partialFlag = makeBoard(
      6,
      6,
      mines,
      opened,
      new Set([5, 6, 24]), // includes wrong flag on safe cell 24
    );
    expect(decodeBoardState(encodeBoardState(partialFlag))).toEqual(
      partialFlag,
    );

    // Full-flag (flagRatio >= 0.75) with an exposed mine and a wrong flag
    const fullFlag = makeBoard(
      6,
      6,
      mines,
      new Set([...opened, 11]),
      new Set([1, 5, 6, 16, 20, 23, 28, 29]), // 29 is a wrong flag
    );
    expect(decodeBoardState(encodeBoardState(fullFlag))).toEqual(fullFlag);

    // Sparse flagged pattern: explored N & W with closed NW (mask 3) and lone N (mask 2)
    const sparseMines = new Set([0, 7, 8, 12]);
    const sparseBoard = makeBoard(
      4,
      4,
      sparseMines,
      new Set([1, 4, 5, 6, 9, 10, 13, 14]),
      new Set([0, 8, 12]),
    );
    expect(decodeBoardState(encodeBoardState(sparseBoard))).toEqual(
      sparseBoard,
    );
  });

  it('round-trips ViewState with zero-component propagation and E/S unexpanded zeros', () => {
    const build = (
      width: number,
      height: number,
      mines: Set<number>,
      open: Set<number>,
      flags: Set<number> = new Set(),
    ): KnownBoardState => ({
      width,
      height,
      cellData: Array.from({length: width * height}, (_, i) => ({
        isMine: mines.has(i),
        openState: flags.has(i)
          ? OpenState.FLAGGED
          : open.has(i)
            ? OpenState.OPENED
            : OpenState.CLOSED,
      })),
    });

    // U-shaped opened zero component + unopened zero pocket + mine corner
    // (6x5): mines along bottom-right and a divider creating an opened U-zero
    // and an unopened bottom-left zero pocket (closedInOpenGroup === 0).
    const uMines = new Set([2, 8, 17, 29]);
    // Opened zero comp covers (0,0)-(0,2)-(1,2)-(2,2)-(3,2)-(3,1)-(3,0)? Wait:
    // just verify exact round-trip with both an opened and closed zero region.
    const uOpen = new Set([
      0, 1, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22,
      23, 24,
    ]);
    const uBoard = build(6, 5, uMines, uOpen);
    expect(decodeBoardState(encodeBoardState(uBoard))).toEqual(uBoard);

    // Closed zero pocket with a wrong flag adjacent to it (closedInOpenGroup === 0, wrongFlags === 1).
    const pocketMines = new Set([0, 4, 5, 29]);
    const pocketOpen = new Set([1, 2, 3, 6, 7, 8, 9, 10, 11]);
    const pocketBoard = build(6, 5, pocketMines, pocketOpen, new Set([12]));
    expect(decodeBoardState(encodeBoardState(pocketBoard))).toEqual(
      pocketBoard,
    );

    // Non-standard board where a closed cell sits to the W of an opened zero
    // (so only E/S/SE/SW sees the opened zero; tests closedInOpenGroup > 0 clamping).
    const nonStdMines = new Set([19]);
    const nonStdOpen = new Set([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    const nonStd = build(5, 4, nonStdMines, nonStdOpen);
    expect(decodeBoardState(encodeBoardState(nonStd))).toEqual(nonStd);

    // Same non-standard case combined with a wrong flag.
    const nonStdFlag = build(5, 4, nonStdMines, nonStdOpen, new Set([12]));
    expect(decodeBoardState(encodeBoardState(nonStdFlag))).toEqual(nonStdFlag);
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

  it('round-trips ViewBoardState across no-flag deductions, pairwise contradictions, and invalid boards', () => {
    // 1. Valid no-flag board exercising single & pair propagation
    const noFlag: ViewBoardState = {
      width: 5,
      height: 4,
      mineCount: 4,
      cells: [
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(noFlag))).toEqual(noFlag);

    // 2. Invalid board: impossible corner 8
    const impossible: ViewBoardState = {
      width: 3,
      height: 3,
      mineCount: 2,
      cells: [
        {kind: 'opened', adjacentMines: 8},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'flag'},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(impossible))).toEqual(impossible);

    // 3. Invalid board: pairwise contradiction (1 and 3 sharing 2 unknowns)
    const pairConflict: ViewBoardState = {
      width: 3,
      height: 2,
      mineCount: 2,
      cells: [
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 3},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 0},
      ],
    };
    expect(decodeView(encodeView(pairConflict))).toEqual(pairConflict);

    // 4. Invalid board: flag adjacent to an opened zero + zero mineCount
    const flagNextToZero: ViewBoardState = {
      width: 3,
      height: 2,
      mineCount: 0,
      cells: [
        {kind: 'opened', adjacentMines: 0},
        {kind: 'flag'},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(flagNextToZero))).toEqual(flagNextToZero);

    // 5. All-opened board with a wrong flag (remUnknown === 0, inconsistent)
    const noUnknowns: ViewBoardState = {
      width: 2,
      height: 2,
      mineCount: 1,
      cells: [
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'flag'},
      ],
    };
    expect(decodeView(encodeView(noUnknowns))).toEqual(noUnknowns);

    // 6. mineCount: 0 with a flag (matches ASCII import before mine count is resolved)
    const zeroMinesWithFlag: ViewBoardState = {
      width: 3,
      height: 3,
      mineCount: 0,
      cells: [
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'flag'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(zeroMinesWithFlag))).toEqual(
      zeroMinesWithFlag,
    );
  });

  it('round-trips 2p+FM ViewBoardState with closedInZeroGroup, wrongFlags, walls, and exposed mines', () => {
    // 1. Valid board with closedInZeroGroup > 0 (unopened cell adjacent to opened 0).
    const closedZero: ViewBoardState = {
      width: 4,
      height: 3,
      mineCount: 1,
      cells: [
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'}, // closed cell touching opened 0
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(closedZero))).toEqual(closedZero);

    // 2. Valid revealed numbers with wrong flags (one on safe frontier cell, one in interior).
    const wrongFlags: ViewBoardState = {
      width: 5,
      height: 4,
      mineCount: 4,
      cells: [
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'flag'}, // safe frontier wrong flag (real mine is at (2,1))
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'flag'}, // interior flag
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(wrongFlags))).toEqual(wrongFlags);

    // 3. Valid board with walls, exposed mines, and flags (folded into Pass 1).
    const wallsAndMines: ViewBoardState = {
      width: 4,
      height: 3,
      mineCount: 3,
      cells: [
        {kind: 'wall'},
        {kind: 'mine'},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'flag'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'opened', adjacentMines: 2},
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
        {kind: 'wall'},
      ],
    };
    expect(decodeView(encodeView(wallsAndMines))).toEqual(wallsAndMines);

    // 4. Invalid board with walls and exposed mines (exercises unified Pass 1 + numbers Pass 2 fallback).
    const invalidWithWalls: ViewBoardState = {
      width: 3,
      height: 3,
      mineCount: 2,
      cells: [
        {kind: 'wall'},
        {kind: 'opened', adjacentMines: 8},
        {kind: 'mine'},
        {kind: 'opened', adjacentMines: 0},
        {kind: 'unknown'},
        {kind: 'flag'},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'wall'},
      ],
    };
    expect(decodeView(encodeView(invalidWithWalls))).toEqual(invalidWithWalls);

    // 5. All-closed board with a flag and zero mineCount.
    const allClosedFlag: ViewBoardState = {
      width: 3,
      height: 2,
      mineCount: 0,
      cells: [
        {kind: 'unknown'},
        {kind: 'flag'},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'unknown'},
        {kind: 'unknown'},
      ],
    };
    expect(decodeView(encodeView(allClosedFlag))).toEqual(allClosedFlag);

    // 6. Won no-flag board (every remaining closed cell is a mine; expScale = 0).
    const w = 10;
    const h = 10;
    const mineSet = new Set([
      2, 17, 23, 31, 44, 58, 62, 75, 81, 89, 94, 5, 11, 29, 36, 48, 52, 67, 79,
      90,
    ]);
    const wonNoFlagCells: ViewCell[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (mineSet.has(idx)) {
          wonNoFlagCells.push({kind: 'unknown'});
        } else {
          let adj = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                if (mineSet.has(ny * w + nx)) adj++;
              }
            }
          }
          wonNoFlagCells.push({kind: 'opened', adjacentMines: adj});
        }
      }
    }
    const wonNoFlag: ViewBoardState = {
      width: w,
      height: h,
      mineCount: mineSet.size,
      cells: wonNoFlagCells,
    };
    const wonNoFlagEncoded = encodeView(wonNoFlag);
    expect(decodeView(wonNoFlagEncoded)).toEqual(wonNoFlag);
    // Scattered 20 mines in 100 cells has entropy ~72.2 bits (~12 base64 chars);
    // without dampening, P1_EXP_NO_FLAG inflates this well past 20 chars.
    expect(wonNoFlagEncoded.length).toBeLessThanOrEqual(20);
  });

  it('round-trips HighlightBoardState via encodeHighlights and decodeHighlights', () => {
    // Empty highlight layer returns undefined so `h=` is omitted from URLs.
    const empty: HighlightBoardState = {
      width: 4,
      height: 4,
      cells: Array.from({length: 16}, () => ({kind: 'none'})),
    };
    expect(encodeHighlights(empty)).toBeUndefined();

    // Mixed single and dual highlights (including counts > 16 to exercise BitExtendedCoder(3)).
    const cells: HighlightCell[] = Array.from({length: 40}, (_, i) => {
      if (i < 20) return {kind: 'single', color: 3};
      if (i < 25) return {kind: 'dual', primary: 1, secondary: 6};
      if (i === 30) return {kind: 'single', color: 7};
      return {kind: 'none'};
    });
    const mixed: HighlightBoardState = {width: 8, height: 5, cells};
    const encoded = encodeHighlights(mixed);
    expect(encoded).toBeDefined();
    expect(decodeHighlights(encoded!, mixed.width, mixed.height)).toEqual(
      mixed,
    );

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
    expect(
      decodeHighlights(
        encodeHighlights(allHighlighted)!,
        allHighlighted.width,
        allHighlighted.height,
      ),
    ).toEqual(allHighlighted);

    // 5-cell example: 3 green, 2 red, no secondary, on an Expert 30x16 board.
    const fiveCells: HighlightCell[] = Array.from({length: 30 * 16}, () => ({
      kind: 'none',
    }));
    fiveCells[10] = {kind: 'single', color: 2};
    fiveCells[11] = {kind: 'single', color: 2};
    fiveCells[12] = {kind: 'single', color: 2};
    fiveCells[100] = {kind: 'single', color: 0};
    fiveCells[200] = {kind: 'single', color: 0};
    const fiveState: HighlightBoardState = {
      width: 30,
      height: 16,
      cells: fiveCells,
    };
    const fiveEnc = encodeHighlights(fiveState)!;
    expect(decodeHighlights(fiveEnc, 30, 16)).toEqual(fiveState);
    // ~3b version + ~13.5b header + ~37.5b body = ~54 bits (~9 chars), no dimensions.
    expect(fiveEnc.length).toBeLessThanOrEqual(11);

    // Shared secondary color across multiple primaries.
    const sharedSecCells: HighlightCell[] = Array.from({length: 20}, () => ({
      kind: 'none',
    }));
    for (let i = 0; i < 4; i++) {
      sharedSecCells[i] = {kind: 'dual', primary: 0, secondary: 4};
      sharedSecCells[i + 4] = {kind: 'dual', primary: 1, secondary: 4};
      sharedSecCells[i + 8] = {kind: 'dual', primary: 2, secondary: 4};
    }
    // Single primary color matching secondary color forces eligibleSecondary === 0 on that cell.
    sharedSecCells[15] = {kind: 'single', color: 4};
    const sharedSec: HighlightBoardState = {
      width: 5,
      height: 4,
      cells: sharedSecCells,
    };
    expect(decodeHighlights(encodeHighlights(sharedSec)!, 5, 4)).toEqual(
      sharedSec,
    );

    // Random highlight boards round-trip cleanly (dual cells always have primary !== secondary).
    for (let s = 0; s < 25; s++) {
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
        const primary = testRandom.getRandomInteger(8) as HighlightColorIndex;
        const offset = testRandom.getRandomInteger(7, 1);
        const secondary = ((primary + offset) % 8) as HighlightColorIndex;
        return {kind: 'dual', primary, secondary};
      });
      const state: HighlightBoardState = {width, height, cells: randCells};
      const enc = encodeHighlights(state);
      if (enc === undefined) {
        expect(randCells.every(c => c.kind === 'none')).toBeTrue();
      } else {
        expect(decodeHighlights(enc, width, height)).toEqual(state);
      }
    }
  });

  it('encodes startPos inside s= for start-only, state-only, and combined boards', () => {
    const base: KnownBoardState = {
      width: 30,
      height: 16,
      cellData: Array.from({length: 30 * 16}, (_, i) => ({
        isMine: i % 5 === 0 && i < 99 * 5,
        openState: OpenState.CLOSED,
      })),
    };

    // 1. Start-only (no opened cells): compact s= with no MineTally.
    const startOnlyEnc = encodeBoardState({...base, startPos: {x: 15, y: 8}});
    expect(startOnlyEnc.viewState).toBeDefined();
    expect(startOnlyEnc.viewState).toBe(
      encodeStartState(30, 16, {x: 15, y: 8}),
    );
    // 3b version + 4.32b hasStart + 1b hasState + 8.9b index = ~17.2 bits -> 3 chars.
    expect(startOnlyEnc.viewState!.length).toBeLessThanOrEqual(4);
    const startOnlyDec = decodeBoardState(startOnlyEnc);
    expect(startOnlyDec.startPos).toEqual({x: 15, y: 8});
    expect(
      startOnlyDec.cellData.every(
        c => (c.openState ?? OpenState.CLOSED) === OpenState.CLOSED,
      ),
    ).toBeTrue();

    // 2. State-only (no startPos): round-trips without startPos.
    const stateOnly: KnownBoardState = {
      ...base,
      cellData: base.cellData.map((c, i) => ({
        ...c,
        openState:
          i === 2
            ? OpenState.OPENED
            : i === 0
              ? OpenState.FLAGGED
              : OpenState.CLOSED,
      })),
    };
    const stateOnlyDec = decodeBoardState(encodeBoardState(stateOnly));
    expect(stateOnlyDec.startPos).toBeUndefined();
    expect(stateOnlyDec.cellData[2].openState).toBe(OpenState.OPENED);
    expect(stateOnlyDec.cellData[0].openState).toBe(OpenState.FLAGGED);

    // 3. Both startPos and open states.
    const both: KnownBoardState = {
      ...stateOnly,
      startPos: {x: 29, y: 15},
    };
    const bothDec = decodeBoardState(encodeBoardState(both));
    expect(bothDec.startPos).toEqual({x: 29, y: 15});
    expect(bothDec.cellData[2].openState).toBe(OpenState.OPENED);
    expect(bothDec.cellData[0].openState).toBe(OpenState.FLAGGED);

    // 4. Neither startPos nor open states omits s=.
    expect(encodeBoardState(base).viewState).toBeUndefined();

    // 5. Out-of-bounds startPos is ignored.
    expect(encodeStartState(30, 16, {x: 30, y: 0})).toBeUndefined();
    expect(encodeStartState(30, 16, {x: -1, y: 0})).toBeUndefined();
  });

  // ===========================================================================
  // V0 CANONICAL GOLDEN TESTS — FROZEN WIRE FORMAT. DO NOT MODIFY OR UPDATE!
  //
  // Every string below represents a locked V0 URL/storage encoding shipped to
  // users. If ANY test in this block fails:
  //
  //   1. DO NOT "update the expected string" to make the test pass!
  //      Arithmetic coding is sensitive to even a 1e-6 probability change, so
  //      changing a V0 encoder breaks all existing shared links in the wild.
  //   2. Revert the V0 behavior change.
  //   3. If a format change is genuinely intended, add a new coder class and
  //      append it as V1 in the relevant `VersionedCoder([...])` array while
  //      keeping these V0 golden tests passing unchanged for decoding/back-compat.
  //
  // Note: `t=` and `elapsedTime` are unversioned and equally frozen.
  // ===========================================================================
  describe('V0 canonical golden encodings (FROZEN — DO NOT MODIFY)', () => {
    const begMines = new Set([0, 8, 19, 27, 40, 44, 55, 63, 72, 80]);
    const begBoard: KnownBoardState = {
      width: 9,
      height: 9,
      cellData: Array.from({length: 81}, (_, i) => ({
        isMine: begMines.has(i),
      })),
    };

    const begOpen: KnownBoardState = {
      width: 9,
      height: 9,
      cellData: begBoard.cellData.map((c, i) => ({
        ...c,
        openState:
          i === 0
            ? OpenState.FLAGGED
            : (i >= 10 && i <= 14) || i === 20 || i === 21
              ? OpenState.OPENED
              : OpenState.CLOSED,
      })),
    };

    it('matches V0 b= golden encodings (Beginner, Expert, custom with walls)', () => {
      const goldenBeg = 'QvxqnsbV';
      expect(encodeBoardId(begBoard)).toBe(goldenBeg);
      expect(decodeBoardId(goldenBeg)).toEqual(begBoard);

      const expMines = new Set<number>();
      for (let k = 0; expMines.size < 99; k++) {
        expMines.add((k * 17 + 3) % (30 * 16));
      }
      const expBoard: KnownBoardState = {
        width: 30,
        height: 16,
        cellData: Array.from({length: 480}, (_, i) => ({
          isMine: expMines.has(i),
        })),
      };
      const goldenExp =
        'YtL1SlXzE484l8Xh17SUENQ9hGBW5KaezyRXCauxgoZAQGVUipG5cbs_uOZB';
      expect(encodeBoardId(expBoard)).toBe(goldenExp);
      expect(decodeBoardId(goldenExp)).toEqual(expBoard);

      const custBoard: KnownBoardState = {
        width: 6,
        height: 4,
        cellData: Array.from({length: 24}, (_, i) => ({
          isMine: i === 2 || i === 9 || i === 14 || i === 23,
          isWall: i === 0 || i === 11,
        })),
      };
      const goldenCust = 'gBZ9BdC';
      expect(encodeBoardId(custBoard)).toBe(goldenCust);
      const decodedCust = decodeBoardId(goldenCust);
      expect(decodedCust.width).toBe(6);
      expect(decodedCust.height).toBe(4);
      expect(
        decodedCust.cellData.map(c => ({isMine: c.isMine, isWall: !!c.isWall})),
      ).toEqual(
        custBoard.cellData.map(c => ({isMine: c.isMine, isWall: !!c.isWall})),
      );
    });

    it('matches V0 s= golden encodings (start-only, state-only, anomalous, combined)', () => {
      const goldenStartOnly = '4tc';
      expect(encodeStartState(30, 16, {x: 15, y: 8})).toBe(goldenStartOnly);
      const expMines = new Set<number>();
      for (let k = 0; expMines.size < 99; k++) {
        expMines.add((k * 17 + 3) % (30 * 16));
      }
      const expBoardId = encodeBoardId({
        width: 30,
        height: 16,
        cellData: Array.from({length: 480}, (_, i) => ({
          isMine: expMines.has(i),
        })),
      });
      const startOnlyDec = decodeBoardState({
        boardId: expBoardId,
        viewState: goldenStartOnly,
      });
      expect(startOnlyDec.startPos).toEqual({x: 15, y: 8});
      expect(
        startOnlyDec.cellData.every(
          c => (c.openState ?? OpenState.CLOSED) === OpenState.CLOSED,
        ),
      ).toBeTrue();

      const begBoardId = 'QvxqnsbV';
      const goldenStateOnly = 'A1oLXRLkC';
      expect(encodeViewState(begOpen)).toBe(goldenStateOnly);
      expect(
        decodeBoardState({boardId: begBoardId, viewState: goldenStateOnly}),
      ).toEqual(begOpen);

      const begAnom: KnownBoardState = {
        width: 9,
        height: 9,
        cellData: begBoard.cellData.map((c, i) => ({
          ...c,
          openState:
            i === 8
              ? OpenState.OPENED
              : i === 1
                ? OpenState.FLAGGED
                : i === 2
                  ? OpenState.OPENED
                  : OpenState.CLOSED,
        })),
      };
      const goldenAnom = 'A8cxoxD';
      expect(encodeViewState(begAnom)).toBe(goldenAnom);
      expect(
        decodeBoardState({boardId: begBoardId, viewState: goldenAnom}),
      ).toEqual(begAnom);

      const begBoth: KnownBoardState = {...begOpen, startPos: {x: 4, y: 4}};
      const goldenBoth = '4nR8yds9VoD';
      expect(encodeViewState(begBoth)).toBe(goldenBoth);
      expect(
        decodeBoardState({boardId: begBoardId, viewState: goldenBoth}),
      ).toEqual(begBoth);
    });

    it('matches V0 v= golden encodings (valid 2p+FM, invalid fallback, won no-flag)', () => {
      const vValid: ViewBoardState = {
        width: 4,
        height: 3,
        mineCount: 3,
        cells: [
          {kind: 'wall'},
          {kind: 'mine'},
          {kind: 'opened', adjacentMines: 2},
          {kind: 'flag'},
          {kind: 'opened', adjacentMines: 1},
          {kind: 'opened', adjacentMines: 2},
          {kind: 'opened', adjacentMines: 2},
          {kind: 'unknown'},
          {kind: 'opened', adjacentMines: 0},
          {kind: 'opened', adjacentMines: 1},
          {kind: 'unknown'},
          {kind: 'wall'},
        ],
      };
      const goldenValid = 'AhYR1Ud7SX';
      expect(encodeView(vValid)).toBe(goldenValid);
      expect(decodeView(goldenValid)).toEqual(vValid);

      const vInvalid: ViewBoardState = {
        width: 3,
        height: 3,
        mineCount: 2,
        cells: [
          {kind: 'wall'},
          {kind: 'opened', adjacentMines: 8},
          {kind: 'mine'},
          {kind: 'opened', adjacentMines: 0},
          {kind: 'unknown'},
          {kind: 'flag'},
          {kind: 'unknown'},
          {kind: 'unknown'},
          {kind: 'wall'},
        ],
      };
      const goldenInvalid = 'ABYBTgFlZRiD';
      expect(encodeView(vInvalid)).toBe(goldenInvalid);
      expect(decodeView(goldenInvalid)).toEqual(vInvalid);

      const w = 10;
      const h = 10;
      const ms = new Set([
        2, 17, 23, 31, 44, 58, 62, 75, 81, 89, 94, 5, 11, 29, 36, 48, 52, 67,
        79, 90,
      ]);
      const vWonCells: ViewCell[] = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          if (ms.has(idx)) {
            vWonCells.push({kind: 'unknown'});
          } else {
            let adj = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = x + dx;
                const ny = y + dy;
                if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                  if (ms.has(ny * w + nx)) adj++;
                }
              }
            }
            vWonCells.push({kind: 'opened', adjacentMines: adj});
          }
        }
      }
      const vWon: ViewBoardState = {
        width: w,
        height: h,
        mineCount: ms.size,
        cells: vWonCells,
      };
      const goldenWon = 'gEAYq5YXVUTdD5ckAE';
      expect(encodeView(vWon)).toBe(goldenWon);
      expect(decodeView(goldenWon)).toEqual(vWon);
    });

    it('matches V0 h= golden encodings (multi-color and dual shared-secondary)', () => {
      const hl1: HighlightCell[] = Array.from({length: 30 * 16}, () => ({
        kind: 'none',
      }));
      hl1[10] = {kind: 'single', color: 2};
      hl1[11] = {kind: 'single', color: 2};
      hl1[12] = {kind: 'single', color: 2};
      hl1[100] = {kind: 'single', color: 0};
      hl1[200] = {kind: 'single', color: 0};
      const hl1State: HighlightBoardState = {width: 30, height: 16, cells: hl1};
      const goldenHl1 = 'g4jI_MJKCC';
      expect(encodeHighlights(hl1State)).toBe(goldenHl1);
      expect(decodeHighlights(goldenHl1, 30, 16)).toEqual(hl1State);

      const hl2: HighlightCell[] = Array.from({length: 20}, () => ({
        kind: 'none',
      }));
      for (let i = 0; i < 4; i++) {
        hl2[i] = {kind: 'dual', primary: 0, secondary: 4};
        hl2[i + 4] = {kind: 'dual', primary: 1, secondary: 4};
        hl2[i + 8] = {kind: 'dual', primary: 2, secondary: 4};
      }
      hl2[15] = {kind: 'single', color: 4};
      const hl2State: HighlightBoardState = {width: 5, height: 4, cells: hl2};
      const goldenHl2 = 'g9Bv1WVgzACTp';
      expect(encodeHighlights(hl2State)).toBe(goldenHl2);
      expect(decodeHighlights(goldenHl2, 5, 4)).toEqual(hl2State);
    });

    it('matches V0 t= and elapsedTime golden encodings', () => {
      const paused = {accumulatedElapsedTime: 42150};
      expect(encodeTiming(paused)).toBe('bKpA');
      expect(decodeTiming('bKpA')).toEqual(paused);

      const running = {
        accumulatedElapsedTime: 12345,
        startTime: Date.UTC(2026, 11, 26, 18, 0, 0),
      };
      expect(encodeTiming(running)).toBe('nDMg_7ESUrF');
      expect(decodeTiming('nDMg_7ESUrF')).toEqual(running);

      expect(encodeElapsedTime(98765)).toBe('NHY');
      expect(decodeElapsedTime('NHY')).toBe(98765);
    });
  });
});
