// Admin: a business's bills (see src/lib/bills.ts).
//
//   GET  /api/admin/bills?companyId=…      the business's bills, newest first
//   POST /api/admin/bills                  { action: create | update | send | cancel, … }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { BillError, billsLive, cancelBill, createBill, listBills, sendBill, updateBill } from '@/lib/bills'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
const caught = (e: unknown, what: string) => {
  if (e instanceof BillError) return fail(e.status, e.message.charAt(0).toUpperCase() + e.message.slice(1))
  console.error(`admin/bills ${what} failed:`, e)
  return fail(500, 'That did not work. Please try again.')
}

export async function GET(req: NextRequest) {
  try {
    if (!(await admin(req))) return fail(401, 'unauthorized')
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    if (!companyId) return fail(400, 'companyId is required')
    const [bills, live] = await Promise.all([listBills(companyId), billsLive()])
    return NextResponse.json({ ok: true, bills, canSend: live })
  } catch (e) { return caught(e, 'GET') }
}

export async function POST(req: NextRequest) {
  let action = ''
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    action = String(body.action ?? '')
    const billId = String(body.billId ?? '')
    if (action === 'create') return NextResponse.json({ ok: true, bill: await createBill({ companyId: String(body.companyId ?? ''), by, input: (body.bill ?? {}) as Record<string, unknown> }) })
    if (action === 'update') return NextResponse.json({ ok: true, bill: await updateBill({ billId, by, input: (body.bill ?? {}) as Record<string, unknown> }) })
    if (action === 'send') return NextResponse.json({ ok: true, bill: await sendBill({ billId, by }) })
    if (action === 'cancel') return NextResponse.json({ ok: true, bill: await cancelBill({ billId, by }) })
    return fail(400, 'unknown action')
  } catch (e) { return caught(e, action || 'POST') }
}
