# DXC — DX cluster

**Adresa:** `/dxc.html` · [English](../en/dxc.md) · [Obsah manuálu](README.md)

Klient DX clusteru. Ze všech stránek kromě QRPLogu otevře záložka **DXC** cluster ve vlastním
okně 600×750, aby mohl stát vedle deníku; v QRPLogu stejná záložka stránku rozdělí
([DXC vedle deníku](qrplog.md#dxc-vedle-deníku)). Adresa a port clusteru se nastavují v
[SETUP → DX Cluster](setup.md#dx-cluster); klient se přihlašuje značkou z *Identity*.

![DX cluster](../img/dxc-main.png)

## Ovládací prvky

1. **UTC** — čas spotu (při potlačení opakování čas posledního zaslechnutí stanice).
2. **kHz** — kmitočet spotu. **Kliknutím** přeladíte **TRX1**, **prostředním tlačítkem**
   TRX2, **pravým** TRX3 (jsou-li nastavené). Značka se vloží do *Call* v QRPLogu a deník se
   přepne do S&P. Tlačítko v záhlaví otevře [filtr pásem](#filtr-pásem-khz).
3. **DX** — spotovaná značka; kliknutím se otevře hledání Google. Záhlaví: [filtr DX](#filtr-dx).
4. **km** — vzdálenost od vašeho lokátoru, šipka ukazuje azimut. Záhlaví:
   [filtr vzdálenosti](#filtr-vzdálenosti-km).
5. **Spotter** — kdo spot poslal (při potlačení opakování skimmer, který stanici slyšel
   nejlépe). Záhlaví: [filtr kontinentu spottera](#filtr-kontinentu-spottera).
6. **Type** — `CQ`, `DE` nebo prázdné. Záhlaví: [filtr typu](#filtr-typu).
7. **Mode** — `CW`, `RTTY`, `FT8`… ze spotu; buňka datového módu je podbarvená jeho barvou jako
   v DX clusteru IonoSpotteru (CW a BEACON bez barvy). Záhlaví: [filtr druhu provozu](#filtr-druhu-provozu).
8. **dB** — report jako malý sloupec. Záhlaví: [filtr dB](#filtr-db).
9. **×** — kolik spotů řádek zastupuje. Záhlaví: [potlačení opakování](#potlačení-opakování-).
10. **WPM** — rychlost CW, u RTTY baudy.
11. **Info** — komentář spotu (a dále vpravo **Raw**, nerozebraný řádek).
12. **Ikona VOACAP** (jen Linux PC a Raspberry Pi) — otevře
    [předpověď šíření](#voacap--paletka-šíření) pro zemi spotu.
13. **WS** — WebSocket mezi stránkou a interfejsem. `WS↗` = spojení drží jiná instance DXC
    (rozdělená stránka nebo okno) a přeposílá ho sem.
14. **Telnet** — spojení interfejsu se serverem clusteru.
15. **MAP** — posílání spotů do mapy IP-rotátoru (zelená, když posílá tato instance; šedá,
    když rotátor není v SETUP nastaven nebo posílá jiná instance).
16. **Počítadlo** — `viditelné/celkem` spotů. Oranžové, když je zastavené posouvání.
17. **Příkazový řádek** — libovolný příkaz clusteru (`sh/dx`, `set/filter`,
    `dx 14025 DL1XYZ`); `Enter` ho odešle s CR/LF.
18. **Reconnect Telnet** — nové přihlášení ke clusteru.
19. **Zobrazení** — `Table`, `Raw` (neupravený proud) nebo [`Histogram`](#histogram).
20. **Columns** — [skrývání sloupců](#sloupce).
21. **Clear** — vyprázdní tabulku, surový záznam i histogram.
22. **Dupe** — porovnání s *aktivním* deníkem QRPLogu (stejná značka + pásmo): `Dupe: off`,
    `Show gray` (navázané stanice šedě), `Hidden` (navázané skrýt).
23. **Stop scroll** — zastaví automatické posouvání.
24. **+**, 25. **−** — velikost písma.
26. **▲ / ▼** — zobrazí zbytek lišty nebo ji sbalí. Ve sbaleném stavu zůstanou jen stavové
    štítky, počítadlo a příkazový řádek:

![Sbalená lišta](../img/dxc-collapsed.png)

## Jak s ním pracovat

- **Práce se spotem:** klikněte na kHz → rádio se přeladí, značka se vloží do *Call* v QRPLogu
  a deník se přepne do S&P. V rozdělené stránce QRPLogu tam skočí i kurzor — ze samostatného
  okna zůstane klávesnice v okně.
- **Trefit řádek při rychlém proudu spotů:** držte myš v pohybu nad kmitočtem nebo značkou —
  řádek až 4 s stojí, nové spoty přibývají pod ním.
- **Dvě instance, jedno přihlášení:** interfejs přijme jen jedno spojení s clusterem. Jsou-li
  otevřené rozdělená stránka i okno, první spojení drží a druhou zásobuje (`WS↗`). Každá má
  **vlastní** filtry, sloupce, zobrazení a zvětšení — kromě filtrů *Mode*, *Spotter* a *×*,
  které jsou společné, protože určují, co si sdílené spojení ponechá.
- **Pásmová mapa:** viditelné spoty se kreslí i do pásmové mapy QRPLogu.
- **Mapa rotátoru:** s vyplněným *Rotator map host* v SETUP se viditelné spoty (až 120)
  posílají rotátoru každých 5 s. Bez zpětné vazby — nic se nevrací.

Vzdálenost a dB jsou barevně odstíněné vůči tomu, co je vidět, takže nejlepší DX a nejsilnější
signály vyniknou.

## Nabídky filtrů

Tlačítka v záhlaví sloupců otevírají nabídky filtrů. Nabídka zůstane otevřená, dokud ji
nastavujete, a zavře se až dalším klikem na své tlačítko (nebo otevřením jiné nabídky). Filtr, který něco skrývá, své tlačítko
označí; vše se pamatuje v prohlížeči. Většina filtrů řádky jen skrývá; **Mode**, **Spotter** a
**×** působí už při příchodu — co odmítnou, nezabere žádné z 500 míst seznamu, a jejich změna
nepůsobí zpětně. Skrytí jejich sloupce je vypne.

### Filtr pásem (kHz)

![Filtr pásem](../img/dxc-filter-khz.png)

Zaškrtávátka pro pásma, **All on** / **All off**. Jen v rozdělené stránce QRPLogu je navíc
**BAND by TRX**: jen pásmo TRX, na kterém je deník (záhlaví pak ukazuje např. `20m`; šedé
`20m?`, dokud kmitočet není znám).

### Filtr DX

![Filtr DX](../img/dxc-filter-dx.png)

Volný text, nebo regulární výraz JavaScriptu se zaškrtnutým **Regex** (bez ohledu na velikost
písmen); **Clear** ho vymaže. Zaškrtnutí Regex u prázdného pole předvyplní hotový výraz —
než prohlásíte pásmo za mrtvé, podívejte se, co filtr obsahuje.

### Filtr vzdálenosti (km)

![Filtr vzdálenosti](../img/dxc-filter-km.png)

Nejmenší a největší vzdálenost, `0 – 20 000 km`, s tlačítkem pro vynulování.

### Filtr kontinentu spottera

![Filtr spottera](../img/dxc-filter-spotter.png)

Ponechá spoty podle kontinentu stanice, která je **spotovala** (EU, AF, AS, NA, SA, OC,
ostatní). **Only mine** ponechá váš kontinent — co slyší skimmery ve vašem okolí. Zahazuje při
příchodu, společné pro obě instance.

### Filtr typu

![Filtr typu](../img/dxc-filter-type.png)

`CQ`, `DE`, `EMPTY`.

### Filtr druhu provozu

![Filtr druhu provozu](../img/dxc-filter-mode.png)

`CW`, `RTTY`, `PSK`, `FT8`, `FT4`, `JS8`, `WSPR`, `JTTY`, `OHF`, `JT65`, `JT9`, `BEACON`, *other / unknown*. Nevyhovující
spoty **zahazuje** už při příchodu — s filtrem na RTTY drží seznam 500 RTTY spotů. *Other /
unknown* nechte zaškrtnuté: většina spotů z lidského clusteru druh provozu neuvádí. Bublina
tlačítka ukazuje, kolik spotů bylo od **Clear** zahozeno.

### Filtr dB

![Filtr dB](../img/dxc-filter-db.png)

Nejmenší a největší report, `−30 – 100 dB`.

### Potlačení opakování (×)

![Potlačení opakování](../img/dxc-filter-repeat.png)

Díky němu je čitelný proud z Reverse Beacon Network: jedna výzva slyšená třiceti skimmery by
byla třiceti řádky. Spot shodný s řádkem v seznamu (stejná značka a druh provozu, do 0,2 kHz,
v RTTY do 1,5 kHz) místo nového řádku **obnoví** ten stávající — čas se změní na poslední
zaslechnutí, × se zvýší, dB, kHz, Spotter a WPM převezmou nejlepší report.

- **Suppress repeated spots** — výchozí zapnuto.
- **Minuty** (1–60, výchozí 10) — jak dlouhé ticho musí uplynout, aby se stanice počítala
  jako nové objevení.
- **Also merge busted callsigns** — výchozí vypnuto; sloučí značky lišící se o jeden znak
  (`VE3IDS`/`VE3ID`), ale může pohltit skutečně jinou stanici (`EC5W`/`EC5K`).

### Sloupce

![Sloupce](../img/dxc-columns.png)

Zaškrtněte sloupce, které chcete vidět. Skrytí *Mode*, *Spotter* nebo *×* vypne i jejich filtr.

### Histogram

![Histogram](../img/dxc-histogram.png)

Aktivita spotů po pásmech — rychlý přehled, která pásma jsou otevřená.

## IonoMap — mapa z IonoSpotteru

Je-li v [SETUP → DX Cluster](setup.md#dx-cluster) zaškrtnuto *IonoSpotter map in the DX cluster*,
přibude v liště tlačítko **IonoMap**. Otevře mapu spotteru v plovoucí paletce: za hlavičku se
přesouvá, za pravý dolní roh se mění její velikost. V QRPLogu plave nad celým logem.

- **Najetí** na stanici: kmitočet, mód, SNR.
- **Kliknutí** na stanici: jako kliknutí na *kHz* — levé **TRX1**, prostřední **TRX2**, pravé
  **TRX3**; značka přejde do pole *Call* v QRPLogu a s ní i kurzor.
- **Šedé** stanice už jsou v aktivním deníku na stejném pásmu.
- **last 5 / 10 / 15 / 30 min** a **− / + / auto** (nebo kolečko) nastavují stáří a zoom zde.
  Všechno ostatní — vrstvy, pásma, módy, filtry — je tak, jak je nastavená mapa IonoSpotteru:
  podle tohoto prohlížeče, když jsou obě stránky na stejném počítači (hostu), jinak tak, jak ji
  naposled nastavil přihlášený správce spotteru.

**Spotter to musí jednou povolit:** v IonoSpotteru *Settings → Spots out → Link → Applications
that may link* přidejte adresu, na které otevíráte tuto stránku, např. `http://192.168.1.19`.
Veřejný spotter se také může napoprvé zeptat na značku. WIFILT otevřený přes https nemůže
zobrazit spotter, který je na http.

## VOACAP — paletka šíření

**Jen Linux PC a Raspberry Pi** (systémový balík `voacapl`; `pi-setup` ho nainstaluje).

![VOACAP](../img/dxc-voacap.png)

1. **Hlavička** — měsíc, číslo slunečních skvrn, váš lokátor; pod ní země, vzdálenost a
   azimut. Za hlavičku se paletka přetahuje — stránku neblokuje.
2. **×** — zavřít. Ikona jiného spotu naplní tutéž paletku.
3. **Přepínače** — **SP / LP** (krátká nebo dlouhá cesta), **S / M / B** (10 W, 100 W, 1 kW
   mezi izotropními anténami), **CW / SSB / FT8** (potřebný odstup signálu od šumu; předvolen
   podle spotu).
4. **Kolo** — 24 hodin UTC po obvodu, pásma jako mezikruží (160 m uvnitř, 10 m venku),
   barva = **spolehlivost** (podíl dní v měsíci, kdy signál projde). Čárkovaná výseč = teď,
   žluté mezikruží = pásmo spotu; uprostřed spolehlivost tohoto pásma právě teď.
5. **Odečet** — REL, SNR a MUF buňky pod myší.
6. **Legenda** — spolehlivost v procentech.

Je to **předpověď pro medián měsíce** pro střed země DXCC — čtěte z ní *které pásmo a kterou
hodinu*, ne absolutní hodnotu.

V **děleném okně QRPLogu** ikona otevře paletku přímo v QRPLogu, takže jde přetáhnout kamkoli
přes deník, ne jen přes polovinu s clusterem. QRPLog ji umí otevřít i pro právě psanou značku —
viz [QRPLog](qrplog.md#voacap-altv).
