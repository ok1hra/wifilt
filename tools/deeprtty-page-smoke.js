#!/usr/bin/env node
"use strict";

// DEC 2 = DeepRTTY in a real browser (rtty-dec2.js + the native-only assets),
// three page loads in one headless Chrome:
//
//   1. native: /health.json says deepRtty -- the template's scripts load, the
//      Web Worker fetches the real 5.2 MB weights, DEC 2 becomes DeepRTTY and
//      reads WIFILT's own Encoder audio, the flush (our TX) delivers the tail;
//   2. native, weights missing (404): DEC 2 falls back to the classic decoder,
//      says why, and the classic decoder reads the same audio;
//   3. the box: no deepRtty in /health.json -- DEC 2 stays classic and the
//      page never asks for anything named deeprtty*.
//
// The test page carries rtty.html's own <template id="deepRttyScripts">, so a
// template that names a wrong file fails here, not at the radio.
//
//   node tools/deeprtty-page-smoke.js
//   DEEPRTTY_SMOKE_MINIFIED=1 node tools/deeprtty-page-smoke.js   (the *.js.min that ship)

const http = require("http"), fs = require("fs"), path = require("path");
const {spawn} = require("child_process");

const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const mime = {".html": "text/html", ".js": "application/javascript", ".bin": "application/octet-stream"};

const template = (fs.readFileSync(path.join(data, "rtty.html"), "utf8")
  .match(/<template id="deepRttyScripts">[\s\S]*?<\/template>/) || [""])[0];

let phase = 1, finished = false, chrome = null, timer = null;
const requested = {1: [], 2: [], 3: []};
const allChecks = [];

function finish(extra) {
  if (finished) return;
  finished = true;
  if (timer) clearTimeout(timer);
  if (chrome) {
    chrome.kill("SIGTERM");
    setTimeout(() => chrome && chrome.kill("SIGKILL"), 2000).unref();
  }
  const checks = allChecks.concat(extra || []);
  let failed = 0;
  for (const [name, ok, detail] of checks) {
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : "FAIL  "}${name}${detail ? `  -- ${detail}` : ""}`);
  }
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
  setTimeout(() => process.exit(failed ? 1 : 0), 150).unref();
}

const PAGE = phaseNo => `<!DOCTYPE html><html><head><meta charset="utf-8">
<script>window.__errors = []; addEventListener("error", e => __errors.push(String(e.message)));
addEventListener("unhandledrejection", e => __errors.push("rejection: " + String(e.reason)));</script>
<script src="/rtty-codec.js"></script>
<script src="/rtty-dec2.js"></script>
${template}
</head><body><script>
(async function () {
  const PHASE = ${phaseNo};
  const checks = [];
  const check = (name, ok, detail) => checks.push(["[" + PHASE + "] " + name, !!ok, detail || ""]);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (cond, ms) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await sleep(50); return cond(); };
  try {
    const RATE = 8000;
    const d2 = new RttyCodec.Decoder(RATE, {toneHz: 1500, squelchDb: 0, bitDecision: "integrate", dpll: true});
    let clock = 0, kind = "classic";
    const chars = [], status = [];
    const dec2 = RttyDec2.create({
      decoder2: d2, clock: () => clock, toneHz: () => 1500, centreHz: () => 0,
      reversed: () => false, usos: () => true,
      onChar: (ch, meta) => chars.push({ch, t: meta.t}),
      onKind: k => { kind = k; }, onStatus: (text, bad) => status.push([text, bad]),
    });
    // the station: 1 s of idle mark around the text, a little noise
    const MSG = "CQ TEST DE OK1HRA OK1HRA K";
    const pcm = new RttyCodec.Encoder(RATE, {toneHz: 1500, amplitude: 0.5}).encode(MSG);
    const x = new Float32Array(RATE + pcm.length + RATE);
    let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000 - 0.5; };
    // a real band has noise; DeepRTTY's normalisation keys off it (in near
    // silence it loses the first character after the idle)
    for (let i = 0; i < x.length; i++) x[i] = 0.3 * rnd() + (i >= RATE && i < RATE + pcm.length ? pcm[i - RATE] / 32768 : 0);
    const feed = async () => {
      for (let i = 0; i < x.length; i += 160) {
        const chunk = x.subarray(i, i + 160);
        dec2.push(chunk);
        clock += chunk.length;
        if (i % 16000 === 0) await sleep(0);
      }
    };
    const read = () => chars.map(c => c.ch).join("").replace(/\\s+/g, " ").trim();

    if (PHASE === 1) {
      await until(() => kind === "deep", 10000);
      check("DEC 2 becomes DeepRTTY where /health.json says so", kind === "deep",
        JSON.stringify(status));
      check("the template's scripts are in", typeof DeepRtty === "object" && typeof RttyDeepStream === "object");
      await until(() => status.some(s => /a window/.test(s[0])) || status.some(s => /network/.test(s[0])), 3000);
      await feed();
      dec2.flush();                      // our TX begins: read the rest now
      await until(() => read().endsWith("K") || status.some(s => s[1]), 60000);
      check("it reads the station, the tail delivered by the flush", read() === MSG, read());
      check("its state line names the time a window takes",
        status.length && /DeepRTTY: [0-9.]+ s a window/.test(status[status.length - 1][0]) && !status[status.length - 1][1],
        JSON.stringify(status.slice(-2)));
      check("the classic decoder was not fed meanwhile", d2.totalSamples === 0, String(d2.totalSamples));
    } else if (PHASE === 2) {
      await until(() => status.some(s => s[1]), 15000);
      check("missing weights: DEC 2 falls back to the classic decoder and says why",
        kind === "classic" && status.some(s => s[1] && /DeepRTTY off .*404.*classic/.test(s[0])),
        JSON.stringify(status));
      await feed();
      check("and the classic decoder reads the station", read().includes("OK1HRA OK1HRA"), read());
    } else {
      await sleep(1500);
      check("the box: DEC 2 stays the classic decoder, no state line",
        kind === "classic" && status.length === 0 && typeof DeepRtty === "undefined", JSON.stringify(status));
      await feed();
      check("and it reads the station", read().includes("OK1HRA OK1HRA"), read());
    }
    check("nothing threw", __errors.length === 0, __errors.join(" | "));
  } catch (error) {
    check("the test script ran to the end", false, String(error && error.stack || error));
  }
  await fetch("/result?phase=" + PHASE, {method: "POST", body: JSON.stringify({checks})});
  if (PHASE < 3) location.href = "/t.html?phase=" + (PHASE + 1);
})();
</script></body></html>`;

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://fixture");
  if (url.pathname === "/t.html") {
    phase = Number(url.searchParams.get("phase") || 1);
    response.writeHead(200, {"Content-Type": "text/html", "Cache-Control": "no-store"});
    return response.end(PAGE(phase));
  }
  requested[phase].push(url.pathname);
  if (url.pathname === "/result" && request.method === "POST") {
    let body = "";
    request.on("data", c => body += c);
    request.on("end", () => {
      response.writeHead(204).end();
      allChecks.push(...JSON.parse(body).checks);
      if (Number(url.searchParams.get("phase")) === 3) {
        const asked = requested[3].filter(p => /deeprtty/.test(p));
        finish([["[3] the box never asks for deeprtty*", asked.length === 0, asked.join(" ")],
          ["[1] the worker and the weights were fetched", requested[1].includes("/deeprtty-worker.js") &&
            requested[1].includes("/deeprtty.bin"), requested[1].filter(p => /deeprtty/.test(p)).join(" ")]]);
      }
    });
    return;
  }
  if (url.pathname === "/health.json") {
    response.writeHead(200, {"Content-Type": "application/json", "Cache-Control": "no-store"});
    return response.end(JSON.stringify(phase === 3 ? {platform: "esp32"} : {platform: "linux", deepRtty: true}));
  }
  if (phase === 2 && url.pathname === "/deeprtty.bin") return response.writeHead(404).end("not found");
  let file = path.join(data, path.basename(url.pathname));
  if (process.env.DEEPRTTY_SMOKE_MINIFIED === "1" && file.endsWith(".js") && fs.existsSync(file + ".min"))
    file += ".min";
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    response.writeHead(200, {"Content-Type": mime[path.extname(url.pathname)] || "text/plain", "Cache-Control": "no-store"});
    return response.end(fs.readFileSync(file));
  }
  response.writeHead(404).end("not found");
});

server.listen(0, "127.0.0.1", () => {
  const port = server.address().port;
  chrome = spawn("google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-proxy-server", "--window-size=800,600", `http://127.0.0.1:${port}/t.html?phase=1`,
  ], {stdio: ["ignore", "ignore", "pipe"]});
  let chromeErrors = "";
  chrome.stderr.on("data", chunk => { chromeErrors += chunk; });
  chrome.on("error", error => finish([["chrome started", false, error.message]]));
  chrome.on("close", code => {
    if (!finished) finish([["chrome stayed up", false, `exit ${code} ${chromeErrors.slice(-400)}`]]);
  });
  timer = setTimeout(() => finish([["all three phases reported within the timeout", false,
    `phase ${phase}`]]), 180000);
});

process.on("SIGINT", () => finish([["interrupted", false, "SIGINT"]]));
process.on("SIGTERM", () => finish([["interrupted", false, "SIGTERM"]]));
