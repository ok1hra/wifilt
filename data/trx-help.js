// The setup help dialog, built per radio model instead of per page.
//
// It used to be one hand-written IC-705 procedure pasted into data.html and a
// second, shorter one in wspr.html. That was honest while the interface only
// spoke to an IC-705, but it stopped being honest the moment radio-type
// autodetection landed: an IC-7610 operator was shown `MENU → SET → WLAN Set`,
// a menu their radio does not have, and told to build a PRESET, a function their
// radio does not have either.
//
// So the procedure is generated from icom-models.js -- one row per radio, the same
// row WSPR reads its watts from. Five models differ in more than wording:
//
//   * WLAN (IC-705, wireless) vs LAN (everything else, Ethernet) appears in three
//     separate menu items, so it is a field, not three strings.
//   * Network settings live in THREE different places. IC-705: WLAN Set →
//     Remote Settings. IC-7300MK2 / IC-7760: Network → Remote Settings. IC-7610 /
//     IC-9700: directly under Network -- they have no Remote Settings submenu at
//     all. Checked in each radio's own manual.
//   * PRESET stores a whole named setup and gives one-touch return to it. The
//     IC-705, IC-7300MK2 and IC-7760 have it; the IC-7610 and IC-9700 do not, and
//     for them the guide has to say "set these by hand" rather than quietly drop
//     three steps and leave the operator wondering how to get back.
//
// An unrecognised radio gets the common-denominator guide and is told so by name.
// It never falls back to the IC-705 procedure: a page that explains a radio which
// is not connected is worse than one that admits what it does not know.
//
// The dialog it builds carries the same ids and classes the inline markup did
// (#trxHelpDialog, #trxHelpModeWarning, .trx-setup-steps), so the open/close and
// first-visit logic already in data.js and wspr.js keeps working untouched.

(function (root) {
  "use strict";

  const Models = root.IcomModels;

  // Only the switcher is new. The dialog's own styling has lived in data.css since
  // it was inline markup, and wspr.html loads data.css too, so duplicating it here
  // would create a second copy to keep in step.
  const SWITCH_CSS = ""
    + ".trx-help-models{display:flex;flex-wrap:wrap;gap:var(--s3);align-items:center;"
    + "margin:0 0 var(--s4);padding-bottom:12px;border-bottom:1px solid var(--line)}"
    + ".trx-help-models-label{margin-right:2px;color:var(--muted);font-size:var(--fs-xs);"
    + "font-weight:800;letter-spacing:.06em;text-transform:uppercase}"
    + ".trx-help-model{padding:var(--s2) var(--s4);border:1px solid var(--line2);border-radius:var(--r-sm);"
    + "background:var(--sunken);color:var(--text);font:inherit;font-size:var(--fs-sm);font-weight:800;"
    + "cursor:pointer}"
    + ".trx-help-model:hover,.trx-help-model:focus-visible{border-color:var(--accent);"
    + "color:var(--text);outline:none}"
    + ".trx-help-model[aria-pressed=true]{border-color:var(--accent);background:var(--accent-bg);"
    + "color:var(--accent)}"
    + ".trx-help-model-detected::after{content:' ●';color:var(--accent);font-size:var(--fs-xs);"
    + "vertical-align:middle}"
    + ".trx-help-detected{margin:0 0 var(--s4);color:var(--muted);font-size:var(--fs-sm)}"
    + ".trx-help-detected strong{color:var(--text)}"
    + ".trx-help-tune{margin:var(--s3) 0;padding-left:20px;color:var(--text)}"
    + ".trx-help-tune li{margin:0 0 var(--s2)}"
    + ".trx-help-untested{margin:var(--s3) 0 0;padding:var(--s3) var(--s4);border-left:3px solid var(--amber);"
    + "background:var(--amber-bg);color:var(--text);font-size:var(--fs-sm);line-height:1.5}";

  const escapeHtml = value => String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const code = text => `<code>${escapeHtml(text)}</code>`;
  const step = (title, body) => `<li><strong>${title}</strong><p>${body}</p></li>`;

  // ---- the JS8 station procedure -------------------------------------------

  // Reads as one procedure with the radio's own words substituted, because it *is*
  // one procedure: prepare, join the network, allow network control, route receive
  // audio, store the digital settings, recall them, finish on this page. Only the
  // storing and recalling depend on whether the radio has PRESET.
  function js8Steps(model) {
    const net = model.net;                                  // "WLAN" or "LAN"
    const modLevel = `${net} MOD Level`;
    const steps = [];

    steps.push(step("Prepare the radio and station",
      `${model.firmwareNote ? escapeHtml(model.firmwareNote) + " " : ""}`
      + "Connect a suitable antenna or dummy load, select a low RF power for initial "
      + "tests, and synchronize the phone or computer system clock."));

    steps.push(step(`Connect the ${escapeHtml(model.label)} to the network`,
      net === "WLAN"
        ? `Open ${code("MENU → SET → WLAN Set")}, switch ${code("WLAN")} on, and join the `
          + "same network as this interface. On firmware versions that provide it, the "
          + "radio's own access-point mode can be used instead."
        : `Connect the radio's ${code("LAN")} port to the same network as this interface. `
          + `Under ${code(model.netMenu)}, either leave ${code("DHCP")} on or set a fixed `
          + "IP address."));

    steps.push(step("Enable network control",
      `Under ${code(model.netMenu)}, set ${code("Network Control")} to ${code("ON")}, keep `
      + `the default control/serial/audio ports ${code("50001 / 50002 / 50003")}, and `
      + "configure a Network User ID and password with administrator access. Enter the "
      + "same radio address and credentials on this device's SETUP page, then restart the "
      + "radio if it asks you to."));

    steps.push(step("Route receive audio to the network",
      `Set ${code(`MENU → SET → Connectors → ${net} AF/IF Output → Output Select`)} to `
      + `${code("AF")} and ${code("AF SQL")} to ${code("OFF (Open)")}.`));

    const settings = ""
      + '<dl class="trx-help-settings">'
      + "<div><dt>Mode</dt><dd>USB-D</dd></div>"
      + "<div><dt>Filter / bandwidth</dt><dd>FIL1 / 3.0 kHz</dd></div>"
      + "<div><dt>SSB-D TX bandwidth</dt><dd>100–2900 Hz</dd></div>"
      + "<div><dt>Speech compressor</dt><dd>COMP OFF</dd></div>"
      + `<div><dt>DATA MOD</dt><dd>${escapeHtml(net)}</dd></div>`
      + `<div><dt>CI-V address / transceive</dt><dd>${escapeHtml(model.civAddr)}h / ON</dd></div>`
      + "</dl>";

    // The MOD level sentence is deliberately identical in both branches: it is the
    // one setting PRESET does not carry, so it has to be set separately either way.
    const modLevelNote =
      `Separately set ${code(`MENU → SET → Connectors → MOD Input → ${modLevel}`)} to `
      + `${code("25%")} as the recommended starting point. ${code("DATA OFF MOD")} may stay `
      + "on the normal microphone input so voice operation still works outside data mode.";

    if (model.hasPreset) {
      steps.push(step("Create a dedicated preset",
        `Open ${code("MENU → PRESET")}. Long-press an unused memory, choose `
        + `${code("Edit the Preset Memory")}, and name it ${code(`JS8CALL ${net}`)}. Select the `
        + "check boxes for the settings listed in the next step."));
      steps.push(step("Enter the JS8Call preset values",
        settings + `<span>Finish with ${code("<<Write>> → YES")}. ${modLevelNote}</span>`));
      steps.push(step("Load and verify the preset",
        `Open ${code(`MENU → PRESET → JS8CALL ${net} → YES`)}. The preset must show `
        + `${code("In Use")}, and this page's header must report ${code("USB-D")}. If it reports `
        + "CW, RTTY, AM, FM or another mode, reload the preset."));
    } else {
      // No PRESET on this radio. Say so, rather than leaving the operator to
      // wonder where the one-touch restore went.
      steps.push(step("Enter the digital settings by hand",
        settings
        + `<span>This radio has no ${code("PRESET")} function, so there is no one-touch way `
        + "back to these values — note them down, or store the mode and filter in a memory "
        + `channel. ${modLevelNote}</span>`));
      steps.push(step("Verify the mode",
        `This page's header must report ${code("USB-D")}. If it reports CW, RTTY, AM, FM or `
        + "another mode, the radio is not in a data mode and the modem cannot decode."));
    }

    // The callsign and the grid used to be typed here. They are the station's,
    // not this page's, and SETUP is now the only place they can be edited -- so
    // instructing anyone to type them on the JS8Call page describes fields that
    // have been read-only outputs since the identity moved off the browser.
    steps.push(step("Complete the JS8Call-ICOM page setup",
      "Choose a JS8 dial frequency by tapping the TRX frequency, wait for the audio clock to "
      + `lock, and confirm ${code("Enable radio TX")}. The callsign and locator shown in `
      + `SETTINGS are the station's own: they are typed once in ${code("SETUP → Identity")} and `
      + "are read-only here."));

    // The audio level is measured now, not tuned by hand against the ALC needle.
    steps.push(step("Measure the TX audio level",
      `Leave ${code(`${modLevel}`)} at the ${code("25%")} above and run `
      + `${code("Automatic TX gain")} in SETTINGS: it keys one carrier and raises the audio `
      + "until the radio's ALC just acts, then stores the level below that. Set the band and "
      + "the RF power you want first — the result is filed under exactly that pair, and shared "
      + `with the WSPR beacon. ${code("CAL PLAN")} in the bar at the top measures a whole `
      + "band × power matrix in one run."));

    return steps;
  }

  // ---- the WSPR beacon procedure -------------------------------------------

  // Much shorter than the JS8 one on purpose: the beacon sets the mode itself
  // before every slot, so all the operator owns is the audio path and the power.
  function wsprSteps(model) {
    const net = model.net;
    const steps = [
      `<li>${code(`MENU → SET → Connectors → MOD Input → DATA MOD`)} to ${code(net)}.</li>`,
      `<li>${code(`MENU → SET → Connectors → MOD Input → ${net} MOD Level`)} to ${code("25%")}`
        + " as a starting point. Do not trim the audio by eye against the ALC meter — "
        + "<b>Automatic TX gain</b> in SETTINGS measures it, and <b>CAL PLAN</b> in the bar at "
        + "the top measures a whole band × power matrix.</li>",
      `<li>${code(`MENU → SET → Connectors → ${net} AF/IF Output → Output Select`)} to `
        + `${code("AF")}, and ${code("AF SQL")} to ${code("OFF (Open)")}.</li>`,
      `<li>Mode ${code("USB-D")} with filter ${code("FIL1")}. The beacon selects the mode, `
        + "not the filter.</li>",
      // Power is the one WSPR step that is genuinely per radio: the beacon caps at
      // 10 W, which is this radio's full output or a small fraction of it.
      `<li>RF power at or below <strong>10 W</strong>. `
        + (model.watts > 10
             ? `On a ${escapeHtml(model.label)} that is about `
               + `${Math.round(1000 / model.watts)} % of the power scale, so set it carefully.`
             : "That is full output on this radio.")
        + " The beacon refuses to key above 10 W, whatever the radio can do.</li>",
      "<li>Break-in off. WSPR keys through the network, not through VOX.</li>",
    ];
    return steps;
  }

  // ---- the guide for a radio behind local-trx -------------------------------

  // A pseudo-model, picked by SETUP's LOCAL-TRX checkbox on the LAN slot rather
  // than by the name the radio reports: local-trx can be told to call itself
  // "IC-7300", and the IC-7300 guide would then send the operator into network
  // menus a USB-only radio does not have. CAL PLAN works behind local-trx when
  // its CAT reads the radio's ALC and a TX level mixer is chosen; where it
  // cannot, the TX level is set by hand with TUNE -- tx-gain-cal.js's
  // LOCAL_TRX_REASON points here for exactly that.
  const LOCAL_TRX = Object.freeze({label: "LOCAL-TRX", localTrx: true, tested: true});

  function localTrxActive() {
    const gate = root.LanGate;
    return Boolean(gate && gate.localTrx && gate.localTrx());
  }

  function localTrxSteps(kind) {
    const tuneButton = kind === "wspr" ? "TX TUNE" : "TUNE";
    return [
      step("Set up local-trx itself",
        "Open local-trx's own setup page (port 8765 on the PC running it): Step 1 the radio's "
        + "USB sound card for receive and transmit, Step 2 CAT, Step 3 the serial PTT/key "
        + "adapter. Its Test PTT button must key the radio. Tick Enable, Save. On this "
        + `interface's SETUP the TRX stays ${code("ICOM-LAN")} with ${code("LOCAL-TRX")} `
        + "ticked."),
      step("Put the radio in a data mode",
        `Mode ${code("USB-D")} (or ${code("USB")} on a radio without a data mode), a filter `
        + "of about 3 kHz, speech compressor off, VOX off. The radio's data audio input must "
        + `be the one local-trx plays into — on an IC-7300 ${code("MENU → SET → Connectors → "
        + "MOD Input → DATA MOD")} set to ${code("USB")}.`),
      // Built by hand, not with step(): a list inside step()'s <p> is invalid
      // markup and the browser would split the paragraph around it.
      step("Let CAL PLAN set the TX level",
        "CAL PLAN (the TX gain calibration in SETTINGS) works behind local-trx when two things "
        + "are in place: CAT that reads the radio's ALC meter (a TS-480 through hamlib does; the "
        + "TrxNet CAT backend does not), and in local-trx's Step 1 a <b>TX level mixer</b> — the "
        + "sound card volume CAL PLAN sets the way it sets an Icom's MOD level. Turn the radio's "
        + "own data input level up far enough that this mixer at maximum drives the ALC; CAL PLAN "
        + "only ever turns it down. If CAL PLAN says local-trx did not answer the ALC meter, use "
        + "the next step instead."),
      "<li><strong>Or set the TX audio level by hand with TUNE</strong>"
        + "<p>Without the radio's ALC meter there is nothing for automatic TX gain to read, so "
        + "the level is set by watching the radio instead:</p>"
        + '<ol class="trx-help-tune">'
        + "<li>Choose the band and the RF power you will really use, into a dummy load or a "
        + "matched antenna. Switch the radio's meter to <b>ALC</b>.</li>"
        + `<li>In SETTINGS set ${code("TX audio gain")} low, ${code("0.15")}, and tick `
        + `${code("Enable radio TX")}.</li>`
        + `<li>Press ${code(tuneButton)}: the radio sends one steady tone.</li>`
        + `<li>Raise ${code("TX audio gain")} by ${code("0.05")} and press `
        + `${code(tuneButton)} again, until the ALC needle just starts to move. Then go back `
        + `down one step (${code("0.05")}). The power meter should now show about the RF `
        + "power you set.</li>"
        + `<li>ALC already moves at ${code("0.1")}: turn down the radio's USB/ACC MOD level `
        + "or the PC's playback volume for the radio's sound card. No power even at "
        + `${code("0.8")}: turn those up instead.</li>`
        + "</ol>"
        + "<p>One TX audio gain serves JS8 and WSPR. Repeat after a big change of power or "
        + "band.</p></li>",
    ];
  }

  // ---- the guide for a radio we do not have a row for ----------------------

  // Everything the five known radios agree on, plus the one case where the model
  // number is right and no menu path can be: a serial radio bridged onto the
  // network by wfview or RS-BA1, whose network settings are on the PC.
  function genericSteps() {
    return [
      step("Enable network control on the radio",
        `Find the radio's network or remote settings and set ${code("Network Control")} to `
        + `${code("ON")}. Keep the default control/serial/audio ports `
        + `${code("50001 / 50002 / 50003")} and configure a network user ID and password with `
        + "administrator access."),
      step("Route receive audio to the network",
        `Set the ${code("LAN AF/IF Output")} (or ${code("WLAN AF/IF Output")}) `
        + `${code("Output Select")} to ${code("AF")} and ${code("AF SQL")} to `
        + `${code("OFF (Open)")}.`),
      step("Send transmit audio over the network",
        `Set ${code("DATA MOD")} to ${code("LAN")} (or ${code("WLAN")}) and start with a MOD `
        + "level around 25 %."),
      step("Select a data mode",
        `Mode ${code("USB-D")}, filter ${code("FIL1")}, speech compressor off. This page's `
        + `header must report ${code("USB-D")}.`),
      step("If the radio is bridged, configure the server instead",
        "A radio without network control of its own can still appear here through a "
        + "wfview or RS-BA1 server. In that case the network settings, the user and the "
        + "password live on that server, not in the radio's menu — the radio only reports "
        + "its model."),
    ];
  }

  // ---- rendering -----------------------------------------------------------

  // The eyebrow used to say WLAN whatever radio was on screen -- the one word the
  // whole model table exists to get right, sitting above a body that correctly
  // said LAN for four of the five. It follows the model now, which means it has to
  // be repainted like everything else, and says neither when no model is chosen.
  const netWord = model => (!model ? "THE NETWORK" : model.localTrx ? "LOCAL-TRX" : model.net);

  const KINDS = {
    js8:  {eyebrow: model => `JS8CALL-ICOM OVER ${netWord(model)}`,
           warning: "The radio is not in a suitable data mode. Complete the setup below and load "
                  + "the <strong>JS8CALL</strong> preset; the JS8Call-ICOM header must show "
                  + "<strong>USB-D</strong>.",
           note: "<strong>Reminder:</strong> JS8Call-ICOM is a high-duty-cycle digital mode. Use "
               + "conservative RF power and verify antenna matching before transmitting.",
           steps: js8Steps},
    wspr: {eyebrow: model => `WSPR BEACON OVER ${netWord(model)}`,
           warning: "The radio is not in a data mode. The beacon sets <strong>USB-D</strong> "
                  + "itself before every slot, but the audio path below has to be set up by hand "
                  + "first.",
           note: "The transmitted power in the WSPR message follows the radio: turn the power knob "
               + "and the reported value follows it, to the nearest legal WSPR level.",
           steps: wsprSteps},
  };

  // userPicked latches once the operator chooses a radio in the switcher. Without
  // it a late /state or /setup-data.json answer would yank the guide out from under
  // someone who deliberately opened a different model -- which is the whole point
  // of the switcher existing.
  let state = {kind: "js8", reported: "", selected: null, doc: null, userPicked: false,
               localTrx: false};

  function switcher(detected, selected) {
    const buttons = Models.MODELS.map(model => {
      const isDetected = detected && detected.number === model.number;
      const isSelected = selected && selected.number === model.number;
      return `<button type="button" class="trx-help-model`
        + `${isDetected ? " trx-help-model-detected" : ""}" data-help-model="${model.number}"`
        + ` aria-pressed="${isSelected ? "true" : "false"}"`
        + `${isDetected ? ' title="Detected on the air"' : ""}>${escapeHtml(model.label)}</button>`;
    });
    if (state.localTrx || (selected && selected.localTrx)) {
      buttons.push(`<button type="button" class="trx-help-model`
        + `${state.localTrx ? " trx-help-model-detected" : ""}" data-help-model="local"`
        + ` aria-pressed="${selected && selected.localTrx ? "true" : "false"}">LOCAL-TRX</button>`);
    }
    // The generic guide stays reachable even when a model is detected: the radio may
    // be bridged, in which case none of the model menu paths apply.
    buttons.push(`<button type="button" class="trx-help-model" data-help-model="0"`
      + ` aria-pressed="${selected ? "false" : "true"}">Other Icom</button>`);
    return '<div class="trx-help-models">'
      + '<span class="trx-help-models-label">Radio</span>' + buttons.join("") + "</div>";
  }

  function detectedLine(detected, reported) {
    const name = String(reported || "").trim();
    if (state.localTrx) {
      return '<p class="trx-help-detected">Connected through <strong>local-trx</strong>'
        + (name ? ` (it reports itself as ${escapeHtml(name)})` : "")
        + " — the radio's own network menus do not apply.</p>";
    }
    if (detected) {
      return `<p class="trx-help-detected">Detected: <strong>${escapeHtml(name)}</strong> — `
        + `full output ${detected.watts} W, CI-V ${escapeHtml(detected.civAddr)}h.</p>`;
    }
    if (name) {
      return `<p class="trx-help-detected">Detected: <strong>${escapeHtml(name)}</strong> — no `
        + "specific guide for this model yet, showing the common Icom network procedure.</p>";
    }
    // Nothing connected and nothing remembered: name the slot, never a model.
    return '<p class="trx-help-detected">No radio has reported a model yet. Pick yours above, or '
      + "follow the common Icom network procedure below.</p>";
  }

  function body() {
    const kind = KINDS[state.kind] || KINDS.js8;
    const detected = Models.findModel(state.reported);
    const model = state.selected;
    const steps = !model ? genericSteps()
      : model.localTrx ? localTrxSteps(state.kind) : kind.steps(model);
    const untested = model && !model.tested
      ? '<p class="trx-help-untested">The IC-705 is the model this interface has been verified '
        + `against. The ${escapeHtml(model.label)} exposes the same Network Control and `
        + "network audio functions and these paths come from its own manual, but the "
        + "combination has not been confirmed on the air yet — treat the first transmission "
        + "as a test.</p>"
      : "";
    return switcher(detected, model)
      + detectedLine(detected, state.reported)
      + `<ol class="trx-setup-steps">${steps.join("")}</ol>`
      + untested
      + `<p class="trx-help-note">${kind.note}</p>`;
  }

  function title() {
    if (state.selected) return `${state.selected.label} setup`;
    const name = String(state.reported || "").trim();
    return name ? `${name} setup` : "Radio setup";
  }

  function repaint() {
    const doc = state.doc;
    if (!doc) return;
    const kind = KINDS[state.kind] || KINDS.js8;
    const content = doc.querySelector("#trxHelpDialog .trx-help-content");
    const heading = doc.getElementById("trxHelpTitle");
    const warning = doc.getElementById("trxHelpModeWarning");
    const eyebrow = doc.getElementById("trxHelpEyebrow");
    if (warning) warning.innerHTML = state.selected && state.selected.localTrx
      ? `The radio is not in a data mode. Set ${code("USB-D")} (or ${code("USB")}) on the radio.`
      : kind.warning;
    if (eyebrow) eyebrow.textContent = kind.eyebrow(state.selected);
    if (heading) heading.textContent = title();
    if (content) content.innerHTML = body();
  }

  function injectStyle(doc) {
    if (doc.getElementById("trxHelpStyle")) return;
    const style = doc.createElement("style");
    style.id = "trxHelpStyle";
    style.textContent = SWITCH_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  // Builds the dialog with the ids the pages already reference, so the existing
  // open/close, first-visit and mode-warning logic needs no changes.
  function mount(doc, options) {
    const settings = options || {};
    state.doc = doc;
    state.kind = KINDS[settings.kind] ? settings.kind : "js8";
    injectStyle(doc);
    if (doc.getElementById("trxHelpDialog")) { repaint(); return; }
    const dialog = doc.createElement("dialog");
    dialog.id = "trxHelpDialog";
    dialog.className = "trx-help-dialog";
    dialog.setAttribute("aria-labelledby", "trxHelpTitle");
    dialog.innerHTML = ""
      + '<form method="dialog" class="trx-help-card">'
      + "<header><div>"
      // Filled by repaint(), like the title beside it: the eyebrow names the
      // radio's own word for the audio path, so it cannot be baked in at mount.
      + '<small id="trxHelpEyebrow"></small>'
      + '<h2 id="trxHelpTitle"></h2></div>'
      + '<button class="trx-help-close" type="submit" value="close"'
      + ' aria-label="Close setup help" title="Close">×</button>'
      + "</header>"
      // Outside .trx-help-content on purpose: the pages cache #trxHelpModeWarning
      // once and toggle .hidden on it, so it must survive every repaint.
      + '<p id="trxHelpModeWarning" class="trx-help-warning" hidden></p>'
      + '<div class="trx-help-content"></div>'
      + "<footer><span>Source: Icom transceiver manuals and the JS8Call user guide</span>"
      + '<button class="trx-help-done" type="submit" value="close">CLOSE</button></footer>'
      + "</form>";
    (doc.body || doc.documentElement).appendChild(dialog);

    // Delegated, so the switcher survives every repaint -- rebuilding innerHTML
    // detaches the button that was clicked, which is exactly how per-button
    // listeners get silently lost.
    dialog.addEventListener("click", event => {
      const button = event.target.closest ? event.target.closest("[data-help-model]") : null;
      if (!button) return;
      event.preventDefault();
      selectModel(button.getAttribute("data-help-model"));
    });

    repaint();
  }

  // Called whenever /state reports a model, or the remembered one arrives from
  // /setup-data.json. Cheap to call on every poll: identical input is a no-op, so
  // it does not rebuild the dialog behind the operator's cursor.
  // Also re-reads LanGate's LOCAL-TRX flag, which arrives with /setup-data.json
  // and can lag the first model name.
  function setReportedModel(reported) {
    const next = String(reported == null ? "" : reported);
    const localTrx = localTrxActive();
    if (next === state.reported && localTrx === state.localTrx) return;
    state.reported = next;
    state.localTrx = localTrx;
    if (!state.userPicked) state.selected = localTrx ? LOCAL_TRX : Models.findModel(next);
    repaint();
  }

  // "0" (Other Icom) selects the generic guide on purpose -- a bridged radio
  // reports a real model number whose menu paths still do not apply.
  function selectModel(number) {
    state.userPicked = true;
    state.selected = number === "local" ? LOCAL_TRX
      : Models.MODELS.find(model => model.number === Number(number)) || null;
    repaint();
  }

  root.TrxHelp = {mount, setReportedModel, selectModel,
                  // exported for the smoke harnesses and for anything that wants to
                  // know which guide is on screen without reading the DOM
                  current: () => ({kind: state.kind, reported: state.reported,
                                   selected: state.selected ? state.selected.label : null})};

})(typeof window !== "undefined" ? window : this);
