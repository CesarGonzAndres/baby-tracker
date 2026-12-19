import './monitor.js';
import { t, setLang, setSex, getLang, applyStatic } from './i18n.js';
import { createStore, isLocal } from './store.js';
import { appConfig } from './app-config.js';
import * as purchases from './purchases.js';
import * as native from './native.js';
import { summary, nightOf, nightOverlap } from './stats.js';
import { renderAvatar } from './avatar.js';
import { icon } from './icons.js';
const isNightNow = (settings) => nightOverlap(Date.now(), Date.now() + 60000, nightOf(settings)) > 0;

const $ = (s) => document.querySelector(s);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
let store, events = [], settings = {}, unsub = null, babies = [], older = [], planInfo = null;
const loaded = () => [...events, ...older]; // live window + pages fetched from History

// ---------- formatting ----------
function dur(ms) {
  ms = Math.max(0, ms);
  if (ms < MIN) return getLang() === 'es' ? '<1m' : '<1m';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m`;
}
const ago = (ts) => (Date.now() - ts < MIN ? t('justNow') : t('ago', { t: dur(Date.now() - ts) }));
const clock = (ts) => new Date(ts).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
const sideName = (s) => t(s === 'L' ? 'left' : 'right');
const other = (s) => (s === 'L' ? 'R' : 'L');
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
// Milk amounts are stored in ml; this device can show them in fluid ounces instead (a setting, like the language).
const OZ = 29.5735;
let unit = localStorage.getItem('unit') || (navigator.language === 'en-US' ? 'oz' : 'ml');
const vnum = (ml) => (unit === 'oz' ? Math.round((ml / OZ) * 10) / 10 : Math.round(ml));
const vol = (ml) => `${vnum(ml)} ${unit}`;
const toMl = (v) => (unit === 'oz' ? Math.round(v * OZ) : Math.round(v));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- derived state ----------
const ofType = (type) => events.filter((e) => e.type === type); // events are newest first
const running = (type) => ofType(type).find((e) => e.end == null);
const lastDone = (type) => ofType(type).find((e) => e.end != null);
function todayCount(type) {
  const t0 = startOfToday();
  const list = ofType(type).filter((e) => e.start >= t0);
  if (type !== 'nursing') return list.length;
  // a side switch creates a new entry right after the last one; count it as one feed
  return list.filter((e, i) => { const prev = list[i + 1]; return !(prev && prev.end && e.start - prev.end < 5 * MIN); }).length;
}

// Awake windows = gaps between consecutive sleeps (newest first). The current one has end=null.
function wakeWindows() {
  const sleeps = ofType('sleep');
  const out = [];
  sleeps.forEach((s, i) => {
    if (s.end == null) return;
    const next = sleeps.slice(0, i).reverse().find((x) => x.start >= s.end); // the sleep right after this one
    out.push({ id: 'wake-' + s.id, type: 'wake', start: s.end, end: next ? next.start : null });
  });
  return out;
}

// ---------- wake window by age ----------
// Typical awake time between sleeps, in minutes. Source: Cleveland Clinic (health.clevelandclinic.org/wake-windows-by-age).
const WAKE_TABLE = [ // [age in days up to, min, max]
  [30, 30, 60], [90, 60, 120], [150, 75, 150], [210, 120, 240], [300, 150, 270], [365, 180, 360], [Infinity, 240, 360],
];
function ageDays() {
  if (!settings.birthDate) return null;
  const b = new Date(settings.birthDate + 'T00:00:00').getTime();
  return Math.max(0, Math.floor((Date.now() - b) / DAY));
}
function ageLabel(d) {
  if (d == null) return '';
  if (d < 60) { const w = Math.floor(d / 7); return t('ageWeeks', { w, d: d % 7 }); }
  const m = Math.floor(d / 30.44); const w = Math.floor((d - m * 30.44) / 7);
  return t('ageMonths', { m, w });
}
function wakeRange() {
  const d = ageDays(); if (d == null) return null;
  const [, min, max] = WAKE_TABLE.find(([upTo]) => d <= upTo);
  return { min: min * MIN, max: max * MIN };
}
// When the next nap should start, based on when she woke up. Null if asleep or unknown.
function nextNap() {
  const r = wakeRange(); if (!r || running('sleep')) return null;
  const last = lastDone('sleep'); if (!last) return null;
  return { from: last.end + r.min, to: last.end + r.max };
}
function renderNap() {
  const el = $('#nap'), n = nextNap();
  document.querySelector('[data-type=sleep]').classList.remove('due');
  if (!n) { el.classList.add('hidden'); return; }
  const now = Date.now();
  let msg, cls = '';
  if (now < n.from) msg = t('napSoon', { a: clock(n.from), b: clock(n.to), in: dur(n.from - now) });
  else if (now <= n.to) { msg = t('napNow', { b: clock(n.to) }); cls = 'due'; }
  else { msg = t('napLate', { t: dur(now - n.to) }); cls = 'late'; }
  el.className = 'nap ' + cls; el.textContent = msg;
  if (cls) document.querySelector('[data-type=sleep]').classList.add('due');
}

// Phone alert when the window opens. Works while the app is open or in the background;
// a fully closed app can't be woken without a push server.
let napTimer = null, napNotifiedFor = null;
function scheduleNapAlert() {
  clearTimeout(napTimer);
  const n = nextNap();
  if (native.isNative()) { // inside the app the reminder is a phone alarm, so it also rings with the app closed
    if (!n || localStorage.getItem('notify') !== '1') native.cancelNap();
    else native.scheduleNap(n.from, t('napAlertTitle', { n: settings.babyName || t('appName') }), t('napAlertBody', { b: clock(n.to) })).catch(() => {});
    return;
  }
  if (!n || localStorage.getItem('notify') !== '1' || window.Notification?.permission !== 'granted') return;
  const fire = async () => {
    if (napNotifiedFor === n.from) return; napNotifiedFor = n.from;
    const reg = await navigator.serviceWorker?.getRegistration();
    const title = t('napAlertTitle', { n: settings.babyName || t('appName') });
    const body = t('napAlertBody', { b: clock(n.to) });
    if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: 'nap', renotify: true });
    else new Notification(title, { body });
  };
  const wait = n.from - Date.now();
  if (wait <= 0) { if (Date.now() <= n.to) fire(); } else napTimer = setTimeout(fire, wait);
}

// ---------- home ----------
// Two boxes that are always on screen: how long she slept and how long she's been awake.
// The one that is happening now is highlighted; the other shows the last finished one.
function setStrip(boxes) {
  const el = $('#strip');
  el.classList.toggle('hidden', !boxes);
  document.querySelector('.hero').classList.toggle('has-strip', !!boxes); // the boxes replace the big number
  if (!boxes) return;
  el.innerHTML = boxes.map((b) => `<div class="box ${b.on ? 'on' : ''}"><small>${b.icon} ${esc(b.label)}</small><b>${esc(b.val)}</b><small>${esc(b.sub)}</small></div>`).join('');
}

function setIcon(sel, name) { const el = $(sel); if (el.dataset.i !== name) { el.dataset.i = name; el.innerHTML = icon(name, 34); } }
function renderHome() {
  const now = Date.now();
  renderLock();
  const sleepRun = running('sleep'), sleepLast = lastDone('sleep');
  if (sleepRun) {
    $('#hero-label').textContent = t('asleepFor');
    $('#hero-time').textContent = dur(now - sleepRun.start);
    const w = wakeWindows().find((x) => x.end === sleepRun.start);
    $('#hero-sub').textContent = t('since', { t: clock(sleepRun.start) });
    setStrip([
      { on: true, icon: '☾', label: t('sleeping'), val: dur(now - sleepRun.start), sub: t('since', { t: clock(sleepRun.start) }) },
      { icon: '☀', label: t('wasAwake'), val: w ? dur(w.end - w.start) : '–', sub: w ? `${clock(w.start)}–${clock(w.end)}` : '' },
    ]);
  } else if (sleepLast) {
    $('#hero-label').textContent = t('awakeFor');
    $('#hero-time').textContent = dur(now - sleepLast.end);
    $('#hero-sub').textContent = t('since', { t: clock(sleepLast.end) });
    setStrip([
      { icon: '☾', label: t('slept'), val: dur(sleepLast.end - sleepLast.start), sub: `${clock(sleepLast.start)}–${clock(sleepLast.end)}` },
      { on: true, icon: '☀', label: t('wake'), val: dur(now - sleepLast.end), sub: t('since', { t: clock(sleepLast.end) }) },
    ]);
  } else {
    $('#hero-label').textContent = '';
    $('#hero-time').textContent = '☾';
    $('#hero-sub').textContent = t('noData');
    setStrip(null);
  }

  // sleep tile
  const sleepTile = document.querySelector('[data-type=sleep]');
  sleepTile.classList.toggle('active', !!sleepRun);
  sleepTile.classList.toggle('awake', !sleepRun && !!sleepLast);
  setIcon('#sleep-icon', sleepRun ? 'sun' : 'moon');
  setIcon('#food-icon', running('nursing') ? 'nursing' : 'bottle');
  setIcon('#diaper-icon', 'diaper');
  for (const k of ['sleep', 'food', 'diaper']) document.querySelector(`[data-type=${k}]`).setAttribute('aria-label', t(k));
  $('#sleep-title').textContent = t('sleep');
  $('#sleep-time').textContent = '';
  $('#sleep-sub').textContent = sleepRun ? t('tapToWake') : t('tapToSleep');

  // food tile: latest of breast / formula / pumping
  const nRun = running('nursing');
  const food = [ofType('nursing')[0], ofType('bottle')[0], ofType('pump')[0]].filter(Boolean).sort((x, y) => y.start - x.start)[0];
  document.querySelector('[data-type=food]').classList.toggle('active', !!nRun);
  $('#food-title').textContent = nRun ? t('nursingNow') : t('food');
  $('#food-time').textContent = nRun ? t('since', { t: clock(nRun.start) }) : food ? clock(food.start) : '';
  $('#food-sub').textContent = nRun ? `${sideName(nRun.side)} · ${dur(now - nRun.start)}` : food ? `${ago(food.end ?? food.start)} · ${foodLabel(food)}` : t('never');

  const d = ofType('diaper')[0];
  $('#diaper-time').textContent = d ? clock(d.start) : '';
  $('#diaper-sub').textContent = d ? `${ago(d.start)} · ${t(d.kind)}` : t('never');

  $('#tile-screen').classList.toggle('hidden', !settings.screenTime);
  if (settings.screenTime) {
    const sc = ofType('screen')[0];
    $('#screen-time').textContent = sc ? clock(sc.start) : '';
    $('#screen-sub').textContent = sc ? t('screenToday', { m: mins(screenToday()) }) : t('never');
    $('#screen-count').textContent = ofType('screen').filter((e) => e.start >= startOfToday()).length || '';
  }
  for (const type of ['sleep', 'diaper']) $(`#${type}-count`).textContent = todayCount(type) || '';
  $('#food-count').textContent = todayCount('nursing') + todayCount('bottle') || '';
  $('#baby-name').textContent = settings.babyName || t('addName');
  $('#baby-name').classList.toggle('hidden', babies.length > 1);
  $('#baby-age').textContent = ageLabel(ageDays());
  renderAvatar($('#avatar'), events, t, undefined, settings.sex);
  renderNap();
  renderDaily();
  renderRecent();
  const dim = settings.dimNight !== false && isNightNow(settings);
  document.body.classList.toggle('night', dim);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dim ? '#090b14' : '#0e1013');
}

// Last few entries of today on Home, so the day reads as a short feed.
function renderRecent() {
  const t0 = startOfToday();
  const list = events.filter((e) => e.start >= t0 && e.type !== 'daily').slice(0, 5);
  $('#recent').classList.toggle('hidden', !list.length);
  $('#recent-list').innerHTML = list.map((e) => `<div class="feed-row"><span class="feed-ic ${e.type}" title="${esc(t(e.type))}">${icon(e.type === 'sleep' ? (sleepIcon(e) === '🌙' ? 'moon' : 'moonDay') : e.type, 20)}</span><span class="feed-main"><b>${esc(t(e.type))}</b><small>${esc(detail(e))}</small></span><span class="feed-time">${clock(e.start)}</span></div>`).join('');
}

// ---------- daily routine (shared checklist that resets every day) ----------
const dailyItems = () => (Array.isArray(settings.dailyItems) ? settings.dailyItems : []);
const dailyToday = (item) => ofType('daily').find((e) => e.item === item && e.start >= startOfToday());
function renderDaily() {
  const items = dailyItems();
  $('#daily').classList.toggle('hidden', !items.length);
  $('#daily-list').innerHTML = items.map((it, i) => {
    const d = dailyToday(it);
    return `<button class="chip ${d ? 'done' : ''}" data-i="${i}">${d ? '✓ ' : '○ '}${esc(it)}${d ? `<small>${clock(d.start)}${d.by ? ' · ' + esc(d.by) : ''}</small>` : ''}</button>`;
  }).join('');
}
$('#daily-list').onclick = (ev) => {
  const b = ev.target.closest('.chip'); if (!b) return;
  const item = dailyItems()[+b.dataset.i]; if (!item) return;
  const d = dailyToday(item);
  if (d) act(() => delU(d), t('dailyUndone', { x: item }));
  else act(() => addU({ type: 'daily', item, start: Date.now(), end: Date.now() }), t('dailyDone', { x: item }));
};
function renderDailyItems() {
  $('#daily-items').innerHTML = dailyItems().map((it, i) => `<div class="item-row"><span>${esc(it)}</span><button data-rm="${i}" aria-label="x">✕</button></div>`).join('');
}
$('#daily-items').onclick = (ev) => {
  const b = ev.target.closest('[data-rm]'); if (!b) return;
  store.saveSettings({ dailyItems: dailyItems().filter((_, i) => i !== +b.dataset.rm) });
};
$('#daily-add').onclick = () => {
  const v = $('#daily-new').value.trim(); if (!v) return;
  if (!dailyItems().includes(v)) store.saveSettings({ dailyItems: [...dailyItems(), v] });
  $('#daily-new').value = '';
};
$('#set-screen').onchange = (e) => { store.saveSettings({ screenTime: e.target.checked }); };
$('#set-dim').onchange = (e) => { store.saveSettings({ dimNight: e.target.checked }); };


// ---------- history ----------
const ICON = { daily: '✓', sleep: '☾', wake: '☀', nursing: '♡', pump: '💧', bottle: '🍼', diaper: '◌', screen: '📱' };
let filter = 'all', noMore = false;
const FOOD = ['nursing', 'bottle', 'pump'];
if (!['all', 'sleep', 'wake', 'food', 'diaper'].includes(filter)) filter = 'all';
const types = () => ['sleep', 'nursing', 'pump', 'bottle', 'diaper', ...(settings.screenTime ? ['screen'] : [])];
const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim() : `${m} min`);
const screenToday = () => ofType('screen').filter((e) => e.start >= startOfToday()).reduce((a, e) => a + (e.mins || 0), 0);
const foodLabel = (e) => (e.type === 'nursing' ? `${t('nursing')} · ${e.end ? dur(e.end - e.start) : t('running')}` : `${t(e.type)} · ${vol(e.ml)}`);
const sideLabel = (s) => (s === 'both' ? t('bothSides') : sideName(s));
// Night sleep gets a moon, daytime sleep a cloud-sun (the plain sun is already "awake").
function sleepIcon(e) {
  const end = e.end ?? Date.now();
  return nightOverlap(e.start, end, nightOf(settings)) * 2 >= end - e.start ? '🌙' : '🌤️';
}
function detail(e) {
  if (e.type === 'daily') return t('daily');
  if (e.type === 'sleep' || e.type === 'wake') return e.end ? dur(e.end - e.start) : `${t('running')} · ${dur(Date.now() - e.start)}`;
  if (e.type === 'nursing') return `${sideName(e.side)} · ${e.end ? dur(e.end - e.start) : t('running')}`;
  if (e.type === 'pump') return vol(e.ml);
  if (e.type === 'bottle') return vol(e.ml);
  if (e.type === 'screen') return mins(e.mins || 0);
  return t(e.kind);
}
function dayLabel(ts) {
  const t0 = startOfToday();
  if (ts >= t0) return t('today');
  if (ts >= t0 - DAY) return t('yesterday');
  return new Date(ts).toLocaleDateString(getLang(), { weekday: 'long', day: 'numeric', month: 'short' });
}
function renderHistory() {
  const list = $('#history-list');
  $('#filters').innerHTML = ['all', 'sleep', 'wake', 'food', 'diaper', ...(settings.screenTime ? ['screen'] : [])]
    .map((f) => `<button data-f="${f}" class="${f === filter ? 'on' : ''}">${f === 'all' ? t('all') : (f === 'food' ? '🍼' : ICON[f]) + ' ' + t(f)}</button>`).join('');
  const all = [...loaded(), ...wakeWindows()].sort((a, b) => b.start - a.start);
  const shown = filter === 'all' ? all : all.filter((e) => (filter === 'food' ? FOOD.includes(e.type) : e.type === filter));
  if (!shown.length) { list.innerHTML = `<p class="muted">${t('empty')}</p>`; return; }
  let html = '', lastDay = '';
  for (const e of shown.slice(0, 300)) {
    const day = dayLabel(e.start);
    if (day !== lastDay) { html += `<h3>${esc(day)}</h3>`; lastDay = day; }
    const time = clock(e.start) + (e.end && e.type !== 'bottle' && e.type !== 'pump' && e.type !== 'diaper' && e.type !== 'screen' ? `–${clock(e.end)}` : '');
    html += `<button class="row ${e.type === 'wake' ? 'wake' : ''}" data-id="${esc(e.id)}">
      <span class="row-icon">${e.type === 'sleep' ? sleepIcon(e) : ICON[e.type]}</span>
      <span class="row-main"><b>${esc(e.type === 'daily' ? e.item : t(e.type))}</b><small>${esc(detail(e))}${e.by ? ' · ' + esc(t('by', { n: e.by })) : ''}</small></span>
      <span class="row-time">${esc(time)}</span></button>`;
  }
  list.innerHTML = html + `<button class="ghost btn-link" id="btn-more">${t(noMore ? 'noMore' : 'loadMore')}</button>`;
}
$('#history-list').addEventListener('click', async (ev) => {
  if (!ev.target.closest('#btn-more') || noMore) return;
  const oldest = loaded().reduce((m, e) => Math.min(m, e.start), Date.now());
  const more = await store.eventsBefore(oldest);
  if (more.length < 100) noMore = true;
  older = older.concat(more); renderHistory();
});

function pushWidget() {
  if (!native.isNative()) return;
  const sl = running('sleep') || lastDone('sleep');
  const food = [ofType('nursing')[0], ofType('bottle')[0], ofType('pump')[0]].filter(Boolean).sort((x, y) => y.start - x.start)[0];
  native.updateWidget({ name: settings.babyName || '', sleeping: !!running('sleep'), sleepAt: sl ? (running('sleep') ? sl.start : sl.end) : 0, food: food?.start || 0, diaper: ofType('diaper')[0]?.start || 0 });
}
function render() {
  scheduleNapAlert(); renderHome(); pushWidget();
  if (!$('#view-history').classList.contains('hidden')) renderHistory();
  if (!$('#view-summary').classList.contains('hidden')) renderSummary();
}

// ---------- summary ----------
let period = 'week';
const hm = (ms) => (ms == null ? '–' : dur(ms));
const num = (v, d = 1) => (v == null ? '–' : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(getLang()));
// Neutral change marker: no good/bad colours, since "more" isn't always better.
function delta(cur, prev) {
  if (cur == null || prev == null || prev === 0) return '';
  const p = Math.round(((cur - prev) / prev) * 100);
  if (Math.abs(p) < 3) return `<small class="d">${t('same')}</small>`;
  return `<small class="d">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</small>`;
}
// Rows: [label, value text, delta html]
function summaryRows(c, p) {
  const pv = (f) => (p ? f(p) : null);
  const rows = {
    sleep: [
      [t('sleepPerDay'), hm(c.sleep.perDayMs), delta(c.sleep.perDayMs, pv((x) => x.sleep.perDayMs))],
      [t('nightDay'), `${hm(c.sleep.nightPerDayMs)} · ${hm(c.sleep.dayPerDayMs)}`, delta(c.sleep.nightPerDayMs, pv((x) => x.sleep.nightPerDayMs))],
      [t('longestSleep'), hm(c.sleep.longestMs), ''],
      [t('napsPerDay'), `${num(c.sleep.napsPerDay)} · ${hm(c.sleep.avgNapMs)}`, delta(c.sleep.napsPerDay, pv((x) => x.sleep.napsPerDay))],
      [t('avgWake'), c.wake.count ? hm(c.wake.avgMs) : '–', delta(c.wake.avgMs, pv((x) => x.wake.avgMs))],
    ],
    bottle: [
      [t('mlPerDay'), vol(c.bottle.perDayMl), delta(c.bottle.perDayMl, pv((x) => x.bottle.perDayMl))],
      [t('bottlesPerDay'), `${num(c.bottle.perDayCount)} · ${c.bottle.avgMl ? vol(c.bottle.avgMl) : '–'}`, delta(c.bottle.perDayCount, pv((x) => x.bottle.perDayCount))],
      [t('gapBetween'), hm(c.bottle.avgGapMs), ''],
    ],
    nursing: [
      [t('nursingPerDay'), `${num(c.nursing.perDayCount)} · ${hm(c.nursing.perDayMs)}`, delta(c.nursing.perDayCount, pv((x) => x.nursing.perDayCount))],
    ],
    pump: [
      [t('pumpMlPerDay'), vol(c.pump.perDayMl), delta(c.pump.perDayMl, pv((x) => x.pump.perDayMl))],
      [t('pumpPerDay'), `${num(c.pump.perDayCount)} · ${c.pump.avgMl ? vol(c.pump.avgMl) : '–'}`, delta(c.pump.perDayCount, pv((x) => x.pump.perDayCount))],
    ],
    diaper: [
      [t('diapersPerDay'), num(c.diaper.perDay), delta(c.diaper.perDay, pv((x) => x.diaper.perDay))],
      [t('peePerDay'), num(c.diaper.peePerDay), delta(c.diaper.peePerDay, pv((x) => x.diaper.peePerDay))],
      [t('pooPerDay'), num(c.diaper.pooPerDay), delta(c.diaper.pooPerDay, pv((x) => x.diaper.pooPerDay))],
    ],
  };
  if (!c.pump.count) delete rows.pump;
  if (!c.nursing.count) delete rows.nursing;
  return rows;
}

// Plain-language reading of the week. Only what the numbers show: no diagnoses, and nothing when there is too little data.
const SLEEP_REF = [[120, 14, 17], [365, 12, 15], [Infinity, 11, 14]]; // total sleep per 24h by age in days (Sleep Foundation, general reference)
function insights(cur, prev, series) {
  if (!cur || cur.days < 3) return [];
  const out = [];
  const chg = (a, b) => (a == null || b == null || b === 0 ? null : (a - b) / b);
  const pct = (c) => Math.round(Math.abs(c) * 100);
  const comp = prev && prev.days >= 5;
  // sleep
  const sl = cur.sleep.perDayMs;
  if (sl > 0) {
    out.push(['💤', t('inSleep', { h: hm(sl) })]);
    const ad = ageDays();
    if (ad != null) { const [, lo, hi] = SLEEP_REF.find(([u]) => ad <= u); const h = sl / HOUR; out.push(['', t(h < lo ? 'inSleepBelow' : h > hi ? 'inSleepAbove' : 'inSleepIn', { lo, hi })]); }
    const c = comp ? chg(sl, prev.sleep.perDayMs) : null;
    if (c != null && Math.abs(c) >= 0.1) out.push(['', t(c > 0 ? 'inSleepUp' : 'inSleepDown', { p: pct(c) })]);
    if (cur.sleep.nightPerDayMs > 0) out.push(['', t('inNightDay', { n: hm(cur.sleep.nightPerDayMs), d: hm(cur.sleep.dayPerDayMs) })]);
    const cn = comp ? chg(cur.sleep.nightPerDayMs, prev.sleep.nightPerDayMs) : null;
    if (cn != null && Math.abs(cn) >= 0.1) out.push(['', t(cn > 0 ? 'inNightUp' : 'inNightDown', { p: pct(cn) })]);
    if (cur.sleep.longestMs) out.push(['', t('inLongest', { t: hm(cur.sleep.longestMs) })]);
    if (series) { const best = [...series].sort((a, b) => b.sleep - a.sleep)[0]; if (best && best.sleep > 0) out.push(['', t('inBestDay', { d: new Date(best.from).toLocaleDateString(getLang(), { weekday: 'long' }), h: hm(best.sleep) })]); }
  }
  if (cur.wake.count >= 3) {
    const c = comp ? chg(cur.wake.avgMs, prev.wake.avgMs) : null;
    out.push(['☀️', t('inWake', { t: hm(cur.wake.avgMs) }) + (c != null && Math.abs(c) >= 0.15 ? ' ' + t(c > 0 ? 'inWakeUp' : 'inWakeDown', { p: pct(c) }) : '')]);
  }
  // bottle
  if (cur.bottle.count >= 3) {
    const c = comp ? chg(cur.bottle.perDayMl, prev.bottle.perDayMl) : null;
    out.push(['🍼', t('inBottle', { ml: vol(cur.bottle.perDayMl), n: num(cur.bottle.perDayCount), avg: vol(cur.bottle.avgMl) }) + (c != null && Math.abs(c) >= 0.1 ? ' ' + t(c > 0 ? 'inBottleUp' : 'inBottleDown', { p: pct(c) }) : '')]);
    if (cur.bottle.avgGapMs) out.push(['', t('inGap', { t: hm(cur.bottle.avgGapMs) })]);
  }
  if (cur.pump.count >= 2) out.push(['💧', t('inPump', { ml: vol(cur.pump.perDayMl), n: num(cur.pump.perDayCount), avg: vol(cur.pump.avgMl) })]);
  // diapers
  if (cur.diaper.count >= 3) {
    out.push(['◌', t('inDiaper', { n: num(cur.diaper.perDay), pee: num(cur.diaper.peePerDay), poo: num(cur.diaper.pooPerDay) })]);
    const c = comp ? chg(cur.diaper.peePerDay, prev.diaper.peePerDay) : null;
    if (c != null && c <= -0.3 && prev.diaper.peePerDay >= 4) out.push(['', t('inPeeLess')]);
    if (cur.diaper.pooPerDay === 0 && cur.days >= 5) out.push(['', t('inNoPoo')]);
  }
  if (comp && out.length) {
    const keys = [chg(sl, prev.sleep.perDayMs), chg(cur.bottle.perDayMl, prev.bottle.perDayMl), chg(cur.diaper.perDay, prev.diaper.perDay)].filter((x) => x != null);
    if (keys.length >= 2 && keys.every((x) => Math.abs(x) < 0.07)) out.unshift(['✨', t('inStable')]);
  }
  if (cur.days < 7) out.push(['', t('inFewDays', { n: cur.days })]);
  return out;
}
function bars(series, key, fmt) {
  const max = Math.max(1, ...series.map((s) => s[key]));
  return `<div class="bars">${series.map((s) => `<div class="bar"><i style="height:${Math.round((s[key] / max) * 62)}%"></i><b>${fmt(s[key])}</b><small>${new Date(s.from).toLocaleDateString(getLang(), { weekday: 'narrow' })}</small></div>`).join('')}</div>`;
}
// One 24h strip: sleep as blocks, feeds as gold dots (top), diapers as small dots (bottom).
function dayStrip(day) {
  const end = addDaysTs(day, 1), now = Date.now();
  const pct = (ts) => Math.max(0, Math.min(100, ((ts - day) / (end - day)) * 100));
  let h = '';
  for (const e of events) {
    if (e.type === 'sleep') {
      const s = Math.max(e.start, day), f = Math.min(e.end ?? now, end);
      if (f > s) h += `<i class="sl" style="left:${pct(s)}%;width:${Math.max(0.6, pct(f) - pct(s))}%"></i>`;
    } else if (e.start >= day && e.start < end) {
      if (e.type === 'nursing' || e.type === 'bottle' || e.type === 'pump') h += `<i class="f ${e.type === 'pump' ? 'p' : ''}" style="left:${pct(e.start)}%"></i>`;
      else if (e.type === 'diaper') h += `<i class="d" style="left:${pct(e.start)}%"></i>`;
    }
  }
  if (now >= day && now < end) h += `<i class="now" style="left:${pct(now)}%"></i>`;
  return `<div class="tl">${h}</div>`;
}
const addDaysTs = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
function rhythmCard() {
  const today = startOfToday();
  const axis = `<div class="tl-axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>`;
  const legend = `<p class="legend"><span><i style="background:#7a5cf0"></i>${t('sleep')}</span><span><i style="background:var(--gold);border-radius:50%"></i>${t('food')}</span><span><i style="background:#9aa3c7;border-radius:50%"></i>${t('diaper')}</span></p>`;
  if (period === 'day') return `<section class="card"><h3>🕒 ${t('rhythmTitle')}</h3>${dayStrip(today)}${axis}${legend}</section>`;
  const rows = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysTs(today, -i);
    rows.push(`<div class="tl-row"><span>${new Date(d).toLocaleDateString(getLang(), { weekday: 'short' })}</span>${dayStrip(d)}</div>`);
  }
  return `<section class="card"><h3>🕒 ${t('rhythmWeek')}</h3>${rows.join('')}<div class="tl-row"><span></span>${axis}</div>${legend}</section>`;
}
function nightBars(series) {
  const max = Math.max(1, ...series.map((s) => s.sleep));
  return `<div class="bars">${series.map((s) => `<div class="bar"><b>${s.sleep ? num(s.sleep / HOUR) + 'h' : ''}</b><i class="day" style="height:${Math.round((s.day / max) * 62)}%"></i><i class="night" style="height:${Math.round((s.night / max) * 62)}%"></i><small>${new Date(s.from).toLocaleDateString(getLang(), { weekday: 'narrow' })}</small></div>`).join('')}</div>`
    + `<p class="legend"><span><i style="background:#3b3399"></i>${t('nightLabel')}</span><span><i style="background:#7a5cf0"></i>${t('dayLabel2')}</span></p>`;
}
function renderSummary() {
  document.querySelectorAll('#period button').forEach((b) => b.classList.toggle('on', b.dataset.p === period));
  const { cur, prev, series } = summary(events, period, Date.now(), nightOf(settings));
  const body = $('#summary-body');
  if (!cur) { body.innerHTML = `<p class="muted">${t('summaryEmpty')}</p>`; return; }
  const rows = summaryRows(cur, prev);
  const card = (icon, title, list, extra = '') => `<section class="card"><h3>${icon} ${esc(title)}</h3>${list.map(([l, v, d]) => `<div class="stat"><span>${esc(l)}</span><b>${esc(v)}</b>${d || '<small></small>'}</div>`).join('')}${extra}</section>`;
  const note = period === 'week'
    ? `<p class="muted small center">${cur.days < 7 ? t('daysSoFar', { n: cur.days }) + ' · ' : ''}${prev ? t('vsPrev') : t('noPrev')}</p>`
    : `<p class="muted small center">${t('todaySoFar')}</p>`;
  const ins = period === 'week' ? insights(cur, prev, series) : [];
  const insCard = ins.length ? `<section class="card ins"><h3>✨ ${t('insTitle')}</h3>${ins.map(([i, x]) => `<p>${i ? `<span>${i}</span>` : ''}${esc(x)}</p>`).join('')}</section>` : '';
  body.innerHTML = note + rhythmCard() + insCard
    + card('☾', t('sleep'), rows.sleep, series ? `<p class="chart-t">${t('nightByDay')}</p>${nightBars(series)}` : '')
    + card('🍼', t('bottle'), rows.bottle, series ? `<p class="chart-t">${t('mlByDay', { u: unit })}</p>${bars(series, 'ml', (v) => (v ? vnum(v) : ''))}` : '')
    + (rows.nursing ? card('♡', t('nursing'), rows.nursing) : '')
    + (rows.pump ? card('💧', t('pump'), rows.pump) : '')
    + card('◌', t('diaper'), rows.diaper)
    + screenCard()
    + `<p class="muted small center">${t('notMedical')}</p>`;
}
function screenCard() {
  if (!settings.screenTime) return '';
  const days = period === 'week' ? 7 : 1, from = startOfToday() - (days - 1) * DAY;
  const total = ofType('screen').filter((e) => e.start >= from).reduce((a, e) => a + (e.mins || 0), 0);
  const label = period === 'week' ? t('screenAvg', { m: '' }).replace(/[:\s]*$/, '') : t('screenToday', { m: '' }).trim();
  return `<section class="card"><h3>📱 ${esc(t('screen'))}</h3><div class="stat"><span>${esc(label)}</span><b>${esc(mins(Math.round(total / days)))}</b><small></small></div></section>`;
}
function summaryText() {
  const { cur, prev } = summary(events, period, Date.now(), nightOf(settings));
  if (!cur) return '';
  const rows = summaryRows(cur, prev);
  const name = settings.babyName || t('appName');
  const head = `${name}${ageDays() != null ? ' (' + ageLabel(ageDays()) + ')' : ''} · ${period === 'week' ? t('periodWeek') : t('periodDay')}`;
  const strip = (h) => h.replace(/<[^>]+>/g, '');
  const lines = [head, ''];
  if (period === 'week') { const ins = insights(cur, prev, summary(events, 'week', Date.now(), nightOf(settings)).series); if (ins.length) { lines.push(t('insTitle').toUpperCase()); ins.forEach(([, x]) => lines.push('- ' + x)); lines.push(''); } }
  for (const [key, list] of Object.entries(rows)) {
    lines.push(t(key === 'sleep' ? 'sleep' : key === 'bottle' ? 'bottle' : key === 'nursing' ? 'nursing' : key === 'pump' ? 'pump' : 'diaper').toUpperCase());
    for (const [l, v, d] of list) lines.push(`- ${l}: ${v}${strip(d) ? ' (' + strip(d) + ')' : ''}`);
    lines.push('');
  }
  lines.push(t('notMedical'));
  return lines.join('\n');
}
$('#period').onclick = (ev) => { const b = ev.target.closest('[data-p]'); if (b) { period = b.dataset.p; renderSummary(); } };
$('#btn-share').onclick = async () => {
  const text = summaryText(); if (!text) return toast(t('summaryEmpty'));
  try {
    if (await native.shareText(text, t('summary'))) return;
    if (navigator.share) await navigator.share({ title: t('summary'), text });
    else { await navigator.clipboard.writeText(text); toast(t('copied')); }
  } catch (e) { if (e.name !== 'AbortError') { try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { toast(t('shareFailed')); } } }
};

// ---------- sheet (bottom panel) ----------
function openSheet(html, bind) {
  $('#sheet').innerHTML = html;
  $('#sheet').classList.remove('hidden');
  $('#sheet-backdrop').classList.remove('hidden');
  bind?.($('#sheet'));
  if (!history.state?.sheet) history.pushState({ sheet: true }, '');
}
function closeSheet(fromBack) {
  if ($('#sheet').classList.contains('hidden')) return;
  $('#sheet').classList.add('hidden'); $('#sheet-backdrop').classList.add('hidden'); clearInterval(sheetTimer);
  if (!fromBack && history.state?.sheet) history.back();
}
window.addEventListener('popstate', () => closeSheet(true));
// iOS: keep the sheet above the on-screen keyboard and the focused field in view.
if (window.visualViewport) {
  const vv = window.visualViewport, root = document.documentElement;
  const fit = () => {
    // a pinch-zoom also shrinks the visual viewport, so only count the gap as a keyboard while a field has focus
    const typing = document.activeElement?.matches('input:not([type=checkbox]), select, textarea');
    const kb = typing ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    root.style.setProperty('--kb', kb + 'px'); root.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    root.classList.toggle('kb', kb > 80);
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  document.addEventListener('focusin', fit); document.addEventListener('focusout', () => setTimeout(fit, 50)); fit();
}
$('#sheet').addEventListener('focusin', (ev) => {
  if (ev.target.matches('input, select')) setTimeout(() => { if (ev.target.isConnected && document.activeElement === ev.target) ev.target.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 300);
});
let sheetTimer;
$('#sheet-backdrop').onclick = () => closeSheet();

function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button id="undo">${t('undo')}</button>` : ''}`;
  el.classList.remove('hidden');
  if (undo) el.querySelector('#undo').onclick = () => { el.classList.add('hidden'); undo(); toast(t('undone')); };
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), undo ? 6000 : 1800);
}
const vibrate = () => native.haptic();
// Runs a change, then offers to undo it. `fn` returns an undo function.
async function act(fn, msg = t('saved')) {
  if (isLocked()) { toast(t('lockedToast')); openPaywall(); return; }
  try { const undo = await fn(); vibrate(); toast(msg, typeof undo === 'function' ? undo : null); }
  catch (e) { console.error(e); toast(e.message || 'Error'); }
}
const addU = async (ev) => { const id = await store.add(ev); return () => store.remove(id); };
const updU = async (e, patch) => {
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, e[k] ?? null]));
  await store.update(e.id, patch); older = older.map((x) => (x.id === e.id ? { ...x, ...patch } : x)); return () => store.update(e.id, before);
};
const delU = async (e) => { const { id, ...rest } = e; await store.remove(id); older = older.filter((x) => x.id !== id); return () => store.add(rest); };
window.addEventListener('store-error', (ev) => toast(ev.detail?.code === 'permission-denied' ? t('notAllowed') : (ev.detail?.message || 'Error')));

// ---------- tile actions ----------
function onSleep() {
  const r = running('sleep'), last = lastDone('sleep');
  const since = r ? r.start : last?.end;
  const minStart = r ? r.start : (last?.end ?? 0);
  const offsets = [0, 5, 10, 15, 30].filter((m) => Date.now() - m * MIN > minStart);
  openSheet(`<h3>${r ? t('asleepFor') : t('awakeFor')}</h3>
    <div class="big-timer" id="st">${since ? dur(Date.now() - since) : '–'}</div>
    <p class="muted center">${r ? t('wokeUpWhen') : t('fellAsleepWhen')}</p>
    <div class="choice offsets">${offsets.map((m) => `<button data-m="${m}" class="${m === 0 ? 'suggest' : ''}">${m === 0 ? t('now') : t('minAgo', { m })}</button>`).join('')}</div>
    ${r ? `<div class="sheet-actions"><button class="danger" id="sc">${t('cancelSleep')}</button></div>` : ''}`, (s) => {
    if (since) sheetTimer = setInterval(() => { const el = s.querySelector('#st'); if (el) el.textContent = dur(Date.now() - since); }, 1000);
    s.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => {
      const at = Date.now() - b.dataset.m * MIN; closeSheet();
      if (r) act(async () => {
        const others = ofType('sleep').filter((x) => x.end == null && x.id !== r.id);
        for (const o of others) await store.update(o.id, { end: at }); // both phones may have started one
        return updU(r, { end: at });
      }, t('stopSleep'));
      else act(() => addU({ type: 'sleep', start: at, end: null }), t('sleeping'));
    });
    s.querySelector('#sc')?.addEventListener('click', () => { closeSheet(); act(() => delU(r), t('deleted')); });
  });
}

// ---------- food: one tile, pick Breast / Formula / Pumping ----------
function nursingRunning(r) {
  openSheet(`<h3>${t('nursingNow')}</h3>
      <div class="big-timer" id="nt">${dur(Date.now() - r.start)}</div>
      <p class="muted center">${sideName(r.side)}</p>
      <div class="sheet-actions">
        <button class="ghost" id="ns">${t('switchSide', { s: sideName(other(r.side)) })}</button>
        <button class="primary" id="nx">${t('stop')}</button>
      </div>
      <div class="sheet-actions"><button class="danger" id="nc">${t('cancelEntry')}</button></div>`, (s) => {
    sheetTimer = setInterval(() => { const el = s.querySelector('#nt'); if (el) el.textContent = dur(Date.now() - r.start); }, 1000);
    s.querySelector('#nx').onclick = () => { closeSheet(); act(() => updU(r, { end: Date.now() })); };
    s.querySelector('#nc').onclick = () => { closeSheet(); act(() => delU(r), t('deleted')); };
    s.querySelector('#ns').onclick = () => {
      closeSheet(); const now = Date.now();
      act(async () => { const u1 = await updU(r, { end: now }); const u2 = await addU({ type: 'nursing', side: other(r.side), start: now, end: null }); return () => { u2(); u1(); }; }, sideName(other(r.side)));
    };
  });
}
const mlBody = (type, opts, max, sideChoice) => {
  if (unit === 'oz') opts = (type === 'pump' ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6]).map((o) => Math.round(o * OZ)); // whole-ounce shortcuts
  const last = ofType(type)[0];
  const lastMl = last?.ml;
  const html = `${sideChoice ? `<div class="choice three" id="pside">${['L', 'R', 'both'].map((k) => `<button data-s="${k}" class="${k === (last?.side || 'both') ? 'on' : ''}">${sideLabel(k)}</button>`).join('')}</div>` : ''}
    <div class="choice three">${opts.map((v) => `<button data-ml="${v}" class="${v === lastMl ? 'suggest' : ''}">${vol(v)}</button>`).join('')}</div>
    <div class="inline"><input id="mlc" type="number" inputmode="decimal" step="${unit === 'oz' ? '0.5' : '1'}" min="0.5" max="${vnum(max)}" placeholder="${unit}" value="${lastMl && !opts.includes(lastMl) ? vnum(lastMl) : ''}"><button class="primary" id="mls">${t('save')}</button></div>`;
  const bind = (s) => {
    let side = last?.side || 'both';
    s.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { side = b.dataset.s; s.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); });
    const save = (ml) => { if (!(ml > 0)) return; closeSheet(); act(() => addU({ type, ml, ...(sideChoice ? { side } : {}), start: Date.now(), end: Date.now() })); };
    s.querySelectorAll('[data-ml]').forEach((b) => b.onclick = () => save(+b.dataset.ml));
    s.querySelector('#mls').onclick = () => save(toMl(+s.querySelector('#mlc').value));
  };
  return { html, bind };
};
function foodBody(tab) {
  if (tab === 'bottle') return mlBody('bottle', [30, 60, 90, 120, 150, 180], 500, false);
  if (tab === 'pump') return mlBody('pump', [30, 60, 90, 120, 150], 600, false);
  const last = ofType('nursing')[0];
  const next = last ? other(last.side) : 'L';
  return {
    html: `${last ? `<p class="muted center">${t('nextSide', { s: sideName(next) })}</p>` : ''}
    <div class="choice two">
      <button data-side="L" class="${next === 'L' ? 'suggest' : ''}">${t('left')}</button>
      <button data-side="R" class="${next === 'R' ? 'suggest' : ''}">${t('right')}</button>
    </div>`,
    bind: (s) => s.querySelectorAll('[data-side]').forEach((b) => b.onclick = () => {
      closeSheet(); act(() => addU({ type: 'nursing', side: b.dataset.side, start: Date.now(), end: null }), t('nursingNow'));
    }),
  };
}
let foodTab = null;
function onFood(tab) {
  const r = running('nursing');
  if (r) return nursingRunning(r);
  const tabs = ['nursing', 'bottle', 'pump'];
  tab = tab || (tabs.includes(foodTab) ? foodTab : tabs[0]);
  foodTab = tab;
  const body = foodBody(tab);
  const lastMl = [ofType('bottle')[0], ofType('pump')[0]].filter(Boolean).sort((x, y) => y.start - x.start)[0];
  openSheet(`<h3>${t('food')}</h3>
    ${lastMl ? `<button class="repeat" id="repeat">↻ ${t('repeatLast', { x: `${t(lastMl.type)} ${vol(lastMl.ml)}` })}</button>` : ''}
    ${tabs.length > 1 ? `<div class="choice three" id="ftabs">${tabs.map((k) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t(k)}</button>`).join('')}</div>` : ''}
    <p class="muted center small">${t(tab === 'nursing' ? 'foodHintBreast' : tab === 'bottle' ? 'foodHintFormula' : 'foodHintPump', { u: unit })}</p>
    ${body.html}`, (s) => {
    s.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => onFood(b.dataset.tab));
    s.querySelector('#repeat')?.addEventListener('click', () => { closeSheet(); act(() => addU({ type: lastMl.type, ml: lastMl.ml, start: Date.now(), end: Date.now() })); });
    body.bind(s);
  });
}

function onDiaper() {
  openSheet(`<h3>${t('whichDiaper')}</h3>
    <div class="choice three">${['pee', 'poo', 'both'].map((k) => `<button data-k="${k}">${t(k)}</button>`).join('')}</div>`, (s) => {
    s.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => {
      closeSheet(); act(() => addU({ type: 'diaper', kind: b.dataset.k, start: Date.now(), end: Date.now() }));
    });
  });
}

function onScreen() {
  const opts = [15, 30, 45, 60, 90, 120];
  openSheet(`<h3>📱 ${t('screen')}</h3><p class="muted center small">${t('screenToday', { m: mins(screenToday()) })}</p>
    <div class="choice three">${opts.map((v) => `<button data-m="${v}">${mins(v)}</button>`).join('')}</div>
    <div class="inline"><input id="scm" type="number" inputmode="numeric" min="1" max="600" placeholder="${t('screenMins')}"><button class="primary" id="scs">${t('save')}</button></div>`, (s) => {
    const save = (m) => { if (!(m > 0)) return; closeSheet(); act(() => addU({ type: 'screen', mins: m, start: Date.now(), end: Date.now() })); };
    s.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => save(+b.dataset.m));
    s.querySelector('#scs').onclick = () => save(+s.querySelector('#scm').value);
  });
}
const TAP = { sleep: onSleep, food: onFood, diaper: onDiaper, screen: onScreen };
document.querySelectorAll('.tile').forEach((el) => el.onclick = () => TAP[el.dataset.type]());

// ---------- edit / add ----------
const toLocalInput = (ts) => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v) => (v ? new Date(v).getTime() : null);

function openEditor(e) {
  const isNew = !e.id;
  const hasEnd = e.type === 'sleep' || e.type === 'nursing';
  openSheet(`<h3>${ICON[e.type]} ${esc(e.type === 'daily' ? e.item : t(e.type))} · ${isNew ? t('newEntry') : t('editEntry')}</h3>
    <label class="field">${t('start')}<input id="es" type="datetime-local" value="${toLocalInput(e.start)}"></label>
    ${hasEnd ? `<label class="field">${t('end')}<input id="ee" type="datetime-local" value="${e.end ? toLocalInput(e.end) : ''}"></label>` : ''}
    ${e.type === 'nursing' ? `<label class="field">${t('side')}<select id="eside"><option value="L">${t('left')}</option><option value="R">${t('right')}</option></select></label>` : ''}
    ${e.type === 'bottle' || e.type === 'pump' ? `<label class="field">${t('amount', { u: unit })}<input id="eml" type="number" inputmode="decimal" step="${unit === 'oz' ? '0.5' : '1'}" min="0.5" value="${e.ml ? vnum(e.ml) : ''}"></label>` : ''}
    ${e.type === 'screen' ? `<label class="field">${t('screenMins')}<input id="emin" type="number" inputmode="numeric" min="1" value="${e.mins || ''}"></label>` : ''}
    ${e.type === 'diaper' ? `<label class="field">${t('kind')}<select id="ekind">${['pee', 'poo', 'both'].map((k) => `<option value="${k}">${t(k)}</option>`).join('')}</select></label>` : ''}
    <p class="error" id="eerr"></p>
    <div class="sheet-actions">
      ${isNew ? `<button class="ghost" id="ec">${t('cancel')}</button>` : `<button class="danger" id="ed">${t('delete')}</button>`}
      <button class="primary" id="ev">${t('save')}</button>
    </div>`, (s) => {
    if (e.side && e.type === 'nursing') s.querySelector('#eside').value = e.side;
    if (e.kind) s.querySelector('#ekind').value = e.kind;
    s.querySelector('#ec')?.addEventListener('click', () => closeSheet());
    s.querySelector('#ed')?.addEventListener('click', () => { closeSheet(); act(() => delU(e), t('deleted')); });
    s.querySelector('#ev').onclick = () => {
      const start = fromLocalInput(s.querySelector('#es').value) || Date.now();
      const out = { type: e.type, start };
      if (e.type === 'daily') out.item = e.item;
      if (hasEnd) {
        out.end = fromLocalInput(s.querySelector('#ee').value);
        if (out.end != null && out.end <= start) { s.querySelector('#eerr').textContent = t('endBeforeStart'); return; }
      } else out.end = start;
      if (e.type === 'nursing') out.side = s.querySelector('#eside').value;
      if (e.type === 'bottle' || e.type === 'pump') { out.ml = toMl(+s.querySelector('#eml').value); if (!(out.ml > 0)) return; }
      if (e.type === 'screen') { out.mins = +s.querySelector('#emin').value; if (!(out.mins > 0)) return; }
      if (e.type === 'diaper') out.kind = s.querySelector('#ekind').value;
      closeSheet();
      act(() => (isNew ? addU(out) : updU(e, out)));
    };
  });
}

$('#history-list').onclick = (ev) => {
  const row = ev.target.closest('.row'); if (!row) return;
  const id = row.dataset.id.startsWith('wake-') ? row.dataset.id.slice(5) : row.dataset.id;
  const e = loaded().find((x) => x.id === id); if (e) openEditor(e);
};
$('#filters').onclick = (ev) => { const b = ev.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderHistory(); } };
$('#btn-add').onclick = () => {
  openSheet(`<h3>${t('which')}</h3><div class="choice two">${types().map((k) => `<button data-t="${k}">${ICON[k]} ${t(k)}</button>`).join('')}</div>`, (s) => {
    s.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => {
      const type = b.dataset.t, now = Date.now();
      const draft = { type, start: now - (type === 'sleep' ? HOUR : type === 'nursing' ? 15 * MIN : 0), end: now };
      if (type === 'nursing') draft.side = 'L';
      if (type === 'pump') { draft.ml = ofType('pump')[0]?.ml || 90; }
      if (type === 'bottle') draft.ml = ofType('bottle')[0]?.ml || 90;
      if (type === 'diaper') draft.kind = 'pee';
      if (type === 'screen') draft.mins = 30;
      openEditor(draft);
    });
  });
};

// ---------- navigation & settings ----------
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  $(`#view-${b.dataset.view}`).classList.remove('hidden');
  if (b.dataset.view === 'history') renderHistory();
  if (b.dataset.view === 'summary') renderSummary();
});
$('#set-lang').onchange = (e) => { setLang(e.target.value); render(); renderSettings(); };
document.querySelectorAll('[data-lang]').forEach((b) => b.onclick = () => { setLang(b.dataset.lang); $('#set-lang').value = getLang(); });
// Tapping the name in the header goes to Settings with the name field ready.
$('#baby-name').onclick = () => { document.querySelector('nav [data-view=settings]').click(); $('#set-name').focus(); };
$('#set-name').onchange = (e) => store.saveSettings({ babyName: e.target.value.trim() });
$('#set-nfrom').onchange = (e) => store.saveSettings({ nightFrom: e.target.value || '19:00' });
$('#set-nto').onchange = (e) => store.saveSettings({ nightTo: e.target.value || '07:00' });
$('#set-unit').onchange = (e) => { unit = e.target.value; localStorage.setItem('unit', unit); render(); renderSettings(); };
$('#set-sex').onchange = (e) => store.saveSettings({ sex: e.target.value });
$('#set-birth').onchange = (e) => store.saveSettings({ birthDate: e.target.value });
$('#set-notify').onchange = async (e) => {
  if (e.target.checked) {
    const p = native.isNative() ? ((await native.askNotifyPermission()) ? 'granted' : 'denied') : 'Notification' in window ? await Notification.requestPermission() : 'denied';
    if (p !== 'granted') { e.target.checked = false; toast(t('notifyDenied')); return; }
    localStorage.setItem('notify', '1');
  } else localStorage.removeItem('notify');
  scheduleNapAlert(); renderSettings();
};
$('#btn-logout').onclick = () => store.logout();
if (window.Capacitor?.getPlatform?.() === 'ios') $('#btn-login-apple').classList.remove('hidden'); // only inside the iPhone app
$('#btn-login-apple').onclick = () => store.loginApple().catch((e) => { $('#login-error').textContent = e.message; });
const loginGuard = (fn) => async () => {
  $('#login-error').textContent = '';
  if (!$('#consent').checked) { $('#login-error').textContent = t('needConsent'); return; }
  localStorage.setItem('consentPending', String(Date.now()));
  try { await fn(); } catch (e) { $('#login-error').textContent = e.message; }
};
$('#btn-login').onclick = loginGuard(() => store.login());
$('#btn-login-apple').onclick = loginGuard(() => store.loginApple());
const emailArgs = () => { const e = $('#login-email').value.trim(), p = $('#login-pass').value; if (!e || !p) throw new Error(t('needEmail')); return [e, p]; };
$('#btn-email-in').onclick = loginGuard(() => store.loginEmail(...emailArgs()));
$('#btn-email-up').onclick = loginGuard(() => store.signUpEmail(...emailArgs()));
$('#btn-verified').onclick = async () => {
  try { const u = await store.refreshUser(); if (u.verified) location.reload(); else $('#verify-msg').textContent = t('verifyNot'); } catch (e) { $('#verify-msg').textContent = e.message; }
};
$('#btn-resend').onclick = async () => { try { await store.resendVerification(); $('#verify-msg').textContent = t('verifySent'); } catch (e) { $('#verify-msg').textContent = e.message; } };
$('#btn-verify-logout').onclick = () => store.logout();
$('#btn-email-reset').onclick = async () => {
  const e = $('#login-email').value.trim(); if (!e) { $('#login-error').textContent = t('needEmail'); return; }
  try { await store.resetPassword(e); $('#login-error').textContent = t('resetSent'); } catch (err) { $('#login-error').textContent = err.message; }
};

function renderSettings() {
  $('#set-lang').value = getLang();
  $('#set-name').value = settings.babyName || '';
  $('#set-name').placeholder = t('babyName');
  $('#set-birth').value = settings.birthDate || '';
  $('#set-unit').value = unit;
  $('#set-sex').value = settings.sex === 'boy' ? 'boy' : 'girl';
  $('#set-dim').checked = settings.dimNight !== false;
  $('#set-screen').checked = !!settings.screenTime;
  renderDailyItems();
  $('#set-nfrom').value = settings.nightFrom || '19:00';
  $('#set-nto').value = settings.nightTo || '07:00';
  $('#set-notify').checked = localStorage.getItem('notify') === '1';
  $('#notify-note').textContent = settings.birthDate ? t('notifyNote') : t('needBirth');
  $('#who').textContent = store?.user && !isLocal ? t('signedInAs', { e: store.user.email }) : '';
  $('#mode-note').textContent = isLocal ? t('localMode') : '';
  $('#btn-logout').classList.toggle('hidden', isLocal);
}

// ---------- family ----------
// A shared link (?join=CODE) is remembered until the person is signed in and has no family yet.
const urlJoin = new URLSearchParams(location.search).get('join');
if (urlJoin) { localStorage.setItem('joinCode', urlJoin.toUpperCase()); history.replaceState(null, '', location.pathname); }

function showFamilyScreen() {
  $('#app').classList.add('hidden'); $('#login').classList.add('hidden'); $('#family').classList.remove('hidden');
  $('#fam-code').value = localStorage.getItem('joinCode') || '';
  $('#fam-error').textContent = '';
}
const famBusy = async (fn) => {
  $('#fam-error').textContent = '';
  try { await fn(); localStorage.removeItem('joinCode'); startApp(); }
  catch (e) { console.error(e); $('#fam-error').textContent = e.code === 'invalid-code' ? t('badCode') : e.code === 'family-full' ? t('famFull') : e.message; }
};
$('#btn-create').onclick = () => famBusy(() => store.createFamily($('#fam-baby').value.trim(), $('#fam-role').value));
$('#btn-join').onclick = () => famBusy(() => store.joinFamily($('#fam-code').value));
$('#btn-fam-logout').onclick = () => store.logout();

function renderFamilyPlan() {
  const pl = planInfo; if (!pl) return;
  const days = pl.trialEndsAt ? Math.max(0, Math.ceil((pl.trialEndsAt - Date.now()) / 864e5)) : 0;
  $('#fam-plan').textContent = t('planLabel', { p: t('plan_' + pl.plan) }) + (pl.plan === 'demo' ? ' · ' + t('planDays', { n: days }) : '');
}
async function renderFamily() {
  if (isLocal) { $('#fam-invite').value = ''; return; }
  try {
    $('#fam-invite').value = await store.inviteCode();
    $('#fam-members').textContent = (await store.members()).map((m) => `${t(m.role === 'mama' ? 'roleMama' : 'rolePapa')}: ${m.name}`).join(' · ');
    // Looking for the old v1 data costs a read, so check once per device and remember a "nothing there" answer.
    let legacy = false;
    if (localStorage.getItem('imported') !== '1' && localStorage.getItem('noLegacy') !== '1') { legacy = await store.hasLegacy(); if (!legacy) localStorage.setItem('noLegacy', '1'); }
    $('#btn-import').classList.toggle('hidden', !legacy);
  } catch (e) { console.error(e); }
}
$('#btn-invite-share').onclick = async () => {
  const code = $('#fam-invite').value; if (!code) return;
  const text = t('inviteText', { c: code, u: location.origin + location.pathname + '?join=' + code });
  if (await native.shareText(text, t('famShare'))) return;
  if (navigator.share) { try { await navigator.share({ text }); } catch {} }
  else { await navigator.clipboard?.writeText(text); toast(t('inviteCopied')); }
};
$('#btn-import').onclick = async () => { await store.importLegacy(); localStorage.setItem('imported', '1'); $('#btn-import').classList.add('hidden'); toast(t('famImported')); };
$('#btn-leave').onclick = async () => { if (confirm(t('famLeaveAsk'))) { await store.leaveFamily(); location.reload(); } };
$('#btn-delete-account').onclick = async () => {
  if (!confirm(t('deleteAsk'))) return;
  try { await store.deleteAccount(); location.reload(); } catch (e) { console.error(e); toast(e.message); }
};

// ---------- plan, lock and paywall ----------
// Writes need an active plan (rules enforce it too). Locked = read-only: view, export and delete stay possible.
const planActive = (p) => !!p && (p.plan === 'free' || (p.plan === 'demo' && p.trialEndsAt > Date.now()) || (['monthly', 'annual'].includes(p.plan) && (p.planEndsAt || 0) > Date.now()));
let maintenance = false; // config/app.readOnly: emergency stop for every write
const isLocked = () => !isLocal && (maintenance || (!!planInfo && !planActive(planInfo)));
function renderLock() {
  const locked = isLocked();
  $('#lock-banner').classList.toggle('hidden', !locked);
  if (locked) $('#lock-text').textContent = t(maintenance ? 'lockMaint' : planInfo.plan === 'demo' ? 'lockDemoEnded' : 'lockPlanEnded');
  $('#btn-plans').classList.toggle('hidden', maintenance);
}
const storeName = () => (purchases.platform() === 'ios' ? t('storeApple') : t('storeGoogle'));
async function openPaywall() {
  const manage = appConfig.storeLinks[purchases.platform() === 'ios' ? 'ios' : 'android'];
  const legal = `<p class="muted small center"><a href="terms.html">${t('termsLink')}</a> · <a href="privacy.html">${t('privacyLink')}</a></p>`;
  if (!purchases.canBuy()) {
    openSheet(`<h3>${t('payTitle')}</h3><p class="muted center">${t('payWebOnly')}</p>${legal}`, () => {});
    return;
  }
  openSheet(`<h3>${t('payTitle')}</h3><p class="muted center small">${t('payTrial')}</p><div id="pay-opts"><p class="muted center">…</p></div>
    <p class="muted center small">${t('payRenew', { s: storeName() })}</p>
    <div class="sheet-actions"><button class="ghost" id="pay-restore">${t('payRestore')}</button><a class="ghost btn-link" href="${manage}" target="_blank" rel="noopener">${t('payManage')}</a></div>${legal}`, async (sh) => {
    sh.querySelector('#pay-restore').onclick = async () => { try { await purchases.restore(); toast(t('payThanks')); } catch (e) { toast(t('payFail')); } };
    let pk = [];
    try { await purchases.setup(store.familyId()); pk = await purchases.packages(); } catch (e) { console.error(e); }
    const box = sh.querySelector('#pay-opts');
    if (!pk.length) { box.innerHTML = `<p class="muted center">${t('payNone')}</p>`; return; }
    pk.sort((a, b) => (a.kind === 'annual') - (b.kind === 'annual'));
    box.innerHTML = pk.map((p, i) => `<button class="plan-opt" data-i="${i}"><span>${t(p.kind === 'annual' ? 'payAnnual' : 'payMonthly')}${p.kind === 'annual' ? `<small>${t('paySave')}</small>` : ''}</span><b>${esc(p.price)} <small>${t(p.kind === 'annual' ? 'payPerYear' : 'payPerMonth')}</small></b></button>`).join('')
      + `<p class="muted center small">${t('payBuy')}</p>`;
    box.querySelectorAll('[data-i]').forEach((b) => b.onclick = async () => {
      try { if (await purchases.buy(pk[+b.dataset.i])) { closeSheet(); toast(t('payThanks')); } } catch (e) { console.error(e); toast(t('payFail')); }
    });
  });
}
$('#btn-plans').onclick = openPaywall; $('#btn-plans2').onclick = openPaywall;

// ---------- export, help, updates ----------
// A leading = + - @ would run as a formula when the file is opened in a spreadsheet, so neutralise it.
const csvCell = (v) => { let x = String(v ?? ''); if (/^[=+\-@\t\r]/.test(x)) x = "'" + x; return `"${x.replace(/"/g, '""')}"`; };
$('#btn-export').onclick = async () => {
  const all = await store.allEvents();
  const kids = Object.fromEntries(babies.map((b) => [b.id, b.name]));
  const rows = [['date', 'time', 'type', 'end', 'minutes', 'ml', 'side', 'kind', 'by', 'child']];
  for (const e of all.slice().reverse()) {
    const d = new Date(e.start), pad = (n) => String(n).padStart(2, '0');
    rows.push([`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`, e.type, e.end && e.end !== e.start ? new Date(e.end).toISOString() : '', e.type === 'screen' ? e.mins : e.end && e.end !== e.start ? Math.round((e.end - e.start) / 60000) : '', e.ml ?? '', e.side ?? '', e.kind ?? '', e.by ?? '', kids[store.babyId] || settings.babyName || '']);
  }
  const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');
  if (await native.shareText(csv, 'nidito.csv')) return; // the app has no download folder: hand the text to the share sheet
  const file = new File([csv], 'nidito.csv', { type: 'text/csv' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = 'nidito.csv'; a.click(); toast(t('exportDone'));
};
if (appConfig.supportEmail) { const a = $('#link-support'); a.href = 'mailto:' + appConfig.supportEmail; a.classList.remove('hidden'); }
$('#link-manage').href = appConfig.storeLinks[purchases.platform() === 'ios' ? 'ios' : 'android'];
// Old builds of the store app can be told to update (config/app.minBuild in Firestore, written from the console).
async function checkMinBuild() {
  if (isLocal) return;
  const c = await store.controls();
  maintenance = c.readOnly === true; renderLock();
  if (appConfig.appBuild && (c.minBuild || 0) > appConfig.appBuild) { $('#app').classList.add('hidden'); $('#family').classList.add('hidden'); $('#update-screen').classList.remove('hidden'); }
}

let unsubSet = null, unsubBabies = null, unsubPlan = null;
function openBaby() { older = []; noMore = false; // (re)load everything for the selected child: Home, History and Resumen all read from these two streams
  unsubSet?.(); unsub?.(); events = []; settings = {};
  unsubSet = store.subscribeSettings((s) => { const was = settings.sex; settings = s; setSex(s.sex); if (was !== s.sex) applyStatic(); render(); renderSettings(); });
  unsub = store.subscribe((evs) => { events = evs; render(); }, (err) => {
    console.error(err);
    if (err.code === 'permission-denied') { $('#login-error').textContent = t('notAllowed'); store.logout(); }
  });
  render(); renderSettings();
}
function renderBabySwitch() {
  const sel = $('#baby-select');
  sel.classList.toggle('hidden', babies.length < 2);
  sel.innerHTML = babies.map((b) => `<option value="${b.id}">${(b.name || t('addName')).replace(/</g, '&lt;')}</option>`).join('');
  sel.value = store.babyId;
  $('#baby-name').classList.toggle('hidden', babies.length > 1);
}
$('#baby-select').onchange = (e) => { store.setBaby(e.target.value); openBaby(); };
$('#btn-add-baby').onclick = async () => {
  const name = (prompt(t('addBabyAsk')) || '').trim(); if (!name) return;
  store.setBaby(await store.addBaby(name)); openBaby();
};
function startApp() {
  $('#login').classList.add('hidden'); $('#family').classList.add('hidden'); $('#app').classList.remove('hidden');
  renderFamily(); checkMinBuild();
  if (!store._guarded) { const o = store.saveSettings.bind(store); store.saveSettings = (x) => (isLocked() ? (toast(t('lockedToast')), Promise.resolve()) : o(x)); store._guarded = true; }
  purchases.setup(store.familyId()).catch(() => {});
  unsubPlan?.(); unsubPlan = store.subscribePlan((p) => { planInfo = p; renderLock(); renderFamilyPlan(); });
  unsubBabies?.(); unsubBabies = store.subscribeBabies((bs) => { babies = bs; renderBabySwitch(); renderHeaderName(); });
  openBaby();
}
function renderHeaderName() { $('#baby-name').textContent = settings.babyName || t('addName'); $('#baby-name').classList.toggle('hidden', babies.length > 1); }

// ---------- boot ----------
async function boot() {
  applyStatic();
  store = await createStore();
  store.onSync((ok) => $('#sync').classList.toggle('pending', !ok));
  store.onAuth(async (user) => {
    unsub?.(); unsub = null; unsubSet?.(); unsubSet = null; unsubBabies?.(); unsubBabies = null; unsubPlan?.(); unsubPlan = null;
    if (!user) { $('#app').classList.add('hidden'); $('#family').classList.add('hidden'); $('#login').classList.remove('hidden'); return; }
    if (!user.verified) { // password account that has not confirmed its email yet
      $('#login').classList.add('hidden'); $('#app').classList.add('hidden'); $('#verify').classList.remove('hidden'); return;
    }
    $('#verify').classList.add('hidden');
    if (localStorage.getItem('consentPending')) { store.saveConsent().then(() => localStorage.removeItem('consentPending')).catch(() => {}); }
    let fam;
    try { fam = await store.loadFamily(); }
    catch (e) { console.error(e); $('#login-error').textContent = e.message; store.logout(); return; }
    if (!fam) showFamilyScreen(); else startApp();
  });
  setInterval(renderHome, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderHome(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  watchForUpdates();
  pullToRefresh();
}
// ---------- updates ----------
// Each deploy writes a new version.txt. When it changes, reload (unless a panel is open). Data itself is live, this is only for app updates.
async function fetchVersion() {
  try { return (await (await fetch('version.txt', { cache: 'no-store' })).text()).trim(); } catch { return null; }
}
async function watchForUpdates() {
  const mine = await fetchVersion();
  if (!mine) return;
  const check = async () => {
    const v = await fetchVersion();
    if (v && v !== mine && $('#sheet').classList.contains('hidden')) location.reload();
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  setInterval(check, 5 * MIN);
}

// Installed apps on iPhone have no pull-to-refresh, so add a simple one.
function pullToRefresh() {
  let y0 = null;
  window.addEventListener('touchstart', (e) => { y0 = window.scrollY <= 0 && $('#sheet').classList.contains('hidden') ? e.touches[0].clientY : null; }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    const d = e.touches[0].clientY - y0;
    document.body.style.transform = d > 0 ? `translateY(${Math.min(d / 3, 60)}px)` : '';
    document.body.classList.toggle('pulling', d > 150);
  }, { passive: true });
  window.addEventListener('touchend', () => {
    const go = document.body.classList.contains('pulling');
    document.body.style.transform = ''; document.body.classList.remove('pulling'); y0 = null;
    if (go) location.reload();
  });
}

boot();
