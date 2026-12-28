//! Game review's core (the `review` binary and the WebAssembly build): for one turn of a logged game
//! (`tools/logs/ingest.js`'s record), each side's win chance, the engine's best choice, what the player did and what
//! it cost. See `src/bin/review.rs` for how the values are read.
use crate::dex::dex;
use crate::logmatch::match_act;
use crate::position::from_json;
use crate::rng::{FixedRng, Xoshiro};
use crate::search::{advance, played_on, search_multi_with, value_pair_deep, SearchParams, SearchResult};
use crate::sim::choice::{Choice, SlotChoice};
use crate::sim::damage::ActiveMove;
use crate::sim::Ctx;
use crate::state::{Battle, Pos, RequestKind};
use serde_json::{json, Value};

pub fn mon_name(b: &Battle, p: Pos) -> String {
    b.mon(p).map(|m| dex().sp(m.species).name.clone()).unwrap_or_else(|| "-".into())
}

/// A choice in words: "Raichu: Zap Cannon -> Kingambit (Mega); Kingambit: switch to Ceruledge".
pub fn describe(b: &Battle, side: usize, c: &Choice) -> String {
    let d = dex();
    let mut parts = vec![];
    for k in 0..2 {
        let p = Pos::new(side, k);
        if !b.is_active_alive(p) {
            continue;
        }
        let who = mon_name(b, p);
        let what = match c.slots[k] {
            SlotChoice::Pass => "pass".to_string(),
            SlotChoice::Switch(i) => format!("switch to {}", d.sp(b.sides[side].mons[i as usize].species).name),
            SlotChoice::Move { slot, target, mega } => {
                let m = b.m(p);
                let mv = if slot >= 4 { "Struggle".to_string() } else { d.mv(m.moves[slot as usize]).name.clone() };
                let tgt = match target {
                    t if t > 0 => format!(" -> {}", mon_name(b, Pos::new(1 - side, (t - 1) as usize))),
                    t if t < 0 => format!(" -> {}", mon_name(b, Pos::new(side, (-t - 1) as usize))),
                    _ => String::new(),
                };
                format!("{mv}{tgt}{}", if mega { " (Mega)" } else { "" })
            }
        };
        parts.push(format!("{who}: {what}"));
    }
    parts.join("; ")
}

/// One move's damage on one Pokémon as the position stands (a middle roll, no crit; accuracy and Protect not counted):
/// `pct` of the target's maximum HP, and whether it is enough for a KO from its current HP.
fn hit(b: &Battle, p: Pos, am: &ActiveMove, t: Pos, spread: bool) -> Option<(u32, bool)> {
    let mut c = *b;
    let mut rng = FixedRng { f: 0.5 };
    let dmg = c.get_damage(&mut Ctx::new(&mut rng), p, t, am)?.damage;
    let dmg = if spread { dmg * 3 / 4 } else { dmg };
    let m = b.mon(t)?;
    Some(((dmg * 100 / (m.maxhp as u32).max(1)).min(100), dmg >= m.hp as u32))
}

/// What one Pokémon's action does, for the review page to explain a choice with: the move, whom it hits and how hard,
/// its priority, and whether the user is faster than the target.
fn action_facts(b: &Battle, p: Pos, c: SlotChoice) -> Value {
    let d = dex();
    match c {
        SlotChoice::Pass => json!({"kind": "pass"}),
        SlotChoice::Switch(i) => json!({"kind": "switch", "to": d.sp(b.sides[p.side as usize].mons[i as usize].species).name}),
        SlotChoice::Move { slot, target, mega } => {
            if slot >= 4 {
                return json!({"kind": "move", "move": "Struggle"});
            }
            let mut c = *b;
            let mut rng = FixedRng { f: 0.5 };
            let mut cx = Ctx::new(&mut rng);
            if mega {
                c.mega_evolve(&mut cx, p);
            }
            let id = c.m(p).moves[slot as usize];
            let priority = c.move_priority(p, slot, &mut cx).0;
            let foes: Vec<Pos> = (0..2).map(|k| Pos::new(1 - p.side as usize, k)).filter(|&t| c.is_active_alive(t)).collect();
            let spread = d.mv(id).target.is_spread();
            let targets: Vec<Pos> = if spread {
                foes.clone()
            } else if target > 0 {
                vec![Pos::new(1 - p.side as usize, (target - 1) as usize)]
            } else {
                vec![]
            };
            let am = ActiveMove::new(id);
            let hits: Vec<Value> = targets
                .iter()
                .filter(|&&t| c.is_active_alive(t))
                .filter_map(|&t| {
                    let (pct, ko) = hit(&c, p, &am, t, spread && foes.len() > 1)?;
                    Some(json!({"target": mon_name(&c, t), "pct": pct, "ko": ko, "faster": c.action_speed(p) > c.action_speed(t)}))
                })
                .collect();
            json!({"kind": "move", "move": d.mv(id).name, "mega": mega, "priority": priority, "spread": spread,
                "to": if target > 0 && !spread { Some(mon_name(&c, Pos::new(1 - p.side as usize, (target - 1) as usize))) } else { None },
                "hits": hits})
        }
    }
}

/// The hardest hit either opposing Pokémon had on `p` as the position stands, from the moves on its sheet.
fn threat(b: &Battle, p: Pos) -> Option<Value> {
    let d = dex();
    let mut best: Option<(u32, bool, Value)> = None;
    for k in 0..2 {
        let f = Pos::new(1 - p.side as usize, k);
        if !b.is_active_alive(f) {
            continue;
        }
        let two = (0..2).filter(|&j| b.is_active_alive(Pos::new(p.side as usize, j))).count() > 1;
        for &id in b.m(f).moves.iter() {
            if (id as usize) == 0 {
                continue;
            }
            let Some((pct, ko)) = hit(b, f, &ActiveMove::new(id), p, two && d.mv(id).target.is_spread()) else { continue };
            if best.as_ref().map_or(true, |x| (ko, pct) > (x.1, x.0)) {
                best = Some((pct, ko, json!({"by": mon_name(b, f), "move": d.mv(id).name, "pct": pct, "ko": ko,
                    "faster": b.action_speed(f) > b.action_speed(p)})));
            }
        }
    }
    best.map(|x| x.2)
}

/// For each of the side's Pokémon whose action differs from the engine's: both actions and the threat it was under.
fn facts(b: &Battle, side: usize, played: &Choice, best: &Choice) -> Vec<Value> {
    (0..2)
        .filter_map(|k| {
            let p = Pos::new(side, k);
            (b.is_active_alive(p) && played.slots[k] != best.slots[k]).then(|| {
                json!({"slot": k, "who": mon_name(b, p), "played": action_facts(b, p, played.slots[k]),
                    "best": action_facts(b, p, best.slots[k]), "threat": threat(b, p)})
            })
        })
        .collect()
}

pub fn verdict(loss: f32) -> &'static str {
    if loss >= 0.15 {
        "blunder"
    } else if loss >= 0.07 {
        "mistake"
    } else if loss >= 0.03 {
        "inaccuracy"
    } else {
        ""
    }
}

/// The player's actual choice for `side`, from the record's acts; None when a slot's act can't be told.
pub fn actual_choice(b: &Battle, side: usize, acts: &serde_json::Value) -> Option<Choice> {
    let mut c = Choice::PASS;
    let mut any = false;
    for k in 0..2 {
        if !b.is_active_alive(Pos::new(side, k)) {
            continue;
        }
        let act = &acts[side][k];
        if act.is_null() {
            return None;
        }
        let opts = b.slot_options(side, k, false);
        let i = match_act(b, side, k, &opts, act).ok()?;
        c.slots[k] = opts[i];
        any = true;
    }
    if any {
        Some(c)
    } else {
        None
    }
}

/// The opponent's play the review values choices against: the human policy with weight `human`, its best play otherwise.
pub fn reply_model(r: &SearchResult, human: f32) -> Vec<(Choice, f32)> {
    let lam = if r.opp_human.len() == r.opp_choices.len() { human } else { 0.0 };
    let z = r.opp_policy.iter().sum::<f32>().max(1e-9);
    (0..r.opp_choices.len())
        .map(|j| (r.opp_choices[j], lam * r.opp_human.get(j).copied().unwrap_or(0.0) + (1.0 - lam) * r.opp_policy[j] / z))
        .collect()
}

/// The reply at `u` (0 to 1) of the model's cumulative chances.
pub fn draw(model: &[(Choice, f32)], u: f32) -> Choice {
    let mut x = u * model.iter().map(|m| m.1).sum::<f32>();
    for &(c, q) in model {
        if x < q {
            return c;
        }
        x -= q;
    }
    model.iter().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0
}

/// The duel: choices of `side`'s tried against the same replies (drawn from the opponent's model) with the same dice.
///
/// The search looks a second turn ahead only below the choices it would play, so a played choice it dislikes is valued
/// by one turn and the engine's by two, and the best of many noisy values is too high. Here each gets the same: `ROUND`
/// games three turns on as people play (`played_on`) and one two-turn lookahead a round. Against games played out,
/// that is much closer than the search's own difference (`bin/verdictcheck`, docs/ENGINE.md).
const ROUND: usize = 16;
const ROUNDS: usize = 16;
/// Rounds played whatever the clock says.
const LEAST: usize = 5;

struct Duel {
    model: Vec<(Choice, f32)>,
    seed: u64,
}

impl Duel {
    fn reply(&self, k: usize) -> (Choice, u64) {
        let mut rng = Xoshiro::new(self.seed ^ (k as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
        // the replies spread over the draws as their chances are
        let u = (self.seed as f64 / u64::MAX as f64 + k as f64 * 0.618_033_988_749_894_9).fract() as f32;
        (draw(&self.model, u), rng.next_u64())
    }

    /// Each choice's value for `side`, less the first one's; and the rounds played, `most` at most or until `ms` is up.
    fn run(&self, b: &Battle, side: usize, rows: &[Choice], deep: bool, most: usize, ms: u64) -> (Vec<f32>, usize) {
        let t0 = crate::clock::Instant::now();
        let mut race = vec![0f64; rows.len()];
        let mut two = vec![0f64; rows.len()];
        let mut n = 0;
        while n < most && (n < LEAST || (t0.elapsed().as_millis() as u64) < ms) {
            for k in n * ROUND..(n + 1) * ROUND {
                let (o, sd) = self.reply(k);
                for (i, &c) in rows.iter().enumerate() {
                    let v = played_on(b, if side == 0 { [c, o] } else { [o, c] }, 3, sd, None).0;
                    race[i] += if side == 0 { v } else { 1.0 - v } as f64;
                }
            }
            if deep {
                let (o, sd) = self.reply(n);
                for (i, &c) in rows.iter().enumerate() {
                    two[i] += value_pair_deep(b, side, c, o, 1, sd) as f64;
                }
            }
            n += 1;
        }
        let at = |i: usize| {
            let r = (race[i] - race[0]) / (n * ROUND) as f64;
            if deep { (0.5 * r + 0.5 * (two[i] - two[0]) / n as f64) as f32 } else { r as f32 }
        };
        ((0..rows.len()).map(at).collect(), n)
    }

    /// How often each Pokémon is knocked out this very turn, after each of two choices: `[{side, who, played, best}]`,
    /// those where the two differ by 15 points or more, the widest first.
    fn faints(&self, b: &Battle, side: usize, two: [Choice; 2]) -> Vec<Value> {
        const N: usize = 256;
        let mut out = [[[0u32; 6]; 2]; 2];
        for k in 0..N {
            let (o, sd) = self.reply(k);
            for (w, &c) in two.iter().enumerate() {
                let mut t = *b;
                let mut rng = Xoshiro::new(sd);
                advance(&mut t, &mut Ctx::new(&mut rng), if side == 0 { [c, o] } else { [o, c] });
                for s in 0..2 {
                    for i in 0..b.sides[s].n as usize {
                        out[w][s][i] += (!b.sides[s].mons[i].fainted && t.sides[s].mons[i].fainted) as u32;
                    }
                }
            }
        }
        let mut all: Vec<(f32, Value)> = vec![];
        for s in 0..2 {
            for i in 0..b.sides[s].n as usize {
                let [p, e] = [0, 1].map(|w| out[w][s][i] as f32 / N as f32);
                if (p - e).abs() >= 0.15 {
                    let who = &dex().sp(b.sides[s].mons[i].species).name;
                    all.push(((p - e).abs(), json!({"side": s, "who": who, "played": p, "best": e})));
                }
            }
        }
        all.sort_by(|a, b| b.0.total_cmp(&a.0));
        all.into_iter().map(|x| x.1).collect()
    }
}

/// Which of the two Pokémon's actions cost the win chance: each is changed to the engine's alone, the other left as
/// played. 0 or 1 when that one alone gives back most of the loss and the other doesn't; "both" when neither does (the
/// two actions only work together); "either" when each does; null when only one differs or the mix isn't legal.
fn blame(b: &Battle, side: usize, duel: &Duel, act: Choice, best: Choice, rounds: usize) -> Value {
    if (0..2).any(|k| act.slots[k] == best.slots[k]) {
        return Value::Null;
    }
    let legal = b.legal_choices(side, false);
    let alone = [0, 1].map(|k| {
        let mut c = act;
        c.slots[k] = best.slots[k];
        c
    });
    if alone.iter().any(|c| !legal.contains(c)) {
        return Value::Null;
    }
    let (d, _) = duel.run(b, side, &[act, best, alone[0], alone[1]], false, rounds, u64::MAX);
    if d[1] <= 0.0 {
        return Value::Null;
    }
    match [d[2] >= 0.6 * d[1], d[3] >= 0.6 * d[1]] {
        [true, false] => json!(0),
        [false, true] => json!(1),
        [false, false] => json!("both"),
        _ => json!("either"),
    }
}

/// The review of one record: a JSON object per side that chose (`only_side` to review one), with `g`, `turn`,
/// `side`, `p1_win` (player 1's win chance, both sides at equilibrium), `value` (the side's, against the
/// opponent's likely play), `played`, `played_value`, `best`, `best_value`, `loss`, `verdict`, `sims`, `rank` (the
/// played choice's rank among the `choices` searched, 1 = the top play), `slot_match` (per Pokémon that chose,
/// whether its action matches the top play's), `facts` (for each that differs: what both actions do, see
/// `facts`). `loss`, `best` and the verdict come from the duel when the search saw a loss of 3 points or more
/// (`searched_loss`), with `cause` (`blame`) and `faints` (`Duel::faints`). Empty when the
/// record's state can't be read or nobody chose.
pub fn review_record(v: &Value, params: &SearchParams, only_side: Option<usize>) -> Vec<Value> {
    let mut out = vec![];
    let Ok(pos) = from_json(&v["state"]) else { return out };
    let b = &pos.battle;
    if b.ended || b.request != RequestKind::Move {
        return out;
    }
    let g = v["g"].as_str().unwrap_or("");
    let turn = v["turn"].as_i64().unwrap_or(0);
    for s in 0..2usize {
        if only_side.map_or(false, |x| x != s) {
            continue;
        }
        let Some(act) = actual_choice(b, s, &v["acts"]) else { continue };
        let Some((mut o, _)) = review_choice(b, s, act, params) else { continue };
        o["g"] = json!(g);
        o["turn"] = json!(turn);
        out.push(o);
    }
    out
}

/// One side's choice reviewed: `review_record`'s object without `g` and `turn`, and the engine's choice.
pub fn review_choice(b: &Battle, s: usize, act: Choice, params: &SearchParams) -> Option<(Value, Choice)> {
    let r = search_multi_with(std::slice::from_ref(b), s, params, &[act]);
    let ai = r.choices.iter().position(|c| *c == act)?;
    let (bi, &bv) = r.row_values.iter().enumerate().max_by(|x, y| x.1.partial_cmp(y.1).unwrap()).unwrap();
    let av = r.row_values[ai];
    let searched = (bv - av).max(0.0);
    // a loss worth a verdict is settled by a duel between the choice played and the search's best three
    let (mut bi, mut bv, mut av, mut loss) = (bi, bv, av, searched);
    let (mut cause, mut faints) = (Value::Null, vec![]);
    if !verdict(searched).is_empty() {
        let mut order: Vec<usize> = (0..r.choices.len()).filter(|&i| i != ai).collect();
        order.sort_by(|&x, &y| r.row_values[y].total_cmp(&r.row_values[x]));
        order.truncate(3);
        let duel = Duel { model: reply_model(&r, params.human), seed: Xoshiro::new(params.seed ^ 0xD0E1).next_u64() };
        let rows: Vec<Choice> = std::iter::once(act).chain(order.iter().map(|&i| r.choices[i])).collect();
        let (d, n) = duel.run(b, s, &rows, true, ROUNDS, params.time_ms.max(500));
        let k = (1..rows.len()).max_by(|&x, &y| d[x].total_cmp(&d[y])).unwrap();
        loss = d[k].clamp(0.0, 1.0);
        if loss > 0.0 {
            (bi, bv) = (order[k - 1], r.row_values[order[k - 1]]);
        } else {
            (bi, bv) = (ai, av);
        }
        av = (bv - loss).max(0.0);
        if !verdict(loss).is_empty() {
            cause = blame(b, s, &duel, act, rows[k], n);
            // with one Pokémon to blame, what changing its action alone does
            let mut fix = rows[k];
            if let Some(one) = cause.as_u64() {
                fix.slots[1 - one as usize] = act.slots[1 - one as usize];
            }
            faints = duel.faints(b, s, [act, fix]);
        }
    }
    // the played choice's rank among the searched choices (1: the engine's top play), and per Pokémon slot
    // whether it matches the top play (for agreement benchmarks)
    let rank = 1 + r.row_values.iter().filter(|x| **x > r.row_values[ai]).count();
    let slots: Vec<bool> = (0..2)
        .filter(|&k| b.is_active_alive(Pos::new(s, k)))
        .map(|k| act.slots[k] == r.choices[bi].slots[k])
        .collect();
    let o = json!({
        "side": s, "value": r.value,
        "p1_win": if s == 0 { r.eq_value } else { 1.0 - r.eq_value },
        "played": describe(b, s, &act), "played_value": av, "played_policy": r.policy[ai],
        "best": describe(b, s, &r.choices[bi]), "best_value": bv, "same": bi == ai,
        "loss": loss, "verdict": verdict(loss), "sims": r.sims,
        "rank": rank, "choices": r.choices.len(), "slot_match": slots,
        "searched_loss": searched, "facts": facts(b, s, &act, &r.choices[bi]), "cause": cause, "faints": faints,
    });
    Some((o, r.choices[bi]))
}

/// Each side's win chance before a record's turn, whether or not the log shows what it chose. `review_record` needs the
/// choice, so it leaves out the turns where a Pokémon fainted or was stopped before it moved: the ones that went badly.
/// Compare values with results on these, never on the reviewed turns alone.
pub fn value_record(v: &Value, params: &SearchParams, only_side: Option<usize>) -> Vec<Value> {
    let Ok(pos) = from_json(&v["state"]) else { return vec![] };
    let b = &pos.battle;
    if b.ended || b.request != RequestKind::Move {
        return vec![];
    }
    (0..2usize)
        .filter(|&s| only_side.map_or(true, |x| x == s))
        .map(|s| {
            let r = search_multi_with(std::slice::from_ref(b), s, params, &[]);
            json!({"g": v["g"].as_str().unwrap_or(""), "turn": v["turn"].as_i64().unwrap_or(0), "side": s, "value": r.value,
                "known": actual_choice(b, s, &v["acts"]).is_some()})
        })
        .collect()
}

/// The teams of a record's position, by species name (`[p1, p2]`).
pub fn teams(v: &Value) -> Option<[Vec<String>; 2]> {
    let pos = from_json(&v["state"]).ok()?;
    let b = &pos.battle;
    let names = |s: usize| (0..b.sides[s].n as usize).map(|i| dex().sp(b.sides[s].mons[i].species).name.clone()).collect();
    Some([names(0), names(1)])
}
