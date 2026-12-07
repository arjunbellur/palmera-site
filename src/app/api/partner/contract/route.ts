// The signed-in partner's own copy of the Partnership Agreement, when Palmera
// prepared one for them. `custom: null` means they get the standard text.
// (Server side: src/lib/partner-contract.ts. The collection has no client rule.)
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { contractForPartner } from '@/lib/partner-contract'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb() // initializes the admin app
    const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!decoded?.uid) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
    return NextResponse.json({ ok: true, custom: await contractForPartner(decoded.uid) })
  } catch (e) {
    console.error('partner/contract failed:', e)
    return NextResponse.json({ ok: false, error: 'The agreement could not be loaded.' }, { status: 500 })
  }
}
