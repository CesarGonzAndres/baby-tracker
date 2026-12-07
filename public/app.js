import { t, setLang, getLang, applyStatic } from './i18n.js';
import { createStore, isLocal } from './store.js';
import { summary, periodStats, dayStart, addDays } from './stats.js';
import { feedStatus, feedPhase, suggestedMs, inQuietHours } from './feed.js';

const $ = (s) => document.querySelector(s);
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
let store, events = [], settings = {}, unsub = null;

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

// ---------- feeding reminder ----------
// Time between feeds comes from her age (or the hours set in Settings). The server checker sends the push
// when the app is closed (scripts/check-feed.mjs); this part only shows it on screen and alerts if the app is open.
const feedOn = () => settings.feedAlert !== false;
function renderFeed() {
  const el = $('#feed'), tile = document.querySelector('[data-type=bottle]');
  tile.classList.remove('due', 'late');
  const st = feedStatus(events, settings, Date.now());
  const phase = feedOn() ? feedPhase(st, Date.now()) : 'none';
  if (phase === 'none') { el.className = 'nap hidden'; return; }
  const now = Date.now();
  if (phase === 'soon') { el.className = 'nap'; el.textContent = t('feedSoon', { a: clock(st.dueAt), in: dur(st.dueAt - now) }); return; }
  el.className = 'nap ' + (phase === 'late' ? 'late' : 'due');
  el.textContent = t(showNursing() ? 'feedDueAny' : 'feedDueBottle', { t: dur(now - st.lastStart) });
  tile.classList.add(phase);
}
let feedTimer = null, feedNotifiedFor = null;
function scheduleFeedAlert() {
  clearTimeout(feedTimer);
  // With phone push registered the server sends it, so only alert here when it is not.
  if (!feedOn() || localStorage.getItem('notify') !== '1' || localStorage.getItem('fcmToken') || window.Notification?.permission !== 'granted') return;
  const st = feedStatus(events, settings, Date.now());
  if (st.running || st.dueAt == null) return;
  const fire = async () => {
    const s2 = feedStatus(events, settings, Date.now());
    if (s2.dueAt !== st.dueAt || feedNotifiedFor === st.lastStart || inQuietHours(settings, Date.now())) return;
    feedNotifiedFor = st.lastStart;
    const reg = await navigator.serviceWorker?.getRegistration();
    const title = t('feedAlertTitle', { n: settings.babyName || t('appName') });
    const body = t('feedAlertBody', { t: dur(Date.now() - st.lastStart), at: clock(st.lastStart) });
    if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: 'feed', renotify: true });
    else new Notification(title, { body });
  };
  const wait = st.dueAt - Date.now();
  if (wait <= 0) { if (Date.now() - st.dueAt < 2 * HOUR) fire(); } else feedTimer = setTimeout(fire, wait);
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

function renderHome() {
  const now = Date.now();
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
  $('#sleep-icon').textContent = sleepRun ? '■' : '▶';
  $('#sleep-title').textContent = t('sleep');
  $('#sleep-time').textContent = '';
  $('#sleep-sub').textContent = sleepRun ? t('tapToWake') : t('tapToSleep');

  // nursing tile
  const nRun = running('nursing'), nLast = lastDone('nursing');
  document.querySelector('[data-type=nursing]').classList.toggle('active', !!nRun);
  $('#nursing-title').textContent = nRun ? t('nursingNow') : t('nursing');
  $('#nursing-time').textContent = nRun ? t('since', { t: clock(nRun.start) }) : nLast ? clock(nLast.start) : '';
  if (nRun) $('#nursing-sub').textContent = `${t(nRun.side)} · ${dur(now - nRun.start)}`;
  else if (nLast) $('#nursing-sub').textContent = `${ago(nLast.end)} · ${dur(nLast.end - nLast.start)} · ${t(nLast.side)}`;
  else $('#nursing-sub').textContent = t('never');

  const b = ofType('bottle')[0];
  $('#bottle-time').textContent = b ? clock(b.start) : '';
  $('#bottle-sub').textContent = b ? `${ago(b.start)} · ${b.ml} ml` : t('never');

  const d = ofType('diaper')[0];
  $('#diaper-time').textContent = d ? clock(d.start) : '';
  $('#diaper-sub').textContent = d ? `${ago(d.start)} · ${t(d.kind)}` : t('never');

  for (const type of ['sleep', 'nursing', 'bottle', 'diaper']) {
    const c = todayCount(type);
    $(`#${type}-count`).textContent = c || '';
  }
  $('#baby-name').textContent = settings.babyName || t('addName');
  $('#baby-age').textContent = ageLabel(ageDays());
  document.querySelector('.tiles').classList.toggle('no-nursing', !showNursing());
  renderNap();
  renderFeed();
}

// ---------- history ----------
const ICON = { sleep: '☾', wake: '☀', nursing: '♡', bottle: '🍼', diaper: '◌' };
let filter = 'all';
const showNursing = () => settings.showNursing !== false; // on unless turned off in Settings
const types = () => ['sleep', 'nursing', 'bottle', 'diaper'].filter((k) => k !== 'nursing' || showNursing());
function detail(e) {
  if (e.type === 'sleep' || e.type === 'wake') return e.end ? dur(e.end - e.start) : `${t('running')} · ${dur(Date.now() - e.start)}`;
  if (e.type === 'nursing') return `${sideName(e.side)} · ${e.end ? dur(e.end - e.start) : t('running')}`;
  if (e.type === 'bottle') return `${e.ml} ml`;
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
  if (filter === 'nursing' && !showNursing()) filter = 'all';
  $('#filters').innerHTML = ['all', 'sleep', 'wake', 'nursing', 'bottle', 'diaper'].filter((f) => f !== 'nursing' || showNursing())
    .map((f) => `<button data-f="${f}" class="${f === filter ? 'on' : ''}">${f === 'all' ? t('all') : ICON[f] + ' ' + t(f)}</button>`).join('');
  const all = [...events, ...wakeWindows()].sort((a, b) => b.start - a.start);
  const shown = filter === 'all' ? all : all.filter((e) => e.type === filter);
  if (!shown.length) { list.innerHTML = `<p class="muted">${t('empty')}</p>`; return; }
  let html = '', lastDay = '';
  for (const e of shown.slice(0, 300)) {
    const day = dayLabel(e.start);
    if (day !== lastDay) { html += `<h3>${esc(day)}</h3>`; lastDay = day; }
    const time = clock(e.start) + (e.end && e.type !== 'bottle' && e.type !== 'diaper' ? `–${clock(e.end)}` : '');
    html += `<button class="row ${e.type === 'wake' ? 'wake' : ''}" data-id="${esc(e.id)}">
      <span class="row-icon">${ICON[e.type]}</span>
      <span class="row-main"><b>${esc(t(e.type))}</b><small>${esc(detail(e))}${e.by ? ' · ' + esc(t('by', { n: e.by })) : ''}</small></span>
      <span class="row-time">${esc(time)}</span></button>`;
  }
  list.innerHTML = html;
}

function render() {
  scheduleNapAlert(); scheduleFeedAlert(); renderHome();
  if (!$('#view-history').classList.contains('hidden')) renderHistory();
  if (!$('#view-summary').classList.contains('hidden')) renderSummary();
  renderFeedAvg();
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
      [t('longestSleep'), hm(c.sleep.longestMs), ''],
      [t('napsPerDay'), `${num(c.sleep.napsPerDay)} · ${hm(c.sleep.avgNapMs)}`, delta(c.sleep.napsPerDay, pv((x) => x.sleep.napsPerDay))],
      [t('avgWake'), c.wake.count ? hm(c.wake.avgMs) : '–', delta(c.wake.avgMs, pv((x) => x.wake.avgMs))],
    ],
    bottle: [
      [t('mlPerDay'), `${num(c.bottle.perDayMl, 0)} ml`, delta(c.bottle.perDayMl, pv((x) => x.bottle.perDayMl))],
      [t('bottlesPerDay'), `${num(c.bottle.perDayCount)} · ${c.bottle.avgMl ? num(c.bottle.avgMl, 0) + ' ml' : '–'}`, delta(c.bottle.perDayCount, pv((x) => x.bottle.perDayCount))],
      [t('gapBetween'), hm(c.bottle.avgGapMs), ''],
    ],
    nursing: [
      [t('nursingPerDay'), `${num(c.nursing.perDayCount)} · ${hm(c.nursing.perDayMs)}`, delta(c.nursing.perDayCount, pv((x) => x.nursing.perDayCount))],
    ],
    diaper: [
      [t('diapersPerDay'), num(c.diaper.perDay), delta(c.diaper.perDay, pv((x) => x.diaper.perDay))],
      [t('peePerDay'), num(c.diaper.peePerDay), delta(c.diaper.peePerDay, pv((x) => x.diaper.peePerDay))],
      [t('pooPerDay'), num(c.diaper.pooPerDay), delta(c.diaper.pooPerDay, pv((x) => x.diaper.pooPerDay))],
    ],
  };
  if (!showNursing()) delete rows.nursing;
  return rows;
}
function bars(series, key, fmt) {
  const max = Math.max(1, ...series.map((s) => s[key]));
  return `<div class="bars">${series.map((s) => `<div class="bar"><i style="height:${Math.round((s[key] / max) * 62)}%"></i><b>${fmt(s[key])}</b><small>${new Date(s.from).toLocaleDateString(getLang(), { weekday: 'narrow' })}</small></div>`).join('')}</div>`;
}
function renderSummary() {
  document.querySelectorAll('#period button').forEach((b) => b.classList.toggle('on', b.dataset.p === period));
  const { cur, prev, series } = summary(events, period, Date.now());
  const body = $('#summary-body');
  if (!cur) { body.innerHTML = `<p class="muted">${t('summaryEmpty')}</p>`; return; }
  const rows = summaryRows(cur, prev);
  const card = (icon, title, list, extra = '') => `<section class="card"><h3>${icon} ${esc(title)}</h3>${list.map(([l, v, d]) => `<div class="stat"><span>${esc(l)}</span><b>${esc(v)}</b>${d || '<small></small>'}</div>`).join('')}${extra}</section>`;
  const note = period === 'week'
    ? `<p class="muted small center">${cur.days < 7 ? t('daysSoFar', { n: cur.days }) + ' · ' : ''}${prev ? t('vsPrev') : t('noPrev')}</p>`
    : `<p class="muted small center">${t('todaySoFar')}</p>`;
  body.innerHTML = note
    + card('☾', t('sleep'), rows.sleep, series ? `<p class="chart-t">${t('sleepHoursByDay')}</p>${bars(series, 'sleep', (v) => num(v / HOUR) + 'h')}` : '')
    + card('🍼', t('bottle'), rows.bottle, series ? `<p class="chart-t">${t('mlByDay')}</p>${bars(series, 'ml', (v) => v || '')}` : '')
    + (rows.nursing ? card('♡', t('nursing'), rows.nursing) : '')
    + card('◌', t('diaper'), rows.diaper)
    + `<p class="muted small center">${t('notMedical')}</p>`;
}
function summaryText() {
  const { cur, prev } = summary(events, period, Date.now());
  if (!cur) return '';
  const rows = summaryRows(cur, prev);
  const name = settings.babyName || t('appName');
  const head = `${name}${ageDays() != null ? ' (' + ageLabel(ageDays()) + ')' : ''} · ${period === 'week' ? t('periodWeek') : t('periodDay')}`;
  const strip = (h) => h.replace(/<[^>]+>/g, '');
  const lines = [head, ''];
  for (const [key, list] of Object.entries(rows)) {
    lines.push(t(key === 'sleep' ? 'sleep' : key === 'bottle' ? 'bottle' : key === 'nursing' ? 'nursing' : 'diaper').toUpperCase());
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
let sheetTimer;
$('#sheet-backdrop').onclick = () => closeSheet();

function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button id="undo">${t('undo')}</button>` : ''}`;
  el.classList.remove('hidden');
  if (undo) el.querySelector('#undo').onclick = () => { el.classList.add('hidden'); undo(); toast(t('undone')); };
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), undo ? 6000 : 1800);
}
const vibrate = () => navigator.vibrate?.(15);
// Runs a change, then offers to undo it. `fn` returns an undo function.
async function act(fn, msg = t('saved')) {
  try { const undo = await fn(); vibrate(); toast(msg, typeof undo === 'function' ? undo : null); }
  catch (e) { console.error(e); toast(e.message || 'Error'); }
}
const addU = async (ev) => { const id = await store.add(ev); return () => store.remove(id); };
const updU = async (e, patch) => {
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, e[k] ?? null]));
  await store.update(e.id, patch); return () => store.update(e.id, before);
};
const delU = async (e) => { const { id, ...rest } = e; await store.remove(id); return () => store.add(rest); };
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

function onNursing() {
  const r = running('nursing');
  if (r) {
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
    return;
  }
  const last = ofType('nursing')[0];
  const next = last ? other(last.side) : 'L';
  openSheet(`<h3>${t('nursing')}</h3>
    ${last ? `<p class="muted center">${t('nextSide', { s: sideName(next) })}</p>` : ''}
    <div class="choice two">
      <button data-side="L" class="${next === 'L' ? 'suggest' : ''}">${t('left')}</button>
      <button data-side="R" class="${next === 'R' ? 'suggest' : ''}">${t('right')}</button>
    </div>`, (s) => {
    s.querySelectorAll('[data-side]').forEach((b) => b.onclick = () => {
      closeSheet(); act(() => addU({ type: 'nursing', side: b.dataset.side, start: Date.now(), end: null }), t('nursingNow'));
    });
  });
}

function onBottle() {
  const lastMl = ofType('bottle')[0]?.ml;
  const opts = [30, 60, 90, 120, 150, 180];
  openSheet(`<h3>${t('howMuch')}</h3>
    <div class="choice three">${opts.map((v) => `<button data-ml="${v}" class="${v === lastMl ? 'suggest' : ''}">${v} ml</button>`).join('')}</div>
    <div class="inline"><input id="mlc" type="number" inputmode="numeric" min="1" max="500" placeholder="ml" value="${lastMl && !opts.includes(lastMl) ? lastMl : ''}"><button class="primary" id="mls">${t('save')}</button></div>`, (s) => {
    const save = (ml) => { if (!(ml > 0)) return; closeSheet(); act(() => addU({ type: 'bottle', ml, start: Date.now(), end: Date.now() })); };
    s.querySelectorAll('[data-ml]').forEach((b) => b.onclick = () => save(+b.dataset.ml));
    s.querySelector('#mls').onclick = () => save(+s.querySelector('#mlc').value);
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

const TAP = { sleep: onSleep, nursing: onNursing, bottle: onBottle, diaper: onDiaper };
document.querySelectorAll('.tile').forEach((el) => el.onclick = () => TAP[el.dataset.type]());

// ---------- edit / add ----------
const toLocalInput = (ts) => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v) => (v ? new Date(v).getTime() : null);

function openEditor(e) {
  const isNew = !e.id;
  const hasEnd = e.type === 'sleep' || e.type === 'nursing';
  openSheet(`<h3>${ICON[e.type]} ${t(e.type)} · ${isNew ? t('newEntry') : t('editEntry')}</h3>
    <label class="field">${t('start')}<input id="es" type="datetime-local" value="${toLocalInput(e.start)}"></label>
    ${hasEnd ? `<label class="field">${t('end')}<input id="ee" type="datetime-local" value="${e.end ? toLocalInput(e.end) : ''}"></label>` : ''}
    ${e.type === 'nursing' ? `<label class="field">${t('side')}<select id="eside"><option value="L">${t('left')}</option><option value="R">${t('right')}</option></select></label>` : ''}
    ${e.type === 'bottle' ? `<label class="field">${t('amount')}<input id="eml" type="number" inputmode="numeric" min="1" value="${e.ml || ''}"></label>` : ''}
    ${e.type === 'diaper' ? `<label class="field">${t('kind')}<select id="ekind">${['pee', 'poo', 'both'].map((k) => `<option value="${k}">${t(k)}</option>`).join('')}</select></label>` : ''}
    <p class="error" id="eerr"></p>
    <div class="sheet-actions">
      ${isNew ? `<button class="ghost" id="ec">${t('cancel')}</button>` : `<button class="danger" id="ed">${t('delete')}</button>`}
      <button class="primary" id="ev">${t('save')}</button>
    </div>`, (s) => {
    if (e.side) s.querySelector('#eside').value = e.side;
    if (e.kind) s.querySelector('#ekind').value = e.kind;
    s.querySelector('#ec')?.addEventListener('click', () => closeSheet());
    s.querySelector('#ed')?.addEventListener('click', () => { closeSheet(); act(() => delU(e), t('deleted')); });
    s.querySelector('#ev').onclick = () => {
      const start = fromLocalInput(s.querySelector('#es').value) || Date.now();
      const out = { type: e.type, start };
      if (hasEnd) {
        out.end = fromLocalInput(s.querySelector('#ee').value);
        if (out.end != null && out.end <= start) { s.querySelector('#eerr').textContent = t('endBeforeStart'); return; }
      } else out.end = start;
      if (e.type === 'nursing') out.side = s.querySelector('#eside').value;
      if (e.type === 'bottle') { out.ml = +s.querySelector('#eml').value; if (!(out.ml > 0)) return; }
      if (e.type === 'diaper') out.kind = s.querySelector('#ekind').value;
      closeSheet();
      act(() => (isNew ? addU(out) : updU(e, out)));
    };
  });
}

$('#history-list').onclick = (ev) => {
  const row = ev.target.closest('.row'); if (!row) return;
  const id = row.dataset.id.startsWith('wake-') ? row.dataset.id.slice(5) : row.dataset.id;
  const e = events.find((x) => x.id === id); if (e) openEditor(e);
};
$('#filters').onclick = (ev) => { const b = ev.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderHistory(); } };
$('#btn-add').onclick = () => {
  openSheet(`<h3>${t('which')}</h3><div class="choice two">${types().map((k) => `<button data-t="${k}">${ICON[k]} ${t(k)}</button>`).join('')}</div>`, (s) => {
    s.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => {
      const type = b.dataset.t, now = Date.now();
      const draft = { type, start: now - (type === 'sleep' ? HOUR : type === 'nursing' ? 15 * MIN : 0), end: now };
      if (type === 'nursing') draft.side = 'L';
      if (type === 'bottle') draft.ml = ofType('bottle')[0]?.ml || 90;
      if (type === 'diaper') draft.kind = 'pee';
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
$('#set-lang').onchange = (e) => { setLang(e.target.value); render(); renderSettings(); if (localStorage.getItem('fcmToken')) turnOnPush(); };
document.querySelectorAll('[data-lang]').forEach((b) => b.onclick = () => { setLang(b.dataset.lang); $('#set-lang').value = getLang(); });
// Tapping the name in the header goes to Settings with the name field ready.
$('#baby-name').onclick = () => { document.querySelector('nav [data-view=settings]').click(); $('#set-name').focus(); };
$('#set-name').onchange = (e) => store.saveSettings({ babyName: e.target.value.trim() });
$('#set-nursing').onchange = (e) => store.saveSettings({ showNursing: e.target.checked });
$('#set-birth').onchange = (e) => store.saveSettings({ birthDate: e.target.value });
// Alerts on this phone: ask permission, then register for push so it also works with the app closed.
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let pushNote = '';
async function turnOnPush() {
  pushNote = t('pushPending'); renderSettings();
  try { await store.enablePush(getLang()); pushNote = t('pushOn'); }
  catch (e) { pushNote = e.message === 'unsupported' || e.message === 'local' ? t('pushUnsupported') : t('pushFailed', { e: e.code || e.message }); }
  renderSettings();
}
$('#set-notify').onchange = async (e) => {
  if (e.target.checked) {
    if (isIOS && !isInstalled()) { e.target.checked = false; pushNote = t('pushIosInstall'); renderSettings(); return; }
    const p = 'Notification' in window ? await Notification.requestPermission() : 'denied';
    if (p !== 'granted') { e.target.checked = false; toast(t('notifyDenied')); return; }
    localStorage.setItem('notify', '1');
    scheduleNapAlert(); scheduleFeedAlert();
    await turnOnPush();
  } else {
    localStorage.removeItem('notify'); pushNote = '';
    await store.disablePush?.();
    scheduleNapAlert(); scheduleFeedAlert(); renderSettings();
  }
};
$('#set-feed').onchange = (e) => store.saveSettings({ feedAlert: e.target.checked });
$('#set-feedhours').onchange = (e) => store.saveSettings({ feedHours: e.target.value === '' ? null : Math.min(8, Math.max(1, Number(e.target.value))) });
$('#btn-feedavg').onclick = () => store.saveSettings({ feedHours: Number($('#btn-feedavg').dataset.h) });
const saveQuiet = () => store.saveSettings({
  quietOn: $('#set-quiet').checked, quietFrom: $('#set-qfrom').value || '22:00', quietTo: $('#set-qto').value || '06:00',
  tz: Intl.DateTimeFormat().resolvedOptions().timeZone, // the server checker uses the family's clock
});
['#set-quiet', '#set-qfrom', '#set-qto'].forEach((s) => ($(s).onchange = saveQuiet));
$('#btn-logout').onclick = () => store.logout();
$('#btn-login').onclick = () => store.login().catch((e) => { $('#login-error').textContent = e.message; });

// After a week or two of data, offer their real average between bottles. Separate so new entries can refresh it without touching the inputs.
function renderFeedAvg() {
  const today = dayStart(Date.now());
  const real = periodStats(events, addDays(today, -13), addDays(today, 1), Date.now())?.bottle;
  const btn = $('#btn-feedavg');
  if (real && real.count >= 10 && real.avgGapMs) {
    const h = Math.round((real.avgGapMs / HOUR) * 4) / 4; // nearest quarter hour
    btn.textContent = t('feedAvg', { t: dur(real.avgGapMs), h }); btn.dataset.h = h; btn.classList.remove('hidden');
  } else btn.classList.add('hidden');
}
function renderSettings() {
  $('#set-lang').value = getLang();
  $('#set-name').value = settings.babyName || '';
  $('#set-name').placeholder = t('appName');
  $('#set-birth').value = settings.birthDate || '';
  $('#set-nursing').checked = showNursing();
  $('#set-notify').checked = localStorage.getItem('notify') === '1';
  $('#notify-note').textContent = pushNote || (localStorage.getItem('fcmToken') ? t('pushOn') : (isIOS && !isInstalled() ? t('pushIosInstall') : (settings.birthDate ? t('notifyNote') : t('needBirth'))));
  $('#set-feed').checked = feedOn();
  const sugH = suggestedMs(settings.birthDate, Date.now()) / HOUR;
  $('#set-feedhours').value = settings.feedHours || '';
  $('#set-feedhours').placeholder = String(sugH);
  $('#feed-help').textContent = settings.birthDate ? t('feedSuggested', { h: sugH }) : t('feedNoBirth', { h: sugH });
  renderFeedAvg();
  $('#set-quiet').checked = !!settings.quietOn;
  $('#set-qfrom').value = settings.quietFrom || '22:00';
  $('#set-qto').value = settings.quietTo || '06:00';
  $('#quiet-times').classList.toggle('hidden', !settings.quietOn);
  $('#who').textContent = store?.user && !isLocal ? t('signedInAs', { e: store.user.email }) : '';
  $('#mode-note').textContent = isLocal ? t('localMode') : '';
  $('#btn-logout').classList.toggle('hidden', isLocal);
}

// ---------- boot ----------
async function boot() {
  applyStatic();
  store = await createStore();
  store.onSync((ok) => $('#sync').classList.toggle('pending', !ok));
  store.onAuth((user) => {
    unsub?.(); unsub = null;
    if (!user) { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); return; }
    $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
    renderSettings();
    // Already allowed on this phone: re-register quietly (tokens can change) and keep the language up to date.
    if (localStorage.getItem('notify') === '1' && window.Notification?.permission === 'granted' && !isLocal) store.enablePush(getLang()).then(renderSettings).catch(() => {});
    store.subscribeSettings((s) => { settings = s; render(); renderSettings(); });
    unsub = store.subscribe((evs) => { events = evs; render(); }, (err) => {
      console.error(err);
      if (err.code === 'permission-denied') { $('#login-error').textContent = t('notAllowed'); store.logout(); }
    });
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
