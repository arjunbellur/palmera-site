// Coordinates for a pasted Google Maps link (the listing editor calls this
// when the link itself carries none, e.g. a maps.app.goo.gl short link).
// Any signed-in dashboard user may call it; it only ever contacts Google Maps.
//
//   POST /api/maps/resolve { url } → { ok, pin: { lat, lng } | null }
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { resolveMapsLink } from '@/lib/maps-resolve'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    adminDb() // initializes the admin app
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
    const user = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
    if (!user) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
    const body = await req.json().catch(() => null) as { url?: unknown } | null
    const url = typeof body?.url === 'string' ? body.url.slice(0, 2000) : ''
    if (!url) return NextResponse.json({ ok: false, error: 'url is required' }, { status: 400 })
    return NextResponse.json({ ok: true, pin: await resolveMapsLink(url) })
  } catch (e) {
    console.error('maps/resolve failed:', e)
    return NextResponse.json({ ok: false, error: 'could not resolve' }, { status: 500 })
  }
}
