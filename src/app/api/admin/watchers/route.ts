// Admin: who at Palmera gets a WhatsApp about every new reservation
// (src/lib/whatsapp.ts, "Palmera's own copy"). Numbers come back masked.
//   GET    /api/admin/watchers
//   POST   /api/admin/watchers { phone, name, lang? }     add
//   DELETE /api/admin/watchers { index }                  remove
import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { sendableWhatsApp } from '@/lib/contact'
import { getWatchers, saveWatchers, maskPhone, MAX_WATCHERS, whatsappConfig } from '@/lib/whatsapp'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
async function admin(req: NextRequest) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const decoded = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  return decoded?.email && decoded.email_verified && ADMIN_EMAILS.includes(decoded.email) ? decoded.email : null
}
const view = (list: Awaited<ReturnType<typeof getWatchers>>) => list.map((w) => ({ name: w.name, phone: maskPhone(w.phone), lang: w.lang }))

async function handle(req: NextRequest, method: 'GET' | 'POST' | 'DELETE') {
  try {
    const by = await admin(req)
    if (!by) return fail(401, 'unauthorized')
    const db = adminDb()
    const list = await getWatchers(db)
    if (method === 'GET') return NextResponse.json({ ok: true, watchers: view(list), ready: whatsappConfig().ready })
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    if (method === 'DELETE') {
      const i = Number(b.index)
      if (!Number.isInteger(i) || i < 0 || i >= list.length) return fail(400, 'That number is not in the list.')
      list.splice(i, 1)
    } else {
      const phone = sendableWhatsApp(b.phone)
      if (!phone || !String(b.phone ?? '').trim().startsWith('+')) return fail(400, 'Type the number with its country code, for example +221 77 123 45 67.')
      if (list.some((w) => w.phone === phone)) return fail(400, 'That number is already in the list.')
      if (list.length >= MAX_WATCHERS) return fail(400, `At most ${MAX_WATCHERS} numbers.`)
      list.push({ phone, name: String(b.name ?? '').trim().slice(0, 60), lang: b.lang === 'fr' ? 'fr' : 'en' })
    }
    await saveWatchers(db, list, by)
    await db.collection('admin_actions').add({ kind: method === 'DELETE' ? 'whatsapp_watcher_removed' : 'whatsapp_watcher_added', by, at: new Date() })
    return NextResponse.json({ ok: true, watchers: view(list), ready: whatsappConfig().ready })
  } catch (e) { console.error('admin/watchers failed:', e); return fail(500, 'That did not work. Please try again.') }
}
export const GET = (req: NextRequest) => handle(req, 'GET')
export const POST = (req: NextRequest) => handle(req, 'POST')
export const DELETE = (req: NextRequest) => handle(req, 'DELETE')
