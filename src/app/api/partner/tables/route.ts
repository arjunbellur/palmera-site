// A listing's numbered tables on one night (Jordan, Dec 22 #83).
//   GET  ?expId&night                                    → { night: TableNight }
//   POST { expId, optionId, night, number, block, note } → block or free one
// For the owner, Admins and Managers of the business, or Palmera.
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { readTableNight, setTableBlock, TableError } from '@/lib/table-night-server'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string, fr = error) => NextResponse.json({ ok: false, error, fr }, { status })
const ID = /^[A-Za-z0-9_-]{4,128}$/

async function enter(req: NextRequest, expId: string) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const who = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!who?.uid) throw new TableError('Please sign in again.', 401, 'Reconnectez-vous.')
  const exp = ID.test(expId) ? (await db.collection('experiences').doc(expId).get()).data() : undefined
  const no = new TableError('This listing is not yours.', 403, 'Cette annonce n’est pas à vous.')
  if (who.email && who.email_verified && ADMIN_EMAILS.includes(who.email)) { if (!exp) throw no; return { db, exp, by: 'Palmera' } }
  const companyId = String(exp?.companyId || '')
  if (!exp || !ID.test(companyId)) throw no
  const [co, access] = await db.getAll(db.collection('companies').doc(companyId), db.collection('staff_access').doc(`${companyId}_${who.uid}`))
  const role = co.data()?.providerId === who.uid ? 'owner' : String(access.data()?.role || '')
  const pages = co.data()?.managerPages
  if (!co.exists || !['owner', 'admin', 'manager'].includes(role) || (role === 'manager' && Array.isArray(pages) && !pages.includes('/partner/listings'))) throw no
  return { db, exp, by: String(who.name || who.email || role) }
}
const caught = (e: unknown) => {
  if (e instanceof TableError) return fail(e.status, e.message, e.fr)
  console.error('tables failed:', e)
  return fail(500, 'That did not work. Please try again.', 'Cela n’a pas marché. Réessayez.')
}

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams, expId = q.get('expId') || ''
    const { db, exp } = await enter(req, expId)
    return NextResponse.json({ ok: true, night: await readTableNight(db, expId, exp, q.get('night')) })
  } catch (e) { return caught(e) }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => null) as Record<string, unknown> | null
    const expId = String(b?.expId ?? ''), optionId = String(b?.optionId ?? '')
    if (!ID.test(optionId) || typeof b?.block !== 'boolean') return fail(400, 'bad request')
    const { db, exp, by } = await enter(req, expId)
    await setTableBlock(db, { expId, optionId, night: b.night, number: b.number, block: b.block, note: b.note, by })
    return NextResponse.json({ ok: true, night: await readTableNight(db, expId, exp, String(b.night)) })
  } catch (e) { return caught(e) }
}
