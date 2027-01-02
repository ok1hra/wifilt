/* timesig_synth.c — see timesig_synth.h. Written from the formats' own
 * descriptions (docs/TIMESIGNALS.md), apart from the decoder.
 *
 * Copyright (C) 2026 Dan Pech OK1HRA.
 * Part of IonoSpotter. GPL-3.0-or-later.
 */
#include "timesig_synth.h"

#include <math.h>
#include <string.h>

struct _SkimTsSynth {
  SkimTsId id;
  gint64   minute;                      /* the one a[], b[] are for, −1 = none    */
  guint8   a[60], b[60];                /* WWVB's b[]: its phase code             */
  gint8    chip[512];
  gint64   slot;                        /* PCSK225: the 3 s frame[] is for        */
  guint8   frame[12];
  gboolean sends;
  double   prog[4];                     /* the programme's tones, phase           */
};

SkimTsSynth *skim_ts_synth_new(SkimTsId id) {
  SkimTsSynth *s = g_new0(SkimTsSynth, 1);
  s->id = id == SKIM_TS_DCF77P ? SKIM_TS_DCF77 : id;
  s->minute = s->slot = -1;
  /* the 512 chips: a 9-bit register, its feedback at 0x110, all zero once */
  guint r = 0;
  for (guint i = 0; i < 512; i++) {
    s->chip[i] = r & 1 ? 1 : -1;
    const guint out = r & 1;
    r >>= 1;
    if (out ^ (r == 0)) { r ^= 0x110; }
  }
  return s;
}

void skim_ts_synth_free(SkimTsSynth *s) { g_free(s); }

/* summer time in the EU: the last Sunday of March 01 UTC … of October */
static gboolean eu_summer(gint64 utc) {
  GDateTime *t = g_date_time_new_from_unix_utc(utc);
  const int y = g_date_time_get_year(t);
  g_date_time_unref(t);
  gint64 e[2];
  for (int i = 0; i < 2; i++) {
    GDateTime *x = g_date_time_new_utc(y, i ? 10 : 3, 31, 1, 0, 0);
    e[i] = g_date_time_to_unix(x) - 86400 * (gint64)(g_date_time_get_day_of_week(x) % 7);
    g_date_time_unref(x);
  }
  return utc >= e[0] && utc < e[1];
}

int skim_ts_synth_offset(SkimTsId id, gint64 utc) {
  return id == SKIM_TS_RBU || id == SKIM_TS_RTZ ? 180 : id == SKIM_TS_WWVB ? 0 : (id == SKIM_TS_MSF ? 0 : 60) + (eu_summer(utc) ? 60 : 0);
}

/* n decimal digits' bits of v at b[at …]: weights in order w */
static void put(guint8 *b, guint at, guint v, const guint8 *w, guint n) {
  guint tens = v / 10, ones = v % 10;
  for (guint i = 0; i < n; i++) { b[at + i] = w[i] >= 10 ? (tens & (w[i] / 10u)) != 0 : (ones & w[i]) != 0; }
}

static guint8 parity(const guint8 *b, guint from, guint to) {
  guint8 p = 0;
  for (guint i = from; i <= to; i++) { p ^= b[i]; }
  return p;
}

/* WWVB, the minute it names being its own: the amplitude's code, and the
 * phase's as NIST's Enhanced WWVB Broadcast Format 1.01 has it. */
static void wwvb_make(SkimTsSynth *s, gint64 utc) {
  static const guint8 DOWN[] = { 80, 40, 20, 10, 8, 4, 2, 1 };
  GDateTime *t = g_date_time_new_from_unix_utc(utc);
  const guint y = (guint)g_date_time_get_year(t), yd = (guint)g_date_time_get_day_of_year(t);
  const guint mo = (guint)g_date_time_get_month(t);
  guint8 *a = s->a, *b = s->b, v[8];
  memset(a, 0, 60);
  memset(b, 0, 60);
  put(v, 0, (guint)g_date_time_get_minute(t), DOWN + 1, 7);
  memcpy(a + 1, v, 3);
  memcpy(a + 5, v + 3, 4);
  put(v, 0, (guint)g_date_time_get_hour(t), DOWN + 2, 6);
  memcpy(a + 12, v, 2);
  memcpy(a + 15, v + 2, 4);
  a[22] = yd >= 200;
  a[23] = yd / 100 % 2;
  put(v, 0, yd % 100, DOWN, 8);
  memcpy(a + 25, v, 4);
  memcpy(a + 30, v + 4, 4);
  a[37] = 1;                            /* DUT1 −0.1 s                            */
  a[43] = 1;
  put(v, 0, y % 100, DOWN, 8);
  memcpy(a + 45, v, 4);
  memcpy(a + 50, v + 4, 4);
  a[55] = y % 4 == 0;
  a[57] = a[58] = mo > 3 && mo < 11;    /* the summer time, near enough           */
  a[0] = 2;
  for (guint i = 9; i < 60; i += 10) { a[i] = 2; }
  g_date_time_unref(t);
  static const guint8 SYNC[13] = { 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 0, 0 };
  static const guint8 PAR[5][15] = { { 23, 21, 20, 17, 16, 15, 14, 13, 9, 8, 6, 5, 4, 2, 0 }, { 24, 22, 21, 18, 17, 16, 15, 14, 10, 9, 7, 6, 5, 3, 1 },
                                     { 25, 23, 22, 19, 18, 17, 16, 15, 11, 10, 8, 7, 6, 4, 2 }, { 24, 21, 19, 18, 15, 14, 13, 12, 11, 7, 6, 4, 3, 2, 0 },
                                     { 25, 22, 20, 19, 16, 15, 14, 13, 12, 8, 7, 5, 4, 3, 1 } };
  const guint32 n = (guint32)((utc - 946684800) / 60);    /* minutes since 2000 */
  memcpy(b, SYNC, 13);
  for (guint k = 0; k < 5; k++) {
    for (guint i = 0; i < 15; i++) { b[17 - k] ^= (n >> PAR[k][i]) & 1; }
  }
  guint at = 18;
  for (int i = 25; i >= 0; i--, at++) {
    if (at == 19 || at == 29 || at == 39) { at++; }
    b[at] = (n >> i) & 1;
  }
  b[19] = n & 1;
  static const guint8 LS[2][5] = { { 0, 1, 0, 0, 0 }, { 0, 0, 0, 1, 1 } };
  const guint8 *ls = LS[a[58]];
  b[47] = ls[0];
  b[48] = ls[1];
  memcpy(b + 50, ls + 2, 3);
  memcpy(b + 53, "\0\1\1\0\1\1", 6);
}

static void minute_make(SkimTsSynth *s, gint64 utc) {     /* the minute beginning at utc */
  if (s->id == SKIM_TS_WWVB) {
    wwvb_make(s, utc);
    return;
  }
  const gint64 next = utc + 60;
  const int off = skim_ts_synth_offset(s->id, next);
  GDateTime *t = g_date_time_new_from_unix_utc(next + 60 * off);
  const guint y = (guint)g_date_time_get_year(t) % 100, mo = (guint)g_date_time_get_month(t),
              d = (guint)g_date_time_get_day_of_month(t), wd = (guint)g_date_time_get_day_of_week(t),
              h = (guint)g_date_time_get_hour(t), mi = (guint)g_date_time_get_minute(t);
  g_date_time_unref(t);
  guint8 *a = s->a, *b = s->b;
  memset(a, 0, 60);
  memset(b, 0, 60);
  static const guint8 UP[] = { 1, 2, 4, 8, 10, 20, 40, 80 }, DOWN[] = { 80, 40, 20, 10, 8, 4, 2, 1 };
  if (s->id == SKIM_TS_DCF77 || s->id == SKIM_TS_ALS162) {
    if (s->id == SKIM_TS_DCF77) {
      for (guint i = 1; i < 15; i++) { a[i] = (utc / 60 * 2654435761u >> i) & 1; }   /* the weather's */
    }
    a[17] = off == 120;
    a[18] = off == 60;
    a[20] = 1;
    put(a, 21, mi, UP, 7);
    a[28] = parity(a, 21, 27);
    put(a, 29, h, UP, 6);
    a[35] = parity(a, 29, 34);
    put(a, 36, d, UP, 6);
    a[42] = wd & 1;
    a[43] = (wd >> 1) & 1;
    a[44] = (wd >> 2) & 1;
    put(a, 45, mo, UP, 5);
    put(a, 50, y, UP, 8);
    a[58] = parity(a, 36, 57);
  } else if (s->id == SKIM_TS_MSF) {
    put(a, 17, y, DOWN, 8);
    put(a, 25, mo, DOWN + 3, 5);
    put(a, 30, d, DOWN + 2, 6);
    const guint w0 = wd % 7;
    a[36] = w0 >> 2;
    a[37] = (w0 >> 1) & 1;
    a[38] = w0 & 1;
    put(a, 39, h, DOWN + 2, 6);
    put(a, 45, mi, DOWN + 1, 7);
    memset(a + 53, 1, 6);
    b[9] = 1;                           /* DUT1 −0.1 s                             */
    b[54] = !parity(a, 17, 24);
    b[55] = !parity(a, 25, 35);
    b[56] = !parity(a, 36, 38);
    b[57] = !parity(a, 39, 51);
    b[58] = off == 60;
  } else {                              /* RBU, RTZ                                */
    a[11] = a[12] = 1;                  /* dUT1 −0.04 s                            */
    a[22] = a[23] = 1;                  /* Moscow is 3 h ahead                     */
    put(a, 25, y, DOWN, 8);
    put(a, 33, mo, DOWN + 3, 5);
    a[38] = (wd >> 2) & 1;
    a[39] = (wd >> 1) & 1;
    a[40] = wd & 1;
    put(a, 41, d, DOWN + 2, 6);
    put(a, 47, h, DOWN + 2, 6);
    put(a, 53, mi, DOWN + 1, 7);
    a[1] = a[2] = 0;
    b[9] = 1;
    guint tjd = (guint)((next + 10800) / 86400 + 40587 - 40000) % 10000;
    for (guint k = 0; k < 4; k++, tjd /= 10) {
      for (guint i = 0; i < 4; i++) { b[33 - 4 * k - i] = (tjd % 10 >> i) & 1; }
    }
    b[49] = parity(b, 18, 25);
    b[50] = parity(b, 26, 33);
    b[53] = parity(a, 18, 24);
    b[54] = parity(a, 25, 32);
    b[55] = parity(a, 33, 40);
    b[56] = parity(a, 41, 46);
    b[57] = parity(a, 47, 52);
    b[58] = parity(a, 53, 59);
    a[0] = b[0] = 1;
  }
}

static double tri(double t) {           /* ALS162's element                        */
  return t <= 0 || t >= 0.1 ? 0 : t < 0.025 ? t / 0.025 : t < 0.075 ? 1 - (t - 0.025) / 0.025 : -1 + (t - 0.075) / 0.025;
}

static gint64 floor_to(gint64 v, gint64 q) { return v - ((v % q) + q) % q; }

/* PCSK225: the frame of the slot at utc — the time in slot 0 of a minute
 * and in one of three of the others; else another message or nothing. */
static void slot_make(SkimTsSynth *s, gint64 utc) {
  const guint n = (guint)(utc % 60) / 3;
  s->sends = n == 0 || n % 4 != 3;
  const gboolean time = n == 0 || n % 5 == 2;
  guint8 *f = s->frame;
  memset(f, 0, 12);
  f[0] = f[1] = 0x55;
  if (!time) {
    static const guint8 X[10] = { 0x70, 0x65, 0x15, 0x0E, 0x93, 0x64, 0x64, 0x3F, 0x80, 0x6C };
    memcpy(f + 2, X, 10);
    return;
  }
  f[2] = 0x60;
  const guint64 S = (guint64)(utc - 946684800) / 3, off = (guint64)skim_ts_synth_offset(s->id, utc) / 60;
  guint64 v = S << 7 | (off & 1) << 6 | (off >> 1 & 1) << 5;
  v ^= G_GUINT64_CONSTANT(0x0A47554D2B) & G_GUINT64_CONSTANT(0x1FFFFFFFFF);
  v |= (guint64)5 << 37;
  for (guint i = 0; i < 5; i++) { f[3 + i] = (guint8)(v >> (32 - 8 * i)); }
  guint8 m[9], p[6];
  for (guint i = 0; i < 9; i++) { m[i] = (v >> (33 - 4 * i)) & 15; }
  skim_ts_rs_encode(m, p);
  for (guint i = 0; i < 3; i++) { f[8 + i] = (guint8)(p[2 * i] << 4 | p[2 * i + 1]); }
  f[11] = skim_ts_crc8(f + 3, 5);
}

void skim_ts_synth_at(SkimTsSynth *s, gint64 utc, double t, double out[2]) {
  double level = 1, ph = 0;
  if (s->id == SKIM_TS_PCSK225) {
    const gint64 sl = floor_to(utc, 3);
    if (sl != s->slot) { s->slot = sl; slot_make(s, sl); }
    const double u = (double)(utc - sl) + t;
    double now = 1, was = 1;            /* 1: the normal phase                     */
    const guint k = (guint)(u / 0.02);
    if (s->sends && k < 97) {
      now = k < 96 ? (s->frame[k / 8] >> (7 - k % 8)) & 1 : 1;
      was = k ? (s->frame[(k - 1) / 8] >> (7 - (k - 1) % 8)) & 1 : 1;
    }
    ph = (was + (now - was) * (u / 0.02 - k) - 1) * G_PI / 4;
    /* the programme: a few tones of a voice, on and off */
    const double x = (double)(utc % 1000) + t;
    level = 1 + 0.35 * (0.6 + 0.4 * sin(2 * G_PI * 0.7 * x)) *
                    (sin(2 * G_PI * 180 * x) + 0.6 * sin(2 * G_PI * 431 * x + 1) + 0.5 * sin(2 * G_PI * 790 * x + 2)) / 2.1 * 1.6;
    out[0] = level * cos(ph);
    out[1] = level * sin(ph);
    return;
  }
  const gint64 m = floor_to(utc, 60);
  if (m != s->minute) { s->minute = m; minute_make(s, m); }
  const guint j = (guint)(utc - m);
  switch (s->id) {
    case SKIM_TS_MSF:
      if (j == 0 ? t < 0.5 : t < 0.1 || (t < 0.2 && s->a[j]) || (t >= 0.2 && t < 0.3 && s->b[j])) { level = 0; }
      break;
    case SKIM_TS_WWVB:                  /* turned round from 0.1 s on, up to 0.1 s into the next one; second 59 is a 0 */
      if (t < (s->a[j] == 2 ? 0.8 : s->a[j] ? 0.5 : 0.2)) { level = 0.1413; }
      if (t < 0.1 ? j && s->b[j - 1] : s->b[j]) { level = -level; }
      break;
    case SKIM_TS_DCF77: {
      if (j < 59 && t < (s->a[j] ? 0.2 : 0.1)) { level = 0.15; }
      const double c = (t - 0.2) * 77500 / 120;
      if (c >= 0 && c < 512) {
        const guint8 bit = j < 10 ? 1 : j < 15 || j == 59 ? 0 : s->a[j];
        ph = (bit ? -1 : 1) * s->chip[(int)c] * 15.6 * G_PI / 180;
      }
      break;
    }
    case SKIM_TS_ALS162: {
      if (j < 59) { ph = tri(t + 0.05) + (s->a[j] ? tri(t - 0.05) : 0); }
      if (j < 58 && t > 0.95) { ph = tri(t - 0.95); }     /* the next second's, begun  */
      if (j == 59 && t > 0.95) { ph = tri(t - 0.95); }
      /* the rest of the second carries other data: its own ramps */
      if (j < 59 && t > 0.15 && t < 0.85) {
        const int k = (int)((t - 0.15) / 0.1);
        if (((guint)(utc * 7 + k * 13) * 2654435761u >> 28) & 1) { ph = tri(t - 0.15 - 0.1 * k); }
      }
      break;
    }
    default: {                          /* RBU, RTZ                                */
      const int k = (int)(t * 10);
      const double u = t - 0.1 * k;
      const gboolean one = k == 0 ? s->a[j] : k == 1 ? s->b[j] : k == 9 || (k >= 7 && j == 59);
      if (u >= 0.095) { level = 0; }
      if (u >= 0.01 && u < 0.09) { ph = -0.698 * sin(2 * G_PI * (one ? 312.5 : 100) * (u - 0.01)); }
    }
  }
  out[0] = level * cos(ph);
  out[1] = level * sin(ph);
}
