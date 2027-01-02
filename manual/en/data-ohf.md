# DATA → OHF

**Address:** `/ohf.html` · [Česky](../cs/data-ohf.md) · [Manual contents](README.md)

OHF is a browser port of [open-hf-2800](https://github.com/NT7S/open-hf-2800) (Jason Milldrum
NT7S, MIT licence): an open HF data modem for a 2.8 kHz SSB channel. Bursts are single-carrier with
a frequency-domain equaliser and LDPC coding; repeats are combined (incremental redundancy), and
the link adapts its speed in steps called **gears** — about 80 b/s on the most robust to
~10 kb/s on the fastest. There are no time slots and no clock to set: send whenever the channel
is clear. It is bit-compatible with open-hf-2800 v0.5.4-beta.1 (commit `c1f4a3d`; v0.6 adds the
OHFD beacons, which the page only receives; v0.6.1 adds five 500 Hz gears, N0, N1H, N2H, N4 and N5,
and a short narrow acknowledgement, and v0.7 the wide gear G1H, which the page receives and sends; it
has v0.7.1-beta.2's link and passes its published conformance vectors) and is tested
against both the upstream Python daemon and the Rust `ohf-modemd`, so a WIFILT station works
stations running either. The author explains the design in
[Introducing open-hf-2800](https://nt7s.substack.com/p/introducing-open-hf-2800-an-open).

What the page does: CQ, datagrams and chat without a link; a **link** (CONNECT) with reliable chat
and file transfer; **Rapid QSO** on the four 500 Hz slots, logged to QRPLog; micro-beacons and a
**heard** list; APRS frames; **Winlink e-mail** (PAT) over a link. It needs a radio on ICOM-LAN in **USB-D** and holds the single radio
session. It runs on the ESP32 and on a PC/RPi alike.

| Gears | Width | Use |
|---|---|---|
| **G1–G7** | 2.8 kHz (signal at dial +0.2…+2.8 kHz, centre 1500 Hz) | G1 robust CQ/chat … G7 fastest link. **G1H** (1200 b/s, between G1 and G2) is used on a link when both stations know it (v0.7) |
| **G0**, **N0–N5** | 500 Hz | beacons, Rapid QSO, band segments without wide data. A link uses N0, N1H, N2H, N4 and N5 only when both stations know them (v0.6.1), otherwise N1–N3 |

> **Band plan:** many data segments allow at most 2.7 kHz, and some none that wide (30 m). Where
> wide data is not allowed, tick **500 Hz only** in SETTINGS — the page then never goes wide. The
> frequency turns red in the radio bar when it falls outside the chosen band plan profile (see
> below); it is a warning only, the band plan stays the operator's call.

![OHF](../img/ohf-main.png)

## Quick guide

Short recipes for the usual situations. Every control is described in the
[sections](#sections) below.

The pictures show both ends of every step: OK1HRA with an **IC-705** and OK4DC with an
**IC-7610**, here two simulated stations. Measurements from real radios are in
[On the air](#on-the-air). The numbers in a picture are explained just below it.

**Before you start (once):** call sign and locator in SETUP → Identity; the radio in USB-D as in
[Setting up the radio](#setting-up-the-radio); **CAL PLAN** for the band and power, then
**TEST BURST** in SETTINGS: ALC must stay at zero.

### Tune and listen

1. Click the **frequency** in the radio bar and pick the band's calling frequency. An **N**
   preset switches to 500 Hz, the others to 2.8 kHz.
2. Whoever transmits shows on the **waterfall** and in **HEARD**. CQs and datagrams are in
   **CHAT**.
3. A red frequency is outside the chosen band plan; its tooltip says why.

![The calling-frequency menu](../img/ohf-guide-tune.png)

**1** The frequency opens the menu. · **2** The band plan: *Auto* picks it from your call. ·
**3** The preset you are on. · **4** An **N** preset: 500 Hz.

### Call CQ and answer without a link

1. **CQ** in CHAT sends `CQ CQ DE <call> <locator>`.
2. To answer: click the call in CHAT or HEARD, which puts it in **To**. Type and press **Enter**.
3. Tick **ACK** to know it arrived: an acknowledgement with the SNR comes back.
4. Without a link every line goes as one datagram; it suits short messages.

![CQ and an acknowledged answer](../img/ohf-guide-cq.png)

**1** OK4DC's bursts in the waterfall, labelled with its call and SNR. · **2** Its CQ. ·
**3** A click on the call put it in *To*. · **4** The answer was acknowledged; the SNR is how the
other station heard you. · **5** OK4DC in HEARD.

### Chat over a link

1. The call in **Call** (LINK) — a click in HEARD puts it there. **CONNECT.**
2. Wait for **CONNECTED**: *To* in CHAT switches to the other station.
3. Type and press **Enter**. Text is acknowledged and repeated until it arrives; the speed adapts
   by itself.
4. At the end **DISCONNECT** (ABORT only when the other station no longer answers).

![A link and its chat](../img/ohf-guide-link.png)

**1** The call; a click in HEARD put it here. · **2** Once the link is up, CONNECT turns into
DISCONNECT. · **3** CONNECTED. · **4** *To* is now the other station. · **5** A line that came over
the link (*link* at the end of the line).

### When someone calls you

1. Leave **Accept links** on in SETTINGS.
2. An incoming CONNECT is accepted by itself: LINK shows CONNECTED and *To* in CHAT is the
   caller. Type away.
3. Either side ends the link (DISCONNECT).

![The same link at the station that was called](../img/ohf-guide-incoming.png)

The same link at OK4DC, the station that was called: **1** CONNECTED, with the caller as PEER. ·
**2** The link came up by itself. · **3** *To* is the caller.

### Send a file

1. Set up a link (above).
2. **FILES → Choose file → SEND FILE.** Progress is in the transmit log and in CHAT. You can
   send more files meanwhile: they wait behind it and go one after another.
3. The other station sees the file in FILES with a ✓ when the SHA-256 matches; a click downloads
   it.
4. Big files want a good signal: G1 is 600 b/s, G4–G5 around 2–2.6 kb/s.
5. **STOP** beside the progress stops sending, **STOP RECEIVING** under the files stops a file
   coming in; STOP takes the waiting files too. The link stays up and the next file arrives whole. Both stations need open-hf-2800
   v0.5.3 or later (or this WIFILT); towards an older one the buttons stay hidden — DISCONNECT
   instead.

![Sending a file](../img/ohf-guide-file.png)

**1** The file chosen. · **2** SEND FILE. · **3** How much of it the other station has
acknowledged. · **4** The gear the link has climbed to.

![The file at the other station](../img/ohf-guide-file-rx.png)

At OK4DC: **1** The data bursts coming in. · **2** The file arrived; ✓ means its SHA-256 matches.
A click downloads it.

### Rapid QSO as the activator (POTA, SOTA, contest)

1. An **N** preset in the frequency menu (500 Hz). In RAPID QSO choose the **Profile**, fill in
   **My ref** (POTA/SOTA) and **Exchange** (e.g. `599`; in a contest a serial or locator too).
2. **CQ.** Whoever calls appears in **Calling you**.
3. Click the caller → **ANSWER** (sends it your exchange).
4. When it confirms: **TU + LOG**, or **TU + NEXT** when another one is waiting (TU, logging and
   the exchange to the next one in a single burst).
5. Did not get through? **RPT** sends the same again and the other end combines both copies.
6. QSOs are in QRPLog's **OHF** log (**VIEW LOG**), and in **ADIF** for POTA/SOTA uploads.

![A caller in Calling you](../img/ohf-guide-qso-calling.png)

**1** Profile, My ref and Exchange. · **2** Your CQ. · **3** OK4DC calls you: its SNR, slot and
what it said. · **4** ANSWER.

![The QSO logged](../img/ohf-guide-qso-logged.png)

**1** The QSO went to the log. · **2** What this session has logged. · **3** VIEW LOG opens
QRPLog's OHF log.

### Rapid QSO as the hunter

1. Tune to the activator and set your **Exchange** (e.g. `599`).
2. Click its call in CHAT or HEARD, type your exchange (e.g. `599`) and press **Enter**: a
   datagram addressed to it lands in its *Calling you*.
3. Its reply with the exchange shows in CHAT, and it appears in your *Calling you*. Click it →
   **TU + LOG** (sends TU 73 and logs the QSO).

![The hunter's side](../img/ohf-guide-qso-hunter.png)

At OK4DC, the hunter: **1** The activator's CQ. · **2** Your 599 to it. · **3** Its exchange. ·
**4** After the click in *Calling you* it is the station you are working. · **5** TU + LOG.

### Winlink mail (PAT)

1. **PAT MAIL → COMPOSE**, recipient, subject, text → **SAVE TO OUTBOX**.
2. **Gateway / station**: the call of the gateway or station, *Connect to* as appropriate.
3. Tune to its frequency → **CONNECT & EXCHANGE.** PAT sends the OUTBOX, takes the mail waiting
   and closes the link itself.
4. A gateway needs the **Winlink password** in PAT SETTINGS.

![A P2P mail exchange](../img/ohf-guide-pat.png)

**1** The station or gateway. · **2** What it is. · **3** CONNECT & EXCHANGE. · **4** The result:
one message sent, one received. · **5** The folders: the new message waits in INBOX.

### Be seen (beacon)

1. SETTINGS → **Beacon**: pick an interval, and **Beacon width** to suit the band. A beacon goes
   only on a clear channel and never during a link.
2. **BEACON** in LINK sends one now.

![A beacon heard](../img/ohf-guide-beacon.png)

OK4DC's beacon as you hear it: **1** a short 500 Hz burst. · **2** In the transmit log, with the
locator and power. · **3** In HEARD. · **4** BEACON sends your own one now.

### When it does not work

- **Nothing is sent:** look at **TX HOLD**, **BUSY** (channel occupied, click to override) and
  the transmit log; datagrams expire after the queue time.
- **The other station cannot hear you or reports a poor TX CHECK:** check ALC (TEST BURST) and
  lower the power or **Highest gear**.
- **A link struggles:** save **REPORT** and **RX WAV 30 s** at that moment and see the
  [table below](#when-a-link-struggles).

## Controls

1. **Radio bar** ([below](#the-radio-bar)).
2. **Waterfall.**
3. **LINK** — connect to a station, link status, transmit log, constellation.
4. **CHAT** — everything received as text, and sending.
5. **RAPID QSO** — short contest/POTA/SOTA exchanges.
6. **HEARD** — stations heard.
7. **FILES** — send and receive files over a link.
8. **PAT MAIL** — Winlink e-mail over a link ([below](#pat-mail)).
9. **SETTINGS.**

## The radio bar

![Radio bar](../img/ohf-radiobar.png)

1. **TRX · frequency** — click for the **OHF calling frequencies** of an open-hf-2800 band plan
   profile (US FCC, UK RSGB, IARU Region 1/2/3, Unrestricted). **Auto** picks the profile from
   your call sign (OK1… → IARU Region 1); another can be chosen in the menu and is kept in the
   station profile. A preset tunes the TRX (USB-D dial) and sets the width the way upstream does:
   **N** presets switch to 500 Hz, the others to 2.8 kHz (not while a link is up). Hover a preset
   for upstream's note. Any other dial can still be typed in below the presets. When the dial is
   outside the profile (a keep-out such as a beacon frequency, a segment without data, a width
   above the segment's limit, a 60 m channel), the frequency turns red; the reason is in its
   tooltip and in the menu's footer.
2. **CAL PLAN** — the shared TX gain calibration (as for RTTY, JTTY, JS8 and WSPR).
3. **Mode**, 4. **Power**, 5. **Model**, 6. **AUD1**, 7. **Link** — as on the RTTY page.
8. **2.8 kHz / 500 Hz** — the width in use; a click switches *500 Hz only* (SETTINGS) on or off.
   Not while a link is up.
9. **TX HOLD** — nothing keys while it is on; queued frames wait (and expire after the queue
   time). Click to toggle.
10. **CLEAR / BUSY** — listen before talk: frames wait while the channel is busy. Click to
    override (it still waits for a burst being received). On 500 Hz, OHFD beacons at
    2.5–2.7 kHz above the dial do not count as busy: they share the calling channels.
11. **RX** — bursts detected / headers / payloads decoded.

When an add-on is attached to the link (for example a mail client bridge), a further pill shows
its state.

## Sections

### Waterfall

![Waterfall](../img/ohf-waterfall.png)

1. **Live spectrum.**
2. **Waterfall** with the 2.8 kHz channel and the four 500 Hz slots (600, 1150, 1700 and
   2250 Hz) marked. Each decoded burst leaves the sender's call and SNR on it. **Click a slot** to
   send narrow bursts there.

### LINK

![LINK](../img/ohf-link.png)

1. **Call** of the station to connect to (a click in HEARD fills it in).
2. **Start gear** — `auto` or a fixed first gear; the link adapts from there.
3. **CONNECT** — one round trip (CONNECT → CONN_ACK); while connected it becomes **DISCONNECT**.
   A short text still waiting (up to 2048 B) is delivered first; if it does not get through in about 15 s, the link ends anyway.
4. **ABORT** — drop the link here at once, without telling the peer.
5. **Status** — state, peer, the gear we transmit with and its rate, and the last received
   burst's SNR, EVM, frequency offset (CFO) and delay spread.
6. **TX CHECK** — your transmitter as the peer measures it: `clean` with an EVM of −26 dB or
   better confirms a clean signal; worse means too much drive (ALC) or a dirty audio path.
7. **BEACON** — a header-only micro-beacon now: call, grid, power, station flags.
8. **ID** — a station identification frame now (sent automatically every ≤9 minutes and at the
   end of a transmission while a link or traffic runs).
9. **Transmit log** — what was queued and sent, BUSY/TX HOLD waits, received frames with SNR and
   EVM.
10. **Constellation** of the last decoded burst (gear, modulation, SNR).

### CHAT

![CHAT](../img/ohf-chat.png)

1. **The chat** — CQs, datagrams, link chat, APRS frames (as a TNC2 line), file arrivals; the
   right column says how a line came: gear and SNR, `link`, `APRS`, `QSO`.
2. **To** — `CQ` or a call. Without a link, text goes out as a datagram (DGRAM); to the station
   you are connected to, it goes over the reliable link chat.
3. **Message** — **Enter** sends.
4. **ACK** — ask the addressed station for a one-shot acknowledgement (datagram to a call only).
   Without an answer the datagram is repeated up to twice, then the line says `no ACK`.
5. **SEND.**
6. **Quick datagrams** — `CQ` (`CQ CQ DE <call> <grid>`), `QRZ?`, `73` to the call in *To*.
7. **CLEAR.**

**Esc** stops a transmission in progress.

### RAPID QSO

![RAPID QSO](../img/ohf-qso.png)

Short exchanges on a 500 Hz slot, for POTA/SOTA activations and contests: one burst per over.

1. **Profile** — `POTA`, `SOTA` or `Contest`: what CQ says and how the QSO is logged (POTA/SOTA put
   your reference in the log as MY_SIG).
2. **My ref** — your POTA/SOTA reference.
3. **Exchange** — what ANSWER and TU + NEXT send; its first word is the RST sent in the log.
4. **Gear** — N2 carries a whole exchange in one codeword.
5. **Structured** — send compact binary QSO messages instead of text (callers who use them get
   them back anyway).
6. **Calling you** — stations that called, with SNR, slot, what they said and how long ago.
   **Click one** to work it.
7. **Working** — the station being worked.
8. **CQ**, 9. **ANSWER** (your exchange to the station worked), 10. **TU + LOG** (TU 73, then log
   it), 11. **TU + NEXT** (log it, TU and send the exchange to the next caller in one burst),
   12. **RPT** (the last datagram again; the other end combines both copies, +3 dB),
   13. **CANCEL** (drop what still waits to be sent).
14. **Logged** — how many QSOs this session logged.
15. **VIEW LOG** — opens QRPLog on its **OHF** log.
16. **ADIF** — this session's QSOs as ADIF (open-hf-2800's record format, `MODE=DATA`).

### HEARD

![HEARD](../img/ohf-heard.png)

1. **Stations heard** — from beacons, datagrams and link frames: age, SNR, the gear heard, the
   gear the station recommends for a link (wide/narrow), grid, power, slot and the station flags
   from its beacon (QRP, POTA, SOTA, IGATE, BBS, WINLINK, SPOTTER). **Click a row** to put its call
   into LINK and CHAT *To* (and QRPLog's Call).

### FILES

![FILES](../img/ohf-files.png)

1. **Choose file**, 2. **SEND FILE** — over the reliable file stream of the current link; the
   other end checks it with SHA-256.
3. **Received files** — name, size, sender, ✓ when the checksum matches; click to download. They
   stay in the tab until it is closed.
4. **STOP** (sending) and **STOP RECEIVING** (a file coming in) — end that one transfer; the link
   stays up. Shown only while the other station can do it too (open-hf-2800 v0.5.3 or later).

### PAT MAIL

![PAT MAIL](../img/ohf-pat.png)

**PAT** sends and fetches Winlink e-mail over an OHF link: a phone, the radio and the interface
are enough, with no PC and no Winlink client program. It is a JavaScript port of parts of
[Pat](https://github.com/la5nta/pat) and [wl2k-go](https://github.com/la5nta/wl2k-go) by Martin
Hebnes Pedersen, LA5NTA (MIT licence): the B2F protocol, the LZHUF compression and the secure
login. It is **not Pat**. It works with the Winlink network and is not affiliated with or endorsed
by the Winlink Development Team or the Amateur Radio Safety Foundation. The mail travels on the
link's Winlink stream (stream 5), as in open-hf-2800's own Winlink port, so the other end can be
another WIFILT, or Pat or Winlink Express on top of open-hf-2800.

1. **Gateway / station** — the callsign to call.
2. **Connect to:**
   - **P2P station** — another station running PAT, Pat or Winlink Express in P2P mode.
   - **Winlink gateway** — a gateway that takes OHF links.
3. **CONNECT & EXCHANGE** — calls with the CONNECT settings of [LINK](#link). Once the other end
   answers, PAT logs in, offers the outbox and takes whatever waits for this callsign. The link
   closes by itself after the exchange. It cannot start while another link is up.
4. **STOP** — closes the link at once. Whatever did not finish stays where it was and goes next
   time.
5. **Progress** — each step (calling, handshake, login, sending, receiving) with a bar for the
   message in transfer; at the end *sent / received / deferred / already there*. A call nobody
   answers, or one the page may not transmit (no radio, a TX calibration running…), ends here
   with the reason.
6. **Folders** — INBOX, OUTBOX, SENT, ARCHIVE, with counts. Sent messages move to SENT; a message
   the other side already had counts as sent too.
7. **COMPOSE** — a new message:
   - **To** and **Cc** take callsigns (`OK4DC`, which is `OK4DC@winlink.org`) or ordinary e-mail
     addresses. The subject cannot be empty; the Winlink system refuses that.
   - Attachments; **Shrink images** (PAT SETTINGS, on by default) re-saves pictures as JPEG of at
     most 1024 px.
   - Below the text, the size **on the air** (compressed) and how long that takes: at the link's
     speed while a link is up, otherwise at G1 (600 b/s) and at 2.6 kb/s.
   - **P2P only** — never through a gateway, only over a P2P link to the station it is addressed
     to.
   - **SAVE TO OUTBOX** — nothing is sent until an exchange.
8. **The list** — click a message to read it, download its attachments, reply, forward, archive
   or delete it (in OUTBOX: edit or delete).
9. **PAT SETTINGS:**
   - **Winlink password** — for the secure login at gateways (your winlink.org password). It is
     kept on the interface, so every browser at this station logs in with it. Anyone on this
     network can read it back, as with the GIT LOG SYNC token; unlike that token it is **not** in
     the configuration backup. The first connection of a new callsign opens the account, and the
     message "Your New Winlink Account" brings the password: PAT fills it in, press **SAVE**.
   - **Answer P2P mail calls** — while **Accept links** (SETTINGS) is on, a station that links to
     this one gets a mail exchange instead of chat and files. Leave it off for keyboard chat.

**Mail** stays in this browser (IndexedDB), like the contest log; another browser has its own
mailbox. PAT has no telnet: it works over the radio only. Not there yet: a gateway list, forms,
position reports, the INQUIRY catalogue.

### SETTINGS

![SETTINGS](../img/ohf-settings.png)

1. **TRX RF power** — written to the radio when the page opens and after the link returns.
2. **500 Hz only** — G0 and the N gears only; the page will not go wide until you untick it.
3. **Narrow slot** — the audio carrier of the 500 Hz bursts this station sends.
4. **Datagram gear** — for CQ and chat without a link (G1 the robust wide one, G0 the robust
   500 Hz one).
5. **Beacon** — a periodic micro-beacon while no link is up (only when the channel is clear); the
   grid comes from SETUP → Identity.
6. **Beacon width** — on: a 500 Hz beacon (G0) at the narrow slot; off: 2.8 kHz (G1).
7. **Station flags in beacons.**
8. **TEST BURST 10 s** — the calibration signal: a real burst (G4, or N1 in 500 Hz mode) looped
   without gaps, so the radio sees the bursts' true peaks. **Watch the ALC — it must stay at
   zero**; the bursts are sent with their peak at the calibrated tone level of CAL PLAN, so the
   wide gears need a clean transmitter. Esc stops it.
9. **REPORT** — a diagnostic file: settings, link status, the last bursts with their
   measurements, the event log.
10. **RX WAV 30 s** — the last 30 s of received audio, as the decoder heard it.
11. **Highest gear** — a 2.8 kHz link never adapts above it (500 Hz links are not limited). Lower it if peers report a poor EVM from
    you.
12. **Accept links** — answer an incoming CONNECT (off: this station only calls out).
13. **Monitor datagrams** — show datagrams between other stations too.
14. **ACK anycast** — answer ACK requests sent to CQ, not only to your call.
15. **Narrow slots RX** — also listen on the four 500 Hz slots (more CPU; a phone may prefer it
    off).
16. **Queue expiry** — drop a frame that waited this long for a busy channel or TX HOLD.

The settings are part of the station profile (`/js8-config.json`), so another browser on the same
station starts with them.

## On the air

The pictures below come from a real link between two WIFILT stations: an **IC-7610** (OK4DC,
wired, 30 W, WIFILT on a PC) and an **IC-705** (OK1HRA, on Wi-Fi, 10 W, WIFILT on an ESP32), both into
dummy loads, at 14.105 MHz USB-D. You see the OK4DC side.

![A link on the air](../img/ohf-air-main.png)

1. **Model** — the IC-7610 of this station. The red **CAL PLAN** beside it says that this radio has
   no calibration for the 20 m band.
2. **2.8 kHz** — the wide gears are in use.
3. **Waterfall** — the live spectrum across the 2.8 kHz channel. Below it are the 500 Hz slots and
   the calls heard, with their SNR.
4. **Link statistics** — the link is CONNECTED to OK1HRA and sends at **G5** (6.8 kb/s on air).
   OK1HRA arrives with an SNR of 24 dB and an EVM of −20 dB, 2 Hz off frequency, with a delay
   spread of 0.70 ms. **TX CHECK** is the best EVM the peer has measured on your bursts.
   The top gears need about −26 dB.
5. **Constellation** of the last burst received: G5, 32-APSK.
6. **Transmit log** — each burst received, with its gear, SNR and EVM, and each acknowledgement
   (SACK) sent.

![Chat and files over the link](../img/ohf-air-files.png)

1. **The link in the chat log** — the call, the file sent (8767 B), the file received (6848 B,
   SHA-256 OK) and the peer's chat line.
2. **Received file** — ✓ when its checksum matches; click to download.

### Setting up the radio

These follow the open-hf-2800
[operator setup guide](https://github.com/NT7S/open-hf-2800/blob/main/docs/08-operator-setup-guide.md)
(NT7S):

- **USB-D** (USB with DATA on), on every band.
- **RX filter at least 3 kHz** (FIL1). A 2.4 kHz filter is enough up to about G4; the stations
  above used 3.6 kHz. **TX bandwidth for data wide** (TBW WIDE, about 100–2900 Hz).
- **NB, NR, speech compressor, auto notch, manual notch off.**
- **AGC SLOW or MID** is recommended. FAST made no measurable difference here.
- **The modulation source is LAN**: DATA1 MOD = LAN on an IC-7610, DATA MOD = WLAN on an
  IC-705.
- **CAL PLAN** for the band and power, then **TEST BURST** in SETTINGS: **the ALC must stay at
  zero.** The wide gears need a linear transmitter, so use no more power than the path needs.

### What it does on two real radios

Measured on 2026-12-11 with the stations above:

| Test | IC-705 → IC-7610 | IC-7610 → IC-705 |
|---|---|---|
| **Link**, 12 kB file | **2657 b/s**, gear G5 | **1869 b/s**, gear G4 |
| Link set up (CONNECT) | 6 s | — |
| Datagram G1–G5 | decoded | decoded |
| Datagram G6 | 1 of 3 | not decoded |
| Datagram G7 | not decoded | not decoded |

The 500 Hz gears G0, N1 and N2 decoded both ways, and N3 one way. A 500 Hz link moved 1.5 kB at
130 b/s and 66 b/s. These 500 Hz figures were measured before the timing fixes described below,
so expect better ones.

**G6 and G7 are limited by the radios.** The EVM of both radios' bursts stays at −18 to −21 dB
even at an SNR of 25–33 dB, and 64- and 128-APSK need better. The interface itself is not the
limit: through the whole software path (48 kHz → 8 kHz, µ-law there and back) a burst keeps an EVM
of −36 dB. The link adapts its gear by itself. If your peers keep reporting a poor TX CHECK,
lower **Highest gear** in SETTINGS.

### Timing the transmissions

An ARQ link is a fast back-and-forth: a burst, the peer's acknowledgement, the next burst. Over
ICOM-LAN three things decide whether the edges of each burst reach the air:

- **PTT key-up lead** — each burst starts with 150 ms of silence. The interface keys the radio and
  starts the audio in the same instant, and without the lead an IC-705 on Wi-Fi cut the first
  60–100 ms of a burst. That is where the preamble sits, so the peer never noticed the burst at all.
  open-hf-2800 itself waits 120 ms (`ptt_lead_ms`).
- **The radio's TX buffer** — the audio the radio holds before playing it. For an IC-705 it
  follows the measured Wi-Fi jitter (300–500 ms). A wired radio gets a fixed 300 ms. At 150 ms an
  IC-7610 left a 20–40 ms hole in about every third burst: the header decoded, the payload was
  lost. An IC-705 on Wi-Fi lost 7 of 20 bursts that way, and none at 300 ms.
- **PTT release** — PTT stays down for the radio's buffer plus 50 ms after the last packet, so
  the radio plays out what it holds. Before this was fixed an IC-705 lost the last third of a
  second of every burst.

All this happens by itself and there is nothing to set. It does add to the time a burst takes,
and the link's timers allow for it.

### When a link struggles

Save **REPORT** and **RX WAV 30 s** (SETTINGS) while it happens. The report lists every burst with
its SNR and EVM, and the WAV holds what the decoder heard.

| What you see | Likely cause |
|---|---|
| `RX Hdr=OK … Pay=CRC_FAIL` with an SNR near 0 dB, while the same station's other bursts show 25 dB or more | A **hole inside the burst**: the sending radio ran out of TX audio (Wi-Fi, a network stall). The RX WAV shows a short dip to silence in the middle of the burst. |
| The peer's bursts are on the waterfall, but the RX count does not grow | The **start of the burst is cut** (no preamble). The sending station needs a version with the key-up lead, and its radio must key without delay (VOX off, PTT by CAT). |
| Only the top gears fail, with an EVM of −18 to −21 dB | **Linearity**: ALC above zero, too much power, a narrow TX bandwidth, or a narrow filter. Lower **Highest gear**. |
| One direction is much slower than the other | The **acknowledgements of the slower side are lost**. The sender repeats and falls to lower gears. Look in the peer's report for missing `RX SACK`. |
