// ohf-pat-live.js -- PAT MAIL over a real OHF link between two real radios.
//
// A calls, B answers as a P2P mail station ("Answer P2P mail calls" on its
// page). Each writes one message to the other; A presses CONNECT & EXCHANGE.
// The script reads the progress lines and the link, and checks that each
// message arrived in the other's INBOX. Both radios go to the dial in USB-D
// FIL1; an IC-7610's DATA1 MOD is set to LAN and put back at the end, and so
// is its mode. RF power is left as the operator set it.
//
//   PUPPETEER_CORE=/path/to/puppeteer-core node tools/ohf-pat-live.js \
//     [--a http://192.168.1.52] [--b http://127.0.0.12:8302] [--dial 7085000] [--timeout 900]
//
// Live transmitting: only with the operator's go-ahead.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const A = {name: "A", base: opt("--a", "http://192.168.1.52")};
const B = {name: "B", base: opt("--b", "http://127.0.0.12:8302")};
const DIAL = Number(opt("--dial", "7085000"));
const TIMEOUT = Number(opt("--timeout", "900")) * 1000;
const OUT = opt("--out", path.join(os.tmpdir(), "ohf-pat-live-" + Date.now()));
fs.mkdirSync(OUT, {recursive: true});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => { const s = `[${new Date().toISOString().slice(11, 19)}] ` + a.join(" "); console.log(s); fs.appendFileSync(path.join(OUT, "run.log"), s + "\n"); };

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
const radioState = async st => (await fetch(st.base + "/state?radio=lan")).json();

let browser = null, cleaned = false;
async function cleanup(why) {
  if (cleaned) return; cleaned = true;
  log("cleanup:", why);
  for (const st of [A, B]) {
    try { if (st.page) await st.page.evaluate(() => { try { const e = OhfPage.engine(); if (e && e.state !== "IDLE") e.abort(); } catch (_e) {} }); } catch (_e) {}
  }
  try { if (browser) { const p = browser.process(); await browser.close().catch(() => {}); if (p) try { p.kill("SIGKILL"); } catch (_e) {} } } catch (_e) {}
  for (const st of [A, B]) for (const hex of st.restore || []) { try { await cmd(st, {type: "civ.raw", data: hex}); log(st.name, "restored", hex); } catch (_e) {} }
}
process.on("SIGINT", () => cleanup("SIGINT").then(() => process.exit(130)));
process.on("SIGTERM", () => cleanup("SIGTERM").then(() => process.exit(143)));

const MODES = {LSB: "00", USB: "01", AM: "02", CW: "03", RTTY: "04", FM: "05"};
async function prepRadio(st) {
  const s = await radioState(st);
  st.model = s.radioName || "";
  log(st.name, "radio", st.model, "at", s.frequency, s.mode, "filter", s.filter, "rf", s.rfPower, "connected", s.connected);
  if (!s.connected) throw new Error(st.name + ": radio not connected");
  st.restore = [];
  if (/7610/.test(st.model)) {
    const r = await civRead(st, "1A050092");
    const cur = r && r.reply ? String(r.reply).replace(/\s/g, "").slice(-2) : null;
    log(st.name, "DATA1 MOD was", cur);
    if (cur && cur.toUpperCase() !== "05") { await cmd(st, {type: "civ.raw", data: "1A05009205"}); st.restore.push("1A050092" + cur); }
    const m = String(s.mode || "").replace(/-D$/, ""), data = /-D$/.test(s.mode || "") ? "01" : "00";
    if (MODES[m] && (m !== "USB" || data !== "01" || Number(s.filter) !== 1))
      st.restore.push("260000" + MODES[m] + data + "0" + (Number(s.filter) || 1));
  }
  if (Number(s.frequency) !== DIAL) await cmd(st, {type: "setFrequency", frequency: String(DIAL)});
  await cmd(st, {type: "civ.raw", data: "2600010101"});   // selected VFO: USB, DATA on, FIL1
  await sleep(1500);
  const t = await radioState(st);
  log(st.name, "tuned", t.frequency, t.mode, "filter", t.filter);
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

async function openPage(st) {
  const page = await browser.newPage();
  st.page = page;
  page.on("dialog", d => d.dismiss());
  page.on("pageerror", e => log(st.name, "pageerror", e.message));
  page.on("console", m => { if (m.type() === "error") log(st.name, "console", m.text().slice(0, 200)); });
  await page.goto(st.base + "/ohf.html", {waitUntil: "domcontentloaded", timeout: 60000});
  await waitFor(page, () => window.OhfPage && OhfPage.engine() && window.PatLink && PatLink.ready() &&
    document.getElementById("ohfMyCall").textContent.length > 2, 60000, st.name + " engine");
  st.call = await page.evaluate(() => document.getElementById("ohfMyCall").textContent);
  const s = await page.evaluate(() => ({narrow: OhfPage.settings().narrowOnly, accept: OhfPage.settings().acceptConnects, maxGear: OhfPage.settings().maxGear}));
  log(st.name, "page up as", st.call, JSON.stringify(s));
}

async function compose(st, to, subject, body) {
  await st.page.evaluate((to, subject, body) => {
    document.getElementById("patComposeButton").click();
    document.getElementById("patTo").value = to;
    document.getElementById("patSubject").value = subject;
    document.getElementById("patBody").value = body;
    document.getElementById("patComposeForm").requestSubmit();
  }, to, subject, body);
  await sleep(1500);
  const c = await st.page.evaluate(() => PatStore.counts());
  log(st.name, "outbox", c.outbox, "| estimate:", await st.page.evaluate(() => document.getElementById("patEstimate").textContent));
}

const linkInfo = st => st.page.evaluate(() => {
  const e = OhfPage.engine(), s = e.getStatus ? e.getStatus() : {};
  return {state: e.state, gear: e.acm && e.acm.currentGear && e.acm.currentGear.gearId, txBps: s.txBps, ended: !!document.querySelector("#patProgress .pat-ok, #patProgress .pat-fail"), progress: document.getElementById("patProgress").textContent.replace(/\s+/g, " ").trim()};
});
const inbox = st => st.page.evaluate(async () => (await PatStore.list("inbox")).map(m => ({from: m.from, subject: m.subject, body: m.body})));

(async () => {
  const result = {dial: DIAL};
  try {
    await prepRadio(A); await prepRadio(B);
    browser = await puppeteer.launch({executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true, protocolTimeout: 60000,
      args: ["--no-sandbox", "--lang=en-US", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"]});
    await openPage(A); await openPage(B);
    for (const st of [A, B]) {
      if (await st.page.evaluate(() => OhfPage.settings().narrowOnly)) { await st.page.evaluate(() => document.getElementById("ohfWidthPill").click()); await sleep(800); log(st.name, "500 Hz only switched off"); }
    }
    if (!(await B.page.evaluate(() => OhfPage.settings().acceptConnects))) throw new Error("B does not accept links");
    await B.page.evaluate(() => { const c = document.getElementById("patP2pAnswer"); c.checked = true; document.getElementById("patSettingsSave").click(); });
    await sleep(2000);
    log("B settings:", await B.page.evaluate(() => document.getElementById("patSettingsStatus").textContent));
    log("B answer:", await B.page.evaluate(() => document.getElementById("patAnswerState").textContent));
    log("waiting for both receivers (and the station's power/antenna switching)");
    await sleep(12000);
    const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
    await compose(A, B.call, `PAT over OHF from ${A.call}`, `Live test ${stamp} UTC, ${A.call} -> ${B.call} on ${(DIAL / 1e6).toFixed(3)} MHz.\nPAT over the open-hf-2800 Winlink stream.\n73`);
    await compose(B, A.call, `PAT over OHF from ${B.call}`, `Live test ${stamp} UTC, the reply ${B.call} -> ${A.call}.\n73`);
    await A.page.evaluate(call => { const t = document.getElementById("patTarget"); t.value = call; t.dispatchEvent(new Event("input")); document.getElementById("patKind").value = "p2p"; document.getElementById("patKind").dispatchEvent(new Event("change")); }, B.call);
    const why = await A.page.evaluate(() => document.getElementById("patConnect").disabled ? document.getElementById("patConnect").title : "");
    if (why && !/Call, send/.test(why)) throw new Error("CONNECT & EXCHANGE disabled: " + why);
    const t0 = Date.now();
    log("A: CONNECT & EXCHANGE ->", B.call);
    await A.page.evaluate(() => document.getElementById("patConnect").click());
    let last = "", done = false;
    while (Date.now() - t0 < TIMEOUT) {
      const a = await linkInfo(A), b = await linkInfo(B);
      const line = `A ${a.state} ${a.gear || "-"} "${a.progress}" | B ${b.state} ${b.gear || "-"} "${b.progress}"`;
      if (line !== last) { log(line); last = line; }
      if (a.ended && a.state === "IDLE") { done = true; break; }
      await sleep(2000);
    }
    result.seconds = Math.round((Date.now() - t0) / 1000);
    if (!done) { log("timeout; stopping"); await A.page.evaluate(() => document.getElementById("patStop").click()); await sleep(5000); }
    result.aProgress = (await linkInfo(A)).progress; result.bProgress = (await linkInfo(B)).progress;
    result.aInbox = await inbox(A); result.bInbox = await inbox(B);
    result.aCounts = await A.page.evaluate(() => PatStore.counts()); result.bCounts = await B.page.evaluate(() => PatStore.counts());
    const okAB = result.bInbox.some(m => m.subject === `PAT over OHF from ${A.call}`);
    const okBA = result.aInbox.some(m => m.subject === `PAT over OHF from ${B.call}`);
    log(`RESULT ${okAB && okBA ? "PASS" : "FAIL"}: ${A.call}->${B.call} ${okAB ? "delivered" : "MISSING"}, ${B.call}->${A.call} ${okBA ? "delivered" : "MISSING"}, ${result.seconds} s`);
    log("A counts", JSON.stringify(result.aCounts), "| B counts", JSON.stringify(result.bCounts));
    for (const st of [A, B]) fs.writeFileSync(path.join(OUT, `report-${st.name}.json`), JSON.stringify(await st.page.evaluate(() => OhfPage.buildReport()), null, 1));
    result.pass = okAB && okBA;
  } catch (e) {
    log("ERROR", e && e.stack || e);
    result.error = String(e && e.message || e);
  } finally {
    fs.writeFileSync(path.join(OUT, "result.json"), JSON.stringify(result, null, 1));
    await cleanup("end");
    log("output in", OUT);
    process.exit(result.pass ? 0 : 1);
  }
})();
