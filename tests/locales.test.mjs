// Every language file must have exactly the same keys (variants ending in _m are optional), with the same {placeholders}.
import es from '../public/locales/es.js';
import en from '../public/locales/en.js';
import pt from '../public/locales/pt-BR.js';
const base = Object.keys(es).filter((k) => !k.endsWith('_m'));
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
let bad = 0;
for (const [name, L] of [['en', en], ['pt-BR', pt]]) {
  const keys = Object.keys(L).filter((k) => !k.endsWith('_m'));
  for (const k of base) if (!(k in L)) { console.log(`${name}: missing ${k}`); bad++; }
  for (const k of keys) if (!(k in es)) { console.log(`${name}: extra ${k}`); bad++; }
  for (const k of Object.keys(L)) { const ref = es[k] ?? es[k.replace(/_m$/, '')]; if (ref && ph(L[k]) !== ph(ref) && !k.endsWith('_m')) { console.log(`${name}: placeholders differ in ${k}`); bad++; } }
}
console.log(bad ? `FAIL (${bad})` : `ok: ${base.length} keys in es, en, pt-BR`);
process.exit(bad ? 1 : 0);
