# WIFILT — Software Manual

> Icom is a registered trademark of Icom Incorporated. WIFILT is an independent software project
> and is not affiliated with, endorsed by, or sponsored by Icom Incorporated.

This manual describes everything the WIFILT web interface does. For the board it runs on and
how to get firmware onto it, see [HARDWARE.md](HARDWARE.md); for building from source, see
[BUILD.md](BUILD.md).

The same interface is also described **[page by page](manual/en/README.md)**
([česky](manual/cs/README.md)): one chapter per page, with numbered screenshots. In the contents
below, *page by page* links each chapter to its page there. OHF and WATCH have only a short
entry here; they are described there.

---

## Contents

**[1. What WIFILT is](#1-what-wifilt-is)**
 · [1.1 Highlights](#11-highlights)
 · [1.2 Standing on other people's work](#12-standing-on-other-peoples-work)
 · [1.3 Which radios](#13-which-radios)
 · [1.4 The navigation bar](#14-the-navigation-bar)
 · [1.5 Where it runs](#15-where-it-runs)
 · [1.6 local-trx — any radio, on a PC](#16-local-trx--any-radio-on-a-pc)
 · [1.7 A Raspberry Pi station](#17-a-raspberry-pi-station) (OI3 LCD: [page by page](manual/en/oi3-lcd.md))
 · [1.8 Updating from the web (PC and Raspberry Pi)](#18-updating-from-the-web-pc-and-raspberry-pi) — [page by page](manual/en/update.md)
 · [1.9 Remote access over the internet (PC and Raspberry Pi)](#19-remote-access-over-the-internet-pc-and-raspberry-pi)

**[2. First run](#2-first-run)**
 · [2.1 AP mode](#21-ap-mode)
 · [2.2 The six steps](#22-the-six-steps)
 · [2.3 Finding the interface later](#23-finding-the-interface-later)
 · [2.4 What is stored where](#24-what-is-stored-where)

**[3. QRPLog](#3-qrplog)** — [page by page](manual/en/qrplog.md)
 · [3.1 Logs: open, create, activate](#31-logs-open-create-activate)
 · [3.2 Exchange types](#32-exchange-types)
 · [3.3 RUN and S&P](#33-run-and-sp)
 · [3.4 Working a station](#34-working-a-station)
 · [3.5 CW and RTTY macros](#35-cw-and-rtty-macros)
 · [3.6 The RTTY palette](#36-the-rtty-palette)
 · [3.6b The JTTY palette](#36b-the-jtty-palette)
 · [3.7 The status bar](#37-the-status-bar)
 · [3.8 Duplicate and partial-call search](#38-duplicate-and-partial-call-search)
 · [3.9 Blocked DXCC](#39-blocked-dxcc)
 · [3.10 The journal and editing a QSO](#310-the-journal-and-editing-a-qso)
 · [3.11 Band map](#311-band-map)
 · [3.12 The DX cluster beside the log](#312-the-dx-cluster-beside-the-log)
 · [3.13 Radio selection](#313-radio-selection)
 · [3.14 PA — the linear amplifier](#314-pa--the-linear-amplifier)
 · [3.14b TS480 — the TS-480's own display](#314b-ts480--the-ts-480s-own-display)
 · [3.15 Export and backup — GIT LOG SYNC and the web log viewer](#315-export-and-backup)
 · [3.16 Statistics](#316-statistics)
 · [3.17 Keyboard shortcuts](#317-keyboard-shortcuts)

**[4. DXC — DX cluster](#4-dxc--dx-cluster)** — [page by page](manual/en/dxc.md)
 · [4.1 Connecting](#41-connecting)
 · [4.2 The spot table](#42-the-spot-table)
 · [4.3 Filters](#43-filters)
 · [4.4 Working a spot](#44-working-a-spot)
 · [4.5 Views, columns and the toolbar](#45-views-columns-and-the-toolbar)
 · [4.6 Feeding the spots to a rotator's map](#46-feeding-the-spots-to-a-rotators-map)
 · [4.7 VOACAP — propagation from a spot's country](#47-voacap--propagation-from-a-spots-country)

**[5. DATA — JS8Call over ICOM-LAN](#5-data--js8call-over-icom-lan)** — [page by page](manual/en/data-js8call.md)
 · [5.1 What the page is](#51-what-the-page-is)
 · [5.2 Header: radio, frequency, power, session](#52-header-radio-frequency-power-session)
 · [5.3 Waterfall](#53-waterfall)
 · [5.4 TX SESSION](#54-tx-session)
 · [5.5 Message presets](#55-message-presets)
 · [5.6 @APRSIS command builder](#56-aprsis-command-builder)
 · [5.7 APRS-IS gate (IGate)](#57-aprs-is-gate-igate)
 · [5.8 Recent traffic](#58-recent-traffic)
 · [5.9 Stations](#59-stations)
 · [5.10 Stations map](#510-stations-map)
 · [5.11 MSG BOX](#511-msg-box)
 · [5.12 Groups](#512-groups)
 · [5.13 Unattended operation](#513-unattended-operation)
 · [5.14 TELEMETRY](#514-telemetry)
 · [5.15 SETTINGS](#515-settings)
 · [5.16 Timing and diagnostics](#516-timing-and-diagnostics)
 · [5.17 Frequency timetable](#517-frequency-timetable)
 · [5.18 Logging JS8 QSOs](#518-logging-js8-qsos)
 · [5.19 Troubleshooting](#519-troubleshooting)

**[6. DATA — RTTY-ICOM](#6-data--rtty-icom)** — [page by page](manual/en/data-rtty.md)
 · [6.1 What the page is](#61-what-the-page-is)
 · [6.2 Header: frequency, CAL PLAN, mode, power, session](#62-header-frequency-cal-plan-mode-power-session)
 · [6.3 Waterfall and live spectrum](#63-waterfall-and-live-spectrum)
 · [6.4 RX — the decoded text](#64-rx--the-decoded-text)
 · [6.5 TX — sending](#65-tx--sending)
 · [6.6 SETTINGS](#66-settings)
 · [6.7 What the page takes from the radio](#67-what-the-page-takes-from-the-radio)

**[6b. DATA — JTTY](#6b-data--jtty)** — [page by page](manual/en/data-jtty.md)
 · [6b.1 What the mode and the page are](#6b1-what-the-mode-and-the-page-are)
 · [6b.2 Header](#6b2-header)
 · [6b.3 Waterfall](#6b3-waterfall)
 · [6b.4 RX — Band activity and RX frequency](#6b4-rx--band-activity-and-rx-frequency)
 · [6b.5 TX — sending](#6b5-tx--sending)
 · [6b.6 SETTINGS](#6b6-settings)

**[7. DATA — WSPR](#7-data--wspr)** — [page by page](manual/en/data-wspr.md)
 · [7.1 What the beacon does](#71-what-the-beacon-does)
 · [7.2 Starting and stopping](#72-starting-and-stopping)
 · [7.3 Power](#73-power)
 · [7.4 Waterfall and TX SESSION](#74-waterfall-and-tx-session)
 · [7.5 Activity](#75-activity)
 · [7.6 Time table](#76-time-table)
 · [7.7 SETTINGS](#77-settings)
 · [7.8 TX audio gain and CAL PLAN](#78-tx-audio-gain-and-cal-plan)
 · [7.9 Radio setup help](#79-radio-setup-help)
 · [7.10 Receiving and RX SPOTS](#710-receiving-and-rx-spots)

**[8. DATA — Mercury file transfer](#8-data--mercury-file-transfer)** — [page by page](manual/en/data-mercury.md)
 · [8.1 What Mercury does](#81-what-mercury-does)
 · [8.2 Header: radio, timetable and CAL PLAN](#82-header-radio-timetable-and-cal-plan)
 · [8.3 Waterfall](#83-waterfall)
 · [8.4 Calling a station, and CQ](#84-calling-a-station-and-cq)
 · [8.5 Connection test and live status](#85-connection-test-and-live-status)
 · [8.6 Sending and receiving a file](#86-sending-and-receiving-a-file)
 · [8.7 A transfer running elsewhere](#87-a-transfer-running-elsewhere)
 · [8.8 SETTINGS](#88-settings)

**[8b. DATA — OHF](#8b-data--ohf)** — [page by page](manual/en/data-ohf.md)

**[8d. DATA — TIME](#8d-data--time)** — [page by page](manual/en/data-time.md)

**[8c. WATCH — the data pages from another browser](#8c-watch--the-data-pages-from-another-browser)** — [page by page](manual/en/watch.md)

**[9. SETUP](#9-setup)** — [page by page](manual/en/setup.md)
 · [9.1 WiFi](#91-wifi)
 · [9.2 Identity](#92-identity)
 · [9.3 Radio](#93-radio)
 · [9.4 DX Cluster](#94-dx-cluster)
 · [9.5 TrxNet](#95-trxnet)
 · [9.6 TX audio gain](#96-tx-audio-gain)
 · [9.7 LOG](#97-log)
 · [9.8 Remote CW key](#98-remote-cw-key)
 · [9.9 Remote management of JS8 unattended operation](#99-remote-management-of-js8-unattended-operation)
 · [9.10 Save, download and upload the configuration](#910-save-download-and-upload-the-configuration)
 · [9.11 Web server](#911-web-server)
 · [9.12 Remote access](#912-remote-access)

**[10. LOGSYNC](#10-logsync)** — [page by page](manual/en/logsync.md)
 · [10.1 Where your QSOs live](#101-where-your-qsos-live)
 · [10.2 Pairing and syncing](#102-pairing-and-syncing)
 · [10.3 Sync status](#103-sync-status)
 · [10.4 Backup and restore](#104-backup-and-restore)
 · [10.5 Importing ADIF, Cabrillo and EDI](#105-importing-adif-cabrillo-and-edi)

**[11. BD — band decoder](#11-bd--band-decoder)** — [page by page](manual/en/bd.md)

**[12. Transmit safety](#12-transmit-safety)**

**[13. Component licences](#13-component-licences)**

---

## 1. What WIFILT is

WIFILT turns an Icom transceiver into a station you operate from a browser. The interface —
an ESP32 the size of a matchbox, or the same program running natively on a Linux, Windows or
Raspberry Pi PC ([section 1.5](#15-where-it-runs)) — joins your network, logs in to the radio
over Icom's own network protocol, and serves a complete set of operating pages to any phone,
tablet or computer on the network.

Nothing is installed on the client. Nothing goes through a cloud service. The radio can sit
at the antenna, in the car, or on a hill, and you work it from the sofa.

### 1.1 Highlights

**Wireless operation from a tablet or a phone.** The link to the radio is the network, and
it carries control, metering *and audio in both directions*. There is no USB cable to the
computer and no sound card to configure. Put the radio where the antenna is.

**Multiplatform, because it is a web page** (and for Android there is an [app](manual/en/android.md) with the server in it). Android, iOS, macOS, Windows, Linux — anything
with a modern browser. No app store, no drivers, no installer, no per-platform version to
wait for.

**Everything runs from the ESP32.** The pages, the JS8 modem, the WSPR encoder, the DXCC
database — all of it is served from 2.5 MB of flash on the interface itself. There is no
server, no account, and **no internet needed**: on a hill with no coverage the whole system
works exactly as it does at home. That is the point of the design, not a side effect.

**A complete JS8Call-compatible modem in the browser.** Decoding and encoding both run as
WebAssembly in the browser tab, driven by real receiver audio streamed from the radio.
Heartbeats, directed messages, store-and-forward mail, groups and an APRS-IS command builder
are all there — and so is unattended operation, where the station answers for you while you
are away. It can also work the other way round and act as an **APRS-IS IGate**, carrying
what other stations address to `@APRSIS` onto the APRS network — see
[section 5.7](#57-aprs-is-gate-igate).

**A WSPR beacon with a real schedule.** Not a "transmit every ten minutes" timer, but a
24-hour band-by-band time table, transmit-percentage pacing, and power taken from what the
radio actually reports.

**A contest logbook that lives in your browser** — instant, offline, and yours. It
synchronises peer-to-peer with the other devices on your network, so the phone in your
pocket and the laptop on the table hold the same log, with no server in between.

**A DX cluster client with a band map**, wired straight into the logbook and the radio: one
click on a spot puts the radio on frequency, and worked stations grey out.

**JTTY, the keyboard mode of WSJT-X 3.2/3.3.** RTTY-style operating, with no time slots,
but 4-tone GFSK with strong error correction that copies around −14 dB, with live entry while
you type and a palette in the logbook — see [section 6b](#6b-data--jtty).

**RTTY for contesting, inside the log.** Two decoders side by side over the radio's LAN audio,
in a palette that floats over the logbook: click a callsign in the decoded text and it is in
*Call*; the macros send it back over real FSK or as audio — see
[section 3.6](#36-the-rtty-palette) and [section 6](#6-data--rtty-icom).

**A linear amplifier on the same screen.** An EXPERT 1K-FA on TrxNet gets a panel in the
logbook with its own telemetry, a scale of its tuning segments, and a one-click **TUNE+** that
keys the tune carrier for you — see [section 3.14](#314-pa--the-linear-amplifier).

**Up to three radios.** TRX1, TRX2 and TRX3 can be different transceivers on different
transports, switchable from the logbook with a keystroke.

**The radio tells the software what it is.** WIFILT reads the model back from the
transceiver rather than asking you to pick it from a list, so power limits, menu paths and
setup guidance follow whatever is actually connected.

### 1.2 Standing on other people's work

WIFILT would not exist without six open-source projects, and the debt is worth stating
plainly.

**[ESP32 BT CAT for IC-705](https://github.com/ok1cdj/IC705-BT-CIV)** — Ondrej "OK1CDJ". WIFILT
began as a derivative of this project — the header comment at the top of `wifilt.ino` still
says so. What that project was is a CI-V CAT engine on a Bluetooth SPP transport. The
Bluetooth transport is gone (LAN, CI-V and TrxNet only, since 2026-07), but the CI-V engine
underneath it stayed: `sendCatRequest()`, `processCatMessages()`, `printFrequency()`,
`printMode()`, `searchRadio()` and the CI-V frame constants in `wifilt.ino` still descend
from that code and still run every CI-V connection. This is a live dependency, not only a
historical credit.

**[wfview](https://gitlab.com/eliggett/wfview/)** — Elliott Liggett (W6EL), Phil Taylor
(M0VSE) and contributors. Icom's network control protocol is undocumented. wfview worked it
out and published the result under the GPL: the login passcode transformation, the packet
layouts, the audio streaming, the retransmit logic. Every LAN connection WIFILT makes rests
on that work.

**[JS8Call](http://js8call.com/)** — Jordan Sherer (KN4CRD) — and the
[JS8Call-improved](https://github.com/JS8Call-improved/JS8Call-improved) fork that continues
it. JS8 itself, the protocol, the message grammar, the directed-message conventions and the
compression tables all come from there. WIFILT's modem is that DSP code compiled to
WebAssembly so it can run in a phone browser; the mode, and the community that uses it, are
Jordan's.

**[WSJT-X](https://wsjt.sourceforge.io/)** — Joe Taylor (K1JT), Steven Franke (K9AN) and the
WSJT-X team. WSPR is theirs, and so is JTTY: the JTTY tab
([section 6b](#6b-data--jtty)) runs a JavaScript port of WSJT-X's own `lib/jtty` modem, from
the message grammar to the decoder, so it copies and is copied by WSJT-X 3.2/3.3 on the air.
So is the FT8/JS8 modulation heritage underneath everything on the DATA page. The beacon's
encoder and the JTTY codec are checked against WSJT-X's own golden vectors.

**[Mercury](https://github.com/Rhizomatica/mercury)** — Rafael Diniz and Rhizomatica. Mercury
is a wire-compatible ARQ file-transfer modem built for the same constraint WIFILT itself is
built around — real HF, real noise, no assumption of a clean link — and the Mercury tab on the
DATA page ([section 8](#8-data--mercury-file-transfer)) runs its actual ARQ engine, compiled
to WebAssembly, over the FreeDV data modem (David Rowe and the Codec 2 project) it carries.

**[open-hf-2800](https://github.com/NT7S/open-hf-2800)** — Jason Milldrum, NT7S. An open
HF data modem for a 2.8 kHz SSB channel: single-carrier FDE, LDPC with incremental-redundancy
HARQ and adaptive gears, from 80 b/s up to 10.5 kb/s. The OHF tab on the DATA page is a
JavaScript port, checked bit for bit against upstream's own test vectors, so that it can
interoperate with the upstream daemon (that on-air interop is still to be tested). The author
introduces the design in
[Introducing open-hf-2800](https://nt7s.substack.com/p/introducing-open-hf-2800-an-open). The
radio settings the manual recommends for OHF and the PTT key-up lead before each burst
(upstream's `ptt_lead_ms`) follow upstream's
[operator setup guide](https://github.com/NT7S/open-hf-2800/blob/main/docs/08-operator-setup-guide.md).

RTTY-ICOM's own FSK demodulator (`data/rtty-codec.js`) is original code, but credits
**[horusdemodlib](https://github.com/projecthorus/horus-gui)** (Project Horus) for the
Goertzel/bit-sync/continuous-phase technique it follows — no code or protocol is shared;
horusdemodlib's own balloon-telemetry framing is unrelated to ham Baudot RTTY.

Thanks also to the authors of the smaller pieces this project leans on — the DXCC prefix
engine, the FFT library, the compression codecs. They are listed with their licences in
[section 13](#13-component-licences).

### 1.3 Which radios

The **IC-705** is the tested radio; the project is developed against it. IC-7610, IC-9700,
IC-7300MK2 and IC-7760 provide the same Network Control and LAN audio functions and the same
CI-V command set, so they are expected to work, but they have not been verified on the air
yet.

Radios without network control connect over **CI-V** or **TrxNet** instead. Those carry
commands only — no audio — so the DATA pages are not available on them.

**A radio that is not an Icom at all — or an Icom without a network port — can still be used**,
if WIFILT is running on a PC: a companion program called **local-trx** pretends to be a
LAN-networked Icom and translates for whatever the computer's sound card, CAT adapter and
keying adapter are wired to. WIFILT itself is not told anything about it; you point its
ICOM-LAN slot at the program's address exactly as if it were a radio. See
[section 1.6](#16-local-trx--any-radio-on-a-pc) and [section 9.3](#93-radio).

Which radios the interface knows by name matters in a few places — it is how RTTY Mark
Frequency, the network MOD level and the model's own power limits are reached over CI-V. A
model it does not recognise, **local-trx included**, simply loses those features rather than
guessing at them.

### 1.4 The navigation bar

Every page carries the same bar:

| Tab | Address | What it is |
|---|---|---|
| *(logo)* | — | opens a small About panel with links to the project and to RemoteQTH |
| **QRPLog** | `/log` | the logbook |
| **DXC** | `/dxc.html` | the DX cluster client — splits the QRPLog page in two; its own 600×750 window from anywhere else |
| **DATA** | `/data` | the modes over the radio's LAN audio, chosen in the page's own sub-navigation: **JS8Call-ICOM**, **RTTY-ICOM**, **JTTY**, **WSPR**, **Mercury** and **OHF**. Only one of them can run at a time — see [section 12](#12-transmit-safety). |
| **SWR** | — | measures the antenna's SWR over the whole current band, in a floating palette on the page you are on — see [SWR in the manual](manual/en/README.md#swr--the-antenna-over-the-whole-band). It transmits. |
| **SETUP** | `/setup` | configuration; also the way to **LOGSYNC** (`/datasync`: log backup file, import, device-to-device sync) |
| **BD** | `/bd` | band decoder — hidden unless the hardware has it |

The right end of the bar carries the firmware revision, the **WiFi signal strength in dBm**
— which turns red at −70 dBm or worse — and, when a newer firmware has been published, an
amber `→ <revision> ▲` link to the web installer. That check is the one part of the interface
that reaches the internet; without a connection it simply does not appear. On an installed PC
or Raspberry Pi the computer itself does the check and the link opens the update page instead,
see [section 1.8](#18-updating-from-the-web-pc-and-raspberry-pi).

The desktop build has no WiFi radio of its own, so it shows the WiFi link of the computer
it runs on instead, labelled to keep it apart from the box's figure: `RPI -48 dBm` on a
Raspberry Pi, `PC -48 dBm` elsewhere (Linux only for now), with the same red at −70 dBm. It
is left out when the computer is on a cable, is itself the hotspot (WiFi in AP mode), or
is not connected.

On a Raspberry Pi with the power-loss protection installed (fslock,
[section 1.7](#17-a-raspberry-pi-station)), a **red `RPI`** says the SD card is **unlocked** —
writable, so a power cut can damage the system. It is shown even on a cable (then without the
dBm); hovering over it explains it and gives the command, `sudo fslock lock`, or says the Pi
locks itself at the next reboot when that is already set. A locked Pi, a Pi without fslock and
a PC show the label as before. The state is read again whenever the page comes back after
**OFFLINE**, so a lock or unlock (both reboot) shows up by itself.

On a radio that reports a GPS position over CI-V (the IC-705), the same corner starts with
the station's locator — `GPS JO60WC`. It is dimmed to `GPS --` while the receiver waits for
its first fix, dims again showing the last known square when the fix is lost (the tooltip
says how long ago), reads `GPS off` when the receiver is disabled in the radio menu, and is
marked `·MAN` in amber when the position was entered by hand in the radio. On a radio
without GPS the segment does not exist at all — that absence is how you tell "no GPS on
this model" from "waiting for a fix".

**Click the locator** and a small panel opens below it — the same idiom as the About panel
behind the logo — with everything the radio's GPS reports: the 8-character locator, the same
position as an MGRS grid reference (1 m precision, WGS84 — the interface computes this
itself, the radio never sends it), latitude and longitude in degrees and minutes (hover for
the decimal form), altitude, course, speed, the UTC time of the fix, whether the fix is live
or how long ago it was lost, how the radio arrived at the position (GPS receiver, manual
entry, or receiver off) and which radio it was. It refreshes every 5 seconds while
open — the pace the radio itself is polled — and a click anywhere else closes it. A field
the radio does not fill, such as altitude without a 3D fix, is simply not listed. The panel
is pictured, open over a moving station, in [section 5.6](#56-aprsis-command-builder).

If the browser loses contact with the interface, a red **OFFLINE** warning appears there.

### 1.5 Where it runs

The same web interface described in this manual comes in three forms — one firmware, two
native builds — and a browser cannot tell them apart: same pages, same API, same address.
Pick whichever matches how the radio reaches you and get it from the
[web installer page](https://ok1hra.github.io/wifilt/), which offers all three, the Linux one
built for both x86_64 PCs and 64-bit Raspberry Pi (aarch64):

| | ESP32 board | Linux PC | Windows PC |
|---|---|---|---|
| Needs | the interface hardware, see [HARDWARE.md](HARDWARE.md) | nothing but the radio on the network | nothing but the radio on the network |
| Runs unattended, 24/7 | yes | only while the computer and the program are running | only while the computer and the program are running |
| CI-V over a serial wire, CW/RTTY GPIO keying, Status LED, POWER-OUT, Band Decoder | yes | no | no |
| ICOM-LAN control + audio, TrxNet, QRPLog, DXC, the whole DATA page, LOGSYNC | yes | yes | yes |
| A non-Icom radio, or an Icom without LAN, through [local-trx](#16-local-trx--any-radio-on-a-pc) | no | yes | yes |
| VOACAP propagation from a DX spot's country ([section 4.7](#47-voacap--propagation-from-a-spots-country)) | no | yes, with the `voacapl` package | no |

A radio without its own network port can go either way. The ESP32 board reaches it directly,
over CI-V on a serial wire or over TrxNet. A PC reaches it through **local-trx**
([section 1.6](#16-local-trx--any-radio-on-a-pc)), which turns the computer's own sound card
and USB serial adapters into the radio's network port — and which is also the only route to a
transceiver that is not an Icom at all.

SETUP reads which build it is talking to and hides controls that would not do anything on
it — a Linux or Windows install never shows WiFi fields to save into, and a slot already set
to CI-V keeps showing it rather than being silently rewritten. Its title also carries a
suffix naming the platform — `WIFILT-LINUX`, `WIFILT-WINDOWS`, `WIFILT-ESP32` — so a box and
a desktop instance open in two browser tabs stay easy to tell apart. A Raspberry Pi is a
`WIFILT-LINUX` instance like any other: the CPU architecture only decides which download to
grab, never how the interface behaves once it is running.

On Linux the box's ports 80, 82 and 83 need a permission that `install.sh` grants and that
every upgrade or rebuild drops. Without it WIFILT does not run half-alive: each port it
cannot open moves to **+8000** (80→8080, 82→8082, 83→8083 — 83 is the audio). The QSO log
lives in the browser under the page's address, so while the web page is on a different port
than the one this installation first used, SETUP and QRPLog show an amber banner saying where
the log is and the command that brings port 80 back. `--port`, `--dxc-port` and
`--audio-port` pick the ports explicitly.

A Raspberry Pi meant to stay by the radio has its own guided installer for the whole station,
[section 1.7](#17-a-raspberry-pi-station). Building either native binary from source, and what
`install.sh` does on Linux (including the Raspberry Pi build), is in
[BUILD.md § 4](BUILD.md#4-native-build-linux-windows-and-raspberry-pi-arm64).


### 1.6 local-trx — any radio, on a PC

`local-trx` is a **second, separate program** that ships inside the same Linux, Raspberry Pi
and Windows archives as WIFILT itself. It exists for one job: to let a PC install of WIFILT
drive a transceiver that has no network port of its own — a Kenwood, a Yaesu, an older Icom,
anything hamlib knows.

The trick it plays is simple. WIFILT can already talk to an "Icom LAN radio" at any address,
including the computer's own. `local-trx` implements that same protocol **from the radio's
side** — it pretends to be a networked Icom — and translates each request into whatever the
PC's hardware actually offers:

| WIFILT asks for | `local-trx` uses |
|---|---|
| frequency, mode, RIT, AF/RF gain, S-meter, SWR, ALC | the CAT adapter, through **hamlib** |
| receive and transmit audio | the PC's **sound card** |
| CW keying, FSK keying and PTT | a **second, independent serial adapter**, on its DTR and RTS lines |

**It is off until you configure it.** A freshly installed copy opens no port, no serial
adapter and no audio device at all. Its own setup page — a browser page of its own, on port
**8765** — walks through the three things it needs, and there are test buttons beside each so
you can prove the wiring before trusting it on the air:

1. **Audio** — capture device (receive) and playback device (transmit), with a live input
   meter and a test tone.
2. **CAT** — serial port, baud rate, and which rig it is, picked from hamlib's full model
   list; **Test read freq** reads the dial back.
3. **Keying** — a *different* serial port from the CAT one, its baud rate, the CW speed in
   WPM, and which of DTR/RTS is the key line and which is PTT (adapters differ, so it is a
   choice). **Test KEY** and **Test PTT** assert each line on its own.

Above those sit the identity WIFILT will see at login — a radio name, a CI-V address
(`A6` by default) and the address to listen on (`127.0.0.1` by default) — and a **Configure /
Run** switch that keeps the program quiet while you are still setting it up.

**Nothing is applied while it runs.** Saving the configuration restarts `local-trx` itself;
until then, every field is describing what the *next* start will use, not what is happening
now.

**CW, FSK and PTT never go through CAT.** Not every CAT dialect has an ASCII "send this in
Morse" command the way Icom's CI-V does, and a physical key jack works on every rig — so
keying is always the DTR/RTS adapter, and `local-trx` generates the Morse and the Baudot
itself. FSK text is the one thing that does not arrive over the fake CI-V link at all: it
comes in as a **TrxNet peer**, which is why the keying step also asks for a TrxNet ID.

**What it deliberately cannot do.** It introduces itself under a name WIFILT does not
recognise, and that is the point: an unknown model already makes WIFILT stop assuming
anything about the radio's capabilities. So the features that are reached by model-specific
CI-V — the network MOD-level TX-gain calibration, GPS position, the radio's waterfall — switch
themselves off rather than misbehave. The transmit gain is still calibrated, just through the
ordinary audio path.

On Linux and Raspberry Pi, `install.sh` copies it to `/opt/wifilt` beside WIFILT and installs
a `local-trx` systemd service next to WIFILT's, written but not enabled (the Raspberry Pi
guided installer, `curl -fsSL https://ok1hra.github.io/wifilt/pi-setup | bash`, asks and
enables both). A **`start-wifilt.sh`** (and `start-wifilt.bat` on Windows) starts both
programs and opens both pages, because an operator has no other way to discover that there
are two. Building it from source is [BUILD.md § 5](BUILD.md#5-local-trx-a-hamlib-bridge-for-non-icom-radios).

Pointing WIFILT at it is one checkbox in [SETUP → Radio](#93-radio).

**A Kenwood TS-480 gets its front panel back.** When step 2 is set to hamlib's *Kenwood
TS-480*, the setup page also offers the **TS-480 software panel**: a USB-UART on the radio's
panel cable (RJ12) lets `local-trx` *be* the radio's detachable control panel. QRPLog then
shows the radio's own display, and a second page shows the whole front panel — see
[§ 3.14b](#314b-ts480--the-ts-480s-own-display).

### 1.7 A Raspberry Pi station

A Raspberry Pi that sits next to the radio, with no screen and no keyboard, is the most
common PC for WIFILT and local-trx. For it there is a guided installer that sets up the whole
station, not just the two programs. It needs **Raspberry Pi OS Lite (64-bit)** — write it to
the card with Raspberry Pi Imager, set the host name, your user, SSH and Wi-Fi there — and is
run over SSH, as your own user (it asks for `sudo` itself):

```sh
curl -fsSL https://ok1hra.github.io/wifilt/pi-setup | bash
```

**Network for the installation.** The installer downloads everything it installs, so the Pi
needs the internet while it runs: either the Wi-Fi set in Raspberry Pi Imager, or **an
Ethernet cable to your router** — the only way when Imager got no Wi-Fi. Find the Pi as
`<host name>.local` (e.g. `ssh you@wifilt-pi.local`) or in the router's list of devices. Wi-Fi
can be added afterwards without a cable: once the installation is done, the Pi opens its
setup access point `WIFILT-setup-xxxx` (password `remoteqth` unless you chose another)
whenever no known Wi-Fi is in range — after a reboot as well — and a phone that joins it gets
the page where networks are added.

It downloads the newest Raspberry Pi archive from the
[web installer page](https://ok1hra.github.io/wifilt/), checks it against `SHA256SUMS` and
starts the `pi-setup.sh` inside it. **Every question comes first**; then it shows the plan
and, after `Start?`, does all the work without needing you — the Open Interface III firmware
build alone takes several minutes. What it offers, in this order:

| Step | Default | What it does |
|---|---|---|
| System packages | always | installs the missing tools (including `tmux`, `htop`, `mc` and `vim` for working over SSH) and a tmux status bar showing `fs LOCKED`/`fs unlocked`, `eth on` with its traffic and the Wi-Fi signal in dBm (or `wifi AP` with the number of clients) with its traffic; puts your user into the `audio` and `dialout` groups; optionally `apt full-upgrade` (default yes on a new installation) |
| WIFILT + local-trx | yes | installs both to `/opt/wifilt` with the port 80 permission and asks whether the services start **at every boot** — on a headless Pi the answer is normally yes |
| Serial port aliases | yes | lists the USB serial adapters and lets you name them `/dev/ttyUSB.cat` (CAT to the radio), `/dev/ttyUSB.cw` (Open Interface III) and `/dev/ttyUSB.panel`, matched by the adapter's serial number, so the names survive reboots and replugging. Use these names in local-trx's setup |
| Network | yes | **Ethernet:** DHCP client; when nothing answers within 20 s the Pi becomes the DHCP server itself (`192.168.50.1/24` by default), so TrxNet devices on a bare cable still get addresses; optional fixed addresses by MAC. **Wi-Fi:** sets the Wi-Fi country when the card has none (Raspberry Pi OS keeps Wi-Fi switched off until it is set; the default comes from the time zone); when no known network is in range, the Pi opens a setup access point `WIFILT-setup-xxxx`, password **`remoteqth`** (the same as the ESP32 hotspot) unless you enter another during installation; a phone that joins it gets a page where Wi-Fi networks can be added (with fslock they are saved on the data card, so neither unlocking nor locking is needed; the page warns when the card is missing and a network would be lost at the next restart), and WIFILT itself stays reachable at `http://192.168.4.1/`. Wi-Fi set in Raspberry Pi Imager is moved from netplan to an ordinary NetworkManager profile |
| Remote access (VPN) | **no** | pairs this station with the VPN through remoteqth.com. n2n 3.1.1 itself is installed with WIFILT whatever you answer here (the copy in the download, built from source only where that does not run) and runs only once paired; answering no leaves it idle, and SETUP → Remote access can pair later. Pairing either creates a new network (the first device) or joins one with the pairing code of another device — see [section 1.9](#19-remote-access-over-the-internet-pc-and-raspberry-pi) |
| Open Interface III firmware | **no** | builds the firmware from the `ok1hra/oi3` sources (and the TrxNet library) and uploads it over the board's USB; only when the sources changed since the last upload from this Pi. The board's port (`/dev/ttyUSB.cw` from *Serial port aliases*) is checked when you answer, not after the build |
| Power-loss protection (fslock) | no | makes the SD card read-only, so pulling the plug cannot damage it — see below |

The answers are remembered in `/etc/wifilt-pi/setup.conf` and offered as defaults next time,
so **updating is running the same thing again**, or simply `wifilt-pi-setup`, which the first
run installs. WIFILT is reinstalled only when the downloaded files differ from the installed
ones; `--force` reinstalls anyway, `--only wifilt,serial` limits the run to some steps,
`--yes` takes every default without asking and `--dry-run` asks the questions and stops at the
plan. Everything it prints also goes to `/var/log/wifilt-pi-setup.log`. A Pi set up by hand
before the installer existed is recognised from what is on it, and nothing gets duplicated.

**Power-loss protection.** A Pi switched off by pulling the plug can corrupt its SD card. With
fslock the root file system is an overlay in RAM — changes vanish at reboot — and the
settings that must survive (WIFILT, local-trx and the network profiles) live on a **second
card in a USB reader**, mounted on `/data` and written synchronously. The installer formats
that card only after it shows which disk it is and you type `FORMAT`; a card already
labelled `RPIDATA` is used as it is. A copy of the settings also stays on the SD card, so
the station still starts without the data card. Day to day:

```sh
sudo fslock status      # locked or not, data card, last backup
sudo fslock lock        # back up the settings, lock, reboot
sudo fslock unlock      # unlock (offers to restore a backup), reboot
sudo fslock list        # backups of the settings, newest first
sudo fslock restore 2   # put backup number 2 back
```

At the end of a new installation the installer offers to lock the system (default yes) and
reboots it locked — the installation needs that reboot anyway. What you set up afterwards in
WIFILT, local-trx and the Wi-Fi portal is on the data card and stays; any other change to the
system (packages, an SSH key, files outside those settings) needs `sudo fslock unlock` first.
After the reboot, `sudo fslock status` should show the data card and every path *on card*.
Answer no to keep it unlocked and lock it later with `sudo fslock lock`. Each login, and the
tmux status bar, says whether the system is locked; in the web interface an unlocked Pi shows
a red **`RPI`** in the navigation bar (hover for the explanation), and the OI3 LCD a blinking
open lock.

**Updating a locked Pi** needs no extra steps: `wifilt-pi-setup` asks its questions, unlocks,
reboots, finishes the update by itself after the reboot and then **locks again** after a delay
you choose (10 minutes by default), so the Pi ends the way it started. During that delay the
login message counts down; `wifilt-pi-setup --keep-unlocked` cancels the lock,
`sudo fslock lock` brings it forward. Follow the unattended part with
`journalctl -fu wifilt-pi-resume`. If the update fails, the Pi stays unlocked and the login
message says so. The same update can also be started from the web interface; that path
locks again right away, see [section 1.8](#18-updating-from-the-web-pc-and-raspberry-pi).

**The Pi's state on the OI3 display.** When the Pi runs WIFILT and local-trx, and local-trx
drives an Open Interface III over TrxNet, the OI3 gets an extra menu item **RPI** (item 26)
that shows the Pi's state on its LCD — handy when the web page does not answer and there is no
screen on the Pi:

```
 B-62 Domov L | USB     signal bars, dBm, Wi-Fi network, lock
 192.168.1.23     H     the address to open in a browser, H = heartbeat
```

The first character is the signal strength, a mast when the Pi runs its setup access point
(`AP` and the access point's name then follow), or `?` when the OI3 has heard nothing for 15 s;
`ETH` means wired only. The last character is the lock: a **closed lock** = fslock locked, a
**blinking open lock** = fslock installed but the Pi is unlocked, nothing = no fslock. Instead
of the address the second row says `UPDATE 45%` during an update from the web, `RESTART`,
`WIFILT STOP`, `RPI REBOOT` or `RPI OFFLINE` with a running clock, and every other two seconds
`local-trx off` or `TRX not linked` when one of the two is missing. CW and RTTY sent by the OI3
still show on the second row; the Pi's state comes back two seconds after the transmission.
The item appears in the menu once WIFILT has seen local-trx, and only on the OI3 picked in
local-trx's wizard, not on others in the network; it needs OI3 firmware 20261112 or
newer, which the update from the web brings by itself (below). Details: the OI3 README,
section *RPI status*; the TrxNet topic `/wl-host`, INTEGRATION.md §7.4. Page by page, with
photos of the display: [manual/en/oi3-lcd.md](manual/en/oi3-lcd.md).

### 1.8 Updating from the web (PC and Raspberry Pi)

*Page by page, with numbered screenshots: [manual/en/update.md](manual/en/update.md) · [česky](manual/cs/update.md)*

An installed desktop build updates itself from its own web interface. The machine looks for a
new build after every boot and then twice a day. When it finds one, the revision at the right
end of the navigation bar gets the amber `→ <revision> ▲`. Once for each new revision, a note
also appears at the bottom of the page: **Update…** opens the update page (`/update.html`),
and **Later** hides the note until the next revision.

The page shows the installed and the newest revision and lists what will happen. **Update now**
then runs everything, with a progress bar, the list of steps and the log:

1. download the archive for this computer and check its SHA256 against `latest.json`;
2. keep a copy of the current installation (`/opt/wifilt.prev`; on Windows `.prev\` next to `wifilt.exe`);
3. stop WIFILT, and local-trx if it was running, install, and start both again — on a Raspberry
   Pi where `pi-setup` flashed an **Open Interface III**, the OI3 also gets the firmware that
   came in the archive, in between, when it is newer than the one last flashed (the page says so
   beforehand: *OI3 firmware 20261031 → 20261112 comes with this update*);
4. wait until the new version answers. If it does not, the copy from step 2 is put back and
   started, and the page says the update failed and the old version is running.

The page loses WIFILT for the few seconds of the restart, shows how long it has been waiting
and picks up by itself. It can be closed, reloaded or opened in another browser at any time;
the progress is kept by the computer, not by the page. The radio sessions are logged out
cleanly before the restart. While the radio transmits, or unattended operation is armed, the
update is refused.

**A locked Raspberry Pi** (fslock, [section 1.7](#17-a-raspberry-pi-station)) needs two
reboots, which the page waits through. The archive is downloaded and checked first. Then the
Pi unlocks and reboots, installs the update, checks that it answers, and **locks again
straight away**, rebooting once more. It ends locked even when the update fails, and in that
case the previous version is the one running. The whole run takes 3–5 minutes.

**The OI3 firmware** is flashed over the USB port `pi-setup` recorded (`/dev/ttyUSB.cw` by
default) with the tools its step 5 installed, so it takes about half a minute instead of the
several minutes of compiling. If the port is missing or busy, or the upload fails, the update
still finishes — the new WIFILT works with the old OI3 firmware, the OI3 keeps its firmware,
the result and the log say what happened, and the next update tries again (or run
`wifilt-pi-setup --only oi3`). The firmware that came with the installed version stays in
`/opt/wifilt/oi3`. `sudo /opt/wifilt/wifilt-update oi3` flashes it by hand when it is newer
than the one last flashed; `--force` flashes it anyway.

**Versions.** A version is the release date, `20261113`. A second release the same day is
`20261113.1`, then `20261113.2`, and the page and the updater treat it as newer. Installations
older than 20261113.1 still update normally from one day to the next, but they do not see a
second release of the same day.

What can update itself:

| Installation | From the web |
|---|---|
| Linux / Raspberry Pi, installed with `install.sh` or `pi-setup`, running as the `wifilt` service | yes |
| Windows, unpacked to a folder you can write to | yes — PowerShell does the work |
| started by hand (`start-wifilt.sh`), run from an unpacked archive or a checkout, Windows under Program Files | no — the page links to the download page |
| an installation older than this feature | once by hand (`sudo ./install.sh` or `wifilt-pi-setup`), then from the web |

On a Raspberry Pi set up by `pi-setup`, the update from the web also refreshes the installer's
own helpers that are already there: the Wi-Fi setup portal (`wifi-fallback`), `fslock` and its
login message, the tmux status bar and `wifilt-pi-setup` itself. The portal restarts at once
only when its access point is not up, so whoever updates through the access point is not cut
off; otherwise the new one starts at the next boot. Once the new version answers, it also
installs the system packages that the installer's first step lists and that are missing (a
package a new feature needs, such as `voacapl`); without the internet or with apt busy it
only notes that in the update log, the update itself still counts. It asks nothing: a new
installer step, the network profiles or the Wi-Fi country still need `sudo wifilt-pi-setup`.

How it works, for those who want to check: WIFILT runs as an ordinary user and installs
nothing itself. On Linux it leaves a request in `/var/lib/wifilt-update/req/`, and
`wifilt-update.path` starts `/opt/wifilt/wifilt-update` as root. The request carries only the
word *check* or *update*. The version and the download address come from the channel file
`update-channel.conf` that came with the archive, so the web interface cannot install anything
other than the newest official build of the same edition. Progress goes to
`/var/lib/wifilt-update/status.json` (Windows: `%APPDATA%\wifilt\update\`), and the log of the
last run to `update.log` next to it. To run it by hand: `sudo /opt/wifilt/wifilt-update check`
or `… update`. `… update --dry-run` goes through every step without changing anything.

### 1.9 Remote access over the internet (PC and Raspberry Pi)

A station at home usually sits behind a router, often behind the provider's NAT as well, with
no public IP address to reach it from outside. **Remote access** puts the station and your
other computers into one private network across the internet — an
[n2n](https://github.com/ntop/n2n) VPN through the **supernode on remoteqth.com** — so a
laptop anywhere opens the station's web interface (and SSH) by its VPN address, exactly as at
home. Nothing has to be set up on the router.

It is for the Linux builds: a Raspberry Pi station and a Linux PC (Debian, Ubuntu and their
relatives). The Windows build has no remote access. An Android phone can join with the n2n
app *hin2n* using the parameters SETUP shows (below).

**How it works.** Every device runs an n2n *edge*, which creates a network interface
`wlvpn0`. The edges of one network register with the supernode, which gives each one its VPN
address (`10.x.y.z`, derived from the device's name) and tells it where the others are. The
devices then talk **directly** when their routers allow it; otherwise the supernode passes the
traffic on. Everything between the devices is encrypted (ChaCha20) with a key only your devices
know: the supernode sees the network's name, the devices' public addresses and their names,
never the content. The edge runs as its own service, `wifilt-vpn`, so the VPN stays up while
WIFILT restarts, crashes or updates itself — remote access is exactly what is needed then.

**Setting it up**

1. **n2n 3** on every Linux device. The Linux and Raspberry Pi downloads of WIFILT carry an n2n
   3.1.1 built for it, and `install.sh` — so also `pi-setup` and the update from the web — puts it
   into `/usr/local/sbin` unless a good one is there already. An n2n of another version, perhaps
   your own for another network, is left alone. Where none got installed, SETUP → Remote access
   offers **INSTALL n2n**: the same copy, or a build from source where that does not run (a few
   minutes, needs the internet). It can also be built by hand — see *Building n2n 3 for WIFILT*
   below. Debian's own `n2n` package is version 1 and does not work.
2. **The first device:** SETUP → Remote access → **CREATE NEW NETWORK**. It is in the VPN within a
   few seconds and shows its **pairing code**, `WL-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-X`.
3. **Every other device:** type or paste that code under **Pairing code** and press **JOIN**.
   Lower case, spaces and a missing `WL-` do not matter; a typo is caught by the last symbol.
4. **Devices in this VPN** on each device then lists the others with their addresses; **open ↗**
   opens one in a new tab.

**To set up another device elsewhere**, **EXPORT CONNECTION SHEET (.html)** under *Devices in
this VPN* downloads one HTML file with all of it: the code and its QR, the VPN addresses,
supernode, community and key, and the steps below filled in for this network — for another
WIFILT, an edge on Linux, hin2n, and the `/etc/hosts` line.

The pairing code **is** the network: whoever has it can reach the station, whose web interface
has no password. Keep it — and the connection sheet — like a password. It is part of **Download config**
([section 9.10](#910-save-download-and-upload-the-configuration)), so a restore brings the
station back into its VPN; keep that file just as private. To change the key, **LEAVE NETWORK**
on every device and create a new network.

**Safety nets for a station you cannot walk to.** A change made from a page that is itself
connected through the VPN — switching it off, leaving, renaming the device, another supernode —
asks first. A new supernode or device name is tried for two minutes: when the device you made the
change from does not answer through the new settings, the previous ones come back by themselves
and SETUP says so. An update from the web never stops the VPN.

**What does not cross the VPN.** TrxNet discovery and the ICOM radio scan stay on the local
network; a station at home and a laptop elsewhere must not merge into one TrxNet. The **QSO
log** lives in the browser and belongs to the address the page was opened from
([section 3.15](#git-log-sync)): the station opened by its VPN address is a different origin
from `wifilt.local`, with its own, empty log. Use **GIT LOG SYNC** to keep both the same, or
give the laptop the station's home name (*A name instead of the address*, below).

**Building n2n 3 for WIFILT.** Needed only where the bundled copy does not run (glibc older than
2.34, another processor) or for a computer that should not take a binary on trust. This is what
INSTALL n2n falls back to; by hand:

```sh
sudo apt install build-essential autoconf automake libtool git
git clone --depth 1 --branch 3.1.1 https://github.com/ntop/n2n.git
cd n2n
git rev-parse HEAD        # must print ce998b986c633bc563835d8a3cc8f72a017b53d1
./autogen.sh
./configure --enable-pthread
make
sudo make PREFIX=/usr/local install
/usr/local/sbin/edge -h | head -3    # an empty line, then "Welcome to n2n v.3.1.1"
```

Three things make it work with WIFILT, and each was found the hard way:

- **Version 3.** WIFILT reads the edge's management interface of n2n 3 and the supernode speaks
  n2n 3; tag 3.1.1 is the tested one. n2n 1 (Debian's package) and 2 do not talk to it.
- **`--enable-pthread`.** Without it, edge 3.1.1 looks the supernode's *name* up again before every
  registration and then throws the supernode's answers away (`Rx REGISTER_SUPER_ACK with wrong or
  old cookie`, then `supernode not responding`) — the VPN never comes up with `remoteqth.com:82`.
  WIFILT then hands such an edge the address instead of the name, which works until the server
  moves.
- **`PREFIX=/usr/local`.** WIFILT looks for `/usr/local/sbin/edge`. A plain `make install` writes
  to `/usr/sbin`, over the files of Debian's n2n package, which `apt` would later put back to
  version 1.

The same as a script: `sudo /opt/wifilt/wifilt-vpn-build` installs the bundled copy when it runs
here and builds otherwise; `--force` always builds from source. The release builds its copy from
the same commit, with CMake (`N2N_OPTION_USE_PTHREAD=ON` is `--enable-pthread`), for x86-64 and
ARM64; it needs glibc 2.34 or newer (Debian 12, Ubuntu 22.04, Raspberry Pi OS bookworm and
later). It sits in `/opt/wifilt/n2n/` with its licence (GPL-3.0) and where its source is.

**Another client by hand** — an edge on a computer without WIFILT, or *hin2n* on Android. For a
Linux computer the edge built for WIFILT is a download of its own, on the
[download page](https://ok1hra.github.io/wifilt/#n2n):
[x86-64](https://ok1hra.github.io/wifilt/n2n-edge-3.1.1-linux-x86_64.tar.gz),
[ARM64](https://ok1hra.github.io/wifilt/n2n-edge-3.1.1-linux-arm64.tar.gz), with
[its source](https://ok1hra.github.io/wifilt/n2n-3.1.1-source.tar.gz) and `SHA256SUMS` — or
build it as above. SETUP → Remote access → **Advanced** shows the supernode, the community, the
key and the encryption once the code is shown. The address comes from the supernode. On Linux:

```sh
tar xzf n2n-edge-3.1.1-linux-x86_64.tar.gz
sudo install -m 0755 n2n-edge-3.1.1-linux-x86_64/edge /usr/local/sbin/edge
sudo N2N_KEY=<key> /usr/local/sbin/edge -d wlvpn0 -c <community> -l remoteqth.com:82 -A4 -I LAPTOP -f
```

The station is then at its VPN address; on a laptop with WIFILT, SETUP → Remote access lists it.

**A name instead of the address.** `wifilt-pi.local` and `wifilt.local` do not reach across the
VPN: such names are multicast DNS, which an n2n edge drops (it passes multicast only with `-E`),
and WIFILT's own responder for `wifilt.local` answers on the local network only. The VPN address
is stable — it comes from the device's name and changes only when the device is renamed — so one
line in `/etc/hosts` on the laptop gives the station its name back:

```
10.x.y.z   wifilt-pi.local
```

Take the very name you use at home and the browser sees the same origin: the laptop then shows
the same QSO log at home and away, no GIT LOG SYNC needed. While the line is there the name goes
through the VPN at home too — that works as long as the laptop's edge runs (n2n finds the direct
way over the home network by itself); with the edge stopped the name does not resolve, so comment
the line out then.

**From the command line.** `wifilt --vpn-pair new` (or `--vpn-pair <code>`) with `--vpn-enable`
and optionally `--vpn-desc NAME` pairs a station without the web page and prints the code; run
it as the user WIFILT runs as. `pi-setup` takes the code from `PI_SETUP_VPN_CODE` for an
unattended installation:
`curl -fsSL https://ok1hra.github.io/wifilt/pi-setup | PI_SETUP_VPN_CODE=WL-... bash`.

**When it does not connect**

| SETUP says | What it means |
|---|---|
| NOT INSTALLED | WIFILT was not installed with `install.sh` (or `pi-setup`), or it runs with another configuration directory than the VPN service reads; the line under it says which |
| n2n MISSING | `/usr/local/sbin/edge` is not there — INSTALL n2n, the `pi-setup` step, or build it by hand |
| CONNECTING | the edge runs but the supernode has not answered yet; it must be able to send UDP to port 82 of remoteqth.com |
| SUPERNODE LOST | no answer from the supernode for over a minute; the devices cannot reach each other until it is back |
| ERROR | the edge did not start; the reason follows (for example an n2n that is not version 3) |
| a device *via supernode* | no direct path between the two routers; it works, only slower |
| a device *(no name yet)* | the edge knows it only from its first packets; the name follows |

For those who want to check: the settings are `~/.config/wifilt/vpn.json` (mode 0600; on a
locked Pi on the data card), the edge is `wifilt-vpn.service` (always enabled; it starts only
while the station is paired and the VPN is on — `journalctl -u wifilt-vpn` shows its log), a
change goes to `/var/lib/wifilt-vpn/req/` and `wifilt-vpn-apply.path` runs
`/opt/wifilt/wifilt-vpn` as root, which takes only an action and an address from the request.
WIFILT reads the edge's state from `127.0.0.1:5644`. The supernode itself is a plain n2n 3
supernode; how remoteqth.com runs it is described (in Czech) in
[server/supernode/README.md](server/supernode/README.md).

---

## 2. First run

### 2.1 AP mode

A device that has never been configured — or one that cannot find any of its stored networks
— raises its own hotspot:

| | |
|---|---|
| Network | **`WIFILT-AP`** |
| Password | **`remoteqth`** |
| Address | **<http://192.168.4.1>** or `http://wifilt.local` |

Connect a phone or laptop to it and open the address; some phones open the setup page by
themselves. The Status LED fades slowly in and out the whole time the hotspot is up.

If you are restoring a device from a backup, do it **now** — `SETUP` → *Upload config* at
the bottom of the page — before setting anything by hand.

### 2.2 The six steps

![SETUP page](img/setup.png)

SETUP opens as six numbered steps. They are not a wizard: nothing remembers "which step you
are on". Each step works out its own state every time the page renders, by asking the device
what is actually stored. Reconfigure something months later, move to another network, or
reflash the board, and the steps rearrange themselves accordingly.

| Mark | Meaning |
|---|---|
| ✓ green | done |
| number, amber | your turn |
| number, grey | blocked — an earlier step has to happen first |
| — grey | not applicable to this configuration |

A ✓ is never taken back on its own. A radio that is switched off shows a grey **not
answering** dot beside step 3, but the step stays green: the setup did not break, the radio
is just off.

#### Step 1 — Network

![Network step](img/setup-network.png)

Two WiFi networks can be stored. At boot the device scans first and joins whichever
configured network is actually on the air, strongest signal first — not necessarily SSID 1.
If that one refuses it, it alternates to the other. If neither answers, it falls back to AP
mode.

In AP mode this step does not end in a save, it ends in a **handover**: press **SAVE AND
JOIN THE NETWORK** and the device joins your router *while its own hotspot is still
running*, then shows you the address it was given — as a link and as a **QR code**. Scan it
or write it down. The hotspot only closes when you then press **Restart and reconnect**.

> Fill in the callsign in step 2 before pressing this. Everything on the page is saved
> together, and the hotspot goes away at the end of the handover.

The handover screen also offers **Open the device now** and **Back to settings**. If the
device could not join, it says so — *"Neither network was found"* or *"Could not join …"* —
and lets you correct the credentials without losing the hotspot.

Once the device is on your network, this step shows the SSID and the address it is reachable
at. Give it a fixed DHCP lease in your router and that address stops moving.

#### Step 2 — Identity

![Identity step](img/setup-identity.png)

Your **callsign** and **locator**, and the only place either can be edited. The DX cluster
logs in with them, and they are what the logbook and the digital modes put on the air. The
JS8 and WSPR pages display them but cannot change them.

The locator must be a valid Maidenhead square or the step will not go green — and nothing is
saved, with the message *"The locator above was not accepted"*.

A compound callsign (`OK1ABC/P`, `9A/OK1ABC`) gets a warning: JS8 and the cluster take it as
it is, but **the WSPR beacon cannot encode it** — that needs a message type this version
does not build.

#### Step 3 — Radio

![Radio step](img/setup-radio.png)

This is the only step with real work in it, and it is guided.

1. **Which radio?** Press your model — the buttons come from the built-in model table — or
   *other / not sure*. The instructions below change to that radio's actual menu path.
2. Do what the instructions say on the radio itself. For a WLAN model that is
   `MENU → SET → WLAN Set`: `WLAN` **ON**, `Connection Type` **Station**, and under
   `Access Point` the same network the interface is on. For an Ethernet model it is a cable
   to the same router with `DHCP` **ON**.
3. In the radio's network menu set `Network Control` **ON**, then **invent** a *Network User
   ID* and password — and type them into the form straight away.
4. **FIND RADIO** sweeps the network for the transceiver, so you never have to read the
   address off the radio's screen. It reports progress (`37/254`) and lists every radio that
   answered as a button — press one to fill the address in. A single hit fills itself in.
   If nothing answers, the page explains the likely reason rather than just failing.
5. **VERIFY** logs in once and reads the model back. That is what completes the step: it
   proves the address, the credentials, the radio's menu settings and the network path all
   work together. On success the settings are saved, the running client picks them up
   immediately, and the page moves on — **there is no restart**.

Under the guided walk sits the full **Radio** editor, folded away: three slots, transports,
CI-V addresses, labels. It is described in [section 9.3](#93-radio).

If the interface is still in AP mode, this step is blocked and says so — the radio lives on
your home network and cannot be reached from the hotspot.

#### Step 4 — Audio

The audio channel is a listener of its own (port 83 on the box), separate from the page. On
a PC it can fail to open while the page loads perfectly — no permission for low ports, or the
port is taken — and a firewall can let the page through and drop the audio. Radio control
keeps working either way, which is exactly why it is easy to miss.

This step asks the interface whether its audio listener is running, and then opens a test
connection to it **from this browser**. Green means both worked, and names the port (on a
PC it may have moved to 8083 by itself). Amber says which of the two failed and what to do:
the `setcap` command or `--audio-port` when the server is not running, the firewall rule when
it is running but this browser cannot reach it. **RECHECK** runs it again after a fix. The
test connection never touches a running audio stream.

The same diagnosis appears as a banner on the JS8, WSPR, RTTY and Mercury pages, and on
QRPLog's RTTY panel, when their audio keeps failing to connect — with a link back here.

#### Step 5 — Transmit check

![Transmit check step](img/setup-transmit-check.png)

One keyed carrier on the band and power the radio is set to now, with the audio level raised
until the ALC just begins to act. It proves the whole transmit chain in one go — data mode,
audio path, PTT, power, SWR — and gives the digital modes the audio level to use.

This step is **advice, not a gate**. Without it JS8 and WSPR still transmit, just worse. It
opens the calibration on the WSPR page; see [section 9.6](#96-tx-audio-gain).

On a CI-V or TrxNet radio the step shows `—`: there is no network audio path, so there is
nothing to measure and nothing missing.

#### Step 6 — This browser

![Browser step](img/setup-browser.png)

Steps 1–5 are the same on every device you open it from.
The QSO log is not: it lives in **this browser**, so a second phone or tablet starts empty.
This step tells you whether the browser you are looking at has a log database yet, and links
to LOGSYNC to copy one across.

A compressed version of the same marks appears in the top bar of the DATA and WSPR
pages, so you can see at a glance whether anything is still outstanding.

#### What next, and when something does not work

Once the station can hear — network, identity, radio and audio done — a card under the
steps offers the three ways on: **Listen** (JS8, WSPR, RTTY; nothing transmits), **Transmit**
(calibrate, tick *Enable radio TX*, send a heartbeat or a CQ — ticked when both are done in
this browser) and **Log it** (QRPLog, LOGSYNC). Under it, folded, **When something does not
work** lists the symptoms operators actually run into — no audio, a dimmed TX button, PTT
without RF, *Modem loading failed*, an empty log on a PC after an upgrade, TX underruns —
each with its fix.

### 2.3 Finding the interface later

The address is shown on the handover screen the moment the device joins, and
**<http://wifilt.local>** usually works from then on. A fixed DHCP lease in the router is the
permanent fix. Failing that:

- **From the router** — look for the DHCP lease named `wifilt` in the client list.
- **From a terminal** — `ping wifilt.local` prints the address it resolved to.
- **From the serial console** — connect USB, open a terminal at 9600 baud and press `?`.
  See [HARDWARE.md](HARDWARE.md#5-serial-console).
- **From the radio's headphones** — if *Announce WiFi IP via CW* is enabled, the interface
  reads its own address to you in Morse the first time it connects to the radio. It is
  sidetone only: break-in is forced off, so it never transmits. See
  [section 9.3](#93-radio).

Every method, and why the AP-mode "tap to open" prompt cannot exist on a home network, is in
[docs/find-device-ip.md](docs/find-device-ip.md).

### 2.4 What is stored where

This matters, because the three stores behave completely differently when something is
erased.

| Store | Contents | Survives a firmware update | Survives clearing browser data |
|---|---|---|---|
| **NVS** on the interface (`eeprom` badge) | WiFi networks, callsign, locator, radio login, cluster host, TrxNet, baud rate | ✅ | ✅ |
| **`cfg` partition** on the interface (`config` badge) | radio slots and the detected model, LOG settings, TX gain calibrations, CW and frequency memories, MSG BOX, the JS8 operating profile — heartbeat, groups, band schedule, power **and the APRS-IS gate login**, the GIT LOG SYNC repository and token | ✅ | ✅ |
| **`vpn.json`** in the PC's configuration directory (Linux build, SETUP → Remote access) | the remote access pairing code, device name and supernode | ✅ | ✅ |
| **The browser's database** | **your QSO log** | ✅ (it was never on the device) | ❌ **gone permanently** |
| Nothing (`live` badge) | the unattended-operation arming window — running state only | ❌ resets on restart | — |

The one that can be lost is the log, and it can only be lost by the browser. Back it up:
**GIT LOG SYNC** in QRPLog keeps it in a GitHub repository
([section 3.15](#git-log-sync)), and LOGSYNC → *Backup / Restore* exports it as a file.

---

## 3. QRPLog

*Page by page, with numbered screenshots: [manual/en/qrplog.md](manual/en/qrplog.md) · [česky](manual/cs/qrplog.md)*

**`/log`**

![QRPLog](img/qrplog.png)

A contest and general logbook built for keyboard operation. It fills the window: a scrolling
journal on top, the radio status bar, the input row, and a button bar at the bottom.

The first time you open it, a disclaimer explains that the log lives in this browser's
IndexedDB — not on the ESP32 and not on a server — and asks you to tick that you have noted
the backup advice. Firefox users additionally get a standing warning bar (**Database at
risk**) with a **How to fix** button offering four remedies: bookmark the page, add a
storage exception, back up regularly, or set up GIT LOG SYNC.

### 3.1 Logs: open, create, activate

![Log manager](img/qrplog-open-create-activate.png)

**LOG** opens the log manager. The button is lit while a log is active; hold the mouse over
it to see that log's name.

*Saved logs* lists every log in this browser with its QSO count, filtered by the search box;
the **✕** at its right end clears the filter.
Each row has six actions:

| Action | Effect |
|---|---|
| **Open** | make this the active log — everything you log from now on goes here. The log that is already active shows an `active` tag here instead of a button. |
| **CSV** | download the log as CSV |
| **ADIF** | download the log as ADIF |
| **CBR** | download the log as Cabrillo 3.0 — see [3.15](#315-export-and-backup) |
| **Edit** | change the log's name, exchange or locator — see below |
| **Del** | delete this log, after a confirmation |

**Delete all** wipes every log in the browser. It is deliberately a two-press action.

**STATISTICS**, a fold under the saved logs, counts the QSOs of **every** log in the
browser by band and mode; the filter does not narrow it. Bands are the rows, modes the
columns, and both sums sit next to their labels — the **Σ** column right after the band,
the **Σ** row right under the mode names, with the grand total where they meet. Each sum
has its share of all QSOs beside it: a **%** column right of the Σ column and a **%** row
under the Σ row (whole percent; `<1` for a share too small to round up; the obvious 100 %
of the grand total is left out). QSOs are
counted the way the [Statistics palette](#316-statistics) counts one log: a duplicate
within a log once, the same station in two logs twice, CW-R as CW, USB and LSB as SSB, a
QSO with no frequency under **?**. That is why its total can be lower than the QSO count in
the footer. There are no multipliers — they belong to one contest. Whether the fold is open
is remembered; the numbers are counted each time the log manager opens.

*New log* creates one:

| Field | Meaning |
|---|---|
| **Contest** | the log's name, e.g. `CQWW` |
| **My call** | the callsign sent in the macros for this log |
| **Exchange** | the exchange type — see below |
| **Exch value** | for `STATIC`: the fixed exchange, e.g. `SK1`, `14`, `A`; for `NR+TEXT` the text after the number; for `CQ ZONE` a zone that overrides the automatic one |
| **Report** | **Send RST** — untick it for contests whose exchange has no report (BARTG Sprint, NAQP, Makrothen) |
| **My locator** | used for the `NR+LOC` exchange and for QRB/azimuth |
| **Start QSO#** | first serial number |
| **CW numbers** | when ticked, CW abbreviations are used: `0→T`, `9→N`, so `001` is sent as `TT1` and `599` as `5NN` |

A live **Preview** shows exactly what the exchange will look like before you create the log.

#### Editing a log — the Edit button

**Edit** on any row turns the *New log* form into *Edit log*, filled in with that log's
settings. Four fields can be changed, on a log that already holds QSOs as well:

| Field | Note on changing it later |
|---|---|
| **Contest** | renames the log everywhere, including the CSV and ADIF filenames |
| **Exchange** / **Exch value** | applies from the next QSO on; already-logged QSOs keep the format they were worked with |
| **My locator** | applies from the next QSO on — see the warning below |
| **CW numbers** | applies from the next macro sent |

**My call** and **Start QSO#** are deliberately not editable. The callsign is what every
already-logged QSO was worked under, and the running number has its own, safer control — the
TX serial offset in [section 3.5](#35-cw-and-rtty-macros), which shifts what you transmit
without disturbing the log itself.

**Save changes** writes and closes; **Cancel**, the ✕ and clicking outside all discard the
edit and put the form back to creating a new log.

Changing the exchange on a log that already has QSOs shows a note with how many are affected.
It does not stop you — correcting an exchange picked wrongly at the start is exactly what this
is for — it only makes sure the split is a decision rather than a surprise at export time.

> **Renaming a log to or from `JS8CALL` needs a second click.** JS8 finds its own log by that
> name, so renaming it away makes JS8 start a fresh log at its next QSO, and renaming another
> log *to* `JS8CALL` hands it that traffic instead. Both are useful — renaming to
> `JS8CALL 2026` is the tidy way to close off a season — so the interface warns rather than
> refuses.

> **A changed locator does not rewrite history.** QRB and azimuth stored with each QSO stay as
> they were computed, so a log worked from two locations keeps an honest record of both. The
> consequence is that the ADIF `MY_GRIDSQUARE` field, which is built from the log at export
> time, will show the *new* locator for those older QSOs while the distances in the CSV still
> come from the old one. If you are correcting a typo rather than moving, the cleanest fix is
> to export, correct and reimport.

### 3.2 Exchange types

| Type | Sends | Typical use |
|---|---|---|
| **NONE** | nothing beyond the report | ragchew logging |
| **NR** | serial number | most contests |
| **NR+UTC** | serial number and UTC time | contests that want the time |
| **NR+LOC** | serial number and locator | VHF and up |
| **STATIC** | a fixed string | zone, section, member number, power class, age |
| **NR+TEXT** | serial number and a fixed string | VOLTA (number + zone), SARTG New Year (number + name + greeting), a club member's suffix |
| **CQ ZONE** | your CQ zone, looked up from your callsign in cty.dat (`15` for OK) | OK DX RTTY, CQ WW RTTY |
| **GRID4** | the first four characters of *My locator* | Makrothen |

The `?` beside the selector opens a help panel explaining each one. For `CQ ZONE` the
*Exch value* field shows the automatic zone as its placeholder; type one only to override it,
e.g. when portable in another zone, or a W/VE station's `05 MA` for CQ WW.

**Send RST**, ticked by default, puts the report in front of the exchange. Unticked, the report
is left out entirely: on RTTY `{EXCH}` becomes `001` instead of `599-001`, and `{RSTS}` is empty
in every mode, so a CW template that starts with it keys no extra space.

On RTTY the exchange goes out joined with dashes — `599-001`, `599-15`, `599-001-15`; JTTY and
CW separate it with spaces. Received exchanges stay free text in **EXCH**.

What the RTTY contests on the calendar need, as an OK station sends it:

| Contest | Exchange | Set up as |
|---|---|---|
| WAE, CQ WPX, YB DX, SARTG WW, ARRL RTTY Roundup, DARC Sprint, Mexico, SP DX, PACCdigi, TRC/PRO Digi (non-members) | report + number | `NR` |
| BARTG HF | report + number + time | `NR+UTC` |
| BARTG Sprint | number only | `NR`, Send RST off |
| OK DX RTTY, CQ WW RTTY | report + CQ zone | `CQ ZONE` |
| VOLTA | report + number + CQ zone | `NR+TEXT` `15` |
| TRC / PRO Digi members | report + number + `TRC` / `M` | `NR+TEXT` |
| SARTG New Year | report + number + name + greeting | `NR+TEXT` `DAN STASTNY NOVY ROK` |
| JARL (age), IG-RY (year licensed), URC (territory code) | report + text | `STATIC` |
| NAQP, Weekly RTTY Test, Rookie Roundup | name (+ country) | `STATIC`, Send RST off |
| Makrothen | four-character locator | `GRID4`, Send RST off |

Not covered by an exchange type: the NA Sprint wants both calls in its exchange (edit the
RTTY `TXEXCH` macro to add `{MYCALL}`), WAE's QTC traffic is not supported, and Open
Ukraine's serial that restarts on the high bands has to be set by hand with the serial offset.

### 3.3 RUN and S&P

The big button at bottom-left toggles the two operating styles, and it changes what the
Enter key does.

- **RUN** — you are calling CQ and others answer you.
- **S&P** — search and pounce; you tune around and call them.

`Alt+U` toggles it.

### 3.4 Working a station

Everything happens with Enter, and what Enter does depends on how much of the form is
filled.

**RUN mode**

1. Form empty, press **Enter** → the CQ macro goes out.
2. Type the callsign, press **Enter** → the exchange macro (`TXEXCH`) goes out and the
   cursor moves to the exchange field. A duplicate check runs at the same time.
3. Type the received exchange, press **Enter** → the QSO is logged, the `TU` macro goes out,
   RIT is reset on the radio, the serial number advances, and the form clears.

If you corrected the callsign between step 2 and step 3, the software notices: it sends a
`CALLTU` macro that re-announces the corrected call, and suppresses the ordinary `TU` so the
station is not thanked twice.

**S&P mode**

1. Type the callsign, press **Enter** → your own callsign is sent.
2. Type the received exchange, press **Enter** → the `TXEXCHSP` exchange macro goes out and
   the QSO is logged.
3. **prev exch** appears after logging: press it to re-send the *previous* QSO's exchange
   (`TXEXCHSP2`) if the other station asks for a repeat.

Between Call and EXCH sit **two report fields**, sent on the left and received on the right —
the same order as the `Snt` and `Rcv` columns in the journal below them, which is the only
legend they need. Both fill themselves in from the radio's mode — `59` on SSB, LSB, FM, WFM,
AM and DV, `599` on CW, RTTY and the data modes (`USB-D`, `LSB-D`), which carry a three-digit
report like RTTY — and each stops following the mode as soon as you type in it yourself. A
mode the radio reports as `UNK` changes nothing: an unreadable mode is no reason to overwrite
a field you are working in.

Both return to the default **when the QSO ends** — when it is logged, when you clear the form,
and when you empty the Call field, which is what abandoning a QSO looks like. That last one
matters: without it a `559` typed for a caller who faded away would be logged, silently, for
whoever came next. The reset deliberately does *not* fire when you start typing a new call, so
a report set before the callsign survives.

**The cursor stays in the form.** `Home` jumps to Call and `End` to EXCH from anywhere on the
page, with the cursor at the end of what the field holds; in another text field (the `Alt+K`
message, the call search, the manual frequency) and in a dialog the two keys keep their usual
meaning. A mouse click anywhere else — the band map and its settings, a palette, the TRX
buttons, **RUN/S&P**, a blank part of the journal, the DX cluster beside the log — puts the
cursor back where it was, in Call or in EXCH, so the next key you press goes into the QSO. A
click into a text field or on a drop-down list leaves the cursor there until you have typed or
picked; a drop-down hands it back as soon as you pick. A drag that selects text keeps the
selection, so you can still copy it. On a touch screen a tap does not bring the cursor back,
because that would pop the on-screen keyboard up again.

The cursor skips both fields — Enter runs Call → EXCH — but they are one `Tab` away, and
**Enter inside them is not a dead key**: it does what it would do in the field the flow is
waiting on. With no callsign entered that is Call, which in RUN transmits CQ; otherwise it is
EXCH, so it keys the exchange, or logs the QSO when both fields are filled. **Enter always
transmits** — `Tab` is the way out of these fields that keys nothing.

The sent report is also **what gets keyed**: change it to `579` and the macro goes out as
`57n`, not `5nn`. A value that is not a complete report is ignored rather than transmitted,
so a half-typed field cannot reach the air when Enter fires in RUN mode.

What the log records is **what was actually sent**, captured at the moment the macro was
acknowledged. Changing the field after the exchange has gone out does not rewrite it — fix a
genuine mistake by clicking the QSO in the journal instead. The received report has no such
history to protect: it is taken from its field **as it stands**, including a value that is not
a valid report. Logging `599` because the field read `4` would write down a report nobody sent
and nobody heard, and it would look correct in the journal forever. `N` is folded to `9`
(`5NN` is the CW spelling of 599), and an empty field takes the default.

Two buttons sit inside the input fields:

- **`*?`** (RUN) / **check** (S&P) — beside the Call field. `check` looks the call up in the
  log; `*?` requests a repeat of the callsign.
- **nr?** — beside the Exchange field, requests a repeat of the number.

`Alt+Enter` logs the QSO **without sending any macro** — useful when you have already worked
the exchange by voice.

`Alt+W` clears the form.

`Alt+K` opens a small one-line message palette just above the Call field, for whatever the
macros do not say. `Enter` sends it and `Esc` throws it away; either way it empties, closes and
the cursor goes back to the field it came from. It floats: drag it by its label or its frame
(never by the text field, and the cursor stays in the text while you do), widen it by the
corner, and it opens there next time. Double-click the label to put it back over Call. It keys exactly the way the macros do: in
CW the text as typed, in RTTY — true FSK, or USB-D/LSB-D while the RTTY palette holds the
audio — on a new line with a space after it. The palette opens only where the message would
actually go out, and says why not otherwise (phone, TRX not connected, USB-D without the
palette). Its label shows the route and a counter the limit: **30** characters in CW (the
radio's own CW-message command), **33** in RTTY FSK (the interface's 36-character send
buffer, less the new line and the space), **200** over the palette. If the mode changes
under a message to one with a shorter limit, the palette turns red and `Enter` refuses rather
than cutting the text. `Esc` while something is being transmitted stops the transmission
**and** closes the palette in one keystroke.

### 3.5 CW and RTTY macros

Macros are generated, not typed. What goes out depends on the radio's current mode, the
band, the exchange type and the CW-abbreviation setting. The **macro preview** line under
the input row always shows exactly what Enter would send right now.

For a CW contest with serial numbers, `OK1ABC` working `DL1XYZ` as QSO 7:

| Macro | Sent |
|---|---|
| `CQ` | `OK1ABC OK1ABC TEST` |
| `TXEXCH` (RUN) | `DL1XYZ 5nn TT7` |
| `TXEXCHSP` (S&P) | `5nn TT7` |
| `TU` | `tu OK1ABC` |
| `CALLTU` | `DL1XYZ tu` |

The locator is appended in two independent cases, and it is worth keeping them apart:

- with **`NR`** or **`NR+UTC`**, only **above 49 MHz** — `DL1XYZ 5nn TT7 JO70FD`;
- with **`NR+LOC`**, on **every band**.

So a plain serial-number contest on 2 m sends your locator whether you asked for it or
not, and an `NR+LOC` log sends it on 40 m too. In S&P the VHF form also ends with ` tu`.

The same contest in RTTY, where everything is doubled for readability:

| Macro | Sent |
|---|---|
| `CQ` | `OK1ABC OK1ABC OK1ABC TEST` |
| `TXEXCH` | `DL1XYZ DL1XYZ 599-007 599-007` |
| `TU` | `DL1XYZ tu OK1ABC` |

#### What each mode does

The log never guesses. **The mode the radio reports decides whether Enter transmits at all,
and by what route** — there is no mode selector anywhere in QRPLog to disagree with it.

| Radio mode | What Enter does | Logged as |
|---|---|---|
| `CW`, `CW-R` | the text is handed to the radio as a CI-V message and **the radio generates the Morse itself** | `CW` / `CW-R` |
| `RTTY`, `RTTY-R` | the interface keys **real FSK and PTT** on its own output — or on a TrxNet device, if that is how *FSK output* is set ([section 6.6](#66-settings)) | `RTTY` / `RTTY-R` |
| `USB-D`, `LSB-D` | **only if RTTY-ICOM is holding the radio's audio** — the full page under DATA, or the palette ([section 3.6](#36-the-rtty-palette)). The text is handed to it and goes out as AFSK audio, built exactly as a real RTTY macro would be. | `RTTY` |
| `USB-D`, `LSB-D` while **JS8Call-ICOM** holds the audio | nothing is keyed — JS8 has no free-text keying path — but the QSO is tagged correctly | `JS8` |
| `USB-D`, `LSB-D` with nobody holding the audio | refused: `<mode> cannot be keyed — send manually` | the raw mode |
| `SSB`, `LSB`, `USB`, `FM`, `AM`, `DV` | **no macros exist.** Nothing is sent and Enter only logs. This is unconditional and there is nothing to switch. | the mode |
| `WFM`, or a mode the radio does not name | refused: `<mode> cannot be keyed — send manually`. There is no path there, and the text would only be dropped. | the mode |

With no macro sent, the log takes the sent report straight from its field. When a macro *was*
sent, the report that actually went on the air wins over the field, so editing the field
afterwards cannot rewrite history.

`JS8` is not a mode ADIF has, so an exported QSO carries the standard encoding instead:
`MODE=MFSK` with `SUBMODE=JS8`.

**`Esc` aborts a transmission immediately** — CW, RTTY and an audio send alike — as long as no
dialog is open.

A macro sent on **TRX2 or TRX3 over TrxNet** goes to that remote device rather than to this
one's own outputs, and the audio hand-off above is not available there — it belongs to the one
slot that has the LAN audio.

#### Editing the macros — the MACROS button

![CW / RTTY macro editor](img/qrplog-macros.png)

**MACROS** in the bottom bar opens the editor. It holds **eight macro types × two modes**:

| Row | Sent when |
|---|---|
| **CQ** | calling in RUN |
| **Exchange — RUN** | answering a caller (`TXEXCH`) |
| **Exchange — S&P** | giving your exchange in S&P (`TXEXCHSP`) |
| **Prev exchange — S&P** | repeating the previous serial number (`TXEXCHSP2`, the **prev exch** button) |
| **TU (after log)** | confirming after the QSO is logged |
| **Call + TU** | his call plus the confirmation |
| **My call (S&P)** | answering a CQ with just your call |
| **NR? (repeat number)** | the **nr?** button |

The **CW** and **RTTY** tabs hold their own set of eight; a tab carries a dot when any of its
rows has been changed from stock, and a changed row's **Default** button turns amber, so a
customisation you made weeks ago is still visible. Under each field is a live preview against
a fixed sample QSO, so you can see what a template produces without being in a contest.

The templates are plain text with `{PLACEHOLDER}` tokens:

| Token | |
|---|---|
| `{MYCALL}` | your own callsign |
| `{DXCALL}` | the station you are working |
| `{RSTS}` | sent report — 5NN-style on CW, plain digits on RTTY |
| `{NR}` · `{PREVNR}` | your serial number, and the previous one |
| `{LOC}` | your own locator |
| `{UTC}` | current UTC time, `HHMM` |
| `{EXCH}` | the whole exchange payload for this log's exchange type — on RTTY it already contains the report |
| `{TU}` | `tu` where the rules above would add a confirmation, otherwise empty |

A token the editor does not know is left in place rather than treated as an error, so a typo
is harmless. Runs of blank space left by an empty placeholder collapse to one. The RTTY
defaults begin with a carriage return and line feed; the field shows those as the literal
two-character escapes `\r` and `\n`, because a single-line text box cannot hold the real
control characters.

> **Editing a template changes the wording, never the logic.** *When* `{LOC}`, `{UTC}` or
> `{TU}` resolve to something instead of nothing is decided by the rules above — the exchange
> type, the band, RUN versus S&P — and no template can make the locator appear where it never
> did.

**The macros are stored in the interface, not in this browser** (`/log-macros.json`), so every
computer, tablet and phone pointed at this station sends the same wording. Saving takes effect
in the tab you saved from immediately, with no reload.

#### Sending serial numbers from 001 — the TX serial offset

A log's serial number can only be set when the log is created (**Start QSO#**,
[section 3.1](#31-logs-open-create-activate)). If you keep one continuous log and then enter a
contest, `{NR}` would go on the air as `721` rather than the `001` the contest expects.

The **TX serial offset** at the top of the macro editor fixes that without starting a new log.
Tick **Send my own numbering from 001** and enter, in **Log QSO# = 001**, which of the log's
QSO numbers should go out as serial 001. For a log holding 720 QSOs that is `721` — the number
the field offers you already, so normally you only tick the box and press **Save**.

From then on the log's QSO 721 keys `001`, 722 keys `002`, and so on. It applies to `{NR}`,
`{PREVNR}` and to the serial inside `{EXCH}`, on CW and on RTTY alike, so every macro shifts
together. The line under the field spells out the result — `log #721 → sends 001` — before you
save, and the field refuses a number past the end of the log rather than keying `000`.

While the offset is on, the **EXCH** label changes to `001|EXCH` and shows the serial that will
go out next. That is deliberate: it is the standing reminder that the log and the air are
carrying different numbers, and it counts up with each QSO you log.

The offset is remembered per log. Reloading the page keeps it — an accidental F5 in the middle
of a contest will not silently put you back on `721`. **Opening a different log always switches
it off**, so a log can never inherit another log's numbering; the number you typed is kept, so
coming back to that log offers it filled in and you only need to tick the box again.

> **The offset changes what you transmit, not the log's own numbering.** The journal's **Nr**
> column, the duplicate list and the CSV still show `721` for the QSO you sent `001` for. This
> is what lets one continuous log carry a contest in the middle of it. Each QSO also records
> the exchange that actually went on the air, so the ADIF `STX`/`STX_STRING` and the Cabrillo
> export carry `001`, ready to submit. QSOs logged before this was recorded (2026-12) still
> export their log number there.

### 3.6 The RTTY palette

In `RTTY`, `RTTY-R`, `USB-D` and `LSB-D` a **RTTY** button appears in the bottom bar, next to
the TRX buttons. It opens a small window that floats over the log: a waterfall with the live
spectrum above it, and the decoded text below. Drag its title bar to move it, drag its corner
to make it taller or wider (never narrower than it opens) — the extra room goes to the decoded
text, the waterfall stays as it is. Where you put it and how big you made it are remembered.
The decoded text is the same two-column tape as on the full page, **DEC 1** beside **DEC 2**
([section 6.4](#64-rx--the-decoded-text)) — on the PC and Raspberry Pi builds DEC 2 is
DeepRTTY, whose text comes a few seconds late; at the default width each column holds about 17
characters, so widening the palette is worth it in a contest.

Decoded characters are shaded by how strongly each one came through: dim grey when the tone
pair was barely above the noise, white for a solid signal, and **green for an exceptionally
strong one**. It is a reading aid, not a measurement — the number behind it is a
mark-versus-space ratio, not a calibrated signal-to-noise figure.

**Click a word in the decoded text and it lands in the field you were typing in** — Call or
Exch, whichever had the cursor — with the cursor still there, so your next `Enter` sends
whatever macro is next in the QSO. Dragging across the text selects it for copying instead,
and changes nothing in the log. While you aim at a word the text holds still for up to 2
seconds (amber frame) so it cannot shift under the click
([section 6.4](#64-rx--the-decoded-text)).

Click the waterfall to tune. In `RTTY`/`RTTY-R` that moves the radio's dial, because real FSK
has no audio stage to move; in `USB-D`/`LSB-D` it moves the audio tone instead. The
**100% / 200% / 400%** buttons in the title bar zoom the waterfall in around the tone as it
stands when you press them, for picking a station out of a crowded band.

**CLEAN**, next to the zoom buttons, switches the decoded text from the time-aligned tape to
plain text in the order it was decoded — what you see is exactly what a click takes. It matters
most here, because the palette's squelch is always off and in steady noise the tape can leave
gaps or slot a late character into a row above. It is **one setting shared with the full RTTY
page**: switching it in either place switches both, and an open palette follows at once. What
it changes is described in [section 6.4](#64-rx--the-decoded-text).

**AUTOTUNE** (`Alt+T`), at the right of the title bar, exists **in S&P only** — in RUN it is
not there. You have found a station by ear or on the band map, but it does not sit exactly on
the two marker lines: press AUTOTUNE and the radio's dial moves so that it does, which also
puts your reply exactly on the other station's frequency. It measures all the time, from the
same mark-and-space pair detection AFC uses and over the same range (**AFC max deviation** on
the full page), whether AFC itself is on or off. The pill has two colours only: it turns
**green** when five measurements taken half a second apart agree — it has **synced** on a
steady signal, which takes **at least two seconds** of it — and is **grey** otherwise. A stray measurement from noise or a neighbour neither makes it green nor knocks it
off. When the station stops, the pill goes grey again but the last sync is kept, and a press
applies it — so a caller who has already finished can still be tuned onto. The sync is
forgotten only when the dial moves for any other reason, the mode changes or you go to RUN;
your own transmission does not clear it. The title bar then shows what it did for three
seconds: `AT −37 Hz` (how far the dial moved), `on mark` (closer than 5 Hz, left alone) or, in
red, `no sync` (nothing to apply yet). It works in `RTTY`/`RTTY-R` only — in `USB-D`/`LSB-D` it
is greyed out, as it is with no audio or while transmitting.

In `USB-D`/`LSB-D` the palette is also what transmits: your macro goes out as audio through
the radio's network link, echoed into the decoded text as it goes, with a progress strip and
an **ABORT** button while it runs (`Esc` does the same). In `RTTY`/`RTTY-R` the interface keys
its own FSK output as before, and the palette just mirrors what was sent.

> **Opening the palette takes the radio's audio.** The interface has one audio link, so
> JS8Call-ICOM, WSPR, Mercury and RTTY-ICOM cannot run at the same time. If one of them
> holds it, the palette says so and offers **TAKE THE SESSION OVER HERE**; it never takes it
> on its own, not even when it reopens itself after a page reload. Closing the palette hands
> the audio back.

**In `RTTY`/`RTTY-R` the radio decides where the palette listens.** It reads the radio's own
**RTTY Mark Frequency** and **RTTY Keying Polarity** from its SET menu ([section 6.7](#67-what-the-page-takes-from-the-radio)
describes the same reading on the full page) and tunes the decoder to match, so the tone you
set for `USB-D` audio is not used there and does not need to be. The title bar shows the mark
it settled on — `RTTY 2125`. A **`?`** after that number means it could not be read from the
radio and the **FSK mark frequency** setting on the full RTTY-ICOM page was used instead: that
happens on models whose address is not verified (everything except the IC-705 and IC-7610
today, plus a Kenwood TS-480 behind local-trx) and when the radio does not answer in time.
Nothing is ever written to the radio's menu — the reading is one-way.

**Squelch is always off in the palette**, whatever the full page is set to, so a level dialled
in there can never quietly swallow a weak caller here. A pause long enough to leave a whole
row empty starts a new row with a thin dashed rule, which is what separates one station from
the next.

Every other RTTY setting — tone, shift, polarity, squelch level, AFC, NORMAL/REVERSE and the
transmit-gain calibration — lives on the full RTTY-ICOM page under the **DATA** tab
([section 6](#6-data--rtty-icom)). The palette follows whatever you set there, live, and
changing a setting on that page reaches an open palette without a reload. The button is
hidden unless ICOM-LAN is configured, since without it there is no audio to listen to.

### 3.6b The JTTY palette

In `USB-D` and `LSB-D` a **JTTY** button appears beside **RTTY**. It opens the same kind of
floating window for JTTY ([section 6b](#6b-data--jtty)): the waterfall with the RX passband,
and below it what the JTTY page calls *RX frequency* — messages within ±70 Hz of the RX offset
and anything with your call, a line each, growing frame by frame. The title bar shows the mode
and the RX/TX offsets (`USB-D!` with a `!` means the radio is not in a data mode).

**Click the waterfall** to listen and answer there (Shift+click: transmit there only); **click
a word** to put it into Call or Exch exactly as in the RTTY palette; **double-click a line** to
tune to that station and take its call.

The palette holds the radio audio like the RTTY palette does, and only one of the two is open
at a time: opening one closes the other. While it holds the audio, everything QRPLog sends in
`USB-D`/`LSB-D` goes out as JTTY — the macros, **Alt+K** (up to 80 characters, the size of one
JTTY message) and **Esc** to stop. A JTTY page open in another tab is used the same way when
the palette is closed. The macros have their own **JTTY** tab in the macro editor; the defaults
are WSJT-X's compact forms — `CQ {MYCALL} CQ`, `{DXCALL} {EXCH}`, `{EXCH}`,
`{DXCALL} TU CQ {MYCALL} CQ`, `{DXCALL} TU`, `{MYCALL}`, `NR?` — and `{EXCH}` is `599 001`
with spaces, so a numbered exchange is packed under the RTTY Roundup profile in one frame.
Live entry is the JTTY page's only.

### 3.6c The CW palette (DeepCW)

PC, Raspberry Pi and Windows builds only (`/health.json` `"deepCw"`; the box has no room for
the 800 KB network). In CW and CW-R a **CW** button before TRX1 opens a palette that decodes the
radio's audio with e04's narrow **DeepCW** network, the same decoder and loop as IonoSpotter's
CW palette. It takes the shared audio link like the RTTY palette (role `cw`, the same
"held elsewhere" card) and only one of the RTTY / JTTY / CW palettes is open at a time.

* The **strip** shows 200–1000 Hz of audio; the yellow dashed line is the radio's **CW pitch**
  (read over CI-V 14 09 when the radio answers, else the ⚙ value, 600 Hz), the green ticks the
  bin being decoded — the loudest keyed one within 100 Hz of the pitch. **Click a signal** and
  the dial moves so it sits on the pitch (CW works like USB, CW-R like LSB: the sign follows).
* **AUTOTUNE** does the same for the signal being decoded, by itself once after each retune
  (⚙ *autotune*, on) or on the pill; green when the signal is on the pitch.
* Every second the last 8 s of audio go through the network in a Web Worker. Text older than
  2 s before the window's end is written for good; the rest shows as a grey tail the next window
  may still change. Paler letters are less certain; 2.5 s of key-up starts a new line.
* **Click a word** and it goes to Call or EXCH, wherever the caret was — the palette never takes
  the keyboard.
* ⚙: passband (250–700 Hz), autotune, the fallback pitch; kept in this browser.

Receive only: CW still goes out from the macros through the interface's keyer, and the audio is
skipped while the radio transmits.

### 3.7 The status bar

The strip between the journal and the input row, reading left to right:

| Field | Meaning |
|---|---|
| `--:--` | UTC time |
| Frequency | what the radio reports — or, when no radio answers, an editable **kHz** box and a mode selector (`USB LSB CW CW-R RTTY FM AM`) so you can log by hand. The mode you pick there also decides the report default, exactly as the radio's own mode would |
| Mode | the radio's current mode |
| Continent · Country · Prefix · CQ · ITU · utc | DXCC data resolved from the callsign you are typing |
| QRB · Az | distance and bearing from your locator |

When the exchange contains a locator, three more fields appear showing that locator, its
azimuth and its distance. A small azimuth indicator sits beside the Call field.

### 3.8 Duplicate and partial-call search

Pressing **Space** in the Call field *arms* the call search. From then on it follows what you
type, letter by letter, and answers two different questions at once.

**A call you have already worked** takes over the journal. The list of logged QSOs is replaced
by a list of that station's QSOs — oldest at the top, newest at the bottom, same columns as
the journal plus a **LOG** column saying which log each one came out of and under which
station call. A handful of duplicates sits at the *bottom* of the window rather than the top,
next to the fields you are typing in, the same way the journal keeps the newest QSO there. A row is **red** when the QSO was on the band the radio is on now and **amber**
when only the callsign matched.

The **Mode** cell is the one part of a row that does not follow the row's colour: when the
mode does not match the one being worked it is dimmed instead. So a fully red row — Mode cell
included — is a station worked on this band *in this mode*, and a red row with a dim Mode cell
is the same band in a different mode. `CW` and `CW-R` count as one mode, as do `RTTY` and
`RTTY-R`, and a data mode is compared as what it would actually be logged as.

**A call that is only part of one** opens a small palette above the input row. It lists the
callsigns that *contain* what you typed and are longer, grouped by how much longer: fragment
plus one character at the bottom, plus two above it, and so on — so the closest matches are
nearest your hand. Inside each group the callsigns that *start* with the fragment come first.
The matching part of each callsign is highlighted, red or amber by the same rule as above.
Click one and it goes into Call.

The palette can be dragged by its title bar and resized from its corner; where you leave it is
remembered. Both surfaces have a **✕** that hides them until the next Space.

The two halves have their own **global** switches, with different defaults. The one beside the
input row widens the *duplicate* half to all logs and is off to begin with — the duplicate that
costs you points is in the log you are working. `Alt+G` toggles it without reaching for the
mouse. The one in the palette widens the *partial* half and is on to begin with — a half-heard
callsign is worth asking your whole history about. Both are remembered, and flipping either
re-runs the search at once.

The search stays armed until you log a QSO in RUN, or press **Esc** while nothing is being
transmitted. Clearing the Call field or pressing `Alt+W` does *not* end it: the surfaces simply
have nothing to match, and come back as soon as the next callsign does. While anything is going
out, `Esc` belongs to the transmission and aborts it.

Clicking the **Call** column header opens a search box that filters the journal itself.

### 3.9 Blocked DXCC

Countries listed in SETUP → *Blocked DXCC list* are refused at the point of logging. Enter a
call from a blocked country and the form clears with `⛔ BLOCKED: <country>` for five
seconds — and in RUN mode the CQ macro goes out again immediately, so the run does not
stall. The same list hides those stations across the JS8 page.

A blocked call cannot get into Call from outside either. Clicking it in the RTTY palette or
on the RTTY page, or handing over a DXC spot for it, leaves Call as it was and shows the same
`⛔ BLOCKED: <country>` hint. The TRX and RUN/S&P stay as they were, and nothing is sent.
Only callsign-shaped words, with at least one digit, are checked, so plain RTTY words such as
`RST` or `RYRY` still go through. A word clicked into **Exch** is not checked.

### 3.10 The journal and editing a QSO

The journal shows `Nr · Date · Time · Call · Freq · Mode · Snt · Rcv · Exch · TRX · DXCC`.
It scrolls automatically as QSOs are added; `No QSO logged yet.` is shown while it is empty.

The **DXCC** column, and the country, zones and distance in the CSV, are worked out from the
callsign when the QSO is logged, from AD1C's country file `cty.dat` built into the interface,
and stored with the QSO. Where the stored country is missing, or the callsign now resolves to
a different one — QSOs logged before the country table was rebuilt on 2026-11-15, when
`UY7LM` had no country and `YL2PJ` read as Sri Lanka — the journal and the CSV show the
current country, zones and distance instead. The stored QSO itself is not rewritten, so
nothing changes in GIT LOG SYNC until you edit it. A callsign that operates away from its own
country without saying so (a `W6` living in Hawaii) reads as its prefix's country.

**Click any row to edit it.** The editor lets you change the fields and offers **Save**,
**Cancel** and **Delete**. Saving stores the country, zones and distance as the journal
shows them, worked out again for a changed callsign.

If the database write fails, the form is *not* cleared and the serial number does *not*
advance — the QSO is never silently lost.

### 3.11 Band map

![Band map](img/qrplog.png)

When the DX cluster is connected, a band map appears above the status bar showing the spots
around your current frequency as a small spectrum. Two controls sit on it:

- **50 kHz / 100 kHz / 200 kHz** — the span, behind the `^` button.
- **▼** — fold the band map away.

### 3.12 The DX cluster beside the log

Press **DXC** in QRPLog's tab row and the page splits: the DX cluster on the left, the whole
logbook — tabs, journal, band map, status bar, input row — on the right. Drag the divider
between them to set the cluster's width; it is remembered, and so is whether the split was
open, so a reload brings the layout back. Press **DXC** again to close it.

The cluster pane keeps the **width** you gave it. Resize the browser window and the logbook
takes up the difference — the pane is sized to the spot columns you want to read, and those
do not get wider just because the window did. Only a window too narrow to hold both halves
makes the pane give ground, and it takes its width back as soon as there is room again.

The row of tabs keeps its right-hand side — GPS, signal strength, `⚠ OFFLINE` and the
firmware version — as long as the logbook half is wide enough for it. Drag the divider far
enough to the right and that side gives way in one step at a time: first the firmware
version, then the whole group, so the tab labels are never cut off. Give the logbook its
room back and it all returns.

![DX cluster beside the log](img/qrplog-dxc-split.png)

**Why it is not a window any more.** Clicking a spot's frequency in the pop-up moved the
callsign into *Call* and even put the caret there — but the keyboard stayed in the pop-up,
so the next `Enter` went to the wrong place. In one page that cannot happen: click a
frequency, the radio retunes, the callsign lands in *Call* with the cursor in it, the log
switches to S&P, and you simply keep typing. Left, middle and right click still choose
TRX1, TRX2 and TRX3 exactly as they do in the window.

**Both at once.** The split pane and the external window can run together — open the window
from any other page's **DXC** tab, since only QRPLog's tab toggles the split. They share one
cluster login (there is only ever one), but each keeps its **own** filters, columns, view mode
and zoom, so the pane can show one band in three columns while the window shows everything.
The single exception is the *Mode* filter and the *Mode* column, which are shared: that filter
decides what the shared connection is allowed to keep, so it cannot sensibly differ between
two views of it.
Whichever opened first holds the connection and feeds the other; its `WS` chip reads `WS↗`
on the instance being fed. Close one and the other picks the connection up on its own.
Commands and **Reconnect Telnet** work from either.

On a display narrower than 900 px a side-by-side split is not usable, so **DXC** opens the
window instead — and rotating a tablet back to landscape restores the split.

### 3.13 Radio selection

**TRX1 / TRX2 / TRX3** choose which configured radio the log talks to — frequency, mode,
macros and RIT reset all follow the selection. `Alt+1`, `Alt+2`, `Alt+3` do the same. The
labels are whatever you named the slots in SETUP.

**Frequency and mode from the Call field.** Type a frequency, a mode or both into Call and
press `Enter`: the selected TRX goes there instead of anyone being called, and Call is
emptied for the next station.

| Typed in Call | Means |
|---|---|
| `14025`, `14025.5`, `1840` | kHz — a whole number is always kHz |
| `14.025`, `7.074`, `144.3` | MHz — a decimal point (or comma) with less than 1000 before it |
| `CW` `USB` `LSB` `AM` `FM` `RTTY` `DV` | the mode alone; `FSK` is RTTY |
| `SSB` | LSB below 10 MHz, USB above and on 60 m — from the typed frequency, else the radio's |
| `14025CW`, `CW14025`, `3700SSB` | both — no space between them: Space in Call arms the call search |

A callsign is never taken for one: it has letters after its digits (`OK1HRA`, `CW5ABC`,
`FM5XY`), a mode word has no digit at all. Something of that shape that is no frequency —
`59`, say — only gets a hint under the form and stays in Call; nothing is called or keyed.
The radio's refusal is shown the same way — a mode a TRX reached over TrxNet cannot be set
(it tunes only), and a mode the radio does not have. While the TRX is disconnected, the
manual frequency and mode on the status bar take the values instead, which is what the QSO
is then logged with. 23 cm and up: type kHz (`1296100`), `1296.1` would read as kHz too.

### 3.14 PA — the linear amplifier

![PA panel](img/qrplog-pa-panel.png)

With an **EXPERT 1K-FA** on the network, a **PA** button appears in the bottom bar and opens
a small movable palette over the log. It is fed by TrxNet, so it is the amplifier's own
telemetry on screen, not an estimate: everything the amplifier publishes is here and nothing
else is invented.

The button only exists once the amplifier's NET_ID is set in
[SETUP → TrxNet](#95-trxnet). The title names the amplifier and the radio it follows —
`PA.01/IC-7610`. **Which radio that is, the amplifier's daemon says** (its
`--trxnet-freq-from` setting, published as `/pa-src`), and it need not be the TRX the log is
on: with the amplifier behind TRX2 the palette shows TRX2, its tuning scale draws TRX2 and a
click on the scale retunes TRX2, while you keep logging on TRX1. The second half of the title
is that radio's label from the log settings, drawn grey — or **amber** when the answer is not
settled:

| Title | |
|---|---|
| `PA.01/IC-7610`, grey | the amplifier follows this radio, fixed by `--trxnet-freq-from` |
| `PA.01/IC-7610`, amber | it follows this radio only because it retuned it last — the daemon has no `--trxnet-freq-from`, so the next frequency from another radio takes the amplifier with it |
| `PA.01/OI3.07`, amber | it follows a device that is none of this interface's TRX slots |
| `PA.01/?`, amber | it does not say — its daemon predates `/pa-src` — or follows no radio at all |

The tooltip on the title says which, and what to set. A peer name maps onto a TRX this way:
this interface's own name (`WIF.xx`) is **TRX1**; an `OI3.xx` configured as a TrxNet TRX slot
is that slot; the RTTY page's external FSK keyer, when it is no slot of its own, is **TRX1**
(it sits on TRX1's CI-V bus).

| Reading | |
|---|---|
| **FW** · **SWR** · **REV**, top row | forward **peak** power at the left, SWR in the middle, reflected **peak** power at the right. **On receive the row keeps the last transmission's readings in dark grey** until the next one, when it turns live and coloured again; the held SWR is the last one the amplifier actually reported during that transmission. Before the first transmission since the page was opened there is nothing to hold and the row is blank (it keeps its height, so the panel does not jump when you key). `REV 0 W` while keyed is shown — that is the good news. The middle stays empty while keyed if the amplifier did not answer with an SWR; `∞` means it reports infinite. |
| Two bars | the same forward and reflected peaks, forward growing from the left and reflected from the right, each ending in an arrowhead whose **point** is the reading. Like the numbers, they keep the last transmission's lengths on receive, in the same dark grey. The forward bar's full scale follows the amplifier's actual state — 1200 W in FULL, 600 W in HALF, and the exciter's 100 W in STANDBY — so a full-power HALF transmission does not read as half a job. |
| **ALARM · TX · TUNE** / **CONTEST · BEEP** | every flag TrxNet carries, lit or dark, in two fixed rows: what is happening over the modes it is in. The dark ones stay in place so the rows never move under your eye. |
| Temperature, large, centred beside both lamp rows | the heatsink, coloured by which fan stage it has reached. The steps move with CONTEST mode, because the amplifier's own fan schedule does; the tooltip gives the numbers and the protection threshold. Empty when the amplifier does not report a temperature (a daemon older than 2026-09-08). |
| The status line | three things that are easy to confuse, told apart: `OFFLINE` (the amplifier's daemon is not on the network), `NO DATA` with an age (it is, but nothing is arriving), `NO LINK` (it is there but has no serial link to the amplifier), `OFF`, or `ON` — then the band in the middle, and the amplifier's `REV 1.0` / `REV 2.0` at the right. |
| Band, in the status line | the amplifier's own band, in metres. **It turns red when it disagrees with the radio.** Empty when the amplifier has not reported one. |

An empty value is never a fault on its own: the status line always says what state the
amplifier is in, and while telemetry is merely late (`NO DATA`) the band and temperature keep
their last values, greyed.

#### The tuning-segment scale

Under the two bars is a scale of the amplifier's **tuning segments** with a dot where the
radio is. The tuner keeps one setting per segment, so it has to be tuned in each of them
separately — and the only place worth pressing TUNE is a segment's **centre**, because from
there the stored setting covers the whole of it. Nothing else shows you this: the amplifier's
own display gives a frequency, not which of its 127 divisions of the bands that frequency
falls in.

The scale is deliberately blind — no numbers. What is read off it is *which box am I in and
how far to its edge*. The dot is **the amplifier's radio** (see the title above), not the TRX
the log is on. The filled segment is the one that radio is standing in; hovering any segment
gives its centre.

| | |
|---|---|
| **◀ ▶** | retune **the amplifier's radio** to the nearest segment centre below or above — whichever TRX the log is on. Standing a couple of kHz off a centre, the arrow pointing at it lands *on* it — so one press is usually all it takes before TUNE. At the band's first or last segment the arrow greys out. |
| Clicking a segment | retunes straight to that segment's centre. On 80 m, with 29 segments, this is the difference between one click and twenty-eight. |

Six segments are shown at a time and the scale pages when the dot leaves — it holds still
while you tune about inside a page, so it never crawls under your hand on the VFO. The last
page of a band is pinned to its end, so it never shrinks to one lonely segment.

The arrows go dead **while that radio is transmitting** — or the amplifier reports TX, which
it sees on its PTT line whatever radio is in front of it; retuning out from under a keyed
amplifier is exactly the mistake this panel is here to prevent — and also when there is
nothing to draw. The row stays where it is in all those cases, and the empty scale says why:

| | |
|---|---|
| **`NO PA SOURCE`** | the amplifier does not say which radio it follows, or follows none. Nothing is guessed — in particular the log's own TRX is not drawn in its place, since a click would retune a radio that is not in front of the amplifier. |
| **`UNKNOWN TRX`** | it follows a device that is none of this interface's TRX slots |
| **`NO FREQ`** | the amplifier's radio gives no frequency (not connected) |
| **`NO SEGMENTS`** | it does, but the amplifier has no divisions on that band (60 m, 4 m, 2 m, 70 cm) |

The arrows' tooltips say the same.

> The segments are the ones in the amplifier's **user manual §19**, and they are wider than
> the band: 160 m starts at 1785 kHz and 10 m at 27950 kHz, because the amplifier will tune
> there. The band reading above turns red when the amplifier's band disagrees with its
> radio's frequency — now a real fault, not a sign that you are logging on another TRX.

Four buttons, each showing the state it is in rather than the state it would move to:

| Button | |
|---|---|
| **OFF / ON** | mains power. Switching it **ON** also switches **the amplifier's radio's own antenna tuner off** (CI-V `1C 01 00`) — the amplifier's manual asks for it, and two tuners hunting on one line fight each other. That goes out at once, not after the seven seconds the amplifier takes to come up; if that radio cannot take it (it is on TrxNet, or not connected), or it is not known which radio it is, the line under the buttons says so. |
| **STANDBY / OPERATE** | in line, or bypassed |
| **PWR-L / PWR-H** | half or full power |
| **TUNE** | runs the tuner. **Only in STANDBY** — in OPERATE it is greyed out and the interface refuses it — and **not while the amplifier's radio is keying**: the amplifier locks the whole RF path while TX is asserted. You provide the carrier yourself. |
| **TUNE+** | shown instead of TUNE when the whole tune can be done from here — see below. |

#### TUNE+

When an **OI3 keyer on the radio the amplifier follows** is on the network and says it can,
TUNE becomes **TUNE+** and one click does the whole job the amplifier's manual describes. The
keyer is the OI3 the amplifier itself follows (its daemon's `--trxnet-freq-from OI3.xx`) —
no other setting needed. Only when the amplifier follows this interface itself does the RTTY
page's **external FSK keyer** (FSK output → TrxNet) stand in, and then only if it keys that
same radio:

1. the radio's own tuner goes off;
2. the keyer switches its radio to CW at its low tune power (20 % by default), raises PTT and
   keys a steady carrier;
3. only then the amplifier's TUNE key — carrier first, as the manual asks;
4. the button reads **CARRIER**, then **TUNING** while the amplifier's TUNE flag is lit;
5. when the flag goes out the carrier drops and the keyer puts the radio back to the mode,
   filter and power it had. The line under the buttons says `Tuned — SWR 1.3`.

It tunes **where the radio stands** — to tune a segment's centre, click it on the scale
first. Like TUNE it is offered **only in STANDBY**, and switching the amplifier to OPERATE
while it runs (from here or the front panel) ends the run.

While it runs the button is yellow and is the **STOP** key — never greyed out, not even
while the radio transmits (it is supposed to) or the amplifier drops off the network. Stop,
the ON or OPERATE button, an ALARM, the amplifier going silent for 3 s, the keyer's interlock,
or a step that does not happen in time (no carrier in 4 s, no TUNE flag in 3 s, tuning longer
than 20 s) all end it the same way: carrier off, radio restored, and the reason on the line
under the buttons. The run belongs to the interface, not to the page — closing QRPLog does
not leave the carrier up — and the keyer itself drops the carrier if the interface goes quiet
for 2.5 s.

Without such a keyer the button stays **TUNE**; its tooltip says why when there is a keyer
that is absent or whose firmware predates this — or that keys a different radio than the one
the amplifier follows (the FSK keyer's radio is TRX1, or the TRX slot configured with its
NET_ID), or when it is not known which radio the amplifier follows. A carrier from a radio
that is not in front of the amplifier would leave it tuning on nothing. A run also ends if the
amplifier moves to another radio while it is going.

The bare **TUNE** only presses the amplifier's key — the carrier is yours. Pressed with no
drive, the amplifier does not start, and the line under the buttons says so and asks for a
carrier first.

> **A command is not a confirmation.** The amplifier's daemon accepts commands only if it was
> started to, and silently drops them if this device is not on its allow list — neither
> refusal comes back. So every button waits to see the amplifier's *own* flags move, reads
> `…` while it waits, and **says so when they do not**. A button that was not confirmed is
> released immediately: if the amplifier is not listening, pressing again is exactly what to
> try next.

The panel never takes the keyboard. Every button cancels its own mousedown, so the click
happens but the caret stays in *Call* or *Exch* — that one rule is what makes it usable
during a run at all. Where you put it is remembered, and it stays put across a reload.

Stale telemetry greys the panel but does **not** disable the buttons. "No reading right now"
is not a reason to refuse to switch an amplifier off.

### 3.14b TS480 — the TS-480's own display

A Kenwood **TS-480** behind [`local-trx`](#16-local-trx--any-radio-on-a-pc) can have its
detachable control panel replaced by software. `local-trx` then talks to the radio over the
**panel cable**, exactly as the real head does, and the radio's display, keys, knobs and
power switch work from the browser. It is not CAT: the radio sends the panel its LCD segments,
so what you see is what the real display would show, menus included.

**What it needs.**

- CAT through hamlib with the rig model **Kenwood TS-480** (local-trx setup, step 2). Only
  then does the setup page show **TS-480 software panel**.
- A **USB-UART of its own** on the RJ12 panel cable, separate from the CAT adapter. It must be
  **5 V TTL, never RS-232**: RJ12 pin 3 to GND, pin 4 (radio → panel) to the adapter's RX,
  pin 5 (panel → radio) to its TX. Pin 6 carries the speaker audio and pin 2 +8 V — leave
  pin 2 unconnected. On a Raspberry Pi the guided installer can name this adapter
  `/dev/ttyUSB.panel` ([§ 1.7](#17-a-raspberry-pi-station)).
- The **physical panel unplugged** — only one panel may drive the radio.

Tick **TS-480 software panel**, pick the panel cable's port, switch to **Run**.

**The radio follows local-trx.** The TS-480 switches itself off about 4 s after its panel
stops answering — so stopping `local-trx` switches the radio off. After a restart (Save in the
setup page, an update, a reboot) `local-trx` puts the radio back the way it was: if it was on,
it is switched on again; if you switched it off with ⏻, it stays off. A quick restart from Save
is usually short enough that the radio does not go off at all.

**In QRPLog** a **TS480** button appears in the bottom bar, next to PA, while `local-trx`
answers and its panel cable is open — also with the radio off, so it can be switched on. It
opens a palette with **only the radio's display** — no knobs or keys, but the mouse wheel tunes
over its frequency digits:

| In the palette | |
|---|---|
| drag the title bar | moves it; where you leave it is remembered, measured from the bottom of the window like the RTTY palette |
| the striped grip in the bottom-right corner | drag it to make the palette bigger or smaller — the display scales with it, the top-left corner stays put; the caret stays in Call |
| **mouse wheel** over a frequency digit | tunes the radio by that digit, **100 kHz down to 10 Hz**; wheel up = higher, carries over into the next digit. A bar under the digit shows which one the wheel moves. The two MHz digits do nothing (band keys, or a frequency typed into Call). Not in the menu, on a memory channel or while transmitting |
| **⏻** after the title | switches the radio on or off; green while it is on |
| **AF** | plays the radio's receive audio in this browser (see below) |
| **PTT** | transmits this browser's microphone (see below) |
| the button at the right end | **expand**: the palette closes and the full front panel opens in its own window |

The full panel — the photo-accurate TS-480 front with every key (hold one for a second for its
long-press function), the tuning dial, MULTI, RIT/XIT, AF/SQL and IF SHIFT knobs, plus direct
frequency entry and a VFO step choice — has the same header. Its right-hand button is
**collapse**: it closes the window and brings the palette back in QRPLog. The full panel can
also be opened directly at `http://<local-trx PC>:8765/ts480/`, and the setup page links to it.

The palette's buttons never take the keyboard; the caret stays in *Call*.

**How the wheel gets to the radio.** The display shows the new frequency at the first notch.
`local-trx` sets it over **CAT** (hamlib, the same TS-480) — at once, no beeps. While CAT does
not answer it types the frequency on the panel's keypad instead (ENT, digits, ENT, as the full
panel's direct entry): only after the wheel has rested for 0.3 s, one entry for the whole turn,
about 1.5 s with a beep per key if the radio's beep is on.

**On the DATA pages** (JS8Call-ICOM, RTTY-ICOM, JTTY, WSPR, Mercury) a **TS480** pill sits at
the right end of the row of modes, under the same condition: local-trx answers and its panel
cable is open. Its dot is green while the radio is on, grey while it is off, red when the panel
cable is silent. A click drops a small palette:

| In the DATA palette | |
|---|---|
| **⏻ ON / OFF** | switches the radio on or off over the panel cable — CAT cannot switch a TS-480 on |
| the readout beside it | frequency and mode from the radio's own display |
| the frequency field | `Enter` or **SET** tunes: `14074` is kHz, `14.074` MHz (the rule of QRPlog's Call), 30 kHz – 60 MHz |
| **LSB USB CW FSK FM AM** | sets the mode; the current one is lit (CW-R and FSK-R light CW and FSK) |
| **expand** (right end of the first row) | closes the palette and opens the full panel in its own window, as expand does in QRPlog; the window's collapse closes it and drops the palette again. Already open: brought to the front |

Frequency and mode go through WIFILT's own CAT path to the LAN slot, the one the pages' own
frequency menus use; nothing is changed while the radio is transmitting. A click elsewhere or
`Esc` closes it. There is no display and no AF here — the DATA pages have their own waterfall
and audio; the full panel window has both.

**AF — the radio's audio in the browser.** Shown when `local-trx` has a capture device (setup,
step 1). Click it and the receive audio from that sound card plays in this browser; click again
to stop. Browsers start sound only after a click, so after expand or collapse the AF button
**pulses** in the new place until you click it once more.

**PTT — transmitting your microphone.** Offered only while AF is on, the radio is on and in
**SSB, AM or FM**, and `local-trx` has a playback device. The audio goes into the radio the way
WIFILT's own transmit audio does — through the sound card and `local-trx`'s PTT (step 3). It
is a toggle: click to transmit, click again to stop; the receive audio is muted meanwhile so
the speaker cannot feed the microphone. Use headphones anyway.

Browsers hand a page the microphone only on a **secure origin** — https, or a browser on the
same PC (`localhost`). On any other machine PTT is greyed out and its tooltip says why; a
Chrome launched with `--unsafely-treat-insecure-origin-as-secure=http://<address>` lifts that
for one address.

PTT drops by itself — and the palette says why — when:

- no microphone audio has arrived for **1 s** (the page was closed, hung or lost the network);
- it has been held for **3 minutes**;
- the radio leaves SSB, AM or FM, is switched off, or its panel cable goes silent.

Only one transmitter owner at a time: while WIFILT itself transmits (JS8, WSPR, RTTY, CW…)
PTT is refused, while a browser transmits WIFILT's own transmissions are refused, and a second
browser cannot take over a first one's PTT.

### 3.15 Export and backup

Per-log **CSV**, **ADIF** and **CBR** (Cabrillo) exports are in the log manager.

Each QSO stores the exchange it sent, without the report (`exchangeSent`, plus `serialSent`
when the exchange has a number). ADIF writes it as `STX_STRING`, and `STX` holds the number
only when there is one. The received exchange goes to `SRX_STRING`, and to `SRX` too when it
is just a number (after any report typed in with it).

The **Cabrillo** file is version 3.0 without a byte-order mark, one `QSO:` line per contact:
frequency in kHz (from 50 MHz on the band, `50`, `144`…), mode `CW`/`PH`/`FM`/`RY`/`DG`, date,
time, your call, report and exchange sent, their call, report and exchange received. The
report columns are left out when the log does not send RST. The received exchange is split
on spaces and dashes, so `599-001` and `599 001` give the same columns. The header carries
`CONTEST:` made from the log's name, your call, the locator, the band and mode categories
from the QSOs, and the defaults `SINGLE-OP`, `NON-ASSISTED`, `LOW`, `ONE`. **Check the
`CONTEST:` name and the categories in a text editor before uploading**: every contest robot
has its own names for them. The whole database as a JSON
file — export and restore — and device-to-device sync are on the [LOGSYNC](#10-logsync)
page. The button at the bottom right of QRPLog is **GIT LOG SYNC**; it replaced the old
**BACKUP** button.

#### GIT LOG SYNC

GIT LOG SYNC keeps the whole log as one file, `QSO-database.json`, in a GitHub repository.
Every browser and every station that syncs to the same repository writes into the same
file, so the log outlives the browser and each device ends up with what all the others
logged.

The button has two halves:

- **GIT LOG SYNC** syncs, in both directions, with one click. It downloads the file, merges
  it with this browser's log, writes whatever is new into this browser, and pushes the
  result back. The button fills from the left while it runs, and the line above the input
  row reports the result, e.g. `Git sync: +14 in, 3 out, a1b2c3d`. A count in brackets,
  `GIT LOG SYNC (12)`, is the number of changes in this browser that are not in git yet.
  While there are any, the button is coloured and closing the page asks first.

  The other direction is checked too: when QRPLog loads, and when you come back to the
  tab after at least 5 minutes away, it asks GitHub whether another device has synced since
  this browser last did. If so, the button shows `↓2` in amber (e.g.
  `GIT LOG SYNC (12) ↓2`), the line above the input row says once
  `Git has 2 new commits from hra2 — click GIT LOG SYNC`, and hovering the button lists
  them. This only looks: nothing is downloaded or written until you click. Only commits
  that change the log file count, so an update of the web viewer or the README does not.
  `↓?` means this browser has no sync point in this repository yet (it last synced before
  this check existed, or never synced to this repository): one sync makes the count exact.
  Without internet the check stays quiet; a token GitHub refuses turns the button red, as
  a failed sync does.
- **⚙** opens a small movable palette with the settings, the last sync and a link to this
  guide. Like the PA palette, its buttons never take the cursor out of *Call*. `Esc` closes
  it, unless something is being transmitted: then `Esc` aborts the transmission, as it does
  everywhere on this page.

The palette also opens by itself whenever the sync needs you:

- **Not set up yet.** Until it is, the old behaviour stays: a JSON backup downloads by
  itself 30 minutes after the last QSO, and the palette has a **DOWNLOAD JSON NOW** button.
- **A log was deleted on another device.** A sync never deletes a log you can see without
  asking. The palette lists the log and its QSO count, with **DELETE & SYNC** and
  **CANCEL**. Choose delete and a JSON backup of this browser downloads first. Cancel writes
  and pushes nothing, and the next sync asks again.
- **Something went wrong.** The button turns red and the palette says what happened: a
  wrong or expired token, a mistyped repository, or no internet. If the sync fails before
  writing, nothing in this browser has changed.

**How the merge decides:**

- A QSO is identified the same way LOGSYNC identifies it, so a QSO that travelled through
  both LOGSYNC and git is still one QSO.
- When the same QSO differs between this browser and git, **the newer change wins**. An
  edit, or a deletion in the QSO editor, made on one device reaches the others on their next
  sync. A tie keeps this browser's version.
- **Deleting a whole log** leaves a note in the file, so the log is deleted everywhere
  instead of coming back from the file. A log created again later under the same name is
  not affected.
- Which log is *active* is this browser's own choice and is never synced. The next QSO
  number is the higher of the two, so it never goes backwards.

**Setting it up:**

1. On GitHub, create a repository for the log. Tick *Add a README* so that the repository
   is not empty. The log viewer below needs a **public** repository; the sync itself works
   with a private one too. A public repository makes the whole log public: every call, time,
   frequency and report.
2. Create a token under *Settings → Developer settings → Personal access tokens →
   Fine-grained tokens*. Under *Repository access*, choose *Only select repositories* and
   pick the log repository. Under *Permissions → Contents*, choose *Read and write*. Give it
   an expiry date.
3. In QRPLog, open **⚙** and fill in *Repository* (`owner/name`, or paste its GitHub
   address), and the *Token*. *Branch* (`main`) and *File* (`QSO-database.json`) can stay as
   they are. Press **SAVE**, then **SYNC NOW**.

The settings are stored on the interface, not in the browser, so every browser that opens
this interface syncs to the same repository without being set up again. The token is never
shown back after saving; **remove** deletes it. Anyone on your network can read the token
back from the interface, which is why it should be limited to this one repository and
nothing else. *Download config* ([section 9.10](#910-save-download-and-upload-the-configuration))
includes the repository and the token, so after restoring a backup the sync works without
setting it up again. Anyone holding that file can write to the repository until you revoke
the token on GitHub.

The browser needs an internet connection to sync. The interface itself does not.

The file in git is the same JSON as a LOGSYNC backup, with one record per line, so each new
QSO is a one-line change in the repository's history. To restore an older state, download
that version of the file from GitHub's history and import it on LOGSYNC → *Backup /
Restore*.

#### The web log viewer

The same repository can show the log on a web page that anyone with the link can open. The
page needs no interface and no token. It is read-only.

1. Download
   [`log-viewer/index.html`](https://github.com/ok1hra/wifilt/blob/main/log-viewer/index.html)
   from the WIFILT repository, and upload it to the root of your log repository next to
   `QSO-database.json`, with *Add file → Upload files*. From a terminal:
   `curl -o index.html https://raw.githubusercontent.com/ok1hra/wifilt/main/log-viewer/index.html`.
2. In the log repository, open *Settings → Pages*. Under *Build and deployment*, choose
   *Deploy from a branch*, then `main` and `/ (root)`, and save.
3. After a minute or two the log is at `https://<owner>.github.io/<repository>/`. The
   palette's **Open log viewer** link goes there.

Every sync publishes again. GitHub needs a minute or two, plus up to about ten minutes of
its own caching, before the page shows a new QSO. To update the viewer itself, upload a
newer `index.html` the same way. The build number is at the bottom of the page.

What the page offers:

- **A filter under every column**, all of them applied together. Plain text finds the text
  anywhere in the cell, ignoring case: `OK1` in *Call*, or part of a contest name in *Log*.
  `=text` must match the whole cell, so `=20m` finds 20 m but not 2 m or 12 m. The number
  columns (*Nr*, *kHz*, *CQ*, *ITU*, *QRB km*, *Az°*) also take `>5000`, `<10` and
  `14000-14100`. In *Mode*, `=SSB` includes USB and LSB, and `=CW` includes CW-R.
- **Statistics in the header, computed from the rows shown**: QSOs, stations, DXCC entities,
  logs, the period covered, the longest distance (ODX), QSOs per continent, and a band ×
  mode table. Click a continent, or a number in the table, to filter by it.
- **Countries for old QSOs.** QSOs imported from old ADIF logs carry no DXCC data, and QSOs
  logged before the country table was rebuilt on 2026-11-15 may carry a wrong one. The page
  looks the country up from the call whenever the stored one is missing or differs, as QRPLog
  does. It works out distance and bearing only where the log has its own locator set.
- **The address keeps the view.** The filters, the sort order and *show deleted* are in the
  address, so a link or a bookmark opens exactly that selection. **Columns ▾** hides
  columns; that choice stays in your browser.
- **Column widths.** Drag the right edge of a column header to make the column wider or
  narrower. Double-click the edge to fit the column to its longest value. The widths stay in
  your browser. **Columns ▾ → Reset column widths** restores them.
- **Choose a log.** The **▾** next to the *Log* filter lists the logs that the text in the
  filter matches, newest first, with the station call, the first date and the number of
  QSOs. So `arrl` shows how many ARRL logs there are. Click a log to show only that log.
  The counts follow the other filters.
- **ADIF** and **CSV** download the rows shown. The ADIF is written by the same code as
  QRPLog's own export, with each QSO's own station call and locator.
- **A map of the rows shown**, to the right of the statistics. It zooms to the QSOs, so a
  VHF contest shows its part of Europe and not the whole world.
  - **Red dots are the transmitter sites**, labelled with the callsign. Each locator a log
    was made from is a dot of its own. A log without a locator is drawn in the middle of
    its own call's country, as a dashed dot marked `≈`. Enter a locator in **QTH** above
    the map to place such logs exactly. The QTH locator applies to every log that has no
    locator of its own.
  - **A QSO is placed by the locator it received.** Without one, a US or Canadian station
    goes to the state or province in its exchange (ARRL DX: `PA`, `4 ON`). Otherwise it goes
    to the middle of its DXCC country. QSOs at one place are one point. The line to a state
    or a country shows how many QSOs it stands for.
  - **Map** draws OpenStreetMap tiles. **Azimuthal** is the azimuthal equidistant
    projection around a transmitter site, with distance rings. Pick the centre when there
    are several sites. The mouse wheel zooms.
  - **Dots / Calls** switches between points and callsigns. **lines** turns the lines on
    and off.
  - **grey line** shades the night side of the Earth, live by default. The slider moves the
    time across the period of the rows shown. Click a row of the log to mark its point and
    set the grey line to the time of that QSO.
  - Click a point to see its QSOs. The button in the popup filters the log to that locator
    or country.
  - **in view ADIF / CSV** downloads the QSOs whose points are on the map right now, after
    any panning and zooming. QSOs with no place on the map are not included.
  - The map draws country borders over the tiles.

  The map settings are kept in the address along with the filters. **▾** folds the map away;
  phones start with it folded. The map loads Leaflet, d3 and the world outlines from public
  CDNs and its tiles from openstreetmap.org. Without the internet the map is missing, but the
  log and the statistics still work.

### 3.16 Statistics

`Alt+S` opens a small palette with the score so far in the active log; `Alt+S` again, or its
**✕**, closes it. Opening it leaves the cursor in Call or EXCH, and `Esc` does not close it — `Esc`
stays the transmission abort. It can be dragged by its title bar; where you leave it, and
whether it was open, are remembered, so it is back after a reload.

The top row names the bands the log has QSOs on, in frequency order, with **Σ** on the
right; a **?** column appears only for QSOs with no usable frequency. Below it the QSO count
per band. **Duplicates are not counted**: one QSO per callsign, band and mode, the first one
logged. CW-R counts as CW, RTTY-R as RTTY, USB and LSB as SSB. A log in one mode has one
**QSO** row; a log in several has a row per mode and a **QSO** total under them.

The drop-down below picks the multipliers. States and zones are read from the EXCH field —
each QSO gives at most one, the **last** matching word of its exchange. Prefixes are read
from the callsign:

| Choice | A multiplier is | Counted from |
|---|---|---|
| US/VE states | a word of 2–3 letters (`MA`, `ON`, `ENY`) | only stations the DXCC table puts in the USA, Alaska, Hawaii or Canada |
| Zones | a number of 1–2 digits; `2` and `02` are the same zone, `0` is none | every QSO |
| Prefixes (WPX) | the callsign's CQ WPX prefix (see below) | every QSO, **once per log** |

The **MULT** row gives the distinct multipliers on each band, and its **Σ** is those added
up — what a contest that counts multipliers per band scores. Under it, every distinct
multiplier in the whole log, separated by spaces; a long list scrolls. There is no list of
valid states behind it, so a mistyped exchange shows up in that list as it is. The choice is
remembered per log: an ARRL DX log keeps states, a CQ WW log keeps zones, a WPX log keeps
prefixes. The palette counts again after every QSO logged, edited or deleted, and when the
tab comes back to the front.

**Prefixes** follow the CQ WPX rules, so they count **once for the whole log**, whatever the
band: each prefix sits in the **MULT** row under the band it was first worked on, and the
**Σ** is the number of different prefixes. The prefix is the callsign up to its last digit —
`OK1HRA` → `OK1`, `WB8BJQ` → `WB8`, `9A2AA` → `9A2`, `HG19ABC` → `HG19`. A callsign without a
digit gets a `0` after its first two letters (`RAEM` → `RA0`). A portable prefix replaces the
call's own, with the same `0` if it has no digit: `PA/N8BJQ` → `PA0`, `N8BJQ/KH9` → `KH9`. A
digit after the call moves it to that call area: `W1AW/4` → `W4`. `/P`, `/M`, `/MM`, `/AM`,
`/QRP` and other single letters after the call change nothing.

### 3.17 Keyboard shortcuts

![Keyboard shortcuts](img/qrplog-keyboard-shortcuts.png)

The **?** button opens this list.

| Key | Action |
|---|---|
| `Alt+1` / `Alt+2` / `Alt+3` | select TRX1 / TRX2 / TRX3 |
| `Alt+U` | toggle RUN / S&P |
| `Alt+W` | clear the form |
| `Alt+G` | toggle the **global** switch on the input row |
| `Alt+K` | type a message and send it — CW, or RTTY on a new line ([section 3.4](#34-working-a-station)) |
| `Alt+S` | open / close the statistics palette — QSOs, and states, zones or WPX prefixes ([section 3.16](#316-statistics)) |
| `Alt+V` | Linux PC / Raspberry Pi: open / close the **VOACAP palette** for the call in Call ([section 4.7](#47-voacap--propagation-from-a-spots-country)) |
| `Alt+T` | S&P, RTTY palette open: **AUTOTUNE** — move the dial so the received signal sits on the markers ([section 3.6](#36-the-rtty-palette)) |
| `Alt+Enter` | log the QSO without sending a macro |
| `Alt++` / `Alt+-` | text size of the logged QSOs below — the numpad `+` / `-` work too |
| `Esc` (dialog open) | close the dialog |
| `Esc` (message palette open) | discard the message and close the palette — and abort a transmission in progress |
| `Esc` (no dialog, transmitting) | **abort the transmission immediately** — CW, RTTY or an audio send from the RTTY palette |
| `Esc` (no dialog, not transmitting) | end the call search |
| `Home` | jump to Call, cursor at the end — not from another text field or a dialog ([section 3.4](#34-working-a-station)) |
| `End` | jump to EXCH, the same way |
| `Enter` on a frequency/mode in Call | tune the selected TRX — `14025`, `14.025`, `CW`, `14025CW` ([section 3.13](#313-radio-selection)) |
| `Space` in Call | arm the call search — duplicates and partial calls, both tracking as you type |
| `Enter` in Snt / Rcv | as if pressed in Call, or in EXCH once a callsign is entered — **it transmits**; `Tab` leaves without keying |

`Alt++` and `Alt+-` scale the logged QSOs the way the DX cluster's own **+** / **−**
buttons scale its spot table: in tenths, from 0.6× to 2.5×, columns and header
included, so nothing is clipped. Past the window's width the log pans sideways and
the column titles pan with it. The size is kept in this browser and is back after a
reload; it is per browser, not per log, and it changes nothing that is stored or
exported. On a layout where `+` sits on the `1` key — the Czech one, for instance —
`Alt+1` stays TRX1, and the numpad is the way to resize.

---

## 4. DXC — DX cluster

*Page by page, with numbered screenshots: [manual/en/dxc.md](manual/en/dxc.md) · [česky](manual/cs/dxc.md)*

**`/dxc.html`** — from every page except QRPLog this opens in its own 600×750 window, so it
can sit beside the log. In QRPLog the **DXC** tab instead splits the page and puts the
cluster in its left half, which is where a clicked spot can hand over the keyboard as well
as the callsign — see [section 3.12](#312-the-dx-cluster-beside-the-log). Everything below
describes both; they are the same page.

![DX cluster](img/dxc.png)

### 4.1 Connecting

The cluster host and port are set in SETUP → *DX Cluster*; the client logs in with your
callsign from *Identity*. Four status chips sit in the toolbar:

| Chip | Meaning |
|---|---|
| **WS** | the WebSocket between this page and the interface. `WS↗` means another DXC instance is holding it and relaying to this one — see below |
| **Telnet** | the interface's connection to the cluster server |
| **MAP** | the spot feed to a rotator's map — [section 4.6](#46-feeding-the-spots-to-a-rotators-map). Grey when no rotator is configured, or when another DXC instance is the one feeding it; green while this instance is feeding. |
| **count** | `visible/total` spots — how many rows the filters are letting through |

**Reconnect Telnet** forces a fresh login to the cluster.

**Two instances, one login.** The interface accepts exactly one cluster connection, so when
the QRPLog split pane and the external window are both open, the one that opened first holds
it and passes everything it receives to the other; the second shows `WS↗`. Commands,
**Reconnect Telnet** and the spot table all work from either, and each instance keeps its
**own** filters, columns, view mode and zoom — except the *Mode* filter and the *Mode*
column, which are shared, because that filter discards spots for both. Close the one holding the connection and the
other picks it up by itself, with the spots so far handed over. This replaces the old rule
that only one DXC window could be open at a time.

### 4.2 The spot table

| Column | Contents |
|---|---|
| **UTC** | spot time |
| **kHz** | frequency — a link, see below |
| **DX** | the spotted callsign — a link to a Google search. On a Linux PC or Raspberry Pi a small wheel icon follows it: VOACAP, [section 4.7](#47-voacap--propagation-from-a-spots-country) |
| **km** | distance from your locator, with an arrow rotated to the bearing |
| **Spotter** | who posted it — with repeat suppression on, whichever skimmer heard it *best* |
| **Type** | `CQ`, `DE`, or blank |
| **Mode** | `CW`, `RTTY`, `FT8`, `PSK63`… — taken from the spot itself, blank when the cluster did not say. A data mode's cell is tinted in its colour, IonoSpotter's palette (RTTY orange, FT8 violet, FT4 green, JS8 gold, WSPR red, JTTY teal, OHF yellow-green; PSK pink, JT65/JT9 blue); CW, BEACON and blank stay plain, and a worked (gray) row loses the tint |
| **dB** | signal report, drawn as a small bar — with repeat suppression on, the best report received |
| **×** | how many spots this one row stands for; blank when it stands for a single spot. Its header is the repeat-suppression button |
| **WPM** | keying speed — words per minute for CW, bauds for RTTY; the *Mode* column says which |
| **Info** | the spot comment |
| **Raw** | the unparsed cluster line |

Distance and dB are colour-toned relative to the spread of what is currently visible, so the
best DX and the strongest signals stand out without reading numbers.

### 4.3 Filters

Seven column headers are buttons that open a filter menu. A filter that is doing something
marks its button, and every setting is remembered in the browser.

**Two of them are not like the others.** Every filter here except *Mode* and *×* hides rows
that are already in the list. Those two act on arrival instead, so what they reject never
occupies one of the 500 slots the spot list holds. Both are **not retroactive** — changing
them never removes what is already listed and never brings back what was not kept — and both
are **shared** between the split pane and the external window, together with their own
columns' show/hide. That is the one thing here that is not per-instance, and it is deliberate:
those two decide what the single shared cluster connection is allowed to become, so they
cannot sensibly differ between two views of it. For both, **hiding the column switches the
filter off**, so neither can ever act without the button that causes it being on screen.

*Mode* **discards** non-matching spots outright: filtered to RTTY, the list holds 500 RTTY
spots instead of the five that would fit between the CW. Its button's tooltip says how many
it has discarded since **Clear**, and unticking every mode resets it to letting everything
through.

*×* is **repeat suppression**, and it is what makes a Reverse Beacon feed readable at all.
That feed is a list of *receptions*, not of stations: one CQ heard by thirty skimmers arrives
as thirty lines, and in one ordinary minute a single station can fill twenty-six of them. A
spot that matches a row already in the list — same callsign, same mode, frequency within
`0.2 kHz`, or `1.5 kHz` on RTTY where the skimmers scatter far more — does not add a row. It
**refreshes** the one that is there: the *UTC* becomes the last time it was heard, *×* counts
up, and *dB*, *kHz*, *Spotter* and *WPM* take the values of the best report so far. So the
list reads as one line per active station, whose time tells you whether it is still there.
The window in the menu is therefore not "how long to hide repeats" but **how long a silence
before this counts as a new appearance**; while a station keeps being heard, its row simply
stays. Beyond 30 minutes the setting has no further effect, because a silent row is removed
by the list's own age limit first.

| Filter | Controls |
|---|---|
| **kHz** | per-band checkboxes plus **All on** / **All off**. In the QRPlog split pane only, **BAND by TRX** below them shows just the band of the TRX QRPlog is working — it follows a retune and **Alt+1/2/3** within a second, and while the TRX is disconnected it follows the manual frequency field. While it is on, the column header reads the band (`20m`) instead of `kHz`, the checkboxes are locked, and spots outside every band plan range are hidden too. When the TRX frequency is not known (just after switching TRX, or the TRX dropped), it keeps the last band and shows it grey with a `?` (`20m?`). Switching it off brings back your hand-picked bands unchanged. The external DXC window has no such switch: it cannot tell which QRPlog to follow |
| **DX** | free text, or a JavaScript regular expression when **Regex** is ticked (case-insensitive); **Clear** resets it. **Careful:** ticking Regex on an *empty* field pre-loads a ready-made expression rather than matching everything, and the filter persists in this browser until you clear it. The header button marks itself as filtering, but you have to open the menu to see what the expression actually is — so check it before deciding a band is dead. |
| **km** | a minimum and maximum distance, `0 – 20 000 km`, with a reset |
| **Type** | `CQ`, `DE`, `EMPTY` checkboxes |
| **Mode** | `CW`, `RTTY`, `PSK`, `FT8`, `FT4`, `JS8`, `WSPR`, `JTTY`, `OHF`, `JT65`, `JT9`, `BEACON` and *other / unknown* checkboxes. Discards on arrival — see above. *Other / unknown* covers every spot whose mode the cluster did not state, which on a human cluster is most of them, so leave it ticked unless you mean to throw those away |
| **×** | **Suppress repeated spots** (on by default), the silence in minutes before a repeat counts as a new appearance (`1 – 60`, default `10`), and **Also merge busted callsigns**. That last one is **off** by default and should stay off unless the manglings bother you: skimmers mis-copy callsigns, so one station can appear as `VE3IDS`, `VE3ID` and `VE3INS` at once, and merging anything one character away from an established row cleans that up — but `EC5W` and `EC5K` are also one character apart and both are real, so on a shared frequency it can absorb a genuinely different station |
| **dB** | a minimum and maximum, `−30 – 100 dB`, with a reset |

Note that **Dupe** below and the **×** column are unrelated: *Dupe* is about stations *you*
have already worked, *×* is about the same reception arriving many times.

Separately, the **Dupe** selector cross-references the spots against your *active* log by
call and band:

| Setting | Effect |
|---|---|
| `Dupe: off` | ignore the log |
| `Show gray` | grey out stations already worked on that band |
| `Hidden` | remove them from the list entirely |

### 4.4 Working a spot

- **Click the DX callsign** → a Google search for that station opens in a new tab.
- **Click the kHz** → **TRX1** is tuned to the spot.
- **Middle-click the kHz** → **TRX2** is tuned.
- **Right-click the kHz** → **TRX3** is tuned.

TRX2 and TRX3 only respond if those slots are configured.

The callsign is handed to QRPLog at the same time: it lands in *Call* and the log switches to
S&P. In the split pane the cursor lands there too, so the next thing you type goes into the
log — from a separate window the callsign arrives but the keyboard stays behind, which is
why the pane exists.

Visible spots are also published to the QRPLog band map. While the split pane is open the
band map follows the **pane's** filters, since that is the list sitting next to it.

### 4.5 Views, columns and the toolbar

| Control | Purpose |
|---|---|
| **view selector** | `Table` — the parsed spot table · `Raw` — the unmodified cluster stream, including spots the *Mode* filter discarded and lines that are not spots at all; after a page reload it is rebuilt from the listed spots and no longer shows either · `Histogram` — spot activity per band |
| **Columns** | show and hide individual columns |
| **Clear** | empty the table, the raw log and the histogram |
| **Stop scroll** | freeze automatic scrolling so a row stays put while you read it |
| **+** / **−** | text zoom |
| **command box** | type any cluster command; **Enter** sends it with CR/LF |
| **▲** / **▼** (far right) | show the rest of the toolbar, or put it away again |

The toolbar holds fourteen controls and needs about 1360 px to stand on one line, so in the
split pane it used to wrap into three to six of them — and between 720 and 800 px of pane
width, which is where the default split lands a 1920 px screen, it grew to 175 px. It
therefore starts **collapsed**: one row with the connection badges, the spot counter and the
command box, and the arrow at the far right brings back everything else. Each window
remembers its own choice, so the pane inside QRPLog and a separate DX cluster window can
differ. While the toolbar is collapsed the spot counter turns amber whenever automatic
scrolling is stopped — **Stop scroll** is one of the controls that are put away, and a
frozen list with no visible reason is easy to mistake for a dead cluster.

You do not need **Stop scroll** just to hit a row on a busy feed. While the mouse is on a
clickable field — a frequency or a callsign — and has moved (or the wheel turned) there in
the last 4 seconds, that row stays exactly where it is: new spots still arrive, below the
visible part, and rows dropped at the top no longer shift it. The rest of the table does not
hold anything, so resting the mouse on the Info or Spotter column leaves the list moving.
Moving off a link keeps the row for a moment (0.4 s), enough to slide to the link in the
next row; after that, or after 4 seconds without movement, or as soon as the mouse leaves
the table, the list jumps back to the newest spot and follows it again.

The command box is a full telnet prompt — `sh/dx`, `set/filter`, `dx 14025 DL1XYZ` and
anything else your cluster understands.

---

### 4.6 Feeding the spots to a rotator's map

An **IP-rotator** on the same network can show these DX spots on its own map. Give SETUP →
*DX Cluster* the rotator's address in **Rotator map host** ([section 9.4](#94-dx-cluster))
and the DXC page posts a snapshot of the spots to it every **5 seconds**. Leave the field
empty and nothing is sent.

What goes is **what you can see**: the rows the filters are currently letting through, newest
first, up to 120 of them — so a band filter or a distance filter on this page shapes the
rotator's map too. Each spot carries the callsign, the frequency, the type and the time.

Only the instance holding the cluster connection feeds the map, so the split pane and the
external window never send two copies. The **MAP** chip says which case you are in, and its
tooltip names the rotator it is feeding.

> It is deliberately send-and-forget. Nothing comes back, and nothing on this page depends on
> the rotator being there — a rotator that is switched off, or one whose firmware is older
> than this feature, simply does not receive anything. The chip reports that this page is
> *sending*, not that anything is listening.

**Why it is not the other way round.** The rotator's map used to open its own connection to
the interface, which accepts exactly one — so the map and this page evicted each other, and
every eviction also dropped the cluster login. Pushing the spots into the rotator instead
leaves that single slot for your own windows.

### 4.7 VOACAP — propagation from a spot's country

**Linux PC and Raspberry Pi only.** The wheel icon after a spot's callsign opens a floating
palette with the propagation prediction from that callsign's DXCC country to your locator,
the way VOACAP Online's DX Charts show it: the **24 UTC hours round the wheel**, the **bands as
rings** from 160 m in the middle to 10 m outside, each cell coloured by the **reliability** —
the share of the month's days a signal from there reaches you with the SNR the mode needs
(blue rarely, red nearly always, nothing under 10 %). The dashed sector is the hour now, the
yellow ring the spot's band; the middle shows that band's reliability now (or the best band
when the spot is outside 160–10 m). Hovering over a cell reads out its REL, SNR and that
hour's MUF.

The palette does not block the page: drag it by its head anywhere, spots keep arriving under
it, and the icon of another spot fills the same palette with that one. **×** closes it.

| Switch | Meaning |
|---|---|
| **SP / LP** | short path, or the long path round the other side of the Earth (distance and bearing in the head follow it) |
| **S / M / B** | the station heard: 10 W, 100 W or 1 kW between isotropic antennas |
| **CW / SSB / FT8** | the SNR the mode needs: 24, 44 or 13 dB in 1 Hz. Taken from the spot — its *Mode* column, a word in *Info*, else the frequency (FT8 channels, the phone part of the band) — and switchable for the call that is open |

SP/LP and the station size are remembered in this browser, together with where you put the
palette.

**In QRPLog.** The same palette opens over the log, for the call being typed: a small wheel
after the country in the DXCC line under the input row, or `Alt+V` (again on the same call
closes it). The band and mode come from the radio; the caret stays in *Call*. While it is open
it follows the field — type another call and after a short pause it shows that one. The DX
cluster in QRPLog's split pane hands its spots to this palette too, so it floats over the whole
log rather than only over the cluster's half; a spot opened from the cluster stays until
another is opened.

**What it is.** VOACAP (NTIA/ITS), computed on your own computer by the system's `voacapl`
for the **median month** — a prediction, not today's ionosphere. The point is the DXCC's
centre from cty.dat, so a large country (USA, Russia, Brazil) is one point. The sunspot
number is NOAA SWPC's predicted smoothed SSN for the month, fetched once a month with the
system's `curl` (nothing about your station goes with the request); without the internet a
table of NOAA's predictions built into wifilt is used. Isotropic antennas make the
reliability lower than VOACAP Online's default station; read it for *which band, which
hour*, not as an absolute figure.

**Installing.** `pi-setup` installs `voacapl` on a Raspberry Pi; a Pi set up before it came
gets it with the next update from the web (or at once with `sudo wifilt-pi-setup`). On a PC:
`sudo apt install voacapl voacapl-data` (Debian, Ubuntu). Without it the palette says so;
once installed it works without restarting WIFILT. Windows and the
ESP32 board have no VOACAP: the board could neither hold nor run it, and there is no
`voacapl` package for Windows — the icon is not shown there.

---

## 5. DATA — JS8Call over ICOM-LAN

*Page by page, with numbered screenshots: [manual/en/data-js8call.md](manual/en/data-js8call.md) · [česky](manual/cs/data-js8call.md)*

**`/data`** — the **JS8Call-ICOM** tab of the DATA page.

![JS8Call page](img/js8call.png)

### 5.1 What the page is

A complete JS8 station in a browser tab. The radio's LAN audio stream is the sound card,
the decoder and encoder are WebAssembly running in the tab, and the ESP32 in between does
the keying and the CAT.

**It needs a radio on ICOM-LAN.** If no slot is configured for it, the page shows a refusal
card instead of opening — CI-V and TrxNet carry no audio, so there is nothing to decode.

**One live page per station.** Open the page a second time — another tab, another device —
and the newcomer says the session is already running elsewhere, showing where, and offers
**TAKE THE SESSION OVER HERE**. Two pages transmitting from one radio is the failure this
prevents.

Before the interface appears, a loader shows *Loading JS8Call-ICOM modem* with a percentage
while the modem components are fetched and started, and a **RETRY** button if that fails.

You can leave for QRPLog or SETUP and come back: apart from the interrupted audio stream the
session continues and no messages are lost.

Every block on the page is collapsible, and the collapsed header always carries the state,
so a folded section never hides something you need to know.

![All sections expanded](img/js8call-unpacked-all-parts.png)

#### On the radio, once

JS8 needs three things set on the transceiver, and getting one of them wrong produces a
station that keys but radiates nothing. **The menu paths below are the IC-705's** — on the
IC-7610, IC-9700, IC-7300MK2 and IC-7760 the same setting is called `LAN MOD Level`. Press
**`?`** to get the paths for your own model.

1. `MENU → SET → Connectors → MOD Input → DATA MOD` set to **`WLAN`** — this is the one that
   silently costs you PTT-with-no-RF.
2. `MENU → SET → Connectors → MOD Input → WLAN MOD Level` — start at **25 %**.
3. Mode **USB-D**. Picking a band from the frequency menu sets USB-D for you if it is not
   already selected.

The **`?`** button at the left of the radio bar opens the same instructions for your model —
see [section 7.9](#79-radio-setup-help). It also opens **by itself the first time** this
browser loads the page, and again whenever the radio's mode is neither `USB-D` nor plain
`USB`.

A dial frequency that is not *exactly* one of the presets is treated differently: the
frequency button is coloured and its tooltip says so, but no dialog appears.

### 5.2 Header: radio, frequency, power, session

The bar across the top of the page, left to right:

| Control | What it does |
|---|---|
| **`?`** | radio setup help for your model |
| **TRX *n* · frequency** | which slot is on ICOM-LAN, and the dial frequency with a dot every three digits. A coloured dot shows whether the radio is answering. Click to open the dial-frequency menu. |
| **TIMETABLE** | the 24-hour frequency schedule — [section 5.17](#517-frequency-timetable) |
| **CAL PLAN** | the band × power TX-gain calibration matrix — [section 7.8](#78-tx-audio-gain-and-cal-plan). It turns **red by itself** when nothing is calibrated, or when the radio is on a band that has never been measured. |
| **mode** | the radio's mode, `---` when unknown |
| **power** | RF power as a ten-segment bar and in watts |
| **link state** | `● LOADING` and `● LOAD ERROR` while the modem starts, then `● RX WAIT` (connected, nothing arriving), `● RX LIVE` (audio flowing), `● TX` (transmitting), or `● OFFLINE` in red when the browser loses the interface — with a **Reconnect** button |
| **station** | your callsign and grid, as the interface holds them |
| **`✉ NEW MSG`** | unread mail — see below |
| **UTC clock** | and the clock-check state beside it |

![Dial frequency menu](img/js8call-dial-frequencies.png)

The frequency menu lists the standard JS8 dial frequencies per band. Choosing one retunes
the radio and sets USB-D.

#### Unread mail turns the whole bar red

![Unread mail in the status bar](img/js8call-msg-box-alert-top-bar.png)

As soon as a message addressed to you is filed, the status bar changes colour and a red
button appears in it: **`✉ NEW MSG · <callsign>`** followed by the beginning of the text.
With more than one waiting it counts them — `✉ 3 NEW MSG · OK1BT`. The callsign is the one
that wrote the **newest** message; the whole text is in the button's tooltip.

The bar is the alarm because the count in the MSG BOX header is invisible while that section
is collapsed, which is how it normally sits — and an operator watching the radio rather than
the browser would never see it. The tab title carries the same count —
`(3) JS8Call-ICOM — WIFILT` — for when the page is in a background tab.

**Clicking the button opens MSG BOX and scrolls to it** ([section 5.11](#511-msg-box)). It
does nothing else: the message stays unread, because reading is confirmed by clicking the
message itself. The bar goes back to normal once every message for you has been read — or
deleted.

### 5.3 Waterfall

![Waterfall](img/js8call-waterfall.png)

The decoder listens from **500 to 2700 Hz**; heartbeat traffic normally sits in 500–1000 Hz.
The scale is printed under the display.

- **Horizontal lines mark the JS8 time-slot boundaries**, so you can see whether a signal
  started on a slot or halfway through one.
- **Click** anywhere on it to set your transmit offset to that frequency.
- **Hover** and a thin vertical line previews where a click would put you. The callsigns of
  recently received stations appear rotated 90° above the waterfall at the frequency where
  they were last heard: newest in pure white, fading towards dark grey with age, with no
  time limit at all. They show while the mouse is over the waterfall and moving, and fade
  3 seconds after it stops or when it leaves.
- If audio is not arriving, an overlay says so in the top corner.

Under it sits the **slot meter** — the current submode and slot length (`A 15 s`) with a bar
filling as the slot runs — and the quick controls:

| Control | Meaning |
|---|---|
| **TX speed** | `AUTO`, or force a submode: `A` (15 s, normal), `B`, `C`, `E` (slow), `I` (fast). The resolved choice is spelled out beside it. |
| **TX offset** | your transmit frequency in Hz, 500–2700 |
| **Audio** | the received audio level in dBFS |
| **GPS** | beacon the radio's GPS position to APRS-IS — see [section 5.6](#56-aprsis-command-builder). Only present on a radio that answers GPS queries; the small line carries the current 6-character square. |
| **HB** | send one heartbeat now, at the offset shown |
| **TUNE** | key a steady tone at the offset shown |

**TUNE turns into STOP** while the carrier is up, and **GPS glows red** while position
tracking is armed.

**Setting the RX level.** The JS8 and WSPR pages show it beside *Audio*. Judge it on
an empty stretch of band, with only noise: about **−40 dBFS** is the target, and green runs
from −60 to −20. A strong station lifts the reading, briefly into amber or red, and that is
fine as long as the noise between signals sits near −40. The radio's network audio has no
level control of its own: the IC-705's *WLAN AF/IF Output* and the IC-7610/IC-9700 *LAN AF/IF
Output* offer only Output Select and AF SQL, unlike *USB AF/IF Output*, which has an AF
Output Level. WIFILT passes the radio's µ-law audio through unchanged, so the level is set in
the receiver:

- **RF Gain** down, the first thing to turn when the noise alone reads above −20 dBFS;
- **P.AMP off**, or **ATT** on, on a band with strong signals;
- **AGC on**, FAST or MID, never OFF: with AGC off a strong station clips the audio.

If the reading stays in the red on an empty band, lower RF Gain until it comes back to
around −40.

When *Enable radio TX* is the **only** thing in the way, the buttons are not greyed out but
dimmed, and they still answer a tap: nothing is transmitted, and a notice says *Nothing was
sent: radio TX is not enabled in SETTINGS* with a **GO TO SETTING** button that opens the
switch right here on the page (the modem keeps running). The same holds for TUNE, START and
the calibration on the WSPR page.

It is not the only reason a button can be greyed out. Transmission is also refused while a calibration or a calibration plan is running, while
another transmission is in progress, when ICOM-LAN is offline, when the radio's own PTT is
down, when the mode is neither USB nor USB-D, while the encoder or decoder is still loading,
before the audio timebase has locked, when no callsign is set, and during a file transfer.
**Hover the button and its tooltip names whichever reasons currently apply.**

### 5.4 TX SESSION

![TX session](img/js8call-tx-session.png)

The conversation with one station.

The header names the selected station and the state of the exchange, and carries three
controls:

- **LOG QSO** — see [section 5.18](#518-logging-js8-qsos).
- a **transmit-queue indicator** while something is waiting to go out.
- **ABORT** — stop the transmission in progress.

Below it is the thread of messages with that station, then the composer:

| Field | Notes |
|---|---|
| **Recipient** | click a callsign anywhere on the page to fill it, or type one. **×** clears it. It refuses your own callsign — you cannot work yourself. |
| **Message** | the text. **Enter sends.** The **▾** opens the preset menu. |
| **SEND LATER** | do not transmit now: put the message in the MSG BOX and let it go out when the recipient — or someone who can hear them — appears on the band. See [section 5.11](#511-msg-box). It refuses messages over **120 characters**, group calls, and anything that is not a well-formed callsign. |
| **Routes** | under the field: stations that hear the recipient, so a message can go through one of them. See below. |

**Routes through an intermediary.** When you fill in Recipient, a line appears under the
Message field with the paths this station knows about. It stays collapsed while you are
hearing the addressee yourself, and opens on its own when you are not — or when the last
time you decoded them is more than 15 minutes old, which is exactly when a route is the
point. That is decided afresh for each addressee: collapsing it for one station does not
keep it shut for the next, whose situation is a different question.

![Routes through an intermediary](img/js8call-tx-session-select-via.png)

A message to **IU7VLD** about to go out through somebody else. The panel opened by itself
and offers **5 routes via an intermediary**, with **DIRECT** — IU7VLD's own signal, `me
-04`, heard 54 seconds ago — as the first row, so sending straight to them is still a
visible choice. **HB9BV** has been clicked: the row is framed, the badge above the list
repeats the evidence it rests on (`me +02 · hears +03 · 15m`) with **×** to drop it, and
the summary confirms it is *using HB9BV*. Nothing was written into the text — the words are
still the operator's — but the hint under the field now says where the frame is really
going: `Enter sends to HB9BV for IU7VLD · 3 frames · 0:45`. **W4KUS** shows what ageing
looks like: its `35m` is amber, the evidence still counts but the warning is there. Only
**G3RCE** has a `back` number, the addressee's own report of that station, and only HB9BV
has ever reacted to a transmission of mine — `hears me`, the one column that says the path
has been proved in both directions.

The list is built from the same evidence the stations map draws its green arrows with:
who has reported hearing whom in the last hour. Every row is a station **you decode
yourself** that has proved it copies the addressee. The first row is always **DIRECT**,
carrying the addressee's own signal, so sending straight to them stays a visible choice.

Each row shows the numbers the decision rests on:

| Column | Meaning |
|---|---|
| **me** | the signal *you* receive that station at |
| **hears** | what that station reported hearing *from the addressee* — or `ack`/`hearing` when the evidence was a reply rather than a report |
| **back** | what the *addressee* reported hearing from that station, when it is known |
| **hears me** | that station has reacted to one of your transmissions |
| age | how old the evidence is; amber once it is over half an hour |

An hour is the outer limit: a report older than that stops counting altogether and the
route simply leaves the list. The amber therefore means *ageing*, not expired — it is
your warning while the evidence is still there.

Rows are ordered by their **weakest hop** — a route is only as good as its worse end —
and evidence with no number sorts last. While the list is open the order is frozen, so a
row never moves between you deciding and clicking.

**Clicking a row arms the route**; it does not fill in any text. The message stays yours to
write. Recipient keeps showing the addressee — the thread, LOG QSO and the SNR preset all
still belong to them — and the chosen route appears as a badge under the field, with **×**
to drop it. The send hint says where the frame is really going, e.g. `Enter sends to OK2ABC
for OK1XYZ · 3 frames · 1:12`.

**Enter** then sends the message as mail to that station's inbox (`MSG TO:<addressee>
<text>`) and files it in the MSG BOX as `waiting`. The row only changes to **via OK2ABC**
when that station acknowledges storing it, which is the only proof of anything the
protocol can produce — nobody will ever tell you the addressee read it. That
acknowledgement also writes a line into the addressee's own thread. Until it arrives the
message is still ordinary waiting mail, so the automation may yet deliver it directly or
leave it with somebody else.

**SEND LATER with a route armed** pins it: the message waits for that one station and is
parked nowhere else. Direct delivery to the addressee is never blocked by a pin.

A route is a reading of the band at one moment, so it is deliberately short-lived. It is
dropped when you change the recipient, change band, press CLEAR, or send — and it does not
survive a reload. The pin written by SEND LATER is different: it lives in the MSG BOX
record and stays until the message goes out or expires.

If nothing can be offered the line says why — nobody you hear has copied that station, the
callsign is unknown on this band, or it is a group, where the question does not apply. A
station that a data-layer module has given its own encoding profile also has no routes,
and SEND LATER is disabled for it: stored mail is written as typed and kept on the
interface, and a third station does not share that profile anyway.

Sending is refused only for hard obstacles: a blocked DXCC entity at either end, an
exchange already open with that station, a callsign that cannot be packed into a directed
frame, or a group as the addressee. Stale evidence does **not** block — it turns the badge
amber and tells you its age. A draft that carries its own recipient (`@APRSIS`, `CQ`) takes
priority over the route and says so in the hint.

### 5.5 Message presets

![Message presets](img/js8call-message-select.png)

The **▾** beside the Message field inserts standard JS8 traffic without typing it:

| Preset | Meaning |
|---|---|
| **CQ CQ CQ** | general call |
| **SNR ±nn** | reply with the report you received |
| **SNR?** | request a signal report |
| **HW CPY?** | ask how you are being copied |
| **QSL?** | did you receive it? |
| **GRID?** | request the grid locator |
| **INFO?** / **INFO …** | request station info / send your own |
| **STATUS?** | request the status message |
| **HEARING?** | ask which stations they are copying |
| **RR** | roger, received |
| **FB** | fine business |
| **QSL** | confirm reception |
| **AGN?** | request a repeat |
| **YES** / **NO** | confirm / negative confirm |
| **TU** | thank you |
| **DIT DIT** | end of contact |
| **73** | best regards |
| **SK** | end contact |
| **@APRSIS** | opens the command builder — next section |

### 5.6 @APRSIS command builder

![APRSIS command](img/js8call-tx-session-aprsis.png)

APRS-IS gateways listen on JS8 and forward what they hear into the APRS network. The
commands they take are exact and unforgiving, so the page builds them for you.

Choosing **@APRSIS** from the preset menu puts the group call in the **Message** field —
never in Recipient; that is what the gateways expect — and then re-fills the menu with the
things you can do next.

Two top-level commands:

| Command | Purpose |
|---|---|
| **GRID** | beacon your locator to APRS-IS |
| **CMD** | send third-party text into APRS-IS, addressed to a service or a callsign |

**GRID** takes one parameter, and the popup pre-fills it from your station locator:

![GRID parameters](img/js8call-tx-session-aprsis-grid-window.png)

#### GPS position beacon

On a radio with a GPS receiver (the IC-705), the interface reads the position over CI-V
and a **GPS** button appears beside **HB** under the waterfall, its second line showing the
current 6-character square. The button unlocks only while the position is **current**: the
fix's UTC stamp is still moving — a test that works whatever the browser's own clock says —
and the radio's **GPS Select** is set to GPS. A position entered manually in the radio
shows in the navigation bar but never unlocks the button. On top of that it is a
transmission like any other, so **every condition that greys out HB greys out GPS too**.
Hover it and the tooltip names whichever reason keeps it locked; when that is only
*Enable radio TX*, it is dimmed instead and a tap says so.

Pressing it opens this same GRID window, pre-filled with the live **8-character** locator,
and its confirm button — **Send**, not Insert — transmits immediately, through the same
gates as SEND.

The window carries one extra choice here: **Tracking**. Ticked, the station beacons again
on its own whenever the **first six characters** of the locator change — crossing into a
neighbouring square — but never more than **once per 10 minutes**, counted from the last
GRID beacon of any origin, hand-sent ones included. Whatever cannot go out right now simply
waits: a square crossed during those 10 minutes beacons the moment they expire, a lost fix
pauses tracking until the fix returns, a busy transmitter defers to the next opportunity.
The button glows red while tracking is armed and pressing it again turns tracking off — as
does **a page reload**: tracking is deliberately never remembered, switching it on is
always a conscious action in this window.

![GPS tracking](img/js8call-gps-tracking.png)

Tracking running in a moving vehicle, with the position panel from the navigation bar open
over it. **GPS** is red — armed — and Recent traffic holds the trail it left: `JO60WA25` at
10:06, `JN69XW74` at 10:16, `JN69XW62` at 10:26. Nothing was typed for any of them; each
went out because the six-character square had changed, and they stand exactly ten minutes
apart because that is the floor.

The picture also shows the waiting half of the rule. The radio has since moved on again —
the bar and the button both read `JN69XV`, the panel confirms a live fix at 10:33:41 — but
the last beacon went at 10:26:18, so that square cannot be announced before 10:36:18. It is
not lost; it goes out when the window opens, and if the square changes twice more before
then, only the one the station is actually in is transmitted.

![The same run on aprs.fi](img/js8call-gps-tracking-aprs.fi-map.png)

Where those beacons end up. This is the same run an hour later on **aprs.fi**, the trail
drawn from the squares the station announced on 20 m — no APRS transmitter, no VHF, no
internet at the vehicle end; every point on that line arrived as JS8 audio.

The popup is worth reading closely, because most of it was written by other people:

- **`#JS8 14,079067MHz -01dB`** — the comment is the *gateway's* work, not ours. The station
  sends nothing but `@APRSIS GRID <locator>`; the dial frequency and the signal report are
  what the gateway heard, added on the way through.
- **`[APJ8CL via qAS,HB9BV]`** — the path. `APJ8CL` marks the packet as coming from JS8, and
  **HB9BV** is the station that decoded it and put it into APRS-IS. It is the same HB9BV
  whose heartbeats sit in the traffic list of the previous picture: on the air it was simply
  another station being heard, and it was carrying the position onward at the same time.
- The timestamp is aprs.fi in local time — `12:27:50` there is `10:27:50` UTC, about a
  minute and a half after the 10:26 beacon of the previous picture was keyed. That gap is
  the transmission itself plus the gateway's decode.

The shape of the trail follows from the two locator lengths. Points appear roughly every
**six-character square** — a few kilometres, because that is what arms a beacon — while each
individual point is placed to the **eight characters** actually transmitted, some hundreds
of metres. So the line is a coarse but honest chain of real fixes, not an interpolated road.

Under **CMD** the menu offers the services APRS-IS actually runs, each with its own
parameter form and validation:

| Service | Parameters | What it does |
|---|---|---|
| **SMSGTE** | phone, message | SMS to a mobile phone |
| **EMAIL-2** | address, message | email through APRS-IS |
| **WLNK-1** | address, subject, message | a Winlink message |
| **APRS2SOTA** | callsign, summit ref, frequency, mode, comment | spot a SOTA activation |
| **APRS2POTA** | callsign, park ref, frequency, mode, comment | spot a POTA activation |
| **WHO-IS** | callsign | look a callsign up |
| **WXBOT** | place | weather forecast |
| **Direct callsign** | callsign, message | message an APRS user directly |

![EMAIL-2 parameters](img/js8call-tx-session-aprsis-email-2-window.png)

Every parameter form validates before it lets you continue — a locator must be a real
Maidenhead square, a SOTA reference must look like `OK/KR-001`, a POTA reference like
`OK-0022`, an address like `name@domain.tld`. Callsign, frequency and mode fields pre-fill
from your station and the current dial. The dialog shows the **exact JS8Call-ICOM payload**
that will go on the air and what it will cost in air time, then **Insert** puts it in the
message field.

**Worked example — email a short message via APRS-IS**

1. Select a station or leave the recipient empty; **@APRSIS** goes in the Message field.
2. From the menu choose **CMD**, then **EMAIL-2**.
3. Address `ok1abc@seznam.cz`, message `QRV 40M TONIGHT`.
4. The preview shows what will be transmitted; press **Insert**, then **Enter**.
5. The reply from APRS-IS comes back addressed to **@APRSIS**, and appears in Recent traffic.

When a received message contains `@APRSIS GRID`, the sender's callsign inside the message
text becomes an underlined link to their page on aprs.fi. The link is deliberately only
there — the green callsign at the left of the row stays a plain chat-selection control, and
there is no such link in the Stations table, where the context is not visible.

### 5.7 APRS-IS gate (IGate)

Section 5.6 is the outgoing direction: your station asking APRS-IS for something. This is
the other one. When any station on the band addresses **@APRSIS**, an IGate somewhere has
to pick that up and carry it to the internet, or it goes nowhere. Your interface can be
that IGate.

Nothing is transmitted on the radio. The traffic leaves over your network connection,
**under your callsign**, and only while the DATA page is open — that is where JS8 is
decoded.

Two kinds of message are carried, the same two a gateway understands:

| Heard on the air | What reaches APRS-IS |
|---|---|
| `OK2ABC: @APRSIS GRID JN79NX` | that station's position, plotted on aprs.fi |
| `OK2ABC: @APRSIS CMD :SMSGTE   :@+420… HI` | an APRS message to that service or callsign |

#### Switching it on

The gate is **off by default** and lives in JS8 **SETTINGS** — see
[section 5.15](#515-settings) for where the section is.

![APRS-IS gate settings](img/js8call-settings-aprs-igate.png)

A gate ready to run. The switch is ticked, the callsign has been given an SSID of its own —
`OK1HRA-10` — and the line under the passcode is **green**: it names the callsign the number
was checked against and adds the hourly tally, `0/30 gated this hour`, which is still zero
because nothing has been carried yet. The server is left at the default `czech.aprs2.net`
on port `14580`. The note beside the switch is the whole arrangement in one sentence:
traffic addressed to @APRSIS goes onto the APRS-IS network under your callsign, nothing is
transmitted on the radio, and the page has to stay open.

| Field | What to put in it |
|---|---|
| **Gate @APRSIS to the internet** | the master switch |
| **APRS-IS callsign** | your callsign with an SSID of its own, proposed as `-10` — the convention for a full-time IGate |
| **APRS-IS passcode** | the number that belongs to your callsign — see below |
| **APRS-IS server** | `czech.aprs2.net` and port `14580` by default |

**Why the SSID matters.** APRS-IS allows one connection per callsign-SSID. If a weather
station or a copy of JS8Call on a PC is already logged in as plain `OK1HRA`, an interface
logging in under the same name will fight it for the connection and both will keep dropping.
Give this one its own SSID. Ticking the switch with the field empty fills in the `-10`
proposal for you; it is never written behind your back before that.

**Where the passcode comes from.** It is not a password you choose: it is a checksum
computed from your callsign, the same number every APRS program asks for. Ask whoever
provides your APRS-IS access, or use one of the usual generators. **The SSID plays no part
in it** — `OK1HRA` and `OK1HRA-10` have the same passcode — so a number that will not be
accepted is almost always one belonging to a *different callsign*.

**It is checked as you type it.** The line under the field turns green and names the
callsign it matches, or red and says which callsign it should have been computed from —
and while it is red the gate will not open at all. That is deliberate: APRS-IS accepts an
unverified connection and then throws every packet away without a word, so a gate with a
wrong passcode looks exactly like a working one for as long as nobody checks aprs.fi.

#### What it refuses to carry

Four filters sit between "somebody transmitted" and "your callsign published it":

- **An incomplete reception.** If the end of the message was lost, the text may be
  truncated — a `JN89HK` cut short to `JN89` is a valid locator tens of kilometres away.
  The row is still shown; it is simply not gated.
- **Blocked callsigns and DXCC entities.** The same list that hides a station from Recent
  traffic and refuses to answer it — see [section 3.9](#39-blocked-dxcc) — also refuses it
  a gateway.
- **A repeat.** The same station with the same content is carried once every ten minutes.
- **A ceiling of thirty packets an hour**, across all stations. Without it, one station on
  the band could push varying text through your callsign every fifteen seconds.

A message carrying a control character is refused outright, and that one is worth
explaining: APRS-IS is a line-based protocol and the JS8 alphabet contains a newline, so a
newline inside somebody's `CMD` text would not be a broken message — it would be a **second
packet of their choosing**, published under your callsign.

#### Reading the badges

A gated row in Recent traffic carries an **IGATE** badge, and it has five states rather
than two because "we sent it" and "the network took it" are different facts:

| Badge | Meaning |
|---|---|
| `IGATE …` | queued — waiting for a free moment, or for a retry |
| `IGATE ↑` | the interface has accepted it and is waiting for the server's answer |
| `IGATE ✓` | APRS-IS answered `verified`: the login was accepted |
| `IGATE ✗` | APRS-IS refused the login, or the packet could not be delivered |
| `IGATE –` | deliberately not gated — hover it for the reason |

Hovering any badge shows the **exact frame** that was published under your callsign. A
green badge is also a link: it opens the raw packet view for that station on aprs.fi, which
is the only place that can prove the position really arrived, path and all.

The **IGATE** marker in the SETTINGS header counts **verified** packets against the hourly
ceiling — `IGATE 7/30`. It counts what the network confirmed, not what was written, so a
gate that is delivering nothing can never read as a busy one.

> **Green is a strong sign, not a proof.** `verified` says the server accepted your
> *login*. A malformed or duplicate packet is dropped in silence even on a verified
> connection, which is why the badge links to aprs.fi rather than claiming the job is done.

#### One gate per station, not per browser

These settings live in the station profile, which is stored on the interface and read by
every browser that opens DATA. Setting the gate up once sets it up for the station — and
every one of those browsers then acts as a gate in its own right.

That is handled where it has to be: the duplicate check and the hourly ceiling are enforced
**by the interface**, not by the browser, because only the interface sees all of them. A
tablet and a phone both watching the same band will not publish one position twice, and the
ceiling is a ceiling for the station rather than for each screen. A row carried by another
browser still shows the badge, and its tooltip says the packet was already gated by this
station.

#### What it does when it cannot send right now

The interface will not open a socket while the transmitter is keyed, so during your own
transmission packets wait. Waiting is not failing: a packet is retried for **five minutes**
and only then dropped. It is dropped rather than delivered late on purpose — a position
report carries no timestamp, so one arriving ten minutes afterwards would be plotted as if
the station were there now.

#### Two differences from JS8Call

Both are deliberate and both were checked against the APRS specification.

- **The position is the centre of the locator's cell, not its south-west corner.** JS8Call
  never adds the half cell, so its spots sit about 1.2 km south and 1.6 km west of the
  station — tens of kilometres on a four-character locator. The consequence is worth
  knowing: a station gated by both yours and a JS8Call IGate will appear on the map twice.
- **The path says `qAR`, not `qAS`.** `qAR` means "an IGate received this on the radio",
  which is what happened; `qAS` claims a server put it there. Your callsign follows it, so
  a packet can be traced back to your interface.

### 5.8 Recent traffic

![Recent traffic with the waterfall](img/js8call-recent-trafic-with-waterfall.png)

Everything decoded, newest last. Long lines wrap; nothing is truncated.

**The stripe under every line is the point of this section.** Each decoded message carries a
dark grey stripe positioned at that station's place on the waterfall's own frequency axis,
and drawn the width of a JS8 signal. You can look at a trace on the waterfall and find its
text, or read a line and see where on the band it came from, without matching numbers. The
stripe also encodes age and signal strength. Hovering the waterfall expands the low stripes
to full height and lightens each row in proportion to its signal.

The filter row doubles as a **band-occupancy histogram**: all the visible stripes stacked
together.

| Filter | Shows |
|---|---|
| **5 min** | only the last five minutes |
| **ALL** | everything |
| **MYCALL** | only traffic involving your callsign |
| **TX** | only your own transmissions |
| **HIDE …** | removes one meta column per press — see below |
| **CLEAR** | empties the traffic list **and** the TX rows |

Every received line also states the **signal report it was decoded at**, next to the speed
and the audio offset. It is the same measurement the stripe uses for its shading, said as a
number. A line with no report — a station you were only told about — leaves the field empty
rather than printing `+0`, which would be an invented measurement.

**HIDE narrows the row one column at a time.** The button always names what the *next* press
will remove, so you never have to press it to find out: `HIDE Hz` → `HIDE SPD` → `HIDE SNR`
→ `HIDE TIME` → `SHOW ALL`, then round again. The order runs from the column the line can
most afford to lose to the one it cannot — the offset goes first because the stripe already
shows where in the passband the signal sat, and the timestamp goes last because it is the
anchor the feed is read by. Useful on a phone, where the meta columns squeeze the message
text. The setting is remembered.

**A line addressed to you that got no automatic answer says so**, with a `NO REPLY · …` badge
giving the reason — [section 5.13](#513-unattended-operation).

**A callsign you have already worked on this band is dimmer.** The test is the JS8CALL log's
real content (see [section 5.18](#518-logging-js8-qsos)), so it survives a reload and a QSO
logged from another window. It never disables anything — answering a station a second time
is perfectly legitimate — it only lets your eye skip to the stations still worth working.

**Your own transmissions appear here in their own colour**, and they distinguish what was
actually radiated from what was not — `TX prebuffering`, `TX completed`, `TX fault`. Without
that you cannot audit what an unattended station did while you were away.

A **`TX fault` row grows a `RESEND` button**. Note that the software *also* makes one
automatic second attempt of its own, so you may see a retry you did not click.

#### Answering a CQ from the line that carries it

A line that is a **CQ** grows a **`REPLY`** button at its end.

**One press sends. There is no confirmation step and no second click.** The press makes that
station the recipient in TX SESSION, opens the session, and hands a signal report —
`SNR -12`, the report *that line* was decoded at — straight to the transmit queue. It is the
standard answer to a CQ, and it also completes half of the signal-report exchange that logs
the QSO automatically once the other station answers.

The corollary matters just as much: **nothing at all happens until you press it.** The button
is the whole decision.

A CQ is recognised from the decoder's own frame type, not by looking for the letters "CQ" in
the text — a station saying "TNX FOR CQ" is not calling one.

**The button is always drawn, and says why when it will not fire.** Hover it for the reason:

| Refusal | Why |
|---|---|
| the CQ is more than five minutes old | they are almost certainly in a QSO by now, and the answer would go nowhere |
| you already answered that station since that call | a second report is a second transmission for nothing |
| a transmit gate is shut | the same conditions that grey out SEND — LAN down, wrong mode, TX not enabled |
| no report was measured | nothing to send; this happens on a station you were only told about |

Being already in the log does **not** refuse it. That only dims the callsign.

The report goes out at the next JS8 slot, like every other transmission — so there are up to
15 seconds between the press and the carrier. That is not a confirmation step: it needs
nothing from you and the report goes out by itself. It does mean **`ABORT` in TX SESSION can
still stop it** if you pressed the wrong line.

> **The station never answers a CQ by itself.** `REPLY` is the only path from this list to
> the transmitter, and it is a click. Unattended operation
> ([section 5.13](#513-unattended-operation)) answers *questions* addressed to you — `SNR?`,
> `GRID?` and the rest — and nothing else.

#### When somebody calls you

A line **addressed to your callsign** gets a green border and a `TO YOU` badge. This is the
one line in the list you have to act on, so it is the strongest state in it. Being merely
*mentioned* — your callsign in somebody else's `HEARING` list — does not count and is not
marked; that happens constantly on a busy band.

Nothing is transmitted in response. What happens next is yours: the station is one click
away in the line, and TX SESSION is already open.

**Beep on a call to me** in [SETTINGS](#515-settings) adds a short tone to that moment. It
is **off by default** — the page is meant to be left running for days beside a radio that is
already making noise. Ticking the box sounds the tone once so you know it works. Browsers
refuse to play sound until the page has been clicked at least once, so on a tab that has
only ever been looked at, the highlighted line is all you get.

**A line carried to APRS-IS gets an `IGATE` badge**, if you run the gate. It says what
became of that packet on the network, and hovering it shows the exact frame that went out
under your callsign — [section 5.7](#57-aprs-is-gate-igate).

**Partial messages are shown while they are still arriving.** A multi-slot message assembles
in place, including the damaged and missing pieces, with a blocking `|` marker at the end
while more is expected. Seeing a partial message is not the same as the station acting on
it — the automatic functions wait for a complete, checked message.

> **Your own callsign will appear as a received station, in red, immediately after you
> transmit.** This is not a fault. The radio's LAN audio is duplex — receive audio keeps
> flowing during transmission — so the decoder hears your own monitor. It is also why
> receive audio is deliberately never muted while keying.

### 5.9 Stations

![Stations](img/js8call-stations.png)

Every station heard, in a sortable table. Click a column header to sort by it.

| Column | Contents |
|---|---|
| **Call** | the callsign — click it to select it in TX SESSION |
| **DXCC** | entity resolved from the prefix |
| **SNR** | last signal report |
| **Hz** | audio offset where it was heard |
| **Speed** | the submode it was using |
| **kkm** | direction and distance in thousands of kilometres |
| **Last** | when it was last heard |

A **⏸** beside a callsign means automatic replies to that station are paused, with the
remaining time in the tooltip — see [section 5.13](#513-unattended-operation).

The list stops growing at the height of the screen and then scrolls.

**GROUPS** opens the group palette — the same one as in SETTINGS; see
[section 5.12](#512-groups).

Stations from blocked DXCC entities never appear here at all. They are discarded silently,
across the table, the traffic list, the TX session **and every automatic function**.

### 5.10 Stations map

![Stations map](img/js8call-stations-map.png)

The same stations plotted by locator.

- A **red dot** means that station reacted to one of your transmissions — answered your
  heartbeat, or took part in an automatic exchange. It is the proof you were heard there.
- A **hollow ring** is a station that has been mentioned by others but never decoded here.
- **LINKS** toggles green arrows between third-party stations showing **who hears whom**,
  over the last 60 minutes. It is on by default.
- **LOG** switches the distance scale from linear to logarithmic. On a linear plot one DX
  station sets the scale for everything: with a contact 15 000 km away on the map, a
  neighbour 150 km out lands about one pixel from the centre, under your own dot, usually
  merged with every other nearby station into a single clustered dot. On the log scale that
  same neighbour sits about half way out, and the DX station stays on the rim where it was.
  In this mode the two plain rings are replaced by labelled **decade rings** — 10, 100,
  1 000 and 10 000 km, whichever of them fit — because a ring at half the radius no longer
  means half the distance and a plot without a scale is just a picture. The corner reading
  is prefixed `LOG`. Off by default; the choice is remembered.

![Stations map on the logarithmic scale](img/js8call-stations-map-log.png)

The same 39 stations, the same moment, with **LOG** on. On the linear plot above they are
three clumps around the centre — `×14`, `×12`, `×6` — and the links between them have nowhere
to be drawn; here the decade rings pull them apart into individual dots and the 33 hearing
links become readable. The clump counts that survive are the stations genuinely sharing one
locator square.

### 5.11 MSG BOX

![MSG BOX](img/js8call-msg-box.png)

Store-and-forward mail, in both directions: messages left here for you, and messages you
left for stations that were not on the air.

Unread mail for you is signalled twice: `1 NEW` in this section's own header, and — because
that one is invisible while the section is collapsed — the **red status bar** at the top of
the page with the sender on it, described in
[section 5.2](#unread-mail-turns-the-whole-bar-red). Clicking the button up there brings you
here. Neither of them expands the section by itself; opening it is your decision, and
clicking a message is what marks it read.

| Filter | Shows |
|---|---|
| **ALL** | everything |
| **FOR ME** | messages addressed to me |
| **WAITING** | my messages waiting for their recipient to appear |
| **HELD** | mail this station is holding on behalf of other callsigns |

The state column of a message of your own reads **waiting** while it is still trying,
**waiting for OK2ABC** when you pinned it to one intermediary, and **via OK2ABC** once
that station has acknowledged holding it.

| Button | Action |
|---|---|
| **QUERY MSGS** | ask the selected station whether it holds anything for you |
| **Refresh** | re-read the box |

**Answering somebody else's `QUERY MSGS`.** Asked by name, this station answers either
`YES MSG ID n` or `NO`. Asked through a group — `@ALLCALL QUERY MSGS`, which is how a station
canvasses the whole band — it answers **only if it actually holds mail** for the asker. A
`NO` there would be sent by every station hearing the call, all in the same slot, burying the
one answer worth having. When several members do hold mail, each answers on a free offset of
its own rather than on its usual one. `MSG`, `MSG TO:` and `QUERY MSG` sent to `@ALLCALL` are
ignored outright: storing mail for everybody, or handing a message over because anyone asked,
is not something a call to the whole band may trigger.

A station signing **portable collects its own mail**: a message left for `OK1BT` is handed
over when `OK1BT/P` asks for it, the same way JS8Call matches the base callsign.

The table lists `ID · State · Station · Message · Age`. The buttons on a row depend on what
that row is: **FETCH** and **DEL** on a message somebody has advertised, **ASK** and **DEL**
on a message that arrived unreadable, **REPLY** only on one addressed to you, and **SEND
NOW** only on your own deferred message — it sends it immediately instead of waiting for the
recipient to appear. A deletion can be taken back with **UNDO** for a moment afterwards.

**Mail that arrived through somebody else.** A station that cannot reach you directly can
hand its message to a third station, which passes it on. Such a message is filed under the
callsign that **wrote** it, with the station that carried it shown underneath as
`via OK1XYZ`, and it is acknowledged back along the same path — the sender may not be within
reach of your signal at all. That is also why **REPLY** on such a row warns you: an answer
addressed straight to the sender may never arrive, and going through the intermediary again
is often the only way back. Machine traffic that came the same way — a relayed `ACK`, a
signal report — shows in the conversation but is never filed as mail.

**When a message for you arrives damaged.** A fading path can leave a message half-decoded
or with a failed checksum. It still appears in Recent traffic, marked `incomplete` or
`bad crc` — and, because you can see that something was addressed to you, the station now
asks for it again instead of dropping it in silence. The pending request gets its own row in
the box: *Unreadable MSG from OK1BT (bad crc) · 3 asks*.

It asks in the order that survives a collision. The first question is **`QUERY MSGS`** —
*do you hold anything for me?* — because it is answered out of the other station's message
store, which means the answer is the same an hour later. If it answers `YES MSG ID 7`, the
message is then fetched **by that id** with `QUERY MSG 7` and acknowledged, the same
addressed exchange used for any other stored mail. Only if the station answers `NO`, or does
not answer twice, does it fall back to **`AGN?`** — *say that again*.

That order matters more than the interval, because `AGN?` is answered with the other
station's **last transmission, whatever it was**. If your question happens to land on top of
their slot, a lost `QUERY MSGS` costs one turn and can simply be asked again; a lost `AGN?`
usually costs the message, because by the next attempt their last transmission is a heartbeat
or somebody else's reply.

| State on the row | Meaning |
|---|---|
| **asking** | asking `QUERY MSGS` on its own: after 1, 2, 5, 10, 20 and then every 30 minutes, paused while the station is not being heard and resumed when it is, for up to a day |
| **collecting** | the station said `YES` — the message is being fetched by id |
| **asking AGN?** | the station holds nothing, so the fallback is running |
| **operator** | automatic asking has stopped, and the row says why |

There is no limit on the number of attempts: knowing a message exists is a standing reason to
keep asking. What ends the automatic part is the answer becoming unavailable — and only in
the `AGN?` phase, because once the station has transmitted anything else, that question can
no longer return your message. `QUERY MSGS` is never invalidated this way. **ASK** overrules
all of it and asks once immediately, including when the row has gone to **operator**: you may
know something the station does not, such as that the other end is still repeating the same
message. **DEL** gives up on it.

The station will not ask **into** somebody else's transmission: a question is held back while
a message is still arriving, and while the one-minute quiet period after any directed traffic
is running — the same rule that keeps automatic replies from talking over a conversation. A
held-back question shows the reason on the row and goes out at the next opportunity.

Asking is automatic only while the station is armed (see [section
5.13](#513-unattended-operation)); with `Answer queries automatically` off, the row is there
and **ASK** works, but nothing goes out by itself.

**How SEND LATER actually delivers.** A deferred message waits until either the recipient
shows up on the band themselves — a heartbeat, a CQ — in which case it goes **direct**; or
somebody who *hears* the recipient shows up, in which case it goes **through that
intermediary**. This happens whether or not you are at the keyboard.

**Pinned messages.** If you armed a route before pressing SEND LATER
([section 5.4](#54-tx-session)), the message is pinned to that one intermediary: no other
station may hold it, however convenient. Direct delivery to the recipient is unaffected —
a pin narrows who may *carry* the message, not who may receive it. The row shows the
station it is waiting for.

When the box runs out of room, messages that are *not* addressed to you are evicted first,
then the oldest ones.

### 5.12 Groups

Group calls (`@ALLCALL`, `@HB`, `@OK`, …) let several stations share one addressee. The
palette is reachable from two places — **GROUPS** in the Stations table and **My groups** in
SETTINGS — because both are places where joining one is the obvious next thing to do.

Click a name to join or leave it. `@ALLCALL` and `@HB` are always joined and cannot be left.
The form at the bottom adds a group of your own — type the name in the `@OWNNAME` field and
press **ADD**.

> A non-standard group name costs a second frame — roughly 15 seconds more air time per
> message. The standard ones are free.

### 5.13 Unattended operation

This is what the page is really for: leaving the station on, walking away, and finding out
afterwards exactly what it did.

**`Answer queries automatically` is the arming switch.** This is the one thing to understand
about the section: that tickbox does not merely enable query answers, it arms unattended
operation as a whole. With it off, the station sends no heartbeats, acknowledges none,
answers nothing and relays nothing, whatever the other boxes say.

| Setting | Effect |
|---|---|
| **Answer queries automatically** | **arms unattended operation**, and replies to `SNR?`, `GRID?`, `INFO?`, `STATUS?`, `HEARING?` and `AGN?`. It is also what lets the station send `AGN?` *itself* when a message addressed to you arrives unreadable — see [section 5.11](#511-msg-box). With it **off**, an answer is placed in the message box for you to send by hand instead. |
| | `AGN?` repeats what was last sent **to the asking station**, or — matching JS8Call — the station's last transmission of any kind when there was none, so a station that copied your CQ garbled can ask for it again. Asked through a group, `AGN?` is never answered: every member would repeat a different message into the same slot. |
| **Unattended for** | how long the arming lasts: 1, 6, 12, 24 or 168 hours. It only sets the length — it does not arm anything by itself. The state beside it counts down, and reads `disarmed` when off. |
| **Repeat CQ** | calls CQ on an interval. **The exception:** this one runs whether or not the station is armed. |
| **Send heartbeats** / **Heartbeat every** / **Acknowledge heartbeats** | announce the station on the `@HB` network, and answer other stations' heartbeats with `HEARTBEAT SNR` |

The heartbeat interval defaults to **60 minutes**, and the indicator shows the time to the
next one. The interval stretches by itself when the band is busy, and the countdown reflects
that.

Two things about the automatic heartbeat that the manual **HB** button does not share: it
goes out at a **random offset between 500 and 1000 Hz**, not your TX offset, and it is only
sent on submodes **E, A and B**. Force TX speed to `C` or `I` and heartbeats are silently
skipped.

#### Why an armed station can go quiet

Automatic replies are rate-limited, and the limits are strict enough that an operator who
does not know about them will think something has broken:

| Limit | Value |
|---|---|
| The same question from the same station | answered at most once every **5 minutes** |
| …from the station you are currently working | once every **1 minute** |
| Heartbeat acknowledgement, per station | once every **55 minutes** |
| A station that keeps asking | banned for 1 minute, then 2, 4, 8 … doubling up to a **64-minute** ceiling |
| Everything together | at most **120 replies per hour** |

A station currently serving a ban is marked **⏸** in the Stations table, and its row dims.
The tooltip gives the reason and the time left — *"Auto replies paused 8 min (level 3)"*.

On top of those there is a **60-second QSO lock**: every directed frame decoded on the
channel, whoever it was for, holds automatic replies back for a minute so the station does
not transmit across a conversation already under way.

> **A question addressed to you by callsign is exempt from that lock.** It is not somebody
> else's conversation — it is yours, and the station that asked is sitting there waiting.
> Questions asked *of a group* stay behind the lock, because those are the ones every member
> would answer into the same slot.
>
> This used to work the other way round, and the effect was worse than one lost answer: the
> lock was re-armed by every directed frame including the asker's own, so a station retrying
> at a normal JS8 cadence was never answered at all. Repeats are the rate limits' job above,
> not the lock's.

#### The row says why nothing went out

A refusal you cannot see looks exactly like a station that never considered answering, so
every engine that decides against a reply stamps its reason on the reception, and the line in
Recent traffic carries it beside the text:

```
NO REPLY · 60 s QSO lock — conversation in progress, 30 s left
```

The same badge reports the rate-limit window and bans, a missing GRID/INFO/STATUS answer, a
blocked DXCC entity, TX not being enabled, `AUTO` being off — which also says where the answer
went instead — and every refusal from the message inbox, such as *QUERY CALL requires AUTO*,
*the station asked about was not heard here*, or the inbox quotas.

It is deliberately silent for receptions that were never yours to answer: somebody else's
traffic, `@ALLCALL`, and ordinary typed messages, which have no automatic answer by design
and would otherwise carry a badge on every line of a chat.

> **Unattended operation is bound to a live browser.** There is deliberately no hard air-time
> cap — an automatic station has to be able to send long messages without being cut off
> mid-transmission. Instead the firmware requires a heartbeat from the page proving the
> browser is alive. **Close the browser and transmission stops.** Keep the tab open and the
> screen awake; the page holds a wake lock for exactly this reason.

**Worked example — a beacon that may answer for itself**

1. SETTINGS → tick **Enable radio TX**.
2. Set **INFO answer** to `50W VERT`, and pick a **STATUS answer** — `AUTO STATION
   UNATTENDED`, or **Follow the station**, which answers with the time left on the arming
   window. These are what `INFO?` and `STATUS?` will be answered with.
3. Tick **Answer queries automatically**.
4. Tick **Send heartbeats**, leave **Heartbeat every** at 60 minutes, tick **Acknowledge
   heartbeats**.
5. Set **Unattended for** to 6 hours — the choices are 1, 6, 12, 24 and 168 hours.
6. Leave the tab open with the screen awake. On your return, the **TX** filter in Recent
   traffic lists every transmission the station actually made, and the MSG BOX holds
   anything that arrived for you.

Unattended operation can also be revoked remotely from SETUP — see
[section 9.9](#99-remote-management-of-js8-unattended-operation).

### 5.14 TELEMETRY

The station's own LAN usually carries more than the radio: a weather head, an amplifier, a
rotator, whatever else is on the bench. TELEMETRY beacons readings from those TrxNet devices
as ordinary JS8 messages, so somebody off the network can see them.

A **job** answers four questions: what to send, to whom, how often, and how each value
should read. Several jobs can run at once — weather to `@WX`, amplifier readings to a club
member — each with its own recipient and its own schedule.

| Field | Meaning |
|---|---|
| **Name** | up to six characters. It names the job's pill in the header, so keep it short. |
| **Send to** | a callsign or a group. A group that is not one of JS8's built-in names — `@WX` is not — travels as a compound pair, which costs **one extra frame, about 15 s, on every message**. The panel says so under the field. |
| **Every** | 60 minutes at the shortest. Telemetry is the one thing this page transmits that nobody is waiting for, so it gets the most conservative schedule here. The limit is per job: three hourly jobs are three messages an hour. |

Values come from the **TrxNet sources** panel at the bottom: pick a device, then click the
readings it publishes. Each becomes a row you can reorder, relabel, and give a unit and a
number of decimals. The message is those rows joined with spaces, unit hard against the
number:

```
TEMP 21.3C HUM 55% WIND 3.2M/S
```

**Type** and **Scale** say how to read the raw bytes. They are filled in from a catalogue of
the topics this network is documented to publish, and they can be overridden — a home-built
board publishing `/temp` in tenths is a two-click correction, not a reason the panel cannot
be used. The **Now** column shows the decoded value as you change them, so a wrong type
shows up as an absurd number long before it reaches the air.

Under the table sits the message as it will be sent, with its cost in frames and seconds,
and a **Send now** button that transmits it immediately. A **Delete job** button is beside it.

**Two rules decide whether anything is actually transmitted**, and both are about not
wasting a shared channel:

- **A message that would read exactly like the last one is not sent.** The comparison is on
  the finished text, not the raw numbers, which is what makes it right: a thermometer
  wobbling between 21.34 and 21.31 under a one-decimal display has not said anything new.
  The counter simply does not move, and the job waits out another period.
- **A reading whose source has gone quiet drops out of the message** rather than travelling
  frozen. "Quiet" means longer than the job's own period. When the thermometer dies but the
  hygrometer lives, `HUM 55%` still goes and the dead temperature does not — and if every
  reading has gone stale, nothing is sent at all. The panel lists what was left out and why.

A message that cannot go at once — a QSO in progress, the link down, the radio keyed — waits
in the transmit queue for up to ten minutes, behind everything else on the page. **Telemetry
never keys ahead of a reply somebody is waiting for.** The counter and the "last sent" text
move only when a transmission actually finishes, so a failed one does not consume the change
that prompted it: the reading goes out again next period.

#### Pills

The collapsed header carries **TLM** — the switch for the whole function — and one pill per
job, up to four. Each reads *messages sent* and *time to the next attempt*: `TLM · 4/00:32`.
Tapping a job's pill switches that job; tapping **TLM** switches all of them. They follow the
same rule the SETTINGS pills do: with *Enable radio TX* off they show off and a tap opens
SETTINGS at the pledge, because nothing here can reach the air without it.

The budget line above the job list adds up what the active jobs cost per hour, and how much
of the stored station profile they occupy — the profile is capped on the interface, and a
job list that outgrows it would quietly stop being shared between browsers.

> Telemetry runs in this browser, like the heartbeat and repeated CQ. Close the page and it
> stops.

### 5.15 SETTINGS

![Settings](img/js8call-settings.png)

The section opens with what a first QSO needs and nothing else: **From SETUP** (callsign,
grid and the radio, with the link to change them) and **Transmit** — *TRX RF power*, *TX
audio gain* with the calibration, and *Enable radio TX*. Everything else — the automatic
answers, unattended operation, beep, CQ repeat, groups, heartbeats, APRS-IS, decode speeds
and timing — is folded under **ADVANCED**, which this browser remembers open or closed.
Any place that sends you to one of those fields opens the fold for you.

The collapsed header carries small pills showing which functions are currently active, so
you can see the station's posture without opening the section — **and they are the switches
as well.** This section is long, and stopping a station that is transmitting, or putting the
heartbeat back on, should not need it unrolled.

| Pill | What a tap does |
|---|---|
| **TX** | off at once; on only on a **second** tap. The first turns the pill into `TX?` for three seconds, and anything else touched in the header cancels it — switching transmission on is the pledge below, so it never happens by a stray finger. |
| **AUTO** | arms or revokes unattended operation, exactly as the tickbox does. If the interface refuses the arming, SETTINGS opens at *Unattended for*, where the reason is written; the switch stays where you put it. |
| **CQ** | repeated CQ on at the interval last in force — 10 minutes if none has been chosen since the page loaded. The interval itself is in the tooltip and in the menu. |
| **HB**, **ACK** | heartbeat transmission and heartbeat acknowledgements, on and off. |
| **IGATE** | switches the gate off at once, and on only when the login is complete: a tap with the passcode missing opens SETTINGS at the field that is missing, rather than storing a gate that could not gate. |

All but one go grey when *Enable radio TX* is off, because none of them can reach the air
without it — and while it is off they switch nothing either: a tap opens SETTINGS at
*Enable radio TX*, the switch that has to come first. **IGATE** is the exception, since it
publishes to the internet and never keys the transmitter; it stays live and switchable. Its
number is verified packets against the hourly ceiling —
[section 5.7](#57-aprs-is-gate-igate).

One rule covers all of them: **a pill that cannot do its job right now never switches
anything — it opens SETTINGS at whatever is missing.**

| Setting | Meaning |
|---|---|
| **My callsign** / **My grid** | shown, not editable. They belong to the interface, not to this browser — a second tablet with its own copy is how a station ends up answering under two callsigns. **Change them in SETUP.** |
| **Decode speeds** | fixed: `E, A, B, C, I (automatic)` — all of them, always |
| **Follow detected speed** | match your transmit submode to the station you are working |
| **Clock correction** | milliseconds of offset applied to slot timing. **Deliberately per-device** — a PC never overwrites a tablet's value. |
| **Auto timing** | let the software correct the clock from decoded traffic |
| **TRX RF power** | percent, with the watts shown beside it and a **SET** button. Written to the radio when the page opens and after the link returns. **Turning the knob on the radio stops that until the next SET.** Needs *Enable radio TX*. |
| **TX audio gain** | 0.1–0.8. The line under it says what is actually in force — the measured value for this band and power, or the manual one with the reason. Shared with the WSPR beacon: one modulator input, one level. |
| *(calibration panel)* | the automatic gain measurement, identical to the one on the WSPR page — [section 7.8](#78-tx-audio-gain-and-cal-plan) |
| **Enable radio TX** | **the master switch.** Off, and nothing transmits: HB, TUNE, auto-reply, heartbeats, CQ repeat and the calibration all refuse (a tap on SEND, HB, TUNE, GPS or a pill shows why and offers **GO TO SETTING**), and their markers in the header go grey. The tickbox carries the pledge *"I will use safe RF power and a suitable load/antenna."* |
| **INFO answer** | up to 40 characters, e.g. `50W VERT` |
| **STATUS answer** | a menu — see [What the station answers to STATUS?](#what-the-station-answers-to-status) |
| **Answer queries automatically** · **Unattended for** · **Repeat CQ** · **My groups** · **Send heartbeats** · **Heartbeat every** · **Acknowledge heartbeats** | see [section 5.13](#513-unattended-operation) |
| **Beep on a call to me** | a short tone when a station addresses your callsign directly. **Off by default.** The line in Recent traffic is highlighted either way — see [section 5.8](#58-recent-traffic). Ticking it plays the tone once, which is also the click browsers require before they will allow any sound. Purely local to this browser; it never transmits anything. |
| **Gate @APRSIS to the internet** · **APRS-IS callsign** · **APRS-IS passcode** · **APRS-IS server** | carry other stations' `@APRSIS` traffic onto the APRS network under your callsign. Nothing is transmitted on the radio. **Off by default**, and it needs a passcode that matches the callsign — the line under the field says whether it does. Full description in [section 5.7](#57-aprs-is-gate-igate). |
| **Restore defaults** | reset every setting on this page |

The radio setup help opens by itself the first time this browser loads the page. That is
remembered per browser, so a new tablet sees it once too.

**SAVE THESE TO THE STATION** appears only while the interface has no operating profile of
its own. Until you press it, the heartbeat, groups, band schedule and power live only in
this browser and another device would not have them. It is a button rather than an automatic
upload on purpose: otherwise the first tablet to open the page would decide the whole
station's schedule.

Once the profile is on the interface it is **shared**: every browser that opens DATA reads
it, so a setting changed on the tablet is in force on the phone as well. That includes the
APRS-IS gate — the login is part of the profile, and so it is also part of the configuration
backup in [section 9.10](#910-save-download-and-upload-the-configuration).

#### What the station answers to STATUS?

**STATUS answer** is a menu, not a text field. Any station may ask yours `STATUS?` at any
time, and on an unattended station the answer goes out without you — so what it says is
worth choosing from a list rather than typing once and forgetting.

| Entry | What goes on the air |
|---|---|
| **No answer** | nothing. `STATUS?` is left unanswered, and the line under the menu says so. |
| **AUTO STATION UNATTENDED** | the default in a fresh profile: says plainly that nobody is at the radio |
| **MONITORING** | listening, operator present |
| **QRV FOR QSO** | ready to work someone |
| **QRT SOON** | about to shut down |
| **Follow the station** | composed at the moment it is asked for — see below |
| **Custom…** | reveals the old free-text field, up to 40 characters. Characters the protocol cannot carry are dropped and the text is upper-cased. |

**Follow the station** holds no text of its own. While unattended operation is armed it
answers `AUTO STATION 6H LEFT` — counting down the arming window, so the asking station
learns how long yours will keep answering by itself. While it is disarmed it answers
`MONITORING`, because then it is you who answers, not the software.

> **This is not JS8Call's `<MYIDLE>`.** Upstream lets you write macros into the status text
> and expands them when it sends; its `<MYIDLE>` measures how long nobody has touched the
> program. This interface deliberately has no macro syntax and does not report idleness: the
> browser may be closed on a tablet in another room, or open in front of nobody, and both
> would report "someone is here". The arming window is the one thing the station can state
> about itself and know to be true.

The line under the menu shows exactly what will be sent, and how many frames it costs:

| Answer | Frames | Air time (Normal) |
|---|---|---|
| `STATUS MONITORING` | 2 | 30 s |
| `STATUS AUTO STATION UNATTENDED` | 3 | 45 s |
| `STATUS MONITORING JN79 UNATTENDED 50W VERTICAL` | 4 | 60 s |

Roughly every fourteenth character buys another frame, and a frame is a whole slot. That is
why the presets are short — a chatty status is paid for on every single answer, at every
speed, for as long as the station is on the air.

### 5.16 Timing and diagnostics

![Timing and diagnostics](img/js8call-timing-and-diagnostics.png)

JS8 is slot-based, so a clock that is a second out decodes nothing. This section shows the
clock state — the summary reads `Clock unchecked` until it has been — with
**Confirm synchronized** to accept the current offset and **Reset** to start again.

The rest of the block reports the health of the modem, the audio channel and the link: decode
counts, buffer state and the last errors. It is the first place to look when something is
not working.

### 5.17 Frequency timetable

![Frequency timetable](img/js8call-timetable.png)

A 24-hour schedule of which band the station should be on, at half-hour resolution, wrapping
continuously around the day. Empty and active half-hours are coloured differently, and the
active or planned band is named on the button in the top bar.

| Control | Action |
|---|---|
| **OFF / ON** | arm or disarm the schedule |
| **Clear** | empty it |
| **CLOSE** | close the panel |

Click a cell to set the band for that half hour.

The half hours of today's **sunrise** (☀↑) and **sunset** (☀↓) carry their time in UTC, worked out
from the station's locator. They are for orientation only and tune nothing.

> **A scheduled change never happens during a transmission.** The band change waits for the
> transmission to finish.

### 5.18 Logging JS8 QSOs

**LOG QSO** in the TX SESSION header writes the contact to the log.

It also fires **by itself** as soon as a QSO is established — defined as a *bidirectional*
SNR exchange — including contacts made automatically while you were away. Both reports are
stored, yours sent and theirs received.

The target is a **dedicated permanent log**, not whichever log happens to be open in QRPLog:
one named `<date>-JS8CALL`, for example `2025-12-20-JS8CALL`, created on the first JS8 QSO.
The mode is logged as `JS8` — not the radio's `USB-D` — and no exchange is stored.

After logging, the button turns into **VIEW LOG** and opens the logbook in a new window.

### 5.19 Troubleshooting

| Symptom | Cause and fix |
|---|---|
| PTT works, no RF | the radio's `MOD Input` is not set to `WLAN`. See [section 5.1](#51-what-the-page-is). |
| *Loading JS8Call-ICOM modem 0 %* never moves | the modem worker did not start. Press **RETRY**; the page can otherwise look alive because the session and audio channel are up. |
| *Modem loading failed* — *… is missing on the server: neither /js8-decoder.wasm.br nor /js8-decoder.wasm exists* | the web folder is incomplete. Reinstall it; in a source checkout `git checkout -- data/`. The compressed `.br` copies alone may be missing — the page then loads the plain files by itself, and `./tools/gzip-assets.sh` makes the faster ones. A PC build lists anything missing in its start-up log. |
| `TX prebuffer missed slot` on the first transmission after loading the page | start-up starvation; the next slot is normally fine. |
| `TX buffer underrun`, `TX packet identity/continuity failure` | the network is not keeping up with the audio stream. Move the tablet closer to the access point. |
| Everything stalls with the tablet far from the router | dropouts follow the *tablet's* distance from the access point, not the radio's link. |
| Nothing works on an Android phone hotspot | client isolation cannot be turned off on Android hotspots, and it breaks the audio path. Use a normal router. |
| The radio looks dead and DXC is open several times | Since 2026-09-07 the instances share one connection and no longer fight over it — the one being relayed to shows `WS↗`. If an instance sits on `WS ...` or `WS off` for more than a few seconds, reload it. A version older than that really does need exactly one DXC window open: the cluster WebSocket accepts a single client, and extra windows evict each other in a reconnect storm that starves the radio's own connection. |
| `not calibrated for 20m @10% - using the manual 0.25` | that band and power pair has never been measured. Run **CAL PLAN**, or accept the manual gain. |
| The unattended countdown does not start after loading the page | toggle it off and on again. |
| PC/Linux: the QSO log is empty, and an amber banner says *WIFILT is on port 8080 this time, not 80* | the program lost its permission to open port 80 (every upgrade or rebuild drops it) and moved to 8080. The log is still there at the old address. Run `sudo setcap cap_net_bind_service,cap_sys_time=+ep <path to wifilt>` (or `sudo ./install.sh` again) and restart WIFILT. |

---

## 6. DATA — RTTY-ICOM

*Page by page, with numbered screenshots: [manual/en/data-rtty.md](manual/en/data-rtty.md) · [česky](manual/cs/data-rtty.md)*

**`/rtty.html`** — the **RTTY-ICOM** tab of the DATA page.

![RTTY-ICOM](img/rtty.png)

### 6.1 What the page is

A full Baudot RTTY station: a live spectrum and waterfall of the receiver's audio, a
decoder that writes into a scrolling RX log, and a one-line composer that transmits. The
demodulator runs in the browser tab — nothing is decoded on the interface — and the audio
comes over the radio's LAN stream, the same one JS8Call-ICOM, WSPR and Mercury use.

It **needs a radio on ICOM-LAN**, and it holds the same single-operator session those three
hold: open it while one of them is running and it shows *The radio is driven from somewhere
else*, says where, and offers **TAKE THE SESSION OVER HERE**. It never takes the session by
itself.

There are two entirely different ways this page can key, and **the radio's own mode decides
which** — there is no switch:

| Radio mode | How RTTY goes out | What tunes |
|---|---|---|
| `RTTY`, `RTTY-R` | real FSK, keyed by the interface's own output (or by a TrxNet device — see [FSK output](#66-settings)) | the radio's dial |
| `USB-D`, `LSB-D` | AFSK audio through the radio's LAN link | the audio tone |

Everything else — the decoder, the waterfall, the RX log, the settings — is identical in
both. Only the transmit path and what a click on the waterfall moves are different.

The whole thing is also available as a small floating palette inside QRPLog, for operating a
contest without leaving the log; see [section 3.6](#36-the-rtty-palette). The palette carries
no settings of its own — this page owns them all, and the palette follows them live.

### 6.2 Header: frequency, CAL PLAN, mode, power, session

The frequency button opens a menu of **IARU Region 1 RTTY calling frequencies** — 160, 80,
40, 30, 20, 17, 15, 12 and 10 m. 60, 6 and 2 m are deliberately absent: RTTY is not
practised there.

Unlike JS8 and WSPR, which sit on one channelised dial frequency per band, RTTY is worked
anywhere inside a band's data segment. So the frequency turns **red only when the mark tone
falls outside *every* one of those segments**, not when it differs from the preset. In
`USB-D`/`LSB-D` the displayed number is still the radio's own dial — the tooltip then says
where the mark actually lands on the air, because that is what the segment test uses.

| Element | Meaning |
|---|---|
| **CAL PLAN** | the band × power TX-gain matrix, shared with WSPR and Mercury — [section 7.8](#78-tx-audio-gain-and-cal-plan). **It disappears entirely in `RTTY`/`RTTY-R`**: the calibration carrier is an audio tone, and real FSK keys the radio's shift modulator instead, so there would be nothing for it to measure. It comes straight back in `USB-D`/`LSB-D`. |
| Mode | the radio's current mode — this is what picks the transmit path above |
| Power bar + watts | the radio's own RF power |
| Model | what the radio called itself at login |
| **AUD1** | `ready` once the audio channel is up |
| **● ONLINE / OFFLINE** | the control link, with a **Reconnect** button when it is down |
| **NORMAL / REVERSE** | swaps mark and space **for decoding only** — for copying a station whose own transmission is inverted. What *this* station transmits is the separate *TX polarity* setting in SETTINGS, and keeping them apart is deliberate: fixing one backwards contact used to silently invert your own signal for the rest of the QSO. |
| **SQL** | the squelch level as configured in SETTINGS, in dB above the noise, highlighted whenever squelch is on. **Click it to turn squelch off and back on** without opening SETTINGS. |
| **SNR** | the mark-versus-space magnitude ratio at the last decoded character |

> **SNR here is not a calibrated signal-to-noise figure.** It is one Goertzel window's
> mark/space ratio, and there is no separate noise-floor measurement behind it. Read it as a
> reading aid — "this character came through strongly" — not as a number to compare between
> stations.

While the radio is keyed, a red frame appears around the whole page and a veil over the
waterfall, exactly as on the WSPR and Mercury pages.

### 6.3 Waterfall and live spectrum

Two stacked canvases sharing one overlay: a fast line trace of the current spectrum on top,
the scrolling waterfall below. The mark and space lines are drawn as **one continuous
stroke across both**, and a rough frequency ruler and the live red readout sit on the same
overlay.

- **Click to tune.** In `RTTY`/`RTTY-R` this moves the radio's dial — real FSK has no audio
  stage to move. In `USB-D`/`LSB-D` it moves the audio tone instead, and the radio's dial
  stays where it is.
- **Hover** anywhere over the two canvases and a preview pair of mark/space lines follows
  the pointer, so you can see where a click would land before making it.
- **100% / 200% / 400%** narrow the displayed window around the tone **as it stands when you
  press the button**. It does not re-centre on every later click — a zoom that chased the
  cursor would make a crowded band harder to read, not easier.

The waterfall is blank during this station's own transmission, the same as JS8, WSPR and
Mercury, even though the LAN audio path is itself duplex.

### 6.4 RX — the decoded text

**Two decoders, side by side.** The log is split into two columns, **DEC 1** and **DEC 2**,
both decoding the same audio. DEC 1 reads each bit at its centre; DEC 2 averages over the
middle of each bit and keeps the rhythm of the characters, which copies better in noise,
static crashes and next to another station, while DEC 1 holds up better in deep fading. They
fail on different words: in simulation, a callsign came through right in at least one column
about 77 % of the time against 54 % for DEC 1 alone. **You pick whichever copy came through,
by clicking it.** Hover a column label for the same explanation.

> **On the air the difference is much smaller than in simulation.** Measured on a real CQ WW
> RTTY log (IC-7610, 286 QSOs in RUN, the decoded text recorded over the
> [TrxNet text stream](#66-settings) and each callsign checked against what was logged): the
> caller's callsign came through exactly, as one clickable word, in **DEC 1 for 95 %** of the
> QSOs and in **DEC 2 for 90 %**; the two together reached 96 %. DEC 1 alone had it 19 times
> when DEC 2 did not, the reverse happened 3 times. DEC 2 more often loses a whole character,
> which runs two words together. So read DEC 1 first and look across to DEC 2 when DEC 1 is
> garbled — and turning DEC 2 off in a crowded contest costs little.

**On the PC and Raspberry Pi builds DEC 2 is DeepRTTY.** There, the second column is not the
averaging decoder above but [DeepRTTY](https://github.com/e04/DeepRTTY), a neural RTTY decoder
by e04: on simulated noise it still copies cleanly about 4 dB below the point where DEC 1 falls
apart, and it stays silent between overs instead of printing noise. It runs in your browser,
not in WIFILT, and reads the audio **8 seconds at a time**, so its text arrives in pieces
**some 5–10 seconds after** DEC 1's — still placed on the row and at the position where it was
on the air, beside DEC 1's copy of the same characters. When you start transmitting it reads
whatever it has not read yet straight away, so the last over before your reply is not left
waiting; that text appears above your own transmission, where it belongs. The column head
says *DEC 2 · DeepRTTY*; the line under *Second decoder* in SETTINGS shows how long one
8-second read takes on this computer. DEC 1 is the same classic decoder as everywhere.

- It costs CPU in the browser: on a recent PC an 8-second read takes about 1–2 seconds.
  A computer (or a tablet) that needs more than about 5 seconds cannot keep up; DEC 2 then
  switches back to the averaging decoder by itself and says why, in SETTINGS and in the QRPLog
  palette's title line.
- The network is 5 MB. The **WIFILT box (ESP32) has no room for it**, so there DEC 2 is
  always the averaging decoder described above.
- It handles 45.45 Bd / 170 Hz only — standard amateur RTTY — and uses the same tone, AFC
  and REVERSE as DEC 1.

The log is laid out like a teleprinter tape, in time: each row is a stretch of audio as wide
as a column, and every character sits at the position of the moment it was received. So the
same character from both decoders is always on the same row at the same place, and where the
columns **disagree** — a different letter, or a letter only one of them caught — the DEC 2
copy gets a faint amber background (DEC 1 stays unmarked as the reference), so the eye goes
straight to the words worth comparing. A pause
long enough to leave a whole row empty is not drawn as blank rows: the next reception starts
on a fresh row under a thin dashed rule. *Second decoder* in SETTINGS turns DEC 2 off, and
the log goes back to one column; *Classic decoder* turns DEC 1's column off and leaves DEC 2
alone (DEC 1 still runs underneath: the SNR pill, the AFC and AUTOTUNE work from it). At least
one of the two stays on — the last one's box cannot be unticked.

Characters are shaded by how strongly each one came through: dim grey when the tone pair was
barely above the noise, white for a solid signal, and **green for an exceptionally strong
one** (from about 20 dB — white is already the brightest a screen has, so the top of the
scale moves in hue rather than in brightness).

**Click a word and it is handed to QRPLog** — into whichever field the log's cursor is in,
*Call* or *Exch*. Unlike a DX cluster spot, it does **not** switch the log to S&P: a word out
of an RTTY stream is "insert this", not "start a new QSO". A word the row edge split in two is
still handed over whole. Dragging across the text selects it for copying instead and hands
over nothing.

**The text holds still while you aim at a word.** New text normally pushes the log up a row
at a time, and that can happen just as you click, so the word below the one you aimed at goes
into the log. While the mouse is on a word and has moved there (or you have scrolled with the
wheel) in the last 2 seconds, the log does not move. It gets a thin amber frame, and new text
goes into the empty row the log always keeps at the bottom for this. Moving off a word keeps
the log still for a moment (0.4 s), long enough to reach the next word or the next row. After
that, after 2 seconds without movement, or as soon as the mouse leaves the log, it jumps to the
newest text and follows it again. The same applies in the QRPLog palette.

**CLEAN — plain text instead of the tape.** The **CLEAN** button beside CLEAR (and the one in
the QRPLog palette's title bar — it is one shared setting, off by default) lays the log out
by decode order instead of by time. The tape places each character by when it arrived,
counting from the start of a reception; with the squelch off, noise keeps that reception
going indefinitely, and a small correction of the decoder's timing then shows as blanks that
were never decoded, or as a character dropped into a gap a few rows up. CLEAN has none of
that:

- **DEC 1** is continuous text, character after character. Line breaks in the received text
  become a space, and a run of spaces becomes one. Once written, it never changes.
- **DEC 2** goes into the row its time falls in — usually the newest one or the row before
  it, but DeepRTTY's late text (PC and Raspberry Pi builds) may go several rows back, and
  above your own transmission when it was received before it — written continuously within
  that row. There are no amber marks: without time positions there is nothing to compare
  character by character.
- A row ends when either column is full; both then continue in the new row.
- **2 seconds of silence in both columns** starts a new row under the dashed rule, and also
  ends the word in both — so a click never joins the text before a pause to the text after it.
  Your own transmissions still get a row of their own.
- With DEC 2 off, it is a single column of plain text.

Switching CLEAN on or off re-lays the whole history in the other layout, so nothing already
received is lost. The tape itself is unchanged by it.

Behind the text is a decoder built to separate the signal from the noise: its tone filters
are narrow enough to keep a station 300 Hz away out, it follows each tone's own strength
through selective fading instead of comparing the two raw levels, and a blanker drops
static crashes before they reach the filters. The version of 25 September 2026 measured, in
simulation, about 1 dB better in plain noise, 6–7 dB better in selective fading, 8 dB better
in static crashes, and a neighbouring station can be about 12 dB louder than before without
breaking the copy.

**CLEAR** empties the log.

Your own transmissions are echoed into the same log as they go out, as a row of their own
written into both columns, so both decoders line up again after it — including macros sent
from QRPLog over real FSK, which are bit-banged by the interface itself and would otherwise
never appear anywhere on screen.

### 6.5 TX — sending

One text field, up to 200 characters. **Enter sends**; there is no SEND button and no
per-message confirmation checkbox. **ABORT** stops a transmission in progress, and `Esc`
does the same.

Which path it takes is the radio's mode, as above. In `USB-D`/`LSB-D` the AFSK audio is
encoded in the tab and streamed to the radio, with a progress indication while it runs; in
`RTTY`/`RTTY-R` the text is handed to the interface, which keys FSK and PTT itself.

The composer is where free text goes. Contest exchanges are better sent from QRPLog, whose
macros build the whole exchange for you — [section 3.5](#35-cw-and-rtty-macros).

### 6.6 SETTINGS

On top: **TRX RF power** and **FSK output** (plus its NET_ID), and a pointer to **CAL PLAN**
for the AFSK audio level. The decoder's tuning — TX polarity, squelch level, second decoder,
USOS, default tone, AFC — and the FSK mark and the TrxNet text stream are folded under
**ADVANCED**, remembered per browser.

| Field | Meaning |
|---|---|
| **TX polarity** | `Normal` / `Reverse` — what this station's own AFSK transmits. Independent of the RX-only NORMAL/REVERSE pill in the header. |
| **Squelch level** | 1–10 dB **above the noise**, default 3. The decoder measures the noise itself (in RTTY one of the two tones is always off, so the quieter filter is the noise), so the same setting means the same thing however loud the radio's LAN audio is. At 3 dB pure noise prints nothing and no readable signal is lost; raise it only if noise bursts still print. This only sets the level for when squelch *is* on; on/off is the header's SQL pill. |
| **Classic decoder (DEC 1)** | on by default: DEC 1's column in the RX log. Off leaves DEC 2 alone; the decoder keeps running for the SNR, AFC and AUTOTUNE. Never both off. The QRPLog palette follows it. |
| **Second decoder** | on by default (labelled *DeepRTTY decoder* where DEC 2 is DeepRTTY): shows DEC 2 beside DEC 1 in the RX log ([section 6.4](#64-rx--the-decoded-text)) — DeepRTTY on the PC and Raspberry Pi builds (the line under it shows its state), the averaging decoder on the box. The QRPLog palette follows it too. (The RX log's **CLEAN** layout is not here but on the button beside CLEAR — it is kept with these settings in this browser, and shared with the palette the same way.) |
| **Unshift on space (USOS)** | on by default: after a space the decoder returns to letters, so one corrupted FIGURES shift garbles a word instead of the rest of the line. Turn it off for a station whose numbers come out as letters after a space — `599 PPQ` instead of `599 001` — which means it sends figures after a space without repeating FIGURES. This station's own transmissions always repeat FIGURES after a space, AFSK and FSK alike, so they read correctly either way. |
| **Default TX/RX tone** | the lower of the two tones, in Hz, 500–2700. One number serves both receive and transmit. |
| **AFC** | nudges the *decoder's* frequency to follow another station's drift on short messages such as a lone callsign. **This station's own transmit tone never moves.** |
| **AFC rate** | Hz per Baudot character (165 ms), not Hz per second — the unit the operator actually reasons in |
| **AFC max deviation** | Hz, up to 180. The cap keeps both tones inside the 400% view, and the fixed 170 Hz shift keeps the pair unambiguous beyond half a shift. |
| **TRX RF power** | percent, with the watts beside it and a **SET** button. Written to the radio when the page opens and after the link returns; turning the knob on the radio stops that until the next SET — the same convention as JS8, WSPR and Mercury. |
| **FSK mark frequency** | 1275 / 1615 / 2125 Hz — the radio's own *RTTY Mark Frequency*. Normally the last value the radio itself answered, since a successful read writes it back here, and it is only **used** when the radio cannot be asked: a model whose address is not verified, or a read that times out. On such a model it is the whole story, which is why it is an operator-facing setting at all. |
| **FSK output** | `Internal (this device's own GPIO)` or `External (TrxNet device)`, and the peer's **NET_ID** when external, with the live peer list below it. **This is a station-wide setting** — QRPLog uses it too, from any computer — and it is stored in the interface, not in this browser. It only chooses *where* the FSK signal originates; whether FSK is used at all is always the radio's mode. |
| **TrxNet text stream** | off by default. When on, the text of both decoders and of every RTTY transmission (AFSK and FSK, from this page, the QRPLog palette, macros and `Alt+K`) goes out on TrxNet as `/rtty1`, `/rtty2` and `/rtty-tx` — for analysis on another device. Not broadcast: only to devices that ask for it with `/s-rtty` and keep renewing that request (up to four); the line below the switch names who is listening. Station-wide and stored in the interface, like FSK output. The decoded text is what the RX log shows, so from the palette, which runs without squelch, noise comes through too. The wire format is in the TrxNet library's `INTEGRATION.md` §7.1; `tools/rtty-stream-listen.py` is a ready listener, `tools/rtty-stream-record.py` keeps both decoders in two files per day for analysis (one listener per computer; add `RTY` to SETUP → TrxNet → Priority prefixes). |

The shift is a fixed **170 Hz** at **45.45 baud** — the decoder is built around those and
cannot follow another value, which is also why the radio's own *Shift Width* menu item is
deliberately never read.

### 6.7 What the page takes from the radio

In `RTTY`/`RTTY-R` on a radio whose CI-V subaddresses are known (see
[section 1.3](#13-which-radios)), entering the mode reads two of the radio's own SET-menu
items once:

- **RTTY Mark Frequency** (1275 / 1615 / 2125 Hz) retunes the decoder to match — **in memory
  only.** It is never saved, and it is put back the moment the radio leaves real FSK, so it
  can never bleed into your own `USB-D`/`LSB-D` tone preference.
- **RTTY Keying Polarity** decides REVERSE. It is **read, never written** — a radio left on
  *Reverse* on purpose decodes instead of being silently corrected, and nothing this page does
  can change a menu item in your radio. (An older version did force it back to *Normal*:
  one-way, with no undo, and once the palette could hold the session that write could have
  come from a *logging* page.)

**With the radio's polarity on *Normal*, REVERSE goes on** — on every band. This is not a band
convention and not a fault: this application calls mark the *upper* tone, the radio's own FSK
modem does not, and the two disagree. Confirmed on the air on both 80 m and 20 m. A radio
answering *Reverse* is that finding inverted, so REVERSE stays off; the tones themselves never
move either way. It is re-derived only when the radio enters or leaves real FSK, so a manual
override you set for one contact survives a link blip.

**Behind local-trx** (SETUP → **LOCAL-TRX** ticked on the LAN connection) the model name says
nothing about the radio's menu, so the page asks local-trx instead, and local-trx reads the
mark from the radio's own menu. Today it can do that for the **Kenwood TS-480**: menu 43
*FSK TONE FREQUENCY* (1275 / 2125 Hz). Polarity is not read on that route. The TS-480's
*FSK KEY-DOWN POLARITY* only changes how the radio keys its own transmitter, not which
received tone is mark, so REVERSE stays on as above. The decoder works with a 170 Hz shift
only, so leave the TS-480's menu 41 *FSK SHIFT* on 170.

Every step of this fails silently: an unverified model, a read that times out, an answer that
makes no sense — the sync is simply skipped and the settings stand as they are.

> The **QRPLog palette runs exactly the same sync**, from the same shared implementation — see
> [section 3.6](#36-the-rtty-palette) for the `RTTY 2125` read-out in its title bar and what a
> trailing `?` there means.

---

## 6b. DATA — JTTY

*Page by page, with numbered screenshots: [manual/en/data-jtty.md](manual/en/data-jtty.md) · [česky](manual/cs/data-jtty.md)*

**`/jtty.html`** — the **JTTY** tab of the DATA page.

### 6b.1 What the mode and the page are

JTTY is the keyboard-to-keyboard mode WSJT-X 3.2 introduced: it is operated like RTTY —
transmissions start whenever you send, no time slots — but it is 4-tone GFSK with strong
error correction, so it copies far below where RTTY gives up (about −14 dB in 2500 Hz) and
a frame either arrives correct or not at all. Each frame is 1.888 s and about 127 Hz wide;
a message is 1 to 16 frames, at most 80 characters. Calls, `CQ <call> CQ`, `599 <serial>`,
grids and the common phrases (`AGN?`, `NR?`, `TU` …) pack into one frame each; free text
takes five characters a frame. The page is compatible with WSJT-X 3.2/3.3 on the air — the
modem is a port of WSJT-X's own (see [section 13](#13-component-licences)).

It **needs a radio on ICOM-LAN** and holds the same single-operator session as JS8Call-ICOM,
WSPR, RTTY-ICOM and Mercury: open it while one of them runs and it shows *The radio is driven
from somewhere else* with **TAKE THE SESSION OVER HERE**. Put the radio in **USB-D**: JTTY
always goes out as audio. Like RTTY there is a floating palette in QRPLog for contest work
([section 3.6b](#36b-the-jtty-palette)); this page owns the settings.

### 6b.2 Header

The frequency button opens WSJT-X's JTTY dial frequencies (still preliminary in WSJT-X):
160 m 1.839, 80 m 3.572, 40 m 7.078, 30 m 10.140, **20 m 14.090** (the main meeting place),
17 m 18.104, 15 m 21.090, 12 m 24.920, 10 m 28.090, 6 m 50.160, 2 m 144.160 MHz — the dial
is set as it is, the signal is dial + audio offset. The button turns red off those channels.
**CAL PLAN**, mode, power and supply are as on the RTTY page ([section 6.2](#62-header-frequency-cal-plan-mode-power-session)).
Then three pills:

| Pill | Meaning |
|---|---|
| **F TOL 100** | How far around the RX offset the receiver searches first and hardest. Click cycles 20/50/100/200/500 Hz. |
| **UNKNOWN** / **FIELD DAY** / **ROUNDUP** | The exchange profile. It changes only how compactly your own text is packed: under RTTY Roundup `599 001` goes in one frame instead of two, and `599 05` is sent as `599 005`. The other station reads the same text either way. |
| **DEC 12 · 48 ms** | Frames decoded so far, and how long the last receive window took — on a slow phone, keep it well under 470 ms. |

### 6b.3 Waterfall

The green band is the RX passband — a JTTY signal's width at the RX offset. **Click** a signal
to listen there; TX moves with it (you answer where you listen) unless **Hold TX** is on.
**Shift+click** moves only TX, drawn as a red line. Every decode leaves its SNR on the
waterfall for twenty seconds. Zoom 100/200/400 % centres on the RX offset.

### 6b.4 RX — Band activity and RX frequency

Two logs, as in WSJT-X. **Band activity** lists everything decoded: UTC, SNR, audio
frequency, text. **RX frequency** lists what is within ±70 Hz of the RX offset, anything with
your call in it, and what you send (red, `TX`). A message is one line that grows frame by
frame while it arrives (amber cursor) and closes on its last frame; `…` means a frame was
missed, a trailing `…` that the message stopped without its end. CQs are green, messages with
your call red-tinted.

**Click a word** to put it into QRPLog's Call or Exch field. **Double-click a line** to tune to
that station and take its call into **DX call**.

The receiver searches the RX offset ± F Tol first and then the **search band** (SETTINGS;
1200–1800 Hz by default, as WSJT-X does), takes overlapping signals apart by subtracting each
decoded one, and goes back over the last second when it does.

A radio packet lost on the way — on Wi-Fi that happens — is filled with 20 ms of silence where
it belongs instead of being skipped. Skipped, it would shift every later symbol and cost the
frame it falls in; filled, it is a short dropout the error correction rides over (holes up to
about 100 ms, in testing).

### 6b.5 TX — sending

The function keys come in WSJT-X 3.3's sets — **Run**, **S&P**, **Chat** and your own copies —
with 16 keys each (F1–F8, Shift+F1–F8). What the keys send, **Enter sends message**, **Call next**
and the macro tokens are on the [manual page](manual/en/data-jtty.md#tx). Details beyond it:

* A macro is expanded and packed as text; WSJT-X's compact frames come out of the packing. A token
  with nothing to stand for (`%H` without a DX call, `%Q` without a Call next, `%R` for a station
  not decoded) is refused, and nothing is sent, logged or counted.
* `%L` logs once the radio has accepted the transmission, into QRPLog's log **JTTY** (the active
  log and its numbers are left alone), with the exchange sent in the note. `%L` together with `%Q`
  sends the next station the following serial number.
* Keys edited before there were sets are kept as the set **My keys**.

**Message** + **Enter** sends a whole message; the counter beside it says how many frames and
seconds that is. A text over 80 characters goes out as one continuing message.

**Live entry** (**LIVE**, **F9** or **Alt+J**) is WSJT-X 3.3's: it starts transmitting at once and sends
what you type as you type it — after a pause of 1.5 s, or in batches of words — keeping PTT on
with `<<<<<` filler frames between (receivers drop the filler). Text already sent is locked.
**Enter** sends the rest as the end of the message and lets PTT drop; with nothing typed for
the *Live entry idle stop* time it ends by itself. **Esc** or **ABORT** stops any transmission
at once. One transmission is never longer than 180 s.

### 6b.6 SETTINGS

**Transmit**: TRX RF power (as on the RTTY page), TX offset, **Hold TX**, **Live entry** on/off
and its idle stop. The TX level is the CAL PLAN calibration RTTY, JS8 and WSPR share.
**ADVANCED**: RX offset, F Tol, search band (wider costs CPU — keep the default on a phone),
exchange profile, the function key sets, and **TrxNet text
stream** — decoded JTTY on `/jtty-rx` and every transmission on `/jtty-tx` to TrxNet devices
that subscribe with `/s-jtty` (`tools/jtty-stream-listen.py` is the reference listener).
The settings travel with the station like RTTY's; the RX and TX offsets stay in each browser.

A JTTY QSO logged in QRPLog is logged as **JTTY** and exported to ADIF as `MODE=MFSK
SUBMODE=JTTY`.

---

## 7. DATA — WSPR

*Page by page, with numbered screenshots: [manual/en/data-wspr.md](manual/en/data-wspr.md) · [česky](manual/cs/data-wspr.md)*

**`/wspr.html`** — the **WSPR** tab of the DATA page.

![WSPR beacon](img/wspr.png)

### 7.1 What the beacon does

WSPR transmits your callsign, locator and power in a two-minute frame at a few hundred
milliwatts, and receiving stations all over the world upload what they hear. It is how you
find out whether a band is open and whether an antenna works.

The beacon generates the audio in the browser, frame by frame, and sends it to the radio over
the same LAN audio path JS8 uses. Like the JS8 page it needs a radio on ICOM-LAN and refuses
to open without one, and like the JS8 page it holds a single-operator session — a second
browser is offered **TAKE THE SESSION OVER HERE** rather than being allowed to transmit in
parallel.

The two pages are deliberately built alike, section for section, so that moving between them
needs no re-orientation.

The page also **receives**: switch **RX** on and it decodes WSPR on whatever band the radio is
tuned to, keeps the spots, and can send them to wsprnet.org — see
[section 7.10](#710-receiving-and-rx-spots).

![All sections expanded](img/wspr-unpacked-all-parts.png)

> **A compound callsign cannot be encoded.** WSPR type-1 messages have no room for it. If
> your callsign has a prefix or suffix, the beacon will tell you rather than transmit
> something wrong.

### 7.2 Starting and stopping

The top bar carries the same **`?`**, frequency, **TIMETABLE** and **CAL PLAN** controls as
the JS8 page ([section 5.2](#52-header-radio-frequency-power-session)), and three readouts of
its own:

| Readout | Meaning |
|---|---|
| **radio model** | the model the radio reported about itself |
| **AUD1** | the state of the audio channel to the radio |
| **LAN drop · stall · fill** | link health since the interface booted: dropped sessions, loop stalls, and retransmits answered with filler. **Shown only once one of them moves** — a clean link says nothing, because `LINKED` and `AUD1` already report it. Numbers climbing during transmission point at the network, not the radio. |

Beside the waterfall sit **PTT** and **Beacon** as a pair, deliberately not merged: *beacon
transmitting with PTT off* is a real failure mode, and one indicator could not show it.

![Dial frequencies](img/wspr-dial-frequencies-window.png)

The frequency button opens the WSPR dial-frequency presets. Pick a band and the radio is
retuned.

**If the radio's frequency does not match one of the presets, the button is coloured and
START is disabled — but TUNE stays enabled.** You can always tune up; you cannot start a
beacon on a frequency that is not a WSPR frequency.

START refuses for several other reasons too, and it says which: an unknown radio model, power
reading zero, power above the 10 W ceiling, an invalid callsign or locator, and **an empty
time table**. On top of those come the conditions shared with the JS8 page — no ICOM-LAN
slot, the radio not answering, another page holding the session, the audio link not ready,
and the transmit pledge not accepted.

| Button | Action |
|---|---|
| **START TX** / **STOP TX** | arm and disarm the beacon. Outlined while stopped, **green** while the beacon runs and waits for its slot, **red** only while the radio is actually keyed — the same look as **RX** beside it. |
| **TX TUNE** | key a carrier now, to check the antenna and set the power reference. It turns into **STOP TUNE** while the carrier is up. |

With **START TX** armed, a **green mm:ss counter** to the left counts down to the start of the
next transmission. Once transmitting it turns **red** and counts down to the end. **The whole
page is framed in red while transmitting**, the same convention JS8Call uses.

> **TX TUNE keys the transmitter and modulates it**, and it retunes the radio to do so. The
> countdown beside START shows the TUNE watchdog — the time until TUNE switches itself off.

### 7.3 Power

This is the part of the page most worth understanding, because WSPR reports your power to
the world and a wrong figure makes your spots meaningless.

**There is one power control, and the radio wins.** The row reads left to right: what the
radio currently reports, an arrow, and what you want it set to.

- **Turn the knob on the radio** and the reported value follows it, rounded to the nearest
  legal WSPR level.
- Or pick a level from the menu and press **SET** to write it to the radio.
- A **mismatch between what the radio reports and what you selected is highlighted** but
  never blocks transmission — and the collapsed section header carries that state too, so a
  folded section never lies about it.

The menu runs from **the radio's own 1 % step up to a hard 10 W ceiling**. The beacon
refuses to key above 10 W whatever the radio can do. What that means in practice:

| Radio | Usable menu range | Resulting power |
|---|---|---|
| 10 W radio (IC-705) | 1 – 100 % | 100 mW – 10 W |
| 20 W radio | 1 – 50 % | 0.2 W – 10 W |
| 100 W radio | 1 – 10 % | 1 W – 10 W |

Powers below the radio's 1 % step simply cannot be set — that is the smallest step the radio
has. **The default is 1 %.** Your choice is stored and re-applied automatically the next
time the page opens and after a reconnection, but never in the middle of a transmission.

### 7.4 Waterfall and TX SESSION

![Waterfall](img/wspr-waterfall.png)

The waterfall shows 500–2700 Hz with the **WSPR window at 1400–1600 Hz** marked. It is
**read-only** — there is nothing to click, because the beacon chooses its own offset. The
audio channel is held open the whole time the page is loaded, which is why the display is
live before you ever press START TX.

The **100% · 200% · 400% · 800%** pills in the waterfall header zoom in around **1500 Hz**,
the middle of the WSPR window: 200 % shows 950–2050 Hz, 400 % 1225–1775 Hz, 800 %
1362–1638 Hz — the WSPR window with a little either side. The scale under the
waterfall follows, and the browser remembers the choice.

![TX session](img/wspr-tx-session.png)

**TX SESSION** says what is happening now, or `no slot scheduled`. During a transmission it
shows:

| Meter | Meaning |
|---|---|
| **progress** | how far through the two-minute frame |
| **buffer ahead** | how much audio the radio still has queued, as a share of the firmware's 1.5 s transmit buffer. The browser deliberately runs ahead of the radio. **If this reaches zero the tone breaks** and the frame is logged `TX buffer underrun`. |
| **packets** | audio packets sent so far |
| **forward power** | the radio's own meter, where 255 is full deflection. An instrument reading, not watts — the scale is not linear. |
| **SWR** | as reported by the radio. Both this and forward power are only meaningful while keyed, and are blank on receive. |
| **TUNE reference** | what the power meter peaked at during the last TUNE on this band and power, on the same 0–255 scale |

The level bar empties on the switch back to receive and starts from zero each time.

Beside START TX and TX TUNE sits **RX**, the receiver switch, and **RX** in the status line
says which phase it is in: `recording 1:23` (time left to the end of the recorded part of the
cycle), `decoding 2/3` (the decoder's pass), `skip: own transmission` and the like, `next cycle
0:35` (switched on mid-cycle, or between the end of recording and the next cycle), or `waiting
for audio`. The button itself fills as the
cycle goes: **green** while the two-minute cycle records, **amber** through the decoder's
passes, **grey** when the cycle will be skipped (hover for the reason). Stations decoded in the
last cycle are labelled in the waterfall at their audio frequency, in large upright letters along the trace and
read from the bottom up, so stations a few hertz apart still get a label each. They stay up
while the next cycle records and decodes and are replaced only when its result is in; a
skipped cycle leaves them as they are, and switching RX off clears them. See
[section 7.10](#710-receiving-and-rx-spots).

While RX is on, **TX SESSION folds itself away** and opens again for as long as the radio is
keyed; switching RX off unfolds it. Unfolding it by hand in between is respected.

### 7.5 Activity

![Activity](img/wspr-activity.png)

What the beacon has actually done, drawn as a grid of frames in the manner of a contribution
calendar.

| Colour | State |
|---|---|
| **sent** | transmitted and confirmed |
| **power unconfirmed** | transmitted, but forward power drifted more than 20 % from the TUNE reference for that band |
| **missed before keying** | the slot was scheduled but never keyed |
| **broken on air** | the transmission started and failed |
| **planned** | a future frame, drawn as a dark grey hollow frame |

The range selector offers **1 hour, 6 hours (default), 24 hours and 7 days**.

With bands rotating, one cell can hold several of them and **the worst status wins its
colour** — a single broken frame on 10 m would otherwise paint an hour in which 40 m and 30 m
were perfect. The band row above the grid narrows it to one band at a time, so a band that
never works can be seen never to work.

**Click any cell** to open its detail: every frame in that period with its slot, band, power,
audio offset, status and — for anything that did not go out cleanly — **the reason the
firmware gave**. It is the only place a per-frame failure reason is visible, and it is the
first thing to look at when the grid shows a colour you did not expect.

**SPOTS** links to <https://wspr.aprsinfo.com/> and <https://wspr.rocks/>, which is where you
find out who heard you. They open in a new tab and need internet — there is nothing to see
there when your browser is on the interface's own hotspot.

### 7.6 Time table

![Transmission schedule](img/wspr-timetable-schedule-window.png)

A 24-hour UTC schedule of which bands to beacon on — and, if you want, which bands to listen
on. It is built from **sequence changes**: at a 30-minute boundary you define an ordered list
of bands, and that sequence runs until the next change. Each item is one two-minute frame,
picked from **add TX** (160–2 m, transmit) or **add RX** (160–2 m, listen); in the list an
item carries a **TX** or **RX** mark.

| Control | Action |
|---|---|
| **+ CHANGE** | add a sequence change on a 30-minute boundary |
| **UNDO** | undo the last edit |
| **CLEAR** | remove every change |
| **CLOSE** | close the panel |

Below the list, a **live preview** shows what the schedule will actually key at two-minute
resolution over the next six hours — because a table of sequences alone does not tell you
what will happen.

Two rules govern the pacing, and they are worth stating plainly:

- **The densest choice is every third frame.** There is deliberately no "every frame" or
  "every second frame" option, so a single WSPR frequency cannot be flooded.
- **Band rotation is the exception that preserves the rule.** With two or more bands the
  scheduler alternates them indefinitely, and with **three or more bands it may transmit
  continuously** — each frame on a different band, which still leaves two free slots per
  band.

Each band waits at least six minutes, and frequency and mode are confirmed between slots.

**RX items** turn the schedule into band hopping for the receiver
([section 7.10](#710-receiving-and-rx-spots)):

- An RX item retunes the radio for its frame **only while RX is on**, in the last seconds of
  the frame before, so the cycle still being received is not lost. A TX item keys **only
  while START TX runs**; the beacon's own frames are tuned as before, and with RX on a band
  change is likewise left to the last seconds.
- RX items may repeat (`40m RX, 40m RX, 20m` listens twice as long on 40 m); a TX band
  appears once per pass.
- Once a change holds an RX item, every frame belongs to an item — no silent padding — and a
  TX frame the six-minute rule forbids **listens on its band instead**. With START TX stopped,
  its TX frames listen on their bands too, so the schedule names the band of every frame.
- A change of **TX bands only** behaves exactly as before, and with START TX stopped leaves
  the dial where the radio is.
- The preview draws listening frames in green; the topbar shows `RX 40m` for a schedule with
  no TX band, and START TX then refuses with *the schedule has no TX band*.
- Tuning by hand while RX items run lasts until the next frame.

> **The beacon may slow itself down without being asked.** If three retunes in a row miss
> their deadline — the radio is answering too slowly to change band and settle before the
> frame starts — the scheduler begins leaving the frame after every band change empty. TX
> SESSION then reads `band change N.N s, pacing reduced`. It is protecting the transmission
> rather than keying one that would be cut short.

**Worked example — a day of band rotation**

| Change at | Sequence | What happens |
|---|---|---|
| `06:00` | 40 m, 30 m, 20 m | three bands rotating; a frame goes out every two minutes, each band every six |
| `10:00` | 20 m, 17 m, 15 m, 10 m | the daytime high bands; each band every eight minutes |
| `18:00` | 40 m, 80 m | two bands, alternating; each band every six minutes with a gap between |
| `23:00` | 160 m | one band, so every third frame — the pacing rule at its plainest |
| `02:00` | 80 m RX, 40 m RX, 30 m TX | listen on 80 and 40 m between transmissions on 30 m (with RX on) |

### 7.7 SETTINGS

![WSPR settings](img/wspr-settings.png)

**From SETUP** and **Transmit** (power, TX audio gain, Enable radio TX) are on top; clock
correction, the radio model override and the TUNE power references are folded under
**ADVANCED**, remembered per browser.

| Setting | Meaning |
|---|---|
| **My callsign** / **My locator** | shown, not editable — change them in SETUP. The line beside the locator says what will actually be transmitted: **WSPR type 1 carries four characters**, so `JO70FD` goes out as `JO70`. |
| **Clock correction** | milliseconds, **shared with the JS8Call-ICOM page** but stored per device |
| **Radio** | `auto (from the radio)`, or force a model when the radio cannot be asked |
| **Power** | see [section 7.3](#73-power) |
| **TX audio gain** | 0.1–0.8, **shared with JS8Call-ICOM** — one modulator input, one level. The measured value in force is shown beside the field rather than in it, because a calibrated level can be 0.006 or 0.63 and the field steps in 0.05. |
| **TUNE power references** | how many bands have a reference, and a **Clear** button. A transmission whose forward power drifts more than 20 % from its band's TUNE reading is logged *power unconfirmed*. |
| **Enable radio TX** | the same pledge as on the JS8 page — one radio, one confirmation — and settable from either page. |
| **Receive** | the five decoder options of [section 7.10](#710-receiving-and-rx-spots): **Subtract decoded signals** (on), **Deeper candidate search**, **Wide window ±150 Hz**, **OSD for known callsigns** (on), **Quick mode** |

### 7.8 TX audio gain and CAL PLAN

![CAL PLAN](img/wspr-cal-plan-window.png)

The problem this solves: too little audio and the signal is weak, too much and the ALC
compresses it into splatter. The right level is the highest one that does **not** move the
ALC, and it is different for every band and every power setting.

**The single-shot tool** sits in SETTINGS on both the JS8 and WSPR pages —
**START CALIBRATION**. It keys a carrier on the band and power the radio is set to *now*,
raises the audio until the ALC just begins to act, and stores the level for exactly that
band-and-power pair.

**CAL PLAN**, in the top bar, does the whole matrix in one run.

![CAL PLAN on the JS8 page](img/js8call-cal-plan.png)

- Each **band is a row**, each **power a column**. **ADD BAND** and **ADD POWER** build the
  matrix; a power is a whole percentage of the radio's scale, and **four powers per band is
  the limit** — every column is another carrier on the air.
- Cells show their state: `measure` (ticked, nothing stored), the measured value (green),
  `no knee 0.600` (amber: a value stored without a measured knee — a ceiling, or set by hand;
  usable on the air, but RUN measures it), `stale …` (measured at another MOD level),
  `↻ 0.491` (you asked for it to be measured again), `·` or `(0.491)` (left out of the plan,
  with or without a stored value). Under each power the labels say which mode transmits at
  it, and a line above the grid lists the powers your modes use that the plan does not have
  yet, each with an **ADD** button — one run then covers JS8, WSPR and RTTY together.
- **A click on a cell opens its menu**:

  | Action | What it does |
  |---|---|
  | **MEASURE NOW** | keys this one cell at once: tunes, asks about the antenna, measures, puts the radio back. No other band, and no change to the MOD level. |
  | **RE-MEASURE AT RUN** | keeps the value for now and has the next RUN measure it again (`↻`); **KEEP THE VALUE** takes that back. Remembered until the page is reloaded. |
  | **LEAVE OUT OF THE PLAN** / **PUT IN THE PLAN** | whether RUN deals with this cell at all. Leaving a cell out does not delete its value. |
  | **DELETE THE VALUE** | removes the stored value; that band and power then transmit at the manual level until measured again. |

- **Under the grid, before you press anything, the panel lists exactly what RUN will key and
  why**, in order — `20m @ 100 % — stored without a knee (ceiling or hand-set)`,
  `40m @ 10 % — re-measure asked` — or says that there is nothing to key. If the first
  carriers move the MOD level, every ticked cell is measured again after them, and the list
  says so.
- **RUN** starts. **RE-MEASURE ALL** discards what is stored and does it again. **STOP** ends
  the run.
- **Before every retune to a new band the tool stops and asks whether the right antenna is
  connected.** That is the reason the run is interactive at all — it is about to key a
  carrier. Answer **connected**, **skip this band**, or **stop**. A checkbox beside the
  question arms the same answer for all the remaining retunes, so you can walk away.
- If nobody answers the question within 30 minutes the run gives up and releases the radio.
- A band skipped while others finish is returned to, not abandoned.
- **Only what is missing is keyed.** A band already calibrated at the radio's current MOD
  level costs no carrier and no antenna question — its stored result still takes part in
  choosing the MOD level. A new band is measured top power first, then straight on to its
  lower powers without retuning; the run only moves on once that band is done. **The band
  the radio is on goes first** when it has something to measure.
- The calibration is **shared by JS8, WSPR and RTTY in USB-D/LSB-D**: the mode does not
  matter, only the band and the power setting do, because the point where the ALC starts to
  act moves with the RF power the radio is set to. Mercury keeps its own table — its data
  bursts have much higher peaks than a steady tone. RTTY on real FSK needs no calibration.
- The **CAL PLAN button turns red by itself** when nothing is calibrated at all, or when the
  radio is sitting on a band that has never been measured.

The result is either a TX audio gain value or, where the audio path cannot reach the ALC at
all, a correction written to the radio's **MOD level** over CI-V.

> **This transmits.** Calibration keys a steady carrier at the power you set, repeatedly.
> Use an antenna you may legally transmit into, or a dummy load, and remember that a matrix
> of four bands × three powers is twelve carriers.

**Messages you may meet**

| Message | Meaning |
|---|---|
| `radio did not confirm the power` | the power change was not acknowledged; check the CI-V link |
| `carrier ran out before search finished` | the carrier ended before the knee was found; retry |
| `no knee found — ALC never acted, even at the maximum level` | check that the radio's MOD input is the LAN one, that its MOD level is not too low, and that RF power is not set higher than the audio path can drive |
| `the radio's DATA1 MOD input is set to 0, not 5 (LAN)` (IC-7610), `the radio's data-mode MOD input is set to …` (IC-705) | the modulator in the data mode does not listen to the network. Set the menu the message names (IC-7610: `MENU → SET → Connectors → MOD Input → DATA1 MOD → LAN`). Checked before anything is keyed. |
| `not calibrated for 20m @10% - using the manual 0.25` | that pair was never measured; the manual gain is used instead |
| **Continue** seems not to react on the first press | the PTT frame is still lit although PTT is already released. It does no harm — wait for the frame to go out. |

### 7.9 Radio setup help

![Radio setup help](img/wspr-setup-window.png)

The **`?`** at the left of the radio bar — on both the JS8 and the WSPR page — opens the
setup instructions for your transceiver. The detected model is preselected, and the buttons
along the top switch to any of the others, including **Other Icom** for a model the software
does not recognise.

For an IC-705 it lists, with the exact menu paths:

1. `MENU → SET → Connectors → MOD Input → DATA MOD` to **`WLAN`**
2. `MENU → SET → Connectors → MOD Input → WLAN MOD Level` to **25 %** as a starting point —
   and explicitly *not* to trim the audio by eye against the ALC meter, because the automatic
   gain tool measures it properly
3. `MENU → SET → Connectors → WLAN AF/IF Output → Output Select` to `AF`, and `AF SQL` to
   `OFF (Open)`
4. Mode **USB-D** with filter `FIL1` — the beacon selects the mode, not the filter
5. RF power at or below **10 W**
6. Break-in off — WSPR keys through the network, not through VOX

The panel also restates the power rule: the transmitted power in the WSPR message follows the
radio, so turning the knob changes what is reported, to the nearest legal WSPR level.

### 7.10 Receiving and RX SPOTS

The decoder is a port of WSJT-X's own `wsprd` and runs in the browser, in the background, on
the audio the page already receives for the waterfall. On the same recordings it decodes what
`wsprd` decodes, to the same SNR, DT and frequency, down to about −31 dB.

**RX** under the waterfall switches it on and off, independently of START, and the page
remembers where you left it.

- It listens **wherever the radio is tuned** — it never retunes by itself. With the beacon
  running, it decodes every frame between your own transmissions, on the band the TIME TABLE
  put the radio on.
- A two-minute cycle is **skipped** — and the summary says why — when you transmitted in it,
  when the dial moved during it (a retune in the last ten seconds, which is when the beacon
  changes band, does not count), when the radio did not report its dial, or when less than
  100 s of audio arrived.
- Decoding a busy cycle takes a few seconds on a computer and longer on a phone; if a phone
  cannot finish one cycle before the next is ready, switch on **Quick mode**.

**RX SPOTS** lists what was received in the chosen **period** — `last ½ h` (the default),
`1 h`, `6 h`, `12 h`, `24 h`, `7 days` or `all (30 days)`. The columns:

| Column | Meaning |
|---|---|
| **UTC** | start of the two-minute cycle |
| **DT s** | time offset of the signal against the cycle, in seconds — near zero when both clocks are right |
| **MHz** | frequency of the signal: the dial plus its audio offset |
| **Drift Hz** | how far the signal's frequency moved over the 110 s transmission; a stable transmitter shows 0 |
| **Call**, **Locator** | as decoded |
| **dBm**, **W** | the power the station reports, and the same in watts (37 dBm = 5.01 W) |
| **km** | distance from your locator, with an arrow along the bearing |
| **SNR dB** | signal-to-noise ratio in 2500 Hz, with a signal meter |
| **Up** | upload state — `✓` sent, `…` waiting, `–` kept here only |

**COLUMNS** shows or hides any of them, and **−** / **+** make the text smaller or larger, as
in the DXC window; the browser remembers both. **Click a column
heading to sort by it**, click again to reverse; the newest are on top by default. The period,
the sort and the filter box (callsign or locator) apply to the table, to the map below and to
SAVE alike. At most 1000 rows are drawn at a time; spots are kept **30 days** in the browser.

The table reads like the DXC window: **km** is shaded brighter the farther the station is
among the rows shown and carries an **arrow pointing along the bearing**; **SNR** carries a
six-step signal meter in front of the figure, shaded the same way.

**RX STATIONS MAP**, the section below, is the JS8 page's radar centred on your locator: one
dot per callsign heard in the period, placed by bearing and distance, its tooltip giving the
best report, how many spots, when last and on which bands. When the period spans more than
one band the dots take the band's colour and a legend appears. **LOG** spreads out nearby
stations when the map also holds DX. Stations without a locator (compound calls) are counted
as `no pos`.

| Control | Meaning |
|---|---|
| **UPLOAD** (in the section header) | sends the spots to **wsprnet.org** as WSJT-X does, under the callsign and locator from SETUP. **Off until you switch it on.** Amber when it cannot act: no callsign or locator in SETUP, or no internet. Without internet the spots wait and go out when the connection comes back (up to 24 h old); a cycle with nothing heard reports the receiver as listening. Spots received off a WSPR dial frequency, and hashed calls that could not be resolved (`<...>`), are never sent. The interface itself never talks to the internet — the browser does. |
| **DT** | the median time offset of the last 30 decodes. Near zero means the clock is right. |
| **SET CLOCK …** | appears when DT is 0.8 s or more off and GPS is not keeping the clock: writes the clock correction shared with the JS8 page. The correction holds ±1 s; a clock worse than that needs fixing at the computer (NTP). |
| **SAVE** | downloads the spots of the chosen period as **`ALL_WSPR.TXT`**, column for column the file `wsprd` writes, so WSJT-X tools and upload scripts read it. |
| **APPEND TO FILE…** | only where the browser lets a page keep writing to a file — the native build opened on `localhost`, not the interface over plain http. Each decoded cycle is then appended to the file you chose; after a reload the browser asks permission again. |

**Clock from GPS.** With an IC-705 that has a GPS fix, the page reads the radio's GPS time
every few seconds and **sets the shared clock correction by itself**; the status bar then reads
`clock … ms · GPS ±0.1 s`. Without a fix it falls back to the DT proposal above. A computer
clock more than a second off GPS gets a warning instead, because the correction cannot hold it.

---

## 8. DATA — Mercury file transfer

*Page by page, with numbered screenshots: [manual/en/data-mercury.md](manual/en/data-mercury.md) · [česky](manual/cs/data-mercury.md)*

**`/mercury.html`** — the **Mercury** tab of the DATA page.

### 8.1 What Mercury does

Mercury is a point-to-point file transfer mode for HF: call a station, exchange a file, hang
up — half-duplex with a full ARQ handshake, not a one-way broadcast. It runs the real Mercury
v2 / HERMES modem ([section 13](#13-component-licences)), compiled to WebAssembly and driven
from a background Worker, over the same ICOM-LAN audio path (AUD1) as JS8Call and WSPR — the
page needs a radio on ICOM-LAN and refuses to open without one, the same gate as the other two
DATA tabs.

Unlike the JS8Call page, Mercury is built to be transactional — open it, call, send, close —
but the waterfall and an ambient listening role run for as long as the page stays open, the
same lease-holding pattern JS8Call and WSPR already use. Mercury's session lease is its own,
separate from the one JS8Call and WSPR share: opening Mercury does not disturb a JS8Call or
WSPR tab already using the radio, and the reverse holds too. Only one of the three, and only
one device, can actually hold the radio at a time — a second attempt gets a takeover offer
([section 8.7](#87-a-transfer-running-elsewhere)).

### 8.2 Header: radio, timetable and CAL PLAN

The frequency button opens Mercury's own dial-frequency presets — a separate catalogue from
JS8's calling channels, built on the Winlink ARDOP/VARA-HF gateway convention rather than
JS8's calling frequencies, since the two are different traffic that would otherwise collide on
every band a station runs both on.

**TIMETABLE** and **CAL PLAN** work exactly like their JS8-page counterparts
([section 5.2](#52-header-radio-frequency-power-session),
[section 5.17](#517-frequency-timetable),
[section 7.8](#78-tx-audio-gain-and-cal-plan)), with one behavioural difference and one
mechanical one:

- The timetable retunes the radio whenever Mercury is monitoring — LISTEN on or off — not
  only while transmitting, because band-hopping is exactly what an idle, listening station
  needs. A due change waits out an active CALL/LISTEN session and applies the instant it
  clears, rather than forcing a retune mid-handshake.
- CAL PLAN keys Mercury's own **DATAC1 burst** rather than a steady tone, because a level
  calibrated against a tone does not carry over to Mercury's real, far peakier waveform. The
  grid, the antenna-confirmation prompt, and RUN/STOP are otherwise identical.

The rest of the bar — radio model, **AUD1**, link state and **Reconnect** — reads the same as
the JS8 and WSPR pages. Mercury has no operator-set power percentage of its own in the header;
that readout is read-only, showing whatever the radio is set to. The power Mercury actually
writes on load lives in SETTINGS ([section 8.8](#88-settings)).

**LISTEN**, at the right of the bar, is the one header control the other two pages don't have.
With it on, this station may answer an incoming CALL unattended, and the indicator glows red —
the same "may transmit at any moment" convention as WSPR's TUNE and beacon lights — because
that is exactly what it means. With it off, Mercury cannot be reached, even with the page
open, but the waterfall and this station's own audio keep running regardless of LISTEN, from
the moment the page loads: you can always see whether the band and the audio path are alive
without exposing the station to an unattended CALL.

### 8.3 Waterfall

The same 500–2700 Hz display as JS8/WSPR ([section 5.3](#53-waterfall)), read-only — Mercury's
ARQ modem picks its own bandwidth, so there is no offset to click. It goes blank during this
station's own transmission, the same convention as the other two pages.

### 8.4 Calling a station, and CQ

Type the other station's callsign — `OK2XYZ` — into **Station callsign** and press **CALL**.
Mercury dials out and retries the CALL/ACCEPT handshake on its own, using the retry counts and
interval set in SETTINGS. Both CALL and an auto-answered incoming call need this station's own
callsign set in SETUP → Identity first, and both need an active session — LISTEN on, or a CALL
already under way — an idle, unarmed page cannot transmit at all.

**CQ** broadcasts this station's own callsign to anyone listening, sendable at any point a
call/listen session is running, including mid-transfer. It only says who is listening, not who
can be worked — hearing it still needs the other station tuned in and decoding. Replies appear
beside the button as they come in: `Heard: OK2XYZ (50 Hz)`, the number being the bandwidth of
the signal that was decoded. The list is cleared each time a new session starts.

### 8.5 Connection test and live status

Once a CALL is answered — or an incoming one accepted while LISTEN is on — **CONNECTION TEST**
reports what the handshake measured, once: the peer's callsign, the SNR each way, and the mode
Mercury picked for the link, e.g. `Connected with OK2XYZ · SNR RX +4 dB / TX +2 dB` /
`Recommended mode: DATAC3`.

A separate **STATUS** section appears only **while the connection is actually up**, and
disappears the moment it ends — nothing here is left showing a stale number. It carries the
same SNR reading kept live, both ends' current mode and that mode's nominal bit rate, and a
running count of clean versus retried frames for this connection — `Frames: 12 clean, 2 needed
a retry (86% clean)` — noting when few retries are left on the frame currently in flight.

### 8.6 Sending and receiving a file

Pick a **File**; Mercury shows its size immediately and, once connected, an estimate of how
long the send will take at the current mode's rate. **SEND** stays disabled until both a file
is chosen and the call is connected. A progress bar and running byte count track the transfer;
**CANCEL** stops it — which also ends the connection, since there is no partial-abort, and a
cancelled send or receive keeps only what already went across.

An incoming file needs nothing beyond LISTEN being on: it downloads automatically and, once
complete, appears as a link to save with its size beside it.

Two limits worth knowing: the **transfer size limit** set in SETTINGS (default 200 KiB, hard
cap 250 KiB — [section 8.8](#88-settings)), and that a cancelled or otherwise interrupted
receive keeps its partial bytes and can resume on a later reconnect with the same peer instead
of starting over.

### 8.7 A transfer running elsewhere

Opening Mercury on a second device while a transfer is already running elsewhere does not show
the generic "session busy" panel JS8/WSPR use — it names the file and its progress:

> **Mercury transfer "foto.jpg", 43% done, ~24 min remaining. Take over and cancel?**

**TAKE OVER AND CANCEL** ends that transfer and hands this device the radio.

### 8.8 SETTINGS

**Power** is on top, with a pointer to CAL PLAN (Mercury's own calibration); the retries,
timing, mode ceiling and transfer size are folded under **ADVANCED**.

Everything here lives on the interface itself, not this browser — every device sees the same
values — and is picked up **only at the start of the next CALL or LISTEN session**, never
mid-transfer. The section locks while a session is already running.

| Setting | Meaning |
|---|---|
| **Power** | Mercury's own target transmit power, applied on page load and after a reconnect, same auto-apply convention as JS8/WSPR ([section 7.3](#73-power)) — but its own value, not shared with them, because different modes want different power. Leave it blank to leave this radio's power alone. |
| **CALL retries** / **ACCEPT retries** / **DATA retries** / **DISCONNECT retries** | how many times each step of the ARQ handshake retries before giving up. Defaults 4 / 4 / 10 / 2. |
| **CALL/ACCEPT interval** | seconds between retries of the CALL/ACCEPT handshake; `0` uses Mercury's own built-in table. |
| **Retry-downgrade threshold** | consecutive retries on one frame before Mercury forces the link down to a slower, more robust mode. Default 2. |
| **Mode ceiling** | the fastest mode this station will pick for its own transmissions — the peer can still answer on anything up to it. Default DATAC3. |
| **Transfer size limit** | the largest file this station will queue to send, in KiB. Default 200, hard cap 250 — Mercury's own session buffer cannot hold more regardless of this setting. |

**SAVE** writes the fields to the interface. **RESET TO DEFAULTS** loads the factory values
into the fields but does not save them until SAVE is pressed.

---

## 8b. DATA — OHF

**`/ohf.html`** — the **OHF** tab of the DATA page. It is described page by page, with numbered
screenshots, a quick guide and pictures from a real link:
**[manual/en/data-ohf.md](manual/en/data-ohf.md)** · [česky](manual/cs/data-ohf.md).

OHF is open-hf-2800 by NT7S ([section 1.2](#12-standing-on-other-peoples-work)): an HF data
modem whose speed adapts in steps called gears, from 80 b/s in 500 Hz to about 10 kb/s in
2.8 kHz. The page calls CQ and sends datagrams and chat without a link; it sets up a **link**
for reliable chat and files; it works **Rapid QSO** on 500 Hz for POTA, SOTA and contests,
logged to QRPLog's **OHF** log; and it carries **Winlink e-mail** (PAT MAIL) over a link. It
needs a radio on ICOM-LAN in **USB-D** and holds the same single-operator session as the other
DATA tabs ([section 12](#12-transmit-safety)). It runs on the ESP32 and on a PC or Raspberry Pi.

---

## 8d. DATA — TIME

UTC from a long-wave time signal, for the computer's clock or for WIFILT's own (PC, Raspberry Pi, Android).

*Page by page: [manual/en/data-time.md](manual/en/data-time.md) · [česky](manual/cs/data-time.md)*

---

## 8c. WATCH — the data pages from another browser

**`/watch.html`** — PC and Raspberry Pi builds only. It is described page by page:
**[manual/en/watch.md](manual/en/watch.md)** · [česky](manual/cs/watch.md).

While one browser holds the session and operates a DATA page, up to 8 other browsers can follow
it here: decoded traffic, stations, transfer state and, if allowed, the waterfall and the
receive audio. A viewer cannot transmit, tune or take the radio over. It is switched on in
SETUP → Web server, and the *held elsewhere* card of the DATA pages offers **WATCH WITHOUT
TAKING OVER**.

---

## 9. SETUP

*Page by page, with numbered screenshots: [manual/en/setup.md](manual/en/setup.md) · [česky](manual/cs/setup.md)*

**`/setup`**

The six guided steps are described in [chapter 2](#2-first-run). This chapter is the
reference for the sections themselves — the full editors that sit inside and below the
steps.

Below the steps the page has two groups. **Calibration and modes** holds the TX audio gain
overview ([section 9.6](#96-tx-audio-gain)) and buttons that open the SETTINGS of each mode
page — JS8, WSPR, RTTY, Mercury — directly (`/data.html#settings` and so on): settings every
mode shares live here, each mode's own settings live on its page. **Advanced — not needed
for a first QSO** holds DX Cluster, the remote CW key, TrxNet, LOG and the remote management
of unattended operation.

Each section carries a badge saying where its values live:

| Badge | Store | Survives a firmware update |
|---|---|---|
| `eeprom` | NVS on the interface | ✅ |
| `config` | the interface's own configuration partition | ✅ |
| `eeprom + config` | both | ✅ |
| `live` | nowhere — running state only | ❌ resets on restart |

Everything except the guided radio walk is applied by **Save & Restart** at the bottom. The
browser waits while the device reboots and comes back on its own.

### 9.1 WiFi

`eeprom` — two networks, SSID and password each.

At boot the device scans first and starts with whichever configured network is actually on
the air, strongest signal first. If that one refuses it alternates to the other; after four
failed attempts, or when neither network is on the air, it falls back to AP mode. AP mode is
otherwise reachable only from the USB-C serial console.

The handover screen, the QR code and what happens in AP mode are covered in
[section 2.2](#22-the-five-steps).

### 9.2 Identity

`eeprom` — **My callsign** (`OK1HRA`) and **My locator** (`JO70FD`).

This is the single source of truth. The DX cluster logs in with the callsign, JS8 transmits
it, WSPR encodes it, and the logbook stamps QSOs with it. The JS8 and WSPR pages show both
values but cannot change them.

### 9.3 Radio

`eeprom + config`

![Radio section](img/setup-radio.png)

**Shared CI-V bus** — one setting for the whole physical serial bus: **USB and CI-V serial
baudrate**, `1200 / 2400 / 4800 / 9600 / 115200`. Every radio whose connection is CI-V uses
it, and so does the USB serial console.

Below that, three slots share one editor, selected with the **TRX1 / TRX2 / TRX3** tabs. Each
tab shows the slot's label, its transport and whether it is answering.

| Field | Meaning |
|---|---|
| **Label** | up to 10 characters; this is the name shown on the QRPLog buttons and in the band decoder |
| **Connection** | `ICOM-LAN`, `TRXNET` or `CI-V` |
| **Radio IP address** | for ICOM-LAN, with a **Scan** button that sweeps the network |
| **Network username** / **Network password** | the credentials you invented in the radio's Network Control menu |
| **CI-V address** | hex, e.g. `A4` for an IC-705 |
| **Peer NET_ID** | for TrxNet, the two-hex-digit identity of the peer device |
| **Test & identify radio** | log in once and read the model back |

TRX1 is always active; TRX2 and TRX3 have an enable checkbox.

**LOCAL-TRX** — a checkbox beside the connection, for pointing this slot at the
[local-trx bridge](#16-local-trx--any-radio-on-a-pc) instead of at a real radio. Ticking it
fills in what a bare `local-trx` install expects: CI-V address `A6`, and a user name and
password it ignores outright. **The address it fills in depends on where WIFILT is running.**
On a PC install it fills in `127.0.0.1`, because `local-trx` is on that same machine; on the
ESP32 board it deliberately leaves the address alone, since loopback there would point at the
box itself — type the LAN address of the PC running `local-trx`. The **Scan** button can never
find it, so once an address is entered the page probes it directly, and a *local-trx detected
— open its settings* link appears when it answers.

**Saved configurations** — each slot keeps its own named list of connection settings. Type a
name and press **Save** to store the slot as it stands — label, connection, CI-V address,
NET_ID, LAN address, credentials, the LOCAL-TRX flag, and on TRX1 the CW-announce checkbox —
then pick it from the menu to bring it back, or **Delete** to drop it. Saving a name that
already exists overwrites it. **Picking a configuration only fills the form**; it reaches the
radio like any other edit, at the next *Save & Restart*. This is for a slot that swaps between
physical radios — the borrowed set for a contest, the local-trx bridge, the club station —
without retyping everything each time.

The drop-down is also a **read-out**. It shows the saved configuration the fields currently
hold, worked out by comparing them, so it is right after a reload and it goes back to
**— new configuration —** the moment you change an address. That is why the placeholder cannot
be picked: it is an answer the page works out, not a choice. To start a new configuration, just
type a new name in the box beside it. The comparison is scoped to what the chosen connection
actually writes, and it reads blank fields the way the interface reads them, so a configuration
you just saved always reads back as the one in force.

Two things deliberately stay out of that comparison. The **Label** is not part of it — the
interface adopts a radio's own model as the label when it first answers, and a configuration
should not lose its name because of that. Neither is **Active**: whether a slot is in use is a
property of the slot, so loading a configuration onto a switched-off slot does not switch it on.

> **ICOM-LAN may be used by only one slot.** The audio path and the single-operator lock
> belong to one radio. The form enforces it: once a slot is on ICOM-LAN, the option
> disappears from the others, and saving anyway is refused.

**The radio's TX buffer follows the network.** On ICOM-LAN the radio holds a little TX audio
before it plays it, to ride out late packets; how much is asked for when the interface
connects. A wired radio needs very little, a radio on Wi-Fi (the IC-705 has nothing else) a
good deal more: with the fixed 150 ms every client used, an IC-705 on Wi-Fi ran dry and cut
pieces out of its transmissions. For an IC-705 the interface now measures how late the radio's
RX audio arrives (the same path, the other way), and asks for 1.5× that plus 60 ms, 300–500 ms
in 50 ms steps. It never starts below 300 ms: at 150 ms an IC-705 lost 7 of 20 OHF bursts to
45–340 ms holes, at 300 and at 500 ms none of 40 (measured on air, 2026-12-24). It goes up as soon as the path needs it and comes down only after ten quiet
minutes. A wired radio gets a fixed 300 ms: an IC-7610 hands out its audio in clumps of its own
(up to ~170 ms late on a 2 ms network), so measuring the path tells nothing, but at 150 ms its
transmissions do slip. JTTY rode over it unnoticed; an OHF burst at 2400 Bd did not. About
every third one had a 20–40 ms hole of silence in the middle (header decoded, payload lost),
and at 300 ms none had one (measured on air, 2026-12-11).
**PTT follows the buffer too.** After the last packet the interface keeps PTT down for the
radio's buffer plus 50 ms (never less than 150 ms), so the radio plays out everything it
holds. With a fixed 150 ms an IC-705 holding 500 ms lost the last third of a second of every
transmission.
A change takes a reconnect, so it waits until no DATA page holds the audio and the radio is
receiving; the value is remembered per radio address (`/lan-txbuffer.json` on the interface),
so the next start begins with it. The buffer is TX latency, which a modem that times its
replies adds to its round trip by itself. `/state` shows `rxJitterMs`, `txBufferMs` and the value the next connection will use,
`txBufferNextMs`; nothing needs setting.

**Announce WiFi IP via CW on first connect** — when the interface first links to a full-CAT
radio, it reads its own IP address to you in Morse. This is **sidetone only, by design**: it
snapshots the radio's mode, break-in, AF and RF gain, forces break-in **off** and RF gain to
minimum, plays the address, and puts everything back. **It never transmits.** It ships
switched off, because an operator who has just been handed the address on screen did not ask
to hear it.

**RADIO CONFIG INCOMPLETE** appears beside the section title when a slot is half-configured.

### 9.4 DX Cluster

`eeprom`

![DX Cluster settings](img/setup-dx-cluster.png)

| Field | Meaning |
|---|---|
| **Cluster** | a list of clusters that answered every probe in a test, and the Reverse Beacon Network feeds (skimmer spots only, and a lot of them); picking one fills host and port, *Custom…* leaves them to you. The first is **IonoSpotter**, `ionospotter.remoteqth.com:7300` |
| **DXC host** | hostname or IP of the telnet server, e.g. `ve7cc.net` |
| **DXC port** | telnet port; commonly `7300` or `23` |
| **Rotator map host** | host, or `host:port`, of an IP-rotator whose map should show these spots — `ip-rotator.local`. **Empty turns the feed off**, which is the default. What it does is [section 4.6](#46-feeding-the-spots-to-a-rotators-map); the interface itself never talks to the rotator, the DXC page in your browser does. |
| **IonoSpotter map in the DX cluster**, **IonoSpotter address** | the IonoMap button in the DX cluster and the spotter it shows; off by default. See [IonoMap in the DXC manual](manual/en/dxc.md#ionomap--ionospotters-map) |

The section says which callsign it will log in with, taken from Identity. There is nothing
to type here — a second copy of the callsign is a second thing to get wrong.

### 9.5 TrxNet

`eeprom`

![TrxNet settings](img/setup-trxnet.png)

TrxNet is a peer-to-peer link between RemoteQTH devices on the same network.

| Field | Meaning |
|---|---|
| **Own NET_ID** | this device's identity, two hex digits. **`00` disables TrxNet.** Must be unique on the network. The device name is derived from it. **Use IP last octet** fills it from the address the device was given. |
| **UDP port** | discovery and CoAP port; every device on the network must use the same one. Default `5683`. |
| **Priority prefixes** | space-separated device-name prefixes kept in the peer table when it fills up. Default `OI3 ANT`; empty turns priority off. |
| **Linear amplifier NET_ID** | the peer NET_ID of an EXPERT 1K-FA reachable over TrxNet as `PA.XX`, two hex digits. **`00` = no amplifier.** Set it and QRPLog grows the **PA** button described in [section 3.14](#314-pa--the-linear-amplifier). The amplifier's own daemon has to be started so it accepts commands, and this device's name has to be on its allow list if it uses one. Which radio the amplifier follows is set **on the daemon**, with `--trxnet-freq-from` naming the one peer in front of it; the palette takes it from there. |

**Network devices** below lists the peers seen right now, live.

The protocol is documented in [docs/trxnet.md](docs/trxnet.md).

### 9.6 TX audio gain

`config`

![TX audio gain](img/setup-tx-audio-gain.png)

This section **shows** the measured ALC knees as one table per radio: **bands are rows,
powers are columns**. It is hidden entirely unless some slot carries ICOM-LAN, because
without the network audio path there is nothing to calibrate.

**One calibration serves JS8, WSPR and RTTY (USB-D/LSB-D).** The mode does not matter; the
band and the power setting do, because the point where the ALC starts to act moves with the
RF power the radio is set to. Each mode sets its own power, so the small labels under a
column say which mode transmits at that power (JS8's percentage, WSPR's dBm level converted
for this radio, RTTY's percentage). An empty cell `·` under a mode's label is a calibration
that mode is missing.

- A green value is measured. An amber one was measured at a different MOD level than the
  newest calibrations and is probably stale — the radio's MOD level moved since.
- Hover a cell for the knee, the MOD level, the date and how far the MOD level is from ideal;
  **×** in the cell forgets that one.
- **Mercury** has a line of its own: its data bursts peak about 7.5 dB above a steady tone,
  so it keeps a separate table, measured by CAL PLAN on the Mercury page.

| Control | Action |
|---|---|
| **CALIBRATE (WSPR PAGE) ↗** | opens the single-shot calibration; see [section 7.8](#78-tx-audio-gain-and-cal-plan) |
| **Forget all** | discard every stored calibration |

Set the band and the power you want to measure **first** — a calibration describes the radio
as it stands, and it is filed under that exact band and power. A whole matrix at once is what
**CAL PLAN** in the DATA page top bar is for.

### 9.7 LOG

`config`

![LOG settings](img/setup-log.png)

| Field | Meaning |
|---|---|
| **Blocked DXCC list** | DXCC entity names to exclude, one per line. The field carries a sample list to show the format. |

> This section used to carry three more fields — `RST default SSB/FM`, `RST default CW/RTTY`
> and `Manual mode for Phone`. They were saved and served, and nothing ever read them: the
> report prefill came from built-in defaults and phone was unconditionally manual. They were
> removed in REV 20260810 rather than wired up. A report is either the convention — `59` on
> phone, `599` on CW, RTTY and the data modes, read from the mode the radio reports and nothing
> to set — or it is what the operator types into the QSO form, and
> [§ 3.4](#34-working-a-station) covers that.

The blocked list has two different effects, which is worth knowing before you use it:

- In **QRPLog** a matching callsign is refused at logging time, with `⛔ BLOCKED: <country>`,
  and it is not put into Call from the RTTY palette, the RTTY page or a DXC spot
  ([§ 3.9](#39-blocked-dxcc)).
- On the **DATA page** those stations are **hidden entirely** — from the stations table, the
  traffic list, the map and every automatic function. They are discarded silently, with no
  error, and transmission to them is refused outright.

### 9.8 Remote CW key

`eeprom`

![Remote CW key](img/setup-remote-cw-key.png)

Key TRX1 from a [Paddle2IP](https://github.com/ok1hra/paddle2ip) — a paddle on an M5Stack
Dial that runs its own iambic keyer and sidetone and sends the key edges over the network,
stamped with the keyer's exact times. The interface answers it the way an Open Interface III
does, so the paddle shows this radio's frequency, mode and the link quality.

| Field | Meaning |
|---|---|
| **Accept a Paddle2IP** | listen for the paddle. Off by default. |
| **Keying** | how the edges reach the air — see below |
| **UDP port** | where the paddle sends to. Default `5690`, the paddle's default too. In Paddle2IP enter this interface's address and this port as the server. |
| **Shared key** | 32 hex characters, the same in both. Paste the key Paddle2IP shows (its whole `[RkeyKey=...]` line works too), or press **Generate** here and type this one into the paddle. Packets signed with any other key are ignored, and so are replayed ones. |
| **Playout delay ms** | KEY output only, shown only there: how long after the paddle each edge is played. Used when *Delay D* on the paddle is `0`. LAN 30, internet 80–150, LTE 200 and more; it raises itself after a late edge. |

All of it takes effect after **Save & Restart**.

**The two ways of keying.** ICOM-LAN has no way to key the transmitter edge by edge: the only
CW the radio takes over the network is text for its own keyer (CI-V `17`). So the choice is:

| | **Radio keyer (CI-V text)** | **KEY output (cable)** |
|---|---|---|
| How | the edges are decoded back into characters and the radio's keyer sends them | the interface closes the **KEY** jack itself, each edge a fixed delay after the paddle |
| Needs | nothing but the radio link — works over ICOM-LAN, over CI-V and on the PC build | the interface box, a cable from **KEY** to the radio's key jack set to a straight key (an IC-705 is switched by itself, below) |
| On the air | about one character late (a character is known once its letter gap has passed), in the radio's timing | the operator's own timing, the playout delay late |
| Speed | the radio's keyer speed is set to the paddle's WPM on connect and on every change, so QRPLog's CW macros go out at that speed too. The radio keyer stops at 48 WPM. | anything the paddle does |

**IC-705 and the KEY output.** The IC-705 has a single KEY jack, and its *Key Type* decides
whether that jack is a paddle or a straight key. So for each over the interface switches it
to **Straight** over CAT (CI-V `1A 05 02 55 00`), holds the paddle's edges until the radio has
taken it, and switches it back to **Paddle** (`… 02`) once the key has been up for 2 s — or after
an abort. Pauses under 2 s stay one over, so a QSO does not flip it between words. The first
mark of an over waits about 80 ms for the switch, which the playout delay normally absorbs. The
radio's own paddle keys as a straight key while an over is on. If the interface restarts in the
middle of one, the radio is left on Straight. The live block shows the current key type.

Either way the radio has to be in **CW or CW-R** — nothing is keyed in any other mode — and
transmits only with **BK-IN** on (semi or full); with BK-IN off it plays the sidetone and
nothing else, which is fine for practice. The live block says which. Prosigns go
through: a character keyed with no letter gap that is no character of its own (`SK`, `AS`, …)
is sent as the two letters joined with `^`, so the radio keys exactly the same elements.

The paddle box decides when a word ends; spaces come from its pauses (5 dits and more). A
pause of more than 3 seconds starts a new over without a space.

**Safety.** Nothing is keyed unless the radio is linked and in CW. A link that falls silent
releases the key within 0.3 s, a single key-down is cut after 3 s, and after any of that — or
lost packets, or a new session — the stream stays **muted until the next word**, so a broken
character never goes out. With the KEY output the key is released by its own timer, whatever
the rest of the interface is doing.

**Paddle** below shows the link live: who is connected, the radio's state, the paddle's WPM,
packets received and edges lost or late, and the text it keyed, decoded (`<SK>` = joined
characters, `*` = a character cut by an abort). *Refused* counts packets with a wrong key or
tampered with. *Aborts* names the last reason — `radio not ready` means the IC-705 did not take
the key-type switch within 3 s.

### 9.9 Remote management of JS8 unattended operation

`live`

![Remote management](img/setup-remote-management-js8.png)

Arm, monitor and revoke JS8 unattended operation from any device on the network — a phone in
another room, or over a VPN from work.

It configures and watches; **it does not replace the modem tab**. The JS8 page must stay open
and visible on the station computer for anything to transmit at all.

| Element | Meaning |
|---|---|
| status grid | the current arming state, how long is left, and what the station is doing |
| **Revoke now** | disarm unattended operation immediately |
| extend | lengthen the arming window |
| **Recent events** | a log of what the unattended station has done, newest last |

Because this is running state and nothing else, it resets when the device restarts. That is
deliberate: a station should not come back from a power cut still armed.

### 9.10 Save, download and upload the configuration

**Save & Restart** at the bottom of the page writes everything and reboots.

Below that:

| Control | Action |
|---|---|
| **↓ Download config** | save the whole configuration as a JSON file |
| **↑ Upload config** | restore one |

Download a copy before any firmware update, and before any experiment you might want to
undo. When restoring a device from scratch, upload the file **first**, before setting
anything by hand.

The file holds the whole station: WiFi, the radios and their saved presets, identity, DXC,
CW and frequency memories, the remote CW key with its shared key, the log settings and QRPlog
macros, every TX audio calibration,
the JS8, WSPR, RTTY and Mercury settings (including their band schedules), the Mercury
tuning, the GIT LOG SYNC repository **and its token**, the band decoder, the web
server's pacing switch and, on the Linux build, the remote access **pairing code**
([section 9.12](#912-remote-access)).

The file holds passwords and keys in plain text: the WiFi and radio LAN passwords, the
remote CW key's shared key, a GitHub token that can write to your log repository and the
VPN pairing code, which is access to the station from the internet. Keep it as private as
those. If a copy gets out, revoke the token on GitHub
([section 3.15](#git-log-sync)).

Not in it:

- the **QSO log** — it lives in the browser; back it up in LOGSYNC ([chapter 10](#10-logsync));
- the **MSG BOX** — stored messages cannot be exported;
- what belongs to one computer rather than the station: its clock correction, the tone the
  RTTY decoder is listening on, the DXC filters and which panels are open. A firmware
  update does not touch these — they stay in that browser.

The page footer links to the licence notices the device serves from its own filesystem.

### 9.11 Web server

`eeprom`

| Field | Meaning |
|---|---|
| **Slow page loads down for the radio link** | while an ICOM-LAN radio is connected, page files go out only as fast as the radio link stays healthy. On by default on the interface box, off on the PC build. |

The interface has one WiFi transmit queue for everything it sends. Opening a page pushes
up to 2 MB of files into it (the JS8 page alone: modem, decoder, dictionary), and while it
is full the radio's control and CI-V packets and the RX audio to another browser wait behind
them. Without pacing, a second browser opening the JS8 page while the first one listened
could make the radio look switched off for a few seconds (frequency `0`, mode `OFF`, PWR-OUT
low) and break up the audio, although the LAN session itself never dropped.

With pacing on, the file slows down by itself — to half, and again, down to about 16 kB/s —
whenever the radio asks for a lost packet again, its pings come back late or stop, or the RX
audio to a browser falls behind; while the link stays clean the speed climbs back. With no
radio connected nothing is slowed. A page may take longer to load while audio streams. Each
file that had to be slowed leaves one line in the serial log, e.g.
`HTTP| paced /js8-jsc.bin.br 863511 B in 14210 ms, 6 cuts 2 holds, now 48 kB/s`.

Turn it off if pages load too slowly and the radio link has never suffered.

### 9.12 Remote access

`config` · Linux build only — the section is not there on the interface box or on Windows.

The station in a private VPN across the internet, through the supernode on remoteqth.com: what
it is, how to set it up and what to do when it does not connect is
[section 1.9](#19-remote-access-over-the-internet-pc-and-raspberry-pi). Nothing here waits for
**Save & Restart** — each control acts at once, and the state shown is the computer's own, so two
browsers never disagree.

The section title carries the state: **NOT INSTALLED**, **NOT PAIRED**, **OFF**, **n2n MISSING**,
**STARTING**, **CONNECTING**, **CONNECTED · 2 devices**, **SUPERNODE LOST** or **ERROR**.
The first paragraph links *How to connect, step by step* to section 1.9 of this manual; under
**Advanced** a link leads to the n2n edge for a computer without WIFILT on the download page.

| Control | Action |
|---|---|
| **INSTALL n2n** | installs n2n 3.1.1 — the copy built for this release, or a build from source where that does not run (shown while it is missing); the progress and the build log appear under it. Not offered on a locked Raspberry Pi — the `pi-setup` step does it there |
| **CREATE NEW NETWORK** | the first device: a new network with a new pairing code; this device joins it at once |
| **Pairing code** + **JOIN** | every other device: the code of a device already in the network |
| **Connected to the VPN** | on/off without forgetting the code |
| **Device name** + **SAVE** | how this computer appears on the others, up to 15 of `A-Z 0-9 / . _ -`; by default the callsign and `RPI` or `PC`. The VPN address is derived from it, so a new name means a new address |
| **Pairing code** — **SHOW** / **HIDE**, **COPY**, **QR** | the code of this network: shown, copied (the button says **COPIED**), or as a QR code for a phone |
| **Devices in this VPN** | the other devices: name, VPN address, *direct* or *via supernode*, when last heard, and **open ↗** to open its web interface |
| **EXPORT CONNECTION SHEET (.html)** | downloads `wifilt-vpn-<name>-<date>.html`: one self-contained page (no script, nothing fetched — it opens offline and prints) with the pairing code and its QR, this station's and the other devices' VPN addresses, supernode, community, key and encryption, and the steps for another WIFILT, a Linux computer without WIFILT (the `edge` command filled in), hin2n on Android, the `/etc/hosts` line and the usual connection problems. **It gives access to the station: keep it like a password** |
| **Advanced** → **Supernode** + **SAVE** | another n2n 3 supernode, `host:port`; every device of the network must use the same one. Empty = `remoteqth.com:82` |
| **Advanced** → for another n2n 3 client | supernode, community, key and encryption, for *hin2n* or an edge by hand — filled once the code is shown |
| **LEAVE NETWORK** | this device forgets the code and leaves; the others keep it |

The state block above the switch shows this device's name and VPN address, the supernode and
when it last answered, and *This page is connected through this VPN* when it is. A line under
the controls reports the last action: *Working: …* while it runs, and for a while afterwards
what happened — including *Your last change was undone and the previous settings are back*
when a change made through the VPN cut you off.

In the navigation bar, next to the computer's own WiFi signal, **VPN · 2** says the station is in
its VPN with two other devices, and a red **VPN ✕** that it should be but the supernode does not
answer. Both lead here.

---

## 10. LOGSYNC

*Page by page, with numbered screenshots: [manual/en/logsync.md](manual/en/logsync.md) · [česky](manual/cs/logsync.md)*

**`/datasync`** — opened from **SETUP → LOGSYNC**; it has no tab of its own in the top bar.
Everyday sync and backup is GIT LOG SYNC ([section 3.15](#git-log-sync)); LOGSYNC stays for
the backup file, import and syncing two devices directly.

![LOGSYNC](img/logsync.png)

### 10.1 Where your QSOs live

QSO records are stored in **this browser, on this device**, in IndexedDB. The ESP32 does not
store them. The only copy outside the browser is the one you make: a backup file from here,
or GIT LOG SYNC to a GitHub repository ([section 3.15](#git-log-sync)).

> **The records are tied to the exact address you used to open the interface** — URL *and*
> port. `http://192.168.1.50`, `http://192.168.1.50:80` and `http://wifilt.local` are three
> separate storage locations to a browser. Open the same interface by a different name and
> the log will look empty although nothing was lost. Pick one address and stay with it.

If browser storage is cleared, or you change device or browser, the records may be gone for
good. Firefox is the most aggressive about this, which is why it gets a standing warning bar
with four remedies: bookmark the page (Firefox protects IndexedDB for bookmarked origins),
add a storage exception, export a backup after each session, or set up GIT LOG SYNC.

### 10.2 Pairing and syncing

![Pairing](img/logsync-pairing.png)

Synchronisation happens in two steps:

1. The two browsers exchange connection information **through the ESP32**. The ESP32 is only
   used to introduce them.
2. The QSO records then transfer **directly between the two browsers over WebRTC**. The
   interface neither relays nor stores anything during the transfer.

A local network connection is required — the same WiFi or LAN. Internet connections are not
supported, because no STUN or TURN servers are involved.

**Two browsers on the same interface:** press **Sync** in both. The first device waits, the
second connects automatically.

**Two browsers on different interfaces:** enter the address of the *other* ESP32 in
**Other ESP32 address** first, so this browser knows where to look.

While waiting, the page shows *Waiting for the other device…* with a **Cancel** button. On
the receiving side an offer appears naming who wants to sync, with **Accept** and
**Reject**.

### 10.3 Sync status

![Sync status](img/logsync-sync-status.png)

Every field has an **ⓘ** button explaining it.

| Field | Meaning |
|---|---|
| **Device ID** | this browser's identity in the sync mesh |
| **Local QSOs** | records held here |
| **Last seq** | the last sequence number this device issued |
| **Remote QSOs** | records held by the peer |
| **Known devices** | how many devices this database has met |
| **Est. DB size** | approximate storage used |
| **Phase** | where the current transfer has got to |
| **Remote device** | who is on the other end |
| **Sent** / **Received** | records moved in each direction |
| **Batches** | how many batches were exchanged |
| **Errors** | failures during the transfer |

> **"Done" means both directions finished.** A sync is only complete when the sending *and*
> the receiving halves are done, so a transfer still in progress will never claim to be
> finished — and a peer that cancels after a completed transfer does not turn it into a
> failure. It has been tested at 16 000 QSOs.

### 10.4 Backup and restore

![Backup and restore](img/logsync-backup-restore.png)

**Export backup** downloads the complete database — QSOs, logs, settings and sync metadata —
as a single JSON file. **Import backup** reads one back.

This is the only real protection for your log. Do it after each session.

### 10.5 Importing ADIF, Cabrillo and EDI

![Import](img/logsync-import-adif-cabrillo-edi.png)

Bring QSOs from another logger into a **new log** in the database. Choose the file and press
**Import**; the format is detected automatically. Unrecognised files are refused with
*"Unknown format. Supported: ADIF, Cabrillo, EDI."*

The importer reports progress and finishes with **Done ✓**, or offers **Retry**.

---

## 11. BD — band decoder

*Page by page, with numbered screenshots: [manual/en/bd.md](manual/en/bd.md) · [česky](manual/cs/bd.md)*

**`/bd`**

The **BD** tab is hidden unless the interface is a RemoteQTH board of **hardware revision 04
or later**. On any other board, including a bare ESP32 module, the tab does not appear and
the page politely says the feature needs that hardware. Its absence is not a fault.

The band decoder switches physical outputs according to the radio's frequency — antenna
relays, amplifier band inputs, filter banks.

| Control | Meaning |
|---|---|
| **Freq source** | which radio drives the decoder: `TRX1`, and `TRX2` / `TRX3` when those slots have been given labels of their own |
| **Defaults** | restore the standard band plan |

The table has **16 rows**, each defining a frequency window and the outputs it asserts:

| Column | Meaning |
|---|---|
| **fMin (kHz)** | lower edge of the window |
| **fMax (kHz)** | upper edge |
| **OUTPUTS 1–16** | a checkbox per output; tick every output this band should assert |

Every row whose window contains the current frequency contributes, and their outputs are
**OR-ed together** — overlapping rows assert at the same time, which is how one frequency
can drive both a band relay and a shared filter. A row with `fMin` and `fMax` both zero is
unused.

The factory defaults are one row per band, each asserting a single output:

| Row | Range (kHz) | Output |
|---|---|---|
| 160 m | 1810 – 2000 | 1 |
| 80 m | 3500 – 3800 | 2 |
| 60 m | 5351 – 5367 | 3 |
| 40 m | 7000 – 7200 | 4 |
| 30 m | 10100 – 10150 | 5 |
| 20 m | 14000 – 14350 | 6 |
| 17 m | 18068 – 18168 | 7 |
| 15 m | 21000 – 21450 | 8 |
| 12 m | 24890 – 24990 | 9 |
| 10 m | 28000 – 29700 | 10 |
| 6 m | 50000 – 54000 | 11 |
| 4 m | 70000 – 70500 | 12 |
| 2 m | 144000 – 146000 | 13 |
| 70 cm | 430000 – 440000 | 14 |
| — | unused | — |
| — | unused | — |

Nothing has to be saved by hand: edits are written two seconds after you stop typing, and
the status beside the source selector says `Saving…` while it happens.

The current frequency is highlighted in the table, so you can see which row is active.

An external controller can read and write the same configuration over
`GET`/`POST /api/bd-config`.

---

## 12. Transmit safety

Several functions in WIFILT key the transmitter, some of them without you pressing anything
at that moment. They are gathered here so nothing is a surprise.

| Function | What it does on the air |
|---|---|
| **TX audio gain calibration** and **CAL PLAN** | keys a steady carrier, repeatedly, at the power you set — a matrix of four bands × three powers is twelve carriers |
| **WSPR beacon** | transmits a two-minute frame on the schedule you built, indefinitely |
| **JS8 heartbeats** | transmits a short frame on the heartbeat interval |
| **JS8 auto-reply** | answers other stations' queries by itself |
| **JS8 Repeat CQ** | calls CQ on an interval |
| **JS8 SEND LATER** | may transmit a deferred message at any time, without you present |
| **TUNE** on either DATA page | keys a modulated carrier until its watchdog stops it |
| **Mercury** | keys for as long as a transfer or a CQ round takes |
| **OHF** | keys for every burst of a link, datagram, Rapid QSO or mail exchange. On its own, while **Accept links** is on (the default), it takes an incoming link and answers acknowledgement requests; during a link it sends station ID frames; with **Beacon** set it sends a beacon on a clear channel. *Enable radio TX* does not govern it: **TX HOLD** in its header stops all of it ([page by page](manual/en/data-ohf.md#the-radio-bar)) |
| **RTTY-ICOM** | keys when you press Enter in its composer — as FSK, or as AFSK audio, depending on the radio's mode ([section 6.1](#61-what-the-page-is)) |
| **QRPLog macros** | key CW or RTTY when you press Enter — including through the RTTY palette in a data mode ([section 3.5](#35-cw-and-rtty-macros)) |
| **PA — TUNE** | starts the amplifier's own tuning cycle ([section 3.14](#314-pa--the-linear-amplifier)) |

**One radio, one operator.** The interface has exactly one audio link to the transceiver, so
**JS8Call-ICOM, RTTY-ICOM, JTTY, WSPR, Mercury and OHF cannot run at the same time** — and neither
can the RTTY palette in QRPLog, which is a full holder of that same session. Opening a second
one shows *The radio is driven from somewhere else*, says where, and offers **TAKE THE SESSION
OVER HERE**. Nothing ever takes the session on its own, not even a page restoring itself after
a reload: a running beacon is never silently stolen by a browser refresh.

Three things govern all of it:

1. **Enable radio TX** is the master switch, shared by the JS8 and WSPR pages and
   settable from any of them. With it off, none of the above can transmit and their indicators go grey. The
   tickbox carries the pledge *"I will use safe RF power and a suitable load/antenna."*
2. **Unattended operation needs a live browser.** There is no hard air-time cap — an
   automatic station has to be able to send a long message without being cut off — so instead
   the firmware requires a heartbeat from the page. Close the browser and transmission stops.
3. **The WSPR beacon will not key above 10 W**, whatever the radio is capable of.

And two that do *not* transmit, despite appearances:

- The **CW IP announcement** plays the address into the sidetone with break-in forced off
  and RF gain at minimum. It never keys the transmitter.
- The **APRS-IS gate** ([section 5.7](#57-aprs-is-gate-igate)) publishes other stations'
  traffic to the internet under your callsign. Nothing goes on the air, so *Enable radio TX*
  does not govern it and its marker stays lit when the master switch is off. What governs it
  instead is its own switch, a passcode that must match the callsign, and the four filters
  described in that section. It is the one automatic function here whose output is a
  network packet rather than a signal, and it is worth knowing that it carries **somebody
  else's words** under **your** callsign.

---

## 13. Component licences

WIFILT is free software under the **GNU General Public License, version 3 or later** — see
[LICENSE](LICENSE). This repository is the corresponding source for every binary the project
distributes, including the firmware and filesystem images served by the web installer.

The parts that came from elsewhere, with their own copyright and licence, are listed in
[data/THIRD-PARTY-NOTICES.txt](data/THIRD-PARTY-NOTICES.txt) — the same notice the device
serves from its own web UI, linked in the footer of the SETUP, JS8, RTTY, JTTY, WSPR and Mercury pages.

| Component | Origin | Licence |
|---|---|---|
| WIFILT's origin, per `wifilt.ino`'s own header | [IC705-BT-CIV](https://github.com/ok1cdj/IC705-BT-CIV) — OK1CDJ | GPL-3.0 |
| Icom LAN passcode and packet layouts in `icomLanClient.h` | [wfview](https://gitlab.com/eliggett/wfview/) — W6EL, M0VSE | GPL-3.0 |
| JS8 encoder and decoder (`data/js8-*.wasm`) | [JS8Call-improved](https://github.com/JS8Call-improved/JS8Call-improved) and its JS8/WSJT-X heritage | GPL-3.0 |
| WSPR protocol constants in `data/wspr-core.js` | WSJT-X — K1JT and the WSJT-X team | GPL-3.0 |
| JTTY modem (`data/jtty-codec.js`, `data/jtty-modem.js`) — port of WSJT-X `lib/jtty` | WSJT-X — K1JT, K9AN and the WSJT-X team | GPL-3.0 |
| Mercury ARQ engine, linked into `data/mercury-host.wasm`/`data/mercury-worker.js` | [Rhizomatica/mercury](https://github.com/Rhizomatica/mercury) — Rafael Diniz | GPL-3.0-or-later |
| FreeDV data modem, linked into the same Mercury WASM modules | [Codec 2 / FreeDV](https://github.com/drowe67/codec2) — David Rowe and contributors | LGPL-2.1 |
| open-hf-2800 modem (`data/ohf-*.js`), a port bit-compatible with upstream v0.5.4-beta.1 (`c1f4a3d`), with the receiver of v0.6.1-beta.3 (`50a75f4`; its published conformance vectors pass) and the link of v0.6.1-beta.4 (`81e3dcf`: the OHF500 split-geometry gears N0, N1H, N2H, N4, N5 and the Compact Narrow Short-SACK, both ways), the wide gear G1H (received only) and the OHFD receiver (`ohf-deep.js`) of v0.7.1-beta.2 (`fe174cd`), band plan profiles from v0.6.0-beta.3 | [open-hf-2800](https://github.com/NT7S/open-hf-2800) — Jason Milldrum, NT7S | MIT |
| FFTW 3.3.10, linked into `js8-decoder.wasm` | [fftw.org](https://fftw.org/); source vendored in `third_party/fftw/` | GPL-2.0-or-later |
| Eigen 3.4 | [libeigen/eigen](https://gitlab.com/libeigen/eigen) | MPL-2.0, plus BSD-3 and Apache-2.0 files |
| Boost 1.81 headers | [boost.org](https://www.boost.org/) | BSL-1.0 |
| Brotli decoder in `data/js8-brotli.wasm` | [google/brotli](https://github.com/google/brotli) | MIT |
| DXCC prefix engine in `data/dxcc.js` | DJ1YFK, with AD1C's `cty.dat` | GPL |
| DeepCW network (`data/deepcw-net.js`, `deepcw-worker.js`, weights `data/deepcw-net.bin`) and QRPLog's CW palette (`data/log-cw-panel.js`), PC, Raspberry Pi and Windows builds only | [e04/deepcw-engine](https://github.com/e04/deepcw-engine) — e04; the JavaScript port and the palette from [IonoSpotter](https://github.com/ok1hra/skimmer-for-linux) | MIT (model), GPL-3.0-or-later |
| DeepRTTY network and its stream read-out (`data/deeprtty.js`, weights `data/deeprtty.bin`), PC and Raspberry Pi builds only | [e04/DeepRTTY](https://github.com/e04/DeepRTTY) — e04; the JavaScript port from [IonoSpotter](https://github.com/ok1hra/skimmer-for-linux) | MIT (model), GPL-3.0-or-later (port) |
| Wake-lock media in `data/wake-lock.js` | [NoSleep.js](https://github.com/richtr/NoSleep.js) — Rich Tibbett | MIT |
| SETUP page's Wi-Fi QR code (`data/qrcode.min.js`) | [qrcodejs](https://github.com/davidshimjs/qrcodejs) — davidshimjs, after Kazuhiko Arase | MIT |
| `String` and other core classes vendored into the native (PC) build | ESP32 Arduino core — see `native/arduino/NOTICE.md` | LGPL-2.1-or-later, one file MIT |
| AndroidX WebKit and what it brings, the Kotlin standard library, LLVM libc++ — Android app only | [androidx](https://developer.android.com/jetpack/androidx), [Kotlin](https://github.com/JetBrains/kotlin), [LLVM](https://llvm.org/); notice in `android/app/src/main/assets/THIRD-PARTY-NOTICES.txt`, inside the APK | Apache-2.0 |

Icom is a registered trademark of Icom Incorporated. WIFILT is an independent software
project and is not affiliated with, endorsed by, or sponsored by Icom Incorporated.

---

*Hardware: [HARDWARE.md](HARDWARE.md). Building from source: [BUILD.md](BUILD.md).*
