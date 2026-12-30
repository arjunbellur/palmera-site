// The team, for a Manager (Jordan, Dec 21 #59). Owners and team Admins use
// the database directly; the rules give a Manager no access to it, so their
// list and their invites come through here. A Manager may invite anyone
// below Admin and may not change or remove people.
//   GET  ?companyId=…                          → { staff }
//   POST { companyId, email, name, role }      → invites
import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { personName, writeActivity } from '@/lib/activity-server'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const INVITABLE = ['manager', 'door', 'bartender', 'waiter'] as const

async function manager(req: NextRequest, companyId: string): Promise<{ uid: string; providerId: string } | NextResponse> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!d?.uid) return fail(401, 'unauthorized')
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return fail(400, 'bad business')
  const [co, access] = await db.getAll(db.collection('companies').doc(companyId), db.collection('staff_access').doc(`${companyId}_${d.uid}`))
  const pages = co.data()?.managerPages
  if (!co.exists || access.data()?.role !== 'manager' || (Array.isArray(pages) && !pages.includes('/partner/team'))) return fail(403, 'You cannot manage this team.')
  return { uid: d.uid, providerId: String(co.data()?.providerId || '') }
}

export async function GET(req: NextRequest) {
  try {
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    const who = await manager(req, companyId); if (who instanceof NextResponse) return who
    const snap = await adminDb().collection('staff').where('companyId', '==', companyId).get()
    return NextResponse.json({ ok: true, staff: snap.docs.map((s) => { const x = s.data(); return { id: s.id, companyId, providerId: who.providerId, name: x.name || '', email: x.email || '', role: x.role, status: x.status, uid: x.uid ?? null } }) })
  } catch (e) { console.error('team GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}
export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? '')
    const who = await manager(req, companyId); if (who instanceof NextResponse) return who
    const email = String(b.email ?? '').trim().toLowerCase()
    const role = INVITABLE.find((r) => r === b.role)
    if (!EMAIL.test(email)) return fail(400, 'That email is not valid.')
    if (!role) return fail(403, 'Only the owner or an Admin can invite an Admin.')
    const col = adminDb().collection('staff')
    const dupe = await col.where('companyId', '==', companyId).where('email', '==', email).get()
    if (dupe.docs.some((d) => d.data().status === 'active')) return fail(409, 'This person is already on the team.')
    await col.add({ companyId, providerId: who.providerId, email, name: String(b.name ?? '').trim().slice(0, 80), role, invitedBy: who.uid, uid: null, status: 'active', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
    await personName(companyId, who.uid, '', false).then((name) => writeActivity(companyId, who.uid, { who: name, role: 'manager', kind: 'team', action: 'created', title: String(b.name ?? '').trim().slice(0, 80) || email, changes: [{ field: 'role', from: null, to: role }] })).catch((e) => console.error('team log failed:', e))
    return NextResponse.json({ ok: true })
  } catch (e) { console.error('team POST failed:', e); return fail(500, 'That did not work. Please try again.') }
}
