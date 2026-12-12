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
      const hasMinDifficulty = req.boardCriteria.minDifficulty > 0;

      const cellCount = req.width * req.height;
      if (hasMinDifficulty) {
        // Hunt in short chunks without minDifficulty so we can track and
        // preserve the hardest qualifying board found so far.
        const chunkCriteria = buildHuntCriteria(
          {
            ...req.boardCriteria,
            minDifficulty: 0,
          },
          cellCount,
        );
        if (req.initialClick === OpeningRestrictions.ZERO) {
          chunkCriteria.with_fixed_zero_region(
            new Point(req.firstClick.x, req.firstClick.y),
          );
        } else if (req.initialClick === OpeningRestrictions.NO_MINE) {
          chunkCriteria.with_fixed_safe_cell(
            new Point(req.firstClick.x, req.firstClick.y),
          );
        }

        const hunter = new BoardHunter(config, chunkCriteria);
        let totalAttempts = 0;
        let bestScore = -Infinity;
        try {
          for (;;) {
            const limits = new SolveLimits();
            limits.with_max_duration_ms(150);
            const outcome = hunter.hunt_hardest_with_limits(
              limits,
              fillRandomBytes,
            );
            totalAttempts += outcome.attempts();
            const board = outcome.into_board();
            if (board) {
              const score = board.difficulty_score();
              if (score >= req.boardCriteria.minDifficulty) {
                const mineMap = board.mine_map();
                board.free();
                const response: HuntWorkerResponse = {
                  type: 'RESULT',
                  requestId: req.requestId,
                  attempts: totalAttempts,
                  mineMap,
                  difficultyScore: score,
                };
                postMessage(response, {transfer: [mineMap.buffer]});
                return;
              }
              if (score > bestScore) {
                bestScore = score;
                const mineMap = board.mine_map();
                board.free();
                const progressMsg: HuntWorkerResponse = {
                  type: 'PROGRESS',
                  requestId: req.requestId,
                  attempts: totalAttempts,
                  bestScore,
                  mineMap,
                };
                postMessage(progressMsg, {transfer: [mineMap.buffer]});
                continue;
              }
              board.free();
            }
            const progressMsg: HuntWorkerResponse = {
              type: 'PROGRESS',
              requestId: req.requestId,
              attempts: totalAttempts,
              bestScore: bestScore > -Infinity ? bestScore : undefined,
            };
            postMessage(progressMsg);
          }
        } finally {
          hunter.free();
        }
      }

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
        const attempts = outcome.attempts();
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
            attempts,
            mineMap,
            difficultyScore,
          };
          postMessage(response, {transfer: [mineMap.buffer]});
        } finally {
          hunted.free();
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
