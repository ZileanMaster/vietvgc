#!/bin/sh
# Builds Dragonite v1.14.1 as configured upstream (scripts/ladder/setup/v1141.json) on this machine and writes its
# player spec, for tools/sd_arena.js (run from engine/):
#
#   tools/build_v1141.sh [DIR]        (default ~/.cache/vietvgc-measure/v1141)
#
# v1.14.1 is Dragonite's program with Salamence v1.6, plus engine/patches/salamence_v16_look.patch, choosing the team
# and the moves. The committed HEAD is built. The ladder's memory of opponents (mem=) is left out.
set -e
ENGINE=$(cd "$(dirname "$0")/.." && pwd)
DIR=${1:-$HOME/.cache/vietvgc-measure/v1141}
mkdir -p "$DIR/src"
DIR=$(cd "$DIR" && pwd)
git -C "$ENGINE/.." archive HEAD engine salamence | tar x -C "$DIR/src"
cd "$DIR/src"
[ -d .git ] || git init -q     # so that git apply works here and not in a repository above
git apply engine/patches/salamence_v16_look.patch
for p in engine salamence; do
  (cd $p && RUSTFLAGS="-C target-cpu=native" CARGO_TARGET_DIR="$DIR/target-$p" cargo build -q --release)
done
python3 - "$DIR" "$ENGINE/../scripts/ladder/setup/v1141.json" <<'PY'
import json, re, sys
d, src = sys.argv[1:]
old = '/tmp/claude-0/s/101101452924/scratchpad/ladder/'
s = json.load(open(src))['spec']['cautious']
s = s.replace(old + 'v1.14.1/engine/target/release/engine', d + '/target-engine/release/engine')
s = s.replace(old + 'v1.14.1/engine/', d + '/src/engine/')
s = s.replace(old + 'mover-1.6look/mover.sh', d + '/target-salamence/release/salamence-engine')
s = re.sub(r':mem=[^:]*', '', s)
if old in s:
    sys.exit('the spec still names a folder of the ladder machine')
open(d + '/spec.txt', 'w').write('harness:' + s + '\n')
PY
echo "$DIR/spec.txt"
