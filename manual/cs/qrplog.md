# QRPLog — staniční deník

**Adresa:** `/log` · [English](../en/qrplog.md) · [Obsah manuálu](README.md)

Závodní i běžný deník stavěný na ovládání z klávesnice. Nahoře je seznam navázaných spojení,
pod ním pásmová mapa, stavový řádek rádia, vstupní řádek a lišta tlačítek.

> **Kde je deník uložen.** Spojení se ukládají v **tomto prohlížeči** (IndexedDB), ne v
> interfejsu. Otevírejte ho vždy stejnou adresou (`http://192.168.1.50` a
> `http://wifilt.local` jsou pro prohlížeč dvě různá úložiště). Zálohujte přes
> [GIT LOG SYNC](#git-log-sync--paletka-) nebo na stránce [LOGSYNC](logsync.md).

![QRPLog](../img/qrplog-main.png)

## Ovládací prvky

1. **Záhlaví deníku** — sloupce `Nr · Date · Time · Call · Freq · Mode · Snt · Rcv · Exch · TRX · DXCC`.
   Sloupec TRX nese jméno vybraného rádia (zde `IC-705`).
2. **Call (záhlaví)** — kliknutím otevřete vyhledávací pole, které filtruje deník podle značky.
3. **Deník** — spojení aktivního deníku, nejnovější dole u vstupního řádku. **Kliknutím na
   řádek ho upravíte** ([Úprava spojení](#úprava-spojení)). Sloupec DXCC ukazuje zemi a
   vzdálenost spočtenou z `cty.dat` při zápisu. `Alt++` / `Alt+-` (nebo `+` / `-` na numerické
   klávesnici) mění velikost písma.
4. **Pásmová mapa** — zobrazí se při připojeném DX clusteru: spoty kolem kmitočtu rádia,
   červená čára je poloha rádia. **Kliknutí na spot** přeladí rádio, značka se vloží do *Call*
   a deník se přepne do S&P.
5. **`^` — šířka mapy** — volba **50 / 100 / 200 kHz**.
6. **`▼` — sbalit mapu** (a znovu rozbalit).
7. **Čas UTC.**
8. **Kmitočet a druh provozu** hlášené rádiem. Když žádné rádio neodpovídá, objeví se místo
   nich editovatelné pole **kHz** a výběr druhu provozu pro ruční zápis; zvolený druh provozu
   určuje i výchozí report.
9. **DXCC psané značky** — kontinent, země, prefix, zóna CQ a ITU, posun místního času,
   vzdálenost (QRB) a azimut (Az) od vašeho lokátoru. Na Linux PC a Raspberry Pi otevře malé
   kolečko za zemí [paletku VOACAP](#voacap-altv). Obsahuje-li kód lokátor, ukáže se i jeho
   azimut a vzdálenost. Malá šipka vlevo od *Call* ukazuje směr.
10. **Call** — značka protistanice. `Mezerník` aktivuje [hledání značek](#hledání-duplicit-a-částí-značek).
    Kmitočet nebo druh provozu zapsaný sem a potvrzený `Enter` místo volání přeladí rádio
    (`14025`, `7.074`, `CW`, `14025CW`) — viz [Kmitočet z pole Call](#kmitočet-a-druh-provozu-z-pole-call).
11. **`*?`** (RUN) / **check** (S&P) — `*?` požádá o zopakování značky; `check` vyhledá
    značku v deníku.
12. **Odeslaný report** — vyplní se podle druhu provozu (`59` fonie, `599` CW, RTTY a data).
    Co sem napíšete, to se i odvysílá (`579` jde jako `57n`).
13. **Přijatý report** — zapíše se tak, jak je; prázdné pole = výchozí hodnota.
14. **EXCH** — přijatý soutěžní kód (volný text). Při zapnutém [posunu čísla](#posun-vysílaného-čísla)
    se popisek změní na `001|EXCH` a ukazuje číslo, které půjde ven.
15. **`nr?`** — požádá o zopakování čísla.
16. **global** — rozšíří hledání duplicit z aktivního deníku na **všechny** deníky (`Alt+G`).
17. **Náhled makra** — přesně to, co by teď odeslal `Enter`.
18. **RUN / S&P** — styl provozu; mění, co dělá `Enter` (`Alt+U`).
19. **RTTY** — otevře [paletku RTTY](#paletka-rtty) (v RTTY, RTTY-R, USB-D, LSB-D s
    ICOM-LAN). V USB-D/LSB-D se vedle objeví **JTTY** ([paletka JTTY](#paletka-jtty)).
20. **Tlačítka TRX** — kterému z nastavených rádií deník patří (`Alt+1/2/3`); popisky jsou
    jména ze SETUP. Zobrazí se jen nastavené sloty.
21. **`?`** — [klávesové zkratky](#klávesové-zkratky-).
22. *(na snímku není)* **TS480** — [paletka displeje TS-480](#paletka-ts480) (jen s TS-480 za local-trx).
    Je-li v síti TrxNet koncový stupeň EXPERT, objeví se zde **PA** ([paletka PA](#paletka-pa)).
23. **LOG** — [správce deníků](#správce-deníků-log): otevřít, založit, exportovat. Svítí,
    když je některý deník aktivní; po najetí myší ukáže jeho jméno.
24. **MACROS** — [editor maker](#editor-maker-macros).
25. **GIT LOG SYNC** — synchronizace deníku s repozitářem na GitHubu oběma směry jedním
    kliknutím. Číslo v závorce = změny, které ještě nejsou v gitu; oranžové `↓2` = jiné
    zařízení mezitím synchronizovalo.
26. **⚙** — [paletka GIT LOG SYNC](#git-log-sync--paletka-) s nastavením.

## Jak navázat spojení

Vše dělá `Enter` a co přesně udělá, záleží na tom, kolik je ve formuláři vyplněno.
**`Enter` vždy vysílá** (v CW a RTTY); `Tab` přechází mezi poli bez klíčování.

**RUN** (voláte výzvu):

1. Prázdný formulář, `Enter` → odejde **CQ**.
2. Napište značku, `Enter` → odejde váš **kód** (`TXEXCH`), kurzor skočí do EXCH a proběhne
   kontrola duplicity.
3. Napište přijatý kód, `Enter` → spojení se **zapíše**, odejde **TU**, vynuluje se RIT,
   zvýší se pořadové číslo a formulář se vyprázdní. Pokud jste po kroku 2 opravili značku,
   odejde místo toho `CALLTU` s opravenou značkou.

**S&P** (odpovídáte):

1. Napište značku, `Enter` → odejde **vaše značka**.
2. Napište kód, `Enter` → odejde váš kód (`TXEXCHSP`) a spojení se zapíše.
3. Pak se objeví **prev exch**: znovu odešle kód předchozího spojení, když o něj protistanice
   požádá.

Další klávesy: `Alt+Enter` zapíše spojení **bez vysílání** (fonie), `Alt+W` vymaže formulář,
`Esc` **okamžitě přeruší vysílání**, `Home` / `End` skočí do Call / EXCH. Kliknutí kamkoli
jinam na stránce vrátí kurzor do pole, kde jste byli.

**Co rozhoduje druh provozu rádia** — v QRPLogu žádný výběr druhu provozu není:

| Druh provozu rádia | Co udělá `Enter` |
|---|---|
| CW, CW-R | text klíčuje samo rádio (CI-V CW zpráva) |
| RTTY, RTTY-R | interfejs klíčuje skutečné FSK + PTT |
| USB-D, LSB-D | jde jako AFSK přes [paletku RTTY](#paletka-rtty) / stránku RTTY-ICOM, nebo jako JTTY přes [paletku JTTY](#paletka-jtty); když audio nikdo nedrží, odmítne se |
| SSB, FM, AM, DV | žádná makra — `Enter` jen zapisuje |

Značky ze zemí v **seznamu blokovaných DXCC** (SETUP) se odmítnou hláškou
`⛔ BLOCKED: <země>`; v RUN hned znovu odejde CQ.

### Kmitočet a druh provozu z pole Call

| Napsáno do Call + `Enter` | Znamená |
|---|---|
| `14025`, `1840`, `14025.5` | kHz (celé číslo jsou vždy kHz) |
| `14.025`, `7.074` | MHz |
| `CW`, `USB`, `LSB`, `RTTY`, `FSK`, `FM`, `AM`, `DV` | jen druh provozu; `SSB` = LSB pod 10 MHz, nad nimi USB |
| `14025CW`, `CW14025` | obojí (bez mezery — mezera aktivuje hledání značek) |

Značka se za kmitočet nikdy nepovažuje: za číslicemi má písmena.

## Paletky a dialogy

### Správce deníků (LOG)

![Správce deníků](../img/qrplog-log-manager.png)

1. **Filtr** — zúží seznam uložených deníků podle jména nebo značky.
2. **active** — do tohoto deníku se zapisuje; ostatní deníky zde mají tlačítko **Open**.
3. **CSV** — stáhne deník jako CSV.
4. **ADIF** — stáhne jako ADIF (odeslaný kód jako `STX_STRING`/`STX`, přijatý jako `SRX_STRING`/`SRX`).
5. **CBR** — stáhne jako Cabrillo 3.0. Před odesláním zkontrolujte v textovém editoru název
   `CONTEST:` a kategorie — každý vyhodnocovací robot je pojmenovává jinak.
6. **Edit** — změna jména, kódu, lokátoru, zkracování čísel v CW ([níže](#úprava-deníku)).
7. **Del** — smaže deník (s potvrzením).
8. **STATISTICS** — rozbalovací přehled spojení **všech** deníků podle pásma × druhu provozu
   se součty a podíly.
9. **Delete all** — smaže všechny deníky v prohlížeči (stisknout dvakrát).
10. **Contest** — jméno nového deníku, např. `CQWW`.
11. **My call** — značka, kterou pro tento deník posílají makra.
12. **Exchange** — typ soutěžního kódu:

    | Typ | Posílá | Typické použití |
    |---|---|---|
    | NONE | jen report | běžné spojení |
    | NR | pořadové číslo | většina závodů |
    | NR+UTC | číslo + čas UTC | BARTG HF |
    | NR+LOC | číslo + lokátor | VKV |
    | STATIC | pevný text (*Exch value*) | zóna, sekce, věk, členské číslo |
    | NR+TEXT | číslo + pevný text | VOLTA (`15`), členové TRC, SARTG New Year |
    | CQ ZONE | vaše zóna CQ z cty.dat (`15` pro OK) | OK DX RTTY, CQ WW RTTY |
    | GRID4 | první 4 znaky lokátoru | Makrothen |

13. **`?`** — nápověda k typům kódu.
14. **Report** — *Send RST in front of the exchange*; odškrtněte pro BARTG Sprint, NAQP, Makrothen.
15. **Preview** — jak bude kód vypadat ve vysílání.
16. **My locator** — pro NR+LOC a pro výpočet vzdálenosti a azimutu.
17. **Start QSO#** — první pořadové číslo.
18. **CW numbers** — zkracování číslic v CW `0→T`, `9→N` (`001` → `TT1`, `599` → `5NN`).
19. **Create & activate** — založí deník a udělá ho aktivním.

V RTTY se kód posílá spojený pomlčkami (`599-001`), v CW a JTTY mezerami.

#### Úprava deníku

![Úprava deníku](../img/qrplog-log-edit.png)

1. **Edit log** — formulář změní nadpis, když se deník upravuje.
2. **Contest** — přejmenuje deník (i názvy exportovaných souborů).
3. **Exchange** — platí od dalšího spojení; zapsaná spojení si ponechají svůj formát.
   Poznámka ukáže, kolika spojení se změna týká.
4. **My locator** — platí od dalšího spojení; uložené vzdálenosti se nepřepočítávají.
5. **Cancel** — zahodí změny (stejně jako ✕ a kliknutí mimo).
6. **Save changes** — uloží a zavře.

*My call* a *Start QSO#* změnit nelze — k tomu slouží [posun vysílaného čísla](#posun-vysílaného-čísla).
Přejmenování deníku na `JS8CALL` nebo z něj vyžaduje druhé kliknutí: stránka DATA zapisuje
spojení JS8 do deníku tohoto jména.

### Editor maker (MACROS)

![Editor maker](../img/qrplog-macros.png)

1. **Placeholders** — značky, které šablona smí použít: `{MYCALL}`, `{DXCALL}`, `{RSTS}`,
   `{NR}`, `{PREVNR}`, `{LOC}`, `{UTC}`, `{EXCH}` (celý kód; v RTTY i s reportem), `{TU}`.
2. **Offset** — *Send my own numbering from 001* ([posun vysílaného čísla](#posun-vysílaného-čísla)).
3. **Log QSO# = 001** — které spojení deníku odejde jako číslo 001.
4. Záložka **CW**, 5. **RTTY**, 6. **JTTY** — každý druh provozu má vlastních osm maker.
   Záložka se změněným makrem nese tečku.
7. **Pole šablony** — text makra. Řádky: CQ, Exchange — RUN, Exchange — S&P,
   Prev exchange — S&P, TU (after log), Call + TU, My call (S&P), NR? (opakování čísla).
   Šablony RTTY začínají `\r\n` (nový řádek).
8. **Default** — vrátí původní text; oranžové, když byl řádek změněn.
9. **Náhled** — šablona použitá na vzorové spojení.
10. **Cancel**, 11. **Save** — makra se ukládají **v interfejsu** (`/log-macros.json`), takže
    všechny prohlížeče posílají stejné texty.

Šablona mění jen znění, nikdy logiku: kdy `{LOC}`, `{UTC}` nebo `{TU}` něco obsahují, určuje
typ kódu, pásmo a RUN/S&P.

#### Posun vysílaného čísla

Pro závod uprostřed jednoho průběžného deníku: zaškrtněte **Offset**, zkontrolujte, že
*Log QSO# = 001* obsahuje číslo příštího spojení (je nabídnuto) a **Save**. Od té chvíle toto
spojení klíčuje `001`, další `002`… v `{NR}`, `{PREVNR}` i `{EXCH}`, v CW i RTTY. Deník si
ponechá vlastní čísla; ADIF a Cabrillo exportují skutečně odvysílaná čísla. Otevření jiného
deníku posun vypne.

### Klávesové zkratky (?)

![Klávesové zkratky](../img/qrplog-help.png)

| Klávesa | Akce |
|---|---|
| `Alt+1` / `Alt+2` / `Alt+3` | výběr TRX1 / TRX2 / TRX3 |
| `Alt+U` | přepnout RUN / S&P |
| `Alt+W` | vymazat formulář |
| `Alt+G` | přepnout **global** (duplicity ve všech denících) |
| `Alt+K` | [volný text](#volný-text-altk) |
| `Alt+S` | [paletka statistiky](#statistika-alts) |
| `Alt+V` | [paletka VOACAP](#voacap-altv) pro značku v Call (Linux PC / Raspberry Pi) |
| `Alt+T` | AUTOTUNE v [paletce RTTY](#paletka-rtty) (jen S&P) |
| `Alt+Enter` | zapsat bez odeslání makra |
| `Alt++` / `Alt+-` | velikost písma deníku |
| `Esc` | zavřít dialog · přerušit vysílání · ukončit hledání značek |
| `Home` / `End` | skok do Call / EXCH |
| `Mezerník` v Call | aktivovat hledání značek |

### Hledání duplicit a částí značek

`Mezerník` v Call hledání **aktivuje**; od té chvíle sleduje každé napsané písmeno.

**Duplicity** — značka, která už v deníku je, nahradí seznam spojení spojeními s touto stanicí:

![Duplicita](../img/qrplog-dupe.png)

1. **Seznam duplicit** — spojení se stanicí se sloupcem **LOG** (který deník, pod jakou
   značkou). **Červená** = na tomto pásmu už navázáno, **oranžová** = shoda značky na jiném
   pásmu. Ztlumená buňka Mode = jiný druh provozu.
2. **✕** — skryje seznam do dalšího stisku mezerníku.
3. **Call** — seznam sleduje, co píšete.
4. **global** — hledat ve všech denících, ne jen v aktivním (`Alt+G`).

**Části značek** — úlomek otevře malou paletku:

![Části značek](../img/qrplog-partial.png)

1. **Paletka CALL** — značky, které úlomek *obsahují*; nejbližší (úlomek + 1 znak) dole.
   Přetahuje se za titulek, velikost se mění rohem.
2. **global** — hledání částí ve všech denících (výchozí zapnuto).
3. **✕** — skryje do dalšího mezerníku.
4. **Značka** — kliknutím ji vložíte do Call.
5. **Pole Call.**

Hledání skončí zapsáním spojení v RUN nebo klávesou `Esc` (když se nic nevysílá).

### Úprava spojení

Klikněte na řádek deníku:

![Úprava spojení](../img/qrplog-qso-edit.png)

1. **Call**, 2. **Datum UTC**, 3. **Čas UTC**, 4. **Kmitočet** (kHz), 5. **Druh provozu**,
6. **RST odeslaný**, 7. **RST přijatý**, 8. **Kód** — pole spojení.
9. **Delete** — smaže spojení (přes GIT LOG SYNC se smazání přenese i na další zařízení).
10. **Cancel** — zavře bez uložení.
11. **Save** — uloží; u změněné značky se znovu dopočítá země, zóny a vzdálenost.

### Volný text (Alt+K)

![Volný text](../img/qrplog-freetx.png)

1. **Cesta** — kudy text půjde (`CW`, `RTTY`, `RTTY ›` přes paletku, `JTTY`). Za ni se
   paletka přetahuje; dvojklik ji vrátí nad Call.
2. **Text** — `Enter` odešle, `Esc` zahodí (a přeruší probíhající vysílání).
3. **Počítadlo** — zbývající znaky: 30 v CW, 33 v RTTY FSK, 200 přes paletku RTTY, 80 v JTTY.
   Když limit klesne pod délku textu, paletka zčervená a odeslání odmítne.

Otevře se jen tehdy, když text opravdu může odejít (ne ve fonických druzích provozu).

### Paletka RTTY

![Paletka RTTY](../img/qrplog-rtty-palette.png)

1. **Titulek** — přetažením přesunete; roh mění velikost (místo navíc dostane text).
2. **100% / 200% / 400%** — zvětšení vodopádu kolem aktuálního tónu.
3. **CLEAN** — dekódovaný text jako prostý text v pořadí dekódování místo časově zarovnané
   pásky. Sdílené se stránkou RTTY-ICOM.
4. **Stav** — mark, na kterém dekodér poslouchá, např. `RTTY 1275`. `?` za ním znamená, že
   mark nešlo z rádia přečíst a použije se nastavení stránky RTTY-ICOM. V **S&P** se zde
   objeví **AUTOTUNE** (`Alt+T`): zezelená, když se zachytí na stálý signál; stisk posune
   ladění tak, aby stanice seděla na značkách.
5. **✕** — zavřít (vrátí audio rádia).
6. **Živé spektrum** se značkami mark/space.
7. **Vodopád** — **kliknutím ladíte**: v RTTY se posune ladění rádia, v USB-D/LSB-D tón audia.
8. **Dekódovaný text** — dva sloupce, DEC 1 a DEC 2 (na PC/RPi/Windows DeepRTTY; každý jde
   vypnout na stránce RTTY-ICOM v SETTINGS). Jas = síla
   signálu. **Klikněte na slovo** a vloží se do Call nebo EXCH, podle toho, kde byl kurzor;
   během míření text stojí (oranžový rámeček).

V USB-D/LSB-D paletka i vysílá: makra jdou jako AFSK s ukazatelem průběhu a tlačítkem
**ABORT**. Squelch je zde vždy vypnutý; všechna ostatní nastavení (tón, shift, AFC, REVERSE,
zisk) jsou na [stránce RTTY-ICOM](data-rtty.md).

> **Otevření paletky si vezme audio rádia.** JS8Call, WSPR, Mercury, RTTY a JTTY sdílejí jedno
> audio spojení. Drží-li ho jiná stránka, paletka řekne kde a nabídne **TAKE THE SESSION OVER
> HERE** — sama si ho nikdy nevezme, ani po obnovení stránky.

### Paletka JTTY

V USB-D/LSB-D otevře tlačítko **JTTY** stejné okno pro [JTTY](data-jtty.md): vodopád s
propustným pásmem RX a pod ním zprávy kolem RX kmitočtu a vše s vaší značkou. **Kliknutím do
vodopádu** posloucháte a odpovídáte tam (Shift+klik: jen vysílání), **kliknutím na slovo** ho
vložíte do Call/EXCH, **dvojklikem na řádek** naladíte stanici a převezmete její značku.
Dokud je otevřená, vše co QRPLog posílá v USB-D/LSB-D jde jako JTTY (editor maker má záložku
JTTY). Otevřená je vždy jen jedna z paletek RTTY/JTTY/CW.

### Paletka CW (DeepCW)

Jen PC, Raspberry Pi a Windows. V CW / CW-R otevře tlačítko **CW** (před TRX1) okno, které
dekóduje audio rádia neuronovým dekodérem **DeepCW** od e04 (stejným jako v IonoSpotteru):

![Paletka CW](../img/qrplog-cw-palette.png)

1. **Titulek** — tažením přesunete; rohem změníte velikost (místo navíc dostane text).
2. **AUTOTUNE** — posune ladění tak, aby klíčovaný signál seděl na CW pitchi rádia; zelené,
   když tam je. S volbou *autotune* v ⚙ to udělá samo jednou po každém přeladění.
3. **CLEAR** — vymaže text.
4. **Stav** — kmitočet dekódované stanice a její síla v dB; po najetí myší použitý pitch.
5. **⚙** — propustné pásmo (250–700 Hz), autotune a pitch pro rádio, které ho neřekne.
6. **✕** — zavřít (vrátí audio rádia).
7. **Pásek** — audio kolem pitche (žlutá čárkovaná čára); zelené značky ukazují dekódovaný
   tón. **Kliknutím na signál** ho dáte na pitch (posune se ladění; v CW-R správným směrem).
8. **Text** — zapisuje se natrvalo asi 2 s za audiem (síť čte 8 s najednou); šedý konec ještě
   není rozhodnutý. Bledší písmena = méně jistá. **Klikněte na slovo** a vloží se do Call nebo
   EXCH, podle toho, kde byl kurzor.

Pitch se čte z rádia (CI-V 14 09), když odpoví, jinak platí hodnota z ⚙ (600 Hz). Paletka jen
přijímá: CW vysílají makra jako dosud. Audio rádia sdílí s JS8Call, WSPR, Mercury, RTTY a JTTY
stejně jako paletka RTTY.

### Statistika (Alt+S)

![Statistika](../img/qrplog-stats.png)

1. **Pásma** deníku podle kmitočtu, vpravo **Σ**.
2. **Spojení na pásmo** (u vícedruhového deníku i po druzích provozu); duplicity se nepočítají
   (jedno spojení na značku, pásmo a druh provozu).
3. **Násobiče** — *US/VE states* nebo *Zones* z pole EXCH, nebo *Prefixes (WPX)* ze značky.
   Řádek **MULT** dává násobiče na pásmo, pod ním je seznam všech různých násobičů. Volba se
   pamatuje pro každý deník zvlášť.
4. **✕** — zavřít (totéž udělá znovu `Alt+S`; `Esc` ne — ten zůstává přerušením vysílání).

### VOACAP (Alt+V)

**Jen Linux PC a Raspberry Pi.** Kolečko za zemí psané značky nebo `Alt+V` otevře stejnou
paletku šíření jako DX cluster — z DXCC značky k vašemu lokátoru, 24 hodin UTC × pásma, pásmo a
druh provozu podle rádia. Ovládání popisuje [DXC → VOACAP](dxc.md#voacap--paletka-šíření).

- Kurzor zůstává v **Call**; paletka plave nad deníkem a přetahuje se za hlavičku.
- Dokud je otevřená, **sleduje pole Call**: napíšete jinou značku a po krátké pauze ukáže ji.
- Další `Alt+V` na stejné značce ji zavře (`Esc` ne — ten zůstává přerušení vysílání).
- V [děleném okně](dxc.md) otevírají ikony VOACAP z clusteru tutéž paletku nad deníkem; spot
  otevřený odtud v ní zůstane, dokud neotevřete jiný.

### Paletka TS480

S Kenwoodem TS-480, jehož ovládací panel nahrazuje [local-trx](setup.md):

![Paletka TS480](../img/qrplog-ts480.png)

1. **Titulek** — přetažením přesunete.
2. **⏻** — zapnutí/vypnutí rádia (zelená = zapnuto).
3. *(na snímku není)* **AF** — přehrává přijímané audio rádia v tomto prohlížeči. Se zapnutým AF se v SSB/AM/FM
   objeví **PTT** pro vysílání mikrofonu prohlížeče (jen na zabezpečeném původu; vypne se po
   1 s bez audia nebo po 3 minutách).
4. **Rozbalit** — otevře celý fotorealistický přední panel ve vlastním okně.
5. **Displej rádia** — skutečné segmenty LCD; **kolečko myši nad číslicí kmitočtu** ladí po
   této číslici (100 kHz … 10 Hz).
6. **Úchyt** — přetažením měníte velikost; displej se škáluje.

### Paletka PA

Objeví se s koncovým stupněm **EXPERT 1K-FA** v síti TrxNet (jeho NET_ID nastavené v SETUP →
TrxNet). Ukazuje vlastní telemetrii zesilovače: špičkový přímý/odražený výkon a ČSV (po
vysílání podržené šedě), kontrolky ALARM/TX/TUNE/CONTEST/BEEP, teplotu chladiče, stavový
řádek (`OFFLINE`, `NO DATA`, `NO LINK`, `OFF`, `ON`), pásmo (červeně, když nesouhlasí s
rádiem) a **stupnici ladicích segmentů** s `◀ ▶` pro skok na střed nejbližšího segmentu.
Tlačítka: **OFF/ON** (ON zároveň vypne tuner rádia), **STANDBY/OPERATE**, **PWR-L/PWR-H**,
**TUNE** (jen ve STANDBY; nosnou dodáváte vy) nebo **TUNE+** (nosnou dodá klíč OI3 a potom
vrátí rádio do původního stavu). Každé tlačítko čeká na potvrzení od zesilovače a řekne, když
nepřijde.

### GIT LOG SYNC — paletka ⚙

![GIT LOG SYNC](../img/qrplog-gitsync.png)

1. **Stav** — *Not set up yet*, poslední synchronizace nebo co se pokazilo.
2. **Repository** — `vlastník/jméno` (nebo vložte adresu z GitHubu).
3. **Branch** — výchozí `main`.
4. **File** — výchozí `QSO-database.json`.
5. **Token** — jemně omezený (fine-grained) token GitHubu jen pro tento repozitář s právem
   *Contents: Read and write*. Po uložení se už nezobrazí; **remove** ho smaže.
6. **SAVE** — uloží nastavení **do interfejsu** (sdílí ho všechny prohlížeče).
7. **SYNC NOW** — synchronizovat hned oběma směry.
8. **DOWNLOAD JSON NOW** — dokud git není nastaven, stáhne se JSON záloha i sama 30 minut po
   posledním spojení.
9. **Guide on GitHub** — úplný popis.
10. *(po nastavení; na snímku není)* **Open log viewer** — webová stránka deníku na GitHub Pages (jen pro čtení).
11. **✕** — zavřít.

**Nastavení:** založte repozitář na GitHubu (zaškrtněte *Add a README*), vytvořte fine-grained
token jen pro tento repozitář s *Contents: Read and write*, vyplňte Repository a Token,
**SAVE**, **SYNC NOW**. Veřejný repozitář zveřejní celý deník — je potřeba jen pro prohlížeč
deníku.

**Jak se slučuje:** spojení se identifikuje stejně jako v LOGSYNC; liší-li se totéž spojení,
vyhraje novější změna; smazaný deník zanechá poznámku, aby se smazal všude (paletka se před
smazáním viditelného deníku zeptá a předtím stáhne zálohu). Číslo příštího spojení nikdy
neklesne.

**Webový prohlížeč deníku:** nahrajte `log-viewer/index.html` z repozitáře WIFILT vedle
`QSO-database.json` a zapněte *Settings → Pages* (větev `main`, `/ (root)`). Stránka nabízí
filtr pod každým sloupcem, statistiky, mapu se šedou čárou a stažení zobrazených řádků jako
ADIF/CSV.

### DXC vedle deníku

Stiskněte **DXC** v řádku záložek QRPLogu a stránka se rozdělí:

![DXC vedle deníku](../img/qrplog-dxc-split.png)

1. **DX cluster** — stejná stránka jako [DXC](dxc.md), s vlastními filtry. Kliknutí na kHz
   spotu přeladí rádio, vloží značku do *Call* **i s kurzorem** a přepne do S&P. V rozděleném
   zobrazení nabízí filtr kHz navíc **BAND by TRX** (jen pásmo TRX, na kterém je deník).
2. **Dělítko** — přetažením nastavíte šířku clusteru (pamatuje se).
3. **Deník** — vše jako obvykle.
4. **DXC** — dalším stiskem rozdělení zavřete. Pod 900 px šířky se DXC otevře jako okno.
