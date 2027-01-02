(function () {
  'use strict';

  var MANIFEST_URL = 'https://ok1hra.github.io/wifilt/manifest.json';
  var FLASHER_URL  = 'https://ok1hra.github.io/wifilt/';
  var UPDATE_URL   = '/update.html';
  var BANNER_KEY   = 'wifiltUpdateBannerDismissed';

  // Native build (PC / Raspberry Pi) with the web updater: /update/info says
  // which REV the updater found (its own 12-hour check, done by the machine,
  // not the browser) and whether an update is running right now. null = not
  // asked / not native / no updater, and the ESP32 behaviour below applies.
  var updMode   = null;    // 'systemd' | 'pi' | 'pi-locked' | 'android' | 'manual'
  var updRev    = null;    // newest REV the updater found
  // fslock (Raspberry Pi power-loss protection): the root is writable although
  // fslock is installed -> the host label goes red. lockNext = it locks at the
  // next boot. Only changes across a reboot, so asked again after OFFLINE.
  var fsUnlocked = false;
  var fsLockNext = false;

  // Versions are REV ("20261113") or REV.BUILD ("20261113.1", a same-day
  // release), compared part by part so ".10" is newer than ".9".
  function versionNewer(a, b) {
    var x = String(a || '').split('.'), y = String(b || '').split('.');
    for (var i = 0; i < 2; i++) {
      var p = Number(x[i]) || 0, q = Number(y[i]) || 0;
      if (p !== q) return p > q;
    }
    return false;
  }
  var updState  = 'idle';  // 'running' | 'offline' while an update is under way
  var updPct    = 0;

  // Remote access (native Linux only, /vpn/status): "VPN · 2" while this
  // station is in its VPN with two other devices, "VPN ✕" while it should be
  // and the supernode does not answer. Nothing when it is not paired or off.
  var vpnAvail = null;     // null = not asked yet, false = no /vpn/status here
  var vpnText  = '';
  var vpnBad   = false;
  var vpnTitle = '';

  var localRev  = null;
  var remoteRev = null;
  var appBridge = window.wifiltApp;   // Android app: it knows the newest version and installs it
  var appNote   = '';
  var wifiRssi  = null;
  // Native build only (PC / Raspberry Pi): whose WiFi this is and its dBm.
  // hostName null = the ESP32 box, which shows wifiRssi unlabelled as before.
  var hostName  = null;
  var hostRssi  = null;
  var el        = null;
  var offline   = false;
  var bdSupported = null;
  // GPS from /state: null = the radio has no GPS (fields absent) and the topbar
  // shows nothing; "" = GPS present but no position yet. Freshness comes from
  // gpsFixAgeMs -- the firmware's "ms since the UTC stamp last moved" -- so a
  // browser with a wrong clock still judges it correctly.
  var gpsGrid   = null;
  var gpsFixAgeMs = null;
  var gpsSel    = null;
  var GPS_FRESH_MS = 30000;
  // The details panel behind a click on the locator: everything the 23 00 reply
  // carries, fetched from /gps only while the panel is open. gpsInfo is the last
  // document, null when the fetch failed or has not landed yet.
  var gpsPanelOpen = false;
  var gpsInfo   = null;
  // The radio the position comes from, as the radio itself reports it. /state
  // carries it already, so the panel names the device rather than making the
  // operator remember which transceiver this interface is driving.
  var radioName = '';
  // Power of the LAN radio from /state (trx_power.h in the firmware). null =
  // no Icom LAN radio (or local-trx): no icon. 'standby' = the radio is off but
  // its LAN unit is still logged in, so it can be woken from here.
  var radioPower = null;
  var pwrCtl = false;          // model has the standby/shutdown menu
  var powerOp = '';            // '', 'wake', 'standby', 'shutdown', 'failed:<why>'
  var powerPanelOpen = false;
  var powerError = '';         // refusal of the last request, shown in the panel
  var powerDialog = null;
  var powerFastTimer = null;
  var powerFastUntil = 0;
  var WAKE_ASKED_KEY = 'wifilt.standbyAsked';
  // IC-705 screen dimming (screen_dim.h in the firmware), /state "scr": null =
  // no icon (not an IC-705, or it is not on); 'dark' / 'normal' = what is wanted
  // in the mode the radio is in; 'dimming' / 'restoring' while it is written;
  // 'failed' while the firmware holds off after a failure; 'qrplog' = kept
  // normal because QRPlog is in front (CW and SSB are worked at the radio).
  // The firmware decides by mode by itself -- the icon only flips the choice
  // for the current class.
  var scrState = null;
  var scrWant = null;         // last 'dark'/'normal' intent, for a retry after 'failed'
  var scrError = '';
  var failCount = 0;
  var OFFLINE_AFTER = 2;      // consecutive failed polls before warning
  var FETCH_TIMEOUT = 4000;   // ms; hung request counts as a failed poll

  function injectStyles() {
    var s = document.createElement('style');
    s.textContent =
      'a.fw-version-link{color:inherit;text-decoration:none;}' +
      'a.fw-version-link:hover{text-decoration:underline;}' +
      'a.fw-update-link{color:var(--amber);font-weight:700;text-decoration:none;margin-left:4px;}' +
      'a.fw-update-link:hover{color:var(--amber);text-decoration:underline;}' +
      '.upd-banner{position:fixed;z-index:150;left:50%;bottom:72px;transform:translateX(-50%);' +
        'max-width:calc(100vw - 32px);display:flex;flex-wrap:wrap;align-items:center;gap:var(--s3) var(--s4);' +
        'padding:var(--s3) var(--s4);background:var(--panel2);color:var(--text);border:1px solid var(--amber);border-radius:var(--r-md);' +
        'box-shadow:0 6px 24px rgba(0,0,0,.35);font:13px/1.35 system-ui,sans-serif;}' +
      '.upd-banner a{color:var(--amber);font-weight:700;}' +
      '.upd-banner button{font:inherit;padding:var(--s1) var(--s4);border-radius:var(--r-sm);cursor:pointer;' +
        'border:1px solid var(--line2);background:transparent;color:var(--text);}' +
      '.topbar-vpn{color:inherit;text-decoration:none;margin-left:6px;}' +
      'a.topbar-vpn:hover{text-decoration:underline;}' +
      '.topbar-vpn-bad{color:var(--red);font-weight:700;}' +
      '.topbar-clock{color:var(--accent);text-decoration:none;margin-left:6px;}' +
      'a.topbar-clock:hover{text-decoration:underline;}' +
      '.topbar-wifi-rssi{color:inherit;}' +
      '.topbar-wifi-rssi-bad{color:var(--red);font-weight:700;}' +
      '.topbar-host-unlocked{color:var(--red);font-weight:700;cursor:help;}' +
      '.topbar-gps{color:inherit;}' +
      '.topbar-gps-muted{opacity:.55;}' +
      '.topbar-gps-manual{color:var(--amber);font-weight:700;}' +
      '.topbar-gps-wrap{position:relative;display:inline-block;}' +
      '.topbar-gps-btn{cursor:pointer;}' +
      // Same visual family as the About panel behind the logo: dark card, the
      // border colour the brand panel uses. Fixed, outside the bar (overlayHost()), placed under its
      // icon by placePanels(): inside the bar it was trapped in the bar's own
      // stacking context (QRPlog, SETUP, LOGSYNC, BD: sticky, z-index 5), so the
      // log and its palettes painted over it, and the DXC split's scrolling tab
      // row clipped it.
      '.topbar-gps-panel{position:fixed;z-index:1000;top:0;left:0;' +
        'min-width:235px;padding:var(--s3) var(--s4);border:1px solid var(--line2);border-radius:var(--r-md);' +
        'background:var(--panel);box-shadow:0 16px 44px #000c;text-align:left;}' +
      '.topbar-gps-panel h4{margin:0 0 var(--s3);font-size:var(--fs-xs);letter-spacing:.08em;color:var(--text);}' +
      '.topbar-gps-panel div{display:flex;justify-content:space-between;gap:var(--s4);' +
        'font-size:var(--fs-xs);line-height:1.8;}' +
      '.topbar-gps-panel div span:first-child{color:var(--muted);}' +
      '.topbar-gps-panel div span:last-child{color:var(--text);font-weight:600;white-space:nowrap;}' +
      '.topbar-esp-offline{color:var(--text);background:var(--red-solid);font-weight:700;' +
        'padding:1px var(--s3);border-radius:var(--r-sm);animation:espOfflineBlink 1s step-end infinite;}' +
      '@keyframes espOfflineBlink{50%{opacity:0.45;}}' +
      '.topbar-fw-sep{color:inherit;margin:0 var(--s3);}' +
      // Power: green on, amber pulsing in standby, grey when the LAN session is
      // gone, blinking while an operation runs.
      '.topbar-pwr-wrap{position:relative;display:inline-block;}' +
      '.topbar-pwr{display:inline-flex;align-items:center;vertical-align:middle;cursor:pointer;' +
        'padding:0 var(--s1);border:0;background:none;color:var(--dim);}' +
      '.topbar-pwr svg{width:15px;height:15px;display:block;}' +
      '@media (pointer:coarse){.topbar-pwr{padding:var(--s3) var(--s3);margin:-9px -4px;}}' +
      '.topbar-pwr-on{color:var(--green);}' +
      '.topbar-pwr-standby{color:var(--amber);animation:pwrPulse 2s ease-in-out infinite;}' +
      '.topbar-pwr-busy{animation:espOfflineBlink .6s step-end infinite;}' +
      '@keyframes pwrPulse{50%{opacity:.35;}}' +
      // Screen dimming: grey = normal, blue with a moon = dimmed in this mode.
      '.topbar-scr{margin-left:7px;color:var(--muted);}' +
      '.topbar-scr .scr-moon{display:none;}' +
      '.topbar-scr-dark{color:var(--blue);}' +
      '.topbar-scr-dark .scr-moon{display:inline;fill:currentColor;stroke:none;}' +
      '.topbar-scr-failed{color:var(--red);}' +
      '.topbar-scr[aria-disabled=true]{cursor:default;opacity:.6;}' +
      // The topbar is nowrap; the notes in the panel have to wrap. Anchored on
      // the icon's left edge: the icon leads the segment, so RSSI and FW give
      // the panel room to the right even on a phone, where right:0 ran it off
      // the left of the screen.
      '.topbar-pwr-panel{width:250px;max-width:calc(100vw - 16px);white-space:normal;}' +
      '.topbar-pwr-panel p{margin:var(--s3) 0;font-size:var(--fs-xs);line-height:1.5;color:var(--text);}' +
      '.topbar-pwr-panel .topbar-pwr-err{color:var(--red);}' +
      '.topbar-pwr-actions{display:flex;gap:var(--s3);margin-top:8px;justify-content:flex-start!important;}' +
      '.topbar-pwr-btn{padding:var(--s2) var(--s4);border:1px solid var(--amber);border-radius:var(--r-sm);background:var(--amber-bg);' +
        'color:var(--amber);font:inherit;font-size:var(--fs-xs);font-weight:800;cursor:pointer;}' +
      '.topbar-pwr-btn:hover,.topbar-pwr-btn:focus-visible{background:var(--amber-bg);color:var(--text);}' +
      '.topbar-pwr-btn-danger{border-color:var(--red);background:var(--red-bg);color:var(--red);}' +
      '.topbar-pwr-btn-danger:hover,.topbar-pwr-btn-danger:focus-visible{background:var(--red-bg);}' +
      '.topbar-pwr-btn-quiet{border-color:var(--line2);background:transparent;color:var(--text);}' +
      // margin:auto spelled out: log.css resets every margin, which pinned the
      // modal to the top of the QRPlog page instead of centring it.
      '.topbar-pwr-dialog{margin:auto;max-width:420px;padding:var(--s5) var(--s6);border:1px solid var(--amber-line);border-radius:var(--r-md);' +
        'background:var(--amber-bg);color:var(--text);box-shadow:0 16px 48px #0009;' +
        'font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:var(--fs-md);}' +
      '.topbar-pwr-dialog::backdrop{background:#000a;}' +
      '.topbar-pwr-dialog h2{margin:0 0 var(--s3);color:var(--text);font-family:inherit;font-size:var(--fs-xl);font-weight:700;}' +
      '.topbar-pwr-dialog p{margin:var(--s3) 0;line-height:1.5;}' +
      '.topbar-pwr-dialog .topbar-pwr-actions{justify-content:flex-end!important;margin-top:16px;}' +
      '.topbar-pwr-dialog .topbar-pwr-btn{font-size:var(--fs-md);padding:var(--s3) var(--s4);}';
    s.textContent +=
      '.tab.tab-cat-muted{opacity:.55;}' +
      '.tab.tab-cat-muted:hover{opacity:.82;}';
    document.head.appendChild(s);
  }

  function renderHardwareNavigation() {
    document.querySelectorAll('.bd-nav').forEach(function (link) {
      link.hidden = bdSupported !== true;
    });
  }

  // The five GPS states of the topbar, graded so the operator can tell them
  // apart: no segment at all = this radio has no GPS; "GPS off" = GPS Select is
  // OFF in the radio menu; "GPS --" = waiting for the first fix; a plain
  // locator = live fix; a dimmed locator = last known position, fix lost.
  // A manual position (radio menu GPS Select = Manual) is a valid position but
  // never a live one, so it is marked and the DATA page keeps TX locked on it.
  function gpsStatus() {
    if (gpsGrid === null) return null;
    var grid6 = gpsGrid ? gpsGrid.slice(0, 6) : '';
    var fresh = gpsFixAgeMs !== null && gpsFixAgeMs < GPS_FRESH_MS;
    if (gpsSel === 3) {
      return {text: 'GPS ' + (grid6 || '--') + '·MAN', cls: 'topbar-gps topbar-gps-manual',
              title: 'Position entered manually in the radio, not a live GPS fix'};
    }
    if (!grid6) {
      return gpsSel === 0
        ? {text: 'GPS off', cls: 'topbar-gps topbar-gps-muted',
           title: 'GPS Select is OFF in the radio menu'}
        : {text: 'GPS --', cls: 'topbar-gps topbar-gps-muted',
           title: 'Radio has GPS, waiting for a position fix'};
    }
    if (fresh) {
      return {text: 'GPS ' + grid6, cls: 'topbar-gps',
              title: 'Live GPS fix, locator ' + gpsGrid};
    }
    var title = 'Last known GPS position';
    if (gpsFixAgeMs !== null && gpsFixAgeMs < 900000000) {
      var min = Math.round(gpsFixAgeMs / 60000);
      title += min < 1 ? ', fix lost under a minute ago'
                       : ', fix lost ' + min + ' min ago';
    } else {
      title += ', no live fix seen this session';
    }
    return {text: 'GPS ' + grid6, cls: 'topbar-gps topbar-gps-muted', title: title};
  }

  // dd°mm.mmm′ with the hemisphere letter -- the same shape the radio itself
  // shows and the 23 00 reply encodes, so the operator can compare digit by digit.
  function gpsDegMin(value, positive, negative) {
    var n = Number(value);
    if (!isFinite(n)) return null;
    var deg = Math.floor(Math.abs(n));
    var min = (Math.abs(n) - deg) * 60;
    var text = min.toFixed(3);
    if (min < 10) text = '0' + text;
    return deg + '°' + text + '′ ' + (n < 0 ? negative : positive);
  }

  function gpsFixText(ageMs) {
    var n = Number(ageMs);
    if (!isFinite(n)) return null;
    if (n < GPS_FRESH_MS) return 'live';
    if (n >= 900000000) return 'not confirmed this session';
    var min = Math.round(n / 60000);
    return min < 1 ? 'lost under a minute ago' : 'lost ' + min + ' min ago';
  }

  // "33U XP 04631 98765" -- zone+band, 100 km square, then the two 5-digit
  // (1 m) halves, spaced for reading rather than the bare machine form. Mgrs
  // is always called with 5-digit precision here, so the digit half is a
  // fixed 10 characters and everything before it is zone+band+square.
  function mgrsSpaced(compact) {
    if (!compact) return null;
    var head = compact.slice(0, -10);
    var digits = compact.slice(-10);
    return head.slice(0, -2) + ' ' + head.slice(-2) + ' ' + digits.slice(0, 5) + ' ' + digits.slice(5);
  }

  function gpsPanelRows() {
    if (!gpsInfo) return [['GPS details', 'not answering']];
    // Two different questions, so two rows: which device the position came from,
    // and how that device arrived at it.
    var from = ({0: 'receiver off', 1: 'GPS receiver', 3: 'manual entry'})[gpsInfo.sel] || '?';
    var rows = [
      ['Locator', gpsInfo.grid || 'no fix yet'],
      ['MGRS', mgrsSpaced(typeof Mgrs !== 'undefined' ? Mgrs.latLonToMgrs(gpsInfo.lat, gpsInfo.lon, 5) : null)],
      ['Latitude', gpsDegMin(gpsInfo.lat, 'N', 'S')],
      ['Longitude', gpsDegMin(gpsInfo.lon, 'E', 'W')],
      ['Altitude', isFinite(Number(gpsInfo.altM)) && gpsInfo.altM !== null ? Number(gpsInfo.altM).toFixed(1) + ' m' : null],
      ['Course', isFinite(Number(gpsInfo.courseDeg)) && gpsInfo.courseDeg !== null ? gpsInfo.courseDeg + '°' : null],
      ['Speed', isFinite(Number(gpsInfo.speedKmh)) && gpsInfo.speedKmh !== null ? Number(gpsInfo.speedKmh).toFixed(1) + ' km/h' : null],
      ['Fix time (UTC)', gpsInfo.utc || null],
      ['Fix', gpsFixText(gpsInfo.fixAgeMs)],
      ['Position from', from],
      ['Source', radioName || null]
    ];
    // A field the radio filled with FF simply is not there -- the guide allows
    // that for altitude explicitly -- so its row disappears instead of lying.
    return rows.filter(function (row) { return row[1] !== null && row[1] !== undefined; });
  }

  function gpsPanel() {
    var panel = document.createElement('div');
    panel.className = 'topbar-gps-panel';
    var head = document.createElement('h4');
    head.textContent = 'GPS — radio position';
    panel.appendChild(head);
    gpsPanelRows().forEach(function (row) {
      var line = document.createElement('div');
      var label = document.createElement('span');
      label.textContent = row[0];
      var value = document.createElement('span');
      value.textContent = row[1];
      // The decimal twin of the sexagesimal value, one hover away.
      if (row[0] === 'Latitude') value.title = Number(gpsInfo.lat).toFixed(6) + '°';
      if (row[0] === 'Longitude') value.title = Number(gpsInfo.lon).toFixed(6) + '°';
      line.appendChild(label);
      line.appendChild(value);
      panel.appendChild(line);
    });
    return panel;
  }

  function fetchGps() {
    fetch('/gps', {cache: 'no-store'})
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (d) { gpsInfo = d; if (gpsPanelOpen) render(); })
      .catch(function () { gpsInfo = null; if (gpsPanelOpen) render(); });
  }

  var POWER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" ' +
    'stroke-linecap="round" aria-hidden="true"><path d="M12 3v9"/><path d="M6.34 7.34A8 8 0 1 0 17.66 7.34"/></svg>';

  var SCREEN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16v4"/>' +
    '<path class="scr-moon" d="M14.2 7.2a3.2 3.2 0 1 0 0 5.6a3.9 3.9 0 0 1 0-5.6z"/></svg>';

  // QRPlog in front asks the firmware to keep the screen normal: its /state poll
  // carries ?scrhold=1, which lapses 15 s after the last one -- a closed or
  // hidden QRPlog tab gives dimming by mode back.
  function qrplogHold() {
    return location.pathname === '/log.html' && document.visibilityState !== 'hidden';
  }

  function screenWantsDark() {
    if (scrState === 'qrplog') return false;
    if (scrState === 'dark' || scrState === 'dimming') return true;
    if (scrState === 'normal' || scrState === 'restoring') return false;
    return scrWant === 'dark';
  }

  function screenTitle() {
    if (scrState === 'qrplog')
      return 'IC-705 screen: kept normal while QRPlog is open (CW and SSB are worked at the radio). ' +
        'Dimming by mode comes back when QRPlog is closed or another page is in front.';
    var now = scrState === 'dimming' ? 'dimming\u2026' : scrState === 'restoring' ? 'restoring\u2026'
      : scrState === 'failed' ? 'the radio did not take the setting (click to retry)'
      : scrState === 'dark' ? 'dimmed in this mode' : 'normal in this mode';
    return 'IC-705 screen: ' + now + (scrError ? ' \u2014 ' + scrError : '') +
      '. Dimmed = backlight 0 % and screen saver 1 min; the radio\u2019s own settings come back ' +
      'when dimming ends. Default: dimmed in digital modes (-D, RTTY), normal in SSB and CW. ' +
      'Click to ' + (scrState === 'failed' ? 'retry' : screenWantsDark() ? 'keep the screen normal' : 'dim the screen') +
      ' in this kind of mode.';
  }

  function onScreenClick() {
    if (scrState === 'qrplog') return;
    var dim = scrState === 'failed' ? screenWantsDark() : !screenWantsDark();
    scrError = '';
    fetch('/cmd', {method: 'POST', headers: {'Content-Type': 'application/json'},
                   body: JSON.stringify({type: 'screen', dim: dim})})
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) scrError = d && d.error === 'mode_unknown'
            ? 'the radio\u2019s mode is not known yet' : 'the interface refused it';
        });
      })
      .catch(function () { scrError = 'the interface did not answer'; })
      .then(function () {
        if (!scrError) scrState = dim ? 'dimming' : 'restoring';
        render();
        followFast(15000);
      });
  }

  var POWER_REFUSALS = {
    transmitting: 'The radio is transmitting. Try again after the over.',
    busy: 'Another power operation is still running.',
    offline: 'There is no LAN session with the radio.',
    unsupported: 'Not available for this radio.'
  };
  var POWER_FAILURES = {
    timeout: 'The radio did not respond in time.',
    menu: 'The radio did not accept the Power OFF Setting (for Remote Control) menu write.',
    link: 'The LAN link to the radio dropped.'
  };

  function radioLabel() { return radioName || 'The radio'; }

  function powerStatusText() {
    if (powerOp === 'wake') return 'Waking up\u2026';
    if (powerOp === 'standby') return 'Going to standby\u2026';
    if (powerOp === 'shutdown') return 'Shutting down\u2026';
    if (radioPower === 'on') return 'On';
    if (radioPower === 'standby') return 'Standby (for remote control)';
    return 'Off or unreachable over LAN';
  }

  function powerButton(text, cls, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'topbar-pwr-btn' + (cls ? ' ' + cls : '');
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  function powerPanel() {
    var panel = document.createElement('div');
    panel.className = 'topbar-gps-panel topbar-pwr-panel';
    var head = document.createElement('h4');
    head.textContent = 'POWER \u2014 ' + (radioName || 'radio');
    panel.appendChild(head);
    var line = document.createElement('div');
    var label = document.createElement('span');
    label.textContent = 'State';
    var value = document.createElement('span');
    value.textContent = powerStatusText();
    line.appendChild(label);
    line.appendChild(value);
    panel.appendChild(line);

    var failed = powerOp.indexOf('failed:') === 0
      ? (POWER_FAILURES[powerOp.slice(7)] || 'Power operation failed.') : '';
    [powerError, failed].forEach(function (text) {
      if (!text) return;
      var p = document.createElement('p');
      p.className = 'topbar-pwr-err';
      p.textContent = text;
      panel.appendChild(p);
    });

    var busy = powerOp === 'wake' || powerOp === 'standby' || powerOp === 'shutdown';
    if (radioPower === 'off' && !busy) {
      var note = document.createElement('p');
      note.textContent = 'Over LAN the radio can only be woken from standby. ' +
        'After a full shutdown it has to be switched on at the radio.';
      panel.appendChild(note);
      return panel;
    }
    if (busy) return panel;
    var actions = document.createElement('div');
    actions.className = 'topbar-pwr-actions';
    if (radioPower === 'standby')
      actions.appendChild(powerButton('Wake up', '', function () { requestPower('on'); }));
    if (radioPower === 'on' && pwrCtl)
      actions.appendChild(powerButton('Standby', '', function () { confirmPower('standby'); }));
    if (pwrCtl)
      actions.appendChild(powerButton('Power off', 'topbar-pwr-btn-danger', function () { confirmPower('off'); }));
    if (!pwrCtl && radioPower === 'on') {
      var none = document.createElement('p');
      none.textContent = 'Standby and power off are offered for the IC-705 and IC-7610.';
      panel.appendChild(none);
    }
    if (actions.childNodes.length) panel.appendChild(actions);
    return panel;
  }

  // One <dialog> for every question; it lives outside the segment because
  // that is rebuilt on every poll (overlayHost(), not the segment itself).
  function showPowerDialog(title, paragraphs, buttons) {
    if (!powerDialog) {
      powerDialog = document.createElement('dialog');
      powerDialog.className = 'topbar-pwr-dialog';
      overlayHost().appendChild(powerDialog);
    }
    if (powerDialog.open) powerDialog.close();
    powerDialog.innerHTML = '';
    var h = document.createElement('h2');
    h.textContent = title;
    powerDialog.appendChild(h);
    paragraphs.forEach(function (text) {
      var p = document.createElement('p');
      p.textContent = text;
      powerDialog.appendChild(p);
    });
    var actions = document.createElement('div');
    actions.className = 'topbar-pwr-actions';
    buttons.forEach(function (spec) {
      actions.appendChild(powerButton(spec[0], spec[1], function () {
        powerDialog.close();
        if (spec[2]) spec[2]();
      }));
    });
    powerDialog.appendChild(actions);
    if (typeof powerDialog.showModal === 'function') powerDialog.showModal();
    else powerDialog.setAttribute('open', '');
    var focus = powerDialog.querySelector('.topbar-pwr-btn');
    if (focus) focus.focus();
  }

  function confirmPower(state) {
    powerPanelOpen = false;
    render();
    var stops = 'Anything the DATA pages are receiving or transmitting stops with it.';
    if (state === 'standby') {
      showPowerDialog('Put ' + radioLabel() + ' to standby?', [
        'The transceiver switches off but stays logged in on the network, so it can be woken ' +
        'up again from here (power icon in the top bar).',
        stops
      ], [['Cancel', 'topbar-pwr-btn-quiet'], ['Standby', '', function () { requestPower('standby'); }]]);
    } else {
      showPowerDialog('Power off ' + radioLabel() + '?', [
        'The radio shuts down completely and the network link drops. ' +
        'It CANNOT be switched on remotely afterwards \u2014 only at the radio itself.',
        'To be able to wake it from here later, use Standby instead.',
        stops
      ], [['Cancel', 'topbar-pwr-btn-quiet'],
          ['Standby instead', '', function () { requestPower('standby'); }],
          ['Power off', 'topbar-pwr-btn-danger', function () { requestPower('off'); }]]);
    }
  }

  // Once per tab: the answer to "wake it?" holds while the operator moves
  // between the DATA sub-pages, which all reload the topbar.
  function maybeAskWake() {
    if (radioPower !== 'standby' || powerOp) return;
    var asked = false;
    try { asked = window.sessionStorage.getItem(WAKE_ASKED_KEY) === '1'; } catch (e) {}
    if (asked) return;
    try { window.sessionStorage.setItem(WAKE_ASKED_KEY, '1'); } catch (e) {}
    showPowerDialog(radioLabel() + ' is in standby', [
      'The transceiver is switched off for remote control: the network link is up, ' +
      'but there is no receive, transmit or CAT until it is woken up.',
      'Wake it up now?'
    ], [['Not now', 'topbar-pwr-btn-quiet'], ['Wake up', '', function () { requestPower('on'); }]]);
  }

  function requestPower(state) {
    powerError = '';
    fetch('/cmd', {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'},
                   body: JSON.stringify({type: 'power', state: state})})
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) powerError = POWER_REFUSALS[d && d.error] || 'The interface refused the request.';
        });
      })
      .catch(function () { powerError = 'The interface did not answer.'; })
      .then(function () {
        if (powerError) { powerPanelOpen = true; render(); }
        followFast(40000);
      });
  }

  // Follow an operation at 1 s rather than the usual 5 s.
  function followFast(ms) {
    powerFastUntil = Math.max(powerFastUntil, Date.now() + ms);
    if (!powerFastTimer) powerFastTimer = window.setInterval(function () {
      if (Date.now() > powerFastUntil) {
        window.clearInterval(powerFastTimer);
        powerFastTimer = null;
        return;
      }
      fetchLocal();
    }, 1000);
    fetchLocal();
  }

  function onPowerClick() {
    powerPanelOpen = !powerPanelOpen;
    if (powerPanelOpen) gpsPanelOpen = false;
    else powerError = '';
    render();
  }

  function onGpsClick() {
    gpsPanelOpen = !gpsPanelOpen;
    if (gpsPanelOpen) powerPanelOpen = false;
    if (gpsPanelOpen) fetchGps();
    render();
  }

  // Open panels of the current render: [panel, icon wrap, 'left'|'right'].
  var floating = [];

  // Under the icon, flush with its left (power) or right (GPS) edge, kept on
  // screen. Runs after the whole segment is built: the bar is right-aligned,
  // so every item appended after the icon moves it.
  function placePanels() {
    floating.forEach(function (item) {
      var panel = item[0], rect = item[1].getBoundingClientRect();
      var width = panel.offsetWidth, room = document.documentElement.clientWidth;
      var left = item[2] === 'left' ? rect.left : rect.right - width;
      panel.style.left = Math.max(8, Math.min(left, room - width - 8)) + 'px';
      panel.style.top = (rect.bottom + 7) + 'px';
    });
  }

  // Where panels and the dialog live. <body>, except on the DATA pages:
  // lan-gate.js hides every child of <body> but .site-topbar and <main> while
  // it checks the radio (and for good when there is none), which would hide
  // them too. .site-topbar there carries no z-index, overflow or transform,
  // so a fixed child still stacks against the whole page.
  function overlayHost() {
    return (el && el.closest && el.closest('.site-topbar')) || document.body;
  }

  function floatPanel(panel, wrap, align) {
    var style = window.getComputedStyle(el);
    panel.classList.add('topbar-float');
    panel.style.fontFamily = style.fontFamily;
    panel.style.letterSpacing = style.letterSpacing;
    overlayHost().appendChild(panel);
    floating.push([panel, wrap, align]);
  }

  function render() {
    if (!el || (localRev === null && !offline)) return;
    floating.forEach(function (item) { item[0].remove(); });
    floating = [];
    renderSegment();
    placePanels();
  }

  function renderSegment() {
    el.innerHTML = '';

    if (offline || radioPower === null) powerPanelOpen = false;
    if (!offline && radioPower !== null) {
      var busy = powerOp === 'wake' || powerOp === 'standby' || powerOp === 'shutdown';
      var pwrWrap = document.createElement('span');
      pwrWrap.className = 'topbar-pwr-wrap';
      var pwr = document.createElement('button');
      pwr.type = 'button';
      pwr.className = 'topbar-pwr' + (radioPower === 'on' ? ' topbar-pwr-on' : '') +
        (radioPower === 'standby' ? ' topbar-pwr-standby' : '') + (busy ? ' topbar-pwr-busy' : '');
      pwr.innerHTML = POWER_ICON;
      pwr.title = 'Radio power: ' + powerStatusText() + ' \u2014 click for wake / standby / power off';
      pwr.setAttribute('aria-label', pwr.title);
      pwr.setAttribute('aria-expanded', powerPanelOpen ? 'true' : 'false');
      pwr.addEventListener('click', onPowerClick);
      pwrWrap.appendChild(pwr);
      if (powerPanelOpen) floatPanel(powerPanel(), pwrWrap, 'left');
      el.appendChild(pwrWrap);
      if (scrState !== null && radioPower === 'on') {
        var scr = document.createElement('button');
        scr.type = 'button';
        var scrBusy = scrState === 'dimming' || scrState === 'restoring';
        if (scrState === 'qrplog') scr.setAttribute('aria-disabled', 'true');
        scr.className = 'topbar-pwr topbar-scr' + (screenWantsDark() ? ' topbar-scr-dark' : '') +
          (scrState === 'failed' || scrError ? ' topbar-scr-failed' : '') + (scrBusy ? ' topbar-pwr-busy' : '');
        scr.innerHTML = SCREEN_ICON;
        scr.title = screenTitle();
        scr.setAttribute('aria-label', scr.title);
        scr.setAttribute('aria-pressed', screenWantsDark() ? 'true' : 'false');
        scr.addEventListener('click', onScreenClick);
        el.appendChild(scr);
      }
      var pwrSep = document.createElement('span');
      pwrSep.className = 'topbar-fw-sep';
      pwrSep.textContent = '|';
      el.appendChild(pwrSep);
    }

    var gps = offline ? null : gpsStatus();
    if (!gps) gpsPanelOpen = false;
    if (gps) {
      var gpsWrap = document.createElement('span');
      gpsWrap.className = 'topbar-gps-wrap';
      var gpsSpan = document.createElement('span');
      gpsSpan.className = gps.cls + ' topbar-gps-btn';
      gpsSpan.textContent = gps.text;
      gpsSpan.title = gps.title + ' — click for details';
      gpsSpan.setAttribute('role', 'button');
      gpsSpan.addEventListener('click', onGpsClick);
      gpsWrap.appendChild(gpsSpan);
      if (gpsPanelOpen) floatPanel(gpsPanel(), gpsWrap, 'right');
      el.appendChild(gpsWrap);
      var gpsSep = document.createElement('span');
      gpsSep.className = 'topbar-fw-sep';
      gpsSep.textContent = '|';
      el.appendChild(gpsSep);
    }

    var rssi = document.createElement('span');
    var rssiShown = true;
    if (offline) {
      rssi.className = 'topbar-esp-offline';
      rssi.textContent = '⚠ OFFLINE';
      rssi.title = 'Page lost connection to the interface';
    } else if (hostName !== null) {
      // Labelled ("RPI -48 dBm") so it is never read as the ESP32's figure.
      // Nothing at all when the host is wired, a hotspot or not associated.
      var hostWord = hostName === 'RPI' ? 'Raspberry Pi' : 'computer';
      var hasRssi = hostRssi !== null && hostRssi > -999;
      if (hasRssi) {
        rssi.className = 'topbar-wifi-rssi' + (hostRssi <= -70 ? ' topbar-wifi-rssi-bad' : '');
        rssi.title = 'WiFi signal of the ' + hostWord + ' running WIFILT (not an ESP32)';
      }
      if (fsUnlocked) {
        // The label on its own (wired Pi: no dBm) so the warning never hides.
        var lbl = document.createElement('span');
        lbl.className = 'topbar-host-unlocked';
        lbl.textContent = hostName;
        lbl.title = 'UNLOCKED: the ' + hostWord + '\u2019s SD card is writable, so a power cut ' +
          'can damage the system.' +
          (fsLockNext ? ' It locks itself at the next reboot.'
                      : ' Lock it in a console: sudo fslock lock (it reboots).') +
          ' Locked, the SD card is read-only and the settings live on the USB data card.' +
          ' Unlock only for maintenance: sudo fslock unlock.';
        rssi.appendChild(lbl);
        if (hasRssi) rssi.appendChild(document.createTextNode(' ' + hostRssi + ' dBm'));
      } else if (hasRssi) {
        rssi.textContent = hostName + ' ' + hostRssi + ' dBm';
      } else {
        rssiShown = false;
      }
    } else {
      rssi.className = 'topbar-wifi-rssi';
      if (wifiRssi !== null && wifiRssi > -999) {
        rssi.textContent = wifiRssi + ' dBm';
        if (wifiRssi <= -70) {
          rssi.className += ' topbar-wifi-rssi-bad';
        }
      } else {
        rssi.textContent = '-- dBm';
      }
    }
    if (rssiShown) el.appendChild(rssi);
    if (vpnText && !offline) {
      var vpn = document.createElement('a');
      vpn.href = '/setup#vpnSection';
      vpn.className = 'topbar-vpn' + (vpnBad ? ' topbar-vpn-bad' : '');
      vpn.textContent = vpnText;
      vpn.title = vpnTitle;
      el.appendChild(vpn);
      rssiShown = true;   // the separator below follows it
    }

    // WIFILT on a clock of its own (page TIME, native/platform/clock.h): said
    // everywhere, because every time on the page then differs from the system's.
    var clock = window.WifiltClock && WifiltClock.on && WifiltClock.info.source === 'app' ? WifiltClock.info : null;
    if (clock && !offline) {
      var clk = document.createElement('a');
      clk.href = '/time.html';
      clk.className = 'topbar-clock';
      clk.textContent = 'UTC ' + clock.station;
      clk.title = 'All times here come from the time signal ' + clock.station + ', not from the system clock. Click for the page TIME.';
      el.appendChild(clk);
      rssiShown = true;
    }

    if (localRev === null) return;

    if (rssiShown) {
      var sep = document.createElement('span');
      sep.className = 'topbar-fw-sep';
      sep.textContent = '|';
      el.appendChild(sep);
    }

    // With the native updater the link goes to the update wizard (same tab);
    // otherwise to the web installer / download page, as on the ESP32.
    // 'android': the app updates itself, the pages have no wizard to offer.
    var wizard = updMode !== null && updMode !== 'manual' && updMode !== 'android';
    var newRev = wizard ? updRev : remoteRev;
    var a = document.createElement('a');
    a.href      = wizard ? UPDATE_URL : FLASHER_URL;
    if (!wizard) { a.target = '_blank'; a.rel = 'noopener'; }
    a.className = 'fw-version-link';
    var hasUpdate = newRev !== null && versionNewer(newRev, localRev);
    a.title     = wizard ? (hasUpdate ? 'New version available — open the update wizard' : 'Update wizard')
                         : (hasUpdate ? 'New firmware available — click to open web installer'
                                      : 'Open web installer');
    a.textContent = 'FW ' + localRev;
    if (appBridge) { a.title = 'Updates'; a.addEventListener('click', openAppUpdate); }
    el.appendChild(a);
    if (wizard && (updState === 'running' || updState === 'offline')) {
      var busy = document.createElement('a');
      busy.href      = UPDATE_URL;
      busy.className = 'fw-update-link';
      busy.title     = 'An update is running — open the update wizard';
      busy.textContent = ' UPDATING ' + updPct + ' %';
      el.appendChild(busy);
    } else if (hasUpdate) {
      var upd = document.createElement('a');
      upd.href      = wizard ? UPDATE_URL : FLASHER_URL;
      if (!wizard) { upd.target = '_blank'; upd.rel = 'noopener'; }
      upd.className = 'fw-update-link';
      upd.title     = a.title;
      upd.textContent = ' → ' + newRev + ' ' + (appNote || '▲');
      if (appBridge) upd.addEventListener('click', openAppUpdate);
      el.appendChild(upd);
    }
    if (wizard && hasUpdate) maybeShowBanner(newRev);
  }

  // Once per new REV, a small dismissable note at the bottom of the page. The
  // dismissal is remembered per browser; a newer REV shows it again.
  var bannerShown = false;
  function maybeShowBanner(rev) {
    if (bannerShown || location.pathname === UPDATE_URL) return;
    var seen = null;
    try { seen = window.localStorage.getItem(BANNER_KEY); } catch (e) { seen = null; }
    if (seen === String(rev)) return;
    bannerShown = true;
    var b = document.createElement('div');
    b.className = 'upd-banner';
    b.setAttribute('role', 'status');
    var t = document.createElement('span');
    t.textContent = 'WIFILT ' + rev + ' is available (you have ' + localRev + ').';
    var go = document.createElement('a');
    go.href = UPDATE_URL;
    go.textContent = 'Update…';
    var later = document.createElement('button');
    later.type = 'button';
    later.textContent = 'Later';
    later.addEventListener('click', function () {
      try { window.localStorage.setItem(BANNER_KEY, String(rev)); } catch (e) { /* private mode */ }
      b.remove();
    });
    b.appendChild(t); b.appendChild(go); b.appendChild(later);
    document.body.appendChild(b);
  }

  // Native only: asked once at load, then every 10 minutes -- or every 3 s
  // while an update runs, so the topbar percentage moves.
  var updTimer = null;
  function fetchUpdateInfo() {
    window.clearTimeout(updTimer);
    fetch('/update/info', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (d) {
        var u = d && d.updater;
        if (!u) { updMode = null; return; }
        updMode  = u.mode || 'manual';
        var ck = u.check;
        updRev   = ck && ck.rev && !ck.error
          ? (ck.version ? String(ck.version)
                        : String(ck.rev) + (Number(ck.build) > 0 ? '.' + Number(ck.build) : ''))
          : null;
        updState = u.state || 'idle';
        updPct   = Number(u.pct) || 0;
        fsUnlocked = u.lockable === true && u.locked === false;
        fsLockNext = u.lockNext === true;
        render();
      })
      .catch(function () {})
      .finally(function () {
        var busy = updState === 'running' || updState === 'offline';
        updTimer = window.setTimeout(fetchUpdateInfo, busy ? 3000 : 600000);
      });
  }

  // Native Linux only: once a minute. A 404 (Windows, or an older build)
  // switches it off for this page.
  var vpnTimer = null;
  function fetchVpnInfo() {
    window.clearTimeout(vpnTimer);
    fetch('/vpn/status', { cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) { vpnAvail = false; throw new Error('none'); }
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      })
      .then(function (v) {
        vpnAvail = true;
        // at == 0: wifilt has not asked the edge yet (it just started) --
        // unknown, not lost; ask again shortly instead of showing red.
        if (v && !v.at) { vpnText = ''; window.clearTimeout(vpnTimer); vpnTimer = window.setTimeout(fetchVpnInfo, 5000); return; }
        var on = v && v.paired && v.enabled && v.mode !== 'manual';
        var lost = on && (!v.sn || Number(v.sn.age) > 60);
        var peers = on && Array.isArray(v.peers) ? v.peers.length : 0;
        vpnText = on ? (lost ? 'VPN ✕' : 'VPN · ' + peers) : '';
        vpnBad = !!lost;
        vpnTitle = !on ? '' : lost
          ? 'Remote access: the supernode does not answer -- open SETUP → Remote access'
          : 'Remote access: in the VPN as ' + (v.ip || '?') + ', ' + peers + ' other device' +
            (peers === 1 ? '' : 's') + ' -- open SETUP → Remote access';
        render();
      })
      .catch(function () {})
      .finally(function () {
        if (vpnAvail !== false) vpnTimer = window.setTimeout(fetchVpnInfo, 60000);
      });
  }

  // log-manager.js calls this instead of writing el.textContent directly
  window.setFwRev = function (rev) {
    localRev = String(rev);
    render();
  };

  window.setWifiRssi = function (rssi) {
    var n = Number(rssi);
    wifiRssi = Number.isFinite(n) ? n : null;
    render();
  };

  function fetchLocal() {
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? window.setTimeout(function () { ctrl.abort(); }, FETCH_TIMEOUT) : null;
    fetch(qrplogHold() ? '/state?scrhold=1' : '/state',
          ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      })
      .then(function (d) {
        failCount = 0;
        var wasOffline = offline;
        offline = false;
        if (d && d.fwRev) {
          localRev = String(d.fwRev);
        }
        if (d && d.wifiRssi !== undefined) {
          var n = Number(d.wifiRssi);
          wifiRssi = Number.isFinite(n) ? n : null;
        }
        if (d && typeof d.hostName === 'string') {
          // Back after OFFLINE (a reboot, e.g. fslock lock/unlock): the lock
          // state may have changed.
          if ((hostName === null && updMode === null) || wasOffline) fetchUpdateInfo();
          if (hostName === null && vpnAvail === null) fetchVpnInfo();
          hostName = d.hostName;
          var h = Number(d.hostRssi);
          hostRssi = Number.isFinite(h) ? h : null;
        } else {
          hostName = null; hostRssi = null;
        }
        if (d && d.bdSupported !== undefined) {
          bdSupported = d.bdSupported === true;
          renderHardwareNavigation();
        }
        if (d && typeof d.radioName === 'string') radioName = d.radioName;
        if (d && typeof d.radioPower === 'string') {
          radioPower = d.radioPower;
          pwrCtl = d.pwrCtl === true;
          powerOp = typeof d.powerOp === 'string' ? d.powerOp : '';
        } else {
          radioPower = null; pwrCtl = false; powerOp = '';
        }
        scrState = d && typeof d.scr === 'string' ? d.scr : null;
        if (scrState === 'dark' || scrState === 'normal') scrWant = scrState;
        if (d && typeof d.gpsGrid === 'string') {
          gpsGrid = d.gpsGrid;
          gpsFixAgeMs = Number.isFinite(Number(d.gpsFixAgeMs)) ? Number(d.gpsFixAgeMs) : null;
          gpsSel = Number.isFinite(Number(d.gpsSel)) ? Number(d.gpsSel) : null;
        } else {
          gpsGrid = null; gpsFixAgeMs = null; gpsSel = null;
        }
        // An open panel follows the firmware's own 5 s GPS poll -- speed and
        // course move while you watch, at the pace they actually update.
        if (gpsPanelOpen) fetchGps();
        render();
        maybeAskWake();
      })
      .catch(function () {
        failCount++;
        if (failCount >= OFFLINE_AFTER && !offline) {
          offline = true;
          render();
        }
      })
      .finally(function () {
        if (timer !== null) window.clearTimeout(timer);
      });
  }

  function openAppUpdate(event) {
    event.preventDefault();
    appBridge.postMessage('{"t":"update","open":true}');
  }

  function fetchRemote() {
    if (appBridge) {
      window.addEventListener('wifilt-update', function () {
        var u = window.wifiltUpdate || {};
        remoteRev = u.version || null;
        appNote   = u.note || '';
        render();
      });
      appBridge.postMessage('{"t":"update"}');
      return;
    }
    fetch(MANIFEST_URL)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.version) {
          remoteRev = String(d.version);
          render();
        }
      })
      .catch(function () {});
  }

  // One button for the page row and one for the DATA modes under it. The links
  // themselves stay where they are: addon-tabs.js and the pages add to them.
  function phoneMenus() {
    var navs = document.querySelectorAll('nav.tabs, nav.subtabs');
    Array.prototype.forEach.call(navs, function (nav) {
      var pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'nav-pick';
      pick.textContent = '\u2630';
      pick.setAttribute('aria-label', nav.getAttribute('aria-label') + ' menu');
      function open(on) {
        nav.classList.toggle('nav-open', on);
        pick.setAttribute('aria-expanded', String(on));
      }
      open(false);
      nav.classList.add('nav-menu');
      nav.insertBefore(pick, nav.querySelector('a.tab, a.subtab'));
      document.addEventListener('click', function (event) {
        if (event.target.closest && event.target.closest('.nav-pick')) open(!nav.classList.contains('nav-open'));
        else open(false);
      });
    });
    // The modes have no row of their own on a phone: the page's tab names the mode.
    var mode = document.querySelector('.subtab-active'), page = document.querySelector('.site-topbar .tab-active');
    if (mode && page) page.setAttribute('data-mode', mode.textContent.replace(/(Call)?-ICOM$/, ''));
  }

  function init() {
    el = document.getElementById('topbarFw');
    if (!el) return;
    injectStyles();
    phoneMenus();
    renderHardwareNavigation();
    // Outside click closes the panel, like the About panel behind the logo.
    // closest() and not contains(): the toggle re-renders the bar synchronously,
    // so by the time this bubbles up the clicked span is detached -- closest()
    // still walks its detached ancestors and recognises it as ours.
    document.addEventListener('click', function (event) {
      if (!gpsPanelOpen && !powerPanelOpen) return;
      if (event.target.closest &&
          event.target.closest('.topbar-gps-wrap, .topbar-pwr-wrap, .topbar-float')) return;
      gpsPanelOpen = false;
      powerPanelOpen = false;
      powerError = '';
      render();
    });

    var dataRev = el.getAttribute('data-rev');
    if (dataRev) {
      localRev = String(dataRev);
      render();
    } else {
      fetchLocal();
    }
    // A fixed panel does not follow its icon by itself.
    window.addEventListener('resize', placePanels);
    window.addEventListener('scroll', placePanels, true);
    window.setInterval(fetchLocal, 5000);
    // Back to QRPlog: hold the screen normal now, not at the next poll.
    if (location.pathname === '/log.html')
      document.addEventListener('visibilitychange', function () { if (qrplogHold()) fetchLocal(); });
    fetchRemote();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
