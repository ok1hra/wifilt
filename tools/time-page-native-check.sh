#!/usr/bin/env bash
# The page TIME end to end: the native build, a fake ICOM radio whose receiver
# hears synthetic time stations on their frequencies, Chrome. Scan, choice,
# decoding, and both clocks: WIFILT's own (the system refuses) and the
# computer's (clock_settime caught by a preloaded library: the clock of the
# machine running this is never touched). About 4 minutes.
# Own network namespace; the dummy interface is there because WIFILT without any
# address restarts its network, and the audio with it, every minute. Pictures stay in --out DIR.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ -x "$ROOT/native/build/wifilt" ]] || { echo "ERROR: build it first: make -C native" >&2; exit 2; }
exec unshare -rn sh -c 'ip link set lo up && ip link add wifilt0 type dummy && ip addr add 10.99.0.1/24 dev wifilt0 && ip link set wifilt0 up && exec node "$0" "$@"' "$ROOT/tools/time-page-native-check.js" "$@"
