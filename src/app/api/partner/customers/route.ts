// New customers of a business, for its owner (or a Palmera admin; an admin
// may pass companyId=all). GET ?companyId=…&from=YYYY-MM-DD&to=…&experienceId=…
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { newCustomers } from '@/lib/customers'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams
    const companyId = q.get('companyId') || ''
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!decoded?.uid) return fail(401, 'unauthorized')
    const admin = !!(decoded.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email))
    if (companyId === 'all') { if (!admin) return fail(403, 'Only Palmera can see every business.') }
    else {
      if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return fail(403, 'This business is not yours to manage.')
      const co = await adminDb().collection('companies').doc(companyId).get()
      if (!co.exists || (!admin && co.data()?.providerId !== decoded.uid)) return fail(403, 'This business is not yours to manage.')
    }
    return NextResponse.json({ ok: true, customers: await newCustomers({ companyId: companyId === 'all' ? null : companyId, from: q.get('from'), to: q.get('to'), experienceId: q.get('experienceId') }) })
  } catch (e) { console.error('customers GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}
