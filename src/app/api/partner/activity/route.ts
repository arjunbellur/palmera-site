// The team activity log (Jordan, Dec 24 to 28 list: 91).
//   GET  ?companyId=…                                   → { entries }  newest first
//   POST { companyId, kind, targetId, before, title? }  → logs one save
// Owner, Admins and Managers of the business, or Palmera. Door, bar and
// waiting staff are refused here, not only in the menu.
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { ACTIVITY_KINDS, cleanSnapshot, diff, snapBooking, snapBusiness, snapListing, snapTeam, type ActivityEntry, type ActivityKind, type Change, type Snapshot } from '@/lib/activity'
import { personName, writeActivity } from '@/lib/activity-server'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const ID = /^[A-Za-z0-9_-]{4,128}$/
const iso = (v: unknown) => { const t = v as { toDate?: () => Date } | undefined; return typeof t?.toDate === 'function' ? t.toDate().toISOString() : null }
/** Changes Palmera makes through its own Claude. Money tools are left out: a Manager reads this log too. */
const PALMERA_TOOLS = new Set(['create_listing', 'update_listing', 'set_listing_media', 'set_listing_menu', 'set_listing_status', 'set_listing_switches', 'set_website_event', 'set_website_tickets', 'set_website_photo', 'delete_listing', 'update_company', 'set_company_media'])

async function caller(req: NextRequest, companyId: string): Promise<{ uid: string; email: string; role: string } | NextResponse> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!d?.uid) return fail(401, 'unauthorized')
  if (!ID.test(companyId)) return fail(400, 'bad business')
  if (d.email && d.email_verified && ADMIN_EMAILS.includes(d.email)) return { uid: d.uid, email: d.email, role: 'palmera' }
  const [co, access] = await db.getAll(db.collection('companies').doc(companyId), db.collection('staff_access').doc(`${companyId}_${d.uid}`))
  const role = co.data()?.providerId === d.uid ? 'owner' : String(access.data()?.role || '')
  if (!co.exists || !['owner', 'admin', 'manager'].includes(role)) return fail(403, 'Only the owner, Admins and Managers see this.')
  return { uid: d.uid, email: d.email || '', role }
}

export async function GET(req: NextRequest) {
  try {
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    const who = await caller(req, companyId); if (who instanceof NextResponse) return who
    const db = adminDb()
    const listings = await db.collection('experiences').where('companyId', '==', companyId).select('title').get()
    const targets = [companyId, ...listings.docs.map((d) => d.id)]
    const chunks = Array.from({ length: Math.ceil(targets.length / 30) }, (_, i) => targets.slice(i * 30, i * 30 + 30))
    const [log, own, ...palmera] = await Promise.all([
      db.collection('companies').doc(companyId).collection('activity').orderBy('at', 'desc').limit(400).get(),
      db.collection('ai_audit').where('companyId', '==', companyId).limit(400).get(),
      ...chunks.map((c) => db.collection('ai_audit').where('targetId', 'in', c).limit(400).get()),
    ])
    const seen = new Set<string>()
    const ai = [...own.docs, ...palmera.flatMap((s) => s.docs)].flatMap((d): ActivityEntry[] => {
      const x = d.data(), theirs = x.companyId === companyId
      if (seen.has(d.id) || !x.ok || (!theirs && (x.companyId || !PALMERA_TOOLS.has(String(x.tool))))) return []
      seen.add(d.id)
      return [{ id: d.id, at: iso(x.at), who: theirs ? String(x.keyName || 'Claude').replace(/ \[[^\]]*\]$/, '') : 'Palmera · Claude', role: 'claude', kind: /company/.test(String(x.tool)) ? 'business' : 'listing', action: 'changed', title: '', changes: [], note: String(x.summary || '') }]
    })
    const entries = [...log.docs.map((d) => { const { uid: _uid, ...x } = d.data(); return { ...x, id: d.id, at: iso(x.at) } as ActivityEntry }), ...ai]
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 400)
    return NextResponse.json({ ok: true, entries })
  } catch (e) { console.error('activity GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? ''), targetId = String(b.targetId ?? '')
    const kind = ACTIVITY_KINDS.find((k) => k === b.kind) as ActivityKind | undefined
    const who = await caller(req, companyId); if (who instanceof NextResponse) return who
    if (!kind || !ID.test(targetId)) return fail(400, 'bad request')
    const db = adminDb()
    const before = cleanSnapshot(b.before)
    let title = '', after: Snapshot | null = null
    if (kind === 'listing') {
      const ref = db.collection('experiences').doc(targetId)
      const [e, opts] = await Promise.all([ref.get(), ref.collection('options').get()])
      if (e.exists && e.data()!.companyId !== companyId) return fail(403, 'Not this business.')
      after = e.exists ? snapListing(e.data()!, opts.docs.map((o) => ({ ...o.data(), id: o.id }))) : null
      title = String(e.data()?.title || before?.title || '')
    } else if (kind === 'business' || kind === 'payout') {
      if (targetId !== companyId) return fail(403, 'Not this business.')
      const c = await db.collection('companies').doc(companyId).get()
      title = String(c.data()?.name || ''); after = snapBusiness(c.data() ?? {})
    } else {
      const d = await db.collection(kind === 'team' ? 'staff' : 'bookings').doc(targetId).get()
      if (!d.exists || d.data()!.companyId !== companyId) return fail(403, 'Not this business.')
      const x = d.data()!
      after = kind === 'team' ? snapTeam(x) : snapBooking(x)
      title = kind === 'team' ? String(x.name || x.email || x.username || x.phone || '') : [x.title, x.customerName].filter(Boolean).join(' · ')
    }
    // The account itself is never written down, only that it was changed.
    const changes: Change[] = kind === 'payout' ? [{ field: 'payoutDetails', from: null, to: null }]
      : !before && kind === 'team' ? [{ field: 'role', from: null, to: after?.role ?? null }]
      : before && after ? diff(before, after) : []
    const action = !after ? 'deleted' : !before && kind !== 'payout' ? 'created' : 'changed'
    if (action === 'changed' && !changes.length) return NextResponse.json({ ok: true, logged: false })
    if (action === 'deleted' && !before) return fail(400, 'bad request')
    const name = who.role === 'palmera' ? 'Palmera' : await personName(companyId, who.uid, who.email, who.role === 'owner')
    await writeActivity(companyId, who.uid, { who: name.slice(0, 80), role: who.role, kind, action, title: title.slice(0, 160), changes })
    return NextResponse.json({ ok: true, logged: true })
  } catch (e) { console.error('activity POST failed:', e); return fail(500, 'That did not work.') }
}
