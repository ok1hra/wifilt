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

Checked against v0.6.1 (7e567c0e1c55ae9a168a503ac97b700602915afc), the
latest: its public Open Specification (OHF-001..004) changes nothing on the
air. `tools/ohf-spec-test.js` runs the port against the specification's
tables and golden vectors (`tools/fixtures/ohf/spec/`, copied verbatim from
upstream `spec/`): L1 to every gear's 48 kHz audio within 1e-6, the OHFD
frames and symbols, every L2 frame type byte for byte. v0.6's link changes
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
with the Python daemon of v0.6.1: `tools/ohf-interop.js` 29/29.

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
`native/crates/ohf-phy/src/deep_snr.rs` of d9922de, frame for frame with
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
