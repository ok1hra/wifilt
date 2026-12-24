// DATA -> WSPR, JTTY, Mercury, RTTY-ICOM. Each runs as one session on its own
// frequency: a noShot "warmup" tunes the radio (CAT only) and lets the page
// decode, then the sections are photographed on that same page. Never
// clicked: START TX, TX TUNE, TUNE, CALL, CQ, SEND, TX text fields, CAL PLAN,
// calibration. Ends on 7.009 MHz RTTY (where the radio was found).
const V = { width: 1400, height: 1000 };
const SEC = (s) => `details[data-section="${s}"]`;
const tune = async (h, hz, mode) => {
  const post = (body) => fetch(h.BASE + '/cmd?radio=lan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await post({ type: 'setFrequency', frequency: String(hz) });
  if (mode) await post({ type: 'setMode', mode });
};
const only = (...open) => async (p, h) => {
  await p.evaluate((open) => {
    document.querySelectorAll('details[data-section]').forEach(d => { if (d.closest('details[data-section]') === d && d.parentElement.closest('details[data-section]') === null) d.open = open.includes(d.dataset.section); });
  }, open);
  await h.sleep(1200);
};
const sec = (name, section, marks, extra) => Object.assign({
  name, reuse: true, keep: true, viewport: V, prepare: only(section), clip: SEC(section), pad: 16, marks,
}, extra || {});
const warm = (name, url, hz, mode, ms) => ({
  name, url, session: true, keep: true, noShot: true, viewport: V, wait: Number(process.env.WARMUP_MS || ms),
  // tune before the page loads is not possible with goto first, so tune at once and wait
  prepare: async (p, h) => {
    await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog .trx-help-close'); if (c) c.click(); });
  },
});
const radioBar = (name, marks) => ({ name, reuse: true, keep: true, viewport: V, clip: '.radio-bar', pad: 14, marks });
const main = (name, sections, marks) => ({ name, reuse: true, keep: true, viewport: V, fullPage: true, prepare: only(...sections), marks });
const sum = (s, n) => ({ n, sel: SEC(s) + ' > summary', at: 'r', dx: -40, out: 0, box: false });

module.exports = [
  // ---------------------------------------------------------------- WSPR
  { name: 'tune-wspr', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 7038600, 'USB'); } },
  warm('wspr-warmup', '/wspr.html', 7038600, 'USB', 40000),
  main('wspr-main', ['spectrum', 'tx-session'], [
    { n: 1, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
    sum('spectrum', 2), sum('tx-session', 3), sum('rx-spots', 4), sum('rx-map', 5), sum('activity', 6), sum('settings', 7),
  ]),
  radioBar('wspr-radiobar', [
    { n: 1, sel: '#trxHelpButton', at: 'b' },
    { n: 2, sel: '#trxFrequency', at: 'b' },
    { n: 3, sel: '#freqTimetableButton', at: 'b' },
    { n: 4, sel: '#planButton', at: 'b' },
    { n: 5, sel: '#trxMode', at: 'b' },
    { n: 6, sel: '#radioModel', at: 'b' },
    { n: 7, sel: '#linkState', at: 'b' },
    { n: 8, sel: '#aud1State', at: 'b' },
    { n: 9, sel: '#utcClock', at: 'b' },
    { n: 10, sel: '#timingState', at: 'b' },
  ]),
  sec('wspr-waterfall', 'spectrum', [
    { n: 1, sel: '#waterfall', at: 'tl', dx: 30, dy: 24, out: 0, box: false },
    { n: 2, sel: '#audioMeter', at: 'b' },
    { n: 3, sel: '#pttState', at: 'b' },
    { n: 4, sel: '#beaconState', at: 'b' },
    { n: 5, sel: '#rxState', at: 'b' },
    { n: 6, sel: '#slotTimer', at: 'b' },
    { n: 7, sel: '#rxToggle', at: 'b' },
    { n: 8, sel: '#startStop', at: 'b' },
    { n: 9, sel: '#tuneButton', at: 'b' },
  ]),
  sec('wspr-txsession', 'tx-session', [
    { n: 1, sel: '#nextSession', at: 'tl' },
    { n: 2, sel: '#liveSession', at: 'tl' },
    { n: 3, sel: '#powerMeter', at: 'tl' },
    { n: 4, sel: '#swr', at: 'tl' },
    { n: 5, sel: '#tuneReference', at: 'tl' },
  ]),
  sec('wspr-spots', 'rx-spots', [
    { n: 1, sel: '#uploadToggle', at: 'tl' },
    { n: 2, sel: '#rxFilter', at: 'tl' },
    { n: 3, sel: '#rxColumns', at: 'tl' },
    { n: 4, sel: '#rxZoomOut', at: 't' },
    { n: 5, sel: '#rxZoomIn', at: 't' },
    { n: 6, sel: '#rxDt', at: 'tl' },
    { n: 7, sel: '#rxPeriod', at: 'tl' },
    { n: 8, sel: '#rxSave', at: 'tl' },
    { n: 9, sel: '#rxAppend', at: 'tl' },
    { n: 10, sel: '#rxSpots, #rxEmpty', at: 'tl', dx: 20, dy: 10, out: 0, box: false },
  ], { viewport: { width: 1400, height: 1400 } }),
  sec('wspr-map', 'rx-map', [
    { n: 1, sel: '#rxMapLog', at: 'tl' },
    { n: 2, sel: '#rxMapLegend', at: 'tl' },
    { n: 3, sel: '#rxMap', at: 'tl', dx: 30, dy: 30, out: 0, box: false },
  ], { viewport: { width: 1400, height: 1400 } }),
  sec('wspr-activity', 'activity', [
    { n: 1, sel: '#activityDays', at: 'tl' },
    { n: 2, sel: '#activityTotals', at: 'tl' },
    { n: 3, sel: '#activityBands', at: 'tl' },
    { n: 4, sel: '#activityGrid', at: 'tl', dx: 20, dy: 10, out: 0, box: false },
  ], { viewport: { width: 1400, height: 1400 } }),
  sec('wspr-settings', 'settings', [
    { n: 1, sel: '#callsign', at: 'tl' },
    { n: 2, sel: '#locator', at: 'tl' },
    { n: 3, sel: '#powerField', at: 'tl' },
    { n: 4, sel: '#powerSet', at: 'tr' },
    { n: 5, sel: '#txGain', at: 'tl' },
    { n: 6, sel: '#calField', at: 'tl' },
    { n: 7, sel: '#txSafety', at: 'l', dx: -8 },
    { n: 8, sel: '#rxSubtract', at: 'l', dx: -8 },
    { n: 9, sel: '#clockCorrection', at: 'tl' },
    { n: 10, sel: '#radioModelOverride', at: 'tl' },
  ], {
    viewport: { width: 1400, height: 1600 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('settingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  {
    name: 'wspr-schedule', reuse: true, keep: true, viewport: { width: 1400, height: 1200 }, clip: '#freqTimetablePanel', pad: 14,
    prepare: async (p, h) => { await p.click('#freqTimetableButton'); await h.sleep(1000); },
    marks: [
      { n: 1, sel: '#scheduleAdd', at: 'tl' },
      { n: 2, sel: '#scheduleUndo', at: 't' },
      { n: 3, sel: '#scheduleClear', at: 't' },
      { n: 4, sel: '#scheduleClose', at: 'tr' },
      { n: 5, sel: '#scheduleList', at: 'tl' },
      { n: 6, sel: '#previewGrid', at: 'tl' },
    ],
    after: async (p, h) => { await p.click('#scheduleClose').catch(() => {}); await h.sleep(300); },
  },
  // ---------------------------------------------------------------- JTTY
  { name: 'tune-jtty', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 7078000, 'USB'); } },
  warm('jtty-warmup', '/jtty.html', 7078000, 'USB', 25000),
  main('jtty-main', ['spectrum', 'rx', 'tx'], [
    { n: 1, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
    sum('spectrum', 2), sum('rx', 3), sum('tx', 4), sum('settings', 5),
  ]),
  radioBar('jtty-radiobar', [
    { n: 1, sel: '#trxFrequency', at: 'b' },
    { n: 2, sel: '#ttControl', at: 'b' },
    { n: 3, sel: '#planButton', at: 'b' },
    { n: 4, sel: '#trxMode', at: 'b' },
    { n: 5, sel: '#trxPower', at: 'b' },
    { n: 6, sel: '#radioModel', at: 'b' },
    { n: 7, sel: '#aud1State', at: 'b' },
    { n: 8, sel: '#linkState', at: 'b' },
    { n: 9, sel: '#jttyFtol', at: 'b' },
    { n: 10, sel: '#jttyProfile', at: 'b' },
    { n: 11, sel: '#jttyDecodes', at: 'b' },
  ]),
  sec('jtty-waterfall', 'spectrum', [
    { n: 1, sel: '#jttyLiveSpectrum', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
    { n: 2, sel: '#waterfall', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
  ]),
  sec('jtty-rx', 'rx', [
    { n: 1, sel: '#jttyBandLog', at: 'tl', dx: 20, dy: 10, out: 0 },
    { n: 2, sel: '#jttyRxHzLabel', at: 'tl' },
    { n: 3, sel: '#jttyRxLog', at: 'tl', dx: 20, dy: 10, out: 0 },
    { n: 4, sel: '#jttyRxClear', at: 'tr' },
  ]),
  sec('jtty-tx', 'tx', [
    { n: 1, sel: '#jttyHisCall', at: 'tl' },
    { n: 2, sel: '#jttyExchange', at: 'tl' },
    { n: 3, sel: '#jttyReceived', at: 'tl' },
    { n: 4, sel: '#jttyNextCall', at: 'tl' },
    { n: 5, sel: '#jttySets', at: 'tl' },
    { n: 6, sel: '#jttyEnterSends', at: 'l', dx: -4 },
    { n: 7, sel: '#jttyFkeys', at: 'tl' },
    { n: 8, sel: '#jttyTxText', at: 'tl' },
    { n: 9, sel: '#jttyLive', at: 'tl' },
  ]),
  sec('jtty-settings', 'settings', [
    { n: 1, sel: '#jttyRfPercent', at: 'tl' },
    { n: 2, sel: '#jttyTxHz', at: 'tl' },
    { n: 3, sel: '#jttyHoldTx', at: 'l', dx: -8 },
    { n: 4, sel: '#jttyLiveEntry', at: 'l', dx: -8 },
    { n: 5, sel: '#jttyRxHz', at: 'tl' },
    { n: 6, sel: '#jttyFtolSelect', at: 'tl' },
    { n: 7, sel: '#jttySearch', at: 'tl' },
    { n: 8, sel: '#jttyProfileSelect', at: 'tl' },
    { n: 9, sel: '#jttySetName', at: 'tl' },
    { n: 10, sel: '#jttyFkeyEditor', at: 'tl' },
    { n: 11, sel: '#jttyStreamEnabled', at: 'l', dx: -8 },
    { n: 12, sel: '#calField', at: 'tl' },
  ], {
    viewport: { width: 1400, height: 1800 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('jttySettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  // ---------------------------------------------------------------- Mercury
  { name: 'tune-mercury', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 7103000, 'USB'); } },
  warm('mercury-warmup', '/mercury.html', 7103000, 'USB', 40000),
  main('mercury-main', ['spectrum', 'call', 'test-connection', 'status', 'transfer'], [
    { n: 1, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
    sum('spectrum', 2), sum('call', 3), sum('test-connection', 4), sum('status', 5), sum('transfer', 6), sum('settings', 7),
  ]),
  radioBar('mercury-radiobar', [
    { n: 1, sel: '#trxFrequency', at: 'b' },
    { n: 2, sel: '#freqTimetableButton', at: 'b' },
    { n: 3, sel: '#planButton', at: 'b' },
    { n: 4, sel: '#trxMode', at: 'b' },
    { n: 5, sel: '#trxPower', at: 'b' },
    { n: 6, sel: '#radioModel', at: 'b' },
    { n: 7, sel: '#aud1State', at: 'b' },
    { n: 8, sel: '#linkState', at: 'b' },
    { n: 9, sel: '#listenToggle', at: 'b' },
  ]),
  sec('mercury-call', 'call', [
    { n: 1, sel: '#peerCall', at: 'tl' },
    { n: 2, sel: '#skedTime', at: 'tl' },
    { n: 3, sel: '#callButton', at: 'tl' },
    { n: 4, sel: '#cqButton', at: 'tr' },
    { n: 5, sel: '#heardStations', at: 'tl' },
  ]),
  sec('mercury-test', 'test-connection', [{ n: 1, sel: '#connectionTest', at: 'tl' }]),
  sec('mercury-status', 'status', [{ n: 1, sel: '#arqStatus', at: 'tl' }]),
  sec('mercury-transfer', 'transfer', [
    { n: 1, sel: '#fileInput', at: 'tl' },
    { n: 2, sel: '#transferEstimate', at: 'tl' },
    { n: 3, sel: '#sendButton', at: 'tl' },
    { n: 4, sel: '#cancelButton', at: 'tr' },
    { n: 5, sel: '#transferProgress', at: 'tl' },
    { n: 6, sel: '#receivedFiles', at: 'tl' },
  ]),
  sec('mercury-settings', 'settings', [
    { n: 1, sel: '#tuningPowerPercentInput', at: 'tl' },
    { n: 2, sel: '#tuningPowerSet', at: 'tr' },
    { n: 3, sel: '#tuningRetryCall', at: 'tl' },
    { n: 4, sel: '#tuningCallInt', at: 'tl' },
    { n: 5, sel: '#tuningDowngrade', at: 'l', dx: -8 },
    { n: 6, sel: '#tuningModeCeiling', at: 'tl' },
    { n: 7, sel: '#tuningTransferLimit', at: 'tl' },
    { n: 8, sel: '#tuningSave', at: 'tl' },
    { n: 9, sel: '#tuningReset', at: 'tr' },
  ], {
    viewport: { width: 1400, height: 1600 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('mercurySettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  // ---------------------------------------------------------------- RTTY (last: back on 7.009 RTTY)
  { name: 'tune-rtty', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 7009000, 'RTTY'); } },
  warm('rtty-warmup', '/rtty.html', 7009000, 'RTTY', 40000),
  main('rtty-main', ['spectrum', 'rx', 'tx'], [
    { n: 1, sel: '.radio-bar', at: 'l', dx: 4, out: 0, box: false },
    sum('spectrum', 2), sum('rx', 3), sum('tx', 4), sum('settings', 5),
  ]),
  radioBar('rtty-radiobar', [
    { n: 1, sel: '#trxFrequency', at: 'b' },
    { n: 2, sel: '#ttControl', at: 'b' },
    { n: 3, sel: '#planButton', at: 'b' },
    { n: 4, sel: '#trxMode', at: 'b' },
    { n: 5, sel: '#trxPower', at: 'b' },
    { n: 6, sel: '#radioModel', at: 'b' },
    { n: 7, sel: '#aud1State', at: 'b' },
    { n: 8, sel: '#linkState', at: 'b' },
    { n: 9, sel: '#rttyReverse', at: 'b' },
    { n: 10, sel: '#rttySquelch', at: 'b' },
    { n: 11, sel: '#rttySnr', at: 'b' },
  ]),
  sec('rtty-waterfall', 'spectrum', [
    { n: 1, sel: '#spectrumSummary', at: 'b' },
    { n: 2, sel: '#rttyLiveSpectrum', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
    { n: 3, sel: '#waterfall', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
  ]),
  sec('rtty-rx', 'rx', [
    { n: 1, sel: '#rttyRxClean', at: 't' },
    { n: 2, sel: '#rttyRxClear', at: 'tr' },
    { n: 3, sel: '#rttyRxLog', at: 'tl', dx: 20, dy: 10, out: 0 },
  ]),
  sec('rtty-tx', 'tx', [
    { n: 1, sel: '#rttyTxText', at: 'tl' },
    { n: 2, sel: '#rttyTxAbort', at: 'tr' },
    { n: 3, sel: '#rttyTxState', at: 'tl' },
  ]),
  sec('rtty-settings', 'settings', [
    { n: 1, sel: '#rttyRfPercent', at: 'tl' },
    { n: 2, sel: '#rttyFskOutputMode', at: 'tl' },
    { n: 3, sel: '#rttyTxPolarity', at: 'tl' },
    { n: 4, sel: '#rttySquelchInput', at: 'tl' },
    { n: 5, sel: '#rttyClassicDecoder', at: 'tl' },
    { n: 5, sel: '#rttySecondDecoder', at: 'tl' },
    { n: 6, sel: '#rttyUsos', at: 'l', dx: -8 },
    { n: 7, sel: '#rttyToneInput', at: 'tl' },
    { n: 8, sel: '#rttyAfcEnabled', at: 'l', dx: -8 },
    { n: 9, sel: '#rttyAfcRateInput', at: 'tl' },
    { n: 10, sel: '#rttyAfcMaxDeviationInput', at: 'tl' },
    { n: 11, sel: '#rttyFskMark', at: 'tl' },
    { n: 12, sel: '#rttyStreamEnabled', at: 'l', dx: -8 },
    { n: 13, sel: '#calField', at: 'tl' },
  ], {
    viewport: { width: 1400, height: 1800 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('rttySettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
];
