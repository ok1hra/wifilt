#!/usr/bin/env node
"use strict";

// OHF interop: the /ohf.html page in headless Chrome against the REAL upstream
// open-hf-2800 daemon (ohf_daemon.py --backend udp), no radio, no sound card.
//
//   page --AUD1 ws--> this fixture <--UDP 48 kHz s16le bursts--> ohf_daemon.py
//
// The fixture plays the radio: the daemon's bursts are resampled to 8 kHz and
// mixed into the RX stream the page hears (held while the page transmits --
// half duplex), and the page's TX packets are joined into one burst and sent
// to the daemon in the UDP backend's own framing (>HHH tx_id, idx, total).
// The daemon is driven over its L2 API (JSON lines on TCP).
//
// tools/ohf-interop-daemon.py starts the daemon with its UDP transport paced
// to airtime (the stock one sends a burst at once and returns: the tail is
// lost in the socket buffer and the ACK timer starts seconds early).
//
//   OHF_UPSTREAM=/path/to/open-hf-2800 node tools/ohf-interop.js
//   (a checkout of the pinned commit, third_party/open-hf-2800/README.md;
//    needs python3 with numpy and pyserial)
//   OHF_INTEROP_TRACE=1 ...   prints every daemon API event

const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const net = require("net"), dgram = require("dgram"), os = require("os");
const {spawn, execFileSync} = require("child_process");

const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
const D = require(path.join(data, "ohf-demod.js"));
const F = require(path.join(data, "ohf-files.js"));
const PIN = "81e3dcf2e1aeaa5a94e035cf4cfb29cee7291873";   // v0.6.1-beta.4 (the link)

const upstream = process.env.OHF_UPSTREAM;
if (!upstream || !fs.existsSync(path.join(upstream, "modem", "ohf_daemon.py"))) {
  console.error("OHF_UPSTREAM must point at an open-hf-2800 checkout (commit " + PIN + ")");
  process.exit(2);
}
try {
  const head = execFileSync("git", ["-C", upstream, "rev-parse", "HEAD"], {encoding: "utf8"}).trim();
  if (head !== PIN) console.log(`note: upstream is at ${head.slice(0, 12)}, the port is pinned to ${PIN.slice(0, 12)}\n`);
} catch (_e) { /* not a git checkout: fine */ }

const RX_RATE = 8000, PACKET = 160;
const API_PORT = 20000 + Math.floor(Math.random() * 20000), D_UDP = API_PORT + 1, F_UDP = API_PORT + 2;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "ohf-interop-"));
let finished = false, chrome = null, daemon = null, timer = null;
const sessionClaims = [], events = [], daemonOut = [];

function finish(result) {
  if (finished) return;
  finished = true;
  if (timer) clearTimeout(timer);
  for (const p of [chrome, daemon]) if (p) {
    // An orphaned headless Chrome has keyed a real radio before: kill it hard.
    p.kill("SIGTERM");
    setTimeout(() => { try { p.kill("SIGKILL"); } catch (_e) {} }, 2000).unref();
  }
  const checks = (result && result.checks) || [];
  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? `  -- ${detail}` : ""}`);
  }
  if (failed) {
    console.log("\ndaemon output (last 25):\n" + daemonOut.join("").split("\n").slice(-25).join("\n"));
    console.log("\ndaemon events (last 25):\n" + events.slice(-25).map(e => JSON.stringify(e).slice(0, 220)).join("\n"));
  }
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  setTimeout(() => { fs.rmSync(work, {recursive: true, force: true}); process.exit(failed ? 1 : 0); }, 2500).unref();
}

// ── the daemon ──────────────────────────────────────────────────────────

// OHF_MODEMD=<path to ohf-modemd> runs upstream's Rust daemon (a release
// binary) instead of ohf_daemon.py. Same L2 API, same UDP framing; its UDP
// backend sends a burst at once (1 ms per chunk), unpaced, and decodes at the
// 1500 Hz centre only (DecodeMode::Auto).
const daemonArgs = ["--backend", "udp", "--callsign", "NT7S", "--grid", "DN31", "--freq-hz", "14105000",
  "--udp-bind", `127.0.0.1:${D_UDP}`, "--udp-peer", `127.0.0.1:${F_UDP}`,
  "--api-port", String(API_PORT), "--telemetry-port", "-1", "--tnc-ctrl-port", "0", "--narrow-slots", "default",
  "--rx-dir", path.join(work, "rx"), "--log-dir", path.join(work, "log")];
daemon = process.env.OHF_MODEMD
  ? spawn(process.env.OHF_MODEMD, daemonArgs.concat(["--profile", "unrestricted", "--no-cw-id"]),
    {cwd: work, stdio: ["ignore", "pipe", "pipe"]})
  : spawn("python3", ["-I", path.join(__dirname, "ohf-interop-daemon.py"), upstream].concat(daemonArgs),
    {cwd: work, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, {OMP_NUM_THREADS: "1"})});
daemon.stdout.on("data", c => daemonOut.push(String(c)));
daemon.stderr.on("data", c => daemonOut.push(String(c)));
daemon.on("close", code => { if (!finished) finish({checks: [["the daemon stayed up", false, `exit ${code}`]]}); });

let api = null, apiBuf = "", pendingReplies = [];
function connectApi(tries) {
  const s = net.connect(API_PORT, "127.0.0.1");
  s.on("connect", () => { api = s; });
  s.on("data", c => {
    apiBuf += c;
    let i;
    while ((i = apiBuf.indexOf("\n")) >= 0) {
      const line = apiBuf.slice(0, i); apiBuf = apiBuf.slice(i + 1);
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch (_e) { continue; }
      if (m.ok !== undefined && m.cmd !== undefined || (m.ok !== undefined && m.event === "LINK_STATUS" && pendingReplies.length)) {
        const r = pendingReplies.shift(); if (r) { r(m); continue; }
      }
      if (m.event && m.event !== "LINK_STATUS") {
        events.push(m);
        if (process.env.OHF_INTEROP_TRACE) console.log("NT7S", JSON.stringify(m).slice(0, 200));
      } else if (m.event === "LINK_STATUS") status = m;
    }
  });
  s.on("error", () => { if (!api && tries > 0) setTimeout(() => connectApi(tries - 1), 500); });
}
let status = null;
const apiCmd = obj => new Promise((resolve, reject) => {
  if (!api) return reject(new Error("daemon API not connected"));
  pendingReplies.push(resolve);
  api.write(JSON.stringify(obj) + "\n");
});
connectApi(60);

// ── the radio: UDP <-> AUD1 ─────────────────────────────────────────────

const air = {queue: [], pageTx: false, pageTxEndedAt: 0, toDaemon: 0, fromDaemon: 0, shiftHz: 0};
const udp = dgram.createSocket("udp4");
const assemblies = new Map();
udp.on("message", msg => {
  if (msg.length < 6) return;
  const id = msg.readUInt16BE(0), idx = msg.readUInt16BE(2), total = msg.readUInt16BE(4);
  let a = assemblies.get(id); if (!a) assemblies.set(id, a = new Map());
  a.set(idx, msg.subarray(6));
  if (a.size !== total) return;
  assemblies.delete(id);
  const pcm = Buffer.concat([...Array(total).keys()].map(i => a.get(i)));
  const f = new Float64Array(pcm.length >> 1);
  for (let i = 0; i < f.length; i++) f[i] = pcm.readInt16LE(2 * i) / 32768;
  const y = D.resampleFftArbitrary({re: f, im: new Float64Array(f.length)}, 48000, RX_RATE).re;
  const out = new Float32Array(y.length + RX_RATE * 0.3);
  for (let i = 0; i < y.length; i++) out[i] = y[i] * 0.5;
  air.fromDaemon++;
  air.queue.push({audio: out, at: 0});
});
udp.bind(F_UDP, "127.0.0.1");
let udpTxId = 0;
// Rust's UDP backend hears only the 1500 Hz centre (its narrow slots are a
// sound-card feature), so for the Rapid QSO step the fixture moves the page's
// narrow burst there: single-sideband shift by air.shiftHz through a 401-tap
// Hilbert FIR (the burst sits 900-1400 Hz, far above the FIR's low edge).
function shiftAudio(pcm16, hz) {
  const N = 401, M = (N - 1) / 2, h = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const n = k - M;
    h[k] = n % 2 ? (2 / (Math.PI * n)) * (0.54 - 0.46 * Math.cos(2 * Math.PI * k / (N - 1))) : 0;
  }
  const out = new Int16Array(pcm16.length), w = 2 * Math.PI * hz / 48000;
  for (let i = 0; i < pcm16.length; i++) {
    let q = 0;
    for (let k = 1; k < N; k += 2) { const j = i - k + M; if (j >= 0 && j < pcm16.length) q += h[k] * pcm16[j]; }
    const v = pcm16[i] * Math.cos(w * i) - q * Math.sin(w * i);
    out[i] = Math.max(-32768, Math.min(32767, Math.round(v)));
  }
  return out;
}
function sendToDaemon(pcm16) {
  if (air.shiftHz) pcm16 = shiftAudio(pcm16, air.shiftHz);
  const bytes = Buffer.from(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength), CH = 32768;
  const total = Math.ceil(bytes.length / CH), id = udpTxId = (udpTxId + 1) & 0xffff;
  // Paced: the loopback socket buffer (rmem_max, 208 KiB) holds less than one
  // long burst, and a datagram that finds it full is silently dropped.
  let i = 0;
  const next = () => {
    if (i >= total) return;
    const h = Buffer.alloc(6); h.writeUInt16BE(id, 0); h.writeUInt16BE(i, 2); h.writeUInt16BE(total, 4);
    udp.send(Buffer.concat([h, bytes.subarray(i * CH, (i + 1) * CH)]), D_UDP, "127.0.0.1");
    i++;
    setTimeout(next, 5);
  };
  next();
  air.toDaemon++;
}

// ── HTTP + AUD1 WebSocket ────────────────────────────────────────────────

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://fixture");
  const json = body => { response.writeHead(200, {"Content-Type": "application/json"}); response.end(JSON.stringify(body)); };
  const readBody = done => { let body = ""; request.on("data", c => body += c); request.on("end", () => done(body)); };

  if (url.pathname === "/result" && request.method === "POST")
    return readBody(body => { response.writeHead(204).end(); finish(JSON.parse(body)); });
  if (url.pathname === "/daemon" && request.method === "POST")
    return readBody(body => apiCmd(JSON.parse(body)).then(json, e => json({ok: false, error: String(e)})));
  if (url.pathname === "/daemon/events") return json({events, status, air: {...air, queue: air.queue.length}});
  if (url.pathname === "/fixture/shift") { air.shiftHz = Number(url.searchParams.get("hz")) || 0; return json({ok: true}); }
  if (url.pathname === "/daemon/pack") {   // a file stream payload for the daemon to send (?size=&name=)
    const n = Math.min(200000, Number(url.searchParams.get("size")) || 4000), name = url.searchParams.get("name") || "from-nt7s.bin";
    const bytes = new Uint8Array(n);
    if (n === 4000) for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 13 + (i >> 7)) & 255;
    else { let x = 0x9e3779b9; for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; bytes[i] = x & 255; } }   // incompressible
    const p = F.pack(name, bytes);
    return json({b64: Buffer.from(p.bytes).toString("base64"), sha256: p.sha256});
  }
  if (url.pathname === "/setup-data.json") return json({trx1transport: "lan", trx1lanip: "192.168.1.50", trx1lanuser: "user", trx1lanpass: "pass", trx1model: "IC-705"});
  if (url.pathname === "/state") return json({connected: true, power: true, frequency: 14105000, mode: "USB-D", filter: 1, tx: air.pageTx,
    rfPower: 128, rfPowerSeen: true, radioName: "IC-705", radioNameSeen: true, transceiverType: "IC-705", lanStatus: "linked",
    catHealthy: true, audioReady: true, smeterRaw: 0, powerMeterRaw: 0, swr: 1.0});
  if (url.pathname.startsWith("/js8/session")) {
    if (request.method === "POST") return readBody(body => { sessionClaims.push({path: url.pathname, body}); json({ok: true}); });
    return json({held: true, role: "ohf"});
  }
  if (url.pathname === "/cmd" && request.method === "POST") return readBody(() => json({ok: true}));
  if (url.pathname === "/txgain.json") return json({v: 1, entries: {}});
  if (url.pathname === "/txgain-plan.json") return json({});
  if (url.pathname === "/trxnet-peers.json") return json([]);
  if (url.pathname === "/identity") return json({call: "OK1HRA", grid: "JO70FD"});
  if (url.pathname === "/js8-config.json") return json({});

  const file = url.pathname === "/" ? path.join(data, "ohf.html") : path.join(data, path.basename(url.pathname));
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    response.writeHead(200, {"Content-Type": mime[path.extname(file)] || "text/plain"});
    return response.end(fs.readFileSync(file));
  }
  response.writeHead(404).end("not found");
});

function wsFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  let head;
  if (body.length < 126) head = Buffer.from([0x80 | opcode, body.length]);
  else if (body.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(body.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(body.length), 2); }
  return Buffer.concat([head, body]);
}
function rxPacket(streamId, seq, first, samples) {
  const b = Buffer.alloc(40 + samples.length * 2);
  b.write("AUD1", 0, "ascii"); b[4] = 1; b[5] = 2;
  b.writeUInt16BE(40, 8); b.writeUInt32BE(streamId, 12); b.writeUInt32BE(seq, 16); b.writeUInt32BE(RX_RATE, 20);
  b.writeBigUInt64BE(BigInt(first), 24); b.writeUInt32BE(samples.length * 2, 36);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 40 + 2 * i);
  return b;
}

server.on("upgrade", (req, socket) => {
  if (new URL(req.url, "http://fixture").pathname !== "/audiows") return socket.destroy();
  const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
  const streamId = 77;
  socket.write(wsFrame(1, JSON.stringify({type: "hello", protocol: "AUD1", version: 1, streamId,
    rx: [{kind: "RX_PCM16", sampleRate: RX_RATE}], tx: [{kind: "TX_PCM16", sampleRate: 48000}], maxPayloadBytes: 1920})));
  let seq = 0, first = 0, buf = Buffer.alloc(0), seed = 11;
  const txs = new Map();
  const noise = () => { seed = (seed * 1103515245 + 12345) >>> 0; return ((seed >>> 8) / 16777216 - 0.5) * 0.006; };
  const iv = setInterval(() => {
    if (socket.destroyed) return clearInterval(iv);
    const s = new Float32Array(PACKET);
    for (let i = 0; i < PACKET; i++) s[i] = noise();
    const cur = air.queue[0];
    if (cur && !air.pageTx) {                       // half duplex: the daemon waits out our TX
      const n = Math.min(PACKET, cur.audio.length - cur.at);
      for (let i = 0; i < n; i++) s[i] += cur.audio[cur.at + i];
      cur.at += n;
      if (cur.at >= cur.audio.length) air.queue.shift();
    }
    socket.write(wsFrame(2, rxPacket(streamId, seq++, first, s)));
    first += PACKET;
  }, 20);
  const onMessage = (opcode, payload) => {
    if (opcode === 1) {
      const m = JSON.parse(payload.toString("utf8"));
      if (m.type === "ping") socket.write(wsFrame(1, JSON.stringify({type: "pong", t: m.t})));
      else if (m.type === "tx.prepare") {
        txs.set(m.txId, []);
        air.pageTx = true;
        socket.write(wsFrame(1, JSON.stringify({type: "tx-ready", txId: m.txId})));
      } else if (m.type === "tx.abort") { air.pageTx = false; air.pageTxEndedAt = Date.now(); }
      return;
    }
    if (opcode !== 2 || payload.length < 40 || payload.toString("ascii", 0, 4) !== "AUD1" || payload[5] !== 3) return;
    const flags = payload.readUInt16BE(6), txId = payload.readUInt32BE(32), n = payload.readUInt32BE(36) / 2;
    const parts = txs.get(txId);
    if (!parts) return;
    const chunk = new Int16Array(n);
    for (let i = 0; i < n; i++) chunk[i] = payload.readInt16LE(40 + 2 * i);
    parts.push(chunk);
    if (flags & 2) {
      txs.delete(txId);
      const pcm = new Int16Array(parts.reduce((a, c) => a + c.length, 0));
      let o = 0; for (const c of parts) { pcm.set(c, o); o += c.length; }
      setTimeout(() => {
        socket.write(wsFrame(1, JSON.stringify({type: "tx-drained", txId})));
        air.pageTx = false; air.pageTxEndedAt = Date.now();
        sendToDaemon(pcm);
      }, 300);
    }
  };
  socket.on("data", chunk => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const opcode = buf[0] & 15, masked = buf[1] & 0x80;
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let p = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const mask = buf.subarray(off, off + 4); p = Buffer.from(p); for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3]; }
      buf = buf.subarray(need);
      if (opcode === 8) { socket.end(); return; }
      onMessage(opcode, p);
    }
  });
  socket.on("close", () => clearInterval(iv));
  socket.on("error", () => clearInterval(iv));
});

const PAGE_SCRIPT = `
(async function () {
  const checks = [];
  const RUST = ${Boolean(process.env.OHF_MODEMD)};
  const check = (name, ok, detail) => checks.push([name, !!ok, detail || ""]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const errors = window.__ohfSmokeErrors;
  const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await pred()) return true; } catch (_e) {} await sleep(250); } try { return await pred(); } catch (_e) { return false; } };
  const daemon = async cmd => (await fetch("/daemon", {method: "POST", body: JSON.stringify(cmd)})).json();
  const ev = async () => (await fetch("/daemon/events")).json();
  const hasEvent = async pred => (await ev()).events.some(pred);
  const b64 = s => btoa(unescape(encodeURIComponent(s)));
  const unb64 = s => decodeURIComponent(escape(atob(s)));
  const chatText = () => $("ohfChatLog").textContent;
  const send = text => { $("ohfChatText").value = text; $("ohfChatText").dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true})); };
  const state = () => OhfPage.engine().state;
  const dState = async () => { const s = await daemon({cmd: "STATUS"}); return s.state; };
  const pageLog = () => $("ohfTxLog").textContent.slice(-600);

  try {
    await waitFor(() => /ready 8k/.test($("aud1State").textContent), 8000);
    check("the page booted and AUD1 is ready", /ready 8k/.test($("aud1State").textContent) && errors.length === 0, $("aud1State").textContent + " " + errors.join(" | "));
    check("the daemon API answers", (await dState()) === "IDLE");

    // ---- daemon -> page: datagram to CQ ----
    await daemon({cmd: "DGRAM_TX", dst: "CQ", data_b64: b64("CQ DE NT7S DN31 open-hf-2800"), gear: "G1", stream_id: 0});
    await waitFor(() => /CQ DE NT7S DN31 open-hf-2800/.test(chatText()), 30000);
    check("daemon CQ datagram -> page chat", /CQ DE NT7S DN31 open-hf-2800/.test(chatText()), chatText().slice(-200));
    await waitFor(() => /NT7S/.test($("ohfHeard").textContent), 5000);
    check("NT7S in the page's heard list", /NT7S/.test($("ohfHeard").textContent));

    // ---- daemon -> page: beacon ----
    await daemon({cmd: "BEACON_TX"});
    await waitFor(() => /DN31/.test($("ohfHeard").textContent), 30000);
    check("daemon micro-beacon -> page heard list with its grid", /DN31/.test($("ohfHeard").textContent), $("ohfHeard").textContent + " | " + pageLog());

    // ---- page -> daemon: datagram with 1-shot ACK ----
    $("ohfChatTo").value = "NT7S"; $("ohfPeer").value = "NT7S";
    $("ohfChatAck").checked = true;
    send("hello from wifilt");
    await waitFor(() => hasEvent(e => e.event === "DGRAM_RX" && unb64(e.data_b64) === "hello from wifilt"), 30000);
    const dg = (await ev()).events.find(e => e.event === "DGRAM_RX" && unb64(e.data_b64) === "hello from wifilt");
    check("page datagram -> daemon DGRAM_RX", !!dg, JSON.stringify(dg || (await ev()).events.slice(-3)).slice(0, 300));
    await waitFor(() => /ACK -?\\d/.test(chatText()), 30000);
    check("the daemon's 1-shot ACK reached the page", /ACK -?\\d/.test(chatText()), chatText().slice(-200));
    $("ohfChatAck").checked = false;

    // ---- page CONNECTs to the daemon ----
    $("ohfConnect").click();
    await waitFor(async () => state() === "CONNECTED" && (await dState()) === "CONNECTED", 60000);
    check("page CONNECT -> daemon CONN_ACK: both CONNECTED", state() === "CONNECTED" && (await dState()) === "CONNECTED", state() + " / " + (await dState()) + " | " + pageLog());

    send("ping over the link");
    await waitFor(() => hasEvent(e => e.event === "STREAM_DATA" && e.stream_id === 1 && /ping over the link/.test(unb64(e.data_b64))), 60000);
    check("page chat -> daemon stream 1", await hasEvent(e => e.event === "STREAM_DATA" && e.stream_id === 1 && /ping over the link/.test(unb64(e.data_b64))));
    await daemon({cmd: "STREAM_DATA", stream_id: 1, data_b64: b64("pong from the daemon\\n"), urgent: true});
    await waitFor(() => /pong from the daemon/.test(chatText()), 60000);
    check("daemon stream 1 -> page chat", /pong from the daemon/.test(chatText()), chatText().slice(-200));

    // ---- page -> daemon: a file ----
    const bytes = new Uint8Array(12000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + (i >> 5)) & 255;
    const dt = new DataTransfer(); dt.items.add(new File([bytes], "from-wifilt.bin"));
    $("ohfFileInput").files = dt.files; $("ohfFileInput").dispatchEvent(new Event("change"));
    $("ohfFileSend").click();
    await waitFor(() => hasEvent(e => e.event === "FILE_RX" && e.phase === "complete"), 120000);
    const fr = (await ev()).events.find(e => e.event === "FILE_RX" && e.phase === "complete");
    check("page file -> daemon inbox, SHA-256 verified", fr && fr.name === "from-wifilt.bin" && fr.size === 12000 && fr.sha_ok, JSON.stringify(fr || null));

    // ---- daemon -> page: a file ----
    const pk = await (await fetch("/daemon/pack")).json();
    await daemon({cmd: "STREAM_DATA", stream_id: 2, data_b64: pk.b64, fin: true, compressible: true});
    await waitFor(() => /from-nt7s\\.bin 4000 B/.test($("ohfInbox").textContent), 120000);
    check("daemon file -> page inbox, SHA-256 verified", /from-nt7s\\.bin 4000 B .*✓/.test($("ohfInbox").textContent), $("ohfInbox").textContent);

    // ---- v0.5.3: a file transfer stopped, the link up (only a peer that advertises it) ----
    if (!OhfPage.engine().peerCanAbort()) {
      check("an older daemon: the STOP buttons stay hidden", $("ohfFileTxStop").hidden && $("ohfFileRxStop").hidden);
    } else {
      // the daemon stops the page's file half way; the page's next file goes whole
      const big = new Uint8Array(60000); let x = 0x2545f491; for (let i = 0; i < big.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; big[i] = x & 255; }
      const dt2 = new DataTransfer(); dt2.items.add(new File([big], "too-big.bin"));
      $("ohfFileInput").files = dt2.files; $("ohfFileInput").dispatchEvent(new Event("change"));
      $("ohfFileSend").click();
      await waitFor(() => hasEvent(e => e.event === "FILE_RX" && e.phase === "start" && e.name === "too-big.bin"), 120000);
      await waitFor(() => !$("ohfFileTxStop").hidden, 5000);
      const ab = await daemon({cmd: "STREAM_ABORT", stream_id: 2, side: "rx"});
      await waitFor(() => /too-big\.bin not sent: aborted by NT7S/.test(chatText()), 60000);
      check("daemon STREAM_ABORT rx -> the page's file stopped, the link up", ab.ok && /too-big\.bin not sent: aborted by NT7S/.test(chatText()) &&
        $("ohfFileTxStop").hidden && state() === "CONNECTED", JSON.stringify(ab) + " | " + chatText().slice(-200));
      check("the daemon reported its half file aborted", await hasEvent(e => e.event === "FILE_RX" && e.phase === "aborted" && e.name === "too-big.bin"));
      await waitFor(() => !OhfPage.engine().unackedAborts.length && OhfPage.engine().isTxIdle(), 30000);
      const small = new Uint8Array(3000); for (let i = 0; i < small.length; i++) small[i] = (i * 31) & 255;
      const dt3 = new DataTransfer(); dt3.items.add(new File([small], "after-abort.bin"));
      $("ohfFileInput").files = dt3.files; $("ohfFileInput").dispatchEvent(new Event("change"));
      $("ohfFileSend").click();
      await waitFor(() => hasEvent(e => e.event === "FILE_RX" && e.phase === "complete" && e.name === "after-abort.bin"), 120000);
      const fa = (await ev()).events.find(e => e.event === "FILE_RX" && e.phase === "complete" && e.name === "after-abort.bin");
      check("the page's next file reaches the daemon whole", fa && fa.size === 3000 && fa.sha_ok, JSON.stringify(fa || null));

      // the page stops the daemon's file half way (STOP RECEIVING); the daemon's next file goes whole
      const pb = await (await fetch("/daemon/pack?size=60000&name=big-nt7s.bin")).json();
      await daemon({cmd: "STREAM_DATA", stream_id: 2, data_b64: pb.b64, fin: true, compressible: false});
      await waitFor(() => !$("ohfFileRxStop").hidden, 120000);
      check("STOP RECEIVING shows while the daemon's file comes", !$("ohfFileRxStop").hidden, $("ohfInbox").textContent);
      $("ohfFileRxStop").click();
      await waitFor(() => hasEvent(e => e.event === "STREAM_ABORT" && e.stream_id === 2 && e.side === "tx" && e.by === "peer"), 60000);
      check("the page's STOP reaches the daemon as its tx aborted by the peer", await hasEvent(e => e.event === "STREAM_ABORT" && e.stream_id === 2 && e.side === "tx" && e.by === "peer"));
      check("the page dropped the half file", /big-nt7s\.bin from NT7S aborted here/.test(chatText()) && !/big-nt7s/.test($("ohfInbox").textContent) && state() === "CONNECTED",
        chatText().slice(-200) + " | " + $("ohfInbox").textContent);
      await waitFor(async () => !OhfPage.engine().unackedAborts.length && (await daemon({cmd: "STATUS"})).state === "CONNECTED", 30000);
      await sleep(3000);
      const p2 = await (await fetch("/daemon/pack?size=3500&name=after-stop.bin")).json();
      await daemon({cmd: "STREAM_DATA", stream_id: 2, data_b64: p2.b64, fin: true, compressible: true});
      await waitFor(() => /after-stop\.bin 3500 B .*✓/.test($("ohfInbox").textContent), 120000);
      check("the daemon's next file reaches the page whole", /after-stop\.bin 3500 B .*✓/.test($("ohfInbox").textContent), $("ohfInbox").textContent);
    }

    const st = OhfPage.engine().getStatus();
    check("ACM moved above the start gear on a clean channel", /G[3-7]/.test(st.txGear || ""), JSON.stringify({tx: st.txGear, snr: st.rxSnrDb}));

    // ---- page DISCONNECTs ----
    $("ohfDisconnect").click();
    await waitFor(async () => state() === "IDLE" && (await dState()) === "IDLE", 60000);
    check("page DISCONNECT: both IDLE", state() === "IDLE" && (await dState()) === "IDLE", state() + " / " + (await dState()));

    // ---- the daemon CONNECTs to the page ----
    await daemon({cmd: "CONNECT", peer: "OK1HRA"});
    await waitFor(async () => state() === "CONNECTED" && (await dState()) === "CONNECTED", 60000);
    check("daemon CONNECT -> page accepts: both CONNECTED", state() === "CONNECTED" && (await dState()) === "CONNECTED", state() + " / " + (await dState()));
    await daemon({cmd: "DISCONNECT"});
    await waitFor(async () => state() === "IDLE" && (await dState()) === "IDLE", 60000);
    check("daemon DISCONNECT: both IDLE", state() === "IDLE" && (await dState()) === "IDLE", state() + " / " + (await dState()));

    // ---- Rapid QSO: structured datagrams on a narrow slot, both ways ----
    const u8b64 = u8 => btoa(String.fromCharCode(...u8));
    const qsoCall = OhfQso.pack({stage: "CALL", exchange: "599 DN31", ref: "US-1234"});
    await daemon({cmd: "DGRAM_TX", dst: "OK1HRA", data_b64: u8b64(qsoCall), gear: "N2", stream_id: 10, carrier_hz: 1150});
    await waitFor(() => /NT7S/.test($("ohfQsoQueue").textContent), 30000);
    check("daemon QSO CALL (N2 @1150) -> page RAPID QSO queue", /NT7S.*1150.*DE US-1234 599 DN31/.test($("ohfQsoQueue").textContent), $("ohfQsoQueue").textContent);
    // Rust ohf-modemd: its UDP backend decodes the 1500 Hz centre only.
    const slotHz = RUST ? 1500 : 1150;
    if (RUST) await fetch("/fixture/shift?hz=350");
    $("ohfQsoQueue").querySelector('[data-qso-call="NT7S"]').click();
    $("ohfQsoAnswer").click();
    const isQso = (e, stage) => { if (e.event !== "DGRAM_RX" || e.stream_id !== 10) return false; try { return OhfQso.unpack(Uint8Array.from(atob(e.data_b64), c => c.charCodeAt(0))).stage === stage; } catch (_e) { return false; } };
    await waitFor(() => hasEvent(e => isQso(e, "EXCH")), 30000);
    const exch = (await ev()).events.find(e => isQso(e, "EXCH"));
    check("page ANSWER -> daemon decodes a QSO EXCH on slot 1150" + (RUST ? " (moved to 1500 by the fixture)" : ""),
      exch && exch.gear === "N2" && Math.round(exch.carrier_hz) === slotHz,
      JSON.stringify(exch || null).slice(0, 300));
    $("ohfQsoTu").click();
    await waitFor(() => hasEvent(e => isQso(e, "TU")), 30000);
    check("page TU + LOG -> daemon decodes QSO TU", await hasEvent(e => isQso(e, "TU")));
    if (RUST) await fetch("/fixture/shift?hz=0");
    await waitFor(() => OhfPage.qsoAdif.length > 0, 3000);
    check("logged with upstream's ADIF record", /<CALL:4>NT7S .*<SUBMODE:6>OHF500 .*<SIG_INFO:7>US-1234 /.test(OhfPage.qsoAdif[0] || ""), OhfPage.qsoAdif[0]);
    await daemon({cmd: "DGRAM_TX", dst: "CQ", data_b64: b64("!4500.00N/12200.00W-from the daemon"), gear: "G1", stream_id: 11});
    const tnc2 = "NT7S>APOHF1,TCPIP*:!4500.00N/12200.00W-from the daemon";
    await waitFor(() => chatText().includes(tnc2), 30000);
    check("daemon APRS datagram -> page TNC2 line", chatText().includes(tnc2), chatText().slice(-200));

    check("nothing on the page threw", errors.length === 0, errors.join(" | "));
  } catch (error) {
    check("the test script ran to the end", false, String(error && error.stack || error));
  }
  await fetch("/result", {method: "POST", body: JSON.stringify({checks})});
})();
`;

const ERROR_COLLECTOR = `
window.__ohfSmokeErrors = [];
window.addEventListener("error", e => window.__ohfSmokeErrors.push(String((e.error && e.error.stack) || e.message)));
window.addEventListener("unhandledrejection", e => window.__ohfSmokeErrors.push("unhandled rejection: " + String(e.reason && e.reason.stack || e.reason)));
`;
const originalReadFileSync = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  const content = originalReadFileSync.call(fs, file, ...rest);
  if (typeof file === "string" && file.endsWith("ohf.html")) {
    const text = content.toString();
    return Buffer.from(`${text.replace("<head>", `<head>\n<script>${ERROR_COLLECTOR}</script>`)}\n<script>${PAGE_SCRIPT}</script>\n`);
  }
  return content;
};

function startChrome() {
  if (!api) return setTimeout(startChrome, 300);
  const port = server.address().port;
  chrome = spawn("google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--window-size=1280,1000",
    `http://127.0.0.1:${port}/ohf.html?audioPort=${port}`,
  ], {stdio: ["ignore", "ignore", "pipe"]});
  let chromeErrors = "";
  chrome.stderr.on("data", chunk => { chromeErrors += chunk; });
  chrome.on("error", error => finish({checks: [["chrome started", false, error.message]]}));
  chrome.on("close", code => { if (!finished) finish({checks: [["chrome stayed up", false, `exit ${code} ${chromeErrors.slice(-400)}`]]}); });
}
server.listen(0, "127.0.0.1", startChrome);
timer = setTimeout(() => finish({checks: [["the page reported within the timeout", false, "no /result was posted"]]}), 900000);
process.on("SIGINT", () => finish({checks: [["interrupted", false, "SIGINT"]]}));
process.on("SIGTERM", () => finish({checks: [["interrupted", false, "SIGTERM"]]}));
