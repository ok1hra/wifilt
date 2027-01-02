#!/usr/bin/env python3
"""A demo station's configuration for tools/manual-stand.sh.

config.py DIR RADIO_IP CIV MODEL CALL GRID -- writes eeprom.bin, radio-config.json
and a TX gain calibration table (20 m and 40 m at 10 %, 30 m at 10 %).
"""
import json
import sys

out, ip, civ, model, call, grid = sys.argv[1:]


def save(name, doc):
    with open(f"{out}/{name}", "w") as f:
        json.dump(doc, f)


image = bytearray(b"\xff" * 489)      # the map is at the top of wifilt.ino
image[0] = 0                          # station mode, not an access point
image[41] = 0x32                      # TrxNet: WIF.32, as the address ends with .50
image[422] = 3                        # WATCH and its audio on
image[400] = 0                        # remote CW key off


def put(text, addr):
    image[addr:addr + len(text) + 1] = text.encode() + b"\xff"


put("192.168.1.70", 137)
image[201:203] = (7300).to_bytes(2, "little")
put(call, 203)
image[219:225] = grid.encode()
with open(f"{out}/eeprom.bin", "wb") as f:
    f.write(image)

off = {"enabled": False, "connection": "trxnet", "civaddr": "00", "netid": "FF",
       "lanip": "", "lanuser": "", "lanpass": "", "model": ""}
on = dict(off, enabled=True, connection="lan", civaddr=civ, lanip=ip,
          lanuser="wifilt", lanpass="demo-only", model=model)
save("radio-config.json", {"version": 1, "trx1": on, "trx2": off, "trx3": off})

entries, mercury = {}, {}
for band, hz, gain in (("40m", 7078000, 0.49), ("30m", 10130000, 0.50), ("20m", 14078000, 0.51)):
    for power, po in ((10, 43), (50, 110)):
        entry = {"knee": round(gain * 1.25, 4), "gain": gain, "po": po, "swrMax": 1.1,
                 "modLevel": 26, "hz": hz, "at": 1798700000000}
        entries[f"{model}|{band}|{power}"] = entry
        mercury[f"{model}|{band}|{power}"] = dict(entry, gain=0.9, knee=0.95, alcMax=2, steps=10)
save("txgain.json", {"v": 2, "entries": entries})
save("mercury-txgain.json", {"v": 2, "entries": mercury})
