// Simulated half-duplex channel for OHF link engines (data/ohf-link.js) on a
// virtual clock: shared by tools/ohf-link-test.js and add-on tests that put a
// host program on top of an engine. The channel decides per burst whether it
// arrives clean, with a payload CRC failure or not at all; burst airtime comes
// from the real PHY geometry. No audio, no radio.
"use strict";
const path = require("path");
const L = require(path.join(__dirname, "../data/ohf-l2.js"));
const K = require(path.join(__dirname, "../data/ohf-link.js"));
const P = require(path.join(__dirname, "../data/ohf-phy.js"));
const C = require(path.join(__dirname, "../data/ohf-core.js"));

function Sim(o) {
  o = o || {};
  this.t = 1000; this.stations = []; this.log = []; this.snrDb = o.snrDb == null ? 20 : o.snrDb; this.dial = o.dial == null ? 14105000 : o.dial;
  this.fate = () => "ok";
  this.busy = new Set();      // stations that hear a busy channel
  this.bursts = new Map();    // station -> {carrierHz, narrow}: an OHF burst it is receiving now
  this.fastTurn = false;      // stations unkey fast enough for a short turn-around
  this.offAir = new Set();    // stations that neither hear nor are heard
}
Sim.prototype.add = function (call, opts) {
  const sim = this;
  const st = {call, rx: [], txLog: []};
  const backend = {
    async transmit(req, gate) {
      if (!gate()) return {sent: false};
      const dur = req.shortSack ? (req.shortSack.robust ? 1.94 : 1.54) : req.kind === "burst" ? P.burstSeconds(req.gearId, req.wire.length, req.rv) : P.burstSeconds(req.narrow ? "G0" : "G1", 0, 0) * 0.6;
      sim.t += dur;
      let frame = null;
      if (req.kind === "burst") { try { frame = L.unpackFrame(req.wire); } catch (_e) {} }
      const rec = {t: sim.t, from: call, req, frame, ftype: frame ? L.FT_NAME[frame.ftype] : "BEACON"};
      st.txLog.push(rec); sim.log.push(rec);
      if (!sim.offAir.has(call)) for (const other of sim.stations) if (other !== st && !sim.offAir.has(other.call)) other.rx.push(sim.rxEvent(rec, other));
      return {sent: true, aborted: false, keyed: true};
    },
    isRxActive: () => sim.busy.has(call) || sim.bursts.has(call),
    isBurstActive: () => sim.bursts.has(call),
    isBurstActiveNear(hz, narrow) { const b = sim.bursts.get(call), half = n => (n ? 250 : 1250); return Boolean(b) && Math.abs(b.carrierHz - hz) < half(b.narrow) + half(narrow); },
    supportsFastTurn: () => sim.fastTurn,
    isChannelBusy: () => sim.busy.has(call),
    dialHz: () => sim.dial,
  };
  st.engine = new K.Engine(Object.assign({callsign: call, backend, now: () => sim.t}, opts || {}));
  st.events = {streamData: [], dgramRx: [], dgramAck: [], beaconRx: [], state: [], trace: [], resume: [], txDone: [], abort: []};
  const on = st.engine.on;
  on.streamData = (sid, off, chunk, fin) => st.events.streamData.push({sid, off, chunk, fin});
  on.dgramRx = e => st.events.dgramRx.push(e);
  on.dgramAck = e => st.events.dgramAck.push(e);
  on.beaconRx = e => st.events.beaconRx.push(e);
  on.stateChange = (s, p) => st.events.state.push(s + (p ? ":" + p : ""));
  on.streamResumeReq = (sid, off) => st.events.resume.push({sid, off});
  on.streamTxDone = (sid, id, bytes) => st.events.txDone.push({sid, id, bytes});
  on.streamAbort = (sid, side, by) => st.events.abort.push({sid, side, by});
  on.trace = m => { st.events.trace.push(m); if (process.env.OHF_TRACE) console.log(sim.t.toFixed(2), call, m); };
  this.stations.push(st);
  return st;
};
Sim.prototype.rxEvent = function (rec, to) {
  const fate = this.fate(rec, to);
  const narrow = rec.req.kind === "beacon" ? rec.req.narrow : K.isNarrowGear(rec.req.gearId);
  const base = {type: "burst", detected: fate !== "lost", carrierHz: rec.req.carrierHz, cfoHz: 0.5, dopplerHz: 0.2, hProfileDb: new Array(16).fill(0), blankedFraction: 0, notches: 0, snrDb: this.snrDb, evmDb: -this.snrDb,
    humHz: 0, delaySpreadMs: 0.4, dopplerCoherence: 0.99, rv: rec.req.rv || 0, harqCombined: false, harqRvCount: 1};
  if (fate === "lost") return Object.assign(base, {headerOk: false, payloadOk: false});
  if (rec.req.kind === "beacon") {
    return Object.assign(base, {headerOk: true, payloadOk: true, header: {gearId: narrow ? "G0" : "G1", narrow, callsign: rec.req.callsign, seqNum: rec.req.seqNum,
      rv: 0, isBeacon: true, beacon: {grid: rec.req.grid, pwrDbm: rec.req.pwrDbm, caps: rec.req.caps, beaconSeq: rec.req.seqNum}}});
  }
  if (rec.req.shortSack) {   // a Short-SACK has no header to fail alone: decoded whole or not at all
    if (fate !== "ok") return Object.assign(base, {headerOk: false, payloadOk: false});
    const ss = C.unpackShortSack(C.packShortSack(rec.req.shortSack));
    return Object.assign(base, {headerOk: true, payloadOk: true, payload: new Uint8Array(0), shortSack: ss,
      header: {gearId: ss.robust ? "G0" : "N0", narrow, callsign: "", seqNum: ss.ackSeq, rv: 0, isBeacon: false}});
  }
  const header = {gearId: rec.req.gearId, narrow, callsign: rec.req.callsign, seqNum: rec.req.seqNum, rv: rec.req.rv, isBeacon: false};
  const key = rec.from + ":" + rec.req.seqNum;
  to.harq = to.harq || new Map();
  if (fate === "crc") {
    to.harq.set(key, (to.harq.get(key) || 0) + 1);
    return Object.assign(base, {headerOk: true, payloadOk: false, header, nextRvNeeded: Math.min(3, (rec.req.rv || 0) + 1), rawDecoded: null});
  }
  if (typeof fate === "object" && fate.raw) return Object.assign(base, {headerOk: true, payloadOk: false, header, nextRvNeeded: 1, rawDecoded: fate.raw});
  const combined = to.harq.has(key);
  if (combined) { base.harqRvCount = to.harq.get(key) + 1; to.harq.delete(key); }
  return Object.assign(base, {headerOk: true, payloadOk: true, header, payload: rec.req.wire, harqCombined: combined});
};
Sim.prototype.run = async function (sec, until) {
  const end = this.t + sec;
  while (this.t < end) {
    for (const st of this.stations) {
      while (st.rx.length) st.engine.handleRx(st.rx.shift());
      await st.engine.tick();
    }
    for (const st of this.stations) while (st.rx.length) st.engine.handleRx(st.rx.shift());
    if (until && until()) return true;
    this.t += 0.05;
  }
  return until ? Boolean(until()) : true;
};
const joined = st => {
  const m = new Map();
  for (const e of st.events.streamData) m.set(e.sid, (m.get(e.sid) || []).concat([e]));
  return m;
};
const streamBytes = (st, sid) => {
  const parts = (joined(st).get(sid) || []);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.chunk.length, 0));
  let o = 0; for (const p of parts) { out.set(p.chunk, o); o += p.chunk.length; }
  return {bytes: out, fin: parts.some(p => p.fin), parts};
};
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
function pseudo(n, seed) { const b = new Uint8Array(n); let x = seed >>> 0 || 1; for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x & 255; } return b; }

async function connectPair(sim, a, b) {
  a.engine.connect(b.call);
  return sim.run(30, () => a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED");
}

module.exports = {Sim, joined, streamBytes, eq, pseudo, connectPair};
