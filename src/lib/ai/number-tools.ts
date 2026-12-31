// A business's WhatsApp numbers for Palmera's own AI connection (item 106).
// Server only, imported by ./admin-tools.ts; not in BUSINESS_TOOLS.
import { ALERT_KEYS, type BusinessNumber } from '@/lib/business-numbers'
import { sendableWhatsApp } from '@/lib/contact'
import { getBusinessNumbers, NumbersError, setBusinessNumbers } from '@/lib/staff-contacts'
import { payoutMessageReady } from '@/lib/whatsapp'
import { logAudit } from './keys'
import { ToolError, type ToolDef } from './tools'

const idOf = (v: unknown) => {
  const s = String(v ?? '').trim()
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(s)) throw new ToolError('companyId is required (list_companies shows the ids)')
  return s
}
const asTool = async <T>(run: () => Promise<T>): Promise<T> => {
  try { return await run() } catch (e) { if (e instanceof NumbersError) throw new ToolError(e.message); throw e }
}
const show = (r: BusinessNumber) => ({ phone: r.phone, label: r.label, ...(r.name ? { name: r.name } : {}), ...r.alerts, messageButton: r.message, confirmAndDeclineButtons: r.main })

export const numberTools: ToolDef[] = [
  {
    name: 'get_business_numbers', title: 'WhatsApp numbers of a business', scope: 'read',
    description: 'Every WhatsApp number of one business: its label, what it receives (bookings, cancellations, payouts), which one the app\'s Message button writes to, and which one gets the alerts with the Confirm and Decline buttons.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: { companyId: { type: 'string', description: 'From list_companies.' } } },
    annotations: { readOnlyHint: true },
    run: async (a) => {
      const [numbers, ready] = await Promise.all([asTool(() => getBusinessNumbers(idOf(a.companyId))), payoutMessageReady()])
      return { numbers: numbers.map(show), ...(ready ? {} : { payouts: 'WhatsApp has not approved the payout message yet, so payouts are not sent on WhatsApp for now. The switch is kept.' }) }
    },
  },
  {
    name: 'set_business_numbers', title: 'Add, change or remove WhatsApp numbers', scope: 'publish',
    description: 'Add or change WhatsApp numbers of a business, by phone. Send only the numbers and fields that change; the others stay. A new number gets bookings and cancellations unless you say otherwise. messageButton: true makes it the one the app\'s Message button writes to, and copies it onto every listing; the booking alerts stay where they were. remove takes numbers off, except the Message button\'s and the one with the Confirm and Decline buttons. First call without confirm: nothing is saved and you get the result back.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['companyId'], properties: {
      companyId: { type: 'string' },
      numbers: { type: 'array', maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['phone'], properties: {
        phone: { type: 'string', maxLength: 40, description: 'With the country code, like +221771234567.' }, label: { type: 'string', maxLength: 40, description: 'Owner, Reservations, Manager…' }, name: { type: 'string', maxLength: 60 },
        bookings: { type: 'boolean' }, cancellations: { type: 'boolean' }, payouts: { type: 'boolean' }, messageButton: { type: 'boolean', description: 'true on one number at most.' } } } },
      remove: { type: 'array', maxItems: 10, items: { type: 'string' }, description: 'Phones to take off.' },
      confirm: { type: 'boolean', description: 'Leave out on the first call. Send true only after the user has seen the result and said yes in the chat.' },
    } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (a, key) => {
      const companyId = idOf(a.companyId)
      const now = await asTool(() => getBusinessNumbers(companyId))
      const next = now.map((r) => ({ ...r, alerts: { ...r.alerts } }))
      const phoneOf = (v: unknown) => { const p = sendableWhatsApp(v); if (!p) throw new ToolError(`"${String(v ?? '').slice(0, 40)}" is not a WhatsApp number. Use the country code, like +221771234567.`); return p }
      const given = (Array.isArray(a.numbers) ? a.numbers : []) as Record<string, unknown>[]
      if (given.filter((g) => g.messageButton === true).length > 1) throw new ToolError('only one number can be the Message button\'s')
      for (const g of given) {
        const phone = phoneOf(g.phone)
        let r = next.find((x) => x.phone === phone)
        if (!r) { r = { phone, label: '', name: '', alerts: { bookings: true, cancellations: true, payouts: false }, main: false, message: false }; next.push(r) }
        if (typeof g.label === 'string') r.label = g.label.trim().slice(0, 40)
        if (typeof g.name === 'string') r.name = g.name.trim().slice(0, 60)
        for (const k of ALERT_KEYS) if (typeof g[k] === 'boolean') r.alerts[k] = g[k] as boolean
        if (g.messageButton === true) next.forEach((x) => { x.message = x.phone === phone })
        if (g.messageButton === false && r.message) throw new ToolError('to move the Message button, send messageButton: true on the number that takes it')
      }
      for (const v of Array.isArray(a.remove) ? a.remove : []) {
        const phone = phoneOf(v), i = next.findIndex((x) => x.phone === phone)
        if (i < 0) throw new ToolError('a number to remove is not on this business (get_business_numbers shows them)')
        if (next[i].message || next[i].main) throw new ToolError('that number is the Message button\'s or the one with the Confirm and Decline buttons, so it cannot be removed. Switch its alerts off, or give the Message button to another number first.')
        next.splice(i, 1)
      }
      if (!given.length && !(Array.isArray(a.remove) && a.remove.length)) throw new ToolError('nothing to change: send numbers and/or remove')
      if (a.confirm !== true) return { saved: false, now: now.map(show), after: next.map(show), next: 'Nothing was changed. Show the user exactly this and ask them to approve. When they say yes, call again with the same values and confirm: true.' }
      const saved = await asTool(() => setBusinessNumbers(companyId, next, next.find((r) => r.message)?.phone ?? null, `ai-connector:${key.name}`))
      // The numbers themselves are never written to the log.
      await logAudit(key, 'set_business_numbers', { companyId, changed: given.length, removed: Array.isArray(a.remove) ? a.remove.length : 0 }, { ok: true, summary: `WhatsApp numbers updated (${saved.length})`, targetId: companyId })
      return { saved: true, numbers: saved.map(show) }
    },
  },
]
