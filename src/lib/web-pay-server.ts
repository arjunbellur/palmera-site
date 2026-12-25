// Web payments, server side. The order of things, which is what keeps it safe:
//   1. our server prices it and records a `web_payments/{id}` ("open");
//   2. Stripe's own page takes the card: no card number ever reaches us;
//   3. only when Stripe says it is paid is the booking written, once, in the
//      shape the app's server expects from the web (`source: "web"`, no
//      `customerId`), so alerts, commission, door and refunds work as usual.
// Money that arrives and cannot be booked is never dropped: it is marked
// "review" and Palmera is told. No client rule on these collections.
import { randomBytes } from 'crypto'
import type Stripe from 'stripe'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { stripeClient } from '@/lib/marketplace-server'
import { rateFor } from '@/lib/commission'
import { DEFAULT_COMMISSION_RATE } from '@/lib/money'
import { MIN_XOF, WebPayError, billShares, cleanBuyer, priceCart, usdMinor, webGroups, type Buyer, type PricedLine, type WebGroup } from '@/lib/web-pay'
import { toWebEvent } from '@/lib/web-events'

type Doc = FirebaseFirestore.DocumentData
const SITE = 'https://www.palmeraexp.com'
const PAY = 'web_payments'
const HOLD_MS = 35 * 60_000
const notFound = () => new WebPayError('This link is not valid.', 404, 'Ce lien n’est pas valide.')

export async function webPayLive(): Promise<boolean> { return (await adminDb().collection('config').doc('features').get()).data()?.webPay === true }
export async function setWebPayLive(on: boolean, by: string): Promise<boolean> {
  await adminDb().collection('config').doc('features').set({ webPay: on }, { merge: true })
  await adminDb().collection('admin_actions').add({ kind: 'web_pay_set', by, on, at: new Date() })
  return on
}
const needLive = async () => { if (!(await webPayLive())) throw new WebPayError('Paying on the web is not open yet.', 409, 'Le paiement en ligne n’est pas encore ouvert.') }

// ── A bill's pay links ──────────────────────────────────────────────────────
// One person on the bill (or nobody named): one link for all of it, in
// `webLink`. Several: one link each for their own share, in
// `webLink.people[payerId]`. A link works until it is paid or the bill is
// cancelled. While only some have paid, the stored status stays "draft", so
// the app never collects the rest a second time.
export type LinkState = 'waiting' | 'paid' | 'expired' | 'cancelled'
/** One link: where it is kept, what it asks for. `payerId` null = the whole bill. */
interface Slot { payerId: string | null; path: string; w: Doc; amount: number; name: string; lines: PricedLine[] }
const priced = (name: string, price: number, quantity: number): PricedLine => ({ optionId: '', groupId: '', name, price, quantity })
export function billSlots(d: Doc): Slot[] {
  const w = d.webLink as Doc | undefined
  if (!w) return []
  if (w.people) return (billShares(d) ?? []).filter((s) => w.people[s.payerId]?.token).map((s) => ({ payerId: s.payerId, path: `webLink.people.${s.payerId}`, w: w.people[s.payerId], amount: s.amount, name: s.name, lines: s.lines.map((l) => priced(l.name, l.price, l.quantity)) }))
  return w.token ? [{ payerId: null, path: 'webLink', w, amount: Number(d.total) || 0, name: '', lines: (d.lines || []).map((l: Doc) => priced(String(l.description), Number(l.unitPrice) || 0, Number(l.qty) || 1)) }] : []
}
export function slotState(d: Doc, w: Doc, now = Date.now()): LinkState {
  if (w.paidAt) return 'paid'
  if (d.status === 'cancelled' || d.webLink?.cancelledAt) return 'cancelled'
  const until = w.expiresAt?.toMillis?.() ?? null // only links made before Dec 25 have an end
  return until !== null && until < now ? 'expired' : 'waiting'
}
/** The bill's links taken together: paid once every one of them is. */
export function linkState(d: Doc, now = Date.now()): LinkState | null {
  const all = billSlots(d).map((s) => slotState(d, s.w, now))
  return all.length ? all.find((x) => x !== 'paid') ?? 'paid' : null
}
const newToken = () => randomBytes(18).toString('base64url')

/** Make the links of a bill. A link already out stays the same while it is good. */
export async function makeBillLink(billId: string, by: string): Promise<void> { await needLive(); await linkBill(billId, by) }
async function linkBill(billId: string, by: string): Promise<void> {
  const ref = adminDb().collection('bills').doc(billId)
  await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()
    if (!d) throw new WebPayError('that bill does not exist', 404)
    if (d.status !== 'draft') throw new WebPayError(d.status === 'paid' ? 'this bill is already paid' : d.status === 'cancelled' ? 'a cancelled bill has no link' : 'this bill was sent in the app, so it is paid there')
    if (Number(d.paidTotal) > 0) throw new WebPayError('someone has already paid on this bill, so its links stay as they are')
    if (d.instalments?.length) throw new WebPayError('a link is paid in one go: set the payment to "in full" first')
    const shares = billShares(d), old = (d.webLink ?? {}) as Doc
    const keep = (w: Doc | undefined): Doc => (w?.token && slotState(d, w) === 'waiting' ? { ...w, expiresAt: null } : { token: newToken() })
    if (!shares) {
      if (!(Number(d.total) >= MIN_XOF)) throw new WebPayError(`a card payment needs at least ${MIN_XOF} XOF`)
      const { people: _people, ...one } = old
      void _people
      tx.update(ref, { webLink: { ...keep(one), createdBy: by }, webTokens: [], updatedAt: FieldValue.serverTimestamp() })
      return
    }
    if (!shares.length) throw new WebPayError('add at least one line with a price first')
    const small = shares.find((s) => s.amount < MIN_XOF)
    if (small) throw new WebPayError(`a card payment needs at least ${MIN_XOF} XOF: ${small.name} has ${small.amount}`)
    const people = Object.fromEntries(shares.map((s) => [s.payerId, keep(old.people?.[s.payerId])]))
    tx.update(ref, { webLink: { people, createdBy: by }, webTokens: Object.values(people).map((w) => w.token), updatedAt: FieldValue.serverTimestamp() })
  })
}
/** After a bill with links changed: the same people keep their link, new ones
 *  get one. If it can no longer be paid by link, the links close. */
export async function relinkBill(billId: string, by: string): Promise<void> {
  try { await linkBill(billId, by) } catch (e) { if (!(e instanceof WebPayError)) throw e; await adminDb().collection('bills').doc(billId).update({ 'webLink.cancelledAt': new Date() }) }
}
/** Before a bill changes, is sent in the app or is cancelled: close the
 *  payment pages people may have open, and refuse if someone has just paid. */
export async function releaseBill(billId: string): Promise<void> {
  const d = (await adminDb().collection('bills').doc(billId).get()).data()
  const w = d?.webLink as Doc | undefined
  const open = [w, ...Object.values((w?.people ?? {}) as Record<string, Doc>)].flatMap((x) => (x?.paymentId && !x.paidAt ? [String(x.paymentId)] : []))
  const ends = await Promise.all(open.map(closePayment))
  if (ends.includes('paid')) throw new WebPayError('this bill has just been paid')
}

async function billByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) throw notFound()
  const bills = adminDb().collection('bills')
  const [one, many] = await Promise.all([bills.where('webLink.token', '==', token).limit(1).get(), bills.where('webTokens', 'array-contains', token).limit(1).get()])
  const snap = one.docs[0] ?? many.docs[0]
  const slot = snap && billSlots(snap.data()).find((s) => s.w.token === token)
  if (!snap || !slot) throw notFound()
  return { id: snap.id, ref: snap.ref, d: snap.data(), slot }
}
export interface BillPage { state: LinkState; business: string; logo: string | null; title: string; number: string; note: string; person: string; startDate: string | null; endDate: string | null; lines: { description: string; qty: number; amount: number }[]; total: number; tier: string | null; paymentId: string | null }
export async function billPage(token: string): Promise<BillPage> {
  const { d, slot } = await billByToken(token)
  const db = adminDb()
  const [co, ex] = await Promise.all([db.collection('companies').doc(String(d.companyId)).get(), d.experienceId ? db.collection('experiences').doc(String(d.experienceId)).get() : null])
  return { state: slotState(d, slot.w), business: String(d.companyName || ''), logo: co.data()?.logo || null, title: String(d.title || ''), number: String(d.number || ''), note: String(d.note || ''), person: slot.name, startDate: d.startDate ?? null, endDate: d.endDate ?? null,
    lines: slot.lines.map((l) => ({ description: l.name, qty: l.quantity, amount: l.price * l.quantity })), total: slot.amount, tier: ex?.data()?.cancellationPolicy?.tier ?? null, paymentId: slot.w.paidAt ? slot.w.paymentId : null }
}

// ── An event ────────────────────────────────────────────────────────────────
async function eventNow(experienceId: string) {
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(experienceId)) throw notFound()
  const db = adminDb(), ref = db.collection('experiences').doc(experienceId), now = Date.now()
  const [snap, opts, bks, open] = await Promise.all([ref.get(), ref.collection('options').get(), db.collection('bookings').where('experienceId', '==', experienceId).get(), db.collection(PAY).where('experienceId', '==', experienceId).get()])
  const e = snap.data()
  if (!e || e.confirmationType === 'provider_confirmed' || !toWebEvent(experienceId, e, [], now)) throw new WebPayError('This event is not on sale here.', 404, 'Cet événement n’est pas en vente ici.')
  const sold: Record<string, number> = {}
  const count = (lines: unknown) => { for (const s of (Array.isArray(lines) ? lines : []) as Doc[]) if (s?.optionId) sold[s.optionId] = (sold[s.optionId] || 0) + (Number(s.quantity) || 1) }
  for (const b of bks.docs) if (['pending', 'confirmed', 'completed', 'no_show'].includes(b.data().status)) count(b.data().selections)
  // Someone is on the payment page right now: their seats are held.
  for (const p of open.docs) if (p.data().status === 'open' && (p.data().createdAt?.toMillis?.() ?? 0) > now - HOLD_MS) count(p.data().lines)
  return { e, options: opts.docs.map((o) => ({ id: o.id, o: o.data() })), sold, now }
}
export interface EventPage { groups: WebGroup[]; base: number; perPerson: boolean; minAge: number | null; tier: string | null }
export async function eventCheckout(experienceId: string): Promise<EventPage | null> {
  if (!(await webPayLive())) return null
  try { const { e, options, sold, now } = await eventNow(experienceId); return { groups: webGroups(e, options, sold, now), base: e.mode === 'reservation' ? 0 : Math.max(0, Number(e.price) || 0), perPerson: e.priceUnit === 'per_person', minAge: Number(e.minAge) > 0 ? Number(e.minAge) : null, tier: e.cancellationPolicy?.tier ?? null } }
  catch (err) { if (err instanceof WebPayError) return null; throw err }
}

// ── Starting a payment ──────────────────────────────────────────────────────
interface NewPayment { kind: 'bill' | 'event'; billId?: string; /** Whose share of the bill. Null = all of it. */ payerId?: string | null; experienceId: string | null; companyId: string; providerId: string; title: string; business: string; lines: PricedLine[]; guests: number; totalXof: number; back: string; ageConfirmed?: number | null }
async function openPayment(p: NewPayment, buyer: Buyer, lang: 'fr' | 'en', id: string): Promise<string> {
  if (p.totalXof < MIN_XOF) throw new WebPayError(`A card payment needs at least ${MIN_XOF} XOF.`, 400, `Un paiement par carte est possible à partir de ${MIN_XOF} FCFA.`)
  const stripe = stripeClient(), ref = adminDb().collection(PAY).doc(id), unitAmount = usdMinor(p.totalXof)
  const { back, ...rec } = p
  await ref.set({ ...rec, buyer, lang, unitAmount, currency: 'usd', status: 'open', sessionId: null, createdAt: new Date() })
  try {
    const s = await stripe.checkout.sessions.create({
      mode: 'payment', payment_method_types: ['card'], locale: lang,
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: unitAmount, product_data: { name: `${p.title} · ${p.business}`.slice(0, 200) } } }],
      success_url: `${SITE}/pay/done/${id}`, cancel_url: `${SITE}${back}`, expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      metadata: { kind: 'web_pay', paymentId: id }, payment_intent_data: { metadata: { kind: 'web_pay', paymentId: id } },
    }, { idempotencyKey: `web_pay_${id}` })
    // A test key in production would "take" money that never moves.
    if (process.env.VERCEL_ENV === 'production' && !s.livemode) throw new Error('stripe is in test mode')
    await ref.update({ sessionId: s.id, livemode: s.livemode })
    return s.url!
  } catch (e) {
    await ref.update({ status: 'failed' }).catch(() => {})
    console.error('web pay start failed', id, (e as Error).message)
    throw new WebPayError('The payment page could not open. Please try again.', 502, 'La page de paiement n’a pas pu s’ouvrir. Réessayez.')
  }
}
const newId = () => randomBytes(18).toString('base64url')

export async function startBill(token: string, rawBuyer: unknown, lang: 'fr' | 'en'): Promise<string> {
  await needLive()
  const buyer = cleanBuyer(rawBuyer)
  const { id: billId, ref, slot: { path } } = await billByToken(token)
  const paymentId = newId()
  const mine = (d: Doc) => { const s = billSlots(d).find((x) => x.w.token === token); if (!s) throw new WebPayError('This link has changed. Refresh the page.', 409, 'Ce lien a changé. Actualisez la page.'); return s }
  // One payment page at a time per link: the second person waits for the first.
  const prev = await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()!, { w } = mine(d), st = slotState(d, w)
    if (st === 'cancelled') throw new WebPayError('This bill was cancelled.', 410, 'Cette facture a été annulée.')
    if (st === 'paid' || d.status !== 'draft') throw new WebPayError('This bill is already paid.', 409, 'Cette facture est déjà payée.')
    if (st !== 'waiting') throw new WebPayError('This link has expired. Ask for a new one.', 410, 'Ce lien a expiré. Demandez-en un nouveau.')
    if ((w.startingAt?.toMillis?.() ?? 0) > Date.now() - 20_000) throw new WebPayError('A payment is already starting. Wait a few seconds.', 409, 'Un paiement est déjà en cours. Patientez quelques secondes.')
    tx.update(ref, { [`${path}.startingAt`]: new Date() })
    return (w.paymentId as string | undefined) ?? null
  })
  try {
    if (prev && (await closePayment(prev)) === 'paid') throw new WebPayError('This bill is already paid.', 409, 'Cette facture est déjà payée.')
    // Read again after closing: the bill may have been edited meanwhile.
    const { d, s } = await adminDb().runTransaction(async (tx) => {
      const d = (await tx.get(ref)).data()!, s = mine(d)
      if (d.status !== 'draft' || slotState(d, s.w) !== 'waiting') throw new WebPayError('This link has changed. Refresh the page.', 409, 'Ce lien a changé. Actualisez la page.')
      tx.update(ref, { [`${path}.paymentId`]: paymentId })
      return { d, s }
    })
    return await openPayment({ kind: 'bill', billId, payerId: s.payerId, experienceId: d.experienceId || null, companyId: String(d.companyId), providerId: String(d.providerId), title: String(d.title), business: String(d.companyName || ''), guests: s.payerId ? 1 : Math.max(1, Number(d.guests) || 1), totalXof: s.amount, lines: s.lines, back: `/pay/${token}` }, buyer, lang, paymentId)
  } finally {
    // Never bring back a link that an edit has just removed.
    await adminDb().runTransaction(async (tx) => { const d = (await tx.get(ref)).data(); if (d && billSlots(d).some((x) => x.w.token === token)) tx.update(ref, { [`${path}.startingAt`]: null }) }).catch(() => {})
  }
}

export async function startEvent(input: { experienceId: string; items: unknown; buyer: unknown; ageConfirmed?: unknown; lang: 'fr' | 'en' }): Promise<string> {
  await needLive()
  const buyer = cleanBuyer(input.buyer)
  const { e, options, sold, now } = await eventNow(input.experienceId)
  const cart = priceCart(e, options, input.items, sold, now)
  const minAge = Number(e.minAge) > 0 ? Number(e.minAge) : null
  if (minAge && input.ageConfirmed !== true) throw new WebPayError(`Confirm that everyone is ${minAge} or older.`, 400, `Confirmez que tout le monde a au moins ${minAge} ans.`)
  // A burst of attempts from one phone would hold every seat.
  const mine = await adminDb().collection(PAY).where('buyer.phone', '==', buyer.phone).get()
  const recent = mine.docs.filter((d) => d.data().status === 'open' && (d.data().createdAt?.toMillis?.() ?? 0) > now - HOLD_MS)
  for (const d of recent) if (d.data().experienceId === input.experienceId) await closePayment(d.id)
  if (recent.length >= 6) throw new WebPayError('Too many attempts. Try again in half an hour.', 429, 'Trop d’essais. Réessayez dans une demi-heure.')
  return openPayment({ kind: 'event', experienceId: input.experienceId, companyId: String(e.companyId), providerId: String(e.providerId), title: String(e.title), business: String(e.provider || ''), lines: cart.lines, guests: cart.guests, totalXof: cart.total, ageConfirmed: minAge, back: `/events/${input.experienceId}` }, buyer, input.lang, newId())
}

// ── Settling ────────────────────────────────────────────────────────────────
type Status = 'open' | 'paid' | 'review' | 'expired' | 'failed'
/** Ask Stripe where a payment stands, and settle it if the money is in. */
export async function refreshPayment(id: string): Promise<Doc | null> {
  if (!/^[A-Za-z0-9_-]{24}$/.test(id)) return null
  const ref = adminDb().collection(PAY).doc(id)
  const p = (await ref.get()).data()
  if (!p) return null
  if (p.status === 'open' && p.sessionId) await settle(id, await stripeClient().checkout.sessions.retrieve(p.sessionId))
  return (await ref.get()).data() ?? null
}
/** Close an unpaid payment page. 'paid' when the money beat us to it. */
async function closePayment(id: string): Promise<'closed' | 'paid'> {
  const p = await refreshPayment(id)
  if (!p) return 'closed'
  if (p.status === 'paid' || p.status === 'review') return 'paid'
  if (p.status === 'open' && p.sessionId) {
    try { await stripeClient().checkout.sessions.expire(p.sessionId) }
    catch { const again = await refreshPayment(id); if (again?.status === 'paid' || again?.status === 'review') return 'paid' }
  }
  await adminDb().runTransaction(async (tx) => { const r = adminDb().collection(PAY).doc(id); if ((await tx.get(r)).data()?.status === 'open') tx.update(r, { status: 'expired' }) })
  return 'closed'
}

export async function settle(id: string, s: Pick<Stripe.Checkout.Session, 'id' | 'status' | 'payment_status' | 'amount_total' | 'currency' | 'livemode' | 'payment_intent'>): Promise<Status> {
  const db = adminDb(), ref = db.collection(PAY).doc(id)
  if (s.payment_status !== 'paid') {
    if (s.status === 'expired') await db.runTransaction(async (tx) => { if ((await tx.get(ref)).data()?.status === 'open') tx.update(ref, { status: 'expired' }) })
    return s.status === 'expired' ? 'expired' : 'open'
  }
  const first = (await ref.get()).data()
  if (!first) { console.error('web pay: paid but unknown', id, s.id); return 'review' }
  const [co, admin, ex] = await Promise.all([db.collection('companies').doc(first.companyId).get(), db.collection('companies').doc(first.companyId).collection('private').doc('admin').get(), first.experienceId ? db.collection('experiences').doc(first.experienceId).get() : null])
  const out = await db.runTransaction(async (tx): Promise<{ status: Status; fresh: boolean; why?: string }> => {
    const p = (await tx.get(ref)).data()!
    if (p.status === 'paid' || p.status === 'review') return { status: p.status, fresh: false }
    const bill = p.kind === 'bill' ? db.collection('bills').doc(p.billId) : null
    const b = bill ? (await tx.get(bill)).data() : null
    const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null
    const slot = b ? billSlots(b).find((x) => x.payerId === (p.payerId ?? null)) : null
    const why = s.id !== p.sessionId ? 'another payment page' : s.amount_total !== p.unitAmount || s.currency !== 'usd' ? 'amount does not match'
      : p.kind === 'bill' && (!b || b.status !== 'draft' || slot?.w.paidAt) ? 'the bill was already paid, cancelled or sent' : p.kind === 'bill' && slot?.amount !== p.totalXof ? 'the bill changed' : ''
    if (why) { tx.update(ref, { status: 'review', why, paymentIntentId: pi, paidAt: new Date() }); return { status: 'review', fresh: true, why } }
    const bookingId = `bk-${randomBytes(5).toString('hex').toUpperCase()}`
    tx.create(db.collection('bookings').doc(bookingId), webBooking({ ...p, id }, { bill: b, listing: ex?.data() ?? null, company: co.data() ?? {}, settings: admin.data() ?? null, sessionId: s.id, paymentIntentId: pi, now: new Date() }))
    tx.update(ref, { status: 'paid', paymentIntentId: pi, bookingId, paidAt: new Date() })
    if (bill) {
      const paidTotal = (Number(b!.paidTotal) || 0) + p.totalXof
      tx.update(bill, { ...(paidTotal >= Number(b!.total) ? { status: 'paid' } : {}), paidTotal, bookingId, bookingIds: FieldValue.arrayUnion(bookingId), [`${slot!.path}.paidAt`]: new Date(), [`${slot!.path}.paymentId`]: id, [`${slot!.path}.guest`]: { name: `${p.buyer.firstName} ${p.buyer.lastName}`, phone: p.buyer.phone, email: p.buyer.email }, updatedAt: FieldValue.serverTimestamp() })
    }
    return { status: 'paid', fresh: true }
  })
  if (out.fresh) await tell(id, out.status, out.why).catch((e) => console.error('web pay: message failed', id, e))
  return out.status
}

/** The booking a web payment becomes. */
export function webBooking(p: Doc, x: { bill: Doc | null | undefined; listing: Doc | null; company: Doc; settings: Doc | null; sessionId: string; paymentIntentId: string | null; now: Date }): Doc {
  const set = rateFor(x.settings, String(p.experienceId || '')) ?? { rate: DEFAULT_COMMISSION_RATE, source: 'default' }
  const commissionAmount = Math.round(p.totalXof * set.rate)
  const from = x.bill?.startDate as string | undefined, to = x.bill?.endDate as string | undefined
  const nights = from && to ? Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400_000)) : 1
  const scheduledFor = p.kind === 'event' ? x.listing?.eventDate ?? x.now : from ? new Date(`${from}T${/^\d\d:\d\d$/.test(String(x.listing?.checkInTime)) ? x.listing!.checkInTime : '12:00'}:00Z`) : x.now
  return {
    experienceId: p.experienceId || null, companyId: p.companyId, providerId: p.providerId,
    // No account yet: the app's server attaches the booking when this phone or email signs up.
    customerId: null, source: 'web', webPaymentId: p.id ?? null, ...(p.billId ? { billId: p.billId } : {}),
    customerName: `${p.buyer.firstName} ${p.buyer.lastName}`, customerPhone: p.buyer.phone, customerEmail: p.buyer.email, lang: p.lang, newsOk: p.buyer.newsOk === true,
    guestCount: p.guests, nights, scheduledFor, title: p.title, provider: p.business, mode: 'paid', priceUnit: 'flat', currency: 'XOF', confirmationType: 'instant', basePrice: null,
    cancellationPolicy: { tier: x.listing?.cancellationPolicy?.tier || 'non_refundable', customNotes: x.listing?.cancellationPolicy?.customNotes ?? null, policyVersion: 'v1' },
    selections: p.lines, bookingTotal: p.totalXof, commissionRate: set.rate, commissionAmount, payoutAmount: p.totalXof - commissionAmount, commissionSet: { rate: set.rate, source: set.source, at: x.now },
    ...(p.ageConfirmed ? { ageConfirmed: p.ageConfirmed } : {}), payersCount: 1, paidCount: 1, paymentStatus: 'paid',
    payment: { provider: 'stripe', method: 'card', sessionId: x.sessionId, ...(x.paymentIntentId ? { paymentIntentId: x.paymentIntentId } : {}), status: 'completed', amountMinor: p.unitAmount, currency: 'usd', updatedAt: x.now },
    status: 'confirmed', createdAt: x.now, updatedAt: x.now, confirmedAt: x.now, cancelledAt: null,
  }
}

async function tell(id: string, status: Status, why?: string) {
  const { sendEmail } = await import('@/lib/email')
  const { ADMIN_EMAILS } = await import('@/lib/admin')
  const db = adminDb(), ref = db.collection(PAY).doc(id), p = (await ref.get()).data()!
  if (status === 'review') {
    await db.collection('admin_actions').add({ kind: 'web_payment_review', paymentId: id, why, at: new Date() })
    for (const to of ADMIN_EMAILS) await sendEmail({ to, subject: `Web payment to check: ${p.totalXof} XOF`, html: `<p>A card payment arrived that could not be turned into a booking: ${why}.</p><p>Refund it in Stripe or contact the guest. Payment ${id}.</p>` })
    return
  }
  const { webReceipt } = await import('@/lib/email-templates')
  const b = (await db.collection('bookings').doc(p.bookingId).get()).data()!
  const mail = webReceipt({ id: p.bookingId, b, companyName: p.business, lang: p.lang }, `${SITE}/pay/done/${id}`)
  await sendEmail({ to: p.buyer.email, subject: mail.subject, html: mail.html })
  await ref.update({ receiptSentAt: new Date() })
}
