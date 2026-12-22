import { groupFishSizes, fishSizesOf } from '../fish'
import { sellsByWeight, weightsOf, oneCardPerItem, pickKey } from '../weights'
import { parseModel, parseColour, pickText, modelsOf, oneCardPerModel, findPhones } from '../phones'
import { parseShoe, shoesOf, oneCardPerShoe, shoeSummary, sortSizes, sizeText, colourCss } from '../footwear'
import { CopyUpi } from './UpiQr'
import { shopQr, isUpiId } from '../upi'
import { todayText, nextOpen } from '../hours'
import emptyCartImg from '../assets/empty-cart.webp'
import { NamasteIcon } from '../namaste'
import { FullCart } from '../fullCart'
import { ShareApp } from '../share'
import { Quiet } from '../guard'
import { orderEta, quoteEta } from '../eta'
import { ChristmasSky, isChristmas } from '../christmas'
import { NAV_ICON, PickTiles, SearchHint, ShopShutter, ShutterStage } from '../bazar'
import { useState, useEffect, useMemo, useDeferredValue, useRef } from 'react'
import { PushAsk, usePushAutoRenew } from './alerts'
import {
  useStore, logout, CATEGORIES, addToCart, cartTotals, placeOrder, setOrderStatus, updateUser,
  availablePromos, checkPromo, paymentsConfig, payOnline, fetchShopReviews, fetchOrderReview, submitReview, changeMyPassword,
  money, timeAgo, STATUS_LABEL, upiPayLink, upiQrImage, orderWhatsAppLink, distanceKm,
  fetchRiderPosition, fetchDeliveryPin, createTicket, fetchMyTickets, ticketCode, ensureShopProducts, isShopLoaded, setCustomerArea,
  uploadPrescription,
customerPaidItems, customerPaidFee } from '../store'
import { sellable, OTC_ONLY } from '../platform'
import { StatusBadge, Tracker, BottomNav, useShowMore, ShowMore } from './ui'
import LiveMap from './LiveMap'
import { LocIcon, useDeliveryLocation, currentLocation, useNow, gpsFix, reverseGeocode, saveLocation } from '../location'
import { AddressList, DeliverySheet, MAX_ADDRESSES, addressIcon, addressTitle, saveAddress, useAddresses, useDefaultAddress } from '../addresses'
import { FarProvider, FarNotice, useFar, isFar, shopKm, kmText } from '../far'
import { sfx, fxPrefs, setFxPref } from '../fx'
import { buildIndex, searchProducts, shopMatches, parseQuery } from '../search'
import { VOICE_LANGS, savedVoiceLang, saveVoiceLang, voiceSupported, listen, cleanSpoken } from '../voice'
import { LegalLinks, deletionRequestLinks, BUSINESS } from './Legal'

// "Nearby shops" shows shops within this distance of the delivery location.
const NEARBY_KM = 5
// "Search beyond 30 km" reads the items of this many far shops (closest first).
const FAR_ITEM_SHOPS = 40

// A shop QR poster opens the site as /?shop=<id>.
function shopFromUrl() {
  try { return new URLSearchParams(window.location.search).get('shop') } catch { return null }
}

export default function Customer({ user }) {
  const { db, session } = useStore()
  const [tab, setTab] = useState('home')
  const [shopId, setShopId] = useState(shopFromUrl)
  const [cat, setCat] = useState(null)
  const [q, setQ] = useState('')
  const [trackId, setTrackId] = useState(null)
  const [nearbyAsk, setNearbyAsk] = useState(false) // "Nearby shops" tapped in Profile: Home opens on that list
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('mb_lang') || 'en' } catch { return 'en' } })
  const setLang = (l) => { setLangState(l); try { localStorage.setItem('mb_lang', l) } catch { /* ignore */ } }

  useEffect(() => { window.scrollTo(0, 0) }, [tab, shopId, trackId])
  // Products are loaded per shop: keep the cart's shop loaded (prices, savings).
  const cartShop = session.cart?.shopId
  useEffect(() => { if (cartShop) ensureShopProducts([cartShop]) }, [cartShop])
  // Tidy the ?shop= link out of the address bar once it has been used.
  useEffect(() => {
    if (window.location.search.includes('shop=')) window.history.replaceState(null, '', window.location.pathname)
  }, [])

  const cartCount = session.cart ? session.cart.items.reduce((s, x) => s + x.qty, 0) : 0
  const t = HOME_TEXT[lang] || HOME_TEXT.en
  const nav = t.nav
  // Where the order goes: the GPS / searched location, else the one saved in the profile.
  useDefaultAddress(user)
  const loc = useDeliveryLocation()
  const here = useMemo(() => loc || (user.lat != null ? { lat: user.lat, lng: user.lng, label: 'Saved location' } : null), [loc, user.lat, user.lng])
  const [locOpen, setLocOpen] = useState(false)
  const go = (t) => { setTab(t); setShopId(null); setTrackId(null); window.scrollTo(0, 0) }

  let body
  if (shopId) body = <ShopPage db={db} cart={session.cart} shopId={shopId} back={() => setShopId(null)} />
  else if (trackId) body = <TrackOrder db={db} id={trackId} back={() => setTrackId(null)} />
  else if (tab === 'home') body = <Home db={db} user={user} cart={session.cart} cat={cat} setCat={setCat} q={q} setQ={setQ} openShop={setShopId}
    lang={lang} setLang={setLang} openTrack={setTrackId} nearbyAsk={nearbyAsk} nearbyDone={() => setNearbyAsk(false)} />
  else if (tab === 'cart') body = <Cart db={db} user={user} cart={session.cart} openShop={setShopId} onPlaced={(id) => { setTab('orders'); setTrackId(id) }} />
  else if (tab === 'orders') body = <MyOrders db={db} user={user} open={setTrackId} />
  else if (tab === 'account') body = <Account db={db} user={user} t={t} open={setTrackId} goTab={go} />
  else if (tab === 'buyagain') body = <BuyAgain db={db} user={user} cart={session.cart} t={t} openShop={setShopId} goTab={go} />
  else body = <Profile user={user} t={t} goTab={go} nearby={() => { setCat(null); setQ(''); setNearbyAsk(true); go('home') }} />

  return (
    <FarProvider here={here} shops={db.shops} lang={lang} openLocation={() => setLocOpen(true)}
      onNear={() => { setQ(''); setCat(null); go('home') }}>
      <main className="page">{body}</main>
      {locOpen && <DeliverySheet user={user} orders={db.orders} userId={user.id} onClose={() => setLocOpen(false)} />}
      {cartCount > 0 && tab !== 'cart' && (
        <button className="cart-bar" onClick={() => go('cart')}>
          <span>{cartCount} item{cartCount > 1 ? 's' : ''} · {money(cartTotals(session.cart, db.settings).itemTotal)}
            {(() => { const sv = cartSavings(session.cart, db.products); return sv > 0 ? <small className="cart-save">You save {money(sv)}</small> : null })()}</span>
          <b>View Cart →</b>
        </button>
      )}
      <BottomNav tab={shopId || trackId ? '' : tab} setTab={go} items={[
        ['home', NAV_ICON.home, nav.home], ['cart', NAV_ICON.cart, `${nav.cart}${cartCount ? ` (${cartCount})` : ''}`], ['orders', NAV_ICON.orders, nav.orders],
        ['account', NAV_ICON.account, nav.account], ['profile', NAV_ICON.profile, nav.profile],
      ]} />
    </FarProvider>
  )
}

function Home({ db, user, cart, cat, setCat, q, setQ, openShop, lang = 'en', setLang = () => {}, openTrack = () => {}, nearbyAsk = false, nearbyDone = () => {} }) {
  const t = HOME_TEXT[lang] || HOME_TEXT.en
  const loc = useDeliveryLocation()
  const { here, t: ft } = useFar()
  const [locOpen, setLocOpen] = useState(false)
  const [locBusy, setLocBusy] = useState(false)
  // First time after login: ask the phone for its location automatically.
  useEffect(() => {
    if (loc) return
    let done = false
    try { done = sessionStorage.getItem('mb_auto_loc') === '1'; sessionStorage.setItem('mb_auto_loc', '1') } catch { /* ignore */ }
    if (done) return
    setLocBusy(true)
    gpsFix().then(async (fix) => {
      const label = (await reverseGeocode(fix.lat, fix.lng)) || 'Current location'
      if (currentLocation()) return // a saved address was chosen meanwhile
      if (fix.accuracy <= 1500) saveLocation({ ...fix, label, source: 'gps' }, user.id)
      else setLocOpen(true) // laptop Wi-Fi guess: let the customer confirm or search
    }).catch(() => { if (!currentLocation()) setLocOpen(true) }).finally(() => setLocBusy(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Customers see real shops only; demo shops appear just when the admin switches them on.
  const shops = useMemo(() => db.shops.filter((s) => s.status === 'approved' && (db.settings.showDemoShops || !s.isSample)), [db.shops, db.settings.showDemoShops])
  // Preload the products of shops around the delivery location (search, voice,
  // barcode). No location yet: the middle of all shops.
  const centre = useMemo(() => {
    const pts = shops.filter((s) => s.lat != null && s.lng != null)
    if (!pts.length) return null
    const mid = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]
    return { lat: mid(pts.map((s) => s.lat)), lng: mid(pts.map((s) => s.lng)) }
  }, [shops])
  const areaLat = here?.lat ?? centre?.lat, areaLng = here?.lng ?? centre?.lng
  useEffect(() => { setCustomerArea(areaLat, areaLng) }, [areaLat, areaLng])
  const [showAll, setShowAll] = useState(false)
  const [voice, setVoice] = useState(false)
  const [nearby, setNearby] = useState(false)
  const shopListRef = useRef(null)
  function showNearby() {
    setCat(null); setQ(''); setNearby(true)
    if (!here) setLocOpen(true)
    setTimeout(() => shopListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
  // A tile on the coloured part: open that kind of shop and bring its list into view.
  function pickTile(id) {
    setCat(id)
    setTimeout(() => shopListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  useEffect(() => { if (nearbyAsk) { showNearby(); nearbyDone() } }, [nearbyAsk]) // eslint-disable-line react-hooks/exhaustive-deps
  const dq = useDeferredValue(q)
  const query = dq.trim()
  // Shops within 30 km are the normal app. Farther shops show only when the
  // customer searches that shop / area by name, or taps "Search beyond 30 km".
  // (No location yet: distances are unknown, so every shop is listed.)
  const [farOn, setFarOn] = useState(false)
  const [farLoading, setFarLoading] = useState(false)
  const kmOf = useMemo(() => new Map(shops.map((s) => [s.id, shopKm(here, s)])), [shops, here])
  const farShops = useMemo(() => shops.filter((s) => isFar(kmOf.get(s.id))).sort((a, b) => kmOf.get(a.id) - kmOf.get(b.id)), [shops, kmOf])
  useEffect(() => { setFarOn(false) }, [cat, !query, here?.lat, here?.lng]) // eslint-disable-line react-hooks/exhaustive-deps
  function searchFar() {
    setFarOn(true); setFarLoading(true)
    // Items are loaded per shop: read the closest far shops so their items can be searched.
    ensureShopProducts(farShops.filter((s) => !cat || s.category === cat).slice(0, FAR_ITEM_SHOPS).map((s) => s.id)).finally(() => setFarLoading(false))
  }
  const openIds = useMemo(() => new Set(shops.filter((s) => farOn || !isFar(kmOf.get(s.id))).map((s) => s.id)), [shops, kmOf, farOn])
  const index = useMemo(() => buildIndex(db.products.filter((p) => openIds.has(p.shopId) && sellable(p)), shops, CATEGORIES), [db.products, shops, openIds])
  const barcodeHits = query ? db.products.filter((p) => p.barcode && p.barcode === query && openIds.has(p.shopId) && sellable(p)) : []
  const found = query ? searchProducts(index, query, { limit: 600 }).map((r) => r.p).filter((p) => !barcodeHits.includes(p)) : []
  const matchingProducts = [...barcodeHits, ...oneCardPerModel(oneCardPerShoe(found)).slice(0, 200)]
  useEffect(() => { setShowAll(false) }, [query])

  const hitShops = new Set(matchingProducts.map((p) => p.shopId))
  let list = shops.filter((s) =>
    (!cat || s.category === cat) &&
    (!query || hitShops.has(s.id) || shopMatches(s, query, CATEGORIES)))

  const withDistance = list.map((s) => ({ ...s, km: kmOf.get(s.id) ?? null }))
  list = here
    ? [...withDistance].sort((a, b) => (a.km ?? 999) - (b.km ?? 999))
    : withDistance
  // Far shops go to their own list: all matches after "Search beyond 30 km",
  // otherwise only shops whose own name or area was searched.
  const farList = list.filter((s) => isFar(s.km) && (farOn || (query && shopMatches(s, query, []))))
  const farHidden = !farOn && farShops.some((s) => !cat || s.category === cat)
  list = list.filter((s) => !isFar(s.km))
  // "Nearby shops": only shops within NEARBY_KM of the delivery location, nearest first.
  if (nearby && here && !cat && !query) list = list.filter((s) => s.km != null && s.km <= NEARBY_KM)
  // Thousands of shops: draw 30 at a time, more while scrolling.
  const [shopLimit, shopSentinel, moreShops] = useShowMore(30, `${cat}|${query}|${nearby}`)

  return (
    <>
      {isChristmas() && <Quiet><ChristmasSky /></Quiet>}
      <LiveOrderCard db={db} user={user} t={t} openTrack={openTrack} />
      <div className={'gm-hero' + (!query && !cat ? ' decked' : '')}>
        <div className="gm-top">
          <button className="deliver-to" onClick={() => setLocOpen(true)}>
            <LocIcon />
            <span className="loc-text">
              <span className="loc-top"><small>{t.deliver}</small><span className="loc-change">{here ? 'Change' : 'Set'}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span></span>
              <b>{locBusy ? 'Finding your location…' : here ? here.label : t.setLoc}</b>
            </span>
          </button>
          <div className="lang-toggle" role="group" aria-label="Language">
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
            <button className={lang === 'te' ? 'on' : ''} onClick={() => setLang('te')}>తె</button>
            <button className={lang === 'hi' ? 'on' : ''} onClick={() => setLang('hi')} aria-label="हिन्दी">हि</button>
          </div>
        </div>
        <h2 className="gm-greet">{t.greet}<Quiet><NamasteIcon /></Quiet></h2>
        <div className="search">
          <span>🔍</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="" aria-label={t.search} />
          {!q && <SearchHint lang={lang} />}
          {q && <button onClick={() => setQ('')}>✕</button>}
          {voiceSupported() && <button className="mic-btn" onClick={() => setVoice(true)} aria-label="Voice search" title="Voice search">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.6" y="2.6" width="6.8" height="11.6" rx="3.4" fill="currentColor" /><path d="M5.4 11.2a6.6 6.6 0 0 0 13.2 0M12 17.8v3.4M8.8 21.2h6.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>}
        </div>
      </div>
      {!query && !cat && (
        <div className="bz-deck">
          <Quiet><ShutterStage lang={lang} /></Quiet>
          <Quiet><PickTiles categories={CATEGORIES} shops={list} lang={lang} label={catLabel} onPick={pickTile} /></Quiet>
        </div>
      )}
      {!here && (
        <div className="warn loc-ask">
          <span>Set your delivery location to see the nearest shops first.</span>
          <button className="btn primary sm" onClick={() => setLocOpen(true)}>📍 Allow location</button>
        </div>
      )}
      {locOpen && <DeliverySheet user={user} orders={db.orders} userId={user.id} onClose={() => setLocOpen(false)} />}
      {voice && <VoiceSheet onClose={() => setVoice(false)} onResult={(text) => { setVoice(false); setCat(null); setQ(text) }} pick={(alts) => bestSpoken(alts, index)} />}

      {!query && !cat && (
        <div className="banner">
          <div>
            <h3>Free delivery above {money(db.settings.freeDeliveryAbove)} within {db.settings.deliveryBaseKm} km</h3>
            <p>Groceries, medicines, bakery & more from your local shops</p>
          </div>
          <span>🛵</span>
        </div>
      )}

      {/* While searching, the results come right under the search box; the
          category grid goes away until the search is cleared. */}
      {!query && (
        <>
          <h3 className="section-title">{t.cats}</h3>
          <div className="cats">
            {CATEGORIES.map((c) => (
              <button key={c.id} className={'cat' + (cat === c.id ? ' active' : '')} style={{ background: c.color }} onClick={() => setCat(cat === c.id ? null : c.id)}>
                <span>{c.icon}</span>
                <small>{catLabel(c, lang)}</small>
              </button>
            ))}
          </div>
        </>
      )}
      {query && cat && (
        <button className="chip-x search-cat" onClick={() => setCat(null)}>
          {CATEGORIES.find((c) => c.id === cat)?.icon} {catLabel(CATEGORIES.find((c) => c.id === cat), lang)} ✕
        </button>
      )}

      {query && (() => {
        const shopOf = new Map(shops.map((s) => [s.id, s]))
        // Best match first; among equal matches, open shops and nearer shops first.
        const ranked = matchingProducts
          .filter((p) => !cat || shopOf.get(p.shopId)?.category === cat)
          .map((p, i) => ({ p, i, s: shopOf.get(p.shopId), km: kmOf.get(p.shopId) ?? null }))
          .sort((a, b) => (isFar(a.km) - isFar(b.km)) || (Math.floor(a.i / 12) - Math.floor(b.i / 12)) || ((b.s?.open ? 1 : 0) - (a.s?.open ? 1 : 0)) || ((a.km ?? 999) - (b.km ?? 999)) || (a.p.price - b.p.price))
        const shown = showAll ? ranked.slice(0, 120) : ranked.slice(0, 15)
        return (
          <>
            <h3 className="section-title">🛍️ {t.items} <small>· {ranked.length >= 200 ? '200+' : ranked.length}</small></h3>
            {ranked.length === 0 && farList.length === 0 && <div className="empty">{t.noItems} "{q}". {t.tryAgain}</div>}
            <div className="products">
              {shown.map(({ p, s, km: d }) => (
                <SearchHit key={p.id} p={p} s={s} km={d} cart={cart} openShop={openShop} pickSize={shoesOf(p, db.products).length > 1} pickModel={modelsOf(p, found).length > 1} />
              ))}
            </div>
            {ranked.length > shown.length && <button className="btn ghost block" onClick={() => setShowAll(true)}>Show more items</button>}
          </>
        )
      })()}

      <h3 className="section-title" ref={shopListRef}>
        {nearby && here && !cat && !query ? t.nearbyTitle : cat ? catLabel(CATEGORIES.find((c) => c.id === cat), lang) + ' · ' + t.nearYou : query ? `${t.shopsFor} "${q}"` : t.shops}
        <small> · {list.length}</small>
        {nearby && here && !cat && !query && <button className="chip-x" onClick={() => setNearby(false)}>{t.showAll} ✕</button>}
      </h3>
      {list.length === 0 && !(query && farList.length > 0) && <div className="empty">{nearby && here && !cat && !query ? t.noNearby : here && !query ? ft.none : t.noShops}</div>}
      <div className="shop-list">
        {list.slice(0, shopLimit).map((s) => <ShopCard key={s.id} s={s} t={t} lang={lang} hits={matchingProducts.filter((p) => p.shopId === s.id)} openShop={openShop} />)}
      </div>
      <ShowMore shown={Math.min(shopLimit, list.length)} total={list.length} sentinel={shopSentinel} more={moreShops} />

      {farList.length > 0 && (
        <>
          <h3 className="section-title">🔭 {ft.title}<small> · {farList.length}</small></h3>
          <p className="muted far-hint">{ft.hint}</p>
          <div className="shop-list">
            {farList.slice(0, 60).map((s) => <ShopCard key={s.id} s={s} t={t} lang={lang} hits={matchingProducts.filter((p) => p.shopId === s.id)} openShop={openShop} />)}
          </div>
        </>
      )}
      {farOn && farLoading && <div className="empty">{ft.loading}</div>}
      {farOn && !farLoading && farList.length === 0 && <div className="empty">{ft.noFar}</div>}
      {farHidden && !(nearby && !query && !cat) && <button className="btn ghost block far-more" onClick={searchFar}>{ft.more}</button>}
      {farOn && <button className="btn ghost block far-more" onClick={() => setFarOn(false)}>{ft.less}</button>}
    </>
  )
}

function ShopCard({ s, t, lang, hits, openShop }) {
  const { t: ft } = useFar()
  const c = CATEGORIES.find((x) => x.id === s.category)
  const far = isFar(s.km)
  return (
    <button className={'shop-card' + (s.open ? '' : ' closed')} onClick={() => openShop(s.id)}>
      <div className="shop-img" style={{ background: c?.color }}>{s.photoUrl ? <img src={s.photoUrl} alt="" loading="lazy" /> : s.icon}</div>
      <div className="shop-info">
        <b>{s.name}</b>
        <small>{catLabel(c, lang)} · {s.address}</small>
        <div className="meta">
          {s.open && <span className="open-dot">{t.open}</span>}
          <span className="rating">★ {s.rating}</span>
          {s.km != null && <span className={far ? 'far-tag' : ''}>📍 {kmText(s.km)}{far ? ` · ${ft.tag}` : ''}</span>}
          {!far && <span>🛵 {quoteEta(s.eta, s.km)}</span>}
          {!s.open && <span className="closed-tag">Closed now{opensAt(s)}</span>}
        </div>
        {s.notice && <small className="offer-tag">📢 {s.notice}</small>}
        {hits.length > 0 && <small className="hits">Has: {hits.slice(0, 3).map((p) => p.name).join(', ')}</small>}
      </div>
    </button>
  )
}

// " · opens 4 PM" for a shop that is closed by its timings ('' when the owner switched it off).
const opensAt = (s) => { const n = s.on ? nextOpen(s.hours) : ''; return n ? ` · opens ${n}` : '' }

function SearchHit({ p, s, km, cart, openShop, pickSize, pickModel }) {
  const { add, t: ft } = useFar()
  const n = cart?.shopId === p.shopId ? cart.items.find((x) => x.productId === p.id)?.qty || 0 : 0
  return (
    <div className={'product tap search-hit' + (p.inStock ? '' : ' oos')} onClick={() => openShop(p.shopId)}>
      {p.images[0] ? <img className="p-img" src={p.images[0]} alt="" loading="lazy" /> : <div className="p-emoji">{p.emoji || '📦'}</div>}
      <div className="p-info">
        <span className={'hit-shop-top' + (s && !s.open ? ' closed' : '')}>🏪 {s?.name || 'Shop'}{km != null ? <em className={isFar(km) ? 'far-tag' : ''}> · 📍 {kmText(km)}{isFar(km) ? ` · ${ft.tag}` : ''}</em> : null}{s && !s.open ? <em> · Closed now</em> : null}</span>
        <b>{p.name}</b>
        <small>{pickModel ? (parseColour(p.unit) ? 'Colour enchukondi' : 'Phone model enchukondi') : pickSize ? `${parseShoe(p.unit).colour} · size enchukondi`.replace(/^ · /, '') : p.unit}</small>
        {p.offer && <span className="offer-tag">🏷️ {p.offer}</span>}{p.rxRequired && <span className="rx-tag">℞ Prescription needed</span>}
        <div><span className="price">{money(p.price)}</span>{p.mrp > p.price && <s>{money(p.mrp)}</s>}</div>
      </div>
      {!p.inStock ? <span className="oos-tag">Out of stock</span>
        : !s?.open ? null
          : pickModel ? <button className="btn add">{parseColour(p.unit) ? 'Colour' : 'Model'} ▾</button>
          : pickSize ? <button className="btn add">Size ▾</button>
          : n === 0 ? <button className="btn add" onClick={(e) => { e.stopPropagation(); add(p, 1) }}>ADD</button>
            : (
              <div className="qty" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => addToCart(p, -1)}>−</button><b key={n}>{n}</b><button onClick={() => add(p, 1)}>+</button>
              </div>
            )}
    </div>
  )
}

function ShopPage({ db, cart, shopId, back }) {
  const { here, add } = useFar()
  const shop = db.shops.find((s) => s.id === shopId)
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [detail, setDetail] = useState(null)
  const [picks, setPicks] = useState({}) // vegetables: the weight (kg / grams) chosen on each card
  const [limit, sentinel, more] = useShowMore(40, `${shopId}|${type}|${q}`)
  const all = useMemo(() => db.products.filter((p) => p.shopId === shopId && sellable(p)), [db.products, shopId])
  const [loadTry, setLoadTry] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)
  useEffect(() => {
    setLoadFailed(false)
    ensureShopProducts([shopId]).then(() => { if (!isShopLoaded(shopId)) setLoadFailed(true) })
  }, [shopId, loadTry])
  const loadingItems = !isShopLoaded(shopId)
  if (!shop) return <><button className="back" onClick={back}>← Back</button><div className="empty">Shop not found</div></>
  const types = [...new Set(all.map((p) => p.type).filter(Boolean))]
  const query = q.trim().toLowerCase()
  const byWeight = sellsByWeight(shop.category)
  const pickWeight = (p) => setPicks((m) => ({ ...m, [pickKey(p)]: p.id }))
  const matching = groupFishSizes(all.filter((p) => (!type || p.type === type) &&
    (!query || p.name.toLowerCase().includes(query) || (p.type || '').toLowerCase().includes(query) || (parseModel(p.unit) && findPhones(query, [`${p.name} ${parseModel(p.unit)}`]).length > 0) || (p.barcode && p.barcode === q.trim()))))
  const products = byWeight ? oneCardPerItem(matching, picks) : oneCardPerModel(oneCardPerShoe(matching))
  const qty = (pid) => (cart?.shopId === shopId ? cart.items.find((x) => x.productId === pid)?.qty || 0 : 0)
  const c = CATEGORIES.find((x) => x.id === shop.category)
  // Show products grouped under their type, like sections in Zepto/Instamart.
  const groups = types.length && !type && !query
    ? [...types.map((t) => [t, products.filter((p) => p.type === t)]), ['Other', products.filter((p) => !p.type)]].filter(([, l]) => l.length)
    : [['', products]]
  // Draw only `limit` products in total (more load while scrolling).
  let budget = limit
  const shownGroups = []
  for (const [g, l] of groups) {
    if (budget <= 0) break
    shownGroups.push([g, l.slice(0, budget), l.length])
    budget -= l.length
  }
  const shownCount = Math.min(limit, products.length)

  // A closed shop has no ADD button: say why, or it looks like the cart is broken.
  const closedTag = shop.open ? null : <span className="closed-tag shut">🕒 Shop closed{opensAt(shop)}</span>
  const addControls = (p) => {
    const n = qty(p.id)
    return !p.inStock ? <span className="oos-tag">Out of stock</span>
      : !shop.open ? closedTag
        : n === 0 ? <button className="btn add" onClick={(e) => { e.stopPropagation(); add(p, 1) }}>ADD</button>
          : (
            <div className="qty" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => addToCart(p, -1)}>−</button><b key={n}>{n}</b><button onClick={() => add(p, 1)}>+</button>
            </div>
          )
  }

  return (
    <>
      <button className="back" onClick={back}>← Back</button>
      {shop.photoUrl && <ShopShutter open={shop.open}><img className="shop-cover" src={shop.photoUrl} alt={shop.name} /></ShopShutter>}
      <div className="shop-head" style={{ background: c?.color }}>
        <div className="shop-img big">{shop.icon}</div>
        <div>
          <h2>{shop.name}</h2>
          <p>{c?.name} · {shop.address}</p>
          <div className="meta">
            <span className="rating">★ {shop.rating}{shop.ratingCount ? ` (${shop.ratingCount})` : ''}</span>
            {!isFar(shopKm(here, shop)) && <span>🛵 {quoteEta(shop.eta, shopKm(here, shop))}</span>}
            {shop.hours && <span>🕒 {todayText(shop.hours)}</span>}
          </div>
        </div>
      </div>
      <FarNotice shop={shop} />
      {shop.notice && <div className="shop-notice">📢 {shop.notice}</div>}
      {shop.description && <p className="shop-about">{shop.description}</p>}
      {!shop.open && <div className="warn">{shop.closedMessage || "This shop is closed right now. You can browse but can't order."}{opensAt(shop) && <b> Opens {nextOpen(shop.hours)}.</b>}</div>}
      <div className="search"><span>🔍</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search in ${shop.name}`} /></div>
      {types.length > 1 && (
        <div className="chips scroll">
          <button className={!type ? 'active' : ''} onClick={() => setType('')}>All ({all.length})</button>
          {types.map((t) => <button key={t} className={type === t ? 'active' : ''} onClick={() => setType(t)}>{t}</button>)}
        </div>
      )}
      {loadingItems && !loadFailed && <div className="empty">Loading items…</div>}
      {loadingItems && loadFailed && <div className="empty">Could not load items. <button className="btn sm" onClick={() => setLoadTry((n) => n + 1)}>Try again</button></div>}
      {!loadingItems && products.length === 0 && <div className="empty">No products found</div>}
      {shownGroups.map(([g, list, total]) => (
        <section key={g || 'all'}>
          {g && <h3 className="section-title">{g} <small className="muted">({total})</small></h3>}
          <div className="products grid-cards">
            {list.map((p) => (
              <div key={byWeight && weightsOf(p, matching).length ? pickKey(p) : p.id} className={'product tap' + (p.inStock ? '' : ' oos')} onClick={() => setDetail(p)}>
                {p.images[0] ? <img className="p-img" src={p.images[0]} alt="" loading="lazy" /> : <div className="p-emoji">{p.emoji || '📦'}</div>}
                <div className="p-info">
                  <b>{p.name}</b>
                  {byWeight && weightsOf(p, matching).length > 1 ? (
                    <select className="wt-pick" value={p.id} aria-label={`${p.name} kg / grams`} onClick={(e) => e.stopPropagation()} onChange={(e) => pickWeight(matching.find((x) => x.id === e.target.value))}>
                      {weightsOf(p, matching).map((x) => <option key={x.id} value={x.id}>{x.unit} · {money(x.price)}{qty(x.id) ? ` · 🛒 ${qty(x.id)}` : ''}{x.inStock ? '' : ' · Out of stock'}</option>)}
                    </select>
                  ) : <small>{modelsOf(p, matching).length > 1 ? `${modelsOf(p, matching).length} ${parseColour(p.unit) ? 'colours' : 'phone models'}` : shoesOf(p, matching).length > 1 ? shoeSummary(shoesOf(p, matching)) : p.unit}</small>}
                  {p.offer && <span className="offer-tag">🏷️ {p.offer}</span>}{p.rxRequired && <span className="rx-tag">℞ Prescription needed</span>}
                  <div>
                    <span className="price">{money(p.price)}</span>
                    {p.mrp > p.price && <><s>{money(p.mrp)}</s><span className="off">{Math.round((1 - p.price / p.mrp) * 100)}% off</span></>}
                  </div>
                </div>
                {modelsOf(p, matching).length > 1 && p.inStock ? (shop.open ? <button className="btn add">{parseColour(p.unit) ? 'Colour' : 'Model'} ▾</button> : closedTag) : shoesOf(p, matching).length > 1 ? (p.inStock ? (shop.open ? <button className="btn add">Size ▾</button> : closedTag) : <span className="oos-tag">Out of stock</span>) : addControls(p)}
              </div>
            ))}
          </div>
        </section>
      ))}
      <ShowMore shown={shownCount} total={products.length} sentinel={sentinel} more={more} />
      {detail && <ProductDetail oneModel={modelsOf(detail, matching).length === 1} p={db.products.find((x) => x.id === detail.id) || detail} all={all} byWeight={byWeight} onPick={(x) => { setDetail(x); if (byWeight) pickWeight(x) }} controls={addControls} onClose={() => setDetail(null)} />}
      <ShopReviews shopId={shopId} count={shop.ratingCount} />
      {cart?.shopId === shopId && <div style={{ height: 60 }} />}
    </>
  )
}

function ProductDetail({ oneModel, p, all, byWeight, onPick, controls, onClose }) {
  const sizes = byWeight ? weightsOf(p, all) : fishSizesOf(p, all) // same item in other sizes
  const [i, setI] = useState(0)
  // Shoes: colour first, then size. Nothing can be added before a size is tapped, so a wrong size is never ordered.
  const shoes = shoesOf(p, all)
  const shoe = shoes.length > 1 ? parseShoe(p.unit) : null
  const [sized, setSized] = useState(false)
  const colours = shoe ? [...new Set(shoes.map((x) => parseShoe(x.unit).colour))] : []
  const ofColour = shoe ? shoes.filter((x) => parseShoe(x.unit).colour === shoe.colour) : []
  const mustSize = !!shoe && !sized && sortSizes(new Set(ofColour.map((x) => parseShoe(x.unit).size))).length > 1
  const pickColour = (c) => {
    const l = shoes.filter((x) => parseShoe(x.unit).colour === c), same = l.find((x) => parseShoe(x.unit).size === shoe.size)
    setI(0); setSized(sized && !!same?.inStock)
    onPick(same?.inStock ? same : l.find((x) => x.inStock) || l[0])
  }
  // Covers and glass: the phone model must be tapped first, so a wrong one is never ordered.
  const models = modelsOf(p, all), isColour = !!parseColour(p.unit)
  const [modelOk, setModelOk] = useState(oneModel)
  const [mq, setMq] = useState('')
  const mustModel = models.length > 1 && !modelOk
  const modelHits = mq.trim() ? models.filter((x) => findPhones(mq, [pickText(x.unit)]).length) : models
  const imgs = p.images || []
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={p.name}>
        <button className="sheet-close" onClick={onClose} aria-label="Close">✕</button>
        {imgs.length ? (
          <>
            <img className="sheet-img" src={imgs[Math.min(i, imgs.length - 1)]} alt={p.name} />
            {imgs.length > 1 && (
              <div className="sheet-thumbs">
                {imgs.map((u, k) => <img key={u} src={u} alt="" className={k === i ? 'on' : ''} onClick={() => setI(k)} />)}
              </div>
            )}
          </>
        ) : <div className="sheet-emoji">{p.emoji || '📦'}</div>}
        <h3>{p.name}</h3>
        <p className="muted">{mustModel ? `${models.length} ${isColour ? 'colours' : 'phone models'}` : mustSize ? shoeSummary(ofColour) : p.unit}{p.type ? ` · ${p.type}` : ''}</p>
        {shoe && colours.length > 1 && (
          <><b>Colour · రంగు</b><div className="chips fish-pick" aria-label="Colours">
            {colours.map((c) => <button key={c} className={c === shoe.colour ? 'active' : ''} onClick={() => pickColour(c)}><i className="dot" style={{ background: colourCss(c) }} />{c || 'Other'}</button>)}
          </div></>
        )}
        {shoe && ofColour.length > 1 && (
          <><b>Size · సైజు</b><div className="chips fish-pick" aria-label="Sizes">
            {ofColour.map((x) => <button key={x.id} disabled={!x.inStock} title={x.inStock ? '' : 'Out of stock'} className={!mustSize && x.id === p.id ? 'active' : ''} onClick={() => { setSized(true); onPick(x) }}>{sizeText(parseShoe(x.unit).size) || x.unit}</button>)}
          </div></>
        )}
        {models.length > 1 && (
          <><b>{isColour ? 'Colour · రంగు' : 'Mee phone model · మీ ఫోన్ మోడల్'}</b>
            {models.length > 8 && <div className="pot-own"><input value={mq} placeholder={isColour ? 'Search' : 'Model search: Vivo Y11…'} aria-label="Search phone model" onChange={(e) => setMq(e.target.value)} /></div>}
            <div className="chips fish-pick model-list" aria-label="Phone models">
              {modelHits.map((x) => <button key={x.id} disabled={!x.inStock} title={x.inStock ? '' : 'Out of stock'} className={!mustModel && x.id === p.id ? 'active' : ''} onClick={() => { setModelOk(true); setI(0); onPick(x) }}>{pickText(x.unit)}</button>)}
              {!modelHits.length && <small className="muted">Ee model ee shop lo ledu</small>}
            </div></>
        )}
        {sizes.length > 1 && (
          <div className="chips fish-pick" aria-label="Sizes">
            {sizes.map((x) => <button key={x.id} className={x.id === p.id ? 'active' : ''} onClick={() => onPick(x)}>{x.unit.replace(/^1 (?=pair|fish)/, '')} · {money(x.price)}</button>)}
          </div>
        )}
        {p.offer && <span className="offer-tag">🏷️ {p.offer}</span>}{p.rxRequired && <span className="rx-tag">℞ Prescription needed</span>}
        <div className="row">
          <div>
            <span className="price big">{money(p.price)}</span>
            {p.mrp > p.price && <><s>{money(p.mrp)}</s><span className="off">{Math.round((1 - p.price / p.mrp) * 100)}% off</span></>}
          </div>
          {mustModel && p.inStock ? <b className="error-text">{isColour ? 'Colour select cheyandi · రంగు నొక్కండి' : 'Phone model select cheyandi · మోడల్ నొక్కండి'}</b> : mustSize && p.inStock ? <b className="error-text">Size select cheyandi · సైజు నొక్కండి</b> : controls(p)}
        </div>
        {p.description && <p className="sheet-desc">{p.description}</p>}
        {p.stockQty != null && p.stockQty <= 5 && p.inStock && <small className="error-text">Only {p.stockQty} left</small>}
      </div>
    </div>
  )
}

function Cart({ db, user, cart, openShop, onPlaced }) {
  const { list: saved } = useAddresses(user)
  const dloc = useDeliveryLocation()
  // A saved address brings its own text and receiver; anywhere else is typed here.
  const sel = saved.find((a) => a.id === dloc?.addressId) || null
  const [typed, setTyped] = useState(dloc?.addressText || (saved.length ? '' : user.address || ''))
  useEffect(() => { if (dloc?.addressText) setTyped(dloc.addressText) }, [dloc?.addressText])
  // Never leave a saved address's text on a different map point (e.g. Home's text on the live location).
  useEffect(() => { setTyped((x) => (saved.some((a) => a.address === x.trim()) ? '' : x)) }, [saved])
  const address = sel ? sel.address : typed
  const [keepAs, setKeepAs] = useState('') // save the typed address as home / work / other
  const [payment, setPayment] = useState('COD')
  const [note, setNote] = useState('')
  const [receiver, setReceiver] = useState({ name: '', phone: '' })
  const [locOpen, setLocOpen] = useState(false)
  const [farKm, setFarKm] = useState('') // the saved map location is too far from this shop
  const [upiConfirmed, setUpiConfirmed] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [promo, setPromo] = useState(null) // { code, discount, description }
  const [rx, setRx] = useState(null) // uploaded prescription { path, name }
  const { beforeOrder } = useFar()
  const [online, setOnline] = useState(false)
  useEffect(() => { paymentsConfig().then((c) => setOnline(!!c.enabled)) }, [])
  if (!cart) return <div className="empty empty-cart"><img src={emptyCartImg} width={756} height={756} alt="Oops! Nothing. Your cart is empty" /><small>Add items from any shop to get started</small></div>

  const shop = db.shops.find((s) => s.id === cart.shopId)
  if (!shop) return <div className="empty big">🛒<p>This shop is no longer available</p><button className="btn" onClick={() => addToCart({ shopId: null }, 0)}>Clear cart</button></div>
  const lat = dloc?.lat ?? user.lat, lng = dloc?.lng ?? user.lng
  const km = distanceKm(shop.lat, shop.lng, lat, lng)
  const base = cartTotals(cart, db.settings, km)
  // Drop the preview if the cart no longer meets the code's rules; the server re-checks anyway.
  const discount = promo ? Math.min(promo.discount, base.itemTotal) : 0
  const t = { ...base, discount, total: base.total - discount }
  const products = db.products
  const upiReady = payment !== 'UPI' || upiConfirmed
  // Medicines marked ℞ by the shop: the order needs a prescription (the server checks too).
  const rxItems = cart.items.filter((it) => products.find((x) => x.id === it.productId)?.rxRequired)
  const rxMissing = rxItems.length > 0 && !rx

  function order() {
    if (placing) return
    if (!address.trim()) return alert('Please enter delivery address')
    if (!shop.open) return alert(`Shop is closed now${opensAt(shop)}`)
    if (rxMissing) return alert('Please attach a prescription for the ℞ medicines first')
    if (payment === 'UPI' && !upiConfirmed) return alert("Please confirm you've completed the UPI payment first")
    if (!sel && receiver.phone && !/^[6-9]\d{9}$/.test(receiver.phone.trim())) return alert("Please enter the receiver's 10-digit mobile number")
    beforeOrder(shop, sendOrder) // farther than 30 km: ask once more, clearly
  }
  async function sendOrder() {
    setPlacing(true)
    const to = sel ? { name: sel.receiverName, phone: sel.receiverPhone } : receiver
    const who = to.name.trim() || to.phone.trim()
      ? `Receiver: ${[to.name.trim(), to.phone.trim()].filter(Boolean).join(' ')}` : ''
    const fullNote = [note.trim(), who].filter(Boolean).join(' · ')
    const res = await placeOrder({ address: address.trim(), payment, note: fullNote, promoCode: promo?.code, lat, lng, shownFee: base.deliveryFee, prescriptionPath: rxItems.length ? rx?.path : null })
    setPlacing(false)
    if (res.error) {
      if (/promo/i.test(res.error)) setPromo(null)
      // Too far: nearly always an old map location on the phone (the typed address is not used
      // for distance), so say that and open the location box instead of a dead-end message.
      const far = /([\d.]+) km దూరం/.exec(res.error)
      if (far) { setFarKm(far[1]); setLocOpen(true); return }
      return alert(res.error)
    }
    if (!sel && keepAs && lat != null) {
      const r = await saveAddress(user, { kind: keepAs, address: typed, lat, lng, place: dloc?.source === 'past' ? '' : dloc?.label, receiverName: receiver.name, receiverPhone: receiver.phone })
      if (r.error) alert(`The order is placed, but the address was not saved: ${r.error}`)
    }
    if (payment === 'RAZORPAY') {
      const p = await payOnline(res.id)
      if (p.error) alert(p.error)
    }
    sfx.success()
    onPlaced(res.id)
  }

  return (
    <>
      <h2 className="page-title">Your Cart</h2>
      <FullCart kinds={cart.items.length} count={cart.items.reduce((n, x) => n + x.qty, 0)} total={money(base.itemTotal)} />
      <FarNotice shop={shop} />
      <div className="card">
        <button className="link" onClick={() => openShop(shop.id)}>{shop.icon} <b>{shop.name}</b> — add more →</button>
        {cart.items.map((it) => {
          const p = products.find((x) => x.id === it.productId) || { id: it.productId, shopId: cart.shopId, ...it }
          return (
            <div key={it.productId} className="cart-row">
              <span>{it.emoji} {it.name} <small>{it.unit}</small></span>
              <div className="qty sm"><button onClick={() => addToCart(p, -1)}>−</button><b>{it.qty}</b><button onClick={() => addToCart(p, 1)}>+</button></div>
              <b>{money(it.price * it.qty)}</b>
            </div>
          )
        })}
        {rxItems.length > 0 && (!OTC_ONLY
          ? <PrescriptionUpload items={rxItems} rx={rx} setRx={setRx} />
          : <div className="note">℞ {rxItems.map((i) => i.name).join(', ')} need a prescription. Please remove them here and order them on www.meebazar.shop.</div>)}
      </div>
      <div className="card">
        <div className="deliver-box">
          <LocIcon />
          <span className="loc-text"><small>Delivering to</small><b>{sel ? `${addressIcon(sel)} ${addressTitle(sel)}` : dloc?.label || 'Set delivery location'}</b>{sel && <small className="addr-text">{sel.address}</small>}{sel && (sel.receiverName || sel.receiverPhone) && <small>👤 {[sel.receiverName, sel.receiverPhone].filter(Boolean).join(' · ')}</small>}</span>
          <button type="button" className="btn sm" onClick={() => setLocOpen(true)}>Change</button>
        </div>
        {locOpen && <DeliverySheet user={user} orders={db.orders} userId={null} onClose={() => setLocOpen(false)} onSaved={() => setFarKm('')}
          note={farKm ? <>⚠️ Phone lo save ayina location “{dloc?.label || 'old location'}” ee shop nundi <b>{farKm} km</b> dooram lo undi. Meeru ippudu unna chota ki delivery kavalante kinda <b>Use my current location</b> nokkandi.<br />మీ సేవ్ అయిన లొకేషన్ పాతది కావచ్చు — కింద బటన్ నొక్కి సరిచేసి, మళ్ళీ ఆర్డర్ చేయండి.</> : null} />}
        {!sel && (
          <>
            {saved.length > 0 && <small className="muted">This is not one of your saved addresses. Tap Change to pick Home, Work or Other.</small>}
            <label>Full address for this order
              <textarea rows={2} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="House / flat no., street, area, landmark" />
            </label>
            <div className="grid2">
              <label>Receiver name (optional)<input value={receiver.name} onChange={(e) => setReceiver({ ...receiver, name: e.target.value })} placeholder="e.g. Amma" /></label>
              <label>Receiver mobile (optional)<input value={receiver.phone} onChange={(e) => setReceiver({ ...receiver, phone: e.target.value })} inputMode="numeric" maxLength={10} placeholder="10-digit mobile" /></label>
            </div>
            {saved.length < MAX_ADDRESSES && lat != null && (
              <div className="chips keep-as"><small>Save for next time as</small>
                {[['home', '🏠 Home'], ['work', '💼 Work'], ['other', '📍 Other']].map(([k, l]) => <button key={k} type="button" className={keepAs === k ? 'active' : ''} aria-pressed={keepAs === k} onClick={() => setKeepAs(keepAs === k ? '' : k)}>{l}</button>)}
              </div>
            )}
          </>
        )}
        <label>Note for shop &amp; delivery partner (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. call before coming, near temple, 2nd floor, less spicy" />
        </label>
        <small className="muted">The delivery partner sees this note and the address.</small>
        <div className="pay">
          {[['COD', '💵 Cash on Delivery'], ...(online ? [['RAZORPAY', '💳 Pay online (UPI / Card / Netbanking)']] : []), ['UPI', '📱 Pay shop directly by UPI']].map(([v, l]) => (
            <label key={v} className={'radio' + (payment === v ? ' active' : '')}>
              <input type="radio" checked={payment === v} onChange={() => setPayment(v)} />{l}
            </label>
          ))}
        </div>
        {payment === 'UPI' && (
          <UpiCheckout key={`${t.total}|${t.deliveryFee}`} shop={shop} amount={t.total} fee={t.deliveryFee} companyUpi={db.settings.companyUpiId} setConfirmed={setUpiConfirmed} />
        )}
      </div>
      <PromoBox shopId={shop.id} itemTotal={base.itemTotal} promo={promo} setPromo={setPromo} />
      <div className="card bill">
        <div><span>Item total</span><span>{money(t.itemTotal)}</span></div>
        <div><span>Delivery fee{t.extraKm > 0 && ` (${km.toFixed(1)} km)`}</span><span>{t.deliveryFee ? money(t.deliveryFee) : <i className="free">FREE</i>}</span></div>
        {t.discount > 0 && <div className="discount"><span>Promo {promo.code}</span><span>− {money(t.discount)}</span></div>}
        {t.extraKm > 0
          ? <small>{money(db.settings.deliveryFee)} up to {db.settings.deliveryBaseKm} km + {money(db.settings.deliveryPerKm)} per extra km. Free delivery above {money(db.settings.freeDeliveryAbove)} is only within {db.settings.deliveryBaseKm} km.</small>
          : t.deliveryFee > 0 && <small>Add {money(db.settings.freeDeliveryAbove - t.itemTotal)} more for free delivery</small>}
        <div className="total"><span>To Pay</span><span>{money(t.total)}</span></div>
        {t.deliveryFee > 0 && db.settings.companyUpiId && payment !== 'RAZORPAY' && (
          <small className="muted">Items {money(t.total - t.deliveryFee)} → {shop.name} · Delivery fee {money(t.deliveryFee)} → Mee Bazar{payment === 'COD' ? ' (pay the rider: cash, or scan Mee Bazar QR on their phone)' : ''}</small>
        )}
      </div>
      <button className="btn primary block lg" disabled={!upiReady || placing || rxMissing} onClick={order}>
        {placing ? 'Placing order…' : rxMissing ? (OTC_ONLY ? '℞ Remove the prescription medicines first' : '℞ Attach prescription above first') : payment === 'UPI' && !upiConfirmed ? 'Confirm payment above first' : payment === 'RAZORPAY' ? `Place Order & Pay · ${money(t.total)}` : `Place Order · ${money(t.total)}`}
      </button>
    </>
  )
}

// Prescription for ℞ medicines: photo or PDF, kept private (only this shop and Mee Bazar admin see it).
function PrescriptionUpload({ items, rx, setRx }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function pick(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true); setErr('')
    const r = await uploadPrescription(file)
    setBusy(false)
    if (r.error) return setErr(r.error)
    setRx({ path: r.path, name: r.name })
  }
  return (
    <div className="warn rx-upload">
      ℞ <b>Prescription needed</b> for {items.map((i) => i.name).join(', ')}.
      <br /><small>ప్రిస్క్రిప్షన్ ఫోటో పెట్టండి. షాప్ వాళ్ళు చూసి సరిగ్గా ఉంటేనే మందులు ఇస్తారు.</small>
      <div className="rx-file">
        <label className="btn sm rx-attach">
          📷 {rx ? 'Change' : 'Attach prescription'}
          <input type="file" accept="image/*,application/pdf" onChange={pick} hidden />
        </label>
        {busy && <small>Uploading…</small>}
        {rx && !busy && <small>✅ {rx.name || 'Prescription attached'}</small>}
      </div>
      {err && <small className="error">{err}</small>}
      <small className="muted">Only this shop and Mee Bazar can see it. The shop may cancel the order if it is not a valid doctor's prescription.</small>
    </div>
  )
}

function PromoBox({ shopId, itemTotal, promo, setPromo }) {
  const [code, setCode] = useState('')
  const [offers, setOffers] = useState([])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { availablePromos(shopId).then(setOffers) }, [shopId])
  // Re-check when the cart total changes (e.g. items removed below the minimum).
  useEffect(() => {
    if (!promo) return
    checkPromo(promo.code, shopId, itemTotal).then((r) => {
      if (r.error) { setPromo(null); setMsg(r.error) } else if (r.discount !== promo.discount) setPromo(r)
    })
  }, [itemTotal]) // eslint-disable-line react-hooks/exhaustive-deps

  async function apply(c) {
    setBusy(true); setMsg('')
    const r = await checkPromo(c, shopId, itemTotal)
    setBusy(false)
    if (r.error) { setMsg(r.error); return }
    setPromo(r); setCode('')
  }

  if (promo) {
    return (
      <div className="card promo applied">
        <span>🎉 <b>{promo.code}</b> applied — you save <b>{money(promo.discount)}</b></span>
        <button className="btn ghost sm" onClick={() => { setPromo(null); setMsg('') }}>Remove</button>
      </div>
    )
  }
  return (
    <div className="card promo">
      <b>🏷️ Promo code</b>
      <form className="promo-row" onSubmit={(e) => { e.preventDefault(); apply(code) }}>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Enter code e.g. WELCOME50" />
        <button className="btn sm" disabled={busy || !code.trim()}>{busy ? '…' : 'Apply'}</button>
      </form>
      {msg && <small className="error-text">{msg}</small>}
      {offers.length > 0 && (
        <div className="offers">
          {offers.map((o) => (
            <button key={o.code} type="button" className="offer" onClick={() => apply(o.code)}>
              <b>{o.code}</b><small>{o.description || (o.discount_type === 'flat' ? `${money(o.value)} off` : `${Number(o.value)}% off`)}{Number(o.min_order) > 0 ? ` · min ${money(o.min_order)}` : ''}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Pay by UPI: items money straight to the shop's UPI, and the delivery fee
// to Mee Bazar's own UPI (when the admin has set it). Mee Bazar never holds
// the shop's money. Without a Mee Bazar UPI ID, the whole amount goes to the shop.
function UpiCheckout({ shop, amount, fee = 0, companyUpi, setConfirmed }) {
  const split = fee > 0 && !!companyUpi
  const [paid, setPaid] = useState({ shop: false, fee: false })
  useEffect(() => { setConfirmed(paid.shop && (!split || paid.fee)) }, [paid, split]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!isUpiId(shop.upiId)) {
    return <div className="warn">This shop hasn't set up UPI yet — please choose Cash on Delivery.</div>
  }
  const shopAmount = split ? amount - fee : amount
  return (
    <>
      <UpiPayBox step={split ? '1' : null} title={`Pay ${shop.name}`} upiId={shop.upiId} qr={shop.upiQr} payee={shop.name} amount={shopAmount}
        hint={`Items money goes straight to ${shop.name} — Mee Bazar never holds it. The shop confirms it before packing.`}
        checked={paid.shop} onCheck={(v) => setPaid((p) => ({ ...p, shop: v }))} />
      {split && (
        <UpiPayBox step="2" title="Pay delivery fee to Mee Bazar" upiId={companyUpi} payee="Mee Bazar" amount={fee}
          hint="The delivery fee goes to Mee Bazar, which pays your delivery partner."
          checked={paid.fee} onCheck={(v) => setPaid((p) => ({ ...p, fee: v }))} />
      )}
    </>
  )
}

function UpiPayBox({ step, title, upiId, qr, payee, amount, hint, checked, onCheck }) {
  const link = upiPayLink({ upiId, payeeName: payee, amount, orderId: payee, qr })
  const own = shopQr(upiId, qr) // the shop's own sticker QR: the customer types the amount
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <b>{step ? `Step ${step} · ` : ''}{title} · {money(amount)}</b>
      <p className="muted" style={{ marginTop: 4 }}>Scan with any UPI app, or tap to open one directly. {hint}</p>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <img src={upiQrImage(own ? own.raw : link)} alt={`UPI QR code for ${payee}`} width={140} height={140} style={{ borderRadius: 8, border: '1px solid #eee' }} />
        <div style={{ flex: 1, minWidth: 160 }}>
          <a className="btn primary sm" href={link} style={{ display: 'inline-block', marginBottom: 8 }}>Open UPI app</a>
          <div><small className="muted">UPI ID: {upiId}</small></div>
          <div><small className="muted">Amount: {money(amount)}</small></div>
          {own && <div><small>QR scan chesaka <b>{money(amount)}</b> type cheyandi</small></div>}
          <CopyUpi upiId={upiId} />
        </div>
      </div>
      <label className="radio" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} />
        I've paid {money(amount)} to {payee}
      </label>
    </div>
  )
}

function MyOrders({ db, user, open }) {
  const orders = db.orders.filter((o) => o.customerId === user.id)
  const [push, setPush] = usePushAutoRenew(orders.length > 0)
  if (!orders.length) return <div className="empty big">📦<p>No orders yet</p></div>
  return (
    <>
      <h2 className="page-title">My Orders</h2>
      {push !== 'on' && <PushAsk who="customer" push={push} setPush={setPush} />}
      {orders.map((o) => {
        const shop = db.shops.find((s) => s.id === o.shopId)
        return (
          <button key={o.id} className="card order-card" onClick={() => open(o.id)}>
            <div className="row"><b>{shop?.icon} {shop?.name}</b><span><EtaChip o={o} shop={shop} /> <StatusBadge s={o.status} /></span></div>
            <small>{o.items.map((i) => `${i.name} × ${i.qty}`).join(', ')}</small>
            <div className="row"><small>#{o.code} · {timeAgo(o.createdAt)}</small><b>{money(o.total)}</b></div>
          </button>
        )
      })}
    </>
  )
}

const ACTIVE = ['placed', 'accepted', 'packed', 'picked_up', 'out_for_delivery']
const STEP_TEXT = {
  placed: 'Waiting for the shop to accept…', accepted: 'Shop accepted — packing your items', packed: 'Packed — waiting for pickup',
  picked_up: 'Picked up — on the way', out_for_delivery: 'Out for delivery — almost there!',
}

function OrderTimer({ o, shop, rider, roadMins }) {
  const now = useNow(1000)
  if (o.status === 'delivered') {
    const at = o.deliveredAt || o.history.find((h) => h.status === 'delivered')?.at
    return at ? <div className="timer done">✅ Delivered in <b>{Math.max(1, Math.round((at - o.createdAt) / 60000))} min</b></div> : null
  }
  if (!ACTIVE.includes(o.status)) return null
  const { mins, due, late } = orderEta(o, shop, now, rider, roadMins)
  const rough = o.status === 'placed' || o.status === 'accepted' // exact once packed
  const pct = Math.min(97, Math.max(3, ((now - o.createdAt) / (due - o.createdAt)) * 100))
  return (
    <div className={'timer' + (late ? ' late' : '')}>
      <small>{STEP_TEXT[o.status]}</small>
      <div className="timer-clock">{mins}<small>{mins === 1 ? 'min' : 'mins'} left{rough ? ' (about)' : ''}</small></div>
      <div className="timer-bar"><i style={{ width: pct + '%' }} /></div>
      <small>{rough ? 'Roughly by' : 'Expected by'} <b>{new Date(due).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b>{late ? ' · Taking a little longer, sorry for the wait' : ''}</small>
    </div>
  )
}

function EtaChip({ o, shop }) {
  const now = useNow(30000)
  if (!ACTIVE.includes(o.status)) return null
  return <span className="eta-chip">⏱ {orderEta(o, shop, now).mins} min</span>
}

function TrackOrder({ db, id, back }) {
  const now = useNow(5000)
  const o = db.orders.find((x) => x.id === id)
  // Live from the moment a rider takes the order (riding to the shop too).
  const riding = !!o?.partnerId && ['accepted', 'packed', 'picked_up', 'out_for_delivery'].includes(o?.status)
  const toShop = riding && ['accepted', 'packed'].includes(o?.status)
  const [rider, setRider] = useState(null)
  const [pin, setPin] = useState(null)
  const pinNeeded = !!o && ACTIVE.includes(o.status)
  useEffect(() => {
    if (!pinNeeded) return
    let alive = true
    fetchDeliveryPin(id).then((p) => { if (alive) setPin(p) })
    return () => { alive = false }
  }, [pinNeeded, id])
  useEffect(() => {
    if (!riding) { setRider(null); return }
    let alive = true
    const tick = () => document.hidden || fetchRiderPosition(o.partnerId).then((p) => { if (alive) setRider(p) })
    tick()
    const t = setInterval(tick, 5000)
    return () => { alive = false; clearInterval(t) }
  }, [riding, o?.partnerId])
  const [trip, setTrip] = useState(null) // road distance / minutes from the map
  // Order updates on the lock screen ("accepted", "on the way", "delivered").
  const [push, setPush] = usePushAutoRenew(true)
  if (!o) return null
  const shop = db.shops.find((s) => s.id === o.shopId)
  const riderUser = o.partnerId ? db.users.find((u) => u.id === o.partnerId) : null
  // The shop delivers this order itself (ticked on the order, or "today I deliver myself").
  const shopDelivers = !riderUser && (o.selfDelivery || shop?.selfDeliveryUntil > now)
  // One time for the whole page: banner, map and clock always agree.
  const roadMins = rider && trip && (!toShop || o.status === 'packed') ? trip.mins : null
  const eta = orderEta(o, shop, now, rider, roadMins)
  return (
    <>
      <button className="back" onClick={back}>← Back</button>
      {ACTIVE.includes(o.status) && push !== 'on' && <PushAsk who="customer" push={push} setPush={setPush} />}
      {ACTIVE.concat('delivered').includes(o.status) && (
        <div className="track-hero">
          <LiveMap shop={shop} home={{ lat: o.lat, lng: o.lng }} status={o.status}
            progress={(now - o.createdAt) / (eta.due - o.createdAt)} rider={rider} onTrip={setTrip} />
          <div className={'track-banner' + (o.status === 'delivered' ? ' done' : '')}>
            {o.status === 'delivered' ? <b>🎉 Delivered</b> : (() => {
              const m = eta.mins
              const msg = trip?.near ? `🛵 ${riderUser?.name || 'Rider'} is almost at your door — keep the PIN ready`
                : trip?.atShop ? `🏪 ${riderUser?.name || 'Rider'} reached the shop — picking up your order`
                  : toShop && riderUser ? `🛵 ${riderUser.name} is going to the shop to pick up`
                    : shopDelivers && ['picked_up', 'out_for_delivery'].includes(o.status) ? `🏪 ${shop?.name || 'The shop'} is on the way with your order`
                      : shopDelivers ? `${STEP_TEXT[o.status]} · 🏪 ${shop?.name || 'The shop'} will deliver it themselves`
                        : ['accepted', 'packed'].includes(o.status) && !o.partnerId ? `${STEP_TEXT[o.status]} · finding a delivery partner` : STEP_TEXT[o.status]
              return <><small>{msg}</small><b>{m > 0 ? `Arriving in ${m} min${m > 1 ? 's' : ''}` : 'Arriving any moment'}</b>{rider && trip && <small>{trip.km < 1 ? Math.round(trip.km * 1000) + ' m' : trip.km.toFixed(1) + ' km'} away</small>}</>
            })()}
            {rider && o.status !== 'delivered' && <span className="live-dot">LIVE</span>}
          </div>
        </div>
      )}
      <div className="card">
        <div className="row"><h2>Order #{o.code}</h2><StatusBadge s={o.status} /></div>
        <p className="muted">{shop?.icon} {shop?.name} · 📞 {shop?.phone}</p>
        {o.status === 'delivered' && <div className="success">🎉 Delivered! Thank you for shopping with Mee Bazar.</div>}
        <OnlinePaymentStatus o={o} />
        {pin && ACTIVE.includes(o.status) && (
          <div className="delivery-pin">
            <span>🔐 Delivery PIN</span>
            <b>{pin.split('').map((d, i) => <i key={i}>{d}</i>)}</b>
            <small>Tell this PIN to the rider only when you get your order. The rider can't finish the delivery without it.{/Receiver:/.test(o.note || '') ? ' Share it with the person receiving the order.' : ''}</small>
          </div>
        )}
        {shopDelivers && ACTIVE.includes(o.status) && o.status !== 'placed' && (
          <div className="rider-chip"><span className="rider-av">🏪</span><span><b>{shop?.name}</b><small style={{ display: 'block', width: 'auto' }}>The shop is delivering your order themselves</small></span>
            {shop?.phone && <a className="btn sm primary" href={`tel:${shop.phone}`}>📞 Call shop</a>}
          </div>
        )}
        {riderUser && ACTIVE.includes(o.status) && (
          <div className="rider-chip"><span className="rider-av">{(riderUser.name || 'R')[0].toUpperCase()}</span><span><b>{riderUser.name}</b><small style={{ display: 'block', width: 'auto' }}>Your delivery partner · 🛵</small></span>
            {riderUser.phone && <a className="btn sm primary" href={`tel:${riderUser.phone}`}>📞 Call</a>}
            {riding && <small>{rider ? `📍 Live location on map${toShop ? ' · going to the shop' : ''}` : 'Live location will appear shortly'}</small>}
          </div>
        )}
        <PayPending o={o} shop={shop} companyUpi={db.settings.companyUpiId} />
        <OrderTimer o={o} shop={shop} rider={rider} roadMins={roadMins} />
        <Tracker o={o} />
        <small className="muted">Live updates: when the shop owner changes status, it shows here.</small>
        {o.status === 'placed' && (
          <a className="btn block" style={{ marginTop: 10, background: '#25D366', color: '#fff' }}
            href={orderWhatsAppLink(o, shop)} target="_blank" rel="noopener noreferrer">
            📲 Notify shop on WhatsApp
          </a>
        )}
      </div>
      <div className="card">
        {o.items.map((i) => <div key={i.productId} className="cart-row"><span>{i.emoji} {i.name} {i.unit && <b className="it-unit">{i.unit}</b>}{i.rx && <span className="rx-tag">℞</span>} × {i.qty}</span><b>{money(i.price * i.qty)}</b></div>)}
        {o.rejectReason && <p className="warn">❌ {o.rejectReason}</p>}
        {o.prescriptionPath && <p className="muted">℞ Prescription sent to the shop</p>}
        <div className="bill">
          <div><span>Delivery</span><span>{o.deliveryFee ? money(o.deliveryFee) : 'FREE'}</span></div>
          {o.discount > 0 && <div><span>Discount</span><span>− {money(o.discount)}</span></div>}
          <div className="total"><span>Total ({o.payment})</span><span>{money(o.total)}</span></div>
        </div>
        <p className="muted">📍 {o.address}</p>
        {o.note && <p className="muted">📝 {o.note}</p>}
      </div>
      <OrderHelp o={o} shop={shop} rider={riderUser} />
      {o.status === 'delivered' && <ReviewBox order={o} shop={shop} />}
      {o.status === 'placed' && (
        <button className="btn danger block" onClick={() => confirm('Cancel this order?') && setOrderStatus(o.id, 'cancelled')}>Cancel Order</button>
      )}
    </>
  )
}

const STARS = [1, 2, 3, 4, 5]
// Pay on delivery: once the order is on the way (or delivered and still unpaid), the customer
// sees 2 payments — items to the shop, delivery to Mee Bazar — with UPI buttons.
function PayPending({ o, shop, companyUpi }) {
  const [busy, setBusy] = useState('')
  if (o.payment !== 'COD' || !['picked_up', 'out_for_delivery', 'delivered'].includes(o.status)) return null
  const feeOpen = o.deliveryFee > 0 && o.feeStatus === 'due' && !!companyUpi
  const itemsAmount = o.deliveryFee > 0 && !['none', 'to_shop'].includes(o.feeStatus) ? o.total - o.deliveryFee : o.total
  const itemsOpen = !o.itemsPay && isUpiId(shop?.upiId)
  if (!itemsOpen && !feeOpen) return null
  const shopLink = itemsOpen ? upiPayLink({ upiId: shop.upiId, payeeName: shop.name, amount: itemsAmount, orderId: o.code, qr: shop.upiQr }) : null
  const feeLink = feeOpen ? upiPayLink({ upiId: companyUpi, payeeName: 'Mee Bazar', amount: o.deliveryFee, orderId: o.code }) : null
  async function paid(kind) {
    setBusy(kind)
    const r = kind === 'items' ? await customerPaidItems(o.id) : await customerPaidFee(o.id)
    setBusy('')
    if (r.error) alert(r.error)
  }
  return (
    <div className="pay-pending">
      <b>💳 {o.status === 'delivered' ? 'Payment pending' : 'Pay now by UPI (or at the door)'}</b>
      {itemsOpen && (
        <div className="pay-row">
          <span>1️⃣ {shop.name}<b>{money(itemsAmount)}</b></span>
          <span className="pay-btns">
            <a className="btn primary sm" href={shopLink}>Pay</a>
            <button className="btn ghost sm" disabled={busy === 'items'} onClick={() => paid('items')}>✅ Paid</button>
          </span>
        </div>
      )}
      {feeOpen && (
        <div className="pay-row">
          <span>2️⃣ Mee Bazar delivery<b>{money(o.deliveryFee)}</b></span>
          <span className="pay-btns">
            <a className="btn primary sm" href={feeLink}>Pay</a>
            <button className="btn ghost sm" disabled={busy === 'fee'} onClick={() => paid('fee')}>✅ Paid</button>
          </span>
        </div>
      )}
      <small className="muted">"Pay" opens GPay / PhonePe / Paytm. After paying, tap ✅ Paid.</small>
      {itemsOpen && <span><small className="muted">"Pay" open kakapothe, shop UPI ID copy chesi pay cheyandi: </small><CopyUpi upiId={shop.upiId} /></span>}
    </div>
  )
}

function Stars({ value, onPick, size = 26 }) {
  return (
    <span className="stars" style={{ fontSize: size }}>
      {STARS.map((n) => (
        <button key={n} type="button" disabled={!onPick} onClick={() => onPick?.(n)} aria-label={`${n} star`}
          className={n <= value ? 'on' : ''}>★</button>
      ))}
    </span>
  )
}

function OnlinePaymentStatus({ o }) {
  const [busy, setBusy] = useState(false)
  if (o.payment !== 'RAZORPAY') return null
  const closed = ['cancelled', 'rejected'].includes(o.status)
  if (o.paymentStatus === 'paid') {
    return <div className="success">✅ Paid online{closed ? ' — refund will reach your account in 5–7 working days.' : ''}</div>
  }
  if (closed) return null
  async function pay() {
    setBusy(true)
    const r = await payOnline(o.id)
    setBusy(false)
    if (r.error) alert(r.error)
  }
  return (
    <div className="warn">
      ⏳ Payment pending — the shop starts packing after you pay.
      <button className="btn primary block" style={{ marginTop: 8 }} disabled={busy} onClick={pay}>{busy ? 'Opening…' : `Pay now · ${money(o.total)}`}</button>
    </div>
  )
}

function ReviewBox({ order, shop }) {
  const [existing, setExisting] = useState(undefined) // undefined = loading
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { fetchOrderReview(order.id).then(setExisting) }, [order.id])
  if (existing === undefined) return null
  if (existing) {
    return (
      <div className="card">
        <b>Your rating for {shop?.name}</b>
        <div><Stars value={existing.rating} size={20} /></div>
        {existing.comment && <p className="muted">“{existing.comment}”</p>}
      </div>
    )
  }
  async function send() {
    if (!rating) return alert('Please tap the stars to rate')
    setBusy(true)
    const r = await submitReview({ orderId: order.id, shopId: order.shopId, rating, comment })
    setBusy(false)
    if (r.error) return alert(r.error)
    setExisting({ rating, comment })
  }
  return (
    <div className="card">
      <b>How was your order from {shop?.name}?</b>
      <div style={{ margin: '6px 0' }}><Stars value={rating} onPick={setRating} /></div>
      <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Tell others about the shop (optional)" maxLength={300} />
      <button className="btn primary block" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Submit rating'}</button>
    </div>
  )
}

function ShopReviews({ shopId, count }) {
  const [list, setList] = useState(null)
  useEffect(() => { fetchShopReviews(shopId).then(setList) }, [shopId, count])
  if (!list || list.length === 0) return null
  return (
    <>
      <h3 className="section-title">Customer reviews</h3>
      {list.map((r) => (
        <div key={r.id} className="card review">
          <div className="row"><Stars value={r.rating} size={16} /><small className="muted">{timeAgo(Date.parse(r.created_at))}</small></div>
          {r.comment && <p>{r.comment}</p>}
        </div>
      ))}
    </>
  )
}

export function FxSettings() {
  const [p, setP] = useState(fxPrefs())
  const flip = (k) => { setFxPref(k, !p[k]); setP(fxPrefs()) }
  return (
    <div className="card fx-settings">
      <label className="switch-toggle"><input type="checkbox" checked={p.sound} onChange={() => flip('sound')} /><span className="slider" /> 🔊 Tap sounds</label>
      <label className="switch-toggle"><input type="checkbox" checked={p.motion} onChange={() => flip('motion')} /><span className="slider" /> ✨ Animations</label>
    </div>
  )
}

function ChangePassword() {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState('')
  async function save(e) {
    e.preventDefault()
    if (pw !== pw2) return setMsg('Passwords do not match')
    const r = await changeMyPassword(pw)
    if (r.error) return setMsg(r.error)
    setMsg('Password changed ✓'); setPw(''); setPw2('')
    setTimeout(() => { setOpen(false); setMsg('') }, 1500)
  }
  if (!open) return <button className="btn ghost block" style={{ marginTop: 14 }} onClick={() => setOpen(true)}>🔑 Change password</button>
  return (
    <form className="card" style={{ marginTop: 14 }} onSubmit={save}>
      <b>Change password</b>
      <label>New password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></label>
      <label>Repeat new password<input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>
      {msg && <small className={msg.includes('✓') ? 'muted' : 'error-text'}>{msg}</small>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={() => { setOpen(false); setMsg('') }}>Cancel</button>
        <button className="btn primary">Save</button>
      </div>
    </form>
  )
}
export { ChangePassword }

function Profile({ user, t, goTab, nearby }) {
  const [f, setF] = useState({ name: user.name })
  const [saved, setSaved] = useState(false)
  return (
    <>
      <h2 className="page-title">My Profile</h2>
      <QuickActions t={t} goTab={goTab} nearby={nearby} />
      <ShareApp row />
      <div className="card">
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>Mobile<input value={user.phone} disabled /></label>
        <button className="btn primary" onClick={() => { updateUser(user.id, f); setSaved(true); setTimeout(() => setSaved(false), 1500) }}>
          {saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>
      <div className="card">
        <h3 className="addr-h">📍 My addresses</h3>
        <p className="muted">Save up to {MAX_ADDRESSES}. The default one is selected when you open the app.</p>
        <AddressList user={user} manage />
      </div>
      <MyHelpRequests />
      <FxSettings />
      <ChangePassword />
      <button className="btn block logout-btn" onClick={() => { if (confirm('Log out of Mee Bazar on this phone?')) logout() }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M10 12h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>Logout
      </button>
      <DeleteMyAccount phone={user.phone} />
      <LegalLinks />
    </>
  )
}

// Play Store requires an in-app way to ask for account deletion.
export function DeleteMyAccount({ phone }) {
  const [open, setOpen] = useState(false)
  const l = deletionRequestLinks(phone)
  return (
    <div className="card" style={{ marginTop: 14 }}>
      {!open ? (
        <button className="btn ghost block" onClick={() => setOpen(true)}>Delete my account</button>
      ) : (
        <>
          <b>Delete your account?</b>
          <p className="muted" style={{ margin: '6px 0 10px' }}>
            Send us the request below. We delete your login, name, phone and address within 7 days.
            Order records needed for tax are kept as the law requires. <a href="/delete-account">Details</a>
          </p>
          <div className="actions">
            <a className="btn" href={l.whatsapp} target="_blank" rel="noreferrer">WhatsApp request</a>
            <a className="btn" href={l.mail}>Email request</a>
            <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  )
}


// Of the speech engine's guesses, use the first one that finds products.
function bestSpoken(alts, index) {
  const cleaned = alts.map(cleanSpoken).filter(Boolean)
  return cleaned.find((t) => parseQuery(t).length && searchProducts(index, t, { limit: 1 }).length) || cleaned[0] || ''
}

function VoiceSheet({ onClose, onResult, pick }) {
  const [lang, setLang] = useState(savedVoiceLang())
  const [state, setState] = useState('listening') // listening | error | nothing
  const [heard, setHeard] = useState('')
  const [err, setErr] = useState('')
  const [run, setRun] = useState(0)
  useEffect(() => {
    let alive = true
    setState('listening'); setHeard(''); setErr('')
    listen(lang, (t) => alive && setHeard(t))
      .then((alts) => {
        if (!alive) return
        const text = pick(alts)
        if (text) onResult(text)
        else setState('nothing')
      })
      .catch((e) => { if (alive) { setErr(e.message || 'Voice search failed'); setState('error') } })
    return () => { alive = false; listen.stop?.() }
  }, [lang, run]) // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (code) => { saveVoiceLang(code); setLang(code) }
  const hint = { 'te-IN': 'ఉదా: "బియ్యం", "పాలు", "జ్వరం మందు"', 'hi-IN': 'जैसे: "चावल", "दूध", "टमाटर"', 'en-IN': 'e.g. "rice", "milk", "paracetamol"' }[lang] || ''
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet voice-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="chips scroll" style={{ justifyContent: 'center' }}>
          {VOICE_LANGS.map((l) => <button key={l.code} className={l.code === lang ? 'active' : ''} onClick={() => choose(l.code)}>{l.label}</button>)}
        </div>
        <button className={'voice-mic' + (state === 'listening' ? ' on' : '')} onClick={() => setRun(run + 1)} aria-label="Speak again">🎤</button>
        {state === 'listening' && <p className="voice-text">{heard || 'Listening… మాట్లాడండి'}</p>}
        {state === 'nothing' && <p className="voice-text">Didn't catch that. Tap the mic and try again.</p>}
        {state === 'error' && <p className="voice-text error">{err}</p>}
        <small className="muted" style={{ display: 'block', textAlign: 'center' }}>{hint}</small>
        <button className="btn ghost block" style={{ marginTop: 12 }} onClick={onClose}>Cancel</button>
      </div>
    </div>
  )
}

const HOME_TEXT = {
  en: {
    deliver: 'Deliver to', setLoc: 'Set your location', greet: 'Namaste',
    search: 'Search rice, బియ్యం, चावल, medicines, shop name…', cats: 'Shop by Category', shops: 'Shops on your street', open: 'Open',
    orders: 'My orders', help: 'Help', live: 'Your order', mins: 'min',
    buyAgain: 'Buy again', nearby: 'Nearby shops', payments: 'Payments',
    nearbyTitle: `Shops within ${NEARBY_KM} km`, nearYou: 'near you', shopsFor: 'Shops for', showAll: 'Show all', items: 'Items near you',
    noItems: 'No items found for', tryAgain: 'Try another word: English, Telugu and Hindi all work.', noShops: 'No shops found 😕', noNearby: `No shops within ${NEARBY_KM} km yet 😕`,
    buyAgainEmpty: 'Items from your delivered orders will show here.', buyAgainHint: 'From your past orders, with today\'s price.', startShopping: 'Start shopping',
    totalSpent: 'Total spent', thisMonth: 'This month', ordersCount: 'Orders', promoSaved: 'Saved with promos', payHistory: 'Payment history',
    fAll: 'All', fOnline: 'Online / UPI', fCash: 'Cash', noPayments: 'No payments yet', itemsWord: 'items',
    pPaid: 'Paid', pCashPaid: 'Paid in cash', pCashOnDelivery: 'Pay on delivery', pPending: 'Not paid yet', pUpiCheck: 'Shop is checking your UPI payment', pFailed: 'Payment failed',
    pRefunded: 'Refunded', pRefundDue: 'Refund pending', pCancelled: 'Cancelled',
    nav: { home: 'Home', cart: 'Cart', orders: 'Orders', account: 'Account', profile: 'Profile' },
  },
  te: {
    deliver: 'డెలివరీ', setLoc: 'మీ లొకేషన్ పెట్టండి', greet: 'నమస్తే',
    search: 'బియ్యం, పాలు, మందులు, షాపు పేరు వెతకండి…', cats: 'విభాగాలు', shops: 'మీ దగ్గర షాపులు', open: 'తెరిచి ఉంది',
    orders: 'నా ఆర్డర్లు', help: 'సహాయం', live: 'మీ ఆర్డర్', mins: 'నిమి',
    buyAgain: 'మళ్ళీ కొనండి', nearby: 'దగ్గర షాపులు', payments: 'పేమెంట్లు',
    nearbyTitle: `${NEARBY_KM} కి.మీ లోపు షాపులు`, nearYou: 'మీ దగ్గర', shopsFor: 'షాపులు', showAll: 'అన్నీ చూపించు', items: 'మీ దగ్గర దొరికేవి',
    noItems: 'దొరకలేదు:', tryAgain: 'వేరే పదం ప్రయత్నించండి: తెలుగు, English, हिन्दी ఏదైనా పనిచేస్తుంది.', noShops: 'షాపులు దొరకలేదు 😕', noNearby: `${NEARBY_KM} కి.మీ లోపు ఇంకా షాపులు లేవు 😕`,
    buyAgainEmpty: 'మీకు డెలివరీ అయిన ఆర్డర్ల ఐటమ్స్ ఇక్కడ కనిపిస్తాయి.', buyAgainHint: 'మీ పాత ఆర్డర్ల నుంచి, ఈరోజు ధరతో.', startShopping: 'షాపింగ్ మొదలుపెట్టండి',
    totalSpent: 'మొత్తం ఖర్చు', thisMonth: 'ఈ నెల', ordersCount: 'ఆర్డర్లు', promoSaved: 'ఆఫర్లతో ఆదా', payHistory: 'పేమెంట్ హిస్టరీ',
    fAll: 'అన్నీ', fOnline: 'ఆన్‌లైన్ / UPI', fCash: 'క్యాష్', noPayments: 'ఇంకా పేమెంట్లు లేవు', itemsWord: 'ఐటమ్స్',
    pPaid: 'కట్టారు', pCashPaid: 'క్యాష్‌లో కట్టారు', pCashOnDelivery: 'డెలివరీకి క్యాష్', pPending: 'ఇంకా కట్టలేదు', pUpiCheck: 'మీ UPI పేమెంట్‌ని షాప్ చెక్ చేస్తోంది', pFailed: 'పేమెంట్ ఫెయిల్',
    pRefunded: 'రీఫండ్ అయింది', pRefundDue: 'రీఫండ్ రావాలి', pCancelled: 'క్యాన్సిల్',
    nav: { home: 'హోమ్', cart: 'కార్ట్', orders: 'ఆర్డర్లు', account: 'అకౌంట్', profile: 'ప్రొఫైల్' },
  },
  hi: {
    deliver: 'डिलीवरी', setLoc: 'अपना लोकेशन चुनें', greet: 'नमस्ते',
    search: 'चावल, दूध, दवा, दुकान का नाम खोजें…', cats: 'कैटेगरी', shops: 'आपके पास की दुकानें', open: 'खुला है',
    orders: 'मेरे ऑर्डर', help: 'मदद', live: 'आपका ऑर्डर', mins: 'मिनट',
    buyAgain: 'फिर से खरीदें', nearby: 'पास की दुकानें', payments: 'पेमेंट',
    nearbyTitle: `${NEARBY_KM} किमी के अंदर दुकानें`, nearYou: 'आपके पास', shopsFor: 'दुकानें:', showAll: 'सब दिखाएँ', items: 'आपके पास मिलने वाले सामान',
    noItems: 'नहीं मिला:', tryAgain: 'दूसरा शब्द आज़माएँ: हिन्दी, English, తెలుగు सब चलता है।', noShops: 'कोई दुकान नहीं मिली 😕', noNearby: `${NEARBY_KM} किमी के अंदर अभी कोई दुकान नहीं 😕`,
    buyAgainEmpty: 'आपके डिलीवर हुए ऑर्डर का सामान यहाँ दिखेगा।', buyAgainHint: 'आपके पुराने ऑर्डर से, आज के दाम पर।', startShopping: 'खरीदारी शुरू करें',
    totalSpent: 'कुल खर्च', thisMonth: 'इस महीने', ordersCount: 'ऑर्डर', promoSaved: 'ऑफ़र से बचत', payHistory: 'पेमेंट हिस्ट्री',
    fAll: 'सभी', fOnline: 'ऑनलाइन / UPI', fCash: 'कैश', noPayments: 'अभी कोई पेमेंट नहीं', itemsWord: 'सामान',
    pPaid: 'भुगतान हो गया', pCashPaid: 'कैश दिया', pCashOnDelivery: 'डिलीवरी पर कैश', pPending: 'अभी भुगतान नहीं', pUpiCheck: 'दुकान आपका UPI पेमेंट चेक कर रही है', pFailed: 'पेमेंट फेल',
    pRefunded: 'रिफ़ंड हो गया', pRefundDue: 'रिफ़ंड बाकी', pCancelled: 'कैंसल',
    nav: { home: 'होम', cart: 'कार्ट', orders: 'ऑर्डर', account: 'अकाउंट', profile: 'प्रोफ़ाइल' },
  },
}

// Money saved vs MRP for what is in the cart (MRP read from the live catalogue).
function cartSavings(cart, products) {
  if (!cart) return 0
  const byId = new Map(products.map((p) => [p.id, p]))
  return cart.items.reduce((s, x) => { const p = byId.get(x.productId); return s + (p && p.mrp > x.price ? (p.mrp - x.price) * x.qty : 0) }, 0)
}

const STATUS_PCT = { placed: 12, accepted: 32, packed: 52, picked_up: 72, out_for_delivery: 88 }

// Home: the customer's running order, from the real order data (status +
// the same ETA the tracking page shows). Tap to open live tracking.
// After pickup it shows the real road: Rider ●──🛵──→ ● Home, with the
// rider's live distance and minutes (GPS from the rider app every ~15 s).
function LiveOrderCard({ db, user, t, openTrack }) {
  const now = useNow(30000)
  const o = db.orders.find((x) => x.customerId === user.id && ACTIVE.includes(x.status))
  const onRoad = !!o?.partnerId && ['picked_up', 'out_for_delivery'].includes(o?.status)
  const [rider, setRider] = useState(null)
  useEffect(() => {
    if (!onRoad) { setRider(null); return }
    let alive = true
    const tick = () => document.hidden || fetchRiderPosition(o.partnerId).then((p) => { if (alive) setRider(p) })
    tick()
    const iv = setInterval(tick, 5000)
    return () => { alive = false; clearInterval(iv) }
  }, [onRoad, o?.partnerId])
  if (!o) return null
  const shop = db.shops.find((s) => s.id === o.shopId)
  const d = onRoad && rider && o.lat != null ? distanceKm(rider.lat, rider.lng, o.lat, o.lng) : null
  if (d != null) {
    const trip = shop?.lat != null ? distanceKm(shop.lat, shop.lng, o.lat, o.lng) : null
    const done = trip ? Math.min(96, Math.max(4, (1 - d / trip) * 100)) : 50
    const { mins } = orderEta(o, shop, now, rider)
    return (
      <button className="gm-live top" onClick={() => openTrack(o.id)}>
        <div className="row">
          <span className="gm-live-title"><i className="pulse-dot" />{t.live} · #{o.code}</span>
          <b className="gm-live-eta">{mins > 1 ? `${mins} ${t.mins}` : 'Arriving'}</b>
        </div>
        <div className="gm-road">
          <span className="end"><b>🛵</b>Rider</span>
          <span className="line"><i style={{ width: done + '%' }} /><span style={{ left: `calc(${done}% - 10px)` }}>🛵</span></span>
          <span className="end"><b>🏠</b>You</span>
        </div>
        <small><span className="gm-road-km">{d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`} away</span> · {STEP_TEXT[o.status]}</small>
      </button>
    )
  }
  const left = orderEta(o, shop, now).mins
  const pct = STATUS_PCT[o.status] || 10
  return (
    <button className="gm-live top" onClick={() => openTrack(o.id)}>
      <div className="row">
        <span className="gm-live-title"><i className="pulse-dot" />{t.live} · #{o.code}</span>
        <b className="gm-live-eta">{left > 0 ? `${left} ${t.mins}` : 'Arriving'}</b>
      </div>
      <div className="gm-track"><i style={{ width: pct + '%' }} /><span style={{ left: `calc(${pct}% - 14px)` }}>🛵</span></div>
      <small>{STEP_TEXT[o.status]} · {shop?.name}</small>
    </button>
  )
}

function QuickActions({ t, goTab, nearby }) {
  const [chat, setChat] = useState(false)
  return (
    <div className="gm-quick">
      <button onClick={() => goTab('buyagain')}><span>🔁</span>{t.buyAgain}</button>
      <button onClick={nearby}><span>📍</span>{t.nearby}</button>
      <button onClick={() => goTab('orders')}><span>📦</span>{t.orders}</button>
      <button onClick={() => goTab('account')}><span>💳</span>{t.payments}</button>
      <button onClick={() => setChat(true)}><span>💬</span>{t.help}</button>
      {chat && <HelpChat onClose={() => setChat(false)} />}
    </div>
  )
}


// Category name in the customer's language (Hindi names live in the app, not the database).
const CAT_HI = {
  grocery: 'किराना', supermarket: 'सुपरमार्केट', clothing: 'कपड़े', footwear: 'जूते-चप्पल', electronics: 'इलेक्ट्रॉनिक्स', mobile: 'मोबाइल',
  restaurant: 'रेस्टोरेंट', bakery: 'बेकरी', sweets: 'मिठाई', dairy: 'दूध-डेयरी', fruits: 'फल और सब्ज़ी', meat: 'चिकन, मटन और मछली', furniture: 'फर्नीचर',
  hardware: 'हार्डवेयर', paints: 'पेंट्स', electrical: 'इलेक्ट्रिकल', plumbing: 'प्लंबिंग', building: 'स्टील, लोहा और सीमेंट',
  medical: 'मेडिकल', diagnostics: 'डायग्नोस्टिक्स', clinic: 'क्लिनिक', stationery: 'स्टेशनरी', books: 'किताबें', laundry: 'लॉन्ड्री', salon: 'सैलून',
  pets: 'पालतू सामान', sports: 'खेल और फिटनेस', toys: 'खिलौने और गेम्स', home_kitchen: 'घर और रसोई', opticals: 'चश्मे और ऑप्टिकल्स',
}
export function catLabel(c, lang) {
  if (!c) return ''
  if (lang === 'te') return c.te || c.name
  if (lang === 'hi') return CAT_HI[c.id] || c.name
  return c.name
}

// Buy again: everything the customer got delivered before, newest first,
// with today's price and stock from the shop. One tap adds it to the cart.
function BuyAgain({ db, user, cart, t, openShop, goTab }) {
  const { here } = useFar()
  const pastShops = [...new Set(db.orders.filter((x) => x.customerId === user.id && x.status === 'delivered').map((o) => o.shopId))].slice(0, 30)
  const pastKey = pastShops.join(',')
  useEffect(() => { ensureShopProducts(pastKey ? pastKey.split(',') : []) }, [pastKey])
  const shopOf = new Map(db.shops.map((s) => [s.id, s]))
  const byId = new Map(db.products.filter(sellable).map((p) => [p.id, p]))
  const seen = new Set()
  const items = []
  for (const o of db.orders.filter((x) => x.customerId === user.id && x.status === 'delivered')) {
    for (const it of o.items) {
      const p = byId.get(it.productId)
      if (!p || seen.has(p.id)) continue
      seen.add(p.id)
      items.push({ p, s: shopOf.get(p.shopId), last: o.createdAt })
    }
  }
  return (
    <>
      <h2 className="page-title">🔁 {t.buyAgain}</h2>
      {items.length === 0
        ? <div className="empty big">🛍️<p>{t.buyAgainEmpty}</p><button className="btn primary" onClick={() => goTab('home')}>{t.startShopping}</button></div>
        : (
          <>
            <small className="muted">{t.buyAgainHint}</small>
            <div className="products">
              {items.map(({ p, s }) => <SearchHit key={p.id} p={p} s={s} km={shopKm(here, s)} cart={cart} openShop={openShop} />)}
            </div>
          </>
        )}
    </>
  )
}

// Account: what the customer has spent and every payment, like a bank statement.
const PAY_LABEL = { RAZORPAY: 'Online', UPI: 'UPI', COD: 'Cash' }
function payState(o, t) {
  if (o.status === 'cancelled' || o.status === 'rejected') return o.paymentStatus === 'refunded' ? ['refunded', t.pRefunded] : o.paymentStatus === 'paid' ? ['warn', t.pRefundDue] : ['muted', t.pCancelled]
  if (o.paymentStatus === 'paid') return ['paid', t.pPaid]
  if (o.payment === 'COD') return o.status === 'delivered' ? ['paid', t.pCashPaid] : ['muted', t.pCashOnDelivery]
  if (o.paymentStatus === 'failed') return ['warn', t.pFailed]
  if (o.payment === 'UPI') return ['muted', t.pUpiCheck || t.pPending]
  return ['muted', t.pPending]
}
function Account({ db, user, t, open, goTab }) {
  const [filter, setFilter] = useState('all')
  const mine = db.orders.filter((o) => o.customerId === user.id)
  const spentOrders = mine.filter((o) => o.status === 'delivered' || o.paymentStatus === 'paid')
  const spent = spentOrders.reduce((s, o) => s + o.total, 0)
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0)
  const thisMonth = spentOrders.filter((o) => o.createdAt >= monthStart.getTime()).reduce((s, o) => s + o.total, 0)
  const saved = spentOrders.reduce((s, o) => s + (o.discount || 0), 0)
  const list = mine.filter((o) => filter === 'all' || (filter === 'online' ? o.payment !== 'COD' : o.payment === 'COD'))
  return (
    <>
      <h2 className="page-title">💳 {t.nav.account}</h2>
      <div className="card acct-head">
        <div><small className="muted">{t.totalSpent}</small><b className="acct-big">{money(spent)}</b></div>
        <div className="acct-mini">
          <span><small className="muted">{t.thisMonth}</small><b>{money(thisMonth)}</b></span>
          <span><small className="muted">{t.ordersCount}</small><b>{spentOrders.length}</b></span>
          {saved > 0 && <span><small className="muted">{t.promoSaved}</small><b>{money(saved)}</b></span>}
        </div>
      </div>
      <div className="row acct-links">
        <button className="btn ghost sm" onClick={() => goTab('buyagain')}>🔁 {t.buyAgain}</button>
        <button className="btn ghost sm" onClick={() => goTab('profile')}>👤 {t.nav.profile}</button>
      </div>
      <h3 className="section-title">{t.payHistory}</h3>
      <div className="chips">
        {[['all', t.fAll], ['online', t.fOnline], ['cash', t.fCash]].map(([k, label]) => (
          <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>
      {list.length === 0 && <div className="empty">{t.noPayments}</div>}
      <div className="card tx-list">
        {list.map((o) => {
          const shop = db.shops.find((s) => s.id === o.shopId)
          const [tone, label] = payState(o, t)
          return (
            <button key={o.id} className="tx-row" onClick={() => open(o.id)}>
              <span className="tx-icon">{shop?.icon || '🛍️'}</span>
              <span className="tx-main">
                <b>{shop?.name || 'Shop'}</b>
                <small className="muted">#{o.code} · {new Date(o.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {o.items.reduce((n, i) => n + i.qty, 0)} {t.itemsWord}</small>
              </span>
              <span className="tx-amt">
                <b className={tone === 'muted' || tone === 'refunded' ? 'tx-struck' : ''}>{money(o.total)}</b>
                <small className={'tx-' + tone}>{PAY_LABEL[o.payment] || o.payment} · {label}</small>
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}

// Order help: during delivery the customer can call the rider and the shop;
// everything else (and every problem after delivery) goes through the help
// chat, so Mee Bazar gets a written ticket instead of phone calls.
function OrderHelp({ o, shop, rider }) {
  const [chat, setChat] = useState(false)
  const active = ACTIVE.includes(o.status)
  const mail = `mailto:${BUSINESS.email}?subject=${encodeURIComponent(`Order #${o.code} – help`)}&body=${encodeURIComponent(`Order #${o.code}\nShop: ${shop?.name || ''}\n\nProblem:\n`)}`
  return (
    <div className="card order-help">
      <b>{o.status === 'delivered' ? 'Any problem with this order?' : 'Need help?'}</b>
      <small className="muted">{active ? 'Call the rider or shop for delivery questions. For other problems, chat with us.' : 'Missing item, wrong item, refund or anything else — chat with us. We reply here in the app.'}</small>
      <div className="help-grid">
        {active && rider?.phone && <a className="btn" href={`tel:${rider.phone}`}>🛵 Call rider<small>{rider.name}</small></a>}
        {active && shop?.phone && <a className="btn" href={`tel:${shop.phone}`}>🏪 Call shop<small>{shop.name}</small></a>}
        <button className="btn primary-soft" onClick={() => setChat(true)}>💬 Chat with us<small>Quick help</small></button>
        <a className="btn" href={mail}>✉️ Email<small>{BUSINESS.email}</small></a>
      </div>
      {chat && <HelpChat order={o} shop={shop} onClose={() => setChat(false)} />}
    </div>
  )
}

// ---------- Help chat (guided "robo" chat → support ticket) ----------
const ORDER_TOPICS = [
  ['missing', '📦 Item missing', 'ఐటమ్ రాలేదు'], ['wrong', '🔄 Wrong / damaged item', 'తప్పు / పాడైన ఐటమ్'],
  ['payment', '💳 Payment / refund', 'పేమెంట్ / రీఫండ్'], ['late', '⏰ Late delivery', 'ఆలస్యం'],
  ['rider', '🛵 Delivery partner', 'డెలివరీ పార్ట్నర్'], ['other', '✍️ Something else', 'ఇంకేదైనా'],
]
const GENERAL_TOPICS = [
  ['account', '🔐 Login / account', 'లాగిన్ / అకౌంట్'], ['payment', '💳 Payment / refund', 'పేమెంట్ / రీఫండ్'],
  ['shop', '🏪 Shop / product', 'షాపు / ప్రొడక్ట్'], ['app', '📱 App problem', 'యాప్ సమస్య'], ['other', '✍️ Something else', 'ఇంకేదైనా'],
]

export function HelpChat({ order = null, shop = null, onClose }) {
  const { db, session } = useStore()
  const me = db.users.find((u) => u.id === session.userId)
  const topics = order ? ORDER_TOPICS : GENERAL_TOPICS
  const [topic, setTopic] = useState(null)
  const [picked, setPicked] = useState([])
  const [text, setText] = useState('')
  const [step, setStep] = useState('topic') // topic | items | details | done
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ticket, setTicket] = useState(null)
  const [old, setOld] = useState([])
  useEffect(() => { fetchMyTickets().then((all) => setOld(order ? all.filter((x) => x.order_id === order.id) : all.slice(0, 3))) }, [order])

  function chooseTopic(tp) {
    setTopic(tp)
    setStep(order && ['missing', 'wrong'].includes(tp[0]) ? 'items' : 'details')
  }
  async function send() {
    if (busy) return
    if (topic[0] === 'other' && !text.trim()) return setErr('Please tell us what happened')
    setBusy(true); setErr('')
    const lines = []
    if (order) lines.push(`Order #${order.code} · ${shop?.name || ''} · ${STATUS_LABEL[order.status] || order.status}`)
    if (picked.length) lines.push('Items: ' + picked.join(', '))
    if (text.trim()) lines.push(text.trim())
    const r = await createTicket({ orderId: order?.id, subject: topic[1].replace(/^\S+\s/, ''), body: lines.join('\n') || topic[1] })
    setBusy(false)
    if (r.error) return setErr(r.error)
    setTicket(ticketCode(r.id)); setStep('done')
  }
  const mail = `mailto:${BUSINESS.email}?subject=${encodeURIComponent(order ? `Order #${order.code} – help` : 'Mee Bazar help')}`
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet help-chat" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Help chat">
        <button className="sheet-close" onClick={onClose} aria-label="Close">✕</button>
        <h3>💬 Mee Bazar Help</h3>
        <div className="chat">
          {old.map((tk) => (
            <div key={tk.id} className="chat-old">
              <div className="bubble me">{tk.subject} <small>#{ticketCode(tk.id)} · {timeAgo(Date.parse(tk.created_at))}</small></div>
              {tk.admin_reply
                ? <div className="bubble bot">{tk.admin_reply} <small>{tk.status === 'resolved' ? '✅ Resolved' : 'Mee Bazar team'}</small></div>
                : <div className="bubble bot muted-b">We have your request and will reply here soon.</div>}
            </div>
          ))}
          <div className="bubble bot">Hi {me?.name?.split(' ')[0] || ''} 👋 {order ? `What went wrong with order #${order.code}?` : 'How can we help you?'}<small>ఏం సమస్య? కింద ఎంచుకోండి</small></div>
          {step === 'topic' && (
            <div className="chat-options">
              {topics.map((tp) => <button key={tp[0]} onClick={() => chooseTopic(tp)}>{tp[1]}<small>{tp[2]}</small></button>)}
            </div>
          )}
          {topic && <div className="bubble me">{topic[1]}</div>}
          {step === 'items' && (
            <>
              <div className="bubble bot">Which items? Tick all that apply.</div>
              <div className="chat-items">
                {order.items.map((it) => (
                  <label key={it.productId} className="check-row">
                    <input type="checkbox" checked={picked.includes(it.name)} onChange={(e) => setPicked(e.target.checked ? [...picked, it.name] : picked.filter((x) => x !== it.name))} />
                    {it.name} × {it.qty}
                  </label>
                ))}
              </div>
              <button className="btn primary block" disabled={!picked.length} onClick={() => setStep('details')}>Next</button>
            </>
          )}
          {step === 'details' && (
            <>
              {picked.length > 0 && <div className="bubble me">{picked.join(', ')}</div>}
              <div className="bubble bot">Anything else we should know? {topic[0] === 'other' ? '' : '(optional)'}</div>
              <textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type here… Telugu or English" />
              {err && <div className="error">{err}</div>}
              <button className="btn primary block" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send to Mee Bazar'}</button>
            </>
          )}
          {step === 'done' && (
            <div className="bubble bot">✅ Done! Your request <b>#{ticket}</b> is with our team. We will reply here — open Help again (or Profile → Help requests) to see the reply.<small>మీ సమస్య మా టీమ్‌కి చేరింది</small></div>
          )}
        </div>
        <a className="help-mail" href={mail}>Prefer email? ✉️ {BUSINESS.email}</a>
      </div>
    </div>
  )
}

function MyHelpRequests() {
  const [list, setList] = useState(null)
  const [chat, setChat] = useState(false)
  useEffect(() => { fetchMyTickets().then(setList) }, [chat])
  return (
    <div className="card">
      <div className="row"><h3>💬 Help requests</h3><button className="btn sm" onClick={() => setChat(true)}>New</button></div>
      {list && !list.length && <small className="muted">No requests yet. Tap New if you need help.</small>}
      {(list || []).map((tk) => (
        <div key={tk.id} className="ticket-row">
          <div className="row"><b>{tk.subject}</b><small className={'tk-' + tk.status}>{tk.status.replace('_', ' ')}</small></div>
          <small className="muted">#{ticketCode(tk.id)} · {timeAgo(Date.parse(tk.created_at))}</small>
          {tk.admin_reply && <p className="tk-reply">💬 {tk.admin_reply}</p>}
        </div>
      ))}
      {chat && <HelpChat onClose={() => setChat(false)} />}
    </div>
  )
}
