// PAT over OHF: window.PatLink (the contract is in data/pat.js) on top of the
// OHF page's link engine, through its OhfHostLink hook (data/ohf.js).
//
// The B2F bytes travel on stream 5 (WINLINK), the stream open-hf-2800's own
// Winlink shim uses (modem/open_hf_l2/winlink_shim.py), so PAT here talks to
// any OHF station that runs a Winlink client: another WIFILT with PAT, or
// Pat / Winlink Express on top of open-hf-2800. While PAT is not in an
// exchange, stream 5 goes wherever it went before (a host program, or the
// page's chat list).
(function () {
  "use strict";
  const STREAM_ID = 5;                      // StreamID.WINLINK
  const STREAM_OPTS = {name: "winlink-b2f", compressible: true, urgent: false};

  const fmt = a => (!a ? "" : a.ssid ? `${a.callsign}-${a.ssid}` : a.callsign);

  function setup() {
    const host = window.OhfHostLink, page = window.OhfPage;
    if (!host || !page) { setTimeout(setup, 200); return; }

    const listeners = {line: [], event: [], status: []};
    const emit = (kind, value) => {
      for (const fn of listeners[kind]) {
        try { fn(value); } catch (error) { host.log(`PAT: ${error.message || error}`, "warn"); }
      }
    };
    let engine = null, tap = null, calling = false;

    function onEngine(eng) {
      if (!eng || eng === engine) return;
      engine = eng;
      const on = eng.on, chain = (name, mine) => {
        const prev = on[name];
        on[name] = (...args) => { const pass = mine(...args); if (pass !== false && prev) return prev(...args); return undefined; };
      };
      // While PAT owns the link its bytes are its own; otherwise pass them on.
      chain("streamData", (sid, _offset, data, _fin) => {
        if (sid !== STREAM_ID || !tap || !data || !data.length) return true;
        tap(data instanceof Uint8Array ? data : Uint8Array.from(data));
        return false;
      });
      chain("stateChange", (state, peer) => {
        if (state === "CONNECTED" && peer) {
          calling = false;
          eng.openStream(STREAM_ID, STREAM_OPTS);
          const local = eng.activeCalledAddr ? fmt(eng.activeCalledAddr) : fmt(eng.localAddr);
          const [caller, callee] = eng.connectOriginator === "remote" ? [peer, local] : [local, peer];
          emit("line", `CONNECTED ${caller} ${callee}`);
        } else if (state === "IDLE") {
          if (calling) {
            calling = false;
            const why = String(eng.lastDisconnectReason || "").replace(/_/g, " ").toLowerCase();
            emit("event", why && !/no answer|timeout|timed out/.test(why) ? {failed: why} : "unableToConnect");
          }
          emit("line", "DISCONNECTED");
        }
        emit("status");
        return true;
      });
      chain("status", () => { emit("status"); return true; });
    }
    host.attach({onEngine});

    const shim = () => window.OhfHostShim;
    window.PatLink = {
      name: "OHF",
      // Radio-only needs the gateway to see CALL-T as the caller; this engine
      // calls with the station's own registered call.
      kinds: ["gateway", "p2p"],
      referenceBps: [{bps: 600, label: "G1"}, {bps: 2600, label: "a good 2.8 kHz link"}],
      ready: () => Boolean(host.engine(true)),
      myCall: () => page.state.myCall || "",
      locator: () => page.state.myGrid || "",
      idle: () => !engine || engine.state === "IDLE",
      linked: () => Boolean(engine && engine.state !== "IDLE"),
      hostAttached: () => Boolean(shim() && (shim().cmd || shim().data)),
      status: () => (engine ? {buffered: engine.streamTxUnackedBytes(STREAM_ID), listen: Boolean(engine.acceptInboundConnects)} : null),
      linkBps: () => (engine && engine.state === "CONNECTED" ? Number(engine.getStatus().txBps) || 0 : 0),
      connect(_from, to, _kind) {
        const eng = host.engine(true);
        const why = page.txBlockingReason() || (eng ? "" : "no call in SETUP → Identity");
        if (why) { setTimeout(() => emit("event", {failed: why}), 0); return; }
        eng.openStream(STREAM_ID, STREAM_OPTS);
        calling = true;
        const err = page.connectPeer(to);
        if (err) { calling = false; setTimeout(() => emit("event", {failed: err}), 0); }
      },
      disconnect() {
        if (engine && engine.state !== "IDLE") engine.disconnect();
        else emit("line", "DISCONNECTED");
      },
      abort() { calling = false; if (engine) engine.abort(); },
      send(bytes) { if (engine) engine.sendStreamData(STREAM_ID, bytes, {compressible: true}); },
      tapData(fn) { tap = fn || null; },
      gateTx(button, disabled) { button.disabled = Boolean(disabled) || Boolean(page.txBlockingReason()); },
      log: (text, kind) => host.log(text, kind === "error" ? "warn" : ""),
      on(kind, fn) { if (listeners[kind]) listeners[kind].push(fn); },
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
}());
