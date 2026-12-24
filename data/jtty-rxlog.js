// JTTY receive log: decoded messages as lines, the way WSJT-X shows them --
// UTC, SNR, audio frequency, text -- one line per message that grows in place
// while its frames arrive. Shared by jtty.html (two views: Band activity and
// RX frequency) and QRPlog's JTTY palette (RX frequency only).
//
// Words are `.jtty-tok` spans; the caller decides what a click does with one
// (jtty.html hands it to QRPlog over 'wifilt-dxc-action', the palette puts it
// in Call/Exch). Own transmissions appear in the RX-frequency view as TX
// lines that grow segment by segment during live entry.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JttyRxLog = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const MAX_MESSAGES = 400;
  const RX_WINDOW_HZ = 70;

  // Messages by id, newest last. apply() takes JttyModem.Receiver updates.
  function createStore() {
    const byId = new Map();
    function apply(updates, wallMs) {
      const changed = [];
      for (const u of updates || []) {
        const old = byId.get(u.id);
        const m = Object.assign(old || {firstSeenMs: wallMs || Date.now()}, u);
        if (!old) byId.set(u.id, m);
        changed.push(m);
      }
      while (byId.size > MAX_MESSAGES) byId.delete(byId.keys().next().value);
      return changed;
    }
    return {apply, all: () => Array.from(byId.values()), get: id => byId.get(id), clear: () => byId.clear()};
  }

  const pad2 = n => String(n).padStart(2, "0");
  function utc(ms) {
    const d = new Date(ms);
    return pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds());
  }

  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"}[c]));

  function tokens(text, myCall) {
    return String(text).split(/(\s+)/).map(part => {
      if (!part || /^\s+$/.test(part) || part === "...") return escapeHtml(part);
      const me = myCall && part === myCall ? " jtty-me" : "";
      return `<span class="jtty-tok${me}">${escapeHtml(part)}</span>`;
    }).join("");
  }

  // options: el, filter(message) -> bool, myCall(), rxHz(), onToken(word,
  // event), onLine(message, event), maxLines
  function createView(options) {
    const el = options.el;
    const maxLines = options.maxLines || 200;
    const lines = new Map();      // id -> element
    const myCallOf = options.myCall || (() => "");
    let placeholder = null;

    function showPlaceholder(text) {
      if (lines.size || placeholder) return;
      placeholder = document.createElement("div");
      placeholder.className = "jtty-rx-empty muted";
      placeholder.textContent = text || "Waiting for signal…";
      el.appendChild(placeholder);
    }
    function dropPlaceholder() {
      if (placeholder) { placeholder.remove(); placeholder = null; }
    }

    function lineHtml(m) {
      const cls = [];
      if (/^CQ\b/.test(m.text)) cls.push("jtty-cq");
      const myCall = myCallOf();
      if (myCall && new RegExp("(^|\\s)" + myCall.replace(/[^A-Z0-9/]/g, "") + "(\\s|$)").test(m.text)) cls.push("jtty-to-me");
      if (!m.complete) cls.push(m.status === "expired" ? "jtty-expired" : "jtty-growing");
      const snr = (m.snr >= 0 ? "+" : "") + m.snr;
      return {cls, html:
        `<span class="jtty-col jtty-t">${utc(m.firstSeenMs)}</span>` +
        `<span class="jtty-col jtty-snr">${escapeHtml(snr)}</span>` +
        `<span class="jtty-col jtty-hz">${Math.round(m.audioHz)}</span>` +
        `<span class="jtty-text">${tokens(m.text, myCall)}${m.complete ? "" : m.status === "expired" ? " <i>…</i>" : ""}</span>`};
    }

    function upsert(m) {
      if (options.filter && !options.filter(m)) {
        const gone = lines.get(m.id);
        if (gone) { gone.remove(); lines.delete(m.id); }
        return;
      }
      dropPlaceholder();
      let line = lines.get(m.id);
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      if (!line) {
        line = document.createElement("div");
        line.dataset.id = String(m.id);
        el.appendChild(line);
        lines.set(m.id, line);
        while (lines.size > maxLines) {
          const [id, first] = lines.entries().next().value;
          first.remove();
          lines.delete(id);
        }
      }
      const {cls, html} = lineHtml(m);
      line.className = ["jtty-line"].concat(cls).join(" ");
      line.innerHTML = html;
      if (atBottom) el.scrollTop = el.scrollHeight;
    }

    // An own transmission: a handle whose append() adds each live segment.
    function echoTx(text) {
      dropPlaceholder();
      const line = document.createElement("div");
      line.className = "jtty-line jtty-tx";
      const span = document.createElement("span");
      span.className = "jtty-text";
      line.innerHTML = `<span class="jtty-col jtty-t">${utc(Date.now())}</span><span class="jtty-col jtty-snr">TX</span><span class="jtty-col jtty-hz">${Math.round(options.txHz ? options.txHz() : 0)}</span>`;
      line.appendChild(span);
      el.appendChild(line);
      el.scrollTop = el.scrollHeight;
      const handle = {line, text: ""};
      handle.append = more => {
        if (!more) return;
        handle.text = (handle.text ? handle.text + " " : "") + more;
        span.textContent = handle.text;
        el.scrollTop = el.scrollHeight;
      };
      handle.append(text);
      return handle;
    }
    const markEchoFailed = handle => { if (handle && handle.line) handle.line.classList.add("jtty-tx-failed"); };

    function clear() {
      el.innerHTML = "";
      lines.clear();
      placeholder = null;
      showPlaceholder();
    }

    el.addEventListener("click", event => {
      const tok = event.target.closest(".jtty-tok");
      if (tok && options.onToken) { options.onToken(tok.textContent, event); return; }
      const line = event.target.closest(".jtty-line");
      if (line && options.onLine && line.dataset.id) options.onLine(Number(line.dataset.id), event);
    });
    if (options.onLineDouble) el.addEventListener("dblclick", event => {
      const line = event.target.closest(".jtty-line");
      if (line && line.dataset.id) options.onLineDouble(Number(line.dataset.id), event);
    });

    showPlaceholder(options.placeholder);
    return {upsert, render: list => list.forEach(upsert), echoTx, markEchoFailed, clear,
      refilter: all => { el.innerHTML = ""; lines.clear(); placeholder = null; all.forEach(upsert); showPlaceholder(options.placeholder); }};
  }

  // ── callsign labels (WSJT-X v3.3.0-beta14 widgets/WaterfallCalls.hpp) ────

  const LABEL_HOLD_MS = 60000;
  const isCall = w => /^(?=.*\d)(?=.*[A-Z])[A-Z0-9/]{3,11}$/.test(w) && !/^[A-R]{2}\d{2}$/.test(w) &&
    !/^(\d{1,3}(M|CM|MM|W|KW)|\d[N\d]{1,2})$/.test(w);
  const baseCall = call => call.split("/").reduce((a, p) => (/\d/.test(p) && /[A-Z]/.test(p) && p.length > a.length ? p : a), "") || call;
  const sameStation = (a, b) => Boolean(a && b) && baseCall(a) === baseCall(b);
  const unbracket = w => w.replace(/^</, "").replace(/>$/, "");

  // Who sends a message, and to whom: {call, kind: "me" | "own" | "cq" |
  // "other"} or null. Only "CQ [DX] CALL", "CALL: text", "... DE CALL" and
  // "CALL1 CALL2 ..." (the second one sends) say so; a call that is still the
  // last word of a growing message may be cut off and does not count yet.
  function senderOf(text, growing, myCall) {
    const words = String(text).toUpperCase().split(/\s+/).filter(Boolean);
    const mine = unbracket(String(myCall || "").toUpperCase());
    const settled = i => i < words.length - 1 || !growing;
    const toMe = list => list.some(w => sameStation(unbracket(w), mine));
    if (!words.length) return null;
    let call = "", kind = "other";
    const colon = /^<?([A-Z0-9/]+)>?:/.exec(words[0]);
    if (words[0] === "CQ") {
      const i = words.findIndex((w, k) => k > 0 && isCall(unbracket(w)));
      if (i > 0 && settled(i)) call = unbracket(words[i]);
      kind = "cq";
    } else if (colon && isCall(colon[1]) && settled(0)) {
      call = colon[1];
      if (toMe(words.slice(1))) kind = "me";
    } else {
      const i = words.findIndex((w, k) => w === "DE" && k + 1 < words.length && isCall(unbracket(words[k + 1])));
      if (i >= 0) {
        if (settled(i + 1)) { call = unbracket(words[i + 1]); if (toMe(words.slice(0, i))) kind = "me"; }
      } else if (words.length > 1 && isCall(unbracket(words[0])) && isCall(unbracket(words[1])) && settled(1)) {
        call = unbracket(words[1]);
        if (toMe(words.slice(0, 1))) kind = "me";
      }
    }
    if (!call) return null;
    return {call, kind: sameStation(call, mine) ? "own" : kind};
  }

  // The labels on show: one a call, gone 60 s after its message last changed.
  // Me first, then own, CQ, the rest; within a kind the first heard stays first,
  // so two that compete for a place do not swap at every update.
  function createCallBoard() {
    const byId = new Map();
    const ORDER = {me: 0, own: 1, cq: 2, other: 3};
    return {
      update(m, myCall, nowMs) {
        const s = senderOf(m.text, !m.complete && m.status !== "expired", myCall);
        const now = nowMs || Date.now(), old = byId.get(m.id);
        if (s) byId.set(m.id, {call: s.call, kind: s.kind, hz: m.audioHz, heard: now, first: old ? old.first : now});
      },
      labels(nowMs) {
        const now = nowMs || Date.now(), byCall = new Map();
        for (const [id, l] of byId) {
          if (now - l.heard > LABEL_HOLD_MS) { byId.delete(id); continue; }
          const o = byCall.get(l.call);
          const first = o ? Math.min(o.first, l.first) : l.first;
          byCall.set(l.call, Object.assign({}, !o || l.heard >= o.heard ? l : o, {first}));
        }
        return [...byCall.values()].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.first - b.first || a.hz - b.hz);
      },
      clear: () => byId.clear(),
    };
  }

  // The RX-frequency view's filter: near the RX offset, or anything with my call.
  function nearRx(rxHz, myCall) {
    return m => Math.abs(m.audioHz - rxHz()) <= RX_WINDOW_HZ ||
      Boolean(myCall() && (" " + m.text + " ").indexOf(" " + myCall() + " ") >= 0);
  }

  return {createStore, createView, nearRx, utc, RX_WINDOW_HZ, senderOf, createCallBoard};
}));
