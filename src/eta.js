// Time left for an order, worked out again at every step (accepted, packed, picked up) instead
// of one long guess made when it was placed: a 400 m ride must never say 30 minutes.
import { distanceKmLL } from './geo.js'

const KMH = 18 // city bike speed
const ROAD = 1.3 // roads are longer than the straight line
const HAND_OVER = 2, PICK_UP = 5 // minutes
const MIN = 60000
const km = (aLat, aLng, bLat, bLng) => ([aLat, aLng, bLat, bLng].some((v) => v == null) ? null : distanceKmLL(aLat, aLng, bLat, bLng))
const rideMins = (d) => (d == null ? 12 : Math.ceil((d * ROAD / KMH) * 60) + HAND_OVER)

// Packing takes 5 to 10 minutes; only a shop that set more than the usual 30 (cakes…) gets longer.
const packMins = (eta) => Math.max(10, (Number(eta) || 30) - 20)

// Before ordering, on shop cards and the shop page: a 5-minute range from the real distance.
export function quoteEta(eta, d) {
  const low = Math.floor((packMins(eta) + PICK_UP + rideMins(d)) / 5) * 5
  return `${low}-${low + 5} min`
}

// -> { due (time of arrival), mins (left, 1 or more), late (slower than this step should take) }
// rider: live { lat, lng } or null. roadMins: the map's own minutes for the rider's route, if known.
export function orderEta(o, shop, now = Date.now(), rider = null, roadMins = null) {
  const at = (...names) => o.history?.find((h) => names.includes(h.status))?.at
  const pack = packMins(shop?.eta)
  const ride = rideMins(km(shop?.lat, shop?.lng, o.lat, o.lng))
  const toShop = rider ? km(rider.lat, rider.lng, shop?.lat, shop?.lng) : null
  // The least it can still take from this moment: the time shown never drops below this.
  const pickup = toShop == null ? PICK_UP : Math.ceil((toShop * ROAD / KMH) * 60) + 2
  let base, least
  if (o.status === 'picked_up' || o.status === 'out_for_delivery') {
    const home = rider ? km(rider.lat, rider.lng, o.lat, o.lng) : null
    const live = rider && roadMins != null ? roadMins : home == null ? null : rideMins(home)
    if (live != null) { const mins = Math.max(1, live); return { due: now + mins * MIN, mins, late: false } }
    base = (at('picked_up', 'out_for_delivery') || now) + ride * MIN
    least = 2
  } else if (o.status === 'packed') {
    // Packed: from here on the exact time, from where the rider really is.
    if (rider) { const mins = Math.max(1, roadMins ?? pickup + ride); return { due: now + mins * MIN, mins, late: false } }
    base = (at('packed') || now) + (PICK_UP + ride) * MIN
    least = pickup + ride
  } else if (o.status === 'accepted') {
    base = (at('accepted') || now) + (pack + PICK_UP + ride) * MIN
    least = pickup + ride + 1
  } else { // placed: a rough time until the shop accepts
    base = o.createdAt + (pack + PICK_UP + ride) * MIN
    least = 5 + PICK_UP + ride
  }
  const due = Math.max(base, now + least * MIN)
  return { due, mins: Math.max(1, Math.ceil((due - now) / MIN)), late: now > base }
}
