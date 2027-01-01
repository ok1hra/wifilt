#!/usr/bin/env bash
# design-check.sh -- render every page on phone, tablet and desktop, audit it,
# keep the pictures. See DESIGN.md and .claude/skills/wifilt-design/SKILL.md.
#
#   tools/design-check.sh [page ...] [--out DIR] [--views phone,tablet,desktop]
#                         [--strict] [--baseline report.json]
#
# Everything (the native build, a fake ICOM radio, a fake DX cluster, Chrome)
# runs in its own network namespace with nothing but loopback: no packet can
# reach a real radio, the LAN or the internet, and ports 80/82/83 need no
# setcap. Needs native/build/wifilt (make -C native), Chrome, and
# PUPPETEER_CORE=/path/to/node_modules/puppeteer-core if it is not installed.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ -x "$ROOT/native/build/wifilt" ]] || { echo "ERROR: build it first: make -C native" >&2; exit 2; }
exec unshare -rn sh -c 'ip link set lo up && exec node "$0" "$@"' "$ROOT/tools/design-check.js" "$@"
