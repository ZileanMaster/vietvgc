# Đo ghép cặp giữa hai phiên bản engine

Một thay đổi sức chơi chỉ được nhận khi thắng bản cũ trong ván ghép cặp: cùng team, cùng seed, đổi bên rồi đánh lại.
Đo trên PC i3-12100, không chạy việc nặng khác trong lúc đo.

## Cài một lần (WSL2)

```sh
# Showdown đúng phiên bản versus/setup.sh đang dùng
git clone https://github.com/smogon/pokemon-showdown ~/pokemon-showdown
cd ~/pokemon-showdown && git checkout 6b6a5c7b17d1d401c508083951078cb94c6a60ee && npm install && node build
# thư viện của harness (chạy trong repo vietvgc)
cd engine/harness && npm ci
```

## Chạy

Chạy trong `engine/`, với `export SHOWDOWN_DIR=~/pokemon-showdown`.

```sh
# hai commit
node tools/paired.js --old main --new giai-doan-5
# thử value network mới (cùng code, chỉ bên mới dùng file trọng số này)
node tools/paired.js --old main --new main --new-opts w=data/candidates/TEN_FILE.json
# dữ liệu meta mới: đo ở closed sheet, là chỗ engine dùng usage để đoán set đối thủ
node tools/paired.js --old main --new NHANH_DU_LIEU_MOI --sheets cts
```

Mỗi commit được build trong một worktree riêng ở `~/.cache/vietvgc-measure`, nên mỗi bên dùng đúng code và dữ liệu của
mình. Phần harness JavaScript lấy từ thư mục đang đứng và dùng chung cho cả hai bên: script này không đo thay đổi ở harness.

Chạy bị ngắt thì gõ lại đúng lệnh cũ, các ván đã xong được giữ. Kết quả nằm trong `runs/.../result.txt`.

## Cách kết luận

| Sau 600 ván (300 cặp) | Kết luận |
|---|---|
| Cận dưới của khoảng tin cậy trên 50% | ACCEPT |
| Điểm không quá 50% | REJECT |
| Trên 50% nhưng cận dưới chưa tới | đánh tiếp tới 1.200 ván rồi xét lần cuối |

- Khoảng tin cậy tính trên điểm của từng cặp, vì hai ván trong một cặp không độc lập.
- Vì được xét hai lần, mỗi lần dùng z = 2,178 (Pocock) thay cho 1,96, để tổng thể vẫn là 95%. Nếu đặt `--max` bằng
  `--games` thì chỉ xét một lần với z = 1,96.
- `INVALID`: một bên bị lỗi hoặc phải dùng nước thay thế ở hơn 1% quyết định.

## Kiểm tra trước lần đo đầu

Đánh một bản với chính nó. Điểm phải quanh 50% và kết quả là REJECT:

```sh
node tools/paired.js --old main --new main --games 100 --max 100
```

`docs/BASELINE.md` đo ở commit `52dae28`, trước khi ghép các cải tiến tới `2972558`, nên cần đo lại mốc trên `main`:

```sh
node tools/sd_arena.js --p1 eng:300:ots --p2 heuristic --games 360 --jobs 4 --teams teams/sample
node tools/sd_arena.js --p1 eng:300:ots --p2 heuristic --games 360 --jobs 4 --teams teams/real
```
(build engine của `main` trước: `RUSTFLAGS="-C target-cpu=native" cargo build --release`)
