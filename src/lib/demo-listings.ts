// Demo listings take themselves out of the app (Jordan, Dec 21 #61): the
// daily job stamps one the first time it sees it live and unpublishes it on
// the first run at least 23 hours later, so it is live for one to two days.
// Touches only listings with `demo: true`. Server only.
import { FieldValue } from 'firebase-admin/firestore'
type Db = FirebaseFirestore.Firestore
export async function retireDemoListings(db: Db, opts: { dry: boolean; now: number }): Promise<{ seen: number; unpublished: string[] }> {
  const snap = await db.collection('experiences').where('demo', '==', true).get()
  const unpublished: string[] = []
  for (const d of snap.docs) {
    const e = d.data(), since = e.demoLiveSince?.toMillis?.() as number | undefined
    if (e.demo !== true) continue
    if (e.status !== 'published') { if (since && !opts.dry) await d.ref.update({ demoLiveSince: FieldValue.delete() }); continue }
    if (!since) { if (!opts.dry) await d.ref.update({ demoLiveSince: new Date(opts.now) }); continue }
    if (opts.now - since < 23 * 3600e3) continue
    unpublished.push(d.id)
    if (!opts.dry) {
      await d.ref.update({ status: 'unpublished', active: false, demoLiveSince: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() })
      await db.collection('admin_actions').add({ kind: 'demo_listing_unpublished', by: 'daily job', id: d.id, at: new Date() })
    }
  }
  return { seen: snap.size, unpublished }
}
