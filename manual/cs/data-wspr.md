# DATA → WSPR — maják a přijímač

**Adresa:** `/wspr.html` · [English](../en/data-wspr.md) · [Obsah manuálu](README.md)

WSPR vysílá vaši značku, lokátor a výkon ve dvouminutovém rámci malým výkonem a stanice po celém
světě hlásí, co slyší — tak zjistíte, zda je pásmo otevřené a zda anténa funguje. Stránka je
**maják** (audio vzniká v prohlížeči a jde síťovým audiem rádia) i **přijímač** (port `wsprd` z
WSJT-X, s volitelným odesíláním na wsprnet.org). Potřebuje rádio na ICOM-LAN a drží jedinou
session rádia jako ostatní stránky DATA (podnavigaci popisuje kapitola
[JS8Call](data-js8call.md#ovládací-prvky)).

> Spoty na snímcích jsou příklady dekódované ze simulovaného pásma.

![WSPR](../img/wspr-main.png)

## Ovládací prvky

1. **Lišta rádia** ([níže](#lišta-rádia)).
2. **Waterfall** — s ovládáním majáku a přijímače.
3. **TX SESSION** — co maják právě dělá.
4. **RX SPOTS** — co přijímač dekódoval.
5. **RX STATIONS MAP** — slyšené stanice podle azimutu a vzdálenosti.
6. **ACTIVITY** — co maják skutečně udělal, rámec po rámci.
7. **SETTINGS.**

Každá sbalená hlavička nese stav (`receiver off`, `0 sent · 0 missed`, `power unknown · TX not
enabled`…).

## Lišta rádia

![Lišta rádia](../img/wspr-radiobar.png)

1. **?** — nápověda k nastavení rádia.
2. **TRX · kmitočet** — klik otevře kmitočty WSPR; výběr pásma přeladí rádio. **Mimo kmitočet
   WSPR je tlačítko barevné a START TX se odmítne** (TUNE funguje dál).
3. **TIMETABLE** — [rozvrh vysílání](#rozvrh-vysílání); ukazuje aktivní nebo příští pásmo
   (`NO SCHEDULE`, `RX 40m`…).
4. **CAL PLAN** — kalibrace TX zisku pásmo × výkon (jako u [JS8](data-js8call.md#cal-plan)).
5. **Druh provozu.**
6. **Model rádia**, a počítadla *LAN drop · stall · fill*, jakmile se některé pohne (rostou-li
   při vysílání, viní je síť).
7. **Stav spojení.**
8. **AUD1** — zvukový kanál.
9. **Hodiny UTC**, 10. **Clock** — platná korekce (`clock +0 ms`, s GPS fixem IC-705
   `GPS ±0.1 s`).

## Sekce

### Vodopád, maják a přijímač

![Vodopád](../img/wspr-waterfall.png)

1. **Vodopád** — 500–2700 Hz s vyznačeným oknem WSPR 1400–1600 Hz; jen pro čtení. Dekódované
   stanice jsou popsané na svém kmitočtu. **100 / 200 / 400 / 800 %** zvětší kolem 1500 Hz.
2. **Audio** — přijímaná úroveň (dBFS).
3. **PTT** a 4. **Beacon** — záměrně dvě kontrolky: *maják vysílá a PTT je vypnuté* je
   skutečná porucha, jedna kontrolka by ji neukázala.
5. Stav **RX** — `recording 1:23`, `decoding 2/3`, `skip: own transmission`, `next cycle 0:35`,
   `waiting for audio`.
6. *(odpočet — se zapnutým START TX zelený mm:ss do dalšího rámce; během vysílání červený do
   konce. Celá stránka má při klíčování červený rámeček.)*
7. **RX** — přijímač zap/vyp; během záznamu se plní zeleně, při dekódování oranžově, šedě u
   přeskočeného cyklu (bublina řekne proč).
8. **START TX / STOP TX** — zapnout/vypnout maják: obrys = stojí, zelená = čeká na slot, červená
   = vysílá. Odmítne (a řekne proč) neznámé rádio, výkon nula nebo nad 10 W, neplatnou
   značku/lokátor, prázdný rozvrh, kmitočet mimo WSPR, chybějící *Enable radio TX*…
9. **TX TUNE** — klíčovat nosnou hned (kontrola antény, reference výkonu); změní se na **STOP
   TUNE**. **Vysílá** a kvůli tomu přeladí.

> **Maják nikdy neklíčuje nad 10 W**, ať rádio umí cokoli. Složenou značku nelze zakódovat (WSPR
> typ 1) — stránka to řekne místo vysílání.

### TX SESSION

![TX SESSION](../img/wspr-txsession.png)

1. **Další / aktuální slot** — `no slot scheduled`, příští rámec, nebo právě vysílaný.
2. **Průběh** dvouminutového rámce, **TX buffer** (audio ve frontě rádia; na nule se tón přeruší
   — `TX buffer underrun`) a **packets**.
3. **Power meter** — měřák rádia (0–255, ne watty).
4. **SWR** — podle rádia, během klíčování.
5. **TUNE ref** — špička měřáku výkonu při posledním TUNE na tomto pásmu a výkonu. Rámec
   odchýlený o > 20 % se zapíše jako *power unconfirmed*.

Se zapnutým RX se TX SESSION sama sbalí a během klíčování otevře.

### RX SPOTS

![RX SPOTS](../img/wspr-spots.png)

1. **UPLOAD** — odesílat spoty na **wsprnet.org** pod vaší značkou a lokátorem (výchozí vypnuto;
   oranžově, když nemůže: chybí značka/lokátor, není internet). Spoty mimo kmitočet a
   nerozluštěné hašované značky se nikdy neodesílají.
2. **Filtr** — značka nebo lokátor.
3. **COLUMNS** — skrývání sloupců; 4. **−** / 5. **+** — velikost písma.
6. **DT** — medián časové odchylky posledních 30 dekódů (blízko nuly = hodiny sedí). Při
   odchylce ≥ 0,8 s se objeví **SET CLOCK …**.
7. **Období** — `last ½ h` … `all (30 days)`; platí pro tabulku, mapu i SAVE.
8. **SAVE** — stáhne spoty jako `ALL_WSPR.TXT` (formát `wsprd`).
9. *(**APPEND TO FILE…** — jen kde prohlížeč dovolí stránce průběžně zapisovat do souboru, tj.
   nativní verze otevřená na `localhost`.)*
10. **Tabulka** — UTC, DT, MHz, Drift, Call, Locator, dBm, W, km (se šipkou azimutu), SNR (s
    měřákem), Up (`✓` odesláno, `…` čeká, `–` jen místně). Kliknutím na záhlaví se třídí. Drží se
    30 dní.

Přijímač poslouchá **tam, kde je rádio naladěné**, a sám nepřelaďuje (kromě RX položek rozvrhu).
Cyklus se přeskočí, když jste vysílali, pohnulo se ladění nebo přišlo < 100 s audia. Na pomalém
telefonu zapněte *Quick mode*.

### RX STATIONS MAP

![Mapa](../img/wspr-map.png)

1. **LOG** — logaritmická stupnice vzdálenosti.
2. *(legenda — barvy pásem, když období zahrnuje víc pásem)*
3. **Mapa** — jedna tečka na slyšenou stanici podle azimutu a vzdálenosti od vašeho lokátoru;
   bublina ukazuje nejlepší report, počet, poslední čas a pásma.

### ACTIVITY

![Aktivita](../img/wspr-activity.png)

1. **Rozsah** — 1 h, 6 h (výchozí), 24 h, 7 dní. Vedle legenda: **sent**, **power unconfirmed**,
   **missed before keying**, **broken on air**, **planned** (dutý); a odkazy na wspr.aprsinfo.com
   a wspr.rocks (kdo vás slyšel).
2. **Součty** — odesláno, nepotvrzeno, zmeškáno, přerušeno, plánováno.
3. *(řádek pásem — zúží mřížku na jedno pásmo)*
4. **Mřížka** — rámce jako kalendář příspěvků; buňka má barvu nejhoršího stavu. **Kliknutím na
   buňku** uvidíte každý rámec v ní i s důvodem, který firmware uvedl u každého selhání.

### SETTINGS

![Nastavení](../img/wspr-settings.png)

1. **My callsign**, 2. **My locator** — ze SETUP; WSPR posílá 4 znaky lokátoru (`JO70FD` → `JO70`).
3. **Power** — co hlásí rádio → co chcete (legální úrovně WSPR od 1% kroku rádia do 10 W; výchozí
   1 %). Nesoulad se zvýrazní, ale neblokuje. 4. **SET** — zapíše do rádia (vámi zvolenou
   úroveň znovu i při otevření stránky, nikdy uprostřed rámce). Dokud žádnou nezvolíte, otevření
   stránky výkon rádia nemění; 1 % nastaví až START a TX TUNE.
5. **TX audio gain** — 0,1–0,8, sdíleno s JS8; 6. **Kalibrace** — automatické měření (**vysílá**).
7. **Enable radio TX** — stejný hlavní vypínač a slib jako u JS8.
8. **Příjem** — *Subtract decoded signals* (zap), *Deeper candidate search*, *Wide window ±150 Hz*,
   *OSD for known callsigns* (zap), *Quick mode*.
9. **Clock correction** (ADVANCED; sdíleno s JS8, pro každé zařízení), 10. **Radio** — `auto`,
   nebo vynutit model. Pod ADVANCED jsou i **TUNE power references** s **Clear**.

### Rozvrh vysílání

![Rozvrh](../img/wspr-schedule.png)

24hodinový plán UTC, na kterých pásmech vysílat — a na kterých poslouchat. Skládá se ze **změn
sekvence**: na půlhodinové hranici začne seřazený seznam pásem a běží do další změny. Každá
položka je jeden dvouminutový rámec, **add TX** (vysílat) nebo **add RX** (poslouchat).

1. **+ CHANGE** — přidat změnu sekvence.
2. *(**UNDO** — vrátit poslední úpravu, je-li co)*
3. **CLEAR** — odstranit všechny změny.
4. **CLOSE.**
5. **Seznam sekvencí.**
6. **Náhled** — co rozvrh odvysílá v příštích šesti hodinách po dvou minutách (poslechové rámce
   zeleně).

Pravidla: jedno pásmo → nejvýš každý třetí rámec (žádné zahlcení); dvě pásma se střídají; **tři a
více pásem mohou vysílat nepřetržitě**, každé pásmo čeká ≥ 6 minut. RX položky přelaďují jen se
zapnutým RX; TX položky klíčují jen při běžícím START TX. Pokud přeladění opakovaně nestihnou
termín, plánovač po změně pásma nechá rámec prázdný (`pacing reduced`).

**Příklad:** `06:00` 40 m, 30 m, 20 m · `10:00` 20, 17, 15, 10 m · `18:00` 40 m, 80 m · `23:00`
160 m · `02:00` 80 m RX, 40 m RX, 30 m TX.
