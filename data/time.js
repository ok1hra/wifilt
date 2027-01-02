// TIME page (/time.html), native builds only: UTC from a long-wave time signal
// through the radio, for the computer's clock or for WIFILT's own.
//
//   1 SCAN    the radio is tuned to each station of this part of the world and
//             its carrier measured
//   2 choose  the strongest one is offered
//   3 DECODE  time-dsp.js in a worker; time-view.js draws what it reads
//   4 SET     POST /clock (native/platform/clock.h): the computer's clock, and
//             where the system does not allow it, a clock of WIFILT's own that
//             every page follows
//
// The radio gets its frequency and mode back when the page is left.
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const AUDIO_PORT = Number(new URLSearchParams(location.search).get("audioPort")) || Number((window.WIFILT_PORTS || {}).audio) || 83;
  const SESSION_PING_MS = 5000, SESSION_RETRY_MS = 3000, SESSION_PROBE_MS = 250;
  const STATE_MS = 1000, RADIO = "radio=lan";
  const deadline = (ms = 8000) => AbortSignal.timeout(ms);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const HOME_KEY = "wifilt.time.home.v1", DELAY_KEY = "wifilt.time.delay.v1";
  // The way from the antenna to a packet's arrival: IF filters, codec, 20 ms of
  // audio a packet, the network. Not measured on every radio, so it is said with
  // a wide margin until MEASURE IT was pressed.
  const DELAY_DEFAULT = 40, DELAY_DOUBT = 30, DELAY_DOUBT_MEASURED = 5;
  const SPAN = s => Math.max(4, s.hz * 30e-6);          // how far the radio may be off, Hz

  const radio = {connected: false, frequency: 0, mode: "", filter: 1, tx: false, s: 0};
  let stations = [], pos = null, chosen = "", phase = "idle", dialled = 0, home = null;
  const measured = new Map();             // station -> {cn0, s, view, error}
  const reports = {};                     // decoder -> the worker's last report
  let shown = "", best = null;            // the decoder drawn; the time as now known {add, utc, sd, key}
  let server = null, clockBusy = false, clockError = "";

  // ---- the radio session: one page at a time (as jtty.js) -------------------
  const makeToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  const token = (() => {
    const KEY = "js8lan.session.token.v1";
    let t = null;
    try { t = sessionStorage.getItem(KEY); if (!t) { t = makeToken(); sessionStorage.setItem(KEY, t); } } catch (_e) {}
    return t || makeToken();
  })();
  const pageId = makeToken();
  let held = false, since = 0, localHolder = null, retry = null;
  const channel = (() => { try { return new BroadcastChannel("js8lan.session"); } catch (_e) { return null; } })();
  if (channel) channel.onmessage = event => {
    const m = event.data || {};
    if (m.id === pageId) return;
    if (m.type === "probe" && held) channel.postMessage({type: "held", id: pageId, since});
    if (m.type === "held") localHolder = {id: m.id, since: Number(m.since) || 0};
    if (m.type === "released" && !held) again(200);
    if (m.type === "evict" && held) lose({});
  };
  const again = (ms = SESSION_RETRY_MS) => { clearTimeout(retry); retry = setTimeout(claim, ms); };
  async function sessionPost(path, extra) {
    try {
      const r = await fetch(path, {method: "POST", cache: "no-store", signal: deadline(), headers: {"Content-Type": "application/json"}, body: JSON.stringify({token, ...extra})});
      if (r.status !== 409) return {ok: true};
      const info = await r.json().catch(() => ({}));
      return {ok: false, owner: info.owner || ""};
    } catch (_e) { return {ok: true}; }
  }
  function lose(info) {
    stop();
    closeAudio();
    held = false;
    $("sessionBusy").hidden = false;
    $("sessionBusyWhere").textContent = info.owner ? `held by ${info.owner}` : "";
    again();
    render();
  }
  async function claim(force) {
    if (force !== true && channel) {
      localHolder = null;
      channel.postMessage({type: "probe", id: pageId});
      await sleep(SESSION_PROBE_MS);
      if (localHolder && (localHolder.since !== since ? localHolder.since < since || !since : localHolder.id < pageId)) return lose({owner: "another tab in this browser"});
    }
    const answer = await sessionPost("/js8/session/claim", {force: force === true, role: "time"});
    if (!answer.ok) return lose(answer);
    held = true; since = Date.now();
    clearTimeout(retry);
    $("sessionBusy").hidden = true;
    openAudio();
    render();
  }
  setInterval(async () => {
    if (!held) return;
    const answer = await sessionPost("/js8/session/ping", {role: "time"});
    if (!answer.ok) lose(answer);
  }, SESSION_PING_MS);
  addEventListener("pagehide", () => {
    if (!held) return;
    goHome(true);
    if (channel) channel.postMessage({type: "released", id: pageId});
    try { fetch("/js8/session/release", {method: "POST", keepalive: true, headers: {"Content-Type": "application/json"}, body: JSON.stringify({token})}); } catch (_e) {}
    held = false;
  });
  addEventListener("pageshow", event => { if (event.persisted) claim(); });

  // ---- the radio --------------------------------------------------------------
  let polling = null;
  function poll() {
    return polling = polling || (async () => {
      try {
        const r = await fetch("/state?" + RADIO, {cache: "no-store", signal: deadline()});
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        Object.assign(radio, {connected: Boolean(j.connected), frequency: Number(j.frequency) || 0, mode: String(j.mode || ""),
          filter: Number(j.filter) || 1, tx: Boolean(j.tx), s: Number(j.smeterRaw) || 0,
          transceiverType: String(j.transceiverType || ""), radioName: String(j.radioName || ""), radioNameSeen: j.radioNameSeen === true});
      } catch (_e) { radio.connected = false; }
      polling = null;
      render();
    })();
  }
  async function command(payload, keepalive) {
    const r = await fetch("/cmd?" + RADIO, {method: "POST", keepalive: Boolean(keepalive), signal: keepalive ? undefined : deadline(),
      headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)});
    if (!r.ok) throw new Error(`the radio did not take ${payload.type}`);
  }
  const MODE = {LSB: 0, USB: 1, AM: 2, CW: 3, RTTY: 4, FM: 5, "CW-R": 7, "RTTY-R": 8};
  function modeCommand(mode, filter) {
    const data = /-D$/.test(mode), code = MODE[data ? mode.slice(0, -2) : mode];
    if (code === undefined) return null;
    const hex = n => String(n).padStart(2, "0");
    return {type: "civ.raw", data: "2600" + hex(code) + (data ? "01" : "00") + hex([1, 2, 3].includes(filter) ? filter : 1)};
  }
  async function until(test, what, ms = 4000) {
    const end = performance.now() + ms;
    for (;;) {
      await poll();
      if (test()) return;
      if (performance.now() > end) throw new Error(what);
      await sleep(120);
    }
  }
  async function tune(station, mine) {
    if (!radio.connected) throw new Error("the radio is not connected");
    if (radio.tx) throw new Error("the radio is transmitting");
    if (!home && radio.frequency) { home = {hz: radio.frequency, mode: radio.mode, filter: radio.filter}; saveHome(); }
    const hz = TimeDsp.dialHz(station);
    if (radio.frequency !== hz) {
      await command({type: "setFrequency", frequency: String(hz)});
      await until(() => radio.frequency === hz, "the radio does not tune here");
    }
    if (mine !== job) return;
    // filter 1, the widest: the codes need some hundreds of hertz on both sides
    if (radio.mode !== "USB-D" || radio.filter !== 1) {
      await command(modeCommand("USB-D", 1));
      await until(() => radio.mode === "USB-D", "the radio did not go to USB-D");
    }
    dialled = hz;
  }
  function saveHome() { try { home ? sessionStorage.setItem(HOME_KEY, JSON.stringify(home)) : sessionStorage.removeItem(HOME_KEY); } catch (_e) {} }
  // leaving: the page is going, nothing can be waited for
  async function goHome(leaving) {
    const h = home;
    if (!h) return;
    stop();
    home = null; dialled = 0; saveHome();
    const mode = modeCommand(h.mode, h.filter);
    try {
      const first = command({type: "setFrequency", frequency: String(h.hz)}, leaving);
      if (!leaving) await first; else first.catch(() => {});
      if (mode) { const second = command(mode, leaving); if (!leaving) await second; else second.catch(() => {}); }
    } catch (error) { note("scanNote", String(error.message), "bad"); }
    if (!leaving) poll();
  }

  // ---- audio -> worker ---------------------------------------------------------
  let session = null, worker = null, workerError = "", base = 0, lastFirst = -1;
  const scriptUrl = path => {
    const node = [...document.querySelectorAll("script[src]")].find(e => e.getAttribute("src").split("?")[0] === path);
    return node ? node.getAttribute("src") : path;
  };
  function startWorker() {
    worker = new Worker(scriptUrl("/time-dsp.js"));
    worker.onmessage = event => {
      const m = event.data;
      if (m.type === "report") take(m);
      else if (m.type === "level" && levelWait && m.id === levelWait.id) { levelWait.done(m); levelWait = null; }
      else if (m.type === "error") { workerError = m.message; render(); }
    };
    worker.onerror = event => { workerError = event.message || "the decoder did not start"; render(); };
    worker.postMessage({type: "init", wasmUrl: "/time-dsp.wasm?v=" + TIME_DSP_REV});
  }
  function openAudio() {
    if (session) return;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    session = new Js8Aud1Transport.Aud1WebSocketSession({url: `${scheme}://${location.hostname}:${AUDIO_PORT}/audiows?token=${encodeURIComponent(token)}`, WebSocketImpl: WebSocket})
      .onStatus(() => render()).onControl(() => render());
    session.onSamples((samples, rate, meta) => {
      const first = Number(meta && meta.firstSample);
      waterfall.ingest(samples);
      if (!Number.isSafeInteger(first)) return;
      worker.postMessage({type: "audio", samples, rate, first, ms: meta.arrivalMs});
    });
    session.start();
  }
  function closeAudio() { if (session) { session.stop(); session = null; } }

  const waterfall = new Spectrum.Waterfall({
    canvas: $("waterfallCanvas"), overlay: $("waterfallOverlay"), container: $("waterfall"),
    sampleRate: 8000, lowHz: 500, highHz: 2500,
    drawOverlay: (g, view) => {
      if (!dialled) return;
      const x = Math.round(waterfall.hzToX(1500));
      g.fillStyle = "#3ddbd9";                   // the accent, over a picture
      g.fillRect(x - 1, 0, 2, 7);
      g.fillRect(x - 1, g.canvas.height - 7, 2, 7);
    },
  });

  // ---- 1 and 2: how strong is each, which one ------------------------------------
  let job = 0, levelWait = null, levelId = 0;
  const list = () => stations.filter(s => s.key !== "dcf77p");      // its two codes are one station
  const station = () => TimeDsp.byKey(chosen);
  const margin = key => { const m = measured.get(key); return m && m.cn0 ? m.cn0 - TimeDsp.byKey(key).need : -99; };

  function measure(s, mine) {
    return new Promise((done, bad) => {
      const id = ++levelId, timer = setTimeout(() => { levelWait = null; bad(new Error("no audio from the radio")); }, 9000);
      levelWait = {id, done: m => { clearTimeout(timer); done(m); }, cancel: () => { clearTimeout(timer); bad(new Error("stopped")); }};
      // 0.8 s for the audio still on its way and for the radio's AGC
      worker.postMessage({type: "level", id, audioHz: s.hz - TimeDsp.dialHz(s), span: SPAN(s), skip: 800});
    });
  }
  async function scan() {
    const mine = stop();
    phase = "scanning";
    measured.clear(); chosen = "";
    note("scanNote", "");
    for (const s of list()) {
      measured.set(s.key, {busy: true});
      render();
      note("scanNote", `Listening to ${s.name}…`);
      let result;
      try {
        await tune(s, mine);
        if (mine !== job) return;
        const m = await measure(s, mine);
        await poll();
        result = {cn0: m.cn0, view: m.view, s: radio.s};
      } catch (error) { result = {error: String(error.message || error)}; }
      if (mine !== job) return;
      measured.set(s.key, result);
    }
    phase = "idle";
    const order = list().map(s => s.key).sort((a, b) => margin(b) - margin(a)), top = order[0];
    const errors = [...measured.values()].filter(m => m.error);
    if (margin(top) > -99) {
      // the strongest; PCSK225 counts less, its code needs 7 dB more (need)
      choose(top);
      note("scanNote", margin(top) >= 0 ? `The strongest here is ${station().name}. Choose another one if you like.`
        : `The strongest is ${station().name}, but it is weak: the code may not be read.`, margin(top) >= 0 ? "" : "warn");
    } else if (errors.length === measured.size) note("scanNote", `Nothing was measured: ${errors[0].error}.`, "bad");
    else note("scanNote", "No time station is heard. Long waves need a long wire or a loop, away from switching power supplies; at night they come from farther.", "warn");
    render();
  }
  function stop() {
    job++;
    if (levelWait) { levelWait.cancel(); levelWait = null; }
    for (const [k, m] of measured) if (m.busy) measured.delete(k);
    if (phase === "decoding") worker.postMessage({type: "listen", keys: []});
    phase = "idle";
    return job;
  }
  function choose(key) {
    const was = phase;
    if (was === "scanning") return;
    if (chosen === key && was !== "idle") return;
    chosen = key;
    if (was === "decoding") decode(); else render();
  }

  // ---- 3: what it says --------------------------------------------------------------
  const view = TimeView.create({second: $("second"), minute: $("minute"), fields: $("fields"), secondTitle: $("secondTitle"), minuteTitle: $("minuteTitle")});
  const ORDER = ["nothing", "carrier", "seconds", "time", "locked"];
  async function decode() {
    const mine = stop(), s = station();
    if (!s) return;
    phase = "decoding";
    for (const k in reports) delete reports[k];
    best = null; clockError = "";
    show(s.key);
    note("signalNote", "Tuning…");
    render();
    if (window.Pult) Pult.reveal($("picture"));
    try { await tune(s, mine); } catch (error) {
      if (mine !== job) return;
      phase = "idle"; note("signalNote", String(error.message) + ".", "bad"); render();
      return;
    }
    if (mine !== job) return;
    worker.postMessage({type: "listen", keys: s.key === "dcf77" ? ["dcf77", "dcf77p"] : [s.key]});
    render();
  }
  function show(key) { shown = key; view.show(key); }

  function take(m) {
    if (phase !== "decoding") return;
    const s = TimeDsp.byKey(m.key), r = m.report;
    if (s.hz !== station().hz) return;                       // of the station before
    reports[m.key] = m;
    if (m.key === shown) { view.take(r); view.draw(); }
    // The best that is confirmed; else the best that was read once.
    const rank = x => ORDER.indexOf(x.report.state) * 1000 - doubtOf(x);
    const known = Object.values(reports).filter(x => x.mark).sort((a, b) => rank(b) - rank(a))[0];
    if (known) {
      const t = TimeDsp.byKey(known.key), way = pos ? TimeDsp.wayKm(pos, t) / 299.79 : 0;
      best = {key: known.key, locked: known.report.state === "locked", sd: doubtOf(known),
        // UTC - performance.now(), ms: the mark left at utc, came so much later
        add: known.mark.utc * 1000 + t.late / 1000 + way + delay().ms - known.mark.ms};
    } else best = null;
    render();
  }
  const doubtOf = x => {
    const t = TimeDsp.byKey(x.key);
    return Math.hypot(Math.min(x.mark ? x.mark.se : 1, 5), t.sd / 1000, pos ? 0.1 : 3, delay().doubt);
  };
  const progress = () => Object.values(reports).reduce((n, m) => Math.max(n, ORDER.indexOf(m.report.state)), 0);

  // ---- 4: the clocks -----------------------------------------------------------------
  const model = () => IcomModels.liveRadioModel(radio) || "?";
  const delays = () => { try { return JSON.parse(localStorage.getItem(DELAY_KEY)) || {}; } catch (_e) { return {}; } };
  function delay() {
    const d = delays()[model()];
    return d && d.ms >= 0 ? {ms: d.ms, doubt: d.measured ? DELAY_DOUBT_MEASURED : DELAY_DOUBT, own: true} : {ms: DELAY_DEFAULT, doubt: DELAY_DOUBT};
  }
  function saveDelay(ms, was) {
    const all = delays();
    if (ms === null) delete all[model()]; else all[model()] = {ms: Math.round(ms), measured: was};
    try { localStorage.setItem(DELAY_KEY, JSON.stringify(all)); } catch (_e) {}
  }
  // {s: the server's answer, at: performance.now() it belongs to}
  async function askServer() {
    try { server = await WifiltClock.sync(3); } catch (_e) { server = null; }
    render();
  }
  const hostOff = () => (best && server ? best.add - (server.s.os - server.at) : null);     // + = the computer is slow
  const deviceOff = () => (best ? best.add - (WifiltClock.own() - performance.now()) : null);
  const sameMachine = () => /^(localhost|127\.|\[::1\])/.test(location.hostname) || (server && Math.abs(server.s.os - server.at - (WifiltClock.own() - performance.now())) < 20);

  async function setClock() {
    if (!best || !best.locked || clockBusy) return;
    clockBusy = true; clockError = "";
    render();
    try {
      server = await WifiltClock.sync(5);
      const now = performance.now();
      const answer = await fetch("/clock", {method: "POST", cache: "no-store", signal: deadline(), body: new URLSearchParams({token,
        mono: (server.s.mono + now - server.at).toFixed(3), utc: (best.add + now).toFixed(3),
        station: station().name, os: server.s.canSet === "no" ? "0" : "1"})});
      const s = await answer.json();
      if (!answer.ok) throw new Error(s.error === "not_holder" ? "another page took the radio over" : "the server refused the time");
      await WifiltClock.sync(4);
      WifiltClock.changed();
    } catch (error) { clockError = `The clock was not set: ${error.message}.`; }
    clockBusy = false;
    await askServer();
  }
  async function clockOff() {
    try { await fetch("/clock", {method: "POST", signal: deadline(), body: new URLSearchParams({token, off: "1"})}); } catch (_e) {}
    await WifiltClock.sync(1).catch(() => {});
    WifiltClock.changed();
    askServer();
  }

  // ---- drawing -------------------------------------------------------------------------
  function note(id, text, tone) { const e = $(id); if (e.textContent !== text) e.textContent = text; e.className = "time-note" + (tone ? " " + tone : ""); }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[c]));
  const khz = hz => (hz / 1000).toFixed(hz % 1000 ? (hz % 100 ? 3 : 1) : 0).replace(/(\.\d*?)0+$/, "$1");
  const dialText = hz => String(hz).padStart(7, "0").replace(/^(\d+)(\d{3})(\d{3})$/, "$1.$2.$3");
  const sUnits = raw => (raw <= 120 ? `S${Math.round(raw * 9 / 120)}` : `S9+${Math.round((raw - 120) / 2)}`);
  // ms, signed by who is late
  function offText(ms) {
    const a = Math.abs(ms);
    if (a < 0.5) return "right";
    const v = a < 1000 ? `${a.toFixed(0)} ms` : a < 60000 ? `${(a / 1000).toFixed(2)} s` : a < 7200000 ? `${(a / 60000).toFixed(1)} min` : a < 172800000 ? `${(a / 3600000).toFixed(1)} h` : `${(a / 86400000).toFixed(0)} days`;
    return `${v} ${ms > 0 ? "slow" : "fast"}`;
  }

  function renderStations() {
    const box = $("stations"), rows = list(), top = rows.map(s => s.key).filter(k => margin(k) > -99).sort((a, b) => margin(b) - margin(a))[0];
    if (box.dataset.keys !== rows.map(s => s.key).join()) {
      box.dataset.keys = rows.map(s => s.key).join();
      box.innerHTML = rows.map(s => `<button type="button" class="time-station" role="radio" data-key="${s.key}">
        <span class="mark" aria-hidden="true"></span><span><b>${s.name}</b><small class="khz">${khz(s.hz)} kHz</small></span>
        <span><span class="meter" aria-hidden="true"><i></i></span><small class="say"></small></span>
        <span><canvas width="124" height="48" aria-hidden="true"></canvas></span></button>`).join("");
    }
    for (const s of rows) {
      const el = box.querySelector(`[data-key="${s.key}"]`), m = measured.get(s.key), bar = el.querySelector("i"), say = el.querySelector(".say");
      el.setAttribute("aria-checked", String(chosen === s.key));
      el.disabled = phase === "scanning";
      el.classList.toggle("busy", Boolean(m && m.busy));
      const strong = m && m.cn0 ? Math.round(m.cn0) : 0;
      bar.style.width = m && !m.busy ? `${Math.max(0, Math.min(100, (strong - 20) * 100 / 55))}%` : "";
      bar.className = strong ? (margin(s.key) >= 0 ? "ok" : "poor") : "";
      const where = `${s.place}${pos ? ` · ${Math.round(TimeDsp.wayKm(pos, s) / 10) * 10} km` : ""}`;
      const html = !m || m.busy ? esc(where) : m.error ? esc(m.error) : !m.cn0 ? "not heard"
        : `${strong} dB · ${sUnits(m.s)}${s.key === top ? ' · <span class="best">strongest</span>' : margin(s.key) < 0 ? " · weak" : ""}`;
      if (say.dataset.html !== html) { say.dataset.html = html; say.innerHTML = html; }
      el.title = where;
      drawView(el.querySelector("canvas"), m && m.view);
    }
  }
  // 100 Hz to each side of where the carrier should be
  function drawView(cv, v) {
    const sig = v ? v.join() : "";
    if (cv.dataset.sig === sig) return;
    cv.dataset.sig = sig;
    const g = cv.getContext("2d"), w = cv.width, h = cv.height;
    g.clearRect(0, 0, w, h);
    if (!v || !v.length) return;
    g.strokeStyle = "#b8b8b8"; g.lineWidth = 2;
    g.beginPath();
    v.forEach((db, i) => { const x = i * w / (v.length - 1), y = h - 3 - Math.max(0, Math.min(1, db / 50)) * (h - 6); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke();
  }

  const WAIT = {
    nothing: ["Looking for the carrier…", ""], carrier: ["The carrier is there. Looking for the seconds in it, up to half a minute.", ""],
    seconds: ["The seconds are found. Reading a whole minute, one to two minutes.", ""],
    time: ["The time was read once. The next minute has to say the same.", ""], locked: ["The time is confirmed by a second reading.", ""],
  };
  function renderSignal() {
    const on = phase === "decoding", n = on ? progress() : 0;
    $("steps").querySelectorAll("li").forEach((li, i) => { li.className = !on ? "" : n > i ? "done" : n === i ? "now" : ""; if (on && n === i) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
    $("picture").hidden = !on;
    $("codes").hidden = !on || chosen !== "dcf77";
    $("codes").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.code === shown)));
    const r = reports[shown] && reports[shown].report;
    $("signalSummary").textContent = on ? `${station().name}${r && r.cn0 !== null ? ` · ${Math.round(r.cn0)} dB` : ""}` : "";
    if (workerError) note("signalNote", `The decoder stopped: ${workerError}`, "bad");
    else if (on && dialled && radio.connected && radio.frequency && radio.frequency !== dialled) note("signalNote", "The radio was tuned somewhere else. Press DECODE to come back.", "warn");
    else if (on && dialled && (session && !session.hello)) note("signalNote", "Waiting for the radio's audio…", "warn");
    else if (on && dialled) note("signalNote", ...WAIT[ORDER[n]]);
    else if (!on && $("signalNote").className === "time-note") note("signalNote", "Nothing is decoded yet: scan, choose a station, DECODE.");
  }

  function renderClock() {
    const s = server && server.s, off = hostOff(), dev = deviceOff(), fact = (id, ms) => {
      const e = $(id);
      e.textContent = ms === null ? "—" : offText(ms);
      e.className = ms === null || !best ? "" : Math.abs(ms) > Math.max(100, 2 * best.sd) ? "off" : "ok";
    };
    fact("hostOff", off);
    const same = sameMachine();
    $("hostLabel").textContent = same ? "This computer's clock" : "Clock of the computer with WIFILT";
    $("deviceRow").hidden = same || !best;
    fact("deviceOff", dev);
    $("doubt").textContent = best ? `± ${Math.max(1, Math.round(best.sd))} ms` : "—";
    $("clockSummary").textContent = best ? (best.locked ? "ready to set" : "not confirmed yet") : "";

    const ready = Boolean(best && best.locked && s), asks = s && s.job === "asking";
    const button = $("setClock");
    button.disabled = !ready || clockBusy || asks;
    button.textContent = asks ? "WAITING FOR WINDOWS…" : clockBusy ? "SETTING…" : s && s.canSet === "no" ? "SET WIFILT'S CLOCK" : "SET THE COMPUTER'S CLOCK";
    button.classList.toggle("quiet", Boolean(s && s.ntp === true && s.canSet !== "no"));

    const platform = (WifiltClock.platform || "");
    let text = "", tone = "";
    if (clockError) { text = clockError; tone = "bad"; }
    else if (!s) text = "";
    else if (asks) text = "Windows asks on its screen whether WIFILT may change the clock. Until then WIFILT uses its own.";
    else if (s.source === "app" && s.why) { text = `The computer's clock was not changed: ${s.why}. WIFILT uses its own.`; tone = "warn"; }
    else if (s.ntp === true) text = "The system already keeps this clock right over the network, and would take a change back.";
    else if (s.canSet === "ask") text = "Windows will ask for permission. Without it WIFILT gets a clock of its own.";
    else if (s.canSet === "no" && platform === "android") text = "Android does not let an app set its clock. WIFILT gets a clock of its own, which all its pages use.";
    else if (s.canSet === "no" && platform === "windows") text = "The clock of Windows can be set only from a browser on that computer. From here WIFILT gets a clock of its own.";
    else if (s.canSet === "no") text = "WIFILT may not set this computer's clock, so it gets one of its own, which all its pages use.";
    note("setNote", text, tone);
    if (s && s.canSet === "no" && platform === "linux" && !clockError) {
      const e = $("setNote");
      e.append(" To allow it: ");
      const code = document.createElement("code");
      code.textContent = "sudo setcap cap_net_bind_service,cap_sys_time=+ep <path to wifilt>";
      e.append(code, ", then restart WIFILT.");
    }
    $("internal").hidden = !(s && s.active);
    if (s && s.active) {
      const age = s.ageS < 90 ? "just now" : s.ageS < 5400 ? `${Math.round(s.ageS / 60)} min ago` : `${Math.round(s.ageS / 3600)} h ago`;
      $("internalText").textContent = s.source === "os" ? `The computer's clock was set from ${s.station} ${age}. All WIFILT pages follow it.`
        : `WIFILT runs on its own clock, set from ${s.station} ${age}, until it is closed.`;
    }
    // the delay: with a clock known to be right, the difference is the delay's own error
    const d = delay();
    if (document.activeElement !== $("delay")) $("delay").value = String(d.ms);
    const can = ready && s.ntp === true && off !== null && Math.abs(off) < 400;
    $("measureDelay").hidden = !can;
    note("delayNote", can ? "This computer's clock is synchronized over the network, so the delay can be measured against it."
      : d.own ? `Kept for the ${model()} in this browser.` : `An estimate, good to ± ${DELAY_DOUBT} ms. It can be measured once, while the computer's clock is synchronized over the network.`);
    const t = station();
    note("wayNote", t ? (pos ? `The signal is ${(TimeDsp.wayKm(pos, t) / 299.79).toFixed(2)} ms on its way from ${t.place}.` : "Without a locator in SETUP the way from the transmitter is not counted: up to some 7 ms.") : "");
  }

  // The studio clock (IonoSpotter's time-dial.js): a lamp a second round the time.
  const GLYPH = {0: [14, 17, 17, 17, 17, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], 3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2],
    5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 2, 12], "-": [0, 0, 0, 14, 0, 0, 0]};
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  function drawDial() {
    const cv = $("dial"), w = cv.clientWidth;
    if (!w) return;
    const ms = best ? best.add + performance.now() : null, iso = ms === null ? "" : new Date(ms).toISOString();
    const t = ms === null ? "--:--:--" : iso.slice(11, 19), colon = calm.matches || ms === null || ms % 1000 < 500, k = Math.min(3, devicePixelRatio || 1);
    const tone = best && best.locked ? "#3ddbd9" : "#f5bd4f", sig = [t, colon, tone, w, k].join();
    if (cv.dataset.sig === sig) return;
    cv.dataset.sig = sig;
    if (cv.width !== Math.round(w * k)) { cv.width = cv.height = Math.round(w * k); }
    const g = cv.getContext("2d"), c = w / 2, none = ms === null, sec = none ? -1 : Number(t.slice(6)), halo = none ? "#00000000" : tone + "29", dark = none ? "#474747" : tone + "24";
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, w);
    const disc = (x, y, r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill(); };
    const lamp = (x, y, r, on) => { if (on) disc(x, y, 1.75 * r, halo); disc(x, y, r, on ? (none ? "#6f6f6f" : tone) : dark); };
    for (let i = 0; i < 60; i++) {
      const a = (i - 15) * Math.PI / 30, at = r => [c + Math.cos(a) * w * r, c + Math.sin(a) * w * r];
      lamp(...at(0.42), w * 0.011, i <= sec);
      if (i % 5 === 0) lamp(...at(0.47), w * 0.011, !none);
    }
    const put = (text, top, p) => {
      let x = c - ([...text].reduce((n, ch) => n + (ch === ":" ? 2 : 6), -1) - 1) * p / 2;
      for (const ch of text) {
        if (ch === ":") { for (const y of [2, 4]) lamp(x, top + y * p, 0.4 * p, !none && colon); x += 2 * p; continue; }
        GLYPH[ch].forEach((row, y) => { for (let b = 0; b < 5; b++) if (row >> (4 - b) & 1) lamp(x + b * p, top + y * p, 0.42 * p, true); });
        x += 6 * p;
      }
    };
    const p = 0.0255 * w;
    put(t.slice(0, 5), c - 5.6 * p, p);
    put(t.slice(6), c + 3.4 * p, 0.8 * p);
    const day = ms === null ? "the time is not read yet" : `${new Date(ms).toLocaleDateString("en-GB", {timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric"})} · UTC from ${TimeDsp.byKey(best.key).name}`;
    if ($("dialNote").textContent !== day) $("dialNote").textContent = day;
    cv.setAttribute("aria-label", ms === null ? "No time yet" : `${t} UTC`);
  }

  let drawing = false;
  function render() {                          // many a second ask for it; one is enough
    if (drawing) return;
    drawing = true;
    requestAnimationFrame(() => { drawing = false; paint(); });
  }
  function paint() {
    const slot = LanGate.slot ? LanGate.slot() : 0, audio = Boolean(session && session.hello);
    $("trxSlotLabel").textContent = slot ? `TRX${slot}` : "TRX";
    $("trxFrequencyValue").textContent = radio.frequency ? dialText(radio.frequency) : "--.---.---";
    $("trxMode").textContent = radio.mode || "---";
    $("radioModel").textContent = IcomModels.liveRadioModel(radio) || "--";
    $("aud1State").textContent = "AUD1 " + (audio ? "ready" : "—");
    $("linkState").textContent = radio.connected ? "● ONLINE" : "● OFFLINE";
    $("linkState").classList.toggle("error", !radio.connected);
    $("trxReconnect").hidden = radio.connected;
    $("goHome").hidden = !home || phase === "scanning";
    if (home) { $("goHome").textContent = `BACK TO ${dialText(home.hz)}`; $("goHome").title = `Stop, and give the radio its frequency and ${home.mode || "mode"} back. Leaving the page does the same.`; }
    const can = held && radio.connected && audio && !radio.tx;
    $("scan").disabled = !can && phase !== "scanning";
    $("scan").textContent = phase === "scanning" ? "STOP" : measured.size ? "SCAN AGAIN" : "SCAN";
    $("scan").classList.toggle("quiet", phase === "scanning" || Boolean(chosen));
    $("decode").disabled = (!can || !chosen || phase === "scanning") && phase !== "decoding";
    const away = phase === "decoding" && dialled && radio.frequency && radio.frequency !== dialled;
    $("decode").textContent = phase === "decoding" && !away ? "STOP" : "DECODE";
    $("decode").classList.toggle("quiet", phase === "decoding" && !away);
    $("decodeNote").textContent = chosen ? `${station().name}, ${khz(station().hz)} kHz: the time takes two to three minutes.` : "Scan first, or choose a station.";
    $("stationsSummary").textContent = phase === "scanning" ? "scanning…" : chosen ? station().name : "";
    $("spectrumSummary").textContent = dialled ? "the carrier is at 1500 Hz" : "the radio's audio";
    renderStations();
    renderSignal();
    renderClock();
  }

  // ---- start --------------------------------------------------------------------------------
  const TIME_DSP_REV = "e7ea8139"; // stamped from /time-dsp.js
  $("scan").addEventListener("click", () => { if (phase === "scanning") { stop(); note("scanNote", "Stopped."); render(); } else scan(); });
  $("decode").addEventListener("click", () => {
    if (phase === "decoding" && radio.frequency === dialled) { stop(); best = null; render(); } else decode();
  });
  $("stations").addEventListener("click", e => { const b = e.target.closest("[data-key]"); if (b) choose(b.dataset.key); });
  $("stations").addEventListener("keydown", e => {
    const step = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1}[e.key], all = [...$("stations").children], i = all.indexOf(document.activeElement);
    if (!step || i < 0) return;
    e.preventDefault();
    all[(i + step + all.length) % all.length].focus();
  });
  $("codes").addEventListener("click", e => { const b = e.target.closest("[data-code]"); if (b) { show(b.dataset.code); const m = reports[shown]; if (m) view.take(m.report); view.draw(); render(); } });
  $("setClock").addEventListener("click", setClock);
  $("clockOff").addEventListener("click", clockOff);
  $("goHome").addEventListener("click", () => goHome(false));
  $("sessionTakeover").addEventListener("click", () => claim(true));
  $("delay").addEventListener("change", () => { const v = Number($("delay").value); saveDelay($("delay").value.trim() && v >= 0 && v <= 500 ? v : null, false); render(); });
  $("measureDelay").addEventListener("click", () => {
    const off = hostOff(), ms = delay().ms - off;
    if (!(ms >= 0 && ms <= 500)) return note("delayNote", `That gives ${ms.toFixed(0)} ms, which cannot be: is the clock really synchronized?`, "warn");
    saveDelay(ms, true);
    render();
  });
  $("trxReconnect").addEventListener("click", async () => {
    $("trxReconnect").disabled = true;
    try { await fetch("/lan/reconnect", {method: "POST", signal: deadline(12000)}); } catch (_e) {}
    $("trxReconnect").disabled = false;
  });
  new ResizeObserver(() => view.draw()).observe($("picture"));
  addEventListener("resize", () => waterfall.resize());

  function setGrid(grid) { pos = TimeDsp.gridPos(grid); stations = TimeDsp.near(pos); render(); }
  const identity = StationIdentity.read().then(st => setGrid(st && st.grid)).catch(() => setGrid(""));
  StationIdentity.watch(() => ({call: "", grid: ""}), changes => { if (changes.grid) setGrid(changes.grid); });
  fetch("/health.json", {cache: "no-store"}).then(r => r.json()).then(h => { WifiltClock.platform = h.platform; render(); }).catch(() => {});
  try { home = JSON.parse(sessionStorage.getItem(HOME_KEY)); } catch (_e) {}

  Promise.all([LanGate.gate(), identity]).then(([ready]) => {
    if (!ready) return;
    startWorker();
    waterfall.resize();
    poll();
    setInterval(poll, STATE_MS);
    askServer();
    setInterval(() => { if (!document.hidden && !clockBusy) askServer(); }, 5000);
    setInterval(drawDial, 100);
    drawDial();
    claim();
  });
})();
