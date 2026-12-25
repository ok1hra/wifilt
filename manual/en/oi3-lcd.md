# OI3 LCD — the RPI menu: watching the Raspberry Pi

**Device:** Open Interface III (16×2 LCD) · [Česky](../cs/oi3-lcd.md) · [Manual contents](README.md)

When a Raspberry Pi runs WIFILT and local-trx, and local-trx drives an **Open Interface III**
over TrxNet as its CAT/CW/PTT, the OI3 gets an extra menu item **RPI** (item 26) showing the
Pi's state on its LCD. It is meant for a Pi without a screen: when the web page does not answer,
the OI3 tells you whether the Pi is up, on which WiFi, at which address, whether it is
rebooting, updating, or unlocked.

WIFILT sends the state over TrxNet (`/wl-host`) every 5 s and on every change; the OI3 stores
nothing. The item appears in the menu once WIFILT has been heard with local-trx present. Only
the OI3 picked in local-trx's wizard gets it; other OI3s on the network do not. It needs
OI3 firmware **20261112** or newer, which the [update from the web](update.md) brings along.

> The pictures are drawn from the firmware's own glyphs (`oi3/rpi_status.ino`), not
> photographed.

## Getting to the item

The OI3 front panel has **SET**, **DWN**, **UP** and **MODE**:

1. **SET** (short) — from the normal display (*PINNED*, separator `|`) into the menu
   (*BROWSING*, separator `<`).
2. **DWN / UP** — step through the items to **RPI** (one step per press). The item is skipped
   until a WIFILT Pi has been heard.
3. **SET** (short) — back to *PINNED*: the RPI item **stays on the display** and the OI3 boots
   back into it next time. After 30 s without a key press the menu returns to *PINNED* by
   itself. In *PINNED*, DWN/UP set the keyer speed (WPM) as on every item.

RPI is read-only — a long SET does nothing here.

## The display

![RPI item](../img/oi3-rpi-main.png)

1. **Signal** — WiFi signal bars (three levels: ≥ −60, ≥ −70, ≥ −80 dBm), a **mast** when the
   Pi runs its own setup hotspot, **`?`** when nothing has arrived for 15 s, blank when the Pi
   is on a cable only.
2. **dBm** — the WiFi signal strength; `AP ` in hotspot mode, `ETH` on a cable only.
3. **SSID** — the WiFi network (the hotspot's own name in AP mode); longer than six characters,
   it scrolls.
4. **Lock** — the Pi's file system lock (fslock): **closed lock** (solid body, steady) = locked;
   **open lock** (lifted shackle, hollow body, **blinking**) = fslock installed but the Pi is
   unlocked; blank = no fslock.
5. **Separator** — `|` normal display (PINNED), `<` in the menu (BROWSING), as on every item.
6. **Mode** — the radio's mode, as on every item.
7. **Address** — the IP to open in a browser. When something is wrong this row says so instead
   (table below).
8. **Heart** — flashes for 0.3 s after each packet from the Pi.

## What the second row can say

| Display | Meaning |
|---|---|
| ![](../img/oi3-rpi-browsing.png) | **In the menu** (`<`), weaker signal (two bars, −71 dBm). |
| ![](../img/oi3-rpi-unlocked.png) | **Unlocked Pi** — the open lock blinks. The Pi is writable (e.g. after `sudo fslock unlock`); lock it again when done. |
| ![](../img/oi3-rpi-ap.png) | **Setup hotspot** — the Pi did not find its WiFi and runs its own access point (here `wifilt` — the name is chosen in `pi-setup`); connect to it and open the address shown. |
| ![](../img/oi3-rpi-eth.png) | **Cable only** — no WiFi; `ETH` instead of dBm. |
| ![](../img/oi3-rpi-wait.png) | **`waiting for RPI`** — nothing heard since this OI3 started. |
| ![](../img/oi3-rpi-update.png) | **`UPDATE 45%`** — a web update is running. |
| ![](../img/oi3-rpi-update-dark.png) | **`UPDATE 1:20`** — the Pi is dark during the update (installing, rebooting); the clock runs. A locked Pi reboots twice. |
| ![](../img/oi3-rpi-restart.png) | **`RESTART 0:07`** — WIFILT is restarting itself (*Save & Restart*). |
| ![](../img/oi3-rpi-stop.png) | **`WIFILT STOP 0:12`** — the WIFILT service was stopped. |
| ![](../img/oi3-rpi-reboot.png) | **`RPI REBOOT 0:45`** — the Pi is rebooting or shutting down. |
| ![](../img/oi3-rpi-offline.png) | **`RPI OFFLINE 3:05`** — no packet for 15 s (3 min after a restart or reboot, 10 min during an update). `?` replaces the signal bars. |
| ![](../img/oi3-rpi-ltx-off.png) | **`local-trx off`** — alternates with the address every 2 s: local-trx is gone from TrxNet. |
| ![](../img/oi3-rpi-trx-unlinked.png) | **`TRX not linked`** — alternates with the address: WIFILT's radio slot to local-trx is not connected. |
| ![](../img/oi3-rpi-cw.png) | **CW/RTTY text** sent by the OI3 keyer takes the second row; the Pi's state comes back 2 s after the transmission. |

Clocks read `m:ss` under 10 minutes, then whole minutes (`37m`), then `99m+`.

## What to do

- **`RPI OFFLINE`, signal `?`** — the Pi or its network is down: check its power; if the OI3
  shows nothing from the Pi after a power cycle, look at the Pi's WiFi (the hotspot appears
  after the Pi gives up on its networks).
- **Mast + `AP`** — join the Pi's hotspot from a phone and open the address on the second row;
  the setup portal lets you pick the WiFi.
- **`TRX not linked`** — the radio side: in [SETUP → Radio](setup.md#step-3--radio) the slot
  pointing at local-trx is not connected; open local-trx's own page (port 8765).
- **Blinking open lock** — the Pi stays writable; `sudo fslock lock` (or the next web update)
  locks it again.
