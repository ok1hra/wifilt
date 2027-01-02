#!/usr/bin/env bash
#
# End-to-end test of the native build, with no radio and nothing on the air.
#
# Starts the fake ICOM radio, starts the binary pointed at it, and asserts the
# whole chain works: the RS-BA1 handshake, CI-V reaching /state as a frequency,
# a teardown that releases the radio on both channels so an in-place reconnect
# still gets CI-V, and -- when ports below 1024 can be bound -- the AUD1 audio
# WebSocket carrying an intact tone.
#
# This is what makes "CI builds both targets" mean something. CI has no IC-705,
# so without a fake one the entire LAN and audio path would be untested on every
# commit, which is exactly where a one-source port quietly rots.
#
#   tools/native-integration-test.sh
#
# Exit 0 on success. Skips the audio half (and says so) when the binary lacks
# CAP_NET_BIND_SERVICE, because port 83 cannot be bound without it.

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BINARY="$ROOT/native/build/wifilt"
RADIO_IP="127.0.0.2"        # not .1: the client binds local port 50001 itself
HTTP_PORT=8080
WORK="$(mktemp -d)"
FAKE_PID=""
DXC_PID=""
APP_PID=""
FAILURES=0

# SIGTERM, not SIGKILL: the binary handles it and shuts down cleanly, which also
# keeps the shell from printing a "Killed" line over the test result.
cleanup() {
  [[ -n "$APP_PID"  ]] && kill -TERM "$APP_PID"  2>/dev/null
  [[ -n "$FAKE_PID" ]] && kill -TERM "$FAKE_PID" 2>/dev/null
  [[ -n "$DXC_PID"  ]] && kill -TERM "$DXC_PID"  2>/dev/null
  wait "$APP_PID" "$FAKE_PID" "$DXC_PID" 2>/dev/null
  rm -rf "$WORK"
}
trap cleanup EXIT

check() {
  local name="$1" ok="$2"
  if [[ "$ok" == "1" ]]; then
    echo "  ok   $name"
  else
    echo "  FAIL $name"
    FAILURES=$((FAILURES + 1))
  fi
}

echo "== building =="
make -C "$ROOT/native" >/dev/null || { echo "build failed"; exit 1; }

# The capability lives on the inode, so the build above just dropped it. Ports
# 80, 82 and 83 are all privileged and 83 carries the audio. Re-granting is
# attempted silently: it succeeds on CI (passwordless sudo) and is skipped on a
# workstation, where the audio half then reports itself as skipped rather than
# failing for a reason that has nothing to do with the code.
sudo -n setcap cap_net_bind_service,cap_sys_time=+ep "$BINARY" 2>/dev/null || true

# A fresh EEPROM image is all 0xFF, which the sketch reads as "start in AP mode".
# Byte 0 = 0 selects station mode. The DX-cluster fields follow the byte map
# documented at the top of wifilt.ino.
python3 - "$WORK/eeprom.bin" <<'PYEOF'
import struct, sys
image = bytearray(b'\xff' * 360)
image[0] = 0x00                                   # APmode off
host = b"127.0.0.1"
image[137:137 + len(host)] = host                 # 137-200 DXC host
struct.pack_into("<H", image, 201, 7300)          # 201-202 DXC port
call = b"OK1TEST"
image[203:203 + len(call)] = call                 # 203-218 DXC callsign
grid = b"JN79NX"
image[219:219 + len(grid)] = grid                 # 219-224 DXC locator
open(sys.argv[1], "wb").write(bytes(image))
PYEOF

cat > "$WORK/radio-config.json" <<EOF
{"version":1,
 "trx1":{"enabled":true,"connection":"lan","civaddr":"A4","netid":"FF",
         "lanip":"$RADIO_IP","lanuser":"tester","lanpass":"secret","model":""},
 "trx2":{"enabled":false,"connection":"trxnet","civaddr":"00","netid":"FF",
         "lanip":"","lanuser":"","lanpass":"","model":""},
 "trx3":{"enabled":false,"connection":"trxnet","civaddr":"00","netid":"FF",
         "lanip":"","lanuser":"","lanpass":"","model":""}}
EOF

echo "== starting fake radio on $RADIO_IP =="
# 180, not 120: the teardown/reconnect round at the end of this script needs a
# second full session after everything above has already run.
python3 "$ROOT/tools/icom-lan-fake-radio.py" --ip "$RADIO_IP" --seconds 180 \
  > "$WORK/radio.log" 2>&1 &
FAKE_PID=$!

echo "== starting fake DX cluster =="
python3 "$ROOT/tools/dxc-fake-cluster.py" --port 7300 --interval 1 --seconds 120 \
  > "$WORK/cluster.log" 2>&1 &
DXC_PID=$!
sleep 1

# The compressed assets are build output and gitignored, so a fresh clone (CI,
# or anyone's first checkout) has none of them -- and then the server has
# nothing to negotiate with and serves everything raw. Generate them, the same
# way `make dist` does. Where the tools for that are missing the check is
# skipped out loud rather than quietly passing on an untested code path.
GZIP_TESTABLE=1
if [[ ! -f "$ROOT/data/data.js.gz" ]]; then
  echo "== generating web assets (none in this checkout) =="
  if ! "$ROOT/tools/prepare-spiffs-tree.sh" "$ROOT/data" "$WORK/tree" >/dev/null 2>&1; then
    GZIP_TESTABLE=0
    echo "   could not build them -- needs terser and p7zip-full"
  fi
fi

echo "== starting wifilt =="
"$BINARY" --port "$HTTP_PORT" --data-dir "$ROOT/data" --config-dir "$WORK" \
  > "$WORK/app.log" 2>&1 &
APP_PID=$!

echo "== waiting for the radio link =="
FREQ=0
for _ in $(seq 1 30); do
  sleep 1
  FREQ=$(curl -s -m 3 "http://127.0.0.1:$HTTP_PORT/state" 2>/dev/null \
         | sed -n 's/.*"frequency":\([0-9]*\).*/\1/p')
  [[ "${FREQ:-0}" == "7035920" ]] && break
done

echo
echo "== results =="
check "HTTP answers /state"            "$(curl -s -m 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$HTTP_PORT/state" | grep -q 200 && echo 1 || echo 0)"
check "static assets served"           "$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$HTTP_PORT/setup" | grep -q 200 && echo 1 || echo 0)"
if [[ $GZIP_TESTABLE -eq 1 ]]; then
  check "gzip content negotiation"     "$(curl -s -m 5 -I -H 'Accept-Encoding: gzip' "http://127.0.0.1:$HTTP_PORT/data.js" | grep -qi 'content-encoding: gzip' && echo 1 || echo 0)"
else
  echo "  SKIP gzip content negotiation -- no compressed assets in this checkout"
fi
# The binary names the operating system it was compiled for, not just "not the
# ESP32" -- SETUP shows it as the suffix in its title. Derived from uname here so
# the test still proves something when run on a Mac rather than only asserting
# the name this machine happens to produce.
case "$(uname -s)" in
  Linux)  EXPECT_PLATFORM=linux ;;
  Darwin) EXPECT_PLATFORM=macos ;;
  MINGW*|MSYS*|CYGWIN*) EXPECT_PLATFORM=windows ;;
  *)      EXPECT_PLATFORM=native ;;
esac
SETUP_DATA="$(curl -s -m 3 "http://127.0.0.1:$HTTP_PORT/setup-data.json")"
check "platform reported as $EXPECT_PLATFORM" "$(echo "$SETUP_DATA" | grep -q "\"platform\":\"$EXPECT_PLATFORM\"" && echo 1 || echo 0)"
# No radio, so no network to name. An empty segment is what makes SETUP's status
# line start at MAC instead of at an orphaned separator.
check "WiFi status segment empty"      "$(echo "$SETUP_DATA" | grep -q '"apModeText":""' && echo 1 || echo 0)"
check "RS-BA1 handshake completed"     "$(grep -q '^CONNECTED' "$WORK/radio.log" && echo 1 || echo 0)"
check "CI-V frequency reached /state"  "$([[ "${FREQ:-0}" == "7035920" ]] && echo 1 || echo 0)"

# TrxNet peer discovery, both directions: the device announces itself, and a
# hand-built announce has to land in its peer table. The packet layout is the
# one TrxNet::_sendDiscovery writes -- magic, version, type, name, port.
TRXNET_OK=$(python3 - "$HTTP_PORT" <<'PYEOF'
import socket, struct, sys, time, urllib.request
name = b"WIF.42"
packet = bytes([0xAA, 0x01, 0x02, len(name)]) + name + struct.pack(">H", 5683)
sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
sock.sendto(packet, ("127.0.0.1", 5683))
time.sleep(3)
try:
    body = urllib.request.urlopen(
        f"http://127.0.0.1:{sys.argv[1]}/trxnet-peers.json", timeout=5).read().decode()
    print("1" if b"WIF.42".decode() in body else "0")
except Exception:
    print("0")
PYEOF
)
check "TrxNet registers a peer"        "$TRXNET_OK"

# The "Audio WS server started" line is printed unconditionally by the sketch --
# begin() returns void, so it says that whether or not the bind worked. The only
# reliable signal is the failure the shim reports, which is why it reports one.
if ! grep -q "port 83: BIND FAILED" "$WORK/app.log"; then
  echo
  echo "== audio websocket =="
  if python3 "$ROOT/tools/aud1-ws-check.py" --http "http://127.0.0.1:$HTTP_PORT" \
       --seconds 5 --expect-hz 1000; then
    check "AUD1 stream intact" 1
  else
    check "AUD1 stream intact" 0
  fi
else
  echo
  echo "  SKIP audio websocket -- port 83 not bound"
  echo "       run: sudo make -C native setcap   (needed again after every build)"
fi

# The telnet link is opened lazily: DxcLoop() returns while no browser is
# attached, so nothing reaches the cluster until this connects.
if ! grep -q "port 82: BIND FAILED" "$WORK/app.log"; then
  echo
  echo "== dx cluster relay =="
  if python3 "$ROOT/tools/dxc-ws-check.py" --seconds 10; then
    check "DXC relay carries spots" 1
  else
    check "DXC relay carries spots" 0
  fi
  check "firmware logged in to the cluster" \
        "$(grep -q '^login' "$WORK/cluster.log" && echo 1 || echo 0)"
else
  echo
  echo "  SKIP dx cluster relay -- port 82 not bound (same setcap)"
fi

# ---- teardown: the session must be given back on BOTH channels ---------------
#
# The radio keys its CI-V conversation to our fixed local port 50002, and a
# logout sent only on the control channel parks that conversation instead of
# ending it: the radio stops pinging, nothing expires it, and every later session
# from the same port is answered on the control channel while no CI-V data ever
# arrives. That cost an operator a working link for an evening (Changelog,
# FW 20260912) and it had already been diagnosed and half-fixed once before, in
# 2521448 -- which is why it is asserted here rather than trusted to a comment.
#
# POST /lan/reconnect is the real operator path: lanClientLoop() calls stop() and
# then begin() on the same local ports, exactly as SETUP's radio scan, "Test &
# identify radio" and a radio-config save do.
echo
echo "== teardown and in-place reconnect =="
CIV_BYE_BEFORE=$(grep -c '^\[civ\] <- Disconnect' "$WORK/radio.log")
curl -s -m 3 -o /dev/null -X POST "http://127.0.0.1:$HTTP_PORT/lan/reconnect"
sleep 3
CIV_BYE_AFTER=$(grep -c '^\[civ\] <- Disconnect' "$WORK/radio.log")
check "teardown says goodbye on the CI-V channel" \
      "$([[ $CIV_BYE_AFTER -gt $CIV_BYE_BEFORE ]] && echo 1 || echo 0)"
check "teardown says goodbye on the control channel" \
      "$(grep -q '^\[ctl\] <- Disconnect' "$WORK/radio.log" && echo 1 || echo 0)"

FREQ2=0
for _ in $(seq 1 30); do
  sleep 1
  FREQ2=$(curl -s -m 3 "http://127.0.0.1:$HTTP_PORT/state" 2>/dev/null \
          | sed -n 's/.*"frequency":\([0-9]*\).*/\1/p')
  [[ "${FREQ2:-0}" == "7035920" ]] && break
done
check "CI-V comes back on the same local ports" \
      "$([[ "${FREQ2:-0}" == "7035920" ]] && echo 1 || echo 0)"
# begin() zeroes civPort while leaving the civ progress flags set from the
# previous session, and the ESP32 core's beginPacket() on port 0 returns before
# allocating the buffer that write() then dereferences. The native UDP shim is
# immune, so this only proves the sequence is survived -- the guard itself is
# `civGotHere && civPort` plus the flag reset in stop().
check "binary survived the teardown" \
      "$(kill -0 "$APP_PID" 2>/dev/null && echo 1 || echo 0)"

# WIFILT_ACCESS_TOKEN (native/net/access_token.h): how the Android app keeps the
# other apps of the phone away from the transmitter. All three listeners.
echo
echo "== access token =="
mkdir -p "$WORK/token"
WIFILT_ACCESS_TOKEN=s3cret "$BINARY" --port 18480 --dxc-port 18482 --audio-port 18483 --lan-port-base 52001 \
  --bind-ip 127.0.0.1 --data-dir "$ROOT/data" --config-dir "$WORK/token" >"$WORK/token.log" 2>&1 &
TOKEN_PID=$!
code() {   # code <port> <path> [cookie]: the HTTP status, with a WebSocket handshake off the HTTP port
  local ws=(); [[ $1 != 18480 ]] && ws=(-H "Upgrade: websocket" -H "Connection: Upgrade" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" -H "Sec-WebSocket-Version: 13")
  curl -s -m 2 --http1.1 -o /dev/null -w '%{http_code}' "${ws[@]}" ${3:+-H "Cookie: $3"} "http://127.0.0.1:$1$2"
}
for _ in $(seq 1 40); do [[ $(code 18480 /state) != 000 ]] && break; sleep 0.25; done
GOOD="a=b; wifilt_token=s3cret"
for where in "18480 /state 200" "18480 /setup 200" "18482 /dxcws 101" "18483 /audiows/probe 101"; do
  read -r port path fine <<<"$where"
  got="$(code $port $path) $(code $port $path wifilt_token=s3creT) $(code $port $path "xwifilt_token=s3cret") $(code $port $path "$GOOD")"
  check "$path: none, wrong, misnamed, right token -- $got" "$([[ $got == "403 403 403 $fine" ]] && echo 1 || echo 0)"
done
kill -TERM "$TOKEN_PID"; wait "$TOKEN_PID" 2>/dev/null

echo
if [[ $FAILURES -eq 0 ]]; then
  echo "NATIVE INTEGRATION PASS"
  exit 0
fi
echo "NATIVE INTEGRATION FAIL ($FAILURES)"
echo "--- app log ---";   tail -25 "$WORK/app.log"
echo "--- radio log ---"; tail -25 "$WORK/radio.log"
exit 1
