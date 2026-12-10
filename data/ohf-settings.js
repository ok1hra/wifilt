// Versioned, validated settings for the OHF page (/ohf.html), the same shape
// as jtty-settings.js. Browser-local for now (localStorage); the station
// profile half follows once the page settles (docs/ohf-implementace.md §F8).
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
    };
  }

  function load(storage) {
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      if (!raw) return defaults();
      try { return normalize(JSON.parse(raw)); } catch (_error) { return defaults(); }
    } catch (_error) { return defaults(); }
  }
  function save(storage, input) {
    const settings = normalize(input);
    try { storage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_error) { /* private mode */ }
    return settings;
  }

  return {STORAGE_KEY, SCHEMA_VERSION, SLOTS_HZ, CONNECT_GEARS, DGRAM_GEARS, MAX_GEARS, BEACON_MINUTES,
    EXPIRE_CHOICES_S, CAPS, defaults, normalize, load, save};
});
