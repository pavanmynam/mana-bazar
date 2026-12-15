// The 30 km rule for customers. Shops within NEAR_KM of the delivery location
// are "near"; anything farther is shown only when the customer looks for it
// (shop name / area search, "search farther", a shared link or QR), and needs
// a clear "yes, book from far" before it goes in the cart and before ordering.
// Straight-line distance from the delivery location (GPS or the area they set).
import { createContext, useContext, useRef, useState } from 'react'
import { addToCart, distanceKm } from './store'

export const NEAR_KM = 30
export const kmText = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : km < 100 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`)
export const shopKm = (here, s) => (here && s ? distanceKm(here.lat, here.lng, s.lat, s.lng) : null)
export const isFar = (km) => km != null && km > NEAR_KM

export const FAR_TEXT = {
  en: {
    none: `No shops within ${NEAR_KM} km yet 😕`,
    title: 'Far from you', hint: `These are more than ${NEAR_KM} km away. Check the distance before you order.`,
    more: `🔭 Search beyond ${NEAR_KM} km`, less: `Show only within ${NEAR_KM} km`, loading: 'Searching far shops…', noFar: 'Nothing found farther away either.',
    tag: 'Far', notNear: 'This shop is not near you',
    away: (km, place) => `It is about ${km} from your delivery location${place ? ` (${place})` : ''}.`,
    ask: 'Delivery may take much longer, or may not be possible. Do you still want to book from here?',
    yesAdd: 'Yes, book from this far shop', yesOrder: 'Yes, place this order', no: 'No, show shops near me',
    change: '📍 Change my location',
    unknown: 'We do not know how far this shop is', unknownText: 'Set your delivery location so we can check that this shop is near you.', orderAnyway: 'Order without checking', cancel: 'Not now',
  },
  te: {
    none: `${NEAR_KM} కి.మీ లోపు ఇంకా షాపులు లేవు 😕`,
    title: 'మీకు దూరంగా ఉన్నవి', hint: `ఇవి ${NEAR_KM} కి.మీ కంటే దూరంలో ఉన్నాయి. ఆర్డర్ చేసే ముందు దూరం చూసుకోండి.`,
    more: `🔭 ${NEAR_KM} కి.మీ దాటి వెతకండి`, less: `${NEAR_KM} కి.మీ లోపు మాత్రమే చూపించు`, loading: 'దూరపు షాపుల్లో వెతుకుతున్నాం…', noFar: 'దూరంలో కూడా ఏమీ దొరకలేదు.',
    tag: 'దూరం', notNear: 'ఈ షాపు మీ దగ్గరలో లేదు',
    away: (km, place) => `మీ డెలివరీ లొకేషన్${place ? ` (${place})` : ''} నుండి సుమారు ${km} దూరంలో ఉంది.`,
    ask: 'డెలివరీకి చాలా ఎక్కువ టైమ్ పట్టవచ్చు, లేదా కుదరకపోవచ్చు. అయినా ఇక్కడి నుండే బుక్ చేయాలా?',
    yesAdd: 'అవును, దూరమైనా బుక్ చేస్తాను', yesOrder: 'అవును, ఆర్డర్ చేయండి', no: 'వద్దు, దగ్గర షాపులు చూపించు',
    change: '📍 నా లొకేషన్ మార్చు',
    unknown: 'ఈ షాపు ఎంత దూరమో తెలియదు', unknownText: 'ఈ షాపు మీ దగ్గరలో ఉందో లేదో చూడటానికి మీ డెలివరీ లొకేషన్ పెట్టండి.', orderAnyway: 'చూడకుండానే ఆర్డర్ చేయి', cancel: 'ఇప్పుడు వద్దు',
  },
  hi: {
    none: `${NEAR_KM} किमी के अंदर अभी कोई दुकान नहीं 😕`,
    title: 'आपसे दूर', hint: `ये ${NEAR_KM} किमी से ज़्यादा दूर हैं। ऑर्डर से पहले दूरी देख लें।`,
    more: `🔭 ${NEAR_KM} किमी से आगे खोजें`, less: `सिर्फ़ ${NEAR_KM} किमी के अंदर दिखाएँ`, loading: 'दूर की दुकानों में खोज रहे हैं…', noFar: 'दूर भी कुछ नहीं मिला।',
    tag: 'दूर', notNear: 'यह दुकान आपके पास नहीं है',
    away: (km, place) => `यह आपके डिलीवरी लोकेशन${place ? ` (${place})` : ''} से लगभग ${km} दूर है।`,
    ask: 'डिलीवरी में बहुत ज़्यादा समय लग सकता है, या शायद न हो पाए। फिर भी यहीं से बुक करें?',
    yesAdd: 'हाँ, दूर से ही बुक करें', yesOrder: 'हाँ, ऑर्डर करें', no: 'नहीं, पास की दुकानें दिखाएँ',
    change: '📍 मेरा लोकेशन बदलें',
    unknown: 'यह दुकान कितनी दूर है, पता नहीं', unknownText: 'दुकान पास है या नहीं, यह देखने के लिए अपना डिलीवरी लोकेशन चुनें।', orderAnyway: 'बिना देखे ऑर्डर करें', cancel: 'अभी नहीं',
  },
}

const Far = createContext(null)
export const useFar = () => useContext(Far)

// Wraps the customer screens. `add` is addToCart with the far-shop question in front.
export function FarProvider({ here, shops, lang, onNear, openLocation, children }) {
  const t = FAR_TEXT[lang] || FAR_TEXT.en
  const [ask, setAsk] = useState(null) // { shop, km, ordering, yes }
  const agreed = useRef(new Set()) // shop + delivery place the customer said yes to

  function add(p, delta) {
    const shop = shops.find((s) => s.id === p.shopId)
    const km = shopKm(here, shop)
    const key = `${p.shopId}|${here?.lat}|${here?.lng}`
    if (delta <= 0 || !isFar(km) || agreed.current.has(key)) return addToCart(p, delta)
    setAsk({ shop, km, yes: () => { agreed.current.add(key); addToCart(p, delta) } })
  }
  // Last check before the order is placed: always asked for a far shop.
  function beforeOrder(shop, yes) {
    const km = shopKm(here, shop)
    if (km != null && !isFar(km)) return yes()
    setAsk({ shop, km, ordering: true, yes })
  }
  const close = () => setAsk(null)
  const unknown = ask && ask.km == null

  return (
    <Far.Provider value={{ here, t, add, beforeOrder, openLocation }}>
      {children}
      {ask && (
        <div className="sheet-backdrop" onClick={close}>
          <div className="sheet far-sheet" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-label={unknown ? t.unknown : t.notNear}>
            <div className="far-icon">📍</div>
            <h3>{unknown ? t.unknown : t.notNear}</h3>
            {!unknown && <div className="far-km">{kmText(ask.km)}</div>}
            <p><b>{ask.shop.name}</b><br /><small className="muted">{ask.shop.address}</small></p>
            <p>{unknown ? t.unknownText : <>{t.away(kmText(ask.km), here.label)}<br />{t.ask}</>}</p>
            {unknown
              ? <button className="btn primary block" onClick={() => { close(); openLocation() }}>{t.change}</button>
              : <button className="btn primary block" onClick={() => { close(); onNear() }}>{t.no}</button>}
            <button className="btn ghost block" onClick={() => { const { yes } = ask; close(); yes() }}>{unknown ? t.orderAnyway : ask.ordering ? t.yesOrder : t.yesAdd}</button>
            <button className="link far-change" onClick={() => { close(); if (!unknown) openLocation() }}>{unknown ? t.cancel : t.change}</button>
          </div>
        </div>
      )}
    </Far.Provider>
  )
}

// "Not near you" strip on the shop page and in the cart.
export function FarNotice({ shop }) {
  const { here, t, openLocation } = useFar()
  const km = shopKm(here, shop)
  if (!isFar(km)) return null
  return (
    <div className="warn far-notice">
      <span>⚠️ <b>{t.notNear}.</b> {t.away(kmText(km), here.label)}</span>
      <button className="btn sm" onClick={openLocation}>{t.change}</button>
    </div>
  )
}
