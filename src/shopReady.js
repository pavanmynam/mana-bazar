import { isUpiId } from './upi.js'
// What a new shop still needs before admin approves it. Used by the salesman
// screen (so they fix it in the shop) and the admin Shops list / review.
export const MIN_ITEMS = 30

// licence: false when the viewer cannot read the (private) licence number, e.g. the salesman.
export function shopReadiness(shop, itemCount = 0, { licence = true } = {}) {
  const checks = [
    { key: 'photo', label: 'Shop photo', ok: !!shop.photoUrl },
    { key: 'location', label: 'Map location', ok: shop.lat != null && shop.lng != null },
    { key: 'items', label: `${MIN_ITEMS}+ items (${itemCount})`, ok: itemCount >= MIN_ITEMS },
  ]
  if (licence && shop.category === 'medical') checks.push({ key: 'licence', label: 'Drug licence number', ok: !!String(shop.drugLicense || '').trim() })
  const soft = [{ key: 'upi', label: 'Owner UPI / payment QR', ok: isUpiId(shop.upiId) }]
  return { checks, soft, ready: checks.every((c) => c.ok), missing: checks.filter((c) => !c.ok) }
}
