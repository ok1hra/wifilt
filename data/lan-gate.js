// The ICOM-LAN precondition, shared by the two DATA sub-pages (JS8Call-ICOM and
// WSPR).
//
// Both need the same thing from the radio -- Icom network control plus
// bidirectional network audio -- and both used to decide it for themselves. They
// drifted: the JS8 page read the saved configuration and looked for whichever TRX slot
// carries the LAN transport, WSPR compared the primary radio's reported type, so
// with LAN on TRX2 or TRX3 the two pages disagreed about whether the feature was
// available at all. One module, one rule, one explanation.
//
// Like wake-lock.js this carries its own markup and CSS, so putting the gate on
// a page is one script tag plus one call. The card class is deliberately generic
// (.gate-card): the session-busy panels on both pages reuse it, which keeps the
// two lock-out screens looking like siblings rather than accidents.
(function (root) {
  "use strict";

  const GATE_CSS = ""
    + ".gate-card{max-width:760px;margin:clamp(28px,8vh,90px) auto 24px;"
    + "padding:clamp(20px,4vw,36px);display:grid;grid-template-columns:44px minmax(0,1fr);"
    + "gap:var(--s5);border:1px solid var(--amber-line);border-radius:var(--r-md);background:var(--amber-bg);"
    + "box-shadow:0 16px 48px #0007}"
    + ".gate-card[hidden]{display:none}"
    + ".gate-card-icon{width:42px;height:42px;display:grid;place-items:center;"
    + "border:2px solid var(--amber);border-radius:50%;color:var(--amber);"
    + "font:900 24px/1 ui-monospace,monospace}"
    + ".gate-card h1{margin:0 0 var(--s3);color:var(--text);font-size:clamp(20px,4vw,28px)}"
    + ".gate-card p{margin:var(--s3) 0;color:var(--text);line-height:1.55}"
    + ".gate-card ol{margin:var(--s5) 0;padding-left:24px;color:var(--text)}"
    + ".gate-card li{margin:var(--s3) 0;padding-left:3px}"
    + ".gate-card li::marker{color:var(--amber);font-weight:900}"
    + ".gate-card-note{color:var(--muted)!important;font-size:var(--fs-sm)}"
    + ".gate-card-action{display:inline-block;margin-top:8px;padding:var(--s3) var(--s4);"
    + "border:1px solid var(--amber);border-radius:var(--r-sm);background:var(--amber-bg);color:var(--amber);"
    + "font-weight:850;text-decoration:none}"
    + ".gate-card-action:hover,.gate-card-action:focus-visible{background:var(--amber-bg);color:var(--text)}"
    + "button.gate-card-action{cursor:pointer;font:inherit;font-weight:850}"
    + ".gate-card small{display:block;min-height:1em;margin-top:10px;color:var(--red)}"
    + ".session-busy-where{color:var(--text)!important;font-weight:800}"
    + ".session-busy small{color:var(--muted)!important}"
    // Both states blank the page rather than leaving it half-rendered: a modem
    // or beacon screen that cannot key the radio is worse than an explanation.
    // Only the topbar survives, so the sub-nav still switches pages -- which is
    // why it lives up there and not inside <main>.
    + "body.lan-gate-checking>:not(.site-topbar){display:none}"
    // :not(main) rather than a following "> main{display:block}" rule to undo
    // it. :not() takes the specificity of its argument, so the hiding rule
    // scored (0,2,1) against the un-hiding rule's (0,1,2) and won regardless of
    // source order -- <main> stayed display:none and the card explaining why the
    // page had stopped was itself invisible. The page then looked like a blank
    // black screen under the topbar, which is the one thing this gate exists to
    // prevent. Excluding <main> from the hiding rule removes the contest.
    + "body.lan-gate-blocked>:not(.site-topbar):not(main){display:none}"
    + "body.lan-gate-blocked>main>:not(.gate-card){display:none}"
    + "@media (max-width:700px){.gate-card{grid-template-columns:1fr;margin-top:18px;"
    + "padding:var(--s5) var(--s5)}.gate-card-icon{width:36px;height:36px;font-size:var(--fs-xl)}}";

  // Written as one string rather than a DOM build so the whole operator-facing
  // text sits in one readable block. Nothing here is interpolated.
  const CARD_HTML = ""
    + '<div class="gate-card-icon" aria-hidden="true">!</div>'
    + "<div>"
    + "<h1>DATA requires a TRX over ICOM-LAN</h1>"
    // Not "WLAN": only the IC-705 is wireless and calls it that. Every other
    // supported radio is Ethernet and calls it LAN, and this card is the first
    // thing their operators see.
    + "<p>This function uses Icom network control and bidirectional network audio. "
    + "TRXNET and CI-V carry commands only, so there is no way to get audio in or "
    + "out through them.</p>"
    + "<ol>"
    + "<li>Put the radio on the same network as this interface &mdash; by cable on the "
    + "Ethernet models, over WLAN on the IC-705 &mdash; and enable "
    + "<strong>Network Control</strong> in its remote/network settings.</li>"
    + "<li>Open <strong>SETUP &rarr; Radio</strong> and select "
    + "<strong>Connection: ICOM-LAN</strong> on one of TRX1-TRX3.</li>"
    + "<li>Enter the radio IP address, network username and network password, "
    + "then save the setup.</li>"
    + "</ol>"
    // Filled in by show(): the card appears precisely when no radio is connected,
    // so it must not name one. If a model was remembered from an earlier login it
    // is named; otherwise this says nothing about which radio you have.
    + '<p class="gate-card-note" id="lanGateRadio"></p>' 
    + '<a class="gate-card-action" href="/setup#radioSection">OPEN ICOM-LAN SETUP</a>'
    + '<small id="lanGateDetail"></small>'
    + "</div>";

  let result = null, config = null;

  function injectStyle(doc) {
    if (doc.getElementById("lanGateStyle")) return;
    const style = doc.createElement("style");
    style.id = "lanGateStyle";
    style.textContent = GATE_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  // The saved configuration, not the live radio: the question is whether the
  // operator has set the link up at all, which must be answerable before
  // anything tries to connect.
  async function read(doc) {
    const query = new URLSearchParams({scope: "js8call"});
    // Smoke harnesses serve their own /setup-data.json and pick a scenario with
    // this; the firmware has no such argument. Gated on ?test so a stray
    // parameter cannot steer a real radio's page.
    const params = new URLSearchParams(root.location.search);
    if (params.has("test") && params.get("lanFixture"))
      query.set("fixture", params.get("lanFixture"));
    let ready = false, detail = "", slot = 0, localTrx = false;
    try {
      // Deadline so a gate check caught by a WiFi burst fails into its own
      // "not reachable" path instead of parking a pooled connection forever.
      const response = await root.fetch(`/setup-data.json?${query}`,
        {cache: "no-store", signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      config = await response.json();
      // LAN is exclusive to a single radio slot but the operator picks which one,
      // so find it rather than assuming TRX1. Slot 1 also answers under the
      // legacy unprefixed lan* keys.
      slot = [1, 2, 3].find(index => config[`trx${index}transport`] === "lan") || 0;
      const at = key => String((slot ? config[`trx${slot}${key}`] : "")
                              || (slot === 1 ? config[key] : "") || "").trim();
      const ip = at("lanip"), user = at("lanuser"), password = at("lanpass");
      const missing = [];
      if (!slot) missing.push("no TRX connection is set to ICOM-LAN");
      else {
        if (!ip || ip === "0.0.0.0") missing.push("radio IP address is missing");
        if (!user) missing.push("network username is missing");
        if (!password) missing.push("network password is missing");
      }
      ready = missing.length === 0;
      detail = missing.join(" · ");
      // SETUP's LOCAL-TRX checkbox on that slot: the "radio" is the local-trx
      // bridge, whatever model name it reports -- no ALC/MOD level over CI-V.
      localTrx = Boolean(slot) && config[`trx${slot}localtrx`] === true;
    } catch (error) {
      detail = `Unable to read the radio configuration: ${error.message}`;
    }
    result = {ready, detail, slot, localTrx};
    return result;
  }

  function show(doc, detail) {
    const host = doc.querySelector("main");
    if (!host) return;
    const card = doc.createElement("section");
    card.id = "lanGate";
    card.className = "gate-card";
    card.setAttribute("role", "alert");
    card.innerHTML = CARD_HTML;
    host.insertBefore(card, host.firstChild);
    const line = doc.getElementById("lanGateDetail");
    if (line) line.textContent = detail;

    // radioSlots[].model survives a reboot, so even with the link down the
    // interface usually knows what it last spoke to. Name that, or name nothing --
    // never a model the operator may not own.
    const note = doc.getElementById("lanGateRadio");
    if (note) {
      const slot = result && result.slot;
      const remembered = slot && config
        ? String(config[`trx${slot}model`] || "").trim() : "";
      note.textContent = remembered
        ? `TRX${slot} last identified itself as ${remembered}. Any Icom transceiver with `
          + "network remote control and network audio can be used here; the IC-705 is the "
          + "model this interface has been verified against."
        : "Any Icom transceiver with network remote control and network audio can be used "
          + "here. The IC-705 is the model this interface has been verified against; press "
          + "Test & identify radio in SETUP to record which one you have.";
    }
  }

  // Resolves false when the page must not start. Callers return on false rather
  // than rendering a degraded version of themselves.
  async function gate(doc) {
    doc = doc || root.document;
    injectStyle(doc);
    const outcome = await read(doc);
    doc.body.classList.remove("lan-gate-checking");
    doc.body.classList.toggle("lan-gate-blocked", !outcome.ready);
    if (!outcome.ready) show(doc, outcome.detail);
    return outcome.ready;
  }

  const LanGate = {
    gate,
    // read() without gate(): answers the same question and touches nothing --
    // no injected CSS, no lan-gate-checking/-blocked on <body>. Exported 2026-09-07
    // for QRPLog's RTTY palette, which needs to know whether ICOM-LAN is
    // configured but must NOT blank the contest log while finding out (those
    // body classes hide every child of <body> except the topbar).
    read,
    result: () => result,
    config: () => config,
    slot: () => (result ? result.slot : 0),
    localTrx: () => Boolean(result && result.localTrx),
  };

  if (typeof module === "object" && module.exports) module.exports = LanGate;
  else root.LanGate = LanGate;
})(typeof globalThis === "object" ? globalThis : this);
