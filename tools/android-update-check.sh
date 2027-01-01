#!/usr/bin/env bash
#
# The Android app updating itself (android/.../Updater.kt) in an emulator, from
# a local copy of the download page, with the fake radio connected.
#
#   tools/android-update-check.sh APKS [serial]
#
# APKS holds debug builds made with -PupdateUrl=http://10.0.2.2:8099/ :
#   old.apk        any older version
#   20270101.apk   -PtestRev=20270101, the update
#   foreign.apk    -PtestRev=20270102, signed again with another key
# ONLY an emulator: it wipes the debug app's data.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APKS="$(realpath "${1:?directory with the APKs}")" SERIAL="${2:-emulator-5554}"
[[ "$SERIAL" == emulator-* ]] || { echo "emulators only, this wipes the app's data"; exit 1; }
export ANDROID_SERIAL="$SERIAL" PATH="$HOME/Android/Sdk/platform-tools:$PATH"
APP=com.remoteqth.wifilt.debug
WORK="${WORK:-$(mktemp -d)}"; mkdir -p "$WORK/site"
PIDS=()
cleanup() { adb shell am force-stop $APP; adb forward --remove-all; kill "${PIDS[@]}" 2>/dev/null; wait 2>/dev/null; }
trap cleanup EXIT

python3 - "$WORK" <<'P'
import json, sys
image = bytearray(b'\xff' * 360); image[0] = 0
open(sys.argv[1] + "/eeprom.bin", "wb").write(bytes(image))
off = {"enabled": False, "connection": "trxnet", "civaddr": "00", "netid": "FF",
       "lanip": "", "lanuser": "", "lanpass": "", "model": ""}
on = dict(off, enabled=True, connection="lan", civaddr="A4", lanip="10.0.2.2", lanuser="tester", lanpass="secret")
json.dump({"version": 1, "trx1": on, "trx2": off, "trx3": off}, open(sys.argv[1] + "/radio-config.json", "w"))
P
adb uninstall $APP >/dev/null 2>&1
adb install -t "$APKS/old.apk" | tail -1
[[ "$(adb shell getprop ro.build.version.sdk)" -ge 33 ]] && adb shell pm grant $APP android.permission.POST_NOTIFICATIONS
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard
adb shell settings put global hide_error_dialogs 1    # "System UI isn't responding" over everything
for f in eeprom.bin radio-config.json; do
  adb push -q "$WORK/$f" "/data/local/tmp/$f" >/dev/null
  adb shell "run-as $APP sh -c 'mkdir -p files/config && cp /data/local/tmp/$f files/config/$f'"
done
python3 "$ROOT/tools/icom-lan-fake-radio.py" --ip 127.0.0.1 --mode 0x01 --antenna 7035920:200000 --seconds 500 > "$WORK/radio.log" 2>&1 & PIDS+=($!)
adb logcat -c
adb logcat -v time -s wifilt AndroidRuntime:E > "$WORK/app.log" 2>&1 & PIDS+=($!)
FAKE_PID="${PIDS[0]}" node --experimental-websocket --no-warnings "$ROOT/tools/android-update-check.js" "$APP" "$WORK" "$APKS"
STATUS=$?
echo "logs: $WORK"
exit $STATUS
