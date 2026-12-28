#!/usr/bin/env node
"use strict";
// data/swr.js without a browser: which frequencies are measured, the limit's
// crossings and the chart, against simulated antennas.   node tools/swr-core-test.js
const C = require("../data/swr.js");
let bad = 0, n = 0;
const ok = (name, cond, d) => { n++; if (!cond) { bad++; console.log("FAIL " + name, d === undefined ? "" : JSON.stringify(d)); } };
function measure(band, f, dead) {
  let pts = [], rounds = 0;
  for (let plan; (plan = C.next(pts, band)).length; ) {
    ok("batch fits the firmware", plan.length <= 48, plan.length);
    ok("inside the band", plan.every(h => h > band.lo && h < band.hi && Number.isInteger(h)));
    ok("nothing measured twice", plan.every(h => !pts.some(p => p[0] === h)));
    pts = pts.concat(plan.map(h => [h, dead && dead(h) ? 0 : Math.min(999, Math.round(f(h) * 100)), 25]));
    if (++rounds > 12) { ok("the rounds end", false); break; }
  }
  return pts;
}
const vee = (f0, half) => h => 1.1 + 0.4 * (Math.abs(h - f0) / half) ** 1.5;
ok("region 1/2/3", C.regionOf("JO70") === 1 && C.regionOf("FN31") === 2 && C.regionOf("PM95") === 3 && C.regionOf("") === 1);
ok("40 m by region", C.bandOf(7.1e6, 1).hi === 7.2e6 && C.bandOf(7.1e6, 2).hi === 7.3e6 && C.bandOf(7.25e6, 1) === null);
ok("80 m by region", [1, 2, 3].map(r => C.bandOf(3.6e6, r).hi).join() === "3800000,4000000,3900000");

for (const b of C.BANDS) {
  const band = C.bandOf(b[1] * 1000, 1), span = band.hi - band.lo, f0 = band.lo + span * 0.4, half = span * 0.2;
  const pts = measure(band, vee(f0, half)), g = C.good(pts), x = C.crossings(g);
  ok(b[0] + ": both crossings, close", x.length === 2 && Math.abs(x[0] - (f0 - half)) < span / 100 && Math.abs(x[1] - (f0 + half)) < span / 100, x);
  const under = g.filter(p => p[1] < 150);
  ok(b[0] + ": fine under the limit", under.length >= 15 && under.every((p, i) => !i || p[0] - under[i - 1][0] <= span / 30), under.length);
  ok(b[0] + ": 25-60 points", pts.length >= 25 && pts.length <= 60, pts.length);
}
const m20 = C.bandOf(14.1e6, 1);
ok("flat antenna: at most 60 points", measure(m20, () => 1.2).length <= 60);
ok("bad antenna: few points", measure(m20, h => 4 + (h - 14e6) / 1e6).length <= 25);
const loop = C.crossings(C.good(measure(C.bandOf(3.6e6, 1), vee(3612000, 5000))));
ok("a narrow loop between two coarse points is found", loop.length === 2, loop);
const holes = measure(m20, vee(14.15e6, 80000), h => h > 14.3e6);
ok("frequencies without power are dropped, once", C.good(holes).every(p => p[0] <= 14.3e6) && C.crossings(C.good(holes)).length === 2);
const g = C.good(measure(m20, vee(14.15e6, 80000))), svg = C.chart(g, m20, 14.1e6);
ok("the crossings are on the scale", /class="x">1407\d(\.\d)?</.test(svg) && /class="x">142(29|3\d)(\.\d)?</.test(svg), C.crossings(g));
ok("the part over 1.5 is marked", svg.includes('class="over"') && !C.chart(C.good(measure(m20, () => 1.2)), m20, 0).includes('class="over"'));
ok("no NaN", !/NaN|undefined/.test(svg + C.chart([], m20, 0)));
ok("summary", /^Min 1\.1\d at 141\d\d(\.\d)? kHz · under 1\.5: 1407\d–142\d\d kHz$/.test(C.summary(g).text), C.summary(g));
console.log(`${n - bad}/${n}`);
process.exit(bad ? 1 : 0);
