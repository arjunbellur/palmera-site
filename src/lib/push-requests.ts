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
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'

export class PushError extends Error { constructor(message: string, public status = 400) { super(message) } }
export type PushStatus = 'queued' | 'sent' | 'failed' | 'cancelled'
export interface PushView { id: string; scope: 'admin' | 'company'; companyId: string | null; companyName: string; audience: string; title: string; body: string; experienceId: string | null; status: PushStatus; sentCount: number | null; createdAt: string | null; sentAt: string | null }
export const PUSH_TITLE_MAX = 50, PUSH_BODY_MAX = 150
/** A business may ask for this many pushes in any 7 days. */
export const PUSH_WEEKLY_LIMIT = 2

const COL = 'push_requests'
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const iso = (v: unknown) => { const t = v as { toDate?: () => Date } | null; return t && typeof t.toDate === 'function' ? t.toDate().toISOString() : null }
const view = (id: string, d: FirebaseFirestore.DocumentData): PushView => ({ id, scope: d.scope === 'company' ? 'company' : 'admin', companyId: d.companyId ?? null, companyName: String(d.companyName || ''), audience: String(d.audience || ''),
  title: String(d.title || ''), body: String(d.body || ''), experienceId: d.experienceId ?? null, status: (d.status || 'queued') as PushStatus, sentCount: typeof d.sentCount === 'number' ? d.sentCount : null, createdAt: iso(d.createdAt), sentAt: iso(d.sentAt) })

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
  const snap = await (companyId ? col.where('companyId', '==', companyId) : col.where('scope', '==', 'admin')).limit(100).get()
  return snap.docs.map((d) => view(d.id, d.data())).sort((a, b) => (b.createdAt || '9').localeCompare(a.createdAt || '9'))
}

export async function requestPush(args: { by: string; companyId: string | null; audience: unknown; title: unknown; body: unknown; experienceId?: unknown }): Promise<PushView> {
  const db = adminDb()
  const title = text(args.title, PUSH_TITLE_MAX), body = text(args.body, PUSH_BODY_MAX)
  if (!title || !body) throw new PushError('a push needs a title and a message')
  const audience = text(args.audience, 60).toLowerCase()
  let companyName = ''
  if (args.companyId) {
    if (!['guests', 'followers'].includes(audience)) throw new PushError('a business can write to its guests or its followers')
    const co = await db.collection('companies').doc(args.companyId).get()
    if (!co.exists) throw new PushError('that business does not exist', 404)
    companyName = String(co.data()?.name || '')
    const recent = (await listPushes(args.companyId)).filter((p) => p.status !== 'cancelled' && p.createdAt && Date.now() - Date.parse(p.createdAt) < 7 * 86400_000)
    if (recent.length >= PUSH_WEEKLY_LIMIT) throw new PushError(`A business can send ${PUSH_WEEKLY_LIMIT} messages a week. The next one opens ${new Date(Date.parse(recent[recent.length - 1].createdAt!) + 7 * 86400_000).toISOString().slice(0, 10)}.`, 429)
  } else if (audience !== 'all' && !/^city:[a-z0-9_-]{2,40}$/.test(audience)) throw new PushError('audience is "all" or "city:<market id>"')
  const experienceId = text(args.experienceId, 40).replace(/[^A-Za-z0-9_-]/g, '') || null
  if (experienceId && !(await db.collection('experiences').doc(experienceId).get()).exists) throw new PushError('that listing does not exist')
  const ref = db.collection(COL).doc()
  const doc = { scope: args.companyId ? 'company' : 'admin', companyId: args.companyId, companyName, audience, title, body, experienceId, status: 'queued' as PushStatus, sentCount: null, createdBy: args.by, createdAt: FieldValue.serverTimestamp(), sentAt: null }
  await ref.set(doc)
  db.collection('admin_actions').add({ kind: 'push_requested', by: args.by, pushId: ref.id, companyId: args.companyId, audience, at: new Date() }).catch(() => {})
  return view(ref.id, { ...doc, createdAt: { toDate: () => new Date() } })
}

export async function cancelPush(args: { pushId: string; by: string; companyId: string | null }): Promise<PushView> {
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(args.pushId)) throw new PushError('that message does not exist', 404)
  const ref = adminDb().collection(COL).doc(args.pushId)
  const snap = await ref.get()
  const d = snap.data()
  if (!snap.exists || !d || (args.companyId ? d.companyId !== args.companyId : d.scope !== 'admin')) throw new PushError('that message does not exist', 404)
  if (d.status !== 'queued') throw new PushError('this message has already gone out')
  await ref.update({ status: 'cancelled', cancelledAt: FieldValue.serverTimestamp() })
  return view(args.pushId, { ...d, status: 'cancelled' })
}
