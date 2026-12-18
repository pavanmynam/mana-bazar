// Time left for an order, worked out again at every step (accepted, packed, picked up) instead
// of one long guess made when it was placed: a 400 m ride must never say 30 minutes.
import { distanceKmLL } from './geo.js'

const KMH = 18 // city bike speed
const ROAD = 1.3 // roads are longer than the straight line
const HAND_OVER = 2, PICK_UP = 5 // minutes
const MIN = 60000
const km = (aLat, aLng, bLat, bLng) => ([aLat, aLng, bLat, bLng].some((v) => v == null) ? null : distanceKmLL(aLat, aLng, bLat, bLng))
const rideMins = (d) => (d == null ? 12 : Math.ceil((d * ROAD / KMH) * 60) + HAND_OVER)

// Packing time once the shop has accepted. A shop's "delivery time" covers the whole job, so
// about 15 min of it is waiting and riding; shops that set a long time (cakes…) keep it.
const packMins = (eta) => Math.max(Math.min(eta, 15), eta - 15)

// -> { due (time of arrival), mins (left, 1 or more), late (slower than this step should take) }
// rider: live { lat, lng } or null. roadMins: the map's own minutes for the rider's route, if known.
export function orderEta(o, shop, now = Date.now(), rider = null, roadMins = null) {
  const at = (...names) => o.history?.find((h) => names.includes(h.status))?.at
  const eta = Number(shop?.eta) || 30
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
    base = (at('packed') || now) + (PICK_UP + ride) * MIN
    least = pickup + ride
  } else if (o.status === 'accepted') {
    base = (at('accepted') || now) + (packMins(eta) + PICK_UP + ride) * MIN
    least = pickup + ride + 1
  } else { // placed: a rough time until the shop accepts
    base = o.createdAt + (eta + ride) * MIN
    least = Math.min(eta, 15) + ride
  }
  const due = Math.max(base, now + least * MIN)
  return { due, mins: Math.max(1, Math.ceil((due - now) / MIN)), late: now > base }
}
