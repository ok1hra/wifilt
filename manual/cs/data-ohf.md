# DATA → OHF

**Adresa:** `/ohf.html` · [English](../en/data-ohf.md) · [Obsah manuálu](README.md)

OHF je port [open-hf-2800](https://github.com/NT7S/open-hf-2800) (Jason Milldrum NT7S, licence MIT)
do prohlížeče: otevřený datový modem pro KV kanál SSB šířky 2,8 kHz. Bursty jsou s jednou nosnou,
s ekvalizérem ve frekvenční oblasti a kódováním LDPC; opakování se slučují (inkrementální
redundance) a spojení přizpůsobuje rychlost po stupních zvaných **gears** — od zhruba 80 b/s na
nejodolnějším po ~10 kb/s na nejrychlejším. Nejsou žádné časové sloty a není potřeba seřizovat
hodiny: vysílá se, kdykoli je kanál volný. Je bitově kompatibilní s open-hf-2800 v0.5.4-beta.1
(commit `c1f4a3d`; v0.6 přidává majáky OHFD, které stránka jen přijímá; v0.6.1 přidává pět stupňů pro
500 Hz, N0, N1H, N2H, N4 a N5, a krátké úzkopásmové potvrzení, v0.7 široký stupeň G1H; stránka
je přijímá i vysílá, má spojení z v0.7.1-beta.2 a projde zveřejněnými testovacími vektory této verze) a je vyzkoušený proti původnímu daemonu v Pythonu i proti `ohf-modemd`
v Rustu, takže stanice WIFILT naváže spojení s oběma. Návrh
autor popisuje v článku
[Introducing open-hf-2800](https://nt7s.substack.com/p/introducing-open-hf-2800-an-open).

Co stránka umí: CQ, datagramy a chat bez spojení; **spojení** (CONNECT) se spolehlivým chatem
a přenosem souborů; **Rapid QSO** na čtyřech 500Hz slotech se zápisem do QRPLogu; mikro-beacony
a seznam **slyšených** stanic; rámce APRS; **e-mail Winlink** (PAT) přes spojení. Potřebuje rádio na ICOM-LAN v **USB-D** a drží jedinou
session rádia. Běží na ESP32 i na PC/RPi.

| Gears | Šířka | Použití |
|---|---|---|
| **G1–G7** | 2,8 kHz (signál na dial +0,2…+2,8 kHz, střed 1500 Hz) | G1 odolné CQ/chat … G7 nejrychlejší spojení. **G1H** (1200 b/s, mezi G1 a G2) spojení použije, když ho znají obě stanice (v0.7) |
| **G0**, **N0–N5** | 500 Hz | beacony, Rapid QSO, úseky pásem bez širokých dat. Spojení použije N0, N1H, N2H, N4 a N5, jen když je znají obě stanice (v0.6.1), jinak N1–N3 |

> **Kmitočtový plán:** mnoho datových úseků dovoluje nejvýš 2,7 kHz a některé ani to ne (30 m).
> Kde široká data nejsou dovolena, zaškrtněte v SETTINGS **500 Hz only** — stránka pak nikdy
> nepřejde na širokou. Kmitočet mimo zvolený profil pásmového plánu v liště zčervená (viz níže);
> je to jen upozornění, plán zůstává na operátorovi.

![OHF](../img/ohf-main.png)

## Rychlý návod

Krátké postupy pro běžné situace. Podrobnosti ke každému prvku jsou v [sekcích](#sekce) níže.

Obrázky ukazují každý krok z obou stran: OK1HRA s **IC-705** a OK4DC s **IC-7610**, zde dvě
simulované stanice. Měření ze skutečných rádií je v kapitole [Na rádiu](#na-rádiu). Čísla
v obrázku vysvětluje řádek pod ním.

**Než začnete (jednou):** značka a lokátor v SETUP → Identity; rádio v USB-D podle
[nastavení rádia](#nastavení-rádia); **CAL PLAN** pro pásmo a výkon a pak **TEST BURST**
v SETTINGS: ALC musí zůstat na nule.

### Naladit a poslouchat

1. Klik na **kmitočet** v liště, zvolte volací kmitočet pásma. Preset **N** přepne na 500 Hz,
   ostatní na 2,8 kHz.
2. Kdo vysílá, se objeví ve **vodopádu** a v **HEARD**. CQ a datagramy jsou v **CHAT**.
3. Zčervenalý kmitočet znamená, že je mimo zvolený pásmový plán; důvod ukáže titulek.

![Menu volacích kmitočtů](../img/ohf-guide-tune.png)

**1** Kmitočet otevře menu. · **2** Pásmový plán: *Auto* ho vybere podle značky. · **3** Preset,
na kterém jste. · **4** Preset **N**: 500 Hz.

### Zavolat CQ a odpovědět bez spojení

1. **CQ** v CHAT pošle `CQ CQ DE <značka> <lokátor>`.
2. Na odpověď: klik na značku v CHAT nebo v HEARD ji dá do **To**. Napište text a **Enter**.
3. Chcete-li vědět, že to došlo, zaškrtněte **ACK**: vrátí se potvrzení se SNR.
4. Bez spojení jde každý řádek jako jeden datagram; hodí se pro krátké zprávy.

![CQ a potvrzená odpověď](../img/ohf-guide-cq.png)

**1** Bursty OK4DC ve vodopádu, popsané značkou a SNR. · **2** Jeho CQ. · **3** Klik na značku ji
dal do *To*. · **4** Odpověď byla potvrzena; SNR říká, jak vás slyšela protistanice. · **5** OK4DC
v HEARD.

### Chat přes spojení

1. Značka v **Call** (LINK) — klik v HEARD ji tam dá. **CONNECT.**
2. Počkejte na **CONNECTED**: *To* v CHAT se přepne na protistanici.
3. Pište a **Enter**. Text se potvrzuje a opakuje, dokud nedojde; rychlost se přizpůsobuje sama.
4. Na konci **DISCONNECT** (ABORT jen když protistanice neodpovídá).

![Spojení a chat](../img/ohf-guide-link.png)

**1** Značka; klik v HEARD ji sem dal. · **2** Po navázání se z CONNECT stane DISCONNECT. ·
**3** CONNECTED. · **4** *To* je teď protistanice. · **5** Řádek, který přišel přes spojení (na
konci *link*).

### Když volají vás

1. V SETTINGS nechte zapnuté **Accept links**.
2. Příchozí CONNECT se přijme sám: LINK ukáže CONNECTED a *To* v CHAT je volající. Pište.
3. Spojení ukončí kterákoli strana (DISCONNECT).

![Totéž spojení u volané stanice](../img/ohf-guide-incoming.png)

Totéž spojení u OK4DC, tedy u volané stanice: **1** CONNECTED, volající jako PEER. · **2** Spojení
se navázalo samo. · **3** *To* je volající.

### Poslat soubor

1. Navažte spojení (výše).
2. **FILES → Choose file → SEND FILE.** Průběh je ve výpisu vysílání a v CHAT.
   Další soubory můžete posílat hned: čekají za ním a odejdou jeden po druhém.
3. Protistanice uvidí soubor v FILES se ✓, když sedí SHA-256; kliknutím ho stáhne.
4. Velké soubory chtějí dobrý signál: při G1 je to 600 b/s, při G4–G5 kolem 2–2,6 kb/s.
5. **STOP** vedle průběhu zastaví odesílání, **STOP RECEIVING** pod soubory zastaví příchozí
   soubor; STOP zruší i čekající soubory. Spojení zůstane a další soubor dorazí celý. Obě stanice potřebují open-hf-2800 v0.5.3
   nebo novější (nebo tento WIFILT); vůči starší stanici tlačítka nejsou — pak DISCONNECT.

![Odesílání souboru](../img/ohf-guide-file.png)

**1** Vybraný soubor. · **2** SEND FILE. · **3** Kolik z něj protistanice potvrdila. · **4** Stupeň,
na který se spojení vyšplhalo.

![Soubor u protistanice](../img/ohf-guide-file-rx.png)

U OK4DC: **1** Přicházející datové bursty. · **2** Soubor dorazil; ✓ znamená, že sedí SHA-256.
Kliknutím se stáhne.

### Rapid QSO jako aktivátor (POTA, SOTA, závod)

1. Preset **N** v menu kmitočtů (500 Hz). V RAPID QSO zvolte **Profile**, vyplňte **My ref**
   (POTA/SOTA) a **Exchange** (např. `599`, v závodě i číslo nebo lokátor).
2. **CQ.** Kdo zavolá, objeví se v **Calling you**.
3. Klik na volajícího → **ANSWER** (pošle mu vaši výměnu).
4. Když potvrdí: **TU + LOG**, nebo **TU + NEXT**, když čeká další (TU, zápis a výměna dalšímu
   v jednom burstu).
5. Nepřišlo to? **RPT** pošle totéž znovu a protistanice obě kopie sloučí.
6. QSO jsou v QRPLogu v deníku **OHF** (**VIEW LOG**), pro POTA/SOTA i **ADIF**.

![Volající v Calling you](../img/ohf-guide-qso-calling.png)

**1** Profile, My ref a Exchange. · **2** Vaše CQ. · **3** Volá vás OK4DC: jeho SNR, slot a co
řekl. · **4** ANSWER.

![Zapsané QSO](../img/ohf-guide-qso-logged.png)

**1** QSO šlo do deníku. · **2** Co tato relace zapsala. · **3** VIEW LOG otevře deník OHF
v QRPLogu.

### Rapid QSO jako lovec

1. Naladěte kmitočet aktivátora a nastavte **Exchange** (např. `599`).
2. Klik na jeho značku v CHAT nebo HEARD, napište výměnu (např. `599`) a **Enter**: datagram
   adresovaný jemu se mu zařadí do *Calling you*.
3. Jeho odpověď s výměnou se objeví v CHAT a on ve vašem *Calling you*. Klik na něj →
   **TU + LOG** (pošle TU 73 a zapíše QSO).

![Strana lovce](../img/ohf-guide-qso-hunter.png)

U OK4DC, tedy u lovce: **1** CQ aktivátora. · **2** Vaše 599 jemu. · **3** Jeho výměna. · **4** Po
kliknutí v *Calling you* je to stanice, se kterou pracujete. · **5** TU + LOG.

### Pošta Winlink (PAT)

1. **PAT MAIL → COMPOSE**, adresát, předmět, text → **SAVE TO OUTBOX**.
2. **Gateway / station**: značka brány nebo stanice, *Connect to* podle toho, co to je.
3. Naladěte její kmitočet → **CONNECT & EXCHANGE.** PAT pošle OUTBOX, převezme poštu a spojení
   sám zavře.
4. Pro bránu je třeba **Winlink password** v PAT SETTINGS.

![Výměna pošty P2P](../img/ohf-guide-pat.png)

**1** Stanice nebo brána. · **2** Co to je. · **3** CONNECT & EXCHANGE. · **4** Výsledek: jedna
zpráva odeslaná, jedna přijatá. · **5** Složky: nová zpráva čeká v INBOX.

### Být vidět (beacon)

1. SETTINGS → **Beacon**: zvolte interval, **Beacon width** podle pásma. Beacon jde jen při
   volném kanálu a ne během spojení.
2. **BEACON** v LINK pošle jeden hned.

![Slyšený beacon](../img/ohf-guide-beacon.png)

Beacon OK4DC, jak ho slyšíte: **1** krátký burst 500 Hz. · **2** Ve výpisu vysílání, s lokátorem
a výkonem. · **3** V HEARD. · **4** BEACON pošle hned váš vlastní.

### Když to nejde

- **Nic se nevysílá:** podívejte se na **TX HOLD**, **BUSY** (kanál obsazený, klikem přebít) a
  výpis vysílání; datagramy po době fronty propadnou.
- **Protistanice vás neslyší / hlásí špatný TX CHECK:** zkontrolujte ALC (TEST BURST) a snižte
  výkon nebo **Highest gear**.
- **Spojení vázne:** uložte **REPORT** a **RX WAV 30 s** v té chvíli a podívejte se do
  [tabulky níže](#když-spojení-vázne).

## Ovládací prvky

1. **Lišta rádia** ([níže](#lišta-rádia)).
2. **Waterfall.**
3. **LINK** — spojení se stanicí, stav spojení, výpis vysílání, konstelace.
4. **CHAT** — vše přijaté jako text a odesílání.
5. **RAPID QSO** — krátká výměna pro závody, POTA a SOTA.
6. **HEARD** — slyšené stanice.
7. **FILES** — posílání a příjem souborů přes spojení.
8. **PAT MAIL** — pošta Winlink přes spojení ([níže](#pat-mail)).
9. **SETTINGS.**

## Lišta rádia

![Lišta rádia](../img/ohf-radiobar.png)

1. **TRX · kmitočet** — klik otevře **volací kmitočty OHF** podle profilu pásmového plánu
   open-hf-2800 (US FCC, UK RSGB, IARU Region 1/2/3, Unrestricted). **Auto** vybere profil podle
   značky (OK1… → IARU Region 1); jiný lze zvolit v menu a uloží se i do station profile. Preset
   přeladí TRX (dial v USB-D) a nastaví šířku jako upstream: presety **N** přepnou na 500 Hz,
   ostatní na 2,8 kHz (ne během spojení). Po najetí myší ukáže poznámku upstreamu. Jiný kmitočet
   lze zadat pod presety. Když je dial mimo profil (chráněný kmitočet, např. majáky, úsek bez dat,
   šířka nad limit úseku, kanál 60 m), kmitočet zčervená; důvod je v jeho titulku a v patičce
   menu.
2. **CAL PLAN** — sdílená kalibrace TX zisku (jako u RTTY, JTTY, JS8 a WSPR).
3. **Druh provozu**, 4. **Výkon**, 5. **Model**, 6. **AUD1**, 7. **Spojení** — jako na stránce
   RTTY.
8. **2.8 kHz / 500 Hz** — použitá šířka; klik zapne nebo vypne *500 Hz only* (SETTINGS). Ne
   během spojení.
9. **TX HOLD** — dokud svítí, nic nevysílá; rámce ve frontě čekají (a po době fronty propadnou).
   Klik přepíná.
10. **CLEAR / BUSY** — poslech před vysíláním: rámce čekají, dokud je kanál obsazený. Klikem se
    to přebije (stále se čeká na právě přijímaný burst). Na 500 Hz se majáky OHFD 2,5–2,7 kHz nad
    kmitočtem za obsazený kanál nepočítají: volací kanály s nimi sdílíte.
11. **RX** — zachycené bursty / hlavičky / dekódovaná data.

Když je ke spojení připojen addon (například most pro poštovního klienta), ukazuje jeho stav další
štítek.

## Sekce

### Vodopád

![Vodopád](../img/ohf-waterfall.png)

1. **Živé spektrum.**
2. **Vodopád** s vyznačeným 2,8kHz kanálem a čtyřmi 500Hz sloty (600, 1150, 1700 a 2250 Hz).
   Každý dekódovaný burst na něm nechá značku odesílatele a SNR. **Klik na slot** nastaví, kde
   se vysílají úzké bursty.

### LINK

![LINK](../img/ohf-link.png)

1. **Call** — značka stanice, se kterou se spojit (doplní ji klik v HEARD).
2. **Start gear** — `auto` nebo pevný první stupeň; dál se spojení přizpůsobuje samo.
3. **CONNECT** — jeden obrat (CONNECT → CONN_ACK); během spojení se změní na **DISCONNECT**.
   Krátký text, který ještě čeká (do 2048 B), se nejdřív doručí; když to do zhruba 15 s nevyjde, spojení skončí i tak.
4. **ABORT** — okamžitě ukončí spojení na této straně, bez oznámení protistanici.
5. **Stav** — stav, protistanice, stupeň a rychlost, kterou vysíláme, a u posledního přijatého
   burstu SNR, EVM, odchylka kmitočtu (CFO) a rozptyl zpoždění.
6. **TX CHECK** — váš vysílač, jak ho měří protistanice: `clean` s EVM −26 dB nebo lepším
   potvrzuje čistý signál; horší znamená přebuzení (ALC) nebo špatnou zvukovou cestu.
7. **BEACON** — mikro-beacon (jen hlavička) hned teď: značka, lokátor, výkon, příznaky stanice.
8. **ID** — identifikační rámec hned teď (posílá se sám nejvýš po 9 minutách a na konci
   vysílání, dokud běží spojení nebo provoz).
9. **Výpis vysílání** — co se zařadilo a odeslalo, čekání na BUSY/TX HOLD, přijaté rámce se SNR
   a EVM.
10. **Konstelace** posledního dekódovaného burstu (stupeň, modulace, SNR).

### CHAT

![CHAT](../img/ohf-chat.png)

1. **Chat** — CQ, datagramy, chat spojení, rámce APRS (jako řádek TNC2), příchozí soubory; pravý
   sloupec říká, jak řádek přišel: stupeň a SNR, `link`, `APRS`, `QSO`.
2. **To** — `CQ` nebo značka. Bez spojení jde text jako datagram (DGRAM); stanici, se kterou jste
   spojeni, jde přes spolehlivý chat spojení.
3. **Message** — **Enter** odešle.
4. **ACK** — požádá adresovanou stanici o jednorázové potvrzení (jen datagram na značku).
   Bez odpovědi se datagram až dvakrát zopakuje, pak u řádku stojí `no ACK`.
5. **SEND.**
6. **Rychlé datagramy** — `CQ` (`CQ CQ DE <značka> <lokátor>`), `QRZ?`, `73` značce v *To*.
7. **CLEAR.**

**Esc** zastaví probíhající vysílání.

### RAPID QSO

![RAPID QSO](../img/ohf-qso.png)

Krátká výměna na 500Hz slotu pro aktivace POTA/SOTA a závody: jeden burst na relaci.

1. **Profile** — `POTA`, `SOTA` nebo `Contest`: co říká CQ a jak se QSO zapíše (POTA/SOTA dají
   vaši referenci do deníku jako MY_SIG).
2. **My ref** — vaše reference POTA/SOTA.
3. **Exchange** — co posílá ANSWER a TU + NEXT; první slovo je odeslaný RST v deníku.
4. **Gear** — N2 přenese celou výměnu v jednom kódovém slově.
5. **Structured** — posílat kompaktní binární QSO zprávy místo textu (volajícím, kteří je
   používají, se vrací tak jako tak).
6. **Calling you** — stanice, které volaly: SNR, slot, co řekly a před jakou dobou. **Klik**
   na stanici ji vybere k práci.
7. **Working** — stanice, se kterou se pracuje.
8. **CQ**, 9. **ANSWER** (vaše výměna pracované stanici), 10. **TU + LOG** (TU 73, pak zápis),
   11. **TU + NEXT** (zápis, TU a výměna dalšímu volajícímu v jednom burstu), 12. **RPT**
   (poslední datagram znovu; protistanice obě kopie sloučí, +3 dB), 13. **CANCEL** (zahodí, co
   ještě čeká na odeslání).
14. **Zapsáno** — kolik QSO tato relace zapsala.
15. **VIEW LOG** — otevře QRPLog na deníku **OHF**.
16. **ADIF** — QSO této relace jako ADIF (formát záznamu open-hf-2800, `MODE=DATA`).

### HEARD

![HEARD](../img/ohf-heard.png)

1. **Slyšené stanice** — z beaconů, datagramů a rámců spojení: stáří, SNR, slyšený stupeň,
   stupeň, který stanice doporučuje pro spojení (široký/úzký), lokátor, výkon, slot a příznaky
   z jejího beaconu (QRP, POTA, SOTA, IGATE, BBS, WINLINK, SPOTTER). **Klik na řádek** dá značku
   do LINK, do *To* v CHAT (a do Call v QRPLogu).

### FILES

![FILES](../img/ohf-files.png)

1. **Choose file**, 2. **SEND FILE** — přes spolehlivý souborový proud aktuálního spojení;
   protistanice soubor ověří SHA-256.
3. **Přijaté soubory** — jméno, velikost, odesílatel, ✓ když kontrolní součet sedí; klikem se
   stáhnou. Zůstávají v záložce, dokud se nezavře.
4. **STOP** (odesílání) a **STOP RECEIVING** (příchozí soubor) — ukončí ten jeden přenos; spojení
   zůstane. Jen dokud to umí i protistanice (open-hf-2800 v0.5.3 nebo novější).

### PAT MAIL

![PAT MAIL](../img/ohf-pat.png)

**PAT** posílá a stahuje e-maily Winlink přes spojení OHF: stačí telefon, rádio a rozhraní, bez
PC a bez klientského programu Winlink. Je to JavaScriptový port částí
[Pat](https://github.com/la5nta/pat) a [wl2k-go](https://github.com/la5nta/wl2k-go) od Martina
Hebnese Pedersena, LA5NTA (licence MIT): protokol B2F, komprese LZHUF a zabezpečené přihlášení.
**Není to Pat.** Spolupracuje se sítí Winlink a není s Winlink Development Team ani s Amateur
Radio Safety Foundation spojen ani jimi schválen. Pošta jde winlinkovým proudem spojení (proud 5)
stejně jako ve winlinkovém portu samotného open-hf-2800, takže na druhé straně může být jiný
WIFILT nebo Pat či Winlink Express nad open-hf-2800.

1. **Gateway / station** — volaná značka.
2. **Connect to:**
   - **P2P station** — jiná stanice s PAT, Patem nebo Winlink Expressem v režimu P2P.
   - **Winlink gateway** — brána, která přijímá spojení OHF.
3. **CONNECT & EXCHANGE** — zavolá s nastavením CONNECT z [LINK](#link). Jakmile protistanice
   odpoví, PAT se přihlásí, nabídne OUTBOX a převezme, co pro tuto značku čeká. Po výměně se
   spojení samo zavře. Během jiného spojení výměnu spustit nelze.
4. **STOP** — zavře spojení hned. Co nedoběhlo, zůstane, kde bylo, a půjde příště.
5. **Průběh** — každý krok (volání, handshake, přihlášení, odesílání, příjem) s pruhem pro právě
   přenášenou zprávu; na konci *odesláno / přijato / odloženo / už tam bylo*. Volání, na které
   nikdo neodpoví, nebo které stránka nesmí odvysílat (rádio není připojené, běží kalibrace TX…),
   tu skončí s důvodem.
6. **Složky** — INBOX, OUTBOX, SENT, ARCHIVE s počty. Odeslané zprávy jdou do SENT; zpráva, kterou
   protistanice už měla, se počítá jako odeslaná.
7. **COMPOSE** — nová zpráva:
   - **To** a **Cc** berou značky (`OK4DC`, tedy `OK4DC@winlink.org`) i běžné e-mailové adresy.
     Předmět nesmí být prázdný, systém Winlink takovou zprávu odmítne.
   - Přílohy; **Shrink images** (PAT SETTINGS, výchozí zapnuto) přeuloží obrázky jako JPEG
     s nejvýš 1024 px.
   - Pod textem velikost **na pásmu** (komprimovaná) a jak dlouho potrvá: rychlostí spojení,
     pokud je navázané, jinak při G1 (600 b/s) a při 2,6 kb/s.
   - **P2P only** — nikdy přes bránu, jen přes spojení P2P se stanicí, které je adresovaná.
   - **SAVE TO OUTBOX** — nic se neodešle, dokud neproběhne výměna.
8. **Seznam** — klikem se zpráva otevře; lze stáhnout přílohy, odpovědět, přeposlat, archivovat
   nebo smazat (v OUTBOX upravit nebo smazat).
9. **PAT SETTINGS:**
   - **Winlink password** — pro zabezpečené přihlášení na bránách (heslo k účtu winlink.org).
     Je uložené v rozhraní, takže se jím přihlašuje každý prohlížeč této stanice. Kdokoli v této
     síti si ho může přečíst, stejně jako token GIT LOG SYNC; na rozdíl od něj **není** v záloze
     konfigurace. První spojení nové značky založí účet a zpráva „Your New Winlink Account“
     přinese heslo: PAT ho vyplní, stiskněte **SAVE**.
   - **Answer P2P mail calls** — dokud je zapnuté **Accept links** (SETTINGS), stanice, která se
     s touto spojí, dostane výměnu pošty místo chatu a souborů. Pro chat z klávesnice nechte
     vypnuté.

**Pošta** zůstává v tomto prohlížeči (IndexedDB) jako závodní deník; jiný prohlížeč má vlastní
schránku. PAT nemá telnet, funguje jen přes rádio. Zatím chybí: seznam bran, formuláře, hlášení
polohy, katalog INQUIRY.

### SETTINGS

![SETTINGS](../img/ohf-settings.png)

1. **TRX RF power** — zapíše se do rádia při otevření stránky a po obnovení spojení s rádiem.
2. **500 Hz only** — jen G0 a stupně N; stránka nepřejde na širokou, dokud to neodškrtnete.
3. **Narrow slot** — nosná 500Hz burstů, které tato stanice vysílá.
4. **Datagram gear** — pro CQ a chat bez spojení (G1 odolný široký, G0 odolný 500Hz).
5. **Beacon** — pravidelný mikro-beacon, dokud neběží spojení (jen při volném kanálu); lokátor se
   bere z SETUP → Identity.
6. **Beacon width** — zapnuto: 500Hz beacon (G0) na úzkém slotu; vypnuto: 2,8 kHz (G1).
7. **Příznaky stanice v beaconech.**
8. **TEST BURST 10 s** — kalibrační signál: skutečný burst (G4, v režimu 500 Hz N1) ve smyčce bez
   mezer, takže rádio vidí skutečné špičky burstů. **Sledujte ALC — musí zůstat na nule**; bursty
   se vysílají se špičkou na kalibrované úrovni tónu z CAL PLAN, takže široké stupně potřebují
   čistý vysílač. Esc ho zastaví.
9. **REPORT** — diagnostický soubor: nastavení, stav spojení, poslední bursty s měřeními, výpis
   událostí.
10. **RX WAV 30 s** — posledních 30 s přijatého zvuku tak, jak ho slyšel dekodér.
11. **Highest gear** — výš se spojení 2,8 kHz nikdy nepřizpůsobí (spojení 500 Hz neomezuje). Snižte, když protistanice hlásí špatné
    EVM od vás.
12. **Accept links** — odpovídat na příchozí CONNECT (vypnuto: stanice jen volá ven).
13. **Monitor datagrams** — ukazovat i datagramy mezi jinými stanicemi.
14. **ACK anycast** — odpovídat na žádosti o ACK poslané na CQ, nejen na vaši značku.
15. **Narrow slots RX** — poslouchat i na čtyřech 500Hz slotech (víc CPU; na telefonu může být
    lepší vypnout).
16. **Queue expiry** — zahodit rámec, který tak dlouho čekal na volný kanál nebo TX HOLD.

Nastavení je součástí profilu stanice (`/js8-config.json`), takže jiný prohlížeč na téže stanici
začne se stejným.

## Na rádiu

Obrázky níže pocházejí ze skutečného spojení dvou stanic WIFILT: **IC-7610** (OK4DC,
kabelem, 30 W, WIFILT na PC) a **IC-705** (OK1HRA, přes Wi-Fi, 10 W, WIFILT na ESP32), obě do umělé
zátěže, na 14,105 MHz USB-D. Je vidět strana OK4DC.

![Spojení na rádiu](../img/ohf-air-main.png)

1. **Model** — IC-7610 této stanice. Červený **CAL PLAN** vedle říká, že pro pásmo 20 m nemá toto
   rádio kalibraci.
2. **2.8 kHz** — používají se široké stupně.
3. **Vodopád** — živé spektrum přes 2,8 kHz kanál. Pod ním jsou 500 Hz sloty a slyšené značky
   s jejich SNR.
4. **Statistika spojení** — spojení s OK1HRA je CONNECTED a vysílá se na **G5** (6,8 kb/s ve
   vzduchu). OK1HRA přichází se SNR 24 dB a EVM −20 dB, o 2 Hz mimo kmitočet, s rozptylem
   zpoždění 0,70 ms. **TX CHECK** je nejlepší EVM, jaké protistanice naměřila na vašich
   burstech. Nejvyšší stupně potřebují zhruba −26 dB.
5. **Konstelace** posledního přijatého burstu: G5, 32-APSK.
6. **Log vysílání** — každý přijatý burst s rychlostním stupněm, SNR a EVM a každé odeslané potvrzení (SACK).

![Chat a soubory přes spojení](../img/ohf-air-files.png)

1. **Spojení v logu chatu** — volání, odeslaný soubor (8767 B), přijatý soubor (6848 B,
   SHA-256 OK) a řádek chatu od protistanice.
2. **Přijatý soubor** — ✓, když sedí kontrolní součet; kliknutím se stáhne.

### Nastavení rádia

Podle [návodu k nastavení](https://github.com/NT7S/open-hf-2800/blob/main/docs/08-operator-setup-guide.md)
open-hf-2800 (NT7S):

- **USB-D** (USB se zapnutým DATA), na všech pásmech.
- **RX filtr aspoň 3 kHz** (FIL1). Filtr 2,4 kHz stačí zhruba do G4; stanice výše měly 3,6 kHz.
  **Šířka TX pro data široká** (TBW WIDE, asi 100–2900 Hz).
- **NB, NR, kompresor, automatický i ruční notch vypnuté.**
- Doporučuje se **AGC SLOW nebo MID**. FAST tu neudělal měřitelný rozdíl.
- **Zdroj modulace je LAN**: na IC-7610 DATA1 MOD = LAN, na IC-705 DATA MOD = WLAN.
- **CAL PLAN** pro pásmo a výkon, pak **TEST BURST** v SETTINGS: **ALC musí zůstat na nule.**
  Široké stupně potřebují lineární vysílač, takže nepoužívejte víc výkonu, než trasa potřebuje.

### Co to udělá na dvou skutečných rádiích

Naměřeno 11. 12. 2026 se stanicemi výše:

| Test | IC-705 → IC-7610 | IC-7610 → IC-705 |
|---|---|---|
| **Spojení**, soubor 12 kB | **2657 b/s**, stupeň G5 | **1869 b/s**, stupeň G4 |
| Navázání spojení (CONNECT) | 6 s | — |
| Datagram G1–G5 | dekódován | dekódován |
| Datagram G6 | 1 ze 3 | nedekódován |
| Datagram G7 | nedekódován | nedekódován |

500 Hz stupně G0, N1 a N2 se dekódovaly oběma směry, N3 jedním. 500 Hz spojení přeneslo 1,5 kB
rychlostí 130 b/s a 66 b/s. Tyto 500 Hz hodnoty jsou změřené ještě před opravami časování
popsanými níže, takže čekejte lepší.

**G6 a G7 omezují rádia.** EVM burstů z obou rádií zůstává na −18 až −21 dB i při SNR 25–33 dB,
a 64- a 128-APSK potřebují lepší. Samotný interfejs to není: celou softwarovou cestou (48 kHz →
8 kHz, µ-law tam i zpět) si burst drží EVM −36 dB. Spojení si stupeň volí samo. Když vám
protistanice opakovaně hlásí špatný TX CHECK, snižte **Highest gear** v SETTINGS.

### Časování vysílání

ARQ spojení je rychlé střídání: burst, potvrzení protistanice, další burst. Přes ICOM-LAN
rozhodují tři věci o tom, zda se okraje každého burstu dostanou do éteru:

- **Předstih PTT** — každý burst začíná 150 ms ticha. Interfejs zaklíčuje rádio a pustí audio
  v tomtéž okamžiku, a bez předstihu IC-705 přes Wi-Fi usekával prvních 60–100 ms burstu. Tam
  leží preambule, takže protistanice burst vůbec nezaznamenala. Samo open-hf-2800 čeká 120 ms
  (`ptt_lead_ms`).
- **TX buffer rádia** — audio, které rádio drží, než ho přehraje. U IC-705 sleduje naměřený
  jitter Wi-Fi (300–500 ms). Rádio na kabelu má pevně 300 ms. Při 150 ms nechával IC-7610 asi
  v každém třetím burstu díru 20–40 ms: hlavička se dekódovala, data se ztratila. IC-705 přes Wi-Fi takhle
  ztratila 7 z 20 burstů, při 300 ms žádný.
- **Uvolnění PTT** — PTT drží ještě po dobu bufferu rádia plus 50 ms po posledním paketu, aby
  rádio přehrálo, co má. Než se to opravilo, IC-705 ztrácel poslední třetinu sekundy každého
  burstu.

Všechno se děje samo a nic se nenastavuje. Prodlužuje to ale dobu burstu, s čímž časovače
spojení počítají.

### Když spojení vázne

Uložte **REPORT** a **RX WAV 30 s** (SETTINGS) v okamžiku, kdy se to děje. Report vypisuje každý
burst s jeho SNR a EVM, WAV obsahuje to, co slyšel dekodér.

| Co vidíte | Pravděpodobná příčina |
|---|---|
| `RX Hdr=OK … Pay=CRC_FAIL` se SNR kolem 0 dB, zatímco jiné bursty téže stanice mají 25 dB a víc | **Díra uvnitř burstu**: vysílajícímu rádiu došlo TX audio (Wi-Fi, zaseknutá síť). V RX WAV je uprostřed burstu krátký propad do ticha. |
| Bursty protistanice jsou na vodopádu, ale počet RX neroste | **Useknutý začátek burstu** (chybí preambule). Vysílající stanice potřebuje verzi s předstihem PTT a její rádio musí klíčovat bez zpoždění (VOX vypnutý, PTT přes CAT). |
| Selhávají jen nejvyšší stupně, s EVM −18 až −21 dB | **Linearita**: ALC nad nulou, příliš velký výkon, úzká šířka TX nebo úzký filtr. Snižte **Highest gear**. |
| Jeden směr je mnohem pomalejší než druhý | **Ztrácejí se potvrzení pomalejší strany**. Vysílač opakuje a padá na nižší stupně. V reportu protistanice hledejte chybějící `RX SACK`. |
