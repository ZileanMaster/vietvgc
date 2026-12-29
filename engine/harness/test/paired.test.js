'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {pairScores, interval, decide, engineHealth} = require('../../tools/paired_stats');
const {parseArgs} = require('../../tools/paired');

// pair k is won twice, split, or lost twice by the given shares
const match = (won, split, lost) => [...Array(won).fill(['A', 'A']), ...Array(split).fill(['A', 'B']), ...Array(lost).fill(['B', 'B'])]
  .flatMap((p, k) => p.map((winner, i) => ({game: 2 * k + i, winner})));

test('pair scores skip half-played pairs and games past the limit', () => {
  const r = [{game: 0, winner: 'A'}, {game: 1, winner: 'tie'}, {game: 2, winner: 'A'}, {game: 4, winner: 'B'}, {game: 5, winner: 'B'}];
  assert.deepStrictEqual(pairScores(r), [0.75, 0]);
  assert.deepStrictEqual(pairScores(r, 4), [0.75]);
});

test('identical pairs do not give a zero-width interval', () => {
  const s = interval([1, 1, 1], 1.96);
  assert.ok(s.lo < 1 && s.lo > 0.3);
});

test('accept, extend, reject', () => {
  const look = {games: 600, max: 1200, limit: 600};
  assert.strictEqual(decide(match(90, 160, 50), look).verdict, 'accept');
  assert.strictEqual(decide(match(62, 184, 54), look).verdict, 'extend');   // ahead, not proven
  assert.strictEqual(decide(match(50, 190, 60), look).verdict, 'reject');   // behind: no second look
  assert.strictEqual(decide(match(62, 184, 54), {...look, limit: 1200}).verdict, 'reject');   // last look
});

test('a side that often falls back to the heuristic voids the match', () => {
  const rec = f => [{game: 0, winner: 'A', engine: [{decisions: 100, fallbacks: 0, errors: 0}, {decisions: 100, fallbacks: f, errors: 0}]}];
  assert.strictEqual(engineHealth(rec(1)).ok, true);
  assert.strictEqual(engineHealth(rec(2)).ok, false);
});

test('arguments', () => {
  assert.strictEqual(parseArgs(['--old', 'main', '--new', 'HEAD']).max, 1200);
  assert.throws(() => parseArgs(['--old', 'main']));
  assert.throws(() => parseArgs(['--old', 'a', '--new', 'b', '--games', '601']));
});
