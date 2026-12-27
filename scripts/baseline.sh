#!/usr/bin/env bash
# VietVGC - đo các mốc ban đầu và ghi vào docs/BASELINE.md. Chạy trong WSL2, không cần sudo.
#
#   bash baseline.sh                        # đo các mốc tự động
#   bash baseline.sh <link-replay-Bo3>      # thêm thời gian review một trận (Reg M-D, open team sheet)
#   GAMES=100 bash baseline.sh              # ít ván hơn cho mốc đấu bot (mặc định 360, như tác giả)
set -uo pipefail

REPO_DIR="${REPO_DIR:-$HOME/vietvgc}"
GAMES="${GAMES:-360}"
JOBS="${JOBS:-4}"
REPLAY="${1:-}"
OUT="$REPO_DIR/docs/BASELINE.md"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cd "$REPO_DIR/engine" || { echo "Không thấy $REPO_DIR/engine"; exit 1; }
command -v cargo >/dev/null && command -v node >/dev/null || { echo "Thiếu cargo hoặc node. Mở terminal mới rồi chạy lại."; exit 1; }

say() { printf '\n\033[1;36m== %s\033[0m\n' "$1"; }

# chạy một phép đo: run <tên> <lệnh...>; lưu output, mã thoát và thời gian
run() {
  local name="$1"; shift
  local t0 t1
  t0=$(date +%s.%N)
  "$@" 2>&1 | tee "$TMP/$name.out"
  echo "${PIPESTATUS[0]}" > "$TMP/$name.rc"
  t1=$(date +%s.%N)
  awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.1f", b-a}' > "$TMP/$name.sec"
}
rc()  { cat "$TMP/$1.rc"; }
sec() { cat "$TMP/$1.sec"; }

COMMIT="$(git rev-parse --short HEAD)"
DIRTY="$(git status --porcelain --untracked-files=no)"

say "Build release"
cargo build --release || { echo "Build lỗi, dừng."; exit 1; }

say "1/5 Tốc độ simulator (selfplay 20000 ván, chạy 3 lần)"
for i in 1 2 3; do
  run "selfplay$i" ./target/release/selfplay teams/real/lasvegas-regional-2026-12.txt 20000 1
done
# lấy số giữa của 3 lần
SELFPLAY="$(cat "$TMP"/selfplay?.out | grep -oE '[0-9]+ games/s' | awk '{print $1}' | sort -n | sed -n 2p)"
SELFPLAY_ALL="$(cat "$TMP"/selfplay?.out | grep -oE '[0-9]+ games/s' | awk '{print $1}' | paste -sd, -)"

say "2/5 Độ khớp với Showdown (difftest 200 ván x 3 giá trị RNG)"
run difftest sh tools/difftest.sh 200 1
DIFF="$(grep -oE '^f=[0-9.]+: [0-9]+/[0-9]+' "$TMP/difftest.out" | paste -sd';' -)"

say "3/5 Chi phí từng phần của search (bench_search)"
run bench ./target/release/bench_search

say "4/5 Engine đấu bot heuristic ($GAMES ván, $JOBS luồng song song)"
run arena node tools/sd_arena.js --p1 eng:300:ots --p2 heuristic --games "$GAMES" --jobs "$JOBS"
SCORE="$(grep -E '^score ' "$TMP/arena.out" | head -1)"
WLT="$(grep -oE '[0-9]+ games, W-L-T [0-9-]+' "$TMP/arena.out" | head -1)"

say "5/5 Thời gian review một trận"
REVIEW="chưa đo (chạy lại: bash baseline.sh <link-replay>)"
if [ -n "$REPLAY" ]; then
  # không ghi link hay nội dung review vào repo, vì có tên người chơi
  run review python3 tools/review.py "$REPLAY" --out "$TMP/review.md"
  if [ "$(rc review)" = 0 ]; then
    REVIEW="$(sec review) giây"
    cp "$TMP/review.md" "$HOME/review-baseline.md"
  else
    REVIEW="lỗi (xem màn hình)"
  fi
fi

status() { [ "$(rc "$1")" = 0 ] || printf ' (LỖI, mã %s)' "$(rc "$1")"; }
block()  { printf '\n### %s\n\n```\n' "$1"; sed 's/\x1b\[[0-9;]*m//g' "$2" | tail -n "${3:-40}"; printf '```\n'; }

mkdir -p "$REPO_DIR/docs"
{
  echo "# Mốc đo ban đầu (baseline)"
  echo
  echo "Mọi thay đổi về sau so với các số này, đo trên cùng một máy."
  echo
  echo "## Máy và phiên bản"
  echo
  echo "| | |"
  echo "|---|---|"
  echo "| Ngày đo | $(date '+%Y-%m-%d %H:%M %Z') |"
  echo "| Commit | \`$COMMIT\`$([ -n "$DIRTY" ] && echo ' (cây làm việc có thay đổi chưa commit)') |"
  echo "| CPU | $(lscpu | sed -n 's/^Model name: *//p'), $(nproc) luồng |"
  echo "| Tập lệnh | $(lscpu | grep -owE 'avx2|avx512f|amx_tile' | sort -u | paste -sd' ' -) |"
  echo "| RAM WSL thấy | $(free -h | awk '/^Mem:/{print $2}') |"
  echo "| Hệ điều hành | $(. /etc/os-release && echo "$PRETTY_NAME"), kernel $(uname -r) |"
  echo "| Công cụ | $(rustc -V | cut -d' ' -f1,2), node $(node -v), $(python3 --version) |"
  echo "| Cờ build | $(grep -q 'target-cpu=native' "${CARGO_HOME:-$HOME/.cargo}/config.toml" 2>/dev/null && echo 'target-cpu=native' || echo 'mặc định') |"
  echo
  echo "## Build và test"
  echo
  if [ -f "$HOME/phase1-test.log" ]; then
    echo "- Mã thoát (0 là qua): \`$(grep '^KQ ' "$HOME/phase1-test.log" | tail -1)\`, chạy ngày $(date -r "$HOME/phase1-test.log" '+%Y-%m-%d')"
  else
    echo "- Không thấy ~/phase1-test.log"
  fi
  echo
  echo "## Các mốc"
  echo
  echo "| Mốc | Kết quả | Tác giả ghi |"
  echo "|---|---|---|"
  echo "| Tốc độ simulator (giữa 3 lần: $SELFPLAY_ALL) | ${SELFPLAY:-lỗi} ván/giây | khoảng 9.000 |"
  echo "| Độ khớp với Showdown | ${DIFF:-lỗi}$(status difftest) | 200/200 |"
  echo "| Engine (300 ms, open sheet) đấu heuristic | ${WLT:-lỗi}; ${SCORE:-}$(status arena) | 92,5% (333-27, 360 ván) |"
  echo "| Thời gian review một trận | $REVIEW | chưa có |"
  echo "| Một nước đi, Battle Assistant mức 4 giây | chưa đo (đo tay) | chưa có |"
  echo "| Độ hiệu chuẩn của review (review --values) | chưa đo (repo không còn log ladder) | thế 60-70% thắng 68% |"
  echo
  echo "## Output gốc"
  block "selfplay (lần 3)" "$TMP/selfplay3.out"
  block "difftest.sh 200 1" "$TMP/difftest.out"
  block "bench_search$(status bench)" "$TMP/bench.out"
  block "sd_arena.js --p1 eng:300:ots --p2 heuristic --games $GAMES --jobs $JOBS" "$TMP/arena.out" 6
} > "$OUT"

say "Xong"
sed -n '/^## Máy/,/^## Output gốc/p' "$OUT"
echo "Đã ghi $OUT (chưa commit)."
