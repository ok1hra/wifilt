// QRPLog (/log) and its palettes. Never presses Enter in the form (it keys
// macros), never clicks GIT LOG SYNC's left half (it pushes to GitHub).
const ALL_CLOSED = {
  'wifilt-rtty-panel': { open: false },
  'wifilt-jtty-panel': { open: false },
  'wifilt-log-stats': { open: false },
  'wifilt-log-split': { open: false },
  'wifilt-ts480-panel': { open: false },
  'wifilt-cw-panel': { open: false },
};
const only = (over) => Object.assign({}, ALL_CLOSED, over || {});
const W = 9000;
const typeCall = async (p, h, txt) => { await p.focus('#inpCall'); await p.keyboard.type(txt, { delay: 60 }); await h.sleep(1200); };
const alt = async (p, key) => { await p.keyboard.down('Alt'); await p.keyboard.press(key); await p.keyboard.up('Alt'); };
const GS_REDACT = { '#gsRepo': 'owner/log-repository' };
// The CW palette needs the radio in CW: tuned there (CAT only) just for its
// shot, then back to where it was found.
let found = null;
const post = (h, body) => fetch(h.BASE + '/cmd?radio=lan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// What the palettes hear on tools/manual-stand.sh (MANUAL_TRAFFIC=0: nothing is sent).
const rttyAir = async (p, h) => {
  if (process.env.MANUAL_TRAFFIC === '0') return;
  const peer = await h.openPeer(p, '/rtty.html');
  await h.level(0.05); await h.sleep(9000);
  await peer.evaluate(() => {
    const e = document.getElementById('rttyTxText'); e.value = 'CQ TEST OK4DC OK4DC TEST '.repeat(7);
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  });
  await h.sleep(22000);
};
const cwAir = async (h) => {
  if (process.env.MANUAL_TRAFFIC === '0') return h.sleep(25000);
  await h.level(0.5);
  const air = require('child_process').spawn(process.execPath, [require('path').join(__dirname, 'stand', 'cw-air.js'), '28'], { stdio: 'inherit' });
  await h.sleep(26000); air.unref();
};

// The journal, macros and RTTY palette with the radio in RTTY; AFSK for the palette's signal.
const tuneTo = (name, hz, mode) => ({ name, url: '/state', session: true, noShot: true, wait: 300, prepare: async (p, h) => {
  if (process.env.MANUAL_TRAFFIC === '0') return;
  await h.tune(h.BASE, hz, mode); await h.sleep(1200);
} });

module.exports = [
  tuneTo('tune-log', 14085000, 'RTTY'),
  {
    name: 'qrplog-main', url: '/log', wait: W, storage: only(),
    prepare: async (p, h) => { const dxc = await p.browser().newPage(); await dxc.goto(h.BASE + '/dxc.html'); await p.bringToFront();   /* somebody reading the cluster keeps it connected, and the band map on */ await p.waitForSelector('#dxcBandBox.dxc-active', { timeout: 30000 }).catch(() => console.warn('   no band map')); await typeCall(p, h, 'OE3XYZ'); },
    viewport: { width: 1400, height: 760 },
    marks: [
      { n: 1, sel: '#logJournalHeader', at: 'l', dx: 12, out: 0, box: false },
      { n: 2, sel: '#jhdrCall', at: 'r', dx: 6 },
      { n: 3, sel: '#logJournalBody', at: 'tr', dx: -30, dy: 30, out: 0 },
      { n: 4, sel: '#dxcBandBox', at: 'tl', dx: 24, dy: 22, out: 0 },
      { n: 5, sel: '#dxcBwBtn', at: 'l', dx: -8 },
      { n: 6, sel: '#dxcBandToggle', at: 'b' },
      { n: 7, sel: '#sbTime', at: 't' },
      { n: 8, sel: '#sbFreqModeGroup', at: 't' },
      { n: 9, sel: '#sbDxccGroup', at: 'tr', dx: 4 },
      { n: 10, sel: '#inpCall', at: 't' },
      { n: 11, sel: '#btnCallQ', at: 't' },
      { n: 12, sel: '#inpRst', at: 't' },
      { n: 13, sel: '#inpRstRcvd', at: 't' },
      { n: 14, sel: '#inpExch', at: 't' },
      { n: 15, sel: '#btnNrQ', at: 't' },
      { n: 16, sel: '#chkGlobalSearch', at: 'b', dy: 4 },
      { n: 17, sel: '#macroPreview', at: 'l', dx: 320, out: 0, box: false },
      { n: 18, sel: '#btnRunMode', at: 't' },
      { n: 19, sel: '#btnRttyPopup', at: 't' },
      { n: 20, sel: '#btnTrx1', at: 't' },
      { n: 21, sel: '#btnHelp', at: 't' },
      { n: 23, sel: '#btnOpenLog', at: 't' },
      { n: 24, sel: '#btnMacros', at: 't' },
      { n: 25, sel: '#btnGitSync', at: 't' },
      { n: 26, sel: '#btnGitSyncCfg', at: 't' },
    ],
  },
  {
    name: 'qrplog-log-manager', url: '/log', wait: W, storage: only(),
    prepare: async (p, h) => { await p.click('#btnOpenLog'); await h.sleep(1500); },
    clip: '.lm-modal:not(.lm-hidden) .lm-box', pad: 16,
    marks: [
      { n: 1, sel: '#lmSearch', at: 'tl' },
      { n: 2, text: 'active', in: 'span,button', at: 'b' },
      { n: 3, text: 'CSV', in: 'button', at: 'b' },
      { n: 4, text: 'ADIF', in: 'button', at: 'b' },
      { n: 5, text: 'CBR', in: 'button', at: 'b' },
      { n: 6, text: 'Edit', in: 'button', at: 'b' },
      { n: 7, text: 'Del', in: 'button', at: 'b' },
      { n: 8, text: 'STATISTICS', in: 'summary,span,div,b', at: 'r', dx: 4, box: false },
      { n: 9, text: 'Delete all', in: 'button', at: 'tl' },
      { n: 10, sel: '#lmContest', at: 'tl' },
      { n: 11, sel: '#lmMyCall', at: 'tl' },
      { n: 12, sel: '#lmExchType', at: 'r', dx: -40, out: 0 },
      { n: 13, sel: '#lmExchHelpBtn', at: 't' },
      { n: 14, sel: '#lmSendRst', at: 'l', dx: -12 },
      { n: 15, sel: '#lmExchPreviewText', at: 'r', dx: 4 },
      { n: 16, sel: '#lmLoc', at: 'tl' },
      { n: 17, sel: '#lmStartNr', at: 'tl' },
      { n: 18, sel: '#lmCwAbbrev', at: 'l', dx: -8 },
      { n: 19, text: 'Create & activate', in: 'button', at: 'tl' },
    ],
  },
  {
    name: 'qrplog-log-edit', url: '/log', wait: W, storage: only(),
    prepare: async (p, h) => { await p.click('#btnOpenLog'); await h.sleep(1500); await h.clickText(p, 'Edit', 'button'); await h.sleep(800); },
    clip: '.lm-modal:not(.lm-hidden) .lm-box', pad: 16,
    marks: [
      { n: 1, sel: '#lmFormTitle', at: 'tl' },
      { n: 2, sel: '#lmContest', at: 'tl' },
      { n: 3, sel: '#lmExchType', at: 'tl' },
      { n: 4, sel: '#lmLoc', at: 'tl' },
      { n: 5, sel: '#lmEditCancel', at: 'tl' },
      { n: 6, sel: '#lmFormSubmit', at: 'tl' },
    ],
  },
  {
    name: 'qrplog-macros', url: '/log', wait: W, storage: only(), viewport: { width: 1400, height: 1300 },
    prepare: async (p, h) => { await p.click('#btnMacros'); await h.sleep(1500); },
    clip: '#macroEditorModal .lm-box', pad: 16,
    marks: [
      { n: 1, sel: '.mx-help', at: 'tl' },
      { n: 2, sel: '#mxSerialEnable', at: 'l', dx: -8 },
      { n: 3, sel: '#mxSerialBase', at: 'tr' },
      { n: 4, sel: '#mxTabCw', at: 'tl' },
      { n: 5, sel: '#mxTabRtty', at: 't' },
      { n: 6, sel: '#mxTabJtty', at: 'tr' },
      { n: 7, sel: '.mx-input', at: 'tl' },
      { n: 8, sel: '.mx-default-btn', at: 'tr' },
      { n: 9, sel: '.mx-preview', at: 'l', dx: -8 },
      { n: 10, sel: '#mxCancel', at: 'tl' },
      { n: 11, sel: '#mxSave', at: 'tr' },
    ],
  },
  {
    name: 'qrplog-help', url: '/log', wait: W, storage: only(), viewport: { width: 1400, height: 1750 },
    prepare: async (p, h) => { await p.click('#btnHelp'); await h.sleep(1200); },
    clip: '#helpModal .lm-box', pad: 16,
  },
  {
    name: 'qrplog-dupe', url: '/log', wait: W, storage: only(), viewport: { width: 1100, height: 760 },
    prepare: async (p, h) => { await p.focus('#inpCall'); await p.keyboard.press('Space'); await typeCall(p, h, 'G4AAA'); },
    clip: ['#dupeView', '#chkGlobalSearch', '#inpCall', '.log-msg-line'], pad: 14,
    marks: [
      { n: 1, sel: '#dupeView', at: 't', dx: -260, dy: 14, out: 0 },
      { n: 2, sel: '#dupeView [class*=close], #dupeView button', at: 'l', dx: -10 },
      { n: 3, sel: '#inpCall', at: 'l' },
      { n: 4, sel: '#chkGlobalSearch', at: 'b', dy: 4 },
    ],
  },
  {
    name: 'qrplog-partial', url: '/log', wait: W, storage: only({ 'wifilt-log-call-palette': { x: 62, y: 520 } }), viewport: { width: 860, height: 760 },
    prepare: async (p, h) => { await p.focus('#inpCall'); await p.keyboard.press('Space'); await typeCall(p, h, 'AB'); },
    clip: ['#callPalette', '#inpCall', '#inpExch', '#btnNrQ', '#macroPreview'], pad: 22,
    marks: [
      { n: 1, sel: '#callPalette', at: 'tl', box: false },
      { n: 2, sel: '#callPalette input[type=checkbox]', at: 'l', dx: -8 },
      { n: 3, sel: '#callPalette [class*=close], #callPalette button', at: 'r', dx: 4 },
      { n: 4, sel: '#callPalette [class*=item], #callPalette [class*=call]', at: 'b' },
      { n: 5, sel: '#inpCall', at: 'l' },
    ],
  },
  tuneTo('tune-afsk', 14085000, 'USB-D'),
  {
    name: 'qrplog-rtty-palette', url: '/log', wait: 9000,
    prepare: async (p, h) => { await rttyAir(p, h); }, after: async (p, h) => { await h.closePeer(); }, viewport: { width: 1400, height: 760 },
    storage: only({ 'wifilt-rtty-panel': { open: true, x: 40, width: 560, height: 340 } }),
    clip: ['#rttyPanel'], pad: 18,
    marks: [
      { n: 1, sel: '#rttyPanelHead', at: 'tl', dx: 12, box: false },
      { n: 2, sel: '#rttyPanelZoom', at: 'b' },
      { n: 3, sel: '#rttyPanelClean', at: 'b' },
      { n: 4, sel: '#rttyPanelState', at: 'b' },
      { n: 5, sel: '#rttyPanelClose', at: 'r', dx: 2 },
      { n: 6, sel: '#rttyPanelLive', at: 'r', dx: -24, out: 0, box: false },
      { n: 7, sel: '#rttyPanelWaterfall', at: 'r', dx: -24, out: 0, box: false },
      { n: 8, sel: '#rttyPanelRx', at: 'tr', dx: -24, dy: 24, out: 0, box: false },
    ],
  },
  tuneTo('tune-rtty', 14085000, 'RTTY'),
  {
    name: 'tune-cw', url: '/state', noShot: true, wait: 500, prepare: async (p, h) => {
      found = await (await fetch(h.BASE + '/state?radio=lan')).json();
      console.log('   tune-cw: found the radio at', found.frequency, found.mode);
      await post(h, { type: 'setFrequency', frequency: '7025000' });
      await h.sleep(700);
      await post(h, { type: 'setMode', mode: 'CW' });
      if (process.env.MANUAL_TRAFFIC !== '0') await post(h, { type: 'civ.raw', data: '14090128' });   // CW pitch 600 Hz, as cw-air.js
      await h.sleep(1500);
    },
  },
  {
    name: 'qrplog-cw-palette', url: '/log', wait: 8000,
    prepare: async (p, h) => { await cwAir(h); }, viewport: { width: 1400, height: 760 },
    storage: only({ 'wifilt-cw-panel': { open: true, x: 40, width: 520, height: 260, gap: 120 } }),
    clip: ['#cwPanel'], pad: 18,
    marks: [
      { n: 1, sel: '#cwPanelHead', at: 'tl', dx: 12, box: false },
      { n: 2, sel: '#cwPanelAuto', at: 'b' },
      { n: 3, sel: '#cwPanelClear', at: 'b' },
      { n: 4, sel: '#cwPanelState', at: 'b' },
      { n: 5, sel: '#cwPanelGear', at: 'b' },
      { n: 6, sel: '#cwPanelClose', at: 'r', dx: 2 },
      { n: 7, sel: '#cwPanelStrip', at: 'r', dx: -24, out: 0, box: false },
      { n: 8, sel: '#cwPanelRx', at: 'tr', dx: -24, dy: 24, out: 0, box: false },
    ],
  },
  {
    name: 'tune-back', url: '/state', noShot: true, wait: 500, prepare: async (p, h) => {
      if (!found || !found.frequency) { console.warn('   tune-back: nothing to restore'); return; }
      for (let i = 0; i < 3; i++) {
        await post(h, { type: 'setFrequency', frequency: String(found.frequency) });
        await h.sleep(700);
        if (found.mode) await post(h, { type: 'setMode', mode: found.mode });
        await h.sleep(1500);
        const now = await (await fetch(h.BASE + '/state?radio=lan')).json();
        if (now.frequency === found.frequency && now.mode === found.mode) break;
        console.warn('   tune-back: radio still at', now.frequency, now.mode);
      }
      found = null;
    },
  },
  {
    name: 'qrplog-ts480', url: '/log', wait: 15000, viewport: { width: 1400, height: 760 },
    storage: only({ 'wifilt-ts480-panel': { open: true, x: 500, width: 480, af: false } }),
    prepare: async (p, h) => {
      const base = 'http://' + new URL(h.BASE).hostname + ':8765/ts480/';
      if (!await p.$('.ltx480-pal')) for (const f of ['config.js', 'qrplog.js']) await p.addScriptTag({ url: base + f });
      await h.sleep(3000);
      if (await p.evaluate(() => /POWER OFF/.test(document.querySelector('.ltx480-pal').textContent))) await p.evaluate(() => document.querySelector('.ltx480-pal-head button').click());   // the simulator starts switched off
      await h.sleep(6000);
    },
    clip: ['.ltx480-pal'], pad: 18,
    marks: [
      { n: 1, sel: '.ltx480-pal-title', at: 'tl' },
      { n: 2, sel: '.ltx480-pal-head button', i: 0, at: 'b' },
      { n: 4, sel: '.ltx480-pal-head button:last-child', at: 'r', dx: 2 },
      { n: 5, sel: '.ltx480-pal-body', at: 'c', dx: 60, out: 0, box: false },
      { n: 6, sel: '.ltx480-grip', at: 'br' },
    ],
  },
  {
    name: 'qrplog-stats', url: '/log', wait: W, storage: only({ 'wifilt-log-stats': { open: true, x: 600, y: 200 } }),
    prepare: async (p, h) => { await p.select('#statsMult', 'prefixes').catch(() => {}); await h.sleep(800); },
    clip: ['#statsPanel'], pad: 20,
    marks: [
      { n: 1, sel: '#statsThead', at: 'l', dx: -8 },
      { n: 2, sel: '#statsQso', at: 'r', dx: 4 },
      { n: 3, sel: '#statsMult', at: 'l', dx: -8 },
      { n: 4, sel: '#statsClose', at: 'r', dx: 4 },
    ],
  },
  {
    name: 'qrplog-gitsync', url: '/log', wait: W, storage: only(), redact: GS_REDACT, viewport: { width: 1400, height: 900 },
    prepare: async (p, h) => { await p.click('#btnGitSyncCfg'); await h.sleep(1500); },
    clip: ['#gsPanel'], pad: 18,
    marks: [
      { n: 1, sel: '#gsStatus', at: 'l', dx: -8 },
      { n: 2, sel: '#gsRepo', at: 'l', dx: -8 },
      { n: 3, sel: '#gsBranch', at: 'l', dx: -8 },
      { n: 4, sel: '#gsPath', at: 'l', dx: -8 },
      { n: 5, sel: '#gsToken', at: 'l', dx: -8 },
      { n: 6, sel: '#gsSave', at: 'l', dx: -8 },
      { n: 7, sel: '#gsSyncNow', at: 'r', dx: 6 },
      { n: 8, sel: '#gsUnconf button, #gsUnconf', at: 'l', dx: -8 },
      { n: 9, sel: '#gsGuide', at: 'l', dx: -8 },
      { n: 10, sel: '#gsViewer', at: 'r', dx: 6 },
      { n: 11, sel: '#gsClose', at: 'r', dx: 4 },
    ],
  },
  {
    name: 'qrplog-freetx', url: '/log', wait: W, storage: only(), viewport: { width: 1400, height: 760 },
    prepare: async (p, h) => { await p.focus('#inpCall'); await alt(p, 'k'); await h.sleep(800); await p.keyboard.type('TNX FER QSO', { delay: 40 }); await h.sleep(500); },
    clip: ['#freeTxBar', '#inpExch', '#inpCall'], pad: 20,
    marks: [
      { n: 1, sel: '#freeTxRoute', at: 'tl' },
      { n: 2, sel: '#inpFreeTx', at: 't' },
      { n: 3, sel: '#freeTxBar [class*=count]', at: 'tr' },
    ],
  },
  {
    name: 'qrplog-qso-edit', url: '/log', wait: W, storage: only(),
    clip: '#qsoEditModal .lm-box', pad: 16,
    prepare: async (p, h) => {
      await p.evaluate(() => { const rows = [...document.querySelectorAll('#logJournalBody > *')].filter(r => /W1AW/.test(r.textContent)); if (rows[0]) rows[0].click(); });
      await h.sleep(1500);
    },
    marks: [
      { n: 1, sel: '#qeCall', at: 'tl' },
      { n: 2, sel: '#qeDate', at: 'tl' },
      { n: 3, sel: '#qeTime', at: 'tl' },
      { n: 4, sel: '#qeFreq', at: 'tl' },
      { n: 5, sel: '#qeMode', at: 'tl' },
      { n: 6, sel: '#qeSnt', at: 'tl' },
      { n: 7, sel: '#qeRcv', at: 'tl' },
      { n: 8, sel: '#qeExch', at: 'tl' },
      { n: 9, sel: '#qeDelete', at: 'tl' },
      { n: 10, sel: '#qeCancel', at: 'tl' },
      { n: 11, sel: '#qeSave', at: 'tr' },
    ],
  },
  {
    name: 'qrplog-dxc-split', url: '/log', wait: 15000, storage: only({ 'wifilt-log-split': { open: true, leftPx: 620 } }),
    viewport: { width: 1600, height: 820 },
    marks: [
      { n: 1, sel: '.log-split-left, #logSplitLeft, [class*=split-left]', at: 'tl', dx: 40, dy: 60, out: 0, box: false },
      { n: 2, sel: '.log-split-divider, [class*=split-div], [class*=splitter], [class*=gutter]', at: 'c', out: 0 },
      { n: 3, sel: '.log-split-right', at: 'tl', dx: 40, dy: 120, out: 0, box: false },
      { n: 4, text: 'DXC', in: 'a,button', at: 'b' },
    ],
  },
];
