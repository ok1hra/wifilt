// deepcw-net.js — e04's DeepCW v2 narrow network (deepcw-engine
// model_narrow.onnx, the model behind deepcw.cc's pile-up decoder and
// IonoSpotter's CW v4) as one forward pass in plain JavaScript: no ONNX
// Runtime, no WebAssembly, no library. A port of the engine's C kernel
// (src/engine/dcw4_kernel.c + dcw4_encoder.inc, itself a port of SDRIAK's
// deepcw_narrow_fused, bubnikv/sdriak 850a08d) — the same node order:
//  - the front end's QDQ (the input and conv 1's input quantised to uint8,
//    zero point 0, and back), two 3×3 convs, GroupNorm, ReLU;
//  - the projection, LayerNorm, the sinusoidal position code;
//  - 3 macaron Conformer blocks at d 64, the log-softmax head.
// The weights are the engine's own blob (weights/deepcw-v4-narrow.bin,
// served here as deepcw-net.bin; e04's, MIT — its NOTICE beside it).
// Float32 storage, double arithmetic between stores: the log-probs agree
// with the C kernel's to ~1e-5 (gate cw-palette-net, tests/cw-palette-net.js).
//
// Input: a tile [T][3] — per 15 ms frame the magnitudes of the tone's
// 12.5 Hz bin and its two neighbours (normalize() first, as the model was
// trained: noise_q90_log1p). Output: [ceil(T / 2)][42] log-probabilities,
// classes ",./0-9?A-Z" (0..39), the word space (40), the blank (41).
//
// Runs in a page, a Web Worker (deepcw-worker.js) or node (the test).
//
// WIFILT: QRPlog's CW palette (log-cw-panel.js), native builds only (PC,
// Raspberry Pi, Windows: the weights, served as deepcw-net.bin, are 800 KB).
// From IonoSpotter (ok1hra/skimmer-for-linux, commit 8795116 = v0.13.0,
// web/cw/deepcw-net.js, unchanged but for this note; weights/deepcw-v4-narrow.bin, sha256 253ffb73…0dc3). GPL-3.0-or-later.
'use strict';

const DeepCwNet = (() => {
  const ALPHABET = ',./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const SPACE = 40, BLANK = 41, CLASSES = 42, BINS = 3;
  const D = 64, FF = 128, HEADS = 4, HD = 16, LAYERS = 3, DW = 15, FEAT = 24;
  const C0 = 12, C1 = 24, G0 = 6, G1 = 8;
  const MODEL_SHA = 'fc80c4baec72d756af1dbce9b70357a731b0b1a6b8306815bcfc61b6403c46e5';
  const f32 = Math.fround;

  // ---- the blob (tools/deepcw_narrow_extract.py's format) ---------------------------
  function parse(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    const magic = String.fromCharCode(...u8.subarray(0, 8));
    if (magic !== 'DCWNARW1') throw new Error('not a DeepCW narrow fused-weights file');
    if (dv.getUint32(8, true) !== 1) throw new Error('another fused-weights version');
    const count = dv.getUint32(12, true);
    const sha = String.fromCharCode(...u8.subarray(16, 80));
    if (sha !== MODEL_SHA) throw new Error('written from another model file');
    const t = new Map();
    for (let i = 0; i < count; i++) {
      const p = 80 + i * 80;
      let name = '';
      for (let k = 0; k < 48 && u8[p + k]; k++) name += String.fromCharCode(u8[p + k]);
      const dtype = dv.getUint32(p + 48, true), ndim = dv.getUint32(p + 52, true);
      const dims = [0, 1, 2, 3].slice(0, ndim).map((d) => dv.getUint32(p + 56 + 4 * d, true));
      const off = dv.getUint32(p + 72, true), bytes = dv.getUint32(p + 76, true);
      if (off + bytes > buf.byteLength) throw new Error('tensor out of range');
      let data;
      if (dtype === 0) {
        data = new Float32Array(bytes / 4);
        for (let k = 0; k < data.length; k++) data[k] = dv.getFloat32(off + 4 * k, true);
      } else {
        data = new Int8Array(buf.slice(off, off + bytes));
      }
      t.set(name, { dims, data });
    }
    const get = (n, len) => {
      const e = t.get(n);
      if (!e) throw new Error(`no tensor ${n}`);
      if (len != null && e.data.length !== len) throw new Error(`tensor ${n} has another shape`);
      return e.data;
    };
    return get;
  }

  function load(buf) {
    const get = parse(buf);
    const m = { inScale: [0, 0], w: [], gs: [], gb: [], gamma: [], beta: [] };
    const co = [C0, C1], ci = [1, C0], groups = [G0, G1];
    for (let c = 0; c < 2; c++) {
      const P = (s) => `fe${c}.${s}`;
      m.inScale[c] = get(P('in_scale'), 1)[0];
      const w = get(P('w'), co[c] * ci[c] * 9), ws = get(P('w_scale'), co[c]), wz = get(P('w_zp'), co[c]);
      m.gs[c] = get(P('gn_scale'), groups[c]); m.gb[c] = get(P('gn_bias'), groups[c]);
      m.gamma[c] = get(P('gamma'), co[c]); m.beta[c] = get(P('beta'), co[c]);
      // dequantised as DequantizeLinear: [out][in][kt][kf]
      const dq = new Float32Array(co[c] * ci[c] * 9);
      for (let o = 0; o < co[c]; o++) {
        for (let k = 0; k < ci[c] * 9; k++) dq[o * ci[c] * 9 + k] = f32((w[o * ci[c] * 9 + k] - wz[o]) * ws[o]);
      }
      m.w[c] = dq;
    }
    m.proj_w = tr(get('proj.w', FEAT * D), FEAT, D); m.proj_b = get('proj.b', D);
    m.proj_ng = get('proj_norm.g', D); m.proj_nb = get('proj_norm.b', D);
    const freq = get('pe.freq', D / 2);
    m.freq = freq;
    m.layer = [];
    for (let l = 0; l < LAYERS; l++) {
      const P = (s) => `l${l}.${s}`;
      m.layer.push({
        ffn1: [get(P('ffn1.norm.g'), D), get(P('ffn1.norm.b'), D), tr(get(P('ffn1.w1'), D * FF), D, FF), get(P('ffn1.b1'), FF),
               tr(get(P('ffn1.w2'), FF * D), FF, D), get(P('ffn1.b2'), D)],
        ffn2: [get(P('ffn2.norm.g'), D), get(P('ffn2.norm.b'), D), tr(get(P('ffn2.w1'), D * FF), D, FF), get(P('ffn2.b1'), FF),
               tr(get(P('ffn2.w2'), FF * D), FF, D), get(P('ffn2.b2'), D)],
        attn_ng: get(P('attn_norm.g'), D), attn_nb: get(P('attn_norm.b'), D),
        qkv_w: tr(get(P('qkv.w'), D * 3 * D), D, 3 * D), qkv_b: get(P('qkv.b'), 3 * D),
        out_w: tr(get(P('out.w'), D * D), D, D), out_b: get(P('out.b'), D),
        conv_ng: get(P('conv.norm.g'), D), conv_nb: get(P('conv.norm.b'), D),
        pwin_w: tr(get(P('pw_in.w'), D * FF), D, FF), pwin_b: get(P('pw_in.b'), FF),
        dw_w: get(P('dw.w'), DW * D), dw_b: get(P('dw.b'), D),
        pwout_w: tr(get(P('pw_out.w'), D * D), D, D), pwout_b: get(P('pw_out.b'), D),
        final_ng: get(P('final_norm.g'), D), final_nb: get(P('final_norm.b'), D),
      });
    }
    m.out_ng = get('out_norm.g', D); m.out_nb = get('out_norm.b', D);
    m.cls_w = tr(get('cls.w', D * CLASSES), D, CLASSES); m.cls_b = get('cls.b', CLASSES);
    m.pe = new Float32Array(0);
    return m;
  }

  // the position code for T1 rows: pe[t][2i] = sin(t·f_i), pe[t][2i+1] = cos (the angle in float)
  function peFor(m, T1) {
    if (m.pe.length >= T1 * D) return m.pe;
    const pe = new Float32Array(Math.max(T1, 512) * D);
    for (let t = 0; t < pe.length / D; t++) {
      for (let i = 0; i < D / 2; i++) {
        const a = f32(t * m.freq[i]);
        pe[t * D + 2 * i] = Math.sin(a);
        pe[t * D + 2 * i + 1] = Math.cos(a);
      }
    }
    m.pe = pe;
    return pe;
  }

  // ---- the front end ------------------------------------------------------------------
  // QuantizeLinear + DequantizeLinear, uint8, zero point 0: round half to even
  function qdq(x, s) {
    const v = x / s;
    let q = Math.round(v);
    if (q - v === 0.5 && (q & 1)) q -= 1;            // a tie goes to the even one
    q = q < 0 ? 0 : q > 255 ? 255 : q;
    return q * s;
  }
  // GroupNorm (as InstanceNormalization) + gamma, beta + ReLU, x planar [C][W]
  function groupNormRelu(x, W, C, G, gs, gb, gamma, beta) {
    const per = C / G, n = W * per;
    for (let g = 0; g < G; g++) {
      const o = g * n;
      let s = 0;
      for (let i = 0; i < n; i++) s += x[o + i];
      const mean = f32(s / n);
      let sq = 0;
      for (let i = 0; i < n; i++) { const d = f32(x[o + i] - mean); sq += f32(d * d); }
      const inv = f32(1 / Math.sqrt(f32(sq / n) + 1e-5));
      const cs = f32(inv * gs[g]), sh = f32(gb[g] - f32(mean * cs));
      for (let c = g * per; c < (g + 1) * per; c++) {
        const r = c * W;
        for (let i = 0; i < W; i++) {
          let y = f32(f32(x[r + i] * cs) + sh);
          y = f32(f32(y * gamma[c]) + beta[c]);
          x[r + i] = y > 0 ? y : 0;
        }
      }
    }
  }
  function frontEnd(m, tile, T) {
    const T1 = (T + 1) >> 1, R0 = T1 * 2;
    const xq = new Float32Array(T * BINS);
    for (let i = 0; i < xq.length; i++) xq[i] = qdq(tile[i], m.inScale[0]);
    // conv 0: 1 → 12, 3×3, stride (2, 2), pad 1 → planar [12][T1·2]
    const p0 = new Float32Array(C0 * R0), w0 = m.w[0];
    for (let t = 0; t < T1; t++) {
      for (let fo = 0; fo < 2; fo++) {
        const r = t * 2 + fo;
        for (let c = 0; c < C0; c++) {
          let acc = 0;
          for (let dt = 0; dt < 3; dt++) {
            const ti = 2 * t + dt - 1;
            if (ti < 0 || ti >= T) continue;
            for (let df = 0; df < 3; df++) {
              const fi = 2 * fo + df - 1;
              if (fi < 0 || fi >= BINS) continue;
              acc += xq[ti * BINS + fi] * w0[c * 9 + dt * 3 + df];
            }
          }
          p0[c * R0 + r] = acc;
        }
      }
    }
    groupNormRelu(p0, R0, C0, G0, m.gs[0], m.gb[0], m.gamma[0], m.beta[0]);
    // QDQ, then conv 1: 12 → 24, 3×3, stride (1, 2), pad 1 → planar [24][T1]
    const c0 = new Float32Array(R0 * C0);                // [T1][2][12]
    for (let r = 0; r < R0; r++) for (let c = 0; c < C0; c++) c0[r * C0 + c] = qdq(p0[c * R0 + r], m.inScale[1]);
    const p1 = new Float32Array(C1 * T1), w1 = m.w[1];
    for (let t = 0; t < T1; t++) {
      for (let o = 0; o < C1; o++) {
        let acc = 0;
        for (let i = 0; i < C0; i++) {
          for (let dt = 0; dt < 3; dt++) {
            const ti = t + dt - 1;
            if (ti < 0 || ti >= T1) continue;
            // output frequency 0 of 1 is centred on input 0 of 2: tap kf reads input kf − 1
            const wb = ((o * C0 + i) * 3 + dt) * 3;
            acc += c0[(ti * 2) * C0 + i] * w1[wb + 1] + c0[(ti * 2 + 1) * C0 + i] * w1[wb + 2];
          }
        }
        p1[o * T1 + t] = acc;
      }
    }
    groupNormRelu(p1, T1, C1, G1, m.gs[1], m.gb[1], m.gamma[1], m.beta[1]);
    const feat = new Float32Array(T1 * C1);
    for (let t = 0; t < T1; t++) for (let c = 0; c < C1; c++) feat[t * C1 + c] = p1[c * T1 + t];
    return feat;
  }

  // ---- the encoder --------------------------------------------------------------------
  const sigm = (v) => 1 / (1 + Math.exp(-v));
  // Y[M][N] (+)= (X[M][K] W[K][N] + b) · scale; mode 0 store, 1 SiLU, 2
  // residual. W comes transposed (tr(): [N][K]), so each output is one dot
  // product in a local — the fastest loop a JavaScript engine runs.
  function gemm(X, M, K, WT, N, b, Y, mode, scale) {
    const K4 = K & ~3;
    for (let r = 0; r < M; r++) {
      const xo = r * K, yo = r * N;
      for (let n = 0; n < N; n++) {
        const wo = n * K;
        let s0 = 0, s1 = 0, s2 = 0, s3 = 0, k = 0;
        for (; k < K4; k += 4) {
          s0 += X[xo + k] * WT[wo + k];
          s1 += X[xo + k + 1] * WT[wo + k + 1];
          s2 += X[xo + k + 2] * WT[wo + k + 2];
          s3 += X[xo + k + 3] * WT[wo + k + 3];
        }
        for (; k < K; k++) s0 += X[xo + k] * WT[wo + k];
        const v = f32(f32((s0 + s1) + (s2 + s3)) + b[n]);
        if (mode === 0) Y[yo + n] = v;
        else if (mode === 1) Y[yo + n] = v * sigm(v);
        else Y[yo + n] = f32(Y[yo + n] + f32(v * scale));
      }
    }
  }
  // [K][N] → [N][K]
  function tr(w, K, N) {
    const t = new Float32Array(K * N);
    for (let k = 0; k < K; k++) for (let n = 0; n < N; n++) t[n * K + k] = w[k * N + n];
    return t;
  }
  function layerNorm(x, M, g, b, y) {
    for (let r = 0; r < M; r++) {
      const o = r * D;
      let s = 0;
      for (let c = 0; c < D; c++) s += x[o + c];
      const mean = f32(s / D);
      let s2 = 0;
      for (let c = 0; c < D; c++) { const d = x[o + c] - mean; s2 += d * d; }
      const inv = 1 / Math.sqrt(f32(s2 / D) + 1e-5);
      for (let c = 0; c < D; c++) y[o + c] = (x[o + c] - mean) * inv * g[c] + b[c];
    }
  }
  // multi-head self-attention, no mask: qkv [T1][192] → out [T1][64]; a
  // head's keys and values copied out contiguous first (kt, vh)
  function attention(qkv, T1, out) {
    const sc = new Float64Array(T1), kh = new Float32Array(T1 * HD), vh = new Float32Array(T1 * HD);
    const q = new Float32Array(HD), acc = new Float64Array(HD);
    for (let h = 0; h < HEADS; h++) {
      for (let j = 0; j < T1; j++) {
        for (let d = 0; d < HD; d++) {
          kh[j * HD + d] = qkv[j * 3 * D + D + h * HD + d];
          vh[j * HD + d] = qkv[j * 3 * D + 2 * D + h * HD + d];
        }
      }
      for (let i = 0; i < T1; i++) {
        for (let d = 0; d < HD; d++) q[d] = qkv[i * 3 * D + h * HD + d] * 0.25;   // exact: a power of 2
        let mx = -Infinity;
        for (let j = 0, ko = 0; j < T1; j++, ko += HD) {
          let s = 0;
          for (let d = 0; d < HD; d++) s += q[d] * kh[ko + d];
          sc[j] = s;
          if (s > mx) mx = s;
        }
        let sum = 0;
        acc.fill(0);
        for (let j = 0, vo = 0; j < T1; j++, vo += HD) {
          const e = Math.exp(sc[j] - mx);
          sum += e;
          for (let d = 0; d < HD; d++) acc[d] += e * vh[vo + d];
        }
        const inv = 1 / sum, oo = i * D + h * HD;
        for (let d = 0; d < HD; d++) out[oo + d] = acc[d] * inv;
      }
    }
  }
  function ffn(h, T1, p, y, big) {
    layerNorm(h, T1, p[0], p[1], y);
    gemm(y, T1, D, p[2], FF, p[3], big, 1, 1);
    gemm(big, T1, FF, p[4], D, p[5], h, 2, 0.5);
  }
  function encode(m, feat, T1) {
    const pe = peFor(m, T1);
    const h = new Float32Array(T1 * D), y = new Float32Array(T1 * D), z = new Float32Array(T1 * D);
    const big = new Float32Array(T1 * 3 * D);
    gemm(feat, T1, FEAT, m.proj_w, D, m.proj_b, h, 0, 1);
    layerNorm(h, T1, m.proj_ng, m.proj_nb, h);
    for (let i = 0; i < T1 * D; i++) h[i] += pe[i];
    for (const L of m.layer) {
      ffn(h, T1, L.ffn1, y, big);
      layerNorm(h, T1, L.attn_ng, L.attn_nb, y);
      gemm(y, T1, D, L.qkv_w, 3 * D, L.qkv_b, big, 0, 1);
      attention(big, T1, z);
      gemm(z, T1, D, L.out_w, D, L.out_b, h, 2, 1);
      layerNorm(h, T1, L.conv_ng, L.conv_nb, y);
      gemm(y, T1, D, L.pwin_w, FF, L.pwin_b, big, 0, 1);
      for (let t = 0; t < T1; t++) {                   // GLU
        for (let c = 0; c < D; c++) z[t * D + c] = big[t * FF + c] * sigm(big[t * FF + D + c]);
      }
      const half = DW >> 1;                            // depthwise conv k 15, pad 7, SiLU
      for (let t = 0; t < T1; t++) {
        for (let c = 0; c < D; c++) {
          let a = 0;
          for (let j = 0; j < DW; j++) {
            const ti = t + j - half;
            if (ti >= 0 && ti < T1) a += z[ti * D + c] * L.dw_w[j * D + c];
          }
          const v = f32(f32(a) + L.dw_b[c]);
          y[t * D + c] = v * sigm(v);
        }
      }
      gemm(y, T1, D, L.pwout_w, D, L.pwout_b, h, 2, 1);
      ffn(h, T1, L.ffn2, y, big);
      layerNorm(h, T1, L.final_ng, L.final_nb, h);
    }
    layerNorm(h, T1, m.out_ng, m.out_nb, h);
    const logits = new Float32Array(T1 * CLASSES);
    gemm(h, T1, D, m.cls_w, CLASSES, m.cls_b, logits, 0, 1);
    return logits;
  }

  // tile [T][3] → logp [ceil(T/2)][42]
  function run(m, tile, T) {
    const T1 = (T + 1) >> 1;
    if (!T) return new Float32Array(0);
    const logits = encode(m, frontEnd(m, tile, T), T1);
    for (let t = 0; t < T1; t++) {
      const o = t * CLASSES;
      let mx = -Infinity;
      for (let k = 0; k < CLASSES; k++) mx = Math.max(mx, logits[o + k]);
      let s = 0;
      for (let k = 0; k < CLASSES; k++) s += Math.exp(logits[o + k] - mx);
      const ls = Math.log(s);
      for (let k = 0; k < CLASSES; k++) logits[o + k] = logits[o + k] - mx - ls;
    }
    return logits;
  }

  // noise_q90_log1p over the whole tile, in place (as the model was trained)
  function normalize(x) {
    const n = x.length;
    if (!n) return x;
    const s = Float32Array.from(x).sort();
    const q = s[Math.floor(0.9 * (n - 1))], peak = s[n - 1];
    const noise = Math.max(q / Math.sqrt(-2 * Math.log(1 - 0.9)), peak * 1e-3, 1e-5);
    for (let i = 0; i < n; i++) x[i] = Math.log1p(x[i] / noise);
    return x;
  }

  // CTC greedy: the characters with their first and last frame and their
  // probability (the best frame's), the word space as ' '
  function greedy(logp, T1) {
    const out = [];
    let prev = BLANK;
    for (let t = 0; t < T1; t++) {
      const o = t * CLASSES;
      let best = 0;
      for (let k = 1; k < CLASSES; k++) if (logp[o + k] > logp[o + best]) best = k;
      if (best !== BLANK && best === prev) {
        const c = out[out.length - 1];
        c.end = t;
        c.p = Math.max(c.p, Math.exp(logp[o + best]));
      } else if (best !== BLANK) {
        out.push({ ch: best === SPACE ? ' ' : ALPHABET[best], start: t, end: t, p: Math.exp(logp[o + best]) });
      }
      prev = best;
    }
    return out;
  }

  // ---- the audio's spectrum, frame by frame ---------------------------------------------
  // e04's front end (web-deep-cw-decoder: an 80 ms Hann window, a 15 ms hop,
  // 12.5 Hz bins — fft 256 / hop 48 at 3200 Hz) at the waterfall's 8 kHz:
  // 640 samples a window, 120 a hop. Only the bins asked for (lo..hi, whole
  // 12.5 Hz bins), each a direct DFT sum — a few dozen of them cost less
  // than an FFT of all 321. push() returns the frames it completed, each a
  // Float32Array of magnitudes (bin lo first).
  const RATE = 8000, WIN = 640, HOP = 120, BIN_HZ = RATE / WIN;
  function frames(lo, hi) {
    const nb = hi - lo + 1;
    const cs = new Float32Array(nb * WIN), sn = new Float32Array(nb * WIN);
    for (let b = 0; b < nb; b++) {
      for (let i = 0; i < WIN; i++) {
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / WIN));
        const a = (-2 * Math.PI * (lo + b) * i) / WIN;
        cs[b * WIN + i] = w * Math.cos(a);
        sn[b * WIN + i] = w * Math.sin(a);
      }
    }
    const buf = new Float32Array(WIN * 4);
    let n = 0;                                         // samples held (from buf[0])
    return {
      lo, hi,
      reset() { n = 0; },
      push(x) {
        const done = [];
        let k = 0;
        while (k < x.length) {
          const take = Math.min(x.length - k, buf.length - n);
          buf.set(x.subarray(k, k + take), n);
          n += take; k += take;
          let at = 0;
          while (n - at >= WIN) {
            const mag = new Float32Array(nb);
            for (let b = 0; b < nb; b++) {
              let re = 0, im = 0;
              const o = b * WIN;
              for (let i = 0; i < WIN; i++) { const v = buf[at + i]; re += v * cs[o + i]; im += v * sn[o + i]; }
              mag[b] = Math.sqrt(re * re + im * im);
            }
            done.push(mag);
            at += HOP;
          }
          if (at) { buf.copyWithin(0, at, n); n -= at; }
        }
        return done;
      },
    };
  }

  return { load, run, normalize, greedy, frames, ALPHABET, SPACE, BLANK, CLASSES, BINS, RATE, WIN, HOP, BIN_HZ };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = DeepCwNet;
