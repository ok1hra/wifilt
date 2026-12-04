#!/usr/bin/env node
"use strict";

// DEC 2 = DeepRTTY (native builds): data/deeprtty.js + data/deeprtty-stream.js
// in node, no browser.
//
//  A. The network against ONNX Runtime 1.32 on e04's model itself, through
//     IonoSpotter's fixture tiles (tools/deeprtty-fixtures: real RTTY at +10
//     and -6 dB, a 4-s window, noise): probabilities within 1e-4, the same
//     greedy path. Guards the port and the weights file.
//  B. The whole DEC 2 path the pages run: WIFILT's own Encoder (tone = the
//     pair's centre, mark 85 Hz above it) at 8 kHz in 20-ms packets ->
//     RttyDeepStream (mix, 800 S/s IQ, 8-s windows, merger, ITA2) with the
//     worker replaced by an inline one. The message whole at +6 dB and at two
//     tones, within 5 % CER at -6 dB, a reversed station read with REV and
//     not without; every character's t within half a bit of the classic
//     decoder's t for the same character (the tape puts both on one slot);
//     a flush delivers the tail at once.
//
//   node tools/deeprtty-net-test.js
//   DEEPRTTY_MEASURE=1 node tools/deeprtty-net-test.js   + C: 8 s vs 12 s windows
//
//  C. (measure) CER over A-Z0-9 through the stream at -4/-6/-8/-10 dB AWGN,
//     plain and fading, three seeds, 8-s and 12-s windows; the compute time
//     of one window of each.

const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
const R = require(path.join(root, "data/deeprtty.js"));
const RttyDeepStream = require(path.join(root, "data/deeprtty-stream.js"));
const RttyCodec = require(path.join(root, "data/rtty-codec.js"));
const fixtures = path.join(__dirname, "deeprtty-fixtures");

const blob = fs.readFileSync(path.join(root, "data/deeprtty.bin"));
const net = R.load(blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.length));
let fail = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) fail++; };
const f32file = p => { const x = fs.readFileSync(p); return new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length)); };
const argmax = (lp, t) => { let k = 0; for (let c = 1; c < R.CLASSES; c++) if (lp[t * R.CLASSES + c] > lp[t * R.CLASSES + k]) k = c; return k; };

console.log("[A] the network against ONNX Runtime");
for (const line of fs.readFileSync(path.join(fixtures, "cases.txt"), "utf8").split("\n")) {
  if (!line || line[0] === "#") continue;
  const [name, Ts, T1s] = line.split(/\s+/);
  const T = +Ts, T1 = +T1s;
  const tile = f32file(path.join(fixtures, `${name}.in.f32`)), want = f32file(path.join(fixtures, `${name}.out.f32`));
  const t0 = Date.now();
  const lp = R.run(net, tile, T);
  const ms = Date.now() - t0;
  let dp = 0, pd = 0;
  for (let i = 0; i < want.length; i++) dp = Math.max(dp, Math.abs(Math.exp(want[i]) - Math.exp(lp[i])));
  for (let t = 0; t < T1; t++) pd += argmax(lp, t) !== argmax(want, t);
  check(lp.length === want.length && dp <= 1e-4 && pd === 0,
    `${name} T ${T}: |dp| ${dp.toExponential(1)}, greedy ${pd ? `${pd} frames off` : "same"} (${ms} ms)`);
}

// ---- synthetic air ----------------------------------------------------------
let seed = 4242;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed + 0.5) / 0x80000000; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const RATE = 8000;
// 1 s of silence-with-noise, the message, 2 s after; SNR in 2500 Hz
function air(text, {toneHz = 1500, snr = 30, reverse = false, fade = false} = {}) {
  const enc = new RttyCodec.Encoder(RATE, {toneHz, reverse, amplitude: 0.5});
  const pcm = enc.encode(text);
  const lead = RATE, tail = 2 * RATE;
  const x = new Float32Array(lead + pcm.length + tail);
  const sd = Math.sqrt(0.125 / Math.pow(10, snr / 10) * (RATE / 2) / 2500);
  for (let i = 0; i < pcm.length; i++) {
    const g = fade ? 0.15 + 0.85 * Math.abs(Math.sin(Math.PI * 0.25 * i / RATE)) : 1;
    x[lead + i] = g * pcm[i] / 32768;
  }
  for (let i = 0; i < x.length; i++) x[i] += sd * gauss();
  return {x, lead};
}

// an inline "worker": the same work deeprtty-worker.js does, run when drained
// fixedMs: report that run time instead of the real one (the measurement:
// the same hop for every window length, whatever else loads this machine)
function inlineWorker(fixedMs) {
  const q = [];
  const w = {
    onmessage: null, onerror: null,
    postMessage(msg) { q.push(msg); },
    terminate() {},
    drain() {
      while (q.length && w.onmessage) {
        const {id, re, im, centre, reversed, maxT} = q.shift();
        const t0 = Date.now();
        const {tile, T} = R.tileFromIq(re, im, centre || 0, !!reversed, maxT);
        R.normalize(tile, T);
        const lp = R.run(net, tile, T);
        w.onmessage({data: {id, lp, T, ms: fixedMs !== undefined ? fixedMs : Date.now() - t0}});
      }
    },
  };
  setImmediate(() => w.onmessage && w.onmessage({data: {ready: true}}));
  return w;
}

// the stream over a whole recording; chars with t
function readStream(x, {toneHz = 1500, reversed = false, windowS, fixedMs} = {}) {
  let w = null;
  const chars = [];
  const deep = RttyDeepStream.create({
    net: R, toneHz, windowS, makeWorker: () => (w = inlineWorker(fixedMs)),
    centreHz: () => 0, reversed: () => reversed,
    onChar: (ch, meta) => chars.push({ch, t: meta.t}),
  });
  let clock = 0;
  for (let i = 0; i < x.length; i += 160) {
    const chunk = x.subarray(i, i + 160);
    deep.push(chunk, clock);
    clock += chunk.length;
    w.drain();
  }
  deep.flush();
  w.drain();
  return chars;
}
const text = chars => chars.map(c => c.ch).join("").replace(/[\r\n]/g, " ").replace(/ +/g, " ").trim();
function cer(a, b) {
  const d = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] !== b[j - 1])); p = t; }
  }
  return d[b.length] / b.length;
}

console.log("[B] DEC 2's path: WIFILT's Encoder -> RttyDeepStream -> text");
const MSG = "CQ TEST JA1ABC JA1ABC DL5XYZ 599 015 015 TU OK1HRA/P TEST";
for (const [snr, toneHz, rev, take, maxCer, minCer] of [
  [6, 1500, false, false, 0, 0], [6, 2040, false, false, 0, 0], [-6, 1500, false, false, 0.05, 0],
  [6, 1500, true, true, 0, 0], [6, 1500, true, false, 1, 0.5]]) {
  seed = 4242;
  const t0 = Date.now();
  // a fixed run time: the hop must not depend on what else loads this machine
  const got = text(readStream(air(MSG, {toneHz, snr, reverse: rev}).x, {toneHz, reversed: take, fixedMs: 1500}));
  const c = cer(got, MSG);
  check(c <= maxCer && c >= minCer,
    `${snr > 0 ? "+" : ""}${snr} dB, tone ${toneHz}${rev ? ", reversed" : ""}${rev !== take ? " read normal" : ""}: ` +
    `CER ${(100 * c).toFixed(1)} % (${Date.now() - t0} ms) "${got.slice(0, 44)}"`);
}

// t: the same character on the same slot as the classic decoder's
{
  seed = 77;
  const {x} = air(MSG, {snr: 20});
  const deep = readStream(x, {fixedMs: 1500}).filter(c => c.ch.trim());
  const classic = [];
  const dec = new RttyCodec.Decoder(RATE, {toneHz: 1500, squelchDb: 0});
  dec.onChar((ch, meta) => { if (ch.trim()) classic.push({ch, t: meta.t}); });
  for (let i = 0; i < x.length; i += 160) dec.pushSamples(x.subarray(i, i + 160));
  const spb = RATE / 45.45;
  let pairs = 0, worst = 0;
  for (const d of deep) {
    const near = classic.filter(c => c.ch === d.ch && Math.abs(c.t - d.t) < 3 * spb);
    if (!near.length) continue;
    const dt = Math.min(...near.map(c => Math.abs(c.t - d.t)));
    worst = Math.max(worst, dt);
    pairs++;
  }
  check(pairs >= MSG.replace(/ /g, "").length - 2 && worst < spb / 2,
    `DEC 2's t beside the classic decoder's: ${pairs} characters, worst ${(worst / spb).toFixed(2)} bit`);
}

// flush: the tail comes at once, not after another 4 s of audio
{
  seed = 5;
  const {x} = air("CQ DE OK1HRA OK1HRA K", {snr: 10});
  let w = null;
  const got = [];
  const deep = RttyDeepStream.create({net: R, toneHz: 1500, makeWorker: () => (w = inlineWorker()),
    onChar: ch => got.push(ch)});
  // the message ends ~2 s before the recording does: stop feeding right after it
  const n = x.length - 2 * RATE + RATE / 2;
  for (let i = 0; i < n; i += 160) { deep.push(x.subarray(i, Math.min(n, i + 160)), i); w.drain(); }
  const before = got.join("").trim();
  deep.flush();
  w.drain();
  const after = got.join("").replace(/\s+/g, " ").trim();
  check(after === "CQ DE OK1HRA OK1HRA K" && before !== after,
    `PTT flush: "${before}" -> "${after}"`);
}

// a computer too slow for the overlap: two windows past hop_max / 1.3 in a
// row and the stream gives up (the page then falls back to the classic DEC 2)
{
  seed = 9;
  const {x} = air(MSG, {snr: 10});
  let w = null, failed = null;
  const got = [];
  const deep = RttyDeepStream.create({net: R, toneHz: 1500, makeWorker: () => (w = inlineWorker(5200)),
    onChar: ch => got.push(ch), onStatus: st => { if (st.state === "failed") failed = st.reason; }});
  for (let i = 0; i < x.length; i += 160) { deep.push(x.subarray(i, i + 160), i); w.drain(); }
  check(failed && /too slow/.test(failed) && deep.failed(),
    `5.2 s a window (8-s window): the stream gives up -- "${failed}"`);
}

if (process.env.DEEPRTTY_MEASURE) {
  console.log("[C] 8-s vs 12-s window: CER over A-Z0-9 (3 seeds; random 5-character groups; hop 4 s for both)");
  const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const groups = s => { seed = s; let o = []; for (let g = 0; g < 24; g++) { let w = ""; for (let i = 0; i < 5; i++) w += ALNUM[Math.floor(rnd() * 36)]; o.push(w); } return o.join(" "); };
  const only = s => s.replace(/[^A-Z0-9]/g, "");
  for (const fade of [false, true]) {
    for (const snr of [-4, -6, -8, -10]) {
      const row = [];
      for (const winS of [12, 8]) {
        let errs = 0, len = 0;
        for (const s of [101, 202, 303]) {
          const msg = groups(s);
          seed = s * 7 + snr;
          const {x} = air(msg, {snr, fade});
          const got = text(readStream(x, {windowS: winS, fixedMs: 1500}));
          errs += cer(only(got), only(msg)) * only(msg).length;
          len += only(msg).length;
        }
        row.push(`${winS} s ${(100 * errs / len).toFixed(1).padStart(5)} %`);
      }
      console.log(`  ${fade ? "fading" : "AWGN  "} ${String(snr).padStart(3)} dB: ${row.join("   ")}`);
    }
  }
  for (const winS of [12, 8]) {
    const g = RttyDeepStream.windowGeometry(winS);
    const tile = new Float32Array(g.frames * R.BINS).map(() => Math.random());
    R.normalize(tile, g.frames);
    const t0 = Date.now();
    R.run(net, tile, g.frames);
    console.log(`  one ${winS}-s window: ${Date.now() - t0} ms in node`);
  }
}

console.log(fail ? `${fail} failed` : "deeprtty-net-test: all passed");
process.exit(fail ? 1 : 0);
