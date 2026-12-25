// Money across every business for a period (Jordan, Dec 25). Pure. Counted on
// the day the guest booked and paid, in Dakar days (UTC), whatever the method:
// card, Apple Pay, Wave, Orange Money. Refunded money is shown apart, never
// inside the totals, so Palmera's part + the businesses' part = what is kept.
import { toDate } from './money'
import { paymentMethodLabel } from './payments'
import type { Booking } from './schema'

const DAY = 86400_000
const utcDay = (t: number) => Math.floor(t / DAY) * DAY
export const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10)
export const PERIODS = [['7', '7 days'], ['10', '10 days'], ['14', '2 weeks'], ['30', '30 days'], ['60', '60 days'], ['90', '90 days'], ['all', 'All time']] as const

/** From the page's address to [start, end): a number of days up to today, a
 *  month "2026-12", "all", or "custom" with two dates (either may be empty). */
export function periodRange(p: string, from: string, to: string, first: number, now = Date.now()): { start: number; end: number } {
  const tomorrow = utcDay(now) + DAY
  const day = (s: string) => { const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T00:00:00Z`) : NaN; return Number.isNaN(t) ? null : t }
  if (p === 'all') return { start: Math.min(utcDay(first), tomorrow - DAY), end: tomorrow }
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) {
    const [y, m] = p.split('-').map(Number)
    const start = Date.UTC(y, m - 1, 1)
    return { start, end: Math.max(start + DAY, Math.min(Date.UTC(y, m, 1), tomorrow)) }
  }
  if (p === 'custom') {
    const a = day(from) ?? Math.min(utcDay(first), tomorrow - DAY), b = day(to) ?? tomorrow - DAY
    return { start: Math.min(a, b), end: Math.max(a, b) + DAY }
  }
  const n = PERIODS.some(([k]) => k === p) ? Number(p) : 30
  return { start: tomorrow - n * DAY, end: tomorrow }
}

/** 'kept', 'refunded' (sent, on its way, or still to send), or null: no money came in. */
export function moneyState(b: Pick<Booking, 'status' | 'payment'>): 'kept' | 'refunded' | null {
  const p = b.payment
  if (!p || (p.status !== 'completed' && p.status !== 'refunded')) return null
  if (p.status === 'refunded' || ['refunded', 'processing', 'manual_review'].includes(String(p.refundState ?? ''))) return 'refunded'
  // Cancelled too late for a refund ('none'): the money stays. Otherwise it goes back.
  if (b.status === 'declined' || (b.status === 'cancelled' && p.refundState !== 'none')) return 'refunded'
  return 'kept'
}

export interface MoneyRow { id: string; n: number; paid: number; palmera: number; business: number; refunded: number }
const empty = (id: string): MoneyRow => ({ id, n: 0, paid: 0, palmera: 0, business: 0, refunded: 0 })
function add(r: MoneyRow, b: Booking, kept: boolean) {
  if (!kept) { r.refunded += b.bookingTotal || 0; return }
  r.n++; r.paid += b.bookingTotal || 0; r.palmera += b.commissionAmount || 0; r.business += b.payoutAmount || 0
}

export function moneyOverview(bookings: Booking[], { start, end }: { start: number; end: number }) {
  const total = empty('total'), days = Math.round((end - start) / DAY)
  const step = Math.max(1, Math.ceil(days / 7)) * DAY
  const bars: { start: number; paid: number }[] = []
  for (let t = end - Math.ceil((end - start) / step) * step; t < end; t += step) bars.push({ start: Math.max(t, start), paid: 0 })
  const clients = new Map<string, MoneyRow>(), methods = new Map<string, number>()
  let before = 0
  for (const b of bookings) {
    const state = moneyState(b), t = toDate(b.createdAt)?.getTime()
    if (!state || t == null || !(b.bookingTotal > 0)) continue
    if (state === 'kept' && t >= start - (end - start) && t < start) before += b.bookingTotal
    if (t < start || t >= end) continue
    const row = clients.get(b.companyId) ?? empty(b.companyId)
    clients.set(b.companyId, row)
    add(row, b, state === 'kept'); add(total, b, state === 'kept')
    if (state !== 'kept') continue
    bars[bars.length - 1 - Math.floor((end - 1 - t) / step)].paid += b.bookingTotal
    const m = paymentMethodLabel(b.payment).replace('Mobile money · ', '')
    methods.set(m, (methods.get(m) ?? 0) + b.bookingTotal)
  }
  return { total, before, bars, days,
    clients: [...clients.values()].sort((a, b) => b.paid - a.paid || b.refunded - a.refunded),
    methods: [...methods.entries()].sort((a, b) => b[1] - a[1]) }
}
