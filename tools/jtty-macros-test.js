#!/usr/bin/env node
"use strict";
// JTTY function keys and callsign labels (data/jtty-macros.js, senderOf and the
// call board of data/jtty-rxlog.js), against the cases of WSJT-X
// v3.3.0-beta14 tests/unit/jtty/test_jtty_{macro_sets,messages,waterfall_calls}.
const M = require("../data/jtty-macros.js");
const S = require("../data/jtty-settings.js");
const C = require("../data/jtty-codec.js");
const R = require("../data/jtty-rxlog.js");

let pass = 0, fail = 0;
function eq(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`FAIL ${name}  got ${JSON.stringify(got)}  want ${JSON.stringify(want)}`); }
}

// ── what the built-in keys send, and in how many frames (jtty.adoc)
const ctx = {myCall: "K1ABC", hisCall: "W9XYZ", nextCall: "W7UVW", exchange: "107", grid: "FN42HX", report: -7};
const lib = M.createLibrary(S.defaults());
const RUN = [["CQ K1ABC CQ", 1], ["W9XYZ 107", 2], ["W9XYZ TU CQ K1ABC CQ", 2], ["K1ABC", 1], ["W9XYZ", 1],
  ["TU NOW W7UVW 107", 2], ["W9XYZ AGN?", 1], ["107", 1]];
RUN.forEach(([text, frames], i) => {
  const c = M.parseControl(lib.macro(i + 1)), got = M.expand(c.text, ctx);
  eq(`Run F${i + 1}`, [got, C.packText(got).frames.length, c.on, c.off], [text, frames, true, true]);
});
eq("only F3 and F6 log", [1, 2, 3, 4, 5, 6, 7, 8].filter(k => M.parseControl(lib.macro(k)).log), [3, 6]);
eq("F6 opens the next QSO", M.parseControl(lib.macro(6)).next, true);
lib.select("Chat");
eq("Chat F2 stays keyed", M.parseControl(lib.macro(2)), {on: true, off: false, log: false, next: false, text: "%H DE %M"});
eq("lower case tokens", M.parseControl("%[%h de %m%l%]"), {on: true, off: true, log: true, next: false, text: "%H de %M"});
eq("%N %G %R", M.expand("%N %G %R", Object.assign({}, ctx, {exchange: "7"})), "007 FN42 -07");
eq("a typed 599 is not doubled or sent", M.expand("%E", {exchange: "599 001"}), "001");
for (const [t, c] of [["%H", {}], ["%Q", {}], ["%E", {}], ["%N", {exchange: "MA"}], ["%R", {hisCall: "K1ABC", report: null}]]) {
  let threw = false; try { M.expand(t, c); } catch (_e) { threw = true; }
  eq(`${t} without its value is refused`, threw, true);
}

// ── Enter sends message
const run = (role, steps, call) => { let step = "idle"; return steps.map(() => { const k = M.enterKey(role, step, call); step = M.stepAfter(role, k, step); return k; }); };
eq("Run without a call: CQ", run("run", [1, 1], false), [1, 1]);
eq("Run: F2, F3, F1", run("run", [1, 1, 1], true), [2, 3, 1]);
eq("S&P: F4, F2, F3, nothing", run("sp", [1, 1, 1, 1], true), [4, 2, 3, 0]);
eq("Chat has no sequence", M.enterKey("off", "idle", true), 0);

// ── sets in settings
const json = o => S.normalize(JSON.parse(JSON.stringify(o)));
eq("untouched sets are not stored", lib.toSettings(), {current: "Chat", sets: []});
lib.select("Run"); lib.set(9, "QRZ", "%[QRZ? %M%]"); lib.copy(); lib.rename("Field");
const again = M.createLibrary(json({macros: lib.toSettings()}));
eq("sets survive settings", again.sets().map(s => s.name), ["Run", "S&P", "Chat", "Field"]);
eq("the chosen one and Shift+F1", [again.current().name, again.macro(9), again.current().role], ["Field", "%[QRZ? %M%]", "run"]);
eq("no two sets of one name", again.rename("chat"), false);
again.remove(); again.select("Run"); again.restore();
eq("defaults restore a built-in set", again.toSettings(), {current: "Run", sets: []});
const old = M.createLibrary(json({fkeys: ["CQ %M", "2", "3", "4", "5", "6", "7", "8"]}));
eq("keys edited before the sets still send at once", [old.current().name, old.macro(1)], ["My keys", "%[CQ %M%]"]);
eq("junk settings give the defaults", M.createLibrary(json({macros: {sets: [null, {name: 1}, {name: "x"}]}})).sets().length, 3);

// ── the Chat prefix, the history
eq("prefix", M.withPrefix("HELLO JOE", "k1abc"), "K1ABC: HELLO JOE");
for (const t of ["W9XYZ DE K1ABC", "K1ABC: HI", "TNX DE <K1ABC>.", "K1ABC/P HI", "  "]) eq(`no prefix: ${t}`, M.withPrefix(t, "K1ABC"), t);
eq("another station's call is not ours", M.hasCall("K1ABCD HI", "K1ABC"), false);
const h = M.createHistory(3); ["A", "B", "B", "C", "D"].forEach(h.add);
eq("recall", [h.recall(1, "x"), h.recall(-1, "draft"), h.recall(-1), h.recall(-1), h.recall(-1), h.recall(1), h.recall(1), h.recall(1)],
  [null, "D", "C", "B", null, "C", "D", "draft"]);

// ── who is sending
const who = (t, g, me) => { const s = R.senderOf(t, g, me); return s ? s.call + " " + s.kind : null; };
for (const [t, g, me, want] of [
  ["CQ K1ABC FN20", 0, "DL3WDG", "K1ABC cq"], ["CQ DX K1ABC FN20", 0, "DL3WDG", "K1ABC cq"], ["CQ <K1ABC> FN20", 0, "DL3WDG", "K1ABC cq"],
  ["W1AW: HELLO THERE", 0, "DL3WDG", "W1AW other"], ["K1JT DE VK6DW", 0, "K1JT", "VK6DW me"], ["K1JT/P DE VK6DW K", 0, "K1JT", "VK6DW me"],
  ["W1AW DE VK6DW", 0, "K1JT", "VK6DW other"], ["VK6DW DE K1JT", 0, "K1JT", "K1JT own"], ["CQ CQ DE VK6DW", 0, "K1JT", "VK6DW cq"],
  ["K1JT DE VK6D", 1, "K1JT", null], ["K1JT DE VK6DW K", 1, "K1JT", "VK6DW me"], ["GRUSS DE HAMBURG", 0, "K1JT", null],
  ["K1JT W3SZ TNX FER QSO DE BOB", 0, "K1JT", "W3SZ me"], ["W3SZ K1JT TNX DE JOE", 0, "K1JT", "K1JT own"],
  ["W8KMX WA8ZKR NICE, FT-891 50W HERE", 0, "K1JT", "WA8ZKR other"], ["W8KMX WA8ZK", 1, "K1JT", null], ["W8KMX", 0, "K1JT", null],
  ["W8KMX 5NN 599", 0, "K1JT", null], ["TNX W8KMX WA8ZKR", 0, "K1JT", null], ["K1JT W9XYZ DE VK6DW K", 0, "K1JT", "VK6DW me"],
  ["K1JT W9XYZ DE VK6D", 1, "K1JT", null], ["CQ CQ CQ", 0, "DL3WDG", null], ["", 0, "DL3WDG", null], ["CQ K1ABC", 1, "DL3WDG", null],
  ["CQ K1ABC F", 1, "DL3WDG", "K1ABC cq"], ["W1AW:", 1, "DL3WDG", null], ["W1AW: H", 1, "DL3WDG", "W1AW other"], ["W1AW:", 0, "DL3WDG", "W1AW other"],
  ["CQ EA8/DL3WDG CQ", 0, "DL3WDG", "EA8/DL3WDG own"], ["K1ABC: DL3WDG/P HELLO", 0, "DL3WDG", "K1ABC me"], ["CQ DL3WDGX CQ", 0, "DL3WDG", "DL3WDGX cq"],
  ["CQ 20M DL3WDG", 0, "K1ABC", "DL3WDG cq"], ["CQ 40M", 0, "DL3WDG", null], ["CQ DL3WDG CQ", 0, "", "DL3WDG cq"],
]) eq(`sender of "${t}"${g ? " (growing)" : ""}`, who(t, Boolean(g), me), want);

const board = R.createCallBoard(), t0 = 9e6;
[["W1AW: HELLO", 1000], ["CQ K1ABC FN20", 1200], ["CQ DL3WDG CQ", 1400], ["G4ABC: DL3WDG HI", 1600], ["CQ K2DEF FN20", 1800], ["CQ K1ABC FN20", 2000]]
  .forEach(([text, audioHz], i) => board.update({id: i + 1, text, audioHz, complete: true}, "DL3WDG", t0 + 10 * i));
eq("one label a call, the important ones first", board.labels(t0 + 100).map(l => l.call), ["G4ABC", "DL3WDG", "K1ABC", "K2DEF", "W1AW"]);
eq("at the newest frequency", board.labels(t0 + 100)[2].hz, 2000);
eq("gone after 60 s", board.labels(t0 + 60045).map(l => l.call), ["K1ABC"]);

console.log(`JTTY MACROS ${fail ? "FAIL" : "PASS"} ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
