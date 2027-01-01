'use strict';
/**
 * log-cw-panel.js — the CW palette on the contest log: e04's DeepCW network
 *
 * The CW counterpart of the RTTY and JTTY palettes, and IonoSpotter's CW
 * palette (ok1hra/skimmer-for-linux web/cw-palette.js, commit 8795116 — the
 * same author) brought to the radio's own audio: the narrow DeepCW model
 * (deepcw-net.js, in a Web Worker: deepcw-worker.js, weights deepcw-net.bin)
 * reads the RX audio of the ICOM-LAN link and prints what it hears.
 *
 * Native builds only (PC, Raspberry Pi, Windows): the box has no room for the
 * 800 KB of weights. log.js loads this file from log.html's
 * <template id="deepCwScripts"> once /health.json says "deepCw": true, and
 * shows the CW button before TRX1 while the radio is in CW / CW-R.
 *
 * The audio (8 kHz, as IonoSpotter's waterfall): e04's front end — an 80 ms
 * Hann window every 15 ms, 12.5 Hz bins; the tone's bin and its two
 * neighbours are the network's input. Every second the last 8 s go through
 * the network; what lies 2 s or more before the window's end is written for
 * good, the rest shows grey until the next window decides it.
 *
 * The tone is the radio's CW pitch — a signal on the dial frequency is heard
 * at it. Read over CI-V (14 09: 0..255 = 300..900 Hz) when the radio answers,
 * else the ⚙ value (600 Hz). The decoder follows the loudest keyed bin within
 * 100 Hz of it; AUTOTUNE (once after each retune, or the pill) moves the dial
 * so that signal sits on the pitch. CW receives like USB (a signal above the
 * dial is a higher tone), CW-R like LSB: the dial moves the other way there.
 *
 * The rules of the other two palettes hold here as well:
 *
 * 1. It never takes the keyboard away from the log. Buttons cancel their own
 *    mousedown; a click on a decoded word goes to the field (Call / Exch) that
 *    had the caret, captured on pointerdown.
 *
 * 2. It is a full holder of the shared AUD1 session (role "cw") or nothing:
 *    the same lease, the same "held elsewhere" card, a claim WITHOUT force
 *    when it only restores a remembered open state. It, the RTTY and the JTTY
 *    palette share this tab's session token, so only one of them is open.
 *
 * 3. Receive only. CW goes out the way it always has, from the macros through
 *    the interface's keyer; while the radio transmits the audio is skipped.
 *
 * GPL-3.0-or-later (the decoding loop and the strip are IonoSpotter's).
 */
(function (global) {

  var STORE_KEY = 'wifilt-cw-panel';
  var AUDIO_WS_PORT = Number((global.WIFILT_PORTS || {}).audio) || 83;
  var STATE_POLL_MS = 1000;
  var SESSION_PING_MS = 5000, SESSION_RETRY_MS = 3000, SESSION_PROBE_MS = 250;
  var SESSION_TOKEN_KEY = 'js8lan.session.token.v1';
  var HANDOVER_MS = 400;          // another palette's release lands first
  const DEEPCW_WORKER_REV = "da0fb0e9"; // stamped from /deepcw-worker.js

  // ---- the decoder's geometry (IonoSpotter's) --------------------------------
  var RATE = 8000, BIN_HZ = 12.5, HOP_S = 120 / RATE;
  var LO_BIN = 16, HI_BIN = 80;                     // the strip: 200 … 1000 Hz
  var NB = HI_BIN - LO_BIN + 1;
  var WIN_S = 8, MARGIN_S = 2;                      // the window; its last 2 s stay tentative
  var RING = Math.ceil(WIN_S / HOP_S) + 64;         // frames kept
  var SEARCH_HZ = 100;
  var MAX_TEXT = 8000;
  var PITCH_MIN = 300, PITCH_MAX = 900;
  var DEF = { bandwidth: 250, autotune: true, pitch: 600 };

  var PANEL_W = 340, MIN_W = 300, DEFAULT_H = 230, MIN_H = 170;

  var open = false, pos = null, height = DEFAULT_H, width = PANEL_W, prefs = {};
  var gap = null, placed = null;
  var el = null, btn = null, lanReady = null, lanSlot = 0;

  // ── stored geometry and the ⚙ choices ────────────────────────────────────

  function load() {
    try {
      var v = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (v && typeof v === 'object') {
        open = !!v.open;
        if (typeof v.x === 'number' && typeof v.y === 'number') pos = { x: v.x, y: v.y };
        if (typeof v.height === 'number') height = v.height;
        if (typeof v.width === 'number') width = v.width;
        if (typeof v.gap === 'number') gap = v.gap;
        if (v.prefs && typeof v.prefs === 'object') prefs = v.prefs;
      }
    } catch (_) {}
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        open: open, x: pos ? pos.x : null, y: pos ? pos.y : null,
        height: height, width: width, gap: gap, prefs: prefs
      }));
    } catch (_) {}
  }

  function cfg() {
    var c = Object.assign({}, DEF, prefs);
    c.bandwidth = [250, 300, 400, 500, 700].indexOf(Number(c.bandwidth)) >= 0 ? Number(c.bandwidth) : DEF.bandwidth;
    c.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, Math.round(Number(c.pitch) || DEF.pitch)));
    c.autotune = c.autotune !== false;
    return c;
  }

  // ── geometry (log-rtty-panel.js's rules: hangs from the window's bottom) ──

  // Where the palettes' ground is: the window's bottom edge, and on a touch
  // screen the top of the status bar, so none of them covers the entry fields
  // (log.js, paletteFloor()).
  function floorY() { return global.paletteFloor ? global.paletteFloor() : global.innerHeight; }

  function clampSize() {
    height = Math.min(Math.max(MIN_H, Math.round(height)), Math.max(MIN_H, global.innerHeight - 20));
    return height;
  }
  function clampWidth() {
    width = Math.min(Math.max(MIN_W, Math.round(width)), Math.max(MIN_W, global.innerWidth - 20));
    return width;
  }
  function clamp(p) {
    if (!p) return p;
    var w = el ? el.offsetWidth : width, h = el ? el.offsetHeight : height;
    return { x: Math.min(Math.max(0, p.x), Math.max(0, global.innerWidth - w)),
             y: Math.min(Math.max(0, p.y), Math.max(0, floorY() - h)) };
  }
  function anchorPos() {
    var r = btn ? btn.getBoundingClientRect() : null;
    if (!r) return { x: 20, y: 20 };
    var w = el ? el.offsetWidth : width, h = el ? el.offsetHeight : height;
    return clamp({ x: r.left, y: r.top - h - 8 });
  }
  function place() {
    if (!el) return;
    var h = el.offsetHeight;
    if (!pos) pos = anchorPos();
    if (gap === null) gap = floorY() - (pos.y + h);
    pos = clamp({ x: pos.x, y: floorY() - h - gap });
    el.style.left = pos.x + 'px';
    el.style.top = pos.y + 'px';
    placed = { y: pos.y, h: h };
  }
  function syncGap(force) {
    if (!el || !pos) return;
    var h = el.offsetHeight;
    if (!force && placed && placed.y === pos.y && placed.h === h) return;
    gap = floorY() - (pos.y + h);
    placed = { y: pos.y, h: h };
  }
  function mountDrag(handle) {
    var dragging = false, dx = 0, dy = 0;
    handle.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button,select,input,label')) return;
      dragging = true;
      dx = e.clientX - el.offsetLeft;
      dy = e.clientY - el.offsetTop;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    handle.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      pos = clamp({ x: e.clientX - dx, y: e.clientY - dy });
      el.style.left = pos.x + 'px';
      el.style.top = pos.y + 'px';
    });
    function end(e) {
      if (!dragging) return;
      dragging = false;
      try { handle.releasePointerCapture(e.pointerId); } catch (_) {}
      syncGap(true);
      save();
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  // ── the radio ─────────────────────────────────────────────────────────────

  var radio = { frequency: 0, mode: '', tx: false, model: '' };
  var statePollTimer = null;
  // the radio's CW pitch over CI-V (0 = not read); read again after a mode change
  var radioPitch = 0, pitchAsked = '';

  function isCw(mode) { return /^CW(-R)?$/.test(String(mode || '')); }
  function reversed() { return radio.mode === 'CW-R'; }
  function pitch() { return radioPitch || cfg().pitch; }
  function toneBinOf(hz) { return Math.round(hz / BIN_HZ); }

  function pollState() {
    clearTimeout(statePollTimer);
    if (!open) return;
    fetch('/state?radio=lan', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var frequency = Number(d.frequency) || 0, mode = String(d.mode || '').trim();
        // a knob turn, a band map click or our own retune: another station
        if (radio.frequency && (frequency !== radio.frequency || mode !== radio.mode)) tuned();
        radio.frequency = frequency;
        radio.mode = mode;
        radio.tx = !!d.tx;
        radio.model = String(d.radioName || d.transceiverType || '').trim();
        if (sessionHeld && isCw(mode) && pitchAsked !== radio.model + '|' + mode) readPitch();
      })
      .catch(function () {})
      .finally(function () {
        state();
        statePollTimer = setTimeout(pollState, STATE_POLL_MS);
      });
  }

  // 14 09: the CW pitch, 0000..0255 BCD = 300..900 Hz. A radio that does not
  // answer (local-trx behind a radio without it) leaves the ⚙ value in force.
  var civ = null;
  function readPitch() {
    pitchAsked = radio.model + '|' + radio.mode;
    if (!civ && global.TxGainModLevel) {
      civ = new TxGainModLevel.ModLevelClient({
        send: function (payload) {
          return fetch('/cmd?radio=lan', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          }).then(function (r) { return r.json(); }).catch(function () { return {}; });
        },
        model: function () { return radio.model; }
      });
    }
    if (!civ) return;
    civ.read('1409').then(function (answer) {
      var v = answer ? TxGainModLevel.decodeBcd(answer.value) : null;
      if (v === null || !(v >= 0 && v <= 255)) return;
      var hz = Math.round((PITCH_MIN + (PITCH_MAX - PITCH_MIN) * v / 255) / 5) * 5;
      if (hz !== radioPitch) { radioPitch = hz; retarget(); }
    }).catch(function () {});
  }

  // ── session lease (role "cw"; log-jtty-panel.js has the reasoning) ────────

  var sessionTokenCache = null, sessionHeld = false, sessionRetryTimer = null,
      sessionSince = 0, sessionLocalHolder = null, session = null;

  function makeToken() {
    var bytes = new Uint8Array(16);
    if (global.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  function sessionToken() {
    if (sessionTokenCache) return sessionTokenCache;
    var token = null;
    try { token = sessionStorage.getItem(SESSION_TOKEN_KEY); } catch (_) {}
    if (!token) {
      token = makeToken();
      try { sessionStorage.setItem(SESSION_TOKEN_KEY, token); } catch (_) {}
    }
    sessionTokenCache = token;
    return token;
  }

  var pageId = makeToken();
  var sessionChannel = (function () {
    try { return new BroadcastChannel('js8lan.session'); } catch (_) { return null; }
  }());
  if (sessionChannel) sessionChannel.onmessage = function (event) {
    var message = event.data || {};
    if (message.id === pageId) return;
    if (message.type === 'probe' && sessionHeld)
      sessionChannel.postMessage({ type: 'held', id: pageId, since: sessionSince });
    if (message.type === 'held') sessionLocalHolder = { id: message.id, since: Number(message.since) || 0 };
    if (message.type === 'released' && !sessionHeld && open) scheduleSessionRetry(200);
    if (message.type === 'evict' && sessionHeld) loseSession({});
  };

  function probeLocalHolder() {
    if (!sessionChannel) return Promise.resolve(null);
    sessionLocalHolder = null;
    sessionChannel.postMessage({ type: 'probe', id: pageId });
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(sessionLocalHolder); }, SESSION_PROBE_MS);
    });
  }

  function localHolderOutranks(holder) {
    if (!holder) return false;
    if (holder.since !== sessionSince) return holder.since < sessionSince;
    return holder.id < pageId;
  }

  function sessionPost(path, extra) {
    var body = Object.assign({ token: sessionToken() }, extra || {});
    return fetch(path, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (response) {
      if (response.status !== 409) return { granted: true };
      return response.json().catch(function () { return {}; }).then(function (info) {
        return { granted: false, owner: info.owner || '', ageMs: Number(info.ageMs) || 0 };
      });
    }).catch(function () { return { granted: true }; });
  }

  function scheduleSessionRetry(delayMs) {
    if (sessionRetryTimer) clearTimeout(sessionRetryTimer);
    sessionRetryTimer = setTimeout(function () { claimSession(false); },
      typeof delayMs === 'number' ? delayMs : SESSION_RETRY_MS);
  }

  function markHeld() {
    sessionHeld = true;
    sessionSince = Date.now();
    if (sessionRetryTimer) { clearTimeout(sessionRetryTimer); sessionRetryTimer = null; }
    openAudio();
    pitchAsked = '';
    renderBusy('');
  }

  function loseSession(info) {
    closeAudio();
    sessionHeld = false;
    if (open) scheduleSessionRetry();
    renderBusy(info && info.owner ? String(info.owner) : '');
  }

  function claimSession(force) {
    return probeLocalHolder().then(function (holder) {
      if (holder && localHolderOutranks(holder) && !force) {
        loseSession({ owner: 'another tab in this browser' });
        return;
      }
      return sessionPost('/js8/session/claim', { force: !!force, role: 'cw' })
        .then(function (claim) {
          if (!claim.granted) { loseSession(claim); return; }
          if (!open) return;
          markHeld();
        });
    });
  }

  function releaseSession() {
    if (!sessionHeld) return;
    if (sessionChannel) sessionChannel.postMessage({ type: 'released', id: pageId });
    sessionHeld = false;
    closeAudio();
    try {
      fetch('/js8/session/release', {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: sessionToken() })
      }).catch(function () {});
    } catch (_) {}
  }

  setInterval(function () {
    if (!sessionHeld) return;
    sessionPost('/js8/session/ping', { role: 'cw' }).then(function (ping) {
      if (!ping.granted) loseSession(ping);
    });
  }, SESSION_PING_MS);

  global.addEventListener('pagehide', releaseSession);

  // ── audio ─────────────────────────────────────────────────────────────────

  function audioUrl() {
    var scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    return scheme + '://' + location.hostname + ':' + AUDIO_WS_PORT +
           '/audiows?token=' + encodeURIComponent(sessionToken());
  }

  function openAudio() {
    if (session) return session;
    session = new Js8Aud1Transport.Aud1WebSocketSession({
      url: audioUrl(), WebSocketImpl: WebSocket, wallNow: function () { return Date.now(); }
    }).onStatus(function () { state(); });
    session.onSamples(onSamples);
    session.start();
    return session;
  }

  function closeAudio() {
    if (session) { session.stop(); session = null; }
  }

  var wasPtt = false;
  function onSamples(x) {
    // our own TX (the radio's audio path is duplex): skipped, and what comes
    // after it is a new over
    var ptt = !!(session && session.ptt);
    if (ptt) { wasPtt = true; return; }
    if (wasPtt) { wasPtt = false; newLine(); reset(150); }
    samples(x);
  }

  // ── the decoder (IonoSpotter's cw-palette.js) ─────────────────────────────

  var worker = null, wReady = false, wError = '', busy = false, reqId = 0, lastMs = 0;
  var fr = null;
  var ring = new Float32Array(RING * NB);
  var fN = 0, mute = 0, committed = 0, lastCharF = -1e9;
  var toneBin = 48, steady = 0, autoDone = false, snrNow = -Infinity;
  var flash = null, flashT = 0, runT = 0, stateT = 0;
  var gen = 0, pending = null;
  var cv = null, g = null, rowAcc = null, rowN = 0, span = 30;

  function samples(x) {
    if (!open || !fr) return;
    if (mute > 0) {
      if (x.length <= mute) { mute -= x.length; return; }
      x = x.subarray(mute);
      mute = 0;
    }
    var done = fr.push(x);
    for (var i = 0; i < done.length; i++) {
      ring.set(done[i], (fN % RING) * NB);
      fN++;
      strip(done[i]);
    }
  }

  function reset(gapMs) {
    gen++;
    fN = 0; committed = 0; lastCharF = -1e9;
    if (fr) fr.reset();
    mute = Math.round((gapMs || 0) / 1000 * RATE);
    toneBin = toneBinOf(pitch()); steady = 0;
    tentative('');
  }

  // the pitch moved (read from the radio): the decoder starts on it again
  function retarget() {
    toneBin = toneBinOf(pitch()); steady = 0;
    overlay();
    state();
  }

  function passBins() {
    var bw = cfg().bandwidth, tone = pitch();
    var p0 = Math.max(LO_BIN, Math.ceil((tone - bw / 2) / BIN_HZ)), p1 = Math.min(HI_BIN, Math.floor((tone + bw / 2) / BIN_HZ));
    return [p0 - LO_BIN, Math.max(p0, p1) - LO_BIN];
  }
  function passMedian(m, frames) {
    var pb = passBins(), w = pb[1] - pb[0] + 1, v = new Float32Array(frames * w);
    for (var k = 0; k < frames; k++) v.set(m.subarray(k * NB + pb[0], k * NB + pb[1] + 1), k * w);
    v.sort();
    return Math.max(v[Math.floor(v.length / 2)], 1e-9);
  }

  // the loudest keyed bin near the pitch: per bin its 90th percentile over the
  // last 3 s against the passband's median; stays unless clearly louder (3 dB)
  function findTone() {
    var n = Math.min(fN, Math.round(3 / HOP_S));
    if (n < 40) return { bin: toneBin, snr: -Infinity };
    var tb = toneBinOf(pitch());
    var half = Math.min(SEARCH_HZ, cfg().bandwidth / 2 - 25) / BIN_HZ;
    var b0 = Math.max(LO_BIN + 1, Math.round(tb - half)), b1 = Math.min(HI_BIN - 1, Math.round(tb + half));
    var all = new Float32Array(n * NB), col = new Float32Array(n);
    for (var k = 0; k < n; k++) {
      var o = ((fN - n + k) % RING) * NB;
      all.set(ring.subarray(o, o + NB), k * NB);
    }
    var noise = passMedian(all, n);
    var best = toneBin, bestL = -1, curL = -1;
    for (var b = b0; b <= b1; b++) {
      for (k = 0; k < n; k++) col[k] = all[k * NB + b - LO_BIN];
      col.sort();
      var l = col[Math.floor(0.9 * (n - 1))];
      if (l > bestL) { bestL = l; best = b; }
      if (b === toneBin) curL = l;
    }
    if (best !== toneBin && curL > 0 && bestL < curL * 1.41) best = toneBin;
    return { bin: best, snr: 20 * Math.log10(Math.max(best === toneBin && curL > 0 ? curL : bestL, 1e-9) / noise) };
  }

  function schedule() {
    clearTimeout(runT);
    if (!open) return;
    runT = setTimeout(tick, Math.max(1000, 2 * lastMs));
  }

  function tick() {
    if (!open) return;
    if (busy || !wReady || fN < Math.round(2 / HOP_S)) { schedule(); state(); return; }
    var t = findTone();
    snrNow = t.snr;
    if (t.bin !== toneBin) { toneBin = t.bin; steady = 0; } else steady++;
    autotuneTick();
    var T = Math.min(fN, Math.round(WIN_S / HOP_S), RING);
    var f0 = fN - T, tile = new Float32Array(T * 3);
    for (var k = 0; k < T; k++) {
      var o = ((f0 + k) % RING) * NB + toneBin - LO_BIN;
      tile[k * 3] = ring[o - 1]; tile[k * 3 + 1] = ring[o]; tile[k * 3 + 2] = ring[o + 1];
    }
    var mid = new Float32Array(T);
    for (k = 0; k < T; k++) mid[k] = tile[k * 3 + 1];
    mid.sort();
    var thr = Math.sqrt(Math.max(mid[Math.floor(0.2 * (T - 1))], 1e-9) * Math.max(mid[Math.floor(0.95 * (T - 1))], 1e-9));
    DeepCwNet.normalize(tile);
    busy = true;
    var id = ++reqId;
    pending = { id: id, f0: f0, T: T, gen: gen, bin: toneBin, thr: thr };
    worker.postMessage({ id: id, tile: tile, T: T }, [tile.buffer]);
    state();
  }

  function result(d) {
    if (d.ready) { wReady = true; state(); return; }
    if (d.error && d.id == null) { wError = d.error; state(); return; }
    busy = false;
    var p = pending;
    pending = null;
    if (d.error) { wError = d.error; state(); schedule(); return; }
    lastMs = d.ms || 0;
    if (!p || p.id !== d.id || !open || p.gen !== gen) { schedule(); return; }
    var chars = d.chars.map(function (c) {
      return { ch: c.ch, p: c.p, a: p.f0 + 2 * c.start, b: p.f0 + 2 * c.end + 1 };
    });
    var cut = p.f0 + p.T - Math.round(MARGIN_S / HOP_S), i, c;
    for (i = 0; i < chars.length; i++) { c = chars[i]; if (c.a < cut && c.b > cut) cut = c.b; }
    var fresh = [], tail = [];
    for (i = 0; i < chars.length; i++) {
      c = chars[i];
      var m = (c.a + c.b) / 2;
      if (m < committed) continue;
      (m < cut ? fresh : tail).push(c);
    }
    if (cut > committed) committed = cut;
    fresh.forEach(function (ch) { write(ch, p); });
    tentative(tail.map(function (ch) { return ch.ch; }).join(''));
    schedule();
  }

  // ── the text ──────────────────────────────────────────────────────────────

  function rxEl() { return document.getElementById('cwPanelRx'); }
  function bodyEl() { return document.getElementById('cwPanelBody'); }

  function silence(a, b, p) {
    var from = Math.max(a, fN - RING + 1, 0);
    var run = 0, best = from > a ? Infinity : 0;
    for (var f = from; f < b; f++) {
      if (ring[(f % RING) * NB + p.bin - LO_BIN] < p.thr) { run++; if (run > best) best = run; } else run = 0;
    }
    return best * HOP_S;
  }

  function lastChar() { var t = bodyEl().textContent; return t.slice(-1); }

  function write(c, p) {
    var rx = rxEl(), body = bodyEl();
    var atEnd = rx.scrollHeight - rx.scrollTop - rx.clientHeight < 24;
    // 2.5 s or more of key-up since the last character: a new line; 0.75 s a
    // space, if the network gave none (it has no right context at an end)
    var tail = lastChar();
    var quiet = tail && tail !== '\n' && c.ch !== ' ' ? silence(lastCharF, c.a, p) : 0;
    if (quiet > 2.5) body.appendChild(document.createTextNode('\n'));
    else if (quiet > 0.75 && tail !== ' ') body.appendChild(document.createTextNode(' '));
    var last = lastChar();
    if (c.ch === ' ' && (!last || last === ' ' || last === '\n')) return;
    lastCharF = c.b;
    if (c.ch === ' ') { body.appendChild(document.createTextNode(' ')); return; }
    var s = document.createElement('span');
    s.textContent = c.ch;
    s.className = 'cw-ch' + (c.p < 0.8 ? (c.p < 0.5 ? ' lo' : ' mid') : '');
    body.appendChild(s);
    while (body.textContent.length > MAX_TEXT && body.firstChild) body.removeChild(body.firstChild);
    if (atEnd) rx.scrollTop = rx.scrollHeight;
  }

  function newLine() {
    var body = bodyEl();
    if (!body) return;
    var last = lastChar();
    if (last && last !== '\n') body.appendChild(document.createTextNode('\n'));
  }

  function tentative(t) {
    var s = document.getElementById('cwPanelTail');
    if (s && s.textContent !== t) s.textContent = t;
  }

  function clearText() {
    bodyEl().textContent = '';
    tentative('');
  }

  // A click on a decoded word: the run of letters around the character hit.
  var pendingField = null;
  function onRxPointerDown() {
    pendingField = global.LogRadio && global.LogRadio.focusedField ? global.LogRadio.focusedField() : null;
  }
  function wordAt(span) {
    var word = span.textContent, n;
    for (n = span.previousSibling; n && n.nodeType === 1 && n.classList.contains('cw-ch'); n = n.previousSibling)
      word = n.textContent + word;
    for (n = span.nextSibling; n && n.nodeType === 1 && n.classList.contains('cw-ch'); n = n.nextSibling)
      word += n.textContent;
    return word;
  }
  function onRxClick(e) {
    var span = e.target.closest && e.target.closest('.cw-ch');
    if (!span || !bodyEl().contains(span)) return;
    var selection = global.getSelection ? global.getSelection() : null;
    if (selection && !selection.isCollapsed) return;
    var word = wordAt(span).replace(/[^A-Z0-9/?.,-]/g, '');
    if (!word || !global.LogRadio || !global.LogRadio.insertWord) return;
    global.LogRadio.insertWord(word, lanSlot, pendingField);
    pendingField = null;
  }
  function onRxOver(e) {
    var span = e.target.closest && e.target.closest('.cw-ch');
    var rx = rxEl();
    Array.prototype.forEach.call(rx.querySelectorAll('.cw-ch.hover'), function (n) { n.classList.remove('hover'); });
    if (!span) return;
    var n;
    span.classList.add('hover');
    for (n = span.previousSibling; n && n.nodeType === 1 && n.classList.contains('cw-ch'); n = n.previousSibling) n.classList.add('hover');
    for (n = span.nextSibling; n && n.nodeType === 1 && n.classList.contains('cw-ch'); n = n.nextSibling) n.classList.add('hover');
  }

  // ── tuning ────────────────────────────────────────────────────────────────

  // Moves the dial so a signal now heard dHz above the pitch sits on it.
  // CW is USB-like (dial up = tone down), CW-R LSB-like.
  function retuneBy(dHz) {
    if (!(radio.frequency > 0) || !isCw(radio.mode)) return false;
    var hz = Math.round(radio.frequency + (reversed() ? -dHz : dHz));
    fetch('/cmd?radio=lan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'setFrequency', frequency: String(hz) })
    }).catch(function () {});
    radio.frequency = hz;          // the next poll's answer is ours, not a new station
    autoDone = true;
    reset(400);                    // the audio of before is still on its way
    return true;
  }

  // the dial moved by someone else (knob, band map, a spot): another station
  function tuned() {
    autoDone = false;
    if (!open) return;
    newLine();
    reset(300);
  }

  function autotuneTick() {
    if (autoDone || !cfg().autotune) return;
    var off = toneBin - toneBinOf(pitch());
    if (steady >= 2 && snrNow >= 10) {
      autoDone = true;
      if (off && retuneBy(off * BIN_HZ)) say('autotune ' + (off > 0 ? '+' : '−') + Math.abs(off * BIN_HZ) + ' Hz');
    }
  }

  function runAutotune() {
    var off = toneBin - toneBinOf(pitch());
    if (!isCw(radio.mode)) { say('the radio is not in CW', true); return; }
    if (!(snrNow >= 6)) { say('no keyed signal near the pitch', true); return; }
    if (!off) { say('on the pitch'); return; }
    if (retuneBy(off * BIN_HZ)) say('autotune ' + (off > 0 ? '+' : '−') + Math.abs(off * BIN_HZ) + ' Hz');
  }

  // ── the strip: the audio around the pitch (IonoSpotter's colours) ─────────

  var LUT = (function () {
    var stops = [[0, [0, 0, 12]], [0.15, [0, 24, 90]], [0.35, [0, 80, 200]], [0.55, [0, 200, 200]],
                 [0.72, [210, 225, 0]], [0.86, [255, 120, 0]], [1, [255, 255, 255]]];
    var lut = new Uint8ClampedArray(256 * 3);
    for (var i = 0; i < 256; i++) {
      var t = i / 255, k = 0;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      var t0 = stops[k][0], c0 = stops[k][1], t1 = stops[k + 1][0], c1 = stops[k + 1][1], f = (t - t0) / (t1 - t0);
      for (var j = 0; j < 3; j++) lut[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * f;
    }
    return lut;
  }());

  function strip(m) {
    if (!g) return;
    if (!rowAcc) rowAcc = new Float32Array(NB);
    for (var b = 0; b < NB; b++) rowAcc[b] = Math.max(rowAcc[b], m[b]);
    if (++rowN < 4) return;                          // a row each 60 ms
    rowN = 0;
    var W = cv.width, H = cv.height;
    g.drawImage(cv, 0, 0, W, H - 1, 0, 1, W, H - 1);
    var row = g.createImageData(W, 1), mx = 1e-9, floor = passMedian(rowAcc, 1);
    for (b = 0; b < NB; b++) mx = Math.max(mx, rowAcc[b]);
    span = Math.max(30, span * 0.98, 20 * Math.log10(mx / floor));
    for (var x = 0; x < W; x++) {
      var bb = Math.min(NB - 1, Math.floor((x / W) * NB));
      var db = 20 * Math.log10(Math.max(rowAcc[bb], 1e-9) / floor);
      var v = Math.max(0, Math.min(1, (db + 6) / (span + 6)));
      var i = Math.round(v * 255) * 3;
      row.data[x * 4] = LUT[i]; row.data[x * 4 + 1] = LUT[i + 1]; row.data[x * 4 + 2] = LUT[i + 2];
      row.data[x * 4 + 3] = 255;
    }
    g.putImageData(row, 0, 0);
    rowAcc.fill(0);
    overlay();
  }

  function binX(b, W) { return ((b - LO_BIN + 0.5) / NB) * W; }

  function overlay() {
    if (!el) return;
    var o = document.getElementById('cwPanelOverlay'), box = document.getElementById('cwPanelStrip');
    var W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    if (o.width !== W || o.height !== H) { o.width = W; o.height = H; }
    var og = o.getContext('2d');
    og.clearRect(0, 0, W, H);
    var bw = cfg().bandwidth, tone = pitch();
    var lo = binX((tone - bw / 2) / BIN_HZ - 0.5, W), hi = binX((tone + bw / 2) / BIN_HZ - 0.5, W);
    og.fillStyle = 'rgba(5,9,14,.6)';
    og.fillRect(0, 0, Math.max(0, lo), H); og.fillRect(hi, 0, Math.max(0, W - hi), H);
    var xt = Math.round(binX(tone / BIN_HZ, W)) + 0.5, xd = Math.round(binX(toneBin, W)) + 0.5;
    og.setLineDash([3, 3]); og.strokeStyle = '#ffc440'; og.beginPath(); og.moveTo(xt, 0); og.lineTo(xt, H); og.stroke();
    og.setLineDash([]); og.strokeStyle = '#39d98a'; og.lineWidth = 2;
    og.beginPath(); og.moveTo(xd, 0); og.lineTo(xd, 6); og.moveTo(xd, H - 6); og.lineTo(xd, H); og.stroke();
    og.lineWidth = 1;
  }

  // ── the head ──────────────────────────────────────────────────────────────

  function say(text, bad) {
    flash = { text: text, bad: !!bad };
    clearTimeout(flashT);
    flashT = setTimeout(function () { flash = null; state(); }, 3000);
    state();
  }

  function state() {
    if (!el) return;
    var s = document.getElementById('cwPanelState'), text, bad = false;
    var live = sessionHeld && session && session.hello;
    if (flash) { text = flash.text; bad = flash.bad; }
    else if (wError) { text = 'DeepCW: ' + wError; bad = true; }
    else if (!wReady) text = 'loading DeepCW…';
    else if (!sessionHeld) text = 'no audio';
    else if (!live) text = 'connecting…';
    else if (!isCw(radio.mode)) { text = (radio.mode || '?') + ' — not CW'; bad = true; }
    else {
      var f = radio.frequency + (reversed() ? -1 : 1) * (toneBin - toneBinOf(pitch())) * BIN_HZ;
      text = (f > 0 ? (f / 1000).toFixed(2) + ' kHz' : radio.mode) +
        (Number.isFinite(snrNow) && snrNow > 0 ? ' · ' + Math.round(snrNow) + ' dB' : '');
    }
    if (s.textContent !== text) s.textContent = text;
    s.classList.toggle('at-bad', bad);
    s.title = 'Pitch ' + pitch() + ' Hz ' + (radioPitch ? '(read from the radio)' : '(⚙ — the radio did not say)') +
      (lastMs ? ' · DeepCW ' + (lastMs / 1000).toFixed(1) + ' s a window' : '');
    var a = document.getElementById('cwPanelAuto');
    a.classList.toggle('at-green', toneBin === toneBinOf(pitch()) && snrNow >= 10);
  }

  function renderBusy(owner) {
    if (!el) return;
    document.getElementById('cwPanelBusy').hidden = sessionHeld;
    if (!sessionHeld && typeof owner === 'string')
      document.getElementById('cwPanelBusyWhere').textContent = owner ? 'held by ' + owner : '';
    state();
  }

  // ── markup ────────────────────────────────────────────────────────────────

  var CSS =
    '.cw-panel{min-width:' + MIN_W + 'px;min-height:' + MIN_H + 'px}' +
    '.cw-panel-sub{font-weight:400;color:var(--muted)}' +
    '.cw-panel-set{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;padding:4px 8px;border-bottom:1px solid var(--line);' +
      'font:11px/1.4 var(--font-mono);color:var(--muted);flex:none}' +
    '.cw-panel-set[hidden]{display:none}' +
    '.cw-panel-set select,.cw-panel-set input[type=number]{font:inherit;background:var(--panel2);color:var(--text);border:1px solid var(--line);padding:0 2px}' +
    '.cw-panel-set input[type=number]{width:4.5em}' +
    '.cw-panel-set button{border:1px solid var(--line);border-radius:999px;padding:1px 6px;background:var(--panel2);color:var(--muted);font:700 9px/1.5 var(--font-mono);cursor:pointer}' +
    '.cw-panel-strip{position:relative;height:56px;flex:none;background:#01030d;cursor:crosshair;border-bottom:1px solid var(--line)}' +
    '.cw-panel-strip canvas{display:block;width:100%;height:100%;image-rendering:pixelated}' +
    '.cw-panel-strip canvas.cw-ov{position:absolute;inset:0;pointer-events:none;image-rendering:auto}' +
    '.cw-panel-rx{flex:1;min-height:0;overflow-y:auto;padding:4px 8px 6px;background:var(--panel2);user-select:text;' +
      'font:15px/1.45 var(--font-mono);color:var(--text);white-space:pre-wrap;word-break:break-word}' +
    '.cw-panel-rx .cw-ch{cursor:pointer}.cw-panel-rx .cw-ch.mid{opacity:.75}.cw-panel-rx .cw-ch.lo{opacity:.5}' +
    '.cw-panel-rx .cw-ch.hover{color:var(--cyan);text-decoration:underline}' +
    '.cw-panel-tail{color:var(--muted);opacity:.7}' +
    '.cw-panel .rtty-panel-busy{top:110px}' +
    '.cw-panel-gear{background:none;border:none;color:var(--muted);font:13px/1 var(--font-mono);padding:1px 3px;cursor:pointer}' +
    '.cw-panel-gear:hover{color:var(--text)}';

  function build() {
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    el = document.createElement('div');
    el.className = 'rtty-panel cw-panel';
    el.id = 'cwPanel';
    el.style.height = clampSize() + 'px';
    el.style.width = clampWidth() + 'px';
    el.innerHTML =
      '<div class="rtty-panel-head" id="cwPanelHead">' +
        '<span class="rtty-panel-title">CW</span>' +
        '<span class="cw-panel-sub" title="e04\'s DeepCW (deepcw.cc) narrow network, in this browser">DeepCW</span>' +
        '<button type="button" class="rtty-panel-autotune" id="cwPanelAuto" title="AUTOTUNE: move the dial so the keyed ' +
          'signal sits on the radio\'s CW pitch (once by itself after each retune, if ⚙ says so)">AUTOTUNE</button>' +
        '<button type="button" class="rtty-panel-clean" id="cwPanelClear" title="Clear the text">CLEAR</button>' +
        '<span class="rtty-panel-state" id="cwPanelState"></span>' +
        '<button type="button" class="cw-panel-gear" id="cwPanelGear" title="The palette\'s settings (kept in this browser)" aria-label="settings">⚙</button>' +
        '<button type="button" class="rtty-panel-close" id="cwPanelClose" title="Close (releases the radio audio)">×</button>' +
      '</div>' +
      '<div class="cw-panel-set" id="cwPanelSet" hidden>' +
        '<label>Passband <select data-p="bandwidth">' + [250, 300, 400, 500, 700].map(function (v) {
          return '<option value="' + v + '">' + v + ' Hz</option>'; }).join('') + '</select></label>' +
        '<label title="Put a keyed signal on the pitch once after each retune"><input type="checkbox" data-p="autotune"> autotune</label>' +
        '<label title="The radio\'s CW pitch, used when the radio does not answer CI-V 14 09">pitch <input type="number" min="' +
          PITCH_MIN + '" max="' + PITCH_MAX + '" step="5" data-p="pitch"> Hz</label>' +
        '<button type="button" id="cwPanelDefaults" title="Forget this browser\'s choices">defaults</button>' +
      '</div>' +
      '<div class="cw-panel-strip" id="cwPanelStrip" title="The audio around the CW pitch (yellow), the bin decoded green. Click: put that signal on the pitch.">' +
        '<canvas id="cwPanelCanvas" width="' + (NB * 4) + '" height="56"></canvas><canvas class="cw-ov" id="cwPanelOverlay"></canvas></div>' +
      '<div class="cw-panel-rx" id="cwPanelRx" aria-live="polite" title="Click a word: Call / Exch (whichever had the caret)">' +
        '<span id="cwPanelBody"></span><span class="cw-panel-tail" id="cwPanelTail" ' +
          'title="Not decided yet: the next window may read it differently"></span></div>' +
      '<section class="rtty-panel-busy" id="cwPanelBusy" hidden role="alert">' +
        '<b>The radio is driven from somewhere else</b>' +
        '<p>One radio, one operator: JS8Call-ICOM, WSPR, Mercury, RTTY-ICOM, JTTY and ' +
           'the CW palette all listen through a single audio link.</p>' +
        '<p id="cwPanelBusyWhere" class="session-busy-where"></p>' +
        '<button id="cwPanelTakeover" type="button">TAKE THE SESSION OVER HERE</button>' +
      '</section>';
    document.body.appendChild(el);

    cv = document.getElementById('cwPanelCanvas');
    g = cv.getContext('2d');
    g.fillStyle = '#01030d'; g.fillRect(0, 0, cv.width, cv.height);
    fr = DeepCwNet.frames(LO_BIN, HI_BIN);

    el.addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
    mountDrag(document.getElementById('cwPanelHead'));
    document.getElementById('cwPanelClose').addEventListener('click', function () { setOpen(false); });
    document.getElementById('cwPanelTakeover').addEventListener('click', function () { claimSession(true); });
    document.getElementById('cwPanelAuto').addEventListener('click', runAutotune);
    document.getElementById('cwPanelClear').addEventListener('click', clearText);
    var rx = document.getElementById('cwPanelRx');
    rx.addEventListener('pointerdown', onRxPointerDown);
    rx.addEventListener('click', onRxClick);
    rx.addEventListener('mouseover', onRxOver);
    rx.addEventListener('mouseleave', onRxOver);
    var stripBox = document.getElementById('cwPanelStrip');
    stripBox.addEventListener('mousedown', function (e) { e.preventDefault(); });
    stripBox.addEventListener('click', function (e) {
      var r = stripBox.getBoundingClientRect();
      var hz = (LO_BIN + ((e.clientX - r.left) / r.width) * NB - 0.5) * BIN_HZ;
      if (!retuneBy(Math.round(hz - pitch()))) say('the radio is not in CW', true);
    });

    var set = document.getElementById('cwPanelSet');
    var fill = function () {
      var c = cfg();
      Array.prototype.forEach.call(set.querySelectorAll('[data-p]'), function (i) {
        if (i.type === 'checkbox') i.checked = !!c[i.dataset.p]; else i.value = String(c[i.dataset.p]);
      });
    };
    document.getElementById('cwPanelGear').addEventListener('click', function () { set.hidden = !set.hidden; if (!set.hidden) fill(); });
    set.addEventListener('change', function (e) {
      var i = e.target.closest('[data-p]');
      if (!i) return;
      prefs[i.dataset.p] = i.type === 'checkbox' ? i.checked : Number(i.value);
      save();
      fill();
      if (i.dataset.p === 'pitch' && !radioPitch) retarget();
      overlay();
    });
    document.getElementById('cwPanelDefaults').addEventListener('click', function () {
      prefs = {}; save(); fill(); if (!radioPitch) retarget(); overlay();
    });

    if (global.ResizeObserver) {
      new ResizeObserver(function () {
        if (!open || !el) return;
        height = el.offsetHeight;
        width = el.offsetWidth;
        syncGap();
        overlay();
        save();
      }).observe(el);
    }
  }

  function startWorker() {
    if (worker || wError) return;
    try {
      worker = new Worker('/deepcw-worker.js?v=' + DEEPCW_WORKER_REV);
      worker.onmessage = function (ev) { result(ev.data || {}); };
      worker.onerror = function (e) { wError = e.message || 'the worker failed'; busy = false; state(); };
    } catch (e) {
      wError = 'no Web Worker here';
    }
  }

  // ── open / close ──────────────────────────────────────────────────────────

  function setOpen(v) {
    var wanted = !!v;
    if (wanted && lanReady === false) return;
    if (wanted === open && el) return;
    open = wanted;
    var handover = 0;
    if (open) {
      ['RttyPanel', 'JttyPanel'].forEach(function (name) {
        var p = global[name];
        if (p && p.isOpen && p.isOpen()) { p.setOpen(false); handover = HANDOVER_MS; }
      });
    }
    if (open && !el) build();
    if (open && global.raisePalette) global.raisePalette(el);
    if (el) el.style.display = open ? '' : 'none';
    if (btn) btn.classList.toggle('btn-trx-active', open);
    if (open) {
      startWorker();
      place();
      reset(0);
      autoDone = false;
      overlay();
      renderBusy('');
      if (handover) scheduleSessionRetry(handover);
      else claimSession(false);
      pollState();
      schedule();
      clearInterval(stateT);
      stateT = setInterval(state, 500);
    } else {
      if (sessionRetryTimer) { clearTimeout(sessionRetryTimer); sessionRetryTimer = null; }
      clearTimeout(statePollTimer);
      clearTimeout(runT);
      clearInterval(stateT);
      releaseSession();
    }
    save();
  }

  function mount() {
    btn = document.getElementById('btnCwPopup');
    if (!btn) return;
    load();
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function () { setOpen(!open); });

    global.addEventListener('resize', function () {
      if (!el || !open) return;
      el.style.height = clampSize() + 'px';
      el.style.width = clampWidth() + 'px';
      place();
      overlay();
      save();
    });

    LanGate.read(document).then(function (outcome) {
      lanReady = !!(outcome && outcome.ready);
      lanSlot = (outcome && outcome.slot) || 0;
      if (lanReady) {
        // a remembered open state, unless another audio palette came back open
        var other = (global.RttyPanel && global.RttyPanel.isOpen()) || (global.JttyPanel && global.JttyPanel.isOpen());
        if (open && !other) { open = false; setOpen(true); }
        else open = false;
      } else if (open) { open = false; save(); }
    }).catch(function () { lanReady = false; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  global.CwPanel = {
    setOpen: setOpen,
    isOpen: function () { return open; },
    lanReady: function () { return lanReady; },
    holdsSession: function () { return sessionHeld && !!session && !!session.hello; },
    newLine: newLine,
    // tools/log-cw-panel-smoke.js: RX audio (8 kHz) as if from the link
    testFeed: function (x) { samples(x); },
    getState: function () {
      return { open: open, sessionHeld: sessionHeld, pitch: pitch(), radioPitch: radioPitch, toneBin: toneBin,
               ready: wReady, error: wError, mode: radio.mode, frequency: radio.frequency,
               text: el ? bodyEl().textContent : '', tail: el ? document.getElementById('cwPanelTail').textContent : '' };
    }
  };

}(window));
