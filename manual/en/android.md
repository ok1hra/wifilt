# WIFILT for Android

**An app, not a page** · [Česky](../cs/android.md) · [Manual contents](README.md)

The whole of WIFILT in a phone or tablet: the same server and the same pages as on a PC, in one
app. Nothing else is needed — the phone talks to the radio over WiFi directly.

![WIFILT on a phone](../img/android-main.png)

## What it needs

- **Android 8 or newer**, a 64-bit ARM processor (any phone of the last years).
- **Android System WebView 111 or newer.** It is updated like an app; WIFILT says so when it is
  too old.
- **An Icom with a network port or WiFi**: IC-705, IC-7610, IC-9700 … A radio on a cable
  needs a PC or a Raspberry Pi with [local-trx](README.md#local-trx).

Only the app itself can use its server; neither another app nor another computer on the network can.

## Installing

1. Open <https://ok1hra.github.io/wifilt/> on the phone, *Android phone or tablet*, and download
   the `.apk`.
2. Open the file. Android asks whether the browser may install apps: allow it. It may warn that
   it does not know the developer; the app is not in Google Play.
3. Allow notifications. The one WIFILT shows all the time keeps the radio connected while the
   screen is off.
4. Go through [SETUP](setup.md): callsign, locator, the radio's address, user and password.

**The radio and the phone must be on one network.** At home that is the WiFi router. In the field
switch on the **phone's hotspot** and connect the IC-705 to it as a *Station*: the phone then
keeps its mobile data for the cluster and the maps.

## Using it

- **Pages open as tabs** at the top as soon as there is more than one; tap the selected tab to
  close it. Only one data mode drives the radio at a time, as everywhere.
- **Back** returns to the previous page, then closes the tab, then leaves the app running in the
  background. While the radio transmits it asks first.
- **The notification** says which radio is connected and whether it receives or transmits.
  **Stop TX and quit** ends everything: the radio is un-keyed and logged out. Swiping the app away
  from the recent apps does the same.
- **QRPLog without a keyboard:** while it transmits, a red **STOP** stands next to RUN (Esc on a PC).
  The **⋯** button has a free-text message, logging without sending, clearing the fields, statistics
  and the log's text size. Palettes are dragged by their title bar and stay above the entry row.
- **The screen stays on** while a radio is connected.
- **Files** are saved and opened through Android's own dialog.

> **Do not use *Force stop* in Android's settings while transmitting.** The app is then ended
> without a chance to tell the radio: the modulation stops, but the radio stays keyed. An IC-705
> gives up after about a minute, or as soon as you start the app again. The safety net is the radio's own
> transmit time limit: on an IC-705
> (**SET → Function → Time-Out Timer**) the app sets it to 5 minutes at every start if it is off or
> longer; on other radios switch it on yourself. It is the last resort with any remote control.

## Back up the log

**Uninstalling the app or clearing its data deletes the QSO log for good.** After the first QSO the
app therefore offers to copy it to a folder you choose, and then does it by itself:

- one pair of files a day, `WIFILT-log-<date>.adi` (any logbook) and `.json`
  ([LOGSYNC](logsync.md) imports it back, with everything),
- brought up to date about once an hour while the app runs; the last 14 days are kept.

Another folder, or one after *Never*: long press the WIFILT icon → **Log backup folder**. A folder
that another app copies to a cloud protects against a lost phone too. [GIT LOG
SYNC](qrplog.md#git-log-sync--the--palette) works as well.

## Updates

![The update dialog](../img/android-update.png)

The app looks for a new version once a day and downloads it when the phone is not on mobile data,
slowly while a radio is connected and not at all while it transmits. The topbar then shows
**`→ <revision> ✓`**.

- **It is installed after you close the app**, never while it runs. On Android 8 to 11 the system
  has to ask; the app offers it at the next start.
- **Tap the version in the topbar** to see what is going on, or for **Install now**. The app closes,
  the connection to the radio ends; log and settings stay. A notification tells when it is done.
- **The first time** Android wants to know whether WIFILT may install apps at all: switch on *Allow
  from this source*, come back and choose *Install now* again.
- **Settings** in the same dialog: by itself, only tell me, or off; also over mobile data.

Only a version signed by the author of the installed one is accepted.

## What is different from a PC

| | |
|---|---|
| [WATCH](watch.md), [remote access](setup.md#remote-access), VOACAP, local-trx | not in the app |
| Real FSK (the radio's `RTTY` mode) | receive only: a phone has no FSK output. Transmit in `USB-D`, or through a TrxNet device |
| DeepRTTY, DeepCW | there, but they need a fast phone |
| Another WIFILT on the network | open its address in the phone's browser; no app needed |

## When something does not work

| | |
|---|---|
| The radio does not connect | same network? Another program or phone connected to it? The radio serves one at a time |
| It disconnects with the screen off | Android settings → Apps → WIFILT → Battery → *Unrestricted* |
| Gaps in the received audio | move closer to the access point; a hotspot is weaker than a router |
| Pages look broken | update *Android System WebView* (and Chrome) in Google Play |
| *not signed by the author of this app* | that download is not ours, or a test build is installed; take the app from the page above |
