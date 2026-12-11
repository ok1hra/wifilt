// UPDATE (/update.html, PC and Raspberry Pi) and WATCH (/watch.html).
// "Update now" and "Check now" are never pressed.
//
// update-main is taken from the real interface. The other update-* shots play
// a locked Raspberry Pi with a new build waiting (or an update under way) by
// answering /update/info and /update/status from here, so nothing is ever
// downloaded or installed; any running native WIFILT serves the rest:
//   node tools/manual-shots.js --base http://127.0.0.1:8833 --only update-banner,... update-watch
const NOW = Math.floor(Date.now() / 1000);
const FROM = '20261208.1', TO = '20261211';
const updInfo = (extra) => ({
  rev: '20261208', build: 1, version: FROM, platform: 'linux', host: 'RPI', busy: false, tx: false, unattended: false,
  updater: Object.assign({
    mode: 'pi-locked', locked: true, lockable: true, lockNext: false, state: 'idle', pct: 0,
    check: {
      rev: TO, build: 0, version: TO, installed: '20261208', installedBuild: 1, installedVersion: FROM,
      platform: 'linux-arm64', asset: 'wifilt-' + TO + '-linux-arm64.tar.gz', size: 9640000, sha256: '',
      channel: 'pages', tokenNeeded: false, checkedAt: NOW - 1260, error: '',
      oi3: { have: true, installed: '20261113', latest: '20261210' },
    },
  }, extra || {}),
});
const PHASES = ['check', 'download', 'verify', 'unlock', 'backup', 'stop', 'install', 'oi3', 'start', 'health', 'relock', 'done'];
const LOG = [
  '----- wifilt-update 2026-12-11T09:12:05+01:00 mode=pi-locked dry=0 -----',
  '[check] looking for the newest build',
  'installed ' + FROM + ', newest ' + TO + ' (wifilt-' + TO + '-linux-arm64.tar.gz, 9640000 B)',
  '[download] downloading wifilt-' + TO + '-linux-arm64.tar.gz',
];
const LOG_UNLOCK = LOG.concat([
  'downloaded 9640000 B',
  '[verify] checking SHA256 and the package',
  '[unlock] preparing the update on the real root file system',
  '[unlock] unlocking and rebooting -- the update continues by itself',
]);
const LOG_DONE = LOG_UNLOCK.concat([
  '----- resumed after the unlock reboot 2026-12-11T09:13:38+01:00 -----',
  '[backup] saving the current installation',
  '[stop] stopping WIFILT (the page will reconnect)',
  'running before: wifilt local-trx',
  '[install] installing ' + TO,
  'pi-setup packages: all present',
  '[oi3] checking the OI3 firmware',
  'OI3 firmware 20261113 -> 20261210 (board 3.4, /dev/oi3)',
  'OI3 firmware 20261210 flashed to /dev/oi3',
  '[start] starting wifilt local-trx',
  '[health] waiting for the new version to answer',
  'WIFILT ' + TO + ' answers on port 80',
  'updated to ' + TO,
  '[relock] locking the system again and rebooting',
]);
const updStatus = (o) => Object.assign({
  id: 'r1', from: FROM, to: TO, platform: 'linux-arm64', mode: 'pi-locked', state: 'running', dry: 0,
  phases: PHASES, phasePct: 0, pct: 0, bytes: 0, total: 0, msg: '', error: '', startedAt: NOW - 40, ts: NOW - 1,
}, o);
const statusDownload = updStatus({
  phase: 'download', phaseIdx: 1, phasePct: 62, pct: 17, bytes: 5976800, total: 9640000,
  msg: 'downloading wifilt-' + TO + '-linux-arm64.tar.gz', log: LOG,
});
const statusUnlock = updStatus({
  state: 'offline', phase: 'unlock', phaseIdx: 3, phasePct: 0, pct: 33, bytes: 9640000, total: 9640000,
  msg: 'unlocking and rebooting -- the update continues by itself', log: LOG_UNLOCK,
});
// the updater's last word is "relock" before fslock reboots; back up and
// locked, wifilt reports that run as done (nativeUpdateStatusJson)
const statusDone = updStatus({
  state: 'done', phase: 'relock', phaseIdx: 10, phasePct: 0, pct: 85, bytes: 9640000, total: 9640000,
  startedAt: NOW - 260, ts: NOW - 90, msg: 'locking the system again and rebooting', log: LOG_DONE,
});
const openLog = async (p, h) => { await p.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; })); await h.sleep(400); };

module.exports = [
  {
    name: 'update-main', url: '/update.html', wait: 5000, viewport: { width: 1100, height: 520 },
    marks: [
      { n: 1, sel: '#revInstalled', at: 'tl' },
      { n: 2, sel: '#revNewest', at: 'tr' },
      { n: 3, sel: '#overviewState', at: 'r', dx: 6 },
      { n: 4, sel: '#oi3Line', at: 'r', dx: 6 },
      { n: 5, sel: '#checkedAt', at: 'r', dx: 6 },
      { n: 6, sel: '#btnCheck', at: 'r', dx: 6 },
      { n: 7, sel: '#link', at: 'b' },
    ],
  },
  {
    // the navigation bar and the note at the bottom of every other page
    // (the local instance's own PC dBm and its empty SETUP page are hidden: a
    // wired Pi shows no dBm, and the page under the note is not the point)
    name: 'update-banner', url: '/setup', wait: 7000, viewport: { width: 1100, height: 210 },
    css: '.topbar-wifi-rssi, .topbar-wifi-rssi + .topbar-fw-sep { display: none !important; }' +
      ' body > *:not(.topbar):not(.upd-banner):not(.__mshot):not(header) { visibility: hidden; }',
    intercept: { '/update/info': { json: updInfo() } },
    storage: { wifiltUpdateBannerDismissed: null },
    marks: [
      { n: 1, sel: '.topbar-fw a.fw-update-link', at: 'b' },
      { n: 2, sel: '.upd-banner a', at: 'b' },
      { n: 3, sel: '.upd-banner button', at: 'b' },
    ],
  },
  {
    name: 'update-available', url: '/update.html', wait: 4000, viewport: { width: 1100, height: 580 },
    intercept: { '/update/info': { json: updInfo() }, '/update/status': { json: { state: 'idle' } } },
    marks: [
      { n: 1, sel: '#revNewest', at: 'tr' },
      { n: 2, sel: '#oi3Line', at: 'r', dx: 6 },
      { n: 3, sel: '#newsLine', at: 'r', dx: 6 },
      { n: 4, sel: '#planList', at: 'r', dx: 6 },
      { n: 5, sel: '#btnUpdate', at: 'r', dx: 6 },
    ],
  },
  {
    name: 'update-progress', url: '/update.html', wait: 4000, viewport: { width: 1100, height: 720 },
    intercept: { '/update/info': { json: updInfo({ state: 'running', pct: 17 }) }, '/update/status': { json: statusDownload } },
    prepare: openLog,
    marks: [
      { n: 1, sel: '#progBar', at: 'r', dx: 6 },
      { n: 2, sel: '#phaseList', at: 'r', dx: 6 },
      { n: 3, sel: '#logBox summary', at: 'r', dx: 6 },
      { n: 4, sel: '#btnCancel', at: 'r', dx: 6 },
    ],
  },
  {
    // after the first answer the interface goes quiet: the unlock reboot
    name: 'update-reboot', url: '/update.html', wait: 23000, viewport: { width: 1100, height: 640 },
    intercept: {
      '/update/info': (n) => n === 0 ? { json: updInfo({ state: 'offline', pct: 33 }) } : { abort: true },
      '/update/status': (n) => n === 0 ? { json: statusUnlock } : { abort: true },
    },
    marks: [
      { n: 1, sel: '#link', at: 'b' },
      { n: 2, sel: '#offlineMsg', at: 'r', dx: 6 },
    ],
  },
  {
    name: 'update-done', url: '/update.html', wait: 4000, viewport: { width: 1100, height: 545 },
    intercept: { '/update/info': { json: Object.assign(updInfo({ check: Object.assign(updInfo().updater.check, { installed: TO, installedBuild: 0, installedVersion: TO }) }), { rev: TO, build: 0, version: TO }) }, '/update/status': { json: statusDone } },
    prepare: async (p, h) => { await openLog(p, h); await p.evaluate(() => { const l = document.getElementById('resLog'); l.scrollTop = l.scrollHeight; }); },
    marks: [
      { n: 1, sel: '#resTitle', at: 'r', dx: 6 },
      { n: 2, sel: '#resLog', at: 'r', dx: 6 },
      { n: 3, sel: '#btnReload', at: 'b' },
    ],
  },
  {
    name: 'watch-main', url: '/watch.html', wait: 9000, viewport: { width: 1200, height: 800 },
    prepare: async (p, h) => { await p.evaluate(() => { const w = document.getElementById('waterfallToggle'); if (w && !w.checked) w.click(); }); await h.sleep(4000); },
    marks: [
      { n: 1, sel: '#holder', at: 'b' },
      { n: 2, sel: '#viewers', at: 'b' },
      { n: 3, sel: '#tabs', at: 'tl' },
      { n: 4, sel: '#waterfallToggle', at: 'l', dx: -8 },
      { n: 5, sel: '#listenToggle', at: 'l', dx: -8 },
      { n: 6, sel: '#waterfall', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
      { n: 7, sel: '#view', at: 'tl', dx: 30, dy: 20, out: 0, box: false },
    ],
  },
];
