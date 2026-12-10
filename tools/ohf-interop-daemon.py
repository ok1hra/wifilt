#!/usr/bin/env python3
"""Run the upstream open-hf-2800 daemon for tools/ohf-interop.js.

Usage: python3 -I tools/ohf-interop-daemon.py <open-hf-2800 checkout> <ohf_daemon args...>

The protocol is not touched. Only the test transport is patched, and only
here: UdpAudioBackend.transmit sends a whole burst in one go and returns
immediately. That causes two problems for a link to a browser that hears the
burst in real time:
  - A loopback socket buffer (net.core.rmem_max, 208 KiB by default) holds
    fewer chunks than a 3 s burst has, so the tail of a beacon or of a long
    DATA_BURST is silently dropped.
  - The daemon starts its ACK timer seconds before the other end has even
    heard the burst.
So the chunks go out paced, and transmit() blocks for the burst's airtime,
like the sound-card backends do.

On receive, the stock backend hands every burst to the decoder at the 1500 Hz
centre, so a narrow burst on one of the 500 Hz slots is never heard. With
--narrow-slots the received audio is run through upstream's own
MultiSlotBurstDetector instead, the way its sound-card backend does it.
"""

import queue
import struct
import sys
import time
from pathlib import Path

root = Path(sys.argv[1]).resolve()
for p in (root / "modem", root / "bench", root / "sim"):
    sys.path.insert(0, str(p))
sys.argv = [sys.argv[0]] + sys.argv[2:]

import numpy as np  # noqa: E402
from open_hf_l2 import rig_io  # noqa: E402
from open_hf_l2.cli import cli_daemon  # noqa: E402


def paced_transmit(self, baseband_iq, usb_audio):
    if not self._begin_simple_tx():
        return
    if self.on_audio_tap is not None:
        try:
            self.on_audio_tap(usb_audio, True)
        except Exception:
            pass
    t0 = time.monotonic()
    pcm = np.clip(np.round(usb_audio * 32767.0), -32768, 32767).astype("<i2").tobytes()
    self._tx_id = (self._tx_id + 1) & 0xFFFF
    step = self._CHUNK_BYTES
    chunks = [pcm[i : i + step] for i in range(0, len(pcm), step)]
    for idx, ch in enumerate(chunks):
        self._sock.sendto(struct.pack(">HHH", self._tx_id, idx, len(chunks)) + ch, self.peer)
        time.sleep(0.004)
    rest = len(usb_audio) / float(rig_io.AUDIO_FS_HZ) - (time.monotonic() - t0)
    if rest > 0:
        time.sleep(rest)


def slots_from_argv(argv):
    for i, a in enumerate(argv):
        v = a.split("=", 1)[1] if a.startswith("--narrow-slots=") else (argv[i + 1] if a == "--narrow-slots" and i + 1 < len(argv) else None)
        if v is None:
            continue
        v = v.strip().lower()
        if v in ("default", "auto", "4"):
            return rig_io.DEFAULT_NARROW_SLOTS_HZ
        return tuple(float(x) for x in v.split(",") if x.strip())
    return ()


SLOTS = slots_from_argv(sys.argv)


def slotted_rx_loop(self):
    detector = rig_io.MultiSlotBurstDetector(fs_audio=rig_io.AUDIO_FS_HZ, narrow_slots_hz=SLOTS)
    rng = np.random.default_rng(2800)
    fs = int(rig_io.AUDIO_FS_HZ)
    assemblies, totals = {}, {}
    while not self._closed:
        try:
            data, _ = self._sock.recvfrom(65535)
        except Exception:
            if self._closed:
                break
            continue
        if len(data) < 6:
            continue
        msg_id, idx, total = struct.unpack_from(">HHH", data, 0)
        assemblies.setdefault(msg_id, {})[idx] = data[6:]
        totals[msg_id] = total
        if len(assemblies[msg_id]) != total:
            continue
        pcm = b"".join(assemblies[msg_id][i] for i in range(total))
        del assemblies[msg_id], totals[msg_id]
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float64) / 32768.0
        # Lead-in and tail so the detector sees the burst start and end; a
        # whisper of noise, because digital silence is no band.
        full = np.concatenate([np.zeros(fs // 2), samples, np.zeros(int(1.5 * fs))])
        full = full + rng.normal(0.0, 1e-4, full.size)
        for i in range(0, full.size, fs // 20):
            for pkt in detector.push(full[i : i + fs // 20]):
                try:
                    self._rx_q.put_nowait(pkt)
                except queue.Full:
                    pass


rig_io.UdpAudioBackend.transmit = paced_transmit
if SLOTS:
    rig_io.UdpAudioBackend._rx_loop = slotted_rx_loop
    rig_io.UdpAudioBackend.get_narrow_slots_hz = lambda self: list(SLOTS)
raise SystemExit(cli_daemon())
