# DXC — the DX cluster

**Address:** `/dxc.html` · [Česky](../cs/dxc.md) · [Manual contents](README.md)

The DX cluster client. From every page except QRPLog the **DXC** tab opens it in its own
600×750 window, so it can sit beside the log; in QRPLog the same tab splits the page instead
([DXC beside the log](qrplog.md#dxc-beside-the-log)). The cluster host and port are set in
[SETUP → DX Cluster](setup.md#dx-cluster); the client logs in with the callsign from
*Identity*.

![DX cluster](../img/dxc-main.png)

## Controls

1. **UTC** — the spot time (with repeat suppression on, the last time the station was heard).
2. **kHz** — the spot frequency. **Click it** to tune **TRX1** there; **middle click** tunes
   TRX2, **right click** TRX3 (if configured). The call goes to QRPLog's *Call* and the log
   switches to S&P. The header button opens the [band filter](#band-filter-khz).
3. **DX** — the spotted callsign; a click opens a Google search for it. Header: the
   [DX filter](#dx-filter).
4. **km** — distance from your locator, the arrow shows the bearing. Header: the
   [distance filter](#distance-filter-km).
5. **Spotter** — who posted the spot (with repeat suppression: the skimmer that heard it best).
   Header: the [spotter continent filter](#spotter-continent-filter).
6. **Type** — `CQ`, `DE` or blank. Header: the [type filter](#type-filter).
7. **Mode** — `CW`, `RTTY`, `FT8`… from the spot itself; a data mode's cell is tinted in its
   colour, as in IonoSpotter's DX cluster (CW and BEACON stay plain). Header: the [mode filter](#mode-filter).
8. **dB** — the signal report as a small bar. Header: the [dB filter](#db-filter).
9. **×** — how many spots this row stands for. Header: [repeat suppression](#repeat-suppression-).
10. **WPM** — CW speed, or bauds for RTTY.
11. **Info** — the spot comment (and **Raw**, the unparsed line, further right).
12. **VOACAP icon** (Linux PC and Raspberry Pi only) — opens the
    [propagation prediction](#voacap--propagation-palette) for the spot's country.
13. **WS** — the WebSocket between this page and the interface. `WS↗` = another DXC instance
    (split pane or window) holds the connection and relays it here.
14. **Telnet** — the interface's connection to the cluster server.
15. **MAP** — the spot feed to an IP-rotator's map (green while this instance is feeding;
    grey when no rotator is set in SETUP or another instance feeds it).
16. **Counter** — `visible/total` spots. Amber while automatic scrolling is stopped.
17. **Command box** — any cluster command (`sh/dx`, `set/filter`, `dx 14025 DL1XYZ`);
    `Enter` sends it with CR/LF.
18. **Reconnect Telnet** — a fresh login to the cluster.
19. **View** — `Table`, `Raw` (the unmodified stream) or [`Histogram`](#histogram).
20. **Columns** — [show and hide columns](#columns).
21. **Clear** — empty the table, the raw log and the histogram.
22. **Dupe** — cross-check with the *active* QRPLog log (same call + band): `Dupe: off`,
    `Show gray` (grey out worked stations), `Hidden` (remove them).
23. **Stop scroll** — freeze automatic scrolling.
24. **+**, 25. **−** — text size.
26. **▲ / ▼** — show the rest of the toolbar or fold it away. Folded, only the badges, the
    counter and the command box stay:

![Folded toolbar](../img/dxc-collapsed.png)

## How to use it

- **Working a spot:** click its kHz → the radio tunes, the call lands in QRPLog's *Call*, the
  log switches to S&P. In the QRPLog split pane the cursor lands there too — from a separate
  window the keyboard stays in the window.
- **Hitting a row on a busy feed:** keep the mouse moving over a frequency or callsign — that
  row stays put for up to 4 s while new spots arrive below.
- **Two instances, one login:** the interface accepts one cluster connection. When the split
  pane and the window are both open, the first holds it and feeds the other (`WS↗`). Each keeps
  its **own** filters, columns, view and zoom — except *Mode*, *Spotter* and *×*, which are
  shared because they decide what the shared connection keeps.
- **Band map:** visible spots are also drawn on QRPLog's band map.
- **Rotator map:** with *Rotator map host* set in SETUP, the visible spots (up to 120) are
  posted to the rotator every 5 s. Send-and-forget — nothing comes back.

Distance and dB are colour-toned relative to what is visible, so the best DX and the
strongest signals stand out.

## Filter menus

The column-header buttons open filter menus. A menu stays open while you set it and closes
only when its button is clicked again (or another menu opens). A filter that is doing something marks its
button; every setting is remembered in the browser. Most filters only hide rows; **Mode**,
**Spotter** and **×** act on arrival — what they reject never takes one of the 500 slots of
the list, and changing them is not retroactive. Hiding their column switches them off.

### Band filter (kHz)

![Band filter](../img/dxc-filter-khz.png)

Per-band check boxes, **All on** / **All off**. In the QRPLog split pane only, **BAND by TRX**
shows just the band of the TRX the log is on (the header then reads e.g. `20m`; `20m?` in grey
while the frequency is unknown).

### DX filter

![DX filter](../img/dxc-filter-dx.png)

Free text, or a JavaScript regular expression with **Regex** ticked (case-insensitive);
**Clear** resets it. Ticking Regex on an empty field pre-loads a ready-made expression — check
what the filter holds before deciding a band is dead.

### Distance filter (km)

![Distance filter](../img/dxc-filter-km.png)

Minimum and maximum distance, `0 – 20 000 km`, with a reset button.

### Spotter continent filter

![Spotter filter](../img/dxc-filter-spotter.png)

Keeps spots by the continent of the station that **spotted** them (EU, AF, AS, NA, SA, OC,
other). **Only mine** keeps your own continent — what skimmers near you hear. Discards on
arrival, shared between instances.

### Type filter

![Type filter](../img/dxc-filter-type.png)

`CQ`, `DE`, `EMPTY`.

### Mode filter

![Mode filter](../img/dxc-filter-mode.png)

`CW`, `RTTY`, `PSK`, `FT8`, `FT4`, `JS8`, `WSPR`, `JTTY`, `OHF`, `JT65`, `JT9`, `BEACON`, *other / unknown*. **Discards**
non-matching spots on arrival — filtered to RTTY the list holds 500 RTTY spots. Leave *other /
unknown* ticked unless you mean it: most spots of a human cluster do not state a mode. The
button's tooltip says how many spots were discarded since **Clear**.

### dB filter

![dB filter](../img/dxc-filter-db.png)

Minimum and maximum report, `−30 – 100 dB`.

### Repeat suppression (×)

![Repeat suppression](../img/dxc-filter-repeat.png)

What makes a Reverse Beacon feed readable: one CQ heard by thirty skimmers would be thirty
rows. A spot matching a listed row (same call, same mode, within 0.2 kHz, 1.5 kHz on RTTY)
**refreshes** that row instead — the time becomes the last hearing, × counts up, dB, kHz,
Spotter and WPM take the best report.

- **Suppress repeated spots** — on by default.
- **Minutes** (1–60, default 10) — how long a silence before the station counts as a new
  appearance.
- **Also merge busted callsigns** — off by default; merges calls one character apart
  (`VE3IDS`/`VE3ID`), but can swallow a real different station (`EC5W`/`EC5K`).

### Columns

![Columns](../img/dxc-columns.png)

Tick the columns to show. Hiding *Mode*, *Spotter* or *×* also switches their filter off.

### Histogram

![Histogram](../img/dxc-histogram.png)

Spot activity per band — a quick look at which bands are open.

## IonoMap — IonoSpotter's map

With *IonoSpotter map in the DX cluster* ticked in [SETUP → DX Cluster](setup.md#dx-cluster), the
toolbar has an **IonoMap** button. It opens the spotter's map in a floating palette: drag it by
its head, size it by its bottom right corner. In QRPLog it floats over the whole log.

- **Hover** over a station: frequency, mode, SNR.
- **Click** a station: as a click on *kHz* — left **TRX1**, middle **TRX2**, right **TRX3**; the
  call goes to QRPLog's *Call* and the cursor with it.
- **Grey** stations are in the active log on that band already.
- **last 5 / 10 / 15 / 30 min** and **− / + / auto** (or the wheel) set the age and the zoom here.
  Everything else — layers, bands, modes, filters — is what IonoSpotter's own map is set to: this
  browser's settings when both pages are on the same host, otherwise those a signed-in manager of
  the spotter set last.

**The spotter has to allow it once:** in IonoSpotter, *Settings → Spots out → Link → Applications
that may link*, add the address this page is opened at, e.g. `http://192.168.1.19`. A public
spotter may also ask for your call the first time. WIFILT opened over https cannot show a
spotter that is on http.

## VOACAP — propagation palette

**Linux PC and Raspberry Pi only** (the system package `voacapl`; `pi-setup` installs it).

![VOACAP](../img/dxc-voacap.png)

1. **Head** — month, sunspot number, your locator; below it the country, distance and
   bearing. Drag the palette by it — it does not block the page.
2. **×** — close. The icon of another spot fills the same palette.
3. **Switches** — **SP / LP** (short or long path), **S / M / B** (10 W, 100 W, 1 kW between
   isotropic antennas), **CW / SSB / FT8** (the SNR the mode needs; preselected from the spot).
4. **Wheel** — 24 UTC hours round the wheel, bands as rings (160 m inside, 10 m outside),
   colour = **reliability** (share of the month's days the signal makes it). Dashed sector =
   now, yellow ring = the spot's band; the middle shows that band's reliability now.
5. **Reading** — REL, SNR and MUF of the cell under the mouse.
6. **Legend** — reliability in percent.

It is a **median-month prediction** for the centre of the DXCC country — read it for *which
band, which hour*, not as an absolute figure.

In **QRPLog's split pane** the icon opens the palette in QRPLog itself, so it can be dragged
anywhere over the log, not only over the cluster's half. QRPLog also opens it for the call
being typed — see [QRPLog](qrplog.md#voacap-altv).
