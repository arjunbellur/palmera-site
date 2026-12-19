// A venue's staff contacts, for its owner (or a Palmera admin).
// GET ?companyId=…   POST { companyId, list: [{ name, role, phone }] }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { getStaffContacts, setStaffContacts } from '@/lib/staff-contacts'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

async function caller(req: NextRequest, companyId: string): Promise<string | null | false> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!decoded?.uid) return null
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return false
  const co = await adminDb().collection('companies').doc(companyId).get()
  if (!co.exists) return false
  if (decoded.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email)) return decoded.email
  return co.data()?.providerId === decoded.uid ? `partner:${decoded.uid}` : false
}

export async function GET(req: NextRequest) {
  try {
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    const by = await caller(req, companyId)
    if (by === null) return fail(401, 'unauthorized')
    if (by === false) return fail(403, 'This business is not yours to manage.')
    return NextResponse.json({ ok: true, list: await getStaffContacts(companyId) })
  } catch (e) { console.error('staff-contacts GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? '')
    const by = await caller(req, companyId)
    if (by === null) return fail(401, 'unauthorized')
    if (by === false) return fail(403, 'This business is not yours to manage.')
    return NextResponse.json({ ok: true, list: await setStaffContacts(companyId, b.list, by) })
  } catch (e) { console.error('staff-contacts POST failed:', e); return fail(500, 'That did not work. Please try again.') }
}
