# WATCH — sledování datových stránek z jiného prohlížeče

**Adresa:** `/watch.html` · [English](../en/watch.md) · [Obsah manuálu](README.md)

Datové druhy provozu rádia může v jednu chvíli ovládat jen jeden prohlížeč (*session*). WATCH
dovolí dalším prohlížečům **pasivně sledovat**, co vidí operátor — dekódovaný provoz, stanice,
stav přenosu a volitelně vodopád a přijímané audio. Divák nemůže vysílat, ladit ani převzít
rádio: stránka ten kód vůbec neobsahuje. **Jen verze pro PC a Raspberry Pi** (ne krabička
ESP32), až 8 diváků. Zapíná se v [SETUP → Web server](setup.md#web-server); karta *held
elsewhere* na každé stránce DATA nabízí **WATCH WITHOUT TAKING OVER**.

![WATCH](../img/watch-main.png)

## Ovládací prvky

1. **Držitel** — který druh provozu běží a z jaké adresy se ovládá
   (`JS8 · operated from 192.168.1.30`); `LIVE`, dokud přicházejí data.
2. **Diváci** — kolik prohlížečů sleduje.
3. **Záložky druhů provozu** — JS8, WSPR, RTTY, JTTY, Mercury, OHF; běžící nese tečku. Záložka
   neběžícího druhu provozu ukazuje jeho poslední stav.
4. **Waterfall** — zobrazit vodopád. Počítá se v tomto prohlížeči z kopie přijímaného audia
   rádia, takže operátora nic nestojí a běží, i když nikdo neoperuje.
5. **Listen** — přehrávat přijímané audio zde (jen když je v SETUP povoleno *Viewers may take
   RX audio*).
6. **Vodopád** se stupnicí kmitočtu.
7. **Pohled** — obrazovka operátora k uvedenému času: kmitočet a rychlost, provoz a stanice
   (JS8), spoty (WSPR), dekódovaný text DEC 1 / DEC 2 s odvysílaným textem červeně (RTTY, JTTY),
   stav spojení a přenosu (Mercury); chat, spojení, slyšené stanice s mapou, volající v Rapid QSO
   a soubory (OHF).

Rozepsaná zpráva v composeru operátora se nikdy nezveřejňuje, stejně jako nic z PAT MAIL na OHF; stanice z blokovaných DXCC jsou
odfiltrované stejně jako na obrazovce operátora.
