# IonoSpotter's time signal decoder

`timesig_dec.c/.h` and `timesig_synth.c/.h` are unchanged copies from
<https://github.com/ok1hra/ionospotter> (`src/headless/`), commit
`8994ecb9522345d3b39265510518fc312e23082e`, GPL-3.0-or-later.

| File | |
|---|---|
| `glib.h` | the little of GLib they use, so that they build without it |
| `time_wasm.c` | what `data/time-dsp.js` calls; `tools/build-time-assets.sh` makes `data/time-dsp.wasm` |
| `timesig_synth.*` | synthetic signals, for the tests only (`tools/time-signal-gen.c`) |

To update: copy the four files, run `tools/build-time-assets.sh`, then `node tools/time-decoder-smoke.js`.
