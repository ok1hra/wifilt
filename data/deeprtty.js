// deeprtty.js — e04's DeepRTTY (e04/DeepRTTY model.onnx, MIT) in plain
// JavaScript: the network, its input from 8 kHz RX audio, and e04's stream
// read-out. No ONNX Runtime, no WebAssembly, no library. In WIFILT it is DEC 2
// of the RTTY page and of QRPlog's RTTY palette on the native builds
// (deeprtty-stream.js, deeprtty-worker.js); the ESP32 has no room for it.
//
//  - the network: a port of the engine's C forward pass (src/engine/
//    drtty_kernel.c + conformer.inc) — the QDQ front end (conv 1→24 stride
//    (2, 2), 24→48 stride (1, 2), GroupNorm 8, ReLU; 13 bins → 7 → 4), the
//    projection to 144, LayerNorm, the position code, 4 macaron Conformer
//    blocks (4 heads of 36, q and k each scaled by 1/√6), the log-softmax
//    over 33 classes (ITA2 codes 0..31, the blank 32). The weights are the
//    engine's blob (deeprtty.bin, sha256 f40416f1…; e04's, MIT — see
//    THIRD-PARTY-NOTICES.txt). Float32 storage, double
//    arithmetic between stores: within 1e-4 of ONNX Runtime's probabilities
//    (gate rtty-palette-net).
//  - its input: the audio (the tuned frequency at a 600 Hz tone, the mark
//    85 Hz above it on a normal station) mixed to the pair's centre and cut
//    to complex 800 S/s, then the engine's front end (drtty_front.c): a
//    periodic Hann of 24 every 6 samples (7.5 ms), the 13 bins of 25 Hz
//    around the centre, laid out as the model wants them (the mark low).
//  - the read-out: rtty_stream.py's greedy CTC tokens, OverlapMerger and
//    the ITA2 decoder (drtty_merge.c).
//
// Runs in a page, a Web Worker (deeprtty-worker.js) or node
// (tools/deeprtty-net-test.js).
//
// From IonoSpotter (ok1hra/skimmer-for-linux, commit 35ac470,
// web/drtty/deeprtty.js), unchanged below this header. GPL-3.0-or-later.
'use strict';

const DeepRtty = (() => {
  const CLASSES = 33, BLANK = 32, BINS = 13;
  const D = 144, FF = 288, HEADS = 4, HD = 36, LAYERS = 4, DW = 15;
  const C0 = 24, C1 = 48, G = 8, F0 = 7, F1 = 4, FEAT = C1 * F1;
  const QK = Math.fround(0.40824829046386301637);   // 36^-1/4, on q and on k
  const MODEL_SHA = '0a77a50dbb08f17ff62643e6c91312e153e4d2b086c79303ef79ae1581b6c8e6';
  const OUT_HOP = 48, MODEL_RATE = 3200;            // a CTC frame: 48 model samples, 15 ms
  const f32 = Math.fround;

  // ---- the blob (tools/deeprtty_extract.py) -------------------------------------
  function parse(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    const magic = String.fromCharCode(...u8.subarray(0, 8));
    if (magic !== 'DRTTYNN1') throw new Error('not a DeepRTTY weights file');
    if (dv.getUint32(8, true) !== 1) throw new Error('another weights version');
    const count = dv.getUint32(12, true);
    if (String.fromCharCode(...u8.subarray(16, 80)) !== MODEL_SHA) throw new Error('written from another model file');
    const t = new Map();
    for (let i = 0; i < count; i++) {
      const p = 80 + i * 80;
      let name = '';
      for (let k = 0; k < 48 && u8[p + k]; k++) name += String.fromCharCode(u8[p + k]);
      const dtype = dv.getUint32(p + 48, true), off = dv.getUint32(p + 72, true), bytes = dv.getUint32(p + 76, true);
      if (off + bytes > buf.byteLength) throw new Error('tensor out of range');
      let data;
      if (dtype === 0) {
        data = new Float32Array(bytes / 4);
        for (let k = 0; k < data.length; k++) data[k] = dv.getFloat32(off + 4 * k, true);
      } else {
        data = new Int8Array(buf.slice(off, off + bytes));
      }
      t.set(name, data);
    }
    return (n, len) => {
      const e = t.get(n);
      if (!e) throw new Error(`no tensor ${n}`);
      if (len != null && e.length !== len) throw new Error(`tensor ${n} has another shape`);
      return e;
    };
  }
  // [K][N] → [N][K], as doubles (no float32 → double conversion in the inner loops)
  function tr(w, K, N) {
    const t = new Float64Array(K * N);
    for (let k = 0; k < K; k++) for (let n = 0; n < N; n++) t[n * K + k] = w[k * N + n];
    return t;
  }

  function load(buf) {
    const get = parse(buf);
    const m = { inScale: [0, 0], w: [], gs: [], gb: [], gamma: [], beta: [] };
    const co = [C0, C1], ci = [1, C0];
    for (let c = 0; c < 2; c++) {
      const P = (s) => `fe${c}.${s}`;
      m.inScale[c] = get(P('in_scale'), 1)[0];
      const w = get(P('w'), co[c] * ci[c] * 9), ws = get(P('w_scale'), co[c]), wz = get(P('w_zp'), co[c]);
      m.gs[c] = get(P('gn_scale'), G); m.gb[c] = get(P('gn_bias'), G);
      m.gamma[c] = get(P('gamma'), co[c]); m.beta[c] = get(P('beta'), co[c]);
      const dq = new Float32Array(co[c] * ci[c] * 9);         // [out][in][kt][kf]
      for (let o = 0; o < co[c]; o++) {
        for (let k = 0; k < ci[c] * 9; k++) dq[o * ci[c] * 9 + k] = f32((w[o * ci[c] * 9 + k] - wz[o]) * ws[o]);
      }
      m.w[c] = dq;
    }
    m.proj_w = tr(get('proj.w', FEAT * D), FEAT, D); m.proj_b = get('proj.b', D);
    m.proj_ng = get('proj_norm.g', D); m.proj_nb = get('proj_norm.b', D);
    m.freq = get('pe.freq', D / 2);
    m.layer = [];
    for (let l = 0; l < LAYERS; l++) {
      const P = (s) => `l${l}.${s}`;
      const ffn = (k) => [get(P(`${k}.norm.g`), D), get(P(`${k}.norm.b`), D), tr(get(P(`${k}.w1`), D * FF), D, FF),
        get(P(`${k}.b1`), FF), tr(get(P(`${k}.w2`), FF * D), FF, D), get(P(`${k}.b2`), D)];
      m.layer.push({
        ffn1: ffn('ffn1'), ffn2: ffn('ffn2'),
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

  function peFor(m, T1) {
    if (m.pe.length >= T1 * D) return m.pe;
    const pe = new Float32Array(Math.max(T1, 1024) * D);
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

  // ---- the front end ------------------------------------------------------------
  function qdq(x, s) {
    const v = x / s;
    let q = Math.round(v);
    if (q - v === 0.5 && (q & 1)) q -= 1;              // a tie to the even one
    q = q < 0 ? 0 : q > 255 ? 255 : q;
    return q * s;
  }
  function groupNormRelu(x, W, C, gs, gb, gamma, beta) {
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
    const T1 = (T + 1) >> 1, R0 = T1 * F0, R1 = T1 * F1;
    const xq = new Float32Array(T * BINS);
    for (let i = 0; i < xq.length; i++) xq[i] = qdq(tile[i], m.inScale[0]);
    // conv 0: 1 → 24, 3×3, stride (2, 2), pad 1 → planar [24][T1·7]
    const p0 = new Float32Array(C0 * R0), w0 = m.w[0];
    for (let t = 0; t < T1; t++) {
      for (let fo = 0; fo < F0; fo++) {
        const r = t * F0 + fo;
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
    groupNormRelu(p0, R0, C0, m.gs[0], m.gb[0], m.gamma[0], m.beta[0]);
    const c0 = new Float32Array(R0 * C0);                // [T1][7][24], QDQ
    for (let r = 0; r < R0; r++) for (let c = 0; c < C0; c++) c0[r * C0 + c] = qdq(p0[c * R0 + r], m.inScale[1]);
    // conv 1: 24 → 48, 3×3, stride (1, 2), pad 1 → planar [48][T1·4]
    const p1 = new Float32Array(C1 * R1), w1 = m.w[1];
    for (let t = 0; t < T1; t++) {
      for (let fo = 0; fo < F1; fo++) {
        for (let o = 0; o < C1; o++) {
          let acc = 0;
          for (let dt = 0; dt < 3; dt++) {
            const ti = t + dt - 1;
            if (ti < 0 || ti >= T1) continue;
            for (let df = 0; df < 3; df++) {
              const fi = 2 * fo + df - 1;
              if (fi < 0 || fi >= F0) continue;
              const src = (ti * F0 + fi) * C0, wb = o * C0 * 9 + dt * 3 + df;
              for (let i = 0; i < C0; i++) acc += c0[src + i] * w1[wb + i * 9];
            }
          }
          p1[o * R1 + t * F1 + fo] = acc;
        }
      }
    }
    groupNormRelu(p1, R1, C1, m.gs[1], m.gb[1], m.gamma[1], m.beta[1]);
    const feat = new Float64Array(T1 * FEAT);           // c · 4 + f
    for (let t = 0; t < T1; t++) {
      for (let c = 0; c < C1; c++) for (let f = 0; f < F1; f++) feat[t * FEAT + c * F1 + f] = p1[c * R1 + t * F1 + f];
    }
    return feat;
  }

  // ---- the encoder ------------------------------------------------------------------
  const sigm = (v) => 1 / (1 + Math.exp(-v));
  // Y[M][N] (+)= (X[M][K] W[K][N] + b) · scale; mode 0 store, 1 SiLU, 2
  // residual. W comes transposed ([N][K], doubles); four output columns a
  // pass share each load of X's row.
  function gemm(X, M, K, WT, N, b, Y, mode, scale) {
    const N4 = N & ~3;
    for (let r = 0; r < M; r++) {
      const xo = r * K, yo = r * N;
      let n = 0;
      for (; n < N4; n += 4) {
        const w0 = n * K, w1 = w0 + K, w2 = w1 + K, w3 = w2 + K;
        let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
        for (let k = 0; k < K; k++) {
          const x = X[xo + k];
          s0 += x * WT[w0 + k];
          s1 += x * WT[w1 + k];
          s2 += x * WT[w2 + k];
          s3 += x * WT[w3 + k];
        }
        out(Y, yo + n, f32(f32(s0) + b[n]), mode, scale);
        out(Y, yo + n + 1, f32(f32(s1) + b[n + 1]), mode, scale);
        out(Y, yo + n + 2, f32(f32(s2) + b[n + 2]), mode, scale);
        out(Y, yo + n + 3, f32(f32(s3) + b[n + 3]), mode, scale);
      }
      for (; n < N; n++) {
        const wo = n * K;
        let s0 = 0;
        for (let k = 0; k < K; k++) s0 += X[xo + k] * WT[wo + k];
        out(Y, yo + n, f32(f32(s0) + b[n]), mode, scale);
      }
    }
  }
  function out(Y, i, v, mode, scale) {
    if (mode === 0) Y[i] = v;
    else if (mode === 1) Y[i] = v * sigm(v);
    else Y[i] = f32(Y[i] + f32(v * scale));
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
  // multi-head self-attention, no mask: qkv [T1][432] → out [T1][144]. A
  // head's keys and values transposed ([d][j], as the C kernel's kt), so
  // the inner loops run along the T1 keys; two queries a pass share each
  // key row.
  function attention(qkv, T1, out) {
    const kt = new Float64Array(HD * T1), vt = new Float64Array(HD * T1);
    const s0 = new Float64Array(T1), s1 = new Float64Array(T1);
    const q0 = new Float64Array(HD), q1 = new Float64Array(HD);
    const soft = (sc) => {
      let mx = -Infinity;
      for (let j = 0; j < T1; j++) if (sc[j] > mx) mx = sc[j];
      let sum = 0;
      for (let j = 0; j < T1; j++) { const e = Math.exp(sc[j] - mx); sc[j] = e; sum += e; }
      return 1 / sum;
    };
    for (let h = 0; h < HEADS; h++) {
      for (let j = 0; j < T1; j++) {
        const o = j * 3 * D + h * HD;
        for (let d = 0; d < HD; d++) {
          kt[d * T1 + j] = f32(qkv[o + D + d] * QK);
          vt[d * T1 + j] = qkv[o + 2 * D + d];
        }
      }
      for (let i = 0; i < T1; i += 2) {
        const two = i + 1 < T1;
        for (let d = 0; d < HD; d++) {
          q0[d] = f32(qkv[i * 3 * D + h * HD + d] * QK);
          q1[d] = two ? f32(qkv[(i + 1) * 3 * D + h * HD + d] * QK) : 0;
        }
        s0.fill(0); s1.fill(0);
        for (let d = 0; d < HD; d++) {
          const a = q0[d], b = q1[d], ko = d * T1;
          for (let j = 0; j < T1; j++) { const k = kt[ko + j]; s0[j] += a * k; s1[j] += b * k; }
        }
        const i0 = soft(s0), i1 = two ? soft(s1) : 0;
        const o0 = i * D + h * HD, o1 = o0 + D;
        for (let d = 0; d < HD; d++) {
          const vo = d * T1;
          let a = 0, b = 0;
          for (let j = 0; j < T1; j++) { const v = vt[vo + j]; a += s0[j] * v; b += s1[j] * v; }
          out[o0 + d] = a * i0;
          if (two) out[o1 + d] = b * i1;
        }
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
    const h = new Float64Array(T1 * D), y = new Float64Array(T1 * D), z = new Float64Array(T1 * D);
    const big = new Float64Array(T1 * 3 * D);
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
      for (let t = 0; t < T1; t++) {                       // GLU
        for (let c = 0; c < D; c++) z[t * D + c] = big[t * FF + c] * sigm(big[t * FF + D + c]);
      }
      const half = DW >> 1;                                // depthwise k 15, pad 7, SiLU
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

  // tile [T][13] → logp [ceil(T/2)][33]
  function run(m, tile, T) {
    const T1 = (T + 1) >> 1;
    if (!T) return new Float32Array(0);
    const lp = encode(m, frontEnd(m, tile, T), T1);
    for (let t = 0; t < T1; t++) {
      const o = t * CLASSES;
      let mx = -Infinity;
      for (let k = 0; k < CLASSES; k++) mx = Math.max(mx, lp[o + k]);
      let s = 0;
      for (let k = 0; k < CLASSES; k++) s += Math.exp(lp[o + k] - mx);
      const ls = Math.log(s);
      for (let k = 0; k < CLASSES; k++) lp[o + k] = lp[o + k] - mx - ls;
    }
    return lp;
  }

  // e04's noise_q25_active_log1p over a window, in place (skim_drtty_normalize)
  function normalize(x, T) {
    if (!T) return x;
    const lv = new Float32Array(T);
    let peak = x[0];
    const row = new Float32Array(BINS);
    for (let t = 0; t < T; t++) {
      for (let b = 0; b < BINS; b++) { row[b] = x[t * BINS + b]; if (row[b] > peak) peak = row[b]; }
      row.sort();
      lv[t] = row[3];                                   // rank floor(0.25 · 12)
    }
    const ls = Float32Array.from(lv).sort();
    const ref = ls[Math.floor(0.9 * (T - 1))], thr = f32(ref * f32(0.01));
    const act = [];
    for (let t = 0; t < T; t++) if (lv[t] >= thr) for (let b = 0; b < BINS; b++) act.push(x[t * BINS + b]);
    const a = Float32Array.from(act).sort();
    const q = a[Math.floor(0.25 * (a.length - 1))];
    const noise = f32(Math.max(q / 0.7585276164409321, peak * 0.001, 1e-5));
    for (let i = 0; i < T * BINS; i++) x[i] = Math.log1p(x[i] / noise);
    return x;
  }

  // ---- the audio → complex 800 S/s, mixed by the tone ------------------------------
  // The waterfall's audio is real at 8 kHz, the tuned frequency at TONE Hz:
  // mixed down by TONE (a period of 40 samples at 600 Hz), a 121-tap
  // Blackman low-pass at 380 Hz, every 10th sample kept.
  const AUDIO_RATE = 8000, DEC = 10, IQ_RATE = AUDIO_RATE / DEC, NTAP = 121;
  function audio(tone) {
    const h = new Float32Array(NTAP), fc = 380 / AUDIO_RATE;
    let hs = 0;
    for (let i = 0; i < NTAP; i++) {
      const n = i - (NTAP - 1) / 2;
      const s = n === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * n) / (Math.PI * n);
      const w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (NTAP - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (NTAP - 1));
      h[i] = s * w; hs += h[i];
    }
    for (let i = 0; i < NTAP; i++) h[i] /= hs;
    const re = new Float32Array(NTAP), im = new Float32Array(NTAP);
    let pos = 0, n = 0, phase = 0;
    const dph = -2 * Math.PI * tone / AUDIO_RATE;
    return {
      // x: Float32Array of audio; returns [re, im] arrays of the new 800 S/s samples
      push(x) {
        const ore = [], oim = [];
        for (let k = 0; k < x.length; k++) {
          re[pos] = x[k] * Math.cos(phase); im[pos] = x[k] * Math.sin(phase);
          phase += dph;
          if (phase < -Math.PI) phase += 2 * Math.PI;
          pos = (pos + 1) % NTAP;
          if (++n % DEC === 0) {
            let a = 0, b = 0;
            for (let i = 0; i < NTAP; i++) {
              const j = (pos + i) % NTAP;
              a += re[j] * h[i]; b += im[j] * h[i];
            }
            ore.push(a); oim.push(b);
          }
        }
        return [ore, oim];
      },
    };
  }

  // frames of 13 bins from complex 800 S/s IQ (drtty_front.c skim_drtty_tile_from_iq):
  // frame j = iq[6j … 6j + 24) mixed by centreHz (phase 0 at iq[0]); at most maxT
  const WIN = 24, HOP = 6, FFT = 32;
  const TW = (() => {
    const c = new Float64Array(BINS * WIN), s = new Float64Array(BINS * WIN);
    for (let k = -6; k <= 6; k++) {
      for (let n = 0; n < WIN; n++) {
        const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / WIN);
        const a = -2 * Math.PI * k * (n + (FFT - WIN) / 2) / FFT;
        c[(k + 6) * WIN + n] = w * Math.cos(a);
        s[(k + 6) * WIN + n] = w * Math.sin(a);
      }
    }
    return { c, s };
  })();
  function tileFromIq(re, im, centreHz, reversed, maxT) {
    const n = re.length;
    if (n < WIN) return { tile: new Float32Array(0), T: 0 };
    const T = Math.min(Math.floor((n - WIN) / HOP) + 1, maxT);
    const mr = new Float64Array(n), mi = new Float64Array(n);
    const dph = -2 * Math.PI * centreHz / IQ_RATE;
    for (let i = 0; i < n; i++) {
      const c = Math.cos(dph * i), s = Math.sin(dph * i);
      mr[i] = re[i] * c - im[i] * s; mi[i] = re[i] * s + im[i] * c;
    }
    const tile = new Float32Array(T * BINS);
    for (let j = 0; j < T; j++) {
      const o = j * HOP;
      for (let k = 0; k < BINS; k++) {
        let a = 0, b = 0;
        for (let t = 0; t < WIN; t++) {
          const c = TW.c[k * WIN + t], s = TW.s[k * WIN + t], xr = mr[o + t], xi = mi[o + t];
          a += xr * c - xi * s; b += xr * s + xi * c;
        }
        tile[j * BINS + (reversed ? k : BINS - 1 - k)] = Math.sqrt(a * a + b * b);
      }
    }
    return { tile, T };
  }

  // ---- the read-out (drtty_merge.c, rtty_stream.py) -----------------------------------
  // greedy CTC tokens of a window starting at model sample `start`
  function tokens(lp, T1, start) {
    const out = [];
    let t = 0;
    while (t < T1) {
      let best = 0;
      for (let k = 1; k < CLASSES; k++) if (lp[t * CLASSES + k] > lp[t * CLASSES + best]) best = k;
      let peak = lp[t * CLASSES + best], e = t + 1;
      while (e < T1) {
        let b = 0;
        for (let k = 1; k < CLASSES; k++) if (lp[e * CLASSES + k] > lp[e * CLASSES + b]) b = k;
        if (b !== best) break;
        peak = Math.max(peak, lp[e * CLASSES + b]);
        e++;
      }
      if (best !== BLANK) out.push({ sample: start + (t + e - 1) * (OUT_HOP / 2), code: best, score: Math.exp(peak) });
      t = e;
    }
    return out;
  }
  function align(a, b, tol) {
    const n = a.length, m = b.length, W = m + 1, gap = 1;
    const cost = new Float64Array((n + 1) * W), move = new Uint8Array((n + 1) * W);
    for (let i = 0; i <= n; i++) { cost[i * W] = i * gap; move[i * W] = 1; }
    for (let j = 0; j <= m; j++) { cost[j] = j * gap; move[j] = 2; }
    move[0] = 0;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        let best = cost[(i - 1) * W + j] + gap, step = 1;
        if (cost[i * W + j - 1] + gap < best) { best = cost[i * W + j - 1] + gap; step = 2; }
        const dt = Math.abs(a[i - 1].sample - b[j - 1].sample);
        if (dt <= tol) {
          const pair = cost[(i - 1) * W + j - 1] + 0.5 * dt / tol + (a[i - 1].code === b[j - 1].code ? 0 : 0.9);
          if (pair <= best) { best = pair; step = 0; }
        }
        cost[i * W + j] = best; move[i * W + j] = step;
      }
    }
    const rev = [];
    let i = n, j = m;
    while (i || j) {
      const s = move[i * W + j];
      if (s === 0) { rev.push([a[i - 1], b[j - 1]]); i--; j--; }
      else if (s === 1) { rev.push([a[i - 1], null]); i--; }
      else { rev.push([null, b[j - 1]]); j--; }
    }
    return rev.reverse();
  }
  function merger(edge = 1600, tol = 0.45 * 7.5 / 45.45 * MODEL_RATE) {
    let pending = [], pendEnd = -Infinity, cutoff = -Infinity, windows = 0;
    return {
      push(start, length, toks) {
        const rs = start + (windows ? edge : 0);
        toks = toks.filter((t) => t.sample >= rs);
        windows++;
        if (windows === 1) { pending = toks; pendEnd = start + length - edge; return []; }
        let zs = Math.max(rs, cutoff), ze = pendEnd;
        if (ze < zs) zs = ze = 0.5 * (zs + ze);
        const mid = 0.5 * (zs + ze);
        const out = pending.filter((t) => t.sample < zs);
        const prev = pending.filter((t) => t.sample >= zs && t.sample <= ze);
        const cur = toks.filter((t) => t.sample >= zs && t.sample <= ze);
        const merged = [];
        for (const [o, n] of align(prev, cur, tol)) {
          if (o && n) merged.push(o.score >= n.score ? o : n);
          else if (o && o.sample < mid) merged.push(o);
          else if (n && n.sample >= mid) merged.push(n);
        }
        merged.sort((x, y) => x.sample - y.sample);       // stable in every engine since ES2019
        cutoff = ze;
        pending = toks.filter((t) => t.sample > ze);
        pendEnd = start + length - edge;
        return out.concat(merged);
      },
      finish() { const o = pending; pending = []; return o; },
    };
  }
  const LTR = '\0E\nA SIU\rDRJNFCKTZLWHYPQOBG\0MXV\0';
  const FIG = '\x003\n- \x0787\r$4\',!:(5")2#6019?&\0./;\0';
  function ita2(usos = true) {
    let figs = false;
    return {
      step(code) {
        if (code === 31) { figs = false; return ''; }
        if (code === 27) { figs = true; return ''; }
        if (code === 0 || code > 31) return '';
        const c = (figs ? FIG : LTR)[code];
        if (code === 4 && usos) figs = false;
        return c === '\x07' ? '' : c;
      },
      set usos(v) { usos = v; },
    };
  }

  return { load, run, normalize, audio, tileFromIq, tokens, merger, ita2,
           CLASSES, BLANK, BINS, IQ_RATE, AUDIO_RATE, WIN, HOP, OUT_HOP, MODEL_RATE };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = DeepRtty;
