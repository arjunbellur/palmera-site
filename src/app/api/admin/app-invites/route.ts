// Admin: the switch for the app emails to website guests (src/lib/app-invites.ts).
//   GET  /api/admin/app-invites
//   POST /api/admin/app-invites { on?: boolean, dailyLimit?: 70 | 0 }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { inviteSettings, saveInviteSettings } from '@/lib/app-invites'

export const dynamic = 'force-dynamic'
async function handle(req: NextRequest, save: boolean) {
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    adminDb()
    const who = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!who?.email || !who.email_verified || !ADMIN_EMAILS.includes(who.email)) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
    const settings = save ? await saveInviteSettings(await req.json().catch(() => ({})), who.email) : await inviteSettings()
    return NextResponse.json({ ok: true, settings })
  } catch (e) { console.error('admin/app-invites failed:', e); return NextResponse.json({ ok: false, error: 'That did not work. Please try again.' }, { status: 500 }) }
}
export const GET = (req: NextRequest) => handle(req, false)
export const POST = (req: NextRequest) => handle(req, true)
