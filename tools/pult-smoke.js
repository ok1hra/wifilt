#!/usr/bin/env node
"use strict";

// data/pult.js in a real browser, with a real mouse: every DATA page, without its
// own scripts -- what is tested is the layout alone, and nothing here can reach a
// radio. The pages' own smokes cover pult.js together with them.
// PULT_SHOTS=dir keeps pictures of the desktop layout.

const http = require("http"), fs = require("fs"), path = require("path");
const {browser, sleep} = require("./smoke-browser.js");
const root = path.resolve(__dirname, "..");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};
const PAGES = ["data", "wspr", "rtty", "jtty", "ohf", "mercury"];
const checks = [];
const check = (name, ok, detail) => { checks.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== undefined ? " -- " + JSON.stringify(detail) : ""}`); };

const server = http.createServer((request, response) => {
  const name = new URL(request.url, "http://x").pathname.slice(1), file = path.join(root, "data", name);
  if (!/^[\w.-]+$/.test(name) || !fs.existsSync(file)) return response.writeHead(404).end();
  let body = fs.readFileSync(file);
  if (name.endsWith(".html")) body = body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, m => m.includes('"/pult.js') ? m : "");
  response.writeHead(200, {"Content-Type": mime[path.extname(name)] || "application/octet-stream", "Cache-Control": "no-store"});
  response.end(body);
});

const at = sel => `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [Math.round(r.left+Math.min(60,r.width/2)),Math.round(r.top+Math.min(14,r.height/2)),Math.round(r.width),Math.round(r.height)]})()`;
const head = name => `[data-section="${name}"] > summary`;
const layout = "JSON.stringify(Pult.layout())";

(async () => {
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const b = await browser(), go = b.open;
  b.open = async page => {
    await go(`http://127.0.0.1:${server.address().port}/${page}.html`);
    await b.eval("[document.documentElement,document.body].forEach(e=>e.classList.remove('startup-pending'))");
  };
  const shots = process.env.PULT_SHOTS;
  if (shots) fs.mkdirSync(shots, {recursive: true});
  try {
    for (const page of PAGES) {
      await b.size(1440, 900); await b.open(page);
      const r = await b.eval(`(()=>{
        const S=[...document.querySelectorAll("main details.compact-section[data-section]")], on=S.filter(d=>!d.hidden&&d.getClientRects().length);
        const named=document.querySelector("main").dataset.pult.split(/[|+,]/).filter(Boolean);
        const navNames=document.querySelector("main").dataset.pultNav.split(";").flatMap(v=>v.split(":")[2].split(","));
        const known=S.map(d=>d.dataset.section).filter(n=>n!=="spectrum");
        return {named:named.slice().sort().join()===known.slice().sort().join(), nav:navNames.every(n=>known.includes(n)),
          blank:[...document.querySelectorAll(".pult-block:not(.shut,[hidden])")].filter(x=>x.getBoundingClientRect().height<110).map(x=>x.textContent.trim().slice(0,20)).concat(on.filter(d=>d.getBoundingClientRect().height<30||d.getBoundingClientRect().width<200).map(d=>d.dataset.section)),
          reach:known.filter(n=>{const d=S.find(x=>x.dataset.section===n);return !d.hidden&&!d.getClientRects().length&&!document.querySelector('.pult-tab[data-name="'+n+'"]')}),
          page:[document.documentElement.scrollHeight,innerHeight,document.documentElement.scrollWidth,innerWidth]}})()`);
      check(`${page}: data-pult names every section once`, r.named);
      check(`${page}: data-pult-nav names real sections`, r.nav);
      check(`${page}: desktop, every open block has a size`, !r.blank.length, r.blank);
      check(`${page}: desktop, every section is on screen or a tab`, !r.reach.length, r.reach);
      check(`${page}: desktop, the page itself does not scroll`, r.page[0] <= r.page[1] && r.page[2] <= r.page[3], r.page);
      if (shots) await b.shot(path.join(shots, page + ".png"));
      await b.size(390, 844); await sleep(60);
      const p = await b.eval(`(()=>{const seen=new Set(),nav=[...document.querySelectorAll(".pult-nav button")];const empty=[];
        for(const x of nav){x.click();const now=[...document.querySelectorAll("main details.compact-section[data-section]")].filter(d=>d.getClientRects().length&&d.dataset.section!=="spectrum");if(!now.length)empty.push(x.textContent);now.forEach(d=>seen.add(d.dataset.section))}
        nav[0].click();
        const all=[...document.querySelectorAll("main details.compact-section[data-section]")].filter(d=>!d.hidden&&d.dataset.section!=="spectrum").map(d=>d.dataset.section);
        return {lost:all.filter(n=>!seen.has(n)),empty,footer:getComputedStyle(document.querySelector(".js8-page-footer")).display}})()`);
      check(`${page}: phone, every section is in some view`, !p.lost.length && !p.empty.length, p);
    }

    // ---- moving blocks, JS8 ------------------------------------------------
    await b.size(1440, 900); await b.open("data");
    await b.eval("localStorage.clear()"); await b.open("data");
    const start = await b.eval(layout);
    const xy = async sel => (await b.eval(at(sel))).slice(0, 2);
    const body = async (sel, part) => b.eval(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).closest(".pult-block").getBoundingClientRect();return [Math.round(r.left+r.width/2),Math.round(r.top+r.height*${part})]})()`);
    await b.drag(await xy(head("traffic")), await body(head("reply"), 0.8), false);
    check("while dragging the target is outlined", await b.eval(`!!document.querySelector(".pult-mark:not([hidden])")&&document.querySelector(".pult-ghost").textContent==="Recent traffic"`));
    await b.mouse.up(); await sleep(40);
    check("dropped on the lower half: below that block, its old column closes", await b.eval(layout) === '[[],[["reply"],["traffic"]],' + start.slice(start.indexOf('[["stations"')), await b.eval(layout));
    check("and it did not fold on the way", await b.eval(`document.querySelector('[data-section="traffic"]').open`));
    check("the empty column gives its width away", await b.eval(`(()=>{const c=[...document.querySelectorAll(".pult-col")].map(x=>x.getBoundingClientRect().width);return c[0]===0&&c[1]>650})()`));
    check("Reset layout is offered", await b.eval(`!document.querySelector(".pult-reset").hidden`));
    await b.open("data");
    check("the layout survives a reload", /\[\["reply"\],\["traffic"\]\]/.test(await b.eval(layout)));
    const mark = await xy(head("traffic"));
    await b.drag(mark, [mark[0], mark[1] + 30], false);
    const empty = await b.eval(`(()=>{const r=document.querySelector(".pult-col.empty").getBoundingClientRect();return [r.left+r.width/2,r.top+100,r.width]})()`);
    check("an empty column opens as a target while dragging", empty[2] === 120, empty);
    for (let i = 0; i < 3; i++) await b.mouse.move(empty[0], empty[1] + i);
    await b.mouse.up(); await sleep(40);
    check("dropped there it has the column again", await b.eval(layout) === start, await b.eval(layout));
    await b.drag(await xy('.pult-tab[data-name="stations-map"]'), await body(head("traffic"), 0.9));
    check("a tab dragged out becomes a block", /^\[\[\["traffic"\],\["stations-map"\]\]/.test(await b.eval(layout)), await b.eval(layout));
    await b.drag(await xy(head("stations-map")), await xy(head("reply")));
    check("dropped on a header it joins as a tab and is the one shown", /\["reply","stations-map"\]/.test(await b.eval(layout)) &&
      await b.eval(`document.querySelector('[data-section="stations-map"]').open&&!document.querySelector('[data-section="reply"]').open`), await b.eval(layout));
    await b.drag(await xy('.pult-tab[data-name="stations-map"]'), await body('.pult-tab[data-name="stations"]', 0.9), false);
    await b.key("Escape"); await b.mouse.up();
    check("Esc gives the drag up", /\["reply","stations-map"\]/.test(await b.eval(layout)) && await b.eval(`!document.querySelector(".pult-ghost")`));
    await b.eval(`document.querySelector(".pult-reset").click()`);
    check("Reset layout puts it all back", await b.eval(layout) === start && await b.eval(`document.querySelector(".pult-reset").hidden`));
    await b.eval(`document.querySelector('${head("traffic")}').focus()`);
    await b.key("ArrowRight", ["Alt", "Shift"]);
    check("Alt+Shift+arrow moves a block from the keyboard", /^\[\[\],\[\["reply"\],\["traffic"\]\]/.test(await b.eval(layout)), await b.eval(layout));
    check("and the focus goes with it", await b.eval(`document.activeElement.parentElement.dataset.section==="traffic"`));
    await b.eval(`document.querySelector(".pult-reset").click()`);

    // ---- opening, folding, notices ----------------------------------------
    const xyT = await xy(head("traffic"));
    await b.mouse.click(...xyT); await sleep(60);
    check("a plain click still folds a block", await b.eval(`!document.querySelector('[data-section="traffic"]').open&&document.querySelector('[data-section="traffic"]').closest(".pult-block").getBoundingClientRect().height<45`));
    await b.eval(`Pult.notice("traffic")`);
    check("a message for us unfolds the traffic", await b.eval(`document.querySelector('[data-section="traffic"]').open`));
    await b.eval(`document.querySelector('[data-section="settings"]').open=true`); await sleep(30);
    check("details.open = true selects the tab", await b.eval(`document.querySelector('.pult-tab[aria-selected=true]').dataset.name==="settings"&&!document.querySelector('[data-section="stations"]').open`));
    await b.eval(`Pult.notice("inbox")`);
    check("a notice marks the tab and switches nothing", await b.eval(`document.querySelector('.pult-tab[data-name="inbox"]').classList.contains("noticed")&&document.querySelector('[data-section="settings"]').open`));
    await b.eval(`document.getElementById("messageInput").value="HALF A SENTENCE";Pult.select("stations")`);
    check("what was being typed survives a move", await b.eval(`Pult.move("reply",0);document.getElementById("messageInput").value==="HALF A SENTENCE"`));
    await b.eval(`document.querySelector(".pult-reset").click()`);
    check("the message field is on screen", await b.eval(`(()=>{const r=document.getElementById("messageInput").getBoundingClientRect();return r.height>20&&r.bottom<innerHeight})()`));
    await b.size(820, 1180); await sleep(60);
    check("tablet: one column in the order of the page", await b.eval(`!document.querySelector(".pult")&&[...document.querySelectorAll("#js8Interface > details")].map(d=>d.dataset.section).join()==="spectrum,reply,traffic,stations,inbox,stations-map,telemetry,settings,timing"`));
    await b.size(390, 844); await sleep(60);
    await b.eval(`Pult.reveal(document.getElementById("messageInput"))`);
    check("phone: reveal() goes to the view", await b.eval(`document.querySelector(".pult-nav [aria-current]").textContent==="Session"`));
    await b.eval(`Pult.notice("traffic")`);
    check("phone: a notice stays where the operator is", await b.eval(`document.querySelector(".pult-nav [aria-current]").textContent==="Session"&&document.querySelector(".pult-nav button").classList.contains("noticed")`));
    await b.size(1440, 900); await sleep(60);
    check("back on a desktop the columns are there", await b.eval(layout) === start);
    await b.eval(`localStorage.setItem("wifilt.pult._data",'[[{"tabs":["gone","reply"]}],[],[{"tabs":["reply","inbox"]}]]')`); await b.open("data");
    check("a layout from another release keeps every section reachable", await b.eval(`Pult.layout().flat(2).sort().join()==="inbox,reply,settings,stations,stations-map,telemetry,timing,traffic"`), await b.eval(layout));
    await b.eval(`localStorage.setItem("wifilt.pult._data",'{"x":')`); await b.open("data");
    check("a damaged one falls back to the standard", await b.eval(layout) === start);
    check("nothing threw", !b.errors.length, b.errors);
  } catch (error) { check("the script ran to the end", false, String(error.stack)); }
  await b.close(); server.close();
  const bad = checks.filter(x => !x).length;
  console.log(`PULT SMOKE ${bad ? "FAIL" : "PASS"} ${checks.length - bad}/${checks.length}`);
  process.exitCode = bad ? 1 : 0;
})();
