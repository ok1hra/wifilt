#!/usr/bin/env python3
"""FER cross-check, upstream open-hf-2800 receiver vs data/ohf-demod.js.

  python3 -I tools/ohf-fer-compare.py <open-hf-2800 checkout> <out.json> [trials]
  node tools/ohf-fer-compare.js <out.json>

Writes N synthetic 16 kHz captures per (gear, SNR) point around the AWGN knees
(AWGN in 2.5 kHz, random CFO within +-40 Hz, int16) and the upstream decode
result for each; the Node half decodes the same PCM and prints both success
counts side by side. Synthetic signals only, nothing is recorded or played.
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import numpy as np

POINTS = {
    # gear: SNR list (dB in 2.5 kHz)
    "G0": [-9.0, -7.0, -5.0],
    "G1": [-3.0, -1.0, 1.0],
    "G2": [2.0, 4.0, 6.0],
    "G3": [8.0, 10.0, 12.0],
    "G4": [12.0, 14.0, 16.0],
    "G5": [16.0, 18.0, 20.0],
    "N1": [-5.0, -3.0, -1.0],
    "N3": [3.0, 5.0, 7.0],
}


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    repo = Path(sys.argv[1]).resolve()
    out_path = Path(sys.argv[2])
    trials = int(sys.argv[3]) if len(sys.argv) > 3 else 8
    for p in (repo / "sim", repo / "bench", repo / "modem"):
        sys.path.insert(0, str(p))
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from open_hf_l2.phy_bridge import HARQPhyModem
    import importlib.util
    spec = importlib.util.spec_from_file_location("ohfvec", Path(__file__).resolve().parent / "ohf-export-vectors.py")
    vec = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(vec)

    rng = np.random.default_rng(97119)
    out = {"trials": trials, "points": []}
    for gid, snrs in POINTS.items():
        for snr in snrs:
            caps = []
            for t in range(trials):
                phy = HARQPhyModem()
                msg = bytes(rng.integers(0, 256, 60, dtype=np.uint8))
                tx = phy.encode_harq_burst(msg, gear_id=gid, callsign="OK1HRA", seq_num=1000 + t, rv=0)
                cfo = float(rng.uniform(-40, 40))
                cap = vec._capture(tx.baseband_iq, snr, cfo, rng, narrow=tx.header.narrow_mode)
                pcm = np.frombuffer(base64.b64decode(cap["pcm16_b64"]), dtype="<i2").astype(np.float64) / 32768.0
                res = HARQPhyModem().decode_harq_usb_audio(pcm, fs_audio=16000.0)
                ok = bool(res.payload_ok and res.payload == msg)
                caps.append({"pcm16_b64": cap["pcm16_b64"], "payload_hex": msg.hex(), "cfo_hz": cfo, "upstream_ok": ok})
            out["points"].append({"gear": gid, "snr_db": snr, "captures": caps})
            print(gid, snr, "upstream", sum(c["upstream_ok"] for c in caps), "/", trials, flush=True)
    out_path.write_text(json.dumps(out, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
