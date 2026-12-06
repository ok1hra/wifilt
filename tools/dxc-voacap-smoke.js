#!/usr/bin/env node
"use strict";

// The DX cluster's VOACAP palette (data/voacap.js) driven in a real browser.
//
// dxc.html is served byte-identical to production (only the cluster's port is
// pointed at this fixture, as dxc-map-feed-smoke.js does); /dxcinfo and the
// /voacap/* endpoints are faked here, the day answering 202 once before its
// 200 like the native worker does. Two passes:
//   1. /dxcinfo says "voacap": the icon after each call, the palette it opens
//      (the wheel, the spot's band, the mode taken from the spot, SP/LP and the
//      size remembered, dragging), and that it never blocks the table;
//   2. /dxcinfo says nothing (the box): no icon, voacap.js never asked for.
//
//   node tools/dxc-voacap-smoke.js

const http = require("http"), fs = require("fs"), path = require("path");
const crypto = require("crypto");
const {spawn} = require("child_process");

const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

let finished = false, chrome = null, timer = null, port = 0, pass = 1;
const allChecks = [];
let dayAsks = [], dayServed = {}, voacapJsAsks = 0, statusAsks = 0, voaOff = false;

// ── Fake cluster over WebSocket ──────────────────────────────────────────────

let wsConns = [];
function wsEncode(text) {
  const payload = Buffer.from(text, "utf8");
  const head = payload.length < 126 ? Buffer.from([0x81, payload.length])
    : Buffer.from([0x81, 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
  return Buffer.concat([head, payload]);
}
function clusterPush(text) {
  for (const socket of wsConns) { try { socket.write(wsEncode(text)); } catch (_) {} }
}

// ── The fake VOACAP ──────────────────────────────────────────────────────────

const BANDS = ["160m", "80m", "60m", "40m", "30m", "20m", "17m", "15m", "12m", "10m"];
function fakeDay(mode) {
  const rel = [], snr = [];
  for (let i = 0; i < 10; i++) {
    rel.push([]); snr.push([]);
    for (let h = 0; h < 24; h++) {
      rel[i].push(i === 0 && h === 0 ? null : (i * 11 + h * 7 + (mode === "ssb" ? 13 : 0)) % 101);
      snr[i].push(h - 10);
    }
  }
  return {rel, snr, muf: Array.from({length: 24}, (_, h) => 10 + h / 2), month: "2026-12", ssn: 80.9};
}

// ── Fixture ──────────────────────────────────────────────────────────────────

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://fixture");
  const json = (body, code) => {
    response.writeHead(code || 200, {"Content-Type": "application/json"});
    response.end(JSON.stringify(body));
  };
  if (url.pathname === "/result" && request.method === "POST") {
    let body = "";
    request.on("data", c => body += c);
    request.on("end", () => { response.writeHead(204).end(); finish(JSON.parse(body)); });
    return;
  }
  if (url.pathname === "/pass") return json({pass});
  if (url.pathname === "/stats") return json({dayAsks, voacapJsAsks, statusAsks});
  if (url.pathname === "/voa-off") { voaOff = url.searchParams.get("on") === "1"; return json({ok: true}); }
  if (url.pathname === "/ws-push") { clusterPush(url.searchParams.get("t") || ""); return json({ok: true}); }
  if (url.pathname === "/ports.js") {
    response.writeHead(200, {"Content-Type": "application/javascript"});
    return response.end(`window.WIFILT_PORTS={"http":${port},"dxc":${port}};`);
  }
  if (url.pathname === "/dxcinfo") {
    const info = {locator: "JO60UC", callsign: "OK1HRA", trx2netid: 0, trx3netid: 0, maphost: ""};
    if (pass === 1) info.voacap = 1;
    return json(info);
  }
  if (pass === 1 && url.pathname === "/voacap/status") {
    statusAsks++;
    return json({on: !voaOff, why: voaOff ? "voacapl is not installed -- sudo apt install voacapl" : "",
      locator: "JO60UC", month: "2026-12", ssn: 80.9, ssnFrom: "builtin", powerW: 100, sizeDb: 10,
      noiseDbw: -145, bands: BANDS, modes: {cw: 24, ssb: 44, ft8: 13}});
  }
  if (pass === 1 && url.pathname === "/voacap/day") {
    const q = url.search;
    dayAsks.push(Object.fromEntries(url.searchParams));
    if (!dayServed[q]) { dayServed[q] = 1; return json({pending: true}, 202); }
    return json(fakeDay(url.searchParams.get("mode")));
  }
  if (url.pathname === "/voacap.js") voacapJsAsks++;
  if (url.pathname === "/" || url.pathname === "/index.html") {
    response.writeHead(200, {"Content-Type": "text/html"});
    return response.end(`<!doctype html><html><body style="margin:0"><iframe id="f" src="/dxc.html"
      style="width:1000px;height:600px;border:0"></iframe><script>${PAGE_SCRIPT}</script></body></html>`);
  }
  const file = path.join(data, path.basename(url.pathname));
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    let body = fs.readFileSync(file);
    if (file.endsWith("dxc.html"))
      body = Buffer.from(body.toString("utf8").replace('+":82"+', `+":${port}"+`), "utf8");
    response.writeHead(200, {"Content-Type": mime[path.extname(file)] || "text/plain"});
    return response.end(body);
  }
  response.writeHead(404).end("not found");
});

server.on("upgrade", (request, socket) => {
  const url = new URL(request.url, "http://fixture");
  if (url.pathname !== "/dxcws") { socket.destroy(); return; }
  const accept = crypto.createHash("sha1").update(request.headers["sec-websocket-key"] + WS_GUID).digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n" +
    "Connection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
  for (const old of wsConns.splice(0)) { try { old.destroy(); } catch (_) {} }
  wsConns.push(socket);
  socket.on("error", () => {});
  socket.on("close", () => { wsConns = wsConns.filter(c => c !== socket); });
  socket.on("data", () => {});
  try { socket.write(wsEncode(JSON.stringify({telnet: true}))); } catch (_) {}
});

// ── The page script ──────────────────────────────────────────────────────────

const PAGE_SCRIPT = `
(async function () {
  const checks = [];
  const check = (name, ok, detail) => checks.push([name, !!ok, detail || ""]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const stats = async () => await (await fetch("/stats")).json();
  const push = async text => await fetch("/ws-push?t=" + encodeURIComponent(text));
  const report = async hard => await fetch("/result", {method: "POST", body: JSON.stringify({checks, hard: !!hard})});
  const now = new Date(), hhmm = String(now.getUTCHours()).padStart(2, "0") + String(now.getUTCMinutes()).padStart(2, "0");
  const spot = (call, freq, comment) => "DX de OK2XYZ:    " + freq + "  " + call + "       " + comment + "              " + hhmm + "Z";
  async function until(fn, ms, label) {
    const deadline = Date.now() + ms;
    for (;;) {
      let v = null;
      try { v = await fn(); } catch (_) { v = null; }
      if (v) return v;
      if (Date.now() > deadline) throw new Error("timed out waiting for " + label);
      await sleep(50);
    }
  }
  const frame = document.getElementById("f");
  const doc = () => frame.contentDocument;
  const win = () => frame.contentWindow;
  const pal = () => doc().querySelector(".voa-pal");
  const shown = () => pal() && pal().style.display !== "none";
  const rowOf = call => doc().querySelector('tr[data-dx="' + call + '"]');
  // the palette has its day drawn and nothing is being asked
  const settled = () => until(() => shown() && pal().querySelector(".voa-msg").hidden &&
    pal().querySelectorAll(".voa-wheel path.c").length === 240, 10000, "the day drawn");

  try {
    const which = (await (await fetch("/pass")).json()).pass;
    await until(() => doc() && doc().getElementById("body") && win().WIFILT_PORTS, 10000, "dxc.html");
    await sleep(800);
    await push(spot("JA1ABC", "14025.0", "CW 599"));
    await until(() => rowOf("JA1ABC"), 10000, "the JA1ABC row");

    // ══ Pass 2: the box -- no VOACAP at all ══
    if (which === 2) {
      await sleep(1500);
      const s = await stats();
      check("without voacap in /dxcinfo no icon is drawn", !doc().querySelector(".voa-ico"), "");
      check("without voacap in /dxcinfo voacap.js is never asked for", s.voacapJsAsks === 0, s.voacapJsAsks + " asks");
      check("without voacap in /dxcinfo /voacap/status is never asked for", s.statusAsks === 0, s.statusAsks + " asks");
      check("Voacap is not defined", typeof win().Voacap === "undefined", "");
      await report();
      return;
    }

    // ══ Pass 1 ══
    win().localStorage.removeItem("wifilt-voacap");
    const icon = await until(() => rowOf("JA1ABC").querySelector("td.c-dx .voa-ico"), 10000, "the VOACAP icon");
    check("the icon sits after the call", icon.previousElementSibling && icon.previousElementSibling.classList.contains("dx-link"), "");
    let s = await stats();
    check("voacap.js is loaded once", s.voacapJsAsks === 1, s.voacapJsAsks + " asks");

    // the operator types a cluster command; the palette must not take the caret
    const cmd = doc().getElementById("cmd");
    cmd.focus();
    icon.click();
    await until(() => shown() && pal().querySelectorAll(".voa-wheel path.c").length === 240, 10000, "the wheel");
    check("the palette opens with 10 bands x 24 hours", true, "");
    s = await stats();
    const first = s.dayAsks[0] || {};
    check("the day was polled through its 202", s.dayAsks.length >= 2, s.dayAsks.length + " asks");
    check("the DXCC point is Japan's (dxcc.js)", Math.abs(first.lat - 36.4) < 1.5 && Math.abs(first.lon - 138.4) < 2.5,
      first.lat + "," + first.lon);
    check("a CW spot asks for CW, short path, medium station", first.mode === "cw" && first.path === "sp" && first.size === "m",
      JSON.stringify(first));
    const blOn = pal().querySelector(".voa-wheel text.bl.on");
    check("the spot's band (20 m) is marked", blOn && blOn.textContent === "20", blOn ? blOn.textContent : "none");
    check("the hour now is marked", !!pal().querySelector(".voa-wheel path.now"), "");
    check("a null cell is drawn empty", !!pal().querySelector('.voa-wheel path.c.e[data-b="0"][data-h="0"]'), "");
    check("the header says who and how far", /JA1ABC/.test(pal().querySelector(".voa-who").textContent) &&
      /km/.test(pal().querySelector(".voa-who").textContent), pal().querySelector(".voa-who").textContent);
    check("the caret stayed in the command line", doc().activeElement === cmd, doc().activeElement && doc().activeElement.id);

    // not modal: no dialog, fixed position, the table under it still takes clicks
    const cs = win().getComputedStyle(pal());
    check("the palette is a fixed, non-modal layer", cs.position === "fixed" && !doc().querySelector("dialog[open]"), cs.position);
    const fr = rowOf("JA1ABC").querySelector(".c-freq").getBoundingClientRect();
    const hit = doc().elementFromPoint(fr.left + 10, fr.top + fr.height / 2);
    check("the table beside the palette is still reachable", hit && hit.closest && hit.closest("tbody"), hit ? hit.tagName : "nothing");

    // spots keep arriving: the table re-renders, the palette stays as it is
    await push(spot("K1ABC", "14250.0", "SSB 59"));
    await until(() => rowOf("K1ABC"), 10000, "the K1ABC row");
    check("new spots leave the palette open on its call", shown() && /JA1ABC/.test(pal().querySelector(".voa-who").textContent), "");

    // mode, path and size
    const btn = (k, v) => pal().querySelector('.voa-seg[data-k="' + k + '"] button[data-v="' + v + '"]');
    let n = (await stats()).dayAsks.length;
    btn("mode", "ssb").click();
    await until(async () => (await stats()).dayAsks.slice(n).some(a => a.mode === "ssb") && btn("mode", "ssb").classList.contains("on") &&
      pal().querySelectorAll(".voa-wheel path.c").length === 240, 10000, "the SSB day");
    check("SSB asks the SSB day", true, "");
    n = (await stats()).dayAsks.length;
    btn("path", "lp").click();
    await until(async () => (await stats()).dayAsks.slice(n).some(a => a.path === "lp") &&
      /LP/.test(pal().querySelector(".voa-who").textContent), 10000, "the long path");
    btn("size", "b").click();
    await until(async () => (await stats()).dayAsks.some(a => a.size === "b"), 10000, "the big station");
    await settled();
    const saved = JSON.parse(win().localStorage.getItem("wifilt-voacap") || "{}");
    check("LP and the size are remembered", saved.path === "lp" && saved.size === "b", JSON.stringify(saved));
    n = (await stats()).dayAsks.length;
    btn("path", "lp").click();
    await sleep(300);
    check("the same choice again asks nothing", (await stats()).dayAsks.length === n, "");

    // a day already fetched comes from the cache
    btn("path", "sp").click();
    await settled();
    n = (await stats()).dayAsks.length;
    btn("path", "lp").click();
    await sleep(400);
    check("a day seen before is not asked again", (await stats()).dayAsks.slice(n).filter(a => a.path === "lp").length === 0,
      JSON.stringify((await stats()).dayAsks.slice(n)));

    // dragging by the head moves it and is remembered
    const hd = pal().querySelector(".voa-hd"), r0 = pal().getBoundingClientRect();
    const PE = win().PointerEvent;
    const ev = (t, x, y) => hd.dispatchEvent(new PE(t, {clientX: x, clientY: y, pointerId: 1, bubbles: true}));
    ev("pointerdown", r0.left + 30, r0.top + 5);
    ev("pointermove", r0.left - 170, r0.top + 105);
    ev("pointerup", r0.left - 170, r0.top + 105);
    const r1 = pal().getBoundingClientRect();
    const pos = JSON.parse(win().localStorage.getItem("wifilt-voacap") || "{}");
    check("dragging the head moves the palette", Math.abs(r1.left - (r0.left - 200)) < 2 && Math.abs(r1.top - (r0.top + 100)) < 2,
      r0.left + "," + r0.top + " -> " + r1.left + "," + r1.top);
    check("its place is remembered", Math.abs(pos.x - r1.left) < 2 && Math.abs(pos.y - r1.top) < 2, JSON.stringify(pos));

    // another call's icon fills the same palette, its mode taken from the spot
    rowOf("K1ABC").querySelector(".voa-ico").click();
    await until(() => /K1ABC/.test(pal().querySelector(".voa-who").textContent) &&
      pal().querySelectorAll(".voa-wheel path.c").length === 240, 10000, "K1ABC's day");
    check("one palette, no second one", doc().querySelectorAll(".voa-pal").length === 1, "");
    const modeOn = pal().querySelector('.voa-seg[data-k="mode"] button.on');
    check("an SSB spot opens in SSB", modeOn && modeOn.getAttribute("data-v") === "ssb", modeOn ? modeOn.textContent : "none");

    // VOACAP not available on the server: the palette says why
    await fetch("/voa-off?on=1");
    rowOf("JA1ABC").querySelector(".voa-ico").click();
    await until(() => !pal().querySelector(".voa-msg").hidden && /apt install voacapl/.test(pal().querySelector(".voa-msg").textContent),
      10000, "the reason");
    check("without voacapl the palette tells how to install it", true, "");
    await fetch("/voa-off?on=0");

    pal().querySelector(".voa-x").click();
    check("the cross closes it", !shown(), "");
    await report();
  } catch (error) {
    check("the harness ran to the end", false, String(error && error.message || error));
    await report(true);
  }
})();
`;

function finish(result) {
  if (finished) return;
  for (const c of (result && result.checks) || []) allChecks.push(c);
  if (pass === 1 && !(result && result.hard)) {
    pass = 2;
    voacapJsAsks = 0; statusAsks = 0; dayAsks = [];
    killChrome();
    setTimeout(() => launchChrome(), 400).unref();
    return;
  }
  finished = true;
  if (timer) clearTimeout(timer);
  killChrome();
  let failed = 0;
  for (const [name, ok, detail] of allChecks) {
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? `  -- ${detail}` : ""}`);
  }
  console.log(`\nDXC VOACAP ${failed ? "FAIL" : "PASS"} ${allChecks.length - failed}/${allChecks.length}`);
  setTimeout(() => process.exit(failed ? 1 : 0), 150).unref();
}

function killChrome() {
  if (!chrome) return;
  const dying = chrome;
  chrome = null;
  dying.kill("SIGTERM");
  setTimeout(() => { try { dying.kill("SIGKILL"); } catch (_) {} }, 2000).unref();
}

function launchChrome() {
  chrome = spawn("google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--window-size=1280,900",
    `--user-data-dir=${fs.mkdtempSync(path.join(require("os").tmpdir(), "dxc-voacap-"))}`,
    `http://127.0.0.1:${port}/`,
  ], {stdio: ["ignore", "ignore", "pipe"]});
  let chromeErrors = "";
  chrome.stderr.on("data", chunk => { chromeErrors += chunk; });
  chrome.on("error", error => finish({checks: [["chrome started", false, error.message]], hard: true}));
  chrome.on("close", code => {
    if (!finished && chrome) finish({checks: [["chrome stayed up", false, `exit ${code} ${chromeErrors.slice(-400)}`]], hard: true});
  });
}

server.listen(0, "127.0.0.1", () => {
  port = server.address().port;
  launchChrome();
  timer = setTimeout(() => finish({checks: [["the page reported within the timeout", false, "no /result"]], hard: true}), 90000);
});
process.on("SIGINT", () => finish({checks: [["interrupted", false, "SIGINT"]], hard: true}));
process.on("SIGTERM", () => finish({checks: [["interrupted", false, "SIGTERM"]], hard: true}));
