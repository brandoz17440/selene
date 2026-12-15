'use strict';
/*
  Selene: cycle, temperature and mucus charting with Sensiplan double-check evaluation.
  The page is static. Data lives in one JSON file in a private GitHub repo, read and written
  through the GitHub contents API with a fine-grained token. Each phone keeps a copy, works
  offline, and merges record by record (newest edit wins) when it syncs.
  The rules live in engine.js; this file only stores, syncs and draws.
*/
(() => {
  const E = window.CycleEngine;
  const N = window.Nutrition;
  const LS = { doc: 'selene.doc', cfg: 'selene.cfg', dirty: 'selene.dirty', last: 'selene.last', ui: 'selene.ui' };
  const DAY = 86400000;

  // ---------------------------------------------------------------- helpers
  const load = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const pad = n => String(n).padStart(2, '0');
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayKey = () => keyOf(new Date());
  const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmt = (k, o) => parseKey(k).toLocaleDateString('en-AU', o || { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtShort = k => fmt(k, { day: 'numeric', month: 'short' });
  const fmtLong = k => fmt(k, { weekday: 'long', day: 'numeric', month: 'long' });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const c2 = t => (t == null ? '' : Number(t).toFixed(2));
  const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const ago = ms => {
    const s = Math.round((now() - ms) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(ms).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  };
  const daysWord = n => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`);

  // ---------------------------------------------------------------- vocab
  const FLOWS = [['none', 'None'], ['spot', 'Spotting'], ['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']];
  const MUCUS_ORDER = ['t', 'n', 'f', 's', 'sp'];
  const DISTURB = [['sleep', 'Short or broken sleep'], ['shift', 'Night shift or day sleep'], ['time', 'Different time than usual'],
    ['alcohol', 'Alcohol'], ['ill', 'Ill or feverish'], ['late', 'Late night'], ['travel', 'Travel'], ['stress', 'Stress'],
    ['meds', 'Medication'], ['other', 'Something else']];
  const SYMPTOMS = [['cramps', 'Cramps'], ['headache', 'Headache'], ['bloating', 'Bloating'], ['breasts', 'Tender breasts'],
    ['skin', 'Skin breakout'], ['back', 'Back pain'], ['fatigue', 'Fatigue'], ['nausea', 'Nausea'], ['cravings', 'Cravings'],
    ['sleep', 'Poor sleep'], ['midpain', 'Mid-cycle pain']];
  const SCALES = [['mood', 'Mood'], ['energy', 'Energy'], ['libido', 'Libido']];
  const PHASES = [['menstrual', 'Period'], ['follicular', 'Follicular'], ['fertile-window', 'Fertile window'], ['luteal', 'Luteal']];

  // ---------------------------------------------------------------- state
  const emptyDoc = () => ({ app: 'selene', v: 1, recs: {} });
  let doc = load(LS.doc, null);
  if (!doc || typeof doc.recs !== 'object') doc = emptyDoc();
  let cfg = Object.assign({ owner: '', repo: '', path: 'cycle.json', token: '' }, load(LS.cfg, {}));
  let dirty = load(LS.dirty, false);
  let lastSync = load(LS.last, 0);
  const ui = Object.assign({ tab: 'today', theme: 'auto', calMonth: null, calSel: null, chartIdx: null, open: {} }, load(LS.ui, {}));
  if (!ui.open || typeof ui.open !== 'object') ui.open = {};
  const tempErr = {};          // date -> message for a temperature that failed to parse
  let editSeq = 0;

  const DEFAULT_SETTINGS = { id: 'settings', t: 'settings', name: '', mode: 'avoid', history: [], minus20: false, postPill: false, postPillFrom: null, diet: null, eggs: true, dairy: true, supplements: [] };
  const S = () => Object.assign({}, DEFAULT_SETTINGS, get('settings') || {});

  function get(id) { const r = doc.recs[id]; return r && !r.del ? r : null; }
  function put(rec, quiet) {
    const prev = doc.recs[rec.id];
    rec.u = Math.max(now(), (prev && prev.u ? prev.u : 0) + 1);
    doc.recs[rec.id] = rec;
    changed(quiet);
    return rec;
  }
  const dayRec = k => get(`day:${k}`);
  function setDay(k, patch, quiet) {
    const r = Object.assign({ id: `day:${k}`, t: 'day', date: k }, dayRec(k) || {}, patch);
    for (const f of Object.keys(r)) if (r[f] === null || r[f] === '' || (Array.isArray(r[f]) && !r[f].length)) delete r[f];
    if (r.start === false) delete r.start;
    if (r.exclude === false) delete r.exclude;
    put(r, quiet);
  }
  function setSettings(patch) { put(Object.assign({}, S(), patch, { id: 'settings', t: 'settings' })); }
  function daysMap() {
    const m = {};
    for (const r of Object.values(doc.recs)) if (r.t === 'day' && !r.del && E.isKey(r.date)) m[r.date] = r;
    return m;
  }

  let cache = { seq: -1, day: '', A: null };
  function analysis() {
    const t = todayKey();
    if (cache.seq !== editSeq || cache.day !== t || !cache.A) {
      const s = S();
      cache = { seq: editSeq, day: t, A: E.analyse(daysMap(), { history: s.history, minus20: s.minus20, postPill: s.postPill, postPillFrom: s.postPillFrom }, t) };
    }
    return cache.A;
  }
  function cycleOf(A, k) {
    for (let i = A.cycles.length - 1; i >= 0; i--) {
      const c = A.cycles[i];
      if (E.dayNum(k) >= E.dayNum(c.start) && (!c.next || E.dayNum(k) < E.dayNum(c.next))) return c;
    }
    return null;
  }

  function changed(quiet) {
    editSeq++;
    store(LS.doc, doc);
    dirty = true; store(LS.dirty, true);
    scheduleSync(1200);
    if (quiet) paintSync(); else renderSoon();
  }

  // ---------------------------------------------------------------- merge
  function pick(x, y) {
    if (!x) return y;
    if (!y) return x;
    if (x.u !== y.u) return x.u > y.u ? x : y;
    return JSON.stringify(x) >= JSON.stringify(y) ? x : y;
  }
  function merge(a, b) {
    if (!b || typeof b.recs !== 'object') return a;
    if (!a || typeof a.recs !== 'object') return b;
    const out = emptyDoc();
    for (const id of new Set([...Object.keys(a.recs), ...Object.keys(b.recs)])) out.recs[id] = pick(a.recs[id], b.recs[id]);
    const cut = now() - 120 * DAY;
    for (const [id, r] of Object.entries(out.recs)) if (r.del && r.u < cut) delete out.recs[id];
    return out;
  }
  const canon = d => { const ks = Object.keys(d.recs).sort(); return JSON.stringify(ks.map(k => d.recs[k])); };

  // ---------------------------------------------------------------- GitHub
  const API = 'https://api.github.com';
  const connected = () => !!(cfg.owner && cfg.repo && cfg.path && cfg.token);
  const repoUrl = () => `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
  const fileUrl = () => `${repoUrl()}/contents/${cfg.path.split('/').map(encodeURIComponent).join('/')}`;
  const headers = extra => Object.assign({ Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' }, extra || {});
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  async function httpError(r) { let m = ''; try { m = (await r.json()).message || ''; } catch { /* no body */ } return new HttpError(r.status, m); }
  function b64enc(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64dec(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  async function ghGet() {
    const r = await fetch(fileUrl(), { headers: headers(), cache: 'no-store' });
    if (r.status === 404) {
      const rr = await fetch(repoUrl(), { headers: headers(), cache: 'no-store' });
      if (!rr.ok) throw await httpError(rr);
      return { sha: null, doc: null };
    }
    if (!r.ok) throw await httpError(r);
    const j = await r.json();
    let text;
    if (j.encoding === 'base64' && j.content) text = b64dec(j.content);
    else {
      const r2 = await fetch(fileUrl(), { headers: headers({ Accept: 'application/vnd.github.raw+json' }), cache: 'no-store' });
      if (!r2.ok) throw await httpError(r2);
      text = await r2.text();
    }
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new HttpError(0, 'The data file on GitHub is not valid JSON.'); }
    if (!parsed || parsed.app !== 'selene' || typeof parsed.recs !== 'object') throw new HttpError(0, 'The file at that path is not a Selene data file. Pick another path.');
    return { sha: j.sha, doc: parsed };
  }
  async function ghPut(d, sha) {
    const body = { message: `Update ${new Date().toISOString()}`, content: b64enc(JSON.stringify(d, null, 1)) };
    if (sha) body.sha = sha;
    const r = await fetch(fileUrl(), { method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
    if (!r.ok) throw await httpError(r);
  }
  function describe(e) {
    if (e instanceof HttpError) {
      if (e.status === 401) return 'GitHub rejected the token. It may have expired. Paste a new one in Settings.';
      if (e.status === 403 && /rate limit/i.test(e.message)) return 'GitHub rate limit reached. Sync will retry shortly.';
      if (e.status === 403) return 'The token can read but not write. Give it Contents: Read and write on the data repo.';
      if (e.status === 404) return "GitHub can't find that repo, or the token doesn't include it. Check Settings.";
      if (e.status === 409 || e.status === 422) return 'Both phones saved at once. Tap to sync again.';
      return e.message || `GitHub returned an error (${e.status}).`;
    }
    return 'offline';
  }

  // ---------------------------------------------------------------- sync
  let syncing = false, again = false, syncTimer = null, syncErr = '';
  function scheduleSync(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms); }
  async function sync() {
    if (!connected()) { paintSync(); return; }
    if (syncing) { again = true; return; }
    syncing = true; syncErr = ''; paintSync();
    try {
      let done = false, seq = editSeq;
      for (let i = 0; i < 4 && !done; i++) {
        const remote = await ghGet();
        const merged = merge(doc, remote.doc);
        seq = editSeq;
        const before = canon(doc);
        doc = merged; store(LS.doc, doc);
        if (canon(merged) !== before) { editSeq++; seq = editSeq; renderSoon(); }
        if (remote.doc && canon(merged) === canon(remote.doc)) { done = true; break; }
        try { await ghPut(merged, remote.sha); done = true; }
        catch (e) { if (e.status === 409 || e.status === 422) continue; throw e; }
      }
      if (!done) throw new HttpError(409, '');
      if (editSeq === seq) { dirty = false; store(LS.dirty, false); }
      lastSync = now(); store(LS.last, lastSync);
    } catch (e) {
      syncErr = describe(e);
    } finally {
      syncing = false;
      paintSync();
      if (again) { again = false; sync(); }
    }
  }
  function paintSync() {
    const b = $('#sync'), t = $('#syncText');
    let state = 'idle', text = 'Not connected';
    if (connected()) {
      if (syncing) { state = 'busy'; text = 'Syncing'; }
      else if (syncErr === 'offline') { state = 'offline'; text = 'Offline, saved here'; }
      else if (syncErr) { state = 'error'; text = 'Sync problem'; }
      else if (dirty) { state = 'busy'; text = 'Saving'; }
      else if (lastSync) { state = 'ok'; text = `Synced ${ago(lastSync)}`; }
      else text = 'Not synced yet';
    } else if (Object.keys(doc.recs).length) text = 'Saved on this phone';
    b.dataset.state = state; t.textContent = text;
    b.title = syncErr && syncErr !== 'offline' ? syncErr : '';
  }

  // ---------------------------------------------------------------- toast
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---------------------------------------------------------------- status words
  function verdict(A, k) {
    const c = cycleOf(A, k);
    const s = S();
    if (!c) return null;
    const st = c.statusOf(k);
    const cd = c.cd(k);
    const r = dayRec(k) || {};
    const bleeding = cd <= Math.max(c.periodLen, 0) && E.FLOW[r.flow] >= E.FLOW.light;
    if (s.mode === 'aware') {
      if (bleeding) return { s: st, head: 'Period', sub: `Day ${cd} of your cycle.` };
      if (st === 'infertile-pre') return { s: st, head: 'Early cycle', sub: `Before the fertile phase. ${c.pre.note}` };
      if (st === 'fertile') return { s: st, head: 'Fertile phase', sub: c.temp && c.temp.status === 'complete' ? 'Temperature has risen; waiting on the mucus count to confirm.' : 'Watching for the mucus peak and the temperature rise.' };
      if (st === 'fertile-until-evening') return { s: st, head: 'Ovulation confirmed', sub: 'Temperature and mucus both show ovulation has passed. The luteal phase starts tonight.' };
      return { s: st, head: 'Luteal phase', sub: `Ovulation confirmed on day ${c.postCd}.` };
    }
    if (st === 'infertile-pre') {
      const noObs = k === todayKey() && E.mucusRank(r.mucus) == null && !(E.FLOW[r.flow] >= E.FLOW.light);
      return { s: st, head: 'Infertile until mucus appears', sub: `${c.pre.note} Ends the first day you feel moist or see any mucus.${noObs ? ' Check through the day and log what you notice.' : ''}` };
    }
    if (st === 'fertile') {
      let why = 'Use a condom or abstain until temperature and mucus both confirm ovulation has passed.';
      if (cd <= 5 && c.pre.last === 0) why = `${c.pre.note} Use a condom or abstain.`;
      return { s: st, head: 'Fertile', sub: why };
    }
    if (st === 'fertile-until-evening') return { s: st, head: 'Infertile from this evening', sub: 'Temperature and mucus both confirm ovulation has passed. Until this evening, treat today as fertile.' };
    return { s: st, head: 'Infertile until your next period', sub: `Confirmed by temperature and mucus on the evening of day ${c.postCd}.` };
  }

  function tempLine(c) {
    const T = c.temp;
    const n = Object.values(daysMap()).filter(r => E.dayNum(r.date) >= E.dayNum(c.start) && E.dayNum(r.date) <= E.dayNum(c.asOf) && typeof r.temp === 'number').length;
    if (!T || T.status === 'none') {
      if (!n) return { done: false, wait: false, text: 'No temperatures this cycle yet.' };
      return { done: false, wait: false, text: `${plural(n, 'reading')} so far. A rise needs six readings and then one higher than all six.` };
    }
    const cl = c2(T.cl), up = c2(T.cl + 0.2);
    if (T.status === 'complete') {
      const rule = { basic: 'main rule', exc1: 'exception 1', exc2: 'exception 2' }[T.rule] || T.rule;
      return { done: true, text: `Rise confirmed on day ${c.cd(T.completeDate)} (${rule}). First higher reading day ${c.cd(T.fhr)}, coverline ${cl} °C.` };
    }
    let need;
    if (T.needExtra) need = `Post-pill cycle: one more reading above ${cl} °C.`;
    else if (T.rule === 'exc1') need = `Third reading fell short of ${up} °C, so a fourth reading above ${cl} °C closes it (exception 1).`;
    else if (T.rule === 'exc2') need = `One reading fell back to the line. The next must reach ${up} °C (exception 2).`;
    else if (T.have === 1) need = `Next reading needs to be above ${cl} °C.`;
    else need = `A third reading of ${up} °C or more closes it. Above ${cl} °C but under ${up} °C needs one more after that.`;
    return { done: false, wait: true, text: `First higher reading on day ${c.cd(T.fhr)}, coverline ${cl} °C. ${need}` };
  }
  function mucusLine(c) {
    const M = c.mucus;
    if (!M || M.status === 'none') return { done: false, text: 'No moist feeling or mucus logged yet this cycle.' };
    const code = E.MUCUS[MUCUS_ORDER[M.best]].code;
    if (M.status === 'complete') return { done: true, text: `Peak day ${c.cd(M.peak)} (${code}), confirmed on day ${c.cd(M.completeDate)}.` };
    if (M.status === 'missing') return { done: false, wait: true, text: `Peak so far day ${c.cd(M.peak)} (${code}), but ${fmt(M.missing)} has no mucus entry. Add it to finish the count.` };
    return { done: false, wait: true, text: `Peak so far day ${c.cd(M.peak)} (${code}). Needs ${M.plus} lower days after it: ${M.have} of ${M.plus} done. A return to ${code} or better restarts the count.` };
  }


  // ---------------------------------------------------------------- shared
  const colv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let svgSeq = 0;
  let introPlayed = false;
  const PHASE_NAME = { period: 'Period', follicular: 'Follicular and ovulation', luteal: 'Luteal phase' };
  const GLOW = { blood: '--blood', fertile: '--fertile', infertile: '--infertile', pending: '--pending', violet: '--violet' };
  const srcLinks = list => (list || []).map(x => `<a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a>`).join('; ');
  const supps = () => (S().supplements || []).filter(x => x && x.id && x.name);
  const prof = () => N.profile(S());

  // Nutrition phase for a day: period, follicular (to ovulation), luteal (after a confirmed rise).
  function nutriPhase(A, k) {
    const c = cycleOf(A, k);
    if (!c) return null;
    const cd = c.cd(k);
    const r = dayRec(k) || {};
    if (cd <= c.periodLen || (cd <= 7 && E.FLOW[r.flow] >= E.FLOW.light)) return 'period';
    if (c.shift && E.dayNum(k) >= E.dayNum(c.shift.fhr)) return 'luteal';
    return 'follicular';
  }

  // ---------------------------------------------------------------- orbit hero
  function orbitSVG(A, c, intro) {
    const t = todayKey();
    const cd = c.cd(t);
    const mean = A.stats.mean ? Math.round(A.stats.mean) : 28;
    const L = Math.max(cd, c.length || mean, 21);
    const cx = 160, cy = 160, R = 124;
    const pt = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
    const arc = (d0, d1) => {
      const [x0, y0] = pt(d0, R), [x1, y1] = pt(d1, R);
      return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${d1 - d0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
    };
    const step = 360 / L, gap = Math.min(2.4, step * 0.3);
    const id = `o${++svgSeq}`;
    const days = daysMap();
    let arcs = '', drops = '';
    for (let d = 1; d <= L; d++) {
      const k = E.addDays(c.start, d - 1);
      const future = E.dayNum(k) > E.dayNum(t);
      let st = c.next && E.dayNum(k) >= E.dayNum(c.next) ? null : c.statusOf(k);
      if (future && st !== 'infertile-post') st = null;
      const cls = st === 'fertile' ? 'f' : st === 'fertile-until-evening' ? 'p' : st ? 'i' : '';
      if (cls) arcs += `<path class="arc ${cls}${future ? ' fut' : ''}" d="${arc((d - 1) * step + gap / 2, d * step - gap / 2)}"/>`;
      const r = days[k];
      if (r && E.FLOW[r.flow] >= E.FLOW.light) { const [bx, by] = pt((d - 0.5) * step, R - 19); drops += `<circle class="bleed" cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="3.4"/>`; }
    }
    const ang = ((cd - 0.5) * step).toFixed(2);
    const of = c.next ? `of ${c.length}` : `of about ${L}`;
    return `<svg class="orbit${intro ? ' intro' : ''}" viewBox="0 0 320 320" role="img" aria-label="Cycle day ${cd} ${of}">
      <defs>
        <filter id="${id}b" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        <radialGradient id="${id}h"><stop offset="0" style="stop-color:var(--orb);stop-opacity:.55"/><stop offset="1" style="stop-color:var(--violet);stop-opacity:0"/></radialGradient>
        <radialGradient id="${id}o" cx=".38" cy=".35" r=".7"><stop offset="0" style="stop-color:var(--orb)"/><stop offset=".7" style="stop-color:var(--orb);stop-opacity:.92"/><stop offset="1" style="stop-color:var(--violet);stop-opacity:.85"/></radialGradient>
      </defs>
      <circle class="track" cx="${cx}" cy="${cy}" r="${R}"/>
      <g class="arcs" filter="url(#${id}b)">${arcs}</g>
      ${drops}
      <g class="orb-g" style="--a:${ang}deg"><circle cx="${cx}" cy="${cy - R}" r="26" fill="url(#${id}h)"/><circle cx="${cx}" cy="${cy - R}" r="10" fill="url(#${id}o)"/></g>
      <text class="cdn" x="${cx}" y="${cy + 18}" text-anchor="middle">${cd}</text>
      <text class="cdl" x="${cx}" y="${cy + 48}" text-anchor="middle">day ${of}</text>
    </svg>`;
  }

  // ---------------------------------------------------------------- chart
  function chartSVG(A, c, opts) {
    const mini = !!(opts && opts.mini);
    const t = todayKey();
    const days = daysMap();
    const lastCd = c.next ? c.length : Math.max(E.between(c.start, t) + 1 + (mini ? 2 : 4), 28);
    const colW = mini ? 11 : 26, step = mini ? 7 : 13, gut = mini ? 4 : 44;
    const head = mini ? 6 : 40;
    const id = `c${++svgSeq}`;
    const pts = [];
    for (let cd = 1; cd <= lastCd; cd++) {
      const k = E.addDays(c.start, cd - 1), r = days[k];
      if (r && typeof r.temp === 'number' && r.temp >= 34 && r.temp <= 40) pts.push({ cd, k, v: E.round05(r.temp), raw: r.temp, ex: !!r.exclude });
    }
    const vals = pts.map(p => p.v);
    let lo = vals.length ? Math.floor(Math.min(...vals) * 20) / 20 - 0.1 : 36.0;
    let hi = vals.length ? Math.ceil(Math.max(...vals) * 20) / 20 + 0.1 : 36.8;
    if (hi - lo < 0.7) { const mid = (hi + lo) / 2; lo = Math.floor((mid - 0.35) * 20) / 20; hi = lo + 0.7; }
    const rows = Math.round((hi - lo) * 20);
    const gh = rows * step;
    const below = mini ? 12 : 80;
    const W = gut + lastCd * colW + 8, H = head + gh + below;
    const x = cd => gut + (cd - 0.5) * colW;
    const y = v => head + (hi - v) / (hi - lo) * gh;
    const ink = colv('--ink'), line = colv('--line'), line2 = colv('--line-2'), violet = colv('--violet');
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${mini ? '100%' : W}" ${mini ? '' : `height="${H}"`} role="img" aria-label="${esc(`Temperature chart for the cycle starting ${fmtLong(c.start)}`)}">
      <defs><filter id="${id}g" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="${mini ? 1.6 : 2.6}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <linearGradient id="${id}l" x1="0" x2="1"><stop offset="0" stop-color="${violet}"/><stop offset="1" stop-color="${colv('--fertile')}"/></linearGradient></defs>`;
    const tcd = E.between(c.start, t) + 1;
    if (tcd >= 1 && tcd <= lastCd) s += `<rect x="${gut + (tcd - 1) * colW}" y="0" width="${colW}" height="${H}" rx="${mini ? 3 : 8}" fill="${violet}" opacity=".12"/>`;
    for (let i = 0; i <= rows; i++) {
      const v = hi - i * 0.05, yy = head + i * step, major = Math.abs(Math.round(v * 10) - v * 10) < 1e-6;
      s += `<line x1="${gut}" x2="${W - 8}" y1="${yy}" y2="${yy}" stroke="${major ? line2 : line}" stroke-width="${major ? 0.8 : 0.5}"/>`;
      if (!mini && major) s += `<text x="${gut - 6}" y="${yy + 4}" text-anchor="end" font-size="11">${v.toFixed(1)}</text>`;
    }
    if (!mini) {
      for (let cd = 1; cd <= lastCd; cd++) {
        const k = E.addDays(c.start, cd - 1);
        s += `<text x="${x(cd)}" y="14" text-anchor="middle" font-size="11" font-weight="${cd === tcd ? 700 : 400}" style="fill:var(--ink)">${cd}</text>`;
        s += `<text x="${x(cd)}" y="30" text-anchor="middle" font-size="10">${parseKey(k).getDate()}</text>`;
      }
    }
    const T = c.temp;
    if (T && T.lows && !mini) for (const k of T.lows) s += `<rect x="${gut + (c.cd(k) - 1) * colW + 3}" y="${head + gh - 4}" width="${colW - 6}" height="3" rx="1.5" fill="${colv('--infertile')}" opacity=".7"/>`;
    if (T && T.cl != null) {
      const from = T.lows && T.lows.length ? c.cd(T.lows[0]) - 1 : 0;
      s += `<line x1="${gut + from * colW}" x2="${W - 8}" y1="${y(T.cl)}" y2="${y(T.cl)}" stroke="${colv('--dot')}" stroke-opacity=".8" stroke-width="${mini ? 1 : 1.3}" stroke-dasharray="${mini ? '3 3' : '5 5'}"/>`;
      if (!mini) s += `<text x="${W - 10}" y="${y(T.cl) - 6}" text-anchor="end" font-size="11" style="fill:var(--ink)">${c2(T.cl)}</text>`;
    }
    const counted = pts.filter(p => !p.ex);
    if (counted.length > 1) s += `<polyline fill="none" stroke="url(#${id}l)" stroke-width="${mini ? 1.6 : 2}" stroke-linejoin="round" stroke-linecap="round" filter="url(#${id}g)" points="${counted.map(p => `${x(p.cd)},${y(p.v)}`).join(' ')}"/>`;
    for (const p of pts) {
      if (p.ex) {
        s += `<circle cx="${x(p.cd)}" cy="${y(p.v)}" r="${mini ? 2 : 4}" fill="none" stroke="${colv('--muted')}" stroke-width="1.3"/>`;
        if (!mini) s += `<text x="${x(p.cd) - 9}" y="${y(p.v) + 4}" font-size="12" text-anchor="middle">(</text><text x="${x(p.cd) + 9}" y="${y(p.v) + 4}" font-size="12" text-anchor="middle">)</text>`;
      } else s += `<circle cx="${x(p.cd)}" cy="${y(p.v)}" r="${mini ? 2.2 : 4.2}" fill="${colv('--dot')}" filter="url(#${id}g)"><title>${fmt(p.k)}: ${c2(p.raw)} °C</title></circle>`;
    }
    if (T && !mini) {
      const highs = T.status === 'complete' ? T.highs : [T.fhr].filter(Boolean);
      highs.forEach((k, i) => {
        const p = pts.find(q => q.k === k);
        if (p) s += `<text x="${x(p.cd)}" y="${y(p.v) - 10}" text-anchor="middle" font-size="12" font-weight="700" style="fill:var(--ink)">${i + 1}</text>`;
      });
    }
    const yb = head + gh;
    if (!mini) {
      s += `<text x="${gut - 6}" y="${yb + 17}" text-anchor="end" font-size="10">Bleed</text>`;
      s += `<text x="${gut - 6}" y="${yb + 38}" text-anchor="end" font-size="10">Mucus</text>`;
      s += `<text x="${gut - 6}" y="${yb + 56}" text-anchor="end" font-size="10">Peak</text>`;
    }
    const M = c.mucus;
    const fill = { fertile: colv('--fertile'), 'fertile-until-evening': colv('--pending'), 'infertile-pre': colv('--infertile'), 'infertile-post': colv('--infertile') };
    for (let cd = 1; cd <= lastCd; cd++) {
      const k = E.addDays(c.start, cd - 1), r = days[k] || {};
      const st = E.dayNum(k) <= E.dayNum(t) || c.statusOf(k) === 'infertile-post' ? c.statusOf(k) : null;
      if (!mini) {
        const f = E.FLOW[r.flow] || 0;
        if (f) s += `<circle cx="${x(cd)}" cy="${yb + 13}" r="${[0, 2, 3.5, 5, 6.5][f]}" fill="${colv('--blood')}" filter="url(#${id}g)"/>`;
        if (r.mucus && E.MUCUS[r.mucus]) s += `<text x="${x(cd)}" y="${yb + 39}" text-anchor="middle" font-size="13" style="fill:var(--ink);font-family:var(--serif)">${E.MUCUS[r.mucus].code}</text>`;
        if (M && M.peak && (M.status === 'complete' || M.status === 'pending' || M.status === 'missing')) {
          const d = E.between(M.peak, k);
          if (d >= 0 && d <= (M.plus || 3)) s += `<text x="${x(cd)}" y="${yb + 57}" text-anchor="middle" font-size="11" font-weight="700" style="fill:var(--ink)">${d === 0 ? 'P' : d}</text>`;
        }
      }
      if (st) {
        const by = yb + (mini ? 4 : 66), bh = mini ? 5 : 8;
        s += `<rect x="${gut + (cd - 1) * colW + 1.5}" y="${by}" width="${colW - 3}" height="${bh}" rx="${bh / 2}" fill="${fill[st]}" opacity="${E.dayNum(k) > E.dayNum(t) ? .35 : .95}" filter="url(#${id}g)"/>`;
      }
    }
    return s + '</svg>';
  }

  // ---------------------------------------------------------------- food plate
  function ringSVG(v, target) {
    const r = 21, C = 2 * Math.PI * r, f = Math.min(1, v / target);
    return `<svg viewBox="0 0 52 52" aria-hidden="true"><circle class="ring-bg" cx="26" cy="26" r="${r}"/>${v > 0 ? `<circle class="ring${f < 1 ? ' low' : ''}" cx="26" cy="26" r="${r}" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}"/>` : ''}<text x="26" y="31" text-anchor="middle">${v}</text></svg>`;
  }
  function plateHTML(k) {
    const r = dayRec(k) || {};
    const food = r.food || {};
    const p = prof();
    let h = `<div class="plate">`;
    for (const g of N.groups(p)) {
      const v = Number(food[g.id] || 0);
      h += `<div class="serve">${ringSVG(v, g.target)}<div><b>${esc(g.label)}</b><span>${v} of ${g.target} serves. 1 serve: ${esc(g.eg)}</span></div>
        <div class="step"><button type="button" data-act="serve" data-g="${g.id}" data-v="-0.5" aria-label="Half a serve less ${esc(g.label)}">−</button><button type="button" data-act="serve" data-g="${g.id}" data-v="0.5" aria-label="Half a serve more ${esc(g.label)}">+</button></div></div>`;
    }
    h += `</div><p class="cite" style="margin-top:8px">Serves for women 19 to 50: <a href="${N.SRC.aghe.u}" target="_blank" rel="noopener">Australian Guide to Healthy Eating</a>.</p>`;
    const ticks = r.ticks || [];
    h += `<div class="seg" style="margin-top:12px">${N.checks(p).map(c => `<button type="button" class="chip" data-act="tick" data-v="${c.id}" aria-pressed="${ticks.includes(c.id)}">${esc(c.label)}</button>`).join('')}</div>`;
    const list = supps();
    const took = r.supps || [];
    h += `<p class="lab" style="margin-top:16px">Supplements taken</p>`;
    if (list.length) h += `<div class="seg">${list.map(x => `<button type="button" class="chip" data-act="took" data-v="${esc(x.id)}" aria-pressed="${took.includes(x.id)}">${esc(x.name)}${x.dose ? ` <span class="muted small">${esc(x.dose)}</span>` : ''}</button>`).join('')}</div>`;
    else h += `<p class="muted small">Add her supplements in Settings, or from the evidence list in Nourish.</p>`;
    return h;
  }

  // ---------------------------------------------------------------- day editor
  function editor(k, opts) {
    const r = dayRec(k) || {};
    const dist = r.disturb || [];
    const sym = r.symptoms || [];
    const isToday = k === todayKey();
    let h = `<div class="glass sheet" data-date="${k}">`;
    h += `<h2>${opts && opts.title ? esc(opts.title) : esc(fmtLong(k))}</h2>`;
    h += `<div class="field"><label class="lab" for="temp-${k}">Waking temperature</label><div class="row">
      <input class="temp-in" id="temp-${k}" data-f="temp" inputmode="decimal" autocomplete="off" placeholder="36.45" value="${r.temp != null ? c2(r.temp) : ''}" aria-describedby="temp-help-${k}"><span class="muted" style="font-size:20px;padding-bottom:14px">°C</span>
      <label class="sr" for="time-${k}">Time taken</label><input class="time-in" type="time" id="time-${k}" data-f="time" value="${esc(r.time || '')}">
      </div>`;
    if (tempErr[k]) h += `<p class="err" role="alert">${esc(tempErr[k])}</p>`;
    h += `<p class="muted small" id="temp-help-${k}" style="margin-top:8px">On waking, before getting up. Same place (mouth, vagina or rectum) all cycle.</p>`;
    h += `<span class="lab" style="margin-top:12px">Anything that could throw it off?</span><div class="seg">`;
    for (const [id, label] of DISTURB) h += `<button type="button" class="chip" data-act="dist" data-v="${id}" aria-pressed="${dist.includes(id)}">${label}</button>`;
    h += `</div>`;
    if (dist.length) h += `<label class="check"><input type="checkbox" data-f="exclude" ${r.exclude ? 'checked' : ''}><span>Leave this reading out of the evaluation<br><span class="muted small">Sensiplan brackets a reading when it sits higher than its neighbours and a disturbance explains it. A reading on or below the coverline still counts as a fall.</span></span></label>`;
    h += `</div>`;
    h += `<div class="field"><span class="lab">Bleeding</span><div class="seg flow" role="group" aria-label="Bleeding">`;
    for (const [id, label] of FLOWS) h += `<button type="button" data-act="flow" data-v="${id}" aria-pressed="${(r.flow || 'none') === id}">${label}</button>`;
    h += `</div><label class="check"><input type="checkbox" data-f="start" ${r.start ? 'checked' : ''}><span>First day of a new period</span></label></div>`;
    h += `<div class="field"><span class="lab">Mucus and sensation</span><p class="muted small">Log the most fertile sign you noticed today.</p><div class="mucus" role="group" aria-label="Mucus">`;
    for (const id of MUCUS_ORDER) {
      const m = E.MUCUS[id];
      h += `<button type="button" data-act="mucus" data-v="${id}" aria-pressed="${r.mucus === id}"><b>${m.code}</b><span><strong>${m.label}</strong>${m.desc}</span></button>`;
    }
    h += `</div></div>`;
    const bodyCount = sym.length + SCALES.filter(([s]) => r[s]).length;
    h += `<details data-sec="body" ${ui.open.body ? 'open' : ''}><summary>Body and mood${bodyCount ? `<small>${plural(bodyCount, 'entry', 'entries')}</small>` : ''}</summary>`;
    h += `<div class="field"><span class="lab">Symptoms</span><div class="seg">`;
    for (const [id, label] of SYMPTOMS) h += `<button type="button" class="chip" data-act="sym" data-v="${id}" aria-pressed="${sym.includes(id)}">${label}</button>`;
    h += `</div></div><div class="field"><span class="lab">How you feel</span><p class="muted small">1 is low, 5 is high.</p>`;
    for (const [id, label] of SCALES) {
      h += `<div class="scale" role="group" aria-label="${label}"><span>${label}</span>`;
      for (let i = 1; i <= 5; i++) h += `<button type="button" data-act="scale" data-s="${id}" data-v="${i}" aria-pressed="${r[id] === i}" aria-label="${label} ${i}">${i}</button>`;
      h += `</div>`;
    }
    h += `</div><div class="field"><label class="lab" for="note-${k}">Note</label><textarea id="note-${k}" data-f="note">${esc(r.note || '')}</textarea></div></details>`;
    const food = r.food || {};
    const serves = Object.values(food).reduce((a, b) => a + Number(b || 0), 0);
    const took = (r.supps || []).length;
    h += `<details data-sec="food" ${ui.open.food ? 'open' : ''}><summary>Food and supplements${serves || took ? `<small>${serves ? plural(serves, 'serve') : ''}${serves && took ? ', ' : ''}${took ? `${took} taken` : ''}</small>` : ''}</summary>${plateHTML(k)}<div style="height:14px"></div></details>`;
    if (dayRec(k) && !isToday) h += `<div class="btns"><button type="button" class="btn danger" data-act="clear-day">Clear this day</button></div>`;
    return h + `</div>`;
  }

  // ---------------------------------------------------------------- views
  function viewToday(A) {
    const t = todayKey();
    const s = S();
    const c = A.current;
    if (!c) {
      return `<section class="hero"><h2 style="margin-top:20px">Begin with your period</h2>
        <p class="muted">Log the first day of your current or most recent period. Each cycle runs from one first day to the next.</p></section>
        <section class="glass"><label class="lab" for="firstStart">First day of period</label>
        <div class="row"><input type="date" id="firstStart" max="${t}" value="${t}"><button type="button" class="btn" data-act="first-start">Start tracking</button></div>
        <p class="muted small" style="margin-top:12px">Past period dates from Lively or a diary go in Settings. They sharpen predictions and, with 12 or more, allow the minus-20 rule.</p></section>`;
    }
    const v = verdict(A, t);
    const intro = !introPlayed; introPlayed = true;
    let h = `<section class="hero">${s.name ? `<p class="muted small" style="margin:0 0 4px">${esc(s.name)}'s cycle</p>` : ''}${orbitSVG(A, c, intro)}`;
    if (v) h += `<div class="state" data-s="${v.s}"><strong>${esc(v.head)}</strong><span>${esc(v.sub)}</span></div>`;
    const np = A.predictions.nextPeriod;
    if (np) h += `<div class="next"><i aria-hidden="true"></i>Period around ${esc(fmtShort(np.date))}, ${esc(daysWord(np.daysAway))}</div>`;
    h += `</section>`;
    const tl = tempLine(c), ml = mucusLine(c);
    const dot = l => (l.done ? 'done' : l.wait ? 'wait' : '');
    h += `<section class="glass"><div class="strip">${chartSVG(A, c, { mini: true })}</div><ul class="signs">
      <li><i class="${dot(tl)}" aria-hidden="true"></i><span><b>Temperature</b>${esc(tl.text)}</span></li>
      <li><i class="${dot(ml)}" aria-hidden="true"></i><span><b>Mucus</b>${esc(ml.text)}</span></li>
      <li><i class="${c.pre.last ? 'done' : ''}" aria-hidden="true"></i><span><b>Early days</b>${c.pre.last ? esc(`${c.pre.note} Days 1 to ${c.pre.last}${c.preStop ? `, cut short on day ${c.cd(c.preStop.date)} (${c.preStop.reason === 'mucus' ? 'mucus' : 'no mucus entry'})` : ''}.`) : esc(c.pre.note)}</span></li>`;
    if (np) h += `<li><i aria-hidden="true"></i><span><b>Next period</b>Range ${esc(fmtShort(np.earliest))} to ${esc(fmtShort(np.latest))}, based on ${esc(np.basis)}. An estimate, never a reason for unprotected sex.</span></li>`;
    h += `</ul></section>`;
    for (const f of c.flags) if (f.kind !== 'mucus-missing') h += `<p class="flag">${esc(f.text)}</p>`;
    // Nourish teaser
    const ph = nutriPhase(A, t);
    if (ph) {
      const f0 = N.focus(ph, prof())[0];
      const list = supps(), took = (dayRec(t) || {}).supps || [];
      h += `<section class="glass"><ul class="focus"><li><h3><i style="--c:var(${GLOW[f0.glow] || '--violet'})"></i>${esc(f0.title)}</h3><p class="muted">${esc(PHASE_NAME[ph])}. ${esc(f0.text)}</p>`;
      if (list.length) h += `<p class="small" style="margin:8px 0 0">Supplements today: ${took.filter(id => list.some(x => x.id === id)).length} of ${list.length} taken.</p>`;
      h += `<div class="btns"><button type="button" class="btn ghost sm" data-act="tab" data-tab="nourish">Open Nourish</button></div></li></ul></section>`;
    }
    h += `<section>${editor(t, { title: 'Log today' })}</section>`;
    return h;
  }

  function viewCalendar(A) {
    const t = todayKey();
    if (!ui.calMonth) ui.calMonth = t.slice(0, 7);
    const sel = ui.calSel || t;
    const [Y, Mo] = ui.calMonth.split('-').map(Number);
    const first = new Date(Y, Mo - 1, 1);
    const lead = (first.getDay() + 6) % 7;
    const nDays = new Date(Y, Mo, 0).getDate();
    const days = daysMap();
    const np = A.predictions.nextPeriod;
    const predLen = Math.max(1, Math.round(A.stats.periodMean || 1));
    let h = `<section><div class="month-nav"><button type="button" class="icon-btn" data-act="cal-prev" aria-label="Previous month">‹</button>
      <h2>${first.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}</h2>
      <button type="button" class="icon-btn" data-act="cal-next" aria-label="Next month">›</button></div><div class="cal">`;
    for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) h += `<div class="dow">${d}</div>`;
    for (let i = 0; i < lead; i++) h += `<button type="button" class="blank" tabindex="-1" aria-hidden="true"></button>`;
    for (let d = 1; d <= nDays; d++) {
      const k = `${Y}-${pad(Mo)}-${pad(d)}`, r = days[k] || {};
      const c = cycleOf(A, k);
      const future = E.dayNum(k) > E.dayNum(t);
      let st = c ? c.statusOf(k) : null;
      if (future && st !== 'infertile-post') st = null;
      if (future && c && c !== A.current) st = null;
      const cls = [];
      if (E.FLOW[r.flow] >= E.FLOW.spot) cls.push('flow');
      if (k === t) cls.push('today');
      if (k === sel) cls.push('sel');
      if (future) cls.push('future');
      if (future && np && E.dayNum(k) >= E.dayNum(np.date) && E.between(np.date, k) < predLen) { cls.push('pred'); st = null; }
      const m = r.mucus && E.MUCUS[r.mucus] ? E.MUCUS[r.mucus].code : '';
      const label = `${fmtLong(k)}${st ? `, ${st.replace(/-/g, ' ')}` : ''}${r.flow && r.flow !== 'none' ? `, bleeding ${r.flow}` : ''}${typeof r.temp === 'number' ? `, ${c2(r.temp)} degrees` : ''}${m ? `, mucus ${m}` : ''}`;
      h += `<button type="button" data-act="cal-day" data-k="${k}" class="${cls.join(' ')}" ${st ? `data-s="${st}"` : ''} aria-label="${esc(label)}"><span class="d">${d}</span><span class="m">${esc(m)}</span>${typeof r.temp === 'number' ? '<span class="t"></span>' : ''}</button>`;
    }
    h += `</div><div class="legend"><span style="--c:var(--fertile)">Fertile</span><span style="--c:var(--infertile)">Infertile</span><span style="--c:var(--pending)">From evening</span><span style="--c:var(--blood)">Bleeding or predicted period</span></div></section>`;
    if (E.dayNum(sel) <= E.dayNum(t)) {
      const c = cycleOf(A, sel);
      if (c) { const v = verdict(A, sel); if (v) h += `<section class="state" data-s="${v.s}" style="text-align:center"><strong>Day ${c.cd(sel)}: ${esc(v.head)}</strong></section>`; }
      h += `<section>${editor(sel)}</section>`;
    } else h += `<section class="glass"><p class="muted" style="margin:0">${esc(fmtLong(sel))} is still ahead. Pick today or an earlier day to log.</p></section>`;
    return h;
  }

  function viewChart(A) {
    if (!A.cycles.length) return `<section class="glass"><h2>Chart</h2><p>Log the first day of a period on Today to start a chart.</p></section>`;
    const n = A.cycles.length;
    const i = ui.chartIdx == null || ui.chartIdx >= n ? n - 1 : ui.chartIdx;
    const c = A.cycles[i];
    let h = `<section><div class="month-nav"><button type="button" class="icon-btn" data-act="chart-prev" aria-label="Earlier cycle" ${i === 0 ? 'disabled' : ''}>‹</button>
      <h2>Cycle ${i + 1}<br><span class="muted small">${esc(fmtShort(c.start))} to ${c.next ? esc(fmtShort(E.addDays(c.next, -1))) : 'today'}${c.length ? `, ${c.length} days` : ''}</span></h2>
      <button type="button" class="icon-btn" data-act="chart-next" aria-label="Later cycle" ${i === n - 1 ? 'disabled' : ''}>›</button></div>
      <div class="glass"><div class="chart-wrap" data-focus="${c.next ? c.length : c.cd(todayKey())}">${chartSVG(A, c)}</div>
      <div class="legend"><span style="--c:var(--dot)">Counted reading</span><span style="--c:var(--muted)">(Bracketed)</span><span style="--c:var(--infertile)">Six low readings</span><span style="--c:var(--fertile)">Fertile</span><span style="--c:var(--pending)">From evening</span></div></div></section>`;
    const tl = tempLine(c), ml = mucusLine(c);
    const dot = l => (l.done ? 'done' : l.wait ? 'wait' : '');
    h += `<section class="glass"><ul class="signs"><li><i class="${dot(tl)}"></i><span><b>Temperature</b>${esc(tl.text)}</span></li><li><i class="${dot(ml)}"></i><span><b>Mucus</b>${esc(ml.text)}</span></li>
      <li><i class="${c.post ? 'done' : ''}"></i><span><b>Infertile after</b>${c.post ? `Evening of day ${c.postCd} (${esc(fmt(c.post))}).` : 'Not confirmed.'}</span></li>
      <li><i></i><span><b>Early days</b>${esc(c.pre.note)}</span></li>
      ${c.highPhase != null ? `<li><i></i><span><b>High phase</b>${plural(c.highPhase, 'day')} from the first higher reading to the next period.</span></li>` : ''}</ul>`;
    for (const f of c.flags) if (f.kind !== 'mucus-missing') h += `<p class="flag">${esc(f.text)}</p>`;
    h += `<p class="muted small" style="margin:12px 0 0">Numbers above the dots count the higher readings. P marks the mucus peak, then the days after it. Bracketed readings sit outside the evaluation.</p></section>`;
    return h;
  }

  function viewNourish(A) {
    const t = todayKey();
    const p = prof();
    const c = cycleOf(A, t);
    const ph = nutriPhase(A, t) || 'follicular';
    let h = `<section class="phase-h"><small>${c ? `Day ${c.cd(t)}` : 'No cycle logged yet'}</small><strong>${esc(PHASE_NAME[ph])}</strong></section>`;
    if (!p.set) h += `<section class="glass"><p class="lab">Choose a diet to tailor food lists and targets</p><div class="seg">${N.DIETS.map(([id, l]) => `<button type="button" data-act="diet" data-v="${id}" aria-pressed="false">${l}</button>`).join('')}</div></section>`;
    h += `<section class="glass"><ul class="focus">`;
    for (const f of N.focus(ph, p)) {
      h += `<li><h3><i style="--c:var(${GLOW[f.glow] || '--violet'})"></i>${esc(f.title)}</h3><p>${esc(f.text)}</p>`;
      if (f.foods.length) h += `<div class="foods">${f.foods.map(x => `<span>${esc(x)}</span>`).join('')}</div>`;
      h += `<p class="cite">${srcLinks(f.src)}</p></li>`;
    }
    h += `</ul></section>`;
    h += `<section class="glass" data-date="${t}"><h2>Today's plate</h2>${plateHTML(t)}</section>`;
    // Last 7 days
    const days = daysMap();
    const groups = N.groups(p);
    const sum = {}; let logged = 0;
    for (let i = 0; i < 7; i++) {
      const r = days[E.addDays(t, -i)];
      if (r && r.food && Object.keys(r.food).length) { logged++; for (const g of groups) sum[g.id] = (sum[g.id] || 0) + Number(r.food[g.id] || 0); }
    }
    h += `<section class="glass"><h2>Last 7 days</h2>`;
    if (!logged) h += `<p class="muted" style="margin:0">Log serves for a few days and the averages show here.</p>`;
    else {
      h += `<p class="muted small">Average serves on the ${plural(logged, 'day')} with food logged, against the daily target.</p><div class="bars">`;
      for (const g of groups) {
        const avg = (sum[g.id] || 0) / logged;
        h += `<div class="bar"><span>${esc(g.short)}</span><span class="track"><i style="width:${Math.min(100, avg / g.target * 100).toFixed(0)}%"></i></span><span class="num">${avg.toFixed(1)}</span></div>`;
      }
      h += `</div>`;
    }
    h += `</section>`;
    // Daily targets
    h += `<section class="glass"><h2>Daily targets${p.set ? `, ${esc(p.label.toLowerCase())}` : ''}</h2><p class="muted small">NHMRC Nutrient Reference Values for women 19 to 50.</p><table class="nutr"><tbody>`;
    for (const x of N.targets(p)) h += `<tr><td><b>${esc(x.label)}</b><span class="muted">${esc(x.amount)}</span></td><td>${x.note ? `${esc(x.note)} ` : ''}<span class="muted">${esc(x.foods.map((f, i) => (i ? f.charAt(0).toLowerCase() + f.slice(1) : f)).join(', '))}.</span><br><span class="cite">${srcLinks(x.src)}</span></td></tr>`;
    h += `</tbody></table></section>`;
    // Supplement evidence
    const mine = supps();
    const gradeKey = g => (/^Some/.test(g) ? 'some' : /^Recommended/.test(g) ? 'rec' : /^Weak|^Test/.test(g) ? 'weak' : 'none');
    h += `<section class="glass"><h2>Supplements and the evidence</h2><p class="muted small">Grades are my reading of the trials. Check with a GP or pharmacist before starting anything, above all alongside other medicines.</p>`;
    for (const x of N.SUPPS) {
      const have = mine.some(m => m.id === `ev-${x.id}`);
      const dn = x.dietNote ? x.dietNote(p) : '';
      h += `<details class="ev"><summary><b>${esc(x.name)}</b><span class="grade" data-g="${gradeKey(x.grade)}">${esc(x.grade)}</span><small>${esc(x.forWhat)}</small></summary><div class="body">
        <p><b>Dose studied:</b> ${esc(x.dose)}</p><p>${esc(x.text)}</p>${x.caution ? `<p><b>Caution:</b> ${esc(x.caution)}</p>` : ''}${dn ? `<p>${esc(dn)}</p>` : ''}
        <p class="cite">${srcLinks(x.src)}</p>
        ${x.id === 'seeds' ? '' : `<button type="button" class="btn ghost sm" data-act="add-ev" data-v="${x.id}" ${have ? 'disabled' : ''}>${have ? 'In her list' : 'Add to her list'}</button>`}</div></details>`;
    }
    h += `</section>`;
    return h;
  }

  function viewPatterns(A) {
    const st = A.stats;
    let h = `<section><h2>Patterns</h2>`;
    if (!st.lengths.length) h += `<p class="muted">Patterns appear once a cycle finishes. Add past period dates in Settings to start sooner.</p>`;
    const f1 = v => (v == null ? '–' : (Math.round(v * 10) / 10).toString());
    h += `<div class="glass"><div class="facts">
      <div><b>${f1(st.mean)}</b><span>Average cycle, days${st.last12.length ? ` (last ${st.last12.length})` : ''}</span></div>
      <div><b>${st.min == null ? '–' : `${st.min}–${st.max}`}</b><span>Shortest to longest</span></div>
      <div><b>${f1(st.periodMean)}</b><span>Average period, days</span></div>
      <div><b>${f1(st.highMean)}</b><span>Average high phase, days</span></div>
      <div><b>${st.earliestFhr == null ? '–' : st.earliestFhr}</b><span>Earliest temperature rise, cycle day</span></div>
      <div><b>${st.shiftCycles}</b><span>Cycles with a confirmed rise</span></div></div>`;
    const fg = st.figo;
    const checks = [];
    if (fg.frequencyOk != null) checks.push(fg.frequencyOk ? 'Cycle lengths sit inside the FIGO normal range of 24 to 38 days.' : 'At least one cycle falls outside the FIGO normal range of 24 to 38 days.');
    if (fg.variationOk != null) checks.push(fg.variationOk ? `Shortest-to-longest spread of ${plural(st.variation, 'day')} sits within FIGO's 7 to 9 day limit.` : `Shortest-to-longest spread of ${plural(st.variation, 'day')} exceeds FIGO's 7 to 9 day limit for regular cycles.`);
    if (fg.periodOk != null) checks.push(fg.periodOk ? 'Periods last 8 days or fewer, inside the FIGO normal limit.' : 'A period ran longer than FIGO\'s 8-day limit.');
    if (checks.length) h += `<ul class="note-list">${checks.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="cite">FIGO System 1, Munro et al. 2018, Int J Gynaecol Obstet 143:393.</p>`;
    h += `</div></section>`;
    if (A.cycles.length) {
      h += `<section class="glass"><h3 style="margin-top:0">Cycle by cycle</h3><div class="table-wrap"><table class="data"><thead><tr><th>Start</th><th>Length</th><th>Period</th><th>Rise day</th><th>Infertile after</th><th>High phase</th></tr></thead><tbody>`;
      for (const c of A.cycles.slice().reverse()) h += `<tr><td>${esc(fmtShort(c.start))}</td><td>${c.length ?? 'now'}</td><td>${c.periodLen || '–'}</td><td>${c.fhrCd ?? '–'}</td><td>${c.postCd ? `day ${c.postCd}` : '–'}</td><td>${c.highPhase ?? '–'}</td></tr>`;
      h += `</tbody></table></div></section>`;
    }
    const days = daysMap();
    const t = todayKey();
    const agg = {};
    for (const [p] of PHASES) agg[p] = { n: 0, sym: {}, sc: { mood: [], energy: [], libido: [] } };
    for (const c of A.cycles) {
      for (let n = E.dayNum(c.start); n <= E.dayNum(c.asOf) && n <= E.dayNum(t); n++) {
        const k = E.fromNum(n), r = days[k];
        if (!r) continue;
        const p = E.insightPhase(c, k);
        if (!p || !agg[p]) continue;
        const logged = (r.symptoms && r.symptoms.length) || SCALES.some(([s]) => r[s]);
        if (!logged) continue;
        agg[p].n++;
        for (const s of r.symptoms || []) agg[p].sym[s] = (agg[p].sym[s] || 0) + 1;
        for (const [s] of SCALES) if (r[s]) agg[p].sc[s].push(r[s]);
      }
    }
    const anyScale = PHASES.some(([p]) => SCALES.some(([s]) => agg[p].sc[s].length));
    h += `<section class="glass"><h3 style="margin-top:0">How you feel by phase</h3>`;
    if (!anyScale) h += `<p class="muted">Rate mood, energy and libido on a few days each cycle and the averages show here. Phases come from your mucus peak (or temperature rise) once a cycle has one.</p>`;
    else for (const [s, label] of SCALES) {
      h += `<p style="margin:14px 0 6px;font-weight:700">${label}</p><div class="bars">`;
      for (const [p, pl] of PHASES) {
        const a = agg[p].sc[s];
        const m = a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
        h += `<div class="bar"><span>${pl}</span><span class="track"><i style="width:${m ? (m / 5) * 100 : 0}%"></i></span><span class="num">${m ? m.toFixed(1) : '–'}</span></div>`;
      }
      h += `</div>`;
    }
    const symRows = SYMPTOMS.filter(([id]) => PHASES.some(([p]) => agg[p].sym[id]));
    if (symRows.length) {
      h += `<h3>Symptoms by phase</h3><p class="muted small">Share of logged days in each phase.</p><div class="table-wrap"><table class="data"><thead><tr><th>Symptom</th>${PHASES.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>`;
      for (const [id, label] of symRows) h += `<tr><td>${label}</td>${PHASES.map(([p]) => `<td>${agg[p].n ? Math.round(100 * (agg[p].sym[id] || 0) / agg[p].n) + '%' : '–'}</td>`).join('')}</tr>`;
      h += `</tbody></table></div>`;
    }
    h += `<p class="cite" style="margin-top:10px">Fertile window: the estimated ovulation day and the five days before it (Wilcox, Weinberg and Baird 1995, NEJM 333:1517). Estimated ovulation: the mucus peak day, otherwise the day before the first higher reading.</p></section>`;
    h += `<section class="glass"><h3 style="margin-top:0">What the research says</h3><ul class="note-list">
      <li>Only 13% of women in a 612,613-cycle dataset had 28-day cycles. Mean cycle 29.3 days, follicular phase 16.9 days, luteal phase 12.4 days (95% range 7 to 17). <span class="cite">Bull et al. 2019, npj Digital Medicine 2:83.</span></li>
      <li>Conception followed intercourse only in the six days ending on ovulation day; the chance per act ran from about 10% five days before to 33% on the day. <span class="cite">Wilcox et al. 1995, NEJM 333:1517.</span></li>
      <li>The fertile window can fall anywhere from day 6 to day 21, even in regular cycles. <span class="cite">Wilcox et al. 2000, BMJ 321:1259.</span></li>
      <li>Sexual desire peaked mid-cycle and fell into the luteal phase, tracking rising progesterone. <span class="cite">Roney and Simmons 2013, Hormones and Behavior 63:636.</span></li>
      <li>Exercise performance may dip by a trivial amount in the early follicular phase; the authors advise an individual approach. <span class="cite">McNulty et al. 2020, Sports Medicine 50:1813.</span></li>
      <li>A luteal phase of 10 days or fewer is the classic clinical definition of luteal phase deficiency. <span class="cite">ASRM Practice Committee 2021, Fertil Steril 115:1416.</span></li></ul></section>`;
    return h;
  }

  function viewSettings(A) {
    const s = S();
    const p = prof();
    const known = A.stats.lengths.length;
    let h = `<section class="glass set"><h2>About this chart</h2>
      <label class="f" for="setName">Name shown on Today</label><input class="txt" id="setName" data-f="name" value="${esc(s.name)}" autocomplete="off">
      <label class="f">Mode</label><div class="seg" role="group" aria-label="Mode">
        <button type="button" data-act="mode" data-v="avoid" aria-pressed="${s.mode === 'avoid'}">Avoid pregnancy</button>
        <button type="button" data-act="mode" data-v="aware" aria-pressed="${s.mode === 'aware'}">Awareness only</button></div>
      <p class="muted small" style="margin-top:8px">Both modes run the same rules. Avoid pregnancy labels each day fertile or infertile; awareness only names the phase.</p></section>`;

    h += `<section class="glass set"><h2>Diet</h2><div class="seg" role="group" aria-label="Diet">${N.DIETS.map(([id, l]) => `<button type="button" data-act="diet" data-v="${id}" aria-pressed="${s.diet === id}">${l}</button>`).join('')}</div>`;
    if (s.diet === 'vegetarian') h += `<label class="check"><input type="checkbox" data-f="eggs" ${p.eggs ? 'checked' : ''}><span>Eats eggs</span></label><label class="check"><input type="checkbox" data-f="dairy" ${p.dairy ? 'checked' : ''}><span>Eats dairy</span></label>`;
    h += `<p class="muted small" style="margin-top:8px">Sets the food lists, daily targets and food-group labels in Nourish.</p></section>`;

    const list = supps();
    h += `<section class="glass set"><h2>Her supplements</h2>`;
    if (list.length) h += list.map(x => `<div class="supp-row"><span>${esc(x.name)}${x.dose ? ` <span class="muted small">${esc(x.dose)}</span>` : ''}</span><button type="button" class="btn ghost sm" data-act="del-supp" data-v="${esc(x.id)}">Remove</button></div>`).join('');
    else h += `<p class="muted">None yet. Each one added here shows as a tick on Today and in Nourish.</p>`;
    h += `<label class="f" for="suppName">Name</label><input class="txt" id="suppName" autocomplete="off" placeholder="Magnesium">
      <label class="f" for="suppDose">Dose (optional)</label><input class="txt" id="suppDose" autocomplete="off" placeholder="300 mg">
      <div class="btns"><button type="button" class="btn" data-act="add-supp">Add supplement</button></div>
      <p class="muted small" style="margin-top:10px">A page on GitHub cannot send phone notifications without a push server, so Today shows how many she has ticked instead.</p></section>`;

    h += `<section class="glass set"><h2>Past periods</h2><p class="muted">First days of periods before you started here. ${plural(known, 'cycle length')} known so far.</p>`;
    const hist = (s.history || []).slice().sort().reverse();
    if (hist.length) h += hist.map(k => `<div class="supp-row"><span>${esc(fmt(k, { day: 'numeric', month: 'short', year: 'numeric' }))}</span><button type="button" class="btn ghost sm" data-act="del-hist" data-k="${k}" aria-label="Remove ${esc(fmtLong(k))}">Remove</button></div>`).join('');
    h += `<div class="row" style="margin-top:10px"><label class="sr" for="histDate">Past period start</label><input type="date" id="histDate" max="${todayKey()}"><button type="button" class="btn" data-act="add-hist">Add date</button></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" data-f="minus20" ${s.minus20 ? 'checked' : ''} ${known >= 12 ? '' : 'disabled'}><span>Use the minus-20 rule<br><span class="muted small">Shortest of the last 12 cycles minus 20 marks the last early infertile day, in place of the 5-day rule, until 12 charted cycles allow minus-8. Needs 12 cycle lengths${known >= 12 ? '' : `; ${12 - known} more to go`}.</span></span></label></section>`;

    h += `<section class="glass set"><h2>Hormonal contraception</h2>
      <label class="check"><input type="checkbox" data-f="postPill" ${s.postPill ? 'checked' : ''}><span>Stopped the pill, implant, injection or hormonal IUD recently<br><span class="muted small">Adds the NFPTA post-pill cautions: no early infertile days for three cycles, and in the first cycle one extra higher reading and peak plus 4.</span></span></label>
      ${s.postPill ? `<label class="f" for="ppFrom">First period after stopping</label><input type="date" id="ppFrom" data-f="postPillFrom" value="${esc(s.postPillFrom || '')}">` : ''}</section>`;

    h += `<section class="glass set"><h2>Measuring well</h2><ul class="note-list">
      <li>Use a basal thermometer that reads to two decimals. The Welcare Digital Ovulation Thermometer (WDT-OV100) sells at Chemist Warehouse, Woolworths and Amcal; online chemists list it from about $6 to $11.</li>
      <li>Take it on waking, before getting up, talking or drinking. Mayo Clinic advises at least three hours of unbroken sleep; Sensiplan asks for at least an hour of rest after a broken night.</li>
      <li>Keep to one site all cycle: mouth, vagina or rectum. Sensiplan measures for three minutes.</li>
      <li>After a night shift, take it after the main sleep and tick "Night shift or day sleep". On a roster with a few nights a week, Natural Cycles advises leaving those readings out.</li>
      <li>Check mucus through the day, by sensation and by sight, and log the most fertile sign.</li></ul></section>`;

    h += `<section class="glass set"><h2>GitHub sync</h2><p class="muted">Data saves to one JSON file in your private repo. Each phone needs these details once.</p>
      <label class="f" for="ghOwner">GitHub username</label><input class="txt" id="ghOwner" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(cfg.owner)}">
      <label class="f" for="ghRepo">Private data repo</label><input class="txt" id="ghRepo" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(cfg.repo)}">
      <label class="f" for="ghPath">File path</label><input class="txt" id="ghPath" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(cfg.path)}">
      <label class="f" for="ghToken">Access token</label><input class="txt" type="password" id="ghToken" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(cfg.token)}" placeholder="github_pat_…">
      <div class="btns"><button type="button" class="btn" data-act="save-gh">Save and sync</button></div>
      ${syncErr && syncErr !== 'offline' ? `<p class="err" role="alert">${esc(syncErr)}</p>` : ''}
      <h3>Second phone</h3>`;
    if (connected()) h += `<p>Copy a setup code here and paste it on the other phone. It holds the token, so delete the message once it's used.</p><div class="btns"><button type="button" class="btn ghost" data-act="copy-code">Copy setup code</button></div>`;
    h += `<label class="f" for="pasteCode">Paste a setup code</label><input class="txt" id="pasteCode" autocapitalize="off" autocomplete="off" spellcheck="false"><div class="btns"><button type="button" class="btn ghost" data-act="paste-code">Use code</button></div></section>`;

    h += `<section class="glass set"><h2>Backup</h2><p class="muted">GitHub keeps every saved version. You can also keep a file yourself.</p>
      <div class="btns"><button type="button" class="btn ghost" data-act="export">Download backup</button><button type="button" class="btn ghost" data-act="import">Restore from file</button></div>
      <input type="file" id="importFile" accept="application/json,.json" hidden></section>`;

    h += `<section class="glass set"><h2>Display</h2><div class="seg" role="group" aria-label="Theme">${[['auto', 'Match phone'], ['dark', 'Twilight'], ['light', 'Dawn']].map(([v, l]) => `<button type="button" data-act="theme" data-v="${v}" aria-pressed="${ui.theme === v}">${l}</button>`).join('')}</div></section>`;

    h += `<section class="glass set"><h2>How the rules work</h2>
      <details><summary>Temperature rise</summary><p>The coverline sits at the highest of the six readings before the first higher reading. Three readings in a row must sit above it, the third at least 0.20 °C above. If the third falls short, a fourth reading above the line closes it (exception 1). If the second or third drops to the line or below, it is not counted and the fourth must reach 0.20 °C above (exception 2). The two exceptions never combine. Readings round to the nearest 0.05 °C.</p></details>
      <details><summary>Mucus peak</summary><p>The peak is the last day of the best quality seen this cycle (S+, or S or f if nothing better appears). Three following days of lower quality confirm it on the evening of the third. A return to peak quality restarts the count.</p></details>
      <details><summary>Infertile after ovulation</summary><p>From the evening of whichever confirmation comes later, temperature or mucus, until the next period.</p></details>
      <details><summary>Infertile early in the cycle</summary><p>Only when the previous cycle showed a temperature rise. Days 1 to 5 (5-day rule), or the earliest first higher reading minus 8 once 12 cycles exist, applied sooner if it gives fewer days. The early infertile time ends the first day you feel moist or see mucus. The first cycle here counts as fertile from day 1.</p></details>
      <details><summary>Extra safeguards in this app</summary><ul><li>A rise that falls back to the coverline before the mucus confirms is discarded, and the search starts again.</li><li>A bracketed reading on or below the coverline still counts as a fall.</li><li>A past day with no bleeding and no mucus entry ends the early infertile time.</li><li>A missing mucus entry in the three days after the peak stops the count until you add it.</li></ul></details>
      <details><summary>Effectiveness</summary><p>In a German cohort of 900 women and 17,638 cycles taught the method in small groups, 0.43 per 100 women became pregnant over 13 cycles when couples abstained in the fertile time, 1.8 overall, and 7.5 when they had unprotected sex in the fertile time. <span class="cite">Frank-Herrmann et al. 2007, Human Reproduction 22:1310.</span></p></details>
      <details><summary>Sources</summary><ul class="small"><li>Sensiplan rule summaries: trackle.info, ovyapp.com, ovolution.rocks, German Wikipedia "Symptothermale Methode".</li><li>Post-pill cautions: NFPTA (UK) Rules Book for Natural Family Planning Teachers.</li><li>Pregnancy sign after 18 high readings: Weschler, Taking Charge of Your Fertility (tcoyf.com).</li><li>Nutrition sources sit beside each item in Nourish.</li><li>Full method notes: METHOD.md and NUTRITION.md in the app's GitHub repo.</li></ul></details></section>`;

    h += `<section class="glass set"><h2>This phone</h2><p class="muted">Removes the token and the local copy. Synced data stays on GitHub.</p><div class="btns"><button type="button" class="btn danger" data-act="reset">Remove from this phone</button></div></section>`;
    return h;
  }

  // ---------------------------------------------------------------- render
  let pending = false;
  function renderSoon() { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; render(); }); }
  function applyTheme() {
    if (ui.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = ui.theme;
  }
  function render() {
    applyTheme();
    const A = analysis();
    const main = $('#main');
    const y = window.scrollY;
    const focusId = document.activeElement && document.activeElement.id;
    const views = { today: viewToday, calendar: viewCalendar, chart: viewChart, nourish: viewNourish, patterns: viewPatterns, settings: viewSettings };
    main.innerHTML = (views[ui.tab] || viewToday)(A);
    for (const b of document.querySelectorAll('nav.tabs button, .gear')) b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false');
    if (ui.tab === 'chart') { const w = $('.chart-wrap'); if (w) w.scrollLeft = Math.max(0, 44 + Number(w.dataset.focus || 0) * 26 - w.clientWidth * 0.75); }
    window.scrollTo(0, y);
    if (focusId) { const f = document.getElementById(focusId); if (f && f.tagName !== 'INPUT') f.focus({ preventScroll: true }); }
    paintSync();
    store(LS.ui, ui);
  }

  // ---------------------------------------------------------------- events
  function editorDate(el) { const ed = el.closest('[data-date]'); return ed ? ed.dataset.date : null; }
  function maybeAutoStart(k, flow) {
    // Mark a new cycle when bleeding starts at least 15 days after the last start (Natural Cycles
    // uses the same 15-day floor) and the day before had no bleeding. The checkbox can undo it.
    if (E.FLOW[flow] < E.FLOW.light) return false;
    const A = analysis();
    const prev = dayRec(E.addDays(k, -1));
    if (prev && E.FLOW[prev.flow] >= E.FLOW.light) return false;
    const starts = A.cycles.map(c => c.start).filter(s => E.dayNum(s) <= E.dayNum(k));
    const last = starts[starts.length - 1];
    if (last && E.between(last, k) < 15) return false;
    const after = A.cycles.find(c => E.dayNum(c.start) > E.dayNum(k));
    if (after && E.between(k, after.start) < 15) return false;
    return true;
  }
  const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  document.addEventListener('toggle', e => {
    const d = e.target;
    if (d && d.dataset && d.dataset.sec) { ui.open[d.dataset.sec] = d.open; store(LS.ui, ui); }
  }, true);

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, v = b.dataset.v;
    const k = editorDate(b);
    switch (act) {
      case 'tab': ui.tab = b.dataset.tab; render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true }); break;
      case 'sync-now': if (connected()) sync(); else { ui.tab = 'settings'; render(); } break;
      case 'first-start': {
        const d = $('#firstStart').value;
        if (!E.isKey(d)) { toast('Pick a date first.'); break; }
        setDay(d, { start: true });
        toast(`Cycle started ${fmtShort(d)}. Log the bleeding on that day too.`);
        break;
      }
      case 'dist': {
        const r = dayRec(k) || {};
        const set = new Set(r.disturb || []);
        if (set.has(v)) set.delete(v); else set.add(v);
        const patch = { disturb: [...set] };
        if (!set.size) patch.exclude = false;
        else if (!r.disturb || !r.disturb.length) patch.exclude = true;
        setDay(k, patch);
        break;
      }
      case 'flow': {
        const patch = { flow: v === 'none' ? null : v };
        const r = dayRec(k) || {};
        if (!r.start && maybeAutoStart(k, v)) { patch.start = true; toast('Marked as the first day of a new period.'); }
        setDay(k, patch);
        break;
      }
      case 'mucus': { const r = dayRec(k) || {}; setDay(k, { mucus: r.mucus === v ? null : v }); break; }
      case 'sym': {
        const r = dayRec(k) || {};
        const set = new Set(r.symptoms || []);
        if (set.has(v)) set.delete(v); else set.add(v);
        setDay(k, { symptoms: [...set] });
        break;
      }
      case 'scale': { const r = dayRec(k) || {}; const n = Number(v); setDay(k, { [b.dataset.s]: r[b.dataset.s] === n ? null : n }); break; }
      case 'serve': {
        const r = dayRec(k) || {};
        const food = Object.assign({}, r.food || {});
        const nv = Math.max(0, Math.min(20, Number(food[b.dataset.g] || 0) + Number(v)));
        if (nv) food[b.dataset.g] = nv; else delete food[b.dataset.g];
        setDay(k, { food: Object.keys(food).length ? food : null });
        break;
      }
      case 'tick': case 'took': {
        const f = act === 'tick' ? 'ticks' : 'supps';
        const r = dayRec(k) || {};
        const set = new Set(r[f] || []);
        if (set.has(v)) set.delete(v); else set.add(v);
        setDay(k, { [f]: [...set] });
        break;
      }
      case 'diet': setSettings({ diet: v }); break;
      case 'add-supp': {
        const name = $('#suppName').value.trim();
        if (!name) { toast('Give the supplement a name.'); break; }
        setSettings({ supplements: supps().concat({ id: newId(), name, dose: $('#suppDose').value.trim() }) });
        toast(`Added ${name}.`);
        break;
      }
      case 'add-ev': {
        const x = N.SUPPS.find(s => s.id === v);
        if (!x || supps().some(m => m.id === `ev-${x.id}`)) break;
        setSettings({ supplements: supps().concat({ id: `ev-${x.id}`, name: x.name, dose: '' }) });
        toast(`Added ${x.name}. Set her dose in Settings if you like.`);
        break;
      }
      case 'del-supp': setSettings({ supplements: supps().filter(x => x.id !== v) }); break;
      case 'clear-day': if (confirm(`Clear everything logged on ${fmtLong(k)}?`)) put({ id: `day:${k}`, t: 'day', date: k, del: true }); break;
      case 'cal-prev': case 'cal-next': {
        const [Y, M] = ui.calMonth.split('-').map(Number);
        const d = new Date(Y, M - 1 + (act === 'cal-next' ? 1 : -1), 1);
        ui.calMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
        render(); break;
      }
      case 'cal-day': ui.calSel = b.dataset.k; render(); { const ed = $('.sheet'); if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break;
      case 'chart-prev': ui.chartIdx = Math.max(0, (ui.chartIdx ?? analysis().cycles.length - 1) - 1); render(); break;
      case 'chart-next': { const n = analysis().cycles.length; ui.chartIdx = Math.min(n - 1, (ui.chartIdx ?? n - 1) + 1); render(); break; }
      case 'mode': setSettings({ mode: v }); break;
      case 'theme': ui.theme = v; render(); break;
      case 'add-hist': {
        const d = $('#histDate').value;
        if (!E.isKey(d)) { toast('Pick a date first.'); break; }
        const s = S();
        if ((s.history || []).includes(d)) { toast('That date is already in the list.'); break; }
        const firstApp = analysis().cycles[0];
        if (firstApp && E.dayNum(d) >= E.dayNum(firstApp.start)) { toast('Log that one on the Calendar instead: it falls inside your charted cycles.'); break; }
        setSettings({ history: (s.history || []).concat(d).sort() });
        toast(`Added ${fmtShort(d)}.`);
        break;
      }
      case 'del-hist': setSettings({ history: (S().history || []).filter(x => x !== b.dataset.k) }); break;
      case 'save-gh': {
        cfg = Object.assign({}, cfg, { owner: $('#ghOwner').value.trim(), repo: $('#ghRepo').value.trim(), path: ($('#ghPath').value.trim() || 'cycle.json').replace(/^\/+/, ''), token: $('#ghToken').value.trim() });
        store(LS.cfg, cfg);
        lastSync = 0; store(LS.last, 0);
        await sync(); render();
        if (!syncErr) toast('Connected and synced.');
        break;
      }
      case 'copy-code': {
        const code = 'SEL1.' + btoa(JSON.stringify({ o: cfg.owner, r: cfg.repo, p: cfg.path, t: cfg.token })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        try { await navigator.clipboard.writeText(code); toast('Setup code copied.'); }
        catch { prompt('Copy this setup code:', code); }
        break;
      }
      case 'paste-code': {
        const raw = $('#pasteCode').value.trim();
        try {
          if (!raw.startsWith('SEL1.')) throw new Error();
          let b64 = raw.slice(5).replace(/-/g, '+').replace(/_/g, '/');
          while (b64.length % 4) b64 += '=';
          const j = JSON.parse(atob(b64));
          if (!j.o || !j.r || !j.t) throw new Error();
          cfg = { owner: j.o, repo: j.r, path: j.p || 'cycle.json', token: j.t };
          store(LS.cfg, cfg);
          await sync(); render();
          toast(syncErr ? 'Code saved, but sync failed. See Settings.' : 'Connected and synced.');
        } catch { toast("That doesn't look like a Selene setup code."); }
        break;
      }
      case 'export': {
        const blob = new Blob([JSON.stringify(doc, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = `selene-backup-${todayKey()}.json`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        break;
      }
      case 'import': $('#importFile').click(); break;
      case 'reset':
        if (confirm('Remove the token and the local copy from this phone? Synced data stays on GitHub.')) {
          for (const key of Object.values(LS)) localStorage.removeItem(key);
          location.reload();
        }
        break;
    }
  });

  document.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'importFile') {
      const f = el.files && el.files[0];
      if (!f) return;
      f.text().then(txt => {
        const j = JSON.parse(txt);
        if (!j || j.app !== 'selene' || typeof j.recs !== 'object') throw new Error();
        doc = merge(doc, j); changed();
        toast('Backup merged in.');
      }).catch(() => toast("That file isn't a Selene backup."));
      return;
    }
    const f = el.dataset.f;
    if (!f) return;
    const k = editorDate(el);
    switch (f) {
      case 'temp': {
        const raw = el.value.trim().replace(',', '.');
        if (!raw) { delete tempErr[k]; setDay(k, { temp: null }); break; }
        const t = Number(raw);
        if (!isFinite(t) || t < 34 || t > 40) { tempErr[k] = 'Enter the reading in °C, for example 36.45.'; render(); break; }
        delete tempErr[k];
        const r = dayRec(k) || {};
        setDay(k, { temp: Math.round(t * 100) / 100, time: r.time || (k === todayKey() ? nowHM() : null) });
        break;
      }
      case 'time': setDay(k, { time: el.value || null }, true); break;
      case 'exclude': setDay(k, { exclude: el.checked }); break;
      case 'start': setDay(k, { start: el.checked }); break;
      case 'note': setDay(k, { note: el.value.trim() || null }, true); break;
      case 'name': setSettings({ name: el.value.trim() }); break;
      case 'minus20': setSettings({ minus20: el.checked }); break;
      case 'postPill': setSettings({ postPill: el.checked }); break;
      case 'postPillFrom': setSettings({ postPillFrom: el.value || null }); break;
      case 'eggs': setSettings({ eggs: el.checked }); break;
      case 'dairy': setSettings({ dairy: el.checked }); break;
    }
  });

  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.f === 'temp') e.target.blur(); });
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { render(); if (connected()) sync(); } });
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (ui.theme === 'auto') render(); });
  setInterval(paintSync, 30000);

  render();
  if (connected()) sync();
})();
