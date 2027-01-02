# DATA → TIME

**Adresa:** `/time.html` · [English](../en/data-time.md) · [Obsah manuálu](README.md)

UTC z dlouhovlnného časového vysílače, přijatého rádiem. JS8, WSPR a další módy se sloty potřebují hodiny
přesné asi na sekundu; tahle stránka je dá i tam, kde není internet ani GPS. Nic se nevysílá.

Jen PC, Raspberry Pi a aplikace pro Android; krabička s ESP32 stránku nemá. Je potřeba rádio na
ICOM-LAN, které přijímá dlouhé vlny, a anténa, která je slyší: dlouhý drát nebo smyčka, dál od spínaných
zdrojů. Dekodér je z programu [IonoSpotter](https://github.com/ok1hra/ionospotter).

![TIME](../img/time-main.png)

## Ve čtyřech krocích

1. **SCAN** — rádio navštíví každý vysílač vaší části světa asi na 4 sekundy. Řádek ukáže sílu v dB nad
   šumem v 1 Hz, S-metr a spektrum nosné.
2. **Volba** — nabídne se nejsilnější; klepnutím vyberete jiný. *weak* znamená, že se kód nejspíš nepřečte.
3. **DECODE** — ukazatel jde od *carrier* (nosná) přes *seconds* (sekundy) a *time* (čas) k *confirmed*
   (potvrzeno): dvě čtení po sobě, která se shodují. Trvá to dvě až tři minuty, u slabého signálu déle.
4. **SET THE COMPUTER'S CLOCK** — jde stisknout, až je čas potvrzený.

Po odchodu ze stránky dostane rádio zpět svůj kmitočet i druh provozu; hned to udělá **BACK TO …** v liště
rádia.

## Vysílače

| Vysílač | kHz | Odkud |
|---|---|---|
| RTZ | 50 | Irkutsk, Rusko |
| MSF | 60 | Anthorn, Spojené království |
| WWVB | 60 | Fort Collins, USA |
| RBU | 66,667 | Taldom, Rusko |
| DCF77 | 77,5 | Mainflingen, Německo |
| ALS162 | 162 | Allouis, Francie |
| PCSK225 | 225 | Solec Kujawski, Polsko |

MSF a WWVB mají stejný kmitočet: nabídne se ten bližší podle lokátoru (SETUP). Krátkovlnné stanice WWV a CHU
se nedekódují.

## Signál

- **Nejnovější sekunda** — co se přijalo, přes tvar, který měl vysílač vyslat.
- **Minuta** — sloupec je sekunda. Pod ním je přečtený bit a barva pole, ke kterému patří; bledá je
  předchozí minuta.
- **Pole** — minuta, hodina, den, parita…, každé s hodnotou a významem bitů.
- DCF77 nese dva kódy naráz: **Amplitude** a **Phase**. Fáze dává sekundu přesněji a použije se, když jsou
  potvrzené oba. PCSK225 místo minuty vysílá rámce; každý je na svém řádku.

## Hodiny

**This computer's clock** říká, o kolik se mýlí hodiny počítače s WIFILTem. Je-li stránka otevřená na jiném
zařízení, **This device** jsou hodiny toho zařízení.

Co tlačítko udělá, záleží na systému:

| Systém | |
|---|---|
| Linux, Raspberry Pi | Nastaví hodiny systému. WIFILT k tomu potřebuje oprávnění `cap_sys_time`; dá mu ho instalátor i aktualizace, po vlastním překladu `make -C native setcap`. |
| Windows | Windows se zeptají na povolení. Jen z prohlížeče na tom počítači. |
| Android | Hodiny nesmí nastavit žádná aplikace. WIFILT dostane vlastní. |

**Vlastní hodiny WIFILTu** nastoupí vždy, když systémové nastavit nejde. Řídí se jimi všechny stránky ve
všech prohlížečích připojených k tomuto WIFILTu; horní lišta pak ukazuje `UTC DCF77`. Běží, dokud se WIFILT
nezavře nebo dokud nestisknete **SWITCH OFF**. Ostatní programy je nevidí.

Pokud si systém drží hodiny přesné sám ze sítě, stránka to řekne: takový systém by změnu vrátil a není ani
potřeba.

Hodiny může nastavit každý, kdo v místní síti drží session rádia.

### Přesnost

Cesta od vysílače se počítá podle lokátoru. Neznámé je **zpoždění přijímače**: filtry rádia a síť, desítky
milisekund. Počítá se se 40 ms a ukázaná nejistota to zahrnuje. Dokud jsou hodiny počítače synchronizované
ze sítě, **MEASURE IT** vezme rozdíl jako zpoždění tohoto rádia pro použití tam, kde síť není.
