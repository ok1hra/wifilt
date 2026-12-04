// deeprtty-stream.js -- DEC 2 on the native builds: e04's DeepRTTY reading the
// same 8 kHz RX audio as the classic DEC 1, in a Web Worker.
//
// The network (deeprtty.js, deeprtty-worker.js, deeprtty.bin) is a 5.2 MB
// float32 model; the ESP32's LittleFS has a few hundred kB to spare, so these
// assets ship in the PC / Raspberry Pi packages only (tools/prepare-spiffs-
// tree.sh WIFILT_NATIVE_ASSETS) and the firmware says so in /health.json
// ("deepRtty": true). Without it -- or when this browser cannot run it -- DEC 2
// stays the classic integrating decoder; that fallback is the caller's.
//
// The network reads a WINDOW of audio, not a stream: the last WIN_S seconds,
// mixed to the pair's centre and cut to complex 800 S/s, every HOP seconds.
// e04's OverlapMerger joins the windows' greedy CTC tokens, the ITA2 decoder
// turns them into text. A window costs seconds of CPU, so text arrives in
// bursts some 6-10 s after it was on the air; each character carries `t`, the
// audio sample its start bit began at on the caller's own sample clock (the
// classic decoders' totalSamples), so the tape puts it beside DEC 1's copy of
// the same character however late it comes.
//
// One stream is one station at one tone. A new tone (a click, AUTOTUNE, the
// radio's menu), the end of RX (PTT) or stop() FLUSHES the stream: one more
// window over whatever audio has not been read yet, then the merger's tail --
// the last over before our own TX must not wait for audio that never comes.
//
// Window 8 s (operator, 2026-12-04: lower latency over the 12 s the IonoSpotter
// palette uses; about 0.66 of its CPU). The hop is 4 s, or 1.3 times the last
// window's run time, at most WIN_S - 1.4 s: the merger needs both 0.5 s edge
// guards plus a couple of characters of overlap. A computer whose window runs
// twice in a row past that hop / 1.3 (5.1 s at 8 s) cannot keep the overlap,
// and the stream reports itself failed rather than printing text with holes.
//
// Ported from IonoSpotter's RTTY palette (ok1hra/skimmer-for-linux, commit
// 35ac470, web/rtty-palette.js deepStart/deepPush/deepResult).
(function (root, factory) {
  "use strict";
  const value = factory(root);
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.RttyDeepStream = value;
}(typeof globalThis === "object" ? globalThis : this, function (root) {
  "use strict";

  const IQ_RATE = 800;              // DeepRtty.IQ_RATE: the audio's 8 kHz / 10
  const GRID = 12;                  // IQ samples per network output frame (48 model samples)
  const RING = IQ_RATE * 20;        // 20 s of IQ kept: a window plus a slow run's backlog
  const WIN_S = 8;
  const FIRST_S = 4;                // the first window of a stream: after 4 s of audio
  const HOP_MIN_S = 4;
  const AUDIO_PER_MODEL = 2.5;      // 8000 Hz audio samples per 3200 Hz model sample
  const LPF_DELAY = 60;             // the 121-tap low-pass, in audio samples
  // Where a token sits in its character, in audio samples after the start
  // bit: measured against the classic decoder's t on the same audio
  // (tools/deeprtty-net-test.js), 600 = 3.4 bits. IonoSpotter's palette took
  // the character's END (1320) and put DeepRTTY 4 bits early.
  const TOKEN_LAG = 600;

  function windowGeometry(winS) {
    const frames = Math.floor((winS * IQ_RATE - 24) / 6) + 1;
    return {frames, samples: 24 + 6 * (frames - 1)};
  }

  // options:
  //   net          the DeepRtty module (default: the global one)
  //   workerUrl    deeprtty-worker.js, versioned
  //   makeWorker() instead of workerUrl (tests): {postMessage, onmessage, onerror, terminate}
  //   toneHz       the pair's centre in the audio (mark = tone + 85 Hz)
  //   centreHz()   the AFC's offset from toneHz now
  //   reversed()   the station's polarity (REV)
  //   usos         unshift on space
  //   onChar(ch, {t})       a decoded character, t on the caller's sample clock
  //   onStatus({state, ms, reason})   'loading' | 'ok' | 'failed'
  //   windowS      window length (tests; default WIN_S)
  function create(options) {
    // deeprtty.js's DeepRtty is a top-level const: a global binding, not a
    // property of the global object (root.DeepRtty is undefined)
    const R = options.net || (typeof DeepRtty !== "undefined" ? DeepRtty : null);
    const winS = options.windowS || WIN_S;
    const geo = windowGeometry(winS);
    const hopMaxS = winS - 1.4;
    const slowMs = hopMaxS * 1000 / 1.3;
    const onChar = options.onChar || (() => {});
    const onStatus = options.onStatus || (() => {});
    let toneHz = options.toneHz;
    let usos = options.usos !== false;
    let worker = null, failed = null, ready = false, slowRuns = 0, lastMs = 0;
    let cur = null;                 // the stream being fed
    let inFlight = null;            // {stream, id}; one window at a time
    const waiting = [];             // streams with a final window still to send
    let nextId = 1;

    function status(state, extra) { onStatus(Object.assign({state, ms: lastMs}, extra || {})); }

    function fail(reason) {
      if (failed) return;
      failed = reason;
      cur = null;
      waiting.length = 0;
      inFlight = null;
      if (worker) { try { worker.terminate(); } catch (e) { /* gone */ } }
      worker = null;
      status("failed", {reason});
    }

    function ensureWorker() {
      if (worker || failed) return;
      if (!R) { fail("the DeepRTTY network did not load"); return; }
      try {
        worker = options.makeWorker ? options.makeWorker()
          : (typeof Worker === "function" ? new Worker(options.workerUrl) : null);
      } catch (e) {
        worker = null;
      }
      if (!worker) { fail("no Web Worker in this browser"); return; }
      worker.onmessage = ev => result(ev.data || {});
      worker.onerror = e => fail((e && e.message) || "the worker failed");
      status("loading");
    }

    function newStream(t0) {
      return {a: R.audio(toneHz), re: new Float32Array(RING), im: new Float32Array(RING),
        total: 0, lastEnd: 0, origin: t0, m: R.merger(), d: R.ita2(usos), final: false};
    }

    // the window ending at the newest IQ sample of `st`
    function send(st) {
      let s = Math.max(0, st.total - geo.samples, st.total - RING + GRID);
      s -= s % GRID;
      const n = st.total - s;
      const re = new Float32Array(n), im = new Float32Array(n);
      for (let i = 0; i < n; i++) { re[i] = st.re[(s + i) % RING]; im[i] = st.im[(s + i) % RING]; }
      st.lastEnd = st.total;
      const id = nextId++;
      inFlight = {stream: st, id, s, final: st.final};
      const centre = options.centreHz ? Number(options.centreHz()) || 0 : 0;
      const reversed = options.reversed ? !!options.reversed() : false;
      worker.postMessage({id, re, im, centre, reversed, maxT: geo.frames}, [re.buffer, im.buffer]);
    }

    function emit(st, toks) {
      for (const tok of toks) {
        const ch = st.d.step(tok.code);
        if (ch) onChar(ch, {t: st.origin + Math.round(tok.sample * AUDIO_PER_MODEL) - LPF_DELAY - TOKEN_LAG,
          score: tok.score});
      }
    }

    function finishStream(st) { emit(st, st.m.finish()); }

    // a stream whose last window is (or was) asked for: send it, or end it
    function closeNext() {
      while (!inFlight && waiting.length) {
        const st = waiting.shift();
        if (st.total - st.lastEnd >= GRID && st.total >= 24) { send(st); return; }
        finishStream(st);
      }
    }

    function result(r) {
      if (failed) return;
      if (r.ready) { ready = true; status("ok"); return; }
      if (r.error && r.id === undefined) { fail(r.error); return; }
      if (!inFlight || r.id !== inFlight.id) return;
      const job = inFlight;
      inFlight = null;
      if (r.error) { fail(r.error); return; }
      lastMs = r.ms || 0;
      slowRuns = lastMs > slowMs ? slowRuns + 1 : 0;
      const st = job.stream;
      const start = 4 * job.s + 48, T1 = (r.T + 1) >> 1;
      emit(st, st.m.push(start, (r.T - 1) * 24, R.tokens(r.lp, T1, start)));
      if (job.final) finishStream(st);
      if (slowRuns >= 2) {
        fail(`this computer needs ${(lastMs / 1000).toFixed(1)} s for an ${winS}-s window -- too slow`);
        return;
      }
      status("ok");
      closeNext();
      if (!inFlight && cur && !cur.final) maybeSend(cur);
    }

    function maybeSend(st) {
      if (inFlight || !worker || failed) return;
      const hopS = Math.min(hopMaxS, Math.max(HOP_MIN_S, 1.3 * lastMs / 1000));
      const hop = Math.max(GRID, Math.round(hopS * IQ_RATE / GRID) * GRID);
      if (st.total - st.lastEnd < (st.lastEnd === 0 ? FIRST_S * IQ_RATE : hop)) return;
      send(st);
    }

    // f32: RX audio at 8 kHz; t0: the caller's sample clock at f32[0]
    function push(f32, t0) {
      if (failed) return;
      ensureWorker();
      if (failed) return;
      if (!cur) cur = newStream(t0);
      const [re, im] = cur.a.push(f32);
      for (let i = 0; i < re.length; i++) {
        cur.re[cur.total % RING] = re[i]; cur.im[cur.total % RING] = im[i]; cur.total++;
      }
      maybeSend(cur);
    }

    // the end of this stream: its unread audio, then the merger's tail
    function flush() {
      const st = cur;
      cur = null;
      if (!st || failed) return;
      st.final = true;
      if (inFlight && inFlight.stream === st && st.total - st.lastEnd < GRID) {
        inFlight.final = true;      // the window running now is already its last
        return;
      }
      waiting.push(st);
      closeNext();
    }

    // The weights load now, while the operator tunes -- and a build or a
    // browser that cannot run the network says so before the first station.
    ensureWorker();

    return {
      push, flush,
      // another tone: another stream
      retune(hz) { if (hz !== toneHz) { flush(); toneHz = hz; } },
      setUsos(on) { usos = on !== false; if (cur) cur.d.usos = usos; },
      failed: () => failed,
      ready: () => ready,
      lastMs: () => lastMs,
      busy: () => !!inFlight || waiting.length > 0,
      destroy() {
        cur = null; waiting.length = 0; inFlight = null;
        if (worker) { try { worker.terminate(); } catch (e) { /* gone */ } }
        worker = null;
      },
    };
  }

  return {create, windowGeometry, WIN_S, IQ_RATE};
}));
