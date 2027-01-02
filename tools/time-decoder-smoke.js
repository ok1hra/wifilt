#!/usr/bin/env node
"use strict";
// The receiver of the page TIME (data/time-dsp.js + time-dsp.wasm) on every
// long-wave station as it is sent (tools/time-signal-gen.c: IonoSpotter's
// synthetic transmitters), from 8 kHz audio in 20 ms packets that come late:
// the time read, the second's place, the sample clock's error, a lost packet,
// the strength of a carrier, noise read as nothing. Needs cc.
const fs = require("fs"), os = require("os"), path = require("path");
const {execFileSync, spawn} = require("child_process");
const ROOT = path.join(__dirname, "..");
const TimeDsp = require("../data/time-dsp.js");
const SETS = [["rtz"], ["msf"], ["wwvb"], ["rbu"], ["dcf77"], ["dcf77p"], ["als162"], ["pcsk225"]];
const ONLY = process.argv[2];
if (!ONLY) {                                   // a process for each station, side by side
  Promise.all([...SETS.map(k => k[0]), "rest"].map(k => new Promise(done => {
    let out = "";
    const c = spawn(process.execPath, [__filename, k]);
    c.stdout.on("data", d => { out += d; }); c.stderr.on("data", d => { out += d; });
    c.on("close", code => { process.stdout.write(out); done(code); });
  }))).then(codes => {
    const bad = codes.filter(Boolean).length;
    console.log(bad ? `TIME DECODER FAIL (${bad} of ${codes.length} parts)` : "TIME DECODER PASS");
    process.exit(bad ? 1 : 0);
  });
  return;
}
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "wifilt-time-"));
process.on("exit", () => fs.rmSync(WORK, {recursive: true, force: true}));
const SRC = path.join(ROOT, "third_party/ionospotter-time"), GEN = path.join(WORK, "gen");
execFileSync("cc", ["-O2", "-std=gnu11", "-I" + SRC, path.join(__dirname, "time-signal-gen.c"),
  path.join(SRC, "timesig_synth.c"), path.join(SRC, "timesig_dec.c"), "-lm", "-o", GEN]);

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? " -- " + detail : ""}`); };
const gen = (...a) => new Promise((done, bad) => {
  const c = spawn(GEN, a.map(String)), out = [];
  c.stdout.on("data", d => out.push(d)); c.on("error", bad);
  c.on("close", () => { const b = Buffer.concat(out), x = new Float32Array(b.length >> 1); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(2 * i) / 32768; done(x); });
});

(async () => {
  const wasm = await TimeDsp.loadWasm(fs.readFileSync(path.join(ROOT, "data/time-dsp.wasm")));
  const LATE = 7.3;
  let PPM = 0.4;                                // the radio's own oscillator; winter: a sample clock that is another one
  function run(keys, audio, {lose = false} = {}) {
    const last = {}, levels = [];
    let first = null;
    const rx = new TimeDsp.Receiver(wasm, r => { last[r.key] = r; if (r.report.state === "locked" && first === null) first = r; }, l => levels.push(l));
    rx.listen(keys);
    const s = TimeDsp.byKey(keys[0]);
    rx.measureLevel(1, s.hz - TimeDsp.dialHz(s), 8, 200);
    let seed = 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i + 160 <= audio.length; i += 160) {
      if (lose && i % 16000 === 8000) continue;                    // a packet lost every two seconds
      const jitter = rnd() < 0.3 ? 0.4 * rnd() : 12 * rnd();
      rx.push(audio.subarray(i, i + 160), 8000, 5000 + i, 1e6 + 1000 * (i + 160) / (8000 * (1 + PPM * 1e-6)) + jitter);
    }
    return {last, levels};
  }
  const winter = Date.UTC(2026, 11, 31, 22, 57, 20) / 1000, summer = Date.UTC(2027, 6, 4, 10, 58, 43) / 1000;
  for (const keys of SETS.filter(k => k[0] === ONLY)) for (const t0 of [winter, summer]) {
    PPM = t0 === winter ? 20 : 0.4;
    const s = TimeDsp.byKey(keys[0]), cn0 = keys[0] === "pcsk225" ? 54 : 48;
    for (const key of keys) {
      const audio = await gen(key, t0, t0 === winter ? 400 : 245, s.hz - TimeDsp.dialHz(s), cn0, LATE, PPM);
      const {last, levels} = run([key], audio, {lose: t0 === winter});
      const r = last[key], m = r.mark;
      const err = m ? m.ms - 1e6 - 1000 * (m.utc - t0) - LATE : NaN;
      check(`${key} ${t0 === winter ? "winter, packets lost" : "summer"}`, r.report.state === "locked" && Math.abs(err) < 1.5 && Number.isInteger(m.utc),
        `${r.report.state}, second off by ${err.toFixed(2)} ms, codes ${r.report.ok} good ${r.report.bad} bad`);
      check(`${key} level`, levels.length === 1 && levels[0].cn0 - cn0 < 3 && levels[0].cn0 - cn0 > -11 &&   // keying takes some of the carrier away
         Math.abs(levels[0].offset) <= 1, JSON.stringify(levels[0] && [levels[0].cn0, levels[0].offset]));
    }
  }
  if (ONLY !== "rest") process.exit(failed ? 1 : 0);
  const noise = run(["dcf77", "msf"], await gen("none", winter, 60, 1500, 40, 0));
  check("noise is nothing", noise.last.dcf77.report.state === "nothing" && noise.levels[0].cn0 === null, noise.last.dcf77.report.state + " " + noise.levels[0].cn0);

  const jn = TimeDsp.gridPos("JO70FC"), bo = TimeDsp.gridPos("DN70");
  check("locator", Math.abs(jn.lat - 50.104) < 0.03 && Math.abs(jn.lon - 14.458) < 0.05 && TimeDsp.gridPos("") === null, JSON.stringify(jn));
  check("MSF in Europe, WWVB in America", TimeDsp.near(jn).some(s => s.key === "msf") && !TimeDsp.near(jn).some(s => s.key === "wwvb")
    && TimeDsp.near(bo).some(s => s.key === "wwvb") && !TimeDsp.near(bo).some(s => s.key === "msf") && TimeDsp.near(null).some(s => s.key === "msf"));
  check("Prague to Mainflingen", Math.abs(TimeDsp.wayKm(jn, TimeDsp.byKey("dcf77")) - 389) < 8, TimeDsp.wayKm(jn, TimeDsp.byKey("dcf77")).toFixed(0) + " km");
  process.exit(failed ? 1 : 0);
})();
