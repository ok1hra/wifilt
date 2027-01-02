// Which of the interface's capabilities physically exist on this build.
//
// One source serves two very different machines. The ESP32 box has a WiFi
// radio, a UART for CI-V and seven GPIOs; the PC binary has none of those and
// reaches radios purely over IP. Rather than scattering #ifdefs through 9000
// lines, the differences are named once here, and the browser is told about
// them through "platform" and "caps" in /setup-data.json so SETUP can hide what
// cannot work.
//
// WIFILT_NATIVE is defined by native/Makefile. The Arduino build never sets it,
// so the box keeps every capability and nothing about it changes.

#pragma once

#if defined(WIFILT_NATIVE)

  // Which operating system, not just "not the box". SETUP shows this as the
  // suffix in its title (WIFILT-LINUX, WIFILT-WINDOWS), so an operator with the
  // box and the desktop binary open side by side can tell the two pages apart.
  // The catch-all matters: a build on a platform nobody named here says
  // "native" rather than claiming to be Linux.
  #if defined(_WIN32)
    #define CAP_PLATFORM_NAME "windows"
  #elif defined(__APPLE__)
    #define CAP_PLATFORM_NAME "macos"
  // Before __linux__, which Android defines as well.
  #elif defined(__ANDROID__)
    #define CAP_PLATFORM_NAME "android"
  #elif defined(__linux__)
    #define CAP_PLATFORM_NAME "linux"
  #else
    #define CAP_PLATFORM_NAME "native"
  #endif

  // No radio to provision. The operating system owns the network connection
  // long before this binary starts, so SoftAP, the captive portal (which would
  // need UDP 53 and root anyway) and network scanning are all meaningless.
  #define CAP_WIFI 0

  // No UART. CI-V over a wire stays a hardware-box feature -- but note that CAT
  // itself is very much alive: ICOM LAN carries CI-V over its own UDP channel,
  // so frequency, mode, GPS and the whole TX-gain chain work normally.
  #define CAP_CIV 0

  // No pins: CW and FSK keying, the 74HC595 band decoder, the status LED, the
  // radio power relay and the hardware-revision divider.
  #define CAP_GPIO 0

  #define CAP_BAND_DECODER 0

  // WATCH (watch_hub.h): other browsers follow the holder's data page. Needs
  // per-viewer queues and a non-blocking socket per viewer, which a PC has and
  // the box does not.
  #define CAP_WATCH 1

  // DEC 2 of the RTTY page and QRPlog's RTTY palette = DeepRTTY, e04's neural
  // decoder run in the browser (data/rtty-dec2.js). Its weights are 5.2 MB:
  // tools/prepare-spiffs-tree.sh ships deeprtty* in the PC/RPi packages only,
  // and /health.json says "deepRtty": true so the pages know to load them.
  #define CAP_DEEP_RTTY 1

  // QRPlog's CW palette: e04's DeepCW network run in the browser
  // (data/log-cw-panel.js, deepcw-net.js, -worker.js, the 800 KB weights
  // deepcw-net.bin). PC/RPi/Windows packages only, like DeepRTTY; /health.json
  // says "deepCw": true and only then does QRPlog load the palette.
  #define CAP_DEEP_CW 1

  // Page TIME (data/time.html, native/platform/clock.cpp): UTC from a long-wave
  // time signal, for the computer's clock or for WIFILT's own. Every native
  // build; the box has no room for the decoder and no clock to set.
  // /health.json says "timeSignal": true.
  #define CAP_TIME_SIGNAL 1

  // Remote access (native/platform/vpn.cpp): the n2n edge to the supernode on
  // remoteqth.com, run by its own systemd service and configured from SETUP.
  // Linux only -- the helper and the units are systemd's; Windows was decided
  // against (no n2n package, a TAP driver and a service to install).
  #if defined(__linux__) && !defined(__ANDROID__)
    #define CAP_VPN 1
  #else
    #define CAP_VPN 0
  #endif

  // VOACAP in the DX cluster (native/platform/voacap.cpp): the icon after a
  // spot's call opens its DXCC's day in a floating palette (data/voacap.js).
  // The prediction is the system's voacapl, Debian's and Raspberry Pi OS's
  // package -- Linux only; the box could neither hold nor run it.
  #if defined(__linux__) && !defined(__ANDROID__)
    #define CAP_VOACAP 1
  #else
    #define CAP_VOACAP 0
  #endif

  // Where the listeners the sketch names 80/82/83 really are. Ports below 1024
  // need a capability on a PC, so native/net/WiFi.cpp may have moved one to
  // +8000 (or the operator moved it with --port/--dxc-port/--audio-port).
  // Declared here, not in WiFi.h, because the sketch includes this first.
  #include <stdint.h>
  uint16_t    nativeActualPort(uint16_t requested);
  bool        nativeListenerOk(uint16_t requested);
  const char *nativeListenerError(uint16_t requested);
  uint16_t    nativeHomeHttpPort();   // where the QSO log lives; 0 = unknown (main.cpp)
  // The host machine's own WiFi client link (native/net/WiFi.cpp): dBm, or -999
  // when it is wired, in AP mode or not associated. The label tells the topbar
  // whose figure it is -- "RPI" on a Raspberry Pi, "PC" elsewhere.
  int         nativeHostWifiRssi();
  const char *nativeHostLabel();
  // nativeHostNet() (the OI3 status line) is declared in native/net/WiFi.h:
  // local-trx compiles WiFi.cpp too and has no platform_caps.h.
  #define PLATFORM_PORT(requested)        nativeActualPort(requested)
  #define PLATFORM_LISTENER_OK(requested) nativeListenerOk(requested)
  #define PLATFORM_LISTENER_ERROR(requested) nativeListenerError(requested)
  #define PLATFORM_HOME_HTTP_PORT()       nativeHomeHttpPort()
  // {"missing":[...],"generated":[...]} from the start-up check of data/ (main.cpp).
  const char *nativeAssetReportJson();
  #define PLATFORM_ASSET_REPORT_JSON()    nativeAssetReportJson()

  // No status LED either -- the PC binary has no pin to drive. Named here only
  // so #if STATUS_LED_RGB is never an undefined macro.
  #define STATUS_LED_RGB 0

#else

  #define CAP_PLATFORM_NAME "esp32"
  #define CAP_WIFI          1
  #define CAP_CIV           1
  #define CAP_GPIO          1
  #define CAP_BAND_DECODER  1
  #define CAP_WATCH         0
  #define CAP_VPN           0
  #define CAP_DEEP_RTTY     0
  #define CAP_DEEP_CW       0
  #define CAP_VOACAP        0
  #define CAP_TIME_SIGNAL   0

  // The box owns its ports: a listener is always where the sketch put it.
  #define PLATFORM_PORT(requested)           ((uint16_t)(requested))
  #define PLATFORM_LISTENER_OK(requested)    true
  #define PLATFORM_LISTENER_ERROR(requested) ""
  #define PLATFORM_HOME_HTTP_PORT()          ((uint16_t)0)
  // The image is built and flashed as a whole; there is no partial tree to report.
  #define PLATFORM_ASSET_REPORT_JSON()       "{\"missing\":[],\"generated\":[]}"

  // The M5Atom Lite selects itself. Both toolchains define ARDUINO_M5Stack_ATOM
  // when that board is chosen -- PlatformIO via `board = m5stack-atom`,
  // arduino-cli via `--fqbn esp32:esp32:m5stack-atom` -- so the firmware needs no
  // special build flag to know it is on the Atom. WIFILT_M5ATOM_LITE stays as a
  // manual override, and everything downstream keeps keying off it.
  #if defined(ARDUINO_M5Stack_ATOM) && !defined(WIFILT_M5ATOM_LITE)
    #define WIFILT_M5ATOM_LITE
  #endif

  // Which status-LED indicator this board physically has. The RemoteQTH box and
  // a bare WROOM have a plain LED on GPIO 5 (StatusPin), driven directly or via
  // LEDC PWM for the AP fade. The M5Atom Lite has NO LED on GPIO 5 -- its only
  // indicator is a single addressable SK6812 RGB on GPIO 27. The status-LED HAL
  // in wifilt.ino renders the one LED vocabulary (HARDWARE.md §6) onto whichever
  // of the two this build has.
  #if defined(WIFILT_M5ATOM_LITE)
    #define STATUS_LED_RGB 1
    #define STATUS_LED_PIN 27
  #else
    #define STATUS_LED_RGB 0
  #endif

#endif
