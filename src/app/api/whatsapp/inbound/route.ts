// A partner answered one of the WhatsApp booking alerts.
//
// The sender number is not a conversation: nobody reads it. So Twilio posts
// each incoming message here and we answer, once a day per number, with
// where to go instead (the reservations screen). The message itself is kept
// in the log so an admin can see what the partner wrote.
//
// Twilio signs the request with the account's Auth Token; without a valid
// signature nothing is read, written or answered. Needs TWILIO_AUTH_TOKEN.
//
//   POST /api/whatsapp/inbound      (set as the sender's incoming-message URL,
//                                    exactly https://www.palmeraexp.com/api/whatsapp/inbound)
import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { SITE } from '@/lib/email-templates'
import { answerInboundWhatsApp, twilioSignatureValid } from '@/lib/whatsapp'

export const dynamic = 'force-dynamic'

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const twiml = (message?: string) => new NextResponse(
  `<?xml version="1.0" encoding="UTF-8"?><Response>${message ? `<Message>${xml(message)}</Message>` : ''}</Response>`,
  { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } },
)

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null)
  const params: Record<string, string> = {}
  form?.forEach((v, k) => { if (typeof v === 'string') params[k] = v })
  // Signed over the public address Twilio called, not whatever host served it.
  const url = `${SITE}${req.nextUrl.pathname}${req.nextUrl.search}`
  if (!twilioSignatureValid(url, params, req.headers.get('x-twilio-signature'))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  try {
    const { reply } = await answerInboundWhatsApp(adminDb(), params)
    return twiml(reply)
  } catch (e) {
    // Say nothing rather than fail: Twilio would retry, and the partner
    // must not get an error message.
    console.error('whatsapp inbound failed', e)
    return twiml()
  }
}
