// LOGSYNC (/datasync). Sync, Export and Import are never pressed.
const V = { width: 1200, height: 900 };
const CSS = '.topbar{position:static!important}';
const openNth = (i) => async (p, h) => {
  await p.evaluate((i) => { const d = document.querySelectorAll('details.ds-section')[i]; d.open = true; d.scrollIntoView(); }, i);
  await h.sleep(1200);
};
module.exports = [
  {
    name: 'logsync-main', url: '/datasync', wait: 6000, viewport: V, fullPage: true,
    marks: [
      { n: 1, sel: '.ds-info-head', at: 'tl' },
      { n: 2, sel: '#pairDeviceLabel', at: 'r', dx: 6 },
      { n: 3, sel: '#btnSync', at: 'r', dx: 6 },
      { n: 4, sel: '#peerIpInput', at: 'r', dx: 6 },
      { n: 5, sel: 'details.ds-section', i: 0, at: 'r', dx: -30, out: 0, box: false },
      { n: 6, sel: 'details.ds-section', i: 1, at: 'r', dx: -30, out: 0, box: false },
      { n: 7, sel: 'details.ds-section', i: 2, at: 'r', dx: -30, out: 0, box: false },
    ],
  },
  {
    name: 'logsync-status', url: '/datasync', wait: 6000, viewport: V, css: CSS, prepare: openNth(0),
    clip: 'details.ds-section:nth-of-type(1)', pad: 14,
    marks: [
      { n: 1, sel: '#infoDeviceId', at: 'r', dx: 6 },
      { n: 2, sel: '#infoQsoCount', at: 'r', dx: 6 },
      { n: 3, sel: '#stPhase', at: 'r', dx: 6 },
      { n: 4, sel: '#syncLog', at: 'tl' },
    ],
  },
  {
    name: 'logsync-backup', url: '/datasync', wait: 6000, viewport: V, css: CSS, prepare: openNth(1),
    clip: 'details.ds-section:nth-of-type(2)', pad: 14,
    marks: [
      { n: 1, sel: '#btnExport', at: 'tl' },
      { n: 2, sel: 'details.ds-section:nth-of-type(2) .ds-import-label', at: 'tl' },
    ],
  },
  {
    name: 'logsync-import', url: '/datasync', wait: 6000, viewport: V, css: CSS, prepare: openNth(2),
    clip: 'details.ds-section:nth-of-type(3)', pad: 14,
    marks: [
      { n: 1, sel: 'details.ds-section:nth-of-type(3) .ds-import-label', at: 'tl' },
    ],
  },
];
