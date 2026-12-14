#!/usr/bin/env node
"use strict";
// PAT's B2F stack (data/pat-lzhuf.js, data/pat-b2f.js) against la5nta/wl2k-go,
// the code it is ported from: LZHUF bit-exact on wl2k-go's .lzh vectors, the
// secure-login, subject and proposal vectors of its tests, its CMS session
// transcripts line by line, and two PAT sessions exchanging mail over a byte
// pipe that delivers in random pieces.
//
//   node tools/pat-b2f-test.js            # WL2K_DIR (default ./wl2k-go) adds the file vectors
//
// The wl2k-go checkout is optional (gitignored, pinned in third_party/pat/README.md);
// without it the file-based groups are skipped and say so.
const fs = require("fs");
const path = require("path");
const nodeCrypto = require("crypto");
const L = require("../data/pat-lzhuf.js");
const B = require("../data/pat-b2f.js");

let pass = 0, fail = 0, skipped = 0;
const check = (name, ok, detail) => {
  if (ok) pass++; else fail++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
};
const eqBytes = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const text = s => new TextEncoder().encode(s);
const str = b => Buffer.from(b).toString("latin1");
let seed = 20261109;
const rnd = () => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const W = process.env.WL2K_DIR || path.join(__dirname, "..", "wl2k-go");
const haveW = fs.existsSync(path.join(W, "lzhuf", "testdata"));

// ───────────────────────────── LZHUF
if (haveW) {
  const go = fs.readFileSync(path.join(W, "lzhuf", "lzhuf.go"), "utf8");
  const table = n => Uint8Array.from(go.split("var " + n)[1].split("{")[1].split("}")[0].match(/0x[0-9A-F]+/gi).map(Number));
  check("lzhuf dCode equals wl2k-go", eqBytes(table("dCode"), L.D_CODE));
  check("lzhuf dLen equals wl2k-go", eqBytes(table("dLen"), L.D_LEN));
  const dir = path.join(W, "lzhuf", "testdata");
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith(".lzh") || f[0] === ".") continue;
    const plain = fs.readFileSync(path.join(dir, f)), ref = fs.readFileSync(path.join(dir, f + ".lzh"));
    check(`lzhuf compress ${f} bit-exact`, eqBytes(L.compress(plain), ref));
    check(`lzhuf decompress ${f}`, eqBytes(L.decompress(ref), plain));
  }
} else { skipped++; console.log(`skip lzhuf file vectors (no wl2k-go checkout at ${W})`); }

{
  const cases = {
    "empty": new Uint8Array(0), "one byte": text("A"), "59": text("x".repeat(59)), "60": text("y".repeat(60)),
    "61": text("z".repeat(61)), "spaces": text(" ".repeat(5000)), "2048 ramp": Uint8Array.from({length: 2048}, (_, i) => i & 255),
    "2049 ramp": Uint8Array.from({length: 2049}, (_, i) => (i * 7) & 255),
    "random 50k": Uint8Array.from({length: 50000}, () => (rnd() * 256) | 0),
    "text 30k": text("CQ CQ DE OK1HRA OK1HRA PSE K. Příliš žluťoučký kůň úpěl ďábelské ódy.\r\n".repeat(400)),
  };
  for (const [name, data] of Object.entries(cases)) {
    const c = L.compress(data);
    let d = null;
    try { d = L.decompress(c); } catch (e) { d = e; }
    check(`lzhuf roundtrip ${name}`, d instanceof Uint8Array && eqBytes(d, data), d instanceof Error ? d.message : `${data.length} -> ${c.length}`);
  }
  check("lzhuf empty is 6 bytes", L.compress(new Uint8Array(0)).length === 6);
  const c = L.compress(text("Hello Winlink ".repeat(50)));
  const bad = c.slice(); bad[0] ^= 1;
  let e1 = null; try { L.decompress(bad); } catch (e) { e1 = e; }
  check("lzhuf bad crc rejected", e1 instanceof L.LzhufError && /checksum/.test(e1.message));
  let e2 = null; try { L.decompress(c.slice(0, 10), false); } catch (e) { e2 = e; }
  check("lzhuf truncated rejected", e2 instanceof L.LzhufError);
  check("lzhuf no-crc form", eqBytes(L.decompress(L.compress(text("abc abc abc"), false), false), text("abc abc abc")));
}

// ───────────────────────────── MD5 and secure login
{
  check("md5 empty", Buffer.from(B.md5(new Uint8Array(0))).toString("hex") === "d41d8cd98f00b204e9800998ecf8427e");
  check("md5 abc", Buffer.from(B.md5(text("abc"))).toString("hex") === "900150983cd24fb0d6963f7d28e17f72");
  let ok = true;
  for (let n = 0; n < 300; n++) {
    const b = Uint8Array.from({length: n}, () => (rnd() * 256) | 0);
    if (Buffer.from(B.md5(b)).toString("hex") !== nodeCrypto.createHash("md5").update(b).digest("hex")) { ok = false; break; }
  }
  check("md5 equals node crypto for lengths 0..299", ok);
  // wl2k-go fbb/secure_test.go
  check("secure login FOOBAR", B.secureLoginResponse("23753528", "FOOBAR") === "72768415");
  check("secure login FooBar", B.secureLoginResponse("23753528", "FooBar") === "95074758");
}

// ───────────────────────────── words, addresses, dates, proposals
{
  // wl2k-go fbb/header_test.go
  check("q-encode latin1 subject", B.qEncode("Test æøå abc") === "=?ISO-8859-1?q?Test_=E6=F8=E5_abc?=", B.qEncode("Test æøå abc"));
  check("q-encode ascii untouched", B.qEncode("Test 123 foo bar") === "Test 123 foo bar");
  check("decode raw latin1", B.wordDecode("test æøå") === "test æøå");
  check("decode q utf-8", B.wordDecode("=?utf-8?q?=C2=A1Hola,_se=C3=B1or!?=") === "¡Hola, señor!");
  check("decode q latin1", B.wordDecode("=?ISO-8859-1?q?Test_=E6=F8=E5_abc?=") === "Test æøå abc");
  check("decode b utf-8", B.wordDecode(`=?UTF-8?B?${Buffer.from("žluťoučký").toString("base64")}?=`) === "žluťoučký");
  const cz = "Příliš žluťoučký kůň úpěl ďábelské ódy, a to velmi dlouze, aby se slovo rozdělilo";
  check("q roundtrip czech (UTF-8, split words)", B.wordDecode(B.qEncode(cz)) === cz && B.qEncode(cz).split(" ").every(w => w.length <= 75), B.qEncode(cz));
  check("q-encoded is ascii", /^[\x20-\x7e]*$/.test(B.qEncode(cz)));
  // wl2k-go TestAddressFromString
  const addr = {"LA5NTA": ":LA5NTA", "la5nta": ":LA5NTA", "LA5NTA@winlink.org": ":LA5NTA", "la5nta@WINLINK.org": ":LA5NTA", "foo@bar.baz": "SMTP:foo@bar.baz"};
  for (const [s, want] of Object.entries(addr)) {
    const a = B.parseAddress(s);
    check(`address ${s}`, `${a.proto}:${a.addr}` === want, `${a.proto}:${a.addr}`);
  }
  // wl2k-go TestParseDate
  const want = Date.UTC(2016, 11, 30, 1, 0);
  for (const d of ["2016/12/30 01:00", "2016.12.30 01:00", "2016-12-30 01:00", "20161230010000",
    "Fri, 30 Dec 2016 01:00:00 -0000", "Fri, 30 Dec 2016 01:00:00 GMT"]) {
    const p = B.parseDate(d);
    check(`date ${d}`, p && p.getTime() === want);
  }
  check("format date", B.formatDate(new Date(Date.UTC(2026, 10, 9, 7, 5))) === "2026/11/09 07:05");
  // wl2k-go TestParseProposal and the transcript's checksum
  const p = B.parseProposal("FC EM TJKYEIMMHSRB 527 123 0");
  check("parse proposal", p.code === "C" && p.msgType === "EM" && p.mid === "TJKYEIMMHSRB" && p.size === 527 && p.compressedSize === 123);
  check("block checksum 3b", B.blockChecksum(["FC EM TJKYEIMMHSRB 527 123 0"]) === 0x3b);
  const props = [{answer: null}, {answer: null}, {answer: null}, {answer: null}];
  B.parseProposalAnswer("FS +-=!1234", props);
  check("proposal answers", props.map(x => x.answer).join("") === "+-=+" && props[3].offset === 1234);
  check("sid", B.parseSID("[WL2K-2.8.4.8-B2FWIHJM$]") === "B2FWIHJM$");
  check("mid shape", /^[A-Z2-7]{12}$/.test(B.generateMid()));
  // wl2k-go TestSortProposals
  const mk = s => B.makeProposal(B.generateMid(), s, B.buildMessage({from: "N0CALL", to: ["N0CALL"], subject: s, body: "Satisfies validation"}).bytes);
  const sorted = B.sortProposals([mk("Just a test"), mk("Re://WL2K O/Very important"), mk("//WL2K R/Read this sometime, or don't"),
    mk("//WL2K P/ Pretty important"), mk("//WL2K Z/The world is on fire!")]).map(x => x.title);
  check("sort proposals by precedence then size", sorted[0].includes("Z/") && sorted[1].includes("O/") && sorted[2].includes("P/") &&
    sorted[3] === "Just a test" && sorted[4].includes("R/"), sorted.join(" | "));
}

// ───────────────────────────── message structure
{
  const files = [{name: "log.adi", data: text("<call:6>OK1HRA<eor>\n")}, {name: "æøå.txt", data: new Uint8Array(0)}, {name: "bin", data: Uint8Array.from({length: 300}, (_, i) => i & 255)}];
  const m = B.buildMessage({from: "ok1hra", to: ["OK4DC", "petr@example.com"], cc: ["OK2XYZ@winlink.org"], subject: "Test žluťoučký",
    body: "Ahoj Petře,\nřádek dva\n\n73 Dan\n", files, date: new Date(Date.UTC(2026, 10, 9, 8, 0))});
  const s = str(m.bytes);
  check("message starts with Mid", s.startsWith(`Mid: ${m.mid}\r\n`));
  const keys = s.split("\r\n\r\n")[0].split("\r\n").map(l => l.slice(0, l.indexOf(":")));
  check("headers: Mid first, the rest sorted (wl2k-go order)", keys[0] === "Mid" && keys.slice(1).every((k, i, a) => i === 0 || a[i - 1] <= k), keys.join(","));
  check("czech body goes as UTF-8", s.includes("Content-Type: text/plain; charset=UTF-8"));
  check("smtp receiver", s.includes("To: SMTP:petr@example.com") && s.includes("Cc: OK2XYZ"));
  check("file header encoded ascii", /File: 0 =\?ISO-8859-1\?q\?=E6=F8=E5\.txt\?=/.test(s));
  const r = B.parseMessage(m.bytes);
  check("parse roundtrip fields", r.mid === m.mid && r.from.addr === "OK1HRA" && r.to.length === 2 && r.cc[0].addr === "OK2XYZ" &&
    r.subject === "Test žluťoučký" && r.body === "Ahoj Petře,\r\nřádek dva\r\n\r\n73 Dan\r\n" && r.date.getTime() === Date.UTC(2026, 10, 9, 8, 0));
  check("parse roundtrip files", r.files.length === 3 && r.files[0].name === "log.adi" && eqBytes(r.files[0].data, files[0].data) &&
    r.files[1].name === "æøå.txt" && r.files[1].data.length === 0 && eqBytes(r.files[2].data, files[2].data));
  check("validate ok", B.validateMessage(Object.assign({}, r)) === null);
  const latin = B.parseMessage(B.buildMessage({from: "A1A", to: ["B1B"], subject: "x", body: "café"}).bytes);
  check("latin1 body goes as ISO-8859-1", latin.charset === "ISO-8859-1" && latin.body === "café\r\n");
  const long = B.parseMessage(B.buildMessage({from: "A1A", to: ["B1B"], subject: "x", body: "a".repeat(2500)}).bytes);
  check("long line split at 998", long.body.split("\r\n").slice(0, 3).map(l => l.length).join() === "998,998,504");
  // raw (not word-encoded) file names as UTF-8 and Latin-1 (wl2k-go TestDecodeNonASCIIFileNames)
  for (const [label, raw] of [["utf8", Buffer.from("æøå.txt")], ["latin1", Buffer.from([0xe6, 0xf8, 0xe5, 0x2e, 0x74, 0x78, 0x74])]]) {
    const msg = Buffer.concat([Buffer.from("Mid: ABC\r\nDate: 2026/11/09 08:00\r\nFrom: A1A\r\nTo: B1B\r\nSubject: s\r\nBody: 2\r\nFile: 0 "), raw, Buffer.from("\r\n\r\nhi\r\n\r\n")]);
    check(`raw ${label} file name`, B.parseMessage(msg).files[0].name === "æøå.txt");
  }
  const lead = B.parseMessage(Buffer.concat([Buffer.from("\r\n\r\n\t "), Buffer.from(B.buildMessage({from: "A1A", to: ["B1B"], subject: "s", body: "Hello world"}).bytes)]));
  check("leading whitespace before header", lead.body === "Hello world\r\n");
  let e = null; try { B.parseMessage(text("")); } catch (x) { e = x; }
  check("empty message rejected", e instanceof B.MessageError);
  e = null; try { B.parseMessage(text("\r\n\r\nfoobar")); } catch (x) { e = x; }
  check("headerless message rejected", e instanceof B.MessageError);
  if (haveW) {
    const raw = fs.readFileSync(path.join(W, "lzhuf", "testdata", "LPE5NXDVLVSQ.b2f"));
    const p = B.parseMessage(raw);
    check("real B2F message parses", p.mid === "LPE5NXDVLVSQ" && p.files.length >= 1 && p.subject.length > 0, `${p.subject} / ${p.files.map(f => f.name + ":" + f.data.length).join(",")}`);
  }
}

// ───────────────────────────── sessions
// A line-level "remote" for transcript tests: what the session writes is split
// into CR lines; the test feeds the remote's lines.
class Wire {
  constructor() { this.out = ""; this.waiters = []; }
  write(bytes) { this.out += str(bytes); this.kick(); }
  kick() { for (const w of this.waiters.splice(0)) w(); }
  async line() {
    for (;;) {
      const i = this.out.indexOf("\r");
      if (i >= 0) { const l = this.out.slice(0, i + 1); this.out = this.out.slice(i + 1); return l; }
      await new Promise(res => this.waiters.push(res));
    }
  }
}
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_r, rej) => setTimeout(() => rej(new Error(`timeout: ${what}`)), ms))]);

async function transcript(name, script, opts = {}) {
  const wire = new Wire();
  const s = new B.Session(Object.assign({mycall: "LA5NTA", targetcall: "LA1B-10", locator: "JO39EQ", ua: {name: "wl2kgo", version: "0.1a"},
    write: b => wire.write(b)}, opts));
  const done = s.run();
  const feed = l => s.feed(text(l));
  try {
    await withTimeout(script(wire, feed, s), 2000, name);
    const stats = await withTimeout(done, 2000, name + " end");
    return {ok: true, stats};
  } catch (e) { return {ok: false, err: e}; }
}

async function sessions() {
  // wl2k-go TestSessionCMS
  let r = await transcript("cms", async (w, feed, s) => {
    feed("[WL2K-2.8.4.8-B2FWIHJM$]\r"); feed("Foobar should be ignored\r"); feed("Test CMS >\r");
    const want = [";FW: LA5NTA\r", "[wl2kgo-0.1a-B2FHM$]\r", "; LA1B-10 DE LA5NTA (JO39EQ)\r", "FF\r"];
    for (const x of want) { const l = await w.line(); if (l !== x) throw new Error(`got ${JSON.stringify(l)} want ${JSON.stringify(x)}`); }
    feed("FQ\r"); s.close("remote hung up");
  });
  check("session: CMS transcript", r.ok, r.err && r.err.message);

  // wl2k-go TestSessionCMSWithMessage + TestSessionCMSv4 (no handler: defer)
  r = await transcript("cms v4", async (w, feed) => {
    feed("[WL2K-4.0-B2FWIHJM$]\r"); feed("Test CMS >\r");
    for (let i = 0; i < 4; i++) await w.line();
    feed(";PM: LA5NTA TJKYEIMMHSRB 123 martin.h.pedersen@gmail.com\r"); feed(";WARNING: Foo bar baz\r");
    feed("FC EM TJKYEIMMHSRB 527 123 0\r"); feed("F> 3b\r");
    const a = await w.line(); if (a !== "FS =\r") throw new Error(`answer ${JSON.stringify(a)}`);
    const f = await w.line(); if (f !== "FF\r") throw new Error(`then ${JSON.stringify(f)}`);
    feed(";WARNING: Foo bar baz\r"); feed("FQ\r");
  });
  check("session: CMS v4 transcript, deferred proposal", r.ok && r.stats.received.length === 0, r.err && r.err.message);

  // Secure login: the challenge from the test vector, answered with the password.
  r = await transcript("secure", async (w, feed, s) => {
    feed("[WL2K-5.0-B2FWIHJM$]\r"); feed(";PQ: 23753528\r"); feed("CMS via LA1B >\r");
    const want = [";FW: LA5NTA\r", "[wl2kgo-0.1a-B2FHM$]\r", ";PR: 72768415\r", "; LA1B-10 DE LA5NTA (JO39EQ)\r", "FF\r"];
    for (const x of want) { const l = await w.line(); if (l !== x) throw new Error(`got ${JSON.stringify(l)} want ${JSON.stringify(x)}`); }
    feed("FQ\r"); s.close();
  }, {password: () => "FOOBAR"});
  check("session: secure login response", r.ok, r.err && r.err.message);

  r = await transcript("secure without password", async (w, feed) => {
    feed("[WL2K-5.0-B2FWIHJM$]\r"); feed(";PQ: 23753528\r"); feed("CMS >\r");
  });
  check("session: challenge without password fails clearly", !r.ok && /no password/.test(r.err.message));

  r = await transcript("no b2", async (w, feed) => { feed("[FBB-7.0-AFHM$]\r"); feed("BBS >\r"); });
  check("session: remote without B2 refused", !r.ok && /B2/.test(r.err.message));

  r = await transcript("remote error", async (w, feed) => {
    feed("[WL2K-5.0-B2FWIHJM$]\r"); feed("CMS >\r");
    for (let i = 0; i < 4; i++) await w.line();
    feed("*** Secure login failed - account password does not match.\r");
  });
  check("session: *** line ends the session with its text", !r.ok && /Secure login failed/.test(r.err.message), r.err && r.err.message);

  r = await transcript("drop", async (w, feed, s) => { feed("[WL2K-5.0-B2FWIHJM$]\r"); s.close("link down"); });
  check("session: link drop is ConnLost", !r.ok && r.err instanceof B.ConnLost);

  await p2p();
}

// Two PAT sessions on a pipe that delivers in random pieces, in both
// directions; the caller (not master) sends first, as over the air.
async function p2p() {
  const mk = (from, to, subject, body, files) => B.buildMessage({from, to: [to], subject, body, files});
  const boxes = {
    OK1HRA: {out: [mk("OK1HRA", "OK4DC", "one", "first message\n"), mk("OK1HRA", "OK4DC", "two žluťoučký", "druhá\n", [{name: "a.bin", data: Uint8Array.from({length: 3000}, () => (rnd() * 256) | 0)}]),
      mk("OK1HRA", "OK9ZZZ", "not for this peer", "x\n")], inbox: [], sent: []},
    OK4DC: {out: [mk("OK4DC", "OK1HRA", "reply", "back to you\n".repeat(200))], inbox: [], sent: []},
  };
  const deliver = (target) => {
    const q = [];
    let busy = false;
    const pump = () => {
      if (busy || !q.length) return;
      busy = true;
      setTimeout(() => {
        busy = false;
        let chunk = q.shift();
        const n = 1 + ((rnd() * chunk.length) | 0);
        if (n < chunk.length) { q.unshift(chunk.slice(n)); chunk = chunk.slice(0, n); }
        target().feed(chunk);
        pump();
      }, 0);
    };
    return b => { q.push(b.slice()); pump(); };
  };
  let caller = null, master = null;
  const opts = (me, peer, isMaster) => ({
    mycall: me, targetcall: peer, locator: "JO60", master: isMaster, ua: {name: "WIFILT", version: "1"},
    write: isMaster ? deliver(() => caller) : deliver(() => master),
    outbound: fw => boxes[me].out.filter(m => !boxes[me].sent.includes(m.mid) && B.deliverable(B.parseMessage(m.bytes), fw))
      .map(m => ({mid: m.mid, subject: B.parseMessage(m.bytes).subject, bytes: m.bytes})),
    inboundAnswer: p => (boxes[me].inbox.some(x => x.mid === p.mid) ? "-" : "+"),
    inbound: msg => { boxes[me].inbox.push(msg); },
    sent: mid => boxes[me].sent.push(mid),
  });
  caller = new B.Session(opts("OK1HRA", "OK4DC", false));
  master = new B.Session(opts("OK4DC", "OK1HRA", true));
  try {
    const [a, b] = await withTimeout(Promise.all([caller.run(), master.run()]), 5000, "p2p");
    check("p2p: caller sent the two messages for the peer only", a.sent.length === 2 && !boxes.OK4DC.inbox.some(m => m.subject === "not for this peer"), JSON.stringify(a));
    check("p2p: master received them intact", boxes.OK4DC.inbox.length === 2 && boxes.OK4DC.inbox[1].subject === "two žluťoučký" &&
      eqBytes(boxes.OK4DC.inbox[1].files[0].data, B.parseMessage(boxes.OK1HRA.out[1].bytes).files[0].data));
    check("p2p: master's reply reached the caller", b.sent.length === 1 && boxes.OK1HRA.inbox.length === 1 && boxes.OK1HRA.inbox[0].body === "back to you\r\n".repeat(200));
  } catch (e) { check("p2p exchange", false, e.message); }

  // Second session: nothing left, both say FF/FQ; already-received MIDs are rejected.
  boxes.OK1HRA.sent.length = 0;   // pretend the caller lost its sent marks: the master must reject
  caller = new B.Session(opts("OK1HRA", "OK4DC", false));
  master = new B.Session(opts("OK4DC", "OK1HRA", true));
  try {
    const [a] = await withTimeout(Promise.all([caller.run(), master.run()]), 5000, "p2p again");
    check("p2p: duplicates rejected, not resent", a.rejected.length === 2 && a.sent.length === 0 && boxes.OK4DC.inbox.length === 2, JSON.stringify(a));
  } catch (e) { check("p2p second exchange", false, e.message); }
}

sessions().then(() => {
  console.log(`${pass} passed, ${fail} failed${skipped ? `, ${skipped} group(s) skipped` : ""}`);
  process.exit(fail ? 1 : 0);
});
