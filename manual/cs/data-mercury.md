# DATA → Mercury — přenos souborů

**Adresa:** `/mercury.html` · [English](../en/data-mercury.md) · [Obsah manuálu](README.md)

Přenos souborů mezi dvěma stanicemi na KV: zavolat stanici, vyměnit soubor, zavěsit — poloduplex s
úplným potvrzováním ARQ. V prohlížeči běží skutečný modem Mercury v2 / HERMES na síťovém audiu
rádia. Potřebuje rádio na ICOM-LAN a drží jedinou session rádia.

![Mercury](../img/mercury-main.png)

## Ovládací prvky

1. **Lišta rádia** ([níže](#lišta-rádia)).
2. **Waterfall** — 500–2700 Hz, jen pro čtení (modem si šířku pásma volí sám).
3. **CALL A STATION** — volání a CQ.
4. **CONNECTION TEST** — co změřilo navázání spojení.
5. **STATUS** — objeví se jen během spojení ([níže](#status)).
6. **SEND A FILE.**
7. **SETTINGS.**

## Lišta rádia

![Lišta rádia](../img/mercury-radiobar.png)

1. **TRX · kmitočet** — vlastní předvolby Mercury (zvyklost bran Winlink ARDOP/VARA, mimo kanály
   JS8).
2. **TIMETABLE** — přelaďuje, kdykoli Mercury monitoruje; splatná změna počká na konec probíhající
   relace.
3. **CAL PLAN** — vlastní kalibrace Mercury, klíčovaná **burstem DATAC1** (jeho špičky jsou ~7,5 dB
   nad stálým tónem). Do změření červené `NOT CALIBRATED`.
4. **Druh provozu**, 5. **Výkon** (zde jen zobrazení; výkon Mercury je v SETTINGS), 6. **Model**,
   7. **AUD1**, 8. **Stav spojení.**
9. **LISTEN** — zapnuté = stanice **smí bez obsluhy odpovědět na příchozí CALL** a kontrolka svítí
   červeně. Vypnuté = Mercury není dosažitelný (vodopád a audio běží dál).

## Sekce

### Volání stanice a CQ

![Volání](../img/mercury-call.png)

1. **Station callsign** — koho volat.
2. **Sked** — volitelný čas volání (prázdné = hned).
3. **CALL** — vytočit; navázání CALL/ACCEPT se samo opakuje (SETTINGS). Vyžaduje vaši značku v SETUP
   a aktivní relaci.
4. **CQ** — rozhlásit vaši značku komukoli, kdo poslouchá; odpovědi se objeví vedle
   (`Heard: OK2XYZ (50 Hz)`).

### Test spojení

![Test spojení](../img/mercury-test.png)

1. Po přijetí volání: protistanice, SNR oběma směry a zvolený druh provozu, např.
   `Connected with OK2XYZ · SNR RX +4 dB / TX +2 dB · Recommended mode: DATAC3`.

### STATUS

![Stav spojení](../img/mercury-status.png)

1. Jen během spojení: živé SNR oběma směry, druh provozu a rychlost obou stran a kolik rámců
   přišlo čistě nebo se opakovalo.

### Odeslání souboru

![Odeslání souboru](../img/mercury-transfer.png)

1. **File** — výběr souboru; velikost se ukáže hned.
2. **Odhad** — po spojení, jak dlouho odeslání potrvá při aktuálním druhu provozu.
3. **SEND** — povolené, když je vybraný soubor a spojení navázané. Následuje ukazatel průběhu a
   počet bajtů; **CANCEL** přenos zastaví (a ukončí spojení).

Příchozí soubor potřebuje jen zapnutý LISTEN: stáhne se sám a objeví se jako odkaz. Přerušený příjem
si ponechá přijaté bajty a při dalším spojení se stejnou stanicí pokračuje. Otevřete-li Mercury
jinde během přenosu, řekne který — *Mercury transfer "foto.jpg", 43% done… Take over and cancel?*

### SETTINGS

![Nastavení](../img/mercury-settings.png)

1. **Power** a 2. **SET** — vlastní vysílací výkon Mercury (vlastní hodnota, nesdílí se s
   JS8/WSPR); prázdné = výkon rádia nechat být.
3. **CALL / ACCEPT / DATA / DISCONNECT retries** (výchozí 4 / 4 / 10 / 2).
4. **CALL/ACCEPT interval** — sekundy mezi pokusy; `0` = vlastní tabulka Mercury.
5. **Retry-downgrade threshold** — počet opakování jednoho rámce před vynuceným pomalejším
   druhem provozu (výchozí 2).
6. **Mode ceiling** — nejrychlejší druh provozu pro vaše vysílání (výchozí DATAC3).
7. **Transfer size limit** — KiB (výchozí 200, pevný strop 250).
8. **SAVE** — zapsat do interfejsu; 9. **RESET TO DEFAULTS** — vyplní tovární hodnoty (pro uložení
   SAVE).

Nastavení je uloženo v interfejsu (vidí ho každé zařízení) a platí od další relace CALL nebo LISTEN;
během relace je sekce zamčená.
