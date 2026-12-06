// VOACAP for the DX cluster (CAP_VOACAP, native Linux): the day of one DXCC
// as the icon after a spot's call opens it in dxc.html -- 24 UTC hours x the
// bands 160-10 m, each cell the reliability of a signal from there to this
// station (data/voacap.js draws it as a wheel in a floating palette).
//
// The model is VOACAP (NTIA/ITS) run by the system's voacapl -- Debian's and
// Raspberry Pi OS's package `voacapl` (+ `voacapl-data`), never built in: no
// Fortran in this build and nothing of it on the ESP32, whose LittleFS and CPU
// it would not fit. The same decisions as IonoSpotter's docs/VOACAP.md, with
// one difference: wifilt has no map layer, so instead of every DXCC once a day
// one path is run when it is asked for (~25 ms on a PC) and kept in memory.
//
// Nothing here blocks the loop: a handler only reads the cache; a miss queues
// the path for the worker thread and answers 202, and the page asks again.
// NOAA SWPC's predicted sunspot number is fetched in a thread of its own with
// the system's curl (or wget), never with anything of this station in it; a
// table built in covers a machine that never reaches the internet.
#pragma once

#include <string>

// {"on":bool,"why":"...","locator","month":"YYYY-MM","ssn","ssnFrom",
//  "powerW","sizeDb","noiseDbw","bands":[...],"modes":{...}}
// locator is the station's grid (SETUP -> Identity); "on" needs voacapl, its
// data, a locator and a sunspot number. The first call starts the threads.
std::string nativeVoacapStatusJson(const std::string &locator);

// One path's day, for the query of GET /voacap/day:
//   lat, lon  the DXCC's point (dxcc.js), degrees, east and north positive
//   path      "sp" | "lp"     size  "s" | "m" | "b"     mode  "cw" | "ssb" | "ft8"
// Returns the HTTP status: 200 with the day's JSON, 202 {"pending":true} while
// the worker runs it, 400 for a bad query, 503 when VOACAP is not available.
int nativeVoacapDay(const std::string &locator, const std::string &lat,
                    const std::string &lon, const std::string &path,
                    const std::string &size, const std::string &mode,
                    std::string *json);
