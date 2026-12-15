// Prayer Tray: a Windows tray app with prayer reminders, adhan and a sunrise alarm.
const { app, Tray, Menu, BrowserWindow, screen, ipcMain, nativeImage, shell, powerMonitor } = require('electron');
const fs = require('fs');
const path = require('path');
const config = require('./src/config');
const sched = require('./src/schedule');
const content = require('./src/content');
const audio = require('./src/audio');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('Prayer Tray');

let tray = null;
let cfg = null;
let cfgFile = null;
const fired = new Set();
const open = []; // notification windows, newest last
const MIN = 60 * 1000;
const LATE_LIMIT = 3 * MIN; // after sleep, skip events older than this
const SHOT_DIR = (process.argv.find((a) => a.startsWith('--shot=')) || '').slice(7) || null;

const t = (d) => sched.fmt(d, cfg.timeZone);

let picker = null;
const quranDir = () => path.join(app.getPath('userData'), 'quran');

// A wrong value in the settings file never stops the app: its default is used, and he is told once which line to fix.
let cfgProblems = [];
function tellProblems() {
  if (!tray || !cfgProblems.length) return;
  const n = cfgProblems.length;
  try { tray.displayBalloon({ iconType: 'warning', title: 'Prayer Tray: check your settings', content: `${cfgProblems[0]}${n > 1 ? ` (and ${n - 1} more, see the settings file)` : ''}`.slice(0, 250) }); } catch (e) { console.error('balloon', e.message); }
  cfgProblems = [];
}

function loadConfig() {
  let problems;
  ({ cfg, file: cfgFile, problems } = config.load(app.getPath('userData')));
  cfgProblems = problems;
  tellProblems();
  picker ||= content.create(app.getPath('userData'));
}

// The verse or hadith for a card, in the shape the card needs.
function pickContent() {
  const c = picker.pick();
  return {
    id: c.id, kind: c.kind, ar: c.ar, en: c.en, ref: c.ref, refAr: c.refAr, arFull: c.arFull || c.ar,
    canPlay: c.kind === 'verse' && fs.existsSync(path.join(quranDir(), c.audio.file)),
    reciter: content.reciter.ar,
  };
}

// ---------- sounds ----------
function soundFile(names) {
  const dirs = [path.join(app.getPath('userData'), 'sounds'), path.join(__dirname, 'assets', 'sounds')];
  for (const d of dirs) for (const n of names) {
    const f = path.join(d, n);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// ---------- notification content ----------
function themeFor(prayer) {
  return { fajr: 'fajr', dhuhr: 'dhuhr', jumuah: 'dhuhr', asr: 'asr', maghrib: 'maghrib', isha: 'isha' }[prayer] || 'dhuhr';
}

// A scene picture for the card: assets/scenes/<prayer>-N.jpg, a different one each day.
const SCENES = path.join(__dirname, 'assets', 'scenes');
function sceneFor(theme) {
  if (!cfg.showScenes) return null;
  let all = [];
  try { all = fs.readdirSync(SCENES).filter((f) => f.endsWith('.jpg')).sort(); } catch { return null; }
  const of = (p) => all.filter((f) => f.startsWith(p + '-'));
  let files = of(theme);
  if (!files.length && theme === 'sunrise') files = of('fajr');
  if (!files.length) return null;
  const z = sched.zoned(new Date(), cfg.timeZone);
  const day = Math.floor(Date.UTC(z.y, z.m - 1, z.d) / (24 * 60 * MIN)); // day number in the user's own time zone
  const f = files[day % files.length];
  return 'file:///' + encodeURI(path.join(SCENES, f).replace(/\\/g, '/'));
}

// whole time from now until back at the desk: wait until leaving, then the time away
function backIn(plan) {
  const now = Date.now();
  return sched.untilText(Math.max(plan.leaveBy, now) + plan.awayMinutes * MIN - now);
}

function reminderPayload(plan) {
  const n = plan.name.en;
  return {
    kind: 'reminder', theme: themeFor(plan.key), nameKey: plan.key,
    eyebrow: !cfg.showDetails ? '' : plan.adhan > Date.now() ? `Adhan at ${t(plan.adhan)}` : `Adhan was at ${t(plan.adhan)}`,
    title: plan.iqama - Date.now() < MIN ? `${n} now` : `${n} in ${sched.untilText(plan.iqama - Date.now())}`, titleAr: plan.name.ar,
    sub: `Back in ${backIn(plan)}`,
    rows: !cfg.showDetails ? [] : [
      ['Iqama', t(plan.iqama)],
      ['Leave', plan.leaveBy > Date.now() ? `in ${sched.untilText(plan.leaveBy - Date.now())}` : 'now'],
      ['Back in', `about ${plan.awayMinutes} min`],
    ],
    content: pickContent(), showEnglish: cfg.showEnglish,
    seconds: cfg.notificationSeconds,
    sound: { type: 'chime' }, volume: cfg.muted ? 0 : cfg.volume,
  };
}

function adhanPayload(plan) {
  const file = plan.prayer === 'fajr' ? soundFile(['adhan-fajr.mp3', 'adhan.mp3']) : soundFile(['adhan.mp3']);
  return {
    kind: 'adhan', theme: themeFor(plan.key), nameKey: plan.key,
    eyebrow: '', title: `${plan.name.en} now`, titleAr: `صلاة ${plan.name.ar}`,
    sub: `Back in ${backIn(plan)}`,
    rows: !cfg.showDetails ? [] : [['Adhan', t(plan.adhan)], ['Iqama', t(plan.iqama)], ['Back in', `about ${plan.awayMinutes} min`]],
    content: pickContent(), showEnglish: cfg.showEnglish,
    seconds: cfg.notificationSeconds,
    sound: file ? { type: 'file', url: 'file:///' + file.replace(/\\/g, '/') } : { type: 'adhan-chime' },
    volume: cfg.muted ? 0 : cfg.volume,
  };
}

function sunrisePayload(ev) {
  const mins = Math.max(0, Math.round((ev.sunrise - Date.now()) / MIN));
  return {
    kind: 'sunrise', theme: 'sunrise', nameKey: 'sunrise',
    eyebrow: '',
    title: mins > 0 ? `Sunrise in ${sched.untilText(ev.sunrise - Date.now())}` : 'Sunrise now',
    sub: mins > 0 ? 'Fajr time is ending' : '',
    titleAr: 'الشروق',
    rows: !cfg.showDetails ? [] : [['Fajr', t(ev.fajr)], ['Sunrise', t(ev.sunrise)]],
    content: pickContent(), showEnglish: cfg.showEnglish,
    seconds: 0, persistent: true, // stays and rings until clicked (sound stops after 60 s)
    sound: soundFile(['sunrise.mp3']) ? { type: 'file', url: 'file:///' + soundFile(['sunrise.mp3']).replace(/\\/g, '/'), loop: true } : { type: 'alarm' },
    volume: cfg.muted ? 0 : cfg.volume,
  };
}

// ---------- notification windows ----------
const W = 460, GAP = 10, MARGIN = 14;

function layout() {
  const wa = screen.getPrimaryDisplay().workArea;
  let bottom = wa.y + wa.height - MARGIN;
  for (let i = open.length - 1; i >= 0; i--) {
    const win = open[i];
    if (win.isDestroyed() || win._reader) continue;
    const h = Math.min(win._h || 220, wa.height - 2 * MARGIN);
    win.setBounds({ x: wa.x + wa.width - W - MARGIN, y: bottom - h, width: W, height: h });
    bottom -= h + GAP;
  }
}

function showNotification(payload, reader = false) {
  if (reader === true) payload = { ...payload, reader: true, persistent: true, sound: { type: 'none' } };
  if (reader === 'edit') payload = { ...payload, edit: true, persistent: true, sound: { type: 'none' }, volume: 0 };
  if (payload.scene === undefined) payload = { ...payload, scene: sceneFor(payload.theme) };
  // the owner's own placement, size and marks for this prayer's name (set in "Adjust the prayer names")
  if (payload.nameStyle === undefined) payload = { ...payload, nameStyle: (cfg.nameStyle || {})[payload.nameKey] || null };
  const win = new BrowserWindow({
    width: reader === true ? 720 : W, height: reader === true ? 520 : 220, frame: false, transparent: true, resizable: false, movable: !!reader,
    alwaysOnTop: !reader, skipTaskbar: !reader, focusable: !!reader, show: false, hasShadow: false, center: !!reader,
    title: 'Prayer Tray',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false,
    },
  });
  if (!reader) win.setAlwaysOnTop(true, 'screen-saver');
  win._payload = payload;
  win._reader = reader;
  open.push(win);
  layout();
  win.webContents.on("console-message", (e) => console.log(`${new Date().toISOString().slice(11, 23)} [card ${payload.kind}] ${e.level}: ${e.message}`));
  win.loadFile(path.join(__dirname, 'notify.html'), reader === true ? { hash: 'reader' } : undefined);
  win.once('ready-to-show', () => {
    if (reader) {
      // Windows can swallow the first show of an app started hidden: show, then make sure, and bring it to the front
      win.show();
      setTimeout(() => { if (win.isDestroyed()) return; if (!win.isVisible()) win.show(); win.setAlwaysOnTop(true); win.focus(); win.setAlwaysOnTop(false);
        console.log('window', reader, 'visible', win.isVisible(), JSON.stringify(win.getBounds())); }, 600);
    } else win.showInactive();
    if (SHOT_DIR) {
      // Test option: save a picture of the card once its slide-in has finished.
      setTimeout(async () => {
        if (win.isDestroyed()) return;
        const img = await win.webContents.capturePage();
        fs.mkdirSync(SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(SHOT_DIR, `${payload.kind}-${payload.theme}-${Date.now()}.png`), img.toPNG());
      }, 2500);
    }
  });
  win.on('closed', () => { console.log('card closed', payload.kind, payload.theme); const i = open.indexOf(win); if (i >= 0) open.splice(i, 1); layout(); });
  return win;
}

ipcMain.handle('payload', (e) => BrowserWindow.fromWebContents(e.sender)?._payload);
ipcMain.on('height', (e, h) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  if (!Number.isFinite(h)) return;
  win._h = Math.max(60, Math.min(4000, Math.ceil(h)));
  if (win._reader) {
    const wa = screen.getPrimaryDisplay().workArea;
    const hh = Math.min(win._h, wa.height - 40), ww = win._reader === true ? 720 : W;
    if (win._reader === 'edit' && win._placed) { const b = win.getBounds(); win.setBounds({ x: b.x, y: b.y, width: ww, height: hh }); return; } // stays where he put it
    win._placed = true;
    win.setBounds({ x: Math.round(wa.x + (wa.width - ww) / 2), y: Math.round(wa.y + (wa.height - hh) / 2), width: ww, height: hh });
  } else layout();
});
// The verse's recitation, cut from the local recording.
// the entrance and exit sound: the user's own whoosh.wav in the sounds folder wins over the shipped one; takes no input
ipcMain.handle('whoosh', () => { try { const f = soundFile(['whoosh.wav']); return f ? fs.readFileSync(f) : null; } catch (err) { return null; } });
ipcMain.handle('clip', (e, id) => {
  const c = content.BY_ID[id];
  if (!c || !c.audio) return null;
  try {
    const { bytes, leadMs, durationMs } = audio.clip(quranDir(), c.audio);
    return { bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), leadMs, durationMs };
  } catch (err) { console.error('clip', id, err.message); return null; }
});
// "Read": open the same verse or hadith in a larger window.
ipcMain.on('read', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || !win._payload) return;
  const old = open.find((w) => w._reader === true && !w.isDestroyed() && w._from === win._payload);
  if (old) return old.focus(); // one Read window per card, however often Read is pressed
  showNotification(win._payload, true)._from = win._payload;
});
// The scene picture and its depth map as data URLs (WebGL may not read file:// pictures directly).
// Depth maps live in assets/scenes/depth/<same name>.jpg; no map, or the setting off, means the flat picture.
ipcMain.handle('sceneDepth', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const url = win && win._payload && win._payload.scene;
  if (!url || cfg.depthMotion === false) return null;
  try {
    const name = decodeURI(url.split('/').pop());
    const depth = path.join(SCENES, 'depth', name);
    if (!fs.existsSync(depth)) return null;
    const data = (f) => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64');
    return { image: data(path.join(SCENES, name)), depth: data(depth) };
  } catch (err) { console.error('sceneDepth', err.message); return null; }
});
// ---------- "Adjust the prayer names": one window, pick a prayer, drag / resize its name, edit its marks ----------
const NAME_KEYS = ['fajr', 'dhuhr', 'jumuah', 'asr', 'maghrib', 'isha', 'sunrise'];
function editPayload(key) {
  const d = sched.dayTimes(new Date(), cfg);
  if (key === 'sunrise') return sunrisePayload({ sunrise: d.times.sunrise, fajr: d.times.fajr });
  const prayer = key === 'jumuah' ? 'dhuhr' : key;
  return reminderPayload(sched.prayerPlan(prayer, d.times[prayer], cfg, key === 'jumuah'));
}
function openNameEditor(key = 'fajr') { return showNotification({ ...editPayload(key), editKeys: NAME_KEYS }, 'edit'); }
ipcMain.on('editSwitch', (e, key) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win._reader !== 'edit' || !NAME_KEYS.includes(key)) return;
  const p = { ...editPayload(key), editKeys: NAME_KEYS, edit: true, persistent: true, sound: { type: 'none' }, volume: 0 };
  win._payload = { ...p, scene: sceneFor(p.theme), nameStyle: (cfg.nameStyle || {})[p.nameKey] || null };
  win.webContents.reload();
});
ipcMain.on('nameStyle', (e, style) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const key = win && win._reader === 'edit' && win._payload && win._payload.nameKey;
  if (!key) return;
  cfg.nameStyle = { ...(cfg.nameStyle || {}) };
  if (style && typeof style === 'object') {
    const n = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : d));
    cfg.nameStyle[key] = { dx: n(style.dx, -400, 400, 0), dy: n(style.dy, -300, 400, 0), size: n(style.size, 30, 420, 112),
      text: String(style.text || '').slice(0, 60), font: String(style.font || '').replace(/[^\w \-]/g, '').slice(0, 40) };
  } else delete cfg.nameStyle[key];
  config.save(cfgFile, cfg);
});
// Is the mouse over this card? Asked by the card's timer; mouseleave alone can be missed on a window that never takes focus.
ipcMain.handle('hover', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win.isDestroyed()) return false;
  const c = screen.getCursorScreenPoint(), b = win.getBounds();
  const inside = c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height;
  // a mouse left resting in that corner is not reading: only a mouse that moved in the last 20 s holds the card
  if (!win._pt || win._pt.x !== c.x || win._pt.y !== c.y) { win._pt = c; win._moved = Date.now(); }
  return inside && Date.now() - win._moved < 20000;
});
// Slow fade away: the whole window's opacity goes down over 3 s, eased, then it closes.
ipcMain.on('fade', (e, ms, hold) => { // hold: how long the invisible window stays open so its sound can ring out
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win.isDestroyed() || win._fading) return;
  win._fading = true;
  const t0 = Date.now(), DUR = Math.min(8000, Math.max(500, Number(ms) || 3000));
  const iv = setInterval(() => {
    if (win.isDestroyed()) return clearInterval(iv);
    const x = Math.min(1, (Date.now() - t0) / DUR);
    win.setOpacity(1 - x * x * (3 - 2 * x)); // ease in and out
    if (x >= 1) { clearInterval(iv); win.setIgnoreMouseEvents(true); win.hide(); /* gone for the mouse; its sound rings on */ setTimeout(() => { if (!win.isDestroyed()) win.close(); }, Math.min(5000, Math.max(0, Number(hold) || 0))); }
  }, 16);
});
ipcMain.on('reciting', (e) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && w.webContents !== e.sender) w.webContents.send('hush'); });
ipcMain.on('done', (e) => { const win = BrowserWindow.fromWebContents(e.sender); if (win && !win.isDestroyed()) win.close(); });

// ---------- scheduler ----------
const extraEvents = []; // test events from --fire-in
function upcomingEvents(now) {
  return [...extraEvents, ...sched.dayEvents(now, cfg).events, ...sched.dayEvents(new Date(now.getTime() + 24 * 60 * MIN), cfg).events];
}

function fire(ev) {
  console.log('fire', ev.id, new Date().toISOString());
  if (ev.type === 'reminder') showNotification(reminderPayload(ev.plan));
  else if (ev.type === 'adhan') {
    // the reminder is due at the same moment: one card, with the reminder's "in 20m" title and the adhan sound
    const p = adhanPayload(ev.plan);
    showNotification(ev.withReminder ? { ...p, title: reminderPayload(ev.plan).title } : p);
  }
  else if (ev.type === 'sunrise') showNotification(sunrisePayload(ev));
}

function tick() {
  try { tickOnce(); } catch (err) { console.error('tick', err); } // one bad round must never stop the next ones
}

function tickOnce() {
  const now = new Date();
  for (const ev of upcomingEvents(now)) {
    if (fired.has(ev.id) || ev.at > now) continue;
    fired.add(ev.id);
    if (now - ev.at <= LATE_LIMIT) { try { fire(ev); } catch (err) { console.error('fire', ev.id, err); } }
  }
  if (fired.size > 200) [...fired].slice(0, 100).forEach((id) => fired.delete(id));
  refreshTray(now);
}

function markPastAsFired() {
  const now = new Date();
  for (const ev of upcomingEvents(now)) if (now - ev.at > LATE_LIMIT) fired.add(ev.id);
}

// ---------- tray ----------
function refreshTray(now = new Date()) {
  if (!tray) return;
  const next = sched.nextPrayer(now, cfg);
  const tip = !next ? 'Prayer Tray' : next.adhan > now
    ? `Next: ${next.name.en} ${t(next.adhan)} (in ${sched.untilText(next.adhan - now)}), iqama ${t(next.iqama)}`
    : `${next.name.en} iqama ${t(next.iqama)} (in ${sched.untilText(next.iqama - now)})`;
  tray.setToolTip(tip);

  const { day } = sched.dayEvents(now, cfg);
  const timeItems = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].map((p) => {
    const at = day.times[p];
    const name = p === 'dhuhr' && day.friday ? sched.NAMES.jumuah : sched.NAMES[p];
    const label = p === 'sunrise' ? `${name.en}   ${t(at)}`
      : `${name.en}   ${t(at)}   ·   iqama ${t(sched.prayerPlan(p, at, cfg, day.friday).iqama)}`;
    return { label: (next && next.prayer === p && at.getTime() === next.adhan.getTime() ? '▶ ' : '     ') + label, enabled: false };
  });

  const sample = () => sched.nextPrayer(new Date(), cfg);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tip, enabled: false },
    { label: `Today ${day.key}${day.ramadan ? ' · Ramadan' : ''}`, enabled: false },
    { type: 'separator' },
    ...timeItems,
    { type: 'separator' },
    {
      label: 'Test', submenu: [
        { label: 'Reminder (next prayer)', click: () => showNotification(reminderPayload(sample())) },
        { label: 'Fajr reminder (sunrise theme)', click: () => {
          const d = sched.dayTimes(new Date(), cfg);
          const p = sched.prayerPlan('fajr', d.times.fajr, cfg, false);
          showNotification(reminderPayload(p));
        } },
        { label: 'Adhan (next prayer)', click: () => showNotification(adhanPayload(sample())) },
        { label: 'Sunrise alarm', click: () => {
          const d = sched.dayTimes(new Date(), cfg);
          showNotification(sunrisePayload({ sunrise: d.times.sunrise, fajr: d.times.fajr }));
        } },
        { label: 'All themes', click: demo },
      ],
    },
    { label: 'Adjust the prayer names…', click: () => openNameEditor() },
    { label: 'Show scene pictures', type: 'checkbox', checked: cfg.showScenes !== false, click: (i) => { cfg.showScenes = i.checked; config.save(cfgFile, cfg); } },
    { label: 'Show adhan, iqama and leave times', type: 'checkbox', checked: !!cfg.showDetails, click: (i) => { cfg.showDetails = i.checked; config.save(cfgFile, cfg); } },
    { label: 'Show English meaning', type: 'checkbox', checked: !!cfg.showEnglish, click: (i) => { cfg.showEnglish = i.checked; config.save(cfgFile, cfg); } },
    { label: 'Mute sounds', type: 'checkbox', checked: !!cfg.muted, click: (i) => { cfg.muted = i.checked; config.save(cfgFile, cfg); } },
    {
      label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings(loginArgs()).openAtLogin,
      click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, ...loginArgs() }),
    },
    { type: 'separator' },
    { label: 'Open settings file', click: () => shell.openPath(cfgFile) },
    { label: 'Open sounds folder', click: () => { const d = path.join(app.getPath('userData'), 'sounds'); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } },
    { label: 'Reload settings', click: () => { loadConfig(); refreshTray(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function loginArgs() {
  // In development Electron runs as electron.exe with the app folder as an argument.
  return app.isPackaged ? {} : { path: process.execPath, args: [path.resolve(__dirname)] };
}

function demo() {
  const now = new Date();
  const d = sched.dayTimes(now, cfg);
  const plans = sched.PRAYERS.map((p) => sched.prayerPlan(p, d.times[p], cfg, d.friday));
  const quiet = (x) => ({ ...x, volume: 0, seconds: 25 });
  showNotification(quiet(reminderPayload(plans[0])));
  setTimeout(() => showNotification(quiet(reminderPayload(plans[3]))), 400);
  setTimeout(() => showNotification(quiet(sunrisePayload({ sunrise: d.times.sunrise, fajr: d.times.fajr }))), 800);
}

app.whenReady().then(() => {
  loadConfig();
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
  icon.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(path.join(__dirname, 'assets', 'icon@2x.png')) });
  tray = new Tray(icon);
  tray.on('click', () => tray.popUpContextMenu());
  markPastAsFired();
  refreshTray();
  tellProblems();
  setInterval(tick, 15 * 1000);
  powerMonitor.on('resume', () => setTimeout(tick, 3000));

  const arg = process.argv.find((a) => a.startsWith('--test='));
  if (process.argv.includes('--demo')) demo();
  const fireIn = process.argv.find((a) => a.startsWith('--fire-in='));
  if (fireIn) {
    // Test the real scheduler: a reminder for the next prayer, due in N seconds, picked up by tick().
    const plan = sched.nextPrayer(new Date(), cfg);
    const at = new Date(Date.now() + Number(fireIn.split('=')[1]) * 1000);
    extraEvents.push({ id: `test-${at.getTime()}`, type: 'reminder', at, plan: sched.prayerPlan(plan.prayer, sched.addMin(at, cfg.reminderLeadMinutes - plan.wait), cfg, plan.key === 'jumuah') });
    console.log('test reminder due at', at.toISOString());
  }
  if (process.argv.includes('--names')) openNameEditor();
  if (process.argv.includes('--sequence')) {
    // Every card as it really comes (real time on screen, real sound), one at a time, 10 s after the last one left.
    const d = sched.dayTimes(new Date(), cfg);
    const plan = (p) => sched.prayerPlan(p, d.times[p], cfg, d.friday);
    const both = (p) => () => ({ ...adhanPayload(plan(p)), title: reminderPayload(plan(p)).title });
    // for each prayer the card before it ("in 20m") and the card at its time ("now"), then both sunrise cards
    const before = (p) => () => ({ ...reminderPayload(plan(p)), title: `${plan(p).name.en} in 20m` });
    const sun = sunrisePayload({ sunrise: d.times.sunrise, fajr: d.times.fajr });
    const cards = [
      ...['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].flatMap((p) => [before(p), () => adhanPayload(plan(p))]),
      () => ({ ...sun, title: 'Sunrise in 15m', sub: 'Fajr time is ending' }), () => ({ ...sun, title: 'Sunrise now', sub: '' }),
    ];
    const next = (i) => {
      if (i >= cards.length) return console.log('sequence finished');
      console.log('sequence card', i + 1, 'of', cards.length, new Date().toLocaleTimeString());
      showNotification(cards[i]()).on('closed', () => setTimeout(() => next(i + 1), 10000));
    };
    next(0);
  }
  if (process.argv.includes('--gallery')) {
    // Every card type, one after another, silent: for checking the look.
    const d = sched.dayTimes(new Date(), cfg);
    const plan = (p) => sched.prayerPlan(p, d.times[p], cfg, d.friday);
    const quiet = (x) => ({ ...x, volume: 0, seconds: 4 });
    const cards = [
      () => reminderPayload(plan('fajr')), () => reminderPayload(plan('dhuhr')), () => adhanPayload(plan('asr')),
      () => reminderPayload(plan('maghrib')), () => reminderPayload(plan('isha')),
      () => ({ ...sunrisePayload({ sunrise: d.times.sunrise, fajr: d.times.fajr }), persistent: false }),
    ];
    cards.forEach((c, i) => setTimeout(() => showNotification(quiet(c())), i * 5000));
    setTimeout(() => app.quit(), cards.length * 5000 + 1500);
  }
  if (arg) {
    const what = arg.split('=')[1];
    const d = sched.dayTimes(new Date(), cfg);
    const plan = (p) => sched.prayerPlan(p, d.times[p], cfg, d.friday);
    if (what.startsWith('font-')) showNotification({ ...reminderPayload(plan('maghrib')), nameStyle: { dx: 0, dy: 0, size: 112, text: '', font: what.slice(5).replace(/_/g, ' ') } });
    else if (what === 'surah') showNotification({ ...reminderPayload(plan('asr')), nameStyle: { dx: 0, dy: 0, size: 190, text: '', font: 'Surah Heading' } }); // the surah-heading font on Asr
    else if (what === 'sunrise') showNotification(sunrisePayload({ sunrise: d.times.sunrise, fajr: d.times.fajr }));
    else if (what.startsWith('adhan-')) showNotification(adhanPayload(plan(what.slice(6))));
    else if (what.startsWith('recite-')) {
      // Test: a card with a given verse (for example --test=recite-112:1-4) that starts reciting by itself.
      const c = content.BY_ID['q' + what.slice(7)];
      const pl = reminderPayload(plan('isha'));
      showNotification({ ...pl, volume: cfg.volume, sound: { type: 'none' }, autoRecite: true, seconds: 8,
        content: { ...pl.content, id: c.id, kind: 'verse', ar: c.ar, arFull: c.ar, en: c.en, ref: c.ref, refAr: c.refAr, canPlay: true } });
    } else if (what.startsWith('read-')) {
      showNotification(reminderPayload(plan(what.slice(5))), true);
    } else showNotification(reminderPayload(plan(what)));
  }
});

// Hardening: the app's windows only ever show its own local pages. No new windows, no navigation, no permissions.
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (ev) => ev.preventDefault());
  wc.on('will-redirect', (ev) => ev.preventDefault());
  wc.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
});
app.on('window-all-closed', () => { /* stay in the tray */ });
app.on('second-instance', () => tray && tray.popUpContextMenu());
