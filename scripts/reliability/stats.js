#!/usr/bin/env node
'use strict';
// Does the review agree with how games ended? Reads review_games.js's lines and prints a Markdown report.
//
//   node scripts/reliability/stats.js OUT.jsonl...
//
// 1. Calibration: of the turns where it gave player 1 a chance in a band, how often player 1 won.
// 2. Do winners make fewer costly choices than losers? Intervals are bootstrapped by game, since a game's turns
//    hang together.
// This shows the verdicts point the right way over many games; it can't show that any single verdict is right.
const fs = require('fs');

const games = process.argv.slice(2).flatMap(f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)));
if (games.length < 20) {
  console.error(`only ${games.length} games reviewed: too few to say anything`);
  process.exit(1);
}
const pc = x => `${(100 * x).toFixed(1)}%`;
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;

// a generator with a seed, so a rerun on the same reviews prints the same report
let state = 1;
const random = n => { state = (state * 48271) % 2147483647; return state % n; };
function interval(items, value) {
  const vals = [];
  for (let k = 0; k < 2000; k++) vals.push(value(Array.from(items, () => items[random(items.length)])));
  vals.sort((a, b) => a - b);
  return [vals[50], vals[1949]];
}

// one point per turn: player 1's chance before it
const turns = games.flatMap(g => {
  const seen = new Map();
  for (const r of g.rows) if (!seen.has(r.turn)) seen.set(r.turn, {p: r.p1_win, won: g.winner === 0 ? 1 : 0, turn: r.turn});
  return [...seen.values()];
});

console.log(`## Độ tin cậy của review\n\n${games.length} ván, ${turns.length} lượt, ${games.reduce((s, g) => s + g.rows.length, 0)} lựa chọn được chấm.\n`);
console.log('### 1. Xác suất thắng có đúng không\n\n| Engine cho P1 | Số lượt | P1 thắng thật |\n|---|---|---|');
for (let k = 0; k < 10; k++) {
  const band = turns.filter(t => Math.min(9, Math.floor(t.p * 10)) === k);
  if (band.length) console.log(`| ${k * 10}–${k * 10 + 10}% | ${band.length} | ${pc(mean(band.map(t => t.won)))} |`);
}
const clamp = p => Math.min(0.999, Math.max(0.001, p));
const loss = mean(turns.map(t => -(t.won ? Math.log(clamp(t.p)) : Math.log(1 - clamp(t.p)))));
console.log(`\nLog loss: ${loss.toFixed(3)} (tung đồng xu: 0.693, càng thấp càng tốt).`);
console.log('\n| Lượt | Đoán đúng người thắng |\n|---|---|');
for (const [name, lo, hi] of [['1', 1, 1], ['2–4', 2, 4], ['5–8', 5, 8], ['9 trở đi', 9, 1e9]]) {
  const band = turns.filter(t => t.turn >= lo && t.turn <= hi);
  if (band.length) console.log(`| ${name} | ${pc(mean(band.map(t => (t.p >= 0.5 ? t.won : 1 - t.won))))} |`);
}

const sides = games.map(g => [g.winner, 1 - g.winner].map(s => {
  const rows = g.rows.filter(r => r.side === s);
  return {n: rows.length, loss: rows.reduce((a, r) => a + r.loss, 0), blunders: rows.filter(r => r.verdict === 'blunder').length};
})).filter(([w, l]) => w.n && l.n);
const per = (list, i, key) => list.reduce((s, x) => s + x[i][key], 0) / list.reduce((s, x) => s + x[i].n, 0);
console.log('\n### 2. Người thắng có chơi ít lỗi hơn không\n\n| | Người thắng | Người thua | Chênh (khoảng tin cậy 95%) |\n|---|---|---|---|');
for (const [label, key] of [['Điểm mất trung bình mỗi lượt', 'loss'], ['Tỉ lệ lượt có lỗi nặng', 'blunders']]) {
  const gap = list => per(list, 1, key) - per(list, 0, key);
  const [lo, hi] = interval(sides, gap);
  console.log(`| ${label} | ${pc(per(sides, 0, key))} | ${pc(per(sides, 1, key))} | ${pc(gap(sides))} (${pc(lo)} đến ${pc(hi)}) |`);
}
const decided = sides.filter(([w, l]) => w.loss / w.n !== l.loss / l.n);
console.log(`\nNgười mất ít điểm hơn là người thắng ở ${pc(mean(decided.map(([w, l]) => (w.loss / w.n < l.loss / l.n ? 1 : 0))))} số ván (${decided.length} ván).`);
console.log('\nLưu ý: ở ván đang thua, khó có lựa chọn nào cứu được, nên chênh lệch này không tách được "lỗi gây thua" khỏi "thế thua làm điểm khác đi". Nó chỉ cho thấy đánh giá đi đúng hướng trên nhiều ván, không chứng minh từng đánh giá là đúng.');
