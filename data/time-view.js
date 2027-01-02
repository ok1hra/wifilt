// What a long-wave time signal says, as pictures: the newest second against the
// shape it should have, the minute with its symbols and fields, PCSK225's frames.
// SPDX-License-Identifier: GPL-3.0-or-later
// From IonoSpotter's web/time-palette.js, (C) 2026 Dan Pech OK1HRA; here it is fed
// by time-dsp.js in the browser.
//
//   const view = TimeView.create({second, minute, fields, secondTitle, minuteTitle})
//   view.show(key); view.take(report); view.draw()
(function (root) {
  'use strict';

  // ---- colours: a canvas takes no CSS variables ------------------------------------
  // A field of the code has one colour in the minute, under it and on its tile.
  // None of them is red: that is the transmitter's.
  const INK = {min: '#3ddbd9', hour: '#78a9ff', day: '#4fd07a', wday: '#b5d86b', mon: '#f5bd4f', year: '#be95ff', dut: '#9ec3cf',
    flag: '#f4f4f4', par: '#b8b8b8', mark: '#979797', none: '#979797'};
  const css = {};
  const token = name => (css[name] = css[name] || getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888');
  const alpha = (hex, a) => hex.slice(0, 7) + Math.round(255 * Math.max(0, Math.min(1, a))).toString(16).padStart(2, '0');
  const MAP = {'--well': '--sunken', '--grid': '--line', '--text-2': '--muted', '--text-3': '--dim', '--time': '--accent', '--text-inverse': '--on-accent', '--text': '--text', '--s1': '--blue', '--s2': '--amber'};
  const SkTheme = {
    c: n => (n[0] === '#' ? n : token(MAP[n] || n)),
    a: (n, a) => alpha(SkTheme.c(n), a),
    font: (px, bold) => `${bold ? '600 ' : ''}${px}px ${token('--font-mono')}`,
  };
  const COLOR = INK;
  const two = n => String(n).padStart(2, '0');
  const fmt = n => String(n).replace(/\B(?=(\d{3})+$)/g, '\u202f');
  const escH = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const DAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const MON = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const bcd = (b, at, w) => w.reduce((v, k, i) => v + (b[at + i] === '1' ? k : 0), 0);
  const L = [1, 2, 4, 8, 10, 20, 40, 80], M = [80, 40, 20, 10, 8, 4, 2, 1];
  const lsb = (at, n) => (b) => bcd(b, at, L.slice(0, n)), msb = (at, n) => (b) => bcd(b, at, M.slice(8 - n));
  const ones = (b, from, to) => { let n = 0; for (let i = from; i <= to; i++) n += b[i] === '1'; return n; };
  const even = (from, to) => (b) => (ones(b, from, to) & 1 ? ['wrong', 0] : ['right', 1]);
  const onoff = (at, yes, no) => (b) => (b[at] === '1' ? yes : no);
  const p2 = (f) => (b) => two(f(b));
  const FROM21 = [                                   // DCF77's and ALS162's time
    [20, 20, 'mark', 'start', 'always 1: the time begins', onoff(20, '1', ['wrong', 0])],
    [21, 27, 'min', 'minute', '1 2 4 8 10 20 40', p2(lsb(21, 7))],
    [28, 28, 'par', 'parity', 'even with the minute', even(21, 28)],
    [29, 34, 'hour', 'hour', '1 2 4 8 10 20', p2(lsb(29, 6))],
    [35, 35, 'par', 'parity', 'even with the hour', even(29, 35)],
    [36, 41, 'day', 'day', '1 2 4 8 10 20', lsb(36, 6)],
    [42, 44, 'wday', 'weekday', '1 2 4, Monday = 1', (b) => DAY[lsb(42, 3)(b)] || ['wrong', 0]],
    [45, 49, 'mon', 'month', '1 2 4 8 10', (b) => MON[lsb(45, 5)(b)] || ['wrong', 0]],
    [50, 57, 'year', 'year', '1 2 4 8 10 20 40 80', (b) => 2000 + lsb(50, 8)(b)],
    [58, 58, 'par', 'parity', 'even with the date', even(36, 58)],
  ];
  const ZONE = [17, 18, 'flag', 'time zone', '10 = summer time, 01 = winter time',
    (b) => (b[17] === b[18] ? ['wrong', 0] : b[17] === '1' ? 'summer, UTC+2' : 'winter, UTC+1')];
  const CHANGE = [16, 16, 'flag', 'zone change', '1 = at the end of this hour', onoff(16, 'at the hour', 'no')];
  const CODE = {
    dcf77: [[0, 0, 'mark', 'mark', 'always 0', onoff(0, ['wrong', 0], '0')], [1, 14, 'none', 'other data', 'weather and warnings, not read', null],
      [15, 15, 'flag', 'call', '1 = the transmitter calls its staff', onoff(15, 'yes', 'no')], CHANGE, ZONE,
      [19, 19, 'flag', 'leap second', '1 = at the end of this hour', onoff(19, 'coming', 'no')], ...FROM21, [59, 59, 'mark', 'gap', 'no fall of the carrier: a minute begins next', null]],
    dcf77p: [[0, 9, 'mark', 'mark', 'ten ones', (b) => (ones(b, 0, 9) === 10 ? 'found' : ['wrong', 0])], [10, 14, 'none', 'zeros', 'nothing sent', null],
      [15, 15, 'flag', 'call', '1 = the transmitter calls its staff', onoff(15, 'yes', 'no')], CHANGE, ZONE,
      [19, 19, 'flag', 'leap second', '1 = at the end of this hour', onoff(19, 'coming', 'no')], ...FROM21, [59, 59, 'mark', 'end', 'always 0', null]],
    als162: [[0, 0, 'mark', 'mark', 'always 0', null], [1, 2, 'flag', 'leap second', '1 = one more, one less', (b) => (b[1] === '1' ? 'one more' : b[2] === '1' ? 'one less' : 'no')],
      [3, 6, 'par', 'ones', '2 4 8 16: how many ones in 21–58', (b) => { const n = bcd(b, 3, [2, 4, 8, 16]); return n === ones(b, 21, 58) ? [`${n}, right`, 1] : [`${n}, not ${ones(b, 21, 58)}`, 0]; }],
      [7, 12, 'none', 'not used', '', null],
      [13, 14, 'flag', 'holiday', 'tomorrow, today — in France', (b) => [b[13] === '1' ? 'tomorrow' : '', b[14] === '1' ? 'today' : ''].filter(Boolean).join(', ') || 'no'],
      [15, 15, 'none', 'not used', '', null], CHANGE, ZONE, [19, 19, 'none', 'not used', '', null], ...FROM21, [59, 59, 'mark', 'gap', 'no phase ramp: a minute begins next', null]],
    msf: [[0, 0, 'mark', 'mark', 'half a second without the carrier', null],
      [1, 16, 'dut', 'DUT1', 'bits B: UT1 − UTC, ones of 0.1 s', (b) => { const v = ones(b, 1, 8) - ones(b, 9, 16); return `${v > 0 ? '+' : v < 0 ? '−' : ''}${(Math.abs(v) / 10).toFixed(1)} s`; }],
      [17, 24, 'year', 'year', '80 40 20 10 8 4 2 1', (b) => 2000 + msb(17, 8)(b)],
      [25, 29, 'mon', 'month', '10 8 4 2 1', (b) => MON[msb(25, 5)(b)] || ['wrong', 0]],
      [30, 35, 'day', 'day', '20 10 8 4 2 1', msb(30, 6)],
      [36, 38, 'wday', 'weekday', '4 2 1, Sunday = 0', (b) => { const v = 4 * b[36] + 2 * b[37] + 1 * b[38]; return DAY[v || 7]; }],
      [39, 44, 'hour', 'hour', '20 10 8 4 2 1', p2(msb(39, 6))],
      [45, 51, 'min', 'minute', '40 20 10 8 4 2 1', p2(msb(45, 7))],
      [52, 52, 'mark', 'mark', 'bit A 0, then six ones, then 0: the minute ends', null],
      [53, 53, 'flag', 'zone change', 'bit B: 1 = within the hour', onoff(53, 'coming', 'no')],
      [54, 57, 'par', 'parities', 'bits B: odd with the year, day, weekday, time',
        (b, a) => { const bad = [[17, 24, 54], [25, 35, 55], [36, 38, 56], [39, 51, 57]].filter(([f, t, p]) => !((ones(a, f, t) + (b[p] === '1')) & 1)).length; return bad ? [`${bad} wrong`, 0] : ['right', 1]; }],
      [58, 58, 'flag', 'time zone', 'bit B: 1 = summer time', onoff(58, 'summer, UTC+1', 'winter, UTC')], [59, 59, 'mark', 'end', 'always 0', null]],
    // UTC of the minute it is sent in; a marker (M) every ten seconds, inside a field too
    wwvb: [[0, 0, 'mark', 'mark', 'the second marker in a row: the minute begins', null],
      [1, 8, 'min', 'minute', '40 20 10 · 8 4 2 1', p2((b) => bcd(b, 1, [40, 20, 10, 0, 8, 4, 2, 1]))],
      [9, 11, 'none', 'marker', 'and two zeros', null],
      [12, 18, 'hour', 'hour', '20 10 · 8 4 2 1', p2((b) => bcd(b, 12, [20, 10, 0, 8, 4, 2, 1]))],
      [19, 21, 'none', 'marker', 'and two zeros', null],
      [22, 33, 'day', 'day of year', '200 100 · 80 40 20 10 · 8 4 2 1', (b) => bcd(b, 22, [200, 100, 0, 80, 40, 20, 10, 0, 8, 4, 2, 1]) || ['wrong', 0]],
      [34, 35, 'none', 'zeros', '', null],
      [36, 43, 'dut', 'DUT1', 'the sign (101 = +, 010 = −), then 0.8 0.4 0.2 0.1 s: UT1 − UTC', (b) => { const s = b.slice(36, 39).join(''), v = bcd(b, 40, [8, 4, 2, 1]); return s === '101' || s === '010' ? `${v ? (s === '101' ? '+' : '−') : ''}${(v / 10).toFixed(1)} s` : ['wrong', 0]; }],
      [44, 44, 'none', 'zero', '', null],
      [45, 53, 'year', 'year', '80 40 20 10 · 8 4 2 1', (b) => 2000 + bcd(b, 45, [80, 40, 20, 10, 0, 8, 4, 2, 1])],
      [54, 54, 'none', 'zero', '', null],
      [55, 55, 'flag', 'leap year', '1 = this year has 366 days', onoff(55, 'yes', 'no')],
      [56, 56, 'flag', 'leap second', '1 = at the end of this month', onoff(56, 'coming', 'no')],
      [57, 58, 'flag', 'US DST', 'the summer time in the USA: 11 = in effect, 10 = begins today, 01 = ends today', (b) => ({ '00': 'no', 11: 'yes', 10: 'begins today', '01': 'ends today' }[`${b[57]}${b[58]}`] || '–')],
      [59, 59, 'mark', 'marker', 'the minute ends', null]],
  };
  // RBU and RTZ: Moscow time of the minute that comes next; the last bit of the
  // minute is in the second that also marks the end, so it is taken from the parity
  const second2 = (r, i) => (Number(r[i]) >> 1) & 1;
  CODE.rbu = CODE.rtz = [[0, 0, 'mark', 'mark', 'both bits 1', null],
    [1, 16, 'dut', 'DUT1', 'bits 2: UT1 − UTC, ones of 0.1 s; bits 1: more of 0.02 s', (b, a, r) => {
      let v = 0;
      for (let i = 1; i <= 16; i++) v += (i <= 8 ? 100 : -100) * second2(r, i);
      for (let i = 3; i <= 6; i++) v += 20 * (a[i] - a[i + 8]);
      return `${v > 0 ? '+' : v < 0 ? '−' : ''}${(Math.abs(v) / 1000).toFixed(2)} s`; }],
    [17, 17, 'none', 'not used', '', null],
    [18, 24, 'flag', 'time zone', 'the sign, then 10 8 4 2 1: hours from UTC', (b) => `UTC${b[18] === '1' ? '−' : '+'}${bcd(b, 19, [10, 8, 4, 2, 1])}`],
    [25, 32, 'year', 'year', '80 40 20 10 8 4 2 1', (b) => 2000 + msb(25, 8)(b)],
    [33, 37, 'mon', 'month', '10 8 4 2 1', (b) => MON[msb(33, 5)(b)] || ['wrong', 0]],
    [38, 40, 'wday', 'weekday', '4 2 1, Monday = 1', (b) => DAY[4 * b[38] + 2 * b[39] + 1 * b[40]] || ['wrong', 0]],
    [41, 46, 'day', 'day', '20 10 8 4 2 1', msb(41, 6)],
    [47, 52, 'hour', 'hour', '20 10 8 4 2 1', p2(msb(47, 6))],
    [53, 59, 'min', 'minute', '40 20 10 8 4 2 1, of the next minute', (b, a, r) => two(bcd(b, 53, [40, 20, 10, 8, 4, 2]) + ((ones(a, 53, 58) + second2(r, 58)) & 1))]];
  const bits2 = (key) => key === 'rbu' || key === 'rtz';
  // MSF's second has two bits: A (the symbol's 1) and B (its 2). In a cell the one the field is made of.
  const isB = (s) => (s >= 1 && s <= 16) || (s >= 53 && s <= 58);
  const bitOf = (key, c, s) => (!c || c === ' ' ? ' ' : bits2(key) && c !== 'M' && c !== '-' ? String(s <= 16 ? Number(c) >> 1 : Number(c) & 1) : key !== 'msf' || c === 'M' ? c : String(isB(s) ? Number(c) >> 1 : Number(c) & 1));
  const BIG = new Set(['min', 'hour', 'day', 'wday', 'mon', 'year', 'dut']);   // what the picture's own labels say
  const fieldAt = (key, s) => (CODE[key] || []).find(([a, b]) => s >= a && s <= b);
  // the large parts of a minute's code so far (the tape on the page Time signals): where each lies, and what it says
  // once it is read whole and the check after it, when that is there too, does not say no
  function parts(key, minute) {
    const code = CODE[key] || [], b = [...minute].map((c, s) => bitOf(key, c, s)), a = [...minute].map((c) => (c === 'M' || c === ' ' ? c : String(Number(c) & 1)));
    const whole = ([from, to]) => b.length > to && b.slice(from, to + 1).every((c) => c !== ' ' && c !== '-');
    return code.filter(([, , grp]) => BIG.has(grp)).map((p) => {
      const [from, to, grp, name, , f] = p, chk = code.find(([x, , g]) => g === 'par' && x > to), v = whole(p) ? f(b, a) : '';
      const no = Array.isArray(v) || (chk && whole(chk) && chk[5](b, a)[1] === 0);
      return { from, to, grp, name, says: no ? '' : String(v) };
    });
  }

  // what each kind of signal looks like: the trace a 0 and a 1 should give (ms → its own unit), where a symbol is told apart
  const tri = (t) => (t <= 0 || t >= 100 ? 0 : t < 25 ? t / 25 : t < 75 ? 1 - (t - 25) / 25 : -1 + (t - 75) / 25);
  const SHAPE = {
    msf: { unit: 'level', lo: -15, hi: 125, tell: [[100, 200, 'A'], [200, 300, 'B']],
      f: (t, c) => (c === 'M' ? (t >= 0 && t < 500 ? 0 : 100) : (t >= 0 && t < 100) || (t >= 100 && t < 200 && Number(c) & 1) || (t >= 200 && t < 300 && Number(c) & 2) ? 0 : 100) },
    wwvb: { unit: 'level', lo: -15, hi: 125, tell: [[200, 500, 'not a 0'], [500, 800, 'a marker']], f: (t, c) => (t >= 0 && t < ({ 0: 200, 1: 500, M: 800 }[c] || 0) ? 14 : 100) },
    dcf77: { unit: 'level', lo: -15, hi: 125, tell: [[100, 200, '0 or 1']], f: (t, c) => (t >= 0 && t < (c === '1' ? 200 : c === '0' ? 100 : 0) ? 15 : 100) },
    dcf77p: { unit: 'the code\'s sum', lo: -125, hi: 125, tell: [[200, 893, '512 chips: up = 0, down = 1']], f: (t, c) => (t < 200 ? 0 : Math.min(1, (t - 200) / 793) * (c === '1' ? -100 : c === '0' ? 100 : 0)) },
    als162: { unit: 'phase, 100 = 1 rad', lo: -125, hi: 125, tell: [[50, 150, '0 or 1']], f: (t, c) => (c === '-' ? 0 : 100 * (tri(t + 50) + (c === '1' ? tri(t - 50) : 0))) },
  };
  SHAPE.rbu = SHAPE.rtz = {unit: 'level', lo: -15, hi: 125, tell: [[0, 95, 'bit 1'], [100, 195, 'bit 2']], f: (t) => (t >= 0 && ((t % 100) + 100) % 100 >= 92 ? 40 : 100)};
  const HOW = { msf: 'the carrier is taken off: 100 ms for the second, 100 ms more for bit A, the next 100 for bit B',
    wwvb: 'the carrier falls by 17 dB: 200 ms are a 0, 500 ms a 1, 800 ms a marker; that it also turns by 180° (a second code) is taken off',
    dcf77: 'the carrier falls to 15 %: 100 ms are a 0, 200 ms a 1', dcf77p: 'the phase follows a code of 512 chips, turned round for a 1',
    rbu: 'ten tones a second in the phase, 100 Hz for a 0, 312.5 Hz for a 1, a gap of 5 ms after each', rtz: 'ten tones a second in the phase, 100 Hz for a 0, 312.5 Hz for a 1, a gap of 5 ms after each',
    als162: 'the phase swings by ±1 rad round the second, once for a 0, twice for a 1', pcsk225: '96 bits of 20 ms every 3 s, the phase to one side for a 1, to the other for a 0' };


  function create(el) {
  let key = '', d = null, col = new Map(), trace = [], frames = [];

  // ---- drawing ----------------------------------------------------------------------
  function canvas(c, h) {
    const dpr = devicePixelRatio || 1, w = Math.max(60, c.clientWidth);
    c.style.height = `${h}px`;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = SkTheme.c('--well'); g.fillRect(0, 0, w, h);
    return [g, w];
  }
  const state60 = () => (d && d.sec !== undefined && d.sec < 60 ? d.sec : -1);
  // the minute's symbols as they stand: this minute's up to now, the last one's after it
  function symbols() {
    const now = state60(), out = [];
    for (let s = 0; s < 60; s++) out.push(s <= now ? { c: (d.bits || '')[s] || ' ', was: false } : { c: ((d && d.was) || '')[s] || ' ', was: true });
    return out;
  }
  function drawSecond() {
    const h = 96, [g, w] = canvas(el.second, h), sh = SHAPE[key], foot = 16;
    const from = d && d.from_ms !== undefined ? d.from_ms : -100, step = (d && d.step_ms) || 10, X = (ms) => ((ms - from) / 1000) * w, Y = (v) => (h - foot) * (1 - (v - sh.lo) / (sh.hi - sh.lo));
    g.font = SkTheme.font(12); g.textBaseline = 'alphabetic';
    for (const [a, b, l] of sh.tell) {               // where a 0 and a 1 differ
      g.fillStyle = SkTheme.a('--text', 0.08); g.fillRect(X(a), 0, X(b) - X(a), h - foot);
      g.fillStyle = SkTheme.c('--text-2'); g.textAlign = 'center';
      if (g.measureText(l).width < X(b) - X(a) - 4) g.fillText(l, (X(a) + X(b)) / 2, 12);
    }
    g.fillStyle = SkTheme.c('--grid');
    for (let t = 0; t < 900; t += 100) g.fillRect(Math.round(X(t)), 0, 1, h - foot);
    if (sh.lo < -50) g.fillRect(0, Math.round(Y(0)), w, 1);
    g.fillStyle = SkTheme.c('--text-2');
    for (let t = 0; t < 900; t += w < 400 ? 200 : 100) {
      g.textAlign = t ? 'center' : 'left';
      g.fillText(t ? String(t) : '0 ms', X(t), h - 3);
    }
    const last = trace[trace.length - 1];
    if (!last) return;
    // the shape the symbol read should have, then the seconds before, then the newest
    g.beginPath();
    for (let px = 0; px <= w; px++) { const y = Y(sh.f(from + (px / w) * 1000, last.b)); if (px) g.lineTo(px, y); else g.moveTo(px, y); }
    g.strokeStyle = SkTheme.c('--text-3'); g.lineWidth = 1; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]);
    trace.forEach((s, i) => {
      const top = i === trace.length - 1;
      g.beginPath();
      s.v.forEach((v, k) => { const x = X(from + (k + 0.5) * step), y = Y(v); if (k) g.lineTo(x, y); else g.moveTo(x, y); });
      g.strokeStyle = top ? SkTheme.c('--time') : SkTheme.a('--time', 0.06 + 0.04 * i);
      g.lineWidth = top ? 2 : 1;
      g.stroke();
    });
  }
  const RAS = 72, CELL = 20, NAMES = 18;
  function drawMinute() {
    const h = RAS + CELL + NAMES + 4, [g, w] = canvas(el.minute, h), cw = w / 60, sy = symbols(), now = state60(), sh = SHAPE[key];
    for (let s = 0; s < 60; s++) {
      const c = col.get(s), x0 = Math.round(s * cw), x1 = Math.round((s + 1) * cw) - (cw > 4 ? 1 : 0), dim = s > now ? 0.4 : 1;
      if (!c) continue;
      for (let k = 0; k < c.v.length; k++) {
        const v = c.v[k];
        g.fillStyle = sh.lo < -50 ? SkTheme.a(v > 0 ? '--s1' : '--s2', dim * Math.min(1, Math.abs(v) / 100)) : SkTheme.a('--time', dim * Math.max(0, Math.min(1, 1 - v / 100)));   // bright where the carrier is taken off
        g.fillRect(x0, (k * RAS) / c.v.length, x1 - x0, RAS / c.v.length + 0.5);
      }
    }
    g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = SkTheme.font(cw >= 8 ? 12 : 10, true);
    for (let s = 0; s < 60; s++) {                   // the symbol read: filled = 1
      const f = fieldAt(key, s), k = COLOR[(f || [])[2]] || '--text-3', b = bitOf(key, sy[s].c, s), x0 = Math.round(s * cw), x1 = Math.round((s + 1) * cw) - 1, dim = sy[s].was ? 0.4 : 1;
      if (b === ' ') continue;
      g.fillStyle = SkTheme.a(k, dim * (b === '1' || b === 'M' ? 0.9 : 0.22)); g.fillRect(x0, RAS + 2, Math.max(1, x1 - x0), CELL - 2);
      if (cw < 7) continue;
      g.fillStyle = b === '1' || b === 'M' ? SkTheme.c('--text-inverse') : SkTheme.a('--text', dim);
      g.fillText(b === '-' ? '·' : b, (x0 + x1) / 2, RAS + 2 + (CELL - 2) / 2);
    }
    g.font = SkTheme.font(12);
    for (const [a, b, grp, nm] of CODE[key]) {   // the fields under them
      const x0 = Math.round(a * cw), x1 = Math.round((b + 1) * cw) - 1;
      g.fillStyle = SkTheme.c(COLOR[grp]); g.fillRect(x0, RAS + CELL + 1, Math.max(1, x1 - x0), 2);
      if (g.measureText(nm).width < x1 - x0) g.fillText(nm, (x0 + x1) / 2, RAS + CELL + 4 + NAMES / 2);
    }
    if (now >= 0) { g.fillStyle = SkTheme.c('--text'); g.fillRect(Math.min(w - 1, Math.round((now + 1) * cw) - 1), 0, 1, RAS + CELL); }
  }
  function drawFields() {
    const sy = symbols(), now = state60();
    const bits = sy.map((x, s) => bitOf(key, x.c, s)), a = sy.map((x) => (x.c === 'M' || x.c === ' ' ? x.c : String(Number(x.c) & 1)));
    fieldsUi(CODE[key].filter(([, , , , , f]) => f).map(([from, to, grp, nm, how, f]) => {
      // a field under way shows the last minute's until it is whole
      const cur = to <= now, src = cur ? bits.map((c, s) => (s <= now ? c : ' ')) : [...((d && d.was) || '')].map((c, s) => bitOf(key, c, s));
      const need = key === 'als162' && from === 3 ? 58 : to;
      const whole = src.length === 60 && src.slice(from, to + 1).every((c) => c !== ' ' && c !== '-') && (!cur || need <= now);
      const as = cur ? a : [...((d && d.was) || '')].map((c) => (c === 'M' ? c : String(Number(c) & 1)));
      const v = whole ? f(src, as, cur ? sy.map((x) => x.c) : [...((d && d.was) || '')]) : '–';
      return [grp, nm, `second${from === to ? '' : 's'} ${from === to ? from : `${from}–${to}`}`, v, how, cur];
    }));
  }
  // what was read, a tile a field: its colour, where it stands, how it is written (its tip)
  function fieldsUi(list, wide) {
    const box = el.fields;
    box.classList.toggle('wide', !!wide);
    box.innerHTML = list.map(([grp, nm, at, v, how, cur]) => {
      const [txt, ok] = Array.isArray(v) ? v : [v, null];
      return `<div${cur ? '' : ' class="was"'} style="--k:${COLOR[grp]}" title="${escH(`${at}: ${how}`)}"><span>${escH(nm)} <small>${escH(at.replace(/^\w+ /, ''))}</small></span>` +
        `<b class="${ok === 0 ? 'bad' : ok === 1 ? 'ok' : ''}">${escH(txt)}</b>${wide ? `<small>${escH(how)}</small>` : ''}</div>`;
    }).join('');
  }
  // PCSK225: a frame's bytes — two of rhythm, the kind, five of time, three that put it right, a check
  const BYTES = [[0, 1, 'mark', 'rhythm', '55 55: where the bits begin'], [2, 2, 'flag', 'kind', '60 = the time'], [3, 7, 'min', 'time', 'the 3-second steps since 1 January 2000, scrambled'],
    [8, 10, 'par', 'correction', 'Reed–Solomon: puts two symbols of four bits right'], [11, 11, 'year', 'check', 'CRC-8 over the time']];
  const byteAt = (i) => BYTES.find(([a, b]) => i >= a && i <= b);
  function drawFrame() {
    const h = 96, [g, w] = canvas(el.second, h), cw = w / 96, f = frames[frames.length - 1], mid = 40;
    g.fillStyle = SkTheme.c('--grid'); g.fillRect(0, mid, w, 1);
    g.font = SkTheme.font(12); g.textBaseline = 'alphabetic'; g.textAlign = 'center';
    for (let i = 0; i < 12; i++) {
      const x = Math.round(8 * i * cw), k = COLOR[byteAt(i)[2]];
      if (i) { g.fillStyle = SkTheme.c('--grid'); g.fillRect(x, 0, 1, h); }
      if (!f) continue;
      for (let j = 0; j < 8; j++) {
        const v = f.v[8 * i + j], y = Math.min(37, Math.abs(v) * 0.36);
        g.fillStyle = SkTheme.c(k);
        g.fillRect(x + j * cw + 0.5, v > 0 ? mid - y : mid + 1, Math.max(1, cw - 1), y);
      }
      g.fillStyle = SkTheme.c(k);
      if (8 * cw >= 16) g.fillText(f.hex.slice(2 * i, 2 * i + 2), x + 4 * cw, h - 3);
    }
  }
  function drawFrames() {
    const row = 14, h = 10 * row, [g, w] = canvas(el.minute, h), lab = 64, cw = (w - lab) / 96;
    g.font = SkTheme.font(12); g.textBaseline = 'middle'; g.textAlign = 'left';
    [...frames].reverse().forEach((f, r) => {
      const dim = r ? 0.55 : 1;
      g.fillStyle = f.ok ? SkTheme.a('--text', r ? 0.7 : 1) : SkTheme.c('--text-3');
      g.fillText(f.ok ? new Date(f.utc * 1000).toISOString().slice(11, 19) : 'other', 4, r * row + row / 2);
      for (let k = 0; k < 96; k++) {
        const one = (parseInt(f.hex[k >> 2], 16) >> (3 - (k & 3))) & 1;
        g.fillStyle = SkTheme.a(COLOR[byteAt(k >> 3)[2]], dim * (one ? 0.95 : 0.2));
        g.fillRect(lab + k * cw, r * row + 1, Math.max(1, cw - 0.5), row - 2);
      }
    });
  }
  const SCRAMBLE = 0x0A47554D2Bn, LOW37 = (1n << 37n) - 1n;
  function drawBytes() {
    const f = [...frames].reverse().find((x) => x.ok);
    const say = (i) => {
      if (!f) return ['–', null];
      const hex = f.hex.slice(2 * BYTES[i][0], 2 * BYTES[i][1] + 2).replace(/../g, '$& ').trim();
      if (i !== 2) return [i === 3 ? `${hex}${f.fixed ? ' · put right' : ''}` : hex, i === 4 ? 1 : null];
      const v = (BigInt(`0x${f.hex.slice(6, 16)}`) ^ SCRAMBLE) & LOW37, n = Number(v >> 7n), z = Number(((v >> 6n) & 1n) + 2n * ((v >> 5n) & 1n));
      return [`${fmt(n)} × 3 s = ${new Date(946684800000 + 3000 * n).toISOString().slice(0, 19).replace('T', ' ')} UTC, local UTC+${z}${(v >> 4n) & 1n ? ', a leap second is coming' : ''}`, null];
    };
    fieldsUi(BYTES.map(([a, b, grp, nm, how], i) => [grp, nm, `byte${a === b ? '' : 's'} ${a === b ? a : `${a}–${b}`}`, say(i), how, true]), true);
  }

  function show(k) { key = k; d = null; col = new Map(); trace = []; frames = []; draw(); }
  function take(r) {
    d = r;
    for (const s of r.secs) { if (s.s < 60) col.set(s.s, {n: s.n, v: s.v, b: s.b}); trace.push(s); }
    trace = trace.slice(-6);
    for (const f of r.frames) frames.push(f);
    frames = frames.slice(-10);
  }
  function draw() {
    if (!key || !el.second.clientWidth) return;
    const pcsk = key === 'pcsk225', last = trace[trace.length - 1];
    el.secondTitle.innerHTML = pcsk ? `The newest frame, bit by bit <small>${escH(HOW.pcsk225)}</small>`
      : `The newest second${last ? `: <b>${last.s < 60 ? `${last.s} → ` : ''}${last.b === 'M' ? (key === 'wwvb' ? 'a marker' : 'the minute') : last.b === '-' ? 'nothing' : key === 'msf' ? `A ${last.b & 1}, B ${last.b >> 1}` : bits2(key) ? `${last.b & 1} ${last.b >> 1}` : last.b}</b>` : ''} <small>${escH(SHAPE[key].unit)} — ${escH(HOW[key])}</small>`;
    el.minuteTitle.innerHTML = pcsk ? 'The last frames <small>a row each, filled = 1; other = not the time</small>'
      : `The minute, a column a second <small>${SHAPE[key].lo < -50 ? 'blue up, amber down' : 'bright = the carrier off'}; under it what was read: filled = 1, pale = the minute before</small>`;
    if (pcsk) { drawFrame(); drawFrames(); drawBytes(); } else { drawSecond(); drawMinute(); drawFields(); }
  }
  return {show, take, draw};
  }

  root.TimeView = {create, INK};
}(typeof globalThis === 'object' ? globalThis : this));
