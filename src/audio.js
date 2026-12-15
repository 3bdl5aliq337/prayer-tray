// Cuts one verse out of a surah recording without decoding it: the recordings have a constant bitrate,
// so a time maps straight to a byte position. Returns the bytes (with a little extra on both sides)
// and where the verse sits inside them; the card decodes and plays it.
const fs = require('fs');
const path = require('path');

const V1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const V2L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

// Start of the audio (after any ID3 tag) and the bitrate in kbit/s, read from the first frame header.
function probe(fd) {
  const head = Buffer.alloc(10);
  fs.readSync(fd, head, 0, 10, 0);
  let start = 0;
  if (head.toString('latin1', 0, 3) === 'ID3') {
    start = 10 + ((head[6] & 0x7f) << 21 | (head[7] & 0x7f) << 14 | (head[8] & 0x7f) << 7 | (head[9] & 0x7f));
  }
  const buf = Buffer.alloc(8192);
  const n = fs.readSync(fd, buf, 0, buf.length, start);
  for (let i = 0; i + 4 <= n; i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (buf[i + 1] >> 3) & 3, layer = (buf[i + 1] >> 1) & 3, bi = buf[i + 2] >> 4, si = (buf[i + 2] >> 2) & 3;
    if (layer !== 1 || bi === 0 || bi === 15 || si === 3 || ver === 1) continue;
    return { start: start + i, kbps: (ver === 3 ? V1L3 : V2L3)[bi] };
  }
  throw new Error('no MP3 frame found');
}

function clip(dir, audio, padMs = 400) {
  const file = path.join(dir, audio.file);
  const fd = fs.openSync(file, 'r');
  try {
    const { start, kbps } = probe(fd);
    const size = fs.fstatSync(fd).size;
    const bytesPerMs = kbps * 1000 / 8 / 1000;
    const fromMs = Math.max(0, audio.start - padMs);
    const from = Math.min(size, Math.floor(start + fromMs * bytesPerMs));
    const to = Math.min(size, Math.ceil(start + (audio.end + padMs) * bytesPerMs));
    const bytes = Buffer.alloc(to - from);
    fs.readSync(fd, bytes, 0, bytes.length, from);
    return { bytes, leadMs: audio.start - fromMs, durationMs: audio.end - audio.start };
  } finally { fs.closeSync(fd); }
}

module.exports = { clip, probe };
