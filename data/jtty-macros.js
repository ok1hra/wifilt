// JTTY page function keys, as WSJT-X v3.3.0-beta14 has them (port of
// widgets/JttyMacroSets.cpp, JttyMessages.hpp parseMacroControl and
// JttyTransmitHistory.hpp, GPL-3.0-or-later): sets of 16 macros (F1-F8,
// Shift+F1-F8), the PTT and log tokens, the message Enter sends next in a
// contest QSO, the Chat set's "CALL: " prefix, and the recall of earlier overs.
// No DOM here; tools/jtty-macros-test.js runs it in Node.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JttyMacros = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const KEYS = 16;
  const ROLES = ["off", "run", "sp"];     // what Enter steps through

  const BUILTIN = {
    "Run": {role: "run", keys: [["CQ", "%[CQ %M CQ%]"], ["Call Exch", "%[%H %E%]"], ["TU CQ", "%[%H TU CQ %M CQ%L%]"],
      ["My call", "%[%M%]"], ["His call", "%[%H%]"], ["TU Now", "%[TU NOW %Q %E%L%]"], ["AGN?", "%[%H AGN?%]"], ["Exch", "%[%E%]"]]},
    "S&P": {role: "sp", keys: [["My call", "%[%M%]"], ["Call Exch", "%[%H %E%]"], ["TU", "%[TU %M%L%]"],
      ["My call", "%[%M%]"], ["His call", "%[%H%]"], ["", ""], ["AGN?", "%[AGN?%]"], ["Exch", "%[%E%]"]]},
    "Chat": {role: "off", keys: [["CQ", "%[CQ CQ CQ DE %M %M K%]"], ["Open", "%[%H DE %M "], ["Over", "BTU %H DE %M K%]"],
      ["Sign off", "%H DE %M SK%]"], ["CQ grid", "%[CQ %M %G%]"]]},
  };

  const fill = keys => Array.from({length: KEYS}, (_v, i) => (keys[i] ? [keys[i][0], keys[i][1]] : ["", ""]));
  const builtin = name => ({name, builtin: true, role: BUILTIN[name].role, keys: fill(BUILTIN[name].keys)});
  const same = (a, b) => a.role === b.role && a.keys.every((k, i) => k[0] === b.keys[i][0] && k[1] === b.keys[i][1]);

  // The sets of a settings object ({macros, fkeys}). Built-in ones are always
  // there, first; settings only carry those that were edited, and the user's.
  function createLibrary(settings) {
    const stored = (settings.macros && settings.macros.sets) || [];
    const sets = Object.keys(BUILTIN).map(name => {
      const s = stored.find(x => x.name === name);
      return s ? {name, builtin: true, role: s.role, keys: fill(s.keys)} : builtin(name);
    });
    for (const s of stored)
      if (!BUILTIN[s.name]) sets.push({name: s.name, builtin: false, role: s.role, keys: fill(s.keys)});
    let index = Math.max(0, sets.findIndex(s => settings.macros && s.name === settings.macros.current));

    const uniqueName = base => {
      const stem = String(base).replace(/\s+/g, " ").trim().slice(0, 16) || "My set";
      const taken = n => sets.some(s => s.name.toLowerCase() === n.toLowerCase());
      let name = stem;
      for (let i = 2; taken(name); i++) name = stem + " " + i;
      return name;
    };
    function add(name, source) {
      sets.push({name: uniqueName(name), builtin: false, role: source.role, keys: fill(source.keys)});
      index = sets.length - 1;
    }
    // Keys edited before there were sets: each sent its text at once, which is
    // what "%[ ... %]" says now.
    if (Array.isArray(settings.fkeys))
      add("My keys", {role: "off", keys: settings.fkeys.map(t => [t.slice(0, 16), "%[" + t + "%]"])});

    return {
      sets: () => sets,
      current: () => sets[index],
      select(name) { const i = sets.findIndex(s => s.name === name); if (i >= 0) index = i; },
      macro: key => (sets[index].keys[key - 1] || ["", ""])[1],
      set(key, label, text) { sets[index].keys[key - 1] = [label, text]; },
      setRole(role) { if (ROLES.indexOf(role) >= 0) sets[index].role = role; },
      copy() { add("My set", sets[index]); },
      rename(name) {
        const s = sets[index], next = String(name).replace(/\s+/g, " ").trim().slice(0, 16);
        if (s.builtin || !next || sets.some(x => x !== s && x.name.toLowerCase() === next.toLowerCase())) return false;
        s.name = next;
        return true;
      },
      remove() { if (sets[index].builtin) return false; sets.splice(index, 1); index = 0; return true; },
      restore() { if (sets[index].builtin) sets[index] = builtin(sets[index].name); },
      toSettings() {
        return {current: sets[index].name, sets: sets.filter(s => !s.builtin || !same(s, builtin(s.name))).map(s => {
          let n = KEYS;
          while (n && !s.keys[n - 1][0] && !s.keys[n - 1][1]) n--;
          return {name: s.name, role: s.role, keys: s.keys.slice(0, n)};
        })};
      },
    };
  }

  // ── tokens ─────────────────────────────────────────────────────────────

  // %[ and %] key and end the over, %L logs; they hold for the whole macro
  // wherever they stand. With %Q and %L together the macro logs one QSO and
  // opens the next. Either case of a token's letter will do.
  function parseControl(macro) {
    const text = String(macro).replace(/%([a-z])/g, (m, c) => (/[mhqnegrl]/.test(c) ? "%" + c.toUpperCase() : m));
    const log = text.indexOf("%L") >= 0;
    return {on: text.indexOf("%[") >= 0, off: text.indexOf("%]") >= 0, log,
      next: log && text.indexOf("%Q") >= 0,
      text: text.replace(/%[[\]L]/g, " ").replace(/\s+/g, " ").trim()};
  }

  const serialOf = exchange => (/^\d{1,6}$/.test(exchange) ? Number(exchange) : null);
  const formatSerial = n => String(n).padStart(3, "0");
  const bareExchange = exchange => String(exchange || "").toUpperCase().replace(/\s+/g, " ").trim().replace(/^599 /, "");

  // ctx: {myCall, hisCall, nextCall, exchange, grid, report}. The exchange goes
  // out without a report, as WSJT-X sends it since beta14: JTTY copies or it
  // does not. Throws when a token has nothing to stand for.
  function expand(text, ctx) {
    const need = (value, what) => { if (!value) throw new Error(what); return value; };
    return String(text).replace(/%[MHQENGR]/g, token => {
      switch (token) {
        case "%M": return need(ctx.myCall, "no call in SETUP → Identity");
        case "%H": return need(ctx.hisCall, "enter a DX call first");
        case "%Q": return need(ctx.nextCall, "enter Call next first");
        case "%E": return need(bareExchange(ctx.exchange), "enter the exchange first");
        case "%N": {
          const n = serialOf(bareExchange(ctx.exchange));
          if (n === null) throw new Error("the exchange is not a serial number");
          return formatSerial(n);
        }
        case "%G": return need(String(ctx.grid || "").slice(0, 4).toUpperCase(), "no grid in SETUP → Identity");
        default: {
          if (!Number.isFinite(ctx.report)) throw new Error("no signal report: " + (ctx.hisCall || "the DX call") + " was not decoded");
          return (ctx.report < 0 ? "-" : "+") + String(Math.abs(Math.round(ctx.report))).padStart(2, "0");
        }
      }
    });
  }

  // ── Enter sends message ────────────────────────────────────────────────

  // step: how far the QSO with this DX call has got -- idle, call, exch, done.
  function enterKey(role, step, haveCall) {
    if (role === "run") return !haveCall || step === "done" ? 1 : step === "exch" ? 3 : 2;
    if (role === "sp" && haveCall) return {idle: 4, call: 2, exch: 3}[step] || 0;
    return 0;
  }
  function stepAfter(role, key, step) {
    if (role === "off") return step;
    if (role === "sp" && key === 4) return "call";
    if (key === 1) return role === "run" ? "idle" : step;
    return {2: "exch", 3: "done"}[key] || step;
  }

  // ── Chat: "CALL: " before an over that does not name this station ───────

  function hasCall(text, myCall) {
    const call = String(myCall || "").toUpperCase();
    if (!call) return false;
    const base = call.split("/").reduce((a, b) => (b.length > a.length ? b : a), "");
    return String(text).toUpperCase().split(/\s+/).some(w => {
      const word = w.replace(/[<>]/g, "").replace(/[.,;:!?]+$/, "");
      return word === call || word.split("/").indexOf(base) >= 0;
    });
  }
  const withPrefix = (text, myCall) =>
    (!myCall || !text.trim() || hasCall(text, myCall) ? text : myCall.toUpperCase() + ": " + text.replace(/^\s+/, ""));

  // ── earlier overs, recalled like a shell history ───────────────────────

  function createHistory(capacity) {
    const overs = [];
    let at = -1, draft = "";
    return {
      add(text) {
        const t = String(text).replace(/\s+/g, " ").trim();
        at = -1;
        if (!t || overs[overs.length - 1] === t) return;
        overs.push(t);
        if (overs.length > (capacity || 20)) overs.shift();
      },
      // step -1 older, +1 newer; null when there is nothing that way. Past the
      // newest comes back what was being typed.
      recall(step, current) {
        const from = at < 0 ? overs.length : at, to = Math.max(0, Math.min(overs.length, from + step));
        if (to === from) return null;
        if (at < 0) draft = current;
        at = to === overs.length ? -1 : to;
        return at < 0 ? draft : overs[at];
      },
      end() { at = -1; },
    };
  }

  return {KEYS, ROLES, createLibrary, parseControl, expand, serialOf, formatSerial, bareExchange,
    enterKey, stepAfter, hasCall, withPrefix, createHistory,
    keyName: key => (key <= 8 ? "F" + key : "⇧F" + (key - 8))};
}));
