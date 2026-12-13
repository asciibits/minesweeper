#!/bin/bash
set -e

npx esbuild ./src/ui/index.ts ./src/ui/board_id_worker_entry.ts ./src/ui/hunt_worker_entry.ts --bundle --splitting --minify --format=esm --alias:xmlhttprequest=./src/util/xmlhttprequest_shim.ts --outdir=docs
cp ./lib/vendor/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm docs/
cp ./ui/icon.svg docs/
cp ./ui/favicon.ico docs/
npx css-minify -f ./ui/minestyle.css -o docs/
cp css-dist/minestyle.min.css docs/minestyle.css
npx html-minifier-terser --collapse-whitespace --remove-comments --minify-js true ./ui/minesweeper.html -o ./docs/index.html
npx html-minifier-terser --collapse-whitespace --remove-comments --minify-js true ./ui/help.html -o ./docs/help.html
sed -i -e 's|\.\./lib/ui/|./|g' ./docs/index.html
sed -i -e 's|\.\./lib/ui/|./|g' ./docs/index.js
