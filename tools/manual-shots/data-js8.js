// DATA -> JS8Call-ICOM (/data). One long session: the page decodes for a few
// minutes so the traffic, stations and map have something in them, then each
// section is photographed on that same page. Never clicked: HB, TUNE, GPS,
// SEND/Enter, SEND LATER, LOG QSO, CAL PLAN start, calibration, TX pills.
// Retune the radio to a JS8 frequency (e.g. 7.078 USB) before running this.
const V = { width: 1400, height: 1000 };
const SEC = (s) => `details[data-section="${s}"]`;
const only = (...open) => async (p, h) => {
  await p.evaluate((open) => {
    document.querySelectorAll('details.compact-section').forEach(d => { d.open = open.includes(d.dataset.section); });
  }, open);
  await h.sleep(1200);
};
const REDACT = { '#aprsGatePass': '12345' };
const sec = (name, section, marks, extra) => Object.assign({
  name, reuse: true, keep: true, viewport: V, prepare: only(section), clip: SEC(section), pad: 16, redact: REDACT, marks,
}, extra || {});

module.exports = [
  {
    name: 'data-js8-warmup', url: '/data', session: true, keep: true, noShot: true, viewport: V,
    wait: Number(process.env.JS8_WARMUP_MS || 360000),
    prepare: async (p, h) => {
      await p.addStyleTag({ content: '.topbar,.radio-bar{position:static!important}' });
      await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog .trx-help-close, #trxHelpDialog .trx-help-done'); if (c) c.click(); });
      await h.sleep(500);
    },
  },
  {
    name: 'data-js8-main', reuse: true, keep: true, viewport: V, fullPage: true,
    prepare: async (p, h) => {
      await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog[open] .trx-help-close'); if (c) c.click(); });
      await only('spectrum', 'reply')(p, h);
    },
    marks: [
      { n: 1, text: 'JS8Call-ICOM', in: 'a', at: 'b' },
      { n: 2, text: 'RTTY-ICOM', in: 'a', at: 'b' },
      { n: 3, text: 'JTTY', in: 'a', at: 'b' },
      { n: 4, text: 'WSPR', in: 'a', at: 'b' },
      { n: 5, text: 'Mercury', in: 'a', at: 'b' },
      { n: 6, sel: '.addon-ts480, [class*=ts480-pill], [class*=ltx]', at: 'b' },
      { n: 7, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
      { n: 8, sel: SEC('spectrum') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 9, sel: SEC('reply') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 10, sel: SEC('traffic') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 11, sel: SEC('stations') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 12, sel: SEC('inbox') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 13, sel: SEC('stations-map') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 14, sel: SEC('telemetry') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 15, sel: SEC('settings') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
      { n: 16, sel: SEC('timing') + ' > summary', at: 'r', dx: -40, out: 0, box: false },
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
    after: async (p, h) => { await p.keyboard.press('Escape'); await p.mouse.click(1300, 980); await h.sleep(300); },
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
    prepare: async (p, h) => { await p.click('#planButton'); await h.sleep(1200); },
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
  ]),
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
  ]),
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
    viewport: { width: 1400, height: 1700 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.querySelector('details.settings-advanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  sec('data-js8-timing', 'timing', [
    { n: 1, sel: '#diagnostics', at: 'tl', dx: 20, dy: 10, out: 0, box: false },
  ]),
];
