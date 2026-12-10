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
"""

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


rig_io.UdpAudioBackend.transmit = paced_transmit
raise SystemExit(cli_daemon())
