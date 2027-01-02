# WIFILT — User manual, page by page

[Česky](../cs/README.md) · [Manual home](../README.md)

WIFILT is a web interface for Icom transceivers on the network (ICOM-LAN) and, through
**local-trx**, for practically any radio connected to a PC: a contest logbook, a DX cluster, the
digital modes JS8Call, RTTY, JTTY, WSPR, Mercury and OHF, and the station setup — all in a browser. It
runs on the RemoteQTH ESP32 box, on a Linux PC, on a Raspberry Pi, on Windows and on Android.

Every page of the interface has its own chapter here. Each chapter starts with a screenshot whose
controls are **numbered**; the list under it explains each number and how to use it. Palettes,
dialogs and folded sections are sub-chapters with their own numbered screenshot.

> The screenshots are of the Linux build, taken on two simulated stations that hear each other —
> nothing was on the air, and the callsigns, messages and spots are examples. Private values (MAC
> address, passwords, keys, the VPN address) are masked or made up. The full reference, with every detail and the
> reasons behind the behaviour, is [SOFTWARE.md](../../SOFTWARE.md).

## Contents

| Page | Address | Chapter |
|---|---|---|
| Navigation bar | every page | [below](#the-navigation-bar) |
| **QRPLog** — logbook | `/log` | [qrplog.md](qrplog.md) |
| **DXC** — DX cluster | `/dxc.html` | [dxc.md](dxc.md) |
| **DATA → JS8Call-ICOM** | `/data` | [data-js8call.md](data-js8call.md) |
| **DATA → RTTY-ICOM** | `/rtty.html` | [data-rtty.md](data-rtty.md) |
| **DATA → JTTY** | `/jtty.html` | [data-jtty.md](data-jtty.md) |
| **DATA → WSPR** | `/wspr.html` | [data-wspr.md](data-wspr.md) |
| **DATA → Mercury** | `/mercury.html` | [data-mercury.md](data-mercury.md) |
| **DATA → OHF** | `/ohf.html` | [data-ohf.md](data-ohf.md) |
| **DATA → TIME** — UTC from a time signal (PC, RPi, Android) | `/time.html` | [data-time.md](data-time.md) |
| **SETUP** | `/setup` | [setup.md](setup.md) |
| **LOGSYNC** — backup, import, sync | `/datasync` | [logsync.md](logsync.md) |
| **BD** — band decoder (HW rev 04) | `/bd` | [bd.md](bd.md) |
| **UPDATE** — update from the web (PC, RPi) | `/update.html` | [update.md](update.md) |
| **WATCH** — viewers of the data pages (PC, RPi) | `/watch.html` | [watch.md](watch.md) |
| **OI3 LCD — RPI menu** | Open Interface III | [oi3-lcd.md](oi3-lcd.md) |
| **Android app** — installing, log backup, updates | phone, tablet | [android.md](android.md) |

## The navigation bar

![Navigation bar](../img/nav-bar.png)

1. **Logo** — opens the About panel (project links, RemoteQTH):

   ![About](../img/nav-about.png)

2. **QRPLog** — the [logbook](qrplog.md).
3. **DXC** — the [DX cluster](dxc.md). In QRPLog it splits the page; from any other page it
   opens its own 600×750 window.
4. **DATA** — the digital modes ([JS8Call](data-js8call.md), [RTTY](data-rtty.md),
   [JTTY](data-jtty.md), [WSPR](data-wspr.md), [Mercury](data-mercury.md), [OHF](data-ohf.md), [TIME](data-time.md)), chosen in the page's
   own sub-navigation. Only one can drive the radio at a time.
   **SWR**, next to it, opens the [SWR measurement](#swr--the-antenna-over-the-whole-band).
5. **SETUP** — [configuration](setup.md); also the way to [LOGSYNC](logsync.md). A **BD** tab
   follows on a board with the [band decoder](bd.md).
6. **Status corner** — from the right: the firmware revision (`FW 20261208`); the **WiFi signal**
   in dBm (red at −70 dBm or worse; on a PC/RPi the computer's own WiFi, labelled `PC` / `RPI`,
   absent on a cable); a **red `RPI`** — shown even on a cable — when the Raspberry Pi's
   power-loss protection is installed but the SD card is **unlocked** (writable; hover for the
   explanation, lock it in a console with `sudo fslock lock`); **VPN · n** when the station is in its [remote-access VPN](setup.md#remote-access)
   with n other devices (red **VPN ✕** when the supernode does not answer); an amber
   **`→ <revision> ▲`** when a newer firmware exists (a link to the installer, on a PC/RPi to the
   [update page](update.md)); on a radio with GPS (IC-705) the locator **`GPS JO60WC`** — click it
   for a panel with the full position, MGRS, altitude, speed and fix age. A red **OFFLINE** means
   the browser lost contact with the interface.

## SWR — the antenna over the whole band

![SWR palette](../img/swr-palette.png)

**SWR** in the navigation bar opens a floating palette on any page (drag it by its head).
**Measure SWR** transmits a carrier at one frequency after another across the whole band the
radio is on, reads the radio's own SWR meter and draws the curve.

- **It transmits on the whole band.** Listen first, and mind who else is using it. Each point
  is keyed for about two seconds at most, typically a few tenths. **STOP**, `Esc` or closing the palette
  ends it at once.
- **Green** is under 1.5, **orange with a filled area** over it. The frequencies where the curve
  crosses 1.5 stand in bold on the scale; the line above the chart gives the minimum and the range
  under 1.5. Move the pointer over the chart for a single reading.
- **The points are chosen by themselves**, about 25–60 of them: thirteen across the band, then finer where
  the SWR is under 1.5, around the minimum and where it crosses 1.5.
- **Power** is 10 % by default, and never more than the radio was set to. ICOM asks for 30 W or
  more for an exact reading on its 100 W radios: choose 30 % if 10 % reads suspiciously low.
- **The radio's settings are borrowed**: RTTY, reduced power, antenna tuner, split and ∂TX off —
  confirmed by the radio before the first carrier, and put back at the end, also when the browser
  dies. If the palette says **CHECK THE RADIO**, they could not be confirmed back.
- It needs a radio with full CAT: ICOM LAN, CI-V on TRX1, or local-trx. On the DATA pages it is the LAN
  radio, elsewhere TRX1. It does not start while the radio transmits, during a data link, or with
  the [amplifier](qrplog.md) in OPERATE.
- The band edges follow your locator's IARU region. Where the radio refuses to transmit there is no
  point. The last result of each band stays in the browser.

## Where WIFILT runs

| | ESP32 box | Linux PC / Raspberry Pi | Windows | [Android](android.md) |
|---|---|---|---|---|
| Radios over ICOM-LAN, CI-V, TrxNet | yes | yes | yes | ICOM-LAN, TrxNet |
| Any radio through **local-trx** | (local-trx on a PC) | yes | yes | (local-trx on a PC) |
| Update from the web ([UPDATE](update.md)) | web installer | yes | yes | by itself |
| [WATCH](watch.md), [Remote access](setup.md#remote-access) | no | yes (VPN: Linux) | WATCH yes | no |
| VOACAP in DXC and QRPLog, DeepRTTY decoder, [CW palette](qrplog.md#cw-palette-deepcw) (DeepCW) | no | yes | DeepRTTY, CW palette | DeepRTTY, CW palette |
| [BD](bd.md) band decoder | HW rev 04 | no | no | no |

### local-trx

**local-trx** is a small program on a PC (or the Raspberry Pi) that makes any radio look like an
Icom on the network: it takes the radio's USB sound card for audio, CAT through hamlib (or
TrxNet) and a serial adapter for PTT/CW/FSK. In [SETUP → Radio](setup.md#step-3--radio) you tick
**LOCAL-TRX** on an ICOM-LAN slot; local-trx's own setup page is on port **8765** of that
computer. With a Kenwood TS-480 it can also replace the radio's front panel
([TS480 palette](qrplog.md#ts480-palette)). On a Raspberry Pi the guided installer `pi-setup`
sets everything up, and an [Open Interface III](oi3-lcd.md) can show the Pi's state on its LCD.

## What is stored where

| Store | Contents | Survives a firmware update | Survives clearing browser data |
|---|---|---|---|
| NVS (`eeprom`) | WiFi, callsign, locator, radio login, cluster, TrxNet | yes | yes |
| configuration partition (`config`) | radio slots, LOG settings, TX gain calibrations, macros, the JS8 station profile, GIT LOG SYNC | yes | yes |
| **the browser** | **your QSO log** | yes | **no — gone for good** |

Back the log up with [GIT LOG SYNC](qrplog.md#git-log-sync--the--palette) or
[LOGSYNC](logsync.md). Download the configuration (SETUP → *Download config*) before updates.

## Transmit safety

These key the transmitter, some without you pressing anything at that moment: TX audio
calibration and **CAL PLAN**, the **WSPR beacon**, JS8 **heartbeats**, **auto-reply**, **Repeat
CQ** and **SEND LATER**, **TUNE** on the DATA pages, **Mercury** (calls, CQ, transfers, LISTEN
answers), RTTY/JTTY sending, **QRPLog macros** (Enter), **PA TUNE/TUNE+**,
the **SWR** measurement.

- **Enable radio TX** (JS8 / WSPR SETTINGS) is the master switch; off, none of the DATA functions
  transmit.
- **Unattended operation needs a live browser** — close the page and transmitting stops.
- **One radio, one operator** — only one DATA page holds the radio; nothing takes the session by
  itself.
- The **WSPR beacon never keys above 10 W**.
- Not transmitting: the CW IP announcement (sidetone only) and the APRS-IS gate (internet only).
