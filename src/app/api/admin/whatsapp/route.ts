// Admin: is the WhatsApp booking alert ready, and a test send.
//
//   GET  /api/admin/whatsapp   what is connected, each template's review
//                              status at WhatsApp, how many businesses have
//                              a number to send to
//   POST /api/admin/whatsapp   { to, kind, lang } → one template, filled with
//                              sample values, to the number the admin typed
//
// Both need the admin's Firebase ID token. No secret is ever returned: the
// connection rows are yes/no, the sender is the public WhatsApp number.
import { NextRequest, NextResponse } from 'next/server'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { alertWhatsApp, sendableWhatsApp } from '@/lib/contact'
import {
  WA_TEMPLATES, whatsappConfig, whatsappTemplates, pickTemplate, whatsappVariables, sendWhatsApp,
  partnerWhatsAppOff, maskPhone, actionRef, TEST_BOOKING_ID, type WaKind,
} from '@/lib/whatsapp'

export const dynamic = 'force-dynamic'

async function adminEmail(req: NextRequest): Promise<string | null> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  if (!token) return null
  adminDb()
  const { getAuth } = await import('firebase-admin/auth')
  const decoded = await getAuth().verifyIdToken(token).catch(() => null)
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
const KINDS = Object.keys(WA_TEMPLATES) as WaKind[]

export async function GET(req: NextRequest) {
  if (!(await adminEmail(req).catch(() => null))) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  try {
    const cfg = whatsappConfig()
    let templatesError = ''
    const list = cfg.ready ? await whatsappTemplates({ fresh: true }).catch((e) => { templatesError = (e instanceof Error ? e.message : String(e)).slice(0, 160); return [] }) : []
    const row = (name: string, optional: boolean) => (['fr', 'en'] as const).map((lang) => {
      const t = list.find((x) => x.name === name && x.lang === lang)
      return { name, lang, optional, status: t ? (t.status || 'listed') : 'missing' }
    })
    const templates = KINDS.flatMap((k) => [...row(WA_TEMPLATES[k].name, false), ...[WA_TEMPLATES[k].noTotal, WA_TEMPLATES[k].reply, WA_TEMPLATES[k].replyNoTotal].filter((n): n is string => !!n).flatMap((n) => row(n, true))])

    // Who can be reached: businesses with a live listing.
    const db = adminDb()
    const [exps, cos, provs] = await Promise.all([
      db.collection('experiences').where('active', '==', true).select('companyId').get(),
      db.collection('companies').get(),
      db.collection('providers').get(),
    ])
    const live = new Set(exps.docs.map((d) => String(d.data().companyId || '')))
    const providers = new Map(provs.docs.map((d) => [d.id, d.data()]))
    const businesses = cos.docs.filter((d) => live.has(d.id)).map((d) => {
      const c = d.data(); const p = providers.get(String(c.providerId || ''))
      return { id: d.id, name: String(c.name || ''), number: !!alertWhatsApp(p, c), off: partnerWhatsAppOff(p) }
    }).sort((a, z) => Number(a.number) - Number(z.number) || a.name.localeCompare(z.name))

    const required = templates.filter((t) => !t.optional)
    return NextResponse.json({
      ok: true,
      connected: cfg.ready,
      missing: [!cfg.accountSid && 'TWILIO_ACCOUNT_SID', !cfg.keySid && 'TWILIO_API_KEY_SID', !cfg.keySecret && 'TWILIO_API_KEY_SECRET', !cfg.from && 'TWILIO_WHATSAPP_FROM'].filter(Boolean),
      sender: cfg.from.replace(/^whatsapp:/, ''),
      reports: !!process.env.NOTIFY_SECRET,
      replies: !!(process.env.TWILIO_AUTH_TOKEN || '').trim(),
      templates, templatesError,
      approved: required.filter((t) => t.status === 'approved' || t.status === 'listed').length, required: required.length,
      businesses,
    })
  } catch (e) {
    console.error('admin/whatsapp failed:', e)
    return NextResponse.json({ ok: false, error: 'Could not read the WhatsApp status.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const by = await adminEmail(req).catch(() => null)
  if (!by) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null) as { to?: unknown; kind?: unknown; lang?: unknown } | null
  const to = sendableWhatsApp(body?.to)
  const kind = KINDS.includes(body?.kind as WaKind) ? body!.kind as WaKind : 'request'
  const lang = body?.lang === 'en' ? 'en' : 'fr'
  if (!to) return NextResponse.json({ ok: false, error: 'Type the number with its country code, like +221 77 123 45 67.' }, { status: 400 })
  if (!whatsappConfig().ready) return NextResponse.json({ ok: false, error: 'WhatsApp is not connected yet.' }, { status: 400 })
  try {
    // A sample booking: tomorrow at 20:00 in Dakar, four guests, a paid total.
    const when = new Date(); when.setUTCDate(when.getUTCDate() + 1); when.setUTCHours(20, 0, 0, 0)
    const sample = { customerName: 'Awa Ndiaye', title: lang === 'fr' ? 'Dîner (message test)' : 'Dinner (test message)', scheduledFor: when, guestCount: 4, bookingTotal: 60000 }
    const ref = actionRef(TEST_BOOKING_ID)
    const picked = pickTemplate(await whatsappTemplates({ fresh: true }), kind, lang, true, { buttons: !!ref })
    if (!picked.template) return NextResponse.json({ ok: false, error: `Cannot send yet: ${picked.reason}.` }, { status: 400 })
    const slot = `watest_${Date.now()}`
    const sent = await sendWhatsApp({ to, contentSid: picked.template.sid, variables: whatsappVariables(kind, sample, lang, picked.withTotal, picked.buttons ? ref : undefined), slot })
    await adminDb().collection('email_log').doc(slot).set({ channel: 'whatsapp', kind: `wa_${kind}`, via: 'test', to, template: picked.template.name, lang, sid: sent.sid, title: sample.title, sentAt: new Date(), by }, { merge: true })
    return NextResponse.json({ ok: true, to: maskPhone(to), template: picked.template.name })
  } catch (e) {
    const reason = (e instanceof Error ? e.message : String(e)).slice(0, 200)
    console.error('admin/whatsapp test failed:', reason)
    return NextResponse.json({ ok: false, error: `Twilio did not accept it: ${reason}` }, { status: 502 })
  }
}
