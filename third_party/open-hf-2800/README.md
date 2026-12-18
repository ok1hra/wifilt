# open-hf-2800 (NT7S) — upstream pin for the OHF page

`data/ohf-*.js` is a JavaScript port of open-hf-2800, made to be
bit-compatible with this exact upstream commit:

    https://github.com/NT7S/open-hf-2800
    (introduced in https://nt7s.substack.com/p/introducing-open-hf-2800-an-open)
    commit c1f4a3df25d26b20d1cae2ab399588998aa36ea7 (v0.5.4-beta.1)

The L1 test vectors still come from the first pin (5ae4fb7): the Python PHY in
`sim/` has not changed since. The L2 behaviour, ACM and receiver robustness
follow v0.5.2-beta.3 (915d574), with three things of v0.5.3 / v0.5.4-beta.1:
the narrow receiver's debiased channel estimate and SNR (57656a8,
`data/ohf-demod.js`), the file transfer abort (STREAM_RESUME `{abort, side,
epoch}`, the CONNECT / CONN_ACK capability bit, re-sent until SACKed —
`data/ohf-link.js`, `data/ohf-files.js`, STOP / STOP RECEIVING on the page) and
`data/ohf-bandplan.js` (generated from `profiles/*.toml` by
`tools/build-ohf-bandplan.py`, revisions 2026-12-15: 20 m wide calls on
14.145). Interop is checked against the Rust `ohf-modemd` of v0.5.4-beta.1
(`tools/ohf-interop.js`, `OHF_MODEMD=`, the abort both ways included) and was
against the Python daemon of v0.5.2-beta.3. Not ported: v0.5.3's own-slot
burst checks and disconnect hold of the shared-channel work (#62), and the
Rust-only features (shared-channel MAC, #TALKGROUP relay, bulletins,
coordinated QSY, CW ID).

Ported: L1 tables, QC-LDPC + IR-HARQ, constellations, burst header and beacon
framing, sync and FDE receiver, multi-slot burst detector and busy detector,
L2 Wire v2 frames, link engine, ACM, station ID tracking, TX quality check,
file transfer stream. Not ported: the Rust GUI, rig I/O, packaging, simulators.

When moving to a newer upstream commit, re-export the test vectors with
`tools/ohf-export-vectors.py`, regenerate the bandplan table with
`python3 -I tools/build-ohf-bandplan.py <checkout>` and re-run `tools/ohf-*-test.js`.

License: MIT, see LICENSE in this directory.
