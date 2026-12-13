#pragma once
// UDP socket for the ICOM LAN control and CI-V channels, without heap churn.
//
// The ESP32 core's WiFiUDP::parsePacket() calls malloc(1460) on EVERY call --
// also when nothing is waiting -- and `new cbuf(len)` for each datagram. The
// LAN client polls two channels every loop pass, so that was thousands of
// 1.5 kB allocations a second, a steady source of heap fragmentation. Worse,
// once the largest free block fell under 1460 B the malloc failed and
// parsePacket() returned 0 with the datagram still queued: radio packets
// stopped being read, sat in the socket mailbox holding WiFi receive buffers,
// and the heap spiralled down until the station went deaf (field log
// 2026-12-12: 244 B largest block at a JS8 session start, link dead with
// 2 kB free).
//
// Same subset of the WiFiUDP interface the LAN client uses, on a plain lwIP
// socket with one receive and one transmit buffer allocated at the first
// begin() and kept for the life of the object. Native builds keep WiFiUDP
// (the host OS has no such problem).

#if defined(ARDUINO) && !defined(WIFILT_NATIVE)
#include <WiFi.h>
#include <lwip/sockets.h>
#include <fcntl.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>

class LanUdpSock {
public:
  // Control/CI-V datagrams from the radio stay well under 1 kB (login and
  // capability replies are the largest, ~0xA8); ours under 0x100.
  static const size_t RX_CAP = 1024;
  static const size_t TX_CAP = 512;

  LanUdpSock() = default;
  LanUdpSock(const LanUdpSock&) = delete;
  LanUdpSock& operator=(const LanUdpSock&) = delete;
  ~LanUdpSock() { stop(); free(rx_); free(tx_); }

  uint8_t begin(uint16_t port) {
    stop();
    if (!rx_) rx_ = (uint8_t*)malloc(RX_CAP);
    if (!tx_) tx_ = (uint8_t*)malloc(TX_CAP);
    if (!rx_ || !tx_) return 0;
    fd_ = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (fd_ < 0) return 0;
    int yes = 1;
    setsockopt(fd_, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));
    sockaddr_in local = {};
    local.sin_family = AF_INET;
    local.sin_port = htons(port);
    local.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(fd_, (sockaddr*)&local, sizeof(local)) < 0) { close(fd_); fd_ = -1; return 0; }
    int flags = fcntl(fd_, F_GETFL, 0);
    if (flags >= 0) fcntl(fd_, F_SETFL, flags | O_NONBLOCK);
    return 1;
  }

  void stop() {
    if (fd_ >= 0) { close(fd_); fd_ = -1; }
    rxLen_ = rxPos_ = 0;
    txLen_ = 0;
  }

  int beginPacket(IPAddress ip, uint16_t port) {
    txLen_ = 0;
    dstIp_ = ip; dstPort_ = port;
    return (fd_ >= 0 && tx_ && port) ? 1 : 0;
  }
  size_t write(const uint8_t* data, size_t len) {
    if (!tx_) return 0;
    size_t room = TX_CAP - txLen_;
    if (len > room) len = room;
    memcpy(tx_ + txLen_, data, len);
    txLen_ += len;
    return len;
  }
  size_t write(uint8_t c) { return write(&c, 1); }
  // 1 = handed to the stack, 0 = not sent (no socket, or the stack refused it,
  // e.g. ENOMEM while the WiFi transmit queue is full).
  int endPacket() {
    size_t len = txLen_;
    txLen_ = 0;
    if (fd_ < 0 || !tx_ || !dstPort_) return 0;
    sockaddr_in to = {};
    to.sin_family = AF_INET;
    to.sin_port = htons(dstPort_);
    to.sin_addr.s_addr = (uint32_t)dstIp_;
    return sendto(fd_, tx_, len, 0, (sockaddr*)&to, sizeof(to)) >= 0 ? 1 : 0;
  }

  int parsePacket() {
    rxLen_ = rxPos_ = 0;
    if (fd_ < 0 || !rx_) return 0;
    sockaddr_in from = {};
    socklen_t fromLen = sizeof(from);
    int n = recvfrom(fd_, rx_, RX_CAP, MSG_DONTWAIT, (sockaddr*)&from, &fromLen);
    if (n <= 0) return 0;
    rxLen_ = (size_t)n;
    remoteIp_ = IPAddress(from.sin_addr.s_addr);
    remotePort_ = ntohs(from.sin_port);
    return n;
  }
  int read(uint8_t* dst, size_t len) {
    size_t avail = rxLen_ - rxPos_;
    if (len > avail) len = avail;
    memcpy(dst, rx_ + rxPos_, len);
    rxPos_ += len;
    return (int)len;
  }
  IPAddress remoteIP() const { return remoteIp_; }
  uint16_t remotePort() const { return remotePort_; }

private:
  int fd_ = -1;
  uint8_t* rx_ = nullptr;
  uint8_t* tx_ = nullptr;
  size_t rxLen_ = 0, rxPos_ = 0, txLen_ = 0;
  IPAddress dstIp_, remoteIp_;
  uint16_t dstPort_ = 0, remotePort_ = 0;
};
typedef LanUdpSock IcomUdp;
#else
#include <WiFiUdp.h>
typedef WiFiUDP IcomUdp;
#endif
