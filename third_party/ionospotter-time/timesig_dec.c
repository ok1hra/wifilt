/* timesig_dec.c — see timesig_dec.h; the reasons and the formats' sources are
 * in docs/TIMESIGNALS.md.
 *
 * The way of a sample: the ring x → the carrier followed (its phase and level
 * over ±CARR_HALF blocks of 100 ms) → the ring y, turned so that the carrier
 * is 1 + 0j → each second against what a second of this station may look like
 * (its symbols' templates) at every shift, until the seconds stand out → then
 * the symbol of each second, the minute's mark, the code; and the shift at
 * which the symbols fit best, over a window of 60 s on the sample clock.
 *
 * Every template has its mean taken out over the part of the second it looks
 * at, so the carrier's level does not count, and is sampled as the mean over
 * a sample's width, so an edge on a sample's middle is half there: the shift
 * found has no bias of its own.
 *
 * Copyright (C) 2026 Dan Pech OK1HRA.
 * Part of IonoSpotter. GPL-3.0-or-later.
 */
#include "timesig_dec.h"

#include <complex.h>
#include <math.h>
#include <string.h>

typedef float complex cf;

#define RING        32768u              /* samples kept (16 s)                    */
#define RMASK       (RING - 1)
#define FFT_N       4096u
#define BLK         200u                /* the carrier's block, samples (100 ms)  */
#define NBLK        256u                /* blocks kept                            */
#define CARR_HALF   15                  /* the carrier's window: ± blocks         */
#define CARR_HALF_P 40                  /* PCSK225: its data lean on the phase    */
#define CARR_PPM    60.0                /* how far off a carrier is looked for    */
#define CN0_MIN     24.0                /* dB-Hz: less is no carrier              */
#define SQ_LP       16u                 /* WWVB: the filter before the square, samples */
#define SQ_OVER     40.0                /* … its line's five bins over a bin's noise */
#define MAX_HYP     8
#define FINE_L      15                  /* the fine shifts: ± samples             */
#define FINE_R      8                   /* … of which the grid shows ±            */
#define FINE_Q      8                   /* grid points a sample                   */
#define FINE_G      (2 * FINE_R * FINE_Q + 1)
#define SUBS        6                   /* a window's parts (its standard error)  */
#define NREC        128u                /* seconds remembered                     */
#define LEAK        0.95f               /* the coarse sum forgets                 */
#define UNLOCK_S    240                 /* seconds with no minute: found falsely  */
#define LOST_S      40
#define NO_PARITY_SURE 6.0f             /* WWVB's bits have no parity: each stands out by so much (e⁶ : 1) */
#define FRAMES      4u                  /* PCSK225's frames kept for the picture  */

const SkimTsStation SKIM_TS_STATION[SKIM_TS_N] = {
  [SKIM_TS_RTZ] = { "rtz", "RTZ", "Irkutsk, Russia", 50000.0, 52.4333, 103.6833,
                    "phase tones of 100 and 312.5 Hz, ten a second" },
  [SKIM_TS_MSF] = { "msf", "MSF", "Anthorn, United Kingdom", 60000.0, 54.9116, -3.2785,
                    "the carrier switched off at each second" },
  [SKIM_TS_WWVB] = { "wwvb", "WWVB", "Fort Collins, Colorado", 60000.0, 40.6777, -105.0478,
                     "the carrier lowered at each second, turned round by a phase code" },
  [SKIM_TS_RBU] = { "rbu", "RBU", "Taldom, Russia", 200000.0 / 3.0, 56.7333, 37.6633,
                    "phase tones of 100 and 312.5 Hz, ten a second" },
  [SKIM_TS_DCF77] = { "dcf77", "DCF77", "Mainflingen, Germany", 77500.0, 50.0156, 9.0108,
                      "the carrier lowered at each second" },
  [SKIM_TS_DCF77P] = { "dcf77p", "DCF77 phase", "Mainflingen, Germany", 77500.0, 50.0156, 9.0108,
                       "a 512-chip phase code in each second" },
  [SKIM_TS_ALS162] = { "als162", "ALS162", "Allouis, France", 162000.0, 47.1695, 2.2046,
                       "phase ramps of ±1 rad at each second" },
  [SKIM_TS_PCSK225] = { "pcsk225", "PCSK225", "Solec Kujawski, Poland", 225000.0, 53.0203, 18.2622,
                        "phase data at 50 bit/s under the radio programme" },
};

const char *skim_ts_state_name(SkimTsState s) {
  static const char *const N[] = { "nothing", "carrier", "seconds", "time", "locked" };
  return N[s <= SKIM_TS_LOCKED ? s : 0];
}

/* ---- dates -------------------------------------------------------------------------- */

static gint64 days_civil(int y, int m, int d) {
  y -= m <= 2;
  const gint64 era = (y >= 0 ? y : y - 399) / 400;
  const int yoe = (int)(y - era * 400), doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  return era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
}

gint64 skim_ts_unix(int y, int mo, int d, int h, int mi, int s) {
  return days_civil(y, mo, d) * 86400 + h * 3600 + mi * 60 + s;
}

static int month_days(int y, int m) {
  static const int D[] = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 };
  return m == 2 && ((y % 4 == 0 && y % 100) || y % 400 == 0) ? 29 : D[m - 1];
}

/* unix time of a day → weekday, 1 = Monday */
static int wday_of(gint64 t) {
  const gint64 d = t >= 0 ? t / 86400 : -((-t + 86399) / 86400);
  return (int)(((d + 3) % 7 + 7) % 7) + 1;
}

/* The fields hold a date, on its weekday; utc from them. */
static gboolean time_close(SkimTsTime *t) {
  if (t->mon < 1 || t->mon > 12 || t->day < 1 || t->day > month_days(t->year, t->mon) || t->hour > 23 || t->min > 59) {
    return FALSE;
  }
  const gint64 local = skim_ts_unix(t->year, t->mon, t->day, t->hour, t->min, t->sec);
  if (t->wday != wday_of(local)) { return FALSE; }
  t->utc = local - 60 * (gint64)t->offset_min;
  return TRUE;
}

/* ---- a small FFT (no plans, no lock: each decoder on its own) ------------------------- */

static cf      TW[FFT_N / 2];
static guint16 REV[FFT_N];

static void fft_tables(void) {
  static gsize once = 0;
  if (!g_once_init_enter(&once)) { return; }
  for (guint k = 0; k < FFT_N / 2; k++) {
    const double a = -2.0 * G_PI * k / FFT_N;
    TW[k] = (float)cos(a) + I * (float)sin(a);
  }
  guint bits = 0;
  while ((1u << bits) < FFT_N) { bits++; }
  for (guint i = 0; i < FFT_N; i++) {
    guint r = 0;
    for (guint b = 0; b < bits; b++) { r |= ((i >> b) & 1u) << (bits - 1 - b); }
    REV[i] = (guint16)r;
  }
  g_once_init_leave(&once, 1);
}

/* complex product, no NaN rules */
static inline cf cmul(cf a, cf b) {
  const float ar = crealf(a), ai = cimagf(a), br = crealf(b), bi = cimagf(b);
  return (ar * br - ai * bi) + I * (ar * bi + ai * br);
}

static void fft(cf *v) {
  for (guint i = 0; i < FFT_N; i++) {
    const guint r = REV[i];
    if (r > i) { const cf t = v[i]; v[i] = v[r]; v[r] = t; }
  }
  for (guint len = 2, step = FFT_N / 2; len <= FFT_N; len <<= 1, step >>= 1) {
    const guint half = len / 2;
    for (guint i = 0; i < FFT_N; i += len) {
      for (guint k = 0; k < half; k++) {
        const cf a = v[i + k], b = cmul(v[i + k + half], TW[k * step]);
        v[i + k] = a + b;
        v[i + k + half] = a - b;
      }
    }
  }
}

/* ---- what a second of a station looks like --------------------------------------------- */
/* The carrier at full level = 1. t: seconds from the second's mark. */

#define DCF_LOW   0.15                  /* the lowered carrier                    */
#define WWVB_LOW  0.1413                /* … by 17 dB                             */
#define DCF_CHIP  (120.0 / 77500.0)
#define DCF_DPHI  (15.6 * G_PI / 180.0)
#define RBU_INDEX 0.698
#define DCF_CHIPS 512

static gint8 dcf_chip[DCF_CHIPS];       /* +1 = the phase ahead, for a 0          */

static void dcf_code(void) {
  guint lfsr = 0;
  for (guint i = 0; i < DCF_CHIPS; i++) {
    const guint chip = lfsr & 1u;
    lfsr >>= 1;
    if (chip || !lfsr) { lfsr ^= 0x110; }
    dcf_chip[i] = chip ? 1 : -1;        /* as received (two places, 2026-12-31);
                                         * often written the other way round     */
  }
}

static double als_element(double t) {   /* its phase; t from its beginning        */
  if (t < 0 || t >= 0.1) { return 0; }
  return t < 0.025 ? 40 * t : t < 0.075 ? 1 - 40 * (t - 0.025) : -1 + 40 * (t - 0.075);
}

static double complex wave(SkimTsId id, guint hyp, double t) {
  switch (id) {
    case SKIM_TS_DCF77:                 /* 0, 1, none (second 59)                 */
      return hyp < 2 && t >= 0 && t < 0.1 * (hyp + 1) ? DCF_LOW : 1.0;
    case SKIM_TS_DCF77P: {
      const double k = (t - 0.2) / DCF_CHIP;
      if (k < 0 || k >= DCF_CHIPS) { return 1.0; }
      return cexp(I * DCF_DPHI * dcf_chip[(int)k] * (hyp ? -1 : 1));
    }
    case SKIM_TS_MSF:                   /* A | B << 1; 4 = the minute's mark      */
      if (hyp == 4) { return t >= 0 && t < 0.5 ? 0.0 : 1.0; }
      return (t >= 0 && t < 0.1) || (t >= 0.1 && t < 0.2 && (hyp & 1)) || (t >= 0.2 && t < 0.3 && (hyp & 2)) ? 0.0 : 1.0;
    case SKIM_TS_WWVB:                  /* 0, 1, marker; its phase code is taken off before (carrier) */
      return t >= 0 && t < (hyp == 0 ? 0.2 : hyp == 1 ? 0.5 : 0.8) ? WWVB_LOW : 1.0;
    case SKIM_TS_ALS162:                /* 0, 1, none                             */
      if (hyp == 2) { return 1.0; }
      return cexp(I * (als_element(t + 0.05) + (hyp ? als_element(t - 0.05) : 0)));
    case SKIM_TS_RBU:
    case SKIM_TS_RTZ: {                 /* bit 1 | bit 2 << 1 | the minute's end << 2 */
      if (t < 0 || t >= 1) { return 1.0; }
      const int s = (int)(t * 10);
      const double u = t - s * 0.1;
      const gboolean one = s == 0 ? hyp & 1 : s == 1 ? (hyp >> 1) & 1 : s == 9 ? TRUE : s >= 7 ? (hyp >> 2) & 1 : FALSE;
      if (u >= 0.095) { return 0.0; }
      if (u < 0.01 || u >= 0.09) { return 1.0; }
      return cexp(-I * RBU_INDEX * sin(2 * G_PI * (one ? 312.5 : 100.0) * (u - 0.01)));
    }
    default:
      return 1.0;
  }
}

static const struct { guint8 nh; float from, to; } SHAPE[SKIM_TS_N] = {
  [SKIM_TS_RTZ] = { 8, 0.0f, 1.0f },     [SKIM_TS_MSF] = { 5, -0.15f, 0.75f },
  [SKIM_TS_WWVB] = { 3, -0.1f, 0.9f },
  [SKIM_TS_RBU] = { 8, 0.0f, 1.0f },     [SKIM_TS_DCF77] = { 3, -0.1f, 0.8f },
  [SKIM_TS_DCF77P] = { 2, 0.2f, 0.9928f }, [SKIM_TS_ALS162] = { 3, -0.1f, 0.15f },
};

/* Which symbols second j of a minute may be (bits), 0 = any. */
static guint allowed(SkimTsId id, guint j) {
  switch (id) {
    case SKIM_TS_DCF77:
    case SKIM_TS_ALS162:
      return j == 59 ? 4u : j == 20 ? 2u : (j == 0 && id == SKIM_TS_DCF77) || (j == 19 && id == SKIM_TS_ALS162) ? 1u : 3u;
    case SKIM_TS_DCF77P:                /* the phase code's own minute mark       */
      return j < 10 || j == 20 ? 2u : j < 15 || j == 59 ? 1u : 3u;
    case SKIM_TS_MSF:
      return j == 0 ? 16u : j == 52 || j == 59 ? 0x5u : j >= 53 ? 0xAu : 15u;
    case SKIM_TS_WWVB:                  /* a marker every ten seconds and at 0; what is never used is 0 */
      return j == 0 || j % 10 == 9 ? 4u
           : j % 10 == 4 || j == 10 || j == 11 || j == 20 || j == 21 || j == 35 ? 1u : 3u;
    case SKIM_TS_RBU:
    case SKIM_TS_RTZ:
      return j == 0 ? 0x08u : j == 59 ? 0xF0u : 0x0Fu;
    default:
      return 0;
  }
}

/* ---- PCSK225's frame -------------------------------------------------------------------- */

#define PCSK_BITS   96
#define PCSK_BIT_S  0.02
#define PCSK_EPOCH  946684800           /* 2000-01-01 UTC                          */
static const guint8 PCSK_SCRAMBLE[5] = { 0x0A, 0x47, 0x55, 0x4D, 0x2B };

guint8 skim_ts_crc8(const guint8 *p, guint n) {
  guint c = 0;
  for (guint i = 0; i < n; i++) {
    c ^= p[i];
    for (guint b = 0; b < 8; b++) { c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff; }
  }
  return (guint8)c;
}

static guint8 GEXP[30];
static gint8  GLOG[16];

static void gf_tables(void) {
  static gsize once = 0;
  if (!g_once_init_enter(&once)) { return; }
  guint v = 1;
  for (guint i = 0; i < 15; i++) {
    GEXP[i] = GEXP[i + 15] = (guint8)v;
    GLOG[v] = (gint8)i;
    v = v & 8 ? (v << 1) ^ 0x13 : v << 1;
  }
  g_once_init_leave(&once, 1);
}

static guint8 gmul(guint8 a, guint8 b) { return a && b ? GEXP[GLOG[a] + GLOG[b]] : 0; }

void skim_ts_rs_encode(const guint8 msg[9], guint8 par[6]) {
  gf_tables();
  guint8 g[7] = { 1 };                  /* Π (x + αⁱ), i = 1 … 6                  */
  for (guint i = 1; i <= 6; i++) {
    for (guint j = i; j > 0; j--) { g[j] = g[j - 1] ^ gmul(g[j], GEXP[i]); }
    g[0] = gmul(g[0], GEXP[i]);
  }
  memset(par, 0, 6);
  for (int i = 8; i >= 0; i--) {
    const guint8 fb = msg[i] ^ par[5];
    for (guint j = 5; j > 0; j--) { par[j] = par[j - 1] ^ gmul(g[j], fb); }
    par[0] = gmul(g[0], fb);
  }
}

int skim_ts_rs_fix(guint8 cw[15]) {
  gf_tables();
  guint8 s[6];
  guint any = 0;
  for (guint i = 0; i < 6; i++) {
    s[i] = 0;
    for (guint j = 0; j < 15; j++) { s[i] ^= gmul(cw[j], GEXP[(i + 1) * j % 15]); }
    any |= s[i];
  }
  if (!any) { return 0; }
  guint8 c[7] = { 1 }, b[7] = { 1 }, bb = 1;   /* Berlekamp–Massey */
  int l = 0, m = 1;
  for (int n = 0; n < 6; n++) {
    guint8 d = s[n];
    for (int i = 1; i <= l; i++) { d ^= gmul(c[i], s[n - i]); }
    if (!d) { m++; continue; }
    const guint8 q = gmul(d, GEXP[(15 - GLOG[bb]) % 15]);
    guint8 t[7];
    memcpy(t, c, 7);
    for (int i = 0; i + m < 7; i++) { c[i + m] ^= gmul(q, b[i]); }
    if (2 * l <= n) {
      l = n + 1 - l;
      memcpy(b, t, 7);
      bb = d;
      m = 1;
    } else {
      m++;
    }
  }
  if (l > 3) { return -1; }
  guint8 w[6] = { 0 };                  /* the evaluator, s(x)·c(x) mod x⁶        */
  for (int i = 0; i < 6; i++) {
    for (int j = 0; j <= i && j < 7; j++) { w[i] ^= gmul(c[j], s[i - j]); }
  }
  guint8 out[15];
  memcpy(out, cw, 15);
  int found = 0;
  for (guint j = 0; j < 15; j++) {      /* Forney: the error at x = α^−j          */
    const guint inv = (15 - j) % 15;
    guint8 v = 0, num = 0, den = 0;
    for (guint i = 0; i < 7; i++) { v ^= gmul(c[i], GEXP[inv * i % 15]); }
    if (v) { continue; }
    for (guint i = 0; i < 6; i++) { num ^= gmul(w[i], GEXP[inv * i % 15]); }
    for (guint i = 1; i < 7; i += 2) { den ^= gmul(c[i], GEXP[inv * (i - 1) % 15]); }
    if (!den) { return -1; }
    out[j] ^= num ? GEXP[(GLOG[num] + 15 - GLOG[den]) % 15] : 0;
    found++;
  }
  if (found != l) { return -1; }
  memcpy(cw, out, 15);
  return found;
}

/* The nine symbols S0 … SK0 of bytes 3–7 (S0 is bit 4 of byte 3; SK1, the
 * last bit, is in none) and back. */
static void pcsk_symbols(const guint8 *f, guint8 sym[9]) {
  const guint64 v = (guint64)f[3] << 32 | (guint64)f[4] << 24 | (guint64)f[5] << 16 | (guint64)f[6] << 8 | f[7];
  for (guint i = 0; i < 9; i++) { sym[i] = (v >> (33 - 4 * i)) & 0xF; }
}

static void pcsk_put_symbols(guint8 *f, const guint8 sym[9]) {
  guint64 v = (guint64)(f[3] & 0xE0) << 32 | (f[7] & 1);
  for (guint i = 0; i < 9; i++) { v |= (guint64)sym[i] << (33 - 4 * i); }
  for (guint i = 0; i < 5; i++) { f[3 + i] = (guint8)(v >> (32 - 8 * i)); }
}

gboolean skim_ts_pcsk_decode(guint8 f[12], SkimTsTime *out) {
  memset(out, 0, sizeof *out);
  if (f[2] != 0x60) { return FALSE; }
  if (skim_ts_crc8(f + 3, 5) != f[11]) {
    guint8 cw[15];
    pcsk_symbols(f, cw);
    for (guint i = 0; i < 3; i++) {
      cw[9 + 2 * i] = f[8 + i] >> 4;
      cw[10 + 2 * i] = f[8 + i] & 0xF;
    }
    if (skim_ts_rs_fix(cw) < 0) { return FALSE; }
    pcsk_put_symbols(f, cw);
    for (guint i = 0; i < 3; i++) { f[8 + i] = (guint8)(cw[9 + 2 * i] << 4 | cw[10 + 2 * i]); }
    if (skim_ts_crc8(f + 3, 5) != f[11]) {
      f[7] ^= 1;                        /* SK1: the one bit the code leaves out   */
      if (skim_ts_crc8(f + 3, 5) != f[11]) { return FALSE; }
    }
    out->fixed = TRUE;
  }
  guint64 v = 0;
  for (guint i = 0; i < 5; i++) { v = v << 8 | f[3 + i]; }
  if ((v >> 37) != 5) { return FALSE; }  /* 101                                    */
  guint64 key = 0;
  for (guint i = 0; i < 5; i++) { key = key << 8 | PCSK_SCRAMBLE[i]; }
  v ^= key & ((G_GUINT64_CONSTANT(1) << 37) - 1);
  const guint32 s = (guint32)(v >> 7) & 0x3FFFFFFFu;
  out->utc = PCSK_EPOCH + 3 * (gint64)s;
  out->offset_min = 60 * (int)(((v >> 6) & 1) | ((v >> 5) & 1) << 1);
  out->leap = (v >> 4) & 1;
  out->dst_change = (v >> 2) & 1;
  out->dst = out->offset_min == 120;
  const gint64 local = out->utc + 60 * out->offset_min;
  GDateTime *dt = g_date_time_new_from_unix_utc(local);
  if (!dt) { return FALSE; }
  out->year = g_date_time_get_year(dt);
  out->mon = g_date_time_get_month(dt);
  out->day = g_date_time_get_day_of_month(dt);
  out->hour = g_date_time_get_hour(dt);
  out->min = g_date_time_get_minute(dt);
  out->sec = g_date_time_get_second(dt);
  out->wday = g_date_time_get_day_of_week(dt);
  g_date_time_unref(dt);
  return TRUE;
}

/* ---- the decoder's state ------------------------------------------------------------------ */

typedef struct {
  double   n;                           /* the mark as predicted, a sample index  */
  float    m[MAX_HYP];                  /* each symbol's likelihood (over σ²)     */
  guint8   best;
} Rec;

typedef struct {                        /* a symbol's template                    */
  cf     *t;                            /* [len], its mean out                    */
  cf     *f;                            /* its spectrum, conjugate                */
  float   e;                            /* Σ|t|²                                  */
} Tmpl;

struct _SkimTsDec {
  SkimTsId id;
  double   fs, lo;
  SkimTsCb cb;
  gboolean pcsk;

  guint64  n;                           /* samples in                             */
  cf      *x, *y;                       /* rings; y holds below ny                */
  guint64  ny;

  /* the carrier */
  gboolean have_f;
  double   f;                           /* Hz off 0                               */
  guint64  nb;                          /* blocks summed                          */
  double   ph;                          /* the oscillator's phase at block nb, cycles */
  double   ph_b[NBLK], f_b[NBLK];       /* … at block b; its frequency            */
  cf       p_b[NBLK];                   /* block b's sum                          */
  guint64  nt;                          /* blocks whose phase is known            */
  double   th_b[NBLK];                  /* block b's rest phase, unwrapped, cycles */
  float    a_b[NBLK];                   /* its level                              */
  int      half;
  guint64  n_spec;                      /* the next look at the spectrum          */
  double   p_line, n0;                  /* smoothed                               */
  double   cn0;
  guint    off_line;                    /* looks that saw the line elsewhere      */
  gboolean seen;                        /* the carrier stands over the noise      */

  /* the seconds */
  double   e;                           /* the clock's error; NAN = the carrier's */
  double   sec_len;
  guint    nh, lt;                      /* symbols; a template's samples          */
  int      k0;                          /* its first sample from the mark         */
  float    mean;                        /* the carrier's mean over a second       */
  Tmpl     tm[MAX_HYP];
  double   next;                        /* the next second's mark                 */
  gint64   isec;                        /* … its number                           */
  guint    nlag;
  float   *s;                           /* the coarse sum by the shift            */
  guint    s_n;
  gboolean synced;
  guint    cand, cand_n;                /* the shift that stands out, how long    */
  float    cand_q;                      /* … its rank in the seconds since        */
  guint    synced_s, low_s;             /* seconds since; seconds with no fit     */
  float    var;                         /* the noise in y, a sample               */
  double   match;
  Rec      rec[NREC];
  guint    nrec;
  int      align;                       /* isec mod 60 of a second 0; −1          */
  guint    since_code;

  /* the window */
  guint64  win;
  gboolean win_on;
  double   acc[SUBS][FINE_G];
  guint    acc_n[SUBS];
  double   win_e, win_c;                /* Σ templates' energy, Σ fit             */
  double   win_mark;                    /* the mark nearest the window's middle   */
  gint64   win_sec;
  double   cyc_n, cyc_v;                /* the carrier's cycles at its start      */
  gboolean cyc_ok;

  /* the time */
  SkimTsState state;
  gint64   ref_sec, ref_utc;            /* second ref_sec is ref_utc              */
  gboolean have_time;
  gint64   try_sec, try_utc;            /* another time once                      */
  guint    ok, bad;
  SkimTsTime last;
  double   last_mark;
  gint64   last_sec;

  /* PCSK225 */
  Tmpl     pre;                         /* the frame's first 24 bits              */
  guint    pre_len;
  double   next_look;                   /* the next second searched               */
  double   last_frame;
  SkimTsFrame fr[FRAMES];               /* a ring                                 */
  gint64   step[2 * SKIM_TS_STEPS];     /* the 3-s steps a time was read in, a ring by their number */
  gint64   nfr;
};

static void tmpl_done(Tmpl *t, guint len) {
  cf m = 0;
  for (guint k = 0; k < len; k++) { m += t->t[k]; }
  m /= (float)len;
  t->e = 0;
  for (guint k = 0; k < len; k++) {
    t->t[k] -= m;
    t->e += crealf(t->t[k]) * crealf(t->t[k]) + cimagf(t->t[k]) * cimagf(t->t[k]);
  }
  t->f = g_new0(cf, FFT_N);
  memcpy(t->f, t->t, len * sizeof(cf));
  fft(t->f);
  for (guint k = 0; k < FFT_N; k++) { t->f[k] = conjf(t->f[k]); }
}

static void tmpl_free(Tmpl *t) {
  g_free(t->t);
  g_free(t->f);
}

/* PCSK225's phase in units of half the step, +1 = a 1 (the normal phase):
 * bits from the frame's start. The phase moves to a bit's place evenly over
 * the whole bit and is there at its end (2 ° a ms as received, 2026-12-31):
 * the frame's mark is where it begins to move for the first bit. */
#define PCSK_SLEW_S PCSK_BIT_S
static double pcsk_level(const guint8 *bits, guint nbits, guint before, double t) {
  if (t < 0) { return before ? 1 : -1; }
  const guint i = (guint)(t / PCSK_BIT_S);
  if (i >= nbits) { return bits[nbits - 1] ? 1 : -1; }
  const double now = bits[i] ? 1 : -1, was = (i ? bits[i - 1] : before) ? 1 : -1, u = t - i * PCSK_BIT_S;
  return u >= PCSK_SLEW_S ? now : was + (now - was) * u / PCSK_SLEW_S;
}

#define OVER 16                         /* points a sample a template's mean takes */

static void pcsk_template(const SkimTsDec *d, Tmpl *t, const guint8 *bits, guint nbits, guint len) {
  t->t = g_new(cf, len);
  for (guint k = 0; k < len; k++) {
    double v = 0;
    for (guint o = 0; o < OVER; o++) { v += pcsk_level(bits, nbits, 1, (k + (o + 0.5) / OVER - 0.5) / d->fs); }
    t->t[k] = (float)(v / OVER);
  }
}

SkimTsDec *skim_ts_dec_new(SkimTsId id, double fs, double lo_hz, const SkimTsCb *cb) {
  g_return_val_if_fail(id < SKIM_TS_N && fs > 1000 && fs < 3000, NULL);
  fft_tables();
  static gsize once = 0;
  if (g_once_init_enter(&once)) {
    dcf_code();
    g_once_init_leave(&once, 1);
  }
  SkimTsDec *d = g_new0(SkimTsDec, 1);
  d->id = id;
  d->fs = fs;
  d->lo = lo_hz;
  if (cb) { d->cb = *cb; }
  d->pcsk = id == SKIM_TS_PCSK225;
  d->x = g_new0(cf, RING);
  d->y = g_new0(cf, RING);
  d->half = d->pcsk ? CARR_HALF_P : CARR_HALF;
  d->cn0 = NAN;
  d->e = NAN;
  d->sec_len = fs;
  d->nlag = (guint)ceil(fs);
  d->s = g_new0(float, d->nlag);
  d->align = -1;
  d->var = 1;
  d->mean = 1;
  d->next = 0.2 * fs;
  if (d->pcsk) {
    static const guint8 PRE[24] = { 0,1,0,1,0,1,0,1, 0,1,0,1,0,1,0,1, 0,1,1,0,0,0,0,0 };
    d->pre_len = (guint)(24 * PCSK_BIT_S * fs);
    pcsk_template(d, &d->pre, PRE, 24, d->pre_len);
    tmpl_done(&d->pre, d->pre_len);
    d->next_look = 0.2 * fs;
    return d;
  }
  d->nh = SHAPE[id].nh;
  d->k0 = (int)lrint(SHAPE[id].from * fs);
  d->lt = (guint)((int)lrint(SHAPE[id].to * fs) - d->k0);
  for (guint h = 0; h < d->nh; h++) {
    d->tm[h].t = g_new(cf, d->lt);
    for (guint k = 0; k < d->lt; k++) {
      double complex v = 0;
      for (guint o = 0; o < OVER; o++) { v += wave(id, h, ((int)k + d->k0 + (o + 0.5) / OVER - 0.5) / fs); }
      d->tm[h].t[k] = (cf)(v / OVER);
    }
    tmpl_done(&d->tm[h], d->lt);
  }
  double complex m = 0;
  for (guint k = 0; k < 4000; k++) { m += wave(id, 0, k / 4000.0); }
  d->mean = id == SKIM_TS_WWVB ? 1 : (float)cabs(m / 4000.0);
  return d;
}

void skim_ts_dec_free(SkimTsDec *d) {
  if (!d) { return; }
  for (guint h = 0; h < d->nh; h++) { tmpl_free(&d->tm[h]); }
  if (d->pcsk) { tmpl_free(&d->pre); }
  g_free(d->x);
  g_free(d->y);
  g_free(d->s);
  g_free(d);
}

SkimTsId skim_ts_dec_id(const SkimTsDec *d) { return d->id; }
guint64 skim_ts_dec_samples(const SkimTsDec *d) { return d->n; }

/* The clock's error this station's own carrier says. */
static double own_clock(const SkimTsDec *d) {
  return d->have_f ? (d->lo - d->f) / SKIM_TS_STATION[d->id].hz : 0;
}

static void clock_apply(SkimTsDec *d) { d->sec_len = d->fs * (1 + (isnan(d->e) ? own_clock(d) : d->e)); }

void skim_ts_dec_set_clock(SkimTsDec *d, double e) {
  d->e = fabs(e) < 300e-6 ? e : NAN;
}

/* ---- the carrier ---------------------------------------------------------------------------- */

static int cmp_float(const void *a, const void *b) {
  const float x = *(const float *)a, y = *(const float *)b;
  return x < y ? -1 : x > y;
}

static void time_lost(SkimTsDec *d) {
  d->synced = FALSE;
  d->align = -1;
  d->nrec = 0;
  d->have_time = FALSE;
  d->try_utc = 0;
  d->match = 0;
  d->win_on = FALSE;
  d->cand_n = 0;
  d->cand_q = 0;
  d->s_n = 0;
  memset(d->s, 0, d->nlag * sizeof(float));
}

static void carrier_restart(SkimTsDec *d, double f) {
  d->have_f = TRUE;
  d->f = f;
  d->ph = 0;
  d->nb = d->n / BLK > (guint)(2 * d->half + 2) ? d->n / BLK - (2 * d->half + 2) : 0;
  d->nt = d->nb;
  d->ny = d->nb * BLK;
  d->cyc_ok = FALSE;
  for (guint i = 0; i < NBLK; i++) { d->p_b[i] = 0; }
  if (d->next < (double)d->ny) { d->next = (double)d->ny; }
  if (d->next_look < (double)d->ny) { d->next_look = (double)d->ny; }
  time_lost(d);
  clock_apply(d);
}

/* WWVB's phase code turns the carrier round from second to second, and what
 * line is left of it comes and goes with the code. The square of the signal
 * has none of that: a line at twice the frequency. v: the square's spectrum;
 * back comes its noise, a bin's mean. The signal goes through a filter of
 * SQ_LP samples first: squared, all the noise of the band falls on the line. */
static double spectrum_squared(const SkimTsDec *d, cf *v) {
  cf sum = 0;
  for (guint k = 0; k < SQ_LP; k++) { sum += d->x[(d->n - FFT_N - SQ_LP + k) & RMASK]; }
  for (guint k = 0; k < FFT_N; k++) {
    sum += d->x[(d->n - FFT_N + k) & RMASK] - d->x[(d->n - FFT_N - SQ_LP + k) & RMASK];
    const cf m = sum / (float)SQ_LP;
    v[k] = cmul(m, m) * (0.5f - 0.5f * (float)cos(2 * G_PI * (k + 0.5) / FFT_N));
  }
  fft(v);
  const double hz = d->fs / FFT_N;
  float q[128];
  guint nq = 0;
  for (int k = (int)(15 / hz); nq + 2 <= G_N_ELEMENTS(q); k++) {
    for (int sg = -1; sg <= 1; sg += 2) {
      const cf c = v[(guint)(sg * k) & (FFT_N - 1)];
      q[nq++] = crealf(c) * crealf(c) + cimagf(c) * cimagf(c);
    }
  }
  qsort(q, nq, sizeof(float), cmp_float);
  return q[nq / 4] / 0.2877;
}

/* The spectrum of the last FFT_N samples: the carrier's line within
 * CARR_PPM of its place, and the noise beside it (the quiet quarter of the
 * bins: modulation, a programme and other lines are in the loud ones). */
static void spectrum(SkimTsDec *d) {
  cf *v = g_new(cf, FFT_N);
  float w2 = 0;
  for (guint k = 0; k < FFT_N; k++) {
    const float w = 0.5f - 0.5f * (float)cos(2 * G_PI * (k + 0.5) / FFT_N);
    v[k] = d->x[(d->n - FFT_N + k) & RMASK] * w;
    w2 += w * w;
  }
  fft(v);
  const double hz = d->fs / FFT_N, f0 = SKIM_TS_STATION[d->id].hz;
  const gboolean sq = d->id == SKIM_TS_WWVB;
  float *q = g_new(float, FFT_N);
  guint nq = 0;
  for (int k = (int)(150 / hz); k < (int)(850 / hz); k++) {
    for (int sg = -1; sg <= 1; sg += 2) {
      const cf c = v[(guint)(sg * k) & (FFT_N - 1)];
      q[nq++] = crealf(c) * crealf(c) + cimagf(c) * cimagf(c);
    }
  }
  qsort(q, nq, sizeof(float), cmp_float);
  const double n0 = q[nq / 4] / 0.2877 / (w2 * d->fs);   /* a hertz, an exponential's quarter */
  double n2 = 0;
  if (sq) { n2 = spectrum_squared(d, v); }
  const double k2 = sq ? 2 : 1;         /* … at twice the frequency               */
  const int c0 = (int)lrint(k2 * d->lo / hz), R = (int)ceil(k2 * (CARR_PPM * 1e-6 * f0 + 1) / hz);
  int at = 0;
  float top = -1;
  for (int k = c0 - R; k <= c0 + R; k++) {
    const cf c = v[(guint)k & (FFT_N - 1)];
    const float p = crealf(c) * crealf(c) + cimagf(c) * cimagf(c);
    if (p > top) { top = p; at = k; }
  }
  const float am = cabsf(v[(guint)(at - 1) & (FFT_N - 1)]), a0 = cabsf(v[(guint)at & (FFT_N - 1)]),
              ap = cabsf(v[(guint)(at + 1) & (FFT_N - 1)]);
  const double off = a0 > 0 ? 2.0 * (ap - am) / (am + 2 * a0 + ap) : 0;   /* Hann's own */
  const double f = (at + CLAMP(off, -0.5, 0.5)) * hz / k2;
  double line = 0;
  for (int k = -2; k <= 2; k++) {
    const cf c = v[(guint)(at + k) & (FFT_N - 1)];
    line += crealf(c) * crealf(c) + cimagf(c) * cimagf(c);
  }
  gboolean there = TRUE;
  if (sq) {                             /* a line in the square is one: over its own noise */
    there = line > SQ_OVER * n2;
    line = sqrt(MAX(line - 5 * n2, 0) / (w2 * FFT_N));
  } else {
    line = line / (w2 * FFT_N) - 5 * n0 * hz;
  }
  g_free(q);
  g_free(v);
  if (n0 <= 0 || !isfinite(n0)) {       /* nothing comes: zeros                   */
    d->seen = FALSE;
    d->cn0 = NAN;
    d->p_line = d->n0 = 0;
    return;
  }
  const double cn_now = 10 * log10(MAX(line, 1e-30) / n0);
  if (d->n0 <= 0) {
    d->n0 = n0;
    d->p_line = MAX(line, 0);
  } else {
    d->n0 += 0.15 * (n0 - d->n0);
    d->p_line += 0.15 * (MAX(line, 0) - d->p_line);
  }
  d->cn0 = 10 * log10(MAX(d->p_line, 1e-30) / d->n0);
  if (d->seen ? d->cn0 < CN0_MIN - 3 || (!there && d->cn0 < CN0_MIN + 6) : cn_now < CN0_MIN || !there) {
    d->seen = FALSE;
    d->cn0 = NAN;
    if (d->have_f) { time_lost(d); }
    d->have_f = FALSE;
    d->n0 = 0;
    return;
  }
  d->seen = TRUE;
  if (!d->have_f) {
    carrier_restart(d, f);
  } else if (fabs(f - d->f) > 0.8 && cn_now > CN0_MIN + 3) {
    if (++d->off_line >= 4) {
      d->off_line = 0;
      carrier_restart(d, f);
    }
  } else {
    d->off_line = 0;
  }
}

/* The carrier's phase and level over the blocks known, y turned by them. */
static void carrier(SkimTsDec *d) {
  const guint w = (guint)d->half;
  while ((d->nb + 1) * BLK <= d->n) {
    const guint i = d->nb % NBLK;
    d->ph_b[i] = d->ph;
    d->f_b[i] = d->f;
    const double st = -2 * G_PI * d->f / d->fs;
    double complex o = cexp(-2 * G_PI * I * d->ph), r = cexp(I * st), s = 0;
    const guint64 n0 = d->nb * BLK;
    for (guint k = 0; k < BLK; k++) {
      s += d->x[(n0 + k) & RMASK] * o;
      o *= r;
    }
    d->p_b[i] = (cf)(s / BLK);
    d->ph += d->f * BLK / d->fs;
    d->ph -= floor(d->ph);
    d->nb++;
    if (d->nb < 2 * w + 1) { continue; }
    /* block b = nb − 1 − w has its window */
    const guint64 b = d->nb - 1 - w;
    const gboolean sq = d->id == SKIM_TS_WWVB;
    double complex sum = 0;
    double ws = 0, w4 = 0;
    for (guint j = 0; j <= 2 * w; j++) {
      const double h = 0.5 - 0.5 * cos(2 * G_PI * (j + 1) / (2 * w + 2));
      const double complex p = d->p_b[(b - w + j) % NBLK];
      if (sq) {                         /* the square: the code's half turns are gone */
        const double e = creal(p) * creal(p) + cimag(p) * cimag(p);
        sum += p * p * h;
        ws += e * h;
        w4 += e * e * h;
      } else {
        sum += p * h;
        ws += h;
      }
    }
    if (!sq) { sum /= ws; }
    double th = carg(sum) / (sq ? 4 * G_PI : 2 * G_PI);
    if (b > d->nt && b) {
      const double was = d->th_b[(b - 1) % NBLK];
      th += sq ? 0.5 * rint(2 * (was - th)) : rint(was - th);
    }
    if (b < d->nt) { continue; }
    d->th_b[b % NBLK] = th;
    /* WWVB: the full level by the powers' own mean, whatever part of the seconds is low */
    d->a_b[b % NBLK] = (float)(sq ? (ws > 0 ? sqrt(w4 / ws) : 0) : cabs(sum) / d->mean);
    if (b == d->nt) { d->nt = b + 1; } else { d->nt = b + 1; }
    if (b % 10 == 9 && b >= 11) {       /* once a second: the oscillator after it */
      const double slope = (th - d->th_b[(b - 10) % NBLK]) * d->fs / (10.0 * BLK);
      d->f += CLAMP(0.3 * slope, -0.05, 0.05);
      clock_apply(d);
    }
    /* y between the middles of blocks b − 1 and b */
    if (b == 0) { continue; }
    const guint64 from = (b - 1) * BLK + BLK / 2;
    if (from < d->ny) { continue; }
    if (from > d->ny) { memset(d->y, 0, RING * sizeof(cf)); }
    const double t0 = d->th_b[(b - 1) % NBLK], t1 = th;
    const float a0 = d->a_b[(b - 1) % NBLK], a1 = d->a_b[b % NBLK];
    float sgn[2] = { 1, 1 };            /* WWVB: which way round each block is — it turns while the carrier is low */
    for (guint k = 0; k < 2 && sq; k++) {
      sgn[k] = creal(d->p_b[(b - 1 + k) % NBLK] * cexp(-2 * G_PI * I * (k ? t1 : t0))) < 0 ? -1 : 1;
    }
    for (guint k = 0; k < BLK; k++) {
      const guint64 m = from + k, bb = m / BLK;
      const double u = (k + 0.5) / BLK, ph = d->ph_b[bb % NBLK] + d->f_b[bb % NBLK] * (double)(m - bb * BLK) / d->fs +
                                              t0 + (t1 - t0) * u;
      const float a = a0 + (a1 - a0) * (float)u;
      const cf rot = (cf)cexp(-2 * G_PI * I * (ph - floor(ph)));
      d->y[m & RMASK] = a > 0 ? cmul(d->x[m & RMASK], rot) * (sgn[bb - (b - 1)] / a) : 0;
    }
    d->ny = from + BLK;
  }
}

/* The carrier's whole phase at sample n, cycles from where it began (its
 * oscillator's whole turns left out: they are f's). */
static gboolean carrier_cycles(const SkimTsDec *d, double *n, double *turn, double *f) {
  if (d->nt < 2) { return FALSE; }
  const guint64 b = d->nt - 1;
  *n = b * (double)BLK + BLK / 2.0;
  *turn = d->ph_b[b % NBLK] + d->f_b[b % NBLK] * (BLK / 2.0) / d->fs + d->th_b[b % NBLK];
  *f = d->f_b[b % NBLK];
  return TRUE;
}

/* ---- the window: the shift at which the symbols fit ------------------------------------------- */

static double sinc_w(double x) {        /* a sinc under a Hann of ±7               */
  if (fabs(x) >= 7) { return 0; }
  if (fabs(x) < 1e-9) { return 1; }
  return sin(G_PI * x) / (G_PI * x) * (0.5 + 0.5 * cos(G_PI * x / 7));
}

/* The peak of a grid (−FINE_R … FINE_R samples): its place, FALSE at the rim. */
static gboolean grid_peak(const double *g, double *at) {
  guint m = 0;
  for (guint i = 1; i < FINE_G; i++) {
    if (g[i] > g[m]) { m = i; }
  }
  if (m == 0 || m == FINE_G - 1) { return FALSE; }
  const double a = g[m - 1], b = g[m], c = g[m + 1], q = a - 2 * b + c;
  *at = ((double)m + (q < 0 ? 0.5 * (a - c) / q : 0)) / FINE_Q - FINE_R;
  return TRUE;
}

static guint64 window_of(const SkimTsDec *d, double n) { return (guint64)(n / (SKIM_TS_WINDOW_S * d->fs)); }

static void window_begin(SkimTsDec *d, guint64 w) {
  d->win = w;
  d->win_on = TRUE;
  memset(d->acc, 0, sizeof d->acc);
  memset(d->acc_n, 0, sizeof d->acc_n);
  d->win_e = d->win_c = 0;
  d->win_mark = NAN;
  double f;
  d->cyc_ok = carrier_cycles(d, &d->cyc_n, &d->cyc_v, &f);
}

static gint64 utc_of(const SkimTsDec *d, gint64 sec) { return d->have_time ? d->ref_utc + (sec - d->ref_sec) : 0; }

static void window_end(SkimTsDec *d) {
  d->win_on = FALSE;
  double sum[FINE_G] = { 0 }, at, sub[SUBS];
  guint n = 0, ns = 0;
  for (guint s = 0; s < SUBS; s++) {
    n += d->acc_n[s];
    for (guint g = 0; g < FINE_G; g++) { sum[g] += d->acc[s][g]; }
    double a;
    if (d->acc_n[s] >= (d->pcsk ? 1u : 4u) && grid_peak(d->acc[s], &a)) { sub[ns++] = a; }
  }
  if (n < (d->pcsk ? 1u : 20u) || isnan(d->win_mark) || !grid_peak(sum, &at)) { return; }
  SkimTsMeasure m = { .window = d->win, .n = d->win_mark + at, .utc = utc_of(d, d->win_sec), .seconds = n,
                      .match = CLAMP(d->win_c / MAX(d->win_e, 1e-9), 0, 1), .cn0 = d->cn0, .se = NAN };
  if (ns >= 3) {
    double mean = 0, v = 0;
    for (guint i = 0; i < ns; i++) { mean += sub[i] / ns; }
    for (guint i = 0; i < ns; i++) { v += (sub[i] - mean) * (sub[i] - mean) / (ns - 1); }
    m.se = sqrt(v / ns);
  }
  double n1, v1, f1;
  if (d->cyc_ok && carrier_cycles(d, &n1, &v1, &f1) && n1 - d->cyc_n > 20 * d->fs) {
    /* the whole turns from the oscillator's mean, the rest from the phase */
    const double T = (n1 - d->cyc_n) / d->fs, turns = v1 - d->cyc_v;
    m.freq_hz = (turns + rint(d->f * T - turns)) / T;
    m.have_freq = TRUE;
  }
  if (m.match > 0.25 && d->cb.measure) { d->cb.measure(d, &m, d->cb.user); }
  if (m.match > 0.25 && fabs(at) > 0.01) {      /* the seconds follow it          */
    d->next += at;
    const int sh = (int)lrint(at);
    if (sh && !d->pcsk) {
      float *t = g_new(float, d->nlag);
      for (guint l = 0; l < d->nlag; l++) { t[l] = d->s[(l + (guint)((int)d->nlag + sh)) % d->nlag]; }
      memcpy(d->s, t, d->nlag * sizeof(float));
      g_free(t);
    }
  }
}

/* One mark's fit at the grid's shifts (c: at whole samples −FINE_L … around
 * lrint(mark)) into the window. */
static void window_add(SkimTsDec *d, double mark, gint64 sec, const float *c, float energy) {
  const guint64 w = window_of(d, mark);
  if (d->win_on && w != d->win) { window_end(d); }
  if (!d->win_on) { window_begin(d, w); }
  const double W = SKIM_TS_WINDOW_S * d->fs, in = mark - w * W, frac = mark - rint(mark);
  const guint s = MIN((guint)(in / W * SUBS), SUBS - 1);
  for (guint g = 0; g < FINE_G; g++) {
    const double o = (double)g / FINE_Q - FINE_R + frac;
    double v = 0, ws = 0;
    for (int l = MAX(-FINE_L, (int)ceil(o - 7)); l <= MIN(FINE_L, (int)floor(o + 7)); l++) {
      const double w = sinc_w(o - l);
      v += ((double)c[l + FINE_L] - c[FINE_L]) * w;
      ws += w;
    }
    d->acc[s][g] += c[FINE_L] + v / ws;
  }
  d->acc_n[s]++;
  d->win_e += energy;
  d->win_c += c[FINE_L];
  if (isnan(d->win_mark) || fabs(in - W / 2) < fabs(d->win_mark - w * W - W / 2)) {
    d->win_mark = mark;
    d->win_sec = sec;
  }
}

/* ---- the time code ------------------------------------------------------------------------------- */

/* A code whose checks passed names second `sec` (n: its mark). */
static void time_read(SkimTsDec *d, const SkimTsTime *t, gint64 sec, double n) {
  d->ok++;
  d->since_code = 0;
  d->last = *t;
  if (d->have_time && utc_of(d, sec) == t->utc) {
    d->state = SKIM_TS_LOCKED;
    d->try_utc = 0;
  } else if (d->have_time && d->state == SKIM_TS_LOCKED &&
             !(d->try_utc && d->try_utc + (sec - d->try_sec) == t->utc)) {
    d->try_utc = t->utc;                /* another time: only when said twice     */
    d->try_sec = sec;
    return;
  } else {
    d->state = d->have_time && d->state == SKIM_TS_LOCKED ? SKIM_TS_LOCKED : SKIM_TS_TIME;
    d->have_time = TRUE;
    d->try_utc = 0;
  }
  d->ref_sec = sec;
  d->ref_utc = t->utc;
  if (d->cb.time) { d->cb.time(d, t, n, d->cb.user); }
}

static guint bcd_lsb(const guint8 *b, guint from, guint n) {   /* 1 2 4 8 10 20 40 80 */
  static const guint8 W[] = { 1, 2, 4, 8, 10, 20, 40, 80 };
  guint v = 0;
  for (guint i = 0; i < n; i++) { v += b[from + i] * W[i]; }
  return v;
}

static guint sum_bits(const guint8 *b, guint from, guint to) {
  guint v = 0;
  for (guint i = from; i <= to; i++) { v += b[i]; }
  return v;
}

/* DCF77's code, ALS162's from second 16 on */
static gboolean code_dcf(const guint8 *b, gboolean als, SkimTsTime *t) {
  if (!b[20] || sum_bits(b, 21, 28) & 1 || sum_bits(b, 29, 35) & 1 || sum_bits(b, 36, 58) & 1 || b[17] == b[18]) {
    return FALSE;
  }
  t->min = (int)bcd_lsb(b, 21, 7);
  t->hour = (int)bcd_lsb(b, 29, 6);
  t->day = (int)bcd_lsb(b, 36, 6);
  t->wday = b[42] + 2 * b[43] + 4 * b[44];
  t->mon = (int)bcd_lsb(b, 45, 5);
  t->year = 2000 + (int)bcd_lsb(b, 50, 8);
  t->dst = b[17];
  t->offset_min = b[17] ? 120 : 60;
  t->dst_change = b[16];
  t->leap = als ? b[1] : b[19];
  return time_close(t);
}

static guint bcd_msb(const guint8 *b, guint from, guint n) {
  static const guint8 W[] = { 80, 40, 20, 10, 8, 4, 2, 1 };
  guint v = 0;
  for (guint i = 0; i < n; i++) { v += b[from + i] * W[8 - n + i]; }
  return v;
}

static gboolean code_msf(const guint8 *a, const guint8 *b, SkimTsTime *t) {
  if (!((sum_bits(a, 17, 24) + b[54]) & 1) || !((sum_bits(a, 25, 35) + b[55]) & 1) ||
      !((sum_bits(a, 36, 38) + b[56]) & 1) || !((sum_bits(a, 39, 51) + b[57]) & 1)) {
    return FALSE;
  }
  t->year = 2000 + (int)bcd_msb(a, 17, 8);
  t->mon = (int)bcd_msb(a, 25, 5);
  t->day = (int)bcd_msb(a, 30, 6);
  t->wday = a[36] * 4 + a[37] * 2 + a[38];
  if (t->wday == 0) { t->wday = 7; }
  t->hour = (int)bcd_msb(a, 39, 6);
  t->min = (int)bcd_msb(a, 45, 7);
  t->dst = b[58];
  t->offset_min = b[58] ? 60 : 0;
  t->dst_change = b[53];
  t->have_dut1 = TRUE;
  t->dut1_ms = 100 * ((int)sum_bits(b, 1, 8) - (int)sum_bits(b, 9, 16));
  return time_close(t);
}

static gboolean code_rbu(const guint8 *a, const guint8 *b, SkimTsTime *t) {
  if ((sum_bits(b, 18, 25) + b[49]) & 1 || (sum_bits(b, 26, 33) + b[50]) & 1 || (sum_bits(a, 18, 24) + b[53]) & 1 ||
      (sum_bits(a, 25, 32) + b[54]) & 1 || (sum_bits(a, 33, 40) + b[55]) & 1 || (sum_bits(a, 41, 46) + b[56]) & 1 ||
      (sum_bits(a, 47, 52) + b[57]) & 1 || (sum_bits(a, 53, 59) + b[58]) & 1) {
    return FALSE;
  }
  t->offset_min = (int)(60 * (a[19] * 10 + a[20] * 8 + a[21] * 4 + a[22] * 2 + a[23])) * (a[18] ? -1 : 1);
  t->year = 2000 + (int)bcd_msb(a, 25, 8);
  t->mon = (int)bcd_msb(a, 33, 5);
  t->wday = a[38] * 4 + a[39] * 2 + a[40];
  t->day = (int)bcd_msb(a, 41, 6);
  t->hour = (int)bcd_msb(a, 47, 6);
  t->min = (int)bcd_msb(a, 53, 7);
  t->have_dut1 = TRUE;
  t->dut1_ms = 100 * ((int)sum_bits(b, 1, 8) - (int)sum_bits(b, 9, 16)) +
               20 * ((int)(a[3] + a[4] + a[5] + a[6]) - (int)(a[11] + a[12] + a[13] + a[14]));
  return time_close(t);
}

/* WWVB's: UTC, the day of the year, no parity — its own checks are the digits,
 * the sign of DUT1 said by three bits and the leap year. */
static gboolean code_wwvb(const guint8 *b, SkimTsTime *t) {
  static const guint8 W4[] = { 8, 4, 2, 1 };
  guint dig[5] = { 0 };                 /* minute, hour, day, DUT1, year: their ones */
  static const guint8 AT[5] = { 5, 15, 30, 40, 50 };
  for (guint k = 0; k < 5; k++) {
    for (guint i = 0; i < 4; i++) { dig[k] += b[AT[k] + i] * W4[i]; }
    if (dig[k] > 9) { return FALSE; }
  }
  const guint d10 = b[25] * 8 + b[26] * 4 + b[27] * 2 + b[28], y10 = b[45] * 8 + b[46] * 4 + b[47] * 2 + b[48];
  const guint yday = 100 * (2 * b[22] + b[23]) + 10 * d10 + dig[2];
  t->min = (int)(40 * b[1] + 20 * b[2] + 10 * b[3] + dig[0]);
  t->hour = (int)(20 * b[12] + 10 * b[13] + dig[1]);
  t->year = 2000 + (int)(10 * y10 + dig[4]);
  const gboolean leap = month_days(t->year, 2) == 29;
  if (d10 > 9 || y10 > 9 || !yday || yday > (leap ? 366u : 365u) || b[55] != leap || b[36] != b[38] || b[36] == b[37]) { return FALSE; }
  t->mon = 1;
  t->day = (int)yday;
  while (t->day > month_days(t->year, t->mon)) { t->day -= month_days(t->year, t->mon++); }
  t->dst = b[58];                       /* in the USA; the time sent is UTC       */
  t->dst_change = b[57] != b[58];
  t->leap = b[56];
  t->have_dut1 = TRUE;
  t->dut1_ms = (b[36] ? 100 : -100) * (int)dig[3];
  t->wday = wday_of(skim_ts_unix(t->year, t->mon, t->day, 0, 0, 0));
  return time_close(t);
}

/* The minute whose seconds 0 … 59 are the last sixty: its code names the
 * second after them; WWVB's its own first one. */
static void minute_code(SkimTsDec *d) {
  guint8 a[60], b[60];
  float sure = INFINITY;                /* the least a bit stands over its other value */
  gboolean fits = TRUE;                 /* … and what is always the same is so    */
  for (guint j = 0; j < 60; j++) {
    const Rec *r = &d->rec[(d->nrec - 60 + j) % NREC];
    const guint ok = allowed(d->id, j);
    guint best = 0;
    float top = -INFINITY, next = -INFINITY, never = -INFINITY;
    for (guint h = 0; h < d->nh; h++) {
      if (ok && !(ok & (1u << h))) { never = MAX(never, r->m[h]); continue; }
      if (r->m[h] > top) { next = top; top = r->m[h]; best = h; } else { next = MAX(next, r->m[h]); }
    }
    sure = MIN(sure, top - next);
    fits &= top > never;
    const gboolean bits2 = d->id == SKIM_TS_MSF || d->id == SKIM_TS_RBU || d->id == SKIM_TS_RTZ;
    a[j] = (d->id == SKIM_TS_MSF && best == 4) || (!bits2 && best == 2) ? 0 : best & 1;
    b[j] = d->id == SKIM_TS_MSF && best == 4 ? 0 : (best >> 1) & 1;
  }
  SkimTsTime t = { 0 };
  const gboolean ok = d->id == SKIM_TS_MSF ? code_msf(a, b, &t)
                    : d->id == SKIM_TS_WWVB ? fits && sure > NO_PARITY_SURE && code_wwvb(a, &t)
                    : d->id == SKIM_TS_RBU || d->id == SKIM_TS_RTZ ? code_rbu(a, b, &t)
                                                                   : code_dcf(a, d->id == SKIM_TS_ALS162, &t);
  if (ok) {
    const int to = d->id == SKIM_TS_WWVB ? -59 : 1;
    time_read(d, &t, d->isec + to, d->next + to * d->sec_len);
  } else {
    d->bad++;
  }
}

/* Where the minute begins: every one of the sixty places against what is
 * always the same in this station's minute. */
static void minute_align(SkimTsDec *d) {
  if (d->nrec < 60) { return; }
  double best = -INFINITY, second = -INFINITY;
  int at = -1;
  for (guint al = 0; al < 60; al++) {   /* record nrec − 60 + al is a second 0    */
    double p = 0;
    for (guint i = 0; i < 60; i++) {
      const Rec *r = &d->rec[(d->nrec - 60 + i) % NREC];
      const guint ok = allowed(d->id, (i + 60 - al) % 60);
      float in = -INFINITY, out = -INFINITY;
      for (guint h = 0; h < d->nh; h++) {
        if (ok & (1u << h)) { in = MAX(in, r->m[h]); } else { out = MAX(out, r->m[h]); }
      }
      p += CLAMP(in - out, -20.0f, 20.0f);
    }
    if (p > best) {
      second = best;
      best = p;
      at = (int)al;
    } else if (p > second) {
      second = p;
    }
  }
  if (best - second < 8) { return; }
  const gint64 first = d->isec - 59 + at;
  d->align = (int)(((first % 60) + 60) % 60);
}

/* ---- a second -------------------------------------------------------------------------------------- */

static void second(SkimTsDec *d) {
  const gint64 base = llrint(d->next);
  cf *v = g_new0(cf, 2 * FFT_N), *q = v + FFT_N;
  const guint span = MIN(FFT_N, d->nlag + d->lt);
  const float lim = 1.5f + 4 * sqrtf(d->var);
  for (guint k = 0; k < span; k++) {
    cf y = d->y[(guint64)(base + d->k0 + (gint64)k) & RMASK];
    const float a = cabsf(y);
    v[k] = a > lim ? y * (lim / a) : y;  /* a crash of static no louder than that  */
  }
  /* the fine fits first: v still in time */
  float fine[MAX_HYP][2 * FINE_L + 1], m[MAX_HYP];
  guint best = 0;
  if (d->synced) {
    for (guint h = 0; h < d->nh; h++) {
      const cf *t = d->tm[h].t;
      for (int l = -FINE_L; l <= FINE_L; l++) {
        float s = 0;
        for (guint k = 0; k < d->lt; k++) {
          const cf y = d->y[(guint64)(base + d->k0 + l + (gint64)k) & RMASK];
          s += crealf(y) * crealf(t[k]) + cimagf(y) * cimagf(t[k]);
        }
        fine[h][l + FINE_L] = s;
      }
      m[h] = fine[h][FINE_L] - 0.5f * d->tm[h].e;
      if (m[h] > m[best]) { best = h; }
    }
    /* what the symbol leaves over: the noise in the part it is sent in */
    const gboolean re = d->id == SKIM_TS_DCF77 || d->id == SKIM_TS_MSF || d->id == SKIM_TS_WWVB, im = d->id == SKIM_TS_DCF77P;
    cf mean = 0;
    for (guint k = 0; k < d->lt; k++) { mean += v[k]; }
    mean /= (float)d->lt;
    float r2 = 0;
    for (guint k = 0; k < d->lt; k++) {
      const cf r = v[k] - mean - d->tm[best].t[k];
      r2 += (im ? 0 : crealf(r) * crealf(r)) + (re ? 0 : cimagf(r) * cimagf(r));
    }
    r2 = MAX(r2 / (float)d->lt / (re || im ? 1.0f : 2.0f), 1e-4f);
    d->var += (d->synced_s < 10 ? 0.3f : 0.1f) * (r2 - d->var);
  }
  /* the coarse sum: every shift of the second */
  fft(v);
  float *top = g_new(float, d->nlag);
  for (guint l = 0; l < d->nlag; l++) { top[l] = -INFINITY; }
  for (guint h = 0; h < d->nh; h++) {
    for (guint k = 0; k < FFT_N; k++) { q[k] = conjf(cmul(v[k], d->tm[h].f[k])); }
    fft(q);                             /* the inverse by conjugates; real parts   */
    const float half = 0.5f * d->tm[h].e;
    for (guint l = 0; l < d->nlag; l++) { top[l] = MAX(top[l], crealf(q[l]) / FFT_N - half); }
  }
  /* the shift found so far, in this new second: how many others fit better?
   * By chance any part of them does; a real mark is at the top each time */
  if (d->s_n >= 3) {
    float at = -INFINITY;
    for (guint i = 0; i < 5; i++) { at = MAX(at, top[(d->cand + d->nlag - 2 + i) % d->nlag]); }
    guint better = 0;                   /* in halves: one as good counts half     */
    for (guint l = 0; l < d->nlag; l++) { better += top[l] > at ? 2 : top[l] >= at; }
    d->cand_q += 0.5f - 0.5f * (float)better / (float)d->nlag;
    d->cand_n++;
  }
  float emax = 0;
  for (guint h = 0; h < d->nh; h++) { emax = MAX(emax, d->tm[h].e); }
  const float cut = 1.5f * emax;
  for (guint l = 0; l < d->nlag; l++) { d->s[l] = LEAK * d->s[l] + CLAMP(top[l], -cut, cut); }
  d->s_n++;
  g_free(top);
  g_free(v);

  guint p = 0;
  for (guint l = 0; l < d->nlag; l++) {
    if (d->s[l] > d->s[p]) { p = l; }
  }
  const int dl = (int)((p + d->nlag - d->cand) % d->nlag);
  if ((guint)MIN(dl, (int)d->nlag - dl) > 3) { d->cand_q = d->cand_n = 0; }   /* another one now */
  d->cand = p;

  if (!d->synced) {
    /* by chance the ranks' sum spreads by 0.29 √n: 4.3 of those */
    if (d->cand_q >= 3.5f && d->cand_q >= 1.25f * sqrtf((float)d->cand_n)) {
      d->synced = TRUE;
      d->synced_s = d->low_s = d->since_code = 0;
      d->align = -1;
      d->nrec = 0;
      d->win_on = FALSE;
      d->next += p;
      float *t = g_new(float, d->nlag);
      for (guint l = 0; l < d->nlag; l++) { t[l] = d->s[(l + p) % d->nlag]; }
      memcpy(d->s, t, d->nlag * sizeof(float));
      g_free(t);
      d->cand = d->cand_n = 0;
      d->cand_q = 0;
      d->state = SKIM_TS_SECONDS;
    }
  } else {
    const float e = d->tm[best].e;
    Rec *r = &d->rec[d->nrec % NREC];
    r->n = d->next;
    r->best = (guint8)best;
    for (guint h = 0; h < d->nh; h++) { r->m[h] = m[h] / d->var; }
    d->nrec++;
    d->synced_s++;
    d->since_code++;
    window_add(d, d->next, d->isec, fine[best], e);
    if (e > 0) {
      const double fit = CLAMP(fine[best][FINE_L] / e, 0, 1.2);
      d->match += (d->synced_s < 10 ? 0.3 : 0.05) * (fit - d->match);
    } else {
      d->match += 0.02 * (0 - d->match);
    }
    d->last_mark = d->next;
    d->last_sec = d->isec;
    minute_align(d);
    if (d->align >= 0 && ((d->isec - d->align) % 60 + 60) % 60 == 59 && d->nrec >= 60) { minute_code(d); }
    /* another shift stands out for long, or nothing fits, or no minute comes */
    const guint off = MIN(p, d->nlag - p);
    if (off > 8 && d->cand_n > 20 && d->s[p] > 1.3f * d->s[0]) {
      time_lost(d);
    } else {
      d->low_s = d->match < 0.2 ? d->low_s + 1 : 0;
      if (d->low_s > LOST_S || (d->since_code > UNLOCK_S && !d->ok) || d->since_code > 900) { time_lost(d); }
    }
  }
  d->next += d->sec_len;
  d->isec++;
}

/* ---- PCSK225 ---------------------------------------------------------------------------------------- */

#define PCSK_PAD 24

static void pcsk_frame(SkimTsDec *d, const float *ph, gint64 b0, double at, guint have) {
  /* the levels of a 1 and a 0 from the 24 known bits, around each bit's end */
  const double spb = PCSK_BIT_S * d->fs;
  static const guint8 PRE[24] = { 0,1,0,1,0,1,0,1, 0,1,0,1,0,1,0,1, 0,1,1,0,0,0,0,0 };
  double lv[PCSK_BITS], s1 = 0, s0 = 0;
  guint n1 = 0, n0 = 0;
  for (guint i = 0; i < PCSK_BITS; i++) {
    double v = 0;
    const int a = (int)lrint(at + (i + 0.72) * spb), b = (int)lrint(at + (i + 1.3) * spb);
    if (b >= (int)have) { return; }
    for (int k = a; k < b; k++) { v += ph[k]; }
    lv[i] = v / (b - a);
    if (i < 24) {
      if (PRE[i]) { s1 += lv[i]; n1++; } else { s0 += lv[i]; n0++; }
    }
  }
  s1 /= n1;
  s0 /= n0;
  if (s1 - s0 < 0.15) { return; }       /* a step of 0.79 rad, less in noise       */
  guint8 f[12] = { 0 }, bits[PCSK_BITS];
  gint8 see[PCSK_BITS];
  double mid = 0.5 * (s1 + s0);
  for (guint i = 0; i < PCSK_BITS; i++) {
    bits[i] = lv[i] > mid;
    see[i] = (gint8)lrint(CLAMP(200 * (lv[i] - mid) / (s1 - s0), -120.0, 120.0));
    if (bits[i]) { f[i / 8] |= (guint8)(0x80 >> (i % 8)); }
    mid += 0.05 * (lv[i] - (bits[i] ? 0.5 : -0.5) * (s1 - s0) - mid);   /* the carrier's own drift */
  }
  if (f[0] != 0x55 || f[1] != 0x55 || f[2] != 0x60) { return; }
  SkimTsTime t;
  const gboolean good = skim_ts_pcsk_decode(f, &t);
  SkimTsFrame *fr = &d->fr[d->nfr++ % FRAMES];
  *fr = (SkimTsFrame){ .count = d->nfr, .ok = good, .fixed = good && t.fixed, .utc = good ? t.utc : 0 };
  memcpy(fr->lv, see, sizeof fr->lv);
  memcpy(fr->f, f, sizeof fr->f);
  if (!good) {
    d->bad++;
    return;
  }
  d->step[(t.utc / 3) % G_N_ELEMENTS(d->step)] = t.utc / 3;
  const double mark = (double)b0 + at;
  /* the seconds: the first frame says where they are, the rest are counted */
  if (!d->synced) {
    d->synced = TRUE;
    d->next = mark;
    d->isec = 0;
    d->state = SKIM_TS_SECONDS;
  }
  const gint64 k = llrint((mark - d->next) / d->sec_len);
  double pred = d->next + (double)k * d->sec_len;
  if (fabs(mark - pred) > FINE_R - 1) {  /* not where the last ones were          */
    d->win_on = FALSE;
    d->next = pred = mark;
    d->isec += k;
  } else {
    d->next = pred;
    d->isec += k;
  }
  for (guint i = 0; i < PCSK_BITS; i++) { bits[i] = (f[i / 8] >> (7 - i % 8)) & 1; }
  /* the whole frame as sent, against the phase around the predicted mark */
  Tmpl w = { 0 };
  const guint len = (guint)(PCSK_BITS * spb);
  pcsk_template(d, &w, bits, PCSK_BITS, len);
  float mean = 0, e = 0;
  for (guint i = 0; i < len; i++) { mean += crealf(w.t[i]) / (float)len; }
  const gint64 base = llrint(pred);
  float c[2 * FINE_L + 1];
  for (guint i = 0; i < len; i++) {
    w.t[i] -= mean;
    e += crealf(w.t[i]) * crealf(w.t[i]);
  }
  gboolean whole = TRUE;
  for (int l = -FINE_L; l <= FINE_L && whole; l++) {
    const gint64 from = base - b0 + l;
    if (from < 0 || from + (gint64)len > (gint64)have) { whole = FALSE; break; }
    float s = 0;
    for (guint i = 0; i < len; i++) { s += ph[from + i] * crealf(w.t[i]); }
    c[l + FINE_L] = s / (float)(0.5 * (s1 - s0));
  }
  g_free(w.t);
  if (whole) { window_add(d, pred, d->isec, c, e); }
  d->match += (d->ok ? 0.1 : 1.0) * (CLAMP(whole ? c[FINE_L] / e : 0, 0, 1) - d->match);
  d->last_mark = pred;
  d->last_sec = d->isec;
  d->last_frame = pred;
  time_read(d, &t, d->isec, pred);
}

/* One second's worth of places for a frame's beginning, PCSK_PAD samples
 * kept before the first (the fine shifts reach back). */
static void pcsk_look(SkimTsDec *d) {
  const guint adv = d->nlag, lags = PCSK_PAD + adv + 2, have = lags + (guint)((PCSK_BITS + 1) * PCSK_BIT_S * d->fs) + 40;
  const gint64 b0 = llrint(d->next_look) - PCSK_PAD;
  float *ph = g_new(float, have);
  double *cum = g_new(double, 2 * (gsize)(have + 1)), *cu2 = cum + have + 1;
  cum[0] = cu2[0] = 0;
  for (guint k = 0; k < have; k++) {
    const cf y = d->y[(guint64)(b0 + (gint64)k) & RMASK];
    const float a = cabsf(y);           /* the programme's level says how much it counts */
    ph[k] = a > 1e-6f ? cargf(y) * MIN(1.0f, a * a / 0.09f) : 0;
    cum[k + 1] = cum[k] + ph[k];
    cu2[k + 1] = cu2[k] + (double)ph[k] * ph[k];
  }
  cf *v = g_new0(cf, FFT_N);
  for (guint k = 0; k < lags + d->pre_len && k < FFT_N; k++) { v[k] = ph[k]; }
  fft(v);
  for (guint k = 0; k < FFT_N; k++) { v[k] = conjf(cmul(v[k], d->pre.f[k])); }
  fft(v);
  float *rho = g_new(float, lags);
  for (guint l = 0; l < lags; l++) {
    const double s = cum[l + d->pre_len] - cum[l], e = cu2[l + d->pre_len] - cu2[l] - s * s / d->pre_len;
    rho[l] = e > 1e-9 ? (float)(crealf(v[l]) / FFT_N / sqrt(e * d->pre.e)) : 0;
  }
  for (guint l = PCSK_PAD; l < lags; l++) {
    if (rho[l] < 0.5f) { continue; }
    guint m = l;
    for (guint k = l; k < MIN(lags, l + 120); k++) {
      if (rho[k] > rho[m]) { m = k; }
    }
    l = m + 200;
    if (m <= PCSK_PAD || m > PCSK_PAD + adv) { continue; }      /* its top is the look before's, the next one's */
    const double a = rho[m - 1], b = rho[m], c = rho[m + 1], q = a - 2 * b + c;
    pcsk_frame(d, ph, b0, m + (q < 0 ? 0.5 * (a - c) / q : 0), have);
  }
  g_free(rho);
  g_free(v);
  g_free(cum);
  g_free(ph);
  d->next_look = (double)(b0 + PCSK_PAD + (gint64)adv);
  if (d->win_on && d->next_look > (double)(d->win + 1) * SKIM_TS_WINDOW_S * d->fs + 4 * d->fs) { window_end(d); }
  if (d->synced && d->next_look - d->last_frame > 900 * d->fs) { time_lost(d); }
}

/* ---- in and out ---------------------------------------------------------------------------------------- */

void skim_ts_dec_push(SkimTsDec *d, const float *iq, guint n) {
  while (n) {
    const guint left = BLK - (guint)(d->n % BLK), k = MIN(n, left);
    for (guint i = 0; i < k; i++) { d->x[(d->n + i) & RMASK] = iq ? iq[2 * i] + I * iq[2 * i + 1] : 0; }
    d->n += k;
    n -= k;
    if (iq) { iq += 2 * k; }
    if (d->n % BLK) { break; }
    if (d->n >= FFT_N && d->n >= d->n_spec) {
      d->n_spec = d->n + 20 * BLK;      /* every 2 s                               */
      spectrum(d);
    }
    if (!d->have_f) {
      d->state = SKIM_TS_NOTHING;
      if (d->next < (double)d->n) { d->next = (double)d->n; }
      if (d->next_look < (double)d->n) { d->next_look = (double)d->n; }
      continue;
    }
    carrier(d);
    if (d->pcsk) {
      const double need = d->nlag + (PCSK_BITS + 1) * PCSK_BIT_S * d->fs + 60;
      while (d->have_f && d->next_look + need < (double)d->ny) { pcsk_look(d); }
    } else {
      const double need = d->k0 + (double)d->nlag + d->lt + FINE_L + 2;
      while (d->have_f && d->next + need < (double)d->ny) { second(d); }
    }
    if (!d->synced) {
      d->state = SKIM_TS_CARRIER;
    } else if (!d->have_time) {
      d->state = SKIM_TS_SECONDS;
    }
  }
}

static char sym_char(const SkimTsDec *d, guint8 b) {
  return d->id == SKIM_TS_MSF ? (b == 4 ? 'M' : "0123"[b & 3])
       : d->id == SKIM_TS_RBU || d->id == SKIM_TS_RTZ ? (b & 4 ? 'M' : "0123"[b & 3])
       : b == 2 ? (d->id == SKIM_TS_WWVB ? 'M' : '-') : (char)('0' + b);
}

static guint second_of_minute(const SkimTsDec *d, gint64 sec) {
  return d->align < 0 ? 60 : (guint)(((sec - d->align) % 60 + 60) % 60);
}

guint skim_ts_dec_scope(const SkimTsDec *d, gint64 since, SkimTsScopeSec *out, guint max) {
  if (!d->synced || d->pcsk || !d->have_f || !d->nrec) { return 0; }
  const double pt = d->sec_len / SKIM_TS_SCOPE_N;
  guint n = 0;
  for (guint back = MIN(d->nrec, NREC); back-- > 0;) {
    const Rec *r = &d->rec[(d->nrec - 1 - back) % NREC];
    const gint64 sec = d->last_sec - back;
    const double from = r->n + SKIM_TS_SCOPE_FROM_S * d->sec_len;
    if (sec <= since || from < 0 || from + d->sec_len + 1 > (double)d->ny || from + RING - 4.0 * BLK < (double)d->ny) { continue; }
    if (n == max) { break; }
    SkimTsScopeSec *o = &out[n++];
    *o = (SkimTsScopeSec){ .sec = sec, .minute_sec = second_of_minute(d, sec), .sym = sym_char(d, r->best) };
    double sum = 0;
    const double full = 0.8 * d->sec_len * sin(DCF_DPHI);
    for (guint k = 0; k < SKIM_TS_SCOPE_N; k++) {
      const gint64 a = llrint(from + k * pt), b = MAX(llrint(from + (k + 1) * pt), a + 1);
      double complex v = 0;
      double lev = 0;
      for (gint64 m = a; m < b; m++) {
        const cf y = d->y[(guint64)m & RMASK];
        v += y;
        lev += cabsf(y);
        if (d->id == SKIM_TS_DCF77P) {
          const double c = (((double)m - r->n) / d->sec_len - 0.2) / DCF_CHIP;
          if (c >= 0 && c < DCF_CHIPS) { sum += CLAMP(cimagf(y), -2.0f, 2.0f) * dcf_chip[(int)c]; }
        }
      }
      const double q = d->id == SKIM_TS_DCF77P ? 100 * sum / full
                     : d->id == SKIM_TS_ALS162 ? 100 * carg(v) : 100 * lev / (double)(b - a);
      o->v[k] = (gint8)lrint(CLAMP(q, -127.0, 127.0));
    }
  }
  return n;
}

guint skim_ts_dec_frames(const SkimTsDec *d, gint64 since, SkimTsFrame *out, guint max) {
  guint n = 0;
  for (gint64 c = MAX(MAX(since + 1, d->nfr - (gint64)FRAMES + 1), 1); c <= d->nfr && n < max; c++) {
    out[n++] = d->fr[(c - 1) % FRAMES];
  }
  return n;
}

void skim_ts_dec_minute_was(const SkimTsDec *d, char out[61]) {
  memset(out, 0, 61);
  if (!d->synced || d->pcsk || d->align < 0) { return; }
  const guint s = second_of_minute(d, d->last_sec);
  if (d->nrec < s + 61u) { return; }
  for (guint j = 0; j < 60; j++) { out[j] = sym_char(d, d->rec[(d->nrec - 1 - s - 60 + j) % NREC].best); }
}

guint skim_ts_dec_steps(const SkimTsDec *d, char now[SKIM_TS_STEPS + 1], char was[SKIM_TS_STEPS + 1]) {
  memset(now, 0, SKIM_TS_STEPS + 1);
  memset(was, 0, SKIM_TS_STEPS + 1);
  const gint64 last = d->pcsk && d->synced ? utc_of(d, d->last_sec) : 0;
  if (!last) { return 60; }
  const gint64 utc = last + (gint64)floor(((double)d->n - d->last_mark) / d->sec_len), first = (utc - utc % 60) / 3;
  for (guint j = 0; j < SKIM_TS_STEPS; j++) {
    const gint64 k = first + j, w = k - SKIM_TS_STEPS;
    const double at = d->last_mark + (double)(3 * k - last) * d->sec_len;       /* looked for up to next_look */
    now[j] = d->step[k % G_N_ELEMENTS(d->step)] == k ? '1' : at + PCSK_PAD > d->next_look ? ' ' : '0';
    was[j] = d->step[w % G_N_ELEMENTS(d->step)] == w ? '1' : '0';
  }
  return (guint)(utc % 60);
}

void skim_ts_dec_status(const SkimTsDec *d, SkimTsStatus *o) {
  memset(o, 0, sizeof *o);
  o->state = d->state;
  o->cn0 = d->cn0;
  o->freq_hz = d->have_f ? d->f : NAN;
  o->sec_len = d->sec_len;
  o->ok = d->ok;
  o->bad = d->bad;
  o->last = d->last;
  o->match = d->synced ? MIN(d->match, 1) : 0;
  o->minute_sec = 60;
  if (!d->synced) { return; }
  o->n = d->last_mark;
  o->count = d->last_sec;
  o->utc = utc_of(d, d->last_sec);
  if (d->pcsk) { return; }
  if (d->align >= 0) {
    o->minute_sec = second_of_minute(d, d->last_sec);
    for (guint j = 0; j <= o->minute_sec; j++) {
      const guint back = o->minute_sec - j;
      if (back >= d->nrec) { o->bits[j] = ' '; continue; }
      o->bits[j] = sym_char(d, d->rec[(d->nrec - 1 - back) % NREC].best);
    }
  }
}
