/** Palmera's standard partner commission: 12% (Jordan, Dec 21 #75; it was
 *  11.8%). The activation form pre-fills this and nothing else uses it: a
 *  business without a saved rate is flagged, never charged a hidden number. */
export const DEFAULT_COMMISSION_RATE = 0.12
// XOF (West African CFA franc) has no minor unit — amounts are whole-franc ints.
export function formatXOF(amount: number | null | undefined, currency = 'XOF'): string {
  const n = Math.round(amount || 0)
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n)
  } catch {
    // Fallback if the currency code isn't recognized by the runtime.
    return `${new Intl.NumberFormat('fr-FR').format(n)} ${currency}`
  }
}

/**
 * Grouped whole number with NO currency symbol — the partner dashboard renders
 * the amount and a separate "XOF" suffix, so the two need to be independent.
 * Uses a narrow no-break space (fr-FR grouping) e.g. 45 000.
 */
// One formatter instance — admin/money calls this hundreds of times per render.
const XOF = new Intl.NumberFormat('fr-FR')
export function formatAmount(amount: number | null | undefined): string {
  return XOF.format(Math.round(amount || 0))
}

/** A Firestore Timestamp, a JS Date, or an ISO string → a JS Date, or null. */
export function toDate(value: unknown): Date | null {
  if (!value) return null
  const v = value as { toDate?: () => Date }
  const d = typeof v?.toDate === 'function' ? v.toDate() : new Date(value as string | number | Date)
  return isNaN(d.getTime()) ? null : d
}

/** A Firestore Timestamp, a JS Date, or an ISO string → a short readable date. */
export function formatDate(value: unknown, withTime = false, locale: 'fr' | 'en' = 'en'): string {
  if (!value) return '—'
  let d: Date
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    d = (value as { toDate: () => Date }).toDate()
  } else {
    d = new Date(value as string | number | Date)
  }
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

// ── Money-state helpers (shared by partner Home/Earnings and admin Money) ──
// How money actually flows: the app charges the GUEST the full amount into
// Palmera's Stripe; Palmera keeps its commission; the business is paid the
// net (payoutAmount) within 7 business days of the end of free cancellation.
type MoneyBooking = { status: string; scheduledFor?: unknown; payoutAmount?: number; bookingTotal?: number; commissionAmount?: number }

/** Delivered = the experience has taken place: explicitly completed, OR
 *  confirmed with its date in the past. (Interim until auto-completion
 *  exists — SYNC item 11 — but it's also simply what "delivered" means.) */
export function isDelivered(b: MoneyBooking): boolean {
  if (b.status === 'completed') return true
  if (b.status !== 'confirmed') return false
  const d = toDate(b.scheduledFor)
  return !!d && d.getTime() < Date.now()
}
/** Upcoming = confirmed, date still ahead. Money is collected but not yet earned. */
export function isUpcoming(b: MoneyBooking): boolean {
  if (b.status !== 'confirmed') return false
  const d = toDate(b.scheduledFor)
  return !!d && d.getTime() >= Date.now()
}

/** Per-state totals for a set of bookings, in XOF. */
export function moneySplit(bookings: MoneyBooking[]) {
  const sum = (xs: MoneyBooking[], k: 'bookingTotal' | 'commissionAmount' | 'payoutAmount') => xs.reduce((s, b) => s + (b[k] || 0), 0)
  const upcoming = bookings.filter(isUpcoming)
  const delivered = bookings.filter(isDelivered)
  return {
    upcoming: { gross: sum(upcoming, 'bookingTotal'), commission: sum(upcoming, 'commissionAmount'), net: sum(upcoming, 'payoutAmount'), count: upcoming.length },
    delivered: { gross: sum(delivered, 'bookingTotal'), commission: sum(delivered, 'commissionAmount'), net: sum(delivered, 'payoutAmount'), count: delivered.length },
  }
}


// ── Jordan Dec 22 #93 (Arjun 84): payout timing per booking ─────────────────
// Palmera holds the guest's money until the free-cancellation period ends,
// then pays the business within 7 business days. Free cancellation ends
// `cancelDeadlineHours` (or the tier's hours) before the booking starts; a
// non-refundable booking is not held.
const TIER_HOURS: Record<string, number> = { flexible: 24, moderate: 48, strict: 72, firm: 120, week: 168, two_weeks: 336, month: 720 }
type TimelineBooking = { scheduledFor?: unknown; createdAt?: unknown; cancelDeadlineHours?: number | null;
  cancellationPolicy?: { tier?: string | null } | null }
function addBusinessDays(d: Date, n: number): Date {
  const out = new Date(d.getTime())
  let left = n
  while (left > 0) {
    out.setDate(out.getDate() + 1)
    const wd = out.getDay()
    if (wd !== 0 && wd !== 6) left--
  }
  return out
}
/** When the free-cancellation period ends (null: never refundable, nothing held). */
export function freeCancelEnds(b: TimelineBooking): Date | null {
  const start = toDate(b.scheduledFor)
  const tier = String(b.cancellationPolicy?.tier || '')
  if (tier === 'non_refundable') return null
  const hours = typeof b.cancelDeadlineHours === 'number' ? b.cancelDeadlineHours : TIER_HOURS[tier]
  if (!start || hours == null) return null
  return new Date(start.getTime() - hours * 3600 * 1000)
}
/** "held" until the free-cancellation period ends, then "due" by +7 business days, or "paid". */
export function payoutTimeline(b: TimelineBooking, paid: boolean, now = new Date()):
  { stage: 'held' | 'due' | 'paid'; date: Date | null } {
  if (paid) return { stage: 'paid', date: null }
  const ends = freeCancelEnds(b) ?? toDate(b.createdAt) ?? toDate(b.scheduledFor)
  if (ends && now < ends) return { stage: 'held', date: ends }
  return { stage: 'due', date: ends ? addBusinessDays(ends, 7) : null }
}

/** What a business is owed, by stage (Dec 22 #84): held, due, and when the
 *  first due amount is expected. Only paid-for bookings that still stand. */
export function payoutTotals(bookings: (TimelineBooking & MoneyBooking & { id?: string; payment?: { status?: string } | null })[], paidIds: ReadonlySet<string> = new Set(), now = new Date()) {
  const out = { held: 0, due: 0, firstDue: null as Date | null }
  for (const b of bookings) {
    if (!['confirmed', 'completed', 'no_show'].includes(b.status) || !((b.payoutAmount || 0) > 0) || b.payment?.status !== 'completed') continue
    const t = payoutTimeline(b, !!b.id && paidIds.has(b.id), now)
    if (t.stage === 'held') out.held += b.payoutAmount || 0
    if (t.stage === 'due') { out.due += b.payoutAmount || 0; if (t.date && (!out.firstDue || t.date < out.firstDue)) out.firstDue = t.date }
  }
  return out
}
