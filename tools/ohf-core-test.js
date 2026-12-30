#!/usr/bin/env node
// Bit-exactness of data/ohf-core.js + ohf-phy.js (TX) against open-hf-2800's
// own golden vectors (tools/fixtures/ohf/golden_l1_l2_v2.json, copied verbatim
// from upstream native/test_vectors at v0.6.1-beta.3, 50a75f4: every gear incl.
// the split-geometry N0/N1H/N2H/N4/N5, the two Compact Narrow Short-SACKs) and
// the extra tables tools/ohf-export-vectors.py writes (ohf-extra.json).
"use strict";
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const C = require("../data/ohf-core.js");
const P = require("../data/ohf-phy.js");

const FIX = path.join(__dirname, "fixtures", "ohf");
const gold = JSON.parse(fs.readFileSync(path.join(FIX, "golden_l1_l2_v2.json"), "utf8"));
const gold1 = JSON.parse(fs.readFileSync(path.join(FIX, "golden_l1_v2_vectors.json"), "utf8"));
const extraPath = path.join(FIX, "ohf-extra.json");
const extra = fs.existsSync(extraPath) ? JSON.parse(fs.readFileSync(extraPath, "utf8")) : null;

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++;
  else { fail++; console.log("FAIL " + name + (detail ? ": " + detail : "")); }
}
const sha = buf => crypto.createHash("sha256").update(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)).digest("hex");

// np.round(x*1e6).astype(int64), column_stack(re, im) -> sha256
function shaComplex(c) {
  const n = c.re.length, q = new BigInt64Array(2 * n);
  const rnd = v => { const x = v * 1e6, f = Math.floor(x), d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };
  for (let i = 0; i < n; i++) { q[2 * i] = BigInt(rnd(c.re[i])); q[2 * i + 1] = BigInt(rnd(c.im[i])); }
  return sha(q);
}

// LDPC
for (const [rate, v] of Object.entries(gold.ldpc)) {
  const code = C.getLdpc(rate);
  const info = new Uint8Array(code.kBits);
  for (let i = 0; i < code.kBits; i++) info[i] = ((i * 7 + 3) >> 2) & 1;
  const bytes = C.bitsToBytes(code.encode(info));
  check("ldpc " + rate + " n/k", code.nBits === v.n_bits && code.kBits === v.k_bits);
  check("ldpc " + rate + " coded", C.toHex(bytes) === v.coded_hex);
  check("ldpc " + rate + " sha", sha(bytes) === v.coded_sha256);
}
// HARQ
for (const [rate, rvs] of Object.entries(gold.harq)) {
  const codec = C.getHarq(rate);
  const info = new Uint8Array(codec.kBits);
  for (let i = 0; i < codec.kBits; i++) info[i] = ((i * 11 + 5) >> 1) & 1;
  for (const [rvk, v] of Object.entries(rvs)) {
    const cb = codec.encodeRv(info, +rvk.slice(2)), raw = C.bitsToBytes(cb);
    check("harq " + rate + " " + rvk, cb.length === v.n_bits && sha(raw) === v.sha256 && C.toHex(raw.slice(0, 16)) === v.prefix_hex);
  }
}
// interleavers
for (const [k, v] of Object.entries(gold.interleavers)) {
  const m = /^N(\d+)_tag(\d+)$/.exec(k), {perm} = C.interleaver(+m[1], +m[2]);
  check("ilv " + k, sha(new Int32Array(perm)) === v.sha256 && Array.from(perm.slice(0, 16)).join() === v.first_16.join());
}
// filler
for (const [k, hex] of Object.entries(gold.filler)) check("filler " + k, C.toHex(C.bitsToBytes(C.fillerBits(128, +k.slice(2)))) === hex);
// preambles
check("preamble wide", shaComplex(C.preambleSymbols(false)) === gold.preambles.wide_sha256);
check("preamble narrow", shaComplex(C.preambleSymbols(true)) === gold.preambles.narrow_sha256);
// header callsign field vs L2 8-byte packer happen to share the format for these
for (const [name, h] of Object.entries(gold.l1_headers)) {
  const hdr = {gearId: h.gear_id, narrow: h.narrow_mode, nPayloadBlocks: h.n_payload_blocks, payloadLen: h.payload_len,
    callsign: h.callsign, seqNum: h.seq_num, rv: h.rv, isBeacon: h.is_beacon,
    beacon: h.beacon && {grid: h.beacon.grid, pwrDbm: h.beacon.pwr_dbm, caps: h.beacon.caps, beaconSeq: h.beacon.beacon_seq}};
  const raw = C.packHeader(hdr);
  check("hdr pack " + name, C.toHex(raw) === h.hex, C.toHex(raw) + " vs " + h.hex);
  const back = C.unpackHeader(C.fromHex(h.hex));
  check("hdr unpack " + name, back && back.callsign === h.callsign && back.gearId === h.gear_id && back.seqNum === (h.is_beacon ? h.beacon.beacon_seq : h.seq_num) &&
    (!h.is_beacon || (back.beacon.grid === h.beacon.grid && back.beacon.caps === h.beacon.caps && back.beacon.pwrDbm === h.beacon.pwr_dbm)),
    JSON.stringify(back));
}
// constellations vs upstream point tables
if (extra) {
  for (const [name, t] of Object.entries(extra.constellations)) {
    const c = C.getConstellation(name);
    let maxErr = 0;
    for (let i = 0; i < t.re.length; i++) maxErr = Math.max(maxErr, Math.abs(c.re[i] - t.re[i]), Math.abs(c.im[i] - t.im[i]));
    check("const " + name, c.order === t.re.length && maxErr < 1e-12, "maxErr " + maxErr);
  }
  const d = extra.demap_16apsk;
  const llr = C.demapLlr({re: Float64Array.from(d.y_re), im: Float64Array.from(d.y_im)}, d.nvar, C.getConstellation("16apsk"));
  let me = 0; d.llr.forEach((x, i) => { me = Math.max(me, Math.abs(x - llr[i])); });
  check("demap 16apsk", me < 1e-9, "maxErr " + me);
  for (const [rate, v] of Object.entries(extra.ldpc_decode)) {
    const r = C.getLdpc(rate).decode(Float64Array.from(v.llr), 15);
    check("ldpc decode " + rate, C.toHex(C.bitsToBytes(r.coded)) === v.decoded_hex && r.converged === v.converged,
      "conv " + r.converged + "/" + v.converged);
  }
}
// full TX bursts, baseband hash (all gears, rv0 + rv1)
const msg = Buffer.from("CQ CQ DE NT7S OPEN-HF-2800 L1 V2 GOLDEN VECTOR 73");
for (const [k, v] of Object.entries(gold.bursts)) {
  const [gid, rvs] = k.split("_");
  const tx = P.encodeBurst(new Uint8Array(msg), {gearId: gid, callsign: "NT7S-7", seqNum: 1234, rv: +rvs.slice(2)});
  check("burst " + k + " header", C.toHex(C.packHeader(tx.header)) === v.header_hex);
  check("burst " + k + " blocks/len", tx.header.nPayloadBlocks === v.n_payload_blocks && tx.bb.re.length === v.n_bb_samples,
    tx.header.nPayloadBlocks + "/" + tx.bb.re.length);
  check("burst " + k + " bb sha", shaComplex(tx.bb) === v.bb_sha256);
  const est = P.burstSeconds(gid, msg.length, +rvs.slice(2));
  check("burst " + k + " airtime", Math.abs(est - tx.durationSec) < 1e-9, est + " vs " + tx.durationSec);
}
// v0.6.1-beta.3: the Compact Narrow Short-SACKs (export_golden_vectors.py 5a)
const SS_VEC = {
  fast_qpsk: {sessionId: 0x5150, ackSeq: 73, ok: true, nextRv: 0, subCount: 5, ackBitmap: 0, recGear: "N2H", snrDb: 13.5, evmDb: -16.5, robust: false},
  robust_bpsk: {sessionId: 0xBEEF, ackSeq: 421, ok: false, nextRv: 1, subCount: 6, ackBitmap: 0x2D, recGear: "N0", snrDb: 2.5, evmDb: -4.0, robust: true},
};
for (const [k, ss] of Object.entries(SS_VEC)) {
  const v = gold.short_sacks[k], packed = C.packShortSack(ss);
  check("short-sack " + k + " packed", C.toHex(packed) === v.packed_hex, C.toHex(packed));
  const back = C.unpackShortSack(packed);
  check("short-sack " + k + " unpacks", back && back.sessionId === ss.sessionId && back.ackSeq === ss.ackSeq && back.ok === ss.ok &&
    back.nextRv === ss.nextRv && back.subCount === ss.subCount && back.ackBitmap === ss.ackBitmap && back.recGear === ss.recGear &&
    back.robust === ss.robust && back.snrDb === ss.snrDb && back.evmDb === ss.evmDb, JSON.stringify(back));
  const tx = P.encodeNarrowShortSack(ss);
  check("short-sack " + k + " bb length", tx.bb.re.length === v.n_bb_samples, tx.bb.re.length);
  check("short-sack " + k + " bb sha", shaComplex(tx.bb) === v.bb_sha256);
}
// short_sack_pack_unpack_and_waveform_round_trip: every gear, a flipped bit fails CRC-24Q
for (let i = 0; i < C.GEAR_IDS.length; i++) {
  const ss = {sessionId: (0x1234 ^ (i * 37)) & 0xFFFF, ackSeq: 0x0555 + i, ok: i % 2 === 0, nextRv: i & 3, subCount: i % 9,
    ackBitmap: (i * 17) & 0xFF, recGear: C.GEAR_IDS[i], snrDb: -10 + i * 2.5, evmDb: -25.5 + i * 1.5, robust: i % 3 === 0};
  const raw = C.packShortSack(ss), u = C.unpackShortSack(raw);
  const ok = u && u.sessionId === ss.sessionId && u.ackSeq === ss.ackSeq && u.ok === ss.ok && u.nextRv === ss.nextRv && u.subCount === ss.subCount &&
    u.ackBitmap === ss.ackBitmap && u.recGear === (ss.recGear === "G1H" ? "G1" : ss.recGear) && u.robust === ss.robust && Math.abs(u.snrDb - ss.snrDb) <= 0.51 && Math.abs(u.evmDb - ss.evmDb) <= 0.51;
  const bad = Uint8Array.from(raw); bad[i % 12] ^= 0x04;
  check("short-sack round trip " + C.GEAR_IDS[i], ok && C.unpackShortSack(bad) === null, JSON.stringify(u));
}
check("short-sack: 0xFF = no SNR / EVM, EVM > 0 not sent", (() => {
  const u = C.unpackShortSack(C.packShortSack({sessionId: 1, ackSeq: 2, ok: true, nextRv: 0, subCount: 0, ackBitmap: 0, recGear: "G0", snrDb: null, evmDb: 1.0}));
  return u && u.snrDb === null && u.evmDb === null;
})());
// gears 11..15 in the header's 4-bit field, the payload geometry; v0.7.0's G1H: 8 without the narrow flag
check("gear ids 0..16", C.GEAR_IDS.length === 17 && ["N0", "N1H", "N2H", "N4", "N5", "G1H"].every((g, i) => C.GEAR_IDS[11 + i] === g));
{
  const H = {gearId: "G1H", narrow: false, nPayloadBlocks: 9, payloadLen: 49, callsign: "NT7S-2", seqNum: 1234, rv: 0, isBeacon: false};
  const raw = C.packHeader(H), n1 = C.unpackHeader(C.packHeader(Object.assign({}, H, {gearId: "N1", narrow: true})));
  check("G1H: 8 without the narrow flag, N1 with it", (raw[1] & 0x4F) === 0x08 && C.unpackHeader(raw).gearId === "G1H" && n1.gearId === "N1");
  // a gear of the other width is no header (GearId::from_wire): every 4 bits, both flags, the CRC right
  const bad = [];
  for (let wi = 0; wi < 16; wi++) for (const narrow of [false, true]) {
    const b = raw.slice();
    b[1] = wi | (narrow ? 0x40 : 0);
    const c = C.crc24q(b.subarray(0, 15));
    b[15] = c >> 16 & 255; b[16] = c >> 8 & 255; b[17] = c & 255;
    const u = C.unpackHeader(b), want = narrow ? (wi === 0 || wi >= 8 ? C.GEAR_IDS[wi] : null) : (wi >= 1 && wi <= 7 ? C.GEAR_IDS[wi] : wi === 8 ? "G1H" : null);
    if ((u ? u.gearId : null) !== want) bad.push([wi, narrow, u && u.gearId]);
  }
  check("header: the gear with its width", !bad.length, JSON.stringify(bad));
}
check("payload geometry", ["N0", "N2H", "N1H", "N4", "N5", "N1", "G4"].map(g => C.payloadGeom(g).nData).join() === "32,40,48,48,48,24,96");

// beacons from the bench golden file
for (const k of ["narrow_beacon", "wide_beacon"]) {
  const v = gold1.bursts[k];
  if (!v) continue;
  const tx = P.encodeBeacon({narrow: k.startsWith("narrow"), callsign: "NT7S/P", grid: "CN85kc", pwrDbm: 37, caps: 0x83, seqNum: 42});
  const hexOk = C.toHex(C.packHeader(tx.header)) === v.header_hex;
  check("beacon " + k + " header", hexOk, C.toHex(C.packHeader(tx.header)) + " vs " + v.header_hex);
  if (hexOk) check("beacon " + k + " bb sha", shaComplex(tx.bb) === v.bb_sha256);
}
// CRC sanity
check("crc32", C.crc32(new TextEncoder().encode("123456789")) === 0xCBF43926);
check("crc16", C.crc16ccitt(new TextEncoder().encode("123456789")) === 0x29B1);
check("crc24q", C.crc24q(new TextEncoder().encode("123456789")) === 0x21CF02);  // upstream init 0xB704CE, not the RTCM 0
// FFT round trip, odd sizes
for (const n of [40, 128, 300]) {
  const x = C.cplx(n); for (let i = 0; i < n; i++) { x.re[i] = Math.sin(i * 0.37); x.im[i] = Math.cos(i * 1.1); }
  const y = C.fft(C.fft(x, false), true);
  let e = 0; for (let i = 0; i < n; i++) e = Math.max(e, Math.abs(y.re[i] - x.re[i]), Math.abs(y.im[i] - x.im[i]));
  check("fft roundtrip " + n, e < 1e-9, "err " + e);
}

console.log(pass + "/" + (pass + fail) + " checks passed");
process.exit(fail ? 1 : 0);
