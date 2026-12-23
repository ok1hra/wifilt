#!/usr/bin/env node
"use strict";

// OHF500 interop without a browser: the link engine and the modem of the page
// (data/ohf-link.js, ohf-modem.js) in Node against a REAL open-hf-2800 daemon,
// every burst as modulated 48 kHz audio over the daemon's UDP backend. Checks
// OHF500 Phase B on the wire: FLAG_NARROW_V2, N0..N5 and Short-SACKs, both ways.
// Bursts take no airtime here, so it runs faster than real time.
//
//   OHF_MODEMD=<ohf-modemd> node tools/ohf-interop-narrow.js      Rust
//   OHF_UPSTREAM=<checkout> node tools/ohf-interop-narrow.js      Python (stock ohf_daemon.py)
//   OHF_LEGACY=1    this side does not advertise FLAG_NARROW_V2: the old ladder, full SACKs
//   OHF_SNR=<dB>    white noise at this SNR in 2.5 kHz on both directions (default: none)
//   OHF_TRACE=1     the engine's log
const path = require("path"), net = require("net"), dgram = require("dgram"), os = require("os"), fs = require("fs"), {spawn} = require("child_process");
const data = path.join(__dirname, "../data");
const L = require(path.join(data, "ohf-l2.js")), K = require(path.join(data, "ohf-link.js")), M = require(path.join(data, "ohf-modem.js")), D = require(path.join(data, "ohf-demod.js"));
const F = require(path.join(data, "ohf-files.js"));

const RUST = process.env.OHF_MODEMD, UP = process.env.OHF_UPSTREAM, LEGACY = Boolean(process.env.OHF_LEGACY), SNR = process.env.OHF_SNR == null ? null : Number(process.env.OHF_SNR);
if (!RUST && !UP) { console.error("set OHF_MODEMD or OHF_UPSTREAM"); process.exit(2); }
const API = 20000 + Math.floor(Math.random() * 20000), DU = API + 1, FU = API + 2, FS = 16000;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "ohf-narrow-"));
let pass = 0, fail = 0;
const check = (n, ok, x) => { ok ? pass++ : fail++; console.log((ok ? "  ok  " : "FAIL  ") + n + (ok || x === undefined ? "" : " -- " + JSON.stringify(x))); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const args = ["--backend", "udp", "--callsign", "NT7S", "--freq-hz", "14105000", "--narrow-only", "--udp-bind", `127.0.0.1:${DU}`, "--udp-peer", `127.0.0.1:${FU}`,
  "--api-port", String(API), "--telemetry-port", "-1", "--tnc-ctrl-port", "0", "--rx-dir", path.join(work, "rx"), "--log-dir", path.join(work, "log")];
const daemon = RUST ? spawn(RUST, args.concat(["--profile", "unrestricted", "--no-cw-id"]), {cwd: work})
  : spawn("python3", [path.join(UP, "modem", "ohf_daemon.py"), ...args], {cwd: work, env: Object.assign({}, process.env, {OMP_NUM_THREADS: "1"})});
let out = "";
daemon.stdout.on("data", c => out += c); daemon.stderr.on("data", c => out += c);
function done() { daemon.kill("SIGTERM"); fs.rmSync(work, {recursive: true, force: true}); console.log(`${pass}/${pass + fail} checks passed`); if (fail) console.log(out.slice(-1500)); process.exit(fail ? 1 : 0); }

let api = null, buf = "";
const events = [], replies = [];
(function connect(n) {
  const s = net.connect(API, "127.0.0.1");
  s.on("connect", () => { api = s; });
  s.on("error", () => { if (n && !api) setTimeout(() => connect(n - 1), 300); });
  s.on("data", c => {
    buf += c;
    for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
      let m; try { m = JSON.parse(buf.slice(0, i)); } catch (_e) { continue; }
      if (m.ok !== undefined && replies.length) replies.shift()(m); else if (m.event) events.push(m);
    }
  });
}(60));
const cmd = o => new Promise(r => { replies.push(r); api.write(JSON.stringify(o) + "\n"); });

// noise for an SNR in 2.5 kHz: white over the 24 kHz of the 48 kHz stream
function addNoise(x) {
  if (SNR == null) return x;
  let p = 0; for (const v of x) p += v * v;
  const sd = Math.sqrt(p / x.length / Math.pow(10, SNR / 10) * 24000 / 2500);
  return Float32Array.from(x, v => v + sd * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()));
}

const udp = dgram.createSocket({type: "udp4", recvBufferSize: 8 << 20}), parts = new Map(), rxModem = new M.Receiver({fsAudio: FS, narrowSlotsHz: [1500], wide: false});
const seen = {txGears: new Set(), rxGears: new Set(), txShort: 0, rxShort: 0, longest: 0};
let engine = null, txId = 0;
udp.on("message", m => {
  const id = m.readUInt16BE(0), n = m.readUInt16BE(4);
  // the Rust backend sends a burst at once: a full socket buffer drops a piece, and that burst is lost
  for (const k of parts.keys()) if (k !== id) parts.delete(k);
  let a = parts.get(id); if (!a) { parts.set(id, a = new Map()); setTimeout(() => { if (parts.get(id) === a) parts.delete(id); }, 1000); }
  a.set(m.readUInt16BE(2), m.subarray(6));
  if (a.size !== n) return;
  parts.delete(id);
  const pcm = Buffer.concat([...Array(n).keys()].map(i => a.get(i)));
  const f = Float32Array.from({length: pcm.length >> 1}, (_v, i) => pcm.readInt16LE(2 * i) / 32768 * 0.5), noisy = addNoise(f);
  const y = D.resampleFftArbitrary({re: Float64Array.from(noisy), im: new Float64Array(noisy.length)}, 48000, FS).re;
  const s = new Float64Array(y.length + 1.7 * FS), quiet = 1e-4;
  for (let i = 0; i < s.length; i++) s[i] = quiet * (Math.random() - 0.5);
  for (let i = 0; i < y.length; i++) s[i + FS * 0.5 | 0] += y[i];
  for (let i = 0; i < s.length; i += 1600) for (const e of rxModem.push(s.subarray(i, i + 1600))) {
    if (e.shortSack) seen.rxShort++; else if (e.header && e.payloadOk) seen.rxGears.add(e.header.gearId);
    engine.handleRx(e);
  }
});
udp.bind(FU, "127.0.0.1");
const backend = {
  async transmit(req, gate) {
    const tx = M.encodeBurst(req.wire, {gearId: req.gearId, callsign: req.callsign, seqNum: req.seqNum, rv: req.rv, carrierHz: req.carrierHz, shortSack: req.shortSack});
    if (!gate()) return {sent: false};
    if (req.shortSack) seen.txShort++; else seen.txGears.add(req.gearId);
    seen.longest = Math.max(seen.longest, tx.durationSec);
    let pk = 0; for (const v of tx.audio) pk = Math.max(pk, Math.abs(v));
    const x = addNoise(tx.audio.map(v => v / pk * 0.4)), b = Buffer.alloc(2 * x.length);
    x.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 2 * i));
    const CH = 32768, n = Math.ceil(b.length / CH), id = txId = (txId + 1) & 0xffff;
    for (let i = 0; i < n; i++) {
      const h = Buffer.alloc(6); h.writeUInt16BE(id, 0); h.writeUInt16BE(i, 2); h.writeUInt16BE(n, 4);
      udp.send(Buffer.concat([h, b.subarray(i * CH, (i + 1) * CH)]), DU, "127.0.0.1");
      await sleep(4);
    }
    return {sent: true, aborted: false, keyed: true};
  },
  isRxActive: () => parts.size > 0, isBurstActive: () => parts.size > 0, isChannelBusy: () => false, dialHz: () => 14105000,
  clearHarqEntry: (c, s) => rxModem.clearHarq(c, s), clearPeerEntries: c => rxModem.clearHarq(c),
};
const waitFor = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await f()) return true; return Boolean(await f()); };
const dState = async () => (await cmd({cmd: "STATUS"})).state;

(async () => {
  if (!(await waitFor(() => api, 20000))) { check("the daemon's API answers", false, out.slice(-400)); return done(); }
  engine = new K.Engine({callsign: "OK1HRA", backend, narrowOnly: true, ackTimeoutSec: 6});
  let rx = new Uint8Array(0), fin = false, busy = false;
  engine.on.streamData = (sid, _o, d, f) => { if (sid === 2) { rx = Uint8Array.from(Buffer.concat([rx, d])); fin = fin || f; } };
  engine.on.trace = m => { if (process.env.OHF_TRACE) console.log("   ", m); };
  if (LEGACY) {   // the frames as an older station would send and read them
    const pack = backend.transmit;
    backend.transmit = (req, gate) => {
      const f = L.unpackFrame(req.wire);
      if (f.ftype === L.FT.CONNECT || f.ftype === L.FT.CONN_ACK) { f.flags &= ~K.FLAG_NARROW_V2; req = Object.assign({}, req, {wire: L.packFrame(f)}); }
      return pack(req, gate);
    };
    const h = engine.handleRx;
    engine.handleRx = function (e) {
      if (e.payloadOk && !e.shortSack && e.payload) { const f = L.unpackFrame(e.payload); if (f.ftype === L.FT.CONNECT || f.ftype === L.FT.CONN_ACK) { f.flags &= ~K.FLAG_NARROW_V2; e = Object.assign({}, e, {payload: L.packFrame(f)}); } }
      return h.call(this, e);
    };
  }
  setInterval(async () => { if (busy) return; busy = true; await engine.tick(); busy = false; }, 30);

  engine.connect("NT7S");
  check("CONNECT: both CONNECTED at 500 Hz", await waitFor(async () => engine.state === "CONNECTED" && (await dState()) === "CONNECTED", 20000), engine.state);
  check(LEGACY ? "the old ladder" : "Phase B negotiated", engine.acm.extendedNarrow === !LEGACY);
  const rnd = n => { const b = new Uint8Array(n); let x = 0x9e3779b9; for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x & 255; } return b; };
  const size = LEGACY ? 5000 : SNR == null || SNR > 12 ? 14000 : 2500;
  engine.sendStreamData(2, F.pack("up.bin", rnd(size)).bytes, {fin: true, compressible: false});
  check(`our ${size} B file whole at the daemon`, await waitFor(() => events.some(e => e.event === "FILE_RX" && e.name === "up.bin" && e.sha_ok), 45000), [engine.acm.currentGear.gearId, engine.state, events.slice(-2)]);
  const down = F.pack("down.bin", rnd(size)).bytes;
  await cmd({cmd: "STREAM_DATA", stream_id: 2, data_b64: Buffer.from(down).toString("base64"), fin: true, compressible: false});
  check(`the daemon's ${size} B file whole here`, await waitFor(() => fin, 45000) && Buffer.compare(Buffer.from(rx), Buffer.from(down)) === 0, [rx.length, down.length]);
  if (LEGACY) check("no Phase B gear, no Short-SACK either way", !seen.txShort && !seen.rxShort && ![...seen.txGears, ...seen.rxGears].some(g => /^N(0|1H|2H|4|5)$/.test(g)), [[...seen.txGears], [...seen.rxGears]]);
  else {
    check("Phase B gears both ways", [seen.txGears, seen.rxGears].every(s => [...s].some(g => /^N(0|1H|2H|4|5)$/.test(g))), [[...seen.txGears], [...seen.rxGears]]);
    check("Short-SACKs both ways", seen.txShort > 0 && seen.rxShort > 0, [seen.txShort, seen.rxShort]);
  }
  await waitFor(() => engine.isTxIdle(), 8000);
  engine.disconnect();
  check("DISCONNECT: both IDLE", await waitFor(async () => engine.state === "IDLE" && (await dState()) === "IDLE", 15000), engine.state);
  await cmd({cmd: "CONNECT", peer: "OK1HRA"});
  check("the daemon's CONNECT: both CONNECTED", await waitFor(async () => engine.state === "CONNECTED" && (await dState()) === "CONNECTED", 20000) && engine.acm.extendedNarrow === !LEGACY, engine.state);
  console.log(`      sent ${[...seen.txGears]} + ${seen.txShort} Short-SACKs, heard ${[...seen.rxGears]} + ${seen.rxShort}; longest burst ${seen.longest.toFixed(1)} s; repairs tx ${engine.harqRepairsTx} rx ${engine.harqRepairsRx}`);
  done();
})().catch(e => { check("ran to the end", false, String(e.stack || e)); done(); });
