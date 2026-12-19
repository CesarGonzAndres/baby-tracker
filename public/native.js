// Features that only exist inside the Android/iPhone app: native haptics, share sheet, nap reminders that fire even when the app is closed,
// and the data feed for the Android home-screen widget. Everything degrades to the web behaviour when not running natively.
const cap = () => window.Capacitor;
export const isNative = () => !!cap()?.isNativePlatform?.();
const plug = (n) => cap()?.Plugins?.[n] || cap()?.registerPlugin?.(n);

export const haptic = () => { if (isNative()) plug('Haptics')?.impact?.({ style: 'LIGHT' }); else navigator.vibrate?.(15); };

export async function shareText(text, title) {
  if (!isNative()) return false;
  await plug('Share').share({ title, text, dialogTitle: title });
  return true;
}

// ----- nap reminder: a local notification scheduled with the phone's own alarm clock, so it works with the app closed -----
const NAP_ID = 7001;
export async function askNotifyPermission() {
  if (!isNative()) return null;
  const r = await plug('LocalNotifications').requestPermissions();
  return r.display === 'granted';
}
export async function scheduleNap(at, title, body) {
  const ln = plug('LocalNotifications');
  await ln.cancel({ notifications: [{ id: NAP_ID }] });
  if (at > Date.now()) await ln.schedule({ notifications: [{ id: NAP_ID, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }] });
}
export const cancelNap = () => plug('LocalNotifications')?.cancel?.({ notifications: [{ id: NAP_ID }] });

// ----- Android home-screen widget: last sleep / feed / diaper times (never anything else) -----
let lastWidget = '';
export function updateWidget(data) {
  if (!isNative() || cap().getPlatform() !== 'android') return;
  const json = JSON.stringify(data);
  if (json === lastWidget) return;
  lastWidget = json;
  plug('WidgetBridge')?.update?.({ json }).catch?.(() => {});
}
