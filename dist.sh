#!/bin/bash
set -e

rm -rf docs

TS_TO_BUNDLE=(
  src/ui/index.ts
  src/ui/board_id_worker_entry.ts
  src/ui/hunt_worker_entry.ts
  src/ui/builder_worker_entry.ts
)

CSS_TO_MINIFY=(
  ui/minestyle.css
)

FILES_TO_COPY=(
  lib/vendor/minesweeper_solver_wasm/minesweeper_solver_wasm_bg.wasm
  ui/big-shoulders-stencil.woff2
  ui/mine-sweeper.woff2
  ui/favicon.ico
  ui/manifest.json
)

IMAGES_TO_COPY=(
  ui/images/apple-touch-icon.png
  ui/images/cowboy.json
  ui/images/dizzy_face.json
  ui/images/halo.json
  ui/images/hammer_and_wrench.json
  ui/images/icon.svg
  ui/images/icon-192.png
  ui/images/icon-512.png
  ui/images/icon-maskable-512.png
  ui/images/imp_smile.json
  ui/images/monocle.json
  ui/images/nerd_face.json
  ui/images/rage.json
  ui/images/raised_eyebrow.json
  ui/images/sleep.json
  ui/images/slightly_happy.json
  ui/images/smile.json
  ui/images/sunglasses_face.json
  ui/images/thinking_face.json
  ui/images/trophy.json
  ui/images/x_eyes.json
)

SVGS_TO_MINIFY=(
  ui/images/cowboy.svg
  ui/images/dizzy_face.svg
  ui/images/flag.svg
  ui/images/halo.svg
  ui/images/hammer_and_wrench.svg
  ui/images/imp_smile.svg
  ui/images/light_bulb.svg
  ui/images/mine.svg
  ui/images/monocle.svg
  ui/images/nerd_face.svg
  ui/images/pick.svg
  ui/images/rage.svg
  ui/images/raised_eyebrow.svg
  ui/images/sleep.svg
  ui/images/slightly_happy.svg
  ui/images/smile.svg
  ui/images/sunglasses_face.svg
  ui/images/thinking_face.svg
  ui/images/trophy.svg
  ui/images/x_eyes.svg
)

HTMLS_TO_MINIFY=(
  ui/index.html
  ui/help.html
)

npx esbuild "${TS_TO_BUNDLE[@]}" --bundle --splitting --minify --format=esm --alias:xmlhttprequest=./src/util/xmlhttprequest_shim.ts --alias:lottie-web=lottie-web/build/player/lottie_canvas --outdir=docs
npx esbuild ./src/ui/sw.ts --bundle --minify --format=esm --outfile=docs/sw.js
npx esbuild "${CSS_TO_MINIFY[@]}" --minify --outdir=docs

cp "${FILES_TO_COPY[@]}" docs/
mkdir -p docs/images
cp "${IMAGES_TO_COPY[@]}" docs/images/
npx svgo -i "${SVGS_TO_MINIFY[@]}" -o docs/images/

# minify all html files
# npx html-minifier --preset comprehensive --input-dir=./ui --output-dir=./docs
# Minifier not working at earlier version - just copy
cp "${HTMLS_TO_MINIFY[@]}" docs/

# Fix up paths for prod
sed -i -e 's|\.\./lib/ui/|./|g' ./docs/*.html ./docs/*.js

node -e '
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const docsDir = "./docs";
const files = fs.readdirSync(docsDir, { recursive: true })
  .filter(f => f !== "sw.js" && !f.startsWith(".") && fs.statSync(path.join(docsDir, f)).isFile())
  .sort();
const hash = crypto.createHash("sha256");
for (const file of files) {
  const filePath = path.join(docsDir, file);
  hash.update(file);
  hash.update(fs.readFileSync(filePath));
}
const cacheName = "minesweeper-" + hash.digest("hex").slice(0, 12);
const urls = ["./", ...files.map(f => "./" + f)];
let sw = fs.readFileSync(path.join(docsDir, "sw.js"), "utf8");
sw = sw.replace(/([\x27"])__SW_CACHE_NAME__\1/, JSON.stringify(cacheName));
sw = sw.replace(/([\x27"])__SW_PRECACHE_URLS__\1/, JSON.stringify(JSON.stringify(urls)));
fs.writeFileSync(path.join(docsDir, "sw.js"), sw);
'
