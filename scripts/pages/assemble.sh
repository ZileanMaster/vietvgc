#!/usr/bin/env bash
# Gom trang GitHub Pages vào một thư mục. Cần build trước:
#   (cd engine/web && npm install && node build.js && node make_sample.js)
#   (cd app && npm ci && npm run build:web -- --out ../_site/app/site)
# Cách dùng: bash scripts/pages/assemble.sh [thư-mục-ra]   (mặc định _site)
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=${1:-_site}
SHA=${GITHUB_SHA:-$(git rev-parse HEAD)}

test -f "$OUT/app/site/index.html" || { echo "Thiếu $OUT/app/site: chạy build:web trước" >&2; exit 1; }
test -f "$OUT/app/site/engine/vgc.wasm" || { echo "App được build mà không có engine WASM" >&2; exit 1; }

# Trang chủ, và những file của app/web mà nó dùng
sed -e "s/__COMMIT_SHORT__/${SHA:0:7}/g" -e "s/__COMMIT__/$SHA/g" index.html > "$OUT/index.html"
mkdir -p "$OUT/app/web"
cp -r app/web/brand.css app/web/fonts app/web/img "$OUT/app/web/"
cp app/index.html "$OUT/app/index.html"
cp LICENSE THIRD-PARTY.md "$OUT/"

# Trang xem lại trận, từ bản vừa build
mkdir -p "$OUT/review"
for f in index.html app.js vi.js explain.js report.js match.js worker.js vgc.wasm sample.json; do cp "engine/web/dist/$f" "$OUT/review/$f"; done

# AGPL: trang nào chạy mã cũng có link tới đúng commit, kể cả khi mở thẳng không qua trang chủ
for page in "$OUT/app/site/index.html" "$OUT/review/index.html"; do
  link="<p style=\"text-align:center;font-size:14px;padding:12px\"><a href=\"https://github.com/ZileanMaster/vietvgc/tree/$SHA\" style=\"color:inherit\">Mã nguồn (AGPL-3.0), commit ${SHA:0:7}</a></p>"
  grep -q '</body>' "$page" || { echo "Không thấy </body> trong $page" >&2; exit 1; }
  sed -i "s|</body>|$link\n</body>|" "$page"
done
echo "Đã gom trang vào $OUT (commit ${SHA:0:7})"
