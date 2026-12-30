#!/usr/bin/env node
"use strict";

// The OHF page in a real browser, end to end over a fixture AUD1 socket.
// The fixture plays the radio and a second station ("NT7S"): its own OhfLink
// engine + OhfModem in Node. Everything crosses as modulated audio -- the
// page's TX packets (48 kHz PCM16) are decoded here, the station's bursts are
// mixed into the 8 kHz RX stream the page listens to. Covered: boot, the
// receiver Worker on the page's own URLs, CQ datagram RX -> chat + heard,
// DGRAM with 1-shot ACK, CONNECT / chat over the link / file / DISCONNECT,
// and the WATCH snapshots the page publishes for /watch.html.
// No radio, no sound card; headless Chrome is killed hard at the end.
//
//   node tools/ohf-page-smoke.js
//   OHF_SMOKE_TRACE=1 node tools/ohf-page-smoke.js   # engine traces of NT7S
//   OHF_SMOKE_SERVE=1 node tools/ohf-page-smoke.js   # only serve the fixture (port 8790)
//   OHF_SMOKE_DATA_DIRS=a:b   more page directories, searched before data/
//                             (as the native build's repeated --data-dir)
// Control frames: POST /fixture/control sends a JSON frame to the page's AUD1
// socket; GET /fixture/control-log lists the frames of unknown type the page
// sent (a host-link add-on's traffic). The station echoes stream 5 back.

const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const {spawn} = require("child_process");

const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
const L = require(path.join(data, "ohf-l2.js"));
const K = require(path.join(data, "ohf-link.js"));
const M = require(path.join(data, "ohf-modem.js"));
const D = require(path.join(data, "ohf-demod.js"));
const F = require(path.join(data, "ohf-files.js"));
const Q = require(path.join(data, "ohf-qso.js"));
const B2F = require(path.join(data, "pat-b2f.js"));

const RX_RATE = 8000, PACKET = 160;
let finished = false, chrome = null, timer = null;
const sessionClaims = [], profilePosts = [], watchPosts = [];
const cmds = [];
// The dial /state reports: 14.105 for the test; with OHF_SMOKE_SERVE (pictures) it follows setFrequency.
let fixtureDialHz = 14105000;
const log = [];

function finish(result) {
  if (finished) return;
  finished = true;
  if (timer) clearTimeout(timer);
  if (chrome) {
    // An orphaned headless Chrome has keyed a real radio before: kill it hard.
    chrome.kill("SIGTERM");
    setTimeout(() => chrome && chrome.kill("SIGKILL"), 2000).unref();
  }
  const checks = ((result && result.checks) || []).concat(fixtureChecks());
  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? `  -- ${detail}` : ""}`);
  }
  if (failed && log.length) console.log("\nNT7S trace (last 40):\n" + log.slice(-40).join("\n"));
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  setTimeout(() => process.exit(failed ? 1 : 0), 150).unref();
}

// ── the second station ───────────────────────────────────────────────────

const station = {rxQueue: [], pageTx: false, pageTxEndedAt: 0, dgrams: [], files: [], chat: [], txCount: 0, decoded: 0, stream5: [],
  // PAT: with armed set, the next link the page opens is answered as a Winlink
  // P2P station would -- NT7S as B2F master with one message for OK1HRA.
  pat: {armed: false, session: null, inbox: [], sent: [], result: null, settings: "{}"}};
const dataDirs = (process.env.OHF_SMOKE_DATA_DIRS || "").split(":").filter(Boolean).map(d => path.resolve(d)).concat([data]);
const pageControl = [];   // frames of unknown type from the page
let pageSocket = null;
const to8k = audio48 => {
  const y = D.resampleFftArbitrary({re: Float64Array.from(audio48), im: new Float64Array(audio48.length)}, 48000, RX_RATE).re;
  let m = 0; for (const v of y) m = Math.max(m, Math.abs(v));
  const g = m > 0 ? 0.3 / m : 0, out = new Float32Array(y.length);
  for (let i = 0; i < y.length; i++) out[i] = y[i] * g;
  return out;
};
function play(audio8k) {
  return new Promise(resolve => station.rxQueue.push({audio: audio8k, at: 0, done: resolve}));
}
const stationRx = new M.Receiver({fsAudio: RX_RATE, narrowSlots: true});
const engine = new K.Engine({callsign: "NT7S", backend: {
  async transmit(req, gate) {
    const enc = req.kind === "beacon" ? M.encodeBeacon(Object.assign({}, req)) : M.encodeBurst(req.wire, {gearId: req.gearId, callsign: req.callsign, seqNum: req.seqNum, rv: req.rv, carrierHz: req.carrierHz});
    if (!gate()) return {sent: false};
    station.txCount++;
    await play(to8k(enc.audio));
    return {sent: true, aborted: false, keyed: true};
  },
  isRxActive: () => station.pageTx || Date.now() - station.pageTxEndedAt < 300,
  isBurstActive: () => station.pageTx,
  isChannelBusy: () => station.pageTx,
  dialHz: () => 14105000,
}});
engine.on.trace = m => { log.push(m); if (process.env.OHF_SMOKE_TRACE) console.log("NT7S", m); };
engine.on.dgramRx = e => {
  const d = {src: e.src, dst: e.dst, text: Buffer.from(e.payload).toString("utf8"), ackReq: e.ackReq, streamId: e.streamId, gear: e.gear, carrierHz: e.carrierHz};
  if (e.streamId === Q.STREAM_QSO) try { d.qso = Q.unpack(e.payload); } catch (_e) { d.qso = null; }
  station.dgrams.push(d);
};
const fileRx = new F.Receiver(ev => { if (ev.phase === "complete") station.files.push(ev); });
engine.on.streamData = (sid, off, chunk, fin) => {
  if (sid === L.STREAM.FILE) { fileRx.feed(off, chunk, fin, {peer: "page"}); return; }
  if (sid === L.STREAM.WINLINK && station.pat.session) { station.pat.session.feed(new Uint8Array(chunk)); return; }
  if (sid === L.STREAM.WINLINK) {   // stream 5: record, echo back with a prefix
    station.stream5.push(Buffer.from(chunk).toString("latin1"));
    engine.sendStreamData(L.STREAM.WINLINK, Buffer.concat([Buffer.from("ECHO "), Buffer.from(chunk)]));
    return;
  }
  if (sid !== L.STREAM.CHAT) return;
  for (const line of Buffer.from(chunk).toString("utf8").split("\n").filter(Boolean)) {
    station.chat.push(line);
    engine.sendStreamData(L.STREAM.CHAT, Buffer.from(`pong ${line}\n`), {urgent: true});
  }
};
{
  const prev = engine.on.stateChange;
  engine.on.stateChange = (state, peer) => {
    if (prev) prev(state, peer);
    const pat = station.pat;
    if (state === "CONNECTED" && pat.armed && !pat.session && engine.connectOriginator === "remote") {
      pat.armed = false;
      const out = B2F.buildMessage({from: "NT7S", to: ["OK1HRA"], subject: "From NT7S", body: "Mail back over OHF, 73.\n"});
      engine.openStream(L.STREAM.WINLINK, {name: "winlink-b2f", compressible: true, urgent: false});
      pat.session = new B2F.Session({mycall: "NT7S", targetcall: "OK1HRA", locator: "DN31", master: true, ua: {name: "FIXTURE", version: "1"},
        write: bytes => engine.sendStreamData(L.STREAM.WINLINK, bytes, {compressible: true}),
        outbound: () => (pat.sent.includes(out.mid) ? [] : [{mid: out.mid, subject: "From NT7S", bytes: out.bytes}]),
        inboundAnswer: () => "+", inbound: msg => pat.inbox.push(msg), sent: mid => pat.sent.push(mid)});
      pat.session.run().then(r => { pat.result = {sent: r.sent.length, received: r.received.length}; }, e => { pat.result = {error: e.message || String(e)}; });
    }
    if (state === "IDLE" && pat.session) { pat.session.close("link closed"); pat.session = null; }
  };
}
setInterval(() => { engine.tick(); }, 50).unref();

function decodePageTx(pcm48) {
  if (process.env.OHF_SMOKE_DUMP) fs.writeFileSync(path.join(process.env.OHF_SMOKE_DUMP, `pagetx-${station.dumped = (station.dumped || 0) + 1}.raw`), Buffer.from(pcm48.buffer));
  const f = new Float32Array(pcm48.length);
  for (let i = 0; i < f.length; i++) f[i] = pcm48[i] / 32768;
  const a8 = to8k(f), pad = new Float32Array(RX_RATE * 1.2);
  const events = [...stationRx.push(pad), ...stationRx.push(a8), ...stationRx.push(pad), ...stationRx.push(pad)];
  for (const e of events) if (e.detected) { station.decoded += e.payloadOk ? 1 : 0; engine.handleRx(e); }
}

// ── HTTP + AUD1 WebSocket ────────────────────────────────────────────────

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://fixture");
  const json = body => { response.writeHead(200, {"Content-Type": "application/json"}); response.end(JSON.stringify(body)); };
  const readBody = done => { let body = ""; request.on("data", c => body += c); request.on("end", () => done(body)); };

  if (url.pathname === "/result" && request.method === "POST")
    return readBody(body => { response.writeHead(204).end(); finish(JSON.parse(body)); });
  if (url.pathname === "/setup-data.json") return json({trx1transport: "lan", trx1lanip: "192.168.1.50", trx1lanuser: "user", trx1lanpass: "pass", trx1model: "IC-705"});
  if (url.pathname === "/state") return json({connected: true, power: true, frequency: fixtureDialHz, mode: "USB-D", filter: 1, tx: station.pageTx,
    rfPower: 128, rfPowerSeen: true, radioName: "IC-705", radioNameSeen: true, transceiverType: "IC-705", lanStatus: "linked",
    catHealthy: true, audioReady: true, smeterRaw: 0, powerMeterRaw: 0, swr: 1.0});
  if (url.pathname.startsWith("/js8/session")) {
    if (request.method === "POST") return readBody(body => { sessionClaims.push({path: url.pathname, body}); json({ok: true}); });
    return json({held: true, role: "ohf"});
  }
  if (url.pathname === "/session-claims") return json(sessionClaims);
  // WATCH is on (the PC build's answer); the page publishes its screen as role "ohf".
  if (url.pathname === "/health.json") return json({platform: "linux", watch: {on: true, audio: false, viewers: 1}});
  if (url.pathname === "/watch/snapshot" && request.method === "POST")
    return readBody(body => { watchPosts.push({role: url.searchParams.get("role"), token: url.searchParams.get("token"), body}); json({ok: true, viewers: 1}); });
  if (url.pathname === "/fixture/watch") {
    const last = watchPosts[watchPosts.length - 1];
    return json({count: watchPosts.length, roles: [...new Set(watchPosts.map(p => p.role))], tokens: watchPosts.every(p => p.token),
      maxBytes: Math.max(0, ...watchPosts.map(p => p.body.length)), last: last ? JSON.parse(last.body) : null,
      mail: watchPosts.some(p => /Hello over OHF|First PAT message|From NT7S/.test(p.body))});
  }
  if (url.pathname === "/fixture/prepares") return json(prepares.map(p => ({txId: p.txId, samples: p.samples, mode: p.mode, peak: p.peak})));
  if (url.pathname === "/cmd" && request.method === "POST") return readBody(body => {
    try {
      const c = JSON.parse(body);
      cmds.push(c);
      if (SERVE_ONLY && c.type === "setFrequency" && Number(c.frequency) > 0) fixtureDialHz = Number(c.frequency);
    } catch (_e) {}
    json({ok: true});
  });
  if (url.pathname === "/fixture/cmds") return json(cmds);
  if (url.pathname === "/inject/qso") {   // NT7S calls us: structured, narrow, on slot 1150
    engine.sendDatagram("OK1HRA", Q.pack({stage: "CALL", exchange: "599 DN31", ref: "US-1234"}), {streamId: Q.STREAM_QSO, gearId: "N2", carrierHz: 1150});
    return json({ok: true});
  }
  if (url.pathname === "/inject/aprs") {
    engine.sendDatagram("CQ", Buffer.from("!4500.00N/12200.00W-wifilt test"), {streamId: Q.STREAM_APRS, gearId: "G1"});
    return json({ok: true});
  }
  // Also for the manual's pictures (tools/manual-shots/data-ohf.js, serve mode):
  if (url.pathname === "/inject/beacon") {   // a beacon from a third station, another from NT7S
    engine.sendBeaconNow({grid: "DN13", pwrDbm: 40, caps: 0x07, narrow: false});
    return json({ok: true});
  }
  if (url.pathname === "/inject/connect") {  // NT7S calls us and says hello once the link is up
    engine.connect("OK1HRA");
    const hello = setInterval(() => {
      if (engine.state !== "CONNECTED") return;
      clearInterval(hello);
      engine.sendStreamData(L.STREAM.CHAT, Buffer.from("Good evening from NT7S, link is up\n"), {urgent: true});
    }, 200);
    setTimeout(() => clearInterval(hello), 60000).unref();
    return json({ok: true});
  }
  if (url.pathname === "/inject/file") {     // NT7S sends a short text file over the link
    const text = Buffer.from("Station NT7S, DN13\nRig: open-hf-2800 daemon\nAntenna: end-fed half wave\n73\n".repeat(20));
    engine.sendStreamData(L.STREAM.FILE, F.pack("nt7s-station.txt", new Uint8Array(text)).bytes, {fin: true});
    return json({ok: true});
  }
  if (url.pathname === "/inject/disconnect") { engine.disconnect(); return json({ok: true}); }
  if (url.pathname === "/fixture/pat-arm") { station.pat.armed = true; return json({ok: true}); }
  if (url.pathname === "/fixture/pat") return json({armed: station.pat.armed, result: station.pat.result, sent: station.pat.sent.length,
    inbox: station.pat.inbox.map(m => ({from: m.from && m.from.addr, subject: m.subject, body: m.body, files: m.files.map(f => f.name)}))});
  if (url.pathname === "/pat-settings.json") {
    if (request.method === "POST") return readBody(body => { station.pat.settings = body; json({ok: true}); });
    response.writeHead(200, {"Content-Type": "application/json"}); return response.end(station.pat.settings);
  }
  if (url.pathname === "/inject/cq") {
    engine.sendDatagram("CQ", Buffer.from("CQ CQ DE NT7S DN31"), {streamId: L.STREAM.RAW_CQ, gearId: "G1"});
    return json({ok: true});
  }
  if (url.pathname === "/station") return json({state: engine.state, peer: engine.peerAddr ? L.formatAddress(engine.peerAddr) : null,
    dgrams: station.dgrams, chat: station.chat, files: station.files.map(f => ({name: f.name, size: f.size, shaOk: f.shaOk})),
    txCount: station.txCount, decoded: station.decoded, gear: engine.acm.currentGear.gearId,
    stream5: station.stream5.join(""), peerCaps: engine.peerCapabilities});
  // Pictures (OHF_SMOKE_SERVE): a station that has run CAL PLAN (12 cells, this IC-705 at 50 % on 20 m
  // among them), so the radio bar reads as it does on the air; the test keeps an empty table.
  if (url.pathname === "/txgain.json") return json(SERVE_ONLY ? {v: 2, entries: {"IC-705|20m|50": {gain: 0.42}}} : {v: 1, entries: {}});
  if (url.pathname === "/txgain-plan.json") return json(SERVE_ONLY ? {powers: [25, 50, 100], rows: [["40m", 7058000], ["30m", 10145000],
    ["20m", 14145000], ["17m", 18122000]].map(([band, hz]) => ({band, hz, cells: [1, 1, 1]}))} : {});
  if (url.pathname === "/trxnet-peers.json") return json([]);
  if (url.pathname === "/identity") return json({call: "OK1HRA", grid: "JO70FD"});
  if (url.pathname === "/js8-config.json") {
    // The station already holds an OHF half: the page must adopt it at boot.
    if (request.method === "POST") return readBody(body => { profilePosts.push(JSON.parse(body)); json({ok: true}); });
    return json(profilePosts.length ? profilePosts[profilePosts.length - 1] : {v: 1, ohf: {v: 1, qsoExch: "5NN TEST", qsoProfile: "contest"}});
  }
  if (url.pathname === "/fixture/profile-posts") return json(profilePosts);

  if (url.pathname === "/fixture/control" && request.method === "POST")
    return readBody(body => { if (pageSocket && !pageSocket.destroyed) pageSocket.write(wsFrame(1, body)); json({ok: Boolean(pageSocket)}); });
  if (url.pathname === "/fixture/control-log") return json(pageControl);

  const name = url.pathname === "/" ? "ohf.html" : path.basename(url.pathname);
  const file = dataDirs.map(d => path.join(d, name)).find(f => fs.existsSync(f) && fs.statSync(f).isFile());
  if (file) {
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
  b.writeUInt16BE(0, 6); b.writeUInt16BE(40, 8); b.writeUInt16BE(0, 10);
  b.writeUInt32BE(streamId, 12); b.writeUInt32BE(seq, 16); b.writeUInt32BE(RX_RATE, 20);
  b.writeBigUInt64BE(BigInt(first), 24); b.writeUInt32BE(0, 32); b.writeUInt32BE(samples.length * 2, 36);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 40 + 2 * i);
  return b;
}

let wsCount = 0, prepares = [], busyMsgs = [];
server.on("upgrade", (req, socket) => {
  const url = new URL(req.url, "http://fixture");
  if (url.pathname !== "/audiows") return socket.destroy();
  wsCount++;
  const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
  const streamId = 40 + wsCount;
  pageSocket = socket;
  socket.write(wsFrame(1, JSON.stringify({type: "hello", protocol: "AUD1", version: 1, streamId,
    rx: [{kind: "RX_PCM16", sampleRate: RX_RATE}], tx: [{kind: "TX_PCM16", sampleRate: 48000}], maxPayloadBytes: 1920})));
  let seq = 0, first = 0, buf = Buffer.alloc(0);
  const txs = new Map();
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) >>> 0; return ((seed >>> 8) / 16777216 - 0.5) * 0.006; };
  const iv = setInterval(() => {
    if (socket.destroyed) return clearInterval(iv);
    const s = new Float32Array(PACKET);
    for (let i = 0; i < PACKET; i++) s[i] = noise();
    const cur = station.rxQueue[0];
    if (cur) {
      const n = Math.min(PACKET, cur.audio.length - cur.at);
      for (let i = 0; i < n; i++) s[i] += cur.audio[cur.at + i];
      cur.at += n;
      if (cur.at >= cur.audio.length) { station.rxQueue.shift(); setTimeout(cur.done, 20); }
    }
    socket.write(wsFrame(2, rxPacket(streamId, seq++, first, s)));
    first += PACKET;
  }, 20);
  const onMessage = (opcode, payload) => {
    if (opcode === 1) {
      const m = JSON.parse(payload.toString("utf8"));
      if (m.type === "ping") socket.write(wsFrame(1, JSON.stringify({type: "pong", t: m.t})));
      else if (m.type === "tx.prepare") {
        prepares.push(m);
        txs.set(m.txId, {pcm: [], samples: m.samples, prep: m});
        station.pageTx = true;
        socket.write(wsFrame(1, JSON.stringify({type: "tx-ready", txId: m.txId})));
      } else if (m.type === "tx.abort") { station.pageTx = false; station.pageTxEndedAt = Date.now(); }
      else if (m.type === "modem.busy") busyMsgs.push(m);
      else if (!/^(rx\.select|session|tx\.|civ\.)/.test(m.type)) pageControl.push(m);
      return;
    }
    if (opcode !== 2) return;
    const v = payload;
    if (v.length < 40 || v.toString("ascii", 0, 4) !== "AUD1" || v[5] !== 3) return;
    const flags = v.readUInt16BE(6), txId = v.readUInt32BE(32), n = v.readUInt32BE(36) / 2;
    const tx = txs.get(txId);
    if (!tx) return;
    const chunk = new Int16Array(n);
    for (let i = 0; i < n; i++) chunk[i] = v.readInt16LE(40 + 2 * i);
    tx.pcm.push(chunk);
    if (flags & 2) {
      const total = tx.pcm.reduce((a, c) => a + c.length, 0), pcm = new Int16Array(total);
      let o = 0; for (const c of tx.pcm) { pcm.set(c, o); o += c.length; }
      let peak = 0; for (const v of pcm) peak = Math.max(peak, Math.abs(v));
      tx.prep.peak = peak;
      txs.delete(txId);
      setTimeout(() => {
        socket.write(wsFrame(1, JSON.stringify({type: "tx-drained", txId})));
        station.pageTx = false; station.pageTxEndedAt = Date.now();
        try { decodePageTx(pcm); } catch (e) { log.push("decode error " + e.stack); }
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
      let payload = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const mask = buf.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]; }
      buf = buf.subarray(need);
      if (opcode === 8) { socket.end(); return; }
      onMessage(opcode, payload);
    }
  });
  socket.on("close", () => clearInterval(iv));
  socket.on("error", () => clearInterval(iv));
});

function fixtureChecks() {
  return [
    ["the page announced the link with modem.busy", busyMsgs.some(m => m.on === true && m.mode === "OHF"), JSON.stringify(busyMsgs.slice(0, 2))],
    ["tx.prepare is 20 ms paced with a prebuffer", prepares.length > 0 && prepares.every(p => p.packetMs === 20 && p.prebufferSamples > 0), String(prepares.length)],
    // TX_ULAW at 8/16 kHz takes only whole samples of its rate: every burst is
    // padded to full 20 ms packets (a bare G4 burst, 36320 at 48 kHz, is not).
    ["every transmission is a whole number of 20 ms packets", prepares.length > 0 && prepares.every(p => p.samples % 960 === 0),
      JSON.stringify(prepares.filter(p => p.samples % 960).map(p => p.samples).slice(0, 5))],
  ];
}

const PAGE_SCRIPT = `
(async function () {
  const checks = [];
  const check = (name, ok, detail) => checks.push([name, !!ok, detail || ""]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const bootErrors = window.__ohfSmokeErrors;
  const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await pred()) return true; } catch (_e) {} await sleep(100); } return pred(); };
  const station = async () => (await fetch("/station")).json();
  const chatText = () => $("ohfChatLog").textContent;
  const send = text => { $("ohfChatText").value = text; $("ohfChatText").dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true})); };

  try {
    await sleep(1500);
    // ---- 1. boot ----
    check("no uncaught error during boot", bootErrors.length === 0, bootErrors.slice(0, 3).join(" | "));
    check("the LAN gate let the page through", !document.body.classList.contains("lan-gate-blocked") && !document.body.classList.contains("lan-gate-checking"), document.body.className);
    check("the session was granted, no busy card", $("sessionBusy").hidden);
    const claims = await (await fetch("/session-claims")).json();
    check("the session is claimed as role ohf", claims.some(c => c.path === "/js8/session/claim" && JSON.parse(c.body).role === "ohf"), JSON.stringify(claims));
    check("the OHF sub-tab is the active one", document.querySelector(".subtab-active").getAttribute("href") === "/ohf.html");
    check("my call came from SETUP identity", $("ohfMyCall").textContent === "OK1HRA", $("ohfMyCall").textContent);
    check("the receiver runs in a Worker", OhfPage.receiver.inWorker());
    // the host-link hook an add-on plugs into (OhfHostLink, data/ohf.js)
    {
      const got = [];
      const detach = OhfHostLink.attach({onControl: m => { if (m.type === "test.host") got.push(m); }, onEngine: e => got.push({engine: !!e})});
      await fetch("/fixture/control", {method: "POST", body: JSON.stringify({type: "test.host", n: 7})});
      await sleep(300);
      check("OhfHostLink hands an add-on the firmware's control frames", got.some(m => m.type === "test.host" && m.n === 7), JSON.stringify(got));
      check("and the engine, once it exists", got.some(m => m.engine === true) && OhfHostLink.engine() === OhfPage.engine());
      check("an add-on can send its own control frame", OhfHostLink.sendControl({type: "test.host.reply", n: 8}));
      await sleep(200);
      const log = await (await fetch("/fixture/control-log")).json();
      check("which reaches the firmware", log.some(m => m.type === "test.host.reply" && m.n === 8), JSON.stringify(log));
      OhfHostLink.badge("HOST 1.2.3.4");
      const shown = !$("ohfHostPill").hidden && $("ohfHostPill").textContent === "HOST 1.2.3.4";
      OhfHostLink.badge(null);
      check("its badge shows and hides in the bar", shown && $("ohfHostPill").hidden);
      detach();
      await fetch("/fixture/control", {method: "POST", body: JSON.stringify({type: "test.host", n: 9})});
      await sleep(300);
      check("detach stops the frames", !got.some(m => m.n === 9));
      check("no add-on script is loaded without an add-on", !document.querySelector("script[src*='host']") && !window.OhfHostShim);
    }
    check("the station's OHF half was adopted at boot", OhfPage.settings().qsoExch === "5NN TEST" && $("ohfQsoProfile").value === "contest" &&
      $("ohfQsoExch").value === "5NN TEST", JSON.stringify(OhfPage.settings()));
    await waitFor(() => /ready 8k/.test($("aud1State").textContent), 5000);
    check("AUD1 is ready at the hello's 8 kHz", /ready 8k/.test($("aud1State").textContent), $("aud1State").textContent);
    const ov = $("ohfScopeOverlay");
    const ink = () => { const d = ov.getContext("2d").getImageData(0, 0, ov.width, ov.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
    check("the scope overlay draws the channel and slots", ov.width >= 320 && ink() > 200, ov.width + " / " + ink());

    // ---- 2. RX: a CQ datagram from NT7S ----
    await fetch("/inject/cq");
    await waitFor(() => /CQ CQ DE NT7S DN31/.test(chatText()), 20000);
    check("a CQ datagram decodes into the chat", /CQ CQ DE NT7S DN31/.test(chatText()), chatText().slice(-200));
    await waitFor(() => /NT7S/.test($("ohfHeard").textContent), 5000);
    check("NT7S lands in the heard list", /NT7S/.test($("ohfHeard").textContent), $("ohfHeard").textContent);
    check("the constellation was drawn from the burst", /G1/.test(OhfPage.state.lastRx && OhfPage.state.lastRx.header && OhfPage.state.lastRx.header.gearId), JSON.stringify(OhfPage.state.lastRx && OhfPage.state.lastRx.header));

    // ---- 3. TX: a datagram with 1-shot ACK ----
    document.querySelector('#ohfHeard tr[data-call="NT7S"]').click();
    check("clicking a heard station fills the call fields", $("ohfPeer").value === "NT7S" && $("ohfChatTo").value === "NT7S", $("ohfPeer").value + "/" + $("ohfChatTo").value);
    $("ohfChatAck").checked = true;
    send("hello bryan from wifilt");
    await waitFor(async () => (await station()).dgrams.some(d => d.text === "hello bryan from wifilt"), 25000);
    const s1 = await station();
    check("NT7S decoded the page's datagram", s1.dgrams.some(d => d.text === "hello bryan from wifilt" && d.ackReq && d.src === "OK1HRA"), JSON.stringify(s1.dgrams));
    await waitFor(() => /ACK -?\\d/.test(chatText()), 20000);
    check("the 1-shot ACK came back", /ACK -?\\d/.test(chatText()), chatText().slice(-200));
    $("ohfChatAck").checked = false;

    // ---- 4. a link: CONNECT, chat, file, DISCONNECT ----
    $("ohfConnect").click();
    await waitFor(async () => OhfPage.engine().state === "CONNECTED" && (await station()).state === "CONNECTED", 40000);
    check("CONNECT -> CONN_ACK: both ends CONNECTED", OhfPage.engine().state === "CONNECTED" && (await station()).state === "CONNECTED", OhfPage.engine().state + " / " + (await station()).state + " | page log: " + $("ohfTxLog").textContent.slice(-700));
    check("the chat target follows the link", $("ohfChatTo").value === "NT7S");
    send("ping one");
    await waitFor(() => /pong ping one/.test(chatText()), 40000);
    check("chat over the link: sent and answered", /pong ping one/.test(chatText()) && (await station()).chat.includes("ping one"), chatText().slice(-200));
    // WATCH: what /watch.html will show, published as role ohf by the session holder.
    const watched = async () => (await fetch("/fixture/watch")).json();
    await waitFor(async () => { const w = await watched(); return w.last && w.last.link.state === "CONNECTED" && w.last.chat.some(m => /pong ping one/.test(m.text)); }, 8000);
    const w1 = await watched();
    check("WATCH: the page publishes its screen as role ohf, with the session token", w1.count > 0 && JSON.stringify(w1.roles) === '["ohf"]' && w1.tokens, JSON.stringify({count: w1.count, roles: w1.roles}));
    check("WATCH: the snapshot carries the link, the chat and the stations heard",
      w1.last && w1.last.myCall === "OK1HRA" && w1.last.link.state === "CONNECTED" && w1.last.link.peer === "NT7S" &&
      w1.last.chat.some(m => m.kind === "tx" && m.text === "ping one") && w1.last.chat.some(m => m.kind === "rx" && /pong ping one/.test(m.text)) &&
      w1.last.heard.some(h => h.call === "NT7S"), JSON.stringify(w1.last).slice(0, 600));
    $("ohfChatText").value = "draft not sent";   // typed, never sent: must not reach WATCH (checked after PAT)
    const bytes = new Uint8Array(3000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7 + (i >> 5)) & 255;
    const dt = new DataTransfer(); dt.items.add(new File([bytes], "test.bin"));
    $("ohfFileInput").files = dt.files; $("ohfFileInput").dispatchEvent(new Event("change"));
    check("SEND FILE is enabled on a link with a file chosen", !$("ohfFileSend").disabled);
    $("ohfFileSend").click();
    await waitFor(() => /test\.bin/.test($("ohfFileTx").textContent), 5000);
    // a second one while the first is on its way: it waits behind it (upstream #133)
    const dt2 = new DataTransfer(); dt2.items.add(new File([bytes.slice(0, 700)], "second.bin"));
    $("ohfFileInput").files = dt2.files; $("ohfFileInput").dispatchEvent(new Event("change"));
    check("SEND FILE stays enabled while a file is on its way", !$("ohfFileSend").disabled);
    $("ohfFileSend").click();
    await waitFor(() => /then second\\.bin/.test($("ohfFileTx").textContent), 3000);
    check("the second file is shown as waiting", /test\\.bin: \\d+ % acknowledged, then second\\.bin/.test($("ohfFileTx").textContent), $("ohfFileTx").textContent);
    await waitFor(async () => (await station()).files.length > 1, 60000);
    const s2 = await station();
    check("the file arrived at NT7S with a good SHA-256", s2.files[0].name === "test.bin" && s2.files[0].size === 3000 && s2.files[0].shaOk, JSON.stringify(s2.files));
    check("and the one behind it, whole", s2.files.length === 2 && s2.files[1].name === "second.bin" && s2.files[1].size === 700 && s2.files[1].shaOk, JSON.stringify(s2.files));
    $("ohfDisconnect").click();
    await waitFor(async () => OhfPage.engine().state === "IDLE" && (await station()).state === "IDLE", 30000);
    check("DISCONNECT: both ends IDLE", OhfPage.engine().state === "IDLE" && (await station()).state === "IDLE", OhfPage.engine().state + " / " + (await station()).state);

    // ---- 4b. PAT MAIL over the link: compose, CONNECT & EXCHANGE as a P2P client ----
    check("PAT is on the page with the OHF link", window.PatLink && PatLink.name === "OHF" && $("patList") && $("patKind").value === "p2p",
      (window.PatLink && PatLink.name) + " / " + ($("patKind") && $("patKind").value));
    check("radio-only is not offered over OHF", $("patKind").querySelector('option[value="radio-only"]').hidden);
    $("patComposeButton").click();
    $("patTo").value = "NT7S"; $("patSubject").value = "Hello over OHF"; $("patBody").value = "First PAT message over open-hf-2800.\\n73 de OK1HRA";
    $("patComposeForm").requestSubmit();
    await waitFor(async () => (await PatStore.counts()).outbox === 1, 5000);
    check("COMPOSE saves to the outbox", (await PatStore.counts()).outbox === 1, JSON.stringify(await PatStore.counts()));
    await fetch("/fixture/pat-arm");
    $("patTarget").value = "NT7S"; $("patTarget").dispatchEvent(new Event("input"));
    check("CONNECT & EXCHANGE is enabled", !$("patConnect").disabled, $("patConnect").title);
    $("patConnect").click();
    await waitFor(async () => { const f = await (await fetch("/fixture/pat")).json(); return f.result && (await PatStore.counts()).inbox >= 1 && /NT7S: done/.test($("patProgress").textContent); }, 180000);
    const fp = await (await fetch("/fixture/pat")).json(), counts = await PatStore.counts();
    check("the message reached NT7S intact", fp.inbox.length === 1 && fp.inbox[0].subject === "Hello over OHF" && /First PAT message over open-hf-2800\\.\\r\\n73 de OK1HRA/.test(fp.inbox[0].body),
      JSON.stringify(fp));
    check("NT7S's message is in the inbox", counts.inbox === 1 && counts.unread === 1 && (await PatStore.list("inbox"))[0].subject === "From NT7S", JSON.stringify(counts));
    check("the sent message left the outbox", counts.outbox === 0 && counts.sent === 1, JSON.stringify(counts));
    check("the exchange shows as done", /NT7S: done/.test($("patProgress").textContent), $("patProgress").textContent);
    await waitFor(async () => OhfPage.engine().state === "IDLE" && (await station()).state === "IDLE", 40000);
    check("PAT closes the link after the exchange", OhfPage.engine().state === "IDLE", OhfPage.engine().state);
    await sleep(2500);
    const w2 = await (await fetch("/fixture/watch")).json();
    check("WATCH: nothing of PAT MAIL and no draft is published", !w2.mail && !JSON.stringify(w2.last).includes("draft not sent"), JSON.stringify(w2.last).slice(0, 400));
    check("WATCH: every snapshot stays under the 60 kB limit", w2.maxBytes > 0 && w2.maxBytes < 60 * 1024, String(w2.maxBytes));
    $("ohfChatText").value = "";

    // ---- 5. Rapid QSO ----
    await fetch("/inject/qso");
    await waitFor(() => /NT7S/.test($("ohfQsoQueue").textContent), 30000);
    check("a structured call on slot 1150 queues NT7S under RAPID QSO", /NT7S.*1150.*DE US-1234 599 DN31/.test($("ohfQsoQueue").textContent), $("ohfQsoQueue").textContent);
    $("ohfQsoQueue").querySelector('[data-qso-call="NT7S"]').click();
    check("clicking the caller makes it the station worked", $("ohfQsoActive").textContent === "NT7S" && !$("ohfQsoQueue").textContent.includes("NT7S"));
    const before = (await station()).dgrams.length;
    $("ohfQsoAnswer").click();
    await waitFor(async () => (await station()).dgrams.length > before, 30000);
    const ans = (await station()).dgrams.slice(before)[0];
    check("ANSWER goes back as a structured EXCH on the caller's slot, with the exchange adopted from the station", ans && ans.streamId === 10 && ans.qso && ans.qso.stage === "EXCH" &&
      ans.qso.exchange === "5NN TEST" && typeof ans.qso.snrDb === "number" && ans.gear === "N2" && ans.carrierHz === 1150, JSON.stringify(ans));
    $("ohfQsoTu").click();
    await waitFor(async () => (await station()).dgrams.some(d => d.qso && d.qso.stage === "TU"), 30000);
    check("TU + LOG sends TU 73", (await station()).dgrams.some(d => d.qso && d.qso.stage === "TU" && d.qso.note === "73"));
    await waitFor(async () => { const l = (await LogDB.getLogs()).find(x => x.contestName === "OHF"); return l && (await LogDB.getQsosForLog(l.id)).length > 0; }, 5000);
    const ohfLogRec = (await LogDB.getLogs()).find(x => x.contestName === "OHF");
    const logged = ohfLogRec ? await LogDB.getQsosForLog(ohfLogRec.id) : [];
    check("the QSO is in QRPlog's OHF log", logged.length === 1 && logged[0].call === "NT7S" && logged[0].mode === "OHF500" && logged[0].rstReceived === "599" &&
      logged[0].frequencyHz === 14106150, JSON.stringify(logged[0] || null));
    check("and in the session ADIF, upstream's format", /<CALL:4>NT7S .*<MODE:4>DATA <SUBMODE:6>OHF500 .*<SIG_INFO:7>US-1234 /.test(OhfPage.qsoAdif[0] || ""), OhfPage.qsoAdif[0]);
    check("nobody left to work", $("ohfQsoActive").textContent === "—");
    await fetch("/inject/aprs");
    const tnc2 = "NT7S>APOHF1,TCPIP*:!4500.00N/12200.00W-wifilt test";
    await waitFor(() => chatText().includes(tnc2), 30000);
    check("an APRS datagram shows as a TNC2 line", chatText().includes(tnc2), chatText().slice(-200));

    // ---- 6. diagnostics: TEST BURST, REPORT, RX WAV ----
    const prepBefore = (await (await fetch("/fixture/prepares")).json()).length;
    const decodedBefore = (await station()).decoded;
    await OhfPage.testBurst();
    const preps = await (await fetch("/fixture/prepares")).json();
    const tb = preps.slice(prepBefore)[0];
    check("TEST BURST is one 10 s transmission", tb && Math.abs(tb.samples - 480000) < 48000 * 1.2, JSON.stringify(tb || null));
    check("its peak sits at the calibrated level, not above", tb && tb.peak > 0 && tb.peak <= 32767 * 0.5 + 2, tb && String(tb.peak));
    await waitFor(async () => (await station()).decoded > decodedBefore, 15000);
    check("the looped calibration bursts decode at the other end (real G4 bursts)", (await station()).decoded > decodedBefore + 2,
      String((await station()).decoded - decodedBefore));
    const rep = OhfPage.buildReport();
    check("REPORT carries settings, status, bursts and the event log",
      rep.settings && rep.settings.v === 1 && rep.status && rep.status.state === "IDLE" && rep.bursts.length > 3 &&
      rep.bursts.some(b => b.payloadOk && b.call === "NT7S" && Number.isFinite(b.snrDb)) && rep.events.length > 3 && rep.station.call === "OK1HRA",
      JSON.stringify({b: rep.bursts.length, e: rep.events.length, s: rep.status && rep.status.state}));
    const ring = OhfPage.rxRing.take();
    // TX time is a gap there (as in upstream's capture), so less than 30 s may be in it.
    check("RX WAV keeps up to the last 30 s at the stream's rate", ring && ring.length > 5 * 8000 && OhfPage.rxRing.buf.length === 30 * 8000 &&
      OhfPage.rxRing.rate === 8000 && ring.some(v => Math.abs(v) > 0.05), ring && String(ring.length));

    // ---- 7. settings ----
    $("ohfWidthPill").click();
    check("the width pill switches to 500 Hz", $("ohfWidthPill").textContent === "500 Hz" && OhfPage.engine().narrowOnly && OhfPage.engine().narrowLocked);
    const stored = JSON.parse(localStorage.getItem("wifilt.data.ohf-settings"));
    check("settings persisted under their key", stored && stored.v === 1 && stored.narrowOnly === true, JSON.stringify(stored));
    await waitFor(async () => (await (await fetch("/fixture/profile-posts")).json()).some(d => d.ohf && d.ohf.narrowOnly === true), 6000);
    const posts = await (await fetch("/fixture/profile-posts")).json();
    check("and went to the station as the half 'ohf'", posts.some(d => d.ohf && d.ohf.narrowOnly === true && d.ohf.qsoExch === "5NN TEST"),
      JSON.stringify(posts.slice(-1)));
    const rect = $("ohfScope").getBoundingClientRect();
    const xOf = hz => rect.left + rect.width * (hz - 200) / 2800;
    $("ohfScope").dispatchEvent(new MouseEvent("click", {clientX: xOf(2250), clientY: rect.top + 10, bubbles: true}));
    check("clicking a slot picks the narrow carrier", OhfPage.settings().slotHz === 2250 && $("ohfSlot").value === "2250", String(OhfPage.settings().slotHz));
    $("ohfWidthPill").click();
    check("and back to 2.8 kHz", !OhfPage.engine().narrowOnly);

    // ---- 8. dial menu: open-hf-2800 bandplan presets ----
    $("trxFrequency").click();
    const menu = $("frequencyMenu");
    check("the dial menu opens with the profile suggested for OK1HRA (IARU R1)", !menu.hidden &&
      /iaru-r1/.test(menu.querySelector("header").textContent) && menu.querySelector("[data-bandplan]").value === "",
      menu.querySelector("header").textContent);
    // upstream v0.5.4: 20 m wide calls on the global 14.145 (14.105 was R1's until then)
    const p20 = menu.querySelector('[data-frequency="14145000"]');
    check("20m Wide is 14.145, not current on the 14.105 dial", p20 && !p20.classList.contains("current") && /20m Wide/.test(p20.textContent) &&
      !menu.querySelector('[data-frequency="14105000"]') && !menu.querySelector(".frequency-preset.current"), p20 && p20.outerHTML);
    // upstream v0.6.0-beta.3: 500 Hz + OHFD calling apart from the wide ones (30 m 10.133 -> 10.145, 40 m wide 7.055 -> 7.058)
    check("and the R1 list has the 30 m 500 Hz + OHFD channel", Boolean(menu.querySelector('[data-frequency="10145000"][data-narrow="1"]')) &&
      !menu.querySelector('[data-frequency="10133000"]'));
    check("and 40m Wide on 7.058", /40m Wide/.test((menu.querySelector('[data-frequency="7058000"]') || {}).textContent || "") &&
      !menu.querySelector('[data-frequency="7055000"]'));
    menu.querySelector('[data-frequency="14085000"]').click();
    // upstream v0.6.0-beta.4 (#97): 500 Hz before the QSY
    check("a N preset turns 500 Hz on before the QSY", OhfPage.settings().narrowOnly);
    await waitFor(async () => (await (await fetch("/fixture/cmds")).json()).some(c => c.type === "setFrequency" && c.frequency === "14085000"), 3000);
    check("a N preset tunes the TRX and turns 500 Hz on", (await (await fetch("/fixture/cmds")).json()).some(c => c.type === "setFrequency" && c.frequency === "14085000") &&
      OhfPage.settings().narrowOnly && menu.hidden);
    // upstream v0.6.0-beta.3 (#93): in 500 Hz BUSY leaves OHFD's sub-band out (the worker reports it)
    await waitFor(() => JSON.stringify(OhfPage.state.rxStats.busyExclude) === "[2480,2720]", 5000);
    check("500 Hz: BUSY leaves the OHFD band 2480-2720 Hz out", JSON.stringify(OhfPage.state.rxStats.busyExclude) === "[2480,2720]",
      JSON.stringify(OhfPage.state.rxStats.busyExclude));
    $("trxFrequency").click();
    const pick = menu.querySelector("[data-bandplan]");
    pick.value = "us-fcc"; pick.dispatchEvent(new Event("change", {bubbles: true}));
    check("choosing a profile shows its presets and is saved", OhfPage.settings().bandplan === "us-fcc" && Boolean(menu.querySelector('[data-frequency="14145000"]')) &&
      Boolean(menu.querySelector('[data-frequency="7088000"]')) && !menu.querySelector('[data-frequency="7058000"]'), OhfPage.settings().bandplan);
    menu.querySelector('[data-frequency="14145000"]').click();
    check("a wide preset keeps 500 Hz until the radio took the QSY", OhfPage.settings().narrowOnly);
    await waitFor(() => !OhfPage.settings().narrowOnly, 3000);
    check("a wide preset turns 500 Hz off again", !OhfPage.settings().narrowOnly &&
      (await (await fetch("/fixture/cmds")).json()).some(c => c.type === "setFrequency" && c.frequency === "14145000"));
    await waitFor(() => OhfPage.state.rxStats.busyExclude === null, 5000);
    check("2.8 kHz: BUSY watches the whole passband again", OhfPage.state.rxStats.busyExclude === null, JSON.stringify(OhfPage.state.rxStats.busyExclude));
    $("trxFrequency").click();
    pick.value = ""; menu.querySelector("[data-bandplan]").value = "";
    menu.querySelector("[data-bandplan]").dispatchEvent(new Event("change", {bubbles: true}));
    check("Auto goes back to the callsign's profile", OhfPage.settings().bandplan === "" && /iaru-r1/.test(menu.querySelector("header").textContent));
    $("trxFrequency").click();
    check("14.105 wide is clean under IARU R1: no bandplan warning", !$("trxFrequency").classList.contains("off-dial"), $("trxFrequency").title);

    check("nothing on the way threw", bootErrors.length === 0, bootErrors.join(" | "));
  } catch (error) {
    check("the test script ran to the end", false, String(error && error.stack || error));
  }
  await fetch("/result", {method: "POST", body: JSON.stringify({checks})});
})();
`;

const SERVE_ONLY = process.env.OHF_SMOKE_SERVE === "1";
server.listen(SERVE_ONLY ? Number(process.env.OHF_SMOKE_PORT || 8790) : 0, "127.0.0.1", () => {
  const port = server.address().port;
  if (SERVE_ONLY) {   // just the fixture radio + NT7S, for a look or a screenshot
    console.log(`fixture at http://127.0.0.1:${port}/ohf.html?audioPort=${port}  (/inject/cq, /inject/qso, /inject/aprs, /inject/beacon, /inject/connect, /inject/file, /inject/disconnect)`);
    clearTimeout(timer);
    return;
  }
  chrome = spawn("google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--window-size=1280,1000", "--autoplay-policy=no-user-gesture-required",
    ...(process.env.OHF_SMOKE_DEBUG ? ["--enable-logging=stderr", "--v=0"] : []),
    `http://127.0.0.1:${port}/ohf.html?audioPort=${port}`,
  ], {stdio: ["ignore", "ignore", "pipe"]});
  let chromeErrors = "";
  chrome.stderr.on("data", chunk => {
    chromeErrors += chunk;
    if (process.env.OHF_SMOKE_DEBUG) for (const line of String(chunk).split("\n")) if (/CONSOLE|Uncaught/.test(line)) console.log(line.slice(0, 300));
  });
  chrome.on("error", error => finish({checks: [["chrome started", false, error.message]]}));
  chrome.on("close", code => { if (!finished) finish({checks: [["chrome stayed up", false, `exit ${code} ${chromeErrors.slice(-400)}`]]}); });
  timer = setTimeout(() => finish({checks: [["the page reported within the timeout", false, "no /result was posted"]]}), 300000);
});

process.on("SIGINT", () => finish({checks: [["interrupted", false, "SIGINT"]]}));
process.on("SIGTERM", () => finish({checks: [["interrupted", false, "SIGTERM"]]}));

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
    if (SERVE_ONLY) return content;
    return Buffer.from(`${text.replace("<head>", `<head>\n<script>${ERROR_COLLECTOR}</script>`)}\n<script>${PAGE_SCRIPT}</script>\n`);
  }
  return content;
};
