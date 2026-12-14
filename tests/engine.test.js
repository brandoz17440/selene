'use strict';
// Run with: node tests/engine.test.js
const E = require('../engine.js');
let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
}

const START = '2026-01-01';
const k = cd => E.addDays(START, cd - 1);
// Build a day map from per-cycle-day arrays. temps[cd-1] = number|null, mucus[cd-1] = code|null
function cycle(start, temps, mucus, extra) {
  const days = {};
  temps.forEach((t, i) => {
    const key = E.addDays(start, i);
    days[key] = Object.assign({}, days[key] || {}, t == null ? {} : { temp: t });
  });
  (mucus || []).forEach((m, i) => {
    const key = E.addDays(start, i);
    days[key] = Object.assign({}, days[key] || {}, m == null ? {} : { mucus: m });
  });
  days[start] = Object.assign(days[start] || {}, { start: true, flow: 'medium' });
  for (let i = 1; i < 4; i++) { const key = E.addDays(start, i); days[key] = Object.assign(days[key] || {}, { flow: 'light' }); }
  Object.assign(days, extra || {});
  return days;
}

// ---- rounding
eq('round 36.47', E.round05(36.47), 36.45);
eq('round 36.48', E.round05(36.48), 36.5);
eq('round 36.525', E.round05(36.525), 36.55);
eq('round 36.52', E.round05(36.52), 36.5);

// ---- temperature rules on raw entries
const ent = arr => arr.map((r, i) => ({ date: k(i + 1), r: E.round05(r), ex: false }));
const lows = [36.40, 36.35, 36.45, 36.30, 36.40, 36.35];   // coverline 36.45
let t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.70])));
eq('basic rule', [t.status, t.rule, t.fhr, t.cl, t.completeDate], ['complete', 'basic', k(7), 36.45, k(9)]);
t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.60, 36.50])));
eq('exception 1', [t.status, t.rule, t.completeDate], ['complete', 'exc1', k(10)]);
t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.60, 36.45])));
eq('exception 1 fails when 4th on line', t.status === 'complete', false);
t = E.evalTemp(ent(lows.concat([36.55, 36.45, 36.60, 36.65])));
eq('exception 2 (2nd falls)', [t.status, t.rule, t.completeDate], ['complete', 'exc2', k(10)]);
t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.40, 36.65])));
eq('exception 2 (3rd falls)', [t.status, t.rule, t.completeDate], ['complete', 'exc2', k(10)]);
t = E.evalTemp(ent(lows.concat([36.55, 36.45, 36.60, 36.60])));
eq('exception 2 needs +0.20 on 4th (no combining)', t.status === 'complete' && t.fhr === k(7), false);
t = E.evalTemp(ent(lows.concat([36.55, 36.60])));
eq('pending after two highs', [t.status, t.fhr], ['pending', k(7)]);
t = E.evalTemp(ent(lows.concat([36.50])));
eq('pending after first higher', [t.status, t.have], ['pending', 1]);
t = E.evalTemp(ent([36.4, 36.35, 36.45, 36.3, 36.4, 36.55, 36.6, 36.7]));
eq('needs six lows (day 6 cannot be the first higher reading)', t.fhr === k(6), false);
// Bracketed elevated reading among the lows is skipped
let e2 = ent([36.40, 36.35, 36.80, 36.30, 36.40, 36.35, 36.40, 36.55, 36.60, 36.65]);
e2[2].ex = true;
t = E.evalTemp(e2);
eq('bracketed reading leaves lows', [t.status, t.cl, t.fhr], ['complete', 36.40, k(8)]);
// A bracketed reading below the line still counts as a fall (safeguard)
e2 = ent(lows.concat([36.55, 36.40, 36.60, 36.60]));
e2[7].ex = true;
t = E.evalTemp(e2);
eq('bracketed low reading still a fall', t.status === 'complete' && t.fhr === k(7), false);
// Sustain safeguard
t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.70, 36.40])), { sustain: true });
eq('sustain discards a rise that falls back', t.status === 'complete' && t.fhr === k(7), false);
// Post-pill extra reading
t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.70])), { extra: true });
eq('post-pill needs one more', t.status, 'pending');
t = E.evalTemp(ent(lows.concat([36.55, 36.60, 36.70, 36.60])), { extra: true });
eq('post-pill complete on 4th', [t.status, t.completeDate], ['complete', k(10)]);

// ---- mucus
const R = E.MUCUS;
let obs = { [k(10)]: 1, [k(11)]: 2, [k(12)]: 3, [k(13)]: 4, [k(14)]: 3, [k(15)]: 2, [k(16)]: 0 };
let m = E.evalMucus(obs, k(16));
eq('mucus peak complete', [m.status, m.peak, m.completeDate], ['complete', k(13), k(16)]);
m = E.evalMucus(obs, k(15));
eq('mucus pending', [m.status, m.have], ['pending', 2]);
obs = { [k(12)]: 4, [k(13)]: 3, [k(14)]: 4, [k(15)]: 3, [k(16)]: 2, [k(17)]: 1 };
m = E.evalMucus(obs, k(17));
eq('mucus restart on recurring peak', [m.status, m.peak, m.completeDate], ['complete', k(14), k(17)]);
obs = { [k(12)]: 4, [k(13)]: 3, [k(15)]: 2, [k(16)]: 1 };
m = E.evalMucus(obs, k(16));
eq('mucus missing day blocks', [m.status, m.missing], ['missing', k(14)]);
m = E.evalMucus({ [k(12)]: 4, [k(13)]: 3 }, k(14), 3, k(14));
eq('today without an entry is pending, not missing', [m.status, m.have], ['pending', 1]);
obs = { [k(12)]: 3, [k(13)]: 2, [k(14)]: 1, [k(15)]: 1 };
m = E.evalMucus(obs, k(15));
eq('S can be the peak', [m.status, m.peak], ['complete', k(12)]);
obs = { [k(12)]: 1, [k(13)]: 0 };
eq('no peak without f or better', E.evalMucus(obs, k(13)).status, 'none');

// ---- whole cycles: double-check and the pre-ovulatory rules
// Cycle 1: 28 days. Lows to cd13, FHR cd14, basic complete cd16. Mucus peak cd14, complete cd17.
const T1 = [36.5, 36.45, 36.4, 36.35, 36.3, 36.35, 36.4, 36.3, 36.35, 36.4, 36.45, 36.35, 36.4, 36.55, 36.6, 36.7, 36.65, 36.7, 36.75, 36.7, 36.7, 36.65, 36.7, 36.7, 36.6, 36.65, 36.55, 36.5];
const M1 = [null, null, null, null, 't', 't', 'n', 'n', 'f', 'f', 's', 's', 'sp', 'sp', 's', 'f', 't', 't', 't', 't', 't', 't', 't', 't', 't', 't', 't', 't'];
let days = cycle(k(1), T1, M1);
const c2 = E.addDays(k(1), 28);
Object.assign(days, cycle(c2, T1, M1));
let A = E.analyse(days, {}, E.addDays(c2, 27));
const C1 = A.cycles[0], C2 = A.cycles[1];
eq('cycle 1 length', C1.length, 28);
eq('cycle 1 FHR cd', C1.fhrCd, 14);
eq('cycle 1 post = later of temp (cd16) and mucus (cd17)', C1.postCd, 17);
eq('cycle 1 no early infertile days (first cycle)', [C1.pre.last, C1.pre.rule], [0, 'no-prev-shift']);
eq('cycle 1 day 17 fertile until evening', C1.statusOf(k(17)), 'fertile-until-evening');
eq('cycle 1 day 18 infertile', C1.statusOf(k(18)), 'infertile-post');
eq('cycle 1 day 3 fertile', C1.statusOf(k(3)), 'fertile');
eq('cycle 1 high phase (cd14 to cd28)', C1.highPhase, 15);
eq('cycle 2 uses 5-day rule', [C2.pre.last, C2.pre.rule], [5, '5-day']);
eq('cycle 2 early days', C2.preDays.length, 5);
eq('cycle 2 day 5 infertile-pre', C2.statusOf(E.addDays(c2, 4)), 'infertile-pre');
eq('cycle 2 day 6 fertile', C2.statusOf(E.addDays(c2, 5)), 'fertile');

// Mucus on day 4 ends early infertility at day 4 (days 1-3 infertile).
const M1b = M1.slice(); M1b[3] = 'f';
days = cycle(k(1), T1, M1); Object.assign(days, cycle(c2, T1, M1b));
A = E.analyse(days, {}, E.addDays(c2, 27));
eq('mucus on day 4 stops early infertility', [A.cycles[1].preDays.length, A.cycles[1].preStop.reason], [3, 'mucus']);

// Early FHR (cd12) in cycle 1 makes minus-8 give 4 days in cycle 2 straight away.
const T3 = [36.5, 36.45, 36.4, 36.35, 36.3, 36.35, 36.4, 36.3, 36.35, 36.4, 36.4, 36.55, 36.6, 36.7, 36.65, 36.7, 36.75, 36.7, 36.7, 36.65, 36.7, 36.7, 36.6, 36.65, 36.55, 36.5];
const M3 = [null, null, null, null, 't', 't', 'n', 'f', 'f', 's', 'sp', 'sp', 's', 'f', 't', 't', 't', 't', 't', 't', 't', 't', 't', 't', 't', 't'];
const c2b = E.addDays(k(1), 26);
days = cycle(k(1), T3, M3); Object.assign(days, cycle(c2b, T1, M1));
A = E.analyse(days, {}, E.addDays(c2b, 27));
eq('cycle 1 FHR cd12', A.cycles[0].fhrCd, 12);
eq('minus-8 applied early', [A.cycles[1].pre.last, A.cycles[1].pre.rule], [4, 'minus-8']);

// Minus-20 with 12 known lengths (history) and a shift last cycle.
const hist = []; let h = '2025-01-05';
const lens = [29, 30, 28, 31, 29, 30, 27, 29, 30, 28, 29, 30];
hist.push(h); for (const L of lens) { h = E.addDays(h, L); hist.push(h); }
const s1 = E.addDays(h, 29);
const T7 = T1.slice(0, 13).concat([36.35, 36.4]).concat(T1.slice(13));
const M7 = M1.slice(0, 13).concat(['s', 's']).concat(M1.slice(13));
days = cycle(s1, T7, M7); const s2 = E.addDays(s1, 30); Object.assign(days, cycle(s2, T1, M1));
A = E.analyse(days, { history: hist, minus20: true }, E.addDays(s2, 10));
eq('cycle with FHR cd16', A.cycles[0].fhrCd, 16);
eq('minus-20 from shortest of last 12 (27 - 20)', [A.cycles[1].pre.last, A.cycles[1].pre.rule], [7, 'minus-20']);
days = cycle(s1, T1, M1); Object.assign(days, cycle(E.addDays(s1, 28), T1, M1));
A = E.analyse(days, { history: hist, minus20: true }, E.addDays(s1, 38));
eq('minus-8 wins when it gives fewer days (14 - 8 = 6 < 7)', [A.cycles[1].pre.last, A.cycles[1].pre.rule], [6, 'minus-8']);
A = E.analyse(days, { history: hist, minus20: false }, E.addDays(s2, 10));
eq('minus-20 off by default', A.cycles[1].pre.rule, '5-day');

// Post-pill: no early infertility in first 3 cycles; first cycle needs extra reading and peak+4.
days = cycle(k(1), T1, M1); Object.assign(days, cycle(c2, T1, M1));
A = E.analyse(days, { postPill: true, postPillFrom: k(1) }, E.addDays(c2, 27));
eq('post-pill cycle 1 post day (temp cd17 with extra, mucus P+4 cd18)', A.cycles[0].postCd, 18);
eq('post-pill cycle 2 no early days', A.cycles[1].pre.rule, 'post-pill');
eq('post-pill cycle 2 normal post', A.cycles[1].postCd, 17);

// Luteal mucus after confirmation does not undo it.
const M4 = M1.slice(); M4[21] = 'sp';
days = cycle(k(1), T1, M4);
A = E.analyse(days, {}, k(25));
eq('late S+ does not undo confirmation', A.cycles[0].postCd, 17);

// Pregnancy flag after 18 high readings with no period.
const T5 = T1.slice(0, 13).concat(Array(20).fill(36.7));
days = cycle(k(1), T5, M1.concat(Array(10).fill('t')));
A = E.analyse(days, {}, k(33));
eq('pregnancy flag', A.cycles[0].flags.some(f => f.kind === 'pregnancy'), true);

// Missing past observation ends early infertility (safeguard).
const M6 = M1.slice(); M6[4] = null;   // day 5 not recorded (no bleeding that day)
days = cycle(k(1), T1, M1); Object.assign(days, cycle(c2, T1, M6));
A = E.analyse(days, {}, E.addDays(c2, 27));
eq('unrecorded day 5 ends early infertility', [A.cycles[1].preDays.length, A.cycles[1].preStop.reason], [4, 'no-observation']);

// Predictions
days = cycle(k(1), T1, M1); Object.assign(days, cycle(c2, T1.slice(0, 16), M1.slice(0, 17)));
A = E.analyse(days, {}, E.addDays(c2, 16));
eq('next period from FHR + high phase', A.predictions.nextPeriod.date, E.addDays(E.addDays(c2, 13), 15));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
