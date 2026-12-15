// Builds data/verses.json: the chosen verses with their exact Arabic text (Uthmani script), an English
// meaning (Saheeh International) and the reciter's timing inside the surah recording.
// Text comes from api.quran.com, timings from mp3quran.net (reciter 273, Haitham Al-Dukhain). Nothing is typed by hand.
// Run: node scripts/build-verses.js
const fs = require('fs');
const path = require('path');
require('dns').setDefaultResultOrder('ipv4first');
require('net').setDefaultAutoSelectFamily(false);

const READ = 273; // mp3quran reciter id: Haitham Al-Dukhain, Hafs
const AUDIO_BASE = 'https://cdn.mp3quran.net/audio/haitham-dukhain/r1/';

// Chosen for effect: the greatness of Allah, fear and the reckoning, Paradise and hope, the prayer,
// and life as a test. No stories or rulings. "a:b-c" is a short passage shown and recited as one.
const REFS = {
  greatness: ['2:255', '59:22', '59:23', '59:24', '57:3', '57:4', '6:59', '39:67', '2:117', '36:82', '35:41',
    '3:26', '3:27', '13:13', '17:44', '24:35', '31:27', '18:109', '6:103', '42:11', '112:1-4', '28:88', '55:26-27',
    '50:16', '6:18', '13:9', '22:74', '39:62', '3:189', '3:190-191', '35:15', '29:6', '51:56-58', '40:64'],
  fear: ['99:7-8', '3:185', '62:8', '23:99-100', '63:10', '63:11', '78:40', '25:27', '89:23-24', '74:42-46', '66:6',
    '2:281', '3:30', '18:49', '82:6-8', '59:18', '59:19', '31:33', '22:1-2', '101:6-9', '102:1-2', '102:8', '19:39',
    '35:5', '14:42', '32:12', '67:10', '23:115-116', '75:36', '20:124', '107:4-7', '19:59', '41:46', '17:13-14', '39:56', '6:31'],
  jannah: ['39:53', '3:133', '57:21', '32:17', '89:27-30', '10:26', '16:97', '18:107-108', '41:30', '9:72', '43:71',
    '50:31-35', '55:46', '55:60', '79:40-41', '98:7-8', '4:124', '2:25', '2:82', '3:15', '3:198', '25:75-76', '29:58',
    '56:10-12', '2:186', '15:49-50', '40:60', '93:4-5', '94:5-6', '2:152', '13:28', '36:55-58', '13:22-24'],
  prayer: ['29:45', '2:45-46', '2:238', '20:132', '14:40', '23:1-2', '23:9-11', '70:34-35', '87:14-15', '62:9', '24:36-37',
    '17:78', '17:79', '11:114', '108:1-2', '96:19', '22:77', '2:153', '2:110', '20:14', '31:17', '2:43', '9:18', '35:29-30'],
  test: ['67:2', '29:2-3', '21:35', '18:7', '2:155-157', '57:20', '29:64', '18:45', '18:46', '6:32', '28:60', '16:96',
    '20:131', '103:1-3', '87:16-17', '45:15', '17:15', '3:14', '28:77', '64:15', '63:9', '10:24', '31:34'],
};

async function getJson(url) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, redirect: 'follow' });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) { if (i === 3) throw e; await new Promise((s) => setTimeout(s, 1500 * (i + 1))); }
  }
}

const clean = (t) => t.replace(/<sup[^>]*>.*?<\/sup>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

(async () => {
  const chapters = (await getJson('https://api.quran.com/api/v4/chapters?language=en')).chapters;
  const chapter = Object.fromEntries(chapters.map((c) => [c.id, c]));
  const timingCache = {};
  const verseCache = {};
  const out = [];
  const problems = [];

  for (const [theme, refs] of Object.entries(REFS)) {
    for (const ref of refs) {
      const [s, range] = ref.split(':');
      const [a, b = a] = range.split('-').map(Number);
      const surah = Number(s);
      try {
        const parts = [];
        for (let n = a; n <= b; n++) {
          const key = `${surah}:${n}`;
          verseCache[key] ||= (await getJson(`https://api.quran.com/api/v4/verses/by_key/${key}?fields=text_uthmani&translations=20`)).verse;
          const v = verseCache[key];
          parts.push({ n, ar: v.text_uthmani.trim(), en: clean(v.translations[0].text) });
        }
        timingCache[surah] ||= await getJson(`https://www.mp3quran.net/api/v3/ayat_timing?surah=${surah}&read=${READ}`);
        const t = timingCache[surah];
        const first = t.find((x) => x.ayah === a), last = t.find((x) => x.ayah === b);
        if (!first || !last) throw new Error('no timing');
        const many = parts.length > 1;
        out.push({
          ref, theme, surah, from: a, to: b,
          surahEn: chapter[surah].name_simple, surahAr: chapter[surah].name_arabic,
          ar: parts.map((p) => (many ? `${p.ar} ﴿${p.n.toLocaleString('ar-EG')}﴾` : p.ar)).join(' '),
          en: parts.map((p) => p.en).join(' '),
          audio: { file: String(surah).padStart(3, '0') + '.mp3', start: first.start_time, end: last.end_time },
        });
        process.stdout.write('.');
      } catch (e) { problems.push(`${ref}: ${e.message}`); process.stdout.write('x'); }
    }
  }

  const dir = path.join(__dirname, '..', 'data');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'verses.json'), JSON.stringify({ reciter: 'Haitham Al-Dukhain', reciterAr: 'هيثم الدخين', audioBase: AUDIO_BASE, verses: out }, null, 1));
  console.log(`\n${out.length} verses written; surahs used: ${new Set(out.map((v) => v.surah)).size}`);
  if (problems.length) console.log('PROBLEMS:\n' + problems.join('\n'));
})();
