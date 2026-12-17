// The customer's saved delivery addresses: Home, Work, Other (up to 4). Each has its own
// map point, so someone at the office can order to Home and the shop distance, delivery fee
// and rider map all use Home, not where the phone is now.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from './supabase'
import { updateUser } from './store'
import { LocationSheet, currentLocation, saveLocation, useDeliveryLocation } from './location'

export const MAX_ADDRESSES = 4
const KINDS = [['home', '🏠', 'Home'], ['work', '💼', 'Work'], ['other', '📍', 'Other']]
export const addressIcon = (a) => KINDS.find(([k]) => k === a.kind)[1]
export const addressTitle = (a) => a.name || KINDS.find(([k]) => k === a.kind)[2]

let state = { userId: null, list: [], ready: false }
const subs = new Set()
const set = (s) => { state = s; subs.forEach((f) => f()) }
const mapRow = (r) => ({
  id: r.id, kind: r.kind, name: r.name || '', address: r.address, lat: r.lat, lng: r.lng, place: r.place || '',
  receiverName: r.receiver_name || '', receiverPhone: r.receiver_phone || '', isDefault: r.is_default,
})

async function load(userId) {
  if (state.userId !== userId) set({ userId, list: [], ready: false })
  const { data, error } = await supabase.from('customer_addresses').select('*').eq('user_id', userId).order('created_at')
  if (state.userId !== userId) return
  set({ userId, list: error ? state.list : data.map(mapRow), ready: !error })
}

// Deliver to this saved address.
export function pickAddress(a) {
  saveLocation({ lat: a.lat, lng: a.lng, label: `${addressIcon(a)} ${addressTitle(a)}${a.place ? ` · ${a.place}` : ''}`, source: 'saved', addressId: a.id }, null)
}

export function useAddresses(user) {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => state)
  useEffect(() => { if (state.userId !== user.id) load(user.id) }, [user.id])
  return s.userId === user.id ? s : { userId: user.id, list: [], ready: false }
}

// Once per visit: start on the default address, unless a saved one is already chosen.
// After that the customer's own choice (another address or the live location) stays.
export function useDefaultAddress(user) {
  const { list, ready } = useAddresses(user)
  useEffect(() => {
    if (!ready || !list.length) return
    const key = `mb_default_addr_${user.id}`
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1') } catch { /* private mode */ }
    if (list.some((a) => a.id === currentLocation()?.addressId)) return
    pickAddress(list.find((a) => a.isDefault) || list[0])
  }, [ready, list, user.id])
}

// Saves a new or changed address. Returns { ok, address } or { error }.
export async function saveAddress(user, a) {
  const row = {
    kind: a.kind, name: a.kind === 'other' ? (a.name || '').trim() || null : null, address: a.address.trim(), lat: a.lat, lng: a.lng,
    place: (a.place || '').slice(0, 160) || null, receiver_name: (a.receiverName || '').trim() || null, receiver_phone: (a.receiverPhone || '').trim() || null,
    ...(a.isDefault ? { is_default: true } : {}),
  }
  const q = a.id ? supabase.from('customer_addresses').update(row).eq('id', a.id) : supabase.from('customer_addresses').insert(row)
  const { data, error } = await q.select().single()
  if (error) return { error: error.message || 'Could not save the address. Please try again.' }
  await load(user.id)
  const saved = mapRow(data)
  // The profile keeps the default one too: admin lists and older app versions read it there.
  if (saved.isDefault) await updateUser(user.id, { address: saved.address, lat: saved.lat, lng: saved.lng })
  return { ok: true, address: saved }
}
async function removeAddress(user, a) {
  const { error } = await supabase.from('customer_addresses').delete().eq('id', a.id)
  if (error) return alert(error.message)
  await load(user.id)
  const next = state.list[0]
  if (a.isDefault && next) await saveAddress(user, { ...next, isDefault: true })
  if (currentLocation()?.addressId === a.id) {
    if (state.list.length) pickAddress(state.list.find((x) => x.isDefault) || state.list[0])
    else saveLocation({ ...currentLocation(), addressId: null }, null)
  }
}

const PHONE = /^[6-9]\d{9}$/
// Add / edit sheet.
export function AddressForm({ user, start = {}, onClose, onSaved }) {
  const { list } = useAddresses(user)
  const free = KINDS.find(([k]) => k === 'other' || !list.some((a) => a.kind === k))[0]
  const [f, setF] = useState({ kind: free, name: '', address: '', place: '', receiverName: '', receiverPhone: '', isDefault: false, ...start })
  const [mapOpen, setMapOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const put = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function save(e) {
    e.preventDefault()
    if (f.lat == null) return setErr('Please set the place on the map first')
    if (f.address.trim().length < 5) return setErr('Please enter the full address: house / flat no., street, area')
    if (f.receiverPhone.trim() && !PHONE.test(f.receiverPhone.trim())) return setErr("Please enter the receiver's 10-digit mobile number")
    setBusy(true); setErr('')
    const r = await saveAddress(user, f)
    setBusy(false)
    if (r.error) return setErr(r.error)
    onSaved?.(r.address); onClose()
  }
  if (mapOpen) return createPortal(<LocationSheet note="Set the place where the order should be delivered." onClose={() => setMapOpen(false)} onPick={(l) => setF({ ...f, lat: l.lat, lng: l.lng, place: l.label })} />, document.body)
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet addr-form" onSubmit={save} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={f.id ? 'Edit address' : 'New address'}>
        <button type="button" className="sheet-close" onClick={onClose} aria-label="Close">✕</button>
        <h3>{f.id ? 'Edit address' : 'New address'}</h3>
        <div className="chips">
          {KINDS.map(([k, icon, label]) => <button key={k} type="button" className={f.kind === k ? 'active' : ''} onClick={() => setF({ ...f, kind: k })}>{icon} {label}</button>)}
        </div>
        {f.kind === 'other' && <label>Name of this place (optional)<input value={f.name} onChange={put('name')} maxLength={40} placeholder="e.g. Amma's house" /></label>}
        <button type="button" className={'addr-map' + (f.lat == null ? ' unset' : '')} onClick={() => setMapOpen(true)}>
          <span>📍</span><span><small>Place on the map</small><b>{f.lat == null ? 'Tap to set the place' : f.place || 'Place is set'}</b></span><em>{f.lat == null ? 'Set' : 'Change'}</em>
        </button>
        <label>Full address<textarea rows={2} value={f.address} onChange={put('address')} maxLength={400} placeholder="House / flat no., street, area, landmark" /></label>
        <div className="grid2">
          <label>Receiver name (optional)<input value={f.receiverName} onChange={put('receiverName')} maxLength={60} placeholder="e.g. Amma" /></label>
          <label>Receiver mobile (optional)<input value={f.receiverPhone} onChange={put('receiverPhone')} inputMode="numeric" maxLength={10} placeholder="10-digit mobile" /></label>
        </div>
        {!start.isDefault && list.length > 0 && <label className="check-row"><input type="checkbox" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} /> Make this my default address</label>}
        {err && <small className="error-text">{err}</small>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Save address'}</button>
      </form>
    </div>, document.body)
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
// Places delivered to before that are not saved yet, newest first.
function pastAddresses(orders, user, list) {
  const out = []
  for (const o of [...orders].sort((a, b) => b.createdAt - a.createdAt)) {
    if (o.customerId !== user.id || o.lat == null || !o.address || ['cancelled', 'rejected'].includes(o.status)) continue
    if (list.some((a) => same(a.address, o.address)) || out.some((x) => same(x.address, o.address))) continue
    out.push({ address: o.address, lat: o.lat, lng: o.lng })
    if (out.length === 3) break
  }
  return out
}

// The list to choose from. manage = also edit, delete and default (Profile).
export function AddressList({ user, orders = [], manage, onPicked }) {
  const { list, ready } = useAddresses(user)
  const loc = useDeliveryLocation()
  const [form, setForm] = useState(null)
  const past = manage ? [] : pastAddresses(orders, user, list)
  // The one address the profile had before: kept, and asks for its map point once when saved
  // (the profile's point followed the phone, so it may not be this address).
  const old = ready && list.length < MAX_ADDRESSES && (user.address || '').trim().length >= 5 &&
    ![...list, ...past].some((a) => same(a.address, user.address)) ? user.address.trim() : ''
  return (
    <div className="addr-list">
      {list.map((a) => {
        const on = !manage && loc?.addressId === a.id
        return (
          <div key={a.id} className={'addr-card' + (on ? ' on' : '')}>
            <button type="button" className="addr-main" aria-pressed={on} onClick={() => { if (manage) setForm(a); else { pickAddress(a); onPicked?.(a) } }}>
              <span className="addr-ic">{addressIcon(a)}</span>
              <span><b>{addressTitle(a)}{a.isDefault && <em>Default</em>}</b><small>{a.address}</small>{(a.receiverName || a.receiverPhone) && <small>👤 {[a.receiverName, a.receiverPhone].filter(Boolean).join(' · ')}</small>}</span>
              {on && <i aria-hidden="true">✓</i>}
            </button>
            {manage
              ? (
                <div className="addr-acts">
                  {!a.isDefault && <button type="button" onClick={async () => { const r = await saveAddress(user, { ...a, isDefault: true }); if (r.error) alert(r.error) }}>Make default</button>}
                  <button type="button" onClick={() => setForm(a)}>Edit</button>
                  <button type="button" className="del" onClick={() => { if (confirm(`Delete the ${addressTitle(a)} address?`)) removeAddress(user, a) }}>Delete</button>
                </div>
              ) : <button type="button" className="addr-edit" onClick={() => setForm(a)}>Edit</button>}
          </div>
        )
      })}
      {old && (
        <div className="addr-card">
          <button type="button" className="addr-main" onClick={() => setForm({ address: old })}><span className="addr-ic">🏠</span><span><b>Your earlier address</b><small>{old}</small></span></button>
          <button type="button" className="addr-edit" onClick={() => setForm({ address: old })}>Save</button>
        </div>
      )}
      {past.length > 0 && <small className="muted addr-past">Delivered here before</small>}
      {past.map((p) => (
        <div key={p.address} className="addr-card">
          <button type="button" className="addr-main" onClick={() => { saveLocation({ lat: p.lat, lng: p.lng, label: p.address.slice(0, 60), source: 'past', addressText: p.address }, null); onPicked?.(null) }}>
            <span className="addr-ic">🕘</span><span><small>{p.address}</small></span>
          </button>
          {list.length < MAX_ADDRESSES && <button type="button" className="addr-edit" onClick={() => setForm({ address: p.address, lat: p.lat, lng: p.lng })}>Save</button>}
        </div>
      ))}
      {ready && (list.length < MAX_ADDRESSES
        ? <button type="button" className="addr-new" onClick={() => setForm({})}>＋ Add new address <small>Home, Work, Other</small></button>
        : <small className="muted">You have {MAX_ADDRESSES} saved addresses. Delete one in Profile to add another.</small>)}
      {form && <AddressForm user={user} start={form} onClose={() => setForm(null)} onSaved={(a) => { if (!manage) { pickAddress(a); onPicked?.(a) } else if (loc?.addressId === a.id) pickAddress(a) }} />}
    </div>
  )
}

// "Where should we deliver?": the live location, the saved addresses, or an area search.
// On document.body, because a card with an animation would trap the sheet inside itself.
export function DeliverySheet({ user, orders, ...rest }) {
  return createPortal(<LocationSheet {...rest} top={<AddressList user={user} orders={orders} onPicked={() => { rest.onSaved?.(); rest.onClose() }} />} />, document.body)
}
