// Little animated baby in the header. It mirrors the latest state logged:
// sleep running = sleeping, feeding running or just logged = eating, otherwise awake
// (with a sparkle right after a diaper change). Drawn in SVG, animated in CSS.
const MIN = 60000;
const RECENT = 15 * MIN; // a bottle/feed logged this recently still shows her eating

export function avatarState(events, now = Date.now()) { // events are newest first
  const sleep = events.find((e) => e.type === 'sleep');
  if (sleep && sleep.end == null) return { state: 'sleep' };
  const food = events.find((e) => e.type === 'nursing' || e.type === 'bottle');
  if (food && (food.end == null || now - (food.end ?? food.start) < RECENT)
      && !(sleep && sleep.end > (food.end ?? food.start))) {
    return { state: 'eat', how: food.type === 'bottle' ? 'bottle' : 'breast' };
  }
  const d = events.find((e) => e.type === 'diaper');
  return { state: 'awake', fresh: !!d && now - d.start < RECENT };
}

const SKIN = '#f7d6c1', SKIN_DARK = '#e9b9a0', HAIR = '#2a1a14', EYE = '#1d1412';

const SVG = `
<svg viewBox="0 0 100 100" aria-hidden="true">
  <defs><clipPath id="av-clip"><circle cx="50" cy="50" r="48"/></clipPath></defs>
  <circle cx="50" cy="50" r="48" class="av-bg"/>
  <g clip-path="url(#av-clip)">
    <g class="av-body">
      <ellipse cx="50" cy="104" rx="32" ry="20" fill="${SKIN}"/>
      <g class="av-head">
        <circle cx="23.5" cy="57" r="6.5" fill="${SKIN}"/><circle cx="76.5" cy="57" r="6.5" fill="${SKIN}"/>
        <circle cx="23" cy="63.5" r="2.1" class="av-gold"/><circle cx="77" cy="63.5" r="2.1" class="av-gold"/>
        <ellipse cx="50" cy="56" rx="27" ry="26" fill="${SKIN}"/>
        <path fill="${HAIR}" d="M22 55 C19 33 35 24 50 24 C66 24 81 33 78 55 C76 46 71 40 63 40 L60 45 L57 39 C52 37 47 38 44 40 L40 45 L38 41 C31 42 25 47 22 55 Z"/>
        <path fill="${HAIR}" d="M39 28 Q31 15 40 11 Q38 20 46 26 Z M47 25 Q45 9 56 6 Q50 15 55 25 Z M56 26 Q64 11 73 15 Q63 19 63 29 Z M34 32 Q23 25 25 17 Q30 27 41 28 Z M65 31 Q76 26 80 32 Q72 31 69 36 Z"/>
        <ellipse cx="36" cy="66" rx="5.5" ry="3.2" class="av-cheek"/><ellipse cx="64" cy="66" rx="5.5" ry="3.2" class="av-cheek"/>
        <g class="av-eyes-open">
          <ellipse cx="40" cy="56" rx="4.3" ry="5.2" fill="${EYE}"/><ellipse cx="60" cy="56" rx="4.3" ry="5.2" fill="${EYE}"/>
          <circle cx="41.5" cy="54.2" r="1.5" fill="#fff"/><circle cx="61.5" cy="54.2" r="1.5" fill="#fff"/>
        </g>
        <g class="av-eyes-closed" fill="none" stroke="${EYE}" stroke-width="2" stroke-linecap="round">
          <path d="M35 56 Q40 60.5 45 56"/><path d="M55 56 Q60 60.5 65 56"/>
        </g>
        <ellipse cx="50" cy="63" rx="2.2" ry="1.4" fill="${SKIN_DARK}"/>
        <path class="av-smile" d="M46 71 Q50 73.5 54 71" fill="none" stroke="#c97a73" stroke-width="1.8" stroke-linecap="round"/>
        <ellipse class="av-suck" cx="50" cy="71" rx="2.8" ry="2.4" fill="#c96f6f"/>
        <g class="av-paci">
          <ellipse cx="50" cy="71" rx="9.5" ry="6" fill="#f5dce6" fill-opacity=".9" stroke="#e5b3c8" stroke-width="1.2"/>
          <circle cx="50" cy="76" r="4.2" fill="none" stroke="#e5b3c8" stroke-width="2"/>
        </g>
        <g class="av-bottle">
          <g transform="rotate(-55 50 70)">
            <path d="M47.5 74 Q50 68 52.5 74 Z" fill="#f2c79a"/>
            <rect x="45" y="74" width="10" height="4" rx="1.5" fill="#8fc6ff"/>
            <rect x="44" y="78" width="12" height="22" rx="4" fill="#ffffff" fill-opacity=".9"/>
            <rect x="45.5" y="85" width="9" height="13.5" rx="3" fill="#fff6e6"/>
            <path d="M47 83 H50 M47 88 H50 M47 93 H50" stroke="#8fc6ff" stroke-width="1"/>
          </g>
        </g>
      </g>
    </g>
    <g class="av-spark"><path d="M14 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z"/><path d="M84 70 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5 Z"/></g>
  </g>
  <g class="av-zzz"><text x="80" y="30">z</text><text x="88" y="19">z</text><text x="96" y="8">z</text></g>
  <path class="av-heart" d="M84 14 C84 9 91 9 91 14 C91 9 98 9 98 14 C98 20 91 23 91 26 C91 23 84 20 84 14 Z"/>
</svg>`;

export function renderAvatar(el, events, t) {
  if (!el.firstElementChild) el.innerHTML = SVG;
  const s = avatarState(events);
  const cls = `avatar s-${s.state}${s.how ? ' ' + s.how : ''}${s.fresh ? ' fresh' : ''}`;
  if (el.className !== cls) el.className = cls;
  const label = s.state === 'sleep' ? t('avSleep') : s.state === 'eat' ? t('avEat') : s.fresh ? t('avFresh') : t('avAwake');
  el.setAttribute('aria-label', label); el.title = label;
}
