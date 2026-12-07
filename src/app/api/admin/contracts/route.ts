// Admin: read and edit one partner's own copy of the Partnership Agreement.
// (Server side: src/lib/partner-contract.ts.)
//
//   GET  /api/admin/contracts?uid=<providerUid>   → the copy, and whether it is signed
//   POST /api/admin/contracts { action: 'save', uid, contract: { en, fr } }
//                             { action: 'reset', uid }      → back to the standard text
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { ContractError } from '@/lib/contract-shape'
import { contractState, resetContract, saveContract } from '@/lib/partner-contract'

export const dynamic = 'force-dynamic'

async function adminEmail(req: NextRequest): Promise<string | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  if (!token) return null
  adminDb() // initializes the admin app
  const decoded = await getAuth().verifyIdToken(token).catch(() => null)
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const caught = (e: unknown, what: string) => {
  if (e instanceof ContractError) return fail(e.status, e.message)
  console.error(`admin/contracts ${what} failed:`, e)
  return fail(500, 'That did not save. Please try again.')
}

export async function GET(req: NextRequest) {
  try {
    if (!(await adminEmail(req))) return fail(401, 'unauthorized')
    return NextResponse.json({ ok: true, ...(await contractState(req.nextUrl.searchParams.get('uid'))) })
  } catch (e) { return caught(e, 'GET') }
}

export async function POST(req: NextRequest) {
  let action = ''
  try {
    const by = await adminEmail(req)
    if (!by) return fail(401, 'unauthorized')
    const body = (await req.json().catch(() => null)) as { action?: unknown; uid?: unknown; contract?: unknown } | null
    action = String(body?.action ?? '')
    if (action === 'save') return NextResponse.json({ ok: true, ...(await saveContract(body?.uid, body?.contract, by)) })
    if (action === 'reset') { await resetContract(body?.uid, by); return NextResponse.json({ ok: true, custom: null }) }
    return fail(400, 'Unknown action.')
  } catch (e) { return caught(e, action || 'POST') }
}
