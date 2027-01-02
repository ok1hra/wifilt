// See clock.h.
#include "clock.h"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <thread>

#ifdef _WIN32
#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>
#else
#include <cerrno>
#include <ctime>
#include <unistd.h>
#endif
#if defined(__linux__) && !defined(__ANDROID__)
#include <sys/timex.h>
#endif

namespace {

struct State {
  bool active = false;
  bool inOs = false;          // the computer's clock has it
  double off = 0;             // utc - mono, ms
  double setAt = 0;           // mono
  std::string station, why;
  bool asking = false;
  unsigned serial = 0;        // which setting an answer belongs to
};
std::mutex mx;
State st;

double monoMs() {
#if defined(__linux__)
  // goes on while the computer sleeps, unlike CLOCK_MONOTONIC
  timespec t;
  clock_gettime(CLOCK_BOOTTIME, &t);
  return 1e3 * (double)t.tv_sec + 1e-6 * (double)t.tv_nsec;
#else
  return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count();
#endif
}

double osMs() {
#ifdef _WIN32
  FILETIME f;
  GetSystemTimePreciseAsFileTime(&f);
  return 1e-4 * (double)((((long long)f.dwHighDateTime << 32) | f.dwLowDateTime) - 116444736000000000LL);
#else
  timespec t;
  clock_gettime(CLOCK_REALTIME, &t);
  return 1e3 * (double)t.tv_sec + 1e-6 * (double)t.tv_nsec;
#endif
}

const double UTC_MIN = 1767225600e3, UTC_MAX = 4102444800e3;    // 2026 ... 2100

// The outcome of an attempt: "" = done, else why not.
#if defined(_WIN32)
std::string setOs(double utc) {
  HANDLE token;
  if (OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &token)) {
    TOKEN_PRIVILEGES p = {};
    p.PrivilegeCount = 1;
    p.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
    if (LookupPrivilegeValueA(nullptr, "SeSystemtimePrivilege", &p.Privileges[0].Luid))
      AdjustTokenPrivileges(token, FALSE, &p, 0, nullptr, nullptr);
    CloseHandle(token);
  }
  const long long ticks = (long long)(utc * 1e4) + 116444736000000000LL;
  FILETIME f;
  f.dwHighDateTime = (DWORD)(ticks >> 32);
  f.dwLowDateTime = (DWORD)ticks;
  SYSTEMTIME s;
  if (FileTimeToSystemTime(&f, &s) && SetSystemTime(&s)) return "";
  return "Windows lets only an administrator set the clock";
}
#elif defined(__ANDROID__)
// Not even tried: the system kills an app that calls clock_settime().
std::string setOs(double) { return "Android does not let an app set the clock"; }
#elif defined(__linux__)
std::string setOs(double utc) {
  timespec t;
  t.tv_sec = (time_t)std::floor(utc / 1e3);
  t.tv_nsec = (long)((utc - 1e3 * (double)t.tv_sec) * 1e6);
  if (clock_settime(CLOCK_REALTIME, &t) == 0) return "";
  if (errno != EPERM) return std::string("the system refused: ") + strerror(errno);
  return "WIFILT has no permission to set the clock";
}
#else
std::string setOs(double) { return "not supported on this system"; }
#endif

const char *canSet(bool local) {
#if defined(_WIN32)
  // the question appears on the server's own screen: only for who sits there
  return local ? "ask" : "no";
#elif defined(__ANDROID__)
  (void)local;
  return "no";
#elif defined(__linux__)
  (void)local;
  if (geteuid() == 0) return "yes";
  unsigned long long caps = 0;
  if (FILE *f = fopen("/proc/self/status", "r")) {
    char line[256];
    while (fgets(line, sizeof line, f)) if (sscanf(line, "CapEff: %llx", &caps) == 1) break;
    fclose(f);
  }
  return caps >> 25 & 1 ? "yes" : "no";       // CAP_SYS_TIME
#else
  (void)local;
  return "no";
#endif
}

// 1, 0, -1 = not known
int ntp() {
#if defined(__linux__) && !defined(__ANDROID__)
  struct timex t = {};
  const int r = adjtimex(&t);
  return r < 0 ? -1 : r != TIME_ERROR && !(t.status & STA_UNSYNC);
#else
  return -1;
#endif
}

// A restart from SETUP runs the program again with our environment.
void remember() {
  char v[160] = "";
  if (st.active) snprintf(v, sizeof v, "%d %.3f %.3f %.40s", st.inOs, st.off, st.setAt, st.station.c_str());
#ifdef _WIN32
  _putenv_s("WIFILT_CLOCK", v);
#else
  setenv("WIFILT_CLOCK", v, 1);
#endif
}
void recall() {
  static bool done = false;
  if (done) return;
  done = true;
  const char *v = getenv("WIFILT_CLOCK");
  int inOs, at = 0;
  double off, setAt;
  if (!v || sscanf(v, "%d %lf %lf %n", &inOs, &off, &setAt, &at) != 3) return;
  const double now = monoMs();
  if (setAt > now || now + off < UTC_MIN || now + off > UTC_MAX) return;     // another boot's
  st.active = true;
  st.inOs = inOs != 0;
  st.off = off;
  st.setAt = setAt;
  st.station = at ? v + at : "";
}

double utcNow() { return st.active && !st.inOs ? monoMs() + st.off : osMs(); }

std::string json(bool local) {
  char b[640];
  const int n = ntp();
  snprintf(b, sizeof b,
           "{\"mono\":%.3f,\"utc\":%.3f,\"os\":%.3f,\"active\":%s,\"source\":\"%s\",\"station\":\"%s\",\"ageS\":%.0f,"
           "\"ntp\":%s,\"canSet\":\"%s\",\"job\":\"%s\",\"why\":\"%s\"}",
           monoMs(), utcNow(), osMs(), st.active ? "true" : "false", !st.active ? "" : st.inOs ? "os" : "app",
           st.station.c_str(), st.active ? (monoMs() - st.setAt) / 1e3 : 0, n < 0 ? "null" : n ? "true" : "false",
           canSet(local), st.asking ? "asking" : "", st.why.c_str());
  return b;
}

#ifdef _WIN32
// The question of Windows blocks until it is answered: a thread of its own.
void askWindows(unsigned serial, double offsetMs) {
  wchar_t exe[MAX_PATH], args[64];
  GetModuleFileNameW(nullptr, exe, MAX_PATH);
  swprintf(args, 64, L"--set-clock %.3f", offsetMs);
  SHELLEXECUTEINFOW e = {};
  e.cbSize = sizeof e;
  e.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC;
  e.lpVerb = L"runas";
  e.lpFile = exe;
  e.lpParameters = args;
  e.nShow = SW_HIDE;
  DWORD code = 1;
  const bool ran = ShellExecuteExW(&e);
  if (ran && e.hProcess) {
    WaitForSingleObject(e.hProcess, 30000);
    GetExitCodeProcess(e.hProcess, &code);
    CloseHandle(e.hProcess);
  }
  std::lock_guard<std::mutex> lock(mx);
  if (serial != st.serial) return;
  st.asking = false;
  if (ran && code == 0) { st.inOs = true; st.why = ""; }
  else st.why = ran ? "Windows did not set the clock" : "the permission was not given";
  remember();
}
#endif

}  // namespace

std::string nativeClockJson(bool local) {
  std::lock_guard<std::mutex> lock(mx);
  recall();
  return json(local);
}

int nativeClockSet(double mono, double utc, const std::string &station, bool toOs, bool local, std::string *out) {
  std::lock_guard<std::mutex> lock(mx);
  recall();
  const double now = monoMs();
  // measured just now, and a year a radio station can have said
  if (!std::isfinite(mono) || !std::isfinite(utc) || utc < UTC_MIN || utc > UTC_MAX || std::fabs(now - mono) > 600e3) {
    *out = "{\"error\":\"bad_time\"}";
    return 400;
  }
  st.serial++;
  st.active = true;
  st.inOs = st.asking = false;
  st.off = utc - mono;
  st.setAt = now;
  st.why = "";
  st.station.clear();
  for (char c : station) if (st.station.size() < 16 && (isalnum((unsigned char)c) || c == ' ')) st.station += c;
  if (toOs) {
    st.why = setOs(monoMs() + st.off);
    st.inOs = st.why.empty();
#ifdef _WIN32
    if (!st.inOs && local) {
      st.asking = true;
      st.why = "";
      std::thread(askWindows, st.serial, monoMs() + st.off - osMs()).detach();
    }
#endif
  }
  remember();
  *out = json(local);
  return 200;
}

void nativeClockOff() {
  std::lock_guard<std::mutex> lock(mx);
  recall();
  const unsigned serial = st.serial + 1;
  st = State();
  st.serial = serial;
  remember();
}

int nativeClockElevated(const char *offsetMs) {
  char *end = nullptr;
  const double off = strtod(offsetMs, &end);
  const double utc = osMs() + off;
  if (end == offsetMs || !std::isfinite(off) || utc < UTC_MIN || utc > UTC_MAX) return 2;
  return setOs(utc).empty() ? 0 : 1;
}

// A Date that follows WIFILT's clock, in place before any script of the page.
// Off, it is the browser's own. perf -> UTC is asked for again each minute, when
// the page comes back to sight, and when the browser's clocks part (sleep).
static const char PAGE_JS[] = R"JS(
(function(){
  if(window.WifiltClock)return;
  var R=Date,own=function(){return R.now()},P=performance,on=false,delta=0,apart=0,info=FIRST,listeners=[],bc=null;
  function now(){return on?Math.floor(delta+P.now()):own()}
  function D(){
    if(!new.target)return new R(now()).toString();
    return arguments.length?Reflect.construct(R,arguments,new.target):Reflect.construct(R,[now()],new.target);
  }
  Object.setPrototypeOf(D,R);D.prototype=R.prototype;D.now=now;
  Object.defineProperty(D,"name",{value:"Date"});Object.defineProperty(D,"length",{value:7});
  R.prototype.constructor=D;window.Date=D;
  function take(s,at){
    info=s;
    if(!s.active)on=false;
    else{var d=s.utc-at;if(!on||Math.abs(d-delta)>2)delta=d;on=true}
    apart=own()-P.now();
    listeners.forEach(function(f){try{f(s)}catch(e){}});
  }
  function ask(){var t=P.now();return fetch("/clock",{cache:"no-store"}).then(function(r){if(!r.ok)throw new Error(r.status);return r.json()}).then(function(s){var e=P.now();return{s:s,at:(t+e)/2,rtt:e-t}})}
  // the quickest of a few answers is the one least in doubt
  function sync(n){
    var best=null;n=n||4;
    return (function more(){return ask().then(function(a){if(!best||a.rtt<best.rtt)best=a;return --n>0?more():(take(best.s,best.at),best)})})();
  }
  try{bc=new BroadcastChannel("wifilt-clock");bc.onmessage=function(){quiet()}}catch(e){}
  function quiet(n){sync(n).catch(function(){})}
  window.WifiltClock={sync:sync,now:now,own:own,get info(){return info},get on(){return on},
    changed:function(){if(bc)bc.postMessage(1)},watch:function(f){listeners.push(f)}};
  if(info.active)take(info,P.now());
  if(info.active)addEventListener("load",function(){quiet()});
  setInterval(function(){if(!document.hidden)quiet(on?4:1)},60000);
  setInterval(function(){if(on&&Math.abs(own()-P.now()-apart)>100)quiet()},5000);
  document.addEventListener("visibilitychange",function(){if(!document.hidden)quiet(on?4:1)});
})();
)JS";

std::string nativeClockPageJs() {
  std::string js = PAGE_JS;
  js.replace(js.find("FIRST"), 5, nativeClockJson(false));
  return js;
}
