// The app's server calls this when a Wave or Orange Money payment made on the
// website is paid or has failed (src/lib/web-pay-server.ts).
//   POST { paymentId, status }        Authorization: Bearer <NOTIFY_SECRET>
// The body is only a nudge: what counts is `web_payments/{id}.mobileMoney`,
// written by that server once pawaPay confirms. Safe to call again.
import { NextRequest, NextResponse, after } from 'next/server'
import { bearerMatches } from '@/lib/notify'
import { refreshPayment, sweepMobileMoney } from '@/lib/web-pay-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(req: NextRequest) {
  if (!bearerMatches(req.headers.get('authorization'), process.env.NOTIFY_SECRET)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const b = await req.json().catch(() => null) as { paymentId?: unknown; status?: unknown } | null
  // Any other paid one whose call to us was lost.
  after(() => sweepMobileMoney().catch(() => {}))
  try {
    const p = await refreshPayment(String(b?.paymentId ?? ''))
    if (!p) return NextResponse.json({ ok: false, error: 'payment not found' }, { status: 404 })
    // Told "paid" before the record says so: ask to be called again.
    if (b?.status === 'paid' && p.status !== 'paid' && p.status !== 'review') return NextResponse.json({ ok: false, error: 'not marked paid yet, call again' }, { status: 503 })
    return NextResponse.json({ ok: true, status: p.status, bookingId: p.bookingId ?? null })
  } catch (e) {
    console.error('pay/mobile-money failed:', e)
    return NextResponse.json({ ok: false, error: 'failed' }, { status: 500 })
  }
}
