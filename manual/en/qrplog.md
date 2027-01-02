# QRPLog — the logbook

**Address:** `/log` · [Česky](../cs/qrplog.md) · [Manual contents](README.md)

A contest and general logbook built for the keyboard. The journal of logged QSOs fills the
top, below it the band map, the radio status bar, the input row and the button bar.

> **Where the log lives.** QSOs are stored in **this browser** (IndexedDB), not in the
> interface. The same address must be used every time (`http://192.168.1.50` and
> `http://wifilt.local` are two different storages). Back the log up with
> [GIT LOG SYNC](#git-log-sync--the--palette) or on the [LOGSYNC](logsync.md) page.

![QRPLog](../img/qrplog-main.png)

## Controls

1. **Journal header** — column names: `Nr · Date · Time · Call · Freq · Mode · Snt · Rcv · Exch · TRX · DXCC`.
   The TRX column is titled with the name of the selected radio (here `IC-705`).
2. **Call (header)** — click it to open a search box that filters the journal by callsign.
3. **Journal** — the logged QSOs of the active log, newest at the bottom next to the input row.
   **Click a row to edit it** ([Editing a QSO](#editing-a-qso)). The DXCC column shows the
   country and distance worked out from `cty.dat` when the QSO was logged. `Alt++` / `Alt+-`
   (or the numpad `+` / `-`) change the text size.
4. **Band map** — appears while the DX cluster is connected: the spots around the radio's
   frequency, the red line is where the radio is. **Click a spot** — the radio tunes there, the
   callsign goes to *Call* and the log switches to S&P.
5. **`^` — band map span** — opens a choice of **50 / 100 / 200 kHz**.
6. **`▼` — fold the band map** away (and back).
7. **UTC time.**
8. **Frequency and mode** reported by the radio. When no radio answers, an editable **kHz**
   box and a mode selector appear instead, so you can log by hand; the mode chosen there also
   sets the default report.
9. **DXCC of the call being typed** — continent, country, prefix, CQ and ITU zone, local time
   offset, distance (QRB) and bearing (Az) from your locator. On a Linux PC or Raspberry Pi a
   small wheel after the country opens the [VOACAP palette](#voacap-altv). When the exchange holds a
   locator, its own azimuth and distance appear too. The small arrow left of *Call* points the
   bearing.
10. **Call** — the station's callsign. `Space` arms the [call search](#duplicate-and-partial-call-search).
    A frequency or mode typed here and confirmed with `Enter` retunes the radio instead
    (`14025`, `7.074`, `CW`, `14025CW`) — see [Frequency from the Call field](#frequency-and-mode-from-the-call-field).
11. **`*?`** (RUN) / **check** (S&P) — `*?` asks the station to repeat its call; `check`
    looks the call up in the log.
12. **Sent report** — fills itself in from the mode (`59` on phone, `599` on CW, RTTY and
    data). What you type here is also what is keyed (`579` goes out as `57n`).
13. **Received report** — logged as it stands; empty takes the default.
14. **EXCH** — the received exchange (free text). With a [TX serial offset](#tx-serial-offset)
    on, the label reads `001|EXCH` and shows the serial that goes out next.
15. **`nr?`** — asks the station to repeat its number.
16. **global** — widens the duplicate search from the active log to **all** logs (`Alt+G`).
17. **Macro preview** — exactly what `Enter` would send right now.
18. **RUN / S&P** — the operating style; it changes what `Enter` does (`Alt+U`).
19. **RTTY** — opens the [RTTY palette](#rtty-palette) (shown in RTTY, RTTY-R, USB-D, LSB-D
    with an ICOM-LAN link). In USB-D/LSB-D a **JTTY** button appears beside it
    ([JTTY palette](#jtty-palette)).
20. **TRX buttons** — choose which configured radio the log talks to (`Alt+1/2/3`); the
    labels are the names from SETUP. Only configured slots are shown.
21. **`?`** — [keyboard shortcuts](#keyboard-shortcuts-).
22. *(not in the picture)* **TS480** — the [TS-480 display palette](#ts480-palette) (only with a
    TS-480 behind local-trx). A **PA** button appears here when an EXPERT amplifier announces itself on
    TrxNet ([PA palette](#pa-palette)).
23. **LOG** — the [log manager](#log-manager-log): open, create, export logs. Lit while a log
    is active; hover to see its name.
24. **MACROS** — the [macro editor](#macro-editor-macros).
25. **GIT LOG SYNC** — one-click two-way sync of the log with a GitHub repository. A number in
    brackets = changes not in git yet; `↓2` in amber = another device has synced since.
26. **⚙** — the [GIT LOG SYNC palette](#git-log-sync--the--palette) with its settings.

## How to work a station

`Enter` does everything, and what it does depends on how much of the form is filled.
**`Enter` always transmits** (in CW and RTTY); `Tab` moves between fields without keying.

**RUN** (you call CQ):

1. Empty form, `Enter` → **CQ** goes out.
2. Type the call, `Enter` → your **exchange** (`TXEXCH`) goes out, the cursor moves to EXCH
   and a duplicate check runs.
3. Type the received exchange, `Enter` → the QSO is **logged**, **TU** goes out, RIT is reset,
   the serial number advances and the form clears. If you corrected the call after step 2,
   a `CALLTU` with the corrected call goes out instead.

**S&P** (you answer):

1. Type the call, `Enter` → **your call** goes out.
2. Type the exchange, `Enter` → your exchange (`TXEXCHSP`) goes out and the QSO is logged.
3. **prev exch** then appears: it re-sends the previous QSO's exchange if asked for a repeat.

Other keys: `Alt+Enter` logs **without sending** anything (phone QSOs), `Alt+W` clears the
form, `Esc` **aborts a transmission immediately**, `Home` / `End` jump to Call / EXCH. A click
anywhere else on the page returns the cursor to the field you were in.

**What the radio's mode decides** — there is no mode selector in QRPLog:

| Radio mode | What `Enter` does |
|---|---|
| CW, CW-R | the radio keys the text itself (CI-V CW message) |
| RTTY, RTTY-R | the interface keys real FSK + PTT |
| USB-D, LSB-D | goes out as AFSK through the [RTTY palette](#rtty-palette) / RTTY-ICOM page, or as JTTY through the [JTTY palette](#jtty-palette); with nothing holding the audio it is refused |
| SSB, FM, AM, DV | no macros — `Enter` only logs |

Calls from countries on the **Blocked DXCC list** (SETUP) are refused with
`⛔ BLOCKED: <country>`; in RUN the CQ goes out again at once.

### Frequency and mode from the Call field

| Typed in Call + `Enter` | Means |
|---|---|
| `14025`, `1840`, `14025.5` | kHz (a whole number is always kHz) |
| `14.025`, `7.074` | MHz |
| `CW`, `USB`, `LSB`, `RTTY`, `FSK`, `FM`, `AM`, `DV` | mode only; `SSB` = LSB below 10 MHz, USB above |
| `14025CW`, `CW14025` | both (no space — Space arms the call search) |

A callsign is never taken for a frequency: it has letters after its digits.

## Palettes and dialogs

### Log manager (LOG)

![Log manager](../img/qrplog-log-manager.png)

1. **Filter** — narrows the list of saved logs by name or call.
2. **active** — this log receives the QSOs; other logs have an **Open** button here.
3. **CSV** — download the log as CSV.
4. **ADIF** — download as ADIF (sent exchange as `STX_STRING`/`STX`, received as `SRX_STRING`/`SRX`).
5. **CBR** — download as Cabrillo 3.0. Check the `CONTEST:` name and the categories in a
   text editor before uploading — every contest robot names them differently.
6. **Edit** — change the log's name, exchange, locator, CW numbers ([below](#editing-a-log)).
7. **Del** — delete the log (with confirmation).
8. **STATISTICS** — a fold with QSOs of **all** logs by band × mode, with sums and shares.
9. **Delete all** — wipes every log in this browser (press twice).
10. **Contest** — the new log's name, e.g. `CQWW`.
11. **My call** — the callsign the macros send for this log.
12. **Exchange** — the exchange type:

    | Type | Sends | Typical use |
    |---|---|---|
    | NONE | the report only | ragchew |
    | NR | serial number | most contests |
    | NR+UTC | number + UTC time | BARTG HF |
    | NR+LOC | number + locator | VHF and up |
    | STATIC | a fixed text (*Exch value*) | zone, section, age, member number |
    | NR+TEXT | number + fixed text | VOLTA (`15`), TRC members, SARTG New Year |
    | CQ ZONE | your CQ zone from cty.dat (`15` for OK) | OK DX RTTY, CQ WW RTTY |
    | GRID4 | first 4 characters of the locator | Makrothen |

13. **`?`** — help for each exchange type.
14. **Report** — *Send RST in front of the exchange*; untick for BARTG Sprint, NAQP, Makrothen.
15. **Preview** — what the exchange will look like on the air.
16. **My locator** — for NR+LOC and for distance/bearing.
17. **Start QSO#** — the first serial number.
18. **CW numbers** — CW abbreviations `0→T`, `9→N` (`001` → `TT1`, `599` → `5NN`).
19. **Create & activate** — creates the log and makes it active.

On RTTY the exchange is sent joined with dashes (`599-001`), on CW and JTTY with spaces.

#### Editing a log

![Editing a log](../img/qrplog-log-edit.png)

1. **Edit log** — the form changes its title when a log is being edited.
2. **Contest** — renames the log (also the export file names).
3. **Exchange** — applies from the next QSO on; logged QSOs keep their format. A note shows
   how many QSOs are affected.
4. **My locator** — applies from the next QSO on; stored distances are not recalculated.
5. **Cancel** — discard the changes (so do ✕ and a click outside).
6. **Save changes** — write and close.

*My call* and *Start QSO#* cannot be changed — use the [TX serial offset](#tx-serial-offset).
Renaming a log to or from `JS8CALL` needs a second click: the DATA page logs JS8 QSOs into
the log of that name.

### Macro editor (MACROS)

![Macro editor](../img/qrplog-macros.png)

1. **Placeholders** — the tokens a template can use: `{MYCALL}`, `{DXCALL}`, `{RSTS}`,
   `{NR}`, `{PREVNR}`, `{LOC}`, `{UTC}`, `{EXCH}` (the whole exchange; on RTTY with the
   report), `{TU}`.
2. **Offset** — *Send my own numbering from 001* ([TX serial offset](#tx-serial-offset)).
3. **Log QSO# = 001** — which QSO of the log goes out as serial 001.
4. **CW** tab, 5. **RTTY** tab, 6. **JTTY** tab — each mode has its own set of eight macros.
   A tab with a changed macro carries a dot.
7. **Template field** — the macro text. Rows: CQ, Exchange — RUN, Exchange — S&P,
   Prev exchange — S&P, TU (after log), Call + TU, My call (S&P), NR? (repeat number).
   RTTY templates begin with `\r\n` (new line).
8. **Default** — restores the stock text; amber when the row was changed.
9. **Preview** — the template applied to a sample QSO.
10. **Cancel**, 11. **Save** — the macros are stored **in the interface**
    (`/log-macros.json`), so every browser sends the same wording.

A template changes the wording, never the logic: when `{LOC}`, `{UTC}` or `{TU}` resolve to
something is decided by the exchange type, band and RUN/S&P.

#### TX serial offset

For a contest in the middle of one continuous log: tick **Offset**, check that *Log QSO# = 001*
holds the next QSO number (it is offered) and **Save**. From then on that QSO keys `001`, the
next `002`… in `{NR}`, `{PREVNR}` and `{EXCH}`, CW and RTTY alike. The journal keeps the log's
own numbers; ADIF and Cabrillo export the serials actually sent. Opening another log switches
the offset off.

### Keyboard shortcuts (?)

![Keyboard shortcuts](../img/qrplog-help.png)

| Key | Action |
|---|---|
| `Alt+1` / `Alt+2` / `Alt+3` | select TRX1 / TRX2 / TRX3 |
| `Alt+U` | toggle RUN / S&P |
| `Alt+W` | clear the form |
| `Alt+G` | toggle **global** (duplicates across all logs) |
| `Alt+K` | [free-text message](#free-text-message-altk) |
| `Alt+S` | [statistics palette](#statistics-alts) |
| `Alt+V` | [VOACAP palette](#voacap-altv) for the call in Call (Linux PC / Raspberry Pi) |
| `Alt+T` | AUTOTUNE in the [RTTY palette](#rtty-palette) (S&P only) |
| `Alt+Enter` | log without sending a macro |
| `Alt++` / `Alt+-` | text size of the journal |
| `Esc` | close a dialog · abort a transmission · end the call search |
| `Home` / `End` | jump to Call / EXCH |
| `Space` in Call | arm the call search |

### Duplicate and partial-call search

`Space` in Call **arms** the search; from then on it follows every letter you type.

**Duplicates** — a call already in the log replaces the journal by that station's QSOs:

![Duplicate](../img/qrplog-dupe.png)

1. **Duplicate list** — the station's QSOs with a **LOG** column (which log, under which
   call). **Red** = worked on this band, **amber** = the call matched on another band. A dim
   Mode cell = a different mode.
2. **✕** — hides the list until the next `Space`.
3. **Call** — the list follows what you type.
4. **global** — search all logs, not only the active one (`Alt+G`).

**Partial calls** — a fragment opens a small palette:

![Partial calls](../img/qrplog-partial.png)

1. **CALL palette** — callsigns that *contain* the fragment, the closest (fragment + 1
   character) at the bottom. Drag it by the title, resize by the corner.
2. **global** — partial search across all logs (on by default).
3. **✕** — hide until the next `Space`.
4. **A callsign** — click it to put it into Call.
5. **Call field.**

The search ends when a QSO is logged in RUN or with `Esc` (when nothing is being sent).

### Editing a QSO

Click a row of the journal:

![Edit QSO](../img/qrplog-qso-edit.png)

1. **Call**, 2. **Date UTC**, 3. **Time UTC**, 4. **Frequency** (kHz), 5. **Mode**,
6. **RST Sent**, 7. **RST Rcvd**, 8. **Exchange** — the fields of the QSO.
9. **Delete** — remove the QSO (it travels to other devices through GIT LOG SYNC as a deletion).
10. **Cancel** — close without saving.
11. **Save** — store; the country, zones and distance are worked out again for a changed call.

### Free-text message (Alt+K)

![Free text](../img/qrplog-freetx.png)

1. **Route** — where the text goes (`CW`, `RTTY`, `RTTY ›` through the palette, `JTTY`).
   Drag the palette by it; double-click to put it back over Call.
2. **Text** — `Enter` sends, `Esc` discards (and aborts a running transmission).
3. **Counter** — characters left: 30 in CW, 33 in RTTY FSK, 200 through the RTTY palette,
   80 in JTTY. When the limit drops under the text, the palette turns red and refuses.

It opens only when the text can actually go out (not in phone modes).

### RTTY palette

![RTTY palette](../img/qrplog-rtty-palette.png)

1. **Title bar** — drag to move; the corner resizes (the extra room goes to the text).
2. **100% / 200% / 400%** — zoom the waterfall around the current tone.
3. **CLEAN** — decoded text as plain text in the order decoded instead of the time-aligned
   tape. Shared with the RTTY-ICOM page.
4. **State** — the mark the decoder listens on, e.g. `RTTY 1275`. A `?` after it means the
   mark could not be read from the radio and the RTTY-ICOM page's setting is used. In **S&P**
   an **AUTOTUNE** pill appears here (`Alt+T`): green when it has synced on a steady signal;
   pressing it moves the dial so the station sits on the markers.
5. **✕** — close (hands the radio audio back).
6. **Live spectrum** with the mark/space markers.
7. **Waterfall** — **click to tune**: in RTTY it moves the radio's dial, in USB-D/LSB-D the
   audio tone.
8. **Decoded text** — two columns, DEC 1 and DEC 2 (DeepRTTY on PC/RPi/Windows; either can be
   switched off on the RTTY-ICOM page, SETTINGS). Brightness = signal
   strength. **Click a word** and it lands in Call or EXCH, wherever the cursor was; while you
   aim, the text holds still (amber frame).

In USB-D/LSB-D the palette also transmits: macros go out as AFSK with a progress strip and an
**ABORT** button. Squelch is always off here; every other setting (tone, shift, AFC,
REVERSE, gain) lives on the [RTTY-ICOM page](data-rtty.md).

> **Opening the palette takes the radio's audio.** JS8Call, WSPR, Mercury, RTTY and JTTY share
> one audio link. If another page holds it, the palette says where and offers **TAKE THE
> SESSION OVER HERE** — it never takes it by itself, not even after a reload.

### JTTY palette

In USB-D/LSB-D a **JTTY** button opens the same kind of window for [JTTY](data-jtty.md): the
waterfall with the RX passband and below it the messages near the RX offset and anything with
your call. **Click the waterfall** to listen and answer there (Shift+click: transmit only),
**click a word** to put it into Call/EXCH, **double-click a line** to tune to that station and
take its call. While it is open, everything QRPLog sends in USB-D/LSB-D goes out as JTTY (the
macro editor has a JTTY tab). Only one of the RTTY/JTTY/CW palettes is open at a time.

### CW palette (DeepCW)

PC, Raspberry Pi and Windows only. In CW / CW-R a **CW** button (before TRX1) opens a window
that decodes the radio's audio with e04's neural **DeepCW** decoder (the same one as in
IonoSpotter):

![CW palette](../img/qrplog-cw-palette.png)

1. **Title bar** — drag to move; the corner resizes (the extra room goes to the text).
2. **AUTOTUNE** — moves the dial so the keyed signal sits on the radio's CW pitch; green when it
   is there. With *autotune* in ⚙ it does this once by itself after each retune.
3. **CLEAR** — empty the text.
4. **State** — the frequency of the station decoded and its strength in dB; hover for the
   pitch in use.
5. **⚙** — passband (250–700 Hz), autotune, and the pitch used when the radio does not tell it.
6. **✕** — close (hands the radio audio back).
7. **Strip** — the audio around the pitch (yellow dashed line); the green ticks mark the tone
   decoded. **Click a signal** to put it on the pitch (the dial moves; right way in CW-R too).
8. **Text** — written for good about 2 s behind the audio (the network reads 8 s at a time);
   the grey tail is not decided yet. Paler letters = less certain. **Click a word** and it
   lands in Call or EXCH, wherever the cursor was.

The pitch is read from the radio (CI-V 14 09) when it answers, otherwise the ⚙ value (600 Hz).
The palette only receives: CW is sent by the macros as before. It shares the radio audio with
JS8Call, WSPR, Mercury, RTTY and JTTY like the RTTY palette.

### Statistics (Alt+S)

![Statistics](../img/qrplog-stats.png)

1. **Bands** of the log in frequency order, **Σ** at the right.
2. **QSOs per band** (and per mode in a multi-mode log); duplicates are not counted
   (one QSO per call, band and mode).
3. **Multipliers** — *US/VE states* or *Zones* read from EXCH, or *Prefixes (WPX)* from the
   call. The **MULT** row gives the multipliers per band, below them the list of all distinct
   multipliers. The choice is remembered per log.
4. **✕** — close (`Alt+S` again does the same; `Esc` does not — it stays the TX abort).

### VOACAP (Alt+V)

**Linux PC and Raspberry Pi only.** The wheel icon after the country of the call being typed,
or `Alt+V`, opens the same propagation palette as the DX cluster — the call's DXCC to your
locator, 24 UTC hours × bands, the band and mode taken from the radio. Its controls are
described in [DXC → VOACAP](dxc.md#voacap--propagation-palette).

- The caret stays in **Call**; the palette floats over the log and is dragged by its head.
- While it is open it **follows the Call field**: type another call and, after a short pause,
  it shows that one.
- `Alt+V` again on the same call closes it (`Esc` does not — it stays the TX abort).
- In the [split pane](dxc.md) the cluster's VOACAP icons open this same palette over the log;
  a spot opened from there stays until you open another.

### TS480 palette

With a Kenwood TS-480 whose control panel is replaced by [local-trx](setup.md):

![TS480 palette](../img/qrplog-ts480.png)

1. **Title** — drag to move.
2. **⏻** — switch the radio on/off (green = on).
3. *(not in the picture)* **AF** — play the radio's receive audio in this browser. With AF on, in SSB/AM/FM a
   **PTT** button appears for transmitting the browser's microphone (secure origin only;
   drops after 1 s without audio or 3 minutes).
4. **Expand** — opens the full photo-accurate front panel in its own window.
5. **Radio display** — the real LCD segments; the **mouse wheel over a frequency digit** tunes
   by that digit (100 kHz … 10 Hz).
6. **Grip** — drag to resize; the display scales.

### PA palette

Appears with an **EXPERT 1K-FA** on TrxNet (its NET_ID set in SETUP → TrxNet). It shows the
amplifier's own telemetry: forward/reflected peak power and SWR (held in grey after the
transmission), the ALARM/TX/TUNE/CONTEST/BEEP lamps, heatsink temperature, the status line
(`OFFLINE`, `NO DATA`, `NO LINK`, `OFF`, `ON`), the band (red when it disagrees with the radio)
and a **tuning-segment scale** with `◀ ▶` to jump to the nearest segment centre. Buttons:
**OFF/ON** (ON also switches the radio's own tuner off), **STANDBY/OPERATE**, **PWR-L/PWR-H**,
**TUNE** (in STANDBY only; the carrier is yours) or **TUNE+** (an OI3 keyer provides the
carrier and restores the radio afterwards). Every button waits for the amplifier to confirm
and says so when it does not.

### GIT LOG SYNC — the ⚙ palette

![GIT LOG SYNC](../img/qrplog-gitsync.png)

1. **Status** — *Not set up yet*, the last sync, or what went wrong.
2. **Repository** — `owner/name` (or paste its GitHub address).
3. **Branch** — `main` by default.
4. **File** — `QSO-database.json` by default.
5. **Token** — a fine-grained GitHub token limited to this repository with *Contents: Read and
   write*. It is never shown back; **remove** deletes it.
6. **SAVE** — store the settings **in the interface** (shared by every browser).
7. **SYNC NOW** — sync both ways now.
8. **DOWNLOAD JSON NOW** — until git is set up, a JSON backup also downloads by itself 30
   minutes after the last QSO.
9. **Guide on GitHub** — the full description.
10. *(once it is set up; not in the picture)* **Open log viewer** — the read-only web page of the log on GitHub Pages.
11. **✕** — close.

**Setting it up:** create a GitHub repository (tick *Add a README*), create a fine-grained token
for just that repository with *Contents: Read and write*, fill in Repository and Token, **SAVE**,
**SYNC NOW**. A public repository makes the whole log public — needed only for the log viewer.

**How it merges:** a QSO is identified the same way as in LOGSYNC; when the same QSO differs,
the newer change wins; a deleted log leaves a note so it is deleted everywhere (the palette asks
before deleting a log you can see, after downloading a backup). The next QSO number never goes
backwards.

**The web log viewer:** upload `log-viewer/index.html` from the WIFILT repository next to
`QSO-database.json`, enable *Settings → Pages* (branch `main`, `/ (root)`). The page offers
filters under every column, statistics, a map with grey line, and ADIF/CSV download of the rows
shown.

### DXC beside the log

Press **DXC** in QRPLog's tab row and the page splits:

![DXC beside the log](../img/qrplog-dxc-split.png)

1. **DX cluster** — the same page as [DXC](dxc.md), with its own filters. A click on a spot's
   kHz tunes the radio, puts the call into *Call* **with the cursor**, and switches to S&P.
   In the split pane the kHz filter also offers **BAND by TRX** (only the band of the TRX the
   log is on).
2. **Divider** — drag to set the cluster's width (remembered).
3. **The logbook** — everything as usual.
4. **DXC** — press again to close the split. Under 900 px of width DXC opens as a window.
