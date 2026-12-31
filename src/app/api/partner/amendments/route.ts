// The signed-in partner's amendments: read them, and sign one.
// (Server side: src/lib/amendments.ts. The collection has no client rule.)
//   GET  /api/partner/amendments
//   POST /api/partner/amendments { id, versionId, typedSignature, signatoryRole, accepted, locale }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ContractError } from '@/lib/contract-shape'
import { amendmentsForPartner, signAmendment } from '@/lib/amendments'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, sign: boolean) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const who = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!who?.uid) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
    if (sign) return NextResponse.json({ ok: true, amendment: await signAmendment(who.uid, await req.json().catch(() => ({}))) })
    return NextResponse.json({ ok: true, amendments: await amendmentsForPartner(who.uid) })
  } catch (e) {
    if (e instanceof ContractError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status })
    console.error('partner/amendments failed:', e)
    return NextResponse.json({ ok: false, error: 'That did not work. Please try again.' }, { status: 500 })
  }
}
export const GET = (req: NextRequest) => handle(req, false)
export const POST = (req: NextRequest) => handle(req, true)
