#!/usr/bin/env node
"use strict";

// data/ohf-qso.js against upstream qso.py / qso_cli.py, through vectors the
// upstream Python exported (tools/fixtures/ohf/qso-vectors.json and
// qso-session-vectors.json, commit 5ae4fb7): QSO CBOR bytes, the human line,
// decode, ADIF records byte for byte, APRS TNC2, bands, and the Rapid QSO
// session builders and log records.
//
//   node tools/ohf-qso-test.js

const path = require("path");
const Q = require(path.join(__dirname, "..", "data", "ohf-qso.js"));
const V = require(path.join(__dirname, "fixtures", "ohf", "qso-vectors.json"));
const S = require(path.join(__dirname, "fixtures", "ohf", "qso-session-vectors.json"));

let passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) passed++; else { failed++; console.log(`FAIL  ${name}${detail ? `  -- ${detail}` : ""}`); }
}
const hex = b => Buffer.from(b).toString("hex");
const fromPy = d => ({stage: d.stage, exchange: d.exchange, tuCall: d.tu_call, ref: d.ref, snrDb: d.snr_db, recGear: d.rec_gear, note: d.note});
const toJs = m => ({stage: m.stage, exchange: m.exchange || "", tuCall: m.tu_call || "", ref: m.ref || "", snrDb: m.snr_db == null ? null : m.snr_db, recGear: m.rec_gear || "", note: m.note || ""});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const v of V.qso) {
  const msg = toJs(v.in), tag = JSON.stringify(v.in);
  check(`pack ${tag}`, hex(Q.pack(msg)) === v.hex, hex(Q.pack(msg)) + " vs " + v.hex);
  check(`human/CQ ${tag}`, Q.formatHuman(msg, "CQ") === v.human_cq, Q.formatHuman(msg, "CQ"));
  check(`human/dst ${tag}`, Q.formatHuman(msg, "OK1HRA") === v.human_dst, Q.formatHuman(msg, "OK1HRA"));
  const back = Q.unpack(Buffer.from(v.hex, "hex"));
  check(`unpack ${tag}`, same(back, fromPy(v.back)), JSON.stringify(back));
}
check("unknown stage id", same(Q.unpack(Buffer.from(V.unknown.hex, "hex")), fromPy(V.unknown.back)));

const t = Date.UTC(2026, 11, 10, 18, 5, 9);
const adif = [
  Q.adifRecord({call: "nt7s", freqHz: 14106500, submode: "OHF2800", myCall: "ok1hra", myGrid: "JO70FD", whenUtc: t}),
  Q.adifRecord({call: "W7ABC", rstSent: "599", rstRcvd: "579", freqHz: 7105000, submode: "ohf500", myCall: "OK1HRA", myGrid: "JO70",
    theirGrid: "CN85", mySig: "pota", mySigInfo: "cz-0001", sig: "POTA", sigInfo: "us-1234", comment: "SNR +3.0dB | 599 OR", whenUtc: t}),
  Q.adifRecord({call: "X1Y", freqHz: null, whenUtc: t}),
];
adif.forEach((a, i) => check(`ADIF record ${i}`, a === V.adif[i], JSON.stringify(a)));
check("TNC2 plain", Q.aprsTnc2("nt7s", new TextEncoder().encode("!4500.00N/12200.00W-test\r\n")) === V.tnc2[0], Q.aprsTnc2("nt7s", "!4500.00N/12200.00W-test\r\n"));
check("TNC2 via igate", Q.aprsTnc2("NT7S-9", ">hello", null, "ok1hra-10") === V.tnc2[1]);
for (const [f, band] of V.band) check(`band ${f}`, Q.freqToBand(f) === band, Q.freqToBand(f));
for (const [g, n] of Object.entries(V.cw)) check(`1-CW bytes ${g}`, Q.gear1cwBytes(g) === n);
check("pyRound halves to even", [0.5, 1.5, 2.5, -0.5, -1.5, -3.5, 4.4, 4.6].map(Q.pyRound).join() === "0,2,2,0,-2,-4,4,5");

for (const v of S) {
  const tag = `${v.profile}${v.structured ? "/struct" : ""}`;
  const s = new Q.Session({myCall: "ok1hra", profile: v.profile, myRef: v.ref, myExch: "599 OR", myGrid: "JO70fd", pwrDbm: 37,
    gear: v.structured ? "N2" : "G3", structured: v.structured});
  s.dialHz = 14105000;
  const queued = v.events.map(e => s.ingest({src: e.src, dst: e.dst, streamId: e.stream_id, snrDb: e.snr_db, carrierHz: e.carrier_hz, gear: e.gear,
    addressedToUs: e.addressed_to_us, rfFreqHz: e.rf_freq_hz, payload: Buffer.from(e.data_b64, "base64")}).queued);
  check(`${tag}: queued flags`, same(queued, v.lines.map(l => l[1])), JSON.stringify(queued));
  check(`${tag}: callers`, same(s.callers.map(c => [c.callsign, c.snrDb, c.carrierHz, c.streamId, c.lastText]), v.callers),
    JSON.stringify(s.callers.map(c => [c.callsign, c.snrDb, c.carrierHz, c.streamId, c.lastText])));
  check(`${tag}: beacon caps`, s.beaconCaps() === v.caps);
  const [a, b] = s.callers;
  const trip = r => [r.streamId, hex(r.payload), r.summary];
  check(`${tag}: CQ`, same(trip(s.buildCq()), v.cq), JSON.stringify(trip(s.buildCq())));
  check(`${tag}: CQ custom`, same(trip(s.buildCq("CQ DX")).slice(0, 2), v.cq_custom));
  check(`${tag}: reply a`, same(trip(s.buildReply(a)), v.reply_a), JSON.stringify(trip(s.buildReply(a))));
  check(`${tag}: reply b`, same(trip(s.buildReply(b)), v.reply_b), JSON.stringify(trip(s.buildReply(b))));
  check(`${tag}: TU`, same(trip(s.buildTu(a)), v.tu_a), JSON.stringify(trip(s.buildTu(a))));
  check(`${tag}: TU+NEXT`, same(trip(s.buildTuNext(a, b)), v.tunext), JSON.stringify(trip(s.buildTuNext(a, b))));
  const log = Q.ADIF_HEADER + s.logEntry(a, "", t).adif + s.logEntry(b, "", t).adif;
  check(`${tag}: ADIF log`, log === v.adif, JSON.stringify(log));
}

// pick / queue handling (page-side, not in upstream's CLI)
const s = new Q.Session({myCall: "OK1HRA"});
const ev = (src, snr) => ({src, dst: "OK1HRA", streamId: 0, snrDb: snr, carrierHz: 1500, gear: "G1", addressedToUs: true, payload: new TextEncoder().encode("hi")});
s.ingest(ev("AA1A", 1)); s.ingest(ev("BB2B", 2));
check("pick takes a caller off the queue", s.pick("bb2b").callsign === "BB2B" && s.callers.length === 1);
s.ingest(ev("BB2B", 9));
check("the active station updates in place, not re-queued", s.active.snrDb === 9 && s.callers.length === 1);
s.pick("AA1A");
check("picking another puts the previous one back", s.active.callsign === "AA1A" && s.callers.map(c => c.callsign).join() === "BB2B");

// v0.7.1-beta.2 (#135): the report and the park / summit out of a plain-text answer
for (const [text, want] of [["559 OR US-1234", "559 POTA US-1234"], ["R 559, US-1234", "559 POTA US-1234"], ["TU K7ABC 559 OR", "559  "], ["OK1HRA 579 W7O/WV-001", "579 SOTA W7O/WV-001"],
  ["OK1HRA-7 DE W7ABC UR 449", "449  "], ["TU 599", "599  "], ["73", "599  "], ["GM OM 559", "599  "], ["", "599  "]]) {
  const r = Q.parseText(text, "OK1HRA-10");
  check(`plain text "${text}"`, [r.rstRcvd, r.sig, r.sigInfo].join(" ") === want, JSON.stringify(r));
}
{
  const c = {callsign: "W7ABC", snrDb: 5, carrierHz: 1500, lastText: "R 559, US-1234", qso: null};
  check("plain text reaches the ADIF record", /<RST_RCVD:3>559/i.test(s.logEntry(c, "", new Date(0)).adif) && /US-1234/.test(s.logEntry(c, "", new Date(0)).adif), s.logEntry(c, "", new Date(0)).adif);
}

console.log(`${passed}/${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
