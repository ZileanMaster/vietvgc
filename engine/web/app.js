'use strict';
{
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const pct = x => Math.round(100 * x);
  const V = globalThis.VI;
  const num1 = x => (100 * x).toFixed(1).replace('.', ',');
  // the engine's words for a choice, in Vietnamese (the names stay as they are)
  const say = s => String(s).replace(/ -> /g, ' → ').replace(/: switch to /g, ': đổi sang ').replace(/: pass\b/g, ': bỏ lượt');
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = V[el.dataset.t];
  for (const el of document.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', V[el.dataset.tLabel]);
  $('log').placeholder = V.input_hint;
  $('limits').innerHTML = V.limits.map(l => `<li>${esc(l)}</li>`).join('');

  let game = {teams: null, names: {p1: '', p2: ''}, winner: null, rows: [], sample: true, replay: ''};
  let worker = null;
  // the games on the page: one, or a match's; `game` is the one shown
  let report = {games: [], of: 1, missing: [], note: '', shared: false, done: false};

  const who = s => {
    const n = game.names[s === 0 ? 'p1' : 'p2'];
    return n ? `${s === 0 ? 'P1' : 'P2'} ${n}` : V.player_n(s + 1);
  };

  // one point per turn: player 1's win chance before it (the first row of the turn)
  function points() {
    const by = new Map();
    for (const r of game.rows) if (!by.has(r.turn)) by.set(r.turn, r.p1_win);
    return [...by].sort((a, b) => a[0] - b[0]);
  }

  function draw() {
    const svg = $('chart');
    const W = svg.clientWidth || 600, H = svg.clientHeight || 300;
    const pad = {l: 40, r: 14, t: 14, b: 28};
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const pts = points();
    const css = getComputedStyle(document.body);
    const ink = css.getPropertyValue('--text').trim() || '#101418';
    const parts = [];
    const maxT = Math.max(2, ...pts.map(p => p[0]));
    const x = t => pad.l + (W - pad.l - pad.r) * (t - 1) / Math.max(1, maxT - 1);
    const y = v => pad.t + (H - pad.t - pad.b) * (1 - v);
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      parts.push(`<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="${v === 0.5 ? 2 : 1}"/>`);
      parts.push(`<text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${pct(v)}%</text>`);
    }
    const step = Math.max(1, Math.ceil(maxT / Math.max(2, Math.floor((W - 60) / 44))));
    for (let t = 1; t <= maxT; t += step) parts.push(`<text x="${x(t)}" y="${H - 8}" text-anchor="middle">T${t}</text>`);
    if (pts.length) {
      const area = `M${x(pts[0][0])},${y(0.5)} ` + pts.map(([t, v]) => `L${x(t)},${y(v)}`).join(' ') + ` L${x(pts[pts.length - 1][0])},${y(0.5)} Z`;
      parts.push(`<path d="${area}" fill="var(--blue)" opacity="0.10"/>`);
      parts.push(`<polyline points="${pts.map(([t, v]) => `${x(t)},${y(v)}`).join(' ')}" fill="none" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>`);
      for (const [t, v] of pts) parts.push(`<circle cx="${x(t)}" cy="${y(v)}" r="3.5" fill="${ink}"/>`);
      // the costly choices, marked on the turn they were made
      const bad = game.rows.filter(r => r.verdict === 'blunder' || r.verdict === 'mistake').sort((a, b) => b.loss - a.loss).slice(0, 4);
      const labels = new Map(); // how many labels a turn has already, so that both players' don't overlap
      for (const r of bad) {
        const k = labels.get(r.turn) || 0;
        labels.set(r.turn, k + 1);
        const v = (pts.find(p => p[0] === r.turn) || [0, 0.5])[1];
        const col = r.verdict === 'blunder' ? 'var(--bad)' : 'var(--warn)';
        const lx = Math.min(Math.max(x(r.turn), pad.l + 40), W - pad.r - 40);
        const above = v < 0.55;
        parts.push(`<circle cx="${x(r.turn)}" cy="${y(v)}" r="7" fill="none" stroke="${col}" stroke-width="3"/>`);
        parts.push(`<text x="${lx}" y="${y(v) + (above ? -14 - 17 * k : 24 + 17 * k)}" text-anchor="middle" style="fill:${col};font-weight:700">P${r.side + 1} −${pct(r.loss)}</text>`);
      }
    } else {
      parts.push(`<text x="${W / 2}" y="${H / 2}" text-anchor="middle">${V.no_turns_yet}</text>`);
    }
    svg.innerHTML = parts.join('');
  }

  function summary() {
    const rows = game.rows;
    const figs = [];
    let best = null;
    for (const r of rows) if (!best || r.loss > best.loss) best = r;
    const pts = points();
    if (best && best.loss >= 0.07) {
      const i = pts.findIndex(p => p[0] === best.turn);
      const after = pts[i + 1] ? pct(pts[i + 1][1]) : null;
      const before = i >= 0 ? pct(pts[i][1]) : null;
      $('finding').textContent = V.finding_bad(who(best.side), V.verdict[best.verdict], best.turn, pct(best.loss)) +
        (after !== null && before !== null ? V.finding_swing(before, after) : '');
      figs.push(`<div class="fig key"><b>−${pct(best.loss)}</b><small>${esc(V.fig_worst(best.turn, who(best.side)))}</small></div>`);
    } else if (rows.length) {
      $('finding').textContent = V.finding_clean(best ? pct(best.loss) : 0);
    }
    for (const s of [0, 1]) {
      const mine = rows.filter(r => r.side === s);
      if (!mine.length) continue;
      const avg = mine.reduce((a, r) => a + r.loss, 0) / mine.length;
      const n = v => mine.filter(r => r.verdict === v).length;
      figs.push(`<div class="fig"><b class="${s ? 'p2' : 'p1'}">${num1(avg)}</b><small>${esc(V.fig_avg(who(s), n('blunder'), n('mistake'), n('inaccuracy')))}</small></div>`);
    }
    if (game.winner === 0 || game.winner === 1) figs.push(`<div class="fig"><b>${game.winner === 0 ? 'P1' : 'P2'}</b><small>${V.fig_won}</small></div>`);
    $('figs').innerHTML = figs.join('');
    $('teams').innerHTML = game.teams ? game.teams.map((t, s) => `<span class="${s ? 'p2' : 'p1'}">${esc(who(s))}: ${t.map(esc).join(', ')}</span>`).join('') : '';
  }

  function table() {
    $('rows').innerHTML = game.rows.map(r => {
      const vd = r.verdict ? `<span class="v-${r.verdict}">${V.verdict[r.verdict]}</span> ` : '';
      const w = Math.min(100, 100 * r.loss / 0.4);
      const why = globalThis.VGCExplain.reasons(r);
      return `<tr${why.length ? ' class="has-why"' : ''}><td class="n">${r.turn}</td><td class="${r.side ? 'p2' : 'p1'}">P${r.side + 1}</td><td class="n">${pct(r.p1_win)}%</td>` +
        `<td>${esc(say(r.played))}</td><td><div class="bar"><i class="${r.verdict || ''}" style="width:${Math.max(2, w)}px"></i><span>${vd}${num1(r.loss)}</span></div></td>` +
        `<td>${r.same ? `<span class="same">${V.same}</span>` : esc(say(r.best))}</td></tr>` +
        (why.length ? `<tr class="why"><td colspan="6">${why.map(w => `<p>${esc(w)}</p>`).join('')}</td></tr>` : '');
    }).join('');
  }

  function render() {
    draw();
    summary();
    table();
    $('which').textContent = game.sample ? V.sample_note(game.replay) : report.shared ? V.shared_note + (game.replay ? ` (replay.pokemonshowdown.com/${game.replay})` : '') : '';
    $('keep').hidden = game.sample || !report.done || !report.games.some(g => g.rows.length);
    match();
  }

  const nameOf = (g, s) => g.names[s === 0 ? 'p1' : 'p2'] || V.player_n(s + 1);

  // over a match: the score, what each player gave up, the costliest mistake, and a button for each game
  function match() {
    const games = report.games;
    const show = games.length > 1 || report.missing.length > 0 || !!report.note;
    $('match').hidden = !show;
    if (!show) return;
    const players = new Map();
    let worst = null;
    for (const g of games) {
      for (const s of [0, 1]) {
        const name = nameOf(g, s);
        if (!players.has(name)) players.set(name, {wins: 0, rows: []});
        const p = players.get(name);
        if (g.winner === s) p.wins++;
        p.rows.push(...g.rows.filter(r => r.side === s));
      }
      for (const r of g.rows) if (!worst || r.loss > worst.r.loss) worst = {g, r};
    }
    const [a, b] = [...players.keys()];
    $('match-title').textContent = a && b ? V.match_title(a, players.get(a).wins, players.get(b).wins, b) : '';
    const lines = [];
    for (const [name, p] of players) {
      if (!p.rows.length) continue;
      const n = v => p.rows.filter(r => r.verdict === v).length;
      lines.push(V.match_player(name, num1(p.rows.reduce((t, r) => t + r.loss, 0) / p.rows.length), n('blunder'), n('mistake'), n('inaccuracy')));
    }
    if (worst && worst.r.verdict) {
      lines.push([V.match_worst(worst.g.no, worst.r.turn, nameOf(worst.g, worst.r.side), pct(worst.r.loss)), ...globalThis.VGCExplain.reasons(worst.r)].join(' '));
    }
    if (report.missing.length) lines.push(V.match_missing(report.missing.join(', ')));
    if (report.note) lines.push(report.note);
    $('match-lines').innerHTML = lines.map(l => `<p>${esc(l)}</p>`).join('');
    $('tabs').innerHTML = games.length < 2 ? '' : games.map((g, i) =>
      `<button type="button" data-i="${i}" aria-pressed="${g === game}">${esc(V.tab(g.no, g.winner === 0 || g.winner === 1 ? nameOf(g, g.winner) : ''))}</button>`).join('');
  }

  new ResizeObserver(draw).observe($('chart'));

  // a replay saved from Showdown (HTML), its JSON, or the plain log
  function logFrom(text) {
    const m = /<script[^>]*class="battle-log-data"[^>]*>([\s\S]*?)<\/script>/i.exec(text);
    if (m) return m[1].replace(/\\\//g, '/');
    const t = text.trim();
    if (t.startsWith('{')) {
      try { return JSON.parse(t).log || ''; } catch { /* not JSON */ }
    }
    return text;
  }

  const WHY = {'no sheets': V.no_sheets, 'no turns': V.no_turns};
  const REPLAY = /^(?:https?:\/\/)?replay\.pokemonshowdown\.com\/([a-z0-9-]+?)(?:\.json|\.log)?\/?(?:\?.*)?$/i;
  const fetched = new Map(); // replay id -> its log

  /** The log behind what's in the box: a replay link is fetched, anything else is read as it is. */
  async function sourceOf(text) {
    const m = REPLAY.exec(text.trim());
    if (!m) return {log: logFrom(text), replay: ''};
    const id = m[1].toLowerCase();
    if (!fetched.has(id)) {
      const res = await fetch(`https://replay.pokemonshowdown.com/${id}.json`);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), {status: res.status});
      fetched.set(id, String((await res.json()).log || ''));
    }
    // a private replay's password is in its id: it stays out of anything that gets shared
    return {log: fetched.get(id), replay: /pw$/.test(id) ? '' : id};
  }

  // the links in the box: one, or several games of a match, one per line
  const links = text => {
    const parts = text.trim().split(/[\s,]+/).filter(Boolean);
    return parts.length && parts.every(x => REPLAY.test(x) || globalThis.VGCMatch.MATCH_LINK.test(x)) ? parts : null;
  };

  // the choice of player shows the names as soon as the box holds a game
  async function names() {
    const text = $('log').value;
    let log = '';
    try { log = (await sourceOf((links(text) || [text])[0])).log; } catch { /* said when the review is asked for */ }
    if (text !== $('log').value) return;
    const found = {};
    for (const l of log.split('\n')) {
      const m = /^\|player\|(p[12])\|([^|]+)/.exec(l);
      if (m) found[m[1]] = m[2];
    }
    const sel = $('side'), was = sel.value;
    sel.options[1].textContent = V.side_only(found.p1 ? `P1 ${found.p1}` : V.player_n(1));
    sel.options[2].textContent = V.side_only(found.p2 ? `P2 ${found.p2}` : V.player_n(2));
    sel.value = was;
    shown = found;
  }
  let shown = {}; // the players of the game in the box

  let asked = 0;

  /** For findMatch: a link or an id to {log, id}. */
  async function load(source) {
    const link = REPLAY.test(source) ? source : `https://replay.pokemonshowdown.com/${source}`;
    const {log} = await sourceOf(link);
    return {log, id: REPLAY.exec(link)?.[1].toLowerCase()};
  }

  /** What to review: {of, missing, note, games: [{no, log, replay}]}. */
  async function gather(text) {
    const found = links(text);
    if (!found) return {of: 1, missing: [], note: '', games: [{no: 1, log: logFrom(text), replay: ''}]};
    let match = null, note = '';
    if ($('scope').value === 'match' || globalThis.VGCMatch.MATCH_LINK.test(found[0])) {
      $('status').textContent = V.finding_match;
      try {
        match = await globalThis.VGCMatch.findMatch(found, load);
      } catch (e) {
        if (e.status) throw e;
        note = found.length > 1 ? V.match_mixed : V.match_trouble;
      }
    }
    if (match?.trouble) note = V.match_trouble;
    const wanted = match ? match.games.map(g => ({no: g.no || 1, source: g.source})) : [{no: 1, source: found[0]}];
    const games = [];
    for (const g of wanted) {
      const {log, id} = await load(g.source);
      // a private replay's password is in its id: it stays out of anything that gets shared
      games.push({no: g.no, log, replay: !id || /pw$/.test(id) ? '' : id});
    }
    return {of: match?.of || 1, missing: match ? match.missing : [], note, games};
  }

  const why = k => WHY[k] || (/^(species|item|ability|move) /.test(k) ? V.unknown_thing(k) : V.failed(k));

  /** One game through the worker; resolves with what it was, once done. */
  function run({no, log, replay}, side, ms, onTurn) {
    return new Promise((resolve, reject) => {
      let g = null, total = 0, done = 0;
      worker.onmessage = e => {
        const m = e.data;
        if (m.type === 'start') {
          total = m.turns;
          g = {no, teams: m.teams, names: m.names, winner: m.winner, rows: [], sample: false, replay};
          report.games.push(g);
          onTurn(g, 0, total);
        } else if (m.type === 'rows') {
          g.rows.push(...m.rows);
          onTurn(g, ++done, total, m.turn);
        } else if (m.type === 'done') resolve(total);
        else if (m.type === 'error') reject(new Error(m.error));
      };
      worker.postMessage({log, ms, side});
    });
  }

  async function review(text) {
    const mine = ++asked;
    if (worker) worker.terminate();
    $('go').disabled = true;
    $('bar').style.width = '0';
    const stop = message => {
      $('status').textContent = message;
      $('go').disabled = false;
    };
    let plan;
    try {
      if (links(text)) $('status').textContent = V.fetching;
      plan = await gather(text);
    } catch (e) {
      if (mine === asked) stop(e.status === 404 ? V.fetch_404 : V.fetch_failed(e.message));
      return;
    }
    if (mine !== asked) return;
    plan.games = plan.games.filter(g => /\|turn\|/.test(g.log));
    if (!plan.games.length) { stop(V.not_a_log); return; }
    // the player is followed by name: which side they are can differ between games
    await names();
    const chosen = $('side').value === '2' ? null : shown[$('side').value === '0' ? 'p1' : 'p2'];
    const sideIn = log => {
      if ($('side').value === '2') return 2;
      const m = chosen && log.split('\n').map(l => /^\|player\|(p[12])\|([^|]+)/.exec(l)).find(x => x && x[2] === chosen);
      return m ? (m[1] === 'p1' ? 0 : 1) : +$('side').value;
    };
    worker = new Worker('worker.js');
    $('status').textContent = V.starting;
    report = {games: [], of: plan.of, missing: plan.missing, note: plan.note, shared: false, done: false};
    history.replaceState(null, '', location.pathname + location.search);
    let turns = 0, followed = null;
    for (let i = 0; i < plan.games.length; i++) {
      try {
        turns += await run(plan.games[i], sideIn(plan.games[i].log), +$('ms').value, (g, done, total, turn) => {
          if (mine !== asked) return;
          // the page follows the game being reviewed, unless another one was picked
          if (game === followed || !report.games.includes(game)) game = g;
          followed = g;
          $('bar').style.width = `${(100 * (i + done / Math.max(1, total)) / plan.games.length).toFixed(0)}%`;
          if (turn) $('status').textContent = (plan.games.length > 1 ? `${V.game_of(i + 1, plan.games.length, g.no)} · ` : '') + V.progress(turn, done, total);
          render();
          if (!done) $('finding').textContent = V.reviewing;
        });
      } catch (e) {
        if (mine === asked) stop(why(e.message));
        return;
      }
      if (mine !== asked) return;
    }
    report.done = true;
    stop(report.games.length > 1 ? V.done_match(report.games.length, turns) : V.done(turns));
    render();
  }

  function show(data) {
    asked++;
    if (worker) worker.terminate();
    $('go').disabled = false;
    $('bar').style.width = '0';
    $('status').textContent = '';
    const games = (data.games || [{no: 1, ...data}]).map(g => ({...g, sample: false}));
    report = {games, of: data.of || 1, missing: data.missing || [], note: '', shared: true, done: true};
    game = games[0];
    render();
  }

  /** What gets shared or saved. */
  const keep = () => (report.games.length > 1 ? {of: report.of, missing: report.missing, games: report.games} : report.games[0]);

  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    game = report.games[+b.dataset.i];
    render();
  });

  async function fromLink() {
    const m = /^#r=([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!m) return false;
    try { show(await globalThis.VGCReport.unpack(m[1])); } catch { $('status').textContent = V.bad_report; return false; }
    return true;
  }

  $('share').addEventListener('click', async () => {
    let url;
    try {
      url = `${location.origin}${location.pathname}#r=${await globalThis.VGCReport.pack(keep())}`;
    } catch { $('status').textContent = V.link_too_long; return; }
    if (url.length > 60000) { $('status').textContent = V.link_too_long; return; }
    history.replaceState(null, '', url);
    try { await navigator.clipboard.writeText(url); $('status').textContent = V.copied; } catch { $('status').textContent = V.copy_failed; }
  });
  $('save').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(globalThis.VGCReport.clean(keep()))], {type: 'application/json'}));
    a.download = `vietvgc-review${game.replay ? `-${game.replay}` : ''}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // a saved report opens as one; anything else goes into the box as a log
  async function take(file) {
    const text = await file.text();
    if (/^\s*\{/.test(text)) {
      let data;
      try { data = JSON.parse(text); } catch { data = null; }
      if (data && (data.rows || data.games)) {
        try { show(globalThis.VGCReport.clean(data)); } catch { $('status').textContent = V.bad_report; }
        return;
      }
    }
    $('log').value = logFrom(text);
    names();
  }

  $('f').addEventListener('submit', e => {
    e.preventDefault();
    review($('log').value);
  });
  $('file').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (f) await take(f);
    e.target.value = '';
  });
  const ta = $('log');
  ta.addEventListener('input', names);
  ta.addEventListener('dragover', e => { e.preventDefault(); ta.classList.add('drop'); });
  ta.addEventListener('dragleave', () => ta.classList.remove('drop'));
  ta.addEventListener('drop', async e => {
    e.preventDefault();
    ta.classList.remove('drop');
    const f = e.dataTransfer.files[0];
    if (f) await take(f);
  });
  addEventListener('hashchange', fromLink);

  addEventListener('claude:export', e => e.detail.setRows('#tbl', game.rows.map(r => ({
    Turn: r.turn, Player: `P${r.side + 1}`, 'P1 win': `${pct(r.p1_win)}%`, Played: r.played,
    Cost: (100 * r.loss).toFixed(1), Verdict: r.verdict, "Engine's choice": r.same ? 'same' : r.best,
  }))));

  names();
  fromLink().then(shown => {
    if (shown) return;
    fetch('sample.json').then(r => r.json()).then(s => {
      if (!game.sample) return;
      game = {...s, sample: true};
      render();
    }).catch(() => { $('finding').textContent = V.paste_to_start; draw(); });
  });
  draw();
}
