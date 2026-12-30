#!/usr/bin/env node
// Receiver checks for data/ohf-demod.js:
//  1. decode upstream-generated synthetic 16 kHz captures (tools/fixtures/ohf/ohf-extra.json,
//     written by tools/ohf-export-vectors.py from the pinned open-hf-2800 checkout);
//  2. JS TX -> AWGN + CFO -> JS RX loopback for every gear;
//  3. the streaming multi-slot detector finds and frames bursts in 20 ms chunks;
//  4. IR-HARQ: a too-noisy RV0 fails, RV1 repair decodes from the combined soft buffer;
//  5. v0.5.3's narrow UW channel estimate (upstream's own test): the SNR without the LS
//     noise's bias, the empty taps shrunk, two real paths kept;
//  6. v0.6.1-beta.3 (50a75f4): the split-geometry gears N0/N1H/N2H/N4/N5 at upstream's SNRs and
//     N2H's RV0+RV1 combining, the Compact Narrow Short-SACK through HarqRx (the short capture's
//     fast path, the long one's fallback leaving the header Chase buffer as it was) and through
//     the streaming detector (its early exit, a narrow burst 0.68 s after it on the same slot),
//     a wide G4 through a sharp 2.4 kHz SSB filter rescued by the preamble's 25-tap CIR (PRE25).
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

// 6. v0.6.1-beta.3: narrow_v2_gears_encode_decode_and_harq_combine_within_500hz_mask
const rbytes = n => Uint8Array.from({length: n}, () => Math.floor(rnd() * 256));
const sameBytes = (a, b) => Boolean(a && b && a.length === b.length && a.every((v, i) => v === b[i]));
for (const [gid, len, snr] of [["N0", 140, 0], ["N1H", 220, 6], ["N2H", 300, 10], ["N4", 380, 14], ["N5", 480, 19]]) {
  if (!want("loop-" + gid)) continue;
  const pay = rbytes(len), t = Date.now();
  const tx = P.encodeBurst(pay, {gearId: gid, callsign: "NT7S", seqNum: 77, rv: 0});
  const r = new D.HarqRx().decodeBaseband(D.audioToBaseband(toAudio(tx.bb, 16000, snr, 17.5, 0.4), 16000, C.CARRIER_HZ), {mode: "narrow"});
  log("loop", gid, snr + " dB", r.payloadOk, "snr", r.snrDb.toFixed(1), "evm", r.evmDb.toFixed(1), (Date.now() - t) + " ms");
  check(`loopback ${gid} ${len} B @${snr} dB (${tx.header.nPayloadBlocks} blocks of ${C.payloadGeom(gid).nData}/16)`,
    r.headerOk && r.header.gearId === gid && r.payloadOk && sameBytes(r.payload, pay), "hdr " + r.headerOk + " snr " + r.snrDb.toFixed(1));
}
if (want("harq-N2H")) {
  let combined = null, firstOk = 0;
  for (let attempt = 0; attempt < 4 && !combined; attempt++) {
    const h = new D.HarqRx(), pay = rbytes(300);
    const enc = rv => P.encodeBurst(pay, {gearId: "N2H", callsign: "K5PO", seqNum: 91 + attempt, rv}).bb;
    const r0 = h.decodeBaseband(D.audioToBaseband(toAudio(enc(0), 16000, 0.5, 0, 0.4), 16000), {mode: "narrow"});
    if (r0.payloadOk) { firstOk++; continue; }
    if (!r0.headerOk) continue;
    const r1 = h.decodeBaseband(D.audioToBaseband(toAudio(enc(1), 16000, 0.5, 0, 0.4), 16000), {mode: "narrow"});
    combined = Object.assign(r1, {want: pay});
  }
  check("harq N2H rv0 @+0.5 dB fails, rv0+rv1 combined decode", Boolean(combined && combined.payloadOk && combined.harqCombined && sameBytes(combined.payload, combined.want)),
    combined ? "ok " + combined.payloadOk + " rvs " + combined.harqRvCount : "no failing rv0 (" + firstOk + " decoded alone)");
}

// the Compact Narrow Short-SACK (short_sack_pack_unpack_and_waveform_round_trip)
const ssOf = robust => ({sessionId: robust ? 0xBEEF : 0x5150, ackSeq: robust ? 421 : 73, ok: !robust, nextRv: robust ? 1 : 0, subCount: robust ? 6 : 5,
  ackBitmap: robust ? 0x2D : 0, recGear: robust ? "N0" : "N2H", snrDb: robust ? 2.5 : 13.5, evmDb: robust ? -4.0 : -16.5, robust});
const ssSame = (a, b) => Boolean(a && ["sessionId", "ackSeq", "ok", "nextRv", "subCount", "ackBitmap", "recGear", "snrDb", "evmDb", "robust"].every(k => a[k] === b[k]));
if (want("short-sack")) {
  for (const [robust, snr] of [[false, -3], [true, -6]]) {
    const name = robust ? "robust pi/2-BPSK" : "fast QPSK", ss = ssOf(robust), tx = P.encodeNarrowShortSack(ss);
    const h = new D.HarqRx();
    const r = h.decodeBaseband(D.audioToBaseband(toAudio(tx.bb, 16000, snr, 18.5, 0.4), 16000), {mode: "narrow"});
    check(`short-sack ${name} @${snr} dB + 18.5 Hz (short capture)`, r.payloadOk && ssSame(r.shortSack, ss) && r.payload.length === 0 && r.header && r.header.callsign === "" &&
      r.header.seqNum === ss.ackSeq && Math.abs(r.totalCfoHz - 18.5) < 2, JSON.stringify(r.shortSack) + " cfo " + r.totalCfoHz.toFixed(2));
    // a capture long enough for a 24-block header: the header fails, the Short-SACK decodes and
    // the slot's header Chase buffer is left as it was (empty here, a stale entry restored)
    const r2 = h.decodeBaseband(D.audioToBaseband(toAudio(tx.bb, 16000, snr, 18.5, 1.6), 16000), {mode: "narrow"});
    check(`short-sack ${name} long capture: fallback after the header, no header LLRs kept`, r2.payloadOk && ssSame(r2.shortSack, ss) && h.hdrSoft.size === 0,
      "ok " + r2.payloadOk + " hdrSoft " + h.hdrSoft.size);
    const key = "n" + Math.round(C.CARRIER_HZ / 50), staleEntry = {ts: h.now(), llr: new Float64Array(C.getLdpc("1/4").nBits)};
    h.hdrSoft.set(key, [staleEntry]);
    const r3 = h.decodeBaseband(D.audioToBaseband(toAudio(tx.bb, 16000, snr + 6, 0, 1.6), 16000), {mode: "narrow"});
    const kept = h.hdrSoft.get(key);
    check(`short-sack ${name} long capture: a stale header entry restored`, r3.payloadOk && ssSame(r3.shortSack, ss) && kept && kept.length === 1 && kept[0] === staleEntry,
      "ok " + r3.payloadOk + " entries " + (kept ? kept.length : 0));
  }
}
if (want("stream-ss")) {
  // streaming_detector_early_exits_short_sack_and_frames_narrow_v2_gears, at 16 kHz
  const fsA = 16000;
  const run = audio => {
    const det = new D.StreamingDetector({fsAudio: fsA, carrierHz: C.CARRIER_HZ, checkNarrowEvery: 1, enableWide: false, enableNarrow: true});
    const stream = new Float64Array(Math.round(0.5 * fsA) + audio.length + Math.round(1.5 * fsA));
    stream.set(audio, Math.round(0.5 * fsA));
    const pk = [];
    for (let i = 0; i < stream.length; i += 800) pk.push(...det.push(stream.subarray(i, i + 800)));
    return pk;
  };
  for (const [robust, maxSec] of [[false, 2.1], [true, 2.5]]) {
    const ss = Object.assign(ssOf(robust), {sessionId: 0x4242, ackSeq: 19, ok: true, nextRv: 0, subCount: 5, ackBitmap: 0, recGear: "N1H", snrDb: 11.5, evmDb: -14.0});
    const pk = run(toAudio(P.encodeNarrowShortSack(ss).bb, fsA, 12, 4, 0));
    const dur = pk.length ? pk[0].samples.length / fsA : 0;
    const r = pk.length ? new D.HarqRx().decodeBaseband(D.audioToBaseband(pk[0].samples, fsA, C.CARRIER_HZ), {mode: "narrow"}) : null;
    check(`stream short-sack ${robust ? "robust" : "fast"}: one packet <= ${maxSec} s, decoded`, pk.length === 1 && dur <= maxSec && r && ssSame(r.shortSack, ss),
      pk.length + " packets, " + dur.toFixed(2) + " s");
  }
  for (const gid of ["N1H", "N2H"]) {
    const pay = Uint8Array.from({length: 260}, (_, i) => (i * 37 + 13) & 0xFF);
    const pk = run(toAudio(P.encodeBurst(pay, {gearId: gid, callsign: "NT7S", seqNum: 55, rv: 0}).bb, fsA, 20, 4, 0));
    const r = pk.length ? new D.HarqRx().decodeBaseband(D.audioToBaseband(pk[0].samples, fsA, C.CARRIER_HZ), {mode: "narrow"}) : null;
    check(`stream ${gid} 260 B framed whole (payload geometry)`, pk.length === 1 && r && r.payloadOk && sameBytes(r.payload, pay), pk.length + " packets");
  }
  // a Short-SACK and, 0.68 s after it, a narrow data burst in the same 1150 Hz slot: both come out
  const det = new D.MultiSlotDetector({fsAudio: fsA, narrowSlotsHz: D.DEFAULT_NARROW_SLOTS_HZ});
  const ssA = toAudio(P.encodeNarrowShortSack(ssOf(false)).bb, fsA, 14, -350 + 2, 0);
  const pay = rbytes(40), nA = toAudio(P.encodeBurst(pay, {gearId: "N1", callsign: "NT7S", seqNum: 74, rv: 0}).bb, fsA, 14, -350 + 2, 0);
  const lead = Math.round(0.8 * fsA), gap = Math.round(0.68 * fsA), stream = new Float64Array(lead + ssA.length + gap + nA.length + 3 * fsA);
  stream.set(ssA, lead); stream.set(nA, lead + ssA.length + gap);
  for (let i = 0; i < stream.length; i++) stream[i] += 0.005 * gauss();
  const got = [];
  for (let i = 0; i < stream.length; i += 320) got.push(...det.push(stream.subarray(i, i + 320)));
  const h = new D.HarqRx(), dec = got.map(p => h.decodeBaseband(D.audioToBaseband(p.samples, p.fsHz, p.carrierHz), {mode: p.modeHint, carrierHz: p.carrierHz}));
  check("stream short-sack then a narrow burst 0.68 s later, same slot: both decoded",
    dec.some((r, i) => got[i].carrierHz === 1150 && ssSame(r.shortSack, ssOf(false))) &&
    dec.some((r, i) => got[i].carrierHz === 1150 && r.payloadOk && !r.shortSack && sameBytes(r.payload, pay)),
    JSON.stringify(got.map((p, i) => p.carrierHz + ":" + (p.samples.length / fsA).toFixed(2) + "s:" + (dec[i].shortSack ? "SS" : dec[i].payloadOk ? "OK" : dec[i].headerOk ? "HDR" : "-"))));
}
if (want("pre25")) {
  // sharp_2400hz_ssb_filter_g4_decodes_via_preamble_cir: HB9AK-13's measured ~2.4 kHz SSB filter
  // (lags -3..+15 at 2400 Bd); the 15-tap UW estimate alone walls at -9.4 dB EVM, noiseless
  const TAPS = [[-3, .00026, -9.6], [-2, .00073, -69.9], [-1, .00318, -69.3], [0, .00673, -81.6], [1, .00089, -67.0], [2, .00334, 91.1], [3, .00284, -85.2],
    [4, .00138, 95.5], [5, .00025, -103.2], [6, .00039, -125.2], [7, .00086, 72.1], [8, .00104, -86.1], [9, .00077, 93.4], [10, .00091, -99.0],
    [11, .00090, 87.1], [12, .00061, -84.3], [13, .00054, 106.3], [14, .00061, -58.3], [15, .00078, 113.6]];
  const sps = C.modeGeom(false).sps, norm = 1 / Math.sqrt(TAPS.reduce((a, t) => a + t[1] * t[1], 0));
  const filt = x => {
    const n = x.re.length + 16 * sps, y = C.cplx(n);
    for (const [lag, mag, deg] of TAPS) {
      const cr = mag * norm * Math.cos(deg * Math.PI / 180), ci = mag * norm * Math.sin(deg * Math.PI / 180), d = lag * sps;
      for (let i = Math.max(0, d); i < Math.min(n, x.re.length + d); i++) { const s = i - d; y.re[i] += cr * x.re[s] - ci * x.im[s]; y.im[i] += cr * x.im[s] + ci * x.re[s]; }
    }
    return y;
  };
  const channel = (x, snr) => {   // upstream's: 2400 zero samples each side, AWGN in 2400 Hz
    const n = x.re.length + 4800, y = C.cplx(n); y.re.set(x.re, 2400); y.im.set(x.im, 2400);
    if (snr != null) {
      let p = 0; for (let i = 0; i < x.re.length; i++) p += x.re[i] * x.re[i] + x.im[i] * x.im[i];
      const sdv = Math.sqrt(p / x.re.length * (C.FS_BB / 2400) / Math.pow(10, snr / 10) / 2);
      for (let i = 0; i < n; i++) { y.re[i] += sdv * gauss(); y.im[i] += sdv * gauss(); }
    }
    return y;
  };
  const pay = rbytes(1200), f = filt(P.encodeBurst(pay, {gearId: "G4", callsign: "HB9AK-13", seqNum: 58409, rv: 0}).bb);
  const r0 = new D.HarqRx().decodeBaseband(channel(f, null), {mode: "wide"});
  check("pre25: G4 1200 B through a sharp 2.4 kHz SSB filter, noiseless, EVM < -25 dB", r0.payloadOk && sameBytes(r0.payload, pay) && r0.evmDb < -25, "evm " + r0.evmDb.toFixed(2));
  check("pre25: its channel profile has both edges down", D.hasBothEdges(r0.hProfileDb), JSON.stringify(r0.hProfileDb));
  const r16 = new D.HarqRx().decodeBaseband(channel(f, 16), {mode: "wide"});
  check("pre25: the same at +16 dB", r16.payloadOk && sameBytes(r16.payload, pay), "evm " + r16.evmDb.toFixed(2));
}

// 5. narrow UW estimate (upstream 57656a8: bench/tests/test_wave3_l1_v2.py, equalizer.rs):
// 16-symbol UW + 24 BPSK symbols a block through a fixed CIR + AWGN
if (want("narrow-uw")) {
  const nBlocks = 24, nData = 24, nUw = 16, lPre = 2, lPost = 3, nTaps = lPre + lPost + 1;
  const stream = (taps, snrDb) => {
    const uw = C.zadoffChu(nUw, C.ZC_ROOT), n = nUw + nBlocks * (nData + nUw);
    const tr = new Float64Array(n), ti = new Float64Array(n);
    let p = 0;
    for (let i = 0; i < nUw; i++, p++) { tr[p] = uw.re[i]; ti[p] = uw.im[i]; }
    for (let b = 0; b < nBlocks; b++) {
      for (let i = 0; i < nData; i++, p++) tr[p] = rnd() < 0.5 ? -1 : 1;
      for (let i = 0; i < nUw; i++, p++) { tr[p] = uw.re[i]; ti[p] = uw.im[i]; }
    }
    const rx = {re: new Float64Array(n), im: new Float64Array(n)};
    let pw = 0;
    for (const [lag, hr, hi] of taps) {
      pw += hr * hr + hi * hi;
      for (let i = lag; i < n; i++) { rx.re[i] += hr * tr[i - lag] - hi * ti[i - lag]; rx.im[i] += hr * ti[i - lag] + hi * tr[i - lag]; }
    }
    const sd = Math.sqrt(pw / Math.pow(10, snrDb / 10) / 2);
    for (let i = 0; i < n; i++) { rx.re[i] += sd * gauss(); rx.im[i] += sd * gauss(); }
    return rx;
  };
  const tapPower = e => e.hUws.map(h => Array.from({length: nTaps}, (_, t) => h.re[t] * h.re[t] + h.im[t] * h.im[t]));
  let snrSum = 0, mainP = 0, sideP = 0;
  for (let s = 0; s < 16; s++) {
    const e = D.estimateUwCirs(stream([[0, 1, 0]], 2.0), nBlocks, nData, nUw, lPre, lPost);
    snrSum += e.snrDb;
    for (const row of tapPower(e)) row.forEach((v, t) => { if (t === lPre) mainP += v; else sideP += v; });
  }
  const mean = snrSum / 16, sideRel = sideP / (nTaps - 1) / Math.max(mainP, 1e-12);
  check("narrow UW: +2 dB AWGN's SNR unbiased (±1 dB)", Math.abs(mean - 2.0) < 1.0, mean.toFixed(2) + " dB");
  check("narrow UW: the empty taps shrunk (< 3 % of the main one)", sideRel < 0.03, sideRel.toFixed(4));
  const e2 = D.estimateUwCirs(stream([[0, Math.SQRT1_2, 0], [2, 0, Math.SQRT1_2]], 10.0), nBlocks, nData, nUw, lPre, lPost);
  const avg = new Array(nTaps).fill(0);
  for (const row of tapPower(e2)) row.forEach((v, t) => { avg[t] += v / (nBlocks + 1); });
  check("narrow UW: two paths kept, the other four taps shrunk",
    avg[2] > 0.35 && avg[4] > 0.35 && [0, 1, 3, 5].every(t => avg[t] < 0.02), avg.map(v => v.toFixed(3)).join(" "));
  log("narrow UW: mean SNR", mean.toFixed(2), "side", sideRel.toFixed(4), "taps", avg.map(v => v.toFixed(3)).join(" "));
}

// v0.6.0-beta.3 (#93, rig_and_busy_tests busy_excludes_ohfd_subband_only_when_configured_for_narrow_mode):
// a strong 2600 Hz OHFD beacon trips BUSY in wide mode, not with 2480-2720 Hz left out; QRM at 1150 Hz still does
for (const fs of [16000, 48000]) {
  const noise = n => Float64Array.from({length: n}, () => 0.01 * gauss());
  const tone = (hz, amp, n) => Float64Array.from({length: n}, (_, i) => 0.01 * gauss() + amp * Math.sin(2 * Math.PI * hz * i / fs));
  const det = new D.BusyDetector(fs);
  det.push(noise(3 * fs));
  const ohfd = tone(2600, 0.03, 2 * fs);
  det.push(ohfd);
  check(`busy ${fs / 1000}k: an OHFD beacon at 2600 Hz trips BUSY in wide mode`, det.isBusy);
  det.setExcludeBand([2480, 2720]);
  check(`busy ${fs / 1000}k: the guard band is set`, JSON.stringify(det.excludeBand) === "[2480,2720]");
  det.push(ohfd);
  check(`busy ${fs / 1000}k: not with 2480-2720 Hz left out (500 Hz slots stay free)`, !det.isBusy, det.levels());
  det.push(tone(1150, 0.03, 2 * fs));
  check(`busy ${fs / 1000}k: 1150 Hz QRM in slot 2 still trips it`, det.isBusy);
  det.setExcludeBand(null);
  check(`busy ${fs / 1000}k: null puts the whole passband back`, det.excludeBand === null);
  const quiet = new D.BusyDetector(fs);
  quiet.setExcludeBand([2480, 2720]);
  quiet.push(noise(3 * fs));
  const floorEx = quiet.levels().floorDb;
  check(`busy ${fs / 1000}k: noise reads the same with the band left out (mean square, ±1 dB)`, Math.abs(floorEx - 10 * Math.log10(1e-4)) < 1.0, floorEx.toFixed(2));
}

// On the air 2026-12-24 (IC-705, IC-7610): the receiver comes back from its own TX, or from a strong
// burst, through ~0.3 s of near silence. That dip must not become the noise floor.
{
  const fs = 8000, amp = 0.012, det = new D.BusyDetector(fs);
  const noise = (sec, a) => Float64Array.from({length: Math.round(sec * fs)}, (_, i) => (typeof a === "function" ? a(i / fs) : a) * gauss());
  const feed = x => { let busy = 0; for (let i = 0; i + 800 <= x.length; i += 800) { det.push(x.subarray(i, i + 800)); if (det.isBusy) busy += 0.1; } return busy; };
  feed(noise(4, amp));
  const before = det.levels().floorDb;
  let busy = 0;
  for (let k = 0; k < 4; k++) { feed(noise(0.4, t => amp * (0.02 + t))); busy += feed(noise(5, amp)); }
  check("busy: the fade-in after TX leaves the noise floor alone", Math.abs(det.levels().floorDb - before) < 1.5, [before, det.levels().floorDb]);
  check("busy: noise after the fade-in never reads BUSY", busy === 0, busy);
  feed(noise(3, amp / 10));
  check("busy: a band that really went quiet is followed within 3 s", det.levels().floorDb < before - 18, det.levels().floorDb);
  check("busy: a signal 10 dB over the new floor trips it", feed(noise(1.5, amp / 3)) > 0);
}

// v0.7.1-beta.2 (#140): a closed squelch leaves codec hum, not a quiet band
for (const [fs, exclude] of [[8000, null], [16000, [2480, 2720]]]) {
  const tag = `squelch ${fs / 1000}k${exclude ? " (OHFD left out)" : ""}`, det = new D.BusyDetector(fs);
  det.setExcludeBand(exclude);
  const mk = (sec, a, hum, hz) => Float64Array.from({length: Math.round(sec * fs)}, (_, i) => a * gauss() + hum * Math.sin(2 * Math.PI * hz * i / fs));
  const feed = x => { let busy = 0; const n = fs / 50; for (let i = 0; i + n <= x.length; i += n) { det.push(x.subarray(i, i + n)); if (det.isBusy) busy += 0.02; } return busy; };
  feed(mk(4, 0.012, 0, 0));
  const floor = det.levels().floorDb;
  const shut = feed(mk(30, 1e-7, 2e-4, 1000));
  check(`${tag}: 30 s shut moves no floor and reads clear`, shut === 0 && Math.abs(det.levels().floorDb - floor) < 0.5, [shut, floor, det.levels().floorDb]);
  check(`${tag}: opening again is not BUSY`, feed(mk(4, 0.012, 0, 0)) === 0, det.levels());
  feed(mk(6, 1.5e-4, 0, 0));
  check(`${tag}: a band that really went quiet is still followed`, det.levels().floorDb < floor - 25, det.levels().floorDb);
}

// what the link's steady-path classifier needs in a burst event, and where a burst is being received
{
  const M = require("../data/ohf-modem.js"), fs = 16000, down = a => Float64Array.from({length: Math.floor(a.length / 3)}, (_, i) => (a[3 * i] + a[3 * i + 1] + a[3 * i + 2]) / 3);
  for (const [gearId, hz, narrow] of [["G2", 1500, false], ["N1", 1150, true]]) {
    const rx = new M.Receiver({fsAudio: fs, sampleRate: fs, narrowSlotsHz: [600, 1150, 1700, 2250]});
    const x = down(M.encodeBurst(Uint8Array.from({length: 120}, (_, i) => (i * 73 + (i >> 2) * 31) & 255), {gearId, callsign: "NT7S", seqNum: 5, carrierHz: hz}).audio), all = new Float64Array(x.length + 2.5 * fs), got = [], spans = new Set();
    all.set(x, fs);
    for (let i = 0; i < all.length; i++) all[i] = 0.5 * all[i] + 1e-3 * gauss();
    for (let i = 0; i + 320 <= all.length; i += 320) {
      got.push(...rx.push(Float32Array.from(all.subarray(i, i + 320))));
      for (const b of rx.stats().activeBursts) spans.add(b.carrierHz + (b.narrow ? "n" : "w"));
    }
    const b = got.find(e => e.type === "burst" && e.payloadOk);
    check(`modem ${gearId}: the event has the channel's profile, Doppler, notches, blanker share`, b && Array.isArray(b.hProfileDb) && b.hProfileDb.length === 16 && b.dopplerHz >= 0 && b.dopplerHz < 1 && b.notches === 0 && b.blankedFraction === 0,
      b ? [b.hProfileDb, b.dopplerHz, b.notches, b.blankedFraction] : got.length);
    check(`modem ${gearId}: stats say where the burst is`, spans.size === 1 && spans.has(hz + (narrow ? "n" : "w")), [...spans].join());
  }
}

console.log(pass + "/" + (pass + fail) + " checks passed (" + ((Date.now() - t0) / 1000).toFixed(1) + " s)");
process.exit(fail ? 1 : 0);
