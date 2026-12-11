# UPDATE — updating from the web (PC and Raspberry Pi)

**Address:** `/update.html` · [Česky](../cs/update.md) · [Manual contents](README.md)

An installed desktop build (Linux, Raspberry Pi, Windows) updates itself from its own web
interface. The ESP32 box is updated with the web installer instead (the amber `→ revision ▲`
link in the navigation bar leads there).

## A new version is announced by itself

The computer looks for a new build after every boot and then twice a day (the computer asks,
not the browser, so nothing has to be open). When one exists, every page says so:

![New version in the navigation bar](../img/update-banner.png)

1. **`→ <revision> ▲`** — amber, next to the running revision at the right end of the
   navigation bar; it stays there until the update is done. A click opens this page. While an
   update runs, it reads **UPDATING n %** instead.
2. **Update…** — in a note at the bottom of the page, shown once per new revision; opens this
   page.
3. **Later** — hides the note in this browser until the next revision (the amber link stays).

## Controls

![Update](../img/update-main.png)

1. **Installed** — the running version (a date, `20261208`; a second release on the same day
   is `20261208.1`).
2. **Newest** — the newest official build of the same edition.
3. **State** — *You have the newest version*, or what the update will do.
4. **OI3 firmware** — on a Raspberry Pi with an Open Interface III flashed by `pi-setup`:
   whether the OI3 is up to date, or *OI3 firmware 20261031 → 20261112 comes with this update*.
5. **Checked** — when the computer last asked for a new version.
6. **Check now** — ask now. With a new version, **Update now** appears here.
7. **Manual · version pill** — a link to the manual and back to the interface.

## With a new version

![A new version is available](../img/update-available.png)

1. **Newest** in amber — newer than the installed one.
2. **OI3 firmware** — whether the update brings new firmware for the Open Interface III
   (it is flashed during the update).
3. **What's new · Manual** — the changelog and the manual of the new version.
4. **What will happen** — the steps for this computer. On a locked Raspberry Pi (as here) it
   unlocks, reboots and locks again; on a PC or an unlocked Pi it only restarts WIFILT. Below,
   how long it takes.
5. **Update now** — asks once more (*Update WIFILT 20261208.1 → 20261211 now?*, on a locked Pi
   with *The system will reboot twice*) and starts.

## What Update now does

1. downloads the archive for this computer and checks its SHA256;
2. keeps a copy of the current installation (`/opt/wifilt.prev`);
3. stops WIFILT (and local-trx), installs, flashes the OI3 if its firmware is newer, starts
   both again;
4. waits until the new version answers; if it does not, the copy is put back and started.

![Update under way](../img/update-progress.png)

1. **Progress** — the whole update in percent; while downloading also the megabytes.
2. **Steps** — ✓ done, ● running (the download with its own percentage), ○ to come.
3. **Log** — what the updater writes, for a report when something goes wrong.
4. **Cancel** — only while it looks, downloads and verifies; nothing is changed yet then.

The page survives the restart, can be reloaded or opened in another browser (the computer
keeps the progress). The update is refused while the radio transmits or unattended operation
is armed (the page offers **Disarm unattended**; the JS8 page arms again after the update).

**A locked Raspberry Pi** (fslock) needs two reboots: it unlocks, installs, checks, and
**locks again**; 3–5 minutes in all, and it ends locked even when the update fails. While the
Pi reboots the page has no one to ask:

![The Pi reboots during the update](../img/update-reboot.png)

1. **offline n s** — red instead of the version: the page has lost the interface.
2. Why, and how long it has waited — *The system is rebooting to unlock…* (or *to lock
   again*, or *WIFILT is restarting with the new version*). It keeps asking and goes on by
   itself as soon as the Pi answers; just leave the page open.

![Update finished](../img/update-done.png)

1. **Updated to …** — the result; on a locked Pi with *The system is locked again*. A failed
   update says *Update failed*, why, and whether the previous version was restored or nothing
   was changed at all.
2. **Log** — the whole run, both reboots included.
3. **Reload WIFILT** — opens the interface in its new version (**Back** returns to the
   overview).

On a Pi the update also installs missing system packages a new feature needs (such as
`voacapl` for VOACAP).

Started by hand from an unpacked archive, or under Windows *Program Files*, the page only links
to the download page. By hand: `sudo /opt/wifilt/wifilt-update check` / `update`
(`--dry-run` changes nothing).
