// UPI IDs and the shop's own payment QR (the sticker at its counter).
export const isUpiId = (s) => /^[\w.-]{2,}@[a-zA-Z][a-zA-Z0-9]+$/.test(String(s || '').trim())

// Bharat QR text ("000201…"): tag, length, value… The UPI ID is inside tags 26–51.
function tlv(s) {
  const out = []
  for (let i = 0; i + 4 <= s.length;) {
    const n = Number(s.slice(i + 2, i + 4))
    if (!Number.isInteger(n) || i + 4 + n > s.length) return null
    out.push([s.slice(i, i + 2), s.slice(i + 4, i + 4 + n)])
    i += 4 + n
  }
  return out
}

// Text of a scanned QR -> { upiId, name, mc, tr, raw }; null when it is not a UPI payment QR.
export function parseUpiQr(text) {
  const raw = String(text || '').trim()
  if (!raw || raw.length > 1000) return null
  const m = raw.match(/^upi:\/\/pay\/?\?(.+)$/i)
  if (m) {
    const q = new URLSearchParams(m[1])
    const get = (k) => (q.get(k) || q.get(k.toUpperCase()) || '').trim()
    return isUpiId(get('pa')) ? { upiId: get('pa'), name: get('pn'), mc: get('mc'), tr: get('tr'), am: get('am'), raw } : null
  }
  if (raw.startsWith('000201')) {
    const tags = tlv(raw)
    for (const [t, v] of tags || []) {
      if (Number(t) < 26 || Number(t) > 51) continue
      const id = (tlv(v) || []).map((x) => x[1]).find(isUpiId)
      if (id) return { upiId: id, name: (tags.find((x) => x[0] === '59') || [])[1] || '', mc: (tags.find((x) => x[0] === '52') || [])[1] || '', tr: '', am: (tags.find((x) => x[0] === '54') || [])[1] || '', raw }
    }
  }
  return null
}

// The shop's saved QR, only while it still belongs to the shop's current UPI ID.
export function shopQr(upiId, upiQr) {
  const q = upiQr ? parseUpiQr(upiQr) : null
  return q && q.upiId.toLowerCase() === String(upiId || '').trim().toLowerCase() ? q : null
}

// Pay link with the amount filled in. Spaces go as %20: some UPI apps show "+" as it is.
// qr = the shop's own QR: its registered name and merchant code go along.
export function upiPayLink({ upiId, payeeName, amount, orderId, qr }) {
  if (!upiId) return null
  const own = shopQr(upiId, qr)
  const p = [['pa', String(upiId).trim()], ['pn', own?.name || payeeName]]
  if (own?.mc && own.mc !== '0000') p.push(['mc', own.mc])
  if (own?.tr) p.push(['tr', own.tr])
  p.push(['am', String(amount)], ['cu', 'INR'], ['tn', `Mee Bazar order ${orderId}`])
  return 'upi://pay?' + p.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')
}

// Reads the QR in a photo (gallery picture of the shop's sticker, or a GPay / PhonePe screenshot).
export async function readQrPhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url })
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let detector = null
    try { if ('BarcodeDetector' in window) detector = new window.BarcodeDetector({ formats: ['qr_code'] }) } catch { /* not supported */ }
    const { default: jsQR } = await import('jsqr')
    let other = ''
    for (const side of [1000, 1600, 600, 2400]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
      canvas.width = Math.round(img.naturalWidth * k); canvas.height = Math.round(img.naturalHeight * k)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const found = []
      if (detector) { try { found.push(...(await detector.detect(canvas)).map((c) => c.rawValue)) } catch { /* use jsQR */ } }
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height)
      found.push(jsQR(d.data, d.width, d.height)?.data)
      const good = found.find((t) => parseUpiQr(t))
      if (good) return good
      other = other || found.find(Boolean) || ''
    }
    return other
  } catch { return '' } finally { URL.revokeObjectURL(url) }
}
