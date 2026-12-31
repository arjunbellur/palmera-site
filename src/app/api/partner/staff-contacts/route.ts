// A venue's staff contacts, for its owner (or a Palmera admin).
// GET ?companyId=… → { list, numbers, payoutsReady }
// POST { companyId, list: [{ name, role, phone }], staffOnly? }
// POST { companyId, numbers: [{ phone, name, label, alerts }], message: phone }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { getBusinessNumbers, getStaffContacts, NumbersError, setBusinessNumbers, setStaffContacts } from '@/lib/staff-contacts'
import { diff, snapBusiness } from '@/lib/activity'
import { personName, writeActivity } from '@/lib/activity-server'
import { payoutMessageReady } from '@/lib/whatsapp'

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
    const [list, numbers, payoutsReady] = await Promise.all([getStaffContacts(companyId), getBusinessNumbers(companyId), payoutMessageReady()])
    return NextResponse.json({ ok: true, list, numbers, payoutsReady })
  } catch (e) { console.error('staff-contacts GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? '')
    const by = await caller(req, companyId)
    if (by === null) return fail(401, 'unauthorized')
    if (by === false) return fail(403, 'This business is not yours to manage.')
    if (Array.isArray(b.numbers)) {
      const co = adminDb().collection('companies').doc(companyId), before = (await co.get()).data() ?? {}
      const numbers = await setBusinessNumbers(companyId, b.numbers, b.message, by)
      // A new Message line goes in the team's activity log, as it does from Settings.
      const changes = diff(snapBusiness(before), snapBusiness((await co.get()).data() ?? {}))
      if (changes.length) {
        const uid = by.replace(/^partner:/, ''), owner = by.startsWith('partner:')
        await writeActivity(companyId, uid, { who: owner ? await personName(companyId, uid, '', true) : 'Palmera', role: owner ? 'owner' : 'palmera', kind: 'business', action: 'changed', title: String(before.name || ''), changes }).catch((e) => console.error('activity not logged:', e))
      }
      return NextResponse.json({ ok: true, numbers })
    }
    if (!Array.isArray(b.list)) return fail(400, 'Nothing to save.')
    return NextResponse.json({ ok: true, list: await setStaffContacts(companyId, b.list, by, b.staffOnly === true) })
  } catch (e) {
    if (e instanceof NumbersError) return fail(400, e.message)
    console.error('staff-contacts POST failed:', e); return fail(500, 'That did not work. Please try again.') }
}
