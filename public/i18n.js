import es from './locales/es.js';
import en from './locales/en.js';
import ptBR from './locales/pt-BR.js';
// One file per language in locales/; keys must match (tests/locales.test.mjs). A key + '_m' is the variant used for a boy.
const STR = { es, en, 'pt-BR': ptBR };
export const LANGS = [['es', 'Español'], ['en', 'English'], ['pt-BR', 'Português']];
const detect = () => { const n = navigator.language || 'es'; return n.toLowerCase().startsWith('pt') ? 'pt-BR' : n.slice(0, 2); };
let sex = 'girl';
export const setSex = (v) => { sex = v === 'boy' ? 'boy' : 'girl'; };
let lang = localStorage.getItem('lang') || detect();
if (!STR[lang]) lang = 'es';

export const getLang = () => lang;
export function setLang(l) { lang = STR[l] ? l : 'es'; localStorage.setItem('lang', lang); applyStatic(); }
export function t(key, vars = {}) {
  let s = (sex === 'boy' ? STR[lang][key + '_m'] : undefined) ?? STR[lang][key] ?? STR.es[key] ?? key;
  for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
  return s;
}
export function applyStatic() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
}
