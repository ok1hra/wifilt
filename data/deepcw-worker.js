// deepcw-worker.js -- the CW palette's DeepCW network off the page's thread
// (log-cw-panel.js). It loads the weights once (deepcw-net.bin), then takes
// tiles { id, tile: Float32Array [T][3] (normalised), T } and answers
// { id, chars: [{ ch, start, end, p }] (CTC frames, one a 2 input frames), ms }.
// deepcw-net.js does the work.
//
// Native builds only (PC, Raspberry Pi, Windows). The page starts this with
// its own ?v= query, which goes on to the script and the weights, so a new
// release never runs a cached network with new code. While WIFILT transmits
// in real time the server defers asset transfers with 503; the weights are
// fetched again after 2 s.
//
// From IonoSpotter (ok1hra/skimmer-for-linux, commit 8795116,
// web/cw/deepcw-worker.js). GPL-3.0-or-later.
'use strict';
/* global DeepCwNet */
const QUERY = self.location.search || '';
importScripts("deepcw-net.js" + QUERY);

let net = null, failed = null;
function fetchWeights(tries) {
  return fetch("deepcw-net.bin" + QUERY, { cache: 'force-cache' }).then((r) => {
    if (r.status === 503 && tries > 0) {
      return new Promise((ok) => setTimeout(ok, 2000)).then(() => fetchWeights(tries - 1));
    }
    if (!r.ok) throw new Error(`the weights: HTTP ${r.status}`);
    return r.arrayBuffer();
  });
}
const ready = fetchWeights(30)
  .then((b) => { net = DeepCwNet.load(b); postMessage({ ready: true }); })
  .catch((e) => { failed = String(e && e.message || e); postMessage({ error: failed }); });

onmessage = async (ev) => {
  const { id, tile, T } = ev.data || {};
  await ready;
  if (!net) { postMessage({ id, error: failed || 'no network' }); return; }
  const t0 = performance.now();
  const logp = DeepCwNet.run(net, tile, T);
  const chars = DeepCwNet.greedy(logp, (T + 1) >> 1);
  postMessage({ id, chars, ms: performance.now() - t0 });
};
