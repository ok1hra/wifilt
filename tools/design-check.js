#!/usr/bin/env node
"use strict";
// Renders the pages from this checkout's data/ and measures what a person would
// notice: overflow, clipped or overlapping controls, small touch targets, tiny
// type, weak contrast, script errors. Run it through tools/design-check.sh,
// which puts it in a network namespace of its own.
//
// Errors fail the run. Warnings are counted; --baseline compares the counts
// with an earlier report and fails when any page got worse; --strict fails on
// any warning.
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const {spawn} = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = k => { const i = args.indexOf(k); if (i < 0) return false; args.splice(i, 1); return true; };
const OUT = path.resolve(opt("--out", path.join(ROOT, "build", "design-check")));
const BASELINE = opt("--baseline", "");
const TOKENS = opt("--tokens", "");       // a sheet added after ui.css: try another palette
const TRY = opt("--try", "");             // a folder of files added to the end of those in data/: a sample
const SETTLE = +opt("--settle", "6000");   // ms: the radio link has to come up
const JOBS = +opt("--jobs", "6");
const STRICT = flag("--strict");
const wantViews = opt("--views", "phone,tablet,desktop").split(",");

function loadPuppeteer() {
  const tries = [process.env.PUPPETEER_CORE, "puppeteer-core", "puppeteer",
    path.join(os.homedir(), "claude/kicanvas/node_modules/puppeteer-core")].filter(Boolean);
  for (const t of tries) { try { return require(t); } catch (_) {} }
  console.error("ERROR: puppeteer-core not found; set PUPPETEER_CORE"); process.exit(2);
}
const puppeteer = loadPuppeteer();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const VIEWS = {
  small:   {width: 360, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2},
  phone:   {width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2},
  land:    {width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2},
  tablet:  {width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 1},
  desktop: {width: 1440, height: 900, deviceScaleFactor: 1},
  wide:    {width: 1920, height: 1080, deviceScaleFactor: 1},
};
// Every page is audited twice: as it opens, and (".open") with every section
// unfolded. prepare() runs before the first, more() names further states to
// photograph; both only ever click what cannot key a transmitter.
const closeHelp = async page => { await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach(d => d.close())); await sleep(300); };
const tap = sel => async page => { await page.evaluate(s => document.querySelector(s)?.click(), sel); await sleep(500); };
const PAGES = {
  log: {url: "/log.html"}, dxc: {url: "/dxc.html"}, data: {url: "/data.html"},
  rtty: {url: "/rtty.html"}, jtty: {url: "/jtty.html"}, ohf: {url: "/ohf.html"},
  wspr: {url: "/wspr.html"}, mercury: {url: "/mercury.html"}, time: {url: "/time.html"}, setup: {url: "/setup.html"},
  datasync: {url: "/datasync.html"}, bd: {url: "/bd.html"}, update: {url: "/update.html"},
  watch: {url: "/watch.html"},
};
// Add-ons (addons/<name>/data, an optional checkout): their pages are checked too.
const ADDONS = process.env.WIFILT_NO_ADDONS !== "1" && fs.existsSync(path.join(ROOT, "addons")) ? fs.readdirSync(path.join(ROOT, "addons"))
  .map(n => path.join(ROOT, "addons", n, "data")).filter(d => fs.existsSync(d)) : [];
for (const d of ADDONS) for (const f of fs.readdirSync(d)) if (f.endsWith(".html")) PAGES[f.slice(0, -5)] ??= {url: "/" + f};
for (const p of ["data", "wspr", "mercury"]) if (PAGES[p]) Object.assign(PAGES[p], {prepare: closeHelp, more: {freq: tap("#trxFrequency"), table: tap("#freqTimetableButton"), plan: tap("#planButton")}});
for (const p of ["rtty", "jtty", "ohf"]) PAGES[p].more = {freq: tap("#trxFrequency"), plan: tap("#planButton")};
Object.assign(PAGES.log, {prepare: seedLog, more: {nav: tap(".nav-pick"), logs: tap("#btnOpenLog"), macros: tap("#btnMacros"), help: tap("#btnHelp")}});
PAGES.dxc.more = {bar: tap("#barToggle"), mode: tap("#modeFilterBtn")};
// A demo log straight into IndexedDB: Enter in the form would send a macro.
async function seedLog(page) {
  await require("./manual-shots/00-seed.js")[0].prepare(page);
  await page.reload({waitUntil: "domcontentloaded"}); await sleep(3000);
}
const pages = args.length ? args : Object.keys(PAGES);
for (const p of pages) if (!PAGES[p]) { console.error("unknown page: " + p + " (" + Object.keys(PAGES).join(" ") + ")"); process.exit(2); }

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "wifilt-design-"));
const children = [];
function start(cmd, argv, log) {
  const out = fs.openSync(path.join(WORK, log), "w");
  const c = spawn(cmd, argv, {stdio: ["ignore", out, out]}); children.push(c); return c;
}
function cleanup() { for (const c of children) try { c.kill("SIGTERM"); } catch (_) {} fs.rmSync(WORK, {recursive: true, force: true}); }
process.on("exit", cleanup);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));

// The server prefers x.gz, and those are build output that may be older than
// the source being worked on: serve a tree without them. (.br stays: the JS8
// assets exist only that way.)
function linkTree(from, to) {
  fs.mkdirSync(to, {recursive: true});
  for (const f of fs.readdirSync(from)) if (!/\.(gz|min)$/.test(f)) fs.symlinkSync(path.join(from, f), path.join(to, f));
}
function config(dir, radioIp, dxcPort) {
  fs.mkdirSync(dir, {recursive: true});
  const e = Buffer.alloc(360, 0xff); e[0] = 0;            // station mode
  const put = (at, len, s) => e.write(s, at);
  put(137, 64, "127.0.0.1\0"); e.writeUInt16LE(dxcPort, 201); put(203, 16, "OK1TEST\0"); put(219, 6, "JN79NX");
  fs.writeFileSync(path.join(dir, "eeprom.bin"), e);
  const off = {enabled: false, connection: "trxnet", civaddr: "00", netid: "FF", lanip: "", lanuser: "", lanpass: "", model: ""};
  fs.writeFileSync(path.join(dir, "radio-config.json"), JSON.stringify({version: 1,
    trx1: {enabled: true, connection: "lan", civaddr: "A4", netid: "FF", lanip: radioIp, lanuser: "t", lanpass: "t", model: ""}, trx2: off, trx3: off}));
}
const portOpen = host => new Promise(r => { const s = net.connect(80, host, () => { s.destroy(); r(true); }); s.on("error", () => r(false)); });

// ---- runs in the page ------------------------------------------------------
function audit({touch}) {
  const out = [], W = document.documentElement.clientWidth;
  const add = (level, rule, el, note) => out.push({level, rule, el: el ? name(el) : "", note});
  const name = el => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") +
    (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "") +
    " \"" + (el.textContent || el.value || "").trim().replace(/\s+/g, " ").slice(0, 24) + "\"";
  const visible = el => {
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
    return el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}) ? r : null;
  };
  // Inside a box that scrolls or clips sideways, being wider than the screen is
  // that box's business -- as long as the box itself fits.
  const scroller = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const o = getComputedStyle(p).overflowX; if (o !== "visible") return p; } return null; };
  const se = document.scrollingElement;
  if (se.scrollWidth > W + 1) add("error", "page-overflow", null, se.scrollWidth + " px in " + W);
  const all = [...document.body.querySelectorAll("*")].filter(e => !e.closest("svg *, .__mshot, iframe"));
  const boxes = new Map(); for (const e of all) { const r = visible(e); if (r) boxes.set(e, r); }
  const CTL = "button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab]";
  const ctl = [...boxes.keys()].filter(e => e.matches(CTL));
  for (const [e, r] of boxes) {
    const cs = getComputedStyle(e);
    if ((r.right > W + 1 || r.left < -1) && !scroller(e) && cs.pointerEvents !== "none" && !boxes.get(e.parentElement)?.__bad) {
      add("error", "off-screen", e, Math.round(r.left) + ".." + Math.round(r.right)); r.__bad = true; }
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim());
    if (own && !e.matches("option,script,style")) {
      if (parseFloat(cs.fontSize) < 11) add("warn", "tiny-type", e, cs.fontSize);
      const fg = rgba(cs.color), bg = backdrop(e);
      if (bg) { const c = ratio(over(fg, bg), bg), px = parseFloat(cs.fontSize);
        const need = px >= 24 || (px >= 18.6 && +cs.fontWeight >= 700) ? 3 : 4.5;
        if (c < need && !e.closest(":disabled,[aria-disabled=true]")) add("warn", "contrast", e, c.toFixed(1) + " < " + need); }
    }
  }
  for (const e of all) if (e.matches("input[type=checkbox],input[type=radio]")) { const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if ((r.width < 10) !== (r.height < 10) && cs.opacity !== "0" && e.checkVisibility({checkVisibilityCSS: true})) add("error", "crushed-field", e, Math.round(r.width) + "x" + Math.round(r.height)); }
  for (const e of ctl) {
    const r = boxes.get(e), cs = getComputedStyle(e);
    if (e.matches("button,a,select") && e.scrollWidth > e.clientWidth + 2 && cs.overflowX !== "visible" && cs.textOverflow !== "ellipsis" && cs.display !== "inline")
      add("warn", "clipped-label", e, e.scrollWidth + " in " + e.clientWidth);
    if (e.matches("input:not([type=checkbox],[type=radio],[type=range],[type=file]),select,textarea") && r.width < 40) add("error", "crushed-field", e, Math.round(r.width) + " px wide");
    const box = scroller(e);
    if (box && !e.closest("[data-scroll-x]")) { const q = box.getBoundingClientRect(), o = getComputedStyle(box);
      if (r.right > q.right + 2 && r.left < q.right && !(/auto|scroll/.test(o.overflowX) && box.matches("table,.bd-wrap,.wrap,[class*=table],[class*=grid],[class*=wrap]"))) add("error", "cut-off", e, Math.round(r.right - q.right) + " px past its box"); }
    if (touch && cs.display !== "inline") {
      // A checkbox is as easy to hit as the label around it.
      const bare = e.matches("[type=checkbox],[type=radio]") && !e.closest("label");
      if (e.matches(".wakelock-dot:not([data-wakelock-state=needs-tap])")) continue;     // an indicator
      if (e.matches("[data-dense]")) continue;                    // a cell of a grid that is a picture first
      const t = e.matches("[type=checkbox],[type=radio]") && e.closest("label") ? e.closest("label").getBoundingClientRect() : r;
      if (t.height < (bare ? 24 : 34) || t.width < 24) add("warn", "touch-size", e, Math.round(t.width) + "x" + Math.round(t.height));
    }
  }
  // Two controls on top of each other: the upper one steals the lower one's tap.
  for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) {
    const a = ctl[i], b = ctl[j]; if (a.contains(b) || b.contains(a)) continue;
    if (a.type === "range" && b.type === "range") continue;       // two-thumb slider
    const r = boxes.get(a), s = boxes.get(b);
    const x = Math.min(r.right, s.right) - Math.max(r.left, s.left), y = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
    if (x <= 3 || y <= 3) continue;
    const layer = e => { for (let p = e; p && p !== document.body; p = p.parentElement) if (/fixed|sticky|absolute/.test(getComputedStyle(p).position)) return p; return null; };
    if (layer(a) !== layer(b)) continue;
    // Only what the scrolling boxes around them let through counts.
    const shown = e => {
      const k = boxes.get(e), v = {left: k.left, top: k.top, right: k.right, bottom: k.bottom};
      for (let p = scroller(e); p; p = scroller(p)) { const q = p.getBoundingClientRect(); v.left = Math.max(v.left, q.left); v.top = Math.max(v.top, q.top); v.right = Math.min(v.right, q.right); v.bottom = Math.min(v.bottom, q.bottom); }
      return v;
    };
    const p = shown(a), q = shown(b);
    if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3) add("error", "overlap", a, "with " + name(b));
  }
  return out;
  function rgba(s) { const m = s.match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : [0, 0, 0, 0]; }
  function over(f, b) { return [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1); }
  function backdrop(e) { const stack = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p);
    if (s.backgroundImage !== "none" && p !== document.body) return null; const c = rgba(s.backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] === 1) break; }
    return stack.reverse().reduce((b, c) => over(c, b), [0, 0, 0, 1]); }
  function lum(c) { return [0.2126, 0.7152, 0.0722].reduce((a, k, i) => { const v = c[i] / 255; return a + k * (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0); }
  function ratio(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
}

(async () => {
  const began = Date.now();
  fs.mkdirSync(OUT, {recursive: true});
  linkTree(path.join(ROOT, "data"), path.join(WORK, "data"));
  if (TOKENS) { const ui = path.join(WORK, "data/ui.css"), css = fs.readFileSync(ui, "utf8") + fs.readFileSync(TOKENS, "utf8");
    fs.unlinkSync(ui); fs.writeFileSync(ui, css); }
  if (TRY) for (const f of fs.readdirSync(TRY)) { const to = path.join(WORK, "data", f), was = fs.readFileSync(to, "utf8");
    fs.unlinkSync(to); fs.writeFileSync(to, was + "\n" + fs.readFileSync(path.join(TRY, f), "utf8")); }
  const dirs = ["--data-dir", path.join(WORK, "data")];
  ADDONS.forEach((d, i) => { linkTree(d, path.join(WORK, "addon" + i)); dirs.push("--data-dir", path.join(WORK, "addon" + i)); });
  // A server and a radio per picture: the DATA pages share one radio session,
  // so on a common server every page but the first shows "driven from
  // somewhere else" -- and would be checked with its content hidden.
  const serve = async n => {
    const host = "127.0.1." + (n + 1), radio = "127.0.2." + (n + 1), cfg = path.join(WORK, "cfg" + n);
    config(cfg, radio, 7300 + n);
    const procs = [start("python3", [path.join(ROOT, "tools/icom-lan-fake-radio.py"), "--ip", radio, "--seconds", "120"], "radio" + n + ".log"),
      start("python3", [path.join(ROOT, "tools/dxc-fake-cluster.py"), "--port", String(7300 + n), "--interval", "1", "--seconds", "120"], "dxc" + n + ".log"),
      start(process.env.WIFILT || path.join(ROOT, "native/build/wifilt"), [...dirs, "--config-dir", cfg, "--bind-ip", host, "--lan-port-base", String(51000 + n * 10)], "app" + n + ".log")];
    for (let i = 0; !(await portOpen(host)); i++) {
      if (i > 60 || procs[2].exitCode !== null) throw new Error("wifilt did not start: " + fs.readFileSync(path.join(WORK, "app" + n + ".log"), "utf8").slice(-1500));
      await sleep(150);
    }
    return {host, stop: () => procs.forEach(c => c.kill("SIGTERM"))};
  };
  const browser = await puppeteer.launch({executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--lang=en-US", "--hide-scrollbars", "--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"]});
  const report = {};
  const jobs = pages.flatMap(p => wantViews.map(v => [p, v]));
  let serial = 0;
  // Each job in its own context: one page's stored settings must not decide
  // how the next one looks.
  const work = async () => { for (let job; (job = jobs.shift());) {
    const [p, v] = job, view = VIEWS[v], key = p + "." + v, problems = [];
    let server = null;
    const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
    page.on("pageerror", e => problems.push({level: "error", rule: "script", el: "", note: String(e.message).slice(0, 160)}));
    page.on("dialog", d => d.dismiss().catch(() => {}));
    try {
      await page.setViewport(view);
      server = await serve(serial++);
      await page.goto("http://" + server.host + PAGES[p].url, {waitUntil: "domcontentloaded", timeout: 20000});
      await sleep(SETTLE);
      if (PAGES[p].prepare) await PAGES[p].prepare(page);
      const look = async (state, full) => {
        const found = await page.evaluate(audit, {touch: !!view.hasTouch});
        const seen = new Set(problems.map(x => x.rule + x.el));       // once per element, not per state
        problems.push(...found.filter(x => !seen.has(x.rule + x.el)).map(x => ({...x, state})));
        const file = path.join(OUT, key + (state ? "." + state : "") + ".png");
        await page.screenshot({path: file, fullPage: !!full});
      };
      await look("");
      for (const [state, act] of Object.entries(PAGES[p].more || {})) {
        await act(page); await look(state);
        await page.keyboard.press("Escape"); if (!/log/.test(p)) await act(page).catch(() => {}); await page.keyboard.press("Escape"); await page.evaluate(() => document.querySelectorAll(".lm-close,.hk-close").forEach(b => b.checkVisibility() && b.click())); await closeHelp(page);
      }
      await page.evaluate(() => document.querySelectorAll("main details, body > details, .data-page details").forEach(d => { d.open = true; }));
      await sleep(900); await look("open", true);
    } catch (e) { problems.push({level: "error", rule: "render", el: "", note: e.message}); }
    report[key] = problems; await ctx.close(); if (server) server.stop();
  } };
  await Promise.all(Array.from({length: JOBS}, work));
  await browser.close();
  const count = (list, f) => list.filter(f).length;
  let errors = 0, warns = 0, worse = [];
  const base = BASELINE ? JSON.parse(fs.readFileSync(BASELINE, "utf8")) : null;
  for (const key of Object.keys(report).sort()) {
    const list = report[key], rules = {};
    for (const x of list) rules[x.rule] = (rules[x.rule] || 0) + 1;
    const e = count(list, x => x.level === "error"), w = list.length - e; errors += e; warns += w;
    console.log((e ? "FAIL " : w ? "warn " : "ok   ") + key.padEnd(18) + Object.entries(rules).map(([k, n]) => k + "=" + n).join(" "));
    for (const x of list.filter(x => x.level === "error").slice(0, 6)) console.log("       " + (x.state ? "[" + x.state + "] " : "") + x.rule + " " + x.el + " " + x.note);
    if (base && base[key]) for (const rule in rules) { const was = count(base[key], x => x.rule === rule); if (rules[rule] > was) worse.push(key + " " + rule + " " + was + " -> " + rules[rule]); }
  }
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 1));
  fs.mkdirSync(path.join(ROOT, "build/design-check"), {recursive: true});
  fs.writeFileSync(path.join(ROOT, "build/design-check/.last-run"), "");     // design-hook.js
  console.log(`\n${errors} errors, ${warns} warnings, ${Math.round((Date.now() - began) / 1000)} s; pictures and report.json in ${OUT}`);
  if (worse.length) console.log("WORSE THAN BASELINE:\n  " + worse.join("\n  "));
  process.exit(errors || worse.length || (STRICT && warns) ? 1 : 0);
})();
