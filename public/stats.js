// Pure functions that turn the event list into summary numbers. No DOM, no Firebase.
// Event: { type: 'sleep'|'nursing'|'pump'|'bottle'|'diaper', start: ms, end: ms|null, ml?, kind?, side? }
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }; // DST-safe

const overlap = (s, e, from, to) => Math.max(0, Math.min(e, to) - Math.max(s, from));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const avg = (a) => (a.length ? sum(a) / a.length : null);

// Night window as minutes since midnight (default 19:00-07:00). A window that crosses midnight is handled.
export const DEFAULT_NIGHT = { from: 19 * 60, to: 7 * 60 };
export const toMin = (hhmm, dflt) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? +m[1] * 60 + +m[2] : dflt; };
export const nightOf = (settings) => ({ from: toMin(settings?.nightFrom, DEFAULT_NIGHT.from), to: toMin(settings?.nightTo, DEFAULT_NIGHT.to) });
const at = (day, min) => { const d = new Date(day); d.setHours(0, min, 0, 0); return d.getTime(); };
// Milliseconds of [s, e) that fall inside the night window.
export function nightOverlap(s, e, night = DEFAULT_NIGHT) {
  if (!(e > s)) return 0;
  let total = 0;
  for (let d = addDays(dayStart(s), -1); d <= e; d = addDays(d, 1)) {
    const a = at(d, night.from), b = night.from < night.to ? at(d, night.to) : at(addDays(d, 1), night.to);
    total += overlap(s, e, a, b);
  }
  return total;
}

// Stats for [from, to). `now` closes sleeps/feeds still running.
export function periodStats(events, from, to, now, night = DEFAULT_NIGHT) {
  const evs = events.filter((e) => e.start < to && (e.end ?? now) >= from);
  const first = events.reduce((m, e) => Math.min(m, e.start), Infinity);
  if (!(first < to)) return null; // nothing logged yet in or before this period
  const spanFrom = Math.max(from, dayStart(first));
  const days = Math.max(1, Math.min(Math.round((addDays(dayStart(Math.min(to, now) - 1), 1) - spanFrom) / DAY), Math.round((to - from) / DAY)));

  const sleeps = evs.filter((e) => e.type === 'sleep').sort((a, b) => a.start - b.start);
  const sleepMs = sum(sleeps.map((s) => overlap(s.start, s.end ?? now, from, to)));
  let nightMs = 0;
  for (const s of sleeps) { const a = Math.max(s.start, from), b = Math.min(s.end ?? now, to); nightMs += nightOverlap(a, b, night); }
  const own = sleeps.filter((s) => s.start >= from && s.start < to); // sleeps that began in the period
  const hour = (ts) => new Date(ts).getHours();
  const isNap = (s) => hour(s.start) >= 7 && hour(s.start) < 19;
  const naps = own.filter(isNap);
  const windows = [];
  const allSleeps = events.filter((e) => e.type === 'sleep' && e.end != null).sort((a, b) => a.start - b.start);
  for (let i = 0; i + 1 < allSleeps.length; i++) {
    const w = allSleeps[i + 1].start - allSleeps[i].end;
    if (allSleeps[i].end >= from && allSleeps[i].end < to && w > 0 && w < 10 * HOUR) windows.push(w);
  }

  const bottles = evs.filter((e) => e.type === 'bottle' && e.start >= from && e.start < to).sort((a, b) => a.start - b.start);
  const gaps = [];
  for (let i = 1; i < bottles.length; i++) { const g = bottles[i].start - bottles[i - 1].start; if (g < 12 * HOUR) gaps.push(g); }
  const ml = sum(bottles.map((b) => b.ml || 0));

  // A side switch makes a new entry right after the last one: count it as one feed.
  const nurs = evs.filter((e) => e.type === 'nursing' && e.start >= from && e.start < to).sort((a, b) => a.start - b.start);
  let sessions = 0, lastEnd = -Infinity;
  for (const n of nurs) { if (n.start - lastEnd >= 5 * MIN) sessions++; lastEnd = n.end ?? now; }
  const nursMs = sum(nurs.map((n) => (n.end ?? now) - n.start));

  const pumps = evs.filter((e) => e.type === 'pump' && e.start >= from && e.start < to);
  const pumpMl = sum(pumps.map((p) => p.ml || 0));

  const diapers = evs.filter((e) => e.type === 'diaper' && e.start >= from && e.start < to);
  const pee = diapers.filter((d) => d.kind === 'pee' || d.kind === 'both').length;
  const poo = diapers.filter((d) => d.kind === 'poo' || d.kind === 'both').length;

  return {
    days,
    sleep: {
      perDayMs: sleepMs / days, totalMs: sleepMs, count: own.length,
      nightPerDayMs: nightMs / days, dayPerDayMs: (sleepMs - nightMs) / days,
      longestMs: own.length ? Math.max(...own.map((s) => (s.end ?? now) - s.start)) : null,
      napsPerDay: naps.length / days, avgNapMs: avg(naps.map((s) => (s.end ?? now) - s.start)),
    },
    wake: { avgMs: avg(windows), count: windows.length },
    bottle: { count: bottles.length, perDayCount: bottles.length / days, ml, perDayMl: ml / days, avgMl: bottles.length ? ml / bottles.length : null, avgGapMs: avg(gaps) },
    nursing: { count: sessions, perDayCount: sessions / days, perDayMs: nursMs / days },
    pump: { count: pumps.length, perDayCount: pumps.length / days, ml: pumpMl, perDayMl: pumpMl / days, avgMl: pumps.length ? pumpMl / pumps.length : null },
    diaper: { count: diapers.length, perDay: diapers.length / days, peePerDay: pee / days, pooPerDay: poo / days },
  };
}

// Per-day totals for the last n days, oldest first: sleep ms and bottle ml.
export function dailySeries(events, n, now, night = DEFAULT_NIGHT) {
  const today = dayStart(now);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const from = addDays(today, -i), to = addDays(today, -i + 1);
    let sleep = 0, ml = 0, nightMs = 0;
    for (const e of events) {
      if (e.type === 'sleep') { sleep += overlap(e.start, e.end ?? now, from, to); nightMs += nightOverlap(Math.max(e.start, from), Math.min(e.end ?? now, to), night); }
      else if (e.type === 'bottle' && e.start >= from && e.start < to) ml += e.ml || 0;
    }
    out.push({ from, sleep, ml, night: nightMs, day: sleep - nightMs });
  }
  return out;
}

// Periods: 'day' = today so far, 'week' = last 7 days incl. today (compared with the 7 before).
export function summary(events, period, now, night = DEFAULT_NIGHT) {
  const today = dayStart(now), tomorrow = addDays(today, 1);
  if (period === 'day') return { cur: periodStats(events, today, tomorrow, now, night), prev: null, series: null };
  const from = addDays(today, -6), prevFrom = addDays(today, -13);
  return { cur: periodStats(events, from, tomorrow, now, night), prev: periodStats(events, prevFrom, from, now, night), series: dailySeries(events, 7, now, night) };
}
