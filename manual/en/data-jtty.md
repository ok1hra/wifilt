# DATA → JTTY

**Address:** `/jtty.html` · [Česky](../cs/data-jtty.md) · [Manual contents](README.md)

JTTY is WSJT-X 3.2's keyboard-to-keyboard mode: operated like RTTY (send whenever you like, no
time slots) but 4-tone GFSK with strong error correction — it copies down to about −14 dB and a
frame arrives correct or not at all. A frame is 1.888 s and ~127 Hz wide; a message is 1–16
frames, at most 80 characters. Compatible with WSJT-X 3.2/3.3. It needs a radio on ICOM-LAN in
**USB-D** and holds the single radio session. There is a [JTTY palette in
QRPLog](qrplog.md#jtty-palette) for contests; this page owns the settings.

![JTTY](../img/jtty-main.png)

## Controls

1. **Radio bar** ([below](#the-radio-bar)).
2. **Waterfall.**
3. **RX** — band activity and RX frequency.
4. **TX** — function keys, message, live entry.
5. **SETTINGS.**

## The radio bar

![Radio bar](../img/jtty-radiobar.png)

1. **TRX · frequency** — WSJT-X's JTTY dial frequencies (20 m 14.090 is the meeting place); red
   off those channels.
2. *(TIMETABLE — hidden in the picture)*
3. **CAL PLAN** — the shared TX gain calibration.
4. **Mode**, 5. **Power**, 6. **Model**, 7. **AUD1**, 8. **Link** — as on the RTTY page.
9. **F TOL** — how far around the RX offset the receiver searches first; click cycles
   20/50/100/200/500 Hz.
10. **Profile** — `UNKNOWN` / `FIELD DAY` / `ROUNDUP`: how compactly your text is packed (under
    Roundup `599 001` fits one frame).
11. **DEC** — frames decoded and how long the last receive window took (keep it well under
    470 ms on a phone).

## Sections

### Waterfall

![Waterfall](../img/jtty-waterfall.png)

1. **Live spectrum** with the green RX passband.
2. **Waterfall** — **click** a signal to listen there (TX moves with it unless *Hold TX*);
   **Shift+click** moves only TX (red line). Each decode leaves its SNR on the waterfall for 20 s.

Over the spectrum stand the **calls of the stations that are sending**: red calls you, green calls
CQ, yellow is your own call, white the rest. A label stays 60 s after its station was last heard.
**Click** it to listen there and take the call into *DX call*.

### RX

![RX](../img/jtty-rx.png)

1. **Band activity** — everything decoded: UTC, SNR, audio frequency, text.
2. **RX frequency ±70 Hz** — the label of the second log.
3. **RX frequency** — what is near the RX offset, anything with your call, and what you send
   (red, `TX`). A message grows frame by frame (amber cursor); `…` = a missed frame. CQs green,
   messages with your call red-tinted.
4. **CLEAR.**

**Click a word** → QRPLog's Call/Exch. **Shift+click** → *Rcvd*, **Ctrl+click** → *Call next*.
**Double-click a line** → tune to that station and take
its call into *DX call*.

### TX

![TX](../img/jtty-tx.png)

1. **DX call** (`%H`), 2. **Exch** — what you send (`%E`); a serial number counts up with each QSO
   logged. It goes out without `599`: JTTY copies or it does not.
3. **Rcvd** — the exchange you received, 4. **Call next** (`%Q`) — who comes after this QSO.
5. **Run / S&P / Chat** — the sets of function keys, as in WSJT-X 3.3.
6. **Enter sends message** — with nothing typed, Enter sends what comes next in the QSO; that key is
   framed. Run: F1 CQ → F2 exchange → F3 TU (logs). S&P: F4 your call → F2 → F3.
   In Chat there is **MyCall: prefix** instead: an over that does not name you starts `OK1HRA: `.
7. **F1–F8**, **Shift+F1–F8** — hover to see what a key sends. *TU Now* (F6) thanks and logs this
   station and works *Call next* in one over.
8. **Message** — **Enter** sends it; **Ctrl+Up / Ctrl+Down** brings back earlier overs.
9. **LIVE** (or **F9**, **Alt+J**) — live entry: transmits at once and sends what you type as you
   type, with `<<<<<` filler between; **Enter** ends it, it also stops after the idle time.

**Esc** or **ABORT** stops any transmission; one transmission is never longer than 180 s.
**F10** goes to *DX call*.

A key that logs (F3, F6) writes the QSO into a log named **JTTY** in QRPLog, made on the first one.
Working a contest from QRPLog's own log? Use the [JTTY palette](qrplog.md#jtty-palette) there.

### SETTINGS

![Settings](../img/jtty-settings.png)

1. **TRX RF power**, 2. **TX offset**, 3. **Hold TX** (keep the TX offset when clicking
   elsewhere), 4. **Live entry** (and its idle stop).
5. **RX offset**, 6. **F Tol**, 7. **Search band** (default 1200–1800 Hz; wider costs CPU),
   8. **Exchange profile**.
9. **Set** — its name and what Enter steps through. **DEFAULTS** restores a built-in set, **COPY**
   makes one of your own.
10. **Function keys** — a label and a macro each: `%M` your call, `%H` DX call, `%Q` Call next,
    `%E` exchange, `%N` serial number, `%G` grid, `%R` report; `%[` PTT on, `%]` send and PTT off,
    `%L` log the QSO. Without `%[` or `%]` a key only adds its text to the message.
11. **TrxNet text stream** — decoded JTTY on `/jtty-rx`, transmissions on `/jtty-tx`.

A JTTY QSO in QRPLog is logged as **JTTY** (ADIF `MODE=MFSK SUBMODE=JTTY`).
