#!/usr/bin/env node
"use strict";
// The checks of tools/android-app-check.sh, which prepares everything and starts
// this. Pages are driven inside the app's own WebView over the DevTools protocol.

const {execFileSync} = require("child_process");
const fs = require("fs");
const [, , APP, WORK] = process.argv;
const HTTP = 18080, CDP = 19222;
// PHONE=1: a phone with a real radio, already set up and running (the shell half
// is for the emulator only). THIS TRANSMITS -- dummy load. The radio's side is
// then known only from what the server says it sent.
const PHONE = !!process.env.PHONE;
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail !== undefined ? " -- " + detail : ""}`);
  return ok;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync("adb", a, {encoding: "utf8"}).trim();
const shell = cmd => { try { return adb("shell", cmd); } catch (e) { return String(e.stdout || "").trim(); } };
const log = name => fs.readFileSync(`${WORK}/${name}.log`, "utf8");
const count = (name, re) => (log(name).match(re) || []).length;
const until = async (fn, ms, step = 200) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(step)) {
    try { const v = await fn(); if (v) return v; } catch (_) {}
  }
  return false;
};
// The server answers only who knows the token the app gave it (access_token.h);
// a debug build lets adb read it from the process.
const cookie = () => ({Cookie: "wifilt_token=" + (shell(`run-as ${APP} cat /proc/$(pidof libwifilt.so)/environ | tr '\\0' '\\n'`).match(/WIFILT_ACCESS_TOKEN=(\w+)/) || [])[1]});
const state = async () => (await fetch(`http://127.0.0.1:${HTTP}/state`, {headers: cookie(), signal: AbortSignal.timeout(3000)})).text();
const linked = () => until(async () => (PHONE ? /"connected":true.*"frequency":[1-9]/ : /"frequency":7035920/).test(await state()), 30000);

const targets = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).filter(t => t.type === "page");
async function attach(path) {
  const t = await until(async () => (await targets()).find(x => new URL(x.url).pathname === path), 15000);
  if (!t) throw new Error("no page " + path);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("devtools")); });
  let id = 0; const waiting = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
  const send = (method, params) => new Promise(ok => { waiting.set(++id, ok); ws.send(JSON.stringify({id, method, params})); });
  const js = async expression => {
    const r = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true, userGesture: true});
    if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result.result.value;
  };
  return {js, send, close: () => ws.close()};
}

// One JTTY message from its F1 key; true when the firmware sent all of it.
async function transmit(page, name, during) {
  const drained = count("app", /AUD1 \| TX drained/g), aborts = count("app", /AUD1 \| TX abort/g);
  await until(() => page.js(`!!document.querySelector('#jttyFkeys [data-fkey="1"]')`), 10000);
  await page.js(`document.querySelector('#jttyFkeys [data-fkey="1"]').click()`);
  if (during) { await sleep(2500); during(); }      // well into the message
  const sent = await until(() => count("app", /AUD1 \| TX drained/g) > drained, 20000);
  check(name, sent && count("app", /AUD1 \| TX abort/g) === aborts,
    await page.js(`document.getElementById("jttyTxState").textContent`) + ", packets late by up to "
      + ((await state()).match(/"audioTxMaxLateMs":(\d+)/) || [])[1] + " ms");
  await sleep(1500);
}
const shot = name => fs.writeFileSync(`${WORK}/${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], {maxBuffer: 1 << 26}));
// The pages keep about a second of audio ahead in the server, so a shorter stall
// is not heard: that is the limit below. slow = [when, how long] over 300 ms.
// Largest gap of a 100 ms timer, and whether the page thinks it is hidden.
const gauge = page => page.js(`(() => { clearInterval(window.__t); window.__g = {max: 0, n: 0, slow: [], t0: performance.now(), last: performance.now()};
  window.__t = setInterval(() => { const n = performance.now(), g = window.__g; if (n - g.last > 300) g.slow.push([Math.round(n - g.t0), Math.round(n - g.last)]); g.max = Math.max(g.max, n - g.last); g.last = n; g.n++; }, 100); })()`);
const gauged = page => page.js(`({max: Math.round(window.__g.max), n: window.__g.n, slow: window.__g.slow, hidden: document.hidden, audio: document.getElementById("aud1State").textContent})`);

async function main() {
  check("the server reports ready", await until(() => /@READY 18080 18082 18083/.test(log("app")), 30000));
  adb("forward", `tcp:${HTTP}`, `tcp:${HTTP}`);
  check("the network came from the app", await until(() => /network (wlan|eth)\S* \d/.test(log("app")), 5000),
    (log("app").match(/network .*/) || [])[0]);
  check("the radio answers", await linked());
  check("its own TX time limit is on", await until(() => /Time-Out Timer = 02/.test(log("radio")) && /TOT\| .* 5 min \(was 0/.test(log("app")), 15000));
  const stranger = await Promise.all(["/state", "/setup", "/cmd"].map(async p =>
    (await fetch(`http://127.0.0.1:${HTTP}${p}`, {headers: {Cookie: "wifilt_token=" + "0".repeat(48)}})).status));
  check("another app gets nothing", stranger.every(s => s === 403), stranger.join());

  const pid = shell(`pidof ${APP}`).split(" ")[0];   // the pages; the service is ${APP}:server
  adb("forward", `tcp:${CDP}`, `localabstract:webview_devtools_remote_${pid}`);
  const setup = await attach("/setup");
  console.log("       " + await setup.js("navigator.userAgent.match(/Chrome\\S+/)[0] + ', secure context ' + isSecureContext"));
  await setup.js(`fetch("/identity", {method: "POST", headers: {"Content-Type": "application/json"}, body: '{"call":"OK1TEST","grid":"JO70"}'}).then(r => r.status)`);
  await setup.js(`location.href = "/jtty.html"`);
  setup.close();
  const modem = await attach("/jtty.html");
  check("the modem page has its audio", await until(() => modem.js(`/ready/.test(document.getElementById("aud1State").textContent)`), 20000),
    await modem.js(`document.getElementById("aud1State").textContent`));
  await transmit(modem, "TX with the page in front");
  shot("modem");

  await modem.js(`window.__bc = new BroadcastChannel("android-check"); window.__bc.onmessage = e => { window.__heard = e.data; }; window.open("/log", "_blank"); 1`);
  const log2 = await attach("/log");
  await until(() => log2.js(`document.readyState === "complete"`), 10000);
  await log2.js(`new BroadcastChannel("android-check").postMessage("hello"); 1`);
  check("tabs talk over BroadcastChannel", await until(() => modem.js(`window.__heard === "hello"`), 3000));
  shot("tabs");
  await gauge(modem); await sleep(3000);
  let g = await gauged(modem);
  check("covered tab keeps running", !g.hidden && g.max < 1000, JSON.stringify(g));
  await transmit(modem, "TX from the covered tab");

  const front = async () => { shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
    shell(`am start -n ${APP}/com.remoteqth.wifilt.MainActivity`); await sleep(1500); };
  // CYCLES=n repeats the two moments that are hardest on the timing.
  for (let i = 1; i < Number(process.env.CYCLES || 1); i++) {
    await transmit(modem, `Home during TX, round ${i}`, () => shell("input keyevent KEYCODE_HOME"));
    // A phone with a PIN does not come back from this by itself.
    if (!PHONE) await transmit(modem, `screen off during TX, round ${i}`, () => shell("input keyevent KEYCODE_SLEEP"));
    await front();
  }
  await transmit(modem, "Home pressed during TX", () => shell("input keyevent KEYCODE_HOME"));
  const sched = shell(`cat /proc/${pid}/cpuset /proc/${pid}/oom_score_adj`).replace(/\s+/g, " ");
  check("the pages' process keeps its priority in the background", /^\/(foreground|top-app)/.test(sched), sched);
  await gauge(modem); await sleep(6000);
  g = await gauged(modem);
  check("in the background it keeps running", !g.hidden && g.max < 1000, JSON.stringify(g));
  await transmit(modem, "TX in the background");

  await transmit(modem, "screen switched off during TX", () => shell("input keyevent KEYCODE_SLEEP"));
  await gauge(modem); await sleep(6000);
  g = await gauged(modem);
  check("screen off, it keeps running", !g.hidden && g.max < 1000, JSON.stringify(g));
  await transmit(modem, "TX with the screen off");
  for (let i = 1; PHONE && i < 4; i++) {
    shell("input keyevent KEYCODE_WAKEUP"); await sleep(1500);
    await transmit(modem, `screen off during TX, round ${i}`, () => shell("input keyevent KEYCODE_SLEEP"));
  }
  shell("input keyevent KEYCODE_WAKEUP");

  // The control pipe is the server's stdin, which its serial console reads on a
  // PC. Here it must not: "e", "y", "e" erases the settings ("e", "t" only asks).
  if (!PHONE) {
    // Enough to be there whenever the main loop looks; a few lines rarely are.
    shell(`run-as ${APP} sh -c 'yes et | head -c 200000 > /proc/$(pidof libwifilt.so)/fd/0'`);
    await sleep(1500);
    const said = log("app").split("@READY").pop().match(/Erase whole eeprom/g);
    check("the console takes nothing from the control pipe", !said, said ? said.length + " questions" : undefined);
  }

  const ready = count("app", /@READY/g), clients = count("app", /AUD1 \| WS client connected/g);
  await fetch(`http://127.0.0.1:${HTTP}/restart`, {method: "POST", headers: cookie()});
  check("the server restarts itself", await until(() => count("app", /@READY/g) > ready, 15000));
  check("and finds the radio again", await linked());

  // WiFi goes and comes back under the running server. Not on a phone: there
  // the radio is on the hotspot.
  if (!PHONE) {
    shell("svc wifi disable");
    check("WiFi lost is noticed", await until(() => /network \(no WiFi\)/.test(log("app").split("@READY").pop()), 15000));
    shell("svc wifi enable");
    check("WiFi back is used again", await until(() =>
      /\(no WiFi\)[\s\S]*network (wlan|eth)\S* \d/.test(log("app").split("@READY").pop()), 30000));
    await sleep(8000);                     // a dead session shows within six seconds
    check("and the radio with it", await linked());
  }

  // The app dies in mid-transmission: the leash must pull the server down.
  await until(() => count("app", /AUD1 \| WS client connected/g) > clients, 20000);
  await sleep(1000);
  const side = PHONE ? "app" : "radio", ON = PHONE ? /PTT ON/g : /TX ON/g, OFF = PHONE ? /PTT OFF sendCommand=ok/g : /TX OFF/g;
  const on = count(side, ON), off = count(side, OFF), bye = PHONE ? 0 : count("radio", /\[ctl\] <- Disconnect/g);
  await modem.js(`document.getElementById("jttyFkeys").querySelector('[data-fkey="1"]').click()`);
  check("keyed before the crash", await until(() => count(side, ON) > on, 8000));
  await sleep(1500);
  const t0 = Date.now();
  shell(`run-as ${APP} kill -9 ${pid}`);
  const unkeyed = await until(() => count(side, OFF) > off, 15000, 50);
  check("app killed: the radio is un-keyed", unkeyed, `${Date.now() - t0} ms`);
  if (!PHONE) check("and logged out", await until(() => count("radio", /\[ctl\] <- Disconnect/g) > bye, 8000));
  check("no server left behind", await until(() => !/libwifilt/.test(shell("ps -A -o ARGS | grep libwifilt | grep -v grep")), 8000));
}
// PART=pages: files in and out, the log's backup, Back, turning, crashes of the
// page process. Emulator only. Android's own picker is worked by its screen text.
async function pages() {
  const attr = (n, a) => (n.match(new RegExp(` ${a}="([^"]*)"`)) || [])[1] || "";
  const screen = () => { shell("uiautomator dump /data/local/tmp/ui.xml"); return shell("cat /data/local/tmp/ui.xml").match(/<node [^>]*>/g) || []; };
  const tap = async (re, ms = 15000) => {
    const n = await until(() => screen().find(n => re.test(attr(n, "text")) || re.test(attr(n, "content-desc"))), ms, 500);
    if (!n) { shot("no-" + re.source.replace(/\W+/g, "_").slice(0, 30)); return false; }
    const [x1, y1, x2, y2] = attr(n, "bounds").match(/\d+/g).map(Number);
    // A picker still loading swallows the tap; then its text is still there.
    // Not for buttons: two questions in a row look the same.
    for (let i = 0; i < (/\./.test(attr(n, "text")) ? 3 : 1); i++) {
      shell(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
      await sleep(1200);
      if (!screen().includes(n)) break;
    }
    return true;
  };
  const appPid = () => shell(`pidof ${APP}`).split(" ")[0];
  const devtools = () => adb("forward", `tcp:${CDP}`, `localabstract:webview_devtools_remote_${appPid()}`);
  const DIR = "/sdcard/Download", MARK = "wifilt check ěš ";
  shell(`rm -f ${DIR}/*wifilt-config.json ${DIR}/one.adi* ${DIR}/two.cbr* /sdcard/Documents/WIFILT-log-*; mkdir -p ${DIR} /sdcard/Documents`);
  check("the server reports ready", await until(() => /@READY/.test(log("app")), 30000));
  adb("forward", `tcp:${HTTP}`, `tcp:${HTTP}`);
  check("the radio is reported to the app", await linked() && await until(() => /@RADIO 0 1 IC-705/.test(log("app")), 5000));
  const noted = await until(() => /IC-705: RX/.test(shell(`dumpsys notification --noredact | grep -A60 'pkg=${APP}'`)), 5000);
  check("the notification names it", noted);
  devtools();
  let page = await attach("/setup");
  await until(() => page.js(`document.readyState === "complete"`), 10000);

  await page.js(`fetch("/identity", {method: "POST", headers: {"Content-Type": "application/json"}, body: '{"call":"OK1TEST","grid":"JO70"}'}).then(r => r.status)`);

  // 1. A page's own button: detached anchor, URL revoked at once.
  await page.js(`document.getElementById("btnDownloadConfig").click()`);
  check("configuration: Android asks where", await tap(/^SAVE$/i));
  const saved = await until(() => shell(`ls ${DIR}`).match(/\S+-wifilt-config\.json/), 8000);
  check("and the file is a whole one", saved && (() => { try { return !!JSON.parse(shell(`cat ${DIR}/${saved[0]}`)); } catch (_) { return false; } })(), saved && saved[0]);

  // 2. Attached link, 1.5 MB binary; two at once must queue.
  await page.js(`(() => { for (const n of ["one.adi", "two.cbr"]) { const b = new Uint8Array(1500000).map((_, i) => i * 7 + n.length); const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([b])); a.download = n; document.body.append(a); a.click(); a.remove(); } })()`);
  const two = await tap(/^SAVE$/i) && await tap(/^SAVE$/i);
  const sum = Array.from({length: 1500000}, (_, i) => (i * 7 + 7) & 255);
  const want = require("crypto").createHash("sha256").update(Buffer.from(sum)).digest("hex");
  const hashes = await until(() => { const o = shell(`sha256sum ${DIR}/one.adi ${DIR}/two.cbr`); return (o.match(new RegExp(want, "g")) || []).length === 2 && o; }, 8000);
  check("two large files, names and bytes intact", two && hashes, shell(`ls ${DIR}`).replace(/\s+/g, " "));

  // 3. Refused: nothing is left hanging, the next one works.
  await page.js(`document.getElementById("btnDownloadConfig").click()`);
  await until(() => screen().some(n => /^SAVE$/i.test(attr(n, "text"))), 10000, 500);
  shell("input keyevent KEYCODE_BACK"); await sleep(1500);
  if (screen().some(n => /^SAVE$/i.test(attr(n, "text")))) { shell("input keyevent KEYCODE_BACK"); await sleep(1000); }

  // 4. Uploads.
  await page.js(`(() => { const i = document.createElement("input"); i.type = "file"; i.accept = ".adi"; i.id = "chk"; document.body.append(i);
    i.onchange = async () => { window.__up = [...i.files].map(f => f.name + ":" + f.size).join(); }; i.click(); })()`);
  await tap(/^one\.adi$/);
  check("upload of a type Android does not know", await until(() => page.js(`window.__up === "one.adi:1500000"`), 8000), await page.js("window.__up"));
  await page.js(`document.getElementById("chk").click()`);
  await until(() => screen().some(n => /^one\.adi$/.test(attr(n, "text"))), 10000, 500);
  shell("input keyevent KEYCODE_BACK"); await sleep(1200);
  await page.js(`(window.__up = "", document.getElementById("chk").click())`);
  check("and again after a cancelled one", await tap(/^two\.cbr$/) && await until(() => page.js(`/two.cbr/.test(window.__up)`), 8000));

  // 5. The log: one QSO, the offer, the folder, both files.
  await page.js(`window.open("/log", "_blank"); 1`);
  let qrp = await attach("/log");
  await until(() => qrp.js(`document.readyState === "complete" && !!window.LogDB`), 10000);
  await qrp.js(`LogDB.openDb().then(db => new Promise(ok => { const t = db.transaction(["logs", "qso"], "readwrite");
    t.objectStore("logs").put({id: "chk", contestName: "CHECK", createdAtUtc: new Date().toISOString(), stationCall: "OK1TEST", myLocator: "JO70"});
    t.objectStore("qso").add({logId: "chk", qsoNumber: 1, call: "OK2ZZZ", mode: "CW", frequencyHz: 7010000, qsoDateUtc: "2026-12-31", timeOnUtc: "20:00", rstSent: "599", rstReceived: "599", exchangeSent: "${MARK}", timestampUtc: new Date().toISOString()});
    t.oncomplete = () => ok(1); }))`);
  await qrp.js(`wifiltBackup(false)`);
  check("the log's backup is offered", await tap(/^CHOOSE FOLDER$/i));
  check("a folder can be given", await tap(/^USE THIS FOLDER$/i) && await tap(/^ALLOW$/i));
  const day = shell("date +%F"), base = `/sdcard/Documents/WIFILT-log-${day}`;
  check("ADIF and JSON are there", await until(() => /log.*json/.test(shell(`ls /sdcard/Documents`)), 15000)
    && /<CALL:6>OK2ZZZ/.test(shell(`cat ${base}.adi`)) && /STATION_CALLSIGN:7>OK1TEST/.test(shell(`cat ${base}.adi`))
    && JSON.parse(shell(`cat ${base}.json`)).stores.qso[0].exchangeSent === MARK, shell(`ls /sdcard/Documents`).replace(/\s+/g, " "));

  // 6. The keyboard must leave the entry line in view.
  await qrp.js(`(() => { const e = [...document.querySelectorAll("input")].find(i => /call/i.test(i.id) && i.offsetParent); window.__call = e; e.focus(); })()`);
  const at = await qrp.js(`(() => { const r = window.__call.getBoundingClientRect(); return {id: window.__call.id, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, h: innerHeight}; })()`);
  await qrp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x: at.x, y: at.y}]});
  await qrp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
  await sleep(2000);
  const kb = /mInputShown=true/.test(shell("dumpsys input_method | grep mInputShown"));
  const seen = await qrp.js(`(() => { const r = window.__call.getBoundingClientRect(), v = visualViewport; return {top: Math.round(r.top), bottom: Math.round(r.bottom), view: Math.round(v.height), off: Math.round(v.offsetTop)}; })()`);
  shot("keyboard");
  check("the keyboard leaves the Call field in view", kb && seen.top >= seen.off && seen.bottom <= seen.off + seen.view, `${at.id} shown=${kb} ${JSON.stringify(seen)}, was ${at.h}`);
  if (kb) { shell("input keyevent KEYCODE_BACK"); await sleep(800); }

  // 7. Turning keeps the page alive.
  await qrp.js(`window.__alive = 1`);
  shell("settings put system accelerometer_rotation 0; settings put system user_rotation 1"); await sleep(2500);
  const wide = await qrp.js(`innerWidth > innerHeight && window.__alive === 1`); shot("landscape");
  shell("settings put system user_rotation 0"); await sleep(2000);
  check("turned and back, the same page", wide && await qrp.js(`window.__alive === 1`));

  // 8. Back closes the second tab; while transmitting it asks first.
  // The first press may only put the keyboard away, as anywhere on Android.
  shot("before-back");
  let presses = 0;
  while (presses < 3 && (await targets()).length > 1) { shell("input keyevent KEYCODE_BACK"); presses++; await sleep(1500); }
  check("Back closes the second tab", presses < 3 && (await targets()).length === 1 && /MainActivity/.test(shell("dumpsys window | grep mCurrentFocus")), presses + " presses");
  await page.js(`location.href = "/jtty.html"`); page.close();
  let modem = await attach("/jtty.html");
  const F1 = `document.querySelector('#jttyFkeys [data-fkey="1"]').click()`;
  await until(() => modem.js(`/ready/.test(document.getElementById("aud1State").textContent) && !!document.querySelector('#jttyFkeys [data-fkey="1"]')`), 20000);
  // Whether every packet is in time is the other half's business.
  await modem.js(F1);
  await until(() => /@RADIO 1 1/.test(log("app")), 8000);
  await sleep(600);     // the app hears of it a moment later; until then Back just ends the TX
  shell("input keyevent KEYCODE_BACK");
  check("Back during TX asks first", await tap(/^STAY$/i) && await modem.js("location.pathname") === "/jtty.html");

  await until(() => count("app", /PTT OFF repeated/g) > 0, 15000);
  await until(async () => /"tx":false/.test(await state()), 5000);
  check("a lost TX OFF is repeated", count("app", /radio still in TX, PTT OFF repeated sendCommand=ok/g) >= 1
    && count("radio", /TX OFF lost/g) === 1 && /"tx":false/.test(await state()));

  // 9. WiFi gone in mid-transmission: the radio cannot be told, the page must be.
  const aborted = count("app", /AUD1 \| TX abort/g);
  await modem.js(F1);
  await until(() => count("app", /PTT ON/g) > 0 && /@RADIO 1 1/.test(log("app").trim().split("\n").reverse().find(l => /@RADIO/.test(l)) || ""), 8000);
  shell("svc wifi disable");
  check("WiFi lost during TX stops it", await until(() => count("app", /AUD1 \| TX abort/g) > aborted, 15000));
  shell("svc wifi enable");
  await sleep(6000);
  check("the radio comes back", await linked());
  check("un-keyed", await until(async () => /"tx":false/.test(await state()), 15000));

  // 10. The page process dies: same page again, the radio let go.
  await until(() => modem.js(`/ready/.test(document.getElementById("aud1State").textContent)`), 30000);
  // The page keeps its F-keys disabled until it has seen the radio again.
  check("the page offers TX again", await until(() => modem.js(`!document.querySelector('#jttyFkeys [data-fkey="1"]').disabled`), 10000));
  const offs = count("radio", /TX OFF/g), ons = count("radio", /TX ON/g);
  await modem.js(F1);
  check("keyed before the page crash", await until(() => count("radio", /TX ON/g) > ons, 8000),
    await modem.js(`document.getElementById("jttyTxState").textContent + " / " + document.getElementById("aud1State").textContent`));
  modem.send("Page.crash"); await sleep(300); modem.close();
  check("page process crashed: un-keyed", await until(() => count("radio", /TX OFF/g) > offs, 10000, 50));
  check("and the page is back", await until(async () => (await targets()).some(t => /jtty/.test(t.url)), 15000));

  // 11. Quit from the notification and open at once; then two launches at a time.
  const start = `am start -n ${APP}/com.remoteqth.wifilt.MainActivity`;
  const up = async () => { const n = appPid(); if (!n) return false; devtools(); return (await targets()).length > 0 && /"/.test(await state()); };
  const task = () => (shell(`am stack list | grep ${APP}`).match(/taskId=(\d+)/) || [])[1];
  shell(`am stack remove ${task()}; ${start}`);
  check("closed and opened again at once", await until(up, 30000, 500));
  // The tab is there before it has an address.
  check("where it was left", await until(async () => (await targets()).some(t => /jtty/.test(t.url)), 10000), (await targets()).map(t => t.url).join());
  shell(`${start}; am start -f 0x10008000 -n ${APP}/com.remoteqth.wifilt.MainActivity`);
  await sleep(7000);
  check("launched twice at once, the server lives", await until(up, 15000, 500));
  // Killed without a goodbye: the next start ends the session it left behind.
  const left = count("app", /session from before the restart/g), was = count("app", /LAN \| CONNECTED/g);
  shell(`am force-stop ${APP}; ${start}`);
  check("killed, opened again: the old session is ended first", await until(() => count("app", /session from before the restart/g) > left
    && count("app", /LAN \| CONNECTED/g) > was, 30000) && await until(up, 15000, 500));
  // Opened again while the page is too busy to have read the goodbye.
  const busy = appPid(), readies = count("app", /@READY/g), ends = count("app", /shutting down/g);
  shell(`run-as ${APP} kill -STOP ${busy}`);
  shell(`run-as ${APP} am startservice --user 0 -n ${APP}/com.remoteqth.wifilt.ServerService -a stop`);
  await until(() => count("app", /shutting down/g) > ends, 9000); await sleep(800);
  shell(start); await sleep(300); shell(`run-as ${APP} kill -CONT ${busy}`);
  check("opened while still closing: it opens", await until(() => count("app", /@READY/g) > readies, 20000) && await until(up, 15000, 500)
    && /wifilt/.test(shell("dumpsys activity activities | grep -i resumedactivity")));
  shell("input keyevent KEYCODE_HOME");
}
(process.env.PART === "pages" ? pages : main)().catch(e => check("harness", false, e.stack)).then(() => {
  check("the server never crashed", count("app", /=== CRASH|destroyed mutex/g) === 0);
  console.log(failed ? `ANDROID APP FAIL (${failed})` : "ANDROID APP PASS");
  process.exit(failed ? 1 : 0);
});
