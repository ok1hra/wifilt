// OHFD: open-hf-2800's (NT7S, MIT) Deep-SNR beacon and telemetry mode --
// OHFD30 / OHFD60 / OHFD120 of upstream v0.7.1 -- receive path in plain JS.
// A frame: 120 information bits (an 8-character Base-38 callsign, SSID, a
// 6-character grid or none, TX power, a 3-bit sequence, a schema 0..7 and
// its 38-bit payload) + CRC-24Q, QC-LDPC(432,144), whitened and interleaved,
// Gray-coded continuous-phase 8-FSK: 144 data symbols and four 7-symbol
// Costas arrays, 172 symbols of 160 / 320 / 640 ms (27.5 / 55 / 110 s) in a
// 200 Hz sub-band at 2500-2700 Hz of the USB dial, sent at any time.
//
// The receiver: the sub-band's audio to 800 Hz complex baseband (Decim),
// every tier searched over the whole buffer (Costas sync in time x frequency
// x drift), each candidate refined and demodulated four ways (non-coherent,
// coherent pairs, Costas-tracked, OSD on the first pass's posterior), BP then
// OSD-3 over the LDPC code, every decode checked by CRC-24Q, the frame's
// canonical form and a z-score over its data tones; decodes subtracted and
// the buffer searched again (decode). Scanner is the daemon's rolling 130-s
// window, scanned every 15 s of audio, each transmission reported once.
//
// Follows IonoSpotter's C port src/ohf/ohf_deep.c of open-hf-2800
// v0.7.1-beta.2 (commit fe174cd9a12f5e241c39877482543a87e2d057dd,
// native/crates/ohf-phy/src/deep_snr.rs + the scan loop of the daemon's
// ohfd.rs) function for function, in its arithmetic: double where it is
// double, Float32Array / Math.fround where it keeps float (the spectrogram,
// the excision's powers), so medians and thresholds fall alike; its gate
// tests/ohf/ohfd-js.js runs both on the same audio. The transmitter's
// modulator is not here (a listener). Upstream MIT; this port GPL-3.0-or-later.
//
// Conventions: complex arrays are pairs of Float64Array (re, im); bits MSB
// first in every byte; LLR > 0 means bit 0.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-core.js"));
  else root.OhfDeep = factory(root.OhfCore);
}(typeof globalThis === "object" ? globalThis : this, function (C) {
  "use strict";

  const FS = 800, CENTER_HZ = 2600, SUBBAND_HZ = 200;     // the baseband; the sub-band in USB audio
  const INFO_BYTES = 15, MSG_BYTES = 18, CODE_BITS = 432, MSG_BITS = 144, PARITY_BITS = 288;
  const DATA_SYMBOLS = 144, SYMBOLS = 172;
  const TAU = 2 * Math.PI;
  const fr = Math.fround, F1E18 = fr(1e-18), F11_2 = fr(11.2);
  const crc24q = C.crc24q, fftPow2 = C.fftPow2;            // CRC-24Q init 0xB704CE (ohf_crc24q's)
  const nowMs = typeof performance === "object" && performance && typeof performance.now === "function"
    ? () => performance.now() : () => Date.now();

  // ── tables ────────────────────────────────────────────────────────────
  const CALL_ALPHABET = " 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/";
  const CALL_BASE = 38, CALL_CHARS_BASE = 8;
  const GRID_NO_FIX = 0x1FFFFFF, GRID_MAX_VALID = 18 * 18 * 10 * 10 * 24 * 24, PWR_NA_IDX = 31;
  const POWER_TABLE = [-30, -27, -23, -20, -17, -13, -10, -7, -3, 0, 3, 7, 10, 13,
    17, 20, 23, 27, 30, 33, 37, 40, 43, 47, 50, 53, 57, 60];
  const TEXT6 = " 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/-+.?!:#@*=_()[]<>,;^$%&'\"~";
  const GRAY8_ENC = [0, 1, 3, 2, 6, 7, 5, 4], GRAY8_DEC = [0, 1, 3, 2, 7, 6, 4, 5];
  const COSTAS = [[0, 1, 5, 3, 6, 2, 4], [0, 1, 6, 4, 3, 5, 2], [1, 3, 2, 5, 6, 0, 4]];
  const SYNC_POS = [0, 55, 110, 165];

  // QC base matrix: 36 check blocks x 5 (variable block : shift), Z = 8
  const H_BASE = `7:3 18:3 33:7 45:3 46:3 / 9:1 12:7 17:6 35:3 49:0 / 5:5 7:5 19:3 28:2 42:4 / 14:1 18:6 19:4 20:1 21:4 /
    6:5 8:1 37:0 45:4 48:4 / 3:5 11:1 26:0 30:4 37:6 / 3:5 14:4 23:7 24:3 41:1 / 8:6 11:4 17:2 21:2 29:6 /
    4:0 9:1 10:6 41:2 52:4 / 13:7 20:5 48:3 50:7 53:6 / 2:6 6:2 19:5 43:3 47:5 / 5:4 11:0 12:1 32:6 40:5 /
    1:4 2:1 11:2 39:0 51:5 / 17:1 22:6 42:6 44:4 50:6 / 7:3 8:5 35:5 39:3 43:3 / 14:6 15:6 28:6 45:1 51:5 /
    20:6 25:7 26:7 29:4 40:1 / 15:1 16:2 17:7 18:0 41:7 / 12:0 13:4 23:0 36:2 47:5 / 14:2 27:6 42:0 43:2 46:2 /
    1:3 5:5 8:7 25:0 33:7 / 5:2 10:4 13:4 30:6 39:3 / 0:4 31:6 33:3 35:2 36:3 / 3:1 4:4 12:3 25:2 48:0 /
    1:4 6:5 16:6 22:6 34:1 / 0:1 13:0 21:2 32:4 34:4 / 0:6 9:4 26:4 44:4 51:4 / 2:2 9:2 16:3 38:1 50:0 /
    22:1 37:2 47:5 52:4 53:5 / 4:1 24:7 31:4 32:5 53:7 / 4:0 6:7 27:4 30:1 38:0 / 2:1 7:6 24:0 34:3 40:3 /
    0:0 15:4 38:2 49:1 52:1 / 10:1 15:6 23:6 27:1 31:0 / 3:0 10:2 16:7 28:1 49:5 / 1:4 29:4 36:1 44:5 46:6`
    .split("/").map(r => r.trim().split(/\s+/).map(t => t.split(":").map(Number)));
  // systematic generator: 18 message bytes x 36 parity bytes, each an 8x8 circulant's first row
  const G_CIRC = C.fromHex([
    "BC696E56F58146763481A66511633BECBE4D50943A8876791DBD7290E206D96A74445EE4",
    "F8CD234AD3143D680A7339A460E3ECD87E72FE30F703D9F1A8CA52A2D77FA193EF587C7A",
    "5B3CC9681B028D629D9C738642B979C463E67AE64D12F2B6C28905E7F05F89379898ADE4",
    "15FA4D0728CE64BD3365F9706F79C47B05730957887B892A03B6E8822057F79B11DB8A7A",
    "63F1D6A6D555E4D26C82C26A315013A5BA85E5FDCA8926C6489F209CA516432C954CB928",
    "AF5AEF1996A0DD86E6951C912903942DD23829D10B09695F2BE9AE077A201AC11648D798",
    "1FE7589062BA24626CE19C09BE6D60C44439331E23F5C03ED411C3693AB389C946AF8F91",
    "248C2B79107EF55DD8351A9745F55CBA02340F32D92AB848C17A8956591275A1B351125C",
    "8484C2CE21A15892C2DB576C13DF97A524AE0CCF9B982F09972006A6788C4A7537C44246",
    "85D8056E9DDD1F372856B6E6DCDB286EB34D1697DCE6500BC1D39FA5C62CDC6BBB37D26E",
    "237520FD2200911123B360DFFC663B2244C270B3C2E67646A2ED147F7E0E441685379393",
    "41C7CA9BD509306FCBCB7099B7D55CDEBAE000C6D3BDBC82FF3E36D17D48BD07A7FDA09D",
    "972FADC46932E8F669052C4C6A861CED2D50F13F8453302F9C12F32C65ABDFC2099ACB3F",
    "A15B29F89680D885C7D13B8F5683E40BD2762C8AB1B3C943636A5ABEAFC116B3639DD091",
    "58F97086BBBFD6F7745F9668AB51D6EF772DF33BA25DADB059E99E6CCA83DF6945EA2C49",
    "2B805EE785401113B9CF917E7CAF4926B023CAF904E39254246FA6D39A5B4C19081F15B6",
    "A1A60CA1D7EA7F5F0EC1F71A253982BEEAAFA07156290547AE97476A20437D7DA849D1F8",
    "69B8D5A79E9A3D55204DEA72E43C3AAAD3D1A3B91D277452E66019CE0DA055AE3A399434",
  ].join(""));

  // ── tiers ─────────────────────────────────────────────────────────────
  const T30 = 0, T60 = 1, T120 = 2;
  function tierName(t) { return t === T30 ? "OHFD30" : t === T60 ? "OHFD60" : "OHFD120"; }
  function tierSps(t) { return t === T30 ? 128 : t === T60 ? 256 : 512; }     // samples a symbol at 800 Hz
  function tierSymSec(t) { return tierSps(t) / FS; }
  function tierDf(t) { return 1.0 / tierSymSec(t); }
  function tierFrameSec(t) { return SYMBOLS * tierSymSec(t); }
  function tierFrameSamples(t) { return SYMBOLS * tierSps(t); }
  const STAGES = ["bp", "osd0", "osd1", "osd2", "osd3"];
  function stageName(s) { return STAGES[s] || "?"; }

  // ── small helpers ─────────────────────────────────────────────────────
  // C's lround / llround: half away from zero
  function lround(x) { const t = Math.trunc(x); return Math.abs(x - t) >= 0.5 ? t + (x < 0 ? -1 : 1) : t; }
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function cabs(re, im) { return Math.sqrt(re * re + im * im); }
  // bits [sh, sh + w) of a non-negative integer below 2^53
  function bf(v, sh, w) { return Math.floor(v / 2 ** sh) % 2 ** w; }
  function hex(b) { let s = ""; for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16).toUpperCase(); return s; }
  // the k-th smallest of a[0..n) (ohf_deep.c's quickselect; a is scrambled)
  function nth(a, n, k) {
    let lo = 0, hi = n - 1, t;
    while (lo < hi) {
      const mid = lo + ((hi - lo) >> 1);
      if (a[mid] < a[lo]) { t = a[mid]; a[mid] = a[lo]; a[lo] = t; }
      if (a[hi] < a[lo]) { t = a[hi]; a[hi] = a[lo]; a[lo] = t; }
      if (a[hi] < a[mid]) { t = a[hi]; a[hi] = a[mid]; a[mid] = t; }
      const piv = a[mid];
      let i = lo, j = hi;
      while (i <= j) {
        while (a[i] < piv) i++;
        while (piv < a[j]) j--;
        if (i <= j) { t = a[i]; a[i] = a[j]; a[j] = t; i++; if (j === 0) break; j--; }
      }
      if (k <= j) hi = j; else if (k >= i) lo = i; else break;
    }
    return a[k];
  }

  // FFT scratch a size (fftPow2: forward = e^-i, unnormalised: FFTW's FORWARD)
  const fftBufs = new Map();
  function fftBuf(n) {
    let b = fftBufs.get(n);
    if (!b) { b = {re: new Float64Array(n), im: new Float64Array(n)}; fftBufs.set(n, b); }
    return b;
  }

  // ── the frame ─────────────────────────────────────────────────────────
  const BLANK = " \t\n\r";
  function upper(s) { return s.replace(/[a-z]+/g, c => c.toUpperCase()); }
  // clean_up: blanks off both ends, upper case, at most n - 1 characters kept
  function cleanUp(s, n) {
    let i = 0;
    while (i < s.length && BLANK.includes(s[i])) i++;
    const o = upper(s.slice(i, i + n - 1));
    let k = o.length;
    while (k && BLANK.includes(o[k - 1])) k--;
    return o.slice(0, k);
  }

  function packBase38(s, width) {             // -1: not one
    const c = cleanUp(s, 32);
    if (c.length > width) return -1;
    let v = 0;
    for (let i = 0; i < width; i++) {
      const ch = i < c.length ? c[i] : " ";
      if (i < c.length && ch === " ") return -1;
      const idx = CALL_ALPHABET.indexOf(ch);
      if (idx < 0) return -1;
      v = v * CALL_BASE + idx;
    }
    return v;
  }

  function unpackBase38(v, width, need, n) {   // null: not canonical
    let max = 1;
    for (let i = 0; i < width; i++) max *= CALL_BASE;
    if (v >= max) return null;
    const ch = new Array(width);
    for (let i = width - 1; i >= 0; i--) { ch[i] = CALL_ALPHABET[v % CALL_BASE]; v = Math.floor(v / CALL_BASE); }
    let seenSpace = false, len = 0;
    for (let i = 0; i < width; i++) {
      if (ch[i] === " ") seenSpace = true;
      else { if (seenSpace) return null; len++; }
    }
    if (need && !len) return null;
    if (len >= n) return null;
    return ch.slice(0, len).join("");
  }

  function packText6(s, maxChars) {
    const u = upper(String(s).slice(0, 31));
    let k = u.length;
    while (k && BLANK.includes(u[k - 1])) k--;
    if (k > maxChars) return -1;
    let v = 0;
    for (let i = 0; i < maxChars; i++) {
      const p = TEXT6.indexOf(i < k ? u[i] : " ");
      if (p < 0) return -1;
      v = v * 64 + p;
    }
    return v;
  }

  function unpackText6(v, maxChars) {
    const o = new Array(maxChars);
    for (let i = maxChars - 1; i >= 0; i--) { o[i] = TEXT6[v % 64]; v = Math.floor(v / 64); }
    let n = maxChars;
    while (n && o[n - 1] === " ") n--;
    return o.slice(0, n).join("");
  }

  function packGrid(grid) {                    // -1: not a grid
    const g = cleanUp(grid, 16);
    if (!g.length) return GRID_NO_FIX;
    let g6;
    if (g.length === 4) g6 = g + "MM";
    else if (g.length >= 6) g6 = g.slice(0, 6);
    else return -1;
    const c = i => g6.charCodeAt(i), A = 65, Z0 = 48;
    const inr = (x, lo, hi) => x >= lo && x <= hi;
    if (!inr(c(0), A, A + 17) || !inr(c(1), A, A + 17) || !inr(c(2), Z0, Z0 + 9) || !inr(c(3), Z0, Z0 + 9) ||
        !inr(c(4), A, A + 23) || !inr(c(5), A, A + 23)) return -1;
    return (((((c(0) - A) * 18 + (c(1) - A)) * 10 + (c(2) - Z0)) * 10 + (c(3) - Z0)) * 24 + (c(4) - A)) * 24 + (c(5) - A);
  }

  function unpackGrid(v) {
    const u2 = v % 24; v = Math.floor(v / 24);
    const u1 = v % 24; v = Math.floor(v / 24);
    const s2 = v % 10; v = Math.floor(v / 10);
    const s1 = v % 10; v = Math.floor(v / 10);
    const f2 = v % 18, f1 = Math.floor(v / 18);
    return String.fromCharCode(65 + f1, 65 + f2, 48 + s1, 48 + s2, 97 + u1, 97 + u2);
  }

  function packPower(has, dbm) {
    if (!has) return PWR_NA_IDX;
    let best = 0, err = 1 << 30;
    for (let i = 0; i < 28; i++) { const e = Math.abs(POWER_TABLE[i] - dbm); if (e < err) { err = e; best = i; } }
    return best;
  }

  // The 15-bit channel of a self-spot (schema 5) and of a sitrep's net (7.1): upstream's
  // 21 segments [band, Hz, step, channels], 32322 channels, 0x7FFF = none; the rest reserved.
  const FREQ_NA = 0x7FFF, FREQ_COUNT = 32322;
  const FREQ_SEG = [["160m", 1800000, 100, 2001], ["80m", 3500000, 100, 5001], ["60m", 5250000, 100, 1601],
    ["40m", 7000000, 100, 3001], ["30m", 10100000, 100, 501], ["20m", 14000000, 100, 3501],
    ["17m", 18068000, 100, 1001], ["15m", 21000000, 100, 4501], ["12m", 24890000, 100, 1001],
    ["10m", 28000000, 100, 2001], ["10m", 28300000, 100, 2001], ["10m", 29500000, 5000, 41],
    ["6m", 50000000, 100, 1501], ["6m", 50250000, 100, 1001], ["6m", 52500000, 5000, 21],
    ["2m", 144000000, 100, 3501], ["2m", 145200000, 12500, 33], ["2m", 146400000, 5000, 41],
    ["2m", 147420000, 5000, 34], ["70cm", 433400000, 12500, 17], ["70cm", 446000000, 5000, 21]];
  function freqOf(idx) {                       // {band, hz} or null
    if (idx >= FREQ_COUNT) return null;
    for (const [band, hz, step, n] of FREQ_SEG) {
      if (idx < n) return {band, hz: hz + idx * step};
      idx -= n;
    }
    return null;
  }
  const badFreq = fi => fi !== FREQ_NA && fi >= FREQ_COUNT;
  const SPOT_MODE = ["CW", "SSB", "FM", "AM", "OHF500", "OHF2800", "FT8", "FT4", "JS8", "JTTY", "RTTY", "PSK",
    "OLIVIA", "RESERVED", "OTHER", "QRT"];
  const CHECKIN = ["NONE", "OK", "CAMPED", "MOVING", "DELAYED", "LOW_BATT", "WX_HOLD", "ASSIST", "SOS"];
  const PAGE_REASON = ["QSO_REQ", "MAIL_WAITING", "OHF500_NOW", "SKED_NOW", "SPOT_OK", "SPOT_REJECTED", "CHECKIN_OK", "EMCOMM_ACK"];
  const NET_MODE = ["FM", "SSB", "CW", "OHF500", "OHF2800", "JS8", "WINLINK", "OTHER"];
  const POTA_TOP12 = ["CA", "GB", "DE", "AU", "JP", "FR", "IT", "ES", "PL", "NL", "SE", "NZ"];
  // a self-spot's 19-bit activity (OhfdActivityRef::display_ref); "" = none
  function activityRef(v) {
    const n4 = x => String(x).padStart(4, "0");
    if (v < 0x10000) return "US-" + n4(v);
    if (v < 0x40000) return POTA_TOP12[(v - 0x10000) >> 14] + "-" + n4(v & 0x3FFF);
    if (v < 0x50000) return "POTA-" + n4(v & 0xFFFF);
    if (v < 0x7C000) return "SOTA#" + (v - 0x50000);
    if (v < 0x7F000) return "WWFF-" + n4(v - 0x7C000);
    if (v === 0x7F000) return "CQ";
    if (v <= 0x7F004) return "OHF500-S" + (v - 0x7F000);
    if (v === 0x7F005) return "OHF2800";
    if (v === 0x7F006) return "SEE_TEXT";
    if (v === 0x7FFFF) return "";
    return "RSVD-0x" + v.toString(16).toUpperCase().padStart(5, "0");
  }
  // schema 1's altitude: 20 m steps to 15980 m, 120 m above 16000 m; -1 = none
  const balloonAlt = raw => raw === 1023 ? -1 : raw < 800 ? raw * 20 : 16000 + (raw - 800) * 120;

  // a frame: call (2..8 of [0-9A-Z/]), suffix (an extended call's, schema 7.2: 3 more), ssid 0..15,
  // grid ("" = no fix), hasPower + powerDbm, seq 0..7, schema 0..7, p38 (its 38 bits)
  function newFrame(o) {
    return Object.assign({call: "", suffix: "", ssid: 0, grid: "", hasPower: false, powerDbm: 0, seq: 0, schema: 0, p38: 0}, o || {});
  }
  // "CALL" + suffix + "-SSID" (SSID 0: none)
  function fullCall(f) { return f.ssid ? `${f.call}${f.suffix}-${f.ssid}` : f.call + f.suffix; }
  // schema 0: caps + a tag of <= 5 characters of the 6-bit alphabet
  function payloadBeacon(f, caps, tag) {
    const t = packText6(tag || "", 5);
    if (t < 0) return false;
    f.schema = 0; f.p38 = (caps & 0xFF) * 2 ** 30 + t; f.suffix = "";
    return true;
  }
  // schema 4: category 0..3 + a text of <= 6 characters
  function payloadText(f, category, text) {
    const t = packText6(text || "", 6);
    if (t < 0) return false;
    f.schema = 4; f.p38 = (category & 3) * 2 ** 36 + t; f.suffix = "";
    return true;
  }

  // the 15 information bytes (null: a field it cannot carry)
  function pack(f) {
    const ssid = f.ssid | 0, schema = f.schema | 0;
    if (ssid < 0 || ssid > 15 || schema < 0 || schema > 7) return null;
    const call = cleanUp(f.call || "", 32);
    if (call.length < 2 || call.length > CALL_CHARS_BASE) return null;
    const call42 = packBase38(call, CALL_CHARS_BASE);
    if (call42 < 0) return null;
    const grid25 = packGrid(f.grid || "");
    if (grid25 < 0) return null;
    let p38 = (f.p38 || 0) % 2 ** 38;
    if (schema === 7 && bf(p38, 35, 3) === 2) {          // an extended call: the suffix rides in the payload
      const suf = packBase38(f.suffix || "", 3);
      if (suf < 0) return null;
      p38 = 2 * 2 ** 35 + suf * 2 ** 19 + p38 % 2 ** 19;
    }
    const fields = [call42, ssid, grid25, packPower(f.hasPower, f.powerDbm), f.seq & 7, schema, p38];
    const bits = [42, 4, 25, 5, 3, 3, 38];
    const out = new Uint8Array(INFO_BYTES);
    let pos = 0;
    for (let k = 0; k < 7; k++) {
      for (let i = bits[k] - 1; i >= 0; i--) {
        if (bf(fields[k], i, 1)) out[pos >> 3] |= 1 << (7 - (pos & 7));
        pos++;
      }
    }
    return out;
  }

  // 15 bytes -> a frame, strictly canonical (null: noise, not a frame)
  function unpack(raw) {
    let pos = 0;
    const rd = n => { let v = 0; for (let i = 0; i < n; i++, pos++) v = v * 2 + ((raw[pos >> 3] >> (7 - (pos & 7))) & 1); return v; };
    const call42 = rd(42), ssid = rd(4), grid25 = rd(25), pwr5 = rd(5), seq = rd(3), schema = rd(3), p38 = rd(38);
    const f = newFrame();
    const call = unpackBase38(call42, CALL_CHARS_BASE, true, 9);
    if (call === null || call.length < 2) return null;
    f.call = call;
    if (grid25 === GRID_NO_FIX) f.grid = "";
    else if (grid25 < GRID_MAX_VALID) f.grid = unpackGrid(grid25);
    else return null;
    if (pwr5 === PWR_NA_IDX) f.hasPower = false;
    else if (pwr5 < 28) { f.hasPower = true; f.powerDbm = POWER_TABLE[pwr5]; }
    else return null;
    switch (schema) {                                   // the canonical checks of unpack_ohfd_frame
    case 1: { const g8 = bf(p38, 26, 7); if (g8 !== 127 && g8 > 99) return null; break; }
    case 2: { const h = bf(p38, 10, 6); if (h !== 63 && h > 50) return null; break; }
    case 5: if (badFreq(bf(p38, 23, 15))) return null; break;
    case 6: if (bf(p38, 19, 5) === 30 || p38 % 16 > 8) return null; break;
    case 7:
      switch (bf(p38, 35, 3)) {
      case 0: if (unpackBase38(bf(p38, 3, 32), 6, true, 8) === null) return null; break;
      case 1: if (badFreq(bf(p38, 3, 15))) return null; break;
      case 2: { const s = unpackBase38(bf(p38, 19, 16), 3, false, 4); if (s === null) return null; f.suffix = s; break; }
      default: break;
      }
      break;
    default: break;
    }
    f.ssid = ssid; f.seq = seq; f.schema = schema; f.p38 = p38;
    return f;
  }

  const SCHEMA_NAMES = ["beacon", "balloon", "weather", "aprs_telemetry", "short_text", "self_spot", "precision_pos", "control"];
  function schemaName(s) { return SCHEMA_NAMES[s] || "?"; }

  // a JSON string of the 6-bit alphabet / a call: only '"' (and '\') escaped, as the C
  function jstr(s) { return '"' + s.replace(/["\\]/g, m => "\\" + m) + '"'; }
  const orNull = (cond, v) => cond ? String(v) : "null";

  const tenths = x => (x / 10).toFixed(1);               // x: whole tenths
  // "...idx": is written: the index, its Hz and band (null: none)
  function jsonFreq(idx, hzKey, bandKey) {
    const q = freqOf(idx);
    return q ? `${idx},"${hzKey}":${q.hz},"${bandKey}":"${q.band}"` : `null,"${hzKey}":null,"${bandKey}":null`;
  }

  // the payload as upstream's ohfd_payload_to_json writes it
  function payloadJson(f) {
    const p = f.p38;
    switch (f.schema) {
    case 0:
      return `{"kind":"beacon","caps":${bf(p, 30, 8)},"tag":${jstr(unpackText6(p % 2 ** 30, 5))}}`;
    case 1: {
      const gt = bf(p, 33, 5), g8 = bf(p, 26, 7), alt = balloonAlt(bf(p, 16, 10)), tmp = bf(p, 10, 6), v = bf(p, 4, 6), sp = p % 16;
      return `{"kind":"balloon","gps_even_sec":${orNull(gt < 30, gt * 2)},"gps_live":${gt < 30},"gps_stale":${gt === 30},` +
        `"grid8_suffix":${orNull(g8 !== 127, g8)},"altitude_m":${orNull(alt >= 0, alt)},"temp_c":${orNull(tmp !== 63, tmp * 2 - 70)},` +
        `"voltage_mv":${orNull(v !== 63, 1800 + v * 60)},"speed_kt":${orNull(sp !== 15, sp * 12)}}`;
    }
    case 2: {
      const v = bf(p, 31, 7), tmp = bf(p, 23, 8), pr = bf(p, 16, 7), h = bf(p, 10, 6), w = bf(p, 5, 5);
      return `{"kind":"weather","voltage_v":${v !== 127 ? tenths(v * 2) : "null"},"temp_c":${tmp !== 255 ? tenths(tmp * 5 - 450) : "null"},` +
        `"pressure_hpa":${orNull(pr !== 127, 930 + pr)},"humidity_pct":${orNull(h !== 63, h * 2)},` +
        `"wind_kt":${orNull(w !== 31, w * 2)},"alarm_flags":${p % 32}}`;
    }
    case 3:
      return `{"kind":"aprs_telemetry","ch":[${bf(p, 30, 8)},${bf(p, 22, 8)},${bf(p, 14, 8)},${bf(p, 6, 8)}],"digital_bits":${p % 64}}`;
    case 4:
      return `{"kind":"short_text","category":${bf(p, 36, 2)},"text":${jstr(unpackText6(p % 2 ** 36, 6))}}`;
    case 5: {
      const ac = p % 2 ** 19, md = bf(p, 19, 4);
      return `{"kind":"self_spot","freq_idx":${jsonFreq(bf(p, 23, 15), "freq_hz", "band")},"mode_id":${md},"mode":"${SPOT_MODE[md]}",` +
        `"activity_ref":${ac},"activity":"${activityRef(ac)}"}`;
    }
    case 6: {
      const c = bf(p, 19, 5), sp = bf(p, 14, 5), v = bf(p, 9, 5), tmp = bf(p, 4, 5), st = p % 16;
      return `{"kind":"precision_pos","lat_sub7":${bf(p, 31, 7)},"lon_sub7":${bf(p, 24, 7)},"course_deg":${orNull(c < 30, c * 12)},` +
        `"speed_kt":${orNull(sp !== 31, sp * 2)},"voltage_v":${v !== 31 ? tenths(v * 5) : "null"},"temp_c":${orNull(tmp !== 31, tmp * 4 - 40)},` +
        `"check_in_status":${st},"check_in_status_label":"${CHECKIN[st] || "RESERVED"}"}`;
    }
    default: {                                          // 7: control, by its 3-bit sub-type
      const sub = bf(p, 35, 3), b = p % 2 ** 35;
      if (sub === 0) return `{"kind":"page_ack","sub_id":0,"target_call":"${unpackBase38(bf(b, 3, 32), 6, true, 8) || ""}",` +
        `"reason":${b % 8},"reason_label":"${PAGE_REASON[b % 8]}"}`;
      if (sub === 1) {
        const v = bf(b, 18, 5);
        return `{"kind":"emcomm_sitrep","sub_id":1,"severity":${bf(b, 31, 4)},"needs_mask":${bf(b, 27, 4)},"headcount_bucket":${bf(b, 23, 4)},` +
          `"battery_v":${v !== 31 ? tenths(v * 5) : "null"},"net_freq_idx":${jsonFreq(bf(b, 3, 15), "net_freq_hz", "net_band")},` +
          `"net_mode":${b % 8},"net_mode_label":"${NET_MODE[b % 8]}"}`;
      }
      if (sub === 2) return `{"kind":"extended_call","sub_id":2,"call_suffix":"${f.suffix}","caps":${bf(b, 11, 8)},"aux11":${b % 2 ** 11}}`;
      return `{"kind":"${sub === 7 ? "raw" : "control_reserved"}","sub_id":${sub},"bits35_hex":"0x${b.toString(16).toUpperCase().padStart(9, "0")}"}`;
    }
    }
  }

  // a short line: "BEACON POTA", "BALLOON 12340 m", "SPOT 14062.0 CW US-3186" ... (no tier).
  // Its first word -- BEACON BALLOON WEATHER TELEMETRY TEXT SPOT POSITION PAGE SITREP CONTROL --
  // says what the frame is
  function khzOf(idx) { const q = freqOf(idx); return q ? ` ${Math.floor(q.hz / 1000)}.${Math.floor(q.hz % 1000 / 100)}` : ""; }
  function payloadBrief(f) {
    const p = f.p38;
    switch (f.schema) {
    case 0: { const t = unpackText6(p % 2 ** 30, 5); return t ? "BEACON " + t : "BEACON"; }
    case 1: { const alt = balloonAlt(bf(p, 16, 10)); return alt >= 0 ? `BALLOON ${alt} m` : "BALLOON"; }
    case 2: return "WEATHER";
    case 3: return "TELEMETRY";
    case 4: { const t = unpackText6(p % 2 ** 36, 6); return t ? "TEXT " + t : "TEXT"; }
    case 5: { const ac = activityRef(p % 2 ** 19); return `SPOT${khzOf(bf(p, 23, 15))} ${SPOT_MODE[bf(p, 19, 4)]}${ac ? " " + ac : ""}`; }
    case 6: return p % 16 ? "POSITION " + (CHECKIN[p % 16] || "RESERVED") : "POSITION";
    default:
      switch (bf(p, 35, 3)) {
      case 0: return `PAGE ${unpackBase38(bf(p, 3, 32), 6, true, 8) || ""} ${PAGE_REASON[p % 8]}`;
      case 1: return `SITREP severity ${bf(p, 31, 4)}, net${khzOf(bf(p, 3, 15))} ${NET_MODE[p % 8]}`;
      case 2: return "BEACON";                          // an extended call: the call says it
      default: return "CONTROL";
      }
    }
  }

  function frameEq(a, b) {
    return a.call === b.call && a.suffix === b.suffix && a.ssid === b.ssid && a.grid === b.grid &&
      a.hasPower === b.hasPower && (!a.hasPower || a.powerDbm === b.powerDbm) && a.seq === b.seq &&
      a.schema === b.schema && a.p38 === b.p38;
  }

  // ── CRC, LDPC encoder, whitening, interleaver, symbols ───────────────
  function circ8Mul(u, g) {
    let acc = 0;
    for (let r = 0; r < 8; r++) if ((u >> (7 - r)) & 1) acc ^= r ? ((g >> r) | (g << (8 - r))) & 0xFF : g;
    return acc;
  }

  function ldpcEncode(msg) {
    const cw = new Uint8Array(54);
    cw.set(msg.subarray(0, MSG_BYTES));
    for (let bj = 0; bj < 36; bj++) {
      let acc = 0;
      for (let bi = 0; bi < MSG_BYTES; bi++) acc ^= circ8Mul(msg[bi], G_CIRC[bi * 36 + bj]);
      cw[MSG_BYTES + bj] = acc;
    }
    return cw;
  }

  // the LFSR mask (x^16+x^14+x^13+x^11+1 from 0xACE1)
  let WHITEN = null;
  function whitenBits() {
    if (WHITEN) return WHITEN;
    WHITEN = new Uint8Array(CODE_BITS);
    let lfsr = 0xACE1;
    for (let i = 0; i < CODE_BITS; i++) {
      WHITEN[i] = lfsr & 1;
      const fb = (lfsr ^ (lfsr >> 2) ^ (lfsr >> 3) ^ (lfsr >> 5)) & 1;
      lfsr = ((lfsr >> 1) | (fb << 15)) & 0xFFFF;
    }
    return WHITEN;
  }

  function interleaveIdx(i) { return (i * 137 + 19) % CODE_BITS; }

  // the frame's 172 channel symbols, tones 0..7 (null: not packable)
  function encodeSymbols(f, tier) {
    const info = pack(f);
    if (!info) return null;
    const msg = new Uint8Array(MSG_BYTES);
    msg.set(info);
    const crc = crc24q(info);
    msg[15] = (crc >> 16) & 0xFF; msg[16] = (crc >> 8) & 0xFF; msg[17] = crc & 0xFF;
    const cw = ldpcEncode(msg), w = whitenBits(), inter = new Uint8Array(CODE_BITS);
    for (let i = 0; i < CODE_BITS; i++) inter[interleaveIdx(i)] = ((cw[i >> 3] >> (7 - (i & 7))) & 1) ^ w[i];
    const syms = new Uint8Array(SYMBOLS);
    let o = 0, d = 0;
    for (let b = 0; b < 4; b++) {
      for (let j = 0; j < 7; j++) syms[o++] = COSTAS[tier][j];
      if (b < 3) for (let j = 0; j < 48; j++, d++) syms[o++] = GRAY8_ENC[(inter[3 * d] << 2) | (inter[3 * d + 1] << 1) | inter[3 * d + 2]];
    }
    return syms;
  }

  // ── the decimator: USB audio -> 800 Hz complex baseband ───────────────
  function bhLpf(half, fc) {
    const len = 2 * half + 1, h = new Float64Array(len);
    let sum = 0;
    for (let i = 0; i < len; i++) {
      const m = i - half;
      const sinc = m === 0 ? 2.0 * fc : Math.sin(TAU * fc * m) / (Math.PI * m);
      const u = TAU * i / (len - 1);
      const win = 0.35875 - 0.48829 * Math.cos(u) + 0.14128 * Math.cos(2.0 * u) - 0.01168 * Math.cos(3.0 * u);
      h[i] = sinc * win;
      sum += h[i];
    }
    for (let i = 0; i < len; i++) h[i] /= sum;
    return h;
  }

  function Stage(half, fcNorm, decim) {
    this.len = 2 * half + 1; this.decim = decim; this.phase = 0;
    this.taps = bhLpf(half, fcNorm);
    this.cap = this.len + 4096;
    this.br = new Float64Array(this.cap); this.bi = new Float64Array(this.cap);
    this.n = half;                                      // upstream's half of zeros up front
  }
  // xr/xi[0..n) in, the outputs appended to or/oi from no; returns the new count
  Stage.prototype.run = function (xr, xi, n, or, oi, no) {
    if (this.n + n > this.cap) {
      this.cap = this.n + n + 4096;
      const nr = new Float64Array(this.cap), ni = new Float64Array(this.cap);
      nr.set(this.br.subarray(0, this.n)); ni.set(this.bi.subarray(0, this.n));
      this.br = nr; this.bi = ni;
    }
    const br = this.br, bi = this.bi, taps = this.taps, len = this.len, dec = this.decim;
    br.set(xr.subarray(0, n), this.n); bi.set(xi.subarray(0, n), this.n);
    this.n += n;
    let p = 0, ph = this.phase;
    while (p + len <= this.n) {
      if (ph === 0) {
        let ar = 0, ai = 0;
        for (let j = 0; j < len; j++) { const t = taps[j]; ar = ar + br[p + j] * t; ai = ai + bi[p + j] * t; }
        or[no] = ar; oi[no] = ai; no++;
      }
      if (++ph >= dec) ph = 0;
      p++;
    }
    this.phase = ph;
    br.copyWithin(0, p, this.n); bi.copyWithin(0, p, this.n);
    this.n -= p;
    return no;
  };

  // USB audio at fsIn (a whole multiple of 800 Hz) -> 800 Hz complex baseband around
  // centerHz, stateful: the NCO and both FIR delay lines kept across pushes. At 48 kHz
  // upstream's OhfdStreamingDecimator (/15 /4); elsewhere the same two Blackman-Harris
  // stages in Hz (passband +-105 Hz, stopband by +-150 Hz).
  function Decim(fsIn, centerHz) {
    const total = lround(fsIn / FS);
    if (total < 2 || Math.abs(total * FS - fsIn) > 1e-6) throw new RangeError("OhfDeep: the audio rate must be a whole multiple of 800 Hz");
    let d2 = total % 4 === 0 ? 4 : total % 3 === 0 ? 3 : total % 2 === 0 ? 2 : 1;
    let d1 = Math.trunc(total / d2);
    if (d1 < 2) { d1 = total; d2 = 1; }
    const fsMid = fsIn / d1;
    // stage 1: 420 Hz, 2.5 ms of taps, more where the mid rate's alias would reach +-150 Hz
    let half1 = lround(60.0 * fsIn / 48000.0);
    const need1 = Math.ceil(2.0 * fsIn / (fsMid - 570.0));
    if (need1 > half1) half1 = need1;
    this.s1 = new Stage(half1, 420.0 / fsIn, d1);
    // stage 2: 116 Hz, 0.16 s of taps
    this.s2 = new Stage(lround(256.0 * fsMid / 3200.0), 116.0 / fsMid, d2);
    const w = -TAU * centerHz / fsIn;
    this.oR = 1; this.oI = 0; this.sR = Math.cos(w); this.sI = Math.sin(w); this.renorm = 0;
    this.cap = 0;
  }
  // x[0..n) in; returns {re, im, n}: views valid until the next push
  Decim.prototype.push = function (x, n) {
    if (n == null) n = x.length;
    if (n + 2 > this.cap) {
      this.cap = n + 1024;
      this.mr = new Float64Array(this.cap); this.mi = new Float64Array(this.cap);
      this.dr = new Float64Array(this.cap); this.di = new Float64Array(this.cap);
      this.yr = new Float64Array(this.cap); this.yi = new Float64Array(this.cap);
    }
    const mr = this.mr, mi = this.mi, sR = this.sR, sI = this.sI;
    let oR = this.oR, oI = this.oI;
    for (let i = 0; i < n; i++) {
      const s = 2.0 * x[i];
      mr[i] = oR * s; mi[i] = oI * s;
      const t = oR * sR - oI * sI; oI = oR * sI + oI * sR; oR = t;
      if (++this.renorm >= 16384) {
        this.renorm = 0;
        const a = cabs(oR, oI);
        if (a > 0.0 && isFinite(a)) { oR = oR / a; oI = oI / a; } else { oR = 1; oI = 0; }
      }
    }
    this.oR = oR; this.oI = oI;
    const nm = this.s1.run(mr, mi, n, this.dr, this.di, 0);
    const no = this.s2.run(this.dr, this.di, nm, this.yr, this.yi, 0);
    return {re: this.yr.subarray(0, no), im: this.yi.subarray(0, no), n: no};
  };

  // ── QRM / QRN preprocessing ───────────────────────────────────────────
  // blank_ohfd_qrn_local: impulses zeroed against the level of their own 2 s (a threshold
  // over the whole 130 s zeroed a strong frame itself: 27 s of a steady envelope in a quiet
  // ring is an outlier too). A block whose kurtosis says no impulse is left alone, and so is
  // a run over 300 ms -- a signal's start, not a crash -- or one that only ends at a block's
  // edge with the signal going on behind it.
  const QRN_WIN = 1600, QRN_MIN = 128, QRN_RUN = 240, QRN_CONT = 160;
  function kurtosisOf(wr, wi, a, n) {
    let sp = 0, sp2 = 0;
    for (let i = a; i < a + n; i++) { const p = wr[i] * wr[i] + wi[i] * wi[i]; sp += p; sp2 += p * p; }
    const m2 = sp / n;
    if (m2 <= 1e-18) return 0;
    return (sp2 / n) / (m2 * m2) - 2.0;                 // not finite: a sample is not
  }
  function qrnGoesOn(wr, wi, a, n, th) {
    if (n < 32) return false;
    let above = 0;
    for (let i = a; i < a + n; i++) if (cabs(wr[i], wi[i]) > th) above++;
    return above * 2 >= n;
  }
  function blankQrnLocal(wr, wi, n, sigma, gate) {
    if (!n) return;
    const nb = Math.ceil(n / QRN_WIN);
    let flag = null, th = null, m = null;
    for (let b = 0; b < nb; b++) {
      const at = b * QRN_WIN, cn = Math.min(QRN_WIN, n - at), kurt = kurtosisOf(wr, wi, at, cn), bad = !isFinite(kurt);
      if (cn >= QRN_MIN && (bad || kurt >= gate)) {
        if (!flag) { flag = new Uint8Array(n); th = new Float64Array(nb).fill(Infinity); m = new Float64Array(QRN_WIN); }
        let k = 0;
        for (let i = at; i < at + cn; i++) { const a = cabs(wr[i], wi[i]); if (isFinite(a)) m[k++] = a; }
        let rms = 1e-12;
        if (k) {
          const hi = nth(m, k, k >> 1);                 // every element before it is no larger
          let lo = hi;
          if (k % 2 === 0) { lo = m[0]; for (let i = 1; i < k >> 1; i++) if (m[i] > lo) lo = m[i]; }
          rms = (k % 2 ? hi : 0.5 * (lo + hi)) / 0.8325546111576977;
          if (!(rms > 1e-12)) rms = 1e-12;
        }
        th[b] = sigma * rms;
        for (let i = at; i < at + cn; i++) { const a = cabs(wr[i], wi[i]); if (isFinite(a) && a > th[b]) flag[i] = 1; }
      }
      if (bad) for (let i = at; i < at + cn; i++) if (!isFinite(wr[i]) || !isFinite(wi[i])) { wr[i] = 0; wi[i] = 0; }
    }
    if (!flag) return;
    for (let i = 0; i < n;) {
      if (!flag[i]) { i++; continue; }
      const s0 = i;
      while (i < n && flag[i]) i++;
      if (i - s0 > QRN_RUN) continue;
      if (s0 && s0 % QRN_WIN === 0 && qrnGoesOn(wr, wi, s0 - QRN_CONT, QRN_CONT, th[s0 / QRN_WIN])) continue;
      if (i < n && i % QRN_WIN === 0 && qrnGoesOn(wr, wi, i, Math.min(QRN_CONT, n - i), th[i / QRN_WIN - 1])) continue;
      wr.fill(0, s0, i); wi.fill(0, s0, i);
    }
  }

  // A strong wide signal longer than the blanker above touches -- an OHF burst on the same dial,
  // another data burst, a voice's splatter: 100-ms blocks over 10 dB above the ring's median whose
  // spectrum is flat over the band's +-100 Hz are zeroed, 300 ms of them or more. A frame, however
  // strong, is a tone at a time in a block: its median bin stays far under the mean. Not upstream's:
  // its v0.7.1 leaves such a burst in, and a weak frame elsewhere in the 130 s is lost with it.
  const WIDE_BLK = 80, WIDE_BINS = 21, WIDE_RUN = 3;
  const wideC = Float64Array.from({length: WIDE_BLK}, (_, i) => Math.cos(TAU * i / WIDE_BLK));
  const wideS = Float64Array.from({length: WIDE_BLK}, (_, i) => -Math.sin(TAU * i / WIDE_BLK));
  const wideP = new Float64Array(WIDE_BINS);
  function blockWide(wr, wi, a) {
    let sum = 0;
    for (let k = 0; k < WIDE_BINS; k++) {
      const st = (k + WIDE_BLK - (WIDE_BINS >> 1)) % WIDE_BLK;
      let re = 0, im = 0;
      for (let i = 0, at = 0; i < WIDE_BLK; i++) {
        const xr = wr[a + i], xi = wi[a + i], c = wideC[at], s = wideS[at];
        re += xr * c - xi * s;
        im += xr * s + xi * c;
        if ((at += st) >= WIDE_BLK) at -= WIDE_BLK;
      }
      wideP[k] = re * re + im * im;
      sum += wideP[k];
    }
    return nth(wideP, WIDE_BINS, WIDE_BINS >> 1) * WIDE_BINS > 0.2 * sum;
  }
  function blankWide(wr, wi, n) {
    const nb = Math.floor(n / WIDE_BLK);
    if (nb < 8) return;
    const p = new Float64Array(nb);
    for (let b = 0; b < nb; b++) {
      let s = 0;
      for (let i = b * WIDE_BLK; i < (b + 1) * WIDE_BLK; i++) s += wr[i] * wr[i] + wi[i] * wi[i];
      p[b] = isFinite(s) ? s : 0;
    }
    const th = 10.0 * nth(p.slice(), nb, nb >> 1);
    if (!(th > 0)) return;
    for (let b = 0; b < nb;) {
      let e = b;
      while (e < nb && p[e] > th) e++;
      if (e - b < WIDE_RUN) { b = e + 1; continue; }
      for (let k = b; k < e;) {
        const s0 = k;
        while (k < e && blockWide(wr, wi, k * WIDE_BLK)) k++;
        if (k - s0 >= WIDE_RUN) { wr.fill(0, s0 * WIDE_BLK, k * WIDE_BLK); wi.fill(0, s0 * WIDE_BLK, k * WIDE_BLK); }
        k++;
      }
      b = e + 1;
    }
  }

  // <x . e^{-i(2 pi f0 t + pi drift t^2)}> over the whole buffer
  function chirpCorr(wr, wi, n, f0, drift) {
    const invFs = 1.0 / FS, kLin = -TAU * f0 * invFs, kQuad = -0.5 * TAU * drift * invFs * invFs;
    let oR = 1, oI = 0, sR = Math.cos(kLin), sI = Math.sin(kLin);
    const dR = Math.cos(2.0 * kQuad), dI = Math.sin(2.0 * kQuad);
    let aR = 0, aI = 0;
    for (let i = 0; i < n; i++) {
      const xr = wr[i], xi = wi[i];
      aR = aR + (xr * oR - xi * oI); aI = aI + (xr * oI + xi * oR);
      let t = oR * sR - oI * sI; oI = oR * sI + oI * sR; oR = t;
      t = sR * dR - sI * dI; sI = sR * dI + sI * dR; sR = t;
    }
    const s = 1.0 / n;
    return [aR * s, aI * s];
  }

  // the same over a centred window of winSec, phase centred on the buffer's middle
  function chirpCorrWin(wr, wi, n, fMid, drift, winSec) {
    let wn = lround(winSec * FS);
    if (wn < 800) wn = 800;
    if (wn > n) wn = n;
    const s0 = Math.floor((n - wn) / 2), invFs = 1.0 / FS, n0 = s0 - 0.5 * n;
    const kLin = -TAU * fMid * invFs, kQuad = -0.5 * TAU * drift * invFs * invFs;
    const ph0 = kLin * n0 + kQuad * n0 * n0, dph0 = kLin + kQuad * (2.0 * n0 + 1.0), ddph = 2.0 * kQuad;
    let oR = Math.cos(ph0), oI = Math.sin(ph0), sR = Math.cos(dph0), sI = Math.sin(dph0);
    const dR = Math.cos(ddph), dI = Math.sin(ddph);
    let aR = 0, aI = 0;
    for (let i = s0; i < s0 + wn; i++) {
      const xr = wr[i], xi = wi[i];
      aR = aR + (xr * oR - xi * oI); aI = aI + (xr * oI + xi * oR);
      let t = oR * sR - oI * sI; oI = oR * sI + oI * sR; oR = t;
      t = sR * dR - sI * dI; sI = sR * dI + sI * dR; sR = t;
    }
    return [aR / wn, aI / wn];
  }

  // persistent / drifting CW carriers out, in the time domain (12 at most)
  function exciseCw(wr, wi, len) {
    const segLen = 800, nFft = 2048;
    if (len < segLen * 8) return;
    const hann = new Float64Array(segLen);
    for (let i = 0; i < segLen; i++) hann[i] = 0.5 * (1.0 - Math.cos(TAU * i / (segLen - 1)));
    const maxSegs = 48, totalSegs = Math.floor(len / segLen);
    let stride = Math.floor(totalSegs / maxSegs);
    if (stride < 1) stride = 1;
    const starts = [];
    for (let s = 0; s < totalSegs && starts.length < maxSegs; s += stride) starts.push(s * segLen);
    const nSegs = starts.length;
    if (nSegs < 6) return;
    const B = fftBuf(nFft), fbr = B.re, fbi = B.im;
    const pows = new Float32Array(nSegs * nFft), col = new Float32Array(nSegs), pct = new Float32Array(nFft), scr = new Float32Array(nFft);
    const peakSb = new Int32Array(nSegs), peakV = new Float32Array(nSegs), meds = new Float32Array(nSegs);
    const ptT = new Float64Array(nSegs), ptF = new Float64Array(nSegs);
    const dur = len / FS, binHz = FS / nFft;
    for (let iter = 0; iter < 12; iter++) {
      for (let si = 0; si < nSegs; si++) {
        const s0 = starts[si];
        for (let u = 0; u < segLen; u++) { fbr[u] = wr[s0 + u] * hann[u]; fbi[u] = wi[s0 + u] * hann[u]; }
        fbr.fill(0, segLen); fbi.fill(0, segLen);
        fftPow2(fbr, fbi, false);
        const off = si * nFft;
        let pb = 0, pv = 0;
        for (let b = 0; b < nFft; b++) {
          const p = fr(fbr[b] * fbr[b] + fbi[b] * fbi[b]);
          pows[off + b] = p;
          if (p > pv) { pv = p; pb = b; }
        }
        peakSb[si] = pb <= nFft / 2 ? pb : pb - nFft;
        peakV[si] = pv;
        scr.set(pows.subarray(off, off + nFft));
        const m = nth(scr, nFft, nFft / 2);
        meds[si] = m > F1E18 ? m : F1E18;
      }
      const p35 = Math.floor(nSegs * 35 / 100);
      let peakBin = 0, peakVal = 0;
      for (let b = 0; b < nFft; b++) {
        for (let si = 0; si < nSegs; si++) col[si] = pows[si * nFft + b];
        const v = nth(col, nSegs, p35);
        pct[b] = v;
        if (v > peakVal) { peakVal = v; peakBin = b; }
      }
      scr.set(pct);
      const nf = nth(scr, nFft, nFft / 2);
      const floor_ = nf > F1E18 ? nf : F1E18;

      let bestF0 = 0, bestDrift = 0, detected = false;
      // a drifting CW line: strong narrow peaks along one line in >= 60 % of the segments
      let np = 0;
      for (let si = 0; si < nSegs; si++) {
        if (fr(peakV[si] / meds[si]) >= 32) {
          ptT[np] = (starts[si] + 0.5 * segLen) / FS;
          ptF[np] = peakSb[si] * binHz;
          np++;
        }
      }
      let minIn = Math.floor((nSegs * 60 + 99) / 100);
      if (minIn < 5) minIn = 5;
      if (np >= minIn) {
        let bestIn = 0, bl0 = 0, bl1 = 0;
        let sp = Math.floor(np / 12);
        if (sp < 1) sp = 1;
        for (let a = 0; a < np; a += sp) {
          for (let b = a + 1; b < np; b += sp) {
            const dt = ptT[b] - ptT[a];
            if (dt < 3.0) continue;
            const slope = (ptF[b] - ptF[a]) / dt;
            if (Math.abs(slope) > 0.25) continue;
            const f0t = ptF[a] - slope * ptT[a];
            let inn = 0;
            for (let q = 0; q < np; q++) if (Math.abs(ptF[q] - (f0t + slope * ptT[q])) <= 1.2) inn++;
            if (inn > bestIn) { bestIn = inn; bl0 = f0t; bl1 = slope; }
          }
        }
        if (bestIn >= minIn) {
          let st = 0, sf = 0, stt = 0, stf = 0, cnt = 0;
          for (let q = 0; q < np; q++) {
            if (Math.abs(ptF[q] - (bl0 + bl1 * ptT[q])) <= 1.2) {
              st += ptT[q]; sf += ptF[q]; stt += ptT[q] * ptT[q]; stf += ptT[q] * ptF[q]; cnt += 1.0;
            }
          }
          const den = cnt * stt - st * st;
          let icpt = bl0, slope = bl1;
          if (Math.abs(den) > 1e-6) { slope = (cnt * stf - st * sf) / den; icpt = (sf - slope * st) / cnt; }
          if (Math.abs(slope * dur) >= 0.15) { bestF0 = icpt; bestDrift = slope; detected = true; }
        }
      }
      // branch A: a stationary carrier >= 10.5 dB over the floor in the 35th percentile
      if (!detected && fr(peakVal / floor_) >= F11_2) {
        const sb = peakBin <= nFft / 2 ? peakBin : peakBin - nFft;
        bestF0 = sb * FS / nFft;
        bestDrift = 0;
        detected = true;
      }
      if (!detected) break;
      let amp, bestPow;
      if (Math.abs(bestDrift) > 1e-9) {
        const tMid = 0.5 * dur;
        let curFm = bestF0 + bestDrift * tMid, curDr = bestDrift;
        const d1 = dur > 1.0 ? dur : 1.0;
        const stages = [
          [4.0 < dur ? 4.0 : dur, 0.10, 0.008, 5, 4],
          [12.0 < dur ? 12.0 : dur, 0.03, 0.0025, 4, 3],
          [28.0 < dur ? 28.0 : dur, 0.012, 0.0008, 4, 3],
          [dur, 0.004, 0.25 / d1, 4, 3],
          [dur, 0.0008, 0.05 / d1, 4, 3],
        ];
        for (let s = 0; s < 5; s++) {
          const bfm = curFm, bdr = curDr, nfS = stages[s][3], ndS = stages[s][4];
          let bp = -1.0;
          for (let kf = -nfS; kf <= nfS; kf++) {
            const fm = bfm + kf * stages[s][1];
            for (let kd = -ndS; kd <= ndS; kd++) {
              const dr = bdr + kd * stages[s][2];
              const c = chirpCorrWin(wr, wi, len, fm, dr, stages[s][0]), p = c[0] * c[0] + c[1] * c[1];
              if (p > bp) { bp = p; curFm = fm; curDr = dr; }
            }
          }
        }
        bestDrift = curDr;
        bestF0 = curFm - curDr * tMid;
        amp = chirpCorr(wr, wi, len, bestF0, bestDrift);
        bestPow = amp[0] * amp[0] + amp[1] * amp[1];
      } else {
        amp = chirpCorr(wr, wi, len, bestF0, 0.0);
        bestPow = amp[0] * amp[0] + amp[1] * amp[1];
        const dfs = [0.08, 0.015, 0.002];
        for (let s = 0; s < 3; s++) {
          const base = bestF0;
          for (let k = -4; k <= 4; k++) {
            if (!k) continue;
            const f = base + k * dfs[s];
            const a = chirpCorr(wr, wi, len, f, 0.0), p = a[0] * a[0] + a[1] * a[1];
            if (p > bestPow) { bestPow = p; bestF0 = f; amp = a; }
          }
        }
      }
      if (bestPow <= 1e-18) break;
      const invFs = 1.0 / FS, kLin = TAU * bestF0 * invFs, kQuad = 0.5 * TAU * bestDrift * invFs * invFs;
      let oR = 1, oI = 0, sR = Math.cos(kLin), sI = Math.sin(kLin);
      const dR = Math.cos(2.0 * kQuad), dI = Math.sin(2.0 * kQuad), aR = amp[0], aI = amp[1];
      for (let i = 0; i < len; i++) {
        wr[i] = wr[i] - (aR * oR - aI * oI); wi[i] = wi[i] - (aR * oI + aI * oR);
        let t = oR * sR - oI * sI; oI = oR * sI + oI * sR; oR = t;
        t = sR * dR - sI * dI; sI = sR * dI + sI * dR; sR = t;
      }
    }
  }

  function preprocess(wr, wi, n) {
    blankWide(wr, wi, n);
    blankQrnLocal(wr, wi, n, 3.5, 2.0);
    exciseCw(wr, wi, n);
    blankQrnLocal(wr, wi, n, 3.2, 2.5);
  }

  function robustNoiseVar(p, n) {
    if (!n) return 1e-18;
    const med = nth(p, n, n >> 1) / Math.LN2;
    return med > 1e-18 ? med : 1e-18;
  }

  // SIC: the decoded frame rebuilt (fractional start, 4-segment LS gain) and
  // subtracted where that lowers the energy
  function subtractDecoded(wr, wi, len, frame, tier, start, f0, drift) {
    const syms = encodeSymbols(frame, tier);
    if (!syms) return;
    const nSym = tierSps(tier), flen = SYMBOLS * nSym;
    const sb = Math.floor(start);
    if (sb < 0 || sb + flen > len) return;
    const s0 = sb, frac = start - sb, df = tierDf(tier), invFs = 1.0 / FS;
    const rR = new Float64Array(flen), rI = new Float64Array(flen);
    let phase = 0;
    for (let i = 0; i < flen; i++) {
      let tRel = i - frac;
      if (tRel < 0) tRel = 0;
      let si = Math.floor(tRel / nSym);
      if (si > SYMBOLS - 1) si = SYMBOLS - 1;
      const f = f0 + syms[si] * df + drift * (tRel * invFs);
      rR[i] = Math.cos(phase); rI[i] = Math.sin(phase);
      phase = (phase + TAU * f * invFs) % TAU;
      if (phase < 0) phase += TAU;
    }
    const ns = 4, seg = Math.floor(flen / ns);
    const centers = new Float64Array(ns), gR = new Float64Array(ns), gI = new Float64Array(ns);
    for (let g = 0; g < ns; g++) {
      const lo = g * seg, hi = g + 1 === ns ? flen : (g + 1) * seg;
      let nR = 0, nI = 0, den = 0;
      for (let i = lo; i < hi; i++) {
        const ar = wr[s0 + i], ai = wi[s0 + i], br = rR[i], bi = -rI[i];
        nR = nR + (ar * br - ai * bi); nI = nI + (ar * bi + ai * br);
        den += rR[i] * rR[i] + rI[i] * rI[i];
      }
      centers[g] = 0.5 * (lo + hi);
      if (den > 1e-12) { gR[g] = nR / den; gI[g] = nI / den; } else { gR[g] = 0; gI[g] = 0; }
    }
    let nR = 0, nI = 0, denAll = 0;
    for (let i = 0; i < flen; i++) {
      const ar = wr[s0 + i], ai = wi[s0 + i], br = rR[i], bi = -rI[i];
      nR = nR + (ar * br - ai * bi); nI = nI + (ar * bi + ai * br);
      denAll += rR[i] * rR[i] + rI[i] * rI[i];
    }
    const ggR = denAll > 1e-12 ? nR / denAll : 0, ggI = denAll > 1e-12 ? nI / denAll : 0;
    let gn2 = ggR * ggR + ggI * ggI;
    if (gn2 < 1e-18) gn2 = 1e-18;
    let maxdev = 0;
    for (let g = 0; g < ns; g++) {
      const a = gR[g] - ggR, b = gI[g] - ggI, d = (a * a + b * b) / gn2;
      if (d > maxdev) maxdev = d;
    }
    const useGlobal = maxdev < 0.08;
    const eR = new Float64Array(flen), eI = new Float64Array(flen);   // the gain at every sample
    for (let i = 0; i < flen; i++) {
      const x = i;
      if (useGlobal) { eR[i] = ggR; eI[i] = ggI; continue; }
      if (x <= centers[0]) { eR[i] = gR[0]; eI[i] = gI[0]; continue; }
      eR[i] = gR[ns - 1]; eI[i] = gI[ns - 1];
      for (let g = 0; g + 1 < ns; g++) {
        if (x <= centers[g + 1]) {
          const u = (x - centers[g]) / (centers[g + 1] - centers[g]);
          eR[i] = gR[g] * (1.0 - u) + gR[g + 1] * u; eI[i] = gI[g] * (1.0 - u) + gI[g + 1] * u;
          break;
        }
      }
    }
    let eb = 0, ea = 0;
    for (let i = 0; i < flen; i++) {
      const or = wr[s0 + i], oi = wi[s0 + i];
      const rr = or - (eR[i] * rR[i] - eI[i] * rI[i]), ri = oi - (eR[i] * rI[i] + eI[i] * rR[i]);
      eb += or * or + oi * oi;
      ea += rr * rr + ri * ri;
    }
    if (ea < eb) {
      for (let i = 0; i < flen; i++) {
        wr[s0 + i] = wr[s0 + i] - (eR[i] * rR[i] - eI[i] * rI[i]);
        wi[s0 + i] = wi[s0 + i] - (eR[i] * rI[i] + eI[i] * rR[i]);
      }
    }
  }

  // ── LDPC: the graph, BP (sum-product), OSD-0..3 ───────────────────────
  let GRAPH = null;
  function graph() {
    if (GRAPH) return GRAPH;
    const cv = new Int32Array(PARITY_BITS * 5);
    for (let rb = 0; rb < 36; rb++) {
      for (let z = 0; z < 8; z++) {
        const c = rb * 8 + z;
        for (let s = 0; s < 5; s++) {
          cv[c * 5 + s] = H_BASE[rb][s][0] * 8 + (z + H_BASE[rb][s][1]) % 8;
        }
      }
    }
    GRAPH = {cv};
    return GRAPH;
  }

  function syndromeOk(bits) {
    const cv = graph().cv;
    for (let c = 0; c < PARITY_BITS; c++) {
      const o = c * 5;
      if (bits[cv[o]] ^ bits[cv[o + 1]] ^ bits[cv[o + 2]] ^ bits[cv[o + 3]] ^ bits[cv[o + 4]]) return false;
    }
    return true;
  }

  const VMSG = new Uint8Array(MSG_BYTES);
  function validateCw(bits) {                 // a frame, or null
    VMSG.fill(0);
    for (let i = 0; i < MSG_BITS; i++) if (bits[i] & 1) VMSG[i >> 3] |= 1 << (7 - (i & 7));
    const rx = (VMSG[15] << 16) | (VMSG[16] << 8) | VMSG[17];
    if (rx !== crc24q(VMSG.subarray(0, INFO_BYTES))) return null;
    return unpack(VMSG);
  }

  const C2V = new Float64Array(PARITY_BITS * 5), V2C = new Float64Array(PARITY_BITS * 5);
  const HARD = new Uint8Array(CODE_BITS);
  // The check nodes: 2 atanh(prod tanh(x/2)) over a check's other four edges. tanh(x/2)
  // is (e^x - 1)/(e^x + 1), so with N and D the products of the tops and the bottoms it
  // is log((D + N)/(D - N)): an exp and a log an edge for a tanh and an atanh, the same
  // value to rounding (BP is the scanner's largest cost; ohf_deep.c does the same).
  const CHC = new Float64Array(CODE_BITS), PMAX = 0.999999999;
  function checkOut(n, d) {
    const lim = PMAX * d;
    if (n < -lim) n = -lim; else if (n > lim) n = lim;
    return Math.log((d + n) / (d - n));
  }
  // a valid frame or null; post: the posterior LLRs
  function decodeBp(ch, maxIter, post) {
    const cv = graph().cv, E = PARITY_BITS * 5;
    for (let v = 0; v < CODE_BITS; v++) CHC[v] = clamp(ch[v], -25.0, 25.0);   // a saturated wrong bit can still be turned
    for (let e = 0; e < E; e++) V2C[e] = CHC[cv[e]];
    post.set(ch);
    for (let it = 0; it < maxIter; it++) {
      for (let o = 0; o < E; o += 5) {
        const e0 = Math.exp(V2C[o]), e1 = Math.exp(V2C[o + 1]), e2 = Math.exp(V2C[o + 2]), e3 = Math.exp(V2C[o + 3]), e4 = Math.exp(V2C[o + 4]);
        const n0 = e0 - 1.0, n1 = e1 - 1.0, n2 = e2 - 1.0, n3 = e3 - 1.0, n4 = e4 - 1.0;
        const d0 = e0 + 1.0, d1 = e1 + 1.0, d2 = e2 + 1.0, d3 = e3 + 1.0, d4 = e4 + 1.0;
        const n01 = n0 * n1, n34 = n3 * n4, d01 = d0 * d1, d34 = d3 * d4, n234 = n2 * n34, d234 = d2 * d34, n012 = n01 * n2, d012 = d01 * d2;
        C2V[o] = checkOut(n1 * n234, d1 * d234);
        C2V[o + 1] = checkOut(n0 * n234, d0 * d234);
        C2V[o + 2] = checkOut(n01 * n34, d01 * d34);
        C2V[o + 3] = checkOut(n012 * n4, d012 * d4);
        C2V[o + 4] = checkOut(n012 * n3, d012 * d3);
      }
      // a variable's sum over its checks in their order, edge by edge as they lie
      post.set(CHC);
      for (let e = 0; e < E; e++) post[cv[e]] += C2V[e];
      for (let v = 0; v < CODE_BITS; v++) HARD[v] = post[v] < 0.0 ? 1 : 0;
      for (let e = 0; e < E; e++) V2C[e] = clamp(post[cv[e]] - C2V[e], -25.0, 25.0);
      if (syndromeOk(HARD)) { const f = validateCw(HARD); if (f) return f; }
    }
    return null;
  }

  // 432-bit words: 14 x 32 bits, bit i at word i >> 5, bit i & 31
  const W = 14;
  // the weights of a byte's 256 differences, made once a decode: a codeword's distance is
  // 54 look-ups (ohf_deep.c's bsum)
  const BSUM = new Float64Array((CODE_BITS / 8) * 256);
  function decodeOsd(ch, rank, order, maxNorm) {      // {frame, ord} or null
    const g = graph(), cv = g.cv;
    const ordr = new Array(CODE_BITS);
    for (let i = 0; i < CODE_BITS; i++) ordr[i] = i;
    ordr.sort((x, y) => {                              // |rank| up, stable: upstream's sort_by
      const kx = Math.abs(rank[x]), ky = Math.abs(rank[y]);
      return kx < ky ? -1 : kx > ky ? 1 : x - y;
    });
    const inv = new Int32Array(CODE_BITS);
    for (let nc = 0; nc < CODE_BITS; nc++) inv[ordr[nc]] = nc;
    const rows = new Int32Array(PARITY_BITS * W);
    for (let r = 0; r < PARITY_BITS; r++) {
      for (let s = 0; s < 5; s++) { const b = inv[cv[r * 5 + s]]; rows[r * W + (b >> 5)] |= 1 << (b & 31); }
    }
    const pivotCol = new Int32Array(PARITY_BITS), isPiv = new Uint8Array(CODE_BITS);
    let cur = 0;
    for (let col = 0; col < CODE_BITS && cur < PARITY_BITS; col++) {
      const wd = col >> 5, bit = 1 << (col & 31);
      let p = -1;
      for (let r = cur; r < PARITY_BITS; r++) if (rows[r * W + wd] & bit) { p = r; break; }
      if (p < 0) continue;
      if (p !== cur) {
        for (let k = 0; k < W; k++) { const t = rows[p * W + k]; rows[p * W + k] = rows[cur * W + k]; rows[cur * W + k] = t; }
      }
      const pc = cur * W;                              // zero left of col: its words from col's on
      for (let r = 0, o = 0; r < PARITY_BITS; r++, o += W) {
        if (r !== cur && (rows[o + wd] & bit)) for (let k = wd; k < W; k++) rows[o + k] ^= rows[pc + k];
      }
      pivotCol[cur] = col;
      isPiv[col] = 1;
      cur++;
    }
    if (cur !== PARITY_BITS) return null;
    const mrip = new Int32Array(MSG_BITS);
    let m = 0;
    for (let col = 0; col < CODE_BITS; col++) if (!isPiv[col]) { if (m >= MSG_BITS) return null; mrip[m++] = col; }
    if (m !== MSG_BITS) return null;
    const gen = new Int32Array(MSG_BITS * W);
    const setb = (a, o, i) => { a[o + (i >> 5)] |= 1 << (i & 31); };
    // generator row k: its column and the pivot of every row holding that column --
    // read row by row, each row's bits once
    const kOf = new Int32Array(CODE_BITS).fill(-1);
    for (let k = 0; k < MSG_BITS; k++) { kOf[mrip[k]] = k * W; setb(gen, k * W, ordr[mrip[k]]); }
    for (let r = 0; r < PARITY_BITS; r++) {
      const pc = ordr[pivotCol[r]], pw = pc >> 5, pb = 1 << (pc & 31);
      for (let w = 0; w < W; w++) {
        for (let b = rows[r * W + w]; b; b &= b - 1) {
          const k = kOf[(w << 5) + 31 - Math.clz32(b & -b)];
          if (k >= 0) gen[k + pw] |= pb;
        }
      }
    }
    const yHard = new Int32Array(W), dep = new Int32Array(W), absCh = new Float64Array(CODE_BITS);
    let sumDep = 0;
    for (let col = 0; col < CODE_BITS; col++) {
      const orig = ordr[col];
      if (ch[orig] < 0.0) setb(yHard, 0, orig);
      absCh[orig] = Math.abs(ch[orig]);
      if (isPiv[col]) { setb(dep, 0, orig); sumDep += absCh[orig]; }
    }
    if (!isFinite(sumDep) || sumDep <= 1e-9) return null;
    let bestD = maxNorm * sumDep, have = false, best = null, bestOrd = 0;
    const bits = new Uint8Array(CODE_BITS);
    for (let b = 0; b < CODE_BITS / 8; b++) {
      const t = b * 256;
      BSUM[t] = 0;
      for (let v = 1; v < 256; v++) {
        const i = b * 8 + 31 - Math.clz32(v & -v);
        BSUM[t + v] = BSUM[t + (v & (v - 1))] + ((dep[i >> 5] >> (i & 31)) & 1 ? absCh[i] : 0);
      }
    }
    // the codeword a ^ row k of gen (k < 0: a itself): its distance to the hard decisions
    // on the dependent bits; the norm when it became the best, else -1
    const cw = new Int32Array(W);
    const tryCw = (a, k, ord) => {
      const o = k * W;
      let d = 0;
      for (let w = 0, t = 0; w < W; w++) {
        const x = a[w] ^ yHard[w] ^ (k < 0 ? 0 : gen[o + w]);
        d += BSUM[t + (x & 255)] + BSUM[t + 256 + ((x >> 8) & 255)];
        if (w < 13) d += BSUM[t + 512 + ((x >> 16) & 255)] + BSUM[t + 768 + (x >>> 24)];
        if (d > bestD) return -1;
        t += 1024;
      }
      for (let w = 0; w < W; w++) cw[w] = k < 0 ? a[w] : a[w] ^ gen[o + w];
      for (let i = 0; i < CODE_BITS; i++) bits[i] = (cw[i >> 5] >>> (i & 31)) & 1;
      const f = validateCw(bits);
      if (!f) return -1;
      bestD = d; best = f; bestOrd = ord; have = true;
      return d / sumDep;
    };
    const cw0 = new Int32Array(W);
    for (let k = 0; k < MSG_BITS; k++) {
      if (rank[ordr[mrip[k]]] < 0.0) for (let w = 0; w < W; w++) cw0[w] ^= gen[k * W + w];
    }
    const n0 = tryCw(cw0, -1, 0);
    if (!(n0 >= 0 && n0 < 0.12)) {
      const c1 = new Int32Array(W), c2 = new Int32Array(W);
      const xorInto = (d, s, k) => { const o = k * W; for (let w = 0; w < W; w++) d[w] = s[w] ^ gen[o + w]; };
      if (order >= 1) for (let k = 0; k < MSG_BITS; k++) tryCw(cw0, k, 1);
      if (order >= 2) {
        for (let i = 0; i < 64; i++) {
          xorInto(c1, cw0, i);
          for (let j = i + 1; j < 64; j++) tryCw(c1, j, 2);
        }
      }
      if (order >= 3) {
        for (let i = 0; i < 22; i++) {
          xorInto(c1, cw0, i);
          for (let j = i + 1; j < 22; j++) {
            xorInto(c2, c1, j);
            for (let l = j + 1; l < 22; l++) tryCw(c2, l, 3);
          }
        }
      }
    }
    return have ? {frame: best, ord: bestOrd} : null;
  }

  // ── soft demodulation ─────────────────────────────────────────────────
  function lnI0(x) {
    const ax = Math.abs(x);
    if (ax < 3.75) {
      const t = (ax / 3.75) * (ax / 3.75);
      const i0 = 1.0 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813)))));
      return Math.log(i0);
    }
    const inv = 3.75 / ax;
    const poly = 0.39894228 + inv * (0.01328592 + inv * (0.00225319 + inv * (-0.00157565 + inv * (0.00916281 +
      inv * (-0.02057706 + inv * (0.02635537 + inv * (-0.01647633 + inv * 0.00392377)))))));
    return ax + Math.log(poly / Math.sqrt(ax));
  }

  function lse4(a, b, c, d) {
    let m = a;
    if (b > m) m = b;
    if (c > m) m = c;
    if (d > m) m = d;
    return m + Math.log(Math.exp(a - m) + Math.exp(b - m) + Math.exp(c - m) + Math.exp(d - m));
  }

  // one symbol's 8 tone correlations, de-rotated by the frame's quadratic phase,
  // into oR/oI[o .. o + 8)
  function symCorrs(bbr, bbi, len, start, symIdx, nSym, f0, drift, oR, oI, o) {
    for (let m = 0; m < 8; m++) { oR[o + m] = 0; oI[o + m] = 0; }
    const rel0 = symIdx * nSym, s0 = start + rel0;
    if (s0 + nSym > len) return;
    const invFs = 1.0 / FS, invN = 1.0 / nSym;
    const kLin = -TAU * f0 * invFs, kQuad = -0.5 * TAU * drift * invFs * invFs;
    const i0 = rel0;
    const ph0 = kLin * i0 + kQuad * i0 * (i0 - 1.0), dph0 = kLin + 2.0 * kQuad * i0, ddph = 2.0 * kQuad;
    let cR = Math.cos(ph0), cI = Math.sin(ph0), sR = Math.cos(dph0), sI = Math.sin(dph0);
    const dR = Math.cos(ddph), dI = Math.sin(ddph);
    const B = fftBuf(nSym), br = B.re, bi = B.im;
    for (let u = 0; u < nSym; u++) {
      const xr = bbr[s0 + u], xi = bbi[s0 + u];
      br[u] = xr * cR - xi * cI; bi[u] = xr * cI + xi * cR;
      let t = cR * sR - cI * sI; cI = cR * sI + cI * sR; cR = t;
      t = sR * dR - sI * dI; sI = sR * dI + sI * dR; sR = t;
    }
    dft8(br, bi, nSym, oR, oI, o, invN);
  }

  // bins 0..7 of an n-point DFT (n = 8P): X[m] = sum_j W_n^{mj} Y_j[m], Y_j the 8-point
  // DFT of x[j], x[j + P], ..., x[j + 7P]. The C takes them from a whole FFTW of n;
  // here that FFT was a third of the scanner's time, this is an eighth of it, the
  // same numbers to rounding (2e-15 relative, as fftPow2's)
  const SQ = Math.SQRT1_2, dftTw = new Map();
  function dft8(xr, xi, n, oR, oI, o, s) {
    const P = n >> 3;
    let tw = dftTw.get(n);
    if (!tw) {
      tw = {re: new Float64Array(8 * P), im: new Float64Array(8 * P)};
      for (let m = 0; m < 8; m++) for (let j = 0; j < P; j++) { const a = -TAU * ((m * j) % n) / n; tw.re[m * P + j] = Math.cos(a); tw.im[m * P + j] = Math.sin(a); }
      dftTw.set(n, tw);
    }
    const wr = tw.re, wi = tw.im;
    let X0r = 0, X0i = 0, X1r = 0, X1i = 0, X2r = 0, X2i = 0, X3r = 0, X3i = 0;
    let X4r = 0, X4i = 0, X5r = 0, X5i = 0, X6r = 0, X6i = 0, X7r = 0, X7i = 0;
    for (let j = 0; j < P; j++) {
      const a0r = xr[j], a0i = xi[j], a1r = xr[j + P], a1i = xi[j + P], a2r = xr[j + 2 * P], a2i = xi[j + 2 * P];
      const a3r = xr[j + 3 * P], a3i = xi[j + 3 * P], a4r = xr[j + 4 * P], a4i = xi[j + 4 * P];
      const a5r = xr[j + 5 * P], a5i = xi[j + 5 * P], a6r = xr[j + 6 * P], a6i = xi[j + 6 * P], a7r = xr[j + 7 * P], a7i = xi[j + 7 * P];
      // DIF: u_k = a_k + a_{k+4}, v_k = (a_k - a_{k+4}) W8^k
      const u0r = a0r + a4r, u0i = a0i + a4i, u1r = a1r + a5r, u1i = a1i + a5i;
      const u2r = a2r + a6r, u2i = a2i + a6i, u3r = a3r + a7r, u3i = a3i + a7i;
      const e0r = a0r - a4r, e0i = a0i - a4i, e1r = a1r - a5r, e1i = a1i - a5i;
      const e2r = a2r - a6r, e2i = a2i - a6i, e3r = a3r - a7r, e3i = a3i - a7i;
      const v1r = (e1r + e1i) * SQ, v1i = (e1i - e1r) * SQ, v2r = e2i, v2i = -e2r;
      const v3r = (e3i - e3r) * SQ, v3i = -(e3r + e3i) * SQ;
      // 4-point DFTs: even bins from u, odd from v
      let s0r = u0r + u2r, s0i = u0i + u2i, s1r = u1r + u3r, s1i = u1i + u3i;
      let d0r = u0r - u2r, d0i = u0i - u2i, d1r = u1i - u3i, d1i = u3r - u1r;
      const Y0r = s0r + s1r, Y0i = s0i + s1i, Y4r = s0r - s1r, Y4i = s0i - s1i;
      const Y2r = d0r + d1r, Y2i = d0i + d1i, Y6r = d0r - d1r, Y6i = d0i - d1i;
      s0r = e0r + v2r; s0i = e0i + v2i; s1r = v1r + v3r; s1i = v1i + v3i;
      d0r = e0r - v2r; d0i = e0i - v2i; d1r = v1i - v3i; d1i = v3r - v1r;
      const Y1r = s0r + s1r, Y1i = s0i + s1i, Y5r = s0r - s1r, Y5i = s0i - s1i;
      const Y3r = d0r + d1r, Y3i = d0i + d1i, Y7r = d0r - d1r, Y7i = d0i - d1i;
      X0r += Y0r; X0i += Y0i;
      let k = P + j, c = wr[k], d = wi[k];
      X1r += Y1r * c - Y1i * d; X1i += Y1r * d + Y1i * c;
      k += P; c = wr[k]; d = wi[k]; X2r += Y2r * c - Y2i * d; X2i += Y2r * d + Y2i * c;
      k += P; c = wr[k]; d = wi[k]; X3r += Y3r * c - Y3i * d; X3i += Y3r * d + Y3i * c;
      k += P; c = wr[k]; d = wi[k]; X4r += Y4r * c - Y4i * d; X4i += Y4r * d + Y4i * c;
      k += P; c = wr[k]; d = wi[k]; X5r += Y5r * c - Y5i * d; X5i += Y5r * d + Y5i * c;
      k += P; c = wr[k]; d = wi[k]; X6r += Y6r * c - Y6i * d; X6i += Y6r * d + Y6i * c;
      k += P; c = wr[k]; d = wi[k]; X7r += Y7r * c - Y7i * d; X7i += Y7r * d + Y7i * c;
    }
    oR[o] = X0r * s; oI[o] = X0i * s; oR[o + 1] = X1r * s; oI[o + 1] = X1i * s;
    oR[o + 2] = X2r * s; oI[o + 2] = X2i * s; oR[o + 3] = X3r * s; oI[o + 3] = X3i * s;
    oR[o + 4] = X4r * s; oI[o + 4] = X4i * s; oR[o + 5] = X5r * s; oI[o + 5] = X5i * s;
    oR[o + 6] = X6r * s; oI[o + 6] = X6i * s; oR[o + 7] = X7r * s; oI[o + 7] = X7i * s;
  }

  const ES_OFF = new Float64Array(28 * 7), C8R = new Float64Array(8), C8I = new Float64Array(8);
  // out[0] = the Costas arrays' non-coherent sync SNR, out[1] = their coherent one
  function evalSync(bbr, bbi, len, start, f0, drift, tier, out) {
    out[0] = out[1] = -1e9;
    if (start < 0.0) return;
    const sb = lround(start), nSym = tierSps(tier);
    if (sb + SYMBOLS * nSym > len) return;
    const cs = COSTAS[tier];
    let on = 0, cohs = 0, oi = 0;
    for (let b = 0; b < 4; b++) {
      let vR = 0, vI = 0;
      for (let j = 0; j < 7; j++) {
        symCorrs(bbr, bbi, len, sb, SYNC_POS[b] + j, nSym, f0, drift, C8R, C8I, 0);
        const t = cs[j], zr = C8R[t], zi = C8I[t];
        vR = vR + zr; vI = vI + zi;
        on += zr * zr + zi * zi;
        for (let m = 0; m < 8; m++) if (m !== t) ES_OFF[oi++] = C8R[m] * C8R[m] + C8I[m] * C8I[m];
      }
      cohs += (vR * vR + vI * vI) / 7.0;
    }
    const noise = robustNoiseVar(ES_OFF, oi);
    out[0] = (on / 28.0) / noise - 1.0;
    out[1] = (cohs / 4.0) / noise - 1.0;
  }

  const INTER = new Float64Array(CODE_BITS);
  function finishLlrs(inter, ch) {
    const w = whitenBits();
    for (let i = 0; i < CODE_BITS; i++) { const l = inter[interleaveIdx(i)]; ch[i] = w[i] ? -l : l; }
  }

  // tone log-likelihoods tl[k * 8 + t] -> the code bits' LLRs
  const V0 = new Float64Array(4), V1 = new Float64Array(4);
  function toneLlsToLlrs(tl, ch) {
    for (let k = 0; k < DATA_SYMBOLS; k++) {
      for (let bp = 0; bp < 3; bp++) {
        const sh = 2 - bp;
        let i0 = 0, i1 = 0;
        for (let t = 0; t < 8; t++) {
          if (((GRAY8_DEC[t] >> sh) & 1) === 0) V0[i0++] = tl[k * 8 + t];
          else V1[i1++] = tl[k * 8 + t];
        }
        INTER[3 * k + bp] = lse4(V0[0], V0[1], V0[2], V0[3]) - lse4(V1[0], V1[1], V1[2], V1[3]);
      }
    }
    finishLlrs(INTER, ch);
  }

  // coherent pairs: two neighbouring data symbols' 64 tone pairs, each bit's two halves
  // summed. One exp() a pair of tones, over the best of the 64 (upstream: six, over each
  // half's own best -- the same sums): only a half so far under it that they would vanish
  // is summed over its own (ohf_deep.c's pair_llrs)
  const PL = new Float64Array(64), PE = new Float64Array(64), PAIR_DEEP = 600.0;
  const PBIT = new Uint8Array(6 * 64);
  for (let bip = 0; bip < 6; bip++) for (let q = 0; q < 64; q++) PBIT[bip * 64 + q] = (GRAY8_DEC[bip >= 3 ? q & 7 : q >> 3] >> (2 - bip % 3)) & 1;
  function pairLlrs(dR, dI, scale, ch) {
    for (let p = 0; p < DATA_SYMBOLS / 2; p++) {
      const o1 = 2 * p * 8, o2 = o1 + 8;
      let top = -Infinity, low = Infinity;
      for (let m1 = 0; m1 < 8; m1++) {
        for (let m2 = 0; m2 < 8; m2++) {
          const re = dR[o1 + m1] + dR[o2 + m2], im = dI[o1 + m1] + dI[o2 + m2], v = lnI0(scale * Math.sqrt(re * re + im * im));
          PL[m1 * 8 + m2] = v;
          if (v > top) top = v;
          if (v < low) low = v;
        }
      }
      const deep = top - low > PAIR_DEEP;
      if (!deep) for (let q = 0; q < 64; q++) PE[q] = Math.exp(PL[q] - top);
      for (let bip = 0; bip < 6; bip++) {
        const b = bip * 64;
        let mx0 = top, mx1 = top, s0 = 0, s1 = 0;
        if (deep) {
          mx0 = -Infinity; mx1 = -Infinity;
          for (let q = 0; q < 64; q++) { const v = PL[q]; if (!PBIT[b + q]) { if (v > mx0) mx0 = v; } else if (v > mx1) mx1 = v; }
          for (let q = 0; q < 64; q++) { if (!PBIT[b + q]) s0 += Math.exp(PL[q] - mx0); else s1 += Math.exp(PL[q] - mx1); }
        } else {
          for (let q = 0; q < 64; q++) { if (!PBIT[b + q]) s0 += PE[q]; else s1 += PE[q]; }
        }
        INTER[6 * p + bip] = (mx0 + Math.log(s0)) - (mx1 + Math.log(s1));
      }
    }
    finishLlrs(INTER, ch);
  }

  // the z-score over the 144 re-encoded data tones: Es/N0, or -1 below minZ
  function verifyZ(f, tier, aR, aI, minZ) {
    const syms = encodeSymbols(f, tier);
    if (!syms) return -1;
    let on = 0, off = 0;
    for (let b = 0; b < 3; b++) {
      const base = SYNC_POS[b] + 7;
      for (let j = 0; j < 48; j++) {
        const k = base + j, o = k * 8, t = o + syms[k];
        const pon = aR[t] * aR[t] + aI[t] * aI[t];
        let tot = 0;
        for (let m = 0; m < 8; m++) tot += aR[o + m] * aR[o + m] + aI[o + m] * aI[o + m];
        on += pon;
        off += tot - pon;
      }
    }
    let noise = off / (DATA_SYMBOLS * 7.0);
    if (noise < 1e-18) noise = 1e-18;
    const es = (on / DATA_SYMBOLS - noise) / noise;
    const z = es * Math.sqrt(DATA_SYMBOLS);
    if (z < minZ) return -1;
    return es > 1e-4 ? es : 1e-4;
  }

  function tryOsdOnly(ch, post, tier, aR, aI, cfg) {
    const bl = new Float64Array(CODE_BITS);
    for (let i = 0; i < CODE_BITS; i++) bl[i] = 0.5 * ch[i] + 0.5 * clamp(post[i], -20.0, 20.0);
    for (const rank of [bl, ch]) {
      const o = decodeOsd(ch, rank, cfg.osdOrder, cfg.osdMaxNormDisc);
      if (o) {
        const es = verifyZ(o.frame, tier, aR, aI, o.ord >= 2 ? 8.5 : 6.5);
        if (es >= 0) return {frame: o.frame, stage: 1 + o.ord, es};
      }
    }
    return null;
  }

  function tryDecode(ch, tier, aR, aI, runOsd, cfg, post) {
    const f = decodeBp(ch, 60, post);
    if (f) { const es = verifyZ(f, tier, aR, aI, 6.0); if (es >= 0) return {frame: f, stage: 0, es}; }
    if (!runOsd) return null;
    return tryOsdOnly(ch, post, tier, aR, aI, cfg);
  }

  // ── the search ────────────────────────────────────────────────────────
  function dupBurst(a, f, f0, start, df) {
    return frameEq(a.frame, f) && (Math.abs(a.carrierHz - f0) < 2.0 * df || Math.abs(a.startSec - start) < 2.0);
  }

  function upsert(list, c) {
    const df = tierDf(c.tier);
    for (let i = 0; i < list.length; i++) {
      if (dupBurst(list[i], c.frame, c.carrierHz, c.startSec, df)) {
        if (c.snrDb > list[i].snrDb) list[i] = c;
        return;
      }
    }
    list.push(c);
  }

  const candCmp = (x, y) => (x.score > y.score ? -1 : x.score < y.score ? 1 : x.ix - y.ix);   // descending, stable
  const GRID = [[0.125, 0.20, 0.25], [0.05, 0.05, 0.06]];
  const ALLR = new Float64Array(SYMBOLS * 8), ALLI = new Float64Array(SYMBOLS * 8);
  const DCR = new Float64Array(DATA_SYMBOLS * 8), DCI = new Float64Array(DATA_SYMBOLS * 8), TL = new Float64Array(DATA_SYMBOLS * 8);
  const NC_LLR = new Float64Array(CODE_BITS), NC_POST = new Float64Array(CODE_BITS);
  const LLR = new Float64Array(CODE_BITS), POST = new Float64Array(CODE_BITS);
  const OFF = new Float64Array(28 * 7), ES = new Float64Array(2);

  // The SNR in 2500 Hz of a verified frame: its data tones' mean power against the median
  // of the quiet FFT bins beside the tones (-3..+10 of tone 0 left out, inside +-96 Hz),
  // Hann-windowed so that a strong signal's own sidelobes and Doppler do not count as noise.
  // es: the Es/N0 of the tones' off-bins, for a frame at the passband's edge (< 4 quiet bins).
  function estimateSnr2500(bbr, bbi, len, start, f0, drift, frame, tier, aR, aI, es) {
    const df = tierDf(tier), n = tierSps(tier), half = n / 2;
    const db = e => clamp(10.0 * Math.log10(e > 1e-4 ? e : 1e-4) + 10.0 * Math.log10(df) - 10.0 * Math.log10(2500.0), -35.0, 45.0);
    const syms = encodeSymbols(frame, tier);
    if (!syms || start + SYMBOLS * n > len) return db(es);
    const bins = [];
    for (let m = -half + 1; m < half; m++) {
      if (m >= -3 && m <= 10) continue;
      if (Math.abs(f0 + m * df) <= 96.0) bins.push(m >= 0 ? m : n + m);
    }
    const nb = bins.length;
    if (nb < 4) return db(es);
    const inv = 1.0 / FS, kl = -TAU * f0 * inv, kq = -0.5 * TAU * drift * inv * inv;
    const hann = new Float64Array(n), acc = new Float64Array(nb), {re, im} = fftBuf(n);
    let wp = 0, on = 0;
    for (let u = 0; u < n; u++) { hann[u] = 0.5 - 0.5 * Math.cos(TAU * u / n); wp += hann[u] * hann[u]; }
    const norm = 1.0 / (n * wp), dsr = Math.cos(2.0 * kq), dsi = Math.sin(2.0 * kq);
    for (let q = 0; q < 3; q++) {
      for (let j = 0; j < 48; j++) {
        const k = SYNC_POS[q] + 7 + j, o = k * 8 + syms[k], i0 = k * n, x0 = start + i0;
        on += aR[o] * aR[o] + aI[o] * aI[o];
        const p0 = kl * i0 + kq * i0 * (i0 - 1.0), d0 = kl + 2.0 * kq * i0;
        let or = Math.cos(p0), oi = Math.sin(p0), sr = Math.cos(d0), si = Math.sin(d0);
        for (let u = 0; u < n; u++) {
          const xr = bbr[x0 + u], xi = bbi[x0 + u];
          re[u] = (xr * or - xi * oi) * hann[u];
          im[u] = (xr * oi + xi * or) * hann[u];
          const nr = or * sr - oi * si; oi = or * si + oi * sr; or = nr;
          const tr = sr * dsr - si * dsi; si = sr * dsi + si * dsr; sr = tr;
        }
        fftPow2(re, im, false);
        for (let i = 0; i < nb; i++) { const b = bins[i]; acc[i] += (re[b] * re[b] + im[b] * im[b]) * norm; }
      }
    }
    for (let i = 0; i < nb; i++) acc[i] /= DATA_SYMBOLS;
    const n0 = nth(acc, nb, nb >> 1);
    if (!isFinite(n0) || n0 <= 1e-18) return 45.0;
    return db((on / DATA_SYMBOLS - n0) / n0);
  }

  function tierPass(bbr, bbi, len, tier, cfg, prev, out) {
    const nSym = tierSps(tier), frameLen = tierFrameSamples(tier);
    if (len < frameLen) return;
    const hop = nSym / 4, nFft = nSym * 2;
    const df = tierDf(tier), hb = df * 0.5, fsec = tierFrameSec(tier);
    const nSteps = Math.floor((len - nSym) / hop) + 1, frameSteps = (SYMBOLS - 1) * 4;
    if (nSteps <= frameSteps) return;
    const driftMaxHz = (cfg.maxDriftHzPerMin / 60.0) * fsec;
    let mdh = Math.ceil(driftMaxHz / hb);
    if (mdh < 0) mdh = 0;
    if (mdh > 10) mdh = 10;
    let binMin = Math.floor(-0.5 * cfg.searchBwHz / hb), binMax = Math.ceil((0.5 * cfg.searchBwHz - 7.0 * df) / hb);
    const maxValid = nFft / 2 - 1 - 14 - mdh, minValid = -(nFft / 2) + 1 + mdh;
    if (binMin < minValid) binMin = minValid;
    if (binMax > maxValid) binMax = maxValid;
    if (binMin > binMax) return;
    let storeLo = binMin - mdh, storeHi = binMax + 14 + mdh;
    if (storeLo < -(nFft / 2) + 1) storeLo = -(nFft / 2) + 1;
    if (storeHi > nFft / 2 - 1) storeHi = nFft / 2 - 1;
    const nsb = storeHi - storeLo + 1;

    // the spectrogram, in float as upstream's
    const spec = new Float32Array(nSteps * nsb);
    const B = fftBuf(nFft), fbr = B.re, fbi = B.im;
    for (let st = 0; st < nSteps; st++) {
      const s0 = st * hop;
      fbr.set(bbr.subarray(s0, s0 + nSym)); fbi.set(bbi.subarray(s0, s0 + nSym));
      fbr.fill(0, nSym); fbi.fill(0, nSym);
      fftPow2(fbr, fbi, false);
      let idx = st * nsb;
      for (let b = storeLo; b <= storeHi; b++, idx++) { const q = b >= 0 ? b : nFft + b; spec[idx] = fbr[q] * fbr[q] + fbi[q] * fbi[q]; }
    }
    // each bin over its median, log(1 + r)
    const colv = new Float32Array(nSteps);
    for (let i = 0; i < nsb; i++) {
      for (let st = 0; st < nSteps; st++) colv[st] = spec[st * nsb + i];
      const med = nth(colv, nSteps, nSteps >> 1);
      const fl = med > F1E18 ? med : F1E18, inv = fr(1.0 / fl);
      for (let st = 0; st < nSteps; st++) { const k = st * nsb + i, r = fr(spec[k] * inv); spec[k] = Math.log(fr(1 + r)); }
    }
    // the 8 tone bins' mean at every row and base bin
    const nm8 = nsb - 14, m8 = new Float32Array(nSteps * nm8);
    for (let st = 0; st < nSteps; st++) {
      const r = st * nsb, o = st * nm8;
      for (let b = 0; b < nm8; b++) {
        let s = spec[r + b];
        s = fr(s + spec[r + b + 2]); s = fr(s + spec[r + b + 4]); s = fr(s + spec[r + b + 6]);
        s = fr(s + spec[r + b + 8]); s = fr(s + spec[r + b + 10]); s = fr(s + spec[r + b + 12]); s = fr(s + spec[r + b + 14]);
        m8[o + b] = s * 0.125;
      }
    }
    const maxT0 = nSteps - 1 - frameSteps, tLo = 0, tHi = maxT0;
    const cs = COSTAS[tier];
    const tapStep = new Int32Array(28), tapTone = new Int32Array(28), tapFrac = new Float64Array(28);
    let ti = 0;
    for (let b = 0; b < 4; b++) {
      for (let j = 0; j < 7; j++) {
        const si = SYNC_POS[b] + j;
        tapStep[ti] = si * 4; tapTone[ti] = cs[j] * 2; tapFrac[ti] = si / (SYMBOLS - 1);
        ti++;
      }
    }
    let keep = cfg.maxCandidates * 8;
    if (keep < 128) keep = 128;
    let raw = [], ix = 0, minKept = -Infinity;
    const offS = new Int32Array(28), offM = new Int32Array(28);
    for (let dh = -mdh; dh <= mdh; dh++) {
      for (let i = 0; i < 28; i++) {
        const d = lround(dh * tapFrac[i]);
        offS[i] = tapStep[i] * nsb + d + tapTone[i];
        offM[i] = tapStep[i] * nm8 + d;
      }
      for (let t0 = tLo; t0 <= tHi; t0++) {
        for (let f = binMin; f <= binMax; f++) {
          const base = f - storeLo, sB = t0 * nsb + base, mB = t0 * nm8 + base;
          let score = 0;
          for (let i = 0; i < 28; i++) score = fr(score + fr(spec[sB + offS[i]] - m8[mB + offM[i]]));
          if (raw.length < keep || score > minKept) {
            raw.push({t: t0, f, d: dh, score, ix: ix++});
            if (raw.length > keep * 2) {
              raw.sort(candCmp);
              raw.length = keep;
              minKept = raw[keep - 1].score;
              for (let q = 0; q < keep; q++) raw[q].ix = q;     // their order now
              ix = keep;
            }
          }
        }
      }
    }
    raw.sort(candCmp);
    const cands = [];
    for (let q = 0; q < raw.length && cands.length < cfg.maxCandidates; q++) {
      let dup = false;
      for (let p = 0; p < cands.length && !dup; p++) dup = Math.abs(cands[p].t - raw[q].t) <= 3 && Math.abs(cands[p].f - raw[q].f) <= 2;
      if (!dup) cands.push(raw[q]);
    }
    raw = null;

    const local = [];
    for (const c of cands) {
      let bs0 = c.t * hop, bf0 = c.f * hb, bdr = c.d * hb / fsec;
      evalSync(bbr, bbi, len, bs0, bf0, bdr, tier, ES);
      let bnc = ES[0], bcoh = ES[1], bobj = bnc + 0.35 * bcoh;
      for (let g = 0; g < 2; g++) {
        const dt = GRID[g][0] * nSym, dfs = GRID[g][1] * df, dds = GRID[g][2] * df / fsec;
        const bS0 = bs0, bF0 = bf0, bDr = bdr;
        for (let it = -2; it <= 2; it++) {
          const s0 = bS0 + it * dt;
          for (let ifq = -2; ifq <= 2; ifq++) {
            const f0 = bF0 + ifq * dfs;
            evalSync(bbr, bbi, len, s0, f0, bDr, tier, ES);
            const obj = ES[0] + 0.35 * ES[1];
            if (obj > bobj) { bobj = obj; bnc = ES[0]; bcoh = ES[1]; bs0 = s0; bf0 = f0; }
          }
        }
        const cS0 = bs0, cF0 = bf0;
        for (let idr = -2; idr <= 2; idr++) {
          const dr = bDr + idr * dds;
          evalSync(bbr, bbi, len, cS0, cF0, dr, tier, ES);
          const obj = ES[0] + 0.35 * ES[1];
          if (obj > bobj) { bobj = obj; bnc = ES[0]; bcoh = ES[1]; bdr = dr; }
        }
      }
      if (bnc < 1.50 && bcoh < 7.0) continue;            // noise: no BP, no OSD
      if (!isFinite(bs0) || bs0 < 0.0) continue;
      const sbase = lround(bs0);
      if (sbase + frameLen > len) continue;
      for (let si = 0; si < SYMBOLS; si++) symCorrs(bbr, bbi, len, sbase, si, nSym, bf0, bdr, ALLR, ALLI, si * 8);
      let on = 0, oi = 0;
      const bphR = [0, 0, 0, 0], bphI = [0, 0, 0, 0];
      for (let b = 0; b < 4; b++) {
        let aR = 0, aI = 0;
        for (let j = 0; j < 7; j++) {
          const o = (SYNC_POS[b] + j) * 8, t = cs[j], zr = ALLR[o + t], zi = ALLI[o + t];
          aR = aR + zr; aI = aI + zi;
          on += zr * zr + zi * zi;
          for (let m = 0; m < 8; m++) if (m !== t) OFF[oi++] = ALLR[o + m] * ALLR[o + m] + ALLI[o + m] * ALLI[o + m];
        }
        bphR[b] = aR / 7.0; bphI[b] = aI / 7.0;
      }
      const nv = robustNoiseVar(OFF, oi);
      let sig = on / 28.0 - nv;
      if (sig < 0.05 * nv) sig = 0.05 * nv;
      // a strong signal's own spread (Doppler, a second path) is noise to the soft
      // bits: no better than 10.8 dB in them (upstream #149)
      const nvLlr = Math.max(nv, sig / 12.0), scale = (2.0 * Math.sqrt(sig)) / nvLlr;
      let d = 0;
      for (let b = 0; b < 3; b++) {
        for (let j = 0; j < 48; j++, d++) {
          const o = (SYNC_POS[b] + 7 + j) * 8;
          for (let m = 0; m < 8; m++) { DCR[d * 8 + m] = ALLR[o + m]; DCI[d * 8 + m] = ALLI[o + m]; }
        }
      }
      for (let k = 0; k < DATA_SYMBOLS * 8; k++) TL[k] = lnI0(scale * cabs(DCR[k], DCI[k]));
      toneLlsToLlrs(TL, NC_LLR);
      let res = tryDecode(NC_LLR, tier, ALLR, ALLI, false, cfg, NC_POST);          // pass 1
      if (!res) {                                                                // pass 2: pairs
        pairLlrs(DCR, DCI, scale, LLR);
        res = tryDecode(LLR, tier, ALLR, ALLI, true, cfg, POST);
      }
      if (!res && bcoh > 7.5 && bcoh > bnc * 1.5) {                              // pass 3: Costas-tracked
        for (let b = 0; b < 3; b++) {
          const h0r = bphR[b], h0i = bphI[b], h1r = bphR[b + 1], h1i = bphI[b + 1];
          let n0 = cabs(h0r, h0i), n1 = cabs(h1r, h1i);
          if (n0 < 1e-12) n0 = 1e-12;
          if (n1 < 1e-12) n1 = 1e-12;
          const u0r = h0r / n0, u0i = h0i / n0, u1r = h1r / n1, u1i = h1i / n1;
          const cr = u0r, ci = -u0i;                                            // conj(u0)
          const rr = u1r * cr - u1i * ci, ri = u1r * ci + u1i * cr;
          const dth = Math.atan2(ri, rr);
          for (let j = 0; j < 48; j++) {
            const ph = dth * ((j + 4.0) / 55.0), er = Math.cos(ph), ei = Math.sin(ph);
            const ukr = u0r * er - u0i * ei, uki = u0r * ei + u0i * er;
            const k = b * 48 + j, qr = ukr, qi = -uki;                          // conj(uk)
            for (let m = 0; m < 8; m++) { const o = k * 8 + m; TL[o] = scale * (DCR[o] * qr - DCI[o] * qi); }
          }
        }
        toneLlsToLlrs(TL, LLR);
        res = tryDecode(LLR, tier, ALLR, ALLI, true, cfg, POST);
      }
      if (!res) res = tryOsdOnly(NC_LLR, NC_POST, tier, ALLR, ALLI, cfg);       // pass 4
      if (!res) continue;
      const snr = estimateSnr2500(bbr, bbi, len, sbase, bf0, bdr, res.frame, tier, ALLR, ALLI, res.es);
      const start = bs0 / FS;
      let superseded = false;
      for (let p = 0; p < prev.length && !superseded; p++) superseded = dupBurst(prev[p], res.frame, bf0, start, df) && prev[p].snrDb >= snr;
      if (superseded) continue;
      upsert(local, {frame: res.frame, tier, carrierHz: bf0, driftHzPerMin: bdr * 60.0, startSec: start,
        snrDb: snr, syncScore: c.score, stage: res.stage});
    }
    for (const r of local) out.push(r);
  }

  function rxConfigDefault() {
    return {tiers: [true, true, true], searchBwHz: 220.0, maxDriftHzPerMin: 4.0, osdOrder: 3, maxCandidates: 32,
      osdMaxNormDisc: 0.30, qrm: true, sic: true};
  }

  // every tier's frames in an 800 Hz buffer (re, im; n samples): [{frame, tier, carrierHz
  // (tone 0 in the baseband), driftHzPerMin, startSec, snrDb (in 2500 Hz), syncScore, stage}]
  function decode(re, im, n, cfg) {
    if (n == null) n = re.length;
    cfg = cfg || rxConfigDefault();
    if (!n) return [];
    const wr = new Float64Array(n), wi = new Float64Array(n);
    for (let i = 0; i < n; i++) { wr[i] = re[i]; wi[i] = im[i]; }
    if (cfg.qrm) preprocess(wr, wi, n);
    const passes = cfg.sic ? 3 : 1, all = [];
    for (let pass = 0; pass < passes; pass++) {
      let found = false;
      for (let t = 0; t < 3; t++) {
        if (!cfg.tiers[t]) continue;
        const hits = [];
        tierPass(wr, wi, n, t, cfg, all, hits);
        if (!hits.length) continue;
        found = true;
        if (cfg.sic && pass + 1 < passes) {
          for (const r of hits) subtractDecoded(wr, wi, n, r.frame, r.tier, r.startSec * FS, r.carrierHz, r.driftHzPerMin / 60.0);
        }
        for (const r of hits) upsert(all, r);
      }
      if (!found) break;
    }
    return all;
  }

  // ── the daemon's rolling scan (ohfd.rs's worker loop, on the audio's clock) ──
  const RING_SECONDS = 130, SCAN_INTERVAL = 15.0, DEDUP_TTL = 180.0, DEDUP_TOL_HZ = 3.0, DEDUP_START_S = 3.0;

  // options: fsAudio (a whole multiple of 800, default 12000), centerHz (the sub-band's
  // centre in the audio, 2600), fixedSec (scan every fixedSec of audio whatever a scan
  // takes; else every 15 s or 2.5 x the last scan's time, at most 60 s)
  function Scanner(opts) {
    if (!(this instanceof Scanner)) return new Scanner(opts);
    opts = opts || {};
    this.fs = opts.fsAudio || 12000;
    this.center = opts.centerHz != null ? opts.centerHz : CENTER_HZ;
    this.dec = new Decim(this.fs, this.center);
    this.chunk = lround(this.fs);
    this.acc = new Float64Array(this.chunk);           // audio waiting for a whole second
    this.nacc = 0;
    this.rcap = RING_SECONDS * FS;
    this.rre = new Float64Array(this.rcap); this.rim = new Float64Array(this.rcap);   // the ring, oldest first
    this.rn = 0;
    this.tIn = 0;                                       // s of audio in (and skipped): the clock
    this.tBase = 0;                                     // where the decimator's output starts
    this.nout = 0;                                      // its samples since (sample k = tBase + k/800)
    this.lastScan = 0; this.lastMs = 0; this.tScanned = 0;
    this.fixed = opts.fixedSec > 0 ? opts.fixedSec : 0;
    this.seen = [];
    this.scans = 0; this.frames = 0; this.scanMsTotal = 0;
  }

  // each transmission once: (call, seq, tier, carrier +-3 Hz) and the frame's start
  // +-3 s on the audio's clock tell a rescan from another transmission
  Scanner.prototype._seenNew = function (call, seq, tier, hz, start, now) {
    this.seen = this.seen.filter(e => now - e.t < DEDUP_TTL);
    for (const e of this.seen) {
      if (e.call === call && e.seq === seq && e.tier === tier && Math.abs(e.hz - hz) <= DEDUP_TOL_HZ &&
          Math.abs(e.t - start) <= DEDUP_START_S) return false;
    }
    this.seen.push({call, seq, tier, hz, t: start});
    return true;
  };

  // the audio waiting (n of it) through the decimator into the ring
  Scanner.prototype._feedAcc = function (n) {
    const y = this.dec.push(this.acc, n), nb = y.n;
    this.nacc = 0;
    this.nout += nb;
    if (this.rn + nb > this.rcap) {
      const ex = this.rn + nb - this.rcap, drop = ex < this.rn ? ex : this.rn;
      this.rre.copyWithin(0, drop, this.rn); this.rim.copyWithin(0, drop, this.rn);
      this.rn -= drop;
    }
    const take = nb < this.rcap ? nb : this.rcap;
    this.rre.set(y.re.subarray(nb - take, nb), this.rn); this.rim.set(y.im.subarray(nb - take, nb), this.rn);
    this.rn += take;
  };

  Scanner.prototype._feed = function (x, off, n) {
    for (let i = 0; i < n;) {
      let k = this.chunk - this.nacc;
      if (k > n - i) k = n - i;
      for (let j = 0; j < k; j++) this.acc[this.nacc + j] = x[off + i + j];
      this.nacc += k;
      this.tIn += k / this.fs;
      i += k;
      if (this.nacc === this.chunk) this._feedAcc(this.chunk);
    }
  };

  // the audio into the window only (merged decoding: scans on another stream's turn)
  Scanner.prototype.feed = function (x) { this._feed(x, 0, x.length); };

  Scanner.prototype._ringReady = function () { return this.rn >= tierFrameSamples(T30) + 800; };

  Scanner.prototype.due = function () {
    let cool = SCAN_INTERVAL;
    if (this.fixed > 0) cool = this.fixed;
    else if (this.lastMs > 0 && this.lastMs / 1000.0 * 2.5 > cool) cool = this.lastMs / 1000.0 * 2.5;
    if (cool > 60.0) cool = 60.0;
    return this._ringReady() && this.tIn - this.lastScan >= cool;
  };

  // a frame heard: t (its start, s of the audio pushed), hz (tone 0 in the audio),
  // tier, snrDb (in 2500 Hz), drift (Hz/min), stage, call (call + suffix + -SSID),
  // grid (null: no fix), pwr (dBm, null: none), seq, schema, raw (the 15 bytes, hex),
  // brief, json; carrierHz (tone 0 in the baseband), syncScore, scanMs, frame
  function heard(r, t, hz, ms) {
    const f = r.frame, raw = pack(f);
    return {t, hz, tier: tierName(r.tier), snrDb: r.snrDb, drift: r.driftHzPerMin, stage: stageName(r.stage),
      call: fullCall(f), grid: f.grid || null, pwr: f.hasPower ? f.powerDbm : null, seq: f.seq, schema: f.schema,
      raw: raw ? hex(raw) : null, brief: payloadBrief(f), json: payloadJson(f),
      carrierHz: r.carrierHz, syncScore: r.syncScore, scanMs: ms, frame: f};
  }

  // a scan now (nothing before 28.5 s of audio): the frames heard for the first time
  Scanner.prototype.run = function () {
    if (!this._ringReady()) return [];
    const cfg = rxConfigDefault();
    cfg.tiers[1] = this.rn >= tierFrameSamples(T60) + 800;
    cfg.tiers[2] = this.rn >= tierFrameSamples(T120) + 800;
    cfg.searchBwHz = 200.0;
    const t0 = nowMs();
    const r = decode(this.rre, this.rim, this.rn, cfg);
    const ms = nowMs() - t0, now = this.tIn;
    this.lastScan = now; this.tScanned = now; this.lastMs = ms;
    this.scans++; this.scanMsTotal += ms;
    const windowStart = this.tBase + (this.nout - this.rn) / FS, out = [];
    for (const x of r) {
      const hz = this.center + x.carrierHz, start = windowStart + x.startSec;
      if (!this._seenNew(fullCall(x.frame), x.frame.seq, x.tier, hz, start, now)) continue;
      out.push(heard(x, start, hz, ms));
      this.frames++;
    }
    return out;
  };

  // audio in (Float32Array / Float64Array, -1..1); every 15 s of it (see Scanner) the
  // last 130 s are scanned: the frames heard for the first time
  Scanner.prototype.push = function (x) {
    const out = [], n = x.length;
    for (let i = 0; i < n;) {
      let k = this.chunk - this.nacc;
      if (k > n - i) k = n - i;
      this._feed(x, i, k);
      i += k;
      if (!this.nacc && this.due()) for (const h of this.run()) out.push(h);
    }
    return out;
  };

  // the end: a last scan when audio came after the last one
  Scanner.prototype.flush = function () {
    if (this.nacc) this._feedAcc(this.nacc);
    if (this.tIn <= this.tScanned) return [];
    return this.run();
  };

  // the audio's clock jumps on by skipSec (a gap): the window starts again
  Scanner.prototype.reset = function (skipSec) {
    this.dec = new Decim(this.fs, this.center);
    this.nacc = 0;                                      // counted in tIn, never decimated: gone with the jump
    this.tIn += skipSec || 0;
    this.tBase = this.tIn;
    this.nout = 0;
    this.rn = 0;
  };

  Scanner.prototype.stats = function () { return {scans: this.scans, scanMs: this.scanMsTotal, frames: this.frames}; };
  Scanner.prototype.setFixed = function (s) { this.fixed = s > 0 ? s : 0; };
  // the time the cadence follows (2.5 x it): several streams' scans together
  Scanner.prototype.setLoad = function (ms) { this.lastMs = ms; };

  return {
    FS_HZ: FS, CENTER_HZ, SUBBAND_HZ, SYMBOLS, T30, T60, T120,
    tierName, tierSps, tierDf, tierFrameSec, tierFrameSamples, stageName, schemaName,
    newFrame, fullCall, payloadBeacon, payloadText, payloadJson, payloadBrief,
    pack, unpack, encodeSymbols, hex,
    Decim, rxConfigDefault, decode, exciseCw, blankQrnLocal, Scanner,
  };
}));
