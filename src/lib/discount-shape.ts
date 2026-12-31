// Codes a business gives out (Jordan, #69): what one looks like, and what it
// takes off a price. Pure, so the same sum can run on a page and on the server.
//   discount_codes/{companyId}__{CODE}              Admin SDK only
//   discount_codes/{companyId}__{CODE}/uses/{ref}   one per payment
// Nothing charges with these yet: see the note at the top of ./discounts.ts.

export interface DiscountCode {
  companyId: string
  code: string
  kind: 'percent' | 'amount'
  /** 1 to 100 for a percentage; whole XOF for an amount. */
  value: number
  /** null = every listing of the business. */
  experienceIds: string[] | null
  /** null = every option. With ids, a price outside them is not reduced. */
  optionIds: string[] | null
  maxUses: number | null
  uses: number
  /** Milliseconds. The code works until this moment, not at it. */
  expiresAt: number | null
  /** null = anyone with the code. */
  memberUids: string[] | null
  active: boolean
}
export type DiscountRefusal = 'unknown' | 'paused' | 'expired' | 'used_up' | 'wrong_listing' | 'wrong_option' | 'members_only' | 'nothing_to_pay'

/** One price in the cart, already multiplied by its quantity. `optionId` is
 *  null for a base price that belongs to no option. */
export interface DiscountLine { optionId: string | null; amount: number }
export interface DiscountCart { companyId: string; experienceId: string; lines: DiscountLine[]; uid: string | null; now: number }
export type DiscountResult =
  | { ok: true; subtotal: number; discount: number; total: number; /** What comes off each line, in the same order; adds up to `discount`. */ perLine: number[] }
  | { ok: false; reason: DiscountRefusal }

export const CODE_RE = /^[A-Z0-9]{3,20}$/
/** As typed by a guest: "la-base 10" is LABASE10. */
export const cleanCode = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const codeDocId = (companyId: string, code: string) => `${companyId}__${code}`
const whole = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n)

/** What a code takes off a cart, or why it does not work. XOF has no cents:
 *  a percentage is rounded to the nearest franc, half a franc in the guest's
 *  favour. The total is never below 0. */
export function priceWithCode(d: DiscountCode | null | undefined, cart: DiscountCart): DiscountResult {
  // A wrong amount here is a bug in the caller, never something to charge.
  if (cart.lines.some((l) => !whole(l.amount) || l.amount < 0)) throw new RangeError('cart amounts must be whole and not negative')
  const no = (reason: DiscountRefusal): DiscountResult => ({ ok: false, reason })
  if (!d || d.companyId !== cart.companyId || !whole(d.value) || d.value < 1) return no('unknown')
  if (d.kind !== 'amount' && (d.kind !== 'percent' || d.value > 100)) return no('unknown')
  if (d.active !== true) return no('paused')
  if (d.expiresAt !== null && cart.now >= d.expiresAt) return no('expired')
  if (d.memberUids !== null && (!cart.uid || !d.memberUids.includes(cart.uid))) return no('members_only')
  if (d.experienceIds !== null && !d.experienceIds.includes(cart.experienceId)) return no('wrong_listing')
  if (d.maxUses !== null && d.uses >= d.maxUses) return no('used_up')

  const subtotal = cart.lines.reduce((s, l) => s + l.amount, 0)
  if (subtotal === 0) return no('nothing_to_pay')
  const part = cart.lines.map((l) => (d.optionIds === null || (l.optionId !== null && d.optionIds.includes(l.optionId)) ? l.amount : 0))
  const base = part.reduce((s, n) => s + n, 0)
  if (base === 0) return no('wrong_option')
  const discount = d.kind === 'percent' ? Math.min(base, Math.floor((base * d.value + 50) / 100)) : Math.min(base, d.value)

  // Shared over the lines in proportion; the francs left by rounding go to
  // the lines that lost most to it, so the lines always add up.
  const exact = part.map((n) => (n * discount) / base)
  const perLine = exact.map(Math.floor)
  let left = discount - perLine.reduce((s, n) => s + n, 0)
  for (const i of exact.map((n, i) => ({ i, r: n - Math.floor(n) })).sort((a, b) => b.r - a.r || a.i - b.i).map((x) => x.i)) {
    if (left <= 0) break
    if (perLine[i] < part[i]) { perLine[i]++; left-- }
  }
  return { ok: true, subtotal, discount, total: subtotal - discount, perLine }
}
