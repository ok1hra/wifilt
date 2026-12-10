'use strict';
/**
 * log-export.js — CSV and ADIF rows for a QSO, shared by two pages
 *
 * The contest log (log.js) exports one log at a time; the GitHub Pages log
 * viewer (log-viewer/, built by tools/build-log-viewer.sh, which inlines this
 * very file) exports whatever its filters left. Both must write the same ADIF
 * for the same QSO -- a JS8 contact is MODE=MFSK SUBMODE=JS8 in either, and a
 * CW-R one is CW -- so the mapping lives here once and nowhere else.
 *
 * Pure functions only: no DOM, no IndexedDB, no download. The callers own the
 * file around these rows (log.js prepends a BOM, the viewer names the file
 * after its filter). tools/log-export-parity.js holds the output byte-for-byte
 * to what log.js wrote before this file existed.
 */
(function (global) {

  // ── Exchange: what a log sends ─────────────────────────────────────────────
  //
  // A log keeps its exchange in one string, log.defaultExchange, so every
  // record ever written still reads the same way:
  //   ''                  NONE
  //   'NR' 'NRUTC' 'NRLOC' a typed exchange
  //   'NRTXT:<text>'      serial number followed by a fixed text (VOLTA: zone)
  //   'CQZ' / 'CQZ:<z>'   CQ zone -- the station's own from cty.dat, or <z>
  //   'LOC4'              the first four characters of My locator (Makrothen)
  //   anything else       STATIC: the text itself
  // Whether the report goes out in front of it is log.exchNoRst (absent: it does).
  const EXCH_PLAIN = ['NR', 'NRUTC', 'NRLOC', 'CQZ', 'LOC4'];

  function parseExchange(de) {
    const s = String(de == null ? '' : de);
    if (s === '') return { type: '', text: '' };
    if (EXCH_PLAIN.includes(s)) return { type: s, text: '' };
    let m = /^NRTXT:(.*)$/.exec(s);
    if (m) return { type: 'NRTXT', text: m[1].trim() };
    m = /^CQZ:(.*)$/.exec(s);
    if (m) return { type: 'CQZ', text: m[1].trim() };
    return { type: 'STATIC', text: s };
  }

  // The inverse. A STATIC or CQZ with no text falls back to what an empty one
  // means (NONE, the automatic zone); a STATIC text never gets a prefix, so a
  // log written before NRTXT/CQZ existed reads back unchanged.
  function encodeExchange(type, text) {
    const t = String(text == null ? '' : text).trim();
    if (type === 'NRTXT') return t ? 'NRTXT:' + t : 'NR';
    if (type === 'CQZ')   return t ? 'CQZ:' + t : 'CQZ';
    if (type === 'STATIC') return t;
    return EXCH_PLAIN.includes(type) ? type : '';
  }

  function exchangeHasSerial(type) {
    return type === 'NR' || type === 'NRUTC' || type === 'NRLOC' || type === 'NRTXT';
  }

  // cty.dat's zone for a call as contests write it: two digits.
  function cqZoneText(z) {
    const n = parseInt(z, 10);
    return n >= 1 && n <= 40 ? String(n).padStart(2, '0') : '';
  }

  // What follows the report, as a list: ['001'], ['001','1430'], ['15'],
  // ['001','DAN HNY']. A fixed text stays one element -- the macro engine
  // joins RTTY's parts with dashes and must not put one inside the text.
  //   o = { serial, utc: 'HHMM', myLocator, myZone }
  function exchangeParts(spec, o) {
    const opt = o || {};
    const nr  = String(opt.serial || 1).padStart(3, '0');
    const loc = String(opt.myLocator || '').trim().toUpperCase();
    switch (spec && spec.type) {
      case 'NR':     return [nr];
      case 'NRUTC':  return [nr, opt.utc || ''];
      case 'NRLOC':  return loc ? [nr, loc] : [nr];
      case 'NRTXT':  return spec.text ? [nr, spec.text] : [nr];
      case 'CQZ': {
        const z = spec.text || cqZoneText(opt.myZone);
        return z ? [z] : [];
      }
      case 'LOC4':   return loc.length >= 4 ? [loc.slice(0, 4)] : [];
      case 'STATIC': return spec.text ? [spec.text] : [];
      default:       return [];
    }
  }

  // ── CSV ────────────────────────────────────────────────────────────────────

  function escCsv(v) {
    const s = String(v == null ? '' : v);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  const CSV_HEADERS = [
    'qsoNumber','dateUtc','timeUtc','call','rstSent','rstReceived',
    'exchangeReceived','frequencyHz','frequencyDisplay','mode','trx',
    'continent','country','dxccPrefix','cqZone','ituZone',
    'utcOffset','qrbKm','azimuthDeg','locatorReceived',
  ];

  function qsoToCsvRow(q) {
    const d = q.dxcc || {};
    return [
      q.qsoNumber, q.qsoDateUtc, q.timeOnUtc,
      q.call, q.rstSent, q.rstReceived, q.exchangeReceived,
      q.frequencyHz, q.frequencyDisplay, q.mode, q.trx,
      d.continent, d.country, d.mainPrefix, d.cqZone, d.ituZone,
      d.utcOffset, d.qrbKm, d.azimuthDeg,
      q.locatorReceived || '',
    ].map(escCsv).join(',');
  }

  function csvFromQsos(qsos) {
    return [CSV_HEADERS.join(','), ...qsos.map(qsoToCsvRow)].join('\r\n');
  }

  // ── ADIF ───────────────────────────────────────────────────────────────────

  function adifField(tag, val) {
    if (val == null || val === '') return '';
    const s = String(val);
    return '<' + tag + ':' + s.length + '>' + s;
  }

  function freqToAdifMhz(hz) {
    return (hz / 1e6).toFixed(6);
  }

  function freqToBand(hz) {
    if (hz >= 1800000   && hz <= 2000000)   return '160m';
    if (hz >= 3500000   && hz <= 4000000)   return '80m';
    if (hz >= 5351500   && hz <= 5366500)   return '60m';
    if (hz >= 7000000   && hz <= 7300000)   return '40m';
    if (hz >= 10100000  && hz <= 10150000)  return '30m';
    if (hz >= 14000000  && hz <= 14350000)  return '20m';
    if (hz >= 18068000  && hz <= 18168000)  return '17m';
    if (hz >= 21000000  && hz <= 21450000)  return '15m';
    if (hz >= 24890000  && hz <= 24990000)  return '12m';
    if (hz >= 28000000  && hz <= 29700000)  return '10m';
    if (hz >= 50000000  && hz <= 54000000)  return '6m';
    if (hz >= 70000000  && hz <= 71000000)  return '4m';
    if (hz >= 144000000 && hz <= 148000000) return '2m';
    if (hz >= 222000000 && hz <= 225000000) return '1.25m';
    if (hz >= 420000000 && hz <= 450000000) return '70cm';
    if (hz >= 902000000 && hz <= 928000000) return '33cm';
    return '';
  }

  function adifModeMap(mode) {
    const m = (mode || '').toUpperCase();
    if (m === 'CW' || m === 'CWR' || m === 'CW-R') return 'CW';
    if (m === 'USB') return 'SSB';
    if (m === 'LSB') return 'SSB';
    if (m === 'FM')  return 'FM';
    if (m === 'AM')  return 'AM';
    if (m === 'RTTY' || m === 'RTTY-R' || m === 'RTTYR') return 'RTTY';
    if (m === 'FSK') return 'RTTY';
    if (m === 'DV')  return 'DIGITALVOICE';
    if (m === 'JS8') return 'MFSK';
    // JTTY the same way FT4 and JS8 go: MFSK with the mode as SUBMODE.
    if (m === 'JTTY') return 'MFSK';
    // OHF (open-hf-2800) the way upstream's own ohf-qso writes it: MODE=DATA
    // with SUBMODE OHF2800 / OHF500, so both logs of one QSO read the same.
    if (m === 'OHF2800' || m === 'OHF500') return 'DATA';
    return mode;
  }

  // ADIF has no MODE=JS8 -- the standard encoding is MODE=MFSK with a
  // SUBMODE naming the actual digital mode (adifModeMap just above already
  // returns 'MFSK' for it). Everything else this logger writes has no
  // meaningful submode, so this returns '' and adifField() drops the tag.
  function adifSubmode(mode) {
    const m = (mode || '').toUpperCase();
    return m === 'JS8' || m === 'JTTY' || m === 'OHF2800' || m === 'OHF500' ? m : '';
  }

  // A received exchange as the separate words it is made of: "599-001-1430",
  // "599 15" and "15" all come apart the same way.
  function splitExch(s) {
    return String(s == null ? '' : s).trim().toUpperCase().split(/[\s-]+/).filter(Boolean);
  }

  function looksLikeRst(t) { return /^[1-5][1-9N]{2}$/.test(t); }

  // The received exchange without a leading report the operator typed or
  // clicked in along with it. Only when something follows it: a lone "599"
  // may as well be serial number 599.
  function rcvdExchTokens(exch) {
    const t = splitExch(exch);
    return t.length > 1 && looksLikeRst(t[0]) ? t.slice(1) : t;
  }

  // The serial number of a QSO, sent or received, for ADIF's numeric STX/SRX.
  // A QSO logged before the sent exchange was recorded (no exchangeSent at
  // all) keeps the number it always exported; one logged since carries
  // serialSent only when its exchange had a number in it.
  function adifStx(q) {
    if (q.serialSent != null) return String(q.serialSent).padStart(3, '0');
    if (q.exchangeSent != null) return '';
    return String(q.qsoNumber).padStart(3, '0');
  }

  function adifSrx(q) {
    const t = rcvdExchTokens(q.exchangeReceived);
    return t.length === 1 && /^\d+$/.test(t[0]) ? t[0] : '';
  }

  function qsoToAdif(q, stationCall, myLocator) {
    const fields = [
      adifField('FREQ',             freqToAdifMhz(q.frequencyHz)),
      adifField('BAND',             freqToBand(q.frequencyHz)),
      adifField('QSO_DATE',         (q.qsoDateUtc || '').replace(/-/g,'')),
      adifField('TIME_ON',          (q.timeOnUtc  || '').replace(':','')),
      adifField('CALL',             q.call),
      adifField('MODE',             adifModeMap(q.mode)),
      adifField('SUBMODE',          adifSubmode(q.mode)),
      adifField('RST_SENT',         q.rstSent),
      adifField('STX',              adifStx(q)),
      adifField('STX_STRING',       q.exchangeSent),
      adifField('RST_RCVD',         q.rstReceived),
      adifField('SRX',              adifSrx(q)),
      adifField('SRX_STRING',       q.exchangeReceived),
      adifField('STATION_CALLSIGN', stationCall),
      adifField('MY_GRIDSQUARE',    myLocator),
      adifField('GRIDSQUARE',       q.locatorReceived || ''),
      '<EOR>',
    ];
    return fields.filter(Boolean).join(' ') + '\r\n';
  }

  function adifHeader() {
    return 'Generated by WIFILT contest log\r\n' +
           adifField('PROGRAMID','WIFILT-Log') + ' ' +
           adifField('PROGRAMVERSION','1.0') + ' ' +
           '<EOH>\r\n\r\n';
  }

  // stationOf(q) -> {stationCall, myLocator}: the log viewer's rows come from
  // many logs, so each QSO carries its own station, not the file's.
  function adifFromQsos(qsos, stationOf) {
    return adifHeader() + qsos.map(q => {
      const st = stationOf(q) || {};
      return qsoToAdif(q, st.stationCall, st.myLocator);
    }).join('');
  }

  // ── Cabrillo 3.0 ───────────────────────────────────────────────────────────
  //
  // One log, as contest robots take it. The header carries what the log knows
  // and plain defaults for the rest (single op, low power); the contest's own
  // CONTEST: name and any other category are for the operator to correct in a
  // text editor before uploading -- no robot agrees with another on those.

  function cabrilloMode(mode) {
    const m = (mode || '').toUpperCase();
    if (m === 'CW' || m === 'CWR' || m === 'CW-R') return 'CW';
    if (m === 'USB' || m === 'LSB' || m === 'AM') return 'PH';
    if (m === 'FM') return 'FM';
    if (m === 'RTTY' || m === 'RTTY-R' || m === 'RTTYR' || m === 'FSK') return 'RY';
    return 'DG';
  }

  // kHz on HF; from 50 MHz up Cabrillo wants the band, not the frequency.
  const CAB_VHF = [
    [50e6, 54e6, '50'], [70e6, 71e6, '70'], [144e6, 148e6, '144'],
    [222e6, 225e6, '222'], [420e6, 450e6, '432'], [902e6, 928e6, '902'],
    [1240e6, 1300e6, '1.2G'],
  ];
  function cabrilloFreq(hz) {
    const f = Number(hz) || 0;
    for (const [lo, hi, name] of CAB_VHF) if (f >= lo && f <= hi) return name;
    return String(Math.round(f / 1000));
  }

  function cabrilloBand(qsos) {
    const bands = new Set(qsos.map(q => freqToBand(q.frequencyHz)));
    if (bands.size !== 1) return 'ALL';
    const b = [...bands][0];
    if (b === '1.25m') return '222';
    if (b === '70cm')  return '432';
    if (b === '33cm')  return '902';
    return b ? b.toUpperCase() : 'ALL';
  }

  function cabrilloCategoryMode(qsos) {
    const modes = new Set(qsos.map(q => cabrilloMode(q.mode)));
    if (modes.size !== 1) return 'MIXED';
    return { CW: 'CW', PH: 'SSB', FM: 'FM', RY: 'RTTY', DG: 'DIGI' }[[...modes][0]];
  }

  // A QSO logged before the sent exchange was recorded: rebuilt from the log's
  // exchange as it stands now, the way it would have been keyed.
  function sentExchangeOf(q, log, myZone) {
    if (q.exchangeSent != null) return q.exchangeSent;
    return exchangeParts(parseExchange(log.defaultExchange), {
      serial: q.qsoNumber, utc: String(q.timeOnUtc || '').replace(':', ''),
      myLocator: log.myLocator, myZone,
    }).join(' ');
  }

  // opts.myZone: the station's CQ zone, for a CQZ log's QSOs that predate it.
  function cabrilloFromQsos(qsos, log, opts) {
    const o     = opts || {};
    const noRst = !!log.exchNoRst;
    const myCall = String(log.stationCall || '').toUpperCase();

    const rows = qsos.map(q => {
      const sent = splitExch(sentExchangeOf(q, log, o.myZone));
      const rcvd = noRst ? splitExch(q.exchangeReceived) : rcvdExchTokens(q.exchangeReceived);
      return {
        head: ['QSO:', cabrilloFreq(q.frequencyHz), cabrilloMode(q.mode),
               q.qsoDateUtc || '', String(q.timeOnUtc || '').replace(':', ''), myCall],
        sent: noRst ? sent : [q.rstSent || '599'].concat(sent),
        call: String(q.call || '').toUpperCase(),
        rcvd: noRst ? rcvd : [q.rstReceived || '599'].concat(rcvd),
      };
    });
    const nSent = Math.max(0, ...rows.map(r => r.sent.length));
    const nRcvd = Math.max(0, ...rows.map(r => r.rcvd.length));
    const pad   = (a, n) => a.concat(Array(n - a.length).fill(''));
    const cells = rows.map(r => r.head.concat(pad(r.sent, nSent), [r.call], pad(r.rcvd, nRcvd)));
    const width = [];
    cells.forEach(c => c.forEach((v, i) => { width[i] = Math.max(width[i] || 0, v.length); }));
    // Numbers right-aligned in their column (the frequency), the rest left.
    const lines = cells.map(c => c.map((v, i) =>
      i === 1 ? v.padStart(width[i]) : v.padEnd(width[i])).join(' ').replace(/\s+$/, ''));

    const contest = String(log.contestName || '').toUpperCase()
      .replace(/\s+/g, '-').replace(/[^A-Z0-9-]/g, '');
    const header = [
      'START-OF-LOG: 3.0',
      'CREATED-BY: WIFILT-Log',
      'CONTEST: ' + contest,
      'CALLSIGN: ' + myCall,
      'CATEGORY-OPERATOR: SINGLE-OP',
      'CATEGORY-ASSISTED: NON-ASSISTED',
      'CATEGORY-BAND: ' + cabrilloBand(qsos),
      'CATEGORY-MODE: ' + cabrilloCategoryMode(qsos),
      'CATEGORY-POWER: LOW',
      'CATEGORY-TRANSMITTER: ONE',
    ];
    if (log.myLocator) header.push('GRID-LOCATOR: ' + String(log.myLocator).toUpperCase());
    return header.concat(lines, ['END-OF-LOG:']).join('\r\n') + '\r\n';
  }

  global.LogExport = {
    escCsv, CSV_HEADERS, qsoToCsvRow, csvFromQsos,
    adifField, freqToAdifMhz, freqToBand, adifModeMap, adifSubmode,
    qsoToAdif, adifHeader, adifFromQsos,
    parseExchange, encodeExchange, exchangeHasSerial, cqZoneText, exchangeParts,
    splitExch, rcvdExchTokens,
    cabrilloMode, cabrilloFreq, cabrilloFromQsos,
  };

})(typeof window !== 'undefined' ? window : globalThis);
