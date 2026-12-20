// DATA -> OHF. Shot against the page smoke's fixture, not a station: the
// fixture plays the radio and a second OHF station NT7S over modulated audio,
// so the pictures show real decodes and nothing reaches a real radio.
//
//   OHF_SMOKE_SERVE=1 node tools/ohf-page-smoke.js &          # port 8790
//   node tools/manual-shots.js --base http://127.0.0.1:8790 data-ohf
//
// The warmup makes NT7S send a CQ, a beacon, a Rapid QSO call on the 1150 Hz
// slot and an APRS frame, then connect, say hello and send a small file; the
// page answers on the link with one chat line.
const V = { width: 1400, height: 1000 };
const PORT = process.env.OHF_FIXTURE_PORT || '8790';
const SEC = (s) => `details[data-section="${s}"]`;
const only = (...open) => async (p, h) => {
  await p.evaluate((open) => {
    document.querySelectorAll('details[data-section]').forEach(d => { d.open = open.includes(d.dataset.section); });
  }, open);
  await h.sleep(1000);
};
const sec = (name, section, marks, extra) => Object.assign({
  name, reuse: true, keep: true, viewport: V, prepare: only(section), clip: SEC(section), pad: 16, marks,
}, extra || {});
const sum = (s, n) => ({ n, sel: SEC(s) + ' > summary', at: 'r', dx: -40, out: 0, box: false });
const inject = (h, what) => fetch(h.BASE + '/inject/' + what).then(r => r.json());
const until = async (p, h, fn, arg, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await p.evaluate(fn, arg)) return true; await h.sleep(500); }
  console.warn('   warmup: timed out waiting for', String(fn).slice(0, 80));
  return false;
};

module.exports = [
  {
    name: 'ohf-warmup', session: true, url: `/ohf.html?audioPort=${PORT}`, keep: true, noShot: true, viewport: V, wait: 6000,
    prepare: async (p, h) => {
      await inject(h, 'cq');
      await until(p, h, () => /CQ CQ DE NT7S/.test(document.getElementById('ohfChatLog').textContent), null, 30000);
      await inject(h, 'beacon');
      await h.sleep(5000);
      await inject(h, 'aprs');
      await until(p, h, () => /APOHF1/.test(document.getElementById('ohfChatLog').textContent), null, 30000);
      await inject(h, 'connect');
      await until(p, h, () => document.getElementById('ohfState').textContent === 'CONNECTED' &&
        /Good evening from NT7S/.test(document.getElementById('ohfChatLog').textContent), null, 60000);
      await p.evaluate(() => {
        document.getElementById('ohfChatTo').value = 'NT7S';
        document.getElementById('ohfChatText').value = 'Hello Jason, 73 from the browser';
        document.getElementById('ohfChatSend').click();
      });
      await h.sleep(15000);
      await inject(h, 'file');
      await until(p, h, () => /nt7s-station/.test(document.getElementById('ohfInbox').textContent), null, 60000);
      await inject(h, 'qso');
      await until(p, h, () => /NT7S/.test(document.getElementById('ohfQsoQueue').textContent), null, 40000);
    },
  },
  {
    name: 'ohf-main', reuse: true, keep: true, viewport: V, fullPage: true, prepare: only('spectrum', 'link', 'chat'),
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
  ]),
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
  // PAT MAIL: a real exchange with NT7S over the fixture's link (NT7S answers as
  // a P2P mail station, /fixture/pat-arm), then one more message in the outbox.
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
        await inject(h, 'disconnect');
        await until(p, h, () => OhfPage.engine().state === 'IDLE', null, 30000);
      }
      const compose = (to, subject, body) => p.evaluate(async (to, subject, body) => {
        document.getElementById('patComposeButton').click();
        document.getElementById('patTo').value = to;
        document.getElementById('patSubject').value = subject;
        document.getElementById('patBody').value = body;
        document.getElementById('patComposeForm').requestSubmit();
      }, to, subject, body);
      await compose('NT7S', 'Hello over OHF', 'First PAT message over open-hf-2800.\n73 de OK1HRA');
      await h.sleep(1500);
      await fetch(h.BASE + '/fixture/pat-arm');
      await p.evaluate(() => {
        const t = document.getElementById('patTarget'); t.value = 'NT7S'; t.dispatchEvent(new Event('input'));
        document.getElementById('patConnect').click();
      });
      await until(p, h, () => /NT7S: done/.test(document.getElementById('patProgress').textContent), null, 180000);
      await until(p, h, () => OhfPage.engine().state === 'IDLE', null, 40000);
      await compose('OK4DC', 'Field day logistics', 'Antenna masts arrive Friday.\n73');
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
    viewport: { width: 1400, height: 1800 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('ohfSettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  // Quick guide, "Tune and listen": the calling-frequency menu on the 20m Wide
  // preset (the fixture's dial follows the menu here). It needs no air, so it is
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
