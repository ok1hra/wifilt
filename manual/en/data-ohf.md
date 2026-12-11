# DATA → OHF

**Address:** `/ohf.html` · [Česky](../cs/data-ohf.md) · [Manual contents](README.md)

OHF is a browser port of [open-hf-2800](https://github.com/NT7S/open-hf-2800) (Jason Milldrum
NT7S, MIT licence): an open HF data modem for a 2.8 kHz SSB channel. Bursts are single-carrier with
a frequency-domain equaliser and LDPC coding; repeats are combined (incremental redundancy), and
the link adapts its speed in steps called **gears** — about 80 b/s on the most robust to
~10 kb/s on the fastest. There are no time slots and no clock to set: send whenever the channel
is clear. It is bit-compatible with open-hf-2800 at commit `5ae4fb7`, so a WIFILT station and a
station running the upstream daemon work each other. The author explains the design in
[Introducing open-hf-2800](https://nt7s.substack.com/p/introducing-open-hf-2800-an-open).

What the page does: CQ, datagrams and chat without a link; a **link** (CONNECT) with reliable chat
and file transfer; **Rapid QSO** on the four 500 Hz slots, logged to QRPLog; micro-beacons and a
**heard** list; APRS frames. It needs a radio on ICOM-LAN in **USB-D** and holds the single radio
session. It runs on the ESP32 and on a PC/RPi alike.

| Gears | Width | Use |
|---|---|---|
| **G1–G7** | 2.8 kHz (signal at dial +0.2…+2.8 kHz, centre 1500 Hz) | G1 robust CQ/chat … G7 fastest link |
| **G0**, **N1–N3** | 500 Hz | beacons, Rapid QSO, band segments without wide data |

> **Band plan:** many data segments allow at most 2.7 kHz, and some none that wide (30 m). Where
> wide data is not allowed, tick **500 Hz only** in SETTINGS — the page then never goes wide.

![OHF](../img/ohf-main.png)

## Controls

1. **Radio bar** ([below](#the-radio-bar)).
2. **Waterfall.**
3. **LINK** — connect to a station, link status, transmit log, constellation.
4. **CHAT** — everything received as text, and sending.
5. **RAPID QSO** — short contest/POTA/SOTA exchanges.
6. **HEARD** — stations heard.
7. **FILES** — send and receive files over a link.
8. **SETTINGS.**

## The radio bar

![Radio bar](../img/ohf-radiobar.png)

1. **TRX · frequency** — click to type a dial frequency (USB-D). open-hf-2800 has no channel plan
   yet: choose a data segment of your band plan.
2. **CAL PLAN** — the shared TX gain calibration (as for RTTY, JTTY, JS8 and WSPR).
3. **Mode**, 4. **Power**, 5. **Model**, 6. **AUD1**, 7. **Link** — as on the RTTY page.
8. **2.8 kHz / 500 Hz** — the width in use; a click switches *500 Hz only* (SETTINGS) on or off.
   Not while a link is up.
9. **TX HOLD** — nothing keys while it is on; queued frames wait (and expire after the queue
   time). Click to toggle.
10. **CLEAR / BUSY** — listen before talk: frames wait while the channel is busy. Click to
    override (it still waits for a burst being received).
11. **RX** — bursts detected / headers / payloads decoded.

When an add-on is attached to the link (for example a mail client bridge), a further pill shows
its state.

## Sections

### Waterfall

![Waterfall](../img/ohf-waterfall.png)

1. **Live spectrum.**
2. **Waterfall** with the 2.8 kHz channel and the four 500 Hz slots (600, 1150, 1700 and
   2250 Hz) marked. Each decoded burst leaves the sender's call and SNR on it. **Click a slot** to
   send narrow bursts there.

### LINK

![LINK](../img/ohf-link.png)

1. **Call** of the station to connect to (a click in HEARD fills it in).
2. **Start gear** — `auto` or a fixed first gear; the link adapts from there.
3. **CONNECT** — one round trip (CONNECT → CONN_ACK); while connected it becomes **DISCONNECT**.
4. **ABORT** — drop the link here at once, without telling the peer.
5. **Status** — state, peer, the gear we transmit with and its rate, and the last received
   burst's SNR, EVM, frequency offset (CFO) and delay spread.
6. **TX CHECK** — your transmitter as the peer measures it: `clean` with an EVM of −26 dB or
   better confirms a clean signal; worse means too much drive (ALC) or a dirty audio path.
7. **BEACON** — a header-only micro-beacon now: call, grid, power, station flags.
8. **ID** — a station identification frame now (sent automatically every ≤9 minutes and at the
   end of a transmission while a link or traffic runs).
9. **Transmit log** — what was queued and sent, BUSY/TX HOLD waits, received frames with SNR and
   EVM.
10. **Constellation** of the last decoded burst (gear, modulation, SNR).

### CHAT

![CHAT](../img/ohf-chat.png)

1. **The chat** — CQs, datagrams, link chat, APRS frames (as a TNC2 line), file arrivals; the
   right column says how a line came: gear and SNR, `link`, `APRS`, `QSO`.
2. **To** — `CQ` or a call. Without a link, text goes out as a datagram (DGRAM); to the station
   you are connected to, it goes over the reliable link chat.
3. **Message** — **Enter** sends.
4. **ACK** — ask the addressed station for a one-shot acknowledgement (datagram to a call only).
5. **SEND.**
6. **Quick datagrams** — `CQ` (`CQ CQ DE <call> <grid>`), `QRZ?`, `73` to the call in *To*.
7. **CLEAR.**

**Esc** stops a transmission in progress.

### RAPID QSO

![RAPID QSO](../img/ohf-qso.png)

Short exchanges on a 500 Hz slot, for POTA/SOTA activations and contests: one burst per over.

1. **Profile** — `POTA`, `SOTA` or `Contest`: what CQ says and how the QSO is logged (POTA/SOTA put
   your reference in the log as MY_SIG).
2. **My ref** — your POTA/SOTA reference.
3. **Exchange** — what ANSWER and TU + NEXT send; its first word is the RST sent in the log.
4. **Gear** — N2 carries a whole exchange in one codeword.
5. **Structured** — send compact binary QSO messages instead of text (callers who use them get
   them back anyway).
6. **Calling you** — stations that called, with SNR, slot, what they said and how long ago.
   **Click one** to work it.
7. **Working** — the station being worked.
8. **CQ**, 9. **ANSWER** (your exchange to the station worked), 10. **TU + LOG** (TU 73, then log
   it), 11. **TU + NEXT** (log it, TU and send the exchange to the next caller in one burst),
   12. **RPT** (the last datagram again; the other end combines both copies, +3 dB),
   13. **CANCEL** (drop what still waits to be sent).
14. **Logged** — how many QSOs this session logged.
15. **VIEW LOG** — opens QRPLog on its **OHF** log.
16. **ADIF** — this session's QSOs as ADIF (open-hf-2800's record format, `MODE=DATA`).

### HEARD

![HEARD](../img/ohf-heard.png)

1. **Stations heard** — from beacons, datagrams and link frames: age, SNR, the gear heard, the
   gear the station recommends for a link (wide/narrow), grid, power, slot and the station flags
   from its beacon (QRP, POTA, SOTA, IGATE, BBS, WINLINK, SPOTTER). **Click a row** to put its call
   into LINK and CHAT *To* (and QRPLog's Call).

### FILES

![FILES](../img/ohf-files.png)

1. **Choose file**, 2. **SEND FILE** — over the reliable file stream of the current link; the
   other end checks it with SHA-256.
3. **Received files** — name, size, sender, ✓ when the checksum matches; click to download. They
   stay in the tab until it is closed.

### SETTINGS

![SETTINGS](../img/ohf-settings.png)

1. **TRX RF power** — written to the radio when the page opens and after the link returns.
2. **500 Hz only** — G0 and N1–N3 only; the page will not go wide until you untick it.
3. **Narrow slot** — the audio carrier of the 500 Hz bursts this station sends.
4. **Datagram gear** — for CQ and chat without a link (G1 the robust wide one, G0 the robust
   500 Hz one).
5. **Beacon** — a periodic micro-beacon while no link is up (only when the channel is clear); the
   grid comes from SETUP → Identity.
6. **Beacon width** — on: a 500 Hz beacon (G0) at the narrow slot; off: 2.8 kHz (G1).
7. **Station flags in beacons.**
8. **TEST BURST 10 s** — the calibration signal: a real burst (G4, or N1 in 500 Hz mode) looped
   without gaps, so the radio sees the bursts' true peaks. **Watch the ALC — it must stay at
   zero**; the bursts are sent with their peak at the calibrated tone level of CAL PLAN, so the
   wide gears need a clean transmitter. Esc stops it.
9. **REPORT** — a diagnostic file: settings, link status, the last bursts with their
   measurements, the event log.
10. **RX WAV 30 s** — the last 30 s of received audio, as the decoder heard it.
11. **Highest gear** — the link never adapts above it. Lower it if peers report a poor EVM from
    you.
12. **Accept links** — answer an incoming CONNECT (off: this station only calls out).
13. **Monitor datagrams** — show datagrams between other stations too.
14. **ACK anycast** — answer ACK requests sent to CQ, not only to your call.
15. **Narrow slots RX** — also listen on the four 500 Hz slots (more CPU; a phone may prefer it
    off).
16. **Queue expiry** — drop a frame that waited this long for a busy channel or TX HOLD.

The settings are part of the station profile (`/js8-config.json`), so another browser on the same
station starts with them.
