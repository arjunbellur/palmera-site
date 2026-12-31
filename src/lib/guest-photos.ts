// Guest photos (Jordan, 54): the photos and videos members add to their
// reviews, as a library Palmera and each business can pick from. Server only.
// Nothing is copied: the library is read from the reviews, so a review that
// is deleted or hidden leaves it at once.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { diff, snapListing } from '@/lib/activity'
import { LISTING_GALLERY_MAX, addToGallery, isVideoUrl } from '@/lib/listing-gallery'
import { isTakenDown } from '@/lib/listing-window'
import { ReviewError, loadReviews, mediaOf, type FullReview } from '@/lib/reviews'

export interface GuestPhoto {
  reviewId: string; url: string; video: boolean; hidden: boolean; guest: string; at: string | null
  experienceId: string | null; experience: string; eventAt: string | null; companyId: string | null; business: string
  /** Listings whose photos already include it. */
  usedIn: string[]
}
export interface PhotoTarget { id: string; title: string; companyId: string; business: string; past: boolean; count: number }
export interface PhotoLibrary { photos: GuestPhoto[]; listings: PhotoTarget[]; max: number }
type Doc = Record<string, unknown>
const ID = /^[A-Za-z0-9_-]{4,200}$/
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

/** Members write these links themselves, so only files in Palmera's own
 *  storage are ever shown or used. */
export function inPalmeraStorage(url: string): boolean {
  const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  try {
    const u = new URL(url)
    if (!bucket || u.protocol !== 'https:' || u.username || u.port) return false
    return (u.hostname === 'firebasestorage.googleapis.com' && u.pathname.startsWith(`/v0/b/${bucket}/o/`)) || (u.hostname === 'storage.googleapis.com' && u.pathname.startsWith(`/${bucket}/`))
  } catch { return false }
}
/** What anyone outside Palmera may see of a review's photos. */
export const visibleMedia = (r: Pick<FullReview, 'hidden' | 'media'>) => (r.hidden ? [] : r.media.filter((m) => !m.hidden && inPalmeraStorage(m.url)))

/** `companyId` null = Palmera: every business, hidden photos included. */
export async function photoLibrary(companyId: string | null, db: Firestore = adminDb()): Promise<PhotoLibrary> {
  const col = db.collection('experiences')
  const [reviews, snap] = await Promise.all([loadReviews(db), (companyId ? col.where('companyId', '==', companyId) : col).get()])
  const listings = snap.docs.map((d) => ({ id: d.id, e: d.data() as Doc }))
  const now = Date.now()
  const photos = reviews.filter((r) => !companyId || r.companyId === companyId).flatMap((r) =>
    (companyId ? visibleMedia(r) : r.media.filter((m) => inPalmeraStorage(m.url))).map((m): GuestPhoto => ({
      reviewId: r.id, url: m.url, video: m.video, hidden: m.hidden || r.hidden, guest: r.firstName, at: r.at,
      experienceId: r.experienceId, experience: r.experience, eventAt: r.eventAt, companyId: r.companyId, business: r.business,
      usedIn: listings.filter(({ e }) => e.img === m.url || strings(e.gallery).includes(m.url)).map((l) => l.id),
    })))
  return { photos, max: LISTING_GALLERY_MAX, listings: listings.filter(({ e }) => e.status !== 'archived' && e.companyId)
    .map(({ id, e }) => ({ id, title: String(e.title || ''), companyId: String(e.companyId), business: String(e.provider || ''), past: isTakenDown(e, now), count: strings(e.gallery).length }))
    .sort((a, b) => Number(a.past) - Number(b.past) || a.business.localeCompare(b.business) || a.title.localeCompare(b.title)) }
}

/** One guest photo at the end of a listing's gallery. A business may only use
 *  its own guests' photos, on its own listings. */
export async function addPhotoToListing(a: { reviewId: string; url: string; listingId: string; companyId: string | null; by: string }, db: Firestore = adminDb()): Promise<{ count: number; companyId: string; title: string; changes: ReturnType<typeof diff> }> {
  if (!ID.test(a.reviewId) || !ID.test(a.listingId)) throw new ReviewError('That photo or listing does not exist.', 404)
  const review = (await loadReviews(db)).find((r) => r.id === a.reviewId)
  const photo = review && (!a.companyId || review.companyId === a.companyId) ? visibleMedia(review).find((m) => m.url === a.url) : undefined
  if (!photo) throw new ReviewError('That photo is no longer available.', 404)
  // The apps and the website tell a video by its file type.
  if (photo.video && !isVideoUrl(photo.url)) throw new ReviewError('This video cannot be shown on a listing.')
  const ref = db.collection('experiences').doc(a.listingId)
  return db.runTransaction(async (tx) => {
    const [snap, now] = [await tx.get(ref), await tx.get(db.collection('reviews').doc(a.reviewId))]
    const e = snap.data() as Doc | undefined
    if (!e || (a.companyId && e.companyId !== a.companyId)) throw new ReviewError('That listing is not yours to change.', 403)
    if (e.status === 'archived') throw new ReviewError('Archived listings cannot be changed.')
    const r = now.data() as Doc | undefined
    if (!r || r.hidden === true || !mediaOf(r).some((m) => m.url === a.url && !m.hidden)) throw new ReviewError('That photo is no longer available.', 404)
    const before = strings(e.gallery), img = String(e.img || '')
    if (before.includes(a.url) || img === a.url) throw new ReviewError('This photo is already on that listing.', 409)
    const { gallery, dropped } = addToGallery(before, [a.url], img)
    if (dropped) throw new ReviewError(`That listing already has ${LISTING_GALLERY_MAX} photos.`, 409)
    tx.update(ref, { gallery, updatedAt: FieldValue.serverTimestamp() })
    tx.set(db.collection('admin_actions').doc(), { kind: 'guest_photo_added', by: a.by, at: FieldValue.serverTimestamp(), reviewId: a.reviewId, url: a.url, listingId: a.listingId })
    return { count: gallery.length, companyId: String(e.companyId || ''), title: String(e.title || ''), changes: diff(snapListing(e, []), snapListing({ ...e, gallery }, [])) }
  })
}

/** Palmera takes one photo down, or puts it back. Taking it down also removes
 *  it from any listing it was added to; putting it back does not re-add it. */
export async function setPhotoHidden(a: { reviewId: string; url: string; hidden: boolean; by: string }, db: Firestore = adminDb()): Promise<{ removedFrom: string[] }> {
  if (!ID.test(a.reviewId)) throw new ReviewError('That review does not exist.', 404)
  const ref = db.collection('reviews').doc(a.reviewId), col = db.collection('experiences')
  return db.runTransaction(async (tx) => {
    const r = (await tx.get(ref)).data() as Doc | undefined
    if (!r) throw new ReviewError('That review does not exist.', 404)
    if (!mediaOf(r).some((m) => m.url === a.url)) throw new ReviewError('That photo is no longer on the review.', 404)
    const used = a.hidden ? [...(await tx.get(col.where('gallery', 'array-contains', a.url))).docs, ...(await tx.get(col.where('img', '==', a.url))).docs] : []
    const listings = [...new Map(used.map((d) => [d.id, d])).values()]
    const down = strings(r.hiddenPhotos).filter((u) => u !== a.url)
    tx.update(ref, { hiddenPhotos: a.hidden ? [...down, a.url] : down })
    for (const d of listings) {
      const e = d.data() as Doc, rest = strings(e.gallery).filter((u) => u !== a.url)
      // It had been made the main photo: the next photo takes its place.
      const next = e.img === a.url ? rest.find((u) => !isVideoUrl(u)) ?? '' : null
      tx.update(d.ref, { gallery: next ? rest.filter((u) => u !== next) : rest, ...(next !== null ? { img: next } : {}), updatedAt: FieldValue.serverTimestamp() })
    }
    const removedFrom = listings.map((d) => d.id)
    tx.set(db.collection('admin_actions').doc(), { kind: a.hidden ? 'guest_photo_hidden' : 'guest_photo_shown', by: a.by, at: FieldValue.serverTimestamp(), reviewId: a.reviewId, url: a.url, removedFrom })
    return { removedFrom }
  })
}

/** Who may use a business's library: its owner, its team Admins, and its
 *  Managers when their Listings tab is on. Null = refused. */
export async function libraryRole(uid: string, companyId: string, db: Firestore = adminDb()): Promise<'owner' | 'admin' | 'manager' | null> {
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(companyId)) return null
  const [co, access] = await Promise.all([db.collection('companies').doc(companyId).get(), db.collection('staff_access').doc(`${companyId}_${uid}`).get()])
  if (!co.exists) return null
  if (co.data()?.providerId === uid) return 'owner'
  const role = access.data()?.role, pages = co.data()?.managerPages
  if (role === 'admin') return 'admin'
  return role === 'manager' && (!Array.isArray(pages) || pages.includes('/partner/listings')) ? 'manager' : null
}
