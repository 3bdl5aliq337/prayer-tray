// Downloads the reciter's whole Quran (114 surah recordings) into the app's data folder, so verses play offline.
// Surahs used by data/verses.json come first. Safe to stop and run again: finished files are skipped.
// Run: node scripts/download-quran.js    Progress: quran/download.log in the data folder.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
require('dns').setDefaultResultOrder('ipv4first');
require('net').setDefaultAutoSelectFamily(false);

const data = require('../data/verses.json');
const dir = path.join(process.env.APPDATA, 'prayer-tray', 'quran');
fs.mkdirSync(dir, { recursive: true });
const logFile = path.join(dir, 'download.log');
const log = (m) => { const line = `${new Date().toISOString()} ${m}`; console.log(line); fs.appendFileSync(logFile, line + '\n'); };

const needed = [...new Set(data.verses.map((v) => v.surah))].sort((a, b) => a - b);
const order = [...needed, ...Array.from({ length: 114 }, (_, i) => i + 1).filter((n) => !needed.includes(n))];

async function one(n) {
  const name = String(n).padStart(3, '0') + '.mp3';
  const dest = path.join(dir, name);
  if (fs.existsSync(dest)) return 'have';
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(data.audioBase + name, { signal: AbortSignal.timeout(15 * 60 * 1000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const want = Number(r.headers.get('content-length'));
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest + '.part'));
      const got = fs.statSync(dest + '.part').size;
      if (want && got !== want) throw new Error(`size ${got} of ${want}`);
      fs.renameSync(dest + '.part', dest);
      return `${(got / 1e6).toFixed(1)} MB`;
    } catch (e) {
      log(`  ${name} attempt ${attempt} failed: ${e.message}`);
      await new Promise((s) => setTimeout(s, 5000 * attempt));
    }
  }
  return 'FAILED';
}

(async () => {
  log(`start: ${order.length} surahs into ${dir}`);
  let failed = 0;
  for (let i = 0; i < order.length; i++) {
    const res = await one(order[i]);
    if (res === 'FAILED') failed++;
    log(`${i + 1}/${order.length} surah ${order[i]}: ${res}`);
  }
  const total = fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).reduce((s, f) => s + fs.statSync(path.join(dir, f)).size, 0);
  log(`DONE: ${failed} failed, ${(total / 1e9).toFixed(2)} GB on disk`);
})();
