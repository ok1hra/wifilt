// DATA -> OHF, "On the air": photographed on two real radios with a real link
// between them -- unlike data-ohf.js, THIS SPEC TRANSMITS. It is empty unless
// OHF_AIR=1, so a plain `manual-shots.js` run never keys anything.
//
// Two native instances, each with its radio on ICOM-LAN in USB-D on the same
// dial, both into dummy loads (the live rig, see tools/ohf-two-station-live.js):
//
//   LANG=en_US.UTF-8 OHF_AIR=1 OHF_AIR_PEER=http://127.0.0.12:8302 \
//     node tools/manual-shots.js --base http://127.0.0.11:8301 data-ohf-air
//
// The box has no TIME page, so photograph a native instance; the peer may be a box.
//
// The warmup opens the peer's page in the same browser, connects to it, sends a
// file each way and a chat line, and leaves the link up for the pictures; the
// last shot disconnects and closes the peer's page.
const fs = require('fs');
const os = require('os');
const path = require('path');

const V = { width: 1400, height: 1000 };
const PEER = process.env.OHF_AIR_PEER || 'http://127.0.0.12:8302';
const COLUMN = (s) => `.pult-block:has(details[data-section="${s}"])`;
let peer = null;   // the other station's page

const until = async (p, h, fn, arg, ms, what) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await p.evaluate(fn, arg)) return true; await h.sleep(500); }
  throw new Error('warmup: timed out waiting for ' + what);
};
const only = (...open) => async (p, h) => {
  await p.evaluate((open) => {
    document.querySelectorAll('details[data-section]').forEach(d => { d.open = open.includes(d.dataset.section); });
  }, open);
  await h.sleep(1000);
};
const settings = () => {
  try {
    localStorage.setItem('wifilt.data.ohf-settings', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('wifilt.data.ohf-settings') || '{}'),
      { beaconMin: 0, narrowOnly: false, maxGear: 'G7', accept: true, monitor: true })));
  } catch (_e) { /* the page's defaults then */ }
};
const ready = () => window.OhfPage && OhfPage.engine() && document.getElementById('ohfMyCall').textContent.length > 2;
async function sendFile(page, h, name, text, receiver) {
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, text);
  const input = await page.$('#ohfFileInput');
  await input.uploadFile(file);
  await page.evaluate(() => document.getElementById('ohfFileInput').dispatchEvent(new Event('change', { bubbles: true })));
  await h.sleep(300);
  await page.evaluate(() => document.getElementById('ohfFileSend').click());
  await until(receiver, h, n => { const t = document.getElementById('ohfInbox').textContent; return t.includes(n) && t.includes('✓'); }, name, 300000, 'file ' + name);
}
function logText(call, lines) {
  let s = `QSO log excerpt from ${call}\n`;
  for (let i = 0; i < lines; i++) s += `2026-12-11 ${String(8 + (i % 12)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')} 14.105 OHF  station-${i}  59  59  test line ${i}\n`;
  return s;
}

const shots = [
  {
    name: 'ohf-air-warmup', session: true, url: '/ohf.html', keep: true, noShot: true, viewport: V, wait: 3000,
    storage: { 'wifilt.data.ohf-settings': { beaconMin: 0, narrowOnly: false, maxGear: 'G7', accept: true, monitor: true } },
    prepare: async (p, h) => {
      peer = await p.browser().newPage();
      await peer.setViewport(V);
      await peer.evaluateOnNewDocument(settings);
      await peer.goto(PEER + '/ohf.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await until(p, h, ready, null, 30000, 'own engine');
      await until(peer, h, ready, null, 30000, 'peer engine');
      await h.sleep(8000);   // both receivers running and their noise floors learned
      const peerCall = await peer.evaluate(() => document.getElementById('ohfMyCall').textContent);
      await p.evaluate(c => {
        const e = document.getElementById('ohfPeer'); e.value = c; e.dispatchEvent(new Event('input', { bubbles: true }));
        const g = document.getElementById('ohfConnectGear'); g.value = 'auto'; g.dispatchEvent(new Event('change', { bubbles: true }));
      }, peerCall);
      await h.sleep(1500);
      await p.evaluate(() => document.getElementById('ohfConnect').click());
      await until(p, h, () => OhfPage.engine().state === 'CONNECTED', null, 90000, 'CONNECTED');
      const myCall = await p.evaluate(() => document.getElementById('ohfMyCall').textContent);
      await sendFile(p, h, 'ohf-log-' + myCall.toLowerCase() + '.txt', logText(myCall, 140), peer);
      await sendFile(peer, h, 'ohf-log-' + peerCall.toLowerCase() + '.txt', logText(peerCall, 110), p);
      await peer.evaluate(c => {
        document.getElementById('ohfChatTo').value = c;
        document.getElementById('ohfChatText').value = 'Both logs arrived, checksums fine. 73';
        document.getElementById('ohfChatSend').click();
      }, myCall);
      await until(p, h, () => /checksums fine/.test(document.getElementById('ohfChatLog').textContent), null, 60000, 'chat');
      await h.sleep(3000);
    },
  },
  {
    name: 'ohf-air-main', reuse: true, keep: true, viewport: V, fullPage: true, prepare: only('spectrum', 'link'),
    marks: [
      { n: 1, sel: '#radioModel', at: 'b' },
      { n: 2, sel: '#ohfWidthPill', at: 'b' },
      { n: 3, sel: '#ohfLiveSpectrum', at: 'tl', dx: 30, dy: 16, out: 0, box: false },
      { n: 4, sel: '#ohfStats', at: 'tl', dx: 12 },
      { n: 5, sel: '#ohfConstellation', at: 'tl' },
      { n: 6, sel: '#ohfTxLog', at: 'tr', dx: -24, dy: 12, out: 0, box: false },
    ],
  },
  {
    name: 'ohf-air-files', reuse: true, keep: true, viewport: { width: 1400, height: 800 }, prepare: only('chat', 'files'),
    clip: [COLUMN('chat'), COLUMN('files')], pad: 0,
    marks: [
      { n: 1, sel: '#ohfChatLog', at: 'tr', dx: -24, dy: 160, out: 0, box: false },
      { n: 2, sel: '#ohfInbox', at: 'tl' },
    ],
    after: async (p, h) => {
      await p.evaluate(() => document.getElementById('ohfDisconnect').click()).catch(() => {});
      for (let i = 0; i < 60; i++) { if (await p.evaluate(() => OhfPage.engine().state === 'IDLE')) break; await h.sleep(1000); }
      if (peer) { await peer.close().catch(() => {}); peer = null; }
    },
  },
];

module.exports = process.env.OHF_AIR === '1' ? shots : [];
