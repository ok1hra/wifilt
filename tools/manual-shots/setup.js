// SETUP (/setup): the six steps, then each section opened. Nothing is saved:
// no Save & Restart, no VERIFY, no FIND RADIO, no Arm/Revoke.
const V = { width: 1200, height: 900 };
const CSS = '.topbar{position:static!important}';
const W = 9000;
// private values that must not reach a public manual
const REDACT = {
  '#vpnSection input[type=text]': 'OK1ABC-RPI',
};
const redactVpn = async (p) => p.evaluate(() => {
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = walk.nextNode())) n.nodeValue = n.nodeValue
    .replace(/\b10\.\d+\.\d+\.\d+\b/g, '10.20.30.40')
    .replace(/OK1HRA-RPI/g, 'OK1ABC-RPI');
});
const VPN = {
  '/vpn/status': { json: {
    mode: 'ok', reason: '', locked: false, paired: true, enabled: true, desc: 'OK1ABC-RPI', supernode: 'remoteqth.com:82', community: 'wl-demo0000',
    tap: true, ip: '10.20.30.40/24', edge: true, sn: { addr: 'remoteqth.com:82', age: 12 },
    peers: [{ desc: 'OK1ABC-LAPTOP', ip: '10.20.30.57/24', mode: 'p2p', age: 4 }], at: 1, viaVpn: false, edgeError: '', helper: null } },
  '/vpn/code': { json: { code: '' } },
};
const labels = (sec, count, from) => Array.from({ length: count }, (_, i) => ({ n: (from || 1) + i, sel: `#${sec} .setup-section-body label`, i, at: 'tl' }));
const openStep = (i) => async (p, h) => {
  await p.evaluate((i) => { const heads = document.querySelectorAll('.spine-step .spine-head'); if (heads[i] && heads[i].getAttribute('aria-expanded') !== 'true') heads[i].click(); }, i);
  await h.sleep(1500);
};
const step = (name, i, marks) => ({ name, url: '/setup', wait: W, viewport: V, css: CSS, prepare: openStep(i), clip: `.spine-step:nth-of-type(${i + 1})`, pad: 14, marks });
const section = (name, id, marks, extra) => Object.assign({
  name, url: '/setup', wait: W, viewport: V, css: CSS,
  prepare: async (p, h) => { await p.evaluate((id) => { const d = document.getElementById(id); d.open = true; d.scrollIntoView({ block: 'start' }); }, id); await h.sleep(2500); await redactVpn(p); },
  clip: '#' + id, pad: 16, redact: REDACT, marks,
}, extra || {});

module.exports = [
  {
    name: 'setup-main', url: '/setup', wait: W, viewport: V, fullPage: true,
    prepare: async (p, h) => { await redactVpn(p); },
    marks: [
      { n: 1, sel: '.setup-badge-legend', at: 'tl' },
      { n: 2, sel: '.spine-step', i: 0, at: 'r', dx: -30, out: 0, box: false },
      { n: 3, sel: '.spine-step', i: 1, at: 'r', dx: -30, out: 0, box: false },
      { n: 4, sel: '.spine-step', i: 2, at: 'r', dx: -100, out: 0, box: false },
      { n: 5, sel: '.spine-step', i: 3, at: 'r', dx: -30, out: 0, box: false },
      { n: 6, sel: '.spine-step', i: 4, at: 'r', dx: -30, out: 0, box: false },
      { n: 7, sel: '.spine-step', i: 5, at: 'tr', dx: -30, dy: 22, out: 0, box: false },
      { n: 8, sel: '.spine-whatnext', at: 'tr', dx: -30, dy: 16, out: 0, box: false },
      { n: 9, sel: '.spine-trouble', at: 'r', dx: -30, out: 0, box: false },
      { n: 10, sel: '#txGainSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 11, sel: '#modeSettingsSection button, #modeSettingsSection a', at: 'tl' },
      { n: 12, sel: '#dxcSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 13, sel: '#rkeySection', at: 'r', dx: -30, out: 0, box: false },
      { n: 14, sel: '#webPacingSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 15, sel: '#trxnetSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 16, sel: '#logSettingsSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 17, sel: '#logsyncSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 18, sel: '#vpnSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 19, sel: '#unattendedSection', at: 'r', dx: -30, out: 0, box: false },
      { n: 20, text: 'Save & Restart', in: 'button', at: 'tl' },
      { n: 21, text: 'discard changes', in: 'a,button,span', at: 'tr' },
      { n: 22, text: 'Download config', in: 'a,button,label', contains: true, at: 'tl' },
      { n: 23, text: 'Upload config', in: 'a,button,label', contains: true, at: 'tr' },
    ],
  },
  step('setup-step-network', 0),
  step('setup-step-identity', 1, [
    { n: 1, sel: '#identityCall', at: 'tl' },
    { n: 2, sel: '#identityLocator', at: 'tl' },
  ]),
  step('setup-step-radio', 2),
  step('setup-step-audio', 3),
  step('setup-step-transmit', 4),
  step('setup-step-browser', 5),
  section('setup-txgain', 'txGainSection', [
    { n: 1, sel: '#txGainTable', at: 'tl' },
    { n: 2, sel: '#txGainTable button', at: 'r', dx: 4 },
    { n: 3, text: 'CALIBRATE (WSPR PAGE) ↗', in: 'a,button', at: 'tl' },
    { n: 4, sel: '#txGainForget', at: 'tr' },
  ]),
  section('setup-dxcluster', 'dxcSection', labels('dxcSection', 6).concat([{ n: 7, sel: '#dxcLoginCall', at: 'r', dx: 4 }]), {
    prepare: async (p, h) => {
      await p.evaluate(() => { const d = document.getElementById('dxcSection'); d.open = true; d.scrollIntoView({ block: 'start' }); });
      await h.sleep(1500);
    } }),
  section('setup-rkey', 'rkeySection', labels('rkeySection', 4).concat([
    { n: 5, sel: '#btnRkeyGenerate', at: 'tr' },
    { n: 6, sel: '#rkeyGrid', at: 'tl' },
  ])),
  section('setup-webserver', 'webPacingSection', labels('webPacingSection', 3).concat([
    { n: 4, text: 'Open WATCH', in: 'a', at: 'r', dx: 4 },
  ])),
  section('setup-trxnet', 'trxnetSection', labels('trxnetSection', 4).concat([
    { n: 5, sel: '#btnUseIpOctet', at: 'tr' },
    { n: 6, sel: '#trxnetPeers', at: 'tl' },
  ])),
  section('setup-log', 'logSettingsSection', [{ n: 1, sel: '#ls_blockedDxcc', at: 'tl' }]),
  section('setup-logsync', 'logsyncSection', [{ n: 1, text: 'OPEN LOGSYNC ↗', in: 'a,button', at: 'tl' }]),
  // a paired station with one laptop in its network; nothing is installed or joined
  section('setup-vpn', 'vpnSection', [
    { n: 1, text: 'State', in: 'td,dt,span,div,th', at: 'l', dx: -10 },
    { n: 2, text: 'Connected to the VPN', in: 'label,span', contains: true, at: 'l', dx: -10, box: false },
    { n: 3, text: 'Device name', in: 'label,span,div,td,dt', contains: true, at: 'l', dx: -10, box: false },
    { n: 4, text: 'Pairing code', in: 'label,span,div,td,dt', contains: true, at: 'l', dx: -10, box: false },
    { n: 5, text: 'SHOW', in: 'button', at: 'b' },
    { n: 6, text: 'COPY', in: 'button', at: 'b' },
    { n: 7, text: 'QR', in: 'button', at: 'b' },
    { n: 8, text: 'Devices in this VPN', in: 'div,span,legend', contains: true, at: 'l', dx: -10, box: false },
    { n: 9, text: 'Advanced', in: 'summary,span,div', at: 'l', dx: -10, box: false },
    { n: 10, text: 'LEAVE NETWORK', in: 'button', at: 'tr' },
  ], {
    intercept: VPN,   // made up already, nothing to mask
    prepare: async (p, h) => { await p.evaluate(() => { const d = document.getElementById('vpnSection'); d.open = true; d.scrollIntoView({ block: 'start' }); }); await h.sleep(2500); },
  }),
  section('setup-unattended', 'unattendedSection', [
    { n: 1, sel: '#unattendedGrid', at: 'tl' },
    { n: 2, sel: '#unattendedRevoke', at: 'tl' },
    { n: 3, sel: '#unattendedExtend button, #unattendedExtend', at: 'tl' },
    { n: 4, sel: '#unattendedLog', at: 'tl' },
  ]),
];
