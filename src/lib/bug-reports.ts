// Bug reports from the partner portal. A partner describes what went wrong
// and may attach a screenshot; the report lands in `bug_reports/{id}` and the
// screenshot in Storage at `bug_reports/{id}.jpg`. Both are written and read
// by the server only (no client rule opens them), because a screenshot of the
// dashboard can show guests' names. Admins see them at /admin/bugs.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb, adminBucket } from '@/lib/firebase-admin'

export class BugError extends Error { constructor(message: string, public status = 400) { super(message) } }
export type BugStatus = 'open' | 'fixed'
export interface BugView {
  id: string; status: BugStatus; text: string; page: string
  companyId: string | null; companyName: string; name: string; email: string; role: string
  device: string; screen: string; locale: string
  createdAt: string | null; fixedAt: string | null; fixedBy: string | null
  screenshot: string | null   // a link that works for one hour
}
const COL = 'bug_reports'
const MAX_SHOT = 3_000_000   // bytes, after the browser has scaled it down
const iso = (v: unknown) => (v as { toDate?: () => Date } | null)?.toDate?.().toISOString() ?? null
const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export async function createBug(args: { uid: string; email: string; body: Record<string, unknown> }): Promise<{ id: string }> {
  const db = adminDb()
  const b = args.body
  const what = String(b.text ?? '').trim().slice(0, 2000)
  if (what.length < 5) throw new BugError('Tell us what went wrong, in a few words.')
  // At most 10 reports an hour from one person.
  const mine = await db.collection(COL).where('uid', '==', args.uid).limit(60).get()
  const hourAgo = Date.now() - 3600_000
  if (mine.docs.filter((d) => (d.data().createdAt?.toMillis?.() ?? 0) > hourAgo).length >= 10) throw new BugError('That is a lot of reports in one hour. Please try again later.', 429)

  let shot: Buffer | null = null
  if (b.screenshot) {
    const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.screenshot))
    if (!m) throw new BugError('The screenshot could not be read. Try another one.')
    shot = Buffer.from(m[2], 'base64')
    if (shot.length > MAX_SHOT) throw new BugError('The screenshot is too large.')
  }
  const companyId = /^[A-Za-z0-9_-]{4,60}$/.test(String(b.companyId ?? '')) ? String(b.companyId) : null
  const [co, me] = await Promise.all([
    companyId ? db.collection('companies').doc(companyId).get() : null,
    db.collection('providers').doc(args.uid).get(),
  ])
  const ref = db.collection(COL).doc()
  if (shot) await adminBucket().file(`${COL}/${ref.id}.jpg`).save(shot, { contentType: 'image/jpeg', resumable: false, metadata: { cacheControl: 'private, max-age=0' } })
  await ref.set({
    status: 'open', text: what, page: text(b.page, 200),
    uid: args.uid, email: args.email, name: text(me.data()?.fullName, 120),
    companyId: co?.exists ? companyId : null, companyName: text(co?.data()?.name, 120), role: text(b.role, 20),
    device: text(b.device, 300), screen: text(b.screen, 40), locale: text(b.locale, 5),
    hasScreenshot: !!shot, createdAt: FieldValue.serverTimestamp(), fixedAt: null, fixedBy: null,
  })
  return { id: ref.id }
}

export async function listBugs(): Promise<BugView[]> {
  const snap = await adminDb().collection(COL).orderBy('createdAt', 'desc').limit(200).get()
  const bucket = adminBucket()
  return Promise.all(snap.docs.map(async (d) => {
    const x = d.data()
    const screenshot = x.hasScreenshot
      ? await bucket.file(`${COL}/${d.id}.jpg`).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 3600_000 }).then((r) => r[0]).catch(() => null)
      : null
    return {
      id: d.id, status: x.status === 'fixed' ? 'fixed' : 'open', text: String(x.text || ''), page: String(x.page || ''),
      companyId: x.companyId ?? null, companyName: String(x.companyName || ''), name: String(x.name || ''), email: String(x.email || ''), role: String(x.role || ''),
      device: String(x.device || ''), screen: String(x.screen || ''), locale: String(x.locale || ''),
      createdAt: iso(x.createdAt), fixedAt: iso(x.fixedAt), fixedBy: x.fixedBy ?? null, screenshot,
    } as BugView
  }))
}

export async function openBugCount(): Promise<number> {
  return (await adminDb().collection(COL).where('status', '==', 'open').count().get()).data().count
}

export async function setBugStatus(args: { id: string; status: BugStatus; by: string }) {
  if (!/^[A-Za-z0-9]{10,40}$/.test(args.id)) throw new BugError('unknown report', 404)
  const ref = adminDb().collection(COL).doc(args.id)
  if (!(await ref.get()).exists) throw new BugError('unknown report', 404)
  const fixed = args.status === 'fixed'
  await ref.update({ status: fixed ? 'fixed' : 'open', fixedAt: fixed ? FieldValue.serverTimestamp() : null, fixedBy: fixed ? args.by : null })
  return { id: args.id, status: fixed ? 'fixed' as const : 'open' as const }
}
