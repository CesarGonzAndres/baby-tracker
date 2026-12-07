// Feeding reminder logic. Pure functions, shared by the app and by the server-side checker (scripts/check-feed.mjs).
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

// Suggested time between feeds by age: [age in days up to, minutes]. 0-1 mo 2.5h, 1-2 mo 3h, 2-4 mo 3.5h, 4+ mo 4.5h.
export const FEED_TABLE = [[30, 150], [61, 180], [122, 210], [Infinity, 270]];
export const DEFAULT_MINUTES = 180; // when there is no birth date yet

export function ageInDays(birthDate, now) {
  if (!birthDate) return null;
  const b = Date.parse(birthDate); // date-only strings parse as UTC midnight; day precision is enough here
  return Number.isNaN(b) ? null : Math.max(0, Math.floor((now - b) / DAY));
}
export function suggestedMs(birthDate, now) {
  const d = ageInDays(birthDate, now);
  if (d == null) return DEFAULT_MINUTES * MIN;
  return FEED_TABLE.find(([upTo]) => d <= upTo)[1] * MIN;
}
// Hand-set hours win over the suggestion.
export function feedIntervalMs(settings, now) {
  const h = Number(settings?.feedHours);
  return h > 0 ? h * HOUR : suggestedMs(settings?.birthDate, now);
}

// When did the last feed start, and is one in progress? Bottles and (unless hidden) nursing count.
// A side switch makes a new nursing entry right after the last one; they are one feed that began at the first.
export function feedStatus(events, settings, now) {
  const withNursing = settings?.showNursing !== false;
  let last = null, running = false;
  for (const e of events) if (e.type === 'bottle' && (last == null || e.start > last)) last = e.start;
  if (withNursing) {
    const n = events.filter((e) => e.type === 'nursing').sort((a, b) => b.start - a.start);
    if (n.length) {
      if (n[0].end == null) running = true;
      let start = n[0].start;
      for (let i = 1; i < n.length && n[i].end != null && start - n[i].end < 5 * MIN; i++) start = n[i].start;
      if (last == null || start > last) last = start;
    }
  }
  const intervalMs = feedIntervalMs(settings, now);
  return { running, lastStart: last, intervalMs, dueAt: last == null ? null : last + intervalMs };
}
// 'none' | 'soon' | 'due' | 'late' (late = 30 min past due)
export function feedPhase(st, now) {
  if (st.running || st.dueAt == null) return 'none';
  if (now < st.dueAt) return 'soon';
  return now < st.dueAt + 30 * MIN ? 'due' : 'late';
}

// Quiet hours, e.g. 22:00 to 06:00 (may cross midnight). `tz` lets a server in another timezone use the family's clock.
export function minutesOfDay(ts, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ts));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return get('hour') * 60 + get('minute');
}
const toMin = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
export function inQuietHours(settings, now) {
  if (!settings?.quietOn) return false;
  const from = toMin(settings.quietFrom), to = toMin(settings.quietTo);
  if (from == null || to == null || from === to) return false;
  const m = minutesOfDay(now, settings.tz);
  return from < to ? m >= from && m < to : m >= from || m < to;
}

// Should the server send a push now? `pushState.notifiedFor` is the feed start we already notified about (one push per feed).
export function pushDecision(events, settings, pushState, now) {
  if (settings?.feedAlert === false) return { send: false, why: 'alerts are off' };
  const st = feedStatus(events, settings, now);
  if (st.running) return { send: false, why: 'nursing in progress', st };
  if (st.dueAt == null) return { send: false, why: 'no feeds logged', st };
  if (now < st.dueAt) return { send: false, why: 'not due yet', st };
  if (now - st.lastStart > 12 * HOUR) return { send: false, why: 'last feed is more than 12h old, not nagging', st };
  if (pushState?.notifiedFor === st.lastStart) return { send: false, why: 'already notified for this feed', st };
  if (inQuietHours(settings, now)) return { send: false, why: 'quiet hours', st };
  return { send: true, why: 'due', st };
}
