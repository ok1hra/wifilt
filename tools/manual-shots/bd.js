// BD (/bd). Only a RemoteQTH board of HW rev 04+ serves this page, so the page
// itself comes from data/bd.html and its config from the defaults; the
// frequency highlight is the real radio's (/state).
module.exports = [
  {
    name: 'bd-main', url: '/bd', wait: 9000, viewport: { width: 1300, height: 900 },
    intercept: { '/bd': { file: 'data/bd.html' }, '/api/bd-config': { json: {} }, '/api/status': { json: {} } },
    fullPage: true, serveData: true,
    // the page's own /state poll does not get through the interception: ask from node
    prepare: async (p, h) => { const d = await fetch(h.BASE + '/state').then(r => r.json()); await p.evaluate((k) => { bdHighlightTable(k); document.querySelectorAll('.topbar *').forEach(e => { if (/OFFLINE/.test(e.textContent) && !e.children.length) e.remove(); }); }, Math.round((d.frequency || 0) / 1000)); await h.sleep(300); },
    marks: [
      { n: 1, sel: '#bd-source', at: 'tl' },
      { n: 2, sel: '#bd-defaults', at: 'tr' },
      { n: 3, text: 'fMin (kHz)', in: 'th', at: 'tl' },
      { n: 4, text: 'fMax (kHz)', in: 'th', at: 'tr' },
      { n: 5, sel: '.bd-outputs-header', at: 't' },
      { n: 6, sel: '.bd-cell-green, .bd-cell-red', at: 'r', dx: 6 },
    ],
  },
];
