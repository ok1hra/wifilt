// OHF file transfer on reliable stream #2 (upstream file_transfer.py,
// "Profile 1"): [4-byte big-endian meta_len][CBOR {name, size, sha256}][file
// bytes]. The receiver parses the header from the first chunk, follows the
// in-order deliveries, and on FIN checks SHA-256; abort() (v0.5.3) drops a transfer
// half way and says so ("aborted"). SHA-256 is computed here:
// the page is served over plain HTTP, where crypto.subtle does not exist.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-l2.js"));
  else root.OhfFiles = factory(root.OhfL2);
}(typeof globalThis === "object" ? globalThis : this, function (L) {
  "use strict";

  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);

  function sha256Hex(data) {
    const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const n = data.length, total = ((n + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(total);
    buf.set(data); buf[n] = 0x80;
    const bits = n * 8, dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(bits / 0x100000000)); dv.setUint32(total - 4, bits >>> 0);
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + 4 * i);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (hh + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    return Array.from(h, x => x.toString(16).padStart(8, "0")).join("");
  }

  // A bare file name from the peer's (v0.6.0-beta.4 _sanitize_filename / ohf-l2 sanitize_filename):
  // the last non-empty part between slashes or backslashes, a drive prefix (C:) dropped, never . or ..
  function baseName(name) {
    let base = String(name || "").replace(/\\/g, "/").split("/").filter(Boolean).pop() || "";
    if (/^[A-Za-z]:/.test(base)) base = base.slice(2);
    return !base || base === "." || base === ".." ? "received_file.bin" : base;
  }

  // -> {bytes, sha256}
  function pack(name, data) {
    const digest = sha256Hex(data);
    const meta = L.cborEncode({name: baseName(name), size: data.length, sha256: digest});
    const out = new Uint8Array(4 + meta.length + data.length);
    new DataView(out.buffer).setUint32(0, meta.length);
    out.set(meta, 4); out.set(data, 4 + meta.length);
    return {bytes: out, sha256: digest};
  }

  // -> {name, size, sha256, headerBytes} or null
  function peekHeader(buf) {
    if (buf.length < 4) return null;
    const metaLen = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0);
    if (metaLen <= 0 || metaLen > 16384 || buf.length < 4 + metaLen) return null;
    let meta;
    try { meta = L.cborDecode(buf.subarray(4, 4 + metaLen)); } catch (_e) { return null; }
    if (!meta || typeof meta !== "object" || !("name" in meta) || !("size" in meta) || !("sha256" in meta)) return null;
    return {name: String(meta.name), size: Number(meta.size) | 0, sha256: String(meta.sha256), headerBytes: 4 + metaLen};
  }

  // In-memory AutoFileReceiver. onEvent({phase: start|progress|complete|aborted|error, ...})
  function Receiver(onEvent) {
    this.onEvent = onEvent || (() => {});
    this.buf = new Uint8Array(0); this.len = 0; this.hdr = null; this.announced = false; this.peer = null;
  }
  Receiver.prototype.reset = function () { this.buf = new Uint8Array(0); this.len = 0; this.hdr = null; this.announced = false; this.peer = null; };
  // v0.5.3 (file_transfer.py AutoFileReceiver.abort): the transfer in progress dropped ->
  // {phase: "aborted", name, size, sha256, received, pct, peer, reason}, or null when none was.
  Receiver.prototype.abort = function (reason, peer) {
    const had = this.hdr != null || this.len > 0 || this.announced;
    const h = this.hdr, got = h ? Math.min(h.size, Math.max(0, this.len - h.headerBytes)) : this.len;
    const ev = {phase: "aborted", name: h ? baseName(h.name) : "incoming", size: h ? h.size : null, sha256: h ? h.sha256 : null, received: got,
      pct: h ? Math.round(1000 * got / Math.max(1, h.size)) / 10 : null, peer: peer || this.peer, reason: reason || "Aborted by operator"};
    this.reset();
    if (!had) return null;
    this.onEvent(ev);
    return ev;
  };
  Receiver.prototype.canResumeFrom = function (peer) { return this.len > 0 && peer != null && this.peer === peer; };
  Receiver.prototype.append = function (chunk) {
    if (this.len + chunk.length > this.buf.length) {
      const nb = new Uint8Array(Math.max(this.len + chunk.length, this.buf.length * 2, 4096));
      nb.set(this.buf.subarray(0, this.len)); this.buf = nb;
    }
    this.buf.set(chunk, this.len); this.len += chunk.length;
  };
  Receiver.prototype.feed = function (offset, chunk, fin, info) {
    info = info || {};
    // a new transfer at offset 0 over a half-received one (the peer's abort lost): the old one aborted
    if (offset === 0 && (this.len > 0 || this.hdr != null || this.announced)) this.abort("Replaced by new transfer", info.peer);
    if (info.peer) this.peer = info.peer;
    if (offset === this.len) this.append(chunk);
    else if (offset < this.len && offset + chunk.length > this.len) this.append(chunk.subarray(this.len - offset));
    else if (offset > this.len) return null;
    const view = this.buf.subarray(0, this.len);
    if (!this.hdr) this.hdr = peekHeader(view);
    if (this.hdr) {
      const h = this.hdr, got = Math.max(0, Math.min(h.size, this.len - h.headerBytes));
      if (!this.announced) { this.announced = true; this.onEvent({phase: "start", name: baseName(h.name), size: h.size, sha256: h.sha256, peer: this.peer, snrDb: info.snrDb}); }
      this.onEvent({phase: "progress", name: baseName(h.name), received: got, total: h.size, pct: h.size ? Math.min(100, 100 * got / h.size) : 100, peer: this.peer});
    } else this.onEvent({phase: "progress", name: "(header)", received: this.len, total: 0, pct: 0, peer: this.peer});
    if (!fin) return null;
    try {
      const h = this.hdr || peekHeader(view);
      if (!h) { this.onEvent({phase: "error", reason: "file header missing or invalid", peer: this.peer}); return null; }
      const body = view.slice(h.headerBytes, h.headerBytes + h.size);
      const rec = {phase: "complete", name: baseName(h.name), size: h.size, sha256: h.sha256, shaOk: sha256Hex(body) === h.sha256,
        complete: body.length === h.size, data: body, peer: this.peer, snrDb: info.snrDb};
      this.onEvent(rec);
      return rec;
    } finally { this.reset(); }
  };

  // The files going out: one is sent, the others wait behind it on the stream (link engine v0.6.1-beta.6,
  // upstream #133). o: {engine(), say(text), sent(name, bytes), changed()}
  function Sender(o) { this.o = o; this.list = []; }   // [{id, name, total}]
  Sender.prototype.send = async function (f) {
    const data = new Uint8Array(await f.arrayBuffer()), e = this.o.engine();
    if (!e || e.state !== "CONNECTED") return;
    const {bytes} = pack(f.name, data);
    this.list.push({id: e.sendStreamTransfer(L.STREAM.FILE, bytes, {fin: true, urgent: false, compressible: true}).id, name: f.name, total: bytes.length});
    this.o.sent(f.name, data.length);
    this.o.changed();
  };
  Sender.prototype.done = function (id) {
    const f = this.list.find(x => x.id === id);
    this.list = this.list.filter(x => x !== f);
    if (f) { this.o.say(`File ${f.name} delivered`); this.o.changed(); }
  };
  // an abort or the end of the link takes the waiting ones too
  Sender.prototype.drop = function (why) {
    if (this.list.length) this.o.say(`File ${this.list.map(f => f.name).join(", ")} not sent: ${why}`);
    this.list = [];
  };
  Sender.prototype.text = function () {
    const e = this.o.engine(), [f, ...rest] = this.list, st = f && e && e.streams.get(L.STREAM.FILE);
    if (!st) return "";
    const pct = st.txId === f.id ? Math.min(100, Math.round(100 * st.txAckedOffset / f.total)) : 0;
    return `${f.name}: ${pct} % acknowledged` + (rest.length ? `, then ${rest.map(x => x.name).join(", ")}` : "");
  };

  return {pack, peekHeader, Receiver, Sender, sha256Hex, baseName, STREAM: L.STREAM.FILE};
}));
