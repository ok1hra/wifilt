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

### RX

![RX](../img/jtty-rx.png)

1. **Band activity** — vše dekódované: UTC, SNR, kmitočet audia, text.
2. **RX frequency ±70 Hz** — popisek druhého záznamu.
3. **RX frequency** — co je blízko RX kmitočtu, cokoli s vaší značkou a co vysíláte (červeně,
   `TX`). Zpráva roste rámec po rámci (oranžový kurzor); `…` = chybějící rámec. CQ zeleně, zprávy
   s vaší značkou načervenale.
4. **CLEAR.**

**Kliknutí na slovo** → Call/Exch v QRPLogu. **Dvojklik na řádek** → naladit stanici a převzít její
značku do *DX call*.

### TX

![TX](../img/jtty-tx.png)

1. **DX call** (`%H`), 2. **Exch** (`%E`), 3. vaše značka (`%M`, ze SETUP).
4. **F1–F8** — funkční klávesy WSJT-X (`CQ %M CQ`, `%H %E`, `%H TU CQ %M CQ`, `%M`, `%H`,
   `TU NOW %Q %E`, `%H AGN?`, `%E`), posílané jako úsporné nativní rámce; klávesa, jejíž značka
   nebo kód se nevejde, se odmítne.
5. **Message** — **Enter** odešle celou zprávu (počítadlo ukazuje rámce a sekundy).
6. **LIVE** (nebo **Alt+J**) — živé psaní (WSJT-X 3.3): začne hned vysílat a posílá, co píšete, za
   pochodu, mezi tím výplňové rámce `<<<<<`; **Enter** ho ukončí, skončí i po době nečinnosti.
   **Esc** nebo **ABORT** zastaví jakékoli vysílání; jedno vysílání nikdy nepřesáhne 180 s.

### SETTINGS

![Nastavení](../img/jtty-settings.png)

1. **TRX RF power**, 2. **TX offset**, 3. **Hold TX** (ponechat TX kmitočet při kliknutí jinam),
   4. **Live entry** (a jeho zastavení při nečinnosti).
5. **RX offset**, 6. **F Tol**, 7. **Search band** (výchozí 1200–1800 Hz; širší stojí výkon CPU),
   8. **Exchange profile**.
9. **Function keys** — úprava F1–F8 (**DEFAULTS** je vrátí).
10. **TrxNet text stream** — dekódované JTTY na `/jtty-rx`, vysílání na `/jtty-tx`.

Spojení JTTY se v QRPLogu zapíše jako **JTTY** (ADIF `MODE=MFSK SUBMODE=JTTY`).
