// OHF PHY: UW-SC-FDE burst modulator of open-hf-2800 (NT7S, MIT), ported
// from upstream commit 5ae4fb7 bench/open_hf_bench/modem.py and
// modem/open_hf_l2/phy_bridge.py; the receiver is ohf-demod.js. Pure
// computation on arrays -- no audio I/O; ohf-modem.js runs it in a Worker.
//
// TX: payload -> CRC-32 -> QC-LDPC (RV0..RV3) -> interleave -> filler ->
// constellation; header 18 B -> R=1/4 LDPC -> pi/2-BPSK; stream =
// preamble(256) + UW + [data block + UW]*; RRC at 19.2 kHz, unit RMS.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-core.js"));
  else root.OhfPhy = factory(root.OhfCore);
}(typeof globalThis === "object" ? globalThis : this, function (C) {
  "use strict";

  const TAG_HEADER = C.INTERLEAVER_TAG_HEADER;
  const tagForRv = rv => (rv & 3) + 1;

  // Coded payload bits for one RV, padded to whole blocks with LFSR filler.
  function payloadSymbols(payload, gear, rv) {
    const g = C.modeGeom(gear.narrow);
    const cst = C.getConstellation(gear.modulation);
    const codec = C.getHarq(gear.rate);
    const info = C.bytesToBits(C.packPayloadWithCrc32(payload));
    const K = codec.kBits, nCw = Math.max(1, Math.ceil(info.length / K));
    const per = codec.rvBitLength(rv), coded = new Uint8Array(nCw * per);
    for (let c = 0; c < nCw; c++) {
      const u = new Uint8Array(K);
      u.set(info.subarray(c * K, Math.min(info.length, (c + 1) * K)));
      coded.set(codec.encodeRv(u, rv), c * per);
    }
    const m = cst.bitsPerSymbol, total = coded.length;
    const nBlocks = Math.max(1, Math.ceil(Math.ceil(total / m) / g.nData));
    if (nBlocks > 255) throw new Error("payload of " + payload.length + " B needs " + nBlocks + " blocks in " + gear.id + " (max 255)");
    const slot = nBlocks * g.nData * m, bits = new Uint8Array(slot);
    const {perm} = C.interleaver(total, tagForRv(rv));
    for (let i = 0; i < total; i++) bits[i] = coded[perm[i]];
    if (slot > total) bits.set(C.fillerBits(slot - total, rv), total);
    return {syms: C.mapBits(bits, cst), nBlocks, nCw};
  }

  function headerSymbols(hdr) {
    const coded = C.getLdpc("1/4").encode(C.bytesToBits(C.packHeader(hdr)));
    const {perm} = C.interleaver(coded.length, TAG_HEADER);
    const bits = new Uint8Array(coded.length);
    for (let i = 0; i < coded.length; i++) bits[i] = coded[perm[i]];
    return C.mapBits(bits, C.getConstellation("pi2_bpsk"));
  }

  // preamble + UW + (block_i + UW) for all blocks
  function frameStream(narrow, dataSyms, nBlocks) {
    const g = C.modeGeom(narrow), pre = C.preambleSymbols(narrow), uw = C.zadoffChu(g.nUw, C.ZC_ROOT);
    const n = pre.re.length + g.nUw + nBlocks * (g.nData + g.nUw), out = C.cplx(n);
    let o = 0;
    const put = (src, a, len) => { for (let k = 0; k < len; k++, o++) { out.re[o] = src.re[a + k]; out.im[o] = src.im[a + k]; } };
    put(pre, 0, pre.re.length);
    put(uw, 0, g.nUw);
    for (let b = 0; b < nBlocks; b++) { put(dataSyms, b * g.nData, g.nData); put(uw, 0, g.nUw); }
    return out;
  }

  function shapeUnitRms(stream, narrow) {
    const g = C.modeGeom(narrow);
    const bb = C.rrcUpsample(stream, g.sps, g.alpha, C.RRC_SPAN);
    const trim = C.RRC_SPAN * g.sps, n = bb.re.length;
    let e = 0;
    for (let i = trim; i < n - trim; i++) e += bb.re[i] * bb.re[i] + bb.im[i] * bb.im[i];
    const rms = Math.sqrt(e / Math.max(1, n - 2 * trim)), s = 1 / Math.max(rms, 1e-12);
    for (let i = 0; i < n; i++) { bb.re[i] *= s; bb.im[i] *= s; }
    return bb;
  }

  function concatC(a, b) {
    const out = C.cplx(a.re.length + b.re.length);
    out.re.set(a.re, 0); out.re.set(b.re, a.re.length);
    out.im.set(a.im, 0); out.im.set(b.im, a.re.length);
    return out;
  }

  // HARQPhyModem.encode_harq_burst
  function encodeBurst(payload, opts) {
    opts = opts || {};
    const gear = C.GEARS[String(opts.gearId || "G4").toUpperCase()];
    if (!gear) throw new Error("unknown gear " + opts.gearId);
    const rv = opts.rv | 0;
    const g = C.modeGeom(gear.narrow);
    const pay = payloadSymbols(payload, gear, rv);
    const hdr = {gearId: gear.id, narrow: gear.narrow, nPayloadBlocks: pay.nBlocks, payloadLen: payload.length,
      callsign: opts.callsign || "NOCALL", seqNum: (opts.seqNum | 0) & 0xFFFF, rv, isBeacon: false};
    const hs = headerSymbols(hdr);
    if (hs.re.length !== g.hdrBlocks * g.nData) throw new Error("header symbol count mismatch");
    const stream = frameStream(gear.narrow, concatC(hs, pay.syms), g.hdrBlocks + pay.nBlocks);
    const bb = shapeUnitRms(stream, gear.narrow);
    return {header: hdr, bb, fsBb: C.FS_BB, durationSec: bb.re.length / C.FS_BB, nCw: pay.nCw};
  }

  // BenchModem.encode_beacon: header-only micro-beacon.
  function encodeBeacon(opts) {
    opts = opts || {};
    const narrow = opts.narrow !== false;
    const g = C.modeGeom(narrow);
    const beacon = {grid: opts.grid || "", pwrDbm: opts.pwrDbm == null ? 37 : opts.pwrDbm,
      caps: opts.caps | 0, beaconSeq: (opts.seqNum | 0) & 0xFF};
    const hdr = {gearId: narrow ? "G0" : "G1", narrow, nPayloadBlocks: 0, payloadLen: 0,
      callsign: opts.callsign || "NOCALL", seqNum: beacon.beaconSeq, rv: 0, isBeacon: true, beacon};
    const hs = headerSymbols(hdr);
    const bb = shapeUnitRms(frameStream(narrow, hs, g.hdrBlocks), narrow);
    return {header: hdr, bb, fsBb: C.FS_BB, durationSec: bb.re.length / C.FS_BB, nCw: 0};
  }

  // Burst airtime in seconds without building it (for planning / ACM).
  function burstSeconds(gearId, payloadLen, rv) {
    const gear = C.GEARS[gearId], g = C.modeGeom(gear.narrow);
    const codec = C.getHarq(gear.rate), m = C.getConstellation(gear.modulation).bitsPerSymbol;
    const nCw = Math.max(1, Math.ceil((payloadLen + 4) * 8 / codec.kBits));
    const nBlocks = Math.max(1, Math.ceil(Math.ceil(nCw * codec.rvBitLength(rv | 0) / m) / g.nData));
    const nSym = 256 + g.nUw + (g.hdrBlocks + nBlocks) * (g.nData + g.nUw);
    return (nSym * g.sps + C.RRC_SPAN * g.sps) / C.FS_BB;
  }

  function toAudio48k(tx, carrierHz, peakDbfs) {
    return C.basebandToAudio48k(tx.bb, carrierHz, peakDbfs);
  }

  return {encodeBurst, encodeBeacon, burstSeconds, toAudio48k, payloadSymbols, headerSymbols, frameStream, tagForRv};
}));
