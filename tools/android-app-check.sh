#!/usr/bin/env bash
#
# The Android app (android/) in an emulator against the fake radio: the server
# starts, reaches the radio, survives its own restart, transmits from a covered
# tab, in the background and with the screen off, and lets the radio go when the
# app dies. Nothing goes on the air. The page half is android-app-check.js.
#
#   android/gradlew -p android assembleDebug -Pabis=arm64-v8a,x86_64
#   tools/android-app-check.sh [serial]          default emulator-5554
#   PART=pages tools/android-app-check.sh     files, log backup, Back, crashes
#
# ONLY an emulator: it wipes the debug app's data.

set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERIAL="${1:-emulator-5554}"
[[ "$SERIAL" == emulator-* ]] || { echo "emulators only, this wipes the app's data"; exit 1; }
export ANDROID_SERIAL="$SERIAL" PATH="$HOME/Android/Sdk/platform-tools:$PATH"
APP=com.remoteqth.wifilt.debug
APK="$ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
WORK="${WORK:-$(mktemp -d)}"; mkdir -p "$WORK"
FAKE_PID="" LOG_PID=""
cleanup() {
  adb shell am force-stop $APP; adb forward --remove-all
  [[ -n "$FAKE_PID" ]] && kill "$FAKE_PID" 2>/dev/null
  [[ -n "$LOG_PID" ]] && kill "$LOG_PID" 2>/dev/null
  wait 2>/dev/null
}
trap cleanup EXIT

python3 - "$WORK" <<'P'
import json, sys
image = bytearray(b'\xff' * 360); image[0] = 0
open(sys.argv[1] + "/eeprom.bin", "wb").write(bytes(image))
off = {"enabled": False, "connection": "trxnet", "civaddr": "00", "netid": "FF",
       "lanip": "", "lanuser": "", "lanpass": "", "model": ""}
# 10.0.2.2 is this computer as the emulator sees it
on = dict(off, enabled=True, connection="lan", civaddr="A4", lanip="10.0.2.2",
          lanuser="tester", lanpass="secret")
json.dump({"version": 1, "trx1": on, "trx2": off, "trx3": off}, open(sys.argv[1] + "/radio-config.json", "w"))
P

adb uninstall $APP >/dev/null 2>&1      # a test version left there may be newer
adb install -t "$APK" | tail -1 | grep Success || { echo "ANDROID APP FAIL (not installed)"; exit 1; }
adb shell pm clear $APP >/dev/null
adb shell pm clear com.google.android.documentsui >/dev/null    # it remembers the last folder
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS
adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard
adb shell settings put global hide_error_dialogs 1    # "System UI isn't responding" over everything
for f in eeprom.bin radio-config.json; do
  adb push -q "$WORK/$f" "/data/local/tmp/$f" >/dev/null
  adb shell "run-as $APP sh -c 'mkdir -p files/config && cp /data/local/tmp/$f files/config/$f'"
done
python3 "$ROOT/tools/icom-lan-fake-radio.py" --ip 127.0.0.1 --mode 0x01 --antenna 7035920:200000 $([[ "${PART:-}" == pages ]] && echo --lose-tx-off 1) --seconds 400 > "$WORK/radio.log" 2>&1 &
FAKE_PID=$!
adb logcat -c
adb logcat -v time -s wifilt > "$WORK/app.log" 2>&1 &
LOG_PID=$!
# Optional: a probe that logs stalls of the emulator itself (see STALL).
[[ -n "${STALL:-}" ]] && { adb push -q "$STALL" /data/local/tmp/stall; adb shell chmod 755 /data/local/tmp/stall; adb shell /data/local/tmp/stall 200 EMU > "$WORK/stall.log" & }
adb shell am start -W -n $APP/com.remoteqth.wifilt.MainActivity | grep TotalTime
node --experimental-websocket --no-warnings "$ROOT/tools/android-app-check.js" "$APP" "$WORK"
STATUS=$?
[[ $STATUS -ne 0 ]] && { echo "--- app.log"; tail -40 "$WORK/app.log"; echo "--- radio.log"; tail -12 "$WORK/radio.log"; }
echo "logs: $WORK"
exit $STATUS
