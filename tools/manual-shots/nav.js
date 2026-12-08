// The navigation bar every page carries, and the About panel behind the logo.
module.exports = [
  {
    name: 'nav-bar', url: '/setup', wait: 7000, viewport: { width: 1000, height: 300 },
    clip: '.topbar', pad: 16,
    marks: [
      { n: 1, sel: '.brand-about summary', at: 'b' },
      { n: 2, text: 'QRPLog', in: 'a', at: 'b' },
      { n: 3, text: 'DXC', in: 'a', at: 'b' },
      { n: 4, text: 'DATA', in: 'a', at: 'b' },
      { n: 5, text: 'SETUP', in: 'a', at: 'b' },
      { n: 6, sel: '.topbar-fw', at: 'b' },
    ],
  },
  {
    name: 'nav-about', url: '/setup', wait: 7000, viewport: { width: 1200, height: 500 },
    prepare: async (p, h) => { await p.click('.brand-about summary'); await h.sleep(800); },
    clip: ['.brand-about > div', '.brand-about summary'], pad: 16,
  },
];
