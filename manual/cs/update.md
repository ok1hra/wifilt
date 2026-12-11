# UPDATE — aktualizace z webu (PC a Raspberry Pi)

**Adresa:** `/update.html` · [English](../en/update.md) · [Obsah manuálu](README.md)

Nainstalovaná desktopová verze (Linux, Raspberry Pi, Windows) se aktualizuje sama ze svého
webového rozhraní. Krabička ESP32 se místo toho aktualizuje webovým instalátorem (vede tam
oranžový odkaz `→ verze ▲` v navigační liště).

## Nová verze se ohlásí sama

Počítač hledá novou verzi po každém startu a pak dvakrát denně (ptá se počítač, ne prohlížeč,
takže nic nemusí být otevřené). Když nějaká je, řekne to každá stránka:

![Nová verze v navigační liště](../img/update-banner.png)

1. **`→ <verze> ▲`** — oranžově vedle běžící verze vpravo v navigační liště; zůstane tam, dokud
   aktualizace neproběhne. Kliknutím se otevře tato stránka. Během aktualizace je místo toho
   **UPDATING n %**.
2. **Update…** — v poznámce dole na stránce, jednou pro každou novou verzi; otevře tuto stránku.
3. **Later** — skryje poznámku v tomto prohlížeči až do další verze (oranžový odkaz zůstává).

## Ovládací prvky

![Aktualizace](../img/update-main.png)

1. **Installed** — běžící verze (datum, `20261208`; druhé vydání téhož dne je `20261208.1`).
2. **Newest** — nejnovější oficiální sestavení téže edice.
3. **Stav** — *You have the newest version*, nebo co aktualizace udělá.
4. **OI3 firmware** — na Raspberry Pi s Open Interface III nahraným přes `pi-setup`: zda je OI3
   aktuální, nebo *OI3 firmware 20261031 → 20261112 comes with this update*.
5. **Checked** — kdy se počítač naposledy ptal na novou verzi.
6. **Check now** — zeptat se hned. Je-li nová verze, objeví se zde **Update now**.
7. **Manual · štítek verze** — odkaz na manuál a zpět do rozhraní.

## Když je nová verze

![Je k dispozici nová verze](../img/update-available.png)

1. **Newest** oranžově — novější než nainstalovaná.
2. **OI3 firmware** — zda aktualizace přináší nový firmware pro Open Interface III (nahraje se
   během aktualizace).
3. **What's new · Manual** — seznam změn a manuál nové verze.
4. **What will happen** — kroky pro tento počítač. Zamčené Raspberry Pi (jako zde) se odemkne,
   restartuje a znovu zamkne; PC nebo odemčené Pi jen restartuje WIFILT. Pod tím, jak dlouho to
   trvá.
5. **Update now** — ještě jednou se zeptá (*Update WIFILT 20261208.1 → 20261211 now?*, na
   zamčeném Pi s *The system will reboot twice*) a spustí aktualizaci.

## Co udělá Update now

1. stáhne archiv pro tento počítač a ověří jeho SHA256;
2. uschová kopii současné instalace (`/opt/wifilt.prev`);
3. zastaví WIFILT (a local-trx), nainstaluje, nahraje firmware do OI3, je-li novější, a obojí
   znovu spustí;
4. počká, až nová verze odpoví; když neodpoví, vrátí kopii a spustí ji.

![Probíhající aktualizace](../img/update-progress.png)

1. **Průběh** — celá aktualizace v procentech; při stahování i megabajty.
2. **Kroky** — ✓ hotovo, ● právě běží (stahování s vlastním procentem), ○ teprve přijde.
3. **Log** — co píše aktualizační program; hodí se do hlášení, když se něco pokazí.
4. **Cancel** — jen během hledání, stahování a ověřování; tehdy ještě nic není změněno.

Stránka restart přežije, lze ji obnovit nebo otevřít v jiném prohlížeči (průběh si drží
počítač). Aktualizace se odmítne, dokud rádio vysílá nebo je zapnutý bezobslužný provoz
(stránka nabídne **Disarm unattended**; stránka JS8 ho po aktualizaci zase zapne).

**Zamčené Raspberry Pi** (fslock) potřebuje dva restarty: odemkne se, nainstaluje, ověří a
**znovu zamkne**; celkem 3–5 minut a skončí zamčené i při neúspěchu. Zatímco se Pi restartuje,
nemá se stránka koho ptát:

![Pi se během aktualizace restartuje](../img/update-reboot.png)

1. **offline n s** — červeně místo verze: stránka ztratila spojení s rozhraním.
2. Proč a jak dlouho už čeká — *The system is rebooting to unlock…* (nebo *to lock again*, nebo
   *WIFILT is restarting with the new version*). Ptá se dál a sama pokračuje, jakmile Pi
   odpoví; stačí nechat stránku otevřenou.

![Aktualizace dokončena](../img/update-done.png)

1. **Updated to …** — výsledek; na zamčeném Pi s *The system is locked again*. Neúspěšná
   aktualizace ukáže *Update failed*, důvod a zda byla vrácena předchozí verze, nebo se nic
   nezměnilo.
2. **Log** — celý průběh včetně obou restartů.
3. **Reload WIFILT** — otevře rozhraní v nové verzi (**Back** se vrátí na přehled).

Na Pi aktualizace doinstaluje i chybějící systémové balíky, které nová funkce potřebuje
(např. `voacapl` pro VOACAP).

Spuštěno ručně z rozbaleného archivu nebo ve Windows pod *Program Files* — stránka jen odkáže
na stránku ke stažení. Ručně: `sudo /opt/wifilt/wifilt-update check` / `update`
(`--dry-run` nic nemění).
