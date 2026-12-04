// rtty-dec2.js -- what DEC 2 is, for the RTTY page (rtty.js) and QRPlog's RTTY
// palette (log-rtty-panel.js).
//
// On the native builds (PC, Raspberry Pi) DEC 2 is DeepRTTY, e04's neural
// decoder (deeprtty.js, deeprtty-stream.js, deeprtty-worker.js and the 5.2 MB
// deeprtty.bin): about 4 dB deeper than the classic decoder, its text a few
// seconds late. Those assets do not fit the ESP32's LittleFS and are left out
// of its image (tools/prepare-spiffs-tree.sh), so there -- and wherever this
// browser cannot run it (no Worker, the weights do not load, a window takes
// too long) -- DEC 2 is the classic integrating decoder it always was
// (rtty-codec.js bitDecision "integrate" + DPLL). Operator, 2026-12-04: no
// switch between the two; DeepRTTY where it runs, the classic one otherwise,
// and DEC 1 stays the classic reference either way.
//
// The firmware says whether this build carries the network: /health.json
// "deepRtty": true (platform_caps.h CAP_DEEP_RTTY). Only then are the scripts
// in the page's <template id="deepRttyScripts"> loaded -- the box never asks
// for a file it does not have, and stamp-asset-versions.js still versions the
// tags. The worker's own version covers the worker, deeprtty.js and the
// weights (the line below, stamped from the worker).
//
// The caller owns both decoders and the tape. It feeds push() BEFORE DEC 1's
// pushSamples(), so clock() -- DEC 1's totalSamples -- is the sample clock at
// the first sample of the chunk; DeepRTTY's characters then carry t on that
// clock like the classic decoders' do.
(function (root, factory) {
  "use strict";
  const value = factory(root);
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.RttyDec2 = value;
}(typeof globalThis === "object" ? globalThis : this, function (root) {
  "use strict";

  const DEEPRTTY_WORKER_REV = "58ef9cc4"; // stamped from /deeprtty-worker.js

  let loading = null;     // one load per document, whoever asks first

  function loadScript(doc, src) {
    return new Promise((resolve, reject) => {
      const el = doc.createElement("script");
      el.src = src;
      el.onload = resolve;
      el.onerror = () => reject(new Error(`${src} did not load`));
      doc.head.appendChild(el);
    });
  }

  // -> {workerUrl} when this build has DeepRTTY and its scripts are in, else null
  function loadDeep(doc) {
    if (loading) return loading;
    loading = fetch("/health.json", {cache: "no-store"})
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(health => {
        if (!health || health.deepRtty !== true) return null;
        const tpl = doc.getElementById("deepRttyScripts");
        if (!tpl || !tpl.content) return null;
        const srcs = Array.from(tpl.content.querySelectorAll("script[src]"), s => s.getAttribute("src"));
        return srcs.reduce((chain, src) => chain.then(() => loadScript(doc, src)), Promise.resolve())
          // DeepRtty is a top-level const of deeprtty.js: a global binding,
          // not a property of the global object
          .then(() => (typeof DeepRtty !== "undefined" && root.RttyDeepStream
            ? {workerUrl: `/deeprtty-worker.js?v=${DEEPRTTY_WORKER_REV}`} : null));
      })
      .catch(error => ({error: String((error && error.message) || error)}));
    return loading;
  }

  // options:
  //   decoder2      the classic integrating decoder (DEC 2 where DeepRTTY is not)
  //   clock()       DEC 1's totalSamples
  //   toneHz()      the pair's centre without AFC (effective.toneHz)
  //   centreHz()    the AFC's offset from it
  //   reversed()    REV
  //   usos()        unshift on space
  //   onChar(ch, meta)   a DEC 2 character, meta.t on clock()
  //   onShift(meta)      a classic DEC 2 FIGS/LTRS shift
  //   onKind(kind)       "deep" | "classic": DEC 2 changed what it is
  //   onStatus(text, bad)  one line about DeepRTTY ("" on a build without it)
  //   doc           the document holding the template (default: document)
  function create(options) {
    const o = options;
    const d2 = o.decoder2;
    let kind = "classic", deep = null, tone = null, usos = null, destroyed = false;
    let statusText = "", statusBad = false;

    function setStatus(text, bad) {
      statusText = text;
      statusBad = !!bad;
      if (o.onStatus) o.onStatus(statusText, statusBad);
    }

    d2.onChar((ch, meta) => { if (kind === "classic") o.onChar(ch, meta); });
    d2.onEvent(evt => { if (kind === "classic" && evt.type === "shift" && o.onShift) o.onShift({t: evt.t}); });

    // DeepRTTY gave up: the classic decoder takes over, on DEC 1's clock
    function fallback(reason) {
      if (kind !== "deep") return;
      kind = "classic";
      const was = deep;
      deep = null;
      if (was) was.destroy();
      d2.reset();
      d2.totalSamples = o.clock();
      if (o.onKind) o.onKind("classic");
      setStatus(`DeepRTTY off (${reason}); DEC 2 is the classic decoder`, true);
    }

    loadDeep(o.doc || root.document).then(env => {
      if (destroyed || !env) return;
      if (env.error) { setStatus(`DeepRTTY did not load (${env.error}); DEC 2 is the classic decoder`, true); return; }
      tone = o.toneHz();
      usos = o.usos();
      kind = "deep";
      if (o.onKind) o.onKind("deep");
      setStatus("DeepRTTY: loading the network…", false);
      deep = root.RttyDeepStream.create({
        workerUrl: env.workerUrl, toneHz: tone, usos,
        centreHz: o.centreHz, reversed: o.reversed,
        onChar: (ch, meta) => { if (kind === "deep") o.onChar(ch, {t: meta.t}); },
        onStatus: st => {
          if (st.state === "failed") { fallback(st.reason || "failed"); return; }
          setStatus(st.state === "loading" ? "DeepRTTY: loading the network…"
            : st.ms ? `DeepRTTY: ${(st.ms / 1000).toFixed(1)} s a window` : "DeepRTTY: ready", false);
        },
      });
      // create() starts the worker; a failure inside it (no Worker) already
      // fell back -- before `deep` was assigned
      if (kind !== "deep" && deep) { deep.destroy(); deep = null; }
    });

    return {
      // RX audio for DEC 2 -- call before DEC 1's pushSamples()
      push(samples) {
        if (kind === "deep" && deep) {
          const t = o.toneHz();
          if (t !== tone) { deep.retune(t); tone = t; }   // another tone: another stream
          const u = o.usos();
          if (u !== usos) { deep.setUsos(u); usos = u; }
          deep.push(samples, o.clock());
        } else {
          d2.pushSamples(samples);
        }
      },
      // our TX begins (or the station changed): DeepRTTY reads what it has
      // not read yet now, instead of after audio that is not coming
      flush() { if (deep) deep.flush(); },
      // DEC 2 switched on/off ("Second decoder"): a classic DEC 2 restarts on
      // DEC 1's clock, a DeepRTTY one ends its stream and starts a new one
      setOn(on) {
        if (deep) deep.flush();
        if (on && kind === "classic") { d2.reset(); d2.totalSamples = o.clock(); }
      },
      kind: () => kind,
      status: () => ({text: statusText, bad: statusBad}),
      destroy() {
        destroyed = true;
        if (deep) deep.destroy();
        deep = null;
      },
    };
  }

  return {create, loadDeep};
}));
