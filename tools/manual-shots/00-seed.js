// A demo contest log in the HEADLESS profile only, so the QRPLog pictures are
// not empty. Written straight into IndexedDB through LogDB -- no QSO is entered
// through the form, because Enter in the form sends macros on the air.
// Idempotent: does nothing when the demo log already exists.
const QSOS = [
  ['DL1ABC', 'CW', 7012300, '599', '599', '001'],
  ['OM3XYZ', 'CW', 7015100, '599', '599', '014'],
  ['G4AAA', 'CW', 7021800, '599', '579', '007'],
  ['SP9KDA', 'RTTY', 7042500, '599', '599', '023'],
  ['HA5BB', 'RTTY', 7043100, '599', '599', '011'],
  ['F5ZZZ', 'CW', 14021000, '599', '599', '041'],
  ['EA3QQ', 'CW', 14023500, '599', '559', '009'],
  ['W1AW', 'CW', 14025000, '599', '599', '102'],
  ['JA1XYZ', 'RTTY', 14083000, '599', '599', '056'],
  ['VK2ABC', 'CW', 14010500, '599', '449', '003'],
  ['OK1KHL', 'CW', 7030500, '599', '599', '088'],
  ['S51AA', 'RTTY', 7045000, '599', '599', '019'],
];

module.exports = [{
  name: 'seed-demo-log', url: '/log', wait: 8000, noShot: true,
  prepare: async (page) => {
    const r = await page.evaluate(async (QSOS) => {
      const logs = await LogDB.getLogs();
      if (logs.some(l => l.contestName === 'DEMO CONTEST')) return 'exists';
      const log = await LogDB.createLog({ contestName: 'DEMO CONTEST', stationCall: 'OK1HRA', defaultExchange: 'NR', myLocator: 'JO70', startQsoNumber: 1 });
      let t = Date.UTC(2026, 11, 6, 14, 2, 0);
      let nr = 1;
      for (const [call, mode, hz, s, rcv, exch] of QSOS) {
        const d = new Date(t);
        const iso = d.toISOString();
        const qso = {
          logId: log.id, qsoNumber: nr, qsoDateUtc: iso.slice(0, 10), timeOnUtc: iso.slice(11, 16),
          timestampUtc: iso, call, rstSent: s, rstReceived: rcv, exchangeReceived: exch,
          exchangeSent: String(nr).padStart(3, '0'), serialSent: nr, frequencyHz: hz,
          frequencyDisplay: (hz / 1000).toFixed(2), mode, trx: 'TRX1',
          dxcc: window.DXCC ? DXCC.forQso({ call }, 'JO70') : null, locatorReceived: '', bandClass: 'HF', note: '',
        };
        await LogDB.addQso(qso);
        nr++; t += 97000 + nr * 13000;
      }
      log.nextQsoNumber = nr;
      await LogDB.updateLog(log);
      await LogDB.setSetting('activeLogId', log.id);
      return 'seeded ' + log.id;
    }, QSOS);
    console.log('  ', r);
  },
}];
