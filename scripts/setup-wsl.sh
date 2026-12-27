#!/usr/bin/env bash
# VietVGC - cài môi trường phát triển trong WSL2 (Ubuntu). Chạy lại nhiều lần được.
#
#   bash setup-wsl.sh                      # repo đặt ở ~/vietvgc
#   REPO_DIR=~/code/vietvgc bash setup-wsl.sh
#
# Không chạy bằng sudo: script tự gọi sudo khi cần cài gói apt.
set -Eeuo pipefail

REPO_SLUG="ZileanMaster/vietvgc"
REPO_DIR="${REPO_DIR:-$HOME/vietvgc}"
NVM_VERSION="v0.40.5"
NODE_MAJOR="22"
LOG="$HOME/vietvgc-setup.log"
STEP="khởi động"

step() { STEP="$1"; printf '\n\033[1;36m== %s\033[0m\n' "$1"; }
warn() { printf '\033[1;33mCẢNH BÁO: %s\033[0m\n' "$1"; }
die()  { printf '\033[1;31mLỖI: %s\033[0m\n' "$1" >&2; exit 1; }
trap 'printf "\n\033[1;31mDừng ở bước: %s (dòng %s). Log: %s\033[0m\n" "$STEP" "$LINENO" "$LOG" >&2' ERR

# ---------------------------------------------------------------- kiểm tra máy
step "Kiểm tra máy"
[ "$(uname -s)" = "Linux" ] || die "Script này chạy trong WSL2 (Ubuntu), không chạy trong PowerShell."
grep -qi microsoft /proc/version || warn "Không thấy dấu hiệu WSL, vẫn tiếp tục như Linux thường."
[ -z "${SUDO_USER:-}" ] || die "Đừng chạy bằng sudo, nvm và rustup sẽ cài nhầm chỗ. Chạy: bash setup-wsl.sh"
case "$(realpath -m "$REPO_DIR")" in
  /mnt/*) die "REPO_DIR nằm dưới /mnt/ (ổ Windows), build và npm sẽ rất chậm. Dùng thư mục trong WSL, ví dụ ~/vietvgc." ;;
esac
SUDO="sudo"; [ "$(id -u)" -eq 0 ] && SUDO=""
echo "CPU: $(nproc) luồng | RAM WSL thấy: $(free -h | awk '/^Mem:/{print $2}') | Đĩa trống: $(df -h "$HOME" | awk 'NR==2{print $4}')"

# ---------------------------------------------------------------- gói hệ thống
step "Gói apt"
PKGS=(build-essential git curl ca-certificates python3 python3-numpy)
command -v gh >/dev/null 2>&1 || PKGS+=(gh)
MISSING=()
for p in "${PKGS[@]}"; do
  dpkg-query -W -f='${Status}' "$p" 2>/dev/null | grep -q "install ok installed" || MISSING+=("$p")
done
if [ "${#MISSING[@]}" -gt 0 ]; then
  echo "Cài: ${MISSING[*]}"
  $SUDO apt-get update
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y "${MISSING[@]}"
else
  echo "Đã đủ."
fi

# ---------------------------------------------------------------- repo (private)
step "Repo $REPO_SLUG"
if [ -d "$REPO_DIR/.git" ]; then
  echo "Đã có $REPO_DIR, giữ nguyên (không pull)."
else
  if ! gh auth status >/dev/null 2>&1; then
    echo "Repo đang private: đăng nhập GitHub. Mở link hiện ra trong trình duyệt Windows rồi nhập mã."
    gh auth login --hostname github.com --git-protocol https --web
  fi
  gh auth setup-git
  gh repo clone "$REPO_SLUG" "$REPO_DIR"
fi
REPO_DIR="$(cd "$REPO_DIR" && pwd)"
# danh tính commit, chỉ đặt cho repo này
git -C "$REPO_DIR" config --local user.name  >/dev/null || git -C "$REPO_DIR" config --local user.name "ZileanMaster"
git -C "$REPO_DIR" config --local user.email >/dev/null || git -C "$REPO_DIR" config --local user.email "88907631+ZileanMaster@users.noreply.github.com"

# từ đây ghi log (đặt sau bước đăng nhập để gh còn hỏi đáp được)
exec > >(tee "$LOG") 2>&1

# ---------------------------------------------------------------- Node
step "Node $NODE_MAJOR (qua nvm)"
export NVM_DIR="$HOME/.nvm"
if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/$NVM_VERSION/install.sh" | bash
fi
# nvm.sh không chạy được với set -e / set -u, nên tắt tạm và tự kiểm tra lỗi
trap - ERR
set +Eeu
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh" --no-use
nvm install "$NODE_MAJOR" && nvm alias default "$NODE_MAJOR" && nvm use "$NODE_MAJOR"
NVM_OK=$?
set -Eeuo pipefail
trap 'printf "\n\033[1;31mDừng ở bước: %s (dòng %s). Log: %s\033[0m\n" "$STEP" "$LINENO" "$LOG" >&2' ERR
[ "$NVM_OK" -eq 0 ] || die "nvm không cài được Node $NODE_MAJOR (kiểm tra mạng, rồi chạy lại)."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' \
  || die "Cần Node 22.18 trở lên, đang là $(node -v)."

# ---------------------------------------------------------------- Rust
step "Rust stable + wasm32"
if [ ! -x "$HOME/.cargo/bin/rustup" ] && ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable
fi
export PATH="$HOME/.cargo/bin:$PATH"
rustup toolchain install stable --profile minimal
rustup default stable
rustup target add wasm32-unknown-unknown

# target-cpu=native chỉ áp cho bản build chạy trên máy này.
# Không dùng biến RUSTFLAGS toàn cục vì nó dính sang cả build WebAssembly.
CARGO_CFG="${CARGO_HOME:-$HOME/.cargo}/config.toml"
HOST="$(rustc -vV | awk '/^host:/{print $2}')"
if [ ! -f "$CARGO_CFG" ]; then
  mkdir -p "$(dirname "$CARGO_CFG")"
  printf '[target.%s]\nrustflags = ["-C", "target-cpu=native"]\n' "$HOST" > "$CARGO_CFG"
  echo "Đã tạo $CARGO_CFG (target-cpu=native cho $HOST)."
elif grep -q 'target-cpu=native' "$CARGO_CFG"; then
  echo "$CARGO_CFG đã có target-cpu=native."
else
  warn "$CARGO_CFG đã tồn tại, không sửa. Tự thêm: [target.$HOST] rustflags = [\"-C\", \"target-cpu=native\"]"
fi
[ -z "${RUSTFLAGS:-}" ] || warn "Biến RUSTFLAGS đang đặt ($RUSTFLAGS) sẽ ghi đè config.toml."

# ---------------------------------------------------------------- Showdown cạnh repo
step "Pokémon Showdown (cho difftest.sh, sd_arena.js, review.py)"
SD_SHA="$(grep -oE 'pokemon-showdown\.git#[0-9a-f]{40}' "$REPO_DIR/app/package.json" | cut -d'#' -f2)"
[ -n "$SD_SHA" ] || die "Không đọc được commit Showdown trong app/package.json."
SD_DIR="$(dirname "$REPO_DIR")/smogon/pokemon-showdown"
if [ ! -d "$SD_DIR/.git" ]; then
  git init -q "$SD_DIR"
  git -C "$SD_DIR" remote add origin https://github.com/smogon/pokemon-showdown.git
fi
if [ "$(git -C "$SD_DIR" rev-parse -q --verify HEAD 2>/dev/null || true)" != "$SD_SHA" ]; then
  git -C "$SD_DIR" fetch --depth 1 origin "$SD_SHA"
  git -C "$SD_DIR" checkout -q --detach "$SD_SHA"
  rm -rf "$SD_DIR/dist"
fi
if [ ! -f "$SD_DIR/dist/sim/index.js" ]; then
  ( cd "$SD_DIR" && npm install --no-package-lock --no-audit --no-fund && node build )
fi
echo "Showdown $SD_SHA tại $SD_DIR"

# ---------------------------------------------------------------- npm
step "npm: engine/harness"
( cd "$REPO_DIR/engine/harness" && npm ci --no-audit --no-fund )
step "npm: engine/web"
( cd "$REPO_DIR/engine/web" && npm install --no-package-lock --no-audit --no-fund )
step "npm: app (tự build simulator, mất vài phút)"
( cd "$REPO_DIR/app" && npm ci --no-audit --no-fund )

# ---------------------------------------------------------------- tổng kết
step "Kiểm tra lại"
( cd "$REPO_DIR/engine/harness" && node -e 'require("./lib/sd"); console.log("harness nạp được Showdown")' )
printf 'node   %s\nnpm    %s\n' "$(node -v)" "$(npm -v)"
rustc -V; cargo -V; python3 --version
python3 -c 'import numpy; print("numpy ", numpy.__version__)'
echo "commit $(git -C "$REPO_DIR" rev-parse --short HEAD)"

cat <<EOF

XONG. Đóng terminal rồi mở lại (để nhận nvm và cargo), sau đó build và test:

  cd $REPO_DIR/engine      && cargo build --release && cargo test
  cd $REPO_DIR/engine/web  && node build.js
  cd $REPO_DIR/app         && npm test
  cd $REPO_DIR/teambuilder && npm test
EOF
