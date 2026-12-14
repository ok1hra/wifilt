// PAT: LZHUF compression of the FBB B2 forwarding protocol (Winlink B2F), with
// the CRC16 of the compressed data prepended (the B2 option).
//
// Hand port of la5nta/wl2k-go lzhuf/ (MIT, (C) 2016 Martin Hebnes Pedersen,
// LA5NTA), which is itself a Go port of lzhuf.c from JNOS 2. lzhuf.c is by
// Haruhiko Okumura (LZSS) and Haruyasu Yoshizaki (adaptive Huffman), English
// edit by Kenji Rikitake; its authors license it "Use, distribute, and modify
// this program freely". Port (C) 2026 RemoteQTH.com. third_party/pat/README.md.
//
// The encoder follows wl2k-go's streaming Writer step for step, so its output is
// byte-for-byte what Pat sends (tools/pat-b2f-test.js checks wl2k-go's .lzh
// vectors). Whole buffers in, whole buffers out: messages are small.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PatLzhuf = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const N = 2048;                         // ring buffer size
  const F = 60;                           // lookahead size
  const THRESHOLD = 2;
  const NIL = N;                          // leaf of the match tree
  const NUM_CHAR = 256 - THRESHOLD + F;   // kinds of characters (0..NUM_CHAR-1)
  const T = NUM_CHAR * 2 - 1;             // Huffman table size
  const R = T - 1;                        // root position
  const MAX_FREQ = 0x8000;

  // Upper 6 bits of a match position: encode tables ...
  const P_CODE = Uint8Array.from([
    0x00, 0x20, 0x30, 0x40, 0x50, 0x58, 0x60, 0x68, 0x70, 0x78, 0x80, 0x88, 0x90, 0x94, 0x98, 0x9C,
    0xA0, 0xA4, 0xA8, 0xAC, 0xB0, 0xB4, 0xB8, 0xBC, 0xC0, 0xC2, 0xC4, 0xC6, 0xC8, 0xCA, 0xCC, 0xCE,
    0xD0, 0xD2, 0xD4, 0xD6, 0xD8, 0xDA, 0xDC, 0xDE, 0xE0, 0xE2, 0xE4, 0xE6, 0xE8, 0xEA, 0xEC, 0xEE,
    0xF0, 0xF1, 0xF2, 0xF3, 0xF4, 0xF5, 0xF6, 0xF7, 0xF8, 0xF9, 0xFA, 0xFB, 0xFC, 0xFD, 0xFE, 0xFF]);
  const P_LEN = Uint8Array.from([
    3, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
    7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
    8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8]);
  // ... and the decode tables, derived from them: a first byte that starts with
  // P_CODE[u]'s P_LEN[u] bits decodes to u; the rest of that byte is the start
  // of the lower 6 bits. Equal to wl2k-go's literal dCode/dLen (tested).
  const D_CODE = new Uint8Array(256), D_LEN = new Uint8Array(256);
  for (let u = 0; u < 64; u++) {
    const span = 1 << (8 - P_LEN[u]);
    for (let k = 0; k < span; k++) { D_CODE[P_CODE[u] + k] = u; D_LEN[P_CODE[u] + k] = P_LEN[u]; }
  }

  // CRC-CCITT, XMODEM variant (table form of polynomial 0x1021).
  const CRC_TAB = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
    CRC_TAB[i] = c;
  }
  const crcStep = (b, sum) => (((sum << 8) & 0xff00) ^ CRC_TAB[(sum >> 8) & 0xff] ^ b) & 0xffff;
  // The B2 checksum: the bytes, then two zero bytes, through crcStep.
  function crc16(bytes, from = 0) {
    let sum = 0;
    for (let i = from; i < bytes.length; i++) sum = crcStep(bytes[i], sum);
    return crcStep(0, crcStep(0, sum));
  }

  // The adaptive Huffman tree shared by both directions.
  class Huffman {
    constructor() {
      this.freq = new Uint32Array(T + 1);
      this.prnt = new Int32Array(T + NUM_CHAR);
      this.son = new Int32Array(T);
      for (let i = 0; i < NUM_CHAR; i++) { this.freq[i] = 1; this.son[i] = i + T; this.prnt[i + T] = i; }
      for (let i = 0, j = NUM_CHAR; j <= R; i += 2, j++) {
        this.freq[j] = this.freq[i] + this.freq[i + 1];
        this.son[j] = i;
        this.prnt[i] = this.prnt[i + 1] = j;
      }
      this.freq[T] = 0xffff;
      this.prnt[R] = 0;
    }
    reconst() {
      const {freq, son, prnt} = this;
      for (let i = 0, j = 0; i < T; i++) {
        if (son[i] >= T) { freq[j] = (freq[i] + 1) >>> 1; son[j] = son[i]; j++; }
      }
      for (let i = 0, j = NUM_CHAR; j < T; i += 2, j++) {
        const first = freq[i] + freq[i + 1];
        freq[j] = first;
        let k = j;
        while (first < freq[k - 1]) k--;
        freq.copyWithin(k + 1, k, j); freq[k] = first;
        son.copyWithin(k + 1, k, j); son[k] = i;
      }
      for (let i = 0; i < T; i++) {
        const k = son[i];
        if (k >= T) prnt[k] = i;
        else prnt[k] = prnt[k + 1] = i;
      }
    }
    update(ch) {
      const {freq, son, prnt} = this;
      if (freq[R] === MAX_FREQ) this.reconst();
      let c = prnt[ch + T];
      for (;;) {
        freq[c]++;
        if (freq[c] <= freq[c + 1] || T + 1 <= c + 2) {
          if ((c = prnt[c]) === 0) break;
          continue;
        }
        let l = c + 1;
        const k = freq[c];
        while (k > freq[l + 1]) l++;
        freq[c] = freq[l]; freq[l] = k;
        const i = son[c];
        prnt[i] = l; if (i < T) prnt[i + 1] = l;
        const j = son[l];
        son[l] = i;
        prnt[j] = c; if (j < T) prnt[j + 1] = c;
        son[c] = j;
        if ((c = prnt[l]) === 0) break;
      }
    }
  }

  // ───────────────────────────── encoder (wl2k-go writer.go)
  class Encoder {
    constructor() {
      this.h = new Huffman();
      this.text = new Uint8Array(N + F - 1);
      this.dad = new Int32Array(N + 1);
      this.lson = new Int32Array(N + 1);
      this.rson = new Int32Array(N + 257);
      for (let i = N + 1; i <= N + 256; i++) this.rson[i] = NIL;
      for (let i = 0; i < N; i++) this.dad[i] = NIL;
      this.matchLength = 0; this.matchPosition = 0;
      this.out = []; this.putbuf = 0; this.putlen = 0;
      this.len = 0; this.r = N - F; this.s = 0; this.lastMatchLength = 0; this.preFilled = false; this.size = 0;
      this.text.fill(0x20, 0, this.r);
    }
    insertNode(r) {
      const {text, lson, rson, dad} = this;
      let cmp = 1, p = N + 1 + text[r];
      rson[r] = lson[r] = NIL;
      this.matchLength = 0;
      for (;;) {
        if (cmp >= 0) {
          if (rson[p] !== NIL) p = rson[p];
          else { rson[p] = r; dad[r] = p; return; }
        } else if (lson[p] !== NIL) p = lson[p];
        else { lson[p] = r; dad[r] = p; return; }
        let i;
        for (i = 1; i < F; i++) if ((cmp = text[r + i] - text[p + i]) !== 0) break;
        if (i > THRESHOLD) {
          if (i > this.matchLength) {
            this.matchPosition = ((r - p) & (N - 1)) - 1;
            if ((this.matchLength = i) >= F) break;
          }
          if (i === this.matchLength) {
            const c = ((r - p) & (N - 1)) - 1;
            if (c < this.matchPosition) this.matchPosition = c;
          }
        }
      }
      dad[r] = dad[p]; lson[r] = lson[p]; rson[r] = rson[p];
      dad[lson[p]] = r; dad[rson[p]] = r;
      if (rson[dad[p]] === p) rson[dad[p]] = r; else lson[dad[p]] = r;
      dad[p] = NIL;
    }
    deleteNode(p) {
      const {lson, rson, dad} = this;
      if (dad[p] === NIL) return;
      let q;
      if (rson[p] === NIL) q = lson[p];
      else if (lson[p] === NIL) q = rson[p];
      else {
        q = lson[p];
        if (rson[q] !== NIL) {
          while (rson[q] !== NIL) q = rson[q];
          rson[dad[q]] = lson[q]; dad[lson[q]] = dad[q];
          lson[q] = lson[p]; dad[lson[p]] = q;
        }
        rson[q] = rson[p]; dad[rson[p]] = q;
      }
      dad[q] = dad[p];
      if (rson[dad[p]] === p) rson[dad[p]] = q; else lson[dad[p]] = q;
      dad[p] = NIL;
    }
    write(bytes) {
      let n = 0;
      while (!this.preFilled && n < bytes.length) {    // fill the lookahead first
        this.text[this.r + this.len] = bytes[n++];
        this.size++; this.len++;
        this.insertNode(this.r - this.len);
        this.lastMatchLength = 1;
        this.preFilled = this.len === F;
      }
      while (n < bytes.length) { this.advance(bytes[n++]); this.size++; }
    }
    advance(c) {
      if (c !== undefined) {
        this.text[this.s] = c;
        if (this.s < F - 1) this.text[this.s + N] = c;
        this.len++;
      }
      this.insertNode(this.r);
      if (--this.lastMatchLength === 0) this.encode();
      this.deleteNode(this.s);
      this.s = (this.s + 1) & (N - 1);
      this.r = (this.r + 1) & (N - 1);
      this.len--;
    }
    encode() {
      if (this.len === 0) return;
      if (this.matchLength > this.len) this.matchLength = this.len;
      if (this.matchLength <= THRESHOLD) {
        this.matchLength = 1;
        this.encodeChar(this.text[this.r]);
      } else {
        this.encodeChar(255 - THRESHOLD + this.matchLength);
        this.encodePosition(this.matchPosition);
      }
      this.lastMatchLength = this.matchLength;
    }
    encodeChar(c) {
      const prnt = this.h.prnt;
      let i = 0, j = 0, k = prnt[c + T];
      for (;;) {
        i >>>= 1; j++;
        if (k & 1) i += 0x8000;      // odd node: the bigger brother
        if ((k = prnt[k]) === R) break;
      }
      this.putCode(j, i);
      this.h.update(c);
    }
    encodePosition(c) {
      const u = c >>> 6;
      this.putCode(P_LEN[u], P_CODE[u] << 8);
      this.putCode(6, (c & 0x3f) << 10);
    }
    putCode(l, c) {
      this.putbuf = (this.putbuf | (c >>> this.putlen)) & 0xffff;
      this.putlen += l;
      if (this.putlen < 8) return;
      this.out.push(this.putbuf >>> 8);
      this.putlen -= 8;
      if (this.putlen >= 8) {
        this.out.push(this.putbuf & 0xff);
        this.putlen -= 8;
        this.putbuf = (c << (l - this.putlen)) & 0xffff;
      } else {
        this.putbuf = (this.putbuf << 8) & 0xffff;
      }
    }
    finish(withCrc) {
      while (this.len > 0) this.advance();
      this.encode();
      if (this.putlen !== 0) this.out.push(this.putbuf >>> 8);
      const body = new Uint8Array(4 + this.out.length);
      const s = this.size;
      body[0] = s & 0xff; body[1] = (s >>> 8) & 0xff; body[2] = (s >>> 16) & 0xff; body[3] = (s >>> 24) & 0xff;
      body.set(this.out, 4);
      if (!withCrc) return body;
      const sum = crc16(body), all = new Uint8Array(2 + body.length);
      all[0] = sum & 0xff; all[1] = sum >>> 8;
      all.set(body, 2);
      return all;
    }
  }

  // compress(bytes, crc = true): the B2 form Winlink uses, CRC16 first.
  function compress(bytes, withCrc = true) {
    const e = new Encoder();
    e.write(bytes);
    return e.finish(withCrc);
  }

  // ───────────────────────────── decoder (wl2k-go reader.go)
  class LzhufError extends Error {}

  // decompress(bytes, crc = true) -> Uint8Array; throws LzhufError on a bad
  // checksum, a truncated stream or a size that does not match the header.
  function decompress(bytes, withCrc = true) {
    const head = withCrc ? 6 : 4;
    if (bytes.length < head) throw new LzhufError("lzhuf: truncated header");
    let p = 0, expectCrc = 0;
    if (withCrc) { expectCrc = bytes[0] | (bytes[1] << 8); p = 2; }
    if (withCrc && crc16(bytes, 2) !== expectCrc) throw new LzhufError("lzhuf: invalid checksum");
    const size = (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0;
    p += 4;
    if (size > 0x7fffffff) throw new LzhufError("lzhuf: invalid size");

    let acc = 0, bits = 0;
    const bit = () => {
      if (bits === 0) {
        if (p >= bytes.length) throw new LzhufError("lzhuf: unexpected end of data");
        acc = bytes[p++]; bits = 8;
      }
      bits--;
      return (acc >>> bits) & 1;
    };
    const byte = () => { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bit(); return v; };

    const h = new Huffman();
    const text = new Uint8Array(N);
    text.fill(0x20, 0, N - F);
    let r = N - R;
    const out = new Uint8Array(size);
    let pos = 0;
    const put = c => {
      if (pos >= size) throw new LzhufError("lzhuf: invalid checksum");   // longer than the header says
      out[pos++] = c; text[r] = c; r = (r + 1) & (N - 1);
    };
    while (pos < size) {
      let c = h.son[R];
      while (c < T) c = h.son[c + bit()];
      c -= T;
      h.update(c);
      if (c < 256) { put(c); continue; }
      let i = byte();
      const up = D_CODE[i] << 6;
      for (let j = D_LEN[i] - 2; j > 0; j--) i = (i << 1) + bit();
      const from = (r - (up | (i & 0x3f)) - 1) & (N - 1);
      const n = c - 255 + THRESHOLD;
      for (let k = 0; k < n; k++) put(text[(from + k) & (N - 1)]);
    }
    return out;
  }

  return {compress, decompress, crc16, LzhufError, D_CODE, D_LEN};
});
