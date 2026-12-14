// Admin: the bug reports partners sent (src/lib/bug-reports.ts).
//   GET  /api/admin/bugs            every report, newest first, + open count
//   GET  /api/admin/bugs?count=1    only how many are open (the menu badge)
//   POST /api/admin/bugs { id, status: 'open' | 'fixed' }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { BugError, listBugs, openBugCount, setBugStatus } from '@/lib/bug-reports'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}

export async function GET(req: NextRequest) {
  try {
    if (!(await admin(req))) return fail(401, 'unauthorized')
    if (req.nextUrl.searchParams.get('count')) return NextResponse.json({ ok: true, open: await openBugCount() })
    const bugs = await listBugs()
    return NextResponse.json({ ok: true, bugs, open: bugs.filter((b) => b.status === 'open').length })
  } catch (e) { console.error('admin/bugs GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const r = await setBugStatus({ id: String(b.id ?? ''), status: b.status === 'fixed' ? 'fixed' : 'open', by })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    if (e instanceof BugError) return fail(e.status, e.message)
    console.error('admin/bugs POST failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
