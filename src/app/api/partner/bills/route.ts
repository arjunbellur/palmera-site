// Partner: the bills of a business the signed-in partner owns.
// (Shared handlers: src/lib/bills-http.ts.)
import { NextRequest } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { billsGet, billsPost, type BillsCaller } from '@/lib/bills-http'

export const dynamic = 'force-dynamic'
async function partner(req: NextRequest): Promise<BillsCaller | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!decoded?.uid) return null
  const uid = decoded.uid
  return { by: `partner:${uid}`, allowed: async (companyId) => {
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return false
    const co = await db.collection('companies').doc(companyId).get()
    // A Palmera admin viewing the business as its partner ("View as partner").
    if (decoded.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email)) return co.exists
    return co.exists && co.data()?.providerId === uid
  } }
}
export const GET = (req: NextRequest) => billsGet(req, partner)
export const POST = (req: NextRequest) => billsPost(req, partner)
