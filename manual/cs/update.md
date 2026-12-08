# UPDATE — aktualizace z webu (PC a Raspberry Pi)

**Adresa:** `/update.html` · [English](../en/update.md) · [Obsah manuálu](README.md)

Nainstalovaná desktopová verze (Linux, Raspberry Pi, Windows) se aktualizuje sama ze svého
webového rozhraní. Krabička ESP32 se místo toho aktualizuje webovým instalátorem (vede tam
oranžový odkaz `→ verze ▲` v navigační liště).

Počítač hledá novou verzi po každém startu a pak dvakrát denně. Když nějaká je, verze vpravo v
navigační liště dostane oranžové `→ <verze> ▲` a jednou pro každou verzi se dole na stránce
objeví poznámka: **Update…** otevře tuto stránku, **Later** poznámku skryje do další verze.

![Aktualizace](../img/update-main.png)

## Ovládací prvky

1. **Installed** — běžící verze (datum, `20261208`; druhé vydání téhož dne je `20261208.1`).
2. **Newest** — nejnovější oficiální sestavení téže edice.
3. **Stav** — *You have the newest version*, nebo co aktualizace udělá.
4. **OI3 firmware** — na Raspberry Pi s Open Interface III nahraným přes `pi-setup`: zda je OI3
   aktuální, nebo *OI3 firmware 20261031 → 20261112 comes with this update*.
5. **Checked** — kdy se počítač naposledy ptal na novou verzi.
6. **Check now** — zeptat se hned. Je-li nová verze, objeví se zde **Update now**.
7. **Manual · štítek verze** — odkaz na manuál a zpět do rozhraní.

## Co udělá Update now

1. stáhne archiv pro tento počítač a ověří jeho SHA256;
2. uschová kopii současné instalace (`/opt/wifilt.prev`);
3. zastaví WIFILT (a local-trx), nainstaluje, nahraje firmware do OI3, je-li novější, a obojí
   znovu spustí;
4. počká, až nová verze odpoví; když neodpoví, vrátí kopii a spustí ji.

Ukazuje ukazatel průběhu, seznam kroků a záznam; stránka restart přežije, lze ji obnovit nebo
otevřít v jiném prohlížeči (průběh si drží počítač). Aktualizace se odmítne, dokud rádio
vysílá nebo je zapnutý bezobslužný provoz. **Zamčené Raspberry Pi** (fslock) potřebuje dva
restarty: odemkne se, nainstaluje, ověří a **znovu zamkne**; celkem 3–5 minut a skončí zamčené i
při neúspěchu. Na Pi aktualizace doinstaluje i chybějící systémové balíky, které nová funkce
potřebuje (např. `voacapl` pro VOACAP).

Spuštěno ručně z rozbaleného archivu nebo ve Windows pod *Program Files* — stránka jen odkáže
na stránku ke stažení. Ručně: `sudo /opt/wifilt/wifilt-update check` / `update`
(`--dry-run` nic nemění).
