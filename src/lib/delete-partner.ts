// Delete a partner for good (Jordan, item 74): the login, every business and
// all that hangs off it. Server only (Admin SDK). Two steps: planDeletion()
// says exactly what would go and what stays, deletePartner() does it after the
// admin typed the partner's email and nothing changed since the plan.
//
// What stays, and why:
//   • Bookings, paid bills, payments and payouts: the accounts, and the guests'
//     own history. The business's name and its listing titles come off them.
//     A booking is never deleted while it stands: the app's server would tell
//     its guests that it was cancelled.
//   • Guests' reviews, without the name: taking one down takes points back.
//   • A signed agreement and its signed amendments: moved to
//     `deleted_partners/{uid}` (no client rule, so only the server reads it).
// Refused while a booking is ahead, a guest is owed a refund, a bill or order
// is open, or the partner is still owed money.
import { createHash } from 'crypto'
import { ADMIN_EMAILS } from '@/lib/admin'
import { PartnerError, partnerId } from '@/lib/admin-partners'
import { formatXOF, toDate } from '@/lib/money'
import { moneyState } from '@/lib/money-overview'
import { owedToPartners } from '@/lib/partner-money'
import { refundSummary } from '@/lib/refunds'
import type { Booking, LedgerEntry, Payout } from '@/lib/schema'

type Raw = Record<string, unknown>
type Db = FirebaseFirestore.Firestore
type Ref = FirebaseFirestore.DocumentReference
interface Row { id: string; ref: Ref; d: Raw }

/** What this file touches outside the database. Tests pass their own. */
export interface DeleteDeps {
  db: Db
  auth: {
    getUser(uid: string): Promise<{ email?: string }>
    deleteUser(uid: string): Promise<void>
  }
  files: { list(prefix: string): Promise<string[]>; remove(path: string): Promise<void>; bucket: string }
}

async function liveDeps(): Promise<DeleteDeps> {
  const [{ adminBucket, adminDb }, { getAuth }] = await Promise.all([import('@/lib/firebase-admin'), import('firebase-admin/auth')])
  const db = adminDb(), bucket = adminBucket()
  return {
    db, auth: getAuth(),
    files: {
      bucket: bucket.name,
      list: async (prefix) => (await bucket.getFiles({ prefix }))[0].map((f) => f.name),
      remove: async (path) => { await bucket.file(path).delete({ ignoreNotFound: true }) },
    },
  }
}

export const FORMER_PARTNER = 'Former partner'
export const FORMER_LISTING = 'Former listing'
const DAY = 86400_000
/** Safe to delete: the app's server tells guests nothing about these. */
const CANCELLED = ['cancelled', 'canceled']
/** Marketplace orders with nothing left to do. */
const ORDER_CLOSED = ['settled', 'paid', 'delivered', 'declined', 'cancelled', 'refunded']
const str = (v: unknown) => String(v ?? '').trim()
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export interface DeletionPlan {
  uid: string
  name: string
  email: string
  /** What the admin has to type. */
  confirmWith: string
  /** Changes when anything on this list changes. */
  print: string
  /** Not empty = cannot be deleted yet. */
  blockers: string[]
  login: { action: 'delete' | 'keep' | 'none'; why: string }
  businesses: { id: string; name: string; listings: string[] }[]
  /** Everything else that goes, with a count. */
  goes: { label: string; n: number }[]
  /** Teams of other businesses this person leaves (only when the login goes). */
  leavesTeams: string[]
  keeps: string[]
  /** Guests really paid this partner: shown as a warning. */
  paid: { bookings: number; total: number }
}

// ── reading ─────────────────────────────────────────────────────────────────
const rowsOf = (s: FirebaseFirestore.QuerySnapshot): Row[] => s.docs.map((x) => ({ id: x.id, ref: x.ref, d: x.data() as Raw }))
async function whereIn(db: Db, col: string, field: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = []
  for (let i = 0; i < ids.length; i += 30) out.push(...rowsOf(await db.collection(col).where(field, 'in', ids.slice(i, i + 30)).get()))
  return out
}
const unique = (...lists: Row[][]) => [...new Map(lists.flat().map((r) => [r.ref.path, r])).values()]

/** Any receipt on it, the guest's own or a co-payer's: a money record. */
function hasMoney(d: Raw): boolean {
  const b = d as unknown as Booking
  const paid = (p: unknown) => ['completed', 'refunded'].includes(str((p as Raw | null)?.status))
  return !!moneyState(b) || Number(d.paidCount) > 0 || Object.values(b.copayPayments ?? {}).some(paid)
}
/** A checkout nobody has paid. The app's server uses the same test. */
const isStub = (d: Raw) => Number(d.bookingTotal) > 0 && !hasMoney(d) && d.mode !== 'reservation'
const recent = (v: unknown, now: Date) => { const t = toDate(v); return !!t && now.getTime() - t.getTime() < DAY }
function isAhead(d: Raw, now: Date): boolean {
  if (!['pending', 'confirmed'].includes(str(d.status))) return false
  if (isStub(d) && d.status === 'pending') return recent(d.createdAt, now)
  const start = toDate(d.scheduledFor)
  return !start || start.getTime() + Math.max(1, Number(d.nights) || 0) * DAY >= now.getTime()
}
function refundOpen(d: Raw): boolean {
  const b = d as unknown as Booking, r = refundSummary(b)
  const open = (k: string) => k === 'manual' || k === 'processing'
  return open(r.kind) || r.copays.some((c) => open(c.kind)) || (moneyState(b) === 'refunded' && r.kind !== 'refunded')
}

/** Storage paths named in a document's links. */
function pathsIn(v: unknown, bucket: string): string[] {
  const out = new Set<string>()
  const re = new RegExp(`/v0/b/${bucket.replace(/[.]/g, '\\.')}/o/([^?"\\\\\\s]+)`, 'g')
  for (const m of JSON.stringify(v ?? null).matchAll(re)) { try { out.add(decodeURIComponent(m[1])) } catch { /* not one of ours */ } }
  return [...out]
}
const UPLOAD = /^partners\/unassigned\/uploads_([a-f0-9]{24})\//

async function collect(deps: DeleteDeps, uid: string, now: Date) {
  const { db } = deps
  const byOwner = async (col: string) => rowsOf(await db.collection(col).where('providerId', '==', uid).get())
  const [person, user, companies] = await Promise.all([
    db.collection('providers').doc(uid).get(),
    deps.auth.getUser(uid).catch((e) => { if ((e as { code?: string }).code === 'auth/user-not-found') return null; throw e }),
    byOwner('companies'),
  ])
  if (!person.exists && !companies.length) throw new PartnerError('That partner no longer exists.', 404)
  const p = (person.data() ?? {}) as Raw
  const cids = companies.map((c) => c.id)
  const both = async (col: string) => unique(...await Promise.all([byOwner(col), whereIn(db, col, 'companyId', cids)]))
  const get = (col: string, field: string, op: '==' | 'array-contains', v: unknown) => db.collection(col).where(field, op, v).get().then(rowsOf)

  const [experiences, bookings, bills, payments, eventOrders, ledger, payouts, orders, staff, access, forms, keys, pushes, bugs, amendments, allCompanies, allListings] = await Promise.all([
    both('experiences'), both('bookings'), both('bills'), both('web_payments'), both('event_orders'), both('ledger'), both('payouts'),
    Promise.all([get('supply_orders', 'partnerId', '==', uid), whereIn(db, 'supply_orders', 'companyId', cids)]).then((x) => unique(...x)),
    whereIn(db, 'staff', 'companyId', cids), whereIn(db, 'staff_access', 'companyId', cids), both('partner_intake'), whereIn(db, 'ai_keys', 'companyId', cids),
    Promise.all(['push_requests', 'push_scheduled', 'push_targeted'].map((c) => whereIn(db, c, 'companyId', cids))).then((x) => x.flat()),
    get('bug_reports', 'uid', '==', uid), byOwner('agreement_amendments'),
    db.collection('companies').get().then(rowsOf), db.collection('experiences').get().then(rowsOf),
  ])
  const eids = experiences.map((e) => e.id)
  const [options, reviews, contract, versions, countersign, ownBookings, ownShares, ownSupplier, ownStaff, ownAccess] = await Promise.all([
    Promise.all(experiences.map((e) => e.ref.collection('options').get().then(rowsOf))).then((x) => x.flat()),
    whereIn(db, 'reviews', 'exp_doc_id', eids),
    db.collection('partner_contracts').doc(uid).get(), db.collection('partner_contracts').doc(uid).collection('versions').get().then(rowsOf),
    db.collection('countersignatures').doc(uid).get(),
    get('bookings', 'customerId', '==', uid), get('bookings', 'copayUids', 'array-contains', uid), get('suppliers', 'uid', '==', uid),
    get('staff', 'uid', '==', uid), get('staff_access', 'uid', '==', uid),
  ])

  // ── the login ──
  const email = (str(user?.email) || str(p.email)).toLowerCase()
  const isAdmin = ADMIN_EMAILS.includes(email) || ADMIN_EMAILS.includes(str(p.email).toLowerCase())
  const keepWhy = isAdmin ? 'it is a Palmera admin account'
    : ownBookings.length || ownShares.length ? 'this person also books on Palmera as a member'
    : ownSupplier.length ? 'this person is also a supplier' : ''
  const login: DeletionPlan['login'] = !user ? { action: 'none', why: 'there is no login' } : keepWhy ? { action: 'keep', why: keepWhy } : { action: 'delete', why: '' }
  const goesToo = login.action === 'delete'
  const mails = goesToo && email ? await get('email_log', 'to', '==', email) : []
  // Teams of other businesses: left only when the login itself goes.
  const elsewhere = goesToo ? [...ownStaff, ...ownAccess].filter((s) => !cids.includes(str(s.d.companyId))) : []

  // ── files: this partner's folder, and what an assistant stored elsewhere ──
  const mine = new Set([...companies, ...experiences].map((r) => r.ref.path))
  const others = [...allCompanies, ...allListings].filter((r) => !mine.has(r.ref.path))
  const otherOptions = await Promise.all(others.filter((r) => r.ref.path.startsWith('experiences/')).map((r) => r.ref.collection('options').get().then(rowsOf)))
  const usedByOthers = new Set([...others, ...otherOptions.flat()].flatMap((r) => pathsIn(r.d, deps.files.bucket)))
  const named = [...companies, ...experiences, ...options, ...forms].flatMap((r) => pathsIn(r.d, deps.files.bucket))
  const shortIds = [...new Set(named.map((x) => UPLOAD.exec(x)?.[1]).filter((x): x is string => !!x))]
  const links = (await whereIn(db, 'upload_links', 'shortId', shortIds)).filter((l) => !pathsIn(l.d, deps.files.bucket).some((x) => usedByOthers.has(x)))
  const files = [...new Set([
    ...await deps.files.list(`partners/${uid}/`),
    ...[...named, ...links.flatMap((l) => pathsIn(l.d, deps.files.bucket))].filter((x) => x.startsWith('partners/unassigned/')),
  ])].filter((x) => !usedByOthers.has(x)).sort()

  // ── money records and what blocks ──
  const list = bookings.map((b) => ({ ...b.d, id: b.id }) as unknown as Booking)
  const owed = owedToPartners(list, ledger.map((l) => ({ ...l.d, id: l.id }) as unknown as LedgerEntry), payouts.map((x) => ({ ...x.d, id: x.id }) as unknown as Payout), now).total
  const ahead = bookings.filter((b) => isAhead(b.d, now)), refunds = bookings.filter((b) => refundOpen(b.d))
  const openBills = bills.filter((b) => ['sent', 'part_paid'].includes(str(b.d.status)) || (str(b.d.status) === 'draft' && Number(b.d.paidTotal) > 0))
  const openPays = payments.filter((x) => str(x.d.status) === 'review' || (str(x.d.status) === 'open' && recent(x.d.createdAt, now)))
  const openOrders = orders.filter((o) => !ORDER_CLOSED.includes(str(o.d.status)))
  const openPayouts = payouts.filter((x) => str(x.d.status) !== 'paid')
  const blockers = [
    ahead.length && `${plural(ahead.length, 'booking')} still ahead. Cancel or finish ${ahead.length === 1 ? 'it' : 'them'} first.`,
    refunds.length && `${plural(refunds.length, 'refund')} not settled with the guest yet.`,
    Math.round(owed.owed) !== 0 && `${formatXOF(Math.abs(owed.owed))} ${owed.owed > 0 ? 'still owed to this partner' : 'still owed by this partner'}.`,
    !Math.round(owed.owed) && openPayouts.length && `${plural(openPayouts.length, 'payout')} not finished.`,
    openBills.length && `${plural(openBills.length, 'bill')} waiting to be paid. Cancel ${openBills.length === 1 ? 'it' : 'them'} first.`,
    openPays.length && `${plural(openPays.length, 'website payment')} in progress.`,
    openOrders.length && `${plural(openOrders.length, 'marketplace order')} still open.`,
  ].filter((x): x is string => typeof x === 'string')

  // Kept without the name. Cancelled and unpaid = nothing to keep.
  const keptBookings = bookings.filter((b) => hasMoney(b.d) || !(CANCELLED.includes(str(b.d.status)) || isStub(b.d)))
  const keptBills = bills.filter((b) => Number(b.d.paidTotal) > 0 || b.d.bookingId || str(b.d.status) === 'paid')
  const keptPays = payments.filter((x) => x.d.paidAt || x.d.bookingId || ['paid', 'review'].includes(str(x.d.status)))
  const keptOrders = orders.filter((o) => !['declined', 'cancelled'].includes(str(o.d.status)))
  const anonymise = [...keptBookings, ...keptBills, ...keptPays, ...eventOrders, ...keptOrders, ...reviews]
  const kept = new Set(anonymise.map((r) => r.ref.path))
  const dropped = [...bookings, ...bills, ...payments, ...orders].filter((r) => !kept.has(r.ref.path))
  const paidBookings = list.filter((b) => moneyState(b) === 'kept' && b.bookingTotal > 0)

  // ── agreement ──
  const signoff = (p.signoff ?? null) as Raw | null
  const signed = !!signoff?.signedAt
  const signedAmendments = amendments.filter((a) => a.d.signature)
  const contractDocs: Row[] = [...(contract.exists ? [{ id: contract.id, ref: contract.ref, d: contract.data() as Raw }] : []), ...versions]
  const countersignDocs: Row[] = countersign.exists ? [{ id: countersign.id, ref: countersign.ref, d: countersign.data() as Raw }] : []
  const archive = signed ? [...countersignDocs, ...versions.filter((v) => v.id === str(signoff?.agreementVersion)), ...signedAmendments] : []

  return {
    uid, p, hasPerson: person.exists, personRef: person.ref, email, login, companies, experiences, options, anonymise, dropped, reviews, staff, access, elsewhere,
    forms, keys, pushes, bugs, mails, links, files, contractDocs, countersignDocs, amendments, archive, signoff, signed, signedAmendments, blockers,
    allCompanies, keptBookings, keptBills, paidBookings, records: [...keptPays, ...eventOrders, ...keptOrders, ...ledger, ...payouts], money: ledger.length + payouts.length,
  }
}
type Collected = Awaited<ReturnType<typeof collect>>

function toPlan(c: Collected): DeletionPlan {
  const name = str(c.p.fullName) || str(c.companies[0]?.d.name) || c.email || c.uid
  const menus = c.files.filter((f) => /\.pdf$/i.test(f) || /\/[^/]*menu[^/]*\//i.test(f)).length
  const count = (label: string, n: number) => ({ label, n })
  const names = new Map(c.allCompanies.map((x) => [x.id, str(x.d.name) || 'Unnamed business']))
  const everything = [c.companies, c.experiences, c.options, c.anonymise, c.dropped, c.staff, c.access, c.elsewhere, c.forms, c.keys, c.pushes, c.links, c.contractDocs, c.amendments].flat().map((r) => r.ref.path).sort()
  return {
    uid: c.uid, name, email: c.email, confirmWith: c.email || name,
    print: createHash('sha256').update(JSON.stringify([everything, c.files, c.login.action, c.blockers, c.signed])).digest('hex').slice(0, 16),
    blockers: c.blockers, login: c.login,
    businesses: c.companies.map((b) => ({ id: b.id, name: str(b.d.name) || 'Unnamed business', listings: c.experiences.filter((e) => str(e.d.companyId) === b.id).map((e) => str(e.d.title) || 'Untitled') })),
    goes: [
      count('Photos', c.files.length - menus), count('Menus and PDFs', menus), count('Contract drafts', c.signed ? c.contractDocs.length - c.archive.filter((a) => c.contractDocs.includes(a)).length : c.contractDocs.length),
      count('Unsigned amendments', c.amendments.length - c.signedAmendments.length), count('Upload links', c.links.length), count('Partner form links', c.forms.length),
      count('Team access', new Set(c.staff.map((s) => s.id)).size), count('Assistant keys', c.keys.length), count('Push notifications', c.pushes.length),
      count('Unpaid bookings, bills and payments', c.dropped.length), count('Bug reports', c.bugs.length), count('Email history', c.mails.length),
    ].filter((g) => g.n > 0),
    leavesTeams: [...new Set(c.elsewhere.map((s) => names.get(str(s.d.companyId)) ?? 'Another business'))],
    keeps: [
      c.keptBookings.length && `${plural(c.keptBookings.length, 'booking')}, without the name`,
      c.keptBills.length && `${plural(c.keptBills.length, 'bill')}, without the name`,
      c.records.length && `${plural(c.records.length, 'payment record')}, without the name`,
      c.reviews.length && `${plural(c.reviews.length, 'guest review')}, without the name`,
      c.signed && `The signed agreement${c.signedAmendments.length ? ` and ${plural(c.signedAmendments.length, 'signed amendment')}` : ''}, for the law and the accounts`,
      c.login.action === 'keep' && `The login, because ${c.login.why}`,
    ].filter((x): x is string => typeof x === 'string'),
    paid: { bookings: c.paidBookings.length, total: c.paidBookings.reduce((t, b) => t + b.bookingTotal, 0) },
  }
}

export async function planDeletion(uidRaw: unknown, deps?: DeleteDeps, now = new Date()): Promise<DeletionPlan> {
  const uid = partnerId(uidRaw, 'uid')
  return toPlan(await collect(deps ?? await liveDeps(), uid, now))
}

// ── writing ─────────────────────────────────────────────────────────────────
const NAMES = ['provider', 'providerName', 'companyName', 'business', 'businessName', 'partnerName', 'buyerName']
const TITLES = ['title', 'titleFr', 'experienceTitle', 'exp_title']
const BLANK = ['img', 'image', 'logo', 'location', 'address', 'mapsLink', 'lat', 'lng', 'whatsapp', 'providerWhatsapp', 'providerPhone', 'providerEmail', 'companyPhone', 'partnerEmail', 'partnerPhone', 'pdfUrl']
/** The fields to change on a kept record so that it no longer names the partner. */
export function anonymised(d: Raw, email = ''): Raw {
  const out: Raw = {}
  for (const k of NAMES) if (d[k]) out[k] = FORMER_PARTNER
  for (const k of TITLES) if (d[k]) out[k] = FORMER_LISTING
  for (const k of BLANK) if (d[k] != null && d[k] !== '') out[k] = null
  if (email && str(d.createdBy).toLowerCase() === email) out.createdBy = FORMER_PARTNER
  return out
}

/** A curated list or map without anything that points at a deleted id. */
export function withoutIds<T>(v: T, ids: ReadonlySet<string>): T {
  const points = (x: unknown): boolean => (typeof x === 'string' ? ids.has(x)
    : !!x && typeof x === 'object' && !Array.isArray(x) && ['companyId', 'experienceId', 'id'].some((k) => ids.has(str((x as Raw)[k]))))
  if (Array.isArray(v)) return v.filter((x) => !points(x)).map((x) => withoutIds(x, ids)) as T
  if (!v || typeof v !== 'object' || Object.getPrototypeOf(v) !== Object.prototype) return v
  return Object.fromEntries(Object.entries(v as Raw).filter(([k, x]) => !ids.has(k) && !points(x)).map(([k, x]) => [k, withoutIds(x, ids)])) as T
}

/** A document's subcollections, all the way down, deepest first. */
async function under(ref: Ref): Promise<Ref[]> {
  const out: Ref[] = []
  for (const col of await ref.listCollections()) for (const x of (await col.get()).docs) out.push(...await under(x.ref), x.ref)
  return out
}
async function write(db: Db, ops: ((b: FirebaseFirestore.WriteBatch) => void)[]) {
  for (let i = 0; i < ops.length; i += 400) { const b = db.batch(); ops.slice(i, i + 400).forEach((op) => op(b)); await b.commit() }
}

export async function deletePartner(args: { uid: unknown; confirm: unknown; print: unknown; by: string }, given?: DeleteDeps, now = new Date()) {
  const deps = given ?? await liveDeps(), { db } = deps
  const uid = partnerId(args.uid, 'uid')
  const first = await collect(deps, uid, now), plan = toPlan(first)
  if (str(args.confirm).toLowerCase() !== plan.confirmWith.toLowerCase()) throw new PartnerError(`Type ${plan.confirmWith} to confirm. Nothing was deleted.`)
  if (plan.blockers.length) throw new PartnerError(`Nothing was deleted. ${plan.blockers.join(' ')}`, 409)
  if (str(args.print) !== plan.print) throw new PartnerError('Something changed since you opened this. Nothing was deleted. Close it and look again.', 409)

  // Off sale first, then look once more: a booking made in between stops it.
  const live = first.experiences.filter((e) => e.d.status === 'published' || e.d.active === true)
  await write(db, live.map((e) => (b) => b.update(e.ref, { status: 'unpublished', active: false, updatedAt: now })))
  const c = await collect(deps, uid, now)
  if (c.blockers.length) throw new PartnerError(`Its listings are now unpublished, but nothing was deleted. ${c.blockers.join(' ')}`, 409)

  // 1. Keep what the law and the accounts need, before anything goes.
  const kept = db.collection('deleted_partners').doc(uid)
  await write(db, [
    (b) => b.set(kept, {
      uid, deletedAt: now, deletedBy: args.by, businesses: Object.fromEntries(c.companies.map((x) => [x.id, str(x.d.legalName) || str(x.d.name)])),
      ...(c.signed ? { signoff: c.signoff, contact: str(c.p.fullName) } : {}),
    }, { merge: true }),
    ...c.archive.map((r) => (b: FirebaseFirestore.WriteBatch) => b.set(kept.collection('records').doc(r.ref.path.replace(/\//g, '__')), { from: r.ref.path, data: r.d })),
    // 2. Take the name off what stays.
    ...c.anonymise.map((r) => [r.ref, anonymised(r.d, c.email)] as const).filter(([, x]) => Object.keys(x).length)
      .map(([ref, x]) => (b: FirebaseFirestore.WriteBatch) => b.update(ref, x)),
  ])

  // 3. Nothing may still point at these: curated lists, sister businesses.
  const ids = new Set([...c.companies, ...c.experiences].map((r) => r.id))
  const curated = [...['featured', 'handpicked', 'newOnPalmera', 'ordering', 'rewards_partners'].map((x) => db.collection('config').doc(x)), db.collection('admin_settings').doc('placements')]
  for (const ref of ids.size ? curated : []) await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()
    if (!d) return
    const next = withoutIds(d, ids)
    if (JSON.stringify(next) !== JSON.stringify(d)) tx.set(ref, next)
  })
  const linked = c.allCompanies.filter((x) => !ids.has(x.id) && Array.isArray(x.d.linkedCompanyIds) && x.d.linkedCompanyIds.some((i) => ids.has(String(i))))
  await write(db, linked.map((x) => (b) => b.update(x.ref, { linkedCompanyIds: (x.d.linkedCompanyIds as string[]).filter((i) => !ids.has(i)) })))

  // 4. Files, then the documents, the businesses after what hangs off them.
  for (let i = 0; i < c.files.length; i += 20) await Promise.all(c.files.slice(i, i + 20).map((f) => deps.files.remove(f)))
  const loose = [c.dropped, c.staff, c.access, c.elsewhere, c.forms, c.keys, c.pushes, c.bugs, c.mails, c.links, c.amendments, c.contractDocs, c.countersignDocs].flat().map((r) => r.ref)
  const owned = [...c.experiences, ...c.companies].map((r) => r.ref)
  const nested = (await Promise.all([...owned, c.personRef].map(under))).flat()
  await write(db, [...new Map([...loose, ...nested, ...owned].map((r) => [r.path, r])).values()].map((r) => (b) => b.delete(r)))

  // 5. The login. Deleting the app profile makes the app's server clear the
  //    member's phone index and handle as well.
  if (c.login.action === 'delete') {
    const profile = db.collection('profiles').doc(uid)
    await deps.auth.deleteUser(uid).catch((e) => { if ((e as { code?: string }).code !== 'auth/user-not-found') throw e })
    await write(db, [...await under(profile), profile].map((r) => (b) => b.delete(r)))
  }
  // The partner record goes last, so a run that failed half way can be run again.
  await write(db, [(b) => b.delete(c.personRef)])
  await db.collection('admin_actions').add({
    kind: 'partner_deleted', by: args.by, at: now, targetUid: uid, login: c.login.action, businesses: c.companies.length, listings: c.experiences.length,
    files: c.files.length, bookingsKept: c.keptBookings.length, agreementKept: c.signed,
  })
  return { deleted: true as const, login: c.login.action, businesses: c.companies.length, listings: c.experiences.length }
}
