#!/usr/bin/env node
"use strict";

// IonoSpotter's map palette (data/iono-map.js) in a real browser, against a
// stand-in for the spotter's linkmap.html on another origin (localhost versus
// 127.0.0.1): the messages only, the map itself is IonoSpotter's to test.
//   1. SETUP on: the button in the DX cluster, the palette, hello with the
//      call, "worked" for the log's calls on that band only, a pick with each
//      button (frequency, TRX, the call on wifilt-dxc-action), closing;
//   2. in a page with LogRadio (QRPlog) the cluster's button opens that page's
//      palette and the pick goes to workSpot;
//   3. SETUP off: no button, iono-map.js never asked for.
//
//   node tools/iono-map-smoke.js

const http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const {spawn} = require("child_process");
const data = path.join(path.resolve(__dirname, ".."), "data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
let on = true, asks = 0, posts = [], chrome = null, port = 0, mapPort = 0;

const MAP = `<!doctype html><script>
const say = m => parent.postMessage({ionospotter: 1, ...m}, "*");
addEventListener("message", e => {
  const m = e.data;
  if (m.type === "hello") { say({type: "shown", spots: [{call: "OK1AAA", band: "40m", hz: 7020000}, {call: "OK1BBB", band: "20m", hz: 14020000}]}); }
  if (m.type === "test") { say(m.send); return; }
  fetch("/saw", {method: "POST", body: JSON.stringify(m)});
});
say({type: "ready", role: "map"});
</script>`;
let saw = [];
const mapServer = http.createServer((q, r) => {
  if (q.url === "/saw") { let b = ""; q.on("data", c => b += c); q.on("end", () => { saw.push(JSON.parse(b)); r.end(); }); return; }
  r.writeHead(200, {"Content-Type": "text/html"}); r.end(q.url === "/linkmap.html" ? MAP : "");
});

const PAGE = `(async () => {
  const checks = [], check = (n, ok, d) => checks.push([n, !!ok, d === undefined ? "" : JSON.stringify(d)]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, what) => { for (let i = 0; i < 160; i++) { let v; try { v = await fn(); } catch (_) {} if (v) return v; await sleep(50); } throw new Error("timed out: " + what); };
  const stats = async () => await (await fetch("/stats")).json();
  const load = async embed => { const f = document.getElementById("f"); f.src = "about:blank"; await sleep(50); f.src = "/dxc.html" + (embed ? "?embed=1" : "");
    await until(() => f.contentWindow.LogDB && f.contentDocument.getElementById("ionoBtn"), "dxc.html"); return f.contentWindow; };
  const tell = (w, send) => w.document.querySelector(".imap iframe").contentWindow.postMessage({type: "test", send: send}, "*");
  try {
    let w = await load(false);
    const btn = () => w.document.getElementById("ionoBtn");
    await until(() => !btn().hidden, "the button");
    check("the button shows with the map on in SETUP", true);
    check("no palette, no request to the spotter before it is pressed", !w.document.querySelector(".imap"));
    const log = await w.LogDB.createLog({contestName: "T", stationCall: "OK1HRA"});
    await w.LogDB.setSetting("activeLogId", log.id || log);
    const qso = (call, hz) => w.LogDB.addQso({logId: log.id || log, call: call, frequencyHz: hz});
    await qso("OK1AAA", 7001000); await qso("OK1BBB", 7002000);
    btn().click();
    const hello = await until(async () => (await stats()).saw.find(m => m.type === "hello"), "hello");
    check("hello carries the station's call for the sign-in", hello.call === "OK1HRA", hello);
    const worked = await until(async () => (await stats()).saw.find(m => m.type === "worked"), "worked");
    check("worked: the call logged on that band, not one logged on another", JSON.stringify(worked.spots) === '[{"call":"OK1AAA","band":"40m"}]', worked);
    await qso("OK1BBB", 14001000);
    const again = await until(async () => { const l = (await stats()).saw.filter(m => m.type === "worked"); return l.length > 1 && l.pop(); }, "worked again");
    check("a QSO logged now greys its station at once", again.spots.length === 2, again);
    const heard = [], ch = new BroadcastChannel("wifilt-dxc-action"); ch.onmessage = e => heard.push(e.data);
    for (const b of [0, 1, 2]) { tell(w, {type: "pick", button: b, call: "OK1BBB", hz: 14020000 + b, mode: "CW"}); await sleep(200); }
    const p = (await stats()).posts;
    check("left tunes TRX1, middle TRX2, right TRX3", p.length === 3 && p[0].url === "/cmd" && p[0].body.frequency === "14020000" &&
      p[1].url === "/oi3/set-hz" && p[1].body.trx === 2 && p[1].body.hz === 14020001 && p[2].body.trx === 3, p);
    check("each hands the call to QRPlog", heard.length === 3 && heard.every(m => m.callsign === "OK1BBB") && heard.map(m => m.trx).join() === "1,2,3", heard);
    tell(w, {type: "pick", button: 0, call: "<b>", hz: 1}); await sleep(150);
    check("a call that is none does nothing", (await stats()).posts.length === 3);
    btn().click();
    check("the button closes it and the iframe goes", !w.document.querySelector(".imap iframe") && !btn().classList.contains("on"));

    // QRPlog's page: its palette, its Call
    const got = []; window.LogRadio = {workSpot: (c, t) => got.push([c, t]), restoreCaret: () => {}};
    await new Promise(ok => { const s = document.createElement("script"); s.src = "/iono-map.js"; s.onload = ok; document.head.appendChild(s); });
    IonoMap.setup(await (await fetch("/dxcinfo")).json(), "log");
    w = await load(true);
    await until(() => !btn().hidden, "the button in the split pane");
    btn().click();
    check("the split pane's button opens the log's palette", document.querySelector(".imap iframe") && !w.document.querySelector(".imap") && btn().classList.contains("on"));
    await sleep(500);
    tell(window, {type: "pick", button: 2, call: "OK1BBB", hz: 14020000}); await sleep(200);
    check("a pick there goes straight to Call", JSON.stringify(got) === '[["OK1BBB",3]]', got);
    IonoMap.close();

    const before = (await (await fetch("/off")).json()).asks;
    w = await load(false); await sleep(700);
    check("off in SETUP: no button, the script never asked for", btn().hidden && (await stats()).asks === before);
  } catch (e) { check("the page ran to its end", false, String(e)); }
  await fetch("/result", {method: "POST", body: JSON.stringify(checks)});
})();`;

const server = http.createServer((q, r) => {
  const url = new URL(q.url, "http://x"), json = o => { r.writeHead(200, {"Content-Type": "application/json"}); r.end(JSON.stringify(o)); };
  if (q.method === "POST") {
    let b = "";
    q.on("data", c => b += c);
    q.on("end", () => {
      r.end("{}");
      if (url.pathname === "/result") finish(JSON.parse(b));
      else if (/^\/(cmd|oi3\/set-hz)$/.test(url.pathname)) posts.push({url: url.pathname, body: JSON.parse(b)});
    });
    return;
  }
  if (url.pathname === "/") { r.writeHead(200, {"Content-Type": "text/html"}); return r.end(`<!doctype html><body><iframe id="f" style="width:900px;height:600px"></iframe><script>${PAGE}</script>`); }
  if (url.pathname === "/stats") return json({asks, posts, saw});
  if (url.pathname === "/off") { on = false; return json({asks}); }
  if (url.pathname === "/ports.js") { r.writeHead(200, {"Content-Type": "application/javascript"}); return r.end(`window.WIFILT_PORTS={"http":${port},"dxc":${port}};`); }
  if (url.pathname === "/dxcinfo") return json({locator: "JO70", callsign: "OK1HRA", trx2netid: 1, trx3netid: 1, maphost: "", ionomap: on ? `http://localhost:${mapPort}` : ""});
  if (url.pathname === "/iono-map.js") asks++;
  const file = path.join(data, path.basename(url.pathname));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, {"Content-Type": mime[path.extname(file)] || "text/plain"});
  r.end(fs.readFileSync(file));
});

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "iono-map-"));
function finish(checks) {
  let bad = 0;
  for (const [n, ok, d] of checks) { console.log(`${ok ? "ok  " : "FAIL"} ${n}${ok ? "" : "  " + d}`); if (!ok) bad++; }
  console.log(`${checks.length - bad}/${checks.length}`);
  if (chrome) chrome.kill();
  setTimeout(() => { fs.rmSync(profile, {recursive: true, force: true}); process.exit(bad ? 1 : 0); }, 400);
}
mapServer.listen(0, () => { mapPort = mapServer.address().port; server.listen(0, "127.0.0.1", () => {
  port = server.address().port;
  chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--no-sandbox", "--mute-audio", "--disable-gpu", `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/`], {stdio: "ignore"});
  setTimeout(() => finish([["the page reported within 45 s", false, ""]]), 45000);
}); });
