// Renders one card (or the larger reading window), plays its sound, and recites the verse on request.
const $ = (id) => document.getElementById(id);
if (location.hash === '#reader') document.documentElement.classList.add('rd'); // known before the first paint: the Read window never slides
let ctx = null;
let stopSound = () => {};
let stopRecite = null;
let closing = false;
let busy = false; // reciting or hovering: the auto-dismiss timer waits

const audioCtx = () => (ctx ||= new AudioContext());

// The card's entrance: one clean wash of air, no notes. Soft noise that opens up and settles.
function wash(start, volume) {
  const c = audioCtx(), dur = 1.9;
  const buf = c.createBuffer(2, Math.floor(c.sampleRate * dur), c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = c.createBufferSource(); src.buffer = buf;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.6;
  lp.frequency.setValueAtTime(300, start);
  lp.frequency.exponentialRampToValueAtTime(2600, start + 0.55);
  lp.frequency.exponentialRampToValueAtTime(500, start + dur);
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
  const v = c.createGain();
  v.gain.setValueAtTime(0.0001, start);
  v.gain.exponentialRampToValueAtTime(0.16 * volume, start + 0.5);
  v.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(lp).connect(hp).connect(v).connect(c.destination);
  src.start(start); src.stop(start + dur);
}

// The whoosh the owner picked (assets/sounds/whoosh.wav): a little slower than recorded and quiet. The card glides in with it
// and the recitation starts while it is still moving. There is no exit sound (owner, 2026-12-14).
const whooshReady = window.prayer.whoosh().then((u) => (u ? audioCtx().decodeAudioData(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)) : null)).catch(() => null);
function whoosh(volume) {
  if (!volume) return;
  whooshReady.then((buf) => {
    const c = audioCtx(), t = c.currentTime + 0.03;
    if (!buf) return wash(t, volume); // no sound file: a soft wash of air instead
    const src = c.createBufferSource(); src.buffer = buf;
    const dur = buf.duration * 1.35;
    src.playbackRate.value = buf.duration / dur;
    const v = c.createGain(), N = 64, curve = new Float32Array(N), peak = 0.42 * volume;
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1);
      const up = Math.min(1, x / 0.1); // smooth start
      const down = Math.pow(Math.min(1, (1 - x) / 0.6), 1.6); // a long soft tail under the first words
      curve[i] = peak * up * up * (3 - 2 * up) * down;
    }
    v.gain.setValueCurveAtTime(curve, t, dur);
    src.connect(v).connect(c.destination);
    src.start(t); src.stop(t + dur + 0.05);
  }).catch((e) => console.error('whoosh', e.message));
}

function playSound(sound, volume) {
  if (!volume || !sound || sound.type === 'none') return null;
  if (sound.type === 'file') {
    const a = new Audio(sound.url);
    a.volume = volume; a.loop = !!sound.loop;
    a.play().catch((e) => console.error('audio', e));
    const cut = sound.loop ? setTimeout(() => a.pause(), 60000) : null;
    stopSound = () => { a.pause(); clearTimeout(cut); };
    return a;
  }
  whoosh(volume); // every card, sunrise too: no notes (owner, 2026-12-14)
  return null;
}

// A large, soft room: decaying stereo noise used as the echo's shape.
function roomImpulse(c, seconds = 3.4) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) * (i < c.sampleRate * 0.012 ? i / (c.sampleRate * 0.012) : 1);
    }
  }
  return buf;
}

// Recite the verse: a gentle fade in, a light room echo throughout, and at the end the voice fades
// while the echo swells and rings out.
async function recite(id, volume, onEnd, onStart) {
  const clip = await window.prayer.clip(id);
  if (!clip) throw new Error('no recording for ' + id);
  const c = audioCtx();
  await c.resume();
  const buffer = await c.decodeAudioData(clip.bytes);
  console.log(`recite ${id}: decoded ${buffer.duration.toFixed(2)} s, verse ${(clip.durationMs / 1000).toFixed(2)} s, lead ${clip.leadMs} ms`);
  const lead = Math.max(0, clip.leadMs / 1000 - 0.2);
  const dur = Math.min(buffer.duration - lead, clip.durationMs / 1000 + 0.28);
  // A very short ease-in (a fifth of a second): it hides the tail of the previous verse without swallowing the first word.
  const HOLD = 0.1, FADE_IN = 0.3, FADE_OUT = 1.1, TAIL = 6.0; // ease-in rises from silence like a J; the echo rings on for 5 s

  const src = c.createBufferSource(); src.buffer = buffer;
  const dry = c.createGain(), send = c.createGain(), wet = c.createGain(), master = c.createGain();
  const room = c.createConvolver(); room.buffer = roomImpulse(c, TAIL);
  src.connect(dry).connect(master);
  src.connect(send).connect(room).connect(wet).connect(master);
  master.connect(c.destination);
  master.gain.value = Math.max(0.35, volume || 0.8);
  wet.gain.value = 0.24;

  const t0 = c.currentTime + 0.05, t1 = t0 + dur;
  dry.gain.setValueAtTime(0, t0); dry.gain.setValueAtTime(0.0001, t0 + HOLD); // the first tenth of a second is fully silent
  dry.gain.exponentialRampToValueAtTime(1, t0 + FADE_IN);
  dry.gain.setValueAtTime(1, t1 - FADE_OUT);
  dry.gain.linearRampToValueAtTime(0, t1);
  send.gain.setValueAtTime(0, t0); send.gain.setValueAtTime(0.0001, t0 + HOLD); // the first tenth of a second is fully silent
  send.gain.exponentialRampToValueAtTime(0.55, t0 + FADE_IN);
  send.gain.setValueAtTime(0.55, Math.max(t0 + FADE_IN, t1 - 2.2));
  send.gain.linearRampToValueAtTime(1.9, t1 - 0.25); // the last words bloom into the room
  send.gain.linearRampToValueAtTime(0, t1);
  master.gain.setValueAtTime(master.gain.value, t1 + TAIL - 1.2); master.gain.linearRampToValueAtTime(0, t1 + TAIL); // the very end is eased to silence
  src.start(t0, lead, dur);
  if (onStart) onStart(0.05 + clip.leadMs / 1000 - lead, clip.durationMs / 1000); // seconds until the first word, and the length of the voice

  // the voice ends at `dur`; the echo rings on after it. The card starts to leave as the last word ends.
  const done = setTimeout(() => { stopRecite = null; onEnd(true); }, (0.05 + dur - 0.3) * 1000);
  stopRecite = () => {
    clearTimeout(done);
    master.gain.cancelScheduledValues(c.currentTime);
    master.gain.setTargetAtTime(0, c.currentTime, 0.12);
    setTimeout(() => { try { src.stop(); } catch { /* already stopped */ } }, 500);
    stopRecite = null; onEnd();
  };
}

// Leaving by itself (time is up, or a recitation he asked for has ended): the whole card dims and fades away slowly.
function fadeAway(withEcho) {
  if (closing) return;
  closing = true;
  stopSound();
  // No exit sound (owner, 2026-12-14). After a recitation the (invisible) window stays open until the echo has died away,
  // so no sound is ever cut by the window closing.
  if (withEcho) { window.prayer.fade(5000, 4800); return; }
  if (stopRecite) stopRecite();
  window.prayer.fade(3000, 1500); // the window itself fades (smooth whatever the card is drawing), then closes
}

// Another window started reciting: stop ours, also when our clip is still loading (it stops as soon as it has started).
let hushed = false;
window.prayer.onHush(() => { if (stopRecite) stopRecite(); else hushed = true; });

function close() {
  if (closing) return;
  closing = true;
  stopSound();
  if (stopRecite) stopRecite();
  $('card').classList.add('out');
  setTimeout(() => window.prayer.done(), 300);
}

// "Adjust the prayer names": drag the name, wheel or buttons for its size, edit or remove its marks, per prayer.
function nameEditor(p, st, defText, apply) {
  document.body.classList.add('edit');
  const ar = $('ar'), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const sizeNow = () => st.size || Math.round(parseFloat(getComputedStyle(ar.querySelector('.lo')).fontSize));
  let timer = null;
  const changed = () => { apply(); sizeOut.textContent = sizeNow() + ' px'; clearTimeout(timer); timer = setTimeout(() => window.prayer.nameStyle(st), 250); };
  // drag
  let from = null;
  ar.addEventListener('pointerdown', (e) => { from = { x: e.clientX - st.dx, y: e.clientY - st.dy }; ar.setPointerCapture(e.pointerId); e.preventDefault(); });
  ar.addEventListener('pointermove', (e) => { if (!from) return; st.dx = Math.round(e.clientX - from.x); st.dy = Math.round(e.clientY - from.y); changed(); });
  ar.addEventListener('pointerup', () => { from = null; });
  ar.addEventListener('wheel', (e) => { e.preventDefault(); st.size = Math.min(420, Math.max(30, sizeNow() + (e.deltaY < 0 ? 4 : -4))); changed(); }, { passive: false });
  // panel
  const LABEL = { fajr: 'الفجر', dhuhr: 'الظهر', jumuah: 'الجمعة', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء', sunrise: 'الشروق' }; // short, so all seven fit on one row
  const tabs = el('div', { className: 'ed-row' }, ...(p.editKeys || []).map((k) => {
    const b = el('button', { className: 'ed-b' + (k === p.nameKey ? ' on' : ''), textContent: LABEL[k] || k });
    b.addEventListener('click', () => { clearTimeout(timer); window.prayer.nameStyle(st); window.prayer.editSwitch(k); });
    return b;
  }));
  const sizeOut = el('span', { className: 'ed-v' });
  const btn = (t, fn) => { const b = el('button', { className: 'ed-b', textContent: t }); b.addEventListener('click', fn); return b; };
  const step = (d) => () => { st.size = Math.min(420, Math.max(30, sizeNow() + d)); changed(); };
  const nudge = (x, y) => () => { st.dx += x; st.dy += y; changed(); };
  const text = el('input', { className: 'ed-t', value: st.text || defText, dir: 'rtl', spellcheck: false });
  text.addEventListener('input', () => { st.text = text.value.trim(); changed(); });
  const font = el('select', { className: 'ed-b' }, ...[['', 'Font: Gulzar (C)'], ['Urdu Typesetting', 'Font: Urdu Typesetting (A, number 6)'], ['Noto Nastaliq Urdu', 'Font: Noto Nastaliq Urdu'], ['Aref Ruqaa', 'Font: Aref Ruqaa'], ['Amiri', 'Font: Amiri'], ['Scheherazade New', 'Font: Scheherazade New'], ['Lateef', 'Font: Lateef'], ['Katibeh', 'Font: Katibeh'], ['Mirza', 'Font: Mirza'], ['Rakkas', 'Font: Rakkas'], ['Surah Heading', 'Font: Surah heading (Fajr, Asr, Jumuah only)'], ['DecoType Thuluth', 'Font: Thuluth (needs Office)'], ['Aldhabi', 'Font: Aldhabi'], ['Traditional Arabic', 'Font: Traditional Arabic']]
    .map(([v, t]) => el('option', { value: v, textContent: t, selected: v === st.font })));
  font.addEventListener('change', () => { st.font = font.value; changed(); });
  const STRIP = /[\u064B-\u0652\u0670]/g;
  $('card').after(el('div', { className: 'ed' },
    el('div', { className: 'ed-h', textContent: 'Drag the name to place it. Scroll on it, or use the buttons, to resize. Changes save by themselves.' }),
    tabs,
    el('div', { className: 'ed-row' }, btn('Smaller', step(-4)), btn('Bigger', step(4)), sizeOut, btn('←', nudge(-2, 0)), btn('→', nudge(2, 0)), btn('↑', nudge(0, -2)), btn('↓', nudge(0, 2))),
    el('div', { className: 'ed-h', style: 'margin:10px 0 0', textContent: 'The text of the name: type here to change the word or any of its marks.' }),
    el('div', { className: 'ed-row' }, text),
    el('div', { className: 'ed-row' }, btn('Remove marks', () => { text.value = st.text = (st.text || defText).replace(STRIP, ''); changed(); }),
      btn('Full marks', () => { text.value = defText; st.text = ''; changed(); }), font),
    el('div', { className: 'ed-row' }, btn('Reset this prayer', () => { clearTimeout(timer); Object.assign(st, { dx: 0, dy: 0, size: 0, text: '', font: '' }); window.prayer.nameStyle(null); text.value = defText; font.value = ''; apply(); sizeOut.textContent = sizeNow() + ' px'; }),
      btn('Done', () => { clearTimeout(timer); window.prayer.nameStyle(st); window.prayer.done(); }))));
  document.fonts.ready.then(() => { sizeOut.textContent = sizeNow() + ' px'; });
}

// The ✕ and Escape are wired before anything else, so they work even if a later step of drawing the card fails.
$('close').addEventListener('click', close);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
// Self-check: say so in the log if anything ever lies on top of the ✕ (it has been covered more than once).
setTimeout(() => {
  const r = $('close').getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (top !== $('close')) console.error('close button is covered by', top && (top.id || top.className)); else console.info('close button reachable at', ((r.left + r.width / 2) / innerWidth).toFixed(4), ((r.top + r.height / 2) / innerHeight).toFixed(4));
}, 3200); // after the card has finished gliding in
window.addEventListener('error', (e) => console.error('card error', e.message));
window.addEventListener('unhandledrejection', (e) => console.error('card error', e.reason && e.reason.message));

(async () => {
  const p = await window.prayer.payload();
  if (!p) return window.prayer.done();
  const card = $('card');
  card.classList.add(p.theme);
  if (p.reader) document.body.classList.add('reader');
  $('eyebrow').textContent = p.eyebrow || '';
  { // two Arabic lines gliding past each other: "صلاة" (or the first word) above, the name below
    // full vowel marks for the calligraphic look
    const MARKS = { 'صلاة': 'صَلَاةُ', 'أذان': 'أَذَانُ', 'الفجر': 'الْفَجْرِ', 'الظهر': 'الظُّهْرِ', 'العصر': 'الْعَصْرِ', 'المغرب': 'الْمَغْرِبِ',
      'العشاء': 'الْعِشَاءِ', 'الجمعة': 'الْجُمُعَةِ', 'الشروق': 'الشُّرُوق' };
    const ar = (p.titleAr || '').trim().split(' ').map((w) => MARKS[w] || w).join(' '), i = ar.indexOf(' ');
    const lo = i > 0 ? ar.slice(i + 1) : ar; // only the prayer's name, no "صلاة" above it (owner, 2026-12-14)
    $('ar').textContent = '';
    if (lo) { const sp = document.createElement('span'); sp.className = 'lo'; sp.textContent = lo; $('ar').append(sp); }
    // his own placement, size, marks and font for this prayer's name
    const loEl = $('ar').querySelector('.lo'), st = { dx: 0, dy: 0, size: 0, text: '', font: '', ...(p.nameStyle || {}) };
    const applyName = () => {
      $('ar').style.transform = `translate(${st.dx}px, ${st.dy}px)`;
      loEl.style.fontSize = st.size ? st.size + 'px' : '';
      const pic = st.font === 'Surah Heading' && { fajr: 'J', asr: 'X', jumuah: 'c' }[p.nameKey]; // that font holds whole names, one per key
      loEl.classList.toggle('surah', !!pic);
      loEl.textContent = pic || st.text || lo;
      $('ar').style.fontFamily = st.font ? `"${st.font}", "Gulzar", "Urdu Typesetting", "Traditional Arabic", serif` : '';
    };
    if (loEl) applyName();
    if (p.edit && loEl) nameEditor(p, st, lo, applyName);
  }
  { // "now" gets its own soft pulse
    const m = /^(\S+) (now|in .+)$/.exec(p.title || ''); // "Asr" on one line, "now" / "in 20m" under it
    if (m) { $('title').textContent = ''; const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = m[1]; $('title').append(nm); const n = document.createElement('span'); n.className = m[2] === 'now' ? 'now' : 'now soon'; n.textContent = m[2]; $('title').append(n); }
    else $('title').textContent = p.title;
  }
  const bk = /^(Back in) (.+)$/.exec(p.sub || ''); // "Back in" on one line, the time under it
  if (bk) { $('sub').textContent = ''; const b = document.createElement('span'); b.className = 'bk'; b.textContent = bk[1]; $('sub').append(b); const t = document.createElement('span'); t.className = 'amt'; t.textContent = bk[2]; $('sub').append(t); }
  else $('sub').textContent = p.sub || '';
  // The English block steps in line by line: name widest, then "now", then "Back in", then the time.
  // Long names (Maghrib, Sunrise) get a smaller font so every card's block has about the same width.
  const fitLines = () => {
    const q = (s) => document.querySelector('.has-scene .lead ' + s);
    const fit = (el, target, lo, hi) => { if (!el) return 0; el.style.fontSize = hi + 'px'; const w = el.getBoundingClientRect().width; const f = Math.max(lo, Math.min(hi, hi * target / w)); el.style.fontSize = f + 'px'; return el.getBoundingClientRect().width; };
    const w1 = fit(q('.nm'), 112, 27, 42);
    if (!w1) return;
    const w2 = fit(q('.title .now'), w1 * 0.8, 20, 34) || w1;
    const w3 = fit(q('.bk'), Math.min(w1, w2) * 0.8, 14.5, 20) || w2;
    fit(q('.amt'), w3 * 0.62, 14.5, 20);
  };
  fitLines(); document.fonts.ready.then(fitLines); // the Read window too
  for (const [k, v] of p.rows || []) {
    const d = document.createElement('div');
    d.className = 'row';
    d.textContent = k;
    const b = document.createElement('b');
    b.textContent = v;
    d.append(b);
    $('rows').append(d);
  }

  const c = p.content;
  if (c) {
    const text = p.reader ? c.arFull : c.ar;
    $('verse').textContent = text;
    if (c.kind === 'hadith') $('verse').classList.add('hadith');
    if (!p.reader && text.length > 260) $('verse').classList.add('long');
    if ((p.showEnglish || p.reader) && c.en) $('meaning').textContent = c.en; else $('meaning').hidden = true; // no English in the data: Arabic only
    $('ref').textContent = `${c.ref} · ${String(c.refAr || '').replace(/[\s\d٠-٩:،,-]+$/, '')}`; // the number is shown once, with the English name
    if (c.canPlay) {
      const btn = $('play');
      btn.hidden = false;
      let asked = false; // he pressed Listen himself (the automatic start leaves the card up for its time)
      const idle = (finished) => { btn.classList.remove('playing'); $('card').classList.remove('reciting'); busy = false; if (finished === true && !p.reader) fadeAway(true); };
      btn.addEventListener('click', async (ev) => {
        asked = ev.isTrusted;
        if (stopRecite) return stopRecite();
        if (busy) return; // still loading the clip
        stopSound();
        btn.classList.add('playing'); busy = true; hushed = false; window.prayer.reciting();
        try { await recite(c.id, p.volume, idle, (lead, len) => {
            $('card').classList.add('reciting');
            // the name's float is paced to this verse: it reaches its resting place as the card begins to leave
            const lo = document.querySelector('.ar-name .lo');
            if (lo && !p.reader) for (const a of lo.getAnimations()) if (a.animationName === 'glide-lo') a.updatePlaybackRate(Math.max(0.5, Math.min(3, 24 / (len + 5))));
          }); if (hushed && stopRecite) stopRecite(); } catch (e) { console.error('recite', e.message); idle(); }
      });
    }
    $('read').addEventListener('click', () => window.prayer.read());
    // The verse starts by itself once the entrance wash has settled (not over an adhan recording or the sunrise alarm).
    const auto = p.autoRecite || (!p.reader && !p.persistent && p.volume > 0 && p.sound && p.sound.type !== 'file');
    if (auto && c.canPlay) setTimeout(() => { if (!closing && !busy) $('play').click(); }, 950); // the voice begins while the card is still gliding in
  } else {
    $('say').hidden = true;
  }

  if (p.scene) {
    card.classList.add('has-scene');
    $('scene').hidden = false; $('shade').hidden = false;
    const img = $('sceneImg');
    img.onload = () => img.classList.add('ok');
    img.onerror = () => { console.error('scene failed', p.scene); $('scene').hidden = true; $('shade').hidden = true; card.classList.remove('has-scene'); };
    img.src = p.scene;
    // 3D depth motion when this picture has a depth map; otherwise (or on any failure) the flat picture stays
    window.prayer.sceneDepth().then((d) => d && window.depthScene($('scene'), d.image, d.depth, () => { img.style.animation = 'none'; console.log('depth motion on'); }))
      .catch((e) => console.error('depth', e.message));
    $('fx').classList.add({ fajr: 'haze', sunrise: 'haze', dhuhr: 'sunlight', asr: 'sunlight', maghrib: 'flicker', isha: 'flicker' }[p.theme] || 'haze');
  } else {
    if (['fajr', 'sunrise'].includes(p.theme)) $('sun').hidden = false;
    if (p.theme === 'isha') $('stars').hidden = false;
  }
  if (p.persistent) $('bar').hidden = true;
  if (p.persistent && !p.reader && !p.edit) $('hint').hidden = false;

  // Tell the main process our height (card + body padding) so the window fits.
  const report = () => window.prayer.height(document.body.scrollHeight);
  report();
  new ResizeObserver(report).observe(card);
  document.fonts.ready.then(report);

  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('in')));
  const audio = playSound(p.sound, p.volume);

  // The top of the card and the ✕ dismiss it; the verse area is for reading and its buttons.
  if (!p.reader && !p.edit) $('head').addEventListener('click', close);

  if (!p.persistent) {
    // Auto-dismiss; an adhan file keeps the card up until it finishes. Hovering or reciting pauses the timer.
    let total = (p.seconds || 30) * 1000;
    if (audio && !audio.loop) {
      audio.addEventListener('loadedmetadata', () => { total = Math.max(total, audio.duration * 1000 + 2000); });
    }
    // A plain clock timer, not animation frames (those stop when Windows thinks the card is covered),
    // and the main process says where the mouse really is (a missed mouseleave must not hold the card forever).
    let elapsed = 0, last = Date.now(), hover = false, n = 0;
    $('bar').style.transition = 'transform .3s linear';
    const iv = setInterval(async () => {
      if (n++ % 2 === 0) { try { hover = await window.prayer.hover(); } catch { hover = false; } }
      const now = Date.now();
      if (!hover) elapsed += Math.min(now - last, 5000); // the recitation counts inside the time; a sleeping PC does not eat it all
      last = now;
      $('bar').style.transform = `scaleX(${Math.max(0, 1 - elapsed / total)})`;
      if (elapsed >= total && !busy) { clearInterval(iv); fadeAway(); } // never leaves in the middle of a recitation
    }, 250);
  }
})();
