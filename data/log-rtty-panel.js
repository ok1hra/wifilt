'use strict';
/**
 * log-rtty-panel.js — RTTY-ICOM, on the contest log
 *
 * A small movable palette carrying the minimum of RTTY-ICOM that a contest
 * operator actually watches while logging: the waterfall, the live spectrum,
 * and the decoded text. Both edges are dragged (width since §21, for the
 * two-column RX tape); everything added goes to the RX log.
 *
 * WHY IT EXISTS AT ALL. Clicking a decoded word in the RTTY pop-up hands it to
 * QRPLog and puts the caret in Call or Exch -- and then the operator's Enter
 * goes to the POP-UP, because that is the window the click left focused. The
 * word arrives, the cursor does not, and the whole point of clicking a word is
 * that Enter then sends the macro which is next in the QSO. Focusing the log
 * window from the pop-up would fix the keyboard and break the eyes: it raises
 * QRPLog OVER the pop-up, hiding the waterfall exactly when it is being
 * watched. In one document the problem does not exist.
 *
 * Three rules shape everything here:
 *
 * 1. It must never take the keyboard away from the log. Buttons cancel their
 *    own mousedown (pa-panel.js's rule). The RX log cannot do the same --
 *    cancelling mousedown there would kill text selection -- so it captures
 *    the target field on POINTERDOWN, before the browser moves focus, and
 *    hands the word to that captured field afterwards. A click that turns out
 *    to be a drag-selection inserts nothing and takes no focus back, so
 *    Ctrl+C still works.
 *
 * 2. It is a full holder of the shared AUD1 session, or it is nothing. The
 *    interface has exactly ONE audio socket (wifilt.ino's AudioWsClient), so
 *    opening this palette takes the radio's audio from whatever holds it. It
 *    therefore claims the same js8lan.session lease JS8Call-ICOM/WSPR-Beacon/
 *    Mercury/RTTY-ICOM claim, shows the same "held elsewhere" card with the
 *    same TAKE OVER button, and -- crucially -- claims WITHOUT force when it
 *    is merely restoring a remembered open state, so reloading QRPLog never
 *    silently steals a running beacon.
 *
 * 3. No settings live here. Tone, shift, polarity, squelch, AFC, REVERSE,
 *    zoom and the gain calibration all stay on the full RTTY-ICOM page under
 *    the DATA tab; this palette reads the same stored settings and follows
 *    them live. What it owns is what is transient: what is being received,
 *    and what is going out right now.
 *
 * Everything that draws or decodes is shared with that page, not copied:
 * rtty-scope.js, rtty-rxlog.js, rtty-afsk-tx.js, rtty-afc.js, rtty-codec.js.
 *
 * Mounted with one script tag, carrying its own markup -- the pa-panel.js /
 * wake-lock.js pattern. Page-local by design: this belongs to QRPLog.
 */
(function (global) {

  var STORE_KEY = 'wifilt-rtty-panel';
  // Where the audio listener really is -- /ports.js; the PC build may have
  // moved it off the privileged 83.
  var AUDIO_WS_PORT = Number((global.WIFILT_PORTS || {}).audio) || 83;
  var RX_AUDIO_RATE = 8000, TX_AUDIO_RATE = 48000;
  var STATE_POLL_MS = 1000;
  var SESSION_PING_MS = 5000, SESSION_RETRY_MS = 3000, SESSION_PROBE_MS = 250;
  var SESSION_TOKEN_KEY = 'js8lan.session.token.v1';
  var RX_LOG_MAX_CHARS = 6000;   // a palette, not the page: less scrollback
  // 320 is spectrum.js's own minWidth, so the waterfall's backing store is
  // never stretched. At the 500-2700 Hz base window that is 6.9 Hz/px, and a
  // 170 Hz shift lands 25 px apart -- comfortably clickable. It is the default
  // AND the floor: since §21 the width can be dragged wider for the RX tape's
  // two columns (about 17 characters each at 320 px), never narrower. The
  // default stays narrow on purpose -- the operator already cut this palette
  // down once for taking more of the contest log than it had earned.
  var PANEL_W = 320;
  // The blocks above the RX log never change height, so the palette's own
  // height minus these two IS the decoded-text window -- which is what makes
  // "drag it taller, get more text" true rather than approximately true.
  var SCOPE_H = 81 + 2 + 64;   // live spectrum, the seam, waterfall
  var CHROME_H = 26;           // title bar plus the panel's own borders
  // Opens on about seven lines of text and grows from there (operator,
  // 2026-09-07: it used to open at twice this and took more of the contest log
  // than it had earned). The floor leaves under four lines, which is still a
  // readable exchange.
  var DEFAULT_H = SCOPE_H + CHROME_H + 128;
  var MIN_H = SCOPE_H + CHROME_H + 67;

  var open = false, pos = null, height = DEFAULT_H, width = PANEL_W;
  // px from the viewport's BOTTOM edge to the palette's bottom edge: the
  // vertical anchor everything else is derived from, see place(). `placed` is
  // the {y, h} place() last wrote, so syncGap() can tell the operator's own
  // moves from this file's.
  var gap = null, placed = null;
  // null until LanGate.read() has answered -- deliberately tri-state, so the
  // log's own button rule can tell "not configured" from "not asked yet" and
  // not flicker the button in on every page load.
  var el = null, btn = null, lanReady = null, lanSlot = 0;

  // ── stored geometry ───────────────────────────────────────────────────────
  //
  // Wrapped both ways: a private window refuses localStorage outright, and a
  // palette that throws on load would take the whole log's script with it.

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var v = JSON.parse(raw);
      if (v && typeof v === 'object') {
        open = !!v.open;
        if (typeof v.x === 'number' && typeof v.y === 'number') pos = { x: v.x, y: v.y };
        if (typeof v.height === 'number') height = v.height;
        if (typeof v.width === 'number') width = v.width;
        // Older stores hold only the top. They stay readable: place() derives
        // the gap from that top once, against the window it is opened in.
        if (typeof v.gap === 'number') gap = v.gap;
      }
    } catch (_) {}
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        open: open, x: pos ? pos.x : null, y: pos ? pos.y : null,
        height: height, width: width, gap: gap
      }));
    } catch (_) {}
  }

  // A stored position is only valid against the window it was stored in. Clamp
  // on every load and every resize, or a palette dragged to the right of a wide
  // screen is simply gone on a laptop, with no way to get it back.
  function clampSize() {
    var maxH = Math.max(MIN_H, global.innerHeight - 20);
    height = Math.min(Math.max(MIN_H, Math.round(height)), maxH);
    return height;
  }

  function clampWidth() {
    var maxW = Math.max(PANEL_W, global.innerWidth - 20);
    width = Math.min(Math.max(PANEL_W, Math.round(width)), maxW);
    return width;
  }

  // Where the palettes' ground is: the window's bottom edge, and on a touch
  // screen the top of the status bar, so none of them covers the entry fields
  // (log.js, paletteFloor()).
  function floorY() { return global.paletteFloor ? global.paletteFloor() : global.innerHeight; }

  function clamp(p) {
    if (!p) return p;
    var w = el ? el.offsetWidth : PANEL_W;
    var h = el ? el.offsetHeight : height;
    var maxX = Math.max(0, global.innerWidth - w);
    var maxY = Math.max(0, floorY() - h);
    return { x: Math.min(Math.max(0, p.x), maxX), y: Math.min(Math.max(0, p.y), maxY) };
  }

  // First ever opening: under the button that opened it, not in the middle of
  // the screen. The palette belongs to that button and should look like it.
  function anchorPos() {
    var r = btn ? btn.getBoundingClientRect() : null;
    if (!r) return { x: 20, y: 20 };
    var w = el ? el.offsetWidth : PANEL_W;
    var h = el ? el.offsetHeight : height;
    return clamp({ x: r.right - w, y: r.top - h - 8 });
  }

  // The palette hangs from the BOTTOM of the viewport, not the top: `gap` is the
  // distance from the window's bottom edge to the palette's own, and the top is
  // derived from it every time. That is what keeps it the same short distance
  // above the log's entry fields when the browser window is resized -- the
  // fields sit just above the bottom button bar, so a top-anchored palette would
  // drift into them as the window shrinks and away from them as it grows.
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

  // Wherever the palette's bottom edge has ENDED UP -- after a drag, or after
  // the browser's own resize handle grew it downward from a fixed top -- is the
  // new anchor.
  //
  // Unforced, a geometry place() itself wrote is not a move and is skipped: the
  // ResizeObserver also fires for the height place() sets on a window resize,
  // and that has to READ the gap, never rewrite it, or a placement the clamp had
  // to pull back on a short window would forget where the operator had put the
  // palette. A drag forces it, because a drag that the clamp happened to return
  // to the very same pixel is still the operator saying "here".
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
      if (e.target.closest('button')) return;
      dragging = true;
      dx = e.clientX - el.offsetLeft;
      dy = e.clientY - el.offsetTop;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();          // no text selection, and no focus change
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

  // ── settings, shared with the full page ───────────────────────────────────
  //
  // The same wifilt.data.rtty-settings store rtty.html writes. Read at open and
  // followed live: `storage` fires in THIS document when another tab writes, so
  // changing the tone or squelch on the full page lands here without a reload.
  // This palette writes only two of them: the radio's mark frequency (a fact,
  // see onMarkRead) and cleanText, its CLEAN pill -- one choice shared with the
  // full page. The page takes both over through the same storage event
  // (rtty.js), or its next save of its own copy would undo them.
  //
  // TWO objects, since 2026-09-10. `stored` is that shared store verbatim.
  // `effective` is what this palette's decoder, waterfall overlay and AFC
  // actually run on, and it differs in two documented ways:
  //
  //   * the real-FSK override (rtty-fsk-sync.js): in RTTY/RTTY-R the tone and
  //     polarity come from the radio's own SET menu, never from the stored
  //     AFSK tone. Keeping it OUT of `stored` is what makes reloadSettings()
  //     below harmless -- the old single-object version would have wiped the
  //     override every time the full page saved any unrelated setting, with
  //     the mode edge long past and nothing left to restore it.
  //
  //   * squelch is ALWAYS OFF here (operator, 2026-09-10). A squelch dialled
  //     in on the full page can silently swallow a weak caller, and this
  //     palette has no squelch control to notice it with -- the same class of
  //     invisible dead end the FSK tone was. The stored level is untouched:
  //     the full page keeps gating exactly as its operator set it.

  var stored = RttySettings.defaults();
  var effective = stored;

  function reloadSettings() {
    stored = RttySettings.load(localStorage);
    applyEffective();
  }

  function applyEffective() {
    var base = fskSync.effective(stored);
    // Copy before overriding: `base` is the stored object itself whenever the
    // FSK sync is idle, and writing into that would put a zero squelch into
    // everyone else's settings on the next save.
    effective = base === stored ? Object.assign({}, stored) : base;
    effective.squelchDb = 0;
    if (decoder) {
      [decoder, decoder2].forEach(function (d) {
        d.setReverse(effective.reverse);
        d.setSquelchDb(effective.squelchDb);
        d.setUsos(effective.usos);
        d.setToneOffset(effective.toneHz + (afc ? afc.offsetHz() : 0));
      });
      // DEC 2 on/off follows the full page's SETTINGS. One that sat out
      // restarts clean and on DEC 1's sample clock -- it was not fed
      // meanwhile, and the tape lines the columns up by that clock.
      if (!!effective.secondDecoder !== dec2On) dec2.setOn(!!effective.secondDecoder);
      dec2On = !!effective.secondDecoder;
      rxLog.setDual(dec2On);
      rxLog.setDec1(effective.classicDecoder !== false);
      rxLog.setClean(!!stored.cleanText);
    }
    var cleanPill = el && document.getElementById('rttyPanelClean');
    if (cleanPill) {
      cleanPill.classList.toggle('active', !!stored.cleanText);
      cleanPill.setAttribute('aria-pressed', String(!!stored.cleanText));
    }
    if (scope) scope.drawOverlay();
    renderState();
  }

  // The radio's own FSK decode settings, shared verbatim with the full page.
  // The CI-V reader is the ModLevelClient built in buildEngine() below -- the
  // palette already owns one for the MOD level, and its read(command) is
  // generic -- so nothing here opens a socket or duplicates the /civread poll.
  // Silent before the engine exists: nothing is decoding yet either.
  var fskSync = RttyFskSync.create({
    read: function (command) {
      if (!modLevelClient) return Promise.resolve(null);
      return modLevelClient.read(command).then(function (answer) {
        return answer && answer.value;
      });
    },
    model: function () { return radio.model; },
    fallbackMarkHz: function () { return stored.fskMarkHz; },
    // The self-healing write-back. This palette has no settings UI, but the
    // mark frequency is a fact about the radio rather than a preference, and
    // whichever surface last spoke to the radio is the one that knows it --
    // so it saves, and the full page picks it up through the same storage
    // event it already listens to.
    onMarkRead: function (hz) {
      if (stored.fskMarkHz === hz) return;
      stored.fskMarkHz = hz;
      stored = RttySettings.save(localStorage, stored);
    },
    onChange: function () { applyEffective(); }
  });

  // ── the radio this palette listens to ─────────────────────────────────────
  //
  // /state?radio=lan, NOT the plain /state QRPLog itself polls: LAN may sit in
  // any one of the three TRX slots (wifilt.ino's LanRadioSnapshot), and plain
  // /state is TRX1's own CAT globals. Using the log's app.mode here would pick
  // the wrong radio's mode the moment the operator works another slot -- and
  // mode is what decides FSK versus AFSK on transmit.

  var radio = { frequency: 0, mode: '', tx: false, rfPower: 0, rfPowerSeen: false, model: '' };
  var statePollTimer = null;

  function pollState() {
    clearTimeout(statePollTimer);
    if (!open) return;
    fetch('/state?radio=lan', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var frequency = Number(d.frequency) || 0, mode = String(d.mode || '').trim();
        // AUTOTUNE's offsets are relative to the dial they were measured on:
        // a knob turn, a band map click or our own retune makes them stale.
        if (autotune && (frequency !== radio.frequency || mode !== radio.mode))
          autotune.clear(RttyAfc.AUTOTUNE.holdoffMs);
        radio.frequency = frequency;
        radio.mode = mode;
        radio.tx = !!d.tx;
        radio.rfPower = Number(d.rfPower) || 0;
        radio.rfPowerSeen = d.rfPowerSeen === true;
        radio.model = String(d.radioName || d.transceiverType || '').trim();
        // Only while THIS palette holds the lease. `sessionHeld`, not
        // holdsSession(): the lease is the exclusive thing, and it is what
        // keeps two pages out of the firmware's single civ.read slot -- while
        // the extra "and the audio socket has said hello" that holdsSession()
        // adds is about being able to DECODE, which a CI-V read needs nothing
        // of. Reading a moment earlier, while the socket is still coming up,
        // is also strictly better: the tone is already right when audio
        // starts. Cheap and idempotent -- it returns immediately unless the
        // edge actually moved.
        fskSync.observe(radio.mode, sessionHeld);
      })
      .catch(function () {})
      .finally(function () {
        renderState();
        statePollTimer = setTimeout(pollState, STATE_POLL_MS);
      });
  }

  // ── the shared single-operator lease ──────────────────────────────────────
  //
  // Same shape as rtty.js's and wspr.js's own claim/ping/release, deliberately
  // kept as its own copy rather than shared -- those two already are copies of
  // each other, with the reasoning written out there.
  //
  // The BroadcastChannel probe is NOT optional here. A pop-up opened from this
  // very page with window.open inherits a COPY of sessionStorage, so it carries
  // the identical token and the firmware cannot tell the two apart; without the
  // probe they would take turns kicking each other's audio socket with neither
  // ever being told.

  var sessionTokenCache = null, sessionHeld = false, sessionRetryTimer = null,
      sessionSince = 0, sessionLocalHolder = null, session = null;

  function makeToken() {
    var bytes = new Uint8Array(16);
    if (global.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (b) {
      return b.toString(16).padStart(2, '0');
    }).join('');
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
    renderState();
  }

  function loseSession(info) {
    if (afskTx) afskTx.abort('session lost');
    closeAudio();
    sessionHeld = false;
    // The radio's FSK settings were borrowed for as long as this palette was
    // the one decoding. Handing the override back here, rather than leaving it
    // to the next /state poll, is also what makes taking the session BACK
    // re-read: the edge has to actually fall for the next one to rise.
    fskSync.observe(radio.mode, false);
    if (autotune) autotune.clear(0);
    if (open) scheduleSessionRetry();
    renderState(info && info.owner ? String(info.owner) : '');
  }

  function claimSession(force) {
    return probeLocalHolder().then(function (holder) {
      if (holder && localHolderOutranks(holder) && !force) {
        loseSession({ owner: 'another tab in this browser' });
        return;
      }
      return sessionPost('/js8/session/claim', { force: !!force, role: 'rtty' })
        .then(function (claim) {
          if (!claim.granted) { loseSession(claim); return; }
          markHeld();
        });
    });
  }

  function releaseSession() {
    // Abort first, not just reset: closing the palette mid-message would
    // otherwise clear the pacer without ever settling send()'s promise, and
    // log.js -- which has no timeout on this path, unlike the BroadcastChannel
    // one -- would wait for a result that can no longer come.
    if (afskTx && afskTx.busy()) afskTx.abort('the RTTY palette was closed');
    if (!sessionHeld) return;
    if (sessionChannel) sessionChannel.postMessage({ type: 'released', id: pageId });
    sessionHeld = false;
    closeAudio();
    fskSync.observe(radio.mode, false);   // same reasoning as loseSession()
    if (autotune) autotune.clear(0);
    // keepalive so the release still goes out while the tab is being torn down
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
    sessionPost('/js8/session/ping', { role: 'rtty' }).then(function (ping) {
      if (!ping.granted) loseSession(ping);
    });
  }, SESSION_PING_MS);

  global.addEventListener('pagehide', releaseSession);

  // ── the audio socket ──────────────────────────────────────────────────────

  function audioUrl() {
    var scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    return scheme + '://' + location.hostname + ':' + AUDIO_WS_PORT +
           '/audiows?token=' + encodeURIComponent(sessionToken());
  }

  function openAudio() {
    if (session) return session;
    session = new Js8Aud1Transport.Aud1WebSocketSession({
      url: audioUrl(), WebSocketImpl: WebSocket, wallNow: function () { return Date.now(); }
    }).onStatus(renderState);
    session.onSamples(onSamples);
    session.start();
    return session;
  }

  function closeAudio() {
    if (afskTx) afskTx.reset();
    if (dec2) dec2.flush();
    if (streamFeed) streamFeed.stop();
    if (session) { session.stop(); session = null; }
  }

  function onSamples(samples) {
    // Blank during this station's own TX, same as the page and as
    // JS8/WSPR/Mercury -- the LAN audio path is itself duplex, so without this
    // the waterfall would show our own signal as if it were received.
    // DeepRTTY reads its unread audio now (rtty-dec2.js); idempotent.
    if (session && session.ptt) { if (dec2) dec2.flush(); return; }
    // DEC 2 first: it takes DEC 1's sample count as the clock of this chunk
    if (dec2 && dec2On) dec2.push(samples);
    if (decoder) decoder.pushSamples(samples);
    if (scope) scope.ingest(samples);
  }

  // ── decode, scope, AFC, transmit ──────────────────────────────────────────

  var decoder = null, decoder2 = null, dec2 = null, dec2On = false;
  var scope = null, rxLog = null, afc = null, afskTx = null, streamFeed = null;
  var autotune = null;
  var gainStore = null, modLevelClient = null, modLevel = 0;

  function buildEngine() {
    decoder = new RttyCodec.Decoder(RX_AUDIO_RATE, {
      toneHz: effective.toneHz, reverse: effective.reverse,
      squelchDb: effective.squelchDb, usos: effective.usos
    });
    // DEC 2, the page's own second decoder (rtty.js has the reasoning).
    decoder2 = new RttyCodec.Decoder(RX_AUDIO_RATE, {
      toneHz: effective.toneHz, reverse: effective.reverse,
      squelchDb: effective.squelchDb, usos: effective.usos,
      bitDecision: 'integrate', dpll: true
    });
    dec2On = !!effective.secondDecoder;

    rxLog = RttyRxLog.create({
      el: document.getElementById('rttyPanelRx'),
      maxChars: RX_LOG_MAX_CHARS,
      // Resolved against the PALETTE, not documentElement: QRPLog's own :root
      // is light and defines neither --muted nor --panel2, while this palette
      // carries the dark ones the full page uses.
      floorRgb: RttyRxLog.floorRgbFrom(el),
      dual: dec2On,
      dec1: effective.classicDecoder !== false,
      clean: !!stored.cleanText,
      onToken: onTokenClicked
    });

    // Receptions are separated by the tape itself (§21): a pause that would
    // leave a row empty becomes a rule. That replaced this palette's own 3 s
    // silence break, which only existed because its squelch is always off.
    // Everything the tape gets also goes to the TrxNet stream, which the
    // firmware sends on only when switched on and listened to.
    streamFeed = RttyStreamFeed.create({ session: function () { return session; } });
    decoder.onChar(function (ch, meta) {
      rxLog.pushChar(ch, Object.assign({}, meta, { stream: 1 }));
      if (effective.classicDecoder !== false) streamFeed.push(1, ch);
    });
    // shifts print nothing but take air time -- the tape needs them (rtty.js)
    decoder.onEvent(function (evt) {
      if (evt.type === 'shift') rxLog.pushShift({ stream: 1, t: evt.t });
    });
    // DEC 2: DeepRTTY on the native builds, decoder2 elsewhere (rtty-dec2.js)
    dec2 = RttyDec2.create({
      decoder2: decoder2,
      clock: function () { return decoder.totalSamples; },
      toneHz: function () { return effective.toneHz; },
      centreHz: function () { return afc ? afc.offsetHz() : 0; },
      reversed: function () { return effective.reverse; },
      usos: function () { return effective.usos; },
      onChar: function (ch, meta) {
        rxLog.pushChar(ch, Object.assign({}, meta, { stream: 2 }));
        streamFeed.push(2, ch);
      },
      onShift: function (meta) { rxLog.pushShift({ stream: 2, t: meta.t }); },
      onKind: function (kind) { rxLog.setDec2Kind(kind); },
      onStatus: function () { renderState(); }
    });

    afc = RttyAfc.createTracker({
      settings: function () { return effective; },
      liveValues: function () { return scope.waterfall.state().liveValues; },
      window: function () {
        return { lowHz: scope.waterfall.lowHz, highHz: scope.waterfall.highHz };
      },
      markSpace: function () { return RttyScope.expectedMarkSpaceHz(effective); },
      squelchOpen: function () { return decoder.squelchOpen; },
      onOffset: function (offsetHz) {
        decoder.setToneOffset(effective.toneHz + offsetHz);
        decoder2.setToneOffset(effective.toneHz + offsetHz);
      },
      charDurationMs: RttyCodec.CHAR_DURATION_MS
    });
    autotune = RttyAfc.createAutotune();

    scope = RttyScope.create({
      scopeEl: document.getElementById('rttyPanelScope'),
      liveCanvas: document.getElementById('rttyPanelLiveCanvas'),
      liveContainer: document.getElementById('rttyPanelLive'),
      waterfallCanvas: document.getElementById('rttyPanelWaterfallCanvas'),
      waterfallContainer: document.getElementById('rttyPanelWaterfall'),
      overlayCanvas: document.getElementById('rttyPanelOverlay'),
      sampleRate: RX_AUDIO_RATE,
      baseLowHz: RttySettings.TONE_MIN_HZ, baseHighHz: RttySettings.TONE_MAX_HZ,
      settings: function () { return effective; },
      afcOffsetHz: function () { return afc.offsetHz(); },
      radio: function () { return radio; },
      onFrame: function () { afc.tick(); autotuneTick(); },
      onTune: onScopeTune
    });

    gainStore = new TxGainCal.TxGainStore();
    gainStore.load();
    modLevelClient = new TxGainModLevel.ModLevelClient({
      // .json(), not the raw Response (found by the FSK-sync harness,
      // 2026-09-10): read() takes the `seq` from this answer as the BASELINE
      // it waits to see move. Handed a Response it read undefined, fell back
      // to adopting whatever /civread happened to hold on the first poll --
      // which, for a radio that answers within 250 ms, is already the reply --
      // and then waited the full 2.5 s for a sequence that had already moved.
      // Every other caller (mercury-worker.js, tx-gain-plan-ui.js) parses.
      send: function (payload) {
        return fetch('/cmd?radio=lan', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function (response) { return response.json(); })
          .catch(function () { return {}; });
      },
      model: function () { return radio.model; }
    });

    afskTx = RttyAfskTx.create({
      session: function () { return session; },
      settings: function () { return effective; },
      gain: resolvedGain,
      sampleRate: TX_AUDIO_RATE,
      onEcho: function (text) { return echoTx(text); },
      onEchoFailed: function (echo) { rxLog.markEchoFailed(echo); },
      onFinish: onTxFinished,
      onTick: renderTx
    });
  }

  // The shared /txgain.json table, read exactly the way the four DATA pages
  // read it -- through TxGainCal.resolveGain(), so a knee measured at another
  // MOD level counts as uncalibrated here too rather than being transmitted
  // from. Uncalibrated means the encoder keeps its own historical default,
  // which is what RTTY did before calibration existed; the TX strip says so.
  function resolvedGain() {
    return TxGainCal.resolveGain({
      store: gainStore,
      identity: TxGainCal.identityFor({
        model: radio.model,
        frequencyHz: radio.frequency,
        percent: WsprCore.civPercent(radio.rfPower),
        rfPowerSeen: radio.rfPowerSeen
      }),
      modLevel: modLevel,
      manualGain: 0
    });
  }

  // Click-to-tune, exactly the page's own two branches: real FSK has no audio
  // stage on TX, so only the dial can bring a station into the passband;
  // USB-D/LSB-D move the audio tone instead. The palette has no tone field to
  // update, so it writes the setting and redraws.
  function onScopeTune(lowHz) {
    if (isFskMode()) {
      var referenceLowHz = effective.toneHz - RttyCodec.SHIFT_HZ / 2;
      setDial(Math.round((radio.frequency || 0) + (referenceLowHz - lowHz)));
      return;
    }
    var clamped = Math.max(RttySettings.TONE_MIN_HZ,
      Math.min(RttySettings.TONE_MAX_HZ, lowHz));
    stored.toneHz = clamped + RttyCodec.SHIFT_HZ / 2;
    // Take back what save() normalized, rather than keeping the raw value in
    // memory: otherwise a tone the store clamped would leave this palette and
    // the full RTTY page disagreeing about the same setting until a reload.
    // The shared AFSK tone is the ONE stored value this palette writes -- it
    // is the same click-to-tune the full page persists, not a setting of its
    // own, and it is unreachable in real FSK (the branch above returns).
    stored = RttySettings.save(localStorage, stored);
    applyEffective();
    afc.reset();
  }

  // The echo carries the audio clock at the TX's start, so DeepRTTY's text
  // from before it -- which arrives afterwards -- stays above it.
  function echoTx(text) {
    var echo = rxLog.echoTx(text, { t: decoder.totalSamples });
    if (dec2) dec2.flush();
    return echo;
  }

  function isFskMode() { return radio.mode === 'RTTY' || radio.mode === 'RTTY-R'; }

  // Real FSK: the dial is the only thing that moves a received signal. Shared
  // by click-to-tune and AUTOTUNE. Silent on failure, like the page's own
  // requestFrequency(): the next /state poll shows what the radio really did.
  // An AFC offset or an AUTOTUNE sample measured around the OLD dial is
  // meaningless once it has jumped.
  function setDial(newDialHz) {
    if (!(newDialHz > 0)) return false;   // no radio frequency known yet
    fetch('/cmd?radio=lan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'setFrequency', frequency: String(newDialHz) })
    }).catch(function () {});
    afc.reset();
    autotune.clear(RttyAfc.AUTOTUNE.holdoffMs);
    if (dec2) dec2.flush();   // another station: DeepRTTY starts a new stream
    return true;
  }

  // ── AUTOTUNE (S&P only; grilled 2026-09-26, docs/rtty-implementace.md
  //    kap. 23) ────────────────────────────────────────────────────────────
  //
  // Retunes the dial so the station being received sits on the markers. The
  // buffer fills in the background from the raw pair detector, independent
  // of the AFC switch, over the same ±afcMaxDeviationHz window the full
  // page's SETTINGS give AFC. Two looks only (operator, 2026-09-26: a
  // grey/amber/green pill flickering with every noisy frame was unreadable):
  // GREEN once four samples agree -- a sync -- and grey otherwise. A press
  // applies the LAST sync even when the pill has gone grey again, because a
  // caller's short transmission is often over before the key is reached and
  // the detector is by then chasing noise. The sync is forgotten only when
  // the dial it belongs to is gone (rtty-afc.js createAutotune()).
  //
  // Real FSK only: in USB-D/LSB-D click-to-tune moves the audio tone, and
  // the sideband decides the sign of a dial move. The sign here is the one
  // click-to-tune uses -- dial and audio pitch move together, confirmed on
  // the air in RTTY (2026-08-30). In RTTY-R that is NOT yet verified.

  var runMode = 'RUN', lastAutotuneValues = null, autotuneMarkHz = null;
  var autotuneFlash = null, autotuneFlashTimer = null, autotuneClass = '';

  // '' when usable; otherwise why not -- shown as the pill's title.
  function autotuneBlock() {
    if (runMode !== 'SP') return 'S&P only';
    if (!sessionHeld) return 'no radio audio';
    if (!isFskMode()) return 'RTTY or RTTY-R only (real FSK moves the dial)';
    if (radio.tx || (afskTx && afskTx.busy())) return 'transmitting';
    return '';
  }

  function autotuneTick() {
    if (!autotune) return;
    // Blocked means "do not measure now", not "forget": our own TX, say,
    // leaves the dial where it was and the last sync still valid. Whatever
    // does invalidate it (dial, mode, RUN, session) clears it where it happens.
    if (autotuneBlock()) { renderAutotune(); return; }
    var markSpace = RttyScope.expectedMarkSpaceHz(effective);
    // The markers themselves moved (the radio's mark frequency was read, or
    // polarity flipped): offsets against the old ones are stale.
    if (markSpace[0] !== autotuneMarkHz) { autotuneMarkHz = markSpace[0]; autotune.clear(0); }
    var values = scope.waterfall.state().liveValues;
    // Fresh frames only, same identity test as the AFC tracker's.
    if (values && values !== lastAutotuneValues) {
      lastAutotuneValues = values;
      autotune.observe(RttyAfc.findOffset(values, {
        lowHz: scope.waterfall.lowHz, highHz: scope.waterfall.highHz,
        markHz: markSpace[0], spaceHz: markSpace[1],
        maxDeviationHz: effective.afcMaxDeviationHz, prominenceDb: 8
      }));
    }
    renderAutotune();
  }

  function flashAutotune(text, bad) {
    autotuneFlash = { text: text, bad: !!bad };
    clearTimeout(autotuneFlashTimer);
    autotuneFlashTimer = setTimeout(function () {
      autotuneFlash = null;
      renderState();
    }, 3000);
    renderState();
  }

  // The press, and Alt+T. Returns whether the dial was moved.
  function runAutotune() {
    if (!open || !autotune || autotuneBlock()) return false;
    var decision = autotune.decide();
    if (decision.action === 'none') { flashAutotune('no sync', true); return false; }
    if (decision.action === 'on-mark') { flashAutotune('on mark'); return false; }
    var shiftHz = -Math.round(decision.offsetHz);
    if (!setDial(Math.round(radio.frequency) + shiftHz)) {
      flashAutotune('no dial', true);
      return false;
    }
    flashAutotune('AT ' + (shiftHz > 0 ? '+' : '−') + Math.abs(shiftHz) + ' Hz');
    renderAutotune();
    return true;
  }

  function setRunMode(mode) {
    runMode = mode === 'SP' ? 'SP' : 'RUN';
    if (runMode !== 'SP' && autotune) autotune.clear(0);
    renderAutotune();
  }

  // Touches the DOM only when the pill's look actually changes: this runs on
  // every animation frame.
  function renderAutotune() {
    if (!el) return;
    var pill = document.getElementById('rttyPanelAutotune');
    var block = autotuneBlock();
    var s = autotune && !block ? autotune.summary() : { synced: false, lastSyncHz: null };
    var look = runMode !== 'SP' ? 'hidden' : block ? 'blocked' : s.synced ? 'green' : 'idle';
    var last = s.lastSyncHz === null ? null : -Math.round(s.lastSyncHz);
    var key = look + '|' + block + '|' + last;
    if (key === autotuneClass) return;
    autotuneClass = key;
    pill.hidden = look === 'hidden';
    pill.disabled = look === 'blocked';
    pill.classList.toggle('at-green', look === 'green');
    pill.title = block ? 'AUTOTUNE: ' + block
      : 'AUTOTUNE (Alt+T): move the dial so the received signal sits on the markers. ' +
        (look === 'green' ? 'Green: synced on a steady signal.'
          : last !== null ? 'Searching -- a press applies the last sync (dial ' +
              (last > 0 ? '+' : '\u2212') + Math.abs(last) + ' Hz).'
          : 'Not synced yet -- nothing to apply.');
  }

  // ── handing a word to the log ─────────────────────────────────────────────
  //
  // THE reason this palette exists. The field has to be captured on
  // pointerdown: the RX log is a plain div, so clicking it moves focus to the
  // body and blurs Call/Exch before any click handler runs -- and then
  // "whichever field the operator was in" has already been forgotten. Same
  // race log.js documents around selectTrx(), one step earlier.
  //
  // mousedown is deliberately NOT cancelled here (unlike the buttons): that
  // would kill text selection inside the RX log, and reading a decoded
  // exchange out of it with the mouse is worth keeping.

  var pendingField = null;

  function onRxPointerDown() {
    pendingField = global.LogRadio && global.LogRadio.focusedField
      ? global.LogRadio.focusedField() : null;
  }

  function onTokenClicked(word) {
    // A drag across several words is a selection, not an insert. Leave both
    // the text and the focus alone so Ctrl+C does what the operator meant.
    var selection = global.getSelection ? global.getSelection() : null;
    if (selection && !selection.isCollapsed) return;
    if (!global.LogRadio || !global.LogRadio.insertWord) return;
    global.LogRadio.insertWord(word, lanSlot, pendingField);
    pendingField = null;
  }

  // ── transmit, driven from QRPLog alone ────────────────────────────────────

  var txResolve = null, txReject = null;

  // Called by log.js instead of its BroadcastChannel hand-off whenever this
  // palette holds the session -- BroadcastChannel does not deliver to the
  // posting context, so with the palette open the old path would simply time
  // out. Resolves when the message has actually gone out, matching the promise
  // contract sendViaRttyIcomPage() already had.
  function send(text) {
    return new Promise(function (resolve, reject) {
      if (afskTx && afskTx.busyOrStarting())
        return reject(new Error('the RTTY palette is busy with another transmission'));
      if (!sessionHeld || !session || !session.hello)
        return reject(new Error('the RTTY palette does not hold the audio session'));
      txResolve = resolve; txReject = reject;
      afskTx.start(text).catch(function (error) {
        txResolve = txReject = null;
        reject(error);
      });
    });
  }

  function onTxFinished(error) {
    var resolve = txResolve, reject = txReject;
    txResolve = txReject = null;
    if (error) { if (reject) reject(new Error(error)); }
    else if (resolve) resolve();
    renderTx();
  }

  // The module owns the window arithmetic (including why 100 % is the fixed
  // base range and not tone-centred like the other two); this owns the pills.
  function applyZoom(percent) {
    if (!scope) return;
    scope.setZoom(percent);
    var pills = document.getElementById('rttyPanelZoom').querySelectorAll('button');
    Array.prototype.forEach.call(pills, function (pill) {
      pill.classList.toggle('active', Number(pill.dataset.zoom) === percent);
    });
  }

  function renderTx() {
    if (!el) return;
    var strip = document.getElementById('rttyPanelTx');
    var busy = afskTx && afskTx.busy();
    strip.hidden = !busy;
    el.classList.toggle('rtty-panel-tx-on', !!busy);
    if (!busy) return;
    var pct = Math.round(afskTx.progress() * 100);
    var gain = resolvedGain();
    document.getElementById('rttyPanelTxLabel').textContent =
      'TX ' + pct + ' %' + (gain.calibrated ? '' : ' · uncalibrated');
  }

  // ── rendering ─────────────────────────────────────────────────────────────

  function renderState(owner) {
    if (!el) return;
    var busyCard = document.getElementById('rttyPanelBusy');
    busyCard.hidden = sessionHeld;
    if (!sessionHeld && typeof owner === 'string')
      document.getElementById('rttyPanelBusyWhere').textContent =
        owner ? 'held by ' + owner : '';
    var live = sessionHeld && session && session.hello;
    // The title line is the only status this palette shows. Without it a
    // silent waterfall is ambiguous: no signal, or no audio at all?
    //
    // In real FSK it also carries the MARK the decoder is sitting on -- the
    // same number the operator can read straight off the radio's own RTTY
    // menu, which is what makes "is it even listening in the right place?"
    // answerable at a glance instead of being the invisible dead end it was.
    // A trailing "?" means that number did NOT come from the radio: an
    // unverified model, a timed-out read, or an answer still in flight.
    // Deliberately shown while the socket is still connecting as well as
    // once it is up: a palette sitting on "connecting…" is exactly when an
    // operator wonders whether it is merely parked on the wrong tone.
    var fskLabel = fskSync.active()
      ? ' ' + fskSync.markHz() + (fskSync.fromRadio() ? '' : '?') : '';
    var stateEl = document.getElementById('rttyPanelState');
    // An AUTOTUNE result holds the line for three seconds, then it goes back.
    stateEl.textContent = autotuneFlash ? autotuneFlash.text
      : !sessionHeld ? 'no audio' : (live ? (radio.mode || '') : 'connecting…') + fskLabel;
    // DEC 2's DeepRTTY: its state in the tooltip, a fallback in the line
    var deepState = dec2 ? dec2.status() : { text: '', bad: false };
    if (!autotuneFlash && deepState.bad) stateEl.textContent += ' · DeepRTTY off';
    stateEl.title = deepState.text;
    stateEl.classList.toggle('at-bad', !!(autotuneFlash && autotuneFlash.bad));
    renderAutotune();
  }

  // ── build ─────────────────────────────────────────────────────────────────

  function build() {
    el = document.createElement('div');
    el.className = 'rtty-panel';
    el.id = 'rttyPanel';
    el.style.height = clampSize() + 'px';
    el.style.width = clampWidth() + 'px';
    el.innerHTML =
      '<div class="rtty-panel-head" id="rttyPanelHead">' +
        '<span class="rtty-panel-title">RTTY</span>' +
        // Zoom is view state, not a setting: it is never persisted (the full
        // page does not persist it either), it is centred on the tone as it
        // stands at the moment it is pressed rather than continuously, and it
        // is glanced at while tuning. That is why it earns header space when
        // squelch and REVERSE do not.
        '<span class="rtty-panel-zoom" id="rttyPanelZoom" role="group" ' +
          'aria-label="Waterfall zoom" title="Zoom the waterfall around the current tone">' +
          '<button type="button" data-zoom="100" class="active">100%</button>' +
          '<button type="button" data-zoom="200">200%</button>' +
          '<button type="button" data-zoom="400">400%</button>' +
        '</span>' +
        // CLEAN, shared with the full page (RttySettings.cleanText): the RX log
        // as plain text in decode order instead of the time tape.
        '<button class="rtty-panel-clean" id="rttyPanelClean" type="button" aria-pressed="false" ' +
          'title="Clean text: each decoder\'s characters in the order decoded, no time slots -- ' +
          'what you see is what a click takes. Off: the time-aligned tape. Shared with the RTTY page.">' +
          'CLEAN</button>' +
        '<span class="rtty-panel-state" id="rttyPanelState"></span>' +
        // Right-aligned beside the close button; hidden in RUN (S&P only).
        '<button class="rtty-panel-autotune" id="rttyPanelAutotune" type="button" hidden>' +
          'AUTOTUNE</button>' +
        '<button class="rtty-panel-close" id="rttyPanelClose" type="button" ' +
          'title="Close (releases the radio audio)">×</button>' +
      '</div>' +
      '<div class="rtty-panel-scope" id="rttyPanelScope" ' +
        'title="Receiver audio. Click to tune. Blank during this station\'s own TX.">' +
        '<div class="rtty-panel-live" id="rttyPanelLive">' +
          '<canvas id="rttyPanelLiveCanvas" width="1024" height="81"></canvas></div>' +
        '<div class="rtty-panel-waterfall" id="rttyPanelWaterfall">' +
          '<canvas id="rttyPanelWaterfallCanvas" width="320" height="64"></canvas></div>' +
        '<canvas class="rtty-panel-overlay" id="rttyPanelOverlay"></canvas>' +
      '</div>' +
      '<div class="rtty-panel-rx" id="rttyPanelRx" aria-live="polite"></div>' +
      '<div class="rtty-panel-tx" id="rttyPanelTx" hidden>' +
        '<span id="rttyPanelTxLabel">TX</span>' +
        '<button id="rttyPanelTxAbort" type="button">ABORT</button>' +
      '</div>' +
      '<section class="rtty-panel-busy" id="rttyPanelBusy" hidden role="alert">' +
        '<b>The radio is driven from somewhere else</b>' +
        '<p>One radio, one operator: JS8Call-ICOM, WSPR, Mercury and ' +
           'RTTY-ICOM all drive the transceiver through a single audio link.</p>' +
        '<p id="rttyPanelBusyWhere"></p>' +
        '<button id="rttyPanelTakeover" type="button">TAKE THE SESSION OVER HERE</button>' +
      '</section>';
    document.body.appendChild(el);

    // pa-panel.js's rule: cancel mousedown on everything clickable, so the
    // click still happens but the caret never leaves Call or Exch. The RX log
    // is the deliberate exception -- see onRxPointerDown() above.
    el.addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) e.preventDefault();
    });

    mountDrag(document.getElementById('rttyPanelHead'));
    document.getElementById('rttyPanelClose')
      .addEventListener('click', function () { setOpen(false); });
    document.getElementById('rttyPanelTakeover')
      .addEventListener('click', function () { claimSession(true); });
    document.getElementById('rttyPanelTxAbort')
      .addEventListener('click', function () { afskTx.abort('operator'); });
    document.getElementById('rttyPanelRx')
      .addEventListener('pointerdown', onRxPointerDown);
    document.getElementById('rttyPanelAutotune')
      .addEventListener('click', function () { runAutotune(); });
    document.getElementById('rttyPanelZoom').addEventListener('click', function (e) {
      var pill = e.target.closest('button');
      if (pill) applyZoom(Number(pill.dataset.zoom));
    });
    document.getElementById('rttyPanelClean').addEventListener('click', function () {
      stored.cleanText = !stored.cleanText;
      stored = RttySettings.save(localStorage, stored);
      applyEffective();
    });

    buildEngine();

    // Native vertical resize, so the grab handle is the browser's own. The
    // scope is a fixed block and the RX log is the flex child, so every pixel
    // added goes to the decoded text -- which is the point of resizing at all.
    if (global.ResizeObserver) {
      new ResizeObserver(function () {
        if (!open || !el) return;
        height = el.offsetHeight;
        width = el.offsetWidth;
        // The browser's own handle grows the palette DOWNWARD from a fixed top,
        // so the bottom edge has moved: re-anchor to where the operator left it.
        syncGap();
        scope.resize();
        save();
      }).observe(el);
    }
  }

  // ── open / close ──────────────────────────────────────────────────────────

  function setOpen(v) {
    var wanted = !!v;
    // No ICOM-LAN link means no audio to listen to. Only a definite no blocks
    // it: lanReady is null until LanGate.read() answers, and refusing during
    // that first moment would make the button dead on a fast click.
    if (wanted && lanReady === false) return;
    if (wanted === open && el) return;
    open = wanted;
    // The JTTY palette (log-jtty-panel.js) holds the same session with the
    // same token: only one of the two is ever open. Its release beacon carries
    // that token too, so this claim waits until the beacon has landed.
    var handover = 0;
    if (open && global.JttyPanel && global.JttyPanel.isOpen()) {
      global.JttyPanel.setOpen(false);
      handover = 400;
    }
    // the CW palette (log-cw-panel.js, native builds) likewise
    if (open && global.CwPanel && global.CwPanel.isOpen()) {
      global.CwPanel.setOpen(false);
      handover = 400;
    }
    if (open && !el) build();
    if (open && global.raisePalette) global.raisePalette(el);
    if (el) el.style.display = open ? '' : 'none';
    if (open) {
      // log.js pushes every RUN/S&P change; this covers the ones before build.
      if (global.LogRadio && global.LogRadio.runMode) runMode = global.LogRadio.runMode();
      reloadSettings();
      place();
      scope.resize();
      scope.start();
      renderState('');
      renderTx();
      // WITHOUT force. Restoring a remembered "open" on a page reload must
      // never silently take the radio from a running beacon on another
      // machine -- the operator asks for that explicitly, with TAKE OVER.
      if (handover) scheduleSessionRetry(handover);
      else claimSession(false);
      pollState();
      readModLevel();
    } else {
      if (sessionRetryTimer) { clearTimeout(sessionRetryTimer); sessionRetryTimer = null; }
      clearTimeout(statePollTimer);
      // stop(), not destroy(): the same DOM is shown again on the next
      // opening, and destroy() would unbind click-to-tune with it.
      if (scope) scope.stop();
      releaseSession();
    }
    save();
  }

  function readModLevel() {
    if (!modLevelClient || !radio.model) return;
    modLevelClient.readLevel()
      .then(function (level) { if (level !== null) modLevel = level; })
      .catch(function () {});
  }

  // ── mount ─────────────────────────────────────────────────────────────────
  //
  // The button is the log's existing RTTY one, which used to open the pop-up.
  // Its mode-driven visibility stays in log.js; this only adds the second
  // condition -- an ICOM-LAN link that is actually configured, read through
  // LanGate.read() and never LanGate.gate(), whose CSS would blank the log.

  function mount() {
    btn = document.getElementById('btnRttyPopup');
    if (!btn) return;
    load();
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function () { setOpen(!open); });

    global.addEventListener('resize', function () {
      if (!el || !open) return;
      el.style.height = clampSize() + 'px';
      el.style.width = clampWidth() + 'px';
      place();                     // from the bottom gap, which stays as it was
      if (scope) scope.resize();
      save();
    });

    // The station keeps the RTTY settings (data/station-profile.js) and its
    // copy overrules this browser's, the same as on the full page -- except the
    // tone, which stays where this browser is listening. reloadSettings() is
    // the path a change from another tab already takes.
    if (global.StationProfile) {
      global.StationProfile.adoptHalf('rtty', RttySettings.load(localStorage),
        RttySettings.isSaved(localStorage)).then(function (station) {
        if (!station) return;
        RttySettings.save(localStorage, station, {localOnly: true});
        reloadSettings();
      });
    }

    // Another tab changed the shared RTTY settings on the full page.
    global.addEventListener('storage', function (e) {
      if (e.key === RttySettings.STORAGE_KEY) reloadSettings();
    });

    // read(), never gate(): gate() injects lan-gate.js's own CSS and sets
    // body.lan-gate-checking/-blocked, which would blank the whole contest log.
    // read() only answers the question and touches nothing.
    LanGate.read(document).then(function (outcome) {
      lanReady = !!(outcome && outcome.ready);
      lanSlot = (outcome && outcome.slot) || 0;
      // A remembered "open" is honoured only once the link is known to exist.
      // Without a link there is nothing to listen to, so the palette stays
      // shut -- and is closed again if the operator managed to click the
      // button during the moment before this answer arrived, rather than
      // being left sitting on "connecting..." forever.
      if (lanReady) { if (open) setOpen(true); }
      else if (open) setOpen(false);
    }).catch(function () { lanReady = false; });
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', mount);
  else
    mount();

  // What log.js and the smoke harness may ask of this palette. Narrow on
  // purpose: a few questions and commands, nothing about internals.
  global.RttyPanel = {
    setOpen: setOpen,
    isOpen: function () { return open; },
    // null = not asked yet, so callers can distinguish it from a real no.
    lanReady: function () { return lanReady; },
    holdsSession: function () { return sessionHeld && !!session && !!session.hello; },
    txBusy: function () { return !!afskTx && afskTx.busy(); },
    send: send,
    // Display only, for QRPLog's FSK-backend sends (true RTTY/RTTY-R mode):
    // those key the radio straight from the firmware's own GPIO, so nothing
    // about them passes through this palette -- and the BroadcastChannel
    // mirror log.js posts for the full RTTY-ICOM page never comes back to its
    // own tab, which is where this palette lives. Silent before the palette
    // has ever been opened: there is no RX log to write into yet.
    echoTx: function (text) { if (rxLog) echoTx(text); },
    abort: function () { if (afskTx) afskTx.abort('operator'); },
    // log.js's setRunMode() and Alt+T.
    setRunMode: setRunMode,
    autotune: runAutotune,
    // Harness only: the AUD1 stream cannot be started under test (port 83 is
    // privileged), so no FFT frame ever arrives there. The FFT -> findOffset
    // hop is the AFC tracker's own, covered by tools/rtty-afc-smoke.js.
    autotuneObserve: function (hz) { if (autotune) { autotune.observe(hz); renderAutotune(); } },
    getState: function () {
      return { open: open, held: sessionHeld, height: height, width: width, radio: radio,
               // What it is actually listening on (the FSK override and the
               // always-off squelch included), and separately what the shared
               // store holds -- telling those two apart is the whole point.
               settings: effective, stored: stored,
               fsk: { active: fskSync.active(), markHz: fskSync.markHz(),
                      fromRadio: fskSync.fromRadio(), reverse: fskSync.reverse() },
               zoom: scope ? scope.zoom() : 100,
               autotune: autotune ? autotune.summary() : null, runMode: runMode };
    }
  };

}(window));
