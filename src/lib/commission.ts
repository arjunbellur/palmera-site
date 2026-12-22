// The commission a booking owes (Jordan, Dec 21 #75 and #78): the saved
// rate, never a fixed number. Our server puts it on each new booking as soon
// as it hears about it (./commission-server.ts).
//
// The rate: the experience's own (`experienceRates`), else the business's,
// both in companies/{id}/private/admin. No rate set = never guessed: the
// booking is left alone and the admin is told. Pure, no database.
export interface RateSettings { commissionRate?: unknown; experienceRates?: unknown }
export interface CommissionSet { rate: number; source: 'experience' | 'business'; at: unknown }
type Doc = Record<string, unknown>

const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1
const tidy = (r: number) => Math.round(r * 10000) / 10000

export function rateFor(settings: RateSettings | null | undefined, experienceId: string): { rate: number; source: 'experience' | 'business' } | null {
  const own = (settings?.experienceRates as Doc | undefined)?.[experienceId]
  if (valid(own)) return { rate: tidy(own), source: 'experience' }
  return valid(settings?.commissionRate) ? { rate: tidy(settings!.commissionRate as number), source: 'business' } : null
}

export type CommissionPatch = { commissionRate: number; commissionAmount: number; payoutAmount: number; commissionSet?: CommissionSet }
/** What to write on a booking, or why nothing. The rate is fixed the first
 *  time (`commissionSet`): changing a business's rate later never changes a
 *  booking that has one, but a new total is recalculated at the same rate. */
export function commissionPatch(b: Doc, settings: RateSettings | null | undefined, now: unknown): { patch: CommissionPatch } | { skip: 'no money' | 'closed' | 'settled by hand' | 'no rate set' | 'already right' } {
  const total = b.bookingTotal
  if (typeof total !== 'number' || !(total > 0)) return { skip: 'no money' }
  if (['cancelled', 'declined'].includes(String(b.status))) return { skip: 'closed' }
  // A split that came up short has its payout decided by hand: never touch it.
  if (b.payoutAdjustmentNeeded === true || b.payoutAdjustment) return { skip: 'settled by hand' }
  const locked = b.commissionSet as CommissionSet | undefined
  const fixed = locked && valid(locked.rate) ? locked : null
  const r = fixed ?? rateFor(settings, String(b.experienceId || ''))
  if (!r) return { skip: 'no rate set' }
  const commissionAmount = Math.round(total * r.rate), payoutAmount = total - commissionAmount
  if (fixed && b.commissionRate === r.rate && b.commissionAmount === commissionAmount && b.payoutAmount === payoutAmount) return { skip: 'already right' }
  return { patch: { commissionRate: r.rate, commissionAmount, payoutAmount, ...(fixed ? {} : { commissionSet: { rate: r.rate, source: r.source, at: now } }) } }
}
