#!/usr/bin/env node
"use strict";

// The log's exchange types (NONE / NR / NR+UTC / NR+LOC / STATIC and, since
// 2026-12, NR+TEXT / CQ ZONE / GRID4 and "Send RST" off) from the stored string
// to what is keyed and what is exported.
//
// Runs in node without a browser: data/log-export.js is pure, and the LogMacros
// IIFE plus sentExchangeFor() are cut out of data/log.js as they stand and run
// in a sandbox -- this exercises the shipped code, not a copy of it.
//
//   node tools/log-exchange-test.js

const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.resolve(__dirname, "..");

let failed = 0, passed = 0;
function check(name, got, want) {
  if (got === want) { passed++; return; }
  failed++;
  console.error("FAIL: " + name + "\n  want: " + JSON.stringify(want) + "\n  got:  " + JSON.stringify(got));
}
function checkRe(name, got, re) {
  if (re.test(got)) { passed++; return; }
  failed++;
  console.error("FAIL: " + name + "\n  want: " + re + "\n  got:  " + JSON.stringify(got));
}

const ctx = { console, fetch: () => Promise.reject(new Error("no network in tests")) };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, "data/log-export.js"), "utf8"), ctx, { filename: "log-export.js" });

const logJs = fs.readFileSync(path.join(root, "data/log.js"), "utf8");
const mStart = logJs.lastIndexOf("/**", logJs.indexOf(" * log-macros.js"));
const mEnd   = logJs.indexOf("}(window));", mStart) + "}(window));".length;
if (mStart < 0 || mEnd <= mStart) { console.error("FAIL: LogMacros markers not found in data/log.js"); process.exit(1); }
vm.runInContext(logJs.slice(mStart, mEnd), ctx, { filename: "log.js(LogMacros)" });

const sStart = logJs.indexOf("function sentExchangeFor(");
const sEnd   = logJs.indexOf("\n}\n", sStart) + 3;
if (sStart < 0) { console.error("FAIL: sentExchangeFor not found in data/log.js"); process.exit(1); }
vm.runInContext("function utcHHMM() { return '1430'; }\n" + logJs.slice(sStart, sEnd), ctx,
                { filename: "log.js(sentExchangeFor)" });

const X = ctx.LogExport, M = ctx.LogMacros;

// ── 1. The stored string, both ways ─────────────────────────────────────────
const cases = [
  ["", "", ""], ["NR", "NR", ""], ["NRUTC", "NRUTC", ""], ["NRLOC", "NRLOC", ""],
  ["14", "STATIC", "14"], ["SK1", "STATIC", "SK1"], ["DAN OK", "STATIC", "DAN OK"],
  ["NRTXT:15", "NRTXT", "15"], ["NRTXT:DAN STASTNY NOVY ROK", "NRTXT", "DAN STASTNY NOVY ROK"],
  ["CQZ", "CQZ", ""], ["CQZ:05 MA", "CQZ", "05 MA"], ["LOC4", "LOC4", ""],
];
for (const [de, type, text] of cases) {
  const s = X.parseExchange(de);
  check("parse " + JSON.stringify(de) + " type", s.type, type);
  check("parse " + JSON.stringify(de) + " text", s.text, text);
  check("encode back " + JSON.stringify(de), X.encodeExchange(s.type, s.text), de);
}
check("parse undefined", X.parseExchange(undefined).type, "");
check("STATIC empty = NONE", X.encodeExchange("STATIC", "  "), "");
check("NR+TEXT empty = NR", X.encodeExchange("NRTXT", ""), "NR");
check("cqZoneText 5", X.cqZoneText(5), "05");
check("cqZoneText bad", X.cqZoneText(0), "");

// ── 2. Parts ────────────────────────────────────────────────────────────────
const o = { serial: 7, utc: "1430", myLocator: "jo70fd", myZone: "15" };
const parts = (de) => X.exchangeParts(X.parseExchange(de), o).join("|");
check("parts NR", parts("NR"), "007");
check("parts NRUTC", parts("NRUTC"), "007|1430");
check("parts NRLOC", parts("NRLOC"), "007|JO70FD");
check("parts NRTXT", parts("NRTXT:DAN HNY"), "007|DAN HNY");
check("parts CQZ auto", parts("CQZ"), "15");
check("parts CQZ override", parts("CQZ:05 MA"), "05 MA");
check("parts LOC4", parts("LOC4"), "JO70");
check("parts STATIC", parts("45"), "45");
check("parts NONE", parts(""), "");

// ── 3. What is keyed ────────────────────────────────────────────────────────
function mctx(de, extra) {
  const s = X.parseExchange(de);
  return Object.assign({
    mode: "RTTY", freqHz: 14085000, stationCall: "OK1HRA", call: "W1AW",
    exchangeType: s.type || "STATIC", exchangeText: s.text,
    exchange: s.type === "STATIC" ? s.text : "",
    noRst: false, myZone: "15", rstSent: "599", qsoNumber: 1, prevQsoNumber: 1,
    myLocator: "JO70FD", cwAbbrev: true,
  }, extra || {});
}
const key = (type, de, extra) => M.buildMacro(type, mctx(de, extra));

// RTTY: the old four unchanged
check("RTTY NR",      key("TXEXCH", "NR"),  "\r\n W1AW W1AW 599-001 599-001");
check("RTTY STATIC",  key("TXEXCH", "45"),  "\r\n W1AW W1AW 599-45 599-45");
check("RTTY NONE",    key("TXEXCH", ""),    "\r\n W1AW W1AW 599 599");
checkRe("RTTY NRUTC", key("TXEXCH", "NRUTC"), /^\r\n W1AW W1AW 599-001-\d{4} 599-001-\d{4}$/);
// RTTY: new
check("RTTY CQZ (OK DX RTTY)",  key("TXEXCH", "CQZ"),        "\r\n W1AW W1AW 599-15 599-15");
check("RTTY CQZ override",      key("TXEXCH", "CQZ:05 MA"),  "\r\n W1AW W1AW 599-05 MA 599-05 MA");
check("RTTY NR+TEXT (VOLTA)",   key("TXEXCH", "NRTXT:15"),   "\r\n W1AW W1AW 599-001-15 599-001-15");
check("RTTY GRID4 no RST (Makrothen)", key("TXEXCH", "LOC4", { noRst: true }), "\r\n W1AW W1AW JO70 JO70");
check("RTTY NR no RST (BARTG Sprint)", key("TXEXCH", "NR", { noRst: true }),   "\r\n W1AW W1AW 001 001");
check("RTTY STATIC no RST (NAQP)",     key("TXEXCH", "DAN", { noRst: true }),  "\r\n W1AW W1AW DAN DAN");
check("RTTY S&P prev NR+TEXT", key("TXEXCHSP2", "NRTXT:15", { qsoNumber: 8, prevQsoNumber: 7 }),
      "\r\n W1AW W1AW 599-007-15 599-007-15");
check("RTTY TU unaffected by no RST", key("TU", "NR", { noRst: true }), "W1AW tu OK1HRA");

// CW
const cwNr = key("TXEXCH", "NR", { mode: "CW" });
check("CW NR unchanged", cwNr, "W1AW 5nn TT1");
check("CW CQZ",          key("TXEXCH", "CQZ", { mode: "CW" }),        "W1AW 5nn 15");
check("CW NR+TEXT",      key("TXEXCH", "NRTXT:15", { mode: "CW" }),   "W1AW 5nn TT1 15");
check("CW NR no RST",    key("TXEXCH", "NR", { mode: "CW", noRst: true }), "W1AW TT1");
check("CW S&P no RST, no leading space", key("TXEXCHSP", "NR", { mode: "CW", noRst: true }), "TT1");
checkRe("CW NRUTC no RST keeps the dash", key("TXEXCH", "NRUTC", { mode: "CW", noRst: true }), /^W1AW TT1-[0-9TN]{4}$/i);

// JTTY
check("JTTY NR",          key("TXEXCH", "NR", { mode: "USB-D", _dataAsJtty: true }),  "W1AW 599 001");
check("JTTY CQZ",         key("TXEXCH", "CQZ", { mode: "USB-D", _dataAsJtty: true }), "W1AW 599 15");
check("JTTY NR no RST",   key("TXEXCH", "NR", { mode: "USB-D", _dataAsJtty: true, noRst: true }), "W1AW 001");

// ── 4. What the QSO records as sent ─────────────────────────────────────────
ctx.LogMacros = M;
const sent = (de, extra, type) => {
  const r = ctx.sentExchangeFor(mctx(de, extra), type || "TXEXCH");
  return r.text + "#" + r.serial;
};
check("sent NR",       sent("NR", { qsoNumber: 12 }), "012#12");
check("sent NRUTC",    sent("NRUTC"),   "001 1430#1");
check("sent CQZ",      sent("CQZ"),     "15#null");
check("sent NR+TEXT",  sent("NRTXT:15"), "001 15#1");
check("sent GRID4",    sent("LOC4"),    "JO70#null");
check("sent NONE",     sent(""),        "#null");
check("sent prev NR",  sent("NR", { qsoNumber: 8, prevQsoNumber: 7 }, "TXEXCHSP2"), "007#7");
check("sent CW NR on 6m carries the locator", sent("NR", { mode: "CW", freqHz: 50100000 }), "001 JO70FD#1");

// ── 5. ADIF ─────────────────────────────────────────────────────────────────
const q0 = { frequencyHz: 14085000, qsoDateUtc: "2026-12-19", timeOnUtc: "00:12", call: "W1AW",
             mode: "RTTY", rstSent: "599", rstReceived: "599", qsoNumber: 3 };
const adif = (q) => X.qsoToAdif(Object.assign({}, q0, q), "OK1HRA", "JO70FD");
const a1 = adif({ exchangeSent: "15", exchangeReceived: "05" });
check("ADIF zone log: no STX", /<STX:/.test(a1), false);
checkRe("ADIF STX_STRING", a1, /<STX_STRING:2>15 /);
checkRe("ADIF SRX numeric", a1, /<SRX:2>05 <SRX_STRING:2>05 /);
const a2 = adif({ exchangeSent: "007", serialSent: 7, exchangeReceived: "599 MA" });
checkRe("ADIF STX from serialSent", a2, /<STX:3>007 <STX_STRING:3>007 /);
check("ADIF state is no SRX", /<SRX:/.test(a2), false);
checkRe("ADIF SRX_STRING keeps it all", a2, /<SRX_STRING:6>599 MA /);
const a3 = adif({ exchangeReceived: "123" });
checkRe("ADIF old QSO keeps STX = qsoNumber", a3, /<STX:3>003 <RST_RCVD/);

// ── 6. Cabrillo ─────────────────────────────────────────────────────────────
const okdx = { contestName: "OK DX RTTY", stationCall: "ok1hra", defaultExchange: "CQZ", myLocator: "JO70FD" };
const cab1 = X.cabrilloFromQsos([
  Object.assign({}, q0, { call: "W1AW",   exchangeSent: "15", exchangeReceived: "05" }),
  Object.assign({}, q0, { call: "JA1ABC", exchangeSent: "15", exchangeReceived: "599-25", rstReceived: "579" }),
  Object.assign({}, q0, { call: "DL1XX",  exchangeReceived: "14", frequencyHz: 7045000 }),   // logged before exchangeSent
], okdx, { myZone: "15" });
check("CBR starts with the tag, no BOM", cab1.slice(0, 18), "START-OF-LOG: 3.0\r");
checkRe("CBR CONTEST", cab1, /\r\nCONTEST: OK-DX-RTTY\r\n/);
checkRe("CBR CALLSIGN", cab1, /\r\nCALLSIGN: OK1HRA\r\n/);
checkRe("CBR mode RTTY", cab1, /\r\nCATEGORY-MODE: RTTY\r\n/);
checkRe("CBR band ALL", cab1, /\r\nCATEGORY-BAND: ALL\r\n/);
checkRe("CBR line 1", cab1, /\r\nQSO: 14085 RY 2026-12-19 0012 OK1HRA 599 15 W1AW   599 05\r\n/);
checkRe("CBR line 2 drops the typed RST", cab1, /\r\nQSO: 14085 RY 2026-12-19 0012 OK1HRA 599 15 JA1ABC 579 25\r\n/);
checkRe("CBR line 3 old QSO rebuilt", cab1, /\r\nQSO:  7045 RY 2026-12-19 0012 OK1HRA 599 15 DL1XX  599 14\r\n/);
checkRe("CBR end", cab1, /\r\nEND-OF-LOG:\r\n$/);

const sprint = { contestName: "BARTG Sprint", stationCall: "OK1HRA", defaultExchange: "NR", exchNoRst: true };
const cab2 = X.cabrilloFromQsos([
  Object.assign({}, q0, { call: "G4ABC", exchangeSent: "001", serialSent: 1, exchangeReceived: "023" }),
], sprint, {});
checkRe("CBR no RST columns", cab2, /\r\nQSO: 14085 RY 2026-12-19 0012 OK1HRA 001 G4ABC 023\r\n/);
checkRe("CBR single band", cab2, /\r\nCATEGORY-BAND: 20M\r\n/);

const volta = { contestName: "VOLTA", stationCall: "OK1HRA", defaultExchange: "NRTXT:15" };
const cab3 = X.cabrilloFromQsos([
  Object.assign({}, q0, { call: "I2ABC", exchangeSent: "001 15", serialSent: 1, exchangeReceived: "599-123-15", mode: "CW" }),
  Object.assign({}, q0, { call: "K1ABC", exchangeSent: "002 15", serialSent: 2, exchangeReceived: "7 05", frequencyHz: 50313000, mode: "USB" }),
], volta, {});
checkRe("CBR NR+TEXT CW", cab3, /\r\nQSO: 14085 CW 2026-12-19 0012 OK1HRA 599 001 15 I2ABC 599 123 15\r\n/);
checkRe("CBR 6m as band, phone as PH", cab3, /\r\nQSO:    50 PH 2026-12-19 0012 OK1HRA 599 002 15 K1ABC 599 7   05\r\n/);
checkRe("CBR mixed", cab3, /\r\nCATEGORY-MODE: MIXED\r\n/);

if (failed) { console.error("\n" + failed + " failed, " + passed + " passed"); process.exit(1); }
console.log("PASS: log exchange (" + passed + " checks)");
