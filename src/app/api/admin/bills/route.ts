// Admin: any business's bills. (Shared handlers: src/lib/bills-http.ts.)
import { NextRequest } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { billsGet, billsPost, type BillsCaller } from '@/lib/bills-http'

export const dynamic = 'force-dynamic'
async function admin(req: NextRequest): Promise<BillsCaller | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  const email = decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
  return email ? { by: email, admin: true, allowed: async () => true } : null
}
export const GET = (req: NextRequest) => billsGet(req, admin)
export const POST = (req: NextRequest) => billsPost(req, admin)
