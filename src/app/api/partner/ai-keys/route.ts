// A business connects its own Claude (Jordan, Dec 21 #56). Owner or team
// Admin of the business, or a Palmera admin (who can also switch the whole
// business off). Every key made here is locked to that business.
//   GET    ?companyId=…               → { keys, audit, off }
//   POST   { companyId, live }        → { url }  (shown ONCE)
//   PATCH  { companyId, id, live }    → allow or stop live changes
//   PATCH  { companyId, off }         → Palmera admins only
//   DELETE ?companyId=…&id=…          → disconnect
import { NextRequest, NextResponse } from 'next/server'
import { FieldValue } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import { adminDb } from '@/lib/firebase-admin'
import { ADMIN_EMAILS } from '@/lib/admin'
import { mintKey, type AiScope } from '@/lib/ai/keys'
import { businessAiOff, runsBusiness, setBusinessAiOff } from '@/lib/ai/business'

export const dynamic = 'force-dynamic'
const MAX_KEYS = 5
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const iso = (v: unknown) => { const t = v as { toDate?: () => Date } | undefined; return typeof t?.toDate === 'function' ? t.toDate().toISOString() : null }

async function caller(req: NextRequest, companyId: string): Promise<{ uid: string; email: string; admin: boolean } | NextResponse> {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
  adminDb()
  const d = token ? await getAuth().verifyIdToken(token).catch(() => null) : null
  if (!d?.uid) return fail(401, 'unauthorized')
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return fail(400, 'bad business')
  const admin = !!d.email && !!d.email_verified && ADMIN_EMAILS.includes(d.email)
  if (!admin && !(await runsBusiness(d.uid, companyId))) return fail(403, 'This business is not yours to manage.')
  return { uid: d.uid, email: d.email || '', admin }
}
const keysOf = async (companyId: string) => (await adminDb().collection('ai_keys').where('companyId', '==', companyId).get()).docs
async function ownKey(companyId: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) return null
  const snap = await adminDb().collection('ai_keys').doc(id).get()
  return snap.exists && snap.data()?.companyId === companyId ? snap : null
}
const guarded = (run: (req: NextRequest) => Promise<NextResponse>) => async (req: NextRequest) => {
  try { return await run(req) } catch (e) { console.error('partner ai-keys failed:', e); return fail(500, 'That did not work. Please try again.') }
}

export const GET = guarded(async (req) => {
  const companyId = req.nextUrl.searchParams.get('companyId') || ''
  const who = await caller(req, companyId); if (who instanceof NextResponse) return who
  const [keys, audit, off] = await Promise.all([keysOf(companyId), adminDb().collection('ai_audit').where('companyId', '==', companyId).limit(300).get(), businessAiOff(companyId)])
  return NextResponse.json({
    ok: true, off,
    keys: keys.map((d) => { const x = d.data(); return { id: d.id, name: String(x.name || ''), live: (x.scopes || []).includes('publish'), createdAt: iso(x.createdAt), lastUsedAt: iso(x.lastUsedAt), revoked: !!x.revokedAt } })
      .filter((k) => !k.revoked).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    audit: audit.docs.map((d) => { const x = d.data(); return { id: d.id, by: String(x.keyName || '').replace(/ \[[^\]]*\]$/, ''), ok: !!x.ok, summary: String(x.summary || ''), at: iso(x.at) } })
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40),
  })
})

export const POST = guarded(async (req) => {
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const companyId = String(b.companyId ?? '')
  const who = await caller(req, companyId); if (who instanceof NextResponse) return who
  // A key lives as long as its maker runs the business: a Palmera admin does not.
  if (!(await runsBusiness(who.uid, companyId))) return fail(403, 'The owner or an Admin of the business connects its Claude.')
  if (await businessAiOff(companyId)) return fail(403, 'Palmera has switched AI access off for this business.')
  if ((await keysOf(companyId)).filter((d) => !d.data().revokedAt).length >= MAX_KEYS) return fail(409, `${MAX_KEYS} connections at most. Disconnect one first.`)
  const scopes: AiScope[] = b.live === true ? ['read', 'write', 'publish'] : ['read', 'write']
  const { raw, id } = mintKey()
  const person = who.email.split('@')[0].slice(0, 40) || 'Claude'
  await adminDb().collection('ai_keys').doc(id).set({ companyId, name: `${person} · Claude`, client: 'claude', scopes, hint: `${raw.slice(0, 8)}…${raw.slice(-4)}`, createdBy: who.email || who.uid, createdByUid: who.uid, createdAt: FieldValue.serverTimestamp(), uses: 0, revokedAt: null })
  return NextResponse.json({ ok: true, id, url: `https://www.palmeraexp.com/api/mcp/${raw}` })
})

export const PATCH = guarded(async (req) => {
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const companyId = String(b.companyId ?? '')
  const who = await caller(req, companyId); if (who instanceof NextResponse) return who
  if (typeof b.off === 'boolean') {
    if (!who.admin) return fail(403, 'Only Palmera can change this.')
    return NextResponse.json({ ok: true, off: await setBusinessAiOff(companyId, b.off, who.email) })
  }
  const key = await ownKey(companyId, String(b.id ?? ''))
  if (!key || key.data()?.revokedAt) return fail(404, 'not found')
  if (typeof b.live !== 'boolean') return fail(400, 'live must be true or false')
  await key.ref.set({ scopes: b.live ? ['read', 'write', 'publish'] : ['read', 'write'], scopesChangedBy: who.email || who.uid, scopesChangedAt: FieldValue.serverTimestamp() }, { merge: true })
  return NextResponse.json({ ok: true, live: b.live })
})

export const DELETE = guarded(async (req) => {
  const companyId = req.nextUrl.searchParams.get('companyId') || ''
  const who = await caller(req, companyId); if (who instanceof NextResponse) return who
  const key = await ownKey(companyId, req.nextUrl.searchParams.get('id') || '')
  if (!key) return fail(404, 'not found')
  await key.ref.set({ revokedAt: FieldValue.serverTimestamp(), revokedBy: who.email || who.uid }, { merge: true })
  return NextResponse.json({ ok: true })
})
