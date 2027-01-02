// The setup spine: derived state first, rendering second.
//
// The whole point of the spine is that NOTHING about it is stored -- every step
// works out its own state from a fact the device already keeps. So the valuable
// test is not "does it draw" but "given this device, does it say the right thing
// about it", and that part runs in plain Node against the module's own exports.
//
// Three passes:
//   A  derivation, one scenario per row, no browser
//   B  source contract -- the page mounts it, the sections it links to exist,
//      and the firmware agrees with the browser about what "set up" means
//   C  the real setup.html in headless Chrome, to catch DOM mistakes and to
//      prove the spine survives a page whose other endpoints are missing
//
// Pass B matters more than it looks: radioSlotSetUp() in the sketch and
// slotSetUp() here decide the same question -- one routes the bare IP, the other
// draws the tick -- and if they ever disagree the operator gets a green step on
// a page they were redirected to for being incomplete.

const fs = require("fs"), http = require("http"), path = require("path"), {spawn} = require("child_process");

const ROOT = path.join(__dirname, "..");
const Spine = require(path.join(ROOT, "data", "setup-spine.js"));

let failures = [];
function check(name, ok) { if (!ok) failures.push(name); }

// ---------------------------------------------------------------- pass A ----
// A device is described the way /setup-data.json describes it.
function device(over) {
  return Object.assign({
    apMode: false, ssid: "Domov", dxccall: "", dxclocator: "",
    trx1enabled: true, trx1label: "TRX1", trx1transport: "lan",
    trx1lanip: "", trx1lanuser: "", trx1lanpass: "", trx1civaddr: "A4",
    trx1netid: "00", trx1model: "",
    trx2enabled: false, trx2transport: "trxnet", trx2netid: "00", trx2civaddr: "00", trx2model: "",
    trx3enabled: false, trx3transport: "trxnet", trx3netid: "00", trx3civaddr: "00", trx3model: ""
  }, over || {});
}
function derive(data, txgain) { return Spine.derive({data: data, txgain: txgain || null, browser: null}); }

// Fresh out of the box: LAN on TRX1 with nothing in it.
let m = derive(device());
check("fresh device: network done in station mode", m.network.done === true);
check("fresh device: identity not done", m.identity.done === false);
check("fresh device: no radio", m.radio === null);
check("fresh device: transmit possible (a LAN slot exists)", m.transmit.possible === true);
check("fresh device: transmit not done", m.transmit.done === false);

// AP mode is the one state where step 1 is not done.
check("AP mode: network not done", derive(device({apMode: true})).network.done === false);

// Credentials entered but the radio never answered: NOT done. This is the case
// the whole design turns on -- typing an address is not evidence.
m = derive(device({trx1lanip: "192.168.1.60", trx1lanuser: "op", trx1lanpass: "pw"}));
check("LAN configured but never logged in: radio not done", m.radio === null);

// The model is the proof, and it is what rememberRadioModel() persists.
m = derive(device({trx1lanip: "192.168.1.60", trx1lanuser: "op", trx1lanpass: "pw", trx1model: "IC-705"}));
check("LAN with a learned model: radio done", m.radio !== null && m.radio.model === "IC-705");

// CI-V and TrxNet cannot report a model, so a configured address is all there is.
check("CI-V station: radio done without a model",
  derive(device({trx1transport: "civ", trx1civaddr: "94"})).radio !== null);
check("CI-V station: transmit check not applicable",
  derive(device({trx1transport: "civ", trx1civaddr: "94"})).transmit.possible === false);
check("TrxNet slot with NET_ID 00 is not set up",
  derive(device({trx1transport: "trxnet", trx1netid: "00"})).radio === null);
check("TrxNet slot with a NET_ID is set up",
  derive(device({trx1transport: "trxnet", trx1netid: "0A"})).radio !== null);

// A disabled secondary slot must never satisfy the step.
check("disabled slot with a model does not count",
  derive(device({trx2enabled: false, trx2transport: "lan", trx2model: "IC-7610"})).radio === null);
check("enabled secondary LAN slot does count",
  derive(device({trx2enabled: true, trx2transport: "lan", trx2model: "IC-7610"})).radio !== null);

// Identity: both halves, and the locator has to be a real square.
check("callsign alone is not identity", derive(device({dxccall: "OK1HRA"})).identity.done === false);
check("bad locator is not identity",
  derive(device({dxccall: "OK1HRA", dxclocator: "ZZ99"})).identity.done === false);
check("callsign and locator complete identity",
  derive(device({dxccall: "OK1HRA", dxclocator: "JO70"})).identity.done === true);
check("six-character locator is accepted",
  derive(device({dxccall: "OK1HRA", dxclocator: "JO70ab"})).identity.done === true);
check("compound callsign is flagged",
  derive(device({dxccall: "OK1HRA/P", dxclocator: "JO70"})).identity.compound === true);

// Calibrations are counted out of the key, which is model|band|percent.
const cal = Spine.countCalibrations({entries: {
  "IC-705|40m|1": {}, "IC-705|40m|14": {}, "IC-705|20m|1": {}
}});
check("calibration count: entries", cal && cal.total === 3);
check("calibration count: distinct bands", cal && cal.bands === 2);
check("calibration count: distinct power settings", cal && cal.powers === 2);
check("no calibrations reads as none", Spine.countCalibrations({entries: {}}) === null);
check("an empty txgain document is not an error", Spine.countCalibrations({}) === null);

// ---------------------------------------------------------------- pass B ----
const html = fs.readFileSync(path.join(ROOT, "data", "setup.html"), "utf8");
const sketch = fs.readFileSync(path.join(ROOT, "wifilt.ino"), "utf8");

check("setup.html loads the spine", /src="\/setup-spine\.js/.test(html));
check("setup.html has a mount point", html.includes('id="setupSpineHost"'));
check("setup.html feeds the spine the data it already fetched", html.includes("window.setupSpine.setData(data)"));
for (const id of ["wifiSection", "dxcSection", "radioSection"]) {
  check("setup.html has #" + id + " for the spine to open", html.includes('id="' + id + '"'));
}
check("firmware routes the bare IP by whether a radio is set up",
  sketch.includes("if (APmode || !stationRadioSetUp()) { renderSetupPage(); return; }"));
check("firmware has the same LAN rule as the browser (model is the proof)",
  /case RADIO_LAN:\s*return radioSlots\[slot\]\.model\.length\(\) > 0;/.test(sketch));
check("firmware treats a configured CI-V address as set up",
  /case RADIO_CIV:\s*return radioSlots\[slot\]\.civAddr != 0x00;/.test(sketch));
check("firmware treats a configured NET_ID as set up",
  /case RADIO_TRXNET:\s*return radioSlots\[slot\]\.netId != 0x00;/.test(sketch));
check("stationRadioSetUp is declared before use", sketch.includes("bool stationRadioSetUp(void);"));
// The save gate on the device, which is the one that actually decides. TRX1 is
// always enabled and defaults to ICOM-LAN, so a blank slot MUST be savable --
// otherwise /setup/save answers 400 on every first run and takes the WiFi and
// the callsign down with a radio nobody has reached yet. Partly filled is a
// different thing and is still refused.
check("firmware saves a slot nobody has configured yet",
  /bool blank = \(nextSlots\[slot\]\.lanIp\.length\(\) == 0 \|\| nextSlots\[slot\]\.lanIp == "0\.0\.0\.0"\)/.test(sketch)
  && /if \(!blank && \(!parsedIp\.fromString/.test(sketch));
check("firmware still refuses a half-filled LAN slot",
  /setupCivAddrErr = "TRX" \+ String\(slot \+ 1\) \+ " LAN needs IP, username and password"/.test(sketch));
// During the handover the station is joined AND the hotspot is still up, so a
// panel that reads APmode alone tells an operator already on their own network
// that the device is in AP mode. True, and useless: what is outstanding is the
// restart, because TrxNet and the radio clients only start on a boot that finds
// APmode false.
check("firmware separates the handover from AP mode",
  /if \(APmode && WiFiStationReady\(\)\) \{\s*\n\s*j \+= "\\"state\\":\\"handoff\\"/.test(sketch));
check("the page says what is actually outstanding there",
  /d\.state === 'handoff'/.test(html) && /starts on the next restart/.test(html));
// It keys the sidetone on every first connect, and an operator who was just
// handed the address on screen did not ask to hear it.
check("CW IP announce is off until it is asked for",
  /bool cwIpOnConnect\s*= false;/.test(sketch));
check("firmware no longer refuses a TrxNet slot that has no peer yet",
  /if \(nextSlots\[slot\]\.netId != 0x00\s*\n\s*&& \(TRXNET_ID == 0x00 \|\| nextSlots\[slot\]\.netId == TRXNET_ID\)\)/.test(sketch));

// ---- the saved-configuration row agrees with the save handler ---------------
// setup.html's preset dropdown claims "saving this configuration would change
// nothing the firmware writes". That claim is only true while its comparison
// mirrors these four decisions in the save handler -- which fields each
// transport reads, and which blank values it skips. If one of these goes red,
// presetMatchFields()/PRESET_BLANK_KEEPS in setup.html has to follow it.
check("sketch: LAN credentials are written only for a LAN slot",
  /if \(nextSlots\[slot\]\.transport == RADIO_LAN\) \{\s*\n\s*nextSlots\[slot\]\.lanIp =/.test(sketch));
check("sketch: the CI-V address is written for LAN and CI-V slots",
  /if \(nextSlots\[slot\]\.transport == RADIO_LAN\s*\n\s*\|\| nextSlots\[slot\]\.transport == RADIO_CIV\) \{\s*\n\s*String civ = requestArg/.test(sketch));
check("sketch: the peer NET_ID is written only for a TrxNet slot",
  /if \(nextSlots\[slot\]\.transport == RADIO_TRXNET\) \{\s*\n\s*String netid = requestArg/.test(sketch));
// The two blanks the sketch skips, and the one field it writes blank and all.
check("sketch: a blank password keeps the stored one, a blank address is not parsed",
  /if \(password\.length\(\)\) nextSlots\[slot\]\.lanPass = password;/.test(sketch)
  && /if \(civ\.length\(\) && parseHexByteString/.test(sketch)
  && /if \(netid\.length\(\) && parseHexByteString/.test(sketch)
  && /nextSlots\[slot\]\.lanIp =\s*\n\s*trimMemoryValue/.test(sketch));
check("setup.html scopes its preset comparison by the same transports",
  /function presetMatchFields/.test(html)
  && /transport === 'lan'\s*\n?\s*\? \['lanip', 'lanuser', 'lanpass', 'localtrx', 'civaddr'\]/.test(html)
  && /transport === 'civ' \? \['civaddr'\]/.test(html)
  && /transport === 'trxnet' \? \['netid'\]/.test(html));
check("setup.html treats a blank the way the sketch does, field by field",
  /PRESET_BLANK_KEEPS = \{ lanpass: true, civaddr: true, netid: true \}/.test(html)
  && /PRESET_HEX_FIELDS = \{ civaddr: true, netid: true \}/.test(html));
// The dropdown must not be able to hold a stored answer: the moment it does, it
// can disagree with the fields it is describing.
check("setup.html works the selection out rather than storing it",
  /function presetMatchesForm/.test(html) && /function refreshPresetSelection/.test(html)
  && !/activePreset|presetActiveName/.test(html));

// ---- the header: which build, and which network -----------------------------
// SETUP names the build it is served from and the network the device is on.
// Both are read off /setup-data.json, so the wording lives in the sketch and the
// page only places it -- these checks are what keeps the two from drifting.
const caps = fs.readFileSync(path.join(ROOT, "platform_caps.h"), "utf8");
check("the build names its operating system, not just \"not the box\"",
  /_WIN32[\s\S]{0,80}"windows"/.test(caps) && /__APPLE__[\s\S]{0,80}"macos"/.test(caps)
  && /__linux__[\s\S]{0,80}"linux"/.test(caps));
// A platform nobody named must not be able to claim it is Linux.
check("an unnamed platform falls back rather than guessing", /#else\s*\n\s*#define CAP_PLATFORM_NAME "native"/.test(caps));
check("the ESP32 build still calls itself esp32", /#define CAP_PLATFORM_NAME "esp32"/.test(caps));
check("the page appends the platform to the product name, never rewriting it",
  /id="setupPlatformSuffix"/.test(html)
  && /suffix\.textContent = '-' \+ String\(data\.platform\)\.toUpperCase\(\)/.test(html));

// One segment, several states. The radio is the truth: WiFi.SSID() is the
// network actually joined, so the line cannot name one the device has dropped.
check("firmware reports the network from the radio, not from the profile",
  /apModeText = staSsid\.length\(\) > 0 \? \("AP " \+ staSsid\)/.test(sketch));
check("SoftAP is still announced as a mode", /apModeText = "AP mode ON";/.test(sketch));
check("a station that is not joined says so", /apModeText = "WiFi down";/.test(sketch));
// A hidden network answers WL_CONNECTED with an empty name.
check("a hidden network does not print a bare AP", /String\("AP \(hidden\)"\)/.test(sketch));
// No radio, no network to name -- and the SSID may contain a quote.
check("the desktop binary leaves the segment empty", /String apModeText;\s*\n\s*#if CAP_WIFI/.test(sketch));
check("the segment is escaped like every other string in the blob",
  /"apModeText\\":\\""; j \+= configJsonEscape\(apModeText\)/.test(sketch));
// Concatenation put an orphaned " | " at the head of the line whenever the
// first segment was empty, which is every load of the desktop binary.
check("the status line drops empty segments instead of gluing them on",
  /\]\.filter\(Boolean\)\.join\(' \| '\)/.test(html));

// ---- the banner, decision 8 ------------------------------------------------
// The transmit check cannot be done on SETUP -- no TX stack, no radio session --
// so the spine follows the operator to the page that can, rather than letting
// them lose the thread at the longest and most physical step.
const wsprHtml = fs.readFileSync(path.join(ROOT, "data", "wspr.html"), "utf8");
const dataHtml = fs.readFileSync(path.join(ROOT, "data", "data.html"), "utf8");
for (const [name, html] of [["wspr.html", wsprHtml], ["data.html", dataHtml]]) {
  check(name + " loads the spine", /src="\/setup-spine\.js/.test(html));
  check(name + " mounts the one-line banner", /SetupSpine\.createBanner/.test(html));
  check(name + " points the banner at its own calibration panel",
    /getElementById\("calField"\)/.test(html));
}
const spineSource = fs.readFileSync(path.join(ROOT, "data", "setup-spine.js"), "utf8");
check("the banner disappears when nothing is outstanding",
  /node\.hidden = true;[\s\S]{0,120}\}\)\.catch/.test(spineSource));
// A banner that can be silenced permanently stops meaning anything, and its
// state is derived, so it must come back by itself.
check("dismissing the banner is not remembered",
  /never stored/.test(spineSource) && !/localStorage/.test(spineSource));
check("an unset callsign is what the banner says first",
  /Step 2 of 6/.test(spineSource) && /no callsign yet/.test(spineSource));
check("the transmit check is offered, not demanded",
  /Step 5 of 6/.test(spineSource) && /never been run/.test(spineSource));

// ---------------------------------------------------------------- pass C ----
// Two devices, two page loads: one that has nothing and one that has everything.
const SCENARIOS = {
  fresh: {data: device({apMode: true}), txgain: {}},
  ready: {
    data: device({dxccall: "OK1HRA", dxclocator: "JO70", trx1lanip: "192.168.1.60",
      trx1lanuser: "op", trx1lanpass: "pw", trx1model: "IC-705"}),
    txgain: {entries: {"IC-705|40m|1": {}, "IC-705|20m|1": {}}}
  }
};

const DRIVER = `
<script>
(function () {
  function ready(fn) {
    if (document.readyState === "complete") fn();
    else window.addEventListener("load", fn);
  }
  ready(function () {
    // The spine renders from a fetch, so give it a tick to arrive -- and the
    // Audio step runs its own check (a fetch and a probe socket), so wait until
    // it no longer says "checking".
    var waited = 0;
    function settled() {
      var details = [].slice.call(document.querySelectorAll(".spine-detail"));
      return !details.some(function (d) { return /checking/.test(d.textContent); });
    }
    (function tick() {
      waited += 200;
      if (waited < 600 || (!settled() && waited < 5000)) { setTimeout(tick, 200); return; }
      var steps = [].slice.call(document.querySelectorAll(".spine-step"));
      var list = document.querySelector(".spine");
      fetch("/result", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          scenario: location.search.replace("?", ""),
          count: steps.length,
          states: steps.map(function (s) { return s.getAttribute("data-state"); }),
          details: steps.map(function (s) { return s.querySelector(".spine-detail").textContent; }),
          openBodies: steps.filter(function (s) { return !s.querySelector(".spine-body").hidden; }).length,
          listHidden: !list || list.hidden,
          listOffsetHeight: list ? list.offsetHeight : -1,
          headings: steps.map(function (s) { return s.querySelector(".spine-name").textContent; }),
          headsVisible: steps.filter(function (s) {
            return s.querySelector(".spine-head").offsetHeight > 0; }).length,
          summaryPresent: !!document.querySelector(".spine-summary"),
          // The fresh scenario describes a device whose blob names neither a
          // platform nor a network, which is what an old firmware and a failed
          // answer both look like. The header has to survive it.
          suffix: (document.getElementById("setupPlatformSuffix") || {}).textContent,
          meta: (document.getElementById("setupMeta") || {}).textContent,
          audioBody: steps[3] ? steps[3].querySelector(".spine-body").textContent : "",
          whatNext: (function () { var w = document.querySelector(".spine-whatnext");
            return w && !w.hidden ? w.textContent : null; })(),
          whatNextPaths: document.querySelectorAll(".spine-whatnext .spine-path").length,
          trouble: (document.querySelector(".spine-trouble") || {}).textContent || ""
        })
      });
    })();
  });
}());
</script>`;

// The radio step is the only one with real work in it, so it gets driven end to
// end: pick a model, read the steps it produced, sweep, take the address the
// sweep found, log in, and check that the credentials were saved and the link
// asked to reconnect. `noradio` is the same walk with nothing on the network,
// where the interesting output is the sentence the operator is given.
// The Audio step, failing both ways it fails in the field: the PC build could
// not open its audio port at all, or it did and a firewall drops it -- the page
// loads, radio control works, and only the audio is gone.
SCENARIOS.audiodown = {data: SCENARIOS.ready.data, txgain: SCENARIOS.ready.txgain,
  health: {listener: {ok: false, error: "Permission denied"}, platform: "linux"}};
SCENARIOS.firewall = {data: SCENARIOS.ready.data, txgain: SCENARIOS.ready.txgain,
  health: {platform: "linux"}, probeBlocked: true};

SCENARIOS.radio = {
  data: device({dxccall: "OK1HRA", dxclocator: "JO70"}),
  txgain: {}, scanFinds: ["192.168.1.60"], testState: "ok", testModel: "IC-705"
};
SCENARIOS.noradio = {
  data: device({dxccall: "OK1HRA", dxclocator: "JO70"}),
  txgain: {}, scanFinds: [], testState: "no_answer", testModel: ""
};

const DRIVER_RADIO = `
<script>
(function () {
  // A successful login turns the step green, which replaces the whole body --
  // so the verdict is gone within a frame or two of appearing. Polling for it
  // is a race; watching for it is not.
  var verdictSeen = "";
  new MutationObserver(function () {
    var host = document.getElementById("setupSpineHost");
    var text = host ? host.textContent : "";
    var match = text.match(/(Logged in[^.]*\\.|Radio refused[^.]*\\.|No answer[^.]*\\.)/);
    if (match) verdictSeen = match[1];
  }).observe(document.documentElement, {childList: true, subtree: true, characterData: true});

  function el(sel) { return document.querySelector(sel); }
  function waitFor(fn, ms) {
    return new Promise(function (resolve) {
      var started = Date.now();
      (function poll() {
        var value = fn();
        if (value) return resolve(value);
        if (Date.now() - started > (ms || 4000)) return resolve(null);
        setTimeout(poll, 60);
      }());
    });
  }
  function post(payload) {
    return fetch("/result", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload)});
  }
  window.addEventListener("load", function () {
    var out = {scenario: location.search.replace("?", "")};
    waitFor(function () { return el(".spine-models button[data-model]"); }).then(function () {
      var buttons = [].slice.call(document.querySelectorAll(".spine-models button[data-model]"));
      out.modelButtons = buttons.length;
      out.hasUnknownOption = buttons.some(function (b) { return b.dataset.model === "0"; });

      function pick(number) {
        var b = buttons.filter(function (x) { return x.dataset.model === String(number); })[0];
        if (b) b.click();
        return el(".spine-steps") ? el(".spine-steps").textContent : "";
      }
      out.wirelessSteps = pick(705);
      out.wiredSteps = pick(7610);
      out.pressedAfterPick = (function () {
        var b = buttons.filter(function (x) { return x.dataset.model === "7610"; })[0];
        return b ? b.getAttribute("aria-pressed") : "";
      }());
      pick(705);

      out.hasCredentialFields = document.querySelectorAll(".spine-fields input").length === 3;

      el(".spine-row .spine-act").click();            // FIND RADIO
      return waitFor(function () {
        var note = el(".spine-row .spine-note");
        var hit = el(".spine-hit");
        return (hit || (note && note.textContent.indexOf("UDP 50001") >= 0)) ? {hit: hit, note: note} : null;
      }, 6000);
    }).then(function (found) {
      var note = el(".spine-row .spine-note");
      out.scanNote = note ? note.textContent : "";
      var hit = el(".spine-hit");
      out.scanHits = document.querySelectorAll(".spine-hit").length;
      var inputs = document.querySelectorAll(".spine-fields input");
      if (hit) hit.click();
      out.ipAfterHit = inputs[2] ? inputs[2].value : "";
      inputs[0].value = "operator";
      inputs[1].value = "secret123";
      var verify = document.querySelectorAll(".spine-row .spine-act")[1];
      verify.click();
      return waitFor(function () { return verdictSeen || null; }, 6000);
    }).then(function (verdict) {
      out.verdict = verdict || "";
      return waitFor(function () {
        var step = document.querySelectorAll(".spine-step")[2];
        return step && step.getAttribute("data-state") === "done" ? "done" : null;
      }, 4000);
    }).then(function (state) {
      out.radioState = state || (document.querySelectorAll(".spine-step")[2] || {}).getAttribute
        ? document.querySelectorAll(".spine-step")[2].getAttribute("data-state") : "";
      post(out);
    });
  });
}());
</script>`;

// The first run, end to end, on the device an operator actually has in front of
// them: AP mode, nothing configured, TRX1 defaulting to ICOM-LAN with three
// empty fields. This is the walk that used to dead-end -- the WiFi and identity
// panels were somewhere else on the page, and the one button that gets a device
// out of AP mode returned silently because the radio config was incomplete,
// which in AP mode it MUST be.
SCENARIOS.firstrun = {data: device({apMode: true}), txgain: {}};

// The header, in a browser, on the real page. Two loads are enough to cover it:
// this one is a station on a named network on the desktop binary's Linux build,
// and `fresh` above is a device whose blob names neither platform nor network --
// which is exactly the shape a failed or old firmware answer has, and the shape
// that used to start the status line with an orphaned separator.
SCENARIOS.header = {
  data: device({apMode: false, platform: "linux", apModeText: "AP Muj Domov",
    mac: "24:6F:28:AA:BB:CC", fwRev: 20260817, hwRev: 3}),
  txgain: {}
};

// Pending changes. The page's own claim about which of its settings are not on
// the interface yet, driven the way an operator drives it: type, undo, switch a
// transport, save quietly. The seam is window.setupChanges.state(), which
// returns the same count the button and the bar are drawn from -- a test that
// read the DOM text instead could pass while the two disagreed.
SCENARIOS.pending = {
  data: device({dxccall: "OK1HRA", dxclocator: "JO70", dxchost: "ve7cc.net", dxcport: "7300",
    trx1lanip: "192.168.1.60", trx1lanuser: "op", trx1lanpass: "pw", trx1model: "IC-705"}),
  txgain: {}
};

const DRIVER_PENDING = `
<script>
(function () {
  function waitFor(fn, ms) {
    return new Promise(function (resolve) {
      var started = Date.now();
      (function poll() {
        var value = fn();
        if (value) return resolve(value);
        if (Date.now() - started > (ms || 5000)) return resolve(null);
        setTimeout(poll, 60);
      }());
    });
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function q(name) { return document.querySelector('[name="' + name + '"]'); }
  function set(name, value) {
    var f = q(name);
    if (!f) return;
    f.value = value;
    f.dispatchEvent(new Event("input", {bubbles: true}));
    f.dispatchEvent(new Event("change", {bubbles: true}));
  }
  function count() { return window.setupChanges.state().count; }
  function names() { return window.setupChanges.state().names; }
  function chipOwners() {
    return [].slice.call(document.querySelectorAll(".setup-pending-chip"))
      .map(function (c) { return c.getAttribute("data-for"); }).sort();
  }
  function chipFor(id) { return document.querySelector('.setup-pending-chip[data-for="' + id + '"]'); }

  var out = {};
  window.addEventListener("load", function () {
    waitFor(function () { return window.setupChanges && chipFor("dxcSection"); }, 8000)
      // The chips are placed the moment the fields are filled, and the spine
      // adopts its two sections a beat later -- so the one on WiFi lands in the
      // summary first and is carried to the step head by the next pass. Waiting
      // for that is the test; it is the mechanism that keeps the chip visible
      // through every later move the spine makes.
      .then(function () {
        return waitFor(function () {
          var w = chipFor("wifiSection");
          return w && w.parentNode && w.parentNode.classList.contains("spine-head");
        }, 4000);
      })
      .then(function () {
        // At rest the page must claim nothing: the fields hold what the device
        // answered with, so a count here would be the tracker inventing work.
        out.restCount = count();
        out.chipOwners = chipOwners();
        out.restChipText = chipFor("dxcSection").textContent;
        out.restChipPending = chipFor("dxcSection").classList.contains("is-pending");
        // Sections outside the form must not be claimed by it.
        out.txGainChip = !!chipFor("txGainSection");
        out.unattendedChip = !!chipFor("unattendedSection");
        // Steps 1 and 2 adopt WiFi and Identity and hide their summaries; the
        // chip has to be somewhere an operator can still see it.
        var wifi = chipFor("wifiSection");
        out.wifiChipOnSpineHead = !!(wifi && wifi.parentNode
          && wifi.parentNode.classList.contains("spine-head"));

        set("dxchost", "cluster.example.net");
        return wait(120);
      })
      .then(function () {
        out.afterEditCount = count();
        out.afterEditNames = names();
        out.fieldMarked = q("dxchost").classList.contains("setup-pending-field");
        out.sectionChip = chipFor("dxcSection").textContent;
        out.buttonPending = document.querySelector('.actions button[type="submit"]')
          .classList.contains("is-pending");
        // The button is far below the fold on this page, so the bar is the only
        // thing carrying the state at the top of it.
        window.scrollTo(0, 0);
        return wait(400);
      })
      .then(function () {
        var bar = document.querySelector(".setup-pending-bar");
        out.barShownAtTop = !!bar && !bar.hidden;
        out.barText = bar ? bar.textContent : "";
        // The other half: at the button there is nothing to announce, and a bar
        // left sitting over it would hide the thing it points at.
        document.querySelector('.actions button[type="submit"]')
          .scrollIntoView({block: "center"});
        return wait(500);
      })
      .then(function () {
        out.barHiddenAtButton = document.querySelector(".setup-pending-bar").hidden;
        window.scrollTo(0, 0);
        // Undo. A tracker that only latched "was touched" would stay lit here.
        set("dxchost", "ve7cc.net");
        return wait(300);
      })
      .then(function () {
        out.afterUndoCount = count();
        out.barAfterUndo = !document.querySelector(".setup-pending-bar").hidden;
        // Switching TRX1 off ICOM-LAN disables its three LAN fields, which drops
        // them from the submission. That is one change -- the select that did it
        // -- not four.
        set("trx1transport", "civ");
        return wait(200);
      })
      .then(function () {
        // Typing into a field that no longer gets sent must not be reported as
        // work waiting to be sent.
        var ip = q("trx1lanip");
        out.lanIpDisabled = !!ip && ip.disabled;
        if (ip) ip.value = "10.0.0.9";
        return wait(700);
      })
      .then(function () {
        out.afterTransportCount = count();
        out.afterTransportNames = names();
        // A quiet save stores the values but does not restart, so the interface
        // is still running without them and the page must keep saying so.
        return window.setupSaveQuiet ? window.setupSaveQuiet().catch(function () {}) : null;
      })
      .then(function () { return wait(300); })
      .then(function () {
        out.afterQuietSaveCount = count();
        out.quietSaves = 1;
        // A deliberate departure stands the warning down; nothing else does.
        window.setupChanges.leaving();
        return wait(120);
      })
      .then(function () {
        out.barAfterLeaving = !document.querySelector(".setup-pending-bar").hidden;
        out.scenario = location.search.replace("?", "");
        return fetch("/result", {method: "POST", headers: {"Content-Type": "application/json"},
          body: JSON.stringify(out)});
      });
  });
}());
</script>`;

// The saved-configuration row. What is being proved is that the dropdown is a
// READ-OUT worked out from the fields -- it has no stored "active preset" to
// consult -- and that it says the honest thing, which is "saving this preset
// would change nothing the firmware writes". So the interesting cases are the
// ones where a literal string comparison would get it wrong: a lower-case CI-V
// address against the upper-case one the sketch hands back, a blank password
// that means "keep the stored one", a TrxNet slot still carrying the IP
// somebody typed two radios ago, and a label the firmware adopted by itself.
SCENARIOS.presets = {
  data: device({
    dxccall: "OK1HRA", dxclocator: "JO70",
    // The label is the model the radio reported, which is NOT what the preset
    // below was saved with -- exactly the case that must still match.
    trx1label: "IC-705", trx1transport: "lan", trx1lanip: "192.168.1.60",
    trx1lanuser: "op", trx1lanpass: "pw", trx1civaddr: "A4", trx1model: "IC-705",
    trx2enabled: true, trx2label: "PA", trx2transport: "trxnet", trx2netid: "0A",
    // Left over from when this slot was on LAN. The sketch does not write it for
    // a TrxNet slot, so it cannot make the radio differ from the preset.
    trx2lanip: "192.168.1.99", trx2lanuser: "old", trx2lanpass: "old",
    trx3enabled: true, trx3transport: "civ", trx3civaddr: "5C"
  }),
  txgain: {},
  presets: {
    trx1: [
      // Matches: the label differs, the address is lower case, and the password
      // is blank -- which the sketch reads as "keep the stored secret".
      {name: "doma", label: "TRX1", transport: "lan", lanip: "192.168.1.60",
       lanuser: "op", lanpass: "", civaddr: "a4", netid: "00", localtrx: false,
       cwIpOnConnect: false},
      // Same radio, different password. A password that is actually there is
      // compared, so this one must not match.
      {name: "chata", label: "TRX1", transport: "lan", lanip: "192.168.1.70",
       lanuser: "op", lanpass: "jine", civaddr: "A4", netid: "00", localtrx: false,
       cwIpOnConnect: false},
      // A different transport is a different radio.
      {name: "kabel", label: "TRX1", transport: "civ", civaddr: "A4", netid: "00",
       lanip: "192.168.1.60", lanuser: "op", lanpass: "pw", localtrx: false,
       cwIpOnConnect: false}
    ],
    trx2: [
      // Only netid is read for a TrxNet slot, so the stale LAN fields and the
      // label must not stop this matching.
      {name: "pa", label: "jinak", transport: "trxnet", netid: "0a",
       lanip: "10.9.9.9", lanuser: "x", lanpass: "y", localtrx: true, civaddr: "00"}
    ],
    trx3: [
      {name: "prvni", label: "A", transport: "civ", civaddr: "5C", netid: "00"},
      {name: "druhy", label: "B", transport: "civ", civaddr: "5c", netid: "00"}
    ]
  }
};

const DRIVER_PRESETS = `
<script>
(function () {
  function q(name) { return document.querySelector('[name="' + name + '"]'); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // One pass of the derivation is 500 ms, so every step waits past one.
  var STEP = 700;
  window.addEventListener("load", function () {
    // The row is built by applySetupData(), which runs off a fetch -- so the
    // seam does not exist yet at load, only after the document has landed.
    var P = null;
    var out = {scenario: location.search.replace("?", "")};
    wait(STEP)
      .then(function () {
        P = window.setupPresets;
        if (!P) {
          out.missing = true;
          throw new Error("no seam");
        }
        out.trx1 = P.state("trx1");
        out.trx2 = P.state("trx2");
        out.trx3 = P.state("trx3");
        // The comparison itself, put in front of the cases directly rather than
        // arranged by clicking the page into each one.
        out.lanFields = P.matchFields("trx1", "lan");
        out.civFields = P.matchFields("trx1", "civ");
        out.trxnetFields = P.matchFields("trx1", "trxnet");
        out.secondaryLanFields = P.matchFields("trx2", "lan");
        out.hexLooseCase = P.valuesMatch("civaddr", "a4", "A4");
        out.hexShortForm = P.valuesMatch("netid", "a", "0A");
        out.hexDiffers = P.valuesMatch("civaddr", "A4", "94");
        out.blankPassKeeps = P.valuesMatch("lanpass", "", "secret");
        out.blankCivKeeps = P.valuesMatch("civaddr", "", "A4");
        out.blankUserIsStrict = P.valuesMatch("lanuser", "", "op");
        out.blankIpIsStrict = P.valuesMatch("lanip", "", "192.168.1.60");
        out.boolCompared = P.valuesMatch("localtrx", false, true);
        // Editing an address is a different radio, and the row has to say so.
        q("trx1lanip").value = "192.168.1.61";
        return wait(STEP);
      })
      .then(function () {
        out.afterEdit = P.state("trx1");
        q("trx1lanip").value = "192.168.1.60";
        return wait(STEP);
      })
      .then(function () {
        out.afterRestore = P.state("trx1");
        // The name field is an input, not a second read-out: a name being typed
        // for a NEW configuration must survive every pass.
        var nameInput = document.querySelector('[data-preset-name="trx1"]');
        nameInput.value = "portable";
        return wait(STEP);
      })
      .then(function () {
        out.typedNameSurvives = document.querySelector('[data-preset-name="trx1"]').value;
        // Choosing a configuration fills the form, and the row stays on the one
        // chosen rather than sliding to another that would also match.
        var select = document.querySelector('[data-preset-select="trx1"]');
        select.value = "chata";
        select.dispatchEvent(new Event("change", {bubbles: true}));
        return wait(STEP);
      })
      .then(function () {
        out.afterPick = P.state("trx1");
        out.afterPickIp = q("trx1lanip").value;
        out.afterPickPass = q("trx1lanpass").value;
      })
      .catch(function (e) { out.error = String(e && e.message || e); })
      .then(function () {
        return fetch("/result", {method: "POST", headers: {"Content-Type": "application/json"},
          body: JSON.stringify(out)});
      });
  });
}());
</script>`;

const DRIVER_HEADER = `
<script>
(function () {
  window.addEventListener("load", function () {
    setTimeout(function () {
      var h1 = document.querySelector(".setup-head h1");
      var suffix = document.getElementById("setupPlatformSuffix");
      var meta = document.getElementById("setupMeta");
      // firstChild, not textContent: the tagline lives inside the same h1, and
      // the point is that the WORD is untouched and only the suffix grew.
      fetch("/result", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          scenario: location.search.replace("?", ""),
          product: h1 ? h1.firstChild.nodeValue : "",
          suffix: suffix ? suffix.textContent : null,
          suffixColor: suffix ? getComputedStyle(suffix).color : "",
          taglineColor: h1 ? getComputedStyle(h1.querySelector(".setup-tagline")).color : "",
          meta: meta ? meta.textContent : ""
        })
      });
    }, 600);
  });
}());
</script>`;

const DRIVER_FIRSTRUN = `
<script>
(function () {
  function waitFor(fn, ms) {
    return new Promise(function (resolve) {
      var started = Date.now();
      (function poll() {
        var value = fn();
        if (value) return resolve(value);
        if (Date.now() - started > (ms || 5000)) return resolve(null);
        setTimeout(poll, 60);
      }());
    });
  }
  function type(sel, value) {
    var f = document.querySelector(sel);
    if (!f) return false;
    f.value = value;
    f.dispatchEvent(new Event("input", {bubbles: true}));
    f.dispatchEvent(new Event("change", {bubbles: true}));
    return true;
  }
  function post(payload) {
    return fetch("/result", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload)});
  }
  window.addEventListener("load", function () {
    var out = {scenario: "firstrun"};
    var steps = [];
    waitFor(function () {
      steps = [].slice.call(document.querySelectorAll(".spine-step"));
      return steps.length === 6 && steps[0].querySelector("#wifiSection") ? true : null;
    }).then(function (ok) {
      out.adopted = !!ok;
      out.wifiInStep1 = !!steps[0].querySelector("#wifiSection");
      out.identityInStep2 = !!steps[1].querySelector("#identitySection");
      out.identityStillInForm = !!document.querySelector('#identityCall[form="setup-form"]');
      var title = document.querySelector("#wifiSection > .setup-section-title");
      out.innerAccordionGone = title ? getComputedStyle(title).display === "none" : false;
      out.step1Button = (steps[0].querySelector(".spine-next .spine-act") || {}).textContent || "";
      out.step2Button = (steps[1].querySelector(".spine-next .spine-act") || {}).textContent || "";

      out.typed = type('[name="ssid"]', "Domov") && type('[name="pswd"]', "tajneheslo")
        && type("#identityCall", "OK1HRA") && type("#identityLocator", "JO70FD");

      // Step 2's own button, not the one at the bottom of the page.
      steps[1].querySelector(".spine-next .spine-act").click();
      return waitFor(function () {
        return steps[1].getAttribute("data-state") === "done" ? true : null;
      }, 6000);
    }).then(function (saved) {
      out.identitySaved = !!saved;
      out.identityDetail = steps[1].querySelector(".spine-detail").textContent;
      // Saving step 2 has to hand the operator to step 3, not leave them looking
      // at a green tick with no next move.
      out.step3Opened = !steps[2].querySelector(".spine-body").hidden;

      // A step opened by hand must survive the render that follows every poll.
      steps[5].querySelector(".spine-head").click();
      if (window.setupSpine && window.setupSpine.render) window.setupSpine.render();
      out.handOpenSurvivesRender = !steps[5].querySelector(".spine-body").hidden;

      // The regression this whole scenario exists for: on a device with no radio
      // configured, Save & Restart used to return without a trace.
      var save = document.querySelector('.actions button[type="submit"]');
      out.saveButtonFound = !!save;
      if (save) save.click();
      return waitFor(function () {
        var shell = document.querySelector("main.setup-shell");
        return shell && shell.style.display === "none" ? true : null;
      }, 6000);
    }).then(function (acted) {
      out.saveActed = !!acted;
      // Wait for the device end to confirm it was asked to join. Watching the
      // page text instead would post the result with /setup/wifi-try still in
      // flight, and a killed browser makes that look like it never happened.
      var seen = false;
      return waitFor(function () {
        if (!seen) {
          seen = true;
          fetch("/probe.json", {cache: "no-store"}).then(function (r) { return r.json(); })
            .then(function (p) { out.probe = p; seen = false; })
            .catch(function () { seen = false; });
        }
        return out.probe && out.probe.wifiTries >= 1 ? true : null;
      }, 8000);
    }).then(function (handover) {
      out.handoverStarted = !!handover;
      post(out);
    });
  });
}());
</script>`;

const results = {};
let chrome = null, finished = false, timer = null;

function report() {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  if (chrome) chrome.kill("SIGTERM");
  server.close();

  const fresh = results.fresh, ready = results.ready;
  check("fresh: six steps rendered", fresh && fresh.count === 6);
  check("fresh: network step is the outstanding one", fresh && fresh.states[0] === "todo");
  check("fresh: identity outstanding", fresh && fresh.states[1] === "todo");
  // Not "todo": the radio cannot be reached from AP mode, and saying so beats
  // an amber step the operator cannot act on yet.
  check("fresh: radio step is blocked, not outstanding", fresh && fresh.states[2] === "blocked");
  // Amber on a step nobody can act on yet is the thing this page exists to stop.
  check("fresh: audio waits for the network", fresh && fresh.states[3] === "blocked"
    && /network/.test(fresh.details[3]));
  check("fresh: transmit check is blocked while there is no radio", fresh && fresh.states[4] === "blocked");
  check("fresh: exactly one step opened by itself", fresh && fresh.openBodies === 1);
  // The five headings are the page's structure and they stay. This used to fold
  // into one summary line as soon as the core three were done, which threw the
  // structure away exactly when an operator coming back to change one thing
  // needed to see WHICH one. Measured, not inferred: an explicit display beats
  // the hidden attribute, so the flag alone would not have caught the old bar
  // showing through.
  check("fresh: all six headings are visible", fresh && fresh.headsVisible === 6);
  check("ready: all six headings are still visible", ready && ready.headsVisible === 6);
  check("ready: the finished list is not folded away", ready && !ready.listHidden && ready.listOffsetHeight > 0);
  check("the one-line summary is gone entirely",
    fresh && ready && !fresh.summaryPresent && !ready.summaryPresent);
  check("ready: the headings name WiFi, identity and radio",
    ready && /network/i.test(ready.headings[0]) && /identity/i.test(ready.headings[1])
    && /radio/i.test(ready.headings[2]));

  check("ready: network done", ready && ready.states[0] === "done");
  check("ready: identity done", ready && ready.states[1] === "done");
  check("ready: radio done", ready && ready.states[2] === "done");
  check("ready: audio done (listener up, probe answered)", ready && ready.states[3] === "done");
  check("ready: audio detail names the port", ready && /^port \d+/.test(ready.details[3]));
  check("ready: transmit done", ready && ready.states[4] === "done");
  check("ready: radio detail names the model", ready && /IC-705/.test(ready.details[2]));
  check("ready: transmit detail counts bands", ready && /2 bands/.test(ready.details[4]));

  // What next: shown once the station can hear, never before; the trouble list
  // is always there.
  check("fresh: no 'what next' before the station can hear", fresh && fresh.whatNext === null);
  check("ready: 'what next' offers listen, transmit and log", ready && ready.whatNextPaths === 3
    && /Listen/.test(ready.whatNext) && /Transmit/.test(ready.whatNext) && /Log it/.test(ready.whatNext));
  check("ready: the transmit path names the TX switch until it is on",
    ready && /Enable radio TX/.test(ready.whatNext));
  check("the trouble list is there on every page state", fresh && ready
    && /No audio/.test(fresh.trouble) && /MOD Input/.test(ready.trouble) && /setcap/.test(ready.trouble));

  const audiodown = results.audiodown, firewall = results.firewall;
  check("audiodown: the audio step is the outstanding one", audiodown && audiodown.states[3] === "todo");
  check("audiodown: it says the server is not running", audiodown
    && /not running/.test(audiodown.details[3]) && /Permission denied/.test(audiodown.audioBody));
  check("audiodown: it gives the command", audiodown && /setcap cap_net_bind_service[,\w]*/.test(audiodown.audioBody)
    && /--audio-port/.test(audiodown.audioBody));
  check("audiodown: no 'what next' while the audio is down", audiodown && audiodown.whatNext === null);
  check("audiodown: it is the step that opened", audiodown && audiodown.openBodies === 1
    && audiodown.audioBody.length > 0);
  check("firewall: listener fine, browser cut off", firewall && firewall.states[3] === "todo"
    && /cannot reach port/.test(firewall.details[3]));
  check("firewall: it names the firewall and the ufw rule", firewall
    && /firewall/.test(firewall.audioBody) && /ufw allow \d+\/tcp/.test(firewall.audioBody));
  check("ready: the radio heading carries the model", ready && /IC-705/.test(ready.details[2]));

  const radio = results.radio, noradio = results.noradio;
  check("radio: every known model plus an escape is offered",
    radio && radio.modelButtons >= 6 && radio.hasUnknownOption === true);
  check("radio: the IC-705 gets the wireless procedure",
    radio && /WLAN Set/.test(radio.wirelessSteps) && /Station/.test(radio.wirelessSteps));
  check("radio: an Ethernet model gets a cable, not a WLAN menu",
    radio && /Ethernet cable/.test(radio.wiredSteps) && !/WLAN Set/.test(radio.wiredSteps));
  check("radio: the chosen model is marked", radio && radio.pressedAfterPick === "true");
  // The credentials are invented at the radio, so they are asked for in the same
  // block as the instruction to invent them.
  check("radio: user, password and address sit with the steps",
    radio && radio.hasCredentialFields === true);
  check("radio: the sweep offers what it found", radio && radio.scanHits === 1);
  check("radio: taking a result fills the address", radio && radio.ipAfterHit === "192.168.1.60");
  check("radio: the login verdict names the model", radio && /IC-705/.test(radio.verdict));
  check("radio: the test used the model's own CI-V address",
    /"civaddr":"A4"/.test(probe.testBody) && /"ip":"192\.168\.1\.60"/.test(probe.testBody));
  // handleSet() discards a post without ssid+pswd, so a partial save is not a
  // thing -- proving the whole form went is proving the save can work at all.
  check("radio: the whole form was saved, without a restart",
    probe.saves.some(b => /ssid=/.test(b) && /pswd=/.test(b)
      && /trx1lanuser=operator/.test(b) && /noRestart=1/.test(b)));
  check("radio: the running link was asked to reconnect instead of rebooting", probe.reconnects === 1);
  check("radio: the step turns green once the radio has answered", radio && radio.radioState === "done");

  check("no radio found: the advice names the subnet that was swept",
    noradio && /192\.168\.1\.0\/24/.test(noradio.scanNote));
  check("no radio found: the advice names the two usual causes",
    noradio && /Network Control/.test(noradio.scanNote) && /different network/.test(noradio.scanNote));
  check("no radio found: the advice says where this interface is",
    noradio && /Domov/.test(noradio.scanNote));
  check("no radio found: the step does not turn green", noradio && noradio.radioState !== "done");

  // ---- the header -----------------------------------------------------------
  const header = results.header;
  check("header: the product name carries the build it runs on",
    header && header.product === "WIFILT" && header.suffix === "-LINUX");
  check("header: the platform is quieter than the product",
    header && header.suffixColor === header.taglineColor && header.suffixColor !== "");
  check("header: the status line leads with the network the radio is on",
    header && /^AP Muj Domov \| MAC 24:6F:28:AA:BB:CC \| FW 20260817 \| HW 3$/.test(header.meta));
  // A blob that names no platform must leave the word alone rather than guess.
  check("header: an unnamed platform leaves the product name bare",
    fresh && (fresh.suffix === "" || fresh.suffix == null));
  // The bug this filter exists for: an empty first segment used to start the
  // line with " | ", which is every load of the desktop binary.
  check("header: an empty network segment does not orphan a separator",
    fresh && /^MAC /.test(fresh.meta));

  // ---- the first run --------------------------------------------------------
  const first = results.firstrun;
  check("first run: the WiFi panel is inside step 1, not somewhere below it",
    first && first.wifiInStep1 === true);
  check("first run: the identity panel is inside step 2", first && first.identityInStep2 === true);
  // Moving a section out of <form> silently drops its fields from the POST, so
  // this is the check that stands between "looks saved" and "was saved".
  check("first run: moved fields are re-attached to the form",
    first && first.identityStillInForm === true);
  check("first run: the step does not wrap a second accordion round the panel",
    first && first.innerAccordionGone === true);
  check("first run: step 1 offers the handover, not a bare save",
    first && /JOIN THE NETWORK/.test(first.step1Button));
  check("first run: step 2 offers a way on", first && /CONTINUE/.test(first.step2Button));
  check("first run: typing into the adopted panels worked", first && first.typed === true);
  check("first run: step 2's own button saves the callsign to the device",
    first && first.identitySaved === true);
  check("first run: the tick names what the device stored",
    first && /OK1HRA/.test(first.identityDetail) && /JO70FD/.test(first.identityDetail));
  check("first run: saving step 2 opens step 3", first && first.step3Opened === true);
  check("first run: a step opened by hand survives the next render",
    first && first.handOpenSurvivesRender === true);
  // The regression. TRX1 is always active and defaults to ICOM-LAN with three
  // empty fields, so the radio check fails on every first run -- and in AP mode
  // it cannot pass, because the radio is not on a network the interface has not
  // joined yet. Save & Restart used to return silently there.
  check("first run: Save & Restart acts on a device with no radio configured",
    first && first.saveButtonFound === true && first.saveActed === true);
  check("first run: it saved the WiFi it was given",
    probe.saves.some(b => /ssid=Domov/.test(b) && /dxccall=OK1HRA/.test(b)));
  check("first run: AP mode hands over instead of rebooting into nowhere",
    first && first.handoverStarted === true && probe.wifiTries === 1 && probe.restarts === 0);

  // ---- pending changes ----
  const pend = results.pending || {};
  check("pending: a freshly loaded page claims no changes",
    pend.restCount === 0 && pend.restChipPending === false
    && /Save & Restart/.test(pend.restChipText || ""));
  // Derived from which fields the form submits, not from a list of section ids:
  // TX audio gain posts to its own endpoint and Unattended is running state, so
  // neither may be claimed by the button at the bottom of the form.
  check("pending: the chip marks exactly the sections the form submits",
    JSON.stringify(pend.chipOwners) === JSON.stringify(
      ["dxcSection", "identitySection", "logSettingsSection",
       "radioSection", "rkeySection", "trxnetSection", "wifiSection"])
    && pend.txGainChip === false && pend.unattendedChip === false);
  // Adoption into a spine step hides the section's own summary, which used to be
  // the only place a chip could live.
  check("pending: an adopted section's chip moves to the step head",
    pend.wifiChipOnSpineHead === true);
  check("pending: an edit marks the field, the section and the button",
    pend.afterEditCount === 1 && JSON.stringify(pend.afterEditNames) === '["dxchost"]'
    && pend.fieldMarked === true && /1 pending/.test(pend.sectionChip || "")
    && pend.buttonPending === true);
  check("pending: the bar appears where the button is not, and goes away at it",
    pend.barShownAtTop === true && /needs Save & Restart/.test(pend.barText || "")
    && pend.barHiddenAtButton === true);
  check("pending: putting the value back clears it",
    pend.afterUndoCount === 0 && pend.barAfterUndo === false);
  // The three LAN fields leave the submission when the transport does. Counting
  // them would report four changes for one decision, and marking a field that
  // no save carries would be worse than saying nothing.
  check("pending: a disabled transport branch is one change, not four",
    pend.lanIpDisabled === true && pend.afterTransportCount === 1
    && JSON.stringify(pend.afterTransportNames) === '["trx1transport"]');
  // The whole reason the tracker measures against the loaded values: a quiet
  // save stores them with noRestart=1, so the running firmware still has not
  // got them.
  check("pending: a quiet save does not clear it -- the interface is still without it",
    pend.afterQuietSaveCount === 1);
  check("pending: a deliberate departure stands the bar down",
    pend.barAfterLeaving === false);

  // ---- the saved-configuration row ------------------------------------------
  // Nothing stores which preset a slot is running. The row works it out, which
  // is the only way it cannot drift from the fields in front of the operator --
  // and the claim it makes is "saving this would change nothing", not "these
  // strings are equal". Every check below is a case where those two differ.
  const pre = results.presets || {};
  check("presets: the row names the saved configuration the fields hold",
    pre.trx1 && pre.trx1.selected === "doma" && pre.trx2 && pre.trx2.selected === "pa"
    && pre.trx1.deleteDisabled === false);
  // A name arrives once, into a box that is still empty, so a reloaded page is
  // in the same state as one where the operator picked the configuration.
  check("presets: the name field is seeded once, at load, into an empty box",
    pre.trx1 && pre.trx1.name === "doma" && pre.trx2 && pre.trx2.name === "pa");
  // The placeholder is the answer "none of them", which the row works out. An
  // operator asserting it would be corrected half a second later.
  check("presets: \u2014 new configuration \u2014 is a state, not a choice",
    pre.trx1 && pre.trx1.placeholderDisabled === true
    && pre.trx3 && pre.trx3.placeholderDisabled === true
    && JSON.stringify((pre.trx1 || {}).options) === '["","doma","chata","kabel"]');
  // TRX2 is on TrxNet and still carries the IP from when it was on LAN. The
  // sketch does not write those fields for a TrxNet slot, so they cannot make
  // the radio differ from the preset -- and the label, which the firmware
  // adopts from the radio's own model, never decides identity anywhere.
  check("presets: only the fields the sketch writes for this transport count",
    JSON.stringify(pre.lanFields) === '["lanip","lanuser","lanpass","localtrx","civaddr","cwIpOnConnect"]'
    && JSON.stringify(pre.civFields) === '["civaddr","cwIpOnConnect"]'
    && JSON.stringify(pre.trxnetFields) === '["netid"]'
    && (pre.lanFields || []).indexOf("label") < 0);
  // The CW announce is a TRX1 setting, and on TrxNet its row is disabled, so
  // the sketch stores false whatever a preset holds.
  check("presets: the CW announce counts only where its row is live",
    JSON.stringify(pre.secondaryLanFields) === '["lanip","lanuser","lanpass","localtrx","civaddr"]'
    && (pre.trxnetFields || []).indexOf("cwIpOnConnect") < 0);
  // civaddr/netid round-trip through a byte, so they come back upper-case
  // however they were typed; a literal comparison would drop every preset whose
  // address was typed in lower case.
  check("presets: addresses are compared as bytes, not as text",
    pre.hexLooseCase === true && pre.hexShortForm === true && pre.hexDiffers === false);
  // "blank keeps stored secret" in the sketch: a blank there would change
  // nothing, so it matches whatever the radio has. lanip/lanuser are written
  // blank and all, so a blank in those is a real difference.
  check("presets: a blank means 'keep' only where the sketch skips it",
    pre.blankPassKeeps === true && pre.blankCivKeeps === true
    && pre.blankUserIsStrict === false && pre.blankIpIsStrict === false
    && pre.boolCompared === false);
  // Two configurations that are the same connection under different names. The
  // row settles on one rather than claiming the fields match nothing.
  check("presets: identical configurations settle on the first, not on neither",
    pre.trx3 && pre.trx3.selected === "prvni");
  check("presets: editing an address drops the name, putting it back brings it home",
    pre.afterEdit && pre.afterEdit.selected === "" && pre.afterEdit.deleteDisabled === true
    && pre.afterRestore && pre.afterRestore.selected === "doma");
  // The row may move the dropdown under the operator's hand. It may never move
  // the field they are typing a new name into.
  check("presets: the derivation never writes into the name field",
    pre.afterEdit && pre.afterEdit.name === "doma" && pre.typedNameSurvives === "portable");
  // Choosing one fills the form, and the row stays where it was put instead of
  // sliding to whichever preset the pass happens to reach first.
  check("presets: choosing a configuration fills the form and the row stays on it",
    pre.afterPick && pre.afterPick.selected === "chata" && pre.afterPick.name === "chata"
    && pre.afterPickIp === "192.168.1.70" && pre.afterPickPass === "jine");

  const total = 124;
  if (failures.length) {
    console.error("SETUP SPINE FAIL (" + failures.length + " of ~" + total + ")\n  " + failures.join("\n  "));
    process.exitCode = 1;
  } else {
    console.log("SETUP SPINE PASS derivation + source contract + rendered page (" + total + " checks)");
  }
}

// The page asks for /setup-data.json with no query string of its own, so which
// device is being simulated has to be remembered from the page request.
let currentScenario = "fresh";
const probe = {scanStarts: 0, reconnects: 0, testBody: "", saveBody: "",
               saves: [], restarts: 0, wifiTries: 0};

const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const send = (type, body) => { res.writeHead(200, {"Content-Type": type}); res.end(body); };

  if (req.method === "POST" && url === "/result") {
    let body = "";
    req.on("data", c => body += c);
    req.on("end", () => {
      res.writeHead(204); res.end();
      let data; try { data = JSON.parse(body); } catch (e) { return report(); }
      results[data.scenario] = data;
      scenarioDone(data.scenario);
    });
    return;
  }
  if (url === "/" || url === "/setup") {
    currentScenario = (req.url.split("?")[1] || "fresh").split("&")[0];
    const radioWalk = currentScenario === "radio" || currentScenario === "noradio";
    const driver = currentScenario === "firstrun" ? DRIVER_FIRSTRUN
      : currentScenario === "header" ? DRIVER_HEADER
      : currentScenario === "pending" ? DRIVER_PENDING
      : currentScenario === "presets" ? DRIVER_PRESETS
      : radioWalk ? DRIVER_RADIO : DRIVER;
    const page = fs.readFileSync(path.join(ROOT, "data", "setup.html"), "utf8");
    return send("text/html; charset=utf-8", page.replace("</body>", driver + "</body>"));
  }
  // The firmware runs one sweep and one login at a time, so the stub is a single
  // pair of state machines rather than anything per slot.
  if (url === "/icom/scan" && req.method === "POST") { probe.scanStarts++; return send("application/json", "{\"ok\":true}"); }
  if (url === "/icom/scan.json") return send("application/json", JSON.stringify({
    state: "done", scanned: 254, total: 254, subnet: "192.168.1", truncated: false,
    found: (SCENARIOS[currentScenario].scanFinds || []).map(ip => ({ip}))
  }));
  if (url === "/icom/test" && req.method === "POST") {
    let body = "";
    req.on("data", c => body += c);
    req.on("end", () => { probe.testBody = body; res.writeHead(200,
      {"Content-Type": "application/json"}); res.end("{\"ok\":true}"); });
    return;
  }
  if (url === "/icom/test.json") {
    const sc = SCENARIOS[currentScenario];
    // A successful login is what makes the firmware write the model down, so
    // the stub does the same -- otherwise the step could never turn green.
    if (sc.testState === "ok") sc.data = Object.assign({}, sc.data, {trx1model: sc.testModel});
    return send("application/json", JSON.stringify({state: sc.testState, model: sc.testModel}));
  }
  if (url === "/setup/save" && req.method === "POST") {
    let body = "";
    req.on("data", c => body += c);
    req.on("end", () => {
      probe.saveBody = body;
      probe.saves.push(body);
      // The stub stores what it was sent, the way the device does. Without this
      // the round trip could not be tested at all: a step turns green because
      // /setup-data.json says so afterwards, never because a field was typed.
      const posted = new URLSearchParams(body);
      const data = SCENARIOS[currentScenario].data;
      ["ssid", "dxccall", "dxclocator"].forEach(key => {
        if (posted.has(key)) data[key] = posted.get(key);
      });
      res.writeHead(200, {"Content-Type": "application/json"});
      res.end("{\"ok\":true}");
    });
    return;
  }
  // The driver waits on this rather than on page text: a request that is still
  // in flight when the browser is killed is indistinguishable from one that was
  // never made, and that raced.
  if (url === "/probe.json") return send("application/json", JSON.stringify(probe));
  if (url === "/restart" && req.method === "POST") { probe.restarts++; return send("application/json", "{\"ok\":true}"); }
  if (url === "/setup/wifi-try" && req.method === "POST") { probe.wifiTries++; return send("application/json", "{\"ok\":true}"); }
  if (url === "/setup/wifi-try.json") return send("application/json",
    JSON.stringify({state: "connecting", ssid: "Domov"}));
  if (url === "/lan/reconnect" && req.method === "POST") { probe.reconnects++; return send("application/json", "{\"ok\":true}"); }
  if (url === "/icom-discovery.js") return send("application/javascript",
    fs.readFileSync(path.join(ROOT, "data", "icom-discovery.js")));
  if (url === "/icom-models.js") return send("application/javascript",
    fs.readFileSync(path.join(ROOT, "data", "icom-models.js")));
  if (url === "/setup-spine.js") return send("application/javascript",
    fs.readFileSync(path.join(ROOT, "data", "setup-spine.js")));
  if (url.startsWith("/setup.css")) return send("text/css",
    fs.readFileSync(path.join(ROOT, "data", "setup.css")));
  if (url === "/setup-data.json") return send("application/json", JSON.stringify(SCENARIOS[currentScenario].data));
  // The same blob-store convention as the device: the browser owns the shape and
  // rewrites the whole document, so the stub only has to hand it back.
  if (url === "/radio-presets.json" && req.method === "POST") {
    let body = "";
    req.on("data", c => body += c);
    req.on("end", () => { probe.presetBody = body;
      res.writeHead(200, {"Content-Type": "application/json"}); res.end("{\"ok\":true}"); });
    return;
  }
  if (url === "/radio-presets.json") return send("application/json",
    JSON.stringify(SCENARIOS[currentScenario].presets || {}));
  if (url === "/txgain.json") return send("application/json", JSON.stringify(SCENARIOS[currentScenario].txgain));
  if (url === "/state") return send("application/json", JSON.stringify({connected: true}));
  if (url === "/audio-health.js") return send("application/javascript",
    fs.readFileSync(path.join(ROOT, "data", "audio-health.js")));
  // The audio "listener" is this same server: the probe socket arrives as an
  // upgrade below, so the browser really does make the connection it makes in
  // the field.
  if (url === "/ports.js") {
    const port = server.address().port;
    return send("application/javascript",
      `window.WIFILT_PORTS={"http":${port},"dxc":${port},"audio":${port},"homeHttp":0};`);
  }
  if (url === "/health.json") {
    const port = server.address().port;
    const h = SCENARIOS[currentScenario].health || {};
    const listener = Object.assign({name: "audio", port: 83, actual: port, ok: true, error: ""},
      h.listener || {});
    if (!listener.ok) listener.actual = 0;
    return send("application/json", JSON.stringify({platform: h.platform || "linux", homeHttp: 0,
      listeners: [{name: "web", port: 80, actual: port, ok: true, error: ""}, listener],
      assets: {missing: [], generated: []}}));
  }
  // Everything else the page asks for is deliberately absent: the spine has to
  // survive a page whose other panels cannot load.
  res.writeHead(404, {"Content-Type": "application/json"});
  res.end("{}");
});

// The firmware's /audiows/probe: a handshake and an immediate close. In the
// firewall scenario the connection is simply dropped, which is what the browser
// sees when a packet filter eats the port.
server.on("upgrade", (req, socket) => {
  const url = req.url.split("?")[0];
  if (url !== "/audiows/probe" || SCENARIOS[currentScenario].probeBlocked) { socket.destroy(); return; }
  const accept = require("crypto").createHash("sha1")
    .update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
    + "Sec-WebSocket-Accept: " + accept + "\r\n\r\n");
  socket.end(Buffer.from([0x88, 0x00]));
});

// Headless Chrome refuses more than one target per launch, so the scenarios run
// one browser after the other. A headless browser given a URL does not exit by
// itself either, so the page's own result is what ends each run.
let advance = null;

function scenarioDone(name) {
  if (chrome) { chrome.kill("SIGTERM"); chrome = null; }
  const next = advance;
  advance = null;
  if (next) next();
}

function runScenario(base, name, done) {
  advance = done;
  chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu",
    "--disable-dev-shm-usage", "--no-proxy-server", base + "?" + name]);
  let err = "";
  chrome.stderr.on("data", c => err += c);
  chrome.on("close", code => {
    // Expected when scenarioDone() killed it; a real exit means no result came.
    if (finished || results[name]) return;
    failures.push("scenario " + name + ": no result (Chrome exited " + code + ") " + err.slice(0, 300));
    scenarioDone(name);
  });
}

server.listen(0, "127.0.0.1", () => {
  const base = "http://127.0.0.1:" + server.address().port + "/";
  timer = setTimeout(() => { failures.push("timeout waiting for the rendered page"); report(); }, 110000);
  runScenario(base, "fresh", function () {
    runScenario(base, "ready", function () {
      runScenario(base, "radio", function () {
        runScenario(base, "noradio", function () {
          runScenario(base, "firstrun", function () {
            runScenario(base, "header", function () {
              runScenario(base, "pending", function () {
                runScenario(base, "presets", function () {
                  runScenario(base, "audiodown", function () {
                    runScenario(base, "firewall", report);
                  });
                });
              });
            });
          });
        });
      });
    });
  });
});
