// In-app subscriptions through RevenueCat (Apple and Google billing). Native app only: inside the website/PWA there is nothing to buy.
// The family id is the RevenueCat app user id, so the server webhook knows which family a purchase belongs to.
import { appConfig } from './app-config.js';

const cap = () => window.Capacitor;
const plugin = () => cap()?.Plugins?.Purchases;
export const platform = () => cap()?.getPlatform?.() || 'web';
export const canBuy = () => !!(cap()?.isNativePlatform?.() && plugin() && appConfig.revenueCatKeys[platform()]);

let configuredFor = null;
export async function setup(familyId) {
  if (!canBuy() || configuredFor === familyId) return;
  await plugin().configure({ apiKey: appConfig.revenueCatKeys[platform()], appUserID: familyId });
  configuredFor = familyId;
}
// -> [{ id, kind: 'monthly'|'annual', price: '$4.99', raw }]
export async function packages() {
  const { current } = await plugin().getOfferings();
  return (current?.availablePackages || []).map((p) => ({
    id: p.identifier,
    kind: p.packageType === 'ANNUAL' ? 'annual' : 'monthly',
    price: p.product.priceString,
    raw: p,
  }));
}
export async function buy(pkg) {
  try { await plugin().purchasePackage({ aPackage: pkg.raw }); return true; }
  catch (e) { if (e.userCancelled) return false; throw e; }
}
export const restore = () => plugin().restorePurchases();
