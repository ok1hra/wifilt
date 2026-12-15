# WATCH — watching the data pages from another browser

**Address:** `/watch.html` · [Česky](../cs/watch.md) · [Manual contents](README.md)

Only one browser can operate the radio's data modes at a time (the *session*). WATCH lets other
browsers **follow passively** what the operator sees — decoded traffic, stations, transfer
state and, optionally, the waterfall and receive audio. The viewer cannot transmit, tune or
take the radio over: the page does not even contain that code. **PC and Raspberry Pi builds
only** (not on the ESP32 box), up to 8 viewers. Switched on in
[SETUP → Web server](setup.md#web-server); the *held elsewhere* card on every DATA page
offers **WATCH WITHOUT TAKING OVER**.

![WATCH](../img/watch-main.png)

## Controls

1. **Holder** — which mode is running and from which address it is operated
   (`JS8 · operated from 192.168.1.30`); `LIVE` while data arrive.
2. **Viewers** — how many browsers are watching.
3. **Mode tabs** — JS8, WSPR, RTTY, JTTY, Mercury, OHF; the running one carries a dot. A tab of a
   mode that is not running shows its last state.
4. **Waterfall** — show the waterfall. It is computed in this browser from a copy of the radio's
   receive audio, so it costs the operator nothing and runs even when nobody operates.
5. **Listen** — play the receive audio here (only when *Viewers may take RX audio* is allowed
   in SETUP).
6. **The waterfall** with its frequency scale.
7. **The view** — the operator's screen as of the time shown: dial frequency and speed, traffic
   and stations (JS8), spots (WSPR), decoded text DEC 1 / DEC 2 with transmitted text in red
   (RTTY, JTTY), connection and transfer state (Mercury); chat, link, stations heard with a map,
   Rapid QSO callers and files (OHF).

A message being typed in the operator's composer is never published, nor anything of OHF's PAT
MAIL; blocked DXCC stations are
filtered out as on the operator's screen.
