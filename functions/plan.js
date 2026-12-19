// Pure logic: turn a RevenueCat webhook event into the family plan fields. Kept free of Firebase so it can be unit tested.
// RevenueCat event docs: https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields
const ACTIVE = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'SUBSCRIPTION_EXTENDED', 'TEMPORARY_ENTITLEMENT_GRANT']);
// CANCELLATION = auto-renew switched off, access continues until the period ends; BILLING_ISSUE = store keeps retrying (grace).
const KEEP = new Set(['CANCELLATION', 'BILLING_ISSUE', 'SUBSCRIPTION_PAUSED']);

export function kindOf(productId = '') {
  return /year|annual|anual|12m/i.test(productId) ? 'annual' : 'monthly';
}

// -> { familyId, patch } or null when the event should be ignored.
export function planFromEvent(event) {
  if (!event?.type) return null;
  const familyId = event.app_user_id && !String(event.app_user_id).startsWith('$RCAnonymousID') ? event.app_user_id : (event.aliases || []).find((a) => !String(a).startsWith('$RCAnonymousID'));
  if (!familyId) return null;
  const at = event.event_timestamp_ms || Date.now();
  const end = event.expiration_at_ms || 0;
  if (ACTIVE.has(event.type)) return { familyId, patch: { plan: kindOf(event.product_id), planEndsAt: end, planEventMs: at } };
  if (event.type === 'EXPIRATION') return { familyId, patch: { plan: 'expired', planEndsAt: end, planEventMs: at } };
  if (KEEP.has(event.type)) return { familyId, patch: { planEndsAt: end || undefined, planEventMs: at } };
  return null;
}
