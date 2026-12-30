// OHF Rapid QSO: port of upstream modem/open_hf_l2/qso.py and the state logic of
// qso_cli.py (QsoSessionState). Connectionless, FT8-like exchanges as datagrams:
//   stream RAW_CQ (0)  free UTF-8 text ("CQ POTA US-1234", "599 OR", "TU 73")
//   stream QSO (10)    compact CBOR {m: stage, x: exchange, u: tu_call, r: ref,
//                      s: snr, g: rec_gear, n: note} -- fits one LDPC codeword
//   stream APRS (11)   a verbatim APRS TNC2 info field
// ADIF records are byte-identical to upstream's format_adif_record (checked
// against tools/fixtures/ohf/qso-vectors.json).
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-l2.js"));
  else root.OhfQso = factory(root.OhfL2);
}(typeof globalThis === "object" ? globalThis : this, function (L) {
  "use strict";

  const STAGES = ["CQ", "CALL", "EXCH", "REXCH", "TU", "TUNEXT", "AGN", "QRL"];
  const STAGE_ID = Object.fromEntries(STAGES.map((s, i) => [s, i]));
  const STREAM_RAW_CQ = 0, STREAM_QSO = 10, STREAM_APRS = 11;
  const CAPS = {QRP: 0x01, POTA: 0x02, SOTA: 0x04, WIDE: 0x40};
  const GEAR_1CW = {G0: 0, G1: 0, G1H: 0, N1: 10, G2: 10, N2: 22, G3: 22, N3: 28, N0: 0, N1H: 28, N2H: 22, N4: 22, N5: 34, G4: 28, G5: 28, G6: 34, G7: 34};

  const up = s => String(s == null ? "" : s).trim().toUpperCase();
  // Python's round(): halves go to the even neighbour.
  function pyRound(x) {
    const f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  const signed = (v, digits) => (v >= 0 ? "+" : "-") + (digits == null ? String(Math.abs(v)) : Math.abs(v).toFixed(digits));

  function gear1cwBytes(gearId) {
    const v = GEAR_1CW[up(gearId)];
    return v == null ? 10 : v;
  }

  // ── QsoMessage <-> compact CBOR ───────────────────────────────────────

  function message(o) {
    o = o || {};
    return {stage: o.stage || "CQ", exchange: o.exchange || "", tuCall: o.tuCall || "", ref: o.ref || "",
      snrDb: o.snrDb == null ? null : o.snrDb, recGear: o.recGear || "", note: o.note || ""};
  }

  function toCompact(msg) {
    const m = message(msg), st = up(m.stage);
    const d = {m: STAGE_ID[st] != null ? STAGE_ID[st] : st};
    if (m.exchange) d.x = m.exchange;
    if (m.tuCall) d.u = up(m.tuCall);
    if (m.ref) d.r = up(m.ref);
    if (m.snrDb != null) d.s = pyRound(Number(m.snrDb));
    if (m.recGear) d.g = up(m.recGear);
    if (m.note) d.n = m.note;
    return d;
  }

  function fromCompact(d) {
    const raw = d.m == null ? 0 : d.m;
    const stage = typeof raw === "number" ? (STAGES[raw] || `ST${raw}`) : String(raw).toUpperCase();
    const str = v => (v == null ? "" : String(v));
    return {stage, exchange: str(d.x), tuCall: str(d.u).toUpperCase(), ref: str(d.r).toUpperCase(),
      snrDb: d.s == null ? null : Math.trunc(Number(d.s)), recGear: str(d.g).toUpperCase(), note: str(d.n)};
  }

  const pack = msg => L.cborEncode(toCompact(msg));
  function unpack(bytes) {
    const obj = L.cborDecode(bytes);
    if (!obj || typeof obj !== "object" || Array.isArray(obj) || obj instanceof Uint8Array) throw new Error("QSO payload must decode to a CBOR map");
    return fromCompact(obj instanceof Map ? Object.fromEntries(obj) : obj);
  }

  function formatHuman(msg, dst) {
    const m = message(msg), parts = [];
    if (m.stage === "TUNEXT" && m.tuCall) parts.push(`TU ${m.tuCall} | NOW ${dst || ""}`.trim());
    else if (m.stage === "CQ") parts.push("CQ");
    else if (m.stage === "CALL") parts.push("DE");
    else parts.push(m.stage);
    if (m.ref) parts.push(m.ref);
    if (m.exchange) parts.push(m.exchange);
    if (m.snrDb != null) parts.push(signed(m.snrDb) + "dB");
    if (m.recGear) parts.push(`[${m.recGear}]`);
    if (m.note) parts.push(m.note);
    return parts.join(" ").trim();
  }

  // ── ADIF 3.1.x ────────────────────────────────────────────────────────

  const BANDS = [["160m", 1.8e6, 2.0e6], ["80m", 3.5e6, 4.0e6], ["60m", 5.3e6, 5.41e6], ["40m", 7.0e6, 7.3e6],
    ["30m", 10.1e6, 10.15e6], ["20m", 14.0e6, 14.35e6], ["17m", 18.068e6, 18.168e6], ["15m", 21.0e6, 21.45e6],
    ["12m", 24.89e6, 24.99e6], ["10m", 28.0e6, 29.7e6], ["6m", 50e6, 54e6]];
  function freqToBand(hz) {
    if (!hz || hz <= 0) return "";
    for (const [band, lo, hi] of BANDS) if (hz >= lo && hz <= hi) return band;
    return "";
  }

  // The length is counted in characters, as upstream counts it (Python len()).
  const adifField = (tag, val) => { const s = String(val == null ? "" : val); return s ? `<${tag.toUpperCase()}:${[...s].length}>${s} ` : ""; };
  const two = n => String(n).padStart(2, "0");

  function adifRecord(o) {
    const t = o.whenUtc ? new Date(o.whenUtc) : new Date();
    const date = `${t.getUTCFullYear()}${two(t.getUTCMonth() + 1)}${two(t.getUTCDate())}`;
    const time = `${two(t.getUTCHours())}${two(t.getUTCMinutes())}${two(t.getUTCSeconds())}`;
    const parts = [adifField("CALL", up(o.call)), adifField("QSO_DATE", date), adifField("TIME_ON", time),
      adifField("MODE", "DATA"), adifField("SUBMODE", up(o.submode || "OHF500")),
      adifField("RST_SENT", o.rstSent == null ? "599" : o.rstSent), adifField("RST_RCVD", o.rstRcvd == null ? "599" : o.rstRcvd)];
    if (o.freqHz && o.freqHz > 0) {
      parts.push(adifField("FREQ", (o.freqHz / 1e6).toFixed(6)));
      const band = freqToBand(o.freqHz);
      if (band) parts.push(adifField("BAND", band));
    }
    if (o.myCall) { parts.push(adifField("STATION_CALLSIGN", up(o.myCall))); parts.push(adifField("OPERATOR", up(o.myCall))); }
    if (o.myGrid) parts.push(adifField("MY_GRIDSQUARE", String(o.myGrid).trim()));
    if (o.theirGrid) parts.push(adifField("GRIDSQUARE", String(o.theirGrid).trim()));
    if (o.mySig) parts.push(adifField("MY_SIG", up(o.mySig)));
    if (o.mySigInfo) parts.push(adifField("MY_SIG_INFO", up(o.mySigInfo)));
    if (o.sig) parts.push(adifField("SIG", up(o.sig)));
    if (o.sigInfo) parts.push(adifField("SIG_INFO", up(o.sigInfo)));
    if (o.comment) parts.push(adifField("COMMENT", String(o.comment).trim()));
    return parts.join("") + "<EOR>\n";
  }
  const ADIF_HEADER = "Generated by open-hf-2800 ohf-qso\n<ADIF_VER:5>3.1.4 <PROGRAMID:11>open-hf-2800 <EOH>\n";

  // ── APRS TNC2 (stream 11) ─────────────────────────────────────────────

  function aprsTnc2(src, info, tocall, igateCall) {
    let s = info instanceof Uint8Array ? new TextDecoder().decode(info) : String(info);
    s = s.replace(/[\r\n]/g, "");
    const path = igateCall ? `qAR,${up(igateCall)}` : "TCPIP*";
    return `${up(src)}>${up(tocall || "APOHF1")},${path}:${s}`;
  }

  // ── session (qso_cli.QsoSessionState) ─────────────────────────────────

  // A plain-text exchange ("R 559, US-1234", "TU K7ABC 559 OR", "NT7S 579 W7O/WV-001") -> {rstRcvd, sig, sigInfo}
  function parseText(text, myCall) {
    const toks = up(text).split(/\s+/).map(t => t.replace(/^[,.;:!?]+|[,.;:!?]+$/g, "")).filter(Boolean);
    const isRst = t => /^[1-5][1-9][1-9]$/.test(t || ""), base = c => up(c).split("-")[0], me = base(myCall);
    const out = {rstRcvd: "599", sig: "", sigInfo: ""};
    let i = 0;
    for (; i < toks.length; i++) {
      const t = toks[i];
      if (isRst(t)) { out.rstRcvd = t; i++; break; }
      if (/^(R|RR|TU|QSL|DE|FB|UR)$/.test(t)) {
        // one call after TU / DE is whom or who, not a report
        if ((t === "TU" || t === "DE") && /^[A-Z0-9/]{3,12}(-\d{1,2})?$/.test(toks[i + 1] || "") && !isRst(toks[i + 1])) i++;
      } else if (!me || base(t) !== me) break;
    }
    for (const t of toks.slice(i)) {
      out.sig = /^[A-Z0-9]{1,3}-\d{4,5}$/.test(t) ? "POTA" : /^[A-Z0-9]{1,4}\/[A-Z0-9]{2}-\d{3}$/.test(t) ? "SOTA" : "";
      if (out.sig) { out.sigInfo = t; break; }
    }
    return out;
  }

  class Session {
    constructor(o) {
      this.configure(Object.assign({myCall: "", profile: "pota", myRef: "", myExch: "599", myGrid: "", pwrDbm: 37,
        gear: "N2", carrierHz: 1500, structured: false}, o || {}));
      this.callers = [];
      this.active = null;
      this.lastTx = null;
      this.logged = [];
      this.dialHz = null;
    }

    configure(o) {
      if (o.myCall != null) this.myCall = up(o.myCall);
      if (o.profile != null) this.profile = String(o.profile).trim().toLowerCase();
      if (o.myRef != null) this.myRef = up(o.myRef);
      if (o.myExch != null) this.myExch = String(o.myExch).trim();
      if (o.myGrid != null) this.myGrid = String(o.myGrid).trim();
      if (o.pwrDbm != null) this.pwrDbm = o.pwrDbm | 0;
      if (o.gear != null) this.gear = up(o.gear);
      if (o.carrierHz != null) this.carrierHz = Number(o.carrierHz);
      if (o.structured != null) this.structured = !!o.structured;
    }

    beaconCaps() {
      let caps = 0;
      if (this.pwrDbm <= 40) caps |= CAPS.QRP;
      if (this.profile === "pota") caps |= CAPS.POTA;
      else if (this.profile === "sota") caps |= CAPS.SOTA;
      if (!this.gear.startsWith("N") && this.gear !== "G0") caps |= CAPS.WIDE;
      return caps;
    }

    // A datagram event from the link engine -> {text, queued, qso}.
    ingest(ev) {
      const src = up(ev.src || "?"), dst = up(ev.dst || "CQ"), sid = ev.streamId | 0;
      const payload = ev.payload || new Uint8Array(0);
      let qso = null, text;
      if (sid === STREAM_QSO) {
        try { qso = unpack(payload); text = formatHuman(qso, dst); } catch (_e) { text = new TextDecoder().decode(payload); }
      } else text = new TextDecoder().decode(payload);
      let queued = false;
      if (ev.addressedToUs && (sid === STREAM_RAW_CQ || sid === STREAM_QSO)) {
        const upd = c => Object.assign(c, {snrDb: Number(ev.snrDb) || 0, carrierHz: Number(ev.carrierHz) || 1500, lastText: text, qso,
          lastSeen: Date.now()}, ev.rfFreqHz != null ? {rfFreqHz: Number(ev.rfFreqHz)} : {});
        if (this.active && this.active.callsign === src) upd(this.active);
        else {
          const c = this.callers.find(x => x.callsign === src);
          if (c) { upd(c); c.gear = ev.gear; c.streamId = sid; }
          else this.callers.push(upd({callsign: src, gear: ev.gear, streamId: sid, rfFreqHz: null}));
          queued = true;
        }
      }
      return {text, queued, qso};
    }

    // Take a caller off the queue as the station being worked.
    pick(call) {
      const i = this.callers.findIndex(c => c.callsign === up(call));
      if (i < 0) return this.active && this.active.callsign === up(call) ? this.active : null;
      if (this.active) this.callers.push(this.active);
      this.active = this.callers.splice(i, 1)[0];
      return this.active;
    }

    nextCaller() { return this.callers.length ? this.callers[0] : null; }

    buildCq(customText) {
      if (this.structured && !customText) {
        const msg = message({stage: "CQ", ref: this.myRef, exchange: !this.myRef && this.myGrid ? this.myGrid.slice(0, 4) : "",
          note: this.profile === "pota" ? "POTA" : this.profile === "sota" ? "SOTA" : ""});
        return {streamId: STREAM_QSO, payload: pack(msg), summary: formatHuman(msg, "CQ")};
      }
      let txt;
      if (customText) txt = String(customText).trim();
      else if (this.profile === "pota") txt = `CQ POTA ${this.myRef}`.trim();
      else if (this.profile === "sota") txt = `CQ SOTA ${this.myRef}`.trim();
      else if (this.profile === "contest") txt = `CQ TEST ${this.myCall}`.trim();
      else txt = `CQ ${this.myGrid}`.trim();
      return {streamId: STREAM_RAW_CQ, payload: new TextEncoder().encode(txt), summary: txt};
    }

    buildReply(caller, customExch) {
      const exch = String(customExch || this.myExch).trim();
      if (this.structured || caller.streamId === STREAM_QSO) {
        const msg = message({stage: "EXCH", exchange: exch, ref: this.myRef, snrDb: pyRound(caller.snrDb)});
        return {streamId: STREAM_QSO, payload: pack(msg), summary: formatHuman(msg, caller.callsign)};
      }
      const txt = [exch, this.myRef].filter(Boolean).join(" ");
      return {streamId: STREAM_RAW_CQ, payload: new TextEncoder().encode(txt), summary: txt};
    }

    buildTu(caller, note) {
      note = note == null ? "73" : note;
      if (this.structured || caller.streamId === STREAM_QSO) {
        const msg = message({stage: "TU", note});
        return {streamId: STREAM_QSO, payload: pack(msg), summary: formatHuman(msg, caller.callsign)};
      }
      const txt = `TU ${note}`.trim();
      return {streamId: STREAM_RAW_CQ, payload: new TextEncoder().encode(txt), summary: txt};
    }

    buildTuNext(prev, next) {
      if (this.structured || next.streamId === STREAM_QSO) {
        const msg = message({stage: "TUNEXT", tuCall: prev.callsign, exchange: this.myExch, ref: this.myRef, snrDb: pyRound(next.snrDb)});
        return {streamId: STREAM_QSO, payload: pack(msg), summary: formatHuman(msg, next.callsign)};
      }
      const txt = `TU ${prev.callsign} ${this.myExch}`.trim();
      return {streamId: STREAM_RAW_CQ, payload: new TextEncoder().encode(txt), summary: txt};
    }

    // What log_qso_adif writes, as fields: {adif, call, rstSent, rstRcvd, freqHz, submode, comment, sig, sigInfo, mySig}.
    logEntry(caller, comment, whenUtc) {
      const mySig = this.profile === "pota" ? "POTA" : this.profile === "sota" ? "SOTA" : "";
      let sig = "", sigInfo = "", rstRcvd = "599";
      if (caller.qso) {
        if (caller.qso.exchange) rstRcvd = caller.qso.exchange.split(/\s+/)[0].slice(0, 10);
        if (caller.qso.ref) { sig = mySig || "POTA"; sigInfo = caller.qso.ref; }
      } else if (caller.lastText) ({rstRcvd, sig, sigInfo} = parseText(caller.lastText, this.myCall));
      const submode = this.gear.startsWith("N") || this.gear === "G0" ? "OHF500" : "OHF2800";
      const freqHz = caller.rfFreqHz || (this.dialHz ? this.dialHz + caller.carrierHz : null);
      const rstSent = this.myExch ? this.myExch.split(/\s+/)[0] : "599";
      const text = comment || `SNR ${signed(caller.snrDb, 1)}dB | ${caller.lastText}`;
      const adif = adifRecord({call: caller.callsign, rstSent, rstRcvd, freqHz, submode, myCall: this.myCall, myGrid: this.myGrid,
        mySig, mySigInfo: this.myRef, sig, sigInfo, comment: text, whenUtc});
      this.logged.push(caller.callsign);
      return {adif, call: caller.callsign, rstSent, rstRcvd, freqHz, submode, comment: text, sig, sigInfo, mySig};
    }
  }

  return {STAGES, STREAM_RAW_CQ, STREAM_QSO, STREAM_APRS, CAPS, pyRound, gear1cwBytes, message, toCompact, fromCompact,
    pack, unpack, formatHuman, freqToBand, adifRecord, ADIF_HEADER, aprsTnc2, parseText, Session};
}));
