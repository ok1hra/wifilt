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
const te = new TextEncoder(), td = new TextDecoder();

const {Sim, joined, streamBytes, eq, pseudo, connectPair} = require(path.join(__dirname, "ohf-link-sim.js"));


(async () => {
  // ── ACM unit behaviour (acm.py) ──
  {
    const acm = new K.Acm({initialGear: "G4"});
    check("acm rec 15 dB", acm.recommendGearForSnr(15) === "G3");
    // v0.5: EVM margin 4.0 dB (7.5 dB at >= 0.15 ms delay spread), Doppler caps G2/G3 at >= 8 dB
    check("acm rec EVM-limited", acm.recommendGearForSnr(30, -14) === "G4");
    check("acm rec EVM-limited, multipath margin", acm.recommendGearForSnr(30, -14, 0.5) === "G5");
    check("acm rec Doppler cap", acm.recommendGearForSnr(30, null, 0, 0.8) === "G2" && acm.recommendGearForSnr(30, null, 0, 0.9) === "G3");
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
    check("connect: CONN_ACK rec_gear at 20 dB (EVM -20)", sim.log[1].frame.meta.rec_gear === "G4", sim.log[1].frame.meta);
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

  console.log(pass + "/" + (pass + fail) + " checks passed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
