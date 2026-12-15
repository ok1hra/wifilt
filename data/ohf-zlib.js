// Minimal synchronous zlib (RFC 1950/1951) for OHF payload compression: a full
// inflater (stored, fixed and dynamic Huffman blocks) and a small deflater
// (LZ77 with hash chains + the fixed Huffman code). Synchronous on purpose:
// the link engine compresses while it schedules a burst and inflates while it
// reassembles a stream, both inside one tick. Output of the deflater is valid
// zlib that any inflater (Python zlib, browsers) reads; it is not byte-equal to
// zlib.compress, and nothing in the protocol needs it to be.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OhfZlib = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function adler32(b) {
    let a = 1, s = 0;
    for (let i = 0; i < b.length; i++) { a = (a + b[i]) % 65521; s = (s + a) % 65521; }
    return ((s << 16) | a) >>> 0;
  }

  // canonical Huffman decode table: {count[len], symbol[]}
  function huff(lengths) {
    const count = new Uint16Array(16), offs = new Uint16Array(16), symbol = new Uint16Array(lengths.length);
    for (const l of lengths) count[l]++;
    count[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
    for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbol[offs[lengths[s]]++] = s;
    return {count, symbol};
  }

  function inflateRaw(src, pos, maxBytes) {
    const cap = maxBytes == null ? Infinity : maxBytes;
    let bitbuf = 0, bitcnt = 0, out = new Uint8Array(Math.min(Math.max(1024, src.length * 4), cap + 1)), n = 0;
    const need = k => {
      while (bitcnt < k) { if (pos >= src.length) throw new Error("inflate: truncated"); bitbuf |= src[pos++] << bitcnt; bitcnt += 8; }
    };
    const bits = k => { need(k); const v = bitbuf & ((1 << k) - 1); bitbuf >>>= k; bitcnt -= k; return v; };
    const put = b => {
      if (n >= cap) throw new Error(`inflate: output exceeds the ${cap}-byte cap`);
      if (n === out.length) { const o = new Uint8Array(Math.min(out.length * 2, cap + 1)); o.set(out); out = o; }
      out[n++] = b;
    };
    const decode = h => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= bits(1);
        const c = h.count[len];
        if (code - c < first) return h.symbol[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw new Error("inflate: bad code");
    };
    const fixedL = new Uint8Array(288); fixedL.fill(8, 0, 144); fixedL.fill(9, 144, 256); fixedL.fill(7, 256, 280); fixedL.fill(8, 280, 288);
    const fixedD = new Uint8Array(30).fill(5);
    let last = 0;
    do {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitbuf = 0; bitcnt = 0;
        if (pos + 4 > src.length) throw new Error("inflate: truncated");
        const len = src[pos] | (src[pos + 1] << 8), nlen = src[pos + 2] | (src[pos + 3] << 8);
        if ((len ^ 0xFFFF) !== nlen) throw new Error("inflate: stored length");
        pos += 4;
        if (pos + len > src.length) throw new Error("inflate: truncated");
        for (let i = 0; i < len; i++) put(src[pos++]);
        continue;
      }
      let lh, dh;
      if (type === 1) { lh = huff(fixedL); dh = huff(fixedD); }
      else if (type === 2) {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) cl[CLORDER[i]] = bits(3);
        const ch = huff(cl), lens = new Uint8Array(nlen + ndist);
        for (let i = 0; i < nlen + ndist;) {
          const sym = decode(ch);
          if (sym < 16) lens[i++] = sym;
          else {
            let rep = 0, val = 0;
            if (sym === 16) { if (!i) throw new Error("inflate: repeat"); val = lens[i - 1]; rep = 3 + bits(2); }
            else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            if (i + rep > nlen + ndist) throw new Error("inflate: lengths");
            while (rep--) lens[i++] = val;
          }
        }
        lh = huff(lens.subarray(0, nlen)); dh = huff(lens.subarray(nlen));
      } else throw new Error("inflate: block type");
      for (;;) {
        let sym = decode(lh);
        if (sym < 256) put(sym);
        else if (sym === 256) break;
        else {
          sym -= 257;
          if (sym >= 29) throw new Error("inflate: length symbol");
          const len = LBASE[sym] + bits(LEXT[sym]);
          const ds = decode(dh);
          if (ds >= 30) throw new Error("inflate: distance symbol");
          const dist = DBASE[ds] + bits(DEXT[ds]);
          if (dist > n) throw new Error("inflate: distance too far");
          for (let i = 0; i < len; i++) put(out[n - dist]);
        }
      }
    } while (!last);
    return {data: out.slice(0, n), pos};
  }

  // maxBytes: refuse output beyond it (decompression bombs), as upstream's decompress_payload.
  function inflateSync(src, maxBytes) {
    src = src instanceof Uint8Array ? src : Uint8Array.from(src);
    if (src.length < 6) throw new Error("zlib: too short");
    const cmf = src[0], flg = src[1];
    if ((cmf & 15) !== 8 || ((cmf << 8) | flg) % 31) throw new Error("zlib: bad header");
    if (flg & 0x20) throw new Error("zlib: preset dictionary");
    const r = inflateRaw(src, 2, maxBytes);
    const p = r.pos;
    if (p + 4 > src.length) throw new Error("zlib: missing checksum");
    const want = ((src[p] << 24) | (src[p + 1] << 16) | (src[p + 2] << 8) | src[p + 3]) >>> 0;
    if (want !== adler32(r.data)) throw new Error("zlib: checksum");
    return r.data;
  }

  // ── deflater: LZ77 (32 KiB window, hash chains) + fixed Huffman ──
  function deflateSync(data) {
    data = data instanceof Uint8Array ? data : Uint8Array.from(data);
    const out = [0x78, 0x5E];   // CM=8, CINFO=7; FLEVEL=1, (0x785E % 31 == 0)
    let bitbuf = 0, bitcnt = 0;
    const putBits = (v, k) => { bitbuf |= v << bitcnt; bitcnt += k; while (bitcnt >= 8) { out.push(bitbuf & 255); bitbuf >>>= 8; bitcnt -= 8; } };
    const rev = (v, k) => { let r = 0; for (let i = 0; i < k; i++) { r = (r << 1) | (v & 1); v >>= 1; } return r; };
    const putLit = s => {
      if (s < 144) putBits(rev(0x30 + s, 8), 8);
      else if (s < 256) putBits(rev(0x190 + s - 144, 9), 9);
      else if (s < 280) putBits(rev(s - 256, 7), 7);
      else putBits(rev(0xC0 + s - 280, 8), 8);
    };
    const putLen = len => {
      let i = 28; while (LBASE[i] > len) i--;
      putLit(257 + i); if (LEXT[i]) putBits(len - LBASE[i], LEXT[i]);
    };
    const putDist = d => {
      let i = 29; while (DBASE[i] > d) i--;
      putBits(rev(i, 5), 5); if (DEXT[i]) putBits(d - DBASE[i], DEXT[i]);
    };
    putBits(1, 1); putBits(1, 2);   // BFINAL, fixed Huffman
    const HBITS = 15, head = new Int32Array(1 << HBITS).fill(-1), prev = new Int32Array(data.length);
    const hash = i => (((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & ((1 << HBITS) - 1));
    const insert = i => { if (i + 2 < data.length) { const h = hash(i); prev[i] = head[h]; head[h] = i; } };
    let i = 0;
    while (i < data.length) {
      let bestLen = 0, bestDist = 0;
      if (i + 2 < data.length) {
        let cand = head[hash(i)], chain = 64;
        const maxLen = Math.min(258, data.length - i);
        while (cand >= 0 && i - cand <= 32768 && chain--) {
          if (data[cand + bestLen] === data[i + bestLen]) {
            let l = 0; while (l < maxLen && data[cand + l] === data[i + l]) l++;
            if (l > bestLen) { bestLen = l; bestDist = i - cand; if (l === maxLen) break; }
          }
          cand = prev[cand];
        }
      }
      if (bestLen >= 3) {
        putLen(bestLen); putDist(bestDist);
        for (let k = 0; k < bestLen; k++) insert(i + k);
        i += bestLen;
      } else { putLit(data[i]); insert(i); i++; }
    }
    putLit(256);
    if (bitcnt) out.push(bitbuf & 255);
    const a = adler32(data);
    out.push((a >>> 24) & 255, (a >>> 16) & 255, (a >>> 8) & 255, a & 255);
    return Uint8Array.from(out);
  }

  return {inflateSync, deflateSync, adler32};
}));
