import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import type { ActivityEntry } from '@/lib/activity'

export async function writeActivity(companyId: string, uid: string, entry: Omit<ActivityEntry, 'id' | 'at'>) {
  await adminDb().collection('companies').doc(companyId).collection('activity').add({ ...entry, uid, at: FieldValue.serverTimestamp() })
}
/** The name a team knows this person by. */
export async function personName(companyId: string, uid: string, email: string, owner: boolean): Promise<string> {
  const db = adminDb()
  if (owner) return String((await db.collection('providers').doc(uid).get()).data()?.fullName || email || 'Owner')
  const access = (await db.collection('staff_access').doc(`${companyId}_${uid}`).get()).data()
  const m = access?.staffDocId ? (await db.collection('staff').doc(String(access.staffDocId)).get()).data() : null
  return String(m?.name || m?.username || email || '—')
}
