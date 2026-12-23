# PAT: the Winlink mail client

PAT MAIL sends and fetches Winlink mail over the link of the modem page it sits in. In this
repository that is the OHF page (`/ohf.html`, open-hf-2800). Upstream pins, and what was and
was not ported, are in `third_party/pat/README.md`.

PAT is a hand-written JavaScript port of parts of la5nta's
[wl2k-go](https://github.com/la5nta/wl2k-go) and [Pat](https://github.com/la5nta/pat), both MIT.
It is not Pat, and the page, README, manual and notices say so. It works with the Winlink network
and is not affiliated with it.

## Decisions

- **A section of a modem page**, not a page of its own. The modem and the radio lease belong to
  the page; a second copy of either would compete for the radio.
- **One client, any modem.** `pat.js` knows nothing about the modem. The page sets
  `window.PatLink` (the contract is at the top of `data/pat.js`); `data/ohf-pat-link.js` is
  OHF's.
- **Mail in the browser** (IndexedDB `wifilt-pat`). **The password on the interface**
  (`/pat-settings.json`, served by the firmware), and for the same reason as the GIT LOG SYNC
  token **not** in `/config/download`.
- **Radio only.** No telnet to the CMS, so the firmware needs no TCP relay.
- **Nothing from closed software.** No Winlink Express files or XML, no WDT Standard Templates.
  Not Pat's Winlink API key either: WDT issued it for Pat.
- **Names.** "PAT", with credits. The SID says `WIFILT-PAT1`, so it never claims to be Pat or
  Winlink Express.

## Architecture

```
ohf.html          PAT MAIL section + compose dialog, pat.css
pat.js            UI and the exchange: folders, list, reader, editor, CONNECT & EXCHANGE, P2P answer
pat-b2f.js        message structure, B2F Session (event-driven; both roles), secure login, MD5
pat-lzhuf.js      LZHUF + CRC16 (B2 form), encoder bit-exact with wl2k-go
pat-store.js      IndexedDB: messages (by MID, folder index), gateways, attempts
ohf-pat-link.js   window.PatLink over the OHF engine (OhfHostLink hook of ohf.js)
```

### PAT over OHF

- **Stream 5 (WINLINK)** carries the B2F bytes, as in open-hf-2800's own Winlink shim
  (`modem/open_hf_l2/winlink_shim.py`). PAT therefore talks to any OHF station running a Winlink
  client: another WIFILT with PAT, or Pat / Winlink Express on top of open-hf-2800.
- While PAT is not in an exchange, stream 5 goes where it went before: a host program attached
  to the page, or the page's chat list.
- **Calling** uses the page's CONNECT gear and slot (`OhfPage.connectPeer`). A call the page
  may not transmit (`OhfPage.txBlockingReason`) fails at once with the page's reason.
- **Kinds:** P2P station and Winlink gateway. Radio-only is not offered: the gateway would have to
  see `CALL-T` as the caller, and the OHF engine calls with the station's registered call.
- **Answering:** with "Answer P2P mail calls" on and Accept links on, a station that links to
  this one gets a B2F master session.

### The exchange

1. **Call.** `PatLink.connect(me, target, kind)`; the page's link takes the bytes (`tapData`).
2. **Run.** On `CONNECTED` a `PatB2f.Session` starts with `master: false`, because the called side
   speaks first. It is fed the link bytes and writes through `PatLink.send`.
3. **Outbound.** The outbox is offered by the wl2k-go rules (`deliverable`):
   - to a CMS, everything except `X-P2POnly`;
   - to a P2P station, only messages whose single receiver is that station.

   Sent and rejected ("already have it") messages move to SENT. Deferred ones stay in the outbox.
4. **Inbound.** Proposals for a MID the browser already holds are answered `-`, new ones `+`.
5. **Close.** If the link is still up 12 s after the session ends (at once after a failure), PAT
   closes it. The bytes stay PAT's until `DISCONNECTED`.

## Edition and space

The firmware side is one settings file. The page side is five scripts and a stylesheet, about
21 kB gzipped and eight 4 kB LittleFS blocks in the filesystem image. The PAT MAIL section stays
hidden until `pat.js` has started, so an ESP32 image that leaves PAT out (an add-on's
`spiffs-omit`, see `tools/prepare-spiffs-tree.sh`) shows no dead controls; the page then only
logs the missing files.

## Verification

- `node tools/pat-b2f-test.js`, with the wl2k-go checkout at `wl2k-go/` or `WL2K_DIR`: LZHUF
  bit-exact on wl2k-go's vectors, MD5 and secure login, RFC 2047 words, proposals and checksums,
  messages, the CMS transcripts of `wl2k_test.go`, and two sessions over a pipe that delivers in
  random pieces.
- `node tools/ohf-pat-test.js`: two OHF link engines on the simulated channel, each with
  `ohf-pat-link.js` against a stand-in page. Two messages one way (one with a 1.2 kB attachment),
  one back; stream 5 stays with PAT during the exchange and reaches the page without it; no
  answer and a refused TX end the call with a reason.
- `node tools/ohf-page-smoke.js`: the real OHF page in headless Chrome against a station that
  is modulated audio end to end. PAT MAIL composes, calls NT7S as a P2P client, delivers its
  message, takes NT7S's and closes the link.

- `node tools/ohf-pat-live.js` (live, with the operator's go-ahead): two real radios. On
  2026-12-14 at 7.085 MHz an ESP32 with an IC-705 (OK1HRA) called a native build with an IC-7610
  (OK4DC, answering P2P mail calls). One message each way arrived intact; the exchange from
  CONNECT & EXCHANGE to IDLE took 92 s, the link ran at G4-G5 from OK1HRA and G0-G3 back.

## Open

- **On the air** against Pat on open-hf-2800, and against a Winlink gateway that takes OHF links,
  is untried.
- **Body charset.** Whether the CMS and Winlink Express keep a UTF-8 body intact.
