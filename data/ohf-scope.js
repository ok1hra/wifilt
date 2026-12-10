// OHF waterfall: Spectrum.Waterfall (spectrum.js) over 200-3000 Hz with the
// open-hf-2800 channel drawn on top -- the 2.8 kHz wide channel around 1500 Hz
// and the four 500 Hz narrow slots -- plus a fading label for every decoded
// burst (call and SNR at its carrier). Click a slot to pick where this station
// sends narrow bursts. Same structure as jtty-scope.js.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OhfScope = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const WIDE_HALF_HZ = 1380, NARROW_HALF_HZ = 250, DECODE_FADE_MS = 30000;
  const WIDE_COLOR = "#59c9a5", SLOT_COLOR = "#7fa8d9", SEL_COLOR = "#f0d68c", TX_COLOR = "#f05a4f";

  function create(options) {
    const scopeEl = options.scopeEl, liveCanvas = options.liveCanvas, liveContainer = options.liveContainer, overlayCanvas = options.overlayCanvas;
    const slotsOf = options.slots || (() => []), selectedOf = options.selected || (() => null);
    const narrowOf = options.narrowOnly || (() => false), txOf = options.transmitting || (() => null);
    const onSlot = options.onSlot || (() => {});
    const waterfall = new Spectrum.Waterfall({
      canvas: options.waterfallCanvas, container: options.waterfallContainer, sampleRate: options.sampleRate,
      lowHz: 200, highHz: 3000, minWidth: options.minWidth || 320, liveHopSize: 128, liveAgcEase: .6,
    });
    const decodes = [];
    let smoothed = null, raf = null, running = false;

    function band(ctx, lo, hi, color, alpha, top, bottom, width, dashed) {
      const x0 = waterfall.hzToX(lo, width), x1 = waterfall.hzToX(hi, width);
      if (alpha) { ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fillRect(Math.round(x0), top, Math.max(1, Math.round(x1 - x0)), bottom - top); ctx.globalAlpha = 1; }
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dashed ? [3, 3] : []);
      for (const x of [x0, x1]) { ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, top); ctx.lineTo(Math.round(x) + .5, bottom); ctx.stroke(); }
      ctx.setLineDash([]);
    }

    function drawOverlay() {
      const ctx = overlayCanvas.getContext("2d");
      const width = overlayCanvas.width, bottomY = overlayCanvas.height, splitY = liveContainer.clientHeight;
      ctx.clearRect(0, 0, width, bottomY);
      ctx.font = "9px ui-monospace, Menlo, Consolas, monospace";
      const narrow = narrowOf(), sel = selectedOf(), tx = txOf();
      if (!narrow) band(ctx, 1500 - WIDE_HALF_HZ, 1500 + WIDE_HALF_HZ, WIDE_COLOR, .05, 0, splitY, width, false);
      for (const hz of slotsOf()) {
        const isSel = narrow && hz === sel;
        band(ctx, hz - NARROW_HALF_HZ, hz + NARROW_HALF_HZ, isSel ? SEL_COLOR : SLOT_COLOR, isSel ? .12 : 0, splitY - 10, bottomY, width, !isSel);
      }
      if (tx) band(ctx, tx.lowHz, tx.highHz, TX_COLOR, .18, 0, bottomY, width, false);
      const now = Date.now();
      while (decodes.length && now - decodes[0].at > DECODE_FADE_MS) decodes.shift();
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      decodes.forEach((d, i) => {
        ctx.globalAlpha = Math.max(.3, 1 - (now - d.at) / DECODE_FADE_MS);
        ctx.fillStyle = d.ok ? "#f0d68c" : "#c88";
        ctx.fillText(d.label, waterfall.hzToX(d.hz, width), splitY + 2 + (i % 3) * 10);
      });
      ctx.globalAlpha = 1;
      ctx.textBaseline = "bottom"; ctx.fillStyle = "#c8c8c8";
      for (const hz of [500, 1000, 1500, 2000, 2500]) ctx.fillText(String(hz), waterfall.hzToX(hz, width), bottomY - 2);
      ctx.textAlign = "left";
      ctx.fillStyle = narrow ? SEL_COLOR : WIDE_COLOR;
      const label = narrow ? `500 Hz @ ${sel}` : "2.8 kHz";
      ctx.fillText(label, waterfall.hzToX(narrow ? sel + NARROW_HALF_HZ : 1500 + WIDE_HALF_HZ, width) + 4 > width - 60 ? 4 : waterfall.hzToX(narrow ? sel + NARROW_HALF_HZ : 1500 + WIDE_HALF_HZ, width) + 4, splitY - 2);
    }

    function resize() {
      waterfall.resize();
      const width = Math.max(waterfall.minWidth, Math.round(scopeEl.clientWidth)), height = Math.round(scopeEl.clientHeight);
      if (overlayCanvas.width !== width) overlayCanvas.width = width;
      if (overlayCanvas.height !== height) overlayCanvas.height = height;
      drawOverlay();
    }

    function drawLive() {
      const ctx = liveCanvas.getContext("2d");
      ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
      const {liveAgcLow: lo0, liveAgcHigh: hi0, liveValues: values} = waterfall.state();
      if (!(values && values.length)) return;
      if (!smoothed || smoothed.length !== values.length) smoothed = Float32Array.from(values);
      else for (let i = 0; i < values.length; i++) smoothed[i] += (values[i] - smoothed[i]) * .35;
      const lo = lo0, hi = Math.max(hi0, lo + 1), n = smoothed.length, stepX = liveCanvas.width / (n - 1 || 1);
      ctx.strokeStyle = "rgba(200,200,200,.9)"; ctx.lineWidth = .75; ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const y = liveCanvas.height - Math.max(0, Math.min(1, (smoothed[i] - lo) / (hi - lo))) * liveCanvas.height * .9;
        if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * stepX, y);
      }
      ctx.stroke();
    }

    function frame() { if (!running) return; raf = requestAnimationFrame(frame); drawLive(); drawOverlay(); }

    function clientXToHz(clientX) {
      const rect = scopeEl.getBoundingClientRect();
      return waterfall.lowHz + (clientX - rect.left) / rect.width * (waterfall.highHz - waterfall.lowHz);
    }
    const onClick = event => {
      const hz = clientXToHz(event.clientX);
      let best = null;
      for (const s of slotsOf()) if (Math.abs(s - hz) <= NARROW_HALF_HZ && (best == null || Math.abs(s - hz) < Math.abs(best - hz))) best = s;
      if (best != null) onSlot(best, event);
    };
    scopeEl.addEventListener("click", onClick);

    return {
      waterfall, ingest: samples => waterfall.ingest(samples), drawOverlay, resize, clientXToHz,
      setSampleRate: rate => { if (rate && rate !== waterfall.sampleRate) { waterfall.sampleRate = rate; waterfall.reset(); waterfall.resize(); } },
      start() { if (!running) { running = true; raf = requestAnimationFrame(frame); } },
      stop() { running = false; if (raf !== null) cancelAnimationFrame(raf); raf = null; },
      markDecode: (hz, label, ok) => decodes.push({hz, label, ok: ok !== false, at: Date.now()}),
    };
  }

  // Equalized-symbol scatter (the "constellation" view of upstream's GUI).
  function drawConstellation(canvas, points, label) {
    const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
    ctx.fillStyle = "#071311"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#1f3a35"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(w / 2 + .5, 0); ctx.lineTo(w / 2 + .5, h); ctx.moveTo(0, h / 2 + .5); ctx.lineTo(w, h / 2 + .5); ctx.stroke();
    if (points && points.length) {
      let m = 0;
      for (let i = 0; i < points.length; i++) m = Math.max(m, Math.abs(points[i]));
      const s = (Math.min(w, h) / 2 - 6) / Math.max(1e-6, Math.min(m, 2));
      ctx.fillStyle = "#59c9a5";
      for (let i = 0; i + 1 < points.length; i += 2) ctx.fillRect(Math.round(w / 2 + points[i] * s) - 1, Math.round(h / 2 - points[i + 1] * s) - 1, 2, 2);
    }
    if (label) { ctx.fillStyle = "#8ba59d"; ctx.font = "10px ui-monospace, Menlo, Consolas, monospace"; ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText(label, 4, 3); }
  }

  return {create, drawConstellation, WIDE_HALF_HZ, NARROW_HALF_HZ};
}));
