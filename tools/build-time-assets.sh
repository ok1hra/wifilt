#!/usr/bin/env bash
set -euo pipefail
# data/time-dsp.wasm: IonoSpotter's time signal decoder (page TIME) from
# third_party/ionospotter-time. Needs emcc; the result is committed.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${ROOT_DIR}/third_party/ionospotter-time"
emcc -O2 -std=gnu11 -Wall -I"$SRC" "$SRC/timesig_dec.c" "$SRC/time_wasm.c" \
  -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=4MB -sSTACK_SIZE=256KB --no-entry \
  -sEXPORTED_FUNCTIONS=_ts_in,_ts_in_max,_ts_new,_ts_free,_ts_push,_ts_set_clock,_ts_report \
  -o "${ROOT_DIR}/data/time-dsp.wasm"
ls -l "${ROOT_DIR}/data/time-dsp.wasm"
