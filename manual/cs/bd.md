# BD — pásmový dekodér

**Adresa:** `/bd` · [English](../en/bd.md) · [Obsah manuálu](README.md)

Pásmový dekodér spíná fyzické výstupy podle kmitočtu rádia — relé antén, pásmové vstupy
koncového stupně, sady filtrů. **Záložka BD existuje jen na desce interfejsu RemoteQTH s
revizí hardware 04 a novější**; jinde (holý modul ESP32, PC, Raspberry Pi) je skrytá a stránka
říká *Band Decoder is available from RemoteQTH interface HW rev 04*. Není to chyba.

![Pásmový dekodér](../img/bd-main.png)

## Ovládací prvky

1. **Freq source** — které rádio dekodér řídí: `TRX1`, a `TRX2` / `TRX3`, mají-li tyto sloty
   vlastní popisky.
2. **Defaults** — vrátí standardní pásmový plán (řádek na pásmo, jeden výstup: 160 m → 1,
   80 m → 2, 60 m → 3, 40 m → 4 … 70 cm → 14).
3. **fMin (kHz)** — dolní okraj okna řádku.
4. **fMax (kHz)** — horní okraj. Řádek s oběma nulami se nepoužívá (celkem 16 řádků).
5. **OUTPUTS 1–16** — zaškrtněte každý výstup, který má řádek sepnout.
6. **Aktivní buňky** — řádek s aktuálním kmitočtem je zelený i se svými výstupy; červená značí
   výstupy, které drží sepnuté ve sloupci.

## Jak funguje

Přispívá každý řádek, jehož okno obsahuje aktuální kmitočet, a jejich výstupy se **sčítají
(OR)** — překrývající se řádky působí společně, takže jeden kmitočet může sepnout pásmové relé
i sdílený filtr. Nic se neukládá ručně: úpravy se zapíší dvě sekundy poté, co přestanete psát
(`Saving…` vedle zdroje). Externí řadič může tutéž tabulku číst a zapisovat přes
`GET` / `POST /api/bd-config`.
