'use strict';
/**
 * log-manager.js — contest log creation, selection, export (CSV + ADIF)
 * Depends on: log-db.js (LogDB)
 */

(function (global) {

  // ── Helpers ────────────────────────────────────────────────────────────────

  function todayYyyymmdd() {
    const d = new Date();
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  // ── State ──────────────────────────────────────────────────────────────────

  let _activeLog    = null;   // current log object
  let _onLogChanged = null;   // callback(log) when active log changes

  function getActiveLog()        { return _activeLog; }
  function onLogChanged(handler) { _onLogChanged = handler; }

  function _notifyChange() {
    window._logSettings = _activeLog;   // make available to log.js / dxcc lookup
    if (_onLogChanged) _onLogChanged(_activeLog);
  }

  // ── Activate a log ─────────────────────────────────────────────────────────

  // opts.restored marks the startup path (restoreActiveLog below), which runs
  // through here exactly like a deliberate log switch does. The TX serial offset
  // has to tell the two apart: it is always tied to one specific log, so
  // switching logs must drop it -- but an F5 mid-contest must not, or the next
  // macro would silently go out with the log's own running number again.
  function activateLog(log, opts) {
    const previous = _activeLog;
    const switched = !(opts && opts.restored) &&
                     (!previous || !log || previous.id !== log.id);
    _activeLog = log;
    // Clearing both sides keeps one invariant true: no log record anywhere
    // carries an enabled offset unless it is the open log and it was switched on
    // during this sitting. Clearing only the incoming log would leave the one
    // just left claiming an offset it is no longer operating under -- invisible
    // until an export or a second tab reads that record. The base is left alone
    // either way, so reopening the log offers it prefilled.
    [previous, log].forEach(rec => {
      if (switched && rec && rec.txSerialEnabled) {
        rec.txSerialEnabled = false;
        LogDB.updateLog(rec).catch(() => {});
      }
    });
    LogDB.setSetting('activeLogId', log ? log.id : null).catch(() => {});
    _notifyChange();
  }

  // ── Restore last active log on startup ────────────────────────────────────

  function restoreActiveLog() {
    return LogDB.getAllSettings().then(cfg => {
      const id = cfg.activeLogId;
      if (!id) return null;
      return LogDB.getLog(id).then(log => {
        if (log) activateLog(log, { restored: true });
        return log;
      });
    });
  }

  // ── Increment QSO number in active log ────────────────────────────────────

  function bumpQsoNumber() {
    if (!_activeLog) return Promise.resolve(null);
    _activeLog.nextQsoNumber++;
    return LogDB.updateLog(_activeLog);
  }

  // ── CSV export ─────────────────────────────────────────────────────────────
  //
  // The rows themselves come from log-export.js, which the GitHub Pages log
  // viewer inlines as well -- one mapping, two pages. What stays here is the
  // file around them: which log, in what order, and what it is called.

  // The DXCC columns as the journal shows them (shownDxcc(): a stored country
  // the current table disagrees with is replaced), not as stored.
  function exportCsv(logObj) {
    return LogDB.getQsosForLog(logObj.id).then(qsos => {
      qsos.sort((a,b) => a.qsoNumber - b.qsoNumber);
      return LogExport.csvFromQsos(qsos.map(q => Object.assign({}, q, { dxcc: shownDxcc(q, logObj) })));
    });
  }

  function downloadCsv(logObj) {
    exportCsv(logObj).then(csv => {
      const date = logObj.createdAtUtc.slice(0, 10);
      const name = date + '-' + logObj.contestName.replace(/[^A-Z0-9]/gi, '') + '.csv';
      _triggerDownload(csv, name, 'text/csv;charset=utf-8;');
    });
  }

  // ── ADIF export ────────────────────────────────────────────────────────────

  function exportAdif(logObj) {
    return LogDB.getQsosForLog(logObj.id).then(qsos => {
      qsos.sort((a,b) => a.qsoNumber - b.qsoNumber);
      return LogExport.adifFromQsos(qsos, () => logObj);
    });
  }

  function downloadAdif(logObj) {
    exportAdif(logObj).then(adif => {
      const date = logObj.createdAtUtc.slice(0, 10);
      const name = date + '-' + logObj.contestName.replace(/[^A-Z0-9]/gi,'') + '.adi';
      _triggerDownload(adif, name, 'text/plain;charset=utf-8;');
    });
  }

  // ── Cabrillo export ────────────────────────────────────────────────────────

  function exportCabrillo(logObj) {
    return LogDB.getQsosForLog(logObj.id).then(qsos => {
      qsos.sort((a,b) => a.qsoNumber - b.qsoNumber);
      return LogExport.cabrilloFromQsos(qsos, logObj, { myZone: myCqZone(logObj) });
    });
  }

  // No BOM: contest robots read the first line as the START-OF-LOG tag and a
  // BOM in front of it gets the whole file rejected.
  function downloadCabrillo(logObj) {
    exportCabrillo(logObj).then(cab => {
      const date = logObj.createdAtUtc.slice(0, 10);
      const name = date + '-' + logObj.contestName.replace(/[^A-Z0-9]/gi,'') + '.log';
      _triggerDownload(cab, name, 'text/plain;charset=utf-8;', { bom: false });
    });
  }

  function _triggerDownload(content, filename, mime, opts) {
    const bom  = !(opts && opts.bom === false);
    const blob = new Blob([(bom ? '\ufeff' : '') + content], { type: mime });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
  }

  // ── Storage info popup (shared, created once) ─────────────────────────────

  function _ensureStoragePopup() {
    if (document.getElementById('lmStorageInfoPopup')) return;
    const d = document.createElement('div');
    d.className = 'si-popup';
    d.id = 'lmStorageInfoPopup';
    d.innerHTML = `
      <p class="si-popup-head">Storage info <button class="si-popup-close" id="lmSiClose">✕</button></p>
      <div class="si-section">
        <p class="si-h">Usage &amp; quota — where to look</p>
        <div class="si-row"><span class="si-browser">Chrome / Edge</span><span>DevTools <kbd>F12</kbd> → Application → Storage — shows exact usage and quota for this origin.</span></div>
        <div class="si-row"><span class="si-browser">Firefox</span><span>Address bar: <code>about:storage</code> — lists all origins with size. Or DevTools <kbd>F12</kbd> → Storage → IndexedDB.</span></div>
        <div class="si-row"><span class="si-browser">Safari</span><span>Develop → Web Inspector → Storage. (Enable Develop menu in Preferences → Advanced.)</span></div>
      </div>
      <div class="si-section">
        <p class="si-h">Persistent storage — protection from auto-eviction</p>
        <div class="si-row"><span class="si-browser">Chrome / Edge</span><span>Granted automatically when you bookmark this page or install it as a PWA (⋮ → "Install app"). No action usually needed.</span></div>
        <div class="si-row"><span class="si-browser">Firefox</span><span>Settings → Privacy &amp; Security → Cookies and Site Data → Manage Data → find this origin → check "Persist". Requires HTTPS.</span></div>
        <div class="si-row"><span class="si-browser">Safari</span><span>Managed automatically by the browser; explicit requests from code are not supported.</span></div>
      </div>
      <p class="si-note">This app runs over plain HTTP, so the Storage API (requires HTTPS) is unavailable to JavaScript. Desktop browsers rarely evict IndexedDB data unless the disk is critically full — especially for bookmarked pages.</p>`;
    document.body.appendChild(d);
    document.getElementById('lmSiClose').addEventListener('click', e => {
      e.stopPropagation();
      d.classList.remove('si-open');
    });
    document.addEventListener('click', e => {
      if (!d.contains(e.target)) d.classList.remove('si-open');
    });
  }

  // ── First-time disclaimer ─────────────────────────────────────────────────

  const DISCLAIMER_KEY = 'log-disclaimer-acked';

  function showDisclaimerIfNeeded() {
    if (localStorage.getItem(DISCLAIMER_KEY)) return;
    if (document.getElementById('logDisclaimer')) return;
    const overlay = document.createElement('div');
    overlay.id = 'logDisclaimer';
    overlay.className = 'ld-overlay';
    overlay.innerHTML = `
      <div class="ld-box">
        <span class="ld-title">Log stored in your browser</span>
        <div class="ld-body">
          <p>Your contest log is stored in this browser's IndexedDB — not on the ESP32 or any server.</p>
          <p>Keep in mind:</p>
          <ul>
            <li>Clearing browser data or site storage <strong>deletes your log permanently</strong></li>
            <li>A different browser or device sees an <strong>empty log</strong></li>
            <li>This app runs over HTTP, so the browser may not guarantee persistent storage</li>
          </ul>
          <p class="ld-backup">Back up regularly: set up <strong>GIT LOG SYNC</strong> (⚙ next to it at the bottom right), or go to <a href="/datasync" target="_blank">LOGSYNC → Backup / Restore</a> and export a JSON file after each session.</p>
        </div>
        <div class="ld-footer">
          <label class="ld-check-label">
            <input type="checkbox" id="logDisclaimerCheck">
            I understand and I have noted the backup recommendation
          </label>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    document.getElementById('logDisclaimerCheck').addEventListener('change', function () {
      if (!this.checked) return;
      localStorage.setItem(DISCLAIMER_KEY, '1');
      overlay.remove();
    });
  }

  // ── Log manager modal UI ───────────────────────────────────────────────────

  let _allLogs   = [];
  let _allCounts = [];
  let _allStats  = null;
  let _delAllTimer = null;

  function buildModal() {
    const el = document.createElement('div');
    el.id        = 'logMgrModal';
    el.className = 'lm-modal lm-hidden';
    el.innerHTML = `
      <div class="lm-box">
        <div class="lm-header">
          <span class="lm-title">QRPLog</span>
          <button class="lm-close" id="lmClose" type="button">✕</button>
        </div>

        <div class="lm-body">
        <section class="lm-section" id="lmListSection">
          <div class="lm-list-header">
            <span class="lm-section-title" style="margin:0">Saved logs</span>
            <span class="lm-search-wrap">
              <input id="lmSearch" class="lm-search" type="search" placeholder="filter…" autocomplete="off" spellcheck="false">
              <button id="lmSearchClear" class="lm-search-clear" type="button" title="Clear filter" hidden>✕</button>
            </span>
          </div>
          <div id="lmLogList" class="lm-log-list"></div>
          <div class="lm-del-all-row">
            <button id="lmDeleteAll" class="lm-btn lm-btn-sm lm-btn-del" type="button">Delete all</button>
          </div>
        </section>

        <section class="lm-section">
          <div class="lm-section-title" id="lmFormTitle">New log</div>
          <form id="lmNewForm" class="lm-form" autocomplete="off">
            <label class="lm-row">
              <span>Contest</span>
              <input id="lmContest" maxlength="40" placeholder="CQWW" required>
            </label>
            <label class="lm-row">
              <span>My call</span>
              <input id="lmMyCall" maxlength="16" placeholder="OK1ABC" required>
            </label>
            <div class="lm-row">
              <span>Exchange <button type="button" class="lm-help-btn" id="lmExchHelpBtn" title="Exchange type help">?</button></span>
              <select id="lmExchType" class="lm-row-select">
                <option value="">NONE</option>
                <option value="NR">NR</option>
                <option value="NRUTC">NR+UTC</option>
                <option value="NRLOC">NR+LOC (6m and up)</option>
                <option value="STATIC">STATIC</option>
                <option value="NRTXT">NR+TEXT</option>
                <option value="CQZ">CQ ZONE</option>
                <option value="LOC4">GRID4</option>
              </select>
            </div>
            <div class="lm-exch-note" id="lmExchNote" hidden></div>
            <div class="lm-row" id="lmStaticRow" style="display:none">
              <span id="lmExchStaticLabel">Exch value</span>
              <input id="lmExchStatic" maxlength="30" placeholder="e.g. SK1, 14, A">
            </div>
            <div class="lm-row lm-row-check">
              <span>Report</span>
              <label class="lm-check-wrap">
                <input type="checkbox" id="lmSendRst" checked>
                <span class="lm-check-text">Send RST in front of the exchange &nbsp;(off: BARTG Sprint, NAQP, Makrothen)</span>
              </label>
            </div>
            <div class="lm-row" id="lmExchPreviewRow">
              <span class="lm-preview-label">Preview</span>
              <span class="lm-exch-preview" id="lmExchPreviewText">— no exchange —</span>
            </div>
            <label class="lm-row">
              <span>My locator</span>
              <input id="lmLoc" maxlength="6" placeholder="JO70FD">
            </label>
            <label class="lm-row">
              <span>Start QSO#</span>
              <input id="lmStartNr" type="number" min="1" value="1">
            </label>
            <div class="lm-row lm-row-check">
              <span>CW numbers</span>
              <label class="lm-check-wrap">
                <input type="checkbox" id="lmCwAbbrev" checked>
                <span class="lm-check-text">CW abbreviation &mdash; 0&rarr;T, 9&rarr;N &nbsp;(e.g. 001&rarr;TT1, 599&rarr;5NN)</span>
              </label>
            </div>
            <div class="lm-actions">
              <span id="lmFormStatus" class="lm-form-status"></span>
              <button type="button" class="lm-btn" id="lmEditCancel" hidden>Cancel</button>
              <button type="submit" class="lm-btn lm-btn-primary" id="lmFormSubmit">Create &amp; activate</button>
            </div>
          </form>
        </section>
        </div>
      </div>
    `;
    document.body.appendChild(el);

    document.getElementById('lmClose').addEventListener('click', closeModal);
    el.addEventListener('click', e => { if (e.target === el) closeModal(); });
    document.getElementById('lmNewForm').addEventListener('submit', onNewFormSubmit);
    document.getElementById('lmLogList').addEventListener('click', onLogListClick);
    document.getElementById('lmSearch').addEventListener('input', applyFilter);
    document.getElementById('lmSearchClear').addEventListener('click', () => {
      const inp = document.getElementById('lmSearch');
      inp.value = '';
      applyFilter();
      inp.focus();
    });
    document.getElementById('lmDeleteAll').addEventListener('click', onDeleteAll);

    // uppercase fields
    ['lmContest','lmMyCall','lmExchStatic','lmLoc'].forEach(id => {
      const inp = document.getElementById(id);
      if (!inp) return;
      inp.addEventListener('input', () => {
        const pos = inp.selectionStart;
        inp.value = inp.value.toUpperCase();
        inp.setSelectionRange(pos, pos);
      });
    });

    // A new log starts as the station the interface says it is. Still editable:
    // a contest entry, a /P outing or a guest operator are all legitimate
    // reasons for one log to carry a different call -- but nobody should have to
    // retype their own callsign on a device that already knows it.
    if (window.StationIdentity) {
      window.StationIdentity.read().then(station => {
        if (!station) return;
        const call = document.getElementById('lmMyCall');
        const loc  = document.getElementById('lmLoc');
        if (call && !call.value.trim() && station.call) call.value = station.call;
        if (loc && !loc.value.trim() && station.grid) loc.value = station.grid;
        _onExchTypeChange();        // the CQ zone placeholder follows the call
      }).catch(() => {});
    }

    document.getElementById('lmEditCancel').addEventListener('click', () => _setFormMode(null));
    document.getElementById('lmExchType').addEventListener('change', _onExchTypeChange);
    document.getElementById('lmExchStatic').addEventListener('input', () => {
      _updateExchPreview();
      _updateExchNote();
    });
    document.getElementById('lmLoc').addEventListener('input', _updateExchPreview);
    document.getElementById('lmCwAbbrev').addEventListener('change', _updateExchPreview);
    document.getElementById('lmSendRst').addEventListener('change', () => {
      _updateExchPreview();
      _updateExchNote();
    });
    document.getElementById('lmMyCall').addEventListener('input', _onExchTypeChange);
    document.getElementById('lmExchHelpBtn').addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      _ensureExchHelpPopup();
      document.getElementById('lmExchHelpPopup').classList.toggle('si-open');
    });
    _updateExchPreview();

    return el;
  }

  // ── Edit mode ──────────────────────────────────────────────────────────────
  // The "New log" form doubles as the editor: the exchange select, its STATIC
  // row, the help popup and the live preview are fiddly enough that a second
  // copy would be two things to keep in step forever. Only four fields are
  // editable -- the call and the running number deliberately are not -- so the
  // rest of the form is hidden while editing.

  let _editingLogId = null;   // null = the form creates a new log

  function _formRowOf(id) {
    const el = document.getElementById(id);
    return el ? el.closest('.lm-row') : null;
  }

  function _setFormMode(log) {
    _editingLogId = log ? log.id : null;
    const editing = !!log;

    const title  = document.getElementById('lmFormTitle');
    const submit = document.getElementById('lmFormSubmit');
    const cancel = document.getElementById('lmEditCancel');
    const call   = document.getElementById('lmMyCall');
    const status = document.getElementById('lmFormStatus');

    if (title)  title.textContent  = editing ? 'Edit log' : 'New log';
    if (submit) submit.textContent = editing ? 'Save changes' : 'Create & activate';
    if (cancel) cancel.hidden      = !editing;
    if (status) status.textContent = '';
    _disarmRenameConfirm();

    // My call and the running number stay out of the editor. Hiding a field that
    // carries `required` is not enough: the browser refuses to submit a form
    // whose invalid control cannot be focused, and does it silently from the
    // page's point of view -- Save would simply stop working. The attribute has
    // to come off with the row and go back on with it.
    [_formRowOf('lmMyCall'), _formRowOf('lmStartNr')].forEach(row => {
      if (row) row.style.display = editing ? 'none' : '';
    });
    if (call) {
      if (editing) call.removeAttribute('required');
      else         call.setAttribute('required', '');
    }

    if (editing) {
      document.getElementById('lmContest').value = log.contestName || '';
      document.getElementById('lmLoc').value     = log.myLocator   || '';
      // undefined counts as on, the same rule the macro engine applies
      document.getElementById('lmCwAbbrev').checked = log.cwAbbrev !== false;

      // Inverse of the submit handler (LogExport.parseExchange/encodeExchange):
      // the record holds a type name, a prefixed type with its text, or the
      // static text itself -- 'STATIC' is never stored.
      const spec = LogExport.parseExchange(log.defaultExchange);
      document.getElementById('lmExchType').value   = spec.type;
      document.getElementById('lmExchStatic').value = spec.text;
      document.getElementById('lmSendRst').checked  = !log.exchNoRst;
      _onExchTypeChange();          // unfolds the text row and redraws the preview
      document.getElementById('lmContest').focus();
    } else {
      const form = document.getElementById('lmNewForm');
      if (form) form.reset();
      _onExchTypeChange();
    }
    _updateExchNote();
  }

  // How many QSOs the log being edited already holds. renderLogList() has
  // counted them already, so this costs no database round trip.
  function _editingQsoCount() {
    const i = _allLogs.findIndex(l => l && l.id === _editingLogId);
    return i < 0 ? 0 : (_allCounts[i] || 0);
  }

  // Changing the exchange on a log that already has QSOs leaves it carrying two
  // formats. That is usually the whole point of the edit, so this only says so
  // -- it never blocks the save.
  function _updateExchNote() {
    const note = document.getElementById('lmExchNote');
    if (!note) return;
    const log = _editingLogId ? _allLogs.find(l => l && l.id === _editingLogId) : null;
    if (!log) { note.hidden = true; return; }

    const next   = _formExchange();
    const noRst  = !document.getElementById('lmSendRst').checked;
    const count  = _editingQsoCount();

    if ((next === (log.defaultExchange || '') && noRst === !!log.exchNoRst) || count === 0) {
      note.hidden = true;
      return;
    }
    note.textContent = '\u25b2 ' + count + ' QSO already logged with the old format (' +
                       _exchDisplayLabel(log.defaultExchange) + ')';
    note.hidden = false;
  }

  // ── Exchange type helpers ──────────────────────────────────────────────────

  function _exchDisplayLabel(de, noRst) {
    const spec = LogExport.parseExchange(de);
    const label = spec.type === ''      ? 'NONE'
                : spec.type === 'NRUTC' ? 'NR+UTC'
                : spec.type === 'NRLOC' ? 'NR+LOC'
                : spec.type === 'NRTXT' ? 'NR+' + spec.text
                : spec.type === 'CQZ'   ? 'CQZ' + (spec.text ? ' ' + spec.text : '')
                : spec.type === 'LOC4'  ? 'GRID4'
                : spec.type === 'STATIC' ? spec.text
                : spec.type;
    return noRst && spec.type !== '' ? label + ' (no RST)' : label;
  }

  // The exchange the form describes, as the log record stores it.
  function _formExchange() {
    return LogExport.encodeExchange(document.getElementById('lmExchType').value,
                                    document.getElementById('lmExchStatic').value);
  }

  const _myCqZone = call => cqZoneOfCall(call);   // log.js, by macroCtx()

  // The call the form's exchange belongs to: the log being edited keeps its
  // own (the field is hidden then), a new one takes what is typed.
  function _formCall() {
    const log = _editingLogId ? _allLogs.find(l => l && l.id === _editingLogId) : null;
    return log ? (log.stationCall || '') : document.getElementById('lmMyCall').value.trim();
  }

  const _EXCH_TEXT_ROW = {
    STATIC: { label: 'Exch value', ph: 'e.g. SK1, 14, A' },
    NRTXT:  { label: 'Text after NR', ph: 'e.g. 15 (VOLTA zone), M, TRC' },
    CQZ:    { label: 'Zone', ph: '' },        // placeholder: the automatic zone
  };

  function _onExchTypeChange() {
    const type = document.getElementById('lmExchType').value;
    const row  = document.getElementById('lmStaticRow');
    const cfg  = _EXCH_TEXT_ROW[type];
    if (row) row.style.display = cfg ? '' : 'none';
    if (cfg) {
      document.getElementById('lmExchStaticLabel').textContent = cfg.label;
      document.getElementById('lmExchStatic').placeholder = type === 'CQZ'
        ? (_myCqZone(_formCall()) || 'zone') + ' (auto)'
        : cfg.ph;
    }
    _updateExchPreview();
    _updateExchNote();
  }

  function _cwNum(n, abbrev) {
    const s = String(n).padStart(3, '0');
    if (!abbrev) return s;
    return s.replace(/0/g, 'T').replace(/9/g, 'N');
  }

  function _updateExchPreview() {
    const typeEl    = document.getElementById('lmExchType');
    const locEl     = document.getElementById('lmLoc');
    const staticEl  = document.getElementById('lmExchStatic');
    const abbrevEl  = document.getElementById('lmCwAbbrev');
    const previewEl = document.getElementById('lmExchPreviewText');
    if (!typeEl || !previewEl) return;

    const type   = typeEl.value;
    const loc    = locEl    ? locEl.value.trim()    : '';
    const stat   = staticEl ? staticEl.value.trim() : '';
    const abbrev = abbrevEl ? abbrevEl.checked       : true;
    const sendRstEl = document.getElementById('lmSendRst');
    const noRst  = sendRstEl ? !sendRstEl.checked : false;
    // With the report off the preview starts at the exchange itself; a single
    // leading space left by the empty report is trimmed below.
    const rst    = noRst ? '' : (abbrev ? '5NN' : '599');
    const nr     = _cwNum(1, abbrev);
    let text = '';
    let warn = false;

    if (!type) {
      text = '— no exchange —';
    } else if (type === 'NR') {
      text = rst + ' ' + nr;
    } else if (type === 'NRUTC') {
      const d    = new Date();
      const hhmm = String(d.getUTCHours()).padStart(2,'0') + String(d.getUTCMinutes()).padStart(2,'0');
      text = rst + ' ' + nr + '-' + hhmm;
    } else if (type === 'NRLOC') {
      if (!loc) { text = rst + ' ' + nr + ' ⚠ set locator'; warn = true; }
      else       { text = rst + ' ' + nr + ' ' + loc; }
    } else if (type === 'STATIC') {
      if (!stat) { text = rst + ' ⚠ enter exchange'; warn = true; }
      else        { text = rst + ' ' + stat; }
    } else if (type === 'NRTXT') {
      if (!stat) { text = rst + ' ' + nr + ' ⚠ enter text'; warn = true; }
      else        { text = rst + ' ' + nr + ' ' + stat; }
    } else if (type === 'CQZ') {
      const z = stat || _myCqZone(_formCall());
      if (!z) { text = rst + ' ⚠ zone unknown — enter it'; warn = true; }
      else     { text = rst + ' ' + z; }
    } else if (type === 'LOC4') {
      if (loc.length < 4) { text = rst + ' ⚠ set locator'; warn = true; }
      else                { text = rst + ' ' + loc.slice(0, 4).toUpperCase(); }
    }
    text = text.trim();

    previewEl.textContent = text;
    previewEl.classList.toggle('lm-exch-preview-warn', warn);
  }

  function _ensureExchHelpPopup() {
    if (document.getElementById('lmExchHelpPopup')) return;
    const d = document.createElement('div');
    d.className = 'si-popup lm-exch-help-popup';
    d.id = 'lmExchHelpPopup';
    d.innerHTML = `
      <p class="si-popup-head">Exchange type <button class="si-popup-close" id="lmExchHelpClose">&#x2715;</button></p>
      <dl class="lm-exch-help-list">
        <dt>NONE</dt>
        <dd>No exchange code is sent. Suitable for expedition-style operation or casual QSOs.</dd>
        <dt>NR</dt>
        <dd>A sequential QSO number is sent (001, 002, …). Standard for most HF contests.</dd>
        <dt>NR+UTC</dt>
        <dd>Sequential number plus current UTC time (e.g. 001-1430). Used in some RTTY contests (e.g. NRAU, Baltic).</dd>
        <dt>NR+LOC <small>(6m and up)</small></dt>
        <dd>Sequential number plus your Maidenhead locator (e.g. 001 JO70FD). Standard for VHF/UHF contests. Locator is taken from the <em>My locator</em> field.</dd>
        <dt>STATIC</dt>
        <dd>A fixed text you define (e.g. zone, district, region, age). Used in contests where the exchange does not change between QSOs (JARL: age, IG-RY: year licensed).</dd>
        <dt>NR+TEXT</dt>
        <dd>Sequential number followed by a fixed text (e.g. 001 15). VOLTA (number + CQ zone), SARTG New Year (number + name + greeting), club members' suffix.</dd>
        <dt>CQ ZONE</dt>
        <dd>Your CQ zone, looked up from your callsign (cty.dat). Type a zone to override it, e.g. when portable, or a W/VE zone plus state for CQ WW. OK DX RTTY, CQ WW RTTY.</dd>
        <dt>GRID4</dt>
        <dd>The first four characters of <em>My locator</em> (e.g. JO70). Makrothen &mdash; together with Send RST off.</dd>
        <dt>Send RST</dt>
        <dd>Off: the report is left out of the exchange altogether (BARTG Sprint, NAQP, Makrothen). The macro placeholder {RSTS} is then empty too.</dd>
      </dl>`;
    document.body.appendChild(d);
    document.getElementById('lmExchHelpClose').addEventListener('click', e => {
      e.stopPropagation();
      d.classList.remove('si-open');
    });
    document.addEventListener('click', e => {
      if (!d.contains(e.target) && e.target.id !== 'lmExchHelpBtn') d.classList.remove('si-open');
    });
  }

  function renderLogList() {
    const container = document.getElementById('lmLogList');
    if (!container) return;
    LogDB.getLogs().then(logs => {
      logs.sort((a,b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
      Promise.all(logs.map(log => LogDB.getQsosForLog(log.id))).then(lists => {
        _allLogs   = logs;
        _allCounts = lists.map(qsos => qsos.filter(q => !q.deleted).length);
        // The QSOs are in hand for the counts anyway, so the statistics over
        // every log cost no second pass through the database.
        _allStats  = window.LogStats && LogStats.computeAll ? LogStats.computeAll(lists) : null;
        applyFilter();
      });
    });
  }

  // Saved logs are folded into one thin collapsible header per year, closed by
  // default -- after a few seasons the flat list is mostly history nobody is
  // looking at. Two things stay outside the fold: the log currently in use,
  // pinned at the top so "which log am I writing into" never costs a click,
  // and the filter, which keeps searching every log of every year and opens
  // whichever years hold a match.
  const _openYears    = new Set();
  const UNKNOWN_YEAR  = '—';

  function _logYear(log) {
    const s = String((log && log.createdAtUtc) || '');
    return /^\d{4}/.test(s) ? s.slice(0, 4) : UNKNOWN_YEAR;
  }

  function _makeLogRow(log, count, isActive) {
    const row     = document.createElement('div');
    row.className = 'lm-log-row' + (isActive ? ' lm-log-active' : '');
    row.innerHTML = `
        <div class="lm-log-info">
          <span class="lm-log-name">${_esc(log.contestName)}</span>
          <span class="lm-log-meta">${_esc(log.stationCall)}${log.myLocator ? ' | ' + _esc(log.myLocator) : ''} | ${_esc(_exchDisplayLabel(log.defaultExchange, log.exchNoRst))} | #${count}</span>
        </div>
        <div class="lm-log-btns">
          ${!isActive ? `<button class="lm-btn lm-btn-sm" data-act="open" data-id="${_esc(log.id)}">Open</button>` : '<span class="lm-active-tag">active</span>'}
          <button class="lm-btn lm-btn-sm lm-btn-export" data-act="csv"  data-id="${_esc(log.id)}">CSV</button>
          <button class="lm-btn lm-btn-sm lm-btn-export" data-act="adif" data-id="${_esc(log.id)}">ADIF</button>
          <button class="lm-btn lm-btn-sm lm-btn-export" data-act="cbr"  data-id="${_esc(log.id)}" title="Cabrillo 3.0 -- check CONTEST: and the categories before uploading">CBR</button>
          <button class="lm-btn lm-btn-sm"               data-act="edit" data-id="${_esc(log.id)}">Edit</button>
          <button class="lm-btn lm-btn-sm lm-btn-del"    data-act="del"  data-id="${_esc(log.id)}">Del</button>
        </div>
      `;
    return row;
  }

  // QSOs by band and mode over every saved log (log-stats.js computeAll), folded
  // like a year. Bands are the rows because seasons collect more bands than
  // modes, and both sums sit right next to their labels -- Σ the first column
  // and the first row -- so a band or mode total never has to be traced across
  // the whole table. Each sum has its share of all QSOs beside it: a % column
  // right of Σ and a % row under it. It ignores the filter on purpose: it
  // answers "what is in all my logs", and the footer already counts what the
  // filter matched.
  const STATS_OPEN_KEY = 'wifilt-log-list-stats-open';

  function _statsFoldOpen() {
    try { return localStorage.getItem(STATS_OPEN_KEY) === '1'; } catch (_) { return false; }
  }

  function _makeStatsFold(st) {
    const zero = '<span class="st-zero">&middot;</span>';
    const cell = n => n ? String(n) : zero;
    // Whole percent of all QSOs; a share too small to round to 1 still shows
    // it is there rather than reading as nothing.
    const pct  = n => {
      if (!n || !st.total) return zero;
      const p = Math.round(n * 100 / st.total);
      return p ? String(p) : '&lt;1';
    };
    const det  = document.createElement('details');
    det.className = 'lm-stats';
    det.id        = 'lmStats';
    det.open      = _statsFoldOpen();

    let h = '<tr><th class="st-lbl"></th><th class="st-sum">&Sigma;</th><th class="lm-st-pct">%</th>';
    st.modes.forEach(m => { h += `<th>${_esc(m)}</th>`; });
    h += '</tr>';
    let b = '<tr class="lm-st-sumrow"><th class="st-lbl">&Sigma;</th>' +
            `<td class="st-sum">${st.total}</td><td class="lm-st-pct"></td>`;
    st.modes.forEach(m => { b += `<td>${cell(st.modeTotal[m])}</td>`; });
    b += '</tr>';
    b += '<tr class="lm-st-pctrow"><th class="st-lbl">%</th>' +
         '<td class="st-sum"></td><td class="lm-st-pct"></td>';
    st.modes.forEach(m => { b += `<td>${pct(st.modeTotal[m])}</td>`; });
    b += '</tr>';
    st.bands.forEach(band => {
      const row = st.cells[band] || {};
      b += `<tr data-band="${_esc(band)}"><th class="st-lbl">${_esc(band)}</th>` +
           `<td class="st-sum">${cell(st.bandTotal[band])}</td>` +
           `<td class="lm-st-pct">${pct(st.bandTotal[band])}</td>`;
      st.modes.forEach(m => { b += `<td>${cell(row[m])}</td>`; });
      b += '</tr>';
    });

    det.innerHTML = `
        <summary class="lm-year-head">
          <span class="lm-year-name">STATISTICS</span>
          <span class="lm-year-meta" title="Dupes (same call, band and mode within one log) are counted once">all logs · ${st.total} QSO, no dupes</span>
        </summary>
        <div class="lm-stats-body">${st.total
          ? `<table class="st-table lm-stats-table"><thead>${h}</thead><tbody>${b}</tbody></table>`
          : '<div class="lm-empty">No QSOs yet.</div>'}</div>`;
    det.addEventListener('toggle', () => {
      try { localStorage.setItem(STATS_OPEN_KEY, det.open ? '1' : '0'); } catch (_) {}
    });
    return det;
  }

  function applyFilter() {
    const container = document.getElementById('lmLogList');
    if (!container) return;
    const searchEl = document.getElementById('lmSearch');
    const query    = searchEl ? searchEl.value.trim().toLowerCase() : '';
    const clearEl  = document.getElementById('lmSearchClear');
    if (clearEl) clearEl.hidden = !(searchEl && searchEl.value);

    const filtered = _allLogs.reduce((acc, log, i) => {
      const match = !query
        || log.contestName.toLowerCase().includes(query)
        || log.stationCall.toLowerCase().includes(query);
      if (match) acc.push({ log, i });
      return acc;
    }, []);

    container.innerHTML = '';

    if (!_allLogs.length) {
      container.innerHTML = '<div class="lm-empty">No logs yet.</div>';
      return;
    }

    // The active log rides above the year folds whether or not it matches the
    // filter -- it is the one row the operator must always be able to see.
    const activeIdx = _activeLog ? _allLogs.findIndex(l => l.id === _activeLog.id) : -1;
    if (activeIdx >= 0) {
      container.appendChild(_makeLogRow(_allLogs[activeIdx], _allCounts[activeIdx] || 0, true));
    }

    const rest   = filtered.filter(({ i }) => i !== activeIdx);
    const years  = [];
    const byYear = new Map();
    rest.forEach(entry => {
      const y = _logYear(entry.log);
      if (!byYear.has(y)) { byYear.set(y, []); years.push(y); }
      byYear.get(y).push(entry);
    });
    // Newest year first; logs without a usable timestamp land in one group last.
    years.sort((a, b) => {
      if (a === UNKNOWN_YEAR) return 1;
      if (b === UNKNOWN_YEAR) return -1;
      return b.localeCompare(a);
    });

    years.forEach(year => {
      const entries = byYear.get(year);
      const qsos    = entries.reduce((s, { i }) => s + (_allCounts[i] || 0), 0);
      const det     = document.createElement('details');
      det.className = 'lm-year';
      det.dataset.year = year;
      det.open = !!query || _openYears.has(year);
      det.innerHTML = `
        <summary class="lm-year-head">
          <span class="lm-year-name">${_esc(year)}</span>
          <span class="lm-year-meta">${entries.length} log${entries.length === 1 ? '' : 's'} · ${qsos} QSO</span>
        </summary>
        <div class="lm-year-body"></div>`;
      const body = det.querySelector('.lm-year-body');
      entries.forEach(({ log, i }) => body.appendChild(_makeLogRow(log, _allCounts[i] || 0, false)));
      // A year the filter forced open was not the operator's choice, so it must
      // not be remembered -- clearing the filter folds everything back up.
      det.addEventListener('toggle', () => {
        if (query && det.open) return;
        if (det.open) _openYears.add(year); else _openYears.delete(year);
      });
      container.appendChild(det);
    });

    if (!rest.length && query) {
      container.insertAdjacentHTML('beforeend', '<div class="lm-empty">No match.</div>');
    }

    if (_allStats) container.appendChild(_makeStatsFold(_allStats));

    const total    = _allCounts.reduce((s, c) => s + c, 0);
    const filteredTotal = filtered.reduce((s, { i }) => s + (_allCounts[i] || 0), 0);
    const estKb  = total * 650;
    const estStr = estKb >= 1048576 ? '~' + (estKb / 1048576).toFixed(1) + ' MB'
                                    : '~' + (estKb / 1024).toFixed(0) + ' kB';
    const footer = document.createElement('div');
    footer.className = 'lm-log-total';
    const footerText = query
      ? `${filtered.length} / ${_allLogs.length} logs · ${filteredTotal} / ${total} QSO · ${estStr}`
      : `${_allLogs.length} logs · ${total} QSO · ${estStr}`;
    footer.innerHTML = `${footerText} <button class="si-btn" id="lmStorageInfo" type="button" title="How to check browser storage">ⓘ</button>`;
    footer.querySelector('#lmStorageInfo').addEventListener('click', e => {
      e.stopPropagation();
      _ensureStoragePopup();
      const p = document.getElementById('lmStorageInfoPopup');
      if (p) p.classList.toggle('si-open');
    });
    container.appendChild(footer);
  }

  function onLogListClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id  = btn.dataset.id;
    const act = btn.dataset.act;
    if (act === 'open') {
      LogDB.getLog(id).then(log => { if (log) { activateLog(log); closeModal(); showDisclaimerIfNeeded(); } });
    } else if (act === 'csv') {
      LogDB.getLog(id).then(log => { if (log) downloadCsv(log); });
    } else if (act === 'adif') {
      LogDB.getLog(id).then(log => { if (log) downloadAdif(log); });
    } else if (act === 'cbr') {
      LogDB.getLog(id).then(log => { if (log) downloadCabrillo(log); });
    } else if (act === 'edit') {
      LogDB.getLog(id).then(log => {
        if (!log) return;
        _setFormMode(log);
        const form = document.getElementById('lmNewForm');
        if (form) form.scrollIntoView({ block: 'nearest' });
      });
    } else if (act === 'del') {
      if (!confirm('Delete log ' + id + ' and all its QSOs?')) return;
      LogDB.getQsosForLog(id)
        .then(qsos => Promise.all(qsos.map(q => LogDB.deleteQso(q.id))))
        .then(() => LogDB.deleteLog(id))
        .then(() => {
          if (_activeLog && _activeLog.id === id) activateLog(null);
          renderLogList();
        });
    }
  }

  function onDeleteAll() {
    const btn = document.getElementById('lmDeleteAll');
    if (!btn) return;
    if (btn.dataset.confirm !== '1') {
      // first click — arm
      btn.dataset.confirm = '1';
      btn.textContent = '⚠ Confirm delete ALL?';
      btn.classList.add('lm-btn-del-confirm');
      clearTimeout(_delAllTimer);
      _delAllTimer = setTimeout(() => {
        btn.dataset.confirm = '';
        btn.textContent = 'Delete all';
        btn.classList.remove('lm-btn-del-confirm');
      }, 3000);
      return;
    }
    // second click — execute
    clearTimeout(_delAllTimer);
    btn.dataset.confirm = '';
    btn.textContent = 'Deleting…';
    btn.disabled = true;
    LogDB.openDb().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(['qso', 'logs'], 'readwrite');
      t.objectStore('qso').clear();
      t.objectStore('logs').clear();
      t.oncomplete = resolve;
      t.onerror    = e => reject(e.target.error);
    })).then(() => {
      activateLog(null);
      btn.disabled = false;
      btn.textContent = 'Delete all';
      btn.classList.remove('lm-btn-del-confirm');
      renderLogList();
    }).catch(err => {
      btn.disabled = false;
      btn.textContent = 'Delete all';
      alert('Error: ' + err.message);
    });
  }

  // ── JS8 rename guard ───────────────────────────────────────────────────────
  // JS8 auto-logging resolves its log by contest NAME, not by id (data.js,
  // findJs8Log). Renaming JS8CALL away therefore detaches it -- JS8 will start a
  // fresh log at the next QSO -- and renaming some other log TO JS8CALL hands it
  // that traffic instead. Both are legitimate (renaming to "JS8CALL 2026" is the
  // clean way to archive a season), so this warns on a first click and commits
  // on a second, the same arm/confirm shape as Delete all.

  const JS8_LOG_NAME = 'JS8CALL';
  let _renameConfirmTimer = null;

  function _disarmRenameConfirm() {
    const btn = document.getElementById('lmFormSubmit');
    clearTimeout(_renameConfirmTimer);
    if (!btn) return;
    btn.dataset.renameConfirm = '';
    if (_editingLogId) btn.textContent = 'Save changes';
  }

  function _needsRenameConfirm(oldName, newName) {
    if (oldName === newName) return false;
    return oldName === JS8_LOG_NAME || newName === JS8_LOG_NAME;
  }

  function onNewFormSubmit(e) {
    e.preventDefault();
    if (_editingLogId) return onEditFormSubmit();
    const contestName    = document.getElementById('lmContest').value.trim();
    const stationCall    = document.getElementById('lmMyCall').value.trim();
    const myLocator      = document.getElementById('lmLoc').value.trim();
    const startQsoNumber = parseInt(document.getElementById('lmStartNr').value, 10) || 1;
    const cwAbbrev       = document.getElementById('lmCwAbbrev').checked;
    const defaultExchange = _formExchange();
    const exchNoRst      = !document.getElementById('lmSendRst').checked;

    if (!contestName || !stationCall) return;

    LogDB.createLog({ contestName, stationCall, defaultExchange, exchNoRst, myLocator, startQsoNumber, cwAbbrev })
      .then(log => {
        activateLog(log);
        closeModal();
        showDisclaimerIfNeeded();
      });
  }

  function onEditFormSubmit() {
    const contestName = document.getElementById('lmContest').value.trim();
    const myLocator   = document.getElementById('lmLoc').value.trim();
    const cwAbbrev    = document.getElementById('lmCwAbbrev').checked;
    const defaultExchange = _formExchange();
    const exchNoRst   = !document.getElementById('lmSendRst').checked;
    if (!contestName) return;

    const id     = _editingLogId;
    const status = document.getElementById('lmFormStatus');
    const btn    = document.getElementById('lmFormSubmit');
    const known  = _allLogs.find(l => l && l.id === id);

    if (known && _needsRenameConfirm(known.contestName, contestName) &&
        btn && btn.dataset.renameConfirm !== '1') {
      btn.dataset.renameConfirm = '1';
      btn.textContent = '\u26a0 Rename anyway?';
      if (status) {
        status.textContent = contestName === JS8_LOG_NAME
          ? 'JS8 will start logging into this log.'
          : 'JS8 finds its log by the name ' + JS8_LOG_NAME + ' — it will start a new one.';
      }
      clearTimeout(_renameConfirmTimer);
      _renameConfirmTimer = setTimeout(_disarmRenameConfirm, 4000);
      return;
    }

    // The active log is a live object: bumpQsoNumber() raises nextQsoNumber in
    // memory and writes afterwards. Re-reading it from the database here and
    // writing that back would roll the counter back to whatever it was when the
    // dialog opened, quietly costing a QSO logged in the meantime its number.
    const resolve = (_activeLog && _activeLog.id === id)
      ? Promise.resolve(_activeLog)
      : LogDB.getLog(id);

    resolve.then(log => {
      if (!log) return;
      log.contestName     = contestName;
      log.defaultExchange = defaultExchange;
      // Absent means the report is sent: a log never switched off stays as it
      // was written, byte for byte, through GIT SYNC as well.
      if (exchNoRst) log.exchNoRst = true;
      else           delete log.exchNoRst;
      log.myLocator       = myLocator;
      log.cwAbbrev        = cwAbbrev;
      return LogDB.updateLog(log).then(() => {
        if (log === _activeLog) _notifyChange();
        _setFormMode(null);
        renderLogList();
      });
    }).catch(err => {
      if (status) status.textContent = 'Save failed: ' + (err.message || err);
    });
  }

  function _esc(s) {
    return String(s || '')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // ── Open / close ───────────────────────────────────────────────────────────

  function openModal() {
    let modal = document.getElementById('logMgrModal');
    if (!modal) modal = buildModal();
    modal.classList.remove('lm-hidden');
    const inp = document.getElementById('lmContest');
    if (inp && !inp.value && !_editingLogId) inp.value = todayYyyymmdd() + '-';
    renderLogList();
  }

  function closeModal() {
    const modal = document.getElementById('logMgrModal');
    if (modal) modal.classList.add('lm-hidden');
    if (_editingLogId) _setFormMode(null);
  }

  // ── Export ─────────────────────────────────────────────────────────────────

  global.LogManager = {
    getActiveLog, onLogChanged, activateLog, restoreActiveLog,
    bumpQsoNumber, openModal, closeModal,
    downloadCsv, downloadAdif, downloadCabrillo, exportCsv, exportCabrillo,
  };

}(window));

// ────────────────────────────────────────────────────────────────────────────

'use strict';
/**
 * log-macros.js — contest macro generator
 *
 * Macros: CQ, TXEXCH, TXEXCHSP, TXEXCHSP2, TU, CALLTU, SPCALL, NRQ
 * Transport: HTTP POST /cmd {type:"sendCw", text} — firmware routes CW vs FSK/RTTY by current TRX mode.
 *
 * Macro TEXT is a user-editable template per (macro type × CW/RTTY), stored
 * server-side at /log-macros.json (grilled 2026-08-30) so every browser
 * pointed at this station sees the same wording — see the MACROS editor in
 * log.js. Templates hold {PLACEHOLDER} tokens; the surrounding words/order
 * are the operator's to change, but WHEN a placeholder is empty (e.g. {LOC}
 * on a non-VHF NR exchange, or {TU} outside the cases that confirm-with-tu
 * today) stays governed by computeMacroVars() below, unchanged from the old
 * hardcoded logic — editing a template cannot make LOC appear where it
 * never did.
 */

(function (global) {

  // ── Mode classification ────────────────────────────────────────────────────

  // Which keying path a radio mode belongs to. 'NONE' means the interface has no
  // path at all: sendCW() in the firmware keys only in CW/CW-R (CI-V message) and
  // RTTY/RTTY-R (FSK GPIO), so WFM and UNK cannot be transmitted from here.
  // This used to fall back to 'CW', which built CW text, POSTed it, took the
  // ok:true for an answer -- and logged a report that never left the box.
  //
  // 'DATA' (USB-D/LSB-D) is not a keying path of its own -- whether QRPLOG may
  // key through it at all, and via what, depends on who currently holds the
  // shared AUD1 session (app.aud1Role, grilled 2026-08-28): RTTY-ICOM holding
  // it means the existing sendViaRttyIcomPage() hand-off applies; anything
  // else (including JS8Call, which has no free-text keying path of its own)
  // refuses exactly like 'NONE'. See sendMacroText()/sendRawText() below.
  function modeGroup(mode) {
    const m = (mode || '').toUpperCase();
    if (['CW','CW-R','CWR'].includes(m))                        return 'CW';
    if (['RTTY','RTTY-R','RTTYR','FSK'].includes(m))            return 'RTTY';
    if (['SSB','LSB','USB','FM','WFM','AM','DV'].includes(m))    return 'PHONE';
    if (['USB-D','LSB-D'].includes(m))                          return 'DATA';
    return 'NONE';
  }

  function isVhfPlus(freqHz) {
    return Number(freqHz) > 49_000_000;
  }

  // ── CW number: 3-char padded, 0→T and 9→N when abbrev enabled ─────────────

  function cwNumber(n, abbrev) {
    const s = String(n).padStart(3, '0');
    if (!abbrev) return s;
    return s.replace(/0/g, 'T').replace(/9/g, 'N');
  }

  // ── UTC HHMM ───────────────────────────────────────────────────────────────

  function utcHHMM() {
    const d = new Date();
    return String(d.getUTCHours()).padStart(2,'0') + String(d.getUTCMinutes()).padStart(2,'0');
  }

  function utcHHMMcw(abbrev) {
    const s = utcHHMM();
    if (!abbrev) return s;
    return s.replace(/0/g, 'T').replace(/9/g, 'N');
  }

  // ── Sent report ────────────────────────────────────────────────────────────
  // The operator's Snt field decides what goes on the air, so the log and the
  // air cannot disagree. Anything unusable falls back to the plain 599, which
  // keeps the untouched case byte-for-byte identical to the old hardcoded text
  // — the CW path sends the payload verbatim, without upper-casing it.
  function rstText(ctx, abbrev) {
    const raw = String(ctx.rstSent || '').trim().toUpperCase();
    const rst = /^[1-5][1-9N]{1,2}$/.test(raw) ? raw.replace(/N/g, '9') : '599';
    return abbrev ? rst.replace(/0/g, 't').replace(/9/g, 'n') : rst;
  }

  // ── Placeholder catalogue (shown in the MACROS editor's help) ─────────────

  const MACRO_VAR_HELP = [
    { tok: 'MYCALL', desc: 'Your own callsign' },
    { tok: 'DXCALL', desc: 'The station you are working' },
    { tok: 'RSTS',   desc: 'Sent report (5NN-style on CW, plain digits on RTTY); empty when the log sends no RST' },
    { tok: 'NR',     desc: 'Your own serial number' },
    { tok: 'PREVNR', desc: 'Previous serial number (TXEXCHSP2 "give it again")' },
    { tok: 'LOC',    desc: 'Your own locator' },
    { tok: 'UTC',    desc: 'Current UTC time, HHMM' },
    { tok: 'EXCH',   desc: 'The full exchange payload for the log’s exchange type (NR / NR-UTC / NR+LOC / NR+TEXT / CQ zone / GRID4 / free text) — on RTTY this already includes the report' },
    { tok: 'TU',     desc: '"tu" where today’s logic would add a confirmation word, otherwise empty' },
  ];

  // ── Default templates ──────────────────────────────────────────────────────
  // Rendering these through renderTemplate()/computeMacroVars() reproduces the
  // old hardcoded switch's output byte-for-byte (checked by hand across every
  // exchangeType × VHF combination) modulo one harmless normalization: a run
  // of blank placeholders no longer leaves doubled/trailing spaces (e.g. the
  // out-of-the-box "no exchange configured yet" TXEXCH case used to trail one
  // space after the report; it doesn't now). Immaterial to what goes on the air.

  const MacroDefaults = {
    cw: {
      CQ:        '{MYCALL} {MYCALL} TEST',
      TXEXCH:    '{DXCALL} {RSTS} {EXCH}',
      TXEXCHSP:  '{RSTS} {EXCH} {TU}',
      TXEXCHSP2: '{RSTS} {EXCH} {TU}',
      TU:        'tu {MYCALL}',
      CALLTU:    '{DXCALL} tu',
      // Grilled 2026-08-30: promoted out of sendRawText()'s hardcoded raw
      // strings (handleCallEnter/handleExchEnter's S&P branch, btnNrQ) so
      // both are finally editable here too -- defaults preserve today's
      // exact byte-for-byte output.
      SPCALL:    '{MYCALL}',
      NRQ:       'nr?',
    },
    rtty: {
      CQ:        '\r\n {MYCALL} {MYCALL} {MYCALL} TEST',
      TXEXCH:    '\r\n {DXCALL} {DXCALL} {EXCH} {EXCH}',
      TXEXCHSP:  '\r\n {DXCALL} {DXCALL} {EXCH} {EXCH}',
      TXEXCHSP2: '\r\n {DXCALL} {DXCALL} {EXCH} {EXCH}',
      TU:        '{DXCALL} tu {MYCALL}',
      CALLTU:    '{DXCALL} tu {MYCALL}',
      SPCALL:    '{MYCALL}',
      NRQ:       'nr?',
    },
    // JTTY (docs/jtty-implementace.md §7): not RTTY's repeated calls and
    // "599-001", which would cost four to six five-character frames -- each
    // of these packs into the compact atoms WSJT-X's own function keys send
    // (CQ = 1 frame, exchange = 2, TU/call/NR? = 1).
    jtty: {
      CQ:        'CQ {MYCALL} CQ',
      TXEXCH:    '{DXCALL} {EXCH}',
      TXEXCHSP:  '{EXCH}',
      TXEXCHSP2: '{EXCH}',
      TU:        '{DXCALL} TU CQ {MYCALL} CQ',
      CALLTU:    '{DXCALL} TU',
      SPCALL:    '{MYCALL}',
      NRQ:       'NR?',
    },
  };

  // ── Live, possibly-customized templates (defaults until /log-macros.json loads) ─

  let macroStore = {
    cw:   Object.assign({}, MacroDefaults.cw),
    rtty: Object.assign({}, MacroDefaults.rtty),
    jtty: Object.assign({}, MacroDefaults.jtty),
  };

  function loadMacroStore() {
    return fetch('/log-macros.json', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : {})
      .then(saved => {
        macroStore = {
          cw:   Object.assign({}, MacroDefaults.cw,   (saved && saved.cw)   || {}),
          rtty: Object.assign({}, MacroDefaults.rtty, (saved && saved.rtty) || {}),
          jtty: Object.assign({}, MacroDefaults.jtty, (saved && saved.jtty) || {}),
        };
      })
      .catch(() => {});  // stay on defaults — RUN/S&P must never be blocked by this
  }

  // Whole-store save from the MACROS editor. Persists all 16 fields (whatever
  // the form currently holds, edited or still default) and, once the write is
  // confirmed, switches this tab's own macroStore over immediately — no reload
  // needed to see your own edit take effect.
  function saveMacroStore(newStore) {
    const body = JSON.stringify({
      cw:   (newStore && newStore.cw)   || {},
      rtty: (newStore && newStore.rtty) || {},
      jtty: (newStore && newStore.jtty) || {},
    });
    return fetch('/log-macros.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }).then(r => r.ok).then(ok => {
      if (ok) {
        macroStore = {
          cw:   Object.assign({}, MacroDefaults.cw,   newStore.cw   || {}),
          rtty: Object.assign({}, MacroDefaults.rtty, newStore.rtty || {}),
          jtty: Object.assign({}, MacroDefaults.jtty, newStore.jtty || {}),
        };
      }
      return ok;
    }).catch(() => false);
  }

  // ── Template rendering ─────────────────────────────────────────────────────
  // Plain {TOKEN} substitution; a token not in vars passes through untouched
  // (a typo in a custom template is harmless, not a hard error). Runs of 2+
  // literal spaces left behind by an empty substitution collapse to one, and
  // trailing spaces/tabs are dropped — both only ever byte-identical no-ops
  // except for the one documented case above. The RTTY templates' leading
  // "\r\n " is untouched (trim only strips trailing whitespace).
  function renderTemplate(str, vars) {
    let out = String(str || '').replace(/\{([A-Z0-9]+)\}/g, (m, key) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : m);
    out = out.replace(/ {2,}/g, ' ');
    out = out.replace(/[ \t]+$/, '');
    return out;
  }

  // ── Placeholder values for one macro build ─────────────────────────────────
  // Ports the old per-(type, exchangeType, VHF) branching from buildMacro's
  // switch into data instead of literal concatenation, so EXCH/TU still
  // resolve exactly as the hardcoded version did.
  function computeMacroVars(type, mg, ctx) {
    const vhf      = isVhfPlus(ctx.freqHz);
    const abbrev   = ctx.cwAbbrev !== false;
    const rstCw    = rstText(ctx, abbrev);  // CW: abbreviated (5nn)
    const rstPlain = rstText(ctx, false);   // RTTY: always digits
    const nr       = cwNumber(ctx.qsoNumber || 1, abbrev);
    const prevN    = ctx.prevQsoNumber || Math.max(1, (ctx.qsoNumber || 1) - 1);
    const prevNr   = cwNumber(prevN, abbrev);
    const loc      = ctx.myLocator || '';
    const myCall   = ctx.stationCall || 'MYCALL';
    const dxCall   = ctx.call || '';
    const utc      = mg === 'RTTY' || mg === 'JTTY' ? utcHHMM() : utcHHMMcw(abbrev);

    let EXCH = '';
    let TU   = '';
    const noRst = !!ctx.noRst;

    if (type === 'TXEXCH' || type === 'TXEXCHSP' || type === 'TXEXCHSP2') {
      const usePrev = type === 'TXEXCHSP2';
      const nStr    = usePrev ? String(prevN).padStart(3, '0') : String(ctx.qsoNumber || 1).padStart(3, '0');
      const nCw     = usePrev ? prevNr : nr;
      const t       = ctx.exchangeType;

      if (noRst || t === 'NRTXT' || t === 'CQZ' || t === 'LOC4') {
        // The exchanges added for RTTY contests (2026-12), and any exchange
        // with the report switched off. The older four below keep their exact
        // historical shapes; these are built from the same parts the log
        // records as sent (LogExport.exchangeParts), joined the way each mode
        // joins: RTTY with dashes, JTTY and CW with spaces.
        const parts = LogExport.exchangeParts(
          { type: t, text: ctx.exchangeText || '' },
          { serial: usePrev ? prevN : (ctx.qsoNumber || 1), utc: utcHHMM(),
            myLocator: loc, myZone: ctx.myZone });
        if (mg === 'CW' && LogExport.exchangeHasSerial(t)) {
          // CW abbreviates the number, nothing else: a zone stays digits.
          parts[0] = nCw;
          if (t === 'NRUTC') parts.splice(0, 2, nCw + '-' + utcHHMMcw(abbrev));
        }
        const rstPart = noRst ? [] : [rstPlain];
        EXCH = mg === 'RTTY' ? rstPart.concat(parts).join('-')
             : mg === 'JTTY' ? rstPart.concat(parts).join(' ')
             : parts.join(' ');               // CW: the report is {RSTS}
        if (mg === 'CW' && !parts.length && (type === 'TXEXCHSP' || type === 'TXEXCHSP2')) TU = 'tu';
      } else if (mg === 'JTTY') {
        // Space-separated, so "599 001" packs into one SERIAL frame and a
        // grid or time follows as its own atom (jtty-codec.js packText).
        EXCH = ctx.exchangeType === 'NRUTC' ? (rstPlain + ' ' + nStr + ' ' + utcHHMM())
             : ctx.exchangeType === 'NRLOC' ? (rstPlain + ' ' + nStr + ' ' + loc)
             : ctx.exchangeType === 'NR'    ? rstPlain + ' ' + nStr
             : (ctx.exchange ? rstPlain + ' ' + ctx.exchange : rstPlain);
      } else if (mg === 'RTTY') {
        // Same shape for all three types (only which serial number differs);
        // RTTY never adds a separate "tu" — the doubled group is itself the
        // confirmation.
        EXCH = ctx.exchangeType === 'NRUTC' ? (rstPlain + '-' + nStr + '-' + utcHHMM())
             : ctx.exchangeType === 'NRLOC' ? (rstPlain + '-' + nStr + '-' + loc)
             : ctx.exchangeType === 'NR'    ? rstPlain + '-' + nStr
             : (ctx.exchange ? rstPlain + '-' + ctx.exchange : rstPlain);
      } else {
        // CW
        if (ctx.exchangeType === 'NR' || ctx.exchangeType === 'NRUTC') {
          const nPart = ctx.exchangeType === 'NRUTC' ? nCw + '-' + utcHHMMcw(abbrev) : nCw;
          EXCH = vhf ? nPart + ' ' + loc : nPart;
          if (type === 'TXEXCHSP') TU = vhf ? 'tu' : '';
          // TXEXCH never adds tu; TXEXCHSP2/NR never adds tu either.
        } else if (ctx.exchangeType === 'NRLOC') {
          EXCH = nCw + ' ' + loc;
          if (type === 'TXEXCHSP') TU = 'tu';
          // TXEXCH and TXEXCHSP2 leave NRLOC's tu out, same as today.
        } else {
          // Free-text exchange configured on the log
          EXCH = ctx.exchange || '';
          if ((type === 'TXEXCHSP' || type === 'TXEXCHSP2') && !ctx.exchange) {
            EXCH = '';
            TU   = 'tu';
          }
        }
      }
    }

    return {
      MYCALL: myCall, DXCALL: dxCall,
      RSTS: noRst ? '' : (mg === 'RTTY' || mg === 'JTTY' ? rstPlain : rstCw),
      NR: nr, PREVNR: prevNr, LOC: loc, UTC: utc, EXCH: EXCH, TU: TU,
    };
  }

  // ── Build macro text ───────────────────────────────────────────────────────

  /**
   * buildMacro(type, ctx) → string
   *
   * ctx = {
   *   mode, freqHz, stationCall, call, exchangeType,
   *   exchange, qsoNumber, prevQsoNumber, myLocator, cwAbbrev, rstSent
   * }
   * type: 'CQ' | 'TXEXCH' | 'TXEXCHSP' | 'TXEXCHSP2' | 'TU' | 'CALLTU' | 'SPCALL' | 'NRQ'
   */
  function buildMacro(type, ctx) {
    let mg = modeGroup(ctx.mode);
    // A USB-D/LSB-D QSO keyed through the RTTY-ICOM audio hand-off
    // (sendMacroText in log.js, when app.aud1Role==='rtty') builds exactly
    // the same text a true RTTY/RTTY-R QSO would -- the message content is
    // the protocol, not the transport carrying it.
    if (mg === 'DATA' && ctx._dataAsRtty) mg = 'RTTY';
    if (mg === 'DATA' && ctx._dataAsJtty) mg = 'JTTY';
    if (mg !== 'CW' && mg !== 'RTTY' && mg !== 'JTTY') return '';  // PHONE/NONE — manual

    const group = macroStore[mg.toLowerCase()] || MacroDefaults[mg.toLowerCase()];
    const tpl = (group && group[type]) || '';
    if (!tpl) return '';
    const out = renderTemplate(tpl, computeMacroVars(type, mg, ctx));
    // A CW template that starts with {RSTS} keys a word space first when the
    // log sends no report. RTTY's leading "\r\n " is deliberate and stays.
    return mg === 'CW' ? out.replace(/^ +/, '') : out;
  }

  // ── Send a macro via HTTP POST /cmd ───────────────────────────────────────

  function sendMacro(type, ctx) {
    const text = buildMacro(type, ctx);
    if (!text) return Promise.resolve(false);  // PHONE mode — nothing to send
    if (ctx._oi3) {
      return fetch('/oi3/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trx: ctx._trx, text })
      }).then(r => r.ok).catch(() => false);
    }
    return fetch('/cmd', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'sendCw', text })
    }).then(r => r.ok).catch(() => false);
  }

  // ── Init: kick off the async load of any customized templates ─────────────

  function init() { loadMacroStore(); }

  // ── Export ─────────────────────────────────────────────────────────────────

  global.LogMacros = {
    buildMacro, sendMacro, modeGroup, init,
    // Used by the MACROS editor (log.js, below):
    computeMacroVars, renderTemplate,
    defaults: () => MacroDefaults,
    helpVars: MACRO_VAR_HELP,
    getStore: () => macroStore,
    save: saveMacroStore,
  };

}(window));

// ────────────────────────────────────────────────────────────────────────────

'use strict';

// ── App state ─────────────────────────────────────────────────────────────────

const app = {
  runMode:    'RUN',   // 'RUN' | 'SP'
  activeTrx:  1,       // 1 | 2 | 3
  trxLabels:  ['TRX1', 'TRX2', 'TRX3'],
  trxOi3:     [false, false, false],  // OI3 mode per TRX (true when NET_ID != 0)
  // Who currently holds the shared AUD1 session ('js8'/'rtty'/'wspr'/
  // 'mercury'/'' -- see /js8/session's own "role" field, js8_session.h).
  // Grilled 2026-08-28: replaces the old rttyAudioTx checkbox -- USB-D/LSB-D
  // QSOs get tagged and, for 'rtty', keyed through sendViaRttyIcomPage()
  // based on this instead of an operator setting. Polled alongside /state,
  // see pollAud1Role() below.
  aud1Role: '',

  // TRX state from /state polling
  connected:  false,
  dxcConnected: false,
  frequency:  0,
  mode:       'USB',
  tx:         false,
  fwRev:      '',

  // RST fields: true if the operator manually edited one for the current QSO.
  // Tracked per field so editing the received report does not freeze the sent
  // one from following a mode change (and the other way round).
  rstSentDirty: false,
  rstRcvdDirty: false,

  // The sent report as it actually went on the air, captured when a macro
  // carrying it was successfully transmitted. The log records this, not the
  // field — editing the field afterwards cannot rewrite what was already sent.
  rstSentTx:  '',
  // And the exchange that went with it, {text, serial} (sentExchangeFor()):
  // the log's exchangeSent/serialSent, which ADIF and Cabrillo export.
  exchSentTx: null,

  // Which QSO the capture above belongs to. Incremented whenever the reports are
  // reset (a QSO logged, or a QSO abandoned). The acknowledgement of a macro is
  // asynchronous: in S&P the same Enter that keys the exchange also writes the
  // QSO, and the IndexedDB write usually wins the race against the round trip to
  // the ESP32. Without this, that late ok:true stamped the finished QSO's report
  // onto the next one, so every S&P contact logged the report before it.
  qsoGeneration: 0,

  // Form state machine
  formState:      'IDLE',  // IDLE | CALL_ENTERED | EXCHANGE_ENTERED | LOGGED
  prevCallSent:   '',      // call as sent in TXEXCH, for TU/CALL-TU decision
  skipNextTu:     false,   // true when CALLTU was already sent, suppress regular TU

  // Blocked DXCC list (parsed from /log-config at startup)
  blockedDxccList: [],     // lowercase country names, e.g. ['russia', 'kaliningrad']

  _pollTimer:  null,
  _hintTimer:  null,
};

// ── Auto-backup state ─────────────────────────────────────────────────────────

let _backupIdleTimer = null;
let _qsoSinceBackup  = 0;
const BACKUP_IDLE_MS = 30 * 60 * 1000;

// ── DOM references ────────────────────────────────────────────────────────────

const inpCall     = document.getElementById('inpCall');
const inpRst      = document.getElementById('inpRst');      // sent
const inpRstRcvd  = document.getElementById('inpRstRcvd');  // received
const inpExch     = document.getElementById('inpExch');
const btnRunMode  = document.getElementById('btnRunMode');
const logHint     = document.getElementById('logHint');
const logEmptyHint = document.getElementById('logEmptyHint');

const trxButtons  = [
  document.getElementById('btnTrx1'),
  document.getElementById('btnTrx2'),
  document.getElementById('btnTrx3'),
];

const sbTime      = document.getElementById('sbTime');
const sbFreq      = document.getElementById('sbFreq');
const sbMode      = document.getElementById('sbMode');
const btnRttyPopup = document.getElementById('btnRttyPopup');
const btnJttyPopup = document.getElementById('btnJttyPopup');
const btnCwPopup = document.getElementById('btnCwPopup');
const macroPreview = document.getElementById('macroPreview');
const sbContinent = document.getElementById('sbContinent');
const sbCountry   = document.getElementById('sbCountry');
const sbPrefix    = document.getElementById('sbPrefix');
const sbCq        = document.getElementById('sbCq');
const sbItu       = document.getElementById('sbItu');
const sbUtc       = document.getElementById('sbUtc');
const sbQrb       = document.getElementById('sbQrb');
const sbAz        = document.getElementById('sbAz');

// ── Utilities ─────────────────────────────────────────────────────────────────

function formatFreq(hz) {
  const n = Math.round(Number(hz));
  if (!n) return '-.---.--';
  const mhz  = Math.floor(n / 1_000_000);
  const khz  = Math.floor((n % 1_000_000) / 1000);
  const tens = Math.floor((n % 1000) / 10);
  return `${mhz}.${String(khz).padStart(3, '0')}.${String(tens).padStart(2, '0')}`;
}

// The report convention for a mode: two digits on phone, three otherwise.
//
// The mode text from /state is richer than it looks. applyModeState() in the
// firmware appends -D for the radio's data mode (USB-D, LSB-D), and it also
// emits WFM and UNK. The old list named six phone modes and let everything else
// fall through to 599, so WFM -- plain phone -- prefilled a CW report. Decide on
// the base and let the -D suffix mean a data QSO, which is reported in three
// digits like RTTY. UNK returns '' : an unreadable mode is no reason to overwrite
// a field the operator is working in, so callers leave it alone.
function rstDefault(mode) {
  if (!mode) return '59';
  const m = String(mode).trim().toUpperCase();
  if (m === 'UNK') return '';
  if (m.endsWith('-D')) return '599';
  switch (m) {
    case 'SSB': case 'LSB': case 'USB': case 'FM': case 'WFM': case 'AM': case 'DV':
      return '59';
    default:
      return '599';
  }
}

// A report is only allowed on the air (and into the log as "sent") once it is
// complete. Without this a half-typed field would be keyed: the operator clears
// 599, types "5", and in RUN mode the next Enter sends TXEXCH straight away.
// N is the CW shorthand for 9 and is accepted as typed.
function validRst(raw) {
  const s = String(raw || '').trim().toUpperCase();
  return /^[1-5][1-9N]{1,2}$/.test(s) ? s.replace(/N/g, '9') : '';
}

// What a report field contributes to the log. The air needs a report it can key,
// which is what validRst() is for; the log needs the truth, which is whatever the
// operator left in the field. Substituting the default for an unusable value --
// logging 599 for a field reading "4" -- writes a report nobody sent and nobody
// heard, and it looks perfectly correct in the journal forever. N is folded to 9
// because 5NN is the CW spelling of 599 and the log carries digits. An empty
// field is the one case with nothing to be faithful to, so it takes the default.
function rstForLog(raw, mode) {
  const s = String(raw || '').trim().toUpperCase().replace(/N/g, '9');
  return s || rstDefault(mode) || '599';
}

// Both RST fields follow the mode until the operator touches them.
function resetRstFields() {
  const d = rstDefault(app.mode);
  if (d) {
    inpRst.value     = d;
    inpRstRcvd.value = d;
  }
  app.rstSentDirty = false;
  app.rstRcvdDirty = false;
}

// The report state that belongs to one QSO and must not outlive it: the fields,
// the operator's edits, and the record of what went on the air. Bumping the
// generation is what makes a macro acknowledgement that arrives after this point
// harmless -- it belongs to a QSO that is already written.
function resetReportsForNewQso() {
  resetRstFields();
  app.rstSentTx = '';
  app.exchSentTx = null;
  app.qsoGeneration++;
}

function utcHHMM() {
  const d = new Date();
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
}

// ── UTC clock (fires every second, aligned to wall-clock seconds) ─────────────

function startClock() {
  function tick() {
    sbTime.textContent = utcHHMM();
    const msUntilNextSecond = 1000 - (Date.now() % 1000);
    setTimeout(tick, msUntilNextSecond);
  }
  tick();
}

// ── What page-local widgets may read ─────────────────────────────────────────
//
// `const app` at the top level of a classic script is NOT a property of window,
// so a widget mounted beside this page (pa-panel.js) cannot see it however it
// asks. It has to be handed over deliberately -- and narrowly: the two facts
// those widgets actually read, rather than the whole page state, so nothing
// outside this file starts depending on the shape of `app`.
//
// The first four are questions about the radio and the log's own state, not
// commands: what band are we on, are we keying right now, which mode and which
// TRX is selected. The PA palette needs the first to notice that the amplifier
// is standing on a different band than the radio, and the second to grey out
// TUNE while the radio is transmitting.
//
// The last three are the exception, added 2026-09-07 for the RTTY palette, and
// they ARE commands -- so they are named for exactly what they do and nothing
// more. focusedField() has to be separate from insertWord() because an in-page
// palette's own click blurs Call/Exch before any click handler runs: the
// answer must be taken on pointerdown, while it is still true. Same race
// log.js already documents one step later, around selectTrx().
//
// setRunMode() joined them for the DXC split pane: handing over a spot to work
// means switching to S&P, which the BroadcastChannel path below does for
// itself. The embedded cluster deliberately does NOT use that channel -- it
// calls in here synchronously, inside the click's own task, because that is
// what makes the caret land in Call -- so it needs the mode switch as a
// separate call rather than as a side effect of delivering a word. It stays a
// command named for what it does, not a door onto `app`.
//
// workSpot() joined them 2026-09-24, because insertWord(call, trx, null) was
// the wrong door for a spot: `null` means "wherever the operator is working",
// and once the first spot had filled Call that answer is Exch -- so the SECOND
// spot clicked in the split pane landed in the exchange. That rule exists for
// a clicked RTTY token, which may be a piece of the exchange; a spot is always
// a callsign. One command now does both halves of working a spot, for the
// embedded pane and the channel alike, so the two cannot drift apart again.
//
// tuneTo() joined them 2026-09-18 for the PA palette's tuning-segment scale,
// whose arrows retune the radio to the centre of the neighbouring segment. It
// deliberately carries NO side effects -- no run-mode change, no caret move --
// because tuning the amplifier is not working a spot. It is the same command
// the DXC band map below issues, which is why that one now calls it too rather
// than keeping its own copy of the two endpoints.
//
// tuneTrx() joined them 2026-09-28, when that scale stopped following the
// log's active TRX: it now tunes the radio the AMPLIFIER follows, which the
// firmware learns from the amplifier's daemon and which need not be the one
// being logged on. tuneTo() stays for callers that do mean the active TRX.
//
// logFrequency() joined them 2026-09-26 for the DXC pane's BAND by TRX filter,
// which follows the band being LOGGED -- so, unlike frequency(), it also
// answers from the manual field while the TRX is disconnected. It reads that
// field rather than app.frequency, because a disconnect leaves app.frequency
// holding the radio's last value, and an empty field has to read as "unknown"
// there, not as the band the radio was on before it went away. frequency()
// keeps its connected-only meaning: the PA palette must not follow a typed
// number.
//
// restoreCaret() joined them 2026-11-15: focus back to Call or Exch, whichever
// the operator was in ("The caret's home" below). For a palette control
// that has to take the focus to work -- the statistics select -- and for the
// DXC pane, whose clicks never reach this document's own listener.
window.LogRadio = {
  frequency: () => (app.connected ? app.frequency : 0),
  logFrequency: () => {
    if (app.connected) return app.frequency || 0;
    const hz = Math.round(parseFloat(sbManualFreq.value.replace(',', '.')) * 1000);
    return hz > 0 ? hz : 0;
  },
  tx:        () => !!app.tx,
  mode:      () => app.mode,
  activeTrx: () => app.activeTrx,
  focusedField: () => focusedLogField(),
  restoreCaret: () => restoreCaret(),
  insertWord: (word, trx, field) => insertWordIntoLog(word, trx, field),
  setRunMode: (m) => setRunMode(m),
  runMode:    () => app.runMode,
  workSpot:   (call, trx) => workDxcSpot(call, trx),
  tuneTo:     (hz, reqId) => tuneActiveTrx(hz, reqId),
  tuneTrx:    (trx, hz, reqId) => tuneTrx(trx, hz, reqId),
};

// Put the selected TRX on a frequency.
function tuneActiveTrx(hz, reqId) {
  return tuneTrx(app.activeTrx, hz, reqId);
}

// Put TRX 1, 2 or 3 on a frequency. Two endpoints, because TRX1 is this box's
// own radio and TRX2/3 are peers reached over TrxNet -- the split every
// command in this file has to make.
//
// Returns whether anything was sent, so a caller can tell "refused" from
// "done": an unconfigured OI3 slot has no route at all, and a caller that
// assumed success would leave its own UI claiming a retune that never left.
function tuneTrx(trxNum, hz, reqId) {
  const freqHz = Math.round(Number(hz) || 0);
  if (!freqHz || (trxNum !== 1 && trxNum !== 2 && trxNum !== 3)) return false;

  if (trxNum === 2 && !app.trxOi3[1]) return false;   // TRX2 not configured
  if (trxNum === 3 && !app.trxOi3[2]) return false;   // TRX3 not configured

  if (trxNum === 1) {
    fetch('/cmd', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        type: 'setFrequency', reqId: reqId || 'log-tune', frequency: freqHz
      })
    }).catch(() => {});
  } else {
    fetch('/oi3/set-hz', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ trx: trxNum, hz: freqHz })
    }).catch(() => {});
  }
  return true;
}

// ── /state polling ────────────────────────────────────────────────────────────

function pollState() {
  clearTimeout(app._pollTimer);
  const trxIdx = app.activeTrx - 1;
  const isOi3  = app.trxOi3[trxIdx] && trxIdx > 0;
  const url    = isOi3 ? '/oi3/state?trx=' + (trxIdx + 1) : '/state';
  fetch(url)
    .then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(data => {
      applyState(data);
      app._pollTimer = setTimeout(pollState, 500);
    })
    .catch(() => {
      applyDisconnected();
      app._pollTimer = setTimeout(pollState, 1000);
    });
}

// ── AUD1 session role polling ─────────────────────────────────────────────────
//
// Separate from pollState()/mode above -- this is a firmware-authoritative
// fact (js8_session.h's "role", grilled 2026-08-28), not this TRX's own CI-V
// state, and readable regardless of which browser/computer JS8Call or
// RTTY-ICOM happens to be open in. A few seconds is plenty: it only decides
// what a USB-D/LSB-D QSO gets tagged/keyed as, never anything time-critical.
// Read-only GET -- QRPLOG never claims the lock itself.
function pollAud1Role() {
  clearTimeout(app._aud1RoleTimer);
  fetch('/js8/session', {cache: 'no-store'})
    .then(r => r.json())
    .then(data => { app.aud1Role = data.held ? String(data.role || '') : ''; })
    .catch(() => { app.aud1Role = ''; })
    .then(() => renderFreeTx())
    .finally(() => { app._aud1RoleTimer = setTimeout(pollAud1Role, 3000); });
}

function applyState(data) {
  app.connected = !!data.connected;
  if (typeof data.dxcConnected === 'boolean') {
    app.dxcConnected = data.dxcConnected;
  }
  if (data.fwRev && !app.fwRev) {
    app.fwRev = String(data.fwRev);
    if (window.setFwRev) {
      window.setFwRev(app.fwRev);
    } else {
      const el = document.getElementById('topbarFw');
      if (el) el.textContent = 'FW ' + app.fwRev;
    }
  }

  // Update frequency/mode/tx only when radio is actually connected —
  // when disconnected, preserve manually entered values
  if (app.connected) {
    app.frequency = data.frequency || 0;
    app.tx        = !!data.tx;
    if (app.tx) _txSeenAt = Date.now();
    app.bkin      = data.vox;
    const newMode = (data.mode || 'USB').trim();
    if (newMode !== app.mode) {
      app.mode = newMode;
      const d = rstDefault(app.mode);   // '' on UNK — leave the fields as they are
      if (d && !app.rstSentDirty) inpRst.value     = d;
      if (d && !app.rstRcvdDirty) inpRstRcvd.value = d;
    }
  }

  renderStatusBar();
  renderConnStatus();
  try { _updateDxcBand(app.connected ? app.frequency : 0, app.dxcConnected); } catch (_) {}
  followRadioInSearch();
}

function applyDisconnected() {
  app.connected = false;
  renderStatusBar();
  renderConnStatus();
  try { _updateDxcBand(0, app.dxcConnected); } catch (_) {}
}

// ── Status bar rendering ──────────────────────────────────────────────────────

function renderStatusBar() {
  if (app.connected) {
    sbFreqModeGroup.style.display = '';
    sbManualGroup.style.display   = 'none';
    sbFreq.textContent = formatFreq(app.frequency);
    sbMode.textContent = app.mode || '---';
  } else {
    sbFreqModeGroup.style.display = 'none';
    sbManualGroup.style.display   = '';
  }
  // Grilled 2026-08-29: shown for exactly the mode groups RTTY-ICOM's own
  // audio-stream TX hand-off (sendViaRttyIcomPage(), docs/rtty-implementace.md
  // §8.3) applies to -- 'RTTY' (RTTY/RTTY-R, the FSK-backend keying path) and
  // 'DATA' (USB-D/LSB-D, the audio-stream path) -- reusing LogMacros.modeGroup()
  // rather than a second, drifting copy of that mode list.
  //
  // Second condition since 2026-09-07: the palette this now opens needs the
  // ICOM-LAN audio link to be configured at all, which LanGate.read() answers
  // from the saved setup. Only a definite NO hides it -- lanReady() is null
  // until that answer arrives, and hiding the button for those few hundred
  // milliseconds would make it flicker in on every single load. A click
  // landing inside that window opens a palette the panel then closes again
  // once it learns there is no link.
  const rttyPopupMg = app.connected ? LogMacros.modeGroup(app.mode) : 'NONE';
  const rttyModeOk = rttyPopupMg === 'RTTY' || rttyPopupMg === 'DATA';
  const rttyLanOk = !window.RttyPanel || window.RttyPanel.lanReady() !== false;
  btnRttyPopup.hidden = !(rttyModeOk && rttyLanOk);
  // JTTY is audio only: USB-D/LSB-D, never real RTTY/FSK.
  const jttyLanOk = !window.JttyPanel || window.JttyPanel.lanReady() !== false;
  if (btnJttyPopup) btnJttyPopup.hidden = !(rttyPopupMg === 'DATA' && jttyLanOk);
  // CW: only once the palette is loaded (a build with DeepCW, loadLogDeepCw)
  if (btnCwPopup) btnCwPopup.hidden = !(window.CwPanel && rttyPopupMg === 'CW' &&
                                        window.CwPanel.lanReady() !== false);
  // Preserve DXCC while call field has content; clear only when empty
  if (inpCall.value.trim()) {
    updateDxccFromCall();
  } else {
    renderDxccStatus(null);
  }
  renderFreeTx();
}

const sbDxccGroup      = document.getElementById('sbDxccGroup');
const sbExchLocGroup   = document.getElementById('sbExchLocGroup');
const sbExchLoc        = document.getElementById('sbExchLoc');
const sbExchAz         = document.getElementById('sbExchAz');
const sbExchQrb        = document.getElementById('sbExchQrb');
const azIndicator      = document.getElementById('azIndicator');
const sbFreqModeGroup  = document.getElementById('sbFreqModeGroup');
const sbManualGroup    = document.getElementById('sbManualGroup');
const sbManualFreq     = document.getElementById('sbManualFreq');
const sbManualMode     = document.getElementById('sbManualMode');

function renderDxccStatus(dxcc) {
  document.getElementById('whoCountry').textContent = dxcc ? dxcc.country || '' : '';
  document.getElementById('whoWhere').textContent = !dxcc ? '' : [
    dxcc.qrbKm != null ? dxcc.qrbKm + ' km' : '', dxcc.azimuthDeg != null ? dxcc.azimuthDeg + '°' : '',
    dxcc.cqZone ? 'CQ ' + dxcc.cqZone : '', dxcc.ituZone ? 'ITU ' + dxcc.ituZone : ''].filter(Boolean).join(', ');
  if (!dxcc) {
    sbDxccGroup.style.display = 'none';
    azIndicator.classList.remove('az-active');
    return;
  }
  sbDxccGroup.style.display = '';
  if (dxcc.azimuthDeg != null) {
    azIndicator.textContent = '↑';
    azIndicator.style.transform = 'rotate(' + dxcc.azimuthDeg + 'deg)';
    azIndicator.classList.add('az-active');
  } else {
    azIndicator.classList.remove('az-active');
  }
  // Phase 2 will call renderDxccStatus(result) with populated data:
  // { continent, country, mainPrefix, cqZone, ituZone, utcOffset, qrbKm, azimuthDeg }
  sbContinent.textContent = dxcc.continent   || '--';
  sbCountry.textContent   = dxcc.country     || '--';
  sbPrefix.textContent    = dxcc.mainPrefix  || '--';
  sbCq.textContent        = dxcc.cqZone ? 'CQ-' + dxcc.cqZone : 'CQ--';
  sbItu.textContent       = dxcc.ituZone ? 'ITU-' + dxcc.ituZone : 'ITU--';
  sbUtc.textContent       = dxcc.utcOffset != null ? 'utc ' + dxcc.utcOffset : 'utc --';
  sbQrb.textContent       = dxcc.qrbKm  != null ? 'QRB ' + dxcc.qrbKm + 'km' : 'QRB --';
  sbAz.textContent        = dxcc.azimuthDeg != null ? 'Az ' + dxcc.azimuthDeg + '°' : 'Az --';
}

// ── VOACAP palette (native Linux only, data/voacap.js) ──────────────────────
// /dxcinfo says "voacap" only where the build computes it; the box never loads
// the script. The icon sits after the country in the DXCC status (Az is the
// first thing a narrow status bar cuts off), Alt+V does the same,
// and the DX cluster in the split pane opens this document's palette too (so
// it floats over the whole log). While it is open it follows the Call field.

let _voaTimer = 0;
let _voaPending = '';
let _voaOwned = '';     // the call this page last opened; a DXC spot is not followed

// ── CW palette (DeepCW) ──────────────────────────────────────────────
// PC/RPi/Windows builds only: /health.json says "deepCw" and then the
// scripts of <template id="deepCwScripts"> are loaded one after another
// (log-cw-panel.js needs DeepCwNet); the box never fetches them.
function loadLogDeepCw() {
  // log.js runs before the parser reaches the template at the end of <body>
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadLogDeepCw, { once: true });
    return;
  }
  const t = document.getElementById('deepCwScripts');
  if (!t || !t.content || loadLogDeepCw.on) return;
  loadLogDeepCw.on = true;
  fetch('/health.json', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(h => {
      if (!h || h.deepCw !== true) return;
      const srcs = Array.from(t.content.querySelectorAll('script[src]'), s => s.getAttribute('src'));
      return srcs.reduce((chain, src) => chain.then(() => new Promise((ok, fail) => {
        const sc = document.createElement('script');
        sc.src = src;
        sc.onload = ok;
        sc.onerror = () => fail(new Error(src));
        document.head.appendChild(sc);
      })), Promise.resolve());
    })
    .catch(() => {});
}

function loadLogVoacap() {
  const t = document.getElementById('voaJs');
  if (window.Voacap || !t || loadLogVoacap.on) return;
  loadLogVoacap.on = true;
  const sc = document.createElement('script');
  sc.src = t.content.querySelector('script').getAttribute('src');
  sc.onload = () => {
    const box = document.getElementById('sbVoacap');
    if (!box || !window.Voacap) return;
    box.innerHTML = Voacap.icon;
    box.hidden = false;
    const btn = box.querySelector('.voa-ico');
    // the caret stays in Call
    btn.addEventListener('mousedown', e => e.preventDefault());
    btn.addEventListener('click', e => { e.preventDefault(); openLogVoacap(); });
  };
  document.head.appendChild(sc);
}

// ── IonoSpotter's map (data/iono-map.js), on in SETUP → DX Cluster ──────────
// The DX cluster's button in the split pane opens this document's palette, so
// it can lie anywhere over the log; one left open comes back with the page.
function loadLogIonoMap(info) {
  const t = document.getElementById('ionoJs');
  if (window.IonoMap || !t || loadLogIonoMap.on) return;
  loadLogIonoMap.on = true;
  const sc = document.createElement('script');
  sc.src = t.content.querySelector('script').getAttribute('src');
  sc.onload = () => IonoMap.setup(info, 'log');
  document.head.appendChild(sc);
}

function openLogVoacap() {
  const call = inpCall.value.trim().toUpperCase();
  if (!window.Voacap || !call) return false;
  Voacap.open({ call, khz: (app.frequency || 0) / 1000, mode: app.mode || '' });
  _voaOwned = call;
  return true;
}

function toggleLogVoacap() {
  if (!window.Voacap) return;
  if (Voacap.isOpen() && Voacap.openCall() === inpCall.value.trim().toUpperCase()) Voacap.close();
  else openLogVoacap();
}

// An open palette follows a new call typed into Call, once typing pauses --
// only while it shows what Call opened (a spot from the DXC pane stays).
// updateDxccFromCall() also runs on every /state render, so the timer is
// re-armed only when the call itself changed -- else the polls would keep
// pushing it away.
function followLogVoacap(dxcc) {
  if (!window.Voacap || !Voacap.isOpen() || !dxcc || Voacap.openCall() !== _voaOwned) return;
  const call = inpCall.value.trim().toUpperCase();
  if (call === Voacap.openCall() || call === _voaPending) return;
  _voaPending = call;
  clearTimeout(_voaTimer);
  _voaTimer = setTimeout(() => {
    _voaPending = '';
    const now = inpCall.value.trim().toUpperCase();
    if (now && now !== Voacap.openCall() && Voacap.openCall() === _voaOwned) openLogVoacap();
  }, 600);
}

// ── Exchange locator preview (VHF/UHF — triggered on spacebar in inpExch) ────

function updateExchLocatorPreview() {
  if (app.frequency <= 49_000_000) {
    sbExchLocGroup.style.display = 'none';
    return;
  }
  const text = inpExch.value;
  const m    = text.match(/(?:^| )([A-R]{2}[0-9]{2}[A-X]{2})(?= |$)/i);
  if (!m) {
    sbExchLocGroup.style.display = 'none';
    return;
  }
  const loc   = m[1].toUpperCase();
  const myLoc = (window._logSettings && window._logSettings.myLocator) || window._deviceLocator || '';
  sbExchLoc.textContent = loc;
  if (myLoc && window.DXCC) {
    const dxPos = DXCC.locatorToLatLon(loc);
    const myPos = DXCC.locatorToLatLon(myLoc);
    if (dxPos && myPos) {
      const { qrbKm, azimuthDeg } = DXCC.calculateQrbAzimuth(
        myPos.lat, myPos.lon, dxPos.lat, dxPos.lon
      );
      sbExchAz.textContent  = azimuthDeg + '°';
      sbExchQrb.textContent = qrbKm + ' km';
      azIndicator.textContent = '↑';
      azIndicator.style.transform = 'rotate(' + azimuthDeg + 'deg)';
      azIndicator.classList.add('az-active');
    } else {
      sbExchAz.textContent  = '--';
      sbExchQrb.textContent = '--';
    }
  } else {
    sbExchAz.textContent  = '--';
    sbExchQrb.textContent = '--';
  }
  sbExchLocGroup.style.display = '';
}

// ── Connection status indicator ───────────────────────────────────────────────

function renderConnStatus() {
  trxButtons.forEach((b, i) => {
    b.classList.remove('trx-conn-ok', 'trx-conn-off');
    if (i === app.activeTrx - 1) {
      b.classList.add(app.connected ? 'trx-conn-ok' : 'trx-conn-off');
    }
  });
}

// ── Hint message (auto-clear) ─────────────────────────────────────────────────

function showHint(msg, durationMs) {
  logHint.textContent = msg;
  clearTimeout(app._hintTimer);
  app._hintTimer = setTimeout(() => { logHint.textContent = ''; }, durationMs || 2000);
}

// ── Auto-backup: helpers, idle timer, close warning (C + D) ──────────────────

function _backupFileTs(d) {
  const p = n => String(n).padStart(2, '0');
  return String(d.getUTCFullYear()) + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
         '-' + p(d.getUTCHours()) + p(d.getUTCMinutes());
}

function _idbGetAllStore(db, storeName) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror   = e  => reject(e.target.error);
  });
}

// LOGSYNC's datasyncDb, but only if LOGSYNC already created it. Opening a
// database that does not exist CREATES it -- at version 1 and with no stores --
// and datasync.js asks for version 1 as well, so its own upgrade (the one that
// makes sync_state and devices) would then never run and LOGSYNC would fail on
// its first transaction in that browser. This is what the BACKUP button used to
// do to a browser that had never opened LOGSYNC. Aborting the upgrade leaves no
// database behind; null means "LOGSYNC has nothing here".
function _openSyncDbIfExists() {
  return new Promise(resolve => {
    let r;
    try { r = indexedDB.open('datasyncDb', 1); } catch (_) { resolve(null); return; }
    r.onupgradeneeded = e => { try { e.target.transaction.abort(); } catch (_) {} };
    r.onsuccess = e => resolve(e.target.result);
    r.onerror   = e => { if (e && e.preventDefault) e.preventDefault(); resolve(null); };
    r.onblocked = () => resolve(null);
  });
}

// The whole QSO database as one object -- what the JSON backup file holds, and
// what GIT LOG SYNC (log-git-sync.js) reshapes into the file it keeps in git.
async function buildBackup() {
  const now = new Date();
  const cdb = await LogDB.openDb();
  const [logs, qso, settings] = await Promise.all([
    _idbGetAllStore(cdb, 'logs'),
    _idbGetAllStore(cdb, 'qso'),
    _idbGetAllStore(cdb, 'settings'),
  ]);

  let syncState = [], devices = [];
  const sdb = await _openSyncDbIfExists();
  if (sdb) {
    try {
      [syncState, devices] = await Promise.all([
        _idbGetAllStore(sdb, 'sync_state').catch(() => []),
        _idbGetAllStore(sdb, 'devices').catch(() => []),
      ]);
    } catch (_) {}
    sdb.close();
  }

  return {
    export_version: 1,
    exported_at:    now.toISOString(),
    stores:         { logs, qso, settings, sync_state: syncState, devices },
  };
}

async function backupDb() {
  const backup = await buildBackup();
  const fname  = _backupFileTs(new Date(backup.exported_at)) + '-QSO-database.json';
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = fname; a.click();
  URL.revokeObjectURL(url);
  return fname;
}

function _beforeUnloadHandler(e) {
  e.preventDefault();
  e.returnValue = '';
}

function _disarmBeforeUnload() {
  window.removeEventListener('beforeunload', _beforeUnloadHandler);
}

// The button the backup state is shown on. It used to be BACKUP; GIT LOG SYNC
// replaced it, and while git is not set up it still carries this file's
// auto-backup state exactly as BACKUP did.
function _backupBtn() {
  return document.getElementById('btnGitSync');
}

// Once GIT LOG SYNC is configured it owns "unsaved QSOs" -- its own counter,
// colour and close warning -- and the 30-minute download stops: syncing is the
// backup then, and a file landing in Downloads every half hour is just noise.
function _gitSyncOwnsBackup() {
  return !!(window.LogGitSync && window.LogGitSync.isConfigured());
}

function _onBackupDone() {
  _qsoSinceBackup = 0;
  _disarmBeforeUnload();
  const btn = _backupBtn();
  if (btn) btn.classList.remove('btn-backup-pending');
}

// Called by log-git-sync.js the moment git becomes configured: whatever this
// file had armed (timer, colour, close warning) is no longer its business.
function disarmAutoBackup() {
  clearTimeout(_backupIdleTimer);
  _backupIdleTimer = null;
  _onBackupDone();
}

function _resetBackupTimer() {
  clearTimeout(_backupIdleTimer);
  _backupIdleTimer = setTimeout(async () => {
    if (_gitSyncOwnsBackup()) return;
    try {
      const fname = await backupDb();
      showHint('Auto-backup: ' + fname);
      _onBackupDone();
    } catch (err) {
      showHint('Auto-backup failed: ' + (err.message || err));
    }
  }, BACKUP_IDLE_MS);
}

function _onQsoBackupHook() {
  if (_gitSyncOwnsBackup()) return;
  _qsoSinceBackup++;
  _resetBackupTimer();
  if (_qsoSinceBackup === 1) {
    const btn = _backupBtn();
    if (btn) btn.classList.add('btn-backup-pending');
    window.addEventListener('beforeunload', _beforeUnloadHandler);
  }
}

// ── RUN / S&P toggle ──────────────────────────────────────────────────────────

function setRunMode(mode) {
  app.runMode = mode;  // 'RUN' | 'SP'
  btnRunMode.innerHTML = mode === 'RUN' ? 'R<u>U</u>N' : 'S&amp;P';
  // RUN: show *?, hide check  /  S&P: show check, hide *?
  btnCallQ.classList.toggle('btn-action-hidden', mode !== 'RUN');
  btnCheck.classList.toggle('btn-action-hidden', mode !== 'SP');
  updateMacroPreview();
  // The RTTY palette's AUTOTUNE exists in S&P only.
  if (window.RttyPanel && window.RttyPanel.setRunMode) window.RttyPanel.setRunMode(mode);
}

btnRunMode.addEventListener('click', () => {
  setRunMode(app.runMode === 'RUN' ? 'SP' : 'RUN');
  restoreCaret();
});

// ── TRX switching helper ──────────────────────────────────────────────────────

function selectTrx(n) {
  const btn = trxButtons[n - 1];
  if (!btn || btn.style.display === 'none') return;
  btn.click();
}

// ── Help modal ────────────────────────────────────────────────────────────────

function openHelpModal() {
  document.getElementById('helpModal').classList.remove('lm-hidden');
}
function closeHelpModal() {
  document.getElementById('helpModal').classList.add('lm-hidden');
}

document.getElementById('btnHelp').addEventListener('click', openHelpModal);

// ── RTTY palette ───────────────────────────────────────────────────────────
// This button opened /rtty.html as a small pop-up until 2026-09-07. It now
// opens an in-page palette instead (log-rtty-panel.js, which owns the click
// handler) -- because a word clicked in a separate WINDOW hands the log the
// text and the caret but not the keyboard, so the operator's next Enter went
// to the pop-up. The full page is still one click away under the DATA tab,
// and is where every RTTY setting and the gain calibration still live.
document.getElementById('helpModalClose').addEventListener('click', closeHelpModal);
document.getElementById('helpModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeHelpModal();
});

// ── Journal: the last QSO stays visible ──────────────────────────────────────
//
// The journal is a flex:1 scroller with everything else -- dupe panel, band
// map, status bar, inputs, macro preview, button bar -- stacked BELOW it and
// flex-shrink:0, and its rows are pinned to the bottom by .log-journal-spacer.
// So when any of that chrome grows, the journal's viewport shrinks from the
// bottom while the browser keeps scrollTop, which is measured from the TOP. The
// newest QSO -- the one being worked -- slides out of sight by exactly the
// number of pixels the chrome gained. It looks like something covered it;
// nothing did, the scroll position simply came loose.
//
// The contract: a journal that was at the bottom is put back there after any
// height change. A journal the operator had scrolled UP is left alone -- the
// last QSO may only be hidden by their own scrolling.
//
// Three things make this less obvious than it sounds:
//
//   * `stuck` cannot be measured inside the ResizeObserver. RO runs after
//     layout, so by then clientHeight is already the new (smaller) one while
//     scrollTop is still the old one: the formula returns the size of the
//     shrink, which is indistinguishable from "the operator scrolled up by that
//     much". The flag therefore has to be kept continuously, from `scroll`.
//
//   * scroll events are delivered BEFORE ResizeObserver callbacks in a frame.
//     That is what normally makes this work -- growing chrome does not clamp
//     scrollTop, so no scroll event fires and the flag survives to be read. But
//     it also means a wheel turn landing in the same frame as an arriving dupe
//     panel would compute stuck=false from post-shrink geometry. Hence the
//     guard: a sample taken while the height no longer matches what RO last
//     recorded is dropped, and that frame's decision is left to RO.
//
//   * scrollTop, not scrollIntoView(). The body scrolls horizontally too on
//     narrow screens (see syncJournalHScroll below); scrollIntoView would
//     rewrite scrollLeft and slide the columns out from under the header.
const JournalBottom = (function () {
  const body = document.getElementById('logJournalBody');
  let stuck = true;               // a fresh journal is at its own bottom
  // The height the observer last acted on. Seeded from the real one rather
  // than 0 so the scroll handler is live before the observer's first callback,
  // and so a browser without ResizeObserver still tracks the flag correctly --
  // it just loses the automatic re-pin, which is where it started.
  let h = body ? body.clientHeight : 0;

  // On a phone the newest QSO is on top (log.css, column-reverse): the same end
  // of the journal, but there scrollTop counts from the bottom and is negative.
  function pin() {
    if (!body) return;
    const reversed = getComputedStyle(body).flexDirection === 'column-reverse';
    body.scrollTop = reversed ? -body.scrollHeight : body.scrollHeight;
  }

  if (body) {
    body.addEventListener('scroll', () => {
      if (body.clientHeight !== h) return;   // a resize is in flight -- RO owns it
      stuck = body.scrollHeight - Math.abs(body.scrollTop) - body.clientHeight < 4;
    });

    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        if (body.clientHeight === h) return; // width-only change: not ours
        h = body.clientHeight;
        if (stuck) pin();
      }).observe(body);
    }
  }

  return { isStuck: () => stuck, pin };
})();

// ── Journal text size ─────────────────────────────────────────────────────────
//
// Alt+ and Alt- scale the logged QSOs, exactly as the DX cluster's own + / -
// buttons scale its spot table: same 0.6 - 2.5 range in tenths, same reason.
// The operator's screen is not the one this was written on, and a log read from
// two metres away across the shack is a different document from one read at
// arm's length. Keys rather than buttons here because the bottom bar is full
// and the log is worked from the keyboard anyway.
//
// The zoom is a single CSS variable on #logJournal; log.css multiplies the row
// and header type AND every column width by it, because .jcol clips.

const JOURNAL_ZOOM_KEY  = 'wifilt-log-journal-zoom';
const JOURNAL_ZOOM_MIN  = 0.6;
const JOURNAL_ZOOM_MAX  = 2.5;
const JOURNAL_ZOOM_STEP = 0.1;
let journalZoom = 1;

function applyJournalZoom(persist) {
  journalZoom = Math.max(JOURNAL_ZOOM_MIN, Math.min(JOURNAL_ZOOM_MAX, journalZoom));
  const journal = document.getElementById('logJournal');
  if (journal) journal.style.setProperty('--jzoom', String(journalZoom));
  if (persist) {
    try { localStorage.setItem(JOURNAL_ZOOM_KEY, String(journalZoom)); } catch (_) {}
  }
}

// The newest QSO is the one being worked, and it lives at the BOTTOM of the
// journal. Rows that grow under a scroll position measured from the top would
// push it out of sight, so a journal that was at the bottom is put back there.
//
// This one place still has to pin by hand, because JournalBottom's observer
// will not catch it: the zoom changes the journal's CONTENT -- every row gets
// taller -- and an observer watches a BOX. The header does scale with it, but
// between 1.0 and 1.1 that is 1.4px against an integer clientHeight, so the
// rounding can swallow the whole signal while scrollHeight moves by tens of
// pixels. The flag is read before the change and acted on after it, so what
// "at the bottom" means is still defined in exactly one place.
function stepJournalZoom(delta) {
  const stuck = JournalBottom.isStuck();
  journalZoom = Math.round((journalZoom + delta) * 10) / 10;
  applyJournalZoom(true);
  if (stuck) JournalBottom.pin();
}

(function loadJournalZoom() {
  try {
    const stored = Number(localStorage.getItem(JOURNAL_ZOOM_KEY));
    if (stored) journalZoom = stored;
  } catch (_) {}
  applyJournalZoom(false);
})();

// ── Global hotkeys ────────────────────────────────────────────────────────────

// Under Alt the browser reports the character the *layout* produced, not the
// letter printed on the keycap. With CapsLock on, Alt+U arrives as key "U"; on
// macOS Option+U is a dead key ("Dead"), Option+W is "∑" and Option+1 is "¡".
// Matching on key alone therefore killed exactly the letter shortcuts while the
// digits and Enter went on working. e.code names the physical key, which no
// layout and no CapsLock can move; key stays as the fallback for the rare input
// method that reports no code at all.
function altHotkey(e, codes, key) {
  if (!e.altKey || e.ctrlKey || e.shiftKey) return false;   // AltGr is Ctrl+Alt
  if (e.code) return codes.includes(e.code);
  return typeof e.key === 'string' && e.key.toLowerCase() === key;
}

// Alt+ and Alt- need their own matcher, on two counts. Shift is ALLOWED: on a US
// layout "+" IS Shift+Equal, so the rule that guards the letter shortcuts would
// refuse the very keystroke the operator makes. And the character is worth
// looking at even when a code came with it -- layouts move + and - around the
// board, and a keyboard that puts either of them somewhere unexpected still
// says so in e.key. AltGr (Ctrl+Alt) is still refused, as everywhere else.
//
// e.key is consulted only AFTER the digit shortcuts have had the event, which
// is what keeps Alt+1 selecting TRX1 on a Czech layout, where the 1 key carries
// "+" unshifted. That operator has the numpad, and the physical =/- keys.
function altSizeHotkey(e, codes, keys) {
  if (!e.altKey || e.ctrlKey) return false;
  if (e.code && codes.includes(e.code)) return true;
  return typeof e.key === 'string' && keys.includes(e.key);
}

document.addEventListener('keydown', e => {
  // Esc — close help modal, then QSO edit dialog
  if (e.key === 'Escape') {
    const help = document.getElementById('helpModal');
    if (help && !help.classList.contains('lm-hidden')) {
      closeHelpModal();
      return;
    }
    const modal = document.getElementById('qsoEditModal');
    if (modal && !modal.classList.contains('lm-hidden')) {
      closeQsoEdit();
      return;
    }
    // The Alt+K message bar closes on Esc wherever the focus is, and the same
    // keystroke still stops a transmission in progress -- by the rule the
    // call search below keeps too: aborting stays ONE key away.
    if (freeTxIsOpen()) {
      if (txLikelyRunning()) abortTransmission();
      closeFreeTx();
      return;
    }
    // The call search gets Esc only while nothing is going out. Aborting a
    // transmission has to stay ONE keystroke away -- an operator who hears
    // themselves sending the wrong thing must not have to notice a palette is
    // open first. txLikelyRunning() is deliberately pessimistic about that:
    // see its own comment for the half-second /state hole it closes.
    if (_searchArmed && !txLikelyRunning()) {
      disarmCallSearch();
      return;
    }
    abortTransmission();
    return;
  }
  // Home / End — straight to Call / Exch from anywhere on the page, the caret
  // at the end of what is already there (2026-11-15). Inside the entry row
  // that replaces the keys' own "start / end of the line", which is the point:
  // the row is short and the jump is what an operator mid-QSO reaches for.
  // Everywhere else that is typed into -- the Alt+K message, the call search,
  // the manual frequency, a palette's settings, any dialog -- Home and End
  // keep their ordinary meaning. Shift/Ctrl+Home/End are never taken.
  if ((e.key === 'Home' || e.key === 'End') &&
      !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    const a = document.activeElement;
    if (!anyLogDialogOpen() && (isEntryField(a) || !keepsFocusOnClick(a))) {
      e.preventDefault();
      jumpToField(e.key === 'Home' ? inpCall : inpExch);
    }
    return;
  }
  // Alt+1/2/3 — select TRX
  for (const n of [1, 2, 3]) {
    if (altHotkey(e, ['Digit' + n, 'Numpad' + n], String(n))) {
      e.preventDefault();
      selectTrx(n);
      return;
    }
  }
  // Alt+ / Alt− — text size of the logged QSOs. After the digits on purpose:
  // see altSizeHotkey().
  if (altSizeHotkey(e, ['Equal', 'NumpadAdd'], ['+', '='])) {
    e.preventDefault();
    stepJournalZoom(JOURNAL_ZOOM_STEP);
    return;
  }
  if (altSizeHotkey(e, ['Minus', 'NumpadSubtract'], ['-', '_'])) {
    e.preventDefault();
    stepJournalZoom(-JOURNAL_ZOOM_STEP);
    return;
  }
  // Alt+U — toggle RUN / S&P
  if (altHotkey(e, ['KeyU'], 'u')) {
    e.preventDefault();
    setRunMode(app.runMode === 'RUN' ? 'SP' : 'RUN');
    inpCall.focus();
    return;
  }
  // Alt+W — clear all input fields
  if (altHotkey(e, ['KeyW'], 'w')) {
    e.preventDefault();
    clearForm();
    renderDxccStatus(null);
    inpCall.focus();
    return;
  }
  // Alt+G — the global switch on the input row, which widens the duplicate half
  // of the call search to every log. Through the checkbox and its change event,
  // not through a flag: that one handler already stores the setting and re-runs
  // an armed search, so the key cannot drift away from the click.
  //
  // The palette keeps its OWN global switch, and this does not touch it -- the
  // two answer different questions and have different defaults.
  if (altHotkey(e, ['KeyG'], 'g')) {
    e.preventDefault();
    const chk = document.getElementById('chkGlobalSearch');
    if (chk) {
      chk.checked = !chk.checked;
      chk.dispatchEvent(new Event('change', { bubbles: true }));
      showHint(chk.checked ? 'Global search ON — all logs' : 'Global search OFF — this log');
    }
    inpCall.focus();
    return;
  }
  // Alt+K — the free-text message bar. Not over an open dialog: it would take
  // the focus from underneath it.
  if (altHotkey(e, ['KeyK'], 'k')) {
    e.preventDefault();
    const dialogOpen = ['helpModal', 'qsoEditModal'].some(id => {
      const m = document.getElementById(id);
      return m && !m.classList.contains('lm-hidden');
    });
    if (!dialogOpen) openFreeTx();
    return;
  }
  // Alt+S — the statistics palette (log-stats.js): QSOs per band and mode,
  // multipliers out of EXCH. Opens and closes without moving the caret; Esc is
  // deliberately not its way out -- Esc stays the transmission abort.
  if (altHotkey(e, ['KeyS'], 's')) {
    e.preventDefault();
    if (window.LogStats) window.LogStats.toggle();
    return;
  }
  // Alt+V — the VOACAP palette for the call in Call (native Linux only; no-op
  // on the box). A second Alt+V on the same call closes it; the caret stays.
  if (altHotkey(e, ['KeyV'], 'v')) {
    e.preventDefault();
    toggleLogVoacap();
    return;
  }
  // Alt+T — the RTTY palette's AUTOTUNE: retune the dial onto the received
  // signal. S&P only, like the pill; the palette refuses it itself when it is
  // closed or cannot (wrong mode, no audio, transmitting). The caret stays put.
  if (altHotkey(e, ['KeyT'], 't')) {
    e.preventDefault();
    if (app.runMode === 'SP' && window.RttyPanel && window.RttyPanel.autotune)
      window.RttyPanel.autotune();
    return;
  }
  // Alt+Enter — log current QSO without sending any memory
  if (altHotkey(e, ['Enter', 'NumpadEnter'], 'enter')) {
    e.preventDefault();
    logCurrentQsoOnly();
  }
});

// ── The caret's home ──────────────────────────────────────────────────────────
//
// Asked for 2026-11-15: after ANY click on the page -- a band map setting, a
// palette, the TRX buttons, a blank stretch of the journal -- the caret has to
// end up where it was, Call or Exch, so the next keystroke goes into the QSO.
// The palettes already cancel mousedown on their buttons (pa-panel.js's rule),
// but that covers buttons the palette authors thought of, in palettes written
// after the rule was. This is the net under all of it: one listener, run after
// the click's own handlers have had their say.
//
// What a click may keep the focus in: whatever is typed into or picked from --
// a text field, a number field, a select (its drop-down would close under the
// hand), a textarea, the DXC pane's iframe (dxc.html hands the caret back from
// its side, for the same clicks this one does). Buttons, checkboxes, sliders
// and plain page give it back. Nothing is taken while a dialog is open, while
// the click left a text selection (Ctrl+C must still work on the journal and
// the RX logs), or after a TOUCH: on a phone the focus would pop the on-screen
// keyboard up again on every tap meant to look at the log.
//
// "Where it was" is the last of Call / Exch to hold the focus, tracked on
// focusin -- by the time a click is over, document.activeElement has long
// forgotten it. The Alt+K message bar counts as well while it is open, since
// the click came in the middle of typing into it.
let _caretHome = null;         // inpCall | inpExch -- the last one focused
let _caretInFreeTx = false;    // ...unless the Alt+K bar was focused after it
let _lastPointerType = 'mouse';

function isEntryField(el) {
  return el === inpCall || el === inpExch || el === inpRst || el === inpRstRcvd;
}

function keepsFocusOnClick(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME') return true;
  if (tag !== 'INPUT') return false;
  return !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/i.test(el.type || '');
}

function anyLogDialogOpen() {
  return !!document.querySelector('.lm-modal:not(.lm-hidden)');
}

function caretTarget() {
  if (_caretInFreeTx && freeTxIsOpen()) return inpFreeTx;
  return _caretHome || focusedLogField();
}

// Back where the operator was. focus() alone keeps the caret where it stood
// in the field -- an input remembers its selection across a blur.
function restoreCaret() {
  // A tap on a button must not bring the on-screen keyboard up. With the
  // keyboard already there the operator is typing, and goes on typing.
  if (_lastPointerType === 'touch' && !document.body.classList.contains('kbd-open')) return;
  const f = caretTarget();
  if (f && document.activeElement !== f) f.focus();
}

// Home / End: into the field, caret at the end of what it holds.
function jumpToField(f) {
  f.focus();
  try { f.setSelectionRange(f.value.length, f.value.length); } catch (_) {}
}

document.addEventListener('focusin', e => {
  const t = e.target;
  if (t === inpCall || t === inpExch) { _caretHome = t; _caretInFreeTx = false; }
  else if (t === inpFreeTx) _caretInFreeTx = true;
});

document.addEventListener('pointerdown', e => {
  _lastPointerType = e.pointerType || 'mouse';
}, true);

function caretAfterClick() {
  const a = document.activeElement;
  if (isEntryField(a) || a === inpFreeTx || keepsFocusOnClick(a)) return;
  if (anyLogDialogOpen()) return;
  const sel = window.getSelection ? window.getSelection() : null;
  if (sel && !sel.isCollapsed) return;
  restoreCaret();
}

document.addEventListener('click', e => {
  // detail 0 is a click no pointer made: Enter/Space on a focused button, or
  // a script's el.click() -- selectTrx() among them. Those leave the focus
  // where the keyboard or the script put it.
  if (!e.detail) return;
  if ((e.pointerType || _lastPointerType) === 'touch') return;
  // After every handler of this click, including ones that move the focus on
  // purpose (a clicked spot into Call, a QSO row into its edit dialog).
  setTimeout(caretAfterClick, 0);
}, true);

// A select keeps the focus while it is open, and gives it back once a choice
// is made. Not in a dialog: the log manager's exchange type is followed by more
// of the same form.
document.addEventListener('change', e => {
  const t = e.target;
  if (!t || t.tagName !== 'SELECT' || anyLogDialogOpen()) return;
  setTimeout(() => { if (document.activeElement === t) restoreCaret(); }, 0);
});

// ── TRX selection ─────────────────────────────────────────────────────────────

function updateTrxHeader() {
  const hdr = document.getElementById('jhdrTrx');
  if (hdr) hdr.textContent = app.trxLabels[app.activeTrx - 1] || 'TRX';
}

trxButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    app.activeTrx = Number(btn.dataset.trx);
    trxButtons.forEach(b => b.classList.toggle('btn-trx-active', b === btn));
    // clear stale frequency/mode so a different TRX's values don't leak into the log
    app.frequency = 0;
    app.connected = false;
    sbManualFreq.value = '';
    updateTrxHeader();
    renderStatusBar();
    renderConnStatus();
    try { _updateDxcBand(0, app.dxcConnected); } catch (_) {}
    clearTimeout(app._pollTimer);
    pollState();
    // Back to Call or Exch, wherever the operator was -- by mouse or by
    // Alt+1/2/3 (selectTrx() clicks this very button). Was always Call until
    // 2026-11-15, which pulled a half-typed exchange out from under the caret.
    restoreCaret();
  });
});

// ── Input: uppercase normalisation ────────────────────────────────────────────

function normaliseUpper(inp) {
  inp.addEventListener('input', () => {
    const pos = inp.selectionStart;
    inp.value = inp.value.toUpperCase();
    inp.setSelectionRange(pos, pos);
  });
}

normaliseUpper(inpCall);
normaliseUpper(inpExch);
inpExch.addEventListener('input', updateExchLocatorPreview);

inpRst.addEventListener('input',     () => { app.rstSentDirty = true; });
inpRstRcvd.addEventListener('input', () => { app.rstRcvdDirty = true; });

// ── DXCC lookup on Call input ─────────────────────────────────────────────────

inpCall.addEventListener('input', () => {
  updateDxccFromCall();
  // An emptied Call field is an abandoned QSO. Its reports must not follow the
  // operator to the next station: a 559 typed for a caller that faded away would
  // otherwise be logged, silently, for whoever comes next. The reset sits here
  // and not on the first character of a new call on purpose — that would wipe a
  // report deliberately set before the call was typed.
  if (!inpCall.value.trim()) resetReportsForNewQso();
  // The search, while armed, is a live view of this field: every keystroke
  // re-runs it, and an emptied field simply matches nothing. It is NOT
  // disarmed here -- see the header of the call-search section for why.
  refreshCallSearch();
});

function updateDxccFromCall() {
  const call = inpCall.value.trim();
  if (!call || !window.DXCC) {
    renderDxccStatus(null);
    return;
  }

  const dxcc = DXCC.lookupDxcc(call);
  if (!dxcc) {
    renderDxccStatus(null);
    return;
  }

  // Attach QRB/azimuth if we have our locator from settings
  const myLoc = (window._logSettings && window._logSettings.myLocator) || window._deviceLocator || '';
  if (myLoc) {
    const myPos = DXCC.locatorToLatLon(myLoc);
    if (myPos) {
      const { qrbKm, azimuthDeg } = DXCC.calculateQrbAzimuth(
        myPos.lat, myPos.lon, dxcc.latitude, dxcc.longitude
      );
      dxcc.qrbKm     = qrbKm;
      dxcc.azimuthDeg = azimuthDeg;
    }
  }

  renderDxccStatus(dxcc);
  followLogVoacap(dxcc);
}

// ── Blocked DXCC check ────────────────────────────────────────────────────────

function blockedCountryForCall(call) {
  if (!app.blockedDxccList.length || !window.DXCC) return null;
  const dxcc = DXCC.lookupDxcc(call);
  if (!dxcc || !dxcc.country) return null;
  const country = dxcc.country.toLowerCase();
  return app.blockedDxccList.some(b => country.includes(b)) ? dxcc.country : null;
}

// ── Form state machine helpers ────────────────────────────────────────────────

function formStateOf() {
  const call = inpCall.value.trim();
  const exch = inpExch.value.trim();
  if (!call && !exch) return 'IDLE';
  if (call  && !exch) return 'CALL_ENTERED';
  return 'EXCHANGE_ENTERED';
}

function clearForm() {
  inpCall.value    = '';
  inpExch.value    = '';
  resetReportsForNewQso();
  app.prevCallSent = '';
  app.skipNextTu   = false;
  app.formState    = 'IDLE';
  renderDxccStatus(null);
  sbExchLocGroup.style.display = 'none';
  // Not a disarm: an emptied Call matches nothing, so both surfaces go away on
  // their own and come back as soon as the next call does.
  refreshCallSearch();
  setPrevExchVisible(false);
}

// ── TX serial offset ─────────────────────────────────────────────────────────
// Shifts only what goes on the air. The log keeps its own unbroken run -- the
// stored qsoNumber, the journal's Nr column and every export still carry the
// log's own number, so a contest log needs reconciling by hand (documented in
// SOFTWARE.md). Applied in exactly one place, macroCtx() below, which is the
// only path the real nextQsoNumber takes to the macro engine.
//
// The clamp at 1 is a runtime backstop for the case where the log's state moves
// after the base was set (a deleted QSO): 000 or a negative number must never
// reach the key.
function txSerial(log, n) {
  if (!log || !log.txSerialEnabled) return n;
  const base = Number(log.txSerialBase);
  if (!Number.isFinite(base) || base < 1) return n;
  return Math.max(1, n - base + 1);
}

// ── Macro context builder ─────────────────────────────────────────────────────

// A station's CQ zone from cty.dat (dxcc.js), two digits, or '' when the call
// is not in the table -- the CQ ZONE exchange then asks for one in the dialog.
function cqZoneOfCall(call) {
  const d = call && window.DXCC ? DXCC.lookupDxcc(call) : null;
  return d ? LogExport.cqZoneText(d.cqZone) : '';
}

function myCqZone(log) { return cqZoneOfCall(log && log.stationCall); }

function macroCtx(overrides) {
  const log    = LogManager.getActiveLog() || {};
  const trxIdx = app.activeTrx - 1;
  const spec   = LogExport.parseExchange(log.defaultExchange);
  const nr     = txSerial(log, log.nextQsoNumber || 1);
  return Object.assign({
    mode:         app.mode,
    freqHz:       app.frequency,
    stationCall:  log.stationCall  || '',
    call:         inpCall.value.trim(),
    // NONE counts as STATIC with no text, as it always has.
    exchangeType: spec.type || 'STATIC',
    exchangeText: spec.text,
    // The free text the older STATIC branch sends (NONE: '').
    exchange:     spec.type === 'STATIC' ? spec.text : '',
    noRst:        !!log.exchNoRst,
    myZone:       myCqZone(log),
    // Never empty: rstDefault() has nothing to say about UNK, and a mode that
    // cannot be read is still a mode nothing gets keyed in, so the value is only
    // ever a placeholder for the preview.
    rstSent:      validRst(inpRst.value) || rstDefault(app.mode) || '599',
    qsoNumber:    nr,
    prevQsoNumber:Math.max(1, nr - 1),
    myLocator:    log.myLocator        || '',
    cwAbbrev:     log.cwAbbrev !== false,
    _oi3:         app.trxOi3[trxIdx] && trxIdx > 0,
    _trx:         app.activeTrx,
  }, overrides);
}

// ── Send CW/RTTY macro via WebSocket ─────────────────────────────────────────

// Macros that put the sent report on the air. CQ and TU do not carry one.
const RST_BEARING_MACROS = ['TXEXCH', 'TXEXCHSP', 'TXEXCHSP2'];

// The exchange one of those macros put on the air, as the QSO records it:
// {text: '001 1430', serial: 1} -- without the report, words separated by
// spaces whatever the mode joined them with, the number undecorated by CW's
// T/N. serial is null when the exchange carries no number.
function sentExchangeFor(ctx, macroType) {
  const t      = ctx.exchangeType;
  const serial = macroType === 'TXEXCHSP2' ? ctx.prevQsoNumber : ctx.qsoNumber;
  const parts  = LogExport.exchangeParts({ type: t, text: ctx.exchangeText || '' }, {
    serial, utc: utcHHMM(), myLocator: ctx.myLocator, myZone: ctx.myZone });
  // CW's NR and NR+UTC carry the locator on 6 m and up (computeMacroVars).
  if (!ctx.noRst && (t === 'NR' || t === 'NRUTC') && ctx.freqHz > 49_000_000 &&
      LogMacros.modeGroup(ctx.mode) === 'CW' && ctx.myLocator) parts.push(ctx.myLocator);
  return { text: parts.join(' '), serial: LogExport.exchangeHasSerial(t) ? serial : null };
}

function sendMacroText(macroType) {
  if (!window.LogMacros) return;
  const mg = LogMacros.modeGroup(app.mode);
  if (mg === 'PHONE') {
    showHint('Phone mode — send manually');
    return;
  }
  const trxIdx = app.activeTrx - 1;
  const isOi3  = app.trxOi3[trxIdx] && trxIdx > 0;

  // USB-D/LSB-D has no keying path of its own -- whether these macros may key
  // at all, and how, depends on who currently holds the shared AUD1 session
  // (grilled 2026-08-28). RTTY-ICOM holding it (and only on the LAN-connected
  // TRX that page actually drives, same restriction sendRawText's own
  // audio-stream hand-off has always had) means the macro text goes out
  // exactly like a real RTTY QSO's would, just over sendViaRttyIcomPage()
  // instead of /cmd sendCw. JS8Call holding it (JS8 has no free-text keying
  // path of its own) or nobody: refuse, same wording as 'NONE' below.
  if (mg === 'DATA' && app.aud1Role === 'jtty' && !isOi3) {
    if (!app.connected) { showHint('TRX not connected'); return; }
    const ctx = macroCtx({_dataAsJtty: true});
    const text = LogMacros.buildMacro(macroType, ctx);
    if (!text) return;
    const gen = app.qsoGeneration;
    noteTxStarted();
    sendAsJtty(text, jttyProfileFor(ctx)).then(() => {
      if (!RST_BEARING_MACROS.includes(macroType)) return;
      if (gen !== app.qsoGeneration) return;
      app.rstSentTx = ctx.rstSent;
      app.exchSentTx = sentExchangeFor(ctx, macroType);
    }).catch(error => showHint(String(error.message || error)));
    return;
  }
  if (mg === 'DATA') {
    if (app.aud1Role !== 'rtty' || isOi3) {
      showHint(app.mode + ' cannot be keyed — send manually');
      return;
    }
    if (!app.connected) { showHint('TRX not connected'); return; }
    const ctx = macroCtx({_dataAsRtty: true});
    const text = LogMacros.buildMacro(macroType, ctx);
    if (!text) return;
    const gen = app.qsoGeneration;
    // sendAsRtty(), not sendViaRttyIcomPage() directly: with the in-page RTTY
    // palette holding the session this used to post into a BroadcastChannel
    // nobody in this tab receives and then refuse the send with "no RTTY-ICOM
    // page is open" -- the very pop-up the palette replaced.
    noteTxStarted();
    sendAsRtty(text).then(() => {
      if (!RST_BEARING_MACROS.includes(macroType)) return;
      if (gen !== app.qsoGeneration) return;
      app.rstSentTx = ctx.rstSent;
      app.exchSentTx = sentExchangeFor(ctx, macroType);
    }).catch(error => showHint(String(error.message || error)));
    return;
  }

  // No keying path for this mode (WFM, UNK). Refuse here rather than
  // POST into a firmware that would drop it and answer ok:true anyway.
  if (mg === 'NONE') {
    showHint(app.mode + ' cannot be keyed — send manually');
    return;
  }
  if (!app.connected && !isOi3) {
    showHint('TRX not connected');
    return;
  }
  const ctx = macroCtx();
  const gen = app.qsoGeneration;
  // Same gap sendRawText() already closed (grilled 2026-08-30): the true-FSK
  // send below bit-bangs straight from the firmware's own GPIO, independent
  // of any browser tab, so nothing here ever reaches rtty.js on its own.
  // Mirror the built text into RTTY-ICOM's RX window for display -- same
  // fire-and-forget style, same message shape, not for isOi3 (external
  // keyer, no display for it in rtty.js).
  if (mg === 'RTTY' && !isOi3) {
    const echoText = LogMacros.buildMacro(macroType, ctx);
    if (echoText) echoRttyFsk(echoText);
  }
  noteTxStarted();
  LogMacros.sendMacro(macroType, ctx).then(ok => {
    if (!ok) { showHint('Send failed'); return; }
    // Only these three carry the report; CQ and TU do not. A failed POST is not
    // recorded — nothing left the interface.
    if (!RST_BEARING_MACROS.includes(macroType)) return;
    // The QSO this went out for is already logged or abandoned. Whatever it
    // transmitted is history that belongs to that QSO, not to the one now on the
    // screen.
    if (gen !== app.qsoGeneration) return;
    app.rstSentTx = ctx.rstSent;
    app.exchSentTx = sentExchangeFor(ctx, macroType);
  });
}

// ── RTTY-ICOM audio-stream hand-off (docs/rtty-implementace.md §8.2/8.3) ────
//
// QRPlog never opens an AUD1 socket itself. Only one page may hold the
// shared session (wifilt.ino: AudioHandleWsUpgrade -> js8SessionOwns is ONE
// record for JS8Call-ICOM/WSPR-Beacon/Mercury/RTTY-ICOM alike, confirmed
// against the firmware source, not four independent locks) -- and QRPlog is
// routinely open ALONGSIDE one of those pages, not instead of it, precisely
// for the click-a-callsign hand-off this same file already answers the other
// direction (BroadcastChannel('wifilt-dxc-action'), below). Claiming the
// session from here to open our own socket would contest whatever DATA page
// the operator already has open. So instead: hand the text to whichever
// RTTY-ICOM tab currently holds that session, over a dedicated channel, and
// let it transmit with its own already-open socket.
//
// Two-phase on purpose: a fast probe (is any RTTY-ICOM tab listening at all)
// kept separate from the actual send (which can legitimately take several
// seconds for a longer message) -- one combined timeout could not tell "still
// transmitting" from "nobody is there" apart.
const rttyTxChannel = (() => { try { return new BroadcastChannel('wifilt-rtty-tx'); } catch (_error) { return null; } })();
// A Map, not one pending-slot variable (code-review asked): sendRawText()
// itself has no busy-guard of its own -- nothing here disables the Enter key
// or a macro button while a previous send is still resolving, unlike
// rtty.js's own composer, which gates on its own txBusy() (audioTx/
// fskSending) before accepting a new send. A second rapid call genuinely can
// start a second probe/send before the first settles, and each needs its own
// waiter kept apart by id.
const rttyTxWaiters = new Map(); // requestId -> {resolve, reject, timeout}

if (rttyTxChannel) rttyTxChannel.onmessage = event => {
  const msg = event.data || {};
  // Type checked BEFORE touching the waiter (code-review): the old order
  // cleared the timeout and deleted the Map entry for ANY message carrying a
  // matching requestId, then checked type -- so a message of some other type
  // (a future protocol extension reusing the id, or a stray broadcast) fell
  // through neither branch below and stranded the waiting promise forever,
  // with no timeout left to rescue it. Not reachable with today's exact
  // message set, but nothing enforced that.
  if (msg.type !== 'rtty-tx-probe-ack' && msg.type !== 'rtty-tx-result') return;
  const waiter = rttyTxWaiters.get(msg.requestId);
  if (!waiter) return;
  clearTimeout(waiter.timeout);
  rttyTxWaiters.delete(msg.requestId);
  if (msg.type === 'rtty-tx-probe-ack') { waiter.resolve(); return; }
  if (msg.ok) waiter.resolve(); else waiter.reject(new Error(msg.error || 'RTTY-ICOM send failed'));
};

function rttyTxRequestId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function rttyTxWait(requestId, timeoutMs, timeoutMessage) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { rttyTxWaiters.delete(requestId); reject(new Error(timeoutMessage)); }, timeoutMs);
    rttyTxWaiters.set(requestId, { resolve, reject, timeout });
  });
}

// No fallback to the FSK-backend path on any failure here (busy, refused,
// nobody listening, or a real TX error) -- once the operator has opted into
// audio-stream, silently keying the radio a different way instead would be
// exactly the kind of "answered ok regardless" dishonesty this project's
// other TX paths were fixed to stop doing.
async function sendViaRttyIcomPage(text) {
  if (!rttyTxChannel) throw new Error('BroadcastChannel is unavailable in this browser');
  // One id for both phases (code-review simplification): they are strictly
  // sequential -- the probe's waiter is always settled and removed from
  // rttyTxWaiters before the send phase posts its own message -- so a 2nd id
  // bought nothing.
  const requestId = rttyTxRequestId();
  rttyTxChannel.postMessage({ type: 'rtty-tx-probe', requestId: requestId });
  await rttyTxWait(requestId, 300, 'no RTTY-ICOM page is open — open /rtty.html in another tab first');
  rttyTxChannel.postMessage({ type: 'rtty-tx-send', requestId: requestId, text: text });
  // Long enough for the actual transmission: 45.45 Bd is ~165 ms/char at 7.5
  // bits/char, plus Baudot LTRS/FIGS shift overhead and the ~1.8 s TX lead +
  // prebuffer (kap.3), with margin. A fixed 30 s (code-review) was too short
  // past roughly 150-170 characters, a plausible QRPlog exchange line length --
  // the real result would then arrive after the waiter was already gone
  // (timed out and deleted), silently discarded by onmessage's own `if
  // (!waiter) return`.
  const sendTimeoutMs = Math.min(120000, Math.max(30000, text.length * 250 + 15000));
  await rttyTxWait(requestId, sendTimeoutMs, 'the RTTY-ICOM page did not confirm the send in time');
}

// The one delivery point for both callers (macro buttons and free text).
// Two surfaces can hold the shared AUD1 session on RTTY's behalf: the in-page
// palette on this very page, or a separate RTTY-ICOM tab. The palette is asked
// first -- BroadcastChannel does NOT deliver to the posting context, so with
// the palette open the hand-off above reaches nobody and can only fail. Every
// other case (a separate tab, or nothing at all) falls through to the channel
// exactly as it always did, timeout wording included.
function sendAsRtty(text) {
  const panel = window.RttyPanel;
  return panel && panel.holdsSession() ? panel.send(text) : sendViaRttyIcomPage(text);
}

// The display-only counterpart, for the FSK-backend sends described at both
// call sites. Both surfaces again, and for the same reason -- the palette is
// in this very tab, which its own BroadcastChannel post never reaches.
function echoRttyFsk(text) {
  const panel = window.RttyPanel;
  if (panel && panel.echoTx) panel.echoTx(text);
  if (rttyTxChannel) {
    try { rttyTxChannel.postMessage({ type: 'rtty-tx-fsk-echo', text: text }); } catch (_error) {}
  }
}

// ── JTTY hand-off (docs/jtty-implementace.md §7) ────────────────────────────
//
// The same two surfaces as RTTY, the same protocol on its own channel
// ('wifilt-jtty-tx', answered by jtty.js): the palette in this tab when it holds
// the session, otherwise whichever JTTY page does. No silent fallback.
const jttyTxChannel = (() => { try { return new BroadcastChannel('wifilt-jtty-tx'); } catch (_error) { return null; } })();
const jttyTxWaiters = new Map();

if (jttyTxChannel) jttyTxChannel.onmessage = event => {
  const msg = event.data || {};
  if (msg.type !== 'jtty-tx-probe-ack' && msg.type !== 'jtty-tx-result') return;
  const waiter = jttyTxWaiters.get(msg.requestId);
  if (!waiter) return;
  clearTimeout(waiter.timeout);
  jttyTxWaiters.delete(msg.requestId);
  if (msg.type === 'jtty-tx-probe-ack') { waiter.resolve(); return; }
  if (msg.ok) waiter.resolve(); else waiter.reject(new Error(msg.error || 'JTTY send failed'));
};

function jttyTxWait(requestId, timeoutMs, timeoutMessage) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { jttyTxWaiters.delete(requestId); reject(new Error(timeoutMessage)); }, timeoutMs);
    jttyTxWaiters.set(requestId, { resolve, reject, timeout });
  });
}

async function sendViaJttyPage(text, profile) {
  if (!jttyTxChannel) throw new Error('BroadcastChannel is unavailable in this browser');
  const requestId = rttyTxRequestId();
  jttyTxChannel.postMessage({ type: 'jtty-tx-probe', requestId: requestId });
  await jttyTxWait(requestId, 300, 'no JTTY palette or page is open — open the JTTY palette first');
  jttyTxChannel.postMessage({ type: 'jtty-tx-send', requestId: requestId, text: text, profile: profile });
  // 16 frames of 1.888 s at most, plus the lead and the drain.
  await jttyTxWait(requestId, 45000, 'the JTTY page did not confirm the send in time');
}

function sendAsJtty(text, profile) {
  const panel = window.JttyPanel;
  return panel && panel.holdsSession() ? panel.send(text, { profile: profile }) : sendViaJttyPage(text, profile);
}

// The exchange profile JTTY packs with (jtty-codec.js): a numbered contest
// exchange is RTTY Roundup's "599 <serial>", one frame instead of two. A free
// exchange stays Unknown -- Roundup would turn "599 05" (a zone) into a serial.
// Field Day's class/section needs no profile to be compact.
// The exchanges added for RTTY contests and any exchange sent without a
// report stay Unknown too: Roundup's packing assumes "599 <serial>".
function jttyProfileFor(ctx) {
  const t = ctx && ctx.exchangeType;
  if (!ctx || ctx.noRst) return 'unknown';
  return t === 'NR' || t === 'NRUTC' || t === 'NRLOC' ? 'rtty-roundup' : 'unknown';
}

function sendRawText(text) {
  if (!text || !window.LogMacros) return;
  const trxIdx = app.activeTrx - 1;
  const isOi3  = app.trxOi3[trxIdx] && trxIdx > 0;
  const mg = LogMacros.modeGroup(app.mode);
  if (mg === 'PHONE') { showHint('Phone mode — send manually'); return; }
  if (!app.connected && !isOi3) { showHint('TRX not connected'); return; }
  // USB-D/LSB-D: audio-stream needs a live AUD1 socket, which only exists
  // while RTTY-ICOM currently holds the shared session (app.aud1Role,
  // grilled 2026-08-28 -- replaces the old rttyAudioTx checkbox, which fired
  // regardless of mode and could wrongly reroute a genuine RTTY-mode QSO
  // through audio too). OI3 TRX (external keyer) ignore this entirely; AUD1
  // has no relationship to that keyer.
  if (mg === 'DATA' && app.aud1Role === 'rtty' && !isOi3) {
    noteTxStarted();
    sendAsRtty(text).catch(error => showHint(String(error.message || error)));
    return;
  }
  if (mg === 'DATA' && app.aud1Role === 'jtty' && !isOi3) {
    noteTxStarted();
    sendAsJtty(text.trim(), jttyProfileFor(macroCtx())).catch(error => showHint(String(error.message || error)));
    return;
  }
  if (mg === 'NONE' || mg === 'DATA') { showHint(app.mode + ' cannot be keyed — send manually'); return; }
  const url  = isOi3 ? '/oi3/send' : '/cmd';
  const body = isOi3 ? { trx: app.activeTrx, text } : { type: 'sendCw', text };
  // Grilled 2026-08-30 (operator asked why FSK sends don't show up in
  // RTTY-ICOM's RX window like USB-D ones do): this POST bit-bangs FSK
  // straight from the firmware's own GPIO (wifilt.ino's sendCW()), entirely
  // independent of any browser tab -- unlike the DATA/audio-stream hand-off
  // above, which runs THROUGH an open RTTY-ICOM tab's own sendAudioStream()
  // (and so echoes there for free via that page's own echoTxText()), nothing
  // here ever touches rtty.js. Mirror it in over the same channel, purely
  // for display -- fire-and-forget, no probe/ack: the actual TX already
  // succeeds or fails on the firmware side whether or not any RTTY-ICOM tab
  // is open to show it. Not for isOi3 (external K3NG keyer, a different
  // physical device rtty.js has no display for).
  if (mg === 'RTTY' && !isOi3) echoRttyFsk(text);
  noteTxStarted();
  if (mg === 'CW' && !isOi3) warnIfBreakInOff();
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => {});
}

// ── Alt+K: a free-text message (grilled 2026-09-25) ──────────────────────────
//
// One line typed and sent, for whatever the macros do not say. It goes out
// through sendRawText() -- the macros' own door -- so every path they key by
// (CW over CI-V, true FSK from the firmware's GPIO or the external TrxNet
// keyer, AFSK through whoever holds AUD1 for RTTY, OI3) and every refusal they
// make is the same here. Nothing about the message is special once it leaves.
//
// freeTxRoute() is sendRawText()'s own decision, asked ahead of time: the bar
// opens only where the message would actually go out, and asks again on Enter,
// because the mode or the TRX (Alt+2) can change while it is being typed.
//
// The limits are the firmware's, not a style choice. /cmd sendCw copies the
// text into CwMsg[37] with toCharArray(), which silently drops everything past
// the 36th character -- for CW and for true FSK alike -- and the radio's own
// CI-V CW-message command (0x17) takes 30 characters. RTTY spends three of the
// 36 on its framing, hence 33. The AFSK hand-off has no such buffer; 200 keeps
// one line one line.
// JTTY's is the protocol's own: one message is 80 characters (16 frames).
const FREE_TX_LIMIT = { CW: 30, RTTY: 33, DATA: 200, JTTY: 80 };

const freeTxBar   = document.getElementById('freeTxBar');
const inpFreeTx   = document.getElementById('inpFreeTx');
const freeTxLabel = document.getElementById('freeTxRoute');
const freeTxCount = document.getElementById('freeTxCount');
let freeTxReturnTo = null;

// Where the palette sits. Same rules as CallPalette: position:fixed, anchored
// by the GAP from the window's bottom edge, clamped on every placement,
// geometry in localStorage. One difference: until the operator has moved it,
// nothing is stored and it opens over the Call field wherever that is NOW --
// the DXC split moves the whole log sideways, and a remembered default would
// hang over the cluster. Double-clicking the label forgets it all again.
const FREE_TX_STORE = 'wifilt-log-free-tx';
let freeTxPos = null, freeTxGap = null, freeTxWidth = null;

(function loadFreeTxGeometry() {
  try {
    const v = JSON.parse(localStorage.getItem(FREE_TX_STORE) || 'null');
    if (!v || typeof v !== 'object') return;
    if (typeof v.x === 'number' && typeof v.gap === 'number') { freeTxPos = { x: v.x, y: 0 }; freeTxGap = v.gap; }
    if (typeof v.w === 'number') freeTxWidth = v.w;
  } catch (_) {}
  if (freeTxWidth) freeTxBar.style.width = freeTxWidth + 'px';
})();

function saveFreeTxGeometry() {
  try {
    if (!freeTxPos && !freeTxWidth) { localStorage.removeItem(FREE_TX_STORE); return; }
    localStorage.setItem(FREE_TX_STORE, JSON.stringify({
      x: freeTxPos ? freeTxPos.x : null, gap: freeTxPos ? freeTxGap : null, w: freeTxWidth,
    }));
  } catch (_) {}
}

function clampFreeTx(p) {
  return {
    x: Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth  - freeTxBar.offsetWidth)),
    y: Math.min(Math.max(0, p.y), Math.max(0, window.innerHeight - freeTxBar.offsetHeight)),
  };
}

// Written as `bottom`, not `top`: the gap IS the anchor, so a palette whose
// height settles a moment after opening (fonts, the counter's first text) keeps
// its bottom edge where it was put instead of creeping toward the fields.
// Home is left edge on the Call field, bottom edge 8 px above the input row.
function placeFreeTx() {
  if (!freeTxIsOpen()) return;
  let x, gap;
  if (freeTxPos) { x = freeTxPos.x; gap = freeTxGap; }
  else {
    const row = inpCall.closest('.log-input-row').getBoundingClientRect();
    x = inpCall.getBoundingClientRect().left;
    gap = window.innerHeight - (row.top - 8);
  }
  x   = Math.min(Math.max(0, x), Math.max(0, window.innerWidth - freeTxBar.offsetWidth));
  gap = Math.min(Math.max(0, gap), Math.max(0, window.innerHeight - freeTxBar.offsetHeight));
  freeTxBar.style.left   = x + 'px';
  freeTxBar.style.top    = 'auto';
  freeTxBar.style.bottom = gap + 'px';
}

// Dragged by anything but the field and the browser's own resize grip in the
// bottom-right corner. preventDefault() on pointerdown keeps the caret in the
// field: the operator can move the palette in the middle of a word.
(function mountFreeTxDrag() {
  const GRIP = 16;
  let dragging = false, moved = false, dx = 0, dy = 0, x0 = 0, y0 = 0, lastLabelDown = 0;
  freeTxBar.addEventListener('pointerdown', e => {
    if (e.target === inpFreeTx) return;
    const r = freeTxBar.getBoundingClientRect();
    if (e.clientX > r.right - GRIP && e.clientY > r.bottom - GRIP) return;
    // A double-click on the label puts it back. Counted here, not with a
    // dblclick listener: the preventDefault() below is what keeps the caret in
    // the field, and a browser need not synthesize dblclick after it.
    if (e.target === freeTxLabel) {
      const now = Date.now();
      if (now - lastLabelDown < 400) { lastLabelDown = 0; e.preventDefault(); resetFreeTx(); return; }
      lastLabelDown = now;
    }
    dragging = true;
    moved = false;
    x0 = e.clientX; y0 = e.clientY;
    dx = e.clientX - r.left;
    dy = e.clientY - r.top;
    try { freeTxBar.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });
  freeTxBar.addEventListener('pointermove', e => {
    if (!dragging) return;
    // A click -- or the two of a double-click -- is not a move, and must not
    // pin a palette that is still following the Call field.
    if (!moved && Math.abs(e.clientX - x0) < 3 && Math.abs(e.clientY - y0) < 3) return;
    moved = true;
    lastLabelDown = 0;           // a press that became a drag was not a click
    const p = clampFreeTx({ x: e.clientX - dx, y: e.clientY - dy });
    freeTxBar.style.left   = p.x + 'px';
    freeTxBar.style.top    = p.y + 'px';
    freeTxBar.style.bottom = 'auto';
  });
  function end() {
    if (!dragging) return;
    dragging = false;
    if (!moved) return;
    freeTxPos = { x: freeTxBar.offsetLeft, y: freeTxBar.offsetTop };
    freeTxGap = window.innerHeight - (freeTxBar.offsetTop + freeTxBar.offsetHeight);
    saveFreeTxGeometry();
    placeFreeTx();               // back to hanging from the bottom edge
  }
  freeTxBar.addEventListener('pointerup', end);
  freeTxBar.addEventListener('pointercancel', end);

  function resetFreeTx() {
    dragging = false;
    freeTxPos = freeTxGap = freeTxWidth = null;
    freeTxBar.style.width = '';
    saveFreeTxGeometry();
    placeFreeTx();
    inpFreeTx.focus();
  }

  // Only the grip sets an explicit width; opening and closing do not.
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      if (!freeTxIsOpen() || !freeTxBar.style.width) return;
      if (freeTxBar.offsetWidth === freeTxWidth) return;
      freeTxWidth = freeTxBar.offsetWidth;
      saveFreeTxGeometry();
    }).observe(freeTxBar);
  }
  window.addEventListener('resize', placeFreeTx);
})();

function freeTxRoute() {
  const trxIdx = app.activeTrx - 1;
  const isOi3  = app.trxOi3[trxIdx] && trxIdx > 0;
  const mg = window.LogMacros ? LogMacros.modeGroup(app.mode) : 'NONE';
  if (mg === 'PHONE') return { why: 'Phone mode — send manually' };
  if (!app.connected && !isOi3) return { why: 'TRX not connected' };
  if (mg === 'CW' || mg === 'RTTY') return { group: mg, limit: FREE_TX_LIMIT[mg] };
  if (mg === 'DATA' && app.aud1Role === 'rtty' && !isOi3) return { group: 'DATA', limit: FREE_TX_LIMIT.DATA };
  if (mg === 'DATA' && app.aud1Role === 'jtty' && !isOi3) return { group: 'JTTY', limit: FREE_TX_LIMIT.JTTY };
  if (mg === 'DATA') return { why: app.mode + ' — open the RTTY or JTTY palette first' };
  return { why: (app.mode || 'This mode') + ' cannot be keyed — send manually' };
}

function freeTxIsOpen() { return !freeTxBar.hidden; }

// Re-drawn on every keystroke and on every /state and AUD1-role poll while
// open. A mode that changed under the text to something stricter turns the bar
// red rather than cutting the text: maxlength never truncates what is already
// in the field, and that is exactly the behaviour wanted here.
function renderFreeTx() {
  if (!freeTxIsOpen()) return;
  const route = freeTxRoute();
  const len = inpFreeTx.value.trim().length;
  freeTxLabel.textContent = (route.group || '—') + ' ›';
  freeTxCount.textContent = route.limit ? len + '/' + route.limit : '';
  if (route.limit) inpFreeTx.maxLength = Math.max(route.limit, inpFreeTx.value.length);
  freeTxBar.classList.toggle('free-tx-bad', !route.group || len > route.limit);
  freeTxBar.title = route.why || '';
}

function openFreeTx() {
  if (freeTxIsOpen()) { inpFreeTx.focus(); return; }
  const route = freeTxRoute();
  if (!route.group) { showHint(route.why); return; }
  const a = document.activeElement;
  freeTxReturnTo = [inpCall, inpExch, inpRst, inpRstRcvd].includes(a) ? a : inpCall;
  inpFreeTx.value = '';
  inpFreeTx.maxLength = route.limit;
  freeTxBar.hidden = false;
  renderFreeTx();
  // Placed after the focus moves, and once more on the next frame: Call losing
  // the focus changes the macro preview under the input row, which moves the
  // row the palette is placed against.
  inpFreeTx.focus();
  placeFreeTx();
  requestAnimationFrame(placeFreeTx);
}

function closeFreeTx() {
  inpFreeTx.value = '';
  freeTxBar.hidden = true;
  freeTxBar.classList.remove('free-tx-bad');
  const back = freeTxReturnTo || inpCall;
  freeTxReturnTo = null;
  back.focus();
}

function sendFreeTx() {
  const text = inpFreeTx.value.trim();
  if (!text) { closeFreeTx(); return; }
  const route = freeTxRoute();
  if (!route.group) { renderFreeTx(); showHint(route.why); return; }
  if (text.length > route.limit) {
    renderFreeTx();
    showHint('Too long for ' + route.group + ': ' + text.length + '/' + route.limit);
    return;
  }
  // RTTY: a new line first, so the message starts on a line of its own at the
  // other end, and a space after it, so its last word does not run into the
  // next transmission. CW has no line to start, and a trailing space is only
  // a word gap more of keying.
  // JTTY has no lines and no word gaps to keep: the message is the frames.
  sendRawText(route.group === 'CW' || route.group === 'JTTY' ? text : '\r\n' + text + ' ');
  closeFreeTx();
}

normaliseUpper(inpFreeTx);
inpFreeTx.addEventListener('input', renderFreeTx);
// Esc is the global handler's: it must also stop a transmission in progress.
inpFreeTx.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.altKey) return;
  e.preventDefault();
  sendFreeTx();
});


// ── Frequency / mode typed into Call ─────────────────────────────────────────
//
// Enter on a frequency, a mode, or both puts the selected TRX there instead of
// calling anyone: 14025 or 14025.5 (kHz), 14.025 or 144.3 (MHz -- a decimal
// point with less than 1000 in front of it), CW USB LSB SSB AM FM RTTY FSK DV,
// and the two joined in either order, 14025CW or CW14025 (no space: Space in
// Call arms the call search). SSB is LSB below 10 MHz except 60 m, USB above.
//
// Nothing a callsign can be is taken: a callsign has letters after its digits
// (OK1HRA, CW5ABC, FM5XY), a lone mode word has no digit at all. A value of
// that shape that is no usable frequency (59, 9999999) gets a hint and is never
// called. Disconnected, the manual frequency/mode on the status bar take it --
// what a QSO is logged with then.

const CALL_QSY_MODES = { CW: 'CW', USB: 'USB', LSB: 'LSB', SSB: 'SSB', AM: 'AM', FM: 'FM',
                         RTTY: 'RTTY', FSK: 'RTTY', DV: 'DV' };
const CALL_QSY_MIN_HZ = 100000, CALL_QSY_MAX_HZ = 2000000000;

// -> null (not ours: a callsign or anything else), {error}, or {hz, mode}
// where either one may be missing (0 / '').
function parseCallQsy(text) {
  const s = String(text || '').toUpperCase().replace(/\s+/g, '');
  const m = s && /^([A-Z]+)?(\d+(?:[.,]\d*)?)?([A-Z]+)?$/.exec(s);
  if (!m) return null;
  const pre = m[1], num = m[2], post = m[3];
  if ((pre && !CALL_QSY_MODES[pre]) || (post && !CALL_QSY_MODES[post])) return null;
  if (pre && post) return { error: 'one mode at a time' };
  const mode = CALL_QSY_MODES[pre || post] || '';
  if (!num) return { hz: 0, mode };
  const value = parseFloat(num.replace(',', '.'));
  const mhz = /[.,]/.test(num) && value < 1000;
  const hz = Math.round(value * (mhz ? 1e6 : 1e3));
  if (!(hz >= CALL_QSY_MIN_HZ && hz <= CALL_QSY_MAX_HZ)) return { error: num + ' is not a frequency' };
  return { hz, mode };
}

// SSB is a sideband only once the frequency is known: the typed one, else the
// radio's (or the manual one, disconnected). 60 m is USB by convention.
function callQsySideband(mode, hz) {
  if (mode !== 'SSB') return mode;
  const f = hz || LogRadio.logFrequency();
  if (f >= 5250000 && f <= 5450000) return 'USB';
  return f && f < 10000000 ? 'LSB' : 'USB';
}

function qsyFromCall(text) {
  const q = parseCallQsy(text);
  if (!q) return false;
  if (q.error) { showHint(q.error, 3000); return true; }
  const mode = callQsySideband(q.mode, q.hz);
  const what = [q.hz ? (q.hz / 1000) + ' kHz' : '', mode].filter(Boolean).join(' ');
  inpCall.value = '';
  inpCall.dispatchEvent(new Event('input'));
  if (!app.connected) {
    setManualQsy(q.hz, mode);
    showHint(what + ' (manual)', 3000);
    return true;
  }
  const trx = app.activeTrx;
  const name = app.trxLabels[trx - 1] || 'TRX' + trx;
  showHint('QSY ' + name + ' ' + what, 3000);
  sendCallQsy(trx, q.hz, mode).then(err => {
    if (err) showHint('QSY ' + name + ': ' + err, 5000);
  });
  return true;
}

function setManualQsy(hz, mode) {
  if (hz) {
    sbManualFreq.value = String(hz / 1000);
    sbManualFreq.dispatchEvent(new Event('input'));
  }
  if (mode && Array.from(sbManualMode.options).some(o => o.value === mode)) {
    sbManualMode.value = mode;
    sbManualMode.dispatchEvent(new Event('change'));
  }
}

// Frequency first, then mode, one after the other -- each answered before the
// next goes out. TRX2/3: the frequency through /oi3/set-hz as everywhere else
// in this file, the mode through /cmd?trx=N. Resolves to '' or what went wrong.
async function sendCallQsy(trx, hz, mode) {
  const why = { radio_disconnected: 'TRX not connected', unavailable: 'TRX not available',
                invalid_mode: 'this mode is not supported', tx_failed: 'the TRX did not take it',
                unsupported_transport: 'over TrxNet only the frequency can be set' };
  const post = (url, body) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(r => r.ok ? '' : r.json().then(j => why[j.error] || j.error || 'HTTP ' + r.status,
                                         () => 'HTTP ' + r.status),
          () => 'no answer');
  if (trx !== 1 && !app.trxOi3[trx - 1]) return 'not configured';
  if (hz) {
    const err = trx === 1
      ? await post('/cmd', { type: 'setFrequency', reqId: 'log-call-qsy', frequency: hz })
      : await post('/oi3/set-hz', { trx, hz });
    if (err) return err;
  }
  if (mode) return post('/cmd' + (trx === 1 ? '' : '?trx=' + trx), { type: 'setMode', mode });
  return '';
}

// ── Enter key workflow ────────────────────────────────────────────────────────

inpCall.addEventListener('keydown', handleCallEnter);
inpExch.addEventListener('keydown', handleExchEnter);
inpRst.addEventListener('keydown',     handleRstEnter);
inpRstRcvd.addEventListener('keydown', handleRstEnter);

// Enter in a report field used to be a dead key — no handler, and no <form> to
// submit to, so an operator who corrected the report and pressed Enter got
// silence. It is now routed into the ordinary flow: with no call entered yet it
// behaves as it would in Call, otherwise as it would in EXCH, and it transmits
// exactly as it would there. Tab is the way out of these fields that keys
// nothing.
function handleRstEnter(e) {
  if (e.key !== 'Enter' || e.altKey) return;
  if (!inpCall.value.trim()) { handleCallEnter(e); return; }
  const exchEmpty = !inpExch.value.trim();
  handleExchEnter(e);
  // With EXCH still empty its handler only keys and hints, leaving the focus
  // where it was — which would park the cursor in a report field and key the
  // exchange again on every further Enter. Send it where the work continues.
  if (exchEmpty) inpExch.focus();
}

function handleCallEnter(e) {
  if (e.key === ' ') {
    e.preventDefault();
    armCallSearch();
    return;
  }
  if (e.key !== 'Enter' || e.altKey) return;
  e.preventDefault();

  const call  = inpCall.value.trim();
  if (qsyFromCall(call)) return;
  const state = formStateOf();

  if (state === 'IDLE') {
    if (app.runMode === 'RUN') {
      sendMacroText('CQ');
    } else {
      showHint('Enter callsign');
    }
    return;
  }

  if (state === 'CALL_ENTERED') {
    const blockedCountry = blockedCountryForCall(call);
    if (blockedCountry) {
      inpCall.value = '';
      renderDxccStatus(null);
      refreshCallSearch();   // the field was written directly: no input event
      showHint('⛔ BLOCKED: ' + blockedCountry, 5000);
      if (app.runMode === 'RUN') sendMacroText('CQ');
      return;
    }
    app.prevCallSent = call;
    armCallSearch();
    if (app.runMode === 'RUN') {
      sendMacroText('TXEXCH');
    } else {
      // Grilled 2026-08-30: was sendRawText(stationCall) directly, a
      // hardcoded raw string with no macro behind it at all — unreachable
      // from the MACROS editor. SPCALL's default reproduces that exact text.
      sendMacroText('SPCALL');
    }
    inpExch.focus();
    return;
  }

  inpExch.focus();
}

// ── Dupe check ────────────────────────────────────────────────────────────────

// Which band a frequency is on, or null when it is on none of them.
//
// Two gaps were closed here when the dupe colouring started depending on it.
// The LF bands were missing entirely, so a 630m QSO could never match the band
// the radio was on. And everything from 1240 MHz up returned one single 'shf',
// which is worse than returning nothing: it made a 23cm QSO and a 3cm QSO read
// as the same band and colour each other red. Above the named bands there is
// still a catch-all, but it can now only collide with itself.
function _bandFromHz(hz) {
  const k = hz / 1000;
  if (k >= 135     && k < 138)      return '2200m';
  if (k >= 470     && k < 480)      return '630m';
  if (k >= 1800    && k < 2000)     return '160m';
  if (k >= 3500    && k < 4000)     return '80m';
  if (k >= 5000    && k < 6000)     return '60m';
  if (k >= 7000    && k < 7300)     return '40m';
  if (k >= 10000   && k < 10200)    return '30m';
  if (k >= 14000   && k < 14400)    return '20m';
  if (k >= 18000   && k < 18200)    return '17m';
  if (k >= 21000   && k < 21500)    return '15m';
  if (k >= 24800   && k < 25000)    return '12m';
  if (k >= 28000   && k < 30000)    return '10m';
  if (k >= 50000   && k < 54000)    return '6m';
  if (k >= 70000   && k < 71000)    return '4m';
  if (k >= 144000  && k < 148000)   return '2m';
  if (k >= 430000  && k < 440000)   return '70cm';
  if (k >= 1240000 && k < 1300000)  return '23cm';
  if (k >= 2300000 && k < 2450000)  return '13cm';
  if (k >= 3400000 && k < 3475000)  return '9cm';
  if (k >= 5650000 && k < 5850000)  return '6cm';
  if (k >= 10000000 && k < 10500000) return '3cm';
  if (k >= 24000000 && k < 24250000) return '1.2cm';
  if (k >= 47000000)                return 'shf';
  return null;
}

// ── Call search: duplicates and partial calls ────────────────────────────────
//
// Space in Call ARMS the search. While it is armed both surfaces track the
// field live on every keystroke, and each shows itself exactly when it has
// something to say:
//
//   * an exact match  -> the DUPE view, covering the whole journal
//   * a longer match  -> the call palette, floating above the input row
//
// The two sets are disjoint by definition and LogDB.matchCalls() splits them in
// one place -- which is the bug the old pair of searches had, where the global
// partial search returned the exact matches too and left the caller to filter
// them back out.
//
// Visibility is DERIVED, never stored. Emptying Call or clearing the form does
// not disarm: it simply leaves nothing to match, both surfaces go away, and
// they come back by themselves when a match does. That is what stops the DUPE
// view from ever sitting over the journal showing a call no longer in the field.
//
// Disarming is deliberately narrow (grilled 2026-09-20):
//
//   * a logged QSO, but only in RUN. In S&P the operator goes straight on to
//     the next station off the same band and wants the palette still tracking.
//   * Esc, but only when nothing is transmitting -- see txLikelyRunning().
//
// The ✕ on either surface hides that surface alone, until the next Space.

let _searchArmed = false;
let _searchToken = 0;      // drops an answer the operator has already typed past
let _dupeViewOff = false;  // ✕ on the DUPE view, until the next Space

const DUPE_GLOBAL_KEY = 'wifilt-log-global-dupe';

// Esc is this page's panic key and has to abort a transmission on the FIRST
// press. /state is polled every 500 ms, so app.tx is still false for up to half
// a second after Enter puts CW on the air -- which is exactly the window in
// which an operator who sent the wrong thing reaches for Esc. The optimistic
// deadline closes it: this page knows it just keyed something long before the
// radio gets round to saying so.
let _txOptimisticUntil = 0;
// An Icom with BK-IN off takes the CW text, answers OK and only plays the
// sidetone. Two signs together, because a radio that does not report BK-IN
// reads as 0 too: BK-IN says off, and nothing was keyed.
let _txSeenAt = 0;
let _breakInTimer = 0;
function warnIfBreakInOff() {
  const sentAt = Date.now();
  clearTimeout(_breakInTimer);
  _breakInTimer = setTimeout(() => {
    if (app.bkin === 0 && _txSeenAt < sentAt && app.connected && LogMacros.modeGroup(app.mode) === 'CW')
      showHint('The radio did not transmit: BK-IN is off. Switch it on at the radio.', 8000);
  }, 3000);
}
function noteTxStarted() { _txOptimisticUntil = Date.now() + 1500; }
function txLikelyRunning() {
  if (app.tx) return true;
  if (window.RttyPanel && window.RttyPanel.txBusy()) return true;
  if (window.JttyPanel && window.JttyPanel.txBusy()) return true;
  return Date.now() < _txOptimisticUntil;
}

// The LOG column names the log each match came out of. Cached, because the
// search re-runs on every keystroke, and dropped wherever the set of logs --
// or the QSOs in them -- can have moved under it.
let _logMetaCache = null;
function logMetaMap() {
  if (_logMetaCache) return Promise.resolve(_logMetaCache);
  return LogDB.getLogs().then(logs => {
    _logMetaCache = {};
    (logs || []).forEach(l => { _logMetaCache[l.id] = l; });
    return _logMetaCache;
  });
}

// LOGSYNC pulls remote QSOs and the JS8 page logs its own, each in its own tab
// through its own copy of log-db.js -- neither can reach this one's call index.
// Coming back to this tab is the moment to assume something did.
function invalidateSearchCaches() {
  _logMetaCache = null;
  if (window.LogDB && LogDB.invalidateCallIndex) LogDB.invalidateCallIndex();
}

function dupeGlobalOn() {
  const el = document.getElementById('chkGlobalSearch');
  return !!(el && el.checked);
}

// This switch was read in exactly one place and nowhere else: it had no change
// handler, so flipping it did nothing until the operator pressed Space again,
// and it was not stored, so it came back off after every reload. Both are fixed
// here. It stays OFF by default and stays separate from the palette's own
// switch -- a duplicate that scores is in the log being worked.
(function wireDupeGlobal() {
  const el = document.getElementById('chkGlobalSearch');
  if (!el) return;
  try { el.checked = localStorage.getItem(DUPE_GLOBAL_KEY) === '1'; } catch (_) {}
  el.addEventListener('change', () => {
    try { localStorage.setItem(DUPE_GLOBAL_KEY, el.checked ? '1' : '0'); } catch (_) {}
    refreshCallSearch();
  });
})();

function armCallSearch() {
  _searchArmed = true;
  _dupeViewOff = false;
  CallPalette.unsuppress();
  refreshCallSearch();
}

function disarmCallSearch() {
  _searchArmed = false;
  _searchToken++;            // any answer still in flight is no longer wanted
  hideDupeView();
  CallPalette.hide();
}

// Both surfaces colour by the band the radio is on (and the DUPE Mode cell by
// its mode) as of the moment they were rendered -- and until 2026-09-27 nothing
// rendered them again when that changed. The visible case: every DXC spot and
// every RTTY word goes through insertWordIntoLog() -> selectTrx() -> the TRX
// button's click, which zeroes app.frequency even for the TRX already active,
// and armCallSearch() then renders at once, against no band at all. Every
// same-band duplicate came up amber, and stayed amber after the next /state
// put the frequency back. A QSY with the view open went stale the same way.
// So remember what the last render was asked against, and render again when
// the radio no longer says the same.
let _searchRadioKey = '';

function radioSearchKey() {
  return (_bandFromHz(app.frequency) || '') + '|' + liveModeKey();
}

function followRadioInSearch() {
  if (!_searchArmed) return;
  if (radioSearchKey() !== _searchRadioKey) refreshCallSearch();
}

function refreshCallSearch() {
  if (!_searchArmed) return;
  _searchRadioKey = radioSearchKey();
  const token = ++_searchToken;
  const log   = LogManager.getActiveLog();
  const frag  = inpCall.value.trim().toUpperCase();

  if (!log || !frag) { hideDupeView(); CallPalette.hide(); return; }

  LogDB.matchCalls(frag, {
    logId:         log.id,
    exactGlobal:   dupeGlobalOn(),
    partialGlobal: CallPalette.isGlobal(),
  }).then(res => {
    if (token !== _searchToken) return null;
    // Two characters before the palette says anything: every call in the
    // database contains any single letter, and a list of everything is a list
    // of nothing.
    CallPalette.show(frag.length >= 2 ? partialGroups(res.partial, frag) : null, frag);
    if (!res.exact.length || _dupeViewOff) { hideDupeView(); return null; }
    return Promise.all([
      Promise.all(res.exact.map(r => LogDB.getQso(r.id))),
      logMetaMap(),
    ]).then(([qsos, meta]) => ({ recs: res.exact, qsos, meta }));
  }).then(bundle => {
    if (!bundle || token !== _searchToken) return;
    renderDupeView(bundle, frag);
  }).catch(() => {});
}

// ── Mode comparison ──────────────────────────────────────────────────────────
//
// The Mode cell of a DUPE row keeps the row's colour only when the mode matches
// too. Comparing the raw /state text against a stored mode does not work, on
// three counts, all of them reproducible:
//
//   * loggedMode() maps USB-D and LSB-D onto RTTY or JS8 depending on who holds
//     AUD1, so a radio sitting on USB-D with RTTY-ICOM running reads as a
//     DIFFERENT mode from the QSO it just logged itself.
//   * /state reports CW-R and RTTY-R, which are one mode with their stored
//     counterparts to every operator alive.
//   * the stored vocabulary is not one vocabulary: QRPLog writes loggedMode(),
//     the JS8 auto-logger writes "JS8", the ADIF importer writes whatever the
//     file had (and sometimes nothing), and the edit dialog writes its own short
//     list.
//
// So: compare what a QSO logged RIGHT NOW would carry against what is stored,
// with the -R suffix folded away. An unknown mode on either side is not a match
// -- it is not knowing, which must not read as agreement.
function _modeKey(mode) {
  const m = String(mode || '').trim().toUpperCase();
  if (!m || m === 'UNK') return '';
  if (m === 'CW-R'   || m === 'CWR')   return 'CW';
  if (m === 'RTTY-R' || m === 'RTTYR') return 'RTTY';
  return m;
}

function liveModeKey() {
  try { return _modeKey(loggedMode()); } catch (_) { return ''; }
}

// ── The DUPE view ────────────────────────────────────────────────────────────
//
// position:absolute inside .log-journal, hung from its bottom edge and only as
// tall as its rows (up to the whole journal), with a header of its own.
// Two things fall out of having its own header rather than sharing it: the view
// can carry a LOG column the journal has no room for, and it owes nothing to
// syncJournalHScroll, which translates the journal header by the body's
// scrollLeft. Underneath, the journal is not touched at all -- its rows, its
// scrollTop and JournalBottom's own "is it at the bottom" flag all survive the
// view coming and going, which is the whole reason it is an overlay and not a
// re-render.

function hideDupeView() {
  const view = document.getElementById('dupeView');
  if (!view) return;
  view.classList.add('ds-hidden');
  view.textContent = '';
}

function _dupeCell(cls, text, extra) {
  const span = document.createElement('span');
  span.className = 'jcol ' + cls + (extra ? ' ' + extra : '');
  span.textContent = text == null ? '' : String(text);
  return span;
}

// Year, name, station call. The year and not the month: the Date column beside
// it already carries the QSO's own date, and what this has to settle is only
// which of two same-named logs a row came from. The station call is the half
// that is not decoration -- a QSO signed with a different call is not the same
// operator's duplicate, and colour cannot carry that as well as the band.
function _logLabel(meta, logId) {
  const l = meta[logId];
  if (!l) return '';
  const year = (l.createdAtUtc || '').slice(0, 4);
  const name = l.contestName || logId;
  const sc   = l.stationCall ? ' / ' + l.stationCall : '';
  return (year ? year + ' ' : '') + name + sc;
}

function renderDupeView(bundle, frag) {
  const view = document.getElementById('dupeView');
  if (!view) return;

  const rows = bundle.recs
    .map((rec, i) => ({ rec, qso: bundle.qsos[i] }))
    .filter(r => r.qso);

  if (!rows.length || _dupeViewOff) { hideDupeView(); return; }

  // Oldest at the top, newest at the bottom -- the journal's own direction, so
  // the eye does not have to change gear when the view takes its place.
  rows.sort((a, b) => (a.rec.ts < b.rec.ts ? -1 : a.rec.ts > b.rec.ts ? 1 : 0));

  const trxBand  = _bandFromHz(app.frequency);
  const liveMode = liveModeKey();

  view.textContent = '';

  // Header
  const head = document.createElement('div');
  head.className = 'dv-head';
  const title = document.createElement('span');
  title.className = 'dv-title';
  title.textContent = 'DUPE · ' + frag + ' · ' + rows.length + ' QSO';
  head.appendChild(title);
  if (dupeGlobalOn()) {
    const badge = document.createElement('span');
    badge.className = 'dv-badge';
    badge.textContent = 'global';
    head.appendChild(badge);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'dv-close';
  close.title = 'Hide until the next Space';
  close.textContent = '✕';
  close.addEventListener('click', () => { _dupeViewOff = true; hideDupeView(); restoreCaret(); });
  head.appendChild(close);
  view.appendChild(head);

  const body = document.createElement('div');
  body.className = 'dv-body';

  // The column legend -- the view's own, not the journal's, which is underneath
  // and says something else. It lives INSIDE the scroller so it stays with the
  // rows it labels. Sticky, so a list long enough to scroll still has it at the
  // top. Being inside also means
  // it scrolls sideways with the rows for free -- no translateX to keep in step.
  const cols = document.createElement('div');
  cols.className = 'dv-cols';
  [['jcol-nr','Nr'],['jcol-date','Date'],['jcol-time','Time'],['jcol-call','Call'],
   ['jcol-freq','Freq'],['jcol-mode','Mode'],['jcol-snt','Snt'],['jcol-rcv','Rcv'],
   ['jcol-exch','Exch'],['jcol-trx','TRX'],['jcol-log','LOG']]
    .forEach(([cls, label]) => cols.appendChild(_dupeCell(cls, label)));
  body.appendChild(cols);

  rows.forEach(({ rec, qso }) => {
    const band = _bandFromHz(rec.hz);
    const red  = !!(trxBand && band && band === trxBand);
    const row  = document.createElement('div');
    row.className = 'dv-row ' + (red ? 'dv-band' : 'dv-other');
    row.appendChild(_dupeCell('jcol-nr',   String(qso.qsoNumber == null ? '' : qso.qsoNumber).padStart(3, '0')));
    row.appendChild(_dupeCell('jcol-date', qso.qsoDateUtc || ''));
    row.appendChild(_dupeCell('jcol-time', qso.timeOnUtc  || '--:--'));
    row.appendChild(_dupeCell('jcol-call', qso.call || ''));
    row.appendChild(_dupeCell('jcol-freq', qso.frequencyDisplay || ''));
    // The one cell that does not follow the row: a mode that does not match the
    // one being worked is dimmed, so the row carries the BAND and this carries
    // the MODE without spending a third colour on it.
    const modeOk = !!(liveMode && _modeKey(qso.mode) === liveMode);
    row.appendChild(_dupeCell('jcol-mode', qso.mode || '', modeOk ? '' : 'dv-mode-off'));
    row.appendChild(_dupeCell('jcol-snt',  qso.rstSent || ''));
    row.appendChild(_dupeCell('jcol-rcv',  qso.rstReceived || ''));
    row.appendChild(_dupeCell('jcol-exch', qso.exchangeReceived || ''));
    row.appendChild(_dupeCell('jcol-trx',  qso.trx || ''));
    row.appendChild(_dupeCell('jcol-log',  _logLabel(bundle.meta, qso.logId)));
    body.appendChild(row);
  });
  view.appendChild(body);
  view.classList.remove('ds-hidden');
  body.scrollTop = body.scrollHeight;   // newest row is the one being read
}

// ── Partial calls: grouping, colour and order ────────────────────────────────

const PALETTE_MAX = 50;

// One entry per CALL, not per QSO: this is a list of stations, and the same
// station three times over would spend the cap on one of them.
//
// Red when ANY of that call's QSOs is on the band the radio is on now. The
// question being asked is "can I call this station", and "on this band, once,
// at some point" is the answer that matters -- the most recent QSO is answering
// a different question.
//
// Ordered best-first here and reversed into groups, so the rendered blocks run
// worst at the top to best at the BOTTOM, nearest the field being typed in.
// Within one level the calls that START with the fragment come first: an
// operator who caught a piece of a callsign most often caught its beginning.
// The cap therefore drops the least useful end of the list.
function partialGroups(recs, frag) {
  const trxBand = _bandFromHz(app.frequency);
  const byCall  = new Map();
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    let e = byCall.get(r.call);
    if (!e) {
      e = { call: r.call, red: false, before: r.call.indexOf(frag), extra: r.call.length - frag.length };
      byCall.set(r.call, e);
    }
    if (trxBand && _bandFromHz(r.hz) === trxBand) e.red = true;
  }

  const all = Array.from(byCall.values());
  all.sort((a, b) =>
    (a.extra - b.extra) ||
    (a.before - b.before) ||
    (a.call < b.call ? -1 : a.call > b.call ? 1 : 0));

  const hidden = Math.max(0, all.length - PALETTE_MAX);
  const kept   = all.slice(0, PALETTE_MAX);

  const groups = [];
  kept.forEach(it => {
    const last = groups.length ? groups[groups.length - 1] : null;
    if (last && last.extra === it.extra) last.items.push(it);
    else groups.push({ extra: it.extra, items: [it] });
  });
  groups.reverse();
  return { groups, hidden, frag };
}

// ── The call palette ─────────────────────────────────────────────────────────
//
// Same shape as the RTTY palette and the PA panel: position:fixed, dragged by
// its head, anchored by the GAP from the window's bottom edge rather than by
// its top, clamped on every placement, geometry in localStorage. Floating and
// not in the layout flow on purpose -- it is re-rendered on every keystroke,
// and anything in the flow below the journal would resize the journal under the
// operator's fingers with every letter.
//
// What it does NOT persist is whether it is open: that is derived from whether
// anything matches. What it does persist is where it is, how big it is, and its
// own global switch -- which is separate from the DUPE view's, and on by
// default. A duplicate that scores is in the log being worked; a partial call
// is a memory aid worth asking the whole history about.
const CallPalette = (function () {
  const STORE_KEY = 'wifilt-log-call-palette';
  const MIN_W = 180, MIN_H = 90;

  let el = null, listEl = null, moreEl = null, chkEl = null;
  let pos = null, gap = null, placed = null;
  let size = null;            // set once the operator drags the corner
  let suppressed = false;     // ✕, until the next Space
  let isGlobal = true;        // the palette searches every log by default
  let lastData = null;

  // Wrapped both ways: a private window refuses localStorage outright, and a
  // palette that threw on load would take the whole log's script with it.
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const v = JSON.parse(raw);
      if (!v || typeof v !== 'object') return;
      if (typeof v.x === 'number' && typeof v.y === 'number') pos = { x: v.x, y: v.y };
      if (typeof v.gap === 'number') gap = v.gap;
      if (typeof v.w === 'number' && typeof v.h === 'number') size = { w: v.w, h: v.h };
      if (typeof v.global === 'boolean') isGlobal = v.global;
    } catch (_) {}
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        x: pos ? pos.x : null, y: pos ? pos.y : null, gap,
        w: size ? size.w : null, h: size ? size.h : null,
        global: isGlobal,
      }));
    } catch (_) {}
  }

  // A stored position is only valid against the window it was stored in. Clamp
  // on every load and every resize, or a palette dragged to the right of a wide
  // screen is simply gone on a laptop, with no way to get it back.
  function clamp(p) {
    if (!p) return p;
    const w = el ? el.offsetWidth  : MIN_W;
    const h = el ? el.offsetHeight : MIN_H;
    return {
      x: Math.min(Math.max(0, p.x), Math.max(0, window.innerWidth  - w)),
      y: Math.min(Math.max(0, p.y), Math.max(0, paletteFloor() - h)),
    };
  }

  // First ever opening: just above the Call field it belongs to.
  function anchorPos() {
    const r = inpCall ? inpCall.getBoundingClientRect() : null;
    const w = el ? el.offsetWidth  : MIN_W;
    const h = el ? el.offsetHeight : MIN_H;
    if (!r) return clamp({ x: 20, y: 20 });
    return clamp({ x: r.left, y: r.top - h - 8 });
  }

  // The palette hangs from the BOTTOM of the viewport: `gap` is the distance
  // from the window's bottom edge to the palette's own, and the top is derived
  // from it every time. That is what keeps it the same short distance above the
  // entry fields as the window resizes -- and, because the content changes on
  // every keystroke, what makes a growing list push its own top edge UP instead
  // of walking down over the field being typed in.
  function place() {
    if (!el) return;
    const h = el.offsetHeight;
    if (!pos) pos = anchorPos();
    if (gap === null) gap = paletteFloor() - (pos.y + h);
    pos = clamp({ x: pos.x, y: paletteFloor() - h - gap });
    el.style.left = pos.x + 'px';
    el.style.top  = pos.y + 'px';
    placed = { y: pos.y, h };
  }

  // Wherever the bottom edge has ENDED UP -- after a drag, or after the
  // browser's own resize handle grew the box downward from a fixed top -- is the
  // new anchor. A geometry place() itself wrote is not a move and is skipped,
  // or every keystroke that changed the list's height would walk the palette
  // down the screen.
  function syncGap(force) {
    if (!el || !pos) return;
    const h = el.offsetHeight;
    if (!force && placed && placed.y === pos.y && placed.h === h) return;
    gap = paletteFloor() - (pos.y + h);
    placed = { y: pos.y, h };
  }

  function mountDrag(handle) {
    let dragging = false, dx = 0, dy = 0;
    handle.addEventListener('pointerdown', e => {
      if (e.target.closest('button, input, label')) return;
      dragging = true;
      dx = e.clientX - el.offsetLeft;
      dy = e.clientY - el.offsetTop;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();        // no text selection, and no focus change
    });
    handle.addEventListener('pointermove', e => {
      if (!dragging) return;
      pos = clamp({ x: e.clientX - dx, y: e.clientY - dy });
      el.style.left = pos.x + 'px';
      el.style.top  = pos.y + 'px';
    });
    function end() {
      if (!dragging) return;
      dragging = false;
      syncGap(true);             // a drag back to the same pixel is still "here"
      save();
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function build() {
    el = document.createElement('div');
    el.className = 'call-palette ds-hidden';
    el.id = 'callPalette';
    el.innerHTML =
      '<div class="cp-head" id="cpHead">' +
        '<span class="cp-title">CALL</span>' +
        '<label class="cp-global" title="Search every log, not just the active one">' +
          '<input type="checkbox" id="cpGlobal"> global</label>' +
        '<button class="cp-close" id="cpClose" type="button" title="Hide until the next Space">&#10005;</button>' +
      '</div>' +
      '<div class="cp-more ds-hidden" id="cpMore"></div>' +
      '<div class="cp-list" id="cpList"></div>';
    document.body.appendChild(el);

    listEl = el.querySelector('#cpList');
    moreEl = el.querySelector('#cpMore');
    chkEl  = el.querySelector('#cpGlobal');
    chkEl.checked = isGlobal;
    chkEl.addEventListener('change', () => {
      isGlobal = chkEl.checked;
      save();
      refreshCallSearch();       // the switch IS the query; no second keypress
    });
    el.querySelector('#cpClose').addEventListener('click', () => {
      suppressed = true;
      hide();
      restoreCaret();
    });
    mountDrag(el.querySelector('#cpHead'));

    if (size) { el.style.width = size.w + 'px'; el.style.height = size.h + 'px'; }

    // Native resize on both axes, so the grab handle is the browser's own. The
    // list is the flex child, so every pixel added goes to the calls.
    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        if (!el || el.classList.contains('ds-hidden')) return;
        // Only a real drag of the handle sets an explicit size; a content
        // change leaves width alone and is handled by place() above.
        if (el.style.width || el.style.height) {
          size = { w: el.offsetWidth, h: el.offsetHeight };
        }
        syncGap();
        save();
      }).observe(el);
    }
  }

  // A call is drawn with the matched fragment carrying the colour and the rest
  // of it dimmed -- red when that station has been worked on this band, amber
  // otherwise. Built from nodes, not markup: these strings come out of the
  // database and one of them is a callsign an operator typed.
  function callNode(item, frag) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cp-call' + (item.red ? ' cp-band' : ' cp-other');
    btn.title = item.call;
    const idx = item.call.indexOf(frag);
    const add = (text, cls) => {
      if (!text) return;
      const sp = document.createElement('span');
      if (cls) sp.className = cls;
      sp.textContent = text;
      btn.appendChild(sp);
    };
    if (idx < 0) { add(item.call, 'cp-dim'); }
    else {
      add(item.call.slice(0, idx), 'cp-dim');
      add(item.call.slice(idx, idx + frag.length), 'cp-hl');
      add(item.call.slice(idx + frag.length), 'cp-dim');
    }
    btn.addEventListener('click', () => {
      // Same hand-off a DXC spot gets: the value, an input event so the DXCC
      // lookup follows, the focus, and the caret at the end of what landed.
      inpCall.value = item.call;
      inpCall.dispatchEvent(new Event('input'));
      inpCall.focus();
      try { inpCall.setSelectionRange(inpCall.value.length, inpCall.value.length); } catch (_) {}
    });
    return btn;
  }

  function render() {
    if (!lastData || !lastData.groups.length) { hide(); return; }
    listEl.textContent = '';
    lastData.groups.forEach(g => {
      const block = document.createElement('div');
      block.className = 'cp-group';
      const tag = document.createElement('span');
      tag.className = 'cp-tag';
      tag.textContent = '+' + g.extra;
      block.appendChild(tag);
      g.items.forEach(it => block.appendChild(callNode(it, lastData.frag)));
      listEl.appendChild(block);
    });
    if (lastData.hidden) {
      moreEl.textContent = '+' + lastData.hidden + ' more';
      moreEl.classList.remove('ds-hidden');
    } else {
      moreEl.classList.add('ds-hidden');
    }
    el.classList.remove('ds-hidden');
    place();
    listEl.scrollTop = listEl.scrollHeight;   // the closest matches are at the bottom
  }

  function show(data, frag) {
    if (suppressed) return;
    if (!data || !data.groups.length) { lastData = null; hide(); return; }
    if (!el) build();
    lastData = { groups: data.groups, hidden: data.hidden, frag };
    render();
  }

  function hide() {
    if (el) el.classList.add('ds-hidden');
  }

  function unsuppress() { suppressed = false; }

  load();

  // A window resize has to READ the gap, never rewrite it, or a placement the
  // clamp had to pull back on a short window would forget where the operator
  // put the palette.
  window.addEventListener('resize', () => {
    if (el && !el.classList.contains('ds-hidden')) place();
  });

  return { show, hide, unsuppress, isGlobal: () => isGlobal };
})();

function handleExchEnter(e) {
  if (e.key !== 'Enter' || e.altKey) return;
  e.preventDefault();

  const call = inpCall.value.trim();
  const exch = inpExch.value.trim();

  if (!call) {
    inpCall.focus();
    return;
  }

  if (!exch) {
    if (app.runMode === 'RUN') {
      app.prevCallSent = call;
      sendMacroText('TXEXCH');
    } else {
      // Grilled 2026-08-30: same SPCALL swap as handleCallEnter's own S&P
      // branch above — was a hardcoded sendRawText(stationCall).
      sendMacroText('SPCALL');
    }
    showHint('Enter exchange');
    return;
  }

  // RUN mode: if call was corrected after TXEXCH was sent, re-announce and suppress regular TU
  if (app.runMode === 'RUN' && app.prevCallSent && call !== app.prevCallSent) {
    app.skipNextTu = true;
    sendMacroText('CALLTU');
  }

  // Both filled → S&P sends exchange memory first, then log QSO
  if (app.runMode !== 'RUN') {
    sendMacroText('TXEXCHSP');
  }
  // Both filled → log QSO
  logQso(call, exch);
}

// ── QSO logging ───────────────────────────────────────────────────────────────

function logCurrentQsoOnly() {
  const call = inpCall.value.trim();
  const exch = inpExch.value.trim();

  if (!call) {
    showHint('Enter callsign');
    inpCall.focus();
    return;
  }

  logQso(call, exch, { sendPostActions: false, hint: 'QSO logged without TX' });
}

// What mode gets written into a logged QSO row. USB-D/LSB-D has no meaning of
// its own for the log -- it's whichever data mode is actually running,
// identified by who currently holds the shared AUD1 session (grilled
// 2026-08-28): RTTY-ICOM -> 'RTTY' (same tag a true RTTY/RTTY-R QSO gets),
// JS8Call -> 'JS8' (JS8 has no keying path here, only correct log tagging).
// Anything else (WSPR/Mercury/nobody) leaves the raw mode text untouched --
// there is no better answer to invent for a data QSO nobody's page claims.
function loggedMode() {
  if (LogMacros.modeGroup(app.mode) !== 'DATA') return app.mode;
  if (app.aud1Role === 'rtty') return 'RTTY';
  if (app.aud1Role === 'jtty') return 'JTTY';
  if (app.aud1Role === 'js8')  return 'JS8';
  return app.mode;
}

function logQso(call, exch, options) {
  const opts = options || {};
  const log = LogManager.getActiveLog();
  if (!log) {
    showHint('No log open — press LOG to create one');
    LogManager.openModal();
    return;
  }

  const now        = new Date();
  const dateUtc    = now.toISOString().slice(0, 10);
  const timeUtc    = String(now.getUTCHours()).padStart(2,'0') + ':' +
                     String(now.getUTCMinutes()).padStart(2,'0');
  // Sent: what actually went on the air wins over the field, so a later edit
  // cannot rewrite history. Falls back to the field as it stands when nothing was
  // keyed at all (phone, a mode with no keying path, "log without TX").
  const rstSent    = app.rstSentTx || rstForLog(inpRst.value, app.mode);
  // The exchange likewise; nothing keyed means the one the log would have sent.
  const exchSent   = app.exchSentTx || sentExchangeFor(macroCtx(), 'TXEXCH');
  // Received: nothing was ever transmitted for it, so the field is the only
  // source there is — taken as it stands, not second-guessed.
  const rstRcvd    = rstForLog(inpRstRcvd.value, app.mode);

  // DXCC lookup
  const dxcc = window.DXCC ? DXCC.lookupDxcc(call) : null;
  if (dxcc) {
    const myLoc = log.myLocator || '';
    if (myLoc && window.DXCC) {
      const myPos = DXCC.locatorToLatLon(myLoc);
      if (myPos) {
        const { qrbKm, azimuthDeg } = DXCC.calculateQrbAzimuth(
          myPos.lat, myPos.lon, dxcc.latitude, dxcc.longitude
        );
        dxcc.qrbKm      = qrbKm;
        dxcc.azimuthDeg = azimuthDeg;
      }
    }
  }

  // LOC mode: explicit NRLOC exchange type, or auto-triggered on 6m and up
  const locMode = (log.defaultExchange === 'NRLOC') || (app.frequency > 49_000_000);

  // Extract Maidenhead locator from received exchange in LOC mode
  let locatorReceived = '';
  if (locMode) {
    const m = exch.match(/\b([A-R]{2}\d{2}[A-X]{2})\b/i);
    if (m) locatorReceived = m[1].toUpperCase();
    // Recalculate QRB/azimuth from received locator when available
    if (locatorReceived && dxcc && window.DXCC) {
      const myLoc = log.myLocator || '';
      const dxPos = DXCC.locatorToLatLon(locatorReceived);
      const myPos = myLoc ? DXCC.locatorToLatLon(myLoc) : null;
      if (dxPos && myPos) {
        const { qrbKm, azimuthDeg } = DXCC.calculateQrbAzimuth(
          myPos.lat, myPos.lon, dxPos.lat, dxPos.lon
        );
        dxcc.qrbKm      = qrbKm;
        dxcc.azimuthDeg = azimuthDeg;
      }
    }
  }

  const qso = {
    logId:            log.id,
    qsoNumber:        log.nextQsoNumber,
    qsoDateUtc:       dateUtc,
    timeOnUtc:        timeUtc,
    timestampUtc:     now.toISOString(),
    call:             call,
    rstSent:          rstSent,
    rstReceived:      rstRcvd,
    exchangeReceived: exch,
    exchangeSent:     exchSent.text,
    frequencyHz:      app.frequency,
    frequencyDisplay: formatFreq(app.frequency),
    mode:             loggedMode(),
    trx:              app.trxLabels[app.activeTrx - 1],
    dxcc:             dxcc || null,
    locatorReceived:  locatorReceived,
    bandClass:        locMode ? 'VHF_PLUS' : 'HF',
    note:             '',
  };
  if (exchSent.serial != null) qso.serialSent = exchSent.serial;

  LogDB.addQso(qso)
    .then(saved => {
      LogManager.bumpQsoNumber();
      refreshExchLabel();
      appendJournalRow(saved);
      _onQsoBackupHook();
      // Phase 5: send TU macro + reset RIT
      if (opts.sendPostActions !== false) sendTuAndResetRit();
      clearForm();
      // A logged QSO ends the search -- but only in RUN, where the next station
      // calls in and the journal is what the operator wants back on screen. In
      // S&P they go straight on to the next call off the same band, and the
      // palette tracking their typing is the point of having it.
      if (app.runMode === 'RUN') disarmCallSearch();
      if (opts.hint) showHint(opts.hint);
      // Show "prev exch" button in S&P mode after logging
      if (app.runMode === 'SP') setPrevExchVisible(true);
      inpCall.focus();
    })
    .catch(err => {
      // Do NOT clear form or advance QSO number on error
      showHint('DB error: ' + (err.message || err));
    });
}

function sendTuAndResetRit() {
  if (app.runMode === 'RUN') {
    if (app.skipNextTu) {
      app.skipNextTu = false;
    } else {
      sendMacroText('TU');
    }
  }
  // Reset RIT via HTTP POST /cmd
  if (app.connected) {
    fetch('/cmd', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'setRitClear' }),
    }).catch(() => {});
  }
}

// ── Journal: append a QSO row (Phase 4 will call this) ───────────────────────

function appendJournalRow(qso, displayNr) {
  const hint = document.getElementById('logEmptyHint');
  if (hint) hint.remove();

  const body = document.getElementById('logJournalBody');
  const row  = document.createElement('div');
  row.className = qso.deleted ? 'qso-row qso-deleted' : 'qso-row';
  row.dataset.logId = qso.logId || '';
  row.dataset.call  = qso.call  || '';
  row.dataset.qsoId = qso.id    != null ? String(qso.id) : '';

  const dxccText = (() => {
    if (qso.deleted) return '';
    const d = shownDxcc(qso);
    if (!d) return '';
    const parts = [];
    if (d.country) parts.push(d.country);
    if (d.qrbKm != null) parts.push(d.qrbKm + ' km');
    if (d.azimuthDeg != null && qso.bandClass === 'VHF_PLUS') parts.push(d.azimuthDeg + '°');
    return parts.join(' | ');
  })();

  const cols = [
    { cls: 'jcol-nr',   text: String(displayNr != null ? displayNr : qso.qsoNumber).padStart(3, '0') },
    { cls: 'jcol-date', text: qso.deleted ? '' : (qso.qsoDateUtc  || '') },
    { cls: 'jcol-time', text: qso.deleted ? '' : (qso.timeOnUtc   || '--:--') },
    { cls: 'jcol-call', text: qso.deleted ? '' : (qso.call        || '') },
    { cls: 'jcol-freq', text: qso.deleted ? '' : (qso.frequencyDisplay || '') },
    { cls: 'jcol-mode', text: qso.deleted ? '' : (qso.mode        || '') },
    { cls: 'jcol-snt',  text: qso.deleted ? '' : (qso.rstSent     || '') },
    { cls: 'jcol-rcv',  text: qso.deleted ? '' : (qso.rstReceived || '') },
    { cls: 'jcol-exch', text: qso.deleted ? '' : (qso.exchangeReceived || '') },
    { cls: 'jcol-trx',  text: qso.deleted ? '' : (qso.trx         || '') },
    { cls: 'jcol-dxcc', text: dxccText },
  ];

  cols.forEach(({ cls, text }) => {
    const span = document.createElement('span');
    span.className = 'jcol ' + cls;
    span.textContent = text;
    row.appendChild(span);
  });

  if (!qso.deleted) row.title = 'Click to edit';

  body.appendChild(row);
  // A logged QSO always brings the journal to it -- that is the operator's own
  // action, not a resize, and the form has already cleared, so this is the only
  // confirmation the QSO landed at all.
  //
  // Through JournalBottom and not scrollIntoView({block:'end'}), on two counts.
  // scrollIntoView aligns the row's bottom edge with the scrollport's, which
  // stops 4px short of the true bottom because .log-journal-body carries that
  // much bottom padding -- close enough to look right, far enough that the
  // "is the journal at its bottom" test read false after every page load, and
  // the first band map toggle would then drop the newest QSO. It also scrolls
  // horizontally, which would slide the columns out from under the header on a
  // narrow screen.
  JournalBottom.pin();
}

// ── QSO row click → edit dialog ───────────────────────────────────────────────

document.getElementById('logJournalBody').addEventListener('click', e => {
  const row = e.target.closest('.qso-row[data-qso-id]');
  if (!row || !row.dataset.qsoId) return;
  openQsoEdit(Number(row.dataset.qsoId));
});

document.getElementById('logJournalBody').addEventListener('contextmenu', e => {
  const callSpan = e.target.closest('.jcol-call');
  if (!callSpan) return;
  const row = callSpan.closest('.qso-row');
  if (!row || !row.dataset.call) return;
  e.preventDefault();
  window.open('https://www.google.com/search?q=' + encodeURIComponent(row.dataset.call), '_blank');
});

// ── Call search ───────────────────────────────────────────────────────────────

document.getElementById('jhdrCall').addEventListener('click', () => {
  const row = document.getElementById('logCallSearchRow');
  const inp = document.getElementById('logCallSearchInp');
  row.classList.remove('ds-hidden');
  inp.value = '';
  inp.focus();
  applyCallSearch('');
});

document.getElementById('logCallSearchClose').addEventListener('click', closeCallSearch);

document.getElementById('logCallSearchInp').addEventListener('input', e => {
  applyCallSearch(e.target.value.trim());
});

document.getElementById('logCallSearchInp').addEventListener('keydown', e => {
  if (e.key === 'Escape') closeCallSearch();
});

function closeCallSearch() {
  document.getElementById('logCallSearchRow').classList.add('ds-hidden');
  applyCallSearch('');
}

function applyCallSearch(query) {
  const q = query.toUpperCase();
  const rows = document.querySelectorAll('#logJournalBody .qso-row');
  let first = null;
  rows.forEach(row => {
    const callSpan = row.querySelector('.jcol-call');
    const rawCall  = row.dataset.call || '';
    if (!q) {
      row.classList.remove('qso-search-dim', 'qso-search-hl');
      if (callSpan) callSpan.textContent = rawCall;
    } else {
      const idx = rawCall.toUpperCase().indexOf(q);
      const match = idx !== -1;
      row.classList.toggle('qso-search-dim', !match);
      row.classList.toggle('qso-search-hl',   match);
      if (callSpan) {
        if (match) {
          const pre  = rawCall.slice(0, idx);
          const mid  = rawCall.slice(idx, idx + q.length);
          const post = rawCall.slice(idx + q.length);
          callSpan.innerHTML = esc(pre) + '<mark class="call-search-mark">' + esc(mid) + '</mark>' + esc(post);
        } else {
          callSpan.textContent = rawCall;
        }
      }
      if (match && !first) first = row;
    }
  });
  if (first) first.scrollIntoView({ block: 'center' });
}

let _qsoEditQso = null;

function openQsoEdit(qsoId) {
  LogDB.getQso(qsoId).then(qso => {
    if (!qso) { console.warn('openQsoEdit: QSO not found, id=', qsoId); return; }
    _qsoEditQso = qso;
    let modal = document.getElementById('qsoEditModal');
    if (!modal) modal = buildQsoEditModal();
    fillQsoEditForm(qso);
    modal.classList.remove('lm-hidden');
    document.getElementById('qeCall').focus();
  }).catch(err => { console.error('openQsoEdit error:', err); });
}

function buildQsoEditModal() {
  const el = document.createElement('div');
  el.id = 'qsoEditModal';
  el.className = 'lm-modal lm-hidden';
  el.innerHTML = `
    <div class="lm-box" style="width:min(440px,calc(100vw - 24px))">
      <div class="lm-header">
        <span class="lm-title" id="qeTitle">Edit QSO</span>
        <button class="lm-close" id="qeClose">×</button>
      </div>
      <div class="lm-section">
        <div class="lm-form">
          <label class="lm-row"><span>Call</span><input id="qeCall" maxlength="16" autocapitalize="characters" spellcheck="false" autocomplete="off"></label>
          <label class="lm-row"><span>Date UTC</span><input id="qeDate" type="date"></label>
          <label class="lm-row"><span>Time UTC</span><input id="qeTime" type="time"></label>
          <label class="lm-row"><span>Freq (kHz)</span><input id="qeFreq" inputmode="decimal" spellcheck="false" autocomplete="off"></label>
          <label class="lm-row"><span>Mode</span>
            <select id="qeMode" class="lm-row-select">
              <option value="USB">USB</option>
              <option value="LSB">LSB</option>
              <option value="CW">CW</option>
              <option value="CW-R">CW-R</option>
              <option value="RTTY">RTTY</option>
              <option value="JS8">JS8</option>
              <option value="FM">FM</option>
              <option value="AM">AM</option>
            </select>
          </label>
          <label class="lm-row"><span>RST Sent</span><input id="qeSnt" maxlength="3" autocomplete="off"></label>
          <label class="lm-row"><span>RST Rcvd</span><input id="qeRcv" maxlength="3" autocomplete="off"></label>
          <label class="lm-row"><span>Exchange</span><input id="qeExch" maxlength="20" autocomplete="off"></label>
        </div>
      </div>
      <div class="lm-section qe-actions">
        <button id="qeDelete" class="lm-btn lm-btn-del">Delete</button>
        <div class="qe-actions-right">
          <button id="qeCancel" class="lm-btn">Cancel</button>
          <button id="qeSave" class="lm-btn lm-btn-primary">Save</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  document.getElementById('qeClose').addEventListener('click', closeQsoEdit);
  document.getElementById('qeCancel').addEventListener('click', closeQsoEdit);
  el.addEventListener('click', e => { if (e.target === el) closeQsoEdit(); });
  // Enter in any text field saves (not in <select>, where Enter picks an option)
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveQsoEdit(); }
  });
  document.getElementById('qeSave').addEventListener('click', saveQsoEdit);
  document.getElementById('qeDelete').addEventListener('click', deleteQsoEdit);

  const callInp = document.getElementById('qeCall');
  callInp.addEventListener('input', () => {
    const p = callInp.selectionStart;
    callInp.value = callInp.value.toUpperCase();
    callInp.setSelectionRange(p, p);
  });

  return el;
}

function fillQsoEditForm(qso) {
  document.getElementById('qeTitle').textContent = 'Edit QSO #' + String(qso.qsoNumber).padStart(3, '0');
  document.getElementById('qeCall').value  = qso.call          || '';
  document.getElementById('qeDate').value  = qso.qsoDateUtc    || '';
  document.getElementById('qeTime').value  = qso.timeOnUtc     || '';
  document.getElementById('qeFreq').value  = qso.frequencyHz   ? (qso.frequencyHz / 1000).toString() : '';
  const modeEl = document.getElementById('qeMode');
  modeEl.value = Array.from(modeEl.options).find(o => o.value === qso.mode) ? qso.mode : 'USB';
  document.getElementById('qeSnt').value   = qso.rstSent          || '';
  document.getElementById('qeRcv').value   = qso.rstReceived      || '';
  document.getElementById('qeExch').value  = qso.exchangeReceived || '';
}

function closeQsoEdit() {
  const modal = document.getElementById('qsoEditModal');
  if (modal) modal.classList.add('lm-hidden');
  _qsoEditQso = null;
}

function abortTransmission() {
  const trxIdx = app.activeTrx - 1;
  const isOi3  = app.trxOi3[trxIdx] && trxIdx > 0;
  // An AFSK send is paced by the browser, not bit-banged by the firmware, so
  // /cmd abortCw has never been able to stop one -- until the palette existed
  // there was no way to stop it from here at all, and Esc silently did
  // nothing in USB-D/LSB-D.
  if (window.RttyPanel && window.RttyPanel.txBusy()) { window.RttyPanel.abort(); return; }
  if (window.JttyPanel && window.JttyPanel.txBusy()) { window.JttyPanel.abort(); return; }
  // A JTTY page in another tab is paced by that tab: ask it to stop.
  if (app.aud1Role === 'jtty' && jttyTxChannel) {
    try { jttyTxChannel.postMessage({ type: 'jtty-tx-abort' }); } catch (_error) {}
    return;
  }
  if (isOi3) {
    fetch('/oi3/abort-cw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trx: app.activeTrx }),
    }).catch(() => {});
  } else {
    fetch('/cmd', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'abortCw' }),
    }).catch(() => {});
  }
}

function saveQsoEdit() {
  if (!_qsoEditQso) return;
  const call = document.getElementById('qeCall').value.trim().toUpperCase();
  if (!call) return;
  const hz = Math.round(parseFloat(document.getElementById('qeFreq').value.replace(',', '.')) * 1000) || _qsoEditQso.frequencyHz || 0;

  // The DXCC block belongs to the call: an edited call gets its own (until
  // 2026-11-15 it kept the old one's country, zones and distance), and a save
  // is the moment a stale stored country is put right -- the operator is
  // writing this QSO anyway.
  _qsoEditQso.dxcc = shownDxcc(Object.assign({}, _qsoEditQso, {
    call, dxcc: call !== _qsoEditQso.call ? null : _qsoEditQso.dxcc }));

  _qsoEditQso.call             = call;
  _qsoEditQso.qsoDateUtc       = document.getElementById('qeDate').value;
  _qsoEditQso.timeOnUtc        = document.getElementById('qeTime').value;
  _qsoEditQso.frequencyHz      = hz;
  _qsoEditQso.frequencyDisplay = formatFreq(hz);
  _qsoEditQso.mode             = document.getElementById('qeMode').value;
  _qsoEditQso.rstSent          = document.getElementById('qeSnt').value.trim();
  _qsoEditQso.rstReceived      = document.getElementById('qeRcv').value.trim();
  _qsoEditQso.exchangeReceived = document.getElementById('qeExch').value.trim();
  _qsoEditQso.deleted          = false;

  LogDB.updateQso(_qsoEditQso).then(() => {
    updateJournalRow(_qsoEditQso);
    closeQsoEdit();
  });
}

function deleteQsoEdit() {
  if (!_qsoEditQso) return;
  _qsoEditQso.deleted = true;
  LogDB.updateQso(_qsoEditQso).then(() => {
    updateJournalRow(_qsoEditQso);
    closeQsoEdit();
  });
}

function updateJournalRow(qso) {
  const row = document.querySelector('.qso-row[data-qso-id="' + qso.id + '"]');
  if (!row) return;
  if (qso.deleted) {
    row.className = 'qso-row qso-deleted';
    Array.from(row.children).forEach(span => {
      if (!span.classList.contains('jcol-nr')) span.textContent = '';
    });
  } else {
    row.className = 'qso-row';
    const dxccText = (() => {
      const d = shownDxcc(qso);
      if (!d) return '';
      const parts = [];
      if (d.country) parts.push(d.country);
      if (d.qrbKm != null) parts.push(d.qrbKm + 'km');
      return parts.join(' | ');
    })();
    const vals = [
      String(qso.qsoNumber).padStart(3, '0'),
      qso.qsoDateUtc || '',
      qso.timeOnUtc  || '--:--',
      qso.call       || '',
      qso.frequencyDisplay || '',
      qso.mode       || '',
      qso.rstSent    || '',
      qso.rstReceived || '',
      qso.exchangeReceived || '',
      qso.trx        || '',
      dxccText,
    ];
    Array.from(row.children).forEach((span, i) => { span.textContent = vals[i] || ''; });
  }
}

// ── Action buttons (*?, nr?, prev exch, check) ────────────────────────────────

const btnCallQ  = document.getElementById('btnCallQ');
const btnNrQ    = document.getElementById('btnNrQ');
const btnPrevEx = document.getElementById('btnPrevEx');
const btnCheck  = document.getElementById('btnCheck');

btnCallQ.addEventListener('click', () => {
  sendRawText((inpCall.value.trim() || '') + '?');
  inpCall.focus();
});

btnNrQ.addEventListener('click', () => {
  // Grilled 2026-08-30: was sendRawText('nr?') — a hardcoded literal, same
  // gap as SPCALL, closed the same way.
  sendMacroText('NRQ');
  inpExch.focus();
});

btnPrevEx.addEventListener('click', () => {
  if (window.LogMacros) {
    noteTxStarted();
    LogMacros.sendMacro('TXEXCHSP2', macroCtx());
  }
  inpCall.focus();
});

btnCheck.addEventListener('click', () => {
  armCallSearch();
  inpCall.focus();
});

function setPrevExchVisible(visible) {
  btnPrevEx.classList.toggle('btn-action-hidden', !visible);
}

// ── Active log display ────────────────────────────────────────────────────────

const btnOpenLog = document.getElementById('btnOpenLog');
btnOpenLog.addEventListener('click', () => LogManager.openModal());

// The button reads just LOG; the active log's name is its tooltip (2026-11-15).
// "LOG: <name>" grew with every long contest name and pushed the rest of the
// bar off the right edge. Lit means a log is active.
function onActiveLogChanged(log) {
  refreshExchLabel();
  btnOpenLog.textContent = 'LOG';
  if (!log) {
    btnOpenLog.title = 'No log active — open / create log';
    btnOpenLog.classList.remove('btn-trx-active');
    return;
  }
  btnOpenLog.title = 'Log: ' + (log.contestName || '—') + ' — open / create log';
  btnOpenLog.classList.add('btn-trx-active');
  // reload journal rows for the active log
  loadJournalFromDb(log.id);
  // A different log is a different answer to the same question: which half of
  // each search is "this log" has just moved, and a log created or renamed in
  // the picker changes what the LOG column should read.
  _logMetaCache = null;
  refreshCallSearch();
  if (window.LogStats) window.LogStats.refresh();
}

LogManager.onLogChanged(onActiveLogChanged);

// LOGSYNC pulls remote QSOs and the JS8 page logs its own -- each in its own
// tab, through its own copy of log-db.js, which this tab's call index cannot
// see. There is no channel between them, so the moment this tab comes back to
// the front is the moment to assume the database moved. Without this a station
// synced while the operator was elsewhere would read as "never worked", which
// is the one wrong answer a dupe check must not give.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  invalidateSearchCaches();
  refreshCallSearch();
  if (window.LogStats) window.LogStats.refresh();
});

// ── Macro editor (MACROS button) ──────────────────────────────────────────────
//
// Grilled 2026-08-30: editable CW/RTTY macro templates, stored server-side at
// /log-macros.json (LogMacros.save/getStore/defaults, log.js:696+) so every
// browser pointed at this station sees the same wording. This modal just
// edits the 16 template strings (8 macro types × CW/RTTY) as plain text with
// {PLACEHOLDER} tokens — the "smart" part (when {LOC}/{UTC}/{TU} resolve to
// something vs. empty) stays in LogMacros.computeMacroVars(), unaffected by
// what the operator types here.

const MACRO_EDITOR_TYPES = [
  { key: 'CQ',        label: 'CQ' },
  { key: 'TXEXCH',    label: 'Exchange — RUN' },
  { key: 'TXEXCHSP',  label: 'Exchange — S&P' },
  { key: 'TXEXCHSP2', label: 'Prev exchange — S&P' },
  { key: 'TU',        label: 'TU (after log)' },
  { key: 'CALLTU',    label: 'Call + TU' },
  // Grilled 2026-08-30: previously sendRawText()'s own hardcoded raw
  // strings, unreachable from here at all.
  { key: 'SPCALL',    label: 'My call (S&P)' },
  { key: 'NRQ',       label: 'NR? (repeat number)' },
];

// Fixed sample values so the preview means something even with no QSO in
// progress — mirrors updateMacroPreview()'s use of buildMacro() but never
// touches the real form or app state.
function macroEditorSampleCtx(mg) {
  return {
    mode:          mg === 'RTTY' ? 'RTTY' : 'CW',
    freqHz:        14_000_000,
    stationCall:   'OK1ABC',
    call:          'W1AW',
    exchangeType:  'NR',
    exchange:      '059',
    rstSent:       '599',
    qsoNumber:     42,
    prevQsoNumber: 41,
    myLocator:     'JO70FD',
    cwAbbrev:      true,
  };
}

function macroEditorFieldId(mode, type) { return 'mx_' + mode + '_' + type; }

function _mxEsc(s) {
  return String(s || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// <input type="text"> silently strips real CR/LF characters from its value
// (the HTML "value sanitization algorithm" for single-line text controls) —
// four of the six RTTY defaults legitimately start with one ('\r\n ', see
// MacroDefaults.rtty in LogMacros). So the field never holds a raw control
// character: it shows/accepts the literal two-character escapes \r and \n,
// unescaped only right before the text is rendered or saved. A CW template
// never contains one, so this is a no-op there.
function _mxEscapeCtrl(s)   { return String(s || '').replace(/\r/g, '\\r').replace(/\n/g, '\\n'); }
function _mxUnescapeCtrl(s) { return String(s || '').replace(/\\r/g, '\r').replace(/\\n/g, '\n'); }

// Grilled 2026-08-30: CW and RTTY each get their own tab below the help
// section (12 rows in one flat list was too tall) and a Default button turns
// amber whenever that field no longer matches its stock default -- a
// standing "this one isn't stock" marker, not a transient unsaved-edit flag,
// so it stays lit across re-opens of the editor until Default is clicked (or
// the operator retypes the exact default text by hand). The tab itself gets
// a matching dot when any of its 6 macros is non-default, so a customization
// on the tab you're not looking at is still visible.

function buildMacroEditorModal() {
  const el = document.createElement('div');
  el.id = 'macroEditorModal';
  el.className = 'lm-modal lm-hidden';

  const help = (window.LogMacros && LogMacros.helpVars) || [];
  const helpHtml = help.map(h =>
    '<div class="mx-help-item"><b>{' + h.tok + '}</b> — ' + _mxEsc(h.desc) + '</div>').join('');

  const rowsHtml = mode => MACRO_EDITOR_TYPES.map(t => {
    const id = macroEditorFieldId(mode, t.key);
    return `
      <div class="lm-row mx-row">
        <span>${t.label}</span>
        <input type="text" class="mx-input" id="${id}" data-mode="${mode}" data-type="${t.key}" spellcheck="false" autocomplete="off">
        <button type="button" class="lm-btn lm-btn-sm mx-default-btn" data-mode="${mode}" data-type="${t.key}">Default</button>
      </div>
      <div class="mx-preview" id="${id}_prev"></div>`;
  }).join('');

  el.innerHTML = `
    <div class="lm-box mx-box">
      <div class="lm-header">
        <span class="lm-title">CW / RTTY / JTTY macros</span>
        <button class="lm-close" id="mxClose" type="button">✕</button>
      </div>
      <div class="lm-body">
        <section class="lm-section">
          <div class="lm-section-title">Placeholders</div>
          <div class="mx-help">${helpHtml}</div>
        </section>
        <section class="lm-section">
          <div class="lm-section-title">TX serial offset<span class="mx-tab-dot" id="mxSerialDot" hidden></span></div>
          <div class="lm-row lm-row-check">
            <span>Offset</span>
            <label class="lm-check-wrap">
              <input type="checkbox" id="mxSerialEnable">
              <span class="lm-check-text">Send my own numbering from 001</span>
            </label>
          </div>
          <label class="lm-row">
            <span>Log QSO# = 001</span>
            <input id="mxSerialBase" type="number" min="1" step="1">
          </label>
          <div class="mx-serial-note" id="mxSerialNote"></div>
        </section>
        <div class="mx-tabs" role="tablist">
          <button type="button" class="lm-btn mx-tab" id="mxTabCw" data-mode="cw" role="tab">CW<span class="mx-tab-dot" hidden></span></button>
          <button type="button" class="lm-btn mx-tab" id="mxTabRtty" data-mode="rtty" role="tab">RTTY<span class="mx-tab-dot" hidden></span></button>
          <button type="button" class="lm-btn mx-tab" id="mxTabJtty" data-mode="jtty" role="tab">JTTY<span class="mx-tab-dot" hidden></span></button>
        </div>
        <section class="lm-section mx-panel" id="mxPanelCw" data-mode="cw">
          <div class="lm-form">${rowsHtml('cw')}</div>
        </section>
        <section class="lm-section mx-panel" id="mxPanelRtty" data-mode="rtty">
          <div class="lm-form">${rowsHtml('rtty')}</div>
        </section>
        <section class="lm-section mx-panel" id="mxPanelJtty" data-mode="jtty">
          <div class="lm-form">${rowsHtml('jtty')}</div>
        </section>
        <div class="lm-actions mx-actions">
          <span id="mxStatus" class="mx-status"></span>
          <button type="button" class="lm-btn" id="mxCancel">Cancel</button>
          <button type="button" class="lm-btn lm-btn-primary" id="mxSave">Save</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(el);

  el.addEventListener('click', e => { if (e.target === el) closeMacroEditor(); });
  document.getElementById('mxClose').addEventListener('click', closeMacroEditor);
  document.getElementById('mxCancel').addEventListener('click', closeMacroEditor);
  document.getElementById('mxSave').addEventListener('click', onMacroEditorSave);

  ['mxSerialEnable', 'mxSerialBase'].forEach(id => {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.addEventListener('input',  _mxSerialRefresh);
    inp.addEventListener('change', _mxSerialRefresh);
  });

  el.querySelectorAll('.mx-tab').forEach(tab => {
    tab.addEventListener('click', () => _macroEditorShowTab(tab.dataset.mode));
  });

  el.querySelectorAll('.mx-input').forEach(inp => {
    inp.addEventListener('input', () => _macroEditorOnFieldChange(inp.dataset.mode, inp.dataset.type));
  });
  el.querySelectorAll('.mx-default-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode, type = btn.dataset.type;
      const defaults = (window.LogMacros && LogMacros.defaults()) || {};
      const inp = document.getElementById(macroEditorFieldId(mode, type));
      if (inp) {
        inp.value = _mxEscapeCtrl(((defaults[mode] || {})[type]) || '');
        _macroEditorOnFieldChange(mode, type);
      }
    });
  });

  return el;
}

const MACRO_EDITOR_MODES = ['cw', 'rtty', 'jtty'];
const _mxCap = m => m.charAt(0).toUpperCase() + m.slice(1);
const macroEditorPanelId = m => 'mxPanel' + _mxCap(m);
const macroEditorTabId = m => 'mxTab' + _mxCap(m);

function _macroEditorShowTab(mode) {
  const modal = document.getElementById('macroEditorModal');
  if (!modal) return;
  MACRO_EDITOR_MODES.forEach(m => {
    document.getElementById(macroEditorPanelId(m)).classList.toggle('lm-hidden', m !== mode);
    document.getElementById(macroEditorTabId(m)).classList.toggle('lm-btn-primary', m === mode);
  });
}

// Preview + "differs from default" both depend on the field's current text,
// so every place that can change a field (typing, Default) runs both here
// instead of remembering to call two separate updaters.
function _macroEditorOnFieldChange(mode, type) {
  _macroEditorUpdatePreview(mode, type);
  _macroEditorUpdateDirty(mode, type);
}

function _macroEditorUpdatePreview(mode, type) {
  const inp  = document.getElementById(macroEditorFieldId(mode, type));
  const prev = document.getElementById(macroEditorFieldId(mode, type) + '_prev');
  if (!inp || !prev || !window.LogMacros) return;
  const vars = LogMacros.computeMacroVars(type, mode.toUpperCase(), macroEditorSampleCtx(mode));
  prev.textContent = LogMacros.renderTemplate(_mxUnescapeCtrl(inp.value), vars);
}

// Amber Default button = this field's current text isn't the stock default,
// full stop -- not "unsaved". A macro customized weeks ago and saved stays
// amber every time the editor is reopened, which is the point: at a glance,
// which of the 12 memories are not what the firmware ships with.
function _macroEditorUpdateDirty(mode, type) {
  const inp = document.getElementById(macroEditorFieldId(mode, type));
  const btn = document.querySelector('.mx-default-btn[data-mode="' + mode + '"][data-type="' + type + '"]');
  if (!inp || !btn || !window.LogMacros) return;
  const defaults = LogMacros.defaults();
  const differs = _mxUnescapeCtrl(inp.value) !== (((defaults[mode] || {})[type]) || '');
  btn.classList.toggle('mx-differs', differs);
  _macroEditorUpdateTabDot(mode);
}

function _macroEditorUpdateTabDot(mode) {
  const tab = document.getElementById(macroEditorTabId(mode));
  if (!tab) return;
  const anyDiffers = MACRO_EDITOR_TYPES.some(t => {
    const btn = document.querySelector('.mx-default-btn[data-mode="' + mode + '"][data-type="' + t.key + '"]');
    return btn && btn.classList.contains('mx-differs');
  });
  const dot = tab.querySelector('.mx-tab-dot');
  if (dot) dot.hidden = !anyDiffers;
}

// ── Macro editor: TX serial offset ───────────────────────────────────────────
// The offset is mode-independent, so it sits above the CW/RTTY tabs and outside
// the per-tab dirty machinery. It also lives somewhere else entirely: the macro
// templates are a station-wide blob on the ESP32, while the offset belongs to
// one log record in IndexedDB. Only the Save button ties them together.

function _mxSerialRead() {
  const chk = document.getElementById('mxSerialEnable');
  const inp = document.getElementById('mxSerialBase');
  return {
    enabled: !!(chk && chk.checked),
    raw:     inp ? inp.value.trim() : '',
    base:    inp ? Number(inp.value) : NaN,
  };
}

// Single source of truth for "may this be saved". Returns the reason on failure
// so the note line and the Save handler cannot drift apart.
function _mxSerialValidate() {
  const log = LogManager.getActiveLog();
  const st  = _mxSerialRead();
  if (!log)        return { ok: false, noLog: true, msg: 'No log open' };
  if (!st.enabled) return { ok: true, enabled: false, log: log };
  if (!st.raw || !Number.isInteger(st.base) || st.base < 1) {
    return { ok: false, msg: 'Enter a whole QSO number (1 or higher)' };
  }
  const next = log.nextQsoNumber || 1;
  if (st.base > next) {
    return { ok: false, msg: '\u25b2 the log only has ' + (next - 1) + ' QSO so far' };
  }
  return { ok: true, enabled: true, base: st.base, log: log };
}

function _mxSerialRefresh() {
  const note = document.getElementById('mxSerialNote');
  const chk  = document.getElementById('mxSerialEnable');
  const inp  = document.getElementById('mxSerialBase');
  const dot  = document.getElementById('mxSerialDot');
  if (!note || !chk || !inp) return;

  const log = LogManager.getActiveLog();
  const v   = _mxSerialValidate();

  chk.disabled = !log;
  inp.disabled = !log || !chk.checked;

  if (!log) {
    note.textContent = 'No log open';
  } else if (!chk.checked) {
    note.textContent = 'Log sends its own numbers (now ' + (log.nextQsoNumber || 1) + ')';
  } else if (!v.ok) {
    note.textContent = v.msg;
  } else {
    note.textContent = 'log #' + (log.nextQsoNumber || 1) + ' \u2192 sends ' +
                       String(txSerial({ txSerialEnabled: true, txSerialBase: v.base },
                                       log.nextQsoNumber || 1)).padStart(3, '0');
  }
  note.classList.toggle('mx-serial-bad', !!log && chk.checked && !v.ok);
  inp.classList.toggle('mx-serial-bad',  !!log && chk.checked && !v.ok);

  // Dirty against the log's *saved* state, not against a default -- a log's own
  // QSO number has no default to compare with.
  if (dot) {
    const st      = _mxSerialRead();
    const savedOn = !!(log && log.txSerialEnabled);
    const savedNr = log && log.txSerialBase != null ? Number(log.txSerialBase) : null;
    const differs = !!log && (st.enabled !== savedOn ||
                              (st.enabled && st.base !== savedNr));
    dot.hidden = !differs;
  }
}

// Prefill with the log's current nextQsoNumber when nothing is stored yet: for a
// log of 720 QSO that is exactly 721, the number the operator would otherwise
// have to work out by hand.
function _mxSerialPopulate() {
  const chk = document.getElementById('mxSerialEnable');
  const inp = document.getElementById('mxSerialBase');
  if (!chk || !inp) return;
  const log = LogManager.getActiveLog();
  chk.checked = !!(log && log.txSerialEnabled);
  inp.value   = log ? String(log.txSerialBase || log.nextQsoNumber || 1) : '';
  _mxSerialRefresh();
}

function _macroEditorPopulate() {
  if (!window.LogMacros) return;
  const store = LogMacros.getStore();
  MACRO_EDITOR_MODES.forEach(mode => {
    MACRO_EDITOR_TYPES.forEach(t => {
      const inp = document.getElementById(macroEditorFieldId(mode, t.key));
      if (!inp) return;
      inp.value = _mxEscapeCtrl((store[mode] || {})[t.key] || '');
      _macroEditorOnFieldChange(mode, t.key);
    });
  });
  _mxSerialPopulate();
  const status = document.getElementById('mxStatus');
  if (status) status.textContent = '';
}

// Same DATA→RTTY resolution buildMacro() itself applies (log.js, LogMacros
// IIFE) -- the editor opens on whichever tab actually fires right now.
function _macroEditorStartMode() {
  if (!window.LogMacros) return 'cw';
  let mg = LogMacros.modeGroup(app.mode);
  if (mg === 'DATA' && app.aud1Role === 'rtty') mg = 'RTTY';
  if (mg === 'DATA' && app.aud1Role === 'jtty') return 'jtty';
  return mg === 'RTTY' ? 'rtty' : 'cw';
}

function openMacroEditor() {
  let modal = document.getElementById('macroEditorModal');
  if (!modal) modal = buildMacroEditorModal();
  _macroEditorPopulate();  // always reload from the live store — discards any unsaved edit from a prior open
  _macroEditorShowTab(_macroEditorStartMode());
  modal.classList.remove('lm-hidden');
}

function closeMacroEditor() {
  const modal = document.getElementById('macroEditorModal');
  if (modal) modal.classList.add('lm-hidden');
}

function onMacroEditorSave() {
  if (!window.LogMacros) return;
  const status = document.getElementById('mxStatus');

  // Validate the offset before anything is written. A rejected offset saves
  // nothing at all -- not the macros either -- so the dialog never half-applies.
  const serial = _mxSerialValidate();
  if (!serial.ok && !serial.noLog) {
    if (status) status.textContent = serial.msg;
    _mxSerialRefresh();
    return;
  }

  const newStore = { cw: {}, rtty: {}, jtty: {} };
  MACRO_EDITOR_MODES.forEach(mode => {
    MACRO_EDITOR_TYPES.forEach(t => {
      const inp = document.getElementById(macroEditorFieldId(mode, t.key));
      newStore[mode][t.key] = inp ? _mxUnescapeCtrl(inp.value) : '';
    });
  });
  if (status) status.textContent = 'Saving…';
  // The POST to the ESP32 is the half that can fail on the network, so it goes
  // first: if it does, the offset stays unwritten and the dialog is still whole.
  LogMacros.save(newStore).then(ok => {
    if (!ok) {
      if (status) status.textContent = 'Save failed — try again';
      return;
    }
    const log = serial.log;
    if (log) {
      log.txSerialEnabled = !!serial.enabled;
      if (serial.enabled) log.txSerialBase = serial.base;
      LogDB.updateLog(log).catch(() => {});
    }
    refreshExchLabel();
    updateMacroPreview();
    if (status) status.textContent = 'Saved';
    setTimeout(closeMacroEditor, 600);
  });
}

const btnMacros = document.getElementById('btnMacros');
if (btnMacros) btnMacros.addEventListener('click', openMacroEditor);

// ── Load journal from IndexedDB ───────────────────────────────────────────────

function loadJournalFromDb(logId) {
  const body = document.getElementById('logJournalBody');
  body.innerHTML = '';
  const spacer = document.createElement('div');
  spacer.className = 'log-journal-spacer';
  body.appendChild(spacer);

  LogDB.getQsosForLog(logId).then(qsos => {
    qsos.sort((a, b) => {
      const ta = (a.timestampUtc || a.qsoDateUtc + 'T' + (a.timeOnUtc||'') + 'Z') || '';
      const tb = (b.timestampUtc || b.qsoDateUtc + 'T' + (b.timeOnUtc||'') + 'Z') || '';
      return ta < tb ? -1 : ta > tb ? 1 : 0;
    });
    if (!qsos.length) {
      body.innerHTML = '<div class="log-empty" id="logEmptyHint">No QSO logged yet.</div>';
      return;
    }
    qsos.forEach((q, i) => appendJournalRow(q, i + 1));
  }).catch(() => {});
}

// What a QSO's DXCC column and CSV show: the stored block, unless its call
// now resolves to another country (dxcc.js forQso() says why).
function shownDxcc(qso, log) {
  if (!window.DXCC || !DXCC.forQso) return qso.dxcc || null;
  const l = log || LogManager.getActiveLog();
  return DXCC.forQso(qso, l && l.myLocator);
}

// ── Storage persistence warning ───────────────────────────────────────────────

async function checkStoragePersistence() {
  if (!navigator.storage || !navigator.storage.persisted) return;
  let persisted = await navigator.storage.persisted().catch(() => false);
  if (!persisted && navigator.storage.persist) {
    persisted = await navigator.storage.persist().catch(() => false);
  }
  if (persisted) return;

  const warn = document.getElementById('storageWarn');
  if (!warn) return;
  warn.classList.remove('ds-hidden');

  document.getElementById('storageWarnClose').addEventListener('click',
    () => warn.classList.add('ds-hidden'), { once: true });

  const popup    = document.getElementById('storageFixPopup');
  const originEl = document.getElementById('fixPopupOrigin');
  if (originEl) originEl.textContent = window.location.origin;

  function openFixPopup()  { popup.classList.remove('ds-hidden'); }
  function closeFixPopup() { popup.classList.add('ds-hidden'); }

  document.getElementById('storageWarnFix').addEventListener('click', openFixPopup);
  document.getElementById('storageFixClose').addEventListener('click', closeFixPopup);
  document.getElementById('storageFixOk').addEventListener('click', closeFixPopup);
  popup.addEventListener('click', e => { if (e.target === popup) closeFixPopup(); });
}

// ── Initialisation ────────────────────────────────────────────────────────────

function init() {
  setRunMode('RUN');
  resetRstFields();
  startClock();
  pollState();
  pollAud1Role();
  checkStoragePersistence();
  loadLogDeepCw();

  // Device locator fallback for azimuth display (when log has no myLocator set)
  fetch('/dxcinfo').then(r => r.json()).then(d => {
    if (d.locator) window._deviceLocator = d.locator;
    if (d.voacap) loadLogVoacap();
    if (d.ionomap) loadLogIonoMap(d);
  }).catch(() => {});

  // Load global LOG settings from ESP32 /log-config (shared across browsers)
  fetch('/log-config').then(r => r.json()).then(cfg => {
    if (cfg.trx1Label) app.trxLabels[0] = cfg.trx1Label;
    if (cfg.trx2Label) app.trxLabels[1] = cfg.trx2Label;
    if (cfg.trx3Label) app.trxLabels[2] = cfg.trx3Label;
    // A TRX is "remote" (controlled via the ESP, not the local CAT link) when it has
    // Unified radio config explicitly carries active state. Fall back to the
    // legacy peer/address inference for backups from older firmware.
    app.trxOi3[1] = typeof cfg.trx2enabled === "boolean"
      ? cfg.trx2enabled
      : (cfg.trx2netid || 0) !== 0 || (cfg.trx2conntype || 0) === 1;
    app.trxOi3[2] = typeof cfg.trx3enabled === "boolean"
      ? cfg.trx3enabled
      : (cfg.trx3netid || 0) !== 0 || (cfg.trx3conntype || 0) === 1;
    app.blockedDxccList = (cfg.blockedDxcc || '').split('\n')
      .map(s => s.trim().toLowerCase()).filter(Boolean);
    trxButtons.forEach((b, i) => { b.textContent = app.trxLabels[i]; });
    // Hide TRX2/TRX3 buttons when OI3 not configured
    trxButtons[1].style.display = app.trxOi3[1] ? '' : 'none';
    trxButtons[2].style.display = app.trxOi3[2] ? '' : 'none';
    // If active TRX is now hidden, fall back to TRX1
    if ((app.activeTrx === 2 && !app.trxOi3[1]) || (app.activeTrx === 3 && !app.trxOi3[2])) {
      app.activeTrx = 1;
      trxButtons.forEach((b, i) => b.classList.toggle('btn-trx-active', i === 0));
    }
    updateTrxHeader();
    renderConnStatus();
  }).catch(() => {});

  // Manual freq/mode inputs (active when TRX disconnected)
  sbManualFreq.addEventListener('input', () => {
    const hz = Math.round(parseFloat(sbManualFreq.value.replace(',', '.')) * 1000);
    if (hz > 0) {
      app.frequency = hz;
      if (inpCall.value.trim()) updateDxccFromCall();
      followRadioInSearch();
    }
  });
  sbManualFreq.addEventListener('blur', () => {
    const hz = Math.round(parseFloat(sbManualFreq.value.replace(',', '.')) * 1000);
    if (hz > 0) sbManualFreq.value = (hz / 1000).toString();
    else sbManualFreq.value = '';
  });
  sbManualMode.addEventListener('change', () => {
    app.mode = sbManualMode.value;
    const d = rstDefault(app.mode);
    if (d && !app.rstSentDirty) inpRst.value     = d;
    if (d && !app.rstRcvdDirty) inpRstRcvd.value = d;
    followRadioInSearch();
  });

  // Start WebSocket for macros
  if (window.LogMacros) LogMacros.init();

  _alignMacroPreview();

  // Restore last active log, then focus Call
  LogManager.restoreActiveLog().then(() => {
    inpCall.focus();
    updateMacroPreview();
  }).catch(() => {
    inpCall.focus();
  });
}

init();

// Grilled 2026-08-30: which field a word landing from elsewhere goes into
// when nothing in THIS document is presently focused (this tab need not be
// the one on screen -- document.activeElement still reports the last field
// focused here regardless). Same rule the rest of the app already uses for
// Enter/macro-preview (formStateOf()): follow the workflow, don't guess.
function focusedLogField() {
  if (document.activeElement === inpCall) return inpCall;
  if (document.activeElement === inpExch) return inpExch;
  return formStateOf() === 'CALL_ENTERED' ? inpExch : inpCall;
}

// A word handed over from the RTTY palette/page or a DXC spot, bound for Call,
// that resolves to a blocked DXCC entity. Refused whole: Call keeps what it had,
// no TRX or RUN/S&P switch, nothing keyed -- a click is not a transmit action the
// way Enter is. The caret goes back where the operator was.
//
// Only callsign-shaped words (a letter AND a digit) are checked: DXCC.lookupDxcc()
// resolves plain RTTY words too -- RST, RYRY, UFB -> European Russia, TNX -> Congo
// -- and a click on those must not read "BLOCKED". No real callsign lacks a digit.
// Grilled 2026-09-25; Enter's own check (handleCallEnter) deliberately unchanged.
function refuseBlockedWord(word, field) {
  const w = String(word || '').trim();
  if (!/[A-Za-z]/.test(w) || !/[0-9]/.test(w)) return false;
  const blockedCountry = blockedCountryForCall(w);
  if (!blockedCountry) return false;
  field.focus();
  showHint('⛔ BLOCKED: ' + blockedCountry, 5000);
  return true;
}

// ── A word arriving from elsewhere ───────────────────────────────────────────
//
// Two callers, one behaviour. dxc.html posts a spot over the BroadcastChannel
// below; the in-page RTTY palette calls this directly through window.LogRadio,
// because BroadcastChannel deliberately does NOT deliver to the posting
// context and the palette lives in this very document.
//
// `field` is the target captured BEFORE focus could move -- the palette takes
// it on pointerdown, since its own click blurs Call/Exch. The channel path has
// no such problem (the click happened in another window entirely, so
// document.activeElement here is untouched) and passes nothing, letting
// focusedLogField() answer now.
function insertWordIntoLog(word, trx, field) {
  // Captured BEFORE selectTrx(): clicking a TRX button moves the focus as
  // one of its own side effects (trxButtons' own click handler -- to Call
  // until 2026-11-15, to restoreCaret()'s answer since), which would
  // otherwise beat focusedLogField() to the punch and land the word wherever
  // that handler put the caret rather than where the operator actually was
  // -- found by an on-air-style test catching the exact race, not by
  // inspection.
  const target = field || focusedLogField();
  // Blocked DXCC is refused on the way IN, not only at Enter: before selectTrx(),
  // so a refused word switches nothing. Exch is left alone -- the check is about
  // the station about to be worked, and that is Call.
  if (target === inpCall && refuseBlockedWord(word, target)) return;
  selectTrx(trx);
  if (word) {
    // A DXC spot is always a whole callsign, always Call (workDxcSpot() says
    // so explicitly). A word clicked in an RTTY RX log isn't necessarily a
    // callsign at all -- it's whatever token was clicked, which could just as
    // well be a piece of the exchange -- so it goes wherever the operator was
    // actually working right now.
    target.value = word;
    target.dispatchEvent(new Event('input'));
    target.focus();
    // The caret belongs at the end of what just landed: the operator's next
    // keystroke is either Enter or a correction typed onto the end of it.
    try { target.setSelectionRange(target.value.length, target.value.length); } catch (_) {}
  }
  armCallSearch();
}

// DXC hands over a spot to work -- switching to S&P is the point, and the
// callsign goes to Call no matter which field the operator was last in.
function workDxcSpot(call, trx) {
  // Before setRunMode(): a spot we may not work must not flip RUN to S&P either.
  if (refuseBlockedWord(call, inpCall)) return;
  setRunMode('SP');
  insertWordIntoLog(call, trx, inpCall);
}

// ── DXC tune broadcast ────────────────────────────────────────────────────────
try {
  const dxcActionCh = new BroadcastChannel('wifilt-dxc-action');
  dxcActionCh.addEventListener('message', e => {
    const msg = e.data;
    if (!msg || msg.type !== 'dxc-tune') return;
    // A click in an RTTY RX log (msg.source === 'rtty') is just "insert this
    // word", not "start a new QSO in a particular mode" -- whatever RUN/S&P
    // the operator was already in stays as it is, and the token goes wherever
    // the operator is actually working right now.
    if (msg.source === 'rtty' || msg.source === 'jtty') insertWordIntoLog(msg.callsign, msg.trx, focusedLogField());
    else workDxcSpot(msg.callsign, msg.trx);
  });
} catch (_) {}

// ── Macro preview ────────────────────────────────────────────────────────────

function updateMacroPreview() {
  if (!macroPreview || !window.LogMacros) return;
  const focused  = document.activeElement;
  const state    = formStateOf();
  const isRun    = app.runMode === 'RUN';
  const myCall   = (LogManager.getActiveLog() || {}).stationCall || '';
  let text = '';

  if (focused === inpCall) {
    if (state === 'IDLE' && isRun) {
      text = LogMacros.buildMacro('CQ', macroCtx()) || '';
    } else if (state === 'CALL_ENTERED') {
      text = isRun ? (LogMacros.buildMacro('TXEXCH', macroCtx()) || '') : myCall;
    }
  } else if (focused === inpExch) {
    const call = inpCall.value.trim();
    const exch = inpExch.value.trim();
    if (call && !exch) {
      text = isRun ? (LogMacros.buildMacro('TXEXCH', macroCtx()) || '') : myCall;
    } else if (call && exch && !isRun) {
      text = LogMacros.buildMacro('TXEXCHSP', macroCtx()) || '';
    }
  }

  macroPreview.textContent = text;
}

// ── EXCH label: the standing "offset is on" signal ───────────────────────────
// With the offset on, the whole log carries one run of numbers while a different
// one goes on the air. The widened label is the only permanent sign of that, so
// it must never be left stale -- it is refreshed on log change, after every
// logged QSO, and right after the macro editor saves.
//
// Digits, never the CW abbreviation: "TT1|EXCH" is unreadable at a glance, and
// what actually goes to the key is already visible in #macroPreview.
function refreshExchLabel() {
  const el = document.getElementById('lblExch');
  if (!el) return;
  const log = LogManager.getActiveLog();
  if (!log || !log.txSerialEnabled) {
    el.textContent = 'EXCH';
    el.classList.remove('log-field-lbl-serial');
    return;
  }
  const n = txSerial(log, log.nextQsoNumber || 1);
  el.textContent = String(n).padStart(3, '0') + '|EXCH';
  el.classList.add('log-field-lbl-serial');
}

function _alignMacroPreview() {
  if (!macroPreview) return;
  requestAnimationFrame(() => {
    const cl = inpCall.getBoundingClientRect().left;
    const pl = macroPreview.getBoundingClientRect().left;
    if (cl > pl) macroPreview.style.paddingLeft = (cl - pl) + 'px';
  });
}

[inpCall, inpExch].forEach(inp => {
  inp.addEventListener('focus', updateMacroPreview);
  inp.addEventListener('input', updateMacroPreview);
  inp.addEventListener('blur',  updateMacroPreview);
});

// ── DXC Band Display ──────────────────────────────────────────────────────────

const dxcBandBox = document.getElementById('dxcBandBox');
const dxcBandSvg = document.getElementById('dxcBandSvg');

const _DXC_NS       = 'http://www.w3.org/2000/svg';
const _DXC_SCALE_Y  = 68;
const _DXC_LABEL_Y  = 79;
const _DXC_CALL_Y   = 56;
const _DXC_FS       = 11;
const _DXC_CHAR_W   = 6.5;
const _DXC_BG       = '#2d2d2d';
const _DXC_FG       = '#cccccc';
const _DXC_TICK_COL = '#666666';
const _DXC_LINE_COL = '#ff4444';

let _dxcSpots     = [];
let _dxcBandStart = -1;
let _dxcBandWidth = 100;
let _dxcActive    = false;
let _svgScale     = null;
let _svgSpots     = null;
let _svgLine      = null;

function _dxcW() {
  return dxcBandSvg.clientWidth || 800;
}

function _dxcX(freqKhz) {
  return ((freqKhz - _dxcBandStart) / _dxcBandWidth) * _dxcW();
}

function _dxcScaleLabel(khz) {
  const s = String(khz);
  return s.length > 3 ? s.slice(0, -3) + ' ' + s.slice(-3) : s;
}

function _dxcEl(tag, attrs) {
  const el = document.createElementNS(_DXC_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function _dxcClear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

function _initDxcSvg() {
  _dxcClear(dxcBandSvg);
  _svgScale = _dxcEl('g', {});
  _svgSpots = _dxcEl('g', {});
  _svgLine  = _dxcEl('line', {
    y1: '0', y2: String(_DXC_SCALE_Y),
    stroke: _DXC_LINE_COL, 'stroke-width': '1.5'
  });
  dxcBandSvg.appendChild(_svgScale);
  dxcBandSvg.appendChild(_svgSpots);
  dxcBandSvg.appendChild(_svgLine);
  _renderDxcScale();
}

function _renderDxcScale() {
  if (!_svgScale) return;
  _dxcClear(_svgScale);
  const W = _dxcW();

  _svgScale.appendChild(_dxcEl('line', {
    x1: '0', x2: String(W),
    y1: String(_DXC_SCALE_Y), y2: String(_DXC_SCALE_Y),
    stroke: _DXC_TICK_COL, 'stroke-width': '1'
  }));

  const labelStep = _dxcBandWidth === 50 ? 10 : _dxcBandWidth === 200 ? 50 : 25;

  for (let i = 0; i <= _dxcBandWidth; i++) {
    const x  = (i / _dxcBandWidth) * W;
    const y1 = i % 10 === 0 ? _DXC_SCALE_Y - 10
             : i % 5  === 0 ? _DXC_SCALE_Y - 7
             :                 _DXC_SCALE_Y - 4;
    _svgScale.appendChild(_dxcEl('line', {
      x1: String(x), x2: String(x),
      y1: String(y1), y2: String(_DXC_SCALE_Y),
      stroke: _DXC_TICK_COL, 'stroke-width': '1'
    }));

    if (i % labelStep === 0) {
      const lbl = _dxcEl('text', {
        x: String(x), y: String(_DXC_LABEL_Y),
        'text-anchor': 'middle',
        fill: _DXC_FG,
        'font-size': '9',
        'font-family': 'monospace'
      });
      lbl.textContent = _dxcScaleLabel(_dxcBandStart + i);
      _svgScale.appendChild(lbl);
    }
  }
}

function _renderDxcLine(freqHz) {
  if (!_svgLine || _dxcBandStart < 0) return;
  const x = _dxcX(freqHz / 1000);
  _svgLine.setAttribute('x1', String(x));
  _svgLine.setAttribute('x2', String(x));
}

// The same trap as the DXC table (dxc.html, releaseTablePress): every spot
// update clears and redraws these, and a redraw between press and release takes
// the clicked marker away, so the click tunes nothing. Held while a button is
// down on a marker -- the only thing on the map a click acts on -- and run after
// the click.
let _dxcPress = false, _dxcRedrawHeld = false, _dxcPressTimer = 0;

function _releaseDxcPress() {
  if (!_dxcPress) return;
  _dxcPress = false;
  clearTimeout(_dxcPressTimer);
  if (_dxcRedrawHeld) { _dxcRedrawHeld = false; _renderDxcSpots(); }
}

dxcBandBox.addEventListener('pointerdown', e => {
  if (!e.target.closest('g[data-call]')) return;
  _dxcPress = true;
  clearTimeout(_dxcPressTimer);
  _dxcPressTimer = setTimeout(_releaseDxcPress, 1500);
});
// After the click, which is dispatched after pointerup -- not in it.
window.addEventListener('pointerup',     () => setTimeout(_releaseDxcPress, 0), true);
window.addEventListener('pointercancel', () => setTimeout(_releaseDxcPress, 0), true);

function _renderDxcSpots() {
  if (!_svgSpots || _dxcBandStart < 0) return;
  if (_dxcPress) { _dxcRedrawHeld = true; return; }
  _dxcClear(_svgSpots);

  const visible = _dxcSpots.filter(s => {
    const f = parseFloat(s.freq);
    return f >= _dxcBandStart && f < _dxcBandStart + _dxcBandWidth;
  });
  visible.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

  const PAD = 2;
  for (const spot of visible) {
    const f    = parseFloat(spot.freq);
    const x    = _dxcX(f);
    const call = String(spot.dx || '');
    const tw   = call.length * _DXC_CHAR_W;

    const outer = _dxcEl('g', { 'data-freq': String(f), 'data-call': call });
    outer.style.cursor = 'pointer';

    const grp = _dxcEl('g', { transform: `rotate(-90,${x},${_DXC_CALL_Y})` });

    grp.appendChild(_dxcEl('rect', {
      x:      String(x - PAD),
      y:      String(_DXC_CALL_Y - _DXC_FS - PAD),
      width:  String(tw + PAD * 2),
      height: String(_DXC_FS + PAD * 2),
      fill:   _DXC_BG
    }));

    const txt = _dxcEl('text', {
      x:             String(x),
      y:             String(_DXC_CALL_Y),
      'text-anchor': 'start',
      fill:          _DXC_FG,
      'font-size':   String(_DXC_FS),
      'font-family': 'monospace'
    });
    txt.textContent = call;
    grp.appendChild(txt);
    outer.appendChild(grp);

    outer.addEventListener('click', () => {
      // Send frequency to the currently selected TRX. Refused when that slot has
      // no route (unconfigured OI3) -- and then the spot is not handed over
      // either, because the operator would be typing a call against a radio that
      // never moved.
      if (!tuneActiveTrx(Math.round(f * 1000), 'dxc-band')) return;

      setRunMode('SP');
      if (call) {
        inpCall.value = call;
        inpCall.dispatchEvent(new Event('input'));
      }
      inpCall.focus();
    });
    _svgSpots.appendChild(outer);
  }
}

function _updateDxcBand(freqHz, dxcConnected) {
  if (!dxcConnected || !freqHz) {
    if (_dxcActive) {
      dxcBandBox.classList.remove('dxc-active');
      _dxcActive = false;
    }
    return;
  }

  const bandStart = Math.floor(freqHz / (_dxcBandWidth * 1000)) * _dxcBandWidth;

  if (!_dxcActive) {
    _dxcActive    = true;
    _dxcBandStart = bandStart;
    dxcBandBox.classList.add('dxc-active');
    _initDxcSvg();
    _renderDxcSpots();
  } else if (bandStart !== _dxcBandStart) {
    _dxcBandStart = bandStart;
    _renderDxcScale();
    _renderDxcSpots();
  }
  _renderDxcLine(freqHz);
}

// ── Who may feed the band map ────────────────────────────────────────────────
//
// A spot payload carries only the rows its sender's filters are letting
// through, and since 2026-09-07 there can be two senders with DIFFERENT
// filters: the DXC pane embedded in this very page (`src: 'embed'`) and an
// external DXC window (`src: 'window'`), both re-publishing every 5 s. Left
// alone they would fight, and the band map would flip between two spot sets
// twice a decasecond.
//
// The pane wins whenever it is mounted: its table is the one sitting next to
// the band map, so those are the spots the operator is actually looking at, and
// a mark in the band map that is absent from the list beside it is a lie. With
// the split closed nothing changes -- there is only ever the window.
//
// `src` is absent on payloads from an older dxc.html, which is treated as
// 'window' by not being 'embed'.
function _dxcSpotsWelcome(msg) {
  if (!window.LogDxcSplit || !LogDxcSplit.isOpen()) return true;
  return msg.src === 'embed';
}

try {
  // Initial load from localStorage — covers the case where dxc.html has spots
  // cached but hasn't broadcast yet (no new spots since log.js opened).
  //
  // Only the external window seeds this key; the embedded pane deliberately
  // does not write it, so it cannot clobber the window's cache. The gate below
  // cannot refuse this one in practice -- log-dxc-split.js loads after this
  // file, so LogDxcSplit does not exist yet -- which is deliberate rather than
  // overlooked: the worst case is the window's last spots showing for the few
  // hundred ms until the pane's first render publishes its own.
  const cached = localStorage.getItem('wifilt-dxc-spots');
  if (cached) {
    const msg = JSON.parse(cached);
    if (msg && Array.isArray(msg.spots) && _dxcSpotsWelcome(msg)) _dxcSpots = msg.spots;
  }
} catch (_) {}

try {
  const dxcSpotsChannel = new BroadcastChannel('wifilt-dxc-spots');
  dxcSpotsChannel.addEventListener('message', e => {
    const msg = e.data;
    if (!msg || !Array.isArray(msg.spots)) return;
    if (!_dxcSpotsWelcome(msg)) return;
    _dxcSpots = msg.spots;
    if (_dxcActive) _renderDxcSpots();
  });
} catch (_) {}

window.addEventListener('resize', () => {
  if (_dxcActive) _renderDxcScale();
  _alignMacroPreview();
});

const dxcBandToggle  = document.getElementById('dxcBandToggle');
const dxcBwBtn       = document.getElementById('dxcBwBtn');
const dxcBwPalette   = document.getElementById('dxcBwPalette');

dxcBandToggle.addEventListener('click', () => {
  const collapsed = dxcBandBox.classList.toggle('dxc-collapsed');
  dxcBandToggle.textContent = collapsed ? '▲' : '▼';
});

dxcBwBtn.addEventListener('click', e => {
  e.stopPropagation();
  dxcBwPalette.classList.toggle('dxc-bw-open');
});

dxcBwPalette.addEventListener('click', e => {
  const btn = e.target.closest('.dxc-bw-opt');
  if (!btn) return;
  const bw = parseInt(btn.dataset.bw, 10);
  if (!bw || bw === _dxcBandWidth) { dxcBwPalette.classList.remove('dxc-bw-open'); return; }

  _dxcBandWidth = bw;
  dxcBwPalette.querySelectorAll('.dxc-bw-opt').forEach(b => {
    b.classList.toggle('dxc-bw-active', parseInt(b.dataset.bw, 10) === bw);
  });
  dxcBwPalette.classList.remove('dxc-bw-open');

  if (_dxcActive && app.frequency) {
    _dxcBandStart = Math.floor(app.frequency / (_dxcBandWidth * 1000)) * _dxcBandWidth;
    _renderDxcScale();
    _renderDxcSpots();
    _renderDxcLine(app.frequency);
  }
});

document.addEventListener('click', () => dxcBwPalette.classList.remove('dxc-bw-open'));

/* ════════════════════════════════════════════════════════════════════════
   Touch / on-screen keyboard adaptations
   ════════════════════════════════════════════════════════════════════════ */

/* Bind the app height to the visual viewport so the on-screen keyboard never
   hides the input row, and flag a compact layout while the keyboard is up.
   No UA sniffing — purely capability/viewport driven. */
(function setupViewportKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;                      // desktop / unsupported → CSS dvh fallback
  const root = document.documentElement;
  const body = document.body;
  const KBD_RATIO = 0.75;               // viewport shrunk past this ⇒ keyboard open
  // A browser keeps innerHeight while its keyboard is up; the Android app's
  // WebView shrinks as a whole, innerHeight with it. There the keyboard shows
  // only against the tallest the page has been at this width.
  const tallest = {};

  function fullHeight() {
    if (!coarsePointer()) return window.innerHeight;
    const w = window.innerWidth;
    tallest[w] = Math.max(tallest[w] || 0, window.innerHeight);
    return tallest[w];
  }

  function apply() {
    // Size the (position:fixed) body to the visible viewport and glue it to
    // the visible area. On iOS Safari, focusing a field pans the layout
    // viewport (offsetTop > 0); following it stops the page jumping to the top.
    root.style.setProperty('--app-h', vv.height + 'px');
    body.style.top  = vv.offsetTop  + 'px';
    body.style.left = vv.offsetLeft + 'px';
    body.classList.toggle('kbd-open', vv.height < fullHeight() * KBD_RATIO);
  }

  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
})();

/* ── Palettes on a touch screen ────────────────────────────────────────────
   They hang above the status bar instead of the window's bottom edge: on a
   phone everything below it is the entry row, and a palette over it catches
   the taps meant for Call -- the RTTY one retuned the radio. */
function coarsePointer() {
  return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

function phoneWide() {
  return !!(window.matchMedia && window.matchMedia('(max-width: 671px)').matches);
}

function paletteFloor() {
  if (!coarsePointer()) return window.innerHeight;
  // On a phone the entry row is at the top, and the palettes end above the buttons.
  const bar = document.querySelector(phoneWide() ? '.log-btn-bar' : '.log-statusbar');
  const top = bar ? bar.getBoundingClientRect().top : 0;
  return top > 0 ? Math.floor(top) : window.innerHeight;
}
window.paletteFloor = paletteFloor;

// The palette last opened or touched lies on top of the others.
const PALETTES = '.rtty-panel, .pa-panel, .st-panel, .call-palette';
function raisePalette(el) {
  document.querySelectorAll(PALETTES).forEach(p => { p.style.zIndex = p === el ? '95' : ''; });
}
window.raisePalette = raisePalette;
document.addEventListener('pointerdown', e => {
  const p = e.target.closest && e.target.closest(PALETTES);
  if (p) raisePalette(p);
}, true);

(function followPaletteFloor() {
  const bar = document.querySelector('.log-statusbar');
  if (!bar || !window.ResizeObserver) return;
  let last = 0;
  const follow = () => {
    if (!coarsePointer()) return;
    const y = paletteFloor();
    if (y === last) return;
    last = y;
    document.documentElement.style.setProperty('--palette-floor', y + 'px');
    window.dispatchEvent(new Event('resize'));   // every palette re-places itself on it
  };
  const ro = new ResizeObserver(follow);
  ['.log-journal', '.log-statusbar', '.log-input-row', '.log-btn-bar'].forEach(q => {
    const el = document.querySelector(q);
    if (el) ro.observe(el);
  });
  follow();
})();

/* ── What only a keyboard could do ─────────────────────────────────────────
   Esc, Alt+K, Alt+S, Alt+W, Alt+Enter and Alt± have no key on a phone. STOP
   stands in the button bar while a transmission runs; the rest is behind "⋯".
   Both are in log.html and shown by CSS only where the pointer is coarse. */
(function mountTouchButtons() {
  const stop = document.getElementById('btnStopTx');
  const more = document.getElementById('btnMore');
  const box  = document.getElementById('moreModal');
  if (!stop || !more || !box) return;

  stop.addEventListener('mousedown', e => e.preventDefault());
  stop.addEventListener('click', () => abortTransmission());
  setInterval(() => {
    if (coarsePointer()) stop.hidden = !txLikelyRunning();
  }, 200);

  const close = () => box.classList.add('lm-hidden');
  const act = {
    freetx: () => openFreeTx(),
    stats:  () => { if (window.LogStats) window.LogStats.toggle(); },
    clear:  () => { clearForm(); renderDxccStatus(null); },
    log:    () => logCurrentQsoOnly(),
    bigger: () => stepJournalZoom(JOURNAL_ZOOM_STEP),
    smaller: () => stepJournalZoom(-JOURNAL_ZOOM_STEP),
  };
  const bar = [...box.querySelectorAll('.more-bar')].map(b => [b, document.getElementById(b.dataset.more)]);
  const keep = ['btn-trx-active', 'pa-live', 'gs-error', 'gs-incoming', 'btn-backup-pending'];
  // The bar's own buttons are hidden on a phone: their text and colour move in
  // here, and what needs the operator puts a dot on "⋯".
  function mirror() {
    let news = false;
    for (const [b, src] of bar) {
      if (!src) continue;
      b.hidden = src.hidden;
      b.disabled = src.disabled;
      if (b.dataset.more === 'btnGitSync') b.textContent = src.textContent;
      if (src.type === 'checkbox') {
        b.setAttribute('aria-pressed', String(src.checked));
        b.textContent = 'Check duplicates in all logs: ' + (src.checked ? 'on' : 'off');
      }
      for (const c of keep) b.classList.toggle(c, src.classList.contains(c));
      if (/gs-error|gs-incoming|btn-backup-pending/.test(src.className)) news = true;
    }
    more.classList.toggle('more-news', news);
  }
  const seen = new MutationObserver(mirror);
  for (const [, src] of bar) if (src) seen.observe(src, { attributes: true, childList: true, attributeFilter: ['class', 'hidden', 'disabled'] });
  mirror();
  more.addEventListener('click', () => { mirror(); box.classList.remove('lm-hidden'); });
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-more]');
    if (!b) { if (e.target === box || e.target.closest('.lm-close')) close(); return; }
    // The text size is tried until it fits; everything else is one act.
    if (b.dataset.more !== 'bigger' && b.dataset.more !== 'smaller') close();
    if (act[b.dataset.more]) act[b.dataset.more]();
    else document.getElementById(b.dataset.more).click();
  });
})();

/* Keep the journal header aligned with rows when scrolled horizontally on
   narrow / touch screens (the body is the horizontal scroller). */
(function syncJournalHScroll() {
  const body = document.getElementById('logJournalBody');
  const header = document.getElementById('logJournalHeader');
  if (!body || !header) return;
  body.addEventListener('scroll', () => {
    header.style.transform = 'translateX(' + (-body.scrollLeft) + 'px)';
  });
})();

/* Enter = confirm in the remaining input fields (manual freq, call search,
   QSO edit modal). Call/Exch keep their own workflow; the LOG create modal
   already submits via its <form>. */

// Manual freq: Enter applies (live input handler already pushed it) + closes keyboard.
sbManualFreq.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); sbManualFreq.blur(); }
});

// Call search: Enter jumps to the first match and dismisses the keyboard.
document.getElementById('logCallSearchInp').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const first = document.querySelector('#logJournalBody .qso-row.qso-search-hl');
  if (first) first.scrollIntoView({ block: 'center' });
  e.target.blur();
});

/* TS-480 software panel (local-trx). Everything -- the TS480 button, the
   palette, the LCD, the audio -- is served by local-trx itself; wifilt only
   finds it: the LOCAL-TRX slot's IP from SETUP, loopback meaning the host
   this page came from (setup.html does the same). config.js says whether
   the panel runs there; if local-trx is not running, the script just fails
   to load and nothing appears. Waits for 'load' because lan-gate.js comes
   after this file in log.html. */
window.addEventListener('load', function loadLocalTrxTs480() {
  if (!window.LanGate || !LanGate.read) return;
  const known = LanGate.result && LanGate.result();
  (known ? Promise.resolve(known) : LanGate.read(document)).then(function (r) {
    if (!r || !r.localTrx || !r.slot) return;
    const cfg = (LanGate.config && LanGate.config()) || {};
    let ip = String(cfg['trx' + r.slot + 'lanip'] || (r.slot === 1 ? cfg.lanip : '') || '').trim();
    if (!ip || ip === '0.0.0.0') return;
    if (/^(127\.|localhost$)/i.test(ip)) ip = location.hostname;
    const base = 'http://' + ip + ':8765/ts480/';
    const add = (src, onload) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = onload || null;
      document.head.appendChild(s);
    };
    add(base + 'config.js', function () {
      const c = window.LTX_TS480;
      if (c && c.enabled) add(base + 'qrplog.js?v=' + encodeURIComponent(c.rev || 0));
    });
  }).catch(function () {});
});
