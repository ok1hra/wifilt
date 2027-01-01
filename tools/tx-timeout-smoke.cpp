// Host test for tx_timeout.h -- the IC-705's own transmit time limit.
//
//   g++ -std=c++11 -Wall -Wextra -o /tmp/tx-timeout-smoke tools/tx-timeout-smoke.cpp && /tmp/tx-timeout-smoke
#include "../tx_timeout.h"
#include <cstdio>

static int checks = 0, failures = 0;
static void ok(const char *name, bool v) { checks++; if (!v) { failures++; std::printf("FAIL %s\n", name); } }

struct Rig {
  TxTimeoutOp op;
  uint8_t value; int writes = 0, reads = 0; bool silent = false, stubborn = false, ready = true;
  uint32_t now = 1000;
  explicit Rig(uint8_t v) : value(v) {}
  void frame(uint8_t sub, uint8_t v) { uint8_t f[] = {0xFE,0xFE,0xE0,0xA4,0x1A,0x05,0x00,sub,v,0xFD}; txTimeoutOnFrame(op, f, sizeof(f)); }
  void run(uint32_t ms) {
    for (uint32_t end = now + ms; now < end; now += 10) {
      uint8_t b[5]; size_t n = txTimeoutTick(op, now, ready, b);
      if (n == 5) { writes++; if (!stubborn) value = b[4]; }
      if (n == 4) { reads++; if (!silent) frame(0x43, value); }
    }
  }
};

int main() {
  for (uint8_t v = 0; v <= 5; v++) {
    Rig r(v); r.run(5000);
    bool keep = v == 1 || v == 2;
    ok("ends at 3 or 5 min", r.value == (keep ? v : 2) && r.op.phase == TxTimeoutOp::DONE);
    ok("writes only what it must", r.writes == (keep ? 0 : 1));
    ok("knows what it was", r.op.was == v);
  }
  { Rig r(0); r.run(5000); r.value = 0; r.run(600000); ok("the operator's later choice stays", r.value == 0 && r.writes == 1); }
  { Rig r(0); r.ready = false; r.run(5000); ok("nothing while transmitting", !r.reads && !r.writes); r.ready = true; r.run(2000); ok("then it is set", r.value == 2); }
  { Rig r(0); r.silent = true; r.run(30000); ok("silent radio: gives up", r.op.phase == TxTimeoutOp::FAILED && r.reads == TX_TIMEOUT_TRIES && !r.writes);
    r.silent = false; r.run(60000); ok("and tries again later", r.value == 2 && r.op.phase == TxTimeoutOp::DONE); }
  { Rig r(0); r.silent = true; r.run(5000); r.silent = false; r.ready = false; r.run(100); r.ready = true; r.run(1000);
    ok("a new session: at once", r.value == 2); }
  { Rig r(4); r.stubborn = true; r.run(5000); ok("write not taken: failure", r.op.phase == TxTimeoutOp::FAILED && r.writes == 1); }
  { Rig r(0); uint8_t b[5]; txTimeoutTick(r.op, 1000, true, b); r.frame(0x44, 1); ok("another item is no answer", !r.op.got); r.frame(0x43, 9); ok("nonsense is no answer", !r.op.got); }
  std::printf("%d/%d checks passed\n", checks - failures, checks);
  return failures ? 1 : 0;
}
