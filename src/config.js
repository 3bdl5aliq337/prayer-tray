// Settings: one checked list of every option, with its default and its allowed values.
// The user's copy lives in config.json in the app's data folder (tray menu -> "Open settings file").
// - A missing or wrong value falls back to its default and is named in `problems`; the app always starts.
// - Only values that differ from the defaults are written, so later default changes reach everyone.
// - A file that cannot be read is kept as config.broken.json, never overwritten silently.
const fs = require('fs');
const path = require('path');

const METHODS = ['UmmAlQura', 'MuslimWorldLeague', 'Egyptian', 'Karachi', 'Dubai', 'MoonsightingCommittee',
  'NorthAmerica', 'Kuwait', 'Qatar', 'Singapore', 'Tehran', 'Turkey'];
const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const WITH_JUMUAH = ['fajr', 'dhuhr', 'jumuah', 'asr', 'maghrib', 'isha'];

const num = (def, min, max) => ({ def, ok: (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max, hint: `a number from ${min} to ${max}` });
const bool = (def) => ({ def, ok: (v) => typeof v === 'boolean', hint: 'true or false' });
const oneOf = (def, list) => ({ def, ok: (v) => list.includes(v), hint: `one of: ${list.join(', ')}` });
const zone = (def) => ({ def, hint: 'a time zone name such as Asia/Riyadh',
  ok: (v) => { try { new Intl.DateTimeFormat('en-US', { timeZone: v }); return typeof v === 'string' && v.length > 0; } catch { return false; } } });
// a group of the same kind of value, one per key (for example minutes per prayer)
const each = (keys, item, defs) => ({ def: defs, each: keys, item });

const SCHEMA = {
  // Riyadh. Change to your own spot for times to the minute.
  latitude: num(24.7136, -90, 90),
  longitude: num(46.6753, -180, 180),
  timeZone: zone('Asia/Riyadh'),
  method: oneOf('UmmAlQura', METHODS), // adhan-js method name
  madhab: oneOf('Shafi', ['Shafi', 'Hanafi']), // Asr: Shafi (also Maliki, Hanbali) or the later Hanafi time

  // Minutes from adhan to iqama at your mosque (Umm al-Qura common practice).
  iqamaWait: each(WITH_JUMUAH, num(20, 0, 120), { fajr: 25, dhuhr: 20, jumuah: 30, asr: 20, maghrib: 10, isha: 20 }),
  // The reminder comes this many minutes before iqama, so the gap after the adhan depends on how long each prayer waits.
  reminderLeadMinutes: num(20, 0, 120),
  remind: each(PRAYERS, bool(true), { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true }),

  // "Back in": how long you are away from the desk in all (wudu, ride, prayer, ride back), per prayer.
  rideMinutes: num(4, 0, 120),
  awayMinutes: each(WITH_JUMUAH, num(30, 1, 300), { fajr: 30, dhuhr: 30, jumuah: 45, asr: 25, maghrib: 20, isha: 30 }),
  showEnglish: bool(false), // the English meaning under the Arabic on the cards (the Read window always shows it)
  depthMotion: bool(true), // 3D depth motion on scene pictures that have a depth map
  showDetails: bool(false), // adhan, iqama and leave times on the card
  showScenes: bool(true), // picture behind each card, a different one each day

  adhan: bool(true),
  // Sunrise alarm: minutes before sunrise (Fajr ends at sunrise). 0 = at sunrise.
  sunriseAlarm: bool(true),
  sunriseAlarmMinutesBefore: num(15, 0, 120),

  notificationSeconds: num(120, 5, 3600),
  volume: num(0.8, 0, 1),
  muted: bool(false),

  // His own placement, size, marks and font per prayer name. Its values are cleaned where they are set (main.js).
  nameStyle: { def: {}, ok: (v) => !!v && typeof v === 'object' && !Array.isArray(v), hint: 'an object' },
};

const clone = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
const DEFAULTS = Object.fromEntries(Object.entries(SCHEMA).map(([k, s]) => [k, clone(s.def)]));

// Checks a raw settings object. Returns the full, safe settings and a list of what was wrong.
// Keys the list does not know are kept as they are (a newer or older version may own them).
function validate(user) {
  const cfg = clone(DEFAULTS), problems = [];
  if (user == null) return { cfg, problems };
  if (typeof user !== 'object' || Array.isArray(user)) return { cfg, problems: ['the settings file must hold one { } object; using the defaults'] };
  for (const [k, v] of Object.entries(user)) {
    const s = SCHEMA[k];
    if (!s) { cfg[k] = v; continue; }
    if (s.each) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) { problems.push(`${k}: must be a group like ${JSON.stringify(s.def)}; using the defaults`); continue; }
      for (const [kk, vv] of Object.entries(v)) {
        if (!s.each.includes(kk)) continue;
        if (s.item.ok(vv)) cfg[k][kk] = vv; else problems.push(`${k}.${kk}: ${JSON.stringify(vv)} is not ${s.item.hint}; using ${JSON.stringify(s.def[kk])}`);
      }
    } else if (s.ok(v)) cfg[k] = clone(v);
    else problems.push(`${k}: ${JSON.stringify(v)} is not ${s.hint}; using ${JSON.stringify(s.def)}`);
  }
  return { cfg, problems };
}

// Only what differs from the defaults (groups: only the differing members).
function changesOnly(cfg) {
  const out = {};
  for (const [k, v] of Object.entries(cfg)) {
    const s = SCHEMA[k];
    if (!s) { out[k] = v; continue; }
    if (s.each) {
      const part = Object.fromEntries(Object.entries(v || {}).filter(([kk, vv]) => s.def[kk] !== vv));
      if (Object.keys(part).length) out[k] = part;
    } else if (JSON.stringify(v) !== JSON.stringify(s.def)) out[k] = v;
  }
  return out;
}

// Older settings files: shapes that changed meaning.
function migrate(user) {
  if (!user || typeof user !== 'object') return user;
  delete user.prayerMinutes; delete user.jumuahPrayerMinutes; // were [min, max] pairs
  if (Array.isArray(user.rideMinutes)) user.rideMinutes = user.rideMinutes[1];
  return user;
}

function load(dir) {
  const file = path.join(dir, 'config.json');
  let user = null, firstRun = false;
  const problems = [];
  if (fs.existsSync(file)) {
    try { user = migrate(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))); }
    catch (e) {
      // keep the unreadable file so nothing he wrote is lost, and start on the defaults
      try { fs.copyFileSync(file, path.join(dir, 'config.broken.json')); } catch { /* best effort */ }
      problems.push(`the settings file could not be read (${e.message}); a copy is kept as config.broken.json and the defaults are used`);
    }
  } else firstRun = true;
  const res = validate(user);
  problems.push(...res.problems);
  for (const p of problems) console.error('settings:', p);
  if (firstRun) { try { fs.mkdirSync(dir, { recursive: true }); save(file, res.cfg); } catch (e) { console.error('settings: cannot write', e.message); } }
  return { cfg: res.cfg, file, problems, firstRun };
}

// Written to a side file first and then swapped in, so a crash or power cut never leaves half a file.
function save(file, cfg) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(changesOnly(cfg), null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { DEFAULTS, SCHEMA, METHODS, validate, changesOnly, load, save };
