// VOACAP for the DX cluster -- see voacap.h. The card, the output's columns and
// the long-path quirk are IonoSpotter's (src/headless/voacap.c, the same author,
// GPL-3.0-or-later; its docs/VOACAP.md has the reasons).
#include "voacap.h"

#if defined(__linux__) && !defined(__ANDROID__)

#include "paths.h"

#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#include <condition_variable>
#include <deque>
#include <fstream>
#include <map>
#include <mutex>
#include <sstream>
#include <thread>
#include <vector>

extern char **environ;

namespace {

const int NB = 10;
const char *const BAND[NB] = { "160m", "80m", "60m", "40m", "30m", "20m", "17m", "15m", "12m", "10m" };
// each band's CW part. VOACAP's own range is 2-30 MHz: voacapl computes 1.83
// MHz, but its noise as at 2 MHz (pwrdb.for) -- the palette says so.
const double MHZ[NB] = { 1.83, 3.53, 5.36, 7.03, 10.12, 14.03, 18.08, 21.03, 24.90, 28.03 };

// The station heard: 100 W between isotropic antennas, a small one 10 dB under
// and a big one 10 dB over. Our noise residential (-145 dBW at 3 MHz).
const double POWER_W = 100.0, SIZE_DB = 10.0, NOISE_DBW = 145.0, MIN_ANGLE = 3.0;
// The SNR each mode needs, dB in 1 Hz: CW 24 (~ -3 dB in 500 Hz), SSB 44 (VOACAP's
// usual figure for a readable SSB voice), FT8 13 (its -21 dB in 2500 Hz).
const char *const MODE[3] = { "cw", "ssb", "ft8" };
const double REQ_SNR[3] = { 24.0, 44.0, 13.0 };
const double NEAR_KM = 100.0;      // a DXCC point nearer than this: no path

const char *const ITSHFBC = "/usr/share/voacapl/itshfbc";
const char *const NOAA_URL = "https://services.swpc.noaa.gov/json/solar-cycle/predicted-solar-cycle.json";
const char *const INSTALL_HINT = "voacapl is not installed -- sudo apt install voacapl voacapl-data";
// A Pi from pi-setup: apt on a locked root would be gone at the next reboot,
// and both of these install it for good (the web update since REV 20261208).
const char *const INSTALL_HINT_PI = "voacapl is not installed -- the next web update of WIFILT installs it, or now: sudo wifilt-pi-setup";
const char *const PI_SETUP_MARK = "/usr/local/sbin/wifilt-pi-setup";

// NOAA SWPC's predicted smoothed sunspot number (public domain) as the release
// had it, a month a value from BUILTIN_Y-BUILTIN_M: what a machine that never
// reaches the internet uses. Renew before a release from
// predicted-solar-cycle.json (time-tag, predicted_ssn).
const int BUILTIN_Y = 2026, BUILTIN_M = 6;
const float BUILTIN_SSN[] = {
  84.5f, 82, 80, 80.7f, 80.4f, 80.6f, 80.9f, 81.4f, 81.8f, 81.6f, 80.7f, 79.1f,     // 2026-06 ..
  76.8f, 74.2f, 71.3f, 68.4f, 65.6f, 62.9f, 60.3f, 57.8f, 55.3f, 53.1f, 50.8f, 48.6f,
  46.4f, 44.3f, 42.3f, 40.2f, 38.4f, 36.5f, 34.7f, 32.9f, 31.2f, 29.7f, 28.1f, 26.6f,
  25.2f, 23.8f, 22.5f, 21.2f, 20, 18.8f, 17.7f, 16.6f, 15.6f, 14.7f, 13.8f, 12.9f,
  12.1f, 11.3f, 10.6f, 9.9f, 9.2f, 8.6f, 8,                                         // .. 2030-12
};

// ---- the parts ----------------------------------------------------------------

const char *envOr(const char *name, const char *fallback) {
  const char *v = getenv(name);
  return v ? v : fallback;
}

std::string findInPath(const char *name) {
  const char *path = getenv("PATH");
  std::string p = path && *path ? path : "/usr/local/bin:/usr/bin:/bin";
  size_t a = 0;
  while (a <= p.size()) {
    size_t b = p.find(':', a);
    if (b == std::string::npos) b = p.size();
    std::string dir = p.substr(a, b - a);
    if (!dir.empty()) {
      std::string f = dir + "/" + name;
      if (access(f.c_str(), X_OK) == 0) return f;
    }
    a = b + 1;
  }
  return "";
}

bool isDir(const std::string &p) {
  struct stat st;
  return stat(p.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

bool locatorLatLon(const std::string &loc, double *lat, double *lon) {
  const size_t n = loc.size();
  if (n != 4 && n != 6) return false;
  const char a = (char)toupper((unsigned char)loc[0]), b = (char)toupper((unsigned char)loc[1]);
  if (a < 'A' || a > 'R' || b < 'A' || b > 'R' || !isdigit((unsigned char)loc[2]) || !isdigit((unsigned char)loc[3]))
    return false;
  double lo = (a - 'A') * 20.0 - 180.0 + (loc[2] - '0') * 2.0;
  double la = (b - 'A') * 10.0 - 90.0 + (loc[3] - '0');
  if (n == 6) {
    const char c = (char)toupper((unsigned char)loc[4]), d = (char)toupper((unsigned char)loc[5]);
    if (c < 'A' || c > 'X' || d < 'A' || d > 'X') return false;
    lo += ((c - 'A') + 0.5) / 12.0;
    la += ((d - 'A') + 0.5) / 24.0;
  } else {
    lo += 1.0;
    la += 0.5;
  }
  *lat = la;
  *lon = lo;
  return true;
}

double kmBetween(double la1, double lo1, double la2, double lo2) {
  const double r = M_PI / 180.0;
  double c = sin(la1 * r) * sin(la2 * r) + cos(la1 * r) * cos(la2 * r) * cos((lo2 - lo1) * r);
  c = c < -1 ? -1 : c > 1 ? 1 : c;
  return 6371.0 * acos(c);
}

double clampd(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }

void utcMonth(int *y, int *m) {
  time_t now = time(nullptr);
  struct tm t;
  gmtime_r(&now, &t);
  *y = t.tm_year + 1900;
  *m = t.tm_mon + 1;
}

// A program run to its end (or killed after timeout_s), its output thrown away.
// posix_spawn, not fork: the process has threads. Returns the exit status, -1
// when it could not start or did not finish.
int runProgram(const std::vector<std::string> &args, int timeout_s) {
  std::vector<char *> argv;
  for (const std::string &a : args) argv.push_back(const_cast<char *>(a.c_str()));
  argv.push_back(nullptr);
  posix_spawn_file_actions_t fa;
  posix_spawn_file_actions_init(&fa);
  posix_spawn_file_actions_addopen(&fa, 0, "/dev/null", O_RDONLY, 0);
  posix_spawn_file_actions_addopen(&fa, 1, "/dev/null", O_WRONLY, 0);
  posix_spawn_file_actions_addopen(&fa, 2, "/dev/null", O_WRONLY, 0);
  pid_t pid = 0;
  const int rc = posix_spawn(&pid, argv[0], &fa, nullptr, argv.data(), environ);
  posix_spawn_file_actions_destroy(&fa);
  if (rc != 0) return -1;
  const int steps = timeout_s * 100;
  for (int i = 0; i < steps; i++) {
    int st = 0;
    const pid_t w = waitpid(pid, &st, WNOHANG);
    if (w == pid) return WIFEXITED(st) ? WEXITSTATUS(st) : -1;
    if (w < 0 && errno != EINTR) return -1;
    usleep(10000);
  }
  kill(pid, SIGKILL);
  waitpid(pid, nullptr, 0);
  return -1;
}

std::string readFile(const std::string &path, size_t limit) {
  std::ifstream in(path, std::ios::binary);
  if (!in) return "";
  std::string out;
  out.resize(limit);
  in.read(&out[0], (std::streamsize)limit);
  out.resize((size_t)in.gcount());
  return out;
}

// predicted_ssn of "YYYY-MM" in NOAA's list, -1 when it is not there
double ssnFromJson(const std::string &json, int y, int m) {
  char tag[16];
  snprintf(tag, sizeof(tag), "\"%04d-%02d\"", y, m);
  const size_t at = json.find(tag);
  if (at == std::string::npos) return -1;
  const size_t k = json.find("\"predicted_ssn\"", at);
  if (k == std::string::npos) return -1;
  const size_t next = json.find("\"time-tag\"", at + strlen(tag));
  if (next != std::string::npos && next < k) return -1;     // the month has none
  size_t c = json.find(':', k);
  if (c == std::string::npos) return -1;
  const char *s = json.c_str() + c + 1;
  char *end = nullptr;
  const double v = strtod(s, &end);
  return end != s && v >= 0 && v <= 400 ? v : -1;
}

double builtinSsn(int y, int m) {
  const int i = (y - BUILTIN_Y) * 12 + (m - BUILTIN_M);
  const int n = (int)(sizeof(BUILTIN_SSN) / sizeof(BUILTIN_SSN[0]));
  return i >= 0 && i < n ? BUILTIN_SSN[i] : -1;
}

// VOACAP's cards are fixed columns (voacapx.dat as VOACAP for Windows writes it)
std::string card(double txLat, double txLon, double rxLat, double rxLon,
                 int y, int m, double ssn, bool lp, int size, int mode) {
  const double kw = POWER_W / 1000.0 * pow(10.0, (size - 1) * SIZE_DB / 10.0);
  char b[160];
  std::string o;
  o += "LINEMAX      55       number of lines-per-page\n";
  o += "COEFFS    CCIR\n";
  o += "TIME          1   24    1    1\n";
  snprintf(b, sizeof(b), "MONTH     %5d%5.2f\n", y, (double)m); o += b;
  snprintf(b, sizeof(b), "SUNSPOT   %5.1f\n", clampd(ssn, 0, 300)); o += b;
  snprintf(b, sizeof(b), "LABEL     %-20.20s%-20.20s\n", "DX", "WIFILT"); o += b;
  // the path: S 0 short, L 1 long (voacapw's own card: a1, 1x, i5 = ipath-1).
  // An L with 0 is read as the short path; METHOD 21 is not the long path either.
  snprintf(b, sizeof(b), "CIRCUIT   %5.2f%c%9.2f%c%9.2f%c%9.2f%c  %c%6d\n",
           fabs(txLat), txLat < 0 ? 'S' : 'N', fabs(txLon), txLon < 0 ? 'W' : 'E',
           fabs(rxLat), rxLat < 0 ? 'S' : 'N', fabs(rxLon), rxLon < 0 ? 'W' : 'E',
           lp ? 'L' : 'S', lp ? 1 : 0);
  o += b;
  snprintf(b, sizeof(b), "SYSTEM    %4.0f.%4.0f.%5.2f%4.0f.%5.1f%5.2f%5.2f\n",
           1.0, NOISE_DBW, MIN_ANGLE, 90.0, REQ_SNR[mode], 3.0, 0.1);
  o += b;
  o += "FPROB      1.00 1.00 1.00 0.00\n";
  snprintf(b, sizeof(b), "ANTENNA       1    1    2   30     0.000[default/isotrope     ]  0.0%10.4f\n", kw);
  o += b;
  o += "ANTENNA       2    2    2   30     0.000[default/isotrope     ]  0.0    0.0000\n";
  o += "FREQUENCY ";
  for (int i = 0; i < NB; i++) { snprintf(b, sizeof(b), "%5.2f", MHZ[i]); o += b; }
  o += " 0.00\n";
  o += "METHOD       30    0\nEXECUTE\nQUIT\n";
  return o;
}

struct Day {
  unsigned char rel[NB][24];     // 0-100 %, 255 = not computed
  signed char snr[NB][24];
  unsigned short muf10[24];      // the hour's MUF, 0.1 MHz
};

// a row's field i: 5 columns from column 6 (0 = the hour's MUF, 1-10 the bands)
bool field(const std::string &line, int i, double *v) {
  const size_t a = 6 + 5 * (size_t)i;
  if (line.size() < a + 5) return false;
  std::string f = line.substr(a, 5);
  size_t s = f.find_first_not_of(' '), e = f.find_last_not_of(' ');
  if (s == std::string::npos) return false;
  f = f.substr(s, e - s + 1);
  if (f == "-") return false;
  char *end = nullptr;
  *v = strtod(f.c_str(), &end);
  return end && *end == 0;
}

// Method 30 writes a page an hour: the FREQ row carries the hour (1-24, 24 =
// 0 UTC) in columns 0-5 and the MUF in field 0; the label from column 66.
bool parseOut(const std::string &out, Day *d) {
  memset(d->rel, 255, sizeof(d->rel));
  memset(d->snr, 0, sizeof(d->snr));
  memset(d->muf10, 0, sizeof(d->muf10));
  int hour = -1, hours = 0;
  std::istringstream in(out);
  std::string line;
  while (std::getline(in, line)) {
    while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) line.pop_back();
    if (line.size() < 67) continue;
    std::string label = line.substr(66);
    label.erase(0, label.find_first_not_of(' '));
    if (label == "FREQ") {
      const double h = strtod(line.substr(0, 6).c_str(), nullptr);
      hour = h >= 1 && h <= 24 ? (int)lround(h) % 24 : -1;
      if (hour >= 0) {
        double m = 0;
        d->muf10[hour] = field(line, 0, &m) ? (unsigned short)clampd(lround(m * 10), 0, 65535) : 0;
        hours++;
      }
    } else if (hour >= 0 && (label == "REL" || label == "SNR")) {
      for (int b = 0; b < NB; b++) {
        double v = 0;
        if (!field(line, b + 1, &v)) continue;
        if (label[0] == 'R') d->rel[b][hour] = (unsigned char)clampd(lround(v * 100), 0, 100);
        else d->snr[b][hour] = (signed char)clampd(lround(v), -128, 127);
      }
    }
  }
  return hours > 0;
}

// ---- the state ----------------------------------------------------------------

struct Req {
  std::string key, epoch;
  double txLat, txLon, rxLat, rxLon, ssn;
  int y, m, size, mode;
  bool lp;
};

// What the worker and the fetch thread touch lives on the heap and is never
// destroyed: they are detached and still waiting when the process exits, and
// glibc's pthread_cond_destroy() blocks while a thread waits on the condition
// -- a global condition_variable kept wifilt from ever exiting on SIGTERM.
std::mutex &mu = *new std::mutex;
std::condition_variable &cv = *new std::condition_variable;
bool started = false;
std::string &exe = *new std::string, &itshfbc = *new std::string, &runDir = *new std::string;
std::deque<Req> &queue = *new std::deque<Req>;
std::map<std::string, std::string> &results = *new std::map<std::string, std::string>;  // key -> the day's JSON
std::string &resultsEpoch = *new std::string;    // locator|month|ssn the results are of
// the sunspot number: NOAA's list as last fetched (kept in the config dir)
std::string &ssnJson = *new std::string;
time_t ssnJsonTime = 0, ssnLastTry = 0;
bool fetching = false;

std::string keptPath() { return nativeJoinPath(nativeConfigDir(), "/voacap-ssn.json"); }

// NOAA's list again: in a thread of its own, once a month (the kept file lacks
// the month or is over 20 days old), an hour after a failure. The request
// carries nothing of the station -- not even wifilt's version.
void fetchSsn() {
  const std::string url = envOr("WIFILT_VOACAP_SSN_URL", NOAA_URL);
  std::string tmp = keptPath() + ".part";
  bool ok = false;
  if (!url.empty() && url != "off") {
    std::string curl = findInPath("curl");
    std::string wget = curl.empty() ? findInPath("wget") : "";
    if (!curl.empty())
      ok = runProgram({ curl, "-fsSL", "--max-time", "30", "-A", "wifilt", "-o", tmp, url }, 40) == 0;
    else if (!wget.empty())
      ok = runProgram({ wget, "-q", "-T", "30", "-U", "wifilt", "-O", tmp, url }, 40) == 0;
  }
  std::string j = ok ? readFile(tmp, 256 * 1024) : "";
  int y, m;
  utcMonth(&y, &m);
  if (ok && ssnFromJson(j, y, m) >= 0 && rename(tmp.c_str(), keptPath().c_str()) == 0) {
    std::lock_guard<std::mutex> g(mu);
    ssnJson = j;
    ssnJsonTime = time(nullptr);
  } else {
    unlink(tmp.c_str());
  }
  std::lock_guard<std::mutex> g(mu);
  fetching = false;
}

// the month's SSN and where it is from; starts a fetch when one is due (mu held)
double currentSsn(int y, int m, const char **from) {
  const time_t now = time(nullptr);
  const double kept = ssnFromJson(ssnJson, y, m);
  if (!fetching && (kept < 0 || now - ssnJsonTime > 20 * 86400) && now - ssnLastTry > 3600) {
    fetching = true;
    ssnLastTry = now;
    std::thread(fetchSsn).detach();
  }
  if (kept >= 0) { *from = "noaa"; return kept; }
  const double b = builtinSsn(y, m);
  if (b >= 0) { *from = "builtin"; return b; }
  *from = "none";
  return -1;
}

void worker();

void startOnce() {
  if (started) return;
  started = true;
  const char *e = getenv("WIFILT_VOACAPL");
  exe = e && *e ? e : findInPath("voacapl");
  itshfbc = envOr("WIFILT_VOACAP_ITSHFBC", ITSHFBC);
  struct stat st;
  std::string kp = keptPath();
  if (stat(kp.c_str(), &st) == 0) {
    ssnJson = readFile(kp, 256 * 1024);
    ssnJsonTime = st.st_mtime;
  }
  std::thread(worker).detach();
}

// "" when VOACAP can run for this locator, else why not (mu held)
std::string why(const std::string &locator, double ssn) {
  double la, lo;
  // looked for again until found: installed while WIFILT runs (the web update
  // installs it after starting the new version), it works without a restart
  if (exe.empty()) exe = findInPath("voacapl");
  if (exe.empty()) return access(PI_SETUP_MARK, X_OK) == 0 ? INSTALL_HINT_PI : INSTALL_HINT;
  if (!isDir(itshfbc + "/coeffs")) return "no VOACAP data in " + itshfbc + " -- sudo apt install voacapl-data";
  if (!locatorLatLon(locator, &la, &lo)) return "no locator -- set it in SETUP -> Identity";
  if (ssn < 0) return "no sunspot number for this month (NOAA SWPC out of reach)";
  return "";
}

std::string jsonEsc(const std::string &s) {
  std::string o;
  for (char c : s) {
    if (c == '"' || c == '\\') { o += '\\'; o += c; }
    else if ((unsigned char)c < 0x20) o += ' ';
    else o += c;
  }
  return o;
}

std::string dayJson(const Day &d, const Req &r) {
  std::string o = "{\"rel\":[";
  char b[48];
  for (int i = 0; i < NB; i++) {
    o += i ? ",[" : "[";
    for (int h = 0; h < 24; h++) {
      if (h) o += ',';
      if (d.rel[i][h] == 255) o += "null";
      else { snprintf(b, sizeof(b), "%d", d.rel[i][h]); o += b; }
    }
    o += ']';
  }
  o += "],\"snr\":[";
  for (int i = 0; i < NB; i++) {
    o += i ? ",[" : "[";
    for (int h = 0; h < 24; h++) {
      if (h) o += ',';
      if (d.rel[i][h] == 255) o += "null";
      else { snprintf(b, sizeof(b), "%d", d.snr[i][h]); o += b; }
    }
    o += ']';
  }
  o += "],\"muf\":[";
  for (int h = 0; h < 24; h++) {
    snprintf(b, sizeof(b), "%s%.1f", h ? "," : "", d.muf10[h] / 10.0);
    o += b;
  }
  snprintf(b, sizeof(b), "],\"month\":\"%04d-%02d\",\"ssn\":%.1f}", r.y, r.m, r.ssn);
  return o + b;
}

// the run directory goes with a clean exit (main returns): it holds only
// voacapl's input, its output and the two antenna files it writes
void removeRunDir() {
  if (runDir.empty()) return;
  for (const char *f : { "/voacapx.dat", "/voacapx.out", "/gain01.dat", "/gain02.dat" })
    unlink((runDir + f).c_str());
  rmdir(runDir.c_str());
}

// one path in the run directory; the day's JSON, or {"error"} when voacapl failed
std::string runOne(const Req &r) {
  if (runDir.empty()) {
    const char *t = getenv("TMPDIR");
    std::string tmpl = std::string(t && *t ? t : "/tmp") + "/wifilt-voacap-XXXXXX";
    std::vector<char> buf(tmpl.begin(), tmpl.end());
    buf.push_back(0);
    if (!mkdtemp(buf.data())) return "{\"error\":\"no run directory for voacapl\"}";
    runDir = buf.data();
    atexit(removeRunDir);
  }
  const std::string in = runDir + "/voacapx.dat", out = runDir + "/voacapx.out";
  unlink(out.c_str());
  {
    std::ofstream f(in, std::ios::binary | std::ios::trunc);
    f << card(r.txLat, r.txLon, r.rxLat, r.rxLon, r.y, r.m, r.ssn, r.lp, r.size, r.mode);
    if (!f) return "{\"error\":\"cannot write voacapx.dat\"}";
  }
  // --run-dir: voacapl writes only there, the system's itshfbc stays read-only
  const int rc = runProgram({ exe, "-s", "--run-dir=" + runDir, itshfbc, "voacapx.dat", "voacapx.out" }, 30);
  Day d;
  if (rc != 0 || !parseOut(readFile(out, 2 * 1024 * 1024), &d))
    return "{\"error\":\"voacapl wrote no prediction\"}";
  return dayJson(d, r);
}

void worker() {
  std::unique_lock<std::mutex> lk(mu);
  for (;;) {
    cv.wait(lk, [] { return !queue.empty(); });
    Req r = queue.front();
    lk.unlock();
    std::string j = runOne(r);
    lk.lock();
    queue.pop_front();
    if (r.epoch == resultsEpoch) {
      if (results.size() >= 400) results.clear();
      results[r.key] = j;
    }
  }
}

bool parseNum(const std::string &s, double lo, double hi, double *v) {
  if (s.empty()) return false;
  char *end = nullptr;
  *v = strtod(s.c_str(), &end);
  return end && *end == 0 && std::isfinite(*v) && *v >= lo && *v <= hi;
}

}  // namespace

std::string nativeVoacapStatusJson(const std::string &locator) {
  std::lock_guard<std::mutex> g(mu);
  startOnce();
  int y, m;
  utcMonth(&y, &m);
  const char *from = "none";
  const double ssn = currentSsn(y, m, &from);
  const std::string w = why(locator, ssn);
  char b[160];
  std::string o = "{\"on\":";
  o += w.empty() ? "true" : "false";
  o += ",\"why\":\"" + jsonEsc(w) + "\",\"locator\":\"" + jsonEsc(locator) + "\"";
  snprintf(b, sizeof(b), ",\"month\":\"%04d-%02d\",\"ssn\":%.1f,\"ssnFrom\":\"%s\"", y, m, ssn < 0 ? 0 : ssn, from);
  o += b;
  snprintf(b, sizeof(b), ",\"powerW\":%g,\"sizeDb\":%g,\"noiseDbw\":%g,\"bands\":[", POWER_W, SIZE_DB, -NOISE_DBW);
  o += b;
  for (int i = 0; i < NB; i++) { o += i ? ",\"" : "\""; o += BAND[i]; o += '"'; }
  o += "],\"modes\":{";
  for (int i = 0; i < 3; i++) {
    snprintf(b, sizeof(b), "%s\"%s\":%g", i ? "," : "", MODE[i], REQ_SNR[i]);
    o += b;
  }
  return o + "}}";
}

int nativeVoacapDay(const std::string &locator, const std::string &latS, const std::string &lonS,
                    const std::string &path, const std::string &sizeS, const std::string &modeS,
                    std::string *json) {
  double lat, lon, rxLat, rxLon;
  if (!parseNum(latS, -90, 90, &lat) || !parseNum(lonS, -180, 180, &lon)) {
    *json = "{\"error\":\"lat and lon are needed\"}";
    return 400;
  }
  const int size = sizeS == "s" ? 0 : sizeS == "b" ? 2 : 1;
  int mode = 0;
  for (int i = 0; i < 3; i++) if (modeS == MODE[i]) mode = i;
  const bool lp = path == "lp";

  std::lock_guard<std::mutex> g(mu);
  startOnce();
  int y, m;
  utcMonth(&y, &m);
  const char *from = "none";
  const double ssn = currentSsn(y, m, &from);
  const std::string w = why(locator, ssn);
  if (!w.empty()) {
    *json = "{\"error\":\"" + jsonEsc(w) + "\"}";
    return 503;
  }
  locatorLatLon(locator, &rxLat, &rxLon);
  if (kmBetween(lat, lon, rxLat, rxLon) < NEAR_KM) {
    *json = "{\"near\":true}";
    return 200;
  }
  char b[160];
  snprintf(b, sizeof(b), "%s|%04d-%02d|%.1f", locator.c_str(), y, m, ssn);
  const std::string epoch = b;
  if (epoch != resultsEpoch) {
    resultsEpoch = epoch;
    results.clear();
  }
  lat = round(lat * 100) / 100;
  lon = round(lon * 100) / 100;
  snprintf(b, sizeof(b), "%.2f,%.2f,%d,%d,%d", lat, lon, lp ? 1 : 0, size, mode);
  const std::string key = b;
  auto it = results.find(key);
  if (it != results.end()) {
    *json = it->second;
    // a failure is told once, then the next ask runs it again
    if (it->second.compare(0, 9, "{\"error\"") == 0) results.erase(it);
    return 200;
  }
  bool queued = false;
  for (const Req &q : queue) if (q.key == key && q.epoch == epoch) queued = true;
  if (!queued) {
    if (queue.size() >= 16) queue.erase(queue.begin() + 1);   // the front one is running
    queue.push_back(Req{ key, epoch, lat, lon, rxLat, rxLon, ssn, y, m, size, mode, lp });
    cv.notify_one();
  }
  *json = "{\"pending\":true}";
  return 202;
}

#endif  // __linux__
