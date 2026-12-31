// A business's client list, for its owner or a Palmera admin (src/lib/client-lists.ts).
//   GET  ?companyId=…
//   POST { companyId, action: 'import', file | text }
//        { action: 'remove', clientIds }
//        { action: 'preview', experienceId, lang, message }
//        { action: 'invite', experienceId, clientIds, lang, message, consent: true }
//        { action: 'send' }                       the next few in line
//        { action: 'settings', live?, perDay?, perList? }   Palmera only
import { NextRequest, NextResponse } from 'next/server'
import { businessCaller } from '@/lib/business-caller'
import { ClientListError, clientInviteSettings, importClients, previewInvite, queueInvites, readClientList, readClients, removeClients, saveClientInviteSettings, sendQueued } from '@/lib/client-lists'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const caught = (e: unknown) => { if (e instanceof ClientListError) return fail(e.status, e.message); console.error('client list failed:', e); return fail(500, 'That did not work. Please try again.') }

export async function GET(req: NextRequest) {
  try {
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    const who = await businessCaller(req, companyId)
    if (!who) return who === null ? fail(401, 'unauthorized') : fail(403, 'This business is not yours to manage.')
    const [view, settings] = await Promise.all([readClientList(companyId), who.admin ? clientInviteSettings() : null])
    return NextResponse.json({ ok: true, ...view, ...(settings ? { settings } : {}) })
  } catch (e) { return caught(e) }
}
export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? '')
    const who = await businessCaller(req, companyId)
    if (!who) return who === null ? fail(401, 'unauthorized') : fail(403, 'This business is not yours to manage.')
    switch (b.action) {
      case 'import': { const r = readClients(b); return NextResponse.json({ ok: true, ...await importClients({ companyId, by: who.by, clients: r.clients }), skipped: r.skipped }) }
      case 'remove': return NextResponse.json({ ok: true, removed: await removeClients(companyId, b.clientIds, who.by) })
      case 'preview': return NextResponse.json({ ok: true, ...await previewInvite({ companyId, experienceId: b.experienceId, lang: b.lang, message: b.message }) })
      case 'invite': return NextResponse.json({ ok: true, ...await queueInvites({ companyId, by: who.by, experienceId: b.experienceId, clientIds: b.clientIds, lang: b.lang, message: b.message, consent: b.consent }) })
      case 'send': return NextResponse.json({ ok: true, ...await sendQueued(companyId) })
      case 'settings': return who.admin ? NextResponse.json({ ok: true, settings: await saveClientInviteSettings(b, who.by) }) : fail(403, 'Only Palmera can change this.')
      default: return fail(400, 'Unknown action.')
    }
  } catch (e) { return caught(e) }
}
