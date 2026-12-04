#!/usr/bin/env node
"use strict";

// RTTY-ICOM in a real browser, guarding the 2026-09-07 extraction of
// rtty-scope.js / rtty-rxlog.js / rtty-afsk-tx.js out of rtty.js.
//
// Why this harness exists: that refactor moved ~500 lines of a page whose only
// prior verification was on real hardware, and every one of its failure modes
// is silent. A scope that never resizes still renders a plausible-looking
// black box; an overlay that stops spanning the seam still draws lines; a
// token that loses its .rtty-tok class still shows the decoded text, and only
// the click-into-QRPlog hand-off -- the whole point of the RX log -- quietly
// stops working.
//
// So the assertions sit on rendered DOM, on canvas geometry the page actually
// computed, and on what went out over the BroadcastChannel -- never on
// internals. Two levels are covered on purpose:
//
//   * the PAGE's own instances, reached through real paths only (the
//     rtty-tx-fsk-echo hand-off drives the page's own RX log end to end);
//   * the extracted MODULES directly, mounted on a scratch element, for the
//     token/colour/click behaviour the page gives no handle on.

const http = require("http"), fs = require("fs"), path = require("path");
const {spawn} = require("child_process");

const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const mime = {".html": "text/html", ".css": "text/css", ".js": "application/javascript"};

let finished = false, chrome = null, timer = null;
const commands = [];              // every /cmd?radio=lan body, in order
let radioMode = "USB-D";          // what /state reports, switchable mid-run
let rttyStreamOn = false;         // the TrxNet text stream switch, as the firmware stores it
const rttyStreamPosts = [];       // every POST /log-config/rtty-stream body

// The firmware's civ.read as a fixture -- one armed slot plus a sequence the
// caller polls until it moves (wifilt.ino's civReadArm/civReadSeq). An IC-705
// with RTTY Mark Frequency 1615 Hz (01) and Keying Polarity Reverse (01):
// deliberately NEITHER default, so a page that ignored the radio and used its
// own stored values would show it.
const civAnswers = {"1A050050": "01", "1A050052": "01"};
let civSeq = 0, civReply = null, civCmd = null;

function finish(result) {
  if (finished) return;
  finished = true;
  if (timer) clearTimeout(timer);
  if (chrome) {
    // Orphaned headless Chrome has keyed a real radio unnoticed before -- kill
    // the whole thing, hard, and never leave it to the OS.
    chrome.kill("SIGTERM");
    setTimeout(() => chrome && chrome.kill("SIGKILL"), 2000).unref();
  }
  const checks = (result && result.checks) || [];
  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? `  -- ${detail}` : ""}`);
  }
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  setTimeout(() => process.exit(failed ? 1 : 0), 150).unref();
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://fixture");
  const json = body => {
    response.writeHead(200, {"Content-Type": "application/json"});
    response.end(JSON.stringify(body));
  };
  const readBody = done => {
    let body = "";
    request.on("data", c => body += c);
    request.on("end", () => done(body));
  };

  if (url.pathname === "/result" && request.method === "POST")
    return readBody(body => { response.writeHead(204).end(); finish(JSON.parse(body)); });

  // LanGate reads the SAVED configuration, not the live radio: LAN on TRX1,
  // fully filled in, so gate() resolves ready and the page boots.
  if (url.pathname === "/setup-data.json") return json({
    trx1transport: "lan", trx1lanip: "192.168.1.50", trx1lanuser: "user",
    trx1lanpass: "pass", trx1model: "IC-705",
  });

  if (url.pathname === "/set-mode") { radioMode = url.searchParams.get("v") || "USB-D"; return json({ok: true}); }

  if (url.pathname === "/state") return json({
    connected: true, power: true, frequency: 14085000, mode: radioMode, filter: 1,
    // radioNameSeen matters: IcomModels.liveRadioModel() refuses to name a
    // model the radio has not actually confirmed, so without it every
    // model-specific CI-V address (the RTTY mark/polarity reads below, MOD
    // level, CAL) is skipped and the page silently falls back -- which is how
    // this harness managed to never exercise the FSK sync at all.
    tx: false, rfPower: 128, rfPowerSeen: true, radioName: "IC-705", radioNameSeen: true,
    transceiverType: "IC-705", lanStatus: "linked", catHealthy: true,
    audioReady: true, smeterRaw: 0, powerMeterRaw: 0, swr: 1.0,
  });

  if (url.pathname.startsWith("/js8/session")) {
    if (request.method === "POST") return readBody(() => json({ok: true}));
    return json({held: true, role: "rtty"});
  }

  if (url.pathname === "/cmd" && request.method === "POST")
    return readBody(body => {
      let parsed = null;
      try { parsed = JSON.parse(body); commands.push(parsed); }
      catch (_) { commands.push({raw: body}); }
      if (!parsed || parsed.type !== "civ.read") return json({ok: true});
      const before = civSeq;
      const command = String(parsed.data || "").toUpperCase();
      const answer = civAnswers[command];
      if (answer) { civCmd = command; civReply = command + answer; civSeq++; }
      return json({ok: true, seq: before});
    });
  if (url.pathname === "/commands") return json(commands);
  if (url.pathname === "/commands/clear") { commands.length = 0; return json({ok: true}); }

  if (url.pathname === "/log-config") return json({trx1Label: "TRX1", rttyStream: rttyStreamOn});
  if (url.pathname === "/log-config/rtty-stream" && request.method === "POST")
    return readBody(body => {
      rttyStreamPosts.push(body);
      rttyStreamOn = new URLSearchParams(body).get("rttyStream") === "1";
      return json({ok: true});
    });
  if (url.pathname === "/rtty-stream-posts") return json(rttyStreamPosts);
  if (url.pathname === "/rtty-stream.json") return json({enabled: rttyStreamOn, trxnet: true,
    subs: rttyStreamOn ? [{name: "RTY.fe", expiresS: 61}] : [], packets: 0, dropped: 0, refused: 0});
  if (url.pathname === "/log-config/fsk") return json({});
  if (url.pathname === "/txgain.json") return json({v: 1, entries: {}});
  if (url.pathname === "/txgain-plan.json") return json({});
  if (url.pathname === "/trxnet-peers.json") return json([]);
  if (url.pathname === "/civread") return json({seq: civSeq, cmd: civCmd, reply: civReply});
  if (url.pathname === "/identity") return json({call: "OK1HRA", grid: "JO70"});

  // The firmware serves the MINIFIED companion (via .gz), never the readable
  // source, so a build that only ever tests the source is testing a file no
  // operator runs. RTTY_SMOKE_MINIFIED=1 serves *.js.min under the plain name.
  let file = url.pathname === "/" ? path.join(data, "rtty.html")
                                  : path.join(data, path.basename(url.pathname));
  if (process.env.RTTY_SMOKE_MINIFIED === "1" && file.endsWith(".js")
      && fs.existsSync(file + ".min")) file = file + ".min";
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    response.writeHead(200, {"Content-Type": mime[path.extname(file)] || "text/plain"});
    return response.end(fs.readFileSync(file));
  }
  response.writeHead(404).end("not found");
});

const PAGE_SCRIPT = `
(async function () {
  const checks = [];
  const check = (name, ok, detail) => checks.push([name, !!ok, detail || ""]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);

  // Collected from the very top of the page, before anything else runs.
  const bootErrors = window.__rttySmokeErrors;

  try {
    // The page waits on LanGate.gate() and a session claim before it draws.
    await sleep(1200);

    // ---- 1. the page came up at all --------------------------------------
    check("no uncaught error during boot", bootErrors.length === 0,
      bootErrors.slice(0, 3).join(" | "));
    check("the LAN gate let the page through",
      !document.body.classList.contains("lan-gate-blocked")
      && !document.body.classList.contains("lan-gate-checking"),
      document.body.className);
    check("the session was granted, no busy card", $("sessionBusy").hidden);

    // ---- 2. the scope actually sized itself ------------------------------
    // A canvas left at its HTML-declared width renders a plausible-looking
    // black box, so this is checked against the CONTAINER, not against 0.
    const wfCanvas = $("waterfallCanvas"), overlay = $("rttyScopeOverlay"),
          scopeEl = $("rttyScope"), liveWrap = $("rttyLiveSpectrum");
    check("the waterfall canvas took a real width", wfCanvas.width >= 320,
      String(wfCanvas.width));
    check("the overlay spans the WHOLE scope box, not one canvas",
      overlay.height === Math.round(scopeEl.clientHeight)
      && overlay.height > liveWrap.clientHeight,
      \`overlay \${overlay.height} vs live \${liveWrap.clientHeight} vs scope \${scopeEl.clientHeight}\`);
    check("the overlay is as wide as the scope", overlay.width >= 320, String(overlay.width));

    // ---- 3. the overlay is being painted every frame ---------------------
    // Non-blank pixels are the only honest evidence the rAF loop is running
    // and the module is drawing into the page's own canvas.
    const octx = overlay.getContext("2d");
    const painted = octx.getImageData(0, 0, overlay.width, overlay.height).data;
    let inked = 0;
    for (let i = 3; i < painted.length; i += 4) if (painted[i] !== 0) inked++;
    check("the overlay has ink on it (mark/space lines + ruler)", inked > 50, String(inked));

    // ---- 4. zoom still narrows the window --------------------------------
    const summaryAt100 = $("spectrumSummary").textContent;
    document.querySelector('.rtty-zoom-pill[data-zoom="400"]').click();
    await sleep(60);
    const summaryAt400 = $("spectrumSummary").textContent;
    check("400% changed the shown window", summaryAt400 !== summaryAt100,
      \`\${summaryAt100} -> \${summaryAt400}\`);
    const span = s => { const m = /RX (-?\\d+)[^\\d-]+(-?\\d+)/.exec(s); return m ? +m[2] - +m[1] : NaN; };
    check("400% is a NARROWER window than 100%", span(summaryAt400) < span(summaryAt100),
      \`\${span(summaryAt100)} -> \${span(summaryAt400)}\`);
    document.querySelector('.rtty-zoom-pill[data-zoom="100"]').click();
    await sleep(60);
    check("back to 100% restores the base window",
      span($("spectrumSummary").textContent) === span(summaryAt100));

    // ---- 5. click-to-tune, USB-D branch ----------------------------------
    // The radio is in USB-D, so a click moves the AUDIO TONE and must NOT
    // send setFrequency. Both halves matter: the real-FSK branch keying a
    // retune in a data mode would move the operator's dial under them.
    await fetch("/commands/clear");
    const toneBefore = $("rttyToneInput").value;
    const rect = scopeEl.getBoundingClientRect();
    scopeEl.dispatchEvent(new MouseEvent("click", {clientX: rect.left + rect.width * 0.75,
      clientY: rect.top + 10, bubbles: true}));
    await sleep(80);
    check("a click on the scope moved the audio tone",
      $("rttyToneInput").value !== toneBefore,
      \`\${toneBefore} -> \${$("rttyToneInput").value}\`);
    const sent = await (await fetch("/commands")).json();
    check("and did NOT retune the radio in a data mode",
      !sent.some(c => c.type === "setFrequency"), JSON.stringify(sent));

    // ---- 6. hover preview does not throw ---------------------------------
    const errorsBeforeHover = bootErrors.length;
    scopeEl.dispatchEvent(new MouseEvent("mousemove", {clientX: rect.left + 40,
      clientY: rect.top + 10, bubbles: true}));
    scopeEl.dispatchEvent(new MouseEvent("mouseleave", {bubbles: true}));
    await sleep(60);
    check("hovering the scope raised nothing", bootErrors.length === errorsBeforeHover,
      bootErrors.slice(errorsBeforeHover).join(" | "));

    // ---- 6b. AFC still runs every frame ----------------------------------
    // The tracker moved into rtty-afc.js; on the page the only observable
    // proof it is still wired is that turning AFC on adds its dashed pair and
    // offset label to the overlay -- i.e. more ink than with it off. Counting
    // ink is crude, but it is the one thing a canvas honestly reports.
    const inkNow = () => {
      const d = octx.getImageData(0, 0, overlay.width, overlay.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) n++;
      return n;
    };
    const inkAfcOff = inkNow();
    $("rttyAfcEnabled").checked = true;
    $("rttyAfcEnabled").dispatchEvent(new Event("change", {bubbles: true}));
    await sleep(200);
    const inkAfcOn = inkNow();
    check("enabling AFC draws its own pair and offset label", inkAfcOn > inkAfcOff,
      \`\${inkAfcOff} -> \${inkAfcOn}\`);
    const errorsBeforeAfcOff = bootErrors.length;
    $("rttyAfcEnabled").checked = false;
    $("rttyAfcEnabled").dispatchEvent(new Event("change", {bubbles: true}));
    await sleep(200);
    check("turning AFC back off resets cleanly and removes it again",
      inkNow() <= inkAfcOff + 4 && bootErrors.length === errorsBeforeAfcOff,
      \`\${inkNow()} vs \${inkAfcOff}; \${bootErrors.slice(errorsBeforeAfcOff).join(" | ")}\`);

    // ---- 7. the PAGE's own RX log, driven through a real path -------------
    // rtty-tx-fsk-echo is the QRPlog hand-off that mirrors a firmware GPIO FSK
    // send into this page's log -- it runs the page's own echoTxText(), so it
    // proves the page's rxLog instance is wired, not just that the module works.
    const txChannel = new BroadcastChannel("wifilt-rtty-tx");
    txChannel.postMessage({type: "rtty-tx-fsk-echo", text: "CQ DE OK1HRA"});
    await sleep(120);
    const echo = $("rttyRxLog").querySelector(".rtty-tx-echo");
    check("a mirrored FSK send appears in the page's own RX log", !!echo);
    check("the echo is written into both columns of the tape",
      $("rttyRxLog").querySelectorAll(".rtty-tx-echo").length === 2,
      String($("rttyRxLog").querySelectorAll(".rtty-tx-echo").length));
    check("echoed uppercase, one span per character",
      echo && echo.querySelectorAll(".rtty-tx-char").length === "CQ DE OK1HRA".length,
      echo ? String(echo.querySelectorAll(".rtty-tx-char").length) : "no echo");
    check("this station's own callsign is NOT clickable as a token",
      $("rttyRxLog").querySelectorAll(".rtty-tok").length === 0);

    $("rttyRxClear").click();
    await sleep(60);
    const tapeRows = () => $("rttyRxLog").querySelectorAll(".rtty-tape-body .rtty-tape-row").length;
    check("CLEAR empties the page's RX log", tapeRows() === 0, String(tapeRows()));
    check("and shows the waiting line again",
      !$("rttyRxLog").querySelector(".rtty-tape-empty").hidden);

    // ---- 8. the extracted RX-log module, mounted standalone ---------------
    // The page gives no handle on its decoder, so the token/colour/click
    // behaviour is exercised against the module directly -- the same file the
    // page and QRPlog's palette both load.
    const scratch = document.createElement("div");
    document.body.appendChild(scratch);
    let handedOver = null;
    const rxLog = RttyRxLog.create({
      el: scratch, maxChars: 200,
      floorRgb: [40, 40, 40], ceilRgb: [255, 255, 255],
      onToken: word => { handedOver = word; },
    });
    for (const ch of "OK1HRA") rxLog.pushChar(ch, {snrDb: 12});
    rxLog.pushChar(" ", {});
    for (const ch of "DL2XYZ") rxLog.pushChar(ch, {snrDb: 1});
    // Each decoded character is its own span carrying its word as data-tok,
    // so group them back into words (DEC 1 column only).
    const words = host => {
      const out = new Map();
      host.querySelectorAll(".rtty-tape-s1 .rtty-tok").forEach(n => {
        if (!out.has(n.dataset.tok)) out.set(n.dataset.tok, []);
        out.get(n.dataset.tok).push(n);
      });
      return Array.from(out.values());
    };
    const tokens = words(scratch);
    check("decoded words become separate clickable tokens", tokens.length === 2,
      String(tokens.length));
    check("a space ends a token, and is not swallowed",
      rxLog.rowsText()[0].dec1 === "OK1HRA DL2XYZ", JSON.stringify(rxLog.rowsText()));

    // The gradient keys off |snrDb|, so a strong character must be visibly
    // brighter than a weak one -- the whole point of colouring them at all.
    const strong = tokens[0][0].style.getPropertyValue("--rtty-rx-char-color");
    const weak = tokens[1][0].style.getPropertyValue("--rtty-rx-char-color");
    const lum = c => (c.match(/\\d+/g) || [0]).reduce((a, b) => a + +b, 0);
    check("a strong character is drawn brighter than a weak one",
      strong && weak && lum(strong) > lum(weak), \`\${weak} vs \${strong}\`);

    // The third stop: above hotDb a character goes bright green, because white
    // is the brightest a screen has and the scale has to keep saying something
    // above it. Checked on hue, not on brightness -- the green is DIMMER than
    // white, which is the whole point and also the easiest thing to get
    // backwards. (It was sandy yellow until 2026-09-08; the operator read the
    // sand as washed out and asked for QRPLog's own bar green instead.)
    for (const ch of " OK1ABC") rxLog.pushChar(ch, {snrDb: 24});
    const hot = words(scratch)[2][0].style.getPropertyValue("--rtty-rx-char-color");
    const rgb = c => (c.match(/\\d+/g) || []).map(Number);
    // Green is a HUE shift, not a dimming: the green channel must stay up at
    // the white end's level while red drops away. Getting that backwards would
    // make the strongest characters read as the weakest.
    check("an exceptionally strong character keeps white's green channel",
      rgb(hot)[1] >= 250, hot);
    check("and gets its colour by losing red, not by going darker",
      rgb(hot)[0] <= 160 && rgb(hot)[1] - rgb(hot)[0] > 60, hot);

    // A character just above the white stop must be only slightly tinted, not a
    // jump to full green -- snrDb moves several dB between adjacent characters
    // of one word, and a hard threshold would make that word flicker.
    // Measured on RED, the channel that actually separates this green from
    // white (255 -> 99); blue moves too, but less, so it is the weaker probe.
    const scratch3 = document.createElement("div");
    document.body.appendChild(scratch3);
    const rx3 = RttyRxLog.create({el: scratch3, maxChars: 500,
      floorRgb: [40, 40, 40], onToken: () => {}});
    rx3.pushChar("A", {snrDb: 16});
    const warm = rgb(scratch3.querySelector(".rtty-rx-char").style
      .getPropertyValue("--rtty-rx-char-color"));
    check("just above the white stop is barely tinted, not a jump to full green",
      warm[0] > 200 && warm[0] < 255, JSON.stringify(warm));
    check("and the tint deepens with the level rather than stepping",
      (function () {
        rx3.clear();
        rx3.pushChar("B", {snrDb: 19});
        const deeper = rgb(scratch3.querySelector(".rtty-rx-char").style
          .getPropertyValue("--rtty-rx-char-color"));
        return deeper[0] < warm[0] && deeper[0] > 110;
      })());

    words(scratch)[1][0].click();
    check("clicking a character hands over the WHOLE word", handedOver === "DL2XYZ",
      String(handedOver));

    // Scrollback trimming drops whole leading nodes, so it is only meaningful
    // against realistic traffic -- one unbroken 400-character token IS the
    // whole log, and dropping it empties the pane. Real RTTY has word breaks;
    // this pushes some, and demands the log end up both under budget and
    // still showing the most recent text.
    for (let i = 0; i < 60; i++) { for (const ch of "TEST") rxLog.pushChar(ch, {snrDb: 6}); rxLog.pushChar(" ", {}); }
    const kept = rxLog.rowsText().map(r => r.dec1 || "").join(" ");
    check("scrollback is trimmed to the budget",
      kept.split("").filter(c => c !== " ").length <= 200, String(kept.length));
    check("and the newest text survives the trim, oldest first out",
      kept.trim().endsWith("TEST") && !kept.includes("OK1HRA"), JSON.stringify(kept.slice(-30)));

    // ---- 8b. real FSK: the radio owns tone and polarity --------------------
    // Nothing used to guard this on either surface. The palette shipped
    // without the feature entirely (2026-09-10), and this page's own version
    // was never covered here -- so the refactor that moved both onto
    // rtty-fsk-sync.js would have been unguarded on the one page that is
    // verified on air. The fixture answers 1615 Hz / polarity Reverse:
    // neither is a default, so a page ignoring the radio cannot pass.
    const toneField = $("rttyToneInput");
    const storedToneBefore = Number(toneField.value);
    await fetch("/set-mode?v=RTTY");
    await sleep(2600);          // a 1 s state poll plus two civ.read round trips

    check("in RTTY the tone field shows the radio's own mark, not the stored one",
      Number(toneField.value) === 1615,
      storedToneBefore + " -> " + toneField.value);
    check("and it is read-only, because the radio owns it there",
      toneField.disabled === true);
    check("Keying Polarity Reverse flips the decoder back to NORMAL",
      $("rttyReverse").textContent === "NORMAL", $("rttyReverse").textContent);
    check("the radio's own SET menu was never written to",
      (await (await fetch("/commands")).json())
        .filter(c => c.type === "civ.raw").length === 0,
      JSON.stringify((await (await fetch("/commands")).json()).map(c => c.type)));

    // The per-contact REVERSE pill still works in RTTY -- "the station I am
    // working transmits inverted" is a fact about the OTHER station, so it
    // must stay reachable even while the radio owns the polarity default.
    $("rttyReverse").click();
    await sleep(120);
    check("the REVERSE pill still overrides that, per contact",
      $("rttyReverse").textContent === "REVERSE", $("rttyReverse").textContent);
    check("and does it without writing the stored preference",
      JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).reverse === false,
      JSON.stringify(JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).reverse));

    await fetch("/set-mode?v=USB-D");
    await sleep(1500);
    check("leaving RTTY gives the operator's own tone back",
      Number(toneField.value) === storedToneBefore && toneField.disabled === false,
      toneField.value + " disabled=" + toneField.disabled);
    check("and the stored tone was never disturbed on the way through",
      JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).toneHz ===
        storedToneBefore + 85,
      JSON.stringify(JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).toneHz));
    check("the radio's answer was kept as the fallback for next time",
      JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).fskMarkHz === 1615,
      JSON.stringify(JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).fskMarkHz));
    check("and the SETTINGS field shows it", $("rttyFskMark").value === "1615",
      $("rttyFskMark").value);

    // ---- 9. the two-column tape (§21) -----------------------------------
    // Characters carry t, the audio sample their start bit began at; both
    // decoders count the same samples. A fixed column width keeps the
    // geometry independent of the window.
    const CS = RttyRxLog.CHAR_SAMPLES;
    const tape = document.createElement("div");
    tape.style.width = "900px";
    document.body.appendChild(tape);
    let tapeWord = null;
    const tl = RttyRxLog.create({el: tape, maxChars: 2000, columnChars: 20,
      floorRgb: [40, 40, 40], onToken: w => { tapeWord = w; }});
    const put = (stream, text, t0, period) => Array.from(text).forEach((ch, i) =>
      tl.pushChar(ch, {stream, t: t0 + i * (period || CS), snrDb: 12}));
    // DEC 1 misreads one letter; DEC 2 gets it. DEC 2 also arrives AFTER all
    // of DEC 1, the way a slower decoder's output interleaves in real time.
    put(1, "CQ TEST OK1HQA", 100000);
    put(2, "CQ TEST OK1HRA", 100000 + 40);
    let rows = tl.rowsText();
    check("the same audio lands on the same row in both columns",
      rows.length === 1 && rows[0].dec1 === "CQ TEST OK1HQA" && rows[0].dec2 === "CQ TEST OK1HRA",
      JSON.stringify(rows));
    check("the one disagreeing slot is marked, in the DEC 2 column only",
      tape.querySelectorAll(".rtty-diff").length === 1 &&
        tape.querySelectorAll(".rtty-tape-s2 .rtty-diff").length === 1 &&
        tape.querySelector(".rtty-tape-s2 .rtty-diff").textContent === "R",
      String(tape.querySelectorAll(".rtty-diff").length));
    check("DEC 1 stays unmarked", tape.querySelectorAll(".rtty-tape-s1 .rtty-diff").length === 0);
    // A row keeps receiving while it is read: new characters must update it
    // in place, or a click landing mid-update is lost and a selection wiped.
    const firstSpan = tape.querySelector(".rtty-tape-s1 .rtty-tok");
    tl.pushChar("X", {stream: 1, t: 100000 + 19 * CS});
    check("a new character leaves the row's existing nodes in place",
      firstSpan.isConnected && tape.querySelector(".rtty-tape-s1 .rtty-tok") === firstSpan);
    // A character only DEC 2 decoded leaves a blank at that slot in DEC 1, and
    // everything after it stays aligned.
    put(1, "5NN", 100000 + 15 * CS);
    put(2, "5NN", 100000 + 15 * CS);
    tl.pushChar("K", {stream: 2, t: 100000 + 18 * CS});
    rows = tl.rowsText();
    check("a character one column missed keeps the columns aligned",
      rows[0].dec1 === "CQ TEST OK1HQA 5NN X" && rows[0].dec2 === "CQ TEST OK1HRA 5NNK",
      JSON.stringify(rows));
    // A short pause keeps the row's time geometry...
    put(1, "AB", 100000 + 21 * CS);
    rows = tl.rowsText();
    check("a short pause continues on the next row, no rule",
      rows.length === 2 && !rows[1].gap && rows[1].dec1 === " AB", JSON.stringify(rows));
    // ...a long one skips the empty rows, starts at the left edge, draws a rule.
    put(1, "DL2XYZ", 100000 + 200 * CS);
    rows = tl.rowsText();
    check("a long pause skips the empty rows and draws one rule",
      rows.length === 3 && rows[2].gap && rows[2].dec1 === "DL2XYZ", JSON.stringify(rows));
    // A word the row edge wraps is still ONE word for the click.
    put(1, " VERYLONGCALLSIGN", 100000 + 214 * CS);
    rows = tl.rowsText();
    const longWord = words(tape).find(w => w.map(n => n.textContent).join("") === "VERYLONGCALLSIGN");
    const wrappedRows = longWord ? new Set(longWord.map(n => n.closest(".rtty-tape-row"))).size : 0;
    check("a word the row edge wrapped spans two rows", wrappedRows === 2,
      JSON.stringify(rows.slice(-2)));
    if (longWord) longWord[longWord.length - 1].click();
    check("and clicking its second half hands over the whole word",
      tapeWord === "VERYLONGCALLSIGN", String(tapeWord));
    // The echo is a row of its own in both columns; the next reception starts
    // on a fresh row after it.
    tl.echoTx("TU 599");
    put(1, "QRZ", 100000 + 400 * CS);
    rows = tl.rowsText();
    check("an echo is its own row, the next reception starts after it",
      rows[rows.length - 2].echo === "TU 599" && rows[rows.length - 1].dec1 === "QRZ",
      JSON.stringify(rows.slice(-2)));
    // A sender with 2 stop bits runs 8 bits per character instead of 7.5; the
    // tape learns that rather than drifting a blank into the word.
    const tl2 = RttyRxLog.create({el: document.body.appendChild(document.createElement("div")),
      maxChars: 500, columnChars: 40, onToken: () => {}});
    Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").forEach((ch, i) =>
      tl2.pushChar(ch, {stream: 1, t: 5000 + i * CS * 8 / 7.5}));
    check("a 2-stop-bit sender prints without blanks inside the word",
      tl2.rowsText()[0].dec1 === "ABCDEFGHIJKLMNOPQRSTUVWXYZ", JSON.stringify(tl2.rowsText()));
    // FIGS/LTRS shifts take a character's air time and print nothing: the
    // tape must not show that time as a blank inside the word.
    const tl3 = RttyRxLog.create({el: document.body.appendChild(document.createElement("div")),
      maxChars: 500, columnChars: 40, onToken: () => {}});
    [["O", 0], ["E", 1], [null, 2], ["3", 3], [null, 4], ["P", 5], ["A", 6], ["N", 7]].forEach(([ch, k]) => {
      for (const stream of [1, 2]) {
        if (ch) tl3.pushChar(ch, {stream, t: 9000 + k * CS});
        else tl3.pushShift({stream, t: 9000 + k * CS});
      }
    });
    check("a callsign with a figure in it shows no blanks around the figure",
      tl3.rowsText()[0].dec1 === "OE3PAN" && tl3.rowsText()[0].dec2 === "OE3PAN",
      JSON.stringify(tl3.rowsText()));
    // One column: DEC 2 hidden, the tape itself unchanged.
    tl.setDual(false);
    check("DEC 2 off hides the second column",
      tape.classList.contains("rtty-tape-single") &&
        getComputedStyle(tape.querySelector(".rtty-tape-body .rtty-tape-s2")).display === "none");
    check("and nothing is marked as a difference any more",
      tape.querySelectorAll(".rtty-diff").length === 0,
      String(tape.querySelectorAll(".rtty-diff").length));
    tl.setDual(true);
    check("back on, both columns and the marks return",
      tape.querySelectorAll(".rtty-diff").length > 0 && tl.rowsText()[0].dec2 === "CQ TEST OK1HRA 5NNK",
      String(tape.querySelectorAll(".rtty-diff").length));

    // ---- 9b. the tape holds still while a word is aimed at (2026-09-28) ----
    // A new row slid the whole tape up one line between aiming and clicking.
    // Mounted with the page's own .rtty-rx-log class, so it scrolls with the
    // real CSS (220 px) and gets the real empty last row.
    const aimEl = document.createElement("div");
    aimEl.className = "rtty-rx-log";
    aimEl.style.width = "900px";
    document.body.appendChild(aimEl);
    const aimLog = RttyRxLog.create({el: aimEl, maxChars: 5000, columnChars: 20,
      floorRgb: [40, 40, 40], onToken: () => {}});
    let aimT = 1000000;
    const aimFeed = text => Array.from(text).forEach(ch => {
      aimLog.pushChar(ch, {stream: 1, t: aimT, snrDb: 12});
      aimLog.pushChar(ch, {stream: 2, t: aimT + 40, snrDb: 12});
      aimT += CS;
    });
    // exactly one row's worth (20 slots), so every call starts exactly one new row
    const newRow = () => aimFeed("CQ TEST DL" + String(Math.floor(aimT) % 10000).padStart(4, "0") + " TEST ");
    for (let i = 0; i < 30; i++) newRow();
    const aimRows = () => aimEl.querySelectorAll(".rtty-tape-body .rtty-tape-row");
    const lastRowEl = () => aimRows()[aimRows().length - 1];
    const rowH = lastRowEl().getBoundingClientRect().height;
    const freeBelow = () => aimEl.getBoundingClientRect().bottom - lastRowEl().getBoundingClientRect().bottom;
    check("the tape overflows its box, so there is something to scroll",
      aimEl.scrollHeight > aimEl.clientHeight + 100, aimEl.scrollHeight + " vs " + aimEl.clientHeight);
    check("followed to the end, the tape keeps one empty row below the text",
      freeBelow() >= rowH - 1, freeBelow().toFixed(1) + " px free, row " + rowH.toFixed(1));
    // A word in the middle of what is on screen.
    const midWord = () => {
      const box = aimEl.getBoundingClientRect();
      return Array.from(aimEl.querySelectorAll(".rtty-tape-s1 .rtty-tok"))
        .find(n => n.getBoundingClientRect().top > box.top + 80);
    };
    const pointer = (type, target) => target.dispatchEvent(new PointerEvent(type, {bubbles: true}));
    let aimWord = midWord();
    const wordTop = aimWord.getBoundingClientRect().top, scrollBefore = aimEl.scrollTop;
    pointer("pointermove", aimWord);
    check("moving onto a word holds the tape, with the amber frame",
      aimLog.aiming() && aimEl.classList.contains("rtty-tape-aiming"));
    check("the frame is not a border (a border would re-lay the columns)",
      getComputedStyle(aimEl).borderTopWidth === "0px" && getComputedStyle(aimEl).boxShadow !== "none",
      getComputedStyle(aimEl).borderTopWidth + " / " + getComputedStyle(aimEl).boxShadow);
    const rowsBefore = aimRows().length;
    newRow();
    check("a new row arrives while held", aimRows().length === rowsBefore + 1,
      rowsBefore + " -> " + aimRows().length);
    check("and the word under the pointer does not move",
      aimEl.scrollTop === scrollBefore && Math.abs(aimWord.getBoundingClientRect().top - wordTop) < 0.5,
      aimEl.scrollTop + " vs " + scrollBefore);
    check("the new row grew into the empty row, fully on screen",
      lastRowEl().getBoundingClientRect().bottom <= aimEl.getBoundingClientRect().bottom + 0.5,
      freeBelow().toFixed(1));
    aimLog.echoTx("TU 599");
    check("this station's own echo does not scroll it either", aimEl.scrollTop === scrollBefore);
    // Parked: let go after 2 s without movement, and jump to the newest text.
    await sleep(1200);
    check("still held 1.2 s after the last movement", aimLog.aiming());
    pointer("pointermove", aimWord);
    await sleep(1200);
    check("a movement on the word renews the hold", aimLog.aiming() && aimEl.scrollTop === scrollBefore);
    await sleep(1000);
    check("2 s after the last movement it lets go and follows the newest text",
      !aimLog.aiming() && !aimEl.classList.contains("rtty-tape-aiming") &&
        aimEl.scrollTop + aimEl.clientHeight >= aimEl.scrollHeight - 1,
      aimEl.scrollTop + "+" + aimEl.clientHeight + " vs " + aimEl.scrollHeight);
    // Only a word holds; a blank or the echo does not start anything.
    const echoChar = aimEl.querySelector(".rtty-tx-echo .rtty-tx-char");
    pointer("pointermove", echoChar);
    check("the pointer on this station's own echo holds nothing", !aimLog.aiming());
    // Off a word: a short grace, enough to reach the next one.
    aimWord = midWord();
    pointer("pointermove", aimWord);
    pointer("pointermove", echoChar);
    const scrollHeld = aimEl.scrollTop;
    newRow();
    check("moving off the word keeps the hold for a moment",
      aimLog.aiming() && aimEl.scrollTop === scrollHeld);
    await sleep(250);
    pointer("pointermove", echoChar);
    await sleep(250);
    check("off-word movement does not extend the grace, it ends at 0.4 s",
      !aimLog.aiming() && aimEl.scrollTop + aimEl.clientHeight >= aimEl.scrollHeight - 1);
    // Leaving the tape lets go at once.
    pointer("pointermove", midWord());
    aimEl.dispatchEvent(new PointerEvent("pointerleave"));
    check("leaving the tape lets go at once",
      !aimLog.aiming() && aimEl.scrollTop + aimEl.clientHeight >= aimEl.scrollHeight - 1);
    // The wheel over a word counts as aiming (scrolling back to an older call).
    aimEl.scrollTop = 0;
    const topWord = aimEl.querySelector(".rtty-tape-s1 .rtty-tok");
    topWord.dispatchEvent(new WheelEvent("wheel", {bubbles: true, deltaY: -100}));
    newRow();
    check("the wheel over a word holds the tape where it was scrolled to",
      aimLog.aiming() && aimEl.scrollTop === 0, String(aimEl.scrollTop));
    aimEl.dispatchEvent(new PointerEvent("pointerleave"));
    // A trim re-lays every row, so it waits for the hold to end.
    const trimEl = document.body.appendChild(document.createElement("div"));
    trimEl.className = "rtty-rx-log";
    const trimLog = RttyRxLog.create({el: trimEl, maxChars: 200, columnChars: 20, onToken: () => {}});
    let trimT = 0;
    const trimFeed = n => { for (let i = 0; i < n; i++) trimLog.pushChar(i % 5 === 4 ? " " : "E", {stream: 1, t: trimT += CS}); };
    trimFeed(190);
    const heldRowEl = trimEl.querySelector(".rtty-tape-body .rtty-tape-row:nth-child(3)");
    pointer("pointermove", heldRowEl.querySelector(".rtty-tok"));
    trimFeed(40);
    check("no trim while held -- the aimed-at row keeps its nodes",
      trimLog.aiming() && heldRowEl.isConnected, String(trimLog.rowsText().length));
    trimEl.dispatchEvent(new PointerEvent("pointerleave"));
    check("and the trim runs on release", !heldRowEl.isConnected && trimLog.rowsText().length < 12,
      String(trimLog.rowsText().length));
    // A re-layout (DEC 2 on/off, width) ends a hold -- nothing is left to hold.
    pointer("pointermove", midWord());
    aimLog.setDual(false);
    check("DEC 2 on/off ends the hold", !aimLog.aiming() && !aimEl.classList.contains("rtty-tape-aiming"));
    aimLog.setDual(true);
    pointer("pointermove", midWord());
    aimLog.clear();
    check("CLEAR ends the hold", !aimLog.aiming());
    aimLog.destroy(); trimLog.destroy();
    aimEl.remove(); trimEl.remove();

    // ---- 9c. CLEAN: plain text in decode order (2026-09-28) ------------------
    // The tape places by time from the start of a burst, and with the squelch
    // off noise never ends a burst: blanks nobody decoded, and characters
    // dropped into old holes rows back. CLEAN writes each column in order.
    const clEl = document.body.appendChild(document.createElement("div"));
    clEl.className = "rtty-rx-log";
    let clWord = null;
    const cl = RttyRxLog.create({el: clEl, maxChars: 2000, columnChars: 20, clean: true,
      onToken: w => { clWord = w; }});
    // noise-like timing: 0.9-1.4 characters apart, never a pause
    let clT = 50000, clSeed = 3;
    const clNext = () => (clT += CS * (0.9 + 0.5 * ((clSeed = (clSeed * 69069 + 1) % 4294967296) / 4294967296)));
    const noiseText = "QXZ\\r\\nKJ  WVBN\\nTRPLMQ\\r\\n\\r\\nFGHDKSLAQWE ZXCV";
    const snapshots = [];
    for (const ch of noiseText) { cl.pushChar(ch, {stream: 1, t: clNext()}); snapshots.push(cl.rowsText()); }
    const neverRewritten = snapshots.every((rows, i) => i === 0 ||
      snapshots[i - 1].slice(0, -1).every((r, k) => rows[k] && rows[k].dec1 === r.dec1));
    check("CLEAN: irregular timing never rewrites a finished DEC 1 row", neverRewritten,
      JSON.stringify(snapshots[snapshots.length - 1]));
    check("CLEAN: DEC 1 is the decoded text, CR/LF and blank runs shown as one blank",
      cl.rowsText().map(r => r.dec1).join("") === "QXZ KJ WVBN TRPLMQ FGHDKSLAQWE ZXCV",
      JSON.stringify(cl.rowsText()));
    cl.clear();
    // DEC 2 beside DEC 1 by time, continuous inside the row, no amber marks
    clT = 200000;
    const clPut = (stream, text, t0) => Array.from(text).forEach((ch, i) =>
      cl.pushChar(ch, {stream, t: t0 + i * CS * 1.07}));
    clPut(1, "CQ TEST OK1HQA", clT);
    clPut(2, "CQ TST OK1HRA", clT + CS * 0.4);
    let clRows = cl.rowsText();
    check("CLEAN: DEC 2 sits beside DEC 1 on the same row, without holes",
      clRows.length === 1 && clRows[0].dec1 === "CQ TEST OK1HQA" && clRows[0].dec2 === "CQ TST OK1HRA",
      JSON.stringify(clRows));
    check("CLEAN: no amber marks", clEl.querySelectorAll(".rtty-diff").length === 0);
    // DEC 1 fills its row; the next row starts; a late DEC 2 character from
    // before that row began goes one row back -- DEC 1 there stays as it was.
    clPut(1, " 5NN 15 AB", clT + CS * 15);
    clRows = cl.rowsText();
    const row0dec1 = clRows[0].dec1;
    cl.pushChar("K", {stream: 2, t: clT + CS * 16});
    clRows = cl.rowsText();
    check("CLEAN: a late DEC 2 character goes one row back, DEC 1 untouched",
      clRows.length === 2 && clRows[0].dec1 === row0dec1 && /K$/.test(clRows[0].dec2),
      JSON.stringify(clRows));
    // 2 s of silence in both columns: a new row under a rule
    clPut(1, "DL2XYZ", clT + CS * 40 + 3 * 8000);
    clRows = cl.rowsText();
    check("CLEAN: a pause starts a new row under a rule",
      clRows[clRows.length - 1].gap && clRows[clRows.length - 1].dec1 === "DL2XYZ", JSON.stringify(clRows));
    cl.echoTx("TU 599");
    clPut(1, "QRZ", clT + CS * 80);
    clRows = cl.rowsText();
    check("CLEAN: the echo is its own row, the next text after it",
      clRows[clRows.length - 2].echo === "TU 599" && clRows[clRows.length - 1].dec1 === "QRZ",
      JSON.stringify(clRows.slice(-2)));
    const clTok = Array.from(clEl.querySelectorAll(".rtty-tape-s1 .rtty-tok"))
      .find(n => n.textContent === "D");
    if (clTok) clTok.click();
    check("CLEAN: a click hands over the whole word, and the pause's rule ended the one before",
      clWord === "DL2XYZ", String(clWord));
    // back to the tape: the same events, laid out by time again
    cl.setClean(false);
    clRows = cl.rowsText();
    check("CLEAN off: the tape is back, with its amber marks",
      !clEl.classList.contains("rtty-tape-clean") && clEl.querySelectorAll(".rtty-diff").length > 0,
      JSON.stringify(clRows.slice(0, 2)));
    cl.setClean(true);
    check("CLEAN on again: the history re-laid as text",
      clEl.classList.contains("rtty-tape-clean") && cl.rowsText()[0].dec1 === "CQ TEST OK1HQA 5NN 1",
      JSON.stringify(cl.rowsText()[0]));
    cl.destroy(); clEl.remove();
    // The scrollback trim drops rows from the top and leaves the rest alone.
    const ctEl = document.body.appendChild(document.createElement("div"));
    const ct = RttyRxLog.create({el: ctEl, maxChars: 200, columnChars: 20, clean: true, onToken: () => {}});
    let ctT = 0;
    const ctFeed = n => { for (let i = 0; i < n; i++) ct.pushChar(i % 5 === 4 ? " " : "E", {stream: 1, t: ctT += CS}); };
    ctFeed(190);
    const keptRow = ctEl.querySelector(".rtty-tape-body .rtty-tape-row:nth-last-child(2)");
    const keptText = keptRow.textContent;
    ctFeed(40);
    check("CLEAN: a trim keeps the remaining rows' nodes and text",
      keptRow.isConnected && keptRow.textContent === keptText && ct.rowsText().length < 12,
      String(ct.rowsText().length));
    ct.destroy(); ctEl.remove();
    // The page's own pill, saved in the store the QRPlog palette shares.
    check("the CLEAN pill starts off", !$("rttyRxClean").classList.contains("active") &&
      !$("rttyRxLog").classList.contains("rtty-tape-clean"));
    $("rttyRxClean").click();
    await sleep(50);
    check("CLEAN switches the page's RX log and is saved",
      $("rttyRxClean").classList.contains("active") && $("rttyRxLog").classList.contains("rtty-tape-clean") &&
        JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).cleanText === true);
    check("and the click does not fold the RX section", $("rttyRxLog").closest("details").open);
    // the palette turning it off in another document
    const shared = JSON.parse(localStorage.getItem("wifilt.data.rtty-settings"));
    shared.cleanText = false;
    localStorage.setItem("wifilt.data.rtty-settings", JSON.stringify(shared));
    window.dispatchEvent(new StorageEvent("storage", {key: "wifilt.data.rtty-settings"}));
    await sleep(50);
    check("the palette's choice reaches the open page",
      !$("rttyRxClean").classList.contains("active") && !$("rttyRxLog").classList.contains("rtty-tape-clean"));
    // The palette also writes the mark frequency the radio answered it. The
    // page saves its own copy whole, so it has to take that over too, or its
    // next unrelated save puts its old value back.
    const markBefore = $("rttyFskMark").value;
    const fromPalette = JSON.parse(localStorage.getItem("wifilt.data.rtty-settings"));
    fromPalette.fskMarkHz = markBefore === "1275" ? 2125 : 1275;
    localStorage.setItem("wifilt.data.rtty-settings", JSON.stringify(fromPalette));
    window.dispatchEvent(new StorageEvent("storage", {key: "wifilt.data.rtty-settings"}));
    await sleep(50);
    check("the palette's mark frequency reaches the open page's SETTINGS",
      $("rttyFskMark").value === String(fromPalette.fskMarkHz), $("rttyFskMark").value);
    $("rttyRxClean").click();
    $("rttyRxClean").click();
    await sleep(50);
    check("and the page's next save keeps it",
      JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).fskMarkHz === fromPalette.fskMarkHz,
      localStorage.getItem("wifilt.data.rtty-settings"));
    fromPalette.fskMarkHz = Number(markBefore);
    localStorage.setItem("wifilt.data.rtty-settings", JSON.stringify(fromPalette));
    window.dispatchEvent(new StorageEvent("storage", {key: "wifilt.data.rtty-settings"}));
    await sleep(50);

    // ---- 9d. a LATE DEC 2 (DeepRTTY on the native builds, 2026-12-04) ------
    // DeepRTTY prints 8-s windows seconds after the air, typically after our
    // TX began. Its characters carry the same t as DEC 1's; they must land on
    // DEC 1's slots however many bursts and echoes came in between.
    {
      const ltEl = document.body.appendChild(document.createElement("div"));
      ltEl.style.width = "900px";
      let ltWord = null;
      const lt = RttyRxLog.create({el: ltEl, maxChars: 4000, columnChars: 20,
        floorRgb: [40, 40, 40], onToken: w => { ltWord = w; }});
      const lp = (stream, text, t0) => Array.from(text).forEach((ch, i) =>
        lt.pushChar(ch, {stream, t: t0 + i * CS, snrDb: 12}));
      const T0 = 50000;
      // DEC 1 live: three receptions, then our TX
      lp(1, "CQ TEST OK1ABC", T0);
      lp(1, "OK1ABC DE DL2XYZ", T0 + 60 * CS);
      lp(1, "DL2XYZ 599 001", T0 + 120 * CS);
      lt.echoTx("TU 599", {t: T0 + 150 * CS});
      // DEC 2: all of it AFTER the echo, plus a word DEC 1 slept through
      lp(2, "CQ TEST OK1ABC", T0);
      lp(2, "OK1ABC DE DL2XYZ", T0 + 60 * CS);
      lp(2, "PA3ZZZ", T0 + 95 * CS);
      lp(2, "DL2XYZ 599 001", T0 + 120 * CS);
      // DEC 1 after the TX
      lp(1, "QRZ", T0 + 155 * CS);
      const txt = r => ({dec1: r.dec1 || "", dec2: r.dec2 || "", echo: r.echo, gap: r.gap});
      let lr = lt.rowsText().map(txt);
      const echoAt = lr.findIndex(r => r.echo === "TU 599");
      const before = lr.slice(0, echoAt).filter(r => r.dec1.trim());
      check("late DEC 2: every row above the echo holds the same text in both columns",
        echoAt > 0 && before.length >= 3 && before.every(r => r.dec1 === r.dec2),
        JSON.stringify(lr));
      check("late DEC 2: nothing of the air before our TX lands below the echo",
        lr.slice(echoAt + 1).every(r => !r.dec2.trim()) && lr[lr.length - 1].dec1 === "QRZ",
        JSON.stringify(lr.slice(echoAt)));
      const pa = lr.findIndex(r => r.dec2.includes("PA3ZZZ"));
      const de = lr.findIndex(r => r.dec1.includes("DE DL2XYZ"));
      const rst = lr.findIndex(r => r.dec1.includes("599"));
      check("late DEC 2: a word only DEC 2 read, in DEC 1's pause, gets its own row in its place, under a rule",
        pa > de && pa < rst && lr[pa].gap && !lr[pa].dec1.trim(), JSON.stringify(lr));
      // the same events re-laid (a width change) give the same tape
      const live = JSON.stringify(lr);
      lt.setDual(false); lt.setDual(true);
      check("late DEC 2: re-laying the tape reproduces it exactly",
        JSON.stringify(lt.rowsText().map(txt)) === live, JSON.stringify(lt.rowsText()));
      lt.destroy(); ltEl.remove();

      // A word DEC 2 was in the middle of when the echo ARRIVED (but which
      // was on the air before it) stays one word for the click.
      const wEl = document.body.appendChild(document.createElement("div"));
      const wl = RttyRxLog.create({el: wEl, maxChars: 500, columnChars: 20, onToken: w => { ltWord = w; }});
      Array.from("AAAA OK1HRA").forEach((ch, i) => wl.pushChar(ch, {stream: 1, t: 1000 + i * CS}));
      Array.from("AAAA OK1").forEach((ch, i) => wl.pushChar(ch, {stream: 2, t: 1000 + i * CS}));
      wl.echoTx("TU", {t: 1000 + 20 * CS});
      Array.from("HRA").forEach((ch, i) => wl.pushChar(ch, {stream: 2, t: 1000 + (8 + i) * CS}));
      const tok = Array.from(wEl.querySelectorAll(".rtty-tape-s2 .rtty-tok")).find(n => n.textContent === "H");
      ltWord = null;
      if (tok) tok.click();
      check("late DEC 2: an echo arriving mid-word does not cut the word", ltWord === "OK1HRA", String(ltWord));
      wl.destroy(); wEl.remove();

      // CLEAN: a late DEC 2 character goes to the row its t falls in, rows back
      // and above the echo -- DEC 1 untouched.
      const cEl = document.body.appendChild(document.createElement("div"));
      const cc = RttyRxLog.create({el: cEl, maxChars: 2000, columnChars: 10, clean: true, onToken: () => {}});
      const cp = (stream, text, t0) => Array.from(text).forEach((ch, i) => cc.pushChar(ch, {stream, t: t0 + i * CS}));
      cp(1, "AAAAAAAAA BBBBBBBBB CCCCCCCCC", 1000);
      cc.echoTx("TU", {t: 1000 + 40 * CS});
      cp(1, "QRZ", 1000 + 45 * CS);
      const dec1Before = cc.rowsText().map(r => r.dec1 || "");
      cp(2, "XYZ", 1000 + 11 * CS);          // during the B row
      const cr = cc.rowsText().map(r => ({dec1: r.dec1 || "", dec2: r.dec2 || "", echo: r.echo}));
      const xyz = cr.findIndex(r => r.dec2.includes("XYZ"));
      check("CLEAN late DEC 2: into the row its t falls in, above the echo, DEC 1 untouched",
        xyz >= 0 && cr[xyz].dec1.includes("B") && xyz < cr.findIndex(r => r.echo === "TU") &&
          JSON.stringify(cr.map(r => r.dec1)) === JSON.stringify(dec1Before),
        JSON.stringify(cr));
      cc.destroy(); cEl.remove();
    }

    // ---- 10. squelch in dB above the noise, USOS switch, v1 migration -----
    // The page booted from a v1 store with squelchThreshold 40 (a raw
    // magnitude). 40 dB would be a nonsense level on the new scale; the
    // migration keeps only "it was on" and lands on the 3 dB default.
    const sq = $("rttySquelchInput");
    check("the squelch slider runs 1..10 dB above the noise",
      sq.min === "1" && sq.max === "10", sq.min + ".." + sq.max);
    check("a v1 squelch level migrates to the 3 dB default, still on",
      $("rttySquelch").textContent === "SQL 3 dB" && sq.value === "3",
      $("rttySquelch").textContent + " / slider " + sq.value);
    check("USOS starts on for a store that never had the field",
      $("rttyUsos").checked === true);
    $("rttyUsos").click();
    await sleep(80);
    const afterUsos = JSON.parse(localStorage.getItem("wifilt.data.rtty-settings"));
    check("unticking USOS is saved, with the store now on schema v2",
      afterUsos.usos === false && afterUsos.v === 2 && !("squelchThreshold" in afterUsos),
      JSON.stringify(afterUsos));
    $("rttyUsos").click();
    sq.value = "6";
    sq.dispatchEvent(new Event("input"));
    await sleep(80);
    check("the slider sets the level and the header pill follows",
      $("rttySquelch").textContent === "SQL 6 dB" &&
        JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).squelchDb === 6,
      $("rttySquelch").textContent);
    $("rttySquelch").click();
    await sleep(80);
    check("the pill turns squelch off (0) without losing the level",
      $("rttySquelch").textContent === "SQL OFF" && sq.value === "6" &&
        JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).squelchDb === 0,
      $("rttySquelch").textContent + " / slider " + sq.value);
    $("rttySquelch").click();
    await sleep(80);
    check("and back on at the same level", $("rttySquelch").textContent === "SQL 6 dB",
      $("rttySquelch").textContent);
    check("the second decoder is on by default", $("rttySecondDecoder").checked === true);
    $("rttySecondDecoder").click();
    await sleep(80);
    check("unticking it turns the page's RX log into one column, and is saved",
      $("rttyRxLog").classList.contains("rtty-tape-single") &&
        JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).secondDecoder === false);
    $("rttySecondDecoder").click();
    await sleep(80);
    check("ticking it back brings the two columns back",
      !$("rttyRxLog").classList.contains("rtty-tape-single") &&
        JSON.parse(localStorage.getItem("wifilt.data.rtty-settings")).secondDecoder === true);
    check("the squelch-open marker is gone from SETTINGS",
      !$("rttySquelchNewlineEnabled") &&
        !("squelchNewlineEnabled" in JSON.parse(localStorage.getItem("wifilt.data.rtty-settings"))));
    // ---- TrxNet text stream (rtty_stream.h, grilled 2026-09-25) -----------
    check("the TrxNet stream switch starts off, as the firmware stores it",
      $("rttyStreamEnabled").checked === false && $("rttyStreamSubs").textContent === "");
    $("rttyStreamEnabled").click();
    await sleep(400);
    const streamPosts = await (await fetch("/rtty-stream-posts")).json();
    check("ticking it stores it in the firmware", streamPosts.join() === "rttyStream=1", streamPosts.join());
    check("and names who is listening", /Listening: RTY\\.fe \\(61 s\\)/.test($("rttyStreamSubs").textContent),
      $("rttyStreamSubs").textContent);
    $("rttyStreamEnabled").click();
    await sleep(400);
    check("unticking it stores that too and clears the line",
      (await (await fetch("/rtty-stream-posts")).json()).join() === "rttyStream=1,rttyStream=0" &&
        $("rttyStreamSubs").textContent === "");

    // The feed: batched, one frame per 500 ms at most, straight onto the socket.
    const frames = [];
    const fakeSession = {hello: {streamId: 1}, sendControl: m => frames.push(m)};
    let feedSession = fakeSession;
    const feed = RttyStreamFeed.create({session: () => feedSession});
    "CQ TEST".split("").forEach(ch => feed.push(1, ch));
    feed.push(2, "C"); feed.push(2, "Q");
    await sleep(100);
    check("the feed does not send each character on its own", frames.length === 0, JSON.stringify(frames));
    await sleep(550);
    check("it sends both decoders' text in one rtty.stream frame",
      frames.length === 1 && frames[0].type === "rtty.stream" && frames[0].r1 === "CQ TEST" && frames[0].r2 === "CQ",
      JSON.stringify(frames));
    await sleep(600);
    check("and nothing when nothing was decoded", frames.length === 1);
    feedSession = null;
    feed.push(1, "X");
    await sleep(600);
    feedSession = fakeSession;
    feed.push(1, "Y");
    await sleep(600);
    check("text from while the socket was gone is dropped, not sent late",
      frames.length === 2 && frames[1].r1 === "Y", JSON.stringify(frames));

    // The TX side: the text rides tx.prepare, so the firmware publishes it only
    // once it accepts the transmission. JS8's prepare stays exactly as it was.
    const prepared = [];
    const probe = {hello: {streamId: 1}, drained: new Set(), pendingPrepare: new Map(),
      readyTimeoutMs: 1e9, wallNow: () => 0, abort() {}, sendControl: m => prepared.push(m)};
    const prep = Js8Aud1Transport.Aud1WebSocketSession.prototype.prepare;
    prep.call(probe, 5, {slotUtcMs: 1, prebufferSamples: 10, packetMs: 20, samples: 10, packets: 1,
      rttyText: "\\r\\nCQ "});
    prep.call(probe, 6, {slotUtcMs: 1, prebufferSamples: 10, packetMs: 20, samples: 10, packets: 1});
    check("tx.prepare carries rttyText when given", prepared[0].rttyText === "\\r\\nCQ ", JSON.stringify(prepared[0]));
    check("and has no such field for JS8/WSPR", !("rttyText" in prepared[1]), JSON.stringify(prepared[1]));
    const afskPrepared = [];
    const afsk = RttyAfskTx.create({
      session: () => ({hello: {streamId: 1}, prepare: (id, meta) => { afskPrepared.push(meta); return Promise.reject(new Error("stop here")); }}),
      settings: () => ({toneHz: 1500, txPolarity: "normal"}),
    });
    await afsk.start("\\r\\nTU 73 ").catch(() => {});
    check("the AFSK transmitter names its text in tx.prepare",
      afskPrepared.length === 1 && afskPrepared[0].rttyText === "\\r\\nTU 73 ", JSON.stringify(afskPrepared));

    check("nothing on the way threw", bootErrors.length === 0, bootErrors.join(" | "));
  } catch (error) {
    check("the test script ran to the end", false, String(error && error.stack || error));
  }

  await fetch("/result", {method: "POST", body: JSON.stringify({checks})});
})();
`;

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  chrome = spawn("google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--window-size=1280,900",
    `http://127.0.0.1:${port}/rtty.html`,
  ], {stdio: ["ignore", "ignore", "pipe"]});
  let chromeErrors = "";
  chrome.stderr.on("data", chunk => { chromeErrors += chunk; });
  chrome.on("error", error => finish({checks: [["chrome started", false, error.message]]}));
  chrome.on("close", code => {
    if (!finished) finish({checks: [["chrome stayed up", false,
      `exit ${code} ${chromeErrors.slice(-400)}`]]});
  });
  timer = setTimeout(() => finish({checks: [["the page reported within the timeout", false,
    "no /result was posted"]]}), 90000);
});

process.on("SIGINT",  () => finish({checks: [["interrupted", false, "SIGINT"]]}));
process.on("SIGTERM", () => finish({checks: [["interrupted", false, "SIGTERM"]]}));

// The fixture wraps rtty.html on the way out: an error collector BEFORE every
// other script (so a boot-time throw is caught, not missed), and the test
// script after them. The page under test is otherwise byte-identical.
const ERROR_COLLECTOR = `
// A store as the page wrote it before schema v2 (docs/rtty-implementace.md
// §20): squelch as a raw Goertzel magnitude, no USOS field. Seeded before any
// page script runs, so the boot has to migrate it -- section 10 checks that.
localStorage.setItem("wifilt.data.rtty-settings", JSON.stringify({v: 1, toneHz: 1500,
  reverse: false, squelchThreshold: 40, rfPercent: null, txPolarity: "normal",
  afcEnabled: false, afcRateHzPerChar: 60, afcMaxDeviationHz: 60,
  squelchNewlineEnabled: false, fskMarkHz: 2125}));
window.__rttySmokeErrors = [];
window.addEventListener("error", e =>
  window.__rttySmokeErrors.push(String((e.error && e.error.stack) || e.message)));
window.addEventListener("unhandledrejection", e =>
  window.__rttySmokeErrors.push("unhandled rejection: " + String(e.reason)));
`;
const originalReadFileSync = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  const content = originalReadFileSync.call(fs, file, ...rest);
  if (typeof file === "string" && file.endsWith("rtty.html")) {
    const text = content.toString();
    const head = text.replace("<head>", `<head>\n<script>${ERROR_COLLECTOR}</script>`);
    return Buffer.from(`${head}\n<script>${PAGE_SCRIPT}</script>\n`);
  }
  return content;
};
