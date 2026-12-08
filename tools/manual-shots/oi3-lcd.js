// The OI3's 16x2 LCD, menu item 26 "RPI", drawn offline from the same glyphs
// the firmware loads (oi3/rpi_status.ino) and a 5x7 ASCII font -- the OI3 is
// not something a browser can photograph. Rows are given as arrays of
// characters; custom glyphs are named: {bars3} {bars2} {bars1} {bars0}
// {lock} {unlock} {ap} {heart}.
const FONT = require('./lcd-font5x7.json').glyphs;
const CUSTOM = {
  bars0: [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x15, 0x00],
  bars1: [0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x15, 0x00],
  bars2: [0x00, 0x00, 0x00, 0x04, 0x04, 0x14, 0x15, 0x00],
  bars3: [0x01, 0x01, 0x01, 0x05, 0x05, 0x15, 0x15, 0x00],
  lock: [0x0E, 0x11, 0x11, 0x1F, 0x1B, 0x1B, 0x1F, 0x00],
  unlock: [0x0E, 0x11, 0x10, 0x10, 0x1F, 0x11, 0x1F, 0x00],
  ap: [0x15, 0x0E, 0x04, 0x04, 0x0A, 0x0A, 0x11, 0x00],
  heart: [0x00, 0x0A, 0x1F, 0x1F, 0x0E, 0x04, 0x00, 0x00],
};

// "{bars3}-62 Domov {lock}" -> 16 cells
function cells(row) {
  const out = [];
  const re = /\{(\w+)\}|([\s\S])/g; let m;
  while ((m = re.exec(row))) out.push(m[1] ? CUSTOM[m[1]] : (FONT[m[2]] || FONT[' ']));
  while (out.length < 16) out.push(FONT[' ']);
  return out.slice(0, 16);
}

const P = 4, GAP = 1, CW = 5 * P + 4 * GAP, CH = 8 * P + 7 * GAP, CS = 6, RS = 10, M = 22;
function lcdSvg(rows, id) {
  const W = 16 * CW + 15 * CS + 2 * M, H = 2 * CH + RS + 2 * M;
  let px = '';
  rows.forEach((row, r) => cells(row).forEach((g, c) => {
    const x0 = M + c * (CW + CS), y0 = M + r * (CH + RS);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 5; x++) {
      const on = (g[y] >> (4 - x)) & 1;
      px += `<rect x="${x0 + x * (P + GAP)}" y="${y0 + y * (P + GAP)}" width="${P}" height="${P}" fill="${on ? '#e8f4ff' : '#3d63d6'}"/>`;
    }
    px += `<rect class="cell" data-r="${r}" data-c="${c}" x="${x0}" y="${y0}" width="${CW}" height="${CH}" fill="none"/>`;
  }));
  return `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="display:block;background:#2a4fc4;border:10px solid #111;border-radius:6px">${px}</svg>`;
}

const page = (rows, cap) => `<!DOCTYPE html><html><body style="margin:0;padding:30px 40px;background:#1c1f22;font:14px Arial;color:#ccc">
${lcdSvg(rows, 'lcd')}${cap ? `<div style="margin-top:8px">${cap}</div>` : ''}</body></html>`;

// a cell's box for a marker: row r, columns c0..c1
function cellRect(r, c0, c1) {
  const x = 40 + 10 + M + c0 * (CW + CS), y = 30 + 10 + M + r * (CH + RS);
  return [x - 2, y - 2, (c1 - c0 + 1) * (CW + CS) - CS + 4, CH + 4];
}
const mk = (n, r, c0, c1, at) => ({ n, rect: cellRect(r, c0, c1), at: at || (r === 0 ? 't' : 'b'), boxRect: true });

const V = { width: 760, height: 210 };
const shot = (name, rows) => ({ name, html: page(rows), viewport: V, clip: '#lcd', pad: 30, wait: 100 });

module.exports = [
  Object.assign(shot('oi3-rpi-main', ['{bars3}-62 Domov {lock}|USB', '192.168.1.23   {heart}']), {
    marks: [mk(1, 0, 0, 0), mk(2, 0, 1, 3), mk(3, 0, 5, 10), mk(4, 0, 11, 11), mk(5, 0, 12, 12), mk(6, 0, 13, 15),
      mk(7, 1, 0, 11), mk(8, 1, 15, 15)],
  }),
  shot('oi3-rpi-browsing', ['{bars2}-71 Domov {lock}<USB', '192.168.1.23    ']),
  shot('oi3-rpi-unlocked', ['{bars3}-55 Domov {unlock}|CW ', '192.168.1.23    ']),
  shot('oi3-rpi-ap', ['{ap}AP  wifilt |USB', '10.42.0.1       ']),
  shot('oi3-rpi-eth', [' ETH       {lock}|USB', '192.168.1.23    ']),
  shot('oi3-rpi-wait', ['RPI wait    |USB', 'waiting for RPI ']),
  shot('oi3-rpi-update', ['{bars3}-62 Domov {unlock}|USB', 'UPDATE 45%     {heart}']),
  shot('oi3-rpi-update-dark', ['?-62 Domov {unlock}|USB', 'UPDATE      1:20']),
  shot('oi3-rpi-restart', ['?-62 Domov {lock}|USB', 'RESTART     0:07']),
  shot('oi3-rpi-stop', ['?-62 Domov {lock}|USB', 'WIFILT STOP 0:12']),
  shot('oi3-rpi-reboot', ['?-62 Domov {lock}|USB', 'RPI REBOOT  0:45']),
  shot('oi3-rpi-offline', ['?-62 Domov {lock}|USB', 'RPI OFFLINE 3:05']),
  shot('oi3-rpi-ltx-off', ['{bars3}-62 Domov {lock}|USB', 'local-trx off   ']),
  shot('oi3-rpi-trx-unlinked', ['{bars3}-62 Domov {lock}|USB', 'TRX not linked  ']),
  shot('oi3-rpi-cw', ['{bars3}-62 Domov {lock}|CW ', 'CQ CQ DE OK1HRA ']),
];
