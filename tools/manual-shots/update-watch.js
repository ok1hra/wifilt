// UPDATE (/update.html, PC and Raspberry Pi) and WATCH (/watch.html).
// "Update now" and "Check now" are never pressed.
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
