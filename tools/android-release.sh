#!/usr/bin/env bash
#
# Builds and signs the Android app the download page offers.
#
#   tools/android-release.sh OUT_DIR      -> OUT_DIR/wifilt-REV-android.apk
#   tools/android-release.sh --ready      can it be built here? says what is missing
#
# The key is made once by tools/android-key.sh. android/release-cert.sha256 holds
# the fingerprint of its certificate: installed apps accept no other, so an APK
# signed with anything else is refused here, before anyone downloads it.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_HOME="$SDK"      # for gradle; android/local.properties is not in git
KEY_DIR="${WIFILT_ANDROID_KEY_DIR:-$HOME/.config/wifilt-android}"
CERT="${WIFILT_ANDROID_CERT:-$ROOT/android/release-cert.sha256}"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
TOOLS="$(ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -n1 || true)"
die() { echo "ERROR: $*" >&2; exit 1; }

[[ -f "$KEY_DIR/signing.properties" ]] || die "no signing key (tools/android-key.sh)"
[[ -s "$CERT" ]] || die "no android/release-cert.sha256 (tools/android-key.sh writes it)"
[[ -x "$JAVA_HOME/bin/java" ]] || die "no JDK in $JAVA_HOME"
[[ -x "$TOOLS/apksigner" ]] || die "no Android build tools in $SDK"
[[ -n "${ANDROID_NDK:-}" ]] || compgen -G "$HOME/Android/Sdk/ndk/*" >/dev/null || die "no Android NDK"
[[ "${1:-}" == --ready ]] && exit 0
out="${1:?usage: $0 OUT_DIR | --ready}"
mkdir -p "$out"
out="$(realpath "$out")"

define() { sed -n "s/^[[:space:]]*#define $1[[:space:]]\+\([0-9]\+\).*/\1/p" "$ROOT/wifilt.ino" | head -n1; }
rev="$(define REV)"
build="$(define REV_BUILD)"
version="$rev"
[[ "$build" -gt 0 ]] && version="$rev.$build"

# GRADLE: an installed one instead of the wrapper's own download.
gradle=(bash "$ROOT/android/gradlew")
[[ -n "${GRADLE:-}" ]] && gradle=("$GRADLE")
"${gradle[@]}" -p "$ROOT/android" --console=plain -q assembleRelease -Pabis=arm64-v8a \
  -Psigning="$KEY_DIR/signing.properties"
apk="$ROOT/android/app/build/outputs/apk/release/app-release.apk"
[[ -f "$apk" ]] || die "gradle made no signed APK"

badging="$("$TOOLS/aapt2" dump badging "$apk")"
grep "^package: name='com.remoteqth.wifilt' versionCode='$((rev * 10 + build))' versionName='$version'" <<<"$badging" >/dev/null \
  || die "wrong package or version: $(head -n1 <<<"$badging")"
if grep application-debuggable <<<"$badging" >/dev/null; then die "debuggable"; fi
got="$("$TOOLS/apksigner" verify --print-certs "$apk" | sed -n 's/.*certificate SHA-256 digest: //p' | head -n1)"
[[ "$got" == "$(tr -d '[:space:]' < "$CERT")" ]] || die "signed with another key: $got"

# The add-on mark: in the server, and in the pages, compressed inside www.zip.
python3 -I - "$apk" <<'P' || die "built with add-ons (WIFILT-ADDONS mark), or the pages are missing"
import gzip, io, sys, zipfile
MARK = b"WIFILT-" + b"ADDONS"
apk = zipfile.ZipFile(sys.argv[1])
www = zipfile.ZipFile(io.BytesIO(apk.read("assets/www.zip")))
bad = [n for n in apk.namelist() if MARK in apk.read(n)]
for n in www.namelist():
    b = www.read(n)
    if MARK in (gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b):
        bad.append("www.zip/" + n)
print("\n".join(bad), end="")
sys.exit(1 if bad or len(www.namelist()) < 50 else 0)
P

cp "$apk" "$out/wifilt-$version-android.apk"
echo "==> $out/wifilt-$version-android.apk ($(stat -c%s "$apk") B)"
