// deeprtty-worker.js -- DEC 2's DeepRTTY network off the page's thread
// (deeprtty-stream.js). It loads the weights once (deeprtty.bin), then takes
// a window of IQ { id, re, im (Float32Array, 800 S/s, mixed by the tone),
// centre (Hz, the AFC's offset), reversed, maxT } and answers
// { id, lp (log-probs [T1][33]), T, ms }. deeprtty.js does the work.
//
// Native builds only (the ESP32 has no room for the 5.2 MB of weights). The
// page starts this with its own ?v= query, which goes on to the script and the
// weights, so a new release never runs a cached network with new code.
// While WIFILT transmits in real time the server defers asset transfers with
// 503; the weights are fetched again after 2 s.
//
// From IonoSpotter (ok1hra/skimmer-for-linux, commit 35ac470,
// web/drtty/deeprtty-worker.js). GPL-3.0-or-later.
'use strict';
/* global DeepRtty */
const QUERY = self.location.search || '';
importScripts("deeprtty.js" + QUERY);

let net = null, failed = null;
function fetchWeights(tries) {
  return fetch("deeprtty.bin" + QUERY, { cache: 'force-cache' }).then((r) => {
    if (r.status === 503 && tries > 0) {
      return new Promise((ok) => setTimeout(ok, 2000)).then(() => fetchWeights(tries - 1));
    }
    if (!r.ok) throw new Error(`the weights: HTTP ${r.status}`);
    return r.arrayBuffer();
  });
}
const ready = fetchWeights(30)
  .then((b) => { net = DeepRtty.load(b); postMessage({ ready: true }); })
  .catch((e) => { failed = String(e && e.message || e); postMessage({ error: failed }); });

onmessage = async (ev) => {
  const { id, re, im, centre, reversed, maxT } = ev.data || {};
  await ready;
  if (!net) { postMessage({ id, error: failed || 'no network' }); return; }
  const t0 = performance.now();
  const { tile, T } = DeepRtty.tileFromIq(re, im, centre || 0, !!reversed, maxT || 1065);
  DeepRtty.normalize(tile, T);
  const lp = DeepRtty.run(net, tile, T);
  postMessage({ id, lp, T, ms: performance.now() - t0 }, [lp.buffer]);
};
