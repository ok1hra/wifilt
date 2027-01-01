'use strict';
/**
 * swr.js — SWR over the current band, in a floating palette (every page's menu)
 *
 * The firmware keys the radio and reads its SWR meter (swr_sweep.h, /swr); it
 * also ends the run by itself when this page stops asking. Here is only which
 * frequencies to measure and the chart: a coarse pass over the band, then finer
 * ones where the SWR is under the limit, around its minimum and at the edges
 * where it crosses the limit.
 *
 * Loaded by the first click on SWR in the menu, and opens itself then.
 */
(function (root, factory) {
  const core = factory();
  if (typeof module === 'object' && module.exports) { module.exports = core; return; }
  if (root.SwrPalette) return;                       // a double click loaded it twice
  root.SwrPalette = palette(core);
  root.SwrPalette.toggle();

  function palette(C) {
    const KEY = 'wifilt-swr', LAN = document.querySelector('.subtabs') ? 'radio=lan' : '';
    const TEXT = {
      unsupported: 'Needs a radio with full CAT (ICOM LAN or CI-V). A TrxNet radio can only be tuned.',
      offline: 'The radio is not connected.', busy: 'A measurement is already running.', tx: 'The radio is transmitting.',
      link: 'A data link is up.', pa: 'Switch the amplifier to STANDBY first.', band: 'The radio is outside the ham bands.',
      stop: 'Stopped.', page: 'Stopped: this page fell silent.', cat: 'The radio did not answer the settings.',
      setup: 'The radio did not confirm the reduced power, nothing was measured.',
      nopower: 'No output power. Is TX inhibited, or the power too low to measure?',
      restore: 'CHECK THE RADIO: frequency, mode, power or tuner may not be restored.',
      gone: 'The run ended.', net: 'The interface does not answer.'
    };
    const CSS = `.swr{position:fixed;z-index:95;width:min(620px,calc(100vw - 8px));background:var(--sunken);border:1px solid var(--blue-line);box-shadow:0 6px 22px #000b;color:var(--text);font:12px/1.35 system-ui,sans-serif}
.swr[hidden]{display:none}.swr-hd{display:flex;gap:var(--s3);align-items:center;padding:var(--s1) var(--s1) var(--s1) var(--s3);background:var(--blue-bg);cursor:move;user-select:none;touch-action:none}
.swr-hd span{flex:1;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.swr button,.swr select{font:inherit;min-height:0;padding:var(--s1) var(--s3);margin:0;width:auto;background:var(--blue-bg);color:var(--text);border:1px solid var(--blue-line);border-radius:var(--r-sm);cursor:pointer}
.swr button:disabled{opacity:.45;cursor:default}.swr .on{background:var(--red-solid);border-color:var(--red)}
.swr-bar{display:flex;flex-wrap:wrap;gap:var(--s3);align-items:center;padding:var(--s3) var(--s3)}.swr-bar label{color:var(--muted)}.swr-msg{flex:1 1 200px;min-width:0}
.swr svg{display:block;width:100%;height:auto;touch-action:pan-y}.swr text{font:11px system-ui,sans-serif;fill:#93a9bc}.swr .x{fill:#fff;font-weight:700}`;
    let el, st = {}, view = null, run = null, timer = 0, note = '';
    try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* first use */ }
    st.res = st.res || {};
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private window */ } };
    const $ = s => el.querySelector(s);

    async function api(body, query) {
      const r = await fetch('/swr?' + [LAN, query].filter(Boolean).join('&'), body
        ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {cache: 'no-store'});
      return r.json();
    }

    // ── a run ───────────────────────────────────────────────────────────────
    async function start() {
      const band = view && C.bandOf(view.hz, st.region);
      if (run || !band) return;
      const pct = $('select').value;
      note = ''; st.pct = pct;
      run = {band, pct, key: view.radio + '|' + band.name, pts: new Map(), batch: 0, plan: C.next([], band), id: 0};
      render();
      const r = await api({op: 'start', pct, points: run.plan.join()}).catch(() => ({error: 'net'}));
      if (r.error) { note = r.error; run = null; } else { run.id = r.id; run.batch = r.batch; }
      poll();
    }
    async function step(s) {                          // what the running measurement says
      if (s.id !== run.id) { note = 'gone'; run = null; return; }
      if (s.batch === run.batch) for (const p of s.pts) run.pts.set(p[0], p);
      if (s.state === 'hold' && s.batch === run.batch && s.pts.length >= s.count) {
        const plan = C.next([...run.pts.values()], run.band);
        const r = await api(plan.length ? {op: 'more', id: String(run.id), points: plan.join()} : {op: 'stop', done: '1'});
        if (plan.length && r.ok) { run.batch = r.batch; run.plan = plan; }
      } else if (s.state === 'idle') {
        note = s.error;
        const pts = C.good([...run.pts.values()]);
        if (pts.length > 1) { st.res[run.key] = {at: Date.now(), pct: run.pct, pts: pts.map(p => [p[0], p[1]])}; save(); }
        run = null;
      }
    }
    async function poll() {
      clearTimeout(timer);
      if (el.hidden && !run) return;
      try {
        view = await api(null, run && run.id ? 'id=' + run.id : '');
        if (run && run.id) await step(view);
        if (note === 'net') note = '';
      } catch (e) { note = 'net'; }
      render();
      clearTimeout(timer);
      timer = setTimeout(poll, run ? 350 : 1500);
    }
    function stop() { api({op: 'stop'}).catch(() => {}); }

    // ── drawing ─────────────────────────────────────────────────────────────
    function render() {
      const band = run ? run.band : view && C.bandOf(view.hz, st.region), last = !run && view && band && st.res[view.radio + '|' + band.name];
      const pts = run ? C.good([...run.pts.values()]) : last ? last.pts : [], sum = C.summary(pts);
      const why = note || (view && (view.why || (band ? '' : 'band'))) || '';
      const b = $('.go');
      b.textContent = run ? 'STOP' : 'Measure SWR';
      b.classList.toggle('on', !!run);
      b.disabled = !run && (!view || !!view.why || !band);
      $('select').disabled = !!run;
      $('.swr-hd span').textContent = view && view.slot ? 'TRX' + view.slot + ' ' + view.radio + (band ? ' · ' + band.name : '') : '';
      const ended = last && ' · ' + last.pct + ' %, ' + new Date(last.at).toLocaleString([], {dateStyle: 'short', timeStyle: 'short'});
      $('.swr-msg').textContent = run ? (view && view.state === 'restore' ? 'Restoring the radio…' : 'TRANSMITTING · ' + run.pts.size + ' points')
        : (why ? (TEXT[why] || why) + ' ' : '') + (sum ? sum.text + (ended || '') : why ? '' : 'Transmits a carrier across the whole band.');
      $('.plot').innerHTML = band ? C.chart(pts, band, run ? 0 : view.hz) : '';
    }
    function hover(e) {
      const svg = $('svg'), g = svg && svg.querySelector('.tip'), dots = svg ? [...svg.querySelectorAll('[data-t]')] : [];
      if (!g || !dots.length) return;
      const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) * C.W / box.width;
      const d = dots.reduce((a, c) => Math.abs(c.dataset.x - x) < Math.abs(a.dataset.x - x) ? c : a), t = g.querySelector('text');
      g.removeAttribute('visibility');
      g.querySelector('line').setAttribute('x1', d.dataset.x); g.querySelector('line').setAttribute('x2', d.dataset.x);
      t.textContent = d.dataset.t; t.setAttribute('x', Math.max(90, Math.min(C.W - 70, d.dataset.x)));
    }

    // ── the palette ─────────────────────────────────────────────────────────
    function place() {
      const x = st.x == null ? innerWidth - el.offsetWidth - 8 : st.x, y = st.y == null ? 48 : st.y;
      el.style.left = Math.max(0, Math.min(x, innerWidth - 80)) + 'px';
      el.style.top = Math.max(0, Math.min(y, innerHeight - 28)) + 'px';
    }
    function build() {
      const s = document.createElement('style'); s.textContent = CSS; document.head.append(s);
      el = document.createElement('div'); el.className = 'swr'; el.hidden = true;
      el.innerHTML = '<div class="swr-hd"><b>SWR</b><span></span><button type="button" class="cl" title="Close">&#10005;</button></div>' +
        '<div class="swr-bar"><button type="button" class="go"></button><label title="ICOM asks for 30 W or more for an exact reading; IC-705: any">Power <select>' +
        [10, 20, 30].map(p => '<option value="' + p + '">' + p + ' %</option>').join('') + '</select></label><div class="swr-msg" role="status"></div></div><div class="plot"></div>';
      document.body.append(el);
      $('select').value = st.pct || '10';
      // QRPlog: the caret stays in Call
      el.addEventListener('mousedown', e => { if (!e.target.closest('select')) e.preventDefault(); });
      $('.cl').onclick = toggle;
      $('.go').onclick = () => run ? stop() : start();
      $('.plot').addEventListener('pointermove', hover);
      const hd = $('.swr-hd'); let from = null;
      hd.onpointerdown = e => { if (e.target.closest('button')) return; from = [e.clientX - el.offsetLeft, e.clientY - el.offsetTop]; hd.setPointerCapture(e.pointerId); };
      hd.onpointermove = e => { if (from) { st.x = Math.max(0, e.clientX - from[0]); st.y = Math.max(0, e.clientY - from[1]); place(); } };
      hd.onpointerup = hd.onpointercancel = () => { if (from) { from = null; save(); } };
      addEventListener('resize', place);
      addEventListener('keydown', e => { if (e.key === 'Escape' && run) stop(); }, true);
      addEventListener('pagehide', () => { if (run) navigator.sendBeacon('/swr', '{"op":"stop"}'); });
      // the band edges of the operator's IARU region
      fetch('/dxcinfo').then(r => r.json()).then(i => { st.region = C.regionOf(i.locator); }).catch(() => {});
    }
    function toggle() {
      if (!el) build();
      if (!el.hidden && run) stop();                 // closing ends the transmission too
      el.hidden = !el.hidden;
      if (!el.hidden) { note = ''; render(); place(); poll(); }
    }
    return {toggle};
  }
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  const LIMIT = 150, W = 620, H = 260, L = 34, R = 12, T = 22, B = 44;     // SWR x100; the drawing
  // kHz, IARU Region 1; [2] and [3] = the other regions' upper edge where it differs
  const BANDS = [['160 m', 1810, 2000], ['80 m', 3500, 3800, 4000, 3900], ['60 m', 5351.5, 5366.5], ['40 m', 7000, 7200, 7300, 7200],
    ['30 m', 10100, 10150], ['20 m', 14000, 14350], ['17 m', 18068, 18168], ['15 m', 21000, 21450], ['12 m', 24890, 24990],
    ['10 m', 28000, 29700], ['6 m', 50000, 52000, 54000, 54000], ['4 m', 70000, 70500], ['2 m', 144000, 146000, 148000, 148000],
    ['70 cm', 430000, 440000], ['23 cm', 1240000, 1300000]];

  function regionOf(grid) {
    if (!/^[A-R]{2}[0-9]{2}/i.test(grid || '')) return 1;
    const lon = (grid.toUpperCase().charCodeAt(0) - 65) * 20 + Number(grid[2]) * 2 - 179;
    return lon < -30 ? 2 : lon > 60 ? 3 : 1;
  }
  function bandOf(hz, region) {
    for (const b of BANDS) {
      const hi = (region > 1 && b[region + 1]) || b[2];
      if (hz >= b[1] * 1000 && hz <= hi * 1000) return {name: b[0], lo: b[1] * 1000, hi: hi * 1000};
    }
    return null;
  }
  const good = pts => pts.filter(p => p[1] > 0).sort((a, b) => a[0] - b[0]);

  // The next batch: [] when the curve is known well enough. pts = [[hz, swr x100, po]],
  // swr 0 = nothing came out there (never asked for again).
  function next(pts, band) {
    const lo = band.lo + 1000, hi = band.hi - 1000, span = hi - lo, grid = span > 5e4 ? 1000 : 100;
    const round = hz => Math.round(hz / grid) * grid, had = new Set(pts.map(p => p[0]));
    if (!pts.length) return Array.from({length: 13}, (_, i) => i === 0 ? lo : i === 12 ? hi : round(lo + span * i / 12));
    const g = good(pts), out = [], low = Math.min(...g.map(p => p[1]));
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1], b = g[i], gap = b[0] - a[0];
      const under = Math.min(a[1], b[1]) < LIMIT, cross = under && Math.max(a[1], b[1]) >= LIMIT;
      const want = cross ? span / 180 : under || a[1] === low || b[1] === low ? span / 40 : span / 11;
      const mid = round((a[0] + b[0]) / 2);
      if (gap > want && mid > a[0] && mid < b[0] && !had.has(mid)) out.push(mid);
    }
    return out.slice(0, 48);
  }
  // where the curve passes the limit, by a straight line between two readings
  function crossings(g) {
    const out = [];
    for (let i = 1; i < g.length; i++) {
      const [a, b] = [g[i - 1], g[i]];
      if ((a[1] < LIMIT) !== (b[1] < LIMIT)) out.push(a[0] + (b[0] - a[0]) * (LIMIT - a[1]) / (b[1] - a[1]));
    }
    return out;
  }
  const khz = hz => (hz / 1000).toFixed(hz % 1000 ? 1 : 0).replace(/\.0$/, '');
  const swr = v => v >= 999 ? '>9.9' : (v / 100).toFixed(2);
  function summary(g) {
    if (!g.length) return null;
    const m = g.reduce((a, p) => p[1] < a[1] ? p : a), edges = crossings(g).map(Math.round);
    if (g[0][1] < LIMIT) edges.unshift(g[0][0]);
    if (g[g.length - 1][1] < LIMIT) edges.push(g[g.length - 1][0]);
    const parts = [];
    for (let i = 0; i + 1 < edges.length; i += 2) parts.push(Math.round(edges[i] / 1000) + '–' + Math.round(edges[i + 1] / 1000));
    return {min: m, text: 'Min ' + swr(m[1]) + ' at ' + khz(m[0]) + ' kHz · ' + (parts.length ? 'under 1.5: ' + parts.join(', ') + ' kHz' : 'over 1.5 everywhere')};
  }

  function chart(g, band, vfo) {
    const max = Math.max(300, Math.min(600, Math.ceil(Math.max(0, ...g.map(p => p[1])) / 100) * 100));
    const X = hz => L + (hz - band.lo) / (band.hi - band.lo) * (W - L - R), Y = v => T + (max - Math.min(v, max)) / (max - 100) * (H - T - B);
    const f = n => n.toFixed(1), y0 = H - B, yl = Y(LIMIT), edge = crossings(g);
    let s = '';
    for (let v = 100; v <= max; v += 100) s += `<path d="M${L} ${f(Y(v))}H${W - R}" stroke="#22364a"/><text x="${L - 6}" y="${f(Y(v) + 4)}" text-anchor="end">${v / 100}</text>`;
    s += `<text x="${L - 6}" y="${f(yl + 4)}" text-anchor="end" class="x">1.5</text>`;
    // the curve, cut at the limit: under it green, over it orange and filled
    const cut = [];
    g.forEach((p, i) => {
      if (i && (g[i - 1][1] < LIMIT) !== (p[1] < LIMIT)) cut.push([edge[cut.filter(c => c[2]).length], LIMIT, 1]);
      cut.push(p.slice(0, 2));
    });
    for (let i = 1; i < cut.length; i++) {
      const a = cut[i - 1], b = cut[i], over = Math.max(a[1], b[1]) > LIMIT, xy = p => f(X(p[0])) + ' ' + f(Y(p[1]));
      if (over) s += `<path class="over" d="M${f(X(a[0]))} ${f(yl)}L${xy(a)}L${xy(b)}L${f(X(b[0]))} ${f(yl)}Z" fill="#ec835a" fill-opacity=".28"/>`;
      s += `<path d="M${xy(a)}L${xy(b)}" stroke="${over ? '#ec835a' : '#0ca30c'}" stroke-width="2" stroke-linecap="round"/>`;
    }
    s += `<path d="M${L} ${f(yl)}H${W - R}" stroke="#fff" stroke-opacity=".6" stroke-dasharray="5 4"/>`;
    if (vfo) s += `<path d="M${f(X(vfo))} ${T}V${y0}" stroke="#6da7ec" stroke-opacity=".7"/><text x="${f(Math.max(L + 12, Math.min(W - R - 12, X(vfo))))}" y="${T - 8}" text-anchor="middle">VFO</text>`;
    for (const p of g) s += `<circle cx="${f(X(p[0]))}" cy="${f(Y(p[1]))}" r="2.5" fill="${p[1] > LIMIT ? '#ec835a' : '#0ca30c'}" stroke="#0d1520" data-x="${f(X(p[0]))}" data-t="${khz(p[0])} kHz · SWR ${swr(p[1])}"/>`;
    // the scale: the limit's frequencies first, in two rows, round ones where room is left
    const taken = [[], []], fit = (row, x, w) => taken[row].every(t => Math.abs(t[0] - x) > (t[1] + w) / 2 + 6) && taken[row].push([x, w]);
    const label = (hz, cls) => {
      const t = cls ? khz(Math.round(hz / 100) * 100) : khz(hz), w = t.length * (cls ? 7 : 6.4), x = Math.max(L + w / 2 - 14, Math.min(W - R - w / 2 + 8, X(hz)));
      const row = fit(0, x, w) ? 0 : cls && fit(1, x, w) ? 1 : -1;
      if (row < 0) return '';
      return `<text x="${f(x)}" y="${y0 + 17 + row * 15}" text-anchor="middle"${cls}>${t}</text>`;
    };
    for (const hz of edge) s += `<path d="M${f(X(hz))} ${f(yl)}V${y0 + 5}" stroke="#fff" stroke-dasharray="2 3"/>` + label(hz, ' class="x"');
    s += label(band.lo, '') + label(band.hi, '');
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map(k => k * 1000).find(k => (band.hi - band.lo) / k <= 9);
    for (let hz = Math.ceil(band.lo / step) * step; hz <= band.hi; hz += step) s += `<path d="M${f(X(hz))} ${y0}v5" stroke="#4a6580"/>` + label(hz, '');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="SWR over ${band.name}"><path d="M${L} ${y0}H${W - R}" stroke="#4a6580"/><g fill="none">${s}</g>` +
      `<g class="tip" visibility="hidden"><line y1="${T}" y2="${y0}" stroke="#93a9bc"/><text class="x" y="${T + 10}" text-anchor="middle"></text></g></svg>`;
  }
  return {W, BANDS, regionOf, bandOf, good, next, crossings, summary, chart};
});
