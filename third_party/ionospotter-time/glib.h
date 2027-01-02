/* The few names of GLib that IonoSpotter's timesig_*.c use, so that they build
 * without GLib: by emcc for the browser, by cc for tools/time-decoder-smoke.js. */
#pragma once
#include <limits.h>
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef int8_t gint8;     typedef uint8_t guint8;
typedef int16_t gint16;   typedef uint16_t guint16;
typedef int32_t gint32;   typedef uint32_t guint32;
typedef int64_t gint64;   typedef uint64_t guint64;
typedef int gint;         typedef unsigned guint;
typedef int gboolean;     typedef size_t gsize;
typedef float gfloat;     typedef double gdouble;
typedef char gchar;       typedef void *gpointer;
typedef const void *gconstpointer;

#ifndef TRUE
#define TRUE 1
#define FALSE 0
#endif
#define G_BEGIN_DECLS
#define G_END_DECLS
#define G_PI 3.1415926535897932384626433832795028841971693993751
#define G_N_ELEMENTS(a) (sizeof(a) / sizeof((a)[0]))
#undef MIN
#undef MAX
#undef CLAMP
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))
#define CLAMP(x, lo, hi) ((x) > (hi) ? (hi) : (x) < (lo) ? (lo) : (x))

#define G_GINT64_CONSTANT(v) INT64_C(v)
#define G_GUINT64_CONSTANT(v) UINT64_C(v)

#define g_return_val_if_fail(ok, v) do { if (!(ok)) { return (v); } } while (0)
#define g_return_if_fail(ok) do { if (!(ok)) { return; } } while (0)
#define g_new0(T, n) ((T *)calloc((n), sizeof(T)))
#define g_new(T, n) ((T *)malloc((n) * sizeof(T)))
#define g_free free

/* one thread only */
#define g_once_init_enter(p) (*(p) == 0)
#define g_once_init_leave(p, v) ((void)(*(p) = (v)))

typedef struct tm GDateTime;
static inline GDateTime *g_date_time_new_from_unix_utc(gint64 t) {
  const time_t at = (time_t)t;
  GDateTime *d = g_new0(GDateTime, 1);
  if (d && !gmtime_r(&at, d)) { g_free(d); return NULL; }
  return d;
}
#define g_date_time_unref(d) g_free(d)
#define g_date_time_get_year(d) ((d)->tm_year + 1900)
#define g_date_time_get_month(d) ((d)->tm_mon + 1)
#define g_date_time_get_day_of_month(d) ((d)->tm_mday)
#define g_date_time_get_day_of_year(d) ((d)->tm_yday + 1)
#define g_date_time_get_day_of_week(d) ((d)->tm_wday ? (d)->tm_wday : 7)
#define g_date_time_get_hour(d) ((d)->tm_hour)
#define g_date_time_get_minute(d) ((d)->tm_min)
#define g_date_time_get_second(d) ((d)->tm_sec)
static inline gint64 g_date_time_to_unix(const GDateTime *d) {
  GDateTime c = *d;
#ifdef _WIN32
  return (gint64)_mkgmtime(&c);
#else
  return (gint64)timegm(&c);
#endif
}
static inline GDateTime *g_date_time_new_utc(int y, int mo, int day, int h, int mi, double s) {
  GDateTime c = { .tm_year = y - 1900, .tm_mon = mo - 1, .tm_mday = day, .tm_hour = h, .tm_min = mi, .tm_sec = (int)s };
  return g_date_time_new_from_unix_utc(g_date_time_to_unix(&c));
}
