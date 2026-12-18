// Shared pieces for the business reports on the shop owner's Earnings tab
// and the admin's Business tab: period filter, payment labels, money math.
import { money } from '../store'

export const PERIODS = [
  ['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['all', 'All time'],
]

// Start time (ms) of a period, or 0 for all time.
export function periodStart(period) {
  const d = new Date()
  if (period === 'today') { d.setHours(0, 0, 0, 0); return d.getTime() }
  if (period === '7d') return Date.now() - 7 * 864e5
  if (period === '30d') return Date.now() - 30 * 864e5
  return 0
}
export const inPeriod = (orders, period) => { const from = periodStart(period); return orders.filter((o) => o.createdAt >= from) }

export function PeriodChips({ value, onChange }) {
  return (
    <div className="chips">
      {PERIODS.map(([k, label]) => <button key={k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{label}</button>)}
    </div>
  )
}

export const METHOD = { RAZORPAY: 'Online', UPI: 'UPI', COD: 'Cash' }
const CLOSED = ['cancelled', 'rejected']

// Has the customer's money actually come in for this order?
export function isPaid(o) {
  if (CLOSED.includes(o.status)) return false
  return o.paymentStatus === 'paid' || (o.payment === 'COD' && o.status === 'delivered')
}
export function paymentText(o) {
  if (CLOSED.includes(o.status)) return o.paymentStatus === 'refunded' ? 'Refunded' : o.paymentStatus === 'paid' ? 'Refund due' : 'Cancelled'
  if (o.paymentStatus === 'paid') return 'Paid'
  if (o.payment === 'COD') return o.status === 'delivered' ? 'Cash collected' : 'Cash on delivery'
  if (o.paymentStatus === 'failed') return 'Payment failed'
  return 'Not paid yet'
}

// Totals for a set of orders. "Sales" counts delivered orders only, same as payouts.
// commissionOf(order) -> { commission, charged } — see useWallet in Wallet.jsx.
export function summarize(orders, commissionOf) {
  const delivered = orders.filter((o) => o.status === 'delivered')
  const itemSales = delivered.reduce((s, o) => s + o.itemTotal, 0)
  const commission = delivered.reduce((s, o) => s + commissionOf(o).commission, 0)
  const charged = delivered.reduce((s, o) => s + commissionOf(o).charged, 0)
  return {
    orders: orders.length,
    delivered: delivered.length,
    cancelled: orders.filter((o) => CLOSED.includes(o.status)).length,
    gmv: delivered.reduce((s, o) => s + o.total, 0),
    itemSales, commission, charged, shopShare: itemSales - charged,
    deliveryFees: delivered.reduce((s, o) => s + (o.deliveryFee || 0), 0),
    discounts: delivered.reduce((s, o) => s + (o.discount || 0), 0),
    online: delivered.filter((o) => o.payment !== 'COD').reduce((s, o) => s + o.total, 0),
    cash: delivered.filter((o) => o.payment === 'COD').reduce((s, o) => s + o.total, 0),
    avg: delivered.length ? Math.round(delivered.reduce((s, o) => s + o.total, 0) / delivered.length) : 0,
  }
}

export const fmtDate = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const rs = money
