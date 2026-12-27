# Ghi các ván đã xong vào ladder/ (record.js). Mặc định chỉ ghi trên máy.
# Đặt VISH_PUBLISH=1 để commit và đẩy lên repo của bạn qua sync-main.sh.
cd /home/user/vgc-engine

node ladder/record.js /tmp/claude-0/s/101101452924/scratchpad/ladder/games >/dev/null
[ "${VISH_PUBLISH:-0}" = 1 ] || exit 0
git add ladder; git diff --cached --quiet || git commit -q -m "Ladder: results update"
bash /tmp/claude-0/s/101101452924/scratchpad/ladder/sync-main.sh
