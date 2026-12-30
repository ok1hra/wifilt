#!/usr/bin/env python3
"""Vectors for tools/ohf-link-v07-test.js out of upstream's own ACM (modem/open_hf_l2/acm.py, MIT).

  python3 tools/ohf-acm-vectors.py <open-hf-2800 checkout> > tools/ohf-acm-vectors.json   [cases] [seed]

A case: {n: narrow, x: extended ladder, i: initial gear, m: max gear, s: steps}. A step:
[op, snr, evm, tau, coherence, steady, peer's gear, rv, snr reported] -> [wide rec, narrow rec, gear, subframes, subframes with retries]
"""
import importlib.util
import json
import random
import sys

spec = importlib.util.spec_from_file_location("acm", sys.argv[1] + "/modem/open_hf_l2/acm.py")
acm = importlib.util.module_from_spec(spec)
sys.modules["acm"] = acm
spec.loader.exec_module(acm)
cases = int(sys.argv[2]) if len(sys.argv) > 2 else 90
random.seed(int(sys.argv[3]) if len(sys.argv) > 3 else 71)
WIDE = ["G0", "N1", "G1", "G1H", "G2", "G3", "G4", "G5", "G6", "G7"]
NARROW, NARROW_V2 = ["G0", "N1", "N2", "N3"], ["G0", "N0", "N1", "N1H", "N2H", "N4", "N5"]
out = []
for _ in range(cases):
    nar, ext = random.random() < 0.35, random.random() < 0.6
    init = "N1" if nar else random.choice(["G2", "G2", "G4", "G0"])
    top = random.choice(["N3", "N5", "N2"]) if nar else random.choice(["G7", "G7", "G5", "G3"])
    a = acm.ACMController(initial_gear=init, max_gear=top, narrow_only=nar)
    (a.set_extended_narrow if nar else a.set_extended_wide)(ext)
    base, steady, steps = random.uniform(-6, 32), random.random() < 0.5, []
    for k in range(random.randint(4, 20)):
        base += random.gauss(0, 0.3 if steady else 2.5)
        snr = round(base, 1)
        evm = None if random.random() < 0.08 else round(-snr + random.uniform(-1, 1.5 if steady else 9), 1)
        tau, coh, st = random.choice([0, 0.1, 0.2, 1.0]), random.choice([1, 0.995, 0.98, 0.9, 0.8, 0.4]), random.random() < 0.5
        rec = a.recommend_gear_for_snr(snr, evm, tau, coh, st)
        nrec = acm.recommend_narrow_gear_for_snr(snr, evm, tau, ext)
        peer = random.choice([rec, rec, rec, None, random.choice((NARROW_V2 if ext else NARROW) if nar else WIDE)])
        rep, r, rv = (None if random.random() < 0.06 else snr), random.random(), 0
        if k == 0 and random.random() < 0.7:
            op = "conn"
            a.apply_conn_ack_feedback(rep, evm, peer)
        elif r < 0.08:
            op = "rev"
            a.observe_reverse_channel(rep, evm)
        elif r < 0.2:
            op = "nack"
            a.update_from_feedback(rep, evm, peer, False, 0)
        else:
            op, rv = "ack", random.choice([0, 0, 0, 0, 0, 0, 1, 2, 3])
            a.update_from_feedback(rep, evm, peer, True, rv)
        steps.append([[op, snr, evm, tau, coh, int(st), peer, rv, int(rep is not None)],
                      [rec, nrec, a.current_gear.gear_id, a.effective_max_subframes(False), a.effective_max_subframes(True)]])
    out.append({"n": int(nar), "x": int(ext), "i": init, "m": top, "s": steps})
print("[" + ",\n".join(json.dumps(c, separators=(",", ":")) for c in out) + "]")
