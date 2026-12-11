# open-hf-2800 (NT7S) — upstream pin for the OHF page

`data/ohf-*.js` is a JavaScript port of open-hf-2800, made to be
bit-compatible with this exact upstream commit:

    https://github.com/NT7S/open-hf-2800
    (introduced in https://nt7s.substack.com/p/introducing-open-hf-2800-an-open)
    commit 5ae4fb74898c8bf1ef182fb4c71feef60c900533

Ported: L1 tables, QC-LDPC + IR-HARQ, constellations, burst header and beacon
framing, sync and FDE receiver, multi-slot burst detector and busy detector,
L2 Wire v2 frames, link engine, ACM, station ID tracking, TX quality check,
file transfer stream. Not ported: the Rust GUI, rig I/O, packaging, simulators.

When moving to a newer upstream commit, re-export the test vectors with
`tools/ohf-export-vectors.py` and re-run `tools/ohf-*-test.js`.

License: MIT, see LICENSE in this directory.
