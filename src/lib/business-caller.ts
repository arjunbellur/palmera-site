// Who is calling a route about one business: its owner, or a Palmera admin
// (also when "View as partner" is open). Server only.
import type { NextRequest } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'

export interface BusinessCaller { by: string; admin: boolean }
/** null: not signed in. false: signed in, but this business is not theirs. */
export async function businessCaller(req: NextRequest, companyId: string): Promise<BusinessCaller | null | false> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  const db = adminDb()
  const who = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!who?.uid) return null
  const admin = !!(who.email && who.email_verified && ADMIN_EMAILS.includes(who.email))
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return false
  const co = await db.collection('companies').doc(companyId).get()
  if (!co.exists || (!admin && co.data()?.providerId !== who.uid)) return false
  return { by: admin ? who.email! : `partner:${who.uid}`, admin }
}
