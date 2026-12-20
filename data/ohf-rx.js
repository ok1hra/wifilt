// OHF modem on the page side: runs OhfModem (ohf-modem.js) in its own Web
// Worker and hands back burst events; TX modulation goes through the same
// worker so a 5 s wide burst never blocks the UI. Falls back to running in
// the page when a Worker cannot be made -- slower, same results.
//
// The AUD1 stream arrives in 20 ms pieces; they are batched to BATCH_MS so the
// worker sees a few messages a second, not fifty. During this station's own
// TX the caller sends gap() instead of audio.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OhfRx = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const BATCH_MS = 200;

  // options: modemUrl, scripts [core, phy, demod URLs], config, onEvents(events, stats, ms), onError(message)
  function create(options) {
    const onEvents = options.onEvents || (() => {});
    const onError = options.onError || (() => {});
    let worker = null, inline = null, nextId = 1;
    const waiting = new Map();
    let pending = [], pendingLength = 0, gapPending = 0, timer = null;

    try {
      worker = new Worker(options.modemUrl);
      worker.onmessage = event => {
        const m = event.data || {};
        if (m.type === "events") onEvents(m.events || [], m.stats || null, m.ms);
        else if (m.type === "encoded") { const w = waiting.get(m.id); waiting.delete(m.id); if (w) w.resolve(m); }
        else if (m.type === "error") {
          const w = m.id != null && waiting.get(m.id);
          if (w) { waiting.delete(m.id); w.reject(new Error(m.message)); } else onError(m.message);
        }
      };
      worker.onerror = event => onError(String(event.message || "OHF worker failed"));
      worker.postMessage({type: "init", scripts: options.scripts || [], options: options.config || {}});
    } catch (_error) {
      worker = null;
      inline = new OhfModem.Receiver(options.config || {});
    }

    function deliver(events) { if (events.length) onEvents(events, inline.stats(), 0); }

    function flush() {
      timer = null;
      if (gapPending) {
        const count = gapPending;
        gapPending = 0;
        if (worker) worker.postMessage({type: "gap", count});
        else deliver(inline.gap(count));
      }
      if (!pendingLength) return;
      const samples = new Float32Array(pendingLength);
      let at = 0;
      for (const p of pending) { samples.set(p, at); at += p.length; }
      pending = []; pendingLength = 0;
      if (worker) worker.postMessage({type: "samples", samples, wantStats: true}, [samples.buffer]);
      else { deliver(inline.push(samples)); onEvents([], inline.stats(), 0); }
    }
    function schedule() { if (!timer) timer = setTimeout(flush, BATCH_MS); }

    function push(samples) {
      if (gapPending) flush();
      pending.push(Float32Array.from(samples));
      pendingLength += samples.length;
      schedule();
    }
    function gap(count) {
      if (pendingLength) flush();
      gapPending += count;
      schedule();
    }

    // -> Promise<{audio: Float32Array (48 kHz), header, durationSec}>
    function encode(payload, opts, beacon) {
      if (!worker) {
        const r = beacon ? OhfModem.encodeBeacon(opts) : OhfModem.encodeBurst(payload, opts);
        return Promise.resolve(r);
      }
      const id = nextId++;
      return new Promise((resolve, reject) => {
        waiting.set(id, {resolve, reject});
        const buf = payload ? Uint8Array.from(payload).buffer : null;
        worker.postMessage({type: "encode", id, beacon: Boolean(beacon), payload: buf, opts}, buf ? [buf] : []);
      });
    }

    function configure(config) {
      if (worker) worker.postMessage({type: "config", options: config});
      else inline.configure(config);
    }
    function clearHarq(call, seq) {
      if (worker) worker.postMessage({type: "harq.clear", call, seq});
      else inline.clearHarq(call, seq);
    }
    function busyControl(what, band) {
      if (what === "exclude") {
        const b = band ? [Number(band[0]), Number(band[1])] : null;
        if (worker) worker.postMessage({type: "busy.exclude", band: b});
        else inline.setBusyExclude(b);
        return;
      }
      if (worker) worker.postMessage({type: what === "relearn" ? "busy.relearn" : "busy.clearHang"});
      else if (what === "relearn") inline.relearnBusy(); else inline.clearBusyHang();
    }
    function reset() {
      pending = []; pendingLength = 0; gapPending = 0;
      if (worker) worker.postMessage({type: "reset"});
      else inline.reset();
    }
    function stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      for (const w of waiting.values()) w.reject(new Error("stopped"));
      waiting.clear();
      if (worker) worker.terminate();
      worker = null;
    }

    return {push, gap, encode, configure, clearHarq, busyControl, reset, stop, inWorker: () => Boolean(worker)};
  }

  return {create, BATCH_MS};
}));
