// A business's reviews on the website (Jordan, 72): every review across all
// its listings, past events included. Server only. Hidden reviews, hidden
// photos and private listings never leave this file; guests by first name.
import { unstable_cache } from 'next/cache'
import type { Firestore } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { visibleMedia } from '@/lib/guest-photos'
import { loadReviews, type FullReview } from '@/lib/reviews'

export interface PublicReview { id: string; stars: number; text: string; name: string; experienceId: string | null; event: string; /** The event's date, or the review's when it has none. */ date: string | null; media: { url: string; video: boolean }[] }
export interface PublicReviews { average: number; count: number; reviews: PublicReview[] }
export const REVIEWS_TAG = 'guest-reviews'

/** Pure: what the public may see, by business. */
export function publicByCompany(all: FullReview[]): Record<string, PublicReviews> {
  const out: Record<string, PublicReviews> = {}
  for (const r of all) {
    if (r.hidden || r.unlisted || !r.companyId || !(r.stars >= 1 && r.stars <= 5)) continue
    const c = (out[r.companyId] ??= { average: 0, count: 0, reviews: [] })
    c.reviews.push({ id: r.id, stars: r.stars, text: r.text, name: r.firstName, experienceId: r.experienceId, event: r.experience, date: r.eventAt ?? r.at, media: visibleMedia(r).map(({ url, video }) => ({ url, video })) })
  }
  for (const c of Object.values(out)) { c.count = c.reviews.length; c.average = c.reviews.reduce((t, r) => t + r.stars, 0) / c.count }
  return out
}
const cached = unstable_cache(async () => publicByCompany(await loadReviews()), ['public-reviews-1'], { revalidate: 300, tags: [REVIEWS_TAG] })

/** The business behind a listing anyone can open; null for a draft or none. */
export async function businessOf(listingId: string, db: Firestore = adminDb()): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(listingId)) return null
  const e = (await db.collection('experiences').doc(listingId).get()).data()
  return e?.companyId && (e.status === 'published' || e.active === true) ? String(e.companyId) : null
}
/** Null when there is nothing to show. A failure never takes the page down. */
export async function reviewsForListing(listingId: string): Promise<PublicReviews | null> {
  try {
    const companyId = await businessOf(listingId)
    return companyId ? (await cached())[companyId] ?? null : null
  } catch (e) { console.error('public reviews failed:', e); return null }
}
