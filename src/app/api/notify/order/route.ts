// The app's server tells us about something bought AFTER the booking (Add
// to my booking: drinks, a table, extra guests), so the venue's bartenders
// and waiters get their WhatsApp (Jordan, Dec 19 #47).
//   POST { bookingId, orderId, items: [{ name, quantity }] }
//   Authorization: Bearer <NOTIFY_SECRET>   (?dry=1 sends nothing)
// One message per person per orderId; a retry sends nothing twice.
import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { bearerMatches } from '@/lib/notify'
import { alertStaffWhatsApp } from '@/lib/whatsapp'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get('authorization'), process.env.NOTIFY_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const dry = req.nextUrl.searchParams.get('dry') === '1'
  const body = await req.json().catch(() => null) as { bookingId?: unknown; orderId?: unknown; items?: unknown } | null
  const ok = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(v)
  const items = (Array.isArray(body?.items) ? body!.items : []).flatMap((i: Record<string, unknown>) => {
    const name = String(i?.name || '').trim().slice(0, 80)
    return name ? [{ name, quantity: Math.min(99, Math.max(1, Math.round(Number(i?.quantity) || 1))) }] : []
  }).slice(0, 20)
  if (!ok(body?.bookingId) || !ok(body?.orderId) || items.length === 0) return NextResponse.json({ ok: false, error: 'bad request: { bookingId, orderId, items: [{ name, quantity }] } required' }, { status: 400 })
  try {
    const db = adminDb()
    const snap = await db.collection('bookings').doc(body.bookingId).get()
    if (!snap.exists) return NextResponse.json({ ok: false, error: 'booking not found' }, { status: 404 })
    const b = snap.data()!
    const companyId = String(b.companyId || '')
    const company = companyId ? (await db.collection('companies').doc(companyId).get()).data() : undefined
    const whatsapp = await alertStaffWhatsApp(db, { bookingId: body.bookingId, b, company, companyId, items, orderId: body.orderId, dry })
    return NextResponse.json({ ok: true, dry, whatsapp })
  } catch (e) {
    console.error('notify/order failed:', e)
    return NextResponse.json({ ok: false, error: 'failed' }, { status: 500 })
  }
}
