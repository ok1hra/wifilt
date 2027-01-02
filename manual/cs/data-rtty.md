# DATA → RTTY-ICOM

**Adresa:** `/rtty.html` · [English](../en/data-rtty.md) · [Obsah manuálu](README.md)

Úplná stanice Baudot RTTY (45,45 Bd, shift 170 Hz): živé spektrum a vodopád, dekodér zapisující
do RX záznamu a jednořádkový composer, který vysílá. Demodulace běží v prohlížeči na síťovém audiu
rádia. Potřebuje rádio na ICOM-LAN a drží jedinou session rádia jako ostatní stránky DATA. Totéž
RTTY je jako plovoucí [paletka v QRPLogu](qrplog.md#paletka-rtty) pro závody; **všechna nastavení
patří této stránce**.

**Způsob vysílání určuje druh provozu rádia** — žádný přepínač není:

| Druh provozu rádia | Vysílání | Kliknutí do vodopádu posune |
|---|---|---|
| `RTTY`, `RTTY-R` | skutečné FSK klíčované interfejsem (nebo zařízením TrxNet, viz *FSK output*) | ladění rádia |
| `USB-D`, `LSB-D` | AFSK audio přes síťové spojení rádia | tón audia |

![RTTY-ICOM](../img/rtty-main.png)

## Ovládací prvky

1. **Lišta rádia** ([níže](#lišta-rádia)).
2. **Waterfall** — živé spektrum a vodopád.
3. **RX** — dekódovaný text.
4. **TX** — composer.
5. **SETTINGS.**

## Lišta rádia

![Lišta rádia](../img/rtty-radiobar.png)

1. **TRX · kmitočet** — kmitočty RTTY IARU Region 1 (160–10 m). Červeně jen tehdy, když mark padne
   mimo **všechny** datové úseky pásem (RTTY se pracuje kdekoli v úseku).
2. *(TIMETABLE — rozvrh kmitočtů jako u [JS8](data-js8call.md#rozvrh-kmitočtů); na snímku skrytý)*
3. **CAL PLAN** — jen v USB-D/LSB-D: skutečné FSK nemá úroveň audia ke kalibraci.
4. **Druh provozu** — určuje cestu vysílání výše.
5. **Výkon** — RF výkon rádia.
6. **Model** — co rádio nahlásilo.
7. **AUD1** — `ready`, jakmile běží audio.
8. **ONLINE / OFFLINE** — řídicí spojení (s **Reconnect**).
9. **NORMAL / REVERSE** — prohodí mark a space **jen pro dekódování** (stanice vysílající
   obráceně). Vaše vlastní vysílání je samostatné *TX polarity*. Při skutečném FSK se nastaví z
   *RTTY Keying Polarity* rádia (čte se, nikdy nezapisuje).
10. **SQL** — úroveň squelche; klik ho vypne/zapne.
11. **SNR** — poměr mark/space u posledního znaku (pomůcka pro čtení, ne kalibrovaná hodnota).

Během klíčování má stránka červený rámeček a vodopád je zakrytý.

## Sekce

### Vodopád

![Vodopád](../img/rtty-waterfall.png)

1. **Hlavička** — přijímaný rozsah a zvětšení **100 / 200 / 400 %** kolem tónu v okamžiku stisku.
2. **Živé spektrum** s čarami mark/space (červená a zelená) a údajem marku.
3. **Vodopád** — **kliknutím ladíte** (ladění rádia v FSK, tón v AFSK); najetí ukáže náhled
   dvojice čar. Během vlastního vysílání je prázdný.

Při skutečném FSK dekodér následuje *RTTY Mark Frequency* rádia (1275 / 1615 / 2125 Hz, u TS-480
za local-trx menu 43) — jen v paměti.

### RX — dekódovaný text

![RX](../img/rtty-rx.png)

1. **CLEAN** — prostý text v pořadí dekódování místo časově zarovnané pásky (sdíleno s paletkou
   QRPLogu).
2. **CLEAR** — vymaže záznam.
3. **Záznam** — s oběma dekodéry dva sloupce (jeden, když je některý vypnutý, viz SETTINGS 5): **DEC 1** (čte každý bit uprostřed) a
   **DEC 2** (na PC/Raspberry Pi neuronový **DeepRTTY**, o ~4 dB citlivější, text přichází po 8s
   kusech; na krabičce průměrující dekodér). Čtěte nejdřív DEC 1, při zkomolení se podívejte do
   DEC 2. Jas = síla (zelená = velmi silný). **Kliknutím na slovo** ho vložíte do Call/Exch v
   QRPLogu; během míření text stojí (oranžový rámeček).

### TX — vysílání

![TX](../img/rtty-tx.png)

1. **Message** — až 200 znaků; **Enter odešle** (žádné tlačítko SEND ani potvrzení).
2. *(ABORT — objeví se během vysílání; totéž dělá `Esc`)*
3. **Stav** — `idle`, vysílání, průběh.

Závodní kódy se lépe posílají z QRPLogu, jehož makra je sestaví.

### SETTINGS

![Nastavení](../img/rtty-settings.png)

1. **TRX RF power** (+ **SET**) — zapíše se do rádia při otevření stránky a po obnovení spojení.
2. **FSK output** — `Internal` (GPIO tohoto zařízení; PC, Raspberry Pi a telefon ho nemají) nebo `External (TrxNet device)` s **NET_ID**
   a živým seznamem zařízení. Pro celou stanici (používá ho i QRPLog).
3. **TX polarity** — co vysílá vaše AFSK (nezávisle na RX přepínači REVERSE).
4. **Squelch level** — 1–10 dB nad šumem (výchozí 3).
5. **Classic decoder (DEC 1)** a **Second decoder (DEC 2)** — každý sloupec má vlastní
   přepínač; aspoň jeden zůstane zapnutý (poslední nejde odškrtnout). Na PC, Raspberry Pi a
   Windows se druhý jmenuje **DeepRTTY decoder (DEC 2)** a pod ním je jeho stav; na krabičce je
   to průměrující dekodér. S vypnutým klasickým ukazuje záznam jen DEC 2 — DEC 1 dál běží na
   pozadí pro SNR, AFC a AUTOTUNE. Paletka v QRPLogu se řídí oběma přepínači.
6. **Unshift on space (USOS)** — po mezeře zpět na písmena; vypněte pro stanici, jejíž `599 001`
   vychází jako `599 PPQ`.
7. **Default TX/RX tone** — nižší tón, 500–2700 Hz (AFSK).
8. **AFC** — *dekodér* sleduje drift protistanice (váš TX tón se nikdy nehýbe); 9. **AFC rate**
   (Hz na znak), 10. **AFC max deviation** (≤ 180 Hz).
11. **FSK mark frequency** — 1275 / 1615 / 2125 Hz; použije se, jen když rádio nejde přečíst.
12. **TrxNet text stream** — dekódovaný a vysílaný text do TrxNet (`/rtty1`, `/rtty2`,
    `/rtty-tx`) pro zařízení, která se přihlásí.

Úroveň AFSK je sdílená kalibrace CAL PLAN (jen USB-D).
