// DATA -> WSPR, JTTY, Mercury, RTTY-ICOM, on tools/manual-stand.sh. Each runs as
// one session on its own frequency: a noShot "warmup" tunes the radios and has
// the stand's other station send something, then the sections are photographed on
// that same page. Both radios are simulated: against a real interface set
// MANUAL_TRAFFIC=0, or the other station (and Mercury here) transmits.
//
// V: the pult, as the page looks on a PC. F: one column, where a section has
// the room it needs to be read.
const V = { width: 1400, height: 1000 };
const F = { width: 1040, height: 1000 };
const LIVE = process.env.MANUAL_TRAFFIC !== '0';
const type = (p, id, text, enter) => p.evaluate((id, text, enter) => {
  const e = document.getElementById(id); e.focus(); e.value = text;
  e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  if (enter) e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
}, id, text, enter);
const keyed = async (h, base) => (await (await fetch(base + '/state?radio=lan')).json()).tx;
// one over, waited out
const over = async (h, page, base, id, text) => {
  await type(page, id, text, true);
  for (let i = 0; i < 40 && !await keyed(h, base); i++) await h.sleep(250);
  for (let i = 0; i < 200 && await keyed(h, base); i++) await h.sleep(250);
  await h.sleep(1500);
};
const SEC = (s) => `details[data-section="${s}"]`;
const tune = async (h, hz, mode) => {
  for (const base of LIVE ? [h.BASE, h.PEER] : [h.BASE]) {
    await h.tune(base, hz, mode);
  }
};
const only = (...open) => async (p, h) => {
  await h.sections(p, open);
  await h.sleep(1200);
};
// the waterfall starts empty at a new width: fill it, with a signal in it
const refill = (id, text) => async (p, h) => {
  await only('spectrum')(p, h);
  if (LIVE && h.peer() && text) await type(h.peer(), id, text, true);
  await h.sleep(9000);
};
const sec = (name, section, marks, extra) => Object.assign({
  name, reuse: true, keep: true, viewport: F, css: '.data-page{margin-inline:24px!important}', prepare: only(section), clip: SEC(section), pad: 16, marks,
}, extra || {});
const warm = (name, url, hz, mode, ms, traffic) => ({
  name, url, session: true, keep: true, noShot: true, viewport: V, wait: Number(process.env.WARMUP_MS || ms),
  prepare: async (p, h) => {
    await p.evaluate(() => { const c = document.querySelector('#trxHelpDialog .trx-help-close'); if (c) c.click(); });
    if (LIVE && traffic) await traffic(p, h);
  },
});
const radioBar = (name, marks) => ({ name, reuse: true, keep: true, viewport: V, clip: '.radio-bar', pad: 14, marks });
const main = (name, sections, marks) => ({ name, reuse: true, keep: true, viewport: V, prepare: only(...sections), marks });
// During a session STATUS opens itself: open from the start, nothing moves under the marks.
const withStatus = (section) => ({ prepare: only(section, 'status') });
const sum = (s, n) => ({ n, sec: s, at: 'b' });

const onAir = {
  // ten made-up stations at once, two frames (4 to 6 minutes)
  wspr: async (p, h) => {
    await h.level(0.5);
    await p.click('#rxToggle');
    const air = require('child_process').spawn(process.execPath, [require('path').join(__dirname, 'stand', 'wspr-air.js')], { stdio: 'inherit' });
    await new Promise(done => air.on('exit', done));
    await h.until(p, () => document.querySelectorAll('#rxSpots tbody tr').length >= 12, null, 45000, 'the second frame decoded');
  },
  rtty: async (p, h) => {
    const peer = await h.openPeer(p, '/rtty.html');
    await h.level(0.05); await h.sleep(9000);
    await over(h, peer, h.PEER, 'rttyTxText', 'CQ TEST OK4DC OK4DC TEST');
    await over(h, p, h.BASE, 'rttyTxText', 'OK4DC OK1HRA OK1HRA');
    await over(h, peer, h.PEER, 'rttyTxText', 'OK1HRA 599-014 599-014 OK1HRA');
    await over(h, p, h.BASE, 'rttyTxText', 'OK4DC 599-007 599-007');
    await over(h, peer, h.PEER, 'rttyTxText', 'OK1HRA TU OK4DC TEST');
    // the pictures are taken while it sends, so the waterfall shows a signal
    await type(peer, 'rttyTxText', 'CQ TEST OK4DC OK4DC TEST '.repeat(7), true);
    await h.sleep(9000);
  },
  jtty: async (p, h) => {
    const peer = await h.openPeer(p, '/jtty.html');
    await h.level(0.02); await h.sleep(9000);
    await over(h, peer, h.PEER, 'jttyTxText', 'CQ TEST OK4DC JN99');
    await p.evaluate(() => { const e = document.getElementById('jttyHisCall'); e.value = 'OK4DC'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
    await over(h, p, h.BASE, 'jttyTxText', 'OK4DC OK1HRA 007');
    await over(h, peer, h.PEER, 'jttyTxText', 'OK1HRA OK4DC R 014');
    await over(h, p, h.BASE, 'jttyTxText', 'OK4DC TU DE OK1HRA 73');
    await type(peer, 'jttyTxText', 'CQ TEST OK4DC JN99 K', true);
    await h.sleep(5500);
  },
  // the call answered and a file on its way
  mercury: async (p, h) => {
    const peer = await h.openPeer(p, '/mercury.html');
    await h.level(0.3);
    const listen = () => { const l = document.getElementById('listenToggle'); if (!l.disabled && !l.checked) l.click(); return l.checked; };
    await h.until(peer, listen, null, 40000, 'the other station listening');
    await h.until(p, () => !document.getElementById('callButton').disabled, null, 40000, 'CALL enabled');
    await h.sleep(5000);
    await type(p, 'peerCall', 'OK4DC');
    for (let i = 0; i < 4; i++) {   // an unanswered CALL is called again
      await p.evaluate(() => document.getElementById('callButton').click());   // p.click() waits for ever on a hidden page
      if (await h.until(p, () => /connected with OK4DC/i.test(document.getElementById('connectionTest').textContent), null, 75000, 'connected')) break;
      await h.until(p, () => !document.getElementById('callButton').disabled, null, 60000, 'CALL enabled again');
    }
    const file = require('path').join(require('os').tmpdir(), 'ok1hra-log.txt');
    require('fs').writeFileSync(file, 'QSO log OK1HRA\n' + '2026-12-06 14:02 DL1ABC 599 599 001\n'.repeat(12));
    await (await p.$('#fileInput')).uploadFile(file);
    await h.sleep(1000);
    await p.evaluate(() => document.getElementById('sendButton').click());
    await h.until(p, () => /[1-9]\d* ?%|[1-9]\d* ?B? (of|\/)/.test(document.getElementById('transferProgress').textContent) || (document.querySelector('#transferProgress progress') || {}).value > 0, null, 200000, 'a part of the file');
  },
};
const end = { name: 'peer-closed', url: '/health.json', noShot: true, wait: 300, session: true, prepare: async (p, h) => { await h.closePeer(); } };

const shots = [
  // ---------------------------------------------------------------- WSPR
  { name: 'tune-wspr', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 14095600, 'USB-D'); } },
  warm('wspr-warmup', '/wspr.html', 14095600, 'USB-D', 9000, onAir.wspr),
  main('wspr-main', ['spectrum', 'tx-session', 'activity', 'rx-spots', 'rx-map'], [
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
  ], { prepare: refill() }),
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
  ], { viewport: { width: 1040, height: 1400 } }),
  sec('wspr-map', 'rx-map', [
    { n: 1, sel: '#rxMapLog', at: 'tl' },
    { n: 2, sel: '#rxMapLegend', at: 'tl' },
    { n: 3, sel: '#rxMap', at: 'tl', dx: 30, dy: 30, out: 0, box: false },
  ], { viewport: { width: 1040, height: 1400 } }),
  sec('wspr-activity', 'activity', [
    { n: 1, sel: '#activityDays', at: 'tl' },
    { n: 2, sel: '#activityTotals', at: 'tl' },
    { n: 3, sel: '#activityBands', at: 'tl' },
    { n: 4, sel: '#activityGrid', at: 'tl', dx: 20, dy: 10, out: 0, box: false },
  ], { viewport: { width: 1040, height: 1400 } }),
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
    viewport: { width: 1040, height: 1600 },
    prepare: async (p, h) => {
      // RX off first: a decoded cycle opens RX SPOTS above this section
      await p.evaluate(() => { const r = document.getElementById('rxToggle'); if (r.getAttribute('aria-pressed') === 'true') r.click(); document.getElementById('settingsAdvanced').open = true; });
      await h.sleep(1500);
      await only('settings')(p, h);
    },
  }),
  {
    name: 'wspr-schedule', reuse: true, keep: true, viewport: { width: 1040, height: 1200 }, clip: '#freqTimetablePanel', pad: 14,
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
  { name: 'tune-jtty', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 14090000, 'USB-D'); } },
  warm('jtty-warmup', '/jtty.html', 14090000, 'USB-D', 9000, onAir.jtty),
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
  ], { prepare: refill('jttyTxText', 'CQ TEST OK4DC JN99 CQ TEST OK4DC JN99 K') }),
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
  ], {
    viewport: { width: 1040, height: 1800 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('jttySettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  // ---------------------------------------------------------------- Mercury
  { name: 'tune-mercury', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 14105000, 'USB-D'); } },
  warm('mercury-warmup', '/mercury.html', 14105000, 'USB-D', 9000, onAir.mercury),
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
  sec('mercury-test', 'test-connection', [{ n: 1, sel: '#connectionTest', at: 'tl' }], withStatus('test-connection')),
  sec('mercury-status', 'status', [{ n: 1, sel: '#arqStatus', at: 'tl' }]),
  sec('mercury-transfer', 'transfer', [
    { n: 1, sel: '#fileInput', at: 'tl' },
    { n: 2, sel: '#transferEstimate', at: 'tl' },
    { n: 3, sel: '#sendButton', at: 'tl' },
    { n: 4, sel: '#cancelButton', at: 'tr' },
    { n: 5, sel: '#transferProgress', at: 'tl' },
    { n: 6, sel: '#receivedFiles', at: 'tl' },
  ], withStatus('transfer')),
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
    viewport: { width: 1040, height: 1600 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('mercurySettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
  // ---------------------------------------------------------------- RTTY
  { name: 'tune-rtty', url: '/state', session: true, noShot: true, wait: 500, prepare: async (p, h) => { await tune(h, 14085000, 'USB-D'); } },
  warm('rtty-warmup', '/rtty.html', 14085000, 'USB-D', 9000, onAir.rtty),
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
  ], { prepare: refill() }),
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
  ], {
    viewport: { width: 1040, height: 1800 },
    prepare: async (p, h) => { await only('settings')(p, h); await p.evaluate(() => { const a = document.getElementById('rttySettingsAdvanced'); if (a) a.open = true; }); await h.sleep(800); },
  }),
];

// One mode alone: MANUAL_MODE=wspr|jtty|mercury|rtty
const mode = process.env.MANUAL_MODE;
module.exports = mode ? shots.filter(s => s.name.startsWith(mode + '-') || s.name === 'tune-' + mode).concat(end) : shots.concat(end);
