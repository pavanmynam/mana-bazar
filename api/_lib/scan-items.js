// POST /api/agent?task=scan-items — shop owner shows their shelves on video, AI lists the products.
// Body: { frames: [base64 JPEG, ...] }   (the browser cuts the video into still photos,
//        so the upload stays small; Vercel allows at most ~4.5 MB per request)
// Returns: { items: [{ name, unit, mrp, emoji, type, description, offer, barcode, count, frame, box }] }
//
// Uses Google Gemini when GEMINI_API_KEY is set in Vercel (cheaper), otherwise
// Claude when ANTHROPIC_API_KEY is set. Keys live only in Vercel → Settings →
// Environment Variables, never in the app code.
import Anthropic from '@anthropic-ai/sdk'
import { currentUser, db, json } from './server.js'

const MAX_FRAMES = 14
const MAX_FRAME_BYTES = 450_000 // base64 characters per photo

const PROMPT = `These photos show an Indian shop's items or shelves — frames from one video, or separate photos (kirana, supermarket, medical, bakery, etc.). Photo numbers start at 0, in the order given.
List every DIFFERENT product you can clearly identify. The same product seen in several frames must appear only once.
For each product give:
- "name": brand + product name in English as printed on the pack, e.g. "Aashirvaad Whole Wheat Atta", "Parle-G Biscuits", "Dolo 650 Tablets"
- "unit": pack size if visible, e.g. "5 kg", "500 ml", "250 g", "15 tablets"; "" if not visible
- "mrp": the printed MRP in rupees as a number only if you can clearly read it, else null
- "emoji": one emoji that fits the product
- "type": a short shelf group, e.g. "Rice & Atta", "Biscuits", "Soaps", "Medicines", "Oil & Ghee"
- "description": one short helpful line for customers (what it is / key feature printed on the pack), max 15 words; "" if unsure
- "offer": an offer printed on the pack, e.g. "₹10 off", "Buy 2 get 1 free", "20% extra"; "" if none
- "barcode": the barcode number only if its digits are clearly readable, else ""
- "count": how many packs of this exact product you can see (best estimate, at least 1)
- "frame": the photo number where the product is seen most clearly
- "box": where it is in that photo as [ymin, xmin, ymax, xmax], each 0-1000
Different sizes of the same product are different products. Skip anything you cannot read with confidence. Do not guess brands.
Answer with JSON only, in this shape: {"items":[{"name":"","unit":"","mrp":null,"emoji":"","type":"","description":"","offer":"","barcode":"","count":1,"frame":0,"box":[0,0,1000,1000]}]}`

async function withGemini(frames) {
  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest'
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, ...frames.map((data) => ({ inline_data: { mime_type: 'image/jpeg', data } }))] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    }),
  })
  const out = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`gemini ${r.status}: ${out?.error?.message || 'error'}`)
  return (out?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('')
}

async function withClaude(frames) {
  const client = new Anthropic()
  const msg = await client.messages.create({
    model: process.env.SCAN_MODEL || 'claude-haiku-5-5',
    max_tokens: 12000,
    messages: [{
      role: 'user',
      content: [
        ...frames.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
        { type: 'text', text: PROMPT },
      ],
    }],
  })
  return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
}

function parseItems(text, frameCount = 0) {
  const m = /\{[\s\S]*\}/.exec(text || '')
  if (!m) return []
  let raw
  try { raw = JSON.parse(m[0]) } catch { return [] }
  const seen = new Set()
  const items = []
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    const name = String(it?.name || '').trim().slice(0, 120)
    if (!name) continue
    const unit = String(it?.unit || '').trim().slice(0, 30)
    const key = `${name} ${unit}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (seen.has(key)) continue
    seen.add(key)
    const mrp = Number(it?.mrp)
    const box = Array.isArray(it?.box) && it.box.length === 4 && it.box.every((v) => Number.isFinite(Number(v)))
      ? it.box.map((v) => Math.max(0, Math.min(1000, Math.round(Number(v))))) : null
    const frame = Number.isInteger(Number(it?.frame)) ? Number(it.frame) : null
    const count = Math.round(Number(it?.count))
    const barcode = String(it?.barcode || '').replace(/\D/g, '')
    items.push({
      name, unit,
      mrp: Number.isFinite(mrp) && mrp > 0 && mrp < 100000 ? Math.round(mrp * 100) / 100 : null,
      emoji: String(it?.emoji || '📦').slice(0, 4),
      type: String(it?.type || '').trim().slice(0, 40),
      description: String(it?.description || '').trim().slice(0, 200),
      offer: String(it?.offer || '').trim().slice(0, 40),
      barcode: barcode.length >= 8 && barcode.length <= 14 ? barcode : '',
      count: Number.isFinite(count) && count > 0 ? Math.min(count, 999) : null,
      frame: frame != null && frame >= 0 && frame < frameCount ? frame : null,
      box: box && box[2] > box[0] && box[3] > box[1] ? box : null,
    })
  }
  return items.slice(0, 300)
}

// Runs inside /api/agent (the Vercel free plan allows only 12 functions).
export async function scanItems(request) {
  const hasGemini = !!process.env.GEMINI_API_KEY, hasClaude = !!process.env.ANTHROPIC_API_KEY
  if (!hasGemini && !hasClaude) return json({ error: 'AI scan is not set up yet (add GEMINI_API_KEY in Vercel).' }, 503)

  const user = await currentUser(request)
  if (!user) return json({ error: 'Please log in again' }, 401)
  const [p] = await db(`profiles?id=eq.${user.id}&select=role,active`)
  if (!p || p.active === false || !['owner', 'admin', 'sales'].includes(p.role)) return json({ error: 'Only shop owners can use this' }, 403)

  const body = await request.json().catch(() => ({}))
  const frames = (Array.isArray(body.frames) ? body.frames : [])
    .map((f) => String(f || '').replace(/^data:image\/\w+;base64,/, ''))
    .filter((f) => f.length > 100 && f.length <= MAX_FRAME_BYTES && /^[A-Za-z0-9+/=]+$/.test(f))
    .slice(0, MAX_FRAMES)
  if (!frames.length) return json({ error: 'No photos received. Please try again.' }, 400)

  try {
    const text = hasGemini ? await withGemini(frames) : await withClaude(frames)
    return json({ items: parseItems(text, frames.length) })
  } catch (e) {
    console.error('[scan-items]', e)
    return json({ error: 'AI could not read the photos right now. Please try again in a minute.' }, 502)
  }
}
