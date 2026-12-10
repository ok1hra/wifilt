#!/usr/bin/env python3
"""Export extra open-hf-2800 reference vectors for the JS port (data/ohf-*.js).

Usage: python3 tools/ohf-export-vectors.py /path/to/open-hf-2800 [out.json]

Upstream's own golden files (copied verbatim into tools/fixtures/ohf/) cover
the wire bits; this adds what they do not: constellation point tables, the
pre-RRC symbol stream of a burst, LDPC decode outcomes on noisy LLRs, and
short synthetic RX captures (numpy RNG, no real audio) at the 16 kHz rate
the wifilt AUD1 wide link delivers. Needs only numpy.
"""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import numpy as np


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    repo = Path(sys.argv[1]).resolve()
    out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent / "fixtures/ohf/ohf-extra.json"
    for p in (repo / "sim", repo / "bench", repo / "modem"):
        sys.path.insert(0, str(p))

    from open_hf_sim.constellations import get_constellation, demap_llr
    from open_hf_sim.fec import get_ldpc_code
    from open_hf_bench.audio_io import AUDIO_FS_HZ, baseband_to_usb_audio
    from open_hf_l2.phy_bridge import HARQPhyModem

    out: dict = {"upstream_commit": (repo / ".git").exists() and _git_head(repo) or "unknown"}

    # 1. constellation tables
    out["constellations"] = {}
    for name in ("pi2_bpsk", "qpsk", "8psk", "16apsk", "32apsk", "64apsk", "128apsk"):
        c = get_constellation(name)
        out["constellations"][name] = {
            "re": [float(x) for x in c.points.real],
            "im": [float(x) for x in c.points.imag],
        }

    # 2. demapper + LDPC decode on deterministic noisy LLRs
    rng = np.random.default_rng(2800)
    out["ldpc_decode"] = {}
    for rate in ("1/4", "1/3", "1/2", "2/3", "3/4", "5/6"):
        code = get_ldpc_code(rate)
        info = rng.integers(0, 2, code.k_bits, dtype=np.uint8)
        cw = code.encode(info)
        llr = (1.0 - 2.0 * cw) * 2.0 + rng.normal(0.0, 1.6, code.n_bits)
        info_hat, coded_hat, ext, conv = code.decode(llr[None, :], max_iter=15)
        out["ldpc_decode"][rate] = {
            "llr": [round(float(x), 6) for x in llr],
            "info_hex": np.packbits(info, bitorder="big").tobytes().hex(),
            "decoded_hex": np.packbits(coded_hat[0], bitorder="big").tobytes().hex(),
            "converged": bool(conv[0]),
            "ext_first8": [float(x) for x in ext[0][:8]],
        }
    c16 = get_constellation("16apsk")
    ys = rng.normal(0, 1, 32) + 1j * rng.normal(0, 1, 32)
    out["demap_16apsk"] = {
        "y_re": [float(x) for x in ys.real], "y_im": [float(x) for x in ys.imag], "nvar": 0.3,
        "llr": [float(x) for x in demap_llr(ys, 0.3, c16)],
    }

    # 3. RX captures: real 16 kHz audio, CFO + AWGN, quantized to int16
    phy = HARQPhyModem()
    caps = {}
    msg = b"OHF wifilt RX fixture 73 de OK1HRA"
    for gid, snr_db, cfo in (("G4", 20.0, 12.0), ("G2", 8.0, -25.0), ("N1", 6.0, 7.0), ("G1", 3.0, 0.0)):
        tx = phy.encode_harq_burst(msg, gear_id=gid, callsign="OK1HRA-1", seq_num=77, rv=0)
        caps[gid] = _capture(tx.baseband_iq, snr_db, cfo, rng, narrow=tx.header.narrow_mode)
        caps[gid].update({"gear": gid, "snr_db": snr_db, "cfo_hz": cfo, "payload_hex": msg.hex()})
    btx = phy.encode_beacon(callsign="OK1HRA", grid="JN79fx", pwr_dbm=40, caps=0x42, seq_num=9, narrow_mode=True)
    caps["beacon"] = _capture(btx.baseband_iq, 0.0, 3.0, rng, narrow=True)
    caps["beacon"].update({"gear": "beacon", "grid": "JN79fx", "pwr_dbm": 40, "caps": 0x42, "seq": 9})
    out["rx_captures"] = caps

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"wrote {out_path} ({out_path.stat().st_size} B)")
    return 0


def _git_head(repo: Path) -> str:
    head = (repo / ".git" / "HEAD").read_text().strip()
    if head.startswith("ref:"):
        ref = repo / ".git" / head.split(" ", 1)[1]
        if ref.exists():
            return ref.read_text().strip()
    return head


def _capture(bb: np.ndarray, snr_db: float, cfo_hz: float, rng, narrow: bool) -> dict:
    """Complex 19.2 kHz baseband -> real 16 kHz USB audio at 1500 Hz + CFO, AWGN in 2.5 kHz."""
    fs_bb, fs = 19200.0, 16000.0
    lead = np.zeros(int(0.35 * fs_bb), dtype=np.complex128)
    x = np.concatenate([lead, bb, lead])
    # 19.2k -> 16k is 5/6: FFT resample of the analytic baseband
    n_out = int(round(len(x) * fs / fs_bb))
    X = np.fft.fft(x)
    Y = np.zeros(n_out, dtype=np.complex128)
    h = n_out // 2
    Y[:h] = X[:h]
    Y[-(n_out - h):] = X[-(n_out - h):]
    y = np.fft.ifft(Y) * (n_out / len(x))
    t = np.arange(n_out) / fs
    audio = np.real(y * np.exp(2j * np.pi * (1500.0 + cfo_hz) * t))
    sig_p = float(np.mean(np.abs(bb) ** 2)) * 0.5  # real passband power of unit-RMS complex signal
    noise_p_total = sig_p / (10 ** (snr_db / 10.0)) * (fs / 2.0) / 2500.0
    audio = audio + rng.normal(0.0, np.sqrt(noise_p_total), n_out)
    audio *= 0.25 / max(1e-9, float(np.sqrt(np.mean(audio ** 2))))
    pcm = np.clip(np.round(audio * 32767.0), -32768, 32767).astype("<i2")
    return {"fs": 16000, "n": int(n_out), "pcm16_b64": base64.b64encode(pcm.tobytes()).decode("ascii")}


if __name__ == "__main__":
    raise SystemExit(main())
