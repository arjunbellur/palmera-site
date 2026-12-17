// A business's past guests and its VIP list (Jordan, Dec 16 items 10 and 11).
//
// VIPs live at companies/{id}/private/vips { uids: string[], updatedAt,
// updatedBy }. Only the server writes it (Admin SDK); the owner and Palmera
// read it. The app's server reads `uids` to put VIPs first on a waiting
// list and for early access. With no VIPs, priority is the app's call.
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'

export interface PastGuest { uid: string; name: string; bookings: number; last: string | null; vip: boolean }
const iso = (v: unknown): string | null => {
  const d = v && typeof (v as { toDate?: () => Date }).toDate === 'function' ? (v as { toDate: () => Date }).toDate() : v instanceof Date ? v : null
  return d ? d.toISOString() : null
}
const vipRef = (companyId: string) => adminDb().collection('companies').doc(companyId).collection('private').doc('vips')

export async function vipUids(companyId: string): Promise<string[]> {
  const d = (await vipRef(companyId).get()).data()
  return Array.isArray(d?.uids) ? d!.uids.filter((u: unknown): u is string => typeof u === 'string') : []
}

/** Everyone who booked with the business (declined bookings aside), most recent first. */
export async function pastGuests(companyId: string): Promise<PastGuest[]> {
  const [snap, vips] = await Promise.all([
    adminDb().collection('bookings').where('companyId', '==', companyId).select('customerId', 'customerName', 'status', 'createdAt').get(),
    vipUids(companyId),
  ])
  const by = new Map<string, PastGuest>()
  for (const doc of snap.docs) {
    const b = doc.data()
    const uid = String(b.customerId || '')
    if (!uid || b.status === 'declined') continue
    const at = iso(b.createdAt)
    const g = by.get(uid) || { uid, name: '', bookings: 0, last: null, vip: vips.includes(uid) }
    g.bookings += 1
    if (!g.name && b.customerName) g.name = String(b.customerName).trim().slice(0, 80)
    if (at && (!g.last || at > g.last)) g.last = at
    by.set(uid, g)
  }
  return [...by.values()].map((g) => ({ ...g, name: g.name || 'Member' })).sort((a, b) => (b.last || '').localeCompare(a.last || ''))
}

/** Replace the VIP list. Only people who booked with the business can be on it. */
export async function setVips(companyId: string, uids: unknown, by: string): Promise<string[]> {
  const known = new Set((await pastGuests(companyId)).map((g) => g.uid))
  const next = [...new Set((Array.isArray(uids) ? uids : []).filter((u): u is string => typeof u === 'string' && known.has(u)))].slice(0, 500)
  await vipRef(companyId).set({ uids: next, updatedAt: FieldValue.serverTimestamp(), updatedBy: by })
  adminDb().collection('admin_actions').add({ kind: 'vips_set', by, companyId, count: next.length, at: new Date() }).catch(() => {})
  return next
}
