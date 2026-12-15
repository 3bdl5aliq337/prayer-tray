// Draws the tray icon (a gold crescent and star) as a PNG with plain Node, no image libraries.
// Run: node scripts/make-icon.js  ->  assets/icon.png (32x32) and assets/icon@2x.png (64x64)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function draw(size) {
  const ss = 4; // supersampling for smooth edges
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const s = size / 32;
  const inCrescent = (x, y) => {
    const d1 = Math.hypot(x - 14 * s, y - 16 * s);
    const d2 = Math.hypot(x - 19.5 * s, y - 13 * s);
    return d1 < 12.5 * s && d2 > 10.5 * s;
  };
  const inStar = (x, y) => {
    const cx = 24 * s, cy = 21 * s, R = 5 * s, r = 2.1 * s;
    const a = Math.atan2(y - cy, x - cx), d = Math.hypot(x - cx, y - cy);
    const k = ((a + Math.PI / 2) / (2 * Math.PI / 5)) % 1;
    const t = Math.abs((k < 0 ? k + 1 : k) - 0.5) * 2; // 1 at a point, 0 between points
    return d < r + (R - r) * t;
  };
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let i = 0; i < ss; i++) for (let j = 0; j < ss; j++) {
        const px = x + (i + 0.5) / ss, py = y + (j + 0.5) / ss;
        if (inCrescent(px, py) || inStar(px, py)) hit++;
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = 0xf5; raw[o + 1] = 0xc2; raw[o + 2] = 0x4b; raw[o + 3] = Math.round(255 * hit / (ss * ss));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = path.join(__dirname, '..', 'assets');
fs.writeFileSync(path.join(out, 'icon.png'), draw(32));
fs.writeFileSync(path.join(out, 'icon@2x.png'), draw(64));
console.log('icons written to', out);
