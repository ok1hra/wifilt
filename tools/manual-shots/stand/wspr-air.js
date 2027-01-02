#!/usr/bin/env node
// Several WSPR stations at once into station A's receiver on the manual's stand
// (the fake radio's --rx-udp port), from the next even minute: two frames unless
// told otherwise.   node wspr-air.js [frames]
'use strict';
const dgram = require('dgram');
const Wspr = require('../../../data/wspr-core.js');
const RATE = 8000, STEP = RATE / 50, SPACING = 12000 / 8192, SYMBOL = 8192 / 12000, PORT = 7001;
// callsign, locator, dBm, audio frequency, amplitude, which frame (0 = both)
const AIR = [
  ['DL1ABC', 'JO62', 37, 1423, 60, 0], ['G4AAA', 'IO91', 23, 1447, 16, 0], ['EA8ZZ', 'IL18', 23, 1466, 9, 0],
  ['OH2BH', 'KP20', 37, 1481, 34, 1], ['F5ZZZ', 'JN18', 30, 1502, 26, 0], ['SP9KDA', 'JO90', 20, 1519, 80, 2],
  ['W1AW', 'FN31', 37, 1538, 7, 0], ['LZ1BB', 'KN12', 23, 1554, 20, 1], ['9A1A', 'JN85', 27, 1571, 45, 2],
  ['4X1AA', 'KM72', 30, 1588, 12, 0],
].map(([callsign, locator, powerDbm, hz, amp, frame]) =>
  ({ hz, amp, frame, phase: 0, symbols: Wspr.encode({ callsign, locator, powerDbm, call: callsign, dbm: powerDbm }).symbols }));
const frames = Number(process.argv[2] || 2), socket = dgram.createSocket('udp4');
const start = Math.ceil((Date.now() - 500) / 120000) * 120000 + 1000;
console.log('on the air at', new Date(start).toISOString());
let n = 0;   // 20 ms blocks since start
(function tick() {
  const due = Math.floor((Date.now() - start) / 20);
  for (; n <= due; n++) {
    const block = Buffer.alloc(STEP * 2), frame = Math.floor(n / 6000);
    if (frame >= frames) { socket.close(); return; }
    for (let i = 0; i < STEP; i++) {
      const t = ((n % 6000) * STEP + i) / RATE, k = Math.floor(t / SYMBOL);
      let v = 0;
      if (k < 162) for (const s of AIR) if (!s.frame || s.frame === frame + 1) {
        s.phase += 2 * Math.PI * (s.hz + (s.symbols[k] - 1.5) * SPACING) / RATE;
        v += s.amp * Math.sin(s.phase);
      }
      block.writeInt16LE(Math.round(v * 2), i * 2);   // the stand's level is 0.5
    }
    socket.send(block, PORT, '127.0.0.1');
  }
  setTimeout(tick, 10);
})();
