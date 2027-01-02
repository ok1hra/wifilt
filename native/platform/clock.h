// The clock of WIFILT (CAP_TIME_SIGNAL, native builds): page TIME measures UTC
// from a long-wave station and hands it over here.
//
// It goes into the computer's own clock where the system lets us: Linux needs
// cap_sys_time (the installers grant it beside cap_net_bind_service), Windows
// asks its user (UAC). Android never lets an app. Then, and always until the
// system answered, it is WIFILT's own clock: UTC against a monotonic clock, for
// as long as the server runs (a restart from SETUP included).
//
// The modes count their slots in the browser, and that may be another device
// with a third clock: every page gets a Date that follows this one
// (nativeClockPageJs, sent with /ports.js).
#pragma once

#include <string>

// GET /clock: {"mono","utc","os","active","source","station","ageS","ntp","canSet","job","why"}
//   mono, utc, os  ms: the monotonic clock, WIFILT's time, the computer's
//   source         "os" (the computer's clock was set) | "app" (our own) | ""
//   ntp            true | false | null: the system itself keeps it synchronized
//   canSet         "yes" | "ask" (Windows will ask) | "no"
//   job            "" | "asking": the Windows question is on the screen
//   why            why the computer's clock was not set, "" = nothing to say
// local: the request came from this computer.
std::string nativeClockJson(bool local);

// POST /clock: at `mono` (as GET gave it) it was `utc`. toOs: the computer's
// clock too. Returns the HTTP status; json = the new state or {"error"}.
int nativeClockSet(double mono, double utc, const std::string &station, bool toOs, bool local, std::string *json);
// Back to everyone's own clock. What was written into the system stays there.
void nativeClockOff();

// The script after WIFILT_PORTS in /ports.js.
std::string nativeClockPageJs();

// wifilt.exe --set-clock MS: what the Windows question runs, elevated. The exit code.
int nativeClockElevated(const char *offsetMs);
