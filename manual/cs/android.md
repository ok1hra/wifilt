# WIFILT pro Android

**Aplikace, ne stránka** · [English](../en/android.md) · [Obsah manuálu](README.md)

Celý WIFILT v telefonu nebo tabletu: tentýž server a tytéž stránky jako na PC v jedné aplikaci.
Nic dalšího není potřeba — telefon mluví s rádiem přímo přes WiFi.

![WIFILT v telefonu](../img/android-main.png)

## Co potřebuje

- **Android 8 nebo novější** a 64bitový procesor ARM (má ho každý telefon posledních let).
- **Android System WebView 111 nebo novější.** Aktualizuje se jako aplikace; je-li starý, WIFILT
  na to upozorní.
- **Icom se síťovou zásuvkou nebo WiFi**: IC-705, IC-7610, IC-9700 … Rádio na kabelu
  potřebuje PC nebo Raspberry Pi s [local-trx](README.md#local-trx).

Server v telefonu může používat jen sama aplikace, jiná aplikace ani jiný počítač v síti ne.

## Instalace

1. Otevřete v telefonu <https://ok1hra.github.io/wifilt/>, část *Android phone or tablet*, a
   stáhněte soubor `.apk`.
2. Otevřete ho. Android se zeptá, zda smí prohlížeč instalovat aplikace: povolte to. Může varovat,
   že vývojáře nezná; aplikace není v Google Play.
3. Povolte oznámení. To, které WIFILT stále ukazuje, drží spojení s rádiem i při zhasnutém displeji.
4. Projděte [SETUP](setup.md): značka, lokátor, adresa rádia, jméno a heslo.

**Rádio a telefon musí být v jedné síti.** Doma je to WiFi router. V terénu zapněte **hotspot
v telefonu** a IC-705 k němu připojte jako *Station*: telefonu tak zůstanou mobilní data pro
cluster a mapy.

## Ovládání

- **Stránky se otevírají jako záložky** nahoře, jakmile je jich víc; klepnutím na vybranou ji
  zavřete. Rádio ovládá v jednu chvíli jen jeden datový druh provozu, jako všude.
- **Zpět** se vrátí na předchozí stránku, pak zavře záložku a nakonec nechá aplikaci běžet na
  pozadí. Když rádio vysílá, nejdřív se zeptá.
- **Oznámení** říká, které rádio je připojené a zda přijímá nebo vysílá. **Stop TX and quit** ukončí
  všechno: rádio se odklíčuje a odhlásí. Totéž udělá odsunutí aplikace ze seznamu posledních.
- **QRPLog bez klávesnice:** během vysílání se vedle RUN objeví červené **STOP** (to, co na PC dělá
  Esc). Tlačítko **⋯** nabízí vlastní zprávu, zápis bez vysílání, smazání polí, statistiku a velikost
  písma deníku. Paletky se posouvají tahem za horní lištu a drží se nad vstupním řádkem.
- **Displej nezhasíná**, dokud je rádio připojené.
- **Soubory** se ukládají a otevírají běžným oknem Androidu.

> **Při vysílání nepoužívejte *Vynutit ukončení* v nastavení Androidu.** Aplikace pak skončí dřív,
> než to stihne rádiu říct: modulace zmizí, ale rádio zůstane zaklíčované. IC-705 to vzdá
> asi po minutě, nebo jakmile aplikaci znovu spustíte. Pojistkou je časový limit vysílání v rádiu: u IC-705
> (**SET → Function → Time-Out Timer**) ho aplikace po každém spuštění nastaví na 5 minut, je-li
> vypnutý nebo delší; u jiných rádií ho zapněte sami. U každého dálkového ovládání je to poslední pojistka.

## Zálohujte deník

**Odinstalování aplikace nebo smazání jejích dat deník nenávratně smaže.** Po prvním spojení proto
aplikace nabídne kopii do složky, kterou vyberete, a dál ji dělá sama:

- dvojice souborů na den, `WIFILT-log-<datum>.adi` (pro jakýkoli deník) a `.json`
  (se vším všudy ho načte [LOGSYNC](logsync.md)),
- za běhu aplikace se zhruba jednou za hodinu přepíší; drží se posledních 14 dnů.

Jinou složku, nebo složku po volbě *Never*, vyberete dlouhým podržením ikony WIFILT → **Log backup
folder**. Složka, kterou jiná aplikace kopíruje do cloudu, chrání i před ztrátou telefonu. Funguje
také [GIT LOG SYNC](qrplog.md#git-log-sync--paletka-).

## Aktualizace

![Okno aktualizace](../img/android-update.png)

Aplikace hledá novou verzi jednou denně a stáhne ji, když telefon nejede na mobilní data: vedle
připojeného rádia pomalu, při vysílání vůbec. V horní liště se pak objeví **`→ <revize> ✓`**.

- **Nainstaluje se, až aplikaci zavřete**, nikdy za běhu. Na Androidu 8 až 11 se systém musí zeptat;
  aplikace to nabídne při příštím spuštění.
- **Klepnutím na verzi v liště** zjistíte stav, nebo zvolíte **Install now**. Aplikace se zavře a
  spojení s rádiem skončí; deník i nastavení zůstanou. Hotovou instalaci ohlásí oznámení.
- **Poprvé** chce Android vědět, zda WIFILT vůbec smí instalovat aplikace: zapněte *Povolit z tohoto
  zdroje*, vraťte se a zvolte *Install now* znovu.
- **Settings** v témže okně: sama, jen upozornit, nebo vypnuto; také přes mobilní data.

Přijme se jen verze podepsaná autorem té nainstalované.

## Čím se liší od PC

| | |
|---|---|
| [WATCH](watch.md), [vzdálený přístup](setup.md#remote-access), VOACAP, local-trx | v aplikaci nejsou |
| Skutečné FSK (mód `RTTY` rádia) | jen příjem: telefon nemá FSK výstup. Vysílejte v `USB-D`, nebo přes zařízení TrxNet |
| DeepRTTY, DeepCW | jsou, ale potřebují rychlý telefon |
| Jiný WIFILT v síti | otevřete jeho adresu v prohlížeči telefonu, aplikace není potřeba |

## Když něco nefunguje

| | |
|---|---|
| Rádio se nepřipojí | je v téže síti? Není k němu připojený jiný program nebo telefon? Rádio obslouží jen jednoho |
| Odpojuje se při zhasnutém displeji | nastavení Androidu → Aplikace → WIFILT → Baterie → *Neomezeno* |
| Výpadky přijímaného audia | jděte blíž k přístupovému bodu; hotspot je slabší než router |
| Stránky vypadají rozbitě | aktualizujte v Google Play *Android System WebView* (a Chrome) |
| *not signed by the author of this app* | ten soubor není náš, nebo máte zkušební verzi; vezměte aplikaci z uvedené stránky |
