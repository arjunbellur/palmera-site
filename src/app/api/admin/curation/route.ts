// Admin: Handpicked for You (see src/lib/curation.ts).
//   GET  /api/admin/curation                    areas + every slot
//   POST /api/admin/curation { city, category, experienceId | null, from?, until? }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { CurationError, enabledAreas, getHandpicked, setHandpicked } from '@/lib/curation'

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
    const [areas, byCity] = await Promise.all([enabledAreas(), getHandpicked()])
    return NextResponse.json({ ok: true, areas, byCity })
  } catch (e) { console.error('admin/curation GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const r = await setHandpicked({ city: String(b.city ?? ''), category: String(b.category ?? ''), experienceId: b.experienceId ? String(b.experienceId) : null, from: b.from ? String(b.from) : null, until: b.until ? String(b.until) : null, by })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    if (e instanceof CurationError) return fail(400, e.message.charAt(0).toUpperCase() + e.message.slice(1))
    console.error('admin/curation POST failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
