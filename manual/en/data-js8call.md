# DATA → JS8Call-ICOM

**Address:** `/data` · [Česky](../cs/data-js8call.md) · [Manual contents](README.md)

A complete JS8 station in a browser tab: the radio's network audio is the sound card, the
decoder and encoder run in the tab (WebAssembly), the interface does the keying and the CAT.
**It needs a radio on ICOM-LAN** (or local-trx); CI-V and TrxNet carry no audio.

> The stations and messages in the pictures are examples from a simulated band.

![JS8Call-ICOM](../img/data-js8-main.png)

## Controls

1. **JS8Call-ICOM**, 2. **RTTY-ICOM**, 3. **JTTY**, 4. **WSPR**, 5. **Mercury** — the DATA
   modes ([RTTY](data-rtty.md), [JTTY](data-jtty.md), [WSPR](data-wspr.md),
   [Mercury](data-mercury.md)). **Only one of them can hold the radio at a time.**
6. **OHF** — the [OHF](data-ohf.md) mode. With a TS-480 behind local-trx a **TS480** button follows
   (not in the picture): a small palette with **⏻ ON/OFF**, the frequency
   and mode from the radio's display, a frequency field (`14074` kHz, `14.074` MHz) with
   **SET**, the mode buttons **LSB USB CW FSK FM AM** and **expand** (the full front panel).
   The dot is green = radio on, grey = off, red = panel cable silent.
7. **Radio bar** — frequency, timetable, calibration, mode, power, link, clock
   ([below](#the-radio-bar)).
8. **Waterfall**, 9. **TX SESSION**, 10. **Recent traffic**, 11. **Stations**, 12. **MSG BOX**,
    13. **Stations map**, 14. **TELEMETRY**, 15. **SETTINGS**, 16. **Timing and diagnostics** —
    the sections, each described below. Every one folds; the folded header still carries its
    state (e.g. `0 messages`, `1 NEW`), so nothing important hides behind a fold.

**How the DATA pages are laid out.** On a PC the sections stand side by side in columns; the ones
on the right share a place and are switched with **tabs**. **Drag a section by its header** to
another column or order — the browser remembers it, and **Reset layout** (shown once something
was moved) puts the original back. On a tablet the sections stand under each other, and on a phone
the bar at the bottom switches between them.

**One live page per station.** Opened a second time (another tab or device), the page shows
*The radio is driven from somewhere else*, says where, and offers **TAKE THE SESSION OVER HERE**
and **WATCH WITHOUT TAKING OVER** ([WATCH](watch.md)). Nothing ever takes the session by itself.
While the modem loads, *Loading JS8Call-ICOM modem* shows a percentage (with **RETRY** if it
fails).

**On the radio, once** (IC-705 menu names; **?** gives your model's): `MOD Input → DATA MOD` =
**WLAN** (otherwise PTT works but there is no RF), `WLAN MOD Level` about **25 %**, mode
**USB-D**.

## The radio bar

![Radio bar](../img/data-js8-radiobar.png)

1. **?** — radio setup help for your model ([below](#radio-setup-help-)). Opens by itself the
   first time, and when the mode is neither USB-D nor USB.
2. **TRX · frequency** — the ICOM-LAN slot and the dial frequency; the dot says whether the
   radio answers. Click it for the [dial frequencies](#dial-frequencies). Coloured when the
   frequency is not exactly a JS8 preset.
3. **TIMETABLE** — the 24-hour [frequency schedule](#frequency-timetable).
4. **CAL PLAN** — the band × power [TX gain calibration](#cal-plan) matrix; red when nothing is
   calibrated or the band has never been measured.
5. **Mode** — the radio's mode.
6. **Power** — RF power as a bar and in watts.
7. **Link state** — `LOADING`, `RX WAIT` (connected, no audio yet), `RX LIVE` (audio flowing),
   `TX`, or a red `OFFLINE` with **Reconnect**.
8. **Station** — your callsign and locator (from SETUP → Identity).
9. **UTC clock.**
10. **Clock check** — the timing state (`unchecked`, the offset). JS8 needs the clock within
    about a second; see [Timing](#timing-and-diagnostics).

When a message for you arrives, the whole bar turns red with **`✉ NEW MSG · <call>`** and the
start of the text; a click opens MSG BOX (the message stays unread until you click it).

### Dial frequencies

![Dial frequencies](../img/data-js8-freqmenu.png)

The standard JS8 dial frequencies per band. A click retunes the radio and sets USB-D.

### Frequency timetable

![Timetable](../img/data-js8-timetable.png)

1. **OFF / ON** — arm or disarm the schedule.
2. **Clear** — empty it.
3. **CLOSE** — close the panel.
4. **Grid** — 24 hours in half-hour cells; click a cell to choose the band for it. Empty cells
   leave the radio alone. A change never happens during a transmission.

Two cells carry the time of **sunrise** (☀↑, yellow) and **sunset** (☀↓, orange) in UTC, worked out
for today from the station's locator (SETUP → Identity); the line under the grid repeats them. They
only show where the greyline falls and never tune the radio. Without a locator there are no marks.

### CAL PLAN

![CAL PLAN](../img/data-js8-calplan.png)

The TX audio gain calibration for a whole matrix at once: **rows = bands** (**ADD BAND**),
**columns = powers** (**ADD POWER**), each ticked cell is one measurement. **RUN** tunes the
radio, sets the power and keys a carrier for each missing cell — it **asks about the antenna
before every retune** and never continues without an answer; **RE-MEASURE ALL** repeats every
cell. A cell can be clicked to measure it now. One calibration serves JS8, WSPR and RTTY
(USB-D); the plan says which powers your modes use. It needs *Enable radio TX*.

> **CAL PLAN transmits** — a steady carrier, repeatedly, at the powers in the plan.

### Radio setup help (?)

![Radio setup help](../img/data-js8-help.png)

The menu settings for the radio you pick (IC-705, IC-7300MK2, IC-7610, IC-9700, IC-7760,
LOCAL-TRX, Other Icom); the detected one is marked with a dot. For local-trx it walks through
local-trx's own setup, the data mode, and setting the TX level by CAL PLAN or by hand with TUNE.

## Sections

### Waterfall

![Waterfall](../img/data-js8-waterfall.png)

1. **Waterfall** — 500–2700 Hz; horizontal lines mark the JS8 slot boundaries. **Click** sets
   your TX offset there; hovering previews it and shows the calls of recently heard stations
   above their frequencies (newest white, fading with age).
2. **Slot meter** — the submode and slot length (`A 15 s`) with a filling bar.
3. **TX speed** — `AUTO`, or a fixed submode `A` (15 s), `B`, `C`, `E` (slow), `I` (fast).
4. **TX offset** — your transmit frequency, 500–2700 Hz.
5. **Audio** — the received level in dBFS. On an empty band aim for about **−40 dBFS** (green
   −60 … −20); set it with the radio's **RF Gain**, P.AMP/ATT and AGC (never AGC OFF) — the
   network audio has no level control of its own.
6. **GPS** (only on a radio that reports GPS, e.g. IC-705) — beacon your position to APRS-IS;
   glows red while tracking is armed.
7. **HB** — send one heartbeat now at the TX offset.
8. **TUNE** — key a steady tone at the TX offset; turns into **STOP** while the carrier is up.

When *Enable radio TX* is the only obstacle, HB/TUNE are dimmed but answer a click with
*Nothing was sent: radio TX is not enabled* and **GO TO SETTING**. Other reasons (calibration
running, link offline, wrong mode, modem loading, clock not locked…) grey them out — the tooltip
lists the reasons.

### TX SESSION

![TX SESSION](../img/data-js8-txsession.png)

The conversation with one station.

1. **Station and state** — the selected station and the state of the exchange.
2. **LOG QSO** — log the contact (it also logs **by itself** after a two-way SNR exchange) into
   a dedicated log `<date>-JS8CALL`, mode `JS8`. It then becomes **VIEW LOG**. While something
   waits to go out a queue indicator appears here, and **ABORT** stops a running transmission.
3. *(ABORT appears here while transmitting.)*
4. **Thread** — the messages with that station.
5. **Recipient** — click a callsign anywhere on the page, or type one.
6. **×** — clear the recipient.
7. **Message** — the text; **Enter sends**.
8. **▾** — [message presets](#message-presets).
9. **SEND LATER** — do not transmit now: file the message in MSG BOX and send it when the
   recipient (or a station that hears them) appears. Up to 120 characters, callsigns only.
10. *(Routes — under the field once a recipient is set:)* stations you hear that have proved
    they copy the recipient, with **DIRECT** first. Each row shows **me** (your report of
    them), **hears** (their report of the recipient), **back**, **hears me** and the age (amber
    over 30 min). Clicking a row **arms** that route — Enter then sends the message as mail via
    that station (`MSG TO:<recipient>`), and MSG BOX shows **via OK2ABC** once that station
    confirms storing it.

### Message presets

![Presets](../img/data-js8-presets.png)

Standard JS8 traffic without typing: **CQ CQ CQ**, **SNR ±nn**, **SNR?**, **HW CPY?**,
**QSL?**, **GRID?**, **INFO?** / **INFO …**, **STATUS?**, **HEARING?**, **RR**, **FB**, **QSL**,
**AGN?**, **YES** / **NO**, **TU**, **DIT DIT**, **73**, **SK**, and **@APRSIS**, which opens the
command builder: **GRID** (beacon your locator to APRS-IS) or **CMD** (text into APRS-IS — an
e-mail, an SMS, a message to a callsign), with the exact syntax the gateways require.

### Recent traffic

![Recent traffic](../img/data-js8-traffic.png)

1. **Filter row** — also a **band-occupancy histogram** (all stripes stacked); **CLEAR** at its
   right end empties the list.
2. **5 min** — only the last five minutes.
3. **ALL** — everything.
4. **MYCALL** — only traffic with your call.
5. **TX** — only your transmissions.
6. **HIDE …** — removes one meta column per press (`HIDE Hz` → `SPD` → `SNR` → `TIME` →
   `SHOW ALL`); useful on a phone.
7. **The list** — everything decoded, newest last. Under each line a grey stripe sits at that
   station's place on the waterfall axis, so a trace and its text can be matched by eye. Each
   line gives the report it was decoded at. A call already worked on this band is dimmer.
   Your own transmissions show `TX prebuffering` / `TX completed` / `TX fault` (with
   **RESEND**). A line to you that got no automatic answer carries `NO REPLY · reason`.

### Stations

![Stations](../img/data-js8-stations.png)

1. **GROUPS** — the [group palette](#groups).
2. **Table** — Call (click = select in TX SESSION), DXCC, SNR, Hz, Speed, kkm (direction and
   distance), Last. Click a header to sort. **⏸** = automatic replies to that station paused.
   Stations from blocked DXCC never appear anywhere.

### Groups

![Groups](../img/data-js8-groups.png)

Click a name to join or leave a group; `@ALLCALL` and `@HB` are always joined. Type `@OWNNAME`
and **ADD** for a group of your own — a non-standard name costs a second frame (~15 s) per
message.

### MSG BOX

![MSG BOX](../img/data-js8-msgbox.png)

Store-and-forward mail both ways.

1. **ALL / FOR ME / WAITING / HELD** — everything, mail for you, your mail waiting for its
   recipient, mail held here for other stations.
2. **QUERY MSGS** — ask the selected station whether it holds mail for you.
3. **Refresh** — re-read the box.
4. **Table** — `ID · State · Station · Message · Age`; row buttons **FETCH**, **ASK**, **REPLY**,
   **DEL** depending on the row. State of your own: `waiting`, `waiting for OK2ABC` (pinned),
   `via OK2ABC` (confirmed held). Clicking a message marks it read.

### Stations map

![Stations map](../img/data-js8-map.png)

1. **LINKS** — green arrows between third-party stations: who hears whom over the last 60 min.
2. **LOG** — logarithmic distance scale with decade rings (10, 100, 1000, 10 000 km), so near
   stations do not merge into one dot.
3. **Map** — stations by locator. **Red dot** = reacted to your transmission (proof you were
   heard there); **hollow ring** = mentioned by others, never decoded here.

### TELEMETRY

![Telemetry](../img/data-js8-telemetry.png)

Beacons readings of TrxNet devices on your LAN (weather head, amplifier…) as JS8 messages.

1. **Jobs** — each job: **Name** (≤ 6 characters, names its pill in the header), **Send to**
   (call or group; a non-standard group costs a frame), **Every** (60 min at least), and the
   value rows (label, unit, decimals): e.g. `TEMP 21.3C HUM 55%`.
2. **+ Add job.**
3. **TrxNet sources** — pick a device, then click the readings it publishes to add them.

A job whose message would say the same as last time stays quiet; a reading whose source went
silent drops out.

### SETTINGS

![Settings](../img/data-js8-settings.png)

1. **Pills in the header** — **TX**, **AUTO**, **CQ**, **HB**, **ACK**, **IGATE**: the active
   functions, and switches. TX turns on only on a **second** tap (`TX?`). A pill that cannot work
   now opens SETTINGS at what is missing. All but IGATE are grey while *Enable radio TX* is off.
2. **My callsign / My grid / Radio** — shown, changed only in SETUP.
3. **TRX RF power** (%) and 4. **SET** — written to the radio when the page opens and after the
   link returns (needs *Enable radio TX*); turning the radio's knob stops that until the next SET.
5. **TX audio gain** — 0.1–0.8; the line under it says what is in force (the calibration for
   this band and power, or the manual value). Shared with WSPR.
6. **Automatic TX gain** — **START CALIBRATION**: up to 20 s of carrier, raising the audio
   until the ALC just acts. **Transmits.**
7. **Enable radio TX** — **the master switch** with the pledge *"I will use safe RF power and a
   suitable load/antenna."* Off = nothing transmits (HB, TUNE, auto-reply, heartbeats, CQ,
   calibration).
8. **INFO answer** — up to 40 characters (`50W VERT`).
9. **STATUS answer** — what the station answers to `STATUS?`.
10. **Answer queries automatically** — **arms unattended operation** (replies to SNR?, GRID?,
    INFO?, STATUS?, HEARING?, AGN?; heartbeats and relaying). Off = answers go to the message
    box to send by hand.
11. **Unattended for** — 1, 6, 12, 24 or 168 h (only the length; it counts down).
12. **Beep on a call to me** — a short tone (local, off by default).
13. **Repeat CQ** — CQ on an interval; runs even when not armed.
14. **My groups** — the [group palette](#groups).
15. **Send heartbeats**, 16. **Heartbeat every** (default 60 min; random offset 500–1000 Hz;
    only submodes E, A, B), 17. **Acknowledge heartbeats** (`HEARTBEAT SNR`).
18. **Gate @APRSIS to the internet** — carry other stations' @APRSIS traffic onto APRS-IS under
    your callsign (nothing on the air); off by default. 19. **APRS-IS callsign** (with an SSID of
    its own), 20. **APRS-IS passcode** (must match the callsign), 21. **APRS-IS server**.
22. **Follow detected speed** — transmit in the submode of the station you work.
23. **Clock correction** (ms, per device) and 24. **Auto timing** (correct the clock from decoded
    traffic).
25. **Restore defaults.**
26. **Forget station history** — the per-station history used for routes and scoring.

The operating profile (heartbeat, groups, schedule, power, APRS gate) is **shared**: it lives
on the interface and every browser opening DATA uses it. **SAVE THESE TO THE STATION** appears
only while the interface has no profile yet.

### Timing and diagnostics

![Timing](../img/data-js8-timing.png)

1. **Diagnostics** — audio WebSocket, round-trip times, the clock state with **Confirm
   synchronized** and **Reset**, packets, continuity, decode windows and decodes. The first place
   to look when nothing decodes.

## Unattended operation in short

1. SETTINGS → **Enable radio TX**.
2. **Answer queries automatically** + **Unattended for** — arms the station (also from
   [SETUP → Remote management](setup.md#remote-management-of-js8-unattended-operation)).
3. **Send heartbeats** if wanted.
4. **Keep the page open and visible** — the interface requires a heartbeat from the page;
   closing the browser stops transmitting.

## Troubleshooting

| Symptom | Fix |
|---|---|
| PTT works, no RF | the radio's `MOD Input` is not `WLAN` (LAN). |
| *Loading … 0 %* never moves | press **RETRY**. |
| `TX buffer underrun` | the network does not keep up — move the tablet closer to the access point. |
| Nothing on an Android hotspot | client isolation breaks the audio path; use a normal router. |
| `not calibrated for 20m @10%` | run **CAL PLAN**, or accept the manual gain. |
| PC: empty log, banner *port 8080 this time* | the program lost permission for port 80; `sudo setcap cap_net_bind_service,cap_sys_time=+ep <wifilt>` and restart. |
