// OHF core: the frozen L1 Wire v2 pieces of open-hf-2800 (NT7S, MIT) in plain
// JS -- QC-LDPC tables + encoder + normalized min-sum decoder, the Type-II
// IR-HARQ extended graphs, constellations and soft demapping, interleaver,
// filler and preamble sequences, CRCs, the 18-byte burst header with its
// base-38 callsign and micro-beacon fields, and the small DSP kit (FFT, RRC,
// Kaiser resampler) the PHY needs. Ported from upstream commit 5ae4fb7
// (sim/open_hf_sim/{l1_tables,fec,constellations,filters}.py,
// bench/open_hf_bench/framing.py, modem/open_hf_l2/harq.py); v0.6.1-beta.3
// (50a75f4) added the five split-geometry narrow gears N0/N1H/N2H/N4/N5 and
// the 12-byte Compact Narrow Short-SACK (native/crates/ohf-phy/src/{tables,
// framing}.rs); v0.7.0 the wide gear G1H (the header's 8 without the narrow
// flag). Bit-exactness is checked by tools/ohf-core-test.js against
// upstream's own golden vectors.
// docs/ohf-implementace.md is the map.
//
// Conventions: bits are Uint8Array of 0/1, MSB first in every byte. Complex
// arrays are pairs {re, im} of Float64Array. LLR > 0 means bit 0.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OhfCore = factory();
}(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  // ── frozen tables (sim/open_hf_sim/l1_tables.py) ───────────────────────
  const Z = 24, N_CW = 576, IR_EXT_MB = 12, IR_EXT_BITS = 288;
  const INTERLEAVER_TAG_HEADER = 0;
  const INTERLEAVER_MULTIPLIERS = [383, 383, 293, 417, 239];
  const FILLER_LFSR_INIT_BASE = 0x4A80, FILLER_LFSR_RV_XOR = 0x1357;

  // Rows written as strings of shifts, "." = zero block, to keep the asset small.
  function rows(txt) {
    return txt.trim().split("/").map(r => r.trim().split(/\s+/).map(t => t === "." ? -1 : +t));
  }
  const BASE_HD = {
    "1/4": rows(`10 . . . . . / . . . . 22 19 / . . . 16 . . / . . 16 . . . / . . . 1 . . / 12 . . . . 19 /
      . 2 . . . . / . 11 . . . 9 / . 1 . . . . / . . . . . . / . . . . 3 . / . . 9 . 5 . / 21 . . . . . /
      . 16 . . . . / . . . 13 . . / 0 . . . . . / . . 21 . . . / . . 6 . . .`),
    "1/3": rows(`. 10 . . 18 . . . / . 7 . . . . 8 . / . . 2 . . 12 . . / . 19 . . 18 . . . / 3 . . . . 23 . . /
      . . 9 . . . 20 . / . . 14 18 . . . . / . . 0 . . 14 . . / . . . 0 . . . . / . . 19 . . . . 18 /
      . 5 . . 9 . . . / 23 . . . . 4 . 5 / 5 . . 11 . . . 19 / 10 . . . 18 . . . / . 12 . 23 . . . . /
      9 . . . . . 19 .`),
    "1/2": rows(`15 . . . 22 . . . 3 . . . / . 22 . . . 9 15 . . . . . / 3 . . . 15 22 . . . 23 . . /
      . 12 . . . 0 . 19 . . . . / . 13 . . . 7 . . . 2 . 15 / . . 6 16 . . 10 . . . 17 . /
      . . . . 15 . . . 1 . . . / 10 . . 23 . . . . 2 . 12 . / . . 6 . 16 . . . . 11 . . /
      . 8 15 . . . . 22 . . 0 . / . . 23 14 . . . 2 . . . 13 / 7 . . 19 . . 8 . . . . 6`),
    "2/3": rows(`18 . 22 . . . 0 10 . 12 . . . . 6 6 / . 15 . 16 10 . . 5 . . 23 12 . . . . /
      . 4 17 . 4 . 9 . . 6 . . 23 . 16 . / . 7 . 22 20 . 4 . . . . 15 . 7 . 20 /
      . . . 5 . 5 . 1 . 1 . . . 5 . . / 3 . 9 9 . . . . 3 . . 9 21 . . . /
      18 . 19 . . 14 . . 14 . 10 . 6 . . 1 / 16 21 . . . 22 . . 4 . 20 . . 16 20 .`),
    "3/4": rows(`. 0 8 9 15 . 9 . 8 . 20 . . . 2 23 9 . / 21 11 9 . . . 23 15 . 9 . 11 0 . 14 . 15 . /
      0 . 23 23 . 22 . . 15 7 19 . . 1 . 19 . 20 / . . 19 . 12 16 . 5 . 16 . 17 13 . 10 . . 17 /
      3 2 . 9 . 6 12 . 21 . . 20 . 17 . . 14 5 / 2 17 . 19 18 . . 9 . . 22 . 10 6 . 13 . .`),
    "5/6": rows(`5 18 1 . 4 . 0 7 11 1 14 21 . 17 18 5 . 20 1 . / 22 5 2 15 . 19 . 14 2 3 19 . 22 20 6 . 1 . 19 13 /
      . . 12 0 14 20 19 4 . 16 . 1 9 . 11 1 23 1 . 4 / 17 10 . 8 1 3 15 . 22 . 18 5 22 0 . 15 15 22 2 16`),
  };
  const HARQ_EXT = {
    "1/3": [rows(`18 . 13 . . . 19 . / . . . 5 . 11 . 15 / 13 16 . . 16 . . . / . . 7 . . 9 . 0 /
      . . . 21 20 . 7 . / . 4 . . . 3 4 . / . . 16 6 17 . . . / 22 17 . . . . . 13 / 16 . . 10 . . 22 . /
      . 16 0 . . 18 . . / . . 11 . 2 . . 15 / 8 21 . . . . 11 .`),
      rows(`15 20 . . . . 17 . / . . . 11 . 22 . 3 / 23 . 8 . 3 . . . / . 14 . . . 16 . 10 / . . 0 1 . . 7 . /
      23 . . 2 7 . . . / . 0 . . 23 0 . . / . . 13 . . . 9 3 / 12 . . . . 22 3 . / . 4 . 11 9 . . . /
      . . 23 5 . . . 14 / 14 3 . . 22 . . .`)],
    "1/2": [rows(`. 0 0 . . . . . . 23 22 . / . . . . 17 14 . 13 2 . . . / 19 . . 16 . . 9 . . . . 16 /
      . 1 . . 20 . 7 . . . . 18 / 15 . . . . 23 . . 21 16 . . / . . 7 5 . . . 14 . . 16 . /
      . 6 . . . . 5 . 20 . . 7 / 7 . . . . . . 19 . 7 12 . / . . 21 11 10 17 . . . . . . /
      . . 7 . 15 16 . . . 2 . . / . . . 16 . . 16 21 . . . 5 / 16 0 . . . . . . 15 . 12 .`),
      rows(`. . 19 3 . . . . 9 . 1 . / . . . . . 6 19 4 . 10 . . / 19 0 . . 2 . . . . . . 22 /
      . 21 . . . 0 . 8 . . . 11 / 3 . . 6 . . 13 . . . 6 . / . . 14 . 16 . . . 17 1 . . /
      19 . . . . 18 21 10 . . . . / . 18 . . 21 . . . 2 10 . . / . . 19 23 . . . . . . 9 5 /
      . . . 11 . 20 . 16 . 22 . . / . 19 . . 15 . . . 8 . . 9 / 0 . 19 . . . 4 . . . 15 .`)],
    "2/3": [rows(`. 10 . . . . 18 . . . . 0 15 . . 15 / . . 17 . 17 12 . . 15 . . . . 8 . . /
      1 . . 6 . . . 6 . 14 4 . . . . . / . 12 . . . . . . . . . 15 15 . 2 16 /
      2 . . 16 20 . . . . 1 . . . 22 . . / . . 23 . . . 12 16 . . 17 . . . 6 . /
      . . 9 . . 21 . 14 19 . . . . . 1 . / 5 . . 21 . . 7 . . . . 1 . . . 19 /
      . . . . 22 . . . 22 21 13 . 21 . . . / . 2 20 . . 23 . . . . 12 . . 2 . . /
      . . . . . . 19 16 7 . . . . . 11 6 / 6 . . . 21 12 . . . . . 5 . 23 . .`),
      rows(`. . . . 5 . 6 . . . . . . 11 7 21 / . . . 16 . . . . . 10 16 3 6 . . . /
      11 . 15 . . 7 . 11 17 . . . . . . . / . 9 . . . 14 . . . . . 4 16 . 5 . /
      3 . 12 . . . 3 . . 11 . . . 18 . . / . 2 . 17 7 . . 14 . . 23 . . . . . /
      . . 0 . . . . 23 19 7 . . . . . 8 / . . . 8 . . . . 20 . . . . 23 7 1 /
      . 13 . . . 10 12 . . . . 12 10 . . . / 3 . 20 . 0 . . . . . 3 . . . . 2 /
      . 17 . 11 18 . 21 1 . . . . . . . . / . . . . . . . . . 15 2 . 12 6 23 .`)],
    "3/4": [rows(`4 . . . . . . . 0 5 . . . . 1 . 3 6 / . . 1 7 . 6 . . . . 12 . . 5 . 9 . . /
      . 13 . . 3 . 23 20 . . . 9 22 . . . . . / . 1 5 . . . . . . 22 . 15 . 13 23 . . . /
      20 . . 17 . . . . 3 . 7 . 17 . . . 16 . / . . . . 14 9 6 22 . . . . . . . 1 . 10 /
      . 23 . . 13 . . . 0 5 17 . . . . . 13 . / . . . . . 5 9 5 . . . 7 . 14 0 . . . /
      13 . 21 3 . . . . . . . . 7 . . 9 . 21 / 3 . . 5 10 . . 16 . . . . . . 9 . 23 . /
      . 18 22 . . . 7 . . . 16 . 15 8 . . . . / . . . . . 22 . . 14 5 . 9 . . . 11 . 0`),
      rows(`7 . 23 . . . 15 . 15 . . . . . . . 12 14 / . 20 . . . 4 . 12 . 12 . . 4 . 17 . . . /
      . . . 17 19 . . . . . 21 7 . 10 . 16 . . / . . . . 6 18 7 7 14 . . . . . . . . 20 /
      18 9 1 . . . . . . . . . 18 . 1 5 . . / . . . 13 . . . . . 18 8 6 . 21 . . 2 . /
      . . . . . 1 . 18 . 12 . . 13 16 . 0 . . / . . . 18 18 . 20 . . . . 10 . . 5 . . 13 /
      6 19 20 . . . . . 0 . 6 . . . . . 23 . / . 12 . . . 9 23 . 21 . 17 . . . . . . 19 /
      . . 20 . . . . 23 . . . 6 22 . . 20 15 . / 23 . . 17 4 . . . . 21 . . . 17 11 . . .`)],
    "5/6": [rows(`22 18 . 1 . . . . . . . 10 . . . 5 . . 14 . / . . 16 . . 17 . 12 . 3 . . . . 22 . . . . 18 /
      . . . . . . 23 . 17 . 14 . 12 19 . . 4 . . . / . 3 . . 12 . . 8 14 . . . 23 . . . . 15 . . /
      . . . . . 11 6 . . 13 . . . . . 4 . 1 . 18 / . . . . 9 . . . . . . 10 . 14 15 . 0 . 5 . /
      14 . 4 21 . . . . 17 . 0 . . . . . . 6 . . / . . 6 . . 16 . . . . 3 1 . . 5 . . . . 10 /
      18 2 . 1 18 . . . . 4 . . . 22 . . . . . . / . . . . . . 8 0 . . . . 17 . . 23 17 . 11 . /
      . . . . . 21 0 . . . . . . . . 13 6 2 . 14 / . . 16 18 19 . . 3 . . . 23 21 . . . . . . .`),
      rows(`. 21 . . 0 . 0 . . . . 3 . 5 . . 0 . . . / 18 . . 0 . . . 5 4 22 . . . . 22 . . . . . /
      . . 6 . . 11 . . . . 23 . . . . 13 . 22 . 16 / . . 21 . . . . 2 . 13 . . 16 . . 16 . . 16 . /
      17 . . . 11 . 0 . 10 . . . . 12 . . . . 23 . / . 3 . 15 . . . . . . 15 0 . . 13 . 18 . . . /
      . 2 12 . . 1 . . . . . . 8 . . . . 19 . 13 / . . . . 3 . . . 1 19 . . . . . 9 16 . 13 . /
      . . . 7 . 16 18 . . . 8 20 . . . . . 7 . . / 9 . . . . . . 16 . . . . 17 16 19 . . . . 9 /
      . 13 . . 9 . . 18 . 23 6 . . . . . 9 . . . / 0 . . 19 . . . . . . . . 17 . 17 11 . . . 20`)],
  };

  function gcd(a, b) { while (b) { const t = a % b; a = b; b = t; } return a; }

  const ilvCache = new Map();
  // Closed-form coprime affine interleaver: perm[i] = (S*i + B) % N.
  function interleaver(n, tag) {
    const key = n + ":" + tag;
    if (ilvCache.has(key)) return ilvCache.get(key);
    const perm = new Int32Array(n), inv = new Int32Array(n);
    if (n > 0) {
      const mult = INTERLEAVER_MULTIPLIERS[tag % INTERLEAVER_MULTIPLIERS.length];
      let stride = Math.max(1, Math.floor(n * mult / 1000));
      while (gcd(stride, n) !== 1) stride++;
      const offset = Math.floor(n * tag * 73 / 256);
      for (let i = 0; i < n; i++) {
        const p = (stride * i + offset) % n;   // exact in doubles (< 2^53)
        perm[i] = p; inv[p] = i;
      }
    }
    const r = {perm, inv};
    ilvCache.set(key, r);
    return r;
  }

  function fillerBits(n, rv) {
    const out = new Uint8Array(Math.max(0, n));
    let state = (FILLER_LFSR_INIT_BASE ^ ((rv & 3) * FILLER_LFSR_RV_XOR)) & 0x7FFF;
    if (state === 0) state = FILLER_LFSR_INIT_BASE;
    for (let i = 0; i < n; i++) {
      const bit = ((state >> 14) ^ (state >> 13)) & 1;
      out[i] = bit;
      state = ((state << 1) | bit) & 0x7FFF;
    }
    return out;
  }

  function popcount8(x) { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; }

  const preCache = {};
  // 256-symbol pi/2-BPSK LFSR m-sequence thumbtack preamble.
  function preambleSymbols(narrow) {
    const k = narrow ? "n" : "w";
    if (preCache[k]) return preCache[k];
    const len = 256, mask = (narrow ? 0x171 : 0x11D) & 0xFF;
    let reg = narrow ? 0x5A : 0xA5;
    const re = new Float64Array(len), im = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      const v = 1 - 2 * (reg & 1);
      const fb = popcount8(reg & mask) & 1;
      reg = (reg >> 1) | (fb << 7);
      switch (i & 3) {
        case 0: re[i] = v; break;
        case 1: im[i] = v; break;
        case 2: re[i] = -v; break;
        default: im[i] = -v;
      }
    }
    return (preCache[k] = {re, im});
  }

  // Unit-amplitude Zadoff-Chu unique word (uw_sc_fde.zadoff_chu_sequence).
  function zadoffChu(len, root) {
    const re = new Float64Array(len), im = new Float64Array(len);
    for (let n = 0; n < len; n++) {
      const ph = (len % 2 === 0) ? -Math.PI * root * n * n / len
                                 : -Math.PI * root * n * (n + 1) / len;
      re[n] = Math.cos(ph); im[n] = Math.sin(ph);
    }
    return {re, im};
  }

  // ── QC-LDPC (sim/open_hf_sim/fec.py) ──────────────────────────────────
  // A compiled Tanner graph. Check-node edge lists keep upstream's edge order
  // (row block, column block, lifting index) so argmin ties break the same way.
  function compileGraph(fullH, kb, mb, ext) {
    // fullH: m_b x n_b rows of shifts for the base code.
    const edgesC = [], edgesV = [];
    const nb = kb + mb;
    for (let br = 0; br < mb; br++) {
      for (let bc = 0; bc < nb; bc++) {
        const sh = fullH[br][bc];
        if (sh < 0) continue;
        for (let i = 0; i < Z; i++) { edgesC.push(br * Z + i); edgesV.push(bc * Z + ((i + sh) % Z)); }
      }
    }
    let mTot = mb * Z, nTot = nb * Z;
    (ext || []).forEach((hx, b) => {
      const rowOff = mb * Z + b * IR_EXT_BITS, colOff = nb * Z + b * IR_EXT_BITS;
      for (let br = 0; br < IR_EXT_MB; br++) {
        for (let bc = 0; bc < kb; bc++) {
          const sh = hx[br][bc];
          if (sh < 0) continue;
          for (let i = 0; i < Z; i++) { edgesC.push(rowOff + br * Z + i); edgesV.push(bc * Z + ((i + sh) % Z)); }
        }
        for (let i = 0; i < Z; i++) { edgesC.push(rowOff + br * Z + i); edgesV.push(colOff + br * Z + i); }
      }
      mTot += IR_EXT_BITS; nTot += IR_EXT_BITS;
    });
    const E = edgesC.length;
    const eV = Int32Array.from(edgesV);
    // CSR by check node, edges in creation order.
    const cStart = new Int32Array(mTot + 1);
    for (let e = 0; e < E; e++) cStart[edgesC[e] + 1]++;
    for (let c = 0; c < mTot; c++) cStart[c + 1] += cStart[c];
    const cEdges = new Int32Array(E), fill = cStart.slice(0, mTot);
    for (let e = 0; e < E; e++) cEdges[fill[edgesC[e]]++] = e;
    const vStart = new Int32Array(nTot + 1);
    for (let e = 0; e < E; e++) vStart[eV[e] + 1]++;
    for (let v = 0; v < nTot; v++) vStart[v + 1] += vStart[v];
    const vEdges = new Int32Array(E), vfill = vStart.slice(0, nTot);
    for (let e = 0; e < E; e++) vEdges[vfill[eV[e]]++] = e;
    return {E, mTot, nTot, eV, cStart, cEdges, vStart, vEdges};
  }

  function buildFullH(label) {
    const hd = BASE_HD[label], mb = hd.length, kb = hd[0].length, rMid = mb >> 1;
    const full = hd.map(r => r.concat(new Array(mb).fill(-1)));
    full[0][kb] = 1; full[rMid][kb] = 0; full[mb - 1][kb] = 1;
    for (let j = 1; j < mb; j++) { full[j - 1][kb + j] = 0; full[j][kb + j] = 0; }
    return {full, kb, mb, rMid};
  }

  // syndrome s[r] ^= roll(u_c, -sh): s[r][i] ^= u_c[(i + sh) % Z]
  function blockSyndrome(u, rowsTab, nRows, kb, out, outOff) {
    for (let r = 0; r < nRows; r++) {
      const row = rowsTab[r], base = outOff + r * Z;
      for (let c = 0; c < kb; c++) {
        const sh = row[c];
        if (sh < 0) continue;
        const uo = c * Z;
        for (let i = 0; i < Z; i++) out[base + i] ^= u[uo + ((i + sh) % Z)];
      }
    }
  }

  function makeDecoder(g, kBits) {
    const {E, nTot, eV, cStart, cEdges, vStart, vEdges, mTot} = g;
    const v2c = new Float64Array(E), c2v = new Float64Array(E);
    const ch = new Float64Array(nTot), post = new Float64Array(nTot);
    const hard = new Uint8Array(nTot);
    function syndromeOk() {
      for (let c = 0; c < mTot; c++) {
        let x = 0;
        for (let k = cStart[c]; k < cStart[c + 1]; k++) x ^= hard[eV[cEdges[k]]];
        if (x) return false;
      }
      return true;
    }
    // Flooding normalized min-sum, identical schedule to fec.QCLDPCCode.decode.
    return function decode(llr, maxIter, alpha, clip) {
      maxIter = maxIter == null ? 15 : maxIter;
      alpha = alpha == null ? 0.75 : alpha;
      clip = clip == null ? 25 : clip;
      for (let v = 0; v < nTot; v++) {
        const x = llr[v];
        ch[v] = x > clip ? clip : (x < -clip ? -clip : x);
        post[v] = ch[v];
      }
      for (let e = 0; e < E; e++) { v2c[e] = ch[eV[e]]; c2v[e] = 0; }
      let converged = false;
      for (let it = 0; it < maxIter; it++) {
        for (let c = 0; c < mTot; c++) {
          const a = cStart[c], b = cStart[c + 1];
          let sgn = 1, min1 = 1e9, min2 = 1e9, idx1 = -1;
          for (let k = a; k < b; k++) {
            const m = v2c[cEdges[k]];
            if (m < 0) sgn = -sgn;
            const am = m < 0 ? -m : m;
            if (am < min1) { min2 = min1; min1 = am; idx1 = k; }
            else if (am < min2) min2 = am;
          }
          // Upstream pads every check row to max degree with +1e9; with
          // degree 1 rows (none exist) min2 would be 1e9 too, matching.
          for (let k = a; k < b; k++) {
            const e = cEdges[k], m = v2c[e];
            const s = (m < 0 ? -1 : 1) * sgn;
            let out = alpha * s * (k === idx1 ? min2 : min1);
            if (out > clip) out = clip; else if (out < -clip) out = -clip;
            c2v[e] = out;
          }
        }
        for (let v = 0; v < nTot; v++) {
          let s = 0;
          for (let k = vStart[v]; k < vStart[v + 1]; k++) s += c2v[vEdges[k]];
          post[v] = ch[v] + s;
          hard[v] = post[v] < 0 ? 1 : 0;
        }
        if (syndromeOk()) { converged = true; break; }
        for (let e = 0; e < E; e++) {
          let x = post[eV[e]] - c2v[e];
          if (x > clip) x = clip; else if (x < -clip) x = -clip;
          v2c[e] = x;
        }
      }
      const coded = new Uint8Array(nTot), ext = new Float64Array(nTot);
      for (let v = 0; v < nTot; v++) {
        coded[v] = post[v] < 0 ? 1 : 0;
        let x = post[v] - ch[v];
        if (x > clip) x = clip; else if (x < -clip) x = -clip;
        ext[v] = x;
      }
      return {info: coded.slice(0, kBits), coded, ext, converged};
    };
  }

  const codeCache = {};
  const RATE_VALUES = {"1/4": 0.25, "1/3": 1 / 3, "1/2": 0.5, "2/3": 2 / 3, "3/4": 0.75, "5/6": 5 / 6};
  function rateLabel(rate) {
    if (typeof rate === "string") return rate;
    let best = null, bd = 1;
    for (const k in RATE_VALUES) { const d = Math.abs(RATE_VALUES[k] - rate); if (d < bd) { bd = d; best = k; } }
    if (bd > 0.03) throw new Error("unsupported code rate " + rate);
    return best;
  }

  function getLdpc(rate) {
    const label = rateLabel(rate);
    if (codeCache[label]) return codeCache[label];
    const {full, kb, mb, rMid} = buildFullH(label);
    const K = kb * Z, M = mb * Z, N = K + M;
    const hd = BASE_HD[label];
    let graph = null, dec = null;
    const code = {
      label, kBits: K, nBits: N, mBits: M, kb, mb,
      encode(u) {
        if (u.length !== K) throw new Error("expected " + K + " info bits");
        const s = new Uint8Array(M);
        blockSyndrome(u, hd, mb, kb, s, 0);
        const p = new Uint8Array(M);
        for (let r = 0; r < mb; r++) for (let i = 0; i < Z; i++) p[i] ^= s[r * Z + i];
        for (let i = 0; i < Z; i++) p[Z + i] = s[i] ^ p[(i + 1) % Z];
        for (let r = 1; r < mb - 1; r++) {
          for (let i = 0; i < Z; i++) {
            let x = s[r * Z + i] ^ p[r * Z + i];
            if (r === rMid) x ^= p[i];
            p[(r + 1) * Z + i] = x;
          }
        }
        const out = new Uint8Array(N);
        out.set(u, 0); out.set(p, K);
        return out;
      },
      decode(llr, maxIter, alpha, clip) {
        if (!dec) { graph = compileGraph(full, kb, mb, null); dec = makeDecoder(graph, K); }
        return dec(llr, maxIter, alpha, clip);
      },
    };
    return (codeCache[label] = code);
  }

  // ── Type-II IR-HARQ (modem/open_hf_l2/harq.py) ─────────────────────────
  const harqCache = {};
  function getHarq(rate) {
    const label = rateLabel(rate);
    if (harqCache[label]) return harqCache[label];
    if (!HARQ_EXT[label]) throw new Error("no IR-HARQ tables for rate " + label);
    const base = getLdpc(label);
    const [h1, h2] = HARQ_EXT[label];
    const {full, kb, mb} = buildFullH(label);
    let dec1 = null, dec2 = null;
    function extParity(u, hx) {
      const p = new Uint8Array(IR_EXT_BITS);
      blockSyndrome(u, hx, IR_EXT_MB, kb, p, 0);
      return p;
    }
    const codec = {
      label, base, kBits: base.kBits,
      rvBitLength(rv) { return (rv === 0 || rv === 3) ? base.nBits : IR_EXT_BITS; },
      encodeRv(u, rv) {
        if (rv === 0 || rv === 3) return base.encode(u);
        if (rv === 1) return extParity(u, h1);
        if (rv === 2) return extParity(u, h2);
        throw new Error("invalid RV " + rv);
      },
      decodeJoint1(llr, maxIter, alpha, clip) {
        if (!dec1) dec1 = makeDecoder(compileGraph(full, kb, mb, [h1]), base.kBits);
        return dec1(llr, maxIter, alpha, clip);
      },
      decodeJoint2(llr, maxIter, alpha, clip) {
        if (!dec2) dec2 = makeDecoder(compileGraph(full, kb, mb, [h1, h2]), base.kBits);
        return dec2(llr, maxIter, alpha, clip);
      },
    };
    return (harqCache[label] = codec);
  }

  // Receiver-side soft accumulator for one frame (harq.HARQSoftEntry).
  function HarqSoftEntry(seq, gearId, payloadLen, codeRate, nCw) {
    this.seq = seq; this.gearId = gearId; this.payloadLen = payloadLen;
    this.codeRate = rateLabel(codeRate); this.nCw = nCw;
    this.l0 = null; this.l1 = null; this.l2 = null;
    this.rvCount = 0; this.receivedRvs = [];
  }
  HarqSoftEntry.prototype.addLlrs = function (rv, llrs) {
    // llrs: array of nCw Float64Array (576 for rv0/3, 288 for rv1/2)
    this.rvCount++; this.receivedRvs.push(rv);
    const slot = (rv === 0 || rv === 3) ? "l0" : rv === 1 ? "l1" : rv === 2 ? "l2" : null;
    if (!slot) throw new Error("invalid RV " + rv);
    if (!this[slot]) this[slot] = llrs.map(a => Float64Array.from(a));
    else this[slot].forEach((acc, i) => { for (let j = 0; j < acc.length; j++) acc[j] += llrs[i][j]; });
  };
  // A copy to combine a candidate stream into without touching this entry (copy.deepcopy upstream).
  HarqSoftEntry.prototype.clone = function () {
    const e = new HarqSoftEntry(this.seq, this.gearId, this.payloadLen, this.codeRate, this.nCw);
    for (const k of ["l0", "l1", "l2"]) e[k] = this[k] ? this[k].map(a => Float64Array.from(a)) : null;
    e.rvCount = this.rvCount; e.receivedRvs = this.receivedRvs.slice();
    return e;
  };
  HarqSoftEntry.prototype.nextRequestedRv = function () {
    if (!this.l0) return 0;
    if (!this.l1) return 1;
    if (!this.l2) return 2;
    return 3;
  };
  HarqSoftEntry.prototype.decodeCombined = function (maxIter, clip) {
    maxIter = maxIter == null ? 35 : maxIter; clip = clip == null ? 25 : clip;
    const codec = getHarq(this.codeRate), n0 = codec.base.nBits;
    const info = [], ext = [], conv = [];
    for (let i = 0; i < this.nCw; i++) {
      const l0 = this.l0 ? this.l0[i] : new Float64Array(n0);
      let r;
      if (this.l2) {
        const l1 = this.l1 ? this.l1[i] : new Float64Array(IR_EXT_BITS);
        const j = new Float64Array(n0 + 2 * IR_EXT_BITS);
        j.set(l0, 0); j.set(l1, n0); j.set(this.l2[i], n0 + IR_EXT_BITS);
        r = codec.decodeJoint2(j, maxIter, 0.75, clip);
      } else if (this.l1) {
        const j = new Float64Array(n0 + IR_EXT_BITS);
        j.set(l0, 0); j.set(this.l1[i], n0);
        r = codec.decodeJoint1(j, maxIter, 0.75, clip);
      } else {
        r = codec.base.decode(l0, maxIter, 0.75, clip);
      }
      info.push(r.info); ext.push(r.ext.slice(0, n0)); conv.push(r.converged);
    }
    return {info, ext, converged: conv};
  };

  // ── constellations (sim/open_hf_sim/constellations.py) ─────────────────
  function grayCode(n) { const g = new Int32Array(n); for (let i = 0; i < n; i++) g[i] = i ^ (i >> 1); return g; }

  // Deterministic greedy pairwise-swap labelling, a line-for-line port of
  // _optimize_quadrant_labels (verified against upstream in ohf-core-test).
  function optimizeQuadrantLabels(pr, pi, nBits) {
    const m = pr.length;
    const absR = new Float64Array(m), ang = new Float64Array(m);
    for (let i = 0; i < m; i++) { absR[i] = Math.round(Math.hypot(pr[i], pi[i]) * 1e6) / 1e6; ang[i] = Math.atan2(pi[i], pr[i]); }
    const order = Array.from({length: m}, (_, i) => i)
      .sort((a, b) => (absR[a] - absR[b]) || (ang[a] - ang[b]) || (a - b));
    const labels = new Int32Array(m), gray = grayCode(m);
    order.forEach((idx, k) => { labels[idx] = gray[k]; });
    let d2min = Infinity;
    const d2 = new Float64Array(m * m);
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
      if (i === j) { d2[i * m + j] = Infinity; continue; }
      const dr = pr[i] - pr[j], di = pi[i] - pi[j];
      const v = dr * dr + di * di;
      d2[i * m + j] = v;
      if (v < d2min) d2min = v;
    }
    const w = new Float64Array(m * m);
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) w[i * m + j] = i === j ? 0 : Math.exp(-d2[i * m + j] / (1.5 * d2min));
    const pc = new Float64Array(1 << nBits);
    for (let i = 0; i < pc.length; i++) pc[i] = popcount8(i);
    let improved = true, passes = 0;
    while (improved && passes < 8) {
      improved = false; passes++;
      for (let i = 0; i < m; i++) {
        for (let j = i + 1; j < m; j++) {
          const li = labels[i], lj = labels[j];
          let delta = 0;
          for (let k = 0; k < m; k++) {
            const a = pc[li ^ labels[k]], b = pc[lj ^ labels[k]];
            delta += (b * w[i * m + k] + a * w[j * m + k]) - (a * w[i * m + k] + b * w[j * m + k]);
          }
          if (delta < -1e-12) { labels[i] = lj; labels[j] = li; improved = true; }
        }
      }
    }
    return labels;
  }

  function buildApsk(name, bps, ringCounts, ringRadii) {
    const qr = [], qi = [];
    ringCounts.forEach((cnt, r) => {
      const perQ = cnt / 4, off = (Math.PI / 2) / (2 * perQ);
      for (let k = 0; k < perQ; k++) {
        const a = off + k * (Math.PI / 2) / perQ;
        qr.push(ringRadii[r] * Math.cos(a)); qi.push(ringRadii[r] * Math.sin(a));
      }
    });
    const pr = Float64Array.from(qr), pi = Float64Array.from(qi);
    const intra = bps - 2, lbl = optimizeQuadrantLabels(pr, pi, intra);
    const M = 1 << bps, re = new Float64Array(M), im = new Float64Array(M);
    // Q0 z, Q1 -conj z (01), Q2 -z (11), Q3 conj z (10)
    const tf = [[0, 1, 1], [1, -1, 1], [3, -1, -1], [2, 1, -1]];
    for (const [q, sr, si] of tf) {
      for (let k = 0; k < pr.length; k++) {
        const idx = (q << intra) | lbl[k];
        re[idx] = sr * pr[k]; im[idx] = si * pi[k];
      }
    }
    return finishConst(name, bps, re, im, false, lbl);
  }

  function finishConst(name, bps, re, im, pi2, q0Labels) {
    const M = re.length;
    let e = 0;
    for (let i = 0; i < M; i++) e += re[i] * re[i] + im[i] * im[i];
    const s = Math.sqrt(e / M);
    for (let i = 0; i < M; i++) { re[i] /= s; im[i] /= s; }
    return {name, bitsPerSymbol: bps, order: M, re, im, pi2Rotate: !!pi2, q0Labels: q0Labels || null};
  }

  const constCache = {};
  function getConstellation(name) {
    const key = name.toLowerCase();
    if (constCache[key]) return constCache[key];
    let c;
    if (key === "bpsk" || key === "pi2_bpsk") {
      c = finishConst(key, 1, Float64Array.of(1, -1), Float64Array.of(0, 0), key === "pi2_bpsk");
    } else if (key === "qpsk") {
      // Gray square QAM, side 2: index = (gray[i] << 1) | gray[q]
      const re = new Float64Array(4), im = new Float64Array(4), lv = [-1, 1], g = grayCode(2);
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { const idx = (g[a] << 1) | g[b]; re[idx] = lv[a]; im[idx] = lv[b]; }
      c = finishConst(key, 2, re, im, false);
    } else if (key === "8psk") {
      const re = new Float64Array(8), im = new Float64Array(8), g = grayCode(8);
      for (let k = 0; k < 8; k++) { const a = 2 * Math.PI * k / 8 + Math.PI / 8; re[g[k]] = Math.cos(a); im[g[k]] = Math.sin(a); }
      c = finishConst(key, 3, re, im, false);
    } else if (key === "16apsk") c = buildApsk(key, 4, [4, 12], [1.0, 2.85]);
    else if (key === "32apsk") c = buildApsk(key, 5, [4, 12, 16], [1.0, 2.72, 4.87]);
    else if (key === "64apsk") c = buildApsk(key, 6, [4, 12, 20, 28], [1.0, 2.65, 4.35, 6.10]);
    else if (key === "128apsk") c = buildApsk(key, 7, [8, 16, 24, 32, 48], [1.0, 2.15, 3.35, 4.65, 6.20]);
    else throw new Error("unknown constellation " + name);
    return (constCache[key] = c);
  }

  function mapBits(bits, cst, startIndex) {
    const m = cst.bitsPerSymbol, n = bits.length / m;
    if (n !== Math.floor(n)) throw new Error("bit length not divisible by " + m);
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let s = 0; s < n; s++) {
      let idx = 0;
      for (let b = 0; b < m; b++) idx = (idx << 1) | bits[s * m + b];
      let r = cst.re[idx], i = cst.im[idx];
      if (cst.pi2Rotate && ((s + (startIndex || 0)) & 1)) { const t = r; r = -i; i = t; }
      re[s] = r; im[s] = i;
    }
    return {re, im};
  }

  // Max-log LLRs; noiseVar is total complex noise variance (scalar or array).
  function demapLlr(sym, noiseVar, cst, startIndex, clip) {
    clip = clip == null ? 20 : clip;
    const n = sym.re.length, m = cst.bitsPerSymbol, M = cst.order;
    const out = new Float64Array(n * m);
    const metric = new Float64Array(M);
    for (let s = 0; s < n; s++) {
      let yr = sym.re[s], yi = sym.im[s];
      if (cst.pi2Rotate && ((s + (startIndex || 0)) & 1)) { const t = yr; yr = yi; yi = -t; }
      let nv = typeof noiseVar === "number" ? noiseVar : noiseVar[s];
      if (!(nv > 1e-9)) nv = 1e-9;
      if (m === 1) {
        let l = 4 * yr / nv;
        if (clip > 0) l = l > clip ? clip : (l < -clip ? -clip : l);
        out[s] = l;
        continue;
      }
      for (let k = 0; k < M; k++) {
        const dr = yr - cst.re[k], di = yi - cst.im[k];
        metric[k] = -(dr * dr + di * di) / nv;
      }
      for (let b = 0; b < m; b++) {
        const bit = 1 << (m - 1 - b);
        let m0 = -Infinity, m1 = -Infinity;
        for (let k = 0; k < M; k++) {
          if (k & bit) { if (metric[k] > m1) m1 = metric[k]; }
          else if (metric[k] > m0) m0 = metric[k];
        }
        let l = m0 - m1;
        if (clip > 0) l = l > clip ? clip : (l < -clip ? -clip : l);
        out[s * m + b] = l;
      }
    }
    return out;
  }

  function logaddexp0(x) { return x > 0 ? x + Math.log1p(Math.exp(-x)) : Math.log1p(Math.exp(x)); }

  // Soft symbol mean/variance from bit LLRs (Turbo-FDE feedback).
  function softSymbols(llrs, cst, startIndex) {
    const m = cst.bitsPerSymbol, n = Math.floor(llrs.length / m), M = cst.order;
    const mr = new Float64Array(n), mi = new Float64Array(n), vr = new Float64Array(n);
    const lp = new Float64Array(M);
    for (let s = 0; s < n; s++) {
      if (m === 1) {
        let l = llrs[s]; l = l > 20 ? 20 : (l < -20 ? -20 : l);
        const mean = Math.tanh(0.5 * l);
        mr[s] = mean; mi[s] = 0;
        vr[s] = Math.max(1 - mean * mean, 1e-6);
      } else {
        let mx = -Infinity;
        for (let k = 0; k < M; k++) {
          let acc = 0;
          for (let b = 0; b < m; b++) {
            let l = llrs[s * m + b]; l = l > 20 ? 20 : (l < -20 ? -20 : l);
            acc += ((k >> (m - 1 - b)) & 1) ? -logaddexp0(l) : -logaddexp0(-l);
          }
          lp[k] = acc; if (acc > mx) mx = acc;
        }
        let tot = 0;
        for (let k = 0; k < M; k++) { lp[k] = Math.exp(lp[k] - mx); tot += lp[k]; }
        let ar = 0, ai = 0, e2 = 0;
        for (let k = 0; k < M; k++) {
          const p = lp[k] / tot;
          ar += p * cst.re[k]; ai += p * cst.im[k];
          e2 += p * (cst.re[k] * cst.re[k] + cst.im[k] * cst.im[k]);
        }
        mr[s] = ar; mi[s] = ai;
        vr[s] = Math.max(e2 - (ar * ar + ai * ai), 1e-6);
      }
      if (cst.pi2Rotate && ((s + (startIndex || 0)) & 1)) { const t = mr[s]; mr[s] = -mi[s]; mi[s] = t; }
    }
    return {mean: {re: mr, im: mi}, var: vr};
  }

  // ── CRCs ───────────────────────────────────────────────────────────────
  function crc16ccitt(data) {
    let crc = 0xFFFF;
    for (let i = 0; i < data.length; i++) {
      crc ^= data[i] << 8;
      for (let k = 0; k < 8; k++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return crc;
  }
  function crc24q(data) {
    let crc = 0xB704CE;
    for (let i = 0; i < data.length; i++) {
      crc ^= data[i] << 16;
      for (let k = 0; k < 8; k++) { crc <<= 1; if (crc & 0x1000000) crc ^= 0x1864CFB; }
    }
    return crc & 0xFFFFFF;
  }
  let crcTab = null;
  function crc32(data) {
    if (!crcTab) {
      crcTab = new Int32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); crcTab[n] = c; }
    }
    let c = -1;
    for (let i = 0; i < data.length; i++) c = crcTab[(c ^ data[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }

  // ── bits/bytes ─────────────────────────────────────────────────────────
  function bytesToBits(b) {
    const out = new Uint8Array(b.length * 8);
    for (let i = 0; i < b.length; i++) for (let k = 0; k < 8; k++) out[i * 8 + k] = (b[i] >> (7 - k)) & 1;
    return out;
  }
  function bitsToBytes(bits) {
    const out = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) if (bits[i]) out[i >> 3] |= 0x80 >> (i & 7);
    return out;
  }
  function concatBytes(list) {
    let n = 0; list.forEach(a => { n += a.length; });
    const out = new Uint8Array(n); let o = 0;
    list.forEach(a => { out.set(a, o); o += a.length; });
    return out;
  }
  function toHex(b) { let s = ""; for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16); return s; }
  function fromHex(h) { const out = new Uint8Array(h.length >> 1); for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16); return out; }

  // ── burst header (bench/open_hf_bench/framing.py) ──────────────────────
  const HEADER_MAGIC_NIBBLE = 0x40, PROTOCOL_VERSION = 2, HEADER_BYTES = 18;
  const HDR_FLAG_NARROW = 0x40, HDR_FLAG_BEACON = 0x80;
  const CALL_ALPHABET = " 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/";
  const HDR_CALL_CHARS = 11;
  // the gears by their index: 0..15 the header's 4 bits (v0.6.1-beta.3 fills 11..15 with the
  // split-geometry narrow gears), 16 = G1H (v0.7.0), in the header 8 without the narrow flag
  const GEAR_IDS = ["G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "N1", "N2", "N3", "N0", "N1H", "N2H", "N4", "N5", "G1H"];
  const GEAR_G1H = 16;
  const GRID_NONE = 0x1FFFFFF;
  const BEACON_CAPS = {QRP: 0x01, POTA: 0x02, SOTA: 0x04, IGATE: 0x08, BBS: 0x10, WINLINK: 0x20, WIDE: 0x40, SPOTTER: 0x80};

  function packGrid(grid) {
    const g = String(grid || "").trim();
    if (!g) return {code: GRID_NONE, is6: false};
    let g6, is6;
    if (g.length === 4) { g6 = g.toUpperCase() + "MM"; is6 = false; }
    else if (g.length >= 6) { g6 = g.slice(0, 6).toUpperCase(); is6 = true; }
    else throw new Error("Maidenhead grid must be empty, 4 or 6 chars");
    const A = 65, D = 48;
    const f1 = g6.charCodeAt(0) - A, f2 = g6.charCodeAt(1) - A, s1 = g6.charCodeAt(2) - D, s2 = g6.charCodeAt(3) - D;
    const u1 = g6.charCodeAt(4) - A, u2 = g6.charCodeAt(5) - A;
    if (!(f1 >= 0 && f1 < 18 && f2 >= 0 && f2 < 18 && s1 >= 0 && s1 < 10 && s2 >= 0 && s2 < 10 && u1 >= 0 && u1 < 24 && u2 >= 0 && u2 < 24))
      throw new Error("invalid Maidenhead grid " + grid);
    return {code: ((((f1 * 18 + f2) * 10 + s1) * 10 + s2) * 24 + u1) * 24 + u2, is6};
  }
  function unpackGrid(code, is6) {
    if (code === GRID_NONE || code >= 18 * 18 * 10 * 10 * 24 * 24) return "";
    let v = code;
    const u2 = v % 24; v = Math.floor(v / 24);
    const u1 = v % 24; v = Math.floor(v / 24);
    const s2 = v % 10; v = Math.floor(v / 10);
    const s1 = v % 10; v = Math.floor(v / 10);
    const f2 = v % 18, f1 = Math.floor(v / 18);
    const base = String.fromCharCode(65 + f1, 65 + f2) + s1 + s2;
    return is6 ? base + String.fromCharCode(97 + u1, 97 + u2) : base;
  }

  // 48-bit beacon word as BigInt: grid(25) | is6(1) | pwr(6) | caps(8) | seq(8)
  function packBeacon48(info) {
    const {code, is6} = packGrid(info.grid);
    const pwr = Math.max(0, Math.min(63, info.pwrDbm | 0));
    const w = BigInt(code & 0x1FFFFFF) | (BigInt(is6 ? 1 : 0) << 25n) | (BigInt(pwr & 0x3F) << 26n) |
      (BigInt((info.caps | 0) & 0xFF) << 32n) | (BigInt((info.beaconSeq | 0) & 0xFF) << 40n);
    return [Number((w >> 32n) & 0xFFFFn), Number((w >> 16n) & 0xFFFFn), Number(w & 0xFFFFn)];
  }
  function unpackBeacon48(hi, mid, lo) {
    const w = (BigInt(hi & 0xFFFF) << 32n) | (BigInt(mid & 0xFFFF) << 16n) | BigInt(lo & 0xFFFF);
    const code = Number(w & 0x1FFFFFFn), is6 = Number((w >> 25n) & 1n) === 1;
    return {grid: unpackGrid(code, is6), pwrDbm: Number((w >> 26n) & 0x3Fn),
      caps: Number((w >> 32n) & 0xFFn), beaconSeq: Number((w >> 40n) & 0xFFn)};
  }

  function packHdrCallsign(callsign, spare) {
    let s = String(callsign || "").trim().toUpperCase(), ssid = 0;
    const dash = s.lastIndexOf("-");
    if (dash >= 0) {
      const ss = s.slice(dash + 1);
      if (/^\d+$/.test(ss) && +ss <= 15) { ssid = +ss; s = s.slice(0, dash).trim(); }
    }
    let clean = "";
    for (const ch of s) if (ch !== " " && CALL_ALPHABET.indexOf(ch) >= 0) clean += ch;
    if (clean.length > HDR_CALL_CHARS) throw new Error("callsign longer than 11 characters: " + callsign);
    let v = 0n;
    for (const ch of clean.padEnd(HDR_CALL_CHARS, " ")) v = v * 38n + BigInt(CALL_ALPHABET.indexOf(ch));
    const word = (v << 6n) | (BigInt(ssid) << 2n) | BigInt((spare | 0) & 3);
    const out = new Uint8Array(8);
    for (let i = 7, x = word; i >= 0; i--, x >>= 8n) out[i] = Number(x & 0xFFn);
    return out;
  }
  function unpackHdrCallsign(raw) {
    let word = 0n;
    for (let i = 0; i < 8; i++) word = (word << 8n) | BigInt(raw[i]);
    const ssid = Number((word >> 2n) & 0xFn);
    let v = word >> 6n, chars = "";
    for (let i = 0; i < HDR_CALL_CHARS; i++) { chars = CALL_ALPHABET[Number(v % 38n)] + chars; v /= 38n; }
    const call = chars.trim();
    return {callsign: (call && ssid) ? call + "-" + ssid : call, spare: Number(word & 3n)};
  }

  // hdr: {gearId, narrow, nPayloadBlocks, payloadLen, callsign, seqNum, rv, isBeacon, beacon}
  function packHeader(hdr) {
    const gid = String(hdr.gearId).toUpperCase(), gidx = GEAR_IDS.indexOf(gid);
    if (gidx < 0) throw new Error("unsupported gear " + hdr.gearId);
    const body = new Uint8Array(15);
    body[0] = HEADER_MAGIC_NIBBLE | ((hdr.version == null ? PROTOCOL_VERSION : hdr.version) & 0x0F);
    const nf = hdr.narrow ? HDR_FLAG_NARROW : 0;
    let n1, w1, w2;
    if (hdr.isBeacon) {
      const b = hdr.beacon || {grid: "", pwrDbm: 37, caps: 0, beaconSeq: (hdr.seqNum | 0) & 0xFF};
      const [hi, mid, lo] = packBeacon48(b);
      const bseq = hi >> 8, caps = hi & 0xFF;
      body[1] = HDR_FLAG_BEACON | nf | (bseq & 0x3F);
      body.set(packHdrCallsign(hdr.callsign, bseq >> 6), 2);
      n1 = caps; w1 = mid; w2 = lo;
    } else {
      body[1] = ((gidx === GEAR_G1H ? 8 : gidx) & 0x0F) | (((hdr.rv | 0) & 3) << 4) | nf;
      body.set(packHdrCallsign(hdr.callsign, 0), 2);
      n1 = hdr.nPayloadBlocks | 0; w1 = hdr.payloadLen | 0; w2 = (hdr.seqNum | 0) & 0xFFFF;
    }
    body[10] = n1 & 0xFF;
    body[11] = (w1 >> 8) & 0xFF; body[12] = w1 & 0xFF;
    body[13] = (w2 >> 8) & 0xFF; body[14] = w2 & 0xFF;
    const crc = crc24q(body);
    const out = new Uint8Array(HEADER_BYTES);
    out.set(body, 0);
    out[15] = (crc >> 16) & 0xFF; out[16] = (crc >> 8) & 0xFF; out[17] = crc & 0xFF;
    return out;
  }
  function unpackHeader(raw) {
    if (!raw || raw.length !== HEADER_BYTES) return null;
    const body = raw.subarray(0, 15);
    const rx = (raw[15] << 16) | (raw[16] << 8) | raw[17];
    if (rx !== crc24q(body)) return null;
    const ver = body[0] & 0x0F;
    if ((body[0] & 0xF0) !== HEADER_MAGIC_NIBBLE || ver !== PROTOCOL_VERSION) return null;
    const gf = body[1];
    const {callsign, spare} = unpackHdrCallsign(body.subarray(2, 10));
    const narrow = !!(gf & HDR_FLAG_NARROW);
    const nBlk = body[10], f1 = (body[11] << 8) | body[12], f2 = (body[13] << 8) | body[14];
    if (gf & HDR_FLAG_BEACON) {
      const bseq = (spare << 6) | (gf & 0x3F);
      const beacon = unpackBeacon48((bseq << 8) | nBlk, f1, f2);
      return {gearId: narrow ? "G0" : "G1", narrow, nPayloadBlocks: 0, payloadLen: 0, callsign,
        seqNum: beacon.beaconSeq, version: ver, rv: 0, isBeacon: true, beacon};
    }
    // GearId::from_wire: the 4 bits with the narrow flag -- 8 is N1 narrow, G1H wide; a gear
    // of the other width is no header (before v0.7: taken)
    const wi = gf & 0x0F, gidx = !narrow && wi === 8 ? GEAR_G1H : wi;
    if (GEARS[GEAR_IDS[gidx]].narrow !== narrow) return null;
    return {gearId: GEAR_IDS[gidx], narrow, nPayloadBlocks: nBlk, payloadLen: f1, callsign,
      seqNum: f2, version: ver, rv: (gf >> 4) & 3, isBeacon: false, beacon: null};
  }

  function packPayloadWithCrc32(payload) {
    const out = new Uint8Array(payload.length + 4);
    out.set(payload, 0);
    const c = crc32(payload);
    out[payload.length] = c >>> 24; out[payload.length + 1] = (c >>> 16) & 0xFF;
    out[payload.length + 2] = (c >>> 8) & 0xFF; out[payload.length + 3] = c & 0xFF;
    return out;
  }
  function unpackPayloadWithCrc32(raw, len) {
    if (raw.length < len + 4) return {data: new Uint8Array(0), ok: false};
    const data = raw.slice(0, len);
    const rx = ((raw[len] << 24) | (raw[len + 1] << 16) | (raw[len + 2] << 8) | raw[len + 3]) >>> 0;
    return {data, ok: rx === crc32(data)};
  }

  // ── gears (sim/open_hf_sim/waveforms/uw_sc_fde.py) ─────────────────────
  const GEARS = {
    G0: {id: "G0", label: "Narrow 400Bd pi/2-BPSK R1/3", modulation: "pi2_bpsk", rate: "1/3", narrow: true},
    G1: {id: "G1", label: "Wide 2400Bd pi/2-BPSK R1/3", modulation: "pi2_bpsk", rate: "1/3", narrow: false},
    G1H: {id: "G1H", label: "Wide 2400Bd QPSK R1/3", modulation: "qpsk", rate: "1/3", narrow: false},   // v0.7.0
    G2: {id: "G2", label: "Wide 2400Bd QPSK R1/2", modulation: "qpsk", rate: "1/2", narrow: false},
    G3: {id: "G3", label: "Wide 2400Bd 8-PSK R2/3", modulation: "8psk", rate: "2/3", narrow: false},
    G4: {id: "G4", label: "Wide 2400Bd 16-APSK R3/4", modulation: "16apsk", rate: "3/4", narrow: false},
    G5: {id: "G5", label: "Wide 2400Bd 32-APSK R3/4", modulation: "32apsk", rate: "3/4", narrow: false},
    G6: {id: "G6", label: "Wide 2400Bd 64-APSK R5/6", modulation: "64apsk", rate: "5/6", narrow: false},
    G7: {id: "G7", label: "Wide 2400Bd 128-APSK R5/6", modulation: "128apsk", rate: "5/6", narrow: false},
    N1: {id: "N1", label: "Narrow 400Bd QPSK R1/2", modulation: "qpsk", rate: "1/2", narrow: true},
    N2: {id: "N2", label: "Narrow 400Bd 8-PSK R2/3", modulation: "8psk", rate: "2/3", narrow: true},
    N3: {id: "N3", label: "Narrow 400Bd 16-APSK R3/4", modulation: "16apsk", rate: "3/4", narrow: true},
    // v0.6.1-beta.3 (OHF500 Phase B): the header stays 24/16, the payload blocks are payNData/16
    N0: {id: "N0", label: "Narrow 400Bd QPSK R1/3 (32/16)", modulation: "qpsk", rate: "1/3", narrow: true, payNData: 32},
    N1H: {id: "N1H", label: "Narrow 400Bd QPSK R3/4 (48/16)", modulation: "qpsk", rate: "3/4", narrow: true, payNData: 48},
    N2H: {id: "N2H", label: "Narrow 400Bd 16-APSK R2/3 (40/16)", modulation: "16apsk", rate: "2/3", narrow: true, payNData: 40},
    N4: {id: "N4", label: "Narrow 400Bd 32-APSK R2/3 (48/16)", modulation: "32apsk", rate: "2/3", narrow: true, payNData: 48},
    N5: {id: "N5", label: "Narrow 400Bd 64-APSK R5/6 (48/16)", modulation: "64apsk", rate: "5/6", narrow: true, payNData: 48},
  };
  // (baud, alpha, n_data, n_uw, hdr_blocks, l_pre, l_post) per BenchModem._mode_geom
  const FS_BB = 19200, FS_AUDIO = 48000, CARRIER_HZ = 1500, RRC_SPAN = 24, ZC_ROOT = 5;
  function modeGeom(narrow) {
    const g = narrow ? {baud: 400, alpha: 0.18, nData: 24, nUw: 16, hdrBlocks: 24, lPre: 2, lPost: 3}
                     : {baud: 2400, alpha: 0.15, nData: 96, nUw: 32, hdrBlocks: 6, lPre: 3, lPost: 11};
    g.sps = Math.round(FS_BB / g.baud);
    return g;
  }
  // ohf_phy::payload_geom: a gear's payload blocks (the header always uses modeGeom)
  function payloadGeom(gear) {
    const sp = typeof gear === "string" ? GEARS[gear.trim().toUpperCase()] : gear;
    if (!sp) throw new Error("unknown gear " + gear);
    const g = modeGeom(sp.narrow);
    if (sp.payNData) g.nData = sp.payNData;
    return g;
  }

  // ── Compact Narrow Short-SACK (v0.6.1-beta.3, ohf_phy::framing pack/unpack_short_sack) ──
  // 9-byte body + CRC-24Q: 0xA0|ok<<3|robust<<2|next_rv, session u16, ack_seq u16,
  // sub_count<<4|rec_gear, bitmap, snr (v+30)*2, evm -v*4 (0xFF = none).
  const SHORT_SACK_BYTES = 12, SHORT_SACK_MAGIC_NIBBLE = 0xA0, SHORT_SACK_FAST_BLOCKS = 8, SHORT_SACK_ROBUST_BLOCKS = 12;
  const roundAway = x => (x < 0 ? -Math.round(-x) : Math.round(x));   // Rust f64::round
  // ss: {sessionId, ackSeq, ok, nextRv, subCount, ackBitmap, recGear, snrDb, evmDb, robust}
  function packShortSack(ss) {
    const gidx = GEAR_IDS.indexOf(String(ss.recGear).toUpperCase());
    if (gidx < 0) throw new Error("unsupported gear " + ss.recGear);
    const body = new Uint8Array(9);
    body[0] = SHORT_SACK_MAGIC_NIBBLE | (ss.ok ? 0x08 : 0) | (ss.robust ? 0x04 : 0) | ((ss.nextRv | 0) & 3);
    body[1] = (ss.sessionId >> 8) & 0xFF; body[2] = ss.sessionId & 0xFF;
    body[3] = (ss.ackSeq >> 8) & 0xFF; body[4] = ss.ackSeq & 0xFF;
    body[5] = (((ss.subCount | 0) & 0x0F) << 4) | (gidx === GEAR_G1H ? 1 : gidx & 0x0F);   // G1H, wide only: G1
    body[6] = (ss.ackBitmap | 0) & 0xFF;
    const snr = ss.snrDb == null ? NaN : Number(ss.snrDb), evm = ss.evmDb == null ? NaN : Number(ss.evmDb);
    body[7] = Number.isFinite(snr) ? Math.min(254, Math.max(0, roundAway((snr + 30) * 2))) : 0xFF;
    body[8] = Number.isFinite(evm) && evm <= 0 ? Math.min(254, Math.max(0, roundAway(-evm * 4))) : 0xFF;
    const crc = crc24q(body), out = new Uint8Array(SHORT_SACK_BYTES);
    out.set(body, 0);
    out[9] = (crc >> 16) & 0xFF; out[10] = (crc >> 8) & 0xFF; out[11] = crc & 0xFF;
    return out;
  }
  function unpackShortSack(raw) {
    if (!raw || raw.length !== SHORT_SACK_BYTES) return null;
    const body = raw.subarray(0, 9);
    if (((raw[9] << 16) | (raw[10] << 8) | raw[11]) !== crc24q(body)) return null;
    if ((body[0] & 0xF0) !== SHORT_SACK_MAGIC_NIBBLE) return null;
    const gidx = body[5] & 0x0F;
    if (gidx >= GEAR_IDS.length) return null;
    return {sessionId: (body[1] << 8) | body[2], ackSeq: (body[3] << 8) | body[4], ok: Boolean(body[0] & 0x08),
      nextRv: body[0] & 3, subCount: (body[5] >> 4) & 0x0F, ackBitmap: body[6], recGear: GEAR_IDS[gidx],
      snrDb: body[7] === 0xFF ? null : body[7] * 0.5 - 30, evmDb: body[8] === 0xFF ? null : -(body[8] * 0.25),
      robust: Boolean(body[0] & 0x04)};
  }

  // ── DSP kit ────────────────────────────────────────────────────────────
  function cplx(n) { return {re: new Float64Array(n), im: new Float64Array(n)}; }

  const twCache = new Map();
  // In-place radix-2 FFT (n power of two); inverse divides by n.
  function fftPlan(n) {
    let pl = twCache.get(n);
    if (pl) return pl;
    const rev = new Uint32Array(n);
    let bits = 0; while ((1 << bits) < n) bits++;
    for (let i = 0; i < n; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
    // per-stage contiguous twiddles: stage with half h uses tw[h-1 .. 2h-2]
    const c = new Float64Array(Math.max(1, n)), s = new Float64Array(Math.max(1, n));
    for (let h = 1; h < n; h <<= 1) for (let k = 0; k < h; k++) { c[h - 1 + k] = Math.cos(Math.PI * k / h); s[h - 1 + k] = Math.sin(Math.PI * k / h); }
    pl = {rev, c, s};
    twCache.set(n, pl);
    return pl;
  }
  // In-place radix-2 FFT (n power of two); inverse divides by n.
  function fftPow2(re, im, inverse) {
    const n = re.length;
    if (n < 2) return;
    const {rev, c, s} = fftPlan(n);
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    // len 2 butterflies (twiddle 1)
    for (let i = 0; i < n; i += 2) {
      const ar = re[i], ai = im[i], br = re[i + 1], bi = im[i + 1];
      re[i] = ar + br; im[i] = ai + bi; re[i + 1] = ar - br; im[i + 1] = ai - bi;
    }
    const sg = inverse ? 1 : -1;
    let h = 2;
    // radix-2^2: stages h and 2h fused, one pass over memory for two stages
    for (; (h << 2) <= n; h <<= 2) {
      const len = h << 2, o1 = h - 1, o2 = 2 * h - 1;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < h; k++) {
          const w1r = c[o1 + k], w1i = sg * s[o1 + k], w2r = c[o2 + k], w2i = sg * s[o2 + k];
          // w3 = w2 * W4^(1) : forward (-j), inverse (+j)
          const w3r = -sg * w2i, w3i = sg * w2r;
          const a0 = i + k, a1 = a0 + h, a2 = a1 + h, a3 = a2 + h;
          let tr = re[a1] * w1r - im[a1] * w1i, ti = re[a1] * w1i + im[a1] * w1r;
          const y0r = re[a0] + tr, y0i = im[a0] + ti, y1r = re[a0] - tr, y1i = im[a0] - ti;
          tr = re[a3] * w1r - im[a3] * w1i; ti = re[a3] * w1i + im[a3] * w1r;
          const y2r = re[a2] + tr, y2i = im[a2] + ti, y3r = re[a2] - tr, y3i = im[a2] - ti;
          tr = y2r * w2r - y2i * w2i; ti = y2r * w2i + y2i * w2r;
          re[a0] = y0r + tr; im[a0] = y0i + ti; re[a2] = y0r - tr; im[a2] = y0i - ti;
          tr = y3r * w3r - y3i * w3i; ti = y3r * w3i + y3i * w3r;
          re[a1] = y1r + tr; im[a1] = y1i + ti; re[a3] = y1r - tr; im[a3] = y1i - ti;
        }
      }
    }
    for (; h < n; h <<= 1) {
      const len = h << 1, o = h - 1;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < h; k++) {
          const wr = c[o + k], wi = sg * s[o + k], a = i + k, b = a + h;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
    if (inverse) { const g = 1 / n; for (let i = 0; i < n; i++) { re[i] *= g; im[i] *= g; } }
  }
  // Any length: radix-2 when possible, direct DFT for small n, Bluestein otherwise.
  function fft(x, inverse) {
    const n = x.re.length;
    const re = Float64Array.from(x.re), im = Float64Array.from(x.im);
    if ((n & (n - 1)) === 0) { fftPow2(re, im, inverse); return {re, im}; }
    if (n <= 64) {
      const or = new Float64Array(n), oi = new Float64Array(n), sg = inverse ? 1 : -1;
      for (let k = 0; k < n; k++) {
        let sr = 0, si = 0;
        for (let t = 0; t < n; t++) {
          const a = sg * 2 * Math.PI * ((k * t) % n) / n, c = Math.cos(a), s = Math.sin(a);
          sr += re[t] * c - im[t] * s; si += re[t] * s + im[t] * c;
        }
        or[k] = inverse ? sr / n : sr; oi[k] = inverse ? si / n : si;
      }
      return {re: or, im: oi};
    }
    let m = 1; while (m < 2 * n - 1) m <<= 1;
    const sg = inverse ? 1 : -1;
    const wr = new Float64Array(n), wi = new Float64Array(n);
    for (let k = 0; k < n; k++) { const a = sg * Math.PI * ((k * k) % (2 * n)) / n; wr[k] = Math.cos(a); wi[k] = Math.sin(a); }
    const ar = new Float64Array(m), ai = new Float64Array(m), br = new Float64Array(m), bi = new Float64Array(m);
    for (let k = 0; k < n; k++) {
      ar[k] = re[k] * wr[k] - im[k] * wi[k]; ai[k] = re[k] * wi[k] + im[k] * wr[k];
      br[k] = wr[k]; bi[k] = -wi[k];
      if (k) { br[m - k] = wr[k]; bi[m - k] = -wi[k]; }
    }
    fftPow2(ar, ai, false); fftPow2(br, bi, false);
    for (let k = 0; k < m; k++) { const r = ar[k] * br[k] - ai[k] * bi[k]; ai[k] = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; }
    fftPow2(ar, ai, true);
    const or = new Float64Array(n), oi = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const r = ar[k] * wr[k] - ai[k] * wi[k], i = ar[k] * wi[k] + ai[k] * wr[k];
      or[k] = inverse ? r / n : r; oi[k] = inverse ? i / n : i;
    }
    return {re: or, im: oi};
  }

  const rrcCache = new Map();
  function rrcTaps(sps, alpha, span) {
    const key = sps + ":" + alpha + ":" + span;
    if (rrcCache.has(key)) return rrcCache.get(key);
    const n = span * sps + 1, h = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const t = (k - (n - 1) / 2) / sps;
      if (Math.abs(t) < 1e-12) h[k] = 1 - alpha + 4 * alpha / Math.PI;
      else if (alpha > 0 && Math.abs(Math.abs(t) - 1 / (4 * alpha)) < 1e-12)
        h[k] = (alpha / Math.SQRT2) * ((1 + 2 / Math.PI) * Math.sin(Math.PI / (4 * alpha)) + (1 - 2 / Math.PI) * Math.cos(Math.PI / (4 * alpha)));
      else {
        const num = Math.sin(Math.PI * t * (1 - alpha)) + 4 * alpha * t * Math.cos(Math.PI * t * (1 + alpha));
        const den = Math.PI * t * (1 - (4 * alpha * t) * (4 * alpha * t));
        h[k] = num / den;
      }
    }
    let e = 0; for (let k = 0; k < n; k++) e += h[k] * h[k];
    const s = Math.sqrt(e); for (let k = 0; k < n; k++) h[k] /= s;
    rrcCache.set(key, h);
    return h;
  }

  // Upsample by sps, scale sqrt(sps), full convolution with unit-energy RRC.
  function rrcUpsample(sym, sps, alpha, span) {
    const h = rrcTaps(sps, alpha, span), nh = h.length, ns = sym.re.length;
    const nOut = ns * sps + nh - 1, out = cplx(nOut), g = Math.sqrt(sps);
    for (let s = 0; s < ns; s++) {
      const r = sym.re[s] * g, i = sym.im[s] * g, o = s * sps;
      if (r === 0 && i === 0) continue;
      for (let k = 0; k < nh; k++) { out.re[o + k] += r * h[k]; out.im[o + k] += i * h[k]; }
    }
    return out;
  }

  function besselI0(x) {
    let sum = 1, term = 1;
    const q = x * x / 4;
    for (let k = 1; k < 200; k++) { term *= q / (k * k); sum += term; if (term < sum * 1e-17) break; }
    return sum;
  }
  function sinc(x) { if (x === 0) return 1; const a = Math.PI * x; return Math.sin(a) / a; }
  function kaiserLpf(cut, nTaps, beta) {
    const h = new Float64Array(nTaps), i0b = besselI0(beta);
    let s = 0;
    for (let k = 0; k < nTaps; k++) {
      const n = k - (nTaps - 1) / 2;
      const r = 2 * k / (nTaps - 1) - 1;
      const w = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0b;
      h[k] = 2 * cut * sinc(2 * cut * n) * w; s += h[k];
    }
    for (let k = 0; k < nTaps; k++) h[k] /= s;
    return h;
  }

  // Polyphase rational resampler (zero-insert up, Kaiser LPF, decimate),
  // 'same' alignment like audio_io.resample_exact_rational. Complex in/out.
  function resampleRational(x, up, down) {
    const n = x.re.length;
    if (up === down) return {re: Float64Array.from(x.re), im: Float64Array.from(x.im)};
    const nt = 24 * Math.max(up, down) + 1, h = kaiserLpf(0.45 / Math.max(up, down), nt, 8);
    const half = (nt - 1) >> 1, nUp = n * up, nOut = Math.ceil(nUp / down), out = cplx(nOut);
    for (let o = 0; o < nOut; o++) {
      const m = o * down + half;        // index into the full convolution
      let sr = 0, si = 0;
      // y_full[m] = sum_k h[k] * yup[m-k]; yup nonzero only at multiples of up
      let k0 = m % up; // smallest k with (m-k) % up == 0
      for (let k = k0; k < nt; k += up) {
        const j = (m - k) / up;
        if (j < 0) break;
        if (j >= n) continue;
        sr += h[k] * x.re[j]; si += h[k] * x.im[j];
      }
      out.re[o] = sr * up; out.im[o] = si * up;
    }
    return out;
  }

  // Complex baseband at 19.2 kHz -> real 48 kHz USB-DATA audio at carrierHz,
  // peak-normalized to peakDbfs (audio_io.baseband_to_usb_audio).
  function basebandToAudio48k(bb, carrierHz, peakDbfs) {
    const x = resampleRational(bb, 5, 2), n = x.re.length, out = new Float32Array(n);
    const w = 2 * Math.PI * (carrierHz == null ? CARRIER_HZ : carrierHz) / FS_AUDIO;
    let peak = 0;
    const tmp = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const v = x.re[i] * Math.cos(w * i) - x.im[i] * Math.sin(w * i);
      tmp[i] = v; const a = Math.abs(v); if (a > peak) peak = a;
    }
    const g = peak > 1e-12 ? Math.pow(10, (peakDbfs == null ? -1.5 : peakDbfs) / 20) / peak : 1;
    for (let i = 0; i < n; i++) out[i] = tmp[i] * g;
    return out;
  }

  return {
    Z, N_CW, IR_EXT_BITS, INTERLEAVER_TAG_HEADER, HEADER_BYTES, PROTOCOL_VERSION, GEAR_IDS, GEARS, BEACON_CAPS,
    FS_BB, FS_AUDIO, CARRIER_HZ, RRC_SPAN, ZC_ROOT,
    interleaver, fillerBits, preambleSymbols, zadoffChu, modeGeom, payloadGeom,
    SHORT_SACK_BYTES, SHORT_SACK_FAST_BLOCKS, SHORT_SACK_ROBUST_BLOCKS, packShortSack, unpackShortSack,
    getLdpc, getHarq, HarqSoftEntry, rateLabel,
    getConstellation, mapBits, demapLlr, softSymbols,
    crc16ccitt, crc24q, crc32,
    bytesToBits, bitsToBytes, concatBytes, toHex, fromHex,
    packGrid, unpackGrid, packBeacon48, unpackBeacon48, packHdrCallsign, unpackHdrCallsign,
    packHeader, unpackHeader, packPayloadWithCrc32, unpackPayloadWithCrc32,
    cplx, fft, fftPow2, rrcTaps, rrcUpsample, kaiserLpf, besselI0, sinc, resampleRational, basebandToAudio48k,
  };
}));
