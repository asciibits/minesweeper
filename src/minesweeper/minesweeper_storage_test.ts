import * as fs from 'node:fs';
import * as path from 'node:path';
import {initSync} from 'minesweeper_solver_wasm';
import {testRandom} from '../util/random.js';
import {
  KnownBoardState,
  KnownCell,
  ViewBoardState,
  encodeBoardState,
  encodeView,
  decodeBoardState,
  decodeView,
  OpenState,
  EncodedBoardState,
} from './minesweeper_storage.js';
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
  });
});
