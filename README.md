# minesweeper

Tools for practicing, playing, and analyzing the game of Minesweeper, powered by the Rust/WebAssembly [`minesweeper_solver`](https://github.com/asciibits/minesweeper_solver) engine.

## Play

Play online: <https://asciibits.github.io/minesweeper/>

## Features

- **Board Configuration:**
  - Standard presets: **Expert** (30×16, 99 mines), **Intermediate** (16×16, 40 mines), and **Beginner** (9×9, 10 mines).
  - Custom width, height, and mine count.
- **Opening Styles:**
  - **No Mine:** First click is guaranteed safe.
  - **Open Area:** First click always opens a blank region (zero).
  - **Possible Mine:** Purely random board; even the first click can be a mine.
- **Board Criteria & Multi-Worker Search:**
  - **No Guess:** Generates boards solvable entirely by logic without guessing.
  - **Multi-worker search:** Parallelizes board hunting across Web Workers with live progress, search-time estimation, **Cancel**, and **Use Hardest** fallback during long searches.
  - **3BV & WR min:** Filter by 3BV range, with optional world-record minimum 3BV enforcement on standard presets (Expert: 100, Intermediate: 30, Beginner: 2).
  - **Difficulty Score & Deduction Levels:** Filter by solver difficulty score (0–15) and require or prohibit specific deduction types (*Pair*, *Endgame Mine Count*, *Triple Linear*, *Triple Coupled*, *Bifurcation*, *Mine Count*, *Complex*).
- **Hints & Analysis:**
  - **Single hint**, **All inferences**, and **Probabilities** overlays triggered by configurable modifier hotkeys (`Shift`, `Ctrl`, `Alt`, `Meta`).
  - **Hint emoji:** Optional live reset-button face reflecting the easiest available move (Basic/Pair logic, harder logic, ≤30% guess, or >30% guess).
  - Displays **3BV** and **Difficulty** stats below the board after the first click.
- **Play Style & Controls:**
  - Configurable **Back-button undo**, **Single-click chord**, **Right-click chord**, and **Open on press**.
  - Full keyboard navigation (arrow keys + `Space`/`Enter` to open/chord, `F` to flag, `?`/`F1` for Help).
  - **Color Palette:** System, Light, and Dark themes.
  - **Board Builder:** Shareable URL state and a companion Board Builder page.

## Development

```shell
npm install
npm run build      # Compile TypeScript to lib/
npm run dist       # Bundle production assets to docs/
npm test           # Run Jasmine unit & smoke tests
npm run lint       # Run oxlint and Prettier checks
```
