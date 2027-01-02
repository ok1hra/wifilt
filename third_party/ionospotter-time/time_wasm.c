/* time_wasm.c -- IonoSpotter's time signal decoder for WIFILT's page TIME:
 * the samples in, one JSON report out (data/time-worker.js calls it).
 * tools/build-time-assets.sh -> data/time-dsp.wasm
 *
 * Copyright (C) 2026 Dan Pech OK1HRA. GPL-3.0-or-later.
 */
#include <stdarg.h>
#include <stdio.h>

#include "timesig_dec.h"

#define API __attribute__((used, visibility("default")))
#define EVENTS 16
#define PUSH_MAX 4096

typedef struct { SkimTsTime t; double n; } TimeEv;
typedef struct {
  SkimTsDec *d;
  TimeEv time[EVENTS];
  SkimTsMeasure measure[EVENTS];
  guint ntime, nmeasure;                /* since the last report */
} Ts;

static float in[2 * PUSH_MAX];
static char out[65536];
static guint at;

static void put(const char *f, ...) {
  va_list a;
  va_start(a, f);
  const int n = vsnprintf(out + at, sizeof out - at, f, a);
  va_end(a);
  at = MIN(at + (guint)MAX(n, 0), (guint)sizeof out - 1);
}
/* a number JSON has: NAN and the infinities are null */
static void num(const char *key, double v) {
  if (isfinite(v)) { put("\"%s\":%.9g,", key, v); } else { put("\"%s\":null,", key); }
}

static void on_time(SkimTsDec *d, const SkimTsTime *t, double n, gpointer user) {
  (void)d;
  Ts *s = user;
  if (s->ntime < EVENTS) { s->time[s->ntime++] = (TimeEv){ *t, n }; }
}
static void on_measure(SkimTsDec *d, const SkimTsMeasure *m, gpointer user) {
  (void)d;
  Ts *s = user;
  if (s->nmeasure < EVENTS) { s->measure[s->nmeasure++] = *m; }
}

API float *ts_in(void) { return in; }
API int ts_in_max(void) { return PUSH_MAX; }

API Ts *ts_new(int id, double fs) {
  if (id < 0 || id >= SKIM_TS_N) { return NULL; }
  Ts *s = g_new0(Ts, 1);
  const SkimTsCb cb = { on_time, on_measure, s };
  s->d = skim_ts_dec_new((SkimTsId)id, fs, 0, &cb);
  return s;
}
API void ts_free(Ts *s) {
  if (!s) { return; }
  skim_ts_dec_free(s->d);
  g_free(s);
}
/* n complex samples from ts_in(); blank: as many of nothing (a lost packet) */
API void ts_push(Ts *s, int n, int blank) { skim_ts_dec_push(s->d, blank ? NULL : in, (guint)CLAMP(n, 0, PUSH_MAX)); }

/* the samples' clock: 1 + e of them for each nominal one (0.5 or more: not known) */
API void ts_set_clock(Ts *s, double e) { skim_ts_dec_set_clock(s->d, e); }

static void time_json(const SkimTsTime *t) {
  put("{\"utc\":%lld,\"offset_min\":%d,\"dst\":%d,\"dst_change\":%d,\"leap\":%d,\"fixed\":%d", (long long)t->utc, t->offset_min, t->dst, t->dst_change, t->leap, t->fixed);
  if (t->have_dut1) { put(",\"dut1_ms\":%d", t->dut1_ms); }
  put("}");
}

/* since: the last second (or frame, PCSK225) the page has */
API const char *ts_report(Ts *s, double since) {
  static SkimTsScopeSec sec[64];
  static SkimTsFrame frame[16];
  SkimTsStatus st;
  char was[61], now20[SKIM_TS_STEPS + 1], was20[SKIM_TS_STEPS + 1];
  at = 0;
  skim_ts_dec_status(s->d, &st);
  skim_ts_dec_minute_was(s->d, was);
  put("{\"state\":\"%s\",", skim_ts_state_name(st.state));
  num("cn0", st.cn0);
  num("freq_hz", st.freq_hz);
  num("sec_len", st.sec_len);
  num("match", st.match);
  put("\"utc\":%lld,\"n\":%.3f,\"count\":%lld,\"samples\":%llu,", (long long)st.utc, isfinite(st.n) ? st.n : 0, (long long)st.count, (unsigned long long)skim_ts_dec_samples(s->d));
  put("\"sec\":%u,\"bits\":\"%s\",\"was\":\"%s\",\"ok\":%u,\"bad\":%u,", st.minute_sec, st.bits, was, st.ok, st.bad);
  if (st.last.utc) { put("\"last\":"); time_json(&st.last); put(","); }
  if (skim_ts_dec_id(s->d) == SKIM_TS_PCSK225) {
    put("\"step_sec\":%u,", skim_ts_dec_steps(s->d, now20, was20));
    put("\"steps\":\"%s\",\"steps_was\":\"%s\",", now20, was20);
  }
  put("\"secs\":[");
  const guint ns = skim_ts_dec_scope(s->d, (gint64)since, sec, 64);
  for (guint i = ns > 20 ? ns - 20 : 0, first = 1; i < ns; i++, first = 0) {
    put("%s{\"n\":%lld,\"s\":%u,\"b\":\"%c\",\"v\":[", first ? "" : ",", (long long)sec[i].sec, sec[i].minute_sec, sec[i].sym ? sec[i].sym : '-');
    for (guint k = 0; k < SKIM_TS_SCOPE_N; k++) { put(k ? ",%d" : "%d", sec[i].v[k]); }
    put("]}");
  }
  put("],\"frames\":[");
  const guint nf = skim_ts_dec_frames(s->d, (gint64)since, frame, 16);
  for (guint i = 0; i < nf; i++) {
    const SkimTsFrame *f = &frame[i];
    put("%s{\"n\":%lld,\"ok\":%d,\"fixed\":%d,\"utc\":%lld,\"hex\":\"", i ? "," : "", (long long)f->count, f->ok, f->fixed, (long long)f->utc);
    for (guint k = 0; k < SKIM_TS_FRAME_BITS / 8; k++) { put("%02x", f->f[k]); }
    put("\",\"v\":[");
    for (guint k = 0; k < SKIM_TS_FRAME_BITS; k++) { put(k ? ",%d" : "%d", f->lv[k]); }
    put("]}");
  }
  put("],\"times\":[");
  for (guint i = 0; i < s->ntime; i++) {
    put("%s{\"n\":%.3f,\"t\":", i ? "," : "", s->time[i].n);
    time_json(&s->time[i].t);
    put("}");
  }
  put("],\"measures\":[");
  for (guint i = 0; i < s->nmeasure; i++) {
    const SkimTsMeasure *m = &s->measure[i];
    put("%s{\"n\":%.4f,\"utc\":%lld,\"se\":%.5g,\"seconds\":%u,\"match\":%.3f", i ? "," : "", m->n, (long long)m->utc, isfinite(m->se) ? m->se : 1e9, m->seconds, m->match);
    if (m->have_freq) { put(",\"freq_hz\":%.6g", m->freq_hz); }
    put("}");
  }
  put("]}");
  s->ntime = s->nmeasure = 0;
  return out;
}
