// open-hf-2800 v0.6.1-beta.6 .. v0.7.1-beta.2 in data/ohf-link.js: the new ACM against vectors of
// upstream's own (tools/ohf-acm-vectors.py), G1H, queued transfers, datagram retries, BUSY inside a
// session, the last bytes before a DISCONNECT, 500 Hz sessions told apart, long links with losses.
// Mirrors test_skywave_acm_fixes.py, test_v062_efficiency_parity.py, test_wide_throughput_v062.py
// (NT7S/open-hf-2800, MIT). No audio, no radio.   node tools/ohf-link-v07-test.js
"use strict";
const path = require("path");
const L = require(path.join(__dirname, "../data/ohf-l2.js"));
const K = require(path.join(__dirname, "../data/ohf-link.js"));
const P = require(path.join(__dirname, "../data/ohf-phy.js"));
const {Sim, streamBytes, eq, pseudo, connectPair} = require(path.join(__dirname, "ohf-link-sim.js"));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) pass++; else { fail++; console.log("FAIL " + name + (extra !== undefined ? " — " + JSON.stringify(extra) : "")); }
}
const te = new TextEncoder(), td = new TextDecoder();
const FT = L.FT, WIDE_PROFILE = [-2, -1, -0.5, -0.2, 0, 0.2, 0.1, -0.1, 0, 0.3, 0.1, -0.2, -0.5, -1, -1.5, -2.5];

// a lone engine, linked with a peer by hand
function lone(o) {
  o = o || {};
  const sim = new Sim(o.sim), st = sim.add(o.call || "K5PO", o.opts), e = st.engine;
  e.state = "CONNECTED"; e.peerAddr = L.parseAddress(o.peer || "NT7S"); e.sessionId = 0x55AA; e.connectOriginator = o.originator || "local";
  e.peerCapabilities = o.caps || []; e.peerWideN1Bridge = true;
  if (o.narrow) { e.peerNarrowV2 = Boolean(o.v2); e.forceNarrowSession(); }
  if (o.g1h) e.setPeerWideG1h();
  return {sim, st, e};
}
const rxOf = (gear, snr, evm, tau, o) => Object.assign({type: "burst", detected: true, headerOk: true, payloadOk: true, carrierHz: 1500, cfoHz: 0, humHz: 0, rv: 0,
  harqCombined: false, harqRvCount: 1, nextRvNeeded: 0, snrDb: snr, evmDb: evm, delaySpreadMs: tau == null ? 0.2 : tau, dopplerCoherence: 0.995, dopplerHz: 0.2,
  hProfileDb: WIDE_PROFILE, notches: 0, blankedFraction: 0, header: {gearId: gear, narrow: K.isNarrowGear(gear), callsign: "NT7S", seqNum: 1, rv: 0, isBeacon: false}}, o);
const frameRx = (e, ftype, seq, o, gear, rx) => {
  const f = Object.assign({ftype, src: L.parseAddress("NT7S"), dst: e.localAddr, seq, sessionId: 0x55AA, flags: 0, streamId: 2, streamOffset: 0}, o);
  const r = rxOf(gear || "G2", 20, -19, 0.2, rx);
  r.header.seqNum = seq; r.payload = L.packFrame(f);
  e.handleRx(r);
};
const sackRx = (e, ackSeq, meta, gear, o) => frameRx(e, FT.SACK, 900 + ackSeq % 97, Object.assign({streamId: 0, meta: Object.assign({ackSeq, ok: true, nextRv: 0, subCount: 0, snr: 15, evm: -14, recGear: "G2"}, meta)}, o), gear || "G1");
const popCtl = e => e.pendingControl.pop();
const burst3 = {subframes: [0, 1, 2].map(i => ({streamId: 2, flags: 0, streamOffset: i * 8, payload: te.encode("payload" + i)}))};

(async () => {
  // ── ACM ──
  {
    const cases = require("./ohf-acm-vectors.json");
    let steps = 0, bad = null;
    for (const [ci, c] of cases.entries()) {
      const a = new K.Acm({initialGear: c.i, maxGear: c.m, narrowOnly: Boolean(c.n)});
      if (c.n) a.setExtendedNarrow(c.x); else a.setExtendedWide(c.x);
      for (const [si, [[op, snr, evm, tau, coh, st, peer, rv, reported], want]] of c.s.entries()) {
        const got = [a.recommendGearForSnr(snr, evm, tau, coh, Boolean(st)), K.recommendNarrowGearForSnr(snr, evm, tau, Boolean(c.x))], s = reported ? snr : null;
        if (op === "conn") a.applyConnAckFeedback({rxSnrDb: s, rxEvmDb: evm, peerRecommendedGear: peer});
        else if (op === "rev") a.observeReverseChannel(s, evm);
        else a.updateFromFeedback({rxSnrDb: s, rxEvmDb: evm, peerRecommendedGear: peer, acked: op === "ack", rvUsed: rv});
        got.push(a.currentGear.gearId, a.effectiveMaxSubframes(false), a.effectiveMaxSubframes(true));
        steps++;
        if (!bad && got.join() !== want.join()) bad = {ci, si, op, got, want};
      }
    }
    check(`ACM: ${steps} steps of ${cases.length} paths as upstream's`, !bad, bad);
    const wide = () => new K.Acm({initialGear: "G2"});
    check("ACM: the EVM of a compressed PA keeps G7 away", wide().recommendGearForSnr(27, -18, 0.1, 0.999) === "G5" && wide().applyConnAckFeedback({rxSnrDb: 26.5, rxEvmDb: -25.5, peerRecommendedGear: "G7"}) === "G7");
    const g = new K.Acm({initialGear: "G1", maxGear: "G1H"});
    g.setExtendedWide(false);
    const low = g.ladder[g.maxIdx].gearId;
    g.setExtendedWide(true);
    check("ACM: a G1H ceiling survives the older ladder", low === "G1" && g.ladder[g.maxIdx].gearId === "G1H", low);
  }

  // ── G1H between two stations, and its absence towards an older one ──
  {
    const sim = new Sim({snrDb: 5.5}), a = sim.add("OK1HRA"), b = sim.add("NT7S"), d = pseudo(6000, 9);
    const rx = sim.rxEvent;
    sim.rxEvent = function (...x) { return Object.assign(rx.apply(this, x), {evmDb: -5.0}); };
    await connectPair(sim, a, b);
    check("G1H: both CONNECT and CONN_ACK carry the flag", sim.log.slice(0, 2).every(r => r.frame.flags & L.FLAG.WIDE_G1H) && a.engine.peerWideG1h && b.engine.peerWideG1h);
    check("no FAST_TURN claimed by a station that cannot", sim.log.slice(0, 2).every(r => !(r.frame.flags & L.FLAG.FAST_TURN)));
    a.engine.sendStreamData(2, d, {fin: true, compressible: false});
    await sim.run(400, () => streamBytes(b, 2).fin);
    check("G1H: used at 5.5 dB, the file whole", sim.log.some(r => r.from === "OK1HRA" && r.req.gearId === "G1H") && eq(streamBytes(b, 2).bytes, d), [...new Set(sim.log.map(r => r.req.gearId))]);
  }
  {
    const sim = new Sim({snrDb: 5.5}), a = sim.add("OK1HRA"), b = sim.add("NT7S"), d = pseudo(3000, 9);
    a.engine.linkFlags = b.engine.linkFlags = () => K.FLAG_STREAM_ABORT_CAP;   // two stations told nothing of G1H
    await connectPair(sim, a, b);
    a.engine.sendStreamData(2, d, {fin: true, compressible: false}); b.engine.sendStreamData(2, d, {fin: true, compressible: false});
    await sim.run(600, () => streamBytes(b, 2).fin && streamBytes(a, 2).fin);
    check("G1H: never sent nor recommended to a peer without it", !sim.log.some(r => (r.req.gearId === "G1H" || (r.frame && r.frame.meta && r.frame.meta.recGear === "G1H"))) &&
      eq(streamBytes(b, 2).bytes, d) && eq(streamBytes(a, 2).bytes, d));
    let err = "";
    try { a.engine.sendDatagram("NT7S", te.encode("x"), {gearId: "G1H"}); } catch (e) { err = e.message; }
    check("G1H: refused for a datagram", /G1H/.test(err), err);
  }

  // ── a burst decoded already comes again, faded: ACK, not NACK ──
  {
    const {e} = lone();
    frameRx(e, FT.DATA_BURST, 500, burst3, "G2");
    const first = popCtl(e);
    e.handleRx(rxOf("G2", 9, -8, 0.2, {payloadOk: false, rv: 2, nextRvNeeded: 3, header: {gearId: "G2", narrow: false, callsign: "NT7S", seqNum: 500, rv: 2, isBeacon: false}}));
    const again = popCtl(e);
    check("decoded already, header only: the ACK again with its bitmap", first.frame.meta.ok && again.frame.meta.ok && again.frame.meta.ackSeq === 500 && again.frame.meta.ackBitmap === 7 &&
      again.frame.meta.subCount === 3 && again.gearId === "G1" && !e.pendingControl.length, again.frame.meta);
    e.handleRx(rxOf("G2", 9, -8, 0.2, {payloadOk: false, nextRvNeeded: 1, header: {gearId: "G2", narrow: false, callsign: "NT7S", seqNum: 501, rv: 0, isBeacon: false}}));
    check("a new burst that failed: NACK as ever", popCtl(e).frame.meta.ok === false);
  }
  {
    const sim = new Sim(), a = sim.add("OK1HRA"), b = sim.add("NT7S"), d = pseudo(1500, 4);
    await connectPair(sim, a, b);
    let lost = 0, crc = 0;
    sim.fate = rec => (rec.ftype === "SACK" && rec.from === "NT7S" && lost++ < 1 ? "lost" : rec.from === "OK1HRA" && lost && crc++ < 1 ? "crc" : "ok");
    a.engine.sendStreamData(2, d, {fin: true, compressible: false});
    await sim.run(120, () => a.engine.isTxIdle() && streamBytes(b, 2).fin);
    check("SACK lost, the retry faded: done with one more SACK", eq(streamBytes(b, 2).bytes, d) && !sim.log.some(r => r.ftype === "SACK" && r.frame.meta.ok === false), sim.log.map(r => r.ftype + (r.frame && r.frame.meta && r.frame.meta.ok === false ? "-" : "")));
  }

  // ── partial bursts ──
  {
    const wire = L.packFrame(Object.assign({ftype: FT.DATA_BURST, src: L.parseAddress("NT7S"), dst: L.parseAddress("K5PO"), seq: 510, sessionId: 0x55AA, flags: 0, streamId: 2}, burst3));
    const broken = n => { const w = Uint8Array.from(wire); for (let i = 0; i < n; i++) w[w.length - 5 - i * Math.round((wire.length - 40) / 3)] ^= 0xFF; return w; };
    const run = (n, rv) => {
      const {e} = lone();
      e.handleRx(rxOf("G2", 12, -11, 0.2, {payloadOk: false, rawDecoded: broken(n), rv, nextRvNeeded: 1, header: {gearId: "G2", narrow: false, callsign: "NT7S", seqNum: 510, rv, isBeacon: false}}));
      return popCtl(e).frame.meta;
    };
    const p = [1, 2].map(n => L.unpackPartialBurst(broken(n)));
    check("partial: the damaged bursts are as meant", p[0] && p[0].subs.length === 2 && p[1] && p[1].subs.length === 1, p.map(x => x && x.subs.length));
    check("partial: 2 of 3 are kept", run(1, 0).ackBitmap !== 0 && run(1, 0).subCount === 3, run(1, 0));
    check("partial: 1 of 3 at RV0 asks for the parity instead, at RV2 is kept", !run(2, 0).ackBitmap && run(2, 0).nextRv === 1 && run(2, 2).subCount === 3, [run(2, 0), run(2, 2)]);
  }

  // ── fast SACKs and their loss ──
  {
    const {e, sim} = lone({sim: {}, caps: ["fast_turn"]}), peer = e.peerAddr, clean = snr => rxOf("G2", snr, -snr, 0.3, {dopplerCoherence: 0.9});
    const sack = (rx, o) => { e.sendSack(peer, Object.assign({ackSeq: 51, ok: true, nextRv: 0, rx, sessionId: 0x55AA}, o)); return popCtl(e); };
    check("G2 SACK from 12 dB up", sack(clean(13)).gearId === "G2" && sack(clean(9.5)).gearId === "G1");
    const g2 = sack(clean(13));
    const gear = e.acm.currentGear.gearId;
    sackRx(e, g2.frame.seq, {ok: false, nextRv: 1, snr: 2.5, evm: -2, recGear: "N1"});
    check("a NACK of our SACK: the DATA gear stays, the SACK again at G1", e.acm.currentGear.gearId === gear && popCtl(e).gearId === "G1" && e.sackUpgradeBlockedT != null);
    check("no fast SACK until a new report", sack(clean(13)).gearId === "G1" && sack(rxOf("N1", 14, -14, 3.5)).gearId === "N1");
    sim.t += 1; e.outboundReportT = sim.t;
    check("... and one after it", sack(clean(13)).gearId === "G2");
    e.peerSackHint = 3; e.acm.currentIdx = e.acm.indexMap.G1;
    check("hints mean nothing unless both turn fast", sack(clean(18)).gearId === "G1" && e.sackHint() === 0);
    sim.fastTurn = true;
    check("hint 3: G2", sack(clean(18)).gearId === "G2" && sack(clean(18), {forceRobust: true}).gearId === "G1");
    e.sackUpgradeBlockedT = null; e.peerSackHint = 1; e.acm.currentIdx = e.acm.indexMap.G3;
    check("hint 1: the control gear", sack(clean(18)).gearId === "G1");
    for (const h of [2, 3]) { e.peerSackHint = h; check(`hint ${h} does not lift a long echo off N1`, sack(rxOf("N1", 14, -10, 3.5)).gearId === "N1"); }
    e.peerWideSnr = 14; e.peerCoh = 0.95; e.peerTauMs = 0.3; const hi = e.sackHint();
    e.peerWideSnr = 9.5; const mid = e.sackHint(); e.peerWideSnr = -3; const lo = e.sackHint();
    e.consecutiveLinkTimeouts = 1;
    check("the hint sent: 3, 2, 1, none after a timeout", [hi, mid, lo, e.sackHint()].join() === "3,2,1,0", [hi, mid, lo]);
    e.consecutiveLinkTimeouts = 0;
    frameRx(e, FT.DATA, 77, {flags: 3 << 5, payload: te.encode("retry")}, "G3", {rv: 1});
    check("a retry's old hint is not taken", e.peerSackHint === 0);
  }
  {
    const {e} = lone({narrow: true, v2: true}), sack = snr => { e.sendSack(e.peerAddr, {ackSeq: 1, ok: true, nextRv: 0, rx: rxOf("N1", snr, -10), sessionId: 0x55AA, ackBitmap: 1, subCount: 1}); return popCtl(e).shortSack.robust; };
    check("Short-SACK: 2 dB of hysteresis", [7.5, 6.0, 7.5, 8.6].map(sack).join() === "false,true,true,false");
  }

  // ── a steady wide path ──
  {
    const {e} = lone(), rx = rxOf("G4", 17, -16.5), steady = (o, n) => { e.rxSnrs = new Array(n == null ? 2 : n).fill(17); e.rxFails = [0, 0]; return e.isWidePathSteady(Object.assign({}, rx, o)); };
    check("steady: two clean bursts", steady() && !steady({}, 1));
    check("steady: not with a notch, an echo, a bad decode, a retry, no profile", !steady({notches: 1}) && !steady({delaySpreadMs: 0.78}) && !steady({payloadOk: false}) && !steady({rv: 1}) && !steady({hProfileDb: null}) &&
      !steady({blankedFraction: 0.01}) && !steady({dopplerHz: 0.9}));
    check("steady: a 2.4 kHz filter passes, a 2.2 kHz one does not", steady({hProfileDb: [-9, -6, -4.2, -1, 0, 0.3, 0.2, 0.1, 0, -0.1, 0.1, -0.2, -1.2, -4.5, -7, -10]}) &&
      !steady({hProfileDb: [-9, -6, -4.2, -4, 0, 0.3, 0.2, 0.1, 0, -0.1, 0.1, -0.2, -1.2, -4.5, -7, -10]}));
    e.rxSnrs = [17, 12, 17]; e.rxFails = [0, 0, 0];
    check("steady: not while the SNR swings", !e.isWidePathSteady(rx));
  }

  // ── BUSY inside a session ──
  {
    const sim = new Sim(), a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    const n = sim.log.length;
    sim.busy.add("OK1HRA");
    a.engine.sendStreamData(1, te.encode("hello"), {urgent: true});
    a.engine.sendDatagram("CQ", te.encode("cq"));
    await sim.run(8);
    check("noise in the passband: the link goes on, a CQ waits", td.decode(streamBytes(b, 1).bytes) === "hello" && !sim.log.slice(n).some(r => r.ftype === "DGRAM") && a.engine.pendingDgrams.length === 1);
    check("... and only the CQ is told as waiting", a.engine.getStatus().txWaitingDesc && !/link with/.test(a.engine.getStatus().txWaitingDesc), a.engine.getStatus().txWaitingDesc);
    a.engine.cancelPendingDgrams();
    sim.busy.clear(); sim.bursts.set("OK1HRA", {carrierHz: 2250, narrow: true});
    const m = sim.log.length;
    a.engine.sendStreamData(1, te.encode("again"), {urgent: true});
    await sim.run(5);
    check("an OHF burst over the session's band holds it", sim.log.length === m && a.engine.getStatus().txWaitingBusy);
    await sim.run(60, () => a.engine.state === "IDLE");
    check("held for good: closed, no ID keyed onto the channel", a.engine.state === "IDLE" && a.engine.lastDisconnectReason === "timeout" && !sim.log.slice(m).some(r => r.from === "OK1HRA"));
  }
  {
    const {e, sim} = lone({narrow: true});
    e.sessionCarrierHz = 1150;
    sim.bursts.set("K5PO", {carrierHz: 2250, narrow: true}); const other = e.isLinkHeld();
    sim.bursts.set("K5PO", {carrierHz: 1150, narrow: true}); const own = e.isLinkHeld();
    sim.bursts.set("K5PO", {carrierHz: 1500, narrow: false});
    check("500 Hz: a burst on another slot does not hold the link, its own and a wide one do", !other && own && e.isLinkHeld());
    e.state = "CONNECTING"; sim.bursts.set("K5PO", {carrierHz: 2250, narrow: true});
    check("a CONNECT waits for the whole passband", e.isLinkHeld());
  }

  // ── the answer comes while the retry waits out the guard ──
  {
    const {e, sim} = lone();
    e.sendStreamData(2, pseudo(200, 1), {fin: true, compressible: false});
    await e.tick();
    const inf = e.inFlight;
    sim.t += 10;
    let calls = 0;
    e.backend.rxTurnaroundGuardSec = () => 0.5;
    e.lastRxBurstT = sim.t;
    e.backend.sleep = async () => { sim.t += 0.3; if (!calls++) sackRx(e, inf.seq, {}); };
    const n = sim.log.length;
    await e.tick();
    check("retry called off by the SACK that came in the guard", sim.log.length === n && !e.inFlight && e.streamTxUnackedBytes(2) === 0);
  }
  {
    const {e, sim} = lone();
    e.sendStreamData(2, pseudo(200, 1), {fin: true, compressible: false});
    await e.tick();
    sim.t += 10;
    const before = JSON.stringify([e.inFlight.attempts, e.inFlight.rv, e.inFlight.seq]);
    e.backend.rxTurnaroundGuardSec = () => 0.5; e.lastRxBurstT = sim.t;
    e.backend.sleep = async () => { sim.t += 0.3; sim.bursts.set("K5PO", {carrierHz: 1500, narrow: false}); };
    const n = sim.log.length;
    await e.tick();
    check("retry put off by a burst that began in the guard, nothing spent", sim.log.length === n && JSON.stringify([e.inFlight.attempts, e.inFlight.rv, e.inFlight.seq]) === before, before);
    sim.bursts.clear(); e.backend.rxTurnaroundGuardSec = () => 0;
    await e.tick();
    check("... and sent once the burst is over", sim.log.length === n + 1 && e.inFlight.attempts === 2);
  }
  {
    const sim = new Sim(), a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    a.engine.acm.resetTo("G3"); sim.fate = () => "lost";
    a.engine.sendStreamData(2, pseudo(3000, 1), {fin: true, compressible: false});
    await sim.run(60, () => sim.log.some(r => r.from === "OK1HRA" && r.ftype === "DATA_BURST" && r.req.gearId !== "G3"));
    check("silence above G1: down after 2 tries", sim.log.filter(r => r.from === "OK1HRA" && r.req.gearId === "G3").length === 2, sim.log.map(r => r.req.gearId));
  }

  // ── energy in the channel, no burst known: DATA waits a while ──
  for (const [narrow, max] of [[false, 10], [true, 22]]) {
    const {e, sim} = lone({narrow}), t0 = sim.t;
    e.lastRxBurstT = t0 - 10; sim.busy.add("K5PO");
    e.sendStreamData(2, pseudo(100, 1), {fin: true, compressible: false});
    await e.tick(); sim.t = t0 + max - 0.5; await e.tick();
    const held = sim.log.length === 0;
    sim.t = t0 + max + 0.5; await e.tick();
    check(`${narrow ? "500 Hz" : "2.8 kHz"}: DATA gives way to a busy channel for ${max} s, not for ever`, held && sim.log.length === 1, [held, sim.log.length]);
    sim.t += 7; await e.tick();
    check("... the same noise does not hold it a second time", sim.log.length === 2, sim.log.length);
    const c = lone({narrow});
    c.e.lastRxBurstT = c.sim.t; c.sim.busy.add("K5PO");
    c.e.sendStreamData(2, pseudo(100, 1), {fin: true, compressible: false});
    await c.e.tick();
    check("... and not right after the peer's frame", c.sim.log.length === 1);
  }

  // ── after a SACK: whose turn it is ──
  {
    const yields = (ftype, o) => { const {e} = lone(); frameRx(e, ftype, 640, o, "G3"); return popCtl(e).expectPeerFollowup; };
    const F = L.STREAM.FILE, C = L.STREAM.CHAT, sub = (sid, flags) => ({subframes: [{streamId: sid, flags: flags || 0, streamOffset: 0, payload: te.encode("a")}, {streamId: sid, flags: flags || 0, streamOffset: 1, payload: te.encode("b")}]});
    const fin = L.makeFlags({fin: true});
    check("a short burst of a file without its end: the peer goes on", yields(FT.DATA_BURST, sub(F)) === true && yields(FT.DATA, {streamId: F, payload: te.encode("a")}) === true);
    check("... with its end, or chat: the turn is ours", !yields(FT.DATA_BURST, sub(F, fin)) && !yields(FT.DATA, {streamId: F, flags: fin, payload: te.encode("a")}) && !yields(FT.DATA_BURST, sub(C)) && !yields(FT.DATA, {streamId: C, payload: te.encode("a")}));
  }

  // ── a CONNECT repeated ──
  {
    const gaps = async extra => {
      const sim = new Sim(), a = sim.add("OK1HRA", {maxLinkTimeouts: 5});
      if (extra) a.engine.backend.connectRetryExtraSec = () => extra;
      a.engine.connect("NT7S");
      await sim.run(40);
      const l = sim.log.filter(r => r.ftype === "CONNECT" && r.req.gearId === "G1");
      return l.slice(1, 4).map((r, i) => r.t - P.burstSeconds("G1", r.req.wire.length, r.req.rv) - l[i].t);
    };
    const near = (g, want) => g.length >= want.length && want.every((w, i) => Math.abs(g[i] - w) < 0.15);
    const plain = await gaps(0), lan = await gaps(0.8);
    check("CONNECT again after 2.0 s, upstream's", near(plain, [2.0]), plain);
    check("a radio behind a network: 2.8 s, then 3.6 s", near(lan, [2.8, 3.6]), lan);
  }

  for (const [extra, want] of [[0, 4], [1.5, 5.5]]) {
    const {e, sim} = lone({narrow: true, v2: true});
    if (extra) e.backend.ackExtraSec = narrow => (narrow ? extra : 0);
    e.sendStreamData(2, pseudo(200, 1), {fin: true, compressible: false});
    await e.tick();
    const t0 = sim.t;
    sim.t = t0 + want - 0.2; await e.tick();
    const early = e.inFlight.attempts;
    sim.t = t0 + want + 0.1; await e.tick();
    check(`500 Hz: the ACK is waited for ${want} s`, early === 1 && e.inFlight.attempts === 2, [early, e.inFlight.attempts]);
  }

  // ── DISCONNECT after the last bytes ──
  {
    const sim = new Sim(), a = sim.add("HB9AUR"), b = sim.add("HB9AK");
    await connectPair(sim, a, b);
    a.engine.sendStreamData(5, te.encode("FQ\r"), {compressible: false});
    a.engine.disconnect();
    check("disconnect: waits with 3 B queued", a.engine.state === "CONNECTED");
    await sim.run(40, () => a.engine.state === "IDLE" && b.engine.state === "IDLE");
    const seq = sim.log.map(r => r.ftype);
    check("disconnect: the bytes, their ACK, then DISCONNECT", td.decode(streamBytes(b, 5).bytes) === "FQ\r" && a.engine.state === "IDLE" && b.engine.state === "IDLE" && seq.indexOf("DATA") < seq.indexOf("SACK") && seq.indexOf("SACK") < seq.indexOf("DISCONNECT"), seq);
  }
  {
    const {e, sim} = lone();
    e.sendStreamData(2, pseudo(3000, 1), {}); e.disconnect();
    check("disconnect: at once with a file still going", e.state === "DISCONNECTING");
    const w = lone();
    w.sim.fate = () => "lost"; w.sim.add("NT7S");
    w.e.sendStreamData(5, te.encode("FQ\r")); w.e.disconnect();
    const t0 = w.sim.t;
    await w.sim.run(60, () => w.e.state === "IDLE");
    check("disconnect: gives up on a deaf peer within 15 s and a burst", w.e.state === "IDLE" && w.sim.t - t0 < 22, w.sim.t - t0);
    const h = lone();
    h.e.sendStreamData(5, te.encode("FQ\r")); h.e.disconnect(); h.e.setTxHold(true);
    await h.e.tick();
    check("disconnect: TX Hold does not stall it", h.e.state === "DISCONNECTING");
    void sim;
  }
  {
    // the time is up while the ACK of the last bytes is on its way (on the air 2026-12-30)
    const {e, sim} = lone({narrow: true, v2: true});
    e.sendStreamData(5, te.encode("FQ\r")); e.disconnect();
    sim.t = e.flushDeadline - 5; await e.tick();
    const seq = e.inFlight.seq;
    sim.t = Math.max(e.flushDeadline, sim.t) + 0.1; await e.tick();
    const waits = e.state === "CONNECTED";
    sackRx(e, seq, {recGear: "N1"}, "N1"); await e.tick();
    check("disconnect: time up, but not over the ACK awaited", waits && !e.inFlight && e.state !== "CONNECTED" && !sim.log.some((r, i) => r.ftype === "DATA" && i > 0), [waits, e.state]);
    const h = lone({narrow: true, v2: true});
    h.e.sendStreamData(5, te.encode("FQ\r")); h.e.disconnect();
    h.sim.t = h.e.flushDeadline - 5; await h.e.tick();
    h.sim.t = h.e.inFlight.lastTxTime + h.e.inFlight.retryTimeoutSec + 0.1; await h.e.tick();
    check("disconnect: no ACK in its time: DISCONNECT, no more tries", h.e.state !== "CONNECTED" && h.sim.log.filter(r => r.ftype === "DATA").length === 1, [h.e.state, h.sim.log.map(r => r.ftype)]);
  }
  {
    const {e} = lone({call: "HB9AUR"});
    e.setRegisteredCallsigns(["HB9AUR", "HB9AUR-10"]);
    e.state = "IDLE"; e.peerAddr = null; e.sessionId = 0; e.lastDisconnected = {peer: "NT7S", sid: 0x55AA, t: e.now()};
    frameRx(e, FT.SACK, 200, {dst: L.parseAddress("HB9AUR-10"), streamId: 0, meta: {ackSeq: 55, ok: false, nextRv: 1, subCount: 0, recGear: "G1"}}, "G1");
    const d = popCtl(e);
    check("a stale SACK: DISCONNECT again from the call that was dialled", d && d.frame.ftype === FT.DISCONNECT && L.formatAddress(d.frame.src) === "HB9AUR-10");
  }

  // ── #134: 500 Hz or 2.8 kHz ──
  {
    const {e, sim} = lone({narrow: true, originator: "remote"});
    frameRx(e, FT.DATA, 60, {payload: te.encode("wide")}, "G1");
    let acks = e.pendingControl.filter(c => c.frame.ftype === FT.CONN_ACK);
    check("a wide burst in our 500 Hz session: the CONN_ACK again, narrow", acks.length === 1 && Boolean(acks[0].frame.flags & L.FLAG.NARROW) && K.isNarrowGear(acks[0].gearId));
    e.pendingControl = []; frameRx(e, FT.DATA, 61, {payload: te.encode("wide")}, "G1");
    check("... at most every 10 s", !e.pendingControl.some(c => c.frame.ftype === FT.CONN_ACK));
    sim.t += 11; e.pendingControl = []; frameRx(e, FT.DATA, 62, {payload: te.encode("wide")}, "G1");
    check("... then once more", e.pendingControl.some(c => c.frame.ftype === FT.CONN_ACK));
  }
  {
    const {e} = lone();
    e.sendStreamData(2, pseudo(900, 1), {fin: true, compressible: false});
    await e.tick();
    const seq = e.inFlight.seq;
    frameRx(e, FT.DATA_BURST, 70, Object.assign({flags: L.makeFlags({narrow: true})}, burst3), "N1");
    check("a DATA_BURST with the narrow flag: over to 500 Hz, the wide burst packed again", e.narrowOnly && !e.inFlight && e.retrySubframes.reduce((n, s) => n + s.rawData.length, 0) === 900);
    sackRx(e, seq, {recGear: "N1"}, "N1");
    check("... whose late SACK still counts", e.streamTxUnackedBytes(2) === 0, e.streamTxUnackedBytes(2));
    const f = lone().e;
    frameRx(f, FT.DATA, 71, {flags: L.makeFlags({txEpoch: 1}), payload: te.encode("x")}, "G1");
    check("the same bit on DATA is the epoch: still wide", !f.narrowOnly);
    const g = lone().e;
    sackRx(g, 1, {recGear: "N1"}, "N1", {flags: L.makeFlags({narrow: true})});
    const n1 = g.narrowOnly;
    sackRx(g, 2, {recGear: "N2"}, "N1", {flags: L.makeFlags({narrow: true})});
    check("a SACK recommending N1 proves nothing, N2 does", !n1 && g.narrowOnly);
  }
  // Guessing 500 Hz after a lost CONN_ACK must not pull a wide peer down (both on this version)
  for (const snr of [4, 20]) {
    const sim = new Sim({snrDb: snr}), a = sim.add("OK1HRA"), b = sim.add("OK4DC"), d1 = pseudo(2000, 3), d2 = pseudo(2000, 5);
    sim.fate = rec => (rec.ftype === "CONN_ACK" ? "lost" : "ok");
    b.engine.on.stateChange = s => { if (s === "CONNECTED") { b.engine.acm.resetTo("N1"); b.engine.sendStreamData(5, d1, {fin: true, compressible: false}); } };
    a.engine.connect("OK4DC");
    await sim.run(120, () => a.engine.state === "CONNECTED");
    const guessed = a.engine.widthGuessed;
    a.engine.sendStreamData(2, d2, {fin: true, compressible: false}); sim.snrDb = 20;
    await sim.run(400, () => streamBytes(a, 5).fin && streamBytes(b, 2).fin);
    check(`width guess at ${snr} dB: settled at 2.8 kHz, both files whole`, guessed && !a.engine.narrowOnly && !b.engine.narrowOnly && eq(streamBytes(a, 5).bytes, d1) && eq(streamBytes(b, 2).bytes, d2),
      [guessed, a.engine.narrowOnly, b.engine.narrowOnly]);
  }
  for (const v2 of [true, false]) {
    const sim = new Sim({snrDb: 18}), a = sim.add("OK1HRA"), b = sim.add("OK4DC", {narrowOnly: true}), d1 = pseudo(2000, 3), d2 = pseudo(2000, 5);
    if (!v2) b.engine.linkFlags = () => K.FLAG_STREAM_ABORT_CAP;
    sim.fate = rec => (rec.ftype === "CONN_ACK" ? "lost" : "ok");
    b.engine.on.stateChange = s => { if (s === "CONNECTED") b.engine.sendStreamData(5, d1, {fin: true, compressible: false}); };
    a.engine.connect("OK4DC");
    await a.engine.tick();
    while (b.rx.length) b.engine.handleRx(b.rx.shift());
    await b.engine.tick(); await b.engine.tick();   // the CONN_ACK, its DATA right behind
    await sim.run(400, () => streamBytes(a, 5).fin);
    a.engine.sendStreamData(2, d2, {fin: true, compressible: false});
    await sim.run(400, () => streamBytes(b, 2).fin);
    check(`width guess towards a 500 Hz station (Phase B ${v2}): stays 500 Hz, both files whole`, a.engine.narrowOnly && eq(streamBytes(a, 5).bytes, d1) && eq(streamBytes(b, 2).bytes, d2),
      [a.engine.narrowOnly, sim.log.map(r => r.req.gearId).join(" ")]);
  }

  // ── datagrams with retries ──
  {
    const run = async (fate, o) => {
      const sim = new Sim(), a = sim.add("OK1HRA"), b = sim.add("NT7S");
      sim.fate = fate;
      const seq = a.engine.sendDatagram("NT7S", te.encode("RST 599"), Object.assign({gearId: "N1", ackReq: true, maxRetries: 2}, o));
      await sim.run(90, () => a.events.dgramAck.length > 0);
      return {sim, a, b, seq, tries: sim.log.filter(r => r.ftype === "DGRAM").map(r => r.req.rv).join()};
    };
    let r = await run(() => "ok");
    check("dgram: ACKed at the first try", r.tries === "0" && r.a.events.dgramAck[0].ok && !r.a.engine.pendingAckDgrams.size);
    r = await run(rec => (rec.ftype === "DGRAM" && !rec.req.rv ? "lost" : "ok"));
    check("dgram: lost, again as RV3, one ACK", r.tries === "0,3" && r.a.events.dgramAck.length === 1 && r.a.events.dgramAck[0].ok && r.b.events.dgramRx.length === 1, r.tries);
    let lost = 0;
    r = await run(rec => (rec.ftype === "SACK" && !lost++ ? "lost" : "ok"));
    check("dgram: the ACK lost: delivered once, ACKed robustly", r.tries === "0,3" && r.b.events.dgramRx.length === 1 && r.sim.log.filter(x => x.ftype === "SACK").map(x => x.req.gearId).join() === "N1,G0" && r.a.events.dgramAck[0].ok,
      r.sim.log.map(x => x.ftype + x.req.gearId));
    r = await run(() => "lost");
    await r.sim.run(30);
    check("dgram: no answer: three tries, one refusal", r.tries === "0,3,3" && r.a.events.dgramAck.length === 1 && r.a.events.dgramAck[0].ok === false && r.a.events.dgramAck[0].ackSeq === r.seq, r.tries);
    r = await run(() => "lost", {maxRetries: 0, rv: 1});
    check("dgram: no retries asked for, none made", r.tries === "1" && !r.a.events.dgramAck.length);
  }
  {
    const go = async after => {
      const sim = new Sim(), a = sim.add("OK1HRA"), e = a.engine;
      const seq = e.sendDatagram("NT7S", te.encode("x"), {gearId: "G1", ackReq: true, maxRetries: 2});
      await e.tick();
      after(e, seq, sim);
      await e.tick();
      return {ok: a.events.dgramAck.map(x => x.ok).join(), left: e.pendingAckDgrams.size + e.pendingDgrams.length, e, seq};
    };
    check("dgram: QSY calls the retry off", (r => r.ok === "false" && !r.left)(await go((e, s, sim) => { sim.dial += 200; })));
    check("dgram: a width change calls it off", (r => r.ok === "false" && !r.left)(await go(e => e.setNarrowOnly(true))));
    check("dgram: the operator calls it off", (r => r.ok === "false" && !r.left)(await go(e => e.cancelPendingDgrams())));
    check("dgram: by its number too", (r => r.ok === "false" && !r.left)(await go((e, s) => e.cancelPendingTx(s, "DGRAM"))));
    const third = (e, seq, from) => frameRx(e, FT.SACK, 5, {src: L.parseAddress(from), sessionId: 0, streamId: 0, meta: {ackSeq: seq, ok: true, nextRv: 0, subCount: 1, ackBitmap: 1, recGear: "G1"}}, "G1");
    check("dgram: another station's SACK is not the ACK", (r => r.ok === "" && r.left === 1)(await go((e, s) => third(e, s, "K1ABC"))));
    check("dgram: the same station on another SSID is", (r => r.ok === "true" && !r.left)(await go((e, s) => third(e, s, "NT7S-10"))));
    const sim = new Sim(), a = sim.add("OK1HRA"), e = a.engine;
    for (let i = 0; i < 17; i++) { e.sendDatagram("NT7S", te.encode("x"), {gearId: "G1", ackReq: true, maxRetries: 1, retryTimeoutSec: 60}); await e.tick(); }
    check("dgram: at most 16 wait, the oldest gives way", e.pendingAckDgrams.size === 16 && a.events.dgramAck.length === 1 && !a.events.dgramAck[0].ok);
    for (let s = 0; s < 300; s++) frameRx(e, FT.DGRAM, 1000 + s, {sessionId: 0, payload: te.encode("X")}, "G1");
    check("dgram: 256 remembered at most", e.rxDgramDedup.size === 256 && e.rxDgramDedup.has("NT7S|1299") && !e.rxDgramDedup.has("NT7S|1000"));
  }

  // ── transfers in a queue: resume, abort ──
  {
    const {e, st} = lone({caps: ["stream_abort"]}), d = pseudo(5000, 2);
    const resume = (off, extra) => frameRx(e, FT.STREAM_RESUME, 300 + off % 50, {meta: Object.assign({rx_offset: off}, extra)}, "G1");
    e.sendStreamTransfer(2, d, {fin: true, compressible: false}); e.sendStreamTransfer(2, d.slice(0, 700), {fin: true, compressible: false});
    await e.tick();
    resume(1000);
    const s = e.streams.get(2);
    check("resume inside the transfer: rewound here, the page not asked", !st.events.resume.length && s.txOffset === 1000 && eq(s.txBuf, d.slice(1000)) && s.pending.length === 1 && !e.inFlight);
    resume(9999);
    check("resume out of range: all given up, the peer told", st.events.abort.some(a => a.side === "tx" && a.by === "local") && e.streamTxUnackedBytes(2) === 0 && e.pendingControl.some(c => c.frame.meta.abort && c.frame.meta.side === "tx"));
    resume(120);
    check("resume of a transfer unknown here: the page's to answer", st.events.resume.length === 1 && st.events.resume[0].off === 120 && s.txOffset === 120);
  }
  {
    const sim = new Sim(), a = sim.add("OK1HRA"), b = sim.add("NT7S"), d = pseudo(9000, 2), d3 = pseudo(500, 8);
    await connectPair(sim, a, b);
    a.engine.sendStreamTransfer(2, d, {fin: true, compressible: false}); a.engine.sendStreamTransfer(2, d, {fin: true, compressible: false});
    await sim.run(6);
    a.engine.abortStream(2, "tx");
    check("abort: takes the queued files too", a.engine.streamTxUnackedBytes(2) === 0);
    await sim.run(20, () => a.engine.isTxIdle() && !a.engine.unackedAborts.length);
    b.events.streamData.length = 0;
    a.engine.sendStreamTransfer(2, d3, {fin: true, compressible: false});
    await sim.run(60, () => streamBytes(b, 2).fin);
    check("abort: the next file goes whole", eq(streamBytes(b, 2).bytes, d3) && a.events.txDone.length === 1, a.events.txDone);
  }

  // ── long links with losses, both ways, both widths ──
  for (const narrow of [false, true]) for (const seed of [11, 12, 13, 14, 15, 16]) {
    const sim = new Sim({snrDb: 14}), a = sim.add("OK1HRA", {narrowOnly: narrow, maxLinkTimeouts: 30}), b = sim.add("NT7S", {maxLinkTimeouts: 30});
    let x = seed;
    const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
    await connectPair(sim, a, b);
    sim.fate = () => { sim.snrDb = 4 + 18 * rnd(); return rnd() < 0.25 ? (rnd() < 0.5 ? "crc" : "lost") : "ok"; };
    const n = narrow ? 1500 : 6000, fa = [pseudo(n, seed), pseudo(n / 3, seed + 50), pseudo(n / 2, seed + 90)], fb = [pseudo(n, seed + 7), pseudo(n / 2, seed + 8)];
    for (const f of fa) a.engine.sendStreamTransfer(2, f, {fin: true, compressible: false});
    for (const f of fb) b.engine.sendStreamTransfer(2, f, {fin: true, compressible: false});
    const fins = st => streamBytes(st, 2).parts.filter(p => p.fin).length;
    await sim.run(6000, () => fins(b) === 3 && fins(a) === 2 && a.engine.isTxIdle() && b.engine.isTxIdle());
    const all = l => Uint8Array.from([].concat(...l.map(f => [...f])));
    check(`losses 25 %, ${narrow ? "500 Hz" : "2.8 kHz"}, seed ${seed}: 3 + 2 files whole and in order`, eq(streamBytes(b, 2).bytes, all(fa)) && eq(streamBytes(a, 2).bytes, all(fb)) &&
      a.events.txDone.length === 3 && b.events.txDone.length === 2, [a.engine.state, b.engine.state, streamBytes(b, 2).bytes.length, streamBytes(a, 2).bytes.length, a.events.txDone.length, b.events.txDone.length]);
  }

  console.log(`${pass}/${pass + fail} checks passed`);
  process.exit(fail ? 1 : 0);
})();
