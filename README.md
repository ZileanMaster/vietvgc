# VietVGC

Engine Pokémon VGC (đánh đôi) cho **Reg M-D**: cố vấn khi đánh, review replay, chấm điểm thế trận theo luật, và bot chơi trên Pokémon Showdown sau khi đăng ký.

VietVGC phát triển từ [Stockvish](https://github.com/hanktwichell/stockvish) của hanktwichell, tách hẳn khỏi repo gốc từ commit
[`8903975509b7ff8988863a84f34c7acebbc6a3d5`](https://github.com/hanktwichell/stockvish/tree/8903975509b7ff8988863a84f34c7acebbc6a3d5) (26/12/2026).
README gốc nằm ở [`UPSTREAM.md`](UPSTREAM.md); tài liệu của từng phần (`engine/docs/`, `app/docs/`, `teambuilder/docs/`...) giữ nguyên như bản gốc.

## Có gì trong repo

| Thư mục | Vai trò |
|---|---|
| `engine/` | Simulator, search, value network, review (Rust); client Showdown và bộ nhớ đối thủ (`engine/harness/`) |
| `dragonite/` | Dragonite 2, engine mặc định |
| `salamence/` | Engine dùng mạng attention, cần CPU có AMX để chạy nhanh |
| `tyranitar/` | Engine thứ ba, và bộ tối ưu spread |
| `ditto/` | Engine cho Random Doubles |
| `app/` | Ứng dụng web: Team Finder, Battle Assistant, review, Meta, Fair Play |
| `desktop/` | Bản desktop (Electron) của app |
| `teambuilder/` | Damage calc, kiểm tra team, giải đấu giả lập, dự báo meta |
| `review/` | Trang review chạy bằng WebAssembly |
| `versus/` | Cho các engine và phiên bản đấu nhau; `results/` chỉ còn cấu hình và tóm tắt các trận cũ |
| `ladder/` | Cấu hình các phiên bản bot (`versions.json`), script ghi kết quả, tổng hợp ván cũ (`games.json`) |
| `scripts/ladder/` | Script chạy bot trên Showdown |

## Cập nhật từ bản gốc

Ngày 28/12/2026 đã ghép các cải tiến của Stockvish tới commit [`2972558`](https://github.com/hanktwichell/stockvish/tree/2972558b2e1e9a92986f3b9e387bd3fa89cf944b): engine Dragonite (tới v1.13), Salamence (tới v1.5), Tyranitar, phần Play và Coach của app, guided review cho cả trận, và dữ liệu meta mới.
Không lấy: log và trận ladder, các trận của `versus/`, Metagross, Random Singles, mạng thử nghiệm trong `salamence/nets/round10/`, và quy trình bàn giao nội bộ của bản gốc.
Ngày 29/12/2026 ghép tiếp tới commit [`8c21802`](https://github.com/hanktwichell/stockvish/tree/8c21802b773f047db630dbf9023460337d265356): Salamence v1.6, cấu hình Dragonite v1.14.1, mạng `look_v114` và `salamence_net_v15`, tuỳ chọn `mb` của harness. Trang `teambuilder/site` lấy theo commit [`e289e30`](https://github.com/hanktwichell/stockvish/tree/e289e30e5f2a9e8943da52f607537f3bc93ac686). Vẫn không lấy số liệu ladder, các trận `versus/` mới và Random Singles (kể cả Ditto singles 1.4).
Dragonite v1.14.1 là một cấu hình bot (Salamence v1.6 kèm `engine/patches/salamence_v16_look.patch` chọn đội và nước đi). File `engine` một mình và app web không tự chạy cấu hình này, dù `engine` đã báo tên v1.14.1.
Play chỉ có 8 bản engine trong `app/web/engines/` thay vì tất cả. Mỗi `build.json` ghi commit mà bản đó được build; mã nguồn của commit ấy nằm ở repo gốc.

## Đổi tên

Tên hiển thị của sản phẩm là VietVGC; các engine giữ tên cũ (VietVGC Dragonite, Salamence, Tyranitar, Ditto).
Còn giữ tên cũ: tài khoản bot của bản gốc trong dữ liệu ladder (Stockvishy, StockvishDragonite...), tên team dạng
`Stockvish/...`, và tên nội bộ trong code (`STOCKVISH_*`, `window.stockvishApi`, giao thức `stockvish://` và đuôi `.stockvish` của bản desktop).

## Những gì đã bỏ so với bản gốc

- `fairplay/`: dịch vụ Fair Play cho ban tổ chức giải. Tab Fair Play trong app vẫn chạy, vì nó không dùng thư mục này.
- `ladder/logs/`, `ladder/games/`, `ladder/replays/` (khoảng 490 MB): log và replay từng ván của các bot gốc. Tải lại khi cần huấn luyện bằng `scripts/fetch-upstream-ladder.sh`.
- Dữ liệu từng ván trong `versus/results/` và các trang xem trận cũ.
- Các bước tự đẩy kết quả lên repo gốc: `scripts/refresh-site.sh`, `scripts/sync-main.sh`, và nhánh `claude/...` trong `scripts/ladder/sync-main.sh`.
- Workflow `fairplay-image.yml`.

## Bot trên Showdown

Showdown yêu cầu **đăng ký bot trước khi chạy**: gõ `/ht` trong chat, chọn "Something else > I want to register my bot"
([thông báo](https://www.smogon.com/forums/posts/11159319/)). Chạy bot chưa đăng ký có thể bị ban.
Không dùng engine hay Battle Assistant khi tự thi đấu giải.

- `engine/harness/ladder.js` chỉ vào server thật khi có cả `--live` và `SHOWDOWN_LIVE=1`.
- Script trong `scripts/ladder/` mặc định chỉ ghi kết quả trên máy. Đặt `VISH_PUBLISH=1` để commit và đẩy lên `main` của repo này.
- Đường dẫn trong các script vẫn là của máy tác giả gốc (`S=...`, `/home/user/vgc-engine`) và cần sửa trước khi chạy.

## Bắt đầu

Làm trong WSL2 (Ubuntu) nếu dùng Windows. Cần Node 22.18 trở lên, Rust stable (`rustup target add wasm32-unknown-unknown`), Python 3.

```bash
cd engine && cargo build --release && cargo test
cd ../app && npm install && npm start      # http://localhost:3000
```

## Giấy phép

GNU AGPL-3.0, như bản gốc ([`LICENSE`](LICENSE)). Các phần của bên thứ ba giữ giấy phép riêng ([`THIRD-PARTY.md`](THIRD-PARTY.md)).
Ai dùng bản đã sửa qua mạng (web, bot) đều phải lấy được mã nguồn của đúng phiên bản đó.
