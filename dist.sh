#!/bin/bash
set -e

rm -f ./docs/chunk-*.js ./docs/esm-*.js

npx esbuild ./src/ui/index.ts ./src/ui/board_id_worker_entry.ts ./src/ui/hunt_worker_entry.ts --bundle --splitting --minify --format=esm --alias:xmlhttprequest=./src/util/xmlhttprequest_shim.ts --outdir=docs
cp ./lib/vendor/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm docs/
cp ./ui/icon.svg ./ui/icon-192.png ./ui/icon-512.png ./ui/icon-maskable-512.png ./ui/apple-touch-icon.png ./ui/favicon.ico ./ui/manifest.json docs/
npx css-minify -f ./ui/minestyle.css -o docs/
cp css-dist/minestyle.min.css docs/minestyle.css
npx html-minifier-terser --collapse-whitespace --remove-comments --minify-js true ./ui/minesweeper.html -o ./docs/index.html
npx html-minifier-terser --collapse-whitespace --remove-comments --minify-js true ./ui/help.html -o ./docs/help.html
sed -i -e 's|\.\./lib/ui/|./|g' ./docs/index.html
sed -i -e 's|\.\./lib/ui/|./|g' ./docs/index.js

npx esbuild ./src/ui/sw.ts --bundle --minify --format=esm --outfile=docs/sw.js
node -e '
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const docsDir = "./docs";
const files = fs.readdirSync(docsDir)
  .filter(f => f !== "sw.js" && !f.startsWith("."))
  .sort();
const hash = crypto.createHash("sha256");
for (const file of files) {
  hash.update(file);
  hash.update(fs.readFileSync(path.join(docsDir, file)));
}
const cacheName = "minesweeper-" + hash.digest("hex").slice(0, 12);
const urls = ["./", ...files.map(f => "./" + f)];
let sw = fs.readFileSync(path.join(docsDir, "sw.js"), "utf8");
sw = sw.replace(/([\x27"])__SW_CACHE_NAME__\1/, JSON.stringify(cacheName));
sw = sw.replace(/([\x27"])__SW_PRECACHE_URLS__\1/, JSON.stringify(JSON.stringify(urls)));
fs.writeFileSync(path.join(docsDir, "sw.js"), sw);
'
