# BD — band decoder

**Address:** `/bd` · [Česky](../cs/bd.md) · [Manual contents](README.md)

The band decoder switches physical outputs by the radio's frequency — antenna relays,
amplifier band inputs, filter banks. **The BD tab exists only on a RemoteQTH interface board of
hardware revision 04 or later**; anywhere else (a bare ESP32 module, a PC, a Raspberry Pi) the
tab is hidden and the page says *Band Decoder is available from RemoteQTH interface HW rev 04*.
That is not a fault.

![Band decoder](../img/bd-main.png)

## Controls

1. **Freq source** — which radio drives the decoder: `TRX1`, and `TRX2` / `TRX3` when those
   slots have labels of their own.
2. **Defaults** — restore the standard band plan (one row per band, one output each:
   160 m → 1, 80 m → 2, 60 m → 3, 40 m → 4 … 70 cm → 14).
3. **fMin (kHz)** — the lower edge of a row's window.
4. **fMax (kHz)** — the upper edge. A row with both zero is unused (16 rows in all).
5. **OUTPUTS 1–16** — tick every output the row should switch on.
6. **Active cells** — the row containing the current frequency is green, with the outputs it
   asserts; red marks the outputs held on by it in the column.

## How it works

Every row whose window contains the current frequency contributes, and their outputs are
**OR-ed** — overlapping rows act together, so one frequency can drive a band relay and a shared
filter at once. Nothing has to be saved by hand: edits are written two seconds after you stop
typing (`Saving…` beside the source). An external controller can read and write the same
table with `GET` / `POST /api/bd-config`.
