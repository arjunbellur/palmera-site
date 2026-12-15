// Partner: ask for a push to the guests or followers of a business they own.
import { NextRequest } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { pushGet, pushPost, type PushCaller } from '@/lib/push-http'

export const dynamic = 'force-dynamic'
async function partner(req: NextRequest): Promise<PushCaller | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!decoded?.uid) return null
  const uid = decoded.uid
  return { by: `partner:${uid}`, admin: false, owns: async (companyId) => {
    if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return false
    const co = await db.collection('companies').doc(companyId).get()
    // A Palmera admin viewing the business as its partner ("View as partner").
    if (decoded.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email)) return co.exists
    return co.exists && co.data()?.providerId === uid
  } }
}
export const GET = (req: NextRequest) => pushGet(req, partner)
export const POST = (req: NextRequest) => pushPost(req, partner)
