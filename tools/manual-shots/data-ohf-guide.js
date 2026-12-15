// DATA -> OHF, the pictures of the "Quick guide": every recipe photographed on
// two real radios, with the other station really on the air. THIS SPEC
// TRANSMITS: it is empty unless OHF_AIR=1, so a plain `manual-shots.js` run
// never keys anything.
//
// The photographed station (--base) and the other one (OHF_AIR_PEER) each have
// their radio in USB-D into a dummy load. Taken 2026-12-15 with an ESP32 WIFILT
// + IC-705 (OK1HRA) and a native WIFILT + IC-7610 (OK4DC, DATA1 MOD = LAN):
//
//   LANG=en_US.UTF-8 LANGUAGE=en_US OHF_AIR=1 OHF_AIR_PEER=http://127.0.0.12:8302 \
//     MANUAL_PROFILE=<scratch dir> node tools/manual-shots.js --base http://192.168.1.52 data-ohf-guide
//
// One run is one sequence (about 15 minutes): the calling-frequency menu, CQ and
// an acknowledged datagram, a link with chat (both ends), a file (both ends),
// a beacon, a PAT P2P exchange, then on 500 Hz a Rapid QSO (activator and
// hunter). Both pages tune their own radio from the menu (20m Wide, then
// 20m N); at the end the OHF settings the run changed and each radio's
// frequency are put back. PAT "Answer P2P mail calls" stays on at the peer.
const fs = require('fs');
const os = require('os');
const path = require('path');

const V = { width: 1400, height: 1000 };
const VQ = { width: 1400, height: 1060 };   // RAPID QSO reaches lower
const PEER = process.env.OHF_AIR_PEER || 'http://127.0.0.12:8302';
const SEC = (s) => `details[data-section="${s}"]`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let peer = null;                 // the other station's page
const call = { me: '', peer: '' };
const restore = { me: null, peer: null };   // {frequency, settings} before the run
let patClosed = false, patDone = 0;

async function until(page, fn, arg, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await page.evaluate(fn, arg)) return true; } catch (_e) { /* page busy */ }
    await sleep(400);
  }
  throw new Error('timed out waiting for ' + what);
}
const open = (page, ...secs) => page.evaluate(secs => {
  document.querySelectorAll('details[data-section]').forEach(d => { d.open = secs.includes(d.dataset.section); });
}, secs);
const ready = () => window.OhfPage && OhfPage.engine() && document.getElementById('ohfMyCall').textContent.length > 2;
const state = page => page.evaluate(() => OhfPage.engine().state);
const chatHas = (page, text) => page.evaluate(t => document.getElementById('ohfChatLog').textContent.includes(t), text);
// The picture is taken right after the station's own burst (an acknowledgement
// follows each frame received on a link), so it is not under the TX veil: ride
// out a burst in progress or the one about to start; 3 s without any is fine too.
async function quiet(page, ms = 20000) {
  const tx = () => page.evaluate(() => document.body.classList.contains('radio-transmitting'));
  const end = Date.now() + ms;
  let seen = await tx(), off = seen ? 0 : Date.now();
  while (Date.now() < end) {
    const now = await tx();
    if (now) { seen = true; off = 0; }
    else {
      if (!off) off = Date.now();
      // just after own burst (and no second one right behind it), or nothing for 3 s
      if ((seen && Date.now() - off > 1200) || Date.now() - off > 3000) return;
    }
    await sleep(100);
  }
}
// A chat line to mark: the last one that matches, tagged for a selector.
const tag = (page, n, src) => page.evaluate((n, src) => {
  const re = new RegExp(src);
  const el = [...document.querySelectorAll('#ohfChatLog .ohf-msg')].filter(e => re.test(e.textContent)).pop();
  if (el) el.dataset.mshot = String(n);
  return Boolean(el);
}, n, src);
const tagged = n => `#ohfChatLog [data-mshot="${n}"]`;
// Type a line and send it the way an operator does (the call clicked in CHAT first).
async function say(page, to, text, ack) {
  await page.evaluate((to, text, ack) => {
    const who = [...document.querySelectorAll('#ohfChatLog .who')].filter(w => w.dataset.call === to).pop();
    if (who) who.click(); else document.getElementById('ohfChatTo').value = to;
    const box = document.getElementById('ohfChatAck');
    if (ack != null && box.checked !== ack) { box.checked = ack; box.dispatchEvent(new Event('change', { bubbles: true })); }
    const t = document.getElementById('ohfChatText');
    t.value = text; t.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('ohfChatSend').click();
  }, to, text, ack);
}
// Pick a calling frequency from the radio bar's menu, as the operator does.
async function tune(page, hz) {
  const ok = await page.evaluate(async hz => {
    if (document.getElementById('frequencyMenu').hidden) document.getElementById('trxFrequency').click();
    await new Promise(r => setTimeout(r, 500));
    const b = document.querySelector(`#frequencyMenu [data-frequency="${hz}"]`);
    if (b) b.click();
    return Boolean(b);
  }, hz);
  if (!ok) throw new Error('no preset ' + hz);
  await until(page, hz => OhfPage.state.radio.frequency === hz, hz, 15000, 'dial ' + hz);
}
const setField = (page, id, value) => page.evaluate((id, value) => {
  const e = document.getElementById(id); e.value = value; e.dispatchEvent(new Event('change', { bubbles: true }));
}, id, value);
async function compose(page, to, subject, body) {
  await page.evaluate(async (to, subject, body) => {
    document.getElementById('patComposeButton').click();
    await new Promise(r => setTimeout(r, 400));
    document.getElementById('patTo').value = to;
    document.getElementById('patSubject').value = subject;
    document.getElementById('patBody').value = body;
    document.getElementById('patComposeForm').requestSubmit();
  }, to, subject, body);
  await sleep(1500);
}
async function openPeer(browser) {
  peer = await browser.newPage();
  await peer.setViewport(V);
  peer.on('dialog', d => d.dismiss());
  await peer.goto(PEER + '/ohf.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await until(peer, ready, null, 30000, 'peer engine');
}
async function reloadBoth(p) {
  await p.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await peer.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await until(p, ready, null, 30000, 'own engine');
  await until(peer, ready, null, 30000, 'peer engine');
}
function logFile() {
  let s = 'QSO log OK1HRA, 20m, December 2026\n\n';
  const calls = ['DL1ABC', 'OE3XYZ', 'HA5KX', 'SP9QRP', 'G4ABC', 'F5NTS', 'I2XYZ', 'S51AA', 'OM3KE', '9A2AA', 'EA3HAM', 'PA3DEF', 'LZ1BB', 'YO8ZZ'];
  for (let i = 0; i < 400; i++) {
    const c = calls[(i * 7 + (i >> 3)) % calls.length];
    s += `2026-12-14 ${String(6 + (i >> 5)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}  14.105  OHF   ${c.padEnd(8)} 599 599  JO${10 + ((i * 37) % 89)}  #${i + 1}\n`;
  }
  return s;
}
// Rapid QSO datagrams go without ACK: if one is not heard, the sender presses
// RPT once (the receiver combines both copies), as an operator would.
async function heardOrRepeat(rx, tx, fn, arg, what) {
  try { await until(rx, fn, arg, 35000, what); return; } catch (_e) { /* lost: repeat */ }
  console.log('   ' + what + ': not heard, RPT');
  await quiet(tx);
  await tx.evaluate(() => document.getElementById('ohfQsoRepeat').click());
  await until(rx, fn, arg, 45000, what);
}
async function settingsBack(page, saved) {
  if (!saved) return;
  await setField(page, 'ohfQsoProfile', saved.settings.qsoProfile);
  await setField(page, 'ohfQsoRef', saved.settings.qsoRef);
  await setField(page, 'ohfQsoExch', saved.settings.qsoExch);
  if (await page.evaluate(n => OhfPage.settings().narrowOnly !== n, saved.settings.narrowOnly)) {
    await page.evaluate(() => document.getElementById('ohfWidthPill').click());
    await sleep(1500);
  }
}
async function dialBack(base, saved) {
  if (!saved || !saved.frequency) return;
  await fetch(base + '/cmd?radio=lan', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'setFrequency', frequency: String(saved.frequency) }) }).catch(() => {});
}

const shots = [
  {
    name: 'ohf-guide-warmup', session: true, url: '/ohf.html', keep: true, noShot: true, viewport: V, wait: 3000,
    prepare: async (p, h) => {
      await until(p, ready, null, 30000, 'own engine');
      await openPeer(p.browser());
      call.me = await p.evaluate(() => document.getElementById('ohfMyCall').textContent);
      call.peer = await peer.evaluate(() => document.getElementById('ohfMyCall').textContent);
      const snap = page => page.evaluate(() => ({ frequency: OhfPage.state.radio.frequency, settings: Object.assign({}, OhfPage.settings()) }));
      restore.me = await snap(p); restore.peer = await snap(peer);
      // an empty mailbox on both sides (this profile's own, from earlier runs): the
      // delete waits for the page's connection, which the reload closes
      for (const pg of [p, peer]) await pg.evaluate(() => { indexedDB.deleteDatabase('wifilt-pat'); });
      await reloadBoth(p);
      // the other station answers P2P mail calls
      await peer.evaluate(async () => {
        const c = document.getElementById('patP2pAnswer');
        if (!c.checked) { c.checked = true; document.getElementById('patSettingsSave').click(); }
        await new Promise(r => setTimeout(r, 1500));
      });
      await tune(peer, 14105000);
      await tune(p, 14105000);
      for (const pg of [p, peer]) await pg.evaluate(() => { if (!document.getElementById('frequencyMenu').hidden) document.getElementById('trxFrequency').click(); });
      await sleep(12000);   // both receivers' noise floors learned on the new dial
    },
  },
  {
    // Tune and listen: the calling-frequency menu.
    name: 'ohf-guide-tune', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await open(p, 'spectrum', 'chat', 'heard');
      await p.evaluate(() => { if (document.getElementById('frequencyMenu').hidden) document.getElementById('trxFrequency').click(); });
      await h.sleep(800);
    },
    clip: ['#trxFrequency', '#frequencyMenu'], pad: 12,
    marks: [
      { n: 1, sel: '#trxFrequency', at: 'tr' },
      { n: 2, sel: '[data-bandplan]', at: 'tr', dx: -40 },
      { n: 3, sel: '.frequency-preset.current', at: 'tr' },
      { n: 4, sel: '#frequencyMenu [data-frequency="14095000"]', at: 'tr' },
    ],
    after: async (p) => { await p.evaluate(() => { if (!document.getElementById('frequencyMenu').hidden) document.getElementById('trxFrequency').click(); }); },
  },
  {
    // CQ, an answer with ACK, the reply: no link.
    name: 'ohf-guide-cq', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await open(p, 'spectrum', 'chat', 'heard');
      await open(peer, 'spectrum', 'chat', 'heard');
      await peer.evaluate(() => [...document.querySelectorAll('#ohfMacros [data-macro]')].find(b => b.textContent === 'CQ').click());
      await until(p, c => document.getElementById('ohfChatLog').textContent.includes('CQ CQ DE ' + c), call.peer, 60000, 'CQ');
      await h.sleep(1500);
      await say(p, call.peer, `${call.peer} de ${call.me}, 599 in JO60, name Dan`, true);
      await until(p, () => [...document.querySelectorAll('#ohfChatLog .ohf-msg.tx .st')].some(s => /^ACK/.test(s.textContent)), null, 90000, 'ACK');
      await until(peer, c => document.getElementById('ohfChatLog').textContent.includes('de ' + c), call.me, 30000, 'answer at the peer');
      await h.sleep(1000);
      await say(peer, call.me, `${call.me} de ${call.peer}, TNX Dan, 599 too. Shall we try a link?`, false);
      await until(p, () => document.getElementById('ohfChatLog').textContent.includes('try a link'), null, 60000, 'reply');
      await quiet(p);
      await tag(p, 2, 'CQ CQ DE ' + call.peer);
    },
    marks: [
      { n: 1, sel: '#waterfall', at: 'tl', dx: 40, dy: 14, out: 0, box: false },
      { n: 2, sel: tagged(2), at: 'l' },
      { n: 3, sel: '#ohfChatTo', at: 'tl' },
      { n: 4, sel: '#ohfChatLog .ohf-msg.tx .st', at: 'r', dx: 6 },
      { n: 5, sel: '#ohfHeard tr', at: 'l' },
    ],
  },
  {
    // A link: CONNECT and chat.
    name: 'ohf-guide-link', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await open(p, 'spectrum', 'link', 'chat');
      await open(peer, 'spectrum', 'link', 'chat');
      await p.evaluate(c => {
        document.querySelector(`#ohfHeard tr[data-call="${c}"]`).click();
        const g = document.getElementById('ohfConnectGear'); g.value = 'auto'; g.dispatchEvent(new Event('change', { bubbles: true }));
      }, call.peer);
      await h.sleep(1000);
      await p.evaluate(() => document.getElementById('ohfConnect').click());
      await until(p, () => OhfPage.engine().state === 'CONNECTED', null, 90000, 'CONNECTED');
      await until(peer, () => OhfPage.engine().state === 'CONNECTED', null, 30000, 'peer CONNECTED');
      await h.sleep(2000);
      await say(p, call.peer, 'Link is up. Good copy here, I will send you my log in a minute.');
      await until(peer, () => document.getElementById('ohfChatLog').textContent.includes('send you my log'), null, 60000, 'chat at the peer');
      await h.sleep(1000);
      await say(peer, call.me, 'Solid copy, 30 dB on the IC-7610. Go ahead with the file.');
      await until(p, () => document.getElementById('ohfChatLog').textContent.includes('Go ahead with the file'), null, 60000, 'chat back');
      await quiet(p);
      await tag(p, 5, 'Go ahead with the file');
    },
    marks: [
      { n: 1, sel: '#ohfPeer', at: 'tl' },
      { n: 2, sel: '#ohfDisconnect', at: 'tr' },
      { n: 3, sel: '#ohfState', at: 'l', dx: -6 },
      { n: 4, sel: '#ohfChatTo', at: 'tl' },
      { n: 5, sel: tagged(5), at: 'l' },
    ],
  },
  {
    // The same link at the station that was called.
    name: 'ohf-guide-incoming', reuse: true, keep: true, viewport: V,
    target: () => peer,
    prepare: async () => {
      await quiet(peer);
      await tag(peer, 2, 'Link up with');
    },
    clip: [SEC('spectrum'), SEC('link'), SEC('chat')], pad: 12,
    marks: [
      { n: 1, sel: '#ohfState', at: 'l', dx: -6 },
      { n: 2, sel: tagged(2), at: 'l' },
      { n: 3, sel: '#ohfChatTo', at: 'tl' },
    ],
  },
  {
    // A file over the link: the sender while it goes.
    name: 'ohf-guide-file', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await open(p, 'spectrum', 'link', 'files');
      await open(peer, 'spectrum', 'link', 'files');
      const file = path.join(os.tmpdir(), 'ok1hra-log.txt');
      fs.writeFileSync(file, logFile());
      const input = await p.$('#ohfFileInput');
      await input.uploadFile(file);
      await p.evaluate(() => document.getElementById('ohfFileInput').dispatchEvent(new Event('change', { bubbles: true })));
      await h.sleep(300);
      await p.evaluate(() => document.getElementById('ohfFileSend').click());
      // the moment a data burst has ended, part of the file acknowledged
      const end = Date.now() + 240000;
      let was = false;
      while (Date.now() < end) {
        const s = await p.evaluate(() => ({ t: document.getElementById('ohfFileTx').textContent, tx: document.body.classList.contains('radio-transmitting') }));
        const m = /(\d+) % acknowledged/.exec(s.t);
        if (m && Number(m[1]) >= 20 && Number(m[1]) <= 90 && was && !s.tx) break;
        if (m && Number(m[1]) > 90) break;
        was = s.tx;
        await sleep(100);
      }
    },
    marks: [
      { n: 1, sel: '#ohfFileInput', at: 'tl' },
      { n: 2, sel: '#ohfFileSend', at: 'tl' },
      { n: 3, sel: '#ohfFileTx', at: 'tl' },
      { n: 4, sel: '#ohfGear', at: 'l', dx: -6 },
    ],
  },
  {
    // ... and the station that receives it.
    name: 'ohf-guide-file-rx', reuse: true, keep: true, viewport: V,
    target: () => peer,
    prepare: async () => {
      await until(peer, () => /ok1hra-log\.txt[^]*✓/.test(document.getElementById('ohfInbox').textContent), null, 300000, 'file at the peer');
      await quiet(peer);
    },
    clip: [SEC('spectrum'), SEC('link'), SEC('files')], pad: 12,
    marks: [
      { n: 1, sel: '#waterfall', at: 'tl', dx: 40, dy: 14, out: 0, box: false },
      { n: 2, sel: '#ohfInbox', at: 'l' },
    ],
    after: async (p, h) => {
      await say(peer, call.me, 'Log received, checksum OK. 73!');
      await until(p, () => document.getElementById('ohfChatLog').textContent.includes('checksum OK'), null, 60000, 'last chat line').catch(() => {});
      await h.sleep(2000);
      await p.evaluate(() => document.getElementById('ohfDisconnect').click());
      await until(p, () => OhfPage.engine().state === 'IDLE', null, 60000, 'IDLE');
      await until(peer, () => OhfPage.engine().state === 'IDLE', null, 60000, 'peer IDLE');
      await h.sleep(3000);
    },
  },
  {
    // Be seen: the other station's beacon.
    name: 'ohf-guide-beacon', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await open(p, 'spectrum', 'link', 'heard');
      await h.sleep(2000);
      await peer.evaluate(() => document.getElementById('ohfBeaconNow').click());
      await until(p, c => document.getElementById('ohfTxLog').textContent.includes('RX BEACON ' + c), call.peer, 90000, 'beacon');
      await h.sleep(800);
    },
    marks: [
      { n: 1, sel: '#waterfall', at: 'tl', dx: 416, dy: 14, out: 0, box: false },
      { n: 2, sel: '#ohfTxLog', at: 'br', dx: -24, dy: -12, out: 0, box: false },
      { n: 3, sel: '#ohfHeard tr', at: 'l' },
      { n: 4, sel: '#ohfBeaconNow', at: 'tl' },
    ],
  },
  {
    // PAT: a P2P mail exchange, one message each way.
    name: 'ohf-guide-pat', reuse: true, keep: true, viewport: V, fullPage: true,
    prepare: async (p, h) => {
      await open(p, 'spectrum', 'pat');
      await open(peer, 'spectrum', 'pat');
      await compose(p, call.peer, 'Antenna for Saturday', 'Hi,\nthe 20m dipole is up again, SWR 1.3. See you on Saturday at 08 UTC on 14.105.\n73 Dan');
      await compose(peer, call.me, 'Re: field day', 'Hi Dan,\nthe generator is fixed. I will bring the IC-7610 and the log laptop.\n73');
      await p.evaluate(c => {
        const t = document.getElementById('patTarget'); t.value = c; t.dispatchEvent(new Event('input'));
        const k = document.getElementById('patKind'); k.value = 'p2p'; k.dispatchEvent(new Event('change'));
      }, call.peer);
      await h.sleep(800);
      await p.evaluate(() => document.getElementById('patConnect').click());
      await until(p, () => Boolean(document.querySelector('#patProgress .pat-ok, #patProgress .pat-fail')), null, 420000, 'PAT exchange');
      patDone = Date.now();
      // the link closes by itself once the last line is acknowledged; its last
      // bursts (the other station's) are then what the waterfall shows
      patClosed = await until(p, () => OhfPage.engine().state === 'IDLE', null, 150000, 'IDLE after PAT').then(() => true, () => false);
      console.log(`   PAT: link ${patClosed ? 'closed ' + Math.round((Date.now() - patDone) / 1000) + ' s after the exchange' : 'still up after 150 s: STOP'}`);
      await p.evaluate(() => { const b = document.querySelector('#patFolders [data-folder="inbox"]'); if (b) b.click(); });
      await quiet(p);
    },
    marks: [
      { n: 1, sel: '#patTarget', at: 'tl' },
      { n: 2, sel: '#patKind', at: 'tl' },
      { n: 3, sel: '#patConnect', at: 'tl' },
      { n: 4, sel: '#patProgress', at: 'tl' },
      { n: 5, sel: '#patFolders', at: 'tl' },
    ],
    after: async (p, h) => {
      if (!patClosed) await p.evaluate(() => document.getElementById('patStop').click());
      await until(peer, () => OhfPage.engine().state === 'IDLE', null, 60000, 'peer IDLE after PAT').catch(() => {});
      await h.sleep(3000);
    },
  },
  {
    // Rapid QSO on 500 Hz, the activator: a caller in "Calling you".
    name: 'ohf-guide-qso-calling', reuse: true, keep: true, viewport: VQ,
    prepare: async (p, h) => {
      await reloadBoth(p);   // fresh chat and caller queue
      await tune(peer, 14095000);
      await tune(p, 14095000);
      for (const pg of [p, peer]) await pg.evaluate(() => { if (!document.getElementById('frequencyMenu').hidden) document.getElementById('trxFrequency').click(); });
      await setField(p, 'ohfQsoProfile', 'pota');
      await setField(p, 'ohfQsoRef', 'CZ-0001');
      await setField(p, 'ohfQsoExch', '599');
      await setField(peer, 'ohfQsoExch', '599');
      await open(p, 'spectrum', 'chat', 'qso');
      await open(peer, 'spectrum', 'chat', 'qso');
      await h.sleep(12000);
      await p.evaluate(() => document.getElementById('ohfQsoCq').click());
      await until(peer, () => document.getElementById('ohfChatLog').textContent.includes('CQ POTA CZ-0001'), null, 60000, 'CQ POTA at the hunter');
      await h.sleep(1500);
      await say(peer, call.me, '599', false);
      await until(p, c => { const r = document.querySelector(`#ohfQsoQueue [data-qso-call="${c}"]`); return r && /599/.test(r.textContent); }, call.peer, 60000, 'caller');
      await quiet(p);
      await tag(p, 2, 'CQ POTA CZ-0001');
    },
    marks: [
      { n: 1, sel: '#ohfQsoProfile', at: 'tl' },
      { n: 2, sel: tagged(2), at: 'l' },
      { n: 3, sel: '#ohfQsoQueue tr', at: 'l' },
      { n: 4, sel: '#ohfQsoAnswer', at: 'tl' },
    ],
  },
  {
    // ... the hunter: the activator's exchange arrived, TU + LOG next.
    name: 'ohf-guide-qso-hunter', reuse: true, keep: true, viewport: V,
    target: () => peer,
    prepare: async (p, h) => {
      await p.evaluate(c => document.querySelector(`#ohfQsoQueue [data-qso-call="${c}"]`).click(), call.peer);
      await h.sleep(400);
      await p.evaluate(() => document.getElementById('ohfQsoAnswer').click());
      await heardOrRepeat(peer, p, c => { const r = document.querySelector(`#ohfQsoQueue [data-qso-call="${c}"]`); return r && /CZ-0001/.test(r.textContent); }, call.me, 'exchange at the hunter');
      await peer.evaluate(c => document.querySelector(`#ohfQsoQueue [data-qso-call="${c}"]`).click(), call.me);
      await h.sleep(600);
      await tag(peer, 1, 'CQ POTA');
      await tag(peer, 2, '→ ' + call.me + '\\s*599');
      await tag(peer, 3, '599 CZ-0001');
    },
    clip: [SEC('spectrum'), SEC('chat'), SEC('qso')], pad: 12,
    marks: [
      { n: 1, sel: tagged(1), at: 'l' },
      { n: 2, sel: tagged(2), at: 'l' },
      { n: 3, sel: tagged(3), at: 'l' },
      { n: 4, sel: '#ohfQsoActive', at: 'tl' },
      { n: 5, sel: '#ohfQsoTu', at: 'b' },
    ],
    after: async () => { await peer.evaluate(() => document.getElementById('ohfQsoTu').click()); },
  },
  {
    // ... and the activator logs it.
    name: 'ohf-guide-qso-logged', reuse: true, keep: true, viewport: VQ,
    prepare: async (p, h) => {
      await heardOrRepeat(p, peer, () => /TU 73/.test(document.getElementById('ohfChatLog').textContent), null, 'TU from the hunter');
      await h.sleep(1000);
      await p.evaluate(() => document.getElementById('ohfQsoTu').click());
      await until(p, () => /logged/.test(document.getElementById('ohfQsoLogged').textContent), null, 30000, 'logged');
      await h.sleep(1500);
      await quiet(p);
      await tag(p, 1, 'QSO logged');
    },
    marks: [
      { n: 1, sel: tagged(1), at: 'l' },
      { n: 2, sel: '#ohfQsoLogged', at: 'l' },
      { n: 3, sel: '#ohfQsoViewLog', at: 'b' },
    ],
  },
];

// After the last shot, or after a failed one: no link left up, the OHF
// settings this run changed and both dials as they were, the peer's page closed.
shots.teardown = async (p, h) => {
  for (const pg of [p, peer]) {
    if (!pg) continue;
    await pg.evaluate(() => { try { const e = OhfPage.engine(); if (e && e.state !== 'IDLE') e.abort(); } catch (_e) { /* no engine */ } }).catch(() => {});
  }
  if (p) await settingsBack(p, restore.me).catch(e => console.warn('   settings back:', e.message));
  if (peer) await settingsBack(peer, restore.peer).catch(() => {});
  await dialBack(h.BASE, restore.me);
  await dialBack(PEER, restore.peer);
  if (peer) { await peer.close().catch(() => {}); peer = null; }
};

// OHF_AIR_CLEAN=1: only the link and the file at the other station, without
// numbers (pictures to show OHF off, not to explain it); write them elsewhere
// with --out. The shots in between still run, they bring the link and the file.
function clean(list) {
  const keep = ['ohf-guide-warmup', 'ohf-guide-cq', 'ohf-guide-link', 'ohf-guide-incoming', 'ohf-guide-file', 'ohf-guide-file-rx'];
  const out = list.filter(s => keep.includes(s.name)).map(s => {
    const c = Object.assign({}, s);
    delete c.marks;
    if (['ohf-guide-cq', 'ohf-guide-incoming', 'ohf-guide-file'].includes(c.name)) c.noShot = true;
    return c;
  });
  out.teardown = list.teardown;
  return out;
}

module.exports = process.env.OHF_AIR !== '1' ? [] : process.env.OHF_AIR_CLEAN === '1' ? clean(shots) : shots;
