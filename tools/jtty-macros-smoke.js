#!/usr/bin/env node
"use strict";
// The JTTY page's function keys in a real browser, on a fake AUD1 session: a
// whole Run QSO by Enter alone, TU NOW, Chat with its prefix, live entry by
// macro, the QRPlog log %L writes, recall, callsign labels, sets that survive
// a reload. Nothing is transmitted. The rest of the page: jtty-page-smoke.js.
//   node tools/jtty-macros-smoke.js     (JTTY_SMOKE_MINIFIED=1: the .min files)
const http = require("http"), fs = require("fs"), path = require("path"), {spawn} = require("child_process");
const data = path.resolve(__dirname, "../data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
let chrome = null, finished = false;

function finish(checks) {
  if (finished) return;
  finished = true;
  if (chrome) { chrome.kill("SIGTERM"); setTimeout(() => chrome.kill("SIGKILL"), 1500).unref(); }
  const bad = checks.filter(c => !c[1]).length;
  for (const [name, ok, detail] of checks) console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? "  -- " + detail : ""}`);
  console.log(`\n${checks.length - bad}/${checks.length} checks passed`);
  setTimeout(() => process.exit(bad ? 1 : 0), 100);
}

// Loaded before jtty.js. Overs end as soon as they are written.
const FAKE = `
window.__errors = []; window.__sent = [];
addEventListener("error", e => __errors.push(String(e.error && e.error.stack || e.message)));
addEventListener("unhandledrejection", e => __errors.push("rejection: " + (e.reason && e.reason.stack || e.reason)));
Js8Aud1Transport.Aud1WebSocketSession = class {
  constructor() { this.hello = {streamId: 1}; this.ptt = false; this.bufferedAmount = 0; }
  onStatus() { return this; } onControl() { return this; } onSamples() { return this; }
  start() {} stop() {} begin() {} write() {} end() { this.ended = true; } complete() {} abort() {}
  isDrained() { return this.ended; }
  prepare(_id, meta) { this.ended = false; __sent.push(meta.jttyText); return Promise.resolve(); }
  sendControl(m) { if (m.type === "tx.extend" && m.jttyText) __sent.push(m.jttyText); }
};
const realCreate = JttyTx.create;
JttyTx.create = o => realCreate(Object.assign({}, o, {leadMs: 0, packetMs: 1}));
const realRx = JttyRx.create;
JttyRx.create = o => { window.__decode = o.onUpdates; return realRx(o); };`;

const PAGE = `(async () => {
  const checks = [], check = (n, ok, d) => checks.push([n, !!ok, d === undefined ? "" : String(d)]);
  const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms) => { const end = Date.now() + (ms || 6000); while (Date.now() < end) { if (f()) return true; await sleep(20); } return f(); };
  const key = (k, o) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", Object.assign({key: k, bubbles: true, cancelable: true}, o)));
  const type = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event("input", {bubbles: true})); };
  const idle = () => until(() => $("jttyTxAbort").hidden && !$("jttyFkeys").querySelector("button").disabled);
  const over = async f => { const n = __sent.length; f(); await until(() => __sent.length > n, 3000); await idle(); return __sent.slice(n).join(" | "); };
  const next = () => { const b = $("jttyFkeys").querySelector(".next"); return b ? b.dataset.fkey : ""; };
  const set = n => [...$("jttySets").children].find(b => b.dataset.set === n).click();
  const jttyLog = async () => { const l = (await LogDB.getLogs()).find(x => x.contestName === "JTTY"); return l ? (await LogDB.getQsosForLog(l.id)) : []; };
  try {
    await until(() => $("jttyMyCall").textContent === "OK1HRA" && $("jttyFkeys").children.length === 8);
    await idle();
    if (sessionStorage.getItem("second")) {
      check("own set, its Shift+F1 and the choice survive a reload", $("jttySets").querySelector(".active").dataset.set === "Mine" &&
        $("jttyFkeys").children.length === 16 && /QRZ/.test($("jttyFkeys").children[8].title), $("jttySets").textContent);
      check("the counted-up exchange too", $("jttyExchange").value === "009", $("jttyExchange").value);
      check("nothing threw", !__errors.length, __errors.join(" | "));
      return post(JSON.parse(sessionStorage.getItem("second")).concat(checks));
    }
    check("three sets, Run first", $("jttySets").textContent === "RunS&PChat" && $("jttySets").querySelector(".active").textContent === "Run", $("jttySets").textContent);

    // Run, by Enter
    type("jttyExchange", "007");
    $("jttyTxText").focus();
    key("Enter"); await sleep(200);
    check("Enter on an empty box sends nothing by default", !__sent.length, __sent);
    $("jttyEnterSends").click();
    check("Enter's next key is framed: F1", next() === "1", next());
    check("Enter: CQ", await over(() => key("Enter")) === "CQ OK1HRA CQ", __sent.slice(-1));
    type("jttyHisCall", "dl1abc");
    check("with a call: F2", next() === "2", next());
    check("Enter: call and exchange, no 599", await over(() => { $("jttyHisCall").focus(); key("Enter"); }) === "DL1ABC 007", __sent.slice(-1));
    check("the focus moved to the message", document.activeElement === $("jttyTxText"));
    type("jttyReceived", "599 042");
    check("typed text goes first, the sequence waits", await over(() => { type("jttyTxText", "pse k"); key("Enter"); }) === "PSE K" && next() === "3", __sent.slice(-1) + " / " + next());
    check("Enter: TU and CQ", await over(() => key("Enter")) === "DL1ABC TU CQ OK1HRA CQ", __sent.slice(-1));
    await until(() => /#1/.test($("jttyLogged").textContent));
    let q = await jttyLog();
    check("%L logged it in QRPlog's JTTY log", q.length === 1 && q[0].call === "DL1ABC" && q[0].exchangeReceived === "042" && q[0].mode === "JTTY" &&
      q[0].frequencyHz === 14090000 && q[0].note === "sent 007", JSON.stringify(q[0]));
    check("serial up, call and received cleared, F1 next", $("jttyExchange").value === "008" && !$("jttyHisCall").value && !$("jttyReceived").value && next() === "1");

    // TU NOW
    type("jttyHisCall", "G4AAA"); type("jttyReceived", "11");
    check("TU NOW without Call next is refused", (key("F6"), await sleep(150), /Call next/.test($("jttyTxState").textContent)), $("jttyTxState").textContent);
    type("jttyNextCall", "F5BBB");
    check("TU NOW gives the next station the next serial", await over(() => key("F6")) === "TU NOW F5BBB 009", __sent.slice(-1));
    await until(() => /#2/.test($("jttyLogged").textContent));
    q = await jttyLog();
    check("logs the one before, with its own", q.length === 2 && q.some(x => x.call === "G4AAA" && x.note === "sent 008" && x.exchangeReceived === "11"), JSON.stringify(q.map(x => [x.call, x.note])));
    check("and works the next: TU is next", $("jttyHisCall").value === "F5BBB" && !$("jttyNextCall").value && next() === "3", next());

    // S&P
    set("S&P"); await idle();
    check("S&P opens with my call", next() === "4" && await over(() => key("Enter")) === "OK1HRA" && next() === "2", next());

    // Chat
    set("Chat"); await idle();
    check("Chat prefixes the over", await over(() => { type("jttyTxText", "hello joe"); key("Enter"); }) === "OK1HRA: HELLO JOE", __sent.slice(-1));
    key("ArrowUp", {ctrlKey: true});
    check("Ctrl+Up recalls it", $("jttyTxText").value === "OK1HRA: hello joe", $("jttyTxText").value);
    type("jttyTxText", "");
    const n = __sent.length;
    key("F2");
    await until(() => $("jttyLive").classList.contains("active"));
    check("Open keys and stays keyed", $("jttyLive").classList.contains("active") && __sent[n] === "F5BBB DE OK1HRA", __sent.slice(n));
    $("jttyTxText").value += "rig is 705 "; $("jttyTxText").dispatchEvent(new Event("input", {bubbles: true}));
    key("F3");
    await idle();
    check("typed text and Over end it, nothing lost", __sent.slice(n + 1).join(" ").replace(/\\s+/g, " ") === "RIG IS 705 BTU F5BBB DE OK1HRA K" && !$("jttyTxText").value, __sent.slice(n));
    check("a fresh live entry with F9", (key("F9"), await until(() => $("jttyLive").classList.contains("active"))));
    key("F9"); await idle();

    // labels, words
    __decode([{id: 501, audioHz: 900, startT: 0, latestT: 1, snr: -9, text: "CQ SP9XYZ CQ", complete: true, status: "complete"},
      {id: 502, audioHz: 1500, startT: 0, latestT: 1, snr: -4, text: "OK1HRA HA5QQ 599 077", complete: true, status: "complete"}], null);
    await sleep(120);
    const scope = $("jttyScope"), r = scope.getBoundingClientRect(), cv = $("jttyScopeOverlay");
    const x = r.left + (900 + 47 - 200) / 2800 * r.width;
    scope.dispatchEvent(new MouseEvent("click", {clientX: x, clientY: r.top + 6, bubbles: true}));
    check("a callsign label tunes and takes the call", $("jttyHisCall").value === "SP9XYZ" && $("jttyRxHz").value === "900", $("jttyHisCall").value + " " + $("jttyRxHz").value);
    const word = (w, o) => [...$("jttyBandLog").querySelectorAll(".jtty-tok")].find(t => t.textContent === w).dispatchEvent(new MouseEvent("click", Object.assign({bubbles: true}, o)));
    word("077", {shiftKey: true}); word("HA5QQ", {ctrlKey: true});
    check("Shift+click: received, Ctrl+click: call next", $("jttyReceived").value === "077" && $("jttyNextCall").value === "HA5QQ", $("jttyReceived").value + " " + $("jttyNextCall").value);
    document.activeElement.blur();
    key("F10");
    check("F10 goes to DX call", document.activeElement === $("jttyHisCall"));

    // own set
    $("jttySetCopy").click();
    $("jttySetName").value = "Mine"; $("jttySetName").dispatchEvent(new Event("change", {bubbles: true}));
    const t9 = $("jttyFkeyEditor").querySelector('[data-key="9"][data-part="text"]');
    t9.value = "%[QRZ? %M%]"; t9.dispatchEvent(new Event("change", {bubbles: true}));
    await idle(); document.activeElement.blur();
    check("Shift+F1 sends the ninth key", await over(() => key("F1", {shiftKey: true})) === "QRZ? OK1HRA", __sent.slice(-1));
    check("nothing threw", !__errors.length, __errors.join(" | "));
    sessionStorage.setItem("second", JSON.stringify(checks));
    location.reload();
  } catch (e) { check("the script ran to the end", false, e && e.stack || e); post(checks); }
  function post(c) { fetch("/result", {method: "POST", body: JSON.stringify(c)}); }
})();`;

const STATE = {connected: true, power: true, frequency: 14090000, mode: "USB-D", tx: false, rfPower: 128, rfPowerSeen: true,
  radioName: "IC-705", radioNameSeen: true, transceiverType: "IC-705", lanStatus: "linked", audioReady: true};
const JSONS = {"/state": STATE, "/identity": {call: "OK1HRA", grid: "JO70"}, "/log-config": {trx1Label: "TRX1"}, "/trxnet-peers.json": [],
  "/setup-data.json": {trx1transport: "lan", trx1lanip: "192.168.1.50", trx1lanuser: "u", trx1lanpass: "p", trx1model: "IC-705"},
  "/txgain.json": {v: 1, entries: {}}, "/txgain-plan.json": {}, "/js8-config.json": {}, "/cmd": {ok: true}};
const server = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  let body = "";
  req.on("data", c => body += c);
  req.on("end", () => {
    if (p === "/result") { res.writeHead(204).end(); return finish(JSON.parse(body)); }
    if (JSONS[p] || p.startsWith("/js8/session")) { res.writeHead(200, {"Content-Type": "application/json"}); return res.end(JSON.stringify(JSONS[p] || {ok: true})); }
    let file = path.join(data, p === "/" ? "jtty.html" : path.basename(p));
    if (process.env.JTTY_SMOKE_MINIFIED === "1" && fs.existsSync(file + ".min")) file += ".min";
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    let out = fs.readFileSync(file);
    if (file.endsWith("jtty.html")) out = String(out).replace('<script src="/jtty.js', () => `<script>${FAKE}</script>\n<script src="/jtty.js`) + `<script>${PAGE}</script>`;
    res.writeHead(200, {"Content-Type": mime[path.extname(p)] || "text/html"}).end(out);
  });
});
server.listen(0, "127.0.0.1", () => {
  chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-proxy-server",
    "--mute-audio", "--window-size=1280,900", `http://127.0.0.1:${server.address().port}/jtty.html`], {stdio: "ignore"});
  chrome.on("error", e => finish([["chrome started", false, e.message]]));
  setTimeout(() => finish([["the page reported in time", false]]), 55000);
});
process.on("SIGINT", () => finish([["interrupted", false]]));
process.on("SIGTERM", () => finish([["interrupted", false]]));
