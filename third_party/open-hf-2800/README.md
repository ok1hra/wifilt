# open-hf-2800 (NT7S) — upstream pin for the OHF page

`data/ohf-*.js` is a JavaScript port of open-hf-2800, made to be
bit-compatible with this exact upstream commit:

    https://github.com/NT7S/open-hf-2800
    (introduced in https://nt7s.substack.com/p/introducing-open-hf-2800-an-open)
    commit c1f4a3df25d26b20d1cae2ab399588998aa36ea7 (v0.5.4-beta.1)

v0.6.0-beta.3 (d9922de405ca2808432cf4409247b60154f776a7) leaves the bursts
and L2 Wire v2 as they were (checked against its C SDK, libohf, burst for
burst); from it come the band plans and OHFD, its new Deep-SNR beacons
(below).

The receiver follows v0.6.1-beta.3 (50a75f4d113e393e40cf5f72cabbd670d8cf8165,
`native/crates/ohf-phy/src/{modem,equalizer,hum,framing,tables}.rs` and
`ohf-rig/src/detector.rs`, Rust as the reference): the five OHF500 Phase B
split-geometry gears N0 (QPSK 1/3, 32/16), N1H (QPSK 3/4, 48/16), N2H
(16-APSK 2/3, 40/16), N4 (32-APSK 2/3, 48/16) and N5 (64-APSK 5/6, 48/16) in
the header's gear field 11..15, the 12-byte Compact Narrow Short-SACK (fast
QPSK 8 blocks / robust pi/2-BPSK 12 blocks, decoded in `HarqRx` after a
failed header or from a capture too short for one, and closed early by the
streaming detector so a burst right after it is not swallowed), the
equalizer fixes (coherence as Re()^+ after CFO removal, the TV-MMSE boxcar
gate at 0.996, the narrow debias and TV path up to 48 data symbols, the
header Chase TTL 45 s) and the wide 25-tap preamble CIR fallback (PRE25, for
a sharp ~2.4 kHz SSB filter), the CW notches' transfer function applied to
the preamble it reads. Where upstream's Python bench (`BenchModem`) differs
from the Rust modem (the split payload tracked from the header's start, no
refinement), the Rust modem and `phy_bridge.py` are followed.

From v0.7.1-beta.2 (fe174cd9a12f5e241c39877482543a87e2d057dd) come the wide
gear G1H (QPSK 1/3 between G1 and G2; the header's 8 without the narrow flag,
index 16), the CONNECT flags `WIDE_G1H` 0x01 and `FAST_TURN` 0x40 and a compact
SACK's G1H, read, and OHFD's receiver: the schemas 1, 2, 5, 6 and 7 as v0.7.0
redefined them (a frame does not say which version it is), the blanking by
2-s blocks, the soft bits capped, the SNR over the quiet bins. Of v0.7.0 not
ported: the reworked burst equaliser and turbo decoder (measured by
IonoSpotter on fading and noise bursts against libohf 0.7.1: 1 % more headers,
7 % more payloads there).
One step of `ohf-deep.js` is ours: `blankWide` takes strong wide bursts (an OHF
burst on the same dial) out before the blanking, which upstream leaves in and
loses a weak frame with.

The link follows the same v0.7.1-beta.2 (`modem/open_hf_l2/{link_engine,acm,
rig_io,qso_cli}.py`):

- the ACM whole: the ladder with G1H when both ends set `WIDE_G1H`, the table for
  a steady path, longer bursts on it, the CONN_ACK's report used at once.
  `tools/ohf-acm-vectors.py` writes test vectors out of upstream's own `acm.py`
  (`tools/ohf-link-v07-test.js`);
- #133: `sendStreamTransfer` queues a transfer behind the one going on, each told
  when it is acknowledged (`streamTxDone`); an abort takes the queue too;
- #134: a session's width is settled by unambiguous frames only, and a peer still
  sending wide gets the CONN_ACK again;
- directed datagrams with an ACK repeat (`maxRetries`, RV3) and end in one
  `dgramAck`, `ok: false` when none came;
- inside a session only an OHF burst in the session's own band holds it, not
  noise over the BUSY threshold; what is about to be sent is checked again right
  before keying;
- DISCONNECT waits for up to 2048 queued bytes, 2 to 15 s;
- a burst decoded already but heard again too weak is ACKed again, a partly
  decoded one is kept from half of its subframes up;
- #135: report and park / summit out of a plain-text Rapid QSO answer
  (`data/ohf-qso.js`); #140: a closed squelch is neither learned as the noise
  floor nor read as BUSY (`data/ohf-demod.js`).

`FAST_TURN` is implemented (`supportsFastTurn` of the backend) but the page does
not claim it: over a LAN radio the turn-around has yet to be measured. Deviations of the link: the CONNECT retry adds the backend's latency
(`connectRetryExtraSec`, more with each try; over ICOM LAN upstream's 2.0 s could key over the
CONN_ACK), the ACK wait on 500 Hz is 1.5 s longer (`ackExtraSec`, measured on
the air), a DISCONNECT past its time still waits out an ACK already due, the yield after
a SACK is 3.3 s and holds for any file burst without FIN, DATA gives way to a
channel busy by its energy for 10 s (500 Hz: 22 s; without it, two-way traffic
failed 2 times of 3 on the air), and while
500 Hz is only assumed (below) our SACK neither carries the
narrow flag nor recommends a gear that exists only there.

Up to v0.6.1-beta.4 the transmitter and the link had taken over
(81e3dcf2e1aeaa5a94e035cf4cfb29cee7291873, `modem/open_hf_l2/{link_engine,acm,
tx_check,l2_frames}.py` and their Rust counterparts; bursts, tables and band
plans are the same as in beta.3):

- #110: DATA / DATA_BURST of our session while CONNECTING means the CONN_ACK
  was lost: CONNECTED, and a late CONN_ACK still fills in the peer's
  capabilities and gear; the RX turnaround guard is 0.68 s.
- #116, OHF500 Phase A: narrow bursts of up to 6 subframes (about 20 s), the
  faster narrow ACM, SACKs on N2/N3 with headroom, a late SACK after the burst
  was re-packed for another gear.
- #119, OHF500 Phase B: `FLAG_NARROW_V2` (0x20) on CONNECT / CONN_ACK; when both
  ends have it, the ladder G0 N0 N1 N1H N2H N4 N5 and Compact Short-SACKs,
  stepping down fast QPSK, robust BPSK, full SACK at G0; the CONN_ACK steps down
  when the CONNECT repeats. Without it the older ladder G0 N1 N2 N3, full SACKs.
- #123: session frames carry the dialled MYCALL alias in the burst header, the
  peer's header call is learned for HARQ NACKs, the ACM starts each session anew.
- #124: the transmitter check judges distortion from strong reports only.

Two deliberate differences: "Highest gear" (a wide gear) does not cap the 500 Hz
ladder, where upstream maps G2 to N1 and G5 to N4; and in #110 the session's
width comes from the burst that was heard, not from L2 flag 0x80, which on DATA
is the TX epoch (upstream takes a wide DATA of epoch 1 for a 500 Hz session).
G0 and N1 exist on both widths, so there 500 Hz is only assumed until a frame
of the peer settles it (another gear, a late CONN_ACK, a Short-SACK, or a SACK
whose rec_gear is not N1; on the wire the SACK's narrow flag follows rec_gear).
Not ported: ML ACM, ML BUSY, the band advisor, telemetry.

`tools/ohf-interop-narrow.js` runs a 500 Hz link against the real daemon (Rust or
Python; the latter last run with v0.7.1-beta.2) as audio: files both ways on N1..N5 with
Short-SACKs, with noise (`OHF_SNR=8`), and as a station without
`FLAG_NARROW_V2` (`OHF_LEGACY=1`).

Its public Open Specification (OHF-001..004) is checked by
`tools/ohf-spec-test.js` against the specification's tables and golden
vectors of v0.7.1-beta.2 (`tools/fixtures/ohf/spec/`, copied verbatim from
upstream `spec/`): L1 to every gear's 48 kHz audio within 1e-6 (17 gears),
the OHFD frames and symbols, every L2 frame type byte for byte.
`tools/fixtures/ohf/golden_l1_l2_v2.json` is upstream's
`native/test_vectors` file of the same commit (N0..N5 and G1H bursts and the two
Short-SACKs, checked by `tools/ohf-core-test.js`). v0.6's link changes
that reach a station without coordinated QSY are ported (`data/ohf-link.js`):
a width command (a client's BW500 / BW2750) keeps the ACM when nothing
changes and going wide builds it from the configured gears (#90),
STREAM_RESUME(abort) re-sends wait while a frame is in flight (#93), and in
500 Hz mode BUSY leaves the OHFD sub-band 2480-2720 Hz out unless a slot
reaches into it (#93, `data/ohf-demod.js` BusyDetector.setExcludeBand). Also
from v0.6.0-beta.4: a peer's file name cut to a bare name the way upstream
does it, Windows paths and drive prefixes included (#100,
`data/ohf-files.js`), and a calling-frequency preset sets 500 Hz before the
QSY but 2.8 kHz only after the radio took it (#97, `data/ohf.js`). Interop
with the Python daemon of v0.7.1-beta.2: `tools/ohf-interop.js` 29/29.

The L1 test vectors still come from the first pin (5ae4fb7): the Python PHY in
`sim/` has not changed since. The L2 behaviour, ACM and receiver robustness
follow v0.5.2-beta.3 (915d574), with three things of v0.5.3 / v0.5.4-beta.1:
the narrow receiver's debiased channel estimate and SNR (57656a8,
`data/ohf-demod.js`), the file transfer abort (STREAM_RESUME `{abort, side,
epoch}`, the CONNECT / CONN_ACK capability bit, re-sent until SACKed —
`data/ohf-link.js`, `data/ohf-files.js`, STOP / STOP RECEIVING on the page) and
`data/ohf-bandplan.js` (generated from `profiles/*.toml` by
`tools/build-ohf-bandplan.py`; since v0.6.0-beta.3, revisions 2026-12-19.2,
the 500 Hz + OHFD calling frequencies apart from the wide ones — 10.145,
14.085, 18.1062 … — and 40 m wide in R1/UK/R3 on 7.058; unchanged in v0.6.1).
Interop is checked against the Rust `ohf-modemd` of v0.5.4-beta.1
(`tools/ohf-interop.js`, `OHF_MODEMD=`, the abort both ways included) and
against the Python daemon of v0.6.1. Not ported: v0.5.3's own-slot burst
checks and disconnect hold of the shared-channel work (#62), and the
Rust-only features (shared-channel MAC, #TALKGROUP relay, bulletins,
coordinated QSY with v0.6's changes to it — the 30-s fallback, QSY_REQ timing
by the burst's length (#92), TX held during a CAT QSY (#97) —, CW ID,
the OHFD transmitter and iGate, per-band TX gain (CAL PLAN does that here),
the upstream rail-clipping probe (#92), the audio stall watchdog (#97)). A
peer's QSY_REQ is an unknown frame here: it goes unanswered and the peer
stays on frequency after its fallback. BUSY ignores muted blocks already
(digital silence below -100 dB is not learned, #92's crest guard).

`data/ohf-deep.js` is OHFD's receive path (OHFD30 / OHFD60 / OHFD120,
`native/crates/ohf-phy/src/deep_snr.rs` of fe174cd, frame for frame with
IonoSpotter's C port of it); `data/ohf-modem.js` runs it beside the bursts
with `deep: true`. No page here uses it yet, and it does not go on the box
(`tools/prepare-spiffs-tree.sh`); no OHFD transmitter.

Ported: L1 tables, QC-LDPC + IR-HARQ, constellations, burst header and beacon
framing, sync and FDE receiver, multi-slot burst detector and busy detector,
L2 Wire v2 frames, link engine, ACM, station ID tracking, TX quality check,
file transfer stream. Not ported: the Rust GUI, rig I/O, packaging, simulators.

When moving to a newer upstream commit, re-export the test vectors with
`tools/ohf-export-vectors.py`, copy `spec/{tables,vectors}/*.json` to
`tools/fixtures/ohf/spec/`, regenerate the bandplan table with
`python3 -I tools/build-ohf-bandplan.py <checkout>` and re-run `tools/ohf-*-test.js`.

License: MIT, see LICENSE in this directory.
