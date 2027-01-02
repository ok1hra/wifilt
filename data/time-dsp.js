// The receiver of the page TIME: long-wave time signals from the radio's audio.
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The radio sits in USB-D 1500 Hz under the carrier, so the carrier is a tone
// in the AUD1 stream. Here it is mixed down to 0 Hz and brought to 2000 samples
// a second, which is what IonoSpotter's decoder reads (time-dsp.wasm, its C
// unchanged: third_party/ionospotter-time). Two more things are measured here:
// how strong a carrier is (the scan), and when a sample came (the clock).
//
// Library for the page and the tests, and its own Web Worker.
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; return; }
  root.TimeDsp = api;
  if (typeof importScripts === "function" && typeof document === "undefined") api.serve(root);
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const AUDIO_HZ = 1500, FS = 2000;

  // id: the decoder's own numbers. late/sd: how late the signal leaves its
  // transmitter and how surely that is known, us (IonoSpotter's SIGNAL[]).
  // need: C/N0 at which the code is read, dB-Hz -- PCSK225 hides its data
  // under a radio programme and wants more than the others.
  const STATIONS = [
    {key: "rtz", id: 0, name: "RTZ", hz: 50000, lat: 52.4333, lon: 103.6833, place: "Irkutsk, Russia", late: 0, sd: 300, need: 36},
    {key: "msf", id: 1, name: "MSF", hz: 60000, lat: 54.9116, lon: -3.2785, place: "Anthorn, United Kingdom", late: 0, sd: 150, need: 36},
    {key: "wwvb", id: 2, name: "WWVB", hz: 60000, lat: 40.6777, lon: -105.0478, place: "Fort Collins, Colorado", late: 0, sd: 300, need: 36},
    {key: "rbu", id: 3, name: "RBU", hz: 200000 / 3, lat: 56.7333, lon: 37.6633, place: "Taldom, Russia", late: 0, sd: 300, need: 36},
    {key: "dcf77", id: 4, name: "DCF77", hz: 77500, lat: 50.0156, lon: 9.0108, place: "Mainflingen, Germany", late: 90, sd: 25, need: 36},
    {key: "dcf77p", id: 5, name: "DCF77", hz: 77500, lat: 50.0156, lon: 9.0108, place: "Mainflingen, Germany", late: 0, sd: 10, need: 36},
    {key: "als162", id: 6, name: "ALS162", hz: 162000, lat: 47.1695, lon: 2.2046, place: "Allouis, France", late: -420, sd: 150, need: 36},
    {key: "pcsk225", id: 7, name: "PCSK225", hz: 225000, lat: 53.0203, lon: 18.2622, place: "Solec Kujawski, Poland", late: 5490, sd: 200, need: 43},
  ];
  const byKey = key => STATIONS.find(s => s.key === key);
  const dialHz = station => Math.round(station.hz - AUDIO_HZ);

  // ---- where ---------------------------------------------------------------
  function gridPos(grid) {
    const m = /^([A-R])([A-R])(\d)(\d)(?:([A-X])([A-X]))?/.exec(String(grid || "").toUpperCase());
    if (!m) return null;
    const c = ch => ch.charCodeAt(0) - 65;
    return {
      lon: c(m[1]) * 20 - 180 + Number(m[3]) * 2 + (m[5] ? (c(m[5]) + 0.5) / 12 : 1),
      lat: c(m[2]) * 10 - 90 + Number(m[4]) + (m[6] ? (c(m[6]) + 0.5) / 24 : 0.5),
    };
  }
  function wayKm(pos, s) {
    const r = Math.PI / 180;
    const c = Math.sin(pos.lat * r) * Math.sin(s.lat * r) + Math.cos(pos.lat * r) * Math.cos(s.lat * r) * Math.cos((s.lon - pos.lon) * r);
    return 6371 * Math.acos(Math.max(-1, Math.min(1, c)));
  }
  // MSF and WWVB share 60 kHz: the nearer one is there; MSF when nobody knows where we are.
  function near(pos) {
    return STATIONS.filter(s => {
      const twin = s.key === "msf" ? byKey("wwvb") : s.key === "wwvb" ? byKey("msf") : null;
      if (!twin) return true;
      return pos ? wayKm(pos, s) <= wayKm(pos, twin) : s.key === "msf";
    });
  }

  // ---- down to 2000 samples a second ----------------------------------------
  function bessel0(x) { let sum = 1, term = 1; for (let k = 1; k < 40; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; }
  function lowpass(taps, cut) {              // cut: of the sample rate; Kaiser, 70 dB
    const h = new Float64Array(taps), mid = (taps - 1) / 2, beta = 6.75;
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - mid;
      h[i] = (x ? Math.sin(2 * Math.PI * cut * x) / (Math.PI * x) : 2 * cut) * bessel0(beta * Math.sqrt(1 - (x / mid) ** 2)) / bessel0(beta);
      sum += h[i];
    }
    for (let i = 0; i < taps; i++) h[i] /= sum;
    return h;
  }

  // push(Float32Array) -> Float32Array of re, im pairs. The k-th pair lies at
  // the input's sample k*M exactly (the filter's delay is taken off here).
  class Down {
    constructor(rate, hz) {
      this.M = Math.round(rate / FS);
      if (Math.abs(this.M * FS - rate) > 1e-6) throw new Error(`audio at ${rate} samples a second cannot be used`);
      const half = Math.round(22 * this.M);
      this.h = lowpass(2 * half + 1, 1000 / rate);
      this.half = half;
      this.step = -2 * Math.PI * hz / rate;
      this.re = new Float64Array(half);       // what is before the first sample: nothing
      this.im = new Float64Array(half);
      this.n = 0;                             // samples taken in
      this.at = 0;                            // where in re/im the next output's filter begins
    }
    push(x) {
      const keep = this.re.length, re = new Float64Array(keep + x.length), im = new Float64Array(keep + x.length);
      re.set(this.re); im.set(this.im);
      for (let i = 0; i < x.length; i++) {
        const a = this.step * ((this.n + i) % (FS * this.M * 3));   // 3 s: 1500 Hz and its thirds come round
        re[keep + i] = x[i] * Math.cos(a); im[keep + i] = x[i] * Math.sin(a);
      }
      this.n += x.length;
      const h = this.h, taps = h.length, out = new Float32Array(2 * Math.max(0, Math.floor((re.length - this.at - taps) / this.M) + 1));
      let p = this.at;
      for (let k = 0; k < out.length; k += 2, p += this.M) {
        let a = 0, b = 0;
        for (let i = 0; i < taps; i++) { a += h[i] * re[p + i]; b += h[i] * im[p + i]; }
        out[k] = a; out[k + 1] = b;
      }
      const drop = Math.min(p, re.length);
      this.re = re.slice(drop); this.im = im.slice(drop); this.at = p - drop;
      return out;
    }
  }

  // ---- how strong a carrier is -----------------------------------------------
  const LEVEL_N = 4096;                        // 2 s: bins of half a hertz
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = -2 * Math.PI / len;
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k), s = Math.sin(a * k);
        for (let i = k; i < n; i += len) {
          const j = i + len / 2, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
          re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
        }
      }
    }
  }
  // iq: LEVEL_N pairs. cn0: the line within +-span Hz over the noise of 1 Hz, dB-Hz
  // (null: nothing stands out). view: the spectrum +-100 Hz, dB over the noise.
  function level(iq, span) {
    const n = LEVEL_N, re = new Float64Array(n), im = new Float64Array(n);
    let gain = 0, power = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n);
      re[i] = iq[2 * i] * w; im[i] = iq[2 * i + 1] * w; gain += w; power += w * w;
    }
    fft(re, im);
    const hz = FS / n, p = k => { const i = (k + n) % n; return re[i] * re[i] + im[i] * im[i]; };
    // The median of what lies `from` ... `to` Hz beside the carrier, as W/Hz (an
    // exponential's median is ln 2 of its mean).
    const beside = (from, to, sides) => {
      const v = [];
      for (let k = Math.ceil(from / hz); k <= to / hz; k++) for (const s of sides) v.push(p(s * k));
      return v.sort((x, y) => x - y)[v.length >> 1] / Math.LN2 / (power * FS);
    };
    // A strong station makes its own "noise" close by: DCF77's phase code fills
    // +-600 Hz at 41 dB under the carrier and would hide that it is the strongest.
    // Its chips (77500 / 120 a second) leave nothing at 645.8 Hz, so the noise is
    // taken there; not if that is cut off by a narrow filter of the radio.
    const near = beside(25, 400, [1, -1]), far = Math.max(beside(621, 671, [1]), beside(621, 671, [-1]));
    const n0 = far < near && far > near * 3e-5 ? far : near;
    if (!(n0 > 0)) return {cn0: null, offset: 0, view: []};
    let best = 0, top = -1;
    for (let k = -Math.ceil(span / hz); k <= Math.ceil(span / hz); k++) if (p(k) > top) { top = p(k); best = k; }
    let line = 0;
    for (let k = best - 1; k <= best + 1; k++) line += p(k);
    line = line / (gain * gain) / 1.5;         // Hann: a line's three bins hold 1 + 2/4
    const cn0 = 10 * Math.log10(line / n0), view = [];
    for (let v = -50; v <= 50; v++) {          // a point each 2 Hz, the strongest bin in it
      let m = 0;
      for (let k = Math.round((2 * v - 1) / hz); k < Math.round((2 * v + 1) / hz); k++) m = Math.max(m, p(k));
      view.push(Math.round(10 * Math.log10(m / (power * FS) / n0 + 1e-9)));
    }
    return {cn0: cn0 >= 24 ? cn0 : null, offset: best * hz, view};
  }

  // ---- when a sample came ------------------------------------------------------
  // A packet can only be late, never early: of each five seconds the soonest one
  // counts, and a line through them takes the sample clock's own error out.
  class Arrival {
    constructor(rate) { this.rate = rate; this.b = []; }
    add(end, ms) {                             // end: the index after the packet's last sample
      const s = end / this.rate, d = ms - 1000 * s, slot = Math.floor(s / 5), last = this.b[this.b.length - 1];
      if (last && last.slot === slot) { if (d < last.d) { last.d = d; last.s = s; } return; }
      this.b.push({slot, s, d});
      if (this.b.length > 37) this.b.shift();
    }
    // the clock's reading (ms) when sample `index` came; null = not known yet
    at(index) {
      const b = this.b.length > 2 ? this.b.slice(0, -1) : this.b;     // the last one is not full yet
      if (!b.length) return null;
      const mid = b.map(x => x.d).sort((x, y) => x - y)[b.length >> 1];
      const use = b.filter(x => x.d < mid + 15);
      let slope = 0;
      const ms = use.reduce((a, x) => a + x.s, 0) / use.length, md = use.reduce((a, x) => a + x.d, 0) / use.length;
      if (use.length >= 8) {
        let xy = 0, xx = 0;
        for (const x of use) { xy += (x.s - ms) * (x.d - md); xx += (x.s - ms) ** 2; }
        slope = Math.max(-0.2, Math.min(0.2, xy / xx));               // 200 ppm
      }
      const rest = use.map(x => x.d - slope * (x.s - ms)).sort((x, y) => x - y);
      const s = index / this.rate;
      return 1000 * s + rest[Math.floor(rest.length / 4)] + slope * (s - ms);
    }
  }

  // ---- IonoSpotter's decoder ------------------------------------------------------
  async function loadWasm(bytes) {
    let memory = null;
    const {instance} = await WebAssembly.instantiate(bytes, {
      env: {emscripten_notify_memory_growth() {}},
      wasi_snapshot_preview1: {proc_exit(code) { throw new Error("decoder exit " + code); }},
    });
    const x = instance.exports;
    memory = x.memory;
    if (x._initialize) x._initialize();
    const text = new TextDecoder();
    return {
      create(id) {
        const d = x.ts_new(id, FS);
        if (!d) throw new Error("no decoder " + id);
        return {
          push(iq) {
            const max = x.ts_in_max(), n = iq.length / 2;
            for (let i = 0; i < n; i += max) {
              const k = Math.min(max, n - i);
              new Float32Array(memory.buffer, x.ts_in(), 2 * k).set(iq.subarray(2 * i, 2 * (i + k)));
              x.ts_push(d, k, 0);
            }
          },
          report(since) {
            const at = x.ts_report(d, since), m = new Uint8Array(memory.buffer);
            let end = at;
            while (m[end]) end++;
            return JSON.parse(text.decode(m.subarray(at, end)));
          },
          setClock(e) { x.ts_set_clock(d, e); },
          free() { x.ts_free(d); },
        };
      },
    };
  }

  // ---- a receiver: one dial, one or two decoders (DCF77 has two codes) --------------
  // onReport({key, report, mark}): mark = the newest second whose time is known,
  // {utc, ms: when it came by the page's clock, se}. ms still has the radio's and
  // the network's delay in it, and the way from the transmitter.
  class Receiver {
    constructor(wasm, onReport, onLevel) {
      this.wasm = wasm; this.onReport = onReport; this.onLevel = onLevel;
      this.rate = 0; this.next = null; this.arrival = null; this.chains = []; this.want = []; this.levelJob = null;
    }
    listen(keys) {
      for (const c of this.chains) c.dec.free();
      this.want = keys.slice(); this.chains = [];
      if (this.rate) this.open();
    }
    open() {
      const first = this.next;
      this.chains = this.want.map(key => {
        const s = byKey(key);
        return {key, dec: this.wasm.create(s.id), down: new Down(this.rate, s.hz - dialHz(s)), first, since: -1e15, measure: null, samples: 0};
      });
    }
    // the next two seconds at `audioHz`, after `skip` ms: answered by onLevel
    measureLevel(id, audioHz, span, skip) {
      this.levelJob = {id, audioHz, span, skip: skip / 1000, down: null, got: new Float32Array(2 * LEVEL_N), n: 0};
    }
    reset(rate, first) {
      this.rate = rate; this.next = first; this.arrival = new Arrival(rate);
      for (const c of this.chains) c.dec.free();
      this.chains = [];
      if (this.want.length) this.open();
      if (this.levelJob) { this.levelJob.down = null; this.levelJob.n = 0; }
    }
    // samples: mono floats; first: the stream's index of the first one; ms: when they came
    push(samples, rate, first, ms) {
      const gap = this.next === null ? 0 : first - this.next;
      // a short hole is filled with silence, so that the seconds stay where they are
      if (rate !== this.rate || this.next === null || gap < 0 || gap > 3 * rate) this.reset(rate, first);
      else if (gap) this.run(new Float32Array(gap));
      this.run(samples);
      this.arrival.add(this.next, ms);
    }
    run(x) {
      this.next += x.length;
      const job = this.levelJob;
      if (job) {
        if (job.skip > 0) job.skip -= x.length / this.rate;
        else {
          if (!job.down) job.down = new Down(this.rate, job.audioHz);
          const iq = job.down.push(x), take = Math.min(iq.length, job.got.length - job.n);
          job.got.set(iq.subarray(0, take), job.n);
          job.n += take;
          if (job.n === job.got.length) { this.levelJob = null; this.onLevel(Object.assign({id: job.id}, level(job.got, job.span))); }
        }
      }
      for (const c of this.chains) {
        c.dec.push(c.down.push(x));
        c.samples += x.length;
        if (c.samples >= this.rate / 2) { c.samples = 0; this.report(c); }
      }
    }
    // The decoder takes the sample clock's error from the carrier, which is right
    // where one oscillator makes both. A radio's audio has a clock of its own, and
    // the phase codes (RBU, RTZ, DCF77's) do not stand 20 ppm: the marks of two
    // windows say it, a whole number of seconds apart.
    sampleClock(c, m) {
      const old = (c.marks = c.marks || []).find(o => m.n - o.n > 40 * FS);
      c.marks.push(m);
      if (c.marks.length > 4) c.marks.shift();
      if (!old || !(Math.hypot(m.se, old.se) < 0.6)) return;
      const s = (m.n - old.n) / FS, e = s / Math.round(s) - 1;
      if (Math.abs(e) < 200e-6) for (const o of this.chains) o.dec.setClock(e);
    }
    report(c) {
      const r = c.dec.report(c.since);
      for (const s of r.secs) c.since = Math.max(c.since, s.n);
      for (const f of r.frames) c.since = Math.max(c.since, f.n);
      const when = n => this.arrival.at(c.first + n * this.rate / FS);
      for (const m of r.measures) { if (m.utc) c.measure = m; this.sampleClock(c, m); }
      let mark = null;
      const known = r.state === "time" || r.state === "locked";
      if (known && c.measure && r.utc - c.measure.utc < 150) mark = {utc: c.measure.utc, ms: when(c.measure.n), se: 1000 * c.measure.se / FS};
      else if (known && r.utc) mark = {utc: r.utc, ms: when(r.n), se: 1};
      if (mark && mark.ms === null) mark = null;
      this.onReport({key: c.key, report: r, mark, at: r.utc ? when(r.n) : null});
    }
  }

  // ---- as a worker --------------------------------------------------------------------
  function serve(self) {
    let rx = null;
    const early = [];
    const handle = m => {
      if (m.type === "listen") rx.listen(m.keys);
      else if (m.type === "level") rx.measureLevel(m.id, m.audioHz, m.span, m.skip);
      else if (m.type === "audio") rx.push(m.samples, m.rate, m.first, m.ms);
    };
    self.onmessage = async event => {
      const m = event.data;
      try {
        if (m.type === "init") {
          const answer = await fetch(m.wasmUrl);
          if (!answer.ok) throw new Error(`${m.wasmUrl}: HTTP ${answer.status}`);
          rx = new Receiver(await loadWasm(await answer.arrayBuffer()),
            r => self.postMessage(Object.assign({type: "report"}, r)), r => self.postMessage(Object.assign({type: "level"}, r)));
          early.splice(0).forEach(handle);
          self.postMessage({type: "ready"});
        } else if (!rx) { if (m.type !== "audio") early.push(m); } else handle(m);
      } catch (error) { self.postMessage({type: "error", message: String(error && error.message || error)}); }
    };
  }

  return {AUDIO_HZ, FS, STATIONS, byKey, dialHz, gridPos, wayKm, near, Down, level, LEVEL_N, Arrival, loadWasm, Receiver, serve};
}));
