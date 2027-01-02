# DATA → RTTY-ICOM

**Address:** `/rtty.html` · [Česky](../cs/data-rtty.md) · [Manual contents](README.md)

A full Baudot RTTY station (45.45 Bd, 170 Hz shift): live spectrum and waterfall, a decoder
writing into the RX log, and a one-line composer that transmits. Demodulation runs in the
browser on the radio's network audio. It needs a radio on ICOM-LAN and holds the single radio
session like the other DATA pages. The same RTTY is available as a floating
[palette in QRPLog](qrplog.md#rtty-palette) for contests; **this page owns all the settings**.

**The radio's mode decides how RTTY goes out** — there is no switch:

| Radio mode | Transmission | A click on the waterfall moves |
|---|---|---|
| `RTTY`, `RTTY-R` | real FSK keyed by the interface (or a TrxNet device, see *FSK output*) | the radio's dial |
| `USB-D`, `LSB-D` | AFSK audio over the radio's network link | the audio tone |

![RTTY-ICOM](../img/rtty-main.png)

## Controls

1. **Radio bar** ([below](#the-radio-bar)).
2. **Waterfall** — live spectrum and waterfall.
3. **RX** — the decoded text.
4. **TX** — the composer.
5. **SETTINGS.**

## The radio bar

![Radio bar](../img/rtty-radiobar.png)

1. **TRX · frequency** — the IARU Region 1 RTTY frequencies (160–10 m). Red only when the mark
   tone falls outside **every** band's data segment (RTTY is worked anywhere in the segment).
2. *(TIMETABLE — the frequency schedule, as on [JS8](data-js8call.md#frequency-timetable); hidden in
   the picture)*
3. **CAL PLAN** — shown only in USB-D/LSB-D: real FSK has no audio level to calibrate.
4. **Mode** — picks the transmit path above.
5. **Power** — the radio's RF power.
6. **Model** — what the radio reported.
7. **AUD1** — `ready` once the audio is up.
8. **ONLINE / OFFLINE** — the control link (with **Reconnect**).
9. **NORMAL / REVERSE** — swaps mark and space **for decoding only** (a station transmitting
   inverted). Your own transmission is the separate *TX polarity*. In real FSK it is set from the
   radio's own *RTTY Keying Polarity* (read, never written).
10. **SQL** — the squelch level; click to turn squelch off/on.
11. **SNR** — the mark/space ratio at the last character (a reading aid, not a calibrated figure).

While keyed, the page is framed red and the waterfall veiled.

## Sections

### Waterfall

![Waterfall](../img/rtty-waterfall.png)

1. **Header** — the receive range and **100 / 200 / 400 %** zoom around the tone as it stands
   when pressed.
2. **Live spectrum** with the mark/space lines (red and green) and the mark readout.
3. **Waterfall** — **click to tune** (dial in FSK, tone in AFSK); hovering previews the pair of
   lines. Blank during your own transmission.

In real FSK the decoder follows the radio's own *RTTY Mark Frequency* (1275 / 1615 / 2125 Hz,
on a TS-480 behind local-trx menu 43) — in memory only.

### RX — the decoded text

![RX](../img/rtty-rx.png)

1. **CLEAN** — plain text in decode order instead of the time-aligned tape (shared with the
   QRPLog palette).
2. **CLEAR** — empty the log.
3. **Log** — two columns when both decoders are on (one when either is off, see SETTINGS 5): **DEC 1** (reads each bit at its centre)
   and **DEC 2** (on PC/Raspberry Pi the neural **DeepRTTY**, ~4 dB deeper, text arrives in 8 s
   pieces; on the box an averaging decoder). Read DEC 1 first, look across to DEC 2 when DEC 1 is
   garbled. Brightness = strength (green = very strong). **Click a word** to put it into QRPLog's
   Call/Exch; while you aim, the text holds still (amber frame).

### TX — sending

![TX](../img/rtty-tx.png)

1. **Message** — up to 200 characters; **Enter sends** (no SEND button, no confirmation).
2. *(ABORT — appears while transmitting; `Esc` does the same)*
3. **State** — `idle`, sending, progress.

Contest exchanges are better sent from QRPLog, whose macros build them.

### SETTINGS

![Settings](../img/rtty-settings.png)

1. **TRX RF power** (+ **SET**) — written to the radio on page load and after the link returns.
2. **FSK output** — `Internal` (this device's GPIO; a PC, a Raspberry Pi and a phone have none) or `External (TrxNet device)` with its
   **NET_ID** and the live peer list. Station-wide (QRPLog uses it too).
3. **TX polarity** — what your AFSK transmits (independent of the RX REVERSE pill).
4. **Squelch level** — 1–10 dB above the noise (default 3).
5. **Classic decoder (DEC 1)** and **Second decoder (DEC 2)** — each column on its own switch;
   at least one stays on (the last one cannot be unticked). On PC, Raspberry Pi and Windows the
   second one reads **DeepRTTY decoder (DEC 2)** and its state is under it; on the box it is the
   averaging decoder. With the classic one off the log shows DEC 2 alone — DEC 1 keeps running
   in the background for the SNR, AFC and AUTOTUNE. The QRPLog palette follows both switches.
6. **Unshift on space (USOS)** — back to letters after a space; turn off for a station whose
   `599 001` comes out as `599 PPQ`.
7. **Default TX/RX tone** — the lower tone, 500–2700 Hz (AFSK).
8. **AFC** — the *decoder* follows another station's drift (your TX tone never moves);
   9. **AFC rate** (Hz per character), 10. **AFC max deviation** (≤ 180 Hz).
11. **FSK mark frequency** — 1275 / 1615 / 2125 Hz; used only when the radio cannot be asked.
12. **TrxNet text stream** — the decoded and transmitted text on TrxNet (`/rtty1`, `/rtty2`,
    `/rtty-tx`) for devices that subscribe.

The AFSK level is the shared CAL PLAN calibration (USB-D only).
