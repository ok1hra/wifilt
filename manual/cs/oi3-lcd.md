# LCD OI3 — menu RPI: dohled nad Raspberry Pi

**Zařízení:** Open Interface III (LCD 16×2) · [English](../en/oi3-lcd.md) · [Obsah manuálu](README.md)

Když na Raspberry Pi běží WIFILT a local-trx a local-trx přes TrxNet používá **Open Interface
III** jako CAT/CW/PTT, dostane OI3 navíc položku menu **RPI** (položka 26), která na LCD ukazuje
stav Pi. Je určená pro Pi bez obrazovky: když webová stránka neodpovídá, OI3 řekne, zda Pi běží,
na jaké WiFi, na jaké adrese, zda se restartuje, aktualizuje nebo je odemčené.

WIFILT posílá stav přes TrxNet (`/wl-host`) každých 5 s a při každé změně; OI3 nic neukládá.
Položka se v menu objeví, jakmile OI3 uslyší WIFILT s běžícím local-trx. Dostane ji jen OI3
vybrané v průvodci local-trx, ostatní OI3 v síti ne. Vyžaduje firmware OI3
**20261112** nebo novější, který přinese [aktualizace z webu](update.md).

> Obrázky jsou vykreslené z vlastních znaků firmware (`oi3/rpi_status.ino`), ne vyfocené.

## Jak se k položce dostat

Přední panel OI3 má tlačítka **SET**, **DWN**, **UP** a **MODE**:

1. **SET** (krátce) — z běžného zobrazení (*PINNED*, oddělovač `|`) do menu (*BROWSING*,
   oddělovač `<`).
2. **DWN / UP** — procházejte položky až k **RPI** (jeden krok na stisk). Dokud není slyšet Pi
   s WIFILT, položka se přeskakuje.
3. **SET** (krátce) — zpět do *PINNED*: položka RPI **zůstane na displeji** a OI3 se do ní příště
   i nastartuje. Po 30 s bez stisku se menu vrátí do *PINNED* samo. V *PINNED* mění DWN/UP
   rychlost klíče (WPM) jako u každé položky.

RPI je jen pro čtení — dlouhý stisk SET zde nic nedělá.

## Displej

![Položka RPI](../img/oi3-rpi-main.png)

1. **Signál** — sloupce síly WiFi (tři úrovně: ≥ −60, ≥ −70, ≥ −80 dBm), **stožár**, když Pi
   provozuje vlastní nastavovací hotspot, **`?`**, když 15 s nic nepřišlo, prázdné, když je Pi
   jen na kabelu.
2. **dBm** — síla signálu WiFi; `AP ` v režimu hotspotu, `ETH` jen na kabelu.
3. **SSID** — síť WiFi (v režimu AP jméno vlastního hotspotu); delší než šest znaků se posouvá.
4. **Zámek** — zámek souborového systému Pi (fslock): **zavřený zámek** (plné tělo, svítí
   trvale) = zamčeno; **otevřený zámek** (zvednutý třmen, duté tělo, **bliká**) = fslock je
   nainstalovaný, ale Pi je odemčené; prázdné = fslock není.
5. **Oddělovač** — `|` běžné zobrazení (PINNED), `<` v menu (BROWSING), jako u každé položky.
6. **Druh provozu** rádia, jako u každé položky.
7. **Adresa** — IP, kterou otevřete v prohlížeči. Když je něco špatně, řádek místo ní říká co
   (tabulka níže).
8. **Srdíčko** — blikne na 0,3 s po každém paketu od Pi.

## Co může ukázat druhý řádek

| Displej | Význam |
|---|---|
| ![](../img/oi3-rpi-browsing.png) | **V menu** (`<`), slabší signál (dva sloupce, −71 dBm). |
| ![](../img/oi3-rpi-unlocked.png) | **Odemčené Pi** — otevřený zámek bliká. Na Pi se dá zapisovat (např. po `sudo fslock unlock`); po práci ho zase zamkněte. |
| ![](../img/oi3-rpi-ap.png) | **Nastavovací hotspot** — Pi nenašlo svou WiFi a provozuje vlastní přístupový bod (zde `wifilt` — jméno se volí v `pi-setup`); připojte se k němu a otevřete zobrazenou adresu. |
| ![](../img/oi3-rpi-eth.png) | **Jen kabel** — bez WiFi; místo dBm `ETH`. |
| ![](../img/oi3-rpi-wait.png) | **`waiting for RPI`** — od startu OI3 nic neslyšelo. |
| ![](../img/oi3-rpi-update.png) | **`UPDATE 45%`** — běží aktualizace z webu. |
| ![](../img/oi3-rpi-update-dark.png) | **`UPDATE 1:20`** — Pi během aktualizace mlčí (instaluje, restartuje); čas běží. Zamčené Pi se restartuje dvakrát. |
| ![](../img/oi3-rpi-restart.png) | **`RESTART 0:07`** — WIFILT se samo restartuje (*Save & Restart*). |
| ![](../img/oi3-rpi-stop.png) | **`WIFILT STOP 0:12`** — služba WIFILT byla zastavena. |
| ![](../img/oi3-rpi-reboot.png) | **`RPI REBOOT 0:45`** — Pi se restartuje nebo vypíná. |
| ![](../img/oi3-rpi-offline.png) | **`RPI OFFLINE 3:05`** — 15 s žádný paket (3 min po restartu, 10 min během aktualizace). Místo sloupců signálu `?`. |
| ![](../img/oi3-rpi-ltx-off.png) | **`local-trx off`** — střídá se s adresou po 2 s: local-trx zmizel z TrxNet. |
| ![](../img/oi3-rpi-trx-unlinked.png) | **`TRX not linked`** — střídá se s adresou: slot rádia ve WIFILT k local-trx není spojený. |
| ![](../img/oi3-rpi-cw.png) | **Text CW/RTTY** vysílaný klíčem OI3 zabere druhý řádek; stav Pi se vrátí 2 s po vysílání. |

Čas se ukazuje jako `m:ss` do 10 minut, pak celé minuty (`37m`), pak `99m+`.

## Co dělat

- **`RPI OFFLINE`, signál `?`** — Pi nebo jeho síť nejede: zkontrolujte napájení; když OI3 ani
  po vypnutí a zapnutí od Pi nic neslyší, podívejte se na WiFi Pi (hotspot se objeví, až to Pi
  se svými sítěmi vzdá).
- **Stožár + `AP`** — připojte se z telefonu k hotspotu Pi a otevřete adresu z druhého řádku;
  nastavovací portál vás nechá vybrat WiFi.
- **`TRX not linked`** — strana rádia: v [SETUP → Rádio](setup.md#krok-3--rádio) není spojený
  slot směřující na local-trx; otevřete vlastní stránku local-trx (port 8765).
- **Blikající otevřený zámek** — na Pi lze zapisovat; `sudo fslock lock` (nebo příští
  aktualizace z webu) ho znovu zamkne.
