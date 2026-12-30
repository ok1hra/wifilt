// OHF modem: the open-hf-2800 PHY (ohf-core.js, ohf-phy.js, ohf-demod.js)
// behind one small API, usable as a library (page, Node tests) and as its own
// Web Worker, the same way as jtty-modem.js. The worker is told where the
// three PHY scripts live in `init`, so their URLs carry the page's ?v= stamp.
//
// Receiver: AUD1 RX audio (any rate, normally 16 kHz) -> multi-slot burst
// detector (wide 1500 Hz + optional 500 Hz narrow slots) -> HARQ-aware burst
// decoder. Each detected burst comes back as one plain "burst" event (header,
// payload bytes, HARQ state, channel metrics, a few equalized symbols for the
// constellation view). Own TX is fed as gap(n): the clock keeps running, the
// transmitter's own signal is never decoded.
//
// Transmitter: payload / beacon -> 48 kHz float audio for js8-tx.js
// packetizing (TX_ULAW or TX_PCM16 on the wire).
//
// A Compact Narrow Short-SACK (open-hf-2800 v0.6.1-beta.3) comes back as a
// burst with `shortSack` set ({sessionId, ackSeq, ok, nextRv, subCount,
// ackBitmap, recGear, snrDb, evmDb, robust}), an empty payload and a
// synthetic header without a call: ohf-link.js takes it as the session peer's
// SACK when session and slot match, else it was overheard. Never an L2 frame.
//
// OHFD (open-hf-2800 0.6's Deep-SNR beacons): with `deep: true` and
// ohf-deep.js loaded (one more of init's scripts) the same audio also goes to
// OhfDeep.Scanner — the last 130 s scanned every 15 s — and each frame comes
// back once as an "ohfd" event. `bursts: false` leaves the burst detector out:
// OHFD in a worker of its own, so a scan of seconds never holds the bursts up.
(function (root, factory) {
  const isWorker = typeof importScripts === "function" && typeof document === "undefined";
  let api = null;
  const build = () => api || (api = factory(
    root.OhfCore || (typeof require === "function" ? require("./ohf-core.js") : null),
    root.OhfPhy || (typeof require === "function" ? require("./ohf-phy.js") : null),
    root.OhfDemod || (typeof require === "function" ? require("./ohf-demod.js") : null),
    root.OhfDeep || optional("./ohf-deep.js")));
  function optional(path) {
    if (typeof require !== "function") return null;
    try { return require(path); } catch (e) { return null; }
  }
  if (typeof module === "object" && module.exports) { module.exports = build(); return; }
  if (!isWorker) { Object.defineProperty(root, "OhfModem", {get: build, configurable: true}); return; }
  let receiver = null;
  const post = (m, transfer) => root.postMessage(m, transfer || []);
  root.onmessage = (event) => {
    const m = event.data;
    try {
      if (m.type === "init") {
        for (const u of m.scripts || []) importScripts(u);
        receiver = new (build().Receiver)(m.options || {});
        post({type: "ready"});
        return;
      }
      if (m.type === "encode") {
        const t0 = Date.now(), M = build();
        const tx = m.beacon ? M.encodeBeacon(m.opts || {}) : M.encodeBurst(new Uint8Array(m.payload), m.opts || {});
        post({type: "encoded", id: m.id, audio: tx.audio, header: tx.header, durationSec: tx.durationSec, ms: Date.now() - t0}, [tx.audio.buffer]);
        return;
      }
      if (!receiver) return;
      if (m.type === "config") { receiver.configure(m.options || {}); return; }
      if (m.type === "reset") { receiver.reset(); return; }
      if (m.type === "harq.clear") { receiver.clearHarq(m.call, m.seq); return; }
      if (m.type === "busy.clearHang") { receiver.clearBusyHang(); return; }
      if (m.type === "busy.relearn") { receiver.relearnBusy(); return; }
      if (m.type === "busy.exclude") { receiver.setBusyExclude(m.band); return; }
      if (m.type === "samples" || m.type === "gap") {
        const t0 = Date.now();
        const events = m.type === "gap" ? receiver.gap(m.count) : receiver.push(m.samples);
        const transfer = [];
        for (const e of events) {
          if (e.payload) transfer.push(e.payload.buffer);
          if (e.constellation) transfer.push(e.constellation.buffer);
        }
        if (events.length || m.wantStats) post({type: "events", events, ms: Date.now() - t0, stats: receiver.stats()}, transfer);
      }
    } catch (error) {
      post({type: "error", id: m && m.id, message: String(error && error.stack || error)});
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : self, function (C, P, D, Dp) {
  "use strict";
  if (!C || !P || !D) throw new Error("ohf-modem.js needs ohf-core.js, ohf-phy.js and ohf-demod.js");

  const DEFAULTS = {
    fsAudio: 16000,
    wide: true,             // decode wide (2400 Bd) bursts at wideCarrierHz
    narrowSlots: true,      // scan the four 500 Hz slots for narrow bursts
    narrowSlotsHz: D.DEFAULT_NARROW_SLOTS_HZ,
    wideCarrierHz: C.CARRIER_HZ,
    maxCfoHz: 250,
    turboPasses: 3,
    busyOffsetDb: 0,
    constellationPoints: 384,
    bursts: true,           // the burst detector and decoder
    deep: false,            // OHFD frames too (needs ohf-deep.js)
    deepCenterHz: 2600,     // the OHFD sub-band's centre in the audio (2500-2700 Hz over the dial)
    deepFixedSec: 0,        // 0: a scan every 15 s or 2.5 x the last one's time (<= 60 s); else every this many s
  };

  function headerView(h) {
    if (!h) return null;
    const v = {gearId: h.gearId, narrow: h.narrow, callsign: h.callsign, seqNum: h.seqNum, rv: h.rv,
      payloadLen: h.payloadLen, nPayloadBlocks: h.nPayloadBlocks, isBeacon: h.isBeacon};
    if (h.isBeacon && h.beacon) v.beacon = Object.assign({}, h.beacon);
    return v;
  }

  function Receiver(options) {
    this.configure(options);
  }
  Receiver.prototype.configure = function (options) {
    this.opts = Object.assign({}, DEFAULTS, this.opts || {}, options || {});
    const o = this.opts;
    this.det = new D.MultiSlotDetector({
      fsAudio: o.fsAudio, wideCarrierHz: o.wideCarrierHz, enableWide: o.wide,
      narrowSlotsHz: o.narrowSlots ? o.narrowSlotsHz : [], maxCfoHz: o.maxCfoHz,
      scanIntervalSec: o.narrowSlots ? 0.35 : 0.25, busy: {offsetDb: o.busyOffsetDb},
    });
    if (this.busyExclude) this.det.busy.setExcludeBand(this.busyExclude);
    if (!this.harq) this.harq = new D.HarqRx({turboPasses: o.turboPasses});
    this.harq.turboPasses = o.turboPasses;
    this.counters = this.counters || {bursts: 0, headers: 0, payloads: 0, decodeMs: 0, samples: 0, deepFrames: 0};
    if (o.deep && !Dp) throw new Error("deep: ohf-deep.js is not loaded");
    const key = o.deep ? `${o.fsAudio}:${o.deepCenterHz}:${o.deepFixedSec}` : "";
    if (key !== this.deepKey) {
      this.deepKey = key;
      this.dscan = o.deep ? this.newScanner() : null;
    }
  };
  Receiver.prototype.newScanner = function () {
    const o = this.opts;
    return new Dp.Scanner({fsAudio: o.fsAudio, centerHz: o.deepCenterHz, fixedSec: o.deepFixedSec || undefined});
  };
  Receiver.prototype.reset = function () {
    this.det.reset();
    if (this.dscan) this.dscan = this.newScanner();
  };
  Receiver.prototype.deepEvents = function (frames) {
    this.counters.deepFrames += frames.length;
    return frames.map(f => Object.assign({type: "ohfd"}, f));
  };
  Receiver.prototype.clearHarq = function (call, seq) {
    if (call == null) this.harq.soft.clear();
    else if (seq == null) this.harq.clearPeer(call);
    else this.harq.clearEntry(call, seq);
  };
  // The peer's own burst just decoded: its tail must not hold our reply (LBT hang).
  Receiver.prototype.clearBusyHang = function () { this.det.busy.clearHang(); };
  // After a QSY or wide/narrow change: learn the noise floor again.
  Receiver.prototype.relearnBusy = function () { this.det.busy.floor = null; this.det.busy.recent = []; this.det.busy.clearHang(); };
  // The engine's BUSY exclusion (OHFD's sub-band in narrow mode, null = none); kept over configure().
  Receiver.prototype.setBusyExclude = function (band) {
    this.busyExclude = band ? [Number(band[0]), Number(band[1])] : null;
    this.det.busy.setExcludeBand(this.busyExclude);
  };
  Receiver.prototype.push = function (samples) {
    this.counters.samples += samples.length;
    const out = this.opts.bursts
      ? this.det.push(samples instanceof Float64Array ? samples : Float64Array.from(samples)).map(p => this.decodePacket(p)) : [];
    if (this.dscan) out.push(...this.deepEvents(this.dscan.push(samples)));
    return out;
  };
  // Own TX: the detector's clock advances on silence, no scans, no decodes;
  // OHFD's window starts again after it (its clock on by the gap).
  Receiver.prototype.gap = function (count) {
    if (this.dscan) this.dscan.reset(count / this.opts.fsAudio);
    if (!this.opts.bursts) return [];
    const out = [], step = Math.max(1, Math.round(this.opts.fsAudio / 50));
    for (let left = count; left > 0; left -= step) {
      const pk = this.det.push(new Float64Array(Math.min(step, left)), true);
      for (const p of pk) out.push(this.decodePacket(p));
    }
    return out;
  };
  // doppler_hz_from_coherence: the Gaussian Doppler spread (Hz) that makes two neighbouring blocks this alike
  function dopplerHz(coh, h, narrow) {
    if (!Number.isFinite(coh) || coh >= 0.9999) return 0;
    const m = C.modeGeom(narrow), gear = h && C.GEARS[h.gearId], g = gear && !h.isBeacon ? C.payloadGeom(gear) : m;
    return Math.sqrt(-2 * Math.log(Math.max(1e-4, coh))) / (Math.PI * (g.nData + g.nUw) / m.baud);
  }
  Receiver.prototype.decodePacket = function (p) {
    const t0 = Date.now();
    this.counters.bursts++;
    const narrow = p.modeHint === "narrow";
    // A framed packet starts ~0.2 s before the preamble (0.64 s narrow, 0.11 s wide).
    const r = this.harq.decodeBaseband(D.audioToBaseband(p.samples, p.fsHz, p.carrierHz),
      {mode: p.modeHint, carrierHz: p.carrierHz, maxCfoHz: this.opts.maxCfoHz, acqWindowSec: narrow ? 1.6 : 0.9});
    if (r.headerOk) this.counters.headers++;
    if (r.payloadOk && !r.shortSack) this.counters.payloads++;
    if (r.shortSack) this.counters.shortSacks = (this.counters.shortSacks || 0) + 1;
    const ms = Date.now() - t0;
    this.counters.decodeMs += ms;
    let constellation = null;
    if (r.eqSymbols && r.eqSymbols.re.length) {
      const n = Math.min(this.opts.constellationPoints, r.eqSymbols.re.length);
      constellation = new Float32Array(2 * n);
      for (let i = 0; i < n; i++) { constellation[2 * i] = r.eqSymbols.re[i]; constellation[2 * i + 1] = r.eqSymbols.im[i]; }
    }
    return {
      type: "burst", t: p.t, carrierHz: p.carrierHz, mode: narrow ? "narrow" : "wide",
      detected: r.detected, headerOk: r.headerOk, payloadOk: r.payloadOk, header: headerView(r.header),
      payload: r.payloadOk ? new Uint8Array(r.payload) : null,
      shortSack: r.shortSack ? Object.assign({}, r.shortSack) : null,
      rawDecoded: r.headerOk && !r.payloadOk && r.rawDecoded ? new Uint8Array(r.rawDecoded) : null,
      rv: r.rv, harqCombined: r.harqCombined, harqRvCount: r.harqRvCount, nextRvNeeded: r.nextRvNeeded,
      cfoHz: r.totalCfoHz, sroPpm: r.sroPpm, snrDb: r.snrDb, evmDb: r.evmDb, humHz: r.humHz,
      delaySpreadMs: r.delaySpreadMs, dopplerCoherence: r.dopplerCoherence, dopplerHz: dopplerHz(r.dopplerCoherence, r.header, narrow),
      hProfileDb: r.hProfileDb ? Array.from(r.hProfileDb) : null, notches: r.notches, blankedFraction: r.blankedFraction,
      modulation: r.header && C.GEARS[r.header.gearId] ? C.GEARS[r.header.gearId].modulation : (r.header && r.header.isBeacon ? "pi2_bpsk" : null),
      constellation, decodeMs: ms,
    };
  };
  Receiver.prototype.stats = function () {
    const b = this.det.busy.levels();
    return Object.assign({}, this.counters, {busy: this.det.isBusy, channelBusy: b.busy, levelDb: b.levelDb, floorDb: b.floorDb,
      active: this.det.isActive, activeBursts: this.det.activeBursts, harqEntries: this.harq.soft.size, busyExclude: this.det.busy.excludeBand, deep: this.dscan ? this.dscan.stats() : null});
  };

  // ── TX ──
  // opts: {gearId, callsign, seqNum, rv, carrierHz, peakDbfs}, or {shortSack, carrierHz, peakDbfs}
  // for a Compact Narrow Short-SACK in place of the payload
  function encodeBurst(payload, opts) {
    const tx = opts.shortSack ? P.encodeNarrowShortSack(opts.shortSack) : P.encodeBurst(payload, opts);
    return {header: headerView(tx.header), audio: P.toAudio48k(tx, opts.carrierHz, opts.peakDbfs), durationSec: tx.durationSec};
  }
  // opts: {narrow, callsign, grid, pwrDbm, caps, seqNum, carrierHz, peakDbfs}
  function encodeBeacon(opts) {
    const tx = P.encodeBeacon(opts);
    return {header: headerView(tx.header), audio: P.toAudio48k(tx, opts.carrierHz, opts.peakDbfs), durationSec: tx.durationSec};
  }

  return {Receiver, encodeBurst, encodeBeacon, burstSeconds: P.burstSeconds, GEARS: C.GEARS, GEAR_IDS: C.GEAR_IDS, DEFAULTS};
});
