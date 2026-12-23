// OHF page (/ohf.html): open-hf-2800 (NT7S, MIT) over ICOM-LAN. The modem
// (ohf-modem.js in a Worker) listens to the 2.8 kHz channel and the four
// 500 Hz slots; the link engine (ohf-link.js) runs here and drives it --
// datagrams, beacons, links with IR-HARQ and ACM, chat and files. Session
// lease, /state polling, RF power, CAL PLAN and QRPlog hand-off are the same
// as on the JTTY page, so the pages behave alike (docs/ohf-implementace.md §2).
(function () {
  "use strict";

  const AUDIO_WS_PORT =
    Number(new URLSearchParams(location.search).get("audioPort")) ||
    Number((window.WIFILT_PORTS || {}).audio) || 83;
  const STATE_POLL_MS = 1000, TICK_MS = 50, MODEM_BUSY_MS = 5000, HEARD_RENDER_MS = 2000;
  const FETCH_TIMEOUT_MS = 8000, FETCH_FLASH_TIMEOUT_MS = 12000;
  const fetchDeadline = (ms = FETCH_TIMEOUT_MS) => AbortSignal.timeout(ms);
  const SESSION_PING_MS = 5000, SESSION_RETRY_MS = 3000, SESSION_PROBE_MS = 250;
  const RADIO_STATE_URL = "/state?radio=lan";
  const RADIO_CMD_URL = "/cmd?radio=lan";
  const DEFAULT_RX_RATE = 8000;
  const STREAM = OhfL2.STREAM;
  const te = new TextEncoder();

  const $ = id => document.getElementById(id);
  const dom = {};
  for (const id of [
    "trxFrequencyValue", "trxMode", "radioModel", "linkState", "trxFrequency",
    "frequencyMenu", "trxSlotLabel", "trxReconnect", "trxPower", "trxPowerWatts", "trxSupply",
    "aud1State", "ttControl", "planField", "planButton", "planButtonValue", "calField",
    "sessionBusy", "sessionBusyWhere", "sessionTakeover",
    "ohfWidthPill", "ohfHoldPill", "ohfBusyPill", "ohfDecodes",
    "waterfall", "waterfallCanvas", "spectrumSummary", "ohfScope", "ohfLiveSpectrum", "ohfScopeOverlay", "liveSpectrumCanvas",
    "linkSummary", "ohfPeer", "ohfConnectGear", "ohfConnect", "ohfDisconnect", "ohfAbort", "ohfMyCall",
    "ohfState", "ohfPeerShown", "ohfGear", "ohfSnr", "ohfEvm", "ohfCfo", "ohfDelay", "ohfTxCheck",
    "ohfBeaconNow", "ohfIdNow", "ohfQueue", "ohfTxLog", "ohfConstellation",
    "chatSummary", "ohfChatClear", "ohfChatLog", "ohfChatTo", "ohfChatText", "ohfChatAck", "ohfChatSend", "ohfMacros",
    "heardSummary", "ohfHeard", "ohfHeardEmpty",
    "qsoSummary", "ohfQsoProfile", "ohfQsoRef", "ohfQsoExch", "ohfQsoGear", "ohfQsoStructured", "ohfQsoQueue", "ohfQsoQueueEmpty",
    "ohfQsoActive", "ohfQsoActiveSaid", "ohfQsoCq", "ohfQsoAnswer", "ohfQsoTu", "ohfQsoTuNext", "ohfQsoRepeat", "ohfQsoCancel",
    "ohfQsoLast", "ohfQsoLogged", "ohfQsoViewLog", "ohfQsoAdif",
    "filesSummary", "ohfFileInput", "ohfFileSend", "ohfFileTx", "ohfFileTxStop", "ohfFileRxStop", "ohfInbox",
    "ohfSettingsSection", "settingsSummary",
    "ohfRfPowerField", "ohfRfPercent", "ohfRfPercentWatts", "ohfRfPercentSet", "ohfRfPercentState",
    "ohfNarrowOnly", "ohfSlot", "ohfDgramGear", "ohfBeaconMin", "ohfBeaconNarrow", "ohfCaps",
    "ohfMaxGear", "ohfAccept", "ohfMonitor", "ohfAutoAck", "ohfNarrowSlots", "ohfExpire",
    "ohfTestBurst", "ohfReport", "ohfRxWav", "ohfHostPill",
  ]) dom[id] = $(id);

  const state = {
    radio: {connected: false, transceiverType: "", radioName: "", radioNameSeen: false,
      mode: "", frequency: 0, tx: false, rfPower: 0, rfPowerSeen: false},
    myCall: "", myGrid: "", rxRate: DEFAULT_RX_RATE,
    rxStats: {busy: false, active: false, channelBusy: false, bursts: 0, headers: 0, payloads: 0},
    lastRx: null, modemBusyOn: false,
  };

  let settings = OhfSettings.load(window.localStorage);
  function saveSettings() { settings = OhfSettings.save(window.localStorage, settings); }

  const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[c]));
  const utcHm = (d = new Date()) => d.toISOString().slice(11, 16);

  // ── session lease (jtty.js §lease, role "ohf") ──────────────────────────

  const SESSION_TOKEN_KEY = "js8lan.session.token.v1";
  let sessionTokenCache = null, sessionHeld = false, sessionRetryTimer = null,
      sessionSince = 0, sessionLocalHolder = null;

  function makeToken() {
    const bytes = new Uint8Array(16);
    if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }
  function sessionToken() {
    if (sessionTokenCache) return sessionTokenCache;
    let token = null;
    try { token = sessionStorage.getItem(SESSION_TOKEN_KEY); } catch (_error) {}
    if (!token) {
      token = makeToken();
      try { sessionStorage.setItem(SESSION_TOKEN_KEY, token); } catch (_error) {}
    }
    sessionTokenCache = token;
    return token;
  }

  const pageId = makeToken();
  const channel = (() => { try { return new BroadcastChannel("js8lan.session"); } catch (_error) { return null; } })();
  if (channel) channel.onmessage = event => {
    const message = event.data || {};
    if (message.id === pageId) return;
    if (message.type === "probe" && sessionHeld)
      channel.postMessage({type: "held", id: pageId, since: sessionSince});
    if (message.type === "held") sessionLocalHolder = {id: message.id, since: Number(message.since) || 0};
    if (message.type === "released" && !sessionHeld) scheduleSessionRetry(200);
    if (message.type === "evict" && sessionHeld) loseSession({});
  };

  function probeLocalHolder() {
    if (!channel) return Promise.resolve(null);
    sessionLocalHolder = null;
    channel.postMessage({type: "probe", id: pageId});
    return new Promise(resolve => setTimeout(() => resolve(sessionLocalHolder), SESSION_PROBE_MS));
  }
  function localHolderOutranks(holder) {
    if (!holder) return false;
    if (holder.since !== sessionSince) return holder.since < sessionSince;
    return holder.id < pageId;
  }

  async function sessionPost(path, extra) {
    try {
      const response = await fetch(path, {method: "POST", cache: "no-store", signal: fetchDeadline(),
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({token: sessionToken(), ...extra})});
      if (response.status !== 409) return {granted: true};
      const info = await response.json().catch(() => ({}));
      return {granted: false, owner: info.owner || "", ageMs: Number(info.ageMs) || 0};
    } catch (_error) { return {granted: true}; }
  }

  function scheduleSessionRetry(delayMs = SESSION_RETRY_MS) {
    if (sessionRetryTimer) clearTimeout(sessionRetryTimer);
    sessionRetryTimer = setTimeout(claimSession, delayMs);
  }

  function markHeld() {
    sessionHeld = true; sessionSince = Date.now();
    if (sessionRetryTimer) { clearTimeout(sessionRetryTimer); sessionRetryTimer = null; }
    dom.sessionBusy.hidden = true;
    openSession();
    render();
  }

  function loseSession(info) {
    ohfTx.abort("session lost");
    closeSession();
    sessionHeld = false;
    dom.sessionBusy.hidden = false;
    dom.sessionBusyWhere.textContent = info.owner ? `held by ${info.owner}` : "";
    scheduleSessionRetry();
    render();
  }

  async function claimSession(force = false) {
    const holder = await probeLocalHolder();
    if (holder && localHolderOutranks(holder) && !force) {
      loseSession({owner: "another tab in this browser"});
      return;
    }
    const claim = await sessionPost("/js8/session/claim", {force, role: "ohf"});
    if (!claim.granted) { loseSession(claim); return; }
    markHeld();
  }

  setInterval(async () => {
    if (!sessionHeld) return;
    const ping = await sessionPost("/js8/session/ping", {role: "ohf"});
    if (!ping.granted) loseSession(ping);
  }, SESSION_PING_MS);

  addEventListener("pagehide", () => {
    if (!sessionHeld) return;
    if (channel) channel.postMessage({type: "released", id: pageId});
    try {
      fetch("/js8/session/release", {method: "POST", keepalive: true,
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({token: sessionToken()})});
    } catch (_error) { /* leaving anyway */ }
  });

  // ── radio state ─────────────────────────────────────────────────────────

  let statePollInFlight = false;
  async function pollState() {
    if (statePollInFlight) return;
    statePollInFlight = true;
    try {
      const response = await fetch(RADIO_STATE_URL, {cache: "no-store", signal: fetchDeadline()});
      if (!response.ok) throw new Error(String(response.status));
      const json = await response.json();
      state.radio = {
        connected: Boolean(json.connected),
        transceiverType: String(json.transceiverType || ""),
        radioName: String(json.radioName || ""),
        radioNameSeen: json.radioNameSeen === true,
        mode: String(json.mode || ""),
        frequency: Number(json.frequency) || 0,
        tx: Boolean(json.tx),
        rfPower: Number(json.rfPower) || 0,
        rfPowerSeen: json.rfPowerSeen === true,
        supplyVolts: Number(json.supplyVolts) || 0,
      };
      rfPowerAuto.onPollSuccess();
    } catch (_error) {
      state.radio.connected = false;
    } finally { statePollInFlight = false; }
    render();
  }

  const liveRadioModel = () => IcomModels.liveRadioModel(state.radio);

  async function command(payload) {
    const response = await fetch(RADIO_CMD_URL, {method: "POST", signal: fetchDeadline(),
      headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)});
    if (!response.ok) {
      const info = await response.json().catch(() => ({}));
      throw new Error(info.error || `${payload.type} failed (${response.status})`);
    }
    return true;
  }
  async function commandJson(payload) {
    const response = await fetch(RADIO_CMD_URL, {method: "POST", signal: fetchDeadline(),
      headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)});
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || `${payload.type} failed (${response.status})`);
    return json;
  }

  function waitForState(predicate, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + timeoutMs;
      (function check() {
        if (predicate(state.radio)) return resolve();
        if (Date.now() > deadline) return reject(new Error("timed out waiting for the radio"));
        setTimeout(check, 250);
      })();
    });
  }

  const formatFrequency = hz => {
    const s = String(Math.round(hz)).padStart(7, "0");
    return `${s.slice(0, -6)}.${s.slice(-6, -3)}.${s.slice(-3)}`;
  };

  // ── dial frequency: calling presets of open-hf-2800's bandplan profiles ──
  // (data/ohf-bandplan.js). The profile is the operator's choice in this menu,
  // or else the one upstream suggests for the callsign. Choosing a preset tunes
  // the TRX and, like upstream's GUI (auto_narrow_on_preset), sets the width:
  // a "N" preset turns 500 Hz on, a wide one turns it off.

  const bandplanProfile = () => OhfBandplan.resolve(settings.bandplan, state.myCall);
  function bandplanAdvisory() {
    if (!state.radio.connected || !state.radio.frequency) return null;
    return OhfBandplan.advisory(bandplanProfile(), state.radio.frequency, {narrow: settings.narrowOnly});
  }
  function renderFrequencyMenu() {
    dom.frequencyMenu.innerHTML = OhfBandplan.menuHtml({selected: settings.bandplan, call: state.myCall,
      dialHz: state.radio.connected ? state.radio.frequency : 0, narrow: settings.narrowOnly});
    frequencyMenuKey = menuKey();
  }
  let frequencyMenuKey = "";
  const menuKey = () => `${state.radio.frequency || 0}|${settings.bandplan}|${settings.narrowOnly}|${state.myCall}`;
  function closeFrequencyMenu() {
    dom.frequencyMenu.hidden = true;
    dom.trxFrequency.setAttribute("aria-expanded", "false");
  }
  async function requestFrequency(hz, narrow) {
    closeFrequencyMenu();
    let width = null;
    if (narrow != null && Boolean(narrow) !== settings.narrowOnly) {
      if (engine && engine.state !== "IDLE") chatSys("Width unchanged: close the link before changing it.");
      else width = Boolean(narrow);
    }
    const setWidth = () => changeSettings(s => { s.narrowOnly = width; }, {receiver: true});
    // upstream v0.6.0-beta.4 (#97): 500 Hz before the QSY, 2.8 kHz only once the radio took it
    if (width === true) setWidth();
    try { await command({type: "setFrequency", frequency: String(hz)}); }
    catch (_error) { return; /* pollState shows what the radio did */ }
    if (width === false) setWidth();
  }

  // ── AUD1 ────────────────────────────────────────────────────────────────

  let session = null;
  function audioUrl() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    return `${scheme}://${location.hostname}:${AUDIO_WS_PORT}/audiows?token=${encodeURIComponent(sessionToken())}`;
  }
  function openSession() {
    if (session) return session;
    session = new Js8Aud1Transport.Aud1WebSocketSession(
        {url: audioUrl(), WebSocketImpl: WebSocket, wallNow: () => Date.now()})
      .onStatus(() => render())
      .onControl(message => {
        if (gainCal && gainCal.running) gainCal.onControl(message);
        hostLink.control(message);
        render();
      });
    session.onSamples(onSamples);
    session.start();
    return session;
  }
  function closeSession() {
    ohfTx.reset();
    rxNextSample = null;
    if (session) { session.stop(); session = null; }
    state.modemBusyOn = false;
  }

  // Own TX: the receiver gets silence of the same length (gap), so its clock
  // keeps running and it never decodes this transmitter. A lost radio packet
  // shows as a jump in firstSample: filled with silence, as jtty.js does.
  let rxNextSample = null;
  function onSamples(samples, rate, metadata) {
    if (rate && rate !== state.rxRate) {
      state.rxRate = rate;
      receiver.configure(receiverConfig());
      scope.setSampleRate(rate);
      rxNextSample = null;
    }
    const first = metadata ? Number(metadata.firstSample) : NaN;
    if (Number.isSafeInteger(first)) {
      const hole = rxNextSample === null ? 0 : first - rxNextSample;
      if (hole > 0 && hole <= 2 * state.rxRate) {
        if (session && session.ptt) receiver.gap(hole);
        else receiver.push(new Float32Array(hole));
      }
      rxNextSample = first + samples.length;
    }
    if ((session && session.ptt) || ohfTx.busy()) { receiver.gap(samples.length); return; }
    rxRing.push(samples, state.rxRate);
    receiver.push(samples);
    scope.ingest(samples);
  }

  // ── scope ───────────────────────────────────────────────────────────────

  const scope = OhfScope.create({
    scopeEl: dom.ohfScope, liveCanvas: dom.liveSpectrumCanvas, liveContainer: dom.ohfLiveSpectrum,
    waterfallCanvas: dom.waterfallCanvas, waterfallContainer: dom.waterfall,
    overlayCanvas: dom.ohfScopeOverlay, sampleRate: DEFAULT_RX_RATE,
    slots: () => (settings.narrowSlots ? OhfDemod.DEFAULT_NARROW_SLOTS_HZ.concat([1500]) : [1500]),
    selected: () => settings.slotHz,
    narrowOnly: () => settings.narrowOnly,
    transmitting: () => (txShown ? txShown : null),
    onSlot: hz => { settings.slotHz = hz; saveSettings(); renderSettingsFields(); applyBeacon(); },
  });
  let txShown = null;

  // ── receiver ────────────────────────────────────────────────────────────

  const scriptUrl = path => {
    const node = [...document.querySelectorAll("script[src]")]
      .find(element => element.getAttribute("src").split("?")[0] === path);
    return node ? node.getAttribute("src") : path;
  };
  const receiverConfig = () => ({fsAudio: state.rxRate, narrowSlots: settings.narrowSlots, wide: !settings.narrowOnly});

  const receiver = OhfRx.create({
    modemUrl: scriptUrl("/ohf-modem.js"),
    scripts: ["/ohf-core.js", "/ohf-phy.js", "/ohf-demod.js"].map(p => new URL(scriptUrl(p), location.href).href),
    config: receiverConfig(),
    onEvents: (events, stats) => {
      if (stats) state.rxStats = stats;
      for (const e of events) onBurst(e);
      renderPills();
    },
    onError: message => { dom.ohfDecodes.textContent = "RX error"; dom.ohfDecodes.title = message; },
  });

  function onBurst(e) {
    if (!e.detected) return;
    state.lastRx = e;
    burstRing.push(burstSummary(e));
    if (burstRing.length > 300) burstRing.splice(0, burstRing.length - 300);
    const h = e.header;
    if (e.constellation && e.constellation.length)
      OhfScope.drawConstellation(dom.ohfConstellation, e.constellation,
        `${h ? h.gearId : "?"} ${e.modulation || ""} ${Number.isFinite(e.snrDb) ? e.snrDb.toFixed(1) + " dB" : ""}`);
    const hz = e.carrierHz + (e.cfoHz || 0);
    // a Compact Narrow Short-SACK (open-hf-2800 v0.6.1-beta.3) carries no call: marked SACK
    if (h) scope.markDecode(hz, `${e.shortSack ? "SACK" : h.callsign} ${Math.round(e.snrDb)}`, e.payloadOk || h.isBeacon);
    if (engine) engine.handleRx(e);
    else if (e.shortSack) txLog(`RX SHORT-SACK ${e.shortSack.robust ? "robust" : "fast"} ack ${e.shortSack.ackSeq} SNR ${e.snrDb.toFixed(1)} dB`, "rx");
    else if (h) txLog(`RX ${h.callsign} ${h.gearId} ${e.payloadOk ? "OK" : "payload CRC"} SNR ${e.snrDb.toFixed(1)} dB`, "rx");
    scheduleRender();
  }

  // ── TX ──────────────────────────────────────────────────────────────────

  const ohfTx = OhfTx.create({session: () => session, gain: () => resolvedGain(), onTick: () => renderPills()});

  function txBlockingReason() {
    if (!state.myCall) return "no call in SETUP → Identity";
    if (!sessionHeld || !session || !session.hello) return "the AUD1 session is not ready";
    if (!state.radio.connected) return "the radio is not connected";
    if (gainCal.running || (gainPlan && gainPlan.running)) return "a TX calibration is running";
    return "";
  }

  const backend = {
    async transmit(req, gate) {
      const blocked = txBlockingReason();
      if (blocked) { txLog(`TX refused: ${blocked}`, "warn"); return {sent: false}; }
      if (ohfTx.busyOrStarting()) return {sent: false};
      let enc;
      try {
        enc = req.kind === "beacon"
          ? await receiver.encode(null, {narrow: req.narrow, callsign: req.callsign, grid: req.grid, pwrDbm: req.pwrDbm, caps: req.caps, seqNum: req.seqNum, carrierHz: req.carrierHz}, true)
          : await receiver.encode(req.wire, {gearId: req.gearId, callsign: req.callsign, seqNum: req.seqNum, rv: req.rv, carrierHz: req.carrierHz}, false);
      } catch (error) {
        txLog(`TX encode failed: ${error.message || error}`, "warn");
        return {sent: false};
      }
      if (!gate()) return {sent: false};
      const narrow = req.kind === "beacon" ? req.narrow : OhfLink.isNarrowGear(req.gearId);
      const half = narrow ? OhfScope.NARROW_HALF_HZ : OhfScope.WIDE_HALF_HZ;
      txShown = {lowHz: req.carrierHz - half, highHz: req.carrierHz + half};
      let keyed = false;
      try {
        const p = ohfTx.send(enc.audio, {toneHz: req.carrierHz, label: req.label || "BEACON"});
        keyed = true;
        await p;
        return {sent: true, aborted: false, keyed: true};
      } catch (error) {
        txLog(`TX ${req.label || "BEACON"}: ${error.message || error}`, "warn");
        return keyed ? {sent: true, aborted: true, keyed: true} : {sent: false};
      } finally {
        txShown = null;
        scheduleRender();
      }
    },
    isRxActive: () => Boolean(state.rxStats.busy),
    isBurstActive: () => Boolean(state.rxStats.active),
    isChannelBusy: () => Boolean(state.rxStats.channelBusy),
    dialHz: () => (state.radio.connected && state.radio.frequency ? state.radio.frequency : null),
    notifyPeerFrameDecoded: () => receiver.busyControl("clearHang"),
    resetBusyBaseline: () => receiver.busyControl("relearn"),
    // v0.6: OHFD's sub-band out of BUSY in narrow mode (the engine decides when; no slot of
    // ohf-settings' SLOTS_HZ reaches into it, so no narrowSlotsHz here)
    setBusyExcludeBand: band => receiver.busyControl("exclude", band),
    clearHarqEntry: (call, seq) => receiver.clearHarq(call, seq),
    clearPeerEntries: call => receiver.clearHarq(call),
    abortTx: () => ohfTx.abort("TX hold"),
    isTxActive: () => ohfTx.busy(),
    // upstream's sound-card backend values (rig_io): the peer's radio needs time to fall back to RX
    rxTurnaroundGuardSec: () => 0.38,
    postSackYieldSec: () => 1.8,
  };

  // Call a station with this page's connect gear and slot. Returns "" or why not.
  function connectPeer(peerText) {
    if (!ensureEngine()) return "no call in SETUP → Identity";
    const peer = String(peerText || "").trim().toUpperCase();
    try { OhfL2.parseAddress(peer); } catch (error) { return `Bad call: ${error.message || error}`; }
    const gear = settings.connectGear === "auto" ? null : settings.connectGear;
    const narrow = settings.narrowOnly || (gear && OhfLink.isNarrowGear(gear));
    try { engine.connect(peer, gear && !(settings.narrowOnly && !OhfLink.isNarrowGear(gear)) ? gear : null, narrow ? settings.slotHz : 1500); }
    catch (error) { return error.message || String(error); }
    dom.ohfChatTo.value = peer;
    render();
    return "";
  }

  // ── host link: a hook for an optional add-on ────────────────────────────
  // An add-on script (named by /addon-tabs.json, loaded by addon-tabs.js) can
  // put a host program on top of this page's link engine: it gets the engine
  // once it exists (and may chain its callbacks, as upstream's own TNC
  // helpers do), every AUD1 control frame the firmware sends this page, and
  // a way to send its own. Nothing here knows what the add-on speaks.
  //
  //   OhfHostLink.attach({onEngine(engine), onControl(msg)}) -> detach()
  //   OhfHostLink.engine(create)   the engine; create=true builds it (needs a call)
  //   OhfHostLink.sendControl(msg) a JSON control frame to the firmware; false if no socket
  //   OhfHostLink.badge(text)      a pill in the bar (null hides it)
  //   OhfHostLink.log(text, kind)  a line in the event log
  //   OhfHostLink.settings()       this page's settings, read-only
  const hostLink = (() => {
    const handlers = [];
    const each = (name, ...args) => {
      for (const h of handlers.slice()) {
        if (typeof h[name] !== "function") continue;
        try { h[name](...args); } catch (error) { txLog(`host link ${name}: ${error.message || error}`, "warn"); }
      }
    };
    const api = {
      version: 1,
      attach(h) {
        if (!h || typeof h !== "object") throw new TypeError("OhfHostLink.attach needs a handler object");
        handlers.push(h);
        if (engine && typeof h.onEngine === "function") { try { h.onEngine(engine); } catch (error) { txLog(`host link onEngine: ${error.message || error}`, "warn"); } }
        return () => { const i = handlers.indexOf(h); if (i >= 0) handlers.splice(i, 1); };
      },
      engine: create => (create ? ensureEngine() : engine),
      sendControl(msg) {
        if (!session || !session.hello) return false;
        try { session.sendControl(msg); return true; } catch (_e) { return false; }
      },
      badge(text) {
        dom.ohfHostPill.hidden = !text;
        dom.ohfHostPill.textContent = text || "";
      },
      log: (text, kind) => txLog(String(text), kind || ""),
      settings: () => Object.assign({}, settings),
    };
    window.OhfHostLink = api;
    return {control: msg => each("onControl", msg), engineUp: () => each("onEngine", engine)};
  })();

  // ── link engine ─────────────────────────────────────────────────────────

  let engine = null;
  function ensureEngine() {
    if (!state.myCall) return null;
    if (engine) {
      if (OhfL2.formatAddress(engine.localAddr) !== state.myCall) engine.setRegisteredCallsigns([state.myCall]);
      return engine;
    }
    let addr;
    try { addr = OhfL2.parseAddress(state.myCall); } catch (_e) { return null; }
    engine = new OhfLink.Engine({callsign: OhfL2.formatAddress(addr), backend, narrowOnly: settings.narrowOnly,
      maxGear: settings.maxGear, txExpireSec: settings.txExpireS, monitorDgrams: settings.monitorDgrams,
      autoAckAnycastDgrams: settings.autoAckDgrams, acceptInboundConnects: settings.acceptConnects});
    const on = engine.on;
    on.trace = msg => txLog(msg.replace(/^\[(\w[\w-]*)\]\s*/, "$1 "), /^\[TX\]/.test(msg) ? "tx" : /^\[RX\]/.test(msg) ? "rx" : /^\[(BUSY|WATCHDOG|REGULATORY|ERR|TX-HOLD|TX QUEUE)\]/.test(msg) ? "warn" : "");
    on.status = () => scheduleRender();
    on.stateChange = (st, peer) => {
      chatSys(st === "CONNECTED" ? `Link up with ${peer}` : st === "CONNECTING" ? `Calling ${peer}…` : st === "IDLE" ? `Link closed${engine.lastDisconnectReason ? " (" + engine.lastDisconnectReason.replace(/_/g, " ") + ")" : ""}` : st);
      if (st === "CONNECTED" && peer) dom.ohfChatTo.value = peer;
      if (st === "IDLE" && /^[A-Z0-9]/.test(dom.ohfChatTo.value) && dom.ohfChatTo.value !== "CQ") dom.ohfChatTo.value = "CQ";
      sendModemBusy();
      render();
    };
    on.dgramRx = e => onDgram(e);
    on.dgramAck = e => { const m = chatBySeq.get("d" + e.ackSeq); if (m) { m.status = e.ok ? `ACK ${e.snrDb != null ? e.snrDb + " dB" : ""}` : "NAK"; renderChat(); } };
    on.txItem = rec => {
      if (!/^DGRAM/.test(rec.itemKind)) return;
      const m = chatBySeq.get("d" + rec.seq);
      if (!m) return;
      m.status = rec.state === "sent" ? (m.ackReq ? "sent, waiting ACK" : "sent") : rec.state + (rec.reason ? `: ${rec.reason}` : "");
      m.failed = /failed|expired|canceled/.test(rec.state);
      renderChat();
    };
    on.streamData = (sid, off, chunk, fin) => onStreamData(sid, off, chunk, fin);
    on.streamAbort = (sid, side, by) => onStreamAbort(sid, side, by);
    on.beaconRx = e => txLog(`BEACON ${e.src} ${e.txGrid || ""} ${e.txPwrDbm != null ? e.txPwrDbm + " dBm" : ""} ${e.capsNames.join(" ")} SNR ${e.snrDb} dB`, "rx");
    on.rxFrame = (frame, _rx, _toUs) => {
      if (frame.ftype === OhfL2.FT.ID_FRAME && frame.meta && frame.meta.id) chatSys(`${OhfL2.formatAddress(frame.src)}: ${frame.meta.id}`);
    };
    applyEngineSettings();
    applyBeacon();
    hostLink.engineUp();
    return engine;
  }

  function applyEngineSettings() {
    if (!engine) return;
    // before a width change: going wide builds the ACM from engine.init (upstream #90)
    engine.init.maxGear = settings.maxGear;
    if (settings.narrowOnly !== engine.baseNarrowOnly || settings.narrowOnly !== engine.narrowLocked) {
      engine.narrowLocked = false;
      engine.setNarrowOnly(settings.narrowOnly);
      engine.setNarrowLocked(settings.narrowOnly);
    }
    if (!settings.narrowOnly) {
      const acm = engine.acm;
      if (!acm.narrowOnly) acm.maxIdx = Math.min(acm.ladder.length - 1, acm.indexMap[settings.maxGear]);
      if (acm.currentIdx > acm.maxIdx) acm.currentIdx = acm.maxIdx;
    }
    engine.txExpireSec = OhfLink.Engine.normalizeTxExpire(settings.txExpireS);
    engine.setMonitorDgrams(settings.monitorDgrams);
    engine.autoAckAnycastDgrams = settings.autoAckDgrams;
    engine.acceptInboundConnects = settings.acceptConnects;
  }

  function stationPwrDbm() {
    const percent = radioPercent(), full = WsprCore.fullPowerWatts(liveRadioModel());
    if (percent == null || !full) return 37;
    const w = Math.max(0.001, full * percent / 100);
    return Math.max(0, Math.min(63, Math.round(10 * Math.log10(w * 1000))));
  }
  function beaconCaps() { return (settings.beaconCaps & 0xBF) | (settings.narrowOnly ? 0 : 0x40); }
  function applyBeacon() {
    if (!engine) return;
    engine.configureBeacon({intervalSec: settings.beaconMin * 60, grid: state.myGrid, pwrDbm: stationPwrDbm(), caps: beaconCaps(),
      narrow: settings.beaconNarrow || settings.narrowOnly, carrierHz: settings.slotHz});
  }

  let tickBusy = false;
  setInterval(async () => {
    if (!engine || tickBusy || txBlockingReason()) return;
    tickBusy = true;
    try { await engine.tick(); } finally { tickBusy = false; }
  }, TICK_MS);

  // While a link is up the firmware keeps CI-V polls and other traffic quiet.
  function sendModemBusy() {
    const want = Boolean(engine && (engine.state === "CONNECTED" || engine.state === "CONNECTING"));
    if (!session || !session.hello) return;
    if (!want && !state.modemBusyOn) return;
    try { session.sendControl({type: "modem.busy", on: want, mode: "OHF"}); state.modemBusyOn = want; } catch (_e) {}
  }
  setInterval(sendModemBusy, MODEM_BUSY_MS);

  // ── TX log (engine trace) ───────────────────────────────────────────────

  const txLines = [];
  function txLog(text, kind) {
    txLines.push({t: utcHm(), text, kind: kind || ""});
    if (txLines.length > 200) txLines.splice(0, txLines.length - 200);
    const atBottom = dom.ohfTxLog.scrollTop + dom.ohfTxLog.clientHeight >= dom.ohfTxLog.scrollHeight - 4;
    const div = document.createElement("div");
    div.className = kind || "";
    div.textContent = `${utcHm()} ${text}`;
    dom.ohfTxLog.appendChild(div);
    while (dom.ohfTxLog.childNodes.length > 200) dom.ohfTxLog.removeChild(dom.ohfTxLog.firstChild);
    if (atBottom) dom.ohfTxLog.scrollTop = dom.ohfTxLog.scrollHeight;
  }

  // ── chat ────────────────────────────────────────────────────────────────

  const chat = [];
  const chatBySeq = new Map();
  const chatRx = new Map();   // stream text not yet ended by "\n", per peer
  function chatPush(m) {
    m.t = m.t || utcHm();
    chat.push(m);
    if (chat.length > 500) chat.splice(0, chat.length - 500);
    renderChat();
    return m;
  }
  function chatSys(text) { return chatPush({kind: "sys", text}); }

  function payloadText(payload, streamId) {
    try { return new TextDecoder("utf-8", {fatal: true}).decode(payload).replace(/\n+$/, ""); } catch (_e) {}
    if (streamId === STREAM.QSO || streamId === STREAM.TELEMETRY || streamId === STREAM.APRS) {
      try { return JSON.stringify(OhfL2.cborDecode(payload)); } catch (_e) {}
    }
    return `[${payload.length} B] ` + Array.from(payload.subarray(0, 24), b => b.toString(16).padStart(2, "0")).join("");
  }

  function onDgram(e) {
    let text = payloadText(e.payload, e.streamId);
    if (e.streamId === STREAM.RAW_CQ || e.streamId === STREAM.QSO) {
      const r = qso.ingest(e);
      if (e.streamId === STREAM.QSO) text = r.text;
      if (r.queued || (qso.active && qso.active.callsign === e.src)) renderQso();
    } else if (e.streamId === STREAM.APRS) text = OhfQso.aprsTnc2(e.src, e.payload);
    const port = e.streamId === STREAM.RAW_CQ ? "" : (Object.keys(STREAM).find(k => STREAM[k] === e.streamId) || e.streamId);
    chatPush({kind: "rx", from: e.src, to: e.dst, text, toMe: e.addressedToUs,
      meta: `${e.gear}${e.narrow ? "@" + Math.round(e.carrierHz) : ""} ${Math.round(e.snrDb)} dB${port ? " " + port : ""}${e.harqCombined ? " HARQ" : ""}`});
  }

  // v0.5.3: a file transfer stopped by either side, the link up
  function onStreamAbort(sid, side, by) {
    if (sid !== STREAM.FILE) return;
    const peer = engine && engine.peerAddr ? OhfL2.formatAddress(engine.peerAddr) : "peer";
    if (side === "rx") fileRx.abort(by === "peer" ? `aborted by ${peer}` : "aborted here", peer);
    else if (fileTx) { chatSys(`File ${fileTx.name} not sent: ${by === "peer" ? "aborted by " + peer : "aborted here"}`); fileTx = null; }
    renderFiles();
  }
  function stopFile(side) {
    if (!engine) return;
    try { engine.abortStream(STREAM.FILE, side); }
    catch (error) { chatSys(`File not stopped: ${error.message || error}`); }
  }

  function onStreamData(sid, off, chunk, fin) {
    const peer = engine && engine.peerAddr ? OhfL2.formatAddress(engine.peerAddr) : "peer";
    if (sid === STREAM.FILE) { fileRx.feed(off, chunk, fin, {peer, snrDb: engine.lastRxSnrDb}); return; }
    const key = peer + ":" + sid;
    let buf = (chatRx.get(key) || "") + new TextDecoder().decode(chunk, {stream: !fin});
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) if (line.trim()) chatPush({kind: "rx", from: peer, to: state.myCall, text: line, toMe: true, meta: sid === STREAM.CHAT ? "link" : `link #${sid}`});
    if (fin && buf.trim()) { chatPush({kind: "rx", from: peer, to: state.myCall, text: buf, toMe: true, meta: "link"}); buf = ""; }
    chatRx.set(key, buf);
  }

  function renderChat() {
    const el = dom.ohfChatLog;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
    el.innerHTML = chat.slice(-300).map(m => {
      if (m.kind === "sys") return `<div class="ohf-msg sys"><span class="t">${m.t}</span><span class="text">${escapeHtml(m.text)}</span></div>`;
      const cls = ["ohf-msg", m.kind, m.toMe && m.kind === "rx" && m.to !== "CQ" ? "to-me" : "", m.failed ? "failed" : ""].join(" ");
      const who = m.kind === "tx" ? `→ ${m.to}` : m.from + (m.to && m.to !== state.myCall && m.to !== "CQ" ? ` → ${m.to}` : "");
      return `<div class="${cls}"><span class="t">${m.t}</span><span class="who" data-call="${escapeHtml(m.kind === "tx" ? m.to : m.from)}">${escapeHtml(who)}</span>` +
        `<span class="text">${escapeHtml(m.text)}</span>${m.meta ? `<span class="meta">${escapeHtml(m.meta)}</span>` : ""}${m.status ? `<span class="st">${escapeHtml(m.status)}</span>` : ""}</div>`;
    }).join("");
    if (atBottom) el.scrollTop = el.scrollHeight;
    dom.chatSummary.textContent = chat.length ? `${chat.filter(m => m.kind === "rx").length} received` : "";
  }

  function chatTarget() {
    const to = dom.ohfChatTo.value.trim().toUpperCase() || "CQ";
    const linked = engine && engine.state === "CONNECTED" && engine.peerAddr && OhfL2.formatAddress(engine.peerAddr) === to;
    return {to, linked};
  }

  function sendChat(text, opts) {
    opts = opts || {};
    text = String(text).trim();
    if (!text) return false;
    const blocked = txBlockingReason();
    if (blocked && blocked !== "the radio is not connected") { chatSys(`Not sent: ${blocked}`); return false; }
    if (!ensureEngine()) { chatSys("Not sent: no call in SETUP → Identity"); return false; }
    const {to, linked} = opts.to ? {to: opts.to, linked: false} : chatTarget();
    try {
      if (linked && !opts.dgram) {
        engine.sendStreamData(STREAM.CHAT, te.encode(text + "\n"), {urgent: true, compressible: true});
        chatPush({kind: "tx", to, text, meta: "link"});
      } else {
        const gear = settings.narrowOnly && !OhfLink.isNarrowGear(settings.dgramGear) ? "G0" : settings.dgramGear;
        const ackReq = Boolean(opts.ackReq != null ? opts.ackReq : (dom.ohfChatAck.checked && to !== "CQ"));
        const sid = opts.streamId != null ? opts.streamId : STREAM.RAW_CQ;
        const seq = engine.sendDatagram(to, te.encode(text), {gearId: gear, streamId: sid, ackReq, carrierHz: settings.slotHz});
        const m = chatPush({kind: "tx", to, text, meta: `${gear}${OhfLink.isNarrowGear(gear) ? "@" + settings.slotHz : ""}${sid !== STREAM.RAW_CQ ? " QSO" : ""}`, status: "queued", ackReq});
        chatBySeq.set("d" + seq, m);
      }
      return true;
    } catch (error) {
      chatSys(`Not sent: ${error.message || error}`);
      return false;
    }
  }

  // Quick free-text datagrams. Structured exchanges are RAPID QSO's job.
  const MACROS = [
    {label: "CQ", to: () => "CQ", sid: STREAM.RAW_CQ, text: () => `CQ CQ DE ${state.myCall} ${gridShort()}`.trim()},
    {label: "QRZ?", to: () => "CQ", sid: STREAM.RAW_CQ, text: () => `QRZ? DE ${state.myCall}`},
    {label: "73", needsCall: true, sid: STREAM.RAW_CQ, text: c => `${c} DE ${state.myCall} 73`},
  ];
  const gridShort = () => (state.myGrid || "").slice(0, 4).toUpperCase();
  function renderMacros() {
    dom.ohfMacros.innerHTML = MACROS.map((m, i) => `<button class="secondary" type="button" data-macro="${i}">${m.label}</button>`).join("");
  }
  function runMacro(i) {
    const m = MACROS[i];
    const call = dom.ohfChatTo.value.trim().toUpperCase();
    if (m.needsCall && (!call || call === "CQ")) { chatSys("Put the other station's call in To first."); return; }
    const to = m.needsCall ? call : m.to();
    sendChat(m.needsCall ? m.text(call) : m.text(), {to, streamId: m.sid, dgram: true, ackReq: false});
  }


  // ── diagnostics: REPORT, RX WAV, TEST BURST ─────────────────────────────
  // REPORT is the page's counterpart of upstream's session log (telemetry.py,
  // --log-dir): what each detected burst measured, the link status and the
  // event log, as one JSON file to attach to a bug report. RX WAV is what the
  // decoder actually heard in the last 30 s (TX time is a gap, as there).

  const burstRing = [];
  const rxRing = {
    buf: null, rate: 0, pos: 0, filled: 0,
    push(samples, rate) {
      if (rate !== this.rate || !this.buf) { this.rate = rate; this.buf = new Float32Array(30 * rate); this.pos = 0; this.filled = 0; }
      for (let i = 0; i < samples.length; i++) { this.buf[this.pos] = samples[i]; this.pos = (this.pos + 1) % this.buf.length; }
      this.filled = Math.min(this.buf.length, this.filled + samples.length);
    },
    take() {
      if (!this.buf || !this.filled) return null;
      const out = new Float32Array(this.filled), start = (this.pos - this.filled + this.buf.length) % this.buf.length;
      for (let i = 0; i < this.filled; i++) out[i] = this.buf[(start + i) % this.buf.length];
      return out;
    },
  };
  const r2 = v => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
  function burstSummary(e) {
    const h = e.header;
    return {t: new Date().toISOString(), carrierHz: r2(e.carrierHz), mode: e.mode, headerOk: !!e.headerOk, payloadOk: !!e.payloadOk,
      gear: h ? h.gearId : null, call: h ? h.callsign : null, seq: h ? h.seqNum : null, rv: h ? h.rv : null, beacon: h ? !!h.isBeacon : false,
      payloadLen: h ? h.payloadLen : null, shortSack: e.shortSack || null, harqCombined: !!e.harqCombined, snrDb: r2(e.snrDb), evmDb: r2(e.evmDb), cfoHz: r2(e.cfoHz),
      sroPpm: r2(e.sroPpm), humHz: r2(e.humHz), delaySpreadMs: r2(e.delaySpreadMs), dopplerCoherence: r2(e.dopplerCoherence),
      modulation: e.modulation || null, decodeMs: r2(e.decodeMs)};
  }

  function download(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const stamp = () => new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  function buildReport() {
    let status = null, heard = [];
    try { if (engine) { status = engine.getStatus(); heard = engine.getHeard(3600); } } catch (_e) { /* report what there is */ }
    return {
      report: "wifilt OHF", generatedUtc: new Date().toISOString(), upstreamCommit: "c1f4a3df25d26b20d1cae2ab399588998aa36ea7", phyCommit: "50a75f4d113e393e40cf5f72cabbd670d8cf8165",
      page: location.pathname, userAgent: navigator.userAgent,
      station: {call: state.myCall, grid: state.myGrid},
      radio: {model: liveRadioModel() || null, frequencyHz: state.radio.frequency || null, mode: state.radio.mode || null,
        connected: !!state.radio.connected, rfPercent: radioPercent()},
      audio: {rxRate: state.rxRate, aud1: !!(session && session.hello), txGain: resolvedGain()},
      settings, rxStats: state.rxStats, status, heard,
      bursts: burstRing.slice(-200), events: txLines.slice(-200),
      chat: chat.slice(-100).map(m => ({t: m.t, kind: m.kind, from: m.from, to: m.to, text: m.text, meta: m.meta, status: m.status})),
    };
  }

  function wavFile(samples, rate) {
    const n = samples.length, buf = new ArrayBuffer(44 + 2 * n), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + 2 * n, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, 2 * rate, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, 2 * n, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + 2 * i, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), true);
    return new Blob([buf], {type: "audio/wav"});
  }

  // Upstream build_calibration_waveform("burst_g4"): a real G4 (N1 when 500 Hz
  // only) burst carrying "DE <call> OPEN-HF-2800 CALIBRATION 73!", outer
  // silence trimmed, a 5 ms raised-cosine seam, looped without gaps.
  const TEST_BURST_S = 10;
  async function testBurst() {
    const blocked = txBlockingReason();
    if (blocked) { chatSys(`TEST BURST not sent: ${blocked}`); return; }
    if (ohfTx.busyOrStarting() || (engine && engine.state !== "IDLE")) { chatSys("TEST BURST: wait until the transmitter and the link are idle."); return; }
    const narrow = settings.narrowOnly, gear = narrow ? "N1" : "G4", call = state.myCall.toUpperCase();
    const msg = te.encode(`DE ${call} OPEN-HF-2800 CALIBRATION 73! `.repeat(10)).slice(0, narrow ? 64 : 320);
    const enc = await receiver.encode(msg, {gearId: gear, callsign: call, seqNum: 1, rv: 0, carrierHz: 1500});
    let wav = enc.audio, a = 0, b = wav.length - 1;
    while (a < wav.length && Math.abs(wav[a]) <= 1e-4) a++;
    while (b > a && Math.abs(wav[b]) <= 1e-4) b--;
    wav = wav.slice(a, b + 1);
    const xf = Math.min(Math.round(0.005 * 48000), wav.length >> 2);
    if (xf >= 8) {
      const loop = new Float32Array(wav.length - xf);
      for (let i = 0; i < xf; i++) { const w = 0.5 * (1 - Math.cos(Math.PI * i / (xf - 1))); loop[i] = wav[i] * w + wav[wav.length - xf + i] * (1 - w); }
      loop.set(wav.subarray(xf, wav.length - xf), xf);
      wav = loop;
    }
    const out = new Float32Array(TEST_BURST_S * 48000);
    for (let i = 0; i < out.length; i++) out[i] = wav[i % wav.length];
    if (engine) engine.setTxHold(true);
    chatSys(`TEST BURST: ${gear} looped for ${TEST_BURST_S} s — watch ALC on the radio.`);
    try { await ohfTx.send(out, {label: "TEST BURST"}); chatSys("TEST BURST done."); }
    catch (error) { chatSys(`TEST BURST stopped: ${error.message || error}`); }
    finally { if (engine) engine.setTxHold(holdByOperator); render(); }
  }

  // ── Rapid QSO (upstream qso.py + qso_cli.py) ────────────────────────────
  // Connectionless exchanges as datagrams: callers that address us queue up,
  // ANSWER / TU + LOG / TU + NEXT work through them, RPT re-sends the last
  // datagram as RV3 so the other end Chase-combines both copies. QSOs go to a
  // dedicated QRPlog log "OHF" (like JS8's "JS8CALL") and to an ADIF list in
  // upstream's own record format.

  const OHF_LOG_NAME = "OHF";
  const qso = new OhfQso.Session({});
  const qsoAdif = [];
  let ohfLog = null;
  const qsoGear = () => (settings.narrowOnly && !OhfLink.isNarrowGear(settings.qsoGear) ? "N2" : settings.qsoGear);

  function qsoConfigure() {
    qso.configure({myCall: state.myCall, myGrid: state.myGrid, profile: settings.qsoProfile, myRef: settings.qsoRef,
      myExch: settings.qsoExch, structured: settings.qsoStructured, gear: qsoGear(), pwrDbm: stationPwrDbm() || 37});
    qso.dialHz = state.radio.frequency || null;
  }

  function qsoSend(dst, built, opts) {
    opts = opts || {};
    const blocked = txBlockingReason();
    if (blocked && blocked !== "the radio is not connected") { chatSys(`Not sent: ${blocked}`); return false; }
    if (!ensureEngine()) { chatSys("Not sent: no call in SETUP → Identity"); return false; }
    const gear = opts.gear || qso.gear, narrow = OhfLink.isNarrowGear(gear);
    // A narrow reply goes back on the caller's slot, as upstream's client does.
    const carrierHz = narrow ? (opts.carrierHz || settings.slotHz) : 1500;
    try {
      const seq = engine.sendDatagram(dst, built.payload, {gearId: gear, streamId: built.streamId, carrierHz, rv: opts.rv || 0, seq: opts.seq});
      qso.lastTx = {dst, built, seq, gear, carrierHz};
      const lim = OhfQso.gear1cwBytes(gear), n = built.payload.length;
      const m = chatPush({kind: "tx", to: dst, text: built.summary, status: "queued",
        meta: `${gear}${narrow ? "@" + carrierHz : ""}${built.streamId === STREAM.QSO ? " QSO" : ""}${opts.rv ? " RV" + opts.rv : ""}`});
      chatBySeq.set("d" + seq, m);
      dom.ohfQsoLast.textContent = `→ ${dst}: ${built.summary} · ${n} B${lim ? (n <= lim ? ` (1 codeword of ${gear})` : ` (more than 1 codeword of ${gear}: ${lim} B)`) : ""}`;
      return true;
    } catch (error) {
      chatSys(`Not sent: ${error.message || error}`);
      return false;
    }
  }

  function qsoNeedActive() {
    if (!qso.active && qso.nextCaller()) qso.pick(qso.nextCaller().callsign);
    if (!qso.active) { chatSys("Nobody to work: wait for a caller or click one in RAPID QSO."); return null; }
    return qso.active;
  }

  async function findOhfLog() {
    const logs = await window.LogDB.getLogs();
    return (logs || []).filter(l => l && l.contestName === OHF_LOG_NAME)
      .sort((a, b) => String(b.createdAtUtc || "").localeCompare(String(a.createdAtUtc || "")))[0] || null;
  }
  async function ensureOhfLog() {
    if (ohfLog) return ohfLog;
    ohfLog = await findOhfLog();
    if (!ohfLog) ohfLog = await window.LogDB.createLog({contestName: OHF_LOG_NAME, stationCall: state.myCall || "",
      myLocator: state.myGrid || "", defaultExchange: "", startQsoNumber: 1});
    return ohfLog;
  }

  async function qsoLog(caller) {
    qsoConfigure();
    const e = qso.logEntry(caller);
    qsoAdif.push(e.adif);
    let where = "";
    if (window.LogDB) {
      try {
        const log = await ensureOhfLog();
        const heard = engine && engine.heard.get(caller.callsign);
        const saved = await window.LogDB.commitQso({logId: log.id, call: e.call, rstSent: e.rstSent, rstReceived: e.rstRcvd,
          exchangeReceived: caller.qso ? caller.qso.exchange : "", frequencyHz: e.freqHz || 0,
          frequencyDisplay: e.freqHz ? formatFrequency(e.freqHz) : "", mode: e.submode, trx: LanGate.slot && LanGate.slot() ? `TRX${LanGate.slot()}` : "TRX1",
          grid: (heard && heard.grid) || "", bandClass: e.freqHz > 49e6 ? "VHF_PLUS" : "HF", note: e.comment, source: "ohf-qso"});
        where = ` → ${OHF_LOG_NAME} #${saved.qsoNumber}`;
      } catch (error) { where = ` (not in QRPlog: ${error.message || error})`; }
    }
    chatSys(`QSO logged: ${e.call} ${OhfQso.freqToBand(e.freqHz) || ""} · rst ${e.rstSent}/${e.rstRcvd}${where}`);
    dom.ohfQsoLogged.textContent = `${qso.logged.length} logged this session · last ${e.call}`;
    renderQso();
  }

  const qsoActions = {
    cq() { qsoConfigure(); qsoSend("CQ", qso.buildCq()); },
    answer() { qsoConfigure(); const c = qsoNeedActive(); if (c) qsoSend(c.callsign, qso.buildReply(c), {carrierHz: c.carrierHz}); renderQso(); },
    tu() {
      qsoConfigure();
      const c = qsoNeedActive();
      if (!c) return;
      if (qsoSend(c.callsign, qso.buildTu(c), {carrierHz: c.carrierHz})) { qso.active = null; qsoLog(c); }
    },
    tuNext() {
      qsoConfigure();
      const c = qso.active, next = qso.nextCaller();
      if (!c || !next) { chatSys(c ? "Nobody else in the queue: use TU + LOG." : "Work a station first (ANSWER)."); return; }
      if (qsoSend(next.callsign, qso.buildTuNext(c, next), {carrierHz: next.carrierHz})) {
        qso.active = null;
        qso.pick(next.callsign);
        qsoLog(c);
      }
    },
    repeat() {
      const t = qso.lastTx;
      if (!t) { chatSys("Nothing sent yet to repeat."); return; }
      qsoSend(t.dst, t.built, {gear: t.gear, carrierHz: t.carrierHz, rv: 3, seq: t.seq});
    },
    cancel() { if (engine) { const n = engine.cancelPendingDgrams(); chatSys(`${n} queued datagram${n === 1 ? "" : "s"} dropped`); } },
  };

  function renderQso() {
    const now = Date.now();
    const age = t => { const s = Math.round((now - t) / 1000); return s < 60 ? `${s}s` : `${Math.round(s / 60)}m`; };
    qso.callers = qso.callers.filter(c => now - c.lastSeen < 15 * 60 * 1000);
    dom.ohfQsoQueue.innerHTML = qso.callers.map(c => `<tr data-qso-call="${escapeHtml(c.callsign)}"><td><b>${escapeHtml(c.callsign)}</b></td>` +
      `<td>${Math.round(c.snrDb)}</td><td>${Math.round(c.carrierHz)}</td><td>${escapeHtml(c.lastText)}</td><td>${age(c.lastSeen)}</td></tr>`).join("");
    dom.ohfQsoQueueEmpty.hidden = qso.callers.length > 0;
    const a = qso.active;
    dom.ohfQsoActive.textContent = a ? a.callsign : "—";
    dom.ohfQsoActiveSaid.textContent = a ? `${Math.round(a.snrDb)} dB · ${a.lastText}` : "";
    dom.ohfQsoTuNext.disabled = !a || !qso.callers.length;
    dom.ohfQsoRepeat.disabled = !qso.lastTx;
    dom.ohfQsoAdif.disabled = !qsoAdif.length;
    dom.qsoSummary.textContent = (qso.callers.length ? `${qso.callers.length} calling` : "") + (a ? `${qso.callers.length ? " · " : ""}working ${a.callsign}` : "");
  }

  function renderQsoFields() {
    dom.ohfQsoProfile.value = settings.qsoProfile;
    dom.ohfQsoRef.value = settings.qsoRef;
    dom.ohfQsoExch.value = settings.qsoExch;
    dom.ohfQsoGear.value = settings.qsoGear;
    dom.ohfQsoStructured.checked = settings.qsoStructured;
  }

  function downloadAdif() {
    download(`ohf-qso-${new Date().toISOString().slice(0, 10)}.adi`, new Blob([OhfQso.ADIF_HEADER + qsoAdif.join("")], {type: "text/plain"}));
  }

  async function openOhfLog() {
    try { const log = ohfLog || await findOhfLog(); if (log) await window.LogDB.setSetting("activeLogId", log.id); } catch (_e) {}
    window.open("/log", "_blank");
  }

  // ── files ───────────────────────────────────────────────────────────────

  const inbox = [];
  let fileRxCurrent = null;
  const fileRx = new OhfFiles.Receiver(ev => {
    if (ev.phase === "start") { fileRxCurrent = {name: ev.name, size: ev.size, received: 0, from: ev.peer}; chatSys(`Receiving ${ev.name} (${ev.size} B) from ${ev.peer}`); }
    else if (ev.phase === "progress" && fileRxCurrent) fileRxCurrent.received = ev.received;
    else if (ev.phase === "complete") {
      fileRxCurrent = null;
      const url = URL.createObjectURL(new Blob([ev.data]));
      inbox.unshift({name: ev.name, size: ev.size, ok: ev.shaOk && ev.complete, from: ev.peer, url, t: utcHm()});
      chatSys(`File ${ev.name} (${ev.size} B) from ${ev.peer}: ${ev.shaOk ? "SHA-256 OK" : "SHA-256 MISMATCH"}`);
    } else if (ev.phase === "error") { fileRxCurrent = null; chatSys(`File from ${ev.peer} failed: ${ev.reason}`); }
    else if (ev.phase === "aborted") {
      fileRxCurrent = null;
      chatSys(`File ${ev.name}${ev.peer ? " from " + ev.peer : ""} ${ev.reason}${ev.size != null ? ` at ${ev.received}/${ev.size} B` : ""}`);
    }
    renderFiles();
  });
  let fileTx = null;   // {name, total, startAcked}

  async function sendFile() {
    const f = dom.ohfFileInput.files && dom.ohfFileInput.files[0];
    if (!f || !engine || engine.state !== "CONNECTED") return;
    const data = new Uint8Array(await f.arrayBuffer());
    const packed = OhfFiles.pack(f.name, data);
    const st = engine.streams.get(STREAM.FILE);
    const base = st ? st.txOffset + st.txBuf.length : 0;
    engine.sendStreamData(STREAM.FILE, packed.bytes, {fin: true, urgent: false, compressible: true});
    const st2 = engine.streams.get(STREAM.FILE);
    fileTx = {name: f.name, total: packed.bytes.length, end: st2.txOffset + st2.txBuf.length, start: st2.txOffset + st2.txBuf.length - packed.bytes.length};
    if (base > fileTx.start) fileTx.start = 0;
    chatPush({kind: "tx", to: OhfL2.formatAddress(engine.peerAddr), text: `file ${f.name} (${data.length} B)`, meta: "link"});
    renderFiles();
  }

  function renderFiles() {
    const linked = engine && engine.state === "CONNECTED";
    dom.ohfFileSend.disabled = !linked || !(dom.ohfFileInput.files && dom.ohfFileInput.files.length);
    if (fileTx && engine) {
      const st = engine.streams.get(STREAM.FILE);
      const acked = st ? Math.max(0, st.txAckedOffset - fileTx.start) : 0;
      const pct = Math.min(100, Math.round(100 * acked / fileTx.total));
      dom.ohfFileTx.textContent = `${fileTx.name}: ${pct} % acknowledged`;
      if (pct >= 100) fileTx = null;
    } else dom.ohfFileTx.textContent = "";
    // stopping a transfer keeps the link: only towards a peer that understands it (v0.5.3+)
    const canStop = Boolean(linked && engine.peerCanAbort());
    dom.ohfFileTxStop.hidden = !(fileTx && canStop);
    dom.ohfFileRxStop.hidden = !(fileRxCurrent && canStop);
    const rows = [];
    if (fileRxCurrent) rows.push(`<div class="item">⇣ ${escapeHtml(fileRxCurrent.name)} <progress max="${fileRxCurrent.size || 1}" value="${fileRxCurrent.received}"></progress> ${fileRxCurrent.received}/${fileRxCurrent.size} B from ${escapeHtml(fileRxCurrent.from || "")}</div>`);
    for (const it of inbox) rows.push(`<div class="item${it.ok ? "" : " bad"}">${it.t} <a href="${it.url}" download="${escapeHtml(it.name)}">${escapeHtml(it.name)}</a> ${it.size} B from ${escapeHtml(it.from || "")} ${it.ok ? "✓" : "SHA-256 mismatch"}</div>`);
    dom.ohfInbox.innerHTML = rows.join("");
    dom.filesSummary.textContent = inbox.length ? `${inbox.length} received` : "";
  }

  // ── heard list ──────────────────────────────────────────────────────────

  const capsShort = caps => OhfLink.capsNames(caps).join(" ");
  function renderHeard() {
    if (!engine) { dom.ohfHeard.innerHTML = ""; dom.ohfHeardEmpty.hidden = false; return; }
    const list = engine.getHeard(3600);
    dom.ohfHeardEmpty.hidden = list.length > 0;
    const age = s => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`);
    dom.ohfHeard.innerHTML = list.map(h => `<tr data-call="${escapeHtml(h.callsign)}">` +
      `<td class="call">${escapeHtml(h.callsign)}</td><td>${age(h.ageSec)}</td><td>${h.snrDb.toFixed(1)}</td><td>${h.gear}</td>` +
      `<td>${h.recWideGear}/${h.recNarrowGear}</td><td>${escapeHtml(h.grid || "")}</td><td>${h.pwrDbm != null ? h.pwrDbm + " dBm" : ""}</td>` +
      `<td>${h.narrow ? Math.round(h.carrierHz) : "wide"}</td><td>${escapeHtml(capsShort(h.caps || 0))}</td></tr>`).join("");
    dom.heardSummary.textContent = list.length ? `${list.length} station${list.length === 1 ? "" : "s"}` : "";
  }

  // ── QRPlog hand-off ─────────────────────────────────────────────────────

  const dxcChannel = (() => { try { return new BroadcastChannel("wifilt-dxc-action"); } catch (_error) { return null; } })();
  const handToQrplog = call => {
    if (!dxcChannel || !call || call === "CQ") return;
    dxcChannel.postMessage({type: "dxc-tune", callsign: call, trx: LanGate.slot ? LanGate.slot() : 0, source: "ohf"});
  };
  function pickCall(call) {
    if (!call || call === "CQ") return;
    dom.ohfPeer.value = call;
    if (!(engine && engine.state === "CONNECTED")) dom.ohfChatTo.value = call;
    handToQrplog(call);
  }

  // ── CAL PLAN / RF power (jtty.js, unchanged in substance) ───────────────

  const gainStore = new TxGainCal.TxGainStore();
  // CAL PLAN works per band; OHF has no channel plan, so the JS8 dial
  // frequencies stand in as one calibration point per band.
  const currentBands = () => Js8TrxPresets.PRESETS.map(preset => ({band: TxGainCal.bandOf(preset.frequencyHz), hz: preset.frequencyHz}));
  const gainPlanStore = new TxGainPlanStore.PlanStore({profile: TxGainPlanStore.PROFILE_TONE, bands: currentBands});
  const calModel = () => liveRadioModel() || "";
  let gainPlan = null;

  const gainCal = TxGainCalUi.create({
    mount: dom.calField,
    store: gainStore,
    sink: {
      prepare: (...args) => session.prepare(...args),
      begin: (...args) => session.begin(...args),
      write: (...args) => session.write(...args),
      end: (...args) => session.end(...args),
      isDrained: (...args) => session.isDrained(...args),
      complete: (...args) => session.complete(...args),
      abort: (...args) => session.abort(...args),
      sendControl: (...args) => session.sendControl(...args),
      get bufferedAmount() { return session ? session.bufferedAmount : 0; },
      get ptt() { return Boolean(session && session.ptt); },
    },
    streamId: () => (session && session.hello ? session.hello.streamId : 0),
    wallNow: () => Date.now(),
    radio: () => state.radio,
    model: calModel,
    manualGain: () => 0,
    dbm: () => null,
    blockingReason: () => {
      if (!session || !session.hello) return "the AUD1 session is not ready";
      if (ohfTx.busy()) return "an OHF transmission is in progress";
      return "";
    },
    ensureDataMode: async () => {},
    setMode: mode => command({type: "setMode", mode}),
    onRunChange: () => { if (engine) engine.setTxHold(Boolean(gainCal.running || (gainPlan && gainPlan.running)) || holdByOperator); render(); },
    modLevel: () => (gainPlan ? gainPlan.modLevel() : 0),
    refreshModLevel: () => (gainPlan ? gainPlan.refreshModLevel() : null),
  });
  const resolvedGain = () => gainCal.resolved();

  function radioPercent() { return state.radio.rfPowerSeen ? WsprCore.civPercent(state.radio.rfPower) : null; }
  function formatWatts(watts) {
    if (watts < 0.9995) return `${Math.round(watts * 1000)} mW`;
    return watts < 9.95 ? `${watts.toFixed(1)} W` : `${Math.round(watts)} W`;
  }

  gainPlan = TxGainPlanUi.create({
    mount: dom.planField,
    button: dom.planButton,
    resultStore: gainStore,
    planStore: gainPlanStore,
    cal: gainCal,
    model: calModel,
    modelNumber: () => IcomModels.modelNumber(calModel()),
    radio: () => state.radio,
    send: payload => commandJson(payload),
    bands: currentBands,
    wsprPresets: typeof WsprCore !== "undefined" ? WsprCore.PRESETS : [],
    js8Presets: typeof Js8TrxPresets !== "undefined" ? Js8TrxPresets.PRESETS : [],
    percentOf: radio => (radio.rfPowerSeen === true ? WsprCore.civPercent(radio.rfPower) : 0),
    defaultPowers: () => {
      const out = [];
      const target = Number(settings.rfPercent);
      if (Number.isFinite(target) && target >= 1) out.push(Math.round(target));
      if (state.radio.rfPowerSeen === true) out.push(radioPercent());
      if (typeof TxModePowers === "undefined") return out;
      return TxModePowers.union([out, TxModePowers.read({model: liveRadioModel()}).map(entry => entry.percent)], 4);
    },
    setFrequency: async hz => {
      await command({type: "setFrequency", frequency: String(hz)});
      await waitForState(radio => radio.frequency === hz, 9000);
    },
    setPercent: async percent => {
      const level = WsprCore.percentToLevel(percent);
      await command({type: "civ.raw", data: WsprCore.civLevelCommand(level).data});
      const started = Date.now();
      let seen = -1, seenPercent = -1;
      while (Date.now() - started < 9000) {
        try { await command({type: "civ.raw", data: "140A"}); } catch (_error) {}
        await new Promise(resolve => setTimeout(resolve, 300));
        await pollState();
        if (state.radio.rfPowerSeen === true) {
          seen = state.radio.rfPower;
          seenPercent = WsprCore.civPercent(seen);
          if (seenPercent === percent || seen === level) return;
        }
      }
      throw new Error(`the radio did not confirm the power: asked for ${percent} % (level ${level})` +
        (seen < 0 ? ", and it never reported a power setting" : `, it reports ${seenPercent} % (level ${seen})`));
    },
    onPlanChange: () => render(),
  });

  const rfPowerAuto = RfPowerAuto.create({
    dom: {input: dom.ohfRfPercent, set: dom.ohfRfPercentSet, watts: dom.ohfRfPercentWatts,
          state: dom.ohfRfPercentState, field: dom.ohfRfPowerField},
    targetPercent: () => {
      const stored = settings.rfPercent;
      return Number.isFinite(Number(stored)) && Number(stored) >= 1 ? Number(stored) : null;
    },
    radio: () => state.radio,
    fullWatts: () => WsprCore.fullPowerWatts(liveRadioModel()),
    formatWatts,
    blocked: () => gainCal.running || (gainPlan && gainPlan.running),
    transmitting: () => state.radio.tx || ohfTx.busy(),
    command,
    waitForState,
    onWrite: percent => { settings.rfPercent = percent; saveSettings(); applyBeacon(); },
    render,
  });

  // ── render ──────────────────────────────────────────────────────────────

  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; renderLink(); renderFiles(); renderPills(); });
  }

  let holdByOperator = false;

  function renderPills() {
    const s = state.rxStats;
    dom.ohfDecodes.textContent = `RX ${s.bursts || 0}/${s.headers || 0}/${s.payloads || 0}`;
    const busy = Boolean(s.busy), override = Boolean(engine && engine.ignoreBusy);
    dom.ohfBusyPill.textContent = override ? "BUSY OVERRIDE" : busy ? "BUSY" : "CLEAR";
    dom.ohfBusyPill.classList.toggle("active", busy || override);
    dom.ohfBusyPill.classList.toggle("warn", override);
    dom.ohfHoldPill.classList.toggle("active", holdByOperator);
    dom.ohfWidthPill.textContent = settings.narrowOnly ? "500 Hz" : "2.8 kHz";
    dom.ohfWidthPill.classList.toggle("active", settings.narrowOnly);
  }

  function renderLink() {
    const st = engine ? engine.getStatus() : null;
    const linkState = st ? st.state : "IDLE";
    document.body.classList.toggle("ohf-state-connected", linkState === "CONNECTED");
    document.body.classList.toggle("ohf-state-connecting", linkState === "CONNECTING");
    document.body.classList.toggle("ohf-state-disconnecting", linkState === "DISCONNECTING");
    dom.ohfState.textContent = linkState;
    dom.ohfPeerShown.textContent = st && st.peer ? st.peer : "—";
    dom.ohfGear.textContent = st ? `${st.txGear} ${st.txBps >= 1000 ? (st.txBps / 1000).toFixed(1) + "k" : st.txBps}` : "—";
    const rx = state.lastRx;
    dom.ohfSnr.textContent = rx && Number.isFinite(rx.snrDb) ? `${rx.snrDb.toFixed(1)} dB` : "—";
    dom.ohfEvm.textContent = rx && Number.isFinite(rx.evmDb) ? `${rx.evmDb.toFixed(1)} dB` : "—";
    dom.ohfCfo.textContent = rx && Number.isFinite(rx.cfoHz) ? `${rx.cfoHz >= 0 ? "+" : ""}${rx.cfoHz.toFixed(1)} Hz` : "—";
    dom.ohfDelay.textContent = rx && Number.isFinite(rx.delaySpreadMs) ? `${rx.delaySpreadMs.toFixed(2)} ms` : "—";
    const tc = st ? st.txCheck : null;
    dom.ohfTxCheck.textContent = !tc || tc.state === "no_reports" ? "no reports" : tc.state === "confirmed" ? `clean ${tc.bestEvmDb} dB` : `best ${tc.bestEvmDb} dB`;
    dom.ohfTxCheck.className = tc && tc.state === "confirmed" ? "ok" : tc && tc.hint && tc.reports >= 10 ? "warn" : "";
    dom.ohfTxCheck.parentElement.title = tc && tc.hint ? tc.hint : "Your transmitter as peers measure it: an EVM report of -26 dB or better confirms a clean signal.";
    const active = linkState === "CONNECTED" || linkState === "CONNECTING";
    dom.ohfConnect.hidden = active || linkState === "DISCONNECTING";
    dom.ohfDisconnect.hidden = !active;
    dom.ohfAbort.hidden = !(active || linkState === "DISCONNECTING");
    dom.ohfConnect.disabled = !engine || !dom.ohfPeer.value.trim();
    dom.linkSummary.textContent = linkState + (st && st.peer ? ` ${st.peer}` : "") + (active ? ` · ${st.txGear}` : "");
    if (st) {
      const parts = [];
      if (st.txHold) parts.push("TX HOLD");
      if (st.txWaitingBusy) parts.push(`waiting for a clear channel ${Math.round(st.txWaitingSec || 0)} s`);
      if (st.txPending.length) parts.push(`${st.txPending.length} queued`);
      if (st.txQueueBytes) parts.push(`${st.txQueueBytes} B to send`);
      if (ohfTx.busy()) parts.push(`TX ${ohfTx.label()} ${Math.round(ohfTx.progress() * 100)} %`);
      dom.ohfQueue.textContent = parts.join(" · ");
    } else dom.ohfQueue.textContent = state.myCall ? "" : "no call in SETUP → Identity";
  }

  function render() {
    document.body.classList.toggle("radio-transmitting", Boolean(state.radio.tx || (session && session.ptt)));
    const slot = LanGate.slot ? LanGate.slot() : 0;
    dom.trxSlotLabel.textContent = slot ? `TRX${slot}` : "TRX";
    dom.trxFrequencyValue.textContent = state.radio.frequency ? formatFrequency(state.radio.frequency) : "--.---.---";
    const adv = bandplanAdvisory();
    if (!dom.frequencyMenu.hidden && frequencyMenuKey !== menuKey() && !dom.frequencyMenu.contains(document.activeElement)) renderFrequencyMenu();
    dom.trxFrequency.classList.toggle("off-dial", Boolean(adv));
    dom.trxFrequency.title = adv ? `${adv.band} · ${bandplanProfile().name}: ${adv.message}` : "";
    dom.trxMode.textContent = state.radio.mode || "---";
    dom.trxMode.classList.toggle("off-dial", Boolean(state.radio.mode) && !/^(USB|LSB)-D$|^USB$/.test(state.radio.mode));
    dom.trxMode.title = /-D$/.test(state.radio.mode) ? "" : "OHF is sent as audio: use USB-D (data mode)";
    dom.radioModel.textContent = liveRadioModel() || "--";
    dom.aud1State.textContent = "AUD1 " + (session && session.hello ? `ready ${Math.round(state.rxRate / 1000)}k` : "—");
    dom.linkState.textContent = state.radio.connected ? "● ONLINE" : "● OFFLINE";
    dom.linkState.classList.toggle("error", !state.radio.connected);
    dom.trxReconnect.hidden = state.radio.connected;
    const percent = radioPercent();
    dom.trxPower.hidden = percent === null;
    TrxSupply.render(dom.trxSupply, state.radio, liveRadioModel());
    if (percent !== null) {
      const fullWatts = WsprCore.fullPowerWatts(liveRadioModel());
      dom.trxPowerWatts.textContent = fullWatts ? `${formatWatts(fullWatts * percent / 100)} (${percent}%)` : `${percent}%`;
      const lit = Math.round(percent / 10);
      dom.trxPower.querySelectorAll(".pwr-bar i").forEach((el, i) => el.classList.toggle("on", i < lit));
    }
    dom.ohfMyCall.textContent = state.myCall || "no call in SETUP → Identity";
    dom.settingsSummary.textContent = (settings.narrowOnly ? `500 Hz @ ${settings.slotHz}` : `2.8 kHz · max ${settings.maxGear}`) +
      (settings.beaconMin ? ` · beacon ${settings.beaconMin} min` : "");
    renderPills();
    renderLink();
    renderFiles();
    rfPowerAuto.renderField();
  }

  function fillSelect(el, items) { el.innerHTML = ""; for (const [v, label] of items) el.add(new Option(label, String(v))); }
  function renderSettingsFields() {
    dom.ohfNarrowOnly.checked = settings.narrowOnly;
    dom.ohfSlot.value = String(settings.slotHz);
    dom.ohfDgramGear.value = settings.dgramGear;
    dom.ohfBeaconMin.value = String(settings.beaconMin);
    dom.ohfBeaconNarrow.checked = settings.beaconNarrow;
    dom.ohfMaxGear.value = settings.maxGear;
    dom.ohfAccept.checked = settings.acceptConnects;
    dom.ohfMonitor.checked = settings.monitorDgrams;
    dom.ohfAutoAck.checked = settings.autoAckDgrams;
    dom.ohfNarrowSlots.checked = settings.narrowSlots;
    dom.ohfExpire.value = String(settings.txExpireS);
    dom.ohfConnectGear.value = settings.connectGear;
    dom.ohfCaps.querySelectorAll("input[data-cap]").forEach(i => { i.checked = Boolean(settings.beaconCaps & Number(i.dataset.cap)); });
    renderQsoFields();
  }

  function changeSettings(mutator, opts) {
    mutator(settings);
    saveSettings();
    applyEngineSettings();
    if (opts && opts.receiver) receiver.configure(receiverConfig());
    applyBeacon();
    renderSettingsFields();
    render();
  }

  // ── wiring ──────────────────────────────────────────────────────────────

  function wire() {
    dom.trxFrequency.addEventListener("click", () => {
      const opening = dom.frequencyMenu.hidden;
      if (opening) renderFrequencyMenu();
      dom.frequencyMenu.hidden = !opening;
      dom.trxFrequency.setAttribute("aria-expanded", String(opening));
    });
    dom.frequencyMenu.addEventListener("click", event => {
      if (event.target.closest("[data-menu-close]")) return closeFrequencyMenu();
      const preset = event.target.closest("[data-frequency]");
      if (preset) requestFrequency(Number(preset.dataset.frequency), preset.dataset.narrow === "1");
    });
    dom.frequencyMenu.addEventListener("change", event => {
      if (!event.target.matches("[data-bandplan]")) return;
      changeSettings(s => { s.bandplan = event.target.value; });
      renderFrequencyMenu();
    });
    dom.frequencyMenu.addEventListener("submit", event => {
      event.preventDefault();
      const mhz = Number(String(event.target.elements.mhz.value).replace(",", "."));
      if (Number.isFinite(mhz) && mhz > 0.1 && mhz < 500) requestFrequency(Math.round(mhz * 1e6));
    });
    document.addEventListener("click", event => {
      if (dom.frequencyMenu.hidden) return;
      if (event.target.closest("#frequencyMenu") || event.target.closest("#trxFrequency")) return;
      closeFrequencyMenu();
    });
    dom.trxReconnect.addEventListener("click", async () => {
      dom.trxReconnect.disabled = true;
      try { await fetch("/lan/reconnect", {method: "POST", signal: fetchDeadline(FETCH_FLASH_TIMEOUT_MS)}); }
      catch (_error) { /* pollState keeps showing the true link state */ }
      dom.trxReconnect.disabled = false;
    });
    dom.sessionTakeover.addEventListener("click", () => claimSession(true));
    window.addEventListener("resize", () => scope.resize());

    dom.ohfWidthPill.addEventListener("click", () => {
      if (engine && engine.state !== "IDLE") { chatSys("Close the link before changing the width."); return; }
      changeSettings(s => { s.narrowOnly = !s.narrowOnly; }, {receiver: true});
    });
    dom.ohfHoldPill.addEventListener("click", () => {
      holdByOperator = !holdByOperator;
      if (engine) engine.setTxHold(holdByOperator);
      renderPills(); renderLink();
    });
    dom.ohfBusyPill.addEventListener("click", () => {
      if (!ensureEngine()) return;
      engine.setIgnoreBusy(!engine.ignoreBusy);
      renderPills();
    });

    dom.ohfPeer.addEventListener("input", () => { dom.ohfPeer.value = dom.ohfPeer.value.toUpperCase(); renderLink(); });
    dom.ohfConnect.addEventListener("click", () => {
      const why = connectPeer(dom.ohfPeer.value);
      if (why) chatSys(why);
    });
    dom.ohfConnectGear.addEventListener("change", () => { settings.connectGear = dom.ohfConnectGear.value; saveSettings(); });
    dom.ohfDisconnect.addEventListener("click", () => { if (engine) engine.disconnect(); render(); });
    dom.ohfAbort.addEventListener("click", () => { if (engine) engine.abort(); render(); });
    dom.ohfBeaconNow.addEventListener("click", () => {
      if (!ensureEngine()) return;
      engine.sendBeaconNow({grid: state.myGrid, pwrDbm: stationPwrDbm(), caps: beaconCaps(), narrow: settings.beaconNarrow || settings.narrowOnly, carrierHz: settings.slotHz});
    });
    dom.ohfIdNow.addEventListener("click", () => { if (ensureEngine()) engine.sendStationId(); });

    dom.ohfChatSend.addEventListener("click", () => { if (sendChat(dom.ohfChatText.value)) dom.ohfChatText.value = ""; });
    dom.ohfChatText.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); if (sendChat(dom.ohfChatText.value)) dom.ohfChatText.value = ""; }
    });
    dom.ohfChatTo.addEventListener("input", () => { dom.ohfChatTo.value = dom.ohfChatTo.value.toUpperCase(); });
    dom.ohfChatClear.addEventListener("click", event => { event.stopPropagation(); chat.length = 0; chatBySeq.clear(); renderChat(); });
    dom.ohfChatLog.addEventListener("click", event => { const w = event.target.closest("[data-call]"); if (w) pickCall(w.dataset.call); });
    dom.ohfMacros.addEventListener("click", event => { const b = event.target.closest("[data-macro]"); if (b) runMacro(Number(b.dataset.macro)); });
    dom.ohfHeard.addEventListener("click", event => { const r = event.target.closest("[data-call]"); if (r) pickCall(r.dataset.call); });

    dom.ohfQsoProfile.addEventListener("change", () => changeSettings(s => { s.qsoProfile = dom.ohfQsoProfile.value; }));
    dom.ohfQsoRef.addEventListener("change", () => changeSettings(s => { s.qsoRef = dom.ohfQsoRef.value; }));
    dom.ohfQsoExch.addEventListener("change", () => changeSettings(s => { s.qsoExch = dom.ohfQsoExch.value; }));
    dom.ohfQsoGear.addEventListener("change", () => changeSettings(s => { s.qsoGear = dom.ohfQsoGear.value; }));
    dom.ohfQsoStructured.addEventListener("change", () => changeSettings(s => { s.qsoStructured = dom.ohfQsoStructured.checked; }));
    dom.ohfQsoQueue.addEventListener("click", event => {
      const r = event.target.closest("[data-qso-call]");
      if (!r) return;
      qso.pick(r.dataset.qsoCall);
      pickCall(r.dataset.qsoCall);
      renderQso();
    });
    dom.ohfQsoCq.addEventListener("click", qsoActions.cq);
    dom.ohfQsoAnswer.addEventListener("click", qsoActions.answer);
    dom.ohfQsoTu.addEventListener("click", qsoActions.tu);
    dom.ohfQsoTuNext.addEventListener("click", qsoActions.tuNext);
    dom.ohfQsoRepeat.addEventListener("click", qsoActions.repeat);
    dom.ohfQsoCancel.addEventListener("click", qsoActions.cancel);
    dom.ohfQsoViewLog.addEventListener("click", event => { event.stopPropagation(); openOhfLog(); });
    dom.ohfQsoAdif.addEventListener("click", event => { event.stopPropagation(); downloadAdif(); });

    dom.ohfFileInput.addEventListener("change", renderFiles);
    dom.ohfFileSend.addEventListener("click", () => { sendFile().catch(error => chatSys(`File not sent: ${error.message || error}`)); });
    dom.ohfFileTxStop.addEventListener("click", () => stopFile("tx"));
    dom.ohfFileRxStop.addEventListener("click", () => stopFile("rx"));

    dom.ohfNarrowOnly.addEventListener("change", () => {
      if (engine && engine.state !== "IDLE") { dom.ohfNarrowOnly.checked = settings.narrowOnly; chatSys("Close the link before changing the width."); return; }
      changeSettings(s => { s.narrowOnly = dom.ohfNarrowOnly.checked; }, {receiver: true});
    });
    dom.ohfSlot.addEventListener("change", () => changeSettings(s => { s.slotHz = Number(dom.ohfSlot.value); }));
    dom.ohfDgramGear.addEventListener("change", () => changeSettings(s => { s.dgramGear = dom.ohfDgramGear.value; }));
    dom.ohfBeaconMin.addEventListener("change", () => changeSettings(s => { s.beaconMin = Number(dom.ohfBeaconMin.value); }));
    dom.ohfBeaconNarrow.addEventListener("change", () => changeSettings(s => { s.beaconNarrow = dom.ohfBeaconNarrow.checked; }));
    dom.ohfMaxGear.addEventListener("change", () => changeSettings(s => { s.maxGear = dom.ohfMaxGear.value; }));
    dom.ohfAccept.addEventListener("change", () => changeSettings(s => { s.acceptConnects = dom.ohfAccept.checked; }));
    dom.ohfMonitor.addEventListener("change", () => changeSettings(s => { s.monitorDgrams = dom.ohfMonitor.checked; }));
    dom.ohfAutoAck.addEventListener("change", () => changeSettings(s => { s.autoAckDgrams = dom.ohfAutoAck.checked; }));
    dom.ohfNarrowSlots.addEventListener("change", () => changeSettings(s => { s.narrowSlots = dom.ohfNarrowSlots.checked; }, {receiver: true}));
    dom.ohfExpire.addEventListener("change", () => changeSettings(s => { s.txExpireS = Number(dom.ohfExpire.value); }));
    dom.ohfCaps.addEventListener("change", event => {
      const i = event.target.closest("input[data-cap]");
      if (!i) return;
      changeSettings(s => { s.beaconCaps = i.checked ? s.beaconCaps | Number(i.dataset.cap) : s.beaconCaps & ~Number(i.dataset.cap); });
    });
    dom.ohfTestBurst.addEventListener("click", () => { testBurst().catch(error => chatSys(`TEST BURST failed: ${error.message || error}`)); });
    dom.ohfReport.addEventListener("click", () => download(`ohf-report-${stamp()}.json`, new Blob([JSON.stringify(buildReport(), null, 1)], {type: "application/json"})));
    dom.ohfRxWav.addEventListener("click", () => {
      const s = rxRing.take();
      if (!s) { chatSys("Nothing received yet."); return; }
      download(`ohf-rx-${stamp()}.wav`, wavFile(s, rxRing.rate));
    });
    dom.ohfRfPercent.addEventListener("input", () => rfPowerAuto.noteDraft());
    dom.ohfRfPercentSet.addEventListener("click", () => rfPowerAuto.setFromField());

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && ohfTx.busy()) { event.preventDefault(); ohfTx.abort("operator"); }
    });
  }

  function adoptIdentity() {
    if (!window.StationIdentity) return Promise.resolve();
    const apply = changes => {
      if (changes.call) state.myCall = String(changes.call).toUpperCase();
      if (changes.grid) state.myGrid = String(changes.grid);
      ensureEngine();
      applyBeacon();
      render();
    };
    StationIdentity.watch(() => ({call: state.myCall, grid: state.myGrid}), apply);
    return StationIdentity.read().then(station => { if (station) apply(station); }).catch(() => {});
  }

  fillSelect(dom.ohfSlot, OhfSettings.SLOTS_HZ.map(hz => [hz, `${hz} Hz`]));
  fillSelect(dom.ohfDgramGear, OhfSettings.DGRAM_GEARS.map(g => [g, `${g} · ${OhfCore.GEARS[g].label.replace(/^(Wide|Narrow) /, "")}`]));
  fillSelect(dom.ohfBeaconMin, OhfSettings.BEACON_MINUTES.map(m => [m, m ? `every ${m} min` : "off"]));
  fillSelect(dom.ohfMaxGear, OhfSettings.MAX_GEARS.map(g => [g, `${g} · ${OhfCore.GEARS[g].label.replace(/^Wide 2400Bd /, "")}`]));
  fillSelect(dom.ohfExpire, OhfSettings.EXPIRE_CHOICES_S.map(s => [s, s ? `${s} s` : "never"]));
  fillSelect(dom.ohfQsoGear, OhfSettings.QSO_GEARS.map(g => [g, `${g} · ${OhfCore.GEARS[g].label.replace(/^(Wide|Narrow) /, "")}`]));
  fillSelect(dom.ohfConnectGear, OhfSettings.CONNECT_GEARS.map(g => [g, g === "auto" ? "auto" : g]));
  dom.ohfCaps.innerHTML = OhfSettings.CAPS.map(([bit, name]) => `<label><input type="checkbox" data-cap="${bit}"> ${name}</label>`).join("");
  renderMacros();
  renderQsoFields();
  renderQso();
  OhfScope.drawConstellation(dom.ohfConstellation, null, "constellation");

  // The station's copy of the settings overrules this browser's (StationProfile
  // half "ohf"); with none on the station yet, a copy saved here becomes it.
  function adoptStationSettings() {
    if (!window.StationProfile) return Promise.resolve();
    return StationProfile.adoptHalf("ohf", settings, OhfSettings.isSaved(window.localStorage))
      .then(station => {
        if (!station) return;
        settings = OhfSettings.save(window.localStorage, station, {localOnly: true});
        applyEngineSettings();
        applyBeacon();
      })
      .catch(() => {});
  }

  Promise.all([LanGate.gate(), adoptIdentity(), adoptStationSettings()]).then(([ready]) => {
    if (!ready) return;
    if (receiver) receiver.configure(receiverConfig());
    renderSettingsFields();
    wire();
    scope.resize();
    render();
    scope.start();
    setInterval(() => { renderHeard(); renderQso(); }, HEARD_RENDER_MS);
    gainPlanStore.loadAndMigrate([{profile: TxGainPlanStore.PROFILE_TONE, store: gainStore}])
      .then(() => { if (gainPlan) gainPlan.reload(); render(); });
    pollState();
    setInterval(pollState, STATE_POLL_MS);
    claimSession();
  });

  // Tests and the private host-link addon reach the page through here.
  window.OhfPage = {engine: () => engine, receiver, state, settings: () => settings, sendChat, qso, qsoAdif, buildReport, rxRing, testBurst,
    connectPeer, txBlockingReason};
})();
