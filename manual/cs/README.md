# WIFILT — Uživatelský manuál po stránkách

[English](../en/README.md) · [Úvod manuálu](../README.md)

WIFILT je webové rozhraní pro transceivery Icom v síti (ICOM-LAN) a přes **local-trx** prakticky
pro jakékoli rádio připojené k PC: závodní deník, DX cluster, digitální druhy provozu JS8Call,
RTTY, JTTY, WSPR, Mercury a OHF a nastavení stanice — vše v prohlížeči. Běží na krabičce RemoteQTH s
ESP32, na linuxovém PC, na Raspberry Pi i ve Windows.

Každá stránka rozhraní má zde vlastní kapitolu. Kapitola začíná snímkem obrazovky s **očíslovanými**
ovládacími prvky; seznam pod ním vysvětluje každé číslo a jak ho používat. Paletky, dialogy a
sbalované sekce jsou podkapitoly s vlastním očíslovaným snímkem.

> Snímky jsou z linuxové verze, pořízené na dvou simulovaných stanicích, které se navzájem slyší —
> nic se nevysílalo; značky, zprávy a spoty jsou jen příklady. Soukromé údaje (MAC adresa, hesla,
> klíče, adresa VPN) jsou zamaskované nebo vymyšlené. Popisky rozhraní jsou anglicky, tak jak je uvidíte na obrazovce.
> Úplná referenční příručka se všemi podrobnostmi a důvody chování je
> [SOFTWARE.md](../../SOFTWARE.md) (anglicky).

## Obsah

| Stránka | Adresa | Kapitola |
|---|---|---|
| Navigační lišta | každá stránka | [níže](#navigační-lišta) |
| **QRPLog** — deník | `/log` | [qrplog.md](qrplog.md) |
| **DXC** — DX cluster | `/dxc.html` | [dxc.md](dxc.md) |
| **DATA → JS8Call-ICOM** | `/data` | [data-js8call.md](data-js8call.md) |
| **DATA → RTTY-ICOM** | `/rtty.html` | [data-rtty.md](data-rtty.md) |
| **DATA → JTTY** | `/jtty.html` | [data-jtty.md](data-jtty.md) |
| **DATA → WSPR** | `/wspr.html` | [data-wspr.md](data-wspr.md) |
| **DATA → Mercury** | `/mercury.html` | [data-mercury.md](data-mercury.md) |
| **DATA → OHF** | `/ohf.html` | [data-ohf.md](data-ohf.md) |
| **DATA → TIME** — UTC z časového vysílače (PC, RPi, Android) | `/time.html` | [data-time.md](data-time.md) |
| **SETUP** — nastavení | `/setup` | [setup.md](setup.md) |
| **LOGSYNC** — záloha, import, synchronizace | `/datasync` | [logsync.md](logsync.md) |
| **BD** — pásmový dekodér (HW rev 04) | `/bd` | [bd.md](bd.md) |
| **UPDATE** — aktualizace z webu (PC, RPi) | `/update.html` | [update.md](update.md) |
| **WATCH** — diváci datových stránek (PC, RPi) | `/watch.html` | [watch.md](watch.md) |
| **LCD OI3 — menu RPI** | Open Interface III | [oi3-lcd.md](oi3-lcd.md) |
| **Aplikace pro Android** — instalace, záloha deníku, aktualizace | telefon, tablet | [android.md](android.md) |

## Navigační lišta

![Navigační lišta](../img/nav-bar.png)

1. **Logo** — otevře panel *O aplikaci* (odkazy na projekt a RemoteQTH):

   ![O aplikaci](../img/nav-about.png)

2. **QRPLog** — [deník](qrplog.md).
3. **DXC** — [DX cluster](dxc.md). V QRPLogu rozdělí stránku; z ostatních stránek se otevře ve
   vlastním okně 600×750.
4. **DATA** — digitální druhy provozu ([JS8Call](data-js8call.md), [RTTY](data-rtty.md),
   [JTTY](data-jtty.md), [WSPR](data-wspr.md), [Mercury](data-mercury.md), [OHF](data-ohf.md), [TIME](data-time.md)), vybírané ve vlastní
   podnavigaci stránky. Rádio smí v jednu chvíli ovládat jen jeden z nich.
   **SWR** vedle ní otevře [měření SWR](#swr--anténa-přes-celé-pásmo).
5. **SETUP** — [nastavení](setup.md); vede i na [LOGSYNC](logsync.md). Na desce s
   [pásmovým dekodérem](bd.md) následuje záložka **BD**.
6. **Stavový roh** — zprava: verze firmware (`FW 20261208`); **síla WiFi** v dBm (červeně od
   −70 dBm; na PC/RPi vlastní WiFi počítače s označením `PC` / `RPI`, na kabelu chybí);
   **červené `RPI`** — i na kabelu — když má Raspberry Pi nainstalovanou ochranu proti výpadku
   napájení, ale SD karta je **odemčená** (zapisovatelná; vysvětlení po najetí myší, zamyká se v
   konzoli `sudo fslock lock`);
   **VPN · n**, když je stanice ve své [VPN pro vzdálený přístup](setup.md#remote-access) s n
   dalšími zařízeními (červené **VPN ✕**, když supernode neodpovídá); oranžové
   **`→ <verze> ▲`**, když existuje novější firmware (odkaz na instalátor, na PC/RPi na
   [stránku aktualizace](update.md)); u rádia s GPS (IC-705) lokátor **`GPS JO60WC`** — kliknutím
   se otevře panel s úplnou polohou, MGRS, výškou, rychlostí a stářím fixu. Červené **OFFLINE**
   znamená, že prohlížeč ztratil spojení s interfejsem.

## SWR — anténa přes celé pásmo

![Paletka SWR](../img/swr-palette.png)

**SWR** v navigační liště otevře na kterékoli stránce plovoucí paletku (posouvá se za hlavičku).
**Measure SWR** vysílá nosnou postupně na kmitočtech přes celé pásmo, na kterém rádio stojí, čte
SWR metr samotného rádia a kreslí křivku.

- **Vysílá se po celém pásmu.** Nejdřív poslouchejte a berte ohled na ostatní. Jeden bod je
  zaklíčovaný nejvýš asi dvě sekundy, obvykle několik desetin. **STOP**, `Esc` nebo zavření
  paletky měření hned ukončí.
- **Zeleně** je SWR pod 1,5, **oranžově s vyplněnou plochou** nad 1,5. Kmitočty, kde křivka hranici
  1,5 protíná, jsou na stupnici tučně; řádek nad grafem uvádí minimum a rozsah pod 1,5. Jednotlivé
  hodnoty ukáže najetí myší.
- **Body si měření volí samo**, asi 25–60: třináct přes celé pásmo, potom jemněji tam, kde je SWR
  pod 1,5, kolem minima a v místech, kde 1,5 protíná.
- **Výkon** je standardně 10 % a nikdy ne větší, než na jaký bylo rádio nastavené. U stowattových
  rádií ICOM pro přesný údaj žádá aspoň 30 W: vypadá-li SWR při 10 % podezřele nízké, zvolte 30 %.
- **Nastavení rádia se jen půjčí**: RTTY, snížený výkon, vypnutý anténní tuner, split a ∂TX. Rádio
  je musí potvrdit před první nosnou a na konci se vrátí zpět, i když prohlížeč spadne. Hlásí-li
  paletka **CHECK THE RADIO**, vrácení se nepodařilo ověřit.
- Potřebuje rádio s plným CAT: ICOM LAN, CI-V na TRX1 nebo local-trx. Na stránkách DATA je to rádio na LAN,
  jinde TRX1. Nespustí se, když rádio vysílá, během datového spojení ani s
  [koncovým stupněm](qrplog.md) v OPERATE.
- Okraje pásma se řídí regionem IARU podle vašeho lokátoru. Kde rádio odmítne vysílat, bod není.
  Poslední výsledek každého pásma zůstává v prohlížeči.

## Kde WIFILT běží

| | Krabička ESP32 | Linux PC / Raspberry Pi | Windows | [Android](android.md) |
|---|---|---|---|---|
| Rádia přes ICOM-LAN, CI-V, TrxNet | ano | ano | ano | ICOM-LAN, TrxNet |
| Jakékoli rádio přes **local-trx** | (local-trx na PC) | ano | ano | (local-trx na PC) |
| Aktualizace z webu ([UPDATE](update.md)) | webový instalátor | ano | ano | sama |
| [WATCH](watch.md), [Vzdálený přístup](setup.md#remote-access) | ne | ano (VPN: Linux) | WATCH ano | ne |
| VOACAP v DXC a QRPLogu, dekodér DeepRTTY, [paletka CW](qrplog.md#paletka-cw-deepcw) (DeepCW) | ne | ano | DeepRTTY, paletka CW | DeepRTTY, paletka CW |
| [BD](bd.md) pásmový dekodér | HW rev 04 | ne | ne | ne |

### local-trx

**local-trx** je malý program na PC (nebo na Raspberry Pi), díky kterému se jakékoli rádio tváří
jako Icom v síti: audio bere ze zvukové karty rádia (USB), CAT přes hamlib (nebo TrxNet) a PTT/CW/FSK
přes sériový adaptér. V [SETUP → Rádio](setup.md#krok-3--rádio) zaškrtnete u slotu ICOM-LAN
**LOCAL-TRX**; vlastní nastavovací stránka local-trx je na portu **8765** daného počítače. S
Kenwoodem TS-480 umí nahradit i čelní panel rádia ([paletka TS480](qrplog.md#paletka-ts480)). Na
Raspberry Pi vše připraví průvodce `pi-setup` a [Open Interface III](oi3-lcd.md) může na svém LCD
ukazovat stav Pi.

## Co je uloženo kde

| Úložiště | Obsah | Přežije aktualizaci firmware | Přežije smazání dat prohlížeče |
|---|---|---|---|
| NVS (`eeprom`) | WiFi, značka, lokátor, přihlášení k rádiu, cluster, TrxNet | ano | ano |
| konfigurační oddíl (`config`) | sloty rádií, nastavení LOG, kalibrace TX zisku, makra, profil stanice JS8, GIT LOG SYNC | ano | ano |
| **prohlížeč** | **váš deník** | ano | **ne — ztracen natrvalo** |

Deník zálohujte přes [GIT LOG SYNC](qrplog.md#git-log-sync--paletka-) nebo [LOGSYNC](logsync.md).
Před aktualizací si stáhněte konfiguraci (SETUP → *Download config*).

## Bezpečnost vysílání

Tyto funkce klíčují vysílač, některé i bez toho, abyste v tu chvíli cokoli mačkali: kalibrace TX
audia a **CAL PLAN**, **maják WSPR**, **heartbeaty** JS8, **automatické odpovědi**, **Repeat
CQ** a **SEND LATER**, **TUNE** na stránkách DATA, **Mercury** (volání, CQ, přenosy, odpovědi v
LISTEN), vysílání RTTY/JTTY, **makra QRPLogu** (Enter), **TUNE/TUNE+ koncového stupně**,
měření **SWR**.

- **Enable radio TX** (SETTINGS stránky JS8 / WSPR) je hlavní vypínač; vypnutý = žádná funkce
  DATA nevysílá.
- **Bezobslužný provoz potřebuje živý prohlížeč** — zavřete stránku a vysílání skončí.
- **Jedno rádio, jeden operátor** — rádio drží jen jedna stránka DATA; nic si session nevezme
  samo.
- **Maják WSPR nikdy neklíčuje nad 10 W.**
- Nevysílá: hlášení IP adresy v CW (jen příposlech) a APRS-IS brána (jen internet).
