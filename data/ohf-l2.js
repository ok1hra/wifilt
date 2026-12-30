// OHF layer 2: L2 Wire v2 (0x32) frames of open-hf-2800 (NT7S, MIT), ported
// from upstream v0.5.2-beta.3 (915d574) modem/open_hf_l2/{frames,callsign,cbor_codec}.py.
// 8-byte base-38 station addresses, the minimal CBOR codec, frame pack/unpack
// (including the partial DATA_BURST parse that keeps every subframe whose own
// CRC-32 passed), and zlib payload compression (ohf-zlib.js, synchronous so
// the link engine can use it inside one tick). zstd is never advertised
// (docs/ohf-implementace.md §1).
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-core.js"), require("./ohf-zlib.js"));
  else root.OhfL2 = factory(root.OhfCore, root.OhfZlib);
}(typeof globalThis === "object" ? globalThis : this, function (C, Z) {
  "use strict";

  const L2_MAGIC_VER = 0x32, L2_HDR_BYTES = 24, DGRAM_HDR_BYTES = 22, SACK_BODY_BYTES = 8, SUB_HDR_BYTES = 6;
  const MAX_BURST_SUBFRAMES = 16;
  const FT = {CONNECT: 1, CONN_ACK: 2, DATA: 3, SACK: 4, STREAM_RESUME: 5, DGRAM: 6, ID_FRAME: 7, DISCONNECT: 8, CONN_BUSY: 9, DATA_BURST: 10};
  const FT_NAME = Object.fromEntries(Object.entries(FT).map(([k, v]) => [v, k]));
  // 13/14 (bulletins, #TALKGROUP relay) and frame types 0x0B/0x0C (QSY) exist only in upstream's Rust ohf-modemd.
  const STREAM = {RAW_CQ: 0, CHAT: 1, FILE: 2, BBS: 3, IMAGE: 4, WINLINK: 5, VOICE: 6, TELEMETRY: 7, IP_GATEWAY: 8, DTN: 9, QSO: 10, APRS: 11, KISS: 12,
    BULLETIN: 13, RELAY: 14, EXTENDED: 255};
  // NARROW_V2 (v0.6.1-beta.3, shares bit 5 with RV): on CONNECT / CONN_ACK the Phase B capability (N0..N5,
  // Short-SACK); on a compact SACK with NARROW, the rec gear code is N0/N1H/N2H/N4/N5, and without it
  // (v0.7.0) code 0 is G1H and 1..7 are reserved. WIDE_G1H and FAST_TURN (v0.7.0) are capabilities on
  // CONNECT / CONN_ACK too; bits 5-6 of a DATA frame are a hint about the gear of the SACK, never the RV
  // (the burst's header has it).
  const FLAG = {COMP_MASK: 0x03, FIN: 0x04, ACK_REQ: 0x04, EOT_ID: 0x08, URGENT: 0x10, RV_SHIFT: 5, RV_MASK: 0x03, NARROW: 0x80, TX_EPOCH: 0x80, NARROW_V2: 0x20,
    WIDE_G1H: 0x01, FAST_TURN: 0x40};
  const SACK_PHASE_B = ["N0", "N1H", "N2H", "N4", "N5"];
  const COMP = {NONE: 0, ZSTD: 1, ZLIB: 2};

  // ── addresses (callsign.py) ──
  const ALPHABET = " 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/", MAX_CHARS = 11;
  const ANYCAST = new Set(["CQ", "APRS", "IGATE", "BEACON", "ALL", "QST"]);
  function address(callsign, ssid, broadcast) {
    const c = String(callsign).trim().toUpperCase();
    if (!c || c.length > MAX_CHARS) throw new Error("callsign must be 1.." + MAX_CHARS + " chars: " + callsign);
    for (const ch of c) if (ch === " " || ALPHABET.indexOf(ch) < 0) throw new Error("unsupported callsign character " + ch);
    ssid = ssid | 0;
    if (ssid < 0 || ssid > 15) throw new Error("SSID must be 0..15");
    return {callsign: c, ssid, broadcast: Boolean(broadcast)};
  }
  function parseAddress(text) {
    if (text && typeof text === "object") return address(text.callsign, text.ssid, text.broadcast);
    const s = String(text).trim().toUpperCase();
    if (s.startsWith("#")) return address(s.slice(1).trim(), 0, true);
    if (ANYCAST.has(s) || (s.endsWith("-0") && ANYCAST.has(s.slice(0, -2)))) return address(s.endsWith("-0") ? s.slice(0, -2) : s, 0, true);
    const dash = s.lastIndexOf("-");
    if (dash > 0) {
      const ss = s.slice(dash + 1);
      if (!/^\d+$/.test(ss)) throw new Error("bad SSID in " + text);
      return address(s.slice(0, dash), Number(ss), false);
    }
    return address(s, 0, false);
  }
  function formatAddress(a) {
    if (a.broadcast && ANYCAST.has(a.callsign) && a.ssid === 0) return a.callsign;
    if (a.broadcast && a.ssid === 0) return "#" + a.callsign;
    return a.ssid ? a.callsign + "-" + a.ssid : a.callsign;
  }
  function packAddress(a) {
    a = parseAddress(a);
    const padded = a.callsign.padEnd(MAX_CHARS, " ");
    let v = 0n;
    for (const ch of padded) v = v * 38n + BigInt(ALPHABET.indexOf(ch));
    const word = (v << 6n) | (BigInt(a.ssid & 15) << 2n) | (a.broadcast ? 1n : 0n);
    const out = new Uint8Array(8);
    for (let i = 7, w = word; i >= 0; i--, w >>= 8n) out[i] = Number(w & 0xFFn);
    return out;
  }
  function unpackAddress(b, off) {
    off = off || 0;
    let w = 0n;
    for (let i = 0; i < 8; i++) w = (w << 8n) | BigInt(b[off + i]);
    const flags = Number(w & 3n), ssid = Number((w >> 2n) & 15n);
    let v = w >> 6n, chars = "";
    for (let i = 0; i < MAX_CHARS; i++) { chars = ALPHABET[Number(v % 38n)] + chars; v /= 38n; }
    const call = chars.trim() || "CQ";
    return {callsign: call, ssid, broadcast: Boolean(flags & 1)};
  }

  // ── CBOR (cbor_codec.py): int, bytes, str, array, map, bool, null, float64.
  // JS has one number type; Python writes floats as float64 even when integral.
  // Wrap a value in cborFloat() to force float64; non-integers are float64 anyway.
  function CborFloat(v) { this.value = Number(v); }
  const cborFloat = v => new CborFloat(v);
  const te = new TextEncoder(), td = new TextDecoder("utf-8", {fatal: true});
  function cborEncode(obj) {
    const out = [];
    const head = (major, val) => {
      const mt = major << 5;
      if (val < 24) out.push(mt | val);
      else if (val < 0x100) out.push(mt | 24, val);
      else if (val < 0x10000) out.push(mt | 25, val >> 8, val & 255);
      else if (val < 0x100000000) out.push(mt | 26, (val >>> 24) & 255, (val >>> 16) & 255, (val >>> 8) & 255, val & 255);
      else { const b = BigInt(val); out.push(mt | 27); for (let i = 7; i >= 0; i--) out.push(Number((b >> BigInt(8 * i)) & 0xFFn)); }
    };
    const f64 = v => { const dv = new DataView(new ArrayBuffer(8)); dv.setFloat64(0, v, false); out.push(0xFB, ...new Uint8Array(dv.buffer)); };
    const enc = o => {
      if (o === null || o === undefined) out.push(0xF6);
      else if (o === false) out.push(0xF4);
      else if (o === true) out.push(0xF5);
      else if (o instanceof CborFloat) { if (Number.isNaN(o.value)) out.push(0xF9, 0x7E, 0x00); else f64(o.value); }
      else if (typeof o === "number") {
        if (Number.isNaN(o)) out.push(0xF9, 0x7E, 0x00);
        else if (Number.isInteger(o)) { if (o >= 0) head(0, o); else head(1, -1 - o); }
        else f64(o);
      } else if (typeof o === "bigint") { if (o >= 0n) head(0, Number(o)); else head(1, Number(-1n - o)); }
      else if (o instanceof Uint8Array) { head(2, o.length); for (const b of o) out.push(b); }
      else if (typeof o === "string") { const b = te.encode(o); head(3, b.length); for (const x of b) out.push(x); }
      else if (Array.isArray(o)) { head(4, o.length); o.forEach(enc); }
      else if (o instanceof Map) { head(5, o.size); for (const [k, v] of o) { enc(k); enc(v); } }
      else if (typeof o === "object") { const ks = Object.keys(o); head(5, ks.length); for (const k of ks) { enc(k); enc(o[k]); } }
      else throw new TypeError("unsupported CBOR type " + typeof o);
    };
    enc(obj);
    return Uint8Array.from(out);
  }
  function cborDecode(buf) {
    let pos = 0;
    const need = n => { if (pos + n > buf.length) throw new Error("truncated CBOR"); };
    const arg = ai => {
      if (ai < 24) return ai;
      if (ai === 24) { need(1); return buf[pos++]; }
      if (ai === 25) { need(2); const v = (buf[pos] << 8) | buf[pos + 1]; pos += 2; return v; }
      if (ai === 26) { need(4); const v = ((buf[pos] << 24) >>> 0) + (buf[pos + 1] << 16) + (buf[pos + 2] << 8) + buf[pos + 3]; pos += 4; return v; }
      if (ai === 27) { need(8); let v = 0n; for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(buf[pos + i]); pos += 8; return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v; }
      throw new Error("unsupported CBOR additional info " + ai);
    };
    const dec = () => {
      need(1);
      const ib = buf[pos++], major = ib >> 5, ai = ib & 31;
      if (major === 0) return arg(ai);
      if (major === 1) { const v = arg(ai); return typeof v === "bigint" ? -1n - v : -1 - v; }
      if (major === 2) { const n = arg(ai); need(n); const b = buf.slice(pos, pos + n); pos += n; return b; }
      if (major === 3) { const n = arg(ai); need(n); const s = td.decode(buf.subarray(pos, pos + n)); pos += n; return s; }
      if (major === 4) { const n = arg(ai), a = []; for (let i = 0; i < n; i++) a.push(dec()); return a; }
      if (major === 5) { const n = arg(ai), o = {}; for (let i = 0; i < n; i++) { const k = dec(); o[String(k)] = dec(); } return o; }
      if (major === 7) {
        if (ai === 20) return false;
        if (ai === 21) return true;
        if (ai === 22) return null;
        const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        if (ai === 25) { need(2); const h = dv.getUint16(pos, false); pos += 2; return halfToFloat(h); }
        if (ai === 26) { need(4); const v = dv.getFloat32(pos, false); pos += 4; return v; }
        if (ai === 27) { need(8); const v = dv.getFloat64(pos, false); pos += 8; return v; }
      }
      throw new Error("unsupported CBOR major=" + major + " ai=" + ai);
    };
    const v = dec();
    if (pos !== buf.length) throw new Error("trailing bytes after CBOR object");
    return v;
  }
  function halfToFloat(h) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
    if (e === 31) return f ? NaN : s * Infinity;
    return s * Math.pow(2, e - 15) * (1 + f / 1024);
  }

  // ── flags / frames (frames.py) ──
  function makeFlags(o) {
    o = o || {};
    let f = (o.comp | 0) & FLAG.COMP_MASK;
    if (o.fin || o.ackReq) f |= FLAG.FIN;
    if (o.eotId) f |= FLAG.EOT_ID;
    if (o.urgent) f |= FLAG.URGENT;
    f |= ((o.rv | 0) & FLAG.RV_MASK) << FLAG.RV_SHIFT;
    if (o.narrow || ((o.txEpoch | 0) & 1)) f |= FLAG.NARROW;
    return f;
  }
  function flagView(flags) {
    return {comp: flags & FLAG.COMP_MASK, fin: Boolean(flags & FLAG.FIN), eotId: Boolean(flags & FLAG.EOT_ID),
      urgent: Boolean(flags & FLAG.URGENT), rv: (flags >> FLAG.RV_SHIFT) & FLAG.RV_MASK, narrow: Boolean(flags & FLAG.NARROW),
      txEpoch: flags & FLAG.TX_EPOCH ? 1 : 0};
  }
  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  const put16 = (a, v) => a.push((v >> 8) & 255, v & 255);
  const put32 = (a, v) => a.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);

  function crc16(bytes) {
    let crc = 0xFFFF;
    for (const b of bytes) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
    return crc;
  }

  // frame: {ftype, src, dst, seq, streamId, flags, sessionId, streamOffset, payload, subframes, meta}
  function packFrame(fr) {
    const out = [];
    let flags = (fr.flags | 0) & 0xFF, sackBody = null;
    const meta = fr.meta || null;
    if (fr.ftype === FT.SACK && meta && Object.keys(meta).length) {
      const ok = meta.ok ? 1 : 0, sub = Math.max(0, Math.min(MAX_BURST_SUBFRAMES, meta.subCount | 0));
      const defBm = ok && sub > 0 ? (1 << sub) - 1 : (ok ? 1 : 0);
      const bm = (meta.ackBitmap == null ? defBm : meta.ackBitmap) & 0xFFFF;
      const rg = String(meta.recGear || "G2").toUpperCase();
      let rgi = 2;
      if (rg === "G1H") { flags = (flags & ~FLAG.NARROW) | FLAG.NARROW_V2; rgi = 0; }
      else if (SACK_PHASE_B.includes(rg)) { flags |= FLAG.NARROW | FLAG.NARROW_V2; rgi = SACK_PHASE_B.indexOf(rg); }
      else if (/^N\d$/.test(rg)) { flags = (flags | FLAG.NARROW) & ~FLAG.NARROW_V2; rgi = Number(rg[1]) & 7; }
      else if (/^G\d$/.test(rg)) { rgi = Number(rg[1]) & 7; flags &= rgi === 0 ? ~FLAG.NARROW_V2 : ~(FLAG.NARROW | FLAG.NARROW_V2); }
      else flags &= ~(FLAG.NARROW | FLAG.NARROW_V2);
      const hasSnr = meta.snr != null ? 1 : 0, hasEvm = meta.evm != null ? 1 : 0;
      const bits = ok | (((meta.nextRv | 0) & 3) << 1) | ((rgi & 7) << 3) | (hasSnr << 6) | (hasEvm << 7);
      // Python round(): banker's rounding on exact halves
      const pyRound = x => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; };
      const q = v => Math.max(-128, Math.min(127, pyRound(Number(v) * 2))) & 255;
      sackBody = [];
      put16(sackBody, (meta.ackSeq | 0) & 0xFFFF); put16(sackBody, bm);
      sackBody.push(bits, sub, hasSnr ? q(meta.snr) : 0, hasEvm ? q(meta.evm) : 0);
    }
    const src = packAddress(fr.src), dst = packAddress(fr.dst);
    if (fr.ftype === FT.DGRAM) {
      out.push(L2_MAGIC_VER, FT.DGRAM, flags, (fr.streamId | 0) & 255); put16(out, (fr.seq | 0) & 0xFFFF);
      out.push(...src, ...dst, ...(fr.payload || []));
      return Uint8Array.from(out);
    }
    out.push(L2_MAGIC_VER, fr.ftype, flags, (fr.streamId | 0) & 255); put16(out, (fr.seq | 0) & 0xFFFF); put16(out, (fr.sessionId | 0) & 0xFFFF);
    out.push(...src, ...dst);
    if (fr.ftype === FT.DATA) { put32(out, (fr.streamOffset || 0) >>> 0); out.push(...(fr.payload || [])); return Uint8Array.from(out); }
    if (fr.ftype === FT.DATA_BURST) {
      const subs = fr.subframes || [];
      if (subs.length < 1 || subs.length > MAX_BURST_SUBFRAMES) throw new Error("DATA_BURST must carry 1.." + MAX_BURST_SUBFRAMES + " subframes");
      out.push(subs.length);
      for (const s of subs) put16(out, s.payload.length & 0xFFFF);
      put16(out, crc16(out));
      for (const s of subs) {
        const body = [(s.streamId | 0) & 255, (s.flags | 0) & 255]; put32(body, (s.streamOffset || 0) >>> 0); body.push(...s.payload);
        out.push(...body); put32(out, C.crc32(Uint8Array.from(body)) >>> 0);
      }
      return Uint8Array.from(out);
    }
    if (sackBody) { out.push(...sackBody); return Uint8Array.from(out); }
    if (meta && Object.keys(meta).length) out.push(...cborEncode(meta));
    return Uint8Array.from(out);
  }

  function base(raw, dgram) {
    return dgram
      ? {ftype: FT.DGRAM, flags: raw[2], streamId: raw[3], seq: u16(raw, 4), sessionId: 0, src: unpackAddress(raw, 6), dst: unpackAddress(raw, 14)}
      : {ftype: raw[1], flags: raw[2], streamId: raw[3], seq: u16(raw, 4), sessionId: u16(raw, 6), src: unpackAddress(raw, 8), dst: unpackAddress(raw, 16)};
  }

  // -> {frame, ackBitmap, subCount, subs: [{index, sub}]} or null
  function unpackPartialBurst(raw) {
    if (raw.length < L2_HDR_BYTES + 3 || raw[0] !== L2_MAGIC_VER || raw[1] !== FT.DATA_BURST) return null;
    const sc = raw[L2_HDR_BYTES];
    if (sc < 1 || sc > MAX_BURST_SUBFRAMES) return null;
    const dirEnd = L2_HDR_BYTES + 1 + 2 * sc;
    if (raw.length < dirEnd + 2 || u16(raw, dirEnd) !== crc16(raw.subarray(0, dirEnd))) return null;
    let fr;
    try { fr = base(raw, false); } catch (_e) { return null; }
    let pos = dirEnd + 2, bm = 0;
    const subs = [];
    for (let i = 0; i < sc; i++) {
      const len = u16(raw, L2_HDR_BYTES + 1 + 2 * i), bodyLen = SUB_HDR_BYTES + len, end = pos + bodyLen + 4;
      if (end > raw.length) break;
      const body = raw.subarray(pos, pos + bodyLen);
      if (u32(raw, pos + bodyLen) === (C.crc32(body) >>> 0)) {
        subs.push({index: i, sub: {streamId: body[0], flags: body[1], streamOffset: u32(body, 2), payload: body.slice(SUB_HDR_BYTES)}});
        bm |= 1 << i;
      }
      pos = end;
    }
    fr.subframes = subs.map(s => s.sub);
    return {frame: fr, ackBitmap: bm, subCount: sc, subs};
  }

  function unpackFrame(raw) {
    raw = raw instanceof Uint8Array ? raw : Uint8Array.from(raw);
    if (raw.length >= DGRAM_HDR_BYTES && raw[0] === L2_MAGIC_VER && raw[1] === FT.DGRAM) {
      const fr = base(raw, true);
      fr.payload = raw.slice(DGRAM_HDR_BYTES);
      return fr;
    }
    if (raw.length < L2_HDR_BYTES) throw new Error("L2 frame too short");
    if (raw[0] !== L2_MAGIC_VER) throw new Error("unsupported L2 version 0x" + raw[0].toString(16));
    if (!FT_NAME[raw[1]]) throw new Error("unknown L2 frame type " + raw[1]);
    const fr = base(raw, false), rest = raw.subarray(L2_HDR_BYTES);
    if (fr.ftype === FT.DATA) {
      if (rest.length < 4) throw new Error("DATA frame missing offset");
      fr.streamOffset = u32(rest, 0); fr.payload = rest.slice(4);
      return fr;
    }
    if (fr.ftype === FT.DATA_BURST) {
      const p = unpackPartialBurst(raw);
      if (!p || p.subs.length !== p.subCount) throw new Error("corrupt DATA_BURST directory or subframe CRC");
      return p.frame;
    }
    if (fr.ftype === FT.SACK && rest.length === SACK_BODY_BYTES) {
      const bits = rest[4], rgi = (bits >> 3) & 7;
      const s8 = v => (v > 127 ? v - 256 : v);
      fr.meta = {ackSeq: u16(rest, 0), ackBitmap: u16(rest, 2), subCount: rest[5], ok: Boolean(bits & 1),
        nextRv: (bits >> 1) & 3,
        recGear: (fr.flags & FLAG.NARROW) && (fr.flags & FLAG.NARROW_V2) ? (SACK_PHASE_B[rgi] || "G" + rgi)
          : fr.flags & FLAG.NARROW_V2 ? (rgi === 0 ? "G1H" : undefined)
          : (fr.flags & FLAG.NARROW) && rgi > 0 ? "N" + rgi : "G" + rgi};
      if (bits & 0x40) fr.meta.snr = Math.round(s8(rest[6]) / 2 * 10) / 10;
      if (bits & 0x80) fr.meta.evm = Math.round(s8(rest[7]) / 2 * 10) / 10;
      return fr;
    }
    const meta = rest.length ? cborDecode(rest) : {};
    if (!meta || typeof meta !== "object" || Array.isArray(meta) || meta instanceof Uint8Array) throw new Error("control frame CBOR body must be a map");
    fr.meta = meta;
    return fr;
  }

  // ── compression (cbor_codec.compress_payload / decompress_payload) ──
  // -> {bytes, comp}; only when it saves at least minGain bytes (pre-compressed data stays raw)
  function compressPayload(data, minGain) {
    minGain = minGain == null ? 4 : minGain;
    if (data.length < 24) return {bytes: data, comp: COMP.NONE};
    const c = Z.deflateSync(data);
    return c.length + minGain <= data.length ? {bytes: c, comp: COMP.ZLIB} : {bytes: data, comp: COMP.NONE};
  }
  // Largest legal G7 subframe is 1080 B: 16 KiB of headroom still stops decompression bombs (v0.5, shared with Rust).
  const MAX_DECOMPRESSED_PAYLOAD_BYTES = 16384;
  function decompressPayload(data, comp, maxBytes) {
    const cap = maxBytes == null ? MAX_DECOMPRESSED_PAYLOAD_BYTES : maxBytes;
    if (comp === COMP.NONE) {
      if (data.length > cap) throw new Error(`payload exceeds the ${cap}-byte safety cap`);
      return data;
    }
    if (comp === COMP.ZLIB) return Z.inflateSync(data, cap);
    if (comp === COMP.ZSTD) throw new Error("payload needs zstd, which this station does not offer");
    throw new Error("unknown compression tag " + comp);
  }
  const SUPPORTED_COMP = ["zlib"];

  // A human line for monitors / logs.
  function describe(fr) {
    const name = FT_NAME[fr.ftype] || ("0x" + fr.ftype.toString(16));
    return name + " " + formatAddress(fr.src) + ">" + formatAddress(fr.dst) + " seq " + fr.seq +
      (fr.ftype !== FT.DGRAM ? " sid " + fr.sessionId.toString(16) : "") + " st " + fr.streamId;
  }

  return {
    L2_MAGIC_VER, L2_HDR_BYTES, DGRAM_HDR_BYTES, MAX_BURST_SUBFRAMES, FT, FT_NAME, STREAM, FLAG, COMP, SUPPORTED_COMP, ANYCAST,
    address, parseAddress, formatAddress, packAddress, unpackAddress,
    cborEncode, cborDecode, cborFloat, CborFloat,
    makeFlags, flagView, crc16, packFrame, unpackFrame, unpackPartialBurst,
    compressPayload, decompressPayload, MAX_DECOMPRESSED_PAYLOAD_BYTES, describe,
  };
}));
