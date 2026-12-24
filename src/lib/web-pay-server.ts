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
import { MIN_XOF, WebPayError, cleanBuyer, priceCart, usdMinor, webGroups, type Buyer, type PricedLine, type WebGroup } from '@/lib/web-pay'
import { toWebEvent } from '@/lib/web-events'

type Doc = FirebaseFirestore.DocumentData
const SITE = 'https://www.palmeraexp.com'
const PAY = 'web_payments'
const HOLD_MS = 35 * 60_000
export const LINK_HOURS = [24, 48, 168] as const
const notFound = () => new WebPayError('This link is not valid.', 404, 'Ce lien n’est pas valide.')

export async function webPayLive(): Promise<boolean> { return (await adminDb().collection('config').doc('features').get()).data()?.webPay === true }
export async function setWebPayLive(on: boolean, by: string): Promise<boolean> {
  await adminDb().collection('config').doc('features').set({ webPay: on }, { merge: true })
  await adminDb().collection('admin_actions').add({ kind: 'web_pay_set', by, on, at: new Date() })
  return on
}
const needLive = async () => { if (!(await webPayLive())) throw new WebPayError('Paying on the web is not open yet.', 409, 'Le paiement en ligne n’est pas encore ouvert.') }

// ── A bill's pay link ───────────────────────────────────────────────────────
export type LinkState = 'waiting' | 'paid' | 'expired' | 'cancelled'
export function linkState(d: Doc, now = Date.now()): LinkState | null {
  const w = d.webLink; if (!w?.token) return null
  if (w.paidAt) return 'paid'
  if (d.status === 'cancelled' || w.cancelledAt) return 'cancelled'
  return (w.expiresAt?.toMillis?.() ?? 0) < now ? 'expired' : 'waiting'
}
/** Make, or renew, the link of a bill. Same link again while it is good. */
export async function makeBillLink(billId: string, by: string, hours: unknown): Promise<void> {
  await needLive()
  const h = LINK_HOURS.find((x) => x === Number(hours)) ?? 48
  const ref = adminDb().collection('bills').doc(billId)
  await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()
    if (!d) throw new WebPayError('that bill does not exist', 404)
    if (d.status !== 'draft') throw new WebPayError(d.status === 'paid' ? 'this bill is already paid' : d.status === 'cancelled' ? 'a cancelled bill has no link' : 'this bill was sent in the app, so it is paid there')
    if (d.instalments?.length) throw new WebPayError('a link is paid in one go: set the payment to "in full" first')
    if (!(Number(d.total) >= MIN_XOF)) throw new WebPayError(`a card payment needs at least ${MIN_XOF} XOF`)
    const token = linkState(d) === 'waiting' ? d.webLink.token : randomBytes(18).toString('base64url')
    tx.update(ref, { webLink: { ...(token === d.webLink?.token ? d.webLink : {}), token, createdBy: by, expiresAt: new Date(Date.now() + h * 3600_000) }, updatedAt: FieldValue.serverTimestamp() })
  })
}
/** Before a bill changes or is cancelled: close the payment page someone may
 *  have open, and refuse if they have just paid. */
export async function releaseBill(billId: string): Promise<void> {
  const d = (await adminDb().collection('bills').doc(billId).get()).data()
  const id = d?.webLink?.paymentId as string | undefined
  if (id && !d!.webLink.paidAt && (await closePayment(id)) === 'paid') throw new WebPayError('this bill has just been paid')
}

async function billByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) throw notFound()
  const snap = await adminDb().collection('bills').where('webLink.token', '==', token).limit(1).get()
  if (snap.empty) throw notFound()
  return { id: snap.docs[0].id, ref: snap.docs[0].ref, d: snap.docs[0].data() }
}
export interface BillPage { state: LinkState; business: string; logo: string | null; title: string; number: string; note: string; startDate: string | null; endDate: string | null; lines: { description: string; qty: number; amount: number }[]; total: number; tier: string | null; paymentId: string | null }
export async function billPage(token: string): Promise<BillPage> {
  const { d } = await billByToken(token)
  const db = adminDb()
  const [co, ex] = await Promise.all([db.collection('companies').doc(String(d.companyId)).get(), d.experienceId ? db.collection('experiences').doc(String(d.experienceId)).get() : null])
  return { state: linkState(d)!, business: String(d.companyName || ''), logo: co.data()?.logo || null, title: String(d.title || ''), number: String(d.number || ''), note: String(d.note || ''), startDate: d.startDate ?? null, endDate: d.endDate ?? null,
    lines: (d.lines || []).map((l: Doc) => ({ description: String(l.description), qty: Number(l.qty) || 1, amount: (Number(l.unitPrice) || 0) * (Number(l.qty) || 1) })), total: Number(d.total) || 0, tier: ex?.data()?.cancellationPolicy?.tier ?? null, paymentId: d.webLink?.paidAt ? d.webLink.paymentId : null }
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
interface NewPayment { kind: 'bill' | 'event'; billId?: string; experienceId: string | null; companyId: string; providerId: string; title: string; business: string; lines: PricedLine[]; guests: number; totalXof: number; back: string; ageConfirmed?: number | null }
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
  const { id: billId, ref } = await billByToken(token)
  const paymentId = newId()
  // One payment page at a time: the second person waits for the first.
  const prev = await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data()!, st = linkState(d)
    if (st === 'paid' || d.status !== 'draft') throw new WebPayError('This bill is already paid.', 409, 'Cette facture est déjà payée.')
    if (st !== 'waiting') throw new WebPayError('This link has expired. Ask for a new one.', 410, 'Ce lien a expiré. Demandez-en un nouveau.')
    if ((d.webLink.startingAt?.toMillis?.() ?? 0) > Date.now() - 20_000) throw new WebPayError('A payment is already starting. Wait a few seconds.', 409, 'Un paiement est déjà en cours. Patientez quelques secondes.')
    tx.update(ref, { 'webLink.startingAt': new Date() })
    return (d.webLink.paymentId as string | undefined) ?? null
  })
  try {
    if (prev && (await closePayment(prev)) === 'paid') throw new WebPayError('This bill is already paid.', 409, 'Cette facture est déjà payée.')
    // Read again after closing: the bill may have been edited meanwhile.
    const d = (await ref.get()).data()!
    if (linkState(d) !== 'waiting') throw new WebPayError('This link has changed. Refresh the page.', 409, 'Ce lien a changé. Actualisez la page.')
    await ref.update({ 'webLink.paymentId': paymentId })
    return await openPayment({ kind: 'bill', billId, experienceId: d.experienceId || null, companyId: String(d.companyId), providerId: String(d.providerId), title: String(d.title), business: String(d.companyName || ''), guests: Math.max(1, Number(d.guests) || 1), totalXof: Number(d.total),
      lines: (d.lines || []).map((l: Doc) => ({ optionId: '', groupId: '', name: String(l.description), price: Number(l.unitPrice) || 0, quantity: Number(l.qty) || 1 })), back: `/pay/${token}` }, buyer, lang, paymentId)
  } finally { await ref.update({ 'webLink.startingAt': null }).catch(() => {}) }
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
    const why = s.id !== p.sessionId ? 'another payment page' : s.amount_total !== p.unitAmount || s.currency !== 'usd' ? 'amount does not match'
      : p.kind === 'bill' && (!b || b.status !== 'draft' || b.webLink?.paidAt) ? 'the bill was already paid, cancelled or sent' : p.kind === 'bill' && Number(b!.total) !== p.totalXof ? 'the bill changed' : ''
    if (why) { tx.update(ref, { status: 'review', why, paymentIntentId: pi, paidAt: new Date() }); return { status: 'review', fresh: true, why } }
    const bookingId = `bk-${randomBytes(5).toString('hex').toUpperCase()}`
    tx.create(db.collection('bookings').doc(bookingId), webBooking({ ...p, id }, { bill: b, listing: ex?.data() ?? null, company: co.data() ?? {}, settings: admin.data() ?? null, sessionId: s.id, paymentIntentId: pi, now: new Date() }))
    tx.update(ref, { status: 'paid', paymentIntentId: pi, bookingId, paidAt: new Date() })
    if (bill) tx.update(bill, { status: 'paid', paidTotal: p.totalXof, bookingId, 'webLink.paidAt': new Date(), 'webLink.paymentId': id, 'webLink.guest': { name: `${p.buyer.firstName} ${p.buyer.lastName}`, phone: p.buyer.phone, email: p.buyer.email }, updatedAt: FieldValue.serverTimestamp() })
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
