#!/usr/bin/env node
"use strict";

// QRPLog's CW palette in a real browser (data/log-cw-panel.js: e04's DeepCW
// network, PC/RPi/Windows builds only), against the fixture firmware shape of
// tools/log-jtty-panel-smoke.js. Checked:
//
//   * nothing of it is fetched without /health.json "deepCw" (the box);
//   * with it, the CW button shows in CW / CW-R only, before TRX1;
//   * the palette, its lease (role cw), the pitch read over CI-V 14 09;
//   * a synthetic CW call at that pitch, fed as the link's 8 kHz audio,
//     decodes, and a clicked word lands in Call;
//   * a click on the strip retunes the right way in CW and in CW-R;
//   * it and the RTTY / JTTY palettes are never open together.
//
//   node tools/log-cw-panel-smoke.js
//   CW_PANEL_SMOKE_MINIFIED=1 node tools/log-cw-panel-smoke.js
//   CW_PANEL_SMOKE_NO_DEEPCW=1 node tools/log-cw-panel-smoke.js   (the box)

const http = require("http"), fs = require("fs"), path = require("path");
const {spawn} = require("child_process");

const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
const BOX = process.env.CW_PANEL_SMOKE_NO_DEEPCW === "1";

let finished = false, chrome = null, timer = null;
const sessionPosts = [], cmdPosts = [], fetched = new Set();
let mode = "CW", frequency = 7020000;

function finish(result) {
  if (finished) return;
  finished = true;
  if (timer) clearTimeout(timer);
  if (chrome) {
    chrome.kill("SIGTERM");
    setTimeout(() => chrome && chrome.kill("SIGKILL"), 2000).unref();
  }
  const checks = (result && result.checks) || [];
  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? `  -- ${detail}` : ""}`);
  }
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  setTimeout(() => process.exit(failed ? 1 : 0), 150).unref();
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://fixture");
  fetched.add(url.pathname);
  const json = body => {
    response.writeHead(200, {"Content-Type": "application/json"});
    response.end(JSON.stringify(body));
  };
  const readBody = done => {
    let body = "";
    request.on("data", c => body += c);
    request.on("end", () => done(body));
  };
  if (url.pathname === "/result" && request.method === "POST")
    return readBody(body => { response.writeHead(204).end(); finish(JSON.parse(body)); });
  if (url.pathname === "/session-posts") return json(sessionPosts);
  if (url.pathname === "/cmd-posts") return json(cmdPosts);
  if (url.pathname === "/fetched") return json([...fetched]);
  if (url.pathname === "/set-mode") { mode = url.searchParams.get("v") || "CW"; return json({ok: true}); }
  if (url.pathname === "/health.json") return json(BOX ? {platform: "esp32"} : {platform: "linux", deepRtty: true, deepCw: true});
  if (url.pathname === "/setup-data.json") return json({
    trx1transport: "lan", trx1lanip: "192.168.1.50", trx1lanuser: "user", trx1lanpass: "pass", trx1model: "IC-705",
  });
  if (url.pathname.startsWith("/js8/session")) {
    if (request.method === "POST") return readBody(body => {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch (_) {}
      sessionPosts.push({path: url.pathname, body: parsed});
      json({ok: true});
    });
    return json({held: false, role: ""});
  }
  if (url.pathname === "/state") return json({
    connected: true, catHealthy: true, audioReady: true, lanStatus: "linked",
    btStatus: "LAN linked", wifiStatus: "WiFi STA", radioTransport: "lan",
    fullCat: true, wifiRssi: -55, fwRev: "20261208", bdSupported: false,
    power: true, frequency, mode, filter: 1,
    radioAddress: "a4", transceiverType: "IC-705", radioName: "IC-705",
    tx: false, ritRaw: 0, smeterRaw: 0, powerMeterRaw: 0, afGain: 100,
    keySpeed: 20, rfPower: 128, rfPowerSeen: true, supplyVolts: 13.8, swr: 1.1,
    preamp: 0, vox: 0, dxcConnected: false,
  });
  if (url.pathname === "/cmd" && request.method === "POST") return readBody(body => {
    let parsed = {};
    try { parsed = JSON.parse(body); } catch (_) {}
    cmdPosts.push(parsed);
    if (parsed.type === "setFrequency") frequency = Number(parsed.frequency) || frequency;
    json({ok: true, seq: 0});
  });
  // CI-V 14 09 (the CW pitch) answers 0064: 300 + 600 * 64 / 255 = 450 Hz
  if (url.pathname === "/civread") return json({seq: 1, cmd: "1409", reply: "14090064", ageMs: 10});
  if (url.pathname === "/txgain.json") return json({v: 1, entries: {}});
  if (url.pathname === "/txgain-plan.json") return json({});
  if (url.pathname === "/dxcinfo") return json({locator: "JO70", call: "OK1HRA"});
  if (url.pathname === "/identity") return json({call: "OK1HRA", grid: "JO70"});
  if (url.pathname === "/log-config") return json({trx1Label: "TRX1", trx2Label: "TRX2", trx3Label: "TRX3",
    trx2enabled: false, trx3enabled: false, blockedDxcc: ""});
  if (url.pathname === "/log-macros.json") return json({});
  if (url.pathname === "/pa.json") return json({state: "ok", present: false});
  if (url.pathname === "/js8-config.json") return json({});

  let file = url.pathname === "/" ? path.join(data, "log.html") : path.join(data, path.basename(url.pathname));
  if (process.env.CW_PANEL_SMOKE_MINIFIED === "1" && file.endsWith(".js") && fs.existsSync(file + ".min")) file = file + ".min";
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    response.writeHead(200, {"Content-Type": mime[path.extname(url.pathname)] || mime[path.extname(file)] || "application/octet-stream"});
    return response.end(fs.readFileSync(file));
  }
  response.writeHead(404).end("not found");
});

const PAGE_SCRIPT = `
(async function () {
  const BOX = ${BOX ? "true" : "false"};
  const checks = [];
  const check = (name, ok, detail) => checks.push([name, !!ok, detail || ""]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const errors = window.__cwPanelSmokeErrors;
  const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) return true; await sleep(50); } return pred(); };
  const get = async p => await (await fetch(p)).json();

  // Morse at the given tone, 8 kHz, a little noise
  const M = {A:'.-',B:'-...',C:'-.-.',D:'-..',E:'.',F:'..-.',G:'--.',H:'....',I:'..',J:'.---',K:'-.-',L:'.-..',M:'--',N:'-.',O:'---',P:'.--.',Q:'--.-',R:'.-.',S:'...',T:'-',U:'..-',V:'...-',W:'.--',X:'-..-',Y:'-.--',Z:'--..','0':'-----','1':'.----','2':'..---','3':'...--','4':'....-','5':'.....','6':'-....','7':'--...','8':'---..','9':'----.'};
  function morse(text, wpm, f) {
    const rate = 8000, u = 1.2 / wpm * rate, out = [];
    const tone = (n, on) => { for (let i = 0; i < n; i++) out.push(on ? 0.5 * Math.sin(2 * Math.PI * f * out.length / rate) : 0); };
    tone(rate, false);
    for (const w of text.split(' ')) { for (const c of w) { for (const s of M[c]) { tone(u * (s === '.' ? 1 : 3), true); tone(u, false); } tone(2 * u, false); } tone(4 * u, false); }
    tone(rate * 3, false);
    return Float32Array.from(out, v => v + 0.05 * (Math.random() * 2 - 1));
  }

  try {
    await sleep(2200);
    check("QRPLog booted, no error", errors.length === 0, errors.slice(0, 3).join(" | "));
    if (BOX) {
      const files = await get("/fetched");
      check("the box: no CW palette, no DeepCW file fetched",
        !window.CwPanel && $("btnCwPopup").hidden && !files.some(f => /deepcw|log-cw-panel/.test(f)), files.filter(f => /cw/.test(f)).join(","));
      throw "done";
    }
    check("the CW palette module is loaded (deepCw)", !!window.CwPanel && typeof DeepCwNet !== "undefined",
      (await get("/fetched")).filter(f => /cw|health/.test(f)).join(","));
    await waitFor(() => !$("btnCwPopup").hidden, 3000);
    check("the CW button shows in CW", !$("btnCwPopup").hidden);
    const order = Array.from($("btnCwPopup").parentNode.children).map(b => b.id);
    check("it sits before TRX1", order.indexOf("btnCwPopup") >= 0 && order.indexOf("btnCwPopup") < order.indexOf("btnTrx1"), order.join(","));

    // ---- open: lease, pitch, network ----------------------------------------
    $("btnCwPopup").click();
    await sleep(800);
    const panel = $("cwPanel");
    check("the button opens the palette", window.CwPanel.isOpen() && panel && panel.style.display !== "none");
    const claims = (await get("/session-posts")).filter(p => p.path.endsWith("/claim"));
    check("it claims the session as role cw, without force",
      claims.length === 1 && claims[0].body.role === "cw" && !claims[0].body.force, JSON.stringify(claims));
    check("the caret stayed in the log (Call)", document.activeElement === $("inpCall") || document.activeElement === document.body,
      document.activeElement && document.activeElement.id);
    await waitFor(() => window.CwPanel.getState().ready || window.CwPanel.getState().error, 15000);
    let st = window.CwPanel.getState();
    check("the DeepCW worker loaded its weights", st.ready && !st.error, st.error);
    await waitFor(() => window.CwPanel.getState().radioPitch, 6000);
    st = window.CwPanel.getState();
    check("the pitch is the radio's (CI-V 14 09 = 0064 -> 450 Hz)", st.radioPitch === 450 && st.pitch === 450, JSON.stringify(st.radioPitch));

    // ---- decode a call at the pitch ------------------------------------------
    const x = morse("CQ TEST DE OK1HRA OK1HRA TEST", 22, 450);
    for (let k = 0; k < x.length; k += 1600) { window.CwPanel.testFeed(x.subarray(k, k + 1600)); await sleep(100); }
    await waitFor(() => /OK1HRA/.test(window.CwPanel.getState().text), 12000);
    st = window.CwPanel.getState();
    check("a synthetic call at the pitch decodes", /CQ TEST DE OK1HRA/.test(st.text + st.tail), JSON.stringify(st.text + "|" + st.tail));

    const spans = Array.from(document.querySelectorAll("#cwPanelBody .cw-ch"));
    const o = spans.find((s, i) => s.textContent === "O" && spans[i + 1] && spans[i + 1].textContent === "K");
    $("inpCall").focus();
    $("inpCall").value = "";
    if (o) {
      o.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
      o.click();
    }
    await sleep(300);
    check("a clicked word lands in Call", $("inpCall").value === "OK1HRA", $("inpCall").value);

    // ---- the strip: click a signal 100 Hz above the pitch ---------------------
    const strip = $("cwPanelStrip"), r = strip.getBoundingClientRect();
    const clickHz = hz => strip.dispatchEvent(new MouseEvent("click", {bubbles: true,
      clientX: r.left + ((hz / 12.5 + 0.5 - 16) / 65) * r.width, clientY: r.top + 10}));
    const before = window.CwPanel.getState().frequency;
    clickHz(550);
    await sleep(200);
    let sets = (await get("/cmd-posts")).filter(p => p.type === "setFrequency");
    check("CW: a strip click 100 Hz above the pitch moves the dial up 100 Hz",
      sets.length && Math.abs(Number(sets[sets.length - 1].frequency) - (before + 100)) <= 7, JSON.stringify(sets.slice(-1)) + " from " + before);
    await fetch("/set-mode?v=CW-R");
    await sleep(1500);
    const before2 = window.CwPanel.getState().frequency;
    clickHz(550);
    await sleep(200);
    sets = (await get("/cmd-posts")).filter(p => p.type === "setFrequency");
    check("CW-R: the same click moves the dial down",
      window.CwPanel.getState().mode === "CW-R" && Math.abs(Number(sets[sets.length - 1].frequency) - (before2 - 100)) <= 7,
      JSON.stringify(sets.slice(-1)) + " from " + before2);
    check("the button stays in CW-R", !$("btnCwPopup").hidden);

    // ---- only one audio palette ----------------------------------------------
    await fetch("/set-mode?v=USB-D");
    await sleep(1500);
    check("the CW button hides in USB-D", $("btnCwPopup").hidden);
    $("btnJttyPopup").click();
    await sleep(600);
    check("opening JTTY closes the CW palette", window.JttyPanel.isOpen() && !window.CwPanel.isOpen());
    window.CwPanel.setOpen(true);
    await sleep(600);
    check("opening CW closes JTTY", window.CwPanel.isOpen() && !window.JttyPanel.isOpen());
    window.RttyPanel.setOpen(true);
    await sleep(600);
    check("opening RTTY closes the CW palette", window.RttyPanel.isOpen() && !window.CwPanel.isOpen());
    window.RttyPanel.setOpen(false);
    check("no error along the way", errors.length === 0, errors.slice(0, 3).join(" | "));
  } catch (error) {
    if (error !== "done") check("the page script ran to the end", false, String((error && error.stack) || error));
  }
  await fetch("/result", {method: "POST", body: JSON.stringify({checks})});
})();
`;

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  chrome = spawn("google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--window-size=1400,950",
    `--user-data-dir=${fs.mkdtempSync(path.join(require("os").tmpdir(), "cw-smoke-"))}`,
    `http://127.0.0.1:${port}/log.html`,
  ], {stdio: ["ignore", "ignore", "pipe"]});
  let chromeErrors = "";
  chrome.stderr.on("data", chunk => { chromeErrors += chunk; });
  chrome.on("error", error => finish({checks: [["chrome started", false, error.message]]}));
  chrome.on("close", code => {
    if (!finished) finish({checks: [["chrome stayed up", false, `exit ${code} ${chromeErrors.slice(-400)}`]]});
  });
  timer = setTimeout(() => finish({checks: [["the page reported within the timeout", false, "no /result was posted"]]}), 90000);
});

process.on("SIGINT", () => finish({checks: [["interrupted", false, "SIGINT"]]}));
process.on("SIGTERM", () => finish({checks: [["interrupted", false, "SIGTERM"]]}));

const ERROR_COLLECTOR = `
window.__cwPanelSmokeErrors = [];
window.addEventListener("error", e => window.__cwPanelSmokeErrors.push(String((e.error && e.error.stack) || e.message)));
window.addEventListener("unhandledrejection", e => window.__cwPanelSmokeErrors.push("unhandled rejection: " + String(e.reason)));
`;
const originalReadFileSync = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  const content = originalReadFileSync.call(fs, file, ...rest);
  if (typeof file === "string" && file.endsWith("log.html")) {
    const text = content.toString().replace("<head>", `<head>\n<script>${ERROR_COLLECTOR}</script>`);
    return Buffer.from(`${text}\n<script>${PAGE_SCRIPT}</script>\n`);
  }
  return content;
};
