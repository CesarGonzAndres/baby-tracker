// Little animated baby in the header. It mirrors the latest state logged:
// sleep running = sleeping, feeding running or just logged = eating, otherwise awake
// (with a sparkle right after a diaper change). Drawn in SVG, animated in CSS.
// Four looks share the same parts (class names) so the same animations drive all of them.
const MIN = 60000;
const RECENT = 15 * MIN; // a bottle/feed logged this recently still shows her eating

// The look that ships. One of 'A' (cartoon), 'B' (kawaii), 'C' (sticker), 'D' (illustrated).
export const AVATAR_STYLE = 'D';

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

const HAIR = '#2a1a14', EYE = '#1d1412';

// ---------- shared parts ----------
const zzz = `<g class="av-zzz"><text x="80" y="30">z</text><text x="88" y="19">z</text><text x="96" y="8">z</text></g>`;
const heart = `<path class="av-heart" d="M84 14 C84 9 91 9 91 14 C91 9 98 9 98 14 C98 20 91 23 91 26 C91 23 84 20 84 14 Z"/>`;
const spark = `<g class="av-spark"><path d="M14 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z"/><path d="M84 70 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5 Z"/></g>`;
const bottle = (ol = '') => `<g class="av-bottle"><g transform="rotate(-55 50 70)">
  <path d="M47.5 74 Q50 68 52.5 74 Z" fill="#f2c79a" ${ol}/>
  <rect x="45" y="74" width="10" height="4" rx="1.5" fill="#8fc6ff" ${ol}/>
  <rect x="44" y="78" width="12" height="22" rx="4" fill="#ffffff" fill-opacity=".92" ${ol}/>
  <rect x="45.5" y="85" width="9" height="13.5" rx="3" fill="#fff6e6"/>
  <path d="M47 83 H50 M47 88 H50 M47 93 H50" stroke="#8fc6ff" stroke-width="1"/></g></g>`;
const paci = (fill = '#f5dce6', line = '#e5b3c8', y = 71, s = 1) => `<g class="av-paci">
  <ellipse cx="50" cy="${y}" rx="${9.5 * s}" ry="${6 * s}" fill="${fill}" fill-opacity=".92" stroke="${line}" stroke-width="1.2"/>
  <circle cx="50" cy="${y + 5 * s}" r="${4.2 * s}" fill="none" stroke="${line}" stroke-width="2"/></g>`;
const mouths = (y = 71, smile = '#c97a73', suck = '#c96f6f') => `
  <path class="av-smile" d="M46 ${y} Q50 ${y + 2.5} 54 ${y}" fill="none" stroke="${smile}" stroke-width="1.8" stroke-linecap="round"/>
  <ellipse class="av-suck" cx="50" cy="${y}" rx="2.8" ry="2.4" fill="${suck}"/>`;
const closedEyes = (y = 56, dx = 10, w = 5, sw = 2) => `<g class="av-eyes-closed" fill="none" stroke="${EYE}" stroke-width="${sw}" stroke-linecap="round">
  <path d="M${50 - dx - w} ${y} Q${50 - dx} ${y + 4.5} ${50 - dx + w} ${y}"/><path d="M${50 + dx - w} ${y} Q${50 + dx} ${y + 4.5} ${50 + dx + w} ${y}"/></g>`;
const frame = (bg, inner, defs = '') => `<svg viewBox="0 0 100 100" aria-hidden="true">
  <defs><clipPath id="av-clip"><circle cx="50" cy="50" r="48"/></clipPath>${defs}</defs>
  <circle cx="50" cy="50" r="48" class="av-bg" ${bg}/>
  <g clip-path="url(#av-clip)">${inner}${spark}</g>${zzz}${heart}</svg>`;

// ---------- A: cartoon ----------
function styleA() {
  const SKIN = '#f7d6c1';
  return frame('', `<g class="av-body">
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
      </g>${closedEyes()}
      <ellipse cx="50" cy="63" rx="2.2" ry="1.4" fill="#e9b9a0"/>
      ${mouths()}${paci()}${bottle()}
    </g></g>`);
}

// ---------- B: kawaii, round and minimal ----------
function styleB() {
  const SKIN = '#ffe3d3';
  return frame('style="fill:#f7c6d4"', `<g class="av-body">
    <g class="av-head">
      <ellipse cx="50" cy="60" rx="34" ry="31" fill="${SKIN}"/>
      <path fill="${HAIR}" d="M30 38 C38 28 62 28 70 38 C64 35 58 36 54 39 C50 35 44 35 40 39 C37 36 33 36 30 38 Z"/>
      <path fill="none" stroke="${HAIR}" stroke-width="3.2" stroke-linecap="round" d="M50 37 C46 26 56 20 58 27 C59 31 54 32 53 29 M44 36 Q40 26 45 22 M57 36 Q63 27 68 29"/>
      <circle cx="17" cy="66" r="2.2" class="av-gold"/><circle cx="83" cy="66" r="2.2" class="av-gold"/>
      <ellipse cx="33" cy="68" rx="6" ry="3.6" fill="#ff9fb4" opacity=".6"/><ellipse cx="67" cy="68" rx="6" ry="3.6" fill="#ff9fb4" opacity=".6"/>
      <g class="av-eyes-open">
        <circle cx="38" cy="60" r="3.6" fill="${EYE}"/><circle cx="62" cy="60" r="3.6" fill="${EYE}"/>
        <circle cx="39.2" cy="58.8" r="1.2" fill="#fff"/><circle cx="63.2" cy="58.8" r="1.2" fill="#fff"/>
      </g>${closedEyes(60, 12, 4.5, 2.2)}
      ${mouths(71, '#d0707a', '#d0707a')}${paci('#ffffff', '#f2a9c0', 72, .85)}${bottle()}
    </g></g>`);
}

// ---------- C: sticker, bold outlines ----------
function styleC() {
  const SKIN = '#f5c9a8', OL = 'stroke="#2a1a14" stroke-width="2.4" stroke-linejoin="round"';
  const OL1 = 'stroke="#2a1a14" stroke-width="1.2"', OL2 = 'stroke="#2a1a14" stroke-width="1.4" stroke-linejoin="round"';
  return frame('style="fill:#ffd166"', `<g class="av-body">
    <ellipse cx="50" cy="106" rx="30" ry="20" fill="#ff8fab" ${OL}/>
    <g class="av-head">
      <ellipse cx="50" cy="56" rx="30" ry="28.5" fill="#fff"/>
      <circle cx="24.5" cy="58" r="6" fill="${SKIN}" ${OL}/><circle cx="75.5" cy="58" r="6" fill="${SKIN}" ${OL}/>
      <circle cx="24" cy="64.5" r="2.4" class="av-gold" ${OL1}/><circle cx="76" cy="64.5" r="2.4" class="av-gold" ${OL1}/>
      <ellipse cx="50" cy="56" rx="26" ry="25" fill="${SKIN}" ${OL}/>
      <path fill="${HAIR}" ${OL} d="M24.5 50 C24 34 36 27 50 27 C64 27 76 34 75.5 50 C70 42 62 40 56 42 L52 37 L48 42 C42 40 31 42 24.5 50 Z M44 28 L39 14 L50 26 Z M52 26 L57 11 L60 28 Z M60 29 L71 19 L67 33 Z"/>
      <ellipse cx="36" cy="65" rx="5" ry="3" fill="#ff7b93" opacity=".55"/><ellipse cx="64" cy="65" rx="5" ry="3" fill="#ff7b93" opacity=".55"/>
      <g class="av-eyes-open">
        <ellipse cx="40" cy="56" rx="4.6" ry="5.6" fill="${EYE}"/><ellipse cx="60" cy="56" rx="4.6" ry="5.6" fill="${EYE}"/>
        <circle cx="41.8" cy="54" r="1.8" fill="#fff"/><circle cx="61.8" cy="54" r="1.8" fill="#fff"/>
      </g>${closedEyes(56, 10, 5, 2.6)}
      <path d="M48.5 62.5 Q50 64 51.5 62.5" fill="none" stroke="#b57b62" stroke-width="1.6" stroke-linecap="round"/>
      ${mouths(71, '#2a1a14', '#e05a6f')}${paci('#bde0fe', '#2a1a14')}${bottle(OL2)}
    </g></g>`);
}

// ---------- D: illustrated, soft shading ----------
function styleD(boy = false) {
  const defs = `
    <radialGradient id="avD-skin" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#fde3d3"/><stop offset=".75" stop-color="#f3c7ae"/><stop offset="1" stop-color="#e5ad92"/></radialGradient>
    <radialGradient id="avD-bg" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="#3d4880"/><stop offset="1" stop-color="#232b57"/></radialGradient>
    <radialGradient id="avD-eye" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#5a3a2c"/><stop offset=".6" stop-color="#24150f"/><stop offset="1" stop-color="#120a07"/></radialGradient>
    <linearGradient id="avD-hair" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a3025"/><stop offset="1" stop-color="#1f130e"/></linearGradient>`;
  const strand = 'fill="none" stroke="url(#avD-hair)" stroke-width="1.4" stroke-linecap="round"';
  return frame('style="fill:url(#avD-bg)"', `<g class="av-body">
    <path d="M14 100 C18 84 34 80 50 80 C66 80 82 84 86 100 Z" fill="${boy ? '#7db4e6' : '#f4a7b9'}"/>
    <path d="M40 82 Q50 88 60 82" fill="none" stroke="#fff" stroke-width="2" opacity=".7"/>
    <circle cx="30" cy="92" r="1.6" fill="#fff" opacity=".7"/><circle cx="70" cy="94" r="1.6" fill="#fff" opacity=".7"/><circle cx="50" cy="96" r="1.6" fill="#fff" opacity=".7"/>
    <g class="av-head">
      <ellipse cx="24" cy="57" rx="6" ry="7" fill="url(#avD-skin)"/><ellipse cx="76" cy="57" rx="6" ry="7" fill="url(#avD-skin)"/>
      ${boy ? '' : `      <circle cx="23.5" cy="64" r="2" class="av-gold"/><circle cx="23" cy="63.4" r=".7" fill="#fff8d6"/>
      <circle cx="76.5" cy="64" r="2" class="av-gold"/><circle cx="76" cy="63.4" r=".7" fill="#fff8d6"/>`}
      <ellipse cx="50" cy="56" rx="27" ry="26.5" fill="url(#avD-skin)"/>
      <path fill="url(#avD-hair)" d="M21 61 C17 49 18 38 24 31 C22 25 27 20 32 21 C33 15 39 12 44 15 C47 9 54 9 57 13 C62 10 69 13 70 18 C76 19 81 25 78 32 C83 39 83 51 79 61 C77 53 75 48 72 45 L70.5 49 C68.5 45 66 42.5 63 41.5 L61.5 46.5 C59 42.5 56 40.5 53 40.5 L50 45 C48 41.5 45 40.5 42 41.5 L39.5 47 C37.5 43.5 34.5 43.5 31.5 45.5 L29.5 50 C27 48 25 51 24 55 Z"/>
      <path fill="none" stroke="#6b4636" stroke-width="1" stroke-linecap="round" opacity=".55" d="M52 17 Q40 21 29 34 M55 17 Q67 21 75 34 M51 20 Q47 30 43 40 M56 20 Q60 30 62 40 M47 15 Q35 17 25 29 M58 15 Q70 16 77 26"/>
      <path class="av-wisp" ${strand} d="M55 13 Q57 5 63 3 M50 12 Q47 5 50 1 M60 13 Q68 8 74 10 M44 15 Q38 9 33 10 M70 18 Q78 15 82 19 M24 31 Q18 29 16 33"/>
      <ellipse cx="35" cy="66" rx="6" ry="3.5" fill="#f08a8a" opacity=".38"/><ellipse cx="65" cy="66" rx="6" ry="3.5" fill="#f08a8a" opacity=".38"/>
      <g class="av-eyes-open">
        <ellipse cx="40" cy="56" rx="4.6" ry="5.4" fill="url(#avD-eye)"/><ellipse cx="60" cy="56" rx="4.6" ry="5.4" fill="url(#avD-eye)"/>
        <circle cx="41.6" cy="54" r="1.6" fill="#fff"/><circle cx="61.6" cy="54" r="1.6" fill="#fff"/>
        <circle cx="38.6" cy="58.2" r=".7" fill="#fff" opacity=".8"/><circle cx="58.6" cy="58.2" r=".7" fill="#fff" opacity=".8"/>
        <path d="M35 52.5 L33.5 51 M36.5 51.3 L35.6 49.6 M65 52.5 L66.5 51 M63.5 51.3 L64.4 49.6" stroke="${EYE}" stroke-width="1" stroke-linecap="round"/>
      </g>${closedEyes(56, 10, 5, 1.8)}
      <path d="M48 63.5 Q50 65 52 63.5" fill="none" stroke="#d99a80" stroke-width="1.4" stroke-linecap="round"/>
      ${mouths(71, '#c66c6c', '#c5626a')}${paci(boy ? '#dcecfa' : '#f7dfe8', boy ? '#9cc3e6' : '#dfa9bf')}${bottle()}
    </g></g>`, defs);
}

export const STYLES = { A: styleA, B: styleB, C: styleC, D: styleD };
const boyD = () => styleD(true);

export function renderAvatar(el, events, t, style = AVATAR_STYLE, sex = 'girl') {
  const key = style + (sex === 'boy' && style === 'D' ? 'b' : '');
  if (el.dataset.style !== key) { el.innerHTML = key === 'Db' ? boyD() : STYLES[style](); el.dataset.style = key; }
  const s = avatarState(events);
  const cls = `avatar s-${s.state}${s.how ? ' ' + s.how : ''}${s.fresh ? ' fresh' : ''}`;
  if (el.className !== cls) el.className = cls;
  const label = s.state === 'sleep' ? t('avSleep') : s.state === 'eat' ? t('avEat') : s.fresh ? t('avFresh') : t('avAwake');
  el.setAttribute('aria-label', label); el.title = label;
}
