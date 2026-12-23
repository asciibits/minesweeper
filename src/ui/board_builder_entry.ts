import initWasm from 'minesweeper_solver_wasm';
import {BoardBuilderController} from './board_builder.js';

/** Dedicated entry point for `ui/board_builder.html`. */
async function start(): Promise<void> {
  await initWasm();
  new BoardBuilderController(window);
}

if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    void start();
  });
}
