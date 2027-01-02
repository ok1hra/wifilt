#!/usr/bin/env node
"use strict";

// QRPlog's two layouts: the quiet entry row on a desktop, and the phone with the
// entry at the top and the newest QSO under it. A fake /state, no radio.

const http = require("http"), fs = require("fs"), path = require("path");
const {browser, sleep} = require("./smoke-browser.js");
const root = path.resolve(__dirname, "..");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
const checks = [];
const check = (name, ok, detail) => { checks.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== undefined ? " -- " + JSON.stringify(detail) : ""}`); };
const state = {connected: true, catHealthy: true, lanStatus: "linked", radioTransport: "lan", frequency: 14025000, mode: "CW",
  transceiverType: "IC-705", radioName: "IC-705", tx: false, fwRev: "20270101", power: true, dxcConnected: false};
const server = http.createServer((request, response) => {
  const name = new URL(request.url, "http://x").pathname.slice(1), file = path.join(root, "data", name);
  const json = body => { response.writeHead(200, {"Content-Type": "application/json"}); response.end(JSON.stringify(body)); };
  if (name === "state") return json(state);
  if (name === "dxcinfo") return json({locator: "JO70", call: "OK1HRA"});
  if (name === "log-config") return json({trx1Label: "TRX1", trx2Label: "TRX2", trx3Label: "TRX3", trx2enabled: true, trx3enabled: false, blockedDxcc: ""});
  if (/^[\w.-]+\.(html|css|js)$/.test(name) && fs.existsSync(file)) {
    response.writeHead(200, {"Content-Type": mime[path.extname(name)], "Cache-Control": "no-store"});
    return response.end(fs.readFileSync(file));
  }
  response.writeHead(404).end();
});
// n QSOs straight onto the screen: Enter in the form would send a macro.
const rows = (from, to) => `for(let i=${from};i<=${to};i++)appendJournalRow({id:i,logId:"x",call:"DL"+i+"AA",qsoNumber:i,qsoDateUtc:"2027-01-01",timeOnUtc:"12:00",mode:"CW"},i)`;
const box = sel => `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {t:r.top,b:r.bottom,l:r.left,r:r.right,w:r.width,h:r.height}})()`;

(async () => {
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const b = await browser(), url = `http://127.0.0.1:${server.address().port}/log.html`;
  const SHOTS = process.env.LOG_SHOTS;
  const type = call => b.eval(`(()=>{const i=document.getElementById("inpCall");i.focus();i.value="${call}";i.dispatchEvent(new Event("input",{bubbles:true}))})()`);
  const inView = async n => { const r = await b.eval(box(`.qso-row[data-qso-id="${n}"]`)), j = await b.eval(box("#logJournalBody")); return r.t >= j.t - 1 && r.b <= j.b + 1; };
  try {
    await b.size(1440, 900); await b.open(url); await sleep(900);
    await type("DL5XYZ"); await sleep(600);
    const who = await b.eval(`(()=>{const t=[...document.querySelectorAll(".log-statusbar,.log-input-row,.log-msg-line")].map(e=>e.innerText).join(" ");return {country:t.split("Germany").length-1,az:t.split("\u00b0").length-1,arrow:getComputedStyle(document.getElementById("azIndicator")).visibility}})()`);
    check("desktop: country and azimuth are said once, the arrow points", who.country === 1 && who.az === 1 && who.arrow === "visible", who);
    const [arrow, field] = [await b.eval(box("#azIndicator")), await b.eval(box("#inpCall"))];
    check("desktop: the arrow is in front of Call", arrow.r <= field.l && arrow.t < field.b && arrow.b > field.t, {arrow, field});
    await type(""); await sleep(600);
    check("and goes with the call", await b.eval(`getComputedStyle(document.getElementById("azIndicator")).visibility==="hidden"&&document.getElementById("sbDxccGroup").style.display==="none"`));
    check("and Call stays where it was", Math.abs((await b.eval(box("#inpCall"))).l - field.l) < 1);
    await b.eval(rows(1, 60)); await b.eval("JournalBottom.pin()"); await sleep(60);
    check("desktop: the newest QSO is the last row, in view", await inView(60) && (await b.eval(box('.qso-row[data-qso-id="60"]'))).t > (await b.eval(box('.qso-row[data-qso-id="59"]'))).t);
    const wide = await b.eval(`["btnOpenLog","btnMacros","btnHelp","btnGitSync","btnGitSyncCfg","chkGlobalSearch","btnCallQ","btnNrQ","btnRunMode","btnTrx1","btnTrx2"].filter(i=>!document.getElementById(i).getClientRects().length)`);
    check("desktop: every button is there", !wide.length, wide);

    await b.size(390, 844, true); await b.open(url); await sleep(900);
    await b.eval(rows(1, 60)); await b.eval("JournalBottom.pin()"); await sleep(60);
    const [entry, journal, bar, top] = [await b.eval(box(".log-input-row")), await b.eval(box("#logJournal")), await b.eval(box(".log-btn-bar")), await b.eval(box('.qso-row[data-qso-id="60"]'))];
    check("phone: entry, journal, buttons from the top down", entry.b <= journal.t && journal.b <= bar.t + 1 && bar.b <= 845, {entry, journal, bar});
    check("phone: the newest QSO is the first row", await inView(60) && top.t < (await b.eval(box('.qso-row[data-qso-id="59"]'))).t);
    const call = (await b.eval(box("#inpCall"))).t;
    await type("DL5XYZ"); await sleep(600);
    await b.eval(`document.body.classList.add("kbd-open")`);
    const kbd = await b.eval(`[document.querySelector(".log-input-row"),document.getElementById("logJournal"),document.querySelector(".log-btn-bar")].map(e=>e.getBoundingClientRect().top)`);
    check("phone: the keyboard changes no order", kbd[0] < kbd[1] && kbd[1] < kbd[2], kbd);
    await b.eval(`document.body.classList.remove("kbd-open")`); await type(""); await sleep(600);
    check("phone: Call is where it was", Math.abs((await b.eval(box("#inpCall"))).t - call) < 1);
    await b.eval(rows(61, 61)); await b.eval("JournalBottom.isStuck()&&JournalBottom.pin()"); await sleep(60);
    check("phone: a new QSO comes in at the top", await inView(61) && !(await b.eval(`document.getElementById("logJournalBody").scrollTop>0`)));
    await b.eval(`document.getElementById("logJournalBody").scrollTop+=400`); await sleep(80);
    check("phone: reading older ones is not 'at the newest'", await b.eval("JournalBottom.isStuck()") === false);
    await b.eval("JournalBottom.pin()"); await sleep(80);
    check("phone: back at the newest it is", await b.eval("JournalBottom.isStuck()") === true);
    check("phone: palettes end above the buttons, under the entry", Math.abs(await b.eval("paletteFloor()") - bar.t) < 2);
    const fits = await b.eval(`[...document.querySelectorAll(".log-btn-bar button")].filter(x=>x.getClientRects().length).map(x=>[x.id,x.getBoundingClientRect().right,x.getBoundingClientRect().height])`);
    check("phone: the buttons fit, none under 44 px", fits.length >= 4 && fits.every(f => f[1] <= 390 && f[2] >= 44), fits);

    // what the bar lost is behind "..."
    await b.eval(`(()=>{const g=document.getElementById("btnGitSync");g.textContent="GIT LOG SYNC (3)";g.classList.add("gs-incoming")})()`); await sleep(30);
    check("phone: sync that wants attention puts a dot on the menu", await b.eval(`document.getElementById("btnMore").classList.contains("more-news")`));
    await b.eval(`document.getElementById("btnMore").click()`);
    if (SHOTS) { fs.mkdirSync(SHOTS, {recursive: true}); await b.shot(path.join(SHOTS, "more.png")); }
    const more = await b.eval(`[...document.querySelectorAll("#moreModal [data-more]")].filter(x=>x.getClientRects().length).map(x=>x.dataset.more)`);
    for (const id of ["btnOpenLog", "btnMacros", "btnGitSync", "btnGitSyncCfg", "btnHelp", "chkGlobalSearch"]) check(`phone: the menu has ${id}`, more.includes(id), more);
    check("phone: with the button's own text", await b.eval(`document.querySelector('[data-more="btnGitSync"]').textContent==="GIT LOG SYNC (3)"`));
    await b.eval(`document.querySelector('[data-more="chkGlobalSearch"]').click()`);
    check("phone: 'all logs' switches from the menu", await b.eval(`document.getElementById("chkGlobalSearch").checked`));
    await b.eval(`document.getElementById("btnMore").click();document.querySelector('[data-more="btnHelp"]').click()`);
    check("phone: an item opens what its button opened", await b.eval(`document.getElementById("moreModal").classList.contains("lm-hidden")&&!document.getElementById("helpModal").classList.contains("lm-hidden")`));
    check("nothing threw", !b.errors.length, b.errors);
  } catch (error) { check("the script ran to the end", false, String(error.stack)); }
  await b.close(); server.close();
  const bad = checks.filter(x => !x).length;
  console.log(`LOG LAYOUT SMOKE ${bad ? "FAIL" : "PASS"} ${checks.length - bad}/${checks.length}`);
  process.exitCode = bad ? 1 : 0;
})();
