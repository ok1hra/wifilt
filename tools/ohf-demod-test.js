#!/usr/bin/env node
// Receiver checks for data/ohf-demod.js:
//  1. decode upstream-generated synthetic 16 kHz captures (tools/fixtures/ohf/ohf-extra.json,
//     written by tools/ohf-export-vectors.py from the pinned open-hf-2800 checkout);
//  2. JS TX -> AWGN + CFO -> JS RX loopback for every gear;
//  3. the streaming multi-slot detector finds and frames bursts in 20 ms chunks;
//  4. IR-HARQ: a too-noisy RV0 fails, RV1 repair decodes from the combined soft buffer.
// Synthetic signals only (seeded PRNG), never real audio.
"use strict";
const path = require("path");
const fs = require("fs");
const C = require("../data/ohf-core.js");
const P = require("../data/ohf-phy.js");
const D = require("../data/ohf-demod.js");

const only = process.argv.slice(2);
let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++;
  else { fail++; console.log("FAIL " + name + (detail ? ": " + detail : "")); }
}
function log(...a) { if (process.env.OHF_VERBOSE) console.log(...a); }

// xorshift + Box-Muller, deterministic
let seed = 0x2800;
function rnd() { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; }
function gauss() { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); }

function pcmFromB64(b64) {
  const buf = Buffer.from(b64, "base64"), n = buf.length >> 1, out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(i * 2) / 32768;
  return out;
}

// complex 19.2 kHz baseband -> real audio at fs (16k) with CFO and AWGN at snrDb (2.5 kHz ref)
function toAudio(bb, fs, snrDb, cfoHz, leadSec) {
  const lead = Math.round((leadSec == null ? 0.4 : leadSec) * C.FS_BB);
  const x = C.cplx(bb.re.length + 2 * lead);
  x.re.set(bb.re, lead); x.im.set(bb.im, lead);
  const y = D.resampleFftArbitrary(x, C.FS_BB, fs);
  const n = y.re.length, out = new Float64Array(n), w = 2 * Math.PI * (C.CARRIER_HZ + cfoHz) / fs;
  for (let i = 0; i < n; i++) out[i] = y.re[i] * Math.cos(w * i) - y.im[i] * Math.sin(w * i);
  const sigP = 0.5, noiseP = sigP / Math.pow(10, snrDb / 10) * (fs / 2) / 2500, sd = Math.sqrt(noiseP);
  for (let i = 0; i < n; i++) out[i] += sd * gauss();
  return out;
}

const t0 = Date.now();
const rx = new D.HarqRx();
const want = s => !only.length || only.some(o => s.includes(o));

// 1. upstream captures
const extraPath = path.join(__dirname, "fixtures", "ohf", "ohf-extra.json");
if (fs.existsSync(extraPath)) {
  const extra = JSON.parse(fs.readFileSync(extraPath, "utf8"));
  for (const [k, cap] of Object.entries(extra.rx_captures)) {
    if (!want("cap-" + k)) continue;
    const t = Date.now();
    const audio = pcmFromB64(cap.pcm16_b64);
    const bb = D.audioToBaseband(audio, cap.fs, C.CARRIER_HZ);
    const r = rx.decodeBaseband(bb, {});
    log("cap", k, r.detected, r.headerOk, r.payloadOk, "snr", r.snrDb.toFixed(1), "cfo", r.totalCfoHz.toFixed(2), (Date.now() - t) + " ms");
    if (k === "beacon") {
      check("cap beacon", r.headerOk && r.header.isBeacon && r.header.callsign === "OK1HRA" && r.header.beacon.grid === cap.grid &&
        r.header.beacon.caps === cap.caps && r.header.beacon.pwrDbm === cap.pwr_dbm, JSON.stringify(r.header));
    } else {
      const ok = r.payloadOk && C.toHex(r.payload) === cap.payload_hex && r.header.callsign === "OK1HRA-1" && r.header.seqNum === 77;
      check("cap " + k + " (" + cap.snr_db + " dB, " + cap.cfo_hz + " Hz)", ok,
        "det " + r.detected + " hdr " + r.headerOk + " pay " + r.payloadOk + " cfo " + r.totalCfoHz.toFixed(2));
      if (ok) check("cap " + k + " cfo estimate", Math.abs(r.totalCfoHz - cap.cfo_hz) < 1.0, r.totalCfoHz.toFixed(3));
    }
  }
}

// 2. JS loopback, every gear
const msg = new TextEncoder().encode("OHF loopback: the quick brown fox jumps over the lazy dog 0123456789 73");
const cases = [["G0", 2], ["G1", 4], ["G2", 10], ["G3", 14], ["G4", 18], ["G5", 22], ["G6", 27], ["G7", 31], ["N1", 6], ["N2", 11], ["N3", 15]];
for (const [gid, snr] of cases) {
  if (!want("loop-" + gid)) continue;
  const t = Date.now();
  const tx = P.encodeBurst(msg, {gearId: gid, callsign: "OK1HRA-7", seqNum: 4242, rv: 0});
  const audio = toAudio(tx.bb, 16000, snr, 17.5, 0.4);
  const r = rx.decodeBaseband(D.audioToBaseband(audio, 16000, C.CARRIER_HZ), {});
  log("loop", gid, snr + " dB", r.payloadOk, "snr", r.snrDb.toFixed(1), "evm", r.evmDb.toFixed(1), (Date.now() - t) + " ms");
  check("loopback " + gid + " @" + snr + " dB", r.payloadOk && new TextDecoder().decode(r.payload) === new TextDecoder().decode(msg),
    "det " + r.detected + " hdr " + r.headerOk + " cfo " + r.totalCfoHz.toFixed(2) + " snr " + r.snrDb.toFixed(1));
}

// 3. streaming detector on a continuous stream with two bursts (wide + narrow slot)
if (want("stream")) {
  const fsA = 16000;
  const det = new D.MultiSlotDetector({fsAudio: fsA, narrowSlotsHz: D.DEFAULT_NARROW_SLOTS_HZ});
  const txW = P.encodeBurst(msg, {gearId: "G2", callsign: "OK1HRA", seqNum: 1, rv: 0});
  const txN = P.encodeBurst(msg.slice(0, 20), {gearId: "N1", callsign: "OK1HRA", seqNum: 2, rv: 0});
  const aW = toAudio(txW.bb, fsA, 15, 5, 0.8);
  // narrow burst in the 1150 Hz slot: shift by -350 Hz
  const aN0 = toAudio(txN.bb, fsA, 12, -350 + 3, 0.8);
  const stream = new Float64Array(aW.length + aN0.length);
  stream.set(aW); stream.set(aN0, aW.length);
  const got = [];
  const chunk = 320;
  for (let i = 0; i < stream.length; i += chunk) got.push(...det.push(stream.subarray(i, i + chunk)));
  for (let i = 0; i < 3 * fsA; i += chunk) got.push(...det.push(new Float64Array(chunk)));
  log("stream packets", got.map(p => p.modeHint + "@" + p.carrierHz + " hdr " + p.headerPrecheckOk));
  const decoded = got.map(p => {
    const bb = D.audioToBaseband(p.samples, p.fsHz, p.carrierHz);
    return rx.decodeBaseband(bb, {mode: p.modeHint, carrierHz: p.carrierHz});
  });
  check("stream wide burst framed+decoded", decoded.some(r => r.payloadOk && r.header.gearId === "G2"), JSON.stringify(got.map(p => p.modeHint + "@" + p.carrierHz)));
  check("stream narrow slot 1150 framed+decoded", decoded.some((r, i) => r.payloadOk && r.header.gearId === "N1" && got[i].carrierHz === 1150),
    JSON.stringify(got.map(p => p.modeHint + "@" + p.carrierHz)));
}

// 4. IR-HARQ repair
if (want("harq")) {
  const h = new D.HarqRx();
  const big = new Uint8Array(200); for (let i = 0; i < big.length; i++) big[i] = (i * 37 + 11) & 0xFF;
  const snr = 14.5;   // below the G4 RV0 waterfall, above the joint RV0+RV1 one
  let firstOk = null, combined = null;
  for (let attempt = 0; attempt < 4 && !combined; attempt++) {
    const r0 = h.decodeBaseband(D.audioToBaseband(toAudio(P.encodeBurst(big, {gearId: "G4", callsign: "OK1HRA", seqNum: 900 + attempt, rv: 0}).bb, 16000, snr - 4, 0, 0.3), 16000), {mode: "wide"});
    if (r0.payloadOk) { firstOk = true; continue; }
    if (!r0.headerOk) continue;
    check("harq rv0 asks for rv1", r0.nextRvNeeded === 1, "next " + r0.nextRvNeeded);
    const r1 = h.decodeBaseband(D.audioToBaseband(toAudio(P.encodeBurst(big, {gearId: "G4", callsign: "OK1HRA", seqNum: 900 + attempt, rv: 1}).bb, 16000, snr, 0, 0.3), 16000), {mode: "wide"});
    combined = r1;
  }
  check("harq rv0+rv1 combined decode", combined && combined.payloadOk && combined.harqCombined, combined ? "rv " + combined.rv + " ok " + combined.payloadOk + " next " + combined.nextRvNeeded : "no failing rv0 (" + firstOk + ")");
}

console.log(pass + "/" + (pass + fail) + " checks passed (" + ((Date.now() - t0) / 1000).toFixed(1) + " s)");
process.exit(fail ? 1 : 0);
