#include "WiFi.h"

#include <ctype.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <map>
#include <mutex>
#include <string>
#include <vector>

#ifdef _WIN32
  #include <iphlpapi.h>
#else
  #include <ifaddrs.h>
  #include <net/if.h>
  #ifdef __linux__
    #include <dirent.h>
    #include <linux/if_packet.h>
    #include <linux/wireless.h>
    #include <sys/ioctl.h>
    #include <sys/stat.h>
  #elif defined(__APPLE__)
    #include <net/if_dl.h>
  #endif
#endif

// Linux with a /sys and a /proc/net this process may read. An Android app may
// not; there the app itself supplies the figures (platform/android_net.h).
#if defined(__linux__) && !defined(__ANDROID__)
  #define WIFILT_LINUX_HOST 1
#else
  #define WIFILT_LINUX_HOST 0
#endif

#if defined(__ANDROID__)
  #include "android_net.h"
#endif

WiFiClass WiFi;

// The remote access VPN's TAP (native/platform/vpn.cpp names it wlvpn0). Kept
// out of broadcasts and out of the "primary" address; local-trx compiles this
// file too, and for it the rule is the same.
__attribute__((unused)) static bool isVpnInterface(const char *name) {
  return name && strncmp(name, "wlvpn", 5) == 0;
}

// ---------------------------------------------------------------------------
// socket_compat
// ---------------------------------------------------------------------------

bool nativeSocketsInit(void) {
#ifdef _WIN32
  WSADATA data;
  return WSAStartup(MAKEWORD(2, 2), &data) == 0;
#else
  return true;
#endif
}

void nativeSocketsShutdown(void) {
#ifdef _WIN32
  WSACleanup();
#endif
}

bool nativeSocketSetNonBlocking(wifilt_socket_t socket, bool nonBlocking) {
  if (socket == WIFILT_INVALID_SOCKET) return false;
#ifdef _WIN32
  u_long mode = nonBlocking ? 1 : 0;
  return ioctlsocket(socket, FIONBIO, &mode) == 0;
#else
  int flags = fcntl(socket, F_GETFL, 0);
  if (flags < 0) return false;
  flags = nonBlocking ? (flags | O_NONBLOCK) : (flags & ~O_NONBLOCK);
  return fcntl(socket, F_SETFL, flags) == 0;
#endif
}

const char *nativeSocketErrorText(void) {
#ifdef _WIN32
  // FormatMessage would be more faithful, but it allocates and needs freeing on
  // an error path. The handful of failures that actually happen here are worth
  // naming outright; anything else falls back to the numeric code.
  static char buffer[64];
  const int error = WSAGetLastError();
  switch (error) {
    case WSAEACCES:       return "permission denied";
    case WSAEADDRINUSE:   return "address already in use";
    case WSAEADDRNOTAVAIL:return "address not available";
    case WSAENETDOWN:     return "network is down";
    case WSAECONNREFUSED: return "connection refused";
    case WSAETIMEDOUT:    return "timed out";
    case WSAEHOSTUNREACH: return "host unreachable";
    default:
      snprintf(buffer, sizeof(buffer), "winsock error %d", error);
      return buffer;
  }
#else
  return strerror(errno);
#endif
}

bool nativeSocketErrorWasPermission(void) {
#ifdef _WIN32
  return WSAGetLastError() == WSAEACCES;
#else
  return errno == EACCES;
#endif
}

bool nativeAddressIsOnLocalLink(uint32_t networkOrderAddress) {
  const uint32_t address = ntohl(networkOrderAddress);
  if ((address >> 24) == 127) return true;              // loopback

#ifdef _WIN32
  ULONG size = 15 * 1024;
  IP_ADAPTER_ADDRESSES *adapters = (IP_ADAPTER_ADDRESSES *)malloc(size);
  if (!adapters) return false;
  bool local = false;
  if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST |
                           GAA_FLAG_SKIP_DNS_SERVER, nullptr, adapters, &size) == NO_ERROR) {
    for (IP_ADAPTER_ADDRESSES *a = adapters; a && !local; a = a->Next) {
      for (IP_ADAPTER_UNICAST_ADDRESS *u = a->FirstUnicastAddress; u; u = u->Next) {
        if (u->Address.lpSockaddr->sa_family != AF_INET) continue;
        const uint32_t own =
            ntohl(((struct sockaddr_in *)u->Address.lpSockaddr)->sin_addr.s_addr);
        const uint8_t bits = u->OnLinkPrefixLength;
        const uint32_t mask = bits == 0 ? 0 : (0xFFFFFFFFu << (32 - bits));
        if ((own & mask) == (address & mask)) { local = true; break; }
      }
    }
  }
  free(adapters);
  return local;
#else
  struct ifaddrs *interfaces = nullptr;
  if (getifaddrs(&interfaces) != 0) return false;

  bool local = false;
  for (struct ifaddrs *entry = interfaces; entry && !local; entry = entry->ifa_next) {
    if (!entry->ifa_addr || !entry->ifa_netmask) continue;
    if (entry->ifa_addr->sa_family != AF_INET) continue;
    const uint32_t own =
        ntohl(((struct sockaddr_in *)entry->ifa_addr)->sin_addr.s_addr);
    const uint32_t mask =
        ntohl(((struct sockaddr_in *)entry->ifa_netmask)->sin_addr.s_addr);
    if ((own & mask) == (address & mask)) local = true;
  }
  freeifaddrs(interfaces);
  return local;
#endif
}

bool nativeSocketErrorWasInUse(void) {
#ifdef _WIN32
  return WSAGetLastError() == WSAEADDRINUSE;
#else
  return errno == EADDRINUSE;
#endif
}

bool nativeSocketSetNoDelay(wifilt_socket_t socket, bool noDelay) {
  if (socket == WIFILT_INVALID_SOCKET) return false;
  int value = noDelay ? 1 : 0;
  return setsockopt(socket, IPPROTO_TCP, TCP_NODELAY, (const char *)&value,
                    sizeof(value)) == 0;
}

// ---------------------------------------------------------------------------
// Own interfaces: nativeAddressIsOwn(), nativeSendBroadcast()
// ---------------------------------------------------------------------------

namespace {

struct OwnInterface {
  uint32_t address;     // network order
  uint32_t broadcast;   // network order; 0 = the interface cannot broadcast
  unsigned index;       // the OS interface index, for IP_PKTINFO
};

uint64_t steadyMs() {
  return (uint64_t)std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::steady_clock::now().time_since_epoch())
      .count();
}

// nativeAddressIsOwn() runs for every datagram a socket receives, and listing
// the interfaces is a netlink round trip, so the list is reused for two seconds:
// free in the receive path, still quick to follow a DHCP change. Callers hold
// g_ownLock.
std::mutex                g_ownLock;
std::vector<OwnInterface> g_own;
uint64_t                  g_ownAt = 0;
bool                      g_ownValid = false;

void refreshOwnInterfacesLocked() {
  const uint64_t now = steadyMs();
  if (g_ownValid && now - g_ownAt < 2000) return;
  g_own.clear();
  g_ownAt = now;
  g_ownValid = true;

#ifdef _WIN32
  ULONG size = 15 * 1024;
  IP_ADAPTER_ADDRESSES *adapters = (IP_ADAPTER_ADDRESSES *)malloc(size);
  if (!adapters) return;
  if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST |
                           GAA_FLAG_SKIP_DNS_SERVER, nullptr, adapters, &size) == NO_ERROR) {
    for (IP_ADAPTER_ADDRESSES *a = adapters; a; a = a->Next) {
      if (a->OperStatus != IfOperStatusUp) continue;
      if (a->IfType == IF_TYPE_SOFTWARE_LOOPBACK) continue;
      for (IP_ADAPTER_UNICAST_ADDRESS *u = a->FirstUnicastAddress; u; u = u->Next) {
        if (u->Address.lpSockaddr->sa_family != AF_INET) continue;
        const uint32_t own = ((struct sockaddr_in *)u->Address.lpSockaddr)->sin_addr.s_addr;
        const uint8_t bits = u->OnLinkPrefixLength;
        // /31 and /32 have no broadcast address of their own.
        const uint32_t mask = bits == 0 ? 0 : (0xFFFFFFFFu << (32 - bits));
        const uint32_t broadcast = bits < 31 ? htonl(ntohl(own) | ~mask) : 0;
        g_own.push_back({own, broadcast, (unsigned)a->IfIndex});
      }
    }
  }
  free(adapters);
#else
  struct ifaddrs *interfaces = nullptr;
  if (getifaddrs(&interfaces) != 0) return;
  for (struct ifaddrs *entry = interfaces; entry; entry = entry->ifa_next) {
    if (!entry->ifa_addr || entry->ifa_addr->sa_family != AF_INET) continue;
    if (entry->ifa_flags & IFF_LOOPBACK) continue;
    if (!(entry->ifa_flags & IFF_UP)) continue;
    const uint32_t own = ((struct sockaddr_in *)entry->ifa_addr)->sin_addr.s_addr;
    uint32_t broadcast = 0;
    if ((entry->ifa_flags & IFF_BROADCAST) && entry->ifa_broadaddr)
      broadcast = ((struct sockaddr_in *)entry->ifa_broadaddr)->sin_addr.s_addr;
    // The remote access VPN (wlvpn0, native/platform/vpn.cpp) is an own
    // address -- its echoes must still be recognised -- but no broadcast goes
    // out of it: TrxNet discovery across the internet would merge the home
    // station's net with the laptop's and set off NET_ID conflicts.
    if (isVpnInterface(entry->ifa_name)) broadcast = 0;
#if defined(__ANDROID__)
    // Nor out of the phone's mobile data link.
    if (!nativeIsLanInterface(entry->ifa_name)) broadcast = 0;
#endif
    g_own.push_back({own, broadcast, if_nametoindex(entry->ifa_name)});
  }
  freeifaddrs(interfaces);
#endif
}

}  // namespace

bool nativeAddressIsOwn(uint32_t networkOrderAddress) {
  std::lock_guard<std::mutex> guard(g_ownLock);
  refreshOwnInterfacesLocked();
  for (const OwnInterface &own : g_own)
    if (own.address == networkOrderAddress) return true;
  return false;
}

bool nativeSendBroadcast(wifilt_socket_t socket, const uint8_t *data, size_t length,
                         uint16_t port) {
  if (socket == WIFILT_INVALID_SOCKET) return false;
  std::vector<OwnInterface> interfaces;
  {
    std::lock_guard<std::mutex> guard(g_ownLock);
    refreshOwnInterfacesLocked();
    interfaces = g_own;
  }

  struct sockaddr_in target;
  memset(&target, 0, sizeof(target));
  target.sin_family = AF_INET;
  target.sin_port = htons(port);

  bool tried = false, sent = false;
#if defined(__linux__)
  // One copy per interface, not per address: a second address on the same
  // interface would only send the same frame onto the same wire again.
  target.sin_addr.s_addr = htonl(INADDR_BROADCAST);
  std::vector<unsigned> done;
  for (const OwnInterface &own : interfaces) {
    if (!own.broadcast || !own.index) continue;
    if (std::find(done.begin(), done.end(), own.index) != done.end()) continue;
    done.push_back(own.index);
    tried = true;
#if defined(__ANDROID__)
    nativeRouteSocket(socket, own.address);
#endif

    char control[CMSG_SPACE(sizeof(struct in_pktinfo))];
    memset(control, 0, sizeof(control));
    struct iovec iov = {(void *)data, length};
    struct msghdr message;
    memset(&message, 0, sizeof(message));
    message.msg_name = &target;
    message.msg_namelen = sizeof(target);
    message.msg_iov = &iov;
    message.msg_iovlen = 1;
    message.msg_control = control;
    message.msg_controllen = sizeof(control);
    struct cmsghdr *header = CMSG_FIRSTHDR(&message);
    header->cmsg_level = IPPROTO_IP;
    header->cmsg_type = IP_PKTINFO;
    header->cmsg_len = CMSG_LEN(sizeof(struct in_pktinfo));
    struct in_pktinfo *info = (struct in_pktinfo *)CMSG_DATA(header);
    info->ipi_ifindex = (int)own.index;
    info->ipi_spec_dst.s_addr = own.address;   // the source address of this copy
    if (::sendmsg(socket, &message, 0) >= 0) sent = true;
  }
#else
  std::vector<uint32_t> done;
  for (const OwnInterface &own : interfaces) {
    if (!own.broadcast) continue;
    if (std::find(done.begin(), done.end(), own.broadcast) != done.end()) continue;
    done.push_back(own.broadcast);
    tried = true;
    target.sin_addr.s_addr = own.broadcast;
    if (::sendto(socket, (const char *)data, (int)length, 0, (struct sockaddr *)&target,
                 sizeof(target)) >= 0)
      sent = true;
  }
#endif

  if (!tried) {
    // No interface to fan out to (or none listed): what a plain send would do.
    target.sin_addr.s_addr = htonl(INADDR_BROADCAST);
    sent = ::sendto(socket, (const char *)data, (int)length, 0, (struct sockaddr *)&target,
                    sizeof(target)) >= 0;
  }
  return sent;
}

bool NativeBroadcastEcho::isEcho(uint32_t sourceAddress, uint16_t sourcePort,
                                 const uint8_t *data, size_t length) {
  if (!nativeAddressIsOwn(sourceAddress)) return false;

  uint32_t hash = 2166136261u;   // FNV-1a
  for (size_t i = 0; i < length; i++) {
    hash ^= data[i];
    hash *= 16777619u;
  }
  // The copies are sent back to back and looped back by the kernel at once;
  // 200 ms is generous for that and far below the 30 s between two ANNOUNCEs.
  const uint64_t now = steadyMs();
  for (const Seen &s : seen) {
    if (!s.address || now - s.atMs > 200) continue;
    if (s.port == sourcePort && s.hash == hash && s.length == length &&
        s.address != sourceAddress)
      return true;
  }
  Seen &slot = seen[next];
  next = (next + 1) % (sizeof(seen) / sizeof(seen[0]));
  slot.address = sourceAddress;
  slot.port = sourcePort;
  slot.hash = hash;
  slot.length = length;
  slot.atMs = now;
  return false;
}

// ---------------------------------------------------------------------------
// SocketHandle
// ---------------------------------------------------------------------------

class SocketHandle {
public:
  explicit SocketHandle(wifilt_socket_t socket) : socket(socket) {}
  ~SocketHandle() { close(); }

  void close() {
    if (socket != WIFILT_INVALID_SOCKET) {
      WIFILT_CLOSE_SOCKET(socket);
      socket = WIFILT_INVALID_SOCKET;
    }
  }

  wifilt_socket_t socket;
  int             peeked = -1;
  // Set once the peer closes. Kept separate from the descriptor so connected()
  // can still report true while unread bytes remain, which is what the Arduino
  // client does and what the sketch's drain loops rely on.
  bool            peerClosed = false;
  IPAddress       remote;
  uint16_t        remotePort = 0;
};

namespace {

// Resolves host:port and connects, bounded by timeoutMs so a dead DX cluster
// cannot wedge the sketch loop. The ESP32 client is bounded the same way.
wifilt_socket_t connectTo(const char *host, uint16_t port, int32_t timeoutMs,
                          IPAddress &resolved) {
  if (!host || !*host) return WIFILT_INVALID_SOCKET;

  char service[8];
  snprintf(service, sizeof(service), "%u", (unsigned)port);

  struct addrinfo hints;
  memset(&hints, 0, sizeof(hints));
  hints.ai_family = AF_INET;   // the whole protocol surface here is IPv4
  hints.ai_socktype = SOCK_STREAM;

  struct addrinfo *results = nullptr;
  if (getaddrinfo(host, service, &hints, &results) != 0 || !results)
    return WIFILT_INVALID_SOCKET;

  wifilt_socket_t handle = WIFILT_INVALID_SOCKET;
  for (struct addrinfo *entry = results; entry; entry = entry->ai_next) {
    handle = ::socket(entry->ai_family, entry->ai_socktype, entry->ai_protocol);
    if (handle == WIFILT_INVALID_SOCKET) continue;

    nativeSocketSetNonBlocking(handle, true);
#if defined(__ANDROID__)
    nativeBindSocketFor(handle, entry->ai_addr);
#endif
    int rc = ::connect(handle, entry->ai_addr, (socklen_t)entry->ai_addrlen);

    bool connected = (rc == 0);
    if (!connected) {
      fd_set writable;
      FD_ZERO(&writable);
      FD_SET(handle, &writable);
      struct timeval tv;
      tv.tv_sec = timeoutMs / 1000;
      tv.tv_usec = (timeoutMs % 1000) * 1000;
      if (select((int)handle + 1, nullptr, &writable, nullptr, &tv) > 0) {
        int error = 0;
        socklen_t length = sizeof(error);
        if (getsockopt(handle, SOL_SOCKET, SO_ERROR, (char *)&error, &length) == 0)
          connected = (error == 0);
      }
    }

    if (connected) {
      struct sockaddr_in *address = (struct sockaddr_in *)entry->ai_addr;
      resolved = IPAddress((uint32_t)address->sin_addr.s_addr);
      break;
    }

    WIFILT_CLOSE_SOCKET(handle);
    handle = WIFILT_INVALID_SOCKET;
  }

  freeaddrinfo(results);
  return handle;
}

}  // namespace

// ---------------------------------------------------------------------------
// WiFiClient
// ---------------------------------------------------------------------------

WiFiClient::WiFiClient() {}
WiFiClient::WiFiClient(std::shared_ptr<SocketHandle> handle)
    : handle(std::move(handle)) {}

int WiFiClient::connect(IPAddress ip, uint16_t port) {
  return connect(ip, port, 3000);
}

int WiFiClient::connect(const char *host, uint16_t port) {
  return connect(host, port, 3000);
}

int WiFiClient::connect(IPAddress ip, uint16_t port, int32_t timeoutMs) {
  char literal[16];
  snprintf(literal, sizeof(literal), "%u.%u.%u.%u", ip[0], ip[1], ip[2], ip[3]);
  return connect(literal, port, timeoutMs);
}

int WiFiClient::connect(const char *host, uint16_t port, int32_t timeoutMs) {
  stop();

  IPAddress resolved;
  wifilt_socket_t socket = connectTo(host, port, timeoutMs, resolved);
  if (socket == WIFILT_INVALID_SOCKET) return 0;

  handle = std::make_shared<SocketHandle>(socket);
  handle->remote = resolved;
  handle->remotePort = port;
  return 1;
}

size_t WiFiClient::write(uint8_t value) { return write(&value, 1); }

size_t WiFiClient::write(const uint8_t *buffer, size_t size) {
  if (!handle || handle->socket == WIFILT_INVALID_SOCKET || !buffer || !size)
    return 0;

  size_t sent = 0;
  while (sent < size) {
    int chunk = ::send(handle->socket, (const char *)buffer + sent,
                       (int)(size - sent), 0);
    if (chunk > 0) {
      sent += (size_t)chunk;
      continue;
    }
    if (chunk < 0 && WIFILT_WOULD_BLOCK()) {
      // The socket is non-blocking so the loop keeps turning. Wait briefly for
      // room rather than dropping the tail, which would corrupt a WebSocket
      // frame mid-flight.
      fd_set writable;
      FD_ZERO(&writable);
      FD_SET(handle->socket, &writable);
      struct timeval tv;
      tv.tv_sec = 0;
      tv.tv_usec = 50 * 1000;
      if (select((int)handle->socket + 1, nullptr, &writable, nullptr, &tv) > 0)
        continue;
      break;
    }
    handle->peerClosed = true;
    break;
  }
  return sent;
}

int WiFiClient::available() {
  if (!handle || handle->socket == WIFILT_INVALID_SOCKET) return 0;

  int pending = handle->peeked >= 0 ? 1 : 0;

  char probe[1];
  int peeked = ::recv(handle->socket, probe, sizeof(probe), MSG_PEEK);
  if (peeked > 0) return pending + 1;
  if (peeked == 0) handle->peerClosed = true;
  else if (!WIFILT_WOULD_BLOCK()) handle->peerClosed = true;

  return pending;
}

int WiFiClient::read() {
  if (!handle) return -1;
  if (handle->peeked >= 0) {
    int value = handle->peeked;
    handle->peeked = -1;
    return value;
  }
  uint8_t byte;
  int got = read(&byte, 1);
  return got == 1 ? byte : -1;
}

int WiFiClient::read(uint8_t *buffer, size_t size) {
  if (!handle || handle->socket == WIFILT_INVALID_SOCKET || !buffer || !size)
    return -1;

  size_t offset = 0;
  if (handle->peeked >= 0) {
    buffer[0] = (uint8_t)handle->peeked;
    handle->peeked = -1;
    offset = 1;
    if (size == 1) return 1;
  }

  int got = ::recv(handle->socket, (char *)buffer + offset,
                   (int)(size - offset), 0);
  if (got > 0) return (int)(offset + (size_t)got);
  if (got == 0) handle->peerClosed = true;
  else if (!WIFILT_WOULD_BLOCK()) handle->peerClosed = true;

  return offset > 0 ? (int)offset : (got == 0 ? 0 : -1);
}

int WiFiClient::peek() {
  if (!handle) return -1;
  if (handle->peeked < 0) handle->peeked = read();
  return handle->peeked;
}

void WiFiClient::flush() {
  // Nothing is buffered on our side: write() pushes straight to the socket.
}

void WiFiClient::stop() {
  if (handle) handle->close();
  handle.reset();
}

uint8_t WiFiClient::connected() {
  if (!handle || handle->socket == WIFILT_INVALID_SOCKET) return 0;
  // Unread data keeps the client "connected" even after the peer hung up, so
  // the sketch's drain loops can finish the last frame.
  if (available() > 0) return 1;
  return handle->peerClosed ? 0 : 1;
}

WiFiClient::operator bool() { return connected() != 0; }

void WiFiClient::setNoDelay(bool noDelay) {
  if (handle) nativeSocketSetNoDelay(handle->socket, noDelay);
}

void WiFiClient::setTimeout(uint32_t seconds) {
  Stream::setTimeout((unsigned long)seconds * 1000UL);
}

int WiFiClient::fd() const {
  return handle ? (int)handle->socket : -1;
}

IPAddress WiFiClient::remoteIP() const {
  return handle ? handle->remote : IPAddress();
}

uint16_t WiFiClient::remotePort() const {
  return handle ? handle->remotePort : 0;
}

bool WiFiClient::operator==(const WiFiClient &other) const {
  return handle == other.handle;
}

// ---------------------------------------------------------------------------
// WiFiServer
// ---------------------------------------------------------------------------

static std::string g_bindAddress; // empty = INADDR_ANY, unchanged default

void nativeSetBindAddress(const std::string &ip) { g_bindAddress = ip; }
const std::string &nativeBindAddress() { return g_bindAddress; }

// The sketch names its listeners by the box's ports (80, 82, 83). On a PC those
// are privileged, and an operator who moved HTTP with --port used to get a page
// that loaded and an audio port that silently did not. Every listener is
// therefore filed here under the port the sketch asked for, with the port it
// really got -- /ports.js hands the real ones to the browser, /health.json says
// which ones failed and why.
//
// An explicit --port/--dxc-port/--audio-port is the operator's own choice and is
// never second-guessed. Without one, a privileged port that cannot be bound
// (no CAP_NET_BIND_SERVICE, or already taken) falls back to +8000. Each port on
// its own: the WebSocket ports do not take part in the origin, so the audio
// moving to 8083 costs nothing when 80 itself was fine. HTTP moving DOES change
// the origin, and with it which QSO log the browser shows -- which is why the
// last HTTP port is remembered (main.cpp) and the pages warn when it moved.
namespace {
struct ListenerReport {
  uint16_t    actual = 0;
  bool        ok = false;
  std::string error;
};
std::map<uint16_t, uint16_t>       g_portOverrides;   // requested -> explicit
std::map<uint16_t, ListenerReport> g_listenerReports; // requested -> outcome
const uint16_t kFallbackOffset = 8000;

bool fallbackAllowed(uint16_t requested) {
  return requested == 80 || requested == 82 || requested == 83;
}
}  // namespace

void nativeSetPortOverride(uint16_t requested, uint16_t port) {
  if (port) g_portOverrides[requested] = port;
}

uint16_t nativeActualPort(uint16_t requested) {
  auto found = g_listenerReports.find(requested);
  if (found != g_listenerReports.end() && found->second.ok) return found->second.actual;
  auto override = g_portOverrides.find(requested);
  return override != g_portOverrides.end() ? override->second : requested;
}

bool nativeListenerOk(uint16_t requested) {
  auto found = g_listenerReports.find(requested);
  return found != g_listenerReports.end() && found->second.ok;
}

const char *nativeListenerError(uint16_t requested) {
  auto found = g_listenerReports.find(requested);
  return found == g_listenerReports.end() ? "" : found->second.error.c_str();
}

WiFiServer::WiFiServer(uint16_t port, uint8_t maxClients)
    : port(port), maxClients(maxClients) {}

WiFiServer::~WiFiServer() { end(); }

void WiFiServer::begin(uint16_t newPort) {
  if (newPort) port = newPort;
  end();

  // `port` stays the sketch's name for this listener; what it ends up on is
  // filed under that name. A listener that fails to bind MUST be loud: the
  // Arduino API returns void, so the sketch cannot tell on its own.
  const uint16_t requested = port;
  auto override = g_portOverrides.find(requested);
  const bool explicitPort = override != g_portOverrides.end();
  ListenerReport &report = g_listenerReports[requested];
  report = ListenerReport();

  std::string error;
  bool denied = false, taken = false;
  uint16_t target = explicitPort ? override->second : requested;
  listener = openListener(target, &error, &denied, &taken);

  if (listener == WIFILT_INVALID_SOCKET && !explicitPort && (denied || taken) &&
      fallbackAllowed(requested)) {
    const uint16_t fallback = (uint16_t)(requested + kFallbackOffset);
    fprintf(stderr, "WIFILT | port %u: trying %u instead\n", (unsigned)requested,
            (unsigned)fallback);
    std::string fallbackError;
    bool fallbackDenied = false, fallbackTaken = false;
    listener = openListener(fallback, &fallbackError, &fallbackDenied, &fallbackTaken);
    if (listener != WIFILT_INVALID_SOCKET) {
      target = fallback;
      // Kept: the reason it is not on its own port is the part worth showing.
      report.error = error;
    } else {
      error = error + "; " + std::to_string(fallback) + ": " + fallbackError;
    }
  }

  if (listener == WIFILT_INVALID_SOCKET) {
    report.ok = false;
    report.actual = 0;
    report.error = error;
    return;
  }
  report.ok = true;
  report.actual = target;
  if (target != requested)
    fprintf(stderr, "WIFILT | port %u is listening on %u\n", (unsigned)requested,
            (unsigned)target);
}

wifilt_socket_t WiFiServer::openListener(uint16_t target, std::string *error,
                                         bool *denied, bool *taken) {
  wifilt_socket_t socket = ::socket(AF_INET, SOCK_STREAM, 0);
  if (socket == WIFILT_INVALID_SOCKET) {
    *error = std::string("cannot create socket: ") + nativeSocketErrorText();
    fprintf(stderr, "WIFILT | port %u: %s\n", (unsigned)target, error->c_str());
    return WIFILT_INVALID_SOCKET;
  }

  int reuse = 1;
  setsockopt(socket, SOL_SOCKET, SO_REUSEADDR, (const char *)&reuse,
             sizeof(reuse));

  struct sockaddr_in address;
  memset(&address, 0, sizeof(address));
  address.sin_family = AF_INET;
  address.sin_addr.s_addr = htonl(INADDR_ANY);
  if (!g_bindAddress.empty()) {
    if (inet_pton(AF_INET, g_bindAddress.c_str(), &address.sin_addr) != 1) {
      fprintf(stderr, "WIFILT | --bind-ip '%s' is not a valid IPv4 address -- falling back to INADDR_ANY\n",
              g_bindAddress.c_str());
      address.sin_addr.s_addr = htonl(INADDR_ANY);
    }
  }
  address.sin_port = htons(target);

  if (::bind(socket, (struct sockaddr *)&address, sizeof(address)) != 0) {
    *denied = nativeSocketErrorWasPermission();
    *taken = nativeSocketErrorWasInUse();
    *error = nativeSocketErrorText();
    fprintf(stderr, "WIFILT | port %u: BIND FAILED -- %s\n", (unsigned)target,
            error->c_str());
    if (*denied && target < 1024) {
#ifdef _WIN32
      fprintf(stderr, "WIFILT |   ports below 1024 need an elevated process\n");
#else
      fprintf(stderr,
              "WIFILT |   ports below 1024 need root, or:\n"
              "WIFILT |   sudo setcap cap_net_bind_service,cap_sys_time=+ep <path to wifilt>\n");
#endif
    }
    if (*taken)
      fprintf(stderr, "WIFILT |   another process is already on port %u\n",
              (unsigned)target);
    WIFILT_CLOSE_SOCKET(socket);
    return WIFILT_INVALID_SOCKET;
  }

  if (::listen(socket, maxClients) != 0) {
    *error = std::string("listen failed: ") + nativeSocketErrorText();
    fprintf(stderr, "WIFILT | port %u: %s\n", (unsigned)target, error->c_str());
    WIFILT_CLOSE_SOCKET(socket);
    return WIFILT_INVALID_SOCKET;
  }

  nativeSocketSetNonBlocking(socket, true);
  return socket;
}

void WiFiServer::end() {
  if (listener != WIFILT_INVALID_SOCKET) {
    WIFILT_CLOSE_SOCKET(listener);
    listener = WIFILT_INVALID_SOCKET;
  }
}

void WiFiServer::stop() { end(); }
void WiFiServer::close() { end(); }
void WiFiServer::setNoDelay(bool value) { noDelay = value; }

WiFiClient WiFiServer::available() {
  if (listener == WIFILT_INVALID_SOCKET) return WiFiClient();

  struct sockaddr_in peer;
  socklen_t length = sizeof(peer);
  wifilt_socket_t accepted =
      ::accept(listener, (struct sockaddr *)&peer, &length);
  if (accepted == WIFILT_INVALID_SOCKET) return WiFiClient();

  nativeSocketSetNonBlocking(accepted, true);
  if (noDelay) nativeSocketSetNoDelay(accepted, true);

  auto handle = std::make_shared<SocketHandle>(accepted);
  handle->remote = IPAddress((uint32_t)peer.sin_addr.s_addr);
  handle->remotePort = ntohs(peer.sin_port);
  return WiFiClient(handle);
}

WiFiClient WiFiServer::accept() { return available(); }

bool WiFiServer::hasClient() {
  if (listener == WIFILT_INVALID_SOCKET) return false;
  fd_set readable;
  FD_ZERO(&readable);
  FD_SET(listener, &readable);
  struct timeval tv = {0, 0};
  return select((int)listener + 1, &readable, nullptr, nullptr, &tv) > 0;
}

// ---------------------------------------------------------------------------
// WiFiClass
// ---------------------------------------------------------------------------

namespace {

// First non-loopback IPv4 address, with its MAC. This is what the operator
// types into a browser, and what SETUP shows.
bool primaryInterface(IPAddress *address, uint8_t mac[6]) {
  bool found = false;

#ifdef _WIN32
  ULONG size = 15 * 1024;
  IP_ADAPTER_ADDRESSES *adapters = (IP_ADAPTER_ADDRESSES *)malloc(size);
  if (!adapters) return false;

  if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST |
                           GAA_FLAG_SKIP_DNS_SERVER, nullptr, adapters, &size) == NO_ERROR) {
    for (IP_ADAPTER_ADDRESSES *a = adapters; a && !found; a = a->Next) {
      if (a->OperStatus != IfOperStatusUp) continue;
      if (a->IfType == IF_TYPE_SOFTWARE_LOOPBACK) continue;
      for (IP_ADAPTER_UNICAST_ADDRESS *u = a->FirstUnicastAddress; u; u = u->Next) {
        if (u->Address.lpSockaddr->sa_family != AF_INET) continue;
        struct sockaddr_in *in = (struct sockaddr_in *)u->Address.lpSockaddr;
        if (address) *address = IPAddress((uint32_t)in->sin_addr.s_addr);
        if (mac && a->PhysicalAddressLength >= 6)
          memcpy(mac, a->PhysicalAddress, 6);
        found = true;
        break;
      }
    }
  }
  free(adapters);
#else
  struct ifaddrs *interfaces = nullptr;
  if (getifaddrs(&interfaces) != 0) return false;

  for (struct ifaddrs *entry = interfaces; entry; entry = entry->ifa_next) {
    if (!entry->ifa_addr) continue;
    if (entry->ifa_flags & IFF_LOOPBACK) continue;
    if (!(entry->ifa_flags & IFF_UP)) continue;
    if (entry->ifa_addr->sa_family != AF_INET) continue;
    // Not the remote access VPN: SETUP shows the LAN address, and the ICOM
    // scan sweeps the /24 around this one.
    if (isVpnInterface(entry->ifa_name)) continue;
#if defined(__ANDROID__)
    if (!nativeIsLanInterface(entry->ifa_name)) continue;
#endif

    struct sockaddr_in *in = (struct sockaddr_in *)entry->ifa_addr;
    if (address) *address = IPAddress((uint32_t)in->sin_addr.s_addr);

    // The hardware address lives on a second ifaddrs entry for the same
    // interface name -- AF_PACKET on Linux, AF_LINK on the BSDs and macOS.
  #if defined(__linux__)
    if (mac) {
      for (struct ifaddrs *hw = interfaces; hw; hw = hw->ifa_next) {
        if (!hw->ifa_addr || hw->ifa_addr->sa_family != AF_PACKET) continue;
        if (strcmp(hw->ifa_name, entry->ifa_name) != 0) continue;
        struct sockaddr_ll *ll = (struct sockaddr_ll *)hw->ifa_addr;
        if (ll->sll_halen >= 6) memcpy(mac, ll->sll_addr, 6);
        break;
      }
    }
  #elif defined(__APPLE__)
    if (mac) {
      for (struct ifaddrs *hw = interfaces; hw; hw = hw->ifa_next) {
        if (!hw->ifa_addr || hw->ifa_addr->sa_family != AF_LINK) continue;
        if (strcmp(hw->ifa_name, entry->ifa_name) != 0) continue;
        struct sockaddr_dl *dl = (struct sockaddr_dl *)hw->ifa_addr;
        if (dl->sdl_alen >= 6) memcpy(mac, LLADDR(dl), 6);
        break;
      }
    }
  #endif

    found = true;
    break;
  }
  freeifaddrs(interfaces);
#endif

  return found;
}

String formatMac(const uint8_t mac[6]) {
  char text[18];
  snprintf(text, sizeof(text), "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1],
           mac[2], mac[3], mac[4], mac[5]);
  return String(text);
}

}  // namespace

// --- provisioning: inert -----------------------------------------------------

wl_status_t WiFiClass::begin(const char *, const char *, int32_t,
                             const uint8_t *, bool) {
  return WL_CONNECTED;
}
bool WiFiClass::mode(wifi_mode_t) { return true; }
bool WiFiClass::disconnect(bool, bool) { return true; }
bool WiFiClass::reconnect() { return true; }
bool WiFiClass::setSleep(bool) { return true; }
bool WiFiClass::softAP(const char *, const char *, int, int, int) {
  // AP mode cannot exist here; APmode is forced false at startup so the sketch
  // never reaches this, and SETUP hides the captive-portal step entirely.
  return false;
}
int16_t WiFiClass::scanNetworks(bool, bool, bool, uint32_t) { return 0; }
void    WiFiClass::scanDelete() {}

String   WiFiClass::SSID(uint8_t) { return String(); }
int32_t  WiFiClass::RSSI(uint8_t) { return 0; }
int32_t  WiFiClass::channel(uint8_t) { return 0; }
uint8_t *WiFiClass::BSSID(uint8_t) { return bssid; }
uint8_t  WiFiClass::encryptionType(uint8_t) { return 0; }

bool WiFiClass::setHostname(const char *value) {
  hostname = value ? value : "";
  return true;
}

const char *WiFiClass::getHostname() { return hostname.c_str(); }

// --- state: answered from the host ------------------------------------------

wl_status_t WiFiClass::status() {
  // The OS owns the link. Reporting anything but CONNECTED would send the
  // sketch's reconnect state machine chasing a network it does not manage.
  return WL_CONNECTED;
}

// The loop asks on every pass, twice, and the answer costs the kernel a walk over
// all interfaces (a phone has dozens): kept for a quarter of a second. Time and
// address in one word, threads ask too.
IPAddress WiFiClass::localIP() {
  static std::atomic<uint64_t> kept{0};
  const uint64_t now = (uint64_t)std::chrono::duration_cast<std::chrono::milliseconds>(
      std::chrono::steady_clock::now().time_since_epoch()).count() / 250 + 1;
  uint32_t stamp = (uint32_t)now;
#if defined(__ANDROID__)
  stamp += nativeLanGeneration() << 24;   // the app named another network: ask now
#endif
  const uint64_t last = kept.load();
  if ((uint32_t)(last >> 32) == stamp) return IPAddress((uint32_t)last);
  IPAddress address;
  primaryInterface(&address, nullptr);
  kept.store((uint64_t)stamp << 32 | (uint32_t)address);
  return address;
}

IPAddress WiFiClass::softAPIP() { return IPAddress(); }
IPAddress WiFiClass::gatewayIP() { return IPAddress(); }
IPAddress WiFiClass::subnetMask() { return IPAddress(255, 255, 255, 0); }

String WiFiClass::SSID() { return String(); }

String WiFiClass::macAddress() {
  uint8_t mac[6] = {0, 0, 0, 0, 0, 0};
  primaryInterface(nullptr, mac);
  return formatMac(mac);
}

String WiFiClass::softAPmacAddress() { return macAddress(); }

// No radio, so no signal strength. Zero rather than a plausible-looking -50,
// which would show up in SETUP as a fabricated reading.
int8_t  WiFiClass::RSSI() { return 0; }
int32_t WiFiClass::channel() { return 0; }

// --- the host's own WiFi link ------------------------------------------------
//
// WiFi.RSSI() above is the box's radio and stays zero here. The machine this
// binary runs on may well have a WiFi link of its own -- a Raspberry Pi in the
// shack usually does -- and its strength is worth showing, labelled as the host
// ("RPI -48 dBm") so nobody reads it as the ESP32's figure. Only a client link
// counts: a Pi serving as a hotspot (hostapd, NetworkManager "hotspot") has no
// one signal to report, so an interface in AP mode is skipped, as is one that
// is down or not associated. -999 = nothing to show.

static const char *hostLabelFromModel() {
  // Testing only: lets a PC play the Raspberry Pi for the OI3 status topic
  // (host_status.h), which wifilt sends from a Pi alone.
  const char *forced = getenv("WIFILT_HOST_LABEL");
  if (forced && (strcmp(forced, "RPI") == 0 || strcmp(forced, "PC") == 0)) return forced;
#if WIFILT_LINUX_HOST
  FILE *file = fopen("/proc/device-tree/model", "r");
  if (file) {
    char model[64] = "";
    size_t got = fread(model, 1, sizeof(model) - 1, file);
    fclose(file);
    model[got] = '\0';
    if (strncmp(model, "Raspberry Pi", 12) == 0) return "RPI";
  }
#endif
#if defined(__ANDROID__)
  return "PHONE";
#else
  return "PC";
#endif
}

const char *nativeHostLabel() {
  static const char *label = hostLabelFromModel();
  return label;
}

#if WIFILT_LINUX_HOST
// The interface is a WiFi client (managed mode), not an AP, ad-hoc or monitor
// one. SIOCGIWMODE is cfg80211's wireless-extensions shim, built into Raspberry
// Pi OS and the usual desktop kernels; a kernel without it answers with an
// error and the interface is skipped -- no reading rather than a guess.
static bool wifiInterfaceIsClient(const char *name) {
  int sock = socket(AF_INET, SOCK_DGRAM, 0);
  if (sock < 0) return false;
  struct iwreq request;
  memset(&request, 0, sizeof(request));
  strncpy(request.ifr_name, name, IFNAMSIZ - 1);
  bool client = ioctl(sock, SIOCGIWMODE, &request) == 0 && request.u.mode == IW_MODE_INFRA;
  close(sock);
  return client;
}

static bool interfaceIsUp(const char *name) {
  char path[96];
  snprintf(path, sizeof(path), "/sys/class/net/%s/operstate", name);
  FILE *file = fopen(path, "r");
  if (!file) return false;
  char state[16] = "";
  bool up = fgets(state, sizeof(state), file) && strncmp(state, "up", 2) == 0;
  fclose(file);
  return up;
}

static int readHostWifiRssi() {
  // /proc/net/wireless: two header lines, then one per wireless interface:
  //  wlan0: 0000   70.  -40.  -256        0      0      0      0      0        0
  // The level column is dBm for every cfg80211 driver; an unassociated
  // interface reports 0 there (brcmfmac on the Pi does), hence level < 0.
  FILE *file = fopen("/proc/net/wireless", "r");
  if (!file) return -999;
  char line[256];
  int lineNo = 0, rssi = -999;
  while (fgets(line, sizeof(line), file)) {
    if (++lineNo <= 2) continue;
    char name[IFNAMSIZ] = "";
    unsigned status = 0;
    float link = 0, level = 0;
    if (sscanf(line, " %15[^:]: %x %f %f", name, &status, &link, &level) != 4) continue;
    if (level >= 0 || level < -120) continue;
    if (!interfaceIsUp(name) || !wifiInterfaceIsClient(name)) continue;
    rssi = (int)(level - 0.5f);   // -47.6 -> -48, as iw rounds
    break;
  }
  fclose(file);
  return rssi;
}
#endif

int nativeHostWifiRssi() {
#if WIFILT_LINUX_HOST
  // /state is polled by every open page; the files are cheap but not free, and
  // the driver refreshes its figure about once a second anyway.
  static std::mutex lock;
  static uint64_t stampMs = 0;
  static int cached = -999;
  std::lock_guard<std::mutex> guard(lock);
  uint64_t now = steadyMs();
  if (stampMs == 0 || now - stampMs >= 2000) {
    cached = readHostWifiRssi();
    stampMs = now;
  }
  return cached;
#elif defined(__ANDROID__)
  return nativeAndroidRssi();   // the app says (android_net.h)
#else
  return -999;   // Windows/macOS: not wired up; the topbar then shows nothing
#endif
}

// --- the host's network, for the OI3 status line ------------------------------
//
// What an operator standing at the OI3 needs in order to reach this machine:
// which WiFi it is on (or the hotspot it runs), how strong, and the address to
// type into a browser. Unlike nativeHostWifiRssi() an AP-mode interface counts
// here -- a Pi that fell back to its setup hotspot is exactly the case where
// the OI3 display is the only way to learn the network name.

#if WIFILT_LINUX_HOST
// dBm from /proc/net/wireless for one interface, or -999.
static int wirelessLevel(const char *ifname) {
  FILE *file = fopen("/proc/net/wireless", "r");
  if (!file) return -999;
  char line[256];
  int lineNo = 0, rssi = -999;
  while (fgets(line, sizeof(line), file)) {
    if (++lineNo <= 2) continue;
    char name[IFNAMSIZ] = "";
    unsigned status = 0;
    float link = 0, level = 0;
    if (sscanf(line, " %15[^:]: %x %f %f", name, &status, &link, &level) != 4) continue;
    if (strcmp(name, ifname) != 0) continue;
    if (level < 0 && level >= -120) rssi = (int)(level - 0.5f);
    break;
  }
  fclose(file);
  return rssi;
}

// SIOCGIWMODE, or -1 when the kernel does not answer.
static int wirelessMode(const char *ifname) {
  int sock = socket(AF_INET, SOCK_DGRAM, 0);
  if (sock < 0) return -1;
  struct iwreq request;
  memset(&request, 0, sizeof(request));
  strncpy(request.ifr_name, ifname, IFNAMSIZ - 1);
  int mode = ioctl(sock, SIOCGIWMODE, &request) == 0 ? (int)request.u.mode : -1;
  close(sock);
  return mode;
}

// The SSID a client interface is associated with (SIOCGIWESSID). cfg80211
// answers this for managed mode only.
static bool wirelessEssid(const char *ifname, char *out, size_t outSize) {
  out[0] = '\0';
  int sock = socket(AF_INET, SOCK_DGRAM, 0);
  if (sock < 0) return false;
  char essid[IW_ESSID_MAX_SIZE + 1];
  memset(essid, 0, sizeof(essid));
  struct iwreq request;
  memset(&request, 0, sizeof(request));
  strncpy(request.ifr_name, ifname, IFNAMSIZ - 1);
  request.u.essid.pointer = essid;
  request.u.essid.length = IW_ESSID_MAX_SIZE;
  bool ok = ioctl(sock, SIOCGIWESSID, &request) == 0;
  close(sock);
  if (!ok) return false;
  size_t n = request.u.essid.length;
  if (n > IW_ESSID_MAX_SIZE) n = IW_ESSID_MAX_SIZE;
  if (n >= outSize) n = outSize - 1;
  memcpy(out, essid, n);
  out[n] = '\0';
  return n > 0;
}

// The SSID of a hotspot this machine runs. Wireless extensions do not report
// it in AP mode, so ask iw (installed by pi-setup); failing that, work it out
// the way native/pi/files/wifi-fallback names its access point.
static void apSsid(const char *ifname, char *out, size_t outSize) {
  out[0] = '\0';
  char command[64];
  snprintf(command, sizeof(command), "iw dev %s info 2>/dev/null", ifname);
  FILE *pipe = popen(command, "r");
  if (pipe) {
    char line[160];
    while (fgets(line, sizeof(line), pipe)) {
      const char *p = line;
      while (*p == ' ' || *p == '\t') p++;
      if (strncmp(p, "ssid ", 5) != 0) continue;
      snprintf(out, outSize, "%s", p + 5);
      out[strcspn(out, "\r\n")] = '\0';
      break;
    }
    pclose(pipe);
  }
  if (out[0]) return;
  FILE *conf = fopen("/etc/default/wifi-fallback", "r");
  if (conf) {
    char line[160];
    while (fgets(line, sizeof(line), conf)) {
      if (strncmp(line, "AP_SSID=", 8) != 0) continue;
      char *v = line + 8;
      v[strcspn(v, "\r\n")] = '\0';
      size_t len = strlen(v);
      if (len >= 2 && (v[0] == '"' || v[0] == '\'') && v[len - 1] == v[0]) {
        v[len - 1] = '\0';
        v++;
      }
      snprintf(out, outSize, "%.32s", v);
      break;
    }
    fclose(conf);
  }
  if (out[0]) return;
  char path[96], mac[32] = "";
  snprintf(path, sizeof(path), "/sys/class/net/%s/address", ifname);
  FILE *file = fopen(path, "r");
  if (file) {
    if (!fgets(mac, sizeof(mac), file)) mac[0] = '\0';
    fclose(file);
  }
  char hex[16] = "";
  size_t h = 0;
  for (const char *p = mac; *p && h < sizeof(hex) - 1; p++)
    if (isxdigit((unsigned char)*p)) hex[h++] = (char)toupper((unsigned char)*p);
  hex[h] = '\0';
  snprintf(out, outSize, "WIFILT-setup-%s", h >= 4 ? hex + h - 4 : "0000");
}

static uint32_t interfaceAddress(const char *ifname) {
  struct ifaddrs *interfaces = nullptr;
  if (getifaddrs(&interfaces) != 0) return 0;
  uint32_t address = 0;
  for (struct ifaddrs *entry = interfaces; entry; entry = entry->ifa_next) {
    if (!entry->ifa_addr || entry->ifa_addr->sa_family != AF_INET) continue;
    if (strcmp(entry->ifa_name, ifname) != 0) continue;
    address = ((struct sockaddr_in *)entry->ifa_addr)->sin_addr.s_addr;
    break;
  }
  freeifaddrs(interfaces);
  return address;
}

static NativeHostNet readHostNet() {
  NativeHostNet net;
  memset(&net, 0, sizeof(net));
  net.rssi = -999;
  DIR *dir = opendir("/sys/class/net");
  if (dir) {
    struct dirent *entry;
    while ((entry = readdir(dir)) != nullptr) {
      const char *name = entry->d_name;
      if (name[0] == '.' || strlen(name) >= IFNAMSIZ) continue;
      char path[96];
      struct stat st;
      snprintf(path, sizeof(path), "/sys/class/net/%s/wireless", name);
      if (stat(path, &st) != 0) continue;
      if (!interfaceIsUp(name)) continue;
      int mode = wirelessMode(name);
      if (mode != IW_MODE_INFRA && mode != IW_MODE_MASTER) continue;
      uint32_t address = interfaceAddress(name);
      if (!address) continue;
      net.wifiUp = true;
      net.ap = mode == IW_MODE_MASTER;
      net.ip = address;
      net.ipFromWifi = true;
      if (net.ap) {
        // popen is the slow part; the hotspot's name does not change while it runs.
        static char cachedIf[IFNAMSIZ] = "";
        static char cachedSsid[33] = "";
        static uint64_t cachedAt = 0;
        uint64_t now = steadyMs();
        if (strcmp(cachedIf, name) != 0 || cachedAt == 0 || now - cachedAt >= 30000) {
          apSsid(name, cachedSsid, sizeof(cachedSsid));
          snprintf(cachedIf, sizeof(cachedIf), "%s", name);
          cachedAt = now;
        }
        snprintf(net.ssid, sizeof(net.ssid), "%s", cachedSsid);
      } else {
        net.rssi = wirelessLevel(name);
        wirelessEssid(name, net.ssid, sizeof(net.ssid));
      }
      break;
    }
    closedir(dir);
  }
  if (!net.ipFromWifi) {
    IPAddress primary;
    if (primaryInterface(&primary, nullptr)) net.ip = (uint32_t)primary;
  }
  return net;
}
#endif

NativeHostNet nativeHostNet() {
#if WIFILT_LINUX_HOST
  static std::mutex lock;
  static uint64_t stampMs = 0;
  static NativeHostNet cached;
  std::lock_guard<std::mutex> guard(lock);
  uint64_t now = steadyMs();
  if (stampMs == 0 || now - stampMs >= 2000) {
    cached = readHostNet();
    stampMs = now;
  }
  return cached;
#else
  NativeHostNet net;
  memset(&net, 0, sizeof(net));
  net.rssi = -999;
  IPAddress primary;
  if (primaryInterface(&primary, nullptr)) net.ip = (uint32_t)primary;
  return net;
#endif
}

uint8_t *WiFiClass::BSSID() { return bssid; }

int WiFiClass::hostByName(const char *name, IPAddress &result) {
  if (!name || !*name) return 0;

  struct addrinfo hints;
  memset(&hints, 0, sizeof(hints));
  hints.ai_family = AF_INET;
  hints.ai_socktype = SOCK_STREAM;

  struct addrinfo *results = nullptr;
  if (getaddrinfo(name, nullptr, &hints, &results) != 0 || !results) return 0;

  struct sockaddr_in *address = (struct sockaddr_in *)results->ai_addr;
  result = IPAddress((uint32_t)address->sin_addr.s_addr);
  freeaddrinfo(results);
  return 1;
}
