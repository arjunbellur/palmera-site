// A business's own guest photos, for its owner, Admins and Managers.
//   GET  ?companyId=…                               → { photos, listings, max }
//   POST { companyId, reviewId, url, listingId }    → adds it to one of its listings
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { personName, writeActivity } from '@/lib/activity-server'
import { ReviewError } from '@/lib/reviews'
import { addPhotoToListing, libraryRole, photoLibrary } from '@/lib/guest-photos'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function handle(req: NextRequest, companyId: string, run: (who: { uid: string; email: string; role: string }) => Promise<object>) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!d?.uid) return fail(401, 'unauthorized')
    // Palmera, looking at the business's own dashboard.
    const role = d.email && d.email_verified && ADMIN_EMAILS.includes(d.email) ? 'palmera' : await libraryRole(d.uid, companyId)
    if (!role || !companyId) return fail(403, 'This business is not yours to manage.')
    return NextResponse.json({ ok: true, ...(await run({ uid: d.uid, email: d.email || '', role })) })
  } catch (e) {
    if (e instanceof ReviewError) return fail(e.status, e.message)
    console.error('partner/guest-photos failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
export async function GET(req: NextRequest) {
  const companyId = req.nextUrl.searchParams.get('companyId') || ''
  return handle(req, companyId, () => photoLibrary(companyId))
}
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => null) ?? {}) as Record<string, unknown>
  const companyId = String(b.companyId ?? '')
  return handle(req, companyId, async (who) => {
    const r = await addPhotoToListing({ reviewId: String(b.reviewId ?? ''), url: String(b.url ?? ''), listingId: String(b.listingId ?? ''), companyId, by: who.role === 'palmera' ? who.email : `partner:${who.uid}` })
    // The photo is saved: a log line that fails must not say otherwise.
    try {
      const name = who.role === 'palmera' ? 'Palmera' : await personName(companyId, who.uid, who.email, who.role === 'owner')
      await writeActivity(companyId, who.uid, { who: name.slice(0, 80), role: who.role, kind: 'listing', action: 'changed', title: r.title.slice(0, 160), changes: r.changes })
    } catch (e) { console.error('guest photo log failed:', e) }
    return { count: r.count }
  })
}
