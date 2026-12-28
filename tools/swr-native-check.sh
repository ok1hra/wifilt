#!/usr/bin/env bash
#
# SWR over a band, end to end: the native build, a fake IC-705 with an antenna
# (tools/icom-lan-fake-radio.py --antenna) and the palette in a real browser
# (tools/swr-live.js). Nothing goes on the air.
#
#   tools/swr-native-check.sh [screenshot-dir]
#
# Needs no sudo: it re-runs itself in a fresh user+network namespace.
set -uo pipefail
if [[ $(id -u) -ne 0 ]]; then exec unshare -rn "$0" "$@"; fi
ip link set lo up
ip link add wifilt0 type dummy && ip addr add 10.99.0.1/24 dev wifilt0 && ip link set wifilt0 up

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BINARY="$ROOT/native/build/wifilt"
WORK="$(mktemp -d)"; FAKE_PID="" APP_PID=""
cleanup() {
  [[ -n "$APP_PID"  ]] && kill -TERM "$APP_PID"  2>/dev/null
  [[ -n "$FAKE_PID" ]] && kill -TERM "$FAKE_PID" 2>/dev/null
  wait "$APP_PID" "$FAKE_PID" 2>/dev/null
  rm -rf "$WORK"
}
trap cleanup EXIT
[[ -x "$BINARY" ]] || { echo "no native build -- make -C native first"; exit 1; }

# the pages as they are in data/, not the .gz of the last release
mkdir "$WORK/data" "$WORK/cfg"
find "$ROOT/data" -maxdepth 1 -type f ! -name '*.gz' ! -name '*.br' ! -name '*.min' -exec cp {} "$WORK/data/" \;
python3 -c "
import sys
image = bytearray(b'\xff' * 489); image[0] = 0; image[400] = 0
open(sys.argv[1], 'wb').write(image)" "$WORK/cfg/eeprom.bin"
cat > "$WORK/cfg/radio-config.json" <<JSON
{"version":1,
 "trx1":{"enabled":true,"connection":"lan","civaddr":"A4","netid":"FF","lanip":"127.0.0.2","lanuser":"tester","lanpass":"secret","model":"","localtrx":false},
 "trx2":{"enabled":false,"connection":"trxnet","civaddr":"00","netid":"FF","lanip":"","lanuser":"","lanpass":"","model":""},
 "trx3":{"enabled":false,"connection":"trxnet","civaddr":"00","netid":"FF","lanip":"","lanuser":"","lanpass":"","model":""}}
JSON
python3 "$ROOT/tools/icom-lan-fake-radio.py" --freq 14074000 --mode 0x01 --data 1 --antenna 14150000:90000 \
  --seconds 300 > "$WORK/radio.log" 2>&1 & FAKE_PID=$!
sleep 1
"$BINARY" --port 8080 --data-dir "$WORK/data" --config-dir "$WORK/cfg" > "$WORK/app.log" 2>&1 & APP_PID=$!
node --experimental-websocket "$ROOT/tools/swr-live.js" http://127.0.0.1:8080 "$WORK/radio.log" "$WORK/chrome" "${1:-}"
STATUS=$?
if [[ $STATUS -ne 0 ]]; then echo "--- app.log"; tail -15 "$WORK/app.log"; echo "--- radio.log"; tail -25 "$WORK/radio.log"; fi
exit $STATUS
