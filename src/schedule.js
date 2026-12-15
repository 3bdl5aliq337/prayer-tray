// Prayer times and the day's events (reminder, adhan, sunrise alarm). Pure logic: no Electron here,
// so it can be tested with plain Node (npm test).
const adhan = require('adhan');

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const NAMES = {
  fajr: { en: 'Fajr', ar: 'الفجر' },
  sunrise: { en: 'Sunrise', ar: 'الشروق' },
  dhuhr: { en: 'Dhuhr', ar: 'الظهر' },
  jumuah: { en: "Jumu'ah", ar: 'الجمعة' },
  asr: { en: 'Asr', ar: 'العصر' },
  maghrib: { en: 'Maghrib', ar: 'المغرب' },
  isha: { en: 'Isha', ar: 'العشاء' },
};
const MIN = 60 * 1000;
const addMin = (d, m) => new Date(d.getTime() + m * MIN);

// Parts of a date in the configured time zone, so results do not depend on the PC's zone.
function zoned(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, weekday: p.weekday, key: `${p.year}-${p.month}-${p.day}` };
}

function hijriMonth(date, timeZone) {
  try {
    return Number(new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'numeric', timeZone }).format(date));
  } catch { return 0; }
}

// 12-hour clock by default ("6:36 PM"); h12 = false gives "18:36".
function fmt(date, timeZone, h12 = true) {
  return h12
    ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(date)
    : new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(date);
}

// Prayer times for the calendar day (in cfg.timeZone) that contains `date`.
function dayTimes(date, cfg) {
  const z = zoned(date, cfg.timeZone);
  const params = adhan.CalculationMethod[cfg.method || 'UmmAlQura']();
  params.madhab = cfg.madhab === 'Hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  // Umm al-Qura: Isha is 90 min after Maghrib, 120 min in Ramadan. adhan-js does not do the Ramadan change.
  if ((cfg.method || 'UmmAlQura') === 'UmmAlQura' && hijriMonth(date, cfg.timeZone) === 9) params.ishaInterval = 120;
  // adhan-js reads the y/m/d of the Date it is given; noon UTC keeps the day stable in any PC time zone.
  const pt = new adhan.PrayerTimes(new adhan.Coordinates(cfg.latitude, cfg.longitude),
    new Date(Date.UTC(z.y, z.m - 1, z.d, 12)), params);
  return {
    key: z.key,
    friday: z.weekday === 'Fri',
    ramadan: hijriMonth(date, cfg.timeZone) === 9,
    times: { fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr, asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha },
  };
}

// One prayer's plan: adhan, iqama, when to leave, and when you are back at the desk.
function prayerPlan(prayer, adhanAt, cfg, friday) {
  const key = prayer === 'dhuhr' && friday ? 'jumuah' : prayer;
  const wait = cfg.iqamaWait[key] ?? 20;
  const iqama = addMin(adhanAt, wait);
  const ride = Array.isArray(cfg.rideMinutes) ? cfg.rideMinutes[1] : cfg.rideMinutes;
  return {
    prayer, key, name: NAMES[key], adhan: adhanAt, iqama, wait,
    reminder: addMin(iqama, -cfg.reminderLeadMinutes),
    leaveBy: addMin(iqama, -ride),
    awayMinutes: cfg.awayMinutes[key] ?? 30,
  };
}

// All events for the day containing `date`: reminders, adhans and the sunrise alarm.
function dayEvents(date, cfg) {
  const day = dayTimes(date, cfg);
  const events = [];
  for (const p of PRAYERS) {
    const plan = prayerPlan(p, day.times[p], cfg, day.friday);
    // When the reminder falls on the adhan (within 3 minutes), one card does both jobs instead of two at once.
    const together = cfg.remind[p] && cfg.adhan && Math.abs(plan.reminder - plan.adhan) < 3 * 60000;
    if (cfg.remind[p] && !together) events.push({ id: `${day.key}-${p}-reminder`, type: 'reminder', at: plan.reminder, plan });
    if (cfg.adhan) events.push({ id: `${day.key}-${p}-adhan`, type: 'adhan', at: plan.adhan, plan, withReminder: together });
  }
  if (cfg.sunriseAlarm) {
    events.push({
      id: `${day.key}-sunrise-alarm`, type: 'sunrise',
      at: addMin(day.times.sunrise, -cfg.sunriseAlarmMinutesBefore),
      sunrise: day.times.sunrise, fajr: day.times.fajr,
    });
  }
  events.sort((a, b) => a.at - b.at);
  return { day, events };
}

// The next prayer whose iqama is still ahead of `now` (so Fajr counts until its iqama), looking into tomorrow if needed.
function nextPrayer(now, cfg) {
  for (const offset of [0, 1]) {
    const day = dayTimes(addMin(now, offset * 24 * 60), cfg);
    for (const p of PRAYERS) {
      const plan = prayerPlan(p, day.times[p], cfg, day.friday);
      if (plan.iqama > now) return plan;
    }
  }
  return null;
}

function untilText(ms) {
  const m = Math.max(0, Math.round(ms / MIN));
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

module.exports = { PRAYERS, NAMES, dayTimes, dayEvents, prayerPlan, nextPrayer, fmt, zoned, hijriMonth, untilText, addMin };
