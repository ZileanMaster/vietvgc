#!/usr/bin/env python3
"""How many of the review's mistakes hold up when the game is played out? Reads verdictcheck's lines.

  python3 scripts/reliability/verdicts.py OUT.jsonl...

Each flagged turn was played out many times from the played choice and from the engine's; a verdict "holds" when the
engine's choice won more. "Before" is the search's own loss, "after" the review's (settled by the duel, review.rs).
Intervals are bootstrapped by game. The players and the simulator are the engine's own, so this shows that verdicts
are consistent with playing on, not that a strong human would agree."""
import json, random, sys

rows = [json.loads(l) for f in sys.argv[1:] for l in open(f) if l.endswith('\n')]
flagged = [r for r in rows if 'final' in r]
mean = lambda a: sum(a) / len(a)
print(f'{len(rows)} lựa chọn trong {len({r["g"] for r in rows})} ván; {len(flagged)} lựa chọn bị phần tìm kiếm chấm mất từ 7 điểm\n')

def corr(x, y):
    mx, my = mean(x), mean(y)
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / (sum((a - mx) ** 2 for a in x) * sum((b - my) ** 2 for b in y)) ** .5

print('| | Số lượt | Được xác nhận (95%) | Trang báo mất | Chơi thử mất |\n|---|---|---|---|---|')
for name, said, judged in [('Trước', 'loss', 'judge_search'), ('Sau', 'final', 'judge_final')]:
    for label, lo, hi in [('lỗi nặng', .15, 9), ('lỗi', .07, .15)]:
        s = [r for r in flagged if lo <= r[said] < hi]
        if not s:
            continue
        games = {}
        for r in s:
            games.setdefault(r['g'], []).append(r[judged] > 0)
        g, rnd = list(games.values()), random.Random(1)
        b = sorted(mean([x for _ in g for x in rnd.choice(g)]) for _ in range(1000))
        print(f'| {name}: {label} | {len(s)} | {mean([r[judged] > 0 for r in s]):.0%} ({b[25]:.0%}–{b[974]:.0%}) | {100 * mean([r[said] for r in s]):.1f} | {100 * mean([r[judged] for r in s]):.1f} |')
gone = [r for r in flagged if r['final'] < .03]
if gone:
    print(f'\nBị bỏ (còn dưới 3 điểm): {len(gone)} lượt; chơi thử mất trung bình {100 * mean([r["judge_search"] for r in gone]):.1f} điểm')
for name, said, judged in [('trước', 'loss', 'judge_search'), ('sau', 'final', 'judge_final')]:
    x, y = [r[said] for r in flagged], [r[judged] for r in flagged]
    print(f'Tương quan với chơi thử, {name}: {corr(x, y):.2f}; sai số {100 * mean([(a - b) ** 2 for a, b in zip(x, y)]) ** .5:.1f} điểm')
