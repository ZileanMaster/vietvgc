#!/usr/bin/env bash
# Tải log và replay các ván ladder của bản gốc (ladder/logs, ladder/games, ladder/replays, khoảng 490 MB)
# từ commit đã tách, vào một thư mục bên ngoài repo. Dùng làm dữ liệu huấn luyện.
#
#   scripts/fetch-upstream-ladder.sh [DEST]      (mặc định: ../stockvish-ladder-data)
set -euo pipefail
COMMIT=8903975509b7ff8988863a84f34c7acebbc6a3d5
DEST=${1:-../stockvish-ladder-data}
mkdir -p "$DEST"
cd "$DEST"
if [ ! -d .git ]; then
  git init -q
  git remote add origin https://github.com/hanktwichell/stockvish.git
  git sparse-checkout set --no-cone /ladder/logs/ /ladder/games/ /ladder/replays/
fi
git fetch -q --depth 1 --filter=blob:none origin "$COMMIT"
git checkout -q FETCH_HEAD
echo "Xong: $(pwd)/ladder"
