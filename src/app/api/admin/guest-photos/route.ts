// Admin: the guest photo library of every business.
//   GET                                        → { photos, listings, max }
//   POST  { reviewId, url, listingId }         → adds the photo to a listing
//   PATCH { reviewId, url, hidden }            → takes a photo down, or puts it back
import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { ReviewError } from '@/lib/reviews'
import { addPhotoToListing, photoLibrary, setPhotoHidden } from '@/lib/guest-photos'
import { REVIEWS_TAG } from '@/lib/public-reviews'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function handle(req: NextRequest, run: (by: string, b: Record<string, unknown>) => Promise<object>) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!d?.email || !d.email_verified || !ADMIN_EMAILS.includes(d.email)) return fail(401, 'unauthorized')
    return NextResponse.json({ ok: true, ...(await run(d.email, req.method === 'GET' ? {} : await req.json().catch(() => ({})) ?? {})) })
  } catch (e) {
    if (e instanceof ReviewError) return fail(e.status, e.message)
    console.error('admin/guest-photos failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
export const GET = (req: NextRequest) => handle(req, () => photoLibrary(null))
export const POST = (req: NextRequest) => handle(req, async (by, b) => {
  const { count } = await addPhotoToListing({ reviewId: String(b.reviewId ?? ''), url: String(b.url ?? ''), listingId: String(b.listingId ?? ''), companyId: null, by })
  return { count }
})
export const PATCH = (req: NextRequest) => handle(req, async (by, b) => {
  if (typeof b.hidden !== 'boolean') throw new ReviewError('bad request')
  const r = await setPhotoHidden({ reviewId: String(b.reviewId ?? ''), url: String(b.url ?? ''), hidden: b.hidden, by })
  revalidateTag(REVIEWS_TAG, { expire: 0 })
  return r
})
