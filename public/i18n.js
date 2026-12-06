const STR = {
  es: {
    appName: 'Bebé', loginText: 'Entra con tu cuenta de Google para ver y anotar.', loginBtn: 'Entrar con Google',
    notAllowed: 'Esta cuenta no tiene acceso. Pide que agreguen tu correo.',
    home: 'Inicio', history: 'Historial', settings: 'Ajustes', add: '+ Agregar',
    sleep: 'Sueño', sleeping: 'Durmiendo', nursing: 'Pecho', nursingNow: 'Dando pecho', bottle: 'Mamadera', diaper: 'Pañal',
    countsHint: 'Los números son el total de hoy.',
    awakeFor: 'Despierta hace', asleepFor: 'Durmiendo hace', noData: 'Toca una tarjeta para anotar',
    lastSlept: 'Última siesta {d}', ago: 'hace {t}', justNow: 'recién', never: 'sin registros',
    left: 'Izquierdo', right: 'Derecho', L: 'Izq', R: 'Der', nextSide: 'Siguiente: {s}',
    pee: 'Pipí', poo: 'Caca', both: 'Ambos',
    startSleep: 'Empezar a dormir', stopSleep: 'Despertó', startNursing: 'Empezar', switchSide: 'Cambiar a {s}', stop: 'Terminar',
    howMuch: '¿Cuánto tomó?', save: 'Guardar', cancel: 'Cancelar', delete: 'Borrar', confirmDelete: '¿Borrar este registro?',
    whichDiaper: '¿Qué tenía?', which: '¿Qué quieres anotar?', start: 'Inicio', end: 'Fin', amount: 'Cantidad (ml)', side: 'Lado', kind: 'Tipo',
    running: 'en curso', editEntry: 'Editar', newEntry: 'Nuevo registro', today: 'Hoy', yesterday: 'Ayer',
    babyName: 'Nombre del bebé', language: 'Idioma', logout: 'Cerrar sesión', signedInAs: 'Conectado como {e}',
    localMode: 'Modo de prueba: los datos se guardan solo en este teléfono.',
    saved: 'Guardado', deleted: 'Borrado', by: 'por {n}', offline: 'Sin conexión: se sincroniza al volver', empty: 'Todavía no hay registros.',
    endBeforeStart: 'El fin debe ser después del inicio.',
    showNursing: 'Mostrar Pecho (lactancia)', birthDate: 'Fecha de nacimiento', ageWeeks: '{w} sem y {d} d', ageMonths: '{m} m y {w} sem',
    notifyNap: 'Avisarme cuando sea hora de dormir', notifyDenied: 'El teléfono no dio permiso para avisos.',
    notifyNote: 'Avisa cuando se abre su ventana de sueño según su edad. Funciona con la app abierta o en segundo plano.',
    needBirth: 'Pon la fecha de nacimiento para calcular su ventana de sueño.',
    napSoon: 'Siesta aprox. {a}–{b} · en {in}', napNow: 'Hora de dormir · antes de las {b}', napLate: 'Ventana de sueño pasada hace {t}',
    napAlertTitle: '{n}: hora de dormir', napAlertBody: 'Su ventana de sueño está abierta, idealmente antes de las {b}.',
    since: 'desde {t}', nap: 'siesta',
    summary: 'Resumen', share: 'Compartir', periodDay: 'Hoy', periodWeek: 'Últimos 7 días',
    sleepPerDay: 'Sueño por día', longestSleep: 'Sueño más largo', napsPerDay: 'Siestas por día · duración', avgWake: 'Vigilia promedio',
    mlPerDay: 'Leche por día', bottlesPerDay: 'Mamaderas por día · promedio', gapBetween: 'Tiempo entre mamaderas',
    nursingPerDay: 'Pecho por día · duración', diapersPerDay: 'Pañales por día', peePerDay: 'Con pipí por día', pooPerDay: 'Con caca por día',
    same: 'igual', vsPrev: 'Las flechas comparan con los 7 días anteriores.', noPrev: 'Cuando haya 2 semanas de datos verás la comparación.',
    daysSoFar: 'Promedios de {n} días', todaySoFar: 'Lo que va de hoy. Los promedios por día son del día de hoy hasta ahora.',
    sleepHoursByDay: 'Horas de sueño por día', mlByDay: 'ml por día', summaryEmpty: 'Todavía no hay datos para el resumen.',
    notMedical: 'Es solo un resumen de lo anotado, no un diagnóstico. Ante dudas, consulten al pediatra.',
    copied: 'Resumen copiado', shareFailed: 'No se pudo compartir',
    tapToSleep: 'Toca cuando se duerma', tapToWake: 'Toca cuando despierte', slept: 'Durmió', wasAwake: 'Estuvo despierta',
    addName: '＋ Poner nombre del bebé',
    wake: 'Despierta', lastWake: 'última vigilia {d}', all: 'Todo', undo: 'Deshacer', undone: 'Deshecho',
    now: 'Ahora', minAgo: 'hace {m} min', fellAsleepWhen: '¿Cuándo se durmió?', wokeUpWhen: '¿Cuándo despertó?',
    cancelSleep: 'Me equivoqué, borrar este sueño', cancelEntry: 'Me equivoqué, borrar',
  },
  en: {
    appName: 'Baby', loginText: 'Sign in with your Google account to view and log.', loginBtn: 'Sign in with Google',
    notAllowed: 'This account has no access. Ask to have your email added.',
    home: 'Home', history: 'History', settings: 'Settings', add: '+ Add',
    sleep: 'Sleep', sleeping: 'Sleeping', nursing: 'Nursing', nursingNow: 'Nursing now', bottle: 'Bottle', diaper: 'Diaper',
    countsHint: 'Numbers are today\'s totals.',
    awakeFor: 'Awake for', asleepFor: 'Asleep for', noData: 'Tap a tile to log',
    lastSlept: 'Last nap {d}', ago: '{t} ago', justNow: 'just now', never: 'nothing yet',
    left: 'Left', right: 'Right', L: 'L', R: 'R', nextSide: 'Next: {s}',
    pee: 'Pee', poo: 'Poo', both: 'Both',
    startSleep: 'Start sleep', stopSleep: 'Woke up', startNursing: 'Start', switchSide: 'Switch to {s}', stop: 'Stop',
    howMuch: 'How much?', save: 'Save', cancel: 'Cancel', delete: 'Delete', confirmDelete: 'Delete this entry?',
    whichDiaper: 'What was in it?', which: 'What do you want to log?', start: 'Start', end: 'End', amount: 'Amount (ml)', side: 'Side', kind: 'Type',
    running: 'in progress', editEntry: 'Edit', newEntry: 'New entry', today: 'Today', yesterday: 'Yesterday',
    babyName: 'Baby\'s name', language: 'Language', logout: 'Sign out', signedInAs: 'Signed in as {e}',
    localMode: 'Test mode: data is saved on this phone only.',
    saved: 'Saved', deleted: 'Deleted', by: 'by {n}', offline: 'Offline: will sync when back', empty: 'No entries yet.',
    endBeforeStart: 'End must be after start.',
    showNursing: 'Show Nursing (breastfeeding)', birthDate: 'Birth date', ageWeeks: '{w} wk {d} d', ageMonths: '{m} mo {w} wk',
    notifyNap: 'Alert me when it\'s time to sleep', notifyDenied: 'The phone did not allow alerts.',
    notifyNote: 'Alerts when her sleep window opens, based on her age. Works while the app is open or in the background.',
    needBirth: 'Add the birth date to work out her sleep window.',
    napSoon: 'Nap around {a}–{b} · in {in}', napNow: 'Time to sleep · before {b}', napLate: 'Sleep window passed {t} ago',
    napAlertTitle: '{n}: time to sleep', napAlertBody: 'Her sleep window is open, ideally before {b}.',
    since: 'since {t}', nap: 'nap',
    summary: 'Summary', share: 'Share', periodDay: 'Today', periodWeek: 'Last 7 days',
    sleepPerDay: 'Sleep per day', longestSleep: 'Longest sleep', napsPerDay: 'Naps per day · length', avgWake: 'Average awake window',
    mlPerDay: 'Milk per day', bottlesPerDay: 'Bottles per day · average', gapBetween: 'Time between bottles',
    nursingPerDay: 'Nursing per day · length', diapersPerDay: 'Diapers per day', peePerDay: 'Wet per day', pooPerDay: 'Poo per day',
    same: 'same', vsPrev: 'Arrows compare with the previous 7 days.', noPrev: 'With 2 weeks of data you will see the comparison.',
    daysSoFar: 'Averages over {n} days', todaySoFar: 'Today so far. Per-day averages are today up to now.',
    sleepHoursByDay: 'Sleep hours per day', mlByDay: 'ml per day', summaryEmpty: 'No data for the summary yet.',
    notMedical: 'This only summarises what was logged. It is not a diagnosis. If in doubt, ask your pediatrician.',
    copied: 'Summary copied', shareFailed: 'Could not share',
    tapToSleep: 'Tap when she falls asleep', tapToWake: 'Tap when she wakes up', slept: 'Slept', wasAwake: 'Was awake',
    addName: '＋ Add baby\'s name',
    wake: 'Awake', lastWake: 'last awake window {d}', all: 'All', undo: 'Undo', undone: 'Undone',
    now: 'Now', minAgo: '{m} min ago', fellAsleepWhen: 'When did she fall asleep?', wokeUpWhen: 'When did she wake up?',
    cancelSleep: 'My mistake, delete this sleep', cancelEntry: 'My mistake, delete',
  },
};

let lang = localStorage.getItem('lang') || (navigator.language || 'es').slice(0, 2);
if (!STR[lang]) lang = 'es';

export const getLang = () => lang;
export function setLang(l) { lang = STR[l] ? l : 'es'; localStorage.setItem('lang', lang); applyStatic(); }
export function t(key, vars = {}) {
  let s = STR[lang][key] ?? STR.es[key] ?? key;
  for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
  return s;
}
export function applyStatic() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
}
