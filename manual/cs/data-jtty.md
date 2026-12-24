# DATA → JTTY

**Adresa:** `/jtty.html` · [English](../en/data-jtty.md) · [Obsah manuálu](README.md)

JTTY je druh provozu klávesnice–klávesnice z WSJT-X 3.2: pracuje se jako s RTTY (vysílá se kdykoli,
bez slotů), ale je to 4tónové GFSK se silnou opravou chyb — přijme se až kolem −14 dB a rámec
dorazí buď správně, nebo vůbec. Rámec trvá 1,888 s a je široký ~127 Hz; zpráva má 1–16 rámců, nejvýš
80 znaků. Kompatibilní s WSJT-X 3.2/3.3. Potřebuje rádio na ICOM-LAN v **USB-D** a drží jedinou
session rádia. Pro závody je [paletka JTTY v QRPLogu](qrplog.md#paletka-jtty); nastavení patří této
stránce.

![JTTY](../img/jtty-main.png)

## Ovládací prvky

1. **Lišta rádia** ([níže](#lišta-rádia)).
2. **Waterfall.**
3. **RX** — aktivita pásma a RX kmitočet.
4. **TX** — funkční klávesy, zpráva, živé psaní.
5. **SETTINGS.**

## Lišta rádia

![Lišta rádia](../img/jtty-radiobar.png)

1. **TRX · kmitočet** — kmitočty JTTY z WSJT-X (místem setkání je 20 m 14,090); mimo ně červeně.
2. *(TIMETABLE — na snímku skrytý)*
3. **CAL PLAN** — sdílená kalibrace TX zisku.
4. **Druh provozu**, 5. **Výkon**, 6. **Model**, 7. **AUD1**, 8. **Spojení** — jako na stránce RTTY.
9. **F TOL** — jak daleko kolem RX kmitočtu přijímač hledá nejdřív; klik přepíná
   20/50/100/200/500 Hz.
10. **Profil** — `UNKNOWN` / `FIELD DAY` / `ROUNDUP`: jak úsporně se balí váš text (při Roundup se
    `599 001` vejde do jednoho rámce).
11. **DEC** — dekódované rámce a doba posledního přijímacího okna (na telefonu držte hluboko pod
    470 ms).

## Sekce

### Vodopád

![Vodopád](../img/jtty-waterfall.png)

1. **Živé spektrum** se zeleným propustným pásmem RX.
2. **Vodopád** — **kliknutím** na signál tam posloucháte (TX se posune s ním, není-li *Hold TX*);
   **Shift+klik** posune jen TX (červená čára). Každý dekód nechá na vodopádu na 20 s své SNR.

Nad spektrem stojí **značky stanic, které vysílají**: červená volá vás, zelená volá CQ, žlutá je vaše
vlastní, bílé jsou ostatní. Popisek zůstane 60 s od posledního příjmu. **Kliknutím** na něj se tam
naladíte a značka se převezme do *DX call*.

### RX

![RX](../img/jtty-rx.png)

1. **Band activity** — vše dekódované: UTC, SNR, kmitočet audia, text.
2. **RX frequency ±70 Hz** — popisek druhého záznamu.
3. **RX frequency** — co je blízko RX kmitočtu, cokoli s vaší značkou a co vysíláte (červeně,
   `TX`). Zpráva roste rámec po rámci (oranžový kurzor); `…` = chybějící rámec. CQ zeleně, zprávy
   s vaší značkou načervenale.
4. **CLEAR.**

**Kliknutí na slovo** → Call/Exch v QRPLogu. **Shift+klik** → *Rcvd*, **Ctrl+klik** → *Call next*.
**Dvojklik na řádek** → naladit stanici a převzít její
značku do *DX call*.

### TX

![TX](../img/jtty-tx.png)

1. **DX call** (`%H`), 2. **Exch** — co vysíláte (`%E`); pořadové číslo se s každým zapsaným
   spojením zvýší. Vysílá se bez `599`: JTTY se buď přijme, nebo ne.
3. **Rcvd** — přijatý kód, 4. **Call next** (`%Q`) — kdo přijde na řadu po tomto spojení.
5. **Run / S&P / Chat** — sady funkčních kláves jako ve WSJT-X 3.3.
6. **Enter sends message** — když není nic napsáno, Enter odešle to, co ve spojení následuje; ta
   klávesa je orámovaná. Run: F1 CQ → F2 kód → F3 TU (zapíše). S&P: F4 vaše značka → F2 → F3.
   V sadě Chat je místo toho **MyCall: prefix**: relace, která vás nejmenuje, začne `OK1HRA: `.
7. **F1–F8**, **Shift+F1–F8** — po najetí myší je vidět, co klávesa vyšle. *TU Now* (F6) poděkuje,
   zapíše tuto stanici a jedinou relací začne spojení s *Call next*.
8. **Message** — **Enter** zprávu odešle; **Ctrl+↑ / Ctrl+↓** vrací dřívější relace.
9. **LIVE** (nebo **F9**, **Alt+J**) — živé psaní: začne hned vysílat a posílá, co píšete, za pochodu,
   mezi tím výplň `<<<<<`; **Enter** ho ukončí, skončí i po době nečinnosti.

**Esc** nebo **ABORT** zastaví jakékoli vysílání; jedno vysílání nikdy nepřesáhne 180 s.
**F10** skočí do *DX call*.

Klávesa, která zapisuje (F3, F6), uloží spojení do deníku **JTTY** v QRPLogu; ten vznikne s prvním
spojením. Jedete-li závod z vlastního deníku QRPLogu, použijte tamní
[paletku JTTY](qrplog.md#paletka-jtty).

### SETTINGS

![Nastavení](../img/jtty-settings.png)

1. **TRX RF power**, 2. **TX offset**, 3. **Hold TX** (ponechat TX kmitočet při kliknutí jinam),
   4. **Live entry** (a jeho zastavení při nečinnosti).
5. **RX offset**, 6. **F Tol**, 7. **Search band** (výchozí 1200–1800 Hz; širší stojí výkon CPU),
   8. **Exchange profile**.
9. **Sada** — její název a co Enter prochází. **DEFAULTS** vrátí vestavěnou sadu, **COPY** vytvoří
   vlastní.
10. **Function keys** — popisek a makro: `%M` vaše značka, `%H` DX call, `%Q` Call next, `%E` kód,
    `%N` pořadové číslo, `%G` lokátor, `%R` report; `%[` zaklíčovat, `%]` odeslat a odklíčovat,
    `%L` zapsat spojení. Bez `%[` a `%]` klávesa jen přidá svůj text do zprávy.
11. **TrxNet text stream** — dekódované JTTY na `/jtty-rx`, vysílání na `/jtty-tx`.

Spojení JTTY se v QRPLogu zapíše jako **JTTY** (ADIF `MODE=MFSK SUBMODE=JTTY`).
