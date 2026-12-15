# open-hf-2800 (NT7S) — upstream pin for the OHF page

`data/ohf-*.js` is a JavaScript port of open-hf-2800, made to be
bit-compatible with this exact upstream commit:

    https://github.com/NT7S/open-hf-2800
    (introduced in https://nt7s.substack.com/p/introducing-open-hf-2800-an-open)
    commit 915d5743621726341113b814d5b69e89ad726d41 (v0.5.2-beta.3)

The L1 test vectors still come from the first pin (5ae4fb7): the Python PHY in
`sim/` has not changed since. The L2 behaviour, ACM, receiver robustness and
`data/ohf-bandplan.js` (generated from `profiles/*.toml` by
`tools/build-ohf-bandplan.py`) follow v0.5.2-beta.3; interop is checked against
both the Python daemon and the Rust `ohf-modemd` (`tools/ohf-interop.js`,
`OHF_MODEMD=`). Rust-only features (shared-channel MAC, #TALKGROUP relay,
bulletins, coordinated QSY, CW ID) are not ported.

Ported: L1 tables, QC-LDPC + IR-HARQ, constellations, burst header and beacon
framing, sync and FDE receiver, multi-slot burst detector and busy detector,
L2 Wire v2 frames, link engine, ACM, station ID tracking, TX quality check,
file transfer stream. Not ported: the Rust GUI, rig I/O, packaging, simulators.

When moving to a newer upstream commit, re-export the test vectors with
`tools/ohf-export-vectors.py`, regenerate the bandplan table with
`python3 -I tools/build-ohf-bandplan.py <checkout>` and re-run `tools/ohf-*-test.js`.

License: MIT, see LICENSE in this directory.
