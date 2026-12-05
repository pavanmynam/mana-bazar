// Numbers for one Area Partner's area, used by the partner's own app and by
// the admin's Partners tab (admin passes the full data, partner their own).
import { inAnyArea } from './geo'

const DAY = 864e5
const ENDED = ['delivered', 'cancelled', 'rejected']

export function areaReport(db, areas, target = 0, now = Date.now()) {
  const shops = db.shops.filter((s) => inAnyArea(areas, s.lat, s.lng))
  const shopIds = new Set(shops.map((s) => s.id))
  const orders = db.orders.filter((o) => shopIds.has(o.shopId))
  const real = shops.filter((s) => !s.isSample)
  const live = real.filter((s) => s.status === 'approved').length
  const pending = real.filter((s) => s.status === 'pending')
  const week = orders.filter((o) => o.createdAt >= now - 7 * DAY)
  const problems = [
    ...orders.filter((o) => o.status === 'placed' && o.createdAt < now - 20 * 60000)
      .map((o) => ({ kind: 'stuck', at: o.createdAt, order: o, text: `Order #${o.code} waiting for the shop to accept` })),
    ...week.filter((o) => o.status === 'rejected')
      .map((o) => ({ kind: 'rejected', at: o.createdAt, order: o, text: `Order #${o.code} rejected by the shop` })),
    ...week.filter((o) => o.status === 'cancelled')
      .map((o) => ({ kind: 'cancelled', at: o.createdAt, order: o, text: `Order #${o.code} cancelled` })),
    ...pending.filter((s) => s.createdAt < now - 2 * DAY)
      .map((s) => ({ kind: 'shop_waiting', at: s.createdAt, shop: s, text: `${s.name} waiting for approval for over 2 days` })),
  ].sort((a, b) => b.at - a.at)
  return {
    shops, orders, live, pending, target,
    pct: target ? Math.min(100, Math.round((live / target) * 100)) : 0,
    week: week.length,
    weekSales: week.filter((o) => o.status === 'delivered').reduce((s, o) => s + o.total, 0),
    liveOrders: orders.filter((o) => !ENDED.includes(o.status)).length,
    problems,
  }
}
