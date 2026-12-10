// Twilio's delivery reports for the WhatsApp booking alerts.
//
// Each alert is sent with its own report address: this route plus the slot
// it was logged under and a token only we can compute (whatsapp.ts). So a
// report needs no lookup, and a made-up one is refused. Twilio posts a form
// with `MessageStatus` (queued, sent, delivered, read, failed, undelivered)
// and, on failure, `ErrorCode`.
//
//   POST /api/whatsapp/status?slot=<email_log id>&k=<token>
import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { deliveryAdvances, statusTokenMatches } from '@/lib/whatsapp'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const slot = req.nextUrl.searchParams.get('slot') || ''
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(slot) || !statusTokenMatches(slot, req.nextUrl.searchParams.get('k'))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const form = await req.formData().catch(() => null)
  const status = String(form?.get('MessageStatus') || '').toLowerCase()
  const errorCode = String(form?.get('ErrorCode') || '').replace(/\D/g, '').slice(0, 8)
  if (!status) return NextResponse.json({ ok: true, ignored: 'no status' })
  try {
    const ref = adminDb().collection('email_log').doc(slot)
    await adminDb().runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const row = snap.data()
      if (!row || row.channel !== 'whatsapp' || !deliveryAdvances(row.delivery, status)) return
      tx.update(ref, { delivery: status, deliveryAt: new Date(), ...(errorCode ? { deliveryError: errorCode } : {}) })
    })
  } catch (e) {
    // Answer 200 regardless: a retry storm from Twilio helps nobody.
    console.error('whatsapp status failed', slot, e)
  }
  return NextResponse.json({ ok: true })
}
