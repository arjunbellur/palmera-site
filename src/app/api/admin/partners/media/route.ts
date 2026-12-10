// Admin: add a business's logo, cover photo or a gallery photo on its behalf.
// The storage rules let only the partner write to their own folder, so the
// file comes here and is stored with the Admin SDK. The browser shrinks each
// photo first, so a request stays under the platform's body limit.
//
//   POST /api/admin/partners/media   multipart: companyId, slot = logo | cover | gallery, file
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { PartnerError, COMPANY_GALLERY_MAX, companyOwner, setCompanyMedia } from '@/lib/admin-partners'
import { MediaError, storePhotoBytes } from '@/lib/media-import'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

export async function POST(req: NextRequest) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    const by = decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
    if (!by) return fail(401, 'unauthorized')

    const data = await req.formData().catch(() => null)
    const file = data?.get('file')
    const slot = String(data?.get('slot') ?? '')
    const companyId = String(data?.get('companyId') ?? '')
    if (!(file instanceof Blob)) return fail(400, 'No photo was received.')
    if (!['logo', 'cover', 'gallery'].includes(slot)) return fail(400, 'unknown photo slot')

    const owner = await companyOwner(companyId)
    const url = await storePhotoBytes(Buffer.from(await file.arrayBuffer()), owner, `company_${companyId}_${slot}`)
    if (slot === 'gallery') {
      const snap = await adminDb().collection('companies').doc(companyId).get()
      const gallery: string[] = Array.isArray(snap.data()?.gallery) ? snap.data()!.gallery : []
      if (gallery.length >= COMPANY_GALLERY_MAX) return fail(400, `The gallery holds ${COMPANY_GALLERY_MAX} photos. Remove one to add another.`)
      return NextResponse.json({ ok: true, ...(await setCompanyMedia({ companyId, by, gallery: [...gallery, url] })) })
    }
    return NextResponse.json({ ok: true, ...(await setCompanyMedia({ companyId, by, ...(slot === 'logo' ? { logo: url } : { heroPhoto: url }) })) })
  } catch (e) {
    if (e instanceof PartnerError) return fail(e.status, e.message)
    if (e instanceof MediaError) return fail(415, e.message)
    console.error('admin company media failed:', e)
    return fail(500, 'The photo could not be added. Please try again.')
  }
}
