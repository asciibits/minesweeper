#!/bin/bash
set -e

npx tsc
npx esbuild --bundle --format=esm --alias:xmlhttprequest=./src/util/xmlhttprequest_shim.ts --outfile=lib/vendor/randomorg-core.js <<< "export * from '@randomorg/core';"
mkdir -p lib/vendor/minesweeper_solver_wasm
cp node_modules/minesweeper_solver_wasm/minesweeper_solver_wasm.js node_modules/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm lib/vendor/minesweeper_solver_wasm/
sed -i "s|'minesweeper_solver_wasm'|'../vendor/minesweeper_solver_wasm/minesweeper_solver_wasm.js'|g" lib/ui/hunt_worker_entry.js lib/minesweeper/wasm_game_engine.js
