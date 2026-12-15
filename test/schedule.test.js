// Plain Node checks of the schedule logic: npm test
const assert = require('assert');
const { DEFAULTS } = require('../src/config');
const s = require('../src/schedule');
const content = require('../src/content');
const audio = require('../src/audio');
const fs = require('fs');
const path = require('path');

const cfg = DEFAULTS;
const tz = cfg.timeZone;
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('ok', name); };

// 2026-12-14 is a Monday in Riyadh.
const day = s.dayTimes(new Date('2026-12-14T09:00:00Z'), cfg);
const times = Object.fromEntries(Object.entries(day.times).map(([k, v]) => [k, s.fmt(v, tz, false)]));
console.log('Riyadh 2026-12-14:', times);

ok('day key is the Riyadh date', () => assert.strictEqual(day.key, '2026-12-14'));
ok('times show on a 12-hour clock', () => assert.strictEqual(s.fmt(day.times.isha, tz), '6:36 PM'));
ok('prayers are in order', () => {
  const t = day.times;
  assert(t.fajr < t.sunrise && t.sunrise < t.dhuhr && t.dhuhr < t.asr && t.asr < t.maghrib && t.maghrib < t.isha);
});
ok('Umm al-Qura isha is maghrib + 90 outside Ramadan', () => {
  assert.strictEqual(Math.round((day.times.isha - day.times.maghrib) / 60000), 90);
});
ok('times match the Aladhan Umm al-Qura times for Riyadh (within 2 min)', () => {
  // api.aladhan.com method=4 (Umm al-Qura), 24.7136,46.6753, 2026-12-14, checked 2026-12-14.
  const want = { fajr: '05:06', sunrise: '06:29', dhuhr: '11:48', asr: '14:47', maghrib: '17:06', isha: '18:36' };
  for (const [k, v] of Object.entries(want)) {
    const [h, m] = v.split(':').map(Number), [h2, m2] = times[k].split(':').map(Number);
    assert(Math.abs(h * 60 + m - (h2 * 60 + m2)) <= 2, `${k}: got ${times[k]}, want about ${v}`);
  }
});

ok('reminder comes 20 min before iqama, so its gap after the adhan depends on the wait', () => {
  const f = s.prayerPlan('fajr', day.times.fajr, cfg, false);
  const m = s.prayerPlan('maghrib', day.times.maghrib, cfg, false);
  assert.strictEqual((f.reminder - f.adhan) / 60000, 5);   // 25 - 20: five minutes after the Fajr adhan
  assert.strictEqual((m.reminder - m.adhan) / 60000, -10); // 10 - 20: ten minutes before the Maghrib adhan
});
ok('back in: a simple per-prayer estimate between 20 and 35 minutes', () => {
  for (const p of s.PRAYERS) {
    const plan = s.prayerPlan(p, day.times[p], cfg, false);
    assert(plan.awayMinutes >= 20 && plan.awayMinutes <= 35, p);
    assert.strictEqual((plan.iqama - plan.leaveBy) / 60000, 4);
  }
  assert.strictEqual(s.prayerPlan('maghrib', day.times.maghrib, cfg, false).awayMinutes, 20);
});
ok('Friday dhuhr becomes Jumuah with its own wait', () => {
  const fri = s.dayTimes(new Date('2026-12-18T09:00:00Z'), cfg);
  assert(fri.friday);
  const j = s.prayerPlan('dhuhr', fri.times.dhuhr, cfg, true);
  assert.strictEqual(j.key, 'jumuah');
  assert.strictEqual(j.wait, 30);
});
ok('Ramadan isha is maghrib + 120', () => {
  // 1448 AH Ramadan starts around 2027-02-08; pick a mid-Ramadan day.
  const r = s.dayTimes(new Date('2027-02-20T09:00:00Z'), cfg);
  assert(r.ramadan, 'expected Ramadan');
  assert.strictEqual(Math.round((r.times.isha - r.times.maghrib) / 60000), 120);
});
ok('day events: a reminder that falls on the adhan joins it (one card, never two at once)', () => {
  const { events } = s.dayEvents(new Date('2026-12-14T09:00:00Z'), cfg);
  // dhuhr, asr and isha: iqama wait equals the reminder lead, so only the adhan card is left
  assert.strictEqual(events.length, 8);
  assert.strictEqual(new Set(events.map((e) => e.id)).size, 8);
  assert.strictEqual(events.filter((e) => e.withReminder).length, 3);
  for (const e of events) for (const o of events) assert(e === o || e.plan !== o.plan || !e.plan || Math.abs(e.at - o.at) >= 3 * 60000);
  for (let i = 1; i < events.length; i++) assert(events[i - 1].at <= events[i].at);
  const sun = events.find((e) => e.type === 'sunrise');
  assert.strictEqual((sun.sunrise - sun.at) / 60000, 15);
});
ok('next prayer stays on Fajr until its iqama', () => {
  const n = s.nextPrayer(new Date(day.times.fajr.getTime() + 10 * 60000), cfg);
  assert.strictEqual(n.prayer, 'fajr');
});
ok('next prayer after isha iqama rolls to tomorrow fajr', () => {
  const late = new Date(day.times.isha.getTime() + 21 * 60000);
  const n = s.nextPrayer(late, cfg);
  assert.strictEqual(n.prayer, 'fajr');
  assert(n.adhan > late);
});
ok('content: 150 verses and 30 hadiths, each with Arabic and a reference (English only in a private copy)', () => {
  assert(content.VERSES.length >= 140 && content.HADITHS.length >= 25);
  for (const x of [...content.VERSES, ...content.HADITHS]) assert(x.ar && x.ref && (x.en === undefined || typeof x.en === 'string'), x.id);
  for (const v of content.VERSES) assert(v.audio.end > v.audio.start && /^\d{3}\.mp3$/.test(v.audio.file), v.id);
});
ok('content: mostly verses, nothing repeats before its set is used up', () => {
  const c = content.create(null);
  const picks = Array.from({ length: 100 }, () => c.pick());
  const v = picks.filter((x) => x.kind === 'verse');
  assert(v.length > 60, 'verses should be most picks: ' + v.length);
  assert.strictEqual(new Set(v.map((x) => x.id)).size, v.length);
});
ok('audio: a verse clip is cut from the local recording at the right size', () => {
  const dir = path.join(process.env.APPDATA || '', 'prayer-tray', 'quran');
  if (!fs.existsSync(path.join(dir, '112.mp3'))) return console.log('   (skipped: recordings not downloaded)');
  const v = content.VERSES.find((x) => x.id === 'q112:1-4');
  const c = audio.clip(dir, v.audio);
  const { kbps } = (() => { const fd = fs.openSync(path.join(dir, '112.mp3'), 'r'); try { return audio.probe(fd); } finally { fs.closeSync(fd); } })();
  const wantBytes = (c.durationMs + 800) * kbps / 8;
  assert(Math.abs(c.bytes.length - wantBytes) < 2000, `${c.bytes.length} vs ${wantBytes}`);
  assert.strictEqual(c.leadMs, 400);
});
// ---- settings ----
const config = require('../src/config');
const os = require('os');
ok('settings: wrong values fall back to defaults and are named', () => {
  const { cfg: c, problems } = config.validate({ method: 'Nope', timeZone: 'Mars/Base', volume: 7, notificationSeconds: 30, iqamaWait: { fajr: 'x', isha: 15 }, madhab: 'Hanafi', future: 1 });
  assert.strictEqual(c.method, 'UmmAlQura'); assert.strictEqual(c.timeZone, 'Asia/Riyadh'); assert.strictEqual(c.volume, 0.8);
  assert.strictEqual(c.notificationSeconds, 30); assert.strictEqual(c.iqamaWait.fajr, 25); assert.strictEqual(c.iqamaWait.isha, 15);
  assert.strictEqual(c.madhab, 'Hanafi'); assert.strictEqual(c.future, 1); assert.strictEqual(problems.length, 4);
  s.dayTimes(new Date(), c); // the schedule never throws on checked settings
});
ok('settings: every calculation method on the list works', () => {
  for (const method of config.METHODS) s.dayTimes(new Date('2026-12-14T09:00:00Z'), { ...cfg, method });
});
ok('settings: Hanafi Asr is later than Shafi Asr', () => {
  const h = s.dayTimes(new Date('2026-12-14T09:00:00Z'), { ...cfg, madhab: 'Hanafi' });
  assert(h.times.asr > day.times.asr);
});
ok('settings: only changes are saved, and they load back the same', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-'));
  const first = config.load(dir); assert(first.firstRun);
  assert.strictEqual(fs.readFileSync(first.file, 'utf8').trim(), '{}');
  const c = { ...first.cfg, muted: true, iqamaWait: { ...first.cfg.iqamaWait, asr: 15 }, nameStyle: { asr: { dx: 3 } } };
  config.save(first.file, c);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(first.file, 'utf8')), { muted: true, iqamaWait: { asr: 15 }, nameStyle: { asr: { dx: 3 } } });
  assert.deepStrictEqual(config.load(dir).cfg, c);
});
ok('settings: a broken file is kept aside, not lost, and the app still starts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-'));
  fs.writeFileSync(path.join(dir, 'config.json'), '{ "muted": tru');
  const r = config.load(dir);
  assert.deepStrictEqual(r.cfg, config.DEFAULTS); assert.strictEqual(r.problems.length, 1);
  assert(fs.existsSync(path.join(dir, 'config.broken.json')));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'), '{ "muted": tru'); // untouched until he changes a setting
});
console.log(`\n${passed} checks passed`);
