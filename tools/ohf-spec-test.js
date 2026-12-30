#!/usr/bin/env node
// The OHF port against open-hf-2800's public Open Specification (OHF-001..004,
// upstream v0.6.1-beta.3, 50a75f4: 16 gears, the Short-SACK): its machine-readable tables and golden vectors in
// tools/fixtures/ohf/spec/, copied verbatim from upstream spec/{tables,vectors}.
//
//   node tools/ohf-spec-test.js            (OHF_SPEC=<checkout>/spec to use another copy)
//
// OHF-001 L1: CRCs, header callsigns, grids, preambles, UWs, constellations,
//   gears, header + R=1/4 LDPC + interleaver, the six QC-LDPC codes and IR-HARQ
//   RV1/RV2, interleavers, fillers, the payload CRC-32, RRC and Kaiser taps, and
//   every gear's burst: header, blocks, baseband length, 48 kHz length and its
//   published audio excerpt (OHF-004: within 1e-6).
// OHF-002 OHFD: each frame's 15 bytes unpacked to its fields, packed again, and
//   its 172 symbols (ohf-deep.js is a receiver; its encoder subtracts decodes).
// OHF-003 L2: 8-byte addresses, every frame type's wire unpacked and packed
//   back byte for byte, the FILE framing, zlib (decode-only, OHF-004).
// Not here: CW ID (not ported), zstd (only zlib is offered), the coordinated
// QSY, bulletin and relay frames (not ported: only checked to unpack).
"use strict";
const fs = require("fs");
const path = require("path");
const C = require("../data/ohf-core.js");
const P = require("../data/ohf-phy.js");
const L = require("../data/ohf-l2.js");
const F = require("../data/ohf-files.js");
const Z = require("../data/ohf-zlib.js");
const Dp = require("../data/ohf-deep.js");

const SPEC = process.env.OHF_SPEC || path.join(__dirname, "fixtures", "ohf", "spec");
const find = name => [path.join(SPEC, name), path.join(SPEC, "vectors", name), path.join(SPEC, "tables", name)].find(p => fs.existsSync(p));
const load = name => JSON.parse(fs.readFileSync(find(name), "utf8"));
const tbl = load("ohf_phy_v2_tables.json"), l1 = load("l1_v2_vectors.json"), l2 = load("l2_v2_vectors.json"), ohfd = load("ohfd_vectors.json");

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) pass++;
  else { fail++; console.log("FAIL " + name + (detail !== undefined ? ": " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : "")); }
}
const hex = b => C.toHex(b).toLowerCase();
const bitsHex = bits => hex(C.bitsToBytes(bits));
const maxErr = (a, b) => { let e = 0; for (let i = 0; i < a.length; i++) e = Math.max(e, Math.abs(a[i] - b[i])); return e; };
const te = new TextEncoder();

// ── OHF-001 ──
for (const c of l1.crc) {
  const raw = C.fromHex(c.input_hex);
  check("crc " + c.name, C.crc16ccitt(raw).toString(16).padStart(4, "0") === c.crc16_ccitt_hex &&
    C.crc24q(raw).toString(16).padStart(6, "0") === c.crc24q_hex && (C.crc32(raw) >>> 0).toString(16).padStart(8, "0") === c.crc32_ieee_hex);
}
for (const c of l1.hdr_callsign_8b) check("header callsign " + c.callsign, hex(C.packHdrCallsign(c.callsign, c.spare)) === c.packed_hex, hex(C.packHdrCallsign(c.callsign, c.spare)));
for (const g of l1.maidenhead_25b) {
  const p = C.packGrid(g.grid);
  check("grid " + g.grid, p && p.code === g.code && p.is6 === g.is_6char, p);
}
for (const name of ["wide", "narrow"]) {
  const exp = tbl.sequences[name + "_preamble_256"], got = C.preambleSymbols(name === "narrow");
  check("preamble " + name, got.re.length === 256 && exp.every(([r, i], k) => Math.abs(got.re[k] - r) < 1e-11 && Math.abs(got.im[k] - i) < 1e-11));
}
for (const [name, key] of [["wide", "zc_uw_wide_32"], ["narrow", "zc_uw_narrow_16"]]) {
  const exp = tbl.sequences[key], got = C.zadoffChu(tbl.geometries[name].n_uw_symbols, tbl.zc_root);
  check("UW " + key, got.re.length === exp.length && exp.every(([r, i], k) => Math.abs(got.re[k] - r) < 1e-11 && Math.abs(got.im[k] - i) < 1e-11));
}
for (const [name, t] of Object.entries(tbl.constellations)) {
  const c = C.getConstellation(name);
  const bad = t.points.filter(p => parseInt(p.bits, 2) !== p.index || Math.abs(c.re[p.index] - p.re) > 1e-11 || Math.abs(c.im[p.index] - p.im) > 1e-11);
  check("constellation " + name, c.order === t.order && c.bitsPerSymbol === t.bits_per_symbol && !bad.length, bad.slice(0, 2));
}
for (const name of ["wide", "narrow"]) {
  const t = tbl.geometries[name], g = C.modeGeom(name === "narrow");
  check("geometry " + name, g.baud === t.baud && g.alpha === t.rrc_alpha && g.nData === t.n_data_symbols && g.nUw === t.n_uw_symbols &&
    g.hdrBlocks === t.header_blocks && g.sps === t.sps_at_19200hz && C.RRC_SPAN === t.rrc_span_symbols, g);
}
for (const t of tbl.gears) {
  const g = C.GEARS[t.id];
  check("gear " + t.id, g && C.GEAR_IDS.indexOf(t.id) === t.index && g.modulation === t.modulation && g.rate === t.code_rate && g.narrow === t.narrow_mode &&
    C.getHarq(g.rate).kBits === t.ldpc_k_bits, g);
}
{
  const perm = C.interleaver(576, tbl.interleaver_tag_header).perm, r14 = C.getLdpc("1/4");
  for (const h of l1.headers) {
    const raw = C.fromHex(h.header_18b_hex), back = C.unpackHeader(raw);
    check("header " + h.name + " unpacks", back && back.callsign === h.callsign && back.isBeacon === h.is_beacon && back.narrow === h.narrow_mode &&
      (h.is_beacon || (back.gearId === h.gear && back.rv === h.rv && back.seqNum === h.seq_num && back.payloadLen === h.payload_len && back.nPayloadBlocks === h.n_payload_blocks)), back);
    check("header " + h.name + " packs back", back && hex(C.packHeader(back)) === h.header_18b_hex, back && hex(C.packHeader(back)));
    if (!h.is_beacon) check("header " + h.name + " block count", P.payloadSymbols(new Uint8Array(h.payload_len), C.GEARS[h.gear], h.rv).nBlocks === h.n_payload_blocks);
    const coded = r14.encode(C.bytesToBits(raw));
    check("header " + h.name + " LDPC", bitsHex(coded) === h.ldpc_576b_hex);
    check("header " + h.name + " interleaved", bitsHex(Uint8Array.from(perm, i => coded[i])) === h.interleaved_576b_hex);
  }
}
for (const row of l1.ldpc_and_harq) {
  const info = C.bytesToBits(C.fromHex(row.info_hex));
  check("LDPC " + row.rate + " RV0", bitsHex(C.getLdpc(row.rate).encode(info)) === row.rv0_576b_hex);
  if (row.rv1_288b_hex) {
    const h = C.getHarq(row.rate);
    check("IR-HARQ " + row.rate + " RV1/RV2", bitsHex(h.encodeRv(info, 1)) === row.rv1_288b_hex && bitsHex(h.encodeRv(info, 2)) === row.rv2_288b_hex);
  }
}
for (const iv of l1.interleaver) {
  const perm = Array.from(C.interleaver(iv.n_bits, iv.tag).perm);
  check(`interleaver ${iv.n_bits}/${iv.tag}`, perm.slice(0, 16).join() === iv.first_16.join() && perm.slice(-8).join() === iv.last_8.join());
}
for (const fv of l1.filler_lfsr) check(`filler rv${fv.rv} ${fv.n_bits}`, bitsHex(C.fillerBits(fv.n_bits, fv.rv)) === fv.bits_hex);
const pay = te.encode(l1.sample_payload_utf8);
check("payload CRC-32", hex(C.packPayloadWithCrc32(pay)) === l1.sample_payload_with_crc32_hex);
{
  const w = tbl.geometries.wide, n = tbl.geometries.narrow, t = l1.filter_taps;
  check("RRC wide taps", maxErr(C.rrcTaps(w.sps_at_19200hz, w.rrc_alpha, w.rrc_span_symbols), t.rrc_wide_193) < 1e-10);
  check("RRC narrow taps", maxErr(C.rrcTaps(n.sps_at_19200hz, n.rrc_alpha, n.rrc_span_symbols), t.rrc_narrow_1153) < 1e-10);
  check("Kaiser 5/2 taps", maxErr(C.kaiserLpf(0.45 / 5.0, 121, 8.0), t.kaiser_resample_5_2_121) < 1e-10);
}
for (const b of l1.bursts_all_11_gears) {
  const h = C.unpackHeader(C.fromHex(b.header_18b_hex));
  const tx = P.encodeBurst(pay, {gearId: b.gear, callsign: h.callsign, seqNum: h.seqNum, rv: b.rv});
  check("burst " + b.gear + " header", hex(C.packHeader(tx.header)) === b.header_18b_hex && tx.header.nPayloadBlocks === b.n_payload_blocks, hex(C.packHeader(tx.header)));
  check("burst " + b.gear + " baseband length", tx.bb.re.length === b.baseband_samples_19200hz && Math.abs(tx.durationSec - b.duration_sec) < 1e-9, tx.bb.re.length);
  const audio = P.toAudio48k(tx, b.carrier_hz, b.peak_dbfs), ex = b.usb_audio_excerpt;
  check("burst " + b.gear + " 48 kHz length", audio.length === b.usb_audio_samples_48000hz, audio.length);
  const err = maxErr(audio.subarray(ex.start, ex.start + ex.samples.length), ex.samples);
  check("burst " + b.gear + " audio excerpt within 1e-6", err < 1e-6, err.toExponential(2));
}

// ── OHF-002 (OHFD) ──
const TIER = {OHFD30: Dp.T30, OHFD60: Dp.T60, OHFD120: Dp.T120};
for (const v of ohfd.vectors) {
  const f = Dp.unpack(C.fromHex(v.info_15b_hex));
  check("OHFD " + v.name + " unpacks", f && Dp.fullCall(f) === v.full_callsign && f.ssid === v.ssid && f.seq === v.seq && f.schema === v.schema &&
    (v.grid == null ? f.grid === "" : f.grid.toUpperCase() === v.grid.toUpperCase()) && (v.power_dbm == null ? !f.hasPower : f.hasPower && f.powerDbm === v.power_dbm), f);
  if (!f) continue;
  check("OHFD " + v.name + " packs back", hex(Dp.pack(f)) === v.info_15b_hex, hex(Dp.pack(f) || []));
  const js = JSON.parse(Dp.payloadJson(f)), num = {mode: "mode_id"}, tenth = {voltage_dv: "voltage_v", temp_tenths_c: "temp_c", battery_dv: "battery_v"};
  const off = Object.entries(v.payload).filter(([k, x]) => k === "bits35" ? parseInt(js.bits35_hex, 16) !== x
    : JSON.stringify(tenth[k] ? Math.round(js[tenth[k]] * 10) : js[num[k] || k]) !== JSON.stringify(x));
  check("OHFD " + v.name + " payload " + Dp.payloadBrief(f), !off.length, JSON.stringify([off, js]));
  const syms = Dp.encodeSymbols(f, TIER[v.tier]);
  check("OHFD " + v.name + " 172 symbols", syms && Array.from(syms).join("") === v.symbols_172);
}

// ── OHF-003 (L2) ──
for (const c of l2.callsign_8b) {
  const a = L.parseAddress(c.input), packed = hex(L.packAddress(a)), back = L.unpackAddress(C.fromHex(c.packed_8b_hex));
  check("address " + c.input, packed === c.packed_8b_hex && L.formatAddress(back) === c.formatted, [packed, L.formatAddress(back)]);
}
check("L2 header sizes", L.L2_HDR_BYTES === l2.l2_hdr_bytes && L.DGRAM_HDR_BYTES === l2.dgram_hdr_bytes && L.L2_MAGIC_VER === parseInt(l2.l2_magic_ver_hex, 16) &&
  L.MAX_DECOMPRESSED_PAYLOAD_BYTES === l2.max_decompressed_subframe_bytes);
const NOT_PORTED = new Set([11, 12]);   // QSY_REQ / QSY_ACK
for (const fr of l2.frames) {
  const wire = C.fromHex(fr.wire_hex);
  let f = null, err = null;
  try { f = L.unpackFrame(wire); } catch (e) { err = e; }
  // the engine drops a frame it cannot unpack: a v0.6 peer's QSY_REQ goes unanswered and it stays put
  if (NOT_PORTED.has(fr.ftype)) { check("frame " + fr.name + " (QSY, not ported) refused as unknown", !f && /unknown L2 frame type/.test(String(err)), String(err)); continue; }
  check("frame " + fr.name + " unpacks", f && f.ftype === fr.ftype && L.formatAddress(f.src) === fr.src && L.formatAddress(f.dst) === fr.dst && f.seq === fr.seq &&
    f.sessionId === fr.session_id && f.streamId === fr.stream_id && f.flags === parseInt(fr.flags_hex, 16), err ? String(err) : f && {ftype: f.ftype, src: L.formatAddress(f.src), dst: L.formatAddress(f.dst), seq: f.seq, sid: f.sessionId, st: f.streamId, flags: f.flags});
  if (!f) continue;
  let again = null;
  try { again = hex(L.packFrame(f)); } catch (e) { again = String(e); }
  check("frame " + fr.name + " packs back byte for byte", again === fr.wire_hex, again);
}
{
  const byName = Object.fromEntries(l2.frames.map(f => [f.name, f])), meta = n => L.unpackFrame(C.fromHex(byName[n].wire_hex)).meta;
  const m = n => JSON.stringify(meta(n));
  // the values verify_cleanroom.py asserts on the compact SACKs (ok, sub count, bitmap, next RV, gear, SNR/EVM in 0.5 dB)
  check("SACK wide: ok, 2 subframes, bitmap 11, RV0, G5, +11.5 / -22.5 dB",
    m("sack_compact_wide") === JSON.stringify({ackSeq: 3, ackBitmap: 3, subCount: 2, ok: true, nextRv: 0, recGear: "G5", snr: 11.5, evm: -22.5}), m("sack_compact_wide"));
  check("SACK narrow partial: NAK, 2 subframes, bitmap 01, RV1, N2, -1.5 / -12 dB",
    m("sack_compact_narrow_partial") === JSON.stringify({ackSeq: 3, ackBitmap: 1, subCount: 2, ok: false, nextRv: 1, recGear: "N2", snr: -1.5, evm: -12}), m("sack_compact_narrow_partial"));
  check("STREAM_RESUME abort {rx_offset 0, abort, side rx, epoch 1}", m("stream_resume_abort") === JSON.stringify({rx_offset: 0, abort: true, side: "rx", epoch: 1}), m("stream_resume_abort"));
  const b = L.unpackFrame(C.fromHex(byName.data_burst_2_subframes.wire_hex));
  check("DATA_BURST: two subframes of stream 2 at 0 and 18", b.subframes.length === 2 && b.subframes.map(x => [x.streamId, x.streamOffset, x.payload.length].join()).join("|") === "2,0,18|2,18,13");
}
{
  const v = l2.file_stream_vector, raw = C.fromHex(v.raw_hex), p = F.pack(v.name, raw);
  check("FILE framing", hex(p.bytes) === v.framed_hex && p.sha256 === v.sha256, hex(p.bytes));
  const hdr = F.peekHeader(C.fromHex(v.framed_hex));
  check("FILE header read back", hdr && hdr.name === v.name && hdr.size === raw.length && hdr.sha256 === v.sha256, hdr);
}
{
  const v = l2.compression_vectors;
  check("zlib vector decodes", hex(Z.inflateSync(C.fromHex(v.zlib_hex))) === v.input_hex);
  check("zlib tag", L.COMP.ZLIB === l2.comp_tags.zlib && L.COMP.NONE === l2.comp_tags.none);
}

console.log(pass + "/" + (pass + fail) + " checks passed (open-hf-2800 " + (tbl.spec || "") + " tables, vectors " + [l1.spec, ohfd.spec, l2.spec].join(" ") + ")");
process.exit(fail ? 1 : 0);
