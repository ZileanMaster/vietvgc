'use strict';
// The statistics of tools/paired.js. Games come in pairs (2k, 2k+1): same two teams and battle seed, sides swapped.
// The interval is taken over pair scores, since the two games of a pair are not independent.
const fs = require('fs');
const {wilson} = require('../harness/lib/stats');

/** The games in a records file (other lines, and a line cut off by a stopped run, are left out). */
function readRecords(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').flatMap(l => {
    try { const r = JSON.parse(l); return r && Number.isInteger(r.game) ? [r] : []; } catch (e) { return []; }
  });
}

/** Player A's score in each finished pair, 0..1, from the games below `limit`. */
function pairScores(records, limit = Infinity) {
  const pairs = new Map();
  for (const r of records) {
    if (r.game >= limit) continue;
    const k = Math.floor(r.game / 2);
    if (!pairs.has(k)) pairs.set(k, new Map());
    pairs.get(k).set(r.game, r.winner === 'A' ? 1 : r.winner === 'tie' ? 0.5 : 0);
  }
  return [...pairs.values()].filter(g => g.size === 2).map(g => [...g.values()].reduce((a, b) => a + b) / 2);
}

function interval(scores, z) {
  const n = scores.length;
  const mean = scores.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  // every pair alike (or a single pair): the spread says nothing, so fall back to Wilson over the pairs
  if (sd === 0) { const w = wilson(mean * n, n, z); return {n, mean, lo: w.lo, hi: w.hi}; }
  const half = z * sd / Math.sqrt(n);
  return {n, mean, lo: Math.max(0, mean - half), hi: Math.min(1, mean + half)};
}

// Pocock's bound for two equally spaced looks at 95% overall; a single look uses 1.96.
const Z_TWO_LOOKS = 2.178, Z_ONE_LOOK = 1.96;

/**
 * What the games say about A (the new version) after a look at `limit` games, with `max` the most that may be played:
 * "accept", "reject" or "extend".
 */
function decide(records, {games, max, limit}) {
  const z = max > games ? Z_TWO_LOOKS : Z_ONE_LOOK;
  const s = interval(pairScores(records, limit), z);
  const verdict = s.lo > 0.5 ? 'accept' : limit < max && s.mean > 0.5 ? 'extend' : 'reject';
  return {...s, z, verdict};
}

/** Each side's decisions and failures, and whether a side failed too often for the match to count. */
function engineHealth(records, maxRate = 0.01) {
  const sides = [0, 1].map(i => records.reduce((s, r) => {
    for (const k of Object.keys(s)) s[k] += (r.engine && r.engine[i] && r.engine[i][k]) || 0;
    return s;
  }, {decisions: 0, fallbacks: 0, errors: 0}));
  return {sides, ok: sides.every(s => s.decisions > 0 && (s.fallbacks + s.errors) / s.decisions <= maxRate)};
}

module.exports = {readRecords, pairScores, interval, decide, engineHealth, Z_TWO_LOOKS, Z_ONE_LOOK};
