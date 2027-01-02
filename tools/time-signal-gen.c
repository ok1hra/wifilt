/* Test audio for the page TIME: a long-wave time signal as its transmitter
 * sends it (third_party/ionospotter-time/timesig_synth.c), received in USB with
 * the carrier at AUDIO_HZ, 8000 samples a second, s16le on stdout.
 *
 *   time-signal-gen STATION UTC SECONDS AUDIO_HZ CN0_DBHZ LATE_MS [PPM]
 *
 * Sample 0 is taken at UTC; the signal comes LATE_MS after that time.
 * SECONDS 0: endless. STATION "none": noise alone.
 * Built by tools/time-decoder-smoke.js and tools/time-page-native-check.sh. */
#include <math.h>
#include <stdio.h>

#include "timesig_synth.h"

static guint64 rng = 88172645463325252u;
static double uni(void) { rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; return (double)(rng >> 11) / 9007199254740992.0; }
static double gauss(void) { return sqrt(-2 * log(1 - uni())) * cos(2 * G_PI * uni()); }

static const char *const KEY[] = { "rtz", "msf", "wwvb", "rbu", "dcf77", "dcf77p", "als162", "pcsk225" };

int main(int argc, char **argv) {
  if (argc < 7) { fprintf(stderr, "usage: %s STATION UTC SECONDS AUDIO_HZ CN0 LATE_MS [PPM]\n", argv[0]); return 2; }
  int id = -1;
  for (int i = 0; i < 8; i++) { if (!strcmp(argv[1], KEY[i])) { id = i; } }
  const double t0 = atof(argv[2]), secs = atof(argv[3]), hz = atof(argv[4]), cn0 = atof(argv[5]), late = atof(argv[6]) / 1000;
  const double fs = 8000 * (1 + (argc > 7 ? atof(argv[7]) : 0) * 1e-6);
  const double amp = id < 0 ? 0 : 0.2, sd = 0.2 * sqrt(fs / pow(10, cn0 / 10)) / 2;   /* a real tone: A*A/2 over the noise density 2*sd*sd/fs */
  SkimTsSynth *s = skim_ts_synth_new((SkimTsId)(id < 0 ? 4 : id));
  enum { OS = 8 };
  for (guint64 n = 0; secs <= 0 || (double)n < secs * fs; n++) {
    double re = 0, im = 0;
    for (int o = 0; o < OS; o++) {
      const double rel = ((double)n + (o + 0.5) / OS - 0.5) / fs - late + 100;
      const double whole = floor(t0), t = rel + (t0 - whole);
      double v[2];
      skim_ts_synth_at(s, (gint64)whole - 100 + (gint64)floor(t), t - floor(t), v);
      re += v[0] / OS;
      im += v[1] / OS;
    }
    const double a = 2 * G_PI * fmod(hz * (double)n / 8000, 1);
    const double x = amp * (re * cos(a) - im * sin(a)) + sd * gauss();
    const gint16 q = (gint16)lrint(32767 * CLAMP(x, -1, 1));
    if (fwrite(&q, 2, 1, stdout) != 1) { break; }
  }
  skim_ts_synth_free(s);
  return 0;
}
