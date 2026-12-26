import {computeBoardNavTarget, isBoardNavKey} from './board_keyboard_nav.js';

function makeGrid(rows: string[]) {
  const height = rows.length;
  const width = rows[0].length;
  return {
    width,
    height,
    getToken: (x: number, y: number) => rows[y][x],
    isSkippable: (x: number, y: number) => rows[y][x] === '#',
  };
}

describe('board_keyboard_nav', () => {
  it('recognizes supported navigation keys', () => {
    for (const k of [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ]) {
      expect(isBoardNavKey(k)).toBeTrue();
    }
    expect(isBoardNavKey('Tab')).toBeFalse();
    expect(isBoardNavKey('h')).toBeFalse();
  });

  it('wraps unadorned arrows and skips skippable cells', () => {
    const g = makeGrid(['a#b', 'cde']);
    expect(
      computeBoardNavTarget({
        ...g,
        x: 0,
        y: 0,
        key: 'ArrowLeft',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 10,
      }),
    ).toEqual({x: 2, y: 0});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 0,
        y: 0,
        key: 'ArrowRight',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 10,
      }),
    ).toEqual({x: 2, y: 0});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 1,
        y: 1,
        key: 'ArrowDown',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 10,
      }),
    ).toEqual({x: 1, y: 1});
  });

  it('clamps Shift+Arrow at board edges', () => {
    const g = makeGrid(['abc', 'def']);
    expect(
      computeBoardNavTarget({
        ...g,
        x: 0,
        y: 0,
        key: 'ArrowLeft',
        ctrlKey: false,
        shiftKey: true,
        pageRows: 10,
      }),
    ).toEqual({x: 0, y: 0});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 2,
        y: 1,
        key: 'ArrowRight',
        ctrlKey: false,
        shiftKey: true,
        pageRows: 10,
      }),
    ).toEqual({x: 2, y: 1});
  });

  it('skips repeated values on Ctrl+Arrow and clamps at edges', () => {
    const g = makeGrid(['...11100.']);
    const move = (x: number, key: 'ArrowLeft' | 'ArrowRight') =>
      computeBoardNavTarget({
        ...g,
        x,
        y: 0,
        key,
        ctrlKey: true,
        shiftKey: false,
        pageRows: 10,
      });
    // From middle of '.' run -> first '1'.
    expect(move(1, 'ArrowRight')).toEqual({x: 3, y: 0});
    // From first '1' -> first '0'.
    expect(move(3, 'ArrowRight')).toEqual({x: 6, y: 0});
    // From last '.' -> clamps at right edge (never wraps).
    expect(move(8, 'ArrowRight')).toEqual({x: 8, y: 0});
    // Moving left from '0' run -> last '1'.
    expect(move(7, 'ArrowLeft')).toEqual({x: 5, y: 0});
    // Moving left from '.' run -> clamps at left edge.
    expect(move(2, 'ArrowLeft')).toEqual({x: 0, y: 0});
  });

  it('handles Ctrl+Arrow with skippable walls without wrapping', () => {
    const g = makeGrid(['..##..11']);
    expect(
      computeBoardNavTarget({
        ...g,
        x: 0,
        y: 0,
        key: 'ArrowRight',
        ctrlKey: true,
        shiftKey: false,
        pageRows: 10,
      }),
    ).toEqual({x: 6, y: 0});
  });

  it('handles Home, End, Ctrl+Home, Ctrl+End, PageUp, PageDown (uncapped)', () => {
    const rows = Array.from({length: 50}, (_, y) => `${y % 10}`.repeat(5));
    const g = makeGrid(rows);
    expect(
      computeBoardNavTarget({
        ...g,
        x: 3,
        y: 12,
        key: 'Home',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 0, y: 12});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 1,
        y: 12,
        key: 'End',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 4, y: 12});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 3,
        y: 12,
        key: 'Home',
        ctrlKey: true,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 0, y: 0});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 1,
        y: 12,
        key: 'End',
        ctrlKey: true,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 4, y: 49});
    // Uncapped PageDown jumps by full 35 rows.
    expect(
      computeBoardNavTarget({
        ...g,
        x: 2,
        y: 5,
        key: 'PageDown',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 2, y: 40});
    // Clamps at bottom/top edges.
    expect(
      computeBoardNavTarget({
        ...g,
        x: 2,
        y: 30,
        key: 'PageDown',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 2, y: 49});
    expect(
      computeBoardNavTarget({
        ...g,
        x: 2,
        y: 10,
        key: 'PageUp',
        ctrlKey: false,
        shiftKey: false,
        pageRows: 35,
      }),
    ).toEqual({x: 2, y: 0});
  });
});
