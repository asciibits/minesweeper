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
  - **Multi-worker search:** Parallelizes board hunting across Web Workers with live progress, search-time estimation, and **Stop & Play Best** / **Cancel** during long searches.
  - **3BV & WR min:** Filter by 3BV range, with optional world-record minimum 3BV enforcement on standard presets (Expert: 100, Intermediate: 30, Beginner: 2).
  - **Difficulty Score & Deduction Levels:** Filter by solver difficulty score (0–25) and require or prohibit specific deduction types (*Pair*, *Simple Mine Count*, *Triple Linear*, *Triple Coupled*, *Coupled Mine Count*, *Trial & Contradiction*, *Complex*).
- **Hints & Analysis:**
  - **Single hint**, **All inferences**, and **Probabilities** overlays triggered by `Shift`, `Ctrl`, and `Alt` (with `?` indicating estimated probabilities on overly complex frontiers).
  - **Hint emoji:** Optional live reset-button face reflecting the easiest available move (Basic/Pair logic, harder logic, ≤30% guess, >30% guess, or estimated probability).
  - Displays **3BV** and **Difficulty** stats below the board after the first click.
- **Fate Mode:**
  - **Heaven / Normal / Hell:** Optionally coerce un-inferred (ambiguous) cells to be safe (`Heaven`) or mines (`Hell`) when opened, with a brief `😵‍💫` indicator if resampling times out.
- **Pause & Help:**
  - **Pause mode:** Pause button and `P` hotkey (auto-pauses when a menu or Help is open; `Escape` or clicking the board resumes), hiding cell states and stopping the timer.
  - **Help & Sharing:** Quick Help popup (`?` / `F1`), full Help page (`help.html`) with visual Solve Level mini-boards, and a Share menu to copy links from the start or current state.
- **Play Style & Controls:**
  - Configurable **Back-button undo**, **Single-click chord**, **Right-click chord**, **Open on press**, and **Mobile / Touch Controls** (auto-enabled on mobile devices with manual override: bottom bar for Normal/Flag mode + tap-and-hold, persistent Hints toggle, and board zoom).
  - Full keyboard navigation (arrow keys + `Space`/`Enter` to open/chord, `F` to flag, `P` to pause, `?`/`F1` for Help).
  - **Color Palette:** System, Light, and Dark themes.
  - **Shareable URLs:** Share games from the start, current state, or visible state via URL.

## Development

```shell
npm install
npm run build      # Compile TypeScript to lib/
npm run dist       # Bundle production assets to docs/
npm test           # Run Jasmine unit & smoke tests
npm run lint       # Run oxlint and Prettier checks
```
