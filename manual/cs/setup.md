# SETUP — nastavení

**Adresa:** `/setup` · [English](../en/setup.md) · [Obsah manuálu](README.md)

Vše, co stanice sdílí — síť, identita, rádia, DX cluster, TrxNet — se nastavuje zde. Každý
druh provozu má vlastní nastavení na své stránce (vedou tam tlačítka v části *Calibration and
modes*). Obrázky jsou z linuxové verze (`WIFILT-LINUX`); krabička ESP32 má v kroku 1 navíc
sekci **WiFi** a nemá *Remote access*.

![SETUP](../img/setup-main.png)

## Ovládací prvky

1. **Legenda štítků** — každá sekce nese štítek, kde jsou její hodnoty uloženy:

   | Štítek | Uloženo v | Přežije aktualizaci firmware |
   |---|---|---|
   | `eeprom` | NVS v interfejsu | ano |
   | `config` | konfigurační oddíl interfejsu | ano |
   | `live` | nikde — běžící stav | ne, po restartu se vynuluje |
   | `↻ Save & Restart` | sekce se do interfejsu dostane jen tímto tlačítkem | — |

   Řádek nad ní uvádí MAC adresu, verzi firmware a revizi hardware.
2. **Krok 1 · Network** — síť, ve které interfejs je ([níže](#krok-1--síť)).
3. **Krok 2 · Identity** — značka a lokátor.
4. **Krok 3 · Radio** — připojení rádia; tečka vpravo říká, zda odpovídá *právě teď*.
5. **Krok 4 · Audio** — zvukový kanál (na krabičce port 83).
6. **Krok 5 · Transmit check** — jedna kalibrovaná nosná.
7. **Krok 6 · This browser** — zda má tento prohlížeč databázi deníku.

   Kroky nejsou průvodce: každý si svůj stav pokaždé zjistí z toho, co interfejs skutečně
   má uloženo. **Zelená ✓** = hotovo, **oranžové číslo** = jste na řadě, **šedé číslo** =
   blokováno dřívějším krokem, **—** = netýká se. Kliknutím krok otevřete (vždy jen jeden).
8. **What next — a first QSO** — jakmile stanice slyší: **Listen** (JS8, WSPR, RTTY, JTTY;
   nic nevysílá), **Transmit** (kalibrovat, zaškrtnout *Enable radio TX*, poslat heartbeat
   nebo CQ), **Log it** (QRPLog, LOGSYNC). Odškrtá se, když je to v tomto prohlížeči hotové.
9. **When something does not work** — příznaky, na které operátoři opravdu narážejí (žádné
   audio, ztlumené tlačítko TX, PTT bez výkonu, *Modem loading failed*, prázdný deník po
   aktualizaci, podtečení TX) a jejich řešení.
10. **TX audio gain** — změřené kalibrace ALC ([níže](#tx-audio-gain)).
11. **JS8 / WSPR / RTTY / MERCURY SETTINGS** — otevře přímo nastavení (SETTINGS) dané stránky.
12. **DX Cluster**, 13. **Remote CW key**, 14. **Web server**, 15. **TrxNet**, 16. **LOG**,
    17. **LOGSYNC**, 18. **Remote access** (jen Linux; titulek nese stav),
    19. **Remote management of JS8 unattended operation** — pokročilé sekce popsané níže.
    Kliknutím na titulek sekci rozbalíte.
20. **Save & Restart** — zapíše všechny změněné sekce označené `↻ Save & Restart` a
    restartuje interfejs; prohlížeč počká a sám se vrátí. Tlačítko počítá změny, které ještě
    nebyly odeslány.
21. **discard changes** — zahodí neodeslané úpravy.
22. **↓ Download config** — celá konfigurace jako soubor JSON. Stáhněte si ji před každou
    aktualizací firmware a před každým pokusem.
23. **↑ Upload config** — obnoví konfiguraci ze souboru. Při obnově zařízení od nuly ji
    nahrajte **nejdřív**, ještě než cokoli nastavíte ručně.

> **Konfigurační soubor obsahuje hesla a klíče jako prostý text** — hesla WiFi a rádia, klíč
> vzdáleného CW klíče, token GitHubu pro GIT LOG SYNC a párovací kód VPN. Uchovávejte ho
> soukromě. Není v něm: deník (je v prohlížeči — zálohujte v [LOGSYNC](logsync.md)), MSG BOX a
> věci jednoho prohlížeče (korekce hodin, tón RTTY, filtry DXC, otevřené paletky).

## Šest kroků

### Krok 1 — Síť

![Síť](../img/setup-step-network.png)

Linuxová verze používá síť počítače, takže tu není co nastavovat. Na **krabičce ESP32**
obsahuje tento krok sekci **WiFi**: dvě sítě (SSID + heslo). Po startu se krabička připojí k
té uložené síti, která je na příjmu, nejsilnější první; po čtyřech neúspěšných pokusech, nebo
když není žádná, vytvoří vlastní hotspot `WIFILT-AP` (heslo `remoteqth`, `http://192.168.4.1`)
— jen pro tento start.

V režimu AP končí krok tlačítkem **SAVE AND JOIN THE NETWORK**: krabička se připojí k routeru
*a hotspot přitom ještě běží*, a ukáže novou adresu jako odkaz a **QR kód**. Zapište si ji a
pak **Restart and reconnect**. Předtím vyplňte značku (krok 2). V routeru dejte interfejsu
pevnou DHCP adresu; obvykle funguje i `http://wifilt.local`.

### Krok 2 — Identita

![Identita](../img/setup-step-identity.png)

1. **My callsign** — jediné místo, kde se značka mění. DX cluster se s ní přihlašuje, JS8 ji
   vysílá, WSPR ji kóduje, QRPLog s ní zapisuje spojení. Složená značka (`OK1ABC/P`) dostane
   varování: maják WSPR ji neumí zakódovat.
2. **My locator** — platný lokátor (`JO70FD`), nebo souřadnice (`50.0755, 14.4378`), které se
   při opuštění pole převedou. Neplatný lokátor se neuloží.

**CONTINUE** pokračuje dalším krokem.

### Krok 3 — Rádio

![Rádio](../img/setup-step-radio.png)

Řízená část (zobrazí se, dokud rádio není nastavené):

1. Stiskněte **model rádia** (nebo *other / not sure*) — návod se změní na menu tohoto rádia.
2. Na rádiu: u modelů s WLAN `MENU → SET → WLAN Set`: `WLAN` ON, `Connection Type` Station,
   stejný přístupový bod jako interfejs; u modelů s Ethernetem kabel do stejného routeru,
   `DHCP` ON.
3. V síťovém menu rádia nastavte `Network Control` ON a **vymyslete** *Network User ID* a
   heslo — hned je napište do formuláře.
4. **FIND RADIO** prohledá síť a vypíše každé rádio, které odpovědělo; stiskem adresu vyplníte.
5. **VERIFY** se jednou přihlásí a přečte model. Úspěch uloží nastavení a běžící klient je
   hned převezme — **bez restartu**.

Pod tím je sbalený úplný editor **Radio**:

- **USB and CI-V serial baudrate** — jedno nastavení pro celou sběrnici CI-V (1200…115200).
- Záložky **TRX1 / TRX2 / TRX3** — tři sloty. Každý má **Label** (až 10 znaků, jméno na
  tlačítkách QRPLogu), **Connection** (`ICOM-LAN`, `TRXNET`, `CI-V`), **Radio IP address** s
  **Scan**, **Network username/password**, **CI-V address** (hex, `A4` = IC-705), **Peer
  NET_ID** (TrxNet) a **Test & identify radio**. TRX2/TRX3 mají zaškrtávátko zapnutí.
- **LOCAL-TRX** — nasměruje slot na můstek [local-trx](README.md#local-trx) místo skutečného
  rádia (na PC vyplní `127.0.0.1`, CI-V `A6`). Když odpoví, objeví se odkaz *local-trx
  detected — open its settings*.
- **Saved configurations** — pojmenovaný seznam pro slot, který střídá rádia (závodní sestava,
  klubová stanice, local-trx): **Save** uloží slot, výběr jména vyplní formulář (k rádiu se
  dostane při dalším *Save & Restart*), **Delete** ho smaže.
- **Announce WiFi IP via CW on first connect** — interfejs zahraje svou adresu Morseovkou do
  příposlechu. Break-in se vynutí vypnutý, RF gain na minimum — **nikdy nevysílá**.

> **ICOM-LAN smí používat jen jeden slot** — audio cesta a zámek jednoho operátora patří
> jednomu rádiu.

### Krok 4 — Audio

![Audio](../img/setup-step-audio.png)

Zeptá se interfejsu, zda běží jeho zvukový server, a otevře k němu zkušební spojení **z tohoto
prohlížeče**. Zelená uvede port (na PC se může sám přesunout na 8083). Oranžová řekne, která
polovina selhala: server neběží (`setcap` nebo `--audio-port`), nebo k němu tento prohlížeč
nedosáhne (firewall). Po opravě **RECHECK**. Ovládání rádia funguje i bez audia, proto se to
snadno přehlédne.

### Krok 5 — Kontrola vysílání

![Kontrola vysílání](../img/setup-step-transmit.png)

Jedna klíčovaná nosná na pásmu a výkonu, na kterých rádio právě je, s audiem zvyšovaným, dokud
ALC nezačne zabírat. Ověří celý vysílací řetězec (datový režim, audio, PTT, výkon, ČSV) a dá
digitálním druhům provozu úroveň audia. Je to rada, ne podmínka. **RUN THE TRANSMIT CHECK ↗**
otevře kalibraci na stránce WSPR; **SHOW ALL CALIBRATIONS** tabulku níže. U rádia na CI-V nebo
TrxNet ukazuje krok `—` (není síťové audio). Za local-trx potřebuje CAT, které čte měřák ALC,
a směšovač TX úrovně zvukové karty.

### Krok 6 — Tento prohlížeč

![Tento prohlížeč](../img/setup-step-browser.png)

Kroky 1–5 jsou na každém zařízení stejné; deník ne — je v tomto prohlížeči. Oranžové
`no log on this device yet` = tento prohlížeč nemá deník; **OPEN LOGSYNC ↗** ho zkopíruje.

## Sekce

### TX audio gain

![TX audio gain](../img/setup-txgain.png)

1. **Tabulka kalibrací** — pro každé rádio: pásma v řádcích, nastavení výkonu ve sloupcích,
   pod sloupcem druhy provozu, které tímto výkonem vysílají. Zelená = změřeno, oranžová =
   změřeno při jiné úrovni MOD (asi zastaralé), `·` = chybí. Po najetí myší podrobnosti. Jedna
   kalibrace slouží JS8, WSPR i RTTY (USB-D/LSB-D); Mercury má vlastní tabulku.
2. **×** — zapomenout jednu kalibraci.
3. **CALIBRATE (WSPR PAGE) ↗** — jednorázová kalibrace na pásmu a výkonu, na kterých rádio
   *právě je* — nejdřív je nastavte.
4. **Forget all** — zahodit všechny kalibrace.

Celou matici najednou: **CAL PLAN** v horní liště stránek DATA.

### DX Cluster

![DX Cluster](../img/setup-dxcluster.png)

1. **Cluster** — seznam ověřených clusterů a proudů Reverse Beacon Network; výběr vyplní
   adresu a port. *Custom…* je nechá na vás. První položka je **IonoSpotter**,
   `ionospotter.remoteqth.com:7300` (spoty skimmeru z OK).
2. **DXC host** — telnet server, např. `hamqth.com`.
3. **DXC port** — obvykle `7300` nebo `23`.
4. **Rotator map host** — `host` nebo `host:port` IP-rotátoru, na jehož mapě se mají spoty
   zobrazovat. Prázdné = vypnuto (výchozí).
5. **IonoSpotter map in the DX cluster** — přidá do DX clusteru tlačítko **IonoMap**
   ([mapa z IonoSpotteru](dxc.md#ionomap--mapa-z-ionospotteru)). Výchozí vypnuto.
6. **IonoSpotter address** — adresa stránky spotteru, např. `http://192.168.1.20:8074`.
   Prázdné = `https://ionospotter.remoteqth.com`.
7. **Logs in as** — značka z Identity (zde se nic nepíše).

### Remote CW key

![Vzdálený CW klíč](../img/setup-rkey.png)

Klíčování TRX1 z **Paddle2IP** (pastička na M5Stack Dial s vlastním klíčem a příposlechem).

1. **Accept a Paddle2IP** — naslouchat pastičce (výchozí vypnuto).
2. **Keying** — **Radio keyer (CI-V text)**: hrany se dekódují na znaky a odvysílá je klíč
   rádia (asi o znak později; funguje přes ICOM-LAN, CI-V i na PC); **KEY output (cable)**:
   krabička sama spíná svůj konektor KEY v časování operátora (potřebuje kabel do konektoru
   klíče rádia; IC-705 se na ruční klíč přepne samo).
3. **UDP port** — výchozí `5690`; tuto adresu a port zadejte do pastičky.
4. **Shared key** — 32 hex znaků, v obou stejný. Režim KEY output ukazuje navíc **Playout
   delay ms** (LAN 30, internet 80–150, LTE 200+).
5. **Generate** — nový náhodný klíč.
6. **Paddle (LIVE)** — kdo je připojen, stav rádia, WPM, pakety, ztracené/pozdní hrany a
   dekódovaný text.

K vysílání musí být rádio v CW/CW-R se zapnutým BK-IN. Umlklé spojení uvolní klíč do 0,3 s;
jedno stisknutí se usekne po 3 s.

### Web server

![Web server](../img/setup-webserver.png)

1. **Slow page loads down for the radio link** — dokud je připojené rádio ICOM-LAN, soubory
   stránek se posílají jen tak rychle, jak to spojení s rádiem snese (na krabičce výchozí
   zapnuto, na PC vypnuto). Vypněte, když se stránky načítají příliš pomalu a spojení s rádiem
   nikdy netrpělo.
2. **Let other browsers watch the data pages** — zapne [WATCH](watch.md).
3. **Viewers may take RX audio** — diváci mohou poslouchat a vidět vodopád.
4. **Open WATCH** — stránka pro diváky.

### TrxNet

![TrxNet](../img/setup-trxnet.png)

Spojení mezi zařízeními RemoteQTH v síti, rovný s rovným.

1. **Own NET_ID** — identita tohoto zařízení, dvě hex číslice, v síti jedinečná. `00` TrxNet
   vypne.
2. **UDP port** — na všech zařízeních stejný (výchozí `5683`).
3. **Priority prefixes** — prefixy jmen zařízení, která zůstanou v tabulce i když se zaplní
   (výchozí `OI3 ANT`).
4. **Linear amplifier NET_ID** — EXPERT 1K-FA v TrxNet jako `PA.xx`; `00` = žádný. Po
   nastavení dostane QRPLog [paletku PA](qrplog.md#paletka-pa).
5. **Use IP last octet** — vyplní NET_ID z adresy interfejsu.
6. **Network devices (LIVE)** — právě viditelná zařízení s adresou a stářím; **PRIO** značí
   prioritní.

### LOG

![LOG](../img/setup-log.png)

1. **Blocked DXCC list** — jména zemí, jedno na řádek. QRPLog jejich značky odmítne
   (`⛔ BLOCKED`); stránka DATA tyto stanice úplně skryje a vysílání k nim odmítne.

### LOGSYNC

![LOGSYNC](../img/setup-logsync.png)

1. **OPEN LOGSYNC ↗** — stránka [LOGSYNC](logsync.md): záložní soubor, import, synchronizace
   mezi zařízeními. (Každodenní záloha je GIT LOG SYNC v QRPLogu.)

### Remote access

Jen linuxová verze. Stanice v soukromé VPN n2n přes internet, přes supernode na remoteqth.com.
Vše působí hned (bez *Save & Restart*).

![Vzdálený přístup](../img/setup-vpn.png)

1. **State** — `NOT INSTALLED`, `NOT PAIRED`, `OFF`, `CONNECTING`, `CONNECTED · n devices`,
   `SUPERNODE LOST`…; jméno a VPN adresa tohoto zařízení a supernode.
2. **Connected to the VPN** — zapnout/vypnout bez zapomenutí párování.
3. **Device name** + **SAVE** — jak se tento počítač jeví ostatním (VPN adresa se odvozuje z
   něj).
4. **Pairing code** — kód sítě. První zařízení použije **CREATE NEW NETWORK** (zobrazí se,
   dokud není spárováno), každé další zadá kód a **JOIN**.
5. **SHOW**, 6. **COPY**, 7. **QR** — zobrazit, zkopírovat nebo ukázat kód jako QR pro telefon.
8. **Devices in this VPN** — ostatní zařízení: jméno, adresa, přímo / přes supernode, **open ↗**.
   **EXPORT CONNECTION SHEET (.html)** pod nimi stáhne jeden HTML soubor se vším, co potřebuje
   další zařízení: párovací kód a jeho QR, VPN adresy, supernode, community, klíč a šifrování
   a návody krok za krokem pro další WIFILT, linuxový počítač bez WIFILT (s vyplněným příkazem
   `edge`), hin2n na Androidu, řádek do `/etc/hosts` a co dělat, když se nepřipojí. Otevře se
   offline v jakémkoli prohlížeči a dobře se tiskne. **Chraňte ho jako heslo** — dává přístup ke
   stanici.
9. **Advanced** — jiný supernode a nastavení pro obyčejného klienta n2n (hin2n).
10. **LEAVE NETWORK** — toto zařízení zapomene kód; ostatní si ho ponechají.

Horní lišta ukazuje **VPN · 2** (ve VPN se dvěma dalšími zařízeními) nebo červené **VPN ✕**.

### Remote management of JS8 unattended operation

![Bezobslužný provoz](../img/setup-unattended.png)

1. **Stav** — zda je zapnut, heartbeat záložky modemu, PTT, TX buffer, spojení, odmítnutá
   vysílání, doba běhu.
2. **Revoke now** — okamžitě vypnout.
3. **Arm 1 h … 168 h** — zapnout nebo prodloužit okno bezobslužného provozu.
4. **Recent events** — co bezobslužná stanice dělala, nejnovější dole.

Jen zapíná a sleduje; aby se cokoli vysílalo, musí na počítači stanice zůstat otevřená
stránka JS8. Stav je `live` — po restartu stanice nikdy není zapnutá.
