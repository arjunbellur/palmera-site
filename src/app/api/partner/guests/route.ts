// A business's past guests and its VIP list, for its owner (or a Palmera
// admin). GET ?companyId=…   POST { companyId, vips: string[] }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { pastGuests, setVips } from '@/lib/vips'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

async function caller(req: NextRequest, companyId: string): Promise<string | null | false> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!decoded?.uid) return null
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return false
  const co = await db.collection('companies').doc(companyId).get()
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
    return NextResponse.json({ ok: true, guests: await pastGuests(companyId) })
  } catch (e) { console.error('guests GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? '')
    const by = await caller(req, companyId)
    if (by === null) return fail(401, 'unauthorized')
    if (by === false) return fail(403, 'This business is not yours to manage.')
    return NextResponse.json({ ok: true, vips: await setVips(companyId, b.vips, by) })
  } catch (e) { console.error('guests POST failed:', e); return fail(500, 'That did not work. Please try again.') }
}
