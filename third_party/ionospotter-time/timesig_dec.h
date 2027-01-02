/* timesig_dec.h — one long-wave time signal read from its complex baseband
 * (about 2 kHz a sample): its carrier, its seconds, its time code and when
 * its marks arrive, on the receiver's own sample clock (docs/TIMESIGNALS.md).
 *
 * No thread, no clock of the computer and nothing of the product inside: what
 * goes in are samples, what comes out are marks at fractions of a sample. All
 * the stations of one band are fed the same samples' indices, so what they
 * differ by does not depend on the computer's clock.
 *
 * Copyright (C) 2026 Dan Pech OK1HRA.
 * Part of IonoSpotter. GPL-3.0-or-later.
 */
#pragma once

#include <glib.h>

G_BEGIN_DECLS

/* The signals, the lowest first; DCF77 is read twice (its amplitude and its
 * phase code are two ways to the same second). MSF and WWVB share 60 kHz: a
 * receiver has the nearer (skim_timesig_near). */
typedef enum {
  SKIM_TS_RTZ, SKIM_TS_MSF, SKIM_TS_WWVB, SKIM_TS_RBU, SKIM_TS_DCF77, SKIM_TS_DCF77P, SKIM_TS_ALS162, SKIM_TS_PCSK225,
  SKIM_TS_N
} SkimTsId;

typedef struct {
  const char *key;                      /* "msf": the JSON's, the files'          */
  const char *name;                     /* "MSF"                                  */
  const char *place;                    /* "Anthorn, United Kingdom"              */
  double      hz, lat, lon;
  const char *how;                      /* what carries the time, in a few words  */
} SkimTsStation;
extern const SkimTsStation SKIM_TS_STATION[SKIM_TS_N];

typedef enum {
  SKIM_TS_NOTHING,                      /* no carrier over the noise              */
  SKIM_TS_CARRIER,                      /* a carrier, no seconds in it yet        */
  SKIM_TS_SECONDS,                      /* its seconds are followed               */
  SKIM_TS_TIME,                         /* a minute's code read, checks passed    */
  SKIM_TS_LOCKED,                       /* … and a second one says the same time  */
} SkimTsState;

/* A time code as sent, its checks passed. */
typedef struct {
  gint64   utc;                         /* unix time of the mark it names         */
  int      year, mon, day, hour, min, sec, wday;   /* as sent (local time), wday 1 = Monday */
  int      offset_min;                  /* local − UTC                            */
  gboolean dst, dst_change, leap;       /* summer time; a change, a leap second announced */
  gboolean have_dut1;
  int      dut1_ms;                     /* UT1 − UTC as sent                      */
  gboolean fixed;                       /* PCSK225: put right by its RS code      */
} SkimTsTime;

/* A window of SKIM_TS_WINDOW_S on the sample clock, measured. */
#define SKIM_TS_WINDOW_S 60
typedef struct {
  guint64  window;                      /* its number: window · 60 s · fs …       */
  double   n;                           /* the sample index of one of its second
                                         * marks (the one next to its middle)     */
  gint64   utc;                         /* the second that mark is; 0 = not known */
  double   se;                          /* standard error, samples                */
  guint    seconds;                     /* marks measured (PCSK225: frames)       */
  double   match;                       /* 0 … 1: how well the marks fit          */
  gboolean have_freq;
  double   freq_hz;                     /* the carrier off the baseband's 0 Hz    */
  double   cn0;                         /* carrier to noise density, dB-Hz        */
} SkimTsMeasure;

typedef struct _SkimTsDec SkimTsDec;

typedef struct {
  /* a minute's code read (a frame for PCSK225), checks passed */
  void (*time)(SkimTsDec *d, const SkimTsTime *t, double n, gpointer user);
  void (*measure)(SkimTsDec *d, const SkimTsMeasure *m, gpointer user);
  gpointer user;
} SkimTsCb;

typedef struct {
  SkimTsState state;
  double   cn0;                         /* dB-Hz; NAN = no carrier                */
  double   freq_hz;                     /* off the baseband's 0 Hz                */
  gint64   utc;                         /* locked/time: the second below is       */
  double   n;                           /* the newest second mark's sample index  */
  gint64   count;                       /* … that second in the decoder's own count (skim_ts_dec_scope) */
  double   sec_len;                     /* samples a second                       */
  double   match;
  guint    minute_sec;                  /* the newest second within its minute (0–59), 60 = not known */
  char     bits[61];                    /* the minute's symbols so far, one a second ('0' '1' 'M' '-') */
  guint    ok, bad;                     /* codes that passed their checks, that did not */
  SkimTsTime last;                      /* the last that passed (utc 0 = none)    */
} SkimTsStatus;

/* fs: samples a second by the receiver's own count (about 2000). lo_hz: how
 * far the receiver's oscillator is off what it was asked for by rounding and
 * by a set clock correction, so that the carrier's place gives the clock's
 * error alone (0 when unknown). */
SkimTsDec *skim_ts_dec_new(SkimTsId id, double fs, double lo_hz, const SkimTsCb *cb);
void       skim_ts_dec_free(SkimTsDec *d);
/* n complex samples (re, im), the next ones; NULL = nothing came (zeros). */
void       skim_ts_dec_push(SkimTsDec *d, const float *iq, guint n);
/* The clock's error by all the stations together, 1 + e samples for each one
 * nominal (NAN: this one's own carrier says it). */
void       skim_ts_dec_set_clock(SkimTsDec *d, double e);
void       skim_ts_dec_status(const SkimTsDec *d, SkimTsStatus *out);
guint64    skim_ts_dec_samples(const SkimTsDec *d);
SkimTsId   skim_ts_dec_id(const SkimTsDec *d);
const char *skim_ts_state_name(SkimTsState s);

/* ---- what a decoder sees, for a picture of it (the palette TIME) ---- */
/* A second laid from its own mark on: SCOPE_FROM_S before it, SCOPE_N points
 * of 10 ms. DCF77, MSF, WWVB, RBU, RTZ: the carrier's level, 100 = full. ALS162: its
 * phase, 100 = 1 rad. DCF77's phase: its code against the 512 chips, added up
 * along the second — it climbs to 100 for a 0, falls to −100 for a 1. */
#define SKIM_TS_SCOPE_N       100
#define SKIM_TS_SCOPE_FROM_S  (-0.1)
typedef struct {
  gint64   sec;                         /* the decoder's own count of it          */
  guint    minute_sec;                  /* 0–59, 60 = not known                   */
  char     sym;                         /* as SkimTsStatus.bits                   */
  gint8    v[SKIM_TS_SCOPE_N];
} SkimTsScopeSec;
/* The seconds after number `since` still held, the oldest first; at most max. */
guint      skim_ts_dec_scope(const SkimTsDec *d, gint64 since, SkimTsScopeSec *out, guint max);
/* PCSK225: a frame, bit by bit: how far each lay from the middle (±100 = a
 * whole step), what was read (its RS code's corrections in it). */
#define SKIM_TS_FRAME_BITS 96
typedef struct {
  gint64   count;                       /* frames seen, this one with them        */
  gboolean ok, fixed;
  gint64   utc;
  gint8    lv[SKIM_TS_FRAME_BITS];
  guint8   f[SKIM_TS_FRAME_BITS / 8];
} SkimTsFrame;
guint      skim_ts_dec_frames(const SkimTsDec *d, gint64 since, SkimTsFrame *out, guint max);
/* The whole minute before the one under way, as SkimTsStatus.bits ("" = not all). */
void       skim_ts_dec_minute_was(const SkimTsDec *d, char out[61]);
/* PCSK225 has no symbol a second but a frame every 3 s, its time in some of
 * them: the minute by those steps, '1' = the time read from it, '0' = gone by
 * without one, ' ' = not yet; was = the minute before. Returns the second of
 * the minute it has come to, 60 = not known (both then empty). */
#define SKIM_TS_STEPS 20
guint      skim_ts_dec_steps(const SkimTsDec *d, char now[SKIM_TS_STEPS + 1], char was[SKIM_TS_STEPS + 1]);

/* Unix time of a UTC date and back (the proleptic Gregorian calendar). */
gint64 skim_ts_unix(int y, int mo, int d, int h, int mi, int s);
/* PCSK225's frame (12 bytes on the air) → its time; FALSE = its checks fail.
 * The bytes are put right in place when the RS code could. */
gboolean skim_ts_pcsk_decode(guint8 frame[12], SkimTsTime *out);
guint8   skim_ts_crc8(const guint8 *p, guint n);
/* RS(15,9) over GF(16), x⁴ + x + 1: the six check symbols of nine; and the
 * symbols put right in place (the number of them, −1 = too many). */
void     skim_ts_rs_encode(const guint8 msg[9], guint8 par[6]);
int      skim_ts_rs_fix(guint8 cw[15]);

G_END_DECLS
