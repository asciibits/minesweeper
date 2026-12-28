import * as fs from 'node:fs';
import * as path from 'node:path';
import {initSync} from 'minesweeper_solver_wasm';
import {BoardEventType, OpeningRestrictions} from './game_engine.js';
import {
  OpenState,
  decodeBoardState,
  encodeBoardState,
} from './minesweeper_storage.js';
import {WasmGameEngine} from './wasm_game_engine.js';

describe('WasmGameEngine', () => {
  beforeAll(() => {
    const wasmPath = path.resolve(
      'node_modules/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm',
    );
    initSync({module: fs.readFileSync(wasmPath)});
  });

  it('defers mine generation until openCell and respects ZERO opening', () => {
    const engine = new WasmGameEngine();
    engine.reset({
      width: 5,
      height: 5,
      mines: 16,
      initialClick: OpeningRestrictions.ZERO,
    });

    engine.pressCellOrChord({x: 0, y: 0}, true);
    engine.pressCellOrChord({x: 0, y: 0}, false);
    engine.setCellFlagged({x: 1, y: 1}, true);
    expect(engine.getMinesRemaining()).toBe(15);

    engine.openCell({x: 3, y: 3});
    const center = engine.getCellState({x: 3, y: 3});
    expect(center.isOpened).toBeTrue();
    expect(center.value).toBe(0);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        expect(engine.getCellState({x: 3 + dx, y: 3 + dy}).isOpened).toBeTrue();
      }
    }
    expect(engine.isStarted()).toBeTrue();
  });

  it('supports chording, state round-trip, and undo clearCellStates', () => {
    const engine = new WasmGameEngine();
    const events: BoardEventType[] = [];
    engine.addBoardListener(e => events.push(e.type));

    // Deterministic 3x3 board with 1 mine at (0, 0).
    engine.applyBoardState({
      width: 3,
      height: 3,
      elapsedTime: 1200,
      cellData: [
        {isMine: true, openState: OpenState.FLAGGED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });

    expect(engine.getCellState({x: 0, y: 0}).isFlagged).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).value).toBe(1);
    expect(engine.getMinesRemaining()).toBe(0);

    // Chording (1, 0) opens all remaining safe cells and wins the game.
    engine.chordCell({x: 1, y: 0});
    expect(engine.isComplete()).toBeTrue();
    expect(events).toContain(BoardEventType.COMPLETE);

    const exported = engine.getBoardState();
    expect(exported.width).toBe(3);
    expect(exported.height).toBe(3);
    expect(exported.cellData[0].isMine).toBeTrue();
    expect(exported.cellData[8].openState).toBe(OpenState.OPENED);

    engine.clearCellStates();
    expect(engine.isComplete()).toBeFalse();
    expect(engine.getCellState({x: 1, y: 0}).isOpened).toBeFalse();
    expect(engine.getCellState({x: 0, y: 0}).isFlagged).toBeFalse();
  });

  it('handles explosion and exposeExplodedBoard', () => {
    const engine = new WasmGameEngine();
    engine.applyBoardState({
      width: 2,
      height: 2,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.FLAGGED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });

    engine.openCell({x: 0, y: 0});
    expect(engine.isExploded()).toBeTrue();

    engine.exposeExplodedBoard();
    expect(engine.getCellState({x: 0, y: 0}).isWrong).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 0, y: 1}).isWrong).toBeTrue();
  });

  it('respects NO_MINE and ANY opening styles and round-trips through storage', () => {
    const engine = new WasmGameEngine();
    engine.reset({
      width: 6,
      height: 6,
      mines: 10,
      initialClick: OpeningRestrictions.NO_MINE,
    });
    engine.openCell({x: 2, y: 2});
    expect(engine.getCellState({x: 2, y: 2}).isOpened).toBeTrue();
    expect(engine.isExploded()).toBeFalse();

    const encoded = encodeBoardState(engine.getBoardState());
    const decoded = decodeBoardState(encoded);
    const restored = new WasmGameEngine();
    restored.applyBoardState(decoded, {DECODING: true});
    expect(restored.getWidth()).toBe(6);
    expect(restored.getHeight()).toBe(6);
    expect(restored.getMineCount()).toBe(10);
    expect(restored.getCellState({x: 2, y: 2}).isOpened).toBeTrue();

    restored.reset({
      width: 4,
      height: 4,
      mines: 4,
      initialClick: OpeningRestrictions.ANY,
    });
    expect(restored.getWidth()).toBe(4);
    expect(restored.getHeight()).toBe(4);
    expect(restored.getMineCount()).toBe(4);
  });

  it('uses BoardHunter when boardCriteria is active', () => {
    const engine = new WasmGameEngine();
    engine.reset({
      width: 9,
      height: 9,
      mines: 10,
      initialClick: OpeningRestrictions.ZERO,
      boardCriteria: {
        noGuess: true,
        minDifficulty: 0,
        maxDifficulty: 25,
        levelRules: {2: 'PROHIBITED'},
      },
    });

    engine.openCell({x: 4, y: 4});
    expect(engine.getCellState({x: 4, y: 4}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 4, y: 4}).value).toBe(0);
    expect(engine.isExploded()).toBeFalse();
  });

  it('coerces un-inferred cells in HEAVEN and HELL fate modes', () => {
    // 4x1 board with 1 mine at (2,0) and (1,0) opened (=1), leaving (0,0) and (2,0) un-inferred.
    const makeBoard = () => [
      {isMine: false, openState: OpenState.CLOSED},
      {isMine: false, openState: OpenState.OPENED},
      {isMine: true, openState: OpenState.CLOSED},
      {isMine: false, openState: OpenState.CLOSED},
    ];

    const heaven = new WasmGameEngine();
    heaven.setFateMode('HEAVEN');
    heaven.applyBoardState({width: 4, height: 1, cellData: makeBoard()});
    heaven.openCell({x: 2, y: 0});
    expect(heaven.isExploded()).toBeFalse();
    expect(heaven.getCellState({x: 2, y: 0}).isOpened).toBeTrue();

    const hellSafe = new WasmGameEngine();
    hellSafe.setFateMode('HELL');
    hellSafe.applyBoardState({width: 4, height: 1, cellData: makeBoard()});
    // (3,0) is inferred safe (1 mine must be in {(0,0), (2,0)}), so HELL still opens it safely.
    hellSafe.openCell({x: 3, y: 0});
    expect(hellSafe.isExploded()).toBeFalse();

    const hellMine = new WasmGameEngine();
    hellMine.setFateMode('HELL');
    hellMine.applyBoardState({width: 4, height: 1, cellData: makeBoard()});
    // (0,0) is un-inferred and currently safe, so HELL coerces it to a mine.
    hellMine.openCell({x: 0, y: 0});
    expect(hellMine.isExploded()).toBeTrue();
  });

  it('initializes from ViewBoardState via Game.from_mine_field', () => {
    const engine = new WasmGameEngine();
    engine.applyViewBoardState({
      width: 4,
      height: 1,
      mineCount: 1,
      cells: [
        {kind: 'unknown'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'flag'},
        {kind: 'opened', adjacentMines: 0},
      ],
    });
    expect(engine.getMinesRemaining()).toBe(0);
    expect(engine.getCellState({x: 1, y: 0}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).value).toBe(1);
    expect(engine.getCellState({x: 2, y: 0}).isFlagged).toBeTrue();
    expect(engine.getCellState({x: 3, y: 0}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 3, y: 0}).value).toBe(0);
  });

  it('getPlayerHint and autoPlayUntil solve single and chord moves and stop on target level', () => {
    // 4x1 board with 1 mine at (2,0): (0,0)=0 and (1,0)=1 opened, leaving (3,0) deduced safe at
    // EndgameMineCount (level 3) as a single-cell opening.
    const engine = new WasmGameEngine();
    engine.applyBoardState({
      width: 4,
      height: 1,
      cellData: [
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });

    const hint = engine.getPlayerHint();
    expect(hint?.isLogical).toBeTrue();
    expect(hint?.isChord).toBeFalse();
    expect(hint?.level).toBe(3);
    expect(hint?.position).toEqual({x: 3, y: 0});
    expect(hint?.mines).toEqual([]);

    // Stopping at EndgameMineCount (>= 3) should leave the move unplayed.
    expect(engine.autoPlayUntil(3)).toBe(0);
    expect(engine.isComplete()).toBeFalse();

    // Allowing EndgameMineCount (stop at Triple Linear >= 4) opens (3,0) and wins.
    const moves = engine.autoPlayUntil(4);
    expect(moves).toBe(1);
    expect(engine.isComplete()).toBeTrue();

    // 4x3 board with mines at (0,0) and (2,2): Basic deduces (0,0) via (0,1)=1, and (1,0)=1 can
    // be chorded after flagging (0,0) to open (2,0) and (2,1).
    const chordEngine = new WasmGameEngine();
    chordEngine.applyBoardState({
      width: 4,
      height: 3,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });
    // Single hint (HintOptions.easiest) recommends opening safe cell directly without chords.
    const easiestHint = chordEngine.getPlayerHint();
    expect(easiestHint?.isLogical).toBeTrue();
    expect(easiestHint?.isChord).toBeFalse();
    expect(easiestHint?.position).toEqual({x: 2, y: 0});
    expect(easiestHint?.mines).toEqual([]);

    // With chord strategy enabled (e.g. LOCAL), it recommends chording (1, 0) after flagging (0, 0).
    const chordHint = chordEngine.getPlayerHint({
      chordStrategy: 'LOCAL',
      includeRelatedMines: true,
      flagLevel: 'FULL_FLAGS',
    });
    expect(chordHint?.isLogical).toBeTrue();
    expect(chordHint?.isChord).toBeTrue();
    expect(chordHint?.level).toBe(1);
    expect(chordHint?.position).toEqual({x: 1, y: 0});
    expect(chordHint?.mines).toEqual([{x: 0, y: 0}]);

    expect(chordEngine.getDirectBasicMines()).toEqual([{x: 0, y: 0}]);

    expect(
      chordEngine.autoPlayUntil(2, {
        chordStrategy: 'LOCAL',
        includeRelatedMines: true,
        flagLevel: 'FULL_FLAGS',
      }),
    ).toBeGreaterThanOrEqual(1);
    expect(chordEngine.getCellState({x: 0, y: 0}).isFlagged).toBeTrue();
    expect(chordEngine.getCellState({x: 2, y: 0}).isOpened).toBeTrue();
    expect(chordEngine.getCellState({x: 2, y: 1}).isOpened).toBeTrue();
  });

  it('respects AutoPlayConfig flagLevel options (NO_FLAGS and FULL_FLAGS)', () => {
    // 4x1 board: (0,0)=0 and (1,0)=1 opened, (2,0) is mine, (3,0) safe.
    // Basic forces mine at (2,0), and EndgameMineCount (level 3) solves (3,0).
    const noFlagsEngine = new WasmGameEngine();
    noFlagsEngine.applyBoardState({
      width: 4,
      height: 1,
      cellData: [
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });

    // With NO_FLAGS, moves are played but no mine is ever flagged.
    const moves = noFlagsEngine.autoPlayUntil(4, {
      chordStrategy: 'NONE',
      includeRelatedMines: false,
      flagLevel: 'NO_FLAGS',
    });
    expect(moves).toBe(1);
    expect(noFlagsEngine.getCellState({x: 3, y: 0}).isOpened).toBeTrue();
    expect(noFlagsEngine.getCellState({x: 2, y: 0}).isFlagged).toBeFalse();

    // With FULL_FLAGS, the direct basic mine at (2,0) is flagged.
    const fullFlagsEngine = new WasmGameEngine();
    fullFlagsEngine.applyBoardState({
      width: 4,
      height: 1,
      cellData: [
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });
    const fullMoves = fullFlagsEngine.autoPlayUntil(4, {
      chordStrategy: 'NONE',
      includeRelatedMines: false,
      flagLevel: 'FULL_FLAGS',
    });
    expect(fullMoves).toBe(1);
    expect(fullFlagsEngine.getCellState({x: 3, y: 0}).isOpened).toBeTrue();
    expect(fullFlagsEngine.getCellState({x: 2, y: 0}).isFlagged).toBeTrue();
  });

  it('getDirectBasicMines detects unflagged basic mines and clears upon flagging', () => {
    // 3x3 board with 1 mine at (0, 0): (0,1)=1, (1,1)=1, (1,0)=1 opened, (2,2) closed safe.
    // (0, 0) is directly forced by Basic clue logic.
    const engine = new WasmGameEngine();
    engine.applyBoardState({
      width: 3,
      height: 3,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });

    const directMines = engine.getDirectBasicMines();
    expect(directMines).toEqual([{x: 0, y: 0}]);

    // Flagging the cell removes it from unflagged direct basic mines.
    engine.setCellFlagged({x: 0, y: 0}, true);
    expect(engine.getCellState({x: 0, y: 0}).isFlagged).toBeTrue();
    expect(engine.getDirectBasicMines()).toEqual([]);
  });

  it('autoPlayUntil stops cleanly before a guess and auto-play clears wrong flags', () => {
    // 4x1 board with mines at (0,0) and (3,0) and (1,0) opened: next move is a 50/50 guess.
    const guessEngine = new WasmGameEngine();
    guessEngine.applyBoardState({
      width: 4,
      height: 1,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: true, openState: OpenState.CLOSED},
      ],
    });
    const guessHint = guessEngine.getPlayerHint();
    expect(guessHint?.isLogical).toBeFalse();
    expect(guessHint?.isChord).toBeFalse();
    expect(guessEngine.autoPlayUntil(9)).toBe(0);
    expect(guessEngine.isExploded()).toBeFalse();

    // Wrong flag on a safe cell is cleared by openAutoPlayCell.
    const flagEngine = new WasmGameEngine();
    flagEngine.applyBoardState({
      width: 3,
      height: 1,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.FLAGGED},
      ],
    });
    flagEngine.openAutoPlayCell({x: 2, y: 0});
    expect(flagEngine.getCellState({x: 2, y: 0}).isFlagged).toBeFalse();
    expect(flagEngine.getCellState({x: 2, y: 0}).isOpened).toBeTrue();

    // Wrong flag on a safe neighbor is cleared by chordAutoPlayCell.
    const chordFlagEngine = new WasmGameEngine();
    chordFlagEngine.applyBoardState({
      width: 3,
      height: 1,
      cellData: [
        {isMine: true, openState: OpenState.FLAGGED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.FLAGGED},
      ],
    });
    chordFlagEngine.chordAutoPlayCell({x: 1, y: 0});
    expect(chordFlagEngine.getCellState({x: 2, y: 0}).isFlagged).toBeFalse();
    expect(chordFlagEngine.getCellState({x: 2, y: 0}).isOpened).toBeTrue();
    expect(chordFlagEngine.isComplete()).toBeTrue();
  });

  it('resets started, clock, and stats when applyBoardState reverts to unstarted', () => {
    const engine = new WasmGameEngine();
    engine.applyBoardState({
      width: 3,
      height: 1,
      elapsedTime: 2500,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.OPENED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });
    expect(engine.isStarted()).toBeTrue();
    expect(engine.getBoardStats()).toBeDefined();

    engine.applyBoardState({
      width: 3,
      height: 1,
      cellData: [
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });
    expect(engine.isStarted()).toBeFalse();
    expect(engine.getTimeElapsed()).toBe(0);
    expect(engine.getBoardStats()).toBeUndefined();
  });

  it('supports interior walls in applyBoardState, gameplay, stats, and completion', () => {
    const engine = new WasmGameEngine();
    engine.applyBoardState({
      width: 4,
      height: 1,
      cellData: [
        {isMine: false, isWall: true, openState: OpenState.CLOSED},
        {isMine: true, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
        {isMine: false, openState: OpenState.CLOSED},
      ],
    });
    expect(engine.getCellState({x: 0, y: 0}).isWall).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).isWall).toBeFalse();
    expect(engine.getMineCount()).toBe(1);

    // Walls cannot be opened or flagged.
    engine.openCell({x: 0, y: 0});
    expect(engine.getCellState({x: 0, y: 0}).isOpened).toBeFalse();
    expect(engine.isStarted()).toBeFalse();
    engine.setCellFlagged({x: 0, y: 0}, true);
    expect(engine.getCellState({x: 0, y: 0}).isFlagged).toBeFalse();
    expect(engine.getMinesRemaining()).toBe(1);

    // Opening (3,0) floods to (2,0) and completes without flagging the wall.
    engine.openCell({x: 3, y: 0});
    expect(engine.isComplete()).toBeTrue();
    expect(engine.getCellState({x: 2, y: 0}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 2, y: 0}).value).toBe(1);
    expect(engine.getCellState({x: 0, y: 0}).isOpened).toBeFalse();
    engine.exposeCompletedBoard();
    expect(engine.getCellState({x: 0, y: 0}).isFlagged).toBeFalse();
    expect(engine.getCellState({x: 1, y: 0}).isFlagged).toBeTrue();

    // Board stats evaluate cleanly with walls and getBoardState preserves walls.
    expect(engine.getBoardStats()?.bbbv).toBe(1);
    expect(engine.getBoardStats()?.difficultyScore).toBe(0);
    expect(engine.getBoardState().cellData[0].isWall).toBeTrue();

    // clearCellStates keeps walls intact.
    engine.clearCellStates();
    expect(engine.getCellState({x: 0, y: 0}).isWall).toBeTrue();
    expect(engine.getCellState({x: 3, y: 0}).isOpened).toBeFalse();
  });

  it('supports interior walls in applyViewBoardState while keeping flags distinct from mines', () => {
    const engine = new WasmGameEngine();
    engine.applyViewBoardState({
      width: 4,
      height: 1,
      mineCount: 1,
      cells: [
        {kind: 'wall'},
        {kind: 'opened', adjacentMines: 1},
        {kind: 'unknown'},
        {kind: 'flag'},
      ],
    });
    expect(engine.getCellState({x: 0, y: 0}).isWall).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).value).toBe(1);
    expect(engine.getCellState({x: 3, y: 0}).isFlagged).toBeTrue();
    expect(engine.getMinesRemaining()).toBe(0);
    expect(engine.getBoardState().cellData[0].isWall).toBeTrue();
    // Misplaced flag on safe (3,0) must NOT force a mine there.
    expect(engine.getBoardState().cellData[3].isMine).toBeFalse();
    expect(engine.getBoardState().cellData[2].isMine).toBeTrue();
  });

  it('preserves startPos and evaluates starting difficulty on applyBoardState', () => {
    const engine = new WasmGameEngine();
    // 4x2 board with mine at (0,0); (3,1) is a zero opening with difficulty 0.
    const cellData = Array.from({length: 8}, (_, i) => ({
      isMine: i === 0,
      openState: i === 7 ? OpenState.OPENED : OpenState.CLOSED,
    }));
    engine.applyBoardState({
      width: 4,
      height: 2,
      cellData,
      startPos: {x: 3, y: 1},
    });
    expect(engine.isStarted()).toBeTrue();
    expect(engine.getFirstClick()).toEqual({x: 3, y: 1});
    expect(engine.getBoardStats()?.difficultyScore).toBe(0);

    // Updating startPos on the same mine layout updates firstClick cleanly.
    engine.applyBoardState({
      width: 4,
      height: 2,
      cellData,
      startPos: {x: 1, y: 0},
    });
    expect(engine.getFirstClick()).toEqual({x: 1, y: 0});
    expect(engine.getBoardStats()?.difficultyScore).toBeDefined();

    // Unopened board clears firstClick and stats.
    engine.applyBoardState({
      width: 4,
      height: 2,
      cellData: cellData.map(c => ({...c, openState: OpenState.CLOSED})),
      startPos: {x: 3, y: 1},
    });
    expect(engine.getFirstClick()).toBeUndefined();
    expect(engine.getBoardStats()).toBeUndefined();
  });

  it('supports noGuess sampling in applyViewBoardState and fails on stalled guesses', () => {
    const engine = new WasmGameEngine();
    // Valid no-guess: 2x1, 1 mine, right cell opened as 1 -> left cell must be mine.
    engine.applyViewBoardState(
      {
        width: 2,
        height: 1,
        mineCount: 1,
        cells: [{kind: 'unknown'}, {kind: 'opened', adjacentMines: 1}],
      },
      undefined,
      {noGuess: true},
    );
    expect(engine.getBoardState().cellData[0].isMine).toBeTrue();
    expect(engine.getCellState({x: 1, y: 0}).isOpened).toBeTrue();

    // Stalled 50/50: 3x1, 1 mine, middle cell opened as 1 -> no logical safe move.
    expect(() =>
      engine.applyViewBoardState(
        {
          width: 3,
          height: 1,
          mineCount: 1,
          cells: [
            {kind: 'unknown'},
            {kind: 'opened', adjacentMines: 1},
            {kind: 'unknown'},
          ],
        },
        undefined,
        {noGuess: true},
      ),
    ).toThrowError(/No valid board/);

    // Direct noGuess load preserves exposed mines (does not cover them up).
    engine.applyViewBoardState(
      {
        width: 2,
        height: 1,
        mineCount: 1,
        cells: [{kind: 'mine'}, {kind: 'opened', adjacentMines: 1}],
      },
      undefined,
      {noGuess: true},
    );
    expect(engine.getCellState({x: 0, y: 0}).isOpened).toBeTrue();
    expect(engine.getCellState({x: 0, y: 0}).value).toBe(-2);
    expect(engine.isExploded()).toBeTrue();
  });
});
