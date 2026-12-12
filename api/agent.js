// POST /api/agent — Mee Bazar admin AI agent (admin login required).
// Body: { messages, decision? }   decision: 'approve' | 'reject' for pending changes
// Returns: { messages, pending? }  pending = data-changing tool calls waiting for the admin's OK.
//
// The browser keeps the conversation and sends it back each turn. Read-only
// tools run straight away; tools that change data stop the loop until the
// admin presses Approve (or Cancel) in the Agent tab.
import Anthropic from '@anthropic-ai/sdk'
import { currentUser, db, json, preflight } from './_lib/server.js'
import { TOOL_BY_NAME, TOOL_DEFS } from './_lib/agent-tools.js'
import { scanItems } from './_lib/scan-items.js'
import { pushTask } from './_lib/push.js'
import { onboardShop, salesOwnerPassword } from './_lib/onboard.js'

const MODEL = process.env.AGENT_MODEL || 'claude-opus-5-5'
const MAX_STEPS = 8

const SYSTEM = `You are the operations assistant for Mee Bazar (www.meebazar.shop), a hyperlocal marketplace in Hyderabad with four apps on one site: customers (/), shop owners (/partner), delivery riders (/delivery) and admin (/admin).
You work for the platform admin. Use the tools to look things up before answering; never guess ids, prices or counts.
Reply in the admin's language (Telugu, Telugu written in English letters, or English), short and practical. Amounts are in ₹.
Tools that change data (approving shops or riders, prices, orders, settings, replies) only run after the admin presses Approve, so call them directly when the admin asks for a change, with exact ids you looked up first, and say in one line what will change. For bulk work, look up the list first, then make the calls.
Demo shops have is_sample=true; mention it when it matters.
When someone cannot log in or cannot see or use their app, use find_account first: each login has its own link (customer /, shop owner /partner, rider /delivery, admin /admin with a username) and a mobile number can have a separate account for each.
Online payments come to the Mee Bazar Razorpay account. If automatic payouts (Razorpay Route) are on and the shop/rider has a linked account, their share is sent after delivery; check list_payouts before saying anyone was paid. Cash (COD) orders are settled by hand.`

export function OPTIONS() { return preflight() }

async function requireAdmin(request) {
  const user = await currentUser(request)
  if (!user) return null
  const [p] = await db(`profiles?id=eq.${user.id}&select=role,active`)
  return p?.role === 'admin' && p.active !== false ? user : null
}

async function runTool(block, approved) {
  const tool = TOOL_BY_NAME[block.name]
  if (!tool) return { type: 'tool_result', tool_use_id: block.id, is_error: true, content: `Unknown tool ${block.name}` }
  if (tool.write && !approved) return { type: 'tool_result', tool_use_id: block.id, is_error: true, content: 'The admin cancelled this change. Do not retry it unless asked.' }
  try {
    const out = await tool.run(block.input || {})
    if (tool.write) console.log('[agent] write', block.name, JSON.stringify(block.input))
    return { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(out ?? { ok: true }).slice(0, 60000) }
  } catch (e) {
    return { type: 'tool_result', tool_use_id: block.id, is_error: true, content: String(e.message || e).slice(0, 2000) }
  }
}

const toolUses = (msg) => (Array.isArray(msg?.content) ? msg.content.filter((b) => b.type === 'tool_use') : [])

export async function POST(request) {
  // Shop owner AI shelf scan shares this function (Vercel free plan: max 12 functions).
  const task = new URL(request.url).searchParams.get('task')
  if (task === 'scan-items') return scanItems(request)
  if (task?.startsWith('push-')) return pushTask(task, request) // rider order alerts
  if (task === 'onboard-shop') return onboardShop(request) // salesman creates owner login + shop
  if (task === 'sales-owner-password') return salesOwnerPassword(request) // BDM resets the owner's password
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'Agent is not set up yet (ANTHROPIC_API_KEY missing in Vercel).' }, 503)
  if (!(await requireAdmin(request))) return json({ error: 'Admin login required' }, 401)

  const body = await request.json().catch(() => ({}))
  const messages = Array.isArray(body.messages) ? body.messages : []
  if (!messages.length) return json({ error: 'No message' }, 400)

  // Answer a pending approval: run every tool call of the last assistant turn.
  if (body.decision) {
    const pending = toolUses(messages[messages.length - 1])
    if (!pending.length) return json({ error: 'Nothing is waiting for approval' }, 400)
    const results = await Promise.all(pending.map((b) => runTool(b, body.decision === 'approve')))
    messages.push({ role: 'user', content: results })
  }

  const client = new Anthropic()
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        tools: TOOL_DEFS,
        messages,
        output_config: { effort: 'medium' },
        cache_control: { type: 'ephemeral' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
      messages.push({ role: 'assistant', content: res.content })
      if (res.stop_reason !== 'tool_use') return json({ messages, stop: res.stop_reason })

      const calls = toolUses(res)
      const writes = calls.filter((b) => TOOL_BY_NAME[b.name]?.write)
      if (writes.length) {
        return json({ messages, pending: writes.map((b) => ({ id: b.id, name: b.name, input: b.input })) })
      }
      messages.push({ role: 'user', content: await Promise.all(calls.map((b) => runTool(b, true))) })
    }
    return json({ messages, stop: 'max_steps' })
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy, try again in a minute.' }, 429)
    if (e instanceof Anthropic.APIError) return json({ error: `AI error ${e.status}: ${e.message}` }, 502)
    console.error(e)
    return json({ error: 'Agent failed, please try again' }, 500)
  }
}
