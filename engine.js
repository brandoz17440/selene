'use strict';
/*
  Cycle engine. Pure functions, no DOM, so the same file runs in the page and in Node tests.

  Evaluation follows the Sensiplan double-check symptothermal rules as published by
  Sensiplan-based teaching material and apps (see METHOD.md for sources):
    - Temperature: three readings higher than the highest of the six preceding readings
      (the coverline); the third at least 0.20 °C above the coverline.
      Exception 1: third reading less than 0.20 °C above, so a fourth reading must sit above the line.
      Exception 2: one of the 2nd/3rd readings falls to or below the line and is not counted;
      the fourth reading must then be at least 0.20 °C above the line. The exceptions do not combine.
    - Mucus: peak day is the last day of the best quality seen this cycle; complete on the evening
      of the third day after the peak when all three days show lower quality.
    - Post-ovulatory infertile time starts on the evening of whichever evaluation completes later.
    - Pre-ovulatory infertile time: only if the previous cycle showed a temperature shift.
      5-day rule; minus-8 rule (earliest first higher reading minus 8) once 12 cycles exist, or
      immediately when it gives fewer than 5 days; optional minus-20 rule (shortest of the last
      12 cycle lengths minus 20) when 12 cycle lengths are known. Ends on the first day with
      moist sensation or any mucus (category f or better).
  App safeguards beyond the published rules are marked SAFEGUARD below and listed in METHOD.md.
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CycleEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 86400000;
  const EPS = 1e-6;
  const RISE = 0.2;              // °C, Sensiplan
  const PREG_HIGHS = 18;         // consecutive high readings suggesting pregnancy (Weschler, TCOYF)
  const SHORT_LUTEAL = 10;       // ASRM 2021: clinically detected luteal phase deficiency <= 10 days
  const GAP_DAYS = 90;           // history entries further apart than this are treated as a gap

  const pad = n => String(n).padStart(2, '0');
  const dayNum = k => { const [y, m, d] = k.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
  const fromNum = n => { const d = new Date(n * DAY); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const addDays = (k, n) => fromNum(dayNum(k) + n);
  const between = (a, b) => dayNum(b) - dayNum(a);
  const isKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
  const later = (a, b) => (dayNum(a) >= dayNum(b) ? a : b);

  // Mucus categories, lowest to highest (Sensiplan: t, ∅, f, S, S+).
  const MUCUS = {
    t: { rank: 0, code: 't', label: 'Dry', desc: 'Dry, rough or itchy feeling. Nothing seen.' },
    n: { rank: 1, code: '∅', label: 'Nothing', desc: 'No particular feeling, nothing seen.' },
    f: { rank: 2, code: 'f', label: 'Moist', desc: 'Moist feeling, nothing seen.' },
    s: { rank: 3, code: 'S', label: 'Creamy', desc: 'Thick, creamy, whitish, cloudy or sticky. Not stretchy.' },
    sp: { rank: 4, code: 'S+', label: 'Egg-white', desc: 'Clear, glassy, stretchy like raw egg white, or a wet, slippery feeling.' }
  };
  const FLOW = { none: 0, spot: 1, light: 2, medium: 3, heavy: 4 };
  const mucusRank = m => (m && MUCUS[m] ? MUCUS[m].rank : null);
  const flowOf = r => (r && FLOW[r.flow] != null ? FLOW[r.flow] : 0);

  // Sensiplan charts in 0.05 °C steps; two-decimal readings round to the nearest 0.05.
  const round05 = t => Math.round(t * 20 + 1e-7) / 20;
  const validTemp = t => typeof t === 'number' && isFinite(t) && t >= 34 && t <= 40;

  // ------------------------------------------------------------ cycles
  function cycleStarts(days) {
    return Object.keys(days).filter(k => isKey(k) && days[k] && days[k].start).sort();
  }

  function buildCycles(days, today) {
    const starts = cycleStarts(days).filter(k => dayNum(k) <= dayNum(today));
    return starts.map((s, i) => {
      const next = starts[i + 1] || null;
      const end = next ? addDays(next, -1) : today;
      return { index: i, start: s, next, end, complete: !!next, length: next ? between(s, next) : null };
    });
  }

  // ------------------------------------------------------------ temperature
  // entries: [{date, r, ex}] sorted by date. r is the rounded reading, ex = excluded (bracketed).
  function checkRise(post, cl, extra) {
    const hi = x => x.r > cl + EPS;
    const big = x => x.r >= cl + RISE - EPS;
    const done = (used, rule) => {
      if (extra) {
        // Post-pill first cycle (NFPTA): one more reading above the line before the evaluation counts.
        const x = post[used];
        if (!x) return { status: 'pending', rule, needExtra: true, have: used + 1 };
        if (!hi(x)) return { status: 'fail' };
        used += 1;
      }
      return { status: 'complete', rule, used, completeDate: post[used - 1].date };
    };
    const [a, b, c] = post;
    if (!a) return { status: 'pending', have: 1, next: 'hi' };
    if (!b) return { status: 'pending', have: hi(a) ? 2 : 1, next: hi(a) ? 'big-or-hi' : 'hi', drop: !hi(a) };
    if (hi(a) && big(b)) return done(2, 'basic');
    if (hi(a) && hi(b)) {                       // exception 1: third reading under +0.20
      if (!c) return { status: 'pending', have: 3, next: 'hi', rule: 'exc1' };
      return hi(c) ? done(3, 'exc1') : { status: 'fail' };
    }
    if (hi(a) !== hi(b)) {                      // exception 2: one reading on or below the line
      if (!c) return { status: 'pending', have: 2, next: 'big', rule: 'exc2', drop: true };
      return big(c) ? done(3, 'exc2') : { status: 'fail' };
    }
    return { status: 'fail' };
  }

  function evalTemp(entries, opts) {
    opts = opts || {};
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.ex) continue;
      const lows = [];
      for (let j = i - 1; j >= 0 && lows.length < 6; j--) if (!entries[j].ex) lows.push(entries[j]);
      if (lows.length < 6) continue;
      const cl = Math.max.apply(null, lows.map(x => x.r));
      if (!(e.r > cl + EPS)) continue;
      // Bracketed readings are skipped, except a bracketed reading on or below the line still counts
      // as a fall (SAFEGUARD: Sensiplan only allows elevated disturbed readings to be bracketed).
      const post = [];
      for (let j = i + 1; j < entries.length; j++) {
        const x = entries[j];
        if (!x.ex || x.r <= cl + EPS) post.push(x);
      }
      const res = checkRise(post, cl, opts.extra);
      const base = { fhr: e.date, cl, lows: lows.map(x => x.date).reverse() };
      if (res.status === 'complete') {
        // SAFEGUARD: when deciding infertility, the rise must still hold. A later reading on or
        // below the line before the double-check completes discards this rise.
        if (opts.sustain && post.slice(res.used).some(x => x.r <= cl + EPS)) continue;
        const highs = [e.date].concat(post.slice(0, res.used).filter(x => x.r > cl + EPS).map(x => x.date));
        return Object.assign(base, res, { highs });
      }
      if (res.status === 'pending') return Object.assign(base, res);
    }
    return { status: 'none' };
  }

  // ------------------------------------------------------------ mucus
  // obs: {date: rank} for recorded days. Peak = last day of the best quality so far.
  // openDay: a day still in progress (today). A missing entry there means "not yet", not "missed".
  function evalMucus(obs, asOf, plus, openDay) {
    plus = plus || 3;
    let best = -1, peak = null;
    for (const k of Object.keys(obs).sort()) {
      if (dayNum(k) > dayNum(asOf)) break;
      if (obs[k] >= best) { best = obs[k]; peak = k; }
    }
    if (!peak || best < MUCUS.f.rank) return { status: 'none', best };
    for (let d = 1; d <= plus; d++) {
      const k = addDays(peak, d);
      if (dayNum(k) > dayNum(asOf)) return { status: 'pending', peak, best, have: d - 1, plus };
      if (!(k in obs)) {
        if (k === openDay) return { status: 'pending', peak, best, have: d - 1, plus };
        return { status: 'missing', peak, best, missing: k, plus };
      }
    }
    return { status: 'complete', peak, best, plus, completeDate: addDays(peak, plus) };
  }

  // ------------------------------------------------------------ helpers
  function tempEntries(days, from, to) {
    const out = [];
    for (let n = dayNum(from); n <= dayNum(to); n++) {
      const k = fromNum(n), r = days[k];
      if (r && validTemp(r.temp)) out.push({ date: k, r: round05(r.temp), raw: r.temp, ex: !!r.exclude });
    }
    return out;
  }
  function mucusObs(days, from, to) {
    const out = {};
    for (let n = dayNum(from); n <= dayNum(to); n++) {
      const k = fromNum(n), r = days[k];
      const m = r ? mucusRank(r.mucus) : null;
      if (m != null) out[k] = m;
    }
    return out;
  }
  const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const sd = a => {
    if (a.length < 2) return null;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
  };

  function historyLengths(history) {
    const hs = (history || []).filter(isKey).sort();
    const out = [];
    for (let i = 1; i < hs.length; i++) {
      const L = between(hs[i - 1], hs[i]);
      if (L > 0 && L <= GAP_DAYS) out.push({ start: hs[i - 1], length: L, source: 'history' });
    }
    return { starts: hs, lengths: out };
  }

  // ------------------------------------------------------------ pre-ovulatory rule
  function preRule(ctx) {
    // ctx: { prevShift, fhrCds (app cycles before this one with a shift), knownLengths (before this cycle), postPillNo }
    if (ctx.postPillNo && ctx.postPillNo <= 3) return { last: 0, rule: 'post-pill', note: 'No early infertile days in the first three cycles after hormonal contraception (NFPTA).' };
    if (!ctx.prevShift) return { last: 0, rule: 'no-prev-shift', note: 'No temperature shift confirmed in the previous cycle, so fertile from day 1.' };
    const n8 = ctx.fhrCds.length;
    const minFhr = n8 ? Math.min.apply(null, ctx.fhrCds) : null;
    if (n8 >= 12) return { last: Math.max(0, minFhr - 8), rule: 'minus-8', note: `Earliest first higher reading (day ${minFhr}) minus 8.` };
    let last = 5, rule = '5-day', note = 'First 5 days rule.';
    const L12 = ctx.knownLengths.slice(-12);
    if (ctx.useMinus20 && L12.length >= 12) {
      const s = Math.min.apply(null, L12);
      last = Math.max(0, s - 20); rule = 'minus-20'; note = `Shortest of the last 12 cycles (${s} days) minus 20.`;
    }
    if (minFhr != null && minFhr - 8 < last) {
      last = Math.max(0, minFhr - 8); rule = 'minus-8'; note = `Earliest first higher reading (day ${minFhr}) minus 8, applied early because it gives fewer days.`;
    }
    return { last, rule, note };
  }

  // ------------------------------------------------------------ one cycle
  function analyseCycle(days, cyc, ctx, today) {
    const asOf = dayNum(cyc.end) < dayNum(today) ? cyc.end : today;
    const extra = ctx.postPillNo === 1;
    const plus = extra ? 4 : 3;
    const allT = tempEntries(days, cyc.start, asOf);
    const allM = mucusObs(days, cyc.start, asOf);

    // Walk forward one day at a time: the double-check completes on the first evening both
    // evaluations hold, using only data up to that day. Later luteal mucus cannot undo it.
    let post = null, T = null, M = null;
    for (let n = dayNum(cyc.start); n <= dayNum(asOf); n++) {
      const k = fromNum(n);
      const t = evalTemp(allT.filter(e => dayNum(e.date) <= n), { extra, sustain: true });
      if (t.status !== 'complete') continue;
      const m = evalMucus(allM, k, plus, today);
      if (m.status !== 'complete') continue;
      post = later(t.completeDate, m.completeDate);
      T = t; M = m;
      break;
    }
    if (!post) {
      T = evalTemp(allT, { extra, sustain: true });
      M = evalMucus(allM, asOf, plus, today);
    }
    // For later cycles' rules: did this cycle show a temperature shift, and on which day?
    const shiftT = post ? T : evalTemp(allT, { extra });
    const shift = shiftT.status === 'complete' ? shiftT : null;

    const pre = preRule(ctx);
    // Pre-ovulatory infertile days end at the first moist feeling or mucus (f or better).
    const preDays = [];
    let preEnd = null, preStop = null;
    for (let cd = 1; cd <= pre.last; cd++) {
      const k = addDays(cyc.start, cd - 1);
      if (cyc.next && dayNum(k) >= dayNum(cyc.next)) break;
      const r = days[k];
      const m = r ? mucusRank(r.mucus) : null;
      if (m != null && m >= MUCUS.f.rank) { preStop = { date: k, reason: 'mucus' }; break; }
      // SAFEGUARD: a past non-bleeding day with no mucus record ends the early infertile time.
      if (dayNum(k) < dayNum(today) && m == null && flowOf(r) < FLOW.light) { preStop = { date: k, reason: 'no-observation' }; break; }
      preDays.push(k);
      preEnd = k;
    }

    const cd = k => between(cyc.start, k) + 1;
    const statusOf = k => {
      if (cyc.next && dayNum(k) >= dayNum(cyc.next)) return null;
      if (post) {
        if (k === post) return 'fertile-until-evening';
        if (dayNum(k) > dayNum(post)) return 'infertile-post';
      }
      if (preDays.includes(k)) return 'infertile-pre';
      return 'fertile';
    };

    // Period length: run of light or heavier bleeding from day 1.
    let periodLen = 0;
    for (let n = dayNum(cyc.start); n <= dayNum(asOf); n++) { if (flowOf(days[fromNum(n)]) >= FLOW.light) periodLen++; else break; }

    // High-temperature phase: first higher reading to the day before the next period.
    let highPhase = null, highRun = 0;
    if (shift) {
      if (cyc.next) highPhase = between(shift.fhr, cyc.next);
      // Consecutive readings above the coverline from the first higher reading.
      for (const e of allT) {
        if (dayNum(e.date) < dayNum(shift.fhr) || e.ex) continue;
        if (e.r > shift.cl + EPS) highRun++; else break;
      }
    }

    const flags = [];
    if (shift && highRun >= PREG_HIGHS && !cyc.next) flags.push({ kind: 'pregnancy', text: `${highRun} high readings in a row. A luteal phase rarely runs this long; a pregnancy test would answer it.` });
    if (highPhase != null && highPhase <= SHORT_LUTEAL) flags.push({ kind: 'short-luteal', text: `High-temperature phase of ${highPhase} days. ASRM defines a clinically short luteal phase as 10 days or fewer.` });
    if (cyc.complete && !shift) flags.push({ kind: 'no-shift', text: 'No temperature shift confirmed this cycle.' });
    if (M && M.status === 'missing') flags.push({ kind: 'mucus-missing', date: M.missing, text: 'A day after the mucus peak has no mucus entry, so the count cannot finish.' });

    return {
      index: cyc.index, start: cyc.start, end: cyc.end, next: cyc.next, complete: cyc.complete, length: cyc.length,
      asOf, temp: T, mucus: M, post, postCd: post ? cd(post) : null, shift, fhrCd: shift ? cd(shift.fhr) : null,
      pre, preEnd, preStop, preDays, periodLen, highPhase, highRun, flags, statusOf, cd,
      postPillNo: ctx.postPillNo || 0
    };
  }

  // ------------------------------------------------------------ whole record
  function analyse(days, settings, today) {
    settings = settings || {};
    days = days || {};
    const hist = historyLengths(settings.history);
    const cycles = buildCycles(days, today);
    const out = [];
    const fhrCds = [];
    const appLengths = [];
    // Lengths known before the first app cycle: history, plus the gap from the last history start
    // to the first app start when it looks like a single cycle.
    const knownBase = hist.lengths.map(x => x.length);
    if (cycles.length && hist.starts.length) {
      const g = between(hist.starts[hist.starts.length - 1], cycles[0].start);
      if (g > 0 && g <= GAP_DAYS) knownBase.push(g);
    }
    let postPillCount = 0;
    for (const cyc of cycles) {
      let postPillNo = 0;
      if (settings.postPill && isKey(settings.postPillFrom) && dayNum(cyc.start) >= dayNum(settings.postPillFrom)) postPillNo = ++postPillCount;
      const prev = out[out.length - 1];
      const ctx = {
        prevShift: !!(prev && prev.shift),
        fhrCds: fhrCds.slice(),
        knownLengths: knownBase.concat(appLengths),
        useMinus20: !!settings.minus20,
        postPillNo
      };
      const a = analyseCycle(days, cyc, ctx, today);
      out.push(a);
      if (a.shift) fhrCds.push(a.fhrCd);
      if (a.complete) appLengths.push(a.length);
    }

    const allLengths = knownBase.concat(appLengths);
    const last12 = allLengths.slice(-12);
    const highPhases = out.filter(c => c.highPhase != null).map(c => c.highPhase);
    const periodLens = out.filter(c => c.complete && c.periodLen > 0).map(c => c.periodLen);
    const stats = {
      lengths: allLengths, last12,
      mean: mean(last12), sd: sd(last12),
      min: last12.length ? Math.min.apply(null, last12) : null,
      max: last12.length ? Math.max.apply(null, last12) : null,
      highPhases, highMean: mean(highPhases),
      periodMean: mean(periodLens),
      fhrCds, earliestFhr: fhrCds.length ? Math.min.apply(null, fhrCds) : null,
      postCds: out.filter(c => c.postCd).map(c => c.postCd),
      shiftCycles: fhrCds.length
    };
    stats.variation = stats.min != null ? stats.max - stats.min : null;
    // FIGO 2018: normal frequency 24-38 days; shortest-to-longest variation 7-9 days or less (age-dependent).
    stats.figo = {
      frequencyOk: stats.min == null ? null : stats.min >= 24 && stats.max <= 38,
      variationOk: stats.variation == null || last12.length < 3 ? null : stats.variation <= 9,
      periodOk: periodLens.length ? Math.max.apply(null, periodLens) <= 8 : null
    };

    const cur = out[out.length - 1] || null;
    return { cycles: out, current: cur, stats, predictions: predict(cur, stats, today), today };
  }

  // ------------------------------------------------------------ predictions (awareness only)
  function predict(cur, stats, today) {
    const p = { nextPeriod: null };
    if (!cur) return p;
    const recent = stats.lengths.slice(-6);
    if (cur.shift && stats.highPhases.length) {
      const hp = stats.highPhases.slice(-6);
      const m = Math.round(mean(hp));
      p.nextPeriod = {
        date: addDays(cur.shift.fhr, m),
        earliest: addDays(cur.shift.fhr, Math.min.apply(null, hp)),
        latest: addDays(cur.shift.fhr, Math.max.apply(null, hp)),
        basis: `first higher reading plus your average high-temperature phase (${m} days, ${plural(hp.length, 'cycle')})`
      };
    } else if (recent.length) {
      const m = Math.round(mean(recent));
      p.nextPeriod = {
        date: addDays(cur.start, m),
        earliest: addDays(cur.start, Math.min.apply(null, recent)),
        latest: addDays(cur.start, Math.max.apply(null, recent)),
        basis: `your average cycle length (${m} days, last ${plural(recent.length, 'cycle')})`
      };
    }
    if (p.nextPeriod) p.nextPeriod.daysAway = between(today, p.nextPeriod.date);
    return p;
  }
  function plural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }

  // ------------------------------------------------------------ insight phases
  // Retrospective phases for averaging mood, energy, libido and symptoms. The mucus peak stands in
  // for ovulation (Fehring 2002, Contraception 66:231; the 2021 pooled cervical-mucus analysis,
  // PMID 33990841, used the peak as the estimated ovulation day); the fertile window is the peak and
  // the five days before it (Wilcox 1995). Without a peak it falls back to the first higher reading minus 1.
  function insightPhase(c, k) {
    const cd = c.cd(k);
    if (cd < 1) return null;
    if (cd <= c.periodLen) return 'menstrual';
    let ov = null;
    if (c.mucus && (c.mucus.status === 'complete' || c.mucus.status === 'missing') && c.mucus.peak) ov = c.mucus.peak;
    else if (c.shift) ov = addDays(c.shift.fhr, -1);
    if (!ov) return c.complete ? 'unknown' : null;
    const d = between(ov, k);
    if (d < -5) return 'follicular';
    if (d <= 0) return 'fertile-window';
    return 'luteal';
  }

  return {
    analyse, evalTemp, evalMucus, checkRise, round05, MUCUS, FLOW, mucusRank,
    addDays, between, dayNum, fromNum, isKey, insightPhase, preRule,
    constants: { RISE, PREG_HIGHS, SHORT_LUTEAL, GAP_DAYS }
  };
});
