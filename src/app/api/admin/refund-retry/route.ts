// Admin: failed refunds. GET: is retrying live, the pawaPay wallet, what has
// been tried. POST { bookingId, payer, notSentByHand? }: ask the payment
// server to send it again. See src/lib/refund-retry.ts.
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { RetryError, requestRetry, retryState } from '@/lib/refund-retry'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return d?.email && d.email_verified && ADMIN_EMAILS.includes(d.email) ? d.email : null
}
export async function GET(req: NextRequest) {
  try {
    if (!(await admin(req))) return fail(401, 'unauthorized')
    return NextResponse.json({ ok: true, ...(await retryState()) })
  } catch (e) { console.error('admin/refund-retry GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}
export async function POST(req: NextRequest) {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    return NextResponse.json({ ok: true, ...(await requestRetry({ bookingId: String(b.bookingId ?? ''), payer: String(b.payer ?? 'host'), notSentByHand: b.notSentByHand === true, by })) })
  } catch (e) {
    if (e instanceof RetryError) return fail(e.status, e.message)
    console.error('admin/refund-retry POST failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
