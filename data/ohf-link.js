// OHF link engine: the half-duplex layer 2 of open-hf-2800 (NT7S, MIT), ported
// from upstream v0.5.2-beta.3 (915d574) modem/open_hf_l2/{link_engine,acm,tx_quality}.py
// and callsign.StationIDTracker, with v0.5.3's file transfer abort (v0.5.4-beta.1, c1f4a3d:
// STREAM_RESUME {abort, side, epoch}, FLAG_STREAM_ABORT_CAP, re-sent until SACKed) and
// v0.6's link fixes (checked up to v0.6.1, 7e567c0): a width command keeps the ACM or
// rebuilds it from the configured gears (#90), abort re-sends wait while a frame is in flight
// (#93), and in 500 Hz the OHFD sub-band is left out of BUSY (#93); and the link changes up to
// v0.6.1-beta.4 (81e3dcf): a lost CONN_ACK healed by the peer's DATA (#110), longer narrow
// bursts with a faster narrow ACM (#116), OHF500 Phase B -- FLAG_NARROW_V2, the 7-rung ladder
// G0..N5 and the Short-SACK (#119) --, the session's MYCALL alias in the burst header, the
// ACM reset between sessions and the SNR-aware transmitter check (#125). Not ported: coordinated
// QSY and the opt-in ML ACM.
// 1-RTT CONNECT/CONN_ACK, CONN_BUSY, IR-HARQ
// repair (RV0 -> RV1 -> RV2 -> RV3), ACM over the wide and narrow ladders,
// multiplexed reliable streams (URGENT preempts bulk) with DATA_BURST
// aggregation and selective SACK, STREAM_RESUME, connectionless DGRAMs with
// stateless 1-shot ACK, micro-beacons, the heard list, listen-before-talk and
// the 10-minute station ID.
//
// Upstream runs this in a thread around a blocking transmit; here tick() is
// called by the page (every 50 ms) and awaits the backend's transmit Promise,
// so one tick is in flight at a time. Received bursts arrive through
// handleRx(event) with OhfModem's burst events.
//
// Backend (the page; tools/ohf-link-test.js has a simulated one):
//   transmit(req, gate) -> Promise<{sent, aborted, keyed}>
//       req: {kind: "burst", wire, gearId, seqNum, rv, carrierHz, label, callsign[, shortSack]}
//            shortSack set: send OhfPhy.encodeNarrowShortSack(shortSack), not the wire
//          | {kind: "beacon", callsign, narrow, grid, pwrDbm, caps, seqNum, carrierHz}
//       gate() is called after modulation, right before keying; false = do not key.
//   isRxActive()     a burst is being received or the channel is busy (LBT)
//   isBurstActive()  a burst is being received (ignore-busy override still waits for it)
//   isChannelBusy()  the energy detector alone
//   dialHz()         VFO in Hz or null
//   notifyPeerFrameDecoded(), clearHarqEntry(call, seq), clearPeerEntries(call),
//   abortTx(), isTxActive(), resetBusyBaseline()  (all optional)
//   setBusyExcludeBand([loHz, hiHz] | null)  BUSY leaves this audio band out (optional)
//   narrowSlotsHz()  the receiver's 500 Hz slots (optional; DEFAULT_NARROW_SLOTS_HZ)
//   rxTurnaroundGuardSec()  min. time from the end of a received burst to keying
//   postSackYieldSec()      how long to stay quiet after SACKing a mid-transfer burst
//                    (both optional, 0 by default: upstream's sim/UDP values;
//                    0.68 s / 1.8 s on a real radio)
//
// Regulatory: wifilt stations are attended (an operator on the page), so of
// upstream's Part 97 policy only what applies everywhere is kept: the narrow
// ceiling, and no VOICE stream on HF data. Band-plan segments differ per
// region: the page only warns (ohf-bandplan.js), the operator decides.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory(require("./ohf-l2.js"));
  else root.OhfLink = factory(root.OhfL2);
}(typeof globalThis === "object" ? globalThis : this, function (L) {
  "use strict";

  const FT = L.FT, STREAM = L.STREAM, CARRIER = 1500;

  // ── ACM (acm.py) ──
  const gp = (id, narrow, bps, minSnr, upSnr, chunk, subs) => ({gearId: id, narrow, netBps: bps, minSnrDb: minSnr, upshiftSnrDb: upSnr, maxChunkBytes: chunk, maxSubframes: subs});
  // v0.5.2: the 500 Hz N1 (240 b/s) bridges the 9x weak-skywave cliff between G0 and G1 on the
  // wide ladder, at the narrow ladder's N1 thresholds (+5.0/+6.5 dB) less 7.8 dB.
  const GEAR_LADDER = [
    gp("G0", true, 80, -10.0, -99.0, 48, 1), gp("N1", true, 240, -2.8, -1.3, 96, 1), gp("G1", false, 600, -2.0, 0.0, 128, 2),
    gp("G2", false, 1800, 4.5, 6.5, 256, 4), gp("G3", false, 3600, 10.0, 12.0, 448, 4), gp("G4", false, 5400, 14.5, 16.5, 640, 5),
    gp("G5", false, 7500, 18.5, 20.5, 832, 5), gp("G6", false, 9000, 21.5, 23.0, 960, 5), gp("G7", false, 10500, 24.0, 25.5, 1080, 6),
  ];
  // 500 Hz towards a peer without FLAG_NARROW_V2; bursts of up to ~17.5 s since v0.6.1-beta.3
  const NARROW_GEAR_LADDER_LEGACY = [gp("G0", true, 80, 0.0, -99.0, 96, 1), gp("N1", true, 240, 5.0, 6.5, 128, 3), gp("N2", true, 480, 10.0, 11.5, 160, 5), gp("N3", true, 720, 14.0, 15.5, 224, 6)];
  // OHF500 Phase B, once both stations set FLAG_NARROW_V2; every burst <= 19.4 s
  const NARROW_GEAR_LADDER = [
    gp("G0", true, 80, -2.0, -99.0, 112, 1), gp("N0", true, 178, 1.5, 2.5, 152, 2), gp("N1", true, 240, 4.0, 5.0, 136, 3), gp("N1H", true, 450, 7.0, 7.8, 164, 5),
    gp("N2H", true, 762, 11.4, 12.2, 240, 6), gp("N4", true, 1000, 15.2, 16.0, 320, 6), gp("N5", true, 1500, 20.5, 21.5, 480, 6),
  ];
  const indexOf = ladder => Object.fromEntries(ladder.map((g, i) => [g.gearId, i]));
  const GEAR_INDEX = indexOf(GEAR_LADDER), NARROW_GEAR_INDEX = indexOf(NARROW_GEAR_LADDER), NARROW_GEAR_INDEX_LEGACY = indexOf(NARROW_GEAR_LADDER_LEGACY);
  const ALL_GEARS = Object.fromEntries([...GEAR_LADDER, ...NARROW_GEAR_LADDER_LEGACY, ...NARROW_GEAR_LADDER].map(g => [g.gearId, g]));
  const NARROW_V2_GEARS = new Set(["N0", "N1H", "N2H", "N4", "N5"]);
  const NARROW_GEARS = new Set(["G0", "N1", "N2", "N3", ...NARROW_V2_GEARS]);
  const isNarrowGear = g => NARROW_GEARS.has(String(g).trim().toUpperCase());
  const VALID_GEAR_IDS = new Set(["G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7", ...NARROW_GEARS]);

  // Effective SNR: the UW SNR capped by a fading-aware post-EQ EVM guard (_effective_acm_snr).
  function effectiveAcmSnr(snr, evm, delaySpreadMs) {
    let eff = Number(snr);
    if (evm != null && evm < -1.0) eff = Math.min(eff, -evm + ((Number(delaySpreadMs) || 0) >= 0.15 ? 7.5 : 4.0));
    return eff;
  }
  // extended: the Phase B ladder (G0..N5), else the four gears every station knows
  function recommendNarrowGearForSnr(snr, evm, delaySpreadMs, extended) {
    const eff = effectiveAcmSnr(snr, evm, delaySpreadMs), ladder = extended ? NARROW_GEAR_LADDER : NARROW_GEAR_LADDER_LEGACY;
    let best = ladder[0].gearId;
    for (const g of ladder) if (eff >= g.upshiftSnrDb) best = g.gearId;
    return best;
  }

  function Acm(o) {
    o = o || {};
    const initial = o.initialGear || "G2", min = o.minGear || "G0", max = o.maxGear || "G7";
    this.narrowOnly = Boolean(o.narrowOnly);
    this.extendedNarrow = this.narrowOnly && [initial, min, max].some(g => NARROW_V2_GEARS.has(g));
    this.selectLadder();
    const idx = (g, dflt) => this.indexMap[g in this.indexMap ? g : dflt];
    if (this.narrowOnly) {
      this.minIdx = idx(min, "G0");
      this.maxIdx = Math.max(this.minIdx, idx(max, this.ladder[this.ladder.length - 1].gearId));
      this.currentIdx = Math.max(this.minIdx, Math.min(this.maxIdx, idx(initial, "N1")));
    } else {
      this.minIdx = o.allowNarrowFallback !== false ? idx(min, "G0") : Math.max(this.indexMap.G1, idx(min, "G0"));
      this.maxIdx = Math.max(this.minIdx, idx(max, "G7"));
      this.currentIdx = Math.max(this.minIdx, Math.min(this.maxIdx, idx(initial, "G2")));
    }
    this.configuredMaxGear = max;
    this.ewmaAlpha = o.ewmaAlpha == null ? 0.35 : o.ewmaAlpha;
    this.snrEwma = null; this.evmEwma = null; this.consecutiveRv0Acks = 0; this.consecutiveFailures = 0;
  }
  Acm.prototype.selectLadder = function () {
    this.ladder = !this.narrowOnly ? GEAR_LADDER : this.extendedNarrow ? NARROW_GEAR_LADDER : NARROW_GEAR_LADDER_LEGACY;
    this.indexMap = !this.narrowOnly ? GEAR_INDEX : this.extendedNarrow ? NARROW_GEAR_INDEX : NARROW_GEAR_INDEX_LEGACY;
  };
  // A 500 Hz controller between the legacy and the Phase B ladder, its gears mapped by robustness.
  Acm.prototype.setExtendedNarrow = function (on) {
    on = Boolean(on);
    if (!this.narrowOnly || this.extendedNarrow === on) return;
    const cur = this.ladder[this.currentIdx].gearId, min = this.ladder[this.minIdx].gearId;
    this.extendedNarrow = on;
    this.selectLadder();
    const findOrBelow = g => {
      if (g in this.indexMap) return this.indexMap[g];
      const target = ALL_GEARS[g] ? ALL_GEARS[g].minSnrDb : -Infinity;
      for (let i = this.ladder.length - 1; i >= 0; i--) if (this.ladder[i].minSnrDb <= target) return i;
      return 0;
    };
    this.minIdx = findOrBelow(min);
    this.maxIdx = ["N3", "N5", "G7"].includes(this.configuredMaxGear) ? this.ladder.length - 1 : Math.max(this.minIdx, findOrBelow(this.configuredMaxGear));
    this.currentIdx = Math.max(this.minIdx, Math.min(this.maxIdx, findOrBelow(cur)));
  };
  Object.defineProperty(Acm.prototype, "currentGear", {get() { return this.ladder[this.currentIdx]; }});
  Acm.prototype.resetTo = function (gearId) {
    if (gearId in this.indexMap) this.currentIdx = Math.max(this.minIdx, Math.min(this.maxIdx, this.indexMap[gearId]));
    this.snrEwma = null; this.evmEwma = null; this.consecutiveRv0Acks = 0; this.consecutiveFailures = 0;
  };
  // Receiver side: the TX gear to recommend for a measured SNR, EVM, delay spread and Doppler coherence.
  Acm.prototype.recommendGearForSnr = function (snr, evm, delaySpreadMs, dopplerCoherence) {
    const eff = effectiveAcmSnr(snr, evm, delaySpreadMs);
    let best = this.minIdx;
    for (let i = this.minIdx; i <= this.maxIdx; i++) if (eff >= this.ladder[i].upshiftSnrDb) best = i;
    const coh = dopplerCoherence == null ? 1.0 : Number(dopplerCoherence);
    if (!this.narrowOnly && Number(snr) >= 8.0 && coh > 0.0) {
      const cap = coh < 0.85 ? (this.indexMap.G2 != null ? this.indexMap.G2 : this.maxIdx)
        : coh < 0.935 ? (this.indexMap.G3 != null ? this.indexMap.G3 : this.maxIdx) : this.maxIdx;
      best = Math.min(best, Math.max(this.minIdx, Math.min(this.maxIdx, cap)));
    }
    return this.ladder[best].gearId;
  };
  // Ladder indices a run of lost bursts steps down through (the wide ladder skips the N1 bridge).
  Acm.prototype.lossRungs = function () {
    const out = [], hi = Math.max(this.maxIdx, this.minIdx);
    for (let i = this.minIdx; i <= hi; i++) if (this.narrowOnly || this.ladder[i].gearId !== "N1" || i === this.minIdx) out.push(i);
    return out;
  };
  Acm.prototype.updateFromFeedback = function (o) {
    o = o || {};
    const acked = o.acked !== false, rvUsed = o.rvUsed | 0;
    const initial = this.snrEwma == null;
    if (o.rxSnrDb != null) {
      const snr = Number(o.rxSnrDb);
      if (this.snrEwma == null) this.snrEwma = snr;
      else {
        const alpha = acked && rvUsed === 0 && snr >= this.snrEwma + 6.0 ? 0.65 : this.ewmaAlpha;
        this.snrEwma = (1 - alpha) * this.snrEwma + alpha * snr;
      }
    }
    if (o.rxEvmDb != null && o.rxEvmDb < 0) this.evmEwma = this.evmEwma == null ? Number(o.rxEvmDb) : (1 - this.ewmaAlpha) * this.evmEwma + this.ewmaAlpha * Number(o.rxEvmDb);
    if (!acked) {
      // 1st loss one rung (two from 3+ above the floor), 2nd to the survival rung above the floor, 3rd to the floor.
      this.consecutiveRv0Acks = 0; this.consecutiveFailures++;
      const rungs = this.lossRungs();
      let k = 0;
      rungs.forEach((idx, j) => { if (idx <= this.currentIdx) k = j; });
      let nk;
      if (rungs[k] !== this.currentIdx) nk = k;   // between rungs (wide-ladder N1): the next rung down
      else if (this.consecutiveFailures === 1) nk = Math.max(0, k - (k >= 3 ? 2 : 1));
      else if (this.consecutiveFailures === 2 && k > 1) nk = Math.min(k - 1, 1);
      else nk = 0;
      this.currentIdx = rungs[nk];
      return this.currentGear.gearId;
    }
    this.consecutiveFailures = 0;
    if (rvUsed >= 2) { this.consecutiveRv0Acks = 0; this.currentIdx = Math.max(this.minIdx, this.currentIdx - 1); return this.currentGear.gearId; }
    if (rvUsed === 1) { this.consecutiveRv0Acks = 0; return this.currentGear.gearId; }
    this.consecutiveRv0Acks++;
    let target = this.currentIdx;
    const rec = o.peerRecommendedGear;
    if (rec != null && rec in this.indexMap) target = this.indexMap[rec];
    else if (this.snrEwma != null) target = this.indexMap[this.recommendGearForSnr(this.snrEwma, this.evmEwma)];
    target = Math.max(this.minIdx, Math.min(this.maxIdx, target));
    if (target < this.currentIdx) {
      // Obey the first report (unproven start gear), a drop of 2+ gears, or a smoothed SNR below
      // this gear's floor; a 1-gear dip inside [min, upshift) on a later clean ACK holds.
      const deepDrop = this.currentIdx - target >= 2;
      const belowFloor = this.snrEwma == null || this.snrEwma < this.ladder[this.currentIdx].minSnrDb;
      if (initial || deepDrop || belowFloor) this.currentIdx = target;
      this.consecutiveRv0Acks = 0;
    } else if (target > this.currentIdx && this.narrowOnly) {
      // v0.6.1-beta.3: the first report jumps, then one clean ACK with headroom is enough.
      const ext = this.extendedNarrow, cur = this.currentIdx, up = i => (i < this.ladder.length ? this.ladder[i].upshiftSnrDb : null);
      if (initial) {
        if (o.rxSnrDb != null) {
          this.currentIdx = ext || Number(o.rxSnrDb) >= up(target) + 1.5 ? target : Math.min(target, cur + 1);
          this.consecutiveRv0Acks = 0;
        }
      } else {
        const jump2 = target - cur >= 2 && this.snrEwma != null && up(cur + 2) != null && this.snrEwma >= up(cur + 2) + (ext ? 0.8 : 2.0);
        const next = up(cur + 1);
        const peerConfirmed = ext && rec != null && next != null && o.rxSnrDb != null && Number(o.rxSnrDb) >= next;
        const headroom = next != null && this.snrEwma != null && this.snrEwma >= next + (ext ? 0.5 : 1.5);
        if (jump2) { this.currentIdx = Math.min(target, cur + 2); this.consecutiveRv0Acks = 0; }
        else if (peerConfirmed || headroom || this.consecutiveRv0Acks >= 2) { this.currentIdx = Math.min(target, cur + 1); this.consecutiveRv0Acks = 0; }
      }
    } else if (target > this.currentIdx) {
      const survivalFloor = ["G0", "N1", "G1"].includes(this.ladder[this.currentIdx].gearId);
      const fastEscape = survivalFloor && this.consecutiveRv0Acks === 1 && target - this.currentIdx >= 2 && o.rxSnrDb != null &&
        this.currentIdx + 1 < this.ladder.length && Number(o.rxSnrDb) >= this.ladder[this.currentIdx + 1].upshiftSnrDb + 3.0;
      if (fastEscape) { this.currentIdx = Math.min(target, this.currentIdx + 1); this.consecutiveRv0Acks = 0; }
      else if (this.consecutiveRv0Acks >= 2) {
        const step = (target - this.currentIdx >= 2 && this.snrEwma != null && this.currentIdx + 2 < this.ladder.length &&
          this.snrEwma >= this.ladder[this.currentIdx + 2].upshiftSnrDb + 2.0) ? 2 : 1;
        this.currentIdx = Math.min(target, this.currentIdx + step);
        this.consecutiveRv0Acks = 0;
      }
    }
    return this.currentGear.gearId;
  };

  // ── § 97.119 ID tracker (callsign.StationIDTracker) ──
  function IdTracker(maxIntervalSec, now) {
    this.maxIntervalSec = maxIntervalSec; this.now = now;
    this.lastId = null; this.lastTx = null; this.txSinceLastId = false; this.idCount = 0;
  }
  IdTracker.prototype.recordTx = function (explicitId) {
    const t = this.now();
    this.lastTx = t;
    if (explicitId) { this.lastId = t; this.txSinceLastId = false; this.idCount++; }
    else { if (this.lastId == null) this.lastId = t; this.txSinceLastId = true; }
  };
  IdTracker.prototype.idDuePeriodic = function () { return this.txSinceLastId && this.lastId != null && (this.now() - this.lastId) >= this.maxIntervalSec; };
  IdTracker.prototype.idDueEot = function () { return this.txSinceLastId; };
  // Clear the periodic/EOT ID debt without claiming an ID was sent (the session ended).
  IdTracker.prototype.clearPendingId = function () { this.txSinceLastId = false; };
  IdTracker.prototype.secondsUntilDue = function () { return !this.txSinceLastId || this.lastId == null ? this.maxIntervalSec : Math.max(0, this.maxIntervalSec - (this.now() - this.lastId)); };

  // ── transmitter check (tx_quality.py) ──
  const CLEAN_EVM_DB = -26.0, POOR_EVM_DB = -20.0, MIN_REPORTS_FOR_HINT = 10;
  // v0.6.1-beta.4 (#124): a poor EVM speaks of our transmitter only when the peer hears us this strong
  const STRONG_SNR_FOR_HINT_DB = 20.0, MIN_SNR_EVM_DIVERGENCE_DB = 3.5;
  const WIDE_GEARS = new Set(["G1", "G2", "G3", "G4", "G5", "G6", "G7"]);
  function TxQuality() { this.best = null; this.reports = 0; this.strongReports = 0; }
  TxQuality.prototype.record = function (evm, gearId, peer, snr) {
    if (evm == null || !WIDE_GEARS.has(gearId)) return false;
    evm = Number(evm);
    if (!(evm > -64 && evm < 0)) return false;
    const was = this.best != null && this.best.evmDb <= CLEAN_EVM_DB;
    this.reports++;
    if (snr != null && Number.isFinite(Number(snr)) && Number(snr) >= STRONG_SNR_FOR_HINT_DB && Number(snr) + evm >= MIN_SNR_EVM_DIVERGENCE_DB) this.strongReports++;
    if (this.best == null || evm < this.best.evmDb) this.best = {evmDb: evm, peer: peer || null, gearId, utc: new Date().toISOString().slice(0, 19) + "Z"};
    return !was && this.best.evmDb <= CLEAN_EVM_DB;
  };
  TxQuality.prototype.status = function () {
    const b = this.best, n = this.reports;
    if (!b) return {state: "no_reports", reports: 0, strongReports: 0, bestEvmDb: null, poorSuspected: false, hint: null};
    const out = {state: b.evmDb <= CLEAN_EVM_DB ? "confirmed" : "not_confirmed", reports: n, strongReports: this.strongReports, bestEvmDb: Math.round(b.evmDb * 10) / 10,
      bestPeer: b.peer, bestGear: b.gearId, bestUtc: b.utc, poorSuspected: false, hint: null};
    if (out.state === "not_confirmed") {
      out.poorSuspected = this.strongReports >= MIN_REPORTS_FOR_HINT && b.evmDb > POOR_EVM_DB;
      out.hint = out.poorSuspected
        ? `No peer has measured your signal better than ${POOR_EVM_DB} dB EVM although they hear you strongly (${STRONG_SNR_FOR_HINT_DB} dB or more). Your transmitter may be distorting: lower the TX audio level (CAL PLAN) or check for RF feedback.`
        : `Not yet confirmed (needs a peer report of ${CLEAN_EVM_DB} dB EVM or better). Work a strong station.`;
    }
    return out;
  };

  // ── engine constants (link_engine.py) ──
  const NARROW_SNR_OFFSET_DB = 7.8, NARROW_EST_SNR_FOR_G1_DB = 10.0, NARROW_EST_SNR_FOR_N1_DB = 6.0;
  const PEER_SILENT_PROBE_SEC = 30.0, PEER_PROBE_ATTEMPTS = 3, CONN_BUSY_COOLDOWN_SEC = 4.0, ID_DROP_RETRY_SEC = 15.0;
  const DISCONNECT_MAX_HOLD_SEC = 30.0, BUSY_RELEARN_QSY_HZ = 100.0;
  // OHFD (v0.6): its beacons sit at 2600 Hz +/- 100 over the dial, on the same calling channels as
  // 500 Hz QSOs. In narrow mode BUSY leaves the guard band out unless one of our slots reaches into
  // it (ohf-modemd: on by default, OHFD_GUARD_HALF_BW_HZ 120); wide mode watches the whole passband.
  const OHFD_GUARD_BAND_HZ = [2480, 2720], NARROW_SLOT_OCC_HALF_HZ = 200, DEFAULT_SLOTS_HZ = [600, 1150, 1700, 2250];
  function effectiveBusyExcludeBand(narrow, guard, slotsHz) {
    if (!narrow || !guard) return null;
    const [lo, hi] = guard;
    const overlaps = (slotsHz || []).some(f => f + NARROW_SLOT_OCC_HALF_HZ > lo && f - NARROW_SLOT_OCC_HALF_HZ < hi);
    return overlaps ? null : [lo, hi];
  }
  // v0.5.x: our outbound-path SNR (the peer's reports on our bursts) is trusted for the asymmetric
  // SACK upgrade only this long; zero-response timeout cycles retry RV0+RV3 only.
  const SACK_UPGRADE_MAX_REPORT_AGE_SEC = 120.0, SILENT_CYCLE_HARQ_ATTEMPTS = 2;
  // CONNECT / CONN_ACK flag: this station's wide ladder has the N1 bridge, so it acts on a rec_gear
  // of N1 in a wide session. Reuses the FIN bit, meaningless on those frames.
  const FLAG_WIDE_N1_BRIDGE = L.FLAG.FIN;
  // v0.5.3: CONNECT / CONN_ACK flag: this station understands the STREAM_RESUME {abort: true,
  // side, epoch} file-transfer abort (URGENT means nothing on those frames). Aborts go only to a
  // peer that set it: an older one reads the frame as a plain resume and clears the wrong side.
  const FLAG_STREAM_ABORT_CAP = L.FLAG.URGENT, CAP_STREAM_ABORT = "stream_abort";
  // v0.6.1-beta.3: CONNECT / CONN_ACK flag: this station speaks OHF500 Phase B (N0..N5, Short-SACK)
  const FLAG_NARROW_V2 = L.FLAG.NARROW_V2, CAP_NARROW_V2 = "narrow_v2";
  const LINK_FLAGS = FLAG_WIDE_N1_BRIDGE | FLAG_STREAM_ABORT_CAP | FLAG_NARROW_V2;
  // re-sends of an unacknowledged abort after the first; a re-sent abort already applied
  const MAX_ABORT_RETRIES = 3, DUPLICATE_ABORT = "duplicate";
  // the peer's CONNECT / CONN_ACK caps, plus those its header flags stand for
  function peerCapsWithFlags(frame) {
    const meta = frame.meta || {};
    const caps = Array.isArray(meta.caps) ? meta.caps.map(String) : [];
    if ((frame.flags & FLAG_STREAM_ABORT_CAP) && !caps.includes(CAP_STREAM_ABORT)) caps.push(CAP_STREAM_ABORT);
    if ((frame.flags & FLAG_NARROW_V2) && !caps.includes(CAP_NARROW_V2)) caps.push(CAP_NARROW_V2);
    return caps;
  }
  const MAX_HEARD_STATIONS = 256, HEARD_TTL_SEC = 86400.0, MAX_RX_OOO_BYTES_PER_STREAM = 1048576;
  const SOLO_STREAMS = new Set([STREAM.VOICE, STREAM.IMAGE]);
  const PROTO = "ohf2800-l2-v3.2";

  const sameCall = (a, b) => String(a).toUpperCase() === String(b).toUpperCase();
  const addrEq = (a, b) => Boolean(a && b && a.callsign === b.callsign && a.ssid === b.ssid && a.broadcast === b.broadcast);
  const fmt = L.formatAddress;
  const portName = sid => Object.keys(STREAM).find(k => STREAM[k] === sid) || ("port " + sid);
  const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
  const concat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
  const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000;
  // Python round() to int: banker's rounding on exact halves
  const pyRoundInt = x => { const f = Math.floor(x), d = x - f; return d === 0.5 ? (f % 2 === 0 ? f : f + 1) : Math.round(x); };

  function Engine(opts) {
    opts = opts || {};
    this.backend = opts.backend;
    this.now = opts.now || (() => (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000);
    this.localAddr = L.parseAddress(opts.callsign);
    this.localAliases = [];
    this.activeCalledAddr = null;
    this.capabilities = opts.capabilities ? opts.capabilities.slice() : ["chat", "file", "qso"];
    this.peerCapabilities = [];
    this.narrowOnly = Boolean(opts.narrowOnly);
    this.baseNarrowOnly = this.narrowOnly;
    this.sessionForcedNarrow = false;
    this.narrowLocked = opts.narrowLocked == null ? this.narrowOnly : Boolean(opts.narrowLocked);
    this.ignoreBusy = Boolean(opts.ignoreBusy);
    // null: no OHFD guard (upstream --no-ohfd); the band BUSY leaves out is pushed by checkBusyContext
    this.ohfdGuardBandHz = opts.ohfdGuardBandHz === undefined ? OHFD_GUARD_BAND_HZ.slice() : opts.ohfdGuardBandHz;
    this.busyExclude = undefined;
    this.regulatoryBlocks = 0;
    this.lastInterrogation = -1e9; this.lastPeerRx = 0; this.busyTxWaitSince = 0; this.idRetryAfter = 0; this.busyCtx = null;
    this.init = {initialGear: opts.initialGear || "G2", minGear: opts.minGear || "G0", maxGear: opts.maxGear || "G7", controlGear: opts.controlGear || "G1"};
    this.acm = this.baseAcm();
    this.controlGear = this.narrowOnly && !isNarrowGear(this.init.controlGear) ? "N1" : this.init.controlGear;
    this.ackTimeoutSec = opts.ackTimeoutSec == null ? 4.0 : Number(opts.ackTimeoutSec);
    this.maxHarqAttempts = opts.maxHarqAttempts == null ? 5 : opts.maxHarqAttempts | 0;
    this.maxLinkTimeouts = Math.max(1, opts.maxLinkTimeouts == null ? 3 : opts.maxLinkTimeouts | 0);
    this.idTracker = new IdTracker(opts.idIntervalSec == null ? 540.0 : Number(opts.idIntervalSec), this.now);
    this.monitorDgrams = Boolean(opts.monitorDgrams);
    this.autoAckAnycastDgrams = Boolean(opts.autoAckAnycastDgrams);
    this.dgramDedupTtlSec = opts.dgramDedupTtlSec == null ? 120.0 : Number(opts.dgramDedupTtlSec);

    this.state = "IDLE"; this.peerAddr = null; this.sessionId = 0; this.lastDisconnectReason = ""; this.connectOriginator = "";
    this.sessionCarrierHz = CARRIER; this.lastConnectSeq = null; this.acceptInboundConnects = opts.acceptInboundConnects !== false;
    this.peerWideN1Bridge = false;      // the peer set FLAG_WIDE_N1_BRIDGE on its CONNECT / CONN_ACK
    this.peerNarrowV2 = false;          // ... FLAG_NARROW_V2: Phase B gears and Short-SACKs may go to it
    this.peerL1Call = null;             // the peer's burst-header call when it is not its session call (a MYCALL alias)
    this.lastConnAckGear = null; this.connAckReceived = false; this.widthGuessed = false;
    this.recentRechunked = [];          // [{seq, gearId, subs}], the last 4 re-packed bursts: their SACK may still come
    this.lastSentSack = null;           // {sackSeq, frame, carrierHz, sessBound, gearId, shortRobust, steppedDown, retried}
    this.outboundReportT = null;        // when the peer last reported SNR on one of our bursts
    this.sackUpgradeBlockedT = null;    // an upgraded SACK was lost: no upgrade until a newer report
    this.lastDataAckSeq = null;
    this.lastDisconnected = null;       // {peer, sid, t}: re-send DISCONNECT to stale DATA (#39)
    this.staleDiscReplyT = -1e9;
    this.lastRxBurstT = 0;              // end of the last received burst (RX->TX turnaround guard)
    this.sackYieldUntil = 0;            // half-duplex yield after SACKing a mid-transfer burst
    this.nextSeq = randInt(1, 0xFFFF); this.beaconSeq = 0; this.inFlight = null; this.retrySubframes = [];
    this.busyReplySent = new Map(); this.consecutiveLinkTimeouts = 0; this.streams = new Map(); this.rxDeliveredSeqs = new Map();
    this.pendingControl = []; this.pendingDgrams = []; this.pendingBeacons = [];
    this.unackedAborts = [];            // [{seq, frame, sentAt, retries}]: STREAM_RESUME aborts until SACKed
    this.peerAbortSeqs = [];            // [[streamId, seq]] of the peer's recent aborts: a re-send is SACKed, not re-applied
    this.busyHoldStarted = 0; this.busyHoldLogged = 0; this.busyHoldItems = [];
    this.txHold = false; this.txExpireSec = Engine.normalizeTxExpire(opts.txExpireSec);
    this.txHistory = []; this.txEventSeq = 0; this.activeTxItem = null;
    this.recentAckReqDgrams = new Map(); this.txQuality = new TxQuality(); this.rxDgramDedup = new Map(); this.heard = new Map();
    this.beaconCfg = {enabled: false, grid: "", pwrDbm: 37, caps: 0, intervalSec: 0, narrow: true, carrierHz: CARRIER, nextTx: 0};

    this.lastRxSnrDb = null; this.lastRxEvmDb = null; this.lastRxCfoHz = 0; this.lastHumHz = 0; this.lastDelaySpreadMs = 0; this.lastCoherence = 0;
    this.framesTx = 0; this.framesRx = 0; this.harqRepairsTx = 0; this.harqRepairsRx = 0; this.bytesTxApp = 0; this.bytesRxApp = 0; this.bytesTxWire = 0;

    this.on = {};   // streamData, dgramRx, dgramAck, beaconRx, spotRx, stateChange, status, streamResumeReq, streamAbort (sid, side, by), ptt, trace, txItem, rxFrame
    this.ticking = false; this.stopping = false;
  }
  Engine.normalizeTxExpire = v => { const n = Number(v); return !Number.isFinite(n) || n <= 0 ? 0 : Math.max(1, n); };
  const E = Engine.prototype;

  E.emit = function (name, ...args) { const f = this.on[name]; if (f) { try { f(...args); } catch (e) { this.trace("[ERR] callback " + name + ": " + e); } } };
  E.trace = function (msg) { const f = this.on.trace; if (f) f(msg); };
  E.emitStatus = function () { if (this.on.status) this.emit("status", this.getStatus()); };
  E.emitState = function () { this.emit("stateChange", this.state, this.peerAddr ? fmt(this.peerAddr) : null); this.emitStatus(); };
  E.b = function (name, ...args) { const f = this.backend && this.backend[name]; return typeof f === "function" ? f.apply(this.backend, args) : undefined; };
  E.dial = function () { const d = this.b("dialHz"); return d && d > 0 ? Number(d) : null; };

  E.setRegisteredCallsigns = function (calls) {
    const parsed = [], seen = new Set();
    for (const raw of calls) {
      const tok = String(raw).trim().toUpperCase();
      if (!tok) continue;
      let a; try { a = L.parseAddress(tok); } catch (_e) { continue; }
      if (a.broadcast) continue;
      const k = a.callsign + "-" + a.ssid;
      if (!seen.has(k)) { seen.add(k); parsed.push(a); }
    }
    if (!parsed.length) return [];
    this.localAddr = parsed[0]; this.localAliases = parsed.slice(1);
    this.emitStatus();
    return parsed.map(fmt);
  };
  E.isAddressedToUs = function (dst) {
    if (dst.callsign === this.localAddr.callsign && dst.ssid === this.localAddr.ssid) return true;
    return this.localAliases.some(a => dst.callsign === a.callsign && dst.ssid === a.ssid);
  };
  E.sessionLocalAddr = function () { return this.activeCalledAddr || this.localAddr; };

  E.stop = function () {
    this.stopping = true;
    if (this.b("isTxActive")) this.b("abortTx");
    this.clearTxQueue("modem stopped");
  };
  E.start = function () { this.stopping = false; };

  // ── session primitives ──
  E.resetSessionState = function (keepQueued) {
    const oldPeer = this.peerAddr;
    this.inFlight = null; this.retrySubframes = []; this.rxDeliveredSeqs.clear(); this.consecutiveLinkTimeouts = 0; this.busyTxWaitSince = 0;
    this.sessionId = 0; this.peerCapabilities = []; this.lastConnectSeq = null; this.peerWideN1Bridge = false;
    this.lastSentSack = null; this.outboundReportT = null; this.sackUpgradeBlockedT = null; this.lastDataAckSeq = null; this.sackYieldUntil = 0;
    this.unackedAborts = []; this.peerAbortSeqs = [];
    this.recentRechunked = []; this.peerNarrowV2 = false; this.lastConnAckGear = null; this.connAckReceived = false; this.widthGuessed = false;
    // v0.6.1-beta.4: a new session never starts on the gear the last one ended with
    this.acm.setExtendedNarrow(false);
    this.acm.resetTo(this.init.initialGear in this.acm.indexMap ? this.init.initialGear : this.narrowOnly ? "N1" : "G2");
    const oldL1 = this.peerL1Call;
    this.peerL1Call = null;
    if (oldPeer) this.b("clearPeerEntries", fmt(oldPeer));
    if (oldL1 && !(oldPeer && sameCall(oldL1, fmt(oldPeer)))) this.b("clearPeerEntries", oldL1);
    for (const st of this.streams.values()) {
      st.txOffset = 0; st.txAckedOffset = 0; st.rxOffset = 0; st.rxClosed = false; st.rxAborted = false; st.rxFinOffset = null; st.rxEpoch = 0; st.txEpoch = 0;
      st.rxOoo.clear();
      if (!keepQueued) st.txBuf = new Uint8Array(0);
      if (!st.txBuf.length) st.txClosed = false;
    }
  };
  E.goIdle = function (reason) {
    this.finishDisconnectToIdle();
    if (reason != null) this.lastDisconnectReason = reason;
    this.emitState();
  };
  // Control frames that belong to the session that just ended never go out after it.
  E.purgeSessionControl = function () {
    this.pendingControl = this.pendingControl.filter(c => !c.sessionBound && !c.endsDisconnect && !c.isPeriodicId);
  };
  E.finishDisconnectToIdle = function () {
    this.resetSessionState();
    this.purgeSessionControl();
    this.state = "IDLE"; this.peerAddr = null; this.activeCalledAddr = null; this.connectOriginator = ""; this.sessionCarrierHz = CARRIER;
    this.restoreBaseNarrowMode();
    this.idTracker.clearPendingId();
    this.idRetryAfter = 0;
  };
  // End the session; when the end-of-communication ID (§ 97.119(a)) is still owed, stay
  // DISCONNECTING (peer cleared) until it is sent, dropped or expires, so whoever shares the
  // radio never sees IDLE while PTT is about to key (upstream #62). Caller emits the state.
  E.endSessionAfterEot = function () {
    this.purgeSessionControl();
    if (!this.txHold && this.idTracker.idDueEot()) {
      this.sendStationId(`DE ${fmt(this.localAddr)} 73`, {endsDisconnect: true, isInterrogationReply: this.connectOriginator === "remote"});
      this.resetSessionState();
      this.state = "DISCONNECTING"; this.peerAddr = null; this.activeCalledAddr = null; this.connectOriginator = ""; this.sessionCarrierHz = CARRIER;
    } else this.finishDisconnectToIdle();
  };
  // The 500 Hz ceiling: the configured one if it is a narrow gear, else none (a wide Highest gear
  // is no limit here; upstream's narrow-only station maps it onto the ladder by SNR).
  E.narrowMaxGear = function () { return isNarrowGear(this.init.maxGear) ? this.init.maxGear : "N3"; };
  E.baseAcm = function () {
    return new Acm({initialGear: this.init.initialGear, minGear: this.init.minGear, maxGear: this.narrowOnly ? this.narrowMaxGear() : this.init.maxGear, narrowOnly: this.narrowOnly});
  };
  E.newNarrowAcm = function (extended) {
    const acm = new Acm({initialGear: "N1", minGear: "G0", maxGear: this.narrowMaxGear(), narrowOnly: true});
    acm.setExtendedNarrow(extended);
    return acm;
  };
  E.forceNarrowSession = function () {
    this.sessionForcedNarrow = true; this.narrowOnly = true;
    this.acm = this.newNarrowAcm(false);
    this.controlGear = "N1";
  };

  // The width of a link that came up on a G0/N1 burst (its CONN_ACK missed) was a guess: the
  // peer's first frame that tells it settles it.
  E.settleWidth = function (narrow) {
    if (!this.widthGuessed) return;
    this.widthGuessed = false;
    if (narrow) return;
    this.restoreBaseNarrowMode();
    this.trace("[L2] The peer's session is 2.8 kHz wide: leaving 500 Hz");
  };

  E.connect = function (peer, initialGear, carrierHz) {
    // Never take over a live session silently: the old peer would keep repeating DATA (upstream #62).
    if (this.state === "CONNECTING" || this.state === "CONNECTED")
      throw new Error(`link busy: ${this.state} with ${this.peerAddr ? fmt(this.peerAddr) : ""}; disconnect first`);
    this.pendingControl = this.pendingControl.filter(c => !c.endsDisconnect);
    this.lastDisconnected = null;
    this.restoreBaseNarrowMode();
    this.resetSessionState(this.peerAddr == null);
    this.peerAddr = L.parseAddress(peer);
    this.activeCalledAddr = this.localAddr;
    this.sessionId = randInt(1, 0xFFFF);
    this.lastDisconnectReason = ""; this.connectOriginator = "local";
    this.sessionCarrierHz = carrierHz != null ? Number(carrierHz) : CARRIER;
    if (Math.abs(this.sessionCarrierHz - CARRIER) > 50 && !this.narrowOnly) this.forceNarrowSession();
    this.state = "CONNECTING"; this.lastPeerRx = this.now();
    if (initialGear && isNarrowGear(initialGear) && initialGear !== "G0" && !this.narrowOnly) this.forceNarrowSession();
    if (initialGear && !(initialGear in this.acm.indexMap) && !(this.narrowOnly && NARROW_V2_GEARS.has(initialGear))) initialGear = null;
    if (initialGear) {
      this.acm = new Acm({initialGear, minGear: this.acm.ladder[this.acm.minIdx].gearId,
        maxGear: this.narrowOnly ? this.narrowMaxGear() : this.acm.ladder[this.acm.maxIdx].gearId, narrowOnly: this.narrowOnly});
      this.acm.setExtendedNarrow(false);   // Phase B only once the CONN_ACK carries FLAG_NARROW_V2
    }
    const frame = {ftype: FT.CONNECT, src: this.localAddr, dst: this.peerAddr, seq: this.allocSeq(), sessionId: this.sessionId,
      flags: L.makeFlags({eotId: true, narrow: this.narrowOnly}) | LINK_FLAGS,
      meta: {gear: this.acm.currentGear.gearId, proto: PROTO, comp: L.SUPPORTED_COMP.slice(), caps: this.capabilities.slice()}};
    this.setInFlight(frame, this.controlGear);
    this.emitState();
  };

  E.abort = function () {
    if (this.b("isTxActive")) this.b("abortTx");
    this.pendingControl = []; this.pendingDgrams = []; this.pendingBeacons = [];
    this.lastDisconnected = null;
    this.finishDisconnectToIdle();
    this.lastDisconnectReason = "aborted";
    this.txEventSeq++;
    this.trace("[L2] Operator ABORT — cleared active session/TX queue and returned to IDLE");
    this.emitState();
  };

  E.setNarrowOnly = function (enabled) {
    const want = Boolean(enabled);
    if (!want && this.narrowLocked) { this.regulatoryBlocks++; this.trace("[REGULATORY] Wide mode refused: the narrow-only ceiling is locked (<=500 Hz)."); return false; }
    const was = this.narrowOnly;
    this.narrowOnly = want; this.baseNarrowOnly = want; this.sessionForcedNarrow = false; this.widthGuessed = false;
    // v0.6.0-beta.2 (#90): a width command that changes nothing (a client's BW2750 while wide)
    // keeps the ACM as it is; going wide builds it from the configured gears, not G2..G7.
    if (want !== was) {
      if (want) { this.acm = this.newNarrowAcm(this.peerNarrowV2); this.controlGear = "N1"; }
      else this.resetWideAcm();
    }
    return true;
  };
  E.resetWideAcm = function () {
    this.acm = new Acm({initialGear: this.init.initialGear, minGear: this.init.minGear, maxGear: this.init.maxGear});
    // only the 500 Hz N gears are wrong on the wide ladder; G0 stays a valid control gear
    this.controlGear = this.init.controlGear !== "G0" && isNarrowGear(this.init.controlGear) ? "G1" : this.init.controlGear;
  };
  E.setNarrowLocked = function (locked) {
    this.narrowLocked = Boolean(locked);
    if (this.narrowLocked && !this.narrowOnly) this.setNarrowOnly(true);
  };
  E.restoreBaseNarrowMode = function () {
    if (!this.sessionForcedNarrow) return;
    this.sessionForcedNarrow = false; this.narrowOnly = this.baseNarrowOnly;
    this.acm = this.baseAcm();
    this.controlGear = this.narrowOnly && !isNarrowGear(this.init.controlGear) ? "N1" : this.init.controlGear;
  };

  E.streamTxUnackedBytes = function (sid) {
    const st = this.streams.get(sid);
    const queued = st ? st.txBuf.length : 0;
    const retry = this.retrySubframes.filter(s => s.streamId === sid).reduce((n, s) => n + s.rawData.length, 0);
    let inflight = 0;
    if (this.inFlight) {
      if (this.inFlight.subframes.length) inflight = this.inFlight.subframes.filter(s => s.streamId === sid).reduce((n, s) => n + s.rawData.length, 0);
      else if (this.inFlight.frame.ftype === FT.DATA && this.inFlight.frame.streamId === sid) inflight = this.inFlight.rawPayloadLen;
    }
    return queued + retry + inflight;
  };

  E.disconnect = function () {
    if (this.state === "DISCONNECTING") return;
    if (!this.peerAddr) {
      if (this.state !== "IDLE") { this.finishDisconnectToIdle(); this.emitState(); }
      return;
    }
    this.purgeSessionControl();
    this.state = "DISCONNECTING";
    if (this.sessionId !== 0) this.lastDisconnected = {peer: fmt(this.peerAddr), sid: this.sessionId, t: this.now()};
    const frame = {ftype: FT.DISCONNECT, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), sessionId: this.sessionId,
      flags: L.makeFlags({eotId: true}), meta: {id: `DE ${fmt(this.localAddr)} SK`}};
    this.queueControl(frame, this.controlGear, this.sessionCarrierHz, false, {endsDisconnect: true});
    this.inFlight = null;
  };

  function newStream(sid, o) {
    return {streamId: sid, name: o.name || "", compressible: o.compressible !== false, urgent: Boolean(o.urgent),
      txOffset: o.resumeOffset || 0, txAckedOffset: o.resumeOffset || 0, rxOffset: o.resumeOffset || 0,
      rxClosed: false, rxAborted: false, rxFinOffset: null, rxEpoch: 0, txClosed: false, txEpoch: 0, txBuf: new Uint8Array(0), rxOoo: new Map()};
  }
  E.openStream = function (sid, o) {
    o = o || {};
    let st = this.streams.get(sid);
    if (!st) { st = newStream(sid, o); this.streams.set(sid, st); return st; }
    st.name = o.name || st.name;
    if (o.compressible != null) st.compressible = Boolean(o.compressible);
    if (o.urgent != null) st.urgent = Boolean(o.urgent);
    const resume = o.resumeOffset | 0;
    if (resume > 0) { st.txOffset = resume; st.txAckedOffset = resume; st.txClosed = false; }
    else if (st.txClosed && !st.txBuf.length) { st.txOffset = 0; st.txAckedOffset = 0; st.txClosed = false; st.txEpoch ^= 1; }
    return st;
  };
  E.sendStreamData = function (sid, data, o) {
    o = o || {};
    if (sid === STREAM.VOICE) { this.regulatoryBlocks++; throw new Error("the VOICE stream is a phone emission: not sent on HF data"); }
    let st = this.streams.get(sid);
    if (!st) st = this.openStream(sid, {compressible: o.compressible == null ? true : o.compressible, urgent: o.urgent == null ? false : o.urgent});
    else if (st.txClosed && !st.txBuf.length && this.streamTxUnackedBytes(sid) === 0) { st.txOffset = 0; st.txAckedOffset = 0; st.txClosed = false; st.txEpoch ^= 1; }
    // Bytes put behind a FIN are ACKed by the peer and dropped (upstream does that silently).
    else if (st.txClosed) throw new Error("the previous transfer is not acknowledged yet");
    if (o.urgent != null) st.urgent = Boolean(o.urgent);
    if (o.compressible != null) st.compressible = Boolean(o.compressible);
    st.txBuf = concat(st.txBuf, data instanceof Uint8Array ? data : Uint8Array.from(data));
    if (o.fin) st.txClosed = true;
    return st.txBuf.length;
  };
  E.requestStreamResume = function (sid, rxOffset) {
    if (!this.peerAddr) return;
    const st = this.openStream(sid);
    st.rxOffset = rxOffset;
    const frame = {ftype: FT.STREAM_RESUME, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), streamId: sid, sessionId: this.sessionId,
      meta: {rx_offset: rxOffset | 0}};
    this.queueControl(frame, this.controlGear, this.sessionCarrierHz, true);
  };

  // ── v0.5.3: file transfer abort (link_engine.py abort_stream & co., Rust engine.rs) ──
  // The stream as it is (no tx epoch flip, no flags overwritten), or a new one.
  E.getOrCreateStream = function (sid) {
    let st = this.streams.get(sid);
    if (!st) { st = newStream(sid, {urgent: sid === STREAM.CHAT}); this.streams.set(sid, st); }
    return st;
  };
  // STREAM_RESUME {abort, side: "rx", epoch} unless one is queued for the stream already.
  E.queueRxAbortReply = function (sid, nextEpoch) {
    if (this.state !== "CONNECTED" || !this.peerAddr || !this.peerCapabilities.includes(CAP_STREAM_ABORT)) return;
    const isRxAbort = f => f.ftype === FT.STREAM_RESUME && f.streamId === sid && f.meta && f.meta.abort && String(f.meta.side || "").trim().toLowerCase() === "rx";
    if (this.pendingControl.some(p => isRxAbort(p.frame))) return;
    const u = this.unackedAborts.find(x => x.frame.streamId === sid && x.frame.meta.side === "rx");
    const frame = u ? u.frame : {ftype: FT.STREAM_RESUME, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), streamId: sid,
      sessionId: this.sessionId, meta: {rx_offset: 0, abort: true, side: "rx", epoch: nextEpoch & 1}};
    this.queueControl(frame, this.controlGear, this.sessionCarrierHz, true);
  };
  // An abort not SACKed within 2 x ack timeout of leaving the control queue goes again, MAX_ABORT_RETRIES times.
  E.serviceAbortRetries = function (now) {
    if (!this.unackedAborts.length) return;
    if (this.state !== "CONNECTED") { this.unackedAborts = []; return; }
    // v0.6.0-beta.3 (#93): not while a frame is in flight, its SACK would come back into the
    // re-sent abort (half duplex). The SACK clears inFlight before the next tick gets here.
    if (this.inFlight) return;
    const timeout = Math.max(1.0, this.ackTimeoutSec * 2.0);
    const queued = new Set(this.pendingControl.filter(p => p.frame.ftype === FT.STREAM_RESUME).map(p => p.frame.seq));
    const keep = [], resend = [];
    for (const u of this.unackedAborts) {
      if (queued.has(u.seq)) u.sentAt = null;
      else if (u.sentAt == null) u.sentAt = now;
      else if (now - u.sentAt >= timeout) {
        if (u.retries >= MAX_ABORT_RETRIES) continue;
        u.retries++; u.sentAt = null; resend.push(u.frame);
      }
      keep.push(u);
    }
    this.unackedAborts = keep;
    for (const f of resend) this.queueControl(f, this.controlGear, this.sessionCarrierHz, true);
  };
  E.rememberPeerAbort = function (sid, seq) {
    if (this.peerAbortSeqs.length >= 16) this.peerAbortSeqs.shift();
    this.peerAbortSeqs.push([sid, seq]);
  };
  E.pendingTxAbort = function (sid) { return this.unackedAborts.find(u => u.frame.streamId === sid && u.frame.meta.side === "tx") || null; };
  // Every pending piece of the stream dropped; a mixed DATA_BURST in flight keeps its other streams' subframes for a re-pack.
  E.purgeStreamTx = function (sid) {
    const before = this.retrySubframes.length;
    this.retrySubframes = this.retrySubframes.filter(sf => sf.streamId !== sid);
    this.recentRechunked = this.recentRechunked.map(r => Object.assign({}, r, {subs: r.subs.filter(sf => sf.streamId !== sid)})).filter(r => r.subs.length);
    let removed = this.retrySubframes.length !== before;
    const inf = this.inFlight;
    if (inf) {
      const hit = inf.frame.ftype === FT.DATA ? inf.frame.streamId === sid : inf.frame.ftype === FT.DATA_BURST ? inf.subframes.some(sf => sf.streamId === sid) : false;
      if (hit) {
        this.inFlight = null;
        const keep = inf.subframes.filter(sf => sf.streamId !== sid);
        if (keep.length) this.retrySubframes = keep.concat(this.retrySubframes);
        removed = true;
      }
    }
    return removed;
  };
  // Abort an outgoing ("tx") or incoming ("rx") stream without disconnecting: STREAM_RESUME
  // {rx_offset: 0, abort: true, side, epoch} with the epoch the next transfer uses. Throws while
  // connected to a peer that cannot (no CAP_STREAM_ABORT). -> whether anything was going.
  E.abortStream = function (sid, side) {
    const sideNorm = String(side == null ? "tx" : side).trim().toLowerCase();
    if (sideNorm !== "tx" && sideNorm !== "rx") throw new Error(`'side' must be 'tx' or 'rx', got ${JSON.stringify(side)}`);
    const connected = this.state === "CONNECTED" && Boolean(this.peerAddr);
    if (connected && !this.peerCapabilities.includes(CAP_STREAM_ABORT))
      throw new Error("The connected station runs an older version that cannot abort a file transfer; disconnect to stop it.");
    let active = false, nextEpoch;
    const st = this.getOrCreateStream(sid);
    if (sideNorm === "tx") {
      if (st.txBuf.length || st.txClosed || st.txOffset > 0 || st.txAckedOffset > 0) active = true;
      st.txBuf = new Uint8Array(0); st.txOffset = 0; st.txAckedOffset = 0; st.txClosed = false;
      if (this.purgeStreamTx(sid)) active = true;
      // a fresh epoch only if this one carried a transfer: a repeated abort re-sends the same
      // epoch, so a lost first copy cannot make the second look like the peer's "next" one
      if (active) st.txEpoch ^= 1;
      nextEpoch = st.txEpoch & 1;
    } else {
      if (st.rxOffset > 0 || st.rxOoo.size || st.rxFinOffset != null) active = true;
      st.rxOffset = 0; st.rxFinOffset = null; st.rxOoo.clear();
      // closed on the aborted epoch, so its late bursts are dropped; the peer restarts on rxEpoch ^ 1
      st.rxClosed = true; st.rxAborted = true;
      nextEpoch = (st.rxEpoch & 1) ^ 1;
    }
    if (connected) {
      const frame = {ftype: FT.STREAM_RESUME, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), streamId: sid, sessionId: this.sessionId,
        meta: {rx_offset: 0, abort: true, side: sideNorm, epoch: nextEpoch}};
      // a newer abort of the same stream side supersedes an older unacknowledged one
      this.unackedAborts = this.unackedAborts.filter(u => !(u.frame.streamId === sid && u.frame.meta.side === sideNorm));
      this.unackedAborts.push({seq: frame.seq, frame, sentAt: null, retries: 0});
      this.queueControl(frame, this.controlGear, this.sessionCarrierHz, true);
    }
    this.trace(`[L2] Aborted ${sideNorm === "tx" ? "outgoing" : "incoming"} stream #${sid}`);
    this.emit("streamAbort", sid, sideNorm, "local");
    this.emitStatus();
    return active;
  };
  E.peerCanAbort = function () { return this.peerCapabilities.includes(CAP_STREAM_ABORT); };

  // Connectionless FEC-only datagram. opts: {gearId, streamId, seq, rv, ackReq, carrierHz, backoffMs}
  E.sendDatagram = function (dstCall, payload, o) {
    o = o || {};
    const g = String(o.gearId || this.controlGear).toUpperCase();
    const cHz = o.carrierHz != null && isNarrowGear(g) ? Number(o.carrierHz) : CARRIER;
    const sid = o.streamId | 0;
    if (sid === STREAM.VOICE) { this.regulatoryBlocks++; throw new Error("the VOICE stream is a phone emission: not sent on HF data"); }
    if (this.narrowLocked && !isNarrowGear(g)) { this.regulatoryBlocks++; throw new Error(`wide gear ${g} blocked: the narrow-only ceiling is locked`); }
    const dst = L.parseAddress(dstCall);
    const seq = o.seq != null ? (o.seq & 0xFFFF) : this.allocSeq();
    const rv = Math.max(0, Math.min(3, o.rv | 0));
    const frame = {ftype: FT.DGRAM, src: this.localAddr, dst, seq, streamId: sid, flags: L.makeFlags({eotId: true, ackReq: Boolean(o.ackReq), rv}),
      payload: payload instanceof Uint8Array ? payload : Uint8Array.from(payload)};
    const ctx = this.txContext();
    this.pendingDgrams.push({frame, gearId: g, rv, carrierHz: cHz, readyAt: this.now() + Math.max(0, Number(o.backoffMs) || 0) / 1000,
      heldSince: null, ctxDialHz: ctx.dial, ctxIgnoreBusy: ctx.ignore, ctxNarrow: ctx.narrow});
    this.recordTxItem("queued", {kind: "DGRAM/" + portName(sid), seq, gear: g, size: frame.payload.length});
    if (o.ackReq) this.recentAckReqDgrams.set(seq, {t: this.now(), gearId: g});
    return seq;
  };
  E.cancelPendingDgrams = function () {
    const removed = this.pendingDgrams; this.pendingDgrams = [];
    for (const d of removed) this.dropPendingItem(d, "canceled", "canceled by operator", this.now());
    return removed.length;
  };
  E.setMonitorDgrams = function (on) { if (Boolean(on) !== this.monitorDgrams) { this.monitorDgrams = Boolean(on); this.emitStatus(); } };
  E.setIgnoreBusy = function (on) {
    const changed = Boolean(on) !== this.ignoreBusy;
    this.ignoreBusy = Boolean(on);
    this.trace(`[BUSY] Operator override ${on ? "ON: listen before transmitting!" : "OFF"}` + (changed ? "" : " (already set)"));
    if (changed) this.emitStatus();
    return true;
  };

  E.queuedTxItems = function () {
    const items = [];
    for (const d of this.pendingDgrams) items.push(`DGRAM/${portName(d.frame.streamId)} seq=${d.frame.seq} gear=${d.gearId}`);
    for (let i = 0; i < this.pendingBeacons.length; i++) items.push("BEACON");
    for (const c of this.pendingControl) items.push(`CTRL/${L.FT_NAME[c.frame.ftype]} seq=${c.frame.seq} gear=${c.gearId}`);
    if ((this.state === "CONNECTING" || this.state === "CONNECTED") &&
        ((this.inFlight && !this.inFlight.isProbe) || this.retrySubframes.length || [...this.streams.values()].some(s => s.txBuf.length))) {
      const what = this.inFlight ? L.FT_NAME[this.inFlight.frame.ftype] : "DATA";
      items.push(`${what} (link with ${this.peerAddr ? fmt(this.peerAddr) : "peer"})`);
    }
    return items;
  };

  E.trackBusyHold = function (now, held) {
    const queued = held || this.busyHoldStarted > 0 ? this.queuedTxItems() : [];
    const holding = held && queued.length > 0;
    if (holding && this.busyHoldStarted <= 0) {
      this.busyHoldStarted = now; this.busyHoldLogged = now; this.busyHoldItems = queued;
      this.busyHoldLog("TX held by BUSY", 0, queued);
    } else if (holding && now - this.busyHoldLogged >= 5.0) {
      this.busyHoldLogged = now; this.busyHoldItems = queued;
      this.busyHoldLog("TX still held by BUSY", now - this.busyHoldStarted, queued);
    } else if (!holding && this.busyHoldStarted > 0) {
      const heldSec = now - this.busyHoldStarted;
      const reason = held ? "nothing queued any more" : (this.ignoreBusy ? "released by operator override" : "channel clear");
      const items = this.busyHoldItems;
      this.busyHoldStarted = 0; this.busyHoldItems = [];
      this.busyHoldLog(`TX hold ended (${reason})`, heldSec, items);
    }
  };
  E.busyHoldLog = function (what, heldSec, items) {
    const desc = items.slice(0, 4).join("; ") + (items.length > 4 ? `; +${items.length - 4} more` : "");
    this.trace(`[BUSY] ${what}: ${desc} — held ${heldSec.toFixed(1)}s, override ${this.ignoreBusy ? "on" : "off"}`);
  };
  E.busyHoldStatus = function () {
    if (this.busyHoldStarted <= 0) return {txWaitingBusy: false, txWaitingDesc: null, txWaitingSec: null};
    const q = this.queuedTxItems();
    return {txWaitingBusy: true, txWaitingDesc: (q.slice(0, 3).join("; ") + (q.length > 3 ? `; +${q.length - 3} more` : "")) || null,
      txWaitingSec: r1(Math.max(0, this.now() - this.busyHoldStarted))};
  };

  // The BUSY exclusion for the mode now (ohf-l2 sync_busy_ohfd_guard): pushed only when it changes,
  // before a wide/narrow change relearns the floor below.
  E.syncBusyOhfdGuard = function () {
    const slots = this.b("narrowSlotsHz") || DEFAULT_SLOTS_HZ;
    const band = effectiveBusyExcludeBand(this.narrowOnly, this.ohfdGuardBandHz, slots);
    const key = band ? band.join("-") : "";
    if (this.busyExclude === key) return;
    this.busyExclude = key;
    this.b("setBusyExcludeBand", band);
  };
  E.setOhfdGuardBand = function (band) { this.ohfdGuardBandHz = band ? [Number(band[0]), Number(band[1])] : null; this.syncBusyOhfdGuard(); };

  E.checkBusyContext = function () {
    this.syncBusyOhfdGuard();
    const dial = this.dial(), narrow = this.narrowOnly, prev = this.busyCtx;
    if (!prev) { this.busyCtx = {dial, narrow}; return; }
    let pDial = prev.dial;
    if (pDial == null && dial != null) { pDial = dial; this.busyCtx = {dial, narrow: prev.narrow}; }
    const moved = dial != null && pDial != null && Math.abs(dial - pDial) >= BUSY_RELEARN_QSY_HZ;
    if (moved || narrow !== prev.narrow) {
      this.busyCtx = {dial: dial != null ? dial : pDial, narrow};
      this.b("resetBusyBaseline");
      this.trace(`[BUSY] ${moved ? `QSY ${(pDial / 1e6).toFixed(4)} -> ${(dial / 1e6).toFixed(4)} MHz` : "mode changed (wide/narrow)"}: relearning the noise baseline`);
    }
  };
  E.txContext = function () { return {dial: this.dial(), ignore: this.ignoreBusy, narrow: this.narrowOnly}; };

  // o: {isInterrogationReply, expectPeerFollowup, endsDisconnect, isPeriodicId, shortSack}
  E.queueControl = function (frame, gearId, carrierHz, sessionBound, o) {
    o = o || {};
    const ctx = this.txContext();
    this.pendingControl.push({frame, gearId, carrierHz: Number(carrierHz), sessionBound: Boolean(sessionBound), heldSince: null,
      ctxDialHz: ctx.dial, ctxIgnoreBusy: ctx.ignore, ctxNarrow: ctx.narrow, isControl: true,
      isInterrogationReply: Boolean(o.isInterrogationReply), expectPeerFollowup: Boolean(o.expectPeerFollowup),
      endsDisconnect: Boolean(o.endsDisconnect), isPeriodicId: Boolean(o.isPeriodicId),
      shortSack: o.shortSack || null});
    this.txEventSeq++;
  };

  E.recordTxItem = function (state, o) {
    const rec = {utc: new Date().toISOString().slice(11, 19) + "Z", state, itemKind: o.kind, seq: o.seq | 0, gear: o.gear, bytes: o.size | 0,
      heldSec: r1(o.heldSec || 0), durSec: o.durSec == null ? null : r2(o.durSec), reason: o.reason || "", expireSec: this.txExpireSec > 0 ? this.txExpireSec : null};
    this.txHistory.push(rec);
    if (this.txHistory.length > 200) this.txHistory.splice(0, this.txHistory.length - 200);
    this.txEventSeq++;
    this.emit("txItem", rec);
  };

  E.itemDesc = function (item) {
    if (item.isBeacon) return {kind: "BEACON", seq: item.seqNum, gear: item.narrow ? "G0" : "G1", size: 0};
    if (item.isControl) return {kind: "CTRL/" + L.FT_NAME[item.frame.ftype], seq: item.frame.seq, gear: item.gearId, size: (item.frame.payload || []).length};
    return {kind: "DGRAM/" + portName(item.frame.streamId), seq: item.frame.seq, gear: item.gearId, size: item.frame.payload.length};
  };
  E.dropPendingItem = function (item, state, reason, now) {
    const held = item.heldSince != null ? now - item.heldSince : 0;
    const d = this.itemDesc(item);
    if (item.isControl) {
      if ((item.frame.ftype === FT.DISCONNECT || item.endsDisconnect) && this.state === "DISCONNECTING") this.goIdle();
      else if (item.frame.ftype === FT.ID_FRAME) this.idRetryAfter = Math.max(this.idRetryAfter, now + ID_DROP_RETRY_SEC);
    }
    this.trace(`[TX QUEUE] ${state.toUpperCase()}: ${d.kind} seq=${d.seq} — ${reason}`);
    this.recordTxItem(state, Object.assign(d, {reason, heldSec: held}));
  };

  E.serviceTxQueue = function (now, busyHeld) {
    const blocked = busyHeld || this.txHold, drops = [];
    const ctx = this.txContext();
    for (const name of ["pendingDgrams", "pendingBeacons", "pendingControl"]) {
      const keep = [];
      for (const item of this[name]) {
        const isCtrl = Boolean(item.isControl);
        const itemBlocked = isCtrl ? (this.txHold || (busyHeld && !item.sessionBound)) : blocked;
        if (item.ctxDialHz == null && ctx.dial != null && item.heldSince == null) item.ctxDialHz = ctx.dial;
        if (ctx.ignore && !item.ctxIgnoreBusy) item.ctxIgnoreBusy = true;
        if (itemBlocked && item.heldSince == null) {
          item.heldSince = now;
          if (item.ctxDialHz == null) item.ctxDialHz = ctx.dial;
          item.ctxIgnoreBusy = item.ctxIgnoreBusy || ctx.ignore;
          item.ctxNarrow = ctx.narrow;
          if (!isCtrl) this.recordTxItem("waiting", Object.assign(this.itemDesc(item), {reason: this.txHold ? "TX Hold" : "channel busy"}));
          else this.txEventSeq++;
        }
        let state = "", reason = "";
        if (item.heldSince != null) {
          const held = now - item.heldSince, timeout = this.txExpireSec;
          if (timeout > 0 && held >= timeout) { state = "expired"; reason = this.txHold ? `TX Hold / busy for ${timeout.toFixed(0)} s` : `channel stayed busy ${timeout.toFixed(0)} s`; }
          else if (isCtrl && (item.frame.ftype === FT.DISCONNECT || item.endsDisconnect) && held >= DISCONNECT_MAX_HOLD_SEC) { state = "expired"; reason = `DISCONNECT held ${DISCONNECT_MAX_HOLD_SEC} s; session closed locally`; }
        }
        if (!state) {
          if (item.ctxDialHz != null && ctx.dial != null && Math.abs(ctx.dial - item.ctxDialHz) >= 100) { state = "canceled"; reason = `frequency changed (${(item.ctxDialHz / 1e6).toFixed(4)} -> ${(ctx.dial / 1e6).toFixed(4)} MHz)`; }
          else if (item.ctxNarrow !== ctx.narrow) { state = "canceled"; reason = "mode changed (wide/narrow)"; }
          else if (item.ctxIgnoreBusy && !ctx.ignore) { state = "canceled"; reason = "BUSY override turned off"; }
        }
        if (state) drops.push([item, state, reason]); else keep.push(item);
      }
      this[name] = keep;
    }
    for (const [item, state, reason] of drops) this.dropPendingItem(item, state, reason, now);
    if (drops.length) this.emitStatus();
  };

  E.setTxHold = function (on) {
    on = Boolean(on);
    const changed = on !== this.txHold;
    this.txHold = on;
    if (changed) {
      this.trace(`[TX QUEUE] TX Hold ${on ? "ON: nothing will key; queued items stay pending" : "OFF"}`);
      if (on && this.b("isTxActive")) { this.b("abortTx"); this.trace("[TX QUEUE] TX Hold aborted the burst in progress and dropped PTT"); }
    }
    return this.txHold;
  };

  E.cancelPendingTx = function (seq, kind) {
    const now = this.now(), removed = [], nk = kind ? String(kind).trim().toUpperCase() : null;
    if (seq == null) {
      removed.push(...this.pendingDgrams, ...this.pendingBeacons, ...this.pendingControl);
      this.pendingDgrams = []; this.pendingBeacons = []; this.pendingControl = [];
    } else {
      const target = seq | 0;
      if (nk == null || nk.startsWith("DGRAM")) {
        this.pendingDgrams = this.pendingDgrams.filter(d => {
          const dk = ("DGRAM/" + portName(d.frame.streamId)).toUpperCase(), ok = nk == null || nk === "DGRAM" || nk === dk;
          if (d.frame.seq === target && ok && !removed.length) { removed.push(d); return false; }
          return true;
        });
      }
      if ((nk == null && !removed.length) || nk === "BEACON") {
        this.pendingBeacons = this.pendingBeacons.filter(b => { if (b.seqNum === target && !removed.length) { removed.push(b); return false; } return true; });
      }
      if ((nk == null && !removed.length) || (nk != null && nk !== "BEACON" && !nk.startsWith("DGRAM"))) {
        this.pendingControl = this.pendingControl.filter(c => {
          const ck = ("CTRL/" + L.FT_NAME[c.frame.ftype]).toUpperCase(), ok = nk == null || ck === nk;
          if (c.frame.seq === target && ok && !removed.length) { removed.push(c); return false; }
          return true;
        });
      }
    }
    for (const item of removed) this.dropPendingItem(item, "canceled", "canceled by operator", now);
    if (removed.length) this.emitStatus();
    return removed.length;
  };
  E.clearTxQueue = function (reason) {
    const now = this.now(), removed = [...this.pendingDgrams, ...this.pendingBeacons, ...this.pendingControl];
    this.pendingDgrams = []; this.pendingBeacons = []; this.pendingControl = []; this.activeTxItem = null;
    for (const item of removed) this.dropPendingItem(item, "canceled", reason, now);
    return removed.length;
  };
  E.txQueueStatus = function () {
    const now = this.now(), pending = [];
    if (this.activeTxItem) pending.push(Object.assign({}, this.activeTxItem));
    const add = item => {
      const d = this.itemDesc(item), held = item.heldSince != null ? now - item.heldSince : 0;
      pending.push({kind: d.kind, seq: d.seq, gear: d.gear, bytes: d.size, state: item.heldSince != null ? "waiting" : "queued",
        reason: item.heldSince != null ? (this.txHold ? "TX Hold" : "channel busy") : "", heldSec: r1(held),
        expiresInSec: this.txExpireSec > 0 && item.heldSince != null ? r1(Math.max(0, this.txExpireSec - held)) : null});
    };
    this.pendingDgrams.forEach(add); this.pendingBeacons.forEach(add); this.pendingControl.forEach(add);
    return {txHold: this.txHold, txExpireSec: this.txExpireSec > 0 ? this.txExpireSec : null, txPending: pending, txHistory: this.txHistory.slice(-50), txEventSeq: this.txEventSeq};
  };

  E.isTxHeld = function () { return this.ignoreBusy ? Boolean(this.b("isBurstActive")) : Boolean(this.b("isRxActive")); };

  // ── beacons / heard / ID ──
  E.configureBeacon = function (o) {
    o = o || {};
    const iv = Math.max(0, Number(o.intervalSec) || 0);
    Object.assign(this.beaconCfg, {enabled: iv > 0, grid: String(o.grid || "").trim(), pwrDbm: Math.max(0, Math.min(63, o.pwrDbm == null ? 37 : o.pwrDbm | 0)),
      caps: (o.caps | 0) & 0xFF, intervalSec: iv, narrow: o.narrow !== false, carrierHz: o.carrierHz == null ? CARRIER : Number(o.carrierHz),
      nextTx: iv > 0 ? this.now() + iv * (0.9 + 0.2 * Math.random()) : 0});
    return Object.assign({}, this.beaconCfg);
  };
  E.sendBeaconNow = function (o) {
    o = o || {};
    this.beaconSeq = (this.beaconSeq + 1) & 0xFF;
    const narrow = o.narrow != null ? Boolean(o.narrow) : this.beaconCfg.narrow;
    const ctx = this.txContext();
    this.pendingBeacons.push({isBeacon: true, grid: String(o.grid != null ? o.grid : this.beaconCfg.grid).trim(),
      pwrDbm: Math.max(0, Math.min(63, o.pwrDbm != null ? o.pwrDbm | 0 : this.beaconCfg.pwrDbm)), caps: (o.caps != null ? o.caps : this.beaconCfg.caps) & 0xFF,
      seqNum: this.beaconSeq, narrow, carrierHz: Number(o.carrierHz != null ? o.carrierHz : this.beaconCfg.carrierHz),
      heldSince: null, ctxDialHz: ctx.dial, ctxIgnoreBusy: ctx.ignore, ctxNarrow: ctx.narrow});
    this.recordTxItem("queued", {kind: "BEACON", seq: this.beaconSeq, gear: narrow ? "G0" : "G1", size: 0});
    return this.beaconSeq;
  };
  E.getHeard = function (maxAgeSec) {
    const now = this.now();
    let items = [...this.heard.values()];
    if (maxAgeSec != null) items = items.filter(h => now - h.lastSeen <= maxAgeSec);
    items.sort((a, b) => b.lastSeen - a.lastSeen);
    return items.map(h => Object.assign({}, h, {ageSec: r1(Math.max(0, now - h.lastSeen))}));
  };
  // o: {endsDisconnect, isInterrogationReply, isPeriodicId}
  E.sendStationId = function (text, o) {
    const dst = this.peerAddr || L.parseAddress("CQ");
    const frame = {ftype: FT.ID_FRAME, src: this.localAddr, dst, seq: this.allocSeq(), sessionId: this.state === "CONNECTED" ? this.sessionId : 0,
      flags: L.makeFlags({eotId: true}), meta: {id: text || `DE ${fmt(this.localAddr)} OPEN-HF-2800`}};
    this.queueControl(frame, this.controlGear, this.sessionCarrierHz, false, o);
  };
  E.recordTxQuality = function (peerEvm, gearId, peer, peerSnr) {
    if (this.txQuality.record(peerEvm, gearId, peer, peerSnr)) {
      const st = this.txQuality.status();
      this.trace(`[TX-CHECK] Transmitter confirmed clean: ${peer} measured ${st.bestEvmDb} dB EVM on ${gearId} (splatter about -31.5 dBc or better)`);
    }
  };

  E.getStatus = function () {
    const dial = this.dial(), g = this.acm.currentGear;
    const txQ = [...this.streams.values()].reduce((n, s) => n + s.txBuf.length, 0) + this.retrySubframes.reduce((n, s) => n + s.rawData.length, 0);
    const per = f => Object.fromEntries([...this.streams.entries()].map(([sid, s]) => [String(sid), f(sid, s)]));
    return Object.assign({
      callsign: fmt(this.localAddr), state: this.state, peer: this.peerAddr ? fmt(this.peerAddr) : null, sessionId: this.sessionId,
      lastDisconnectReason: this.lastDisconnectReason, txGear: g.gearId, txBps: g.netBps, narrowOnly: this.narrowOnly, narrowLocked: this.narrowLocked,
      regulatoryBlocks: this.regulatoryBlocks, channelBusy: Boolean(this.b("isChannelBusy")), ignoreBusy: this.ignoreBusy,
      sessionCarrierHz: r1(this.sessionCarrierHz), monitorDgrams: this.monitorDgrams, dialFreqHz: dial != null ? r1(dial) : null,
      rxSnrDb: this.lastRxSnrDb != null ? r2(this.lastRxSnrDb) : null, rxEvmDb: this.lastRxEvmDb != null ? r2(this.lastRxEvmDb) : null,
      txCheck: this.txQuality.status(), rxCfoHz: r2(this.lastRxCfoHz), humFreqHz: r2(this.lastHumHz), delaySpreadMs: r3(this.lastDelaySpreadMs),
      dopplerCoherence: r3(this.lastCoherence), txQueueBytes: txQ,
    }, this.busyHoldStatus(), this.txQueueStatus(), {
      pendingDgrams: this.pendingDgrams.length, pendingBeacons: this.pendingBeacons.length, heardCount: this.heard.size,
      inFlightSeq: this.inFlight ? this.inFlight.seq : null, inFlightRv: this.inFlight ? this.inFlight.rv : null,
      framesTx: this.framesTx, framesRx: this.framesRx, harqRepairsTx: this.harqRepairsTx, harqRepairsRx: this.harqRepairsRx,
      bytesTxApp: this.bytesTxApp, bytesRxApp: this.bytesRxApp, bytesTxWire: this.bytesTxWire,
      streamTxAcked: per((_sid, s) => s.txAckedOffset), streamTxQueued: per((_sid, s) => s.txBuf.length), streamTxUnacked: per(sid => this.streamTxUnackedBytes(sid)),
      capabilities: this.capabilities.slice(), peerCapabilities: this.peerCapabilities.slice(),
      beaconEnabled: this.beaconCfg.enabled, beaconGrid: this.beaconCfg.grid, beaconIntervalSec: this.beaconCfg.intervalSec,
      idCount: this.idTracker.idCount, idDueInSec: r1(this.idTracker.secondsUntilDue()), transmitting: this.ticking && Boolean(this.activeTx),
    });
  };

  E.isTxIdle = function () {
    return !this.inFlight && !this.retrySubframes.length && !this.pendingControl.length && !this.pendingDgrams.length && !this.pendingBeacons.length &&
      [...this.streams.values()].every(s => !s.txBuf.length);
  };

  E.allocSeq = function () {
    const s = this.nextSeq;
    this.nextSeq = (this.nextSeq + 1) & 0xFFFF;
    if (this.nextSeq === 0) this.nextSeq = 1;
    return s;
  };

  E.setInFlight = function (frame, gearId, extra) {
    extra = extra || {};
    const wire = L.packFrame(frame), now = this.now();
    let subs, totalRaw, rawD, finF;
    if (extra.subframes) {
      subs = extra.subframes.slice();
      totalRaw = subs.reduce((n, s) => n + s.rawData.length, 0);
      rawD = subs.length === 1 ? subs[0].rawData : new Uint8Array(0);
      finF = subs.length === 1 ? subs[subs.length - 1].wasFin : subs.some(s => s.wasFin);
    } else { subs = []; totalRaw = extra.rawPayloadLen || 0; rawD = new Uint8Array(0); finF = false; }
    this.inFlight = {seq: frame.seq, frame, wire, gearId, rv: 0, attempts: 0, lastTxTime: 0, rawPayloadLen: totalRaw, rawData: rawD, wasFin: finF,
      subframes: subs, nackReady: false, peerHasRv0: false, hadHarqNack: false, createdTime: now, blockedUntil: 0, blockedSince: 0, isProbe: false,
      retryTimeoutSec: this.ackTimeoutSec};
  };
  // The ACK wait before retrying: on a link the responder waits 30 % longer plus up to 20 %
  // random, so two stations that collided once never stay in lock-step (upstream 9b8c724).
  E.retryTimeout = function (dataLike, isProbe) {
    const base = this.ackTimeoutSec;
    if (!dataLike || isProbe || this.state !== "CONNECTED" || this.connectOriginator === "local") return base;
    return base + 0.30 * base + Math.random() * 0.20 * base;
  };

  // Policy: the narrow ceiling and no VOICE on HF data (see header).
  E.checkTxAllowed = function (gearId, streamId) {
    let reason = "";
    if (this.narrowLocked && !isNarrowGear(gearId)) reason = `Wide gear ${gearId} blocked: the narrow-only ceiling is locked (<=500 Hz).`;
    else if (streamId === STREAM.VOICE) reason = "The VOICE stream (a phone emission) is not sent on HF data.";
    if (reason) { this.regulatoryBlocks++; this.trace("[REGULATORY] " + reason); return false; }
    return true;
  };

  // Real radios: wait out the RX->TX turnaround guard after the last received burst
  // (backend.rxTurnaroundGuardSec, 0.68 s on upstream's sound-card backends, 0 on sim/UDP).
  E.waitTurnaroundGuard = async function () {
    const guard = Number(this.b("rxTurnaroundGuardSec")) || 0;
    if (guard <= 0 || this.lastRxBurstT <= 0) return !(this.txHold || this.stopping);
    const sleep = this.backend.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    for (;;) {
      if (this.txHold || this.stopping) return false;
      const rem = this.lastRxBurstT + guard - this.now();
      if (rem <= 0) return true;
      await sleep(Math.min(20, rem * 1000));
    }
  };

  // Frames that carry the session's own call (the MYCALL alias the peer dialled) in the burst
  // header too, so the peer's IR-HARQ NACKs find it (#123); all others carry the primary call.
  const SESSION_FRAMES = new Set(["DATA", "DATA_BURST", "SACK", "CONNECT", "CONN_ACK", "DISCONNECT", "STREAM_RESUME"]);
  // -> Promise<boolean sent>
  E.transmitWire = async function (wire, gearId, seqNum, rv, explicitId, label, carrierHz, streamId, gate, shortSack) {
    if (!isNarrowGear(gearId)) carrierHz = CARRIER;
    let sid = streamId;
    const lbl = String(label).toUpperCase();
    if (sid == null && wire.length >= 4 && (lbl === "DATA" || lbl === "DATA_BURST" || lbl === "DGRAM")) sid = wire[3];
    if (!this.checkTxAllowed(gearId, sid)) return false;
    if (this.txHold || this.stopping) return false;
    if (!(await this.waitTurnaroundGuard())) return false;
    const slot = Math.abs(carrierHz - CARRIER) > 1 ? ` @${carrierHz.toFixed(0)}Hz` : "";
    const wireLen = shortSack ? 12 : wire.length, what = shortSack ? "SHORT_SACK" + (shortSack.robust ? "(BPSK)" : "(QPSK)") : label;
    let res;
    this.activeTx = {label: lbl, seq: seqNum, gearId};
    const fullGate = () => {
      if (this.txHold || this.stopping) return false;
      if (gate && !gate()) return false;
      if (this.txHold || this.stopping) return false;
      // LBT-cleared sending starts: close any BUSY hold now, so its "held" time excludes the air time.
      if (gate || lbl === "DATA" || lbl === "DATA_BURST" || lbl === "CONNECT") this.trackBusyHold(this.now(), false);
      this.trace(`[TX] ${what} seq=${seqNum} gear=${gearId} rv=${rv}${slot} (${wireLen} B)`);
      this.emit("ptt", true);
      return true;
    };
    try {
      const req = {kind: "burst", wire, gearId, seqNum, rv, carrierHz, label: lbl, callsign: fmt(SESSION_FRAMES.has(lbl) ? this.sessionLocalAddr() : this.localAddr)};
      if (shortSack) req.shortSack = shortSack;
      res = await this.backend.transmit(req, fullGate);
    } finally { this.activeTx = null; }
    if (!res || !res.sent) { if (res && res.keyed) this.emit("ptt", false); return false; }
    this.emit("ptt", false);
    const aborted = this.accountTx(explicitId, res);
    if (!aborted) { this.bytesTxWire += wireLen; if (rv > 0) this.harqRepairsTx++; }
    this.emitStatus();
    return !aborted;
  };
  E.accountTx = function (explicitId, res) {
    if (!res.aborted) { this.framesTx++; this.idTracker.recordTx(explicitId); return false; }
    if (res.keyed) this.idTracker.recordTx(false);
    return true;
  };
  E.transmitBeacon = async function (bcn, gate) {
    const gear = bcn.narrow ? "G0" : "G1", carrier = bcn.narrow ? bcn.carrierHz : CARRIER;
    if (!this.checkTxAllowed(gear, null)) return false;
    if (this.txHold || this.stopping) return false;
    if (!(await this.waitTurnaroundGuard())) return false;
    let res;
    this.activeTx = {label: "BEACON", seq: bcn.seqNum, gearId: gear};
    const fullGate = () => {
      if (this.txHold || this.stopping) return false;
      if (gate && !gate()) return false;
      if (this.txHold || this.stopping) return false;
      if (gate) this.trackBusyHold(this.now(), false);
      this.trace(`[TX] BEACON seq=${bcn.seqNum} ${bcn.narrow ? "G0/500Hz" : "G1/Wide"} @${carrier.toFixed(0)}Hz grid=${bcn.grid || "-"} pwr=${bcn.pwrDbm}dBm`);
      this.emit("ptt", true);
      return true;
    };
    try {
      res = await this.backend.transmit({kind: "beacon", callsign: fmt(this.localAddr), narrow: bcn.narrow, grid: bcn.grid, pwrDbm: bcn.pwrDbm, caps: bcn.caps, seqNum: bcn.seqNum, carrierHz: carrier}, fullGate);
    } finally { this.activeTx = null; }
    if (!res || !res.sent) { if (res && res.keyed) this.emit("ptt", false); return false; }
    this.emit("ptt", false);
    const aborted = this.accountTx(true, res);
    this.emitStatus();
    return !aborted;
  };

  E.compressSubframe = function (sf) {
    const st = this.streams.get(sf.streamId);
    if (!st || st.compressible) return L.compressPayload(sf.rawData);
    return {bytes: sf.rawData, comp: L.COMP.NONE};
  };
  function canShareBurst(chosen, sid, epoch) {
    for (const sf of chosen) {
      if (sf.streamId === sid) { if (sf.epoch !== epoch) return false; }
      else if (SOLO_STREAMS.has(sf.streamId) || SOLO_STREAMS.has(sid)) return false;
    }
    return true;
  }
  const splitSf = (sf, maxRaw, urgent) => [
    {streamId: sf.streamId, streamOffset: sf.streamOffset, rawData: sf.rawData.slice(0, maxRaw), wasFin: false, urgent, epoch: sf.epoch},
    {streamId: sf.streamId, streamOffset: sf.streamOffset + maxRaw, rawData: sf.rawData.slice(maxRaw), wasFin: sf.wasFin, urgent, epoch: sf.epoch},
  ];
  E.dataFrame = function (sf, urgent) {
    const c = this.compressSubframe(sf);
    return {ftype: FT.DATA, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), streamId: sf.streamId, sessionId: this.sessionId,
      flags: L.makeFlags({comp: c.comp, fin: sf.wasFin, urgent, txEpoch: sf.epoch}), streamOffset: sf.streamOffset, payload: c.bytes};
  };
  E.takeChunk = function (st, maxRaw, urgent) {
    const raw = st.txBuf.slice(0, maxRaw);
    st.txBuf = st.txBuf.slice(raw.length);
    const fin = st.txClosed && !st.txBuf.length, off = st.txOffset;
    st.txOffset += raw.length; this.bytesTxApp += raw.length;
    return {streamId: st.streamId, streamOffset: off, rawData: raw, wasFin: fin, urgent, epoch: st.txEpoch};
  };

  // -> {frame, gearId, chosen} or null (_pick_next_data_frame)
  E.pickNextDataFrame = function () {
    if (this.state !== "CONNECTED" || !this.peerAddr) return null;
    const gear = this.acm.currentGear, maxRaw = gear.maxChunkBytes, maxSubs = Math.max(1, Math.min(L.MAX_BURST_SUBFRAMES, gear.maxSubframes));
    // 1. URGENT selective retry
    for (let idx = 0; idx < this.retrySubframes.length; idx++) {
      let sf = this.retrySubframes[idx];
      if (!sf.urgent) continue;
      this.retrySubframes.splice(idx, 1);
      if (sf.rawData.length > maxRaw) { const [head, tail] = splitSf(sf, maxRaw, true); this.retrySubframes.splice(idx, 0, tail); sf = head; }
      return {frame: this.dataFrame(sf, true), gearId: gear.gearId, chosen: [sf]};
    }
    // 2. URGENT live stream data
    const urgent = [...this.streams.values()].filter(s => s.urgent && s.txBuf.length).sort((a, b) => a.streamId - b.streamId);
    if (urgent.length) {
      const sf = this.takeChunk(urgent[0], maxRaw, true);
      return {frame: this.dataFrame(sf, true), gearId: gear.gearId, chosen: [sf]};
    }
    // 3. bulk + selective retries
    const chosen = [];
    while (chosen.length < maxSubs) {
      if (this.retrySubframes.length) {
        if (!canShareBurst(chosen, this.retrySubframes[0].streamId, this.retrySubframes[0].epoch)) break;
        const sf = this.retrySubframes.shift();
        if (sf.rawData.length > maxRaw) { const [head, tail] = splitSf(sf, maxRaw, sf.urgent); this.retrySubframes.unshift(tail); chosen.push(head); }
        else chosen.push(sf);
        continue;
      }
      const bulk = [...this.streams.values()].filter(s => !s.urgent && s.txBuf.length && canShareBurst(chosen, s.streamId, s.txEpoch)).sort((a, b) => a.streamId - b.streamId);
      if (!bulk.length) break;
      chosen.push(this.takeChunk(bulk[0], maxRaw, false));
    }
    if (!chosen.length) return null;
    if (chosen.length === 1) return {frame: this.dataFrame(chosen[0], chosen[0].urgent), gearId: gear.gearId, chosen};
    const subs = chosen.map(sf => { const c = this.compressSubframe(sf); return {streamId: sf.streamId, flags: L.makeFlags({comp: c.comp, fin: sf.wasFin, urgent: sf.urgent, txEpoch: sf.epoch}), streamOffset: sf.streamOffset, payload: c.bytes}; });
    const frame = {ftype: FT.DATA_BURST, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), streamId: chosen[0].streamId, sessionId: this.sessionId,
      flags: L.makeFlags(), subframes: subs};
    return {frame, gearId: gear.gearId, chosen};
  };

  E.rechunkInFlight = function (inf) {
    const subs = inf.subframes.slice();
    if (!subs.length) return null;
    if (this.recentRechunked.length >= 4) this.recentRechunked.shift();
    this.recentRechunked.push({seq: inf.seq, gearId: inf.gearId, subs: subs.slice()});
    this.retrySubframes = subs.concat(this.retrySubframes);
    this.inFlight = null;
    const nxt = this.pickNextDataFrame();
    if (!nxt) return null;
    this.setInFlight(nxt.frame, nxt.gearId, {subframes: nxt.chosen});
    return this.inFlight;
  };

  // subs less the acknowledged ranges [{streamId, epoch, from, to}] -> {subs, changed}
  function subtractAcked(subs, ranges) {
    const out = [];
    let changed = false;
    for (const sf of subs) {
      let off = sf.streamOffset, data = sf.rawData, fin = sf.wasFin, dropped = false;
      for (const r of ranges) {
        if (r.streamId !== sf.streamId || r.epoch !== sf.epoch) continue;
        const end = off + data.length;
        if (r.from <= off && r.to >= end) { dropped = changed = true; break; }
        if (r.from <= off && off < r.to && r.to < end) { data = data.slice(r.to - off); off = r.to; changed = true; }
        else if (off < r.from && r.from < end && end <= r.to) { data = data.slice(0, r.from - off); fin = false; changed = true; }
      }
      if (!dropped) out.push(Object.assign({}, sf, {streamOffset: off, rawData: data, wasFin: fin}));
    }
    return {subs: out, changed};
  }
  // v0.6.1-beta.3: the OK SACK of a burst already re-packed for a lower gear. Its bytes are not sent
  // again (a long narrow burst's SACK could else miss every retry). -> the gear it went out in, or null
  E.applyLateRechunkSack = function (ackSeq) {
    const i = this.recentRechunked.findIndex(r => r.seq === ackSeq);
    if (i < 0) return null;
    const [old] = this.recentRechunked.splice(i, 1), ranges = [];
    for (const sf of old.subs) {
      const st = this.streams.get(sf.streamId);
      if (!st || st.txEpoch !== sf.epoch) continue;
      const to = sf.streamOffset + sf.rawData.length;
      st.txAckedOffset = Math.max(st.txAckedOffset, to);
      ranges.push({streamId: sf.streamId, epoch: sf.epoch, from: sf.streamOffset, to});
    }
    if (!ranges.length) return old.gearId;
    this.retrySubframes = subtractAcked(this.retrySubframes, ranges).subs;
    if (this.inFlight && this.inFlight.subframes.length) {
      const rem = subtractAcked(this.inFlight.subframes, ranges);
      if (rem.changed) { this.inFlight = null; this.retrySubframes = rem.subs.concat(this.retrySubframes); }
    }
    this.consecutiveLinkTimeouts = 0;
    return old.gearId;
  };

  E.probeSilentPeer = function () {
    if (this.state !== "CONNECTED" || !this.peerAddr) return false;
    if (this.inFlight) return Boolean(this.inFlight.isProbe);
    if (this.now() - this.lastPeerRx < PEER_SILENT_PROBE_SEC) return false;
    if (this.retrySubframes.length || [...this.streams.values()].some(s => s.txBuf.length)) return false;
    const frame = {ftype: FT.DATA, src: this.sessionLocalAddr(), dst: this.peerAddr, seq: this.allocSeq(), streamId: STREAM.RAW_CQ, sessionId: this.sessionId,
      flags: L.makeFlags(), streamOffset: 0, payload: new Uint8Array(0)};
    this.setInFlight(frame, this.controlGear);
    this.inFlight.isProbe = true;
    this.trace(`[L2] ${fmt(this.peerAddr)} silent — probing before accepting other callers`);
    return true;
  };

  // ── the tick (_run_tick) ──
  E.tick = async function () {
    if (this.ticking) return;
    this.ticking = true;
    try { await this.runTick(); }
    catch (e) { this.trace("[ERR] L2 loop exception (recovered): " + (e && e.stack || e)); }
    finally { this.ticking = false; }
  };

  E.runTick = async function () {
    this.checkBusyContext();
    this.trackBusyHold(this.now(), this.isTxHeld());
    this.serviceTxQueue(this.now(), this.isTxHeld());
    this.serviceAbortRetries(this.now());
    if (this.txHold || this.stopping) return;

    // 2. periodic ID
    let now = this.now();
    // (active links only -- never key up for an ID while IDLE)
    if ((this.state === "CONNECTING" || this.state === "CONNECTED") && this.idTracker.idDuePeriodic() && now >= this.idRetryAfter &&
        !this.pendingControl.some(c => c.frame.ftype === FT.ID_FRAME)) this.sendStationId("", {isPeriodicId: true});

    // 3. control frames
    const ctrl = this.pendingControl.find(c => c.sessionBound || !this.isTxHeld());
    if (ctrl) {
      const frm = ctrl.frame;
      // a CONN_ACK from an alias of another base call does not identify this station
      const isId = frm.ftype === FT.CONN_ACK ? frm.src.callsign === this.localAddr.callsign : [FT.ID_FRAME, FT.DISCONNECT, FT.CONNECT, FT.CONN_BUSY].includes(frm.ftype);
      let passed = false, gone = false;
      const gate = () => {
        this.serviceTxQueue(this.now(), this.isTxHeld());
        if (!this.pendingControl.includes(ctrl)) { gone = true; return false; }
        if (this.stopping || this.txHold || (!ctrl.sessionBound && this.isTxHeld())) { gone = true; return false; }
        this.pendingControl.splice(this.pendingControl.indexOf(ctrl), 1);
        this.txEventSeq++; passed = true;
        return true;
      };
      const sent = await this.transmitWire(L.packFrame(frm), ctrl.gearId, frm.seq, 0, isId, L.FT_NAME[frm.ftype], ctrl.carrierHz, null, gate, ctrl.shortSack);
      const heldMid = !sent && !gone && (this.txHold || this.stopping);
      if (heldMid && passed && !this.stopping) { if (!this.pendingControl.includes(ctrl)) { this.pendingControl.unshift(ctrl); this.txEventSeq++; } }
      else if (!passed && !gone && !heldMid) { const i = this.pendingControl.indexOf(ctrl); if (i >= 0) { this.pendingControl.splice(i, 1); this.txEventSeq++; } }
      if (sent && frm.ftype === FT.SACK && ctrl.expectPeerFollowup) {
        const y = Number(this.b("postSackYieldSec")) || 0;
        if (y > 0) this.sackYieldUntil = this.now() + y;
      }
      if (!sent && frm.ftype === FT.ID_FRAME && !this.txHold) this.idRetryAfter = this.now() + 5.0;
      if ((frm.ftype === FT.DISCONNECT || ctrl.endsDisconnect) && !heldMid && (passed || !gone) && this.state === "DISCONNECTING") this.goIdle();
      return;
    }

    // 3b. dead-peer watchdog while the channel stays busy
    now = this.now();
    const wantsTx = (this.state === "CONNECTING" || this.state === "CONNECTED") &&
      ((this.inFlight && !this.inFlight.isProbe) || this.retrySubframes.length > 0 || [...this.streams.values()].some(s => s.txBuf.length));
    if (wantsTx && this.isTxHeld()) {
      if (this.busyTxWaitSince <= 0) this.busyTxWaitSince = now;
      const deadSec = Math.max(this.maxLinkTimeouts * this.ackTimeoutSec * 2.0, this.ackTimeoutSec * 3.0);
      if (now - this.busyTxWaitSince >= deadSec) {
        this.trace(`[WATCHDOG] Peer ${this.peerAddr ? fmt(this.peerAddr) : "peer"} unreachable while channel busy for ${(now - this.busyTxWaitSince).toFixed(1)}s — auto-disconnecting to IDLE`);
        this.endSessionAfterEot();
        this.lastDisconnectReason = "timeout";
        this.emitState();
        return;
      }
    } else this.busyTxWaitSince = 0;

    if (this.isTxHeld()) return;

    // 4. datagrams
    const dg = !this.inFlight && this.pendingDgrams.length && now >= this.pendingDgrams[0].readyAt ? this.pendingDgrams[0] : null;
    if (dg) {
      const kind = "DGRAM/" + portName(dg.frame.streamId), size = dg.frame.payload.length;
      let held = 0, started = false, deferred = false, t0 = this.now();
      const gate = () => {
        this.serviceTxQueue(this.now(), this.isTxHeld());
        if (!this.pendingDgrams.includes(dg)) { deferred = true; return false; }
        if (this.stopping || this.txHold || this.isTxHeld() || this.inFlight) { deferred = true; return false; }
        this.pendingDgrams.splice(this.pendingDgrams.indexOf(dg), 1);
        held = dg.heldSince != null ? this.now() - dg.heldSince : 0;
        this.activeTxItem = {kind, seq: dg.frame.seq, gear: dg.gearId, bytes: size, state: "sending", reason: "", heldSec: r1(held), expiresInSec: null};
        started = true; t0 = this.now();
        this.recordTxItem("sending", {kind, seq: dg.frame.seq, gear: dg.gearId, size, heldSec: held});
        this.emitStatus();
        return true;
      };
      let err = null, sent = false;
      try { sent = await this.transmitWire(L.packFrame(dg.frame), dg.gearId, dg.frame.seq, dg.rv, true, "DGRAM", dg.carrierHz, null, gate); }
      catch (e) { err = e; }
      finally { this.activeTxItem = null; }
      if (started) {
        const st = err ? "failed" : (sent ? "sent" : "canceled");
        const reason = err ? "TX error: " + err : (sent ? "" : (this.txHold ? "aborted by TX Hold" : (this.stopping ? "modem stopped" : "TX aborted")));
        this.recordTxItem(st, {kind, seq: dg.frame.seq, gear: dg.gearId, size, heldSec: held, durSec: this.now() - t0, reason});
        this.emitStatus();
      } else if (!deferred && !this.txHold && !this.stopping) {
        const i = this.pendingDgrams.indexOf(dg);
        if (i >= 0) {
          this.pendingDgrams.splice(i, 1);
          held = dg.heldSince != null ? this.now() - dg.heldSince : 0;
          this.recordTxItem("failed", {kind, seq: dg.frame.seq, gear: dg.gearId, size, heldSec: held, reason: err ? "TX error: " + err : "TX not allowed (regulatory)"});
          this.emitStatus();
        }
      }
      if (err) throw err;
      return;
    }

    // 4b. beacons
    let bcn = null, queued = false;
    if (!this.inFlight && this.pendingBeacons.length) { bcn = this.pendingBeacons[0]; queued = true; }
    else if (this.state === "IDLE" && this.acceptInboundConnects && !this.inFlight && this.beaconCfg.enabled && now >= this.beaconCfg.nextTx && !this.b("isRxActive")) {
      this.beaconCfg.nextTx = now + this.beaconCfg.intervalSec * (0.9 + 0.2 * Math.random());
      this.beaconSeq = (this.beaconSeq + 1) & 0xFF;
      bcn = {isBeacon: true, grid: this.beaconCfg.grid, pwrDbm: this.beaconCfg.pwrDbm, caps: this.beaconCfg.caps, seqNum: this.beaconSeq,
        narrow: this.beaconCfg.narrow, carrierHz: this.beaconCfg.carrierHz};
    }
    if (bcn) {
      const gearB = bcn.narrow ? "G0" : "G1";
      let held = 0, started = false, deferred = false, t0 = this.now();
      const gate = () => {
        this.serviceTxQueue(this.now(), this.isTxHeld());
        if (queued) {
          if (!this.pendingBeacons.includes(bcn)) { deferred = true; return false; }
          if (this.stopping || this.txHold || this.isTxHeld() || this.inFlight) { deferred = true; return false; }
          this.pendingBeacons.splice(this.pendingBeacons.indexOf(bcn), 1);
          held = bcn.heldSince != null ? this.now() - bcn.heldSince : 0;
          this.activeTxItem = {kind: "BEACON", seq: bcn.seqNum, gear: gearB, bytes: 0, state: "sending", reason: "", heldSec: r1(held), expiresInSec: null};
        } else if (this.stopping || this.txHold || this.b("isRxActive") || this.inFlight) { deferred = true; return false; }
        started = true; t0 = this.now();
        if (queued) { this.recordTxItem("sending", {kind: "BEACON", seq: bcn.seqNum, gear: gearB, size: 0, heldSec: held}); this.emitStatus(); }
        return true;
      };
      let err = null, sent = false;
      try { sent = await this.transmitBeacon(bcn, gate); } catch (e) { err = e; } finally { this.activeTxItem = null; }
      if (queued) {
        if (started) {
          const st = err ? "failed" : (sent ? "sent" : "canceled");
          const reason = err ? "TX error: " + err : (sent ? "" : (this.txHold ? "aborted by TX Hold" : (this.stopping ? "modem stopped" : "TX aborted")));
          this.recordTxItem(st, {kind: "BEACON", seq: bcn.seqNum, gear: gearB, size: 0, heldSec: held, durSec: this.now() - t0, reason});
          this.emitStatus();
        } else if (!deferred && !this.txHold && !this.stopping) {
          const i = this.pendingBeacons.indexOf(bcn);
          if (i >= 0) {
            this.pendingBeacons.splice(i, 1);
            held = bcn.heldSince != null ? this.now() - bcn.heldSince : 0;
            this.recordTxItem("failed", {kind: "BEACON", seq: bcn.seqNum, gear: gearB, size: 0, heldSec: held, reason: err ? "TX error: " + err : "TX not allowed (regulatory)"});
            this.emitStatus();
          }
        }
      }
      if (err) throw err;
      return;
    }

    // 5. reliable DATA / DATA_BURST, retransmit or time out the frame in flight
    let toTx = null;
    // After SACKing a mid-transfer burst the peer goes on sending: yield (postSackYieldSec).
    const yielding = this.sackYieldUntil > 0 && now < this.sackYieldUntil;
    if (!yielding && !this.inFlight) {
      const nxt = this.pickNextDataFrame();
      if (nxt) this.setInFlight(nxt.frame, nxt.gearId, {subframes: nxt.chosen});
    }
    if (this.inFlight) {
      let inf = this.inFlight;
      const isData = inf.frame.ftype === FT.DATA || inf.frame.ftype === FT.DATA_BURST;
      if ((inf.blockedUntil > 0 && now < inf.blockedUntil) || (yielding && isData)) { /* back-off after a blocked TX, or yielding */ }
      else if (inf.attempts === 0 || inf.nackReady || (now - inf.lastTxTime) >= inf.retryTimeoutSec) {
        const probeLimit = Math.min(PEER_PROBE_ATTEMPTS, this.maxHarqAttempts);
        const probeFailed = inf.isProbe && inf.attempts >= probeLimit;
        const dataLike = isData;
        // A cycle with no answer at all (no NACK, no RV0 heard) retries RV0+RV3 only.
        const attemptLimit = dataLike && !inf.isProbe && this.consecutiveLinkTimeouts > 0 && !inf.hadHarqNack && !inf.peerHasRv0
          ? Math.min(this.maxHarqAttempts, SILENT_CYCLE_HARQ_ATTEMPTS) : this.maxHarqAttempts;
        if (probeFailed || inf.attempts >= attemptLimit) {
          this.consecutiveLinkTimeouts++;
          const minGear = this.acm.ladder[this.acm.minIdx].gearId;
          // DATA gives up only after a cycle at the survival floor (#4); the final cycle jumps there.
          const atFloor = !dataLike || inf.gearId === minGear;
          if (probeFailed || (atFloor && this.consecutiveLinkTimeouts >= this.maxLinkTimeouts)) {
            this.trace(`[WATCHDOG] Peer ${this.peerAddr ? fmt(this.peerAddr) : "peer"} unresponsive after ${this.consecutiveLinkTimeouts} cycles (tried ${inf.gearId}) — auto-disconnecting to IDLE`);
            this.endSessionAfterEot();
            this.lastDisconnectReason = "timeout";
            this.emitState();
            return;
          }
          const finalCycle = this.consecutiveLinkTimeouts >= Math.max(0, this.maxLinkTimeouts - 1);
          let newGear;
          if (finalCycle) { this.acm.resetTo(minGear); newGear = minGear; }
          else newGear = this.acm.updateFromFeedback({acked: false});
          const freshSeq = () => { inf.rv = 0; inf.attempts = 0; inf.nackReady = false; inf.peerHasRv0 = false; inf.hadHarqNack = false;
            inf.frame.seq = this.allocSeq(); inf.seq = inf.frame.seq; inf.wire = L.packFrame(inf.frame); };
          if (dataLike) {
            const re = this.rechunkInFlight(inf);
            if (re) inf = re;
            else { inf.gearId = newGear; freshSeq(); }
          } else {
            inf.gearId = finalCycle ? minGear : this.controlGear;
            freshSeq();
          }
        } else if (inf.nackReady) inf.nackReady = false;
        else if (inf.attempts > 0 && dataLike) {
          if (!inf.peerHasRv0) inf.rv = inf.rv === 0 ? 3 : 0;
          else inf.rv = inf.rv >= 2 ? 3 : inf.rv + 1;
        }
        if (inf.isProbe && inf.attempts === probeLimit - 1) { inf.gearId = this.acm.ladder[this.acm.minIdx].gearId; inf.rv = 0; }
        inf.attempts++;
        inf.lastTxTime = now;
        inf.retryTimeoutSec = this.retryTimeout(dataLike, inf.isProbe);
        const isId = [FT.CONNECT, FT.DISCONNECT, FT.ID_FRAME].includes(inf.frame.ftype);
        toTx = [inf.wire, inf.gearId, inf.seq, inf.rv, isId, L.FT_NAME[inf.frame.ftype], this.sessionCarrierHz];
      }
    }
    if (toTx) {
      const sent = await this.transmitWire(toTx[0], toTx[1], toTx[2], toTx[3], toTx[4], toTx[5], toTx[6], null, null);
      const inf = this.inFlight;
      if (!sent && inf && inf.seq === toTx[2]) {
        if (this.txHold || this.stopping) inf.attempts = Math.max(0, inf.attempts - 1);
        else if (inf.frame.ftype === FT.CONNECT) this.goIdle();   // CONNECT not allowed: back to IDLE cleanly
        else {
          const nb = this.now();
          inf.attempts = Math.max(0, inf.attempts - 1);
          if (inf.blockedSince <= 0) inf.blockedSince = nb;
          inf.blockedUntil = nb + 0.5;
          if (nb - inf.blockedSince >= Math.max(this.maxLinkTimeouts * this.ackTimeoutSec * 2.0, 15.0)) {
            this.trace(`[REGULATORY] Session with ${this.peerAddr ? fmt(this.peerAddr) : "peer"} aborted: TX remained blocked for ${(nb - inf.blockedSince).toFixed(1)}s`);
            this.goIdle("regulatory_abort");
          }
        }
      } else if (inf && inf.seq === toTx[2]) {
        inf.blockedUntil = 0; inf.blockedSince = 0;
        inf.lastTxTime = this.now();   // the ACK timer runs from the end of our own burst
      }
    }
  };

  // ── replies ──
  // allowV2: may the answer name Phase B gears (default: a 500 Hz session with a peer that has them)
  E.replyAndRecGear = function (rx, useNarrow, wideReply, allowV2) {
    let est = rx.snrDb, evm = rx.evmDb;
    const tau = Number(rx.delaySpreadMs) || 0, coh = rx.dopplerCoherence == null ? 1.0 : Number(rx.dopplerCoherence);
    const heardNarrow = Boolean(rx.header && rx.header.narrow);
    if (useNarrow) {
      if (!heardNarrow) { est += NARROW_SNR_OFFSET_DB; evm -= NARROW_SNR_OFFSET_DB; }
      if (allowV2 == null ? this.narrowOnly && this.peerNarrowV2 : allowV2) return [est < 5.0 ? "G0" : "N1", recommendNarrowGearForSnr(est, evm, tau, true)];
      if (est < NARROW_EST_SNR_FOR_N1_DB) return ["G0", "G0"];
      return ["N1", recommendNarrowGearForSnr(est, evm, tau)];
    }
    if (heardNarrow) {
      // A 400-baud burst inside a wide session: below the N1 threshold hold G0; up to +10 dB narrow
      // SNR (or a delay spread past the wide equaliser's reach) bridge with 500 Hz N1; above it, wide.
      if (est < NARROW_EST_SNR_FOR_G1_DB || tau >= 2.25) {
        const n1 = this.acm.indexMap.N1;
        if (n1 != null && this.acm.minIdx <= n1 && n1 <= this.acm.maxIdx) {
          const heardN1 = Boolean(rx.header && rx.header.gearId === "N1");
          const nRec = recommendNarrowGearForSnr(est, evm, tau);
          if ((est >= NARROW_EST_SNR_FOR_N1_DB && nRec !== "G0") || (heardN1 && rx.payloadOk && est >= 5.0)) return ["N1", "N1"];
        }
        return ["G0", "G0"];
      }
      est -= NARROW_SNR_OFFSET_DB; evm += NARROW_SNR_OFFSET_DB;
    }
    return [wideReply, this.acm.recommendGearForSnr(est, evm, tau, coh)];
  };
  // A wide-session rec_gear of N1 means nothing to a peer without the N1 bridge: recommend G0.
  // A Phase B gear means nothing to a peer without FLAG_NARROW_V2: the legacy gear below it.
  const LEGACY_REC = {N0: "G0", N1H: "N1", N2H: "N2", N4: "N3", N5: "N3"};
  E.recGearForPeer = function (rec, useNarrow, allowV2) {
    if (rec === "N1" && !useNarrow && !this.narrowOnly && !this.peerWideN1Bridge) return "G0";
    if (!(allowV2 == null ? useNarrow && this.narrowOnly && this.peerNarrowV2 : allowV2) && LEGACY_REC[rec]) return LEGACY_REC[rec];
    return rec;
  };
  // A CONNECT again: our CONN_ACK was not heard (a louder caller), so the next goes one step more robust.
  E.stepDownConnAckGear = function (computed) {
    const prev = this.lastConnAckGear;
    if (prev == null) return computed;
    let g;
    if (this.narrowOnly) g = prev === "G0" || prev === "N0" ? "G0" : prev === "N1" ? (this.peerNarrowV2 ? "N0" : "G0") : "N1";
    else g = prev === "G0" || prev === "N1" ? "G0" : "N1";
    const bps = x => (ALL_GEARS[x] ? ALL_GEARS[x].netBps : 0);
    if (bps(computed) < bps(g)) g = computed;
    return this.acm.indexMap[g] != null && this.acm.indexMap[g] >= this.acm.minIdx ? g : this.acm.ladder[this.acm.minIdx].gearId;
  };
  // o: {ackSeq, ok, nextRv, rx, replyNarrow, carrierHz, sessionId, ackBitmap, subCount, forceRobust, expectPeerFollowup}
  E.sendSack = function (dst, o) {
    const rx = o.rx, useNarrow = o.replyNarrow == null ? this.narrowOnly : Boolean(o.replyNarrow);
    const heardNarrow = Boolean(rx.header && rx.header.narrow), g2 = this.acm.indexMap.G2;
    // The 0.56 s G2 SACK only when it is a positive ACK heard wide at +8 dB and our own TX toward
    // this peer is at G2+ (#39: never NACK at G2 over an asymmetric path).
    const fastOk = Boolean(o.ok) && !o.forceRobust && rx.snrDb >= 8.0 && g2 != null && this.acm.maxIdx >= g2 && this.acm.currentIdx >= g2 && !heardNarrow;
    const sessionId = (o.sessionId | 0) & 0xFFFF;
    const bound = sessionId !== 0 || (this.state === "CONNECTED" && addrEq(this.peerAddr, dst));
    const allowV2 = sessionId !== 0 && useNarrow && this.narrowOnly && this.peerNarrowV2;
    let [ackGear, recGear] = this.replyAndRecGear(rx, useNarrow, fastOk ? "G2" : this.controlGear, allowV2);
    recGear = this.recGearForPeer(recGear, useNarrow, allowV2);
    const now = this.now();
    const freshOutbound = this.outboundReportT != null && now - this.outboundReportT <= SACK_UPGRADE_MAX_REPORT_AGE_SEC &&
      (this.sackUpgradeBlockedT == null || this.outboundReportT > this.sackUpgradeBlockedT);
    if (bound && o.ok && !o.forceRobust && useNarrow && freshOutbound && ackGear === "N1") {
      // v0.6.1-beta.3: 500 Hz with headroom both ways: the SACK at N3 or N2 instead of N1.
      const out = this.acm.snrEwma, at = g => this.acm.indexMap[g] != null && this.acm.maxIdx >= this.acm.indexMap[g] && this.acm.currentIdx >= this.acm.indexMap[g];
      if (out != null) {
        if (rx.snrDb >= 17.5 && out >= 17.5 && recGear === "N3" && at("N3")) ackGear = "N3";
        else if (rx.snrDb >= 13.5 && out >= 13.5 && (recGear === "N2" || recGear === "N3") && at("N2")) ackGear = "N2";
      }
    } else if (bound && o.ok && !o.forceRobust && !useNarrow && freshOutbound) {
      // Asymmetric path: the burst came in weak (G0/N1), but the peer's reports say our own
      // outbound path holds G1+ (or N1): SACK at G1 (1.09 s) or N1 (2.7 s), not G0 (7.94 s).
      const outSnr = this.acm.snrEwma;
      if (outSnr != null && (ackGear === "G0" || ackGear === "N1")) {
        const outGear = this.acm.currentGear.gearId, outWide = !isNarrowGear(outGear);
        if ((Number(rx.delaySpreadMs) || 0) < 2.25 && outWide && outSnr >= 3.0) ackGear = this.controlGear;
        else if (ackGear === "G0" && outGear === "N1" && outSnr >= -1.5) ackGear = "N1";
      }
    } else if (o.forceRobust && heardNarrow && this.lastSentSack) {
      // Our previous SACK was lost: step strictly down and stop upgrading until a new report.
      const prev = String(this.lastSentSack.gearId || "");
      if (prev !== "G0") this.sackUpgradeBlockedT = now;
      const prevWide = prev !== "" && !isNarrowGear(prev), ackWide = !isNarrowGear(ackGear);
      if ((prevWide && ackWide) || prev === "N2" || prev === "N3") ackGear = rx.snrDb >= NARROW_EST_SNR_FOR_N1_DB ? "N1" : "G0";
      else if ((prev === "N1" && ackGear === "N1") || prev === "G0") ackGear = "G0";
    }
    const meta = {ackSeq: o.ackSeq | 0, ok: Boolean(o.ok), nextRv: o.nextRv | 0, subCount: o.subCount | 0, snr: r1(rx.snrDb), evm: r1(rx.evmDb), recGear};
    if (o.ackBitmap != null) meta.ackBitmap = o.ackBitmap & 0xFFFF;
    const sackSeq = this.allocSeq();
    const sack = {ftype: FT.SACK, src: this.sessionLocalAddr(), dst, seq: sackSeq, sessionId, flags: L.makeFlags({narrow: useNarrow}), meta};
    const carrierHz = o.carrierHz == null ? CARRIER : Number(o.carrierHz);
    // The Short-SACK (1.5 / 1.9 s instead of 4.3 s at N1). Lost again and again it steps down:
    // fast QPSK -> robust pi/2-BPSK -> a full SACK at G0; a NACK or a weak burst goes robust.
    let shortSack = null, steppedDown = false;
    if (allowV2 && (o.subCount | 0) <= 8 && (o.ackBitmap | 0) <= 0xFF) {
      const last = this.lastSentSack;
      if (o.forceRobust && last && (last.steppedDown || (last.shortRobust == null && last.gearId === "G0"))) ackGear = "G0";
      else {
        const robust = !o.ok || Boolean(o.forceRobust) || rx.snrDb < 6.5;
        steppedDown = Boolean(o.forceRobust);
        shortSack = {sessionId, ackSeq: o.ackSeq & 0xFFFF, ok: Boolean(o.ok), nextRv: o.nextRv & 3, subCount: o.subCount & 0x0F, ackBitmap: o.ackBitmap & 0xFF,
          recGear, snrDb: r1(rx.snrDb), evmDb: r1(rx.evmDb), robust};
        ackGear = robust ? "G0" : "N0";
      }
    }
    if (bound && sessionId !== 0) this.lastSentSack = {sackSeq, frame: sack, carrierHz, sessBound: bound, gearId: ackGear, shortRobust: shortSack ? shortSack.robust : null, steppedDown, retried: false};
    this.queueControl(sack, ackGear, carrierHz, bound, {expectPeerFollowup: bound && (!o.ok || Boolean(o.expectPeerFollowup)), shortSack});
  };
  // DATA from a peer we disconnected from within 2 min (our DISCONNECT collided in half duplex,
  // #39): answer with one rate-limited DISCONNECT so it stops retrying.
  E.maybeReplyStaleDisconnect = function (frame, rx) {
    if (this.state !== "IDLE" || this.txHold || !this.acceptInboundConnects || frame.sessionId === 0 || !this.lastDisconnected) return;
    const last = this.lastDisconnected, now = this.now();
    if (now - last.t > 120.0) { this.lastDisconnected = null; return; }
    if (fmt(frame.src) !== last.peer || frame.sessionId !== last.sid || now - this.staleDiscReplyT < 6.0) return;
    this.staleDiscReplyT = now;
    const narrow = Boolean((rx.header && rx.header.narrow) || this.narrowOnly || this.narrowLocked);
    const [gear] = this.replyAndRecGear(rx, narrow, this.controlGear, false);
    const slot = rx.header && rx.header.narrow ? Number(rx.carrierHz) : CARRIER;
    const disc = {ftype: FT.DISCONNECT, src: this.localAddr, dst: frame.src, seq: this.allocSeq(), sessionId: last.sid,
      flags: L.makeFlags({eotId: true, narrow}), meta: {id: `DE ${fmt(this.localAddr)} SK`}};
    this.trace(`[L2] Stale DATA from recently disconnected ${last.peer} (sid=0x${last.sid.toString(16).padStart(4, "0")}) — re-sending DISCONNECT (${gear})`);
    this.queueControl(disc, gear, slot, false, {isInterrogationReply: true});
  };

  // _deliver_stream_subframe_locked -> [[sid, off, chunk, fin]]
  E.deliverSubframe = function (o) {
    const key = o.seq + ":" + o.subIdx;
    if (this.rxDeliveredSeqs.has(key)) return [];
    let raw;
    try { raw = L.decompressPayload(o.payload, o.comp); } catch (_e) { return []; }
    this.rxDeliveredSeqs.set(key, true);
    if (this.rxDeliveredSeqs.size > 1024) { const keep = [...this.rxDeliveredSeqs.keys()].slice(-512); this.rxDeliveredSeqs = new Map(keep.map(k => [k, true])); }
    const st = this.streams.get(o.streamId) || this.openStream(o.streamId, {urgent: o.urgent});
    let off = o.streamOffset;
    const ep = o.txEpoch & 1;
    // A different epoch on an open stream: the sender aborted and restarted (its abort frame was
    // lost) — it flips only after the previous transfer was fully ACKed (we are closed then) or an abort.
    if (st.rxClosed || ep !== st.rxEpoch) {
      if (st.rxClosed && ep === st.rxEpoch) return [];
      st.rxOffset = 0; st.rxClosed = false; st.rxAborted = false; st.rxFinOffset = null; st.rxOoo.clear(); st.rxEpoch = ep;
      // data on ep proves the peer moved on: stop retrying an RX abort for ep
      this.unackedAborts = this.unackedAborts.filter(u => !(u.frame.streamId === o.streamId && u.frame.meta.side === "rx" && u.frame.meta.epoch === ep));
    }
    if (o.fin) { const end = off + raw.length; st.rxFinOffset = st.rxFinOffset == null ? end : Math.max(st.rxFinOffset, end); }
    const skip = st.rxOffset - off;
    if ((skip > 0 && skip < raw.length) || (skip === raw.length && raw.length > 0 && o.fin && !st.rxClosed)) { raw = raw.slice(skip); off = st.rxOffset; }
    if (off >= st.rxOffset && (raw.length || o.fin)) {
      if (!st.rxOoo.has(off) || raw.length > st.rxOoo.get(off).length) {
        const prevLen = st.rxOoo.has(off) ? st.rxOoo.get(off).length : 0;
        let total = 0; for (const v of st.rxOoo.values()) total += v.length;
        if (off === st.rxOffset || total - prevLen + raw.length <= MAX_RX_OOO_BYTES_PER_STREAM) st.rxOoo.set(off, raw);
        // already SACKed, so the sender will not resend it: make the loss visible
        else this.trace(`[L2] Stream #${o.streamId} out-of-order buffer full (${total} B, cap ${MAX_RX_OOO_BYTES_PER_STREAM} B): dropped ${raw.length} B at offset ${off} (expecting ${st.rxOffset})`);
      }
    }
    const delivered = [];
    while (st.rxOoo.has(st.rxOffset)) {
      const chunk = st.rxOoo.get(st.rxOffset); st.rxOoo.delete(st.rxOffset);
      const cur = st.rxOffset;
      st.rxOffset += chunk.length; this.bytesRxApp += chunk.length;
      for (const oldOff of [...st.rxOoo.keys()].filter(k => k < st.rxOffset)) {
        const rest = st.rxOoo.get(oldOff).slice(st.rxOffset - oldOff); st.rxOoo.delete(oldOff);
        if (rest.length > (st.rxOoo.get(st.rxOffset) || new Uint8Array(0)).length) st.rxOoo.set(st.rxOffset, rest);
      }
      const fin = st.rxFinOffset != null && st.rxOffset >= st.rxFinOffset;
      // a completed transfer is not an aborted one: its final burst again (our FIN SACK lost) gets a SACK
      if (fin) { st.rxClosed = true; st.rxAborted = false; st.rxFinOffset = null; }
      delivered.push([st.streamId, cur, chunk, fin]);
    }
    return delivered;
  };

  E.recordHeardAndSpot = function (srcCall, rx, ftypeName, o) {
    o = o || {};
    const nowUtc = new Date().toISOString().slice(0, 19) + "Z", dial = this.dial(), carrier = Number(rx.carrierHz);
    const rf = dial != null ? dial + carrier + Number(rx.cfoHz) : null;
    const heardNarrow = Boolean(rx.header && rx.header.narrow);
    const wideEst = heardNarrow ? rx.snrDb - NARROW_SNR_OFFSET_DB : rx.snrDb, wideEvm = heardNarrow ? rx.evmDb + NARROW_SNR_OFFSET_DB : rx.evmDb;
    const nEst = heardNarrow ? rx.snrDb : rx.snrDb + NARROW_SNR_OFFSET_DB, nEvm = heardNarrow ? rx.evmDb : rx.evmDb - NARROW_SNR_OFFSET_DB;
    const recWide = this.narrowOnly ? "G2" : this.acm.recommendGearForSnr(wideEst, wideEvm, rx.delaySpreadMs, rx.dopplerCoherence);
    const recNarrow = recommendNarrowGearForSnr(nEst, nEvm, rx.delaySpreadMs, true);
    const gearId = rx.header ? rx.header.gearId : "G0", key = String(srcCall).trim().toUpperCase();
    const prev = this.heard.get(key);
    this.heard.set(key, {callsign: key, lastSeenUtc: nowUtc, lastSeen: this.now(), snrDb: r2(rx.snrDb), evmDb: r2(rx.evmDb), cfoHz: r2(rx.cfoHz),
      carrierHz: r1(carrier), rfFreqHz: rf != null ? r1(rf) : null, gear: gearId, recWideGear: recWide, recNarrowGear: recNarrow,
      delaySpreadMs: r3(rx.delaySpreadMs), coherence: r3(rx.dopplerCoherence), grid: o.grid || (prev ? prev.grid : ""),
      pwrDbm: o.pwrDbm != null ? o.pwrDbm : (prev ? prev.pwrDbm : null), caps: o.caps || (prev ? prev.caps : 0), lastFtype: ftypeName,
      lastDst: o.dst || "", rxCount: prev ? prev.rxCount + 1 : 1, narrow: heardNarrow});
    const nowM = this.now();
    for (const [k, h] of this.heard) if (h.lastSeen < nowM - HEARD_TTL_SEC) this.heard.delete(k);
    while (this.heard.size > MAX_HEARD_STATIONS) {
      let oldest = null;
      for (const [k, h] of this.heard) if (!oldest || h.lastSeen < oldest[1]) oldest = [k, h.lastSeen];
      this.heard.delete(oldest[0]);
    }
    const spot = {tsUtc: nowUtc, rxCall: fmt(this.localAddr), src: key, dst: o.dst || "", ftype: ftypeName, streamId: o.streamId == null ? null : o.streamId,
      gear: gearId, mode: heardNarrow ? "OHF500" : "OHF2800", rfFreqHz: rf != null ? r1(rf) : null, dialFreqHz: dial != null ? r1(dial) : null,
      carrierHz: r1(carrier), cfoHz: r2(rx.cfoHz), snrDb: r2(rx.snrDb), evmDb: r2(rx.evmDb), delaySpreadMs: r3(rx.delaySpreadMs),
      coherence: r3(rx.dopplerCoherence), txGrid: o.grid || "", txPwrDbm: o.pwrDbm == null ? null : o.pwrDbm, caps: o.caps || 0};
    if (o.emitSpot !== false) this.emit("spotRx", spot);
    return spot;
  };

  // A SACK frame, or the one a Short-SACK stands for.
  E.handleSack = function (frame) {
    const m = frame.meta || {};
    const ackSeq = m.ackSeq == null ? -1 : m.ackSeq | 0, ok = Boolean(m.ok), nextRv = m.nextRv | 0, bm = m.ackBitmap | 0, subCount = m.subCount | 0;
    let recGear = m.recGear;
    if (typeof recGear === "string" && recGear && !VALID_GEAR_IDS.has(recGear.toUpperCase())) {
      this.trace(`[L2] Ignoring unparseable SACK rec_gear=${JSON.stringify(recGear)} from ${fmt(frame.src)}`);
      recGear = null;
    }
    // A report on a 500 Hz burst, put on the wide ladder's scale.
    const onWideScale = gear => !this.narrowOnly && isNarrowGear(gear)
      ? [m.snr == null ? null : Number(m.snr) - NARROW_SNR_OFFSET_DB, m.evm == null ? null : Number(m.evm) + NARROW_SNR_OFFSET_DB] : [m.snr, m.evm];
    let dgramAck = null, checkGear = null;
    const inf = this.inFlight, sessOk = this.sessionId === 0 || frame.sessionId === this.sessionId;
    const fromPeer = Boolean(this.peerAddr && addrEq(frame.src, this.peerAddr) && sessOk);
    if (fromPeer) this.unackedAborts = this.unackedAborts.filter(u => u.seq !== ackSeq);
    if (inf && inf.seq === ackSeq && fromPeer) {
      const [snr, evm] = onWideScale(inf.gearId);
      if (snr != null) this.outboundReportT = this.now();
      const ackOffsets = list => { for (const sf of list) { const st = this.streams.get(sf.streamId); if (st) st.txAckedOffset = Math.max(st.txAckedOffset, sf.streamOffset + sf.rawData.length); } };
      if (ok) {
        // A lone RV3 retry after a lost burst/SACK (no NACK) holds the gear like RV1 (#1).
        const rvUsed = inf.attempts > 1 && !inf.hadHarqNack && inf.rv === 3 ? 1 : inf.rv;
        if (inf.subframes.length) ackOffsets(inf.subframes);
        else if (inf.frame.ftype === FT.DATA) { const st = this.streams.get(inf.frame.streamId); if (st) st.txAckedOffset = Math.max(st.txAckedOffset, inf.frame.streamOffset + inf.rawPayloadLen); }
        this.inFlight = null; checkGear = inf.gearId;
        this.acm.updateFromFeedback({rxSnrDb: snr, rxEvmDb: evm, peerRecommendedGear: recGear, acked: true, rvUsed});
      } else if (inf.frame.ftype === FT.DATA_BURST && subCount === inf.subframes.length && bm !== 0) {
        const missing = [];
        let n = 0;
        inf.subframes.forEach((sf, i) => { if (bm & (1 << i)) { n++; ackOffsets([sf]); } else missing.push(sf); });
        if (missing.length) this.retrySubframes = missing.concat(this.retrySubframes);
        this.inFlight = null; checkGear = inf.gearId;
        this.trace(`[L2] Partial SACK seq=${ackSeq}: ${n}/${subCount} subframes ACKed, retrying ${missing.length} selectively`);
        this.acm.updateFromFeedback({rxSnrDb: snr, rxEvmDb: evm, peerRecommendedGear: recGear, acked: true, rvUsed: 1});
      } else {
        // IR-HARQ repair: send exactly the RV asked for (#1: a next_rv of 0 is not clamped to 1).
        inf.rv = Math.max(0, Math.min(3, nextRv));
        inf.peerHasRv0 = inf.rv >= 1; inf.hadHarqNack = true; inf.nackReady = true;
        if (snr != null) this.acm.updateFromFeedback({rxSnrDb: snr, rxEvmDb: evm, acked: true, rvUsed: 1});
      }
    } else if (ok && this.state === "CONNECTED" && fromPeer && this.recentRechunked.some(r => r.seq === ackSeq)) {
      const gear = this.applyLateRechunkSack(ackSeq), [snr, evm] = onWideScale(gear);
      if (snr != null) this.outboundReportT = this.now();
      checkGear = gear;
      this.acm.updateFromFeedback({rxSnrDb: snr, rxEvmDb: evm, peerRecommendedGear: recGear, acked: true, rvUsed: 1});
    } else if (this.recentAckReqDgrams.has(ackSeq)) {
      const d = this.recentAckReqDgrams.get(ackSeq); this.recentAckReqDgrams.delete(ackSeq);
      if (ok) checkGear = d.gearId;
      dgramAck = {src: fmt(frame.src), ackSeq, ok, snrDb: m.snr, evmDb: m.evm, recGear};
    } else if (this.state === "CONNECTED" && fromPeer && (m.snr != null || recGear != null)) {
      // Feedback on one of our control frames (a NACK on our SACK over an asymmetric path, #39):
      // apply it so later SACKs step down, and resend that SACK once.
      const last = this.lastSentSack && this.lastSentSack.sackSeq === ackSeq ? this.lastSentSack : null;
      const [snr, evm] = last ? onWideScale(last.gearId) : [m.snr, m.evm];
      if (last && snr != null) this.outboundReportT = this.now();
      this.acm.updateFromFeedback({rxSnrDb: snr, rxEvmDb: evm, peerRecommendedGear: recGear, acked: ok, rvUsed: ok ? 0 : 3});
      if (!ok && last && !last.retried) {
        last.retried = true;
        const retry = Object.assign({}, last.frame, {seq: this.allocSeq(), meta: Object.assign({}, last.frame.meta)});
        this.queueControl(retry, recGear === "G0" || (recGear === "N0" && this.peerNarrowV2 && this.narrowOnly) ? recGear : this.controlGear, last.carrierHz, last.sessBound);
      }
    }
    if (checkGear) this.recordTxQuality(m.evm, checkGear, fmt(frame.src), m.snr);
    if (dgramAck) this.emit("dgramAck", dgramAck);
    this.emitStatus();
  };

  // One decoded burst (an OhfModem "burst" event). Synchronous.
  E.handleRx = function (rx) {
    if (rx.detected) this.lastRxBurstT = this.now();
    if (!rx.detected || !rx.headerOk || !rx.header) {
      if (rx.detected) this.trace(`[RX] Hdr=FAIL | CFO=${rx.cfoHz >= 0 ? "+" : ""}${(rx.cfoHz || 0).toFixed(1)}Hz SNR=${(rx.snrDb || 0).toFixed(1)}dB`);
      return;
    }
    const h = rx.header;
    this.lastRxSnrDb = rx.snrDb; this.lastRxEvmDb = rx.evmDb; this.lastRxCfoHz = rx.cfoHz;
    this.lastDelaySpreadMs = rx.delaySpreadMs; this.lastCoherence = rx.dopplerCoherence;
    if (rx.humHz > 0) this.lastHumHz = rx.humHz;
    if (rx.harqCombined && rx.payloadOk) this.harqRepairsRx++;

    // A Compact Narrow Short-SACK (v0.6.1-beta.3): ours when session and slot match (that alone
    // proves the peer has Phase B, even if its CONN_ACK was lost); any other is overheard, logged.
    if (rx.shortSack) {
      const ss = rx.shortSack, desc = `(${ss.robust ? "BPSK" : "QPSK"}) @${rx.carrierHz.toFixed(0)}Hz sid=0x${ss.sessionId.toString(16).padStart(4, "0")} ack=${ss.ackSeq} ${ss.ok ? "OK" : "NACK rv=" + ss.nextRv} rec=${ss.recGear} | SNR=${rx.snrDb.toFixed(1)}dB`;
      if (this.state !== "CONNECTED" || !this.narrowOnly || !this.peerAddr || this.sessionId === 0 || ss.sessionId !== this.sessionId ||
          Math.abs(Number(rx.carrierHz) - this.sessionCarrierHz) > 150) { this.trace("[RX] SHORT_SACK overheard " + desc); return; }
      this.settleWidth(true);
      if (!this.peerNarrowV2) { this.peerNarrowV2 = true; this.acm.setExtendedNarrow(true); }
      this.framesRx++; this.lastPeerRx = this.now();
      const meta = {ackSeq: ss.ackSeq, ok: ss.ok, nextRv: ss.nextRv, subCount: ss.subCount, ackBitmap: ss.ackBitmap, recGear: ss.recGear};
      if (ss.snrDb != null) meta.snr = r1(ss.snrDb);
      if (ss.evmDb != null) meta.evm = r1(ss.evmDb);
      this.b("notifyPeerFrameDecoded");
      this.trace("[RX] SHORT_SACK " + desc);
      this.handleSack({ftype: FT.SACK, src: this.peerAddr, dst: this.sessionLocalAddr(), seq: ss.ackSeq, sessionId: ss.sessionId, flags: L.makeFlags({narrow: true}), meta});
      return;
    }

    // Case 0: header-only micro-beacon
    if (h.isBeacon && h.beacon) {
      this.framesRx++;
      const b = h.beacon;
      this.trace(`[RX] BEACON ${h.callsign} (${h.gearId} @${rx.carrierHz.toFixed(0)}Hz seq=${b.beaconSeq}) | grid=${b.grid || "-"} pwr=${b.pwrDbm}dBm | SNR=${rx.snrDb.toFixed(1)}dB`);
      const spot = this.recordHeardAndSpot(h.callsign, rx, "BEACON", {dst: "BEACON", grid: b.grid, pwrDbm: b.pwrDbm, caps: b.caps, streamId: STREAM.TELEMETRY});
      this.emit("beaconRx", Object.assign({}, spot, {beaconSeq: b.beaconSeq, capsNames: capsNames(b.caps)}));
      this.emitStatus();
      return;
    }

    // Case A: header OK, payload CRC failed: salvage a partial DATA_BURST, else NACK our peer
    if (!rx.payloadOk) {
      if (rx.rawDecoded && rx.rawDecoded.length) {
        const p = L.unpackPartialBurst(rx.rawDecoded);
        if (p && p.ackBitmap && p.subCount > 0 && p.frame.seq === h.seqNum) {
          const ph = p.frame, toUs = this.isAddressedToUs(ph.dst);
          const sessOk = this.sessionId === 0 || ph.sessionId === this.sessionId;
          if (toUs && this.state === "CONNECTED" && this.peerAddr && addrEq(ph.src, this.peerAddr) && sessOk) {
            if (h.callsign && !sameCall(h.callsign, fmt(ph.src))) this.peerL1Call = h.callsign;
            this.framesRx++; this.consecutiveLinkTimeouts = 0; this.lastPeerRx = this.now(); this.busyTxWaitSince = 0;
            const slot = this.sessionCarrierHz, sid = this.sessionId, delivered = [];
            for (const {index, sub} of p.subs) {
              const f = L.flagView(sub.flags);
              delivered.push(...this.deliverSubframe({seq: ph.seq, subIdx: index, streamId: sub.streamId, streamOffset: sub.streamOffset, payload: sub.payload,
                comp: f.comp, fin: f.fin, urgent: f.urgent, txEpoch: f.txEpoch}));
            }
            this.b("notifyPeerFrameDecoded");
            this.b("clearHarqEntry", h.callsign, h.seqNum);
            const allOk = p.subs.length === p.subCount;
            this.recordHeardAndSpot(fmt(ph.src), rx, "DATA_BURST", {dst: fmt(ph.dst), streamId: ph.streamId});
            this.trace(`[RX] DATA_BURST PARTIAL ${fmt(ph.src)}->${fmt(ph.dst)} (${h.gearId} seq=${ph.seq}) salvaged ${p.subs.length}/${p.subCount} -> selective SACK`);
            this.sendSack(ph.src, {ackSeq: ph.seq, ok: allOk, nextRv: 0, rx, carrierHz: slot, sessionId: sid, ackBitmap: p.ackBitmap, subCount: p.subCount});
            for (const d of delivered) this.emit("streamData", ...d);
            this.emitStatus();
            return;
          }
        }
      }
      this.recordHeardAndSpot(h.callsign, rx, "HDR_ONLY", {emitSpot: false});
      this.trace(`[RX] Hdr=OK (${h.callsign} ${h.gearId} seq=${h.seqNum} rv=${rx.rv}) | Pay=CRC_FAIL -> NACK next_rv=${rx.nextRvNeeded} | SNR=${rx.snrDb.toFixed(1)}dB`);
      const peer = this.state === "CONNECTED" ? this.peerAddr : null;
      if (peer && (sameCall(h.callsign, fmt(peer)) || (this.peerL1Call && sameCall(h.callsign, this.peerL1Call))))
        this.sendSack(peer, {ackSeq: h.seqNum, ok: false, nextRv: rx.nextRvNeeded, rx, carrierHz: this.sessionCarrierHz, sessionId: this.sessionId, ackBitmap: 0, subCount: 0});
      return;
    }

    // Case B: payload OK -> L2 frame
    let frame;
    try { frame = L.unpackFrame(rx.payload); } catch (_e) { return; }
    this.trace(`[RX] ${L.FT_NAME[frame.ftype]} ${fmt(frame.src)}->${fmt(frame.dst)} (${h.gearId} @${rx.carrierHz.toFixed(0)}Hz seq=${frame.seq} rv=${rx.rv}${rx.harqCombined ? ` HARQ(${rx.harqRvCount}RVs)` : ""}) | SNR=${rx.snrDb.toFixed(1)}dB EVM=${rx.evmDb.toFixed(1)}dB`);
    let grid = "", pwr = null;
    if (frame.ftype === FT.DGRAM && frame.streamId === STREAM.TELEMETRY && frame.payload.length) {
      try { const t = L.cborDecode(frame.payload); if (t && typeof t === "object") { grid = String(t.grid || "").trim(); if ("pwr_dbm" in t) pwr = t.pwr_dbm | 0; } } catch (_e) {}
    }
    const spot = this.recordHeardAndSpot(fmt(frame.src), rx, L.FT_NAME[frame.ftype], {dst: fmt(frame.dst), grid, pwrDbm: pwr, streamId: frame.streamId});
    const toUs = this.isAddressedToUs(frame.dst);
    this.emit("rxFrame", frame, rx, toUs);

    // the call this peer puts in its burst headers, if not its session call (an older gateway on a MYCALL alias)
    if (toUs && frame.ftype !== FT.DGRAM && (this.state === "CONNECTING" || this.state === "CONNECTED") && addrEq(frame.src, this.peerAddr) &&
        (this.sessionId === 0 || frame.sessionId === this.sessionId) && h.callsign && !sameCall(h.callsign, fmt(frame.src))) this.peerL1Call = h.callsign;

    if (frame.ftype === FT.DGRAM) {
      if (!toUs && !frame.dst.broadcast && !this.monitorDgrams) return;
      const now = this.now(), key = fmt(frame.src) + "|" + frame.seq;
      this.framesRx++;
      if (this.rxDgramDedup.size > 256) { const cut = now - this.dgramDedupTtlSec; for (const [k, t] of this.rxDgramDedup) if (t < cut) this.rxDgramDedup.delete(k); }
      const prevT = this.rxDgramDedup.get(key), dup = prevT != null && now - prevT <= this.dgramDedupTtlSec;
      this.rxDgramDedup.set(key, now);
      const ackReq = Boolean(frame.flags & L.FLAG.ACK_REQ);
      if (ackReq && !this.txHold && this.acceptInboundConnects && (toUs || (frame.dst.broadcast && this.autoAckAnycastDgrams))) {
        this.lastInterrogation = this.now();
        const forceN = h.narrow || this.narrowOnly || this.narrowLocked;
        this.sendSack(frame.src, {ackSeq: frame.seq, ok: true, nextRv: 0, rx, replyNarrow: forceN, carrierHz: rx.carrierHz});
      }
      if (!dup) {
        this.emit("dgramRx", {src: fmt(frame.src), dst: fmt(frame.dst), addressedToUs: toUs, broadcast: frame.dst.broadcast, streamId: frame.streamId,
          seq: frame.seq, gear: h.gearId, rv: rx.rv, harqCombined: rx.harqCombined, ackReq, snrDb: r2(rx.snrDb), evmDb: r2(rx.evmDb),
          cfoHz: r2(rx.cfoHz), carrierHz: r1(rx.carrierHz), rfFreqHz: spot.rfFreqHz, delaySpreadMs: r3(rx.delaySpreadMs),
          coherence: r3(rx.dopplerCoherence), tsUtc: spot.tsUtc, payload: frame.payload, narrow: h.narrow});
      }
      this.emitStatus();
      return;
    }

    if (!toUs && !frame.dst.broadcast) return;
    this.framesRx++;
    const sessMatches = this.sessionId === 0 || frame.sessionId === this.sessionId;
    const fromPeer = Boolean(this.peerAddr && addrEq(frame.src, this.peerAddr) && (frame.ftype === FT.CONNECT || sessMatches));
    if (fromPeer) { this.consecutiveLinkTimeouts = 0; this.lastPeerRx = this.now(); this.busyTxWaitSince = 0; this.b("notifyPeerFrameDecoded"); }

    if (frame.ftype === FT.ID_FRAME) { this.emitStatus(); return; }

    if (frame.ftype === FT.CONNECT) {
      if (!toUs || !this.acceptInboundConnects) return;
      if (this.txHold) { this.trace(`[TX-HOLD] Ignored inbound CONNECT from ${fmt(frame.src)} while TX Hold is ON`); return; }
      const rxSlot = h.narrow ? Number(rx.carrierHz) : CARRIER;
      const meta = frame.meta || {};
      if ((this.state === "CONNECTED" || this.state === "CONNECTING") && this.peerAddr && !addrEq(frame.src, this.peerAddr)) {
        if (this.probeSilentPeer()) { this.trace(`[L2] Deferred CONNECT from ${fmt(frame.src)}: probing silent peer ${fmt(this.peerAddr)}`); return; }
        this.trace(`[L2] Busy (${this.state} with ${fmt(this.peerAddr)}) — rejecting CONNECT from ${fmt(frame.src)} with CONN_BUSY`);
        const ck = fmt(frame.src), nb = this.now();
        if (nb - (this.busyReplySent.get(ck) == null ? -1e9 : this.busyReplySent.get(ck)) >= CONN_BUSY_COOLDOWN_SEC) {
          this.busyReplySent.set(ck, nb);
          if (this.busyReplySent.size > 64) for (const [k, t] of this.busyReplySent) if (t < nb - 60) this.busyReplySent.delete(k);
          const forceN = h.narrow || this.narrowOnly || this.narrowLocked;
          this.lastInterrogation = nb;
          const [busyGear] = this.replyAndRecGear(rx, forceN, this.controlGear, false);
          const bf = {ftype: FT.CONN_BUSY, src: frame.dst, dst: frame.src, seq: this.allocSeq(), sessionId: frame.sessionId,
            flags: L.makeFlags({eotId: true, narrow: forceN}), meta: {ack_seq: frame.seq, reason: "busy", peer: fmt(this.peerAddr)}};
          this.queueControl(bf, busyGear, rxSlot, false);
        }
        return;
      }
      const dupConnect = this.state === "CONNECTED" && this.peerAddr && addrEq(frame.src, this.peerAddr) &&
        ((frame.sessionId !== 0 && frame.sessionId === this.sessionId) || (frame.sessionId === 0 && this.lastConnectSeq === frame.seq));
      if (!dupConnect) this.restoreBaseNarrowMode();
      if (this.narrowOnly || this.narrowLocked || (frame.flags & L.FLAG.NARROW) || (h.narrow && Math.abs(rxSlot - CARRIER) > 50)) {
        if (!this.narrowOnly) this.forceNarrowSession();
      }
      if (!dupConnect) {
        const crossed = this.state === "CONNECTING" && addrEq(frame.src, this.peerAddr) ? this.sessionId : 0;
        this.resetSessionState();
        this.sessionId = frame.sessionId !== 0 ? frame.sessionId : randInt(1, 0xFFFF);
        if (crossed) this.sessionId = Math.min(this.sessionId, crossed);
        this.lastDisconnectReason = "";
      }
      this.b("notifyPeerFrameDecoded");
      this.lastInterrogation = this.now(); this.lastPeerRx = this.lastInterrogation;
      this.peerL1Call = h.callsign && !sameCall(h.callsign, fmt(frame.src)) ? h.callsign : null;
      this.peerAddr = frame.src; this.activeCalledAddr = frame.dst; this.connectOriginator = "remote";
      this.sessionCarrierHz = rxSlot; this.lastConnectSeq = frame.seq; this.state = "CONNECTED";
      this.peerCapabilities = peerCapsWithFlags(frame);
      this.peerWideN1Bridge = Boolean(frame.flags & FLAG_WIDE_N1_BRIDGE);
      this.peerNarrowV2 = Boolean(frame.flags & FLAG_NARROW_V2);
      if (this.narrowOnly) this.acm.setExtendedNarrow(this.peerNarrowV2);
      let [replyGear, recGear] = this.replyAndRecGear(rx, this.narrowOnly, this.controlGear);
      if (dupConnect) {
        replyGear = this.stepDownConnAckGear(replyGear);
        this.pendingControl = this.pendingControl.filter(c => !(c.frame.ftype === FT.CONN_ACK && c.frame.sessionId === this.sessionId));
      }
      this.lastConnAckGear = replyGear;
      this.acm.updateFromFeedback({peerRecommendedGear: recGear, acked: true, rvUsed: 0});
      const reply = {ftype: FT.CONN_ACK, src: this.sessionLocalAddr(), dst: frame.src, seq: this.allocSeq(), sessionId: this.sessionId,
        flags: L.makeFlags({eotId: true, narrow: this.narrowOnly}) | LINK_FLAGS,
        meta: {ack_seq: frame.seq, snr: pyRoundInt(rx.snrDb), evm: pyRoundInt(rx.evmDb), rec_gear: this.recGearForPeer(recGear, this.narrowOnly),
          comp: L.SUPPORTED_COMP.slice(), caps: this.capabilities.slice()}};
      this.queueControl(reply, replyGear, this.sessionCarrierHz, true);
      this.emitState();
      return;
    }

    if (frame.ftype === FT.CONN_BUSY) {
      if (!toUs) return;
      const meta = frame.meta || {};
      const sessOk = this.sessionId === 0 || frame.sessionId === this.sessionId;
      const seqOk = !this.inFlight || meta.ack_seq === this.inFlight.seq || (this.sessionId !== 0 && frame.sessionId === this.sessionId);
      if (this.state === "CONNECTING" && this.peerAddr && addrEq(frame.src, this.peerAddr) && sessOk && seqOk) {
        const reason = String(meta.reason || "busy"), bp = String(meta.peer || "");
        this.trace(`[L2] ${fmt(frame.src)} rejected CONNECT (${reason}${bp ? " with " + bp : ""}) — returning to IDLE`);
        this.goIdle(reason);
      }
      return;
    }

    if (frame.ftype === FT.CONN_ACK) {
      if (!toUs) return;
      const meta = frame.meta || {};
      const fromIt = Boolean(this.peerAddr && addrEq(frame.src, this.peerAddr));
      const initial = this.state === "CONNECTING" && fromIt && Boolean(this.inFlight) &&
        (meta.ack_seq === this.inFlight.seq || (this.sessionId !== 0 && frame.sessionId === this.sessionId));
      // #110: the link is up already by the peer's DATA; its late CONN_ACK still tells what it can
      const late = !initial && this.state === "CONNECTED" && !this.connAckReceived && this.connectOriginator === "local" && fromIt &&
        this.sessionId !== 0 && frame.sessionId === this.sessionId;
      if (initial || late) {
        this.connAckReceived = true;
        if (initial) {
          if (frame.sessionId !== 0) this.sessionId = frame.sessionId;
          this.inFlight = null; this.state = "CONNECTED";
        }
        this.settleWidth(Boolean(frame.flags & L.FLAG.NARROW));
        if ((frame.flags & L.FLAG.NARROW) && !this.narrowOnly) this.forceNarrowSession();
        this.peerCapabilities = peerCapsWithFlags(frame);
        this.peerWideN1Bridge = Boolean(frame.flags & FLAG_WIDE_N1_BRIDGE);
        this.peerNarrowV2 = Boolean(frame.flags & FLAG_NARROW_V2);
        if (this.narrowOnly) this.acm.setExtendedNarrow(this.peerNarrowV2);
        if (meta.snr != null) this.outboundReportT = this.now();
        this.acm.updateFromFeedback({rxSnrDb: meta.snr, rxEvmDb: meta.evm, peerRecommendedGear: meta.rec_gear, acked: true, rvUsed: 0});
        // the wide ACM steps up on the 2nd clean report; the narrow one has jumped already
        if (meta.rec_gear && !this.narrowOnly) this.acm.updateFromFeedback({peerRecommendedGear: meta.rec_gear, acked: true, rvUsed: 0});
        if (initial) this.emitState(); else this.emitStatus();
      }
      return;
    }

    if (frame.ftype === FT.DISCONNECT) {
      if (!toUs) return;
      const sessOk = this.sessionId === 0 || frame.sessionId === this.sessionId;
      if (this.state === "IDLE" || !this.peerAddr || !addrEq(frame.src, this.peerAddr) || !sessOk) {
        this.trace(`[L2] Ignored DISCONNECT from ${fmt(frame.src)} (sid=0x${frame.sessionId.toString(16)}, active=0x${this.sessionId.toString(16)})`);
        return;
      }
      this.endSessionAfterEot();
      this.lastDisconnectReason = "peer_disconnect";
      this.emitState();
      return;
    }

    if (frame.ftype === FT.STREAM_RESUME) {
      if (!toUs) return;
      const meta = frame.meta || {};
      const rxOff = Math.max(0, meta.rx_offset | 0), isAbort = Boolean(meta.abort);
      const peerSide = String(meta.side == null ? "" : meta.side).trim().toLowerCase();
      const peerEpoch = Number.isInteger(meta.epoch) ? meta.epoch & 1 : null;
      const sessOk = this.sessionId === 0 || frame.sessionId === this.sessionId;
      if (this.state !== "CONNECTED" || !this.peerAddr || !addrEq(frame.src, this.peerAddr) || !sessOk) return;
      const st = this.getOrCreateStream(frame.streamId), sid = frame.streamId;
      const pendingTx = isAbort ? this.pendingTxAbort(sid) : null;
      let local = null;
      if (isAbort && this.peerAbortSeqs.some(([a, q]) => a === sid && q === frame.seq)) {
        local = DUPLICATE_ABORT;                    // a re-send of an abort already applied (our SACK lost)
      } else if (isAbort && peerSide === "tx" && peerEpoch != null && !st.rxClosed && st.rxEpoch === peerEpoch && (st.rxOffset > 0 || st.rxOoo.size)) {
        this.rememberPeerAbort(sid, frame.seq);     // already receiving its next transfer: never wipe it
        local = DUPLICATE_ABORT;
      } else if (isAbort && peerSide === "tx" && peerEpoch != null &&
                 ((st.rxClosed && st.rxEpoch === (peerEpoch ^ 1)) || (!st.rxClosed && st.rxEpoch === peerEpoch))) {
        this.rememberPeerAbort(sid, frame.seq);     // nothing to reset (completed or aborted already, or nothing came yet)
        local = "rx";
      } else if (isAbort && peerSide !== "tx" && pendingTx) {
        // the peer has not seen our newer TX abort: send it again instead of wiping new data
        if (!this.pendingControl.some(p => p.frame.seq === pendingTx.seq)) this.queueControl(pendingTx.frame, this.controlGear, this.sessionCarrierHz, true);
        this.rememberPeerAbort(sid, frame.seq);
        local = DUPLICATE_ABORT;
      } else if (isAbort && peerSide === "tx") {
        this.rememberPeerAbort(sid, frame.seq);
        st.rxOffset = 0; st.rxFinOffset = null; st.rxOoo.clear(); st.rxClosed = true; st.rxAborted = true;
        if (peerEpoch != null) st.rxEpoch = peerEpoch ^ 1;   // only its next epoch is taken (late data of the aborted file dropped)
        local = "rx";
      } else {
        st.txOffset = rxOff; st.txAckedOffset = rxOff; st.txBuf = new Uint8Array(0);
        if (isAbort) {
          // the peer aborted its incoming transfer: restart on the epoch it takes now
          this.rememberPeerAbort(sid, frame.seq);
          st.txClosed = false;
          st.txEpoch = peerEpoch != null ? peerEpoch : ((st.txEpoch & 1) ^ 1);
          this.purgeStreamTx(sid);
          local = "tx";
        } else this.retrySubframes = this.retrySubframes.filter(s => s.streamId !== sid);
      }
      if (local === DUPLICATE_ABORT) this.trace(`[L2] Ignored duplicate stream #${sid} abort from ${fmt(frame.src)} (already applied)`);
      else if (local) {
        this.trace(`[L2] Peer ${fmt(frame.src)} aborted ${local === "tx" ? "outgoing" : "incoming"} stream #${sid}`);
        this.emit("streamAbort", sid, local, "peer");
        this.emitStatus();
      } else this.emit("streamResumeReq", sid, rxOff);
      this.sendSack(frame.src, {ackSeq: frame.seq, ok: true, nextRv: 0, rx, carrierHz: this.sessionCarrierHz, sessionId: this.sessionId});
      return;
    }

    if (frame.ftype === FT.SACK) {
      if (!toUs) return;
      // on the wire the flag follows rec_gear, and N1 is recommended on both widths
      if (fromPeer && frame.meta && frame.meta.recGear !== "N1") this.settleWidth(Boolean(frame.flags & L.FLAG.NARROW));
      this.handleSack(frame);
      return;
    }

    if (frame.ftype === FT.DATA || frame.ftype === FT.DATA_BURST) {
      if (!toUs) return;
      const sessOk = this.sessionId === 0 || frame.sessionId === this.sessionId;
      // #110: DATA of our session while still CONNECTING: the peer took the call, its CONN_ACK was lost
      const promote = this.state === "CONNECTING" && this.peerAddr && addrEq(frame.src, this.peerAddr) && this.sessionId !== 0 && frame.sessionId === this.sessionId;
      if (!promote && (this.state !== "CONNECTED" || !this.peerAddr || !addrEq(frame.src, this.peerAddr) || !sessOk)) { this.maybeReplyStaleDisconnect(frame, rx); return; }
      if (promote) {
        this.inFlight = null; this.state = "CONNECTED";
        // The burst's own width decides; upstream reads flag 0x80, which on DATA is the transfer epoch.
        // G0 and N1 are on both ladders: 500 Hz for now, settleWidth corrects it.
        if (h.narrow && !this.narrowOnly) { this.forceNarrowSession(); this.widthGuessed = h.gearId === "G0" || h.gearId === "N1"; }
        this.trace(`[L2] Link up with ${fmt(frame.src)} on its ${L.FT_NAME[frame.ftype]} (sid=0x${this.sessionId.toString(16).padStart(4, "0")}): the CONN_ACK was missed`);
        this.emitState();
      }
      if (h.gearId !== "G0" && h.gearId !== "N1") this.settleWidth(Boolean(h.narrow));
      // The same seq again: our SACK was lost. Answer it robustly; a lost fast G2 SACK before any
      // report drops our own gear back to the control gear.
      const isDup = this.lastDataAckSeq === frame.seq;
      if (isDup && this.lastSentSack && ["G2", "N2", "N3"].includes(this.lastSentSack.gearId) && this.acm.snrEwma == null && this.controlGear in this.acm.indexMap)
        this.acm.currentIdx = Math.max(this.acm.minIdx, Math.min(this.acm.maxIdx, this.acm.indexMap[this.controlGear]));
      // v0.5.3: still sending on an epoch we aborted (our abort lost or collided): the abort
      // again instead of a SACK; a DATA_BURST's other streams are SACKed as ever
      const onAborted = (sid, epoch) => { const a = this.streams.get(sid); return a && a.rxClosed && a.rxAborted && (epoch & 1) === (a.rxEpoch & 1) ? a : null; };
      let hasAbortedSub = false;
      if (frame.ftype === FT.DATA) {
        const a = onAborted(frame.streamId, L.flagView(frame.flags).txEpoch);
        if (a) { this.sackYieldUntil = 0; this.queueRxAbortReply(frame.streamId, (a.rxEpoch & 1) ^ 1); return; }
      } else {
        const aborted = new Map();
        let others = 0;
        for (const sf of frame.subframes) {
          const a = onAborted(sf.streamId, L.flagView(sf.flags).txEpoch);
          if (a) { if (!aborted.has(sf.streamId)) aborted.set(sf.streamId, (a.rxEpoch & 1) ^ 1); }
          else others++;
        }
        if (aborted.size && !others) {
          this.sackYieldUntil = 0;
          for (const [sid, ep] of aborted) this.queueRxAbortReply(sid, ep);
          return;
        }
        hasAbortedSub = aborted.size > 0;
        for (const [sid, ep] of aborted) this.queueRxAbortReply(sid, ep);
      }
      this.lastDataAckSeq = frame.seq;
      const delivered = [];
      if (frame.ftype === FT.DATA) {
        const ff = L.flagView(frame.flags);
        this.sendSack(frame.src, {ackSeq: frame.seq, ok: true, nextRv: 0, rx, carrierHz: this.sessionCarrierHz, sessionId: this.sessionId,
          forceRobust: isDup, expectPeerFollowup: !ff.urgent && !ff.fin});
        const f = L.flagView(frame.flags);
        delivered.push(...this.deliverSubframe({seq: frame.seq, subIdx: -1, streamId: frame.streamId, streamOffset: frame.streamOffset, payload: frame.payload,
          comp: f.comp, fin: f.fin, urgent: f.urgent, txEpoch: f.txEpoch}));
      } else {
        const n = frame.subframes.length;
        const anyFin = frame.subframes.some(sf => L.flagView(sf.flags).fin);
        this.sendSack(frame.src, {ackSeq: frame.seq, ok: true, nextRv: 0, rx, carrierHz: this.sessionCarrierHz, sessionId: this.sessionId,
          ackBitmap: n > 0 ? (1 << n) - 1 : 0, subCount: n, forceRobust: isDup, expectPeerFollowup: !anyFin && !hasAbortedSub});
        if (anyFin || hasAbortedSub) this.sackYieldUntil = 0;
        frame.subframes.forEach((sf, i) => {
          const f = L.flagView(sf.flags);
          delivered.push(...this.deliverSubframe({seq: frame.seq, subIdx: i, streamId: sf.streamId, streamOffset: sf.streamOffset, payload: sf.payload,
            comp: f.comp, fin: f.fin, urgent: f.urgent, txEpoch: f.txEpoch}));
        });
      }
      for (const d of delivered) this.emit("streamData", ...d);
      this.emitStatus();
    }
  };

  const CAPS = [[0x01, "QRP"], [0x02, "POTA"], [0x04, "SOTA"], [0x08, "IGATE"], [0x10, "BBS"], [0x20, "WINLINK"], [0x40, "WIDE"], [0x80, "SPOTTER"]];
  function capsNames(caps) { return CAPS.filter(([b]) => caps & b).map(([, n]) => n); }

  // the upstream state this port follows (the page's REPORT names it)
  const UPSTREAM_COMMIT = "81e3dcf2e1aeaa5a94e035cf4cfb29cee7291873";   // v0.6.1-beta.4
  return {UPSTREAM_COMMIT, Engine, Acm, IdTracker, TxQuality, GEAR_LADDER, NARROW_GEAR_LADDER, NARROW_GEAR_LADDER_LEGACY, ALL_GEARS, isNarrowGear, recommendNarrowGearForSnr,
    capsNames, CAPS, NARROW_SNR_OFFSET_DB, CLEAN_EVM_DB, addrEq, CAP_STREAM_ABORT, FLAG_STREAM_ABORT_CAP, CAP_NARROW_V2, FLAG_NARROW_V2,
    effectiveBusyExcludeBand, OHFD_GUARD_BAND_HZ};
}));
