// OHF receiver: blind UW-SC-FDE demodulator + streaming burst detector of
// open-hf-2800 (NT7S, MIT), ported from upstream commit 5ae4fb7, receiver fixes from v0.5.2-beta.3 and v0.5.4-beta.1,
// v0.6's BUSY exclusion of the OHFD sub-band, and v0.6.1-beta.3's (50a75f4) receiver: the split-geometry
// narrow gears N0..N5, the Compact Narrow Short-SACK, Re()-based coherence after CFO removal, the TV-MMSE
// boxcar gate at 0.996, the wide 25-tap preamble CIR fallback (PRE25) and its CW-notch transfer function
// (native/crates/ohf-phy/src/{modem,equalizer,hum}.rs and ohf-rig/src/detector.rs, Rust as the reference):
// bench/open_hf_bench/{sync,modem,audio_io}.py (acquisition, UW channel
// estimation, TV-MMSE / FFT Turbo-FDE, hum canceller, channel metrics),
// sim/open_hf_sim/blanker.py, modem/open_hf_l2/phy_bridge.py (HARQ-aware
// decode with header Chase combining) and modem/open_hf_l2/rig_io.py
// (StreamingBurstDetector, MultiSlotBurstDetector, ChannelBusyDetector).
// Pure computation; ohf-modem.js drives it from a Worker.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-core.js"));
  else root.OhfDemod = factory(root.OhfCore);
}(typeof globalThis === "object" ? globalThis : this, function (C) {
  "use strict";

  const FS = C.FS_BB, TWO_PI = 2 * Math.PI;
  const cplx = C.cplx;

  // ── small helpers ──────────────────────────────────────────────────────
  function median(arr) {
    const a = Array.from(arr).sort((x, y) => x - y), n = a.length;
    if (!n) return 0;
    return n & 1 ? a[n >> 1] : 0.5 * (a[n / 2 - 1] + a[n / 2]);
  }
  function clip(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function parabolic(ym1, y0, yp1) {
    const d = ym1 - 2 * y0 + yp1;
    if (Math.abs(d) < 1e-18) return 0;
    return clip(0.5 * (ym1 - yp1) / d, -0.5, 0.5);
  }
  function nextPow2(n) { let m = 1; while (m < n) m <<= 1; return m; }
  function rotate(x, f, fs) {
    // x * exp(-j 2 pi f t), t = i / fs  (new array)
    const n = x.re.length, out = cplx(n), w = -TWO_PI * f / (fs || FS);
    for (let i = 0; i < n; i++) {
      const c = Math.cos(w * i), s = Math.sin(w * i);
      out.re[i] = x.re[i] * c - x.im[i] * s; out.im[i] = x.re[i] * s + x.im[i] * c;
    }
    return out;
  }
  function slice(x, a, b) { return {re: x.re.slice(a, b), im: x.im.slice(a, b)}; }

  // FFT linear convolution of complex x with real h, 'same' centered.
  function convSameReal(x, h, scale) {
    const nx = x.re.length, nh = h.length, outLen = nx + nh - 1, n = nextPow2(outLen);
    const a = cplx(n), b = cplx(n);
    a.re.set(x.re); a.im.set(x.im); b.re.set(h);
    C.fftPow2(a.re, a.im, false); C.fftPow2(b.re, b.im, false);
    for (let k = 0; k < n; k++) { const r = a.re[k] * b.re[k] - a.im[k] * b.im[k]; a.im[k] = a.re[k] * b.im[k] + a.im[k] * b.re[k]; a.re[k] = r; }
    C.fftPow2(a.re, a.im, true);
    const half = (nh - 1) >> 1, out = cplx(nx), s = scale == null ? 1 : scale;
    for (let i = 0; i < nx; i++) { out.re[i] = a.re[half + i] * s; out.im[i] = a.im[half + i] * s; }
    return out;
  }

  // Matched filter at 19.2 kHz ('same', / sqrt(sps)) evaluated lazily per
  // sample index with a cache: the receiver only ever reads it at a few
  // points per symbol, which matters for the 1153-tap narrow filter.
  function LazyMF(bb, sps, alpha) {
    this.bb = bb; this.h = C.rrcTaps(sps, alpha, C.RRC_SPAN); this.half = (this.h.length - 1) >> 1;
    this.g = 1 / Math.sqrt(sps); this.n = bb.re.length;
    this.re = new Float64Array(this.n); this.im = new Float64Array(this.n); this.ok = new Uint8Array(this.n);
  }
  LazyMF.prototype.at = function (i) {
    if (i < 0) i = 0; else if (i >= this.n) i = this.n - 1;
    if (!this.ok[i]) {
      // mf[i] = sum_k h[k] x[i + half - k]
      const h = this.h, nh = h.length, x = this.bb, c = i + this.half;
      const k0 = Math.max(0, c - (this.n - 1)), k1 = Math.min(nh - 1, c);
      let sr = 0, si = 0;
      for (let k = k0; k <= k1; k++) { const j = c - k; sr += h[k] * x.re[j]; si += h[k] * x.im[j]; }
      this.re[i] = sr * this.g; this.im[i] = si * this.g; this.ok[i] = 1;
    }
    return i;
  };
  // conj(uw) . mf[idx0 + j*step]
  LazyMF.prototype.vdotUw = function (uw, idx0, step) {
    let sr = 0, si = 0;
    for (let j = 0; j < uw.re.length; j++) {
      const i = this.at(idx0 + j * step);
      const ur = uw.re[j], ui = uw.im[j], yr = this.re[i], yi = this.im[i];
      sr += ur * yr + ui * yi; si += ur * yi - ui * yr;
    }
    return [sr, si];
  };

  function sampleSymbols(mf, start, nSym, sps) {
    const out = cplx(nSym);
    for (let s = 0; s < nSym; s++) {
      const t = start + s * sps, k0 = Math.floor(t), f = t - k0, f2 = f * f, f3 = f2 * f;
      const i0 = mf.at(k0 - 1), i1 = mf.at(k0), i2 = mf.at(k0 + 1), i3 = mf.at(k0 + 2);
      for (const part of ["re", "im"]) {
        const a = mf[part], p0 = a[i0], p1 = a[i1], p2 = a[i2], p3 = a[i3];
        out[part][s] = 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
      }
    }
    return out;
  }

  // ── complex dense linear algebra (row-major {re, im, r, c}) ────────────
  function cm(r, c) { return {re: new Float64Array(r * c), im: new Float64Array(r * c), r, c}; }
  // Solve A X = B (A n x n, B n x m) by Gaussian elimination, partial pivoting.
  function csolve(A, B) {
    const n = A.r, m = B.c;
    const ar = Float64Array.from(A.re), ai = Float64Array.from(A.im);
    const br = Float64Array.from(B.re), bi = Float64Array.from(B.im);
    for (let k = 0; k < n; k++) {
      let p = k, best = -1;
      for (let i = k; i < n; i++) { const v = ar[i * n + k] * ar[i * n + k] + ai[i * n + k] * ai[i * n + k]; if (v > best) { best = v; p = i; } }
      if (p !== k) {
        for (let j = 0; j < n; j++) { let t = ar[k * n + j]; ar[k * n + j] = ar[p * n + j]; ar[p * n + j] = t; t = ai[k * n + j]; ai[k * n + j] = ai[p * n + j]; ai[p * n + j] = t; }
        for (let j = 0; j < m; j++) { let t = br[k * m + j]; br[k * m + j] = br[p * m + j]; br[p * m + j] = t; t = bi[k * m + j]; bi[k * m + j] = bi[p * m + j]; bi[p * m + j] = t; }
      }
      const pr = ar[k * n + k], pi = ai[k * n + k], d = pr * pr + pi * pi || 1e-300;
      const ir = pr / d, ii = -pi / d;
      for (let i = k + 1; i < n; i++) {
        const xr = ar[i * n + k], xi = ai[i * n + k];
        if (xr === 0 && xi === 0) continue;
        const fr = xr * ir - xi * ii, fi = xr * ii + xi * ir;
        for (let j = k; j < n; j++) {
          const yr = ar[k * n + j], yi = ai[k * n + j];
          ar[i * n + j] -= fr * yr - fi * yi; ai[i * n + j] -= fr * yi + fi * yr;
        }
        for (let j = 0; j < m; j++) {
          const yr = br[k * m + j], yi = bi[k * m + j];
          br[i * m + j] -= fr * yr - fi * yi; bi[i * m + j] -= fr * yi + fi * yr;
        }
      }
    }
    const X = cm(n, m);
    for (let j = 0; j < m; j++) {
      for (let i = n - 1; i >= 0; i--) {
        let sr = br[i * m + j], si = bi[i * m + j];
        for (let k = i + 1; k < n; k++) {
          const ar_ = ar[i * n + k], ai_ = ai[i * n + k], xr = X.re[k * m + j], xi = X.im[k * m + j];
          sr -= ar_ * xr - ai_ * xi; si -= ar_ * xi + ai_ * xr;
        }
        const pr = ar[i * n + i], pi = ai[i * n + i], d = pr * pr + pi * pi || 1e-300;
        X.re[i * m + j] = (sr * pr + si * pi) / d; X.im[i * m + j] = (si * pr - sr * pi) / d;
      }
    }
    return X;
  }
  function cident(n, s) { const I = cm(n, n); for (let i = 0; i < n; i++) I.re[i * n + i] = s; return I; }
  // A^H A + reg I
  function gram(A, reg) {
    const {r, c} = A, G = cm(c, c);
    for (let i = 0; i < c; i++) for (let j = i; j < c; j++) {
      let sr = 0, si = 0;
      for (let k = 0; k < r; k++) {
        const ar = A.re[k * c + i], ai = -A.im[k * c + i], br = A.re[k * c + j], bi = A.im[k * c + j];
        sr += ar * br - ai * bi; si += ar * bi + ai * br;
      }
      G.re[i * c + j] = sr; G.im[i * c + j] = si; G.re[j * c + i] = sr; G.im[j * c + i] = -si;
    }
    for (let i = 0; i < c; i++) G.re[i * c + i] += reg;
    return G;
  }
  function herm(A) { const {r, c} = A, H = cm(c, r); for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) { H.re[j * r + i] = A.re[i * c + j]; H.im[j * r + i] = -A.im[i * c + j]; } return H; }
  // A (r x c) times vector x (c) -> r
  function mulVec(A, xr, xi) {
    const {r, c} = A, or = new Float64Array(r), oi = new Float64Array(r);
    for (let i = 0; i < r; i++) {
      let sr = 0, si = 0;
      for (let k = 0; k < c; k++) { const ar = A.re[i * c + k], ai = A.im[i * c + k]; sr += ar * xr[k] - ai * xi[k]; si += ar * xi[k] + ai * xr[k]; }
      or[i] = sr; oi[i] = si;
    }
    return {re: or, im: oi};
  }

  // ── UW channel model (uw_sc_fde._uw_toeplitz_matrix) ───────────────────
  const uwCache = new Map();
  function uwModel(nUw, lPre, lPost) {
    const key = nUw + ":" + lPre + ":" + lPost;
    if (uwCache.has(key)) return uwCache.get(key);
    const u = C.zadoffChu(nUw, C.ZC_ROOT), nStart = lPost, nObs = nUw - lPre - lPost, nTaps = lPre + lPost + 1;
    const U = cm(nObs, nTaps);
    for (let row = 0; row < nObs; row++) for (let col = 0; col < nTaps; col++) {
      const lag = col - lPre, src = nStart + row - lag;
      U.re[row * nTaps + col] = u.re[src]; U.im[row * nTaps + col] = u.im[src];
    }
    const Uh = herm(U);
    const m = {U, Uh, nStart, nObs, nTaps, uw: u, pinvCache: new Map()};
    m.pinv = reg => {
      const k = reg.toPrecision(12);
      if (!m.pinvCache.has(k)) m.pinvCache.set(k, csolve(gram(U, reg), Uh));
      return m.pinvCache.get(k);
    };
    uwCache.set(key, m);
    return m;
  }
  function uwObs(rx, k, nBlock, m) {
    const off = k * nBlock + m.nStart;
    return {re: rx.re.subarray(off, off + m.nObs), im: rx.im.subarray(off, off + m.nObs)};
  }
  function residPower(m, y, h) {
    const yh = mulVec(m.U, h.re, h.im);
    let e = 0; for (let i = 0; i < m.nObs; i++) { const dr = y.re[i] - yh.re[i], di = y.im[i] - yh.im[i]; e += dr * dr + di * di; }
    return e;
  }
  function coherence(hs) {
    let nr = 0, ni = 0, den = 0;
    for (let k = 0; k + 1 < hs.length; k++) {
      const a = hs[k], b = hs[k + 1];
      for (let t = 0; t < a.re.length; t++) {
        nr += a.re[t] * b.re[t] + a.im[t] * b.im[t]; ni += a.re[t] * b.im[t] - a.im[t] * b.re[t];
        den += Math.hypot(a.re[t], a.im[t]) * Math.hypot(b.re[t], b.im[t]);
      }
    }
    // v0.6.1-beta.3: after CFO removal Re(sum)^+, not |sum|: a residual per-block rotation
    // (a mid-burst CFO step, TCXO drift) lowers it by cos(dphi) instead of reading ~1.0
    return Math.max(0, nr) / Math.max(den, 1e-12);
  }

  // _estimate_uw_cirs
  function estimateUwCirs(rx, nBlocks, nData, nUw, lPre, lPost) {
    const nBlock = nData + nUw, m = uwModel(nUw, lPre, lPost);
    const pls = m.pinv(1e-4), resid = [], sigp = [], pdp = new Float64Array(m.nTaps);
    for (let k = 0; k <= nBlocks; k++) {
      const y = uwObs(rx, k, nBlock, m), h = mulVec(pls, y.re, y.im);
      resid.push(residPower(m, y, h) / Math.max(m.nObs - m.nTaps, 1));
      let s = 0;
      for (let t = 0; t < m.nTaps; t++) { const p = h.re[t] * h.re[t] + h.im[t] * h.im[t]; s += p; pdp[t] += p; }
      sigp.push(s);
    }
    for (let t = 0; t < m.nTaps; t++) pdp[t] *= 1 / (nBlocks + 1);
    const sigRaw = Math.max(median(sigp), 1e-18);
    const noise = Math.max(median(resid), sigRaw * 1e-6, 1e-18);
    let snrDb, pl;
    if (nData <= 48) {
      // v0.5.3 (57656a8), 48 since v0.6.1-beta.3's 48/16 payload blocks: narrow (16-symbol UW, 6 taps, 11 observations, 5 dof) - the LS
      // noise-projection bias taken out of the SNR and of an Empirical-Bayes per-tap prior,
      // so empty taps bring no noise into the TV-MMSE and real multipath taps stay intact
      const gain = new Float64Array(m.nTaps);
      let gainSum = 0;
      for (let t = 0; t < m.nTaps; t++) {
        let g = 0;
        for (let i = 0; i < m.nObs; i++) { const r = pls.re[t * m.nObs + i], q = pls.im[t * m.nObs + i]; g += r * r + q * q; }
        gain[t] = g; gainSum += g;
      }
      const sig = Math.max(Math.max(sigRaw - noise * gainSum, 0.05 * sigRaw), 1e-18);
      const floor = Math.max(sig * 1e-3, 1e-18), mainFloor = Math.max(sig / m.nTaps, 1e-18);
      const G = gram(m.U, 0);
      for (let t = 0; t < m.nTaps; t++) {
        let prior = Math.max(pdp[t] - noise * gain[t], floor);
        if (t === lPre) prior = Math.max(prior, mainFloor);
        G.re[t * m.nTaps + t] += clip(noise / prior, 1e-6, 1e3);
      }
      pl = csolve(G, m.Uh);
      snrDb = 10 * Math.log10(sig / noise);
    } else {
      // wide: one prior for every tap (an IF filter's edge ringing stays visible)
      const reg = clip(noise / Math.max(sigRaw / m.nTaps, 1e-18), 1e-6, 4.0);
      pl = m.pinv(reg);
      snrDb = 10 * Math.log10(sigRaw / noise);
    }
    const hUws = [];
    for (let k = 0; k <= nBlocks; k++) { const y = uwObs(rx, k, nBlock, m); hUws.push(mulVec(pl, y.re, y.im)); }
    const coh = nBlocks >= 2 ? coherence(hUws) : 0;
    const Hb = [];
    for (let k = 0; k < nBlocks; k++) {
      const hm = {re: new Float64Array(m.nTaps), im: new Float64Array(m.nTaps)};
      if (coh > 0.96) {
        const lo = Math.max(0, k - 2), hi = Math.min(nBlocks + 1, k + 4);
        for (let j = lo; j < hi; j++) for (let t = 0; t < m.nTaps; t++) { hm.re[t] += hUws[j].re[t] / (hi - lo); hm.im[t] += hUws[j].im[t] / (hi - lo); }
      } else {
        for (let t = 0; t < m.nTaps; t++) { hm.re[t] = 0.5 * (hUws[k].re[t] + hUws[k + 1].re[t]); hm.im[t] = 0.5 * (hUws[k].im[t] + hUws[k + 1].im[t]); }
      }
      const circ = cplx(nBlock);
      for (let t = 0; t < m.nTaps; t++) { const lag = t - lPre, idx = ((lag % nBlock) + nBlock) % nBlock; circ.re[idx] = hm.re[t]; circ.im[idx] = hm.im[t]; }
      Hb.push(C.fft(circ, false));
    }
    return {hUws, Hb, noise, snrDb, coh, m};
  }

  // _build_tv_mmse_blocks
  function buildTvBlocks(rx, est, nBlocks, nData, nUw, lPre, lPost) {
    const {hUws, coh, snrDb, m} = est, nBlock = nData + nUw, nTaps = m.nTaps, uw = m.uw;
    const uwCenter = m.nStart + 0.5 * (m.nObs - 1), yLo = nUw - lPre, yHi = nUw + nData + lPost, nY = yHi - yLo;
    const out = [];
    for (let k = 0; k < nBlocks; k++) {
      const hr = new Float64Array(nY * nTaps), hi_ = new Float64Array(nY * nTaps);
      const mean = (coh > 0.996 && nBlocks >= 4);   // v0.6.1-beta.3: 0.985 -> 0.996
      let avg = null;
      if (mean) {
        const lo = Math.max(0, k - 2), hi = Math.min(nBlocks + 1, k + 4);
        avg = {re: new Float64Array(nTaps), im: new Float64Array(nTaps)};
        for (let j = lo; j < hi; j++) for (let t = 0; t < nTaps; t++) { avg.re[t] += hUws[j].re[t] / (hi - lo); avg.im[t] += hUws[j].im[t] / (hi - lo); }
      }
      const p0 = hUws[Math.max(0, k - 1)], p1 = hUws[k], p2 = hUws[k + 1], p3 = hUws[Math.min(nBlocks, k + 2)];
      for (let row = 0; row < nY; row++) {
        const t = (yLo + row - uwCenter) / nBlock, t2 = t * t, t3 = t2 * t;
        for (let q = 0; q < nTaps; q++) {
          let vr, vi;
          if (mean) { vr = avg.re[q]; vi = avg.im[q]; }
          else if (nBlocks >= 3 && snrDb >= 10) {
            const f = (a0, a1, a2, a3) => 0.5 * (2 * a1 + (-a0 + a2) * t + (2 * a0 - 5 * a1 + 4 * a2 - a3) * t2 + (-a0 + 3 * a1 - 3 * a2 + a3) * t3);
            vr = f(p0.re[q], p1.re[q], p2.re[q], p3.re[q]); vi = f(p0.im[q], p1.im[q], p2.im[q], p3.im[q]);
          } else { vr = (1 - t) * p1.re[q] + t * p2.re[q]; vi = (1 - t) * p1.im[q] + t * p2.im[q]; }
          hr[row * nTaps + q] = vr; hi_[row * nTaps + q] = vi;
        }
      }
      const H = cm(nY, nData), yc = cplx(nY), base = k * nBlock;
      for (let row = 0; row < nY; row++) {
        const r = yLo + row;
        let ur = 0, ui = 0;
        for (let q = 0; q < nTaps; q++) {
          const lag = q - lPre, src = r - lag, vr = hr[row * nTaps + q], vi = hi_[row * nTaps + q];
          if (src >= 0 && src < nUw) { ur += vr * uw.re[src] - vi * uw.im[src]; ui += vr * uw.im[src] + vi * uw.re[src]; }
          else if (src >= nUw && src < nUw + nData) { H.re[row * nData + src - nUw] += vr; H.im[row * nData + src - nUw] += vi; }
          else if (src >= nUw + nData && src < nUw + nData + nUw) {
            const s2 = src - nUw - nData; ur += vr * uw.re[s2] - vi * uw.im[s2]; ui += vr * uw.im[s2] + vi * uw.re[s2];
          }
        }
        yc.re[row] = rx.re[base + r] - ur; yc.im[row] = rx.im[base + r] - ui;
      }
      out.push({H, yc});
    }
    return out;
  }

  // TV-MMSE pass 0 for one block -> {x, v}
  function tvPass0(blk, noise, nData) {
    const {H, yc} = blk, A = gram(H, noise), Hh = herm(H);
    const rhs = mulVec(Hh, yc.re, yc.im);
    const B = cm(nData, nData + 1);
    for (let i = 0; i < nData; i++) { B.re[i * (nData + 1) + i] = 1; B.re[i * (nData + 1) + nData] = rhs.re[i]; B.im[i * (nData + 1) + nData] = rhs.im[i]; }
    const X = csolve(A, B);   // [A^-1 | A^-1 rhs]
    const xr = new Float64Array(nData), xi = new Float64Array(nData), v = new Float64Array(nData);
    for (let i = 0; i < nData; i++) {
      const d = Math.max(X.re[i * (nData + 1) + i], 1e-12), bias = clip(1 - noise * d, 1e-6, 1 - 1e-9);
      xr[i] = X.re[i * (nData + 1) + nData] / bias; xi[i] = X.im[i * (nData + 1) + nData] / bias;
      v[i] = Math.max((1 - bias) / bias, 1e-6);
    }
    return {xr, xi, v};
  }
  // Wang-Poor soft-IC TV-MMSE pass for one block
  function tvPassIc(blk, noise, nData, sm, sv) {
    const {H, yc} = blk, nY = H.r;
    const v = new Float64Array(nData); for (let i = 0; i < nData; i++) v[i] = Math.max(sv[i], 1e-5);
    const hs = mulVec(H, sm.re, sm.im);
    const Cy = cm(nY, nY);
    for (let a = 0; a < nY; a++) for (let b = a; b < nY; b++) {
      let sr = 0, si = 0;
      for (let k = 0; k < nData; k++) {
        const ar = H.re[a * nData + k], ai = H.im[a * nData + k], br = H.re[b * nData + k], bi = -H.im[b * nData + k];
        sr += v[k] * (ar * br - ai * bi); si += v[k] * (ar * bi + ai * br);
      }
      Cy.re[a * nY + b] = sr; Cy.im[a * nY + b] = si; Cy.re[b * nY + a] = sr; Cy.im[b * nY + a] = -si;
    }
    for (let a = 0; a < nY; a++) Cy.re[a * nY + a] += noise;
    const B = cm(nY, nData + 1);
    for (let a = 0; a < nY; a++) {
      for (let k = 0; k < nData; k++) { B.re[a * (nData + 1) + k] = H.re[a * nData + k]; B.im[a * (nData + 1) + k] = H.im[a * nData + k]; }
      B.re[a * (nData + 1) + nData] = yc.re[a] - hs.re[a]; B.im[a * (nData + 1) + nData] = yc.im[a] - hs.im[a];
    }
    const X = csolve(Cy, B);
    const xr = new Float64Array(nData), xi = new Float64Array(nData), ov = new Float64Array(nData);
    for (let k = 0; k < nData; k++) {
      let beta = 0, nr = 0, ni = 0;
      for (let a = 0; a < nY; a++) {
        const hr = H.re[a * nData + k], hi = -H.im[a * nData + k];
        const cr = X.re[a * (nData + 1) + k], ci = X.im[a * (nData + 1) + k];
        beta += hr * cr - hi * ci;
        const rr = X.re[a * (nData + 1) + nData], ri = X.im[a * (nData + 1) + nData];
        nr += hr * rr - hi * ri; ni += hr * ri + hi * rr;
      }
      beta = Math.max(beta, 1e-6);
      xr[k] = sm.re[k] + nr / beta; xi[k] = sm.im[k] + ni / beta;
      ov[k] = Math.max(1 / beta - v[k], 1e-5);
    }
    return {xr, xi, v: ov};
  }

  // FFT-FDE pass over all blocks; soft = null for pass 0
  function fdePass(rx, est, nBlocks, nData, nUw, soft) {
    const nBlock = nData + nUw, {Hb, noise} = est;
    const eq = cplx(nBlocks * nData), ev = new Float64Array(nBlocks * nData);
    for (let k = 0; k < nBlocks; k++) {
      const Y = C.fft(slice(rx, nUw + k * nBlock, nUw + (k + 1) * nBlock), false), H = Hb[k];
      const X = cplx(nBlock);
      let alpha = 0, vbar = 1;
      if (soft) {
        let s = 0; for (let i = 0; i < nBlock; i++) s += soft.v[k * nBlock + i]; vbar = Math.max(s / nBlock, 1e-4);
      }
      const W = cplx(nBlock);
      for (let i = 0; i < nBlock; i++) {
        const a2 = H.re[i] * H.re[i] + H.im[i] * H.im[i], d = (soft ? vbar * a2 : a2) + noise;
        W.re[i] = H.re[i] / d; W.im[i] = -H.im[i] / d;
        alpha += W.re[i] * H.re[i] - W.im[i] * H.im[i];
      }
      alpha = Math.max(alpha / nBlock, 1e-6);
      let R = Y;
      if (soft) {
        const S = C.fft(slice(soft.m, k * nBlock, (k + 1) * nBlock), false);
        R = cplx(nBlock);
        for (let i = 0; i < nBlock; i++) {
          R.re[i] = Y.re[i] - (H.re[i] * S.re[i] - H.im[i] * S.im[i]);
          R.im[i] = Y.im[i] - (H.re[i] * S.im[i] + H.im[i] * S.re[i]);
        }
      }
      for (let i = 0; i < nBlock; i++) { X.re[i] = W.re[i] * R.re[i] - W.im[i] * R.im[i]; X.im[i] = W.re[i] * R.im[i] + W.im[i] * R.re[i]; }
      const x = C.fft(X, true);
      const pv = soft ? Math.max(1 / alpha - vbar, 1e-5) : Math.max((1 - alpha) / alpha, 1e-6);
      for (let i = 0; i < nData; i++) {
        let r = x.re[i] / alpha, im = x.im[i] / alpha;
        if (soft) { r += soft.m.re[k * nBlock + i]; im += soft.m.im[k * nBlock + i]; }
        eq.re[k * nData + i] = r; eq.im[k * nData + i] = im; ev[k * nData + i] = pv;
      }
    }
    return {eq, ev};
  }

  function evmDb(eq, cst) {
    const n = eq.re.length;
    if (!n) return 0;
    let e = 0;
    for (let s = 0; s < n; s++) {
      let yr = eq.re[s], yi = eq.im[s];
      if (cst.pi2Rotate && (s & 1)) { const t = yr; yr = yi; yi = -t; }
      let best = Infinity;
      for (let k = 0; k < cst.order; k++) { const dr = yr - cst.re[k], di = yi - cst.im[k], d = dr * dr + di * di; if (d < best) best = d; }
      e += best;
    }
    return 10 * Math.log10(Math.max(e / n, 1e-12));
  }

  // equalize_blocks_to_llrs (1 pass); cir = a precomputed estimate (equalize_blocks_to_llrs_with_cir)
  function equalizeToLlrs(rx, nBlocks, nData, nUw, lPre, lPost, constName, llrClip, cir) {
    const cst = C.getConstellation(constName);
    const est = cir || estimateUwCirs(rx, nBlocks, nData, nUw, lPre, lPost);
    const useTv = nData <= 48 || (est.coh <= 0.96 && est.snrDb >= 6);
    let eq, ev;
    if (useTv) {
      const blks = buildTvBlocks(rx, est, nBlocks, nData, nUw, lPre, lPost);
      eq = cplx(nBlocks * nData); ev = new Float64Array(nBlocks * nData);
      blks.forEach((b, k) => { const r = tvPass0(b, est.noise, nData); eq.re.set(r.xr, k * nData); eq.im.set(r.xi, k * nData); ev.set(r.v, k * nData); });
    } else ({eq, ev} = fdePass(rx, est, nBlocks, nData, nUw, null));
    const llrs = C.demapLlr(eq, ev, cst, 0, llrClip);
    return {llrs, eq, noise: est.noise, snrDb: est.snrDb, evmDb: evmDb(eq, cst), Hb: est.Hb,
      hProfileDb: summarizeHProfileDb(est.Hb, nBlocks, nData + nUw)};
  }

  // _equalize_and_decode_blocks: Turbo TV-MMSE / FDE + QC-LDPC
  function equalizeAndDecode(rx, nBlocks, nData, nUw, lPre, lPost, constName, codeRate, nCw, tag, turboPasses, llrClip, maxIter, cir) {
    const nBlock = nData + nUw, cst = C.getConstellation(constName), ldpc = C.getLdpc(codeRate);
    const est = cir || estimateUwCirs(rx, nBlocks, nData, nUw, lPre, lPost);
    const total = nCw * ldpc.nBits, {perm, inv} = C.interleaver(total, tag);
    const slotBits = nBlocks * nData * cst.bitsPerSymbol, m = cst.bitsPerSymbol;
    const useTv = nData <= 48 || (est.coh <= 0.96 && est.snrDb >= 6);
    const iters = Math.max(25, maxIter || 15);
    let eq = cplx(nBlocks * nData), ev = new Float64Array(nBlocks * nData), info = [], conv = [];
    const blks = useTv ? buildTvBlocks(rx, est, nBlocks, nData, nUw, lPre, lPost) : null;
    let softTv = null, softF = null;
    const passes = Math.max(1, turboPasses);
    for (let p = 0; p < passes; p++) {
      if (useTv) {
        blks.forEach((b, k) => {
          const r = p === 0 ? tvPass0(b, est.noise, nData)
            : tvPassIc(b, est.noise, nData, {re: softTv.m.re.subarray(k * nData, (k + 1) * nData), im: softTv.m.im.subarray(k * nData, (k + 1) * nData)}, softTv.v.subarray(k * nData, (k + 1) * nData));
          eq.re.set(r.xr, k * nData); eq.im.set(r.xi, k * nData); ev.set(r.v, k * nData);
        });
      } else ({eq, ev} = fdePass(rx, est, nBlocks, nData, nUw, p === 0 ? null : softF));
      const llrAll = C.demapLlr(eq, ev, cst, 0, llrClip);
      info = []; conv = [];
      const ext = new Float64Array(total);
      for (let c = 0; c < nCw; c++) {
        const l = new Float64Array(ldpc.nBits);
        for (let i = 0; i < ldpc.nBits; i++) l[i] = llrAll[inv[c * ldpc.nBits + i]];
        const r = ldpc.decode(l, iters, 0.75, llrClip);
        info.push(r.info); conv.push(r.converged); ext.set(r.ext, c * ldpc.nBits);
      }
      if (conv.every(Boolean) || p === passes - 1) break;
      const extFull = new Float64Array(slotBits);
      for (let i = 0; i < total; i++) extFull[i] = 0.85 * ext[perm[i]];
      const ss = C.softSymbols(extFull, cst, 0);
      if (useTv) softTv = {m: ss.mean, v: ss.var};
      else {
        const sm = cplx(nBlocks * nBlock), sv = new Float64Array(nBlocks * nBlock), uw = C.zadoffChu(nUw, C.ZC_ROOT);
        for (let k = 0; k < nBlocks; k++) {
          for (let i = 0; i < nData; i++) { sm.re[k * nBlock + i] = ss.mean.re[k * nData + i]; sm.im[k * nBlock + i] = ss.mean.im[k * nData + i]; sv[k * nBlock + i] = ss.var[k * nData + i]; }
          for (let i = 0; i < nUw; i++) { sm.re[k * nBlock + nData + i] = uw.re[i]; sm.im[k * nBlock + nData + i] = uw.im[i]; }
        }
        softF = {m: sm, v: sv};
      }
    }
    const bits = new Uint8Array(nCw * ldpc.kBits);
    info.forEach((b, c) => bits.set(b, c * ldpc.kBits));
    return {bits, eq, converged: conv, snrDb: est.snrDb, evmDb: evmDb(eq, cst), Hb: est.Hb, m: m,
      hProfileDb: summarizeHProfileDb(est.Hb, nBlocks, nBlock)};
  }

  // summarize_h_profile_db: the channel's |H|^2 over the blocks, fftshifted, in 16 bins, dB about
  // their median, 0.1 dB steps (Rust rounds half away from zero, as an f32)
  const H_PROFILE_BINS = 16;
  function summarizeHProfileDb(Hb, nBlocks, nBlock, bins) {
    bins = bins || H_PROFILE_BINS;
    if (!nBlocks || !nBlock || !Hb || Hb.length < nBlocks) return [];
    const pwr = new Float64Array(nBlock);
    for (let k = 0; k < nBlocks; k++) for (let f = 0; f < nBlock; f++) pwr[f] += (Hb[k].re[f] * Hb[k].re[f] + Hb[k].im[f] * Hb[k].im[f]) / nBlocks;
    const half = nBlock >> 1, sh = new Float64Array(nBlock);
    sh.set(pwr.subarray(half), 0); sh.set(pwr.subarray(0, half), nBlock - half);
    const nb = Math.min(bins, nBlock), db = [];
    for (let b = 0; b < nb; b++) {
      const lo = Math.floor(b * nBlock / nb), hi = Math.min(nBlock, Math.max(lo + 1, Math.floor((b + 1) * nBlock / nb)));
      let sm = 0; for (let i = lo; i < hi; i++) sm += sh[i];
      db.push(10 * Math.log10(Math.max(sm / (hi - lo), 1e-12)));
    }
    const med = median(db), ra = x => (x < 0 ? -Math.round(-x) : Math.round(x));
    return db.map(v => Math.fround(ra((v - med) * 10) / 10));
  }
  // both edges of the band 3 dB or more under the median: a band-limited (SSB filter) channel
  function hasBothEdges(p) { return !!p && p.length >= 4 && -p[0] >= 3 && -p[p.length - 1] >= 3; }

  // estimate_preamble_wide_cir (v0.6.1-beta.3): a 25-tap (-8..+16) wide CIR from the 256-symbol
  // preamble, Empirical-Bayes per tap, times a per-UW complex gain g_k (preamble-to-payload AGC
  // settle, slow phase wander). For a sharp ~2.4 kHz SSB filter or a long echo that rings past the
  // 15-tap UW window. coh 0.99 sends the equalizer down the FDE path. null when degenerate or
  // when the UW gains are not coherent (< 0.95: time-varying channels stay on the UW estimate).
  function estimatePreambleWideCir(preRx, payRx, nBlocks, nData, nUw) {
    const pre = C.preambleSymbols(false), nPre = pre.re.length;
    if (!preRx || preRx.re.length < nPre || nData <= 48 || nBlocks === 0) return null;
    const nBlock = nData + nUw;
    if (payRx.re.length < nUw + nBlocks * nBlock) return null;
    const lP = 8, lQ = 16, nTaps = lP + lQ + 1, rowLo = lQ, rowHi = Math.max(0, nPre - lP);
    if (rowHi <= rowLo + nTaps) return null;
    const nObs = rowHi - rowLo, A = cm(nObs, nTaps), y = cm(nObs, 1);
    for (let r = 0; r < nObs; r++) {
      const idx = rowLo + r;
      y.re[r] = preRx.re[idx]; y.im[r] = preRx.im[idx];
      for (let t = 0; t < nTaps; t++) { const src = idx - (t - lP); A.re[r * nTaps + t] = pre.re[src]; A.im[r * nTaps + t] = pre.im[src]; }
    }
    const Ah = herm(A), ahy0 = mulVec(Ah, y.re, y.im), ahy = cm(nTaps, 1);
    ahy.re.set(ahy0.re); ahy.im.set(ahy0.im);
    const gLs = gram(A, 1e-4), hLs = csolve(gLs, ahy), pred = mulVec(A, hLs.re, hLs.im);
    const dof = Math.max(nObs - nTaps, 1);
    let res2 = 0, sigP = 0;
    for (let i = 0; i < nObs; i++) { const dr = y.re[i] - pred.re[i], di = y.im[i] - pred.im[i]; res2 += dr * dr + di * di; }
    for (let t = 0; t < nTaps; t++) sigP += hLs.re[t] * hLs.re[t] + hLs.im[t] * hLs.im[t];
    if (!Number.isFinite(sigP) || sigP <= 1e-18) return null;
    const nvPre = Math.max(res2 / dof, sigP * 1e-6, 1e-18);
    const gInv = csolve(gLs, cident(nTaps, 1)), gEb = gram(A, 0), tapFloor = Math.max(sigP * 1e-4, 1e-18);
    for (let t = 0; t < nTaps; t++) {
      const ng = Math.max(gInv.re[t * nTaps + t], 0);
      const prior = Math.max(hLs.re[t] * hLs.re[t] + hLs.im[t] * hLs.im[t] - nvPre * ng, tapFloor);
      gEb.re[t * nTaps + t] += clip(nvPre / prior, 1e-4, 50);
    }
    const hp = csolve(gEb, ahy);
    // the predicted UW: g_k over [14, 29), the residual over the ISI-free [lQ, nUw - lP)
    const uw = C.zadoffChu(nUw, C.ZC_ROOT), uh = cplx(nUw);
    for (let i = 0; i < nUw; i++) for (let t = 0; t < nTaps; t++) {
      const j = i - (t - lP);
      if (j >= 0 && j < nUw) { uh.re[i] += hp.re[t] * uw.re[j] - hp.im[t] * uw.im[j]; uh.im[i] += hp.re[t] * uw.im[j] + hp.im[t] * uw.re[j]; }
    }
    const i0 = Math.min(14, nUw), i1 = Math.min(29, nUw), r0 = Math.min(lQ, nUw), r1 = Math.max(0, nUw - lP);
    if (i1 <= i0 + 4 || r1 <= r0 + 4) return null;
    let denom = 0;
    for (let i = i0; i < i1; i++) denom += uh.re[i] * uh.re[i] + uh.im[i] * uh.im[i];
    if (!Number.isFinite(denom) || denom <= 1e-18) return null;
    const gk = [], ures = [];
    for (let k = 0; k <= nBlocks; k++) {
      const off = k * nBlock;
      let nr = 0, ni = 0;
      for (let i = i0; i < i1; i++) { const ur = uh.re[i], ui = uh.im[i], yr = payRx.re[off + i], yi = payRx.im[off + i]; nr += ur * yr + ui * yi; ni += ur * yi - ui * yr; }
      const gr = nr / denom, gi = ni / denom;
      let e2 = 0;
      for (let i = r0; i < r1; i++) {
        const dr = payRx.re[off + i] - (gr * uh.re[i] - gi * uh.im[i]), di = payRx.im[off + i] - (gr * uh.im[i] + gi * uh.re[i]);
        e2 += dr * dr + di * di;
      }
      gk.push([gr, gi]); ures.push(e2 / (r1 - r0));
    }
    let gCoh = 1;
    if (nBlocks >= 1) {
      let nr = 0, den = 0;
      for (let k = 0; k < nBlocks; k++) {
        const [ar, ai] = gk[k], [br, bi] = gk[k + 1];
        nr += ar * br + ai * bi; den += Math.hypot(ar, ai) * Math.hypot(br, bi);
      }
      gCoh = Math.max(0, nr / Math.max(den, 1e-12));
      if (gCoh < 0.95) return null;
    }
    let meanG2 = 0;
    for (const [gr, gi] of gk) meanG2 += gr * gr + gi * gi;
    meanG2 /= gk.length;
    if (!Number.isFinite(meanG2) || meanG2 <= 1e-18) return null;
    const nvUw = Math.max(median(ures), nvPre * meanG2 * 0.25, 1e-18);
    const circ = cplx(nBlock);
    for (let t = 0; t < nTaps; t++) { const idx = (((t - lP) % nBlock) + nBlock) % nBlock; circ.re[idx] = hp.re[t]; circ.im[idx] = hp.im[t]; }
    const hOne = C.fft(circ, false), Hb = [];
    for (let k = 0; k < nBlocks; k++) {
      let ar, ai;
      if (gCoh >= 0.995) {
        const lo = Math.max(0, k - 4), hi = Math.min(nBlocks + 1, k + 6);
        ar = 0; ai = 0;
        for (let j = lo; j < hi; j++) { ar += gk[j][0]; ai += gk[j][1]; }
        ar /= (hi - lo); ai /= (hi - lo);
      } else { ar = 0.5 * (gk[k][0] + gk[k + 1][0]); ai = 0.5 * (gk[k][1] + gk[k + 1][1]); }
      const H = cplx(nBlock);
      for (let f = 0; f < nBlock; f++) { H.re[f] = hOne.re[f] * ar - hOne.im[f] * ai; H.im[f] = hOne.re[f] * ai + hOne.im[f] * ar; }
      Hb.push(H);
    }
    let hp2 = 0;
    for (let t = 0; t < nTaps; t++) hp2 += hp.re[t] * hp.re[t] + hp.im[t] * hp.im[t];
    const sig = Math.max(hp2 * meanG2, 1e-18);
    return {hUws: null, Hb, noise: nvUw, snrDb: 10 * Math.log10(sig / nvUw), coh: 0.99, m: null, pre25: true};
  }

  // ── channel metrics + hum (BenchModem.measure_uw_channel_metrics etc.) ──
  function channelMetrics(rx, nBlocks, nData, nUw, lPre, lPost, baud) {
    const nBlock = nData + nUw;
    if (nBlocks < 1 || rx.re.length < nUw + nBlocks * nBlock) return {tauMs: 0, coh: 0};
    const m = uwModel(nUw, lPre, lPost), pls = m.pinv(1e-4), hs = [], res = [];
    for (let k = 0; k <= nBlocks; k++) {
      const y = uwObs(rx, k, nBlock, m), h = mulVec(pls, y.re, y.im);
      hs.push(h); res.push(residPower(m, y, h) / Math.max(m.nObs - m.nTaps, 1));
    }
    const noise = Math.max(median(res), 1e-8);
    const pdp = new Float64Array(m.nTaps);
    hs.forEach(h => { for (let t = 0; t < m.nTaps; t++) pdp[t] += (h.re[t] * h.re[t] + h.im[t] * h.im[t]) / hs.length; });
    let pmax = 0, argmax = 0; pdp.forEach((v, t) => { if (v > pmax) { pmax = v; argmax = t; } });
    const th = Math.max(0.05 * pmax, 3 * noise / Math.max(m.nObs, 1));
    // v0.5: adjacent-UW coherence over the active taps, debiased by the LS noise (ohf-phy::equalizer)
    const active = []; for (let t = 0; t < m.nTaps; t++) if (pdp[t] >= th) active.push(t);
    if (!active.length && m.nTaps > 0) active.push(argmax);
    let coh = 1;
    if (nBlocks >= 2) {
      let nr = 0, ni = 0, pt = 0;
      for (let k = 0; k < nBlocks; k++) {
        const a = hs[k], b = hs[k + 1];
        for (const t of active) {
          nr += a.re[t] * b.re[t] + a.im[t] * b.im[t]; ni += a.re[t] * b.im[t] - a.im[t] * b.re[t];
          pt += a.re[t] * a.re[t] + a.im[t] * a.im[t] + b.re[t] * b.re[t] + b.im[t] * b.im[t];
        }
      }
      void ni;   // v0.6.1-beta.3: Re(sum)^+ after CFO removal (the CFO tracker keeps |sum|)
      const numMean = Math.max(0, nr) / nBlocks, pTot = 0.5 * pt / nBlocks;
      let tr = 0;
      for (const t of active) for (let j = 0; j < pls.c; j++) { const i = t * pls.c + j; tr += pls.re[i] * pls.re[i] + pls.im[i] * pls.im[i]; }
      coh = clip(numMean / Math.max(pTot - noise * tr, 0.15 * pTot, 1e-12), 0, 1);
    }
    let ps = 0, mu = 0;
    for (let t = 0; t < m.nTaps; t++) if (pdp[t] >= th) { ps += pdp[t]; mu += pdp[t] * ((t - lPre) / baud * 1000); }
    if (ps <= 1e-12) return {tauMs: 0, coh};
    mu /= ps;
    let vr = 0;
    for (let t = 0; t < m.nTaps; t++) if (pdp[t] >= th) { const d = (t - lPre) / baud * 1000 - mu; vr += pdp[t] * d * d; }
    return {tauMs: Math.sqrt(Math.max(vr / ps, 0)), coh};
  }

  // Least squares via normal equations (B is N x n complex, columns).
  function lstsq(cols, y) {
    const n = cols.length, N = y.re.length, A = cm(n, n), b = cm(n, 1);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        let sr = 0, si = 0;
        for (let k = 0; k < N; k++) { const ar = cols[i].re[k], ai = -cols[i].im[k], br = cols[j].re[k], bi = cols[j].im[k]; sr += ar * br - ai * bi; si += ar * bi + ai * br; }
        A.re[i * n + j] = sr; A.im[i * n + j] = si;
      }
      let sr = 0, si = 0;
      for (let k = 0; k < N; k++) { const ar = cols[i].re[k], ai = -cols[i].im[k]; sr += ar * y.re[k] - ai * y.im[k]; si += ar * y.im[k] + ai * y.re[k]; }
      b.re[i] = sr; b.im[i] = si;
      A.re[i * n + i] += 1e-12;
    }
    const x = csolve(A, b);
    return {re: x.re, im: x.im};
  }

  // _cancel_uw_mains_hum: blind multiplicative 50/60 Hz ripple removal from UWs only.
  function cancelHum(rx, nBlocks, nData, nUw, lPre, lPost, baud) {
    const nBlock = nData + nUw, none = {rx, f0: 0, gainDb: 0};
    if (nBlocks < 4 || rx.re.length < nUw + nBlocks * nBlock) return none;
    const m = uwModel(nUw, lPre, lPost), pls = m.pinv(1e-4), nObs = m.nObs, K = nBlocks + 1;
    const hs = [], N = K * nObs, y = cplx(N), t = new Float64Array(N);
    for (let k = 0; k < K; k++) {
      const o = uwObs(rx, k, nBlock, m);
      hs.push(mulVec(pls, o.re, o.im));
      for (let i = 0; i < nObs; i++) { y.re[k * nObs + i] = o.re[i]; y.im[k * nObs + i] = o.im[i]; t[k * nObs + i] = (k * nBlock + m.nStart + i) / baud; }
    }
    if (coherence(hs) < 0.94) return none;
    const hMean = {re: new Float64Array(m.nTaps), im: new Float64Array(m.nTaps)};
    hs.forEach(h => { for (let q = 0; q < m.nTaps; q++) { hMean.re[q] += h.re[q] / K; hMean.im[q] += h.im[q] / K; } });
    const tile = h => { const u = mulVec(m.U, h.re, h.im), o = cplx(N); for (let k = 0; k < K; k++) { o.re.set(u.re, k * nObs); o.im.set(u.im, k * nObs); } return o; };
    let yhat = tile(hMean);
    const r0 = cplx(N);
    let yn = 0;
    for (let i = 0; i < N; i++) { r0.re[i] = y.re[i] - yhat.re[i]; r0.im[i] = y.im[i] - yhat.im[i]; yn += yhat.re[i] * yhat.re[i] + yhat.im[i] * yhat.im[i]; }
    yn = Math.max(yn, 1e-12);
    let bestF = 60, bestS = -1;
    for (const fn of [60, 50]) {
      if (2 * (fn + 0.4) >= 0.45 * baud) continue;
      for (let s = 0; s < 33; s++) {
        const f0 = fn - 0.4 + 0.8 * s / 32;
        let pr = 0, pi = 0, mr = 0, mi = 0;
        for (let i = 0; i < N; i++) {
          const a = TWO_PI * 2 * f0 * t[i], c = Math.cos(a), sn = Math.sin(a);
          // e_p = yhat*exp(+ja), e_m = yhat*exp(-ja); vdot(e, r0) = sum conj(e) r0
          const epr = yhat.re[i] * c - yhat.im[i] * sn, epi = yhat.re[i] * sn + yhat.im[i] * c;
          const emr = yhat.re[i] * c + yhat.im[i] * sn, emi = -yhat.re[i] * sn + yhat.im[i] * c;
          pr += epr * r0.re[i] + epi * r0.im[i]; pi += epr * r0.im[i] - epi * r0.re[i];
          mr += emr * r0.re[i] + emi * r0.im[i]; mi += emr * r0.im[i] - emi * r0.re[i];
        }
        const sc = (pr * pr + pi * pi + mr * mr + mi * mi) / yn;
        if (sc > bestS) { bestS = sc; bestF = f0; }
      }
    }
    if (bestS < 0) return none;
    const harm = [-4, -3, -2, -1, 1, 2, 3, 4].map(k => k * bestF).filter(f => Math.abs(f) < 0.45 * baud);
    const nH = harm.length;
    if (!nH || N < 4 * (m.nTaps + nH)) return none;
    let g = cplx(N); g.re.fill(1);
    let c = {re: new Float64Array(nH), im: new Float64Array(nH)};
    for (let it = 0; it < 3; it++) {
      const avg = {re: new Float64Array(nObs), im: new Float64Array(nObs)};
      for (let i = 0; i < N; i++) {
        const d = g.re[i] * g.re[i] + g.im[i] * g.im[i];
        const qr = (y.re[i] * g.re[i] + y.im[i] * g.im[i]) / d, qi = (y.im[i] * g.re[i] - y.re[i] * g.im[i]) / d;
        avg.re[i % nObs] += qr / K; avg.im[i % nObs] += qi / K;
      }
      const hm = mulVec(pls, avg.re, avg.im);
      yhat = tile(hm);
      const rn = cplx(N);
      for (let i = 0; i < N; i++) { rn.re[i] = y.re[i] - yhat.re[i]; rn.im[i] = y.im[i] - yhat.im[i]; }
      const cols = harm.map(fh => { const col = cplx(N); for (let i = 0; i < N; i++) { const a = TWO_PI * fh * t[i], cc = Math.cos(a), ss = Math.sin(a); col.re[i] = yhat.re[i] * cc - yhat.im[i] * ss; col.im[i] = yhat.re[i] * ss + yhat.im[i] * cc; } return col; });
      c = lstsq(cols, rn);
      g = cplx(N); g.re.fill(1);
      harm.forEach((fh, h) => { for (let i = 0; i < N; i++) { const a = TWO_PI * fh * t[i], cc = Math.cos(a), ss = Math.sin(a); g.re[i] += c.re[h] * cc - c.im[h] * ss; g.im[i] += c.re[h] * ss + c.im[h] * cc; } });
    }
    let pb = 0, pa = 0, maxMod = 0;
    for (let i = 0; i < N; i++) {
      pb += r0.re[i] * r0.re[i] + r0.im[i] * r0.im[i];
      const er = y.re[i] - (g.re[i] * yhat.re[i] - g.im[i] * yhat.im[i]), ei = y.im[i] - (g.re[i] * yhat.im[i] + g.im[i] * yhat.re[i]);
      pa += er * er + ei * ei;
      maxMod = Math.max(maxMod, Math.hypot(g.re[i] - 1, g.im[i]));
    }
    const f = ((pb - pa) / nH) / Math.max(pa / Math.max(N - m.nTaps - nH, 1), 1e-12);
    const gainDb = 10 * Math.log10(Math.max(pb, 1e-12) / Math.max(pa, 1e-12));
    if (f < 8 || gainDb < 0.8 || maxMod > 0.35) return none;
    const out = cplx(rx.re.length);
    for (let i = 0; i < rx.re.length; i++) {
      let gr = 1, gi = 0;
      const tt = i / baud;
      harm.forEach((fh, h) => { const a = TWO_PI * fh * tt, cc = Math.cos(a), ss = Math.sin(a); gr += c.re[h] * cc - c.im[h] * ss; gi += c.re[h] * ss + c.im[h] * cc; });
      const d = gr * gr + gi * gi;
      out.re[i] = (rx.re[i] * gr + rx.im[i] * gi) / d; out.im[i] = (rx.im[i] * gr - rx.re[i] * gi) / d;
    }
    return {rx: out, f0: bestF, gainDb};
  }

  // ── QRN blanker (sim/open_hf_sim/blanker.py) ───────────────────────────
  const BLANKER = {enabled: true, thresholdSigma: 4.5, llrClip: 20, kurtosisGate: 2.5};
  function blanker(x, a, b) {
    // in-place soft clip of x[a:b] when its complex excess kurtosis >= gate
    const n = b - a;
    if (n <= 0) return 0;
    let m2 = 0, m4 = 0;
    for (let i = a; i < b; i++) { const p = x.re[i] * x.re[i] + x.im[i] * x.im[i]; m2 += p; m4 += p * p; }
    m2 /= n; m4 /= n;
    if (m2 <= 1e-18 || (m4 / (m2 * m2)) - 2 < BLANKER.kurtosisGate) return 0;
    const mags = new Float64Array(n);
    for (let i = 0; i < n; i++) mags[i] = Math.hypot(x.re[a + i], x.im[a + i]);
    const th = BLANKER.thresholdSigma * Math.max(median(mags) / 0.8325546111576977, 1e-12);
    let cnt = 0;
    for (let i = 0; i < n; i++) if (mags[i] > th) { const s = th / mags[i]; x.re[a + i] *= s; x.im[a + i] *= s; cnt++; }
    return cnt / n;
  }

  // ── preamble acquisition (sync.acquire_preamble) ───────────────────────
  const pre2xCache = {};
  function preamble2x(narrow) {
    const k = narrow ? "n" : "w";
    if (pre2xCache[k]) return pre2xCache[k];
    const sym = C.preambleSymbols(narrow), up = C.rrcUpsample(sym, 2, narrow ? 0.18 : 0.15, 12);
    const trim = 24, p = slice(up, trim, up.re.length - trim);
    let e = 0; for (let i = 0; i < p.re.length; i++) e += p.re[i] * p.re[i] + p.im[i] * p.im[i];
    return (pre2xCache[k] = {p, e});
  }
  const lpfCache = new Map();
  function decimLpf(cut, nTaps, beta) {
    const key = cut + ":" + nTaps + ":" + beta;
    if (!lpfCache.has(key)) {
      const h = C.kaiserLpf(cut, nTaps, beta);
      let s2 = 0, s = 0; for (let i = 0; i < nTaps; i++) { s2 += h[i] * h[i]; s += h[i]; }
      lpfCache.set(key, {h, enbw: s2 / Math.max(s * s, 1e-18)});
    }
    return lpfCache.get(key);
  }

  function vdot(a, aOff, b, bOff, n) {
    let sr = 0, si = 0;
    for (let i = 0; i < n; i++) { const ar = a.re[aOff + i], ai = a.im[aOff + i], br = b.re[bOff + i], bi = b.im[bOff + i]; sr += ar * br + ai * bi; si += ar * bi - ai * br; }
    return [sr, si];
  }

  // prod[k] = conj(PF[(k - b) mod n]) * RX[k], without a modulo per bin
  function shiftMul(PF, RX, b, prod) {
    const n = RX.re.length, pr = PF.re, pi = PF.im, xr = RX.re, xi = RX.im, or = prod.re, oi = prod.im;
    const sh = ((b % n) + n) % n;     // j = k - sh (mod n)
    for (let k = 0; k < n; k++) {
      const j = k >= sh ? k - sh : k - sh + n, a = pr[j], c = -pi[j];
      or[k] = a * xr[k] - c * xi[k]; oi[k] = a * xi[k] + c * xr[k];
    }
  }

  // CFO bank over the shift lattice b_m = -maxBins + m*stepBins: z(i, b) = sum_t |corr_t(i, b)|^2 * inv_t[i]
  // (one template = coherent search, four = upstream's segmented non-coherent search).
  // Coarse-to-fine: every k-th lattice shift first; a shift whose best z clears the prescreen
  // level gets its in-between neighbours evaluated. The prescreen level is the threshold scaled by
  // the worst-case coherent loss sinc^2 of the coarse grid relative to the full lattice (with a
  // 0.75 margin), so whatever the exhaustive search would detect, this one also reaches, at the same
  // lattice point, for a fraction of the IFFTs. k = 1 is the exhaustive upstream search.
  const ACQ_COARSE = 3;
  function sincSq(x) { if (Math.abs(x) < 1e-9) return 1; const v = Math.sin(Math.PI * x) / (Math.PI * x); return v * v; }
  function cfoBank(RX, tpls, valid, maxBins, stepBins, df, tCoh, thresholdZ, k, prod, stats) {
    const M = Math.floor(2 * maxBins / stepBins) + 1, done = new Uint8Array(M), zsum = new Float64Array(valid);
    const u = stepBins * df * tCoh;
    const pre = k > 1 ? thresholdZ * 0.75 * sincSq(k * u / 2) / sincSq(u / 2) : -1;
    let bestZ = -1, bestIdx = 0, bestB = 0;
    const evalShift = m => {
      done[m] = 1;
      const b = -maxBins + m * stepBins;
      if (tpls.length === 1) {
        const t = tpls[0];
        shiftMul(t.F, RX, b, prod); C.fftPow2(prod.re, prod.im, true);
        let mz = -1, mi = 0;
        for (let i = 0; i < valid; i++) { const z = (prod.re[i] * prod.re[i] + prod.im[i] * prod.im[i]) * t.inv[i]; if (z > mz) { mz = z; mi = i; } }
        if (stats) stats.iffts++;
        if (mz > bestZ) { bestZ = mz; bestIdx = mi; bestB = b; }
        return mz;
      }
      zsum.fill(0);
      for (const t of tpls) {
        shiftMul(t.F, RX, b, prod); C.fftPow2(prod.re, prod.im, true);
        const off = t.off, inv = t.inv;
        for (let i = 0; i < valid; i++) { const a = off + i; zsum[i] += (prod.re[a] * prod.re[a] + prod.im[a] * prod.im[a]) * inv[i]; }
        if (stats) stats.iffts++;
      }
      let mz = -1, mi = 0;
      for (let i = 0; i < valid; i++) if (zsum[i] > mz) { mz = zsum[i]; mi = i; }
      if (mz > bestZ) { bestZ = mz; bestIdx = mi; bestB = b; }
      return mz;
    };
    if (k <= 1) for (let m = 0; m < M; m++) evalShift(m);
    else {
      const hot = [];
      for (let m = 0; m < M; m += k) if (evalShift(m) >= pre) hot.push(m);
      if ((M - 1) % k && evalShift(M - 1) >= pre) hot.push(M - 1);
      for (const m of hot) for (let j = Math.max(0, m - k + 1); j <= Math.min(M - 1, m + k - 1); j++) if (!done[j]) evalShift(j);
    }
    return {z: bestZ, idx: bestIdx, cfo: bestB * df};
  }

  function acquirePreamble(sig, narrow, maxCfo, thresholdZ, opts) {
    maxCfo = maxCfo == null ? 250 : maxCfo; thresholdZ = thresholdZ == null ? 19.5 : thresholdZ;
    const baud = narrow ? 400 : 2400, alpha = narrow ? 0.18 : 0.15, sps = Math.round(FS / baud);
    const preSym = C.preambleSymbols(narrow), nPre = preSym.re.length;
    const decim = sps >> 1, fs2x = FS / decim, {p: pre2x, e: ePre} = preamble2x(narrow), L = pre2x.re.length;
    const nIn = sig.re.length, n2x = Math.floor(nIn / decim);
    const fail = {detected: false, metricZ: 0, thresholdZ, cfoHz: 0, startSample: 0, payloadStart: 0, narrow};
    if (n2x < L + 4) return fail;
    const bwKeep = Math.min((narrow ? 0.41 : 0.45) * fs2x, (narrow ? 0.55 : 0.60) * baud + maxCfo + (narrow ? 0 : 150));
    const nTapsLp = narrow ? 513 : 65, betaLp = narrow ? 9 : 8;
    const lp = decimLpf(Math.round(bwKeep / FS * 1e6) / 1e6, nTapsLp, betaLp);
    const lpOut = convSameReal(sig, lp.h, 1);
    const rx2 = cplx(n2x);
    for (let i = 0; i < n2x; i++) { rx2.re[i] = lpOut.re[i * decim]; rx2.im[i] = lpOut.im[i * decim]; }
    const csum = new Float64Array(n2x + 1);
    let mp2 = 0;
    for (let i = 0; i < n2x; i++) { const p = rx2.re[i] * rx2.re[i] + rx2.im[i] * rx2.im[i]; csum[i + 1] = csum[i] + p; mp2 += p; }
    mp2 /= n2x;
    let inPwr = 0; for (let i = 0; i < nIn; i++) inPwr += sig.re[i] * sig.re[i] + sig.im[i] * sig.im[i]; inPwr /= nIn;
    const valid = n2x - L + 1;
    const eFloor = Math.max(1e-12, 1e-6 * mp2 * L, 1e-4 * inPwr * L);
    const enbwHz = FS * lp.enbw, norm = (enbwHz / fs2x) * L / Math.max(ePre, 1e-18);
    const invE = new Float64Array(valid);
    for (let i = 0; i < valid; i++) invE[i] = norm / Math.max(csum[L + i] - csum[i], eFloor);
    const nFft = nextPow2(n2x + L), df = fs2x / nFft, tPre = nPre / baud;
    let stepHz = Math.max(df, Math.min(3.5, 0.35 / tPre));
    const stepBins = Math.max(1, Math.round(stepHz / df)), maxBins = Math.ceil(maxCfo / df);
    const RX = cplx(nFft); RX.re.set(rx2.re); RX.im.set(rx2.im); C.fftPow2(RX.re, RX.im, false);
    const PF = cplx(nFft); PF.re.set(pre2x.re); PF.im.set(pre2x.im); C.fftPow2(PF.re, PF.im, false);
    // numpy's correlation is ifft (1/n) of unnormalized FFTs: |corr|^2 matches ours exactly.
    const prod = cplx(nFft), k = opts && opts.exhaustive ? 1 : (opts && opts.coarse) || ACQ_COARSE, stats = opts && opts.stats;
    const full = cfoBank(RX, [{F: PF, off: 0, inv: invE}], valid, maxBins, stepBins, df, L / fs2x, thresholdZ, k, prod, stats);
    let bestZ = full.z, bestIdx = full.idx, bestCfo = full.cfo;
    let useSeg = false;
    const nSegs = 4, segLen = Math.floor(L / nSegs), segThr = thresholdZ + 20.5;
    if (bestZ < thresholdZ && narrow && segLen >= 16) {
      const tSeg = (segLen / 2) / baud, stepS = Math.max(df, Math.min(3.5, 0.35 / tSeg));
      const stepBinsS = Math.max(1, Math.round(stepS / df));
      const tpls = [], normS = (enbwHz / fs2x) * segLen;
      for (let s = 0; s < nSegs; s++) {
        const f = cplx(nFft);
        let e = 0;
        for (let i = 0; i < segLen; i++) { f.re[i] = pre2x.re[s * segLen + i]; f.im[i] = pre2x.im[s * segLen + i]; e += f.re[i] * f.re[i] + f.im[i] * f.im[i]; }
        C.fftPow2(f.re, f.im, false);
        e = Math.max(e, 1e-18);
        const inv = new Float64Array(valid);
        for (let i = 0; i < valid; i++) inv[i] = normS / (Math.max(csum[(s + 1) * segLen + i] - csum[s * segLen + i], eFloor / nSegs) * e);
        tpls.push({F: f, off: s * segLen, inv});
      }
      const sg = cfoBank(RX, tpls, valid, maxBins, stepBinsS, df, segLen / fs2x, segThr, k, prod, stats);
      if (sg.z >= segThr) { bestZ = sg.z; bestIdx = sg.idx; bestCfo = sg.cfo; stepHz = stepS; useSeg = true; }
    }
    if (!useSeg && bestZ < thresholdZ) {
      return Object.assign(fail, {metricZ: bestZ, cfoHz: bestCfo, startSample: bestIdx * decim, payloadStart: bestIdx * decim + nPre * sps});
    }
    // fine CFO on the 2x segment
    const seg = slice(rx2, bestIdx, bestIdx + L), scores = new Float64Array(17), grid = new Float64Array(17);
    for (let f = 0; f < 17; f++) {
      grid[f] = bestCfo - 1.5 * stepHz + 3 * stepHz * f / 16;
      const d = rotate(seg, grid[f], fs2x);
      if (useSeg) {
        let s = 0;
        for (let q = 0; q < nSegs; q++) { const [a, b] = vdot(pre2x, q * segLen, d, q * segLen, segLen); s += a * a + b * b; }
        scores[f] = s;
      } else { const [a, b] = vdot(pre2x, 0, d, 0, L); scores[f] = a * a + b * b; }
    }
    let fb = 0; for (let f = 1; f < 17; f++) if (scores[f] > scores[fb]) fb = f;
    let cfo = grid[fb];
    if (fb > 0 && fb < 16) cfo += parabolic(scores[fb - 1], scores[fb], scores[fb + 1]) * (grid[1] - grid[0]);
    // full-rate timing + earliest path
    const coarse = bestIdx * decim, rad = Math.max(24, 14 * sps);
    const lo = Math.max(0, coarse - rad), hi = Math.min(nIn, coarse + (nPre + 16) * sps + rad);
    const loc = rotate(slice(sig, lo, hi), cfo, FS);
    const mf = convSameReal(loc, C.rrcTaps(sps, alpha, 24), 1 / Math.sqrt(sps));
    const nValid = mf.re.length - (nPre - 1) * sps;
    let start;
    if (nValid <= 4) start = coarse;
    else {
      const mag2 = new Float64Array(nValid);
      const segSyms = useSeg ? nPre / nSegs : nPre;
      for (let s = 0; s < (useSeg ? nSegs : 1); s++) {
        const so = s * segSyms;
        for (let i = 0; i < nValid; i++) {
          // corr[i] = sum_j conj(pre[so + j]) * mf[i + (so + j) * sps]
          let cr = 0, ci = 0;
          for (let j = 0; j < segSyms; j++) {
            const q = i + (so + j) * sps;
            if (q >= mf.re.length) break;
            const pr = preSym.re[so + j], pi = preSym.im[so + j];
            cr += pr * mf.re[q] + pi * mf.im[q]; ci += pr * mf.im[q] - pi * mf.re[q];
          }
          mag2[i] += cr * cr + ci * ci;
        }
      }
      let pk = 0; for (let i = 1; i < nValid; i++) if (mag2[i] > mag2[pk]) pk = i;
      const vmax = mag2[pk], er = (narrow ? 4 : 12) * sps;
      let chosen = pk;
      for (let i = Math.max(1, pk - er); i <= pk; i++) {
        if (mag2[i] >= 0.22 * vmax && mag2[i] >= mag2[i - 1] && mag2[i] >= mag2[Math.min(i + 1, nValid - 1)]) { chosen = i; break; }
      }
      let frac = 0;
      if (chosen > 0 && chosen < nValid - 1) frac = parabolic(Math.sqrt(mag2[chosen - 1]), Math.sqrt(mag2[chosen]), Math.sqrt(mag2[chosen + 1]));
      start = lo + chosen + frac;
    }
    return {detected: true, metricZ: bestZ, thresholdZ, cfoHz: cfo, startSample: start, payloadStart: start + nPre * sps, narrow, segmented: useSeg};
  }

  // ── UW refinement / tracking (sync.py) ─────────────────────────────────
  function uwFitResidual(mf, start, nBlocks, nData, nUw, sps, lPre, lPost) {
    const m = uwModel(nUw, lPre, lPost), pls = m.pinv(0);
    let tot = 0;
    for (let k = 0; k <= nBlocks; k++) {
      const base = Math.round(start) + (k * (nData + nUw) + m.nStart) * sps;
      const y = cplx(m.nObs);
      for (let i = 0; i < m.nObs; i++) { const q = mf.at(base + i * sps); y.re[i] = mf.re[q]; y.im[i] = mf.im[q]; }
      const h = mulVec(pls, y.re, y.im);
      tot += residPower(m, y, h);
    }
    return tot;
  }

  function refineEarliestPath(mf, payStart, nBlocks, nData, nUw, sps, lPre, lPost) {
    const nBlock = nData + nUw, nUws = nBlocks + 1;
    if (nUws < 2) return payStart;
    const uw = C.zadoffChu(nUw, C.ZC_ROOT), maxSh = Math.max(3, Math.min(12, lPost));
    const shifts = []; for (let s = -maxSh; s < 3; s++) shifts.push(s);
    const pdp = new Float64Array(shifts.length);
    shifts.forEach((sh, is) => {
      let acc = 0, cnt = 0;
      for (let k = 0; k < nUws; k++) {
        const base = Math.round(payStart + (k * nBlock + sh) * sps);
        if (base < 0 || base + (nUw - 1) * sps >= mf.n) continue;
        const [a, b] = mf.vdotUw(uw, base, sps);
        acc += a * a + b * b; cnt++;
      }
      pdp[is] = acc / Math.max(cnt, 1);
    });
    let pk = 0; pdp.forEach(v => { if (v > pk) pk = v; });
    if (pk <= 1e-12) return payStart;
    const th = Math.max(0.15 * pk, 6 * median(pdp));
    let chosen = 0;
    for (let is = 0; is < shifts.length; is++) {
      if (pdp[is] >= th && (is === 0 || pdp[is] >= pdp[is - 1]) && (is === shifts.length - 1 || pdp[is] >= pdp[is + 1])) { chosen = shifts[is]; break; }
    }
    if (chosen < -(lPre - 1) || chosen > 1) {
      const sh = payStart + chosen * sps;
      if (uwFitResidual(mf, sh, nBlocks, nData, nUw, sps, lPre, lPost) < uwFitResidual(mf, payStart, nBlocks, nData, nUw, sps, lPre, lPost)) return sh;
    }
    return payStart;
  }

  function trackCfoSro(mf, payStart, nTotBlocks, nData, nUw, baud) {
    const sps = Math.round(FS / baud), nBlock = nData + nUw, uw = C.zadoffChu(nUw, C.ZC_ROOT), nUws = nTotBlocks + 1;
    const sh = Math.max(6, Math.round(1.5 * sps));
    const peaks = new Float64Array(nUws), cr = new Float64Array(nUws), ci = new Float64Array(nUws), wts = new Float64Array(nUws);
    const mags = new Float64Array(2 * sh + 1);
    for (let k = 0; k < nUws; k++) {
      const nom = Math.round(payStart + k * nBlock * sps);
      let bm = -1, bc = [0, 0], bi = 0;
      mags.fill(0);
      for (let i = 0; i <= 2 * sh; i++) {
        const idx = nom + i - sh;
        if (idx < 0 || idx + (nUw - 1) * sps >= mf.n) continue;
        const c = mf.vdotUw(uw, idx, sps), m2 = c[0] * c[0] + c[1] * c[1];
        mags[i] = Math.sqrt(m2);
        if (m2 > bm) { bm = m2; bc = c; bi = i; }
      }
      let frac = 0;
      if (bi > 0 && bi < 2 * sh) frac = parabolic(mags[bi - 1], mags[bi], mags[bi + 1]);
      peaks[k] = (nom + bi - sh) + frac - (payStart + k * nBlock * sps);
      cr[k] = bc[0]; ci[k] = bc[1]; wts[k] = Math.max(bm, 1e-12);
    }
    let ar = 0, ai = 0, den = 0;
    for (let k = 0; k + 1 < nUws; k++) {
      ar += cr[k] * cr[k + 1] + ci[k] * ci[k + 1]; ai += cr[k] * ci[k + 1] - ci[k] * cr[k + 1];
      den += Math.hypot(cr[k], ci[k]) * Math.hypot(cr[k + 1], ci[k + 1]);
    }
    const coh = clip(Math.hypot(ar, ai) / Math.max(den, 1e-12), 0, 1);
    const fine = Math.atan2(ai, ar) / (TWO_PI * nBlock / baud);
    let sro = 0;
    if (nUws >= 3) {
      let ws = 0; for (let k = 0; k < nUws; k++) ws += wts[k];
      ws = Math.max(ws, 1e-18);
      let kb = 0, yb = 0;
      for (let k = 0; k < nUws; k++) { kb += wts[k] / ws * k; yb += wts[k] / ws * peaks[k]; }
      let num = 0, dd = 0;
      for (let k = 0; k < nUws; k++) { const w = wts[k] / ws, d = k - kb; dd += w * d * d; num += w * d * (peaks[k] - yb); }
      sro = clip((num / Math.max(dd, 1e-12)) / (nBlock * sps) * 1e6, -250, 250);
    }
    return {fineCfoHz: fine, sroPpm: sro, coherence: coh};
  }

  function resampleSro(x, ratio) {
    if (Math.abs(ratio - 1) < 1e-8) return {re: Float64Array.from(x.re), im: Float64Array.from(x.im)};
    const n = x.re.length, nOut = Math.floor((n - 1) / ratio);
    if (nOut <= 0) return {re: Float64Array.from(x.re), im: Float64Array.from(x.im)};
    const out = cplx(nOut), R = 8;
    for (let o = 0; o < nOut; o++) {
      const t = o * ratio, k0 = Math.floor(t), fr = t - k0;
      let sr = 0, si = 0, ks = 0;
      for (let off = -R + 1; off <= R; off++) {
        const dt = fr - off;
        if (Math.abs(dt) >= R) continue;
        const w = 0.5 * (1 + Math.cos(Math.PI * dt / R)) * C.sinc(dt);
        const idx = clip(k0 + off, 0, n - 1);
        sr += x.re[idx] * w; si += x.im[idx] * w; ks += w;
      }
      ks = Math.max(ks, 1e-12);
      out.re[o] = sr / ks; out.im[o] = si / ks;
    }
    return out;
  }

  // ── narrowband CW/carrier QRM notcher (BenchModem._suppress_narrowband_qrm, v0.5) ──
  // Spectral-outlier gated, at most two one-pole notches, wide 2400-baud streams only. It can fire on a
  // low-entropy payload (no TX scrambler): the decoder then also tries the stream un-notched.
  const QRM_HANN = Float64Array.from({length: 128}, (_, i) => 0.5 * (1 - Math.cos(2 * Math.PI * i / 128)));
  const QRM_NOTCH_POLE_R = 0.86;
  // apply_narrowband_notches (v0.6.1-beta.3): the notcher's causal one-pole notches at omegas
  // (rad/symbol), so the preamble the PRE25 estimate reads goes through the same filter
  function applyNarrowbandNotches(rx, omegas) {
    const n = rx.re.length, cur = {re: Float64Array.from(rx.re), im: Float64Array.from(rx.im)}, gain = 0.5 * (1 + QRM_NOTCH_POLE_R);
    for (const w0 of omegas) {
      const zr = Math.cos(w0), zi = Math.sin(w0), pr = zr * QRM_NOTCH_POLE_R, pi = zi * QRM_NOTCH_POLE_R;
      let xpr = 0, xpi = 0, ypr = 0, ypi = 0;
      for (let i = 0; i < n; i++) {
        const xr = cur.re[i], xi = cur.im[i];
        const dr = xr - (zr * xpr - zi * xpi), di = xi - (zr * xpi + zi * xpr);
        const yr = dr * gain + (pr * ypr - pi * ypi), yi = di * gain + (pr * ypi + pi * ypr);
        xpr = xr; xpi = xi; ypr = yr; ypi = yi;
        cur.re[i] = yr; cur.im[i] = yi;
      }
    }
    return cur;
  }
  // -> {rx, notches, omegas}
  function suppressNarrowbandQrm(rx, narrow) {
    const nFft = 128, hop = 64, n = rx.re.length;
    if (narrow || n < nFft * 4) return {rx, notches: 0, omegas: []};
    let cur = {re: Float64Array.from(rx.re), im: Float64Array.from(rx.im)};
    const omegas = [];
    for (let pass = 0; pass < 2; pass++) {
      const psd = new Float64Array(nFft), seg = {re: new Float64Array(nFft), im: new Float64Array(nFft)};
      let nSeg = 0;
      for (let off = 0; off + nFft <= n; off += hop) {
        for (let i = 0; i < nFft; i++) { seg.re[i] = cur.re[off + i] * QRM_HANN[i]; seg.im[i] = cur.im[off + i] * QRM_HANN[i]; }
        const sp = C.fft(seg, false);
        for (let i = 0; i < nFft; i++) psd[i] += sp.re[i] * sp.re[i] + sp.im[i] * sp.im[i];
        nSeg++;
      }
      if (!nSeg) break;
      const gMed = Math.max(median(psd), 1e-18);
      let best = 0, bestLocal = 0;
      for (let b = 0; b < nFft; b++) {
        if (psd[b] / gMed < 5.0) continue;
        const coll = [-3, -2, 2, 3].map(o => psd[(b + o + nFft) % nFft]);
        const lr = psd[b] / Math.max(median(coll), 1e-18);
        if (lr > bestLocal) { bestLocal = lr; best = b; }
      }
      if (bestLocal < 4.0) break;
      const lg = v => Math.log(Math.max(v, 1e-30));
      const ym = lg(psd[(best - 1 + nFft) % nFft]), y0 = lg(psd[best]), yp = lg(psd[(best + 1) % nFft]);
      const den = ym - 2 * y0 + yp, delta = Math.abs(den) > 1e-12 ? clip(0.5 * (ym - yp) / den, -0.5, 0.5) : 0;
      const w0 = 2 * Math.PI * (best + delta) / nFft;
      cur = applyNarrowbandNotches(cur, [w0]);
      omegas.push(w0);
    }
    return {rx: cur, notches: omegas.length, omegas};
  }

  // header_is_consistent (v0.5): a CRC-valid header whose gear, mode or block count does not add up
  // would index past the equalized LLR buffer, so it counts as a failed header. The blocks are the
  // gear's own payload blocks (v0.6.1-beta.3: payload_geom, 32/40/48 data symbols for N0..N5).
  function expectedPayloadBlocks(gear, payloadLen, rv) {
    const ldpc = C.getLdpc(gear.rate);
    const nCw = Math.max(1, Math.ceil((payloadLen + 4) * 8 / ldpc.kBits));
    const perCw = (rv === 0 || rv === 3) ? ldpc.nBits : C.IR_EXT_BITS;
    const syms = Math.ceil(nCw * perCw / C.getConstellation(gear.modulation).bitsPerSymbol);
    return Math.max(1, Math.ceil(syms / C.payloadGeom(gear).nData));
  }
  function headerIsConsistent(hdr, rxNarrow) {
    if (hdr.isBeacon || hdr.nPayloadBlocks === 0) return true;
    const gear = C.GEARS[hdr.gearId];
    if (!gear || !(hdr.rv >= 0 && hdr.rv <= 3)) return false;
    if (Boolean(gear.narrow) !== Boolean(rxNarrow) || Boolean(hdr.narrow) !== Boolean(rxNarrow)) return false;
    return hdr.nPayloadBlocks === expectedPayloadBlocks(gear, hdr.payloadLen, hdr.rv);
  }

  // try_decode_narrow_short_sack_syms (v0.6.1-beta.3): nUw + nBlk*40 matched-filtered narrow symbols
  // -> {ss, snrDb, evmDb, noise} or null. The shortened codeword's missing info bits are known zeros
  // (LLR +30); the robust bit must agree with the waveform tried.
  function tryDecodeNarrowShortSackSyms(syms, robust, llrClip) {
    const g = C.modeGeom(true), nBlk = robust ? C.SHORT_SACK_ROBUST_BLOCKS : C.SHORT_SACK_FAST_BLOCKS;
    const need = g.nUw + nBlk * (g.nData + g.nUw);
    if (syms.re.length < need) return null;
    const e = equalizeToLlrs(slice(syms, 0, need), nBlk, g.nData, g.nUw, g.lPre, g.lPost, robust ? "pi2_bpsk" : "qpsk", llrClip);
    const ldpc = C.getLdpc(robust ? "2/3" : "1/2"), m = ldpc.nBits - ldpc.kBits;
    const {inv} = C.interleaver(96 + m, C.INTERLEAVER_TAG_HEADER), full = new Float64Array(ldpc.nBits).fill(30);
    for (let i = 0; i < 96; i++) full[i] = e.llrs[inv[i]];
    for (let i = 0; i < m; i++) full[ldpc.kBits + i] = e.llrs[inv[96 + i]];
    const d = ldpc.decode(full, 50, 0.75, llrClip);
    const ss = C.unpackShortSack(C.bitsToBytes(d.info.subarray(0, 96)));
    if (!ss || ss.robust !== Boolean(robust)) return null;
    return {ss, snrDb: e.snrDb, evmDb: e.evmDb, noise: e.noise};
  }

  // ── HARQ-aware burst decoder (phy_bridge.HARQPhyModem) ─────────────────
  function HarqRx(opts) {
    opts = opts || {};
    this.maxEntries = opts.maxHarqEntries || 16;
    this.soft = new Map();       // key -> HarqSoftEntry
    this.hdrSoft = new Map();    // slotKey -> [{ts, llr}]
    this.turboPasses = opts.turboPasses || 3;
    this.now = opts.now || (() => Date.now() / 1000);
  }
  HarqRx.HEADER_COMBINE_TTL_SEC = 45;   // v0.6.1-beta.3: 25 -> 45 s
  HarqRx.prototype.clearPeer = function (call) {
    const cs = String(call).trim().toUpperCase();
    for (const k of Array.from(this.soft.keys())) if (k.split("|")[0].trim().toUpperCase() === cs) this.soft.delete(k);
  };
  HarqRx.prototype.clearEntry = function (call, seq) {
    for (const k of Array.from(this.soft.keys())) { const p = k.split("|"); if (p[0] === call && +p[1] === seq) this.soft.delete(k); }
  };

  const hdrSlotKey = (narrow, carrierHz) => (narrow ? "n" : "w") + Math.round(carrierHz / 50);
  HarqRx.prototype.decodeHeader = function (hdrSyms, g, narrow, carrierHz) {
    const r = equalizeAndDecode(hdrSyms, g.hdrBlocks, g.nData, g.nUw, g.lPre, g.lPost, "pi2_bpsk", "1/4", 1, C.INTERLEAVER_TAG_HEADER, 2, BLANKER.llrClip);
    let hdr = C.unpackHeader(C.bitsToBytes(r.bits));
    const key = hdrSlotKey(narrow, carrierHz);
    if (hdr) { this.hdrSoft.delete(key); return {hdr, snrDb: r.snrDb, evmDb: r.evmDb}; }
    const e = equalizeToLlrs(hdrSyms, g.hdrBlocks, g.nData, g.nUw, g.lPre, g.lPost, "pi2_bpsk", BLANKER.llrClip);
    const ldpc = C.getLdpc("1/4"), {inv} = C.interleaver(ldpc.nBits, C.INTERLEAVER_TAG_HEADER);
    const cur = new Float64Array(ldpc.nBits);
    for (let i = 0; i < ldpc.nBits; i++) cur[i] = e.llrs[inv[i]];
    const now = this.now();
    const hist = (this.hdrSoft.get(key) || []).filter(h => now - h.ts <= HarqRx.HEADER_COMBINE_TTL_SEC);
    const acc = Float64Array.from(cur);
    const recent = hist.slice(-3).reverse();
    for (const h of recent) {
      for (let i = 0; i < acc.length; i++) acc[i] += h.llr[i];
      const d = ldpc.decode(acc, 35, 0.75, BLANKER.llrClip);
      hdr = C.unpackHeader(C.bitsToBytes(d.info));
      if (hdr) { this.hdrSoft.delete(key); return {hdr, snrDb: e.snrDb, evmDb: e.evmDb, combined: true}; }
    }
    hist.push({ts: now, llr: cur});
    this.hdrSoft.set(key, hist.slice(-4));
    return {hdr: null, snrDb: e.snrDb, evmDb: e.evmDb};
  };

  // Decode one 19.2 kHz complex baseband capture. mode: auto|wide|narrow.
  HarqRx.prototype.decodeBaseband = function (sig, opts) {
    opts = opts || {};
    const mode = opts.mode || "auto", maxCfo = opts.maxCfoHz == null ? 250 : opts.maxCfoHz, carrierHz = opts.carrierHz == null ? C.CARRIER_HZ : opts.carrierHz;
    let sync;
    // A detector-framed packet starts ~0.2 s before its preamble: searching only the head gives the
    // same lock at a fraction of the CFO-bank cost (acqWindowSec, 0 = whole capture as upstream).
    const win = opts.acqWindowSec ? Math.min(sig.re.length, Math.round(opts.acqWindowSec * FS)) : sig.re.length;
    const acqSig = win < sig.re.length ? slice(sig, 0, win) : sig;
    if (mode === "wide") sync = acquirePreamble(acqSig, false, maxCfo);
    else if (mode === "narrow") sync = acquirePreamble(acqSig, true, maxCfo);
    else {
      const w = acquirePreamble(acqSig, false, maxCfo), n = acquirePreamble(acqSig, true, maxCfo);
      sync = (w.detected && n.detected) ? (w.metricZ >= n.metricZ ? w : n) : w.detected ? w : n.detected ? n : (w.metricZ >= n.metricZ ? w : n);
    }
    const res = {detected: false, headerOk: false, payloadOk: false, header: null, payload: new Uint8Array(0), rv: 0,
      harqCombined: false, harqRvCount: 0, nextRvNeeded: 0, totalCfoHz: sync.cfoHz, sroPpm: 0, snrDb: -30, evmDb: 0,
      humHz: 0, humGainDb: 0, delaySpreadMs: 0, dopplerCoherence: 0, carrierHz, sync, eqSymbols: null, rawDecoded: null,
      shortSack: null, hProfileDb: null, notches: 0, blankedFraction: 0};
    if (!sync.detected) return res;
    res.detected = true;
    const narrow = sync.narrow, g = C.modeGeom(narrow), sps = g.sps, nBlock = g.nData + g.nUw;
    const availSyms = Math.floor(Math.max(0, sig.re.length - Math.max(0, Math.floor(sync.payloadStart))) / sps);

    // v0.6.1-beta.3: a Compact Narrow Short-SACK (8-block QPSK 1.48 s, 12-block pi/2-BPSK 1.88 s) has
    // no BurstHeader. Its result: a synthetic header (N0 fast / G0 robust, 8/12 blocks, 12 B, no call,
    // seq = ack_seq), payloadOk with an empty payload and res.shortSack -- never an L2 frame.
    const tryShortSack = () => {
      if (!narrow) return null;
      for (const robust of [false, true]) {
        const nBlk = robust ? C.SHORT_SACK_ROBUST_BLOCKS : C.SHORT_SACK_FAST_BLOCKS, need = g.nUw + nBlk * nBlock;
        if (availSyms + 4 < need) continue;
        const ss = {re: Float64Array.from(sig.re), im: Float64Array.from(sig.im)};
        const lo = Math.max(0, Math.floor(sync.payloadStart) - 2 * sps);
        const hi = Math.min(ss.re.length, Math.ceil(sync.payloadStart + (need + 4) * sps));
        const blanked = hi > lo + 64 ? blanker(ss, lo, hi) : 0;
        const mfS = new LazyMF(rotate(ss, sync.cfoHz), sps, g.alpha);
        const st = refineEarliestPath(mfS, sync.payloadStart, nBlk, g.nData, g.nUw, sps, g.lPre, g.lPost);
        const trk = trackCfoSro(mfS, st, nBlk, g.nData, g.nUw, g.baud);
        const tot = sync.cfoHz + ((trk.coherence >= 0.70 || Math.abs(trk.fineCfoHz) < 1.2) ? trk.fineCfoHz : 0);
        // the CW notcher never fires on a narrow stream: no second, un-notched try
        const syms = sampleSymbols(new LazyMF(rotate(ss, tot), sps, g.alpha), st, need, sps);
        const d = tryDecodeNarrowShortSackSyms(syms, robust, BLANKER.llrClip);
        if (!d) continue;
        const cm_ = channelMetrics(syms, nBlk, g.nData, g.nUw, g.lPre, g.lPost, g.baud);
        const hdr = {gearId: robust ? "G0" : "N0", narrow: true, nPayloadBlocks: nBlk, payloadLen: C.SHORT_SACK_BYTES, callsign: "",
          seqNum: d.ss.ackSeq, version: C.PROTOCOL_VERSION, rv: 0, isBeacon: false, beacon: null};
        return Object.assign(res, {headerOk: true, payloadOk: true, header: hdr, payload: new Uint8Array(0), rv: 0, harqRvCount: 1,
          totalCfoHz: tot, sroPpm: trk.sroPpm, snrDb: d.snrDb, evmDb: d.evmDb, delaySpreadMs: cm_.tauMs, dopplerCoherence: cm_.coh, shortSack: d.ss, blankedFraction: blanked});
      }
      return null;
    };
    // a capture too short for the 24 header blocks: a Short-SACK first
    if (narrow && availSyms + 4 < g.nUw + g.hdrBlocks * nBlock) {
      const r = tryShortSack();
      if (r) return r;
    }

    // header window blanking
    let clean = {re: Float64Array.from(sig.re), im: Float64Array.from(sig.im)};
    const hLo = Math.max(0, Math.floor(sync.payloadStart) - 2 * sps);
    const hHi = Math.min(clean.re.length, Math.ceil(sync.payloadStart + (g.nUw + g.hdrBlocks * nBlock + 4) * sps));
    if (hHi > hLo + 64) res.blankedFraction = blanker(clean, hLo, hHi);
    const c1 = rotate(clean, sync.cfoHz);
    const mf1 = new LazyMF(c1, sps, g.alpha);
    const hdrStart = refineEarliestPath(mf1, sync.payloadStart, g.hdrBlocks, g.nData, g.nUw, sps, g.lPre, g.lPost);
    const trkH = trackCfoSro(mf1, hdrStart, g.hdrBlocks, g.nData, g.nUw, g.baud);
    const fineH = (trkH.coherence >= 0.70 || Math.abs(trkH.fineCfoHz) < 1.2) ? trkH.fineCfoHz : 0;
    const cfo1 = sync.cfoHz + fineH;
    const mfH = new LazyMF(rotate(clean, cfo1), sps, g.alpha);
    const hdrSyms = suppressNarrowbandQrm(sampleSymbols(mfH, hdrStart, g.nUw + g.hdrBlocks * nBlock, sps), narrow).rx;
    // a Short-SACK decoded after a failed header must not leave its LLRs in the slot's Chase buffer
    const slotKey = hdrSlotKey(narrow, carrierHz), prevHdrSoft = narrow && this.hdrSoft.has(slotKey) ? this.hdrSoft.get(slotKey).slice() : null;
    const hd = this.decodeHeader(hdrSyms, g, narrow, carrierHz);
    res.totalCfoHz = cfo1; res.sroPpm = trkH.sroPpm; res.snrDb = hd.snrDb;
    if (!hd.hdr) {
      const r = tryShortSack();
      if (r) {
        if (prevHdrSoft) this.hdrSoft.set(slotKey, prevHdrSoft); else this.hdrSoft.delete(slotKey);
        return r;
      }
      return res;
    }
    const hdr = hd.hdr;
    res.headerOk = true; res.header = hdr;
    if (hdr.isBeacon || hdr.nPayloadBlocks === 0) {
      const cm_ = channelMetrics(hdrSyms, g.hdrBlocks, g.nData, g.nUw, g.lPre, g.lPost, g.baud);
      return Object.assign(res, {payloadOk: true, harqRvCount: 1, evmDb: hd.evmDb, delaySpreadMs: cm_.tauMs, dopplerCoherence: cm_.coh});
    }
    if (!headerIsConsistent(hdr, narrow)) {
      res.headerOk = false; res.header = null; res.evmDb = hd.evmDb;
      return res;
    }
    // full burst. Split geometry (N0/N1H/N2H/N4/N5, v0.6.1-beta.3): the payload is tracked on its
    // own blocks from the header's trailing UW (= the payload's leading UW); else header + payload.
    const gear = C.GEARS[hdr.gearId], pg = C.payloadGeom(gear), split = pg.nData !== g.nData, nPay = hdr.nPayloadBlocks;
    const trkGuess = split ? hdrStart + g.hdrBlocks * nBlock * sps : hdrStart;
    const trkBlocks = split ? nPay : g.hdrBlocks + nPay, trkNData = split ? pg.nData : g.nData;
    const trkNBlock = trkNData + g.nUw, payStart = split ? 0 : g.hdrBlocks * nBlock;
    const bLo = Math.max(0, Math.floor(trkGuess) - 4 * sps);
    const bHi = Math.min(sig.re.length, Math.ceil(trkGuess + (g.nUw + trkBlocks * trkNBlock + 4) * sps));
    clean = {re: Float64Array.from(sig.re), im: Float64Array.from(sig.im)};
    if (bHi > bLo + 64) res.blankedFraction = blanker(clean, bLo, bHi);
    const c2 = rotate(clean, cfo1);
    const mf2 = new LazyMF(c2, sps, g.alpha);
    const payOrigin = refineEarliestPath(mf2, trkGuess, trkBlocks, trkNData, g.nUw, sps, g.lPre, g.lPost);
    const trk = trackCfoSro(mf2, payOrigin, trkBlocks, trkNData, g.nUw, g.baud);
    const fine = (trk.coherence >= 0.70 || Math.abs(trk.fineCfoHz) < 1.0) ? trk.fineCfoHz : 0;
    let totalCfo = cfo1 + fine;
    const sro = trk.sroPpm;
    const fin = rotate(clean, totalCfo);
    let mfF, startF, sroPre = null;
    const drift = Math.abs(sro) * 1e-6 * trkBlocks * trkNBlock;
    if (drift > 0.04 && Math.abs(sro) > 5 && trk.coherence >= 0.65) {
      const prePad = Math.min(Math.floor(payOrigin), 256), anchor = Math.floor(payOrigin) - prePad, ratio = 1 + sro * 1e-6;
      let sub = resampleSro(slice(fin, anchor, fin.re.length), ratio);
      const ls = (payOrigin - anchor) / ratio;
      const tp = trackCfoSro(new LazyMF(sub, sps, g.alpha), ls, trkBlocks, trkNData, g.nUw, g.baud);
      totalCfo += tp.fineCfoHz;
      sub = rotate(sub, tp.fineCfoHz);
      mfF = new LazyMF(sub, sps, g.alpha); startF = ls; sroPre = {ratio, postCfo: tp.fineCfoHz};
    } else { mfF = new LazyMF(fin, sps, g.alpha); startF = payOrigin; }
    const raw = sampleSymbols(mfF, startF, g.nUw + trkBlocks * trkNBlock, sps);
    const notched = suppressNarrowbandQrm(raw, narrow);
    // A notch that fired may have hit a data line, not QRM: keep the un-notched stream as a fallback.
    const prep = syms => {
      const hum = cancelHum(syms, trkBlocks, trkNData, g.nUw, g.lPre, g.lPost, g.baud);
      const met = channelMetrics(hum.rx, trkBlocks, trkNData, g.nUw, g.lPre, g.lPost, g.baud);
      return {pay: payStart ? slice(hum.rx, payStart, hum.rx.re.length) : hum.rx, hum, met};
    };
    const preps = [prep(notched.rx)];
    if (notched.notches > 0) preps.push(prep(raw));
    // The wide preamble's symbols for the PRE25 estimate, read only when wanted: from the final matched
    // filter when it reaches back far enough, else from a local window of the final baseband (resampled
    // and derotated as the SRO path did); the first stream's through the same notches.
    const PRE_LEN = 256, preSpan = PRE_LEN * sps;
    let preRaw, preNotched;
    const getPre = (pi, effCoh) => {
      if (narrow || effCoh < 0.96) return null;
      if (preRaw === undefined) {
        preRaw = null;
        if (startF >= preSpan) preRaw = sampleSymbols(mfF, startF - preSpan, PRE_LEN, sps);
        else if (payOrigin >= preSpan) {
          const of = Math.max(0, Math.floor(payOrigin)), lo = Math.max(0, of - (preSpan + 256)), hi = Math.min(fin.re.length, of + 257);
          if (hi > lo) {
            let pb = slice(fin, lo, hi), lp = payOrigin - lo;
            if (sroPre) { pb = rotate(resampleSro(pb, sroPre.ratio), sroPre.postCfo); lp = (payOrigin - lo) / sroPre.ratio; }
            if (lp >= preSpan) preRaw = sampleSymbols(new LazyMF(pb, sps, g.alpha), lp - preSpan, PRE_LEN, sps);
          }
        }
      }
      if (pi === 0 && notched.omegas.length) {
        if (preNotched === undefined) preNotched = preRaw ? applyNarrowbandNotches(preRaw, notched.omegas) : null;
        return preNotched;
      }
      return preRaw;
    };
    const effCohOf = (pi, p) => (pi === 0 && notched.omegas.length ? Math.max(trk.coherence, p.met.coh) : trk.coherence);
    const pre25 = (pi, p, effCoh) => { const ps = getPre(pi, effCoh); return ps ? estimatePreambleWideCir(ps, p.pay, nPay, g.nData, g.nUw) : null; };
    const codec = C.getHarq(gear.rate);
    const nCw = Math.max(1, Math.ceil((hdr.payloadLen + 4) * 8 / codec.kBits)), rv = hdr.rv;
    const per = codec.rvBitLength(rv), total = nCw * per, tag = (rv & 3) + 1;
    const withPrep = p => ({humHz: p.hum.f0, humGainDb: p.hum.gainDb, delaySpreadMs: p.met.tauMs, dopplerCoherence: p.met.coh});
    Object.assign(res, {rv, totalCfoHz: totalCfo, sroPpm: sro, notches: notched.notches}, withPrep(preps[0]));
    const key = [hdr.callsign, hdr.seqNum, hdr.gearId, hdr.payloadLen].join("|");
    const existing = this.soft.get(key);
    if ((rv === 0 || rv === 3) && !existing) {
      for (let pi = 0; pi < preps.length; pi++) {
        const p = preps[pi];
        let d = equalizeAndDecode(p.pay, nPay, pg.nData, pg.nUw, pg.lPre, pg.lPost, gear.modulation, gear.rate, nCw, tag, this.turboPasses, BLANKER.llrClip);
        let u = C.unpackPayloadWithCrc32(C.bitsToBytes(d.bits), hdr.payloadLen);
        // v0.6.1-beta.3: a failed or degraded (EVM + SNR > 2.5 dB) decode tries the PRE25 estimate;
        // a good one gives way only on a band-limited channel, coherent, 1.5 dB better
        const effCoh = effCohOf(pi, p);
        if (!u.ok || d.evmDb + d.snrDb > 2.5) {
          const cir = pre25(pi, p, effCoh);
          if (cir) {
            const alt = equalizeAndDecode(p.pay, nPay, g.nData, g.nUw, g.lPre, g.lPost, gear.modulation, gear.rate, nCw, tag, this.turboPasses, BLANKER.llrClip, undefined, cir);
            const ua = C.unpackPayloadWithCrc32(C.bitsToBytes(alt.bits), hdr.payloadLen);
            if ((ua.ok && !u.ok) || (ua.ok && u.ok && hasBothEdges(d.hProfileDb) && effCoh >= 0.985 && alt.evmDb < d.evmDb - 1.5)) { d = alt; u = ua; }
          }
        }
        if (u.ok) return Object.assign(res, withPrep(p), {payloadOk: true, payload: u.data, harqRvCount: 1, snrDb: d.snrDb, evmDb: d.evmDb,
          eqSymbols: slice(d.eq, 0, 512), hProfileDb: d.hProfileDb, notches: pi === 0 ? notched.notches : 0});
      }
    }
    // Soft combining: each candidate goes into a copy of the entry; the first that passes CRC wins,
    // otherwise the one with the best post-EQ EVM is kept in the HARQ buffer. PRE25 is evaluated only
    // after the UW candidate failed, and beats a failed UW candidate only as in the fast path.
    const {inv} = C.interleaver(total, tag);
    let chosen = null;
    const evalCand = (pi, p, e, isPre, uwBoth, effCoh) => {
      const cws = [];
      for (let c = 0; c < nCw; c++) { const l = new Float64Array(per); for (let i = 0; i < per; i++) l[i] = e.llrs[inv[c * per + i]]; cws.push(l); }
      const entry = existing ? existing.clone() : new C.HarqSoftEntry(hdr.seqNum, hdr.gearId, hdr.payloadLen, gear.rate, nCw);
      entry.addLlrs(rv, cws);
      const dc = entry.decodeCombined(35, BLANKER.llrClip);
      const bits = new Uint8Array(nCw * codec.kBits); dc.info.forEach((bb, c) => bits.set(bb, c * codec.kBits));
      const bytes = C.bitsToBytes(bits), u = C.unpackPayloadWithCrc32(bytes, hdr.payloadLen);
      let better;
      if (!chosen) better = true;
      else if (u.ok) better = !chosen.u.ok;
      else if (chosen.u.ok) better = false;
      else if (isPre && !chosen.isPre) better = uwBoth && effCoh >= 0.985 && e.evmDb < chosen.e.evmDb - 1.5;
      else better = e.evmDb < chosen.e.evmDb;
      if (better) chosen = {pi, p, e, entry, bytes, u, isPre};
      return u.ok;
    };
    for (let pi = 0; pi < preps.length; pi++) {
      const p = preps[pi];
      const e = equalizeToLlrs(p.pay, nPay, pg.nData, pg.nUw, pg.lPre, pg.lPost, gear.modulation, BLANKER.llrClip);
      const uwBoth = hasBothEdges(e.hProfileDb), effCoh = effCohOf(pi, p);
      if (evalCand(pi, p, e, false, uwBoth, effCoh)) break;
      const cir = pre25(pi, p, effCoh);
      if (cir && evalCand(pi, p, equalizeToLlrs(p.pay, nPay, g.nData, g.nUw, g.lPre, g.lPost, gear.modulation, BLANKER.llrClip, cir), true, uwBoth, effCoh)) break;
    }
    const {pi, p, e, entry, bytes, u} = chosen;
    const rvCount = entry.rvCount, next = entry.nextRequestedRv();
    if (u.ok) this.soft.delete(key);
    else {
      if (!this.soft.has(key) && this.soft.size >= this.maxEntries) this.soft.delete(this.soft.keys().next().value);
      this.soft.set(key, entry);
    }
    return Object.assign(res, withPrep(p), {payloadOk: u.ok, payload: u.ok ? u.data : new Uint8Array(0), harqCombined: rvCount > 1,
      harqRvCount: rvCount, nextRvNeeded: u.ok ? 0 : next, snrDb: e.snrDb, evmDb: e.evmDb, hProfileDb: e.hProfileDb,
      notches: pi === 0 ? notched.notches : 0,
      rawDecoded: u.ok ? null : bytes.slice(0, hdr.payloadLen), eqSymbols: slice(e.eq, 0, 512)});
  };

  // ── audio front end (audio_io.usb_audio_to_baseband, general path) ─────
  function resampleFftArbitrary(x, fsIn, fsOut) {
    if (Math.abs(fsIn - fsOut) < 1e-3) return {re: Float64Array.from(x.re), im: Float64Array.from(x.im)};
    const n = x.re.length, pad = Math.min(512, Math.max(64, Math.floor(n / 16)));
    const nIn = n + pad, nOutPad = Math.round(nIn * fsOut / fsIn), nOut = Math.round(n * fsOut / fsIn);
    const xp = cplx(nIn); xp.re.set(x.re); xp.im.set(x.im);
    const X = C.fft(xp, false), Y = cplx(nOutPad);
    const keep = Math.min(nIn, nOutPad), nPos = (keep + 1) >> 1, nNeg = keep - nPos;
    for (let i = 0; i < nPos; i++) { Y.re[i] = X.re[i]; Y.im[i] = X.im[i]; }
    for (let i = 1; i <= nNeg; i++) { Y.re[nOutPad - i] = X.re[nIn - i]; Y.im[nOutPad - i] = X.im[nIn - i]; }
    const y = C.fft(Y, true), s = nOutPad / nIn, out = cplx(nOut);
    for (let i = 0; i < nOut; i++) { out.re[i] = y.re[i] * s; out.im[i] = y.im[i] * s; }
    return out;
  }
  function audioToBaseband(audio, fsAudio, carrierHz) {
    if (fsAudio < 7500) throw new Error("audio rate too low");
    const n = audio.length;
    if (!n) return cplx(0);
    const nFft = nextPow2(n + 512), A = cplx(nFft);
    for (let i = 0; i < n; i++) A.re[i] = audio[i];
    C.fftPow2(A.re, A.im, false);
    for (let k = 1; k < nFft / 2; k++) { A.re[k] *= 2; A.im[k] *= 2; }
    for (let k = nFft / 2 + 1; k < nFft; k++) { A.re[k] = 0; A.im[k] = 0; }
    C.fftPow2(A.re, A.im, true);
    const z = cplx(n), w = -TWO_PI * (carrierHz == null ? C.CARRIER_HZ : carrierHz) / fsAudio;
    for (let i = 0; i < n; i++) {
      const c = Math.cos(w * i), s = Math.sin(w * i);
      z.re[i] = A.re[i] * c - A.im[i] * s; z.im[i] = A.re[i] * s + A.im[i] * c;
    }
    return resampleFftArbitrary(z, fsAudio, FS);
  }

  // Streaming real audio -> complex 19.2 kHz baseband around carrierHz: phase-continuous mix,
  // then one polyphase Kaiser low-pass/resampler at fs*up (96 kHz for 8/16/48 kHz input).
  // Passband +-1400 Hz (wide burst +-1380 Hz), stop from 1620 Hz (the mixed negative-frequency
  // image starts there) at 60 dB. Causal: output lags input by delayAudio audio samples.
  function gcd(a, b) { a = Math.round(a); b = Math.round(b); while (b) { const t = a % b; a = b; b = t; } return a; }
  function BasebandStream(fsAudio, carrierHz) {
    const g = gcd(FS, fsAudio);
    this.fs = fsAudio; this.up = FS / g; this.down = fsAudio / g; this.carrierHz = carrierHz;
    const fHi = fsAudio * this.up, df = 240, A = 60, beta = 0.1102 * (A - 8.7);
    let nt = Math.ceil((A - 7.95) / (2.285 * 2 * Math.PI * df / fHi)) + 1;
    nt += this.up - (nt % this.up); if (!(nt & 1)) nt += this.up; // whole taps per phase, odd length
    const h = C.kaiserLpf(1510 / fHi, nt, beta);
    this.T = nt / this.up;
    this.hp = [];
    for (let p = 0; p < this.up; p++) { const r = new Float64Array(this.T); for (let t = 0; t < this.T; t++) r[t] = h[p + t * this.up] * this.up; this.hp.push(r); }
    this.delayAudio = (nt - 1) / 2 / this.up;
    // input history (mixed, complex) and global counters
    this.xr = new Float64Array(0); this.xi = new Float64Array(0); this.x0 = 0; this.nIn = 0; this.nOut = 0;
    this.w = -TWO_PI * carrierHz / fsAudio;
    this.period = Math.round(fsAudio / gcd(fsAudio, carrierHz)); // carrier phase repeats every period samples
    if (Math.abs(carrierHz - Math.round(carrierHz)) > 1e-9 || this.period > 1 << 20) this.period = 0;
  }
  // push real samples; returns the new complex baseband samples
  BasebandStream.prototype.push = function (a) {
    const n = a.length, keep = this.T + 2, old = this.xr.length - Math.max(0, this.xr.length - keep);
    const xr = new Float64Array(old + n), xi = new Float64Array(old + n);
    xr.set(this.xr.subarray(this.xr.length - old)); xi.set(this.xi.subarray(this.xi.length - old));
    this.x0 = this.nIn - old;
    for (let i = 0; i < n; i++) {
      const k = this.nIn + i, ph = this.period ? (k % this.period) : k;
      const c = Math.cos(this.w * ph), sn = Math.sin(this.w * ph);
      xr[old + i] = a[i] * c; xi[old + i] = a[i] * sn;
    }
    this.nIn += n; this.xr = xr; this.xi = xi;
    // outputs o with floor(o*down/up) <= nIn - 1
    const last = Math.floor(((this.nIn - 1) * this.up) / this.down);
    const cnt = Math.max(0, last - this.nOut + 1), out = cplx(cnt), T = this.T;
    for (let q = 0; q < cnt; q++) {
      const m = (this.nOut + q) * this.down, ph = m % this.up, j = (m - ph) / this.up - this.x0, hp = this.hp[ph];
      let sr = 0, si = 0;
      for (let t = 0; t < T; t++) { const jj = j - t; if (jj < 0) break; sr += hp[t] * xr[jj]; si += hp[t] * xi[jj]; }
      out.re[q] = sr; out.im[q] = si;
    }
    this.nOut += cnt;
    return out;
  };

  // ── channel busy detector (rig_io.ChannelBusyDetector, simplified) ─────
  // Energy-vs-learned-floor voting in the SSB passband; the upstream
  // detector's spectral-flatness and slot learning refinements are reduced to
  // a robust floor tracker plus vote window so LBT never keys over a QSO.
  function BusyDetector(fsAudio, opts) {
    opts = opts || {};
    this.fs = fsAudio; this.block = Math.round(0.1 * fsAudio);
    this.offsetDb = opts.offsetDb || 0; this.votesNeeded = opts.votesNeeded || 5; this.votesWindow = opts.votesWindow || 7;
    this.floor = null; this.acc = 0; this.cnt = 0; this.votes = []; this.hangUntil = 0; this.t = 0; this.lastDb = -120;
    this.recent = [];   // the last 0.5 s of block levels
    this.blk = new Float64Array(this.block);   // the samples of the block going on
  }
  BusyDetector.prototype.push = function (chunk) {
    if (this.exclude) return this.pushExcluding(chunk);
    for (let i = 0; i < chunk.length; i++) {
      this.acc += chunk[i] * chunk[i]; this.blk[this.cnt++] = chunk[i];
      if (this.cnt >= this.block) {
        const meanSq = this.acc / this.cnt;
        this.acc = 0; this.cnt = 0;
        this.onBlock(meanSq);
      }
    }
  };
  BusyDetector.prototype.onBlock = function (meanSq) {
    const db = 10 * Math.log10(meanSq + 1e-20);
    this.t += this.block / this.fs; this.lastDb = db;
    // Digital silence (own TX fed as a gap, a lost packet filled with
    // zeros) is not the band: learning it would sink the floor and make
    // the noise itself look busy afterwards.
    if (db < -100) return;
    if (this.isSquelched(db)) { this.recent = []; this.vote(0); return; }
    // Slow rise, fast fall floor tracker. It falls only to a level that lasted 0.5 s: a radio's
    // audio fades in after its own TX, and its AGC lets the noise back up slowly after a strong
    // burst. Learning that dip put the floor 5-6 dB under the noise, and BUSY then held the next
    // SACK for up to 10 s (on the air 2026-12-24; upstream's busy.rs: agc_settle_until).
    this.recent.push(db);
    if (this.recent.length > 5) this.recent.shift();
    if (this.recent.length < 5) return;
    const lasting = Math.max(...this.recent);
    if (this.floor == null) this.floor = lasting;
    if (lasting < this.floor) this.floor += 0.3 * (lasting - this.floor);
    else if (db > this.floor) this.floor += 0.01 * (db - this.floor);
    this.vote(db > this.floor + 6 + this.offsetDb ? 1 : 0);
  };
  // A closed squelch: 24 dB under the learned noise nothing is left but a little codec hum (upstream
  // #140). Not the band either: the floor holds, or the opening squelch would read as a busy channel.
  // A weak carrier over quiet live noise is no hum: then more than 4 of the ~70 Hz sub-bands are over -110 dBFS.
  BusyDetector.prototype.isSquelched = function (db) {
    if (db >= -58 || this.floor == null || db >= this.floor - 24) return false;
    let n = 1;
    while (n < this.block) n <<= 1;
    const re = new Float64Array(n), im = new Float64Array(n), df = this.fs / n, sub = [];
    let w2 = 0;
    for (let i = 0; i < this.block; i++) { const w = 0.5 - 0.5 * Math.cos(TWO_PI * i / (this.block - 1)); re[i] = this.blk[i] * w; w2 += w * w; }
    C.fftPow2(re, im, false);
    for (let k = Math.ceil(300 / df); k * df <= 2700; k++) {
      const j = Math.floor((k * df - 300) / 70.3);
      sub[j] = (sub[j] || 0) + (re[k] * re[k] + im[k] * im[k]) / (n * w2);
    }
    return sub.filter(p => 10 * Math.log10(p + 1e-18) >= -110).length < 5;
  };
  BusyDetector.prototype.vote = function (hot) {
    this.votes.push(hot);
    if (this.votes.length > this.votesWindow) this.votes.shift();
    if (this.votes.reduce((a, b) => a + b, 0) >= this.votesNeeded) this.hangUntil = this.t + 1.5;
  };
  // v0.6 (ohf-rig busy.rs set_exclude_band_hz): leave an audio band out of BUSY — the OHFD beacons'
  // 2480-2720 Hz in narrow mode. The block's power then comes from a Hann-windowed FFT without the
  // bins that touch the band (scaled so that noise reads as the plain mean square); null = all of it.
  BusyDetector.prototype.setExcludeBand = function (band) {
    const b = band && Number.isFinite(+band[0]) && Number.isFinite(+band[1]) && +band[1] > +band[0] ? [+band[0], +band[1]] : null;
    const key = b ? b.join("-") : "";
    if (key === (this.excludeKey || "")) return;
    this.excludeKey = key; this.exclude = null;
    this.acc = 0; this.cnt = 0; this.clearHang();
    if (!b) return;
    let n = 1;
    while (n < this.block) n <<= 1;
    const df = this.fs / n, half = n >> 1, w = new Float64Array(this.block);
    let w2 = 0;
    for (let i = 0; i < this.block; i++) { w[i] = 0.5 - 0.5 * Math.cos(TWO_PI * i / (this.block - 1)); w2 += w[i] * w[i]; }
    const keep = new Float64Array(half + 1);   // 0 = excluded, else the bin's weight in a one-sided sum
    let kept = 0;
    for (let k = 0; k <= half; k++) {
      const touches = k * df + 0.5 * df >= b[0] && k * df - 0.5 * df <= b[1];
      keep[k] = touches ? 0 : (k === 0 || k === half ? 1 : 2);
      if (keep[k]) kept++;
    }
    if (!kept) return;                 // never leave every bin out
    this.exclude = {band: b, n, w, scale: 1 / (n * w2), keep, re: new Float64Array(n), im: new Float64Array(n)};
  };
  BusyDetector.prototype.pushExcluding = function (chunk) {
    const x = this.exclude;
    for (let i = 0; i < chunk.length; i++) {
      this.blk[this.cnt] = chunk[i];
      x.re[this.cnt++] = chunk[i];
      if (this.cnt < this.block) continue;
      this.cnt = 0;
      for (let j = 0; j < this.block; j++) x.re[j] *= x.w[j];
      x.re.fill(0, this.block); x.im.fill(0);
      C.fftPow2(x.re, x.im, false);
      let p = 0;
      for (let k = 0; k < x.keep.length; k++) if (x.keep[k]) p += x.keep[k] * (x.re[k] * x.re[k] + x.im[k] * x.im[k]);
      this.onBlock(p * x.scale);
    }
  };
  Object.defineProperty(BusyDetector.prototype, "isBusy", {get() { return this.t < this.hangUntil; }});
  BusyDetector.prototype.clearHang = function () { this.hangUntil = 0; this.votes = []; };
  BusyDetector.prototype.resetTransient = function () { this.votes = []; this.acc = 0; this.cnt = 0; };
  Object.defineProperty(BusyDetector.prototype, "excludeBand", {get() { return this.exclude ? this.exclude.band.slice() : null; }});
  BusyDetector.prototype.levels = function () { return {levelDb: this.lastDb, floorDb: this.floor == null ? -120 : this.floor, busy: this.isBusy}; };

  // ── streaming burst detector (rig_io.StreamingBurstDetector) ───────────
  const NARROW_MAX_CADENCE = 0.75;
  // Upstream scans a 0.75 s tail; 0.74 s keeps n2x + L <= 4096 so the CFO bank FFTs are half the size.
  const WIDE_SCAN_SEC = 0.74;
  function StreamingDetector(opts) {
    this.fs = opts.fsAudio; this.carrierHz = opts.carrierHz == null ? C.CARRIER_HZ : opts.carrierHz;
    this.maxCfo = opts.maxCfoHz == null ? 250 : opts.maxCfoHz;
    this.step = Math.max(1, Math.round((opts.scanIntervalSec || 0.25) * this.fs));
    this.everyN = Math.max(1, opts.checkNarrowEvery || 2);
    this.enableWide = opts.enableWide !== false; this.enableNarrow = opts.enableNarrow !== false;
    if (this.enableNarrow) this.everyN = Math.min(this.everyN, Math.max(1, Math.floor(NARROW_MAX_CADENCE / (this.step / this.fs) + 1e-9)));
    this.buf = new Float64Array(0); this.bufStart = 0; this.sinceScan = 0; this.scanCount = 0;
    this.active = false; this.burstStart = 0; this.payStart = 0; this.activeNarrow = false; this.activeCfo = 0;
    this.headerParsed = false; this.headerOk = false; this.targetEnd = 0; this.ignoreBefore = 0;
    this.ssFastChecked = false; this.ssRobustChecked = false;
  }
  StreamingDetector.prototype.reset = function () {
    this.bufStart = Math.max(this.bufStart + this.buf.length, this.ignoreBefore);
    this.buf = new Float64Array(0);
    this.ignoreBefore = this.bufStart; this.sinceScan = 0; this.active = false; this.headerParsed = false;
    this.ssFastChecked = false; this.ssRobustChecked = false;
  };
  // try_early_short_sack (v0.6.1-beta.3): a narrow burst is closed as soon as its first 8 (fast) or
  // 12 (robust) blocks decode as a Compact Narrow Short-SACK, so a data burst right after it on the
  // same slot is not swallowed into its 5.5-s window. Each waveform is tried once a burst.
  StreamingDetector.prototype.tryEarlyShortSack = function (robust) {
    const g = C.modeGeom(true), nBlock = g.nData + g.nUw;
    const nBlk = robust ? C.SHORT_SACK_ROBUST_BLOCKS : C.SHORT_SACK_FAST_BLOCKS;
    const ssEnd = this.payStart + Math.ceil((g.nUw + nBlk * nBlock + 32) / g.baud * this.fs);
    if (this.bufStart + this.buf.length < ssEnd) return false;
    if (robust) this.ssRobustChecked = true; else this.ssFastChecked = true;
    const s0 = Math.max(0, this.burstStart - this.bufStart), s1 = Math.min(this.buf.length, ssEnd - this.bufStart);
    if (s1 <= s0) return false;
    const pad = Math.floor(0.05 * this.fs), seg = new Float64Array(s1 - s0 + 2 * pad);
    seg.set(this.buf.subarray(s0, s1), pad);
    const bb = audioToBaseband(seg, this.fs, this.carrierHz);
    const payBb = ((this.payStart - (this.bufStart + s0)) + pad) * (FS / this.fs);
    const c1 = rotate(bb, this.activeCfo);
    let mf = new LazyMF(c1, g.sps, g.alpha);
    const st = refineEarliestPath(mf, payBb, nBlk, g.nData, g.nUw, g.sps, g.lPre, g.lPost);
    const trk = trackCfoSro(mf, st, nBlk, g.nData, g.nUw, g.baud);
    if (trk.coherence >= 0.70 || Math.abs(trk.fineCfoHz) < 1.2) mf = new LazyMF(rotate(c1, trk.fineCfoHz), g.sps, g.alpha);
    const need = g.nUw + nBlk * nBlock;
    if (!tryDecodeNarrowShortSackSyms(sampleSymbols(mf, st, need, g.sps), robust, 20)) return false;
    this.headerParsed = true; this.headerOk = true; this.header = null;
    this.targetEnd = this.payStart + Math.ceil(((need + 36) / g.baud + 0.06) * this.fs);
    return true;
  };
  StreamingDetector.prototype.append = function (c) {
    const nb = new Float64Array(this.buf.length + c.length); nb.set(this.buf); nb.set(c, this.buf.length); this.buf = nb;
  };
  StreamingDetector.prototype.parseHeaderEnd = function () {
    if (this.activeNarrow) {
      if (!this.ssFastChecked && this.tryEarlyShortSack(false)) return;
      if (!this.ssRobustChecked && this.tryEarlyShortSack(true)) return;
    }
    const g = C.modeGeom(this.activeNarrow), nBlock = g.nData + g.nUw;
    const hdrEnd = this.payStart + Math.ceil((g.nUw + g.hdrBlocks * nBlock + 32) / g.baud * this.fs);
    if (this.bufStart + this.buf.length < hdrEnd) return;
    const s0 = Math.max(0, this.burstStart - this.bufStart), s1 = Math.min(this.buf.length, hdrEnd - this.bufStart);
    const pad = Math.floor(0.05 * this.fs), seg = new Float64Array(s1 - s0 + 2 * pad);
    seg.set(this.buf.subarray(s0, s1), pad);
    const bb = audioToBaseband(seg, this.fs, this.carrierHz);
    let payBb = ((this.payStart - (this.bufStart + s0)) + pad) * (FS / this.fs);
    const tryHdr = (pStart, cfo) => {
      const c1 = rotate(bb, cfo), mf = new LazyMF(c1, g.sps, g.alpha);
      const st = refineEarliestPath(mf, pStart, g.hdrBlocks, g.nData, g.nUw, g.sps, g.lPre, g.lPost);
      const trk = trackCfoSro(mf, st, g.hdrBlocks, g.nData, g.nUw, g.baud);
      let m2 = mf;
      if (trk.coherence >= 0.70 || Math.abs(trk.fineCfoHz) < 1.2) m2 = new LazyMF(rotate(c1, trk.fineCfoHz), g.sps, g.alpha);
      const hs = sampleSymbols(m2, st, g.nUw + g.hdrBlocks * nBlock, g.sps);
      const r = equalizeAndDecode(hs, g.hdrBlocks, g.nData, g.nUw, g.lPre, g.lPost, "pi2_bpsk", "1/4", 1, 0, 2, 20);
      return C.unpackHeader(C.bitsToBytes(r.bits));
    };
    let hdr = tryHdr(payBb, this.activeCfo);
    if (!hdr) {
      const rs = acquirePreamble(bb, this.activeNarrow, this.maxCfo, 24);
      if (rs.detected) {
        payBb = rs.payloadStart;
        this.payStart = (this.bufStart + s0) + Math.round(payBb * (this.fs / FS)) - pad;
        this.activeCfo = rs.cfoHz;
        hdr = tryHdr(payBb, this.activeCfo);
      }
    }
    this.headerParsed = true; this.headerOk = !!hdr; this.header = hdr;
    if (hdr) {
      // the payload blocks at the gear's own geometry (N0..N5: 32/40/48 data symbols)
      const pgear = C.GEARS[hdr.gearId];
      const pg = hdr.isBeacon || hdr.nPayloadBlocks === 0 || !this.activeNarrow || !pgear ? g : C.payloadGeom(pgear);
      const totSyms = g.nUw + g.hdrBlocks * nBlock + hdr.nPayloadBlocks * (pg.nData + pg.nUw) + 36;
      this.targetEnd = this.payStart + Math.ceil((totSyms / g.baud + 0.08) * this.fs);
    } else this.targetEnd = hdrEnd;
  };
  // push audio; shared = {bb, startAbs, carrierHz} optional
  StreamingDetector.prototype.push = function (c, shared, skipIdle) {
    if (!c.length) return [];
    this.append(c);
    this.sinceScan += c.length;
    const out = [];
    if (!this.active) {
      const maxIdle = Math.floor(1.85 * this.fs);
      if (this.buf.length > maxIdle) { const drop = this.buf.length - maxIdle; this.buf = this.buf.slice(drop); this.bufStart += drop; }
    }
    if (this.active) {
      if (!this.headerParsed) this.parseHeaderEnd();
      const curEnd = this.bufStart + this.buf.length;
      if (curEnd >= this.targetEnd) {
        const s0 = Math.max(0, this.burstStart - this.bufStart), s1 = Math.min(this.buf.length, this.targetEnd - this.bufStart);
        const pad = Math.floor(0.1 * this.fs), samples = new Float64Array(s1 - s0 + 2 * pad);
        samples.set(this.buf.subarray(s0, s1), pad);
        out.push({samples, fsHz: this.fs, carrierHz: this.carrierHz, modeHint: this.activeNarrow ? "narrow" : "wide",
          headerPrecheckOk: this.headerOk, header: this.header || null, t: Date.now()});
        this.ignoreBefore = this.targetEnd - Math.floor(0.05 * this.fs);
        const keep = Math.max(0, s1 - Math.floor(0.15 * this.fs));
        this.buf = this.buf.slice(keep); this.bufStart += keep;
        this.active = false; this.headerParsed = false; this.sinceScan = 0;
        this.ssFastChecked = false; this.ssRobustChecked = false;
      }
      return out;
    }
    if (skipIdle) { if (this.sinceScan >= this.step) this.sinceScan = 0; return out; }
    if (this.sinceScan < this.step || this.buf.length < Math.floor(0.45 * this.fs)) return out;
    this.sinceScan = 0; this.scanCount++;
    const doNarrow = this.enableNarrow && (this.scanCount % this.everyN === 0);
    if (!this.enableWide && !doNarrow) return out;
    const wideOnly = this.enableWide && !doNarrow, target = wideOnly ? WIDE_SCAN_SEC : 1.55;
    let bb, scanStart, segLen;
    if (shared && shared.bb && shared.bb.re.length) {
      let src = shared.bb;
      if (wideOnly) { const mx = Math.round(target * FS); if (src.re.length > mx) src = slice(src, src.re.length - mx, src.re.length); }
      const shift = this.carrierHz - shared.carrierHz;
      bb = Math.abs(shift) < 1e-6 ? src : rotate(src, shift);
      segLen = Math.round(bb.re.length * (this.fs / FS));
      scanStart = (this.bufStart + this.buf.length) - segLen - Math.round(shared.delayAudio || 0);
    } else {
      segLen = Math.min(this.buf.length, Math.floor(target * this.fs));
      const off = this.buf.length - segLen;
      bb = audioToBaseband(this.buf.subarray(off), this.fs, this.carrierHz);
      scanStart = this.bufStart + off;
    }
    let sync = null;
    if (this.enableWide) {
      const mx = Math.round(WIDE_SCAN_SEC * FS);
      let bw = bb, trim = 0;
      if (bb.re.length > mx) { bw = slice(bb, bb.re.length - mx, bb.re.length); trim = Math.round((bb.re.length - mx) * (this.fs / FS)); }
      const sw = acquirePreamble(bw, false, this.maxCfo, 28);
      if (sw.detected) { sync = sw; scanStart += trim; }
    }
    if (!sync && doNarrow && segLen >= Math.floor(1.1 * this.fs)) {
      const sn = acquirePreamble(bb, true, this.maxCfo, 28);
      if (sn.detected) sync = sn;
    }
    if (sync) {
      const scale = this.fs / FS, spsM = sync.narrow ? 48 : 8;
      const preStartAbs = scanStart + Math.round((sync.payloadStart - 256 * spsM) * scale);
      const payAbs = scanStart + Math.round(sync.payloadStart * scale), curEnd = this.bufStart + this.buf.length;
      const edge = Math.floor((sync.narrow ? 0.08 : 0.03) * this.fs);
      if (payAbs > curEnd - edge) { if (sync.narrow && this.everyN > 1) this.scanCount--; return out; }
      if (preStartAbs >= this.ignoreBefore) {
        this.active = true; this.headerParsed = false; this.activeNarrow = sync.narrow; this.activeCfo = sync.cfoHz;
        this.ssFastChecked = false; this.ssRobustChecked = false;
        this.burstStart = Math.max(this.bufStart, preStartAbs - Math.floor(0.1 * this.fs));
        this.payStart = payAbs;
        this.targetEnd = payAbs + Math.round((sync.narrow ? 5.5 : 2.2) * this.fs);
        this.parseHeaderEnd();
      }
    }
    return out;
  };

  const DEFAULT_NARROW_SLOTS_HZ = [600, 1150, 1700, 2250];
  // rig_io.MultiSlotBurstDetector: wide at 1500 Hz + 500 Hz slots, one shared baseband per tick.
  function MultiSlotDetector(opts) {
    opts = opts || {};
    this.fs = opts.fsAudio; this.wideHz = opts.wideCarrierHz || C.CARRIER_HZ;
    this.slots = (opts.narrowSlotsHz || []).slice();
    this.step = Math.max(1, Math.round((opts.scanIntervalSec || 0.35) * this.fs));
    this.shared = new Float64Array(0); this.sharedStart = 0; this.sinceScan = 0;
    this.busy = new BusyDetector(this.fs, opts.busy);
    this.bbs = new BasebandStream(this.fs, this.wideHz); this.bb = cplx(0);
    const si = opts.scanIntervalSec || 0.35, maxCfo = opts.maxCfoHz;
    this.dets = [];
    if (!this.slots.length) {
      this.dets.push(new StreamingDetector({fsAudio: this.fs, carrierHz: this.wideHz, maxCfoHz: maxCfo || 250, scanIntervalSec: si, enableWide: opts.enableWide !== false, enableNarrow: true}));
    } else {
      if (opts.enableWide !== false) this.dets.push(new StreamingDetector({fsAudio: this.fs, carrierHz: this.wideHz, maxCfoHz: maxCfo || 250, scanIntervalSec: si, enableWide: true, enableNarrow: false}));
      let ni = 0;
      const addN = hz => { const d = new StreamingDetector({fsAudio: this.fs, carrierHz: hz, maxCfoHz: Math.min(120, maxCfo || 120), scanIntervalSec: si, checkNarrowEvery: 2, enableWide: false, enableNarrow: true}); d.scanCount = ni % d.everyN; ni++; this.dets.push(d); };
      this.slots.forEach(addN);
      if (!this.slots.some(s => Math.abs(s - this.wideHz) <= 50)) addN(this.wideHz);
    }
  }
  Object.defineProperty(MultiSlotDetector.prototype, "isActive", {get() { return this.dets.some(d => d.active); }});
  // where the bursts coming in now are: [{carrierHz, narrow}]
  Object.defineProperty(MultiSlotDetector.prototype, "activeBursts", {get() { return this.dets.filter(d => d.active).map(d => ({carrierHz: d.carrierHz, narrow: d.activeNarrow})); }});
  Object.defineProperty(MultiSlotDetector.prototype, "isChannelBusy", {get() { return this.busy.isBusy; }});
  Object.defineProperty(MultiSlotDetector.prototype, "isBusy", {get() { return this.isActive || this.busy.isBusy; }});
  MultiSlotDetector.prototype.reset = function () {
    this.shared = new Float64Array(0); this.sharedStart = 0; this.sinceScan = 0; this.busy.resetTransient();
    this.bbs = new BasebandStream(this.fs, this.wideHz); this.bb = cplx(0);
    this.dets.forEach(d => { d.reset(); d.bufStart = 0; d.ignoreBefore = 0; });
  };
  MultiSlotDetector.prototype.push = function (chunk, skipIdle) {
    const c = chunk instanceof Float64Array ? chunk : Float64Array.from(chunk);
    if (!c.length) return [];
    // One scan per push: a block longer than a scan step is fed step by step,
    // or a burst inside it would be skipped over.
    if (c.length > this.step) {
      let out = [];
      for (let i = 0; i < c.length; i += this.step) out = out.concat(this.push(c.subarray(i, Math.min(c.length, i + this.step)), skipIdle));
      return out;
    }
    if (skipIdle) this.busy.t += c.length / this.fs;   // own TX: time passes, nothing heard
    else this.busy.push(c);
    const nb = new Float64Array(this.shared.length + c.length); nb.set(this.shared); nb.set(c, this.shared.length); this.shared = nb;
    const maxKeep = Math.floor(1.85 * this.fs);
    if (this.shared.length > maxKeep) { const drop = this.shared.length - maxKeep; this.shared = this.shared.slice(drop); this.sharedStart += drop; }
    this.sinceScan += c.length;
    const nbb = this.bbs.push(c), keepBb = Math.floor(1.85 * FS), oldBb = Math.min(this.bb.re.length, Math.max(0, keepBb - nbb.re.length));
    const bb2 = cplx(oldBb + nbb.re.length);
    bb2.re.set(this.bb.re.subarray(this.bb.re.length - oldBb)); bb2.im.set(this.bb.im.subarray(this.bb.im.length - oldBb));
    bb2.re.set(nbb.re, oldBb); bb2.im.set(nbb.im, oldBb); this.bb = bb2;
    const wideActive = this.dets.some(d => d.active && d.enableWide);
    let shared = null;
    if (!skipIdle && this.shared.length >= Math.floor(0.45 * this.fs)) {
      let anyN = false, anyW = false;
      for (const d of this.dets) {
        if (d.active || d.sinceScan + c.length < d.step) continue;
        if (d.enableWide) anyW = true;
        if (d.enableNarrow && !wideActive && ((d.scanCount + 1) % d.everyN === 0)) anyN = true;
      }
      if (anyW || anyN) {
        const target = anyN ? 1.55 : WIDE_SCAN_SEC, len = Math.min(this.bb.re.length, Math.round(target * FS));
        shared = {bb: slice(this.bb, this.bb.re.length - len, this.bb.re.length), carrierHz: this.wideHz, delayAudio: this.bbs.delayAudio};
        this.sinceScan = 0;
      }
    }
    let out = [];
    for (const d of this.dets) out = out.concat(d.push(c, shared, skipIdle || (wideActive && !d.enableWide)));
    if (this.slots.length && out.length) {
      const activeN = this.dets.filter(d => d.active && d.enableNarrow && !d.enableWide && (!d.headerParsed || d.headerOk)).map(d => d.carrierHz);
      const validN = out.filter(p => p.modeHint === "narrow" && p.headerPrecheckOk).map(p => p.carrierHz).concat(activeN);
      const nBusy = validN.length > 0 || this.dets.some(d => d.active && d.enableNarrow && !d.enableWide);
      out = out.filter(p => !(nBusy && p.modeHint === "wide" && !p.headerPrecheckOk) &&
        !(p.modeHint === "narrow" && !p.headerPrecheckOk && validN.some(f => Math.abs(f - p.carrierHz) > 1)));
    }
    return out;
  };

  return {
    HarqRx, StreamingDetector, MultiSlotDetector, BusyDetector, BasebandStream, DEFAULT_NARROW_SLOTS_HZ,
    acquirePreamble, audioToBaseband, resampleFftArbitrary, refineEarliestPath, trackCfoSro, equalizeAndDecode, equalizeToLlrs,
    estimateUwCirs, channelMetrics, cancelHum, blanker, suppressNarrowbandQrm, applyNarrowbandNotches, headerIsConsistent, expectedPayloadBlocks,
    estimatePreambleWideCir, summarizeHProfileDb, hasBothEdges, tryDecodeNarrowShortSackSyms, resampleSro,
    LazyMF, sampleSymbols, rotate, csolve, cm, median,
  };
}));
