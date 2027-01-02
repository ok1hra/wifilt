#!/usr/bin/env bash
#
# Install WIFILT on Linux.
#
#   sudo ./install.sh              install to /opt/wifilt
#   sudo ./install.sh --prefix DIR install somewhere else
#   sudo ./install.sh --uninstall
#
# What it does and why:
#
#   * copies the binary and the data/ tree to $PREFIX
#   * grants CAP_NET_BIND_SERVICE, without which ports 80, 82 and 83 cannot be
#     bound -- the binary then moves them to 8080/8082/8083, which works but
#     changes the browser's origin and with it which QSO log the page shows
#   * installs a systemd unit that is NOT enabled by default -- two, when
#     local-trx is bundled next to this script
#
# It deliberately does not touch the configuration directory. That lives in the
# user's ~/.config/wifilt and holds callsign, radio credentials and the TX-gain
# calibration; reinstalling must never disturb it, exactly as a firmware flash
# on the hardware box must not wipe the config partition.

set -euo pipefail

PREFIX="/opt/wifilt"
UNINSTALL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prefix)    PREFIX="$2"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help)   sed -n '2,22p' "$0" | sed 's/^# \?//'; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 1 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "needs root -- the capability and the unit file both do" >&2
  exit 1
fi

UNIT=/etc/systemd/system/wifilt.service
LOCAL_TRX_UNIT=/etc/systemd/system/local-trx.service
UPD_UNITS=(wifilt-update.path wifilt-update.service wifilt-update-check.timer wifilt-update-check.service)
UPD_STATE=/var/lib/wifilt-update
UPD_CONF=/etc/wifilt-update.conf
VPN_UNITS=(wifilt-vpn.service wifilt-vpn-apply.path wifilt-vpn-apply.service)
VPN_STATE=/var/lib/wifilt-vpn
VPN_CONF=/etc/wifilt-vpn.conf

if [[ $UNINSTALL -eq 1 ]]; then
  systemctl disable --now wifilt local-trx wifilt-update.path wifilt-update-check.timer \
    wifilt-vpn wifilt-vpn-apply.path 2>/dev/null || true
  rm -f "$UNIT" "$LOCAL_TRX_UNIT" "$UPD_CONF" "$VPN_CONF"
  for u in "${UPD_UNITS[@]}" "${VPN_UNITS[@]}"; do rm -f "/etc/systemd/system/$u"; done
  rm -rf "$UPD_STATE" "$VPN_STATE" "$PREFIX.prev"
  systemctl daemon-reload 2>/dev/null || true
  rm -rf "$PREFIX"
  echo "removed $PREFIX and the services."
  echo "your configuration in ~/.config/wifilt was left alone."
  [[ -x /usr/local/sbin/edge ]] && echo "n2n in /usr/local/sbin was left alone too."
  exit 0
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BINARY="$HERE/wifilt"
ASSETS="$HERE/data"
[[ -x "$BINARY" ]] || { echo "wifilt not found next to this script" >&2; exit 1; }
[[ -d "$ASSETS" ]] || { echo "data/ not found next to this script" >&2; exit 1; }

install -d "$PREFIX"
install -m 0755 "$BINARY" "$PREFIX/wifilt"
rm -rf "$PREFIX/data"
cp -r "$ASSETS" "$PREFIX/data"

# start-wifilt.sh (native/Makefile's dist-linux/dist-arm64 targets, next to
# this script) -- the shared launcher that starts wifilt (and local-trx, if
# also installed below) and opens both web interfaces, for an operator who
# would otherwise have no way to know there even are two separate programs.
[[ -f "$HERE/start-wifilt.sh" ]] && install -m 0755 "$HERE/start-wifilt.sh" "$PREFIX/start-wifilt.sh"

# The release (firmware REV) this came from -- pi-setup and fslock show it.
# BUILD is the same-day release number (REV_BUILD in wifilt.ino); a package
# from before it has none, and a stale one must not outlive it.
[[ -f "$HERE/VERSION" ]] && install -m 0644 "$HERE/VERSION" "$PREFIX/VERSION"
if [[ -f "$HERE/BUILD" ]]; then install -m 0644 "$HERE/BUILD" "$PREFIX/BUILD"; else rm -f "$PREFIX/BUILD"; fi

# The OI3 firmware that came with this release (tools/build-oi3-hex.sh): the
# web update flashes it from the package, "wifilt-update oi3" from here.
rm -rf "$PREFIX/oi3"
if [[ -f "$HERE/oi3/VERSION" ]]; then
  install -d -m 0755 "$PREFIX/oi3"
  install -m 0644 "$HERE"/oi3/* "$PREFIX/oi3/"
fi

# The web updater (native/update/, SOFTWARE.md "Updating from the web") and the
# channel it reads. Its units are written further down.
HAVE_UPDATER=0
if [[ -f "$HERE/wifilt-update.sh" ]]; then
  install -m 0755 "$HERE/wifilt-update.sh" "$PREFIX/wifilt-update"
  [[ -f "$HERE/update-channel.conf" ]] && install -m 0644 "$HERE/update-channel.conf" "$PREFIX/update-channel.conf"
  HAVE_UPDATER=1
fi

# Remote access (native/vpn/, SETUP -> Remote access): the root helper and the
# n2n build script. Their units are written further down.
HAVE_VPN=0
if [[ -f "$HERE/wifilt-vpn.sh" ]]; then
  install -m 0755 "$HERE/wifilt-vpn.sh" "$PREFIX/wifilt-vpn"
  [[ -f "$HERE/build-n2n.sh" ]] && install -m 0755 "$HERE/build-n2n.sh" "$PREFIX/wifilt-vpn-build"
  HAVE_VPN=1
fi

# The n2n edge built for this release (native/vpn/build-n2n-dist.sh), kept in
# $PREFIX/n2n with its licence and source note -- wifilt-vpn-build installs it
# from there. Here only --bundled-only: it fills a missing /usr/local/sbin/edge
# or replaces a 3.1.1 without the resolver thread, never an n2n of another
# version (it may be the operator's own), never builds, never touches a running
# edge (a new file is renamed over the old one; the edge takes it at its next
# start, which this script never causes).
rm -rf "$PREFIX/n2n"
if [[ -f "$HERE/n2n/edge" ]]; then
  install -d -m 0755 "$PREFIX/n2n"
  install -m 0755 "$HERE/n2n/edge" "$PREFIX/n2n/edge"
  for f in LICENSE SOURCE.txt; do
    [[ -f "$HERE/n2n/$f" ]] && install -m 0644 "$HERE/n2n/$f" "$PREFIX/n2n/$f"
  done
  if [[ -x "$PREFIX/wifilt-vpn-build" ]]; then
    n2n_out="$("$PREFIX/wifilt-vpn-build" --bundled-only 2>&1)" \
      || n2n_out+=$'\n'"WARNING: the n2n of this release could not be installed"
    sed 's/^PHASE [a-z]* /n2n: /' <<<"$n2n_out"
  fi
fi

# The one privileged step. It is a property of the file, so it has to be redone
# after every upgrade -- which is why upgrading means re-running this script.
setcap cap_net_bind_service,cap_sys_time=+ep "$PREFIX/wifilt"

# local-trx (docs/local-trx-implementace.md) is optional and bundled into the
# release archive by tools/release.sh's own separate step, sitting right next
# to $BINARY -- but until now nothing here ever looked for it, so it was
# silently left behind in the extracted archive instead of reaching $PREFIX
# (found live: `sudo ./install.sh` then `/opt/wifilt/wifilt` produced no
# local-trx to run at all). Copy it across the same way, but do not start,
# enable or auto-open anything -- local-trx's own config.json "enabled"
# switch already defaults to off (bod: master switch) until an operator has
# walked through its setup wizard, the same caution wifilt.service's own
# "installed but not enabled" gets below.
LOCAL_TRX_BIN="$HERE/local-trx"
LOCAL_TRX_WEBUI="$HERE/webui"
if [[ -x "$LOCAL_TRX_BIN" && -d "$LOCAL_TRX_WEBUI" ]]; then
  install -m 0755 "$LOCAL_TRX_BIN" "$PREFIX/local-trx"
  rm -rf "$PREFIX/webui"
  cp -r "$LOCAL_TRX_WEBUI" "$PREFIX/webui"
  INSTALLED_LOCAL_TRX=1
else
  INSTALLED_LOCAL_TRX=0
fi

# Runs as the invoking user, not root: the config lives in their home directory,
# and nothing here needs root once the capability is granted.
RUN_USER="${SUDO_USER:-$USER}"
cat > "$UNIT" <<EOF
[Unit]
Description=WIFILT - web interface for networked transceivers
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$RUN_USER
ExecStart=$PREFIX/wifilt --data-dir $PREFIX/data
Restart=on-failure
RestartSec=5
# stdin is not a terminal under systemd; the binary handles that (its serial
# console latches EOF instead of spinning), but there is nothing to read either.
StandardInput=null

[Install]
WantedBy=multi-user.target
EOF

# The headless case (a Raspberry Pi with no desktop, browser on a phone or
# laptop over WiFi) has no launcher to run and no terminal to keep open, so
# local-trx gets its own unit -- installed, like wifilt's, but not enabled.
# Same user as wifilt.service: local-trx's config.json lives in that user's
# ~/.config too. Nothing in it opens hardware before the wizard has turned
# "enabled" on; until then it serves only the wizard on :8765, reachable
# from the network (INADDR_ANY) despite the 127.0.0.1 its log line prints.
# The wizard's Save re-execs the process in place (same PID), which systemd
# sees as the service still running, not as a restart.
if [[ $INSTALLED_LOCAL_TRX -eq 1 ]]; then
  cat > "$LOCAL_TRX_UNIT" <<EOF
[Unit]
Description=local-trx - ICOM LAN bridge for a hamlib/soundcard transceiver
After=network-online.target sound.target
Wants=network-online.target

[Service]
Type=simple
User=$RUN_USER
# Soundcard and serial CAT/DTR/RTS, even when the user is not in these
# groups -- on a desktop the session grants them, under systemd nothing does.
SupplementaryGroups=audio dialout
# No display to open the wizard on; same switch start-wifilt.sh uses.
Environment=LOCAL_TRX_SKIP_AUTO_OPEN=1
ExecStart=$PREFIX/local-trx
Restart=on-failure
RestartSec=5
StandardInput=null

[Install]
WantedBy=multi-user.target
EOF
else
  # An archive without local-trx must not leave a unit pointing at a binary
  # an earlier install put there.
  systemctl disable --now local-trx 2>/dev/null || true
  rm -f "$LOCAL_TRX_UNIT"
fi

# The web updater. wifilt runs as $RUN_USER and cannot install anything; it
# drops req/request.json into a directory it owns, the path unit sees it and
# starts wifilt-update as root. The script takes only an action name from the
# request -- never a URL, a version or a path -- so the most a web user can ask
# for is "the newest official build of this edition, SHA256-checked".
# Enabled on purpose, unlike wifilt.service: both units are passive (a path
# watch and a 12-hour check), neither touches the radio.
if [[ $HAVE_UPDATER -eq 1 ]]; then
  install -d -m 0755 "$UPD_STATE"
  install -d -m 0755 -o "$RUN_USER" "$UPD_STATE/req"
  printf 'PREFIX=%q\nRUN_USER=%q\n' "$PREFIX" "$RUN_USER" > "$UPD_CONF"
  chmod 0644 "$UPD_CONF"
  cat > /etc/systemd/system/wifilt-update.path <<EOF
[Unit]
Description=WIFILT web updater - request watch

[Path]
PathExists=$UPD_STATE/req/request.json
Unit=wifilt-update.service

[Install]
WantedBy=multi-user.target
EOF
  cat > /etc/systemd/system/wifilt-update.service <<EOF
[Unit]
Description=WIFILT web updater
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=$PREFIX/wifilt-update --from-request
# Must outlive the wifilt.service it stops and restarts.
KillMode=process
TimeoutStartSec=30min
EOF
  cat > /etc/systemd/system/wifilt-update-check.service <<EOF
[Unit]
Description=WIFILT web updater - look for a new build
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=$PREFIX/wifilt-update check
EOF
  cat > /etc/systemd/system/wifilt-update-check.timer <<EOF
[Unit]
Description=WIFILT web updater - look for a new build twice a day

[Timer]
OnBootSec=3min
OnUnitActiveSec=12h
RandomizedDelaySec=15min

[Install]
WantedBy=timers.target
EOF
fi

# Remote access: the n2n edge as its own service, so the station stays
# reachable while wifilt restarts, crashes or is being updated. Unlike
# wifilt.service it is ENABLED for good, because it is inert until the operator
# pairs the station: ExecCondition reads vpn.json from the user's config
# directory and skips the start while there is none or the VPN is off. Enabling
# it here, where the system is always unlocked, is what makes it work on a
# locked Raspberry Pi as well, where nothing written to /etc later survives a
# reboot. Settings changes come back the update way: wifilt drops
# req/apply.json, the path unit runs the helper as root.
# This script never restarts the edge -- "start" below is a no-op for a running
# unit -- so an update over the VPN does not drop the operator doing it.
if [[ $HAVE_VPN -eq 1 ]]; then
  RUN_HOME="$(getent passwd "$RUN_USER" | cut -d: -f6)"
  install -d -m 0755 "$VPN_STATE"
  install -d -m 0755 -o "$RUN_USER" "$VPN_STATE/req"
  printf 'PREFIX=%q\nRUN_USER=%q\nCONF_DIR=%q\n' "$PREFIX" "$RUN_USER" "$RUN_HOME/.config/wifilt" > "$VPN_CONF"
  chmod 0644 "$VPN_CONF"
  cat > /etc/systemd/system/wifilt-vpn.service <<EOF
[Unit]
Description=WIFILT remote access - n2n edge to the supernode (SETUP -> Remote access)
After=network-online.target
Wants=network-online.target
# On a locked Raspberry Pi the settings live on the data card.
RequiresMountsFor=$RUN_HOME/.config/wifilt

[Service]
Type=simple
ExecCondition=$PREFIX/wifilt-vpn condition
ExecStart=$PREFIX/wifilt-vpn run
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
  cat > /etc/systemd/system/wifilt-vpn-apply.path <<EOF
[Unit]
Description=WIFILT remote access - settings watch

[Path]
PathExists=$VPN_STATE/req/apply.json
Unit=wifilt-vpn-apply.service

[Install]
WantedBy=multi-user.target
EOF
  cat > /etc/systemd/system/wifilt-vpn-apply.service <<EOF
[Unit]
Description=WIFILT remote access - apply settings

[Service]
Type=oneshot
ExecStart=$PREFIX/wifilt-vpn --from-request
# Building n2n on a Raspberry Pi takes a few minutes.
TimeoutStartSec=30min
EOF
fi

# A Raspberry Pi set up by pi-setup (native/pi/, only in the arm64 package):
# refresh pi-setup's own helpers that are already installed, so their fixes
# arrive with a web update too. Only files that are there are replaced --
# nothing new is installed and nothing is asked; network profiles, the Wi-Fi
# country and fslock's settings stay with pi-setup (sudo wifilt-pi-setup).
PI_REFRESHED=()
WF_RESTART=0
# refresh_pi SRC DEST MODE -- replace an existing DEST that differs. A new file
# is renamed over the old one, so a running copy of a script keeps reading the
# old file instead of a half-rewritten one.
refresh_pi() {
  [[ -f "$1" && -e "$2" ]] || return 1
  cmp -s "$1" "$2" && return 1
  install -m "$3" "$1" "$2.wifilt-new" && mv -f "$2.wifilt-new" "$2" || return 1
  PI_REFRESHED+=("$2")
}
PI_FILES="$HERE/pi/files"
if [[ -d "$PI_FILES" ]]; then
  refresh_pi "$PI_FILES/fslock"             /usr/local/sbin/fslock             755 || true
  refresh_pi "$PI_FILES/fslock-profile.sh"  /etc/profile.d/fslock.sh           644 || true
  refresh_pi "$PI_FILES/wifilt-tmux-status" /usr/local/bin/wifilt-tmux-status  755 || true
  refresh_pi "$HERE/pi/pi-bootstrap.sh"     /usr/local/sbin/wifilt-pi-setup    755 || true
  refresh_pi "$PI_FILES/wifi-fallback.service" /etc/systemd/system/wifi-fallback.service 644 && WF_RESTART=1
  refresh_pi "$PI_FILES/wifi-fallback"      /usr/local/sbin/wifi-fallback      755 && WF_RESTART=1
  # the tmux block pi-setup put into /etc/tmux.conf (lib/packages.sh)
  TMUX_MARK="wifilt-pi-setup tmux"
  if [[ -f "$PI_FILES/tmux.conf" && -f /etc/tmux.conf ]] \
     && grep -xF "# >>> $TMUX_MARK >>>" /etc/tmux.conf >/dev/null; then
    tmux_tmp="$(mktemp)"
    awk -v b="# >>> $TMUX_MARK >>>" -v e="# <<< $TMUX_MARK <<<" -v f="$PI_FILES/tmux.conf" '
      $0 == b { print; while ((getline l < f) > 0) print l; skip = 1; next }
      $0 == e { skip = 0 }
      !skip   { print }' /etc/tmux.conf > "$tmux_tmp"
    if ! cmp -s "$tmux_tmp" /etc/tmux.conf; then
      cat "$tmux_tmp" > /etc/tmux.conf
      PI_REFRESHED+=(/etc/tmux.conf)
    fi
    rm -f "$tmux_tmp"
  fi
  if [[ ${#PI_REFRESHED[@]} -gt 0 ]]; then
    echo "pi-setup helpers refreshed: ${PI_REFRESHED[*]}"
  fi
fi

systemctl daemon-reload
if [[ $WF_RESTART -eq 1 ]] && systemctl is-active --quiet wifi-fallback; then
  # Restarting takes the access point down for a minute or more: whoever runs
  # this update through it would be cut off. Up -> the new copy waits for the
  # next boot (a locked Pi reboots at the end of its update anyway).
  if nmcli -t -f NAME connection show --active 2>/dev/null | grep -xF wifi-fallback-ap >/dev/null; then
    echo "wifi-fallback: updated; its access point is up, the new version starts at the next boot"
  else
    systemctl restart wifi-fallback || echo "WARNING: could not restart wifi-fallback" >&2
  fi
fi
if [[ $HAVE_UPDATER -eq 1 ]]; then
  systemctl enable --now wifilt-update.path wifilt-update-check.timer >/dev/null 2>&1 \
    || echo "WARNING: could not enable the web updater units" >&2
fi
if [[ $HAVE_VPN -eq 1 ]]; then
  { systemctl enable wifilt-vpn.service >/dev/null 2>&1 &&
    systemctl enable --now wifilt-vpn-apply.path >/dev/null 2>&1 &&
    systemctl start wifilt-vpn.service >/dev/null 2>&1; } \
    || echo "WARNING: could not enable the remote access units" >&2
fi

# start-wifilt.sh (copied above, if this archive has it) starts wifilt AND
# local-trx (if also installed) and opens both web interfaces -- the
# recommended manual alternative to systemd once both are actually wanted
# running. Falls back to naming the raw binary for an older extracted
# archive that predates the launcher.
if [[ -f "$PREFIX/start-wifilt.sh" ]]; then
  RUN_LINE="  or just run it     $PREFIX/start-wifilt.sh  (opens the browser itself)"
else
  RUN_LINE="  or just run it     $PREFIX/wifilt"
fi

cat <<EOF

installed to $PREFIX

  start now          sudo systemctl start wifilt
  start at boot      sudo systemctl enable --now wifilt
$RUN_LINE

then open            http://wifilt.local

The service is installed but NOT enabled -- starting a transmitter's control
interface at boot should be a decision, not a side effect of installing.
EOF

if [[ $HAVE_VPN -eq 1 ]]; then
  cat <<EOF

Remote access over the internet (n2n VPN via remoteqth.com) is set up in
SETUP -> Remote access. It stays off until this station is paired.
EOF
fi

if [[ $INSTALLED_LOCAL_TRX -eq 1 ]]; then
  cat <<EOF

local-trx (PC bridge for a non-Icom radio, see BUILD.md § 5) was also found
next to this script and installed to $PREFIX/local-trx.

  start both now     sudo systemctl start wifilt local-trx
  start at boot      sudo systemctl enable --now wifilt local-trx

then open            http://<this machine's IP>:8765  (local-trx wizard)

It stays disabled until its setup wizard is used once to turn it on; in
wifilt's SETUP the ICOM-LAN address is then 127.0.0.1. Without systemd,
$PREFIX/start-wifilt.sh above starts it alongside wifilt and opens both
wizards' pages; running $PREFIX/local-trx directly works too.
EOF
fi
