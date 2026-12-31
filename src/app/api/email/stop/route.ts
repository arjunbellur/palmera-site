// Unsubscribe from the app emails (src/lib/app-invites.ts). POST only: mail
// scanners open every link, and must not unsubscribe anyone.
//   POST /api/email/stop?t=<token>    one click from the mail app, or the page's button
import { NextRequest, NextResponse } from 'next/server'
import { SITE } from '@/lib/email-templates'
import { stopInvites } from '@/lib/app-invites'

export const dynamic = 'force-dynamic'
const page = (req: NextRequest) => `/email/stop/${encodeURIComponent(req.nextUrl.searchParams.get('t') || '-')}`
export async function POST(req: NextRequest) {
  try {
    const ok = await stopInvites(req.nextUrl.searchParams.get('t'))
    if (req.nextUrl.searchParams.get('page')) return NextResponse.redirect(new URL(`${page(req)}?done=${ok ? 1 : 0}`, req.nextUrl.origin), 303)
    return NextResponse.json({ ok }, { status: ok ? 200 : 404 })
  } catch (e) { console.error('unsubscribe failed:', e); return NextResponse.json({ ok: false }, { status: 500 }) }
}
export const GET = (req: NextRequest) => NextResponse.redirect(new URL(page(req), SITE))
