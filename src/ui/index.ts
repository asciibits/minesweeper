import {initUi} from './minesweeper_ui.js';

/** @file The master export file */
const win: Window | undefined =
  typeof window === 'undefined' ? undefined : window;

if (win) {
  win.addEventListener('load', () => {
    void initUi(win);
    if ('serviceWorker' in win.navigator) {
      // Register only when bundled alongside the page (docs/), not unbundled ui/ dev.
      const scriptDir = new URL('./', import.meta.url).pathname;
      const pageDir = new URL('./', win.location.href).pathname;
      if (scriptDir === pageDir) {
        void win.navigator.serviceWorker
          .register('./sw.js', {
            updateViaCache: 'none',
          })
          .catch(err => {
            console.debug('ServiceWorker registration skipped:', err);
          });
      }
    }
  });
}
