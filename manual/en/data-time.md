# DATA → TIME

**Address:** `/time.html` · [Česky](../cs/data-time.md) · [Manual contents](README.md)

UTC from a long-wave time signal, through the radio. JS8, WSPR and the other slotted modes need a clock
right to about a second; this page gives it where there is no internet and no GPS. Nothing is transmitted.

PC, Raspberry Pi and the Android app only; the ESP32 box does not have the page. It needs a radio on
ICOM-LAN that receives long waves, and an antenna that hears them: a long wire or a loop, away from
switching power supplies. The decoder is the one of [IonoSpotter](https://github.com/ok1hra/ionospotter).

![TIME](../img/time-main.png)

## In four steps

1. **SCAN** — the radio visits every station of your part of the world for about 4 seconds. A row shows
   the strength in dB over the noise in 1 Hz, the S-meter and the carrier's own spectrum.
2. **Choose** — the strongest one is offered; tap another one if you like.
   *weak* means that the code will probably not be read.
3. **DECODE** — the bar goes from *carrier* over *seconds* and *time* to *confirmed*: two readings in a
   row that agree. It takes two to three minutes, a weak signal longer.
4. **SET THE COMPUTER'S CLOCK** — possible once the time is *confirmed*.

Leaving the page gives the radio its frequency and mode back; **BACK TO …** in the radio bar does it at once.

## Stations

| Station | kHz | From |
|---|---|---|
| RTZ | 50 | Irkutsk, Russia |
| MSF | 60 | Anthorn, United Kingdom |
| WWVB | 60 | Fort Collins, USA |
| RBU | 66.667 | Taldom, Russia |
| DCF77 | 77.5 | Mainflingen, Germany |
| ALS162 | 162 | Allouis, France |
| PCSK225 | 225 | Solec Kujawski, Poland |

MSF and WWVB share a frequency: the nearer one by your locator (SETUP) is offered. The short-wave stations
WWV and CHU are not decoded.

## Signal

- **The newest second** — what was received, over the shape the station should have sent.
- **The minute** — a column a second. Under it the bit that was read, and the colour of the field it
  belongs to; pale is the minute before.
- **The fields** — minute, hour, day, parity…, each with its value and what the bits mean.
- DCF77 carries two codes at once: **Amplitude** and **Phase**. The phase gives the second more exactly and
  is used when both are confirmed. PCSK225 sends frames instead of a minute; they are shown one a row.

## Clock

**This computer's clock** says how far the clock of the computer with WIFILT is off. When the page is open
on another device, **This device** is its own clock.

What the button does depends on the system:

| System | |
|---|---|
| Linux, Raspberry Pi | Sets the system clock. WIFILT needs the permission `cap_sys_time`; the installer and the update give it, after an own build use `make -C native setcap`. |
| Windows | Windows asks for permission. Only from a browser on that computer. |
| Android | No app may set the clock. WIFILT gets a clock of its own. |

**WIFILT's own clock** takes over whenever the system's cannot be set. All pages use it, in every browser
connected to this WIFILT; the top bar then says `UTC DCF77`. It runs until WIFILT is closed or until
**SWITCH OFF**. Other programs do not see it.

If the system keeps its clock right over the network itself, the page says so: such a system takes a change
back, and there is no need for it.

Whoever holds the radio session in the local network can set this clock.

### Accuracy

The way from the transmitter is counted from your locator. What is not known is the **delay of the
receiver**: the radio's filters and the network, some tens of milliseconds. 40 ms is assumed, and the
uncertainty shown includes it. While the computer's clock is synchronized over the network, **MEASURE IT**
takes the difference as the delay of this radio, for use where there is no network.
