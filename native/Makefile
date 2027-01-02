# WIFILT -- native build (Linux primary, Windows via mingw-w64, Raspberry Pi via
# aarch64-linux-gnu, macOS in-code).
#
#   make            build for the host
#   make win        cross-compile a static Windows .exe
#   make arm64      cross-compile for 64-bit Raspberry Pi OS (aarch64)
#   make run        build and run against ./_run as the config directory
#   make clean
#
# The sketch is compiled with ARDUINO defined on purpose. The #else branches in
# icomLanClient.h are prototype scaffolding -- empty audioLock(), empty
# drainAudioRx(), no TX path at all -- while the #ifdef ARDUINO branch is the
# code actually flown against a radio. Defining ARDUINO makes both targets run
# the same path; native/platform/freertos_compat.* supplies the five FreeRTOS
# primitives that needs.

SKETCH_DIR  := ..
TRXNET_DIR  ?= $(HOME)/Arduino/libraries/TrxNet/src
# NO_ADDONS=1 builds the public edition even with addons/ beside the sketch
# (-DWIFILT_NO_ADDONS, addon_hooks.h): in its own build directories, so the
# two editions never overwrite each other's objects. tools/release.sh builds this one.
NO_ADDONS   ?=
BUILD_DIR   ?= build$(if $(NO_ADDONS),-public)
TARGET      ?= wifilt

CXX      ?= g++
CC       ?= gcc
CXXSTD   := gnu++17

INCLUDES := -Iarduino -Iplatform -Ifs -Inet -I$(SKETCH_DIR) -I$(TRXNET_DIR)
# WIFILT_NATIVE drives platform_caps.h: no WiFi provisioning, no CI-V wire, no
# GPIO. ARDUINO is defined on purpose -- see the note at the top of this file.
DEFINES  := -DARDUINO=10819 -DWIFILT_NATIVE=1
# TrxNet sizes its tables per board and a PC is neither ESP32 nor AVR, so it
# fell to the smallest profile: 4 peers, 4 pending CON, 8 subscriptions. The
# sketch subscribes ten topics (radio + amplifier + OI3 /lptune), and a path
# that does not fit is dropped SILENTLY -- /pa-temp and /lptune simply never
# fired here. Same numbers as the ESP32, as the library asks: build flag only.
DEFINES  += -DTRXNET_MAX_PEERS=24 -DTRXNET_MAX_PENDING=24 -DTRXNET_MAX_SUBS=16 -DTRXNET_MAX_SEEN=48
DEFINES  += $(if $(NO_ADDONS),-DWIFILT_NO_ADDONS)

WARNINGS := -Wall -Wextra -Wno-unused-parameter
OPT      ?= -O2

# -MMD -MP emits a .d file per object listing the headers it used. Without it a
# change to icomLanClient.h or any shim header leaves the stale object in place
# and `make` reports nothing to do -- which is exactly as confusing as it sounds.
DEPFLAGS := -MMD -MP

CXXFLAGS := -std=$(CXXSTD) $(WARNINGS) $(OPT) $(INCLUDES) $(DEFINES) $(DEPFLAGS)
CFLAGS   := -std=gnu11 $(WARNINGS) $(OPT) $(INCLUDES) $(DEFINES) $(DEPFLAGS)

# Static libstdc++/libgcc so the binary does not depend on the build machine's
# GCC version. NOT fully static: WiFi.hostByName -> getaddrinfo needs glibc's
# NSS, which a -static link silently breaks.
LDFLAGS  := -static-libstdc++ -static-libgcc
LDLIBS   := -lpthread

CXX_SOURCES := \
  main.cpp \
  arduino/Arduino.cpp arduino/WString.cpp arduino/Print.cpp \
  arduino/Stream.cpp arduino/IPAddress.cpp \
  platform/paths.cpp platform/process_args.cpp platform/update.cpp \
  platform/vpn.cpp platform/vpn_code.cpp platform/voacap.cpp platform/clock.cpp \
  platform/android_net.cpp platform/esp_compat.cpp platform/freertos_compat.cpp \
  fs/EEPROM.cpp fs/FS.cpp \
  net/WiFi.cpp net/WiFiUdp.cpp net/WebServer.cpp net/ESPmDNS.cpp \
  net/mbedtls/sha1.cpp \
  $(TRXNET_DIR)/TrxNet.cpp

C_SOURCES := arduino/stdlib_noniso.c arduino/stdlib_extra.c

SKETCH := $(SKETCH_DIR)/wifilt.ino

OBJECTS := \
  $(patsubst %,$(BUILD_DIR)/%.o,$(notdir $(CXX_SOURCES))) \
  $(patsubst %,$(BUILD_DIR)/%.o,$(notdir $(C_SOURCES))) \
  $(BUILD_DIR)/wifilt.ino.o

VPATH := . arduino platform fs net net/mbedtls $(TRXNET_DIR) $(SKETCH_DIR)

.PHONY: all clean run win arm64 android setcap

all: $(BUILD_DIR)/$(TARGET)

# Ports 80, 82 and 83 are all below 1024, so none of them bind without this --
# and 83 carries the audio, which means no JS8 and no WSPR without it either.
# One capability covers all three, because it belongs to the process rather than
# to a port. It is stored on the inode, so EVERY rebuild drops it: run this again
# after each `make`, or the audio channel fails with a bind error.
# cap_sys_time is for the page TIME: the computer's clock from a radio station.
setcap: $(BUILD_DIR)/$(TARGET)
	sudo setcap cap_net_bind_service,cap_sys_time=+ep $(abspath $(BUILD_DIR)/$(TARGET))
	@echo "granted; re-run after every rebuild"

$(BUILD_DIR)/$(TARGET): $(OBJECTS)
	@mkdir -p $(dir $@)
	$(CXX) $(OBJECTS) $(LDFLAGS) $(LDLIBS) -o $@
	@echo "built $@"

# Every object depends on the flags it was compiled with, not only on its
# sources: make tracks timestamps, never command lines. When the TrxNet limits
# above were raised, build-win/ kept a TrxNet.cpp.o from before while the sketch
# recompiled, and the link died on TrxNet's ABI guard (abi_tag<7200>). The stamp
# is rewritten only when the flags actually differ, so an unchanged build still
# rebuilds nothing.
FLAGS_STAMP := $(BUILD_DIR)/.flags
FLAGS_LINE  := $(CXX) $(CXXFLAGS) | $(CC) $(CFLAGS)
$(FLAGS_STAMP): FORCE
	@mkdir -p $(dir $@)
	@echo '$(FLAGS_LINE)' | cmp -s - $@ || echo '$(FLAGS_LINE)' > $@
.PHONY: FORCE
FORCE:

# The same for add-ons: whether addons/ is there decides what the sketch
# includes (addon_hooks.h), and a header that is not there leaves no trace in a
# .d file. The stamp lists the add-on headers, so putting the folder in or
# taking it out rebuilds the sketch. Their contents are tracked by the .d file.
ADDONS_STAMP := $(BUILD_DIR)/.addons
ADDONS_LINE  := $(if $(NO_ADDONS),,$(sort $(wildcard $(SKETCH_DIR)/addons/*.h $(SKETCH_DIR)/addons/*/*.h)))
$(ADDONS_STAMP): FORCE
	@mkdir -p $(dir $@)
	@echo '$(ADDONS_LINE)' | cmp -s - $@ || echo '$(ADDONS_LINE)' > $@

# .ino is C++ that relies on the Arduino builder inserting forward declarations.
# 154 of them are already written by hand (wifilt.ino:786 onward); any the
# compiler still misses get added to the sketch rather than generated, so both
# targets keep compiling from one identical file.
# -include Arduino.h reproduces what the Arduino builder does: the sketch uses
# String and byte at line 91, long before its first #include.
$(BUILD_DIR)/wifilt.ino.o: $(SKETCH) $(FLAGS_STAMP) $(ADDONS_STAMP)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -x c++ -include Arduino.h -c $< -o $@

$(BUILD_DIR)/%.cpp.o: %.cpp $(FLAGS_STAMP)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(BUILD_DIR)/%.c.o: %.c $(FLAGS_STAMP)
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -c $< -o $@

# Windows: fully static is fine here -- no glibc, so no NSS trap. The result has
# no DLL dependencies at all.
#
# The -posix compiler, explicitly, not the plain name: Debian ships mingw in two
# threading flavours and the default is often win32, which has no std::thread,
# std::mutex or std::condition_variable at all -- and those are exactly what the
# FreeRTOS shim is built from. Naming the variant here means the build does not
# depend on how update-alternatives happens to be set on the machine.
WIN_DIR = build-win$(if $(NO_ADDONS),-public)
win:
	$(MAKE) \
	  CXX=x86_64-w64-mingw32-g++-posix \
	  CC=x86_64-w64-mingw32-gcc-posix \
	  BUILD_DIR=$(WIN_DIR) \
	  TARGET=wifilt.exe \
	  LDFLAGS="-static -static-libstdc++ -static-libgcc" \
	  LDLIBS="-lws2_32 -liphlpapi -lwinmm"

# Raspberry Pi (64-bit Raspberry Pi OS / aarch64), cross-compiled from an x86_64
# host -- same shape as `win` above, same aarch64-linux-gnu-g++ major version as
# the host gcc (both are Debian 12 packages). NOT fully static: same NSS trap as
# the plain Linux target above, since this still links glibc.
# build-arm64/ is kept in git (the Raspberry Pi binary); a build with add-ons
# goes to build-arm64-addons/ instead, which is not, so it cannot be committed.
ARM64_DIR = build-arm64$(if $(ADDONS_LINE),-addons)
arm64:
	$(MAKE) \
	  CXX=aarch64-linux-gnu-g++ \
	  CC=aarch64-linux-gnu-gcc \
	  BUILD_DIR=$(ARM64_DIR) \
	  TARGET=wifilt \
	  LDFLAGS="-static-libstdc++ -static-libgcc" \
	  LDLIBS="-lpthread"

# Android (android/, docs in the app's own README): the same server, started by
# the app as a child process. It is named lib*.so because Android only unpacks --
# and only allows to execute -- files of that name in the app's library folder.
# The public edition always. ANDROID_ABI=x86_64 is for the emulator.
# 16 KB pages: required by devices from Android 15 on; harmless elsewhere.
ANDROID_NDK  ?= $(lastword $(sort $(wildcard $(HOME)/Android/Sdk/ndk/*)))
ANDROID_API  ?= 26
ANDROID_ABI  ?= arm64-v8a
ANDROID_ARCH  = $(if $(filter x86_64,$(ANDROID_ABI)),x86_64,aarch64)
ANDROID_BIN   = $(ANDROID_NDK)/toolchains/llvm/prebuilt/linux-x86_64/bin
android:
	@test -x "$(ANDROID_BIN)/clang++" || { echo "no Android NDK found (ANDROID_NDK=...)"; exit 1; }
	$(MAKE) NO_ADDONS=1 \
	  CXX=$(ANDROID_BIN)/$(ANDROID_ARCH)-linux-android$(ANDROID_API)-clang++ \
	  CC=$(ANDROID_BIN)/$(ANDROID_ARCH)-linux-android$(ANDROID_API)-clang \
	  BUILD_DIR=build-android/$(ANDROID_ABI) \
	  TARGET=libwifilt.so \
	  LDFLAGS="-pie -static-libstdc++ -Wl,-z,max-page-size=16384" \
	  LDLIBS="-landroid -llog"

# Add-on pages (addons/<name>/data, see "Add-ons" in wifilt.ino) are served
# beside data/ as further --data-dir overlays.
run: all
	@mkdir -p _run
	./$(BUILD_DIR)/$(TARGET) --port 8080 --data-dir $(SKETCH_DIR)/data \
	  $(if $(ADDONS_LINE),$(foreach d,$(wildcard $(SKETCH_DIR)/addons/*/data),--data-dir $(d))) --config-dir _run

# --- distribution ----------------------------------------------------------
#
# Three archives, all self-contained. Linux and the Raspberry Pi ship the binary
# plus data/ and the installer, because both still need install.sh to grant
# cap_net_bind_service; Windows ships one .exe plus data/, because the .exe is
# fully static and needs nothing else. SHA256 sums go beside them: an unsigned
# download is the norm for ham software, but a published checksum is the least
# that owes the person running it.

# The SAME number the firmware carries, read from the same place tools/gh-pages.sh
# reads it. Not a build date: the binary and the .bin flashed onto a box are the
# same source, so they must not be able to claim different versions. That is the
# mix-up this naming exists to prevent.
#   REV_DATE  the 8-digit #define REV -- what the package's VERSION file holds,
#             because updaters older than REV_BUILD read exactly eight digits there
#   REV_BUILD the same-day release number, 0 for the first (package file BUILD)
#   VERSION   the archive names: 20261113, or 20261113.1 for a same-day build
REV_DATE  ?= $(shell awk '/#define REV / { print $$3; exit }' $(SKETCH_DIR)/wifilt.ino)
REV_BUILD ?= $(shell awk '/#define REV_BUILD / { print $$3; exit }' $(SKETCH_DIR)/wifilt.ino)
VERSION   ?= $(REV_DATE)$(if $(filter-out 0,$(REV_BUILD)),.$(REV_BUILD))
# The edition with add-ons goes to dist-addons/, never next to the archives
# tools/gh-pages.sh publishes from dist/.
DIST    ?= dist$(if $(ADDONS_LINE),-addons)
ASSETS  := $(DIST)/assets
# OI3 firmware images (tools/build-oi3-hex.sh, run by tools/release.sh). When
# present they ride along in the Linux archives as oi3/, and the web updater
# flashes the OI3 of a Pi set up with one (wifilt-update.sh, phase "oi3").
# Absent: the archives simply have no oi3/ and the updater leaves the OI3 alone.
OI3_HEX ?= dist-oi3
# The n2n edge for remote access (vpn/build-n2n-dist.sh, run by tools/release.sh).
# When present it rides along in the Linux archives as n2n/ (install.sh puts it
# into /usr/local/sbin unless a good n2n 3.1.1 is there), and its stand-alone
# downloads and source archive go beside the archives for tools/gh-pages.sh.
# Absent: the archives carry no n2n/, and SETUP -> INSTALL n2n builds it.
N2N_DIST ?= dist-n2n

.PHONY: dist dist-assets dist-linux dist-windows dist-arm64

dist: dist-linux dist-windows dist-arm64
	@cd $(DIST) && sha256sum *.tar.gz *.zip > SHA256SUMS 2>/dev/null || true
	@rm -rf $(ASSETS)
	@ls -lh $(DIST)

# Built by the project's own tool rather than by copying data/, and the reason is
# not tidiness: prepare-spiffs-tree.sh re-derives every ?v= from the content it
# points at BEFORE minifying, then compresses, then drops the uncompressed
# duplicates. A plain cp would ship HTML whose script tags still carry the
# previous version -- a stale browser cache entry that outlives the install, and
# a bug this project has already been bitten by. It also means the PC ships
# byte-for-byte what the box flashes, plus the WATCH viewer page, which only
# the PC serves (WIFILT_NATIVE_ASSETS, watch_hub.h).
dist-assets:
	@rm -rf $(ASSETS)
	WIFILT_NATIVE_ASSETS=1 WIFILT_NO_ADDONS=$(if $(ADDONS_LINE),0,1) $(SKETCH_DIR)/tools/prepare-spiffs-tree.sh $(SKETCH_DIR)/data $(abspath $(ASSETS))

dist-linux: all dist-assets
	@rm -rf $(DIST)/wifilt-linux-x86_64 && mkdir -p $(DIST)/wifilt-linux-x86_64
	cp $(BUILD_DIR)/$(TARGET) $(DIST)/wifilt-linux-x86_64/wifilt
	cp install.sh             $(DIST)/wifilt-linux-x86_64/
	cp start-wifilt.sh        $(DIST)/wifilt-linux-x86_64/
	cp -r $(ASSETS)           $(DIST)/wifilt-linux-x86_64/data
	echo $(REV_DATE)         > $(DIST)/wifilt-linux-x86_64/VERSION
	echo $(or $(REV_BUILD),0)         > $(DIST)/wifilt-linux-x86_64/BUILD
	cp update/wifilt-update.sh update/update-channel.conf $(DIST)/wifilt-linux-x86_64/
	cp vpn/wifilt-vpn.sh vpn/build-n2n.sh $(DIST)/wifilt-linux-x86_64/
	@if [ -f $(OI3_HEX)/VERSION ]; then cp -r $(OI3_HEX) $(DIST)/wifilt-linux-x86_64/oi3; fi
	@if [ -x $(N2N_DIST)/x86_64/edge ]; then \
	  mkdir -p $(DIST)/wifilt-linux-x86_64/n2n && \
	  cp $(N2N_DIST)/x86_64/edge $(N2N_DIST)/LICENSE $(N2N_DIST)/SOURCE.txt $(DIST)/wifilt-linux-x86_64/n2n/ && \
	  cp $(N2N_DIST)/n2n-edge-*-linux-x86_64.tar.gz $(N2N_DIST)/n2n-*-source.tar.gz $(DIST)/; fi
	@cd $(DIST) && tar czf wifilt-$(VERSION)-linux-x86_64.tar.gz wifilt-linux-x86_64
	@rm -rf $(DIST)/wifilt-linux-x86_64

dist-windows: win dist-assets
	@rm -rf $(DIST)/wifilt-windows-x64 && mkdir -p $(DIST)/wifilt-windows-x64
	cp $(WIN_DIR)/wifilt.exe $(DIST)/wifilt-windows-x64/
	cp start-wifilt.bat     $(DIST)/wifilt-windows-x64/
	cp -r $(ASSETS)         $(DIST)/wifilt-windows-x64/data
	echo $(REV_DATE)       > $(DIST)/wifilt-windows-x64/VERSION
	echo $(or $(REV_BUILD),0)       > $(DIST)/wifilt-windows-x64/BUILD
	cp update/wifilt-update.ps1 update/update-channel.conf $(DIST)/wifilt-windows-x64/
	@cd $(DIST) && zip -qr wifilt-$(VERSION)-windows-x64.zip wifilt-windows-x64
	@rm -rf $(DIST)/wifilt-windows-x64

dist-arm64: arm64 dist-assets
	@rm -rf $(DIST)/wifilt-linux-arm64 && mkdir -p $(DIST)/wifilt-linux-arm64
	cp $(ARM64_DIR)/wifilt $(DIST)/wifilt-linux-arm64/wifilt
	cp install.sh          $(DIST)/wifilt-linux-arm64/
	cp start-wifilt.sh     $(DIST)/wifilt-linux-arm64/
	cp -r $(ASSETS)        $(DIST)/wifilt-linux-arm64/data
	echo $(REV_DATE)      > $(DIST)/wifilt-linux-arm64/VERSION
	echo $(or $(REV_BUILD),0)      > $(DIST)/wifilt-linux-arm64/BUILD
	cp update/wifilt-update.sh update/update-channel.conf $(DIST)/wifilt-linux-arm64/
	@# remote access: the root helper and the n2n build (vpn/, SOFTWARE.md)
	cp vpn/wifilt-vpn.sh vpn/build-n2n.sh $(DIST)/wifilt-linux-arm64/
	@if [ -x $(N2N_DIST)/arm64/edge ]; then \
	  mkdir -p $(DIST)/wifilt-linux-arm64/n2n && \
	  cp $(N2N_DIST)/arm64/edge $(N2N_DIST)/LICENSE $(N2N_DIST)/SOURCE.txt $(DIST)/wifilt-linux-arm64/n2n/ && \
	  cp $(N2N_DIST)/n2n-edge-*-linux-arm64.tar.gz $(N2N_DIST)/n2n-*-source.tar.gz $(DIST)/; fi
	@# the guided Raspberry Pi installer (pi/pi-setup.sh, SOFTWARE.md section 1.7)
	cp pi/pi-setup.sh      $(DIST)/wifilt-linux-arm64/
	mkdir -p               $(DIST)/wifilt-linux-arm64/pi
	cp -r pi/lib pi/files pi/pi-bootstrap.sh $(DIST)/wifilt-linux-arm64/pi/
	@if [ -f $(OI3_HEX)/VERSION ]; then cp -r $(OI3_HEX) $(DIST)/wifilt-linux-arm64/oi3; fi
	@cd $(DIST) && tar czf wifilt-$(VERSION)-linux-arm64.tar.gz wifilt-linux-arm64
	@rm -rf $(DIST)/wifilt-linux-arm64

clean:
	rm -rf $(BUILD_DIR) $(WIN_DIR) $(ARM64_DIR) $(DIST)

-include $(OBJECTS:.o=.d)
