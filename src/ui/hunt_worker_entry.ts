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
import {fillRandomBytes} from '../util/random.js';

let wasmReady: Promise<unknown> | undefined;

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
      const cellCount = req.width * req.height;
      const criteria = buildHuntCriteria(req.boardCriteria, cellCount);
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
      let sentBest = false;
      try {
        const outcome = hunter.hunt_with_progress(
          limits,
          fillRandomBytes,
          (progress: HuntProgress) => {
            try {
              let mineMap: Uint8Array | undefined;
              let bestScore = progress.best_so_far_score;
              let criteriaDistance = progress.criteria_distance;
              if (
                progress.has_new_best ||
                (!sentBest && progress.has_best_so_far())
              ) {
                const best = progress.take_best_so_far();
                if (best) {
                  sentBest = true;
                  mineMap = best.mine_map();
                  bestScore ??= best.difficulty_score();
                  criteriaDistance ??= best.criteria_distance();
                  best.free();
                }
              }
              const progressMsg: HuntWorkerResponse = {
                type: 'PROGRESS',
                requestId: req.requestId,
                attempts: progress.attempts,
                bestScore,
                criteriaDistance,
                mineMap,
              };
              if (mineMap) {
                postMessage(progressMsg, {transfer: [mineMap.buffer]});
              } else {
                postMessage(progressMsg);
              }
              return true;
            } finally {
              progress.free();
            }
          },
        );
        try {
          const totalAttempts = outcome.attempts();
          const board = outcome.take_board();
          if (!board) {
            throw new Error(
              'Hunt completed without finding a qualifying board',
            );
          }
          const difficultyScore = board.difficulty_score();
          const mineMap = board.mine_map();
          board.free();
          const response: HuntWorkerResponse = {
            type: 'RESULT',
            requestId: req.requestId,
            attempts: totalAttempts,
            mineMap,
            difficultyScore,
          };
          postMessage(response, {transfer: [mineMap.buffer]});
        } finally {
          outcome.free();
        }
      } finally {
        limits.free();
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
