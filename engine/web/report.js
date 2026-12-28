'use strict';
// Một báo cáo review đóng gói để chia sẻ, không cần máy chủ: trong phần #r= của link (deflate + base64url) hoặc file
// .json. Link và file đến từ người lạ, nên khi mở lại mọi trường đều được kiểm tra và ép kiểu (clean).
(() => {
  const MAX_TEXT = 2e6; // bytes of JSON a report may unpack to
  const VERDICTS = ['blunder', 'mistake', 'inaccuracy', ''];
  const str = (s, n = 200) => String(s ?? '').slice(0, n);
  const num = (x, lo, hi) => Math.min(hi, Math.max(lo, Number(x) || 0));
  const round = x => Math.round(x * 10000) / 10000;
  const list = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);

  const hit = h => ({target: str(h.target, 40), pct: num(h.pct, 0, 100), ko: !!h.ko, faster: !!h.faster});
  const action = a => ({kind: ['move', 'switch', 'pass'].includes(a?.kind) ? a.kind : 'pass', move: str(a?.move, 40),
    to: a?.to == null ? null : str(a.to, 40), mega: !!a?.mega, priority: num(a?.priority, -7, 7), hits: list(a?.hits, 4).map(hit)});
  const faint = f => ({side: f?.side === 1 ? 1 : 0, who: str(f?.who, 40), played: round(num(f?.played, 0, 1)), best: round(num(f?.best, 0, 1))});
  const fact = f => ({slot: f.slot === 1 ? 1 : 0, who: str(f.who, 40), played: action(f.played), best: action(f.best),
    threat: f.threat ? {by: str(f.threat.by, 40), move: str(f.threat.move, 40), pct: num(f.threat.pct, 0, 100), ko: !!f.threat.ko} : null});

  /** A report in known shape and types, whatever came in; throws when it isn't one. It holds one game, or the games
   * of a match: {v: 2, of, missing, games: [{no, ...game}]}. */
  function clean(d) {
    if (d && Array.isArray(d.games)) {
      const games = d.games.slice(0, 5).map(g => ({no: Math.round(num(g?.no, 1, 5)), ...one(g)}));
      if (!games.length) throw new Error('not a report');
      return {v: 2, of: Math.round(num(d.of, 1, 5)), missing: list(d.missing, 5).map(n => Math.round(num(n, 1, 5))), games};
    }
    return one(d);
  }

  function one(d) {
    if (!d || !Array.isArray(d.rows) || !d.rows.length) throw new Error('not a report');
    const verdict = v => (VERDICTS.includes(v) ? v : '');
    return {
      v: 1,
      names: {p1: str(d.names?.p1, 40), p2: str(d.names?.p2, 40)},
      teams: Array.isArray(d.teams) && d.teams.length === 2 ? d.teams.map(t => list(t, 6).map(n => str(n, 40))) : null,
      winner: d.winner === 0 || d.winner === 1 ? d.winner : null,
      replay: /^[a-z0-9-]{1,120}$/.test(d.replay) ? d.replay : '',
      rows: d.rows.slice(0, 600).map(r => {
        const out = {turn: Math.round(num(r.turn, 0, 999)), side: r.side === 1 ? 1 : 0, p1_win: round(num(r.p1_win, 0, 1)),
          loss: round(num(r.loss, 0, 1)), verdict: verdict(r.verdict), same: !!r.same, played: str(r.played), best: str(r.best)};
        // only the mistakes are explained, so only they carry facts (it keeps the link short)
        if (out.verdict && Array.isArray(r.facts)) {
          out.facts = list(r.facts, 2).map(fact);
          if (Array.isArray(r.faints)) out.faints = r.faints.slice(0, 4).map(faint);
          if ([0, 1, 'both', 'either'].includes(r.cause)) out.cause = r.cause;
        }
        return out;
      }),
    };
  }

  const b64 = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

  async function through(bytes, stream, max) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const parts = [];
    let n = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      n += value.length;
      if (n > max) { await reader.cancel(); throw new Error('report too large'); }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  const pack = async report => b64(await through(new TextEncoder().encode(JSON.stringify(clean(report))), new CompressionStream('deflate-raw'), MAX_TEXT));
  const unpack = async s => clean(JSON.parse(new TextDecoder().decode(await through(unb64(s), new DecompressionStream('deflate-raw'), MAX_TEXT))));

  const api = {clean, pack, unpack};
  globalThis.VGCReport = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
