#!/usr/bin/env bash
#
# The stand the manual's pictures are taken on: two stations that hear each
# other, a DX cluster and local-trx with its TS-480 simulator, all in a network
# namespace of their own. No radio, no sound card, nothing on the real network.
#
#   station A  http://192.168.1.50   OK1HRA, a fake IC-705 (.60)  <- photographed
#   station B  http://192.168.1.51   OK4DC, a fake IC-7610 (.61)  <- the other end
#   cluster    192.168.1.70:7300     tools/manual-shots/stand/cluster.py
#   local-trx  192.168.1.50:8765     --ts480-sim
# The radios' audio is joined: what one station sends, the other receives.
#
#   tools/manual-stand.sh up DIR        start it, configuration and logs in DIR
#   tools/manual-stand.sh run DIR CMD   run CMD inside (node tools/manual-shots.js ...)
#   tools/manual-stand.sh down DIR
#
# WIFILT=binary   the edition to photograph; build it with NO_ADDONS=1
# DATA=dir        its pages (default: data/ without the .gz)
# VOACAPL=dir     with usr/bin/voacapl of an unpacked Debian package, when it is not installed
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ACT="${1:?up, run or down}"; DIR="$(mkdir -p "${2:?directory}" && cd "$2" && pwd)"; shift 2
in_ns() { nsenter -t "$(cat "$DIR/ns.pid")" -U -n --preserve-credentials "$@"; }
bg() { local n=$1; shift; in_ns setsid "$@" > "$DIR/$n.log" 2>&1 < /dev/null & echo $! > "$DIR/$n.pid"; }

case "$ACT" in
run) cd "$ROOT"; export MANUAL_LEVEL="$DIR/level"; in_ns "$@"; exit ;;
down)
  # everything in the stand's network namespace, its own processes only
  [[ -f "$DIR/ns.pid" ]] || exit 0
  ns="$(readlink "/proc/$(cat "$DIR/ns.pid")/ns/net" 2>/dev/null || true)"
  if [[ -n "$ns" && "$ns" != "$(readlink /proc/self/ns/net)" ]]; then
    for p in /proc/[0-9]*; do
      [[ "$(readlink "$p/ns/net" 2>/dev/null)" == "$ns" ]] && kill "${p#/proc/}" 2>/dev/null || true
    done
  fi
  rm -f "$DIR"/*.pid
  exit 0 ;;
up) ;;
*) echo "up, run or down"; exit 2 ;;
esac

WIFILT="${WIFILT:-$ROOT/native/build-public/wifilt}"
[[ -x "$WIFILT" ]] || { echo "no $WIFILT -- make -C native NO_ADDONS=1"; exit 1; }
if [[ -z "${DATA:-}" ]]; then
  DATA="$DIR/data"; rm -rf "$DATA"; mkdir "$DATA"
  find "$ROOT/data" -maxdepth 1 -type f ! -name '*.gz' ! -name '*.br' ! -name '*.min' -exec cp {} "$DATA/" \;
fi
setsid unshare -rn sleep infinity < /dev/null > /dev/null 2>&1 & echo $! > "$DIR/ns.pid"
sleep 0.5
in_ns sh -c 'ip link set lo up; ip link add lan0 type dummy; ip link set lan0 up
  for n in 50 51 60 61 70; do ip addr add 192.168.1.$n/24 dev lan0; done'

station() {   # name, radio ip, CI-V address, model, callsign, locator
  local c="$DIR/cfg-$1"; mkdir -p "$c"
  [[ -f "$c/radio-config.json" ]] || python3 "$ROOT/tools/manual-shots/stand/config.py" "$c" "${@:2}"
}
station A 192.168.1.60 A4 IC-705 OK1HRA JO70FD
station B 192.168.1.61 98 IC-7610 OK4DC JN99AA
mkdir -p "$DIR/cfg-ltx"
cat > "$DIR/cfg-ltx/config.json" <<'J'
{"audio":{"inputDevice":"","outputDevice":""},"cat":{"backend":"hamlib","baud":9600,"port":"","rigModel":1},
 "enabled":true,"identity":{"civAddress":"A6","radioName":"LOCAL-TRX"},
 "keying":{"keyLine":"none","pttLine":"none","port":""},"listenIp":"192.168.1.70"}
J
echo 0.5 > "$DIR/level"   # how strong A and B hear each other; the specs set it (MANUAL_LEVEL)
FAKE="$ROOT/tools/icom-lan-fake-radio.py"
bg cluster python3 "$ROOT/tools/manual-shots/stand/cluster.py" 192.168.1.70 7300
bg radio-a python3 "$FAKE" --ip 192.168.1.60 --freq 14078000 --mode 0x01 --data 1 --civ 0xA4 --name IC-705 \
  --tx-udp 7002 --rx-udp 7001 --rx-noise 500 --rx-level-file "$DIR/level" --antenna 14130000:90000
bg radio-b python3 "$FAKE" --ip 192.168.1.61 --freq 14078000 --mode 0x01 --data 1 --civ 0x98 --name IC-7610 \
  --tx-udp 7001 --rx-udp 7002 --rx-noise 500 --rx-level-file "$DIR/level" --antenna 14130000:90000
[[ -x "$ROOT/local-trx/build/local-trx" ]] && bg ltx "$ROOT/local-trx/build/local-trx" --config-dir "$DIR/cfg-ltx" \
  --web-port 8765 --web-root "$ROOT/local-trx/webui" --ts480-sim
VOA=(); [[ -n "${VOACAPL:-}" ]] && VOA=(env "PATH=$VOACAPL/usr/bin:$PATH" "WIFILT_VOACAP_ITSHFBC=$VOACAPL/usr/share/voacapl/itshfbc")
bg a "${VOA[@]}" "$WIFILT" --bind-ip 192.168.1.50 --port 80 --dxc-port 82 --audio-port 83 --lan-port-base 50310 --config-dir "$DIR/cfg-A" --data-dir "$DATA"
bg b "$WIFILT" --bind-ip 192.168.1.51 --port 80 --dxc-port 82 --audio-port 83 --lan-port-base 50320 --config-dir "$DIR/cfg-B" --data-dir "$DATA"
for n in 50:A 51:B; do
  for _ in $(seq 40); do
    s="$(in_ns curl -s -m 2 "http://192.168.1.${n%:*}/state" || true)"
    [[ "$s" == *'"connected":true'* ]] && break; sleep 0.5
  done
  [[ "$s" == *'"connected":true'* ]] && in_ns curl -s -o /dev/null -X POST -H 'Content-Type: application/json' -d '{"type":"civ.raw","data":"140A0026"}' \
    "http://192.168.1.${n%:*}/cmd?radio=lan" && echo "station ${n#*:} up, 10 %" || { echo "station ${n#*:} has no radio"; tail -5 "$DIR/${n#*:}.log" 2>/dev/null; }
done
