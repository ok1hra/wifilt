#!/usr/bin/env python3
"""A DX cluster for the manual's pictures: telnet login, then made-up spots.

cluster.py IP PORT -- a screenful at once after the login, then one every 3 s.
"""
import random
import socketserver
import sys
import time

DX = ("JA1XYZ VK2ABC W1AW K3LR PY2AA ZS6AA 9A1A S51AA OH2BH EA8ZZ UA9AA VE3ABC "
      "LU1AA HA5BB F5ZZZ DL1ABC OE3XYZ G4AAA OM3XYZ SP9KDA LZ1BB YO8ZZ 4X1AA A61AA").split()
SKIMMERS = "DF7GB-# OH6BG-# HA8TKS-# S50ARX-# SM7IUN-# OE9GHV-# K9LC-# JH7CSU1-# ZL4YL-# G4ZFE-#".split()
# kHz range, mode, speed unit
PLACES = [(14002, 14060, "CW", "WPM"), (7002, 7038, "CW", "WPM"), (21005, 21060, "CW", "WPM"),
          (10101, 10128, "CW", "WPM"), (14080, 14098, "RTTY", "BPS"), (3505, 3560, "CW", "WPM")]
DIGI = [(14074.0, "FT8"), (7074.0, "FT8"), (14080.0, "FT4"), (14078.0, "JS8"), (14095.6, "WSPR")]
rng = random.Random(73)


def spot():
    """One line as the Reverse Beacon Network writes it."""
    call = rng.choice(DX)
    if rng.random() < 0.22:
        khz, mode = rng.choice(DIGI)
        info = f"{mode:<5}{rng.randint(-18, 8):>3} dB  CQ"
    else:
        lo, hi, mode, unit = rng.choice(PLACES)
        khz = round(rng.uniform(lo, hi), 1)
        speed = 45 if unit == "BPS" else rng.randint(18, 34)
        info = f"{mode:<5}{rng.randint(4, 42):>3} dB {speed:>3} {unit}  CQ"
    return f"DX de {rng.choice(SKIMMERS) + ':':<11}{khz:>8.1f}  {call:<13}{info:<30} {time.strftime('%H%MZ', time.gmtime())}\r\n"


class Session(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            self.request.sendall(b"Please enter your call: ")
            self.request.recv(100)
            self.request.sendall(b"Hello, this is a demo cluster.\r\n")
            for _ in range(60):
                self.request.sendall(spot().encode())
                time.sleep(0.02)
            while True:
                time.sleep(3)
                self.request.sendall(spot().encode())
        except OSError:
            pass


socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
socketserver.ThreadingTCPServer((sys.argv[1], int(sys.argv[2])), Session).serve_forever()
