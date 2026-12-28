// Native regression test for swr_sweep.h -- SWR over a band.
//
//   g++ -std=c++11 -Wall -Wextra -o /tmp/swr-sweep-smoke tools/swr-sweep-smoke.cpp && /tmp/swr-sweep-smoke
//
// A simulated ICOM in simulated time. Checked: ICOM's meter scale; nothing is
// keyed before tuner, split, mode and the reduced power are read back; the
// power is never raised; every way a run can end (done, stop, silent page, no
// power, lost link, a radio that ignores the power, lost PTT-off commands)
// leaves the radio receiving with the operator's settings.

#include "../swr_sweep.h"
#include <cstdio>

static int failures = 0, checks = 0;
static void ok(const char *name, bool condition) {
  checks++;
  if (!condition) { failures++; std::printf("FAIL %s\n", name); }
}

struct Radio {
  uint8_t split = 1, dtx = 0, atu = 1, mode[3] = {1, 1, 2}, power[2] = {0x02, 0x00}, hz[5], tx = 0;
  bool atuKnown = true, powerDeaf = false, noPower = false;
  int lostOff = 0;                    // so many PTT-off commands get lost
  int keys = 0, badKeys = 0; uint32_t keyedMs = 0, longest = 0, keyAt = 0;
  Radio() { swrBcdHz(14074000, hz); }

  // body in, reply frame to the sweep
  void cmd(SwrSweep &s, const uint8_t *b, size_t n, uint32_t now) {
    uint8_t *item = nullptr; size_t head = 2, size = 1;
    switch (b[0]) {
      case 0x0F: item = &split; head = 1; break;
      case 0x21: item = &dtx; break;
      case 0x1C: item = b[1] ? &atu : &tx; break;
      case 0x26: item = mode; size = 3; break;
      case 0x14: item = power; size = 2; break;
      case 0x03: case 0x05: item = hz; head = 1; size = 5; break;
    }
    if (b[0] == 0x1C && b[1] == 1 && !atuKnown) return;
    if (b[0] == 0x15) {
      uint8_t f[] = {0xFE, 0xFE, 0xE1, 0xA4, 0x15, b[1], 0, 0, 0xFD};
      if (tx && !noPower) f[7] = b[1] == 0x11 ? 0x25 : 0x48;
      swrOnFrame(s, f, sizeof(f)); return;
    }
    if (n > head) {
      if (b[0] == 0x14 && powerDeaf) return;
      if (b[0] == 0x1C && b[1] == 0) {
        if (!b[2] && lostOff > 0) { lostOff--; return; }
        if (b[2] && !tx) { keys++; keyAt = now; if (split || (atuKnown && atu) || mode[0] != 4 || power[0] || power[1] > 0x26) badKeys++; }
        if (!b[2] && tx) { uint32_t d = now - keyAt; if (d > longest) longest = d; }
      }
      memcpy(item, b + head, size); return;
    }
    uint8_t f[16] = {0xFE, 0xFE, 0xE1, 0xA4}; size_t l = 4;
    memcpy(f + l, b, head); l += head; memcpy(f + l, item, size); l += size; f[l++] = 0xFD;
    swrOnFrame(s, f, l);
  }
  bool restored() const {
    uint8_t h[5]; swrBcdHz(14074000, h);
    return !tx && split == 1 && atu == 1 && mode[0] == 1 && mode[1] == 1 && mode[2] == 2 &&
           power[0] == 2 && power[1] == 0 && memcmp(h, hz, 5) == 0;
  }
};

static uint32_t now = 1000;
struct Opt { uint32_t stopAt, silentAt, linkFrom, linkTo; };
static void run(SwrSweep &s, Radio &r, Opt o = Opt{0, 0, 0, 0}) {
  uint32_t t0 = now;
  for (; s.busy() && now - t0 < 200000; now += 10) {
    uint32_t t = now - t0;
    if (!o.silentAt || t < o.silentAt) s.seenMs = now;
    if (o.stopAt && t >= o.stopAt) swrStop(s, "stop", now);
    bool link = !(o.linkTo && t >= o.linkFrom && t < o.linkTo);
    uint8_t out[8];
    size_t n = swrTick(s, now, link, out);
    if (n) r.cmd(s, out, n, now);
    if (s.phase == SwrSweep::HOLD && s.done >= s.count) swrStop(s, "", now);
  }
}
static bool is(const SwrSweep &s, const char *e) { return !s.busy() && strcmp(s.error, e) == 0; }

int main() {
  ok("ICOM's scale", swrFromRaw(0, false) == 100 && swrFromRaw(48, false) == 150 &&
     swrFromRaw(80, false) == 200 && swrFromRaw(120, false) == 300 && swrFromRaw(255, false) == 637);
  ok("local-trx's scale", swrFromRaw(20, true) == 150 && swrFromRaw(80, true) == 300);
  uint32_t hz[3] = {14001000, 14175000, 14349000};

  { SwrSweep s; Radio r;
    ok("accepted", !swrStart(s, 0, false, 10, hz, 3, now));
    ok("a second start refused", swrStart(s, 0, false, 10, hz, 3, now) != nullptr);
    run(s, r);
    ok("done, restored", is(s, "") && r.restored());
    ok("three points, SWR 1.5", s.done == 3 && s.pts[0].swr == 150 && s.pts[2].swr == 150 && s.pts[2].po == 25);
    ok("three keys, each on the measuring settings", r.keys == 3 && r.badKeys == 0); }
  { SwrSweep s; Radio r; r.power[0] = 0; r.power[1] = 0x13; swrStart(s, 0, false, 10, hz, 1, now);
    uint8_t v[5]; s.have = 1 << SwrSweep::POWER; memcpy(s.saved[SwrSweep::POWER], r.power, 2);
    swrMeasureValue(s, SwrSweep::POWER, v); ok("5 % is not raised to 10 %", v[0] == 0 && v[1] == 0x13); }
  { SwrSweep s; Radio r; r.atuKnown = false; swrStart(s, 0, false, 10, hz, 3, now); run(s, r);
    ok("a radio without a tuner command", is(s, "") && s.done == 3 && r.badKeys == 0); }
  for (uint32_t t = 20; t < 3000; t += 30) {
    SwrSweep s; Radio r; swrStart(s, 0, false, 10, hz, 3, now); run(s, r, Opt{t, 0, 0, 0});
    if (!r.restored() || s.busy()) { ok("stopped at any moment: restored", false); break; }
  }
  { SwrSweep s; Radio r; swrStart(s, 0, false, 10, hz, 3, now); run(s, r, Opt{0, 300, 0, 0});
    ok("a page gone silent", r.restored() && !s.busy()); }
  { SwrSweep s; Radio r; r.powerDeaf = true; swrStart(s, 0, false, 10, hz, 3, now); run(s, r);
    ok("the power not confirmed: never keyed", is(s, "setup") && r.keys == 0 && !r.tx); }
  { SwrSweep s; Radio r; r.noPower = true; uint32_t five[5] = {14001000, 14100000, 14200000, 14250000, 14300000};
    swrStart(s, 0, false, 10, five, 5, now); run(s, r);
    ok("no power: given up after four", is(s, "nopower") && r.keys == 4 && r.restored() && r.longest < 2200); }
  { SwrSweep s; Radio r; r.lostOff = 7; swrStart(s, 0, false, 10, hz, 3, now); run(s, r);
    ok("PTT off repeated until the radio obeys", is(s, "") && r.restored()); }
  { SwrSweep s; Radio r; swrStart(s, 0, false, 10, hz, 3, now); run(s, r, Opt{0, 0, 500, 9000});
    ok("link lost and back: restored", is(s, "link") && r.restored()); }
  { SwrSweep s; Radio r; swrStart(s, 0, false, 10, hz, 3, now); run(s, r, Opt{0, 0, 500, 199000});
    ok("link gone for good: says so", is(s, "restore")); }
  { SwrSweep s; Radio r; swrStart(s, 0, false, 10, hz, 3, now);
    uint8_t f[] = {0xFE, 0xFE, 0, 0xA4, 0x00, 0, 0, 0, 0x14, 0, 0xFD}, m[] = {0xFE, 0xFE, 0xE1, 0xA4, 0x1C, 0, 1, 0xFD};
    ok("borrowed frequency hidden, TX state not", swrOnFrame(s, f, sizeof(f)) && !swrOnFrame(s, m, sizeof(m))); }

  std::printf("%d/%d\n", checks - failures, checks);
  return failures ? 1 : 0;
}
