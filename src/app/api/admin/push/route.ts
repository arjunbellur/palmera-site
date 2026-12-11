// Admin: ask for a push to the whole app, a city, or on a business's behalf.
import { NextRequest } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { pushGet, pushPost, type PushCaller } from '@/lib/push-http'

export const dynamic = 'force-dynamic'
async function admin(req: NextRequest): Promise<PushCaller | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  const email = decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
  return email ? { by: email, admin: true, owns: async () => true } : null
}
export const GET = (req: NextRequest) => pushGet(req, admin)
export const POST = (req: NextRequest) => pushPost(req, admin)
