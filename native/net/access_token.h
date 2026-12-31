// A shared secret for a server that must not answer just anybody on this machine.
//
// On a phone every other app reaches 127.0.0.1, and so does any web page open in
// a browser there -- and /cmd keys a transmitter. The Android app therefore
// starts wifilt with a random WIFILT_ACCESS_TOKEN and gives its own WebView the
// same value as a cookie; cookies do not distinguish ports, so the WebSockets on
// the other two listeners carry it too. An environment variable because it
// survives the re-exec of ESP.restart() and only this user can read it.
//
// Without the variable (PC, Raspberry Pi) nothing is checked.
#pragma once

#include <stdlib.h>
#include <string.h>

#include <string>

inline const std::string &nativeAccessToken() {
  static const std::string token = [] {
    const char *v = getenv("WIFILT_ACCESS_TOKEN");
    return std::string(v ? v : "");
  }();
  return token;
}

// request: the raw request line and headers.
inline bool nativeRequestAllowed(const char *request, size_t length) {
  const std::string &token = nativeAccessToken();
  if (token.empty()) return true;
  static const char kCookie[] = "cookie:";
  const char *end = request + length;
  for (const char *line = request; line < end;) {
    const char *eol = (const char *)memchr(line, '\n', (size_t)(end - line));
    if (!eol) eol = end;
    if ((size_t)(eol - line) > sizeof(kCookie) - 1 &&
        strncasecmp(line, kCookie, sizeof(kCookie) - 1) == 0) {
      const std::string cookies(line + sizeof(kCookie) - 1, eol);
      for (size_t at = 0; at < cookies.size();) {
        size_t stop = cookies.find(';', at);
        if (stop == std::string::npos) stop = cookies.size();
        std::string one = cookies.substr(at, stop - at);
        at = stop + 1;
        one.erase(0, one.find_first_not_of(" \t"));
        one.erase(one.find_last_not_of(" \t\r") + 1);
        if (one.compare(0, 13, "wifilt_token=") != 0 || one.size() != 13 + token.size()) continue;
        unsigned char differs = 0;      // the same time whichever byte is wrong
        for (size_t i = 0; i < token.size(); i++) differs |= (unsigned char)(one[13 + i] ^ token[i]);
        if (!differs) return true;
      }
    }
    line = eol + 1;
  }
  return false;
}
