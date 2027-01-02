// DATA -> OHF, section by section, on tools/manual-stand.sh: the stand's other
// station OK4DC really answers, over simulated radios. IT TRANSMITS -- against a
// real interface do not run it; the on-air pictures are data-ohf-air.js.
//
// The warmup makes OK4DC send a CQ and a beacon and call in RAPID QSO on a
// 500 Hz slot; then it connects, both chat and it sends a small file.
// V: the pult, as the page looks on a PC. F: one column, for the close-ups.
const V = { width: 1400, height: 1000 };
const F = { width: 1040, height: 1000 };
const SEC = (s) => `details[data-section="${s}"]`;
const only = (...open) => async (p, h) => {
  await h.sections(p, open);
  await h.sleep(1000);
};
const sec = (name, section, marks, extra) => Object.assign({
  name, reuse: true, keep: true, viewport: F, css: '.data-page{margin-inline:24px!important}', prepare: only(section), clip: SEC(section), pad: 16, marks,
}, extra || {});
const sum = (s, n) => ({ n, sec: s, at: 'b' });
const click = (page, id) => page.evaluate(id => document.getElementById(id).click(), id);
const ready = () => window.OhfPage && OhfPage.engine() && document.getElementById('ohfMyCall').textContent.length > 2;
const say = (page, to, text) => page.evaluate((to, text) => {
  document.getElementById('ohfChatTo').value = to; document.getElementById('ohfChatText').value = text;
  document.getElementById('ohfChatSend').click();
}, to, text);
const has = t => document.getElementById('ohfChatLog').textContent.includes(t);
const idle = () => OhfPage.engine().state === 'IDLE';
const up = () => OhfPage.engine().state === 'CONNECTED';
const disconnect = async (p, h) => {
  await click(p, 'ohfDisconnect');
  if (!await until(p, h, idle, null, 30000)) await click(p, 'ohfAbort');
  if (!await until(h.peer(), h, idle, null, 15000)) await click(h.peer(), 'ohfAbort');
  await h.sleep(2000);
};
const until = async (p, h, fn, arg, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await p.evaluate(fn, arg)) return true; await h.sleep(500); }
  console.warn('   warmup: timed out waiting for', String(fn).slice(0, 80));
  return false;
};

module.exports = [
  {
    name: 'ohf-warmup', session: true, url: '/ohf.html', keep: true, noShot: true, viewport: V, wait: 3000,
    prepare: async (p, h) => {
      for (const base of [h.BASE, h.PEER]) {
        await h.tune(base, 14105000, 'USB-D');
      }
      await h.level(0.3);   // about 28 dB
      const peer = await h.openPeer(p, '/ohf.html');
      await until(p, h, ready, null, 30000); await until(peer, h, ready, null, 30000);
      await h.sleep(9000);
      await peer.evaluate(() => [...document.querySelectorAll('#ohfMacros [data-macro]')].find(b => b.textContent === 'CQ').click());
      await until(p, h, has, 'CQ CQ DE OK4DC', 75000);
      await h.sleep(1500);
      await click(peer, 'ohfBeaconNow');
      await until(p, h, () => /RX BEACON OK4DC/.test(document.getElementById('ohfTxLog').textContent), null, 75000);
      await h.sleep(1500);
      await click(peer, 'ohfWidthPill'); await h.sleep(1500);
      // a real RAPID QSO report to OK1HRA: ANSWER with us as the picked caller
      await peer.evaluate(() => {
        OhfPage.qso.callers.push({ callsign: 'OK1HRA', gear: 'N2', streamId: 0, carrierHz: 1500, snrDb: 20, lastText: 'CQ', lastSeen: Date.now() });
        document.getElementById('ohfQsoExch').value = '599 JN99'; document.getElementById('ohfQsoExch').dispatchEvent(new Event('change', { bubbles: true }));
        document.getElementById('ohfQsoAnswer').click();
      });
      await until(p, h, () => /OK4DC/.test(document.getElementById('ohfQsoQueue').textContent), null, 75000);
      await h.sleep(2000);
      await click(peer, 'ohfWidthPill'); await h.sleep(1500);
      await peer.evaluate(() => { const e = document.getElementById('ohfPeer'); e.value = 'OK1HRA'; e.dispatchEvent(new Event('input', { bubbles: true })); });
      await h.sleep(800);
      await click(peer, 'ohfConnect');
      await until(p, h, up, null, 60000); await until(peer, h, up, null, 30000);
      await h.sleep(1500);
      await say(peer, 'OK1HRA', 'Good evening Dan, link is up'); await until(p, h, has, 'link is up', 60000);
      await say(p, 'OK4DC', 'Solid copy here, send the log'); await until(peer, h, has, 'send the log', 60000);
      const file = require('path').join(require('os').tmpdir(), 'ok4dc-log.txt');
      require('fs').writeFileSync(file, 'QSO log OK4DC\n' + Array.from({ length: 60 }, (_, i) => `2026-12-14 08:${String(i).padStart(2, '0')} 14.105 OHF 599 599 #${i * 37 + 1}\n`).join(''));
      await (await peer.$('#ohfFileInput')).uploadFile(file);
      await h.sleep(800);
      await click(peer, 'ohfFileSend');
      await until(p, h, () => /ok4dc-log[^]*✓/.test(document.getElementById('ohfInbox').textContent), null, 120000);
      await h.sleep(3000);
    },
  },
  {
    name: 'ohf-main', reuse: true, keep: true, viewport: V, prepare: async (p, h) => {
      // the CAL PLAN button is redrawn when its window opens
      await p.evaluate(() => document.getElementById('planButton').click()); await h.sleep(1500);
      await p.keyboard.press('Escape'); await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'CLOSE' && x.offsetParent); if (b) b.click(); });
      await only('spectrum', 'link', 'heard', 'chat', 'files')(p, h);
    },
    marks: [
      { n: 1, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
      sum('spectrum', 2), sum('link', 3), sum('chat', 4), sum('qso', 5), sum('heard', 6), sum('files', 7), sum('pat', 8), sum('settings', 9),
    ],
  },
  {
    name: 'ohf-radiobar', reuse: true, keep: true, viewport: V, clip: '.radio-bar', pad: 14,
    marks: [
      { n: 1, sel: '#trxFrequency', at: 'b' },
      { n: 2, sel: '#planButton', at: 'b' },
      { n: 3, sel: '#trxMode', at: 'b' },
      { n: 4, sel: '#trxPower', at: 'b' },
      { n: 5, sel: '#radioModel', at: 'b' },
      { n: 6, sel: '#aud1State', at: 'b' },
      { n: 7, sel: '#linkState', at: 'b' },
      { n: 8, sel: '#ohfWidthPill', at: 'b' },
      { n: 9, sel: '#ohfHoldPill', at: 'b' },
      { n: 10, sel: '#ohfBusyPill', at: 'b' },
      { n: 11, sel: '#ohfDecodes', at: 'b' },
    ],
  },
  sec('ohf-waterfall', 'spectrum', [
    { n: 1, sel: '#ohfLiveSpectrum', at: 'tl', dx: 30, dy: 16, out: 0, box: false },
    { n: 2, sel: '#ohfScopeOverlay', at: 'tl', dx: 30, dy: 70, out: 0, box: false },
  ], { prepare: async (p, h) => { await only('spectrum')(p, h); await say(h.peer(), 'OK1HRA', 'And 73 to the whole family, the generator for the field day is fixed, I bring it on Friday.'); await h.sleep(9000); } }),
  sec('ohf-link', 'link', [
    { n: 1, sel: '#ohfPeer', at: 'tl' },
    { n: 2, sel: '#ohfConnectGear', at: 'tl' },
    { n: 3, sel: '#ohfConnect, #ohfDisconnect', at: 'tl' },
    { n: 4, sel: '#ohfAbort', at: 't' },
    { n: 5, sel: '#ohfStats', at: 'tl' },
    { n: 6, sel: '#ohfTxCheck', at: 't' },
    { n: 7, sel: '#ohfBeaconNow', at: 'tl' },
    { n: 8, sel: '#ohfIdNow', at: 't' },
    { n: 9, sel: '#ohfTxLog', at: 'tr', dx: -24, dy: 12, out: 0, box: false },
    { n: 10, sel: '#ohfConstellation', at: 'tl' },
  ]),
  sec('ohf-chat', 'chat', [
    { n: 1, sel: '#ohfChatLog', at: 'tr', dx: -24, dy: 120, out: 0, box: false },
    { n: 2, sel: '#ohfChatTo', at: 'tl' },
    { n: 3, sel: '#ohfChatText', at: 'tl' },
    { n: 4, sel: '#ohfChatAck', at: 'tl' },
    { n: 5, sel: '#ohfChatSend', at: 'tl' },
    { n: 6, sel: '#ohfMacros', at: 'tl' },
    { n: 7, sel: '#ohfChatClear', at: 'tr' },
  ]),
  sec('ohf-qso', 'qso', [
    { n: 1, sel: '#ohfQsoProfile', at: 'tl' },
    { n: 2, sel: '#ohfQsoRef', at: 'tl' },
    { n: 3, sel: '#ohfQsoExch', at: 'tl' },
    { n: 4, sel: '#ohfQsoGear', at: 'tl' },
    { n: 5, sel: '#ohfQsoStructured', at: 'l', dx: -6 },
    { n: 6, sel: '#ohfQsoQueue', at: 'b', dy: 10, out: 0, box: false },
    { n: 7, sel: '#ohfQsoActive', at: 't' },
    { n: 8, sel: '#ohfQsoCq', at: 'tl' },
    { n: 9, sel: '#ohfQsoAnswer', at: 't' },
    { n: 10, sel: '#ohfQsoTu', at: 't' },
    { n: 11, sel: '#ohfQsoTuNext', at: 't' },
    { n: 12, sel: '#ohfQsoRepeat', at: 't' },
    { n: 13, sel: '#ohfQsoCancel', at: 't' },
    { n: 14, sel: '#ohfQsoLogged', at: 'tl' },
    { n: 15, sel: '#ohfQsoViewLog', at: 't' },
    { n: 16, sel: '#ohfQsoAdif', at: 't' },
  ]),
  sec('ohf-heard', 'heard', [
    { n: 1, sel: '#ohfHeard', at: 'r', dx: -24, out: 0, box: false },
  ]),
  sec('ohf-files', 'files', [
    { n: 1, sel: '#ohfFileInput', at: 'tl' },
    { n: 2, sel: '#ohfFileSend', at: 'tl' },
    { n: 3, sel: '#ohfInbox', at: 'tl' },
  ]),
  // PAT MAIL: a real exchange with OK4DC, which answers as a P2P mail station,
  // then one more message in the outbox.
  sec('ohf-pat', 'pat', [
    { n: 1, sel: '#patTarget', at: 'tl' },
    { n: 2, sel: '#patKind', at: 'tl' },
    { n: 3, sel: '#patConnect', at: 'tl' },
    { n: 4, sel: '#patStop', at: 't' },
    { n: 5, sel: '#patProgress', at: 'tr', dx: -24, out: 0, box: false },
    { n: 6, sel: '#patFolders', at: 'tl' },
    { n: 7, sel: '#patComposeButton', at: 't' },
    { n: 8, sel: '#patList', at: 'b', dy: -12, out: 0, box: false },
    { n: 9, sel: '.pat-settings > summary', at: 'l', dx: 4, out: 0, box: false },
  ], {
    prepare: async (p, h) => {
      await only('pat')(p, h);
      await p.evaluate(async () => {   // the headless profile is kept between runs: start with an empty mailbox
        for (const f of ['inbox', 'outbox', 'sent', 'archive']) for (const m of await PatStore.list(f)) await PatStore.remove(m.mid);
      });
      if (await p.evaluate(() => OhfPage.engine().state !== 'IDLE')) {
        await disconnect(p, h);
      }
      const compose = (to, subject, body) => p.evaluate(async (to, subject, body) => {
        document.getElementById('patComposeButton').click();
        document.getElementById('patTo').value = to;
        document.getElementById('patSubject').value = subject;
        document.getElementById('patBody').value = body;
        document.getElementById('patComposeForm').requestSubmit();
      }, to, subject, body);
      await compose('OK4DC', 'Hello over OHF', 'First PAT message over open-hf-2800.\n73 de OK1HRA');
      await h.sleep(1500);
      await h.peer().evaluate(async () => {
        const c = document.getElementById('patP2pAnswer');
        if (!c.checked) { c.checked = true; document.getElementById('patSettingsSave').click(); }
        document.getElementById('patComposeButton').click();
        document.getElementById('patTo').value = 'OK1HRA'; document.getElementById('patSubject').value = 'Re: field day';
        document.getElementById('patBody').value = 'Hi Dan,\nthe generator is fixed. 73';
        document.getElementById('patComposeForm').requestSubmit();
      });
      await h.sleep(2000);
      await p.evaluate(() => {
        const t = document.getElementById('patTarget'); t.value = 'OK4DC'; t.dispatchEvent(new Event('input'));
        const k = document.getElementById('patKind'); k.value = 'p2p'; k.dispatchEvent(new Event('change'));
        document.getElementById('patConnect').click();
      });
      await until(p, h, () => /OK4DC: done/.test(document.getElementById('patProgress').textContent), null, 180000);
      await until(p, h, () => OhfPage.engine().state === 'IDLE', null, 40000);
      await compose('OK2ABC', 'Field day logistics', 'Antenna masts arrive Friday.\n73');
      await h.sleep(1500);
      await p.evaluate(() => document.querySelector('#patFolders [data-folder="inbox"]').click());
      await h.sleep(800);
    },
  }),
  sec('ohf-settings', 'settings', [
    { n: 1, sel: '#ohfRfPowerField', at: 'tl' },
    { n: 2, sel: '#ohfNarrowOnly', at: 'l', dx: -6 },
    { n: 3, sel: '#ohfSlot', at: 'tl' },
    { n: 4, sel: '#ohfDgramGear', at: 'tl' },
    { n: 5, sel: '#ohfBeaconMin', at: 'tl' },
    { n: 6, sel: '#ohfBeaconNarrow', at: 'l', dx: -6 },
    { n: 7, sel: '#ohfCaps', at: 'tl' },
    { n: 8, sel: '#ohfTestBurst', at: 'tl' },
    { n: 9, sel: '#ohfReport', at: 't' },
    { n: 10, sel: '#ohfRxWav', at: 't' },
    { n: 11, sel: '#ohfMaxGear', at: 'tl' },
    { n: 12, sel: '#ohfAccept', at: 'l', dx: -6 },
    { n: 13, sel: '#ohfMonitor', at: 'l', dx: -6 },
    { n: 14, sel: '#ohfAutoAck', at: 'l', dx: -6 },
    { n: 15, sel: '#ohfNarrowSlots', at: 'l', dx: -6 },
    { n: 16, sel: '#ohfExpire', at: 'tl' },
  ], {
    viewport: { width: 1040, height: 1800 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('ohfSettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  // Quick guide, "Tune and listen": the calling-frequency menu on the 20m Wide
  // preset . It needs no air, so it is
  // taken here rather than in the on-air data-ohf-guide.js. Last, as it leaves
  // the menu open and the dial moved.
  {
    name: 'ohf-guide-tune', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await only('spectrum', 'chat', 'heard')(p, h);
      await p.evaluate(async () => {
        const menu = document.getElementById('frequencyMenu');
        if (menu.hidden) document.getElementById('trxFrequency').click();
        await new Promise(r => setTimeout(r, 400));
        menu.querySelector('[data-frequency="14145000"]').click();
      });
      await until(p, h, () => OhfPage.state.radio.frequency === 14145000, null, 10000);
      await h.sleep(1500);
      await p.evaluate(() => { if (document.getElementById('frequencyMenu').hidden) document.getElementById('trxFrequency').click(); });
      await h.sleep(800);
    },
    clip: ['#trxFrequency', '#frequencyMenu'], pad: 12,
    marks: [
      { n: 1, sel: '#trxFrequency', at: 'tr' },
      { n: 2, sel: '[data-bandplan]', at: 'tr', dx: -40 },
      { n: 3, sel: '.frequency-preset.current', at: 'tr' },
      { n: 4, sel: '#frequencyMenu [data-frequency="14085000"]', at: 'tr' },
    ],
  },
];
