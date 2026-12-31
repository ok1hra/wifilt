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
main().catch(e => check("harness", false, e.stack)).then(() => {
  console.log(failed ? `ANDROID APP FAIL (${failed})` : "ANDROID APP PASS");
  process.exit(failed ? 1 : 0);
});
