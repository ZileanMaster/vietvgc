#!/usr/bin/env node
'use strict';
// Accepts or rejects a new engine version by paired games against the old one, in real Showdown:
//
//   node tools/paired.js --old main --new HEAD                 (run from engine/; SHOWDOWN_DIR as for the harness)
//   node tools/paired.js --old main --new main --new-opts w=data/candidates/vnet_new.json
//
// --old, --new      git commits. Each is built in its own worktree, so each engine has its own code and data.
// --new-opts        extra player options for the new side only, e.g. "w=FILE", "u=FILE:d4" (tools/engine_player.js)
// --games 600       games at the first look (even). Accepted if the interval over pairs is above 50%.
// --max 1200        if the new version is ahead but not proven at the first look, go on to this many.
// --ms 300          thinking time per move      --sheets ots|cts   (cts to judge new usage data)
// --teams teams/real   --jobs (default half the logical CPUs)   --seed 1
// --out DIR         where the games are recorded; the same command again resumes a stopped run
// --work DIR        where versions are built (default ~/.cache/vietvgc-measure)
//
// Exit code: 0 accept, 1 reject, 2 the run is invalid or failed. Run nothing else heavy meanwhile.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync, spawnSync} = require('child_process');
const {readRecords, decide, engineHealth} = require('./paired_stats');

const ENGINE_DIR = path.join(__dirname, '..');

function parseArgs(argv) {
  const a = {old: null, new: null, 'new-opts': '', games: 600, max: null, ms: 300, sheets: 'ots', seed: 1,
    jobs: Math.max(1, Math.floor(os.availableParallelism() / 2)), teams: path.join(ENGINE_DIR, 'teams', 'real'),
    out: null, work: path.join(os.homedir(), '.cache', 'vietvgc-measure')};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || !(k in a) || argv[i + 1] === undefined) throw new Error(`bad argument: ${argv[i]}`);
    a[k] = ['games', 'max', 'ms', 'seed', 'jobs'].includes(k) ? Number(argv[i + 1]) : argv[i + 1];
  }
  if (!a.old || !a.new) throw new Error('need --old COMMIT and --new COMMIT');
  if (a.max === null) a.max = a.games * 2;
  for (const k of ['games', 'max']) if (!(a[k] > 0 && a[k] % 2 === 0)) throw new Error(`--${k} must be a positive even number`);
  if (a.max < a.games) throw new Error('--max is below --games');
  if (!(a.ms > 0 && a.jobs >= 1 && Number.isInteger(a.seed))) throw new Error('--ms, --jobs and --seed must be numbers');
  if (!['ots', 'cts'].includes(a.sheets)) throw new Error('--sheets is ots or cts');
  return a;
}

const git = (...args) => execFileSync('git', ['-C', ENGINE_DIR, ...args], {encoding: 'utf8'}).trim();

/** The engine binary of a commit, built in a worktree of its own (kept: the engine reads data from there). */
function build(commit, work) {
  const dir = path.join(work, commit.slice(0, 12));
  if (!fs.existsSync(dir)) { git('worktree', 'prune'); git('worktree', 'add', '--detach', dir, commit); }
  console.error(`building ${commit.slice(0, 7)} ...`);
  const r = spawnSync('cargo', ['build', '--release', '--bin', 'engine'], {cwd: path.join(dir, 'engine'), stdio: 'inherit',
    env: {...process.env, RUSTFLAGS: process.env.RUSTFLAGS || '-C target-cpu=native', CARGO_TARGET_DIR: path.join(dir, 'engine', 'target')}});
  if (r.status !== 0) throw new Error(`build of ${commit.slice(0, 7)} failed`);
  return path.join(dir, 'engine', 'target', 'release', 'engine');
}

/** w=, u= and h= name files: make them absolute and check that they are there. */
function playerOpts(text) {
  return text.split(':').filter(Boolean).map(p => {
    const m = /^([wuh])=(.*)$/.exec(p);
    if (!m) return p;
    const file = path.resolve(m[2]);
    if (!fs.existsSync(file)) throw new Error(`no such file: ${m[2]}`);
    return `${m[1]}=${file}`;
  });
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const commits = [a.old, a.new].map(ref => git('rev-parse', '--verify', `${ref}^{commit}`));
  const opts = playerOpts(a['new-opts']);
  const work = path.resolve(a.work);
  const out = path.resolve(a.out || path.join(work, 'runs', `${commits[0].slice(0, 7)}-${commits[1].slice(0, 7)}-${a.sheets}-${a.ms}ms-s${a.seed}`));
  fs.mkdirSync(out, {recursive: true});
  if (git('status', '--porcelain', '--untracked-files=no')) console.error('note: uncommitted changes are not part of either version');

  const [oldBin, newBin] = commits.map(c => build(c, work));
  const spec = (bin, extra) => ['eng', a.ms, a.sheets, `bin=${bin}`, ...extra].join(':');

  // a resumed run must be the same match
  const file = path.join(out, 'games.jsonl');
  const meta = {old: commits[0], new: commits[1], newOpts: opts, ms: a.ms, sheets: a.sheets, seed: a.seed,
    teams: path.resolve(a.teams), jobs: a.jobs, cpu: os.cpus()[0].model};
  if (fs.existsSync(file)) {
    const had = JSON.parse(fs.readFileSync(file, 'utf8').split('\n')[0]).meta;
    if (JSON.stringify(had) !== JSON.stringify(meta)) throw new Error(`${out} holds another match (or another machine or --jobs): use another --out`);
  }
  // rewrite without a line cut off by a stopped run
  fs.writeFileSync(file, [{meta}, ...readRecords(file)].map(r => JSON.stringify(r) + '\n').join(''));

  const playTo = limit => {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'sd_arena.js'), '--p1', spec(newBin, opts), '--p2', spec(oldBin, []),
      '--games', String(limit), '--jobs', String(a.jobs), '--seed', String(a.seed), '--teams', meta.teams, '--records', file],
    {stdio: ['ignore', 'ignore', 'inherit']});
    if (r.status !== 0) throw new Error('the match stopped with an error; the same command again resumes it');
    const records = readRecords(file).filter(g => g.game < limit);
    if (records.length !== limit) throw new Error(`${records.length} of ${limit} games recorded`);
    return records;
  };

  const t0 = Date.now();
  let limit = a.games, result, records;
  for (;;) {
    console.error(`playing up to game ${limit} (records: ${file})`);
    records = playTo(limit);
    result = decide(records, {games: a.games, max: a.max, limit});
    if (result.verdict !== 'extend' || !engineHealth(records).ok) break;
    console.error(`ahead but not proven at ${limit} games: going on to ${a.max}`);
    limit = a.max;
  }

  const health = engineHealth(records);
  const pct = x => (100 * x).toFixed(1) + '%';
  const wins = records.filter(r => r.winner === 'A').length, ties = records.filter(r => r.winner === 'tie').length;
  const verdict = !health.ok ? 'INVALID' : result.verdict === 'accept' ? 'ACCEPT' : 'REJECT';
  const text = [
    `new ${commits[1].slice(0, 7)}${opts.length ? ' ' + opts.join(':') : ''} vs old ${commits[0].slice(0, 7)}: ${a.sheets}, ${a.ms} ms, ${meta.cpu}, ${a.jobs} jobs`,
    `${records.length} games, W-L-T ${wins}-${records.length - wins - ties}-${ties}`,
    `score ${pct(result.mean)} over ${result.n} pairs, interval [${pct(result.lo)}, ${pct(result.hi)}] (z = ${result.z})`,
    ...health.sides.map((s, i) => `${i ? 'old' : 'new'}: ${s.decisions} decisions, ${s.fallbacks} fallbacks, ${s.errors} engine errors`),
    `${verdict} (${((Date.now() - t0) / 60000).toFixed(1)} min this run)`,
  ].join('\n');
  console.log(text);
  fs.writeFileSync(path.join(out, 'result.txt'), text + '\n');
  process.exit(verdict === 'ACCEPT' ? 0 : verdict === 'REJECT' ? 1 : 2);
}

if (require.main === module) {
  try { main(); } catch (e) { console.error(e.message); process.exit(2); }
}
module.exports = {parseArgs, playerOpts};
