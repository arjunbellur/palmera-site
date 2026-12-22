// Admin: the daily picks and the record of automatic pushes (Dec 21 #51, #61).
//   GET                          → { days, auto }
//   GET ?match=<listing id>      → { matched }
//   POST { date, experienceIds } → { days }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { PushError } from '@/lib/push-requests'
import { autoPushes, countMatches, getPicks, setPicks } from '@/lib/daily-picks'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const today = () => new Date().toISOString().slice(0, 10)
async function run(req: NextRequest, fn: (by: string) => Promise<NextResponse>) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!d?.email || !d.email_verified || !ADMIN_EMAILS.includes(d.email)) return fail(401, 'unauthorized')
    return await fn(d.email)
  } catch (e) {
    if (e instanceof PushError) return fail(e.status, e.message.charAt(0).toUpperCase() + e.message.slice(1))
    console.error('push-daily failed:', e); return fail(500, 'That did not work. Please try again.')
  }
}
export const GET = (req: NextRequest) => run(req, async () => {
  const id = req.nextUrl.searchParams.get('match')
  if (id) return NextResponse.json({ ok: true, matched: (await countMatches([id])).get(id)?.matched ?? 0 })
  const [days, auto] = await Promise.all([getPicks(today()), autoPushes()])
  return NextResponse.json({ ok: true, days, auto })
})
export const POST = (req: NextRequest) => run(req, async (by) => {
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  await setPicks(String(b.date ?? ''), b.experienceIds, by)
  return NextResponse.json({ ok: true, days: await getPicks(today()) })
})
