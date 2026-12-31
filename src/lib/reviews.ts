// Every review members left, and taking one down. Server only. Reviews are
// the app's documents (`reviews/{id}`, snake_case). No rating is stored on a
// listing or a business: stars are worked out from these documents, so a
// deleted review stops counting as soon as it is gone.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'

export class ReviewError extends Error { constructor(message: string, public status = 400) { super(message) } }
export interface ReviewRow {
  id: string; stars: number; text: string; at: string | null; guest: string; hidden: boolean; photos: number
  experienceId: string | null; experience: string; companyId: string | null; business: string
}
export interface ReviewMedia { url: string; video: boolean; /** Taken down by Palmera (`hiddenPhotos` on the review). */ hidden: boolean }
export interface FullReview extends ReviewRow {
  firstName: string; media: ReviewMedia[]
  /** When a dated event took place; null for anything else. */
  eventAt: string | null
  /** About a private or demo listing: never named in public. */
  unlisted: boolean
}
type Doc = Record<string, unknown>
const iso = (v: unknown): string | null => {
  const t = v as { toDate?: () => Date } | null
  const d = typeof t?.toDate === 'function' ? t.toDate() : typeof v === 'string' || typeof v === 'number' ? new Date(v) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}

/** Which listing each review is about. New reviews name it; one that names a
 *  booking has the booking's listing; the oldest only carry the app's own
 *  number for it, known from any other record that has both. */
export function listingOf(r: Doc, bookingListing: ReadonlyMap<string, string>, byNumber: ReadonlyMap<string, string>): string | null {
  return (r.exp_doc_id ? String(r.exp_doc_id) : null) ?? bookingListing.get(String(r.booking_id ?? '')) ?? byNumber.get(String(r.exp_id ?? '')) ?? null
}
/** The app's number for a listing → its id, from records that carry both. */
export function numbersToIds(favorites: Doc[], reviews: Doc[] = [], bookingListing: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const m = new Map<string, string>()
  for (const f of favorites) if (f.exp_id != null && f.experienceId) m.set(String(f.exp_id), String(f.experienceId))
  for (const r of reviews) { const id = r.exp_doc_id ? String(r.exp_doc_id) : bookingListing.get(String(r.booking_id ?? '')); if (id && r.exp_id != null) m.set(String(r.exp_id), id) }
  return m
}

/** The photos and the video on a review. `hiddenPhotos` lists the links
 *  Palmera took down; the review itself stays. */
export function mediaOf(r: Doc): ReviewMedia[] {
  const down = new Set(Array.isArray(r.hiddenPhotos) ? r.hiddenPhotos.map(String) : [])
  const photos = (Array.isArray(r.photos) ? r.photos : []).map((u) => ({ url: String(u ?? ''), video: false }))
  const video = r.video_url ? [{ url: String(r.video_url), video: true }] : []
  return [...photos, ...video].filter((m, i, all) => /^https:\/\//.test(m.url) && all.findIndex((x) => x.url === m.url) === i).map((m) => ({ ...m, hidden: down.has(m.url) }))
}

/** Every review with its listing, business and photos. A review stays with
 *  its business when the event is over, and when the listing is deleted: the
 *  booking still names both. */
export async function loadReviews(db = adminDb()): Promise<FullReview[]> {
  const [reviews, favorites, listings] = await Promise.all([
    db.collection('reviews').get(), db.collection('favorites').select('exp_id', 'experienceId').get(),
    db.collection('experiences').select('title', 'provider', 'companyId', 'scheduleType', 'eventDate', 'private', 'demo').get(),
  ])
  const some = async (col: string, ids: unknown[], ...fields: string[]) => {
    const list = [...new Set(ids.map((x) => String(x ?? '')).filter((x) => x && !x.includes('/')))]
    return list.length ? db.getAll(...list.map((i) => db.collection(col).doc(i)), { fieldMask: fields }) : []
  }
  const docs = reviews.docs.map((d) => ({ id: d.id, r: d.data() as Doc }))
  const [bookings, people] = await Promise.all([
    some('bookings', docs.map((d) => d.r.booking_id), 'experienceId', 'companyId', 'title', 'provider'), some('profiles', docs.map((d) => d.r.user_id), 'name', 'handle'),
  ])
  const booking = new Map(bookings.map((b) => [b.id, b.data()]))
  const viaBooking = new Map(bookings.filter((b) => b.data()?.experienceId).map((b) => [b.id, String(b.data()!.experienceId)]))
  const byNumber = numbersToIds(favorites.docs.map((d) => d.data()), docs.map((d) => d.r), viaBooking)
  const listing = new Map(listings.docs.map((d) => [d.id, d.data()])), person = new Map(people.map((p) => [p.id, p.data()]))
  return docs.map(({ id, r }) => {
    const experienceId = listingOf(r, viaBooking, byNumber), e = experienceId ? listing.get(experienceId) : undefined, p = person.get(String(r.user_id))
    const b = e ? undefined : booking.get(String(r.booking_id ?? ''))
    const companyId = e?.companyId ?? b?.companyId
    return { id, stars: Number(r.rating) || 0, text: String(r.text || ''), at: iso(r.created_at), guest: String(p?.name || p?.handle || 'Member'), hidden: r.hidden === true, photos: Array.isArray(r.photos) ? r.photos.length : 0,
      experienceId, experience: String(e?.title || r.exp_title || b?.title || ''), companyId: companyId ? String(companyId) : null, business: String(e?.provider || b?.provider || ''),
      firstName: String(p?.name || '').trim().split(/\s+/)[0], media: mediaOf(r), eventAt: e?.scheduleType === 'one_time' ? iso(e.eventDate) : null, unlisted: e?.private === true || e?.demo === true }
  }).sort((a, b) => (b.at || '').localeCompare(a.at || ''))
}
export async function listReviews(): Promise<ReviewRow[]> {
  return (await loadReviews()).map(({ firstName: _f, media: _m, eventAt: _e, unlisted: _u, ...row }) => row)
}

/** Delete one review for good. The log line and the deletion are saved
 *  together or not at all; the log keeps the whole review. */
export async function deleteReview(id: string, by: string): Promise<{ id: string }> {
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(id)) throw new ReviewError('That review does not exist.', 404)
  const db = adminDb(), ref = db.collection('reviews').doc(id), log = db.collection('admin_actions').doc()
  await db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data()
    if (!r) throw new ReviewError('That review is already gone.', 404)
    tx.set(log, { kind: 'review_deleted', by, at: FieldValue.serverTimestamp(), reviewId: id, text: String(r.text || ''), stars: Number(r.rating) || 0, userId: r.user_id ?? null, bookingId: r.booking_id ?? null, review: r })
    tx.delete(ref)
  })
  return { id }
}
