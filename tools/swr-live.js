#!/usr/bin/env node
"use strict";
// Run by tools/swr-native-check.sh: drives the SWR palette in headless Chrome
// against the native build and reads the fake radio's log.
const {spawn} = require("child_process"), fs = require("fs"), path = require("path");
const [base, radioLog, profile, shots] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, n = 0;
const check = (name, ok, d) => { n++; if (!ok) bad++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok || d === undefined ? "" : " -- " + JSON.stringify(d)}`); };
const until = async (fn, what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { try { const v = await fn(); if (v) return v; } catch (_) {} } throw new Error("timed out: " + what); };
const get = async p => (await fetch(base + p)).json();
const post = async (p, b) => { const r = await fetch(base + p, {method: "POST", body: JSON.stringify(b)}); return {code: r.status, ...(await r.json())}; };
const log = () => fs.readFileSync(radioLog, "utf8").split("\n");
const keys = () => log().filter(l => l.includes("TX ON")).map(l => l.match(/TX ON (\d+) mode (\w+) level (\d+) atu (\d) split (\d) dtx (\d)/).slice(1).map((v, i) => i === 1 ? v : Number(v)));
const receiving = () => { const t = log().filter(l => /-- TX O/.test(l)); return !t.length || t.pop().includes("TX OFF"); };
// the operator's settings, as the fake radio starts with them
const restored = async () => {
  const l = log(), last = re => { const m = l.filter(x => re.test(x)).pop(); return m && m.match(re)[1]; };
  const s = await until(async () => { const v = await get("/state"); return v.rfPower === 200 && v; }, "state");
  return receiving() && last(/frequency set to (\d+)/) === "14074000" && last(/switch 1c01 = (\d+)/) === "01" &&
    last(/switch 0f = (\d+)/) === "01" && last(/switch 2102 = (\d+)/) === "01" && s.mode === "USB-D" && s.frequency === 14074000;
};

(async () => {
  await until(async () => (await get("/swr")).why === "", "the radio", 40000);
  await until(async () => (await get("/state")).rfPower === 200, "the RF power");
  const chrome = spawn(process.env.CHROME || "google-chrome", ["--headless=new", "--no-sandbox", "--mute-audio", "--disable-gpu", "--remote-debugging-port=9333",
    "--window-size=1100,760", `--user-data-dir=${profile}`, "about:blank"], {stdio: "ignore"});
  try {
    const tab = await until(async () => (await (await fetch("http://127.0.0.1:9333/json")).json()).find(t => t.type === "page"), "chrome");
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const waits = new Map(), errors = [];
    ws.onmessage = e => { const m = JSON.parse(e.data); if (waits.has(m.id)) { waits.get(m.id)(m.result); waits.delete(m.id); } if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
    const cdp = (method, params = {}) => new Promise(r => { waits.set(++id, r); ws.send(JSON.stringify({id, method, params})); });
    const js = async x => (await cdp("Runtime.evaluate", {expression: x, awaitPromise: true, returnByValue: true})).result.value;
    const shot = async name => { if (shots) fs.writeFileSync(path.join(shots, name + ".png"), Buffer.from((await cdp("Page.captureScreenshot")).data, "base64")); };
    const go = async p => { await cdp("Page.navigate", {url: base + p}); await until(() => js("document.readyState==='complete' && !!document.querySelector('a[href^=\"/swr.js\"]')"), p); };
    const openPalette = async () => { await js("document.querySelector('a[href^=\"/swr.js\"]').click()"); await until(() => js("!!document.querySelector('.swr .go') && !document.querySelector('.swr .go').disabled"), "the palette"); };
    const text = () => js("document.querySelector('.swr-msg').textContent");
    await cdp("Runtime.enable"); await cdp("Page.enable");

    await go("/log"); await openPalette();
    check("opens on the radio's band, nothing keyed", (await js("document.querySelector('.swr-hd').textContent")).includes("20 m") && !keys().length);
    await js("document.querySelector('.swr .go').click()");
    await until(() => keys().length > 3, "the first points"); await sleep(400); await shot("swr-running");
    const mid = await get("/state");
    check("meanwhile /state keeps the operator's frequency, mode and power", mid.frequency === 14074000 && mid.mode === "USB-D" && mid.rfPower === 200, mid);
    const other = await post("/cmd", {type: "civ.raw", data: "140A0255"});
    check("another page cannot change the power", other.code === 409 && other.error === "swr_busy", other);
    check("a second start is refused", (await post("/swr", {op: "start", pct: "10", points: "14100000"})).error === "busy");
    const t0 = Date.now();
    await until(async () => (await get("/swr")).state === "idle", "the end of the run", 120000);
    await until(async () => /^Min/.test(await text()), "the result");
    const k = keys();
    check("RTTY, 10 %, tuner, split and dTX off at every key", k.every(p => p[1] === "04" && p[2] === 26 && !p[3] && !p[4] && !p[5]), k.find(p => p[2] !== 26 || p[3]));
    check("the whole band, inside it", Math.min(...k.map(p => p[0])) === 14001000 && Math.max(...k.map(p => p[0])) === 14349000);
    console.log(`       ${k.length} points, ${((Date.now() - t0) / 1000).toFixed(0)} s, ${await text()}`);
    const m = (await text()).match(/at (\d+).*under 1\.5: (\d+)–(\d+)/) || [];
    check("minimum and limits as the antenna has them", Math.abs(m[1] - 14150) < 5 && Math.abs(m[2] - 14060) < 3 && Math.abs(m[3] - 14240) < 3, m);
    check("the limit's frequencies on the scale", (await js("[...document.querySelectorAll('.swr text.x')].map(t=>t.textContent).join()")).split(",").filter(t => Math.abs(t - 14060) < 3 || Math.abs(t - 14240) < 3).length === 2);
    check("the radio is back as it was", await restored());
    await js("(()=>{const s=document.querySelector('.swr svg').getBoundingClientRect();document.querySelector('.plot').dispatchEvent(new PointerEvent('pointermove',{clientX:s.left+s.width*.3,clientY:s.top+90,bubbles:true}))})()");
    check("the reading under the pointer", /kHz · SWR \d/.test(await js("document.querySelector('.swr .tip text').textContent")));
    await shot("swr-done");

    let before = keys().length;
    await js("document.querySelector('.swr .go').click()"); await until(() => keys().length > before + 1, "keyed again");
    await js("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await until(async () => (await get("/swr")).state === "idle", "stopped");
    check("Esc stops it, the radio is back as it was", (await get("/swr")).error === "stop" && await restored());

    await go("/setup"); await openPalette(); before = keys().length;
    await js("document.querySelector('.swr .go').click()"); await until(() => keys().length > before + 1, "keyed from SETUP");
    chrome.kill("SIGKILL");
    await until(async () => (await get("/swr")).state === "idle", "ended by itself");
    check("the browser killed: ends by itself, the radio is back as it was", (await get("/swr")).error === "page" && await restored());
    check("no script errors", !errors.length, errors);
  } catch (e) { check("ran to its end", false, String(e)); }
  chrome.kill("SIGKILL");
  console.log(bad ? `SWR NATIVE FAIL (${bad})` : `SWR NATIVE PASS ${n}/${n}`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log("FAIL", String(e)); process.exit(1); });
