#!/usr/bin/env python3
"""Regenerate the bandplan table in data/ohf-bandplan.js from open-hf-2800's profiles.

Usage:
    python3 -I tools/build-ohf-bandplan.py <open-hf-2800 checkout> [--check]

open-hf-2800 (NT7S, MIT) ships its country and regional bandplan profiles as
TOML files in profiles/ (schema_version 1, added in v0.5.2): calling
frequencies (wide 2.7/2.8 kHz and 500 Hz narrow), segments with their
bandwidth limit, emission modes and enforcement tier, and the 60 m channels.
The OHF page's dial menu and its bandplan warning read them from
data/ohf-bandplan.js. The table between the BEGIN/END markers there is
rewritten from the TOML; nothing else in that file is touched. Never edit the
table by hand: re-run this when upstream changes a profile.

--check writes nothing and exits 1 when the file would change.

Kept per profile: id, name, IARU region, revision, callsign prefixes, the rules
the page uses (wide/narrow bandwidth, ID interval), and per band its edges,
calling presets, segments and channels. Left out: unattended/auto-beacon
fields (wifilt stations are attended), power notes, countries, summaries.
"""

import json
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "data" / "ohf-bandplan.js"
BEGIN = "  // BEGIN GENERATED TABLE (tools/build-ohf-bandplan.py)"
END = "  // END GENERATED TABLE"

MODE_LETTER = {"data": "d", "voice": "v", "image": "i", "cw": "c", "beacon": "b"}
TIER_LETTER = {"legal": "l", "bandplan": "b", None: ""}
# Upstream's own order of the shipped profiles (profiles/README.md), us-fcc the default.
ORDER = ["us-fcc", "uk-rsgb", "iaru-r1", "iaru-r2", "iaru-r3", "unrestricted"]


def js(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def profile_row(p):
    bands = []
    for b in p["bands"]:
        calling = [[c["label"], int(c["dial_hz"]), "n" if c["mode"] == "narrow" else "w", c.get("note", "")]
                   for c in b.get("calling", [])]
        segments = [[int(s["lo_hz"]), int(s["hi_hz"]), int(s.get("max_bw_hz", 0)),
                     "".join(MODE_LETTER[m] for m in s.get("modes", [])),
                     TIER_LETTER[s.get("enforcement", "bandplan")], TIER_LETTER[s.get("mode_enforcement")],
                     s.get("note", "")]
                    for s in b.get("segments", [])]
        channels = [[int(c["lo_hz"]), int(c["hi_hz"])] for c in b.get("channels", [])]
        row = [b["band"], int(b["edges_hz"][0]), int(b["edges_hz"][1]), calling, segments]
        if channels:
            row += [channels, b.get("channel_note", ""), TIER_LETTER[b.get("channel_enforcement", "legal")]]
        bands.append(row)
    r = p.get("rules", {})
    head = {"id": p["id"], "name": p["name"], "region": int(p.get("iaru_region", 0)), "revision": p.get("revision", ""),
            "prefixes": " ".join(p.get("callsign_prefixes", [])),
            "wideBwHz": int(r.get("wide_max_bw_hz", 2800)), "narrowBwHz": int(r.get("narrow_max_bw_hz", 500)),
            "idIntervalSec": int(r.get("id_interval_sec", 600))}
    return "    " + js(head)[:-1] + ',"bands":[\n' + ",\n".join("      " + js(b) for b in bands) + "]}"


def build(upstream):
    files = sorted((upstream / "profiles").glob("*.toml"))
    if not files:
        sys.exit(f"no profiles/*.toml under {upstream}")
    profiles = {}
    for f in files:
        with open(f, "rb") as fh:
            d = tomllib.load(fh)
        if d.get("schema_version") != 1:
            sys.exit(f"{f.name}: schema_version {d.get('schema_version')} is not 1; update this tool")
        profiles[d["id"]] = d
    ids = [i for i in ORDER if i in profiles] + sorted(i for i in profiles if i not in ORDER)
    commit = ""
    head = upstream / ".git" / "HEAD"
    try:
        import subprocess
        commit = subprocess.run(["git", "-C", str(upstream), "rev-parse", "HEAD"], capture_output=True, text=True,
                                check=True).stdout.strip()
    except Exception:
        commit = head.read_text().strip() if head.exists() else ""
    lines = [BEGIN,
             f"  // open-hf-2800 profiles/*.toml at {commit[:12] or 'unknown commit'}; revisions: "
             + ", ".join(f"{i} {profiles[i].get('revision', '?')}" for i in ids),
             "  const PROFILES = [",
             ",\n".join(profile_row(profiles[i]) for i in ids),
             "  ];",
             END]
    return "\n".join(lines)


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    if len(args) != 1:
        sys.exit(__doc__)
    table = build(Path(args[0]).resolve())
    src = TARGET.read_text(encoding="utf-8")
    a, b = src.find(BEGIN), src.find(END)
    if a < 0 or b < 0:
        sys.exit(f"{TARGET}: BEGIN/END markers not found")
    out = src[:a] + table + src[b + len(END):]
    if "--check" in sys.argv:
        if out != src:
            print(f"{TARGET.relative_to(ROOT)} is out of date")
            sys.exit(1)
        print(f"{TARGET.relative_to(ROOT)} is up to date")
        return
    if out != src:
        TARGET.write_text(out, encoding="utf-8")
        print(f"wrote {TARGET.relative_to(ROOT)}")
    else:
        print(f"{TARGET.relative_to(ROOT)} unchanged")


if __name__ == "__main__":
    main()
