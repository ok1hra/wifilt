#!/usr/bin/env node
// ohf-two-station-live.js -- OHF over real RF between two real radios.
//
// Two native wifilt instances, each on its own radio (--bind-ip, see
// live-rf docs in SOFTWARE.md), two headless /ohf.html pages. The script:
//   1. tunes both radios (USB-D, FIL1, the dial below; IC-7610: DATA1 MOD ->
//      LAN, put back at the end),
//   2. sends one datagram on every gear A -> B and B -> A and reads what the
//      receiving page measured (SNR, EVM, CFO, decoded or not),
//   3. connects A -> B on 2.8 kHz, sends a file both ways and a chat line,
//      records the gears the link used and the throughput,
//   4. the same on 500 Hz (N gears); each link also has two files in a queue and
//      a line of text right before DISCONNECT,
//   5. --only both: a file each way at the same time.
// Nothing here changes RF power: the pages' own setting is empty, so the
// radios keep what the operator set.
//
//   PUPPETEER_CORE=/path/to/puppeteer-core node tools/ohf-two-station-live.js \
//     [--a http://127.0.0.11:8301] [--b http://127.0.0.12:8302] [--dial 14105000] [--only dgram,link,narrow]
//
// More: --files fwd,rev (which link files to send), --file-timeout s, --wide G4,G5
// --narrow ... --dirs AB,BA --repeat n. --capture N keeps the decoder's RX audio
// (20 s WAV + burst JSON) around up to N header-only bursts per side, and
// --capture-after-tx N after each of a side's own transmissions; a link also
// writes ptt-<label>.log, both radios' PTT every 100 ms (/state lags ~1 s, so
// match decodes to transmissions by seq number, not by these times).
//
// Live transmitting: only with the operator's go-ahead, into dummy loads.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const A = {name: "A", base: opt("--a", "http://127.0.0.11:8301")};
const B = {name: "B", base: opt("--b", "http://127.0.0.12:8302")};
const DIAL = Number(opt("--dial", "14105000"));
const ONLY = (opt("--only", "dgramwide,dgramnarrow,link,narrow")).split(",");
const OUT = opt("--out", path.join(os.tmpdir(), "ohf-live-" + Date.now()));
const WIDE = (opt("--wide", "G1,G2,G3,G4,G5,G6,G7")).split(","), NARROW = (opt("--narrow", "G0,N0,N1,N1H,N2,N2H,N3,N4,N5")).split(",");
const DIRS = (opt("--dirs", "AB,BA")).split(","), REPEAT = Number(opt("--repeat", "1"));
const FILES = (opt("--files", "fwd,rev")).split(","), FILE_TIMEOUT = Number(opt("--file-timeout", "600")) * 1000;
const CAPTURE = Number(opt("--capture", "0")), CAPTURE_AFTER_TX = Number(opt("--capture-after-tx", "0"));   // keep the RX audio of up to N header-only bursts per side
const YIELDS = opt("--yields", "1.8,2.8").split(",").map(Number);
fs.mkdirSync(OUT, {recursive: true});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => { const s = `[${new Date().toISOString().slice(11, 19)}] ` + a.join(" "); console.log(s); fs.appendFileSync(path.join(OUT, "run.log"), s + "\n"); };
const results = {dial: DIAL, dgram: [], links: []};

async function cmd(st, body) {
  const r = await fetch(st.base + "/cmd?radio=lan", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  return r.json().catch(() => ({}));
}
async function civRead(st, hex) {
  const a = await cmd(st, {type: "civ.read", data: hex});
  for (let i = 0; i < 20; i++) {
    await sleep(150);
    const r = await (await fetch(st.base + "/civread")).json().catch(() => null);
    if (r && r.seq !== a.seq) return r;
  }
  return null;
}
async function radioState(st) { return (await fetch(st.base + "/state?radio=lan")).json(); }

let browser = null;
const pages = [];
async function cleanup(why) {
  log("cleanup:", why);
  for (const st of [A, B]) {
    try { if (st.page) await st.page.evaluate(() => { try { const e = OhfPage.engine(); if (e && e.state !== "IDLE") e.abort && e.abort(); } catch (_e) {} }); } catch (_e) {}
  }
  try { if (browser) { const p = browser.process(); await browser.close().catch(() => {}); if (p) try { p.kill("SIGKILL"); } catch (_e) {} } } catch (_e) {}
  for (const st of [A, B]) if (st.restore) for (const hex of st.restore) { try { await cmd(st, {type: "civ.raw", data: hex}); log(st.name, "restored", hex); } catch (_e) {} }
}
process.on("SIGINT", () => cleanup("SIGINT").then(() => process.exit(130)));
process.on("SIGTERM", () => cleanup("SIGTERM").then(() => process.exit(143)));

async function prepRadio(st) {
  const s = await radioState(st);
  st.model = s.radioName || "";
  st.before = {frequency: s.frequency, mode: s.mode};
  log(st.name, "radio", st.model, "at", s.frequency, s.mode, "connected", s.connected);
  if (!s.connected) throw new Error(st.name + ": radio not connected");
  st.restore = [];
  if (/7610/.test(st.model)) {
    const r = await civRead(st, "1A050092");
    const cur = r && r.reply ? String(r.reply).replace(/\s/g, "").slice(-2) : null;
    log(st.name, "DATA1 MOD was", cur);
    if (cur && cur.toUpperCase() !== "05") { await cmd(st, {type: "civ.raw", data: "1A05009205"}); st.restore.push("1A050092" + cur); }
  }
  await cmd(st, {type: "setFrequency", frequency: String(DIAL)});
  await cmd(st, {type: "civ.raw", data: "2600010101"});   // selected VFO: USB, DATA on, FIL1
  await sleep(1500);
  const t = await radioState(st);
  log(st.name, "tuned", t.frequency, t.mode);
}

async function openPage(st, call) {
  const page = await browser.newPage();
  st.page = page; pages.push(page);
  page.on("dialog", d => d.dismiss());
  page.on("pageerror", e => log(st.name, "pageerror", e.message));
  page.on("console", m => { if (m.type() === "error") log(st.name, "console", m.text().slice(0, 200)); });
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem("wifilt.data.ohf-settings", JSON.stringify(Object.assign(JSON.parse(localStorage.getItem("wifilt.data.ohf-settings") || "{}"),
      {beaconMin: 0, narrowOnly: false, maxGear: "G7", accept: true, monitor: true}))); } catch (_e) {}
  });
  await page.goto(st.base + "/ohf.html", {waitUntil: "domcontentloaded", timeout: 60000});
  await waitFor(page, () => window.OhfPage && OhfPage.engine() && document.getElementById("ohfMyCall").textContent.length > 2, 30000, st.name + " engine");
  // the engine's trace with milliseconds, into trace.log
  await page.exposeFunction("liveTrace", (t, m) => fs.appendFileSync(path.join(OUT, "trace.log"), `${new Date(t).toISOString().slice(11, 23)} ${st.name} ${m}\n`));
  await page.evaluate(() => { const e = OhfPage.engine(), was = e.on.trace; e.on.trace = m => { window.liveTrace(Date.now(), m); if (was) was(m); }; });
  const me = await page.evaluate(() => document.getElementById("ohfMyCall").textContent);
  log(st.name, "page up as", me, "(wanted", call + ")");
}

async function waitFor(page, fn, ms, what, arg) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await page.evaluate(fn, arg)) return true; } catch (_e) {}
    await sleep(400);
  }
  log("timeout:", what);
  return false;
}
// how long the page takes to answer a trivial evaluate (main-thread health)
async function pageLag(st) { const t = Date.now(); try { await st.page.evaluate(() => 1); return Date.now() - t; } catch (_e) { return -1; } }
const report = st => st.page.evaluate(() => OhfPage.buildReport());
const engineState = st => st.page.evaluate(() => OhfPage.engine().state);
const txBusy = async st => (await st.page.evaluate(() => { const e = OhfPage.engine(); return !!(e && (e.activeTxItem || e.pendingDgrams.length)); })) || !!(await radioState(st)).tx;

async function setNarrow(st, on) {
  const cur = await st.page.evaluate(() => OhfPage.settings().narrowOnly);
  if (cur !== on) { await st.page.evaluate(() => document.getElementById("ohfWidthPill").click()); await sleep(800); }
  log(st.name, "500 Hz only", await st.page.evaluate(() => OhfPage.settings().narrowOnly));
}

// ---- 2. one datagram per gear ------------------------------------------------
async function dgramSweep(tx, rx, gears, narrow) {
  const rxCall = await rx.page.evaluate(() => document.getElementById("ohfMyCall").textContent);
  for (const g of [].concat(...Array(REPEAT).fill(gears))) {
    const before = (await report(rx)).bursts.length;
    const text = `OHF ${g} test ${tx.name}->${rx.name} ${new Date().toISOString().slice(11, 19)} ` + "the quick brown fox jumps over the lazy dog ".repeat(g >= "G4" && !narrow ? 4 : 1);
    const t0 = Date.now();
    const meter = [];   // the sender's own radio while it transmits: PTT, Po, ALC
    const mt = setInterval(async () => { try { const s = await radioState(tx); if (s.tx) meter.push([s.powerMeterRaw, s.alcRaw]); } catch (_e) {} }, 300);
    await tx.page.evaluate((call, text, g, narrow) => {
      const e = OhfPage.engine();
      e.sendDatagram(call, new TextEncoder().encode(text), {gearId: g, streamId: 0, carrierHz: narrow ? 1500 : undefined});
    }, rxCall, text, g, narrow);
    let got = null;
    const end = Date.now() + 45000;
    while (Date.now() < end && !got) {
      await sleep(700);
      const bursts = (await report(rx)).bursts.slice(before);
      got = bursts.find(b => b.gear === g && !b.beacon) || null;
      if (got && !got.payloadOk) { await sleep(3000); const again = (await report(rx)).bursts.slice(before).filter(b => b.gear === g); got = again.find(b => b.payloadOk) || again[again.length - 1]; }
    }
    clearInterval(mt);
    const chatOk = await rx.page.evaluate(t => document.getElementById("ohfChatLog").textContent.includes(t.slice(0, 30)), text);
    const row = {dir: `${tx.name}->${rx.name}`, gear: g, bytes: text.length, decoded: !!(got && got.payloadOk), inChat: chatOk,
      snrDb: got && got.snrDb, evmDb: got && got.evmDb, cfoHz: got && got.cfoHz, delaySpreadMs: got && got.delaySpreadMs,
      modulation: got && got.modulation, headerOk: got && got.headerOk, decodeMs: got && got.decodeMs, secs: ((Date.now() - t0) / 1000).toFixed(1)};
    results.dgram.push(row);
    row.rxPageMs = await pageLag(rx); row.txPageMs = await pageLag(tx);
    row.txPoMax = meter.length ? Math.max(...meter.map(m => m[0])) : null; row.txAlcMax = meter.length ? Math.max(...meter.map(m => m[1])) : null; row.txSamples = meter.length;
    log("DGRAM", row.dir, g, row.decoded ? "OK" : "LOST", `SNR ${row.snrDb} EVM ${row.evmDb} CFO ${row.cfoHz} ${row.modulation || ""} decode ${row.decodeMs} ms, page lag rx ${row.rxPageMs} tx ${row.txPageMs} ms, TX Po ${row.txPoMax} ALC ${row.txAlcMax} (${row.txSamples})`, row.inChat ? "chat" : "");
    // let the sender's transmitter finish and the channel clear
    const end2 = Date.now() + 20000; while (Date.now() < end2 && await txBusy(tx)) await sleep(500);
    await sleep(2500);
  }
}

// ---- 3./4. a link with a file each way --------------------------------------
// The decoder's own input around bad bursts: 1.5 s after a header-only decode
// (and after the first few good ones, to compare), the last 20 s of the page's
// RX ring as Int16, with the burst summary that went with it.
async function installCapture(st) {
  await st.page.evaluate((max, afterTx) => {
    window.__cap = [];
    const snap = (extra) => {
      const all = OhfPage.rxRing.take(), rate = OhfPage.rxRing.rate;
      if (!all) return;
      const tail = all.subarray(Math.max(0, all.length - 20 * rate));
      const i16 = new Int16Array(tail.length);
      for (let i = 0; i < tail.length; i++) i16[i] = Math.max(-32768, Math.min(32767, Math.round(tail[i] * 32767)));
      let bin = ""; const u8 = new Uint8Array(i16.buffer);
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      window.__cap.push(Object.assign({rate, at: new Date().toISOString(), pcm: btoa(bin)}, extra));
    };
    // after each own transmission: what came back in the next 6 s, and whether the detector saw it
    let wasTx = false, txEnds = 0;
    if (afterTx) setInterval(() => {
      const tx = !!OhfPage.state.radio.tx;
      if (wasTx && !tx && txEnds++ < afterTx) {
        const b0 = OhfPage.state.rxStats.bursts, endAt = new Date().toISOString();
        setTimeout(() => snap({bad: false, afterTx: true, txEndAt: endAt, detected: OhfPage.state.rxStats.bursts - b0,
          burst: OhfPage.buildReport().bursts.slice(-1)[0]}), 6000);
      }
      wasTx = tx;
    }, 50);
    let h = OhfPage.state.rxStats.headers, p = OhfPage.state.rxStats.payloads, good = 0;
    setInterval(() => {
      const r = OhfPage.state.rxStats;
      if (r.headers === h && r.payloads === p) return;
      const bad = r.headers - h > r.payloads - p;
      h = r.headers; p = r.payloads;
      if (!(bad ? window.__cap.filter(c => c.bad).length < max : good++ < 3)) return;
      const burst = OhfPage.buildReport().bursts.slice(-1)[0];
      setTimeout(() => snap({bad, burst}), 1500);
    }, 100);
  }, CAPTURE, CAPTURE_AFTER_TX);
}
async function saveCapture(st, label) {
  const caps = await st.page.evaluate(() => window.__cap || []);
  caps.forEach((c, i) => {
    const pcm = Buffer.from(c.pcm, "base64"), hdr = Buffer.alloc(44);
    hdr.write("RIFF", 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write("WAVEfmt ", 8); hdr.writeUInt32LE(16, 16);
    hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(c.rate, 24); hdr.writeUInt32LE(c.rate * 2, 28);
    hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34); hdr.write("data", 36); hdr.writeUInt32LE(pcm.length, 40);
    const name = `cap-${label}-${st.name}-${String(i).padStart(2, "0")}-${c.afterTx ? "aftertx" : c.bad ? "bad" : "good"}`;
    fs.writeFileSync(path.join(OUT, name + ".wav"), Buffer.concat([hdr, pcm]));
    fs.writeFileSync(path.join(OUT, name + ".json"), JSON.stringify({at: c.at, burst: c.burst, txEndAt: c.txEndAt, detected: c.detected}, null, 1));
  });
  log("CAPTURE", label, st.name, caps.length, "clips");
}

const fileArrived = n => [...document.querySelectorAll("#ohfChatLog > *")].some(l => l.textContent.includes(n) && /SHA-256 OK/.test(l.textContent));
const chooseAndSend = async (src, name, bytes) => {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, crypto.randomBytes(bytes));
  await (await src.page.$("#ohfFileInput")).uploadFile(file);
  await src.page.evaluate(() => { document.getElementById("ohfFileInput").dispatchEvent(new Event("change", {bubbles: true})); document.getElementById("ohfFileSend").click(); });
};

async function linkTest(a, b, label, fileBytes) {
  const bCall = await b.page.evaluate(() => document.getElementById("ohfMyCall").textContent);
  const res = {label, from: a.name, to: b.name};
  // as typed: the input event lets the page re-render, which is what enables CONNECT
  await a.page.evaluate(c => { const p = document.getElementById("ohfPeer"); p.value = c; p.dispatchEvent(new Event("input", {bubbles: true}));
    const g = document.getElementById("ohfConnectGear"); g.value = "auto"; g.dispatchEvent(new Event("change", {bubbles: true})); }, bCall);
  await sleep(1500);
  const t0 = Date.now();
  await a.page.evaluate(() => document.getElementById("ohfConnect").click());
  const up = await waitFor(a.page, () => OhfPage.engine().state === "CONNECTED", 90000, label + " connect");
  res.connected = up; res.connectSecs = ((Date.now() - t0) / 1000).toFixed(1);
  log("LINK", label, up ? "CONNECTED" : "no link", res.connectSecs + " s");
  if (!up) { results.links.push(res); await a.page.evaluate(() => { const e = OhfPage.engine(); if (e.state !== "IDLE") e.abort ? e.abort() : null; }); await sleep(5000); return; }

  // PTT of both radios every 100 ms: overlapping transmissions (a collision
  // neither side can hear) show up here and nowhere else
  const pttLast = {A: null, B: null}, pttFile = path.join(OUT, `ptt-${label}.log`);
  const pttTimer = setInterval(async () => {
    for (const st of [a, b]) {
      try {
        const on = !!(await radioState(st)).tx;
        if (on !== pttLast[st.name]) { pttLast[st.name] = on; fs.appendFileSync(pttFile, `${new Date().toISOString().slice(11, 23)} ${st.name} ${on ? "TX" : "rx"}\n`); }
      } catch (_e) {}
    }
  }, 100);
  if (CAPTURE || CAPTURE_AFTER_TX) for (const st of [a, b]) await installCapture(st);
  const gearsSeen = {A: new Set(), B: new Set()};
  const sampler = setInterval(async () => {
    try { gearsSeen.A.add(await a.page.evaluate(() => OhfPage.engine().acm.currentGear.gearId)); gearsSeen.B.add(await b.page.evaluate(() => OhfPage.engine().acm.currentGear.gearId)); } catch (_e) {}
  }, 1000);

  for (const [src, dst, dir] of [[a, b, "fwd"], [b, a, "rev"]].filter(x => FILES.includes(x[2]))) {
    const name = `ohf-live-${label}-${dir}.bin`;
    const file = path.join(OUT, name);
    fs.writeFileSync(file, crypto.randomBytes(fileBytes));
    const input = await src.page.$("#ohfFileInput");
    await input.uploadFile(file);
    await src.page.evaluate(() => document.getElementById("ohfFileInput").dispatchEvent(new Event("change", {bubbles: true})));
    await sleep(300);
    const t1 = Date.now();
    await src.page.evaluate(() => document.getElementById("ohfFileSend").click());
    const ok = await waitFor(dst.page, fileArrived, FILE_TIMEOUT, label + " file " + dir, name);
    const secs = (Date.now() - t1) / 1000;
    res[dir] = {bytes: fileBytes, ok, secs: secs.toFixed(1), bps: ok ? Math.round(fileBytes * 8 / secs) : 0,
      gear: await src.page.evaluate(() => OhfPage.engine().acm.currentGear.gearId)};
    log("FILE", label, dir, ok ? "OK" : "FAILED", `${fileBytes} B in ${secs.toFixed(1)} s = ${res[dir].bps} b/s, gear now ${res[dir].gear}`);
  }
  // chat over the link, both ways
  for (const [src, dst, who] of [[a, b, "A"], [b, a, "B"]]) {
    const line = `link chat from ${src.name} ${Date.now() % 100000}`;
    await src.page.evaluate((peer, line) => { document.getElementById("ohfChatTo").value = peer; document.getElementById("ohfChatText").value = line; document.getElementById("ohfChatSend").click(); },
      await dst.page.evaluate(() => document.getElementById("ohfMyCall").textContent), line);
    res["chat" + who] = await waitFor(dst.page, l => document.getElementById("ohfChatLog").textContent.includes(l), 60000, "chat " + who, line);
    log("CHAT", label, who, res["chat" + who] ? "OK" : "LOST");
  }
  // two files, the second given while the first is on its way: it waits behind it
  {
    const names = [1, 2].map(i => `ohf-live-${label}-queue${i}.bin`), t1 = Date.now();
    await chooseAndSend(a, names[0], Math.round(fileBytes / 3));
    await sleep(1500);
    await chooseAndSend(a, names[1], Math.round(fileBytes / 4));
    await sleep(500);
    const shown = await a.page.evaluate(() => document.getElementById("ohfFileTx").textContent);
    const ok = [];
    for (const n of names) ok.push(await waitFor(b.page, fileArrived, FILE_TIMEOUT, label + " queued " + n, n));
    res.queue = {ok, shown, secs: ((Date.now() - t1) / 1000).toFixed(1)};
    log("QUEUE", label, ok.every(Boolean) ? "OK" : "FAILED", res.queue.secs + " s,", JSON.stringify(shown));
    await waitFor(a.page, () => OhfPage.engine().isTxIdle(), 60000, label + " last ACK");
  }
  clearInterval(sampler); clearInterval(pttTimer);
  if (CAPTURE || CAPTURE_AFTER_TX) for (const st of [a, b]) await saveCapture(st, label);
  res.gearsA = [...gearsSeen.A]; res.gearsB = [...gearsSeen.B];
  const st = await a.page.evaluate(() => OhfPage.engine().getStatus());
  res.statusA = st;
  // a line and DISCONNECT right behind it: the line must still arrive
  const last = `last words ${Date.now() % 100000}`;
  await a.page.evaluate((peer, line) => { document.getElementById("ohfChatTo").value = peer; document.getElementById("ohfChatText").value = line;
    document.getElementById("ohfChatSend").click(); document.getElementById("ohfDisconnect").click(); }, bCall, last);
  res.disconnected = await waitFor(a.page, () => OhfPage.engine().state === "IDLE", 60000, label + " disconnect");
  res.lastWords = await waitFor(b.page, l => document.getElementById("ohfChatLog").textContent.includes(l), 5000, label + " text before DISCONNECT", last);
  res.peerIdle = await waitFor(b.page, () => OhfPage.engine().state === "IDLE", 30000, label + " peer idle");
  log("FLUSH", label, res.lastWords ? "OK" : "LOST", "peer", res.peerIdle ? "IDLE" : "still up");
  log("LINK", label, "gears A", res.gearsA.join(","), "B", res.gearsB.join(","), res.disconnected ? "disconnected" : "still up");
  results.links.push(res);
  await sleep(4000);
}

// ---- 5. a file each way at the same time: who gives way to whom --------------
// --yields 1.8,2.8: once with each postSackYieldSec
async function bothWays(a, b, bytes) {
  const bCall = await b.page.evaluate(() => document.getElementById("ohfMyCall").textContent);
  await a.page.evaluate(c => OhfPage.engine().connect(c), bCall);
  if (!await waitFor(a.page, () => OhfPage.engine().state === "CONNECTED", 90000, "both connect")) return;
  await waitFor(b.page, () => OhfPage.engine().state === "CONNECTED", 5000, "both connect B");
  results.both = [];
  for (const [i, y] of YIELDS.entries()) {
    for (const st of [a, b]) await st.page.evaluate(y => { OhfPage.engine().backend.postSackYieldSec = () => y; }, y);
    const mark = fs.existsSync(path.join(OUT, "trace.log")) ? fs.readFileSync(path.join(OUT, "trace.log"), "utf8").length : 0, t = Date.now(), n = d => `ohf-live-both${i}-${d}.bin`;
    await Promise.all([chooseAndSend(a, n("ab"), bytes), chooseAndSend(b, n("ba"), bytes)]);
    const ok = await Promise.all([waitFor(b.page, fileArrived, FILE_TIMEOUT, n("ab"), n("ab")), waitFor(a.page, fileArrived, FILE_TIMEOUT, n("ba"), n("ba"))]);
    const secs = (Date.now() - t) / 1000;
    for (const st of [a, b]) await waitFor(st.page, () => OhfPage.engine().isTxIdle(), 60000, "both last ACK");
    const tr = fs.readFileSync(path.join(OUT, "trace.log"), "utf8").slice(mark), count = re => (tr.match(re) || []).length;
    const r = {yieldSec: y, ok, secs, bursts: count(/\[TX\] DATA/g), repeats: count(/\[TX\] DATA\S* .*rv=[1-3]/g)};
    results.both.push(r);
    log("BOTH", `yield ${y} s`, ok.every(Boolean) ? "OK" : "FAILED", `2 x ${bytes} B in ${secs.toFixed(1)} s, ${r.bursts} data bursts, ${r.repeats} repeats`);
  }
  await a.page.evaluate(() => OhfPage.engine().disconnect());
  await waitFor(a.page, () => OhfPage.engine().state === "IDLE", 60000, "both disconnect");
  await sleep(4000);
}

(async () => {
  try {
    await prepRadio(A); await prepRadio(B);
    browser = await puppeteer.launch({executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, protocolTimeout: 60000,
      args: ["--no-sandbox", "--lang=en-US", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"]});
    await openPage(A, "A"); await openPage(B, "B");
    log("waiting for both receivers to run");
    await sleep(8000);
    await setNarrow(A, false); await setNarrow(B, false);   // a station profile may have kept 500 Hz only
    if (ONLY.includes("dgramwide")) {
      if (DIRS.includes("AB")) await dgramSweep(A, B, WIDE, false);
      if (DIRS.includes("BA")) await dgramSweep(B, A, WIDE, false);
    }
    if (ONLY.includes("dgramnarrow")) {
      await setNarrow(A, true); await setNarrow(B, true);
      if (DIRS.includes("AB")) await dgramSweep(A, B, NARROW, true);
      if (DIRS.includes("BA")) await dgramSweep(B, A, NARROW, true);
      await setNarrow(A, false); await setNarrow(B, false);
    }
    if (ONLY.includes("link")) await linkTest(A, B, "wide", 12000);
    if (ONLY.includes("both")) await bothWays(A, B, 6000);
    if (ONLY.includes("narrow")) {
      await setNarrow(A, true); await setNarrow(B, true);
      await linkTest(A, B, "narrow", 1500);
      await setNarrow(A, false); await setNarrow(B, false);
    }
    for (const st of [A, B]) fs.writeFileSync(path.join(OUT, `report-${st.name}.json`), JSON.stringify(await report(st), null, 1));
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
    log("results in", OUT);
  } catch (e) {
    log("ERROR", e.stack || e.message);
    process.exitCode = 1;
  } finally {
    await cleanup("end");
  }
})();
