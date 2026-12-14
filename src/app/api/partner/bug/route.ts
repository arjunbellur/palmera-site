// Partner portal: report a bug, with an optional screenshot (src/lib/bug-reports.ts).
//   POST /api/partner/bug { text, page, companyId?, role?, device?, screen?, locale?, screenshot? (data URL) }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { BugError, createBug } from '@/lib/bug-reports'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

export async function POST(req: NextRequest) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!decoded?.uid) return fail(401, 'unauthorized')
    const body = await req.json().catch(() => null) as Record<string, unknown> | null
    if (!body) return fail(400, 'The screenshot is too large.')
    const r = await createBug({ uid: decoded.uid, email: decoded.email || '', body })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    if (e instanceof BugError) return fail(e.status, e.message)
    console.error('partner/bug failed:', e); return fail(500, 'That did not send. Please try again.')
  }
}
