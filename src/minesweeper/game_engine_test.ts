import {MineBoardGameEngine, OpeningRestrictions} from './game_engine.js';

describe('MineBoardGameEngine', () => {
  it('defers DelayedMineField generation until openCell', () => {
    const engine = new MineBoardGameEngine();
    engine.reset({
      width: 5,
      height: 5,
      mines: 16,
      initialClick: OpeningRestrictions.ZERO,
    });

    // Pressing, flagging, or reading closed cell state must not materialize the
    // minefield before the first cell is actually opened.
    engine.pressCellOrChord({x: 0, y: 0}, true);
    engine.pressCellOrChord({x: 0, y: 0}, false);
    engine.setCellFlagged({x: 1, y: 1}, true);
    expect(engine.getCellState({x: 2, y: 2}).isOpened).toBeFalse();

    engine.openCell({x: 3, y: 3});
    const opened = engine.getCellState({x: 3, y: 3});
    expect(opened.isOpened).toBeTrue();
    expect(opened.value).toBe(0);
    // With 16 mines on a 5x5 board and a ZERO opening at (3, 3), all 9 cells
    // around (3, 3) are mine-free and opened.
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        expect(engine.getCellState({x: 3 + dx, y: 3 + dy}).isOpened).toBeTrue();
      }
    }
  });
});
