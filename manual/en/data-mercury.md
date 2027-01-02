# DATA → Mercury — file transfer

**Address:** `/mercury.html` · [Česky](../cs/data-mercury.md) · [Manual contents](README.md)

Point-to-point file transfer over HF: call a station, exchange a file, hang up — half-duplex
with a full ARQ handshake. It runs the real Mercury v2 / HERMES modem in the browser over the
radio's network audio. It needs a radio on ICOM-LAN and holds the single radio session.

![Mercury](../img/mercury-main.png)

## Controls

1. **Radio bar** ([below](#the-radio-bar)).
2. **Waterfall** — 500–2700 Hz, read-only (the modem picks its own bandwidth).
3. **CALL A STATION** — call and CQ.
4. **CONNECTION TEST** — what the handshake measured.
5. **STATUS** — appears only while a connection is up ([below](#status)).
6. **SEND A FILE.**
7. **SETTINGS.**

## The radio bar

![Radio bar](../img/mercury-radiobar.png)

1. **TRX · frequency** — Mercury's own presets (the Winlink ARDOP/VARA gateway convention, apart
   from JS8's channels).
2. **TIMETABLE** — retunes whenever Mercury is monitoring; a due change waits for an active
   session to end.
3. **CAL PLAN** — Mercury's own calibration, keyed with a **DATAC1 burst** (its peaks are ~7.5 dB
   above a steady tone). `NOT CALIBRATED` in red until measured.
4. **Mode**, 5. **Power** (read-only here; Mercury's power is in SETTINGS), 6. **Model**,
   7. **AUD1**, 8. **Link state.**
9. **LISTEN** — with it on, the station **may answer an incoming CALL unattended** and the lamp
   glows red. Off, Mercury cannot be reached (the waterfall and audio keep running).

## Sections

### Calling a station, and CQ

![Call](../img/mercury-call.png)

1. **Station callsign** — whom to call.
2. **Sked** — optional time for the call (blank = now).
3. **CALL** — dial out; the CALL/ACCEPT handshake retries by itself (SETTINGS). Needs your
   callsign in SETUP and an active session.
4. **CQ** — broadcast your callsign to anyone listening; replies appear beside it
   (`Heard: OK2XYZ (50 Hz)`).

### Connection test

![Connection test](../img/mercury-test.png)

1. Once a call is answered: the peer, the SNR each way and the mode chosen, e.g.
   `Connected with OK2XYZ · SNR RX +4 dB / TX +2 dB · Recommended mode: DATAC3`.

### STATUS

![Status](../img/mercury-status.png)

1. Only while a connection is up: live SNR each way, both ends' mode and bit rate, and how many
   frames arrived clean or needed a retry.

### Sending a file

![Send a file](../img/mercury-transfer.png)

1. **File** — pick the file; its size is shown at once.
2. **Estimate** — once connected, how long the send will take at the current mode.
3. **SEND** — enabled when a file is chosen and the call is connected. A progress bar and byte
   count follow; **CANCEL** stops it (and ends the connection).

An incoming file needs only LISTEN on: it downloads by itself and appears as a link. An
interrupted receive keeps its bytes and resumes on a later reconnect with the same peer.
Opening Mercury elsewhere during a transfer names it — *Mercury transfer "foto.jpg", 43% done…
Take over and cancel?*

### SETTINGS

![Settings](../img/mercury-settings.png)

1. **Power** and 2. **SET** — Mercury's own transmit power (its own value, not shared with
   JS8/WSPR); blank = leave the radio's power alone.
3. **CALL / ACCEPT / DATA / DISCONNECT retries** (default 4 / 4 / 10 / 2).
4. **CALL/ACCEPT interval** — seconds between retries; `0` = Mercury's own table.
5. **Retry-downgrade threshold** — retries on one frame before forcing a slower mode (default 2).
6. **Mode ceiling** — the fastest mode for your own transmissions (default DATAC3).
7. **Transfer size limit** — KiB (default 200, hard cap 250).
8. **SAVE** — write to the interface; 9. **RESET TO DEFAULTS** — fill the factory values (SAVE
   to keep them).

The settings live on the interface (every device sees them) and apply from the next CALL or
LISTEN session; the section locks while a session runs.
