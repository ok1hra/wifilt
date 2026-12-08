# LOGSYNC — záloha deníku, import a synchronizace mezi zařízeními

**Adresa:** `/datasync` (z [SETUP → LOGSYNC](setup.md#logsync); vlastní záložku nemá) ·
[English](../en/logsync.md) · [Obsah manuálu](README.md)

Každodenní zálohu dělá [GIT LOG SYNC](qrplog.md#git-log-sync--paletka-) v QRPLogu. LOGSYNC je
pro to, co GIT LOG SYNC nepokrývá: záložní soubor, import deníku z jiného programu a kopírování
deníku mezi dvěma prohlížeči přímo, bez GitHubu.

![LOGSYNC](../img/logsync-main.png)

## Ovládací prvky

1. **Where your data is stored** — deník je uložen v **tomto prohlížeči** a je vázaný na přesnou
   adresu (URL *i* port), kterou interfejs otevíráte. `http://192.168.1.50`,
   `http://192.168.1.50:80` a `http://wifilt.local` jsou tři různá úložiště. Smazání dat
   prohlížeče smaže deník natrvalo.
2. **This browser** — jméno tohoto prohlížeče v synchronizaci (prohlížeč, adresa, krátké ID).
3. **Sync** — stiskněte na **obou** zařízeních. První čeká (*Waiting for the other device…*, s
   **Cancel**), druhé se připojí; přijímající strana dostane nabídku **Accept** / **Reject**.
4. **Other ESP32 address** — jen když jsou prohlížeče na **různých** interfejsech: adresa toho
   druhého, aby prohlížeč věděl, kde se potkat.
5. **Sync status**, 6. **Backup / Restore QSO database**, 7. **Import ADIF/Cabrillo/EDI log** —
   sbalené sekce popsané níže.

**Jak synchronizace funguje:** prohlížeče si **přes interfejs** vymění údaje o spojení a pak
spojení putují **přímo mezi prohlížeči** (WebRTC). Interfejs nic neukládá. Oba musí být ve
stejné místní síti — bez STUN/TURN, tedy ne přes internet. Spojení se identifikuje jako
`<id zařízení>:<místní id>`, takže zůstane jedním spojením, ať putuje kolikrát chce (i přes
GIT LOG SYNC). Vyzkoušeno na 16 000 spojeních.

## Sekce

### Sync status

![Stav synchronizace](../img/logsync-status.png)

1. **Device ID** — identita prohlížeče v synchronizaci (každé pole má **ⓘ** s vysvětlením).
2. **Local QSOs** — počet spojení zde; vedle *Last seq*, *Device label*, *Remote QSOs*,
   *Known devices*, *Est. DB size*.
3. **Phase** — kde je právě probíhající přenos, s protějškem, odeslanými a přijatými záznamy,
   dávkami a chybami. **Done** znamená, že skončily *oba* směry.
4. **Záznam** — co synchronizace dělala, řádek po řádku.

### Záloha a obnova

![Záloha](../img/logsync-backup.png)

1. **Export backup** — stáhne celou databázi (spojení, deníky, nastavení, metadata
   synchronizace) jako `yyyymmdd-hhmm-QSO-database.json`. Dělejte po každém provozu.
2. **Import backup** — načte takový soubor zpět. Záznamy se stejným klíčem se přepíší, nic se
   nemaže — dvojí import nevadí. Soubor GIT LOG SYNC na GitHubu má stejný formát, takže sem lze
   nahrát i starší verzi z historie GitHubu.

### Import ADIF, Cabrillo a EDI

![Import](../img/logsync-import.png)

1. **Select log file…** — soubor ADIF (`.adi`, `.adif`), Cabrillo (`.log`, `.cbr`) nebo
   EDI/REG1TEST (`.edi`). Formát se pozná sám a spojení se vloží do **nového deníku**. Ukazuje se
   průběh, na konci **Done ✓** (nebo **Retry**).
