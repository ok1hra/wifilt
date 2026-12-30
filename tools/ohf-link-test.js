#!/usr/bin/env node
// OHF link engine (data/ohf-link.js) scenarios: two or three engines over a
// simulated half-duplex channel on a virtual clock. The channel decides per
// burst whether it arrives clean, with a payload CRC failure (header OK, HARQ
// repair needed) or not at all; burst airtime comes from the real PHY geometry.
// No audio, no radio.
"use strict";
const path = require("path");
const L = require(path.join(__dirname, "../data/ohf-l2.js"));
const K = require(path.join(__dirname, "../data/ohf-link.js"));
const P = require(path.join(__dirname, "../data/ohf-phy.js"));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) pass++; else { fail++; console.log("FAIL " + name + (extra !== undefined ? " — " + JSON.stringify(extra) : "")); }
}
const te = new TextEncoder(), td = new TextDecoder(), fmtA = L.formatAddress;

const {Sim, joined, streamBytes, eq, pseudo, connectPair} = require(path.join(__dirname, "ohf-link-sim.js"));


(async () => {
  // ── ACM unit behaviour (acm.py) ──
  {
    const acm = new K.Acm({initialGear: "G4"});
    check("acm rec 15 dB", acm.recommendGearForSnr(15) === "G4");
    // v0.6.2: EVM margin 4.0 dB (9.0 dB at >= 0.15 ms delay spread or below 0.992 coherence), Doppler caps G2/G3 at >= 8 dB
    check("acm rec EVM-limited", acm.recommendGearForSnr(30, -14) === "G4");
    check("acm rec EVM-limited, multipath margin", acm.recommendGearForSnr(30, -14, 0.5) === "G5");
    check("acm rec Doppler cap", acm.recommendGearForSnr(30, null, 0, 0.4) === "G2" && acm.recommendGearForSnr(13, null, 0, 0.8) === "G2" && acm.recommendGearForSnr(30, null, 0, 0.8) === "G3" && acm.recommendGearForSnr(30, null, 0, 0.9) === "G3");
    acm.updateFromFeedback({acked: false});
    check("acm first failure drops 2 from G4", acm.currentGear.gearId === "G2");
    acm.updateFromFeedback({acked: false});
    check("acm second failure -> G1", acm.currentGear.gearId === "G1");
    acm.updateFromFeedback({acked: false});
    check("acm third failure -> G0", acm.currentGear.gearId === "G0");
    acm.updateFromFeedback({peerRecommendedGear: "G5", acked: true});
    check("acm one clean ack holds", acm.currentGear.gearId === "G0");
    acm.updateFromFeedback({peerRecommendedGear: "G5", acked: true});
    check("acm two clean acks step up (to the N1 bridge)", acm.currentGear.gearId === "N1");
    acm.updateFromFeedback({peerRecommendedGear: "G0", acked: true});
    check("acm obeys downshift at once", acm.currentGear.gearId === "G0");
    const n = new K.Acm({narrowOnly: true});
    check("narrow ladder starts N1", n.currentGear.gearId === "N1" && n.ladder.length === 4);
    check("narrow rec", K.recommendNarrowGearForSnr(12) === "N2");
  }
  // ── TX quality ──
  {
    const q = new K.TxQuality();
    check("txq ignores narrow", !q.record(-30, "N1", "X"));
    check("txq first clean confirms", q.record(-27, "G3", "NT7S") === true && q.status().state === "confirmed");
    check("txq confirms once", q.record(-28, "G3", "NT7S") === false);
  }

  // ── connect, chat, file, disconnect ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    const ok = await connectPair(sim, a, b);
    check("connect: both CONNECTED", ok, [a.engine.state, b.engine.state]);
    check("connect: same session id", a.engine.sessionId === b.engine.sessionId && a.engine.sessionId !== 0);
    check("connect: CONNECT then CONN_ACK", sim.log[0].ftype === "CONNECT" && sim.log[1].ftype === "CONN_ACK", sim.log.map(r => r.ftype));
    check("connect: CONNECT carries proto", sim.log[0].frame.meta.proto === "ohf2800-l2-v3.2");
    check("connect: CONN_ACK rec_gear at 20 dB (EVM -20)", sim.log[1].frame.meta.rec_gear === "G5", sim.log[1].frame.meta);
    check("connect: peer caps known", b.engine.peerCapabilities.includes("chat"));

    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("Ahoj Bryan, 73"), {urgent: true});
    await sim.run(20, () => streamBytes(b, L.STREAM.CHAT).bytes.length >= 14);
    check("chat delivered", td.decode(streamBytes(b, L.STREAM.CHAT).bytes) === "Ahoj Bryan, 73");
    b.engine.sendStreamData(L.STREAM.CHAT, te.encode("FB Dan"), {urgent: true});
    await sim.run(20, () => streamBytes(a, L.STREAM.CHAT).bytes.length >= 6);
    check("chat reply delivered", td.decode(streamBytes(a, L.STREAM.CHAT).bytes) === "FB Dan");

    const file = new Uint8Array(24000);
    file.set(pseudo(12000, 7), 0);
    file.set(te.encode("CQ DE OK1HRA OPEN HF ".repeat(600)).subarray(0, 12000), 12000);
    a.engine.sendStreamData(L.STREAM.FILE, file, {fin: true, urgent: false});
    const t0 = sim.t;
    await sim.run(400, () => streamBytes(b, L.STREAM.FILE).fin);
    const got = streamBytes(b, L.STREAM.FILE);
    check("file delivered exactly", eq(got.bytes, file), [got.bytes.length, file.length]);
    check("file FIN delivered", got.fin);
    const bursts = sim.log.filter(r => r.from === "OK1HRA" && r.ftype === "DATA_BURST");
    check("file used DATA_BURST aggregation", bursts.length > 0);
    check("file used zlib on text half", sim.log.some(r => r.ftype === "DATA_BURST" && r.frame.subframes.some(s => (s.flags & L.FLAG.COMP_MASK) === L.COMP.ZLIB)));
    check("ACM climbed above G2", ["G3", "G4", "G5"].includes(a.engine.acm.currentGear.gearId), a.engine.acm.currentGear.gearId);
    check("sender acked offset = file size", a.engine.getStatus().streamTxAcked[String(L.STREAM.FILE)] === file.length);
    console.log(`  24 kB file at 20 dB: ${(sim.t - t0).toFixed(1)} s on air, ${bursts.length} bursts, final gear ${a.engine.acm.currentGear.gearId}`);

    // second transfer on the same stream flips tx_epoch and starts at offset 0
    const file2 = te.encode("second file ".repeat(40));
    b.events.streamData.length = 0;
    a.engine.sendStreamData(L.STREAM.FILE, file2, {fin: true});
    await sim.run(60, () => streamBytes(b, L.STREAM.FILE).fin);
    check("second file on same stream", eq(streamBytes(b, L.STREAM.FILE).bytes, file2) && streamBytes(b, L.STREAM.FILE).parts[0].off === 0);

    // v0.6.1-beta.6 (#133): files put one behind another go each on its own epoch, whole and in order
    b.events.streamData.length = 0; a.events.txDone.length = 0;
    const ids = [file2, file, file2].map(f => a.engine.sendStreamTransfer(L.STREAM.FILE, f, {fin: true}).id);
    check("queued files: counted as not acknowledged yet", a.engine.streamTxUnackedBytes(L.STREAM.FILE) === 2 * file2.length + file.length, a.engine.streamTxUnackedBytes(L.STREAM.FILE));
    await sim.run(400, () => a.engine.streamTxUnackedBytes(L.STREAM.FILE) === 0);
    const cuts = [], all = streamBytes(b, L.STREAM.FILE);
    all.parts.reduce((n, p) => { if (p.off === 0) cuts.push(n); return n + p.chunk.length; }, 0);
    check("queued files: three whole files, each from offset 0", cuts.join() === [0, file2.length, file2.length + file.length].join() &&
      eq(all.bytes, Uint8Array.from([...file2, ...file, ...file2])) && all.parts.filter(p => p.fin).length === 3, [cuts, all.bytes.length]);
    check("queued files: each one's end is told once, in order", new Set(ids).size === 3 && a.events.txDone.map(d => d.id).join() === ids.join() &&
      a.events.txDone.map(d => d.bytes).join() === [file2.length, file.length, file2.length].join(), [ids, a.events.txDone]);
    check("queued files: idle after the last", a.engine.isTxIdle());

    a.engine.disconnect();
    await sim.run(30, () => a.engine.state === "IDLE" && b.engine.state === "IDLE");
    check("disconnect: both IDLE", a.engine.state === "IDLE" && b.engine.state === "IDLE", [a.engine.state, b.engine.state]);
    const disc = sim.log.find(r => r.ftype === "DISCONNECT");
    check("disconnect carries ID", disc && disc.frame.meta.id === "DE OK1HRA SK");
    check("peer sends ID at EOT", sim.log.some(r => r.from === "NT7S" && r.ftype === "ID_FRAME" && r.frame.meta.id === "DE NT7S 73"));
    check("peer disconnect reason", b.engine.lastDisconnectReason === "peer_disconnect");
  }

  // ── IR-HARQ: payload CRC failure -> NACK -> next RV ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    let failed = 0;
    sim.fate = (rec) => (rec.ftype === "DATA" && rec.from === "OK1HRA" && failed++ < 2 ? "crc" : "ok");
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("HARQ test message"), {urgent: true});
    await sim.run(40, () => streamBytes(b, L.STREAM.CHAT).bytes.length > 0);
    check("harq: delivered after repairs", td.decode(streamBytes(b, L.STREAM.CHAT).bytes) === "HARQ test message");
    const rvs = sim.log.filter(r => r.ftype === "DATA").map(r => r.req.rv);
    check("harq: RV0 -> RV1 -> RV2", JSON.stringify(rvs) === "[0,1,2]", rvs);
    const nacks = sim.log.filter(r => r.ftype === "SACK" && !r.frame.meta.ok);
    check("harq: two NACKs with next_rv", nacks.length === 2 && nacks[0].frame.meta.nextRv === 1 && nacks[1].frame.meta.nextRv === 2, nacks.map(n => n.frame.meta));
    check("harq: repair counters", a.engine.harqRepairsTx === 2 && b.engine.harqRepairsRx === 1, [a.engine.harqRepairsTx, b.engine.harqRepairsRx]);
  }

  // ── lost bursts / lost SACK: timeout -> self-decodable RV3, ACM downshift ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    let lost = 0;
    sim.fate = (rec) => (rec.ftype === "SACK" && lost++ < 1 ? "lost" : "ok");
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("lost sack"), {urgent: true});
    await sim.run(40, () => a.engine.inFlight == null && a.engine.isTxIdle());
    const data = sim.log.filter(r => r.ftype === "DATA");
    check("lost SACK: retry is RV3 (self-decodable)", data.length === 2 && data[1].req.rv === 3, data.map(r => r.req.rv));
    check("lost SACK: delivered once", streamBytes(b, L.STREAM.CHAT).parts.length === 1);
    check("lost SACK: duplicate re-ACKed", sim.log.filter(r => r.ftype === "SACK" && r.frame.meta.ok).length === 2);
  }
  {
    const sim = new Sim({snrDb: 25});
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    const g0 = a.engine.acm.currentGear.gearId;
    let n = 0;
    sim.fate = (rec) => (rec.from === "OK1HRA" && rec.ftype === "DATA" && n++ < 5 ? "lost" : "ok");
    a.engine.sendStreamData(L.STREAM.CHAT, pseudo(400, 3), {urgent: true});
    await sim.run(120, () => streamBytes(b, L.STREAM.CHAT).bytes.length >= 400);
    check("fade: delivered after 5 lost attempts", eq(streamBytes(b, L.STREAM.CHAT).bytes, pseudo(400, 3)));
    const firstAfter = sim.log.filter(r => r.ftype === "DATA")[5];
    check("fade: ACM stepped down and re-chunked", firstAfter && K.ALL_GEARS[firstAfter.req.gearId].netBps < K.ALL_GEARS[g0].netBps, [g0, firstAfter && firstAfter.req.gearId]);
    check("fade: still connected", a.engine.state === "CONNECTED");
  }

  // ── partial DATA_BURST salvage -> selective SACK ──
  {
    const sim = new Sim({snrDb: 18});
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    let done = false;
    sim.fate = (rec) => {
      if (done || rec.ftype !== "DATA_BURST") return "ok";
      done = true;
      const raw = rec.req.wire.slice();
      raw[raw.length - 3] ^= 0x5A;   // inside the last subframe
      return {raw};
    };
    const data = pseudo(3000, 11);
    a.engine.sendStreamData(L.STREAM.FILE, data, {fin: true});
    await sim.run(200, () => streamBytes(b, L.STREAM.FILE).fin);
    check("partial burst: file intact", eq(streamBytes(b, L.STREAM.FILE).bytes, data));
    const sacks = sim.log.filter(r => r.ftype === "SACK" && r.from === "NT7S");
    const partial = sacks.find(r => !r.frame.meta.ok && r.frame.meta.ackBitmap);
    check("partial burst: selective SACK sent", Boolean(partial), sacks.map(s => s.frame.meta));
    if (partial) {
      const burst = sim.log.find(r => r.ftype === "DATA_BURST");
      const nsub = burst.frame.subframes.length;
      check("partial burst: bitmap misses only the last", partial.frame.meta.ackBitmap === (1 << (nsub - 1)) - 1 && partial.frame.meta.subCount === nsub, [partial.frame.meta, nsub]);
      const after = sim.log.slice(sim.log.indexOf(partial) + 1).find(r => r.from === "OK1HRA" && (r.ftype === "DATA" || r.ftype === "DATA_BURST"));
      const lastSub = burst.frame.subframes[nsub - 1];
      const retryOff = after.ftype === "DATA" ? after.frame.streamOffset : after.frame.subframes[0].streamOffset;
      check("partial burst: retry starts at the missing subframe", retryOff === lastSub.streamOffset, [retryOff, lastSub.streamOffset]);
    }
  }

  // ── STREAM_RESUME ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    b.engine.requestStreamResume(L.STREAM.FILE, 5000);
    await sim.run(20, () => a.events.resume.length > 0);
    check("resume: request reaches sender", a.events.resume.length === 1 && a.events.resume[0].off === 5000);
    check("resume: sender offsets moved", a.engine.streams.get(L.STREAM.FILE).txOffset === 5000);
    a.engine.sendStreamData(L.STREAM.FILE, te.encode("rest of the file"), {fin: true});
    await sim.run(40, () => streamBytes(b, L.STREAM.FILE).fin);
    const parts = streamBytes(b, L.STREAM.FILE).parts;
    check("resume: data continues at 5000", parts.length && parts[0].off === 5000 && td.decode(parts[0].chunk) === "rest of the file", parts.map(p => p.off));
  }

  // ── v0.5.3: file transfer abort (upstream PR #81, test_m3_review_hardening.py) ──
  {
    const F = require(path.join(__dirname, "../data/ohf-files.js"));
    const addr = c => L.parseAddress(c);
    // a burst from K5PO as the receiver would hand it over
    const rxOf = (frame, from) => ({type: "burst", detected: true, headerOk: true, payloadOk: true, carrierHz: 1500, cfoHz: 0, snrDb: 20, evmDb: -20,
      humHz: 0, delaySpreadMs: 0.4, dopplerCoherence: 0.99, rv: 0, harqCombined: false, harqRvCount: 1,
      header: {gearId: "G4", narrow: false, callsign: from || "K5PO", seqNum: frame.seq, rv: 0, isBeacon: false}, payload: L.packFrame(frame)});
    const k5po = (ftype, seq, o) => Object.assign({ftype, src: addr("K5PO"), dst: addr("NT7S"), seq, sessionId: 0x4242, streamId: 2, flags: 0}, o || {});
    const abortFrame = (seq, side, epoch) => k5po(L.FT.STREAM_RESUME, seq, {meta: {rx_offset: 0, abort: true, side, epoch}});
    const ctlOf = e => e.pendingControl.map(p => p.frame);
    const lone = () => {
      const sim = new Sim(), st = sim.add("NT7S", {}), e = st.engine;
      e.state = "CONNECTED"; e.peerAddr = addr("K5PO"); e.sessionId = 0x4242; e.peerCapabilities = [K.CAP_STREAM_ABORT];
      st.aborts = []; e.on.streamAbort = (sid, side, by) => st.aborts.push([sid, side, by]);
      return st;
    };

    // the capability rides on a CONNECT / CONN_ACK header bit, never a caps string
    {
      const sim = new Sim();
      const a = sim.add("OK1HRA"), b = sim.add("NT7S");
      await connectPair(sim, a, b);
      const con = sim.log.find(r => r.ftype === "CONNECT"), ack = sim.log.find(r => r.ftype === "CONN_ACK");
      check("abort: CONNECT and CONN_ACK carry the abort bit, no caps string", (con.frame.flags & K.FLAG_STREAM_ABORT_CAP) && (ack.frame.flags & K.FLAG_STREAM_ABORT_CAP) &&
        !con.frame.meta.caps.includes(K.CAP_STREAM_ABORT));
      check("abort: both know the peer can", a.engine.peerCanAbort() && b.engine.peerCanAbort());
    }
    // 1. the cap gate, the epoch in the frame, a mixed DATA_BURST stripped (PR #81)
    {
      const st = lone(), e = st.engine;
      e.peerCapabilities = ["chat", "file", "qso"];
      let threw = false;
      try { e.abortStream(2, "tx"); } catch (err) { threw = /older version/.test(err.message); }
      check("abort: refused towards an older peer, nothing queued", threw && !e.pendingControl.length);
      e.peerCapabilities.push(K.CAP_STREAM_ABORT);
      const sub = (sid, off) => ({streamId: sid, streamOffset: off, rawData: new Uint8Array(8).fill(sid), wasFin: false, urgent: sid === 1, epoch: 0});
      const burst = {ftype: L.FT.DATA_BURST, src: addr("NT7S"), dst: addr("K5PO"), seq: 9, streamId: 1, sessionId: 0x4242, flags: 0,
        subframes: [{streamId: 1, flags: 0, streamOffset: 0, payload: new Uint8Array(8).fill(1)}, {streamId: 2, flags: 0, streamOffset: 4096, payload: new Uint8Array(8).fill(2)}]};
      e.setInFlight(burst, "G4", {subframes: [sub(1, 0), sub(2, 4096)]});
      e.retrySubframes = [sub(2, 8192), sub(1, 8)];
      check("abort: tx with data in flight says so", e.abortStream(2, "tx") === true);
      check("abort: the burst with the file's data never goes again, the chat's subframes kept", e.inFlight === null &&
        JSON.stringify(e.retrySubframes.map(sf => [sf.streamId, sf.streamOffset])) === "[[1,0],[1,8]]", e.retrySubframes.map(sf => [sf.streamId, sf.streamOffset]));
      const c = ctlOf(e).pop();
      check("abort: STREAM_RESUME {abort, side tx} with the next epoch", c.ftype === L.FT.STREAM_RESUME && c.meta.abort === true && c.meta.side === "tx" &&
        c.meta.epoch === (e.streams.get(2).txEpoch & 1), c.meta);
      const s2 = e.streams.get(2);
      s2.rxEpoch = 1; s2.rxClosed = false; s2.rxOffset = 4096;
      check("abort: rx says it had something", e.abortStream(2, "rx") === true);
      check("abort: rx closed on the aborted epoch, the peer told the next one", s2.rxClosed && s2.rxEpoch === 1 && ctlOf(e).pop().meta.epoch === 0);
    }
    // no double flip; an rx abort leaves our own sending alone; the chat stream stays urgent
    {
      const st = lone(), e = st.engine;
      const s2 = e.openStream(2, {name: "file", compressible: false, urgent: false});
      s2.txOffset = 512; s2.txAckedOffset = 0; s2.txClosed = true; s2.txEpoch = 0;
      e.setInFlight({ftype: L.FT.DATA, src: addr("NT7S"), dst: addr("K5PO"), seq: 10, streamId: 2, sessionId: 0x4242, flags: 0, streamOffset: 0, payload: new Uint8Array(64)}, "G4");
      e.openStream(1, {name: "chat", compressible: true, urgent: true});
      check("abort: tx flips the epoch once (0 -> 1), the stream's flags kept", e.abortStream(2, "tx") === true && s2.txEpoch === 1 && s2.compressible === false &&
        ctlOf(e).pop().meta.epoch === 1, [s2.txEpoch, s2.compressible]);
      s2.txOffset = 256; s2.txClosed = true; s2.txEpoch = 1; s2.rxEpoch = 0; s2.rxOffset = 1024; s2.rxClosed = false;
      e.pendingControl = [];
      e.abortStream(2, "rx");
      check("abort: rx leaves our sending as it was", s2.txOffset === 256 && s2.txClosed && s2.txEpoch === 1 && s2.rxClosed && s2.rxAborted && s2.rxEpoch === 0);
      e.abortStream(1, "tx");
      check("abort: the chat stream stays urgent", e.streams.get(1).urgent === true);
      // the first abort lost: the peer goes on sending on the aborted epoch -> the abort again, no SACK
      e.pendingControl = [];
      e.handleRx(rxOf(k5po(L.FT.DATA, 42, {streamOffset: 1024, payload: new Uint8Array(48).fill(0xbb)})));
      const cc = ctlOf(e);
      check("abort: DATA on the aborted epoch answered by the rx abort again (no SACK)", cc.length === 1 && cc[0].ftype === L.FT.STREAM_RESUME &&
        cc[0].meta.abort === true && cc[0].meta.side === "rx" && cc[0].meta.epoch === 1, cc.map(f => [L.FT_NAME[f.ftype], f.meta]));
    }
    // rx_aborted cleared by a session reset and by FIN; duplicates ignored; lost aborts re-sent (4c5287a)
    {
      const st = lone(), e = st.engine;
      e.openStream(2).rxOffset = 512;
      e.abortStream(2, "rx");
      check("abort: rx marks the stream aborted", e.streams.get(2).rxAborted);
      e.resetSessionState();
      check("abort: a session reset clears it and the retries", !e.streams.get(2).rxAborted && !e.unackedAborts.length);
      e.streams.get(2).rxAborted = true; e.pendingControl = [];
      e.state = "CONNECTED"; e.peerAddr = addr("K5PO"); e.sessionId = 0x4242; e.peerCapabilities = [K.CAP_STREAM_ABORT];
      e.handleRx(rxOf(k5po(L.FT.DATA, 300, {flags: L.makeFlags({fin: true}), payload: te.encode("whole file")})));
      check("abort: FIN clears a stale aborted flag", e.streams.get(2).rxClosed && !e.streams.get(2).rxAborted);
      e.pendingControl = [];
      e.handleRx(rxOf(k5po(L.FT.DATA, 301, {flags: L.makeFlags({fin: true}), payload: te.encode("whole file")})));
      check("abort: a completed file is never answered with an abort", !ctlOf(e).some(f => f.ftype === L.FT.STREAM_RESUME));
      // the peer's rx abort applied once; its re-send (our SACK lost) leaves the next file alone
      e.streams.get(2).txBuf = te.encode("aborted");
      st.aborts.length = 0;
      e.handleRx(rxOf(abortFrame(310, "rx", 1)));
      check("abort: the peer's rx abort applied", st.aborts.length === 1 && st.aborts[0][1] === "tx" && st.aborts[0][2] === "peer" && !e.streams.get(2).txBuf.length);
      e.streams.get(2).txClosed = true; e.streams.get(2).txBuf = te.encode("next file"); e.pendingControl = [];
      e.handleRx(rxOf(abortFrame(310, "rx", 1)));
      check("abort: its re-send keeps the next file, is SACKed, not reported again", e.streams.get(2).txBuf.length === 9 &&
        ctlOf(e).some(f => f.ftype === L.FT.SACK) && st.aborts.length === 1);
      // a tx abort whose next epoch we already receive on: nothing reset, no callback
      st.aborts.length = 0;
      Object.assign(e.streams.get(2), {rxClosed: false, rxAborted: false, rxEpoch: 1, rxOffset: 2048});
      e.handleRx(rxOf(abortFrame(311, "tx", 1)));
      check("abort: a stale tx abort never wipes the next file being received", e.streams.get(2).rxOffset === 2048 && !e.streams.get(2).rxClosed && !st.aborts.length);
      // the rx abort re-emitted under its own seq; data on the new epoch ends its retries
      e.abortStream(2, "rx");
      const rxSeq = e.unackedAborts.find(u => u.frame.streamId === 2 && u.frame.meta.side === "rx").seq;
      e.pendingControl = [];
      e.handleRx(rxOf(k5po(L.FT.DATA, 314, {flags: L.makeFlags({txEpoch: 1}), payload: te.encode("late burst")})));
      const re = ctlOf(e).find(f => f.ftype === L.FT.STREAM_RESUME);
      check("abort: the re-emitted rx abort keeps its seq", re && re.seq === rxSeq);
      e.handleRx(rxOf(k5po(L.FT.DATA, 315, {flags: L.makeFlags({txEpoch: 0}), payload: te.encode("next epoch")})));
      check("abort: data on the new epoch ends the rx abort's retries", !e.unackedAborts.length);
      // our tx abort re-sent until SACKed; a stale rx abort meanwhile re-sends ours instead of wiping
      e.abortStream(2, "tx");
      const seq = e.unackedAborts[e.unackedAborts.length - 1].seq;
      e.pendingControl = [];
      e.streams.get(2).txBuf = te.encode("queued after abort");
      e.serviceAbortRetries(1000.0); e.serviceAbortRetries(1009.0);
      check("abort: a lost abort is re-sent", ctlOf(e).some(f => f.seq === seq));
      e.pendingControl = [];
      const nextTx = e.streams.get(2).txEpoch & 1;
      e.handleRx(rxOf(abortFrame(312, "rx", nextTx ^ 1)));
      check("abort: a stale rx abort keeps the queued file, ours goes again at once", e.streams.get(2).txBuf.length === 18 && ctlOf(e).some(f => f.seq === seq));
      e.handleRx(rxOf(k5po(L.FT.SACK, 313, {streamId: 0, meta: {ackSeq: seq, ok: true}})));
      check("abort: the SACK ends the retries", !e.unackedAborts.length);
      e.streams.get(2).txBuf = new Uint8Array(0); e.streams.get(2).txClosed = false;
      const before = e.streams.get(2).txEpoch & 1;
      e.abortStream(2, "tx");
      check("abort: a repeat abort with nothing sent keeps the epoch", (e.streams.get(2).txEpoch & 1) === before && e.unackedAborts[e.unackedAborts.length - 1].frame.meta.epoch === before);
      // retries give up after MAX_ABORT_RETRIES
      e.pendingControl = [];
      for (let k = 0; k < 12; k++) { e.serviceAbortRetries(2000 + 10 * k); e.pendingControl = []; }
      check("abort: retries end after three re-sends", !e.unackedAborts.length);
    }
    // v0.6.1-beta.3: a Compact Narrow Short-SACK two other stations exchanged is logged, never taken as
    // an L2 frame or an answer to us; a Phase B rec gear is a valid one (the wide ladder has none: held)
    {
      const st = lone(), e = st.engine, before = e.framesRx;
      e.pendingControl = [];
      const ss = {sessionId: 0x4242, ackSeq: 19, ok: true, nextRv: 0, subCount: 5, ackBitmap: 0, recGear: "N1H", snrDb: 11.5, evmDb: -14, robust: false};
      e.handleRx({type: "burst", detected: true, headerOk: true, payloadOk: true, carrierHz: 1150, cfoHz: 0, snrDb: 9, evmDb: -15, humHz: 0, delaySpreadMs: 0,
        dopplerCoherence: 0.99, rv: 0, harqCombined: false, harqRvCount: 1, payload: new Uint8Array(0), shortSack: ss,
        header: {gearId: "N0", narrow: true, callsign: "", seqNum: 19, rv: 0, payloadLen: 12, nPayloadBlocks: 8, isBeacon: false}});
      check("short-sack: overheard, logged, nothing answered", e.framesRx === before && !e.pendingControl.length && st.events.trace.some(m => /SHORT_SACK overheard/.test(m)),
        st.events.trace.slice(-2));
      e.handleRx(rxOf(k5po(L.FT.SACK, 400, {streamId: 0, flags: L.makeFlags({narrow: true}), meta: {ackSeq: 1, ok: true, recGear: "N2H"}})));
      check("short-sack: a Phase B rec gear of our session proves 500 Hz (#134)", !st.events.trace.some(m => /unparseable/.test(m)) && e.narrowOnly && e.acm.narrowOnly && e.peerNarrowV2 &&
        e.controlGear === "N1", st.events.trace.slice(-2));
    }
    // v0.6.0-beta.3 (#93, test_abort_retries_defer_while_in_flight_is_active_pr93): no abort re-send
    // while a frame is in flight, on schedule again once it clears
    {
      const st = lone(), e = st.engine;
      e.ackTimeoutSec = 4.0;
      e.streams.get(2) || e.openStream(2);
      e.streams.get(2).txBuf = te.encode("payload");
      e.abortStream(2, "tx");
      const seq = e.unackedAborts[e.unackedAborts.length - 1].seq;
      e.pendingControl = [];
      e.setInFlight({ftype: L.FT.DATA, src: addr("NT7S"), dst: addr("K5PO"), seq: 20975, sessionId: 0x4242, streamId: 2, flags: 0, payload: te.encode("x")}, "N1");
      e.serviceAbortRetries(1000.0); e.serviceAbortRetries(1020.0);
      check("v0.6 abort: no re-send while a frame is in flight", !e.pendingControl.length && e.unackedAborts[0].retries === 0);
      e.inFlight = null;
      e.serviceAbortRetries(1020.0); e.serviceAbortRetries(1029.0);
      check("v0.6 abort: re-sent on schedule once it clears", e.pendingControl.some(p => p.frame.seq === seq) && e.unackedAborts[0].retries === 1);
    }
    // v0.6.0-beta.4 (#100, test_file_rx_sanitizes_windows_paths_like_rust_pr100)
    {
      const cases = {"qsl_card.png": "qsl_card.png", "/tmp/dir/sub/qsl_card.png": "qsl_card.png",
        "C:\\Users\\op\\workspace\\artifacts\\qsl\\k5po_qsl.png": "k5po_qsl.png", "workspace\\artifacts\\qsl\\k5po_qsl.png": "k5po_qsl.png",
        "..\\secret.txt": "secret.txt", "C:foo.txt": "foo.txt", "C:..": "received_file.bin", "C:\\": "received_file.bin", "C:": "received_file.bin",
        "..": "received_file.bin", ".": "received_file.bin", "///": "received_file.bin", "": "received_file.bin"};
      const bad = Object.entries(cases).filter(([raw, want]) => F.baseName(raw) !== want).map(([raw, want]) => `${raw} -> ${F.baseName(raw)} (${want})`);
      check("v0.6 files: peer file names cut to a bare name as upstream", !bad.length, bad.join("; "));
      const evs = [], rx = new F.Receiver(ev => evs.push(ev));
      const done = rx.feed(0, F.pack("C:\\Users\\op\\qsl\\k5po_qsl.png", te.encode("QSL".repeat(100))).bytes, true, {peer: "K5PO"});
      check("v0.6 files: a Windows path arrives under its bare name", done && done.name === "k5po_qsl.png" && evs.some(e => e.phase === "start" && e.name === "k5po_qsl.png"),
        done && done.name);
    }
    // the receiver: abort() drops the half file and says so; a new file at offset 0 replaces one
    {
      const evs = [];
      const rx = new F.Receiver(ev => evs.push(ev));
      check("files: abort with nothing going is null", rx.abort("none", "K5PO") === null);
      const p1 = F.pack("abort_me.bin", new Uint8Array(2048).fill(0x58)).bytes;
      rx.feed(0, p1.subarray(0, p1.length >> 1), false, {peer: "K5PO"});
      const ab = rx.abort("aborted here", "K5PO");
      check("files: abort() -> aborted, its name and how far", ab && ab.phase === "aborted" && ab.name === "abort_me.bin" && ab.size === 2048 && ab.received > 0 && rx.len === 0, ab);
      check("files: a second abort is null", rx.abort("twice", "K5PO") === null);
      const p2 = F.pack("clean.txt", te.encode("ok after abort")).bytes;
      const done = rx.feed(0, p2, true, {peer: "K5PO"});
      check("files: the next file whole after an abort", done && done.shaOk && done.complete);
      evs.length = 0;
      rx.feed(0, p1.subarray(0, p1.length >> 1), false, {peer: "K5PO"});
      const done2 = rx.feed(0, F.pack("replacement.txt", te.encode("new file")).bytes, true, {peer: "K5PO"});
      check("files: a new file at offset 0 aborts the half one, then completes", done2 && done2.shaOk &&
        evs.some(ev => ev.phase === "aborted" && ev.name === "abort_me.bin" && /Replaced/.test(ev.reason)));
    }
    // two stations: abort before any data, a double abort, an abort half way — the next file always whole
    {
      const sim = new Sim();
      const a = sim.add("NT7S-1"), b = sim.add("K5PO");
      const inbox = [], bEvents = [], peerAborts = [];
      const rx = new F.Receiver(ev => { bEvents.push(ev); if (ev.phase === "complete") inbox.push(ev); });
      b.engine.on.streamData = (sid, off, chunk, fin) => { if (sid === L.STREAM.FILE) rx.feed(off, chunk, fin, {peer: "NT7S-1"}); };
      // as the page does: an rx abort (ours or the peer's) drops the half file
      b.engine.on.streamAbort = (sid, side, by) => {
        if (sid !== L.STREAM.FILE) return;
        if (by === "peer") peerAborts.push(side);
        if (side === "rx") rx.abort(by === "peer" ? "aborted by NT7S-1" : "aborted here", "NT7S-1");
      };
      await connectPair(sim, a, b);
      const send = (name, body) => a.engine.sendStreamData(L.STREAM.FILE, F.pack(name, body).bytes, {fin: true, compressible: false});
      const got = name => inbox.find(ev => ev.name === name);
      send("one.txt", te.encode("first file"));
      await sim.run(60, () => got("one.txt"));
      await sim.run(30, () => a.engine.isTxIdle());
      check("abort sim: the first file", got("one.txt") && got("one.txt").shaOk);
      // (a) queued on the next epoch and aborted before a byte leaves
      a.engine.setTxHold(true);
      send("two.txt", new Uint8Array(3000).fill(0x22));
      a.engine.abortStream(L.STREAM.FILE, "tx");
      a.engine.setTxHold(false);
      await sim.run(30, () => peerAborts.length >= 1);
      send("three.txt", te.encode("third file after an abort before any data"));
      await sim.run(60, () => got("three.txt"));
      check("abort sim: the file after an abort before any data arrives whole", got("three.txt") && got("three.txt").shaOk && !got("two.txt"), [peerAborts, inbox.map(ev => ev.name)]);
      await sim.run(30, () => a.engine.isTxIdle());
      // (b) two aborts in a row with nothing queued
      a.engine.abortStream(L.STREAM.FILE, "tx");
      a.engine.abortStream(L.STREAM.FILE, "tx");
      await sim.run(30, () => peerAborts.length >= 3);
      await sim.run(60, () => !a.engine.unackedAborts.length);
      check("abort sim: the aborts are SACKed", !a.engine.unackedAborts.length, a.engine.unackedAborts.length);
      send("four.txt", te.encode("fourth file after a double abort"));
      await sim.run(60, () => got("four.txt"));
      check("abort sim: the file after a double abort arrives whole", got("four.txt") && got("four.txt").shaOk);
      // (c) the receiver stops a long file half way; the sender's next one arrives whole
      bEvents.length = 0;
      send("big.bin", pseudo(40000, 3));
      await sim.run(200, () => bEvents.some(ev => ev.phase === "progress" && ev.name === "big.bin" && ev.received > 2000));
      const aAborts = [];
      a.engine.on.streamAbort = (sid, side, by) => aAborts.push([sid, side, by]);
      b.engine.abortStream(L.STREAM.FILE, "rx");
      await sim.run(60, () => aAborts.length > 0);
      check("abort sim: the receiver's stop reaches the sender (its tx side, by the peer)", aAborts.length && aAborts[0][1] === "tx" && aAborts[0][2] === "peer", aAborts);
      check("abort sim: the half file reported aborted, never completed", bEvents.some(ev => ev.phase === "aborted" && ev.name === "big.bin") && !got("big.bin"));
      await sim.run(60, () => a.engine.isTxIdle() && !a.engine.unackedAborts.length && !b.engine.unackedAborts.length);
      send("five.txt", te.encode("fifth file after the receiver stopped one"));
      await sim.run(120, () => got("five.txt"));
      check("abort sim: the file after the receiver's stop arrives whole", got("five.txt") && got("five.txt").shaOk && a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED",
        [inbox.map(ev => ev.name), a.engine.state, b.engine.state]);
    }
  }

  // ── CONN_BUSY for a third caller ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S"), c = sim.add("DL1ABC");
    await connectPair(sim, a, b);
    c.engine.connect("NT7S");
    await sim.run(40, () => c.engine.state === "IDLE");
    check("busy: third caller back to IDLE", c.engine.state === "IDLE" && c.engine.lastDisconnectReason === "busy", [c.engine.state, c.engine.lastDisconnectReason]);
    const busy = sim.log.find(r => r.ftype === "CONN_BUSY");
    check("busy: CONN_BUSY names the peer", busy && busy.frame.meta.peer === "OK1HRA");
    check("busy: session kept", a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED" && b.engine.peerAddr.callsign === "OK1HRA");
  }

  // ── dead peer watchdog ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    sim.offAir.add("NT7S");
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("anyone?"), {urgent: true});
    await sim.run(600, () => a.engine.state === "IDLE");
    check("watchdog: IDLE after dead peer", a.engine.state === "IDLE" && a.engine.lastDisconnectReason === "timeout", [a.engine.state, a.engine.lastDisconnectReason]);
    const last = sim.log.filter(r => r.from === "OK1HRA" && r.ftype === "DATA").pop();
    check("watchdog: last tries at survival gear G0", last && last.req.gearId === "G0", last && last.req.gearId);
  }
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA");
    sim.add("NT7S");
    sim.offAir.add("NT7S");
    a.engine.connect("NT7S");
    await sim.run(400, () => a.engine.state === "IDLE");
    const cons = sim.log.filter(r => r.ftype === "CONNECT");
    check("connect timeout: IDLE", a.engine.state === "IDLE");
    check("connect timeout: last CONNECT at G0", cons.length === 15 && cons[cons.length - 1].req.gearId === "G0", [cons.length, cons.map(r => r.req.gearId).join(",")]);
  }

  // ── DGRAM: 1-shot ACK, dedup, monitor ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S"), c = sim.add("DL1ABC");
    const seq = a.engine.sendDatagram("NT7S", te.encode("QSO? 599"), {streamId: L.STREAM.QSO, ackReq: true});
    await sim.run(20, () => a.events.dgramAck.length > 0);
    check("dgram: delivered", b.events.dgramRx.length === 1 && td.decode(b.events.dgramRx[0].payload) === "QSO? 599" && b.events.dgramRx[0].ackReq);
    check("dgram: 1-shot ACK", a.events.dgramAck.length === 1 && a.events.dgramAck[0].ackSeq === seq && a.events.dgramAck[0].ok);
    check("dgram: third station ignores (no monitor)", c.events.dgramRx.length === 0);
    a.engine.sendDatagram("NT7S", te.encode("QSO? 599"), {streamId: L.STREAM.QSO, seq, rv: 3});
    await sim.run(10);
    check("dgram: repeat with same seq deduped", b.events.dgramRx.length === 1);
    c.engine.setMonitorDgrams(true);
    a.engine.sendDatagram("CQ", te.encode("CQ CQ"), {streamId: L.STREAM.CHAT});
    a.engine.sendDatagram("NT7S", te.encode("for Bryan"), {streamId: L.STREAM.CHAT});
    await sim.run(20);
    check("dgram: broadcast heard by all", b.events.dgramRx.some(e => e.broadcast) && c.events.dgramRx.some(e => e.broadcast));
    check("dgram: monitor sees others' traffic", c.events.dgramRx.some(e => !e.addressedToUs && !e.broadcast));
    const dg = sim.log.find(r => r.ftype === "DGRAM");
    check("dgram: EOT_ID flag", (dg.frame.flags & L.FLAG.EOT_ID) !== 0);
    check("heard list", b.engine.getHeard().some(h => h.callsign === "OK1HRA" && h.snrDb === 20));
  }

  // ── beacons ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    a.engine.configureBeacon({intervalSec: 60, grid: "JO70fd", pwrDbm: 40, caps: 0x01 | 0x40});
    await sim.run(150);
    check("beacon: periodic beacons sent", b.events.beaconRx.length >= 2 && b.events.beaconRx.length <= 3, b.events.beaconRx.length);
    const e = b.events.beaconRx[0];
    check("beacon: grid/pwr/caps", e && e.txGrid === "JO70fd" && e.txPwrDbm === 40 && e.capsNames.join() === "QRP,WIDE", e);
    check("beacon: heard keeps grid", b.engine.getHeard()[0].grid === "JO70fd");
    a.engine.configureBeacon({intervalSec: 0});
    const n = b.events.beaconRx.length;
    a.engine.sendBeaconNow({grid: "JO70"});
    await sim.run(10);
    check("beacon: send now", b.events.beaconRx.length === n + 1 && b.events.beaconRx[n].txGrid === "JO70");
  }

  // ── listen before talk, expiry, override, TX hold ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA", {txExpireSec: 20});
    const b = sim.add("NT7S");
    sim.busy.add("OK1HRA");
    a.engine.sendDatagram("NT7S", te.encode("waiting"), {streamId: L.STREAM.CHAT});
    await sim.run(10);
    check("lbt: held while busy", b.events.dgramRx.length === 0 && a.engine.getStatus().txWaitingBusy);
    sim.busy.delete("OK1HRA");
    await sim.run(10);
    check("lbt: sent once clear", b.events.dgramRx.length === 1);
    sim.busy.add("OK1HRA");
    a.engine.sendDatagram("NT7S", te.encode("expires"), {streamId: L.STREAM.CHAT});
    await sim.run(25);
    check("lbt: expired after 20 s", a.engine.txHistory.some(h => h.state === "expired") && a.engine.pendingDgrams.length === 0);
    a.engine.setIgnoreBusy(true);
    a.engine.sendDatagram("NT7S", te.encode("override"), {streamId: L.STREAM.CHAT});
    await sim.run(10);
    check("lbt: operator override sends", b.events.dgramRx.length === 2);
    a.engine.setIgnoreBusy(false);
    sim.busy.delete("OK1HRA");
    a.engine.setTxHold(true);
    a.engine.sendDatagram("NT7S", te.encode("hold"), {streamId: L.STREAM.CHAT});
    await sim.run(10);
    check("tx hold: nothing keys", b.events.dgramRx.length === 2);
    a.engine.setTxHold(false);
    await sim.run(10);
    check("tx hold: released", b.events.dgramRx.length === 3);
    sim.dial = 7040000;
    a.engine.sendDatagram("NT7S", te.encode("qsy"), {streamId: L.STREAM.CHAT});
    sim.busy.add("OK1HRA");
    await sim.run(2);
    sim.dial = 7045000;
    await sim.run(2);
    check("queue: QSY cancels held item", a.engine.txHistory.some(h => h.state === "canceled" && /frequency changed/.test(h.reason)));
  }

  // ── periodic station ID ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA", {idIntervalSec: 30});
    sim.add("NT7S");
    a.engine.sendDatagram("NT7S", te.encode("x"), {streamId: L.STREAM.CHAT});   // explicit ID
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("y"));
    a.engine.connect("NT7S");
    await sim.run(5);
    const id0 = a.engine.idTracker.idCount;
    a.engine.state = "CONNECTED";   // force non-ID traffic
    a.engine.inFlight = null;
    a.engine.setInFlight({ftype: L.FT.DATA, src: a.engine.localAddr, dst: L.parseAddress("NT7S"), seq: 9, streamId: 1, sessionId: a.engine.sessionId,
      flags: 0, streamOffset: 0, payload: te.encode("z")}, "G1");
    await sim.run(45);
    check("id: periodic ID_FRAME sent", sim.log.some(r => r.from === "OK1HRA" && r.ftype === "ID_FRAME" && /OPEN-HF-2800/.test(r.frame.meta.id)) && a.engine.idTracker.idCount > id0);
  }

  // ── narrow session on an off-centre slot ──
  {
    const sim = new Sim({snrDb: 12});
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    a.engine.connect("NT7S", null, 1150);
    await sim.run(30, () => b.engine.state === "CONNECTED" && a.engine.state === "CONNECTED");
    check("narrow: both narrow", a.engine.narrowOnly && b.engine.narrowOnly);
    check("narrow: slot kept", b.engine.sessionCarrierHz === 1150 && sim.log.every(r => r.req.carrierHz === 1150), sim.log.map(r => r.req.carrierHz));
    check("narrow: narrow gears only", sim.log.every(r => K.isNarrowGear(r.req.gearId)), sim.log.map(r => r.req.gearId));
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("narrow chat"), {urgent: true});
    await sim.run(40, () => streamBytes(b, L.STREAM.CHAT).bytes.length > 0);
    check("narrow: chat delivered", td.decode(streamBytes(b, L.STREAM.CHAT).bytes) === "narrow chat");
    a.engine.disconnect();
    await sim.run(30, () => b.engine.state === "IDLE" && a.engine.state === "IDLE");
    check("narrow: base mode restored", !a.engine.narrowOnly && !b.engine.narrowOnly);
  }

  // ── narrow lock and VOICE policy ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA", {narrowOnly: true});
    check("lock: narrow-only locks", a.engine.narrowLocked && !a.engine.setNarrowOnly(false));
    let threw = false;
    try { a.engine.sendDatagram("NT7S", te.encode("x"), {gearId: "G3"}); } catch (_e) { threw = true; }
    check("lock: wide DGRAM refused", threw);
    threw = false;
    try { a.engine.sendStreamData(L.STREAM.VOICE, te.encode("x")); } catch (_e) { threw = true; }
    check("policy: VOICE refused", threw);
  }

  // ── crossed CONNECT settles on one session ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    a.engine.connect("NT7S");
    b.engine.connect("OK1HRA");
    await sim.run(60, () => a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED" && a.engine.isTxIdle() && b.engine.isTxIdle());
    check("crossed connect: connected with one session id", a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED" && a.engine.sessionId === b.engine.sessionId, [a.engine.state, b.engine.state, a.engine.sessionId, b.engine.sessionId]);
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("after cross"), {urgent: true});
    await sim.run(30, () => streamBytes(b, L.STREAM.CHAT).bytes.length > 0);
    check("crossed connect: data flows", td.decode(streamBytes(b, L.STREAM.CHAT).bytes) === "after cross");
  }

  // ── v0.5: N1 bridge handshake, busy connect, IDs only on a link, stale DISCONNECT ──
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA"), b = sim.add("NT7S");
    await connectPair(sim, a, b);
    const con = sim.log.find(r => r.ftype === "CONNECT"), ack = sim.log.find(r => r.ftype === "CONN_ACK");
    check("v0.5: CONNECT and CONN_ACK carry FLAG_WIDE_N1_BRIDGE", con && ack && (con.frame.flags & L.FLAG.FIN) && (ack.frame.flags & L.FLAG.FIN));
    check("v0.5: both ends know the peer has the bridge", a.engine.peerWideN1Bridge && b.engine.peerWideN1Bridge);
    a.engine.peerWideN1Bridge = false;
    check("v0.5: rec_gear N1 to a peer without the bridge is G0", a.engine.recGearForPeer("N1", false) === "G0" && a.engine.recGearForPeer("N1", true) === "N1");
    a.engine.peerWideN1Bridge = true;
    let threw = false;
    try { a.engine.connect("OK2XYZ"); } catch (_e) { threw = true; }
    check("v0.5: connect() refused while CONNECTED, session kept", threw && a.engine.state === "CONNECTED" && K.Engine && a.engine.peerAddr && a.engine.peerAddr.callsign === "NT7S");
    // NT7S's DISCONNECT never reaches OK1HRA, which goes on sending DATA: NT7S answers it with DISCONNECT.
    sim.fate = (rec, to) => rec.from === "NT7S" && rec.ftype === "DISCONNECT" && to.call === "OK1HRA" && !sim.staleTried ? (sim.staleTried = true, "lost") : "ok";
    b.engine.disconnect();
    await sim.run(60, () => b.engine.state === "IDLE");
    check("stale: the side that disconnected is IDLE", b.engine.state === "IDLE" && a.engine.state === "CONNECTED", [a.engine.state, b.engine.state]);
    a.engine.sendStreamData(L.STREAM.CHAT, te.encode("still there?"), {urgent: true});
    await sim.run(120, () => a.engine.state === "IDLE");
    const reDisc = sim.log.filter(r => r.from === "NT7S" && r.ftype === "DISCONNECT").length;
    check("stale: DATA after DISCONNECT gets the DISCONNECT again, link closes", a.engine.state === "IDLE" && reDisc >= 2 && a.engine.lastDisconnectReason === "peer_disconnect",
      [a.engine.state, reDisc, a.engine.lastDisconnectReason]);
  }
  {
    const sim = new Sim();
    const a = sim.add("OK1HRA", {idIntervalSec: 30});
    sim.add("NT7S");
    a.engine.sendDatagram("NT7S", te.encode("x"), {streamId: L.STREAM.CHAT});
    await sim.run(10);
    a.engine.idTracker.lastId = sim.t - 1000; a.engine.idTracker.txSinceLastId = true;   // an ID would be due
    const before = sim.log.filter(r => r.ftype === "ID_FRAME").length;
    await sim.run(60);
    check("v0.5: no periodic ID while IDLE", sim.log.filter(r => r.ftype === "ID_FRAME").length === before);
  }

  // v0.6.0-beta.2 (#90, test_set_narrow_only_preserves_configured_wide_gears_issue_89): a width
  // command that changes nothing keeps the ACM; narrow -> wide builds it from the configured gears
  {
    const sim = new Sim();
    const e = sim.add("IW2OHX-15", {narrowOnly: false, initialGear: "G4", minGear: "G1", maxGear: "G6", controlGear: "G2"}).engine;
    const gid = i => e.acm.ladder[i].gearId;
    e.acm.currentIdx = e.acm.indexMap.G5;
    check("v0.6 gears: a repeated BW2750 keeps the wide ACM", e.setNarrowOnly(false) === true && e.acm.currentGear.gearId === "G5" &&
      gid(e.acm.minIdx) === "G1" && gid(e.acm.maxIdx) === "G6" && e.controlGear === "G2", [e.acm.currentGear.gearId, gid(e.acm.minIdx), gid(e.acm.maxIdx), e.controlGear]);
    check("v0.6 gears: BW500 goes to N1", e.setNarrowOnly(true) === true && e.acm.currentGear.gearId === "N1");
    e.acm.resetTo("N3");
    check("v0.6 gears: a repeated BW500 keeps the narrow ACM", e.setNarrowOnly(true) === true && e.acm.currentGear.gearId === "N3");
    check("v0.6 gears: back to wide on the configured G4 / G1..G6 / G2, not G2 / G0..G7 / G1", e.setNarrowOnly(false) === true &&
      e.acm.currentGear.gearId === "G4" && gid(e.acm.minIdx) === "G1" && gid(e.acm.maxIdx) === "G6" && e.controlGear === "G2",
      [e.acm.currentGear.gearId, gid(e.acm.minIdx), gid(e.acm.maxIdx), e.controlGear]);
    const n = sim.add("OK1HRA", {narrowOnly: true, controlGear: "N2", maxGear: "G5"}).engine;
    n.narrowLocked = false;
    check("v0.6 gears: an N control gear becomes G1 on the wide ladder, the max gear is the configured one", n.setNarrowOnly(false) && n.controlGear === "G1" &&
      n.acm.ladder[n.acm.maxIdx].gearId === "G5", [n.controlGear, n.acm.ladder[n.acm.maxIdx].gearId]);
  }
  // v0.6.0-beta.3 (#93, busy_ohfd_guard_is_pushed_only_on_change_and_never_blinds_an_overlapping_slot):
  // in 500 Hz BUSY leaves OHFD's 2480-2720 Hz out, pushed once per change
  {
    const ex = K.effectiveBusyExcludeBand, guard = [2480, 2720], defaults = [600, 1150, 1700, 2250];
    check("v0.6 busy: the guard with the default slots, none over a 2600 Hz slot, none when wide",
      JSON.stringify(ex(true, guard, defaults)) === "[2480,2720]" && ex(true, guard, [600, 2600]) === null && ex(false, guard, defaults) === null);
    const sim = new Sim();
    const st = sim.add("NT7S", {narrowOnly: true}), e = st.engine, pushes = [];
    let slots = defaults.slice();
    e.backend.narrowSlotsHz = () => slots;
    e.backend.setBusyExcludeBand = band => pushes.push(band);
    for (let i = 0; i < 5; i++) e.checkBusyContext();
    check("v0.6 busy: narrow pushes the guard once", JSON.stringify(pushes) === "[[2480,2720]]", JSON.stringify(pushes));
    slots = [600, 2600];
    e.checkBusyContext();
    check("v0.6 busy: a slot inside the guard band keeps it watched", pushes.length === 2 && pushes[1] === null, JSON.stringify(pushes));
    slots = defaults.slice(); e.checkBusyContext();
    e.narrowLocked = false; e.setNarrowOnly(false); e.checkBusyContext();
    check("v0.6 busy: wide watches the whole passband", pushes.length === 4 && pushes[3] === null, JSON.stringify(pushes));
    e.forceNarrowSession(); e.checkBusyContext();
    check("v0.6 busy: a session forced to 500 Hz leaves it out too", JSON.stringify(pushes[4]) === "[2480,2720]", JSON.stringify(pushes));
    e.setOhfdGuardBand(null);
    check("v0.6 busy: no guard (upstream --no-ohfd) watches it all", pushes.length === 6 && pushes[5] === null, JSON.stringify(pushes));
  }

  // ── v0.6.1-beta.1..beta.4 ──
  // rx event for an engine: gear, SNR, header call
  const rxEv = (o) => Object.assign({type: "burst", detected: true, headerOk: true, payloadOk: true, carrierHz: 1500, cfoHz: 0, snrDb: 20, evmDb: -22, humHz: 0,
    delaySpreadMs: 0, dopplerCoherence: 1, rv: 0, harqCombined: false, harqRvCount: 1}, o);
  const burst = (frame, gearId, call, o) => rxEv(Object.assign({payload: L.packFrame(frame),
    header: {gearId, narrow: K.isNarrowGear(gearId), callsign: call, seqNum: frame.seq, rv: 0, isBeacon: false}}, o));
  const mk = (ftype, src, dst, seq, sessionId, o) => Object.assign({ftype, src: L.parseAddress(src), dst: L.parseAddress(dst), seq, sessionId, streamId: 0,
    flags: L.makeFlags(), meta: {}}, o);
  const V2 = L.makeFlags({narrow: true}) | K.FLAG_NARROW_V2;

  // Phase A (test_narrow_500hz_fast_acm_and_adaptive_sack_stepdown)
  {
    const up = (acm, snr, evm, rec) => acm.updateFromFeedback({rxSnrDb: snr, rxEvmDb: evm, peerRecommendedGear: rec, acked: true, rvUsed: 0});
    const n = () => new K.Acm({initialGear: "N1", maxGear: "N3", narrowOnly: true});
    const inb = n();
    check("phase A acm: an inbound CONNECT never lifts the responder", up(inb, null, null, "N3") === "N1" && up(inb, null, null, "N3") === "N1");
    check("phase A acm: first report jumps with headroom, else one step", up(n(), 18, -20, "N3") === "N3" && up(n(), 16, -18, "N3") === "N2");
    const a2 = n(); a2.snrEwma = 14;
    const a3 = new K.Acm({initialGear: "G0", maxGear: "N3", narrowOnly: true}); a3.snrEwma = 14;
    check("phase A acm: one ACK with headroom steps up, two rungs when clear", up(a2, 14, -16, "N2") === "N2" && up(a3, 14, -16, "N2") === "N2");

    const st = new Sim().add("K5PO", {narrowOnly: true, initialGear: "N1"}), e = st.engine, peer = L.parseAddress("NT7S-2");
    e.state = "CONNECTED"; e.peerAddr = peer; e.sessionId = 77; e.acm.currentIdx = e.acm.indexMap.N3;
    const sackGear = (dst, sid, snr, evm, ok, robust) => {
      e.sendSack(dst, {ackSeq: 10, ok: ok !== false, nextRv: 0, rx: rxEv({snrDb: snr, evmDb: evm, header: {gearId: "N1", narrow: true, callsign: "NT7S-2"}}),
        replyNarrow: true, sessionId: sid, forceRobust: Boolean(robust)});
      return e.pendingControl.pop().gearId;
    };
    const got = [sackGear(peer, 77, 19, -21)];
    e.acm.snrEwma = 19; e.outboundReportT = e.now();
    got.push(sackGear(peer, 77, 19, -21), sackGear(L.parseAddress("W7AW"), 0, 19, -21), sackGear(peer, 77, 14.5, -16), sackGear(peer, 77, 19, -21, false),
      sackGear(peer, 77, 19, -21), sackGear(peer, 77, 19, -21, true, true), sackGear(peer, 77, 19, -21), sackGear(peer, 77, 19, -21, true, true), sackGear(peer, 77, 19, -21, true, true));
    e.outboundReportT = e.now() + 1;
    got.push(sackGear(peer, 77, 19, -21));
    check("phase A sack: N3/N2 with headroom, robust after a loss until a new report", got.join() === "N1,N3,N1,N2,N1,N3,N1,N1,G0,G0,N3", got.join());
  }
  // a late OK SACK of a burst re-packed for G0
  {
    const e = new Sim().add("W1AAA", {initialGear: "G2", maxGear: "G4"}).engine;
    e.state = "CONNECTED"; e.peerAddr = L.parseAddress("W2BBB"); e.sessionId = 0x414;
    e.openStream(2, {urgent: false, compressible: false});
    e.sendStreamData(2, pseudo(1500, 9), {compressible: false});
    const nx = e.pickNextDataFrame(), oldSeq = nx.frame.seq;
    e.setInFlight(nx.frame, nx.gearId, {subframes: nx.chosen});
    e.acm.currentIdx = e.acm.indexMap.G0;
    e.rechunkInFlight(e.inFlight);
    check("late sack: re-packed at 48 B", e.inFlight.seq !== oldSeq && e.inFlight.subframes[0].rawData.length === 48);
    e.handleRx(burst(mk(L.FT.SACK, "W2BBB", "W1AAA", 99, 0x414, {meta: {ackSeq: oldSeq, ok: true, snr: 10, evm: -12, recGear: "G2"}}), "G1", "W2BBB"));
    check("late sack: the covered bytes are not sent again", !e.inFlight && !e.retrySubframes.length && e.streams.get(2).txAckedOffset === 1024 && e.streams.get(2).txBuf.length === 476,
      [e.streams.get(2).txAckedOffset, e.retrySubframes.length]);
  }
  // #110: DATA of our session while CONNECTING
  {
    const st = new Sim().add("HB9BRJ"), e = st.engine, ev = [];
    e.on.stateChange = (s, p) => ev.push(s + ":" + p);
    e.on.streamData = (sid, _o, d) => ev.push(sid + ":" + td.decode(d));
    e.connect("HB9AK-1"); e.sessionId = 0x2345; ev.length = 0;
    const data = (seq, sid, text, flags) => burst(mk(L.FT.DATA, "HB9AK-1", "HB9BRJ", seq, sid, {streamId: 5, streamOffset: 0, payload: te.encode(text), flags: flags | 0}), "G1", "HB9AK-1");
    e.handleRx(data(100, 0, "stale")); e.handleRx(data(100, 0x9999, "stale"));
    check("#110: DATA of another session does not promote", e.state === "CONNECTING" && !ev.length, ev);
    e.handleRx(data(16362, 0x2345, "[WL2K-5.0]"));
    check("#110: DATA of our session: CONNECTED first, then the data, SACKed", e.state === "CONNECTED" && !e.inFlight && ev.join() === "CONNECTED:HB9AK-1,5:[WL2K-5.0]" &&
      e.pendingControl.some(c => c.frame.ftype === L.FT.SACK && c.frame.meta.ackSeq === 16362), ev);
    ev.length = 0;
    e.handleRx(burst(mk(L.FT.CONN_ACK, "HB9AK-1", "HB9BRJ", 16363, 0x2345, {flags: L.FLAG.FIN | L.FLAG.URGENT, meta: {comp: ["zlib"], caps: ["winlink"], snr: 19, rec_gear: "G5"}}), "G1", "HB9AK-1"));
    check("#110: the late CONN_ACK fills in caps, bridge and gear, no second CONNECTED", e.connAckReceived && e.peerWideN1Bridge && e.peerCapabilities.join() === "winlink,stream_abort" &&
      e.acm.currentGear.gearId === "G5" && !ev.length, [e.acm.currentGear.gearId, e.peerCapabilities, ev]);
    e.abort(); e.connect("HB9AK-1"); e.sessionId = 0x5678;
    e.handleRx(data(5, 0x5678, "epoch 1", L.makeFlags({txEpoch: 1})));
    check("#110: a wide DATA on epoch 1 (flag 0x80) stays wide", e.state === "CONNECTED" && !e.narrowOnly);
    e.abort(); e.connect("HB9AK-1"); e.sessionId = 0x5679;
    e.handleRx(burst(mk(L.FT.DATA_BURST, "HB9AK-1", "HB9BRJ", 6, 0x5679, {streamId: 5, subframes: [{streamId: 5, flags: 0, streamOffset: 0, payload: te.encode("PQ")}]}), "N1", "HB9AK-1"));
    check("#110: a 500 Hz DATA_BURST makes the session 500 Hz", e.state === "CONNECTED" && e.narrowOnly && e.controlGear === "N1");
  }
  // #110 end to end: every CONN_ACK lost
  {
    const sim = new Sim(), a = sim.add("OK1HRA"), b = sim.add("NT7S");
    sim.fate = rec => (rec.ftype === "CONN_ACK" ? "lost" : "ok");
    b.engine.on.stateChange = s => { if (s === "CONNECTED") b.engine.sendStreamData(5, te.encode("banner")); };
    a.engine.connect("NT7S");
    await sim.run(60, () => streamBytes(a, 5).bytes.length > 0);
    check("#110 sim: linked by the banner with every CONN_ACK lost", a.engine.state === "CONNECTED" && td.decode(streamBytes(a, 5).bytes) === "banner", a.engine.state);
  }
  // #110: G0 and N1 are on both ladders, so a link that came up on one only guesses 500 Hz
  {
    const st = new Sim().add("HB9BRJ"), e = st.engine;
    const sub = seq => ({streamId: 5, subframes: [{streamId: 5, flags: 0, streamOffset: seq * 2, payload: te.encode("PQ")}]});
    const up = (sid, gear) => {
      e.abort(); e.connect("HB9AK-1"); e.sessionId = sid;
      e.handleRx(burst(mk(L.FT.DATA_BURST, "HB9AK-1", "HB9BRJ", 6, sid, sub(0)), gear, "HB9AK-1"));
      return e.state === "CONNECTED" && e.narrowOnly;
    };
    const sack = (narrow, recGear) => burst(mk(L.FT.SACK, "HB9AK-1", "HB9BRJ", 9, e.sessionId, {flags: L.makeFlags({narrow}), meta: {ackSeq: 1, ok: true, snr: 10, evm: -10, recGear}}), "N1", "HB9AK-1");
    let g = up(0x5701, "G0");
    e.handleRx(burst(mk(L.FT.DATA_BURST, "HB9AK-1", "HB9BRJ", 7, 0x5701, sub(1)), "G1", "HB9AK-1"));
    check("#110 width: G0, then a G1 burst: 2.8 kHz", g && !e.narrowOnly && e.controlGear === "G1" && e.acm.ladder[e.acm.maxIdx].gearId === "G7", [g, e.narrowOnly, e.controlGear]);
    g = up(0x5702, "N1"); e.handleRx(sack(false, "N1"));
    check("#110 width: a SACK that recommends N1 tells nothing", g && e.narrowOnly && e.widthGuessed);
    e.handleRx(sack(false, "G0"));
    check("#110 width: a G0 SACK without the narrow flag: 2.8 kHz", !e.narrowOnly);
    g = up(0x5712, "N1"); e.handleRx(sack(false, "G2"));
    check("#110 width: a G2 SACK: 2.8 kHz", g && !e.narrowOnly);
    g = up(0x5703, "N1"); e.handleRx(sack(true, "G0")); e.handleRx(sack(false, "G2"));
    check("#110 width: a SACK with the flag settles 500 Hz for good", g && e.narrowOnly);
    g = up(0x5704, "N2"); e.handleRx(sack(false, "G2"));
    check("#110 width: N2 is 500 Hz without a guess", g && e.narrowOnly);
    g = up(0x5705, "G0");
    e.handleRx(burst(mk(L.FT.CONN_ACK, "HB9AK-1", "HB9BRJ", 8, 0x5705, {flags: 0, meta: {snr: 4, rec_gear: "G1"}}), "G1", "HB9AK-1"));
    check("#110 width: a late wide CONN_ACK: 2.8 kHz", g && !e.narrowOnly);
    up(0x5706, "G0"); e.abort();
    check("#110 width: closing the link restores the wide base", !e.narrowOnly && !e.widthGuessed);
  }
  for (const loss of [0, 0.25]) {
    const sim = new Sim({snrDb: 4}), a = sim.add("OK1HRA"), b = sim.add("OK4DC"), d1 = pseudo(3000, 3), d2 = pseudo(3000, 5);
    let x = 7;
    const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
    sim.fate = rec => (rec.ftype === "CONN_ACK" ? "lost" : a.engine.state === "CONNECTED" && rnd() < loss ? (rnd() < 0.5 ? "crc" : "lost") : "ok");
    b.engine.on.stateChange = s => { if (s === "CONNECTED") { b.engine.acm.resetTo("G0"); b.engine.sendStreamData(5, d1, {fin: true, compressible: false}); } };
    a.engine.connect("OK4DC");
    await sim.run(120, () => a.engine.state === "CONNECTED");
    const guessed = a.engine.widthGuessed;
    a.engine.sendStreamData(2, d2, {fin: true, compressible: false}); sim.snrDb = 20;
    await sim.run(600, () => streamBytes(a, 5).bytes.length === d1.length && streamBytes(b, 2).bytes.length === d2.length);
    check(`#110 width sim: a wide link up on G0, loss ${loss}: both files, both ends 2.8 kHz`, guessed && eq(streamBytes(a, 5).bytes, d1) && eq(streamBytes(b, 2).bytes, d2) &&
      !a.engine.narrowOnly && !b.engine.narrowOnly, [guessed, a.engine.narrowOnly, streamBytes(a, 5).bytes.length, streamBytes(b, 2).bytes.length]);
  }
  // #123: MYCALL alias in the burst header, the learned header call, the ACM reset
  {
    const sim = new Sim(), gw = sim.add("HB9AK-13"), cli = sim.add("HB9BRJ", {initialGear: "G2"});
    gw.engine.setRegisteredCallsigns(["HB9AK-13", "HB9AK-1"]);
    cli.engine.connect("HB9AK-1");
    await sim.run(20, () => cli.engine.state === "CONNECTED");
    gw.engine.sendStreamData(1, te.encode("hello"), {urgent: true}); gw.engine.sendStationId();
    let failed = 0;
    sim.fate = rec => (rec.ftype === "DATA" && failed++ < 1 ? "crc" : "ok");
    await sim.run(20, () => streamBytes(cli, 1).bytes.length > 0 && gw.engine.isTxIdle());
    const calls = t => [...new Set(sim.log.filter(r => r.from === "HB9AK-13" && r.ftype === t).map(r => r.req.callsign))].join();
    check("#123: session frames carry the dialled alias, the station ID the primary call", calls("CONN_ACK") === "HB9AK-1" && calls("DATA") === "HB9AK-1" && calls("ID_FRAME") === "HB9AK-13",
      [calls("CONN_ACK"), calls("DATA"), calls("ID_FRAME")]);
    check("#123: a CRC-failed burst from the alias is NACKed", sim.log.some(r => r.from === "HB9BRJ" && r.ftype === "SACK" && !r.frame.meta.ok));
    const e = cli.engine, cleared = [];
    e.backend.clearPeerEntries = c => cleared.push(c);
    e.abort(); cleared.length = 0; e.connect("HB9AK-1"); e.pendingControl = [];
    e.handleRx(burst(mk(L.FT.CONN_ACK, "HB9AK-1", "HB9BRJ", 200, e.sessionId, {meta: {ack_seq: e.inFlight.seq, snr: 10, evm: -10, rec_gear: "G2"}}), "G1", "HB9AK-13"));
    check("#123: an older gateway's header call is learned", e.state === "CONNECTED" && e.peerL1Call === "HB9AK-13");
    e.handleRx(burst(mk(L.FT.DATA, "HB9AK-1", "HB9BRJ", 201, (e.sessionId % 65535) + 1, {streamOffset: 0, payload: te.encode("x")}), "G1", "HB9AK-9"));
    check("#123: not from a stale session", e.peerL1Call === "HB9AK-13");
    e.handleRx(rxEv({payloadOk: false, nextRvNeeded: 1, header: {gearId: "G2", narrow: false, callsign: "HB9AK-13", seqNum: 5374, rv: 0, isBeacon: false}}));
    const nack = e.pendingControl.slice(-1)[0];
    check("#123: its CRC failure is NACKed to the session call", nack && nack.frame.ftype === L.FT.SACK && fmtA(nack.frame.dst) === "HB9AK-1" && nack.frame.meta.ackSeq === 5374 && !nack.frame.meta.ok);
    e.acm.resetTo("G0"); e.acm.snrEwma = 2.7; e.acm.consecutiveFailures = 2;
    e.finishDisconnectToIdle();
    check("#123: the next session starts on the configured gear, both calls' HARQ dropped", e.acm.currentGear.gearId === "G2" && e.acm.snrEwma === null && e.acm.consecutiveFailures === 0 &&
      e.peerL1Call === null && cleared.join() === "HB9AK-1,HB9AK-13", [e.acm.currentGear.gearId, cleared]);
  }
  // #124: SNR-aware transmitter check
  {
    const run = (n, evm, snr) => { const q = new K.TxQuality(); for (let i = 0; i < n; i++) q.record(evm, "G4", "X", snr); return q.status(); };
    check("#124: weak paths and missing SNR raise no distortion warning", !run(25, -0.5, 5.5).poorSuspected && !run(15, -18.5, 20.5).poorSuspected && !run(12, -16.5).poorSuspected);
    check("#124: ten strong reports of a poor EVM do", !run(9, -16.5, 23.5).poorSuspected && run(10, -16.5, 23.5).poorSuspected && /distorting/.test(run(10, -16.5, 23.5).hint));
  }
  // Phase B (test_narrow_500hz_phase_b_short_sack_gears_and_compat)
  {
    const e = new Sim().add("NT7S", {narrowOnly: true}).engine, peer = L.parseAddress("K5PO");
    const hi = (snr, evm) => rxEv({snrDb: snr, evmDb: evm, header: {gearId: "N1", narrow: true, callsign: "K5PO"}});
    const sack = o => { e.sendSack(peer, Object.assign({ackSeq: 20, ok: true, nextRv: 0, rx: hi(14, -16), replyNarrow: true, sessionId: e.sessionId, subCount: 5}, o)); return e.pendingControl.pop(); };
    const call = (seq, sid, flags) => { e.handleRx(burst(mk(L.FT.CONNECT, "K5PO", "NT7S", seq, sid, {flags, meta: {gear: "N1", caps: ["chat"]}}), "N1", "K5PO")); };
    e.connect("K5PO");
    check("phase B: CONNECT advertises FLAG_NARROW_V2", e.inFlight.frame.flags & K.FLAG_NARROW_V2);
    e.handleRx(burst(mk(L.FT.CONN_ACK, "K5PO", "NT7S", 1, e.sessionId, {flags: L.makeFlags({narrow: true}), meta: {ack_seq: e.inFlight.seq, snr: 22, rec_gear: "N3"}}), "N1", "K5PO"));
    const leg = sack({rx: hi(20, -22)});
    check("phase B: a legacy peer gets the old ladder, a full SACK, N3 at most", !e.peerNarrowV2 && !e.acm.extendedNarrow && !leg.shortSack && leg.frame.meta.recGear === "N3");
    e.abort(); call(5, 0x5544, V2);
    check("phase B: a v2 CONNECT unlocks it, the CONN_ACK advertises", e.peerNarrowV2 && e.acm.extendedNarrow && e.acm.ladder[e.acm.maxIdx].gearId === "N5" &&
      e.peerCapabilities.includes(K.CAP_NARROW_V2) && (e.pendingControl.pop().frame.flags & K.FLAG_NARROW_V2));
    const s1 = sack({}), s2 = sack({forceRobust: true}), s3 = sack({forceRobust: true});
    check("phase B: Short-SACK QPSK -> BPSK -> full SACK at G0", s1.shortSack && !s1.shortSack.robust && s1.shortSack.recGear === "N2H" && s2.shortSack.robust && !s3.shortSack && s3.gearId === "G0");
    check("phase B: a NACK goes robust, the next clean ACK fast again", sack({ok: false, nextRv: 1}).shortSack.robust && !sack({ackSeq: 31}).shortSack.robust);
    const d0 = sack({sessionId: 0, subCount: 0, rx: hi(22, -24)});
    check("phase B: DGRAM ACK and > 8 subframes stay full SACKs", !d0.shortSack && d0.frame.meta.recGear === "N3" && !sack({ok: false, ackBitmap: 0x101, subCount: 9}).shortSack);
    sack({ackSeq: 50, forceRobust: true, rx: hi(3, -5)});
    const fb = sack({ackSeq: 50, forceRobust: true, rx: hi(3, -5)});
    check("phase B: the G0 fallback keeps rec N0 on the wire", fb.gearId === "G0" && L.unpackFrame(L.packFrame(fb.frame)).meta.recGear === "N0");
    const steps = (sid, flags, n) => { e.abort(); const g = []; for (let i = 1; i <= n; i++) { call(i, sid, flags); const p = e.pendingControl.filter(c => c.frame.ftype === L.FT.CONN_ACK); g.push(p.map(c => c.gearId).join("+")); } return g.join(); };
    check("phase B: a repeated CONNECT steps the CONN_ACK down, one queued", steps(0x7711, V2, 4) === "N1,N0,G0,G0" && steps(0x7722, L.makeFlags({narrow: true}), 3) === "N1,G0,G0");
    e.abort(); e.connect("K5PO", "N2H");
    check("phase B: an N2H start waits for the CONN_ACK's flag", !e.acm.extendedNarrow && !["N2H", "N3"].includes(e.acm.currentGear.gearId), e.acm.currentGear.gearId);
    // Short-SACK in: bound to the slot; proves v2
    e.abort(); e.state = "CONNECTED"; e.peerAddr = peer; e.sessionId = 0x6677; e.sessionCarrierHz = 600; e.sendStreamData(2, pseudo(200, 4), {compressible: false});
    const nx = e.pickNextDataFrame(); e.setInFlight(nx.frame, nx.gearId, {subframes: nx.chosen});
    const n0 = nx.chosen.reduce((n, x) => n + x.rawData.length, 0);
    const ssIn = hz => rxEv({carrierHz: hz, payload: new Uint8Array(0), header: {gearId: "N0", narrow: true, callsign: "", seqNum: nx.frame.seq, rv: 0, isBeacon: false},
      shortSack: {sessionId: 0x6677, ackSeq: nx.frame.seq, ok: true, nextRv: 0, subCount: 1, ackBitmap: 1, recGear: "N5", snrDb: 20, evmDb: -22, robust: false}});
    e.handleRx(ssIn(2250));
    check("phase B: a Short-SACK on another slot is not ours", e.inFlight && !e.peerNarrowV2);
    e.handleRx(ssIn(600));
    check("phase B: on ours it acknowledges and proves v2", !e.inFlight && e.streams.get(2).txAckedOffset === n0 && e.peerNarrowV2 && e.acm.extendedNarrow);
    e.recordHeardAndSpot("W1AW", hi(22, -24), "DGRAM", {emitSpot: false});
    check("phase B: the heard list recommends N5 at 22 dB", e.heard.get("W1AW").recNarrowGear === "N5");
    const w = new Sim().add("OK1HRA", {narrowOnly: true, maxGear: "G2"}).engine;
    w.acm.setExtendedNarrow(true);
    check("phase B: a wide Highest gear does not cap 500 Hz", w.acm.ladder[w.acm.maxIdx].gearId === "N5");
    for (const g of [...K.NARROW_GEAR_LADDER, ...K.NARROW_GEAR_LADDER_LEGACY]) {
      const s = P.burstSeconds(g.gearId, g.maxSubframes === 1 ? 24 + 4 + g.maxChunkBytes : 24 + 1 + g.maxSubframes * (12 + g.maxChunkBytes), 0);
      if (s > 20.5) check("phase B: burst length " + g.gearId, false, s);
    }
  }
  // compact SACK: every gear survives the wire
  check("compact SACK: all 16 gears round-trip", ["G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "N1", "N2", "N3", "N0", "N1H", "N2H", "N4", "N5"].every(g =>
    L.unpackFrame(L.packFrame(mk(L.FT.SACK, "NT7S", "K5PO", 40, 1, {flags: L.makeFlags({narrow: true}), meta: {ackSeq: 40, ok: true, nextRv: 0, subCount: 3, ackBitmap: 7, recGear: g, snr: 10.5, evm: -14}}))).meta.recGear === g));
  // Phase B on the simulated channel: a file both ways, lost Short-SACKs, a CRC failure
  for (const [snr, top] of [[24, "N5"], [9, "N1H"], [4, "N0"]]) {
    const sim = new Sim({snrDb: snr}), a = sim.add("OK1HRA", {narrowOnly: true}), b = sim.add("NT7S", {narrowOnly: true});
    a.engine.connect("NT7S", null, 1150);
    await sim.run(60, () => a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED");
    let n = 0;
    sim.fate = rec => { n++; return rec.req.shortSack && n % 7 === 0 ? "lost" : rec.ftype === "DATA_BURST" && n % 5 === 0 ? "crc" : "ok"; };
    const f = pseudo(snr > 20 ? 12000 : 1500, 5);
    a.engine.sendStreamData(2, f, {fin: true, compressible: false}); b.engine.sendStreamData(2, f, {fin: true, compressible: false});
    await sim.run(1500, () => streamBytes(b, 2).fin && streamBytes(a, 2).fin);
    const gears = new Set(sim.log.map(r => r.req.gearId));
    check(`phase B sim ${snr} dB: files whole both ways, up to ${top}, Short-SACKs, on the slot`, eq(streamBytes(b, 2).bytes, f) && eq(streamBytes(a, 2).bytes, f) && gears.has(top) &&
      sim.log.some(r => r.req.shortSack) && sim.log.every(r => r.req.carrierHz === 1150) && a.engine.state === "CONNECTED", [[...gears].join(), a.engine.state, streamBytes(b, 2).bytes.length]);
  }

  console.log(pass + "/" + (pass + fail) + " checks passed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
