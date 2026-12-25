# SETUP — configuration

**Address:** `/setup` · [Česky](../cs/setup.md) · [Manual contents](README.md)

Everything the station shares — network, identity, radios, DX cluster, TrxNet — is set here.
Each mode keeps its own settings on its own page (the buttons under *Calibration and modes*
lead there). The pictures come from the Linux build (`WIFILT-LINUX`); the ESP32 box has a
**WiFi** section in step 1 instead, and no *Remote access*.

![SETUP](../img/setup-main.png)

## Controls

1. **Badge legend** — each section carries a badge saying where its values live:

   | Badge | Stored in | Survives a firmware update |
   |---|---|---|
   | `eeprom` | NVS on the interface | yes |
   | `config` | the interface's configuration partition | yes |
   | `live` | nowhere — running state | no, resets on restart |
   | `↻ Save & Restart` | the section reaches the interface only through that button | — |

   The line above it gives the MAC address, firmware revision and hardware revision.
2. **Step 1 · Network** — the network the interface is on ([below](#step-1--network)).
3. **Step 2 · Identity** — callsign and locator.
4. **Step 3 · Radio** — the radio connection; the dot on the right says whether it answers *now*.
5. **Step 4 · Audio** — the audio channel (port 83 on the box).
6. **Step 5 · Transmit check** — one calibrated carrier.
7. **Step 6 · This browser** — whether this browser has a log database.

   The steps are not a wizard: each works out its state from what the interface really stores,
   every time the page opens. **✓ green** = done, **amber number** = your turn, **grey number**
   = blocked by an earlier step, **—** = does not apply. Click a step to open it (one at a
   time).
8. **What next — a first QSO** — once the station can hear: **Listen** (JS8, WSPR, RTTY, JTTY;
   nothing transmits), **Transmit** (calibrate, tick *Enable radio TX*, send a heartbeat or
   CQ), **Log it** (QRPLog, LOGSYNC). Ticked when done in this browser.
9. **When something does not work** — the symptoms operators actually meet (no audio, dimmed
   TX button, PTT without RF, *Modem loading failed*, empty log after an upgrade, TX underruns)
   with their fixes.
10. **TX audio gain** — the measured ALC calibrations ([below](#tx-audio-gain)).
11. **JS8 / WSPR / RTTY / MERCURY SETTINGS** — open the SETTINGS of each mode page directly.
12. **DX Cluster**, 13. **Remote CW key**, 14. **Web server**, 15. **TrxNet**, 16. **LOG**,
    17. **LOGSYNC**, 18. **Remote access** (Linux only; the title carries its state),
    19. **Remote management of JS8 unattended operation** — the advanced sections, described
    below. Click a title to unfold it.
20. **Save & Restart** — writes every changed section marked `↻ Save & Restart` and reboots the
    interface; the browser waits and comes back by itself. The button counts what you changed
    but have not sent.
21. **discard changes** — throw away unsent edits.
22. **↓ Download config** — the whole configuration as a JSON file. Download one before every
    firmware update and every experiment.
23. **↑ Upload config** — restore a file. Restoring a device from scratch: upload **first**,
    before setting anything by hand.

> **The config file holds passwords and keys in plain text** — WiFi and radio passwords, the
> remote CW key, the GitHub token of GIT LOG SYNC and the VPN pairing code. Keep it private.
> Not in it: the QSO log (it lives in the browser — back it up in [LOGSYNC](logsync.md)), MSG
> BOX, and per-browser things (clock correction, RTTY tone, DXC filters, open palettes).

## The six steps

### Step 1 — Network

![Network](../img/setup-step-network.png)

On the Linux build the computer's own network is used, so there is nothing to set. On the
**ESP32 box** this step holds the **WiFi** section: two networks (SSID + password). At boot the
box joins whichever stored network is on the air, strongest first; after four failed attempts,
or when neither is there, it raises its own hotspot `WIFILT-AP` (password `remoteqth`,
`http://192.168.4.1`) — for that boot only.

In AP mode the step ends with **SAVE AND JOIN THE NETWORK**: the box joins your router *while
its hotspot still runs* and shows the new address as a link and a **QR code**. Write it down,
then **Restart and reconnect**. Fill in the callsign (step 2) before that. Give the interface a
fixed DHCP lease in the router; `http://wifilt.local` usually works too.

### Step 2 — Identity

![Identity](../img/setup-step-identity.png)

1. **My callsign** — the one place the callsign is edited. The DX cluster logs in with it,
   JS8 transmits it, WSPR encodes it, QRPLog stamps QSOs with it. A compound call (`OK1ABC/P`)
   gets a warning: the WSPR beacon cannot encode it.
2. **My locator** — a valid Maidenhead square (`JO70FD`), or coordinates (`50.0755, 14.4378`)
   that are converted when you leave the field. An invalid locator saves nothing.

**CONTINUE** goes on to the next step.

### Step 3 — Radio

![Radio](../img/setup-step-radio.png)

The guided part (shown when the radio is not set up yet):

1. Press your **radio model** (or *other / not sure*) — the instructions change to that
   radio's menu path.
2. On the radio: for WLAN models `MENU → SET → WLAN Set`: `WLAN` ON, `Connection Type`
   Station, the same access point as the interface; for Ethernet models a cable to the same
   router, `DHCP` ON.
3. In the radio's network menu set `Network Control` ON and **invent** a *Network User ID* and
   password — type them into the form right away.
4. **FIND RADIO** sweeps the network and lists every radio that answered; press one to fill
   the address in.
5. **VERIFY** logs in once and reads the model back. Success saves the settings and the running
   client takes them at once — **no restart**.

Under it, folded, the full **Radio** editor:

- **USB and CI-V serial baudrate** — one setting for the whole CI-V bus (1200…115200).
- **TRX1 / TRX2 / TRX3** tabs — three slots. Each has **Label** (up to 10 characters, the name
  on QRPLog's buttons), **Connection** (`ICOM-LAN`, `TRXNET`, `CI-V`), **Radio IP address**
  with **Scan**, **Network username/password**, **CI-V address** (hex, `A4` = IC-705), **Peer
  NET_ID** (TrxNet) and **Test & identify radio**. TRX2/TRX3 have an enable box.
- **LOCAL-TRX** — points the slot at the [local-trx](README.md#local-trx) bridge instead of a
  real radio (on a PC it fills in `127.0.0.1`, CI-V `A6`). When it answers, a *local-trx
  detected — open its settings* link appears.
- **Saved configurations** — a named list per slot for a slot that swaps radios (contest set,
  club station, local-trx): **Save** stores the slot, picking a name fills the form (it reaches
  the radio at the next *Save & Restart*), **Delete** drops it.
- **Announce WiFi IP via CW on first connect** — the interface plays its address in Morse into
  the sidetone. Break-in is forced off, RF gain to minimum — **it never transmits**.

> **ICOM-LAN can be used by one slot only** — the audio path and the single-operator lock
> belong to one radio.

### Step 4 — Audio

![Audio](../img/setup-step-audio.png)

Asks the interface whether its audio listener runs and opens a test connection to it **from
this browser**. Green names the port (on a PC it may move to 8083). Amber says which half
failed: the server does not run (`setcap` or `--audio-port`), or this browser cannot reach it
(firewall). **RECHECK** after a fix. Radio control keeps working without audio, which is why
this is easy to miss.

### Step 5 — Transmit check

![Transmit check](../img/setup-step-transmit.png)

One keyed carrier on the band and power the radio is on now, with the audio raised until the
ALC just starts. It proves the whole TX chain (data mode, audio, PTT, power, SWR) and gives the
digital modes their audio level. Advice, not a gate. **RUN THE TRANSMIT CHECK ↗** opens the
calibration on the WSPR page; **SHOW ALL CALIBRATIONS** the table below. On a CI-V or TrxNet
radio this step shows `—` (no network audio). Behind local-trx it needs CAT that reads the
ALC meter and the sound card's TX level mixer.

### Step 6 — This browser

![This browser](../img/setup-step-browser.png)

Steps 1–5 are the same on every device; the QSO log is not — it lives in this browser. Amber
`no log on this device yet` = this browser has no log; **OPEN LOGSYNC ↗** copies one across.

## Sections

### TX audio gain

![TX audio gain](../img/setup-txgain.png)

1. **Calibration table** — per radio: bands are rows, power settings columns, with the modes
   that transmit at that power under the column. Green = measured, amber = measured at another
   MOD level (probably stale), `·` = missing. Hover a cell for details. One calibration serves
   JS8, WSPR and RTTY (USB-D/LSB-D); Mercury keeps its own table.
2. **×** — forget one calibration.
3. **CALIBRATE (WSPR PAGE) ↗** — the single-shot calibration at the band and power the radio
   is set to *now* — set them first.
4. **Forget all** — discard every calibration.

A whole matrix at once: **CAL PLAN** in the top bar of the DATA pages.

### DX Cluster

![DX Cluster](../img/setup-dxcluster.png)

1. **Cluster** — a list of tested clusters and the Reverse Beacon Network feeds; picking one
   fills host and port. *Custom…* leaves them to you. The first entry is **IonoSpotter**,
   `ionospotter.remoteqth.com:7300` (skimmer spots from OK).
2. **DXC host** — telnet server, e.g. `hamqth.com`.
3. **DXC port** — commonly `7300` or `23`.
4. **Rotator map host** — `host` or `host:port` of an IP-rotator whose map should show the
   spots. Empty = off (the default).
5. **IonoSpotter map in the DX cluster** — adds the **IonoMap** button to the DX cluster
   ([IonoSpotter's map](dxc.md#ionomap--ionospotters-map)). Off by default.
6. **IonoSpotter address** — where the spotter's page opens, e.g. `http://192.168.1.20:8074`.
   Empty = `https://ionospotter.remoteqth.com`.
7. **Logs in as** — the callsign from Identity (nothing to type here).

### Remote CW key

![Remote CW key](../img/setup-rkey.png)

Key TRX1 from a **Paddle2IP** (a paddle on an M5Stack Dial with its own keyer and sidetone).

1. **Accept a Paddle2IP** — listen for the paddle (off by default).
2. **Keying** — **Radio keyer (CI-V text)**: the edges are decoded into characters and the
   radio's keyer sends them (about one character late; works over ICOM-LAN, CI-V and on a PC);
   **KEY output (cable)**: the box closes its KEY jack itself, in the operator's own timing
   (needs a cable to the radio's key jack; an IC-705 is switched to straight key by itself).
3. **UDP port** — default `5690`; enter this address and port in the paddle.
4. **Shared key** — 32 hex characters, the same in both. KEY output also shows **Playout delay
   ms** (LAN 30, internet 80–150, LTE 200+).
5. **Generate** — a new random key.
6. **Paddle (LIVE)** — who is connected, the radio state, WPM, packets, lost/late edges and the
   decoded text.

The radio must be in CW/CW-R with BK-IN on to transmit. A silent link releases the key within
0.3 s; one key-down is cut after 3 s.

### Web server

![Web server](../img/setup-webserver.png)

1. **Slow page loads down for the radio link** — while an ICOM-LAN radio is connected, page
   files go out only as fast as the radio link stays healthy (on by default on the box, off on
   a PC). Turn off if pages load too slowly and the radio link never suffered.
2. **Let other browsers watch the data pages** — enables [WATCH](watch.md).
3. **Viewers may take RX audio** — viewers can listen and see the waterfall.
4. **Open WATCH** — the viewer page.

### TrxNet

![TrxNet](../img/setup-trxnet.png)

A peer-to-peer link between RemoteQTH devices on the network.

1. **Own NET_ID** — this device's identity, two hex digits, unique on the network. `00`
   disables TrxNet.
2. **UDP port** — the same on every device (default `5683`).
3. **Priority prefixes** — device-name prefixes kept when the peer table fills up (default
   `OI3 ANT`).
4. **Linear amplifier NET_ID** — an EXPERT 1K-FA on TrxNet as `PA.xx`; `00` = none. Set it and
   QRPLog gets the [PA palette](qrplog.md#pa-palette).
5. **Use IP last octet** — fills the NET_ID from the interface's address.
6. **Network devices (LIVE)** — the peers seen now, with address and age; **PRIO** marks
   priority peers.

### LOG

![LOG](../img/setup-log.png)

1. **Blocked DXCC list** — country names, one per line. QRPLog refuses those calls
   (`⛔ BLOCKED`); the DATA page hides those stations completely and refuses to transmit to
   them.

### LOGSYNC

![LOGSYNC](../img/setup-logsync.png)

1. **OPEN LOGSYNC ↗** — the [LOGSYNC](logsync.md) page: backup file, import, device-to-device
   sync. (Everyday backup is GIT LOG SYNC in QRPLog.)

### Remote access

Linux build only. The station in a private n2n VPN across the internet, through the supernode
on remoteqth.com. Everything acts at once (no *Save & Restart*).

![Remote access](../img/setup-vpn.png)

1. **State** — `NOT INSTALLED`, `NOT PAIRED`, `OFF`, `CONNECTING`, `CONNECTED · n devices`,
   `SUPERNODE LOST`…; this device's name, VPN address and the supernode.
2. **Connected to the VPN** — on/off without forgetting the pairing.
3. **Device name** + **SAVE** — how this computer appears to the others (the VPN address is
   derived from it).
4. **Pairing code** — the network's code. The first device uses **CREATE NEW NETWORK** (shown
   while not paired), every other one enters the code and **JOIN**.
5. **SHOW**, 6. **COPY**, 7. **QR** — show, copy, or display the code as a QR code for a phone.
8. **Devices in this VPN** — the other devices: name, address, direct / via supernode, **open ↗**.
   **EXPORT CONNECTION SHEET (.html)** under it downloads one HTML file with everything
   another device needs: the pairing code and its QR, the VPN addresses, supernode, community,
   key and encryption, and step-by-step instructions for another WIFILT, a Linux computer
   without WIFILT (the `edge` command filled in), hin2n on Android, the `/etc/hosts` line and
   what to do when it does not connect. It opens offline in any browser and prints well.
   **Keep it like a password** — it gives access to the station.
9. **Advanced** — another supernode, and the settings for a plain n2n client (hin2n).
10. **LEAVE NETWORK** — this device forgets the code; the others keep it.

The top bar shows **VPN · 2** (in the VPN with two other devices) or a red **VPN ✕**.

### Remote management of JS8 unattended operation

![Unattended](../img/setup-unattended.png)

1. **Status** — armed or not, the modem tab's heartbeat, PTT, TX buffer, link, refused
   transmissions, uptime.
2. **Revoke now** — disarm immediately.
3. **Arm 1 h … 168 h** — arm, or extend, the unattended window.
4. **Recent events** — what the unattended station did, newest last.

It arms and watches; the JS8 page must stay open on the station computer for anything to
transmit. The state is `live` — after a restart the station is never armed.
