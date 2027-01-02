// The SWR palette (data/swr.js). IT TRANSMITS over the whole band: only on
// tools/manual-stand.sh, whose fake radio has an antenna (--antenna).
if (!process.env.MANUAL_LEVEL) { module.exports = []; return; }
module.exports = [
  {
    name: 'swr-palette', url: '/log', wait: 7000, viewport: { width: 1400, height: 760 },
    clip: '.swr', pad: 0,
    prepare: async (p, h) => {
      await h.tune(h.BASE, 14074000, 'USB-D'); await h.sleep(1500);
      await h.clickText(p, 'SWR', 'a'); await h.sleep(2500);
      await p.evaluate(() => document.querySelector('.swr .go').click());
      await h.sleep(3000);
      await h.until(p, () => /Min /.test(document.querySelector('.swr-msg').textContent) && /Measure/.test(document.querySelector('.swr .go').textContent), null, 150000, 'the curve');
      const b = await (await p.$('.swr .plot')).boundingBox();
      await p.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5); await h.sleep(500);
    },
  },
];
