#!/usr/bin/env node
// Node half of tools/ohf-fer-compare.py: decode the same captures with data/ohf-demod.js.
"use strict";
const fs = require("fs");
const C = require("../data/ohf-core.js");
const D = require("../data/ohf-demod.js");
const data = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
let worse = 0;
console.log("gear   SNR  upstream  js");
for (const pt of data.points) {
  let up = 0, js = 0;
  for (const c of pt.captures) {
    const buf = Buffer.from(c.pcm16_b64, "base64"), a = new Float64Array(buf.length >> 1);
    for (let i = 0; i < a.length; i++) a[i] = buf.readInt16LE(2 * i) / 32768;
    const r = new D.HarqRx().decodeBaseband(D.audioToBaseband(a, 16000, C.CARRIER_HZ), {});
    if (r.payloadOk && C.toHex(r.payload) === c.payload_hex) js++;
    if (c.upstream_ok) up++;
  }
  const n = pt.captures.length;
  if (js + Math.max(1, Math.round(0.25 * n)) < up) worse++;
  console.log(pt.gear.padEnd(4), String(pt.snr_db).padStart(6), String(up + "/" + n).padStart(8), String(js + "/" + n).padStart(6));
}
console.log(worse ? worse + " point(s) where JS is clearly behind upstream" : "JS within tolerance of upstream at every point");
process.exit(worse ? 1 : 0);
