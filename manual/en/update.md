# UPDATE — updating from the web (PC and Raspberry Pi)

**Address:** `/update.html` · [Česky](../cs/update.md) · [Manual contents](README.md)

An installed desktop build (Linux, Raspberry Pi, Windows) updates itself from its own web
interface. The ESP32 box is updated with the web installer instead (the amber `→ revision ▲`
link in the navigation bar leads there).

The computer looks for a new build after every boot and then twice a day. When one exists, the
revision at the right end of the navigation bar gets an amber `→ <revision> ▲`, and once per
revision a note appears at the bottom of the page: **Update…** opens this page, **Later** hides
the note until the next revision.

![Update](../img/update-main.png)

## Controls

1. **Installed** — the running version (a date, `20261208`; a second release on the same day
   is `20261208.1`).
2. **Newest** — the newest official build of the same edition.
3. **State** — *You have the newest version*, or what the update will do.
4. **OI3 firmware** — on a Raspberry Pi with an Open Interface III flashed by `pi-setup`:
   whether the OI3 is up to date, or *OI3 firmware 20261031 → 20261112 comes with this update*.
5. **Checked** — when the computer last asked for a new version.
6. **Check now** — ask now. With a new version, **Update now** appears here.
7. **Manual · version pill** — a link to the manual and back to the interface.

## What Update now does

1. downloads the archive for this computer and checks its SHA256;
2. keeps a copy of the current installation (`/opt/wifilt.prev`);
3. stops WIFILT (and local-trx), installs, flashes the OI3 if its firmware is newer, starts
   both again;
4. waits until the new version answers; if it does not, the copy is put back and started.

A progress bar, the list of steps and the log are shown; the page survives the restart, can be
reloaded or opened in another browser (the computer keeps the progress). The update is refused
while the radio transmits or unattended operation is armed. **A locked Raspberry Pi** (fslock)
needs two reboots: it unlocks, installs, checks, and **locks again**; 3–5 minutes in all, and
it ends locked even when the update fails. On a Pi the update also installs missing system
packages a new feature needs (such as `voacapl` for VOACAP).

Started by hand from an unpacked archive, or under Windows *Program Files*, the page only links
to the download page. By hand: `sudo /opt/wifilt/wifilt-update check` / `update`
(`--dry-run` changes nothing).
