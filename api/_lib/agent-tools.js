// Tools the Mee Bazar admin agent can use. Each tool runs on the server with
// the Supabase service role, so only /api/agent (admin-only) may call these.
// Tools that change data are marked `write: true`: the agent proposes them and
// the admin must press "Approve" in the Agent tab before they run.
import { db } from './server.js'
import { orderCommission, settleOrder, settleRecent, splitOrder } from './payouts.js'

const enc = encodeURIComponent
const clampLimit = (n, d = 20) => Math.max(1, Math.min(100, Number(n) || d))
const like = (q) => `*${String(q).replace(/[*,()]/g, ' ').trim()}*`

const SHOP_FIELDS = 'id,name,category_id,status,kyc_status,is_open,phone,address,eta_minutes,min_order,delivery_radius_km,rating_avg,rating_count,is_sample,created_at'
const ORDER_FIELDS = 'id,code,status,payment_method,payment_status,total,item_total,delivery_fee,shop_id,customer_id,delivery_partner_id,address,created_at'

function obj(name, description, properties = {}, required = []) {
  return { name, description, input_schema: { type: 'object', properties, required, additionalProperties: false } }
}
const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
const num = (description) => ({ type: 'number', description })
const int = (description) => ({ type: 'integer', description })
const bool = (description) => ({ type: 'boolean', description })

export const TOOLS = [
  // ---------- read ----------
  {
    ...obj('get_overview', 'Counts across the whole marketplace: shops by status, products, orders today and by status, unpaid online orders, riders waiting for approval, open help tickets, users by role.'),
    run: async () => {
      const [shops, profiles, riders, tickets, ordersToday, openOrders] = await Promise.all([
        db('shops?select=status'),
        db('profiles?select=role'),
        db('delivery_partners?select=approved,is_online'),
        db('support_tickets?select=status&status=neq.resolved'),
        db(`orders?select=status,payment_method,payment_status,total&created_at=gte.${enc(new Date(Date.now() - 864e5).toISOString())}`),
        db('orders?select=status&status=in.(placed,accepted,packed,picked_up,out_for_delivery)'),
      ])
      const count = (rows, k) => rows.reduce((m, r) => ({ ...m, [r[k]]: (m[r[k]] || 0) + 1 }), {})
      return {
        shops_by_status: count(shops, 'status'),
        users_by_role: count(profiles, 'role'),
        riders: { total: riders.length, waiting_approval: riders.filter((r) => !r.approved).length, online: riders.filter((r) => r.is_online).length },
        open_help_tickets: tickets.length,
        orders_last_24h: { count: ordersToday.length, by_status: count(ordersToday, 'status'), paid_value: ordersToday.filter((o) => o.payment_status === 'paid').reduce((s, o) => s + Number(o.total), 0) },
        active_orders_now: openOrders.length,
      }
    },
  },
  {
    ...obj('search_shops', 'Find shops. Filter by name text, status (pending/approved/rejected/blocked) or category id. Use to answer "which shops are waiting for approval" etc.', {
      query: str('Part of the shop name'), status: str('Shop status', { enum: ['pending', 'approved', 'rejected', 'blocked'] }),
      category_id: str('Category id, e.g. grocery, bakery'), include_demo: bool('Include demo/sample shops (default true)'), limit: int('Max rows, default 20'),
    }),
    run: async ({ query, status, category_id, include_demo = true, limit }) => {
      let q = `shops?select=${SHOP_FIELDS}&order=created_at.desc&limit=${clampLimit(limit)}`
      if (query) q += `&name=ilike.${enc(like(query))}`
      if (status) q += `&status=eq.${status}`
      if (category_id) q += `&category_id=eq.${enc(category_id)}`
      if (!include_demo) q += '&is_sample=eq.false'
      return db(q)
    },
  },
  {
    ...obj('get_shop', 'Full details of one shop including KYC fields and owner contact.', { shop_id: str('Shop uuid') }, ['shop_id']),
    run: async ({ shop_id }) => {
      const [shop] = await db(`shops?id=eq.${enc(shop_id)}&select=*`)
      if (!shop) return { error: 'Shop not found' }
      const [owner] = shop.owner_id ? await db(`profiles?id=eq.${shop.owner_id}&select=name,phone,active`) : []
      const products = await db(`products?shop_id=eq.${enc(shop_id)}&select=id`)
      return { ...shop, owner, product_count: products.length }
    },
  },
  {
    ...obj('search_products', 'Find products by name (and optionally in one shop). Returns price, MRP, stock and photo info.', {
      query: str('Part of the product name'), shop_id: str('Limit to one shop'), out_of_stock_only: bool('Only items marked out of stock'), limit: int('Max rows, default 20'),
    }),
    run: async ({ query, shop_id, out_of_stock_only, limit }) => {
      let q = `products?select=id,shop_id,name,unit,price,mrp,in_stock,stock_qty,offer_text,product_type,image_url,images&order=name.asc&limit=${clampLimit(limit)}`
      if (query) q += `&name=ilike.${enc(like(query))}`
      if (shop_id) q += `&shop_id=eq.${enc(shop_id)}`
      if (out_of_stock_only) q += '&in_stock=eq.false'
      const rows = await db(q)
      return rows.map(({ images, image_url, ...p }) => ({ ...p, has_photo: Boolean(image_url || images?.length) }))
    },
  },
  {
    ...obj('list_orders', 'List orders, newest first. Filter by status, payment status, shop, or how many hours back.', {
      status: str('Order status', { enum: ['placed', 'accepted', 'packed', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'] }),
      payment_status: str('Payment status', { enum: ['pending', 'paid', 'failed', 'refunded'] }),
      shop_id: str('Shop uuid'), code: str('Order code like MB1014'), since_hours: num('Only orders from the last N hours'), limit: int('Max rows, default 20'),
    }),
    run: async ({ status, payment_status, shop_id, code, since_hours, limit }) => {
      let q = `orders?select=${ORDER_FIELDS}&order=created_at.desc&limit=${clampLimit(limit)}`
      if (status) q += `&status=eq.${status}`
      if (payment_status) q += `&payment_status=eq.${payment_status}`
      if (shop_id) q += `&shop_id=eq.${enc(shop_id)}`
      if (code) q += `&code=eq.${enc(code.toUpperCase())}`
      if (since_hours) q += `&created_at=gte.${enc(new Date(Date.now() - since_hours * 36e5).toISOString())}`
      return db(q)
    },
  },
  {
    ...obj('list_riders', 'Delivery partners with approval and online status, plus name and phone.', { approved: bool('Filter by approval') }),
    run: async ({ approved }) => {
      let q = 'delivery_partners?select=id,vehicle_type,vehicle_number,driving_license,approved,is_online,last_seen,created_at&order=created_at.desc'
      if (approved !== undefined) q += `&approved=eq.${approved}`
      const riders = await db(q)
      if (!riders.length) return []
      const people = await db(`profiles?id=in.(${riders.map((r) => r.id).join(',')})&select=id,name,phone`)
      return riders.map((r) => ({ ...r, ...people.find((p) => p.id === r.id) }))
    },
  },
  {
    ...obj('list_users', 'Find users (customers, shop owners, riders, admin) by role or name/phone.', {
      role: str('Role', { enum: ['customer', 'owner', 'delivery', 'admin'] }), query: str('Part of name or phone'), limit: int('Max rows, default 20'),
    }),
    run: async ({ role, query, limit }) => {
      let q = `profiles?select=id,role,name,phone,active,created_at&order=created_at.desc&limit=${clampLimit(limit)}`
      if (role) q += `&role=eq.${role}`
      if (query) q += `&or=(name.ilike.${enc(like(query))},phone.ilike.${enc(like(query))})`
      return db(q)
    },
  },
  {
    ...obj('find_account', 'Troubleshoot a login: find every account for a mobile number or name across all four logins (customer /, shop owner /partner, rider /delivery, admin /admin), with blocked status, the shop and its approval/product count for owners, rider approval for riders, and recent orders. Use when someone says they cannot log in, cannot see their shop, cannot upload products, or is not getting orders.', {
      query: str('Mobile number (10 digits) or part of the name'),
    }, ['query']),
    run: async ({ query }) => {
      const digits = String(query).replace(/\D/g, '')
      const filter = digits.length >= 4 ? `phone=ilike.${enc(like(digits))}` : `name=ilike.${enc(like(query))}`
      const people = await db(`profiles?select=id,role,name,phone,active,created_at&${filter}&order=created_at.desc&limit=10`)
      const LINK = { customer: 'www.meebazar.shop', owner: 'www.meebazar.shop/partner', delivery: 'www.meebazar.shop/delivery', admin: 'www.meebazar.shop/admin (username, not mobile)' }
      return Promise.all(people.map(async (p) => {
        const out = { ...p, login_link: LINK[p.role], login_with: p.role === 'admin' ? 'username + password' : 'mobile number + password' }
        if (p.role === 'owner') {
          const shops = await db(`shops?owner_id=eq.${p.id}&select=id,name,status,kyc_status,is_open`)
          out.shops = await Promise.all(shops.map(async (s) => ({ ...s, product_count: (await db(`products?shop_id=eq.${s.id}&select=id`)).length })))
          if (shops.some((s) => s.status === 'pending')) out.note = 'Shop is pending: the owner cannot add products until the admin approves it.'
        }
        if (p.role === 'delivery') out.rider = (await db(`delivery_partners?id=eq.${p.id}&select=approved,is_online,last_seen,vehicle_type`))[0] || null
        if (p.role === 'customer') out.recent_orders = await db(`orders?customer_id=eq.${p.id}&select=code,status,payment_method,payment_status,total,created_at&order=created_at.desc&limit=5`)
        return out
      }))
    },
  },
  {
    ...obj('list_help_tickets', 'Customer/shop/rider help requests.', { status: str('Ticket status', { enum: ['open', 'in_progress', 'resolved'] }) }),
    run: async ({ status }) => db(`support_tickets?select=id,user_id,order_id,subject,body,status,admin_reply,created_at&order=created_at.desc&limit=30${status ? `&status=eq.${status}` : ''}`),
  },
  {
    ...obj('get_settings', 'Platform settings: delivery fee, free delivery limit, commission %, rider pay per order, support phone.'),
    run: async () => (await db('settings?select=*&id=eq.1'))[0],
  },
  {
    ...obj('search_catalog', 'Search the ready-made product catalog (common items with typical price, unit and emoji) to help a shop add items fast.', {
      query: str('Item name text'), dept: str('Department, e.g. grocery, dairy, bakery'), limit: int('Max rows, default 30'),
    }),
    run: async ({ query, dept, limit }) => {
      let q = `demo_catalog?select=dept,typ,name,unit,price,emoji&limit=${clampLimit(limit, 30)}`
      if (query) q += `&name=ilike.${enc(like(query))}`
      if (dept) q += `&dept=eq.${enc(dept)}`
      return db(q)
    },
  },

  {
    ...obj('list_payouts', 'Razorpay Route payouts to shops and riders: what was sent, what failed and why, what is waiting for a linked account, plus whether automatic payouts are on. Optionally for one order code or one shop.', {
      status: str('Payout status', { enum: ['sent', 'failed', 'waiting_account', 'processing'] }), order_code: str('Order code like MB1014'), shop_id: str('Shop uuid'), limit: int('Max rows, default 20'),
    }),
    run: async ({ status, order_code, shop_id, limit }) => {
      const [settings] = await db('settings?id=eq.1&select=route_enabled,commission_percent,partner_pay_per_order')
      let q = `payouts?select=order_id,party_type,party_id,account_id,amount,status,razorpay_transfer_id,error,created_at&order=created_at.desc&limit=${clampLimit(limit)}`
      if (status) q += `&status=eq.${status}`
      if (shop_id) q += `&party_type=eq.shop&party_id=eq.${enc(shop_id)}`
      if (order_code) {
        const [o] = await db(`orders?code=eq.${enc(order_code.toUpperCase())}&select=id`)
        if (!o) return { error: 'Order not found' }
        q += `&order_id=eq.${o.id}`
      }
      const accounts = await db('payout_accounts?select=party_type,party_id,account_id')
      return { automatic_payouts_on: !!settings?.route_enabled, linked_accounts: accounts.length, payouts: await db(q) }
    },
  },
  {
    ...obj('preview_payout', 'Show how one online order\'s money would be split (shop share, rider pay, Mee Bazar part) without sending anything.', { order_code: str('Order code like MB1014') }, ['order_code']),
    run: async ({ order_code }) => {
      const [o] = await db(`orders?code=eq.${enc(order_code.toUpperCase())}&select=id,shop_id,code,status,payment_method,payment_status,item_total,delivery_fee,discount,total,delivery_partner_id`)
      if (!o) return { error: 'Order not found' }
      const [settings] = await db('settings?id=eq.1&select=commission_percent,partner_pay_per_order')
      const sp = splitOrder(o, settings, await orderCommission(o))
      return { ...o, shop_share: sp.shop / 100, rider_pay: sp.rider / 100, mee_bazar_before_razorpay_fee: (sp.total - sp.shop - sp.rider) / 100 }
    },
  },
  // ---------- write (admin must approve) ----------
  {
    ...obj('set_shop_status', 'Approve, reject, block or move a shop back to pending. Approved shops become visible to customers.', {
      shop_id: str('Shop uuid'), status: str('New status', { enum: ['approved', 'rejected', 'blocked', 'pending'] }), note: str('Reason shown to the owner (optional)'),
    }, ['shop_id', 'status']),
    write: true,
    run: async ({ shop_id, status, note }) => {
      // Same as the Approve button in the admin panel: approving also marks KYC verified.
      const body = status === 'approved' ? { status, kyc_status: 'verified', kyc_note: '' } : { status, ...(note ? { kyc_note: note } : {}) }
      return db(`shops?id=eq.${enc(shop_id)}`, { method: 'PATCH', body })
    },
  },
  {
    ...obj('update_shop', 'Change shop settings such as open/closed, delivery time, minimum order, delivery radius, notice text, phone or UPI id.', {
      shop_id: str('Shop uuid'),
      is_open: bool('Open for orders'), eta_minutes: int('Delivery time in minutes'), min_order: num('Minimum order value ₹'),
      delivery_radius_km: num('Delivery radius km'), notice: str('Note shown on top of the shop'), phone: str('Shop phone'), upi_id: str('Shop UPI id'),
    }, ['shop_id']),
    write: true,
    run: async ({ shop_id, ...fields }) => db(`shops?id=eq.${enc(shop_id)}`, { method: 'PATCH', body: fields }),
  },
  {
    ...obj('update_product', 'Change one product: price, MRP, in stock, stock quantity or offer text.', {
      product_id: str('Product uuid'), price: num('Selling price ₹'), mrp: num('MRP ₹'), in_stock: bool('In stock'), stock_qty: int('Stock count'), offer_text: str('Offer label'),
    }, ['product_id']),
    write: true,
    run: async ({ product_id, ...fields }) => {
      if (fields.price !== undefined && fields.price < 0) return { error: 'Price cannot be negative' }
      return db(`products?id=eq.${enc(product_id)}`, { method: 'PATCH', body: { ...fields, updated_at: new Date().toISOString() } })
    },
  },
  {
    ...obj('change_shop_prices', 'Raise or lower all prices of one shop by a percentage (optionally only one product type). Rounds to the nearest rupee and never goes above MRP.', {
      shop_id: str('Shop uuid'), percent: num('Percent change, e.g. 5 for +5%, -10 for -10%'), product_type: str('Only this product type (optional)'),
    }, ['shop_id', 'percent']),
    write: true,
    run: async ({ shop_id, percent, product_type }) => {
      if (Math.abs(percent) > 50) return { error: 'Refusing to change prices by more than 50% at once' }
      let q = `products?shop_id=eq.${enc(shop_id)}&select=id,price,mrp`
      if (product_type) q += `&product_type=eq.${enc(product_type)}`
      const rows = await db(q)
      let changed = 0
      for (const p of rows) {
        let price = Math.max(1, Math.round(Number(p.price) * (1 + percent / 100)))
        if (p.mrp && price > Number(p.mrp)) price = Number(p.mrp)
        if (price !== Number(p.price)) { await db(`products?id=eq.${p.id}`, { method: 'PATCH', body: { price } }); changed++ }
      }
      return { products_checked: rows.length, prices_changed: changed }
    },
  },
  {
    ...obj('add_products', 'Add new products to a shop (for example items picked from the catalog).', {
      shop_id: str('Shop uuid'),
      items: {
        type: 'array', maxItems: 50, description: 'Products to add',
        items: {
          type: 'object', additionalProperties: false, required: ['name', 'price'],
          properties: { name: str('Name'), price: num('Selling price ₹'), mrp: num('MRP ₹'), unit: str('e.g. 1 kg, 500 ml'), emoji: str('One emoji'), product_type: str('Type, e.g. Rice & Atta') },
        },
      },
    }, ['shop_id', 'items']),
    write: true,
    run: async ({ shop_id, items }) => {
      const rows = items.map((i) => ({ shop_id, name: i.name, price: i.price, mrp: i.mrp ?? i.price, unit: i.unit || '1 pc', emoji: i.emoji || '📦', product_type: i.product_type || null }))
      const out = await db('products', { method: 'POST', body: rows })
      return { added: out.length }
    },
  },
  {
    ...obj('set_order_status', 'Change an order status (e.g. cancel a stuck order). Status history is recorded automatically.', {
      order_id: str('Order uuid'), status: str('New status', { enum: ['placed', 'accepted', 'packed', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'] }),
    }, ['order_id', 'status']),
    write: true,
    run: async ({ order_id, status }) => db(`orders?id=eq.${enc(order_id)}`, { method: 'PATCH', body: { status } }),
  },
  {
    ...obj('set_rider_approval', 'Approve or un-approve a delivery partner.', { rider_id: str('Rider (profile) uuid'), approved: bool('Approved') }, ['rider_id', 'approved']),
    write: true,
    run: async ({ rider_id, approved }) => db(`delivery_partners?id=eq.${enc(rider_id)}`, { method: 'PATCH', body: { approved } }),
  },
  {
    ...obj('set_user_active', 'Block (active=false) or unblock a user account.', { user_id: str('Profile uuid'), active: bool('Active') }, ['user_id', 'active']),
    write: true,
    run: async ({ user_id, active }) => db(`profiles?id=eq.${enc(user_id)}`, { method: 'PATCH', body: { active } }),
  },
  {
    ...obj('reply_ticket', 'Reply to a help request and set its status.', {
      ticket_id: str('Ticket uuid'), reply: str('Reply text (Telugu or English)'), status: str('New status', { enum: ['open', 'in_progress', 'resolved'] }),
    }, ['ticket_id', 'reply']),
    write: true,
    run: async ({ ticket_id, reply, status = 'resolved' }) => db(`support_tickets?id=eq.${enc(ticket_id)}`, { method: 'PATCH', body: { admin_reply: reply, status } }),
  },
  {
    ...obj('update_settings', 'Change platform settings.', {
      delivery_fee: num('Delivery fee ₹ for the first delivery_base_km'), delivery_base_km: num('Km covered by the delivery fee; free delivery works only inside this'),
      delivery_per_km: num('Customer ₹ per extra km'), free_delivery_above: num('Free delivery above ₹'), commission_percent: num('Commission %'),
      partner_pay_per_order: num('Rider pay per order ₹'), support_phone: str('Support phone'),
    }),
    write: true,
    run: async (fields) => db('settings?id=eq.1', { method: 'PATCH', body: fields }),
  },
  {
    ...obj('send_payouts', 'Send Razorpay Route payouts now: for one delivered online order (order_code), or for every delivered online order from the last 30 days that still needs it. Money goes to the shop\'s and rider\'s linked accounts. Only works when automatic payouts are switched on.', {
      order_code: str('Order code like MB1014; leave empty for all pending'),
    }),
    write: true,
    run: async ({ order_code }) => {
      if (!order_code) return settleRecent()
      const [o] = await db(`orders?code=eq.${enc(order_code.toUpperCase())}&select=id`)
      return o ? settleOrder(o.id) : { error: 'Order not found' }
    },
  },
  {
    ...obj('link_payout_account', 'Save the payout id for a shop or a rider so their payouts can be sent: a Razorpay Route linked account id (acc_...) and/or a Cashfree Easy Split vendor id.', {
      party_type: str('shop or rider', { enum: ['shop', 'rider'] }), party_id: str('Shop uuid or rider (profile) uuid'),
      account_id: str('acc_... from Razorpay → Route → Accounts (optional)'), cashfree_vendor_id: str('Vendor ID from Cashfree → Easy Split → Vendors (optional)'),
    }, ['party_type', 'party_id']),
    write: true,
    run: async ({ party_type, party_id, account_id, cashfree_vendor_id }) => {
      const body = { party_type, party_id, updated_at: new Date().toISOString() }
      if (account_id !== undefined) {
        if (account_id && !/^acc_[A-Za-z0-9]+$/.test(account_id)) return { error: 'Razorpay account id must look like acc_XXXXXXXX' }
        body.account_id = account_id || null
      }
      if (cashfree_vendor_id !== undefined) {
        if (cashfree_vendor_id && !/^[A-Za-z0-9_-]{3,50}$/.test(cashfree_vendor_id)) return { error: 'Cashfree vendor id: 3-50 letters, numbers, - or _' }
        body.cashfree_vendor_id = cashfree_vendor_id || null
      }
      return db('payout_accounts?on_conflict=party_type,party_id', { method: 'POST', prefer: 'return=representation,resolution=merge-duplicates', body: [body] })
    },
  },
]

export const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]))
// What goes to the model: no `run` / `write` keys.
export const TOOL_DEFS = TOOLS.map(({ name, description, input_schema }) => ({ name, description, input_schema }))
