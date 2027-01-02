#!/usr/bin/env node
// A CW station at 600 Hz, 24 WPM, into station A's receiver on the manual's
// stand (the fake radio's --rx-udp port).   node cw-air.js [seconds]
'use strict';
const socket = require('dgram').createSocket('udp4');
const RATE = 8000, STEP = RATE / 50, PORT = 7001, DOT = 1.2 / 24, HZ = 600, AMP = 1600;
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', H: '....', K: '-.-', O: '---', Q: '--.-', R: '.-.', S: '...', T: '-', 1: '.----', 4: '....-' };
const keys = [];   // one entry per dot: is the key down
for (const c of 'CQ TEST OK4DC OK4DC TEST ') {
  if (c === ' ') { keys.push(0, 0, 0, 0); continue; }
  for (const e of MORSE[c]) keys.push(...(e === '.' ? [1] : [1, 1, 1]), 0);
  keys.push(0, 0);
}
const start = Date.now(), end = start + Number(process.argv[2] || 30) * 1000;
let n = 0, level = 0;
(function tick() {
  if (Date.now() > end) { socket.close(); return; }
  for (const due = Math.floor((Date.now() - start) / 20); n <= due; n++) {
    const block = Buffer.alloc(STEP * 2);
    for (let i = 0; i < STEP; i++) {
      const t = (n * STEP + i) / RATE, down = keys[Math.floor(t / DOT) % keys.length];
      level += (down - level) / 30;   // soft edges
      block.writeInt16LE(Math.round(AMP * level * Math.sin(2 * Math.PI * HZ * t)), i * 2);
    }
    socket.send(block, PORT, '127.0.0.1');
  }
  setTimeout(tick, 10);
})();
