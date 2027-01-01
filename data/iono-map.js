'use strict';
/**
 * iono-map.js — IonoSpotter's map in a floating palette (dxc.html, QRPlog)
 *
 * The map is the spotter's own page in an iframe (its linkmap.html), so its
 * layers, filters and drawing come from there and none of it lives here. The
 * two talk by window.postMessage (IonoSpotter's docs/LINK.md):
 *   map  -> "ready", "hello", "error"
 *           "pick"  {button, call, hz}  a station clicked, 0/1/2 = left/middle/right
 *           "shown" {spots: [{call, band, hz}]}  the stations on the map now
 *   here -> "hello"  {app, call}        call: fills in the spotter's sign-in
 *           "worked" {spots}            those of "shown" in the active log on
 *                                       that band; the map greys them
 * The log itself never leaves the browser, only the answer about calls shown.
 *
 * A pick does what a click on kHz does in the DX cluster: left TRX1, middle
 * TRX2, right TRX3, and the call goes to QRPlog's Call with the caret.
 *
 * In QRPlog's split view the DX cluster (an iframe) opens the log's palette.
 * SETUP -> DX Cluster turns it on (/dxcinfo "ionomap" = the address).
 */
(function (global) {
  var MIN_W = 180, MIN_H = 200, WAIT_MS = 12000, LOG_MS = 10000;
  var BANDS = [[1800, 2000], [3500, 4000], [5250, 5450], [7000, 7300], [10100, 10150], [14000, 14350], [18068, 18168],
               [21000, 21450], [24890, 24990], [28000, 29700], [50000, 54000]];
  var CSS =
    '.imap{position:fixed;z-index:94;display:flex;flex-direction:column;background:var(--sunken);border:1px solid var(--green-line);' +
      'box-shadow:0 6px 22px rgba(0,0,0,.7);color:var(--green);font:12px/1.3 ui-monospace,SFMono-Regular,Consolas,Monaco,monospace}' +
    '.imap[hidden]{display:none}' +
    '.imap-hd{display:flex;align-items:center;gap:var(--s3);padding:var(--s1) var(--s1) var(--s1) var(--s2);background:var(--green-bg);border-bottom:1px solid var(--green-line);cursor:move;user-select:none;touch-action:none}' +
    '.imap-hd b{color:var(--text)}.imap-hd span{flex:1;color:var(--green);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.imap-hd button{font:inherit;line-height:16px;padding:0 var(--s2);min-height:0;background:var(--green-bg);color:var(--green);border:1px solid var(--green-line);border-radius:0;cursor:pointer}' +
    '.imap-bd{position:relative;flex:1;min-height:0}.imap iframe{display:block;width:100%;height:100%;border:0}' +
    '.imap.drag iframe{pointer-events:none}' +
    '.imap-msg{position:absolute;inset:0;padding:var(--s4);overflow:auto;background:var(--sunken);color:var(--amber);user-select:text}.imap-msg[hidden]{display:none}' +
    '.imap-sz{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;touch-action:none;' +
      'background:linear-gradient(135deg,transparent 50%,#285230 50%)}';

  var info = {}, url = '', origin = '', key = '', el = null, frame = null, st = {}, live = false, waitT = 0, logT = 0;
  var shown = [], lastWorked = '';

  function load() {
    try { st = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { st = {}; }
  }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(st)); } catch (e) { /* private window */ }
  }
  function isOpen() { return !!el && !el.hidden; }
  function post(type, body) {
    if (!frame || !frame.contentWindow) return;
    body.ionospotter = 1;
    body.type = type;
    frame.contentWindow.postMessage(body, origin);
  }

  // ── the palette ─────────────────────────────────────────────────────────
  function place() {
    var W = global.innerWidth, H = global.innerHeight;
    var w = Math.max(MIN_W, Math.min(st.w || 420, W - 8)), h = Math.max(MIN_H, Math.min(st.h || 446, H - 8));
    var x = st.x == null ? W - w - 8 : st.x, y = st.y == null ? 40 : st.y;
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    // the head stays within reach whatever the window shrank to
    el.style.left = Math.max(0, Math.min(x, W - 60)) + 'px';
    el.style.top = Math.max(0, Math.min(y, H - 24)) + 'px';
  }
  // the head moves it, the corner sizes it; the iframe must not take the pointer meanwhile
  function drag(handle, move) {
    var from = null;
    handle.addEventListener('pointerdown', function (e) {
      if (e.button || (e.target.closest && e.target.closest('button'))) return;
      from = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      el.classList.add('drag');
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener('pointermove', function (e) {
      if (from) { move(from, e.clientX - from.x, e.clientY - from.y); place(); }
    });
    function end() {
      if (!from) return;
      from = null;
      el.classList.remove('drag');
      save();
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }
  function build() {
    var s = document.createElement('style');
    s.textContent = CSS;
    document.head.appendChild(s);
    el = document.createElement('div');
    el.className = 'imap';
    el.hidden = true;
    el.innerHTML = '<div class="imap-hd"><b>IonoMap</b><span></span><button type="button" title="Close">&#10005;</button></div>' +
      '<div class="imap-bd"><div class="imap-msg" hidden></div></div><div class="imap-sz" title="Size"></div>';
    document.body.appendChild(el);
    el.querySelector('span').textContent = url.replace(/^https?:\/\//, '');
    var x = el.querySelector('button');
    x.addEventListener('mousedown', function (e) { e.preventDefault(); });   // the caret stays in the log
    x.addEventListener('click', close);
    drag(el.querySelector('.imap-hd'), function (f, dx, dy) { st.x = Math.max(0, f.l + dx); st.y = Math.max(0, f.t + dy); });
    drag(el.querySelector('.imap-sz'), function (f, dx, dy) { st.x = f.l; st.y = f.t; st.w = Math.max(MIN_W, f.w + dx); st.h = Math.max(MIN_H, f.h + dy); });
    global.addEventListener('resize', function () { if (isOpen()) place(); });
    // A click inside the map takes the keyboard into the iframe. The caret goes
    // back to the log at once, unless the spotter is asking for a sign-in.
    global.addEventListener('blur', function () {
      setTimeout(function () {
        if (live && frame && document.activeElement === frame && global.LogRadio && LogRadio.restoreCaret) LogRadio.restoreCaret();
      }, 0);
    });
  }
  function message(text) {
    var m = el.querySelector('.imap-msg');
    m.textContent = text;
    m.hidden = !text;
  }
  function open() {
    if (!url) return;
    if (!el) build();
    el.hidden = false;
    place();
    if (!frame) {
      frame = document.createElement('iframe');
      frame.title = 'IonoSpotter map';
      frame.src = url + '/linkmap.html';
      el.querySelector('.imap-bd').insertBefore(frame, el.querySelector('.imap-msg'));
      // a page that refuses the frame says nothing: no "ready", no error event
      waitT = setTimeout(function () {
        message('No map from ' + url + '. Either it does not answer, or it does not allow this page yet: in IonoSpotter open ' +
          'Settings → Spots out → Link, add ' + location.origin + ' to "Applications that may link", save, and open the map again. ' +
          'It needs an IonoSpotter that has linkmap.html.');
      }, WAIT_MS);
      logT = setInterval(sendWorked, LOG_MS);
    }
    st.open = true;
    save();
    changed();
  }
  function close() {
    if (!el) return;
    el.hidden = true;
    clearTimeout(waitT);
    clearInterval(logT);
    if (frame) frame.remove();                 // no polling, no seat held at the spotter
    frame = null;
    live = false;
    shown = [];
    message('');
    st.open = false;
    save();
    changed();
  }
  function changed() { global.dispatchEvent(new CustomEvent('ionomap')); }

  // ── the log: which of the calls shown are worked on their band ────────────
  function bandOf(khz) {
    for (var i = 0; i < BANDS.length; i++) if (khz >= BANDS[i][0] && khz <= BANDS[i][1]) return i + 1;
    return 0;
  }
  function sendWorked() {
    if (!shown.length || !global.LogDB || document.hidden) return;
    LogDB.getSetting('activeLogId', null).then(function (id) { return id ? LogDB.getQsosForLog(id) : []; }).then(function (qsos) {
      var done = {};
      qsos.forEach(function (q) {
        var b = q && !q.deleted && bandOf(LogDB.hzOf(q) / 1000);
        if (b) done[String(q.call || '').trim().toUpperCase() + '|' + b] = 1;
      });
      var hit = shown.filter(function (s) { return done[String(s.call).toUpperCase() + '|' + bandOf(s.hz / 1000)]; })
        .map(function (s) { return { call: s.call, band: s.band }; });
      var k = JSON.stringify(hit);
      if (k === lastWorked) return;
      lastWorked = k;
      post('worked', { spots: hit });
    }).catch(function () {});
  }

  // ── a station clicked ─────────────────────────────────────────────────────
  function send(path, body) {
    fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(function () {});
  }
  function pick(m) {
    var trx = m.button === 1 ? 2 : m.button === 2 ? 3 : 1, hz = Math.round(Number(m.hz));
    var call = String(m.call || '').trim().toUpperCase();
    if (!(hz > 0) || !/^[A-Z0-9/]{2,20}$/.test(call)) return;
    if (trx === 1) send('/cmd', { type: 'setFrequency', reqId: 'dxc-1', frequency: String(hz) });
    else if (trx === 2 ? info.trx2netid : info.trx3netid) send('/oi3/set-hz', { trx: trx, hz: hz });
    else return;
    if (global.LogRadio && LogRadio.workSpot) { LogRadio.workSpot(call, trx); return; }
    try {
      var ch = new BroadcastChannel('wifilt-dxc-action');
      ch.postMessage({ type: 'dxc-tune', callsign: call, trx: trx });
      ch.close();
    } catch (e) { /* no log to tell */ }
  }

  global.addEventListener('message', function (e) {
    var m = e.data;
    if (!frame || e.source !== frame.contentWindow || e.origin !== origin || !m || m.ionospotter !== 1) return;
    if (m.type === 'ready') {
      clearTimeout(waitT);
      message('');
      live = false;
      lastWorked = '';
      post('hello', { app: 'WIFILT', call: info.callsign || '' });
    } else if (m.type === 'shown' && Array.isArray(m.spots)) {
      live = true;
      shown = m.spots.slice(0, 2000);
      sendWorked();
    } else if (m.type === 'error') live = false;
    else if (m.type === 'pick') pick(m);
  });

  // a QSO logged in this page greys its station at once, one from elsewhere within LOG_MS
  if (global.LogDB && LogDB.onQsoWrite) LogDB.onQsoWrite(function () { if (isOpen()) setTimeout(sendWorked, 100); });

  global.IonoMap = {
    // i: /dxcinfo; where: whose place and size it keeps ("log", "dxc"; "" = never by itself)
    setup: function (i, where) {
      info = i;
      url = String(i.ionomap || '').replace(/\/+$/, '');
      try { origin = new URL(url).origin; } catch (e) { url = ''; return; }
      key = 'wifilt-iono-map-' + (where || 'pane');
      load();
      if (where && st.open) open();
    },
    open: open, close: close, isOpen: isOpen,
    toggle: function () { if (isOpen()) close(); else open(); }
  };
})(window);
