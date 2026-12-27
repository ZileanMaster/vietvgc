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

  /** The sentences for a review row that has a verdict; empty when the engine sent no facts. */
  const reasons = row => (row.verdict && Array.isArray(row.facts) ? row.facts : []).map(sentence).filter(Boolean);

  const api = {reasons, kindOf};
  globalThis.VGCExplain = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
