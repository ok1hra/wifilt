#pragma once

// SWR over a band: the radio is keyed at one frequency after another and its
// own SWR meter read. Shared by the firmware sketch and a host regression test
// (tools/swr-sweep-smoke.cpp), so the sequencing is exercised without a radio.
//
// The page (data/swr.js) decides WHICH frequencies, in batches: a coarse pass,
// then finer ones where the SWR is low. Everything that touches the
// transmitter is decided here, so a browser that dies can neither leave the
// carrier up nor the radio on the measuring settings:
//   SAVE     read what will be changed: split, dTX, tuner, mode, power, frequency
//   PREP     split/dTX/tuner off, RTTY, reduced power -- each read back; the
//            radio is not keyed before all of them are confirmed
//   TUNE     next frequency, read back
//   KEY      PTT on, settle, Po and SWR until two SWR readings agree
//   UNKEY    PTT off, read back, retried until the radio says RX
//   HOLD     batch done, waiting for the page's next one
//   RESTORE  everything back, read back
// The page has to keep asking (SWR_OWNER_MS); silence ends the run the same way
// the STOP button does.
//
// RTTY because its idle state is a plain carrier: it is what ICOM's manuals
// prescribe for measuring SWR, with the antenna tuner off.

#include <stdint.h>
#include <stddef.h>
#include <string.h>

static const uint8_t  SWR_BATCH_MAX   = 48;
static const uint32_t SWR_OWNER_MS    = 5000;
static const uint32_t SWR_REPLY_MS    = 700;    // the LAN client may wait 500 ms for a dead poll
static const uint32_t SWR_GAP_MS      = 40;     // write -> read-back
static const uint32_t SWR_KEY_MAX_MS  = 1800;   // the longest one point may be keyed
static const uint32_t SWR_SETTLE_MS   = 150;    // PTT -> first meter reading
static const uint32_t SWR_SETTLE_LTX_MS = 700;  // local-trx polls its meters every 300 ms
static const uint32_t SWR_LINK_MS     = 60000;  // how long a lost link is waited for
static const uint8_t  SWR_TRIES       = 6;
static const uint8_t  SWR_RESTORE_TRIES = 15;
static const uint8_t  SWR_DEAD_POINTS = 4;      // this many points without power: give up

// ICOM's meter scale (every CI-V manual): 0 = 1.0, 48 = 1.5, 80 = 2.0, 120 = 3.0.
// Above it the scale is not specified; the last slope is carried on, to 9.99.
// local-trx makes its raw value from hamlib's SWR as (swr - 1) * 40.
inline uint16_t swrFromRaw(uint16_t raw, bool localTrx) {   // x100
  uint32_t v;
  if (localTrx)       v = 100 + raw * 5u / 2;
  else if (raw <= 48) v = 100 + raw * 50u / 48;
  else if (raw <= 80) v = 150 + (raw - 48) * 50u / 32;
  else                v = 200 + (raw - 80) * 100u / 40;
  return v > 999 ? 999 : (uint16_t)v;
}

struct SwrSweep {
  enum Phase : uint8_t { IDLE = 0, SAVE, PREP, TUNE, KEY, UNKEY, HOLD, RESTORE };
  enum Item  : uint8_t { SPLIT = 0, DTX, ATU, MODE, POWER, FREQ, TXON, ITEMS };
  struct Point { uint32_t hz; uint16_t swr; uint16_t po; };   // swr 0 = no reading

  Phase phase = IDLE;
  uint16_t id = 0;             // the run, so a second page cannot keep it alive
  uint8_t slot = 0xFF;
  bool localTrx = false;
  uint8_t level = 26;          // 14 0A, 0-255
  const char *error = "";      // why the last run ended early
  bool stopping = false;

  Point pts[SWR_BATCH_MAX];
  uint8_t count = 0, done = 0, batch = 0;
  uint8_t dead = 0;            // points in a row without power
  bool anyPower = false;

  uint8_t saved[ITEMS][5];
  uint8_t have = 0;            // bit per item: saved[] is valid
  uint8_t touched = 0;         // bit per item: written, so to be restored
  uint8_t cur = 0;             // item in SAVE / PREP / RESTORE

  // one exchange at a time
  enum Step : uint8_t { START = 0, GAP, READ };
  Step step = START;
  uint8_t tries = 0;
  uint8_t ask[2]; uint8_t askLen = 0;
  uint8_t reply[8]; uint8_t replyLen = 0;
  bool got = false;
  uint32_t at = 0;             // of the step
  uint32_t phaseMs = 0, seenMs = 0, linkMs = 0;
  uint16_t lastRaw = 0, po = 0;
  bool haveRaw = false, askPo = true;

  bool busy() const { return phase != IDLE; }
  bool keyed() const { return phase == KEY || phase == UNKEY; }
  void enter(Phase p, uint32_t now) { phase = p; phaseMs = now; step = START; tries = 0; cur = 0; got = false; askLen = 0; }
  void nextItem() { cur++; step = START; tries = 0; got = false; askLen = 0; }
};

inline uint8_t swrItemRead(uint8_t item, uint8_t *b) {
  static const uint8_t cmd[SwrSweep::ITEMS][3] = {
    {0x0F, 0, 1}, {0x21, 0x02, 2}, {0x1C, 0x01, 2}, {0x26, 0x00, 2}, {0x14, 0x0A, 2}, {0x03, 0, 1}, {0x1C, 0x00, 2} };
  b[0] = cmd[item][0]; b[1] = cmd[item][1];
  return cmd[item][2];
}
inline uint8_t swrItemSize(uint8_t item) {
  static const uint8_t n[SwrSweep::ITEMS] = {1, 1, 1, 3, 2, 5, 1};
  return n[item];
}

inline void swrBcdHz(uint32_t hz, uint8_t *b) {
  for (uint8_t i = 0; i < 5; i++) { b[i] = (uint8_t)((hz % 10) | ((hz / 10 % 10) << 4)); hz /= 100; }
}
inline uint16_t swrBcdLevel(const uint8_t *b) {
  return (uint16_t)((b[0] >> 4) * 1000 + (b[0] & 15) * 100 + (b[1] >> 4) * 10 + (b[1] & 15));
}

// Does a read-back confirm what was written? The filter of 26 00 may follow the
// mode, and the power is quantised by the radio -- but never above the target.
inline bool swrItemSame(uint8_t item, const uint8_t *want, const uint8_t *is) {
  if (item == SwrSweep::MODE) return want[0] == is[0] && want[1] == is[1];
  if (item == SwrSweep::POWER) {
    int w = swrBcdLevel(want), i = swrBcdLevel(is);
    return i <= w + 2 && i >= w - 4;
  }
  return memcmp(want, is, swrItemSize(item)) == 0;
}

// Every CI-V frame of the run's radio (FE FE <to> <from> <cmd> ... FD). True =
// keep it from the CAT state: frequency, mode and power are borrowed, and the
// pages, the band decoder and TrxNet go on seeing the operator's own.
inline bool swrOnFrame(SwrSweep &s, const uint8_t *f, size_t len) {
  if (!s.busy() || len < 6) return false;
  const uint8_t *b = f + 4;
  size_t n = len - 5;
  if (s.step == SwrSweep::READ && s.askLen && n > s.askLen && n <= sizeof(s.reply) &&
      memcmp(b, s.ask, s.askLen) == 0) {
    memcpy(s.reply, b, n);
    s.replyLen = (uint8_t)n;
    s.got = true;
  }
  return b[0] == 0x00 || b[0] == 0x01 || b[0] == 0x03 || b[0] == 0x04 || b[0] == 0x26 ||
         (b[0] == 0x14 && b[1] == 0x0A);
}

enum SwrDid : uint8_t { SWR_WAIT = 0, SWR_OK, SWR_FAIL };

inline size_t swrAsk(SwrSweep &s, uint8_t a, uint8_t b, uint8_t n, uint32_t now, uint8_t *out) {
  s.ask[0] = a; s.ask[1] = b; s.askLen = n;
  s.got = false; s.step = SwrSweep::READ; s.at = now;
  out[0] = a; out[1] = b;
  return n;
}

// Read one item into dst.
inline SwrDid swrGet(SwrSweep &s, uint8_t item, uint8_t *dst, uint32_t now, uint8_t *out, size_t &n) {
  if (s.step == SwrSweep::READ) {
    if (s.got && s.replyLen >= s.askLen + swrItemSize(item)) {
      memcpy(dst, s.reply + s.askLen, swrItemSize(item));
      return SWR_OK;
    }
    if (!s.got && now - s.at < SWR_REPLY_MS) return SWR_WAIT;
    if (++s.tries >= 3) return SWR_FAIL;
  }
  uint8_t b[2]; uint8_t bn = swrItemRead(item, b);
  n = swrAsk(s, b[0], b[1], bn, now, out);
  return SWR_WAIT;
}

// Write one item and read it back until the radio reports it.
inline SwrDid swrPut(SwrSweep &s, uint8_t item, const uint8_t *want, uint8_t maxTries,
                     uint32_t now, uint8_t *out, size_t &n) {
  uint8_t b[2]; uint8_t bn = swrItemRead(item, b);
  if (s.step == SwrSweep::READ) {
    if (s.got && s.replyLen >= s.askLen + swrItemSize(item) && swrItemSame(item, want, s.reply + s.askLen)) return SWR_OK;
    if (!s.got && now - s.at < SWR_REPLY_MS) return SWR_WAIT;
    if (maxTries && ++s.tries >= maxTries) return SWR_FAIL;
    s.step = SwrSweep::START;
  }
  if (s.step == SwrSweep::START) {
    if (item == SwrSweep::FREQ) b[0] = 0x05;      // read 03, write 05
    memcpy(out, b, bn);
    memcpy(out + bn, want, swrItemSize(item));
    n = bn + swrItemSize(item);
    s.step = SwrSweep::GAP; s.at = now; s.askLen = 0;
    return SWR_WAIT;
  }
  if (now - s.at < SWR_GAP_MS) return SWR_WAIT;
  n = swrAsk(s, b[0], b[1], bn, now, out);
  return SWR_WAIT;
}

// The measuring value of an item; false = nothing to change.
inline bool swrMeasureValue(const SwrSweep &s, uint8_t item, uint8_t *v) {
  if (!(s.have & (1 << item))) return false;
  const uint8_t *is = s.saved[item];
  switch (item) {
    case SwrSweep::SPLIT:                         // 01 split, 11/12 = DUP-/DUP+
      if (is[0] == 0x00 || is[0] == 0x10) return false;
      v[0] = is[0] >= 0x10 ? 0x10 : 0x00; return true;
    case SwrSweep::DTX: case SwrSweep::ATU:
      v[0] = 0; return is[0] != 0;
    case SwrSweep::MODE:                          // RTTY, no DATA, FIL1
      v[0] = 0x04; v[1] = 0; v[2] = 1; return true;
    case SwrSweep::POWER: {                       // never more than the operator had
      uint16_t l = swrBcdLevel(is) < s.level ? swrBcdLevel(is) : s.level;
      v[0] = (uint8_t)(l / 100); v[1] = (uint8_t)((l / 10 % 10) << 4 | l % 10); return true;
    }
  }
  return false;
}

// nullptr = accepted.
inline const char *swrBatch(SwrSweep &s, const uint32_t *hz, uint8_t count, uint32_t now) {
  if (!count || count > SWR_BATCH_MAX) return "points";
  for (uint8_t i = 0; i < count; i++) {
    if (hz[i] < 1800000 || hz[i] > 1300000000) return "points";
    s.pts[i].hz = hz[i]; s.pts[i].swr = 0; s.pts[i].po = 0;
  }
  s.count = count; s.done = 0; s.batch++; s.seenMs = now;
  return nullptr;
}
inline const char *swrStart(SwrSweep &s, uint8_t slot, bool localTrx, uint8_t percent,
                            const uint32_t *hz, uint8_t count, uint32_t now) {
  if (s.busy()) return "busy";
  if (percent < 1 || percent > 50) return "power";
  s.batch = 0;
  const char *err = swrBatch(s, hz, count, now);
  if (err) return err;
  s.id++; s.slot = slot; s.localTrx = localTrx;
  s.level = (uint8_t)((percent * 255 + 50) / 100);
  s.error = ""; s.stopping = false; s.dead = 0; s.anyPower = false; s.have = s.touched = 0; s.linkMs = now;
  s.enter(SwrSweep::SAVE, now);
  return nullptr;
}
// End the run from wherever it is; the carrier first, then the settings.
inline void swrStop(SwrSweep &s, const char *why, uint32_t now) {
  if (!s.busy() || s.stopping) return;
  s.stopping = true;
  if (!s.error[0]) s.error = why;
  if (s.phase == SwrSweep::KEY) s.enter(SwrSweep::UNKEY, now);
  else if (s.phase != SwrSweep::UNKEY && s.phase != SwrSweep::RESTORE) s.enter(SwrSweep::RESTORE, now);
}

// Advances the run. Returns the length of a CI-V body to send now, 0 for none;
// `out` needs 8 bytes.
inline size_t swrTick(SwrSweep &s, uint32_t now, bool linkUp, uint8_t *out) {
  size_t n = 0;
  if (!s.busy()) return 0;
  // Without the link nothing can be done, not even the un-key: the sketch sends
  // PTT off by itself the moment the link is back, and the settings follow here.
  if (!linkUp) {
    swrStop(s, "link", now);
    if (now - s.linkMs >= SWR_LINK_MS) { s.error = "restore"; s.enter(SwrSweep::IDLE, now); }
    s.step = SwrSweep::START;
    return 0;
  }
  s.linkMs = now;
  if (now - s.seenMs >= SWR_OWNER_MS) swrStop(s, "page", now);

  uint8_t v[5];
  switch (s.phase) {
    case SwrSweep::IDLE: return 0;

    case SwrSweep::SAVE: {
      if (s.cur > SwrSweep::FREQ) { s.enter(SwrSweep::PREP, now); return 0; }
      SwrDid did = swrGet(s, s.cur, s.saved[s.cur], now, out, n);
      if (did == SWR_WAIT) return n;
      if (did == SWR_OK) s.have |= 1 << s.cur;
      else if (s.cur >= SwrSweep::MODE) { swrStop(s, "cat", now); return 0; }   // split, dTX, tuner: not every radio has them
      s.nextItem();
      return 0;
    }

    case SwrSweep::PREP: {
      if (s.cur > SwrSweep::POWER) { s.enter(SwrSweep::TUNE, now); return 0; }
      if (!swrMeasureValue(s, s.cur, v)) { s.nextItem(); return 0; }
      s.touched |= 1 << s.cur;
      SwrDid did = swrPut(s, s.cur, v, SWR_TRIES, now, out, n);
      if (did == SWR_OK) s.nextItem();
      else if (did == SWR_FAIL) swrStop(s, "setup", now);
      return n;
    }

    case SwrSweep::TUNE: {
      s.touched |= 1 << SwrSweep::FREQ;
      swrBcdHz(s.pts[s.done].hz, v);
      SwrDid did = swrPut(s, SwrSweep::FREQ, v, 4, now, out, n);
      if (did == SWR_OK) {
        s.enter(SwrSweep::KEY, now);
        s.po = 0; s.haveRaw = false; s.askPo = true;
        out[0] = 0x1C; out[1] = 0x00; out[2] = 0x01;
        return 3;
      }
      if (did == SWR_FAIL) {                      // a frequency the radio does not take
        s.enter(++s.done >= s.count ? SwrSweep::HOLD : SwrSweep::TUNE, now);
        return 0;
      }
      return n;
    }

    case SwrSweep::KEY: {
      uint32_t up = now - s.phaseMs;
      if (up < (s.localTrx ? SWR_SETTLE_LTX_MS : SWR_SETTLE_MS)) return 0;
      if (up >= SWR_KEY_MAX_MS) {                 // never settled: the last reading, if there was power
        if (s.haveRaw && s.po) { s.pts[s.done].swr = swrFromRaw(s.lastRaw, s.localTrx); s.pts[s.done].po = s.po; }
        s.enter(SwrSweep::UNKEY, now);
        return 0;
      }
      if (s.step == SwrSweep::READ) {
        if (!s.got && now - s.at < SWR_REPLY_MS) return 0;
        if (s.got && s.replyLen >= 4) {
          uint16_t raw = swrBcdLevel(s.reply + 2);
          if (s.reply[1] == 0x11) { s.po = raw; if (raw) s.askPo = false; }
          else {
            bool same = s.haveRaw && (raw > s.lastRaw ? raw - s.lastRaw : s.lastRaw - raw) <= 3;
            s.lastRaw = raw; s.haveRaw = true;
            if (same) {
              s.pts[s.done].swr = swrFromRaw(raw, s.localTrx);
              s.pts[s.done].po = s.po;
              s.enter(SwrSweep::UNKEY, now);
              return 0;
            }
          }
        }
      }
      return swrAsk(s, 0x15, s.askPo ? 0x11 : 0x12, 2, now, out);
    }

    case SwrSweep::UNKEY: {
      v[0] = 0;
      if (swrPut(s, SwrSweep::TXON, v, 0, now, out, n) != SWR_OK) return n;   // for ever, if need be
      if (s.stopping) { s.enter(SwrSweep::RESTORE, now); return 0; }
      if (s.pts[s.done].swr) { s.anyPower = true; s.dead = 0; }
      else if (++s.dead >= SWR_DEAD_POINTS && !s.anyPower) { swrStop(s, "nopower", now); s.enter(SwrSweep::RESTORE, now); return 0; }
      s.enter(++s.done >= s.count ? SwrSweep::HOLD : SwrSweep::TUNE, now);
      return 0;
    }

    case SwrSweep::HOLD:
      if (s.done < s.count) s.enter(SwrSweep::TUNE, now);
      return 0;

    case SwrSweep::RESTORE: {
      // The frequency first and the mode before the power; the tuner last, on
      // the operator's own frequency.
      static const uint8_t order[6] = { SwrSweep::FREQ, SwrSweep::MODE, SwrSweep::POWER,
                                        SwrSweep::DTX, SwrSweep::SPLIT, SwrSweep::ATU };
      if (s.cur >= 6) { s.stopping = false; s.enter(SwrSweep::IDLE, now); return 0; }
      uint8_t item = order[s.cur];
      if (!(s.touched & (1 << item))) { s.nextItem(); return 0; }
      if (item == SwrSweep::ATU && s.saved[item][0] == 2) s.saved[item][0] = 1;   // 02 would start tuning
      SwrDid did = swrPut(s, item, s.saved[item], SWR_RESTORE_TRIES, now, out, n);
      if (did == SWR_FAIL) s.error = "restore";
      if (did != SWR_WAIT) s.nextItem();
      return n;
    }
  }
  return 0;
}
