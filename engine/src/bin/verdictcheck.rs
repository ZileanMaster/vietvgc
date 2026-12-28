//! Are the review's mistakes mistakes? Takes turns people-like players played, reviews them as the page does, and plays
//! each flagged turn out to the end many times from the played choice and from the engine's (`lite` on both sides, the
//! same replies and dice for both). Prints a JSON line per flagged turn, for `scripts/reliability/verdicts.py`.
//!
//!   verdictcheck TEAMS.txt|RECORDS.jsonl GAMES [sims=19000] [n=100] [threads=2] [seed=1] [min=0.07] [arms=0]
//!
//! With a team file the games are played here by the human model (`HumanPlayer`); with records (`tools/logs/ingest.js`)
//! they are the logged ones; with arms=1 each way of valuing the choices is printed game by game instead. GAMES of them. `sims` is what a second of the page's engine does.
use serde_json::{json, Value};
use std::sync::atomic::{AtomicUsize, Ordering};
use vgc::review::{actual_choice, describe};
use vgc::rng::{Rng, Xoshiro};
use vgc::search::player::from_spec;
use vgc::search::*;
use vgc::sim::choice::Choice;
use vgc::sim::Ctx;
use vgc::state::*;

fn finish(b: &Battle, ch: [Choice; 2], seed: u64) -> f32 {
    let mut rng = Xoshiro::new(seed);
    let mut t = *b;
    advance(&mut t, &mut Ctx::new(&mut rng), ch);
    let mut p = [from_spec("lite", seed ^ 1 << 40), from_spec("lite", seed ^ 2 << 40)];
    let mut steps = 0;
    while !t.ended && steps < 100 {
        steps += 1;
        let c = [p[0].choose(&t, 0), p[1].choose(&t, 1)];
        advance(&mut t, &mut Ctx::new(&mut rng), c);
    }
    match t.winner {
        Some(0) => 1.0,
        Some(1) => 0.0,
        _ => eval::evaluate(&t),
    }
}

fn check(b: &Battle, side: usize, act: Choice, params: &SearchParams, n: u64, min: f32, seed: u64, arms: bool) -> Option<Value> {
    let r = search_multi_with(std::slice::from_ref(b), side, params, &[act]);
    let ai = r.choices.iter().position(|c| *c == act)?;
    let mut order: Vec<usize> = (0..r.choices.len()).collect();
    order.sort_by(|&x, &y| r.row_values[y].total_cmp(&r.row_values[x]));
    let loss = r.row_values[order[0]] - r.row_values[ai];
    if loss < min {
        return Some(json!({"loss": loss.max(0.0)}));
    }
    if !arms {
        // the review as the page gives it, against the search's own verdict
        let (o, fix) = vgc::review::review_choice(b, side, act, params)?;
        let model = vgc::review::reply_model(&r, params.human);
        let mut rng = Xoshiro::new(seed ^ 0x1D9E);
        let games: Vec<(Choice, u64)> = (0..n).map(|_| (vgc::review::draw(&model, rng.random(1 << 24) as f32 / (1 << 24) as f32), rng.next_u64())).collect();
        let rate = |c: Choice| -> f32 {
            let won: f32 = games.iter().map(|&(o, s)| if side == 0 { finish(b, [c, o], s) } else { 1.0 - finish(b, [o, c], s) }).sum();
            won / n as f32
        };
        let base = rate(act);
        return Some(json!({"side": side, "loss": loss, "judge_search": rate(r.choices[order[0]]) - base,
            "final": o["loss"], "judge_final": rate(fix) - base}));
    }
    // the played choice, the engine's top three, and the top one with one Pokémon's action as played
    let mut rows = vec![act];
    rows.extend(order.iter().filter(|&&i| i != ai).take(3).map(|&i| r.choices[i]));
    let best = rows[1];
    let mut swaps = vec![];
    for k in 0..2 {
        let mut c = act;
        c.slots[k] = best.slots[k];
        if best.slots[0] != act.slots[0] && best.slots[1] != act.slots[1] && b.legal_choices(side, false).contains(&c) {
            swaps.push((k, rows.len()));
            rows.push(c);
        }
    }
    // the judge's games share no reply or dice with the estimates it judges
    let model = vgc::review::reply_model(&r, params.human);
    let mut rng = Xoshiro::new(seed ^ 0xD0E1);
    let replies: Vec<(Choice, u64)> = (0..n + 256).map(|_| (vgc::review::draw(&model, rng.random(1 << 24) as f32 / (1 << 24) as f32), rng.next_u64())).collect();
    let val = |f: &dyn Fn([Choice; 2], u64) -> f32, from: usize, m: usize| -> (Vec<Vec<f32>>, f64) {
        let t = std::time::Instant::now();
        let v = rows
            .iter()
            .map(|&c| {
                replies[from..from + m]
                    .iter()
                    .map(|&(o, s)| {
                        let v = f(if side == 0 { [c, o] } else { [o, c] }, s);
                        if side == 0 { v } else { 1.0 - v }
                    })
                    .collect()
            })
            .collect();
        (v, t.elapsed().as_secs_f64() * 1000.0 / (rows.len() * m) as f64)
    };
    let judge = val(&|c, s| finish(b, c, s), 256, n as usize);
    let deep = val(&|c, s| if side == 0 { value_pair_deep(b, 0, c[0], c[1], 1, s) } else { 1.0 - value_pair_deep(b, 1, c[1], c[0], 1, s) }, 0, 48);
    let race = val(&|c, s| played_on(b, c, 3, s, None).0, 0, 256);
    Some(json!({"turn": b.turn, "side": side, "loss": loss, "left": mons_left(b), "value": r.row_values[order[0]],
        "played": describe(b, side, &act), "best": describe(b, side, &best), "swaps": swaps,
        "search": rows.iter().map(|c| r.choices.iter().position(|x| x == c).map(|i| r.row_values[i])).collect::<Vec<_>>(),
        "judge": judge.0, "deep": deep.0, "race": race.0, "ms": [judge.1, deep.1, race.1]}))
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let kv = |k: &str, d: f64| a.iter().find_map(|x| x.strip_prefix(&format!("{k}=")).and_then(|v| v.parse::<f64>().ok())).unwrap_or(d);
    let games: usize = a[2].parse().unwrap();
    let (n, min, seed) = (kv("n", 100.0) as u64, kv("min", 0.07) as f32, kv("seed", 1.0) as u64);
    let arms = kv("arms", 0.0) > 0.0;
    let base = SearchParams { time_ms: 60_000, deep: 0.5, threads: 1, max_sims: kv("sims", 19000.0) as u64, seed, rollout: 0, tree_depth: 0, human: 0.9 };
    let text = std::fs::read_to_string(&a[1]).unwrap();
    let mut jobs: Vec<(usize, Battle, usize, Choice)> = vec![];
    if a[1].ends_with(".jsonl") {
        let mut ids: Vec<String> = vec![];
        for l in text.lines() {
            let Ok(v) = serde_json::from_str::<Value>(l) else { continue };
            let g = v["g"].as_str().unwrap_or("").to_string();
            let gi = ids.iter().position(|x| *x == g).unwrap_or_else(|| { ids.push(g); ids.len() - 1 });
            if gi >= games { break; }
            let Ok(pos) = vgc::position::from_json(&v["state"]) else { continue };
            if pos.battle.ended || pos.battle.request != RequestKind::Move { continue; }
            for s in 0..2 {
                if let Some(c) = actual_choice(&pos.battle, s, &v["acts"]) { jobs.push((gi, pos.battle, s, c)); }
            }
        }
    } else {
        let teams = vgc::team::parse_team_file(&text).unwrap();
        for g in 0..games {
            let mut r = Xoshiro::new(seed.wrapping_mul(1_000_003).wrapping_add(g as u64));
            let (ta, tb) = (r.random(teams.len() as u32) as usize, r.random(teams.len() as u32) as usize);
            let mut p = [from_spec("human", r.next_u64()), from_spec("human", r.next_u64())];
            let mut b = Battle::new([&teams[ta].1, &teams[tb].1]);
            let mut rng = Xoshiro::new(r.next_u64());
            let picks = [p[0].team_preview(&b, 0), p[1].team_preview(&b, 1)];
            b.team_preview(&mut Ctx::new(&mut rng), picks);
            let mut steps = 0;
            while !b.ended && steps < 100 {
                steps += 1;
                let ch = [p[0].choose(&b, 0), p[1].choose(&b, 1)];
                if b.request == RequestKind::Move {
                    for s in 0..2 {
                        if b.legal_choices(s, false).len() > 1 { jobs.push((g, b, s, ch[s])); }
                    }
                }
                b.choose(&mut Ctx::new(&mut rng), ch);
            }
        }
    }
    eprintln!("{} choices", jobs.len());
    let next = AtomicUsize::new(0);
    std::thread::scope(|sc| {
        for _ in 0..kv("threads", 2.0) as usize {
            sc.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::SeqCst);
                let Some((g, b, s, c)) = jobs.get(i) else { break };
                let p = SearchParams { seed: seed.wrapping_add(i as u64), ..base.clone() };
                if let Some(mut v) = check(b, *s, *c, &p, n, min, seed ^ (i as u64) << 20, arms) {
                    v["g"] = json!(g);
                    println!("{v}");
                }
            });
        }
    });
}
