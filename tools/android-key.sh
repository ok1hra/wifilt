#!/usr/bin/env bash
#
# Makes the key every release of the Android app is signed with. Once, ever.
#
# Android installs an update only when it is signed with the same key as the app
# it replaces. Lose the key and no installed app can be updated again; whoever
# else has it can make updates that phones accept. So: two copies, off this
# computer, and never in the repository.
#
#   tools/android-key.sh            make it (refuses when there is one)
#   tools/android-key.sh --check    does it open, which certificate is it
set -euo pipefail
DIR="${WIFILT_ANDROID_KEY_DIR:-$HOME/.config/wifilt-android}"
STORE="$DIR/wifilt-release.p12" PROPS="$DIR/signing.properties"
CERT="${WIFILT_ANDROID_CERT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/android/release-cert.sha256}"
KEYTOOL="$(command -v keytool || echo "${JAVA_HOME:-$HOME/Android/jdk}/bin/keytool")"
[[ -x "$KEYTOOL" ]] || { echo "ERROR: keytool not found (set JAVA_HOME)" >&2; exit 1; }

show() {
  local out
  out="$(sed -n 's/^storePassword=//p' "$PROPS" | "$KEYTOOL" -list -v -keystore "$STORE" -alias wifilt 2>/dev/null)" \
    || { echo "ERROR: the key does not open with the password in $PROPS" >&2; exit 1; }
  grep -E "Valid from|Platnost|SHA256:" <<<"$out" | sed 's/^[[:space:]]*/  /'
}

if [[ "${1:-}" == --check ]]; then
  [[ -f "$STORE" && -f "$PROPS" ]] || { echo "no key in $DIR" >&2; exit 1; }
  show; exit 0
fi
[[ $# -eq 0 ]] || { echo "usage: $0 [--check]" >&2; exit 2; }
if [[ -s "$CERT" && ! -e "$STORE" ]]; then
  echo "ERROR: releases are already signed with another key ($CERT)." >&2
  echo "       Restore that one from your backup into $DIR; a new one would end all updates." >&2
  exit 1
fi
if [[ -e "$STORE" || -e "$PROPS" ]]; then
  echo "There already is a key in $DIR -- left alone." >&2
  exit 1
fi

umask 077
mkdir -p "$DIR"; chmod 700 "$DIR"
pass="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)"
# Through the environment, not the command line, which every user can read.
WIFILT_KEY_PASS="$pass" "$KEYTOOL" -genkeypair -keystore "$STORE" -storetype PKCS12 -alias wifilt \
  -keyalg RSA -keysize 4096 -validity 18250 -dname "CN=WIFILT" -storepass:env WIFILT_KEY_PASS 2>/dev/null
printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=wifilt\nkeyPassword=%s\n' "$STORE" "$pass" "$pass" > "$PROPS"
echo "Made:"; show
# Public: tools/android-release.sh signs with no other key than this one.
show | sed -n 's/.*SHA256: //p' | tr -d ':' | tr 'A-F' 'a-f' > "$CERT"
chmod 644 "$CERT"; echo "  its fingerprint, to be committed: $CERT"
cat <<EOF

NOW BACK UP BOTH FILES, in two places off this computer (USB stick, password manager):
  $STORE
  $PROPS
Without them no installed WIFILT for Android can ever be updated again.
EOF
