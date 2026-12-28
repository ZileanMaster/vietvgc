'use strict';
// Một câu lý do cho mỗi lỗi, từ `facts` của engine (engine/src/review.rs): mỗi Pokémon chơi khác engine có
// {who, played, best, threat}. Phân loại lỗi theo app/src/engine/profile.ts (classifyMistake).
(() => {
  const PROTECTS = new Set(['Protect', 'Detect', 'Spiky Shield', "King's Shield", 'Baneful Bunker', 'Silk Trap', 'Burning Bulwark', 'Obstruct']);
  const isProtect = a => a.kind === 'move' && PROTECTS.has(a.move);

  function kindOf(f) {
    const p = f.played, b = f.best;
    if (p.kind === 'pass' || b.kind === 'pass') return null;
    if (p.kind === 'switch') return b.kind === 'switch' ? 'swap' : 'switched';
    if (b.kind === 'switch') return 'stayed';
    if (isProtect(p) && !isProtect(b)) return 'overprotect';
    if (isProtect(b) && !isProtect(p)) return 'underprotect';
    if (p.move === b.move) return !!p.mega === !!b.mega ? 'target' : 'mega';
    return 'move';
  }

  const hits = list => list.map(h => `${h.target} ~${h.pct}%${h.ko ? ', KO' : ''}`).join('; ');

  /** "Close Combat (Rillaboom ~65%, KO; đi trước theo Speed)". */
  function does(a) {
    const name = (a.mega ? 'Mega + ' : '') + a.move;
    if (isProtect(a)) return name;
    if (!a.hits || !a.hits.length) return `${name} (không gây sát thương trực tiếp)`;
    let s = hits(a.hits);
    if (a.priority > 0) s += '; có priority';
    else if (a.hits.length === 1 && a.hits[0].ko && a.hits[0].faster) s += '; đi trước theo Speed';
    return `${name} (${s})`;
  }

  function danger(t, who) {
    if (!t) return '';
    return t.ko ? `${t.by} có ${t.move} đủ KO ${who}` : `đòn mạnh nhất nhắm vào ${who} chỉ là ${t.move} của ${t.by} (~${t.pct}%)`;
  }

  function sentence(f) {
    const p = f.played, b = f.best, who = f.who, t = f.threat;
    switch (kindOf(f)) {
      case 'overprotect':
        return `${who} không nên Protect mà nên dùng ${does(b)}` + (!t ? '.' : t.ko ? `, dù ${danger(t, who)}.` : `: ${danger(t, who)}.`);
      case 'underprotect':
        return `${who} nên ${b.move} thay vì ${does(p)}` + (t ? `: ${danger(t, who)}.` : '.');
      case 'switched':
        return `${who} nên ở lại dùng ${does(b)} thay vì đổi sang ${p.to}.`;
      case 'stayed':
        return `${who} nên đổi sang ${b.to} thay vì dùng ${does(p)}` + (t ? `: ở lại thì ${danger(t, who)}.` : '.');
      case 'swap':
        return `${who} nên đổi sang ${b.to} thay vì ${p.to}.`;
      case 'target':
        return `${who} dùng đúng ${p.move} nhưng sai mục tiêu` +
          (b.hits && b.hits.length && p.hits && p.hits.length ? `: nên đánh ${hits(b.hits)} thay vì ${hits(p.hits)}.`
            : `: nên nhắm ${b.to || 'mục tiêu khác'} thay vì ${p.to || 'mục tiêu đã chọn'}.`);
      case 'mega':
        return b.mega ? `${who} nên Mega ngay lượt này rồi dùng ${b.move}.` : `${who} nên giữ Mega lại, chỉ dùng ${b.move}.`;
      case 'move':
        return `${who} nên dùng ${does(b)} thay vì ${does(p)}.`;
      default:
        return '';
    }
  }

  const plain = a => (a.kind === 'switch' ? `đổi sang ${a.to}` : `dùng ${a.mega ? 'Mega + ' : ''}${a.move}${a.to ? ` vào ${a.to}` : ''}`);
  const dealt = a => (a.hits || []).reduce((t, h) => t + h.pct + (h.ko ? 100 : 0), 0);

  /** The trial games' knockouts this turn: what speaks for the engine's choice, then what it costs. */
  function knockouts(row) {
    const pc = x => `${Math.round(100 * x)}%`;
    const say = f => `${f.who} ${f.side === row.side ? 'phe mình' : 'đối thủ'} bị KO ${pc(f.best)} (cách đã chơi: ${pc(f.played)})`;
    const helps = f => (f.side === row.side ? f.played > f.best : f.best > f.played);
    const good = row.faints.filter(helps).slice(0, 2), bad = row.faints.filter(f => !helps(f)).slice(0, 1);
    if (good.length) return `Chơi thử lượt này theo engine: ${good.map(say).join('; ')}${bad.length ? `. Đổi lại, ${say(bad[0])}` : ''}.`;
    if (bad.length) return `Ngay lượt này engine chịu thiệt: ${say(bad[0])}; lợi thế nó thấy nằm ở các lượt sau.`;
    return '';
  }

  /** The sentences for a review row that has a verdict; empty when the engine sent no facts. */
  function reasons(row) {
    if (!row.verdict || !Array.isArray(row.facts)) return [];
    // reports from before the engine tried each Pokémon's action by itself
    if (!Array.isArray(row.faints)) return row.facts.map(sentence).filter(Boolean);
    const one = row.cause === 0 || row.cause === 1;
    const about = one ? row.facts.filter(f => f.slot === row.cause) : row.facts;
    const proof = knockouts(row);
    let shown = 0;
    const out = about.map(f => {
      // numbers that don't favour the engine's choice would only mislead
      const clear = f.played.kind === 'move' && f.best.kind === 'move' && dealt(f.best) >= dealt(f.played) + 15;
      if (clear) shown++;
      return clear ? sentence(f) : `${f.who} nên ${plain(f.best)} thay vì ${f.played.kind === 'pass' ? 'bỏ lượt' : plain(f.played)}.`;
    });
    if (!out.length) return [];
    if (one && row.facts.length > 1) out.push(`Lỗi nằm chủ yếu ở ${about[0].who}: chỉ sửa riêng nó đã lấy lại phần lớn cơ hội thắng.`);
    if (row.cause === 'both') out.push('Hai thay đổi này phải đi cùng nhau: sửa riêng một Pokémon không đỡ được nhiều.');
    if (row.cause === 'either') out.push('Chỉ cần sửa một trong hai là đã lấy lại phần lớn cơ hội thắng.');
    if (proof) out.push(proof);
    else if (!shown) out.push('Số KO trong lượt này không khác nhiều; engine thấy lợi thế ở các lượt sau.');
    return out;
  }

  const api = {reasons, kindOf};
  globalThis.VGCExplain = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
