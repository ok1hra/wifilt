#!/usr/bin/env python3
"""The fake ICOM radio with long-wave time stations on its dial.

Every audio packet is made for the very time at which it is sent, so the second
in it is right to the millisecond (audio sent from another process would shift
by 20 ms whenever that process is late). Started by time-page-native-check.js;
the arguments are icom-lan-fake-radio.py's, the stations come in TIME_AIR:
{"gen": path, "ahead": ms, "on": {"<carrier Hz>": [station, C/N0, late ms]}}.
"""
import importlib.util
import json
import os
import subprocess
import sys
import time

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("fake_radio", os.path.join(here, "icom-lan-fake-radio.py"))
fake = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fake)
AIR = json.loads(os.environ["TIME_AIR"])
radio = {}


class Air:
    """Stands in for the --rx-udp socket: one packet per tick."""

    def __init__(self, audio):
        self.audio, self.dial, self.gen, self.given = audio, 0, None, False

    def recv(self, _size):
        self.given = not self.given
        if not self.given:
            raise BlockingIOError
        size = 2 * self.audio.SAMPLES_PER_PACKET
        if radio["civ"].freq_hz != self.dial:
            self.tune(radio["civ"].freq_hz)
        return self.gen.stdout.read(size) if self.gen else bytes(size)

    def tune(self, dial):
        self.dial = dial
        if self.gen:
            self.gen.kill()
            self.gen.wait()
            self.gen = None
        for hz, (key, cn0, late) in AIR["on"].items():
            if abs(float(hz) - dial - 1500) < 2:
                # tick() has moved next_send on already: this packet was due one
                # step before it, and began another step earlier
                begins = self.audio.next_send - 0.04 + time.time() - time.monotonic()
                self.gen = subprocess.Popen([AIR["gen"], key, repr(begins + AIR["ahead"] / 1000), "0",
                                             repr(float(hz) - dial), str(cn0), repr(late)], stdout=subprocess.PIPE)


class Audio(fake.AudioChannel):
    def __init__(self, *args, **kw):
        super().__init__(*args, **kw)
        self.rx_sock = Air(self)


class Civ(fake.CivChannel):
    def __init__(self, *args, **kw):
        super().__init__(*args, **kw)
        radio["civ"] = self


fake.AudioChannel, fake.CivChannel = Audio, Civ
sys.exit(fake.main())
