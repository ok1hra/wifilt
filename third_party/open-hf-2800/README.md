# open-hf-2800 (NT7S) — upstream pin for the OHF page

`data/ohf-*.js` is a JavaScript port of open-hf-2800, made to be
bit-compatible with this exact upstream commit:

    https://github.com/NT7S/open-hf-2800
    (introduced in https://nt7s.substack.com/p/introducing-open-hf-2800-an-open)
    commit c1f4a3df25d26b20d1cae2ab399588998aa36ea7 (v0.5.4-beta.1)

v0.6.0-beta.3 (d9922de405ca2808432cf4409247b60154f776a7) leaves the bursts
and L2 Wire v2 as they were (checked against its C SDK, libohf, burst for
burst); from it come the band plans and OHFD, its new Deep-SNR beacons
(below). Its link engine changes are not ported (see the end).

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
14.085, 18.1062 … — and 40 m wide in R1/UK/R3 on 7.058). Interop is checked against the Rust `ohf-modemd` of v0.5.4-beta.1
(`tools/ohf-interop.js`, `OHF_MODEMD=`, the abort both ways included) and was
against the Python daemon of v0.5.2-beta.3. Not ported: v0.5.3's own-slot
burst checks and disconnect hold of the shared-channel work (#62), and the
Rust-only features (shared-channel MAC, #TALKGROUP relay, bulletins,
coordinated QSY, CW ID), and v0.6's link changes: the wide ACM gears kept on
a bandwidth command (#90), the 30-s QSY fallback, QSY_REQ timing by the
burst's length (#92), STREAM_RESUME(abort) retries held while a frame is in
flight (#93), the OHFD busy-detector guard (#93).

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
`tools/ohf-export-vectors.py`, regenerate the bandplan table with
`python3 -I tools/build-ohf-bandplan.py <checkout>` and re-run `tools/ohf-*-test.js`.

License: MIT, see LICENSE in this directory.
