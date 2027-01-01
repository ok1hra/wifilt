// OHF burst transmission over the AUD1 stream: one modulated burst (48 kHz
// float audio from OhfModem.encodeBurst/encodeBeacon) -> PCM16 -> paced 20 ms
// packets, the same wire and pacing as jtty-tx.js (tx.prepare -> tx-ready ->
// packets -> tx-drained). One burst per transmission: an ARQ exchange is a
// series of bursts with the peer's answer in between, never a held PTT.
//
// send() resolves when the burst has drained from the radio (PTT down), so a
// link engine can start its answer timer from the real end of the air time.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OhfTx = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const RATE = 48000, PACKET = 960;
  const DEFAULTS = {leadMs: 400, prebufferMs: 600, streamLeadMs: 300, packetMs: 20, ringLimitMs: 1400,
    watchdogMarginMs: 3000, tickMs: 20, tailMs: 40, keyLeadMs: 150};

  function packetWire(samples, offset, count, {streamId, txId, sequence, first, last}) {
    const wire = new Uint8Array(40 + count * 2);
    const view = new DataView(wire.buffer);
    wire.set([0x41, 0x55, 0x44, 0x31], 0);
    wire[4] = 1; wire[5] = 3;
    view.setUint16(6, (first ? 1 : 0) | (last ? 2 : 0), false);
    view.setUint16(8, 40, false);
    view.setUint32(12, streamId >>> 0, false);
    view.setUint32(16, sequence >>> 0, false);
    view.setUint32(20, RATE, false);
    view.setBigUint64(24, BigInt(offset), false);
    view.setUint32(32, txId >>> 0, false);
    view.setUint32(36, count * 2, false);
    for (let i = 0; i < count; i++) view.setInt16(40 + i * 2, samples[offset + i], true);
    return wire;
  }

  // float audio (any peak) -> Int16 with the peak at `peak` (0..1), silent lead
  // and short silent tail, the whole padded to full 20 ms packets. The lead is
  // the PTT key-up time (upstream rig_io ptt_lead_ms, 120 ms): the firmware keys
  // the radio and starts the audio in the same instant, and an IC-705 on Wi-Fi
  // was measured on air (2026-12-11) cutting the first 60-100 ms of a burst --
  // the preamble, so the peer never detected it. The padding to packets: TX_ULAW at the link's rate
  // (8 or 16 kHz, js8-aud1.js transcodeTxWire) takes only a length that is a
  // whole number of its samples, and a G4 burst alone (36320 at 48 kHz) is not.
  function toPcm16(audio, peak, tailSamples, leadSamples) {
    let m = 0;
    for (let i = 0; i < audio.length; i++) { const a = Math.abs(audio[i]); if (a > m) m = a; }
    const lead = leadSamples || 0, length = Math.ceil((lead + audio.length + (tailSamples || 0)) / PACKET) * PACKET;
    const g = m > 0 ? (peak * 32767) / m : 0, out = new Int16Array(length);
    for (let i = 0; i < audio.length; i++) out[lead + i] = Math.max(-32768, Math.min(32767, Math.round(audio[i] * g)));
    return out;
  }

  // options: session(), gain() -> {gain, calibrated}, onTick(), cfg overrides
  function create(options) {
    const cfg = Object.assign({}, DEFAULTS, options);
    const sessionOf = options.session;
    const gainOf = options.gain || (() => ({gain: 0, calibrated: false}));
    const onTick = options.onTick || (() => {});
    let tx = null, nextTxId = 1, starting = false;

    function clear() { if (tx && tx.ticker) clearInterval(tx.ticker); tx = null; }

    // audio: Float32Array at 48 kHz. meta: {toneHz, label}. Resolves on drain.
    async function send(audio, meta) {
      const session = sessionOf();
      if (!session || !session.hello) throw new Error("AUD1 session is not ready yet");
      if (tx || starting) throw new Error("a transmission is already in progress");
      starting = true;
      let done;
      const finished = new Promise((resolve, reject) => { done = {resolve, reject}; });
      try {
        const g = gainOf();
        // A modulated burst peaks where a calibrated tone would sit: its average is
        // lower by the crest factor, so the ALC never sees more than the tone did.
        // More on a poor Wi-Fi path (js8-aud1.js txSilentLeadMs).
        const keyLead = Math.max(cfg.keyLeadMs, session.txSilentLeadMs ? session.txSilentLeadMs() : 0);
        const pcm = toPcm16(audio, g.calibrated ? g.gain : 0.5, Math.round(cfg.tailMs * RATE / 1000), Math.round(keyLead * RATE / 1000));
        const myTxId = nextTxId++;
        const slotUtcMs = Date.now() + cfg.leadMs;
        const prebufferSamples = Math.min(pcm.length, Math.round(cfg.prebufferMs * RATE / 1000));
        await session.prepare(myTxId, {mode: 0, toneHz: (meta && meta.toneHz) || 1500, samples: pcm.length,
          packets: Math.ceil(pcm.length / PACKET), slotUtcMs, prebufferSamples, packetMs: cfg.packetMs});
        const span = Math.min(cfg.prebufferMs + cfg.streamLeadMs, cfg.ringLimitMs);
        tx = {txId: myTxId, pcm, sent: 0, sequence: 0, slotUtcMs, prebufferStartUtcMs: slotUtcMs - span,
          begun: false, audioEnded: false, done, label: (meta && meta.label) || ""};
        tx.ticker = setInterval(tick, cfg.tickMs);
        onTick();
      } catch (error) {
        starting = false;
        throw error;
      }
      starting = false;
      return finished;
    }

    function finish(error) {
      const d = tx && tx.done;
      clear();
      onTick();
      if (d) error ? d.reject(new Error(error)) : d.resolve();
    }

    function tick() {
      if (!tx) return;
      const session = sessionOf(), now = Date.now();
      try {
        if (!session) throw new Error("AUD1 session closed");
        if (!tx.begun && now >= tx.prebufferStartUtcMs) { session.begin(tx.txId); tx.begun = true; }
        if (tx.begun && !tx.audioEnded) {
          const allowed = (Math.floor((now - tx.prebufferStartUtcMs) / cfg.packetMs) + 1) * PACKET;
          while (tx.sent < allowed && tx.sent < tx.pcm.length) {
            const count = Math.min(PACKET, tx.pcm.length - tx.sent), last = tx.sent + count === tx.pcm.length;
            session.write(packetWire(tx.pcm, tx.sent, count, {streamId: session.hello.streamId,
              txId: tx.txId, sequence: tx.sequence, first: tx.sequence === 0, last}));
            tx.sequence++; tx.sent += count;
            if (last) { session.end(tx.txId); tx.audioEnded = true; break; }
          }
        }
        if (tx.audioEnded && session.isDrained(tx.txId)) { session.complete(tx.txId); finish(null); return; }
        if (now > tx.slotUtcMs + tx.pcm.length / (RATE / 1000) + cfg.watchdogMarginMs) throw new Error("TX drain watchdog");
      } catch (error) {
        const message = String(error.message || error);
        try { session && session.abort(tx.txId, message); } catch (_e) {}
        finish(message);
        return;
      }
      onTick();
    }

    function abort(reason) {
      if (!tx) return;
      const session = sessionOf();
      try { session && session.abort(tx.txId, reason); } catch (_e) {}
      finish(reason || "aborted");
    }

    return {
      send, abort, reset: clear,
      busy: () => Boolean(tx), busyOrStarting: () => Boolean(tx) || starting,
      progress: () => (tx ? tx.sent / tx.pcm.length : 0),
      label: () => (tx ? tx.label : ""),
    };
  }

  return {create, toPcm16, packetWire, DEFAULTS, PACKET};
}));
