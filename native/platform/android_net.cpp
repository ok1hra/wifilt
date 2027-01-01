#include "android_net.h"

#if defined(__ANDROID__)

#include "paths.h"
#include "platform_caps.h"
#include "socket_compat.h"

#include <android/multinetwork.h>
#include <errno.h>
#include <fcntl.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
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

// WiFi in either role. The hotspot's name is the vendor's choice: ap_br_wlan2,
// ap0, swlan0, softap0, wlan1, and the app is not told which it is.
bool isWifiName(const char *name) {
  for (const char *prefix : {"wlan", "eth", "ap", "swlan", "softap"})
    if (strncmp(name, prefix, strlen(prefix)) == 0) return true;
  return false;
}

// The peer is a client of this phone's hotspot: on the subnet of a WiFi
// interface that is not the network the app named.
bool onHotspot(uint32_t peer) {
  std::string client;
  {
    std::lock_guard<std::mutex> guard(g_lock);
    if (g_handle.load()) client = g_ifname;
  }
  struct ifaddrs *interfaces = nullptr;
  if (getifaddrs(&interfaces) != 0) return false;
  bool found = false;
  for (struct ifaddrs *e = interfaces; e && !found; e = e->ifa_next) {
    if (!e->ifa_addr || e->ifa_addr->sa_family != AF_INET || !e->ifa_netmask) continue;
    if (!(e->ifa_flags & IFF_UP) || client == e->ifa_name || !isWifiName(e->ifa_name)) continue;
    const uint32_t own = ((struct sockaddr_in *)e->ifa_addr)->sin_addr.s_addr;
    const uint32_t mask = ((struct sockaddr_in *)e->ifa_netmask)->sin_addr.s_addr;
    found = mask && (own & mask) == (peer & mask);
  }
  freeifaddrs(interfaces);
  return found;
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

void nativeRouteSocket(int fd, unsigned peer) {
  if (fd < 0) return;
  const net_handle_t handle = onHotspot(peer) ? NETWORK_UNSPECIFIED : (net_handle_t)g_handle.load();
  if (android_setsocknetwork(handle, fd) != 0)
    fprintf(stderr, "WIFILT | cannot bind a socket to WiFi: %s\n", strerror(errno));
}

void nativeBindSocketFor(int fd, const struct sockaddr *peer) {
  if (!peer || peer->sa_family != AF_INET) return;
  const uint32_t address = ((const struct sockaddr_in *)peer)->sin_addr.s_addr;
  if ((ntohl(address) >> 24) == 127) return;
  if (nativeAddressIsOnLocalLink(address)) nativeRouteSocket(fd, address);
}

bool nativeIsLanInterface(const char *name) {
  if (!name) return false;
  {
    std::lock_guard<std::mutex> guard(g_lock);
    if (g_handle.load() && g_ifname == name) return true;
  }
  return isWifiName(name);
}

namespace {
char g_kept[4096] __attribute__((aligned(16)));   // what the program sees
// Never destroyed: the thread below still runs while the program exits.
std::mutex &g_keptLock = *new std::mutex;

void *mapKeptPage(const char *name) {
  const std::string path = nativeConfigDir() + "/" + name;
  int fd = open(path.c_str(), O_RDWR | O_CREAT | O_CLOEXEC, 0600);
  if (fd < 0) return nullptr;
  void *page = MAP_FAILED;
  // Really allocated, or the first write to a full disk would be a SIGBUS.
  if (posix_fallocate(fd, 0, 4096) == 0) page = mmap(nullptr, 4096, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  close(fd);
  return page == MAP_FAILED ? nullptr : page;
}
}  // namespace

// The file outlives the process, however it ends. Writing a mapped page waits
// while the kernel is storing it, and the caller is the loop that feeds the
// transmitter: so a thread does it. Without the file (a full disk) nothing is
// remembered and all works.
void *androidKeptPage(const char *name) {
  if (void *page = mapKeptPage(name)) {
    memcpy(g_kept, page, sizeof(g_kept));
    std::thread([page] {
      char now[sizeof(g_kept)];
      for (;;) {
        usleep(20000);
        {
          std::lock_guard<std::mutex> guard(g_keptLock);
          memcpy(now, g_kept, sizeof(now));
        }
        if (memcmp(now, page, sizeof(now)) != 0) memcpy(page, now, sizeof(now));
      }
    }).detach();
  }
  return g_kept;
}

std::mutex &androidKeptLock() { return g_keptLock; }

#endif
