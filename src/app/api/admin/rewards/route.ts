// Admin: the rewards partners, in order (src/lib/rewards-partners.ts).
//   GET  /api/admin/rewards
//   POST /api/admin/rewards { partners: [...] }   replaces the list, in this order
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { RewardsError, getRewardsPartners, saveRewardsPartners } from '@/lib/rewards-partners'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
export async function GET(req: NextRequest) {
  try {
    if (!(await admin(req))) return fail(401, 'unauthorized')
    return NextResponse.json({ ok: true, partners: await getRewardsPartners() })
  } catch (e) { console.error('admin/rewards GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}
export async function POST(req: NextRequest) {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    return NextResponse.json({ ok: true, partners: await saveRewardsPartners(b.partners, by) })
  } catch (e) {
    if (e instanceof RewardsError) return fail(400, e.message.charAt(0).toUpperCase() + e.message.slice(1))
    console.error('admin/rewards POST failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
