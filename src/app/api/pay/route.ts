// Web payments, for anyone holding a link (no account). The rules are in
// src/lib/web-pay-server.ts; this only carries the request and the answer.
//   POST { token, buyer, method?, lang }                         → { url }   a bill
//   POST { experienceId, items, buyer, ageConfirmed, method?, lang } → { url }   an event
//   GET  ?payment=<id>                                           → { status, … }
import { NextRequest, NextResponse, after } from 'next/server'
import { WebPayError } from '@/lib/web-pay'
import { refreshPayment, startBill, startEvent, sweepMobileMoney } from '@/lib/web-pay-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const answer = (e: unknown, fr: boolean) => {
  if (e instanceof WebPayError) return NextResponse.json({ ok: false, error: fr ? e.fr : e.message }, { status: e.status })
  console.error('pay failed:', e)
  return NextResponse.json({ ok: false, error: fr ? 'Cela n’a pas fonctionné. Réessayez.' : 'That did not work. Please try again.' }, { status: 500 })
}
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const lang = b.lang === 'en' ? 'en' : 'fr'
  try {
    const url = typeof b.token === 'string' ? await startBill(b.token, b.buyer, lang, b.method)
      : await startEvent({ experienceId: String(b.experienceId ?? ''), items: b.items, buyer: b.buyer, ageConfirmed: b.ageConfirmed, method: b.method, lang })
    after(() => sweepMobileMoney().catch(() => {}))
    return NextResponse.json({ ok: true, url })
  } catch (e) { return answer(e, lang === 'fr') }
}
export async function GET(req: NextRequest) {
  try {
    const p = await refreshPayment(req.nextUrl.searchParams.get('payment') || '')
    if (!p) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 })
    return NextResponse.json({ ok: true, status: p.status, bookingId: p.bookingId ?? null }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) { return answer(e, true) }
}
