// Who a message by interest goes to (Jordan, Dec 28: 105). Server only.
//
// The members are worked out HERE and the app's server is handed the list:
//   push_targeted/{id}  { title, body, titleEn…, experienceId, sendAt,
//     recipientUids: [member uid], interest, audienceSize,
//     status: queued | scheduled → sent | failed | cancelled, sentAt, sentCount }
// It must send to `recipientUids` and to nobody else. Nothing is written
// until that server says it reads this: admin_settings/push.interestsLive.
import { adminDb } from '@/lib/firebase-admin'
import { SUBCATEGORIES, classifyListing } from '@/lib/categories'
import { PREF } from '@/lib/daily-picks'
import { numbersToIds } from '@/lib/reviews'
import type { Interest, InterestCategory } from '@/lib/push-interest-shape'

export { interestLabel, readInterest } from '@/lib/push-interest-shape'
export const INTEREST_MAX_MEMBERS = 20_000
const NIGHT = new Set(SUBCATEGORIES.filter((s) => s.legacy === 'nightlife').map((s) => s.id))
const fold = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

/** What a choice made at sign-up counts as. */
export function pickedAs(pref: unknown): InterestCategory[] {
  const p = fold(pref), main = p === 'business' ? 'business' : PREF[p]
  return [...(main ? [main as InterestCategory] : []), ...(p === 'nightlife' ? ['nightlife' as const] : [])]
}
export function listingAs(e: Record<string, unknown>): InterestCategory[] {
  const c = classifyListing(e as Parameters<typeof classifyListing>[0])
  return [c.main, ...(c.sub && NIGHT.has(c.sub) ? ['nightlife' as const] : [])]
}

/** A member is in a city when their profile names it, by id or by name. */
function cityTest(id: string | null, markets: Record<string, unknown> | undefined): (v: unknown) => boolean {
  const c = ((markets?.cities ?? []) as { id?: string; name?: string }[]).find((x) => fold(x.id) === id)
  return (v) => !id || [id, fold(c?.name)].filter(Boolean).includes(fold(v))
}

export async function interestsLive(): Promise<boolean> {
  return (await adminDb().collection('admin_settings').doc('push').get()).data()?.interestsLive === true
}

/** How many members "all" or "city:<id>" reaches; null for anything else. */
export async function audienceSize(audience: string): Promise<number | null> {
  const city = /^city:([a-z0-9_-]{2,40})$/.exec(audience)?.[1] ?? null
  if (audience !== 'all' && !city) return null
  const db = adminDb()
  const [profiles, markets] = await Promise.all([db.collection('profiles').select('city').get(), city ? db.collection('config').doc('markets').get() : null])
  const inCity = cityTest(city, markets?.data())
  return profiles.docs.filter((p) => inCity(p.data().city)).length
}

export async function membersFor(i: Interest): Promise<string[]> {
  const db = adminDb(), wants = new Set<string>(i.categories), uses = new Set<string>(i.sources)
  const listings = uses.has('booked') || uses.has('favourited')
  const [profiles, experiences, bookings, favorites, markets] = await Promise.all([
    db.collection('profiles').select('activity_prefs', 'city').get(),
    listings ? db.collection('experiences').select('title', 'subtitle', 'tag', 'tags', 'category', 'mainCategory', 'subcategory').get() : null,
    uses.has('booked') ? db.collection('bookings').select('customerId', 'experienceId', 'status').get() : null,
    uses.has('favourited') ? db.collection('favorites').select('user_id', 'experienceId', 'exp_id').get() : null,
    i.city ? db.collection('config').doc('markets').get() : null,
  ])
  const fits = new Set((experiences?.docs ?? []).filter((d) => listingAs(d.data()).some((c) => wants.has(c))).map((d) => d.id))
  const who = new Set<string>()
  if (uses.has('picked')) for (const p of profiles.docs) if (((p.data().activity_prefs ?? []) as unknown[]).flatMap(pickedAs).some((c) => wants.has(c))) who.add(p.id)
  for (const b of bookings?.docs ?? []) { const x = b.data(); if (['confirmed', 'completed'].includes(x.status) && fits.has(String(x.experienceId))) who.add(String(x.customerId)) }
  const favs = (favorites?.docs ?? []).map((d) => d.data()), ids = numbersToIds(favs)
  for (const f of favs) if (fits.has(String(f.experienceId || ids.get(String(f.exp_id ?? '')) || ''))) who.add(String(f.user_id))
  const inCity = cityTest(i.city, markets?.data())
  return profiles.docs.filter((p) => who.has(p.id) && inCity(p.data().city)).map((p) => p.id)
}
