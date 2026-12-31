// A business's codes, for its owner or a Palmera admin (src/lib/discounts.ts).
// While admin_settings/discounts.live is off, only Palmera gets an answer.
//   GET  ?companyId=…
//   POST { companyId, action: 'create', code, kind, value, experienceIds, optionIds, maxUses, expiresAt, who }
//        who: null = everyone, else [ 'g:<past guest>' | 'c:<client on the list>' ]
//        { action: 'pause' | 'resume', code }
//        { action: 'settings', live }             Palmera only
import { NextRequest, NextResponse } from 'next/server'
import { businessCaller } from '@/lib/business-caller'
import { DiscountError, createCode, discountsLive, listCodes, listingsFor, setCodeActive, setDiscountsLive } from '@/lib/discounts'
import { uidsOfClients } from '@/lib/client-lists'
import { pastGuests } from '@/lib/vips'

export const dynamic = 'force-dynamic'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const caught = (e: unknown) => { if (e instanceof DiscountError) return fail(e.status, e.message); console.error('codes failed:', e); return fail(500, 'That did not work. Please try again.') }

export async function GET(req: NextRequest) {
  try {
    const companyId = req.nextUrl.searchParams.get('companyId') || ''
    const who = await businessCaller(req, companyId)
    if (!who) return who === null ? fail(401, 'unauthorized') : fail(403, 'This business is not yours to manage.')
    const live = await discountsLive()
    if (!live && !who.admin) return NextResponse.json({ ok: true, live, admin: false, codes: [], listings: [] })
    const [codes, listings] = await Promise.all([listCodes(companyId), listingsFor(companyId)])
    return NextResponse.json({ ok: true, live, admin: who.admin, codes, listings })
  } catch (e) { return caught(e) }
}
export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = String(b.companyId ?? '')
    const who = await businessCaller(req, companyId)
    if (!who) return who === null ? fail(401, 'unauthorized') : fail(403, 'This business is not yours to manage.')
    if (!who.admin && (b.action === 'settings' || !(await discountsLive()))) return fail(403, 'Codes are not open yet.')
    if (b.action === 'settings') return NextResponse.json({ ok: true, live: await setDiscountsLive(b.live === true, who.by) })
    if (b.action === 'pause' || b.action === 'resume') return NextResponse.json({ ok: true, code: await setCodeActive(companyId, b.code, b.action === 'resume', who.by) })
    if (b.action !== 'create') return fail(400, 'Unknown action.')
    let members: string[] | null = null
    if (b.who !== null && b.who !== undefined) {
      // Only people the business already knows: its past guests, and its own list.
      const keys = (Array.isArray(b.who) ? b.who : []).map(String), of = (p: string) => keys.filter((k) => k.startsWith(p)).map((k) => k.slice(2))
      const known = new Set((of('g:').length ? await pastGuests(companyId) : []).map((g) => g.uid))
      members = [...new Set([...of('g:').filter((u) => known.has(u)), ...(of('c:').length ? await uidsOfClients(companyId, of('c:')) : [])])]
    }
    return NextResponse.json({ ok: true, code: await createCode({ companyId, by: who.by, code: b.code, kind: b.kind, value: b.value, experienceIds: b.experienceIds, optionIds: b.optionIds, maxUses: b.maxUses, expiresAt: b.expiresAt, members }) })
  } catch (e) { return caught(e) }
}
