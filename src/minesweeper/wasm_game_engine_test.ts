import * as fs from 'node:fs';
import * as path from 'node:path';
import {initSync} from 'minesweeper_solver_wasm';
import {BoardEventType, OpeningRestrictions} from './game_engine.js';
import {OpenState} from './minesweeper_storage.js';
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
});
