#pragma once

// The radio's own transmit time limit, switched on by the Android app. Shared
// with a host test (tools/tx-timeout-smoke.cpp).
//
// Android may end the app without a word ("Force stop", an update, memory).
// PTT over LAN is a state the radio holds: an IC-705 stayed keyed for about a
// minute, until it gave the silent session up (measured 2027-01-01). Should a
// radio ever not do that, its own limit is what is left:
//   1A 05 00 43  Time-Out Timer  00=OFF 01=3 02=5 03=10 04=20 05=30 min
// (IC-705 CI-V reference guide, SET > Function). OFF or longer than 5 minutes
// becomes 5, which is above anything WIFILT sends in one go (JTTY: 180 s);
// 3 and 5 are left alone. Done once per start of the app, so what the operator
// sets at the radio afterwards stays until the next one.

#include <stdint.h>
#include <stddef.h>

static const uint8_t  TX_TIMEOUT_WANTED   = 0x02;   // 5 min
static const uint8_t  TX_TIMEOUT_MAX      = 0x05;
static const uint32_t TX_TIMEOUT_REPLY_MS = 400;
static const uint8_t  TX_TIMEOUT_TRIES    = 4;
static const uint32_t TX_TIMEOUT_AGAIN_MS = 60000;  // after a failure

inline bool txTimeoutSupported(uint8_t civAddr) { return civAddr == 0xA4; }   // IC-705
inline bool txTimeoutGood(uint8_t v) { return v == 0x01 || v == 0x02; }
inline uint8_t txTimeoutMinutes(uint8_t v) {
  static const uint8_t m[] = {0, 3, 5, 10, 20, 30};
  return v <= TX_TIMEOUT_MAX ? m[v] : 0;
}

struct TxTimeoutOp {
  enum Phase : uint8_t { READ = 0, WRITE, VERIFY, DONE, FAILED };
  Phase phase = READ;
  uint8_t tries = 0, value = 0xFF, was = 0xFF;
  bool got = false;
  uint32_t sentMs = 0;
  void enter(Phase p) { phase = p; tries = 0; got = false; }
};

// Every CI-V frame from the radio (FE FE <to> <from> <cmd> ... FD).
inline void txTimeoutOnFrame(TxTimeoutOp &op, const uint8_t *f, size_t len) {
  if (op.phase != TxTimeoutOp::READ && op.phase != TxTimeoutOp::VERIFY) return;
  if (!op.tries || len != 10 || f[4] != 0x1A || f[5] != 0x05 || f[6] != 0x00 || f[7] != 0x43) return;
  if (f[8] > TX_TIMEOUT_MAX) return;
  op.value = f[8];
  op.got = true;
}

// Returns the length of a CI-V body to send now, 0 for none. `out` needs 5 bytes.
// `ready` = session up, radio on and receiving.
inline size_t txTimeoutTick(TxTimeoutOp &op, uint32_t now, bool ready, uint8_t *out) {
  if (op.phase == TxTimeoutOp::DONE) return 0;
  if (op.phase == TxTimeoutOp::FAILED) {
    // A new session is a new chance: CI-V may be mute for the whole of one.
    if (!ready || now - op.sentMs >= TX_TIMEOUT_AGAIN_MS) op.enter(TxTimeoutOp::READ);
    return 0;
  }
  // Cut off half way: what the radio has now is read afresh.
  if (!ready) { op.enter(TxTimeoutOp::READ); return 0; }
  if (op.got) {
    op.got = false;
    if (op.phase == TxTimeoutOp::READ) op.was = op.value;
    if (txTimeoutGood(op.value)) { op.enter(TxTimeoutOp::DONE); return 0; }
    if (op.phase == TxTimeoutOp::VERIFY) { op.enter(TxTimeoutOp::FAILED); op.sentMs = now; return 0; }
    op.enter(TxTimeoutOp::WRITE);
  }
  out[0] = 0x1A; out[1] = 0x05; out[2] = 0x00; out[3] = 0x43;
  if (op.phase == TxTimeoutOp::WRITE) {
    out[4] = TX_TIMEOUT_WANTED;
    op.enter(TxTimeoutOp::VERIFY);
    op.sentMs = now;
    return 5;
  }
  if ((op.tries || op.phase == TxTimeoutOp::VERIFY) && now - op.sentMs < TX_TIMEOUT_REPLY_MS) return 0;
  if (op.tries >= TX_TIMEOUT_TRIES) { op.enter(TxTimeoutOp::FAILED); op.sentMs = now; return 0; }
  op.tries++;
  op.sentMs = now;
  return 4;
}
