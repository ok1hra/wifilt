"use strict";
// A real browser for the layout smokes: puppeteer-core from where design-check.js takes it.
const os = require("os"), path = require("path");
const sleep = ms => new Promise(r => setTimeout(r, ms));

function loadPuppeteer() {   // where tools/design-check.js looks, too
  for (const t of [process.env.PUPPETEER_CORE, "puppeteer-core", "puppeteer",
    path.join(os.homedir(), "claude/kicanvas/node_modules/puppeteer-core")].filter(Boolean)) try { return require(t); } catch (_) {}
  console.error("ERROR: puppeteer-core not found; set PUPPETEER_CORE"); process.exit(2);
}

async function browser() {
  const chrome = await loadPuppeteer().launch({executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--disable-gpu", "--no-proxy-server"]});
  const page = (await chrome.pages())[0], errors = [];
  page.on("pageerror", e => errors.push(String(e.stack || e)));
  return {
    errors, mouse: page.mouse, close: () => chrome.close(),
    size: (width, height, touch = false) => page.setViewport({width, height, hasTouch: touch, isMobile: touch}),
    eval: text => page.evaluate(text),
    async open(name) { await page.goto(name); },
    async drag(from, to, drop = true) {
      await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, {steps: 4});
      if (drop) { await page.mouse.up(); await sleep(30); }
    },
    async key(key, held = []) {
      for (const k of held) await page.keyboard.down(k);
      await page.keyboard.press(key);
      for (const k of held) await page.keyboard.up(k);
    },
    shot: file => page.screenshot({path: file})
  };
}

module.exports = {browser, sleep};
