#!/usr/bin/env node
// data/ohf-l2.js against upstream's golden L2 Wire v2 vectors (native/test_vectors/
// golden_l1_l2_v2.json at the pinned commit): addresses, every frame type, round trips.
"use strict";
const path = require("path");
const C = require("../data/ohf-core.js");
const L = require("../data/ohf-l2.js");
const G = require(path.join(__dirname, "fixtures", "ohf", "golden_l1_l2_v2.json"));
let pass = 0, fail = 0;
const check = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log("FAIL " + name + (detail ? ": " + detail : "")); } };
const hex = b => C.toHex(b);

for (const c of G.callsigns) {
  const a = L.parseAddress(c.text);
  check("addr pack " + c.text, hex(L.packAddress(a)) === c.hex, hex(L.packAddress(a)));
  const u = L.unpackAddress(C.fromHex(c.hex));
  check("addr unpack " + c.text, L.formatAddress(u) === c.normalized && u.broadcast === c.broadcast, JSON.stringify(u));
}

const src = L.parseAddress("NT7S-1"), dst = L.parseAddress("KH6/W1ABC-2");
const te = new TextEncoder();
const rep = (s, n) => te.encode(s.repeat(n));
const cases = {
  connect: {ftype: L.FT.CONNECT, src, dst, seq: 1, sessionId: 0x1234, flags: L.makeFlags({narrow: false}),
    meta: {caps: ["chat", "file", "winlink"], comp: ["zstd", "zlib"], max_gear: "G7"}},
  conn_ack: {ftype: L.FT.CONN_ACK, src: dst, dst: src, seq: 1, sessionId: 0x1234, flags: L.makeFlags({narrow: false}),
    meta: {caps: ["chat", "file"], comp: "zlib", rec_gear: "G4"}},
  conn_busy: {ftype: L.FT.CONN_BUSY, src: dst, dst: L.parseAddress("W7AW"), seq: 9, sessionId: 0x1234, meta: {reason: "busy", peer: "NT7S-1"}},
  data_urgent_chat: {ftype: L.FT.DATA, src, dst, seq: 2, sessionId: 0x1234, streamId: L.STREAM.CHAT,
    flags: L.makeFlags({urgent: true, txEpoch: 1}), streamOffset: 0, payload: te.encode("73 de NT7S 📻")},
  data_burst_2sub: {ftype: L.FT.DATA_BURST, src, dst, seq: 3, sessionId: 0x1234, streamId: L.STREAM.FILE, flags: L.makeFlags(),
    subframes: [{streamId: L.STREAM.FILE, flags: L.makeFlags(), streamOffset: 0, payload: rep("HEAD", 16)},
      {streamId: L.STREAM.FILE, flags: L.makeFlags({fin: true, txEpoch: 1}), streamOffset: 64, payload: rep("TAIL", 8)}]},
  sack_wide_partial: {ftype: L.FT.SACK, src: dst, dst: src, seq: 300, sessionId: 0xBEEF,
    meta: {ackSeq: 1234, ackBitmap: 0b1011, subCount: 4, ok: false, nextRv: 1, snr: 14.5, evm: -26.5, recGear: "G4"}},
  sack_narrow_ok: {ftype: L.FT.SACK, src: dst, dst: src, seq: 301, sessionId: 0xBEEF,
    meta: {ackSeq: 1235, ackBitmap: 1, subCount: 1, ok: true, nextRv: 0, snr: 9.0, evm: -22.0, recGear: "N3"}},
  dgram_cq_ackreq: {ftype: L.FT.DGRAM, src, dst: L.parseAddress("IGATE"), seq: 55, streamId: L.STREAM.APRS,
    flags: L.makeFlags({ackReq: true, rv: 3}), payload: te.encode(":SOTA     :K7POTA 14.115 USB-D{01")},
  id_frame: {ftype: L.FT.ID_FRAME, src, dst: L.parseAddress("ALL"), seq: 99, sessionId: 0x1234, flags: L.makeFlags({eotId: true}),
    meta: {callsign: "NT7S-1", text: "DE NT7S-1 OPEN-HF-2800"}},
};
for (const [name, fr] of Object.entries(cases)) {
  const want = G.l2_frames[name];
  const wire = L.packFrame(fr);
  check("pack " + name, hex(wire) === want.wire_hex && wire.length === want.wire_len, hex(wire));
  const back = L.unpackFrame(C.fromHex(want.wire_hex));
  check("unpack " + name, back.ftype === want.ftype && hex(L.packFrame(back)) === want.wire_hex, JSON.stringify(back));
}
// partial burst: corrupt the second subframe, keep the first
const bw = C.fromHex(G.l2_frames.data_burst_2sub.wire_hex); bw[bw.length - 10] ^= 0xFF;
const pb = L.unpackPartialBurst(bw);
check("partial burst keeps good subframe", pb && pb.ackBitmap === 1 && pb.subCount === 2 && pb.subs.length === 1);
let threw = false; try { L.unpackFrame(bw); } catch (_e) { threw = true; }
check("full unpack refuses corrupt burst", threw);
// CBOR odds and ends
const cb = L.cborEncode({a: -5, b: 1.5, c: L.cborFloat(2), d: new Uint8Array([1, 2]), e: [true, false, null], f: 70000, g: 2 ** 40});
check("cbor round trip", JSON.stringify(Object.assign({}, L.cborDecode(cb), {d: null})) === JSON.stringify({a: -5, b: 1.5, c: 2, d: null, e: [true, false, null], f: 70000, g: 2 ** 40}));
check("cbor float64 for cborFloat(2)", hex(L.cborEncode(L.cborFloat(2))) === "fb4000000000000000");
// compression round trip
const text = te.encode("CQ CQ CQ de OK1HRA OK1HRA OK1HRA pse K ".repeat(4));
const c = L.compressPayload(text);
check("zlib compresses", c.comp === L.COMP.ZLIB && c.bytes.length < text.length);
check("zlib round trip", hex(L.decompressPayload(c.bytes, c.comp)) === hex(text));
check("short payload stays raw", L.compressPayload(te.encode("73")).comp === L.COMP.NONE);
// Python zlib.compress(b"hello hello hello hello hello", 6)
const py = C.fromHex("789ccb48cdc9c957c8c04e0200a3100ae5");
check("inflates Python zlib", new TextDecoder().decode(L.decompressPayload(py, L.COMP.ZLIB)) === "hello hello hello hello hello");
// v0.5: decompression cap (cbor_codec.MAX_DECOMPRESSED_PAYLOAD_BYTES)
{
  const Z = require(path.join(__dirname, "../data/ohf-zlib.js"));
  const big = new Uint8Array(20000), small = new Uint8Array(16384).fill(7);
  let threw = false;
  try { L.decompressPayload(Z.deflateSync(big), L.COMP.ZLIB); } catch (_e) { threw = true; }
  check("decompress: a zlib bomb past 16 KiB is refused", threw && L.MAX_DECOMPRESSED_PAYLOAD_BYTES === 16384);
  check("decompress: exactly 16 KiB still passes", L.decompressPayload(Z.deflateSync(small), L.COMP.ZLIB).length === 16384);
  threw = false;
  try { L.decompressPayload(big, L.COMP.NONE); } catch (_e) { threw = true; }
  check("decompress: raw payload past 16 KiB is refused", threw);
}

// v0.6.1-beta.3 frames.py: a compact SACK's Phase B rec gear (N0/N1H/N2H/N4/N5) rides on NARROW | NARROW_V2
// (0x20) with codes 0..4; the legacy names keep 0x20 clear. WIFILT never recommends one, it only reads them.
{
  const A = L.address("NT7S"), B = L.address("K5PO");
  for (const [rg, flags] of [["N0", 0xA0], ["N1H", 0xA0], ["N2H", 0xA0], ["N4", 0xA0], ["N5", 0xA0], ["N1", 0x80], ["N3", 0x80], ["G0", 0x00], ["G4", 0x00], ["G1H", 0x20]]) {
    const fr = {ftype: L.FT.SACK, src: A, dst: B, seq: 7, sessionId: 0x5150, flags: 0, meta: {ackSeq: 73, ackBitmap: 0x1F, subCount: 5, ok: true, nextRv: 0, recGear: rg}};
    const raw = L.packFrame(fr), back = L.unpackFrame(raw);
    check("compact SACK rec gear " + rg, (back.flags & 0xA0) === flags && back.meta.recGear === rg, (back.flags & 0xA0).toString(16) + " " + back.meta.recGear);
    // v0.7.0: a wide SACK with NARROW_V2 and any other code recommends nothing
    if (rg === "G1H") for (let code = 1; code < 8; code++) {
      const w = Uint8Array.from(raw);
      w[L.L2_HDR_BYTES + 4] = (w[L.L2_HDR_BYTES + 4] & ~0x38) | (code << 3);
      check("compact SACK wide code " + code + " reserved", L.unpackFrame(w).meta.recGear === undefined);
    }
  }
}

console.log(pass + "/" + (pass + fail) + " checks passed");
process.exit(fail ? 1 : 0);
