// See time-page-native-check.sh, which starts this in its own network namespace.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const {spawn, execFileSync} = require("child_process");
const ROOT = path.join(__dirname, "..");
const at = process.argv.indexOf("--out"), OUT = at > 0 ? path.resolve(process.argv[at + 1]) : "";
const puppeteer = (() => {
  for (const t of [process.env.PUPPETEER_CORE, "puppeteer-core", "puppeteer", path.join(os.homedir(), "claude/kicanvas/node_modules/puppeteer-core")])
    try { if (t) return require(t); } catch (_) {}
  console.error("ERROR: puppeteer-core not found; set PUPPETEER_CORE"); process.exit(2);
})();
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "wifilt-time-")), children = [];
const start = (cmd, argv, log, env) => {
  const out = fs.openSync(path.join(WORK, log), "w"), c = spawn(cmd, argv, {stdio: ["ignore", out, out], env: {...process.env, ...env}});
  children.push(c); return c;
};
process.on("exit", () => { for (const c of children) try { c.kill("SIGKILL"); } catch (_) {} fs.rmSync(WORK, {recursive: true, force: true}); });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; console.log((ok ? "ok    " : "FAIL  ") + what); };

const HOST = "127.0.1.1", RADIO = "127.0.2.1", START = 14074000;
// What is on the air: the true time is 37.25 s ahead of this computer.
const AHEAD = 37250, LATE = 40;            // ms; LATE = the page's estimate of the receiver
const AIR = {77500: ["dcf77", 62], 60000: ["msf", 50], 162000: ["als162", 47], 225000: ["pcsk225", 50]};
const TimeDsp = require(path.join(ROOT, "data/time-dsp.js"));
const truth = () => Date.now() + AHEAD;

const get = (p, method = "GET", body = "") => new Promise((done, bad) => {
  const r = http.request({host: HOST, path: p, method, headers: body ? {"Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(body)} : {}}, a => {
    let t = ""; a.on("data", d => t += d).on("end", () => done({status: a.statusCode, text: t, json: (() => { try { return JSON.parse(t); } catch (_) { return null; } })()}));
  }).on("error", bad); r.end(body);
});

(async () => {
  execFileSync("cc", ["-O2", "-I" + path.join(ROOT, "third_party/ionospotter-time"), "-o", path.join(WORK, "gen"), path.join(ROOT, "tools/time-signal-gen.c"),
    path.join(ROOT, "third_party/ionospotter-time/timesig_synth.c"), path.join(ROOT, "third_party/ionospotter-time/timesig_dec.c"), "-lm"]);
  // clock_settime(): refused, or with the file there, caught and remembered
  fs.writeFileSync(path.join(WORK, "fake.c"), `#define _GNU_SOURCE
#include <time.h>
#include <errno.h>
#include <unistd.h>
#include <stdio.h>
#include <sys/syscall.h>
static long long off;
int clock_gettime(clockid_t c, struct timespec *t) { int r = syscall(SYS_clock_gettime, c, t); if (!r && c == CLOCK_REALTIME) { long long n = t->tv_sec * 1000000000LL + t->tv_nsec + off; t->tv_sec = n / 1000000000; t->tv_nsec = n % 1000000000; } return r; }
int clock_settime(clockid_t c, const struct timespec *t) { struct timespec n; if (access("${WORK}/allow", F_OK)) { errno = EPERM; return -1; }
  syscall(SYS_clock_gettime, c, &n); off = (t->tv_sec - n.tv_sec) * 1000000000LL + t->tv_nsec - n.tv_nsec;
  FILE *f = fopen("${WORK}/set", "w"); fprintf(f, "%.3f", off / 1e6); fclose(f); return 0; }
`);
  execFileSync("cc", ["-shared", "-fPIC", "-O2", "-o", path.join(WORK, "fake.so"), path.join(WORK, "fake.c")]);
  const cfg = path.join(WORK, "cfg"), data = path.join(WORK, "data");
  fs.mkdirSync(cfg); fs.mkdirSync(data);
  for (const f of fs.readdirSync(path.join(ROOT, "data"))) if (!/\.(gz|min)$/.test(f)) fs.symlinkSync(path.join(ROOT, "data", f), path.join(data, f));
  const e = Buffer.alloc(360, 0xff); e[0] = 0; e.write("127.0.0.1\0", 137); e.writeUInt16LE(7300, 201); e.write("OK1TEST\0", 203); e.write("JN79NX", 219);
  fs.writeFileSync(path.join(cfg, "eeprom.bin"), e);
  const off = {enabled: false, connection: "trxnet", civaddr: "00", netid: "FF", lanip: "", lanuser: "", lanpass: "", model: ""};
  fs.writeFileSync(path.join(cfg, "radio-config.json"), JSON.stringify({version: 1, trx1: {enabled: true, connection: "lan", civaddr: "A4", netid: "FF", lanip: RADIO, lanuser: "t", lanpass: "t", model: ""}, trx2: off, trx3: off}));
  const on = {};
  for (const hz in AIR) {
    const [key, cn0] = AIR[hz], s = TimeDsp.byKey(key);
    on[hz] = [key, cn0, LATE + TimeDsp.wayKm(TimeDsp.gridPos("JN79NX"), s) / 299.79 + s.late / 1000];
  }
  start("python3", [path.join(ROOT, "tools/time-fake-air.py"), "--ip", RADIO, "--freq", String(START), "--mode", "0"], "radio.log",
    {TIME_AIR: JSON.stringify({gen: path.join(WORK, "gen"), ahead: AHEAD, on})});
  start(path.join(ROOT, "native/build/wifilt"), ["--data-dir", data, "--config-dir", cfg, "--bind-ip", HOST, "--lan-port-base", "51000"], "app.log", {LD_PRELOAD: path.join(WORK, "fake.so")});
  for (let i = 0; ; i++) { try { await get("/clock"); break; } catch (_) { if (i > 60) throw new Error(fs.readFileSync(path.join(WORK, "app.log"), "utf8").slice(-1500)); await sleep(150); } }

  // ---- the endpoint without a page
  let c = (await get("/clock")).json;
  check(c && !c.active && Math.abs(c.os - Date.now()) < 50 && c.mono > 0, "GET /clock: inactive, the computer's time");
  check((await get("/clock", "POST", `token=nobody&mono=${c.mono}&utc=${c.utc}&station=X&os=0`)).status === 409, "POST /clock without the radio session is refused");
  check((await get("/time")).text.includes("time-page"), "/time serves the page");

  const browser = await puppeteer.launch({executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"]});
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", x => errors.push(x.message));
  page.on("console", m => { if (m.type() === "error" && !/favicon|404|ERR_NAME_NOT_RESOLVED|ERR_INTERNET/.test(m.text())) errors.push(m.text()); });
  // (no hasTouch: changing it reloads the page)
  const VIEWS = {desktop: {width: 1366, height: 768}, tablet: {width: 1194, height: 834}, tabletp: {width: 820, height: 1180}, phone: {width: 390, height: 844, deviceScaleFactor: 2}};
  const shots = async (name, tab) => {
    if (!OUT) return;
    fs.mkdirSync(OUT, {recursive: true});
    for (const v in VIEWS) {
      await page.setViewport(VIEWS[v]); await sleep(600);
      if (v !== "desktop") await page.evaluate(t => { const b = [...document.querySelectorAll("button,a")].find(x => x.checkVisibility() && x.textContent.trim() === t); if (b) b.click(); }, tab);
      await sleep(600); await page.screenshot({path: path.join(OUT, `${name}.${v}.png`)});
    }
    await page.setViewport(VIEWS.desktop); await sleep(300);
  };
  await page.setViewport(VIEWS.desktop);
  await page.goto(`http://${HOST}/time.html`, {waitUntil: "domcontentloaded"});
  const text = id => page.$eval("#" + id, x => x.textContent.trim());
  const wait = async (f, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(200); } check(false, what + " in time"); return false; };
  if (!await wait(() => page.$eval("#scan", b => !b.disabled), 20000, "SCAN can be pressed")) {
    console.log(await text("linkState"), await text("aud1State"), errors, fs.readFileSync(path.join(WORK, "app.log"), "utf8").slice(-1200));
    process.exit(1);
  }

  // ---- 1, 2: scan, the strongest is offered
  await page.click("#scan");
  await sleep(6000); await shots("scan", "Stations");
  await wait(async () => (await text("scan")) === "SCAN AGAIN", 60000, "the scan ends");
  const rows = await page.$$eval(".time-station", l => l.map(x => x.textContent.replace(/\s+/g, " ").trim()));
  console.log("      " + rows.join("\n      "));
  check(await page.$eval('[data-key="dcf77"]', x => x.getAttribute("aria-checked") === "true"), "the strongest, DCF77, is chosen: " + await text("scanNote"));
  check(rows.some(r => /RBU.*not heard/.test(r)), "RBU, silent here, is not heard");
  const db = rows.map(r => Number((/(\d+) dB/.exec(r) || [])[1] || 0));
  check(db[3] > 54 && db[3] < 65, `DCF77 is sent with 62 dB, measured ${db[3]}`);
  await shots("scanned", "Stations");

  // ---- 3: decoding
  await page.click("#decode");
  const began = Date.now();
  await wait(async () => (await page.$$eval("#steps .done", l => l.length)) >= 2, 60000, "the seconds are found");
  check(await page.$eval("#setClock", b => b.disabled), "the clock cannot be set before the time is confirmed");
  let told = "";
  await wait(async () => {
    const now = await page.evaluate(() => [...document.querySelectorAll("#steps .done")].map(x => x.textContent).join(" ") + " | " + document.getElementById("signalNote").textContent + " | " + document.getElementById("signalSummary").textContent);
    if (now !== told) console.log(`      ${Math.round((Date.now() - began) / 1000)} s: ${told = now}`);
    return page.$eval("#setClock", b => !b.disabled);
  }, 200000, "the time is confirmed");
  console.log(`      confirmed after ${Math.round((Date.now() - began) / 1000)} s, ${await text("doubt")}, the computer ${await text("hostOff")}`);
  check(/^37\.2\d s slow$|^37\.3\d s slow$/.test(await text("hostOff")), "the computer's clock is found 37.25 s slow");
  check((await page.$$eval("#fields > div", l => l.length)) >= 8, "the fields of the minute are shown");
  const face = async () => ({said: await page.$eval("#dial", x => x.getAttribute("aria-label")), is: new Date(truth()).toISOString().slice(11, 19)});
  const f = await face(); check(f.said.slice(0, 8) === f.is || Math.abs(Date.parse("2000-01-01T" + f.said.slice(0, 8) + "Z") - Date.parse("2000-01-01T" + f.is + "Z")) <= 1000, `the dial: ${f.said}, true ${f.is}`);
  await shots("locked", "Signal"); if (OUT) await shots("clock", "Clock");

  // ---- 4: WIFILT's own clock, then the computer's
  const apart = p => p.evaluate(() => Date.now() - WifiltClock.own());
  await page.click("#setClock");
  await wait(() => page.$eval("#internal", x => !x.hidden), 15000, "WIFILT's own clock runs");
  c = (await get("/clock")).json;
  check(c.active && c.source === "app" && Math.abs(c.utc - c.os - AHEAD) < 25, `refused by the system: own clock, ${(c.utc - c.os).toFixed(1)} ms ahead (${c.why})`);
  check(Math.abs(await apart(page) - AHEAD) < 25, "Date of this page follows it");
  const other = await browser.newPage();
  await other.goto(`http://${HOST}/log.html`, {waitUntil: "load"}); await sleep(1500);
  const o = await apart(other);
  check(Math.abs(o - AHEAD) < 25, `Date of QRPlog follows it: ${o.toFixed(0)} ms`);
  check(await other.evaluate(() => new Date() instanceof Date && new Date(0).getTime() === 0 && Date.UTC(2000, 0) === 946684800000 && typeof Date() === "string" && new Date(2020, 1, 3).getDate() === 3), "Date still is a Date");
  check(await other.evaluate(() => Boolean(document.querySelector(".topbar-clock"))), "the top bar says so");
  await page.bringToFront();
  await shots("own", "Clock");
  await page.click("#clockOff"); await sleep(1500);
  check(!(await get("/clock")).json.active && Math.abs(await apart(other)) < 5, "switched off everywhere");
  fs.writeFileSync(path.join(WORK, "allow"), "");
  await wait(() => page.$eval("#setClock", b => !b.disabled), 5000, "SET again");
  await page.click("#setClock");
  await wait(async () => fs.existsSync(path.join(WORK, "set")), 10000, "clock_settime is called");
  await sleep(800);
  const set = Number(fs.readFileSync(path.join(WORK, "set"), "utf8"));
  c = (await get("/clock")).json;
  check(Math.abs(set - AHEAD) < 25 && c.source === "os", `the computer's clock is set, by ${set.toFixed(1)} ms`);
  await sleep(5500);
  check(/right|ms (slow|fast)/.test(await text("hostOff")), "and is then right: " + await text("hostOff"));

  // ---- leaving gives the radio back
  await page.goto("about:blank"); await sleep(1500);
  const s = (await get("/state?radio=lan")).json;
  check(Number(s.frequency) === START, `left: the radio is back on ${s.frequency} ${s.mode}`);
  check(!errors.length, "no error on the page " + errors.slice(0, 4).join(" | "));
  await browser.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
