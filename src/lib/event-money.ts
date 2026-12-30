// Money by event and by payment method (Jordan, Dec 24 to 28 list: 100, 104).
// Pure: the partner's Earnings page, the admin's Money page and the export
// all read these numbers, so they cannot disagree. A booking counts exactly
// when moneySplit() counts it (confirmed or completed, with a date), so the
// events add up to the Earnings total.
import { isDelivered, isUpcoming, toDate } from './money'
import type { Booking, OptionGroup, PaymentReceipt } from './schema'

export const METHODS = ['apple_pay', 'google_pay', 'wave', 'orange', 'free', 'card', 'stripe', 'paydunya', 'none'] as const
export type Method = typeof METHODS[number]
export const METHOD_LABEL: Record<Method, { en: string; fr: string }> = {
  apple_pay: { en: 'Apple Pay', fr: 'Apple Pay' }, google_pay: { en: 'Google Pay', fr: 'Google Pay' },
  wave: { en: 'Wave', fr: 'Wave' }, orange: { en: 'Orange Money', fr: 'Orange Money' }, free: { en: 'Free Money', fr: 'Free Money' },
  card: { en: 'Card', fr: 'Carte' },
  // Stripe took it, but the payment server did not record how.
  stripe: { en: 'Card or Apple Pay', fr: 'Carte ou Apple Pay' },
  paydunya: { en: 'PayDunya', fr: 'PayDunya' },
  none: { en: 'No payment recorded', fr: 'Sans paiement enregistré' },
}
export function methodOf(r: PaymentReceipt | null | undefined): Method {
  if (!r) return 'none'
  const m = String((r as { method?: string }).method || '')
  if (r.provider === 'pawapay') return r.mmProvider === 'WAVE_SEN' || m === 'wave' ? 'wave' : r.mmProvider === 'ORANGE_SEN' || m === 'orange' ? 'orange' : 'free'
  if (r.provider === 'paydunya') return 'paydunya'
  return m === 'apple_pay' ? 'apple_pay' : m === 'google_pay' ? 'google_pay' : m === 'card' ? 'card' : 'stripe'
}

export interface MethodPart { method: Method; amount: number }
/** How one booking was paid. The parts always add up to bookingTotal: what
 *  no receipt explains is 'none', never spread over the others. */
export function paidParts(b: Booking): MethodPart[] {
  const total = b.bookingTotal || 0
  const xof = (r: PaymentReceipt) => { const n = Number((r as { amountXof?: number }).amountXof); return n > 0 ? n : null }
  const shares = Object.entries(b.copayPayments ?? {}).filter(([, r]) => r?.status === 'completed')
  const receipts = shares.map(([, r]) => r)
  // The booker's own share is on `payment`, unless it is among the shares.
  if (b.payment?.status === 'completed' && !shares.some(([uid]) => uid === b.customerId)) receipts.unshift(b.payment)
  if (!receipts.length) return [{ method: 'none', amount: total }]
  const payers = Math.max(b.payersCount ?? 1, receipts.length)
  const parts: MethodPart[] = []
  let left = total
  receipts.forEach((r, i) => {
    const last = i === receipts.length - 1 && receipts.length === payers
    const amount = last ? left : Math.min(left, xof(r) ?? Math.round(total / payers))
    left -= amount
    parts.push({ method: methodOf(r), amount })
  })
  if (left > 0) parts.push({ method: 'none', amount: left })
  return parts
}

export interface MethodTotal { method: Method; amount: number; count: number }
export function byMethod(bookings: Booking[]): MethodTotal[] {
  const m = new Map<Method, MethodTotal>()
  for (const b of bookings) for (const p of paidParts(b)) {
    const t = m.get(p.method) ?? { method: p.method, amount: 0, count: 0 }
    t.amount += p.amount; t.count += 1; m.set(p.method, t)
  }
  return [...m.values()].sort((a, b) => Number(a.method === 'none') - Number(b.method === 'none') || b.amount - a.amount)
}

export interface EventMoney {
  id: string; title: string; when: Date | null; bookings: Booking[]
  tickets: number; tables: number
  gross: number; commission: number; net: number; paidOut: number; pending: number; methods: MethodTotal[]
}
/** Is this booking's money counted? Same test as moneySplit(). */
export const counts = (b: Booking) => isDelivered(b) || isUpcoming(b)

/** Bookings whose date falls between two "YYYY-MM-DD" days, both included. */
export function between(bookings: Booking[], from: string, to: string): Booking[] {
  const a = from ? new Date(`${from}T00:00`) : null, z = to ? new Date(`${to}T23:59:59.999`) : null
  if (!a && !z) return bookings
  return bookings.filter((b) => { const d = toDate(b.scheduledFor); return !!d && (!a || d >= a) && (!z || d <= z) })
}

export function byEvent(bookings: Booking[], groups: ReadonlyMap<string, OptionGroup[]> = new Map(), paidIds: ReadonlySet<string> = new Set()): EventMoney[] {
  const m = new Map<string, EventMoney>()
  for (const b of bookings) {
    if (!counts(b)) continue
    const key = b.experienceId || b.title
    const e = m.get(key) ?? { id: key, title: b.title || '—', when: null, bookings: [], tickets: 0, tables: 0, gross: 0, commission: 0, net: 0, paidOut: 0, pending: 0, methods: [] }
    const kinds = new Map((groups.get(b.experienceId) ?? []).map((g) => [g.id, g.kind]))
    for (const s of b.selections ?? []) {
      const kind = kinds.get(s.groupId)
      if (kind === 'tickets') e.tickets += s.quantity || 1
      if (kind === 'tables') e.tables += s.quantity || 1
    }
    const net = b.payoutAmount || 0, d = toDate(b.scheduledFor)
    e.gross += b.bookingTotal || 0; e.commission += b.commissionAmount || 0; e.net += net
    if (b.id && paidIds.has(b.id)) e.paidOut += net; else e.pending += net
    if (d && (!e.when || d > e.when)) e.when = d
    e.bookings.push(b); m.set(key, e)
  }
  const out = [...m.values()]
  for (const e of out) { e.methods = byMethod(e.bookings); e.bookings.sort((a, b) => (toDate(b.scheduledFor)?.getTime() ?? 0) - (toDate(a.scheduledFor)?.getTime() ?? 0)) }
  return out.sort((a, b) => (b.when?.getTime() ?? 0) - (a.when?.getTime() ?? 0))
}

/** One CSV cell. A leading = + - @ in text would run as a formula in Excel. */
export const csvCell = (v: unknown) => {
  if (typeof v === 'number') return String(v)
  const s = String(v ?? '')
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
}
