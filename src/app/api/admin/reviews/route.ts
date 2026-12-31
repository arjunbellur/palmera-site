// Admin: every review (GET), and deleting one (DELETE ?id=), which only the
// Palmera super admin may do. See src/lib/reviews.ts and super-admin.ts.
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { isSuperAdmin } from '@/lib/super-admin'
import { ReviewError, deleteReview, listReviews } from '@/lib/reviews'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return d?.email && d.email_verified && ADMIN_EMAILS.includes(d.email) ? d : null
}

export async function GET(req: NextRequest) {
  try {
    const who = await admin(req)
    if (!who) return fail(401, 'unauthorized')
    return NextResponse.json({ ok: true, reviews: await listReviews(), canDelete: isSuperAdmin(who) })
  } catch (e) { console.error('admin/reviews GET failed:', e); return fail(500, 'The reviews could not be loaded. Please try again.') }
}
export async function DELETE(req: NextRequest) {
  try {
    const who = await admin(req)
    if (!who) return fail(401, 'unauthorized')
    if (!isSuperAdmin(who)) return fail(403, 'Only the Palmera super admin can delete a review.')
    return NextResponse.json({ ok: true, ...(await deleteReview(req.nextUrl.searchParams.get('id') || '', who.email!)) })
  } catch (e) {
    if (e instanceof ReviewError) return fail(e.status, e.message)
    console.error('admin/reviews DELETE failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
