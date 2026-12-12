import initWasm, {
  BoardConfig,
  BoardHunter,
  Dimensions,
  HuntProgress,
  Point,
  SolveLimits,
} from 'minesweeper_solver_wasm';
import {OpeningRestrictions} from '../minesweeper/game_engine.js';
import {
  HuntWorkerRequest,
  HuntWorkerResponse,
} from '../minesweeper/hunt_worker.js';
import {buildHuntCriteria} from '../minesweeper/wasm_game_engine.js';

let wasmReady: Promise<unknown> | undefined;

function fillRandomBytes(byteCount: number): Uint8Array {
  const buf = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

if (typeof window === 'undefined' && typeof onmessage !== 'undefined') {
  onmessage = async (e: MessageEvent<HuntWorkerRequest>) => {
    const req = e.data;
    try {
      if (!wasmReady) {
        wasmReady = initWasm();
      }
      await wasmReady;

      const config = BoardConfig.from_dimensions(
        new Dimensions(req.width, req.height),
        req.mines,
      );
      const criteria = buildHuntCriteria(req.boardCriteria);
      if (req.initialClick === OpeningRestrictions.ZERO) {
        criteria.with_fixed_zero_region(
          new Point(req.firstClick.x, req.firstClick.y),
        );
      } else if (req.initialClick === OpeningRestrictions.NO_MINE) {
        criteria.with_fixed_safe_cell(
          new Point(req.firstClick.x, req.firstClick.y),
        );
      }

      const hunter = new BoardHunter(config, criteria);
      const limits = new SolveLimits();
      let lastProgressAt = 0;
      try {
        const outcome = hunter.hunt_with_progress(
          limits,
          fillRandomBytes,
          (progress: HuntProgress) => {
            const now = Date.now();
            if (now - lastProgressAt >= 100) {
              lastProgressAt = now;
              const progressMsg: HuntWorkerResponse = {
                type: 'PROGRESS',
                requestId: req.requestId,
                attempts: progress.attempts,
                bestScore: progress.best_score,
              };
              postMessage(progressMsg);
            }
            return true;
          },
        );
        try {
          const hunted = outcome.into_board();
          if (!hunted) {
            throw new Error('Hunt stopped without finding a board');
          }
          try {
            const mineMap = hunted.mine_map();
            const difficultyScore = hunted.difficulty_score();
            const response: HuntWorkerResponse = {
              type: 'RESULT',
              requestId: req.requestId,
              mineMap,
              difficultyScore,
            };
            postMessage(response, {transfer: [mineMap.buffer]});
          } finally {
            hunted.free();
          }
        } finally {
          outcome.free();
        }
      } finally {
        hunter.free();
      }
    } catch (err) {
      const response: HuntWorkerResponse = {
        type: 'RESULT',
        requestId: req.requestId,
        error: err instanceof Error ? err.message : String(err),
      };
      postMessage(response);
    }
  };
}
