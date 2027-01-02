# DATA → WSPR — beacon and receiver

**Address:** `/wspr.html` · [Česky](../cs/data-wspr.md) · [Manual contents](README.md)

WSPR transmits your callsign, locator and power in a two-minute frame at low power, and
stations around the world report what they hear — the way to find out whether a band is open
and whether an antenna works. The page is a **beacon** (audio generated in the browser, sent
over the radio's network audio) and a **receiver** (a port of WSJT-X's `wsprd`, uploading to
wsprnet.org if you want). It needs a radio on ICOM-LAN and holds the single radio session, like
the other DATA pages ([JS8Call](data-js8call.md#controls) describes the shared sub-navigation).

> The spots in the pictures are examples, decoded from a simulated band.

![WSPR](../img/wspr-main.png)

## Controls

1. **Radio bar** ([below](#the-radio-bar)).
2. **Waterfall** — with the beacon and receiver controls.
3. **TX SESSION** — what the beacon is doing now.
4. **RX SPOTS** — what the receiver decoded.
5. **RX STATIONS MAP** — the heard stations by bearing and distance.
6. **ACTIVITY** — what the beacon actually did, frame by frame.
7. **SETTINGS.**

Each folded header carries its state (`receiver off`, `0 sent · 0 missed`, `power unknown · TX
not enabled`…).

## The radio bar

![Radio bar](../img/wspr-radiobar.png)

1. **?** — radio setup help for your model.
2. **TRX · frequency** — click for the WSPR dial frequencies; picking a band retunes the radio.
   **Off a WSPR frequency the button is coloured and START TX is refused** (TUNE still works).
3. **TIMETABLE** — the [transmission schedule](#transmission-schedule); shows the active or next
   band (`NO SCHEDULE`, `RX 40m`…).
4. **CAL PLAN** — the band × power TX gain calibration (as on [JS8](data-js8call.md#cal-plan)).
5. **Mode.**
6. **Radio model**, and *LAN drop · stall · fill* counters once one of them moves (numbers
   climbing during TX point at the network).
7. **Link state.**
8. **AUD1** — the audio channel.
9. **UTC clock**, 10. **Clock** — the correction in force (`clock +0 ms`, `GPS ±0.1 s` with an
   IC-705 GPS fix).

## Sections

### Waterfall, beacon and receiver

![Waterfall](../img/wspr-waterfall.png)

1. **Waterfall** — 500–2700 Hz with the WSPR window 1400–1600 Hz marked; read-only. Decoded
   stations are labelled at their frequency. **100 / 200 / 400 / 800 %** zoom around 1500 Hz.
2. **Audio** — receive level (dBFS).
3. **PTT** and 4. **Beacon** — two indicators on purpose: *beacon transmitting with PTT off* is
   a real failure, one lamp could not show it.
5. **RX** state — `recording 1:23`, `decoding 2/3`, `skip: own transmission`, `next cycle 0:35`,
   `waiting for audio`.
6. *(countdown — with START TX armed, a green mm:ss to the next frame; red while transmitting,
   counting to the end. The whole page is framed red while keyed.)*
7. **RX** — the receiver on/off; fills green while recording, amber while decoding, grey for a
   skipped cycle (hover for why).
8. **START TX / STOP TX** — arm/disarm the beacon: outlined stopped, green armed, red keyed.
   Refuses (and says why) on an unknown radio, zero or > 10 W power, invalid call/locator, an
   empty schedule, off a WSPR frequency, without *Enable radio TX*…
9. **TX TUNE** — key a carrier now (antenna check, power reference); becomes **STOP TUNE**.
   **Transmits**, and retunes to do so.

> **The beacon never keys above 10 W**, whatever the radio can do. A compound callsign cannot be
> encoded (WSPR type 1) — the page says so instead of transmitting.

### TX SESSION

![TX SESSION](../img/wspr-txsession.png)

1. **Next / current slot** — `no slot scheduled`, the next frame, or the one on the air.
2. **Progress** through the two-minute frame, and **TX buffer** (the audio queued in the radio;
   at zero the tone breaks — `TX buffer underrun`) and **packets**.
3. **Power meter** — the radio's own meter (0–255, not watts).
4. **SWR** — as reported by the radio, while keyed.
5. **TUNE ref** — the power meter peak of the last TUNE on this band and power. A frame drifting
   > 20 % from it is logged *power unconfirmed*.

While RX is on, TX SESSION folds itself away and opens while keyed.

### RX SPOTS

![RX SPOTS](../img/wspr-spots.png)

1. **UPLOAD** — send spots to **wsprnet.org** under your call and locator (off by default;
   amber when it cannot: no call/locator, no internet). Off-frequency spots and unresolved
   hashed calls are never sent.
2. **Filter** — callsign or locator.
3. **COLUMNS** — show/hide columns; 4. **−** / 5. **+** — text size.
6. **DT** — the median time offset of the last 30 decodes (near zero = clock right). At ≥ 0.8 s
   off a **SET CLOCK …** button appears.
7. **Period** — `last ½ h` … `all (30 days)`; applies to the table, the map and SAVE.
8. **SAVE** — download the spots as `ALL_WSPR.TXT` (the `wsprd` format).
9. *(**APPEND TO FILE…** — only where the browser lets a page keep writing a file, i.e. the
   native build opened on `localhost`.)*
10. **Table** — UTC, DT, MHz, Drift, Call, Locator, dBm, W, km (with a bearing arrow), SNR (with
    a meter), Up (`✓` sent, `…` waiting, `–` local only). Click a heading to sort. Kept 30 days.

The receiver listens **wherever the radio is tuned** and never retunes by itself (except RX items
in the schedule). A cycle is skipped when you transmitted, the dial moved, or < 100 s of audio
arrived. On a slow phone switch on *Quick mode*.

### RX STATIONS MAP

![Map](../img/wspr-map.png)

1. **LOG** — logarithmic distance scale.
2. *(legend — band colours when the period spans several bands)*
3. **Map** — one dot per station heard, by bearing and distance from your locator; the tooltip
   gives the best report, count, last time and bands.

### ACTIVITY

![Activity](../img/wspr-activity.png)

1. **Range** — 1 h, 6 h (default), 24 h, 7 days. Beside it the legend: **sent**, **power
   unconfirmed**, **missed before keying**, **broken on air**, **planned** (hollow); and links
   to wspr.aprsinfo.com and wspr.rocks (who heard you).
2. **Totals** — sent, unconfirmed, missed, broken, planned.
3. *(band row — narrows the grid to one band)*
4. **Grid** — frames like a contribution calendar; the worst status wins a cell. **Click a cell**
   for every frame in it with the reason the firmware gave for any failure.

### SETTINGS

![Settings](../img/wspr-settings.png)

1. **My callsign**, 2. **My locator** — from SETUP; WSPR sends 4 locator characters
   (`JO70FD` → `JO70`).
3. **Power** — what the radio reports → what you want (legal WSPR levels from the radio's 1 %
   step up to 10 W; default 1 %). A mismatch is highlighted but does not block. 4. **SET** —
   write it to the radio (a level you chose is also re-applied on page load, never mid-frame).
   Until you choose one, opening the page leaves the radio alone; START and TX TUNE set the 1 %.
5. **TX audio gain** — 0.1–0.8, shared with JS8; 6. **Calibration** — the automatic measurement
   (**transmits**).
7. **Enable radio TX** — the same master switch and pledge as on JS8.
8. **Receive** — *Subtract decoded signals* (on), *Deeper candidate search*, *Wide window
   ±150 Hz*, *OSD for known callsigns* (on), *Quick mode*.
9. **Clock correction** (ADVANCED; shared with JS8, per device), 10. **Radio** — `auto`, or force
   a model. Also under ADVANCED: the **TUNE power references** with **Clear**.

### Transmission schedule

![Schedule](../img/wspr-schedule.png)

A 24-hour UTC plan of the bands to beacon on — and to listen on. It is built from **sequence
changes**: at a 30-minute boundary an ordered list of bands starts and runs until the next
change. Each item is one two-minute frame, **add TX** (transmit) or **add RX** (listen).

1. **+ CHANGE** — add a sequence change.
2. *(**UNDO** — undo the last edit, when there is one)*
3. **CLEAR** — remove every change.
4. **CLOSE.**
5. **Sequence list.**
6. **Preview** — what the schedule will key over the next six hours, at two-minute resolution
   (listening frames in green).

Rules: one band → every third frame at most (no flooding); two bands alternate; **three or more
bands may transmit continuously**, each band waiting ≥ 6 minutes. RX items retune only while RX
is on; TX items key only while START TX runs. If retunes keep missing their deadline, the
scheduler leaves a frame empty after band changes (`pacing reduced`).

**Example:** `06:00` 40 m, 30 m, 20 m · `10:00` 20, 17, 15, 10 m · `18:00` 40 m, 80 m · `23:00`
160 m · `02:00` 80 m RX, 40 m RX, 30 m TX.
