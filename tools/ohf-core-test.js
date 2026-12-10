#!/usr/bin/env node
// Bit-exactness of data/ohf-core.js + ohf-phy.js (TX) against open-hf-2800's
// own golden vectors (tools/fixtures/ohf/golden_l1_l2_v2.json, copied verbatim
// from upstream native/test_vectors at commit 5ae4fb7) and the extra tables
// tools/ohf-export-vectors.py writes (ohf-extra.json).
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
