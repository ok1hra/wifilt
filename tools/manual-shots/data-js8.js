// DATA -> JS8Call-ICOM (/data), on tools/manual-stand.sh: the other station of
// the stand plays five stations one after another (heartbeats, a CQ, a message),
// so the traffic, stations and map have something in them; then each section is
// photographed on that same page. Both radios are simulated -- against a real
// interface run it with MANUAL_TRAFFIC=0, or the other station transmits.
//
// V: the pult, as the page looks on a PC. F: one column, where a section has
// the room it needs to be read.
const V = { width: 1400, height: 1000 };
const F = { width: 1040, height: 1000 };
const STATIONS = [
  // call, locator, offset, level, what it sends
  ['DL1ABC', 'JO62QM', 820, 0.03, 'hb'], ['SP9KDA', 'JO90XA', 1240, 0.06, 'hb'], ['HA5BB', 'JN97MM', 640, 0.014, 'hb'],
  ['EA3QQ', 'JN11BK', 2010, 0.02, 'CQ CQ CQ'], ['OK4DC', 'JN99AA', 1650, 0.08, 'hb'],
  ['OK4DC', 'JN99AA', 1650, 0.08, 'OK1HRA: GE DAN, SOLID COPY IN OSTRAVA'],
];
const ready = () => {
  const safe = document.getElementById('txSafety'); if (safe && !safe.checked) safe.click();
  return !document.getElementById('heartbeatButton').disabled;
};
const type = (p, id, text, enter) => p.evaluate((id, text, enter) => {
  const e = document.getElementById(id); e.focus(); e.value = text;
  e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  if (enter) e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
}, id, text, enter);
async function traffic(p, h) {
  await h.sleep(4000);
  let on = '';
  for (const [call, grid, hz, level, what] of STATIONS) {
    if (call !== on) {
      await h.closePeer();
      await h.post(h.PEER, '/identity', { call, grid });
      await h.openPeer(p, '/data');
      await h.until(h.peer(), ready, null, 60000, call + ' ready');
      // the radio help opens by itself the first time and covers the page
      await h.peer().evaluate(() => { const c = document.querySelector('#trxHelpDialog .trx-help-close'); if (c) c.click(); });
      on = call;
    }
    await h.level(level);
    const peer = h.peer(), done = () => peer.evaluate(() => document.getElementById('txSummary').textContent);
    await type(peer, 'txOffset', String(hz));
    await h.sleep(400);
    if (what === 'hb') {
      // the first press may still find the clock not locked
      for (let i = 0; i < 30 && /^(Idle|)$/i.test((await done()).trim()); i++) { await peer.click('#heartbeatButton'); await h.sleep(2500); }
    }
    else {
      const m = /^(OK1HRA): (.*)/.exec(what);
      await type(peer, 'recipient', m ? m[1] : '@ALLCALL');
      await type(peer, 'messageInput', m ? m[2] : what, true);
    }
    await h.until(peer, () => /completed/i.test(document.getElementById('txSummary').textContent), null, 110000, call + ' sent (' + await done() + ')');
    await h.sleep(3000);
  }
  await h.closePeer();
}
const SEC = (s) => `details[data-section="${s}"]`;
const only = (...open) => async (p, h) => {
  await h.sections(p, open);
  await h.sleep(1200);
};
const REDACT = { '#aprsGatePass': '12345' };
const sec = (name, section, marks, extra) => Object.assign({
  name, reuse: true, keep: true, viewport: F, prepare: only(section), css: '.data-page{margin-inline:24px!important}', clip: SEC(section), pad: 16, redact: REDACT, marks,
}, extra || {});

let watch = null;   // the WATCH page
module.exports = [
  {
    name: 'data-js8-warmup', url: '/data', session: true, keep: true, noShot: true, viewport: V,
    wait: 12000,
    storage: { 'wifilt.pult.data': null },
    prepare: async (p, h) => {
      await p.addStyleTag({ content: '.topbar,.radio-bar{position:static!important}' });
      await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog .trx-help-close, #trxHelpDialog .trx-help-done'); if (c) c.click(); });
      await h.until(p, ready, null, 40000, 'own station ready');
      if (process.env.MANUAL_TRAFFIC !== '0') await traffic(p, h);
      await p.evaluate(() => { const c = [...document.querySelectorAll('#stationRows .call')].find(e => /OK4DC/.test(e.textContent)); if (c) c.click(); });
      await h.sleep(1500);
    },
  },
  {
    name: 'data-js8-main', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog[open] .trx-help-close'); if (c) c.click(); });
      await only('spectrum', 'reply', 'traffic', 'stations')(p, h);
    },
    marks: [
      { n: 1, text: 'JS8Call-ICOM', in: 'a', at: 'b' },
      { n: 2, text: 'RTTY-ICOM', in: 'a', at: 'b' },
      { n: 3, text: 'JTTY', in: 'a', at: 'b' },
      { n: 4, text: 'WSPR', in: 'a', at: 'b' },
      { n: 5, text: 'Mercury', in: 'a', at: 'b' },
      { n: 6, text: 'OHF', in: 'a', at: 'b' },
      { n: 7, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
      { n: 8, sec: 'spectrum' }, { n: 9, sec: 'reply' }, { n: 10, sec: 'traffic' },
      { n: 11, sec: 'stations', at: 'b' }, { n: 12, sec: 'inbox', at: 'b' }, { n: 13, sec: 'stations-map', at: 'b' },
      { n: 14, sec: 'telemetry', at: 'b' }, { n: 15, sec: 'settings', at: 'b' }, { n: 16, sec: 'timing', at: 'b' },
    ],
  },
  {
    name: 'data-js8-radiobar', reuse: true, keep: true, viewport: V, clip: '.radio-bar', pad: 14,
    prepare: only('spectrum', 'reply'),
    marks: [
      { n: 1, sel: '#trxHelpButton', at: 'b' },
      { n: 2, sel: '#trxFrequency', at: 'b' },
      { n: 3, sel: '#freqTimetableButton', at: 'b' },
      { n: 4, sel: '#planButton', at: 'b' },
      { n: 5, sel: '#trxMode', at: 'b' },
      { n: 6, sel: '#trxPower', at: 'b' },
      { n: 7, sel: '#linkState', at: 'b' },
      { n: 8, sel: '#stationIdentity', at: 'b' },
      { n: 9, sel: '#utcClock', at: 'b' },
      { n: 10, sel: '#timingState', at: 'b' },
    ],
  },
  {
    name: 'data-js8-freqmenu', reuse: true, keep: true, viewport: V, clip: ['#frequencyMenu', '#trxFrequency'], pad: 14,
    prepare: async (p, h) => { await p.click('#trxFrequency'); await h.sleep(800); },
    after: async (p, h) => { await h.clickText(p, 'CLOSE', '#frequencyMenu button'); await h.sleep(300); },
  },
  {
    name: 'data-js8-timetable', reuse: true, keep: true, viewport: V, clip: '#freqTimetablePanel', pad: 14,
    prepare: async (p, h) => { await p.click('#freqTimetableButton'); await h.sleep(900); },
    marks: [
      { n: 1, sel: '#freqTimetableEnable', at: 'tl' },
      { n: 2, sel: '#freqTimetableClear', at: 'tl' },
      { n: 3, sel: '#freqTimetableClose', at: 'tr' },
      { n: 4, sel: '#freqTimetableGrid', at: 'tl' },
    ],
    after: async (p, h) => { await p.click('#freqTimetableClose').catch(() => {}); await h.sleep(300); },
  },
  {
    name: 'data-js8-calplan', reuse: true, keep: true, viewport: { width: 1400, height: 1200 }, clip: '#planField', pad: 14,
    prepare: async (p, h) => {
      await p.click('#planButton'); await h.sleep(1200);
      // seeded before the radio told its power, the plan has no column: add it as an operator would
      await p.evaluate(() => {
        const f = document.getElementById('planField');
        if (!/none yet/.test(f.textContent)) return;
        const b = [...f.querySelectorAll('button')].find(x => /add power/i.test(x.textContent)), i = b.parentElement.querySelector('input');
        i.value = '10'; i.dispatchEvent(new Event('input', { bubbles: true })); b.click();
      });
      await h.sleep(1200);
    },
    after: async (p, h) => { await p.click('#planButton').catch(() => {}); await p.keyboard.press('Escape'); await h.sleep(300); },
  },
  {
    name: 'data-js8-help', reuse: true, keep: true, viewport: V, clip: '#trxHelpDialog .trx-help-card, #trxHelpDialog', pad: 6,
    prepare: async (p, h) => { await p.click('#trxHelpButton'); await h.sleep(1000); },
    after: async (p, h) => { await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog .trx-help-close'); if (c) c.click(); }); await h.sleep(300); },
  },
  sec('data-js8-waterfall', 'spectrum', [
    { n: 1, sel: '#waterfall', at: 'tl', dx: 30, dy: 24, out: 0, box: false },
    { n: 2, sel: '#slotMeter', at: 'l', dx: -8 },
    { n: 3, sel: '#txSpeed', at: 'b' },
    { n: 4, sel: '#txOffset', at: 'b' },
    { n: 5, sel: '#audioMeter', at: 'b' },
    { n: 6, sel: '#gpsBeaconButton', at: 'b' },
    { n: 7, sel: '#heartbeatButton', at: 'b' },
    { n: 8, sel: '#tuneButton', at: 'b' },
  ], { prepare: async (p, h) => { await only('spectrum')(p, h); await h.sleep(12000); } }),
  sec('data-js8-txsession', 'reply', [
    { n: 1, sel: '#sessionCall', at: 'tl' },
    { n: 2, sel: '#logQsoButton', at: 'tr' },
    { n: 3, sel: '#abortButton', at: 'tr' },
    { n: 4, sel: '#chatThread', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
    { n: 5, sel: '#recipient', at: 'tl' },
    { n: 6, sel: '#recipientClear', at: 'tr' },
    { n: 7, sel: '#messageInput', at: 'tl' },
    { n: 8, sel: '#messagePresetsButton', at: 'tr' },
    { n: 9, sel: '#sendLaterButton', at: 'b' },
    { n: 10, sel: '#viaRoutes, #viaDetails', at: 'l', dx: -8 },
  ]),
  {
    name: 'data-js8-presets', reuse: true, keep: true, viewport: V, clip: ['#messagePresetsMenu', '#messagePresetsButton'], pad: 14,
    prepare: async (p, h) => { await only('reply')(p, h); await p.click('#messagePresetsButton'); await h.sleep(800); },
    after: async (p, h) => { await p.keyboard.press('Escape'); await h.sleep(300); },
  },
  sec('data-js8-traffic', 'traffic', [
    { n: 1, sel: '#trafficHistogram', at: 'l', dx: -10 },
    { n: 2, text: '5 min', in: 'button', at: 'b' },
    { n: 3, text: 'ALL', in: 'button', at: 'b' },
    { n: 4, text: 'MYCALL', in: 'button', at: 'b' },
    { n: 5, text: 'TX', in: '#trafficHistogram button, button', at: 'b' },
    { n: 6, text: 'HIDE Hz', in: 'button', at: 'b' },
    { n: 7, sel: '#traffic', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
  ]),
  sec('data-js8-stations', 'stations', [
    { n: 1, sel: '#stationGroupsButton', at: 'tl' },
    { n: 2, sel: 'details[data-section="stations"] table thead, details[data-section="stations"] table', at: 'tl' },
  ]),
  {
    name: 'data-js8-groups', reuse: true, keep: true, viewport: V, clip: ['#groupPanel', '#stationGroupsButton'], pad: 14,
    prepare: async (p, h) => { await only('stations')(p, h); await p.click('#stationGroupsButton'); await h.sleep(800); },
    after: async (p, h) => { await p.click('#stationGroupsButton').catch(() => {}); await h.sleep(300); },
  },
  sec('data-js8-msgbox', 'inbox', [
    { n: 1, sel: '#msgBoxFilters', at: 'tl' },
    { n: 2, sel: '#inboxQueryMsgs', at: 't' },
    { n: 3, sel: '#inboxRefresh', at: 't' },
    { n: 4, sel: '#inboxRows', at: 'tl', dx: 20, dy: 10, out: 0, box: false },
  ], { css: '.data-page{margin-inline:24px!important}' }),
  sec('data-js8-map', 'stations-map', [
    { n: 1, sel: '#stationMapLinks', at: 'tl' },
    { n: 2, sel: '#stationMapLog', at: 'tr' },
    { n: 3, sel: '#stationMap', at: 'tl', dx: 30, dy: 30, out: 0, box: false },
  ]),
  sec('data-js8-telemetry', 'telemetry', [
    { n: 1, sel: '#telemetryJobs, #telemetryEmpty', at: 'tl' },
    { n: 2, sel: '#telemetryAdd', at: 'tr' },
    { n: 3, sel: '#telemetrySources', at: 'tl' },
  ]),
  sec('data-js8-settings', 'settings', [
    { n: 1, sel: '#settingsFlags', at: 'b' },
    { n: 2, sel: '#myCall', at: 'tl' },
    { n: 3, sel: '#rfPercent', at: 'tl' },
    { n: 4, sel: '#rfPercentSet', at: 'tr' },
    { n: 5, sel: '#txGain', at: 'tl' },
    { n: 6, sel: '#calField', at: 'tl' },
    { n: 7, sel: '#txSafety', at: 'l', dx: -8 },
    { n: 8, sel: '#infoText', at: 'tl' },
    { n: 9, sel: '#statusPreset', at: 'tl' },
    { n: 10, sel: '#autoReply', at: 'l', dx: -8 },
    { n: 11, sel: '#armHours', at: 'tl' },
    { n: 12, sel: '#alertBeep', at: 'l', dx: -8 },
    { n: 13, sel: '#cqRepeat', at: 'tl' },
    { n: 14, sel: '#groupsButton', at: 'tl' },
    { n: 15, sel: '#hbEnabled', at: 'l', dx: -8 },
    { n: 16, sel: '#hbMinutes', at: 'tl' },
    { n: 17, sel: '#hbAck', at: 'l', dx: -8 },
    { n: 18, sel: '#aprsGate', at: 'l', dx: -8 },
    { n: 19, sel: '#aprsGateCall', at: 'tl' },
    { n: 20, sel: '#aprsGatePass', at: 'tl' },
    { n: 21, sel: '#aprsGateHost', at: 'tl' },
    { n: 22, sel: '#followSpeed', at: 'l', dx: -8 },
    { n: 23, sel: '#clockCorrection', at: 'tl' },
    { n: 24, sel: '#autoTiming', at: 'l', dx: -8 },
    { n: 25, sel: '#resetSettings', at: 'tr' },
    { n: 26, sel: '#stationHistoryReset', at: 'tr' },
  ], {
    viewport: { width: 1040, height: 1700 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.querySelector('details.settings-advanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  sec('data-js8-timing', 'timing', [
    { n: 1, sel: '#diagnostics', at: 'tl', dx: 20, dy: 10, out: 0, box: false },
  ]),
  // WATCH (/watch.html): a viewer of the page above, which goes on operating
  {
    name: 'watch-main', reuse: true, keep: true, viewport: V,
    prepare: async (p, h) => {
      watch = await p.browser().newPage();
      await watch.setViewport({ width: 1200, height: 800 });
      await watch.goto(h.BASE + '/watch.html'); await h.sleep(5000);
      await watch.evaluate(() => { const w = document.getElementById('waterfallToggle'); if (!w.checked) w.click(); });
      await watch.bringToFront(); await h.sleep(14000);
    },
    target: () => watch,
    marks: [
      { n: 1, sel: '#holder', at: 'b' },
      { n: 2, sel: '#viewers', at: 'b' },
      { n: 3, sel: '#tabs', at: 'r', dx: -60, out: 0 },
      { n: 4, sel: '#waterfallToggle', at: 'l', dx: -8 },
      { n: 5, sel: '#listenToggle', at: 'b' },
      { n: 6, sel: '#waterfall', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
      { n: 7, sel: '#view', at: 'tr', dx: -30, dy: 20, out: 0, box: false },
    ],
  },
];
