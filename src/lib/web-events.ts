// The one-off events Palmera shows on the website (Jordan, Dec 21 #55):
// listings an admin switched on with `webCheckout`. Server only. Cached for
// two minutes, so a sold-out option or a new event shows quickly without
// reading the database on every visit.
import { unstable_cache } from 'next/cache'
import { adminDb } from './firebase-admin'
import { basePerChoice } from './web-pay'
import { isTakenDown, onWebsite } from './listing-window'

export interface WebOption { id: string; name: string; nameFr: string; description: string; price: number }
export interface WebEvent { id: string; slug: string; title: string; /** Empty = show `title`. */ titleFr: string; business: string; place: string; image: string; /** Made for the website: shown whole. */ photo: string; photoPhone: string; start: string; end: string; minAge: number | null; womenOnly: boolean; options: WebOption[]; /** Card payment on the event's page. */ payHere?: boolean; /** The table plan, opened from the booking step only. */ plan: string; /** Over, and still up until its takedown: nothing is for sale. */ ended: boolean }

const slugOf = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const HOUR = 3600e3
type Doc = FirebaseFirestore.DocumentData
const ms = (v: unknown) => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null

/** Pure: whether a listing may be on the website now, and as what. */
export function toWebEvent(id: string, e: Doc, options: { id: string; o: Doc }[], now: number): WebEvent | null {
  const start = ms(e.eventDate)
  if (!onWebsite(e) || e.status !== 'published' || e.demo === true || e.private === true || e.comingSoon === true || e.scheduleType !== 'one_time' || start === null) return null
  const end = Math.max(ms(e.eventEnd) ?? start + 6 * HOUR, start)
  if (isTakenDown(e, now)) return null
  const ended = end + HOUR < now
  // A base price charged once, with one required choice (La Base): each
  // choice is shown at what the guest really pays.
  const base = basePerChoice(e), lead = new Set(((e.optionGroups ?? []) as Doc[]).filter((g) => (g.required === true || g.minSelect > 0) && g.maxSelect === 1).map((g) => g.id))
  const sale = options.filter(({ o }) => { const until = ms(o.availableUntil); return !ended && o.soldOnWebsite !== false && o.active !== false && o.soldOut !== true && o.salesPaused !== true && !(ms(o.soldOutAt) !== null && ms(o.soldOutAt)! <= now) && !o.addOnOnly && (until === null || until > now) })
    .map(({ id: oid, o }) => ({ id: oid, name: String(o.name || ''), nameFr: String(o.nameFr || ''), description: String(o.description || ''), price: Math.max(0, Number(o.price) || 0) + (lead.has(o.groupId) ? base : 0) })).sort((a, b) => a.price - b.price)
  return { id, slug: slugOf(String(e.provider || '')), title: String(e.title || ''), titleFr: String(e.titleFr || ''), business: String(e.provider || ''), place: String(e.locationName || e.location || ''), image: String(e.img || ''), photo: String(e.webPhoto || ''), photoPhone: String(e.webPhotoPhone || ''),
    start: new Date(start).toISOString(), end: new Date(end).toISOString(), minAge: Number(e.minAge) > 0 ? Number(e.minAge) : null, womenOnly: e.womenOnly === true, options: sale, plan: /^https:\/\//.test(String(e.tablePlanUrl || '')) ? String(e.tablePlanUrl) : '', ended }
}

/** Read now, for an event's own page: a new photo or price shows at once. */
export async function readWebEvents(): Promise<WebEvent[]> {
  try {
    const snap = await adminDb().collection('experiences').where('webCheckout', '==', true).get()
    const now = Date.now()
    const rows = await Promise.all(snap.docs.map(async (d) => toWebEvent(d.id, d.data(), (await d.ref.collection('options').get()).docs.map((o) => ({ id: o.id, o: o.data() })), now)))
    const payHere = (await adminDb().collection('config').doc('features').get()).data()?.webPay === true
    return rows.filter((e): e is WebEvent => !!e).map((e) => ({ ...e, payHere })).sort((a, b) => a.start.localeCompare(b.start))
  } catch (e) { console.error('web events failed:', e); return [] }
}
export const getWebEvents = unstable_cache(readWebEvents, ['web-events-4'], { revalidate: 120 })

/** By listing id, or by business (palmeraexp.com/events/la-base): its next event. */
export const findWebEvent = (events: WebEvent[], key: string) => events.find((e) => e.id === key) ?? events.find((e) => e.slug === slugOf(key)) ?? null
