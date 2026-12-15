// Versioned, validated settings for the OHF page (/ohf.html), the same shape
// as jtty-settings.js. Kept in localStorage and, as the half "ohf", on the
// station (station-profile.js), which overrules this browser on load.
(function (root, factory) {
  const value = factory();
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.OhfSettings = value;
})(typeof globalThis !== "undefined" ? globalThis : self, function () {
  const STORAGE_KEY = "wifilt.data.ohf-settings";
  const SCHEMA_VERSION = 1;
  // Where narrow (500 Hz) bursts may sit: upstream's four RX slots plus the centre.
  const SLOTS_HZ = [600, 1150, 1500, 1700, 2250];
  const CONNECT_GEARS = ["auto", "G1", "G2", "G3", "G4", "N1", "N2", "G0"];
  const DGRAM_GEARS = ["G1", "G2", "G0", "N1"];
  const MAX_GEARS = ["G7", "G6", "G5", "G4", "G3", "G2"];
  const BEACON_MINUTES = [0, 5, 10, 15, 30, 60];
  const EXPIRE_CHOICES_S = [0, 30, 60, 120, 300];
  const QSO_PROFILES = ["casual", "pota", "sota", "contest"];
  // Upstream's Rapid QSO default is N2: one codeword carries a whole exchange.
  const QSO_GEARS = ["N2", "N1", "N3", "G0", "G1", "G2", "G3", "G4"];
  const CAPS = [[0x01, "QRP"], [0x02, "POTA"], [0x04, "SOTA"], [0x08, "IGATE"], [0x10, "BBS"], [0x20, "WINLINK"], [0x80, "SPOTTER"]];

  function defaults() {
    return {
      v: SCHEMA_VERSION,
      narrowOnly: false,      // 500 Hz only: G0/N1..N3 (where 2.8 kHz data is not allowed)
      slotHz: 1500,           // carrier for narrow bursts this station sends
      connectGear: "auto",
      dgramGear: "G1",
      maxGear: "G7",
      acceptConnects: true,
      monitorDgrams: true,    // show datagrams between other stations
      autoAckDgrams: false,   // answer ACK_REQ datagrams sent to CQ / anycast
      narrowSlots: true,      // also listen on the four 500 Hz slots (CPU)
      beaconMin: 0,
      beaconNarrow: true,
      beaconCaps: 0,
      txExpireS: 120,
      rfPercent: null,
      qsoProfile: "casual",   // Rapid QSO: CQ text, MY_SIG in the log
      qsoRef: "",             // own POTA/SOTA reference (e.g. CZ-0001)
      qsoExch: "599",         // exchange sent, first word is RST_SENT
      qsoStructured: false,   // compact CBOR messages on stream 10 instead of text
      qsoGear: "N2",
      bandplan: "",           // open-hf-2800 bandplan profile id; "" = suggested by the callsign
    };
  }

  const inRange = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  const pick = (v, list, d) => (list.indexOf(v) >= 0 ? v : d);

  function normalize(input) {
    const s = input && typeof input === "object" ? input : {};
    const d = defaults();
    const rf = Number(s.rfPercent);
    return {
      v: SCHEMA_VERSION,
      narrowOnly: s.narrowOnly === true,
      slotHz: pick(Number(s.slotHz), SLOTS_HZ, d.slotHz),
      connectGear: pick(s.connectGear, CONNECT_GEARS, d.connectGear),
      dgramGear: pick(s.dgramGear, DGRAM_GEARS, d.dgramGear),
      maxGear: pick(s.maxGear, MAX_GEARS, d.maxGear),
      acceptConnects: s.acceptConnects !== false,
      monitorDgrams: s.monitorDgrams !== false,
      autoAckDgrams: s.autoAckDgrams === true,
      narrowSlots: s.narrowSlots !== false,
      beaconMin: pick(Number(s.beaconMin), BEACON_MINUTES, d.beaconMin),
      beaconNarrow: s.beaconNarrow !== false,
      beaconCaps: Number.isInteger(s.beaconCaps) ? s.beaconCaps & 0xBF : d.beaconCaps,
      txExpireS: pick(Number(s.txExpireS), EXPIRE_CHOICES_S, d.txExpireS),
      rfPercent: inRange(rf, 1, 100) ? Math.round(rf) : d.rfPercent,
      qsoProfile: pick(s.qsoProfile, QSO_PROFILES, d.qsoProfile),
      qsoRef: typeof s.qsoRef === "string" ? s.qsoRef.trim().toUpperCase().slice(0, 16) : d.qsoRef,
      qsoExch: typeof s.qsoExch === "string" && s.qsoExch.trim() ? s.qsoExch.trim().slice(0, 24) : d.qsoExch,
      qsoStructured: s.qsoStructured === true,
      qsoGear: pick(s.qsoGear, QSO_GEARS, d.qsoGear),
      bandplan: typeof s.bandplan === "string" && /^[a-z0-9-]{1,32}$/.test(s.bandplan) ? s.bandplan : d.bandplan,
    };
  }

  function load(storage) {
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      if (!raw) return defaults();
      try { return normalize(JSON.parse(raw)); } catch (_error) { return defaults(); }
    } catch (_error) { return defaults(); }
  }
  // The station keeps a copy in /js8-config.json (StationProfile half "ohf"),
  // so a second browser or a reinstalled tablet starts from the same settings.
  let stationWriter = null;
  function pushToStation(settings) {
    const profile = typeof globalThis !== "undefined" ? globalThis.StationProfile : null;
    if (!profile || !profile.writer) return;
    if (!stationWriter) stationWriter = profile.writer("ohf", 1500);
    stationWriter(settings);
  }

  function save(storage, input, options) {
    const settings = normalize(input);
    try { storage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_error) { /* private mode */ }
    if (!(options && options.localOnly)) pushToStation(settings);
    return settings;
  }

  function isSaved(storage) {
    try { return !!(storage && storage.getItem(STORAGE_KEY)); } catch (_error) { return false; }
  }

  return {STORAGE_KEY, SCHEMA_VERSION, SLOTS_HZ, CONNECT_GEARS, DGRAM_GEARS, MAX_GEARS, BEACON_MINUTES,
    EXPIRE_CHOICES_S, QSO_PROFILES, QSO_GEARS, CAPS, defaults, normalize, load, save, isSaved};
});
