// Puts the right commission on new bookings (see ./commission.ts). Called
// for every booking event, and by the daily job for any event that was
// missed. Server only.
import { FieldValue } from 'firebase-admin/firestore'
import { commissionPatch } from './commission'

type Db = FirebaseFirestore.Firestore
/** Bookings made before this are history: they are corrected one by one,
 *  each approved by Palmera, never by this code. */
export const COMMISSION_FROM = Date.parse('2026-12-22T03:00:00Z')

export async function applyCommission(db: Db, bookingId: string, opts: { dry?: boolean } = {}): Promise<{ changed: boolean; why?: string; from?: number; to?: number }> {
  const ref = db.collection('bookings').doc(bookingId)
  return db.runTransaction(async (tx) => {
    const b = (await tx.get(ref)).data()
    if (!b?.companyId || typeof b.providerId !== 'string') return { changed: false, why: 'not a booking' }
    if ((b.createdAt?.toMillis?.() ?? 0) < COMMISSION_FROM) return { changed: false, why: 'made before' }
    const settings = (await tx.get(db.collection('companies').doc(String(b.companyId)).collection('private').doc('admin'))).data()
    const r = commissionPatch(b, settings, new Date())
    if ('skip' in r) return { changed: false, why: r.skip }
    if (!opts.dry) tx.update(ref, { ...r.patch, updatedAt: FieldValue.serverTimestamp() })
    return { changed: true, from: b.commissionRate, to: r.patch.commissionRate }
  })
}
