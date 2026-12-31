// Admin: set a partner up on their behalf. The Firestore rules let a partner
// write only their own provider and company docs, so these go through the
// Admin SDK after checking the caller is a Palmera admin. Every write is
// recorded in `admin_actions`.
//
//   GET  /api/admin/partners?uid=…   → the partner's login state
//   POST /api/admin/partners { action: 'create', person, company }
//                            { action: 'add_company', providerId, company }
//                            { action: 'duplicate_company', companyId }
//                            { action: 'update_person', uid, patch }
//                            { action: 'intake_link', companyId, lang }   → the partner form link (shown once)
//                            { action: 'company_media', companyId, logo?, heroPhoto?, gallery? }   → remove or reorder
//                            { action: 'delete_listing', listingId }
//                            { action: 'delete_partner', uid, confirm, print }   → for good; `confirm` and `print` come from the plan
//   GET  /api/admin/partners?remove=<uid>   → what deleting that partner would take, and what stops it
//   GET  /api/admin/partners?intake=<companyId>   → the partner form's answers
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { PartnerError, addCompany, createPartner, deleteListing, duplicateCompany, loginStatus, partnerId, setCompanyMedia, updatePerson } from '@/lib/admin-partners'
import { deletePartner, planDeletion } from '@/lib/delete-partner'
import { IntakeError, createIntakeLink, intakeForCompany } from '@/lib/partner-intake'

export const dynamic = 'force-dynamic'
export const maxDuration = 300 // deleting a partner removes every file one by one

async function adminEmail(req: NextRequest): Promise<string | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  if (!token) return null
  adminDb() // initializes the admin app
  const decoded = await getAuth().verifyIdToken(token).catch(() => null)
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const caught = (e: unknown, what: string) => {
  if (e instanceof PartnerError || e instanceof IntakeError) return fail(e.status, e.message)
  console.error(`admin/partners ${what} failed:`, e)
  return fail(500, 'That did not save. Please try again.')
}

export async function GET(req: NextRequest) {
  try {
    if (!(await adminEmail(req))) return fail(401, 'unauthorized')
    const intake = req.nextUrl.searchParams.get('intake')
    const remove = req.nextUrl.searchParams.get('remove')
    if (remove) return NextResponse.json({ ok: true, plan: await planDeletion(remove) })
    if (intake) return NextResponse.json({ ok: true, form: await intakeForCompany(partnerId(intake, 'companyId')) })
    return NextResponse.json({ ok: true, login: await loginStatus(req.nextUrl.searchParams.get('uid') || '') })
  } catch (e) { return caught(e, 'GET') }
}

export async function POST(req: NextRequest) {
  let action = ''
  try {
    const by = await adminEmail(req)
    if (!by) return fail(401, 'unauthorized')
    const body = obj(await req.json().catch(() => null))
    action = String(body.action ?? '')
    if (action === 'create') {
      const r = await createPartner({ person: obj(body.person), company: obj(body.company), by, via: 'admin' })
      return NextResponse.json({ ok: true, uid: r.uid, companyId: r.companyId, reusedLogin: r.reusedLogin })
    }
    if (action === 'add_company') {
      const r = await addCompany({ providerId: String(body.providerId ?? ''), company: obj(body.company), by, via: 'admin' })
      return NextResponse.json({ ok: true, companyId: r.companyId })
    }
    if (action === 'duplicate_company') {
      const r = await duplicateCompany({ companyId: String(body.companyId ?? ''), by })
      return NextResponse.json({ ok: true, ...r })
    }
    if (action === 'update_person') {
      const r = await updatePerson({ uid: String(body.uid ?? ''), patch: obj(body.patch), by })
      return NextResponse.json({ ok: true, ...r })
    }
    if (action === 'intake_link') {
      const r = await createIntakeLink({ companyId: partnerId(body.companyId, 'companyId'), by, origin: req.nextUrl.origin, lang: body.lang === 'en' ? 'en' : 'fr' })
      return NextResponse.json({ ok: true, ...r })
    }
    if (action === 'company_media') {
      // Remove or reorder. New photos arrive through /api/admin/partners/media.
      const str = (v: unknown) => (v === null ? null : typeof v === 'string' ? v : undefined)
      const r = await setCompanyMedia({
        companyId: String(body.companyId ?? ''), by,
        logo: 'logo' in body ? str(body.logo) : undefined,
        heroPhoto: 'heroPhoto' in body ? str(body.heroPhoto) : undefined,
        gallery: Array.isArray(body.gallery) ? body.gallery.map(String) : undefined,
      })
      return NextResponse.json({ ok: true, ...r })
    }
    if (action === 'delete_listing') {
      const r = await deleteListing({ listingId: String(body.listingId ?? ''), by })
      return NextResponse.json({ ok: true, ...r })
    }
    if (action === 'delete_partner') {
      const r = await deletePartner({ uid: body.uid, confirm: body.confirm, print: body.print, by })
      return NextResponse.json({ ok: true, ...r })
    }
    return fail(400, 'unknown action')
  } catch (e) { return caught(e, action || 'POST') }
}
