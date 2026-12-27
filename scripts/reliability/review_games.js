#!/usr/bin/env node
'use strict';
// Reviews logged games exactly as the review page does (the built worker and WebAssembly engine), for stats.js.
//
//   node scripts/reliability/review_games.js IN.jsonl OUT.jsonl MS SHARD SHARDS
//
// IN: fetch_replays.py's lines. Only every SHARDS-th game from SHARD is reviewed, so several processes can share a
// file. OUT: one line per game, {winner, rows}, without names, teams or replay ids.
const fs = require('fs');
const path = require('path');
const DIST = path.join(__dirname, '../../engine/web/dist');
const [, , input, output, ms = '1000', shard = '0', shards = '1'] = process.argv;

global.self = global;
global.fetch = async u => ({arrayBuffer: async () => fs.readFileSync(path.join(DIST, u))});
let game = null, finish = null;
global.postMessage = m => {
  if (m.type === 'start') game = {winner: m.winner, rows: []};
  else if (m.type === 'rows') {
    game.rows.push(...m.rows.map(r => ({turn: r.turn, side: r.side, p1_win: r.p1_win, loss: r.loss, verdict: r.verdict})));
  } else if (m.type === 'done') finish(game);
  else if (m.type === 'error') finish(null);
};
require(path.join(DIST, 'worker.js'));

(async () => {
  const lines = fs.readFileSync(input, 'utf8').split('\n').filter(Boolean);
  let done = 0, left = 0;
  fs.writeFileSync(output, '');
  for (let i = +shard; i < lines.length; i += +shards) {
    const result = await new Promise(resolve => {
      finish = resolve;
      self.onmessage({data: {log: JSON.parse(lines[i]).log, ms: +ms}});
    });
    if (result && (result.winner === 0 || result.winner === 1) && result.rows.length) {
      fs.appendFileSync(output, JSON.stringify(result) + '\n');
      done++;
    } else left++;
    if ((done + left) % 10 === 0) console.log(`shard ${shard}: ${done} reviewed, ${left} left out`);
  }
  console.log(`shard ${shard} finished: ${done} reviewed, ${left} left out`);
})();
