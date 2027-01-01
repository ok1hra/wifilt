// The Android build's link to the app that started it (android/, Kotlin), and the
// routing of its sockets. Everything here is Android only.
//
// The app starts this binary as a child process and talks to it over the standard
// streams, one line per message:
//
//   (WIFILT_ACCESS_TOKEN in the environment: see net/access_token.h)
//   app -> wifilt   net <handle> <ifname> <ip> <rssi>   the WiFi network in use
//                   net 0                               no WiFi
//                   quit                                stop cleanly
//   wifilt -> app   @READY <http> <dxc> <audio>         the ports really bound
//                   @ERROR <text>                       a listener failed
//                   @RADIO <tx> <linked> <model>        on every change, 0 or 1
//
// After ESP.restart() the process has forgotten the network, so the app sends
// "net" again after every @READY. End of file on stdin means the app is gone:
// wifilt logs the radio out and exits -- an orphan must never keep a radio
// session, let alone a transmission.
//
// Why sockets are bound at all: an IC-705 serving as the access point has no
// internet, so Android keeps the mobile network as the default route and a plain
// socket never reaches the radio. Binding the whole process to WiFi would cut the
// DX cluster off instead, hence per socket.
//
// And by destination, not simply "WiFi": a phone can be on the home WiFi and serve
// as a hotspot at the same time (wlan0 + ap_br_wlan2 on a Pixel 9 Pro), with the
// radio on the hotspot. Android has no network handle for that side; only a socket
// bound to nothing gets there.
#pragma once

#if defined(__ANDROID__)

#include <mutex>

struct sockaddr;

// Reads stdin on its own thread from now on (--android-control).
void nativeAndroidControlStart();
// The @READY / @ERROR line, once setup() has bound its listeners.
void nativeAndroidReportListeners();

// Points a UDP socket at the network this peer is on (network byte order): the
// phone's own hotspot, else WiFi. Cheap enough per new peer, not per packet.
void nativeRouteSocket(int fd, unsigned peer);
// An outgoing TCP socket: WiFi when the peer is on its subnet, else the default.
void nativeBindSocketFor(int fd, const struct sockaddr *peer);
// Changes with every "net" message that names another network; a long-lived
// socket compares it and routes itself again.
unsigned nativeLanGeneration();

// Whether the LAN side may use this interface -- never the mobile data one.
bool nativeIsLanInterface(const char *name);
int  nativeAndroidRssi();   // dBm, -999 unknown

// 4 KB, zeroed when new, that are still there after the process was killed: a
// thread stores them every 20 ms. Write under the lock. One page per program.
void *androidKeptPage(const char *name);
std::mutex &androidKeptLock();

#endif
