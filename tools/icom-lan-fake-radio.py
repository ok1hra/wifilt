#!/usr/bin/env python3
"""
Fake ICOM RS-BA1 radio — the server side of the LAN protocol.

WHY THIS EXISTS
    tools/icom-lan-login-test.py is the client half: it proves a PC can talk to
    a real IC-705. This is its mirror. It lets the LAN path be exercised with no
    radio on the bench, which is what makes the native build testable in CI:
    start this, start the binary pointed at it, and assert that /state reports a
    frequency.

    It answers the flow our firmware actually speaks, which is kappanhang's, not
    wfview's. The six IC-705 deviations are honoured deliberately (see
    docs/icom-lan-implementace.md section 2):
      1. the ready exchange (0x06) is answered on EVERY channel, not just control
      2. no resetcap 0x0798 is expected in auth packets
      3. the 0x05 auth gets its own 0x40 reply, which gates the stream request
      4. the client's local ports are 50001/50002/50003 and are not negotiated
      5. civ-open magic is 0x05, not wfview's 0x04
      6. the controller's CI-V address is 0xE1

WHY 127.0.0.2 BY DEFAULT
    The client binds local port 50001 and sends to the radio's port 50001. On one
    address that is a socket talking to itself, so the fake radio takes a
    different loopback address -- all of 127.0.0.0/8 is local on Linux.

USAGE
    python3 tools/icom-lan-fake-radio.py [--ip 127.0.0.2] [--freq 7035920]
                                         [--user hra] [--pass secret] [-v]
                                         [--standby-at S] [--wake-at S]

    Any username/password is accepted unless --user/--pass are given.

    Power, as an IC-705 with network control (tools/trx-power-native-check.sh):
    --standby-at drops into remote-control standby (NG to every read); 18 01
    boots it again, data after a few seconds; 18 00 obeys the "Power OFF Setting
    (for Remote Control)" menu (1A 05 00 73 on the IC-705, 1A 05 01 35 on the
    IC-7610): standby, or a shutdown after which nothing answers at all.

    Mode and display, as an IC-705 (tools/screen-dim-native-check.sh): 26 00
    reads mode + DATA flag + filter (--data sets the flag); --mode-file names a
    file holding "<mode byte> <data 0/1>" (hex/dec), re-read every pass, so a
    test can turn the dial. The IC-705 keeps SET > Display 1A 05 01 36..39
    (backlight, auto adjust, screen saver battery / DC), read and written.

EXIT
    Runs until interrupted. Prints one line per protocol milestone so a test can
    grep for "CONNECTED".
"""

import argparse
import select
import socket
import struct
import sys
import time

CONTROL_PORT = 50001
CIV_PORT = 50002
AUDIO_PORT = 50003

# Packet types in the 16-byte control header.
T_IDLE = 0x00
T_RETRANSMIT = 0x01
T_AREYOUTHERE = 0x03
T_IAMHERE = 0x04
T_READY = 0x06
T_PING = 0x07
T_DISCONNECT = 0x05


def hexdump(data, limit=32):
    text = " ".join(f"{b:02x}" for b in data[:limit])
    return text + (" ..." if len(data) > limit else "")


def hz_from_bcd(data):
    """The inverse of bcd_from_hz."""
    hz, scale = 0, 1
    for byte in data[:5]:
        hz += ((byte & 0x0F) + 10 * (byte >> 4)) * scale
        scale *= 100
    return hz


def bcd_from_hz(hz):
    """5-byte little-endian BCD as ICOM sends frequencies."""
    digits = f"{hz:010d}"[::-1]          # least significant digit first
    out = bytearray()
    for i in range(0, 10, 2):
        out.append((int(digits[i + 1]) << 4) | int(digits[i]))
    return bytes(out)


class Channel:
    """One UDP channel: control, CI-V or audio. They share the handshake."""

    def __init__(self, ip, port, tag, verbose):
        self.tag = tag
        self.verbose = verbose
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind((ip, port))
        self.my_id = 0x50000000 | (port & 0xFFFF)
        self.remote_id = 0
        self.peer = None
        self.send_seq = 0
        self.tx_buf = {}
        self.linked = False

    def log(self, message):
        print(f"[{self.tag}] {message}", flush=True)

    def vlog(self, message):
        if self.verbose:
            self.log(message)

    def send(self, data, label):
        if self.peer is None:
            return
        self.vlog(f"-> {label}: {hexdump(data)}")
        self.sock.sendto(data, self.peer)

    def send_control(self, ptype, seq, label):
        self.send(struct.pack("<IHHII", 0x10, ptype, seq, self.my_id, self.remote_id),
                  label)

    def send_tracked(self, packet, label):
        packet = bytearray(packet)
        struct.pack_into("<H", packet, 6, self.send_seq)
        self.tx_buf[self.send_seq] = bytes(packet)
        self.send_seq = (self.send_seq + 1) & 0xFFFF
        self.send(bytes(packet), label)

    def long_header(self, size, inner):
        """Header shared by every auth/capability packet the radio sends."""
        p = bytearray(size)
        struct.pack_into("<IHH", p, 0, size, 0, 0)
        struct.pack_into("<II", p, 8, self.my_id, self.remote_id)
        struct.pack_into(">I", p, 0x10, inner)
        return p

    def handle_common(self, data):
        """Handshake and keepalive. True when the packet was consumed here."""
        if len(data) < 16:
            return True
        ptype, seq = struct.unpack_from("<HH", data, 4)
        sender = struct.unpack_from("<I", data, 8)[0]

        if len(data) == 0x10 and ptype == T_AREYOUTHERE:
            self.remote_id = sender
            self.peer = self.peer or self.last_from
            self.send_control(T_IAMHERE, 0x00, "i-am-here")
            self.log(f"<- AreYouThere from 0x{sender:08x} -> I Am Here")
            return True

        if len(data) == 0x10 and ptype == T_READY:
            # Deviation 1: answered on every channel, including CI-V and audio.
            self.send_control(T_READY, 0x01, "ready")
            if not self.linked:
                self.linked = True
                self.log("<- AreYouReady -> Ready")
            return True

        if len(data) == 0x15 and ptype == T_PING:
            reply, stamp = struct.unpack_from("<BI", data, 0x10)
            if reply == 0x00:
                self.send(struct.pack("<IHHIIBI", 0x15, T_PING, seq,
                                      self.my_id, self.remote_id, 0x01, stamp),
                          "ping-reply")
            return True

        if len(data) == 0x10 and ptype == T_IDLE:
            return True

        if len(data) == 0x10 and ptype == T_RETRANSMIT:
            stored = self.tx_buf.get(seq)
            if stored:
                self.send(stored, "retransmit")
            return True

        if len(data) == 0x10 and ptype == T_DISCONNECT:
            self.log("<- Disconnect")
            self.linked = False
            return True

        return False

    def receive(self):
        try:
            data, addr = self.sock.recvfrom(4096)
        except BlockingIOError:
            return None
        self.last_from = addr
        if self.peer is None:
            self.peer = addr
        return data


class ControlChannel(Channel):
    def __init__(self, ip, verbose, radio_name, civ_addr, user, password):
        super().__init__(ip, CONTROL_PORT, "ctl", verbose)
        self.radio_name = radio_name
        self.civ_addr = civ_addr
        self.user = user
        self.password = password
        self.token = 0x0BADC0DE
        self.tok_request = 0
        self.logged_in = False
        self.streaming = False
        self.rx_rate = 8000

    def handle(self, data):
        if self.handle_common(data):
            return
        n = len(data)

        if n == 0x80:
            self.on_login(data)
        elif n == 0x40:
            self.on_token(data)
        elif n == 0x90:
            self.on_stream_request(data)
        else:
            self.vlog(f"<- unhandled len=0x{n:02x}: {hexdump(data)}")

    def on_login(self, data):
        self.tok_request = struct.unpack_from("<H", data, 0x1A)[0]
        self.log(f"<- LOGIN (tokrequest=0x{self.tok_request:04x})")

        p = self.long_header(0x60, 0x50)
        p[0x14] = 0x02
        p[0x15] = 0x00
        struct.pack_into("<H", p, 0x1A, self.tok_request)
        struct.pack_into("<I", p, 0x1C, self.token)
        struct.pack_into("<I", p, 0x30, 0x00000000)   # 0xFEFFFFFF = rejected
        p[0x40:0x40 + 10] = b"fake-radio"
        self.send_tracked(p, "login-response")
        self.logged_in = True
        self.log(f"-> LOGIN OK token=0x{self.token:08x}")

        self.send_capabilities()
        self.send_conninfo()

    def send_capabilities(self):
        # One radio: 0x42 fixed header + 0x66 per entry. commoncap and the MAC
        # live inside the leading 16 bytes the client reads as a GUID.
        size = 0x42 + 0x66
        p = self.long_header(size, size - 0x10)
        p[0x14] = 0x02
        p[0x15] = 0x01
        struct.pack_into("<H", p, 0x1A, self.tok_request)
        struct.pack_into("<I", p, 0x1C, self.token)

        base = 0x42
        struct.pack_into("<H", p, base + 0x07, 0x8010)          # commoncap
        p[base + 0x0A:base + 0x10] = bytes([0x02, 0x00, 0xDE, 0xAD, 0xBE, 0xEF])
        name = self.radio_name.encode()[:0x20]
        p[base + 0x10:base + 0x10 + len(name)] = name
        p[base + 0x52] = self.civ_addr
        self.send_tracked(p, "capabilities")
        self.log(f"-> CAPABILITIES name={self.radio_name!r} civ=0x{self.civ_addr:02x}")

    def send_conninfo(self):
        p = self.long_header(0x90, 0x80)
        p[0x14] = 0x02
        p[0x15] = 0x02
        struct.pack_into("<H", p, 0x1A, self.tok_request)
        struct.pack_into("<I", p, 0x1C, self.token)
        name = self.radio_name.encode()[:0x20]
        p[0x40:0x40 + len(name)] = name
        struct.pack_into("<I", p, 0x60, 0)                      # busy = free
        self.send_tracked(p, "conninfo")
        self.log("-> CONNINFO (radio free)")

    def on_token(self, data):
        magic = data[0x15]
        self.vlog(f"<- token packet magic=0x{magic:02x}")
        # Deviation 3: the 0x05 auth must get its own reply -- that reply is what
        # gates the client's stream request. 0x02 is deliberately left unanswered,
        # exactly as the radio behaves.
        if magic != 0x05:
            return
        p = self.long_header(0x40, 0x30)
        p[0x14] = 0x02
        p[0x15] = 0x05
        struct.pack_into("<H", p, 0x1A, self.tok_request)
        struct.pack_into("<I", p, 0x1C, self.token)
        struct.pack_into("<I", p, 0x30, 0x00000000)
        self.send_tracked(p, "auth-0x05-reply")
        self.log("-> AUTH 0x05 acknowledged (stream request unblocked)")

    def on_stream_request(self, data):
        # rxsample at 0x74 (BE32): 8000, or 16000 on the wide link.
        if len(data) >= 0x78:
            rate = struct.unpack_from(">I", data, 0x74)[0]
            self.rx_rate = rate if rate in (8000, 16000) else 8000
        # txbuffer at 0x84 (BE32): the radio's TX jitter buffer, ms (lan_jitter.h adapts it)
        self.tx_buffer = struct.unpack_from(">I", data, 0x84)[0] if len(data) >= 0x88 else 0
        self.log(f"<- STREAM REQUEST (rx {self.rx_rate} Hz, txbuffer {self.tx_buffer} ms)")
        p = self.long_header(0x50, 0x40)
        p[0x14] = 0x02
        p[0x15] = 0x03
        struct.pack_into("<H", p, 0x1A, self.tok_request)
        struct.pack_into("<I", p, 0x1C, self.token)
        struct.pack_into("<I", p, 0x30, 0x00000000)             # error = none
        # Deviation 4: fixed ports, not negotiated.
        struct.pack_into(">H", p, 0x42, CIV_PORT)
        struct.pack_into(">H", p, 0x46, AUDIO_PORT)
        self.send_tracked(p, "stream-status")
        self.streaming = True
        self.log(f"-> STATUS civport={CIV_PORT} audioport={AUDIO_PORT}")


class CivChannel(Channel):
    CTRL = 0xE1                                                  # deviation 6

    def __init__(self, ip, verbose, civ_addr, freq_hz, mode, data_mode=0, mode_file=None):
        super().__init__(ip, CIV_PORT, "civ", verbose)
        self.civ_addr = civ_addr
        self.freq_hz = freq_hz
        self.mode = mode
        self.data_mode = data_mode
        self.mode_file = mode_file
        self.mode_file_text = None
        # IC-705 SET > Display, 1A 05 01 36..39: backlight 50 %, auto adjust ON,
        # screen saver 15 min on battery, OFF on DC.
        self.display = ({0x36: b"\x01\x28", 0x37: b"\x01", 0x38: b"\x04", 0x39: b"\x00"}
                        if civ_addr == 0xA4 else {})
        self.tx_timeout = 0                  # IC-705 1A 05 00 43 Time-Out Timer: OFF
        self.seq_b = 0
        self.lose_tx_off = 0                 # --lose-tx-off
        self.antenna = None                  # --antenna: (resonance Hz, half-width Hz)
        self.switches = {}                   # split, TX, tuner, dTX (only with --antenna)
        self.levels = {}                     # 14 xx sub-command -> 2 BCD bytes
        self.opened = False
        self.answered = 0
        # "Power OFF (for Remote Control) = Standby": the LAN unit stays logged
        # in and answers NG (FA) to every read; only 18 01 wakes the radio.
        self.standby = False
        # Menu "Power OFF Setting (for Remote Control)": 0 = Shutdown only,
        # 1 = Standby/Shutdown. It decides what 18 00 does.
        self.power_off_setting = 1
        self.power_menu = POWER_OFF_MENU.get(civ_addr)
        # 18 00 with Shutdown only: everything goes silent, the session dies.
        self.shutdown = False
        # 18 01 boots the radio; data replies start only after BOOT_SECONDS.
        self.boot_at = 0.0
        self.mod_level = b"\x01\x28"
        self.alc = 0.0          # --alc: TX audio peak (0..1) where ALC sets in

    def level(self):
        v = self.levels.get(0x0A, b"\x00\x00")
        return (v[0] & 15) * 100 + (v[1] >> 4) * 10 + (v[1] & 15)

    def meter(self, which):
        """15 xx while keyed in RTTY: Po and the SWR of --antenna, on ICOM's scale.
        In a data mode with --alc: Po and ALC follow the level of the TX audio."""
        if self.alc and self.data_mode and self.switches.get(b"\x1C\x00"):
            mod = int(self.mod_level.hex()) / 128
            drive = mod * AudioChannel.tx_peak / self.alc    # 1 = where ALC sets in
            if which == 0x11:
                return int(self.level() * min(1, drive) ** 2)
            if which == 0x13:
                return max(0, min(120, int((drive - 1) * 240)))
            return 0
        if not self.antenna or not self.switches.get(b"\x1C\x00") or self.mode != 0x04:
            return 0
        if which == 0x11:
            return self.level()
        if which != 0x12:
            return 0
        f0, half = self.antenna              # SWR 1.1 at f0, 1.5 at f0 +- half
        swr = 1.1 + 0.4 * (abs(self.freq_hz - f0) / half) ** 1.5
        if self.switches.get(b"\x1C\x01"):  # the tuner in line hides the antenna
            swr = 1.0
        raw = (swr - 1) * 96 if swr <= 1.5 else 48 + (swr - 1.5) * 64 if swr <= 2 else 80 + (swr - 2) * 40
        return min(255, int(round(raw)))

    def tick(self, now):
        if self.boot_at and now >= self.boot_at:
            self.boot_at = 0.0
            self.set_standby(False)
        if self.mode_file:
            try:
                text = open(self.mode_file).read().strip()
            except OSError:
                text = None
            if text and text != self.mode_file_text:
                self.mode_file_text = text
                parts = text.split()
                self.mode = int(parts[0], 0)
                self.data_mode = int(parts[1], 0) if len(parts) > 1 else 0
                self.log(f"-- mode 0x{self.mode:02x} data {self.data_mode} (mode file)")

    def set_standby(self, on):
        if on != self.standby:
            self.standby = on
            self.log("-- radio STANDBY (NG to all reads)" if on else "-- radio ON")

    def send_civ(self, frame):
        p = bytearray(0x15)
        struct.pack_into("<I", p, 0, 0x15 + len(frame))
        struct.pack_into("<II", p, 8, self.my_id, self.remote_id)
        p[0x10] = 0xC1
        struct.pack_into("<H", p, 0x11, len(frame))
        struct.pack_into(">H", p, 0x13, self.seq_b)
        self.seq_b = (self.seq_b + 1) & 0xFFFF
        self.send_tracked(bytes(p) + frame, f"CIV {hexdump(frame)}")

    def handle(self, data):
        if self.handle_common(data):
            return
        n = len(data)

        if n == 0x16:
            # Deviation 5: the client opens the stream with magic 0x05.
            magic = data[0x15]
            if magic == 0x05 and not self.opened:
                self.opened = True
                self.log("<- civ-open (magic 0x05) -- CI-V stream up")
            elif magic == 0x00:
                self.opened = False
                self.log("<- civ-close")
            return

        if n > 0x15 and data[0x10] == 0xC1:
            length = struct.unpack_from("<H", data, 0x11)[0]
            self.on_civ_frame(bytes(data[0x15:0x15 + length]))
            return

        self.vlog(f"<- unhandled len=0x{n:02x}: {hexdump(data)}")

    def on_civ_frame(self, frame):
        if len(frame) < 5 or frame[0] != 0xFE or frame[1] != 0xFE:
            return
        to, sender, cmd = frame[2], frame[3], frame[4]
        if to != self.civ_addr:
            return
        body = frame[5:-1]
        self.vlog(f"<- CIV cmd=0x{cmd:02x} body={hexdump(body)}")

        def reply(payload):
            self.send_civ(bytes([0xFE, 0xFE, sender, self.civ_addr]) + payload + b"\xFD")
            self.answered += 1

        if cmd == 0x18 and body[:1] == b"\x01":              # power on
            if self.standby and not self.boot_at:
                self.boot_at = time.monotonic() + BOOT_SECONDS
                self.log(f"-- 18 01: booting, data in {BOOT_SECONDS:g} s")
            reply(b"\xFB")
        elif cmd == 0x18 and body[:1] == b"\x00":            # power off
            if self.standby:
                reply(b"\xFA")
            else:
                reply(b"\xFB")
                if self.power_off_setting == 1:
                    self.set_standby(True)
                else:
                    self.shutdown = True
                    self.log("-- radio SHUTDOWN (Shutdown only): silent, session dies")
        elif self.standby:
            reply(b"\xFA")
        elif (cmd == 0x1A and self.power_menu
              and body[:3] == bytes([0x05]) + self.power_menu):
            if len(body) >= 4:
                self.power_off_setting = body[3]
                self.log(f"-- Power OFF Setting = {'Standby/Shutdown' if body[3] else 'Shutdown only'}")
                reply(b"\xFB")
            else:
                reply(bytes([0x1A, 0x05]) + self.power_menu + bytes([self.power_off_setting]))
        elif cmd == 0x1A and body[:3] == b"\x05\x00\x43" and self.display:   # Time-Out Timer
            if len(body) > 3:
                self.tx_timeout = body[3]
                self.log(f"-- Time-Out Timer = {body[3]:02x}")
                reply(b"\xFB")
            else:
                reply(bytes([0x1A, 0x05, 0x00, 0x43, self.tx_timeout]))
        elif (cmd == 0x1A and len(body) >= 3 and body[0] == 0x05 and body[1] == 0x01
              and body[2] in self.display):                # SET > Display
            sub = body[2]
            if len(body) > 3:
                self.display[sub] = bytes(body[3:])
                self.log(f"-- Display 01 {sub:02x} = {hexdump(body[3:])}")
                reply(b"\xFB")
            else:
                reply(bytes([0x1A, 0x05, 0x01, sub]) + self.display[sub])
        elif cmd in (0x00, 0x05) and len(body) == 5:   # set operating frequency
            self.freq_hz = hz_from_bcd(body)
            self.log(f"-- frequency set to {self.freq_hz} Hz")
            if cmd == 0x05:
                reply(b"\xFB")
        elif cmd == 0x25 and len(body) == 6 and body[0] == 0x00:   # set selected VFO
            self.freq_hz = hz_from_bcd(body[1:])
            self.log(f"-- frequency set to {self.freq_hz} Hz")
            reply(b"\xFB")
        elif cmd in (0x01, 0x06) and len(body) >= 1:   # set mode: DATA goes off, as on the radio
            self.mode, self.data_mode = body[0], 0
            if cmd == 0x06:
                reply(b"\xFB")
        elif cmd == 0x26 and len(body) >= 2 and body[0] == 0x00:   # set selected VFO mode
            self.mode = body[1]
            if len(body) >= 3:
                self.data_mode = body[2]
            reply(b"\xFB")
        elif cmd == 0x26 and body == b"\x00":     # read selected VFO mode + data + filter
            reply(bytes([0x26, 0x00, self.mode, self.data_mode, 0x01]))
        elif cmd == 0x03:                    # read operating frequency
            reply(bytes([0x03]) + bcd_from_hz(self.freq_hz))
            if self.answered == 1:
                self.log(f"-> frequency {self.freq_hz} Hz")
        elif cmd == 0x04:                    # read operating mode
            reply(bytes([0x04, self.mode, 0x01]))
        elif cmd == 0x1A and self.alc and body[:3] == b"\x05\x01\x17":   # WLAN MOD level, kept
            if len(body) == 5:
                self.mod_level = bytes(body[3:5])
                self.log(f"-- WLAN MOD level = {self.mod_level.hex()}")
                reply(b"\xFB")
            else:
                reply(b"\x1A\x05\x01\x17" + self.mod_level)
        elif cmd == 0x15:                    # meters (S-meter, SWR, power...)
            raw = self.meter(body[0]) if body else 0
            reply(bytes([0x15]) + bytes(body[:1]) + bytes([raw // 100, (raw // 10 % 10) << 4 | raw % 10]))
        elif cmd == 0x14 and len(body) == 3:  # set a level (14 0A = RF power): kept
            self.levels[body[0]] = bytes(body[1:3])
            reply(b"\xFB")
        elif cmd == 0x14:                    # levels: what was set, else 0
            reply(bytes([0x14]) + bytes(body[:1]) + self.levels.get(body[0] if body else 0, b"\x00\x00"))
        elif self.antenna and (cmd == 0x0F or (cmd in (0x1C, 0x21) and body[:1] in (b"\x00", b"\x01", b"\x02"))
                               and (cmd, body[0]) != (0x21, 0) and (cmd, body[0]) != (0x21, 1)):
            # split, TX state, tuner, dTX: kept (--antenna, the SWR measurement)
            key = bytes([cmd]) + (b"" if cmd == 0x0F else body[:1])
            value = body if cmd == 0x0F else body[1:]
            if (key == b"\x1C\x00" and value == b"\x00" and self.switches.get(key)
                    and self.lose_tx_off > 0):
                self.lose_tx_off -= 1        # as if WiFi had swallowed it
                self.log("-- TX OFF lost")
                return
            if value:
                self.switches[key] = value[0]
                if key == b"\x1C\x00":
                    self.log(f"-- TX {'ON' if value[0] else 'OFF'} {self.freq_hz} mode {self.mode:02x} "
                             f"level {self.level()} atu {self.switches.get(bytes([0x1C, 1]), 0)} "
                             f"split {self.switches.get(bytes([0x0F]), 0)} dtx {self.switches.get(bytes([0x21, 2]), 0)}")
                else:
                    self.log(f"-- switch {key.hex()} = {value[0]:02x}")
                reply(b"\xFB")
            else:
                reply(key + bytes([self.switches.get(key, 0)]))
        elif cmd == 0x1C:                    # TX state / tuner
            reply(bytes([0x1C]) + bytes(body[:1]) + b"\x00")
        else:
            # Everything else is acknowledged so the client's poll rotation keeps
            # turning instead of stalling on an unanswered command.
            reply(b"\xFB")


# Subaddress of "Power OFF Setting (for Remote Control)" under 1A 05, per model.
POWER_OFF_MENU = {0xA4: bytes([0x00, 0x73]), 0x98: bytes([0x01, 0x35])}
BOOT_SECONDS = 3.0


def ulaw_decode(byte):
    """8-bit mu-law (G.711) -> 16-bit signed PCM."""
    byte = ~byte & 0xFF
    sign, exponent, mantissa = byte & 0x80, (byte >> 4) & 0x07, byte & 0x0F
    sample = (((mantissa << 3) + 0x84) << exponent) - 0x84
    return -sample if sign else sample


def ulaw_encode(sample):
    """16-bit signed PCM -> 8-bit mu-law (G.711), as the IC-705 streams."""
    BIAS, CLIP = 0x84, 32635
    sign = 0x80 if sample < 0 else 0x00
    if sample < 0:
        sample = -sample
    if sample > CLIP:
        sample = CLIP
    sample += BIAS
    exponent = 7
    mask = 0x4000
    while exponent > 0 and not (sample & mask):
        exponent -= 1
        mask >>= 1
    mantissa = (sample >> (exponent + 3)) & 0x0F
    return ~(sign | (exponent << 4) | mantissa) & 0xFF


class AudioChannel(Channel):
    """Handshake plus a continuous RX stream, so the whole audio path can run.

    A real IC-705 sends 8 kHz mu-law in small packets (16 kHz when the stream
    request asks for it). This sends a steady tone at the requested rate: enough to drive the browser's waterfall and, more to the
    point, to keep the firmware's dedicated audio thread actually busy -- which
    is the only thing that exercises the FreeRTOS shim under load.
    """

    TONE_HZ = 1000
    tx_peak = 0.0               # of the last TX packet, for CivChannel.meter()

    def __init__(self, ip, verbose, tone=True, rx_stall_ms=0, tx_dump=None, rx_udp=0, tx_udp=0):
        super().__init__(ip, AUDIO_PORT, "aud", verbose)
        self.tone = tone
        # --rx-udp PORT: the RX stream carries what arrives on 127.0.0.1:PORT
        # (s16le mono PCM at the stream's rate) over a faint noise floor instead
        # of the tone -- a second station "on the air" for a modem test.
        # --tx-udp PORT: TX audio from the client, decoded to s16le, goes to
        # 127.0.0.1:PORT, so that station hears this one.
        self.rx_sock = None
        self.rx_queue = bytearray()
        if rx_udp:
            self.rx_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            self.rx_sock.bind(("127.0.0.1", rx_udp))
            self.rx_sock.setblocking(False)
        self.tx_udp = tx_udp
        # the path to the other station: --rx-noise and --rx-level-file (main())
        self.rx_noise, self.rx_level, self.rx_level_file = 90, 1.0, None
        self.tx_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM) if tx_udp else None
        # --tx-dump: every TX audio payload byte, appended in arrival order, so
        # a check can compare what reached the radio byte for byte.
        self.tx_dump = open(tx_dump, "ab", buffering=0) if tx_dump else None
        # --rx-stall: now and then (3 % of packets) the path stalls for this
        # long and what queued up meanwhile arrives in one burst -- the way
        # Wi-Fi delays a stream, head of line, in order.
        self.rx_stall_ms = rx_stall_ms
        self.stall_until = 0.0
        self.stalled = []
        self.rng = __import__("random").Random(7)
        self.audio_seq = 0
        self.next_send = 0.0
        self.phase = 0
        self.packets_sent = 0
        self.tx_sizes = {}
        self.rate = 8000                  # set from the stream request

    @property
    def SAMPLE_RATE(self):
        return self.rate

    @property
    def SAMPLES_PER_PACKET(self):
        return self.rate // 50            # 20 ms

    def handle(self, data):
        if self.handle_common(data):
            return
        # TX audio from the client: 0x18-byte header, uLaw payload. Logged once
        # per payload size, so a check can see the rate the client sends at
        # (160 B per 20 ms at 8 kHz, 320 B at 16 kHz).
        if len(data) > 0x18:
            size = len(data) - 0x18
            if size not in self.tx_sizes:
                self.log(f"<- TX audio packets of {size} B")
            self.tx_sizes[size] = self.tx_sizes.get(size, 0) + 1
            AudioChannel.tx_peak = max(abs(ulaw_decode(b)) for b in data[0x18:]) / 32768
            if self.tx_dump:
                self.tx_dump.write(data[0x18:])
            if self.tx_sock:
                pcm = struct.pack(f"<{size}h", *(ulaw_decode(b) for b in data[0x18:]))
                try:
                    self.tx_sock.sendto(pcm, ("127.0.0.1", self.tx_udp))
                except OSError:
                    pass
            return
        self.vlog(f"<- audio len={len(data)}: {hexdump(data)}")

    def tick(self, now):
        # Only once the client has completed the handshake on THIS channel --
        # deviation 1 again: the ready exchange happens per channel.
        if not self.tone or not self.linked or self.peer is None:
            return
        if now < self.next_send:
            return
        self.next_send = (now if self.next_send == 0 else self.next_send) + \
            self.SAMPLES_PER_PACKET / self.SAMPLE_RATE

        payload = bytearray()
        if self.rx_sock:
            while True:
                try:
                    self.rx_queue += self.rx_sock.recv(65536)
                except (BlockingIOError, OSError):
                    break
            n = self.SAMPLES_PER_PACKET
            have = min(n, len(self.rx_queue) // 2)
            chunk = struct.unpack(f"<{have}h", bytes(self.rx_queue[:2 * have])) if have else ()
            del self.rx_queue[:2 * have]
            if self.rx_level_file and self.packets_sent % 10 == 0:
                try:
                    self.rx_level = float(open(self.rx_level_file).read())
                except (OSError, ValueError):
                    pass
            noise = self.rx_noise
            for i in range(n):
                value = int((chunk[i] if i < have else 0) * self.rx_level) + self.rng.randint(-noise, noise)
                payload.append(ulaw_encode(max(-32768, min(32767, value))))
                self.phase += 1
        else:
            for _ in range(self.SAMPLES_PER_PACKET):
                import math
                value = int(12000 * math.sin(2 * math.pi * self.TONE_HZ *
                                             self.phase / self.SAMPLE_RATE))
                payload.append(ulaw_encode(value))
                self.phase += 1

        # 0x18-byte header. The client checks three things and ignores the rest:
        # the declared length must equal the datagram exactly, the type must not
        # be 0x01 (that is a retransmit request), and the audio sequence is a
        # BIG-endian 16-bit at 0x12 while everything around it is little-endian.
        total = 0x18 + len(payload)
        p = bytearray(total)
        struct.pack_into("<I", p, 0x00, total)
        struct.pack_into("<H", p, 0x04, 0x0000)
        struct.pack_into("<H", p, 0x06, self.send_seq)
        struct.pack_into("<I", p, 0x08, self.my_id)
        struct.pack_into("<I", p, 0x0C, self.remote_id)
        struct.pack_into(">H", p, 0x12, self.audio_seq)
        struct.pack_into("<H", p, 0x14, len(payload))
        p[0x18:] = payload

        self.audio_seq = (self.audio_seq + 1) & 0xFFFF
        self.send_seq = (self.send_seq + 1) & 0xFFFF
        if self.rx_stall_ms:
            if now >= self.stall_until and self.stalled:
                for q in self.stalled:
                    self.send(q, "audio")
                self.stalled = []
            if now < self.stall_until:
                self.stalled.append(bytes(p))
                self.packets_sent += 1
                return
            if self.rng.random() < 0.03:
                self.stall_until = now + self.rx_stall_ms / 1000.0
        self.send(bytes(p), "audio")
        self.packets_sent += 1
        if self.packets_sent == 1:
            what = "UDP audio" if self.rx_sock else f"{self.TONE_HZ} Hz tone"
            self.log(f"-> streaming {what}, "
                     f"{self.SAMPLES_PER_PACKET} samples/packet mu-law")


def main():
    parser = argparse.ArgumentParser(description="Fake ICOM RS-BA1 radio")
    parser.add_argument("--ip", default="127.0.0.2",
                        help="address to listen on (default 127.0.0.2, so the "
                             "client's own local port 50001 does not collide)")
    parser.add_argument("--freq", type=int, default=7035920, help="frequency in Hz")
    parser.add_argument("--mode", type=lambda v: int(v, 0), default=0x03,
                        help="CI-V mode byte (default 0x03 = CW)")
    parser.add_argument("--data", type=int, default=0, help="DATA flag of the mode (26 00)")
    parser.add_argument("--mode-file", default=None,
                        help='file with "<mode byte> <data 0/1>", re-read every pass')
    parser.add_argument("--civ", type=lambda v: int(v, 0), default=0xA4,
                        help="radio CI-V address (default 0xA4 = IC-705)")
    parser.add_argument("--name", default="IC-705", help="radio name in capabilities")
    parser.add_argument("--user", default=None, help="expected username (any if unset)")
    parser.add_argument("--password", default=None, help="expected password (any if unset)")
    parser.add_argument("--standby-at", type=float, default=0,
                        help="enter remote-control standby after this many seconds")
    parser.add_argument("--wake-at", type=float, default=0,
                        help="leave standby again after this many seconds")
    parser.add_argument("--seconds", type=float, default=0,
                        help="exit after this many seconds (0 = run forever)")
    parser.add_argument("--rx-stall", type=float, default=0,
                        help="ms: stall 3 %% of RX audio packets this long, then burst (Wi-Fi jitter)")
    parser.add_argument("--civ-stats", action="store_true",
                        help="print the count of answered CI-V requests every second")
    parser.add_argument("--tx-dump", default=None,
                        help="append every TX audio payload (uLaw) to this file")
    parser.add_argument("--rx-udp", type=int, default=0,
                        help="port: RX audio is s16le PCM received on 127.0.0.1:PORT instead of the tone")
    parser.add_argument("--tx-udp", type=int, default=0,
                        help="port: TX audio, decoded to s16le PCM, is sent to 127.0.0.1:PORT")
    parser.add_argument("--rx-noise", type=int, default=90,
                        help="with --rx-udp: peak of the receiver noise added (default 90)")
    parser.add_argument("--rx-level-file", default=None,
                        help="with --rx-udp: file with the factor the other station's audio is "
                             "multiplied by, re-read while running")
    parser.add_argument("--antenna", default=None,
                        help='"<Hz>:<Hz>" resonance and the half-width of SWR < 1.5: Po and SWR '
                             'meters, tuner ON, split ON, RF power 78 %% (tools/swr-native-check.sh)')
    parser.add_argument("--alc", type=float, default=0.0,
                        help="TX audio peak (0..1) where ALC sets in, for the gain calibration (data modes)")
    parser.add_argument("--lose-tx-off", type=int, default=0,
                        help="with --antenna: ignore this many TX OFF commands while keyed")
    parser.add_argument("-v", "--verbose", action="store_true")
    args = parser.parse_args()

    try:
        control = ControlChannel(args.ip, args.verbose, args.name, args.civ,
                                 args.user, args.password)
        civ = CivChannel(args.ip, args.verbose, args.civ, args.freq, args.mode,
                         args.data, args.mode_file)
        civ.alc = args.alc
        if args.antenna:
            civ.lose_tx_off = args.lose_tx_off
            civ.antenna = tuple(int(v) for v in args.antenna.split(":"))
            civ.switches = {b"\x1C\x01": 1, b"\x0F": 1, b"\x21\x02": 1}
            civ.levels[0x0A] = b"\x02\x00"
        audio = AudioChannel(args.ip, args.verbose, rx_stall_ms=args.rx_stall, tx_dump=args.tx_dump,
                             rx_udp=args.rx_udp, tx_udp=args.tx_udp)
    except OSError as error:
        print(f"cannot bind on {args.ip}: {error}", file=sys.stderr)
        print("hint: ports 50001-50003 may already be taken by a real client",
              file=sys.stderr)
        return 1

    audio.rx_noise, audio.rx_level_file = args.rx_noise, args.rx_level_file
    channels = [control, civ, audio]
    for channel in channels:
        channel.sock.setblocking(False)

    print(f"fake radio {args.name!r} on {args.ip}:{CONTROL_PORT}/{CIV_PORT}/{AUDIO_PORT}, "
          f"civ=0x{args.civ:02x}, freq={args.freq} Hz", flush=True)

    announced = False
    civ_stats_at = 0.0
    standby_fired = wake_fired = False
    started = time.monotonic()
    while True:
        if args.seconds and time.monotonic() - started > args.seconds:
            print("time limit reached", flush=True)
            return 0
        elapsed = time.monotonic() - started
        # Edges, not levels: a 18 01 from the client must be able to wake the
        # radio after --standby-at has passed.
        if args.standby_at and not standby_fired and elapsed > args.standby_at:
            standby_fired = True
            civ.set_standby(True)
        if args.wake_at and not wake_fired and elapsed > args.wake_at:
            wake_fired = True
            civ.set_standby(False)
        civ.tick(time.monotonic())
        # --civ-stats: the running count of answered CI-V requests, so a check
        # can measure the client's poll rate (the quiet rotation of modem.busy).
        if args.civ_stats and time.monotonic() - civ_stats_at >= 1.0:
            civ_stats_at = time.monotonic()
            print(f"civ answered {civ.answered}", flush=True)

        # Short timeout: the audio stream has to be paced at 20 ms, so the loop
        # cannot sit in select() waiting for a packet that may not come.
        ready, _, _ = select.select([c.sock for c in channels], [], [], 0.005)
        for sock in ready:
            channel = next(c for c in channels if c.sock is sock)
            while True:
                data = channel.receive()
                if data is None:
                    break
                if not civ.shutdown:
                    channel.handle(data)

        if not civ.shutdown:
            audio.rate = control.rx_rate
            audio.tick(time.monotonic())

        if not announced and control.streaming and civ.opened:
            announced = True
            print("CONNECTED", flush=True)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\ninterrupted", flush=True)
