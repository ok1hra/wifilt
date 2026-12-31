// The Android build's link to the app that started it (android/, Kotlin), and the
// routing of its sockets. Everything here is Android only.
//
// The app starts this binary as a child process and talks to it over the standard
// streams, one line per message:
//
//   app -> wifilt   net <handle> <ifname> <ip> <rssi>   the WiFi network in use
//                   net 0                               no WiFi
//                   quit                                stop cleanly
//   wifilt -> app   @READY <http> <dxc> <audio>         the ports really bound
//                   @ERROR <text>                       a listener failed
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
#pragma once

#if defined(__ANDROID__)

struct sockaddr;

// Reads stdin on its own thread from now on (--android-control).
void nativeAndroidControlStart();
// The @READY / @ERROR line, once setup() has bound its listeners.
void nativeAndroidReportListeners();

// A UDP socket for the radio or the LAN: always WiFi. No-op while there is none.
void nativeBindLanSocket(int fd);
// An outgoing TCP socket: WiFi when the peer is on its subnet, else the default.
void nativeBindSocketFor(int fd, const struct sockaddr *peer);
// Changes with every "net" message that names another network; a long-lived
// socket compares it and binds itself again.
unsigned nativeLanGeneration();

// Whether the LAN side may use this interface -- never the mobile data one.
bool nativeIsLanInterface(const char *name);
int  nativeAndroidRssi();   // dBm, -999 unknown

#endif
