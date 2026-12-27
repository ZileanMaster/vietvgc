#!/usr/bin/env node
'use strict';
// The sample review as the page will show it: every mistake in it must get a reason sentence. Without this, an engine
// that stops sending `facts` (engine/src/review.rs) leaves the page silently without explanations.
//
//   node scripts/pages/check-reasons.js engine/web/dist/sample.json
const fs = require('fs');
const path = require('path');
const {reasons} = require(path.join(__dirname, '../../engine/web/explain.js'));
const {rows} = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const bad = rows.filter(r => r.verdict);
const silent = bad.filter(r => !reasons(r).length);
if (!bad.length || silent.length) {
  console.error(bad.length ? `no reason for turn(s) ${silent.map(r => `${r.turn} (P${r.side + 1})`).join(', ')}` : 'the sample has no mistakes to check');
  process.exit(1);
}
console.log(`reasons: all ${bad.length} mistakes explained`);
for (const r of bad) for (const s of reasons(r)) console.log(`  turn ${r.turn}: ${s}`);
