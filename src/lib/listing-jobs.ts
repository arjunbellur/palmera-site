// What happens to live listings by itself, from the scheduled jobs. Server only.
//   1. One-time events come off at their takedown time (listing-window.ts).
//      Only the listing's own `status` changes: bookings, tickets, scanning,
//      guest lists and payouts never look at it.
//   2. Featured tonight follows its dates (curation.ts).
//   3. The day each business first had a live listing is kept, for the
//      suggestions on New on Palmera (`admin_settings/first_live`).
import { FieldValue } from 'firebase-admin/firestore'
import { isTakenDown, takedownAt, toMs } from '@/lib/listing-window'
import { firstLive } from '@/lib/placements'
import { syncFeatured } from '@/lib/curation'

type Db = FirebaseFirestore.Firestore
/** The rule starts here. Events that were already over stay as people left
 *  them: some were put back on purpose. */
export const TAKEDOWN_FROM = Date.UTC(2026, 11, 31, 18)

/** May the job take this listing down now? Read again inside the write. */
export function dueForTakedown(e: FirebaseFirestore.DocumentData, now: number): boolean {
  const at = takedownAt(e)
  return e.status === 'published' && e.demo !== true && at !== null && at >= TAKEDOWN_FROM && at <= now && isTakenDown(e, now)
}

export interface JobReport { dry: boolean; takenDown: string[]; olderLeftAlone: number; featured: string[]; firstLive: number; failed: string[] }
export async function runListingJobs(db: Db, opts: { dry: boolean; now: number }): Promise<JobReport> {
  const { dry, now } = opts, out: JobReport = { dry, takenDown: [], olderLeftAlone: 0, featured: [], firstLive: 0, failed: [] }
  const live = (await db.collection('experiences').where('status', '==', 'published').get()).docs
  for (const d of live) {
    const e = d.data()
    if (!dueForTakedown(e, now)) { if (e.demo !== true && isTakenDown(e, now)) out.olderLeftAlone++; continue }
    try {
      const done = dry || await db.runTransaction(async (tx) => {
        const cur = (await tx.get(d.ref)).data()
        if (!cur || !dueForTakedown(cur, now)) return false
        tx.update(d.ref, { status: 'unpublished', active: false, takenDownAt: new Date(now), updatedAt: FieldValue.serverTimestamp() })
        return true
      })
      if (!done) continue
      out.takenDown.push(d.id)
      if (!dry) await db.collection('admin_actions').add({ kind: 'listing_taken_down', by: 'takedown job', id: d.id, companyId: e.companyId ?? null, title: String(e.title || ''), at: new Date(now) })
    } catch (err) { console.error('takedown failed', d.id, err); out.failed.push(d.id) }
  }
  const gone = new Set(out.takenDown)
  const still = live.filter((d) => !gone.has(d.id))
  try { out.featured = await syncFeatured({ now, dry, live: new Map(still.map((d) => [d.id, d.data()])) }) } catch (err) { console.error('featured sync failed', err); out.failed.push('featured') }
  try {
    const ref = db.collection('admin_settings').doc('first_live'), snap = await ref.get()
    const { added } = firstLive(live.filter((d) => d.data().demo !== true).map((d) => ({ companyId: String(d.data().companyId || ''), createdAt: toMs(d.data().createdAt) })), snap.exists ? (snap.data()?.days ?? {}) as Record<string, string> : null, now)
    out.firstLive = Object.keys(added).length
    if (out.firstLive && !dry) await ref.set({ days: added, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
  } catch (err) { console.error('first live dates failed', err); out.failed.push('first_live') }
  return out
}
