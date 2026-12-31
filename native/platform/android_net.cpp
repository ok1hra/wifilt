#include "android_net.h"

#if defined(__ANDROID__)

#include "platform_caps.h"
#include "socket_compat.h"

#include <android/multinetwork.h>
#include <errno.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <atomic>
#include <mutex>
#include <string>
#include <thread>

void nativeRequestStop();   // main.cpp

namespace {

std::mutex            g_lock;
std::string           g_ifname;
std::atomic<uint64_t> g_handle{0};
std::atomic<int>      g_rssi{-999};
std::atomic<unsigned> g_generation{0};

void handleLine(const char *line) {
  if (strncmp(line, "quit", 4) == 0) {
    nativeRequestStop();
    return;
  }
  if (strncmp(line, "net ", 4) != 0) return;

  unsigned long long handle = 0;
  char ifname[32] = "", ip[48] = "";
  int rssi = -999;
  if (sscanf(line + 4, "%llu %31s %47s %d", &handle, ifname, ip, &rssi) < 1) return;
  g_rssi.store(handle ? rssi : -999);
  bool changed;
  {
    std::lock_guard<std::mutex> guard(g_lock);
    changed = g_handle.load() != handle || g_ifname != ifname;
    g_ifname = ifname;
    g_handle.store(handle);
  }
  if (!changed) return;       // the same network, only a new signal figure
  g_generation++;
  printf("WIFILT | network %s %s\n", handle ? ifname : "(no WiFi)", ip);
}

void controlThread() {
  // read(), not stdio: a buffered line would be lost across the re-exec.
  std::string line;
  char c;
  for (;;) {
    const ssize_t got = read(STDIN_FILENO, &c, 1);
    if (got < 0 && errno == EINTR) continue;
    if (got <= 0) break;
    if (c != '\n') {
      if (line.size() < 256) line += c;
      continue;
    }
    handleLine(line.c_str());
    line.clear();
  }
  nativeRequestStop();
  // The clean way out logs the radio off. If the main loop is stuck, leaving
  // anyway is still better than an orphan holding the radio.
  sleep(4);
  _exit(3);
}

}  // namespace

void nativeAndroidControlStart() {
  setvbuf(stdout, nullptr, _IOLBF, 0);
  std::thread(controlThread).detach();
}

void nativeAndroidReportListeners() {
  for (uint16_t port : {80, 82, 83}) {
    if (nativeListenerOk(port)) continue;
    printf("@ERROR port %u: %s\n", (unsigned)port, nativeListenerError(port));
    return;
  }
  printf("@READY %u %u %u\n", (unsigned)nativeActualPort(80),
         (unsigned)nativeActualPort(82), (unsigned)nativeActualPort(83));
}

unsigned nativeLanGeneration() { return g_generation.load(); }
int      nativeAndroidRssi() { return g_rssi.load(); }

void nativeBindLanSocket(int fd) {
  const net_handle_t handle = (net_handle_t)g_handle.load();
  if (fd < 0 || !handle) return;
  if (android_setsocknetwork(handle, fd) != 0)
    fprintf(stderr, "WIFILT | cannot bind a socket to WiFi: %s\n", strerror(errno));
}

void nativeBindSocketFor(int fd, const struct sockaddr *peer) {
  if (!peer || peer->sa_family != AF_INET) return;
  const uint32_t address = ((const struct sockaddr_in *)peer)->sin_addr.s_addr;
  if ((ntohl(address) >> 24) == 127) return;
  if (nativeAddressIsOnLocalLink(address)) nativeBindLanSocket(fd);
}

bool nativeIsLanInterface(const char *name) {
  if (!name) return false;
  std::lock_guard<std::mutex> guard(g_lock);
  if (g_handle.load()) return g_ifname == name;
  // No WiFi client link (yet): by name.
  // Also the phone serving as the hotspot (ap0, swlan0, softap0): the radio is
  // then its client, there is no network handle, and plain sockets reach it.
  for (const char *prefix : {"wlan", "eth", "ap", "swlan", "softap"})
    if (strncmp(name, prefix, strlen(prefix)) == 0) return true;
  return false;
}

#endif
