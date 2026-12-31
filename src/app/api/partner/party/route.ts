// Everyone in a business's reservations (Jordan, Dec 24 to 28 list: 93).
//   POST { companyId, bookingIds: [...] } → { parties: { [bookingId]: Party } }
// For the team of that business, or Palmera. Phone numbers go to the owner,
// Admins, Managers and Palmera only, as on the reservations page.
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { partiesFor } from '@/lib/party-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const ID = /^[A-Za-z0-9_-]{4,128}$/
const SEES_PHONES = ['palmera', 'owner', 'admin', 'manager']
const MAX = 200

export async function POST(req: NextRequest) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    const db = adminDb()
    const who = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!who?.uid) return fail(401, 'unauthorized')
    const body = await req.json().catch(() => null) as { companyId?: unknown; bookingIds?: unknown } | null
    const companyId = String(body?.companyId ?? '')
    const ids = (Array.isArray(body?.bookingIds) ? body.bookingIds : []).map(String)
    if (!ID.test(companyId) || ids.length > MAX || ids.some((i) => !ID.test(i))) return fail(400, 'bad request')
    let role = 'palmera'
    if (!(who.email && who.email_verified && ADMIN_EMAILS.includes(who.email))) {
      const [co, access] = await db.getAll(db.collection('companies').doc(companyId), db.collection('staff_access').doc(`${companyId}_${who.uid}`))
      role = co.data()?.providerId === who.uid ? 'owner' : String(access.data()?.role || '')
      if (!co.exists || !['owner', 'admin', 'manager', 'door', 'bartender', 'waiter'].includes(role)) return fail(403, 'This business is not yours to see.')
    }
    return NextResponse.json({ ok: true, parties: ids.length ? await partiesFor(companyId, ids, SEES_PHONES.includes(role)) : {} })
  } catch (e) { console.error('party failed:', e); return fail(500, 'That did not work. Please try again.') }
}
