// Admin: Handpicked for You (see src/lib/curation.ts).
//   GET  /api/admin/curation                    areas + each area's ordered picks
//   GET  /api/admin/curation?list=featured | new   the other two paid spots
//   POST /api/admin/curation { list: 'featured', city, picks } | { list: 'new', picks: [{ companyId, from?, until?, note? }] }
//   POST /api/admin/curation { orderKey, ids: [experienceId] }                     pins the order of one list ([] clears it)
//   POST /api/admin/curation { city, picks: [{ experienceId, from?, until?, note? }] }   replaces that area's list, in this order
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { CurationError, enabledAreas, getHandpickedPicks, saveHandpickedPicks, getOrdering, saveOrdering, getFeatured, saveFeaturedPicks, getNotes, withNotes, newOnPalmera, saveNewPicks } from '@/lib/curation'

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
    const list = req.nextUrl.searchParams.get('list')
    if (list === 'new') return NextResponse.json({ ok: true, ...await newOnPalmera() })
    if (list === 'featured') {
      const [areas, f, notes] = await Promise.all([enabledAreas(), getFeatured(), getNotes()])
      return NextResponse.json({ ok: true, areas, now: f.now, picks: Object.fromEntries(Object.entries(f.picks).map(([a, p]) => [a, withNotes(`featured:${a}:`, p, (x) => x.experienceId, notes)])) })
    }
    const [areas, picks, lists, notes] = await Promise.all([enabledAreas(), getHandpickedPicks(), getOrdering(), getNotes()])
    return NextResponse.json({ ok: true, areas, lists, picks: Object.fromEntries(Object.entries(picks).map(([a, p]) => [a, withNotes(`handpicked:${a}:`, p, (x) => x.experienceId, notes)])) })
  } catch (e) { console.error('admin/curation GET failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export async function POST(req: NextRequest) {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    // { orderKey, ids } pins the order of one list ([] = back to the default).
    if (typeof b.orderKey === 'string') {
      const r = await saveOrdering({ key: b.orderKey, ids: Array.isArray(b.ids) ? b.ids.map(String) : [], by })
      return NextResponse.json({ ok: true, ...r })
    }
    const list = Array.isArray(b.picks) ? b.picks as Record<string, unknown>[] : []
    const when = (p: Record<string, unknown>) => ({ from: p?.from ? String(p.from) : null, until: p?.until ? String(p.until) : null, note: typeof p?.note === 'string' ? p.note : undefined })
    if (b.list === 'new') { await saveNewPicks({ by, picks: list.map((p) => ({ companyId: String(p?.companyId ?? ''), ...when(p) })) }); return NextResponse.json({ ok: true, ...await newOnPalmera() }) }
    const args = { city: String(b.city ?? ''), by, picks: list.map((p) => ({ experienceId: String(p?.experienceId ?? ''), ...when(p) })) }
    const r = b.list === 'featured' ? await saveFeaturedPicks(args) : await saveHandpickedPicks(args)
    const notes = await getNotes()
    return NextResponse.json({ ok: true, ...r, picks: withNotes(`${b.list === 'featured' ? 'featured' : 'handpicked'}:${r.city}:`, r.picks as { experienceId: string }[], (x) => x.experienceId, notes) })
  } catch (e) {
    if (e instanceof CurationError) return fail(400, e.message.charAt(0).toUpperCase() + e.message.slice(1))
    console.error('admin/curation POST failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
