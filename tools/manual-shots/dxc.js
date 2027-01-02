// DXC (/dxc.html), standalone window, with its filter menus and VOACAP.
// Clicking kHz retunes the radio -- never clicked here.
const V = { width: 1150, height: 620 };
const W = 15000;
const expand = async (p, h) => {
  await p.evaluate(() => { const b = document.getElementById('bar'); if (b && b.classList.contains('collapsed')) document.getElementById('barToggle').click(); });
  await h.sleep(500);
};
const menu = (name, btn, menuSel, marks) => ({
  name, url: '/dxc.html', wait: W, viewport: V,
  prepare: async (p, h) => { await p.click(btn); await h.sleep(800); },
  clip: [menuSel, btn], pad: 14, marks,
});

module.exports = [
  {
    name: 'dxc-main', url: '/dxc.html', wait: W, viewport: V,
    prepare: expand,
    marks: [
      { n: 1, text: 'UTC', in: 'th', at: 'b' },
      { n: 2, sel: '#freqFilterBtn', at: 'b' },
      { n: 3, sel: '#dxFilterBtn', at: 'b' },
      { n: 4, sel: '#dirFilterBtn', at: 'b' },
      { n: 5, sel: '#spotterFilterBtn', at: 'b' },
      { n: 6, sel: '#typeFilterBtn', at: 'b' },
      { n: 7, sel: '#modeFilterBtn', at: 'b' },
      { n: 8, sel: '#dbFilterBtn', at: 'b' },
      { n: 9, sel: '#repeatFilterBtn', at: 'b' },
      { n: 10, text: 'WPM', in: 'th', at: 'b' },
      { n: 11, text: 'Info', in: 'th', at: 'b' },
      { n: 12, sel: '.voa-ico', at: 'r', dx: 4 },
      { n: 13, sel: '#ws', at: 't' },
      { n: 14, sel: '#tn', at: 't' },
      { n: 15, sel: '#mapPill', at: 't' },
      { n: 16, sel: '#cnt', at: 't' },
      { n: 17, sel: '#cmd', at: 't' },
      { n: 18, sel: '#recon', at: 't' },
      { n: 19, sel: '#viewMode', at: 't' },
      { n: 20, sel: '#colbtn', at: 't' },
      { n: 21, sel: '#clear', at: 't' },
      { n: 22, sel: '#logDupeMode', at: 't' },
      { n: 23, sel: '#scrollToggle', at: 't' },
      { n: 24, sel: '#zoomIn', at: 't' },
      { n: 25, sel: '#zoomOut', at: 't' },
      { n: 26, sel: '#barToggle', at: 't' },
    ],
  },
  {
    name: 'dxc-collapsed', url: '/dxc.html', wait: W, viewport: { width: 700, height: 760 },
    prepare: async (p, h) => { await p.evaluate(() => { const b = document.getElementById('bar'); if (b && !b.classList.contains('collapsed')) document.getElementById('barToggle').click(); }); await h.sleep(500); },
    clip: '#bar', pad: 6,
  },
  menu('dxc-filter-khz', '#freqFilterBtn', '#freqMenu'),
  menu('dxc-filter-dx', '#dxFilterBtn', '#dxMenu'),
  menu('dxc-filter-km', '#dirFilterBtn', '#dirMenu'),
  menu('dxc-filter-spotter', '#spotterFilterBtn', '#spotterMenu'),
  menu('dxc-filter-type', '#typeFilterBtn', '#typeMenu'),
  menu('dxc-filter-mode', '#modeFilterBtn', '#modeMenu'),
  menu('dxc-filter-db', '#dbFilterBtn', '#dbMenu'),
  menu('dxc-filter-repeat', '#repeatFilterBtn', '#repeatMenu'),
  {
    name: 'dxc-columns', url: '/dxc.html', wait: W, viewport: V,
    prepare: async (p, h) => { await expand(p, h); await p.click('#colbtn'); await h.sleep(800); },
    clip: ['#cols', '#colbtn'], pad: 14,
  },
  {
    name: 'dxc-histogram', url: '/dxc.html', wait: W, viewport: V,
    prepare: async (p, h) => { await expand(p, h); await p.select('#viewMode', 'histogram'); await h.sleep(1500); },
    after: async (p, h) => { await p.select('#viewMode', 'table'); await h.sleep(300); },
  },
  {
    name: 'dxc-voacap', url: '/dxc.html', wait: W, viewport: { width: 1400, height: 900 },
    prepare: async (p, h) => {
      await p.evaluate(() => { const i = document.querySelector('.voa-ico'); if (i) i.click(); });
      await p.waitForFunction(() => /REL/.test((document.querySelector('.voa-read') || {}).textContent || ''), { timeout: 30000 }).catch(() => console.warn('   no VOACAP reading'));
      await h.sleep(1500);
    },
    clip: '.voa-pal', pad: 24,
    marks: [
      { n: 1, sel: '.voa-hd', at: 'l', dx: -10, box: false },
      { n: 2, sel: '.voa-x', at: 'l', dx: -8 },
      { n: 3, sel: '.voa-opts', at: 'l', dx: -8 },
      { n: 4, sel: '.voa-wheel', at: 'tl', dx: 20, dy: 20, out: 0, box: false },
      { n: 5, sel: '.voa-read', at: 'l', dx: -8 },
      { n: 6, sel: '.voa-leg', at: 'l', dx: -8 },
    ],
  },
];
