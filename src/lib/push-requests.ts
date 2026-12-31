// Push messages asked for from the dashboard. The dashboard cannot send a
// push: device tokens and the sender live in the app's server. So a request
// is written to `push_requests/{id}` with status "queued", and the app's
// server sends it and writes back `status`, `sentAt`, `sentCount`.
// No client rule: Admin SDK only.
//
// Audiences:
//   all                 every member (admin only)
//   city:<market id>    members whose city is that market (admin only)
//   guests              members who booked with this business
//   followers           members who follow this business (once the app has follows)
//
// Scheduled and per-event messages (Jordan, Dec 15) go to a SECOND
// collection, `push_scheduled/{id}`, so the sender that exists today never
// sees a document it does not understand and sends it early or to everyone:
//   audience  as above, or `event` with `experienceId` = members with a
//             pending / confirmed / completed booking on that listing
//   sendAt    when to send (timestamp); null = as soon as possible
//   status    scheduled → sent | failed | cancelled   (+ sentAt, sentCount)
// Messages by interest go to a THIRD one, `push_targeted`, for the same reason
// (src/lib/push-interests.ts).
// They are accepted only once the app's server reads that collection:
// `admin_settings/push.scheduledLive == true`.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { interestLabel, interestsLive, membersFor, readInterest, INTEREST_MAX_MEMBERS } from '@/lib/push-interests'

import { inApp } from '@/lib/listing-window'
import { repeatOf, type PastPush } from '@/lib/push-repeat'

export class PushError extends Error { constructor(message: string, public status = 400) { super(message) } }
/** Some of these people already got this push. Sent only when asked again with `again: true`. */
export class PushRepeat extends PushError { constructor(public push: { title: string; audience: string; at: string; reached: number | null }) { super('some of these members already got this message', 409) } }
/** Each member gets the text in their app's language (the app's server picks:
 *  `titleEn`, `titleFr`, `bodyEn`, `bodyFr`). One language left empty = the
 *  other goes to everyone. `title` and `body` stay for older readers. */
export function pushTexts(a: { title?: unknown; body?: unknown; titleEn?: unknown; titleFr?: unknown; bodyEn?: unknown; bodyFr?: unknown }) {
  const en = { title: text(a.titleEn, PUSH_TITLE_MAX), body: text(a.bodyEn, PUSH_BODY_MAX) }, fr = { title: text(a.titleFr, PUSH_TITLE_MAX), body: text(a.bodyFr, PUSH_BODY_MAX) }
  for (const [l, t] of [['English', en], ['French', fr]] as const) if (!t.title !== !t.body) throw new PushError(`the ${l} text needs both a title and a message`)
  if (en.title && fr.title) return { title: fr.title, body: fr.body, titleEn: en.title, titleFr: fr.title, bodyEn: en.body, bodyFr: fr.body }
  const one = en.title ? en : fr.title ? fr : { title: text(a.title, PUSH_TITLE_MAX), body: text(a.body, PUSH_BODY_MAX) }
  if (!one.title || !one.body) throw new PushError('a push needs a title and a message')
  return one
}
export type PushStatus = 'queued' | 'scheduled' | 'sent' | 'failed' | 'cancelled'
export interface PushView { id: string; scope: 'admin' | 'company'; companyId: string | null; companyName: string; audience: string; title: string; body: string; /** The English text, when the push has both languages (then title/body are the French). */ en: { title: string; body: string } | null; experienceId: string | null; status: PushStatus; sentCount: number | null; sendAt?: string | null; experienceTitle?: string | null; /** By interest: who it is for, in words. */ audienceText?: string | null; byAdmin?: boolean; createdAt: string | null; sentAt: string | null }
const WEB_ONLY = 'this listing is on the website only, so no push can point to it'
export const PUSH_TITLE_MAX = 50, PUSH_BODY_MAX = 150
/** A business may ask for this many pushes in any 7 days. */
export const PUSH_WEEKLY_LIMIT = 2

const COL = 'push_requests'
const LATER = 'push_scheduled'
const TARGETED = 'push_targeted'
/** Admin: turn scheduled and per-event messages on or off. Turning them off
 *  stops new ones; messages already scheduled still go out. */
export async function setScheduledLive(on: boolean, by: string): Promise<boolean> {
  const db = adminDb()
  await db.collection('admin_settings').doc('push').set({ scheduledLive: on, updatedAt: FieldValue.serverTimestamp(), updatedBy: by }, { merge: true })
  await db.collection('admin_actions').add({ kind: 'push_scheduling_set', by, on, at: new Date() })
  return on
}
/** Has the app's server said it sends `push_scheduled`? */
export async function scheduledLive(): Promise<boolean> {
  return (await adminDb().collection('admin_settings').doc('push').get()).data()?.scheduledLive === true
}
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const iso = (v: unknown) => { const t = v as { toDate?: () => Date } | null; return t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null }
const view = (id: string, d: FirebaseFirestore.DocumentData): PushView => ({ id, scope: d.scope === 'company' ? 'company' : 'admin', companyId: d.companyId ?? null, companyName: String(d.companyName || ''), audience: String(d.audience || ''),
  title: String(d.title || ''), body: String(d.body || ''), en: d.titleEn && d.titleFr ? { title: String(d.titleEn), body: String(d.bodyEn || '') } : null, byAdmin: d.byAdmin === true, experienceId: d.experienceId ?? null, status: (d.status || 'queued') as PushStatus, sentCount: typeof d.sentCount === 'number' ? d.sentCount : null, createdAt: iso(d.createdAt), sentAt: iso(d.sentAt), sendAt: d.sendAt instanceof Date ? d.sendAt.toISOString() : iso(d.sendAt), experienceTitle: d.experienceTitle ? String(d.experienceTitle) : null, audienceText: d.interest ? interestLabel(d.interest) : null })

export interface FollowerView { name: string; handle: string | null; since: string | null }
/** Who follows a business (its "followers" audience): the count, and the
 *  newest 200 by name. A member in private mode is counted but not named. */
export async function followersOf(companyId: string): Promise<{ count: number; list: FollowerView[] }> {
  const db = adminDb()
  const snap = await db.collection('companies').doc(companyId).collection('followers').get()
  const rows = snap.docs.map((d) => ({ uid: d.id, since: iso(d.data().at) })).sort((a, b) => (b.since || '').localeCompare(a.since || '')).slice(0, 200)
  const profiles = rows.length ? await db.getAll(...rows.map((r) => db.collection('profiles').doc(r.uid))) : []
  const list = rows.flatMap((r, i) => {
    const p = profiles[i]?.data()
    if (!p || p.private_mode) return []
    return [{ name: String(p.name || '').trim() || 'Member', handle: p.handle ? String(p.handle) : null, since: r.since }]
  })
  return { count: snap.size, list }
}

/** How many distinct members booked with a business (its "guests" audience). */
export async function guestCount(companyId: string): Promise<number> {
  const snap = await adminDb().collection('bookings').where('companyId', '==', companyId).select('customerId', 'status').get()
  return new Set(snap.docs.filter((d) => !['declined'].includes(d.data().status)).map((d) => d.data().customerId).filter(Boolean)).size
}

export async function listPushes(companyId: string | null): Promise<PushView[]> {
  const col = adminDb().collection(COL)
  const later = adminDb().collection(LATER)
  const [mine, now, later2] = await Promise.all([
    companyId ? Promise.resolve(null) : adminDb().collection(TARGETED).limit(100).get(),
    (companyId ? col.where('companyId', '==', companyId) : col.where('scope', '==', 'admin')).limit(100).get(),
    (companyId ? later.where('companyId', '==', companyId) : later.where('scope', '==', 'admin')).limit(100).get(),
  ])
  return [...now.docs, ...later2.docs, ...(mine?.docs ?? [])].map((d) => view(d.id, d.data())).sort((a, b) => (b.createdAt || '9').localeCompare(a.createdAt || '9'))
}

/** Stop before the same people get the same push twice. A business is only
 *  compared with its own messages, so it never learns about Palmera's. */
export async function refuseRepeat(args: { companyId: string | null; again?: boolean }, next: { words: ReturnType<typeof pushTexts>; audience: string; experienceId: string | null; sendAt: Date | null }) {
  if (args.again === true) return
  const db = adminDb(), since = new Date(Date.now() - 48 * 3600_000)
  const snaps = await Promise.all([COL, LATER, TARGETED].map((c) => db.collection(c).where('createdAt', '>=', since).get().then((s) => s.docs.map((d) => ({ d: d.data(), id: d.id })))))
  // One scheduled days ago for tomorrow counts as well.
  const waiting = (await Promise.all([LATER, TARGETED].map((c) => db.collection(c).where('status', '==', 'scheduled').get()))).flatMap((s) => s.docs.map((d) => ({ d: d.data(), id: d.id })))
  const all = new Map([...snaps.flat(), ...waiting].map((x) => [x.id, x.d]))
  const past = [...all].filter(([, d]) => !args.companyId || d.companyId === args.companyId).map(([id, d]): PastPush => ({
    id, title: String(d.title || ''), titleEn: d.titleEn ?? null, audience: String(d.audience || ''), companyId: d.companyId ?? null, experienceId: d.experienceId ?? null, status: String(d.status || ''), sentCount: typeof d.sentCount === 'number' ? d.sentCount : null,
    at: Date.parse(iso(d.sendAt) ?? iso(d.createdAt) ?? '') || Date.now() }))
  const w = next.words as { title: string; titleEn?: string; titleFr?: string }
  const hit = repeatOf({ titles: [w.title, w.titleEn ?? '', w.titleFr ?? ''], audience: next.audience, companyId: args.companyId, experienceId: next.experienceId, at: next.sendAt?.getTime() ?? Date.now() }, past)
  if (hit) throw new PushRepeat({ title: hit.title, audience: hit.audience, at: new Date(hit.at).toISOString(), reached: hit.sentCount })
}

export async function requestPush(args: { again?: boolean;  by: string; companyId: string | null; audience: unknown; title?: unknown; body?: unknown; titleEn?: unknown; titleFr?: unknown; bodyEn?: unknown; bodyFr?: unknown; experienceId?: unknown; sendAt?: unknown; interest?: unknown; admin?: boolean }): Promise<PushView> {
  const db = adminDb()
  const sendAt = args.sendAt ? new Date(String(args.sendAt)) : null
  const toEvent = String(args.audience ?? '').toLowerCase() === 'event'
  if (String(args.audience ?? '').toLowerCase() === 'interest') {
    if (args.companyId || args.admin !== true) throw new PushError('only Palmera can write to members by interest', 403)
    const interest = readInterest(args.interest)
    if (!interest) throw new PushError('choose at least one category, and how members are matched to it')
    if (!(await interestsLive())) throw new PushError('Messages by interest are not live yet: they need the next app server update.', 409)
    if (sendAt && (Number.isNaN(sendAt.getTime()) || sendAt.getTime() < Date.now() + 60_000 || sendAt.getTime() > Date.now() + 60 * 86400_000)) throw new PushError('choose a time between a minute and 60 days from now')
    const words = pushTexts(args)
    const experienceId = text(args.experienceId, 40).replace(/[^A-Za-z0-9_-]/g, '') || null
    const about = experienceId ? await db.collection('experiences').doc(experienceId).get() : null
    if (about && !about.exists) throw new PushError('that listing does not exist')
    if (about && !inApp(about.data() ?? {})) throw new PushError(WEB_ONLY)
    const recipientUids = await membersFor(interest)
    if (!recipientUids.length) throw new PushError('nobody matches this audience')
    if (recipientUids.length > INTEREST_MAX_MEMBERS) throw new PushError('this audience is too large: send it to everyone or to a city')
    await refuseRepeat(args, { words, audience: 'interest', experienceId, sendAt })
    const ref = db.collection(TARGETED).doc()
    const doc = { scope: 'admin', companyId: null, companyName: '', audience: 'interest', interest, recipientUids, audienceSize: recipientUids.length, ...words, experienceId, sendAt, status: (sendAt ? 'scheduled' : 'queued') as PushStatus, sentCount: null, byAdmin: true, createdBy: args.by, createdAt: FieldValue.serverTimestamp(), sentAt: null }
    await ref.set(doc)
    db.collection('admin_actions').add({ kind: 'push_requested', by: args.by, pushId: ref.id, companyId: null, audience: interestLabel(interest), at: new Date() }).catch(() => {})
    return view(ref.id, { ...doc, createdAt: { toDate: () => new Date() } })
  }
  if (sendAt || toEvent) {
    if (!(await scheduledLive())) throw new PushError('Scheduled and per-event messages are not live yet: they need the next app server update.', 409)
    if (sendAt && (Number.isNaN(sendAt.getTime()) || sendAt.getTime() < Date.now() + 60_000 || sendAt.getTime() > Date.now() + 60 * 86400_000)) throw new PushError('choose a time between a minute and 60 days from now')
    const words = pushTexts(args)
    const audience = text(args.audience, 60).toLowerCase()
    const experienceId = text(args.experienceId, 40).replace(/[^A-Za-z0-9_-]/g, '') || null
    const exp = experienceId ? await db.collection('experiences').doc(experienceId).get() : null
    if (experienceId && !exp?.exists) throw new PushError('that listing does not exist')
    if (exp && !inApp(exp.data() ?? {})) throw new PushError(WEB_ONLY)
    if (toEvent && !exp) throw new PushError('choose the event whose guests get the message')
    if (toEvent && args.companyId && exp!.data()?.companyId !== args.companyId) throw new PushError('that listing belongs to another business', 403)
    if (!toEvent && (args.companyId ? !['guests', 'followers'].includes(audience) : audience !== 'all' && !/^city:[a-z0-9_-]{2,40}$/.test(audience))) throw new PushError('unknown audience')
    const co = args.companyId ? await db.collection('companies').doc(args.companyId).get() : null
    await refuseRepeat(args, { words, audience, experienceId, sendAt })
    const ref = db.collection(LATER).doc()
    const doc = { scope: args.companyId ? 'company' : 'admin', companyId: args.companyId, companyName: String(co?.data()?.name || ''), audience, ...words, experienceId, experienceTitle: String(exp?.data()?.title || ''), sendAt, status: 'scheduled' as PushStatus, sentCount: null, byAdmin: args.admin === true, createdBy: args.by, createdAt: FieldValue.serverTimestamp(), sentAt: null }
    await ref.set(doc)
    db.collection('admin_actions').add({ kind: 'push_scheduled', by: args.by, pushId: ref.id, companyId: args.companyId, audience, at: new Date() }).catch(() => {})
    return view(ref.id, { ...doc, createdAt: { toDate: () => new Date() } })
  }
  const words = pushTexts(args)
  const audience = text(args.audience, 60).toLowerCase()
  let companyName = ''
  if (args.companyId) {
    if (!['guests', 'followers'].includes(audience)) throw new PushError('a business can write to its guests or its followers')
    const co = await db.collection('companies').doc(args.companyId).get()
    if (!co.exists) throw new PushError('that business does not exist', 404)
    companyName = String(co.data()?.name || '')
    const recent = (await listPushes(args.companyId)).filter((p) => p.status !== 'cancelled' && !p.byAdmin && p.createdAt && Date.now() - Date.parse(p.createdAt) < 7 * 86400_000)
    // Palmera's own messages for a business do not use up the business's two a week.
    if (!args.admin && recent.length >= PUSH_WEEKLY_LIMIT) throw new PushError(`A business can send ${PUSH_WEEKLY_LIMIT} messages a week. The next one opens ${new Date(Date.parse(recent[recent.length - 1].createdAt!) + 7 * 86400_000).toISOString().slice(0, 10)}.`, 429)
  } else if (audience !== 'all' && !/^city:[a-z0-9_-]{2,40}$/.test(audience)) throw new PushError('audience is "all" or "city:<market id>"')
  const experienceId = text(args.experienceId, 40).replace(/[^A-Za-z0-9_-]/g, '') || null
  const shown = experienceId ? await db.collection('experiences').doc(experienceId).get() : null
  if (shown && !shown.exists) throw new PushError('that listing does not exist')
  if (shown && !inApp(shown.data() ?? {})) throw new PushError(WEB_ONLY)
  await refuseRepeat(args, { words, audience, experienceId, sendAt: null })
  const ref = db.collection(COL).doc()
  const doc = { scope: args.companyId ? 'company' : 'admin', companyId: args.companyId, companyName, audience, ...words, experienceId, status: 'queued' as PushStatus, sentCount: null, byAdmin: args.admin === true, createdBy: args.by, createdAt: FieldValue.serverTimestamp(), sentAt: null }
  await ref.set(doc)
  db.collection('admin_actions').add({ kind: 'push_requested', by: args.by, pushId: ref.id, companyId: args.companyId, audience, at: new Date() }).catch(() => {})
  return view(ref.id, { ...doc, createdAt: { toDate: () => new Date() } })
}

export async function cancelPush(args: { pushId: string; by: string; companyId: string | null }): Promise<PushView> {
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(args.pushId)) throw new PushError('that message does not exist', 404)
  let ref = adminDb().collection(COL).doc(args.pushId)
  let snap = await ref.get()
  if (!snap.exists) { ref = adminDb().collection(LATER).doc(args.pushId); snap = await ref.get() }
  if (!snap.exists) { ref = adminDb().collection(TARGETED).doc(args.pushId); snap = await ref.get() }
  const d = snap.data()
  if (!snap.exists || !d || (args.companyId ? d.companyId !== args.companyId : d.scope !== 'admin')) throw new PushError('that message does not exist', 404)
  if (d.status !== 'queued' && d.status !== 'scheduled') throw new PushError('this message has already gone out')
  await ref.update({ status: 'cancelled', cancelledAt: FieldValue.serverTimestamp() })
  return view(args.pushId, { ...d, status: 'cancelled' })
}
