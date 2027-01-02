// Entry point for the native build.
//
// Everything meaningful lives in wifilt.ino, shared byte-for-byte with the
// ESP32 firmware. This file only does what a bootloader and the Arduino core
// do on the box: prepare the platform, then drive setup() and loop().
//
// Four things here are not optional. Each one was found while porting, and
// without it the binary is either broken or antisocial:
//
//   1. SIGPIPE must be ignored. Writing to a socket the browser just closed
//      otherwise KILLS THE PROCESS -- routine with WebSockets.
//   2. The loop needs pacing. wifilt.ino's loop() contains no delay(), yield()
//      or vTaskDelay() at all; correct on a dedicated MCU, but on a PC it would
//      spin a core at 100 %.
//   3. Windows needs timeBeginPeriod(1). The default 15.6 ms timer granularity
//      would stretch the audio thread's pdMS_TO_TICKS(1) wait to ~15 ms,
//      servicing audio 64x/s instead of 1000x/s.
//   4. A fresh EEPROM image is all 0xFF, and wifilt.ino:4404 reads that as
//      "AP mode". A PC cannot run SoftAP, so the image is seeded first.

#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#if !defined(_WIN32) && !defined(__ANDROID__)
  #include <execinfo.h> // see onCrash()'s own comment
#endif
#include <unistd.h>

#include <chrono>
#include <fstream>
#include <string>
#include <vector>
#include <thread>

#include "Arduino.h"
#include "EEPROM.h"
#include "ESPmDNS.h"
#include "FS.h"
#include "WebServer.h"
#include "WiFi.h"
#include "clock.h"
#include "paths.h"
#include "platform_caps.h"
#include "radio_transport.h"
#include "process_args.h"
#include "socket_compat.h"
#include "vpn.h"
#if defined(__ANDROID__)
  #include "access_token.h"
  #include "android_net.h"
  #include <sys/resource.h>
#endif

#ifdef _WIN32
  // windows.h already came in via Arduino.h; timeapi.h is where
  // timeBeginPeriod/timeEndPeriod live and it is not part of the lean subset.
  #include <timeapi.h>
#endif

// Defined by the sketch.
extern void setup();
extern void loop();
extern fs::LittleFSFS cfgFS;
extern void wifiltNativeStopRadioSessions();
extern void wifiltNativeAnnounceDown(bool restarting);   // wifilt.ino, OI3 LCD

namespace {

volatile sig_atomic_t g_stopRequested = 0;

void onSignal(int) { g_stopRequested = 1; }

}  // namespace

// The Windows updater's /update/quit: the same clean way out as Ctrl+C (radio
// sessions logged out below), so the replaced wifilt.exe is free to go.
void nativeRequestStop() { g_stopRequested = 1; }

namespace {

// Permanent diagnostic aid, kept deliberately: no gdb is available in this
// environment (no passwordless sudo to install it), and a real crash was
// once observed with zero output at all -- the process just vanished
// (announceIpViaCw()'s first live call, root-caused to a reentrant
// webServer.handleClient() call in the TEST harness that triggered it, not
// a bug in the function itself -- see [[cw-ip-announce-verified]]).
// backtrace_symbols_fd() is async-signal-safe (unlike printf/Serial), so
// it's safe to call from inside the handler itself; re-raising the default
// handler afterward still lets a real core file get written for deeper
// analysis (see that same memory for how to hand-parse one without gdb).
// Harmless on the normal path -- only fires on an actual fatal signal.
// execinfo.h/backtrace() is glibc-only -- the mingw-w64 Windows cross-build
// has neither it nor SIGBUS, so it just prints the bare crash marker.
void onCrash(int sig) {
  const char msg[] = "\n=== CRASH ===\n";
  write(2, msg, sizeof(msg) - 1);
#if !defined(_WIN32) && !defined(__ANDROID__)
  void *frames[32];
  int n = backtrace(frames, 32);
  backtrace_symbols_fd(frames, n, 2);
#endif
  signal(sig, SIG_DFL);
  raise(sig);
}

void printUsage(const char *program) {
  printf(
      "WIFILT -- native build\n"
      "\n"
      "Usage: %s [options]\n"
      "\n"
#ifdef _WIN32
      "  --port N          HTTP port (default 80)\n"
#else
      "  --port N          HTTP port (default 80; needs root or\n"
      "                    setcap cap_net_bind_service,cap_sys_time=+ep)\n"
#endif
      "  --dxc-port N      DXC WebSocket port (default 82)\n"
      "  --audio-port N    audio (AUD1) WebSocket port (default 83)\n"
      "                    Without these, a port that cannot be bound (no\n"
      "                    privilege, or taken) moves to +8000: 80->8080,\n"
      "                    82->8082, 83->8083. An explicit port never moves.\n"
      "  --data-dir PATH   web assets (default: data/ beside the executable);\n"
      "                    given again, an add-on's pages served beside them\n"
      "  --config-dir PATH configuration (default: ~/.config/wifilt or %%APPDATA%%)\n"
      "  --bind-ip ADDR    bind HTTP/DXC-WS/AUD1-WS to this address instead of\n"
      "                    INADDR_ANY (default: all interfaces) -- lets two\n"
      "                    instances for two different radios share one host,\n"
      "                    each on its own loopback alias (127.0.0.11, ...)\n"
      "  --lan-port-base N override the LAN client's own local UDP ports\n"
      "                    (ctrl/civ/audio = N/N+1/N+2, default 50001) --\n"
      "                    needed alongside --bind-ip: two instances for two\n"
      "                    different radios would otherwise both bind local\n"
      "                    port 50001 and silently steal each other's\n"
      "                    control/audio packets\n"
      "  --vpn-pair new|CODE  pair this station with the remote access VPN\n"
      "                    (SETUP -> Remote access) and exit: writes vpn.json\n"
      "                    into the config directory and prints the code;\n"
      "                    with --vpn-enable it is also switched on, with\n"
      "                    --vpn-desc NAME the device name is set (Linux only)\n"
      "  --help            this text\n"
      "\n"
      "The operator's QSO log lives in the browser and is scoped to the origin,\n"
      "so reaching this binary at the same address the box used is what keeps\n"
      "that log. Moving off port 80 changes the origin -- the pages say so when\n"
      "HTTP is not on the port this configuration first served on.\n",
      program);
}

// A fresh install has no EEPROM image, so every byte reads 0xFF -- which
// wifilt.ino:4404 interprets as "start in AP mode". On the box that is right:
// an unprovisioned device should raise its own access point. A PC has no
// SoftAP, so it would strand the operator in a captive portal that cannot
// exist. Seeding byte 0 to station mode is the equivalent of shipping a
// pre-provisioned device.
void seedFreshConfig() {
  if (!EEPROM.begin(360)) return;
  if (EEPROM.read(0) != 0xFF) return;

  printf("WIFILT | first run, seeding configuration in %s\n",
         nativeConfigDir().c_str());
  EEPROM.write(0, 0x00);
  EEPROM.commit();
}

// The HTTP port is part of the origin, and the origin is what the browser files
// the QSO log under. The "home" port is where that log lives: the first port this
// config directory ever served on, or whatever --port says. A fallback never
// moves it, so a binary that lost its capability on upgrade keeps saying "you
// are on :8080, your log is at :80" on every run, not just the first one.
uint16_t g_homeHttpPort = 0;

std::string httpPortFile() { return nativeJoinPath(nativeConfigDir(), "/http-port"); }

void loadHomeHttpPort() {
  std::ifstream in(httpPortFile());
  unsigned value = 0;
  if (in >> value && value > 0 && value < 65536) g_homeHttpPort = (uint16_t)value;
}

void rememberHttpPort(bool explicitPort) {
  if (!nativeListenerOk(80)) return;
  const uint16_t now = nativeActualPort(80);
  if (g_homeHttpPort && g_homeHttpPort != now && !explicitPort) {
    printf("WIFILT | HTTP is on port %u, not %u -- the browser keeps the QSO log\n"
           "WIFILT |   per address, so the log from :%u is not visible on :%u\n",
           (unsigned)now, (unsigned)g_homeHttpPort, (unsigned)g_homeHttpPort,
           (unsigned)now);
    return;
  }
  g_homeHttpPort = now;
  std::ofstream out(httpPortFile(), std::ios::trunc);
  out << now << "\n";
}

// What a data/ tree run straight from a checkout is missing. The .br copies of
// the JS8 and Mercury modems are generated (tools/gzip-assets.sh), not in git;
// the page falls back to the plain files, so their absence costs a slower first
// load -- worth a line, not a refusal. A missing plain file or page is a broken
// tree.
struct AssetCheck {
  const char *file;
  const char *needs;      // what does not work without it
};
const AssetCheck kRequiredAssets[] = {
  {"/setup.html",        "the SETUP page -- is --data-dir pointing at data/?"},
  {"/data.html",         "the DATA (JS8) page"},
  {"/js8-worker.js",     "the JS8 modem"},
  {"/js8-core.wasm",     "the JS8 modem"},
  {"/js8-decoder.wasm",  "the JS8 modem"},
  {"/js8-jsc.bin",       "the JS8 dictionary"},
  {"/js8-brotli.wasm",   "the JS8 and Mercury modems"},
  {"/brotli-asset.js",   "the JS8 and Mercury modems"},
  {"/mercury-host.wasm", "the Mercury modem"},
  {"/deeprtty.bin",      "RTTY DEC 2 = DeepRTTY (the pages fall back to the classic decoder)"},
  {"/deeprtty-worker.js", "RTTY DEC 2 = DeepRTTY (the pages fall back to the classic decoder)"},
  {"/deepcw-net.bin",    "QRPlog's CW palette (DeepCW)"},
  {"/deepcw-worker.js",  "QRPlog's CW palette (DeepCW)"},
  {"/time-dsp.js",       "the TIME page"},
  {"/time-dsp.wasm", "the TIME page"},
  {"/log-cw-panel.js",   "QRPlog's CW palette (DeepCW)"},
};
const char *const kGeneratedAssets[] = {"/js8-decoder.wasm.br", "/js8-jsc.bin.br",
                                        "/mercury-host.wasm.br"};

bool fileExists(const std::string &file) {
  std::ifstream in(nativeJoinPath(nativeDataDir(), file), std::ios::binary);
  return in.good();
}

// In any form the server can send (handleFileFromSPIFFS prefers .br, then .gz):
// a release tree ships most files ONLY compressed, so the plain name alone
// would raise an alarm on every correct install.
bool assetExists(const char *file) {
  const std::string name(file);
  return fileExists(name) || fileExists(name + ".gz") || fileExists(name + ".br");
}

// The same findings as JSON, for /health.json: SETUP shows them to an operator
// who never saw the start-up log.
std::string g_assetReportJson = "{\"missing\":[],\"generated\":[]}";

void checkAssets() {
  std::string missingJson, generatedJson;
  int missing = 0;
  for (const AssetCheck &asset : kRequiredAssets) {
    if (assetExists(asset.file)) continue;
    missingJson += std::string(missingJson.empty() ? "" : ",") + "\"" + asset.file + "\"";
    fprintf(stderr, "WIFILT | MISSING %s%s -- needed by %s\n", nativeDataDir().c_str(),
            asset.file, asset.needs);
    missing++;
  }
  if (missing)
    fprintf(stderr, "WIFILT |   the web folder is incomplete: reinstall it, or in a source\n"
                    "WIFILT |   checkout restore it with: git checkout -- data/\n");
  int generated = 0;
  for (const char *file : kGeneratedAssets) {
    if (fileExists(file)) continue;
    generatedJson += std::string(generatedJson.empty() ? "" : ",") + "\"" + file + "\"";
    generated++;
  }
  g_assetReportJson = "{\"missing\":[" + missingJson + "],\"generated\":[" + generatedJson + "]}";
  if (generated)
    printf("WIFILT | assets  the compressed modem files are not generated -- the page\n"
           "WIFILT |         loads the plain ones (slower first load); ./tools/gzip-assets.sh\n"
           "WIFILT |         makes them\n");
}

static bool dataDirGiven = false;
static std::string vpnPairArg;      // --vpn-pair: pair and exit (pi-setup)
static bool vpnEnable = false;
static std::string vpnDesc;
static std::vector<std::string> extraDataDirs;   // --data-dir after the first

bool parseArguments(int argc, char **argv, uint16_t *port) {
  for (int i = 1; i < argc; i++) {
    const std::string flag = argv[i];
    const bool hasValue = (i + 1) < argc;

    if (flag == "--help" || flag == "-h") {
      printUsage(argv[0]);
      return false;
    }
    if (flag == "--port" && hasValue) {
      *port = (uint16_t)atoi(argv[++i]);
    } else if (flag == "--dxc-port" && hasValue) {
      nativeSetPortOverride(82, (uint16_t)atoi(argv[++i]));
    } else if (flag == "--audio-port" && hasValue) {
      nativeSetPortOverride(83, (uint16_t)atoi(argv[++i]));
    } else if (flag == "--data-dir" && hasValue) {
      // The first is data/; every further one is an add-on's pages, read
      // before it (LittleFSFS::nativeAddOverlay).
      if (dataDirGiven) extraDataDirs.push_back(argv[++i]);
      else nativeSetDataDir(argv[++i]);
      dataDirGiven = true;
    } else if (flag == "--config-dir" && hasValue) {
      nativeSetConfigDir(argv[++i]);
    } else if (flag == "--bind-ip" && hasValue) {
      nativeSetBindAddress(argv[++i]);
    } else if (flag == "--lan-port-base" && hasValue) {
      g_lanLocalPortBaseOverride = (uint16_t)atoi(argv[++i]);
    } else if (flag == "--vpn-pair" && hasValue) {
      vpnPairArg = argv[++i];
#if defined(__ANDROID__)
    } else if (flag == "--android-control") {
      Serial.ignoreInput();          // the CLI reads stdin as well
      nativeAndroidControlStart();   // android_net.h
      if (nativeAccessToken().empty()) {
        printf("@ERROR no access token\n");
        return false;
      }
#endif
    } else if (flag == "--vpn-enable") {
      vpnEnable = true;
    } else if (flag == "--vpn-desc" && hasValue) {
      vpnDesc = argv[++i];
    } else {
      fprintf(stderr, "WIFILT | unknown option: %s\n", flag.c_str());
      printUsage(argv[0]);
      return false;
    }
  }
  return true;
}

}  // namespace

#if defined(__ANDROID__)
void wifiltAndroidReportRadio();   // wifilt.ino
bool wifiltAndroidTxBusy();
#endif

uint16_t nativeHomeHttpPort() { return g_homeHttpPort; }
const char *nativeAssetReportJson() { return g_assetReportJson.c_str(); }

int main(int argc, char **argv) {
#ifdef _WIN32
  // The elevated half of the page TIME (clock.h): sets the clock, nothing else.
  if (argc == 3 && !strcmp(argv[1], "--set-clock")) return nativeClockElevated(argv[2]);
#endif
  nativeProcessArgvSet(argc, argv);

  uint16_t port = 0;
  if (!parseArguments(argc, argv, &port)) return 1;

  // (1) Without this, one closed browser tab can take the whole daemon down.
#ifndef _WIN32
  signal(SIGPIPE, SIG_IGN);
#endif
  signal(SIGINT, onSignal);
  signal(SIGTERM, onSignal);
  signal(SIGSEGV, onCrash);
  signal(SIGABRT, onCrash);
#ifndef _WIN32
  signal(SIGBUS, onCrash);
#endif

  // (3) Raise the timer resolution so 1 ms waits really are about 1 ms.
#ifdef _WIN32
  timeBeginPeriod(1);
#endif

  if (!nativeSocketsInit()) {
    fprintf(stderr, "WIFILT | socket layer failed to start\n");
    return 1;
  }

  if (!nativeEnsureDir(nativeConfigDir())) {
    fprintf(stderr, "WIFILT | cannot create config directory: %s\n",
            nativeConfigDir().c_str());
    return 1;
  }

  // Pairing from the command line (pi-setup's "vpn" step) touches nothing
  // but vpn.json -- no sockets, no radio, no web server.
  if (!vpnPairArg.empty()) return nativeVpnCli(vpnPairArg, vpnEnable, vpnDesc);

  // The box's two partitions become two directories. cfgFS is separate from the
  // assets for the same reason it is a separate partition there: reinstalling
  // must never touch calibrations.
  LittleFS.nativeSetRoot(nativeDataDir());
  for (const std::string &dir : extraDataDirs) {
    LittleFS.nativeAddOverlay(dir);
    printf("WIFILT | add-on  %s\n", dir.c_str());
  }
  cfgFS.nativeSetRoot(nativeConfigDir());

  if (port) nativeSetHttpPort(port);

  printf("WIFILT | assets  %s\n", nativeDataDir().c_str());
  printf("WIFILT | config  %s\n", nativeConfigDir().c_str());
  checkAssets();

  seedFreshConfig();   // (4)
  loadHomeHttpPort();

  setup();
  rememberHttpPort(port != 0);
#if defined(__ANDROID__)
  nativeAndroidReportListeners();
  // The loop feeds the audio task (freertos_compat.cpp) and keys the radio.
  setpriority(PRIO_PROCESS, 0, -10);
#endif

  // (2) Pace the loop. A pass that finished in under a millisecond sleeps the
  // remainder, which still leaves roughly a thousand passes a second -- far
  // more than the ESP32 manages -- without pinning a core.
#if defined(__ANDROID__)
  // Every pass asks every socket, a third of a phone's core at a thousand a
  // second. Receiving is as good at 250; transmitting keeps the full pace.
  auto minimumPass = std::chrono::milliseconds(4);
#else
  const auto minimumPass = std::chrono::milliseconds(1);
#endif
  while (!g_stopRequested) {
    const auto started = std::chrono::steady_clock::now();
    loop();
#if defined(__ANDROID__)
    wifiltAndroidReportRadio();
    minimumPass = std::chrono::milliseconds(wifiltAndroidTxBusy() ? 1 : 4);
#endif
    const auto elapsed = std::chrono::steady_clock::now() - started;
    if (elapsed < minimumPass) std::this_thread::sleep_for(minimumPass - elapsed);
  }

  printf("\nWIFILT | shutting down\n");
  // Tell the OI3 why it is about to stop hearing from us: stopped, updating,
  // or the whole machine rebooting (host_status.h).
  wifiltNativeAnnounceDown(false);
  // Log the radio sessions out. Ctrl+C followed by a quick manual start hits
  // the same ghost-session wedge as a restart: the new process rebinds the
  // fixed ports and keeps the dead session alive by answering its pings.
  wifiltNativeStopRadioSessions();
  // Join the responder thread. A global std::thread left joinable calls
  // std::terminate() from its destructor at exit, which printed
  // "terminate called without an active exception" after every Ctrl+C.
  MDNS.end();
  EEPROM.end();

#ifdef _WIN32
  timeEndPeriod(1);
#endif
  nativeSocketsShutdown();
  return 0;
}
