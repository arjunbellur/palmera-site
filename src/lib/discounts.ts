// Codes a business gives out (Jordan, #69), server side.
//
// NOT USED BY ANY CHECKOUT YET. What is left to wire, on the website and in
// the app's server:
//   1. before the payment is made: claimCode({ ref: <payment id>, … }), then
//      charge `total` (and store `discount` and `code` on the payment and the
//      booking). A total of 0 must skip the payment provider;
//   2. when it is paid: confirmUse(…, ref);
//   3. when it fails, expires or is cancelled: releaseUse(…, ref).
// All three can be called twice for the same payment. A use nobody confirmed
// is given back by itself after HOLD_MS, when someone else needs it.
//   admin_settings/discounts { live }   off = partners do not see the page
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from './firebase-admin'
import { CODE_RE, cleanCode, codeDocId, priceWithCode, type DiscountCart, type DiscountCode, type DiscountResult } from './discount-shape'

type Doc = FirebaseFirestore.DocumentData
export class DiscountError extends Error { constructor(message: string, public status = 400) { super(message) } }
const COL = () => adminDb().collection('discount_codes')
const SETTINGS = () => adminDb().collection('admin_settings').doc('discounts')
const ms = (v: unknown): number | null => (v instanceof Date ? v.getTime() : (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null)
const ids = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null)
export const HOLD_MS = 30 * 60_000
const MAX_CODES = 100, MAX_MEMBERS = 500

export async function discountsLive(): Promise<boolean> { return (await SETTINGS().get()).data()?.live === true }
export async function setDiscountsLive(live: boolean, by: string): Promise<boolean> {
  await SETTINGS().set({ live, updatedAt: new Date(), updatedBy: by }, { merge: true })
  await adminDb().collection('admin_actions').add({ kind: live ? 'discounts_on' : 'discounts_off', by, at: new Date() })
  return live
}

const read = (d: Doc): DiscountCode => ({
  companyId: String(d.companyId || ''), code: String(d.code || ''), kind: d.kind, value: d.value,
  experienceIds: ids(d.experienceIds), optionIds: ids(d.optionIds), memberUids: ids(d.memberUids),
  maxUses: typeof d.maxUses === 'number' ? d.maxUses : null, uses: Math.max(0, Number(d.uses) || 0), expiresAt: ms(d.expiresAt), active: d.active === true,
})
/** What a screen is given: who a code is for stays a number. */
export interface CodeRow extends Omit<DiscountCode, 'companyId' | 'memberUids'> { members: number | null }
const row = (c: DiscountCode): CodeRow => { const { companyId: _c, memberUids, ...rest } = c; void _c; return { ...rest, members: memberUids?.length ?? null } }

export async function listCodes(companyId: string): Promise<CodeRow[]> {
  const s = await COL().where('companyId', '==', companyId).get()
  return s.docs.map((d) => ({ at: ms(d.data().createdAt) ?? 0, r: row(read(d.data())) })).sort((a, b) => b.at - a.at).map((x) => x.r)
}

export interface CodeListing { id: string; title: string; options: { id: string; name: string }[] }
/** The business's listings a code can be limited to. */
export async function listingsFor(companyId: string): Promise<CodeListing[]> {
  const s = await adminDb().collection('experiences').where('companyId', '==', companyId).get()
  return Promise.all(s.docs.filter((d) => d.data().demo !== true && d.data().status !== 'archived').map(async (d) => ({
    id: d.id, title: String(d.data().title || ''), options: (await d.ref.collection('options').get()).docs.map((o) => ({ id: o.id, name: String(o.data().name || '') })),
  })))
}

/** Whole number in range, null when empty; anything else is refused. */
const num = (v: unknown, min: number, max: number, what: string): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n < min || n > max) throw new DiscountError(`${what}: ${min} to ${max}.`)
  return n
}
const picked = (v: unknown, known: Set<string>, what: string): string[] | null => {
  if (v === null || v === undefined) return null
  const list = [...new Set(Array.isArray(v) ? v.map(String) : [])]
  if (!list.length) throw new DiscountError(`Choose at least one ${what}.`)
  if (list.length > 200 || list.some((x) => !known.has(x))) throw new DiscountError(`That ${what} is not one of this business's.`)
  return list
}

/** `members`: null for everyone, else uids already checked by the caller. */
export async function createCode(a: { companyId: string; by: string; code: unknown; kind: unknown; value: unknown; experienceIds?: unknown; optionIds?: unknown; maxUses?: unknown; expiresAt?: unknown; members: string[] | null; now?: number }): Promise<CodeRow> {
  const now = a.now ?? Date.now(), code = cleanCode(a.code)
  if (!CODE_RE.test(code)) throw new DiscountError('A code has 3 to 20 letters or numbers.')
  const kind = a.kind === 'percent' ? 'percent' : a.kind === 'amount' ? 'amount' : null
  if (!kind) throw new DiscountError('Choose a percentage or an amount.')
  const value = num(a.value, 1, kind === 'percent' ? 100 : 100_000_000, kind === 'percent' ? 'Percentage' : 'Amount')
  if (value === null) throw new DiscountError('Say how much the code takes off.')
  const maxUses = num(a.maxUses, 1, 100_000, 'Number of uses')
  let expiresAt: Date | null = null
  if (a.expiresAt !== null && a.expiresAt !== undefined && a.expiresAt !== '') {
    // A day means the whole day, in Dakar (UTC all year).
    const t = /^\d{4}-\d{2}-\d{2}$/.test(String(a.expiresAt)) ? Date.parse(`${a.expiresAt}T00:00:00Z`) + 86_400_000 : NaN
    if (!Number.isFinite(t)) throw new DiscountError('That date does not work.')
    if (t <= now) throw new DiscountError('The end date has passed.')
    expiresAt = new Date(t)
  }
  if (a.members !== null && (!a.members.length || a.members.length > MAX_MEMBERS)) throw new DiscountError(`Choose 1 to ${MAX_MEMBERS} members.`)
  const mine = await listingsFor(a.companyId)
  const experienceIds = picked(a.experienceIds, new Set(mine.map((l) => l.id)), 'listing')
  const within = mine.filter((l) => experienceIds === null || experienceIds.includes(l.id))
  const optionIds = picked(a.optionIds, new Set(within.flatMap((l) => l.options.map((o) => o.id))), 'option')

  if ((await COL().where('companyId', '==', a.companyId).get()).docs.length >= MAX_CODES) throw new DiscountError(`${MAX_CODES} codes at most.`)
  const doc = { companyId: a.companyId, code, kind, value, experienceIds, optionIds, maxUses, uses: 0, expiresAt, memberUids: a.members, active: true, createdBy: a.by, createdAt: new Date(now) }
  const ref = COL().doc(codeDocId(a.companyId, code))
  const made = await adminDb().runTransaction(async (tx) => { if ((await tx.get(ref)).exists) return false; tx.set(ref, doc); return true })
  if (!made) throw new DiscountError('This code already exists.', 409)
  await adminDb().collection('admin_actions').add({ kind: 'discount_code_created', by: a.by, companyId: a.companyId, code, at: new Date() })
  return row(read(doc))
}

export async function setCodeActive(companyId: string, code: unknown, active: boolean, by: string): Promise<CodeRow> {
  const ref = COL().doc(codeDocId(companyId, cleanCode(code)))
  const d = (await ref.get()).data()
  if (!d || d.companyId !== companyId) throw new DiscountError('That code does not exist.', 404)
  await ref.update({ active, updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
  await adminDb().collection('admin_actions').add({ kind: active ? 'discount_code_on' : 'discount_code_paused', by, companyId, code: d.code, at: new Date() })
  return row(read({ ...d, active }))
}

// ── one use, taken before the payment ───────────────────────────────────────
const refs = (companyId: string, code: string, ref: string) => {
  if (!CODE_RE.test(code) || !/^[A-Za-z0-9_-]{4,128}$/.test(ref) || !/^[A-Za-z0-9_-]{4,128}$/.test(companyId)) throw new DiscountError('Unknown code.', 404)
  const doc = COL().doc(codeDocId(companyId, code))
  return { doc, use: doc.collection('uses').doc(ref) }
}
/** Price a cart with a code and hold one use for the payment `ref`. In one
 *  transaction, so two guests can never both take the last use. */
export async function claimCode(a: Omit<DiscountCart, 'now'> & { code: unknown; ref: string; now?: number }): Promise<DiscountResult> {
  const now = a.now ?? Date.now(), code = cleanCode(a.code)
  if (!CODE_RE.test(code) || !(await discountsLive())) return { ok: false, reason: 'unknown' }
  const { doc, use } = refs(a.companyId, code, a.ref)
  return adminDb().runTransaction(async (tx) => {
    const [cs, us] = [await tx.get(doc), await tx.get(use)]
    if (!cs.exists) return { ok: false, reason: 'unknown' } as const
    const c = read(cs.data()!), had = us.data()
    if (had?.state === 'used') return { ok: true, subtotal: had.subtotal, discount: had.discount, total: had.total, perLine: had.perLine } as const
    const mine = had?.state === 'held' ? 1 : 0
    let uses = c.uses, stale: FirebaseFirestore.DocumentReference[] = []
    if (c.maxUses !== null && uses - mine >= c.maxUses) {
      const held = await tx.get(doc.collection('uses').where('state', '==', 'held'))
      stale = held.docs.filter((d) => d.id !== a.ref && (ms(d.data().heldUntil) ?? 0) <= now).map((d) => d.ref)
      uses -= stale.length
    }
    const r = priceWithCode({ ...c, uses: uses - mine }, { companyId: a.companyId, experienceId: a.experienceId, lines: a.lines, uid: a.uid, now })
    if (!r.ok) return r
    for (const s of stale) tx.update(s, { state: 'released', releasedAt: new Date(now) })
    tx.update(doc, { uses: uses - mine + 1 })
    tx.set(use, { state: 'held', heldUntil: new Date(now + HOLD_MS), experienceId: a.experienceId, uid: a.uid, subtotal: r.subtotal, discount: r.discount, total: r.total, perLine: r.perLine, at: new Date(now) })
    return r
  })
}
/** The payment went through. A use given back too early is counted again:
 *  the guest has paid the reduced price. */
export async function confirmUse(companyId: string, code: string, ref: string, now = Date.now()): Promise<void> {
  const { doc, use } = refs(companyId, cleanCode(code), ref)
  await adminDb().runTransaction(async (tx) => {
    const [cs, us] = [await tx.get(doc), await tx.get(use)], state = us.data()?.state
    if (!cs.exists || !us.exists) throw new DiscountError('No use of this code for that payment.', 404)
    if (state === 'used') return
    if (state === 'released') tx.update(doc, { uses: read(cs.data()!).uses + 1 })
    tx.update(use, { state: 'used', usedAt: new Date(now) })
  })
}
/** The payment did not happen: the use goes back. Never undoes a paid one. */
export async function releaseUse(companyId: string, code: string, ref: string, now = Date.now()): Promise<void> {
  const { doc, use } = refs(companyId, cleanCode(code), ref)
  await adminDb().runTransaction(async (tx) => {
    const [cs, us] = [await tx.get(doc), await tx.get(use)]
    if (!cs.exists || us.data()?.state !== 'held') return
    tx.update(doc, { uses: Math.max(0, read(cs.data()!).uses - 1) })
    tx.update(use, { state: 'released', releasedAt: new Date(now) })
  })
}
