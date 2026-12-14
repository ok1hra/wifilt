// PAT over OHF without a radio: two OHF link engines on the simulated channel
// (tools/ohf-link-sim.js), each with the page's PatLink adapter
// (data/ohf-pat-link.js) loaded against a stand-in of the OHF page, and PAT's
// B2F sessions (data/pat-b2f.js) on top -- the way data/pat.js drives them.
//
//   node tools/ohf-pat-test.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const {Sim} = require(path.join(ROOT, "tools/ohf-link-sim.js"));
const B2F = require(path.join(ROOT, "data/pat-b2f.js"));
const LINK_SRC = fs.readFileSync(path.join(ROOT, "data/ohf-pat-link.js"), "utf8");

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failures++;
}

// One station: the engine from the simulator, the page stand-in, the adapter.
function station(sim, call, opts) {
  const st = sim.add(call, Object.assign({acceptInboundConnects: true}, opts || {}));
  const pageStream = [];                      // what the page itself gets of stream 5
  const prevStreamData = st.engine.on.streamData;
  st.engine.on.streamData = (sid, off, chunk, fin) => { if (sid === 5) pageStream.push(chunk); return prevStreamData(sid, off, chunk, fin); };
  const logs = [];
  const handlers = [];
  const ctx = {
    document: {readyState: "complete"},
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    Uint8Array,
    console,
  };
  ctx.window = ctx;
  ctx.OhfHostLink = {
    attach(h) { handlers.push(h); if (h.onEngine) h.onEngine(st.engine); return () => {}; },
    engine: () => st.engine,
    log: (text, kind) => logs.push(`${kind || ""} ${text}`),
  };
  ctx.OhfPage = {
    state: {myCall: call, myGrid: "JO70"},
    txBlockingReason: () => st.txBlocked || "",
    connectPeer: peer => { st.engine.connect(peer); return ""; },
  };
  vm.createContext(ctx);
  vm.runInContext(LINK_SRC, ctx, {filename: "ohf-pat-link.js"});
  st.link = ctx.PatLink;
  st.lines = []; st.patEvents = [];
  st.link.on("line", l => st.lines.push(l));
  st.link.on("event", e => st.patEvents.push(e));
  st.pageStream = pageStream; st.logs = logs;
  return st;
}

const mk = (from, to, subject, body, files) => B2F.buildMessage({from, to: [to], subject, body, files});

async function exchange() {
  const sim = new Sim();
  const a = station(sim, "OK1AAA"), b = station(sim, "OK1BBB");
  check("adapter: PatLink is there, OHF, ready", a.link && a.link.name === "OHF" && a.link.ready() && a.link.idle());
  let seed = 7;
  const att = Uint8Array.from({length: 1200}, () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed >>> 24; });
  const box = {
    OK1AAA: {out: [mk("OK1AAA", "OK1BBB", "Test 1", "First message over OHF.\n"), mk("OK1AAA", "OK1BBB", "Příloha", "S přílohou.\n", [{name: "data.bin", data: att}])], inbox: [], sent: []},
    OK1BBB: {out: [mk("OK1BBB", "OK1AAA", "Re: Test 1", "Got it, 73.\n".repeat(20))], inbox: [], sent: []},
  };
  const results = {};
  const start = (st, me, peer, master) => {
    const l = st.link;
    const s = new B2F.Session({mycall: me, targetcall: peer, locator: "JO70", master, ua: {name: "WIFILT", version: "test"},
      write: bytes => l.send(bytes),
      outbound: fw => box[me].out.filter(m => !box[me].sent.includes(m.mid) && B2F.deliverable(B2F.parseMessage(m.bytes), fw))
        .map(m => ({mid: m.mid, subject: B2F.parseMessage(m.bytes).subject, bytes: m.bytes})),
      inboundAnswer: p => (box[me].inbox.some(m => m.mid === p.mid) ? "-" : "+"),
      inbound: msg => { box[me].inbox.push(msg); },
      sent: mid => box[me].sent.push(mid),
      log: process.env.VERBOSE ? (t, d) => console.log(`  [${me} ${d}] ${t}`) : undefined});
    l.tapData(bytes => s.feed(bytes));
    l.on("line", line => { if (line === "DISCONNECTED") s.close("the link closed"); });
    s.run().then(r => { results[me] = r; }, e => { results[me] = e; });
    return s;
  };
  // pat.js: the caller starts its session (client) on CONNECTED; the station
  // that was called answers as B2F master.
  a.link.on("line", line => { if (line.startsWith("CONNECTED ")) start(a, "OK1AAA", "OK1BBB", false); });
  b.link.on("line", line => {
    if (!line.startsWith("CONNECTED ")) return;
    const [, caller, callee] = line.split(/\s+/);
    if (callee === "OK1BBB") start(b, "OK1BBB", caller, true);
  });
  a.link.connect("OK1AAA", "OK1BBB", "p2p");
  await sim.run(600, () => results.OK1AAA && results.OK1BBB);
  const ok = r => r && !(r instanceof Error);
  check("connect: both sides see CONNECTED caller callee", a.lines[0] === "CONNECTED OK1AAA OK1BBB" && b.lines[0] === "CONNECTED OK1AAA OK1BBB",
    `${a.lines[0]} / ${b.lines[0]}`);
  check("both B2F sessions finish", ok(results.OK1AAA) && ok(results.OK1BBB),
    [results.OK1AAA, results.OK1BBB].map(r => (r instanceof Error ? r.message : r ? `sent ${r.sent.length} recv ${r.received.length}` : "unfinished")).join(" / "));
  check("A's two messages arrive at B intact", box.OK1BBB.inbox.length === 2 && box.OK1BBB.inbox[1].subject === "Příloha" &&
    Buffer.compare(Buffer.from(box.OK1BBB.inbox[1].files[0].data), Buffer.from(att)) === 0);
  check("B's reply arrives at A", box.OK1AAA.inbox.length === 1 && box.OK1AAA.inbox[0].body === "Got it, 73.\r\n".repeat(20));
  check("stream 5 stays with PAT while it owns the link", a.pageStream.length === 0 && b.pageStream.length === 0,
    `${a.pageStream.length} / ${b.pageStream.length} chunks reached the page`);
  check("the link's bit rate is known while it is up", a.link.linkBps() > 0, `${a.link.linkBps()} bit/s`);
  // pat.js: the caller closes the link once its session is done.
  a.link.tapData(null); b.link.tapData(null);
  a.link.disconnect();
  await sim.run(60, () => a.link.idle() && b.link.idle());
  check("the link closes; both sides see DISCONNECTED", a.link.idle() && b.link.idle() &&
    a.lines.includes("DISCONNECTED") && b.lines.includes("DISCONNECTED"));
  check("no failure event on a good exchange", a.patEvents.length === 0, JSON.stringify(a.patEvents));
}

async function noAnswer() {
  const sim = new Sim();
  const a = station(sim, "OK1AAA"), b = station(sim, "OK1BBB");
  sim.offAir.add("OK1BBB");
  a.link.connect("OK1AAA", "OK1BBB", "p2p");
  await sim.run(300, () => a.patEvents.length > 0);
  check("no answer: an event, then DISCONNECTED", a.patEvents.length === 1 && (a.patEvents[0] === "unableToConnect" || a.patEvents[0].failed) && a.lines.includes("DISCONNECTED"),
    JSON.stringify(a.patEvents));
  void b;
}

async function txBlocked() {
  const sim = new Sim();
  const a = station(sim, "OK1AAA");
  a.txBlocked = "the radio is not connected";
  a.link.connect("OK1AAA", "OK1BBB", "p2p");
  await new Promise(r => setTimeout(r, 5));
  check("TX blocked: the call fails with the page's reason and nothing is sent",
    a.patEvents.length === 1 && a.patEvents[0].failed === "the radio is not connected" && a.engine.state === "IDLE" && a.txLog.length === 0);
}

async function streamWithoutPat() {
  const sim = new Sim();
  const a = station(sim, "OK1AAA"), b = station(sim, "OK1BBB");
  a.engine.connect("OK1BBB");
  await sim.run(30, () => a.engine.state === "CONNECTED" && b.engine.state === "CONNECTED");
  a.engine.openStream(5, {name: "winlink-b2f", compressible: true, urgent: false});
  a.engine.sendStreamData(5, new TextEncoder().encode("hello\r"), {compressible: true});
  await sim.run(30, () => b.pageStream.length > 0);
  check("without a PAT exchange stream 5 still reaches the page", b.pageStream.length > 0);
}

(async () => {
  await exchange();
  await noAnswer();
  await txBlocked();
  await streamWithoutPat();
  console.log(failures ? `\n${failures} FAILED` : "\nall passed");
  process.exit(failures ? 1 : 0);
})();
