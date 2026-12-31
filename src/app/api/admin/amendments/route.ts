// Admin: amendments to signed agreements (server side: src/lib/amendments.ts).
//   GET  /api/admin/amendments?uid=<providerUid>    this partner's, and how many partners have signed
//   GET  /api/admin/amendments?waiting=1            signed by the partner, to countersign
//   POST { action: 'create', uid, text } | { action: 'update', id, text }
//        { action: 'delete' | 'send' | 'send_all' | 'email' | 'withdraw' | 'countersign', id }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { ContractError } from '@/lib/contract-shape'
import { amendmentsOf, amendmentsWith, countersignAmendment, createAmendment, deleteAmendment, emailAmendment, sendAmendment, sendToEveryone, signedPartners, updateAmendment, withdrawAmendment } from '@/lib/amendments'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
const caught = (e: unknown) => {
  if (e instanceof ContractError) return fail(e.status, e.message)
  console.error('admin/amendments failed:', e)
  return fail(500, 'That did not work. Please try again.')
}

export async function GET(req: NextRequest) {
  try {
    if (!(await admin(req))) return fail(401, 'unauthorized')
    if (req.nextUrl.searchParams.get('waiting')) return NextResponse.json({ ok: true, waiting: (await amendmentsWith('signed')).length })
    const uid = req.nextUrl.searchParams.get('uid') || ''
    const [amendments, partners] = await Promise.all([amendmentsOf(uid), signedPartners()])
    return NextResponse.json({ ok: true, amendments, partners: partners.map((p) => p.name) })
  } catch (e) { return caught(e) }
}

const ONE = { delete: deleteAmendment, send: sendAmendment, email: emailAmendment, withdraw: withdrawAmendment, countersign: countersignAmendment } as const
export async function POST(req: NextRequest) {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const action = String(b.action ?? '')
    if (action === 'create') return NextResponse.json({ ok: true, amendment: await createAmendment(b.uid, b.text, by) })
    if (action === 'update') return NextResponse.json({ ok: true, amendment: await updateAmendment(b.id, b.text, by) })
    if (action === 'send_all') return NextResponse.json({ ok: true, ...(await sendToEveryone(b.id, by)) })
    if (Object.hasOwn(ONE, action)) return NextResponse.json({ ok: true, amendment: await ONE[action as keyof typeof ONE](b.id, by) })
    return fail(400, 'Unknown action.')
  } catch (e) { return caught(e) }
}
