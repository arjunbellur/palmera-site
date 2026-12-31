// The push-request API, shared by the admin route (whole app) and the
// partner route (one business the partner owns).
import { NextRequest, NextResponse } from 'next/server'
import { audienceSize, interestsLive, membersFor, readInterest } from '@/lib/push-interests'
import { PushError, PushRepeat, cancelPush, followersOf, guestCount, listPushes, requestPush, scheduledLive, setScheduledLive } from '@/lib/push-requests'

/** `companyId: null` = an admin writing to the whole app. */
export interface PushCaller { by: string; admin: boolean; owns: (companyId: string) => Promise<boolean> }
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })
const caught = (e: unknown) => {
  if (e instanceof PushRepeat) return NextResponse.json({ ok: false, error: 'Some of these members already got this message.', repeat: e.push }, { status: 409 })
  if (e instanceof PushError) return fail(e.status, e.message.charAt(0).toUpperCase() + e.message.slice(1))
  console.error('push request failed:', e); return fail(500, 'That did not work. Please try again.')
}
async function scope(caller: PushCaller, companyId: string): Promise<string | null | false> {
  if (!companyId) return caller.admin ? null : false
  return (await caller.owns(companyId)) ? companyId : false
}

export async function pushGet(req: NextRequest, who: (r: NextRequest) => Promise<PushCaller | null>) {
  try {
    const caller = await who(req); if (!caller) return fail(401, 'unauthorized')
    const companyId = await scope(caller, req.nextUrl.searchParams.get('companyId') || '')
    if (companyId === false) return fail(403, 'This business is not yours to manage.')
    const [pushes, guests, followers] = await Promise.all([listPushes(companyId), companyId ? guestCount(companyId) : Promise.resolve(null), companyId ? followersOf(companyId) : Promise.resolve(null)])
    return NextResponse.json({ ok: true, pushes, guests, followers: followers?.count ?? null, followerList: followers?.list ?? [], scheduling: await scheduledLive(), interests: companyId === null && await interestsLive() })
  } catch (e) { return caught(e) }
}
export async function pushPost(req: NextRequest, who: (r: NextRequest) => Promise<PushCaller | null>) {
  try {
    const caller = await who(req); if (!caller) return fail(401, 'unauthorized')
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    const companyId = await scope(caller, String(b.companyId ?? ''))
    if (companyId === false) return fail(403, 'This business is not yours to manage.')
    if (b.action === 'scheduling') {
      if (!caller.admin) return fail(403, 'Only Palmera can change this.')
      return NextResponse.json({ ok: true, scheduling: await setScheduledLive(b.on === true, caller.by) })
    }
    if (b.action === 'size') {
      if (!caller.admin || companyId !== null) return fail(403, 'Only Palmera can do this.')
      const interest = b.audience === 'interest' ? readInterest(b.interest) : null
      return NextResponse.json({ ok: true, size: b.audience === 'interest' ? (interest ? (await membersFor(interest)).length : 0) : await audienceSize(String(b.audience ?? '')) })
    }
    if (b.action === 'cancel') return NextResponse.json({ ok: true, push: await cancelPush({ pushId: String(b.pushId ?? ''), by: caller.by, companyId }) })
    return NextResponse.json({ ok: true, push: await requestPush({ by: caller.by, companyId, audience: b.audience, title: b.title, body: b.body, titleEn: b.titleEn, titleFr: b.titleFr, bodyEn: b.bodyEn, bodyFr: b.bodyFr, experienceId: b.experienceId, sendAt: b.sendAt, interest: b.interest, admin: caller.admin, again: b.again === true }) })
  } catch (e) { return caught(e) }
}
