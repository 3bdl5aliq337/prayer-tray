// Picks the verse or hadith for a card. Mostly verses (4 in 5). Nothing repeats until its whole set has been
// shown; what was shown is remembered in shown.json in the app's data folder.
const fs = require('fs');
const path = require('path');

const verses = require('../data/verses.json');
const hadiths = require('../data/hadiths.json').hadiths;

const VERSES = verses.verses.map((v) => ({
  id: 'q' + v.ref, kind: 'verse', theme: v.theme, ar: v.ar, en: v.en,
  ref: `${v.surahEn} ${v.ref.split(':')[1].includes('-') ? v.ref : v.ref}`, refAr: v.surahAr,
  audio: v.audio,
}));
const HADITHS = hadiths.map((h) => ({
  id: 'h' + h.collection + h.number, kind: 'hadith', theme: h.theme, ar: h.ar, en: h.en, arFull: h.arFull,
  ref: h.ref, refAr: h.refAr,
}));
const BY_ID = Object.fromEntries([...VERSES, ...HADITHS].map((x) => [x.id, x]));

function create(dir, rand = Math.random) {
  const file = dir ? path.join(dir, 'shown.json') : null;
  let shown = [];
  if (file && fs.existsSync(file)) { try { shown = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { shown = []; } }
  const fresh = (pool) => {
    let left = pool.filter((x) => !shown.includes(x.id));
    if (!left.length) { shown = shown.filter((id) => !pool.some((x) => x.id === id)); left = pool; }
    return left;
  };
  return {
    pick() {
      const pool = fresh(rand() < 0.8 ? VERSES : HADITHS);
      // Spread across the themes: choose a theme that still has unseen items, then an item in it.
      const themes = [...new Set(pool.map((x) => x.theme))];
      const theme = themes[Math.floor(rand() * themes.length)];
      const inTheme = pool.filter((x) => x.theme === theme);
      const item = inTheme[Math.floor(rand() * inTheme.length)];
      shown.push(item.id);
      if (file) { try { fs.writeFileSync(file, JSON.stringify(shown)); } catch { /* not fatal */ } }
      return item;
    },
  };
}

module.exports = { VERSES, HADITHS, BY_ID, create, reciter: { en: verses.reciter, ar: verses.reciterAr } };
