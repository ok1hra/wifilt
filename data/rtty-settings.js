// Minimal versioned, validated settings store for the RTTY-ICOM page, same
// shape as data/mercury-settings.js (chosen over data/js8-settings.js as the
// template -- js8-settings.js carries modem/groups/heartbeat fields RTTY has
// no use for; grilled 2026-08-27, docs/rtty-implementace.md §2.3). Holds the
// kap.1 decisions that must survive a reload: Normal/Reverse (#3), squelch
// threshold (#4), and the shared RX/TX tone (kap.5 -- RTTY is a "zero-beat"
// convention, one click sets both).
//
// TX method (#6) lived here until 2026-08-28: audio-stream vs FSK-backend is
// no longer an operator choice, just what the radio's own current mode is
// (rtty.js decides straight from state.radio.mode). What replaced it -- FSK
// output internal GPIO vs external TrxNet device -- is a firmware/EEPROM-
// backed station setting (fskOutputMode/fskNetId, /log-config and
// /log-config/fsk), not a per-browser localStorage one here, since it must
// answer the same way for QRPLOG as for this page, from any computer -- see
// rtty.js's own loadFskConfig()/saveFskOutput().
//
// txPolarity (grilled 2026-08-28, 2nd session, item 3) is the AFSK encoder's
// own mark/space assignment. It was kept per-browser at first, as a property
// of how one operator had the page's audio set up; since 2026-10-07 it follows
// the station like the rest of this store, because it is what the station puts
// on the air and a second computer keying the same radio must agree with it.
// Deliberately a field of its own rather than reusing `reverse` -- see its own
// comment below.
//
// Where this store lives: localStorage first, as the cache the page draws from,
// and the station's own copy (the "rtty" half of /js8-config.json, see
// data/station-profile.js and save() below) as the authority -- except toneHz,
// which is where this browser is listening right now and stays here.
//
// rfPercent (grilled 2026-08-27, second session, item 13) follows JS8's own
// rfPercent field verbatim: null means "nothing chosen, leave the radio
// alone" (data.js's own rfTargetPercent() comment), never a made-up default --
// there is no safe power to invent for a QSO mode nobody has configured yet.
// Zoom (100/200/400%, item 15) is deliberately NOT here -- grilled decision
// was in-memory only, always starts at 100% on load.
(function (root, factory) {
  const value = factory();
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.RttySettings = value;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  const STORAGE_KEY = "wifilt.data.rtty-settings";
  const SCHEMA_VERSION = 2;
  const TONE_MIN_HZ = 500;
  const TONE_MAX_HZ = 2700;
  // settings.toneHz itself stores the internal mark/space CENTRE, not the
  // SPACE value the operator actually sets (rtty.js's setToneFromSpaceHz()
  // clamps the operator's value to TONE_MIN_HZ/MAX_HZ, then adds this shift to
  // get the centre it persists) -- so the centre's own valid range is shifted
  // up by it, not the same [TONE_MIN_HZ, TONE_MAX_HZ] the operator-facing
  // value uses. 85 = RttyCodec.SHIFT_HZ/2 (170/2), duplicated as a literal
  // here rather than importing RttyCodec, since that shift is a fixed ham
  // RTTY protocol constant (kap.1 decision 2 -- never configurable) and this
  // file is deliberately load-order-independent of rtty-codec.js.
  //
  // code-review 2026-08-27 (second session, item 3 follow-up): before this,
  // normalize() checked the persisted centre against the operator-facing
  // [500,2700] range verbatim -- any space tone above ~2615 Hz (still inside
  // the field's own advertised range) produced a centre above 2700, which
  // silently failed that check and reset toneHz to the 1500 Hz default on the
  // very next save, discarding the operator's chosen tone with no warning.
  const CENTER_SHIFT_HZ = 85;
  const TONE_CENTER_MIN_HZ = TONE_MIN_HZ + CENTER_SHIFT_HZ;
  const TONE_CENTER_MAX_HZ = TONE_MAX_HZ + CENTER_SHIFT_HZ;
  // Squelch threshold in dB ABOVE THE NOISE (schema v2, 2026-09-25 --
  // docs/rtty-implementace.md §20). rtty-codec.js's Decoder estimates the
  // noise from the weaker of its two tone filters (in RTTY one tone is
  // always off), so the same number means the same thing at any LAN audio
  // level. 0 = squelch off (never gates) -- the header SQL pill's own state,
  // not a point on this scale; the slider only ever sets 1..10.
  // Measured range of that estimate: pure noise sits around 0 dB (3.2 dB
  // was the highest in two minutes), a signal at -6 dB SNR in 2500 Hz reads
  // ~5.6 dB, and it saturates near 12 dB on a strong clean signal -- so a
  // threshold above 10 could never open at all. 3 dB is where the offline
  // bench saw no garbage in two minutes of noise at any audio level and no
  // sensitivity loss; 2 dB already let ~6 chars/min through.
  //
  // v1 stored `squelchThreshold`, a raw Goertzel magnitude whose meaning
  // depended on the audio level. normalize() carries only its on/off over
  // (0 stays off, any level becomes the default) -- the number itself does
  // not translate to anything on the new scale.
  const SQUELCH_DB_MIN = 1;
  const SQUELCH_DB_MAX = 10;
  const SQUELCH_DB_DEFAULT = 3;

  // AFC. Wide acquisition now requires the complete mark/space pair rather
  // than accepting whichever single carrier is louder, so it is no longer
  // ambiguous at SHIFT_HZ/2. The 180 Hz cap covers a full 170 Hz shift while
  // keeping both candidate carriers inside the narrowest 400% waterfall
  // window (550 Hz wide, centred on toneHz, with a little edge margin).
  // afcRateHzPerChar is Hz per 165 ms Baudot character
  // (RttyCodec.CHAR_DURATION_MS), not Hz/s -- the operator-facing unit the
  // user asked for as "more logical" than a raw per-second rate; rtty.js
  // converts to Hz/s internally for the actual slew integration.
  const AFC_RATE_MIN_HZ_PER_CHAR = 5, AFC_RATE_MAX_HZ_PER_CHAR = 85;
  const AFC_MAX_DEVIATION_MIN_HZ = 10, AFC_MAX_DEVIATION_HARD_CAP_HZ = 180;

  // The radio's RTTY Mark Frequency, as a FACT about this station's radio --
  // not a listening preference (grilled 2026-09-10). rtty-fsk-sync.js reads
  // the real value out of the radio over CI-V and writes the answer back
  // here, so this is normally the last thing the operator's own radio said;
  // it is only ever *used* when the radio cannot be asked -- a timed-out
  // read, or one of the models with no verified rttyMarkFreqCmd
  // (icom-models.js has it for IC-705 and IC-7610 only, so on an
  // IC-7300MK2/IC-9700/IC-7760 this value is the whole story).
  //
  // Icom's own three menu choices, duplicated from that file's MARK_HZ table
  // rather than imported: this store must stay load-order-independent of
  // every other RTTY file, the same reason CENTER_SHIFT_HZ is a literal above.
  const FSK_MARK_CHOICES_HZ = [1275, 1615, 2125];

  function defaults() {
    return {v: SCHEMA_VERSION, toneHz: 1500, reverse: false,
            squelchDb: SQUELCH_DB_DEFAULT, usos: true, rfPercent: null, txPolarity: "normal",
            afcEnabled: false, afcRateHzPerChar: 60, afcMaxDeviationHz: 60,
            classicDecoder: true, secondDecoder: true, cleanText: false, fskMarkHz: 2125};
  }

  function normalize(input) {
    const source = input && typeof input === "object" ? input : {};
    const d = defaults();
    const toneHz = Math.round(Number(source.toneHz));
    let squelchDb = Number(source.squelchDb);
    if (source.squelchDb === undefined && source.squelchThreshold !== undefined)
      squelchDb = Number(source.squelchThreshold) === 0 ? 0 : d.squelchDb;   // v1 -> v2
    const rfPercent = Number(source.rfPercent);
    const afcRateHzPerChar = Number(source.afcRateHzPerChar);
    const afcMaxDeviationHz = Number(source.afcMaxDeviationHz);
    return {
      v: SCHEMA_VERSION,
      toneHz: Number.isFinite(toneHz) && toneHz >= TONE_CENTER_MIN_HZ && toneHz <= TONE_CENTER_MAX_HZ
        ? toneHz : d.toneHz,
      reverse: source.reverse === true,
      squelchDb: squelchDb === 0 ? 0
        : Number.isFinite(squelchDb) && squelchDb >= SQUELCH_DB_MIN && squelchDb <= SQUELCH_DB_MAX
          ? Math.round(squelchDb) : d.squelchDb,
      // Unshift-on-space on RX. Missing reads as ON (the default, and what
      // every v1 store upgrades to); only an explicit false turns it off --
      // the reverse of reverse/afcEnabled's `=== true` gate on purpose.
      usos: source.usos !== false,
      rfPercent: Number.isFinite(rfPercent) && rfPercent >= 1 && rfPercent <= 100
        ? Math.round(rfPercent) : d.rfPercent,
      // Grilled 2026-08-28 (2nd session, item 3): what this station's OWN
      // AFSK encoder actually transmits -- deliberately its own field, not
      // reused from `reverse` above. `reverse` is RX-only decode
      // compatibility with a station whose TX happens to be inverted; a
      // shared switch would mean fixing a backward contact's decode also
      // flips this station's own TX polarity for the rest of the QSO.
      txPolarity: source.txPolarity === "reverse" ? "reverse" : d.txPolarity,
      afcEnabled: source.afcEnabled === true,
      afcRateHzPerChar: Number.isFinite(afcRateHzPerChar) &&
        afcRateHzPerChar >= AFC_RATE_MIN_HZ_PER_CHAR && afcRateHzPerChar <= AFC_RATE_MAX_HZ_PER_CHAR
        ? afcRateHzPerChar : d.afcRateHzPerChar,
      afcMaxDeviationHz: Number.isFinite(afcMaxDeviationHz) &&
        afcMaxDeviationHz >= AFC_MAX_DEVIATION_MIN_HZ && afcMaxDeviationHz <= AFC_MAX_DEVIATION_HARD_CAP_HZ
        ? afcMaxDeviationHz : d.afcMaxDeviationHz,
      // §21: DEC 2 beside DEC 1 in the RX tape. On unless explicitly off, so
      // every existing store gets it (same gate as `usos`). The old
      // squelchNewlineEnabled is simply not carried over: the tape's own
      // pause rule replaced that marker.
      secondDecoder: source.secondDecoder !== false,
      // 2026-12-08 (operator): each decoder on its own switch -- DEC 1 (the
      // classic one, everywhere) and DEC 2 (DeepRTTY on PC/RPi/Windows, the
      // integrating classic one on the box). DEC 1 keeps running for the SNR
      // pill, the AFC and the tape's clock; off only hides its column. On
      // unless explicitly off; never both off -- then DEC 1 comes back.
      classicDecoder: source.classicDecoder !== false || source.secondDecoder === false,
      // The CLEAN pill (2026-09-28): the RX log as plain text in decode order
      // instead of the time tape (rtty-rxlog.js). One choice for the page and
      // the QRPlog palette -- a way of reading, not a property of a window.
      // Off unless explicitly on, so no store needs migrating.
      cleanText: source.cleanText === true,
      // Not a range check like the others: only Icom's own three values mean
      // anything, and a fourth number would put the decoder somewhere the
      // radio's FSK modem never transmits -- silently, which is the class of
      // bug this whole field exists to end.
      fskMarkHz: FSK_MARK_CHOICES_HZ.indexOf(Math.round(Number(source.fskMarkHz))) >= 0
        ? Math.round(Number(source.fskMarkHz)) : d.fskMarkHz,
    };
  }

  function load(storage) {
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      if (!raw) return defaults();
      let parsed;
      try { parsed = JSON.parse(raw); }
      catch (_error) { return defaults(); }
      return normalize(parsed);
    } catch (_error) { return defaults(); }
  }

  // Every save also goes to the station (data/station-profile.js, the "rtty"
  // half of /js8-config.json), debounced there, so the settings follow the
  // station to every browser and into the SETUP backup. Here rather than in
  // each caller because there are several -- the full page and the QRPlog
  // palette both save -- and a caller that forgot would leave the station
  // quietly behind. `localOnly` is for the one save that must not go back up:
  // taking the station's own copy over. Resolved at call time, not load time,
  // so this file stays independent of the order the scripts load in.
  let stationWriter = null;
  function pushToStation(settings) {
    const profile = typeof globalThis !== "undefined" ? globalThis.StationProfile : null;
    if (!profile || !profile.writer) return;
    if (!stationWriter) stationWriter = profile.writer("rtty", 1500);
    stationWriter(settings);
  }

  function save(storage, input, options) {
    const settings = normalize(input);
    try { storage.setItem(STORAGE_KEY, JSON.stringify(settings)); }
    catch (_error) { /* private mode, or storage full -- the page keeps running in memory */ }
    if (!(options && options.localOnly)) pushToStation(settings);
    return settings;
  }

  // Whether the operator ever saved anything in this browser -- as opposed to
  // load() handing back the defaults. Only a real saved copy may become the
  // station's half (StationProfile.adoptHalf).
  function isSaved(storage) {
    try { return !!(storage && storage.getItem(STORAGE_KEY)); }
    catch (_error) { return false; }
  }

  return {STORAGE_KEY, SCHEMA_VERSION, TONE_MIN_HZ, TONE_MAX_HZ,
          TONE_CENTER_MIN_HZ, TONE_CENTER_MAX_HZ,
          SQUELCH_DB_MIN, SQUELCH_DB_MAX, SQUELCH_DB_DEFAULT,
          AFC_RATE_MIN_HZ_PER_CHAR, AFC_RATE_MAX_HZ_PER_CHAR,
          AFC_MAX_DEVIATION_MIN_HZ, AFC_MAX_DEVIATION_HARD_CAP_HZ,
          FSK_MARK_CHOICES_HZ,
          defaults, normalize, load, save, isSaved};
});
