#!/usr/bin/env node
"use strict";
// The checks of tools/android-update-check.sh, which prepares everything.
const {execFileSync} = require("child_process");
const {createHash} = require("crypto");
const fs = require("fs"), http = require("http");
const [, , APP, WORK, APKS] = process.argv;
let failed = 0;
const check = (name, ok, detail) => { if (!ok) { failed++; try { shot("fail" + failed); } catch (_) {} }
  console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail !== undefined ? " -- " + detail : ""}`); return ok; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// A device that stops answering must fail the check by name, not hang it.
const adb = (...a) => { try { return execFileSync("adb", a, {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000}).trim(); }
  catch (e) { if (e.code === "ETIMEDOUT") console.log(`  adb gave no answer in 60 s: ${a.join(" ").slice(0, 120)}`); throw e; } };
const shell = cmd => { try { return adb("shell", cmd); } catch (e) { if (e.code === "ETIMEDOUT") throw e; return String(e.stdout || "").trim(); } };
const log = name => fs.readFileSync(`${WORK}/${name}.log`, "utf8");
const count = (name, re) => (log(name).match(re) || []).length;
const until = async (fn, ms, step = 300) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(step)) {
  try { const v = await fn(); if (v) return v; } catch (_) {} } return false; };
const shot = name => fs.writeFileSync(`${WORK}/${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], {maxBuffer: 1 << 26, timeout: 60000}));
const SDK = Number(shell("getprop ro.build.version.sdk"));
const version = () => Number((shell(`dumpsys package ${APP}`).match(/versionCode=(\d+)/) || [])[1]);

// --- the download page -----------------------------------------------------
let release = null, cutAt = 0, asked = [];
http.createServer((q, r) => {
  const name = q.url.slice(1); asked.push(name + (q.headers.range ? " " + q.headers.range : ""));
  if (!release) { r.writeHead(404); return r.end(); }
  if (name === "latest.json") return r.end(JSON.stringify(release.json));
  if (name !== release.name) { r.writeHead(404); return r.end(); }
  const from = Number(((q.headers.range || "").match(/bytes=(\d+)-/) || [])[1] || 0), body = release.body.subarray(from);
  r.writeHead(from ? 206 : 200, {"Content-Length": body.length});
  if (cutAt) { const n = cutAt; cutAt = 0; r.write(body.subarray(0, n)); setTimeout(() => r.destroy(), 1500); } else r.end(body);
}).listen(8099);
function publish(file, rev, change = {}) {
  const body = fs.readFileSync(`${APKS}/${file}`), name = `wifilt-${rev}-android.apk`;
  const entry = Object.assign({name, size: body.length, sha256: createHash("sha256").update(body).digest("hex")}, change);
  release = {name, body, json: {rev: String(rev), build: 0, version: String(rev), assets: {android: entry}}}; asked = [];
}

// --- the app ---------------------------------------------------------------
const start = async () => { shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"); shell(`am start -n ${APP}/com.remoteqth.wifilt.MainActivity`); };
// By a server that is not already on its way out.
const linked = () => until(() => { const l = log("app").split("@READY").pop(); return /@RADIO 0 1/.test(l) && !/shutting down/.test(l); }, 30000);
const forget = () => { // as if a day had passed; stopped, or it would write its own copy back
  shell(`am force-stop ${APP}`);
  shell(`run-as ${APP} sh -c 'sed -i /updateCheck/d shared_prefs/app.xml'`); };
const screen = () => { shell("uiautomator dump /data/local/tmp/ui.xml"); return shell("cat /data/local/tmp/ui.xml").match(/<node [^>]*>/g) || []; };
const attr = (n, a) => (n.match(new RegExp(` ${a}="([^"]*)"`)) || [])[1] || "";
const find = re => screen().find(n => re.test(attr(n, "text")));
async function tap(re, ms = 12000) {
  const n = await until(() => find(re), ms, 500); if (!n) return false;
  const [x1, y1, x2, y2] = attr(n, "bounds").match(/\d+/g).map(Number);
  shell(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`); await sleep(900); return true;
}
async function page() {
  return until(async () => {
    const pid = shell(`pidof ${APP}`).split(" ")[0]; if (!pid) return false;
    adb("forward", "tcp:19223", `localabstract:webview_devtools_remote_${pid}`);
    const t = (await (await fetch("http://127.0.0.1:19223/json")).json()).find(x => x.type === "page" && /18080/.test(x.url));
    if (!t) return false;
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    const js = expression => new Promise((ok, no) => { setTimeout(() => no(new Error("the page gave no answer in 30 s: " + expression.slice(0, 80))), 30000).unref(); ws.onmessage = e => { const m = JSON.parse(e.data).result || {}; m.exceptionDetails ? no(new Error("js")) : ok(m.result && m.result.value); };
      ws.send(JSON.stringify({id: 1, method: "Runtime.evaluate", params: {expression, awaitPromise: true, returnByValue: true, userGesture: true}})); });
    if (await js("document.readyState") !== "complete") { ws.close(); return false; }
    return {js, close: () => ws.close()};
  }, 25000);
}
const bar = p => p.js(`document.getElementById("topbarFw").textContent`);
const said = (re, ms = 40000) => until(() => re.test(log("app")), ms);
const radio = on => process.kill(Number(process.env.FAKE_PID), on ? "SIGCONT" : "SIGSTOP");
// A finished download without downloading: what the app itself would have left.
const downloaded = r => {
  fs.writeFileSync(`${WORK}/latest.json`, JSON.stringify(r.json));
  adb("push", "-q", `${WORK}/latest.json`, "/data/local/tmp/latest.json"); adb("push", "-q", `${APKS}/20270101.apk`, "/data/local/tmp/new.apk");
  shell(`run-as ${APP} sh -c 'mkdir -p files/update && cd files/update && rm -f * && cp /data/local/tmp/latest.json . && cp /data/local/tmp/new.apk ${r.name}'`); };
const quit = async () => { // the notification's button
  shell(`run-as ${APP} am startservice --user 0 -n ${APP}/com.remoteqth.wifilt.ServerService -a stop`); await until(() => !shell("pidof libwifilt.so"), 9000); };
const files = () => shell(`run-as ${APP} ls files/update`).split(/\s+/).filter(Boolean).sort().join(" ");

(async () => {
  const old = version();
  // 1. A download that is cut off, then one that is not what was announced.
  publish("20270101.apk", 20270101, {sha256: "0".repeat(64)}); cutAt = 1500000;
  await start(); check("the app runs, the radio answers", await linked(), "Android API " + SDK);
  let p = await page();
  await p.js(`localStorage.setItem("kept", "yes"); fetch("/identity", {method: "POST", headers: {"Content-Type": "application/json"}, body: '{"call":"OK1TEST","grid":"JO70"}'}).then(r => r.status)`);
  check("an interrupted download is noticed", await said(/update: AVAILABLE 20270101/) && await said(/IOException|ProtocolException|connection lost/));
  const partial = Number(shell(`run-as ${APP} stat -c %s files/update/wifilt-20270101-android.apk.part`));
  // An old WebView (Android 11's own) has no bridge: no news in the topbar, but the tap works.
  const bridge = await p.js("!!window.wifiltApp");
  const tapBar = async q => q.js(`document.querySelector("#topbarFw ${bridge ? ".fw-update-link" : ".fw-version-link"}").click()`);
  if (bridge) check("the topbar offers the new version", await until(async () => /→ 20270101/.test(await bar(p)), 8000), await bar(p));
  else await tap(/^CONTINUE$/i);          // "Update Android System WebView"
  asked = [];
  await tapBar(p);
  check("a tap on it opens the update dialog", await tap(/^DOWNLOAD$/i));
  check("it goes on where it stopped", await until(() => asked.some(a => / bytes=[1-9]/.test(a)), 8000), `${partial} B, ${asked.join()}`);
  check("a damaged download is refused", await said(/damaged \(SHA-256\)/, 150000) && await until(() => !/apk/.test(files()), 5000), files());
  p.close(); await quit(); check("and nothing was installed", version() === old);

  // 2. Whole and newer, but signed by somebody else. (No radio: full speed.)
  radio(false); forget(); publish("foreign.apk", 20270102); await start();
  check("another signature is refused", await said(/not signed by the author/) && await until(() => !/apk/.test(files()), 5000), files());
  await quit(); await sleep(2500); check("and nothing was installed", version() === old);

  // 3. The real one, and withdrawn again.
  forget(); publish("20270101.apk", 20270101); await start();
  check("downloaded and checked", await said(/update: READY 20270101/), files());
  p = await page(); if (!bridge) await tap(/^CONTINUE$/i); else check("the topbar says so", await until(async () => /20270101 ✓/.test(await bar(p)), 8000), await bar(p));
  shot("ready"); radio(true);
  await tapBar(p); p.close();
  check("the first time it asks to be allowed", await tap(/^INSTALL NOW$/i) && await tap(/^OPEN SETTINGS$/i)
    && await tap(/^Allow from this source$/i) && await until(() => /allow/.test(shell(`appops get ${APP} REQUEST_INSTALL_PACKAGES`)), 5000));
  shot("allow"); shell("input keyevent KEYCODE_BACK"); await sleep(1500); await start();

  // 4. The operator closes the app.
  await linked(); await sleep(1500);
  if (SDK >= 31) {
    const byes = count("radio", /logout|token remove|disconnect|bye/gi);
    await quit();
    check("closed: installed without a question", await until(() => version() === 202701010, 30000), String(version()));
    check("the radio was released first", count("radio", /logout|token remove|disconnect|bye/gi) > byes);
    check("a notification tells", await until(() => /WIFILT updated to 20270101/.test(shell("dumpsys notification --noredact")), 8000));
  } else {
    await quit(); await sleep(2500);
    check("closed: not installed, Android would have to ask", version() === old);
  }

  // 5. Withdrawn after it was downloaded; then again there, and Install now.
  if (SDK >= 31) adb("install", "-r", "-d", "-t", `${APKS}/old.apk`);
  const good = release; downloaded(good); forget(); publish("20270101.apk", 20260101); await start();
  check("a withdrawn release is dropped", await until(() => !/apk|json|exit/.test(files()), 20000), files() || "empty");
  await quit(); await sleep(1500); check("and not installed", version() === old);
  release = good; downloaded(good); await start(); await linked();
  p = await page(); if (bridge) await until(async () => /✓/.test(await bar(p)), 15000);
  if (SDK >= 31) await tapBar(p);
  else check("offered at the next start", await until(() => find(/^INSTALL NOW$/i), 8000, 500));
  p.close(); shot("dialog");
  check("Install now", await tap(/^INSTALL NOW$/i));
  // Android 12+ asks as well when another update was only just installed.
  const question = await until(() => version() !== old || find(/^CANCEL$/i), 15000, 500);
  check("Android asks where it has to", SDK >= 31 || Array.isArray(question) || typeof question === "string", version() === old ? "asked" : "no question");
  if (version() === old) {
    const back = () => until(() => /@RADIO 0 1/.test(log("app").split("shutting down").pop()), 40000);
    shot("question"); check("refusing it", await tap(/^CANCEL$/i));
    check("brings the server and the radio back", await back() && !!shell("pidof libwifilt.so"));
    check("and says why", await until(() => find(/Last attempt/), 8000, 500));
    // Android 12+ may do without a question the second time.
    await tap(/^INSTALL NOW$/i); await until(() => version() !== old || find(/^CANCEL$/i), 15000, 500);
    if (version() === old) {
      await start();                                          // put away without an answer
      check("so does leaving it unanswered", await back() && await until(() => find(/not confirmed/), 8000, 500));
      await tap(/^INSTALL NOW$/i); check("accepting it", await until(() => version() !== old, 3000) || await tap(/^(UPDATE|INSTALL)$/i, 15000));
    }
  }
  check("installed", await until(() => version() === 202701010, 30000), String(version()));

  // 6. The new version.
  await sleep(1500); await start(); await sleep(1200); shot("updated");
  check("it starts and finds the radio", await linked());
  p = await page(); p = p || await page();
  const kept = await p.js(`fetch("/identity").then(r => r.text()).then(t => localStorage.getItem("kept") + " " + /OK1TEST/.test(t))`);
  check("settings and page data are kept", kept === "yes true", kept);
  check("the downloads are gone", await until(() => !/apk/.test(files()), 5000), files() || "empty");
  check("no crash", count("app", /FATAL EXCEPTION|=== CRASH|destroyed mutex/g) === 0);
  console.log(failed ? `ANDROID UPDATE FAIL (${failed})` : "ANDROID UPDATE PASS"); process.exit(failed ? 1 : 0);
})().catch(e => { try { shot("harness"); } catch (_) {} console.log("  FAIL harness -- " + e.stack); console.log("ANDROID UPDATE FAIL"); process.exit(1); });
