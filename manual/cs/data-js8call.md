# DATA → JS8Call-ICOM

**Adresa:** `/data` · [English](../en/data-js8call.md) · [Obsah manuálu](README.md)

Úplná stanice JS8 v záložce prohlížeče: síťové audio rádia slouží jako zvuková karta, dekodér a
kodér běží v záložce (WebAssembly), interfejs klíčuje a ovládá CAT. **Potřebuje rádio na
ICOM-LAN** (nebo local-trx); CI-V a TrxNet audio nepřenášejí.

> Stanice a zprávy na snímcích jsou příklady ze simulovaného pásma.

![JS8Call-ICOM](../img/data-js8-main.png)

## Ovládací prvky

1. **JS8Call-ICOM**, 2. **RTTY-ICOM**, 3. **JTTY**, 4. **WSPR**, 5. **Mercury** — druhy provozu
   DATA ([RTTY](data-rtty.md), [JTTY](data-jtty.md), [WSPR](data-wspr.md),
   [Mercury](data-mercury.md)). **Rádio smí v jednu chvíli držet jen jeden z nich.**
6. **OHF** — druh provozu [OHF](data-ohf.md). S TS-480 za local-trx za ním následuje tlačítko
   **TS480** (na snímku není): malá paletka s **⏻ ON/OFF**, kmitočtem a druhem provozu z
   displeje rádia, polem kmitočtu (`14074` kHz, `14.074` MHz) s **SET**, tlačítky druhu provozu
   **LSB USB CW FSK FM AM** a **expand** (celý přední panel). Tečka zelená = rádio zapnuté,
   šedá = vypnuté, červená = kabel panelu mlčí.
7. **Lišta rádia** — kmitočet, rozvrh, kalibrace, druh provozu, výkon, spojení, hodiny
   ([níže](#lišta-rádia)).
8. **Waterfall**, 9. **TX SESSION**, 10. **Recent traffic**, 11. **Stations**, 12. **MSG BOX**,
    13. **Stations map**, 14. **TELEMETRY**, 15. **SETTINGS**, 16. **Timing and diagnostics** —
    sekce popsané níže. Každá se dá sbalit; sbalená hlavička stále nese stav (např.
    `0 messages`, `1 NEW`), takže za sbalením se nic důležitého neskryje.

**Rozvržení stránek DATA.** Na PC stojí sekce vedle sebe ve sloupcích; ty vpravo sdílejí jedno
místo a přepínají se **záložkami**. **Sekci přetáhnete za hlavičku** do jiného sloupce nebo
pořadí — prohlížeč si to zapamatuje a **Reset layout** (objeví se, jakmile něco přesunete) vrátí
původní stav. Na tabletu jsou sekce pod sebou a na telefonu mezi nimi přepíná lišta dole.

**Jedna živá stránka na stanici.** Otevřená podruhé (jiná záložka nebo zařízení) ukáže *The radio
is driven from somewhere else*, řekne kde a nabídne **TAKE THE SESSION OVER HERE** a **WATCH
WITHOUT TAKING OVER** ([WATCH](watch.md)). Nic si session nevezme samo. Během načítání modemu se
ukazuje *Loading JS8Call-ICOM modem* s procenty (při chybě **RETRY**).

**Jednou na rádiu** (názvy menu IC-705; **?** ukáže váš model): `MOD Input → DATA MOD` = **WLAN**
(jinak PTT funguje, ale nejde výkon), `WLAN MOD Level` asi **25 %**, druh provozu **USB-D**.

## Lišta rádia

![Lišta rádia](../img/data-js8-radiobar.png)

1. **?** — nápověda k nastavení vašeho rádia ([níže](#nápověda-k-rádiu-)). Poprvé se otevře
   sama, a také když druh provozu není USB-D ani USB.
2. **TRX · kmitočet** — slot ICOM-LAN a kmitočet; tečka říká, zda rádio odpovídá. Kliknutím
   otevřete [volací kmitočty](#volací-kmitočty). Barevné, když kmitočet není přesně některý z
   předvoleb JS8.
3. **TIMETABLE** — 24hodinový [rozvrh kmitočtů](#rozvrh-kmitočtů).
4. **CAL PLAN** — matice [kalibrace TX zisku](#cal-plan) pásmo × výkon; červená, když nic
   není zkalibrováno nebo pásmo nebylo nikdy změřeno.
5. **Druh provozu** rádia.
6. **Výkon** — RF výkon jako sloupec a ve wattech.
7. **Stav spojení** — `LOADING`, `RX WAIT` (připojeno, audio zatím ne), `RX LIVE` (audio teče),
   `TX`, nebo červené `OFFLINE` s **Reconnect**.
8. **Stanice** — vaše značka a lokátor (ze SETUP → Identity).
9. **Hodiny UTC.**
10. **Kontrola hodin** — stav časování (`unchecked`, odchylka). JS8 potřebuje hodiny s přesností
    asi na sekundu; viz [Časování](#timing-and-diagnostics).

Když přijde zpráva pro vás, celá lišta zčervená s **`✉ NEW MSG · <značka>`** a začátkem textu;
kliknutí otevře MSG BOX (zpráva zůstane nepřečtená, dokud na ni neklepnete).

### Volací kmitočty

![Volací kmitočty](../img/data-js8-freqmenu.png)

Standardní kmitočty JS8 pro jednotlivá pásma. Kliknutí přeladí rádio a nastaví USB-D.

### Rozvrh kmitočtů

![Rozvrh](../img/data-js8-timetable.png)

1. **OFF / ON** — zapnout či vypnout rozvrh.
2. **Clear** — vymazat ho.
3. **CLOSE** — zavřít panel.
4. **Mřížka** — 24 hodin po půlhodinách; kliknutím na buňku zvolíte pásmo. Prázdné buňky
   rádio nechají být. Změna nikdy neproběhne během vysílání.

Dvě buňky nesou čas **východu** (☀↑, žlutě) a **západu slunce** (☀↓, oranžově) v UTC, spočítaný na
dnešek z lokátoru stanice (SETUP → Identity); řádek pod mřížkou je opakuje. Jen ukazují, kdy
přechází šedá zóna, rádio nepřelaďují. Bez lokátoru se značky nezobrazí.

### CAL PLAN

![CAL PLAN](../img/data-js8-calplan.png)

Kalibrace TX audio zisku pro celou matici najednou: **řádky = pásma** (**ADD BAND**), **sloupce
= výkony** (**ADD POWER**), každá zaškrtnutá buňka je jedno měření. **RUN** přeladí rádio,
nastaví výkon a pro každou chybějící buňku klíčuje nosnou — **před každým přeladěním se zeptá na
anténu** a bez odpovědi nepokračuje; **RE-MEASURE ALL** změří vše znovu. Na buňku lze kliknout a
změřit ji hned. Jedna kalibrace slouží JS8, WSPR i RTTY (USB-D); plán ukazuje, jaké výkony vaše
druhy provozu používají. Vyžaduje *Enable radio TX*.

> **CAL PLAN vysílá** — opakovaně nosnou na výkonech z plánu.

### Nápověda k rádiu (?)

![Nápověda k rádiu](../img/data-js8-help.png)

Nastavení menu pro zvolené rádio (IC-705, IC-7300MK2, IC-7610, IC-9700, IC-7760, LOCAL-TRX,
Other Icom); rozpoznané je označené tečkou. Pro local-trx provede vlastním nastavením local-trx,
datovým režimem a nastavením úrovně TX přes CAL PLAN nebo ručně pomocí TUNE.

## Sekce

### Waterfall

![Vodopád](../img/data-js8-waterfall.png)

1. **Vodopád** — 500–2700 Hz; vodorovné čáry značí hranice slotů JS8. **Kliknutí** tam nastaví
   váš TX kmitočet; najetí myší ukáže náhled a nad kmitočty značky nedávno slyšených stanic
   (nejnovější bílé, stárnutím tmavnou).
2. **Měřič slotu** — submód a délka slotu (`A 15 s`) s plnícím se sloupcem.
3. **TX speed** — `AUTO`, nebo pevný submód `A` (15 s), `B`, `C`, `E` (pomalý), `I` (rychlý).
4. **TX offset** — váš vysílací kmitočet, 500–2700 Hz.
5. **Audio** — přijímaná úroveň v dBFS. Na prázdném pásmu mířte na asi **−40 dBFS** (zelená
   −60 … −20); nastavuje se v rádiu **RF Gain**, P.AMP/ATT a AGC (nikdy AGC OFF) — síťové audio
   vlastní regulaci nemá.
6. **GPS** (jen u rádia hlásícího GPS, např. IC-705) — maják polohy do APRS-IS; během sledování
   svítí červeně.
7. **HB** — odvysílat teď jeden heartbeat na TX kmitočtu.
8. **TUNE** — klíčovat stálý tón na TX kmitočtu; během nosné se změní na **STOP**.

Je-li jedinou překážkou *Enable radio TX*, jsou HB/TUNE ztlumené, ale na klik odpoví *Nothing was
sent: radio TX is not enabled* s **GO TO SETTING**. Jiné důvody (běží kalibrace, spojení offline,
špatný druh provozu, načítá se modem, hodiny nezamčené…) je zašedí — bublina vypíše důvody.

### TX SESSION

![TX SESSION](../img/data-js8-txsession.png)

Rozhovor s jednou stanicí.

1. **Stanice a stav** — vybraná stanice a stav výměny.
2. **LOG QSO** — zapsat spojení (zapíše se i **samo** po oboustranné výměně SNR) do zvláštního
   deníku `<datum>-JS8CALL`, druh provozu `JS8`. Pak se změní na **VIEW LOG**. Když něco čeká na
   odeslání, objeví se zde ukazatel fronty a **ABORT** zastaví běžící vysílání.
3. *(ABORT se zde objeví během vysílání.)*
4. **Vlákno** — zprávy s touto stanicí.
5. **Recipient** — klikněte na značku kdekoli na stránce, nebo ji napište.
6. **×** — vymazat adresáta.
7. **Message** — text; **Enter odešle**.
8. **▾** — [předvolené zprávy](#předvolené-zprávy).
9. **SEND LATER** — neodesílat hned: uložit zprávu do MSG BOX a odeslat ji, až se objeví adresát
   (nebo stanice, která ho slyší). Až 120 znaků, jen značky.
10. *(Trasy — pod polem, jakmile je zadán adresát:)* stanice, které slyšíte a které prokazatelně
    slyší adresáta, s **DIRECT** jako první. Každý řádek ukazuje **me** (váš report od nich),
    **hears** (jejich report od adresáta), **back**, **hears me** a stáří (oranžově přes 30 min).
    Kliknutí na řádek trasu **aktivuje** — Enter pak pošle zprávu jako poštu přes tuto stanici
    (`MSG TO:<adresát>`) a MSG BOX ukáže **via OK2ABC**, jakmile stanice potvrdí uložení.

### Předvolené zprávy

![Předvolby](../img/data-js8-presets.png)

Standardní provoz JS8 bez psaní: **CQ CQ CQ**, **SNR ±nn**, **SNR?**, **HW CPY?**, **QSL?**,
**GRID?**, **INFO?** / **INFO …**, **STATUS?**, **HEARING?**, **RR**, **FB**, **QSL**, **AGN?**,
**YES** / **NO**, **TU**, **DIT DIT**, **73**, **SK**, a **@APRSIS**, který otevře sestavovač
příkazů: **GRID** (maják lokátoru do APRS-IS) nebo **CMD** (text do APRS-IS — e-mail, SMS, zpráva
značce) s přesnou syntaxí, kterou brány vyžadují.

### Recent traffic

![Provoz](../img/data-js8-traffic.png)

1. **Řádek filtrů** — zároveň **histogram obsazenosti pásma** (všechny proužky na sobě);
   **CLEAR** na jeho pravém konci seznam vyprázdní.
2. **5 min** — jen posledních pět minut.
3. **ALL** — vše.
4. **MYCALL** — jen provoz s vaší značkou.
5. **TX** — jen vaše vysílání.
6. **HIDE …** — každý stisk skryje jeden sloupec údajů (`HIDE Hz` → `SPD` → `SNR` → `TIME` →
   `SHOW ALL`); hodí se na telefonu.
7. **Seznam** — vše dekódované, nejnovější dole. Pod každým řádkem je šedý proužek na místě, kde
   stanice leží na ose vodopádu, takže stopu a její text spárujete okem. Každý řádek uvádí report,
   s nímž byl dekódován. Značka už navázaná na tomto pásmu je tlumenější. Vaše vysílání ukazují
   `TX prebuffering` / `TX completed` / `TX fault` (s **RESEND**). Řádek pro vás, na který
   nepřišla automatická odpověď, nese `NO REPLY · důvod`.

### Stations

![Stanice](../img/data-js8-stations.png)

1. **GROUPS** — [paletka skupin](#skupiny).
2. **Tabulka** — Call (klik = výběr v TX SESSION), DXCC, SNR, Hz, Speed, kkm (směr a vzdálenost),
   Last. Kliknutím na záhlaví se třídí. **⏸** = automatické odpovědi této stanici pozastaveny.
   Stanice z blokovaných DXCC se nikde neobjeví.

### Skupiny

![Skupiny](../img/data-js8-groups.png)

Kliknutím na jméno se do skupiny přidáte nebo z ní vystoupíte; `@ALLCALL` a `@HB` jsou vždy.
Napište `@VLASTNI` a **ADD** pro vlastní skupinu — nestandardní jméno stojí na každou zprávu jeden
rámec navíc (~15 s).

### MSG BOX

![MSG BOX](../img/data-js8-msgbox.png)

Pošta typu ulož-a-předej oběma směry.

1. **ALL / FOR ME / WAITING / HELD** — vše, pošta pro vás, vaše pošta čekající na adresáta, pošta
   držená zde pro jiné stanice.
2. **QUERY MSGS** — zeptat se vybrané stanice, zda pro vás drží poštu.
3. **Refresh** — znovu načíst schránku.
4. **Tabulka** — `ID · State · Station · Message · Age`; tlačítka řádku **FETCH**, **ASK**,
   **REPLY**, **DEL** podle druhu řádku. Stav vlastní zprávy: `waiting`, `waiting for OK2ABC`
   (připíchnuto), `via OK2ABC` (potvrzeně uloženo). Kliknutí na zprávu ji označí jako přečtenou.

### Stations map

![Mapa stanic](../img/data-js8-map.png)

1. **LINKS** — zelené šipky mezi cizími stanicemi: kdo koho slyší za posledních 60 min.
2. **LOG** — logaritmická stupnice vzdálenosti s dekádovými kružnicemi (10, 100, 1000,
   10 000 km), aby blízké stanice nesplynuly v jednu tečku.
3. **Mapa** — stanice podle lokátoru. **Červená tečka** = reagovala na vaše vysílání (důkaz, že
   vás tam slyšeli); **dutý kroužek** = zmíněná jinými, zde nikdy nedekódovaná.

### TELEMETRY

![Telemetrie](../img/data-js8-telemetry.png)

Vysílá údaje zařízení TrxNet ve vaší LAN (meteostanice, zesilovač…) jako zprávy JS8.

1. **Úlohy** — každá úloha: **Name** (≤ 6 znaků, jméno jejího štítku v hlavičce), **Send to**
   (značka nebo skupina; nestandardní skupina stojí rámec navíc), **Every** (nejméně 60 min) a
   řádky hodnot (popisek, jednotka, desetinná místa): např. `TEMP 21.3C HUM 55%`.
2. **+ Add job.**
3. **TrxNet sources** — vyberte zařízení a klikáním přidejte údaje, které publikuje.

Úloha, jejíž zpráva by říkala totéž co minule, mlčí; údaj, jehož zdroj umlkl, ze zprávy vypadne.

### SETTINGS

![Nastavení](../img/data-js8-settings.png)

1. **Štítky v hlavičce** — **TX**, **AUTO**, **CQ**, **HB**, **ACK**, **IGATE**: aktivní funkce a
   zároveň vypínače. TX se zapne až **druhým** klepnutím (`TX?`). Štítek, který teď nemůže
   fungovat, otevře SETTINGS u toho, co chybí. Všechny kromě IGATE jsou šedé, dokud je *Enable
   radio TX* vypnuté.
2. **My callsign / My grid / Radio** — jen zobrazení, mění se v SETUP.
3. **TRX RF power** (%) a 4. **SET** — zapíše se do rádia při otevření stránky a po obnovení
   spojení (vyžaduje *Enable radio TX*); otočení knoflíkem na rádiu to zastaví do dalšího SET.
5. **TX audio gain** — 0,1–0,8; řádek pod ním říká, co platí (kalibrace pro toto pásmo a výkon,
   nebo ruční hodnota). Sdíleno s WSPR.
6. **Automatic TX gain** — **START CALIBRATION**: až 20 s nosné, audio se zvyšuje, dokud ALC
   nezačne zabírat. **Vysílá.**
7. **Enable radio TX** — **hlavní vypínač** se slibem *„I will use safe RF power and a suitable
   load/antenna."* Vypnutý = nic nevysílá (HB, TUNE, automatické odpovědi, heartbeaty, CQ,
   kalibrace).
8. **INFO answer** — až 40 znaků (`50W VERT`).
9. **STATUS answer** — co stanice odpoví na `STATUS?`.
10. **Answer queries automatically** — **zapíná bezobslužný provoz** (odpovědi na SNR?, GRID?,
    INFO?, STATUS?, HEARING?, AGN?; heartbeaty a předávání). Vypnuté = odpovědi jdou do schránky
    k ručnímu odeslání.
11. **Unattended for** — 1, 6, 12, 24 nebo 168 h (jen délka; odpočítává se).
12. **Beep on a call to me** — krátký tón (místní, výchozí vypnuto).
13. **Repeat CQ** — CQ v intervalu; běží i bez zapnutého bezobslužného provozu.
14. **My groups** — [paletka skupin](#skupiny).
15. **Send heartbeats**, 16. **Heartbeat every** (výchozí 60 min; náhodný kmitočet 500–1000 Hz;
    jen submódy E, A, B), 17. **Acknowledge heartbeats** (`HEARTBEAT SNR`).
18. **Gate @APRSIS to the internet** — přenášet provoz @APRSIS jiných stanic do APRS-IS pod vaší
    značkou (nic se nevysílá); výchozí vypnuto. 19. **APRS-IS callsign** (s vlastním SSID),
    20. **APRS-IS passcode** (musí odpovídat značce), 21. **APRS-IS server**.
22. **Follow detected speed** — vysílat submódem stanice, se kterou pracujete.
23. **Clock correction** (ms, pro každé zařízení zvlášť) a 24. **Auto timing** (korekce hodin z
    dekódovaného provozu).
25. **Restore defaults.**
26. **Forget station history** — historie stanic používaná pro trasy a hodnocení.

Provozní profil (heartbeat, skupiny, rozvrh, výkon, APRS brána) je **sdílený**: je uložen v
interfejsu a používá ho každý prohlížeč, který otevře DATA. **SAVE THESE TO THE STATION** se
objeví, jen dokud interfejs profil ještě nemá.

### Timing and diagnostics

![Časování](../img/data-js8-timing.png)

1. **Diagnostika** — audio WebSocket, doby odezvy, stav hodin s **Confirm synchronized** a
   **Reset**, pakety, souvislost audia, dekódovací okna a dekódy. První místo, kam se podívat,
   když se nic nedekóduje.

## Bezobslužný provoz stručně

1. SETTINGS → **Enable radio TX**.
2. **Answer queries automatically** + **Unattended for** — zapne stanici (také ze
   [SETUP → Remote management](setup.md#remote-management-of-js8-unattended-operation)).
3. Podle potřeby **Send heartbeats**.
4. **Nechte stránku otevřenou a viditelnou** — interfejs vyžaduje heartbeat od stránky; zavřením
   prohlížeče vysílání skončí.

## Řešení potíží

| Příznak | Řešení |
|---|---|
| PTT funguje, výkon nejde | `MOD Input` rádia není `WLAN` (LAN). |
| *Loading … 0 %* se nehýbe | stiskněte **RETRY**. |
| `TX buffer underrun` | síť nestíhá — tablet blíž k přístupovému bodu. |
| Nic nejde přes hotspot z Androidu | izolace klientů rozbije audio cestu; použijte běžný router. |
| `not calibrated for 20m @10%` | spusťte **CAL PLAN**, nebo přijměte ruční zisk. |
| PC: prázdný deník, banner *port 8080 this time* | program ztratil oprávnění k portu 80; `sudo setcap cap_net_bind_service,cap_sys_time=+ep <wifilt>` a restart. |
