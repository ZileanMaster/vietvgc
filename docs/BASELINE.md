# Mốc đo ban đầu (baseline)

Mọi thay đổi về sau so với các số này, đo trên cùng một máy.

## Máy và phiên bản

| | |
|---|---|
| Ngày đo | 2026-12-27 09:55 +07 |
| Commit | `52dae28` |
| CPU | 12th Gen Intel(R) Core(TM) i3-12100, 8 luồng |
| Tập lệnh | avx2 |
| RAM WSL thấy | 15Gi |
| Hệ điều hành | Ubuntu 26.04.1 LTS, kernel 6.18.58.1-microsoft-standard-WSL2 |
| Công cụ | rustc 1.101.0, node v22.24.0, Python 3.14.4 |
| Cờ build | target-cpu=native |

## Build và test

- Mã thoát (0 là qua): `KQ engine=0 web=0 app=0 teambuilder=0`, chạy ngày 2026-12-27

## Các mốc

| Mốc | Kết quả | Tác giả ghi |
|---|---|---|
| Tốc độ simulator (giữa 3 lần: 11985,11994,11969) | 11985 ván/giây | khoảng 9.000 |
| Độ khớp với Showdown | f=0: 200/200;f=0.5: 200/200;f=0.999: 200/200 | 200/200 |
| Engine (300 ms, open sheet) đấu heuristic, teams/sample | 360 games, W-L-T 316-44-0; score 87.8%  95% CI [84.0%, 90.8%]  Elo +342 [+288, +397] | chưa có |
| Engine (300 ms, open sheet) đấu heuristic, teams/real | 360 games, W-L-T 323-37-0; score 89.7%, 95% CI [86.2%, 92.5%]; Elo +376 [+318, +435]; 4 rejected choices | 92,5% (333-27, 360 ván, team thật) |
| Thời gian review một trận | 39.9 giây (Bo3 3 ván, 20 lượt, 1.500 ms/lượt, replay 2734578570 2734578760 2734578927) | chưa có |
| Một nước đi, Battle Assistant mức 4 giây | chưa đo (đo tay) | chưa có |
| Độ hiệu chuẩn của review (review --values) | chưa đo (repo không còn log ladder) | thế 60-70% thắng 68% |

## Output gốc

### selfplay (lần 3)

```
20000 games, 212809 turns (10.6/game), p1 10091 p2 9909 tie 0, unfinished 0; 11969 games/s, 127353 turns/s
```

### difftest.sh 200 1

```
f=0: 200/200 games identical to the end (2402 steps)
f=0.5: 200/200 games identical to the end (3099 steps)
f=0.999: 200/200 games identical to the end (3745 steps)
```

### bench_search

```
candidates x2              1.79 us  (avg size 71.0)
reduced_candidates x2      8.38 us  (avg size 39.9)
legal_choices x2           1.16 us  (avg size 143.7)
evaluate                   5.43 us  (avg size 0.4)
vnet encode v1             2.58 us  (avg size 0.7)
vnet encode v2             4.74 us  (avg size 0.7)
linear features            1.10 us  (avg size 1.0)
human joint_probs         13.13 us  (avg size 69.9)
  its checksum         48723.3771
human option_features      6.40 us  (avg size 15.9)
one turn (random)         13.07 us  (avg size 8.3)
four turns as people     112.71 us  (avg size 3.2)
Battle is 4544 bytes
```

### sd_arena.js --p1 eng:300:ots --p2 heuristic --games 360 --jobs 4

```
eng:300:ots vs heuristic: 360 games, W-L-T 316-44-0, avg 5.6 turns
score 87.8%  95% CI [84.0%, 90.8%]  Elo +342 [+288, +397]
player stats [[{"fallbacks":0,"decisions":709,"errors":0},null],[{"fallbacks":0,"decisions":710,"errors":0},null],[{"fallbacks":0,"decisions":720,"errors":0},null],[{"fallbacks":0,"decisions":746,"errors":0},null]] 341s
```
