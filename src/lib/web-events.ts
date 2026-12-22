// The one-off events Palmera shows on the website (Jordan, Dec 21 #55):
// listings an admin switched on with `webCheckout`. Server only. Cached for
// two minutes, so a sold-out option or a new event shows quickly without
// reading the database on every visit.
import { unstable_cache } from 'next/cache'
import { adminDb } from './firebase-admin'

export interface WebOption { id: string; name: string; description: string; price: number }
export interface WebEvent { id: string; slug: string; title: string; business: string; place: string; image: string; start: string; end: string; minAge: number | null; womenOnly: boolean; options: WebOption[] }

const slugOf = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const HOUR = 3600e3
type Doc = FirebaseFirestore.DocumentData
const ms = (v: unknown) => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null

/** Pure: whether a listing may be on the website now, and as what. */
export function toWebEvent(id: string, e: Doc, options: { id: string; o: Doc }[], now: number): WebEvent | null {
  const start = ms(e.eventDate)
  if (e.webCheckout !== true || e.status !== 'published' || e.demo === true || e.private === true || e.comingSoon === true || e.scheduleType !== 'one_time' || start === null) return null
  const end = Math.max(ms(e.eventEnd) ?? start + 6 * HOUR, start)
  if (end + HOUR < now) return null
  const sale = options.filter(({ o }) => { const until = ms(o.availableUntil); return o.active !== false && o.soldOut !== true && o.salesPaused !== true && !o.addOnOnly && (until === null || until > now) })
    .map(({ id: oid, o }) => ({ id: oid, name: String(o.name || ''), description: String(o.description || ''), price: Math.max(0, Number(o.price) || 0) })).sort((a, b) => a.price - b.price)
  return { id, slug: slugOf(String(e.provider || '')), title: String(e.title || ''), business: String(e.provider || ''), place: String(e.locationName || e.location || ''), image: String(e.img || ''),
    start: new Date(start).toISOString(), end: new Date(end).toISOString(), minAge: Number(e.minAge) > 0 ? Number(e.minAge) : null, womenOnly: e.womenOnly === true, options: sale }
}

export const getWebEvents = unstable_cache(async (): Promise<WebEvent[]> => {
  try {
    const snap = await adminDb().collection('experiences').where('webCheckout', '==', true).get()
    const now = Date.now()
    const rows = await Promise.all(snap.docs.map(async (d) => toWebEvent(d.id, d.data(), (await d.ref.collection('options').get()).docs.map((o) => ({ id: o.id, o: o.data() })), now)))
    return rows.filter((e): e is WebEvent => !!e).sort((a, b) => a.start.localeCompare(b.start))
  } catch (e) { console.error('web events failed:', e); return [] }
}, ['web-events'], { revalidate: 120 })

/** By listing id, or by business (palmeraexp.com/events/la-base): its next event. */
export const findWebEvent = (events: WebEvent[], key: string) => events.find((e) => e.id === key) ?? events.find((e) => e.slug === slugOf(key)) ?? null
