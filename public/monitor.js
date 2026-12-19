// Error visibility. Always keeps the last 20 errors on the device; sends them to Sentry only when a loader key is set in app-config.js.
// Nothing about the family or the child is attached (no user, no request data, no breadcrumbs of what was typed).
import { appConfig } from './app-config.js';
const KEY = 'nidito-errors';
const keep = (m, src) => {
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); a.push({ t: Date.now(), src, m: String(m).slice(0, 300) }); localStorage.setItem(KEY, JSON.stringify(a.slice(-20))); } catch {}
};
window.addEventListener('error', (e) => keep(e.message, 'error'));
window.addEventListener('unhandledrejection', (e) => keep(e.reason?.message || e.reason, 'promise'));
if (appConfig.sentryLoaderKey) {
  window.sentryOnLoad = () => window.Sentry.init({
    sendDefaultPii: false, tracesSampleRate: 0, release: String(appConfig.appBuild),
    beforeSend(ev) { delete ev.user; delete ev.request; ev.breadcrumbs = []; return ev; },
  });
  const s = document.createElement('script');
  s.src = `https://js.sentry-cdn.com/${appConfig.sentryLoaderKey}.min.js`; s.crossOrigin = 'anonymous';
  document.head.appendChild(s);
}
