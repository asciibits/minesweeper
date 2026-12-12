import {initUi} from './minesweeper_ui.js';

/** @file The master export file */
const win: Window | undefined =
  typeof window === 'undefined' ? undefined : window;

if (win) {
  win.addEventListener('load', () => {
    void initUi(win);
  });
}
