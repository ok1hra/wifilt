#!/usr/bin/env node
// manual-shots.js -- the annotated screenshots of the per-page manual (manual/).
//
// The stand first (two stations and a cluster, all simulated, nothing on the air):
//   WIFILT=<public build> tools/manual-stand.sh up DIR
//   tools/manual-stand.sh run DIR node tools/manual-shots.js --base http://192.168.1.50 [spec ...]
//
//   node tools/manual-shots.js [--base http://192.168.1.19] [--only name,name] [--local-data] [spec ...]
//
// --local-data: pages and assets come from this checkout's data/ (what the
// next release will serve), everything else (/state, /cmd, audio) from BASE;
// /health.json gets the native-only flags the checkout's build would add.
// For photographing what the interface does not run yet.
//
// Drives a headless Chrome against a RUNNING WIFILT (ESP32 or native) and writes
// manual/img/<shot>.png. Each spec in tools/manual-shots/<page>.js lists shots;
// a shot opens a page, optionally opens a palette/section with harmless clicks,
// redacts private values (MAC, passwords, keys), draws numbered red markers on
// the controls the manual describes, and takes the picture.
//
// SAFETY: a spec never clicks anything that keys the radio or takes over the
// radio session (START, TUNE, TX, macros, TAKE THE SESSION OVER HERE). The
// headless profile is kept in $MANUAL_PROFILE (default: a temp dir) so a seeded
// demo log survives between runs; it never touches a real browser's data.
//
// Needs puppeteer-core (PUPPETEER_CORE=/path/to/node_modules/puppeteer-core)
// and Chrome (CHROME=/usr/bin/google-chrome).
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const BASE = opt('--base', process.env.WIFILT_BASE || 'http://192.168.1.19');
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean);
const LOCAL = (() => { const i = args.indexOf('--local-data'); if (i < 0) return false; args.splice(i, 1); return true; })();
const OUT = opt('--out', path.join(ROOT, 'manual', 'img'));
const PROFILE = process.env.MANUAL_PROFILE || path.join(os.tmpdir(), 'wifilt-manual-profile');
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const specDir = path.join(__dirname, 'manual-shots');
const specs = (args.length ? args : fs.readdirSync(specDir).filter(f => f.endsWith('.js')).map(f => f.replace(/\.js$/, '')));

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- in-page helpers -------------------------------------------------------
// Marker: red disc with a white number. `at` picks the corner of the element
// the disc sits on: tl tr bl br l r t b c (default tl). `box:true` also
// outlines the element.
async function annotate(page, marks) {
  await page.evaluate((marks) => {
    document.querySelectorAll('.__mshot').forEach(e => e.remove());
    const layer = document.createElement('div');
    layer.className = '__mshot';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
    document.body.appendChild(layer);
    const missing = [];
    for (const m of marks) {
      let el = null;
      if (m.sec) {
        // a section of a DATA page: its tab on the desktop, otherwise its header
        el = [`.pult-tab[data-name="${m.sec}"]`, `details[data-section="${m.sec}"] > summary`]
          .map(q => document.querySelector(q)).find(e => e && e.getBoundingClientRect().width > 0) || null;
        if (el && el.matches('summary')) { el = el.querySelector('span'); m.at = 'r'; m.dx = 18; m.out = 0; m.box = false; }
      } else if (m.sel) {
        const all = [...document.querySelectorAll(m.sel)];
        el = all.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })[m.i || 0] || null;
      } else if (m.text) {
        const want = m.text;
        const cands = [...document.querySelectorAll(m.in || 'button,a,label,summary,span,div,th,td,h2,h3,h4,legend,b,strong')]
          .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
          .filter(e => (e.textContent || '').trim().replace(/\s+/g, ' ') === want || (m.contains && (e.textContent || '').includes(want)));
        cands.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height);
        el = cands[m.i || 0] || null;
      }
      let r;
      if (el) r = el.getBoundingClientRect();
      else if (m.rect) r = { left: m.rect[0], top: m.rect[1], width: m.rect[2], height: m.rect[3], right: m.rect[0] + m.rect[2], bottom: m.rect[1] + m.rect[3] };
      else { missing.push(m.n + ':' + (m.sel || m.text || m.sec)); continue; }
      const sx = window.scrollX, sy = window.scrollY;
      const D = 22;
      const at = m.at || 'tl';
      let x = r.left, y = r.top;
      if (at.includes('r')) x = r.left + r.width; if (at === 't' || at === 'b' || at === 'c') x = r.left + r.width / 2;
      if (at.includes('b')) y = r.top + r.height; if (at === 'l' || at === 'r' || at === 'c') y = r.top + r.height / 2;
      // push the disc outward from the corner so it does not hide the label
      const o = m.out == null ? 7 : m.out;
      if (at === 'tl' || at === 'l' || at === 'bl') x -= o; if (at === 'tr' || at === 'r' || at === 'br') x += o;
      if (at === 'tl' || at === 't' || at === 'tr') y -= o; if (at === 'bl' || at === 'b' || at === 'br') y += o;
      x += (m.dx || 0); y += (m.dy || 0);
      if (m.box !== false && (el || m.rect)) {
        const b = document.createElement('div');
        b.style.cssText = `position:absolute;left:${r.left + sx - 2}px;top:${r.top + sy - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;border:2px solid rgba(255,59,48,.85);border-radius:4px;box-sizing:border-box`;
        layer.appendChild(b);
      }
      const d = document.createElement('div');
      d.textContent = m.n;
      d.style.cssText = `position:absolute;left:${x + sx - D / 2}px;top:${y + sy - D / 2}px;width:${D}px;height:${D}px;border-radius:50%;background:#ff3b30;color:#fff;font:bold 13px/22px Arial,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 1px 4px rgba(0,0,0,.6)`;
      layer.appendChild(d);
    }
    return missing;
  }, marks).then(missing => { if (missing.length) console.warn('   missing marks:', missing.join(', ')); });
}

// Replace private values before the picture: MAC, passwords, keys, tokens.
async function redact(page, extra) {
  await page.evaluate((extra) => {
    const mac = /\b([0-9A-F]{2}:){5}[0-9A-F]{2}\b/gi;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = walk.nextNode())) if (mac.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(mac, 'AA:BB:CC:DD:EE:FF');
    document.querySelectorAll('input[type=password]').forEach(i => { if (i.value) i.value = 'xxxxxxxx'; });
    // A field is replaced by a detached copy: a page that re-renders its form
    // (JS8 SETTINGS does) would otherwise write the real value back in.
    for (const [sel, val] of Object.entries(extra || {})) document.querySelectorAll(sel).forEach(e => {
      if ('value' in e && e.tagName !== 'BUTTON') { const c = e.cloneNode(true); c.value = val; c.setAttribute('value', val); e.replaceWith(c); }
      else e.textContent = val;
    });
  }, extra);
}

async function clickText(page, text, within) {
  const ok = await page.evaluate((text, within) => {
    const els = [...document.querySelectorAll(within || 'button,a,summary,label,[role=button],.fold-head,h2,h3,div,span')]
      .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
      .filter(e => (e.textContent || '').trim().replace(/\s+/g, ' ') === text);
    els.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height);
    if (!els[0]) return false; els[0].click(); return true;
  }, text, within);
  if (!ok) console.warn('   clickText: not found', text);
  return ok;
}

// The other station of tools/manual-stand.sh: its page `url` opened beside the
// photographed one, kept until closePeer() or another openPeer(). Nothing of it
// is photographed unless a shot says target: () => h.peer().
const PEER = process.env.MANUAL_PEER || 'http://192.168.1.51';
let peerPage = null;
async function openPeer(page, url) {
  await closePeer();
  peerPage = await page.browser().newPage();
  await peerPage.setViewport({ width: 1040, height: 1000 });
  peerPage.on('dialog', d => d.dismiss());
  await peerPage.goto(PEER + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return peerPage;
}
async function closePeer() { if (peerPage) { await peerPage.close().catch(() => {}); peerPage = null; } }
// Until fn(arg) is true in the page; a picture without it is still taken.
async function until(page, fn, arg, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await sleep(300); }
  console.warn('   timed out waiting for', what || String(fn).slice(0, 80));
  return false;
}
const post = (base, url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// How strong the two stations of the stand hear each other (1 = as sent).
const level = async k => { if (process.env.MANUAL_LEVEL) { fs.writeFileSync(process.env.MANUAL_LEVEL, String(k)); await sleep(400); } };

// Dial and mode of station `base`; "USB-D" goes out as the radio's own frame
// (26 00 mode data filter), /cmd setMode knows only the plain modes.
async function tune(base, hz, mode) {
  await post(base, '/cmd?radio=lan', { type: 'setFrequency', frequency: String(hz) }); await sleep(300);
  if (mode) await post(base, '/cmd?radio=lan', mode === 'USB-D' ? { type: 'civ.raw', data: '2600010101' } : { type: 'setMode', mode });
}

// Opens exactly these DATA sections and holds them so until the next call:
// a page opens some by itself (a message, a link, a decode), which would move
// everything under marks already placed.
const sections = (page, open) => page.evaluate((open) => {
  window.scrollTo(0, 0);
  const all = [...document.querySelectorAll('details[data-section]')].filter(d => !d.parentElement.closest('details[data-section]'));
  let left = 40;   // a second: the pult keeps one tab of a place open, do not fight it without end
  clearInterval(window.__mshotBudget); window.__mshotBudget = setInterval(() => { if (left < 0) { left = 40; hold(); } else left = 40; }, 1000);
  const hold = () => { if (--left < 0) return; all.forEach(d => { const o = open.includes(d.dataset.section); if (d.open !== o) d.open = o; }); };
  if (window.__mshotHold) window.__mshotHold.disconnect();
  window.__mshotHold = new MutationObserver(hold);
  all.forEach(d => window.__mshotHold.observe(d, { attributes: true, attributeFilter: ['open'] }));
  hold();
}, open);

const helpers = { sleep, sections, tune, level, annotate, redact, clickText, until, post, openPeer, closePeer, peer: () => peerPage, BASE, PEER };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    protocolTimeout: 900000,   // a warmup listens for minutes
    executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
    userDataDir: PROFILE,
    args: ['--no-sandbox', '--lang=en-US', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--hide-scrollbars',
      // a page served from data/ by request interception has no address of its
      // own; Chrome then treats its fetches to the interface's LAN address as
      // public -> private and blocks them (OFFLINE). --local-data needs them.
      '--disable-features=BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults,LocalNetworkAccessChecks',
      // an on-air spec keeps the other station's page open beside the
      // photographed one: neither may be throttled as a background tab
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  // A page left behind keeps its audio socket, and an on-air page keeps
  // transmitting: on a signal, kill Chrome outright before exiting.
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
    try { const pr = browser.process(); if (pr) pr.kill('SIGKILL'); } catch (e) { /* already gone */ }
    process.exit(sig === 'SIGINT' ? 130 : 143);
  });
  let failed = 0;
  let held = null;   // a page kept open for the next shot(s) with reuse:true
  try {
    for (const s of specs) {
      const spec = require(s.includes('/') ? path.resolve(s) : path.join(specDir, s + '.js'));
      // spec.teardown(page, helpers) runs after the spec's last shot even when
      // a shot failed: an on-air spec puts the stations back there
      try { for (const shot of spec) {
        if (ONLY.length && !ONLY.includes(shot.name) && !shot.session) continue;
        // reuse:true continues on the page the previous shot left open (a DATA
        // page that has been decoding for minutes), instead of loading it again
        const reuse = !!(shot.reuse && held);
        if (!reuse && held) { await held.close(); held = null; }
        const page = reuse ? held : await browser.newPage();
        if (!reuse) {
          page.on('dialog', d => d.dismiss());
          page.on('pageerror', e => { if (process.env.VERBOSE) console.warn('   pageerror', e.message); });
        }
        if (reuse && peerPage) await page.bringToFront();
        const vp = shot.viewport || { width: 1400, height: 900 };
        await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1 });
        if (!reuse && shot.storage) await page.evaluateOnNewDocument((st) => {
          // Merge palette open/closed state into localStorage before the page reads it.
          for (const [k, v] of Object.entries(st)) {
            if (v === null) { localStorage.removeItem(k); continue; }
            let cur = {}; try { cur = JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) {}
            localStorage.setItem(k, JSON.stringify(Object.assign(cur, v)));
          }
        }, shot.storage);
        if (!reuse && (shot.intercept || LOCAL)) {
          // serve a page from the source tree instead of the interface (e.g. BD,
          // which only a HW rev 04 board serves), the rest comes from BASE
          await page.setRequestInterception(true);
          const asked = {};   // requests per path, for rules that change over time
          page.on('request', async (req) => {
            const u = new URL(req.url());
            let rule = (shot.intercept || {})[u.pathname];
            // a rule may be a function of the n-th request to that path (0, 1, ...):
            // it returns { json } / { file } like a plain rule, or { abort: true }
            // to play an interface that does not answer (a reboot)
            if (typeof rule === 'function') {
              asked[u.pathname] = (asked[u.pathname] || 0) + 1;
              rule = rule(asked[u.pathname] - 1, req);
              if (rule && rule.abort) return req.abort('connectionrefused');
            }
            const same = u.origin === new URL(BASE).origin;
            if (!rule && LOCAL && same && u.pathname === '/health.json') {
              try {
                const h = await (await fetch(BASE + '/health.json')).json();
                if (h.platform && h.platform !== 'esp32') h.deepCw = true;
                return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(h) });
              } catch (e) { return req.continue(); }
            }
            if (!rule) {
              let local = path.join(ROOT, 'data', u.pathname);
              const isFile = f => fs.existsSync(f) && fs.statSync(f).isFile();
              if (LOCAL && !isFile(local) && isFile(local + '.html')) local += '.html';
              if ((shot.serveData || LOCAL) && same && u.pathname !== '/' && isFile(local)) {
                const ext = path.extname(local);
                const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
                return req.respond({ status: 200, contentType: type, body: fs.readFileSync(local) });
              }
              return req.continue();
            }
            if (rule.file) return req.respond({ status: 200, contentType: rule.type || 'text/html', body: fs.readFileSync(path.join(ROOT, rule.file)) });
            return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(rule.json) });
          });
        }
        try {
          if (shot.html) await page.setContent(typeof shot.html === 'function' ? shot.html() : shot.html, { waitUntil: 'load' });
          else if (!reuse) await page.goto(BASE + shot.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await sleep(shot.wait || (reuse ? 500 : 5000));
          await page.evaluate(() => document.querySelectorAll('.__mshot').forEach(e => e.remove()));
          if (shot.css) await page.addStyleTag({ content: shot.css });
          if (shot.prepare) await shot.prepare(page, helpers);
          if (shot.noShot) { console.log('ok', shot.name, '(no picture)'); if (shot.keep) held = page; else if (!process.env.KEEP) await page.close(); continue; }
          // target: the picture is of another page the spec opened itself (the
          // other station of an on-air spec); markers, redaction, clip go there
          const tp = shot.target ? await shot.target(page) : page;
          if (tp !== page) await tp.evaluate(() => document.querySelectorAll('.__mshot').forEach(e => e.remove()));
          await redact(tp, shot.redact);
          // clip: one selector, or several (the picture is their union + markers), or a rectangle
          const named = typeof shot.clip === 'string' || Array.isArray(shot.clip);
          const measure = async () => (!named ? shot.clip || null : tp.evaluate((sels, pad) => {
            let L = 1e9, T = 1e9, R = -1e9, B = -1e9, any = false;
            for (const sel of sels) {
              const el = [...document.querySelectorAll(sel)].find(e => e.getBoundingClientRect().width > 0);
              if (!el) continue;
              const r = el.getBoundingClientRect(); any = true;
              L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom);
            }
            if (!any) return null;
            const x = Math.max(0, L + scrollX - pad), y = Math.max(0, T + scrollY - pad);
            const w = Math.min(document.documentElement.scrollWidth - x, R - L + 2 * pad);
            return { x, y, width: w, height: B - T + 2 * pad };
          }, [].concat(shot.clip), shot.pad == null ? 16 : shot.pad));
          const file = path.join(OUT, shot.name + '.png');
          // A live page opens and closes sections by itself: when the place moved
          // between measuring it and taking the picture, take it again.
          // (the whole page the same way: a window as tall as the page, see below)
          if (shot.fullPage) {
            await tp.setViewport(Object.assign({}, tp.viewport() || vp, { height: await tp.evaluate(() => document.documentElement.scrollHeight) }));
            await sleep(900);
          }
          for (let tries = 1; ; tries++) {
            const before = await measure();
            if (shot.marks) await annotate(tp, shot.marks);
            await sleep(300);
            const clip = await measure();
            if (named && !clip) throw new Error('clip element not found: ' + shot.clip);
            if (clip) {
              // Never beyond the viewport: that resizes the page for the moment of
              // the picture, and a DATA page then puts its own sections back.
              const now = tp.viewport() || vp, need = Math.ceil(clip.y + clip.height) + 20;
              if (need > now.height && tries < 6) {
                await tp.evaluate(() => document.querySelectorAll('.__mshot').forEach(e => e.remove()));
                await tp.setViewport(Object.assign({}, now, { height: need })); await sleep(900);
                continue;
              }
              await tp.screenshot({ path: file, clip, captureBeyondViewport: need > now.height });
            } else await tp.screenshot({ path: file, fullPage: !!shot.fullPage });
            const at = [before, clip, await measure()].map(c => JSON.stringify(c));
            if (at[0] === at[1] && at[1] === at[2]) break;
            if (tries === 6) { console.warn('   the page kept moving, look at this picture'); break; }
            await tp.evaluate(() => document.querySelectorAll('.__mshot').forEach(e => e.remove()));
            await sleep(700);
          }
          if (shot.after) await shot.after(page, helpers);
          console.log('ok', shot.name);
        } catch (e) { failed++; console.log('ERR', shot.name, e.message); }
        if (shot.keep) held = page;
        else { held = null; if (!process.env.KEEP) await page.close(); }
      } } finally {
        if (spec.teardown) { try { await spec.teardown(held, helpers); } catch (e) { console.warn('   teardown:', e.message); } }
      }
    }
    if (held) await held.close();
  } finally { if (!process.env.KEEP) await browser.close(); }
  process.exit(failed ? 1 : 0);
})();
