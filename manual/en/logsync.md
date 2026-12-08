# LOGSYNC — log backup, import and device-to-device sync

**Address:** `/datasync` (from [SETUP → LOGSYNC](setup.md#logsync); no tab of its own) ·
[Česky](../cs/logsync.md) · [Manual contents](README.md)

The everyday backup is [GIT LOG SYNC](qrplog.md#git-log-sync--the--palette) in QRPLog.
LOGSYNC is for what that does not cover: a backup file, importing a log from another logger,
and copying the log between two browsers directly, without GitHub.

![LOGSYNC](../img/logsync-main.png)

## Controls

1. **Where your data is stored** — the log lives in **this browser**, tied to the exact
   address (URL *and* port) used to open the interface. `http://192.168.1.50`,
   `http://192.168.1.50:80` and `http://wifilt.local` are three different storages. Clearing
   browser data deletes the log for good.
2. **This browser** — this browser's name in the sync (browser, address, a short ID).
3. **Sync** — press it on **both** devices. The first waits (*Waiting for the other device…*,
   with **Cancel**), the second connects; the receiving side gets an offer with **Accept** /
   **Reject**.
4. **Other ESP32 address** — only when the two browsers are on **different** interfaces: the
   address of the other one, so this browser knows where to meet it.
5. **Sync status**, 6. **Backup / Restore QSO database**, 7. **Import ADIF/Cabrillo/EDI log** —
   the folded sections below.

**How sync works:** the two browsers exchange connection details **through the interface**,
then the QSOs travel **directly between the browsers** (WebRTC). The interface stores nothing.
Both must be on the same local network — no STUN/TURN, so not across the internet. A QSO is
identified as `<device id>:<local id>`, so it stays one QSO however many times it travels
(also through GIT LOG SYNC). Tested with 16 000 QSOs.

## Sections

### Sync status

![Sync status](../img/logsync-status.png)

1. **Device ID** — this browser's identity in the sync mesh (every field has an **ⓘ** with
   an explanation).
2. **Local QSOs** — records held here; beside them *Last seq*, *Device label*, *Remote QSOs*,
   *Known devices*, *Est. DB size*.
3. **Phase** — where the current transfer has got to, with the remote device, records sent and
   received, batches and errors. **Done** means *both* directions finished.
4. **Log** — what the sync did, line by line.

### Backup / Restore

![Backup](../img/logsync-backup.png)

1. **Export backup** — downloads the whole database (QSOs, logs, settings, sync metadata) as
   `yyyymmdd-hhmm-QSO-database.json`. Do it after every session.
2. **Import backup** — reads such a file back. Records with the same key are overwritten,
   nothing is deleted — importing twice is harmless. The GIT LOG SYNC file in GitHub has the
   same format, so an older version from GitHub's history can be restored here.

### Importing ADIF, Cabrillo and EDI

![Import](../img/logsync-import.png)

1. **Select log file…** — an ADIF (`.adi`, `.adif`), Cabrillo (`.log`, `.cbr`) or EDI/REG1TEST
   (`.edi`) file. The format is detected automatically and the QSOs go into a **new log**.
   Progress is shown, the end is **Done ✓** (or **Retry**).
