// Which members a listing suits, and the listings Palmera picks for the
// daily interest push (Jordan, Dec 21 #51). The app's server already sends
// one a day from `profiles.activity_prefs` (`interestDigest`); a day's picks
// are kept at push_daily/{YYYY-MM-DD} for it to read. Server only.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { PushError } from '@/lib/push-requests'
import { inApp } from '@/lib/listing-window'

/** What members tick in the app → our main categories. */
export const PREF: Record<string, string> = {
  dining: 'dining', hotels: 'stay', stay: 'stay', villas: 'stay', rentals: 'rentals',
  yachts: 'experiences', islands: 'experiences', safari: 'experiences', activities: 'experiences', experiences: 'experiences',
  'sports & wellness': 'sports_wellness', sports: 'sports_wellness', wellness: 'sports_wellness',
  entertainment: 'entertainment', music: 'entertainment', nightlife: 'entertainment',
}
export interface DailyPick { experienceId: string; title: string; business: string; matched: number }
export const PICKS_PER_DAY = 2
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Members who like this kind of place, saved something of this business, or
 *  booked this kind before. Counted, never listed. */
export async function countMatches(ids: string[]): Promise<Map<string, { title: string; business: string; matched: number }>> {
  const db = adminDb()
  const [exps, profiles, favs, bookings] = await Promise.all([
    db.collection('experiences').select('title', 'provider', 'companyId', 'mainCategory', 'demo').get(),
    db.collection('profiles').select('activity_prefs').get(), db.collection('favorites').get(),
    db.collection('bookings').select('customerId', 'experienceId', 'status').get(),
  ])
  const exp = new Map(exps.docs.map((d) => [d.id, d.data()]))
  const members = new Set(profiles.docs.map((d) => d.id))
  const out = new Map<string, { title: string; business: string; matched: number }>()
  for (const id of ids) {
    const e = exp.get(id); if (!e) continue
    const who = new Set<string>()
    for (const p of profiles.docs) if (((p.data().activity_prefs ?? []) as unknown[]).some((x) => PREF[String(x).toLowerCase()] === e.mainCategory)) who.add(p.id)
    for (const f of favs.docs) { const x = f.data(); const t = exp.get(String(x.experienceId || x.exp_id || '')); if (t && t.companyId === e.companyId && members.has(x.user_id)) who.add(x.user_id) }
    for (const b of bookings.docs) { const x = b.data(); if (['confirmed', 'completed'].includes(x.status) && members.has(x.customerId) && exp.get(String(x.experienceId))?.mainCategory === e.mainCategory) who.add(x.customerId) }
    out.set(id, { title: String(e.title || ''), business: String(e.provider || ''), matched: who.size })
  }
  return out
}
export async function getPicks(from: string): Promise<{ date: string; picks: DailyPick[] }[]> {
  if (!DATE.test(from)) throw new PushError('bad date')
  const snap = await adminDb().collection('push_daily').where('date', '>=', from).limit(31).get()
  const ids = [...new Set(snap.docs.flatMap((d) => (d.data().experienceIds ?? []) as string[]))]
  const m = ids.length ? await countMatches(ids) : new Map<string, { title: string; business: string; matched: number }>()
  return snap.docs.map((d) => ({ date: d.id, picks: ((d.data().experienceIds ?? []) as string[]).flatMap((id) => { const x = m.get(id); return x ? [{ experienceId: id, ...x }] : [] }) })).sort((a, b) => a.date.localeCompare(b.date))
}
export async function setPicks(date: string, ids: unknown, by: string): Promise<void> {
  if (!DATE.test(date) || date < new Date().toISOString().slice(0, 10)) throw new PushError('choose today or a later day')
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter((x) => /^[A-Za-z0-9_-]{4,40}$/.test(x)))]
  if (list.length > PICKS_PER_DAY) throw new PushError(`${PICKS_PER_DAY} a day at most`)
  const db = adminDb()
  const snaps = list.length ? await db.getAll(...list.map((id) => db.collection('experiences').doc(id))) : []
  if (snaps.some((s) => s.data()?.status !== 'published' || s.data()?.demo === true)) throw new PushError('only live listings can be picked')
  if (snaps.some((s) => !inApp(s.data() ?? {}))) throw new PushError('a website-only listing cannot be pushed')
  // Never the same listing twice in a week.
  const day = Date.parse(`${date}T00:00:00Z`), at = (n: number) => new Date(day + n * 86400_000).toISOString().slice(0, 10)
  const near = await db.collection('push_daily').where('date', '>=', at(-6)).where('date', '<=', at(6)).get()
  const clash = near.docs.find((d) => d.id !== date && ((d.data().experienceIds ?? []) as string[]).some((id) => list.includes(id)))
  if (clash) throw new PushError(`that listing is already picked for ${clash.id}: once a week at most`)
  const ref = db.collection('push_daily').doc(date)
  if (list.length) await ref.set({ date, experienceIds: list, updatedBy: by, updatedAt: FieldValue.serverTimestamp() })
  else await ref.delete()
  await db.collection('admin_actions').add({ kind: 'push_daily_set', by, date, experienceIds: list, at: new Date() })
}

export interface AutoPush { id: string; reason: string; audience: string; title: string; sentCount: number | null; openedCount: number | null; at: string | null }
/** Every push the app's server sent by itself (`push_log`, written there). */
export async function autoPushes(): Promise<AutoPush[]> {
  const snap = await adminDb().collection('push_log').orderBy('sentAt', 'desc').limit(60).get()
  const n = (v: unknown) => (typeof v === 'number' ? v : null)
  return snap.docs.map((d) => { const x = d.data(); return { id: d.id, reason: String(x.reason || ''), audience: String(x.audience || ''), title: String(x.title || ''), sentCount: n(x.sentCount), openedCount: n(x.openedCount), at: x.sentAt?.toDate?.().toISOString() ?? null } })
}
