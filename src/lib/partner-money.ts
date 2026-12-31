// Whose money it is (Jordan, Dec 29: 110). Of what a guest pays, only the
// commission is Palmera's; the rest is owed to the business until a payout
// is really sent. Pure: the Money page, the connector and the accountant's
// file read these numbers. A booking counts exactly when moneyOverview()
// counts it, so the totals agree with the top of the Money page.
import { moneyState } from './money-overview'
import { METHOD_LABEL, csvCell, methodOf, paidParts, type Method } from './event-money'
import { payoutTimeline, toDate } from './money'
import { receiptAmountXof, refundSummary } from './refunds'
import { paymentRefs } from './payment-ref'
import type { Booking, LedgerEntry, Payout } from './schema'

/** held: not confirmed yet, or the guest can still cancel for free. due: to be paid out. sending: in a payout not yet confirmed. */
export type Stage = 'held' | 'due' | 'sending' | 'paid'
type Rail = 'card' | 'mobile' | 'other'
const RAIL: Record<Method, Rail> = { apple_pay: 'card', google_pay: 'card', card: 'card', stripe: 'card', wave: 'mobile', orange: 'mobile', free: 'mobile', paydunya: 'other', none: 'other' }

export interface OwedBooking { b: Booking; paid: number; commission: number; business: number; stage: Stage; when: Date | null; rails: Record<Rail, number>; /** Where card money is now, only when the payment server recorded it. */ cardAt: 'bank' | 'wallet' | null }
export interface OwedRow { id: string; paid: number; commission: number; business: number; held: number; due: number; sending: number; paidOut: number; /** held + due + sending, after corrections. */ owed: number; corrections: number; rails: Record<Rail, number>; bookings: OwedBooking[] }

/** Bookings in a payout: really paid, or on their way. A failed payout pays nobody. */
export function payoutIds(ledger: LedgerEntry[], payouts: Payout[]): { paid: Set<string>; sending: Set<string> } {
  const status = new Map(payouts.map((p) => [p.id, p.status])), paid = new Set<string>(), sending = new Set<string>()
  for (const l of ledger) {
    if (!l.payoutId || !l.bookingId) continue
    const s = status.get(l.payoutId)
    if (s === 'scheduled' || s === 'processing') sending.add(l.bookingId)
    else if (s !== 'failed') paid.add(l.bookingId)
  }
  for (const id of paid) sending.delete(id)
  return { paid, sending }
}

/** The business's part of a booking, by how the guest paid. Adds up to the last franc. */
function railsOf(b: Booking, business: number): Record<Rail, number> {
  const out = { card: 0, mobile: 0, other: 0 }, parts = paidParts(b), total = parts.reduce((t, p) => t + p.amount, 0)
  let left = business
  parts.forEach((p, i) => { const n = i === parts.length - 1 ? left : Math.round(total ? (business * p.amount) / total : 0); out[RAIL[p.method]] += n; left -= n })
  return out
}

export function owedToPartners(bookings: Booking[], ledger: LedgerEntry[] = [], payouts: Payout[] = [], now = new Date()): { total: OwedRow; rows: OwedRow[] } {
  const { paid, sending } = payoutIds(ledger, payouts)
  const blank = (id: string): OwedRow => ({ id, paid: 0, commission: 0, business: 0, held: 0, due: 0, sending: 0, paidOut: 0, owed: 0, corrections: 0, rails: { card: 0, mobile: 0, other: 0 }, bookings: [] })
  const m = new Map<string, OwedRow>(), at = (id: string) => m.get(id) ?? m.set(id, blank(id)).get(id)!
  for (const b of bookings) {
    if (moneyState(b) !== 'kept' || !(b.bookingTotal > 0)) continue
    const r = at(b.companyId), business = b.payoutAmount || 0, commission = b.commissionAmount || 0
    const t = payoutTimeline(b as never, false, now)
    const stage: Stage = b.id && paid.has(b.id) ? 'paid' : b.id && sending.has(b.id) ? 'sending' : b.status === 'pending' ? 'held' : t.stage
    const where = (b.payment as { cardMoneyAt?: string } | null)?.cardMoneyAt
    const rails = railsOf(b, business)
    r.paid += b.bookingTotal; r.commission += commission; r.business += business
    if (stage === 'paid') r.paidOut += business
    else { r[stage] += business; for (const k of ['card', 'mobile', 'other'] as const) r.rails[k] += rails[k] }
    r.bookings.push({ b, paid: b.bookingTotal, commission, business, stage, when: b.status !== 'pending' && (stage === 'held' || stage === 'due') ? t.date : null, rails, cardAt: where === 'bank' || where === 'wallet' ? where : null })
  }
  // Corrections by hand and clawbacks belong to no booking. Once paid out they are done.
  const status = new Map(payouts.map((p) => [p.id, p.status]))
  for (const l of ledger) if ((l.type === 'adjustment' || l.type === 'clawback') && !(l.payoutId && (status.get(l.payoutId) ?? 'paid') === 'paid')) at(l.companyId).corrections += l.amount || 0
  const total = blank('total')
  for (const r of m.values()) {
    r.owed = r.held + r.due + r.sending + r.corrections
    r.bookings.sort((x, y) => (toDate(y.b.createdAt)?.getTime() ?? 0) - (toDate(x.b.createdAt)?.getTime() ?? 0))
    for (const k of ['paid', 'commission', 'business', 'held', 'due', 'sending', 'paidOut', 'owed', 'corrections'] as const) total[k] += r[k]
    for (const k of ['card', 'mobile', 'other'] as const) total.rails[k] += r.rails[k]
  }
  return { total, rows: [...m.values()].sort((a, b) => b.owed - a.owed || b.paid - a.paid) }
}

// ── The accountant's month ──────────────────────────────────────────────────
// One line per movement, on the day it happened (Dakar = UTC). A booking
// refunded later keeps its line in the month it was paid and is taken back in
// the month of the refund, so a month already handed over does not change.
export interface Movement { at: number; type: 'guest payment' | 'refund' | 'payout' | 'correction'; companyId: string; bookingId: string; title: string; method: string; guestPaid: number; commission: number; owed: number; refunded: number; refundToSend: number; paidOut: number; reference: string }
const line = (x: Pick<Movement, 'at' | 'type' | 'companyId'> & Partial<Movement>): Movement => ({ bookingId: '', title: '', method: '', guestPaid: 0, commission: 0, owed: 0, refunded: 0, refundToSend: 0, paidOut: 0, reference: '', ...x })

export function movements(bookings: Booking[], ledger: LedgerEntry[] = [], payouts: Payout[] = []): Movement[] {
  const out: Movement[] = [], time = (...v: unknown[]) => { for (const x of v) { const t = toDate(x)?.getTime(); if (t != null) return t } return null }
  for (const b of bookings) {
    const state = moneyState(b), at = time(b.createdAt)
    if (!state || at == null || !(b.bookingTotal > 0)) continue
    const commission = b.commissionAmount || 0, owed = b.payoutAmount || 0
    const base = { companyId: b.companyId, bookingId: b.id || '', title: b.title || '', method: [...new Set(paidParts(b).map((p) => METHOD_LABEL[p.method].en))].join(' + '), reference: paymentRefs(b).map((r) => r.id).join(' ') }
    if (state === 'refunded') base.method = METHOD_LABEL[methodOf(b.payment)].en
    out.push(line({ ...base, at, type: 'guest payment', guestPaid: b.bookingTotal, commission, owed }))
    if (state === 'refunded') {
      const sent = refundSummary(b).kind === 'refunded', when = Math.max(at, time(b.payment?.refundSettledAt, b.payment?.refundedAt, b.cancelledAt, b.updatedAt) ?? at)
      out.push(line({ ...base, at: when, type: 'refund', commission: -commission, owed: -owed, refunded: sent ? b.bookingTotal : 0, refundToSend: sent ? 0 : b.bookingTotal }))
      continue
    }
    // One guest of a group got their share back; the booking itself stands.
    for (const [uid, r] of Object.entries(b.copayPayments ?? {})) {
      const st = b.copayRefunds?.[uid] ?? r?.refundState
      if (uid === b.customerId || !st || !['refunded', 'processing', 'manual_review'].includes(st)) continue
      const amount = receiptAmountXof(r, Math.round(b.bookingTotal / Math.max(1, b.payersCount ?? 1)))
      out.push(line({ ...base, at: Math.max(at, time(r.refundSettledAt, r.refundedAt, b.updatedAt) ?? at), type: 'refund', title: `${b.title || ''} (one share)`, method: METHOD_LABEL[methodOf(r)].en, refunded: st === 'refunded' ? amount : 0, refundToSend: st === 'refunded' ? 0 : amount }))
    }
  }
  for (const p of payouts) {
    const at = time(p.paidAt)
    if (p.status === 'paid' && at != null) out.push(line({ at, type: 'payout', companyId: p.companyId, method: p.method || '', paidOut: p.netAmount || 0, owed: -(p.netAmount || 0), reference: p.reference || p.id || '' }))
  }
  // Corrections change what is owed on the day they were written.
  for (const l of ledger) { const at = time(l.createdAt); if ((l.type === 'adjustment' || l.type === 'clawback') && at != null) out.push(line({ at, type: 'correction', companyId: l.companyId, title: l.description || (l.type === 'clawback' ? 'Clawback' : 'Correction'), owed: l.amount || 0, reference: l.id || '' })) }
  return out.sort((a, b) => a.at - b.at)
}
export const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7)
export function sumMovements(rows: Movement[]) {
  const s = { guestPaid: 0, commission: 0, owed: 0, refunded: 0, refundToSend: 0, paidOut: 0 }
  for (const r of rows) for (const k of Object.keys(s) as (keyof typeof s)[]) s[k] += r[k]
  return s
}
export function movementsCsv(rows: Movement[], names: ReadonlyMap<string | undefined, string>): string {
  const head = ['date', 'type', 'business', 'booking_id', 'booking', 'payment_method', 'guest_payment_xof', 'commission_revenue_xof', 'owed_to_business_xof', 'refunded_xof', 'refund_still_to_send_xof', 'paid_to_business_xof', 'reference']
  return '\ufeff' + [head, ...rows.map((r) => [new Date(r.at).toISOString().slice(0, 10), r.type, names.get(r.companyId) ?? '', r.bookingId, r.title, r.method, r.guestPaid, r.commission, r.owed, r.refunded, r.refundToSend, r.paidOut, r.reference])].map((r) => r.map(csvCell).join(',')).join('\n')
}
