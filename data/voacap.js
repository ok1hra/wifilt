'use strict';
/**
 * voacap.js — the VOACAP palette of the DX cluster (dxc.html) and of QRPlog
 *
 * The icon after a spot's call opens the day of the call's DXCC: 24 UTC hours
 * round a wheel, the bands as rings from 160 m in the middle to 10 m outside,
 * each cell the reliability of a signal from there to this station, the hour
 * now and the spot's band marked. The same view as IonoSpotter's (web/voacap.js,
 * the same author), here as a floating palette that never blocks the table: it
 * is moved by its head, stays open while spots come in, and a click on another
 * call's icon fills it with that call.
 *
 * QRPlog (log.html) loads it too: the icon after the Call field's DXCC and
 * Alt+V open the call being typed in, and the DX cluster in QRPlog's split
 * pane (an iframe) hands its spots to this page's palette, so it floats over
 * the whole log and not only over the cluster's half. The palette therefore
 * carries its own colours and buttons rather than the page's.
 *
 * The prediction is the server's (native/platform/voacap.cpp: the system's
 * voacapl, native Linux only). The box has no VOACAP: /dxcinfo does not say
 * "voacap" there, dxc.html never loads this file and draws no icon, and the
 * PC/RPi packages are the only ones that carry it (prepare-spiffs-tree.sh).
 *
 * The DXCC's point is dxcc.js's (cty.dat), the station's locator SETUP's
 * identity (the server's). The path (SP/LP) and the station's size (S/M/B)
 * are this browser's choice; the mode follows the spot (CW, SSB, FT8 -- the
 * SNR each needs: the Mode column, else a word in Info, else the frequency)
 * and can be switched for the call that is open.
 */
(function (global) {

  var STORE_KEY = 'wifilt-voacap';          // {x, y, path, size}
  var NS = 'http://www.w3.org/2000/svg';
  var POLL_MS = 200, POLL_MAX = 100;         // a day not yet computed: ask again
  var R0 = 46, R1 = 178;                     // the wheel's hole, its outer ring

  // the bands the server computes, as kHz ranges of the spot's frequency
  var BAND_KHZ = [['160m', 1800, 2000], ['80m', 3500, 4000], ['60m', 5250, 5450],
                  ['40m', 7000, 7300], ['30m', 10100, 10150], ['20m', 14000, 14350],
                  ['17m', 18068, 18168], ['15m', 21000, 21450], ['12m', 24890, 24990],
                  ['10m', 28000, 29700]];
  var SIZES = [['s', 'S', -1, 'small'], ['m', 'M', 0, 'medium'], ['b', 'B', 1, 'big']];
  var MODES = [['cw', 'CW'], ['ssb', 'SSB'], ['ft8', 'FT8']];

  var st = null;                             // /voacap/status
  var pref = load();
  var el = null, cur = null, seq = 0;
  var days = {};                             // query -> day, for this month and SSN
  var daysKey = '';

  var ICON = '<button type="button" class="voa-ico" title="VOACAP: propagation from this DXCC to you, 24 h &times; bands">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
    '<circle cx="8" cy="8" r="2.6" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M8 1.5V5.4M8 10.6v3.9M1.5 8h3.9M10.6 8h3.9" stroke="currentColor" stroke-width="1.2"/></svg></button>';

  var CSS =
    '.c-dx .dx-link{display:inline-block;max-width:calc(100% - 15px * var(--zoom));overflow:hidden;text-overflow:ellipsis;vertical-align:middle}' +
    '@media(pointer:coarse){.c-dx .dx-link{max-width:calc(100% - var(--ctl-dense))}}' +
    '.voa-ico,.voa-ico:hover{display:inline-block;border:0;background:none;padding:0 0 0 calc(3px * var(--zoom));margin:0;color:var(--dim);cursor:pointer;line-height:0;vertical-align:middle}' +
    '.voa-ico:hover{color:var(--text)}.voa-ico svg{width:calc(11px * var(--zoom));height:calc(11px * var(--zoom))}' +
    '.voa-pal{--fg:#b8f7c0;--dim:#6e8f74;--line:#1b3320;--head:#102416;--warn:#ffd166;--btn:#18341f;--btn2:#23472c;color-scheme:dark;' +
      'position:fixed;z-index:95;width:min(340px,calc(100vw - 8px));max-height:calc(100vh - 8px);overflow:auto;background:var(--sunken);border:1px solid var(--green-line);box-shadow:0 6px 22px rgba(0,0,0,.7);color:var(--fg);' +
      'font:12px/1.3 ui-monospace,SFMono-Regular,Consolas,Monaco,"Liberation Mono",monospace;text-align:left}' +
    '.voa-pal button{font:inherit;background:var(--btn);color:var(--fg);border:1px solid var(--line);padding:var(--s1) var(--s2);border-radius:0;min-height:0;cursor:pointer}' +
    '.voa-pal button:hover{background:var(--btn2)}' +
    '.voa-hd{display:flex;align-items:center;gap:var(--s3);padding:var(--s1) var(--s1) var(--s1) var(--s2);background:var(--head);border-bottom:1px solid var(--green-line);cursor:move;user-select:none;touch-action:none}' +
    '.voa-hd b{color:var(--text)}.voa-sub{color:var(--dim);flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.voa-x{padding:0 var(--s2);line-height:16px}' +
    '.voa-bd{padding:var(--s2) var(--s2) var(--s3);display:flex;flex-direction:column;gap:var(--s2)}' +
    '.voa-who{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.voa-who b{color:var(--text)}' +
    '.voa-opts{display:flex;flex-wrap:wrap;gap:var(--s3)}.voa-seg{display:inline-flex}' +
    '.voa-seg button{padding:0 var(--s2);color:var(--dim);background:var(--sunken)}.voa-seg button+button{border-left:0}' +
    '.voa-seg button.on{color:var(--on-accent);background:var(--fg)}' +
    '.voa-wheel{display:block;width:100%;height:auto}' +
    '.voa-wheel .c{stroke:#050705;stroke-width:.6}.voa-wheel .c.e{fill:#0a100b;stroke:#0d1d11}' +
    '.voa-wheel .c:hover{stroke:#e8ffe8;stroke-width:1.4}' +
    '.voa-wheel .now{fill:none;stroke:#e8ffe8;stroke-width:1.4;stroke-dasharray:3 2;pointer-events:none}' +
    '.voa-wheel .band{fill:none;stroke:var(--warn);stroke-width:1.6;pointer-events:none}' +
    '.voa-wheel .cell{fill:none;stroke:#fff;stroke-width:2.6;pointer-events:none}' +
    '.voa-wheel text{font:12px ui-monospace,Consolas,monospace;text-anchor:middle;fill:var(--dim);pointer-events:none}' +
    '.voa-wheel .h.on{fill:var(--warn);font-weight:700}' +
    '.voa-wheel .bl{font-size:var(--fs-xs);fill:var(--fg);paint-order:stroke;stroke:#050705;stroke-width:2.5px}.voa-wheel .bl.on{fill:var(--warn);font-weight:700}' +
    '.voa-wheel .c1{font-size:var(--fs-sm)}.voa-wheel .c2{fill:#e8ffe8;font-size:var(--fs-lg);font-weight:700}.voa-wheel .c3{fill:var(--warn);font-size:var(--fs-lg);font-weight:700}' +
    '.voa-read{min-height:1.4em;text-align:center}.voa-read b{color:var(--text)}' +
    '.voa-leg{display:flex;justify-content:center;gap:1px;font-size:var(--fs-xs)}.voa-leg i{font-style:normal;color:var(--on-accent);padding:0 var(--s1);min-width:26px;text-align:center}' +
    '.voa-note{color:var(--dim);font-size:var(--fs-xs);line-height:1.35}.voa-msg{color:var(--warn);padding:var(--s3) 0}';

  // ── the parts ─────────────────────────────────────────────────────────────

  function load() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { o = {}; }
    return {
      x: typeof o.x === 'number' ? o.x : null,
      y: typeof o.y === 'number' ? o.y : null,
      path: o.path === 'lp' ? 'lp' : 'sp',
      size: o.size === 's' || o.size === 'b' ? o.size : 'm'
    };
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(pref)); } catch (e) { /* private window */ }
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function bandOfKhz(khz) {
    for (var i = 0; i < BAND_KHZ.length; i++) if (khz >= BAND_KHZ[i][1] && khz <= BAND_KHZ[i][2]) return BAND_KHZ[i][0];
    return '';
  }
  // FT8 dial frequencies (kHz) and where each band's phone part starts: the
  // mode of a spot that names none (a human cluster leaves the Mode column empty)
  var FT8_KHZ = [1840, 3573, 5357, 7074, 10136, 14074, 18100, 21074, 24915, 28074];
  var PHONE_KHZ = [[1843, 2000], [3600, 4000], [7060, 7300], [14112, 14350], [18111, 18168],
                   [21151, 21450], [24931, 24990], [28300, 29700]];
  function modeWord(t) {
    t = String(t || '').toUpperCase();
    if (/(^|[^A-Z0-9])(SSB|USB|LSB|PH|PHONE|AM|FM)([^A-Z0-9]|$)/.test(t)) return 'ssb';
    if (/(^|[^A-Z0-9])(FT8|FT4|JS8|FST4|Q65|JT65|JT9|MSK144)([^A-Z0-9]|$)/.test(t)) return 'ft8';
    if (/(^|[^A-Z0-9])(CW|RTTY|PSK\d*|BEACON)([^A-Z0-9]|$)/.test(t)) return 'cw';
    return '';
  }
  function modeOf(mode, info, khz) {
    var m = modeWord(mode) || modeWord(info), i;
    if (m) return m;
    for (i = 0; i < FT8_KHZ.length; i++) if (khz >= FT8_KHZ[i] && khz <= FT8_KHZ[i] + 3) return 'ft8';
    for (i = 0; i < PHONE_KHZ.length; i++) if (khz >= PHONE_KHZ[i][0] && khz <= PHONE_KHZ[i][1]) return 'ssb';
    return 'cw';
  }
  // a size as the watts it stands for, between isotropic antennas
  function sizeW(k) {
    var z = SIZES.filter(function (x) { return x[0] === k; })[0];
    var w = ((st && st.powerW) || 100) * Math.pow(10, (z ? z[2] : 0) * ((st && st.sizeDb) || 10) / 10);
    return w >= 1000 ? (+(w / 1000).toFixed(1)) + ' kW' : (+w.toFixed(w < 10 ? 1 : 0)) + ' W';
  }
  // a reliability's colour in VOACAP's 10 % steps, blue (rare) to red (always); none under 10 %
  function relColor(rel) {
    if (rel == null || rel < 10) return null;
    var t = (Math.min(100, Math.floor(rel / 10) * 10) - 10) / 90;
    return 'hsl(' + Math.round(235 * (1 - t)) + ',85%,' + Math.round(42 + 8 * t) + '%)';
  }
  function geo(la1, lo1, la2, lo2) {
    var r = Math.PI / 180, p1 = la1 * r, p2 = la2 * r, dl = (lo2 - lo1) * r;
    var c = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl);
    var km = 6371 * Math.acos(Math.max(-1, Math.min(1, c)));
    var az = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / r;
    return { km: km, az: (az + 360) % 360 };
  }
  function locLatLon(loc) {
    return global.DXCC && DXCC.locatorToLatLon && loc ? DXCC.locatorToLatLon(loc) : null;
  }
  function getJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      return r.json().then(function (j) { return { status: r.status, json: j }; });
    });
  }
  function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  // ── the palette ───────────────────────────────────────────────────────────

  function clampPos(x, y) {
    var w = el ? el.offsetWidth : 340, h = el ? el.offsetHeight : 200;
    return {
      x: Math.max(0, Math.min(x, global.innerWidth - Math.min(w, 60))),
      y: Math.max(0, Math.min(y, global.innerHeight - Math.min(h, 24)))
    };
  }
  function place() {
    if (!el) return;
    var x = pref.x, y = pref.y;
    if (x == null || y == null) { x = global.innerWidth - el.offsetWidth - 8; y = 8; }
    var p = clampPos(x, y);
    el.style.left = p.x + 'px';
    el.style.top = p.y + 'px';
  }

  function seg(k, items) {
    return '<span class="voa-seg" data-k="' + k + '">' + items.map(function (it) {
      return '<button type="button" data-v="' + it[0] + '"' + (it[2] ? ' title="' + esc(it[2]) + '"' : '') + '>' + it[1] + '</button>';
    }).join('') + '</span>';
  }

  function build() {
    el = document.createElement('div');
    el.className = 'voa-pal';
    el.style.display = 'none';
    el.innerHTML =
      '<div class="voa-hd"><b>VOACAP</b><span class="voa-sub"></span>' +
        '<button type="button" class="voa-x" title="Close">&#10005;</button></div>' +
      '<div class="voa-bd">' +
        '<div class="voa-who"></div>' +
        '<div class="voa-opts">' +
          seg('path', [['sp', 'SP', 'short path'], ['lp', 'LP', 'long path: round the other side of the Earth']]) +
          seg('size', SIZES.map(function (z) { return [z[0], z[1], '']; })) +
          seg('mode', MODES.map(function (m) { return [m[0], m[1], '']; })) +
        '</div>' +
        '<svg class="voa-wheel" viewBox="-205 -205 410 410" role="img"></svg>' +
        '<div class="voa-msg" hidden></div>' +
        '<div class="voa-read">&nbsp;</div>' +
        '<div class="voa-leg"></div>' +
        '<div class="voa-note"></div>' +
      '</div>';
    document.body.appendChild(el);

    // buttons must not take the focus away from wherever the operator types
    el.addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
    el.querySelector('.voa-x').addEventListener('click', close);
    el.querySelector('.voa-opts').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-v]'), s = b && b.parentNode;
      if (!b || !cur) return;
      var k = s.getAttribute('data-k'), v = b.getAttribute('data-v');
      if (k === 'mode') { if (cur.mode === v) return; cur.mode = v; }
      else { if (pref[k] === v) return; pref[k] = v; save(); }
      show();
    });
    var svg = el.querySelector('.voa-wheel');
    svg.addEventListener('mouseover', function (e) {
      var p = e.target.closest && e.target.closest('path.c');
      if (p) readout(+p.getAttribute('data-b'), +p.getAttribute('data-h'));
    });
    svg.addEventListener('mouseleave', function () { if (cur && cur.d) readout(cur.bi, new Date().getUTCHours()); });
    mountDrag(el.querySelector('.voa-hd'));
    global.addEventListener('resize', function () { if (el.style.display !== 'none') place(); });
    // the hour moves on while the palette is open
    setInterval(function () {
      if (cur && cur.d && el.style.display !== 'none' && cur.hour !== new Date().getUTCHours()) draw();
    }, 30000);
    el.querySelector('.voa-leg').innerHTML = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(function (p) {
      return '<i style="background:' + relColor(p) + '">' + p + '</i>';
    }).join('');
  }

  function mountDrag(handle) {
    var drag = false, dx = 0, dy = 0;
    handle.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      drag = true;
      dx = e.clientX - el.offsetLeft;
      dy = e.clientY - el.offsetTop;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    handle.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var p = clampPos(e.clientX - dx, e.clientY - dy);
      el.style.left = p.x + 'px';
      el.style.top = p.y + 'px';
    });
    function end(e) {
      if (!drag) return;
      drag = false;
      try { handle.releasePointerCapture(e.pointerId); } catch (_) {}
      pref.x = el.offsetLeft;
      pref.y = el.offsetTop;
      save();
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function close() {
    seq++;
    cur = null;
    if (el) el.style.display = 'none';
  }

  function opts() {
    var on = { path: pref.path, size: pref.size, mode: cur ? cur.mode : 'cw' };
    Array.prototype.forEach.call(el.querySelectorAll('.voa-seg'), function (s) {
      var k = s.getAttribute('data-k');
      Array.prototype.forEach.call(s.querySelectorAll('button'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-v') === on[k]);
        if (k === 'size') {
          var z = SIZES.filter(function (x) { return x[0] === b.getAttribute('data-v'); })[0];
          b.title = 'a ' + z[3] + ' station: ' + sizeW(z[0]) + ' between isotropic antennas';
        }
        if (k === 'mode') b.title = 'the SNR a ' + b.textContent + ' signal needs: ' +
          ((st && st.modes && st.modes[b.getAttribute('data-v')]) || '?') + ' dB in 1 Hz';
      });
    });
  }

  function message(text) {
    var m = el.querySelector('.voa-msg');
    m.textContent = text;
    m.hidden = !text;
    el.querySelector('.voa-wheel').style.display = text ? 'none' : '';
    el.querySelector('.voa-leg').style.display = text ? 'none' : '';
    if (text) { el.querySelector('.voa-read').innerHTML = '&nbsp;'; el.querySelector('.voa-note').textContent = ''; }
  }

  // ── the wheel ─────────────────────────────────────────────────────────────

  function pt(r, deg) { var a = deg * Math.PI / 180; return [r * Math.sin(a), -r * Math.cos(a)]; }
  function sector(r0, r1, a0, a1) {
    var p0 = pt(r1, a0), p1 = pt(r1, a1), p2 = pt(r0, a1), p3 = pt(r0, a0), f = function (v) { return v.toFixed(2); };
    return 'M' + f(p0[0]) + ',' + f(p0[1]) + 'A' + r1 + ',' + r1 + ' 0 0 1 ' + f(p1[0]) + ',' + f(p1[1]) +
           'L' + f(p2[0]) + ',' + f(p2[1]) + 'A' + r0 + ',' + r0 + ' 0 0 0 ' + f(p3[0]) + ',' + f(p3[1]) + 'Z';
  }
  function node(tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  function draw() {
    if (!cur || !cur.d) return;
    var d = cur.d, bands = (st && st.bands) || [], nb = bands.length;
    var svg = el.querySelector('.voa-wheel'), hNow = new Date().getUTCHours();
    var w = (R1 - R0) / nb, bi = bands.indexOf(cur.band), i, h;
    function ring(k) { return [R0 + k * w, R0 + (k + 1) * w]; }
    cur.hour = hNow;
    svg.textContent = '';
    for (i = 0; i < nb; i++) {
      var rg = ring(i);
      for (h = 0; h < 24; h++) {
        var rel = d.rel[i][h], col = relColor(rel);
        var p = node('path', { d: sector(rg[0], rg[1], h * 15 - 7.5, h * 15 + 7.5), 'class': col ? 'c' : 'c e', 'data-b': i, 'data-h': h });
        if (col) p.setAttribute('fill', col);
        svg.appendChild(p);
      }
    }
    svg.appendChild(node('path', { d: sector(R0, R1, hNow * 15 - 7.5, hNow * 15 + 7.5), 'class': 'now' }));
    if (bi >= 0) {
      var br = ring(bi);
      svg.appendChild(node('circle', { r: br[0], 'class': 'band' }));
      svg.appendChild(node('circle', { r: br[1], 'class': 'band' }));
      svg.appendChild(node('path', { d: sector(br[0], br[1], hNow * 15 - 7.5, hNow * 15 + 7.5), 'class': 'cell' }));
    }
    for (h = 0; h < 24; h++) {
      var q = pt(R1 + 15, h * 15);
      svg.appendChild(node('text', { x: q[0].toFixed(1), y: (q[1] + 4).toFixed(1), 'class': h === hNow ? 'h on' : 'h' }, String(h)));
    }
    for (i = 0; i < nb; i++) {
      var r2 = ring(i);
      svg.appendChild(node('text', { x: 0, y: (-(r2[0] + r2[1]) / 2 + 3).toFixed(1), 'class': i === bi ? 'bl on' : 'bl' }, bands[i].replace('m', '')));
    }
    // the middle: the hour now, the spot's band (or the best one now) and its reliability
    var b = bi, best = bi >= 0 ? d.rel[bi][hNow] : null;
    if (b < 0) for (i = 0; i < nb; i++) if (d.rel[i][hNow] != null && (best == null || d.rel[i][hNow] > best)) { best = d.rel[i][hNow]; b = i; }
    svg.appendChild(node('text', { x: 0, y: -12, 'class': 'c1' }, pad2(hNow) + ' UTC'));
    svg.appendChild(node('text', { x: 0, y: 7, 'class': 'c2' }, b >= 0 ? bands[b].toUpperCase() : '—'));
    svg.appendChild(node('text', { x: 0, y: 26, 'class': 'c3' }, best == null ? '—' : best + ' %'));
    cur.bi = b;
    readout(b, hNow);
  }

  function readout(b, h) {
    var d = cur && cur.d, out = el.querySelector('.voa-read'), bands = (st && st.bands) || [];
    if (!d || b < 0 || d.rel[b][h] == null) { out.innerHTML = '&nbsp;'; return; }
    out.innerHTML = '<b>' + esc(bands[b]) + '</b> ' + pad2(h) + ' UTC &middot; REL <b>' + d.rel[b][h] + ' %</b> &middot; SNR <b>' +
      d.snr[b][h] + ' dB</b> &middot; MUF <b>' + d.muf[h] + ' MHz</b>' + (bands[b] === '160m' ? ' <span class="voa-note">(&lt; 2 MHz)</span>' : '');
  }

  // ── open ──────────────────────────────────────────────────────────────────

  // o: a DXC table row (call in data-dx, kHz in .freq-link, the mode cell) --
  // also one from the cluster's iframe in QRPlog -- or {call, khz, mode, info}
  function open(o) {
    if (!o) return;
    var call, khz, mode, info = '';
    if (o.nodeType === 1) {
      var f = o.querySelector('.freq-link'), m = o.querySelector('.c-mode'), c = o.querySelector('.c-comment');
      call = o.getAttribute('data-dx') || '';
      khz = parseFloat(f ? f.getAttribute('data-freq') : '');
      mode = m ? m.textContent : '';
      info = c ? c.textContent : '';
    } else { call = o.call; khz = +o.khz; mode = o.mode; info = o.info || ''; }
    if (!call) return;
    if (!el) build();
    var e = global.DXCC && DXCC.lookupDxcc ? DXCC.lookupDxcc(call) : null;
    cur = { call: String(call).toUpperCase(), band: bandOfKhz(khz), mode: modeOf(mode, info, khz), dx: e, d: null, bi: -1 };
    el.style.display = '';
    place();
    show();
  }

  function show() {
    var me = ++seq, c = cur;
    opts();
    el.querySelector('.voa-who').innerHTML = '<b>' + esc(c.call) + '</b>' + (c.dx ? ' ' + esc(c.dx.country) : '');
    if (!c.dx) { message('No DXCC known for ' + c.call + '.'); return; }
    message('reading the prediction…');
    getJson('/voacap/status').then(function (r) {
      if (me !== seq) return null;
      st = r.json;
      var k = st.month + '|' + st.ssn + '|' + st.locator;
      if (k !== daysKey) { daysKey = k; days = {}; }
      el.querySelector('.voa-sub').textContent = st.month + ' · SSN ' + Math.round(st.ssn) + (st.locator ? ' · ' + st.locator : '');
      opts();
      if (!st.on) { message(st.why || 'VOACAP is not available.'); return null; }
      var q = 'lat=' + c.dx.latitude + '&lon=' + c.dx.longitude + '&path=' + pref.path + '&size=' + pref.size + '&mode=' + c.mode;
      if (days[q]) return days[q];
      return fetchDay(q, me);
    }).then(function (d) {
      if (!d || me !== seq) return;
      if (d.error) { message(d.error); return; }
      var my = locLatLon(st.locator), g = my ? geo(my.lat, my.lon, c.dx.latitude, c.dx.longitude) : null;
      var lp = pref.path === 'lp', km = g ? (lp ? 40030 - g.km : g.km) : 0, az = g ? (lp ? (g.az + 180) % 360 : g.az) : 0;
      el.querySelector('.voa-who').innerHTML = '<b>' + esc(c.call) + '</b> ' + esc(c.dx.country) +
        (g ? ' &middot; ' + (lp ? 'LP ' : '') + Math.round(km).toLocaleString('en-US') + ' km &middot; ' + Math.round(az) + '&deg;' : '');
      if (d.near) { message('Under 100 km from ' + st.locator + ': no VOACAP path.'); return; }
      message('');
      c.d = d;
      draw();
      var mo = MODES.filter(function (x) { return x[0] === c.mode; })[0][1];
      el.querySelector('.voa-note').textContent =
        'VOACAP (NTIA/ITS, voacapl on this ' + 'machine), a median ' + d.month + ', SSN ' + d.ssn +
        (st.ssnFrom === 'builtin' ? ' (built-in NOAA table)' : ' (NOAA SWPC)') + ': the share of days a ' + mo +
        ' signal (' + st.modes[c.mode] + ' dB/Hz) from ' + c.dx.country + ' reaches you, ' + sizeW(pref.size) +
        ' between isotropic antennas, noise ' + st.noiseDbw + ' dBW at 3 MHz, ' + (lp ? 'long' : 'short') + ' path.';
    }).catch(function (err) {
      if (me === seq) message('VOACAP: ' + (err && err.message ? err.message : err));
    });
  }

  // the server answers 202 until its worker has run the path
  function fetchDay(q, me) {
    var n = 0;
    function ask() {
      return getJson('/voacap/day?' + q).then(function (r) {
        if (me !== seq) return null;
        if (r.status === 202 && ++n < POLL_MAX) return sleep(POLL_MS).then(ask);
        if (r.status === 202) return { error: 'VOACAP did not answer in time' };
        if (r.json && r.json.rel) days[q] = r.json;
        return r.json;
      });
    }
    return ask();
  }

  // The icon's style goes in with the script, not with the palette: dxc.html
  // draws the icon in every row as soon as Voacap exists, and without it the
  // icon is a plain dxc.html button -- border, background, padding -- that
  // wraps under the call as a little square until the palette is first opened.
  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  function isOpen() { return !!(el && cur && el.style.display !== 'none'); }
  function openCall() { return cur ? cur.call : ''; }

  global.Voacap = { icon: ICON, open: open, close: close, isOpen: isOpen, openCall: openCall, relColor: relColor };

})(window);
