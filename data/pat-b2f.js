// PAT: the Winlink message structure and the B2 forwarding protocol (B2F) over
// any byte link: an ARQ connection to an RMS gateway or a P2P station.
//
// Hand port of la5nta/wl2k-go fbb/ (MIT, (C) 2015-2016 Martin Hebnes Pedersen,
// LA5NTA) to an event-driven JS session; the protocol itself is WDT's
// published Open B2F specification. The secure-login salt reached wl2k-go from
// paclink-unix; it is an interoperability constant of the Winlink system.
// Port (C) 2026 RemoteQTH.com. third_party/pat/README.md,
// docs/pat-implementation.md.
//
// No DOM, no storage: the page gives a Session its outbound messages and
// callbacks, feeds it link bytes and awaits run().
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./pat-lzhuf.js"));
  else root.PatB2f = factory(root.PatLzhuf);
})(typeof self !== "undefined" ? self : this, function (Lzhuf) {
  "use strict";

  // ───────────────────────────── bytes and text
  const utf8Enc = new TextEncoder();
  const utf8Dec = new TextDecoder("utf-8", {fatal: false});
  const utf8Strict = new TextDecoder("utf-8", {fatal: true});
  const ascii = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
  const latin1Str = b => { let s = ""; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode.apply(null, b.subarray(i, i + 4096)); return s; };
  const isLatin1 = s => !/[^\u0000-ÿ]/.test(s);
  const validUtf8 = b => { try { utf8Strict.decode(b); return true; } catch (_e) { return false; } };
  function concat(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  // Text in a named charset. ISO-8859-1 is Winlink's default; anything that does
  // not fit it (Czech, for one) goes as UTF-8 and says so in Content-Type.
  function encodeText(s, charset) { return /^utf-?8$/i.test(charset) ? utf8Enc.encode(s) : ascii(s); }
  function decodeText(b, charset) {
    const cs = String(charset || "").toLowerCase();
    if (cs === "utf-8" || cs === "utf8") return utf8Dec.decode(b);
    if (cs === "" && validUtf8(b)) return utf8Dec.decode(b);
    return latin1Str(b);   // ISO-8859-1, US-ASCII and, close enough, windows-1252
  }

  // ───────────────────────────── MD5 (RFC 1321): secure login only
  const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const MD5_K = new Int32Array(64);
  for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  function md5(bytes) {
    const n = bytes.length, words = (((n + 8) >>> 6) + 1) * 16;
    const m = new Int32Array(words);
    for (let i = 0; i < n; i++) m[i >> 2] |= bytes[i] << ((i % 4) * 8);
    m[n >> 2] |= 0x80 << ((n % 4) * 8);
    m[words - 2] = (n * 8) | 0;
    m[words - 1] = Math.floor(n / 0x20000000);
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    for (let off = 0; off < words; off += 16) {
      let a = a0, b = b0, c = c0, d = d0;
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (b & c) | (~b & d); g = i; }
        else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
        else { f = c ^ (b | ~d); g = (7 * i) & 15; }
        const s = MD5_S[(i >> 4) * 4 + (i & 3)];
        const t = (a + f + MD5_K[i] + m[off + g]) | 0;
        a = d; d = c; c = b;
        b = (b + ((t << s) | (t >>> (32 - s)))) | 0;
      }
      a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
    }
    const out = new Uint8Array(16);
    [a0, b0, c0, d0].forEach((v, k) => { for (let j = 0; j < 4; j++) out[k * 4 + j] = (v >>> (j * 8)) & 0xff; });
    return out;
  }

  // ───────────────────────────── secure login (wl2k-go secure.go)
  const SECURE_SALT = Uint8Array.from([
    77, 197, 101, 206, 190, 249, 93, 200, 51, 243, 93, 237, 71, 94, 239, 138, 68, 108, 70, 185, 225, 137,
    217, 16, 51, 122, 193, 48, 194, 195, 198, 175, 172, 169, 70, 84, 61, 62, 104, 186, 114, 52, 61, 168,
    66, 129, 192, 208, 187, 249, 232, 193, 41, 113, 41, 45, 240, 16, 29, 228, 208, 228, 61, 20]);
  function secureLoginResponse(challenge, password) {
    const sum = md5(concat([ascii(challenge), utf8Enc.encode(password), SECURE_SALT]));
    let pr = sum[3] & 0x3f;
    for (let i = 2; i >= 0; i--) pr = (pr << 8) | sum[i];
    return String(pr).padStart(8, "0").slice(-8);
  }

  // ───────────────────────────── RFC 2047 words (subject, file names, titles)
  const qPrintable = b => b >= 0x21 && b <= 0x7e && b !== 0x3d && b !== 0x3f && b !== 0x5f;
  // Like Go's mime.QEncoding.Encode: printable ASCII stays as it is, anything
  // else becomes one or more =?charset?q?...?= words of at most 75 characters.
  function qEncode(s) {
    if (/^[\x20-\x7e]*$/.test(s)) return s;
    const charset = isLatin1(s) ? "ISO-8859-1" : "UTF-8";
    const head = `=?${charset}?q?`, max = 75 - head.length - 2;
    const words = [];
    let cur = "";
    for (const ch of s) {
      const bytes = charset === "UTF-8" ? utf8Enc.encode(ch) : ascii(ch);
      let enc = "";
      for (const b of bytes) enc += b === 0x20 ? "_" : qPrintable(b) ? String.fromCharCode(b) : "=" + b.toString(16).toUpperCase().padStart(2, "0");
      if (cur.length + enc.length > max) { words.push(cur); cur = ""; }
      cur += enc;
    }
    words.push(cur);
    return words.map(w => head + w + "?=").join(" ");
  }
  function wordDecode(s) {
    if (!s.includes("=?")) {
      // No encoded word: raw ISO-8859-1 (Winlink Express) or UTF-8 (the CMS).
      const b = ascii(s);
      return /[^\u0000-ÿ]/.test(s) ? s : validUtf8(b) ? utf8Dec.decode(b) : s;
    }
    return s.replace(/=\?([^?]+)\?([qQbB])\?([^?]*)\?=(\s+(?==\?))?/g, (_m, cs, enc, text) => {
      let bytes;
      if (enc === "b" || enc === "B") {
        const bin = atob(text);
        bytes = ascii(bin);
      } else {
        const out = [];
        for (let i = 0; i < text.length; i++) {
          const c = text[i];
          if (c === "_") out.push(0x20);
          else if (c === "=" && i + 2 < text.length + 1 && /^[0-9a-fA-F]{2}$/.test(text.slice(i + 1, i + 3))) { out.push(parseInt(text.slice(i + 1, i + 3), 16)); i += 2; }
          else out.push(c.charCodeAt(0) & 0xff);
        }
        bytes = Uint8Array.from(out);
      }
      return decodeText(bytes, cs.split("*")[0]);
    });
  }

  // ───────────────────────────── addresses (wl2k-go message.go)
  // "N0CALL" or "n0call@winlink.org" -> a Winlink account; anything else with
  // "@" -> SMTP:...; "PROTO:addr" stays as it is.
  function parseAddress(s) {
    s = String(s || "").trim();
    let proto = "", addr;
    const colon = s.split(":"), at = s.split("@");
    if (colon.length === 2) { proto = colon[0]; addr = colon[1]; }
    else if (at.length === 1) addr = s;
    else if (at[1].toLowerCase() === "winlink.org") addr = at[0];
    else { proto = "SMTP"; addr = s; }
    if (!proto) addr = addr.toUpperCase();
    return {proto, addr};
  }
  const addressString = a => (a.proto ? `${a.proto}:${a.addr}` : a.addr);
  const sameAddress = (a, b) => addressString(a).toLowerCase() === addressString(b).toLowerCase();

  // ───────────────────────────── dates: "YYYY/MM/DD HH:MM", UTC
  const pad2 = n => String(n).padStart(2, "0");
  function formatDate(d) {
    return `${d.getUTCFullYear()}/${pad2(d.getUTCMonth() + 1)}/${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  }
  // The documented layout plus the variants wl2k-go has met in the field
  // (RMS Relay store-and-forward, radio-only relays, old BPQ) and RFC 5322.
  function parseDate(s) {
    s = String(s || "").trim();
    let m = /^(\d{4})[/.-](\d{2})[/.-](\d{2}) (\d{2}):(\d{2})$/.exec(s);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    const t = Date.parse(s);
    return Number.isFinite(t) ? new Date(t) : null;
  }

  // ───────────────────────────── message IDs
  const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  // 12 base32 characters, like wl2k-go's; random instead of an MD5 of the time
  // and call, which only has to be unique.
  function generateMid() {
    const r = new Uint8Array(12);
    (globalThis.crypto || require("crypto").webcrypto).getRandomValues(r);
    let s = "";
    for (const b of r) s += B32[b & 31];
    return s;
  }

  // ───────────────────────────── message structure (wl2k-go message.go/header.go)
  const canonicalKey = k => k.toLowerCase().replace(/(^|-)([a-z])/g, (_m, d, c) => d + c.toUpperCase());

  // Headers keep wl2k-go's order on the wire: Mid first, the rest sorted.
  class Headers {
    constructor() { this.map = new Map(); }
    get(k) { const v = this.map.get(canonicalKey(k)); return v ? v[0] : ""; }
    all(k) { return this.map.get(canonicalKey(k)) || []; }
    set(k, v) { this.map.set(canonicalKey(k), [String(v)]); }
    add(k, v) { const key = canonicalKey(k); if (!this.map.has(key)) this.map.set(key, []); this.map.get(key).push(String(v)); }
    del(k) { this.map.delete(canonicalKey(k)); }
    toObject() { return Object.fromEntries(this.map); }
    serialize() {
      const mid = this.get("Mid");
      if (!mid) throw new Error("Missing MID in header");
      let s = `Mid: ${mid}\r\n`;
      for (const k of [...this.map.keys()].filter(k => k !== "Mid").sort()) {
        for (const v of this.map.get(k)) s += `${k}: ${v.trim()}\r\n`;
      }
      return s;
    }
  }

  // Body text -> bytes: CRLF line ends, no line over 1000 bytes with its CRLF.
  function bodyBytes(text, charset) {
    const lines = String(text).split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    let s = "";
    for (let line of lines) {
      if (line.endsWith("\r")) line = line.slice(0, -1);
      do { s += line.slice(0, 998) + "\r\n"; line = line.slice(998); } while (line.length);
    }
    return encodeText(s, charset);
  }

  // buildMessage({mid?, date?, type?, from, to:[...], cc?:[...], subject, body,
  // files?:[{name, data}], mbo?, extraHeaders?}) -> {mid, bytes, headers}
  function buildMessage(o) {
    const h = new Headers();
    const mid = o.mid || generateMid();
    h.set("Mid", mid);
    h.set("Date", formatDate(o.date instanceof Date ? o.date : new Date()));
    h.set("Type", o.type || "Private");
    h.set("From", addressString(parseAddress(o.from)));
    for (const a of o.to || []) h.add("To", addressString(parseAddress(a)));
    for (const a of o.cc || []) h.add("Cc", addressString(parseAddress(a)));
    h.set("Subject", qEncode(o.subject || ""));
    h.set("Mbo", o.mbo || parseAddress(o.from).addr);
    const charset = isLatin1(o.body || "") ? "ISO-8859-1" : "UTF-8";
    h.set("Content-Type", `text/plain; charset=${charset}`);
    h.set("Content-Transfer-Encoding", "8bit");
    for (const [k, v] of Object.entries(o.extraHeaders || {})) h.set(k, v);
    const body = bodyBytes(o.body || "", charset);
    h.set("Body", body.length);
    const files = (o.files || []).map(f => ({name: f.name, data: f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data)}));
    for (const f of files) h.add("File", `${f.data.length} ${qEncode(f.name)}`);
    const parts = [ascii(h.serialize() + "\r\n"), body];
    if (files.length) parts.push(ascii("\r\n"));
    for (const f of files) { parts.push(f.data, ascii("\r\n")); }
    return {mid, bytes: concat(parts), headers: h};
  }

  // Same checks as wl2k-go Message.Validate (the CMS refuses the rest).
  function validateMessage(m) {
    const subj = m.headers.get("Subject");
    if (!m.mid) return "Empty MID";
    if (m.mid.length > 12) return "MID too long";
    if (!m.to.length && !m.cc.length) return "No recipient";
    if (!m.headers.get("From")) return "Empty From field";
    if (!(+m.headers.get("Body") > 0)) return "Empty body";
    if (!subj) return "Empty subject";
    if (subj.length > 128) return "Subject too long";
    for (const f of m.files) if (f.name.length > 255) return `Attachment file name too long: ${f.name}`;
    return null;
  }

  class MessageError extends Error {}

  // parseMessage(bytes) -> {mid, date, type, from, to, cc, subject, body,
  // charset, files:[{name, data}], headers}; throws MessageError.
  function parseMessage(bytes) {
    let p = 0;
    while (p < bytes.length && (bytes[p] === 0x20 || (bytes[p] >= 0x09 && bytes[p] <= 0x0d))) p++;
    const h = new Headers();
    let last = null, sawHeader = false;
    for (;;) {
      let e = p;
      while (e < bytes.length && bytes[e] !== 0x0a) e++;
      if (e >= bytes.length) throw new MessageError("message header not terminated");
      let line = latin1Str(bytes.subarray(p, e));
      p = e + 1;
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line === "") break;
      if ((line[0] === " " || line[0] === "\t") && last) {
        const v = h.map.get(last); v[v.length - 1] += " " + line.trim();
        continue;
      }
      const i = line.indexOf(":");
      if (i <= 0) throw new MessageError(`malformed header line: ${line.slice(0, 40)}`);
      last = canonicalKey(line.slice(0, i).trim());
      h.add(last, line.slice(i + 1).trim());
      sawHeader = true;
    }
    if (!sawHeader) throw new MessageError("message has no header");
    const section = n => {
      if (!(n >= 0) || p + n > bytes.length) throw new MessageError("unexpected end of message");
      const data = bytes.slice(p, p + n);
      p += n;
      if (p < bytes.length) {
        if (bytes[p] === 0x0d && bytes[p + 1] === 0x0a) p += 2;
        else if (bytes[p] === 0x0a) p += 1;
        else throw new MessageError("unexpected end of section");
      }
      return data;
    };
    const ct = h.get("Content-Type");
    const csMatch = /charset="?([^";\s]+)"?/i.exec(ct);
    const charset = csMatch ? csMatch[1] : "";
    const bodyRaw = section(parseInt(h.get("Body"), 10) || 0);
    const files = h.all("File").map(v => {
      const sp = v.indexOf(" ");
      if (sp < 0) throw new MessageError(`failed to parse file header: ${v}`);
      return {name: wordDecode(v.slice(sp + 1)), data: section(parseInt(v.slice(0, sp), 10))};
    });
    const date = parseDate(h.get("Date"));
    if (h.get("Date") && !date) throw new MessageError(`unparseable date: ${h.get("Date")}`);
    return {
      mid: h.get("Mid"), date, type: h.get("Type"), mbo: h.get("Mbo"),
      from: parseAddress(h.get("From")), to: h.all("To").map(parseAddress), cc: h.all("Cc").map(parseAddress),
      subject: wordDecode(h.get("Subject")), body: decodeText(bodyRaw, charset), charset, files, headers: h,
    };
  }

  // Which outbox messages may go over this connection (wl2k-go mailbox
  // GetOutbound): to a CMS, everything but P2P-only; to a P2P station, only
  // messages whose single receiver is one of the addresses it asked for.
  function deliverable(msg, remoteFw) {
    const receivers = [...msg.to, ...msg.cc];
    if (remoteFw.length) return receivers.length === 1 && remoteFw.some(fw => sameAddress(fw, receivers[0]));
    return msg.headers.get("X-P2POnly") !== "true";
  }

  // ───────────────────────────── proposals (wl2k-go proposal.go)
  const PROP_WL2K = "C";
  function precedence(title) {
    if (title.includes("//WL2K Z/")) return 0;   // flash
    if (title.includes("//WL2K O/")) return 1;   // immediate
    if (title.includes("//WL2K P/")) return 2;   // priority
    return 3;                                    // routine
  }
  // An outbound message ready to propose: compressed once per session.
  function makeProposal(mid, title, data) {
    const compressed = Lzhuf.compress(data);
    return {code: PROP_WL2K, msgType: "EM", mid, title: title || "No title", size: data.length,
      compressed, compressedSize: compressed.length, answer: null, offset: 0};
  }
  function sortProposals(props) {
    props.sort((a, b) => a.compressedSize - b.compressedSize || (a.mid < b.mid ? -1 : a.mid > b.mid ? 1 : 0));
    return props.map((p, i) => [p, i]).sort((x, y) => precedence(x[0].title) - precedence(y[0].title) || x[1] - y[1]).map(x => x[0]);
  }
  function parseProposal(line) {
    if (line.length < 4 || line[0] !== "F") throw new Error("Unexpected end of proposal line");
    const code = line[1];
    if (code === "A" || code === "B") return {code, mid: "", size: 0, compressedSize: 0};   // never offered by Winlink
    if (code !== "C" && code !== "D") throw new Error(`Unsupported proposal code '${code}'`);
    const parts = line.slice(3).split(" ");
    if (parts.length < 5) throw new Error(`Malformed proposal: ${line.slice(2)}`);
    if (parts.length > 5) throw new Error(`Too many parts in proposal: ${line}`);
    if (parts[0] !== "EM" && parts[0] !== "CM") throw new Error(`Expected message type CM or EM, but found ${parts[0]}`);
    return {code, msgType: parts[0], mid: parts[1], size: parseInt(parts[2], 10) || 0,
      compressedSize: parseInt(parts[3], 10) || 0, answer: null, offset: 0};
  }
  // Checksum of a proposal block: every line with its CR, summed, negated.
  const lineSum = line => { let s = 0; for (let i = 0; i < line.length; i++) s += line.charCodeAt(i); return s + 13; };
  const blockChecksum = lines => (-lines.reduce((s, l) => s + lineSum(l), 0)) & 0xff;
  function parseProposalAnswer(str, props) {
    str = str.replace(/^FS /, "");
    for (let i = 0; str.length; i++) {
      if (i >= props.length) throw new Error("Got answer for more proposals than expected");
      const c = str[0];
      str = str.slice(1);
      const p = props[i];
      if ("Yy+".includes(c)) p.answer = "+";
      else if ("NnRr-".includes(c)) p.answer = "-";
      else if ("LlHh=".includes(c)) p.answer = "=";
      else if ("Aa!".includes(c)) {
        const m = /^\d+/.exec(str);
        if (!m) throw new Error("Got offset request without offset index");
        p.answer = "+";
        p.offset = +m[0] > 999999 ? 0 : +m[0];   // past the protocol's 6 digits: start over
        str = str.slice(m[0].length);
      } else throw new Error(`Invalid character (${c}) in proposal answer line`);
    }
  }

  const parsePM = line => {
    const parts = line.replace(/^;PM: /, "").split(" ");
    if (parts.length < 5) return null;
    return {to: parseAddress(parts[0]), mid: parts[1], size: parseInt(parts[2], 10) || 0,
      from: parseAddress(parts[3]), subject: parts.slice(4).join(" ")};
  };
  const parseFW = line => {
    if (!line.startsWith(";FW: ")) throw new Error("Malformed forward line");
    return line.slice(5).split(" ").filter(Boolean).map(s => parseAddress(s.split("|")[0]));
  };
  const isSID = l => l.startsWith("[") && l.endsWith("]");
  const parseSID = l => {
    const m = /\[.*-(.*)\]/.exec(l);
    if (!m) throw new Error(`Bad SID line: ${l}`);
    return m[1].toUpperCase();
  };
  // A "***" line from the remote is an error report; text after the last "*".
  const remoteError = l => {
    if (!l.startsWith("*")) return null;
    const i = l.lastIndexOf("*");
    return i + 1 >= l.length ? null : l.slice(i + 1).trim();
  };
  // wl2k-go cleanString: trim, drop a leading/trailing NUL.
  function cleanLine(s) {
    s = s.trim();
    if (s.startsWith("\0")) s = s.slice(1);
    if (s.endsWith("\0")) s = s.slice(0, -2);
    return s;
  }

  // ───────────────────────────── byte stream with awaitable reads
  class ConnLost extends Error { constructor(m) { super(m || "connection lost"); } }
  class ByteReader {
    constructor() { this.buf = new Uint8Array(0); this.pos = 0; this.waiter = null; this.closed = null; }
    push(bytes) {
      if (!bytes || !bytes.length) return;
      const rest = this.buf.subarray(this.pos);
      const nb = new Uint8Array(rest.length + bytes.length);
      nb.set(rest); nb.set(bytes, rest.length);
      this.buf = nb; this.pos = 0;
      this.wake();
    }
    close(reason) { if (!this.closed) { this.closed = reason || "connection lost"; this.wake(); } }
    wake() { const w = this.waiter; this.waiter = null; if (w) w(); }
    get available() { return this.buf.length - this.pos; }
    async need(n) {
      while (this.available < n) {
        if (this.closed) throw new ConnLost(this.closed);
        await new Promise(res => { this.waiter = res; });
      }
    }
    async peek() { await this.need(1); return this.buf[this.pos]; }
    async byte() { await this.need(1); return this.buf[this.pos++]; }
    async bytes(n) { await this.need(n); const b = this.buf.slice(this.pos, this.pos + n); this.pos += n; return b; }
    // Up to and including the delimiter; returns the bytes without it.
    async until(delim) {
      for (;;) {
        const i = this.buf.indexOf(delim, this.pos);
        if (i >= 0) { const b = this.buf.slice(this.pos, i); this.pos = i + 1; return b; }
        if (this.closed) throw new ConnLost(this.closed);
        await new Promise(res => { this.waiter = res; });
      }
    }
  }

  // ───────────────────────────── session (wl2k-go wl2k.go, handshake.go, b2f.go)
  const SOH = 1, STX = 2, EOT = 4, NUL = 0;
  const MAX_BLOCK = 5;         // proposals per block
  const MAX_DATA = 250;        // bytes per STX block (paclink-unix's size; protocol max 255)

  // new Session({mycall, targetcall, locator, master, ua:{name, version},
  //   write(bytes), password(addr) -> string, auxAddresses:[...], motd:[...],
  //   outbound(remoteFw) -> [{mid, subject, bytes}], inboundAnswer(prop) -> "+"|"-"|"=",
  //   inbound(message, raw) (may be async), sent(mid, rejected), deferred(mid),
  //   status({phase, sending|receiving, done, total}), log(text, dir)})
  //
  // master: the side that speaks first, i.e. the station that was called (an
  // RMS, or this station answering a P2P call). A client calling out is not.
  class Session {
    constructor(o) {
      this.o = o;
      this.mycall = String(o.mycall).toUpperCase();
      this.targetcall = String(o.targetcall || "").toUpperCase();
      this.master = !!o.master;
      this.localFw = [parseAddress(this.mycall), ...(o.auxAddresses || []).map(parseAddress)];
      this.remoteFw = [];
      this.remoteSid = "";
      this.pending = new Map();
      this.stats = {sent: [], received: [], deferred: [], rejected: []};
      this.quitSent = false; this.quitReceived = false; this.remoteNoMsgs = false;
      this.rd = new ByteReader();
      this.phase = "idle";
    }
    feed(bytes) { this.rd.push(bytes); }
    close(reason) { this.rd.close(reason); }
    done() { return this.quitSent || this.quitReceived; }
    log(text, dir) { if (this.o.log) this.o.log(text, dir || "info"); }
    status(s) { if (this.o.status) this.o.status(Object.assign({phase: this.phase}, s)); }
    setPhase(p) { this.phase = p; this.status({}); }
    send(str) { this.log(str.replace(/\r$/, ""), "tx"); this.o.write(ascii(str)); }

    async run() {
      try {
        this.setPhase("handshake");
        await this.handshake();
        for (let myTurn = !this.master; !this.done(); myTurn = !myTurn) {
          if (myTurn) this.quitSent = await this.handleOutbound();
          else this.quitReceived = await this.handleInbound();
        }
        this.setPhase("done");
        return this.stats;
      } catch (e) {
        if (!(e instanceof ConnLost) && !this.rd.closed) {
          try { this.o.write(ascii(`*** ${e.message}\r\n`)); } catch (_e) { /* link gone */ }
        }
        this.setPhase("failed");
        throw e;
      }
    }

    async line(parseErr = true) {
      const raw = await this.rd.until(13);
      const l = cleanLine(latin1Str(raw));
      this.log(l, "rx");
      const err = remoteError(l);
      if (parseErr && err) throw new Error(err);
      return l;
    }

    async handshake() {
      if (this.master) {
        for (const l of this.o.motd || []) this.send(`${l}\r`);
        await this.sendHandshake("");
      }
      const hs = await this.readHandshake();
      if (!hs.sid) throw new Error("No sid in handshake");
      this.remoteSid = hs.sid;
      this.remoteFw = hs.fw;
      if (!this.master) await this.sendHandshake(hs.challenge);
    }

    async readHandshake() {
      const hs = {sid: "", fw: [], challenge: ""};
      for (;;) {
        if (this.master && (await this.rd.peek()) === 0x46) return hs;   // 'F': the remote's first turn
        // "*** MTD Stats ..." from a CMS is not an error here.
        const l = await this.line(false);
        if (isSID(l)) {
          hs.sid = parseSID(l);
          if (!hs.sid.includes("B2")) throw new Error("Remote does not support B2 Forwarding Protocol");
        } else if (l.startsWith(";FW")) hs.fw = parseFW(l);
        else if (l.startsWith(";PQ")) hs.challenge = l.slice(5).trim();
        else if (l.endsWith(">")) return hs;
      }
    }

    async password(addr) {
      if (!this.o.password) return "";
      return String((await this.o.password(addr)) || "");
    }

    async sendHandshake(challenge) {
      if (challenge) this.setPhase("login");
      let s = ";FW:";
      for (let i = 0; i < this.localFw.length; i++) {
        const a = this.localFw[i];
        const pw = challenge && i > 0 ? await this.password(a) : "";
        // Winlink Express separates an auxiliary address's hash with "|".
        s += pw ? ` ${a.addr}|${secureLoginResponse(challenge, pw)}` : ` ${a.addr}`;
      }
      s += "\r";
      const ua = this.o.ua || {name: "WIFILT", version: "0"};
      s += `[${ua.name}-${ua.version}-B2FHM$]\r`;
      if (challenge) {
        const pw = await this.password(this.localFw[0]);
        if (!pw) throw new Error("Secure login challenge received, but no password is set");
        s += `;PR: ${secureLoginResponse(challenge, pw)}\r`;
      }
      s += `; ${this.targetcall} DE ${this.mycall} (${this.o.locator || ""})${this.master ? ">" : ""}\r`;
      for (const l of s.split("\r").slice(0, -1)) this.log(l, "tx");
      this.o.write(ascii(s));
    }

    outboundProposals() {
      if (!this.o.outbound) return [];
      const props = [];
      for (const m of this.o.outbound(this.remoteFw)) {
        try { props.push(Object.assign(makeProposal(m.mid, m.subject, m.bytes), {source: m})); } catch (e) { this.log(`ignoring outbound ${m.mid}: ${e.message}`, "error"); }
      }
      return sortProposals(props);
    }

    async handleOutbound() {
      this.setPhase("sending");
      const outbound = this.outboundProposals();
      if (!outbound.length) {
        const resp = this.remoteNoMsgs ? "FQ" : "FF";
        this.send(`${resp}\r`);
        return this.remoteNoMsgs;
      }
      const sent = await this.sendOutbound(outbound);
      for (const [mid, rej] of sent) {
        if (!rej) continue;
        this.stats.rejected.push(mid);
        if (this.o.sent) this.o.sent(mid, true);
        sent.delete(mid);
      }
      // After a turnover only 'F' or ';' is valid; anything else ("*** ...")
      // means the block did not arrive.
      const c = await this.rd.peek();
      if (c !== 0x46 && c !== 0x3b) {
        const l = await this.line(false);
        throw new Error(remoteError(l) || `Unexpected response: '${l}'`);
      }
      for (const [mid] of sent) {
        this.stats.sent.push(mid);
        if (this.o.sent) this.o.sent(mid, false);
      }
      return false;
    }

    async sendOutbound(all) {
      const sent = new Map();
      const outbound = all.slice(0, MAX_BLOCK);
      const lines = outbound.map(p => `F${p.code} ${p.msgType} ${p.mid} ${p.size} ${p.compressedSize} 0`);
      const sum = blockChecksum(lines);
      let s = "";
      for (const l of lines) { s += l + "\r"; this.log(l, "tx"); }
      const prompt = `F> ${sum.toString(16).toUpperCase().padStart(2, "0")}`;
      this.log(prompt, "tx");
      this.o.write(ascii(s + prompt + "\r"));
      let reply = "";
      while (!reply) {
        const l = await this.line();
        if (l.startsWith("FS ")) reply = l;
        else if (l.startsWith(";PM")) { const pm = parsePM(l); if (pm) this.pending.set(pm.mid, pm); }
        else if (l.startsWith(";") || l === "") continue;
        else throw new Error(`Expected proposal answer from remote. Got: "${l}"`);
      }
      parseProposalAnswer(reply, outbound);
      for (const p of outbound) {
        if (p.answer === "=") { this.stats.deferred.push(p.mid); if (this.o.deferred) this.o.deferred(p.mid); }
        else if (p.answer === "-") sent.set(p.mid, true);
        else if (p.answer === "+") { await this.writeCompressed(p); sent.set(p.mid, false); }
      }
      return sent;
    }

    async writeCompressed(p) {
      const title = qEncode(p.title.slice(0, 80)), offset = String(p.offset);
      this.log(`Transmitting [${p.title}] [offset ${p.offset}]`, "info");
      if (p.compressedSize < 6) throw new Error("Invalid compressed data");
      const head = concat([Uint8Array.of(SOH, title.length + offset.length + 2), ascii(title), Uint8Array.of(NUL), ascii(offset), Uint8Array.of(NUL)]);
      const data = p.compressed.subarray(p.offset);
      const parts = [head];
      let sum = 0;
      for (let i = 0; i < data.length; i += MAX_DATA) {
        const chunk = data.subarray(i, i + MAX_DATA);
        parts.push(Uint8Array.of(STX, chunk.length), chunk);
        for (const b of chunk) sum += b;
      }
      parts.push(Uint8Array.of(EOT, (-sum) & 0xff));
      const bytes = concat(parts);
      this.o.write(bytes);
      this.status({sending: {mid: p.mid, title: p.title, size: p.size, compressedSize: p.compressedSize}, queued: bytes.length});
    }

    async handleInbound() {
      this.setPhase("receiving");
      const proposals = [];
      const lines = [];
      let quit = false;
      for (;;) {
        const l = await this.line();
        if (l.startsWith(";PM")) { const pm = parsePM(l); if (pm) this.pending.set(pm.mid, pm); continue; }
        if (l === "" || l[0] === ";") continue;
        if (l.length < 2 || l[0] !== "F") throw new Error(`Got unexpected protocol line: '${l}'`);
        const cmd = l.slice(0, 2);
        if (cmd === "FA" || cmd === "FB" || cmd === "FC" || cmd === "FD") {
          lines.push(l);
          const prop = parseProposal(l);
          prop.pending = this.pending.get(prop.mid) || null;
          proposals.push(prop);
        } else if (cmd === "FF") { this.remoteNoMsgs = true; break; }
        else if (cmd === "FQ") { quit = true; break; }
        else if (cmd === "F>") {
          const ours = blockChecksum(lines), theirs = parseInt(l.slice(3), 16);
          if (theirs !== ours) throw new Error(`Checksum error (${ours}-${theirs})`);
          if (!proposals.length) { this.remoteNoMsgs = true; return false; }
          this.remoteNoMsgs = false;
          this.answerProposals(proposals);
          break;   // the turn passes back, whatever was accepted
        } else throw new Error(`Unknown protocol command ${l[1]}`);
      }
      for (const p of proposals) {
        if (p.answer !== "+") continue;
        const compressed = await this.readCompressed(p);
        const raw = Lzhuf.decompress(compressed);
        const msg = parseMessage(raw);
        if (this.o.inbound) await this.o.inbound(msg, raw);
        this.stats.received.push(p.mid);
      }
      return quit;
    }

    answerProposals(proposals) {
      const seen = new Set();
      for (const p of proposals) {
        // Radio-only gateways sometimes offer one MID twice in a block: defer the copy.
        if (seen.has(p.mid)) p.answer = "=";
        else if (p.code !== PROP_WL2K) p.answer = "=";
        else if (!this.o.inboundAnswer) p.answer = "=";
        else p.answer = this.o.inboundAnswer(p) || "=";
        seen.add(p.mid);
      }
      this.send(`FS ${proposals.map(p => p.answer).join("")}\r`);
    }

    async readCompressed(p) {
      const c = await this.rd.byte();
      if (c === 0x2a) {   // '*'
        const l = await this.line(false);
        throw new Error(`Got error from CMS: ${l}`);
      }
      if (c !== SOH) throw new Error(`First byte not as expected, got ${c}`);
      const headerLength = await this.rd.byte();
      const titleRaw = latin1Str(await this.rd.until(NUL));
      const offsetStr = latin1Str(await this.rd.until(NUL));
      if (headerLength !== titleRaw.length + offsetStr.length + 2) {
        throw new Error(`Header length mismatch: expected ${headerLength}, got ${titleRaw.length + offsetStr.length + 2}`);
      }
      const offset = parseInt(offsetStr, 10);
      if (!Number.isFinite(offset)) throw new Error("Offset header not parseable as integer");
      if (offset !== p.offset) throw new Error(`Expected offset ${p.offset}, got ${offset}`);
      p.title = wordDecode(titleRaw);
      this.log(`Receiving [${p.title}] [offset ${p.offset}]`, "info");
      const parts = [];
      let got = 0, sum = 0;
      const report = () => this.status({receiving: {mid: p.mid, title: p.title, size: p.size, compressedSize: p.compressedSize}, done: got, total: p.compressedSize});
      report();
      for (;;) {
        const b = await this.rd.byte();
        if (b === STX) {
          const len = (await this.rd.byte()) || 256;
          const chunk = await this.rd.bytes(len);
          for (const x of chunk) sum = (sum + x) & 0xff;
          parts.push(chunk); got += len;
          report();
        } else if (b === EOT) {
          sum = (sum + (await this.rd.byte())) & 0xff;
          if (sum !== 0) throw new Error("Bad checksum");
          if (got !== p.compressedSize) throw new Error("Length mismatch after EOT");
          return concat(parts);
        } else throw new Error(`Unexpected byte in compressed stream: ${b}`);
      }
    }
  }

  return {
    md5, secureLoginResponse, qEncode, wordDecode, parseAddress, addressString, sameAddress,
    formatDate, parseDate, generateMid, Headers, buildMessage, parseMessage, validateMessage, deliverable,
    makeProposal, sortProposals, parseProposal, parseProposalAnswer, blockChecksum, parseSID, parseFW, parsePM,
    ByteReader, Session, ConnLost, MessageError, MAX_DATA, MAX_BLOCK,
  };
});
