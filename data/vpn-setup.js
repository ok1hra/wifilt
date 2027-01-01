// SETUP -> Remote access: reach this station from anywhere over the internet,
// without a public IP address -- an encrypted n2n VPN through the supernode on
// remoteqth.com (SOFTWARE.md "Remote access", docs/vpn-n2n-implementace.md).
//
// Native Linux only: setup.html loads this when /setup-data.json reports
// caps.vpn, and tools/prepare-spiffs-tree.sh keeps it off the box. All state is
// the device's (/vpn/status, polled while the section is open); the page keeps
// none of it, so two browsers never disagree.
(function () {
  'use strict';

  var section = document.getElementById('vpnSection');
  if (!section || section.dataset.ready) return;
  section.dataset.ready = '1';

  var POLL_OPEN_MS = 1500;
  var POLL_CLOSED_MS = 15000;

  var st = null;            // last /vpn/status
  // The manual on GitHub follows main, i.e. describes the newest version.
  var MANUAL = 'https://github.com/ok1hra/wifilt/blob/main/SOFTWARE.md#19-remote-access-over-the-internet-pc-and-raspberry-pi';
  var codeInfo = null;      // /vpn/code once revealed
  var pollTimer = null;
  var actionBusy = false;

  // ---- skeleton (static text only; device data always goes in as text) -------

  section.innerHTML =
    '<summary class="setup-section-title">Remote access ' +
      '<span class="setup-local-badge" title="Stored on this computer (vpn.json in its configuration directory). ' +
      'Part of Download config: the backup file then gives access to the station.">config</span>' +
      '<span id="vpnSummaryState" class="vpn-summary-state"></span></summary>' +
    '<div class="setup-section-body">' +
      '<p class="setup-hint">Reach this station from anywhere over the internet, even when it has no public IP ' +
        'address: an encrypted n2n VPN through the supernode on remoteqth.com. Another computer running wifilt ' +
        '(Linux) joins with the same pairing code and opens this station by its VPN address. The supernode only ' +
        'passes the traffic on; the key that encrypts it is known only to your devices. ' +
        '<a href="' + MANUAL + '" target="_blank" rel="noopener">How to connect, step by step &#8599;</a></p>' +
      '<p class="setup-note" id="vpnManual" hidden></p>' +
      '<div id="vpnInstall" hidden>' +
        '<p class="setup-note" id="vpnInstallText"></p>' +
        '<div class="unattended-actions"><button type="button" id="vpnInstallBtn">INSTALL n2n</button></div>' +
      '</div>' +
      '<div id="vpnPair" hidden>' +
        '<p class="setup-hint">Not paired yet. On the first device create a new network: it gets a pairing code. ' +
          'Every further device joins with that code.</p>' +
        '<div class="unattended-actions"><button type="button" id="vpnCreateBtn">CREATE NEW NETWORK</button></div>' +
        '<label>Pairing code' +
          '<div class="input-with-tip">' +
            '<input type="text" id="vpnJoinCode" spellcheck="false" autocomplete="off" ' +
              'placeholder="WL-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-X">' +
            '<button type="button" id="vpnJoinBtn" class="use-ip-btn">JOIN</button>' +
            '<span class="help-tip" data-tip="The code shown on a device that is already in the network (SETUP → Remote access). ' +
              'Lower case, spaces and a missing WL- are fine; a typo is caught by its last character.">?</span>' +
          '</div>' +
        '</label>' +
      '</div>' +
      '<div id="vpnPaired" hidden>' +
        '<dl class="unattended-grid" id="vpnGrid"></dl>' +
        '<label class="checkbox-row"><input type="checkbox" id="vpnEnabled"> Connected to the VPN' +
          '<span class="help-tip" data-tip="Off keeps the pairing code but stops the VPN on this computer. ' +
          'The VPN is its own service: it keeps running while wifilt restarts or updates.">?</span></label>' +
        '<label>Device name' +
          '<div class="input-with-tip">' +
            '<input type="text" id="vpnDesc" maxlength="15" spellcheck="false" autocomplete="off">' +
            '<button type="button" id="vpnDescBtn" class="use-ip-btn">SAVE</button>' +
            '<span class="help-tip" data-tip="How this computer is listed on the other devices, up to 15 of A-Z 0-9 / . _ -. ' +
              'The supernode derives the VPN address from it, so a new name also means a new address.">?</span>' +
          '</div>' +
        '</label>' +
        '<label>Pairing code' +
          '<div class="input-with-tip">' +
            '<input type="password" id="vpnCode" readonly spellcheck="false" autocomplete="off" value="••••••••••••">' +
            '<button type="button" id="vpnCodeShow" class="use-ip-btn" title="Show / hide the code">SHOW</button>' +
            '<button type="button" id="vpnCodeCopy" class="use-ip-btn">COPY</button>' +
            '<button type="button" id="vpnCodeQr" class="use-ip-btn">QR</button>' +
            '<span class="help-tip" data-tip="Enter this code on another device to bring it into this network. ' +
              'Anyone with the code can reach this station: keep it like a password.">?</span>' +
          '</div>' +
        '</label>' +
        '<div id="vpnQr" class="vpn-qr" hidden></div>' +
        '<div class="trxnet-devices">' +
          '<div class="trxnet-devices-head">Devices in this VPN <span class="trxnet-devices-live">live</span></div>' +
          '<table class="vpn-peers" id="vpnPeers"><tbody></tbody></table>' +
          '<p class="setup-hint" id="vpnNoPeers">No other device is connected right now.</p>' +
        '</div>' +
        '<div class="unattended-actions"><button type="button" id="vpnExportBtn">EXPORT CONNECTION SHEET (.html)</button>' +
          '<span class="help-tip" data-tip="Downloads one HTML file with everything another device needs to join: ' +
            'the pairing code and its QR, the VPN addresses, the supernode, community and key, and the steps for ' +
            'WIFILT, a Linux computer without WIFILT and hin2n on Android. Opens in any browser, offline. ' +
            'Anyone with the file can reach this station: keep it like a password.">?</span></div>' +
        '<details class="vpn-advanced"><summary>Advanced</summary>' +
          '<label>Supernode' +
            '<div class="input-with-tip">' +
              '<input type="text" id="vpnSupernode" spellcheck="false" autocomplete="off" placeholder="remoteqth.com:82">' +
              '<button type="button" id="vpnSupernodeBtn" class="use-ip-btn">SAVE</button>' +
              '<span class="help-tip" data-tip="host:port of the n2n 3 supernode. Every device of the network must use the same one. ' +
                'Empty = remoteqth.com:82.">?</span>' +
            '</div>' +
          '</label>' +
          '<p class="setup-hint">For another n2n 3 client (hin2n on Android, an edge on any computer) -- shown with the code. ' +
            'The edge for a Linux computer without wifilt is on the ' +
            '<a href="https://ok1hra.github.io/wifilt/#n2n" target="_blank" rel="noopener">download page &#8599;</a>, ' +
            'the steps in the <a href="' + MANUAL + '" target="_blank" rel="noopener">manual &#8599;</a>.</p>' +
          '<dl class="unattended-grid" id="vpnClientGrid"></dl>' +
        '</details>' +
        '<div class="unattended-actions"><button type="button" id="vpnLeaveBtn">LEAVE NETWORK</button></div>' +
      '</div>' +
      '<p class="setup-note" id="vpnHelper" hidden></p>' +
      '<pre class="unattended-log" id="vpnLog" hidden></pre>' +
      '<p class="setup-note unattended-bad" id="vpnError" hidden></p>' +
    '</div>';

  var style = document.createElement('style');
  style.textContent =
    '.vpn-summary-state{margin-left:8px;font-size:var(--fs-xs);font-weight:700;letter-spacing:.03em}' +
    '.vpn-summary-state.on{color:var(--accent,#0a0)}.vpn-summary-state.bad{color:var(--red)}' +
    '.vpn-peers{width:100%;border-collapse:collapse;font-size:var(--fs-md);margin:.25rem 0}' +
    '.vpn-peers td{padding:.15rem .4rem;border-bottom:1px solid rgba(127,127,127,.2);font-variant-numeric:tabular-nums}' +
    '.vpn-qr{margin:.5rem 0;background:var(--panel2);padding:var(--s3);display:inline-block}' +
    '.vpn-advanced{margin:.5rem 0}.vpn-advanced summary{cursor:pointer;opacity:.8}' +
    '@media (prefers-color-scheme: dark){.vpn-summary-state.bad{color:var(--red)}}';
  document.head.appendChild(style);
  section.hidden = false;

  function $(id) { return document.getElementById(id); }

  // ---- talking to the device ------------------------------------------------------

  function getJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function postJson(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
        return d;
      });
    });
  }

  function showError(text) {
    var e = $('vpnError');
    e.textContent = text || '';
    e.hidden = !text;
  }

  function act(promise) {
    actionBusy = true;
    showError('');
    return promise
      .then(function (d) { return d; })
      .catch(function (err) { showError(err.message || String(err)); throw err; })
      .finally(function () {
        actionBusy = false;
        poll(true);
      });
  }

  // ---- what the state means ---------------------------------------------------

  function stateOf(s) {
    if (!s) return { text: '', cls: '' };
    if (s.mode === 'manual') return { text: 'NOT INSTALLED', cls: '' };
    if (!s.paired) return { text: 'NOT PAIRED', cls: '' };
    if (!s.enabled) return { text: 'OFF', cls: '' };
    if (s.mode === 'no-n2n') return { text: 'n2n MISSING', cls: 'bad' };
    if (s.edgeError) return { text: 'ERROR', cls: 'bad' };
    if (!s.at) return { text: 'STARTING', cls: '' };
    // No answer from the edge's management port: with supernode-assigned
    // addresses the edge serves it only once a supernode has answered (until
    // then it waits in its bootstrap loop, without wlvpn0) -- so this is the
    // state of a supernode out of reach (UDP to port 82 blocked), not a start.
    if (!s.edge || !s.sn) return { text: 'CONNECTING', cls: '' };
    if (Number(s.sn.age) > 60) return { text: 'SUPERNODE LOST', cls: 'bad' };
    var n = Array.isArray(s.peers) ? s.peers.length : 0;
    return { text: 'CONNECTED · ' + n + (n === 1 ? ' device' : ' devices'), cls: 'on' };
  }

  function ago(sec) {
    sec = Number(sec);
    if (!isFinite(sec) || sec < 0) return '?';
    if (sec < 90) return sec + ' s ago';
    if (sec < 5400) return Math.round(sec / 60) + ' min ago';
    return Math.round(sec / 3600) + ' h ago';
  }

  function gridRow(dl, name, value, bad) {
    var dt = document.createElement('dt');
    dt.textContent = name;
    var dd = document.createElement('dd');
    dd.textContent = value;
    if (bad) dd.className = 'unattended-bad';
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  // ---- render -------------------------------------------------------------------

  function render(s) {
    st = s;
    var state = stateOf(s);
    var sum = $('vpnSummaryState');
    sum.textContent = state.text;
    sum.className = 'vpn-summary-state ' + state.cls;

    var manual = s.mode === 'manual';
    $('vpnManual').hidden = !manual;
    $('vpnManual').textContent = manual
      ? 'Remote access needs the VPN service: ' + (s.reason || 'install wifilt with sudo ./install.sh') + '.'
      : '';

    var noN2n = s.mode === 'no-n2n';
    $('vpnInstall').hidden = !noN2n;
    if (noN2n) {
      $('vpnInstallText').textContent = s.locked
        ? 'n2n 3.1.1 is not installed, and this system is locked (power-loss protection), so nothing can be ' +
          'installed now. Unlock it and run the Raspberry Pi installer (wifilt-pi-setup) with its vpn step.'
        : 'n2n 3.1.1 is not installed on this computer yet. INSTALL puts in the copy built for this release of ' +
          'WIFILT, or, where that does not run, builds it from source (github.com/ntop/n2n, tag 3.1.1, checked) -- ' +
          'that needs the internet and takes a few minutes on a Raspberry Pi.';
      $('vpnInstallBtn').hidden = !!s.locked;
    }

    $('vpnPair').hidden = manual || s.paired;
    $('vpnPaired').hidden = !s.paired;

    if (s.paired) {
      var grid = $('vpnGrid');
      grid.textContent = '';
      gridRow(grid, 'State', state.text + (s.edgeError ? ' -- ' + s.edgeError : ''), state.cls === 'bad');
      gridRow(grid, 'This device', s.desc || '?');
      gridRow(grid, 'VPN address', s.ip ? s.ip.replace(/\/\d+$/, '') : '(none yet)');
      gridRow(grid, 'Supernode', s.supernode + (s.sn ? ' -- answered ' + ago(s.sn.age)
                                                      : s.enabled && s.at ? ' -- no answer yet' : ''),
              s.enabled && s.sn && Number(s.sn.age) > 60);
      if (s.viaVpn) gridRow(grid, 'This page', 'is connected through this VPN', false);

      var en = $('vpnEnabled');
      if (document.activeElement !== en && !actionBusy) en.checked = !!s.enabled;
      var desc = $('vpnDesc');
      if (document.activeElement !== desc && !desc.dataset.dirty) desc.value = s.desc || '';
      var sn = $('vpnSupernode');
      if (document.activeElement !== sn && !sn.dataset.dirty) sn.value = s.supernode || '';

      var body = $('vpnPeers').tBodies[0];
      body.textContent = '';
      var peers = Array.isArray(s.peers) ? s.peers : [];
      peers.forEach(function (p) {
        var tr = document.createElement('tr');
        var ip = String(p.ip || '').replace(/\/\d+$/, '');
        [p.desc || '(no name yet)', ip || '?', p.mode === 'p2p' ? 'direct' : 'via supernode', ago(p.age)].forEach(function (t) {
          var td = document.createElement('td');
          td.textContent = t;
          tr.appendChild(td);
        });
        var td = document.createElement('td');
        if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
          var a = document.createElement('a');
          a.href = 'http://' + ip + '/';
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = 'open ↗';
          td.appendChild(a);
        }
        tr.appendChild(td);
        body.appendChild(tr);
      });
      $('vpnNoPeers').hidden = peers.length > 0;
    }

    renderHelper(s.helper);

    if (location.hash === '#vpnSection' && !section.dataset.revealed) {
      section.dataset.revealed = '1';
      section.open = true;
      section.scrollIntoView({ block: 'start' });
    }
  }

  // The root helper's last action: a running install shows its progress, a
  // failure or an undone change stays visible, a success only briefly.
  function renderHelper(h) {
    var p = $('vpnHelper'), log = $('vpnLog');
    p.hidden = true;
    log.hidden = true;
    if (!h || !h.state || h.state === 'idle') return;
    var age = Date.now() / 1000 - Number(h.ts || 0);
    var text = '', bad = false;
    if (h.state === 'running') {
      text = 'Working: ' + (h.msg || h.phase || '…');
    } else if (h.state === 'reverted') {
      text = 'Your last change was undone and the previous settings are back: ' + (h.error || h.msg) + '.';
      bad = true;
    } else if (h.state === 'failed') {
      text = (h.msg || 'Failed') + ': ' + (h.error || '') ;
      bad = true;
    } else if (h.state === 'done' && age < 120) {
      text = h.msg || 'Done';
    }
    if (bad && age > 3600) return;   // an old failure is not news
    if (!text) return;
    p.textContent = text;
    p.className = 'setup-note' + (bad ? ' unattended-bad' : '');
    p.hidden = false;
    if (h.action === 'install' && Array.isArray(h.log) && h.log.length && (h.state === 'running' || bad)) {
      log.textContent = h.log.join('\n');
      log.hidden = false;
      log.scrollTop = log.scrollHeight;
    }
  }

  function renderCode() {
    var shown = !!codeInfo;
    var input = $('vpnCode');
    input.type = shown ? 'text' : 'password';
    input.value = shown ? codeInfo.code : '••••••••••••';
    $('vpnCodeShow').textContent = shown ? 'HIDE' : 'SHOW';
    var g = $('vpnClientGrid');
    g.textContent = '';
    if (shown) {
      gridRow(g, 'Supernode', codeInfo.supernode);
      gridRow(g, 'Community', codeInfo.community);
      gridRow(g, 'Key', codeInfo.key);
      gridRow(g, 'Encryption', codeInfo.cipher + ' (-A4)');
      gridRow(g, 'IP address', 'from the supernode (DHCP/auto)');
    } else {
      gridRow(g, 'Code', 'press SHOW next to the pairing code');
    }
  }

  // ---- polling ------------------------------------------------------------------

  function poll(now) {
    window.clearTimeout(pollTimer);
    var run = function () {
      getJson('/vpn/status')
        .then(render)
        .catch(function () {})
        .finally(function () {
          pollTimer = window.setTimeout(run, section.open ? POLL_OPEN_MS : POLL_CLOSED_MS);
        });
    };
    if (now) run();
    else pollTimer = window.setTimeout(run, section.open ? POLL_OPEN_MS : POLL_CLOSED_MS);
  }
  section.addEventListener('toggle', function () { if (section.open) poll(true); });

  // ---- actions ------------------------------------------------------------------

  function viaVpnConfirm(text) {
    if (!st || !st.viaVpn) return true;
    return window.confirm('This page is connected through this VPN. ' + text);
  }

  $('vpnInstallBtn').addEventListener('click', function () {
    act(postJson('/vpn/install'));
  });

  $('vpnCreateBtn').addEventListener('click', function () {
    act(postJson('/vpn/pair', { action: 'new' })).then(function (d) {
      codeInfo = null;
      return getJson('/vpn/code').then(function (c) { codeInfo = c; renderCode(); });
    }).catch(function () {});
  });

  $('vpnJoinBtn').addEventListener('click', function () {
    var code = $('vpnJoinCode').value.trim();
    if (!code) { showError('Enter the pairing code from a device that is already in the network.'); return; }
    act(postJson('/vpn/pair', { action: 'join', code: code })).then(function () {
      $('vpnJoinCode').value = '';
    }).catch(function () {});
  });

  $('vpnEnabled').addEventListener('change', function (e) {
    var on = e.target.checked;
    if (!on && !viaVpnConfirm('Switching it off cuts this page off; the station stays reachable from its own ' +
                              'network only. Switch it off?')) {
      e.target.checked = true;
      return;
    }
    act(postJson('/vpn/set', { enabled: on })).catch(function () { e.target.checked = !on; });
  });

  ['vpnDesc', 'vpnSupernode'].forEach(function (id) {
    $(id).addEventListener('input', function () { $(id).dataset.dirty = '1'; });
  });

  $('vpnDescBtn').addEventListener('click', function () {
    var desc = $('vpnDesc').value.trim().toUpperCase();
    if (!viaVpnConfirm('A new name gives this device a new VPN address, so this page loses its connection; ' +
                       'the device list on your other computer shows the new one. Rename it?')) return;
    act(postJson('/vpn/set', { desc: desc })).then(function () { delete $('vpnDesc').dataset.dirty; })
      .catch(function () {});
  });

  $('vpnSupernodeBtn').addEventListener('click', function () {
    var sn = $('vpnSupernode').value.trim();
    if (!viaVpnConfirm('If this device cannot reach you through the new supernode within two minutes, ' +
                       'the previous one comes back by itself. Change it?')) return;
    act(postJson('/vpn/set', { supernode: sn })).then(function () { delete $('vpnSupernode').dataset.dirty; })
      .catch(function () {});
  });

  $('vpnLeaveBtn').addEventListener('click', function () {
    var text = st && st.viaVpn
      ? 'This page is connected through this VPN: leaving cuts it off for good, and the station can then be ' +
        'paired again only from its own network. Leave the network?'
      : 'Leave this network? This device forgets the pairing code; your other devices keep it.';
    if (!window.confirm(text)) return;
    codeInfo = null;
    renderCode();
    act(postJson('/vpn/leave')).catch(function () {});
  });

  $('vpnCodeShow').addEventListener('click', function () {
    if (codeInfo) { codeInfo = null; renderCode(); $('vpnQr').hidden = true; return; }
    getJson('/vpn/code').then(function (c) { codeInfo = c.code ? c : null; renderCode(); })
      .catch(function (err) { showError(err.message); });
  });

  function withCode(fn) {
    if (codeInfo) { fn(codeInfo.code); return; }
    getJson('/vpn/code').then(function (c) {
      if (!c.code) return;
      codeInfo = c;
      renderCode();
      fn(c.code);
    }).catch(function (err) { showError(err.message); });
  }

  // navigator.clipboard needs a secure context, and http://station is not one.
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(function () {});
      return;
    }
    var t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    try { document.execCommand('copy'); } catch (e) { /* the code stays visible to copy by hand */ }
    t.remove();
  }

  $('vpnCodeCopy').addEventListener('click', function () {
    withCode(function (code) {
      copyText(code);
      var b = $('vpnCodeCopy');
      b.textContent = 'COPIED';
      window.setTimeout(function () { b.textContent = 'COPY'; }, 1500);
    });
  });

  // The same encoder the AP hand-off screen loads on demand.
  function qrInto(el, text) {
    el.textContent = '';
    var draw = function () {
      if (window.QRCode) new window.QRCode(el, { text: text, width: 168, height: 168 });
    };
    if (window.QRCode) { draw(); return; }
    var s = document.createElement('script');
    s.src = '/qrcode.min.js';
    s.onload = draw;
    s.onerror = function () { el.hidden = true; };
    document.head.appendChild(s);
  }

  // ---- connection sheet (.html export) ---------------------------------------
  // One self-contained file: no script, no external resource, so it opens the
  // same offline, on a phone or printed. Every device value goes in escaped.

  function escHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // the pairing code as a PNG data URL ('' when the encoder is not there)
  function qrDataUrl(text) {
    return new Promise(function (resolve) {
      var done = function () {
        try {
          var box = document.createElement('div');
          new window.QRCode(box, { text: text, width: 220, height: 220 });
          var c = box.querySelector('canvas');
          resolve(c ? c.toDataURL('image/png') : '');
        } catch (e) { resolve(''); }
      };
      if (window.QRCode) { done(); return; }
      var sc = document.createElement('script');
      sc.src = '/qrcode.min.js';
      sc.onload = done;
      sc.onerror = function () { resolve(''); };
      document.head.appendChild(sc);
    });
  }

  function sheetHtml(c, s, qr) {
    var e = escHtml;
    var ip = s && s.ip ? s.ip.replace(/\/\d+$/, '') : '';
    var desc = (s && s.desc) || '';
    var host = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) || !location.hostname
      ? 'wifilt-pi.local' : location.hostname;
    var now = new Date();
    var stamp = now.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
    var peers = (s && Array.isArray(s.peers)) ? s.peers : [];
    var sn = c.supernode || 'remoteqth.com:82';
    var row = function (k, v, mono) {
      return '<tr><th>' + e(k) + '</th><td' + (mono ? ' class="m"' : '') + '>' + v + '</td></tr>';
    };
    var peerRows = peers.map(function (p) {
      var pip = String(p.ip || '').replace(/\/\d+$/, '');
      return '<tr><td>' + e(p.desc || '(no name yet)') + '</td><td class="m">' + e(pip || '?') + '</td><td>' +
        (/^\d+\.\d+\.\d+\.\d+$/.test(pip) ? '<a href="http://' + e(pip) + '/">http://' + e(pip) + '/</a>' : '') +
        '</td></tr>';
    }).join('');
    var edgeCmd = 'sudo N2N_KEY=' + c.key + ' /usr/local/sbin/edge -d wlvpn0 -c ' + c.community +
      ' -l ' + sn + ' -A4 -I LAPTOP -f';
    return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>WIFILT remote access — ' + e(desc || 'station') + '</title><style>' +
      'body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:860px;margin:var(--s6) auto;padding:0 var(--s5);color:var(--text);background:var(--panel2)}' +
      'h1{font-size:1.5em;margin:.2em 0}h2{font-size:1.15em;margin:1.6em 0 .4em;border-bottom:2px solid var(--accent-line);padding-bottom:.15em}' +
      'table{border-collapse:collapse;width:100%;margin:.4em 0}th,td{text-align:left;padding:.3em .5em;border-bottom:1px solid var(--line);vertical-align:top}' +
      'th{width:11em;font-weight:600;color:var(--dim)}.m,code,pre{font-family:var(--font-mono)"Liberation Mono",monospace}' +
      '.m{word-break:break-all}pre{background:var(--panel2);border:1px solid var(--line);padding:.6em .8em;overflow-x:auto;white-space:pre-wrap;word-break:break-all;font-size:var(--fs-md)}' +
      '.warn{background:var(--panel2);border:1px solid var(--amber);padding:.6em .8em;border-radius:var(--r-md)}' +
      '.code{font-size:1.25em;font-weight:700;letter-spacing:.03em}.qr{float:right;margin:0 0 var(--s3) var(--s5);text-align:center;font-size:var(--fs-sm);color:var(--dim)}' +
      '.qr img{display:block;width:180px;height:180px;image-rendering:pixelated}ol li{margin:.25em 0}small{color:var(--dim)}' +
      '@media print{body{margin:0}a{color:inherit}}' +
      '</style></head><body>' +
      '<h1>WIFILT remote access</h1>' +
      '<p><small>Connection sheet of the VPN of <b>' + e(desc || '?') + '</b>, exported ' + e(stamp) +
        ' from ' + e(location.host) + '.</small></p>' +
      '<p class="warn"><b>Keep this file like a password.</b> Whoever has the pairing code or the key below can reach ' +
        'the station, and its web interface has no password of its own. Do not e-mail it unencrypted or post it anywhere. ' +
        'To shut out a leaked code: LEAVE NETWORK on every device and create a new network.</p>' +

      '<h2>1. The network</h2>' +
      (qr ? '<div class="qr"><img alt="QR code of the pairing code" src="' + qr + '">pairing code</div>' : '') +
      '<table>' +
        row('Pairing code', '<span class="code m">' + e(c.code) + '</span>') +
        row('This station', e(desc || '?')) +
        row('Its VPN address', ip ? '<span class="m">' + e(ip) + '</span> &rarr; <a href="http://' + e(ip) + '/">http://' +
          e(ip) + '/</a>' : 'not assigned yet (the VPN was not connected at export time)') +
        row('Supernode', e(sn), true) +
        row('Community', e(c.community), true) +
        row('Key', e(c.key), true) +
        row('Encryption', e(c.cipher || 'ChaCha20') + ' (edge option <code>-A4</code>)') +
        row('IP address', 'given by the supernode (automatic, derived from the device name)') +
        row('n2n version', '3 (tested 3.1.1); Debian\'s own n2n package is version 1 and does not work') +
      '</table>' +
      (peerRows ? '<p>Other devices connected at export time:</p><table><tr><th>Device</th><th>VPN address</th><th>Web</th></tr>' +
        peerRows + '</table>' : '') +
      '<p><small>The VPN address comes from the device name and stays the same until the device is renamed.</small></p>' +

      '<h2>2. Another computer with WIFILT (Linux PC or Raspberry Pi)</h2>' +
      '<ol><li>Install WIFILT with <code>sudo ./install.sh</code> (a Raspberry Pi: <code>curl -fsSL https://ok1hra.github.io/wifilt/pi-setup | bash</code>). ' +
        'It brings n2n 3.1.1 along.</li>' +
        '<li>Open its web page &rarr; <b>SETUP &rarr; Remote access</b>.</li>' +
        '<li>Paste the pairing code above into <b>Pairing code</b> and press <b>JOIN</b>.</li>' +
        '<li>Within seconds <b>Devices in this VPN</b> lists ' + e(desc || 'the station') +
        '; <b>open &#8599;</b> opens its web interface.</li></ol>' +
      '<p><small>Without the web page: <code>wifilt --vpn-pair ' + e(c.code) + ' --vpn-enable --vpn-desc NAME</code> ' +
        '(as the user WIFILT runs as), or for a new Raspberry Pi: ' +
        '<code>curl -fsSL https://ok1hra.github.io/wifilt/pi-setup | PI_SETUP_VPN_CODE=' + e(c.code) + ' bash</code></small></p>' +

      '<h2>3. A Linux computer without WIFILT</h2>' +
      '<p>Download the n2n edge built for WIFILT from <a href="https://ok1hra.github.io/wifilt/#n2n">ok1hra.github.io/wifilt/#n2n</a> ' +
        '(<a href="https://ok1hra.github.io/wifilt/n2n-edge-3.1.1-linux-x86_64.tar.gz">x86-64</a>, ' +
        '<a href="https://ok1hra.github.io/wifilt/n2n-edge-3.1.1-linux-arm64.tar.gz">ARM64</a>; glibc 2.34 or newer), then:</p>' +
      '<pre>tar xzf n2n-edge-3.1.1-linux-x86_64.tar.gz\n' +
        'sudo install -m 0755 n2n-edge-3.1.1-linux-x86_64/edge /usr/local/sbin/edge\n' + e(edgeCmd) + '</pre>' +
      '<p>Replace <code>LAPTOP</code> with a name of this computer (1–15 of A–Z 0–9 / . _ -, different from every other device: ' +
        'the supernode derives the address from it). <code>-f</code> keeps the edge in the terminal, Ctrl+C stops it. ' +
        'Then open <a href="http://' + e(ip || '10.x.y.z') + '/">http://' + e(ip || '10.x.y.z') + '/</a>. ' +
        'An n2n built by hand needs version 3.1.1, <code>./configure --enable-pthread</code> and <code>PREFIX=/usr/local</code>.</p>' +

      '<h2>4. Android: hin2n</h2>' +
      '<p>Install <b>hin2n</b> and add a setting with:</p><table>' +
        row('N2N version', 'v3') +
        row('Supernode', e(sn), true) +
        row('Community', e(c.community), true) +
        row('Encryption', e(c.cipher || 'ChaCha20')) +
        row('Key', e(c.key), true) +
        row('IP address', 'from the supernode (DHCP / automatic)') +
        row('Device description', 'a name of the phone, e.g. PHONE (unique in the network)') +
      '</table><p>Connect, then open ' + (ip ? '<span class="m">http://' + e(ip) + '/</span>' : 'the station\'s VPN address') +
        ' in the phone\'s browser.</p>' +

      '<h2>5. A name instead of the address</h2>' +
      '<p><code>.local</code> names do not cross the VPN (multicast DNS). One line in <code>/etc/hosts</code> of the laptop ' +
        '(Windows: <code>C:\\Windows\\System32\\drivers\\etc\\hosts</code>) gives the station its home name back, ' +
        'and the browser then shows the same QSO log at home and away:</p>' +
      '<pre>' + e(ip || '10.x.y.z') + '   ' + e(host) + '</pre>' +
      '<p><small>While the line is there the name goes through the VPN at home too; with the edge stopped comment it out.</small></p>' +

      '<h2>6. When it does not connect</h2><table>' +
        row('CONNECTING', 'the supernode has not answered: the device must be able to send UDP to port ' +
          e(sn.split(':').pop()) + ' of ' + e(sn.split(':')[0]) + ' (some guest Wi-Fi and company networks block it)') +
        row('SUPERNODE LOST', 'no answer from the supernode for over a minute; the devices cannot meet until it is back') +
        row('n2n MISSING', '<code>/usr/local/sbin/edge</code> is not there: SETUP &rarr; Remote access &rarr; INSTALL n2n') +
        row('via supernode', 'no direct path between the two routers; it works, only slower') +
        row('Windows', 'the Windows build of WIFILT has no remote access; use a Linux computer or a phone') +
      '</table>' +
      '<p><small>The manual: <a href="' + e(MANUAL) + '">' + e(MANUAL) + '</a></small></p>' +
      '</body></html>\n';
  }

  $('vpnExportBtn').addEventListener('click', function () {
    var btn = $('vpnExportBtn');
    showError('');
    Promise.all([getJson('/vpn/code'), getJson('/vpn/status')]).then(function (r) {
      var c = r[0], s = r[1];
      if (!c.code) throw new Error('this device is not paired');
      return qrDataUrl(c.code).then(function (qr) {
        var blob = new Blob([sheetHtml(c, s, qr)], { type: 'text/html;charset=utf-8' });
        var name = 'wifilt-vpn-' + String(s.desc || 'station').toLowerCase().replace(/[^a-z0-9._-]+/g, '-') + '-' +
          new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.html';
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
        btn.textContent = 'DOWNLOADED';
        window.setTimeout(function () { btn.textContent = 'EXPORT CONNECTION SHEET (.html)'; }, 2000);
      });
    }).catch(function (err) { showError('Export: ' + (err.message || err)); });
  });

  $('vpnCodeQr').addEventListener('click', function () {
    var box = $('vpnQr');
    if (!box.hidden) { box.hidden = true; box.textContent = ''; return; }
    withCode(function (code) { box.hidden = false; qrInto(box, code); });
  });

  renderCode();
  poll(true);
})();
