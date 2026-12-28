import {
  KnownBoardState,
  OpenState,
  decodeBoardState,
  encodeBoardId,
  encodeViewState,
} from '../minesweeper/minesweeper_storage.js';
import {CachedDecoder} from './board_id_worker_entry.js';

function makeBoard(
  width: number,
  height: number,
  mineIndices: number[],
  openIndices: number[],
  wallIndices: number[] = [],
): KnownBoardState {
  const mines = new Set(mineIndices);
  const opens = new Set(openIndices);
  const walls = new Set(wallIndices);
  return {
    width,
    height,
    cellData: Array.from({length: width * height}, (_, idx) => ({
      isMine: !walls.has(idx) && mines.has(idx),
      isWall: walls.has(idx),
      openState: opens.has(idx) ? OpenState.OPENED : OpenState.CLOSED,
    })),
  };
}

describe('CachedDecoder', () => {
  it('re-encodes boardId when a closed cell changes mine status on a same-size board', () => {
    const decoder = new CachedDecoder();
    // Both boards share the same dimensions and the exact same opened safe cell (0).
    // Only closed cells swap mines — previously CachedDecoder skipped isMine checks
    // whenever openState matched, silently reusing boardA's boardId with boardB's viewState.
    const boardA = makeBoard(5, 5, [12, 13, 14], [0]);
    const boardB = makeBoard(5, 5, [18, 19, 24], [0]);

    const encA = decoder.encodeBoardState(boardA);
    const encB = decoder.encodeBoardState(boardB);

    expect(encA.boardId).toBe(encodeBoardId(boardA));
    expect(encB.boardId).toBe(encodeBoardId(boardB));
    expect(encB.boardId).not.toBe(encA.boardId);
    expect(encB.viewState).toBe(encodeViewState(boardB));

    const decodedB = decodeBoardState(encB);
    expect(decodedB.cellData.map(c => c.isMine)).toEqual(
      boardB.cellData.map(c => c.isMine),
    );
    expect(decodedB.cellData.map(c => c.openState)).toEqual(
      boardB.cellData.map(c => c.openState),
    );
  });

  it('re-encodes boardId when a new game opens safe cells that were closed safe cells in the previous game', () => {
    const decoder = new CachedDecoder();
    // Game 1 opens cell 0 and loses on mine at cell 24.
    const game1 = makeBoard(5, 5, [12, 13, 24], [0, 24]);
    // Game 2 has completely different mines (at 18, 19, 20), opens cells 0 and 1 (both safe in game 1).
    const game2 = makeBoard(5, 5, [18, 19, 20], [0, 1]);

    const enc1 = decoder.encodeBoardState(game1);
    const enc2 = decoder.encodeBoardState(game2);

    expect(enc2.boardId).toBe(encodeBoardId(game2));
    expect(enc2.boardId).not.toBe(enc1.boardId);
    const decoded2 = decodeBoardState(enc2);
    expect(decoded2.cellData.map(c => c.isMine)).toEqual(
      game2.cellData.map(c => c.isMine),
    );
  });

  it('re-encodes both boardId and viewState when walls change on a same-size board', () => {
    const decoder = new CachedDecoder();
    const boardA = makeBoard(5, 5, [12, 13], [0], []);
    const boardB = makeBoard(5, 5, [12, 13], [0], [6]);

    const encA = decoder.encodeBoardState(boardA);
    const encB = decoder.encodeBoardState(boardB);

    expect(encB.boardId).not.toBe(encA.boardId);
    expect(encB.boardId).toBe(encodeBoardId(boardB));
    expect(encB.viewState).toBe(encodeViewState(boardB));
  });

  it('still reuses cached boardId when only openState changes on the same board', () => {
    const decoder = new CachedDecoder();
    const step1 = makeBoard(5, 5, [12, 13, 24], [0]);
    const step2 = makeBoard(5, 5, [12, 13, 24], [0, 1, 2]);

    const enc1 = decoder.encodeBoardState(step1);
    const enc2 = decoder.encodeBoardState(step2);

    expect(enc2.boardId).toBe(enc1.boardId);
    expect(enc2.viewState).not.toBe(enc1.viewState);
    expect(enc2.viewState).toBe(encodeViewState(step2));
  });
});
